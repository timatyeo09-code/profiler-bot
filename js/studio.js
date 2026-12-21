import {mountDisplay} from './live-display.js';
import {mountConversationReview} from './conversation-review.js';
import {createLiveCaptions} from './live-captions.js';
import {findLivePauses,wordKind} from './live-events.js';
// Shared, session-only instruments for Observation Lab and Video Analysis.
import {analyseAudio} from './video-signals.js';
import {analysePitch} from './studio-pitch.js';
import {createPitchMic} from './studio-mic.js';
import {transcribe,repeatedPhrases} from './studio-speech.js';
import {mountLens} from './studio-lens.js';
import {drawDot} from './studio-trace.js';
import {mountTimeline} from './studio-timeline.js';

export function distributeWords(str,start,end){
  const parts=str.trim().split(/\s+/).filter(Boolean);
  if(!parts.length)return [];
  const step=(end-start)/parts.length;
  return parts.map((text,i)=>({text,start:start+step*i,end:start+step*(i+1),estimated:true}));
}

export function demoSignals(){
  const words=[
    ...distributeWords('I will get it finished',.45,3.25),
    ...distributeWords('by Friday.',3.45,4.9),
    ...distributeWords('I’ll try.',6.6,7.85),
    ...distributeWords('I’ll try to make it work.',8.2,11.1),
    ...distributeWords('It depends on when the figures arrive.',12.4,17.7)
  ];
  const pauses=[{start:4.9,end:6.6},{start:11.1,end:12.4}];
  const points=Array.from({length:360},(_,i)=>{
    const t=i/20, speech=t>.45&&t<17.7&&!pauses.some(p=>t>=p.start&&t<p.end);
    const hz=speech?Math.round(144+19*Math.sin(2.6*t)+8*Math.cos(13*t)+((t>=6.6&&t<8)?65:0)):null;
    return {time:t,hz,level:speech?Math.abs(.45+.22*Math.sin(t*15)+.18*Math.cos(t*41)+.14*Math.sin(t*7)):0};
  });
  return {words,pauses,points};
}

export function pointAt(items,t){
  let a=0,b=items.length;
  while(a<b){const m=(a+b)>>>1;if(items[m].time<=t)a=m+1;else b=m;}
  const p=items[a-1];
  return p&&t-p.time<.16?p:null;
}
function medianPitch(points){
  const nums=points.map(p=>p.hz).filter(Number.isFinite).sort((a,b)=>a-b);
  return nums.length?nums[Math.floor(nums.length/2)]:null;
}

export function mountStudio({video,getTime,seek,mark,canMark,toggle,playing,demoAt,onReviewChange}){
  const side=document.getElementById('studioSide'), rack=document.getElementById('studioTimeline');
  const make=(parent,tag,cls,text='')=>{
    const el=document.createElement(tag);el.className='ins-'+cls;
    if(text)el.textContent=text;
    parent.append(el);return el;
  };
  const button=(parent,label,action,cls='btn')=>{
    const el=make(parent,'button',cls,label);el.type='button';el.addEventListener('click',action);return el;
  };
  const canvas=(parent,w,h,alt)=>{
    const el=make(parent,'canvas','crop');el.width=w;el.height=h;el.setAttribute('aria-label',alt);return el;
  };
  const header=(parent,label)=>{
    const bar=make(parent,'div','row');make(bar,'h3','title',label);return bar;
  };
  const assign=(el,value)=>{if(el.textContent!==value)el.textContent=value;};
  const lens=mountLens({video,getTime,seek,toggle,playing,demoAt,side,make,button,canvas,header});
  const display=mountDisplay({video,getTime,seek,onReviewMoment:(time,key)=>conversation.selectMoment(time,key)});
  const conversation=mountConversationReview({parent:document.getElementById('conversationReview'),seek,getTime,onChange:onReviewChange});
  const voice=make(side,'section','box');
  const vHead=header(voice,'Voice pitch');
  const sourceTag=make(vHead,'span','label');
  const meter=make(voice,'div','meter');
  const reading=make(meter,'strong','number','—');
  make(meter,'span','unit','Hz');
  const shift=make(meter,'span','delta','');
  const spark=canvas(meter,360,100,'Recent pitch trace');
  const vNote=make(voice,'p','hint');
  const micBtn=button(voice,'Enable microphone & captions',()=>{
    if(micOn)mic.stop();
    else if(mode==='camera'&&cameraOn){
      if(!shared)mic.start();
      else if(tabAudio?.getAudioTracks().some(t=>t.readyState==='live'))mic.start(tabAudio);
    }
  });
  const talk=make(side,'section','box');
  const tHead=header(talk,'Transcript');
  const transcriptText=()=>words.map(w=>w.text).join(' ');
  const hasDraft=()=>!editbox.hidden&&draft.value!==transcriptText();
  const closeEditor=()=>{
    editbox.hidden=true;draft.value='';edit.textContent=words.length?'Edit words':'Enter words';
  };
  const edit=button(tHead,'Enter words',()=>{
    if(!editbox.hidden){
      if(!hasDraft()||window.confirm('Discard your changes to the words?'))closeEditor();
      return;
    }
    draft.value=transcriptText();editbox.hidden=false;edit.textContent='Cancel edit';draft.focus();
  },'link');
  const start=button(talk,'Transcribe in English',requestTranscript);
  const speechNote=make(talk,'p','hint');speechNote.setAttribute('role','status');
  const liveBtn=button(talk,'Start live captions',()=>{
    if(captionOn){captioning.stop();return;}
    if(mode==='camera'&&activeStream&&cameraOn)captioning.start(activeStream);
  });
  const wordBox=make(talk,'div','words');wordBox.setAttribute('aria-label','Select a word to seek');
  const repeatsBox=make(talk,'div','repeats');
  const editbox=make(talk,'div','editor');
  const draft=make(editbox,'textarea','draft');draft.rows=4;draft.maxLength=8000;draft.setAttribute('aria-label','Correct or paste a transcript');draft.placeholder='Type or paste the words spoken in this clip.';
  make(editbox,'p','hint','Matching word counts retain existing timings. Otherwise the words are spaced evenly across the clip.');
  button(editbox,'Apply words',()=>{
    const fresh=distributeWords(draft.value,0,duration);
    if(fresh.length===words.length)fresh.forEach((w,i)=>{w.start=words[i].start;w.end=words[i].end;w.estimated=words[i].estimated;});
    setWords(fresh);edited=true;closeEditor();
    speechNote.textContent='Manual transcript · '+(words.some(w=>w.estimated)?'approximate timings':'check timings against playback');
  });
  const timeline=mountTimeline(rack,{seek,mark,canMark});
  let mode='',duration=0,points=[],pauses=[],marks=[],repeats=[],words=[],median=null;
  let audio=null,load=null,asr=null,frame=0,active=-1,edited=false;
  let cameraOn=false,micOn=false,lastDraw=-1,lastUpdate=-1,sessionStart=0;
  let shared=false,tabAudio=null,captionOn=false,activeStream=null;
  let micState='off',captionState='idle';
  const captionHint='Optional English captions · first download ≈65 MB. Audio is processed locally with a short delay.';
  const captioning=createLiveCaptions({
    getTime,
    onWords(batch){
      if(!captionOn||!cameraOn||mode!=='camera'||!batch.length)return;
      setWords([...words,...batch].slice(-1000));
    },
    onStatus(state,msg){
      captionState=state;
      captionOn=state==='starting'||state==='running';
      if(mode!=='camera')return;
      liveBtn.textContent=captionOn?(state==='starting'?'Cancel captions':'Stop captions'):'Start live captions';
      speechNote.textContent=msg;
      updateConversation();
    }
  });
  const mic=createPitchMic({
    getTime,onPoint(p){
      if(!cameraOn||mode!=='camera')return;
      points.push(p);
      if(points.length>4800)points.splice(0,600);
    },
    onStatus(state,msg,stream){
      micState=state;
      micOn=state==='starting'||state==='running';
      if(mode!=='camera')return;
      activeStream=state==='running'?stream:null;
      liveBtn.hidden=!activeStream;
      if(!activeStream)captioning.stop();
      speechNote.textContent=activeStream?captionHint:(shared?'Enable tab audio & captions, then choose Start live captions.':'Enable microphone & captions, then choose Start live captions.');
      micBtn.textContent=shared?(micOn?'Stop tab audio':'Enable tab audio & captions'):micOn?(state==='starting'?'Cancel mic request':'Stop microphone'):'Enable microphone & captions';
      vNote.textContent=shared&&!micOn?'Tab pitch off.':msg||'Microphone off.';
      sourceTag.textContent=shared?(micOn?'Tab audio':'Tab pitch off'):(state==='running'?'Live mic':'Mic off');
      if(!micOn){reading.textContent='—';shift.textContent='';}
      updateConversation();
    }
  });
  function setupMessage(){
    if(mode==='demo')return 'Scripted source ready. Search the words, choose A and B, then save your review.';
    if(mode==='clip'){
      if(!duration)return 'Choose a recorded clip above. Then transcribe it or enter the words yourself.';
      if(asr)return 'Transcribing English on this device. You can cancel in the Transcript panel.';
      if(words.length)return 'Transcript ready. Check the words against playback, then select two statements.';
      if(start.hidden)return 'No readable audio. Enter the spoken words and times manually to review this clip.';
      if(!audio)return 'Preparing the clip audio. Manual statement entry is already available.';
      return 'Clip ready. Choose Transcribe in English in the Transcript panel, or enter statements manually.';
    }
    if(mode==='camera'){
      if(!cameraOn)return getTime()>0?'Live session stopped. Your saved comparisons remain here; live video was not recorded.':'Start your camera or shared call above. Audio and captions are optional.';
      if(captionState==='starting')return 'Loading local English captions. Keep this tab visible; the first download can take a moment.';
      if(captionState==='running')return 'Live captions running. Words arrive with a short delay; check them before saving.';
      if(micState==='starting')return 'Waiting for audio access. Use Cancel mic request if you change your mind.';
      if(activeStream)return 'Audio ready. Choose Start live captions in the Transcript panel to collect words.';
      if(shared&&!tabAudio?.getAudioTracks().some(track=>track.readyState==='live'))return 'Shared video only. For captions, share a browser tab and include its audio, or enter statements manually.';
      return shared?'Shared call ready. Choose Enable tab audio & captions, then Start live captions.':'Camera ready. Choose Enable microphone & captions, then Start live captions.';
    }
    return '';
  }
  function updateConversation(){
    if(!mode)return;
    conversation.update({mode,duration:mode==='camera'?Math.max(0,getTime()||0):duration,words,marks,pauses,liveActive:cameraOn,shared,setup:{message:setupMessage()}});
  }
  function plot(){
    if(mode==='camera')pauses=findLivePauses(points);
    const activeMarks=mode==='camera'?marks.filter(mark=>mark.time>=sessionStart):marks;
    display.update({marks:activeMarks,words,points,pauses,repeats,median,live:mode==='camera'});
    timeline.set({duration,points,pauses,marks,repeats,live:mode==='camera'});
    timeline.tick(Math.min(duration,getTime()||0));
    updateConversation();
  }
  function wipe(c){c.getContext('2d')?.clearRect(0,0,c.width,c.height);}
  function setWords(next){
    words=next;active=-1;
    repeats=repeatedPhrases(words);
    wordBox.replaceChildren();repeatsBox.replaceChildren();
    wordBox.hidden=!words.length;edit.textContent=words.length?'Edit words':'Enter words';
    for(const word of words){
      const link=mode==='camera'?make(wordBox,'span','word',word.text):button(wordBox,word.text,()=>seek(word.start),'word');
      const type=wordKind(word,words,repeats);
      link.dataset.kind=type;
      link.title=(type?type+' · ':'')+(mode==='camera'?'Approx. ':'Go to ')+word.start.toFixed(1)+' seconds';
      wordBox.append(document.createTextNode(' '));
    }
    if(mode==='camera')wordBox.scrollTop=wordBox.scrollHeight;
    for(const entry of repeats){
      const el=button(repeatsBox,'“'+entry.text+'” ×'+entry.count,()=>seek(entry.start),'repeat');
      if(mode==='camera')el.disabled=true;
      el.title='Repeated phrase · '+entry.start.toFixed(1)+'s';
    }
    if(words.length&&!repeats.length)make(repeatsBox,'span','hint','No nearby repeats found.');
    repeatsBox.hidden=!words.length;lastDraw=-1;plot();tick(getTime());
  }
  async function requestTranscript(){
    if(asr){asr.abort();return;}
    if(!audio||mode!=='clip')return;
    if((edited||hasDraft())&&!window.confirm('Replace your current transcript with a new one?'))return;
    closeEditor();edit.disabled=true;
    const job=new AbortController();asr=job;
    start.textContent='Cancel transcription';
    updateConversation();
    try{
      const next=await transcribe(audio,{signal:job.signal,onProgress:message=>{if(job===asr)speechNote.textContent=message;}});
      if(asr!==job)return;
      edited=false;setWords(next);
      speechNote.textContent=next.length?'English · '+(next.some(w=>w.estimated)?'estimated timings. ':'')+'Check the words against playback.':'No words recognised. Check the audio or enter words.';
    }catch(error){
      if(job===asr)speechNote.textContent=job.signal.aborted?'Transcription cancelled.':error.message;
    }finally{
      if(job===asr){start.textContent=words.length?'Transcribe again':'Transcribe in English';edit.disabled=false;asr=null;updateConversation();}
    }
  }
  function drawPitch(t){
    const current=pointAt(points,t)?.hz;
    const visible=mode!=='camera'||micOn;
    assign(reading,current&&visible?String(Math.round(current)):'—');
    const delta=median&&current?Math.round(100*(current/median-1)):null;
    assign(shift,visible&&delta!==null?(delta>0?'+':'')+delta+'%':'');
    const ctx=spark.getContext('2d');if(!ctx)return;
    ctx.clearRect(0,0,360,100);
    const from=Math.max(0,Math.min(t-3,Math.max(0,duration-6)));
    let pen=false,prev=-1;
    ctx.strokeStyle='#ffbe78';ctx.lineWidth=3;ctx.lineJoin='round';ctx.beginPath();
    for(const p of points){
      if(p.time<from)continue;if(p.time>from+6)break;
      if(p.hz===null){pen=false;continue;}
      const a=(p.time-from)*60,b=92-84*Math.log2(p.hz/60)/Math.log2(500/60);
      if(pen&&p.time-prev<=.16)ctx.lineTo(a,b);else ctx.moveTo(a,b);
      prev=p.time;pen=true;
    }
    ctx.stroke();
    const cursor=Math.min(358,Math.max(1,(t-from)*60));
    ctx.fillStyle='#eefaff88';ctx.fillRect(cursor,0,2,100);
    if(current&&visible)drawDot(ctx,cursor,92-84*Math.log2(current/60)/Math.log2(500/60),'#ffcd91');
  }
  function tick(t){
    if(!mode||!Number.isFinite(t))return;
    if(mode==='camera'&&(t<lastUpdate||t-lastUpdate>=.5)){
      lastUpdate=t;duration=Math.max(10,Math.ceil(t/10)*10+1);median=medianPitch(points);plot();
      if(micOn&&median)vNote.textContent='Live median '+Math.round(median)+' Hz · no audio saved';
    }
    timeline.tick(t);
    if(Math.abs(lastDraw-t)<.035&&t>0&&t!==duration&&playing())return;
    lastDraw=t;drawPitch(t);lens.tick(t);display.tick(t);
    if(!words.length)return;
    const next=words.findIndex(w=>w.start<=t&&w.end>t);
    if(active===next)return;
    wordBox.children[active]?.removeAttribute('aria-current');
    active=next;const el=wordBox.children[active];
    if(el){
      el.setAttribute('aria-current','true');
      if(el.offsetTop<wordBox.scrollTop||el.offsetTop+el.offsetHeight>wordBox.scrollTop+wordBox.clientHeight)wordBox.scrollTop=el.offsetTop-10;
    }
  }
  function animate(){
    cancelAnimationFrame(frame);frame=0;
    if(mode==='clip'||mode==='camera'){
      tick(getTime());
      if(!video.paused||cameraOn)frame=requestAnimationFrame(animate);
    }
  }
  for(const name of ['playing','pause','timeupdate'])video.addEventListener(name,animate);
  for(const name of ['seeked','loadeddata'])video.addEventListener(name,()=>{lastDraw=-1;animate();});
  video.addEventListener('seeking',()=>{lastDraw=-1;});
  function clear(){
    load?.abort();asr?.abort();load=asr=null;
    cameraOn=false;captioning.stop();mic.stop();micOn=false;mode='';tabAudio=activeStream=null;shared=false;
    display.clear();liveBtn.hidden=true;micBtn.textContent='Enable microphone & captions';micState='off';captionState='idle';
    cancelAnimationFrame(frame);frame=0;
    duration=0;lastDraw=lastUpdate=-1;
    points=[];pauses=[];marks=[];repeats=[];words=[];median=audio=null;active=-1;
    draft.value='';editbox.hidden=true;edit.disabled=false;edited=false;
    wordBox.replaceChildren();repeatsBox.replaceChildren();wordBox.hidden=repeatsBox.hidden=true;
    lens.clear();wipe(spark);
    for(const el of [sourceTag,shift,vNote,speechNote])el.textContent='';
    reading.textContent='—';timeline.clear();conversation.clear();
  }
  function source(kind,options={}){
    clear();mode=kind;shared=!!options.shared;lens.source(kind);start.disabled=true;
    display.source(mode,mode==='demo');
    micBtn.hidden=true;start.hidden=edit.hidden=true;
    talk.hidden=false;start.textContent='Transcribe in English';edit.textContent='Enter words';
    if(mode==='demo'){
      const demo=demoSignals();points=demo.points;pauses=demo.pauses;duration=18;median=medianPitch(points);
      sourceTag.textContent='Simulated';vNote.textContent='Demo median '+median+' Hz · change from median';
      speechNote.textContent='Scripted example · select a word to jump';
      setWords(demo.words);
    }else if(mode==='camera'){
      duration=10;sourceTag.textContent=shared?'Tab audio off':'Mic off';
      vNote.textContent=shared?'Select tab audio in both the Lab and the browser picker.':'Start the camera, then optionally enable microphone & captions.';
      speechNote.textContent='Live captions are optional and use a local speech model. No recording is saved.';
    }else{
      sourceTag.textContent='Local';vNote.textContent='Choose a clip to see pitch during playback.';
      speechNote.textContent='Select a clip with speech to check repeated words and phrases.';
    }
    plot();
  }
  function camera(on,borrowed=null){
    if(mode!=='camera')return;
    cameraOn=on;micBtn.hidden=!on;lens.available(on);display.ready(on);
    tabAudio=shared&&on?borrowed:null;
    if(!on){
      captioning.stop();mic.stop();activeStream=null;liveBtn.hidden=true;
      sourceTag.textContent=shared?'Tab audio off':'Mic off';
      vNote.textContent='Live audio stopped.';speechNote.textContent='Live captions stopped. Clear the session to remove any words.';cancelAnimationFrame(frame);
    }else{
      // Start each source with a fresh speech history. Do not correlate between two different feeds.
      sessionStart=getTime();points=[];pauses=[];median=null;lastUpdate=-1;setWords([]);
      if(shared){
        const hasAudio=!!tabAudio?.getAudioTracks().some(t=>t.readyState==='live');
        micBtn.hidden=!hasAudio;micBtn.textContent='Enable tab audio & captions';
        vNote.textContent=hasAudio?'Tab audio available. Enable audio here for pitch and optional captions.':'Video only. Share a browser tab with audio for pitch and captions.';
        speechNote.textContent=hasAudio?'Enable tab audio & captions, then Start live captions.':'No tab audio available.';
      }else{
        vNote.textContent='Optional microphone · no recording.';
        speechNote.textContent='Enable microphone & captions, then Start live captions.';
      }
      animate();
    }
    plot();
  }
  async function clip(file,seconds,decoded){
    source('clip');display.ready(true);duration=seconds;lens.available(true);edit.hidden=start.hidden=false;
    vNote.textContent='Measuring audio on this device…';
    speechNote.textContent='Optional local model · first download ≈65 MB from jsDelivr and Hugging Face. Audio stays here.';
    const job=new AbortController();load=job;plot();
    try{
      const data=await (decoded??analyseAudio(file,{signal:job.signal,includeSamples:true}));
      if(load!==job)return;
      audio=data.samples;pauses=data.pauses;start.disabled=!audio;plot();
      const result=await analysePitch(audio,{signal:job.signal});
      if(load!==job)return;
      points=result.points;median=result.median;
      vNote.textContent=median?'Clip median '+Math.round(median)+' Hz · change from median':'No stable pitch. Try a clearer recording.';
      lastDraw=-1;plot();tick(getTime());
    }catch{
      if(job!==load)return;
      vNote.textContent='No usable pitch track. You can still review the picture.';
      if(!audio){speechNote.textContent='No readable audio. Enter words for approximate timings.';start.hidden=true;}
      updateConversation();
    }
  }
  return {source,camera,clip,tick,face:lens.face,stopLens:lens.stop,demoFrame:lens.demoFrame,showDemo:lens.showDemo,clear,
    hasEdits:()=>edited||hasDraft()||conversation.hasEdits(),
    review:()=>conversation.exportSnapshot(),
    marks:next=>{marks=next;if(mode)plot();}};
}
