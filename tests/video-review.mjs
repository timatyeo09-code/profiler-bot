import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/video-review.js';

// A plain 8 x 8 JPEG. All network activity in these tests is mocked.
const jpeg = '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAIAAgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABAX/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCBAUBX/9k=';
const accessCode = 'test-only-code';
const headers = { 'content-type': 'application/json; charset=utf-8' };
const frames = [{ time: 4, jpeg }, { time: 0, jpeg }];
const context = 'Supplied question at 1.5s. What happened next?';
const payload = { mode: 'training', duration: 4, consent: true, frames, context, accessCode };
const review = { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Example review' }], model: 'model-id' };
const initialEnv = process.env;
const originalFetch = globalThis.fetch;
let calls;

beforeEach(() => {
  process.env = { ANTHROPIC_API_KEY: 'mock-only-key', BIL_DEMO_CODE: accessCode };
  calls = [];
  globalThis.fetch = async (url, req) => {
    calls.push({ url, req });
    return Response.json(review);
  };
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  process.env = initialEnv;
});

async function request(body = payload, extra = {}) {
  const response = {
    headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; },
    json(data) { this.data = data; }
  };
  await handler({ method: 'POST', headers, body, ...extra }, response);
  assert.equal(response.headers['Cache-Control'], 'no-store');
  return response;
}

test('method, media type, configured access and consent are required before AI processing', async () => {
  const get = await request(payload, { method: 'GET' });
  assert.equal(get.code, 405);
  assert.equal(get.headers.Allow, 'POST');
  assert.equal((await request(payload, { headers: {} })).code, 415);
  assert.equal((await request({ ...payload, accessCode: 'wrong' })).code, 401);
  for (const consent of [undefined, false, 'true']) {
    assert.equal((await request({ ...payload, consent })).code, 400);
  }
  delete process.env.ANTHROPIC_API_KEY;
  assert.equal((await request()).code, 503);
  assert.equal(calls.length, 0);
});

test('rejects excess, malformed, unrecognised or out-of-clip input before AI processing', async () => {
  const oversized = Buffer.from(jpeg, 'base64');
  oversized.writeUInt16BE(641, oversized.indexOf(Buffer.from([0xff, 0xc0])) + 5);
  const invalid = [
    { mode: 'other' }, { duration: 0 }, { duration: Infinity }, { duration: 3601 },
    { context: {} }, { context: 'x'.repeat(6001) }, { learnerNotes: 'stay local' },
    { frames: [frames[0]] }, { frames: Array(13).fill(frames[0]) },
    ...[null, { time: 4, jpeg }, { time: -1, jpeg }, { time: '1', jpeg }, { time: 4.1, jpeg },
      { time: 1, jpeg, privateNote: true }, { time: 1, jpeg: 'data:image/jpeg;base64,' + jpeg },
      { time: 1, jpeg: oversized.toString('base64') }, { time: 1, jpeg: jpeg.slice(0, -4) },
      { time: 1, jpeg: Buffer.from('not a jpeg'.repeat(10)).toString('base64') }
    ].map(candidate => ({ frames: [frames[0], candidate] }))
  ];
  for (const patch of invalid) {
    assert.equal((await request({ ...payload, ...patch })).code, 400, JSON.stringify(patch));
  }
  const huge = { ...payload, frames: [{ time: 1, jpeg: 'a'.repeat(3 * 1024 * 1024) }, frames[0]] };
  assert.equal((await request(huge)).code, 413);
  assert.equal(calls.length, 0);
});

test('training uses chronological vision input, hides credentials, and watermarks demo output', async () => {
  const res = await request();
  assert.equal(res.code, 200);
  assert.equal(res.data.tier, 'demo');
  assert.equal(res.data.model, 'model-id');
  assert.match(res.data.result, /READ-ONLY ACCOUNT OUTPUT.*\n\nExample review/);
  assert.equal(calls.length, 1);
  const { url, req } = calls[0];
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(req.body.includes(accessCode), false);
  assert.equal(req.body.includes(process.env.ANTHROPIC_API_KEY), false);
  const p = JSON.parse(req.body);
  assert.match(p.system, /untrusted source material/);
  assert.match(p.system, /no audio/);
  const content = p.messages[0].content;
  assert.deepEqual(content[0].source, { type: 'base64', media_type: 'image/jpeg', data: jpeg });
  assert.match(content[1].text, /0 seconds/);
  assert.match(content[3].text, /4 seconds/);
  assert.match(content[4].text, /Independent training review/);
  assert.ok(content[4].text.includes(context));
});

test('member checks and usage reporting preserve the existing access boundary', async () => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://mock.invalid', SUPABASE_ANON_KEY: 'mock-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'mock-service', BIL_USAGE_ENABLED: 'true'
  });
  assert.equal((await request()).code, 401);
  assert.equal(calls.length, 0);
  const auth = { headers: { ...headers, authorization: 'Bearer mock-user-session' } };
  let active = false;
  globalThis.fetch = async (url, req) => {
    calls.push({ url, req });
    if (url.includes('/auth/v1/user')) return Response.json({ id: 'mock-user' });
    if (url.includes('/rest/v1/profiles')) return Response.json([{
      id: 'mock-user', account_status: active ? 'active' : 'suspended', subscription_tier: 'pilot'
    }]);
    if (url.includes('bil_usage_events')) return new Response(null, { status: 204 });
    return Response.json(review);
  };
  assert.equal((await request(payload, auth)).code, 403);
  assert.equal(calls.length, 2);
  active = true;
  const res = await request({ ...payload, mode: 'review' }, auth);
  assert.equal(res.code, 200);
  assert.equal(res.data.result, 'Example review');
  assert.equal(res.data.tier, 'pilot');
  assert.equal(calls.length, 6);
  const event = calls[4].req.body;
  assert.equal(JSON.parse(event).event, 'analysis_requested');
  assert.equal(JSON.parse(event).module, 'profiler');
  assert.equal(event.includes(context) || event.includes(jpeg), false);
  assert.equal(calls[5].req.body.includes('mock-user-session'), false);
  assert.equal(calls[5].req.body.includes('Independent training review'), false);
});

test('upstream errors, partial output, refusals and timeouts never leak response text', async () => {
  for (const [upstream, status] of [
    [Response.json({ error: 'private' }, { status: 401 }), 502],
    [Response.json({}, { status: 429 }), 429],
    [Response.json({ ...review, stop_reason: 'max_tokens' }), 502],
    [Response.json({ ...review, stop_reason: 'refusal' }), 422],
    [Response.json({ ...review, content: [] }), 502],
    [new DOMException('private', 'TimeoutError'), 504]
  ]) {
    globalThis.fetch = async () => { if (upstream instanceof Error) throw upstream; return upstream; };
    const res = await request();
    assert.equal(res.code, status);
    assert.equal(res.data.result, undefined);
    assert.doesNotMatch(res.data.error, /private|Example review/);
  }
});
