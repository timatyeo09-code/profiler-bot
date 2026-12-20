import test from 'node:test';
import assert from 'node:assert/strict';
import {createMovementTracker, MOVEMENT_VERSION, MOVEMENT_HEURISTICS as H} from '../js/observation-core.js';

const sample = (time, values = {}) => ({time, valid:true, mouth:0.16, eyes:0.27, ...values});
function feed(tracker, start, end, values = {}, step = 0.125) {
  const states = [];
  for (let i = 0; start + i * step <= end + 1e-8; i++) states.push(tracker.add(sample(start + i * step, values)));
  return states;
}
function ready(values = {}) {
  const tracker = createMovementTracker();
  feed(tracker, 0, 4, values);
  assert.equal(tracker.snapshot().phase, 'tracking');
  return tracker;
}
const events = states => states.map(s => s.event).filter(Boolean);

test('comparison requires elapsed time and distinct samples; repeated frames do not count', () => {
  const tracker = createMovementTracker();
  assert.equal(tracker.snapshot().phase,'idle');
  assert.equal(tracker.snapshot().coverage.ratio,null);
  for (let i = 0; i < 100; i++) tracker.add(sample(0));
  assert.equal(tracker.snapshot().coverage.totalSamples,1);
  feed(tracker,0.125,3.875);
  assert.equal(tracker.snapshot().baseline,null);
  const result = tracker.add(sample(4));
  assert.equal(result.phase,'tracking');
  assert.deepEqual(result.baseline,{start:0,end:4,samples:33,mouth:0.16,eyes:0.27,headTurn:null});
  assert.equal(result.event,null);
  assert.deepEqual(result.coverage,{totalSamples:33,validSamples:33,ratio:1,trackedSeconds:4});
  const slow = createMovementTracker();
  feed(slow,0,4,{},0.5);
  assert.equal(slow.snapshot().baseline,null,'elapsed time alone is insufficient');
});

test('closed gaps remain valid; corrupt readings suspend without becoming zero', () => {
  const tracker = ready();
  assert.equal(tracker.add(sample(4.125,{mouth:0,eyes:0})).quality.valid,true);
  for (const values of [{mouth:NaN},{eyes:undefined},{mouth:-1},{eyes:Infinity},{mouth:3},{eyes:2}]) {
    const state = tracker.add(sample(4.25,values));
    assert.equal(state.phase,'paused');
    assert.equal(state.baseline,null);
    assert.equal(state.metrics,null);
    assert.equal(state.quality.valid,false);
  }
  for (const time of [NaN,Infinity,-1,undefined]) {
    const state = tracker.add(sample(time));
    assert.equal(state.phase,'paused');
    assert.equal(state.quality.reason,'invalid-time');
    assert.equal(state.event,null);
  }
});

test('brief changes do not emit; persistent mouth reductions stay neutral and require review', () => {
  const tracker = ready();
  assert.deepEqual(events(feed(tracker,4.125,4.375,{mouth:0.04})),[]);
  tracker.add(sample(4.5));
  const states = feed(tracker,4.625,5.25,{mouth:0.04});
  const [event] = events(states);
  assert.equal(events(states).length,1);
  assert.equal(event.kind,'mouth-change');
  assert.equal(event.label,'Mouth opening changed');
  assert.equal(event.time,4.625);
  assert.equal(event.end,5.125);
  assert.equal(event.reviewRequired,true);
  assert.equal(event.version,MOVEMENT_VERSION);
  assert.match(event.measurement,/Mouth gap \/ width/);
  assert.doesNotMatch(JSON.stringify(event),/compression|emotion|deception|confidence score/i);
  assert.equal(tracker.snapshot().event,null,'snapshot does not replay events');
});

test('cooldown and rearm prevent repeated candidates during one long change', () => {
  const tracker = ready();
  assert.equal(events(feed(tracker,4.125,10,{mouth:0.04})).length,1);
  feed(tracker,10.125,10.75);
  const second = events(feed(tracker,10.875,11.5,{mouth:0.04}));
  assert.equal(second.length,1);
  assert.equal(second[0].time,10.875);
  const limited = ready();
  assert.equal(events(feed(limited,4.125,4.75,{mouth:0.04})).length,1);
  feed(limited,4.875,5.5);
  assert.deepEqual(events(feed(limited,5.625,6.5,{mouth:0.04})),[]);
});

test('change in direction restarts persistence', () => {
  const tracker = ready();
  assert.deepEqual(events(feed(tracker,4.125,4.375,{mouth:0.04})),[]);
  assert.deepEqual(events(feed(tracker,4.5,4.875,{mouth:0.4})),[]);
  assert.equal(tracker.add(sample(5,{mouth:0.4})).event?.time,4.5);
});

test('eye candidates require reduction; optional head proxy requires its own baseline', () => {
  const tracker = ready({headTurn:0});
  assert.deepEqual(events(feed(tracker,4.125,5,{eyes:0.5,headTurn:0})),[]);
  const eye = events(feed(tracker,5.125,5.75,{eyes:0.1,headTurn:0}));
  assert.equal(eye[0]?.label,'Eye opening reduced');
  const head = events(feed(tracker,5.875,6.5,{headTurn:0.2}));
  assert.equal(head[0]?.label,'Head orientation changed');
  assert.match(head[0].reason,/not a calibrated head angle/);
  const noHead = ready();
  assert.deepEqual(events(feed(noHead,4.125,5,{headTurn:0.9})),[]);
  const missing = tracker.add(sample(6.625));
  assert.equal(missing.metrics.headTurn,null);
  assert.equal(missing.quality.valid,true);
});

test('loss, multiple faces, backwards seeks and gaps discard old comparisons and pending change', () => {
  for (const reason of ['no-face','multiple-faces','unclear-face','seek','source-change','tracking-error']) {
    const tracker = ready();
    feed(tracker,4.125,4.375,{mouth:0.04});
    const paused = tracker.add({time:4.5,valid:false,reason});
    assert.equal(paused.phase,'paused');
    assert.equal(paused.baseline,null);
    assert.equal(paused.quality.reason,reason);
    assert.equal(paused.coverage.validSamples,36);
    assert.equal(paused.coverage.totalSamples,37);
    const resumed = tracker.add(sample(4.625,{mouth:0.04}));
    assert.equal(resumed.phase,'calibrating');
    assert.equal(resumed.event,null);
    assert.equal(resumed.coverage.trackedSeconds,4.375);
  }
  for (const next of [1,6]) {
    const tracker = ready();
    const state = tracker.add(sample(next,{mouth:0.04}));
    assert.equal(state.phase,'calibrating');
    assert.equal(state.baseline,null);
    assert.equal(state.coverage.trackedSeconds,4);
    assert.equal(state.event,null);
    feed(tracker,next + 0.125,next + 4,{mouth:0.04});
    assert.equal(tracker.snapshot().baseline.mouth,0.04);
  }
});

test('variable comparison windows raise thresholds', () => {
  const tracker = createMovementTracker();
  for (let i = 0; i <= 32; i++) tracker.add(sample(i / 8,{mouth:0.15 + (i % 11) * 0.02}));
  assert.deepEqual(events(feed(tracker,4.125,5,{mouth:0.42})),[]);
  assert.ok(Object.isFrozen(H));
});

test('high sample rates remain bounded and returned state is detached', () => {
  const tracker = createMovementTracker();
  feed(tracker,0,3.99,{},0.01);
  assert.equal(tracker.snapshot().baseline,null);
  tracker.add(sample(4));
  const state = tracker.snapshot();
  assert.equal(state.phase,'tracking');
  assert.ok(state.baseline.samples <= H.baselineMaxSamples);
  state.baseline.mouth = 99;
  state.metrics.eyes = 99;
  state.quality.valid = false;
  state.coverage.validSamples = -1;
  assert.equal(tracker.snapshot().baseline.mouth,0.16);
  assert.equal(tracker.snapshot().metrics.eyes,0.27);
  assert.equal(tracker.snapshot().quality.valid,true);
  assert.ok(tracker.snapshot().coverage.validSamples > 0);
  feed(tracker,4.125,120);
  assert.ok(JSON.stringify(tracker.snapshot()).length < 1000);
  const before = events(feed(tracker,120.125,120.75,{mouth:0.04}))[0].id;
  tracker.reset();
  assert.equal(tracker.snapshot().coverage.totalSamples,0);
  feed(tracker,0,4);
  const after = events(feed(tracker,4.125,4.75,{mouth:0.04}))[0].id;
  assert.notEqual(before,after);
});

test('reference progress resets separately from accumulated sample coverage', () => {
  const tracker = ready();
  const paused = tracker.add({time:4.125,valid:false,reason:'no-face'});
  assert.equal(paused.quality.referenceSeconds,0);
  assert.equal(paused.quality.referenceSamples,0);
  feed(tracker,4.25,5.25);
  const state = tracker.snapshot();
  assert.equal(state.quality.referenceSeconds,1);
  assert.equal(state.quality.referenceSamples,9);
  assert.equal(state.coverage.trackedSeconds,5);
});

test('negative head offsets are valid, stable offsets stay quiet and nonfinite offsets are omitted', () => {
  const tracker = ready({headTurn:-0.2});
  assert.equal(tracker.snapshot().baseline.headTurn,-0.2);
  assert.deepEqual(events(feed(tracker,4.125,5,{headTurn:-0.2})),[]);
  for (const headTurn of [NaN,Infinity,-Infinity,-2,2]) {
    assert.equal(tracker.add(sample(5.125,{headTurn})).metrics.headTurn,null);
  }
  const head = events(feed(tracker,5.25,6,{headTurn:-0.4}));
  assert.equal(head.length,1);
  assert.equal(head[0].kind,'head-change');
});
