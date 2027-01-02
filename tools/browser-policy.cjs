// Run from the repository root after reviewing edits to inline scripts or handlers.
// node tools/browser-policy.cjs --write
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const auth = 'https://lgzowigtdsrpzckgauhy.supabase.co';
const media = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/';
const model = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const sha = code => "'sha256-" + crypto.createHash('sha256').update(code,'utf8').digest('base64') + "'";

function policy(root) {
  const read = name => fs.readFileSync(path.join(root, name),'utf8').replace(/\r\n?/g,'\n');
  const scripts = new Set(), handlers = new Set(), sdk = new Set();
  // The existing static templates use double-quoted event handlers with no entities.
  // Avoid silent drift when changing their syntax.
  const pages = fs.readdirSync(root).filter(name => name.endsWith('.html')).sort();
  if (!pages.includes('index.html')) throw Error('Run in the portal root');
  for (const name of [...pages, 'js/bil-auth.js']) {
    const source = read(name);
    for (const [url] of source.matchAll(/https:\/\/cdn\.jsdelivr\.net\/npm\/@supabase\/supabase-js@[\w.\/-]+/g)) sdk.add(url);
    if (!name.endsWith('.html')) continue;
    collect(source, name);
    if (name === 'index.html') {
      const apps = [...source.matchAll(/\b(child|adult|da):\s*"([a-zA-Z0-9+/=]{1000,})"/g)];
      if (apps.length !== 3) throw Error('Expected three embedded field tools');
      for (const [,id,b64] of apps) collect(Buffer.from(b64,'base64').toString('utf8').replace(/\r\n?/g,'\n'), id);
    }
  }
  function collect(source, name) {
    // Only accept complete script blocks in our static templates. Stop at
    // the first HTML end tag boundary and reject unexpected closing syntax.
    const opening = /<script(?=[\t\n\f\r />])([^>]*)>/gi;
    const closing = /<\/script(?=[\t\n\f\r />])/gi;
    let start;
    while ((start = opening.exec(source))) {
      closing.lastIndex = opening.lastIndex;
      const end = closing.exec(source);
      const suffix = end && /^[\t\n\f\r ]*>/.exec(source.slice(closing.lastIndex));
      if (!suffix) throw Error('Review script closing tag in '+name);
      const attrs = start[1];
      const body = source.slice(opening.lastIndex, end.index);
      opening.lastIndex = closing.lastIndex + suffix[0].length;
      if (body.trim() && !/\bsrc\s*=/i.test(attrs)) scripts.add(sha(body));
    }
    for (const [,body] of source.matchAll(/\son[a-z]+\s*=\s*(?:"([^"]*)"|[^\s>]+)/gi)) {
      if (!body || /\$\{|&(?:#|[a-z]+;)/i.test(body)) throw Error('Review inline handler in '+name);
      handlers.add(sha(body));
    }
  }
  return [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    // Integrity-checked local video analysis loads blob modules and WebAssembly.
    ["script-src 'self' blob: 'wasm-unsafe-eval'", ...sdk, ...scripts].join(' '),
    handlers.size ? ["script-src-attr 'unsafe-hashes'", ...handlers].join(' ') : "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    ["connect-src 'self' blob:", auth, media, model].join(' ')
  ].join('; ');
}
// An isolated HTTP worker loads pinned model assets before it receives sound.
// Keep these CDN and WASM allowances off all user-facing and account pages.
const workerPath = '/js/studio-asr-worker.js';
const legacyPagePath = '/((?!js/studio-asr-worker\\.js$).*)';
const behaviourPath = '/behaviour-read.html';
const oldPagePath = '/((?!js/studio-asr-worker\\.js$|behaviour-read\\.html$).*)';
const previousCameraPath = '/((?!(?:movement-lab|observation|behaviour-read)\\.html$).*)';
const oldCameraPath = '/((?!(?:movement-lab|observation|behaviour-read|facial-training)\\.html$).*)';
const staffOnlyPagePath = '/((?!js/studio-asr-worker\\.js$|behaviour-read\\.html$|safeguarding\\.html$).*)';
const pagePath = '/((?!js/studio-asr-worker\\.js$|behaviour-read\\.html$|safeguarding\\.html$|reset-password\\.html$).*)';
const staffOnlyCameraDeniedPath = '/((?!(?:movement-lab|observation|behaviour-read|facial-training|safeguarding)\\.html$).*)';
const cameraDeniedPath = '/((?!(?:movement-lab|observation|behaviour-read|facial-training|safeguarding|reset-password)\\.html$).*)';
const recoveryPath='/reset-password.html';
const recoveryPolicy=["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "connect-src 'self' "+auth,"frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
  "object-src 'none'", "worker-src 'none'"].join('; ');
const recordsPath='/safeguarding.html';
const recordsPolicy = ["default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self'",
  "connect-src 'self' "+auth+" "+auth.replace('https:','wss:')+"/realtime/v1/websocket", "frame-ancestors 'none'", "base-uri 'none'", "form-action 'none'",
  "object-src 'none'", "worker-src 'none'"].join('; ');
// The measurement dashboard has no inline scripts or handlers. Its optional
// hand/pose model requests are isolated from all other portal pages.
function behaviourPolicy() {
  const models = [model,
    'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'];
  return ["default-src 'self'", "base-uri 'none'", "object-src 'none'",
    "form-action 'self'", "frame-ancestors 'self'", "frame-src 'self'",
    "worker-src 'self' blob:", "manifest-src 'self'",
    "script-src 'self' blob: 'wasm-unsafe-eval'", "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com", "img-src 'self' data: blob:",
    "media-src 'self' blob:", ["connect-src 'self' blob:",media,...models].join(' ')
  ].join('; ');
}
function speechPolicy(){
  const runtime = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/';
  const assets = ['cas-server.xethub.hf.co','cas-server.xethub-eu.hf.co',
    'transfer.xethub.hf.co','transfer.xethub-eu.hf.co','us.aws.cdn.hf.co',
    'us.gcp.cdn.hf.co','cdn-lfs-us-1.hf.co','cdn-lfs-eu-1.hf.co',
    'cas-bridge.xethub.hf.co','cdn-lfs.hf.co'].map(host=>'https://'+host);
  return ["default-src 'none'","base-uri 'none'","frame-ancestors 'none'",
    "script-src blob: 'wasm-unsafe-eval'",
    ["connect-src",runtime,"https://huggingface.co/Xenova/whisper-tiny.en/",...assets].join(' ')
  ].join('; ');
}
function build(root) {
  const config = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  const headers = config.headers.find(r => r.source === '/(.*)').headers;
  function set(key,value) {
    const entry = headers.find(h => h.key.toLowerCase() === key.toLowerCase());
    if (entry) entry.value = value;
    else headers.push({key,value});
  }
  const csp = 'Content-Security-Policy';
  const previous = headers.findIndex(h=>h.key===csp);
  if(previous>=0)headers.splice(previous,1);
  config.headers=config.headers.filter(r=>![legacyPagePath,oldPagePath,staffOnlyPagePath,pagePath,workerPath,behaviourPath,recordsPath,recoveryPath].includes(r.source));
  config.headers.push({source:pagePath,headers:[{key:csp,value:policy(root)}]},
    {source:workerPath,headers:[{key:csp,value:speechPolicy()}]},
    {source:behaviourPath,headers:[{key:csp,value:behaviourPolicy()}]});
  // Movement Lab and facial training are camera-only. Only two other labs allow display capture. Every other
  // route retains the existing denial; overlapping headers cannot widen it.
  const permissions = 'geolocation=(), display-capture=(), payment=(), usb=(), microphone=(self), fullscreen=(self), clipboard-read=(), clipboard-write=(self)';
  const old = headers.findIndex(h => h.key.toLowerCase() === 'permissions-policy');
  if (old >= 0) headers.splice(old,1);
  const legacyCameraPath = '/((?!observation\\.html$).*)';
  const cameraRoutes = [cameraDeniedPath,'/observation.html',behaviourPath,'/movement-lab.html','/facial-training.html'];
  // Keep the dashboard CSP rule, removing only the old permission rules.
  config.headers = config.headers.filter(r => ![legacyCameraPath,previousCameraPath,oldCameraPath,staffOnlyCameraDeniedPath,...cameraRoutes].includes(r.source) || !r.headers.some(h=>h.key==='Permissions-Policy'));
  config.headers.push(
    {source:cameraRoutes[0],headers:[{key:'Permissions-Policy',value:'camera=(), '+permissions}]},
    {source:cameraRoutes[1],headers:[{key:'Permissions-Policy',value:'camera=(self), '+permissions.replace('display-capture=()', 'display-capture=(self)')}]},
    {source:cameraRoutes[2],headers:[{key:'Permissions-Policy',value:'camera=(self), '+permissions.replace('display-capture=()', 'display-capture=(self)')}]},
    ...cameraRoutes.slice(3).map(source=>({source,headers:[{key:'Permissions-Policy',value:'camera=(self), microphone=(), geolocation=(), display-capture=(), payment=(), usb=(), clipboard-read=()'}]}))
  );
  config.headers.push({source:recordsPath,headers:[
    {key:csp,value:recordsPolicy},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), display-capture=(), geolocation=(), payment=(), usb=(), clipboard-read=(), clipboard-write=()'},
    {key:'Cache-Control',value:'private, no-store, max-age=0'},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'Cross-Origin-Opener-Policy',value:'same-origin'}
  ]});
  config.headers.push({source:recoveryPath,headers:[
    {key:csp,value:recoveryPolicy},
    {key:'Permissions-Policy',value:'camera=(), microphone=(), display-capture=(), geolocation=(), payment=(), usb=(), clipboard-read=()'},
    {key:'Cache-Control',value:'private, no-store, max-age=0'},
    {key:'X-Frame-Options',value:'DENY'},
    {key:'Cross-Origin-Opener-Policy',value:'same-origin'}
  ]});
  set('Referrer-Policy','no-referrer');
  return config;
}
if (require.main === module) {
  const root = process.cwd();
  const data = JSON.stringify(build(root),null,2)+'\n';
  if (process.argv.includes('--write')) fs.writeFileSync(path.join(root,'vercel.json'),data);
  else process.stdout.write(data);
}
module.exports = {build,policy,pagePath,workerPath,behaviourPath,behaviourPolicy,cameraDeniedPath};
