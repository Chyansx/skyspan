// 构建时注入站点文件及完整性摘要。新版本整批缓存成功后才允许替换当前版本。
const VERSION = '__BUILD_HASH__';
const FILES = ['__PRECACHE_LIST__'];
const SCOPE = self.registration.scope;
const PREFIX = 'skyspan:' + SCOPE + ':';
const CACHE = PREFIX + VERSION;
const INDEX = new URL('index.html', SCOPE).href;
const urls = new Set(FILES.map(([path]) => new URL(path, SCOPE).href));

async function saveFiles() {
  const cache = await caches.open(CACHE);
  const requests = FILES.map(([path, integrity]) =>
    new Request(new URL(path, SCOPE), { integrity, cache: 'reload', mode: 'same-origin' }));
  // addAll 原子提交。404、意外的 HTML 回退、发布中途文件不一致都会阻止安装。
  await cache.addAll(requests);
}

self.addEventListener('install', event => {
  event.waitUntil(saveFiles().catch(async error => {
    await caches.delete(CACHE);
    throw error;
  }));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key => key.startsWith(PREFIX) && key !== CACHE);
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'APPLY_UPDATE') event.waitUntil(self.skipWaiting());
  if (!event.ports[0]) return;
  if (event.data?.type === 'RESTORE') {
    event.waitUntil(saveFiles().then(
      () => event.ports[0].postMessage({ ready: true }),
      () => event.ports[0].postMessage({ ready: false })
    ));
    return;
  }
  if (event.data?.type !== 'OFFLINE_STATUS') return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const stored = new Set((await cache.keys()).map(request => request.url));
    event.ports[0].postMessage({ ready: [...urls].every(url => stored.has(url)) });
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  let key = url.href;
  if (request.mode === 'navigate') {
    url.search = '';
    url.hash = '';
    if (url.href !== SCOPE && url.href !== INDEX) return;
    key = INDEX;
  }
  if (!urls.has(key)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    return (await cache.match(key)) || fetch(request);
  })());
});
