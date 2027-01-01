import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import policyTools from '../tools/browser-policy.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = f => readFileSync(new URL('../' + f,import.meta.url),'utf8');
const config = JSON.parse(read('vercel.json'));
function headers(route) {
  return Object.fromEntries(config.headers.filter(item => item.source === route).flatMap(rule=>rule.headers.map(({key,value}) => [key.toLowerCase(),value])));
}
const site = headers('/(.*)');
const policy = headers(policyTools.pagePath)['content-security-policy'];
const directives = Object.fromEntries(policy.split('; ').map(rule => {
  const [name,...tokens] = rule.split(' ');
  return [name,tokens];
}));

test('Browser policy is in sync with portal pages, embedded tools and auth client', () => {
  assert.deepEqual(config,policyTools.build(root),'Review scripts and run node tools/browser-policy.cjs --write');
  assert.ok(Buffer.byteLength(policy) < 4096);
  assert.ok(directives['script-src'].some(v => v.startsWith("'sha256-")));
  assert.equal(directives['script-src-attr'][0],"'unsafe-hashes'");
  for (const v of directives['script-src-attr'].slice(1)) assert.match(v,/^'sha256-[A-Za-z0-9+/]{43}='$/);
  for (const key of ['script-src','script-src-attr','connect-src','worker-src']) {
    for (const item of directives[key]) {
      assert.ok(!item.includes('*') && !["'unsafe-inline'","'unsafe-eval'",'http:','https:','data:'].includes(item));
    }
  }
});

test('Frames, forms, browser permissions and sensitive responses are restricted', () => {
  for (const key of ['default-src','form-action','frame-src','frame-ancestors']) assert.deepEqual(directives[key],["'self'"]);
  for (const key of ['base-uri','object-src']) assert.deepEqual(directives[key],["'none'"]);
  assert.equal(site['x-content-type-options'],'nosniff');
  assert.equal(site['x-frame-options'],'SAMEORIGIN');
  assert.equal(site['referrer-policy'],'no-referrer');
  const defaultPermissions = headers(policyTools.cameraDeniedPath)['permissions-policy'];
  assert.match(defaultPermissions,/camera=\(\)/);
  assert.match(defaultPermissions,/display-capture=\(\)/);
  assert.match(headers('/observation.html')['permissions-policy'],/display-capture=\(self\)/);
  assert.match(defaultPermissions,/microphone=\(self\)/);
  assert.match(headers('/observation.html')['permissions-policy'],/camera=\(self\)/);
  assert.match(headers('/observation.html')['permissions-policy'],/microphone=\(self\)/);
  assert.match(headers('/movement-lab.html')['permissions-policy'],/camera=\(self\), microphone=\(\)/);
  assert.match(headers('/facial-training.html')['permissions-policy'],/camera=\(self\), microphone=\(\), geolocation=\(\), display-capture=\(\)/);
  const denied = new RegExp('^' + policyTools.cameraDeniedPath + '$');
  assert.equal(denied.test('/facial-training.html'),false);
  for (const route of ['/facial-training.htmlx','/facial-training.html/','/','/evidence-network.html','/index.html','/video.html','/observation.html/','/observation.htmlx','/behaviour-read.html/','/behaviour-read.htmlx']) assert.ok(denied.test(route));
  for (const route of ['/observation.html','/behaviour-read.html']) {
    assert.equal(denied.test(route),false);
    assert.match(headers(route)['permissions-policy'],/camera=\(self\)/);
    assert.match(headers(route)['permissions-policy'],/display-capture=\(self\)/);
  }
  assert.equal(headers('/api/(.*)')['cache-control'],'no-store');
});

test('Local video, sampled stills and integrity-checked video resources are allowed', () => {
  assert.ok(directives['script-src'].includes("'wasm-unsafe-eval'"));
  for (const key of ['media-src','connect-src','script-src']) assert.ok(directives[key].includes('blob:'));
  assert.ok(directives['img-src'].includes('data:'));
  const face = read('js/video-face.js');
  for (const key of ['LIB','MODEL']) {
    const url = face.match(new RegExp("const " + key + " = '([^']+)'"))[1];
    assert.ok(directives['connect-src'].includes(url + (key === 'LIB' ? '/' : '')));
  }
});

test('Field tools pass record positions as data and dashboard renders text nodes', () => {
  const tools = [...read('index.html').matchAll(/\b(child|adult|da):\s*"([a-zA-Z0-9+/=]{1000,})"/g)];
  assert.equal(tools.length,3);
  for (const [,id,b64] of tools) {
    const html = Buffer.from(b64,'base64').toString('utf8');
    assert.doesNotMatch(html,/onclick="[^"]*\$\{/);
    assert.match(html,/markError\(Number\(this.dataset.index\)\)/);
    assert.ok(html.includes((id === 'child' ? 'removeAdult' : 'removePerson') + '(Number(this.dataset.index))'));
  }
  const dashboard = read('dashboard.html');
  assert.doesNotMatch(dashboard,/\.innerHTML\s*=/);
  assert.match(dashboard,/\.textContent = text/);
  assert.match(dashboard,/row.href = 'cases.html#' \+ encodeURIComponent/);
});

test('Only the speech worker can load its external runtime or model',()=>{
  const page=new RegExp('^'+policyTools.pagePath+'$');
  for(const path of ['/','/account.html','/video.html','/observation.html','/js/studio.js','/js/studio-asr-worker.js/'])assert.ok(page.test(path));
  assert.equal(page.test('/js/studio-asr-worker.js'),false);
  assert.doesNotMatch(policy,/huggingface|xethub/);
  const worker=headers('/js/studio-asr-worker.js')['content-security-policy'];
  assert.match(worker,/default-src 'none'/);
  assert.match(worker,/transformers@3[.]7[.]2/);
  assert.doesNotMatch(worker,/supabase|unsafe-inline|'unsafe-eval'|[*]/);
});

test('The new dashboard has a separate restrictive model policy without widening other pages',()=>{
  const dashboard=headers(policyTools.behaviourPath)['content-security-policy'];
  assert.equal(dashboard,policyTools.behaviourPolicy());
  assert.match(dashboard,/script-src-attr 'none'/);
  assert.doesNotMatch(dashboard,/supabase|huggingface|'unsafe-eval'|[*]/);
  assert.match(dashboard,/hand_landmarker\/hand_landmarker\/float16\/1\/hand_landmarker.task/);
  assert.match(dashboard,/pose_landmarker\/pose_landmarker_lite\/float16\/1\/pose_landmarker_lite.task/);
  assert.doesNotMatch(policy,/hand_landmarker|pose_landmarker/);
  const page=new RegExp('^'+policyTools.pagePath+'$');
  assert.equal(page.test('/behaviour-read.html'),false);
  assert.equal(page.test('/behaviour-read.htmlx'),true);
  assert.ok(Buffer.byteLength(dashboard)<4096);
});
