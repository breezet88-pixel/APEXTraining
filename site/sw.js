// Service worker: makes Apex Training installable and usable offline.
// Works under any sub-path (e.g. /APEXTraining/ on GitHub Pages).
const SHELL = 'apex-shell-v163';
const RUNTIME = 'apex-runtime-v1';
const KEEP = [SHELL, RUNTIME, 'apex-saved-v1'];
const SCOPE = self.registration.scope; // ends with '/'
const ASSETS = ['', 'index.html', 'css/styles.css', 'js/app.js', 'js/common.js', 'js/config.js', 'js/download.js', 'js/classes.js', 'js/timer.js', 'js/plan.js', 'js/formats.js', 'js/kit.js', 'js/count.js', 'js/progress.js', 'js/builder.js',
  'manifest.webmanifest', 'icons/apex-logo.jpg', 'icons/favicon-48.png', 'icons/icon-192.png'].map((p) => new URL(p, SCOPE).href);
const ART = [
  'images/bac236a436e83f4353a9877af983167e.webp',
  'images/542fe21024c6e5e377f5de7fff78d2fe.webp',
  'images/995376b57c7100a5007f60d4cba6ad01.webp',
  'images/a1a4090f0c8fa7ba68cb0da6a316ac9d.webp',
  'images/42d8899f22a9cbef9159de20805f295c.webp',
  'images/8ef90c33fe6d6eea0fc5b00e94fc0ece.webp',
  'images/ef139546c94bfa54dd8f800ea8fdcfbe.webp',
  'images/401064ede3a2a35b1392ad38a7f7625c.webp',
  'images/dd36673ec0d224beaecd198161939751.webp',
  'images/3ef322d808600dd5afe87e39795e23f5.webp',
  'images/92e5bd9fc7e52bc270a85c74eceda763.webp',
  'images/a472ee0e196f56cda2f1862ab5c476c6.webp',
  'images/c7eb67bc8d214d6124e4db3feb25bbd6.webp',
  'images/b1c8a45b6228ecb78ef99a1c91a53713.webp',
  'images/99f8cac3bfca661cc114e07ea5d8184e.webp',
  'images/252b0748f71a119eea13b52df799e4c7.webp',
  'images/12f37cb075fd9bba4914778164346860.webp',
  'images/90cd9a52674a0909a0864fffc6115ebd.webp',
  'images/542bbb7f2293c26a2fcced53c86ab5ef.webp',
  'images/5279284e77151716920d9565f52fea7c.webp',
  'images/b8d6515f46c16b6df9e37f9ffb863d4c.webp',
  'images/687209fce92a693640a398b2642fa5f4.webp',
  'images/6123c8b06c40a1e5f8f687afabbc0730.webp',
  'images/30ecc6426ff64ac38fcd3cb894dfc892.webp',
  'images/788a5881fd5f3e7c16d839f093db54de.webp',
  'images/d9c995feac977a2c9c1912dfe6bdc7b7.webp',
  'images/0b1bb8863e4b53b2757f613318ab68ce.webp',
  'images/153e0f5077ace15d1b27928a864e79c3.webp',
  'images/0d5de1dc1d234ff14d783f8d1f0fedf0.webp',
  'images/dcaf7bf0b6369b56487f99622bfe42cf.webp',
  'images/73db85c4f8407148921355e042b34b41.webp',
  'images/c3fa9c1fc67c0399d221dc62935f1756.webp',
  'images/9af40b789d98c6643da4940ab5ff5749.webp',
  'images/9cb4e3d13d6c623ba61cc95778d19371.webp',
  'images/df1d8e4eb4c958aff49ae392518aa472.webp',
  'images/2fd6b3bc25e11ef6c61c00c38493ae1c.webp',
  'images/e71943bd34c19ea85709f2c9b7706b1f.webp',
  'images/4bcd85a7960da71b67f72818229fc45b.webp',
  'images/01e2654a8b980309df1a8174986339cf.webp',
  'images/76f8cceac1df2c4b99ab77e71a0a4513.webp',
].map((p) => new URL(p, SCOPE).href); // the coach's pictures: small, so kept for offline
const DATA = ['data/workouts.json', 'data/classes.json', 'data/exercises.json', 'data/settings.json'].map((p) => new URL(p, SCOPE).href);

self.addEventListener('install', (e) => {
  // fresh from the network, not the phone's own cache, so a new version is really new
  // the workouts, classes and exercises too, so the app works with no signal even after just one visit
  // (kept with the newest copies the app fetches later; a data file that fails here does not stop the install)
  const data = caches.open(RUNTIME).then((c) => Promise.all(DATA.map((u) => fetch(u, { cache: 'reload' }).then((res) => (res.ok ? c.put(u, res) : null)).catch(() => null))));
  e.waitUntil(Promise.all([caches.open(SHELL).then((c) => c.addAll([...ASSETS, ...ART].map((u) => new Request(u, { cache: 'reload' })))), data]).then(() => self.skipWaiting()));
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
