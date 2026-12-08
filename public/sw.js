// 简单离线壳：静态文件优先走网络，失败时用缓存；API 不缓存
const C = 'inv-v1';
const FILES = ['/', '/index.html', '/style.css', '/app.js', '/i18n.js', '/manifest.json', '/icon-192.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.pathname.startsWith('/api/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    const cp = r.clone(); caches.open(C).then((c) => c.put(e.request, cp)); return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))));
});
