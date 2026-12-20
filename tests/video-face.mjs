import test from 'node:test';
import assert from 'node:assert/strict';
import {faceRatios, containRect, startFaceTracking, graphicsAvailable} from '../js/video-face.js';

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
  const canvas = {getContext:type => type === '2d' ? {clearRect(){ clears++; }} : {getExtension:() => null}};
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

test('Optional head offset is image-scaled, signed and omitted when unavailable', () => {
  for (const [width,height] of [[640,360],[360,640]]) {
    const face = landmarks(width,height);
    face[1] = {x:120/width,y:100/height};
    const ratios = faceRatios([face],width,height);
    assert.ok(Math.abs(ratios.headTurn - 0.25) < 1e-9);
    assert.ok(Math.abs(faceRatios([face],width*2,height*2).headTurn - 0.25) < 1e-9);
    face[1] = {x:80/width,y:100/height};
    assert.ok(Math.abs(faceRatios([face],width,height).headTurn + 0.25) < 1e-9);
    face[1].x = NaN;
    assert.equal(faceRatios([face],width,height).headTurn,undefined);
  }
});

function trackingFixture(t) {
  const names = ['document','window','ResizeObserver','requestAnimationFrame','cancelAnimationFrame','__testFaceModel'];
  const previous = Object.fromEntries(names.map(n => [n,globalThis[n]]));
  t.after(() => {
    for (const [name,value] of Object.entries(previous)) {
      if (value === undefined) delete globalThis[name]; else globalThis[name] = value;
    }
  });
  const queue = new Map();
  let id = 0, faces = [], closes = 0, error = false;
  const context = Object.fromEntries(['clearRect','drawImage','beginPath','moveTo','lineTo','stroke','arc','fill'].map(k => [k,() => {}]));
  const makeCanvas = () => ({width:320,height:180,clientWidth:320,clientHeight:180,
    getContext:type => type === '2d' ? context : {getExtension:() => null}});
  globalThis.document = {createElement:makeCanvas};
  globalThis.window = {devicePixelRatio:1,ResizeObserver:class {observe() {} disconnect() {}}};
  globalThis.ResizeObserver = globalThis.window.ResizeObserver;
  globalThis.requestAnimationFrame = fn => {queue.set(++id,fn); return id;};
  globalThis.cancelAnimationFrame = i => queue.delete(i);
  globalThis.__testFaceModel = {detect() {if (error) throw Error('frame'); return {faceLandmarks:faces};}, close() {closes++;}};
  const module = 'export const FilesetResolver={forVisionTasks:async()=>({wasmLoaderPath:"https://example.test/vision_wasm_internal.js",wasmBinaryPath:"https://example.test/vision_wasm_internal.wasm"})};export const FaceLandmarker={createFromOptions:async()=>globalThis.__testFaceModel};';
  t.mock.method(URL,'createObjectURL',blob => blob.type === 'text/javascript' ? 'data:text/javascript,' + encodeURIComponent(module) : 'blob:test');
  t.mock.method(URL,'revokeObjectURL',() => {});
  t.mock.method(globalThis,'fetch',async () => ({ok:true,arrayBuffer:async () => new ArrayBuffer(8)}));
  const video = Object.assign(new EventTarget(),{currentTime:0,videoWidth:320,videoHeight:180,readyState:2,paused:false,ended:false,seeking:false});
  const face = Array.from({length:478},() => ({x:0.5,y:0.5}));
  landmarks(320,180).forEach((p,i) => {face[i] = p;});
  return {
    video, canvas:makeCanvas(), face, closes:() => closes,
    fail() {error = true;},
    tick(time,nextFaces) {
      video.currentTime = time; faces = nextFaces;
      const entry = queue.entries().next().value;
      assert.ok(entry,'a frame was scheduled');
      queue.delete(entry[0]); entry[1](time * 1000 + 1000);
    }
  };
}

test('Invalid sample delivery is opt-in, valid callbacks keep the legacy ratios and raw points stay local', async t => {
  const f = trackingFixture(t);
  const samples = [];
  let tracking = await startFaceTracking(f.video,f.canvas,{onSample:s => samples.push(s)});
  f.tick(0,[]);
  f.tick(0.125,[f.face,f.face]);
  assert.equal(samples.length,0);
  f.tick(0.25,[f.face]);
  assert.equal(samples.length,1);
  assert.equal(samples[0].valid,true);
  assert.ok(Math.abs(samples[0].mouth - 0.2) < 1e-9);
  assert.ok(Math.abs(samples[0].eyes - 0.2) < 1e-9);
  assert.equal(samples[0].faceLandmarks,undefined);
  tracking.stop();
  samples.length = 0;
  tracking = await startFaceTracking(f.video,f.canvas,{includeInvalid:true,onSample:s => samples.push(s)});
  f.tick(0.375,[]);
  f.tick(0.5,[f.face,f.face]);
  f.tick(0.625,[[]]);
  assert.deepEqual(samples.map(s => [s.valid,s.reason]),[[false,'no-face'],[false,'multiple-faces'],[false,'unclear-face']]);
  assert.ok(samples.every(s => !('mouth' in s) && !('eyes' in s)));
  f.video.dispatchEvent(new Event('seeking'));
  assert.equal(samples.at(-1).reason,'seek');
  f.video.dispatchEvent(new Event('emptied'));
  assert.equal(samples.at(-1).reason,'source-change');
  f.fail();
  f.tick(0.75,[f.face]);
  assert.equal(samples.at(-1).reason,'tracking-error');
  assert.equal(f.closes(),2);
});

test('Graphics preflight tries standard contexts on a fresh canvas and releases the probe', () => {
  const calls = [];
  let releases = 0;
  const doc = {createElement(tag) {
    assert.equal(tag,'canvas');
    return {getContext(kind) {
      calls.push(kind);
      return kind === 'webgl' ? {getExtension(name) {
        assert.equal(name,'WEBGL_lose_context');
        return {loseContext() {releases++;}};
      }} : null;
    }};
  }};
  assert.equal(graphicsAvailable(doc),true);
  assert.deepEqual(calls,['webgl2','webgl']);
  assert.equal(releases,1);
  assert.equal(graphicsAvailable({createElement:() => ({getContext() {throw Error('disabled');}})}),false);
  assert.equal(graphicsAvailable({createElement() {throw Error('unavailable');}}),false);
  assert.equal(graphicsAvailable(null),false);
});

test('Unavailable graphics gives a controlled manual fallback before any asset download', async t => {
  const previous = globalThis.document;
  t.after(() => {if (previous === undefined) delete globalThis.document; else globalThis.document = previous;});
  let clears = 0;
  const canvas = {width:320,height:180,getContext:type => type === '2d' ? {clearRect() {clears++;}} : null};
  globalThis.document = {createElement:() => ({getContext:() => null})};
  const get = t.mock.method(globalThis,'fetch',async () => {throw Error('must not download');});
  const messages = [], samples = [];
  const message = 'Facial measurement needs browser graphics support. Use a browser with WebGL enabled, or continue with manual observations.';
  await assert.rejects(startFaceTracking({},canvas,{onStatus:s => messages.push(s),onSample:s => samples.push(s)}),
    error => error.code === 'GRAPHICS_UNAVAILABLE' && error.message === message);
  assert.equal(get.mock.callCount(),0);
  assert.equal(clears,1);
  assert.deepEqual(messages,[message]);
  assert.deepEqual(samples,[]);
});

test('live lens clears on ambiguous frames, errors and stop without serialising landmarks', async t => {
  const f = trackingFixture(t);
  const samples = [];
  let view;
  await startFaceTracking(f.video, f.canvas, {
    onSample: s => samples.push(s),
    onLandmarks: points => { view = points; }
  });
  f.tick(0,[f.face]);
  assert.equal(view,f.face);
  assert.deepEqual(Object.keys(samples[0]).sort(), ['eyes','headTurn','mouth','time','valid']);
  f.tick(.125,[f.face,f.face]);
  assert.equal(view,null);
  f.tick(.25,[f.face]);
  assert.equal(view,f.face);
  f.tick(.375,[]);
  assert.equal(view,null);
  f.tick(.5,[f.face]);
  f.fail();
  f.tick(.625,[f.face]);
  assert.equal(view,null);
  assert.equal(f.closes(),1);
});

test('paused lens repaints after a seek, even at the same timestamp, and clears on abort', async t => {
  const f = trackingFixture(t), controller = new AbortController();
  let view;
  f.video.paused = true;
  await startFaceTracking(f.video, f.canvas, {
    onLandmarks: points => { view = points; }, signal: controller.signal
  });
  f.tick(1,[f.face]);
  assert.equal(view,f.face);
  f.video.seeking = true;
  f.video.dispatchEvent(new Event('seeking'));
  assert.equal(view,null);
  f.tick(1,[f.face]);
  assert.equal(view,null);
  f.video.seeking = false;
  f.video.dispatchEvent(new Event('seeked'));
  f.tick(1,[f.face]);
  assert.equal(view,f.face);
  f.video.readyState = 1;
  f.video.dispatchEvent(new Event('pause'));
  f.tick(1,[f.face]);
  assert.equal(view,null);
  f.video.readyState = 2;
  f.video.dispatchEvent(new Event('loadeddata'));
  f.tick(1,[f.face]);
  assert.equal(view,f.face);
  controller.abort();
  assert.equal(view,null);
  assert.equal(f.closes(),1);
});

test('optional lens rendering errors do not stop movement measurements', async t => {
  const f = trackingFixture(t), samples = [];
  const tracker = await startFaceTracking(f.video, f.canvas, {
    onLandmarks() { throw Error('no lens'); }, onSample: sample => samples.push(sample)
  });
  f.tick(0,[f.face]);
  f.tick(.125,[f.face]);
  assert.equal(samples.length,2);
  assert.equal(f.closes(),0);
  tracker.stop();
  assert.equal(f.closes(),1);
});

test('switching lenses while paused repaints without adding observations',async t=>{
  const f=trackingFixture(t);
  f.video.paused=true;
  const samples=[], frames=[];
  const tracker=await startFaceTracking(f.video,f.canvas,{
    onLandmarks:p=>frames.push(Boolean(p)),onSample:s=>samples.push(s),includeInvalid:true
  });
  f.tick(1,[f.face]);
  f.video.dispatchEvent(new Event('bil-lenschange'));
  f.tick(1,[f.face]);
  assert.deepEqual(frames,[true,true]);
  assert.equal(samples.length,1);
  f.video.dispatchEvent(new Event('bil-lenschange'));
  f.tick(1,[f.face,f.face]);
  assert.equal(frames.at(-1),false);
  assert.equal(samples.length,1);
  tracker.stop();
});
