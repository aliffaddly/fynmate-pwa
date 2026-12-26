const cacheName='fynmate-VERSION'
const files= /*ASSETS*/;
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(c=>c.addAll(files))))
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const key of await caches.keys()) if(key.startsWith('fynmate-') && key!==cacheName) await caches.delete(key)
  await self.clients.claim()
})()))
// Never put auth callbacks, tokens, account information or financial API responses in Cache Storage.
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url)
  if(url.origin!==location.origin || event.request.method!=='GET' || !files.includes(url.pathname)) return
  event.respondWith(caches.open(cacheName).then(async c=>(await c.match(url.pathname))??fetch(event.request)))
})
