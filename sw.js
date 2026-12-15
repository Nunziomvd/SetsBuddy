// The app moved to /app/ and has its own offline worker there.
// This worker only exists to retire the old one on devices that installed SetsBuddy before the move.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => /^setsbuddy-v\d+$/.test(k)).map(k => caches.delete(k)));
    await self.registration.unregister();
  })());
});
