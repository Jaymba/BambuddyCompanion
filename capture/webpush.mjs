// @ts-check
// Web Push from node:crypto alone: VAPID to sign each request (RFC 8292) and
// aes128gcm to encrypt what's sent (RFC 8291, RFC 8188). iPhones get these
// through Apple's push service, as home-screen web apps (iOS 16.4 and later).

import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign,
} from 'node:crypto'

/** Push services take at most 4096 bytes; this leaves room for the encryption's own. */
export const MAX_PAYLOAD_BYTES = 3000

const RECORD_SIZE = 4096

/** @param {Uint8Array | string} data */
const b64url = (data) => Buffer.from(data).toString('base64url')
/** @param {string} text */
const fromB64url = (text) => Buffer.from(text, 'base64url')

/**
 * The server's key pair, as saved: the public key in the raw form browsers
 * take as `applicationServerKey`, and the private key as a JWK.
 * @typedef {{ publicKey: string, privateJwk: import('node:crypto').JsonWebKey }} VapidKeys
 */

/** @returns {VapidKeys} */
export function generateVapidKeys() {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const privateJwk = privateKey.export({ format: 'jwk' })
  return { publicKey: rawPublicKey(privateJwk), privateJwk }
}

/** 0x04 ‖ x ‖ y, base64url: what `PushManager.subscribe` wants. */
/** @param {import('node:crypto').JsonWebKey} jwk */
function rawPublicKey(jwk) {
  if (!jwk.x || !jwk.y) throw new Error('Not an EC key')
  return b64url(Buffer.concat([Buffer.from([4]), fromB64url(jwk.x), fromB64url(jwk.y)]))
}

/**
 * Signs requests to push services. A token is good for 12 hours; each is
 * reused for an hour per push service and contact.
 * @param {VapidKeys} keys
 */
export function createVapid(keys) {
  const key = createPrivateKey({ key: keys.privateJwk, format: 'jwk' })
  const publicKey = rawPublicKey(keys.privateJwk)
  /** @type {Map<string, { value: string, renewAt: number }>} */
  const tokens = new Map()
  return {
    publicKey,
    /**
     * The Authorization header for a push to `endpoint`. `subject` is a
     * contact for whoever runs this server: an https URL or a mailto: address.
     * @param {string} endpoint @param {string} subject
     */
    authorization(endpoint, subject) {
      const audience = new URL(endpoint).origin
      const now = Math.floor(Date.now() / 1000)
      const cacheKey = `${audience} ${subject}`
      const cached = tokens.get(cacheKey)
      if (cached && cached.renewAt > now) return cached.value
      const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))
      const claims = b64url(JSON.stringify({ aud: audience, exp: now + 12 * 3600, sub: subject }))
      const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
        key,
        dsaEncoding: 'ieee-p1363',
      })
      const value = `vapid t=${header}.${claims}.${b64url(signature)}, k=${publicKey}`
      tokens.set(cacheKey, { value, renewAt: now + 3600 })
      return value
    },
  }
}

/** @typedef {{ p256dh: string, auth: string }} SubscriptionKeys */

/** Whether a browser's subscription keys have the right shape: a P-256 point and a 16-byte secret. */
/** @param {unknown} keys @returns {keys is SubscriptionKeys} */
export function validKeys(keys) {
  if (!keys || typeof keys !== 'object') return false
  const { p256dh, auth } = /** @type {Record<string, unknown>} */ (keys)
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return false
  if (!/^[\w-]+={0,2}$/.test(p256dh) || !/^[\w-]+={0,2}$/.test(auth)) return false
  const point = fromB64url(p256dh)
  return point.length === 65 && point[0] === 4 && fromB64url(auth).length === 16
}

/**
 * Encrypts `payload` for one subscription (RFC 8291): a single aes128gcm
 * record, keyed from an ECDH exchange with a one-off key pair.
 * @param {SubscriptionKeys} keys @param {Uint8Array} payload
 */
export function encrypt(keys, payload) {
  const uaPublic = fromB64url(keys.p256dh)
  const authSecret = fromB64url(keys.auth)
  const ecdh = createECDH('prime256v1')
  const asPublic = ecdh.generateKeys()
  const sharedSecret = ecdh.computeSecret(uaPublic)

  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic])
  const ikm = Buffer.from(hkdfSync('sha256', sharedSecret, authSecret, keyInfo, 32))
  const salt = randomBytes(16)
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: aes128gcm\0', 16))
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, 'Content-Encoding: nonce\0', 12))

  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  // 0x02 marks the last (here, only) record.
  const record = Buffer.concat([
    cipher.update(Buffer.concat([payload, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  if (record.length > RECORD_SIZE) throw new Error('Notification too long')

  const header = Buffer.alloc(21)
  salt.copy(header, 0)
  header.writeUInt32BE(RECORD_SIZE, 16)
  header.writeUInt8(asPublic.length, 20)
  return Buffer.concat([header, asPublic, record])
}

/**
 * @typedef {object} PushResult
 * @property {boolean} ok
 * @property {number} status  0 when the push service couldn't be reached.
 * @property {boolean} gone  The subscription no longer exists: forget it.
 * @property {string} detail  What the push service said, when it refused.
 */

/**
 * Sends one notification. Never throws: a failure comes back in the result.
 * @param {ReturnType<typeof createVapid>} vapid
 * @param {{ endpoint: string, keys: SubscriptionKeys }} subscription
 * @param {unknown} message  Sent as JSON; the service worker shows it.
 * @param {{ subject: string, ttl: number, urgency: 'normal' | 'high' }} options
 * @returns {Promise<PushResult>}
 */
export async function sendPush(vapid, subscription, message, { subject, ttl, urgency }) {
  try {
    const payload = Buffer.from(JSON.stringify(message))
    if (payload.length > MAX_PAYLOAD_BYTES) throw new Error('Notification too long')
    const res = await fetch(subscription.endpoint, {
      method: 'POST',
      headers: {
        Authorization: vapid.authorization(subscription.endpoint, subject),
        'Content-Encoding': 'aes128gcm',
        'Content-Type': 'application/octet-stream',
        TTL: String(Math.round(ttl)),
        Urgency: urgency,
      },
      body: encrypt(subscription.keys, payload),
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    })
    const detail = (await res.text()).slice(0, 300)
    return {
      ok: res.ok,
      status: res.status,
      gone: res.status === 404 || res.status === 410,
      detail: res.ok ? '' : detail,
    }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    return { ok: false, status: 0, gone: false, detail }
  }
}
