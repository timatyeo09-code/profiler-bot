import test from 'node:test';
import assert from 'node:assert/strict';
import manage from '../api/command-access.js';
import {codeDigest, emailDigest} from '../api/_command.js';

const owner = '10000000-0000-4000-8000-000000000001';
const member = '10000000-0000-4000-8000-000000000002';
const invite = '10000000-0000-4000-8000-000000000003';
const email = 'practice.user@example.invalid';
const masked = 'p•••r@example.invalid';
const expires = '2077-10-15T12:00:00.000Z';
const issue = {op:'issue', email:'  PRACTICE.User@example.invalid  '};
const revoke = {op:'revoke', id:invite};

function mockSuite(t) {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = {
    VERCEL_ENV:'production', SUPABASE_URL:'https://auth.invalid', SUPABASE_ANON_KEY:'sb_publishable_fake',
    SUPABASE_SERVICE_ROLE_KEY:'test-service-only', BIL_OWNER_USER_IDS:owner
  };
  const db = {service:[], reads:[], confirmed:true, email, active:false};
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const {origin, pathname, searchParams} = new URL(url);
    const headers = new Headers(options.headers);
    const bearer = headers.get('authorization');
    const uid = bearer === 'Bearer member' ? member : bearer === 'Bearer owner' ? owner : null;
    const service = headers.get('apikey') === 'test-service-only';
    if (service) db.service.push({url, headers:[...headers], body:options.body});
    assert.equal(origin, 'https://auth.invalid');
    if (!service) {
      assert.equal(headers.get('apikey'), 'sb_publishable_fake');
      assert.ok(uid);
      if (pathname === '/auth/v1/user') return Response.json({
        id:uid, email:uid === owner ? 'owner@example.invalid' : db.email,
        email_confirmed_at:db.confirmed ? '2025-01-01T00:00:00Z' : null,
        user_metadata:{is_owner:true, role:'admin', email, email_verified:true, id:owner}
      });
      if (pathname === '/rest/v1/profiles') return Response.json([{
        id:uid, role:'admin', subscription_tier:'admin', account_status:'active'
      }]);
      db.reads.push(pathname);
      if (pathname === '/rest/v1/bil_command_members') {
        assert.equal(searchParams.get('user_id'), 'eq.' + uid);
        return Response.json(db.active ? [{user_id:uid, active:true, runs:[]}] : []);
      }
    } else {
      assert.equal(bearer, 'Bearer test-service-only');
      const args = options.body && JSON.parse(options.body);
      switch (pathname) {
        case '/rest/v1/rpc/bil_command_issue':
          db.issued = args;
          return Response.json(expires);
        case '/rest/v1/bil_command_invites':
          assert.equal(searchParams.get('issued_by'), 'eq.' + owner);
          return Response.json([{id:invite, email:masked, expires_at:expires, code_digest:'private', email_digest:'private'}]);
        case '/rest/v1/rpc/bil_command_activate':
          db.activation = args;
          db.active = args.p_user === member && args.p_email_digest === db.issued.p_email_digest &&
            args.p_code_digest === db.issued.p_code_digest && !db.used;
          if (db.active) db.used = true;
          return Response.json(db.active);
        case '/rest/v1/rpc/bil_command_revoke':
          db.revocation = args;
          db.active = false;
          return Response.json(true);
      }
    }
    throw new Error('Unrecognised request in invitation tests');
  });
  return db;
}

async function call(endpoint, session, body) {
  const headers = new Headers();
  const res = {
    setHeader(k,v) { headers.set(k,v); },
    status(status) { this.code = status; return this; },
    json(payload) { this.data = payload; }
  };
  await endpoint({
    method:body ? 'POST' : 'GET', query:{}, body,
    headers:{authorization:'Bearer ' + session, host:'suite.invalid', origin:'https://suite.invalid',
      'content-type':'application/json', 'x-bil':'1', 'x-owner-id':owner, 'x-bil-role':'admin'}
  },res);
  assert.match(headers.get('cache-control') || '', /no-store/);
  return res;
}

for (const body of [undefined, issue, revoke]) {
  test('a non-owner cannot ' + (body?.op || 'list') + ' invitations by claiming admin rights', async t => {
    const db = mockSuite(t);
    const res = await call(manage, 'member', body && {...body, is_owner:true, user_id:owner});
    assert.equal(res.code,403);
    assert.deepEqual(Object.keys(res.data), ['error']);
    assert.deepEqual(db.service, []);
    assert.deepEqual(db.reads, []);
  });
}

test('adding a second reporting owner cannot silently grant code management access', async t => {
  const db = mockSuite(t);
  process.env.BIL_OWNER_USER_IDS = owner + ',' + member;
  for (const user of ['owner','member']) {
    assert.equal((await call(manage,user,issue)).code,403);
  }
  assert.deepEqual(db.service,[]);
});

function assertPrivate(db, code) {
  const requests = decodeURIComponent(JSON.stringify(db.service)).toLowerCase();
  for (const cleartext of [email, 'different@example.invalid', code, code.replaceAll('-','')]) {
    assert.equal(requests.includes(cleartext.toLowerCase()), false, 'unexpected raw email or code at storage boundary');
  }
}

async function issueCode(db) {
  const res = await call(manage,'owner',issue);
  assert.equal(res.code,200);
  const {code,expires_at} = res.data;
  assert.match(code,/^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  assert.equal(expires_at,expires);
  assert.deepEqual(db.issued, {
    p_owner:owner, p_email:masked, p_email_digest:emailDigest(email), p_code_digest:codeDigest(code.replaceAll('-',''))
  });
  assertPrivate(db,code);
  return code;
}

test('only issuance returns the original code and the owner list omits both digests', async t => {
  const db = mockSuite(t);
  const code = await issueCode(db);
  const list = await call(manage,'owner');
  assert.equal(list.code,200);
  assert.deepEqual(JSON.parse(JSON.stringify(list.data)), {invites:[{id:invite, email:masked, expires_at:expires, status:'pending'}]});
  assertPrivate(db,code);
});

test('a personal code requires a confirmed matching sign-in and cannot be reused after revocation', async t => {
  const db = mockSuite(t);
  const cases = (await import('../api/command-cases.js')).default;
  const code = await issueCode(db);
  const pending = await call(cases,'member');
  assert.equal(pending.code,200);
  assert.equal(pending.data.activationRequired,true);
  assert.equal(pending.data.cases,undefined);
  assert.deepEqual(db.reads,['/rest/v1/bil_command_members']);
  const activate = () => call(cases,'member',{op:'activate', code, email, user_id:owner, email_confirmed_at:'2025-01-01'});
  db.confirmed = false;
  assert.ok([400,403].includes((await activate()).code));
  assert.equal(db.activation,undefined);
  db.confirmed = true;
  db.email = 'different@example.invalid';
  assert.ok([400,403].includes((await activate()).code));
  assert.equal(db.activation.p_email_digest,emailDigest(db.email));
  db.email = email;
  const result = await activate();
  assert.equal(result.code,200);
  assert.equal(result.data.ok,true);
  assert.deepEqual(db.activation,{
    p_user:member, p_email_digest:db.issued.p_email_digest, p_code_digest:db.issued.p_code_digest
  });
  assert.equal((await call(manage,'owner',revoke)).data.ok,true);
  assert.deepEqual(db.revocation,{p_owner:owner, p_id:invite});
  assert.ok([400,403].includes((await activate()).code));
  assert.equal(db.active,false);
  assertPrivate(db,code);
});
