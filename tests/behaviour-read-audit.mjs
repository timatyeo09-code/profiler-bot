import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Independent controller tests. No camera, microphone or model is accessed.
// Only the module import is replaced; permission and cleanup paths execute
// the actual runtime against browser-shaped media objects.
const raw=readFileSync(new URL('../js/behaviour-read.js',import.meta.url),'utf8');
const core=await import('data:text/javascript;base64,'+Buffer.from(readFileSync(new URL('../js/behaviour-read-core.js',import.meta.url),'utf8')).toString('base64'));
const controller=raw.replace(/^import .*;\n/gm,'');
const defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const settle=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
function media({audio=false}={}){
 const track=Object.assign(new EventTarget(),{kind:audio?'audio':'video',readyState:'live',stops:0,stop(){this.stops++;this.readyState='ended';},getSettings(){return {displaySurface:'browser'};}});
 return {track,getTracks:()=>[track],getVideoTracks:()=>audio?[]:[track],getAudioTracks:()=>audio?[track]:[]};
}
function harness({getUserMedia=()=>Promise.reject(Error('No device')),resume=()=>Promise.resolve(),modelsReady=Promise.resolve(),play=()=>Promise.resolve()}={}){
 const paint=new Proxy({},{get:(_,key)=>key==='createLinearGradient'||key==='createRadialGradient'?()=>({addColorStop(){}}):key==='getImageData'?()=>({data:new Uint8ClampedArray(24*24*4)}):()=>{},set:()=>true});
 class Element extends EventTarget {
  constructor(id='',tag='DIV'){super();Object.assign(this,{id,tagName:tag,hidden:false,disabled:false,checked:false,value:'',textContent:'',style:{},dataset:{},children:[],classList:{add(){},remove(){},toggle(){}},readyState:1,videoWidth:640,videoHeight:360,paused:true,currentTime:0,duration:30,playbackRate:1,srcObject:null,files:[]});}
  setAttribute(k,v){this[k]=v;}removeAttribute(k){delete this[k];}append(...a){this.children.push(...a);}prepend(...a){this.children.unshift(...a);}replaceChildren(...a){this.children=a;}remove(){}focus(){}click(){this.dispatchEvent(new Event('click'));}load(){}getContext(){return paint;}getBoundingClientRect(){return {width:640,height:360,left:0,top:0};}pause(){this.paused=true;}play(){this.paused=false;return play(this);}closest(){return null;}
 }
 class Video extends Element {constructor(id){super(id,'VIDEO');}}
 const elements=new Map();const el=id=>{if(!elements.has(id))elements.set(id,id==='video'?new Video(id):new Element(id));return elements.get(id);};
 const doc=Object.assign(new EventTarget(),{hidden:false,getElementById:el,querySelectorAll:()=>[],createElement:tag=>new Element('',tag.toUpperCase()),createTextNode:text=>({textContent:text}),body:new Element()});
 const connections=[],audioContexts=[],timers=new Map(),rafs=new Map();let serial=0;
 class AudioContext {
  constructor(){this.sampleRate=48000;audioContexts.push(this);}
  resume(){return resume();}suspend(){return Promise.resolve();}close(){return Promise.resolve();}
  createAnalyser(){return {fftSize:2048,connect(){},disconnect(){},getFloatTimeDomainData(buffer){buffer.fill(0);}};}
  createMediaStreamSource(stream){const node={stream,disconnected:false,connect(){connections.push(this);},disconnect(){this.disconnected=true;}};return node;}
  createMediaElementSource(video){return this.createMediaStreamSource(video);}
 }
 const win=Object.assign(new EventTarget(),{AudioContext,confirm:()=>true,devicePixelRatio:1,innerWidth:1280});
 const tracker=class {reset(){} add(){return {count:0,rate:null,observedSeconds:0};} result(){return {bpm:null,reason:'unavailable'};} update(){return null;} estimate(){return null;} snapshot(){return null;}};
 const context={addEventListener:win.addEventListener.bind(win),removeEventListener:win.removeEventListener.bind(win),devicePixelRatio:1,document:doc,window:win,navigator:{mediaDevices:{getUserMedia,getDisplayMedia:getUserMedia}},performance:{now:()=>1000},console,Event,EventTarget,AbortController,DOMException,Blob,Uint8Array,Uint8ClampedArray,Float32Array,HTMLVideoElement:Video,URL:{createObjectURL:()=>`blob:test-${++serial}`,revokeObjectURL(){}},PulseTracker:tracker,BlinkTracker:tracker,detectPitch:()=>null,csvCell:core.csvCell,escapeHTML:core.escapeHTML,confirm:()=>true,setTimeout:(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;},clearTimeout:id=>timers.delete(id),requestAnimationFrame:fn=>{const id=++serial;rafs.set(id,fn);return id;},cancelAnimationFrame:id=>rafs.delete(id),modelsReady,fetch:()=>{throw Error('Unexpected network request in audit');}};
 vm.runInNewContext(controller+`\n;globalThis.audit={toggleAudio,stopSource,startSource,stopSpeech,toggleSpeech,buildReport,buildCSV,setKind(value){kind=value;},configure(){running=true;starting=false;kind='camera';document.getElementById('consent').checked=true;},state(){return {running,starting,voiceOn:V.on,micStream,kind,time:T,visionUnavailable:typeof visionUnavailable==='boolean'?visionUnavailable:false,hrNow,blinkReading,pitch:V.pitch,pace:V.rate,samples:samples.map(s=>({...s})),transcript:transcript.map(line=>({...line})),events:events.map(({cell,...e})=>e)};},prepareFrames(frame){running=true;starting=false;kind='camera';T=0;liveStarted=0;lastNewFrameWall=0;frameStale=false;lastFrameWall=0;lastVideoTime=-1;calibrated=true;video.readyState=4;video.paused=false;lastHands=[[{x:.5,y:.5,z:0}]];models={face:{detectForVideo(){return {};},close(){}},hand:{detectForVideo(){return {landmarks:lastHands};},close(){}},pose:null,bodyAttempted:true,urls:[]};globalThis.frameDts=[];features=(_result,_t,dt)=>{globalThis.frameDts.push(dt);return frame;};draw=()=>{};},frame(now,at){video.currentTime=at;loop(now);},frameDts(){return globalThis.frameDts;},failVision(){globalThis.visionCalls=0;models.face.detectForVideo=()=>{globalThis.visionCalls++;throw new Error('Browser graphics unavailable');};},watchVoice(){globalThis.voiceTimes=[];voiceFrame=t=>{globalThis.voiceTimes.push(t);V.pitch=180;V.rate=2;};},pipelineCounts(){return {vision:globalThis.visionCalls,voice:globalThis.voiceTimes||[]};},seedReadings(now,at){T=at;lastVideoTime=at;lastFrameWall=lastNewFrameWall=now;frameStale=false;hrNow=80;blinkReading={rate:12,count:2,observedSeconds:10};V.pitch=180;V.rate=3;document.getElementById('vHr').textContent='80';document.getElementById('vBl').textContent='12';document.getElementById('vPi').textContent='180';document.getElementById('vSr').textContent='3';},heldFixture(){T=1;const e=logEvent({code:'BN',name:'Brows lowered'},'vision model');states.BN={on:true,since:1,event:e};T=5;},exportFixture(text){events=[{t:1,code:'NOTE',name:text,source:'manual',question:1,held:null}];questions=[{n:1,label:text,start:0,length:2,end:2,events:1,observations:[text]}];transcript=[{t:1,source:'manual',text,question:1}];samples=[];},primeModels(){models={face:{close(){}},hand:null,pose:null,bodyAttempted:true,urls:[]};},fakeModelLoad(){loadModels=async()=>{await modelsReady;return models;};}};`,context);
 return {api:context.audit,el,doc,win,connections,audioContexts,timers,rafs};
}

test('one pending microphone request cannot be duplicated by rapid clicks',async()=>{
 const pending=defer();let requests=0;const h=harness({getUserMedia:()=>{requests++;return pending.promise;}});h.api.configure();
 const first=h.api.toggleAudio(),second=h.api.toggleAudio();await settle();assert.equal(requests,1,'Only one microphone acquisition should remain pending');
 const mic=media({audio:true});h.api.stopSource();pending.resolve(mic);await Promise.all([first,second]);assert.ok(mic.track.stops>=1);assert.equal(h.api.state().voiceOn,false);
});

test('Stop rejects a late microphone permission result',async()=>{
 const pending=defer(),mic=media({audio:true});const h=harness({getUserMedia:()=>pending.promise});h.api.configure();const attempt=h.api.toggleAudio();await settle();h.api.stopSource();pending.resolve(mic);await attempt;
 assert.ok(mic.track.stops>=1);assert.equal(h.api.state().voiceOn,false);assert.equal(h.api.state().micStream,null);assert.equal(h.connections.length,0);
});

test('Stop during AudioContext resume cannot reconnect stale microphone audio',async()=>{
 const pending=defer(),mic=media({audio:true});const h=harness({getUserMedia:()=>Promise.resolve(mic),resume:()=>pending.promise});h.api.configure();const attempt=h.api.toggleAudio();await settle();h.api.stopSource();pending.resolve();await attempt;
 assert.ok(mic.track.stops>=1);assert.equal(h.api.state().voiceOn,false);assert.equal(h.api.state().micStream,null);assert.ok(h.connections.every(node=>node.disconnected),'Any late audio node must be disconnected');
});

test('recorded playback waits for measurement readiness',async()=>{
 const ready=defer();let plays=0;const h=harness({modelsReady:ready.promise,play:()=>{plays++;return Promise.resolve();}});h.el('consent').checked=true;h.api.primeModels();h.api.fakeModelLoad();
 const clip=Object.assign(new Blob(['sample'],{type:'video/mp4'}),{name:'practice.mp4'});const attempt=h.api.startSource('file',clip);await settle();assert.equal(plays,0,'Clip must not run ahead while models load');ready.resolve();await attempt;assert.equal(plays,1);h.api.stopSource();
});

for(const action of ['skip','timeout','withdraw consent'])test('pending automatic measurements: '+action,async()=>{
 const ready=defer(),h=harness({modelsReady:ready.promise});
 h.el('consent').checked=true;h.api.fakeModelLoad();
 const clip=Object.assign(new Blob(['sample'],{type:'video/mp4'}),{name:'practice.mp4'});
 const attempt=h.api.startSource('file',clip);await settle();
 assert.equal(h.el('bManual').hidden,false);assert.equal(h.el('video').paused,true);
 const timer=[...h.timers.values()].find(t=>t.ms===60000);
 assert.ok(timer);
 if(action==='skip')h.el('bManual').click();
 else if(action==='timeout')timer.fn();
 else {h.el('consent').checked=false;h.el('consent').dispatchEvent(new Event('change'));}
 await attempt;
 const stopped=action==='withdraw consent';
 assert.equal(h.el('bManual').hidden,true);
 assert.equal(h.api.state().visionUnavailable,!stopped);
 assert.equal(h.el('bMark').disabled,stopped);
 assert.equal(h.el('video').paused,stopped);
 assert.equal(h.el('bCal').disabled,true);
 assert.equal(h.timers.size,0);
 ready.resolve();await settle();
 assert.equal(h.api.state().running,!stopped);
 assert.equal(h.api.state().visionUnavailable,!stopped);
 h.api.stopSource();
});

test('source ending during model preparation cannot become a running feed',async()=>{
 const ready=defer(),camera=media();const h=harness({getUserMedia:()=>Promise.resolve(camera),modelsReady:ready.promise});h.el('consent').checked=true;h.api.primeModels();h.api.fakeModelLoad();
 const attempt=h.api.startSource('camera');await settle();camera.track.readyState='ended';camera.track.dispatchEvent(new Event('ended'));ready.resolve();await attempt;assert.equal(h.api.state().running,false);assert.ok(camera.track.stops>=1);
});

test('a live source has an independent 30-minute wall-clock stop',async()=>{
 const camera=media(),h=harness({getUserMedia:()=>Promise.resolve(camera)});h.el('consent').checked=true;h.api.primeModels();await h.api.startSource('camera');
 assert.equal(h.api.state().running,true);const limit=[...h.timers.values()].find(timer=>timer.ms===1800*1000);assert.ok(limit,'A stalled renderer must not bypass the live-source duration cap');limit.fn();assert.equal(h.api.state().running,false);assert.ok(camera.track.stops>=1);
});

test('touch suggestions remain observable while covered-face measurements are withheld',()=>{
 const h=harness();h.api.prepareFrames({valid:true,reason:'',b:{},touch:'nose',shoulder:null,blink:0,pitch:0,roll:0,move:0,faceW:200,gh:0,gv:0,lm:[],roi:null,box:{x0:0,x1:200,y0:0,y1:200}});
 for(let i=1;i<=14;i++)h.api.frame(i*50,i*.05);
 const events=h.api.state().events;assert.ok(events.some(event=>event.code==='FN'),'A sustained finger-near-nose observation must reach the event log');assert.equal(h.el('vHr').textContent,'—');
});

test('Stop closes the held duration of an active observation',()=>{
 const h=harness();h.api.configure();h.api.heldFixture();h.api.stopSource();const event=h.api.state().events.find(e=>e.code==='BN');assert.equal(event.held,4);
});

test('exported user notes remain inert in HTML and spreadsheet CSV',()=>{
 const h=harness(),text='<img src=x onerror="alert(1)">';h.api.exportFixture(text);h.el('reviewObserved').value=text;h.el('reviewAlternative').value='=HYPERLINK("https://example.invalid")';
 const report=h.api.buildReport(),csv=h.api.buildCSV();assert.ok(report.includes('&lt;img'));assert.ok(!report.includes('<img src=x'));assert.ok(csv.includes('"\'=HYPERLINK('));assert.ok(report.includes('No person is scored'));assert.ok(csv.includes('experimental_pulse_bpm'));
});

test('hiding the page cancels a pending camera grant and stops its eventual tracks',async()=>{
 const pending=defer(),camera=media(),h=harness({getUserMedia:()=>pending.promise});h.el('consent').checked=true;h.api.primeModels();const attempt=h.api.startSource('camera');await settle();h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));pending.resolve(camera);await attempt;
 assert.equal(h.api.state().running,false);assert.equal(h.api.state().starting,false);assert.ok(camera.track.stops>=1);
});

test('withdrawing source consent stops an active camera immediately',async()=>{
 const camera=media(),h=harness({getUserMedia:()=>Promise.resolve(camera)});h.el('consent').checked=true;h.api.primeModels();await h.api.startSource('camera');assert.equal(h.api.state().running,true);h.el('consent').checked=false;h.el('consent').dispatchEvent(new Event('change'));assert.equal(h.api.state().running,false);assert.ok(camera.track.stops>=1);
});

test('external microphone transcription requires separate consent and own-camera mode',()=>{
 const h=harness(),instances=[];h.win.SpeechRecognition=class {constructor(){instances.push(this);this.starts=0;this.aborts=0;}start(){this.starts++;}abort(){this.aborts++;}};h.api.configure();
 h.api.toggleSpeech();assert.equal(instances.length,0);h.el('speechConsent').checked=true;h.api.setKind('screen');h.api.toggleSpeech();assert.equal(instances.length,0);h.api.setKind('camera');h.api.toggleSpeech();assert.equal(instances[0].starts,1);
 const late=instances[0].onresult;h.el('speechConsent').checked=false;h.el('speechConsent').dispatchEvent(new Event('change'));assert.equal(instances[0].aborts,1);late({resultIndex:0,results:[Object.assign([{transcript:'late text'}],{isFinal:true})]});assert.equal(h.api.state().transcript.length,0);
});

test('unadded review drafts survive exports with an explicit draft label',()=>{
 const h=harness();h.el('manualTranscript').value='Words awaiting a timing check';h.el('manualText').value='An observation not yet marked';h.el('qLabel').value='A question not started';
 const report=h.api.buildReport(),csv=h.api.buildCSV();assert.ok(report.includes('Unadded drafts'));for(const text of ['Words awaiting a timing check','An observation not yet marked','A question not started']){assert.ok(report.includes(text));assert.ok(csv.includes(text));}
});

for(const buffered of [false,true])test(buffered?'buffering clears stale readings even when the media clock advances':'unchanged video frames clear stale pulse, blink and voice readings',()=>{
 const h=harness();h.api.prepareFrames({valid:false,reason:'No face in test',b:{}});h.api.seedReadings(100,.1);h.el('video').readyState=buffered?1:4;h.api.frame(700,buffered?.2:.1);
 const state=h.api.state();assert.equal(state.hrNow,null);assert.equal(state.blinkReading,null);assert.equal(state.pitch,null);assert.equal(state.pace,null);
 for(const id of ['vHr','vBl','vPi','vSr'])assert.equal(h.el(id).textContent,'—');
 assert.equal(state.samples.at(-1).pulse,null);assert.equal(state.samples.at(-1).blinkRate,null);assert.equal(state.samples.at(-1).pitch,null);assert.equal(h.el('cFps').textContent,'No new frames');
});

test('intermediate 60 Hz redraws preserve a 30 fps source interval',()=>{
 const h=harness();h.api.prepareFrames({valid:false,reason:'No face in test',b:{}});
 h.api.frame(100,.1);h.api.frame(100+1000/60,.1);h.api.frame(100+1000/30,.1+1/30);h.api.frame(150,.1+1/30);h.api.frame(100+2000/30,.1+2/30);
 const dts=h.api.frameDts();assert.equal(dts.length,3,'Repeated presentation of the same source frame must not run detection');for(const dt of dts.slice(1))assert.ok(Math.abs(dt-1/30)<1e-9,`actual source interval ${dt}`);
});

test('graphics failure keeps the source, clock, audio and manual review usable without facial readings',()=>{
 const h=harness();h.api.prepareFrames({valid:true,reason:'',b:{},touch:null,blink:0,pitch:0,roll:0,move:0,faceW:200,gh:0,gv:0,lm:[],roi:null,box:{x0:0,x1:200,y0:0,y1:200}});h.api.seedReadings(100,.1);h.api.failVision();h.api.watchVoice();h.el('reviewObserved').value='A checked observation';
 h.api.frame(200,.2);h.api.frame(300,.3);h.el('manualText').value='A visible action';h.el('bMark').click();
 const state=h.api.state();assert.equal(state.running,true);assert.equal(h.el('video').paused,false);assert.equal(state.visionUnavailable,true);assert.ok(Math.abs(state.time-.3)<1e-9);assert.equal(h.el('clock').textContent,'00:00.3');assert.equal(state.hrNow,null);assert.equal(state.blinkReading,null);assert.equal(h.el('vHr').textContent,'—');assert.equal(h.el('vBl').textContent,'—');assert.equal(h.el('bCal').disabled,true);
 assert.equal(h.api.pipelineCounts().vision,1,'The failed detector must not be retried each frame');assert.ok(h.api.pipelineCounts().voice.length>=2);assert.equal(state.pitch,180);assert.ok(state.events.some(e=>e.name==='A visible action'&&e.source==='manual'));assert.ok(h.api.buildReport().includes('A checked observation'));assert.ok(!state.samples.some(sample=>sample.pulse!==null||sample.blinkRate!==null));
});

test('model initialisation failure still starts a camera for manual review',async()=>{
 const ready=defer(),camera=media(),h=harness({getUserMedia:()=>Promise.resolve(camera),modelsReady:ready.promise});h.el('consent').checked=true;h.api.fakeModelLoad();const attempt=h.api.startSource('camera');await settle();ready.reject(new Error('WebGL unavailable'));await attempt;
 assert.equal(h.api.state().running,true);assert.equal(h.api.state().visionUnavailable,true);assert.equal(camera.track.stops,0);assert.equal(h.el('video').paused,false);assert.equal(h.el('bMark').disabled,false);assert.equal(h.el('bQ').disabled,false);assert.equal(h.el('bVoice').disabled,false);assert.equal(h.el('bCal').disabled,true);
 h.el('video').readyState=4;h.api.frame(1100,.1);h.el('manualText').value='Manual review remains available';h.el('bMark').click();assert.ok(h.api.state().time>0);assert.ok(h.api.buildReport().includes('Manual review remains available'));assert.equal(h.api.state().hrNow,null);assert.equal(h.api.state().blinkReading,null);h.api.stopSource();assert.ok(camera.track.stops>=1);
});
