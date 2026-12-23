import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ownerOverview from '../api/owner-overview.js';

const member = '20000000-0000-4000-8000-000000000001';
const owner = '20000000-0000-4000-8000-000000000002';
const auth = '/auth/v1/user';
const profiles = '/rest/v1/profiles';

// No real sessions, service credentials, case records or AI calls in these tests.
async function denied(t, {handler, method='GET', config=true, signedIn=true, profile={}, statuses, expected}) {
  const original = process.env;
  t.after(() => { process.env = original; });
  process.env = {
    VERCEL_ENV: config ? 'production' : 'preview',
    BIL_OWNER_USER_IDS: owner, BIL_USAGE_ENABLED: 'true', BIL_DEMO_CODE: 'test-demo',
    SUPABASE_SERVICE_ROLE_KEY: 'test-service', ANTHROPIC_API_KEY: 'test-model',
    ...(config && {SUPABASE_URL: 'https://suite.invalid', SUPABASE_ANON_KEY: 'sb_publishable_test'})
  };
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const {origin, pathname} = new URL(url);
    const headers = new Headers(options.headers);
    calls.push(pathname);
    if (origin !== 'https://suite.invalid' || headers.get('apikey') !== 'sb_publishable_test' ||
        headers.get('authorization') !== 'Bearer test-session') {
      calls.push('unexpected origin or credentials');
      throw new Error('Blocked request');
    }
    if (pathname === auth) return Response.json({
      id: member, user_metadata: {is_owner: true, role: 'admin', id: owner}
    });
    if (pathname === profiles) return Response.json([{
      id: member, role: 'admin', subscription_tier: 'admin', account_status: 'active', ...profile
    }]);
    throw new Error('Unexpected request beyond account verification');
  });
  const req = {
    method, query: {},
    headers: {host: 'suite.invalid', origin: 'https://suite.invalid', 'content-type': 'application/json',
      'x-bil': '1', 'x-user-id': owner, 'x-owner-id': owner, 'x-bil-role': 'admin',
      ...(signedIn && {authorization: 'Bearer test-session'})},
    body: {op: 'analyse', is_owner: true, user_id: owner, accessCode: 'test-demo'}
  };
  const response = new Headers();
  const res = {
    setHeader(k,v) { response.set(k,v); },
    status(code) { this.code = code; return this; },
    json(value) { this.payload = value; }
  };
  const endpoint = handler || (await import('../api/command-cases.js')).default;
  await endpoint(req, res);
  assert.deepEqual(calls, expected);
  assert.ok(statuses.includes(res.code), 'unexpected response status ' + res.code);
  assert.match(response.get('cache-control') || '', /no-store/i);
  assert.ok(res.payload.error);
  assert.equal(res.payload.file || res.payload.cases || res.payload.users, undefined);
}

for (const method of ['GET', 'POST']) {
  test(method + ' case endpoint denies guests', t =>
    denied(t, {method, signedIn:false, statuses:[401], expected:[]}));
  test(method + ' case endpoint cannot use legacy demo access when sign-in is unconfigured', t =>
    denied(t, {method, config:false, signedIn:false, statuses:[401,403,503], expected:[]}));
  test(method + ' case endpoint denies disabled accounts', t =>
    denied(t, {method, profile:{account_status:'disabled'}, statuses:[403], expected:[auth,profiles]}));
  test(method + ' case endpoint denies expired accounts', t =>
    denied(t, {method, profile:{access_expires_at:'2000-01-01T00:00:00Z'}, statuses:[403], expected:[auth,profiles]}));
}

test('even a Suite admin cannot claim owner access via extra headers or metadata', t =>
  denied(t, {handler:ownerOverview, statuses:[403], expected:[auth,profiles]}));

test('a guest opens the protected sign-in flow with the correct return path', async () => {
  const src = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
  assert.match(src('command-centre.html'), /<script src="\/js\/bil-auth\.js/);
  assert.doesNotMatch(src('sw.js'), /command-centre\.html|\/api\/command-cases/);
  let redirect;
  const document = {documentElement: {style:{}}};
  const location = {pathname:'/command-centre.html', search:'', hash:'', replace(url){ redirect = url; }};
  const authClient = {getSession: async () => ({data:{session:null}}), onAuthStateChange(){}};
  const window = {addEventListener(){}, supabase:{createClient: () => ({auth:authClient})}};
  runInNewContext(src('js/bil-auth.js'), {
    window, document, location,
    fetch: async path => {
      assert.equal(path, '/api/auth-config');
      return Response.json({enabled:true});
    }
  });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(redirect, '/login.html?next=%2Fcommand-centre.html');
  assert.equal(document.documentElement.style.visibility, 'hidden');
});
