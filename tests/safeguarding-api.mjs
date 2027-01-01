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
