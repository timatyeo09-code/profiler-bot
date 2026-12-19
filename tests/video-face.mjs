import test from 'node:test';
import assert from 'node:assert/strict';
import {faceRatios, containRect, startFaceTracking} from '../js/video-face.js';

function landmarks(width, height) {
  const face = [];
  const put = (index, x, y) => { face[index] = {x:x/width, y:y/height}; };
  put(61, 80, 120); put(291, 120, 120);
  put(13, 100, 116); put(14, 100, 124);
  put(33, 60, 60); put(133, 80, 60);
  put(159, 70, 59); put(145, 70, 61);
  put(362, 120, 60); put(263, 140, 60);
  put(386, 130, 57); put(374, 130, 63);
  return face;
}

test('Use image distances regardless of aspect ratio or magnification', () => {
  for (const [width, height] of [[640,360],[360,640],[512,512]]) {
    const face = landmarks(width, height);
    const {mouth, eyes} = faceRatios([face], width, height);
    assert.ok(Math.abs(mouth - 0.2) < 1e-9);
    assert.ok(Math.abs(eyes - 0.2) < 1e-9);
    assert.deepEqual(faceRatios([face],width * 2,height * 2), {mouth,eyes});
  }
});

test('No data for multiple, missing, clipped or undersized features', () => {
  const face = landmarks(320, 180);
  for (const faces of [undefined, [], [face, face], [[]], [null]]) {
    assert.equal(faceRatios(faces,320,180), null);
  }
  assert.equal(faceRatios([face], 0, 180), null);
  assert.equal(faceRatios([face], 32, 18), null);
  face[145].x = -0.01;
  assert.equal(faceRatios([face],320,180), null);
  face[145].x = NaN;
  assert.equal(faceRatios([face],320,180), null);
});

test('Closed gaps are measurable and distinct from missing features', () => {
  const face = landmarks(320, 180);
  face[13] = face[14]; face[159] = face[145]; face[386] = face[374];
  assert.deepEqual(faceRatios([face],320,180), {mouth:0,eyes:0});
  face[61] = face[291];
  assert.equal(faceRatios([face],320,180), null);
});

test('Align overlays with the visible image inside letterboxed and pillarboxed players', () => {
  assert.deepEqual(containRect(1920,1080,640,480),{x:0,y:60,w:640,h:360});
  assert.deepEqual(containRect(1080,1920,640,480),{x:185,y:0,w:270,h:480});
  assert.deepEqual(containRect(1920,1080,640,360),{x:0,y:0,w:640,h:360});
});

test('Cancelled starts never load the detector or touch the player', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(startFaceTracking(null, null, {signal:ctrl.signal}), {name:'AbortError'});
});

test('Unavailable model leaves the page usable and never sends member data', async t => {
  const previous = {document:globalThis.document, cancelAnimationFrame:globalThis.cancelAnimationFrame};
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name];
      else globalThis[name] = value;
    }
  });
  let clears = 0;
  const canvas = {getContext:() => ({clearRect(){ clears++; }})};
  globalThis.document = {createElement:() => canvas};
  globalThis.cancelAnimationFrame = () => {};
  const get = t.mock.method(globalThis, 'fetch', async () => ({ok:false}));
  const messages = [];
  await assert.rejects(startFaceTracking({}, canvas, {onStatus:s => messages.push(s)}), /manual marks/);
  assert.equal(get.mock.callCount(),1);
  const [url, options] = get.mock.calls[0].arguments;
  assert.equal(new URL(url).origin, 'https://cdn.jsdelivr.net');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.referrerPolicy, 'no-referrer');
  assert.match(options.integrity, /^sha256-/);
  assert.equal(options.body, undefined);
  assert.equal(clears,1);
  assert.match(messages.at(-1),/unavailable/);
});
