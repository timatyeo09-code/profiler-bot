import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createMovementTracker, MOVEMENT_VERSION} from '../js/observation-core.js';
import {exportConversationMarkdown,hasConversationContent,makeReview} from '../js/conversation-core.js';

// Execute the real controller against browser-shaped fakes. Only module syntax
// is removed; all source switching, permission and teardown logic is unchanged.
const controller = readFileSync(new URL('../js/observation.js', import.meta.url), 'utf8')
  .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const html = readFileSync(new URL('../observation.html', import.meta.url), 'utf8');
const deferred = () => { let resolve, reject; const promise = new Promise((yes,no) => {resolve=yes;reject=no;}); return {promise,resolve,reject}; };
const settle = async () => { for(let i=0;i<8;i++) await Promise.resolve(); };

function harness({camera, share, detector, play, playerTag='video', portrait=Promise.resolve(), paintDemo=()=>{}, confirm=()=>true}={}) {
  const paint = new Proxy({}, {get:(_,key)=>key==='createRadialGradient'?()=>({addColorStop(){}}):()=>{},set:()=>true});
  class Element extends EventTarget {
    constructor(id='') { super(); Object.assign(this,{id,hidden:false,disabled:false,checked:false,value:'',textContent:'',style:{},dataset:{},children:[],classList:{toggle(){}},paused:true,ended:false,currentTime:0,duration:20,videoWidth:640,videoHeight:360,srcObject:null,files:[]}); }
    setAttribute(name,value) { this[name]=value; }
    removeAttribute(name) { delete this[name]; }
    replaceChildren(...items) { this.children=items; }
    append(...items) { this.children.push(...items); }
    remove() {} focus() {} scrollIntoView() {} reset() {} load() {}
    getContext() { return paint; }
    emit(name) { const event=new Event(name,{cancelable:true}); this.dispatchEvent(event); this['on'+name]?.(event); }
    click() { this.emit('click'); }
    pause() { const changed=!this.paused;this.paused=true;if(changed)this.emit('pause'); }
    play() { this.paused=false;this.emit('playing');return play?.(this)||Promise.resolve(); }
  }
  class VideoElement extends Element {}
  const elements=new Map([...html.matchAll(/<([a-z][\w-]*)\b[^>]*\bid="([^"]+)"/gi)].map(([,tag,id])=>{
    if(id==='practiceVideo')tag=playerTag;
    const element=tag==='video'?new VideoElement(id):new Element(id);
    element.tagName=tag.toUpperCase();return [id,element];
  }));
  const modes=['demo','clip','camera','share'].map(mode=>Object.assign(new Element(),{dataset:{mode}}));
  const selectors=[];
  const doc=Object.assign(new EventTarget(),{hidden:false,getElementById:id=>elements.get(id),querySelector:selector=>{
    selectors.push(selector);const [tag,id]=selector.split('#'),element=elements.get(id);
    return element?.tagName===tag.toUpperCase()?element:null;
  },querySelectorAll:()=>modes,createElement:()=>new Element(),createTextNode:value=>({textContent:value}),body:new Element()});
  const confirmations=[];
  const win=Object.assign(new EventTarget(),{confirm:message=>{confirmations.push(message);return confirm(message);},matchMedia:()=>({matches:false})});
  const timers=new Map(),rafs=new Map(),revoked=[],blobs=[],objectSources=[];let task=0,now=0;
  const getUserMedia=camera||(()=>Promise.reject(new Error('No test camera')));
  const liveCalls=[],studioCalls=[];
  let studioOptions,conversation={version:1,source:{mode:'demo',shared:false,duration:18},words:[],reviews:[],hasUnsavedDraft:false};
  const resetConversation=()=>{conversation={...conversation,words:[],reviews:[],interview:undefined,hasUnsavedDraft:false};};
  const studio={
    marks(){},demoFrame(){},tick(){},stopLens(){},face(){},
    camera(on,input){liveCalls.push({on,input});},
    clear(){studioCalls.push('clear');resetConversation();},
    clip(){studioCalls.push('clip');resetConversation();conversation.source={mode:'clip',shared:false,duration:20};},
    source(mode,options={}){studioCalls.push('source:'+mode);resetConversation();conversation.source={mode,shared:!!options.shared,duration:mode==='demo'?18:0};},
    hasEdits(){return conversation.hasUnsavedDraft||hasConversationContent(conversation);},
    review(){return structuredClone(conversation);}
  };
  vm.runInNewContext(controller,{
    // Dashboard rendering and microphone lifecycle have their own tests.
    paintDemo,loadDemoPortrait:()=>portrait,mountStudio:options=>{studioOptions=options;return studio;},exportConversationMarkdown,hasConversationContent,
    document:doc,window:win,navigator:{mediaDevices:{getUserMedia,getDisplayMedia:share}},performance:{now:()=>now},
    createMovementTracker,MOVEMENT_VERSION,startFaceTracking:detector||(()=>Promise.resolve({stop(){}})),
    Event,AbortController,Blob,HTMLVideoElement:VideoElement,URL:{createObjectURL:source=>{objectSources.push(source);if(source instanceof Blob)blobs.push(source);return `blob:test-${++task}`;},revokeObjectURL:url=>revoked.push(url)},
    setTimeout:(fn,delay)=>{const id=++task;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id),
    requestAnimationFrame:fn=>{const id=++task;rafs.set(id,fn);return id;},cancelAnimationFrame:id=>rafs.delete(id)
  });
  const el=id=>elements.get(id);
  const mode=name=>modes.find(button=>button.dataset.mode===name).click();
  const startCamera=()=>{mode('camera');el('cameraConsent').checked=true;el('cameraConsent').emit('change');el('startCamera').click();};
  const startShare=(audio=false)=>{
    mode('share');
    el('shareConsent').checked=true;el('shareConsent').emit('change');
    el('shareSound').checked=audio;el('startShare').click();
  };
  const file=(name='practice.mp4')=>{mode('clip');el('clipFile').files=[Object.assign(new Blob([new Uint8Array(1000)],{type:'video/mp4'}),{name})];el('clipFile').emit('change');el('practiceVideo').emit('loadedmetadata');};
  const setConversation=value=>{conversation=structuredClone(value);studioOptions.onReviewChange?.();};
  return {el,mode,startCamera,startShare,liveCalls,studioCalls,confirmations,setConversation,conversation:()=>structuredClone(conversation),file,doc,win,timers,rafs,revoked,blobs,objectSources,selectors,setTime:value=>{now=value;}};
}
function stream() {
  const track=Object.assign(new EventTarget(),{stopped:0,stop(){this.stopped++;}});
  return {track,getTracks:()=>[track],getVideoTracks:()=>[track]};
}
function displayStream(displaySurface) {
  const input=stream();
  input.track.getSettings=()=>({displaySurface});
  input.audio=Object.assign(new EventTarget(),{readyState:'live',stop(){this.readyState='ended';}});
  input.getAudioTracks=()=>[input.audio];
  input.getTracks=()=>[input.track,input.audio];
  return input;
}

function conversationSnapshot({mode='demo',draft=false,saved=true}={}) {
  const review=makeReview({id:'review-test',
    a:{text:'The meeting is on Friday.',start:1,end:3},
    b:{text:'The draft will arrive on Monday.',start:6,end:9},
    observation:'Two dates were mentioned.',alternative:'They may refer to different steps.',question:'Which step does each date describe?'
  },{mode,duration:18}).review;
  assert.ok(review);
  return {version:1,source:{mode,shared:false,duration:18},words:[],reviews:saved?[review]:[],hasUnsavedDraft:draft};
}

test('Conversation Review alone enables both portfolio exports and preserves quotations and notes',async()=>{
  const h=harness(),snapshot=conversationSnapshot();
  assert.equal(h.el('exportJson').disabled,true);
  h.setConversation(snapshot);
  assert.equal(h.el('exportJson').disabled,false);
  assert.equal(h.el('exportMarkdown').disabled,false);
  h.el('exportJson').click();
  assert.equal(h.blobs.length,1);
  const report=JSON.parse(await h.blobs[0].text());
  assert.equal(report.observations.length,0);
  assert.equal(report.dismissals.length,0);
  assert.deepEqual(report.conversationReview,snapshot);
  h.el('exportMarkdown').click();
  assert.equal(h.blobs.length,2);
  const markdown=await h.blobs[1].text();
  assert.match(markdown,/Conversation Review/);
  assert.match(markdown,/The meeting is on Friday/);
  assert.match(markdown,/The draft will arrive on Monday/);
  assert.match(markdown,/Which step does each date describe/);
});

test('an explicitly included transcript can be exported without saved comparisons',async()=>{
  const h=harness(),snapshot=conversationSnapshot({saved:false});
  snapshot.words=[{text:'Included by choice.',start:1,end:2,estimated:true}];
  snapshot.exportOptions={includeCurrentTranscript:true};
  h.setConversation(snapshot);
  assert.equal(h.el('exportJson').disabled,false);
  h.el('exportJson').click();h.el('exportMarkdown').click();
  assert.equal(h.blobs.length,2);
  const json=JSON.parse(await h.blobs[0].text());
  assert.equal(json.conversationReview.words[0].text,'Included by choice.');
  assert.match(await h.blobs[1].text(),/Transcript at export/);
  assert.match(await h.blobs[1].text(),/Included by choice/);
});

test('interview-only notes enable portfolio exports and cancelled source changes preserve them',async()=>{
  const h=harness({confirm:()=>false}),snapshot=conversationSnapshot({saved:false});
  snapshot.interview={version:1,title:'Coaching practice',purpose:'Agree a next step',activeIndex:0,questions:[{id:'q-1',prompt:'What would help?',answer:'Time to read the draft.'}]};
  h.setConversation(snapshot);
  assert.equal(h.el('exportJson').disabled,false);
  h.el('exportJson').click();h.el('exportMarkdown').click();
  assert.equal(JSON.parse(await h.blobs[0].text()).conversationReview.interview.questions[0].answer,'Time to read the draft.');
  assert.match(await h.blobs[1].text(),/Time to read the draft/);
  h.mode('clip');
  assert.equal(h.confirmations.length,1);
  assert.deepEqual(h.conversation(),snapshot);
});

test('declining a source change or clear preserves saved Conversation Review work and unsaved drafts',()=>{
  for(const snapshot of [conversationSnapshot(),conversationSnapshot({draft:true,saved:false})]){
    for(const action of [h=>h.mode('clip'),h=>h.el('clearSession').click()]){
      const h=harness({confirm:()=>false});
      h.setConversation(snapshot);
      const before=h.studioCalls.length;
      action(h);
      assert.equal(h.confirmations.length,1);
      assert.equal(h.studioCalls.length,before,'cancelled changes never clear the studio');
      assert.equal(h.el('sourceBadge').textContent,'Synthetic walkthrough');
      assert.deepEqual(h.conversation(),snapshot);
      const event=new Event('beforeunload',{cancelable:true});
      h.win.dispatchEvent(event);
      assert.equal(event.defaultPrevented,true,'drafts and saved comparisons protect navigation');
    }
  }
});

test('stopping and restarting live preview retains Conversation Review until an accepted source reset',async()=>{
  const h=harness({camera:()=>Promise.resolve(stream())});
  h.startCamera();await settle();h.setTime(12000);
  const snapshot=conversationSnapshot({mode:'camera'});
  h.setConversation(snapshot);
  const before=h.studioCalls.length;
  h.el('stopCamera').click();
  assert.equal(h.studioCalls.length,before,'stopping preview must not clear authored reviews');
  assert.deepEqual(h.conversation(),snapshot);
  assert.equal(h.el('exportJson').disabled,false);
  h.setTime(50000);h.startCamera();await settle();
  assert.equal(h.studioCalls.length,before,'a new live feed stays in the same review session');
  assert.deepEqual(h.conversation(),snapshot);
  h.mode('clip');
  assert.equal(h.confirmations.length,1);
  assert.equal(h.conversation().reviews.length,0);
  assert.equal(h.conversation().hasUnsavedDraft,false);
  assert.equal(h.el('exportJson').disabled,true);
  assert.equal(h.el('sourceBadge').textContent,'Local practice clip');
});

test('sharing requires explicit consent in the correct mode and a supported browser',()=>{
  const unsupported=harness();
  unsupported.mode('share');
  assert.equal(unsupported.el('startShare').disabled,true);
  assert.equal(unsupported.el('shareConsent').disabled,true);
  assert.match(unsupported.el('shareHint').textContent,/unavailable/i);
  let calls=0;
  const h=harness({share:()=>{calls++;return Promise.resolve(displayStream('browser'));}});
  h.el('shareConsent').checked=true;h.el('startShare').click();
  h.mode('share');
  assert.equal(h.el('shareConsent').checked,false);
  assert.equal(h.el('startShare').disabled,true);
  h.el('startShare').click();
  h.doc.hidden=true;h.startShare();
  assert.equal(calls,0);
});

test('monitor, unknown and ended display tracks never reach playback or analysis',async()=>{
  for(const source of ['monitor',undefined,'other','ended','unreadable']){
    const input=displayStream(source==='ended'?'browser':source);
    if(source==='ended')input.track.readyState='ended';
    if(source==='unreadable')input.track.getSettings=()=>{throw Error('Settings unavailable');};
    let plays=0;
    const h=harness({share:async()=>input,play:()=>{plays++;}});
    h.startShare(true);await settle();
    assert.equal(plays,0);
    assert.equal(h.liveCalls.some(item=>item.on),false);
    assert.equal(input.track.stopped,1);
    assert.equal(input.audio.readyState,'ended');
    assert.equal(h.el('practiceVideo').srcObject,null);
    assert.equal(h.el('startMeasurement').disabled,true);
    assert.equal(h.el('shareConsent').checked,false);
  }
});

test('only opted-in browser tabs can send audio to the analysis panel',async()=>{
  for(const [surface,audio] of [['browser',false],['window',true],['browser',true]]){
    const input=displayStream(surface),requests=[];
    let cameraRequests=0;
    const h=harness({share:async options=>{requests.push(options);return input;},camera:()=>{cameraRequests++;}});
    h.startShare(audio);h.el('startShare').click();
    await settle();
    assert.equal(cameraRequests,0);
    assert.equal(requests.length,1);
    assert.equal(requests[0].systemAudio,'exclude');
    assert.equal(requests[0].windowAudio,'exclude');
    assert.equal(requests[0].monitorTypeSurfaces,'exclude');
    assert.equal(Boolean(requests[0].audio),audio);
    assert.equal(h.el('practiceVideo').srcObject,input);
    assert.equal(h.el('practiceVideo').muted,true);
    assert.equal(input.audio.readyState,surface==='browser'&&audio?'live':'ended');
    assert.equal(h.liveCalls.at(-1).on,true);
    assert.equal(h.liveCalls.at(-1).input,input);
    assert.equal(h.el('shareSound').disabled,true);
    h.el('stopShare').click();
    assert.equal(input.audio.readyState,'ended');
    assert.equal(h.el('shareSound').checked,false);
  }
});

test('a stale share picker cannot attach after cancellation, consent withdrawal or switching source',async()=>{
  for(const cancel of [
    h=>h.el('stopShare').click(),
    h=>{h.el('shareConsent').checked=false;h.el('shareConsent').emit('change');},
    h=>h.mode('camera'),
    h=>h.mode('clip')
  ]){
    const pending=deferred(),input=displayStream('browser');
    const h=harness({share:()=>pending.promise});
    h.startShare(true);
    assert.equal(h.el('stopShare').hidden,false);
    cancel(h);
    pending.resolve(input);await settle();
    assert.equal(input.track.stopped,1);
    assert.equal(input.audio.readyState,'ended');
    assert.equal(h.el('practiceVideo').srcObject,null);
    assert.equal(h.liveCalls.some(item=>item.on),false);
  }
});

test('shared preview releases video, tab audio and measurement on every exit including the three-minute limit',async()=>{
  for(const end of [
    h=>h.el('stopShare').click(),
    h=>{h.el('shareConsent').checked=false;h.el('shareConsent').emit('change');},
    h=>h.el('clearSession').click(),
    h=>h.mode('camera'),
    h=>{h.doc.hidden=true;h.doc.dispatchEvent(new Event('visibilitychange'));},
    h=>h.win.dispatchEvent(new Event('pagehide')),
    (_h,input)=>input.track.dispatchEvent(new Event('ended')),
    h=>[...h.timers.values()].find(timer=>timer.delay===180000).fn()
  ]){
    let signal;
    const input=displayStream('browser'),h=harness({
      share:async()=>input,
      detector:async(_video,_canvas,options)=>{signal=options.signal;return {stop(){}};}
    });
    h.startShare(true);await settle();
    h.el('startMeasurement').click();await settle();
    assert.equal(signal.aborted,false);
    assert.equal(h.el('practiceVideo').srcObject,input);
    end(h,input);await settle();
    assert.equal(signal.aborted,true);
    assert.equal(input.track.stopped,1);
    assert.equal(input.audio.readyState,'ended');
    assert.equal(h.liveCalls.at(-1).on,false);
    assert.equal(h.el('shareConsent').checked,false);
    assert.equal(h.el('practiceVideo').srcObject,null);
    assert.equal(h.timers.size,0);
  }
});

test('local clip object URLs are assigned to the explicitly selected native video element',()=>{
  const h=harness();h.file();
  assert.deepEqual(h.selectors,['video#practiceVideo']);
  assert.equal(h.el('practiceVideo').tagName,'VIDEO');
  assert.match(h.el('practiceVideo').src,/^blob:/);
  assert.equal(h.objectSources.length,1);
  assert.equal(h.objectSources[0],h.el('clipFile').files[0]);
  assert.ok(h.objectSources[0] instanceof Blob);
});

test('a non-video element with the player ID cannot become a media URL target',()=>{
  const h=harness({playerTag:'script'});h.file();
  assert.equal(h.objectSources.length,0);
  assert.equal(h.el('practiceVideo').src,undefined);
  assert.match(h.el('sessionStatus').textContent,/video player is unavailable/);
});

test('clip loading rejects non-Blob input before creating or assigning an object URL',()=>{
  const h=harness();h.mode('clip');
  h.el('clipFile').files=[{name:'practice.mp4',size:1000,type:'video/mp4'}];h.el('clipFile').emit('change');
  assert.equal(h.objectSources.length,0);
  assert.equal(h.el('practiceVideo').src,undefined);
  assert.equal(h.el('sessionStatus').textContent,'Choose a local video file.');
});

test('cancelled permission requests stop any camera that resolves later',async()=>{
  const pending=deferred(),h=harness({camera:()=>pending.promise});
  h.startCamera();
  assert.equal(h.el('stopCamera').hidden,false);
  h.el('stopCamera').click();
  const acquired=stream();pending.resolve(acquired);await settle();
  assert.equal(acquired.track.stopped,1);
  assert.equal(h.el('practiceVideo').srcObject,null);
  assert.equal(h.el('cameraConsent').checked,false);
  assert.equal(h.el('startMeasurement').disabled,true);
});

test('changing source while camera permission is pending cannot attach the late stream',async()=>{
  const pending=deferred(),h=harness({camera:()=>pending.promise});
  h.startCamera();h.mode('clip');const acquired=stream();pending.resolve(acquired);await settle();
  assert.equal(acquired.track.stopped,1);
  assert.equal(h.el('practiceVideo').srcObject,null);
  assert.equal(h.el('sourceBadge').textContent,'Local practice clip');
});

test('hidden tabs and pagehide release active camera tracks, including BFCache navigation',async()=>{
  for(const event of ['visibilitychange','pagehide']){
    const acquired=stream(),h=harness({camera:()=>Promise.resolve(acquired)});
    h.startCamera();await settle();assert.equal(h.el('practiceVideo').srcObject,acquired);
    if(event==='visibilitychange'){h.doc.hidden=true;h.doc.dispatchEvent(new Event(event));}
    else {const e=new Event(event);Object.defineProperty(e,'persisted',{value:true});h.win.dispatchEvent(e);}
    assert.equal(acquired.track.stopped,1,event);
    assert.equal(h.el('practiceVideo').srcObject,null,event);
    assert.equal(h.el('cameraConsent').checked,false,event);
  }
});

test('a superseded model load is aborted and its eventual tracker is closed',async()=>{
  const pending=deferred();let options,stops=0;
  const h=harness({detector:(_video,_canvas,opts)=>{options=opts;return pending.promise;}});
  h.file();h.el('startMeasurement').click();await settle();
  assert.equal(options.signal.aborted,false);
  h.mode('demo');assert.equal(options.signal.aborted,true);
  pending.resolve({stop(){stops++;}});await settle();
  options.onSample({time:99,valid:true,mouth:0.2,eyes:0.2});
  assert.equal(stops,1);
  assert.equal(h.el('sourceBadge').textContent,'Synthetic walkthrough');
  assert.equal(h.el('ratioState').textContent,'— / —');
});

test('clearing a recorded clip revokes its object URL and invalidates queued metadata',()=>{
  const h=harness();h.file();const media=h.el('practiceVideo'),url=media.src,loaded=media.onloadedmetadata;
  h.el('clearSession').click();loaded();
  assert.deepEqual(h.revoked,[url]);
  assert.equal(h.el('startMeasurement').disabled,true);
  assert.equal(media.onloadedmetadata,null);
  assert.equal(h.el('clipName').textContent,'MP4, WebM or MOV · 1s–3min · up to 90 MB');
});

test('recorded playback waits for the model even when the learner was already watching',async()=>{
  for(const wasPlaying of [false,true]) {
    const pending=deferred();let plays=0;
    const h=harness({detector:()=>pending.promise,play:()=>{plays++;return Promise.resolve();}});
    h.file();const media=h.el('practiceVideo');media.paused=!wasPlaying;
    h.el('startMeasurement').click();await settle();
    assert.equal(media.paused,true,'clip is paused while its model is loading');
    assert.equal(plays,0);
    pending.resolve({stop(){}});await settle();
    assert.equal(plays,1);assert.equal(media.paused,false);
  }
});

test('camera timestamps remain distinct across preview restarts and reset on clear',async()=>{
  const h=harness({camera:()=>Promise.resolve(stream())});
  h.startCamera();await settle();h.setTime(12000);h.el('stopCamera').click();
  assert.equal(h.el('sessionClock').textContent,'00:12.0');
  h.setTime(50000);h.startCamera();await settle();h.setTime(57000);
  h.el('manualMark').click();
  assert.equal(h.el('reviewTime').textContent,'00:19.0');
  h.el('clearSession').click();assert.equal(h.el('sessionClock').textContent,'00:00.0');
});

test('starting a new measurement cancels the prior context replay endpoint',async()=>{
  const h=harness();h.file();const media=h.el('practiceVideo');media.currentTime=10;
  h.el('manualMark').click();h.el('replayMoment').click();await settle();
  h.el('startMeasurement').click();await settle();
  media.currentTime=13;media.emit('timeupdate');
  assert.equal(media.paused,false,'the old 12-second replay endpoint must not pause a new measurement');
});

test('a late replay rejection cannot overwrite the status after a source change',async()=>{
  const pending=deferred(),h=harness({play:()=>pending.promise});
  h.file();h.el('manualMark').click();h.el('replayMoment').click();h.mode('demo');
  const current=h.el('sessionStatus').textContent;pending.reject(new Error('superseded'));await settle();
  assert.equal(h.el('sessionStatus').textContent,current);
});

test('a session with only dismissed suggestions can still export its review decisions',async()=>{
  const h=harness();h.el('manualMark').click();
  h.el('reviewDecision').value='dismissed';h.el('reviewDecision').emit('change');
  h.el('dismissReason').value='The available view did not support this observation.';
  h.el('reviewForm').emit('submit');
  assert.equal(h.el('exportJson').disabled,false);
  h.el('exportJson').click();
  assert.equal(h.blobs.length,1);
  const report=JSON.parse(await h.blobs[0].text());
  assert.equal(report.observations.length,0);
  assert.equal(report.dismissals.length,1);
  assert.equal(report.dismissals[0].reason,'The available view did not support this observation.');
});

test('a slow portrait never delays the clip controls or paints over selected media',async()=>{
  const portrait=deferred(),frames=[];
  const h=harness({portrait:portrait.promise,paintDemo:(_,time)=>frames.push(time)});
  h.file();
  assert.match(h.el('practiceVideo').src,/^blob:/);
  assert.equal(h.el('demoCanvas').hidden,true);
  const count=frames.length;
  portrait.resolve();
  await settle();
  assert.equal(frames.length,count);
  h.mode('demo');
  assert.equal(h.el('demoCanvas').hidden,false);
  assert.ok(frames.length>count);
});
