import test from 'node:test';
import assert from 'node:assert/strict';
import {createMirror} from '../js/face-mirror.js';

const empty = {raise:0, knit:0, blink:0, press:0, jaw:0, smile:0};
function stream() {
  const track = Object.assign(new EventTarget(), {stops:0, stop(){this.stops++;}});
  return {track, getVideoTracks:()=>[track], getTracks:()=>[track]};
}
function face(overrides = {}) {
  const p = [];
  for (const [i,x,y] of [[33,60,60],[133,80,60],[159,70,58],[145,70,62],
    [362,120,60],[263,140,60],[386,130,58],[374,130,62],[1,100,94],
    [61,80,120],[291,120,120],[13,100,116],[14,100,124]]) p[i]={x:x/320,y:y/180};
  const scores = {browInnerUp:0, jawOpen:0};
  for (const key of ['browOuterUp','browDown','eyeBlink','mouthPress','mouthSmile']) {
    for (const side of ['Left','Right']) scores[key+side]=0;
  }
  const categories = Object.entries({...scores,...overrides}).map(([categoryName,score])=>({categoryName,score}));
  return {faceLandmarks:[p], faceBlendshapes:[{categories}]};
}
const shut = face({eyeBlinkLeft:.95, eyeBlinkRight:.86});

// Run the real model loader with a simulated browser, detector and asset fetches.
// No network or hardware permissions are needed.
function harness(t) {
  const f = {stream:stream(), loads:[], cameras:[], ended:0, closed:0, poses:[], reports:[],
    video:Object.assign(new EventTarget(), {readyState:4, videoWidth:320, videoHeight:180,
      srcObject:null, currentTime:0, play:async()=>{}}), win:new EventTarget(),
    doc:Object.assign(new EventTarget(), {hidden:false, createElement:()=>({getContext:()=>({})})})};
  const globals = {window:f.win, document:f.doc, __bilFaceTest:f, navigator:{mediaDevices:{
    getUserMedia:async opts=>{ f.cameras.push(opts); return f.stream; }
  }}};
  let next=0, time=0;
  f.timers = new Map();
  f.rafs = new Map();
  Object.assign(globals,{
    setTimeout:(fn,ms)=>{f.timers.set(++next,{fn,ms});return next;},
    clearTimeout:n=>f.timers.delete(n),
    requestAnimationFrame:fn=>{f.rafs.set(++next,fn);return next;},
    cancelAnimationFrame:n=>f.rafs.delete(n)
  });
  for(const [key,value] of Object.entries(globals)){
    const old=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true, value});
    t.after(()=>{if(old) Object.defineProperty(globalThis,key,old);else delete globalThis[key];});
  }
  f.detector = {close:()=>f.closed++, detect:v=>{
    assert.equal(v,f.video);
    if(f.fail) throw Error('detector');
    return f.result;
  }};
  const bundle = [
    "export const FilesetResolver={forVisionTasks:async url=>({wasmLoaderPath:url+'/vision_wasm_internal.js',wasmBinaryPath:url+'/vision_wasm_internal.wasm'})};",
    "export const FaceLandmarker={createFromOptions:async (_,options)=>{const f=globalThis.__bilFaceTest;f.options=options;return f.detector;}};"
  ].join('');
  t.mock.method(URL,'createObjectURL',()=> 'data:text/javascript,'+encodeURIComponent(bundle));
  t.mock.method(URL,'revokeObjectURL',()=>{});
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    f.loads.push({url,opts});
    return {ok:!f.failedAsset, arrayBuffer:async()=>new ArrayBuffer(2)};
  });
  f.mirror = createMirror({video:f.video, onPose:(pose,n)=>f.poses.push({pose,n}),
    onStatus:text=>f.reports.push(text), onEnd:()=>f.ended++});
  f.step = (result=face(),ms=100) => {
    f.result=result;
    time+=ms;
    f.video.currentTime=time/1000;
    assert.equal(f.rafs.size,1);
    const [id,fn] = f.rafs.entries().next().value;
    f.rafs.delete(id);
    fn(time);
  };
  f.rest = (sample=face())=>{for(let i=0;i<16;i++)f.step(sample);};
  f.checkOff = () => {
    assert.equal(f.stream.track.stops,1);
    assert.equal(f.video.srcObject,null);
    assert.equal(f.rafs.size+f.timers.size,0);
    assert.equal(f.ended,1);
    assert.deepEqual(f.poses.at(-1),{pose:empty,n:0});
  };
  return f;
}

test('explicit start, no audio, only four pinned assets, six bounded weights and no raw points', async t=>{
  const f=harness(t);
  assert.equal(f.cameras.length+f.loads.length,0);
  await f.mirror.start();
  await f.mirror.start();
  assert.equal(f.cameras.length,1);
  assert.equal(f.cameras[0].audio,false);
  assert.equal(f.options.numFaces,2);
  assert.equal(f.options.outputFaceBlendshapes,true);
  assert.equal(f.options.runningMode,'IMAGE');
  f.rest(face({jawOpen:.25}));
  f.step(face({jawOpen:.25}));
  assert.deepEqual(f.poses.at(-1).pose,empty);
  f.step(face({browInnerUp:.8, browOuterUpRight:.8, browOuterUpLeft:.8, browDownLeft:1,
    eyeBlinkLeft:1,eyeBlinkRight:1,mouthPressLeft:1,mouthSmileRight:1,jawOpen:1}));
  const {pose} = f.poses.at(-1);
  assert.deepEqual(Object.keys(pose),Object.keys(empty));
  assert.ok(Object.values(pose).every(v=>v>0&&v<=1));
  f.step();
  assert.equal(f.poses.at(-1).n,1);
  f.mirror.calibrate();
  assert.deepEqual(f.poses.at(-1),{pose:empty,n:0});
  assert.equal(f.loads.length,4);
  for(const {opts} of f.loads){
    assert.equal(opts.credentials,'omit');
    assert.equal(opts.referrerPolicy,'no-referrer');
    assert.match(opts.integrity,/^sha256-/);
    assert.equal(opts.body,undefined);
  }
  f.mirror.stop();
  f.mirror.stop();
  assert.equal(f.closed,1);
  f.checkOff();
});

test('count both eyelids reopening once, excluding winks, prolonged closures and tracking gaps', async t=>{
  const f=harness(t);
  await f.mirror.start();
  f.rest();
  f.step(face({eyeBlinkLeft:1}));
  f.step();
  f.step(shut);
  for(let i=0;i<7;i++) f.step(shut);
  f.step();
  assert.equal(f.poses.at(-1).n,0);
  f.step(shut);
  f.step(shut);
  f.step();
  f.step();
  assert.equal(f.poses.at(-1).n,1);
  f.step(shut);
  f.step(face(),600);
  assert.deepEqual(f.poses.at(-1),{pose:empty,n:1});
  f.mirror.stop();
});

test('ambiguous frames clear the pose and require fresh calibration',async t=>{
  const f=harness(t);
  await f.mirror.start();
  const multiple=face();
  multiple.faceLandmarks.push(multiple.faceLandmarks[0]);
  for (const bad of [multiple,face({jawOpen:NaN}),{faceLandmarks:[]}, {faceLandmarks:[[{}]]}]) {
    f.rest();
    f.step(shut);
    assert.equal(f.poses.at(-1).pose.blink,1);
    f.step(bad);
    if(bad===multiple) assert.match(f.reports.at(-1),/only you/);
    f.step(shut);
    f.step();
    assert.deepEqual(f.poses.at(-1),{pose:empty,n:0});
  }
  f.mirror.stop();
});

for(const reason of ['hide','leave','ended','timeout','model error','failed asset']) {
  test('release resources on '+reason,async t=>{
    const f=harness(t);
    f.failedAsset = reason==='failed asset';
    await f.mirror.start();
    if (reason==='hide') { f.doc.hidden=true; f.doc.dispatchEvent(new Event('visibilitychange')); }
    if (reason==='leave') f.win.dispatchEvent(new Event('pagehide'));
    if (reason==='ended') f.stream.track.dispatchEvent(new Event('ended'));
    if (reason==='timeout') [...f.timers.values()].find(timer=>timer.ms===180000).fn();
    if (reason==='model error') { f.fail=true; f.step(); }
    assert.equal(f.closed,f.failedAsset?0:1);
    f.checkOff();
  });
}

test('pending permission resolved after stop cannot affect a new run',async t=>{
  const f=harness(t), first=stream(), second=stream();
  let resolve;
  f.stream=new Promise(yes=>{resolve=yes;});
  const stale=f.mirror.start();
  f.mirror.stop();
  f.stream=second;
  await f.mirror.start();
  resolve(first);
  await stale;
  assert.equal(first.track.stops,1);
  assert.equal(second.track.stops,0);
  assert.equal(f.video.srcObject,second);
  assert.equal(f.ended,1);
  f.mirror.stop();
  assert.equal(f.ended,2);
  assert.equal(second.track.stops,1);
});

test('declined permission never loads detector assets',async t=>{
  const f=harness(t);
  f.stream=Promise.reject(new DOMException('No','NotAllowedError'));
  await f.mirror.start();
  assert.equal(f.loads.length,0);
  assert.match(f.reports.at(-1),/permission/);
  assert.equal(f.ended,1);
  assert.equal(f.rafs.size+f.timers.size,0);
});

test('Local fallback uses bilateral closure and separates brow drop from blinking',async t=>{
  const f=harness(t);
  await f.mirror.start();
  function sample(leftGap,rightGap,browHeight) {
    const packet=face({eyeBlinkLeft:leftGap===4?0:.27,eyeBlinkRight:rightGap===4?0:.27});
    const p=packet.faceLandmarks[0];
    p[386].y=p[374].y-leftGap/180;
    p[159].y=p[145].y-rightGap/180;
    p[107]={x:p[133].x,y:p[133].y-browHeight/180};
    p[336]={x:p[362].x,y:p[362].y-browHeight/180};
    return packet;
  }
  f.rest(sample(4,4,18));
  f.step(sample(2,4,18));
  assert.equal(f.poses.at(-1).pose.blink,0);
  f.step(sample(1.9,2.2,15));
  assert.ok(f.poses.at(-1).pose.blink>.72);
  assert.equal(f.poses.at(-1).pose.knit,0);
  f.step(sample(4,4,18));
  assert.equal(f.poses.at(-1).n,1);
  f.step(sample(4,4,15));
  assert.ok(f.poses.at(-1).pose.knit>.3);
  f.mirror.stop();
});
