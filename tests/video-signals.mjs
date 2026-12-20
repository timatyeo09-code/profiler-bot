import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseAudio, clusters, sampleTimes } from '../js/video-signals.js';

const file = { arrayBuffer: async () => new ArrayBuffer(1) };
const track = (...sections) => {
  const data = Float32Array.from(sections.flatMap(([ms, level]) => Array(ms).fill(level)));
  return {
    sampleRate: 1000, duration: data.length / 1000, length: data.length, numberOfChannels: 2,
    getChannelData: i => i ? data.map(n => -n) : data
  };
};
function decoder(t, decodeAudioData) {
  const original = globalThis.OfflineAudioContext;
  globalThis.OfflineAudioContext = class {
    decodeAudioData = decodeAudioData;
  };
  t.after(() => {
    if (original) globalThis.OfflineAudioContext = original;
    else delete globalThis.OfflineAudioContext;
  });
}

test('keeps internal gaps, handles opposite stereo channels and ignores short clicks', async t => {
  decoder(t, () => track([500, 0], [200, 0.4], [600, 0.005], [20, 1], [580, 0],
    [300, 0.3], [380, 0], [200, 0.4], [400, 0], [100, 0.4], [555, 0]));
  const { wave, pauses, duration } = await analyseAudio(file);
  assert.deepEqual(pauses, [{ start: 0.7, end: 1.9 }, { start: 2.78, end: 3.18 }]);
  assert.equal(duration, 3.835);
  assert.ok(wave.length <= 240 && wave.every(v => v >= 0 && v <= 1));
  assert.equal(Math.max(...wave), 1);
});

test('limits gap list to the twelve longest in playback order', async t => {
  decoder(t, () => track([100, 0.5], ...Array.from({ length: 14 },
    (_, i) => [[400 + 20 * i, 0], [100, 0.5]]).flat()));
  const { wave, pauses } = await analyseAudio(file);
  assert.equal(wave.length, 240);
  assert.equal(pauses.length, 12);
  assert.ok(pauses.every((p, i) => p.end - p.start > 0.43 && (!i || p.start > pauses[i - 1].end)));
});

test('continuous audio gives no gaps', async t => {
  decoder(t, () => track([4000, 0.04]));
  assert.deepEqual((await analyseAudio(file)).pauses, []);
});

test('16 kHz samples are opt-in, use the shared decode and survive stereo cancellation', async t => {
  const data = Float32Array.from({length:16000}, (_, i) => Math.sin(2 * Math.PI * 180 * i / 16000));
  let calls = 0, right = data.map(n => -n);
  decoder(t, () => {
    calls++;
    return {sampleRate:16000, duration:1, length:data.length, numberOfChannels:2,
      getChannelData:i => i ? right : data};
  });
  const audio = await analyseAudio(file, {includeSamples:true});
  assert.equal(calls, 1);
  assert.notEqual(audio.samples, data);
  assert.deepEqual(audio.samples, data);
  assert.ok(audio.wave.length && audio.duration === 1);
  right = new Float32Array(data.length);
  const mix = await analyseAudio(file, {includeSamples:true});
  assert.deepEqual(mix.samples, data.map(n => n / 2));
  assert.ok(!('samples' in await analyseAudio(file)));
});

test('silent, missing and unreadable tracks produce usable errors', async t => {
  let audio = track([500, 0]);
  decoder(t, () => audio);
  await assert.rejects(analyseAudio(file), /silent/);
  audio = null;
  await assert.rejects(analyseAudio(file), /No audio samples/);
  await assert.rejects(analyseAudio({ arrayBuffer() { throw Error('codec'); } }), /No readable audio/);
  delete globalThis.OfflineAudioContext;
  await assert.rejects(analyseAudio(file), /unavailable/);
});

test('superseded clips cannot deliver stale results', async t => {
  const controller = new AbortController();
  decoder(t, () => { controller.abort(); return track([1000, 1]); });
  await assert.rejects(analyseAudio(file, controller), { name: 'AbortError' });
  await assert.rejects(analyseAudio(file, controller), { name: 'AbortError' });
});

test('clusters use distinct kinds, inclusive bounds and preserve input order', () => {
  const a = { time: 0, kind: 'pause' }, b = { time: 3, kind: 'pause' };
  const c = { time: 7, kind: 'note' }, d = { time: 8, kind: 'pause' };
  const e = { time: 8, kind: 'note' };
  const events = [d, b, c, a, e, { time: NaN, kind: 'note' }, null];
  assert.deepEqual(clusters(events), [[b, c], [d, e]]);
  assert.deepEqual(clusters(events, 0), [[d, e]]);
  assert.deepEqual(clusters([a, b]), []);
  assert.deepEqual(clusters(events, -1), []);
  assert.equal(events[0], d);
});

test('frame selection keeps the opening and tags, distributes the rest, avoids the end seek', () => {
  const times = sampleTimes(20, [9, 9.01, 3, 20, 21, -1, NaN, null]);
  assert.equal(times.length, 10);
  assert.equal(times[0], 0);
  assert.ok(times.includes(9) && times.includes(3) && !times.includes(9.01));
  assert.equal(times.at(-1), 19.95);
  assert.ok(times.every((n, i) => !i || n > times[i - 1]));
  assert.deepEqual(sampleTimes(12, [7, 6, 2, 3, 8], 4), [0, 2, 6, 8]);
  assert.deepEqual(sampleTimes(12, [4], 2), [0, 4]);
  assert.deepEqual(sampleTimes(12, [], 1), [0]);
  assert.equal(sampleTimes(0.3, [], 100).length, 12);
  for (const n of [0, -1, NaN, Infinity]) assert.deepEqual(sampleTimes(n), []);
  assert.deepEqual(sampleTimes(20, [], 0), []);
});
