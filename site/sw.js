// Service worker: makes Apex Training installable and usable offline.
// Works under any sub-path (e.g. /APEXTraining/ on GitHub Pages).
const SHELL = 'apex-shell-v140';
const RUNTIME = 'apex-runtime-v1';
const KEEP = [SHELL, RUNTIME, 'apex-saved-v1'];
const SCOPE = self.registration.scope; // ends with '/'
const ASSETS = ['', 'index.html', 'css/styles.css', 'js/app.js', 'js/common.js', 'js/config.js', 'js/download.js', 'js/classes.js', 'js/timer.js', 'js/plan.js', 'js/formats.js', 'js/kit.js', 'js/progress.js', 'js/builder.js',
  'manifest.webmanifest', 'icons/apex-logo.jpg', 'icons/favicon-48.png', 'icons/icon-192.png'].map((p) => new URL(p, SCOPE).href);
const DATA = ['data/workouts.json', 'data/classes.json', 'data/exercises.json', 'data/settings.json'].map((p) => new URL(p, SCOPE).href);

self.addEventListener('install', (e) => {
  // fresh from the network, not the phone's own cache, so a new version is really new
  // the workouts, classes and exercises too, so the app works with no signal even after just one visit
  // (kept with the newest copies the app fetches later; a data file that fails here does not stop the install)
  const data = caches.open(RUNTIME).then((c) => Promise.all(DATA.map((u) => fetch(u, { cache: 'reload' }).then((res) => (res.ok ? c.put(u, res) : null)).catch(() => null))));
  e.waitUntil(Promise.all([caches.open(SHELL).then((c) => c.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))), data]).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// ↻ Refresh (a hard refresh): replace every offline file with a fresh copy from the network, then tell the page.
// Files are replaced, never deleted first, so the app still opens offline if the signal drops half-way.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'refresh') return;
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    const urls = [...new Set([...ASSETS, ...(await c.keys()).map((r) => r.url)])];
    await Promise.all(urls.map(async (u) => {
      try { const res = await fetch(u, { cache: 'reload' }); if (res.ok) await c.put(u, res); } catch { /* keep the old copy */ }
    }));
    e.source?.postMessage({ type: 'refreshed' });
  })());
});

async function networkFirst(req) {
  try {
    const res = await fetch(req);
    if (res.ok) (await caches.open(RUNTIME)).put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await caches.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function staleWhileRevalidate(req) {
  const hit = await caches.match(req);
  const fresh = fetch(req, { cache: 'no-cache' }).then(async (res) => { // checked with the server, so the next open is up to date
    if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
    return res;
  }).catch(() => hit);
  return hit || fresh;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(SCOPE)) return; // other sites (GitHub, giscus) go straight through
  const path = req.url.slice(SCOPE.length).split('?')[0];
  if (req.mode === 'navigate') e.respondWith(fetch(req).catch(() => caches.match(new URL('index.html', SCOPE).href)));
  else if (path.startsWith('data/')) e.respondWith(networkFirst(req));             // newest workouts when online
  else if (path.startsWith('images/')) e.respondWith(caches.match(req).then((hit) => hit || networkFirst(req))); // names never change
  else e.respondWith(staleWhileRevalidate(req));
});
