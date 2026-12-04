// A robot saját Robot-oldalának service workere – csak a telepíthetőség miatt. Semmit nem tárol (az állapot mindig friss legyen):
// minden kérés változatlanul a hálózatra megy.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => { if (e.request.method === "GET") e.respondWith(fetch(e.request)); });
