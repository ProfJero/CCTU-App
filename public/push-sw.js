/* Imported into the generated service worker (workbox importScripts).
   Shows Web Push messages and opens the right page when one is tapped. */
self.addEventListener('push', (event) => {
  let data = {}
  try {
    data = event.data ? event.data.json() : {}
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' }
  }
  const link = typeof data.link === 'string' && data.link.charAt(0) === '/' && data.link.charAt(1) !== '/' ? data.link : '/home'
  event.waitUntil(
    self.registration.showNotification(data.title || 'CCTU SRC', {
      body: data.body || '',
      icon: '/images/icon-192.png',
      badge: '/images/badge-72.png',
      tag: data.tag || undefined,
      data: { link: link },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const target = new URL((event.notification.data && event.notification.data.link) || '/home', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.indexOf(self.location.origin) === 0 && 'focus' in client) {
          return client.focus().then((c) => (c && 'navigate' in c ? c.navigate(target) : undefined))
        }
      }
      return self.clients.openWindow(target)
    }),
  )
})
