import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source = file => readFileSync(new URL('../'+file,import.meta.url),'utf8');

function store() {
  const items = new Map();
  return {getItem:k=>items.get(k)??null,setItem:(k,v)=>items.set(k,v),removeItem:k=>items.delete(k),
    key:i=>Array.from(items.keys())[i],get length(){return items.size;}};
}

async function open(localStorage, sessionStorage, id, verified=id) {
  const events = {}, location = {pathname:'/cases.html',replace(url){this.redirect=url;}};
  const profile = {id:verified,role:'practitioner',subscription_tier:'pilot'};
  const auth = {
    getSession:async()=>({data:{session:id?{user:{id},access_token:'test'}:null}}),
    onAuthStateChange:fn=>{events.auth=fn},
    signOut:async()=>({error:null})
  };
  const window = {supabase:{createClient:()=>({auth})}, addEventListener:(k,v)=>events[k]=v,dispatchEvent(){}};
  const fetch = async path=>Response.json(path==='/api/auth-config'?{enabled:true}:{profile,user:{id}});
  vm.runInNewContext(source('js/bil-auth.js'),{window,fetch,localStorage,sessionStorage,location,
    document:{documentElement:{style:{},dataset:{}}},CustomEvent:class{}});
  return {workspace:await window.BILAuth.workspace(),events,location};
}

test('guest, two accounts and legacy data stay separate in a shared browser',async()=>{
  const local=store(),tab=store(), key='bil-cases-v2';
  local.setItem(key,'existing unassigned');
  let guest=await open(local,tab);
  assert.equal(guest.workspace.getItem(key),null);
  guest.workspace.setItem(key,'guest');
  assert.equal((await open(local,store())).workspace.getItem(key),null);
  const first=await open(local,tab,'member-a');
  assert.equal(first.workspace.getItem(key),null);
  first.workspace.setItem(key,'first');
  const second=await open(local,tab,'member-b');
  assert.equal(second.workspace.getItem(key),null);
  second.workspace.setItem(key,'second');
  assert.equal((await open(local,tab,'member-a')).workspace.getItem(key),'first');
  assert.equal((await open(local,tab)).workspace.getItem(key),null);
  assert.equal(local.getItem(key),'existing unassigned');
});

test('unverified identity never opens account storage and sign-out closes stale views',async()=>{
  const local=store(),tab=store();
  local.setItem('bil-active-support-v1:member-a','saved');
  const mismatch=await open(local,tab,'member-a','member-b');
  assert.equal(mismatch.workspace.getItem('bil-active-support-v1'),null);
  const {workspace,location,events}=await open(local,tab,'member-a');
  assert.equal(workspace.getItem('bil-active-support-v1'),'saved');
  events.auth('SIGNED_OUT',null);
  assert.equal(location.redirect,'/login.html');
  assert.throws(()=>workspace.getItem('bil-active-support-v1'));
  assert.throws(()=>workspace.setItem('bil-active-support-v1','other'));
  assert.equal(local.getItem('bil-active-support-v1:member-a'),'saved');
});

test('the profiler does not restore report drafts or remember access codes',()=>{
  assert.doesNotMatch(source('profiler.html'),/bil-engine-last|bil-access-code/);
  assert.doesNotMatch(source('cases.html'),/bil-access-code/);
});

test('the offline cache only stores the approved public shell',async()=>{
  const listeners={};let assets;
  const self={location:{origin:'https://app.invalid'},addEventListener:(k,f)=>listeners[k]=f,skipWaiting(){}};
  const caches={open:async()=>({addAll:paths=>{assets=paths;}})};
  vm.runInNewContext(source('sw.js'),{self,caches,URL});
  let installing;
  listeners.install({waitUntil:job=>{installing=job}});
  await installing;
  assert.ok(assets.includes('/video.html'));
  for(const path of ['/api/me','/api/auth-config','/login.html?next=example','/owner.html','/account.html']){
    assert.ok(!assets.includes(path.split('?')[0]));
    listeners.fetch({request:{url:self.location.origin+path,method:'GET',headers:new Headers()},
      respondWith:()=>assert.fail('Unexpected cache handling')});
  }
});
