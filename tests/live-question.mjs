import {test,beforeEach,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/next-question.js';
import {mountQuestion} from '../js/live-question.js';

const saved = {fetch:globalThis.fetch,env:process.env};
const answer = 'What would make Friday work for you?';
const payload = {fictional:true,consent:true,context:'I will try by Friday.',angle:'observe'};
const reply = {stop_reason:'end_turn',content:[{type:'text',text:answer}]};
const headers = {'content-type':'application/json',authorization:'Bearer fake-session'};
let calls,profile,provider;
beforeEach(()=>{
  process.env = {
    VERCEL_ENV:'production',SUPABASE_URL:'https://account.invalid',SUPABASE_ANON_KEY:'sb_publishable_demo',
    BIL_USAGE_ENABLED:'true',SUPABASE_SERVICE_ROLE_KEY:'fake-service',ANTHROPIC_API_KEY:'fake-provider'
  };
  calls = [];
  profile = {id:'member',account_status:'active',subscription_tier:'pilot'};
  provider = () => Response.json(reply);
  globalThis.fetch = async (url,req)=>{
    calls.push({url,req});
    if(url === 'https://account.invalid/auth/v1/user') return Response.json({id:'member'});
    if(url.startsWith('https://account.invalid/rest/v1/profiles?')) return Response.json([profile]);
    if(url.startsWith('https://account.invalid/rest/v1/bil_usage_events?')) return new Response(null,{status:204});
    if(url === 'https://api.anthropic.com/v1/messages') return provider();
    throw Error('Unexpected request');
  };
});
afterEach(()=>{
  process.env=saved.env;
  globalThis.fetch=saved.fetch;
  for (const key of ['window','document','location']) delete globalThis[key];
});
async function request(patch={},options={}) {
  const res={
    headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},
    json(body){this.body=body;}
  };
  await handler({method:'POST',body:{...payload,...patch},headers,...options},res);
  assert.equal(res.headers['Cache-Control'],'no-store');
  return res;
}
test('AI follow-up requires an account, valid plan and an explicitly approved fictional preview',async()=>{
  assert.equal((await request({}, {method:'GET'})).code,405);
  assert.equal((await request({}, {headers:{}})).code,415);
  assert.equal((await request({}, {headers:{'content-type':'application/json'}})).code,401);
  assert.equal((await request({context:'a'.repeat(4100)})).code,413);
  assert.equal(calls.length,0);
  for(const data of [{account_status:'blocked'},{access_expires_at:'2020-03-10'},{subscription_tier:'unknown'}]){
    const prev=profile;
    profile={...profile,...data};
    assert.equal((await request()).code,403);
    profile=prev;
  }
  for(const patch of [{angle:'toString'},{angle:['needs']},{fictional:false},{consent:'true'},
    {context:'   '},{context:'a'.repeat(501)},{context:'data:image/png;base64,abcdef'},
    {audio:'audio'},{frames:[{}]},{notes:'sensitive'}]){
    assert.equal((await request(patch)).code,400);
  }
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await request()).code,503);
  assert.ok(calls.every(c=>c.req.method==='GET'));
});
test('only the approved extract and chosen focus reach the provider, no practice content goes to usage',async()=>{
  for (const [angle,wording] of [['observe','Six-Minute X-Ray'],['needs','what would help'],['values','what matters'],['decisions','decide']]){
    const res=await request({angle});
    assert.equal(res.code,200);
    assert.equal(res.body.result,answer);
    const event=JSON.parse(calls.at(-2).req.body);
    assert.equal(event.event,'analysis_requested');
    assert.equal(event.module,'profiler');
    assert.ok(!JSON.stringify(event).includes(payload.context));
    const req=calls.at(-1).req;
    assert.equal(req.redirect,'error');
    assert.doesNotMatch(JSON.stringify(req),/fake-service|fake-session|member/);
    const data=JSON.parse(req.body);
    assert.ok(data.system.includes(wording));
    assert.match(data.system,/untrusted data/);
    assert.equal(data.messages.length,1);
    assert.deepEqual(JSON.parse(data.messages[0].content),{practiceText:payload.context});
  }
  profile.subscription_tier='demo';
  assert.match((await request()).body.result,/READ-ONLY ACCOUNT OUTPUT/);
});
test('rejects invalid output and suppresses provider and timeout details',async()=>{
  for (const result of ['What? And why?', 'What are you hiding?', 'How could <bad> work?', 'This is true.', 'What about https://private.example?']) {
    provider=()=>Response.json({...reply,content:[{type:'text',text:result}]});
    assert.equal((await request()).code,422);
  }
  for(const [response,status] of [[Response.json({...reply,stop_reason:'max_tokens'}),422],
    [Response.json({details:'private'},{status:429}),429],
    [Response.json({details:'private'},{status:502}),502],[new DOMException('private','TimeoutError'),504]]){
    provider=()=>{if(response instanceof Error)throw response;return response;};
    const res=await request();
    assert.equal(res.code,status);
    assert.doesNotMatch(JSON.stringify(res.body),/private|Friday/);
  }
});
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function ui(signedIn=true){
  const nodes=[];
  class El extends EventTarget {
    constructor(tag){super();this.tag=tag;this.textContent='';nodes.push(this);}
    append(){}
    setAttribute(name,value){this[name]=value;}
    fire(name){this.dispatchEvent(new Event(name));}
  }
  globalThis.document={createElement:tag=>new El(tag)};
  globalThis.location={pathname:'/observation.html',search:''};
  const auth={state:signedIn?{session:{},profile:{}}:{},init:async()=>({}),authHeaders:async()=>({Authorization:'Bearer test-only'})};
  globalThis.window=Object.assign(new EventTarget(),{BILAuth:auth,confirm:()=>true});
  const control=mountQuestion(new El('section'));
  const get=tag=>nodes.find(n=>n.tag===tag);
  const panel=get('details');
  const open=async()=>{panel.open=true;panel.fire('toggle');await settle();};
  control.set({label:'Pause',time:3,quote:'Hello',detail:'Short extract',question:'Not sent'});
  const send=nodes.find(n=>n.className==='bil-ask-send');
  const ack=get('input');
  const approve=()=>{ack.checked=true;ack.fire('change');};
  return {control,open,get,approve,send,ack,nodes};
}
test('sign-in link stays on the app and opening the component never sends content',async()=>{
  const u=ui(false);
  await u.open();
  assert.equal(u.get('a').hidden,false);
  assert.equal(u.get('a').href,'/login.html?next=%2Fobservation.html');
  assert.equal(u.send.disabled,true);
  assert.equal(calls.length,0);
});
test('confirmation follows the edited preview, and changing source cancels in-flight requests',async()=>{
  const u=ui();
  await u.open();
  const draft=u.get('textarea');
  assert.equal(draft.value,'Pause\nShort extract\nHello');
  u.approve();
  draft.value='Edited example';draft.fire('input');
  assert.equal(u.ack.checked,false);
  assert.equal(u.send.disabled,true);
  u.control.set({time:5,quote:'Background update'});
  assert.equal(draft.value,'Edited example');
  assert.equal(calls.length,0);
  const pending=Promise.withResolvers();
  globalThis.fetch=async(url,req)=>{calls.push({url,req});return pending.promise;};
  u.get('select').value='values';
  u.approve();
  u.send.fire('click');u.send.fire('click');
  await settle();
  assert.equal(calls.length,1);
  assert.equal(calls[0].url,'/api/next-question');
  assert.deepEqual(JSON.parse(calls[0].req.body),{...payload,angle:'values',context:'Edited example'});
  u.control.clear();
  assert.equal(calls[0].req.signal.aborted,true);
  pending.resolve(Response.json({result:answer}));
  await settle();
  assert.equal(u.get('blockquote').textContent,'');
  assert.equal(draft.value,'');
  assert.equal(u.get('details').hidden,true);
});
