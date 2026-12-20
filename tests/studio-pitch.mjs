import test from 'node:test';
import assert from 'node:assert/strict';
import {analysePitch, pitchFrame} from '../js/studio-pitch.js';

function tone(hz, rate = 16000, length = Math.round(rate / 20)) {
  return Float32Array.from({length}, (_, i) => 0.2 * Math.sin(2 * Math.PI * hz * i / rate));
}

function close(value, hz) {
  assert.ok(Number.isFinite(value) && Math.abs(value - hz) <= 1, `expected ${hz} Hz, got ${value}`);
}

test('estimates fundamentals at decoded and native microphone rates', () => {
  for (const rate of [8000, 16000, 44100, 48000]) {
    for (const hz of [60, 75, 119, 208.5, 330, 440, 500]) {
      close(pitchFrame(tone(hz, rate), rate), hz);
    }
  }
  const live = new Float32Array(4096);
  live.set(tone(197, 48000), live.length - 2400);
  close(pitchFrame(live, 48000), 197);
});

test('tolerates DC offsets and a strong second harmonic', () => {
  const frame = tone(133), harmonic = tone(266);
  for (let i = 0; i < frame.length; i++) frame[i] = 0.05 + 0.5 * frame[i] + 2 * harmonic[i];
  close(pitchFrame(frame, 16000), 133);
});

test('leaves silence, random noise, invalid samples and out-of-range sounds unvoiced', () => {
  const invalid = tone(100);
  invalid[67] = NaN;
  let seed = 543;
  const noise = () => (seed = seed * 16807 % 2147483647) / 2147483647 - 0.5;
  for (const frame of [new Float32Array(800), new Float32Array(800).fill(0.1),
    new Float32Array(), tone(120, 16000, 30), tone(50), tone(830), invalid,
    tone(170).map(x => x * 0.0001), Float32Array.from({length:800}, noise)]) {
    assert.equal(pitchFrame(frame, 16000), null);
  }
  assert.equal(pitchFrame(tone(110), 0), null);
});

test('retains timing and levels through quiet gaps, using only voiced samples for median', async () => {
  const samples = new Float32Array(16000 + 1);
  samples.set(tone(120), 800);
  samples.set(tone(240), 1600);
  samples[16000] = 1.2;
  const progress = [];
  const {points, median} = await analysePitch(samples, {onProgress: f => progress.push(f)});
  assert.equal(points.length, 21);
  assert.deepEqual(points[0], {time:0, hz:null, level:0});
  assert.equal(points[1].time, 0.05);
  close(points[1].hz, 120);
  close(points[2].hz, 240);
  close(median, 180);
  assert.deepEqual(points.at(-1), {time:1, hz:null, level:1});
  assert.equal(progress.at(-1), 1);
  assert.equal((await analysePitch(new Float32Array(800))).median, null);
  assert.deepEqual(await analysePitch(new Float32Array()), {points:[], median:null});
});

test('cancellation works before analysis and while processing a full-length clip', async () => {
  const controller = new AbortController();
  const {signal} = controller;
  const samples = tone(155, 16000, 180 * 16000);
  let stoppedAt;
  await assert.rejects(analysePitch(samples, {signal, onProgress(value) {
    stoppedAt = value;
    controller.abort();
  }}), {name:'AbortError'});
  assert.ok(stoppedAt > 0 && stoppedAt < 1);
  await assert.rejects(analysePitch(samples, {signal}), {name:'AbortError'});
});
