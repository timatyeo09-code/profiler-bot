import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/safeguarding.js';
const db='https://lgzowigtdsrpzckgauhy.supabase.co',host='suite.behaviouralintelligencelab.com';
const headers={host,origin:'https://'+host,'content-type':'application/json',authorization:'Bearer fake.test.only'};
const req={method:'POST',url:'/api/safeguarding',headers,body:{op:'list'}};
async function call(args={}) {
  let result={headers:{}};
  const res={setHeader(k,v){result.headers[k]=v},status(n){result.status=n;return this},json(v){result.value=v}};
  await handler({...req,...args},res);
  assert.match(result.headers['Cache-Control'],/no-store/);
  return result;
}
test('Only approved production origin, explicit release and authenticated JSON requests can reach the staff RPC',async t=>{
  const before=process.env, transport=globalThis.fetch;let seen=[];
  t.after(()=>{process.env=before;globalThis.fetch=transport});
  process.env={SUPABASE_URL:db,SUPABASE_ANON_KEY:'sb_publishable_test',VERCEL_ENV:'production'};
  globalThis.fetch=async(url,init)=>{seen.push({url,init});return Response.json({cases:[],total:0})};
  assert.deepEqual((await call({method:'GET'})).value,{enabled:false});
  assert.equal((await call()).status,403);
  process.env.BIL_SAFEGUARDING_ENABLED='true';
  process.env.VERCEL_ENV='preview';
  assert.equal((await call()).status,403);
  process.env.VERCEL_ENV='production';
  for(const h of [{host:'profiler-bot.vercel.app'},{origin:'https://example.org'},{authorization:''},{'content-type':'text/plain'},{'sec-fetch-site':'cross-site'}])
    assert.ok((await call({headers:{...headers,...h}})).status>=400);
  for(const v of [{method:'PATCH'},{url:'/api/safeguarding?id=bad'},{body:{op:'remove'}},{body:{op:'list',q:'x'.repeat(120000)}}])
    assert.ok((await call(v)).status>=400);
  assert.equal(seen.length,0);
  assert.equal((await call()).status,200);
  assert.equal(seen.length,1);
  const {url,init}=seen[0];
  assert.equal(url,db+'/rest/v1/rpc/bil_safeguarding');
  assert.deepEqual(JSON.parse(init.body),{p:req.body});
  assert.equal(init.headers.Authorization,headers.authorization);
  assert.equal(init.headers.apikey,process.env.SUPABASE_ANON_KEY);
  for(const status of [403,409,500]){
    globalThis.fetch=async()=>Response.json({error:'private test field'},{status});
    const r=await call();assert.equal(r.status,status===500?503:status);
    assert.doesNotMatch(JSON.stringify(r),/private test field/);
  }
  process.env.SUPABASE_ANON_KEY='sb_secret_not_public';
  assert.deepEqual((await call({method:'GET'})).value,{enabled:false});
});

const service='73218850-fcc8-4969-837f-574f58638119', body={op:'compare',service};
const actor='8afba967-76df-4f5c-bdc5-7e879d13b566',stamp='0'.repeat(64);
const counts={open:89,due:7,closed:12};
function summary(filter,role='lead',purpose='casework') {
  return {identity:{serviceId:service,id:actor,purpose,role,name:'Private name',serviceName:'Private service'},
    stamp,staff:[{name:'Private staff'}],total:counts[filter],cases:[]};
}
function mockCompare(t,reply) {
  const before=process.env, transport=globalThis.fetch, calls=[];
  t.after(()=>{process.env=before;globalThis.fetch=transport});
  process.env={SUPABASE_URL:db,SUPABASE_ANON_KEY:'sb_publishable_test',
    BIL_SAFEGUARDING_ENABLED:'true',VERCEL_ENV:'production'};
  globalThis.fetch=async(url,init)=>{
    const {p}=JSON.parse(init.body);
    calls.push({url,init,p});
    return reply(p.filter);
  };
  return calls;
}
test('Only a named service may be compared, through the existing gated route',async t=>{
  const calls=mockCompare(t,()=>{throw Error('No request expected')});
  for(const bad of [{op:'compare'},{...body,service:'all'},{...body,service:[service]},
    {...body,service:actor+' '},{...body,role:'lead'},{...body,page:0},{...body,filter:'all'},{...body,q:''}]) {
    assert.equal((await call({body:bad})).status,400);
  }
  assert.equal((await call({body,headers:{...headers,authorization:''}})).status,401);
  assert.equal((await call({body,headers:{...headers,origin:'https://example.org'}})).status,403);
  process.env.VERCEL_ENV='preview';
  assert.equal((await call({body})).status,403);
  assert.equal(calls.length,0);
});
test('Comparisons use the caller and project only service totals. Practitioner results never include counts',async t=>{
  let role,purpose;
  const calls=mockCompare(t,filter=>Response.json(summary(filter,role,purpose)));
  for ([role,purpose] of [['lead','casework'],['auditor','safeguarding'],['practitioner','casework']]) {
    calls.length=0;
    const r=await call({body});
    assert.equal(r.status,200);
    const limited=role==='practitioner';
    assert.deepEqual(r.value,{service,role,purpose,stamp,...(limited?{}:counts)});
    const filters=limited?['open']:['open','due','closed'];
    assert.deepEqual(calls.map(x=>x.p),filters.map(filter=>({op:'list',service,filter,page:1000000})));
    for (const {url,init} of calls) {
      assert.equal(url,db+'/rest/v1/rpc/bil_safeguarding');
      assert.equal(init.headers.Authorization,headers.authorization);
      assert.equal(init.headers.apikey,process.env.SUPABASE_ANON_KEY);
      assert.equal(init.cache,'no-store');
      assert.equal(init.redirect,'error');
      assert.equal(init.signal,calls[0].init.signal);
    }
  }
});
test('Malformed, inconsistent and revoked comparisons never leak partial results',async t=>{
  let change,where;
  const calls=mockCompare(t,filter=>{
    const data=summary(filter);
    return filter===where?change(data):Response.json(data);
  });
  for (const [target,fn,status] of [
    ['open',d=>Response.json({...d,identity:{...d.identity,serviceId:actor}}),503],
    ['open',d=>Response.json({...d,identity:{...d.identity,role:'owner'}}),403],
    ['open',d=>Response.json({...d,identity:{...d.identity,purpose:'training'}}),503],
    ['open',d=>Response.json({...d,identity:null}),503],
    ['open',d=>Response.json({...d,stamp:'invalid'}),503],
    ['open',d=>Response.json({...d,cases:[{subject:'Private subject'}]}),503],
    ['open',d=>Response.json({...d,cases:null}),503],
    ['due',d=>Response.json({...d,stamp:'1'.repeat(64)}),409],
    ['due',d=>Response.json({...d,identity:{...d.identity,id:service}}),409],
    ['due',d=>Response.json({...d,identity:{...d.identity,serviceId:actor}}),409],
    ['due',d=>Response.json({...d,identity:{...d.identity,role:'practitioner'}}),409],
    ['due',d=>Response.json({...d,identity:{...d.identity,purpose:'safeguarding'}}),409],
    ['due',d=>Response.json({...d,total:counts.open+1}),409],
    ...[-1,1.5,'4',null,Number.MAX_SAFE_INTEGER+1].map(total=>['closed',d=>Response.json({...d,total}),503]),
    ...[401,403,404,409,429,500].map(code=>['due',()=>Response.json({error:'Private message'},{status:code}),code===500?503:code]),
    ['closed',()=>{throw Error('Private network details')},503]
  ]) {
    where=target;change=fn;calls.length=0;
    const r=await call({body});
    assert.equal(r.status,status);
    assert.deepEqual(r.value,{error:'Request unavailable.'});
    assert.equal(calls.at(-1).p.filter,target);
  }
});
