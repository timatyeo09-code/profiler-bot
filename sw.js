const CACHE='bil-v4.18.0-engine-sam-20261224';
const ASSETS=['/css/suite-home.css','/privacy.html','/js/bil-auth.js?v=46','/conversation-review.html','/js/conversation-page.js','/css/conversation-page.css','/next-session.html','/next-session.css','/js/next-session-core.js','/js/next-session.js','/js/bil-auth.js?v=45','/behaviour-read.html','/behaviour-read.css','/js/behaviour-read.js','/js/behaviour-read-core.js','/interview.css','/js/interview-core.js','/js/interview-workspace.js','/js/practice-library.js','/js/conversation-tools.js','/conversation-review.css','/js/conversation-core.js','/js/conversation-review.js','/live.css','/live-question.css','/js/live-display.js','/js/live-question.js','/js/live-captions.js','/js/live-pcm.js','/js/live-events.js','/js/live-mesh.js','/studio.css','/studio-timeline.css','/js/studio.js','/js/studio-lens.js','/js/studio-trace.js','/js/studio-timeline.js','/js/studio-pitch.js','/js/studio-mic.js','/js/studio-speech.js','/js/studio-asr-worker.js','/js/studio-face.js','/js/studio-demo.js','/js/studio-portrait.js','/assets/tim-observation.webp','/observation.html','/observation.css','/js/observation.js','/js/observation-core.js','/active-support.html','/active-support.css','/js/bil-auth.js?v=44','/js/active-content.js','/js/active-core.js','/js/active-checklist.js','/js/active-support.js?v=44','/','/index.html','/cases.html','/marac-assurance.html','/marac.css','/js/bil-marac.js','/js/bil-marac-assurance.js?v=44','/dashboard.html','/profiler.html','/css/profiler.css','/js/profiler.js','/video.html','/video.css','/js/video.js','/js/video-core.js','/js/video-sam.js','/js/video-face.js','/js/video-signals.js','/government-demo.html','/governance.html','/guided-demo.html','/product-brief.html','/cloud.html','/admin.html','/mobile.css','/config.js','/js/bil-cloud.js?v=44','/manifest.webmanifest','/icon.svg'];
const shell = new Set(ASSETS);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('bil-') && key !== CACHE)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('authorization')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.protocol === 'blob:') return;
  // Cache only the public shell installed as one version. Never write actual
  // navigation URLs, account pages, API data, sign-in links or selected files.
  const key = url.pathname + url.search;
  const fallback = shell.has(key) ? key : (shell.has(url.pathname) ? url.pathname : null);
  if (!fallback) return;
  event.respondWith(fetch(req).catch(async () => {
    const hit = await (await caches.open(CACHE)).match(fallback);
    return hit || Response.error();
  }));
});
