/* Web Push handlers imported by the generated Workbox service worker. */
self.addEventListener('push', function (event) {
  let payload = {}
  try {
    payload = event.data ? event.data.json() : {}
  } catch (_error) {
    payload = { body: event.data ? event.data.text() : '' }
  }
  var scope = self.registration.scope
  var icon = new URL('icons/icon-192.png', scope).href
  var title = payload.title || 'FamilyBudget 预算提醒'
  var url = payload.url || scope
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || '',
      icon: icon,
      badge: icon,
      tag: payload.tag || 'familybudget-budget',
      data: { url: new URL(url, scope).href }
    })
  )
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()
  var target =
    (event.notification.data && event.notification.data.url) ||
    self.registration.scope
  event.waitUntil(
    (async function () {
      var windows = await clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      })
      for (var index = 0; index < windows.length; index += 1) {
        var client = windows[index]
        if ('focus' in client) {
          try {
            await client.navigate(target)
          } catch (_error) {
            // Cross-origin or unsupported navigate — just focus.
          }
          return client.focus()
        }
      }
      if (clients.openWindow) return clients.openWindow(target)
    })()
  )
})
