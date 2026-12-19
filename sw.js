const CACHE='bil-v4.3-video-20261219';
const ASSETS=['/active-support.html','/active-support.css','/js/bil-auth.js','/js/bil-auth.js?v=43','/js/active-content.js','/js/active-core.js','/js/active-checklist.js','/js/active-support.js','/','/index.html','/cases.html','/marac-assurance.html','/marac.css','/js/bil-marac.js','/js/bil-marac-assurance.js','/dashboard.html','/profiler.html','/video.html','/video.css','/js/video.js','/js/video-core.js','/js/video-sam.js','/js/video-face.js','/js/video-signals.js','/government-demo.html','/governance.html','/guided-demo.html','/product-brief.html','/cloud.html','/admin.html','/mobile.css','/config.js','/js/bil-cloud.js','/manifest.webmanifest','/icon.svg'];
const STATIC=/\.(css|js|svg|png|webmanifest)$/;
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(url.protocol==='blob:')return; // local practice clips must never enter the cache
  if(url.pathname.startsWith('/api/'))return;                 // engine calls: network only, never cached
  if(url.origin!==self.location.origin)return;                // leave fonts/CDNs to the browser
  if(STATIC.test(url.pathname)){
    // Static assets: instant from cache, refreshed in the background.
    e.respondWith(caches.match(e.request).then(hit=>{
      const refresh=fetch(e.request).then(r=>{if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{})}return r}).catch(()=>hit);
      return hit||refresh;
    }));
    return;
  }
  // HTML: network first for freshness, cache as offline fallback.
  e.respondWith(
    fetch(e.request).then(r=>{
      if(r.ok){const copy=r.clone();caches.open(CACHE).then(c=>c.put(e.request,copy)).catch(()=>{})}
      return r;
    }).catch(()=>caches.match(e.request).then(hit=>hit||caches.match(url.pathname==='/video.html'?'/video.html':'/index.html')))
  );
});
