import test from 'node:test';
import assert from 'node:assert/strict';
import manage from '../api/command-access.js';
import cases from '../api/command-cases.js';

const owner = '10000000-0000-4000-8000-000000000001';
const member = '10000000-0000-4000-8000-000000000002';
const id = '10000000-0000-4000-8000-000000000003';
const email = 'practice.user@example.invalid';
const name = 'Practice Member';
const row = {id,email,name,created_at:'2026-12-10T00:00:00Z',decided_at:null,status:'pending',source:'manual'};
const verified = {p_user:member,p_email:email,p_name:name};
const matchRPC = '/rest/v1/rpc/bil_command_match';
const spoof = {is_owner:true,user_id:owner,email:'owner@example.invalid',name:'Owner',email_confirmed_at:'2025-01-01'};

function mockSuite(t) {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = {
    VERCEL_ENV:'production', SUPABASE_URL:'https://auth.invalid', SUPABASE_ANON_KEY:'sb_publishable_fake',
    SUPABASE_SERVICE_ROLE_KEY:'test-service-only', BIL_OWNER_USER_IDS:owner
  };
  const db = {service:[], reads:[], confirmed:true, status:'none', writes:[], matches:[], eligible:false};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const {origin, pathname, searchParams} = new URL(url);
    const headers = new Headers(options.headers);
    const bearer = headers.get('authorization');
    const uid = bearer === 'Bearer member' ? member : bearer === 'Bearer owner' ? owner : null;
    assert.equal(origin, 'https://auth.invalid');
    if (headers.get('apikey') !== 'test-service-only') {
      assert.equal(headers.get('apikey'), 'sb_publishable_fake');
      assert.ok(uid);
      if (pathname === '/auth/v1/user') return Response.json({
        id:uid, email:uid === owner ? 'owner@example.invalid' : email,
        email_confirmed_at:db.confirmed ? '2025-01-01T00:00:00Z' : null,
        user_metadata:{...spoof,full_name:'Untrusted Name',role:'admin',email_verified:true,id:owner}
      });
      if (pathname === '/rest/v1/profiles') return Response.json([{
        id:uid, full_name:name, role:'admin', subscription_tier:'admin', account_status:'active'
      }]);
      db.reads.push(pathname);
      assert.equal(searchParams.get('user_id'), 'eq.' + uid);
      if (pathname === '/rest/v1/bil_command_members') {
        if (db.status === 'revoked') return Response.json([{active:false,runs:[]}]);
        return Response.json(db.status === 'approved' ? [{active:true, runs:[]}] : []);
      }
      if (pathname === '/rest/v1/bil_command_cases') {
        assert.equal(db.status,'approved');
        return Response.json([]);
      }
    } else {
      db.service.push(pathname);
      assert.equal(bearer, 'Bearer test-service-only');
      if (pathname === '/rest/v1/bil_command_members' && options.method === 'POST') {
        assert.deepEqual(JSON.parse(options.body),{user_id:owner});
        db.status = 'approved';
        return new Response(null,{status:204});
      }
      if (pathname === '/rest/v1/bil_command_requests') {
        const fields = searchParams.get('select').split(',').sort();
        if (searchParams.has('user_id')) {
          assert.equal(searchParams.get('user_id'),'eq.' + member);
          assert.deepEqual(fields,['status']);
          return Response.json(db.status === 'none' ? [] : [{status:db.status}]);
        }
        if (searchParams.get('status') === 'eq.pending') {
          assert.deepEqual(fields,['id']);
          return Response.json(db.status === 'pending' ? [{id}] : []);
        }
        assert.deepEqual(fields,Object.keys(row).sort());
        return Response.json([{...row,status:db.status}]);
      }
      assert.equal(options.method,'POST');
      const args = JSON.parse(options.body);
      if (pathname === matchRPC) {
        db.matches.push(args);
        if (db.eligible && !db.skipGrant) db.status = 'approved';
        return Response.json(db.eligible);
      }
      db.writes.push(args);
      if (pathname === '/rest/v1/rpc/bil_command_request') {
        db.status = 'pending';
        return Response.json(true);
      }
      if (pathname === '/rest/v1/rpc/bil_command_decide') {
        db.status = {approve:'approved',revoke:'revoked',decline:'declined'}[args.p_op];
        return Response.json(true);
      }
    }
    throw new Error('Unexpected request in approval tests');
  });
  return db;
}

async function call(endpoint, session, body, query={}) {
  const headers = new Headers();
  const res = {
    setHeader(k,v) { headers.set(k,v); },
    status(status) { this.code = status; return this; },
    json(payload) { this.data = payload; }
  };
  await endpoint({
    method:body ? 'POST' : 'GET', query, body,
    headers:{authorization:'Bearer ' + session, host:'suite.invalid', origin:'https://suite.invalid',
      'content-type':'application/json', 'x-bil':'1', 'x-owner-id':owner, 'x-bil-role':'admin'}
  },res);
  assert.match(headers.get('cache-control') || '', /no-store/);
  return res;
}

for (const op of ['list','approve','decline','revoke']) {
  test('a member cannot ' + op + ' requests by claiming admin rights', async t => {
    const db = mockSuite(t);
    const res = await call(manage,'member',op === 'list' ? undefined : {...spoof,op,id});
    assert.equal(res.code,403);
    assert.deepEqual(Object.keys(res.data),['error']);
    assert.deepEqual(db.service,[]);
    assert.deepEqual(db.reads,[]);
  });
}

test('a second reporting owner cannot silently acquire approval rights', async t => {
  const db = mockSuite(t);
  process.env.BIL_OWNER_USER_IDS = owner + ',' + member;
  for (const user of ['owner','member']) {
    assert.equal((await call(manage,user,{op:'approve',id})).code,403);
  }
  assert.deepEqual(db.service,[]);
});

test('unverified members cannot request access or provide their own confirmation', async t => {
  const db = mockSuite(t);
  db.confirmed = false;
  db.eligible = true;
  assert.equal((await call(cases,'member',undefined,spoof)).data.confirmed,false);
  assert.equal((await call(cases,'member',{...spoof,op:'request'})).code,403);
  assert.deepEqual(db.matches,[]);
  assert.deepEqual(db.writes,[]);
});

test('old codes, self-approval and direct case access cannot bypass a pending decision', async t => {
  const db = mockSuite(t);
  db.status = 'pending';
  db.eligible = true;
  assert.equal((await call(manage,'owner',{op:'issue',email})).code,400);
  for (const op of ['activate','approve','save','analyse']) {
    const res = await call(cases,'member',{...spoof,op,id,code:'ABCD-EFGH-JKLM-NPQR'});
    assert.ok([400,403].includes(res.code));
  }
  assert.equal((await call(cases,'member',undefined,{id})).code,403);
  assert.deepEqual(db.matches,[]);
  assert.deepEqual(db.writes,[]);
  assert.ok(!db.reads.includes('/rest/v1/bil_command_cases'));
});

async function checkGate(status) {
  const res = await call(cases,'member',undefined,{user_id:owner});
  assert.equal(res.code,200);
  assert.deepEqual(res.data,{activationRequired:true,status,email,name,confirmed:true});
}

test('request uses verified identity, owner approval opens the library and revocation closes it', async t => {
  const db = mockSuite(t);
  await checkGate('none');
  assert.deepEqual(db.reads,['/rest/v1/bil_command_members']);
  assert.deepEqual(db.service,[matchRPC,'/rest/v1/bil_command_requests']);
  assert.deepEqual(db.matches,[verified]);
  assert.equal((await call(cases,'member',{...spoof,op:'request'})).code,200);
  assert.deepEqual(db.writes,[verified]);
  assert.deepEqual(db.matches,[verified]);
  await checkGate('pending');
  assert.deepEqual((await call(manage,'owner')).data,{requests:[row]});
  assert.deepEqual((await call(manage,'owner',undefined,{summary:'count'})).data,{pending:1});
  for (const op of ['approve','revoke']) {
    const res = await call(manage,'owner',{op,id,owner_id:member});
    assert.equal(res.code,200);
    assert.deepEqual(db.writes.at(-1),{p_owner:owner,p_id:id,p_op:op});
    if (op === 'approve') assert.deepEqual((await call(cases,'member')).data.cases,[]);
  }
  await checkGate('revoked');
});

test('trusted matching runs only on overview and uses server identity, then checks membership again', async t => {
  const db = mockSuite(t);
  db.eligible = true;
  const overview = await call(cases,'member',undefined,{...spoof,p_user:owner,p_email:spoof.email,p_name:spoof.name});
  assert.equal(overview.code,200);
  assert.deepEqual(overview.data.cases,[]);
  assert.deepEqual(db.service,[matchRPC]);
  assert.deepEqual(db.matches,[verified]);
  assert.deepEqual(db.reads,['/rest/v1/bil_command_members','/rest/v1/bil_command_members','/rest/v1/bil_command_cases']);
  assert.deepEqual((await call(cases,'member')).data.cases,[]);
  assert.deepEqual(db.matches,[verified]);
});

test('a successful match alone cannot authorise case reads without an active membership', async t => {
  const db = mockSuite(t);
  db.eligible = true;
  db.skipGrant = true;
  await checkGate('none');
  assert.deepEqual(db.matches,[verified]);
  assert.deepEqual(db.reads,['/rest/v1/bil_command_members','/rest/v1/bil_command_members']);
});

test('revoked accounts cannot regain access through the match or a direct case link', async t => {
  const db = mockSuite(t);
  db.status = 'revoked';
  db.eligible = true;
  await checkGate('revoked');
  assert.equal((await call(cases,'member',undefined,{id})).code,403);
  assert.deepEqual(db.matches,[]);
  assert.ok(!db.reads.includes('/rest/v1/bil_command_cases'));
});

test('owner summary cannot be requested by a member', async t => {
  const db = mockSuite(t);
  assert.equal((await call(manage,'member',undefined,{summary:'count'})).code,403);
  assert.deepEqual(db.service,[]);
});

test('the owner uses existing owner verification without a member match', async t => {
  const db = mockSuite(t);
  const overview = await call(cases,'owner');
  assert.equal(overview.code,200);
  assert.deepEqual(overview.data.cases,[]);
  assert.deepEqual(db.matches,[]);
  assert.deepEqual(db.service,['/rest/v1/bil_command_members']);
});

test('an owner decline leaves the case library closed', async t => {
  const db = mockSuite(t);
  db.status = 'pending';
  assert.equal((await call(manage,'owner',{op:'decline',id})).code,200);
  assert.deepEqual(db.writes,[{p_owner:owner,p_id:id,p_op:'decline'}]);
  await checkGate('declined');
  assert.ok(!db.reads.includes('/rest/v1/bil_command_cases'));
});
