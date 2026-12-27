// Offline app shell. Bump VERSION when shipping changes.
const VERSION = 'v15';
const CACHE = `foodlog-${VERSION}`;
const SHELL = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/actions.js', 'js/camera.js', 'js/clip.js', 'js/conn.js', 'js/db.js', 'js/foods.js', 'js/gh.js', 'js/goals.js', 'js/household.js', 'js/image.js', 'js/ingredients.js',
  'js/mock.js', 'js/nutrition.js', 'js/paprika.js', 'js/plan.js', 'js/prefs.js', 'js/recipeParse.js', 'js/review.js', 'js/seed.js', 'js/shareRecipes.js', 'js/store.js', 'js/ui.js', 'js/util.js',
  'js/views/dinners.js', 'js/views/favorites.js', 'js/views/grocery.js', 'js/views/home.js', 'js/views/log.js', 'js/views/recipe.js', 'js/views/recipeEdit.js',
  'js/views/recipes.js', 'js/views/settings.js', 'js/views/stats.js', 'icons/icon-192.png', 'icons/icon-512.png',
];

// cache: 'reload' skips the browser's HTTP cache (GitHub Pages says max-age=600),
// so a new version never gets stored with files left over from the old one.
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Same-origin GETs: serve from cache right away, refresh the cache in the background.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = url.search && url.pathname.endsWith('/') ? new Request(url.origin + url.pathname) : e.request;
  e.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const hit = await cache.match(key, { ignoreSearch: true });
      const net = fetch(e.request, { cache: 'no-cache' }).then((res) => { if (res.ok) cache.put(key, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }),
  );
});
