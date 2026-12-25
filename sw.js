// VERSION og FILES skrives af release.py. Ret dem ikke i hånden.
const VERSION = '40a078e9007f';
const FILES = ["./", "styles.css", "manifest.webmanifest", "js/app.js", "js/backup.js", "js/calc.js", "js/chart.js", "js/dates.js", "js/db.js", "js/dom.js", "js/edit.js", "js/files.js", "js/format.js", "js/invest-edit.js", "js/invest-view.js", "js/invest.js", "js/mock.js", "js/offline.js", "js/plan-view.js", "js/plan.js", "js/prices.js", "js/quote-sync.js", "js/quotes.js", "js/receipt-image.js", "js/receipt-parse.js", "js/receipt-service.js", "js/receipt-view.js", "js/receipts.js", "js/sheet.js", "js/store.js", "js/themes.js", "js/ui.js", "js/util.js", "js/views.js", "icons/icon-180.png", "icons/icon-512.png"];
const PREFIX = 'budget-';
const CACHE = PREFIX + VERSION;

self.addEventListener('install', (e) => {
  // Alle filer hentes samlet: mislykkes én, beholdes den gamle version.
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith(PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key, { ignoreSearch: true })).then((hit) => hit || fetch(e.request)));
});
