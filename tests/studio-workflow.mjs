import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

// Run the real shared host controller. Only the browser, audio acquisition and
// child instruments are replaced, so these tests exercise their integration.
const controller=readFileSync(new URL('../js/studio.js',import.meta.url),'utf8')
  .replace(/^import .*;\n/gm,'').replace(/^export /gm,'');
const copy=value=>JSON.parse(JSON.stringify(value));

function studioHarness(){
  const paint=new Proxy({}, {get:()=>()=>{},set:()=>true});
  class Element extends EventTarget{
    constructor(tag){
      super();Object.assign(this,{tagName:tag.toUpperCase(),nodeType:1,childNodes:[],_text:'',value:'',hidden:false,disabled:false,
        attributes:{},dataset:{},style:{},paused:true,currentTime:0,scrollTop:0,scrollHeight:0,clientHeight:100,offsetTop:0,offsetHeight:10});
    }
    get children(){return this.childNodes.filter(node=>node.nodeType===1);}
    append(...nodes){for(const node of nodes){node.parent=this;this.childNodes.push(node);}}
    replaceChildren(...nodes){this.childNodes=[];this.append(...nodes);}
    set textContent(value){this._text=String(value);this.childNodes=[];}
    get textContent(){return this._text+this.childNodes.map(node=>node.textContent).join('');}
    setAttribute(name,value){this.attributes[name]=String(value);}
    removeAttribute(name){delete this.attributes[name];}
    getContext(){return paint;}
    focus(){}
    click(){if(!this.disabled)this.dispatchEvent(new Event('click'));}
  }
  const hosts=Object.fromEntries(['studioSide','studioTimeline','conversationReview'].map(id=>[id,new Element('div')]));
  const video=new Element('video'),rafs=new Map();let time=0,rafId=0;
  const acquisition={microphones:[],captions:[],micStops:0,captionStops:0};
  const updates=[],selections=[],exports={selected:{version:2,selectionOnly:true,reviews:[{id:'selected'}]},raw:{version:2,words:[{text:'not selected'}]}};
  let micOptions,captionOptions,displayOptions;
  const childReview={
    update(next){updates.push(copy(next));},clear(){},hasEdits(){return false;},
    selectMoment(at,key){selections.push({at,key});},
    snapshot(){return exports.raw;},exportSnapshot(){return exports.selected;}
  };
  const getTime=()=>time;
  const context={
    document:{getElementById:id=>hosts[id],createElement:tag=>new Element(tag),createTextNode:text=>({nodeType:3,textContent:text})},
    window:{confirm:()=>true},AbortController,
    requestAnimationFrame:callback=>{const id=++rafId;rafs.set(id,callback);return id;},cancelAnimationFrame:id=>rafs.delete(id),
    mountLens:()=>({source(){},clear(){},tick(){},available(){},face(){},stop(){},demoFrame(){},showDemo(){}}),
    mountDisplay:options=>{displayOptions=options;return {source(){},clear(){},update(){},tick(){},ready(){}};},
    mountConversationReview:()=>childReview,
    mountTimeline:()=>({clear(){},set(){},tick(){}}),
    createLiveCaptions:options=>{
      captionOptions=options;
      return {start:stream=>acquisition.captions.push(stream),stop(){acquisition.captionStops++;options.onStatus('idle','Captions off.');}};
    },
    createPitchMic:options=>{
      micOptions=options;
      return {start:stream=>acquisition.microphones.push(stream),stop(){acquisition.micStops++;options.onStatus('idle','Microphone off.');}};
    },
    analyseAudio:async()=>({samples:new Float32Array(64),pauses:[]}),analysePitch:async()=>({points:[],median:null}),
    transcribe:async()=>[],repeatedPhrases:()=>[],findLivePauses:()=>[],wordKind:()=>'',drawDot(){}
  };
  const mount=vm.runInNewContext(controller+'\nmountStudio;',context);
  const control=mount({video,getTime,seek(){},playing:()=>false,toggle(){},canMark:()=>true});
  const all=()=>{const items=[];const visit=node=>{items.push(node);for(const child of node.children||[])visit(child);};Object.values(hosts).forEach(visit);return items;};
  const button=label=>{const result=all().find(node=>node.tagName==='BUTTON'&&node.textContent===label);assert.ok(result,'Expected button: '+label);return result;};
  return {
    control,button,all,updates,selections,exports,acquisition,rafs,
    setTime:value=>{time=value;},last:()=>updates.at(-1),
    display:()=>displayOptions,
    microphone:(state,message,stream)=>micOptions.onStatus(state,message,stream),
    captionStatus:(state,message)=>captionOptions.onStatus(state,message),
    captionWords:batch=>captionOptions.onWords(batch)
  };
}

test('live moment A/B actions reach the review component and host reports use only its export snapshot',()=>{
  const u=studioHarness();
  assert.equal(typeof u.display().onReviewMoment,'function');
  u.display().onReviewMoment(4.25,'a');u.display().onReviewMoment(7.5,'b');
  assert.deepEqual(u.selections,[{at:4.25,key:'a'},{at:7.5,key:'b'}]);
  assert.equal(u.control.review(),u.exports.selected);
  assert.notEqual(u.control.review(),u.exports.raw,'The host must not export the raw transcript snapshot by default.');
});

test('self-practice requires separate explicit microphone and caption actions after camera starts',()=>{
  const u=studioHarness();u.control.source('camera');
  const microphone=u.button('Enable microphone & captions'),captions=u.button('Start live captions');
  microphone.click();captions.click();
  assert.equal(u.acquisition.microphones.length,0);assert.equal(u.acquisition.captions.length,0);
  u.setTime(3);u.control.camera(true);
  assert.equal(microphone.hidden,false);
  assert.equal(u.acquisition.microphones.length,0,'Starting the camera must not acquire a microphone.');
  assert.match(u.last().setup.message,/microphone|audio/i);
  microphone.click();
  assert.deepEqual(u.acquisition.microphones,[undefined],'Self-practice requests its own mic only on the button click.');
  u.microphone('starting','Waiting for microphone permission.');
  assert.match(u.last().setup.message,/permission|waiting|microphone/i);
  const stream={getAudioTracks:()=>[{readyState:'live'}]};
  u.microphone('running','Microphone ready.',stream);
  assert.equal(captions.hidden,false);assert.equal(u.acquisition.captions.length,0,'Audio readiness does not silently start transcription.');
  assert.match(u.last().setup.message,/caption/i);
  captions.click();assert.deepEqual(u.acquisition.captions,[stream]);
  u.captionStatus('starting','Loading English captions.');
  assert.match(u.last().setup.message,/loading|starting|caption/i);
  u.captionStatus('running','Live captions running.');
  assert.match(u.last().setup.message,/caption/i);
  u.captionWords([{text:'Practice words.',start:1,end:2,estimated:true}]);
  assert.equal(u.last().words[0].text,'Practice words.');
  assert.equal(u.last().duration,3,'Live context uses actual elapsed time rather than the padded graph extent.');
});

test('shared calls borrow selected tab audio and never fall back to a separate microphone',()=>{
  const u=studioHarness();u.control.source('camera',{shared:true});u.setTime(5);
  const silent={getAudioTracks:()=>[]};u.control.camera(true,silent);
  const button=u.button('Enable tab audio & captions');
  assert.equal(button.hidden,true);button.click();
  assert.equal(u.acquisition.microphones.length,0);
  assert.match(u.last().setup.message,/tab|audio/i);
  const stream={getAudioTracks:()=>[{readyState:'live'}]};
  u.control.camera(false);u.control.camera(true,stream);
  assert.equal(button.hidden,false);assert.equal(u.acquisition.microphones.length,0);
  button.click();assert.deepEqual(u.acquisition.microphones,[stream]);
  assert.equal(u.acquisition.captions.length,0);
});

test('camera stop and source reset reject late caption batches without destroying stopped-session words',()=>{
  const u=studioHarness();u.control.source('camera');u.setTime(10);u.control.camera(true);
  const stream={getAudioTracks:()=>[{readyState:'live'}]};
  u.button('Enable microphone & captions').click();u.microphone('running','Microphone ready.',stream);
  u.button('Start live captions').click();u.captionStatus('running','Live captions running.');
  u.captionWords([{text:'Keep this quotation.',start:7,end:8,estimated:true}]);
  u.control.camera(false);
  assert.equal(u.last().liveActive,false);
  assert.equal(u.last().words[0].text,'Keep this quotation.');
  assert.match(u.last().setup.message,/stopped|start|off/i);
  const stoppedWords=copy(u.last().words);
  u.captionStatus('running','Late worker status.');
  u.captionWords([{text:'Late word.',start:9,end:10,estimated:true}]);
  assert.deepEqual(u.last().words,stoppedWords);
  u.control.source('clip');
  u.captionStatus('running','Stale status from the last source.');
  u.captionWords([{text:'Wrong source.',start:1,end:2,estimated:true}]);
  assert.equal(u.last().mode,'clip');assert.deepEqual(u.last().words,[]);
  const changes=u.updates.length;u.control.clear();
  u.captionWords([{text:'After clearing.',start:1,end:2,estimated:true}]);
  assert.equal(u.updates.length,changes,'Cleared sources cannot be restored by a queued caption result.');
  assert.equal(u.rafs.size,0);assert.ok(u.acquisition.micStops>0);assert.ok(u.acquisition.captionStops>0);
});
