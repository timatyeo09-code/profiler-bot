// Every response is synthetic. No network, stored session or real credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRecovery,readLink} from '../js/recovery-client.js';

const site='https://suite.behaviouralintelligencelab.com';
const legacy='https://profiler-bot.vercel.app';
const project='https://lgzowigtdsrpzckgauhy.supabase.co';
const auth=project+'/auth/v1/';
const config={enabled:true,supabaseUrl:project,supabaseAnonKey:'sb_publishable_synthetic'};
const token='synthetic.recovery.access', elevated='synthetic.verified.access';
const hash='synthetic-recovery-hash-no-real-user';
const factor={id:'device1',factor_type:'totp',status:'verified',friendly_name:'private label'};
const user={id:'subject-1',email:'fiction@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z'};
const password='test fixture only';
const invalid={code:'invalid'};
const failure=(status,error_code)=>Response.json({error_code,message:'private source details'},{status});
const parse=suffix=>readLink(new URL(site+'/reset-password.html'+suffix));

function fixture(origin=site,settings=config) {
  const requests=[], queue=[settings];
  const client=createRecovery(origin,async(url,options)=>{
    const headers=new Headers(options.headers);
    const body=options.body?JSON.parse(options.body):undefined;
    requests.push({url,method:options.method||'GET',body,headers,options});
    assert.equal(options.credentials,'omit');
    assert.equal(options.cache,'no-store');
    assert.equal(options.referrerPolicy,'no-referrer');
    assert.equal(options.redirect,'error');
    if(url==='/api/auth-config')assert.equal(options.mode,'same-origin');
    else {
      assert.ok(url.startsWith(auth),'Only the pinned authentication provider is contacted');
      assert.equal(headers.get('apikey'),config.supabaseAnonKey);
    }
    if(url===auth+'logout?scope=local')return new Response(null,{status:204});
    assert.ok(queue.length,'Unexpected request to '+url);
    const next=queue.shift();
    if(typeof next==='function')return next();
    return next instanceof Response?next:Response.json(next);
  });
  return {client,requests,queue};
}
async function start(person=user){
  const context=fixture();
  const {client,queue}=context;
  await client.init();
  queue.push(person);
  return {...context,details:await client.open({token})};
}

test('Only an explicit recovery link can enter reset mode',()=>{
  assert.deepEqual(parse(''),{});
  assert.deepEqual(parse('#type=recovery&access_token='+token+'&refresh_token=discarded&expires_in=3600'),{token});
  assert.deepEqual(parse('?type=recovery&token_hash='+hash),{hash});
  assert.deepEqual(parse('#type=recovery&token_hash='+hash),{hash});
  for(const suffix of ['#type=signup&access_token='+token,'#type=magiclink&access_token='+token,
    '#access_token='+token,'?type=recovery&access_token='+token,'?code=unsupported',
    '#error=access_denied&error_code=otp_expired','?error_code=otp_expired#type=recovery&access_token='+token,
    '#type=recovery&access_token=malformed','#type=recovery&access_token='+token+'&access_token='+token,
    '#type=recovery&access_token='+token+'%0D%0A','?type=recovery&token_hash=short',
    '#type=recovery&access_token='+token+'&type=signup','?type=recovery&token_hash='+hash+'&token_hash='+hash,
    '?type=recovery&token_hash='+hash+'#type=recovery&access_token='+token,
    '#type=recovery&access_token='+token+'&token_hash='+hash]) {
    assert.deepEqual(parse(suffix),{expired:true},suffix);
  }
});

test('Foreign origins and disabled, privileged or foreign configuration cannot submit credentials',async()=>{
  for(const origin of ['http://suite.behaviouralintelligencelab.com',site+'.invalid','https://preview.example.invalid']){
    const {client,requests}=fixture(origin);
    await assert.rejects(client.init());
    await assert.rejects(client.send(user.email));
    assert.equal(requests.length,0);
  }
  for(const edit of [{enabled:false},{supabaseUrl:project+'.invalid'},{supabaseUrl:project+'/auth'},
    {supabaseAnonKey:'sb_secret_synthetic'},{supabaseAnonKey:''},{supabaseAnonKey:'bad key'}]){
    const {client,requests}=fixture(site,{...config,...edit});
    await assert.rejects(client.init());
    await assert.rejects(client.send(user.email));
    assert.deepEqual(requests.map(r=>r.url),['/api/auth-config']);
  }
});

test('A recovery request sends only the email and always selects the canonical page',async()=>{
  for(const origin of [site,legacy]){
    const {client,requests,queue}=fixture(origin);
    await client.init();
    await assert.rejects(client.send('    '),invalid);
    await assert.rejects(client.send(null),invalid);
    queue.push({user,access_token:'ignored'},failure(404,'user_not_found'),
      failure(400,'email_not_confirmed'),failure(403,'user_banned'));
    for(let i=0;i<4;i++)assert.equal(await client.send('  '+user.email+' '),undefined);
    assert.equal(requests.length,5);
    for(const request of requests.slice(1)){
      assert.equal(request.url,auth+'recover?redirect_to='+encodeURIComponent(site+'/reset-password.html'));
      assert.equal(request.method,'POST');
      assert.deepEqual(request.body,{email:user.email});
      assert.equal(request.headers.get('authorization'),null);
      assert.equal(request.headers.get('content-type'),'application/json');
    }
  }
});

test('Provider failures never echo response messages or retry requests automatically',async()=>{
  const {client,queue,requests}=fixture();
  await client.init();
  for(const status of [429,500]){
    queue.push(failure(status,'delivery_error'));
    await assert.rejects(client.send(user.email),e=>{
      assert.equal(e.status,status);
      assert.doesNotMatch(e.message,/private source/);
      return true;
    });
  }
  assert.equal(requests.length,3);
});

test('Recovery hash is verified once. The new password goes only to the authenticated update',async()=>{
  const {client,requests,queue}=fixture();
  await client.init();
  queue.push({access_token:token,refresh_token:'never-send'},user,user);
  const view=await client.open({hash});
  assert.deepEqual(view.factors,[]);
  assert.ok(view.email.includes('@example.invalid'));
  assert.ok(!JSON.stringify(view).includes(user.email));
  await assert.rejects(client.open({hash}),invalid);
  await assert.rejects(client.send(user.email),invalid);
  await assert.rejects(client.update('short'),invalid);
  await client.update(password);
  client.dispose();
  await assert.rejects(client.update(password),invalid);
  await assert.rejects(client.open({token}),invalid);
  await assert.rejects(client.send(user.email),invalid);
  assert.deepEqual(requests.map(r=>[r.method,r.url]),[
    ['GET','/api/auth-config'],['POST',auth+'verify'],['GET',auth+'user'],
    ['PUT',auth+'user'],['POST',auth+'logout?scope=local']
  ]);
  assert.deepEqual(requests[1].body,{token_hash:hash,type:'recovery'});
  assert.equal(requests[1].headers.get('authorization'),null);
  assert.deepEqual(requests[3].body,{password});
  for(const request of requests.slice(2))assert.equal(request.headers.get('authorization'),'Bearer '+token);
  assert.equal(requests.at(-1).options.keepalive,true);
  assert.doesNotMatch(JSON.stringify(requests),/never-send/);
});

test('An expired or malformed email hash response never opens a session',async()=>{
  for(const failed of [failure(403,'otp_expired'),{},new Response('Not JSON'),{access_token:'invalid'}]){
    const {client,requests,queue}=fixture();
    await client.init();
    queue.push(failed);
    await assert.rejects(client.open({hash}));
    await assert.rejects(client.update(password),invalid);
    assert.deepEqual(requests.map(r=>r.url),['/api/auth-config',auth+'verify']);
  }
});

test('No stale link, unconfirmed user, invalid account or unsupported factor can update a password',async()=>{
  for(const person of [failure(401,'bad_jwt'),{...user,id:''},{...user,email_confirmed_at:null},
    {...user,email:''},{...user,factors:{}},{...user,factors:[{...factor,factor_type:'phone'}]}]){
    const {client,queue,requests}=fixture();
    await client.init();
    await assert.rejects(client.open({expired:true}),invalid);
    await assert.rejects(client.open({token:'bad'}),invalid);
    queue.push(person);
    await assert.rejects(client.open({token}));
    await assert.rejects(client.update(password),invalid);
    client.dispose();
    assert.ok(!requests.some(r=>r.method==='PUT'));
  }
});

test('Only offered authenticator factors can confirm the same identity, with a fresh challenge on retry',async()=>{
  const {client,details,requests,queue}=await start({...user,factors:[
    {...factor,id:'unready',status:'unverified'},factor,{...factor,id:'device2'}]});
  assert.deepEqual(details.factors.map(f=>f.id),['device1','device2']);
  assert.doesNotMatch(JSON.stringify(details),/private label/);
  await assert.rejects(client.update(password),invalid);
  await assert.rejects(client.verify('unready','012345'),invalid);
  for(const code of ['12345','1234567','abcdef',123456])await assert.rejects(client.verify('device1',code),invalid);
  assert.equal(requests.length,2);
  queue.push({id:'first'},failure(400,'bad_code'),{id:'retry'},{access_token:elevated},user,user);
  await assert.rejects(client.verify('device2','012345'),{status:400});
  await assert.rejects(client.update(password),invalid);
  await client.verify('device2','023456');
  await client.update(password);
  const path=auth+'factors/device2/';
  assert.deepEqual(requests.slice(2).map(r=>r.url),[path+'challenge',path+'verify',path+'challenge',
    path+'verify',auth+'user',auth+'user',auth+'logout?scope=local']);
  assert.deepEqual(requests[5].body,{challenge_id:'retry',code:'023456'});
  for(const request of requests.slice(1,6))assert.equal(request.headers.get('authorization'),'Bearer '+token);
  for(const request of requests.slice(6))assert.equal(request.headers.get('authorization'),'Bearer '+elevated);
});

test('A different identity after verification cannot authorise the password change',async()=>{
  const {client,queue,requests}=await start({...user,factors:[factor]});
  queue.push({id:'test'},{access_token:elevated},{...user,id:'other'});
  await assert.rejects(client.verify(factor.id,'012345'),invalid);
  assert.equal(requests.at(-1).url,auth+'logout?scope=local');
  await assert.rejects(client.verify(factor.id,'023456'),invalid);
  await assert.rejects(client.update(password),invalid);
  assert.ok(!requests.some(r=>r.method==='PUT'));
});

test('A failed or mismatched update cannot report success',async()=>{
  for(const reply of [failure(422,'weak_password'),{id:'other'},new Response('bad response')]){
    const {client,queue,requests}=await start();
    queue.push(reply);
    await assert.rejects(client.update(password));
    assert.equal(requests.filter(r=>r.method==='PUT').length,1);
    client.dispose();
  }
});

test('Expired sessions and late responses after disposal cannot authorise a change',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1700000000000});
  const {client,requests}=await start();
  t.mock.timers.tick(15*60_000);
  await assert.rejects(client.update(password),invalid);
  assert.ok(!requests.some(r=>r.method==='PUT'));
  const other=fixture();
  await other.client.init();
  let finish;
  other.queue.push(()=>new Promise(resolve=>{finish=resolve}));
  const pending=other.client.open({token});
  other.client.dispose();
  finish(Response.json(user));
  await assert.rejects(pending,invalid);
  await assert.rejects(other.client.update(password),invalid);
});

test('Recovery has no dependencies on the staff, training, storage or logging APIs',()=>{
  const source=readFileSync(new URL('../js/recovery-client.js',import.meta.url),'utf8');
  assert.doesNotMatch(source,/localStorage|sessionStorage|indexedDB|document\.cookie|BILAuth|console\.|sendBeacon|\/api\/(?:safeguarding|live-admin|me)\b/);
  // The parser rejects misplaced refresh credentials. The client must never use them.
  assert.doesNotMatch(createRecovery.toString(),/refresh_token/);
});
