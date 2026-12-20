import test from 'node:test';
import assert from 'node:assert/strict';
import {createLiveCaptions} from '../js/live-captions.js';
import {createSpeechHandler} from '../js/studio-asr-worker.js';

test('The pinned ASR worker loads once, accepts serial windows, clears PCM and enforces size limits', async () => {
  const sent = [];
  let loads = 0, calls = 0;
  const receive = createSpeechHandler(async () => {
    loads++;
    return async pcm => {
      calls++;
      assert.equal(pcm[0], .5);
      return {chunks:[{text:'Yes', timestamp:[0, .5]}]};
    };
  }, message => sent.push(message));
  const run = async (type, size = 16000) => {
    const pcm = new Float32Array(size).fill(.5);
    await receive({data:{type,pcm}});
    if (sent.at(-1).type === 'done') assert.ok(pcm.every(x => !x));
    return sent.at(-1).type;
  };
  assert.equal(await run('segment'),'failed');
  assert.equal(await run('load'),'ready');
  assert.equal(await run('segment'),'done');
  assert.equal(await run('segment',72000),'done');
  assert.equal(sent.at(-1).words[0].text,'Yes');
  assert.equal(await run('segment',72001),'failed');
  assert.equal(await run('listen'),'done');
  assert.equal(await run('listen'),'failed');
  assert.equal(loads,1);
  assert.equal(calls,3);
});

function setup(t) {
  const h = {now:9, states:[], batches:[], timers:new Set(), workers:[], taps:[], contexts:[]};
  function mock(key, val) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value:val, configurable:true});
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else delete globalThis[key];
    });
  }
  mock('document',Object.assign(new EventTarget(), {hidden:false}));
  mock('window',new EventTarget());
  mock('setTimeout', fn => h.timers.add(fn) && fn);
  mock('clearTimeout', fn => h.timers.delete(fn));
  mock('Worker',class {
    constructor(url) {
      assert.match(url.pathname,/studio-asr-worker\.js$/);
      this.messages = [];
      h.workers.push(this);
    }
    postMessage(data, transfer=[]) { this.messages.push(structuredClone(data, {transfer})); }
    reply(type, words) { this.onmessage({data:{type,words}}); }
    terminate() { this.closed = true; }
  });
  mock('AudioContext',class extends EventTarget {
    constructor() {
      super();
      h.contexts.push(this);
      this.currentTime = 0;
      this.audioWorklet = {addModule:async url=>assert.match(url.pathname,/live-pcm\.js$/)};
    }
    async resume() { this.state = 'running'; }
    createMediaStreamSource(stream) {
      assert.equal(stream,h.stream);
      return {connect: node => this.source = node, disconnect: () => this.source = null};
    }
    async close() { this.closed = true; }
  });
  mock('AudioWorkletNode',class {
    constructor(ctx, name, options) {
      assert.equal(options.numberOfOutputs,0);
      assert.equal(name,'bil-caption-pcm');
      h.taps.push(this);
      this.port = {postMessage() {}, close:() => this.closed = true};
    }
    disconnect() {}
  });
  h.track = Object.assign(new EventTarget(),{readyState:'live', stop:()=>h.ended=true});
  h.stream = {getAudioTracks:()=>[h.track]};
  h.captions = createLiveCaptions({
    getTime:()=>h.now, onStatus:(s,m)=>{ h.states.push(s); h.msg=m; }, onWords:w=>h.batches.push(w)
  });
  h.load = async () => {
    h.captions.start(h.stream);
    await new Promise(resolve=>setImmediate(resolve));
    const job = h.workers.at(-1);
    assert.deepEqual(job.messages,[{type:'load'}]);
    return job;
  };
  h.push = (n, level=.03) => {
    for(let i=0;i<n;i++) {
      h.now+=.1;
      h.taps.at(-1).port.onmessage({data:{end:h.now-9, pcm:new Float32Array(1600).fill(level)}});
    }
  };
  return h;
}
test('Opt-in captures only after ready, gates silence and preserves absolute times across overlapping windows',async t=>{
  const h=setup(t);
  assert.equal(h.workers.length,0);
  const worker=await h.load();
  assert.equal(h.taps.length,0);
  worker.reply('ready');
  assert.deepEqual(h.states,['starting','running']);
  h.push(64,0);
  assert.equal(worker.messages.length,1);
  h.push(23);
  assert.equal(worker.messages.length,2);
  const window=worker.messages[1];
  assert.equal(window.type,'segment');
  assert.equal(window.pcm.length,51200);
  const origin=h.now-3.2;
  worker.reply('done',[{text:'hello',start:2.8,end:3.2}]);
  assert.ok(Math.abs(h.batches[0][0].start-(origin+2.8))<1e-5);
  assert.equal(h.batches[0][0].estimated,true);
  h.push(27);
  worker.reply('done',[{text:'hello',start:.08,end:.5},{text:'again',start:.6,end:1.1}]);
  assert.deepEqual(h.batches[1].map(w=>w.text),['again']);
  h.captions.stop();
  assert.equal(h.timers.size,0);
  assert.ok(!h.ended && h.contexts[0].closed && h.taps[0].closed && worker.closed);
  worker.reply('done',[{text:'stale',start:.4,end:.6}]);
  assert.equal(h.batches.length,2);
});
test('A slow recogniser retains only a bounded current window and stops at timeout', async t=>{
  const h=setup(t), worker=await h.load();
  worker.reply('ready');
  h.push(18);
  h.push(4,0);
  assert.equal(worker.messages[1].pcm.length,22*1600);
  h.push(100);
  assert.equal(worker.messages.length,2);
  assert.match(h.msg,/behind/);
  worker.reply('done',[]);
  assert.equal(worker.messages[2].pcm.length,45*1600);
  [...h.timers][0]();
  assert.equal(h.states.at(-1),'error');
  assert.ok(worker.closed && !h.ended);
});
test('Cancellation, permission end, hidden tab, unsupported source and worker errors stop only captions', async t=>{
  const h=setup(t);
  h.captions.start({getAudioTracks:()=>[]});
  assert.equal(h.states.at(-1),'error');
  assert.equal(h.workers.length,0);
  h.captions.start(h.stream);
  h.captions.stop();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.workers[0].messages.length,0);
  for(const event of ['failure','ended','pagehide','hidden']){
    const worker=await h.load();
    worker.reply('ready');
    h.push(10);
    if(event==='failure') worker.reply('failed');
    if(event==='ended') h.track.dispatchEvent(new Event('ended'));
    if(event==='pagehide') window.dispatchEvent(new Event('pagehide'));
    if(event==='hidden') {
      document.hidden=true;
      document.dispatchEvent(new Event('visibilitychange'));
    }
    assert.equal(h.states.at(-1), event==='failure'?'error':'stopped');
    assert.ok(worker.closed && h.contexts.at(-1).closed && h.taps.at(-1).closed && !h.ended);
    assert.equal(h.timers.size,0);
  }
});

test('The audio sink downsamples 44.1 kHz and 48 kHz, limits unacknowledged blocks, and timestamps after gaps',async()=>{
  const {runInNewContext}=await import('node:vm');
  const {readFileSync}=await import('node:fs');
  const code=readFileSync(new URL('../js/live-pcm.js',import.meta.url),'utf8');
  for (const rate of [44100,48000]){
    const data=[];
    let tap;
    const sandbox={
      sampleRate:rate,currentFrame:0,
      AudioWorkletProcessor:class {
        constructor(){this.port={postMessage:(d,transfer)=>data.push(structuredClone(d,{transfer}))};}
      },
      registerProcessor:(name, impl)=>{assert.equal(name,'bil-caption-pcm');tap=new impl();}
    };
    runInNewContext(code,sandbox);
    const process=()=>{
      tap.process([[new Float32Array(rate/10).fill(.3)]]);
      sandbox.currentFrame+=rate/10;
    };
    for(let i=0;i<7;i++) process();
    assert.equal(data.length,4);
    tap.port.onmessage();
    process();
    assert.equal(data.length,5);
    assert.ok(Math.abs(data.at(-1).end-.8)<1e-6);
    assert.equal(data.at(-1).pcm.length,1600);
    assert.ok(data.at(-1).pcm.every(x=>Math.abs(x-.3)<1e-5));
  }
});

test('Only a matching token with overlapping time at a live window boundary is suppressed',async t=>{
  const h=setup(t);
  for(const [word,start,expected] of [
    ['open',.44,['again']], // First window ends at 3.2s, second begins at 2.7s.
    ['open',.50,['open','again']],
    ['open',.55,['open','again']],
    ['close',.44,['close','again']]
  ]) {
    const worker=await h.load();
    worker.reply('ready');
    h.push(32);
    worker.reply('done',[{text:'Open,',start:3.16,end:3.2}]);
    h.push(27);
    worker.reply('done',[{text:word,start,end:.78},{text:'again',start:.9,end:1.2}]);
    assert.deepEqual(h.batches.at(-1).map(w=>w.text),expected);
    h.captions.stop();
  }
});

test('Dropping silence or overlap during slow inference never reports missing speech',async t=>{
  const h=setup(t), worker=await h.load();
  worker.reply('ready');
  h.push(32);
  h.push(80,0);
  worker.reply('done',[{text:'Hello',start:.4,end:.7}]);
  assert.equal(worker.messages.length,2);
  assert.doesNotMatch(h.msg,/behind|skipped/);
  h.captions.stop();
});
