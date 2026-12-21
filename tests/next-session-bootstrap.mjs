import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bootNextSessionCard} from '../js/next-session.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
function deferred(){
  let resolve,reject;
  const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}
function fixture(auth){
  const shell={inert:false},loading={hidden:false,textContent:'Checking your workspace…'};
  const doc={getElementById:id=>({cardShell:shell,pageLoading:loading}[id]??null)};
  const win=auth?{BILAuth:auth}:{};
  const mounted=[],controller={snapshot:()=>({title:'Ready'})};
  const mount=options=>{mounted.push(options);return controller;};
  return {shell,loading,doc,win,mounted,controller,mount};
}
function assertLocked(u){
  assert.equal(u.shell.inert,true,'The editor must remain inert.');
  assert.equal(u.loading.hidden,false,'The loading/error notice must remain visible.');
  assert.equal(u.mounted.length,0,'No editor state may be mounted before binding storage.');
}

test('bootstrap keeps the editor locked until authentication and one workspace binding finish',async()=>{
  const loaded=deferred(),initialised=deferred(),bound=deferred(),calls=[];
  const auth={state:{closed:false},
    init(options){calls.push(['init',options]);return initialised.promise;},
    workspace(){calls.push(['workspace']);return bound.promise;}
  };
  const u=fixture(auth);
  const boot=bootNextSessionCard({...u,authLoader:()=>{calls.push(['load']);return loaded.promise;}});
  assertLocked(u);assert.deepEqual(calls,[['load']]);
  loaded.resolve();await tick();
  assertLocked(u);assert.deepEqual(calls,[['load'],['init',{requireAuth:false}]]);
  initialised.resolve({mode:'anonymous'});await tick();
  assertLocked(u);assert.deepEqual(calls,[['load'],['init',{requireAuth:false}],['workspace']]);
  bound.resolve({getItem:()=>null,setItem:()=>{}});
  const result=await boot;
  assert.equal(result,u.controller);assert.equal(u.mounted.length,1);
  assert.equal(u.mounted[0].doc,u.doc);assert.equal(u.mounted[0].win,u.win);
  assert.equal(u.shell.inert,false);assert.equal(u.loading.hidden,true);
  assert.equal(calls.filter(([action])=>action==='workspace').length,1);
});

test('missing authentication APIs never mount an unbound editor',async()=>{
  for(const auth of [undefined,{}, {init:async()=>({})}, {workspace:async()=>({})}]){
    const u=fixture(auth);
    await bootNextSessionCard({...u,authLoader:async()=>{}});
    assertLocked(u);assert.ok(u.loading.textContent.length);
    assert.notEqual(u.loading.textContent,'Checking your workspace…');
  }
});

test('an authentication-module failure leaves the page safely locked',async()=>{
  let initialisations=0;
  const u=fixture({state:{},init:async()=>{initialisations++;},workspace:async()=>({})});
  await bootNextSessionCard({...u,authLoader:async()=>{throw new Error('Module unavailable');}});
  assertLocked(u);assert.equal(initialisations,0);
  assert.notEqual(u.loading.textContent,'Checking your workspace…');
});

test('a rejected initialisation does not request workspace storage or unlock the page',async()=>{
  let bindings=0;
  const u=fixture({state:{},init:async()=>{throw new Error('Account could not be verified');},workspace:async()=>{bindings++;return {};}});
  await bootNextSessionCard({...u,authLoader:async()=>{}});
  assertLocked(u);assert.equal(bindings,0);
  assert.notEqual(u.loading.textContent,'Checking your workspace…');
});

test('a closed authentication state prevents mounting even if workspace resolves',async()=>{
  const u=fixture({state:{closed:true},init:async()=>({mode:'anonymous'}),workspace:async()=>({})});
  await bootNextSessionCard({...u,authLoader:async()=>{}});
  assertLocked(u);
  assert.notEqual(u.loading.textContent,'Checking your workspace…');
});

test('revocation while the workspace is opening cannot expose the editor',async()=>{
  const bound=deferred(),auth={state:{closed:false},init:async()=>({mode:'anonymous'}),workspace:()=>bound.promise};
  const u=fixture(auth),boot=bootNextSessionCard({...u,authLoader:async()=>{}});
  await tick();assertLocked(u);
  auth.state.closed=true;bound.reject(new Error('Session changed'));
  await boot;assertLocked(u);
  assert.notEqual(u.loading.textContent,'Checking your workspace…');
});

test('an account change before a pending workspace resolves fails closed',async()=>{
  const bound=deferred(),auth={state:{closed:false},init:async()=>({mode:'anonymous'}),workspace:()=>bound.promise};
  const u=fixture(auth),boot=bootNextSessionCard({...u,authLoader:async()=>{}});
  await tick();assertLocked(u);
  auth.state.closed=true;bound.resolve({getItem:()=>null,setItem:()=>{}});
  await boot;assertLocked(u);
});

test('verified guest initialisation can proceed without requiring an account',async()=>{
  const calls=[];
  const u=fixture({state:{closed:false,profile:null,session:null},
    init:async options=>{calls.push(options);return {mode:'anonymous'};},
    workspace:async()=>({getItem:()=>null,setItem:()=>{}})
  });
  const result=await bootNextSessionCard({...u,authLoader:async()=>{}});
  assert.deepEqual(calls,[{requireAuth:false}]);assert.equal(result,u.controller);
  assert.equal(u.shell.inert,false);assert.equal(u.loading.hidden,true);
});

test('a mounting failure does not unlock an incomplete editor',async()=>{
  const u=fixture({state:{closed:false},init:async()=>({mode:'anonymous'}),workspace:async()=>({})});
  await bootNextSessionCard({...u,authLoader:async()=>{},mount:()=>{throw new Error('Editor failed to render');}});
  assertLocked(u);
  assert.notEqual(u.loading.textContent,'Checking your workspace…');
});
