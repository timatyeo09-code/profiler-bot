const CACHE='bil-v4.2.4-continuity-20261215';
const ASSETS=['/active-support.html','/active-support.css','/js/active-content.js','/js/active-core.js','/js/active-checklist.js','/js/active-support.js','/','/index.html','/cases.html','/marac-assurance.html','/marac.css','/js/bil-marac.js','/js/bil-marac-assurance.js','/dashboard.html','/profiler.html','/government-demo.html','/governance.html','/guided-demo.html','/product-brief.html','/cloud.html','/admin.html','/mobile.css','/config.js','/js/bil-cloud.js','/manifest.webmanifest','/icon.svg'];
ASSETS.push('/continuity.html','/continuity.css','/js/bil-continuity.mjs','/js/bil-continuity-core.mjs');
const STATIC=/\.(css|m?js|svg|png|webmanifest)$/;
self.addEventListener('install',e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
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
    }).catch(()=>caches.match(e.request).then(hit=>hit||caches.match('/index.html')))
  );
});

