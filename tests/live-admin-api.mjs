import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import handler from '../api/live-admin.js';
const db='https://lgzowigtdsrpzckgauhy.supabase.co',host='suite.behaviouralintelligencelab.com';
const owner=randomUUID(), lead=randomUUID(), session=randomUUID(), tag='never-return-test-value';
const overview={op:'admin', action:'overview'};
const grant={op:'admin',action:'grant',organisation:'Fixture team',userId:lead,name:'Example',email:'lead@example.invalid'};
test('Only the verified two-step identity can request its own management actions', async t=>{
  const env=process.env,old=globalThis.fetch;
  t.after(()=>{process.env=env;globalThis.fetch=old});
  process.env={SUPABASE_URL:db,SUPABASE_ANON_KEY:'sb_publishable_test',SUPABASE_SERVICE_ROLE_KEY:tag,
    BIL_SAFEGUARDING_ENABLED:'true',BIL_OWNER_USER_IDS:owner,VERCEL_ENV:'production'};
  let actor=owner,calls=[],refuse=false;
  globalThis.fetch=async (url,options)=>{
    if (url===db+'/auth/v1/user') return Response.json({id:actor});
    if (url.startsWith(db+'/rest/v1/profiles?'))return Response.json([{id:actor,account_status:'active',subscription_tier:'demo'}]);
    assert.equal(url,db+'/rest/v1/rpc/bil_live_admin');
    assert.equal(options.headers.apikey,tag);
    const params=JSON.parse(options.body);
    calls.push(params);
    if(refuse)return Response.json({error:tag},{status:403});
    return Response.json(params.p_owner?{owner:true,organisations:[]}:{owner:false,services:[]});
  };
  async function call(body=overview,claims={},headers={},expected=403){
    const parts={role:'authenticated',aal:'aal2',sub:actor,session_id:session,...claims};
    const token='fake.'+Buffer.from(JSON.stringify(parts)).toString('base64url')+'.test';
    let status,value,out={};
    const res={setHeader(k,v){out[k]=v},status(n){status=n;return this},json(v){value=v}};
    await handler({url:'/api/live-admin',method:'POST',headers:{host,origin:'https://'+host,
      'content-type':'application/json',authorization:'Bearer '+token,...headers},body},res);
    assert.match(out['Cache-Control'],/no-store/);
    assert.equal(status,expected);
    assert.ok(!JSON.stringify(value).includes(tag));
  }
  for(const h of [{host:'profiler-bot.vercel.app'},{origin:'https://unrelated.invalid'},{'sec-fetch-site':'cross-site'}])await call(overview,{},h);
  for(const claims of [{aal:'aal1'},{sub:lead},{session_id:''},{role:'anon'}])await call(overview,claims);
  await call({...grant,p_owner:true},{},{},400);
  await call({...grant,userId:owner},{},{},400);
  process.env.VERCEL_ENV='preview';await call();
  process.env.VERCEL_ENV='production';process.env.BIL_SAFEGUARDING_ENABLED='false';await call();
  process.env.BIL_SAFEGUARDING_ENABLED='true';
  actor=lead;
  await call(grant,{owner:true});
  assert.equal(calls.length,0);
  await call(overview,{owner:true},{},200);
  assert.deepEqual(calls.pop(),{p_owner:false,p_actor:lead,p_session:session,p:overview});
  actor=owner;
  await call(grant,{},{},200);
  assert.deepEqual(calls.pop(),{p_owner:true,p_actor:owner,p_session:session,p:grant});
  refuse=true;await call();
});

test('Production management ID and current admin tier are both required for service controls',async t=>{
  const env=process.env, old=globalThis.fetch;
  t.after(()=>{process.env=env;globalThis.fetch=old});
  const manager=randomUUID(), orgId=randomUUID(), service=randomUUID();
  const hold={op:'admin',action:'ownerServiceHold',orgId,service,held:true};
  const row={id:service,name:'Fictional service',scope:'adult',purpose:'casework',
    nation:'Wales',enabled:false,held:true,staffCount:4};
  const client={id:orgId,name:'Fictional client',leadName:'Test lead',enabled:true,serviceCount:1};
  const directory={owner:true,organisations:[{...client,services:[row]}]};
  const privateData={owner:true,notes:tag,organisations:[{...client,staff:[tag],
    services:[{...row,route:tag,staff:[tag],records:[tag]}]}]};
  process.env={SUPABASE_URL:db,SUPABASE_ANON_KEY:'sb_publishable_test',SUPABASE_SERVICE_ROLE_KEY:tag,
    BIL_SAFEGUARDING_ENABLED:'true',BIL_OWNER_USER_IDS:owner,VERCEL_ENV:'production',
    BIL_LIVE_MANAGEMENT_OWNER_ID:manager};
  let actor=manager,tier='admin',reply=privateData,calls=[];
  globalThis.fetch=async(url,options)=>{
    if(url===db+'/auth/v1/user')return Response.json({id:actor});
    if(url.startsWith(db+'/rest/v1/profiles?'))return Response.json([{id:actor,account_status:'active',subscription_tier:tier}]);
    calls.push({url,payload:JSON.parse(options.body)});
    return reply===409?Response.json({error:tag},{status:409}):Response.json(reply);
  };
  async function run(body,status=403,claims={}){
    const payload={role:'authenticated',aal:'aal2',sub:actor,session_id:session,...claims};
    const token='fake.'+Buffer.from(JSON.stringify(payload)).toString('base64url')+'.test';
    let code,value,headers={};
    const res={setHeader(k,v){headers[k]=v},status(n){code=n;return this},json(v){value=v}};
    await handler({url:'/api/live-admin',method:'POST',headers:{host,origin:'https://'+host,
      authorization:'Bearer '+token,'content-type':'application/json'},body},res);
    assert.equal(code,status);
    assert.match(headers['Cache-Control'],/no-store/);
    assert.ok(!JSON.stringify(value).includes(tag));
    return value;
  }
  await run(hold,403,{aal:'aal1'});
  await run({...hold,held:'false'},400);
  await run({...hold,orgId:''},400);
  await run({...hold,p_actor:owner},400);
  await run({...grant,userId:manager.toUpperCase()},400);
  await run({op:'admin',action:'serviceStatus',service,enabled:true});
  await run({op:'admin',action:'read',service},400);
  tier='demo'; await run(hold); await run(overview);
  tier='admin'; actor=lead; await run(hold,403,{owner:true});
  await run({op:'admin',action:'setStaff',service,userId:manager,name:'Fake',email:'test@example.invalid',role:'lead'},400);
  actor=owner; await run(hold);
  actor=manager;process.env.VERCEL_ENV='preview';await run(hold);
  process.env.VERCEL_ENV='production';
  assert.deepEqual(calls,[]);
  for(const p of [overview,grant,hold,{...hold,held:false},{op:'admin',action:'organisationStatus',orgId,enabled:false}]){
    assert.deepEqual(await run(p,200),directory);
    assert.deepEqual(calls.pop(),{url:db+'/rest/v1/rpc/bil_live_owner',payload:{p_actor:manager,p_session:session,p}});
  }
  reply=409; await run(hold,409);
  reply={owner:true,organisations:[client]};await run(overview,503);
  reply={owner:false,services:[row]};await run(overview,503);
  reply=privateData;actor=owner;
  assert.deepEqual(await run(overview,200),{owner:true,organisations:[client]});
  assert.equal(calls.pop().url,db+'/rest/v1/rpc/bil_live_admin');
});
