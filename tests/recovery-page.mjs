import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const read=file=>readFileSync(new URL('../'+file,import.meta.url),'utf8');
const cfg=JSON.parse(read('vercel.json'));
function headers(path,key){
  return cfg.headers.filter(rule=>new RegExp('^'+rule.source+'$').test(path))
    .flatMap(rule=>rule.headers).filter(row=>row.key===key).map(row=>row.value);
}
test('Recovery is available at both login forms and keeps normal login scripts approved',()=>{
  const html=read('login.html');
  assert.match(html,/id="loginFields"[\s\S]*?href="https:\/\/suite\.behaviouralintelligencelab\.com\/reset-password.html"[^>]*>Forgot password\?/);
  const staff=read('js/safeguarding.js');
  assert.match(staff,/if \(!challenge\) \{\s*const forgot=el\('a','wide','Forgot password\?'\)/);
  assert.match(staff,/reset-password\.html\?from=/);
  const [policy]=headers('/login.html','Content-Security-Policy');
  for(const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)){
    const digest=createHash('sha256').update(script[1]).digest('base64');
    assert.ok(policy.includes("'sha256-"+digest+"'"));
  }
});
test('Reset page has an isolated policy and cannot be cached, embedded or submitted natively',()=>{
  const path='/reset-password.html', page=read('reset-password.html');
  const csp=headers(path,'Content-Security-Policy');
  assert.equal(csp.length,1);
  for(const directive of ["default-src 'none'","form-action 'none'","worker-src 'none'","script-src 'self'","frame-ancestors 'none'","connect-src 'self' https://lgzowigtdsrpzckgauhy.supabase.co"]){
    assert.ok(csp[0].split('; ').includes(directive));
  }
  assert.equal(headers(path,'X-Frame-Options').at(-1),'DENY');
  assert.match(headers(path,'Cache-Control').at(-1),/no-store/);
  assert.equal(headers(path,'Referrer-Policy').at(-1),'no-referrer');
  assert.equal(page.match(/<script\b/g).length,1);
  assert.equal(page.match(/<form [^>]*hidden>/g).length,3);
  assert.doesNotMatch(page,/bil-auth\.js|<iframe|onload=|onclick=/);
  assert.doesNotMatch(read('sw.js'),/reset-password|recovery-client/);
  assert.doesNotMatch(read('js/recovery-client.js')+read('js/reset-password.js'),/innerHTML|localStorage|sessionStorage|cookie|indexedDB|console\.|sendBeacon|\/api\/live-admin|\/api\/safeguarding/);
});
test('Legacy or site root recovery is routed before the usual login consumes a session',async()=>{
  for(const origin of ['https://suite.behaviouralintelligencelab.com','https://profiler-bot.vercel.app']){
    for(const pathname of ['/','/index.html','/login.html']){
      const moves=[];
      let config=false;
      const context={window:{addEventListener(){}},document:{documentElement:{style:{}}},URLSearchParams,URL,
        location:{origin,pathname,search:'?next=https://unrelated.invalid',hash:'#access_token=test.access.token&refresh_token=ignored&type=recovery',replace:path=>moves.push(path)},
        history:{replaceState:(data,title,path)=>moves.push(path)},fetch(){config=true}};
      vm.runInNewContext(read('js/bil-auth.js'),context);
      context.window.BILAuth.init();
      assert.deepEqual(moves,[pathname,'/reset-password.html#type=recovery&access_token=test.access.token']);
      assert.equal(config,false);
    }
  }
});
test('Normal email sign-in and signup links stay in the Suite login flow',()=>{
  for(const hash of ['#type=magiclink&access_token=fixture','#type=signup','#access_token=fixture','']){
    const moves=[];
    const context={window:{addEventListener(){}},URLSearchParams,location:{origin:'https://suite.behaviouralintelligencelab.com',
      pathname:'/login.html',search:'',hash,replace:path=>moves.push(path)}};
    vm.runInNewContext(read('js/bil-auth.js'),context);
    assert.equal(moves.length,0);
  }
});
