// Shared, session-only instruments for Observation Lab and Video Analysis.
import {analyseAudio} from './video-signals.js';
import {analysePitch} from './studio-pitch.js';
import {createPitchMic} from './studio-mic.js';
import {transcribe,repeatedPhrases} from './studio-speech.js';
import {drawCloseups,drawManualCloseup} from './studio-face.js';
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

export function mountStudio({video,getTime,seek,mark,canMark}){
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
  const voice=make(side,'section','box');
  const vHead=header(voice,'Voice pitch');
  const sourceTag=make(vHead,'span','label');
  const meter=make(voice,'div','meter');
  const reading=make(meter,'strong','number','—');
  make(meter,'span','unit','Hz');
  const shift=make(meter,'span','delta','');
  const spark=canvas(meter,360,100,'Recent pitch trace');
  const vNote=make(voice,'p','hint');
  const micBtn=button(voice,'Enable live pitch',()=>{
    if(micOn)mic.stop();else if(mode==='camera'&&cameraOn)mic.start();
  });
  const lens=make(side,'section','box');
  const lHead=header(lens,'Close-ups');
  const manualBtn=button(lHead,'Manual zoom',()=>{
    manual=!manual;manualMode();drawManual();
  },'link');
  const windows=make(lens,'div','pair');
  const spot=label=>{
    const fig=make(windows,'figure','frame');
    const c=canvas(fig,360,150,label+' detail');
    make(fig,'figcaption','caption',label);
    return c;
  };
  const eyes=spot('Eyes'),mouth=spot('Mouth');
  const zoomBox=make(lens,'div','zoom');
  const nav=canvas(zoomBox,256,144,'Choose a point in this frame');
  const detail=canvas(zoomBox,360,202,'Enlarged section of the current frame');
  const zRow=make(lens,'div','row');
  const zLabel=make(zRow,'label','hint','Zoom ×3');
  const zoom=make(zRow,'input','slider');zoom.type='range';zoom.min='1';zoom.max='8';zoom.step='.5';zoom.value='3';zoom.id='studioZoom';zLabel.htmlFor=zoom.id;
  const lensNote=make(lens,'p','hint');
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
  let audio=null,load=null,asr=null,frame=0,active=-1,edited=false,manual=false,tracking=false;
  let cameraOn=false,micOn=false,x=.5,y=.5,lastDraw=-1,lastUpdate=-1;
  const mic=createPitchMic({
    getTime,onPoint(p){
      if(!cameraOn||mode!=='camera')return;
      points.push(p);
      if(points.length>4800)points.splice(0,600);
    },
    onStatus(state,msg){
      micOn=state==='starting'||state==='running';
      if(mode!=='camera')return;
      micBtn.textContent=micOn?(state==='starting'?'Cancel mic request':'Stop microphone'):'Enable live pitch';
      vNote.textContent=msg||'Microphone off.';
      sourceTag.textContent=state==='running'?'Live mic':'Mic off';
      if(!micOn){reading.textContent='—';shift.textContent='';}
    }
  });
  function plot(){
    timeline.set({duration,points,pauses,marks,repeats,live:mode==='camera'});
    timeline.tick(Math.min(duration,getTime()||0));
  }
  function manualMode(){
    manualBtn.setAttribute('aria-pressed',String(manual));
    manualBtn.textContent=manual?'Auto crops':'Manual zoom';
    windows.hidden=manual;zoomBox.hidden=zRow.hidden=!manual;
    lensNote.textContent=manual?'Pick a point on the left or use the arrow keys.':
      mode==='demo'?'Synthetic detail · linked to the diagram':
      tracking?'Tracking the current frame on this device.':'Start face tracking or use manual zoom.';
  }
  function moveZoom(a,b){
    x=Math.max(0,Math.min(1,a));y=Math.max(0,Math.min(1,b));drawManual();
  }
  nav.tabIndex=0;
  nav.addEventListener('pointerdown',e=>{
    const r=nav.getBoundingClientRect();
    moveZoom((e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height);
  });
  nav.addEventListener('keydown',e=>{
    const step={ArrowRight:[.04,0],ArrowLeft:[-.04,0],ArrowUp:[0,-.04],ArrowDown:[0,.04]}[e.key];
    if(step){e.preventDefault();moveZoom(x+step[0],y+step[1]);}
  });
  zoom.addEventListener('input',()=>{zLabel.textContent='Zoom ×'+zoom.value;drawManual();});
  function wipe(c){c.getContext('2d')?.clearRect(0,0,c.width,c.height);}
  function drawManual(){
    if(!manual)return;
    if(!drawManualCloseup(video,x,y,detail,Number(zoom.value))){wipe(nav);return;}
    const ctx=nav.getContext('2d');
    const w=video.videoWidth,h=video.videoHeight;
    const scale=Math.min(256/w,180/h);
    if(nav.width!==Math.round(w*scale)||nav.height!==Math.round(h*scale)){
      nav.width=Math.max(1,Math.round(w*scale));nav.height=Math.max(1,Math.round(h*scale));
    }
    ctx.drawImage(video,0,0,nav.width,nav.height);
    ctx.strokeStyle='#61e5d5';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x*nav.width,y*nav.height,9,0,Math.PI*2);ctx.stroke();
  }
  function face(landmarks){
    if(mode==='demo')return;
    const ok=drawCloseups(video,landmarks,eyes,mouth);
    if(ok!==tracking){tracking=ok;manualMode();}
  }
  function demoFrame(c){
    if(mode!=='demo')return;
    eyes.getContext('2d')?.drawImage(c,211,170,288,120,0,0,360,150);
    mouth.getContext('2d')?.drawImage(c,259,305,192,80,0,0,360,150);
  }
  function setWords(next){
    words=next;active=-1;
    repeats=repeatedPhrases(words);
    wordBox.replaceChildren();repeatsBox.replaceChildren();
    wordBox.hidden=!words.length;edit.textContent=words.length?'Edit words':'Enter words';
    for(const word of words){
      const link=button(wordBox,word.text,()=>seek(word.start),'word');
      link.title='Go to '+word.start.toFixed(1)+' seconds';
      wordBox.append(document.createTextNode(' '));
    }
    for(const entry of repeats){
      const el=button(repeatsBox,'“'+entry.text+'” ×'+entry.count,()=>seek(entry.start),'repeat');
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
    try{
      const next=await transcribe(audio,{signal:job.signal,onProgress:message=>{if(job===asr)speechNote.textContent=message;}});
      if(asr!==job)return;
      edited=false;setWords(next);
      speechNote.textContent=next.length?'English · '+(next.some(w=>w.estimated)?'estimated timings. ':'')+'Check the words against playback.':'No words recognised. Check the audio or enter words.';
    }catch(error){
      if(job===asr)speechNote.textContent=job.signal.aborted?'Transcription cancelled.':error.message;
    }finally{
      if(job===asr){start.textContent=words.length?'Transcribe again':'Transcribe in English';edit.disabled=false;asr=null;}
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
    ctx.stroke();ctx.fillStyle='#d6e7f1';ctx.fillRect((t-from)*60,0,2,100);
  }
  function tick(t){
    if(!mode||!Number.isFinite(t))return;
    if(mode==='camera'&&(t<lastUpdate||t-lastUpdate>=.5)){
      lastUpdate=t;duration=Math.max(10,Math.ceil(t/10)*10+1);median=medianPitch(points);plot();
      if(micOn&&median)vNote.textContent='Live median '+Math.round(median)+' Hz · no audio saved';
    }
    timeline.tick(t);
    if(Math.abs(lastDraw-t)<.035&&t>0)return;
    lastDraw=t;drawPitch(t);drawManual();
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
  video.addEventListener('seeking',()=>{face(null);wipe(nav);wipe(detail);lastDraw=-1;});
  function clear(){
    load?.abort();asr?.abort();load=asr=null;
    cameraOn=false;mic.stop();micOn=false;mode='';
    cancelAnimationFrame(frame);frame=0;
    duration=0;lastDraw=lastUpdate=-1;
    points=[];pauses=[];marks=[];repeats=[];words=[];median=audio=null;active=-1;
    draft.value='';editbox.hidden=true;edit.disabled=false;edited=false;
    wordBox.replaceChildren();repeatsBox.replaceChildren();wordBox.hidden=repeatsBox.hidden=true;
    manual=tracking=false;x=y=.5;zoom.value='3';zLabel.textContent='Zoom ×3';
    for(const c of [nav,detail,eyes,mouth,spark])wipe(c);
    for(const el of [sourceTag,shift,vNote,speechNote,lensNote])el.textContent='';
    reading.textContent='—';timeline.clear();
  }
  function source(kind){
    clear();mode=kind;manualMode();start.disabled=true;
    micBtn.hidden=true;manualBtn.hidden=true;start.hidden=edit.hidden=true;
    talk.hidden=false;start.textContent='Transcribe in English';edit.textContent='Enter words';
    if(mode==='demo'){
      const demo=demoSignals();points=demo.points;pauses=demo.pauses;duration=18;median=medianPitch(points);
      sourceTag.textContent='Simulated';vNote.textContent='Demo median '+median+' Hz · change from median';
      speechNote.textContent='Scripted example · select a word to jump';
      setWords(demo.words);
    }else if(mode==='camera'){
      duration=10;sourceTag.textContent='Mic off';vNote.textContent='Start the camera, then opt into live pitch.';
      speechNote.textContent='Live practice is never recorded. To transcribe a conversation, choose a recorded clip.';
    }else{
      sourceTag.textContent='Local';vNote.textContent='Choose a clip to see pitch during playback.';
      speechNote.textContent='Select a clip with speech to check repeated words and phrases.';
    }
    plot();
  }
  function camera(on){
    if(mode!=='camera')return;
    cameraOn=on;micBtn.hidden=!on;manualBtn.hidden=!on;
    if(!on){
      mic.stop();manual=false;face(null);manualMode();wipe(nav);wipe(detail);
      vNote.textContent='Microphone off. Start your camera to enable pitch.';cancelAnimationFrame(frame);
    }else{
      vNote.textContent='Optional microphone · local pitch only. No recording.';animate();
    }
    plot();
  }
  async function clip(file,seconds,decoded){
    source('clip');duration=seconds;manualBtn.hidden=edit.hidden=start.hidden=false;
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
    }
  }
  return {source,camera,clip,tick,face,demoFrame,clear,
    hasEdits:()=>edited||hasDraft(),
    marks:next=>{marks=next;if(mode)plot();}};
}
