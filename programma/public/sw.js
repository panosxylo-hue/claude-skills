// Δέχεται τις υπενθυμίσεις. Δεν κρατά αντίγραφα από το πρόγραμμα στη συσκευή.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Υπενθύμιση', { body: d.body || '', tag: d.id, icon: '/icons/icon-192.png', lang: 'el', data: { date: d.date } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const date = e.notification.data?.date || '';
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (open) { open.postMessage({ date }); return open.focus(); }
    return self.clients.openWindow('/' + (date ? '#' + date : ''));
  })());
});
