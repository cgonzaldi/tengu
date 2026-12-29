// Replaces GeoLibre's offline worker, which would keep serving an old copy of the Tengu page.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
