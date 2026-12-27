import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/command-cases.js';
import { networkNotes, reviewNetwork } from '../api/_network-review.js';

const uid = '00000000-c001-4000-8000-000000000001';
const runId = '00000000-0000-4000-8000-000000000002';
const notes = ['The proposal was read aloud.', 'Sam asked for time to read it.'];
const body = {op:'network', consent:true, fictional:true, runId, notes};
const ids = ['change','priorities','axes','consistency','language','safety','alternatives','questions'];
const env = {
  SUPABASE_URL:'https://storage.invalid', SUPABASE_ANON_KEY:'sb_publishable_mock',
  SUPABASE_SERVICE_ROLE_KEY:'service-mock', ANTHROPIC_API_KEY:'anthropic-mock',
  BIL_USAGE_ENABLED:'true', BIL_OWNER_USER_IDS:'', VERCEL_ENV:'production'
};
const originalEnv = {...process.env};
const originalFetch = globalThis.fetch;
const json = (data,status=200) => ({ok:status===200,status,json:async()=>data});

function responseFor(payload) {
  const result = {};
  for (const id of ids.filter(k => payload.system.includes('\n'+k+' — '))) {
    result[id] = {
      finding: id === 'safety' ? null : 'Sam asked for time to read the proposal.',
      alternative: 'A written copy may be useful.',
      question: 'What would you like to do next?',
      evidence: id === 'safety' ? [] : [1,2]
    };
  }
  return result;
}

let calls, models, membershipReads, options;
beforeEach(() => {
  Object.assign(process.env,env);
  calls = [];
  models = [];
  membershipReads = 0;
  options = {};
  globalThis.fetch = async (url, init) => {
    const {hostname,pathname} = new URL(url);
    const payload = init.body && JSON.parse(init.body);
    calls.push({pathname,payload,init});
    if (hostname === 'api.anthropic.com' && pathname === '/v1/messages') {
      models.push(payload);
      if (options.providerError) return json({error:'private internal details'},503);
      const generated = responseFor(payload);
      options.mutate?.(generated);
      return json({
        stop_reason: options.truncated ? 'max_tokens' : 'end_turn',
        content:[{type:'text',text:JSON.stringify(generated)}]
      });
    }
    if (hostname !== 'storage.invalid') throw Error('Unexpected external request');
    switch(pathname) {
      case '/auth/v1/user': return json({id:uid,email:'member@example.invalid'});
      case '/rest/v1/profiles': return json([{id:uid,account_status:'active',subscription_tier:'professional',...options.profile}]);
      case '/rest/v1/bil_command_members':
        membershipReads++;
        return json([{
          active: !options.inactive && !(options.revoked && membershipReads > 1),
          review_day:new Date().toISOString().slice(0,10),runs:membershipReads === 1 ? [] : [runId]
        }]);
      case '/rest/v1/rpc/bil_command_claim': return json(!options.denied);
      case '/rest/v1/bil_usage_events': return json(null);
      case '/rest/v1/bil_command_cases': return json([]);
      default: throw Error('Unexpected database method');
    }
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const key of Object.keys(env)) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

async function send(data=body,headers={},method='POST') {
  const req = {method,body:data,query:{},headers:{
    'x-bil':'1','content-type':'application/json',authorization:'Bearer test',
    origin:'https://suite.invalid',host:'suite.invalid',...headers
  }};
  const res = {
    setHeader(key,value) { this[key]=value; },
    status(status) { this.code=status; return this; },
    json(data) { this.body=data; }
  };
  await handler(req,res);
  assert.equal(res['Cache-Control'],'private, no-store');
  return res;
}

test('one validated review runs three requests in parallel with a single quota claim and no case storage', async () => {
  const res = await send();
  assert.equal(res.code,200);
  assert.equal(res.body.remaining,9);
  assert.deepEqual(res.body.agents.map(a=>a.id),ids);
  for (const item of res.body.agents) {
    assert.deepEqual(item.refs,item.id==='safety'?[]:[1,2]);
    assert.ok(item.question.endsWith('?'));
    assert.deepEqual(Object.keys(item).sort(),['alternative','finding','id','question','refs']);
  }
  assert.equal(membershipReads,2);
  assert.equal(models.length,3);
  for (const payload of models) {
    const {format}=payload.output_config;
    assert.equal(format.type,'json_schema');
    assert.equal(format.schema.additionalProperties,false);
    assert.deepEqual(format.schema.required.sort(),Object.keys(responseFor(payload)).sort());
    for (const schema of Object.values(format.schema.properties)) {
      assert.deepEqual(schema.properties.evidence.items.enum,[1,2]);
    }
    assert.doesNotMatch(JSON.stringify(format),/proposal|Sam/);
    assert.equal(payload.model,'claude-haiku-4-5-20251001');
    assert.deepEqual(JSON.parse(payload.messages[0].content),{notes:notes.map((text,i)=>({line:i+1,text}))});
    assert.doesNotMatch(JSON.stringify(payload),/member@example|service-mock|Bearer test/);
  }
  assert.deepEqual(calls.filter(c=>c.pathname.endsWith('_claim')).map(c=>c.payload),[{p_user:uid,p_run:runId}]);
  const events = calls.filter(c=>c.pathname.endsWith('_usage_events'));
  assert.equal(events.length,1);
  assert.equal(events[0].payload.event,'analysis_requested');
  assert.equal(calls.some(c=>c.pathname.endsWith('_cases')),false);
  assert.ok(calls.filter(c=>c.pathname.startsWith('/rest/')).every(c=>!JSON.stringify(c.payload||{}).includes('Sam')));
});

test('parallel dispatch starts all three specialists before awaiting the first result', async () => {
  const mock = globalThis.fetch;
  let unlock;
  const barrier = new Promise(resolve => {unlock=resolve;});
  let started=0;
  globalThis.fetch = async (...args) => { started++; await barrier; return mock(...args); };
  const pending = reviewNetwork(notes);
  unlock();
  assert.equal(started,3);
  assert.equal((await pending).length,8);
});

test('sign-in, profile, roster, origin, header and configuration checks precede AI and quota', async () => {
  assert.equal((await send(body,{authorization:''})).code,401);
  assert.equal((await send(body,{origin:'https://other.invalid'})).code,403);
  assert.equal((await send(body,{'x-bil':''})).code,403);
  assert.equal((await send(body,{'content-type':'text/plain'})).code,403);
  options.profile={account_status:'inactive'};
  assert.equal((await send()).code,403);
  options.profile={subscription_tier:'unknown'};
  assert.equal((await send()).code,403);
  options={inactive:true};
  assert.equal((await send()).code,403);
  options={};
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await send()).code,403);
  assert.equal(models.length,0);
  assert.ok(!calls.some(c=>c.pathname.endsWith('_claim')));
});

test('input and consent are strictly bounded before quota is used', async () => {
  for (const patch of [
    {consent:false},{fictional:'true'},{runId:'invalid'},{user_id:uid},{notes:'text'},
    {notes:[]},{notes:[' ']},{notes:[null]},{notes:['a\nb']},{notes:['a'.repeat(401)]},
    {notes:Array(13).fill('a')},{notes:Array(8).fill('a'.repeat(400))}
  ]) assert.equal((await send({...body,...patch})).code,400);
  assert.equal(networkNotes({...body,notes:Array(12).fill('a'.repeat(250))}).length,12);
  assert.equal(models.length,0);
  assert.ok(!calls.some(c=>c.pathname.endsWith('_claim')));
});

test('a duplicate or spent daily quota does not dispatch the model or log another review', async () => {
  options.denied=true;
  assert.equal((await send()).code,429);
  assert.equal(models.length,0);
  assert.ok(!calls.some(c=>c.pathname.endsWith('_usage_events')));
});

test('invalid, ungrounded, unsafe and incomplete results cannot replace a review', async () => {
  for (const [id,mutate] of [
    ['change',o=>{delete o.change;}],
    ['safety',o=>{o.safety.finding='Someone may be at risk.';}],
    ['language',o=>{o.language.evidence=[3];}],
    ['language',o=>{o.language.finding='The speaker said “invented”.';}],
    ['language',o=>{o.language.evidence=[];}],
    ['language',o=>{o.language.evidence=[1,1];}],
    ['language',o=>{o.language.evidence=['1'];}],
    ['language',o=>{o.language.evidence=[1];o.language.finding='They “asked for time”.';}],
    ['language',o=>{o.language.evidence=[{line:1,excerpt:'invented'}];}],
    ['change',o=>{o.change.question='Are you upset?';}],
    ['change',o=>{o.change.finding='They are lying.';}],
    ['change',o=>{o.change.alternative='<script>';}],
    ['change',o=>{o.change.extra='injection';}]
  ]) {
    options.mutate=o=>{if(o[id]) mutate(o);};
    const res=await send();
    assert.equal(res.code,502);
    assert.equal(res.body.remaining,9);
    assert.ok(!res.body.agents);
  }
  options={truncated:true};
  assert.equal((await send()).code,502);
  options={providerError:true};
  const res=await send();
  assert.equal(res.code,502);
  assert.doesNotMatch(res.body.error,/private internal/);
});

test('member removal during review prevents result disclosure', async () => {
  options.revoked=true;
  const res=await send();
  assert.equal(res.code,403);
  assert.ok(!res.body.agents);
  assert.equal(models.length,3);
});

test('the existing case library still returns its shared quota without invoking reviews', async () => {
  const res=await send({}, {}, 'GET');
  assert.equal(res.code,200);
  assert.deepEqual(res.body,{cases:[],configured:true,canAnalyse:true,limit:10,remaining:10});
  assert.equal(models.length,0);
});
