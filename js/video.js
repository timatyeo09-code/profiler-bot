import {drawSam, samContext, samDuration, samReview, samCue, samQuestions} from './video-sam.js';
import {analyseAudio, sampleTimes} from './video-signals.js';
import {startFaceTracking} from './video-face.js';
import {mountStudio} from './studio.js';
import {exportConversationMarkdown,hasConversationContent} from './conversation-core.js';
import {tags, nameOf, observations, stamp, eventLine, localReview, reviewContext} from './video-core.js';

const $ = id => document.getElementById(id);
const text = (id,value) => { $(id).textContent=value; };
const show = (id,visible) => { $(id).hidden=!visible; };
const field = id => $(id).value.trim();
const element = (type,content) => {
  const el=document.createElement(type);
  if(content!==undefined) el.textContent=content;
  return el;
};
const training=new URLSearchParams(location.search).get('mode')==='training';
const video=document.querySelector('video#clip');
if (!(video instanceof HTMLVideoElement)) throw new Error('The local video player is unavailable.');
const mode=training?'training':'review';
$(mode+'Mode').setAttribute('aria-current','page');
text('intro', training
  ? 'Play Sam’s case or choose a video. Mark three observations, check an assumption and write a question. Save your first attempt to reveal the review and any clip measurements.'
  : 'Choose a video to review face movements, speech and two selected statements together. Conversation Review helps you check the words, consider context and decide what to ask next. Or practise with Sam below.');
for(const [code,name] of Object.entries(tags)) $('bte').append(new Option(code+' · '+name,code));
text('scriptText',samContext);
let source, round, tracker, preview, request;
let raf, last, cue, position=0, playing=false;
const getTime=()=>source.sam ? position : video.currentTime;
const independent=()=>training && !round.locked;
const studio=mountStudio({
  video,toggle,playing:()=>!video.paused,
  getTime:()=>video.currentTime||0,
  seek:t=>{pause();seek(t);},
  // Training observations are fixed once the review tools are revealed.
  mark:training?undefined:t=>{
    pause();seek(t);
    $('entry').scrollIntoView({block:'center'});
    $('note').focus({preventScroll:true});
  }
});
const dirty=()=>studio.hasEdits() || round.events.some(e=>!e.supplied) || round.ai || ['assumption','firstQuestion','note','revised','why'].some(field);
const permission=()=>!dirty() || confirm('Clear this round, its transcript edits, notes and any report? Copy your edits and download your report first if you want to keep them.');
for(const a of document.querySelectorAll('header a')) a.addEventListener('click',e=>{
  if(!e.ctrlKey && !e.metaKey && !permission()) e.preventDefault();
});
const account=BILAuth.init().catch(()=>({mode:'anonymous',accountUnavailable:true}));
account.then(data=>{
  if(data.mode==='authenticated') text('account','AI review is available through your Behaviour Engine account.');
  else if(data.mode==='legacy') text('account','AI review requires a BIL access code. Local review works without one.');
  else {
    const a=$('signin');
    show('accessHint',true);
    a.href='/login.html?next='+encodeURIComponent('/#'+(training?'training':'video'));
    a.target='_top';
    a.onclick=e=>{if(!permission())e.preventDefault();};
    text('account','You can preview the stills now. Sign in before a new round to generate an AI review.');
  }
});

function drawTime() {
  const t=getTime();
  if(source.sam && cue!==samCue(t)) {
    cue=samCue(t);
    drawSam($('sam').getContext('2d'),t);
    text('spoken',cue);
  }
  $('seek').value=t;
  $('seek').setAttribute('aria-valuetext',stamp(t));
  $('seek').style.setProperty('--played',100*t/source.duration+'%');
  text('now',stamp(t));
  text('markTime',stamp(t));
}
function playState(on) {
  playing=on;
  text('play',on?'Ⅱ':'▶');
  $('play').setAttribute('aria-label',on?'Pause':'Play');
  cancelAnimationFrame(raf);
  if(on) { last=performance.now(); raf=requestAnimationFrame(tick); }
  else drawTime();
}
function pause() {
  video.pause();
  playState(false);
}
function seek(t) {
  const time=Math.max(0,Math.min(t,source.duration));
  if(source.sam) position=time;
  else video.currentTime=time;
  drawTime();
}
function tick(now) {
  if(!playing) return;
  if(source.sam) position=Math.min(source.duration, position+(now-last)*Number($('speed').value)/1000);
  last=now;
  drawTime();
  if(source.sam && position>=source.duration) return pause();
  raf=requestAnimationFrame(tick);
}
async function toggle() {
  if(playing) return pause();
  if(getTime()>=source.duration-.01) seek(0);
  if(!source.sam) {
    const current=source;
    try { await video.play(); }
    catch { if(current===source) text('fileStatus','Playback failed. Try a supported MP4 or WebM clip.'); }
    return;
  }
  playState(true);
}
video.onplaying=()=>{if(!source.sam && !video.paused) playState(true);};
video.onpause=video.onended=()=>{if(!source.sam && video.paused) playState(false);};
video.onseeked=()=>{if(!source.sam)drawTime();};
video.onerror=()=>{if(!source.sam && video.hasAttribute('src')) text('fileStatus','The browser could not play this video. Try another clip.');};
$('play').onclick=$('stage').onclick=toggle;
$('seek').oninput=()=>seek(+$('seek').value);
$('prev').onclick=()=>{pause();seek(getTime()-1);};
$('forward').onclick=()=>{pause();seek(getTime()+1);};
$('speed').onchange=()=>{video.playbackRate=+$('speed').value;};
$('mute').onclick=()=>{video.muted=!video.muted;text('mute',video.muted?'Unmute':'Mute');};
function jump(time) {
  const button=element('button',stamp(time));
  button.className='stamp';
  button.setAttribute('aria-label','Replay from '+stamp(time));
  button.onclick=()=>{
    pause();seek(time);
    $('stage').scrollIntoView({block:'center'});
    $('play').focus({preventScroll:true});
  };
  return button;
}
function waveform() {
  const ctx=$('wave').getContext('2d'), wave=source.audio?.wave || [];
  ctx.clearRect(0,0,960,68);
  ctx.fillStyle='#336785';
  if(!independent()) wave.forEach((level,i)=>{
    const h=level*62;
    ctx.fillRect(i*960/wave.length,34-h/2,2.5,h);
  });
}
function drawResults() {
  if(independent()) return;
  const notes=round.events.filter(e=>!e.supplied).map(eventLine);
  if(training) notes.push('Assumption to check\n'+field('assumption'),'First question\n'+field('firstQuestion'));
  text('myHeading',training?'Your first attempt':'Your observations');
  text('myRead',notes.length?notes.join('\n\n'):'Add timed observations as you watch. Keep interpretation separate.');
  const signals=$('signals');
  signals.replaceChildren();
  round.points=localReview(round.events,source.audio?.pauses||[],Array.from(round.samples.values()),source.duration);
  if(!source.sam && source.analysis) {
    const manual=round.events.map(e=>({time:e.time,label:nameOf(e.kind)+' · '+e.label}));
    const measured=round.points.filter(p=>p.kind==='mouth'||p.kind==='eyes');
    studio.marks([...manual,...measured].sort((a,b)=>a.time-b.time));
  }
  for(const p of round.points) {
    const row=element('p');
    if(p.time!==undefined) row.append(jump(p.time));
    row.append(p.label);
    signals.append(row);
  }
  if(source.audioMessage) signals.append(element('p',source.audioMessage));
  text('origin',round.ai?.earlier?'AI review predates your latest edits':round.ai?'AI review · Check against source':'On device');
  text('otherHeading',round.ai?'Behaviour Engine · AI review':source.sam?'Sam · Worked example':'Replay and check');
  text('otherRead',round.ai?.result || (source.sam ? samReview :
    'Replay the reference section and the moment after a question. Which words or actions changed?\n\nCheck two possibilities. Was the question narrower? Did the setting or camera angle change?\n\nTry asking “What was happening for you at that point?”'));
  show('worked',source.sam && !!round.ai);
  text('workedText',source.sam && round.ai ? samReview : '');
}
function render() {
  const count=observations(round.events).length;
  text('count',count+(count===1?' observation':' observations'));
  text('progress',training?Math.min(3,count)+' of 3 marked':'');
  text('task',independent()?'Think first':training?'First attempt saved':'Your observations');
  show('attempt',training);
  show('entry',!round.locked);
  show('lock',independent());
  $('assumption').readOnly=$('firstQuestion').readOnly=round.locked;
  show('reviewTools',!independent());
  show('locked',round.locked);
  show('tracking',!source.sam && !independent());
  const showStudio=!source.sam && !independent();
  $('workspace').classList.toggle('with-studio',showStudio);
  show('studioSide',showStudio);show('studioTimeline',showStudio);show('conversationReview',showStudio);
  if(showStudio && !source.analysis) beginAnalysis();
  show('findings',!independent());
  show('empty',!round.events.length);
  $('timeline').replaceChildren();
  $('ticks').replaceChildren();
  for(const e of round.events) {
    const tick=element('i');
    tick.style.left=100*e.time/source.duration+'%';
    $('ticks').append(tick);
    const row=element('li'), detail=element('span');
    detail.append(element('strong',nameOf(e.kind)+(e.supplied?' · Script':'')), e.label);
    row.append(jump(e.time),detail);
    if(!round.locked && !e.supplied) {
      const remove=element('button','×');
      remove.className='remove';
      remove.setAttribute('aria-label','Remove '+nameOf(e.kind)+' at '+stamp(e.time));
      remove.onclick=()=>{round.events=round.events.filter(item=>item!==e); changed();};
      row.append(remove);
    }
    $('timeline').append(row);
  }
  waveform();
  drawResults();
}
function changed() {
  closePreview();
  if(round.ai) round.ai.earlier=true;
  text('saved','');
  render();
}
function updateKind() {
  const kind=field('kind');
  text('noteLabel',({question:'What was asked?',reply:'First words of the reply (optional)',baseline:'What can you compare later?'})[kind]||'What did you see or hear?');
  $('note').required=kind!=='reply';
  $('note').placeholder=kind==='reply'?'Mark the first sound of the answer.':'Describe the action or quote the exact words.';
}
$('kind').onchange=()=>{pause();updateKind();};
$('note').onfocus=()=>pause();
$('entry').onsubmit=e=>{
  e.preventDefault();
  if(round.locked) return;
  pause();
  const kind=field('kind'), time=getTime();
  const label=field('note')||(kind==='reply'?'Reply begins':'');
  const error=msg=>text('noteError',msg);
  if(!label) return error('Add a short description first.');
  if(round.events.length>=64) return error('The timeline is full. Remove an earlier mark to add a new one.');
  if(kind==='baseline' && round.events.some(e=>e.kind==='baseline')) return error('Remove your existing reference before marking a new one.');
  if(kind==='baseline' && source.duration-time<1) return error('Choose an earlier reference with at least one second remaining.');
  if(kind==='reply') {
    const preceding=round.events.filter(e=>['reply','question'].includes(e.kind) && e.time<=time).at(-1);
    if(preceding?.kind!=='question'||preceding.time>=time) return error('Mark the question end first, then move to the start of its reply.');
  }
  if(round.events.some(e=>e.kind===kind && e.label===label && Math.abs(time-e.time)<.1)) return error('This moment is already on your timeline.');
  round.events.push({time,kind,label});
  round.events.sort((a,b)=>a.time-b.time);
  $('entry').reset(); updateKind();
  text('lockError','');error('');
  changed();
};
$('lock').onclick=()=>{
  if(!independent()) return;
  const missing=observations(round.events).length<3?'Mark three observations first.':field('note')?'Add or clear your unmarked note first.':!field('assumption')?'Write one assumption to check.':!field('firstQuestion')?'Add a question to try.':'';
  if(missing) return text('lockError',missing);
  pause();round.locked=true;text('lockError','');
  render();
  $(source.sam?'reviewTools':'stage').scrollIntoView({block:'start'});
};
function stopTracking() {
  tracker?.abort();
  tracker=null;
  studio.stopLens();
  text('track','Show facial landmarks & close-ups');
  $('track').setAttribute('aria-pressed','false');
  text('reading','');
  text('faceStatus','Optional on-device model from Google and jsDelivr. Use one face in a continuous shot. No identity or emotion scoring.');
}
$('track').onclick=async()=>{
  if(source.sam||independent())return;
  if(tracker) {stopTracking();drawResults();return;}
  tracker=new AbortController();
  const signal=tracker.signal;
  text('track','Stop tracking');
  $('track').setAttribute('aria-pressed','true');
  let redraw;
  signal.addEventListener('abort',()=>clearTimeout(redraw),{once:true});
  try {
    await startFaceTracking(video,$('overlay'),{signal,onLandmarks:points=>{
      if(!signal.aborted)studio.face(points);
    },onStatus:message=>{
      if(signal.aborted)return;
      text('faceStatus',message);text('reading','');
      if(message.startsWith('Tracking stopped')) {stopTracking();drawResults();text('faceStatus',message);}
    },onSample:sample=>{
      if(signal.aborted)return;
      round.samples.set(Math.round(sample.time*8),sample);
      text('reading','Lip gap / width '+sample.mouth.toFixed(2)+' · Eyelid gap / width '+sample.eyes.toFixed(2));
      // Batch frames, including the final sample after a pause or seek.
      redraw ??= setTimeout(()=>{redraw=undefined;if(!signal.aborted)drawResults();},600);
    }});
  } catch(e) {
    if(!signal.aborted) {stopTracking();text('faceStatus',e.message);}
  }
};
function startRound() {
  pause();stopAnalysis();closePreview();
  round={events:source.sam?samQuestions.map(q=>({...q,kind:'question',supplied:true})):[],locked:false,samples:new Map(),ai:null};
  cue=null;
  $('entry').reset(); updateKind();
  for(const id of ['firstQuestion','assumption','why','revised']) $(id).value='';
  for(const id of ['noteError','saved','lockError','myRead','otherRead','signals','workedText','printout','spoken']) text(id,'');
  document.querySelectorAll('details').forEach(el=>el.open=false);
  $('speed').value=1;video.playbackRate=1;
  $('seek').max=source.duration;
  text('length',stamp(source.duration,false));
  show('eyePreview',source.sam&&!training);show('clip',!source.sam);show('sample',!source.sam);show('mute',!source.sam);
  show('sam',source.sam);show('transcript',source.sam);
  $('source').replaceChildren(source.sam?'Sam':'Your clip',element('small',source.sam?'Timed transcript · 45s':'On this device'));
  seek(0);
  render();
}
$('clear').onclick=()=>{if(permission()){startRound();window.scrollTo(0,0);}};
function dispose() {
  if(!source)return;
  pause();
  source.controller.abort();
  stopAnalysis();
  closePreview();
  video.removeAttribute('src');video.load();
  if(source.url)URL.revokeObjectURL(source.url);
}
function activate(file,url,duration) {
  dispose();
  source={sam:!file,file,url,duration,controller:new AbortController()};
  if(file)video.src=url;
  text('fileStatus','');
  startRound();
}
function stopAnalysis() {
  source.analysis?.abort();
  source.analysis=null;
  source.audio=null;
  source.audioMessage='';
  stopTracking();
  studio.clear();
}
function beginAnalysis() {
  const active=source;
  active.analysis=new AbortController();
  const signal=active.analysis.signal;
  active.audioMessage='Checking sound levels on this device…';
  const decoded=analyseAudio(active.file,{signal,includeSamples:true});
  decoded.then(({wave,pauses,duration})=>{
    if(signal.aborted)return;
    active.audio={wave,pauses,duration};
    active.audioMessage=pauses.length?'':'No sustained quiet gaps found. Mark exchanges manually.';
  }).catch(e=>{if(!signal.aborted)active.audioMessage=e.message;})
    .finally(()=>{if(!signal.aborted){waveform();drawResults();}});
  studio.clip(active.file,active.duration,decoded);
}
function waitFor(media,event,signal) {
  return new Promise((resolve,reject)=>{
    const control=new AbortController();
    const stop=err=>{
      clearTimeout(timer);control.abort();signal.removeEventListener('abort',cancel);
      if(err)reject(err);else resolve();
    };
    const cancel=()=>stop(new DOMException('Cancelled','AbortError'));
    const fail=()=>stop(new Error('The browser could not read this clip. Try a short MP4 or WebM video.'));
    const timer=setTimeout(fail,12000);
    media.addEventListener(event,()=>stop(),{once:true,signal:control.signal});
    media.addEventListener('error',fail,{once:true,signal:control.signal});
    signal.addEventListener('abort',cancel,{once:true});
    if(signal.aborted)cancel();
  });
}
$('choose').onclick=()=>{pause();$('file').click();};
$('sample').onclick=()=>{if(permission()) activate(null,null,samDuration);};
$('file').onchange=async()=>{
  const file=$('file').files[0];
  $('file').value='';
  if(!file)return;
  if(!file.size||file.size>90000000) return text('fileStatus','Choose a non-empty clip up to 90 MB.');
  const probe=element('video'),url=URL.createObjectURL(file);
  const signal=source.controller.signal;
  let keep=false;
  $('choose').disabled=true;
  try {
    probe.muted=true;probe.playsInline=true;probe.preload='auto';
    const ready=waitFor(probe,'loadeddata',signal);
    probe.src=url;await ready;
    if(!probe.videoWidth||!probe.videoHeight||!Number.isFinite(probe.duration)||probe.duration<1||probe.duration>180)
      throw new Error('Choose a playable video between 1 second and 3 minutes.');
    if(!permission())return;
    keep=true;activate(file,url,probe.duration);
  } catch(e) {
    if(!signal.aborted) text('fileStatus',e.message);
  } finally {
    probe.removeAttribute('src');probe.load();
    if(!keep)URL.revokeObjectURL(url);
    $('choose').disabled=false;
  }
};

// Use a separate muted decoder so preview seeks do not move the member's
// playback position or enter the local landmark measurements.
async function capture(active,times,signal) {
  const canvas=element('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  const decoder=element('video'), frames=[];
  try {
    if(!active.sam) {
      decoder.muted=true;decoder.playsInline=true;decoder.preload='auto';
      const ready=waitFor(decoder,'loadeddata',signal);
      decoder.src=active.url;await ready;
      const scale=Math.min(1,640/Math.max(decoder.videoWidth,decoder.videoHeight));
      canvas.width=Math.round(decoder.videoWidth*scale);
      canvas.height=Math.round(decoder.videoHeight*scale);
    } else {canvas.width=640;canvas.height=360;}
    for(const t of times) {
      signal.throwIfAborted();
      if(active.sam)drawSam(ctx,t);
      else {
        if(Math.abs(decoder.currentTime-t)>.001) {
          const ready=waitFor(decoder,'seeked',signal);
          decoder.currentTime=t;await ready;
        }
        ctx.drawImage(decoder,0,0,canvas.width,canvas.height);
      }
      let jpeg=canvas.toDataURL('image/jpeg',.78).split(',')[1];
      if(jpeg.length>230000)jpeg=canvas.toDataURL('image/jpeg',.55).split(',')[1];
      frames.push({time:+t.toFixed(3),jpeg});
    }
    return frames;
  } finally {decoder.removeAttribute('src');decoder.load();canvas.width=canvas.height=0;}
}
function selected() {
  return preview?.frames?.filter((f,i)=>$('stills').querySelectorAll('input')[i]?.checked)||[];
}
function allowSend() {
  const n=selected().length;
  $('send').disabled=!!request || !$('consent').checked || n<2 || independent();
  text('send',request?'Reviewing…':'Generate AI review · '+n+' frames');
}
function requestState(busy) {
  show('cancel',busy);
  for(const input of $('approval').querySelectorAll('input, textarea'))input.disabled=busy;
  $('prepare').disabled=busy;
  allowSend();
}
function closePreview() {
  preview?.controller.abort();preview=null;
  request?.abort(); request=null;
  show('approval',false);
  $('stills').replaceChildren();
  $('context').value='';$('consent').checked=false;
  text('requestStatus','');text('preparing','');
  requestState(false);
}
$('closePreview').onclick=closePreview;
$('consent').onchange=allowSend;
$('context').oninput=$('stills').onchange=()=>{
  $('consent').checked=false;
  text('requestStatus',selected().length<2?'Select at least two stills.':'');
  allowSend();
};
$('prepare').onclick=async()=>{
  if(independent()||request)return;
  pause();closePreview();
  preview={controller:new AbortController()};
  const signal=preview.controller.signal;
  $('prepare').disabled=true;
  text('preparing','Preparing stills on this device…');
  try {
    const markers=training?[]:round.events.map(e=>e.time);
    const times=source.sam?[0,5,9,12,18,22,24,27,30,33,35,42]:sampleTimes(source.duration,markers);
    const frames=await capture(source,times,signal);
    if(signal.aborted)return;
    preview.frames=frames;
    for(const f of frames) {
      const box=element('input'),label=element('label'),img=element('img');
      box.type='checkbox';box.checked=true;
      img.alt='Frame at '+stamp(f.time);img.src='data:image/jpeg;base64,'+f.jpeg;
      label.append(img,box, stamp(f.time));
      $('stills').append(label);
    }
    $('context').value=reviewContext({training,sam:source.sam,script:samContext,events:round.events,pauses:source.audio?.pauses||[]});
    text('preparing','');
    show('approval',true);allowSend();
    $('approval').scrollIntoView({block:'start'});
  } catch(e) {
    if(!signal.aborted){closePreview();text('preparing','Could not prepare stills. Try a shorter MP4 or WebM recording.');}
  } finally {if(!signal.aborted)$('prepare').disabled=false;}
};
$('cancel').onclick=()=>{
  request?.abort();
  text('requestStatus','Stopped waiting. A request already received by the AI service may still complete.');
};
$('send').onclick=async()=>{
  const frames=selected();
  if(request||independent()||!$('consent').checked||frames.length<2)return;
  const payload={consent:true,mode,duration:source.duration,frames,context:field('context')};
  request=new AbortController();
  const pending=request;
  const timeout=setTimeout(()=>pending.abort('timeout'),60000);
  requestState(true);
  $('requestStatus').removeAttribute('data-error');
  text('requestStatus','Checking Behaviour Engine access…');
  try {
    const user=await account;
    pending.signal.throwIfAborted();
    const headers={'Content-Type':'application/json'};
    if(user.mode==='legacy') {
      const code=prompt('Enter your BIL access code for this review.');
      if(!code?.trim())throw new Error('An access code is needed for AI. Your local review is still available.');
      payload.accessCode=code.trim();
    } else if(user.mode==='authenticated') Object.assign(headers,await BILAuth.authHeaders());
    else throw new Error('Sign in to use AI. Download your notes before signing in or leaving this page.');
    pending.signal.throwIfAborted();
    text('requestStatus','Reviewing the selected stills. You can keep replaying the clip.');
    const response=await fetch('/api/video-review',{method:'POST',headers,body:JSON.stringify(payload),signal:pending.signal,cache:'no-store'});
    const data=await response.json().catch(()=>({}));
    pending.signal.throwIfAborted();
    if(!response.ok||!data.result?.trim())throw new Error(data.error||'No review was returned. Try again with fewer frames.');
    round.ai={result:data.result, model:data.model, times:frames.map(f=>stamp(f.time)),context:payload.context};
    closePreview();drawResults();
    $('findings').focus();
    $('findings').scrollIntoView({block:'start'});
  } catch(e) {
    if(pending===request && (!pending.signal.aborted || pending.signal.reason==='timeout')) {
      $('requestStatus').dataset.error='true';
      text('requestStatus',pending.signal.aborted?'Review timed out. Please try again with fewer frames.':e.message);
    }
  } finally {
    clearTimeout(timeout);
    if(pending===request){request=null;$('consent').checked=false;requestState(false);}
  }
};
function report() {
  if(independent())return '';
  drawResults();
  const sections=[
    'BIL BEHAVIOUR ENGINE  /  '+(training?'VIDEO TRAINING':'VIDEO ANALYSIS'),
    (source.sam?'Sam · Fictional timed transcript':'Fictional practice clip')+' · '+stamp(source.duration)+' · '+new Date().toLocaleString('en-GB'),
    'Practice only. Check the original source. No conclusion about honesty, intent, diagnosis or risk.',
    $('myHeading').textContent+'\n'+$('myRead').textContent,
    'Timing and clusters\n'+round.points.map(p=>(p.time===undefined?'':stamp(p.time)+'  ')+p.label).join('\n'),
    'Quiet gaps estimate low volume. Reply intervals use marked times. Clusters cover different changes within four seconds.',
    source.audioMessage,
    $('otherHeading').textContent+'\n'+$('otherRead').textContent
  ];
  const conversation=studio.review?.();
  if(hasConversationContent(conversation))sections.push(exportConversationMarkdown(conversation));
  if(round.ai?.earlier) sections.push('The AI review predates the latest edits to your timeline.');
  if(round.ai) sections.push('AI reviewed selected stills only · '+round.ai.times.join(', ')+'\n'+(round.ai.model||'BIL')+'\n'+round.ai.context);
  if(field('revised')) sections.push('My improved question\n'+field('revised'));
  if(field('why')) sections.push('What I changed and why\n'+field('why'));
  return sections.filter(Boolean).join('\n\n');
}
$('download').onclick=()=>{
  const a=element('a');
  a.href=URL.createObjectURL(new Blob([report()],{type:'text/plain;charset=utf-8'}));
  a.download='BIL-Video-'+mode+'.txt';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
};
$('copy').onclick=async()=>{
  try {await navigator.clipboard.writeText(report());text('saved','Report copied.');}
  catch {text('saved','Clipboard unavailable. Download the text report instead.');}
};
window.addEventListener('beforeunload',event=>{if(dirty()){event.preventDefault();event.returnValue='';}});
window.addEventListener('beforeprint',()=>text('printout',report()));
$('print').onclick=()=>{text('printout',report());window.print();};
window.addEventListener('pagehide',e=>{
  if(!e.persisted)dispose();
  else {pause();stopAnalysis();closePreview();}
});
window.addEventListener('pageshow',e=>{if(e.persisted)render();});
activate(null,null,samDuration);
