// Egyszerű service worker: az alkalmazás fájljai offline is betöltődnek,
// de mindig a hálózatról frissül, ha van net (így az új verzió azonnal megjelenik).
const CACHE = "szezso-v1";   // (2026-12-13) a sw.js változása maga is új verziót telepít
self.addEventListener("install", e => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;            // OKX-kérésekhez nem nyúl
  if (e.request.method !== "GET") return;                // csak olvasás (GET) – minden mást a böngésző intéz
  // (2026-12-13, Zsófi: „Megoldódott” – a frissítés utáni üres oldal): mindig a szervertől kérdezi, van-e újabb (cache: "no-cache");
  //  ha nem változott, a szerver csak „nem változott”-at felel. Így frissítés után nem keveredhet a régi és az új fájl (a GitHub 10 percig
  //  tárolná a böngészőben). Új kérés az URL-ből, mert a navigációs kérésből opciókkal nem lehet újat készíteni.
  const req = new Request(e.request.url, { cache: "no-cache", credentials: "same-origin" });
  e.respondWith(fetch(req).then(r => {
    const copy = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copy));
    return r;
  }).catch(() => caches.match(e.request)));
});
