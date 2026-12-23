// Notifications, imported into the generated service worker (sw.js) with
// importScripts (vite.config.ts). The capture service sends them over Web Push
// (capture/notifications.mjs, PLAN §7.7).

/** What the capture service sent: JSON with a title and body, else plain text. */
function readMessage(data) {
  if (!data) return {}
  try {
    return data.json()
  } catch {
    return { body: data.text() }
  }
}

// iOS stops delivering to a web app that receives a push without showing a
// notification, so every push shows one.
self.addEventListener('push', (event) => {
  const message = readMessage(event.data)
  event.waitUntil(
    self.registration.showNotification(message.title || 'Bambuddy Go', {
      body: message.body || '',
      tag: message.tag || undefined,
      icon: '/pwa-192x192.png',
      data: { url: message.url || '/' },
    }),
  )
})

// A tap opens the app, or brings it forward if it's already open.
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      const open = windows.find((client) => 'focus' in client)
      if (open) return open.focus()
      return self.clients.openWindow(url)
    })(),
  )
})

// The push service replaced the subscription: tell the capture service, so
// this phone keeps its choices.
self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const old = event.oldSubscription
      const next =
        event.newSubscription ||
        (old ? await self.registration.pushManager.subscribe(old.options) : null)
      if (!next) return
      await fetch('/notifications/replace', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ old_endpoint: old ? old.endpoint : null, subscription: next }),
      })
    })().catch(() => {
      // The app finds the phone signed out next time it opens the sheet.
    }),
  )
})
