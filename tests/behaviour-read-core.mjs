import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile(new URL('../js/behaviour-read-core.js',import.meta.url),'utf8');
const {PulseTracker,BlinkTracker,detectPitch,csvCell,escapeHTML} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const sine = (bpm,t,amplitude=.002) => 1 + amplitude*Math.sin(2*Math.PI*bpm/60*t);
function feedPulse(tracker,fn,{duration=14,hz=30,start=0}={}) {
  for (let i=0;i<=Math.round(duration*hz);i++) {
    const t=start+i/hz;
    tracker.add({t,value:fn(t),valid:true});
  }
  return tracker.result(start+duration);
}
function rng(seed) { return () => { seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/2**32; }; }

for (const bpm of [72,90,123]) test(`pulse returns a screened periodic estimate for synthetic ${bpm} bpm`,()=>{
 const p=new PulseTracker();const r=feedPulse(p,t=>sine(bpm,t));
 assert.ok(r.bpm!=null);assert.ok(Math.abs(r.bpm-bpm)<=1,JSON.stringify(r));
 assert.equal(r.reason,'experimental-estimate');
});
test('pulse rejects a constant signal and insufficient duration',()=>{
 const p=new PulseTracker();assert.equal(feedPulse(p,()=>1).bpm,null);
 p.reset();assert.equal(feedPulse(p,t=>sine(72,t),{duration:7}).bpm,null);
});
test('pulse rejects seeded white noise instead of returning the strongest arbitrary frequency',()=>{
 for(let seed=1;seed<=20;seed++){
  const random=rng(seed);const p=new PulseTracker();
  const r=feedPulse(p,()=>1+(random()-.5)*.01);
  assert.equal(r.bpm,null,`seed ${seed}: ${JSON.stringify(r)}`);
 }
});
test('pulse rejects different periodic rates in each half and ambiguous simultaneous rates',()=>{
 let p=new PulseTracker();assert.equal(feedPulse(p,t=>sine(t<7?66:120,t)).bpm,null);
 p=new PulseTracker();assert.equal(feedPulse(p,t=>sine(72,t)+.002*Math.sin(2*Math.PI*144/60*t)).bpm,null);
});
test('pulse rejects low cadence and resets on a tracking gap',()=>{
 const p=new PulseTracker();assert.equal(feedPulse(p,t=>sine(72,t),{hz:10}).bpm,null);
 p.reset();assert.ok(feedPulse(p,t=>sine(72,t)).bpm);
 p.add({t:14.5,value:sine(72,14.5)});
 assert.equal(p.result(14.5).bpm,null);assert.equal(p.samples.length,1);
});
test('pulse clears a prior number immediately on an invalid frame and refuses stale or invalid samples',()=>{
 const p=new PulseTracker();assert.ok(feedPulse(p,t=>sine(90,t)).bpm);
 assert.equal(p.result(14.3).bpm,null);
 p.add({t:14.033,value:1,valid:false,reason:'no-face'});
 assert.equal(p.result(14.033).bpm,null);assert.equal(p.result(14.033).reason,'no-face');
 assert.equal(p.samples.length,0);
 p.add({t:15,value:NaN});assert.equal(p.result(15).bpm,null);
});
test('pulse clears continuity when a recording is sought backwards',()=>{
 const p=new PulseTracker();feedPulse(p,t=>sine(72,t));p.add({t:1,value:sine(72,1)});
 assert.equal(p.result(1).bpm,null);assert.equal(p.samples.length,1);
});
function feedBlink(b,start,end,closed=()=>false){
 for(let i=Math.round(start*30);i<=Math.round(end*30);i++)b.add({t:i/30,closure:closed(i/30)?.8:.1,valid:true});
 return b.result(end);
}
test('blink rate requires observed time and counts completed short closures',()=>{
 const b=new BlinkTracker();assert.equal(feedBlink(b,0,4).rate,null);
 b.reset();const r=feedBlink(b,0,10,t=>(t>=2&&t<2.2)||(t>=7&&t<7.2));
 assert.equal(r.count,2);assert.ok(Math.abs(r.observedSeconds-10)<.001);assert.ok(Math.abs(r.rate-12)<.001);
});
test('blink rate excludes face-unavailable gaps from the denominator',()=>{
 const b=new BlinkTracker();feedBlink(b,0,5,t=>t>=2&&t<2.2);
 b.add({t:5.1,closure:.1,valid:false});assert.equal(b.result(5.1).rate,null);
 const r=feedBlink(b,15,20,t=>t>=17&&t<17.2);
 assert.equal(r.count,2);assert.ok(Math.abs(r.observedSeconds-10)<.001);assert.ok(Math.abs(r.rate-12)<.001);
 assert.equal(b.result(20.3).rate,null);
});
test('blink ignores a long eye closure, one-frame flicker, and a closure spanning lost tracking',()=>{
 const b=new BlinkTracker();feedBlink(b,0,10,t=>(t>=2&&t<3.5)||(t>=6&&t<6.01));assert.equal(b.result(10).count,0);
 b.reset();feedBlink(b,0,5);b.add({t:5.033,closure:.8});b.add({t:5.066,valid:false});
 feedBlink(b,6,10);assert.equal(b.result(10).count,0);
});
test('blink rolling window discards old blinks and reset clears every reading',()=>{
 const b=new BlinkTracker();feedBlink(b,0,40,t=>t>=2&&t<2.2);assert.equal(b.result(40).count,0);
 assert.ok(Math.abs(b.result(40).observedSeconds-30)<.001);b.reset();assert.equal(b.result(40).rate,null);
});
test('pitch recovers a periodic tone but rejects silence and malformed buffers',()=>{
 const sr=48000,buf=Float32Array.from({length:2048},(_,i)=>.15*Math.sin(2*Math.PI*180*i/sr));
 assert.ok(Math.abs(detectPitch(buf,sr)-180)<2);assert.equal(detectPitch(new Float32Array(2048),sr),null);
 buf[1]=NaN;assert.equal(detectPitch(buf,sr),null);
});
test('report escaping and CSV neutralise executable text without losing quoting or newlines',()=>{
 assert.equal(escapeHTML('<img onerror="x"> & \'a\''),'&lt;img onerror=&quot;x&quot;&gt; &amp; &#39;a&#39;');
 assert.equal(csvCell('=1+2'),'"\'=1+2"');assert.equal(csvCell('  +SUM(A1)'),'"\'  +SUM(A1)"');
 assert.equal(csvCell('say "yes"\nnext'),'"say ""yes""\nnext"');assert.equal(csvCell(null),'""');
});

test('pulse refuses peaks at its search boundary instead of clipping the estimate',()=>{
 const p=new PulseTracker();assert.equal(feedPulse(p,t=>sine(48,t)).bpm,null);
});
test('blink clears a previous timeline when seeking after an invalid frame',()=>{
 const b=new BlinkTracker();feedBlink(b,0,10,t=>t>=2&&t<2.2);b.add({t:10.1,valid:false});
 b.add({t:1,closure:.1});const r=b.result(1);assert.equal(r.count,0);assert.equal(r.observedSeconds,0);
});


test('blink requires an observed open eye before counting an initial or regained closure',()=>{
 const b=new BlinkTracker();
 b.add({t:0,closure:.8});b.add({t:.1,closure:.8});
 assert.equal(b.add({t:.2,closure:.1}).totalCount,0);
 b.add({t:.3,closure:.8});assert.equal(b.add({t:.4,closure:.1}).totalCount,1);
 b.add({t:.5,valid:false});
 b.add({t:1,closure:.8});assert.equal(b.add({t:1.1,closure:.1}).totalCount,1);
 // A temporal gap has the same reset effect even without an explicit invalid frame.
 b.add({t:2,closure:.8});assert.equal(b.add({t:2.1,closure:.1}).totalCount,1);
 b.add({t:2.2,closure:.8});assert.equal(b.add({t:2.3,closure:.1}).totalCount,2);
});
test('blink totalCount records a new completion even when the rolling count matches an earlier value',()=>{
 const b=new BlinkTracker();
 const first=feedBlink(b,0,10,t=>t>=2&&t<2.2);assert.equal(first.count,1);assert.equal(first.totalCount,1);
 const after=feedBlink(b,10+1/30,40,t=>t>=35&&t<35.2);
 assert.equal(after.count,1);assert.equal(after.totalCount,2);
 b.add({t:40.1,valid:false});assert.equal(b.result(40.1).totalCount,2);
 b.reset();assert.equal(b.result().totalCount,0);
});
