import test from 'node:test';
import assert from 'node:assert/strict';
import {createPitchMic} from '../js/studio-mic.js';

function stream() {
  const track = Object.assign(new EventTarget(), {
    readyState: 'live', stops: 0, stop() { this.stops++; this.readyState = 'ended'; }
  });
  return {track, getTracks: () => [track], getAudioTracks: () => [track]};
}

function setup(t) {
  const state = {requests: [], contexts: [], statuses: [], points: [], timers: new Set(), intervals: new Set(), time: 1.25};
  function replace(key, value) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {configurable: true, value});
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  state.doc = Object.assign(new EventTarget(), {hidden: false});
  state.win = new EventTarget();
  replace('document', state.doc);
  replace('window', state.win);
  replace('navigator', {mediaDevices: {getUserMedia(options) {
    return new Promise((resolve,reject) => state.requests.push({options, resolve, reject}));
  }}});
  replace('setInterval', (fn, ms) => { state.intervals.add(fn); state.ms = ms; return fn; });
  replace('clearInterval', fn => state.intervals.delete(fn));
  replace('setTimeout', fn => { state.timers.add(fn); return fn; });
  replace('clearTimeout', fn => state.timers.delete(fn));
  replace('AudioContext', class extends EventTarget {
    constructor() {
      super();
      if (state.noAudio) throw Error('unavailable');
      this.state = 'suspended';
      this.sampleRate = 48000;
      this.closed = 0;
      state.contexts.push(this);
    }
    async resume() {
      if (state.noResume) throw Error('resume failed');
      this.state = 'running';
    }
    createMediaStreamSource(stream) {
      this.stream = stream;
      return this.source = {
        connect: target => { this.target = target; },
        disconnect: () => { this.disconnected = true; }
      };
    }
    createAnalyser() {
      if (state.noAnalyser) throw Error('unavailable');
      return this.analyser = {
        getFloatTimeDomainData(frame) {
          if (state.badFrame) throw Error('mic disconnected');
          state.lastFrame = frame;
          for (let i = 0; i < frame.length; i++) frame[i] = state.silent ? 0 : 1.1 * Math.sin(2*Math.PI*200*i/48000);
        },
        disconnect() { this.disconnected = true; }
      };
    }
    async close() { this.closed++; this.state = 'closed'; }
  });
  state.mic = createPitchMic({
    onStatus: (name, message, input) => { state.statuses.push(name); state.message = message; state.input = input; },
    getTime: () => state.time,
    onPoint: p => state.points.push(p)
  });
  state.begin = async () => {
    const start = state.mic.start();
    const input = stream();
    state.requests.at(-1).resolve(input);
    await start;
    return input;
  };
  return state;
}

test('pitch can borrow tab audio without requesting a microphone or stopping the share',async t=>{
  const h=setup(t),input=stream();
  const video={stops:0,stop(){this.stops++;}};
  input.getTracks=()=>[input.track,video];
  await h.mic.start(input);
  assert.equal(h.requests.length,0);
  assert.equal(h.input,input);
  assert.equal(h.contexts[0].stream,input);
  [...h.intervals][0]();
  assert.equal(h.points.length,1);
  h.mic.stop();
  assert.equal(h.intervals.size,0);
  assert.equal(h.contexts[0].closed,1);
  assert.equal(h.input,undefined);
  assert.equal(input.track.stops,0);
  assert.equal(video.stops,0);
  await h.mic.start(input);
  input.track.dispatchEvent(new Event('ended'));
  assert.equal(h.intervals.size,0);
  assert.equal(h.statuses.at(-1),'stopped');
  assert.equal(video.stops,0);
});

test('missing, ended and cancelled tab audio never fall back to the microphone',async t=>{
  const h=setup(t);
  for(const cause of ['missing','ended','cancelled']){
    const input=stream();
    if(cause==='missing')input.getAudioTracks=()=>[];
    if(cause==='ended')input.track.readyState='ended';
    const ready=h.mic.start(input);
    if(cause==='cancelled')h.mic.stop();
    await ready;
    assert.equal(h.requests.length,0);
    assert.equal(h.input,undefined);
    assert.equal(h.statuses.at(-1),cause==='cancelled'?'stopped':'error');
    assert.equal(input.track.stops,0);
    assert.equal(h.intervals.size,0);
    assert.equal(h.timers.size,0);
  }
});

test('no auto-start or audio feedback, emits only timed pitch and peak, releases all resources', async t => {
  const h = setup(t);
  assert.equal(h.requests.length,0);
  assert.equal(h.contexts.length,0);
  const input = await h.begin();
  await h.mic.start();
  assert.deepEqual(h.requests.map(v => v.options), [{audio:true,video:false}]);
  assert.deepEqual(h.statuses,['starting','running']);
  assert.equal(h.timers.size,0);
  assert.equal(h.intervals.size,1);
  assert.equal(h.ms,60);
  const ctx = h.contexts[0], [read] = h.intervals;
  assert.equal(ctx.target,ctx.analyser);
  assert.equal(ctx.stream,input);
  read();
  assert.ok(h.lastFrame.length >= 4096 && h.lastFrame.every(n => n === 0));
  assert.deepEqual(Object.keys(h.points[0]).sort(),['hz','level','time']);
  assert.ok(Math.abs(h.points[0].hz - 200) < 1);
  assert.equal(h.points[0].level,1);
  assert.equal(h.points[0].time,1.25);
  h.silent = true;
  h.time = 1.31;
  read();
  assert.deepEqual(h.points[1],{time:1.31,hz:null,level:0});
  h.mic.stop();
  h.mic.stop();
  read();
  assert.equal(h.points.length,2);
  assert.equal(h.statuses.at(-1),'stopped');
  assert.equal(h.intervals.size,0);
  assert.equal(ctx.closed,1);
  assert.equal(input.track.stops,1);
  assert.ok(ctx.disconnected && ctx.analyser.disconnected);
});

test('cancellation resolves before permission and a late grant cannot replace a retry', async t => {
  const h = setup(t);
  const waiting = h.mic.start();
  h.mic.stop();
  await waiting;
  assert.equal(h.timers.size,0);
  assert.equal(h.contexts[0].closed,1);
  const next = await h.begin(), old = stream();
  h.requests[0].resolve(old);
  await Promise.resolve();
  assert.equal(old.track.stops,1);
  assert.equal(next.track.stops,0);
  assert.equal(h.intervals.size,1);
  assert.deepEqual(h.statuses,['starting','stopped','starting','running']);
  h.mic.stop();
});

test('visibility, page exit, permission timeout and track end clear active and pending streams', async t => {
  const h = setup(t);
  const pending = h.mic.start();
  h.doc.hidden = true;
  h.doc.dispatchEvent(new Event('visibilitychange'));
  await pending;
  const late = stream();
  h.requests[0].resolve(late);
  await Promise.resolve();
  assert.equal(late.track.stops,1);
  await h.mic.start();
  assert.equal(h.requests.length,1);
  h.doc.hidden = false;
  const timeout = h.mic.start();
  [...h.timers][0]();
  await timeout;
  assert.equal(h.statuses.at(-1),'error');
  h.requests[1].reject(Error('cancelled'));
  for (const trigger of [
    input => input.track.dispatchEvent(new Event('ended')),
    () => h.win.dispatchEvent(new Event('pagehide')),
    () => { h.doc.hidden = true; h.doc.dispatchEvent(new Event('visibilitychange')); }
  ]) {
    const input = await h.begin();
    trigger(input);
    assert.equal(input.track.stops,1);
    assert.equal(h.contexts.at(-1).closed,1);
    assert.equal(h.intervals.size,0);
    assert.equal(h.statuses.at(-1),'stopped');
  }
});

test('denial, broken audio setup, context interruption and frame errors all fail closed', async t => {
  const h = setup(t);
  h.noAudio = true;
  await h.mic.start();
  assert.equal(h.requests.length,0);
  assert.equal(h.statuses.at(-1),'error');
  h.noAudio = false;
  const denied = h.mic.start();
  h.requests[0].reject(new DOMException('Denied','NotAllowedError'));
  await denied;
  assert.match(h.message,/permission/);
  assert.equal(h.contexts[0].closed,1);
  for (const fault of ['noResume','noAnalyser','badFrame','interruption']) {
    h[fault] = true;
    const input = await h.begin();
    const ctx = h.contexts.at(-1);
    if (fault==='badFrame') [...h.intervals][0]();
    if (fault==='interruption') {
      ctx.state = 'interrupted';
      ctx.dispatchEvent(new Event('statechange'));
    }
    assert.equal(h.statuses.at(-1),'error');
    assert.equal(ctx.closed,1);
    assert.equal(input.track.stops,1);
    assert.equal(h.intervals.size,0);
    assert.equal(h.timers.size,0);
    h[fault] = false;
  }
});
