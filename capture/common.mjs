// @ts-check
// Helpers shared by the capture service's parts: settings, logging, files and
// the small JSON HTTP API.

import { rename, writeFile } from 'node:fs/promises'

/**
 * A number from the environment, or `fallback`.
 * @param {string} name
 * @param {number} fallback
 */
export function numberSetting(name, fallback) {
  const value = Number(process.env[name] ?? fallback)
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number ≥ 0`)
  return value
}

/** @param {unknown[]} parts */
export function log(...parts) {
  console.log(new Date().toISOString(), ...parts)
}

/** @param {unknown} err */
export function errorText(err) {
  return err instanceof Error ? err.message : String(err)
}

export const sleep = (/** @type {number} */ ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Writes a whole file or nothing: readers never see half of it.
 * @param {string} path @param {string | Uint8Array} data @param {number} [mode]
 */
export async function writeAtomic(path, data, mode) {
  await writeFile(`${path}.tmp`, data, mode === undefined ? undefined : { mode })
  await rename(`${path}.tmp`, path)
}

/** @typedef {import('node:http').IncomingMessage} Req */
/** @typedef {import('node:http').ServerResponse} Res */

export class HttpError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** @param {Res} res @param {number} status @param {unknown} body */
export function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

/** @param {Req} req @returns {Promise<any>} */
export async function readJson(req) {
  let size = 0
  /** @type {Buffer[]} */
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 16 * 1024) throw new HttpError(413, 'Too much data.')
    chunks.push(chunk)
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
  } catch {
    throw new HttpError(400, 'That isn’t JSON.')
  }
}
