// Service worker.
// - App shell: precached on install, then served stale-while-revalidate
//   (instant start offline; the next launch picks up new code).
// - questions.json: network-first with cache fallback, so new questions show up
//   as soon as you're online. Cached responses carry `X-Quiz-Source: cache`.
// - Question images (Wikimedia): cache-first in their own cache, which survives
//   VERSION bumps, so a painting downloads once and then works offline.
// Bump VERSION when you add or rename shell files.

const VERSION = 'v6';
const CACHE = `quiz-${VERSION}`;
const IMG_CACHE = 'images-v1';
const IMG_HOSTS = ['upload.wikimedia.org', 'thumb.wikimedia.org'];

const FONTS = [
  'AMS-Regular', 'Caligraphic-Bold', 'Caligraphic-Regular', 'Fraktur-Bold', 'Fraktur-Regular',
  'Main-Bold', 'Main-BoldItalic', 'Main-Italic', 'Main-Regular', 'Math-BoldItalic', 'Math-Italic',
  'SansSerif-Bold', 'SansSerif-Italic', 'SansSerif-Regular', 'Script-Regular',
  'Size1-Regular', 'Size2-Regular', 'Size3-Regular', 'Size4-Regular', 'Typewriter-Regular',
].map((f) => `vendor/katex/fonts/KaTeX_${f}.woff2`);

const SHELL = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'app.js', 'config.js', 'dates.js', 'scheduler.js', 'stats.js', 'storage.js', 'github.js', 'render.js',
  'data.js', 'router.js', 'ui.js', 'sound.js', 'game.js', 'session.js',
  'screens/today.js', 'screens/decks.js', 'screens/exam.js', 'screens/round.js', 'screens/progress.js', 'screens/add.js', 'screens/settings.js',
  'vendor/katex/katex.min.js', 'vendor/katex/katex.min.css',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  ...FONTS,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('quiz-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method === 'GET' && IMG_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirstImage(req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // GitHub API etc. go straight to network

  if (url.pathname.endsWith('/questions.json')) {
    event.respondWith(networkFirst(req));
    return;
  }
  event.respondWith(staleWhileRevalidate(req, event));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) await cache.put(req, res.clone());
    return res;
  } catch {
    const cached = await cache.match(req, { ignoreSearch: true });
    if (!cached) return new Response('{"version":1,"questions":[]}', { status: 503, headers: { 'Content-Type': 'application/json' } });
    const headers = new Headers(cached.headers);
    headers.set('X-Quiz-Source', 'cache');
    return new Response(await cached.blob(), { status: 200, headers });
  }
}

// Images are fetched with CORS (the <img> tags use crossorigin="anonymous"), so
// responses are readable and cached at their real size, not as padded opaque ones.
async function cacheFirstImage(req) {
  const cache = await caches.open(IMG_CACHE);
  const cached = await cache.match(req.url);
  if (cached) return cached;
  try {
    const res = await fetch(req.url, { mode: 'cors', credentials: 'omit' });
    if (res.ok) await cache.put(req.url, res.clone());
    return res;
  } catch {
    return new Response('', { status: 504 });
  }
}

async function staleWhileRevalidate(req, event) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? 'index.html' : req;
  const cached = await cache.match(key, { ignoreSearch: true });
  // `no-cache` revalidates with the server (ETag) instead of trusting the HTTP
  // cache, which GitHub Pages fills with max-age=600.
  const update = fetch(req, { cache: 'no-cache' })
    .then((res) => {
      if (res.ok && res.type === 'basic') cache.put(key, res.clone());
      return res;
    })
    .catch(() => null);
  if (cached) {
    event.waitUntil(update);
    return cached;
  }
  return (await update) || new Response('Offline', { status: 503 });
}
