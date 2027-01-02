// Local PostgreSQL integration only. Synthetic users, sessions and records.
// From the repo root: npm install --no-save --package-lock=false @electric-sql/pglite@0.6.4
// Then run: node --test tests/safeguarding-db.mjs
// No Supabase URL, secrets, network requests or persistent database.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as uuid} from 'node:crypto';
import {readFileSync} from 'node:fs';

let PGlite;
try {
  ({PGlite} = await import('@electric-sql/pglite'));
} catch (err) {
  if (err.code !== 'ERR_MODULE_NOT_FOUND' || !err.message.includes("package '@electric-sql/pglite'")) throw err;
}

const migration = new URL('../supabase/migrations/20270101120000_safeguarding.sql', import.meta.url);
const liveMigration = new URL('../supabase/migrations/20270101150000_live_casework.sql', import.meta.url);
const organisationsMigration = new URL('../supabase/migrations/20270101151000_live_organisations.sql', import.meta.url);
const signalMigration = new URL('../supabase/migrations/20270101152000_live_signals.sql', import.meta.url);
const oversightMigration = new URL('../supabase/migrations/20270102150000_owner_oversight.sql', import.meta.url);
const schema = `
  create role anon nologin;
  create role authenticated nologin;
  create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users(id uuid primary key, deleted_at timestamptz, banned_until timestamptz,
    email text, email_confirmed_at timestamptz);
  create table auth.sessions(
    id uuid primary key, user_id uuid, aal text, not_after timestamptz, factor_id uuid, created_at timestamptz
  );
  create table auth.mfa_factors(id uuid primary key, user_id uuid, status text, factor_type text);
  create table public.profiles(
    id uuid primary key, organisation_id uuid, full_name text, account_status text,
    access_expires_at timestamptz, subscription_tier text
  );
  create table public.organisations(id uuid primary key, name text);
  create function auth.jwt() returns jsonb language sql stable as $$
    select nullif(current_setting('request.jwt.claims',true),'')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$
    select (auth.jwt()->>'sub')::uuid
  $$;
  grant usage on schema auth to authenticated, anon, service_role;
  -- Minimal private Broadcast mock, including per-receiver outages.
  create schema realtime;
  create table realtime.messages(topic text, extension text, payload jsonb, event text, private boolean);
  alter table realtime.messages enable row level security;
  grant usage on schema realtime to authenticated;
  grant select,insert on realtime.messages to authenticated;
  create function realtime.topic() returns text language sql stable as $$
    select current_setting('realtime.topic',true)
  $$;
  create function realtime.send(jsonb,text,text,boolean) returns void language plpgsql as $$
  begin
    if current_setting('test.fail_signal',true) in ('all',$3) then raise exception 'Simulated outage';end if;
    insert into realtime.messages values ($3,'broadcast',$1,$2,$4);
  end $$;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`;
const time = minutes => new Date(Date.now() + minutes * 60000).toISOString();
const open = {op:'list', page:0, filter:'open', q:''};
const create = (subject, kind='adult') => ({op:'create',key:uuid(),data:{
  subject, kind, priority:'urgent', occurred:time(-60), source:'Fictional practice handover',
  facts:'A blue marker fell on the floor.', words:'“The marker fell.”',
  wishes:'A quiet place to talk.', safety:'Checked with the fictional supervisor.',
  action:'Practice review arranged.', review:time(240)
}});
const change = ({id,version},type,data) => ({op:'change',key:uuid(),id,version,type,data});
const read = id => ({op:'read',id});
const audit = id => ({op:'audit',id,page:0});
const note = {text:'A second synthetic handover.'};
const eventsByVersion = record => [...record.events].sort((a,b)=>a.version-b.version);

// An unrelated SQL error such as a missing relation or an ambiguous column
// must fail the suite rather than be mistaken for an expected refusal.
async function refused(promise, label, code='PT403') {
  await assert.rejects(promise, {code}, label);
}

async function organisation(db, scope='both', org=uuid(), purpose) {
  const service=uuid();
  await db.query('insert into public.organisations values ($1,$2) on conflict do nothing',
    [org,'Fictional organisation '+org.slice(0,8)]);
  const args=[service,'Fictional service '+service.slice(0,8),org,scope,'TRAINING-'+service.slice(0,8)];
  if (purpose) args.push(purpose);
  await db.query(`insert into safeguarding.services(id,name,nation,org_id,enabled,scope,route,approval_ref,approved_at${purpose?',purpose':''})
    values ($1,$2,'Wales',$3,true,$4,'Synthetic duty contact via training route',$5,now()${purpose?',$6':''})`,args);
  async function assign({id,name},role) {
    await db.query(`insert into safeguarding.staff(user_id,org_id,service_id,name,role,active)
      values ($1,$2,$3,$4,$5,true)`,[id,org,service,name,role]);
  }
  async function person(role, tier='professional') {
    const id=uuid(), session=uuid(), factor=uuid(), name=role+' '+id.slice(0,8);
    await db.query('insert into auth.users(id) values ($1)',[id]);
    await db.query("insert into auth.mfa_factors values ($1,$2,'verified','totp')",[factor,id]);
    await db.query("insert into auth.sessions values ($1,$2,'aal2',now()+interval '30 minutes',$3,now())",
      [session,id,factor]);
    await db.query("insert into public.profiles values ($1,$2,$3,'active',null,$4)",[id,org,name,tier]);
    await assign({id,name},role);
    const claims={sub:id,session_id:session,role:'authenticated',aal:'aal2'};
    return {id,session,factor,name,claims,call:(payload,override={})=>rpc(db,{...claims,...override},payload)};
  }
  return {org,service,person,assign};
}

function rpc(db,claims,payload) {
  // Each request gets a new transaction. Never invoke the RPC as postgres.
  return db.transaction(async tx=>{
    await tx.exec('SET LOCAL ROLE authenticated');
    await tx.query("select set_config('request.jwt.claims',$1,true)",[JSON.stringify(claims)]);
    const {rows}=await tx.query('select public.bil_safeguarding($1::jsonb) as result',[JSON.stringify(payload)]);
    return rows[0].result;
  });
}

const overview={op:'admin',action:'overview'};
const grant=(user,organisation)=>({op:'admin',action:'grant',organisation,userId:user.id,name:user.name,email:user.email});
const createService={
  op:'admin',action:'createService',name:'Practice service',nation:'Wales',scope:'adult',purpose:'casework',
  route:'Fictional duty route',approvalRef:'SYNTHETIC-TEST'
};
const setStaff=(user,service,role='practitioner')=>({op:'admin',action:'setStaff',service,
  userId:user.id,name:user.name,email:user.email,role});

async function newUser(db,name,owner=false) {
  const id=uuid(), session=uuid(), factor=uuid(), email=id+'@example.invalid';
  await db.query('insert into auth.users (id,email,email_confirmed_at) values ($1,$2,now())',[id,email]);
  await db.query("insert into auth.mfa_factors values ($1,$2,'verified','totp')",[factor,id]);
  await db.query("insert into auth.sessions values ($1,$2,'aal2',now()+interval '30 minutes',$3,now())",[session,id,factor]);
  await db.query("insert into public.profiles values ($1,null,null,'active',null,'demo')",[id]);
  const claims={sub:id,session_id:session,role:'authenticated',aal:'aal2'};
  return {id,session,factor,email,name,
    call:payload=>rpc(db,claims,payload),
    oversight:(payload,sessionId=session)=>db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE service_role');
      const {rows}=await tx.query('select public.bil_live_owner($1,$2,$3::jsonb) result',
        [id,sessionId,JSON.stringify(payload)]);
      return rows[0].result;
    }),
    manage:(payload,sessionId=session)=>db.transaction(async tx=>{
      await tx.exec('SET LOCAL ROLE service_role');
      const {rows}=await tx.query('select public.bil_live_admin($1,$2,$3,$4::jsonb) result',
        [id,sessionId,owner,JSON.stringify(payload)]);
      return rows[0].result;
    })};
}

test('Safeguarding migration on a disposable PostgreSQL instance', {
  skip:PGlite ? false : 'Install @electric-sql/pglite@0.6.4 with npm install --no-save --package-lock=false to run database tests'
},async t=>{
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec(schema);
  await db.exec(readFileSync(migration,'utf8'));

  await t.test('Upgrade keeps previous references intact. Authorised services determine the purpose',async()=>{
    const original=await organisation(db), lead=await original.person('lead');
    const before=(await lead.call(create('TEST-ORIGINAL'))).record;
    await db.exec(readFileSync(liveMigration,'utf8'));
    await db.exec(readFileSync(organisationsMigration,'utf8'));
    await db.exec(readFileSync(signalMigration,'utf8'));
    await db.exec(readFileSync(oversightMigration,'utf8'));
    assert.match(before.ref,/^SG-[0-9A-F]{14}$/);
    assert.deepEqual((await lead.call(read(before.id))).record,before);
    assert.equal((await lead.call(open)).identity.purpose,'safeguarding');
    assert.match((await lead.call(create('TEST-SG'))).record.ref,/^SG-[0-9A-F]{14}$/);
    const next=await organisation(db,'adult',original.org,'casework');
    await next.assign(lead,'practitioner');
    const services=(await lead.call(open)).services;
    assert.equal(services.find(s=>s.id===original.service).purpose,'safeguarding');
    assert.equal(services.find(s=>s.id===next.service).purpose,'casework');
    const service=next.service;
    assert.equal((await lead.call({...open,service})).identity.purpose,'casework');
    const initial={...create('TEST-CASE'),service};
    const {record}=await lead.call(initial);
    assert.match(record.ref,/^CASE-[0-9A-F]{14}$/);
    assert.equal((await lead.call(initial)).record.ref,record.ref);
    await refused(lead.call({...read(before.id),service}),'Cannot cross purposes','PT404');
    await refused(lead.call({...initial,purpose:'safeguarding'}),'Purpose belongs to the service','PT400');
    await refused(lead.call({...initial,key:uuid(),data:{...initial.data,purpose:'safeguarding'}}),'No purpose override','PT400');
    await assert.rejects(db.query("update safeguarding.services set purpose='safeguarding' where id=$1",[service]),{code:'42501'});
    await assert.rejects(organisation(db,'adult',original.org,'other'),{code:'23514'});
  });

  await t.test('Only authenticated users can execute the gateway. No application role has direct record access',async()=>{
    for (const role of ['anon','authenticated','service_role']) {
      const {rows:[rights]}=await db.query(`
        select has_function_privilege($1,'public.bil_safeguarding(jsonb)','EXECUTE') as gateway,
          has_schema_privilege($1,'safeguarding','USAGE') as direct,
          array(select relname from pg_class where relnamespace='safeguarding'::regnamespace
            and relkind in ('r','p','v') and has_table_privilege($1,oid,'select,insert,update,delete,truncate')) as accessible
      `,[role]);
      assert.equal(rights.gateway,role==='authenticated',role);
      assert.equal(rights.direct,false,role);
      assert.deepEqual(rights.accessible,[],role);
      await assert.rejects(db.transaction(async tx=>{
        await tx.exec('SET LOCAL ROLE '+role);
        await tx.query('select * from safeguarding.records limit 1');
      }),{code:'42501'});
    }
    await refused(rpc(db,{},open),'No session claims');
  });

  await t.test('Owner grants one named administrator. The administrator sets up a service and manages real-time records',async()=>{
    const owner=await newUser(db,'Operator',true), admin=await newUser(db,'Client A');
    const user=await newUser(db,'Practitioner A'), observer=await newUser(db,'Reader A');
    const name='Fictional organisation A';
    assert.deepEqual(await owner.manage(overview),{owner:true,organisations:[]});
    await refused(admin.manage(overview),'No admin grant yet');
    await refused(admin.manage(grant(user,name)),'Clients cannot issue grants');
    await refused(owner.manage(grant(owner,name)),'Owner cannot self-grant');
    await refused(owner.manage(grant(admin,name),user.session),'Foreign session');
    await refused(owner.manage({...grant(admin,name),p_owner:true}),'Caller cannot supply owner claims','PT400');
    const granted=await owner.manage(grant(admin,name));
    const orgId=granted.organisations[0].id;
    assert.deepEqual(granted,{owner:true,organisations:[{id:orgId,name,leadName:admin.name,enabled:true,serviceCount:0}]});
    await refused(owner.manage(grant(admin,'Another name')),'Cannot move administrator','PT409');
    await refused(owner.manage(grant(user,name.toUpperCase())),'Cannot take over an existing organisation','PT409');
    await refused(owner.manage(createService),'Operator cannot create a service');
    await refused(owner.call(open),'Operator cannot open records');
    assert.deepEqual(await admin.manage(overview),{owner:false,organisation:name,services:[]});
    await refused(admin.call(open),'No records until an approved service exists');
    for(const edit of [{approvalRef:' '},{route:''},{scope:'any'},{purpose:'other'},{nation:'UK'},{enabled:true}]) {
      await refused(admin.manage({...createService,...edit}),'Invalid service','PT400');
    }
    const first=await admin.manage(createService);
    const service=first.services[0].id;
    assert.deepEqual(first.services,[{id:service,name:createService.name,scope:'adult',nation:'Wales',purpose:'casework',
      enabled:true,route:createService.route,staff:[{id:admin.id,name:admin.name,role:'lead',active:true,admin:true}]}]);
    await refused(admin.manage(createService),'Cannot create duplicate service','PT409');
    const ownerView=await owner.manage(overview);
    assert.equal(ownerView.organisations[0].serviceCount,1);
    assert.ok(!JSON.stringify(ownerView).includes(createService.route));
    await refused(admin.manage(setStaff(owner,service)),'Granting owner cannot join as staff');
    await refused(admin.manage(setStaff(admin,service,'auditor')),'Cannot alter nominated lead');
    const remove=userId=>({op:'admin',action:'removeStaff',service,userId});
    await refused(admin.manage(remove(admin.id)),'Cannot remove nominated lead');
    const added=await admin.manage(setStaff(user,service));
    assert.ok(added.services[0].staff.some(s=>s.id===user.id && !s.admin && s.active));
    assert.ok(!JSON.stringify(added).includes(user.email));
    await refused(user.manage(overview),'Practitioner cannot use management');
    assert.equal((await admin.call(open)).identity.role,'lead');
    const {record}=await user.call(create('SYNTHETIC-CASEWORK'));
    assert.match(record.ref,/^CASE-/);
    assert.equal((await admin.call(open)).cases[0].id,record.id);
    const updated=await admin.call(change(record,'note',note));
    assert.equal((await user.call(read(record.id))).record.version,updated.record.version);
    await admin.manage(setStaff(observer,service,'auditor'));
    await refused(observer.call(create('AUDIT')),'Auditors are read-only');
    assert.equal((await observer.call(read(record.id))).record.id,record.id);
    await admin.manage(setStaff(observer,service,'lead'));
    await refused(observer.manage(overview),'Second service lead cannot manage organisation');
    const reassigned=await admin.call(change(updated.record,'assign',{owner:observer.id,reason:'Synthetic handover'}));
    assert.equal(reassigned.record.owner,observer.id);
    await refused(user.call(read(record.id)),'Former assignment cannot read','PT404');
    await admin.manage(remove(observer.id));
    await refused(observer.call(open),'Removal blocks register');
    await refused(observer.call({op:'watch',service,id:record.id}),'Removal blocks polling');
    await admin.manage(setStaff(observer,service,'practitioner'));
    assert.equal((await observer.call(read(record.id))).record.owner,observer.id);
    const toggle=enabled=>({op:'admin',action:'serviceStatus',service,enabled});
    await admin.manage(toggle(false));
    await refused(user.call(open),'Service paused');
    await admin.manage(remove(user.id));
    await admin.manage(toggle(true));
    await refused(user.call(open),'Service resume does not restore removed accounts');
    await refused(admin.manage({...toggle(false),enabled:'false'}),'Boolean status required','PT400');
    const organisationStatus=enabled=>({op:'admin',action:'organisationStatus',orgId,enabled});
    await refused(admin.manage(organisationStatus(false)),'Organisation cannot change its grant');
    await owner.manage(organisationStatus(false));
    await refused(observer.call(read(record.id)),'Organisation pause blocks all case access');
    await refused(admin.manage(overview),'Organisation pause blocks administration');
    await refused(admin.manage(createService),'Organisation pause blocks activation');
    await owner.manage(organisationStatus(true));
    assert.equal((await observer.call(read(record.id))).record.id,record.id);
    const other=await newUser(db,'Client B');
    await owner.manage(grant(other,'Fictional organisation B'));
    assert.deepEqual((await other.manage(overview)).services,[]);
    const ownService=(await other.manage(createService)).services[0].id;
    await refused(other.manage(toggle(false)),'Cannot pause another organisation’s service');
    await refused(other.manage(setStaff(user,ownService)),'Revocation does not permit cross-org transfer','PT409');
    await refused(other.call(read(record.id)),'No cross-org access','PT404');
    await refused(owner.call(read(record.id)),'No implicit access for operator');
    const {rows:tiers}=await db.query('select subscription_tier from public.profiles where id=any($1::uuid[])',
      [[owner.id,admin.id,observer.id,user.id]]);
    assert.equal(tiers.length,4);
    assert.ok(tiers.every(p=>p.subscription_tier==='demo'));
    const {rows:events}=await db.query('select * from safeguarding.management_audit where org_id=$1 order by id',[orgId]);
    assert.deepEqual(events.map(e=>e.action),['grant','createService','setStaff','setStaff','setStaff',
      'removeStaff','setStaff','serviceStatus','removeStaff','serviceStatus','organisationStatus','organisationStatus']);
    assert.equal(events[0].actor,owner.id);
    assert.equal(events[1].actor,admin.id);
    assert.ok(!JSON.stringify(events).includes(observer.email));
    await refused(db.exec('delete from safeguarding.management_audit'),'Append-only management audit','42501');
  });

  await t.test('Owner oversight requires a server call, admin profile and current verified identity',async()=>{
    for (const role of ['anon','authenticated','service_role']) {
      const result=await db.query("select has_function_privilege($1,'public.bil_live_owner(uuid,uuid,jsonb)','execute') ok",[role]);
      assert.equal(result.rows[0].ok,role==='service_role');
    }
    const owner=await newUser(db,'Platform operator',true), lead=await newUser(db,'Organisation lead');
    await refused(owner.oversight(overview),'No owner overview at demo tier');
    await db.query("update public.profiles set subscription_tier='admin' where id=$1",[owner.id]);
    await refused(owner.oversight(overview,lead.session),'Wrong session');
    await refused(owner.oversight(grant(owner,'Self grant')),'Cannot appoint self');
    await refused(owner.oversight(createService),'Owner cannot create services');
    await refused(owner.oversight({...overview,p_owner:true}),'Client flags disallowed','PT400');
    await refused(owner.oversight(open),'No case operations','PT400');
    await db.query("update auth.mfa_factors set status='unverified' where user_id=$1",[owner.id]);
    await refused(owner.oversight(overview),'Revoked second factor');
    await db.query("update auth.mfa_factors set status='verified' where user_id=$1",[owner.id]);
    await db.query("update auth.sessions set created_at=now()-interval '2 hours' where id=$1",[owner.session]);
    await refused(owner.oversight(overview),'Stale session');
  });

  await t.test('New organisation, service and staff appear in owner totals without any case or staff list',async()=>{
    const owner=await newUser(db,'Platform manager',true), lead=await newUser(db,'Nominated lead');
    const worker=await newUser(db,'Private staff name'), name='Fictional licensed provider';
    await db.query("update public.profiles set subscription_tier='admin' where id=$1",[owner.id]);
    const view=page=>page.organisations.find(o=>o.name===name);
    const first=view(await owner.oversight(grant(lead,name)));
    const orgId=first.id;
    assert.deepEqual(first,{id:orgId,name,leadName:lead.name,enabled:true,serviceCount:0,services:[]});
    const service=(await lead.manage(createService)).services[0].id;
    await lead.manage(setStaff(worker,service));
    const before=await owner.oversight(overview);
    assert.deepEqual(view(before),{...first,serviceCount:1,services:[
      {id:service,name:createService.name,nation:'Wales',scope:'adult',purpose:'casework',
        enabled:true,held:false,staffCount:2}
    ]});
    const {record}=await worker.call(create('PRIVATE-SUBJECT'));
    assert.deepEqual(await owner.oversight(overview),before);
    for(const hidden of [record.ref,record.id,worker.name,worker.id,lead.email,createService.route,createService.approvalRef]){
      assert.ok(!JSON.stringify(before).includes(hidden));
    }
    await refused(owner.call({...open,service}),'Owner cannot list cases');
    await refused(owner.call({...read(record.id),service}),'Owner cannot read a case');
    await refused(owner.oversight(setStaff(worker,service)),'Owner cannot assign staff');
    await lead.manage({op:'admin',action:'removeStaff',service,userId:worker.id});
    assert.equal(view(await owner.oversight(overview)).services[0].staffCount,1);

    const hold={op:'admin',action:'ownerServiceHold',orgId,service,held:true};
    const release={...hold,held:false};
    const local=enabled=>({op:'admin',action:'serviceStatus',service,enabled});
    const org=enabled=>({op:'admin',action:'organisationStatus',orgId,enabled});
    const other=before.organisations.find(o=>o.id!==orgId && o.services.length>0);
    assert.ok(other);
    await refused(lead.manage(hold),'Client cannot issue owner holds');
    await refused(lead.oversight(hold),'Unexpected non-admin profile');
    await refused(owner.oversight(hold,lead.session),'Wrong session on write');
    await refused(owner.oversight({...hold,service:other.services[0].id}),'Service outside organisation');
    for (const bad of [{op:'list'},{orgId:'invalid'},{service:uuid().replaceAll('-','')},{held:'false'},
      {held:null},{held:undefined},{admin:true},{name:'unexpected'}]){
      await refused(owner.oversight({...hold,...bad}),'Invalid hold request','PT400');
    }
    await lead.manage(local(false));
    await refused(owner.oversight(hold),'Cannot replace a local pause','PT409');
    await refused(owner.oversight(release),'Cannot undo a local pause','PT409');
    await lead.manage(local(true));
    const held=await owner.oversight(hold);
    assert.deepEqual(held.organisations.find(o=>o.id===other.id),other);
    assert.deepEqual(view(held).services[0],{...view(before).services[0],staffCount:1,enabled:false,held:true});
    await refused(lead.call({...open,service}),'Holding blocks register');
    await refused(lead.call({...read(record.id),service}),'Holding blocks existing reads');
    await refused(lead.manage(local(true)),'A local resume cannot override a hold','PT409');
    await refused(lead.manage(local(false)),'Stale pause cannot succeed on a held service','PT409');
    await refused(owner.oversight(hold),'Duplicate hold','PT409');
    assert.equal(view(await owner.oversight(org(false))).enabled,false);
    await refused(owner.oversight(release),'Cannot release under a suspended organisation');
    assert.equal(view(await owner.oversight(org(true))).services[0].held,true);
    await db.query("update safeguarding.services set approved_at=now()+interval '1 day' where id=$1",[service]);
    await refused(owner.oversight(release),'Cannot release an unapproved service','PT409');
    await db.query('update safeguarding.services set approved_at=now() where id=$1',[service]);
    const restored=view(await owner.oversight(release)).services[0];
    assert.deepEqual(restored,{...view(before).services[0],staffCount:1});
    await refused(owner.oversight(release),'Duplicate release','PT409');
    assert.equal((await lead.call(read(record.id))).record.id,record.id);
    await refused(worker.call(open),'Removed assignment remains removed');
    await refused(owner.call(open),'No change to operator record rights');
    const history=await db.query(`select actor,enabled,owner_held from safeguarding.management_audit
      where org_id=$1 and service_id=$2 and action='serviceStatus' order by id`,[orgId,service]);
    assert.deepEqual(history.rows,[
      {actor:lead.id,enabled:false,owner_held:null},{actor:lead.id,enabled:true,owner_held:null},
      {actor:owner.id,enabled:false,owner_held:true},{actor:owner.id,enabled:true,owner_held:false}
    ]);
  });

  await t.test('Management requires service role, verified recipient, active profile and fresh verified operator identity',async()=>{
    const owner=await newUser(db,'Operator',true), admin=await newUser(db,'Client C');
    const request=grant(admin,'Fictional organisation C');
    for (const role of ['anon','authenticated','service_role']) {
      const rights=await db.query("select has_function_privilege($1,'public.bil_live_admin(uuid,uuid,boolean,jsonb)','execute') ok",[role]);
      assert.equal(rights.rows[0].ok,role==='service_role');
    }
    await refused(owner.manage({...request,email:'nobody@example.invalid'}),'Both user ID and email must match','PT409');
    const variants=[
      ['auth.users','id','email_confirmed_at=null','email_confirmed_at=now()'],
      ['auth.users','id',"banned_until=now()+interval '1 day'","banned_until=null"],
      ['auth.users','id','deleted_at=now()','deleted_at=null'],
      ['auth.mfa_factors','user_id',"status='unverified'","status='verified'"],
      ['auth.mfa_factors','user_id',"factor_type='phone'","factor_type='totp'"],
      ['public.profiles','id',"account_status='disabled'","account_status='active'"],
      ['public.profiles','id','access_expires_at=now()','access_expires_at=null'],
      ['auth.sessions','user_id',"created_at=now()-interval '2 hours'",'created_at=now()'],
      ['auth.sessions','user_id',"aal='aal1'","aal='aal2'"],
      ['auth.sessions','user_id','not_after=now()','not_after=null']
    ];
    for(const [table,key,bad,good] of variants) {
      const set=(user,clause)=>db.query('update '+table+' set '+clause+' where '+key+'=$1',[user.id]);
      await set(owner,bad);
      await refused(owner.manage(request),'Invalid operator '+bad);
      await set(owner,good);
      if (table==='auth.sessions') continue;
      await set(admin,bad);
      await refused(owner.manage(request),'Invalid recipient '+bad,'PT409');
      await set(admin,good);
    }
    await owner.manage(request);
    const service=(await admin.manage(createService)).services[0].id;
    const employee=await newUser(db,'Employee');
    await db.query('update auth.users set email_confirmed_at=null where id=$1',[employee.id]);
    await refused(admin.manage(setStaff(employee,service)),'Unverified email on assignment','PT409');
    await db.query('update auth.users set email_confirmed_at=now() where id=$1',[employee.id]);
    await admin.manage(setStaff(employee,service));
    assert.equal((await employee.call(open)).identity.role,'practitioner');
    await db.query('update auth.users set email_confirmed_at=null where id=$1',[employee.id]);
    await refused(employee.call(open),'Managed services recheck email confirmation');
    assert.ok(!(await admin.call(open)).staff.some(s=>s.id===employee.id));
  });

  await t.test('Only eligible recipients receive a private empty refresh. Handover clears the previous assignee once',async()=>{
    const owner=await newUser(db,'Signal owner',true), admin=await newUser(db,'Signal lead');
    await owner.manage(grant(admin,'Fictional signal team'));
    const service=(await admin.manage(createService)).services[0].id;
    const users=[];
    for (const role of ['practitioner','practitioner','practitioner','auditor','lead','lead','lead','lead','lead','lead']) {
      const user=await newUser(db,role+' '+users.length);
      await admin.manage(setStaff(user,service,role));
      users.push(user);
    }
    const [first,second,third,auditor,revoked,disabled,expired,unverified,signedOut,lowAssurance]=users;
    const topic=user=>'bil-live:'+user.id;
    const expect=async(...recipients)=>{
      const {rows}=await db.query('delete from realtime.messages returning *');
      assert.deepEqual(rows.map(x=>x.topic).sort(),recipients.map(topic).sort());
      for(const row of rows) assert.deepEqual(row,{topic:row.topic,event:'refresh',payload:{},private:true,extension:'broadcast'});
    };
    await admin.manage({op:'admin',action:'removeStaff',userId:revoked.id,service});
    await db.query("update public.profiles set account_status='disabled' where id=$1",[disabled.id]);
    await db.query('update public.profiles set access_expires_at=now() where id=$1',[expired.id]);
    await db.query("update auth.mfa_factors set status='unverified' where user_id=$1",[unverified.id]);
    await db.query('delete from auth.sessions where user_id=$1',[signedOut.id]);
    await db.query("update auth.sessions set aal='aal1' where user_id=$1",[lowAssurance.id]);
    await db.exec('truncate realtime.messages');
    const command=create('NEVER-SIGNAL-SUBJECT');
    const {record}=await first.call(command);
    await expect(first,admin,auditor);
    await first.call(command);
    await admin.call(read(record.id));
    await expect();
    const transfer=(r,user)=>admin.call(change(r,'assign',{owner:user.id,reason:'Synthetic change'}));
    const a=await transfer(record,second);
    await expect(first,second,admin,auditor);
    await refused(first.call(read(record.id)),'An empty refresh is not a read grant','PT404');
    const b=await second.call(change(a.record,'note',note));
    await expect(second,admin,auditor);
    const c=await transfer(b.record,third);
    await expect(second,third,admin,auditor);
    await db.query("select set_config('test.fail_signal',$1,false)",[topic(auditor)]);
    const d=await third.call(change(c.record,'note',note));
    await expect(third,admin);
    await db.query("select set_config('test.fail_signal','all',false)");
    const e=await third.call(change(d.record,'note',note));
    await expect();
    await db.query("select set_config('test.fail_signal','',false)");
    assert.equal(e.record.version,6);
    assert.notEqual(e.stamp,d.stamp);
    assert.equal((await third.call({op:'watch',service,id:record.id})).stamp,e.stamp);
    assert.ok((await admin.call(audit(record.id))).entries.some(x=>x.action==='note' && x.version===6));
  });

  await t.test('Channel policy only allows two-step listeners on their own broadcast topic, with no client writes',async()=>{
    const user=uuid(), own='bil-live:'+user, other='bil-live:'+uuid();
    await db.exec('truncate realtime.messages');
    for(const [topic,extension] of [[own,'broadcast'],[other,'broadcast'],[own,'presence'],['other:'+user,'broadcast']]) {
      await db.query('insert into realtime.messages(topic,extension) values ($1,$2)',[topic,extension]);
    }
    const access=(topic,aal,write=false)=>db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claims',$1,true),set_config('realtime.topic',$2,true)",
        [JSON.stringify({sub:user,role:'authenticated',aal}),topic]);
      if (write) return tx.query("insert into realtime.messages(topic,extension) values ($1,'broadcast')",[own]);
      return (await tx.query('select topic,extension from realtime.messages')).rows;
    });
    assert.deepEqual(await access(own,'aal2'),[{topic:own,extension:'broadcast'}]);
    assert.deepEqual(await access(own,'aal1'),[]);
    assert.deepEqual(await access(other,'aal2'),[]);
    assert.deepEqual(await access('other:'+user,'aal2'),[]);
    await refused(access(own,'aal2',true),'Clients cannot send','42501');
  });

  await t.test('Change checks reveal only a stamp and follow visible revisions without adding audit entries',async()=>{
    const team=await organisation(db,'both',uuid(),'casework'), service=team.service;
    const first=await team.person('practitioner'), second=await team.person('practitioner');
    const lead=await team.person('lead'), auditor=await team.person('auditor');
    const watch={op:'watch',service};
    const empty=await first.call(open), initialWatch=await first.call(watch);
    assert.match(initialWatch.stamp,/^[a-f0-9]{64}$/);
    assert.deepEqual(initialWatch,{stamp:empty.stamp});
    const created=await first.call(create('TEST-LIVE-A')), id=created.record.id;
    const detail={...watch,id};
    const auditCount=async()=>(await db.query('select count(*) n from safeguarding.audit where service_id=$1',[service])).rows[0].n;
    const a=await first.call(open);
    assert.notEqual(a.stamp,empty.stamp);
    assert.equal((await first.call({...open,filter:'closed'})).stamp,a.stamp);
    const before=await auditCount();
    assert.deepEqual(await first.call(watch),{stamp:a.stamp});
    assert.deepEqual(await first.call(detail),{stamp:created.stamp});
    assert.equal(await auditCount(),before);
    assert.equal((await first.call(read(id))).stamp,created.stamp);
    assert.ok(await auditCount()>before);
    const leadView=await lead.call(open), auditView=await auditor.call(read(id));
    const invisible=await second.call(create('TEST-LIVE-B'));
    assert.deepEqual(await first.call(watch),{stamp:a.stamp},'Other staff records do not leak updates');
    assert.notEqual((await lead.call(watch)).stamp,leadView.stamp);
    assert.deepEqual(await auditor.call(detail),{stamp:auditView.stamp},'A different record leaves this detail current');
    await refused(first.call({...watch,id:invisible.record.id}),'Unassigned record','PT404');
    const update=change(created.record,'note',note), saved=await first.call(update);
    assert.notEqual(saved.stamp,created.stamp);
    assert.deepEqual(await first.call(detail),{stamp:saved.stamp});
    assert.equal((await first.call(update)).stamp,saved.stamp,'Retry includes the current stamp');
    assert.notEqual((await auditor.call(detail)).stamp,auditView.stamp);
    const current=await first.call(watch);
    assert.notEqual(current.stamp,a.stamp,'The list changes even without a change of count');
    await lead.call(change(saved.record,'assign',{owner:second.id,reason:'Fictional handover'}));
    await refused(first.call(detail),'Handover immediately revokes detail access','PT404');
    assert.notEqual((await first.call(watch)).stamp,current.stamp);
    assert.equal((await second.call(detail)).stamp,(await second.call(read(id))).stamp);
  });

  await t.test('Watch checks service boundaries, role, staff eligibility, scope and request fields',async()=>{
    const team=await organisation(db), service=team.service;
    const sameOrg=await organisation(db,'adult',team.org), otherOrg=await organisation(db);
    const lead=await team.person('lead'), person=await team.person('practitioner');
    const child=await person.call(create('TEST-CHILD','child'));
    const watch={op:'watch',service}, detail={...watch,id:child.record.id};
    for (const group of [sameOrg,otherOrg]) {
      const foreign=await group.person('lead');
      await refused(foreign.call(watch),'Unauthorised service');
      await refused(foreign.call(detail),'Unauthorised service detail');
      await refused(foreign.call({...detail,service:group.service}),'Foreign detail in own service','PT404');
    }
    for(const invalid of [{id:null},{id:'not-a-uuid'},{q:'TEST'},{role:'lead'},{page:1},{data:{}}]) {
      await refused(lead.call({...watch,...invalid}),'Unexpected watch request','PT400');
    }
    const before=await lead.call(watch), selected=await lead.call(detail);
    await db.query("update safeguarding.staff set role='auditor' where user_id=$1",[lead.id]);
    assert.notEqual((await lead.call(watch)).stamp,before.stamp);
    assert.notEqual((await lead.call(detail)).stamp,selected.stamp);
    const auditorView=await lead.call(watch);
    await db.query("update safeguarding.staff set active=false where user_id=$1",[person.id]);
    assert.notEqual((await lead.call(watch)).stamp,auditorView.stamp,'Staff roster changed');
    await refused(person.call(detail),'Deactivated practitioner');
    const staffView=await lead.call(watch);
    await db.query("update safeguarding.services set scope='adult' where id=$1",[service]);
    assert.notEqual((await lead.call(watch)).stamp,staffView.stamp);
    await refused(lead.call(detail),'Child outside current service scope','PT404');
  });

  await t.test('Access is verified against current staff, service, account, session and enrolled factor',async()=>{
    const team=await organisation(db);
    const u=await team.person('practitioner'), other=await team.person('lead');
    const {record}=await u.call(create('TEST-ACCESS'));
    for(const override of [{aal:'aal1'},{session_id:other.session},{session_id:uuid()},{role:'anon'}]) {
      await refused(u.call(read(record.id),override),JSON.stringify(override));
      await refused(u.call({op:'watch',service:team.service},override),JSON.stringify(override));
    }
    const variants=[
      ['safeguarding.staff','user_id',u.id,'active=false','active=true'],
      ['safeguarding.services','org_id',team.org,'enabled=false','enabled=true'],
      ['safeguarding.services','org_id',team.org,"approved_at=now()+interval '1 day'",'approved_at=now()'],
      ['public.profiles','id',u.id,"account_status='disabled'","account_status='active'"],
      ['public.profiles','id',u.id,"subscription_tier='demo'","subscription_tier='professional'"],
      ['public.profiles','id',u.id,"access_expires_at=now()-interval '1 day'",'access_expires_at=null'],
      ['public.profiles','id',u.id,'organisation_id=null',"organisation_id='"+team.org+"'"],
      ['auth.users','id',u.id,'deleted_at=now()','deleted_at=null'],
      ['auth.users','id',u.id,"banned_until=now()+interval '1 day'",'banned_until=null'],
      ['auth.sessions','id',u.session,"aal='aal1'","aal='aal2'"],
      ['auth.sessions','id',u.session,"not_after=now()-interval '1 minute'",'not_after=null'],
      ['auth.sessions','id',u.session,"created_at=now()-interval '70 minutes'",'created_at=now()'],
      ['auth.mfa_factors','id',u.factor,"status='unverified'","status='verified'"],
      ['auth.mfa_factors','id',u.factor,"factor_type='phone'","factor_type='totp'"],
      ['auth.sessions','id',u.session,"factor_id='"+other.factor+"'","factor_id='"+u.factor+"'"]
    ];
    for(const [table,column,key,revoke,restore] of variants) {
      const update=set=>db.query('update '+table+' set '+set+' where '+column+'=$1',[key]);
      await update(revoke);
      await refused(u.call(read(record.id)),table+' '+revoke);
      await refused(u.call({op:'watch',service:team.service,id:record.id}),table+' watch '+revoke);
      await update(restore);
      assert.equal((await u.call(read(record.id))).record.id,record.id);
    }
    await db.query('delete from auth.sessions where id=$1',[u.session]);
    await refused(u.call(change(record,'note',note)),'Revoked session');
  });

  await t.test('Practitioners only see their assignments. Leads and auditors stay within their service',async()=>{
    const team=await organisation(db), outsider=await organisation(db);
    const lead=await team.person('lead','enterprise'), auditUser=await team.person('auditor','pilot');
    const first=await team.person('practitioner'), second=await team.person('practitioner','admin');
    const foreign=await outsider.person('lead');
    const initial=create('TEST-HANDOVER','child');
    const {record}=await first.call(initial);
    assert.equal(record.owner,first.id);
    assert.equal(record.version,1);
    assert.equal(record.state,'open');
    assert.deepEqual((await first.call(open)).staff.map(s=>s.id),[first.id]);
    const list=await lead.call(open);
    assert.equal(list.identity.id,lead.id);
    assert.equal(list.identity.role,'lead');
    assert.equal(list.identity.scope,'both');
    assert.equal(list.total,1);
    assert.equal(list.cases[0].id,record.id);
    assert.equal(list.cases[0].events,undefined);
    assert.ok(!JSON.stringify(list).includes(record.events[0].data.facts));
    assert.ok(list.staff.some(s=>s.id===second.id));
    assert.ok(!JSON.stringify(list).includes(foreign.id));
    assert.equal((await auditUser.call(read(record.id))).record.id,record.id);
    for(const user of [foreign,second]) {
      const hidden = await user.call({...open,filter:'all',q:record.subject});
      assert.equal(hidden.total,0);
      assert.deepEqual(hidden.cases,[]);
      await refused(user.call(read(record.id)),'Unassigned or other organisation','PT404');
      await refused(user.call(change(record,'note',note)),'Non-owner note','PT404');
      await refused(user.call(audit(record.id)),'Unassigned or other organisation audit','PT404');
    }
    await refused(auditUser.call(create('TEST-READ-ONLY')),'Auditor cannot create');
    await refused(auditUser.call(change(record,'note',note)),'Auditor cannot change');
    await refused(first.call(audit(record.id)),'Practitioner cannot inspect audit');
    const assign=owner=>change(record,'assign',{owner,reason:'Practice shift handover'});
    await refused(first.call(assign(second.id)),'Only leads can assign');
    await refused(lead.call(assign(foreign.id)),'No cross-service handover','PT400');
    await refused(lead.call(assign(auditUser.id)),'No assignment to read-only staff','PT400');
    const {record:assigned}=await lead.call(assign(second.id));
    assert.equal(assigned.owner,second.id);
    assert.equal(assigned.version,2);
    assert.equal((await first.call(open)).total,0);
    await refused(first.call(initial),'Retry cannot reveal the new owner’s record','PT404');
    await refused(first.call(read(record.id)),'Former owner loses read access','PT404');
    await refused(first.call(change(assigned,'note',note)),'Former owner loses write access','PT404');
    const updated=await second.call(change(assigned,'note',note));
    assert.equal(updated.record.version,3);
    assert.equal((await second.call(open)).total,1);
    for(const user of [lead,auditUser]) {
      const trail=await user.call(audit(record.id));
      assert.ok(trail.total>=3);
      assert.ok(trail.entries.some(e=>e.version===3));
      assert.ok(!JSON.stringify(trail).includes(note.text),'Audit excludes private narrative');
    }
  });

  await t.test('People with two services choose one. Permissions remain local to the selected service',async()=>{
    const adults=await organisation(db,'adult');
    const children=await organisation(db,'child',adults.org);
    const both=await adults.person('lead'), adultOnly=await adults.person('lead');
    const childOnly=await children.person('practitioner');
    const {record:a}=await both.call(create('TEST-ADULT'));
    const {record:c}=await childOnly.call(create('TEST-CHILD','child'));
    await children.assign(both,'auditor');
    const picker=await both.call(open);
    assert.deepEqual(picker.services.map(s=>s.id).sort(),[adults.service,children.service].sort());
    assert.ok(picker.services.every(s=>s.name && s.nation==='Wales'));
    assert.equal(picker.cases,undefined);
    for(const [team,visible,hidden,role] of [[adults,a,c,'lead'],[children,c,a,'auditor']]) {
      const service=team.service;
      const view=await both.call({...open,service});
      assert.equal(view.identity.role,role);
      assert.deepEqual(view.cases.map(x=>x.id),[visible.id]);
      // Compare uses the empty final page to read exact totals under the same account.
      for(const filter of ['open','due','closed']){
        const counts=await both.call({op:'list',service,filter,page:1000000});
        assert.deepEqual(counts.cases,[]);
        assert.equal(counts.identity.role,role);
        assert.equal(counts.total,filter==='open'?1:filter==='closed'?0:Number(Date.parse(visible.review)<=Date.now()+86400000));
        assert.equal(counts.stamp,view.stamp);
        assert.match(counts.stamp,/^[a-f0-9]{64}$/);
      }
      await refused(both.call({...read(hidden.id),service}),'Other service in the same organisation','PT404');
    }
    await refused(adultOnly.call({...open,service:children.service}),'No assignment for selected service');
    await refused(adultOnly.call(read(c.id)),'No access via another service in the same organisation','PT404');
    await refused(both.call({...change(c,'note',note),service:children.service}),'Read-only in this service');
    const updated=await both.call({...change(a,'note',note),service:adults.service});
    assert.equal(updated.record.version,2);
  });

  await t.test('Create and change retries do not duplicate evidence or overwrite newer work',async()=>{
    const team=await organisation(db), u=await team.person('lead');
    const command=create('TEST-RETRY');
    const {record:r1}=await u.call(command);
    const retry=await u.call(command);
    assert.equal(retry.record.id,r1.id);
    await refused(u.call({...command,data:{...command.data,subject:'TEST-ALTERNATE'}}),
      'A key cannot create a different case','PT409');
    assert.equal((await u.call(open)).total,1);
    const append=change(r1,'note',note);
    const {record:r2}=await u.call(append);
    assert.equal(r2.version,2);
    assert.equal((await u.call(append)).record.version,2);
    await refused(u.call({...append,data:{text:'Different note'}}),'Different content on retry','PT409');
    await refused(u.call(change(r1,'note',{text:'Superseded practice note.'})),'Stale version','PT409');
    const fresh=(await u.call(read(r1.id))).record;
    assert.equal(fresh.version,2);
    assert.deepEqual(eventsByVersion(fresh).map(e=>e.version),[1,2]);
    assert.deepEqual(eventsByVersion(fresh)[0],r1.events[0]);
    assert.deepEqual(eventsByVersion(fresh)[1].data,note);
  });

  await t.test('Referral, review, closure, correction and reopening preserve chronological evidence',async()=>{
    const team=await organisation(db), lead=await team.person('lead'), practitioner=await team.person('practitioner');
    const {record:initial}=await practitioner.call(create('TEST-TRACK'));
    const original=initial.events[0];
    const {record:sent}=await practitioner.call(change(initial,'referral',{
      destination:'Training desk',contacted:time(-15),reference:'TRAIN-REF-A',
      reason:'Fictional handover',text:'Practice acknowledgement',review:time(120)
    }));
    assert.equal(sent.state,'referred');
    const {record:reviewed}=await practitioner.call(change(sent,'review',{
      priority:'routine',text:'Synthetic review',action:'Training follow-up',review:time(360)
    }));
    assert.equal(reviewed.priority,'routine');
    const closure=change(reviewed,'close',{text:'Exercise completed',reason:'Synthetic review complete'});
    await refused(practitioner.call(closure),'Practitioner cannot close');
    const {record:closed}=await lead.call(closure);
    assert.equal(closed.state,'closed');
    assert.equal(closed.review,null);
    assert.equal((await lead.call(open)).total,0);
    assert.equal((await lead.call({...open,filter:'closed'})).total,1);
    await refused(lead.call(change(closed,'note',note)),'Closed case cannot take ordinary notes','PT409');
    await refused(lead.call(change(closed,'correction',{entry:uuid(),text:'Amended',reason:'Spelling'})),'Unknown event','PT400');
    const {record:corrected}=await lead.call(change(closed,'correction',{
      entry:original.id,text:'A green marker fell on the floor.',reason:'Corrected the fictional colour.'
    }));
    assert.equal(corrected.state,'closed');
    assert.deepEqual(eventsByVersion(corrected)[0],original);
    const reopen=change(corrected,'reopen',{priority:'immediate',reason:'Second practice review',review:time(40)});
    await refused(practitioner.call(reopen),'Practitioner cannot reopen');
    const {record:reopened}=await lead.call(reopen);
    assert.equal(reopened.state,'open');
    assert.equal(reopened.priority,'immediate');
    assert.equal(reopened.version,6);
    assert.deepEqual(eventsByVersion(reopened).map(e=>e.version),[1,2,3,4,5,6]);
    assert.deepEqual(eventsByVersion(reopened).slice(1).map(e=>e.type),['referral','review','close','correction','reopen']);
    assert.deepEqual(eventsByVersion(reopened)[0],original);
  });

  await t.test('Service scope and mandatory details are enforced before storage',async()=>{
    for(const scope of ['adult','child']) {
      const team=await organisation(db,scope), u=await team.person('lead');
      const valid=create('TEST-SCOPE',scope);
      for(const override of [
        {kind:scope==='adult'?'child':'adult'}, {subject:' '.repeat(3)}, {subject:'A'.repeat(81)}, {facts:''},
        {safety:''}, {action:''}, {review:time(-40)}, {occurred:time(60)}, {priority:'unrecognised'},
        {source:'S'.repeat(161)},{wishes:null},{facts:'X'.repeat(4001)},{owner:uuid()},
        {review:'2030-01-01T18:00:00'}
      ]) {
        await refused(u.call({...valid,key:uuid(),data:{...valid.data,...override}}),'Invalid '+Object.keys(override)[0],
          override.kind?'PT403':'PT400');
      }
      assert.equal((await u.call({...open,filter:'all'})).total,0);
      const {record}=await u.call(valid);
      assert.equal(record.kind,scope);
      await refused(u.call(change(record,'note',{text:'   '})),'Empty note','PT400');
      assert.equal((await u.call(read(record.id))).record.events.length,1);
    }
  });

  await t.test('Lists are bounded, ordered across pages, searchable and filterable',async()=>{
    const team=await organisation(db), u=await team.person('lead');
    for(let n=0;n<31;n++) {
      const input=create('TEST-PAGE-'+String(n).padStart(2,'0'));
      if(n===30) input.data.review=time(48*60);
      await u.call(input);
    }
    const first=await u.call(open),second=await u.call({...open,page:1});
    assert.equal(first.total,31);
    assert.equal(first.cases.length,30);
    assert.equal(second.cases.length,1);
    assert.equal(new Set([...first.cases,...second.cases].map(r=>r.id)).size,31);
    const result=await u.call({...open,q:'TEST-PAGE-09'});
    assert.equal(result.total,1);
    assert.equal(result.cases[0].subject,'TEST-PAGE-09');
    assert.equal(second.cases[0].subject,'TEST-PAGE-30');
    assert.equal((await u.call({...open,filter:'due'})).total,30);
    await refused(u.call({...open,page:-1}),'Negative page','PT400');
    await refused(u.call({...open,filter:'unrecognised'}),'Unknown filter','PT400');
  });

  await t.test('List, summary and read access are attributed to the viewer without narrative in the log',async()=>{
    const team=await organisation(db), author=await team.person('practitioner'), viewer=await team.person('lead');
    const {record}=await author.call(create('TEST-ACCESS-LOG'));
    await viewer.call(open);
    await viewer.call(read(record.id));
    const {rows}=await db.query(`select * from safeguarding.audit where service_id=$1 and actor=$2`,
      [team.service,viewer.id]);
    assert.deepEqual(rows.map(r=>r.action).sort(),['list','read','summary']);
    assert.ok(rows.every(r=>r.author===viewer.name && r.at));
    assert.equal(rows.find(r=>r.action==='list').record_id,null);
    for (const action of ['summary','read']) {
      const row=rows.find(r=>r.action===action);
      assert.equal(row.record_id,record.id);
      assert.equal(row.version,record.version);
    }
    assert.ok(!JSON.stringify(rows).includes(record.events[0].data.facts));
    assert.ok(!JSON.stringify(rows).includes(record.subject));
  });

  await t.test('Long records have bounded chronology and audit pages',async()=>{
    const team=await organisation(db), lead=await team.person('lead');
    let {record}=await lead.call(create('TEST-CHRONOLOGY'));
    for(let v=2;v<=35;v++) {
      ({record}=await lead.call(change(record,'note',{text:'Synthetic update '+v})));
    }
    assert.equal(record.events.length,30);
    assert.equal(record.before,6);
    const {record:older}=await lead.call({...read(record.id),before:record.before});
    assert.equal(older.before,null);
    assert.deepEqual([...older.events,...record.events].map(e=>e.version),Array.from({length:35},(_,k)=>k+1));
    await refused(lead.call({...read(record.id),before:1}),'Invalid chronology cursor','PT400');
    const first=await lead.call(audit(record.id));
    assert.equal(first.entries.length,30);
    assert.match(first.snapshot,/^[0-9]+$/);
    assert.equal(first.entries[0].action,'audit');
    assert.deepEqual(Object.keys(first.entries[0]).sort(),['action','at','author','version']);
    await lead.call(change(record,'note',note));
    const second=await lead.call({...audit(record.id),page:1,snapshot:first.snapshot});
    assert.equal(second.snapshot,first.snapshot);
    assert.equal(second.total,first.total);
    assert.equal(second.entries.length,first.total-30);
    assert.equal(second.entries.at(-1).action,'create');
    const entries=[...first.entries,...second.entries];
    assert.ok(!entries.some(e=>e.version===36));
    assert.ok(entries.some(e=>e.action==='read' && e.version===35));
    assert.deepEqual(entries.filter(e=>e.action==='note').map(e=>e.version),Array.from({length:34},(_,k)=>35-k));
    const fresh=await lead.call(audit(record.id));
    assert.notEqual(fresh.snapshot,first.snapshot);
    assert.ok(fresh.total>first.total);
    assert.ok(fresh.entries.some(e=>e.action==='note' && e.version===36));
  });

  await t.test('History and audit rows are append-only, even for the fixture owner',async()=>{
    for (const table of ['safeguarding.events','safeguarding.audit']) {
      for (const sql of ['update '+table+' set author=author','delete from '+table,'truncate '+table]) {
        await assert.rejects(db.exec(sql),{code:'42501'});
      }
    }
  });
});
