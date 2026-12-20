import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import authConfig from '../api/auth-config.js';
import me from '../api/me.js';
import overview from '../api/owner-overview.js';
import daily from '../api/owner-daily-report.js';
import redeem from '../api/redeem-invite.js';
import usage from '../api/usage.js';
import profile from '../api/profile.js';
import chat from '../api/chat.js';
import video from '../api/video-review.js';

const originalEnv = process.env;
const originalFetch = globalThis.fetch;
const owner = '11111111-1111-4111-8111-111111111111';
const member = '22222222-2222-4222-8222-222222222222';
const fixtureURL = 'https://portal-test.invalid';
const identity = '/auth/v1/user';
const profiles = '/rest/v1/profiles';
const engine = [chat, profile, video];
let calls, user, rows, unexpected;

beforeEach(() => {
  process.env = {
    SUPABASE_URL: fixtureURL,
    SUPABASE_ANON_KEY: 'sb_publishable_fixture_public',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture-private',
    ANTHROPIC_API_KEY: 'fixture-ai',
    BIL_OWNER_USER_IDS: owner,
    BIL_USAGE_ENABLED: 'false'
  };
  calls = [];
  unexpected = [];
  user = { id: member };
  rows = [{ id: member, subscription_tier: 'professional', account_status: 'active' }];
  // No network or live credentials. Treat even a caught unexpected request as a failure.
  globalThis.fetch = async (url, init = {}) => {
    const { origin, pathname, searchParams } = new URL(url);
    calls.push(pathname);
    if (origin === fixtureURL && init.method === 'GET') {
      if (pathname === identity) return Response.json(user, { status: user ? 200 : 401 });
      if (pathname === profiles && searchParams.get('id') === 'eq.' + user.id) {
        return Response.json(rows);
      }
    }
    unexpected.push(pathname);
    throw new Error('Unexpected request in offline test');
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = originalEnv;
  assert.deepEqual(unexpected, []);
});

async function request(handler, signedIn = true) {
  const headers = { 'content-type': 'application/json' };
  if (signedIn) headers.authorization = 'Bearer fixture-session';
  const method = [authConfig, me, overview, daily].includes(handler) ? 'GET' : 'POST';
  const res = {
    headers: {},
    setHeader(key, value) { this.headers[key.toLowerCase()] = value; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; return this; }
  };
  await handler({ method, headers, body: {} }, res);
  assert.doesNotMatch(JSON.stringify(res), /fixture-(private|session|ai)/);
  return res;
}

test('public configuration returns only browser settings and is never cached', async () => {
  const res = await request(authConfig, false);
  assert.equal(res.code, 200);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(res.data, {
    enabled: true, supabaseUrl: fixtureURL, supabaseAnonKey: 'sb_publishable_fixture_public'
  });
  assert.deepEqual(calls, []);
});

test('account, owner, invite, usage and AI endpoints require a session before processing', async () => {
  for (const handler of [me, overview, redeem, usage, ...engine]) {
    assert.equal((await request(handler, false)).code, 401);
  }
  assert.deepEqual(calls, []);
});

test('expired sessions stop at identity verification', async () => {
  user = null;
  const res = await request(me);
  assert.equal(res.code, 401);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.deepEqual(calls, [identity]);
});

test('AI access requires a current active profile with a recognised plan', async () => {
  const valid = rows[0];
  for (rows of [
    [],
    [{ ...valid, account_status: 'suspended' }],
    [{ ...valid, access_expires_at: '2000-01-01T00:00:00Z' }],
    [{ ...valid, subscription_tier: 'unrecognised' }]
  ]) {
    for (const handler of engine) {
      calls.length = 0;
      assert.equal((await request(handler)).code, 403);
      assert.deepEqual(calls, [identity, profiles]);
    }
  }
});

test('administrator plan alone never confers platform owner access', async () => {
  rows[0].role = 'administrator';
  rows[0].subscription_tier = 'admin';
  const res = await request(me);
  assert.equal(res.code, 200);
  assert.equal(res.data.is_owner, false);
  assert.equal((await request(overview)).code, 403);
  delete process.env.BIL_OWNER_USER_IDS;
  assert.equal((await request(overview)).code, 403);
});

test('missing service credentials prevent owner reporting and invite writes', async () => {
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  user.id = rows[0].id = owner;
  const account = await request(me);
  assert.equal(account.data.is_owner, true);
  assert.equal((await request(overview)).code, 503);
  assert.equal((await request(redeem)).code, 503);
  assert.deepEqual(calls, [identity, profiles, identity, profiles]);
});

test('missing auth and demo configuration blocks AI, owner reports and scheduled work', async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_ANON_KEY;
  process.env.BIL_USAGE_ENABLED = 'true';
  for (const handler of engine) assert.equal((await request(handler, false)).code, 503);
  assert.equal((await request(overview, false)).code, 403);
  assert.equal((await request(daily, false)).code, 401);
  assert.deepEqual(calls, []);
});

test('production cannot fall back to legacy codes on a sign-in configuration fault', async () => {
  process.env.VERCEL_ENV = 'production';
  process.env.BIL_DEMO_CODE = 'local-fixture';
  delete process.env.SUPABASE_URL;
  for (const handler of [...engine, me, overview]) {
    assert.equal((await request(handler, false)).code, 503);
  }
  assert.deepEqual(calls, []);
});

test('an invalid, private or misplaced key cannot appear in public settings', async () => {
  for (const key of ['sb_secret_fixture', process.env.SUPABASE_SERVICE_ROLE_KEY, 'malformed', 'not.a.key']) {
    process.env.SUPABASE_ANON_KEY = key;
    const { data } = await request(authConfig, false);
    assert.deepEqual(data, { enabled: false, supabaseUrl: '', supabaseAnonKey: '' });
  }
});

test('profile must match the verified account with a valid expiry', async () => {
  const valid = rows[0];
  for (rows of [[{ ...valid, id: owner }], [valid, valid], [{ ...valid, access_expires_at: 'unknown' }]]) {
    assert.equal((await request(me)).code, 403);
  }
});

test('account service outages fail closed without exposing exception details', async () => {
  globalThis.fetch = async () => { throw new Error('fixture-private'); };
  for (const handler of [...engine, me, overview]) {
    assert.equal((await request(handler)).code, 503);
  }
});

test('private AI errors stay out of logs and of chat, report and streaming responses', async () => {
  const auth = globalThis.fetch;
  globalThis.fetch = async (url, init) => new URL(url).origin === fixtureURL ? auth(url,init)
    : Response.json({ error: { message: 'private test material' } }, {status: 500});
  const logs = [], original = console.error;
  try {
    console.error = (...v) => logs.push(v);
    for (const [handler,body] of [[profile,{content:'fictional'}], [profile,{content:'fictional',stream:true}],
      [chat,{system:'example',messages:[{role:'user',content:'fictional'}]}]]) {
      const res = { setHeader(){}, status(s){ this.code=s;return this; }, json(data){ this.data=data; } };
      await handler({method:'POST',headers:{authorization:'Bearer fixture-session'},body},res);
      assert.equal(res.code,502);
      assert.doesNotMatch(JSON.stringify(res),/private test material/);
    }
    assert.equal(logs.length,0);
  } finally {
    console.error = original;
  }
});
