import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read = file => readFileSync(new URL('../'+file, import.meta.url),'utf8');

test('The staff page stays separate from the training shell and does not collect input before access checks',()=>{
  const html=read('safeguarding.html');
  assert.match(read('index.html'),/href="https:\/\/suite\.behaviouralintelligencelab\.com\/safeguarding\.html"/);
  assert.match(html,/Records are locked/);
  assert.match(html,/does not notify anyone or send a referral/);
  assert.doesNotMatch(html,/<(?:form|input|textarea|iframe)\b/i);
  assert.equal(html.match(/<script\b/g)?.length,1);
  assert.match(html,/src="\/js\/safeguarding\.js"/);
  const source=read('js/safeguarding.js')+read('js/safeguarding-client.js')+read('js/live-admin.js');
  assert.doesNotMatch(source,/innerHTML|localStorage|sessionStorage|indexedDB|navigator\.mediaDevices|sendBeacon|bil-auth|console\.|document\.cookie/);
  assert.match(source,/addEventListener\('safeguardinglock', endSession\)/);
  assert.doesNotMatch(read('sw.js'),/safeguarding|live-admin/i);
});
test('The deployed staff document has a dedicated, restrictive policy and cannot be cached or embedded',()=>{
  const headers=JSON.parse(read('vercel.json')).headers.filter(rule=>new RegExp('^'+rule.source+'$').test('/safeguarding.html')).flatMap(rule=>rule.headers);
  const values=key=>headers.filter(h=>h.key===key).map(h=>h.value);
  const policy=values('Content-Security-Policy');
  assert.equal(policy.length,1);
  const directives=policy[0].split('; ');
  for(const d of ["default-src 'none'","worker-src 'none'","script-src 'self'","frame-ancestors 'none'","form-action 'none'","connect-src 'self' https://lgzowigtdsrpzckgauhy.supabase.co wss://lgzowigtdsrpzckgauhy.supabase.co/realtime/v1/websocket"])assert.ok(directives.includes(d),d);
  assert.match(values('Cache-Control').at(-1),/no-store/);
  assert.match(values('Permissions-Policy').at(-1),/camera=\(\), microphone=\(\), display-capture=\(\)/);
});
