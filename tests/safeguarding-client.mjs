// Synthetic inputs only, with a new document and an isolated module per test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const endpoint = '/api/safeguarding';
const supabaseUrl = 'https://lgzowigtdsrpzckgauhy.supabase.co';
const auth = supabaseUrl + '/auth/v1/';
const config = {enabled:true, supabaseUrl, supabaseAnonKey:'sb_publishable_test'};
const factor = {id:'test-factor', status:'verified', factor_type:'totp'};
const email = 'test@example.invalid';
const password = 'test-only';
const identity = {serviceId:'one'};
const list = {identity, cases:[], staff:[], total:0};
const error = status => ({status});
const failed = status => Response.json({error:'private test value'}, {status});
let counter = 0;

async function setup(t) {
  const calls = [], events = {}, queue = [];
  const state = {blank:0, reloaded:0};
  const addEventListener = (name, handler) => { events[name] = handler; };
  const old = {fetch:globalThis.fetch, window:globalThis.window, document:globalThis.document};
  t.after(() => {Object.assign(globalThis,old)});
  t.mock.timers.enable({apis:['Date','setTimeout'], now:1700000000000});
  globalThis.window = {addEventListener, dispatchEvent:event=>events[event.type]?.(event),
    location:{reload(){state.reloaded++;}}};
  globalThis.document = {addEventListener, hidden:false,
    body:{replaceChildren(...args){assert.equal(args.length,0);state.blank++;}}};
  globalThis.fetch = async (url, init) => {
    calls.push({url,init,body:init.body && JSON.parse(init.body)});
    if (url === auth+'logout?scope=local') return new Response(null,{status:204});
    const reply = queue.shift();
    if (typeof reply === 'function') return reply();
    assert.notEqual(reply, undefined, 'unexpected fetch '+url);
    return reply instanceof Response ? reply : Response.json(reply);
  };
  const client = await import('../js/safeguarding-client.js?doc='+counter++);
  const tick = ms => t.mock.timers.tick(ms);
  const hide = flag => {document.hidden = flag;events.visibilitychange()};
  const prepare = async (factors = [{...factor,id:'unready',status:'unverified'},factor]) => {
    queue.push(config, {access_token:'password-session',user:{factors}}, {id:'first'});
    assert.deepEqual(await client.availability(),{enabled:true});
    return client.signIn(email,password);
  };
  async function start(data=list) {
    assert.deepEqual(await prepare(),{challenge:true});
    queue.push({access_token:'verified-session'}, data);
    return client.verify('012345');
  }
  return {client,calls,events,state,tick,queue,hide,prepare,start};
}

test('Disabled or foreign configuration never receives credentials', async t => {
  const {client,queue,calls} = await setup(t);
  queue.push({enabled:false});
  assert.deepEqual(await client.availability(),{enabled:false});
  await assert.rejects(client.signIn(email,password),error(400));
  for (const invalid of [{supabaseUrl:supabaseUrl+'.invalid'}, {supabaseUrl:supabaseUrl+'/auth'},
    {supabaseAnonKey:'sb_secret_never'}, {supabaseAnonKey:''}]) {
    queue.push({...config,...invalid});
    await assert.rejects(client.availability(),error(503));
    await assert.rejects(client.signIn(email,password),error(400));
  }
  assert.ok(calls.every(({url,init})=>url===endpoint && init.method==='GET' && !init.body));
});

test('A password or an unverified or non-TOTP factor never admits staff',async t=>{
  const {client,prepare,calls} = await setup(t);
  await assert.rejects(prepare([{...factor,status:'unverified'},{...factor,factor_type:'phone'}]),error(403));
  await assert.rejects(client.request('list'),error(401));
  await assert.rejects(client.verify('123456'),error(400));
  assert.deepEqual(calls.map(c=>c.url),[endpoint,auth+'token?grant_type=password',auth+'logout?scope=local']);
  assert.equal(calls[2].init.headers.Authorization,'Bearer password-session');
});

test('Separate password and TOTP grants, failed code consumes challenge, no state persistence',async t=>{
  const {client,calls,queue,prepare,hide} = await setup(t);
  await prepare();
  hide(true); hide(false);
  await assert.rejects(client.request('list'),error(401));
  for (const invalid of ['12345','12345x','1234567',123456]) await assert.rejects(client.verify(invalid),error(400));
  queue.push(failed(403),{id:'next'},{access_token:'verified-session',refresh_token:'never-use'},list);
  await assert.rejects(client.verify('023456'),error(400));
  assert.deepEqual(await client.verify('012345'),list);
  const grant=auth+'token?grant_type=password', totp=auth+'factors/test-factor/';
  assert.deepEqual(calls.map(c=>c.url),[endpoint,grant,totp+'challenge',totp+'verify',totp+'challenge',totp+'verify',endpoint]);
  assert.deepEqual(calls[1].body,{email,password});
  assert.equal(calls[1].init.headers.apikey,config.supabaseAnonKey);
  assert.deepEqual(calls[5].body,{code:'012345',challenge_id:'next'});
  for (const call of calls.slice(2,6)) assert.equal(call.init.headers.Authorization,'Bearer password-session');
  assert.equal(calls.at(-1).init.headers.Authorization,'Bearer verified-session');
  assert.equal(calls.at(-1).init.mode,'same-origin');
  assert.equal(calls.at(-1).init.headers.apikey,undefined);
  assert.deepEqual(calls.at(-1).body,{op:'list'});
  assert.doesNotMatch(JSON.stringify(calls),/never-use/);
  for (const {init, url} of calls) {
    assert.equal(init.cache,'no-store');assert.equal(init.credentials,'omit');
    assert.equal(init.redirect,'error');
    assert.equal(init.referrerPolicy,url===endpoint && init.method==='POST'?'strict-origin':'no-referrer');
  }
  const source=readFileSync(new URL('../js/safeguarding-client.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/localStorage|sessionStorage|refresh_token|indexedDB|document\.cookie|BILAuth|window\.supabase|console\./);
});

test('An offered service must be selected once and all operations stay bound to it',async t=>{
  const {client,calls,queue,start} = await setup(t);
  const choices={services:[{id:'one',name:'Alpha'},{id:'two',name:'Beta'}]};
  assert.deepEqual(await start(choices),choices);
  await assert.rejects(client.request('list',{service:'other'}),error(400));
  await assert.rejects(client.request('read',{id:'record'}),error(400));
  queue.push(list,{entries:[]});
  await client.request('list',{service:'one'});
  await assert.rejects(client.request('list',{service:'two'}),error(400));
  await assert.rejects(client.request('list',{op:'change'}),error(400));
  await client.request('audit',{id:'record',page:1});
  assert.deepEqual(calls.at(-1).body,{op:'audit',service:'one',id:'record',page:1});
});

test('Earlier event pages are prepended, including after writes. Never mix versions or follow a stuck cursor',async t=>{
  const {client,start,calls,queue} = await setup(t);
  await start();
  const page = (events,before,version=5) => ({record:{id:'case',events,before,version}});
  queue.push(page([4,5],4),page([2,3],2),page([1],null));
  assert.deepEqual(await client.request('change',{id:'case',version:4,key:'retry-once'}),page([1,2,3,4,5],null));
  assert.deepEqual(calls.slice(-2).map(c=>c.body),[4,2].map(before=>({op:'read',id:'case',service:'one',before})));
  queue.push(page([4,5],4),page([1,2,3],null,6));
  await assert.rejects(client.request('read',{id:'case'}),error(409));
  queue.push(page([4,5],4),page([4,5],4));
  await assert.rejects(client.request('read',{id:'case'}),error(503));
});

test('Errors never echo backend or transport details. Uncertain saves are not retried automatically',async t=>{
  const {client,start,calls,queue} = await setup(t);
  await start();
  const before = calls.length;
  for (const [reply,status] of [[failed(400),400],[failed(413),400],[failed(409),409],[failed(500),503],
    [new Response('private test value'),503],[()=>{throw Error('private test value')},503]]) {
    queue.push(reply);
    await assert.rejects(client.request('create',{key:'entry'}),e=>{
      assert.equal(e.status,status);
      assert.doesNotMatch(e.message,/private test/);
      return true;
    });
  }
  assert.equal(calls.length,before+6);
});

for (const status of [401,403]) test('Access refusal '+status+' synchronously blanks and revokes only this session',async t=>{
  const {client,start,queue,calls,state,tick} = await setup(t);
  await start();
  queue.push(failed(status));
  await assert.rejects(client.request('list'),error(status));
  assert.equal(state.blank,1);
  assert.equal(calls.at(-1).url,auth+'logout?scope=local');
  assert.equal(calls.at(-1).init.headers.Authorization,'Bearer verified-session');
  assert.equal(calls.at(-1).init.keepalive,true);
  await assert.rejects(client.request('list'),error(401));
  tick(300);assert.equal(state.reloaded,1);
});

test('Lock discards even late in-flight success, with no further reads',async t=>{
  const {client,start,calls,state,queue} = await setup(t);
  await start();
  let cleared = false;
  window.addEventListener('safeguardinglock',()=>{cleared=true;client.lock()});
  let finish;
  queue.push(()=>new Promise(resolve=>{finish=resolve}));
  const late=client.request('read',{id:'case'});
  const signal=calls.at(-1).init.signal;
  client.lock();client.lock();
  assert.ok(cleared);assert.ok(signal.aborted);assert.equal(state.blank,1);
  finish(Response.json({record:{id:'case',version:3,events:[3],before:3}}));
  await assert.rejects(late,error(401));
  assert.equal(calls.at(-1).url,auth+'logout?scope=local');
});

test('Background locks records, reloads on return and survives Back/forward cache restoration',async t=>{
  const {start,hide,state,events,tick} = await setup(t);
  await start();
  hide(true);assert.equal(state.blank,1);
  tick(700);assert.equal(state.reloaded,0);
  events.pagehide();events.pageshow({persisted:true});
  hide(false);tick(300);assert.equal(state.reloaded,1);
});

for (const event of ['pagehide','popstate']) test(event+' locks even while waiting for a code',async t=>{
  const {prepare,state,events,calls} = await setup(t);
  await prepare();events[event]();
  assert.equal(state.blank,1);
  assert.equal(calls.at(-1).url,auth+'logout?scope=local');
});

test('Five minutes of inactivity locks even if synthetic events are dispatched',async t=>{
  const {start,state,events,tick} = await setup(t);
  await start();
  tick(299999);events.keydown({isTrusted:false});assert.equal(state.blank,0);
  tick(1);assert.equal(state.blank,1);
});
test('Activity can extend a session only to 45 minutes',async t=>{
  const {start,state,events,tick} = await setup(t);
  await start();
  for(let i=0;i<11;i++){
    tick(4*60_000);
    events.pointerdown({isTrusted:true});
    assert.equal(state.blank,0);
  }
  tick(60_000);assert.equal(state.blank,1);
});

test('Explicit setup verifies a time-based authenticator and reveals only the ID, never opens records',async t=>{
  const {client,calls,queue}=await setup(t);
  const setupKey='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  queue.push(config,{access_token:'initial',user:{id:'example-user',email_confirmed_at:'2026-02-01',factors:[]}},
    {id:'first',totp:{secret:setupKey}},{id:'challenge'},{access_token:'verified'});
  await client.availability();
  assert.deepEqual(await client.signIn(email,password,'setup'),{challenge:true,setupKey});
  assert.deepEqual(await client.verify('123456'),{enrolled:true,userId:'example-user'});
  assert.equal(calls.filter(c=>c.url===endpoint).length,1);
  assert.ok(!JSON.stringify(calls).includes(setupKey));
  await assert.rejects(client.request('list'),error(401));
  await assert.rejects(client.manage({action:'overview'}),error(401));
});
test('A management sign-in never opens a register, including on refresh',async t=>{
  const {client,calls,queue}=await setup(t);
  const result={owner:true,organisations:[]};
  queue.push(config,{access_token:'initial',user:{factors:[factor]}},{id:'challenge'},{access_token:'verified'},result,result);
  await client.availability();
  await client.signIn(email,password,'manage');
  assert.deepEqual(await client.verify('123456'),result);
  await client.manage({action:'overview'});
  for (const item of calls.slice(-2)) {
    assert.equal(item.url,'/api/live-admin');
    assert.deepEqual(item.body,{op:'admin',action:'overview'});
  }
  await assert.rejects(client.request('read',{id:'one'}),error(401));
});
test('Live updates use a private staff channel. Only a refresh hint causes an authenticated recheck',async t=>{
  const {client,queue,tick}=await setup(t);
  const old=globalThis.WebSocket;
  t.after(()=>{globalThis.WebSocket=old});
  let socket,joins=[],changes=0,closed=false;
  globalThis.WebSocket=class {
    constructor(url){socket=this;assert.ok(!url.includes('verified-session'))}
    send(data){joins.push(JSON.parse(data))}
    close(){closed=true}
  };
  const id='00000000-0000-4000-8000-000000000001';
  queue.push(config,{access_token:'initial',user:{id,factors:[factor]}},{id:'challenge'},{access_token:'verified-session'},list);
  await client.availability();await client.signIn(email,password);await client.verify('123456');
  client.subscribe(()=>changes++);
  socket.onopen();
  const topic='realtime:bil-live:'+id;
  assert.equal(joins[0].payload.config.private,true);
  assert.equal(joins[0].topic,topic);
  const receive=m=>socket.onmessage({data:JSON.stringify(m)});
  receive({topic,event:'phx_reply',ref:'1',payload:{status:'ok'}});
  receive({topic:'different',event:'broadcast',payload:{event:'refresh'}});tick(200);
  assert.equal(changes,0);
  receive({topic,event:'broadcast',payload:{event:'refresh'}});tick(200);
  assert.equal(changes,1);
  client.lock();assert.ok(closed);
});

test('Comparison is only available before binding. It returns role-scoped totals without fields from records',async t=>{
  const {client,calls,queue,start}=await setup(t);
  const choices={services:[{id:'one'},{id:'two'}]};
  const totals={service:'one',purpose:'casework',role:'lead',open:7,due:1,closed:8};
  const assigned={service:'two',purpose:'safeguarding',role:'practitioner'};
  await assert.rejects(client.compareServices(),error(401));
  await start(choices);
  const stamp='a'.repeat(64);
  queue.push({...totals,stamp,cases:['private']},{...totals,...assigned,stamp});
  const pending=client.compareServices();
  await assert.rejects(client.request('list',{service:'one'}),error(400));
  assert.deepEqual(await pending,[totals,assigned]);
  assert.deepEqual(calls.slice(-2).map(c=>c.body),['one','two'].map(service=>({op:'compare',service})));
  queue.push({...totals,stamp,due:8},{...assigned,stamp});
  await assert.rejects(client.compareServices(),error(503));
  queue.push({...totals,stamp,service:'elsewhere'},{...assigned,stamp});
  await assert.rejects(client.compareServices(),error(503));
  queue.push(list);
  await client.request('list',{service:'one'});
  await assert.rejects(client.compareServices(),error(400));
  await assert.rejects(client.request('list',{service:'two'}),error(400));
});
test('Revocation clears the comparison and ends the staff session',async t=>{
  const {client,queue,state,start}=await setup(t);
  await start({services:[{id:'one'},{id:'two'}]});
  queue.push(failed(403),{service:'two',role:'practitioner',purpose:'casework',stamp:'a'.repeat(64)});
  await assert.rejects(client.compareServices());
  assert.equal(state.blank,1);
  await assert.rejects(client.request('list',{service:'one'}),error(401));
});

