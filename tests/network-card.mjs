import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {bootNextSessionCard} from '../js/next-session.js';
import {emptyCard} from '../js/next-session-core.js';

const sender = readFileSync(new URL('../js/network-card.js', import.meta.url), 'utf8');
const origin = 'https://suite.example';
const example = () => ({
  title: 'Friday', facts: 'Sam turned back two pages.', alternatives: 'Sam could be checking the dates.',
  questions: ['What was on the page?'], assumption: 'Do not carry over other fields.'
});
const tick = () => new Promise(resolve => setImmediate(resolve));

function tab(path, id) {
  const state = id ? {profile:{id},session:{user:{id}}} : {profile:null,session:null};
  const listeners = new Map(), timers = new Set();
  return {
    location: new URL(path, origin), MessageChannel,
    BILAuth: {state, init: async () => id ? {profile:{id}} : {mode:'anonymous'}, workspace:async () => ({})},
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (fn === listeners.get(type)) listeners.delete(type); },
    emit: (type, event) => listeners.get(type)?.(event),
    setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn),
    timers, listeners
  };
}

function fixture(first = 'member', second = first) {
  const parent = tab('/evidence-network.html', first), child = tab('/next-session.html#network-draft', second);
  const nodes = new Map(), urls = [], results = [], signals = [];
  const node = () => ({
    value:'', checked:false, append(){}, replaceChildren(){}, scrollIntoView(){},
    addEventListener(type, fn){ this[type] = fn; }
  });
  const field = id => { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); };
  const doc = {getElementById:field, querySelectorAll:() => [], createElement:node};
  const mount = () => bootNextSessionCard({doc, win:child, authLoader:async () => {}});
  child.opener = parent;
  parent.open = (url, name) => { urls.push([url,name]); return child; };
  parent.postMessage = (data, target, ports) => {
    assert.equal(target, origin);
    signals.push({origin, source:child, data, ports});
  };
  runInNewContext(sender, {window:parent});
  const open = (input = example()) => parent.BILOpenNetworkCard(input, (text,error) => results.push({text,error}));
  const send = (overrides = {}) => parent.emit('message', {...signals[0],...overrides});
  return {parent, child, field, open, mount, send, urls, signals, results};
}

test('verified accounts and guest practice transfer just the selected fields once, without saving', async () => {
  for (const id of ['member', null]) {
    for (const count of [1, 2, 3]) {
      const u = fixture(id), input = example();
      input.questions = ['What happened?', 'What changed?', 'What would help?'].slice(0, count);
      u.open(input);
      const expected = {...emptyCard(), title:input.title, facts:input.facts, alternatives:input.alternatives,
        questions:[...input.questions, '', ''].slice(0, 3)};
      input.questions[0] = 'Changed after opening';
      assert.deepEqual(u.urls, [['/next-session.html#network-draft','_blank']]);
      const editor = await u.mount();
      assert.deepEqual(editor.snapshot(), emptyCard());
      assert.equal(u.signals[0].data, 'bil:network-card:ready');
      await u.send();
      await u.send();
      await tick(); await tick();
      assert.deepEqual(editor.snapshot(), expected);
      assert.equal(editor.hasEdits(), true);
      assert.equal(u.results.length, 1);
      assert.equal(u.results[0].error, false);
      assert.equal(u.parent.timers.size + u.child.timers.size, 0);
      assert.equal(u.parent.listeners.has('message'), false);
    }
  }
});

test('plain editor loads normally and does not request a draft', async () => {
  const u = fixture();
  u.child.location.hash = '';
  const editor = await u.mount();
  assert.deepEqual(editor.snapshot(), emptyCard());
  assert.equal(u.signals.length, 0);
  assert.equal(u.child.timers.size, 0);
});

test('the handshake ignores the wrong origin or source, and expires without sending', async () => {
  const u = fixture();
  u.open();
  const editor = await u.mount();
  await u.send({origin:'https://another.example'});
  await u.send({source:{}});
  assert.equal(u.parent.listeners.has('message'), true);
  for (const timer of u.parent.timers) timer();
  await u.send();
  for (const timer of u.child.timers) timer();
  assert.equal(u.results[0].error, true);
  assert.deepEqual(editor.snapshot(), emptyCard());
});

test('no transfer on an account mismatch, unverified workspace, tab navigation or sign-out', async () => {
  for (const [first, second, change] of [
    ['a', 'b'], ['a', null], [null, 'b'],
    [null, null, u => { u.child.BILAuth.init = async () => ({mode:'anonymous',accountUnavailable:true}); }],
    ['a', 'a', u => { u.parent.BILAuth.state.closed = true; }],
    ['a', 'a', u => { u.child.BILAuth.state.session.user.id = 'b'; }],
    ['a', 'a', u => { u.child.location.hash = ''; }],
    ['a', 'a', u => { u.child.opener = null; }]
  ]) {
    const u = fixture(first, second);
    u.open();
    const editor = await u.mount();
    change?.(u);
    await u.send();
    await tick();
    assert.equal(u.results[0].error, true);
    assert.deepEqual(editor.snapshot(), emptyCard());
  }
});

test('edits, follow-up work and account switches while a reply is in flight are protected', async () => {
  for (const field of ['facts','agreedAction','session']) {
    const u = fixture();
    u.open();
    const editor = await u.mount();
    await u.send();
    if (field === 'session') u.child.BILAuth.state.closed = true;
    else { u.field(field).value = 'Keep this'; u.field(field).input(); }
    await tick(); await tick();
    assert.equal(u.results[0].error, true);
    assert.equal(editor.snapshot().title, '');
    if (field !== 'session') assert.equal(u.field(field).value, 'Keep this');
  }
});

test('bad input never opens a tab and blocked pop-ups are reported', () => {
  const u = fixture();
  for (const change of [{questions:[]}, {questions:[' ']}, {questions:['a','b','c','d']},
    {questions:['x'.repeat(601)]}, {facts:'x'.repeat(2001)}, {alternatives:null}, {title:'x'.repeat(121)}]) {
    u.open({...example(), ...change});
  }
  assert.equal(u.urls.length, 0);
  assert.equal(u.results.length, 7);
  assert.ok(u.results.every(r => r.error));
  u.parent.open = () => null;
  u.open();
  assert.match(u.results.at(-1).text, /pop-ups/);
});
