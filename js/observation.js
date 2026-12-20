import {startFaceTracking} from './video-face.js';
import {createMovementTracker, MOVEMENT_VERSION} from './observation-core.js';

const MAX_BYTES = 90 * 1024 * 1024;
const MAX_MOMENTS = 64;
const DEMO_LENGTH = 18;
const MODEL = 'Google MediaPipe Face Landmarker · tasks-vision 0.10.21 · float16/1';
const CODE_NAMES = {Lc:'Lip compression',Ht:'Head tilt',Ss:'Single shrug',Ef:'Eyebrow flash',Ft:'Facial touching',Sq:'Squint'};
const pad = n => String(n).padStart(2,'0');
export function measurementErrorMessage(error) {
  if(error?.code==='GRAPHICS_UNAVAILABLE' && typeof error.message==='string' && error.message) return error.message;
  return 'Measurement could not start. Check your connection and browser, or continue with manual observations.';
}
export function formatTime(value) {
  const tenth = Math.round(Math.max(0,Number(value)||0)*10);
  return pad(Math.floor(tenth/600))+':'+pad(Math.floor(tenth/10)%60)+'.'+tenth%10;
}
export function validateClipFile(file) {
  if (!file || !file.size) return 'Choose a non-empty video file.';
  if (file.size > MAX_BYTES) return 'This clip is larger than 90 MB. Choose a smaller practice clip.';
  if (!/\.(mp4|m4v|webm|mov)$/i.test(file.name || '') && !['video/mp4','video/webm','video/quicktime'].includes(file.type)) {
    return 'Choose an MP4, WebM or MOV video. Browser codec support can vary.';
  }
  return '';
}
export function replayRange(time, end, duration) {
  const safeDuration=Math.max(0,Number(duration)||0);
  const start=Math.max(0,Math.min(safeDuration,(Number(time)||0)-2));
  return {start, end:Math.max(start,Math.min(safeDuration,Math.max(Number(time)||0,Number(end)||0)+2))};
}
export function syntheticSample(time) {
  return {time,valid:true,mouth:time>=6 && time<7.4?.04:.16+Math.sin(time*3)*.004,eyes:time>=11 && time<11.9?.10:.27+Math.sin(time*2)*.004};
}
export function createPortfolio({mode, records, snapshot, createdAt = new Date().toISOString()}) {
  const observations=records.filter(r=>r.review && ['confirmed','relabelled'].includes(r.review.decision)).map(r=>({
    time:r.time, end:r.end ?? r.time,
    origin:r.origin,
    reviewDecision:r.review.decision,
    observation:r.review.evidence,
    bteCode:r.review.bte || null,
    bteLabel:CODE_NAMES[r.review.bte] || null,
    contextBefore:r.review.before,
    contextAfter:r.review.after,
    assumption:r.review.assumption,
    alternativeExplanation:r.review.alternative,
    neutralNextQuestion:r.review.question,
    candidate:r.origin==='manual'?null:{label:r.label,measurement:r.measurement,reason:r.reason,kind:r.kind,heuristicVersion:MOVEMENT_VERSION,reviewRequired:true}
  }));
  return {
    title:'BIL Observation Lab · reviewed practice portfolio',schemaVersion:1,createdAt,
    source:{type:mode,description:mode==='demo'?'Synthetic walkthrough. No person or face detection.':mode==='camera'?'Live self-practice. Camera was not recorded. No replay exists.':'User-selected local practice clip. Media and filename are excluded.'},
    method:{model:mode==='demo'?'None · synthetic input':snapshot?.coverage?.totalSamples||records.some(r=>r.origin==='heuristic')?MODEL:'Not used · manual observations only',heuristicVersion:MOVEMENT_VERSION,status:'Heuristic suggestions, reviewed by the learner; not independently validated behaviour findings.',reference:snapshot?.baseline || null,sampleCoverage:snapshot?.coverage || null,coverageMeaning:'Usable samples divided by samples received. Not accuracy, confidence or whole-clip coverage.'},
    observations,
    dismissals:records.filter(r=>r.review?.decision==='dismissed').map(r=>({time:r.time,end:r.end??r.time,origin:r.origin,originalCandidate:r.label,measurement:r.measurement||null,heuristicReason:r.reason||null,decision:'dismissed',reason:r.review.dismissReason})),
    reviewSummary:{reviewed:observations.length,dismissed:records.filter(r=>r.review?.decision==='dismissed').length,unreviewedExcluded:records.filter(r=>!r.review).length},
    limits:['An observation cannot establish emotion, honesty, intent, personality or risk.','Angles, speech, lighting, cuts and tracking errors may affect measurements.','BTE codes were selected by the learner; automatic suggestions do not assign BTE codes.','This export contains original learner notes and measurement provenance. No media or licensed reference content is included.']
  };
}
export function portfolioMarkdown(report) {
  const safe=value=>String(value??'').replace(/[<>]/g,'').replace(/([\\`*_{}\[\]#!|])/g,'\\$1');
  const line=(label,value)=>value?'**'+label+':** '+safe(value)+'\n':'';
  const out=['# BIL Observation Lab\n','Reviewed practice portfolio\n',line('Created',report.createdAt),line('Source',report.source.description),line('Model',report.method.model),line('Method',report.method.status)];
  report.observations.forEach((o,i)=>{
    out.push('## '+(i+1)+'. '+formatTime(o.time)+' · '+safe(o.reviewDecision)+'\n',line('Observation',o.observation),line('BTE tag',o.bteCode?o.bteCode+' · '+o.bteLabel:'Not assigned'),line('Just before',o.contextBefore),line('Just after',o.contextAfter),line('Assumption to check',o.assumption),line('Alternative explanation',o.alternativeExplanation),line('Next neutral question',o.neutralNextQuestion),line('Origin',o.origin));
    if(o.candidate) out.push(line('Original candidate',o.candidate.label),line('Measurement',o.candidate.measurement),line('Heuristic reason',o.candidate.reason),line('Heuristic version',o.candidate.heuristicVersion));
  });
  if(report.dismissals?.length){out.push('## Dismissed suggestions — excluded from observations\n');for(const d of report.dismissals)out.push('### '+formatTime(d.time)+' · '+safe(d.originalCandidate)+'\n',line('Decision',d.decision),line('Reason',d.reason),line('Original measurement',d.measurement),line('Original heuristic reason',d.heuristicReason));}
  out.push('## Method and limits\n',line('Heuristic version',report.method.heuristicVersion),line('Sample coverage',report.method.coverageMeaning),...report.limits.map(s=>'- '+safe(s)+'\n'),'\nDismissed suggestions: '+report.reviewSummary.dismissed+'. Unreviewed suggestions excluded: '+report.reviewSummary.unreviewedExcluded+'.\n');
  return out.join('\n');
}

function initialiseLab() {
  const $=id=>document.getElementById(id);
  const show=(id,on)=>{$(id).hidden=!on;};
  const text=(id,value)=>{$(id).textContent=value;};
  const value=id=>$(id).value.trim();
  const video=document.querySelector('video#practiceVideo');
  // Object URLs belong only on the native media element, never a generic src sink.
  if(!(video instanceof HTMLVideoElement)) {
    text('sessionStatus','The practice video player is unavailable. Reload this page to try again.');
    return;
  }
  const canvas=$('demoCanvas');
  const engine=createMovementTracker();
  let mode='demo', stream=null, clipUrl=null, duration=DEMO_LENGTH, fileReady=false;
  let running=false, loading=false, faceTracker=null, faceAbort=null, measureEpoch=0;
  let cameraEpoch=0, cameraPending=false, cameraTimer=null, cameraStart=0, cameraElapsed=0;
  let demoRaf=0, demoTime=0, demoStart=0, lastDemoSample=-1, clockRaf=0;
  let selected=null, draftTime=0, records=[], sequence=0, fileEpoch=0;
  let replayEnd=null, replayOnly=false, latest=engine.snapshot(), editorDirty=false;
  let fileTimeout=null, stopping=false, lastQuality='';
  const getTime=()=>mode==='demo'?demoTime:mode==='camera'?(cameraElapsed+(stream?Math.max(0,(performance.now()-cameraStart)/1000):0)):video.currentTime||0;
  const hasWork=()=>records.some(r=>r.review)||editorDirty;
  const allowClear=()=>!hasWork()||window.confirm('Clear the observations and notes in this session? Export them first if you want to keep a copy.');
  const status=(message,error=false)=>{text('sessionStatus',message);$('sessionStatus').classList.toggle('error',error);};
  const noCanvas=()=>status('The diagram could not be drawn. You can still write manual observations.',true);

  function renderDemo(time) {
    const ctx=canvas.getContext('2d');
    if(!ctx) return noCanvas();
    const s=syntheticSample(time), mouthChanged=s.mouth<.08, eyesChanged=s.eyes<.15;
    ctx.clearRect(0,0,960,540);
    ctx.fillStyle='#071522';ctx.fillRect(0,0,960,540);
    ctx.strokeStyle='#123044';ctx.lineWidth=1;
    for(let x=0;x<960;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,540);ctx.stroke();}
    for(let y=0;y<540;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(960,y);ctx.stroke();}
    const glow=ctx.createRadialGradient(345,270,0,345,270,275);glow.addColorStop(0,'#15485e70');glow.addColorStop(1,'#07152200');ctx.fillStyle=glow;ctx.fillRect(0,0,960,540);
    ctx.strokeStyle='#43697c';ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(320,264,130,174,0,0,Math.PI*2);ctx.stroke();
    ctx.setLineDash([4,8]);ctx.strokeStyle='#295167';ctx.beginPath();ctx.moveTo(320,95);ctx.lineTo(320,440);ctx.moveTo(185,255);ctx.lineTo(455,255);ctx.stroke();ctx.setLineDash([]);
    const drawGap=(x,y,w,h,colour)=>{ctx.strokeStyle=colour;ctx.lineWidth=3;ctx.beginPath();ctx.ellipse(x,y,w,h,0,0,Math.PI*2);ctx.stroke();ctx.fillStyle=colour;for(const px of [x-w,x+w]){ctx.beginPath();ctx.arc(px,y,4,0,Math.PI*2);ctx.fill();}};
    drawGap(266,231,32,s.eyes*32,eyesChanged?'#ffd390':'#66e5dc');drawGap(374,231,32,s.eyes*32,eyesChanged?'#ffd390':'#66e5dc');
    ctx.strokeStyle='#52778b';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(320,248);ctx.lineTo(309,293);ctx.lineTo(329,293);ctx.stroke();
    drawGap(320,335,49,Math.max(2,s.mouth*49),mouthChanged?'#ffd390':'#66e5dc');
    ctx.fillStyle='#d4e7ef';ctx.font='500 23px system-ui';ctx.fillText('See the change.',555,125);
    ctx.fillStyle='#91aebf';ctx.font='14px system-ui';ctx.fillText('Synthetic ratios · no face model',555,155);
    const graph=(key,label,y,colour)=>{
      ctx.fillStyle='#adc4d0';ctx.font='11px system-ui';ctx.fillText(label,555,y);
      ctx.fillStyle='#d4eaf2';ctx.font='20px ui-monospace, monospace';ctx.fillText(s[key].toFixed(2),805,y+2);
      ctx.strokeStyle='#29495d';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(555,y+62);ctx.lineTo(865,y+62);ctx.stroke();
      ctx.strokeStyle=colour;ctx.lineWidth=2;ctx.beginPath();
      for(let i=0;i<=Math.floor(time*8);i++){const x=555+i/(DEMO_LENGTH*8)*310;const val=syntheticSample(i/8)[key];const py=y+60-val*135;if(i===0)ctx.moveTo(x,py);else ctx.lineTo(x,py);}ctx.stroke();
    };
    graph('mouth','MOUTH GAP / WIDTH',217,mouthChanged?'#ffd390':'#66e5dc');graph('eyes','EYELID GAP / WIDTH',327,eyesChanged?'#ffd390':'#66e5dc');
    ctx.fillStyle='#82a2b6';ctx.font='12px system-ui';ctx.fillText(time===0&&!running?'Run the walkthrough to begin':time<4?'Collecting a comparable reference':mouthChanged?'Simulated mouth-gap reduction':eyesChanged?'Simulated eyelid-gap reduction':time>=14?'Now review a moment in the panel':'Shapes change; meaning is not assigned',555,450);
    ctx.fillStyle='#203b4c';ctx.fillRect(48,500,864,3);ctx.fillStyle='#66e5dc';ctx.fillRect(48,500,864*Math.min(1,time/DEMO_LENGTH),3);
  }

  function renderReadings(state=latest) {
    const base=state.baseline;
    const descriptions={idle:'Ready to begin',calibrating:'Collecting ~4 seconds',tracking:'Reference established',paused:'Reference interrupted'};
    text('baselineState',descriptions[state.phase]||'Ready to begin');
    $('baselineProgress').style.width=(base?100:state.phase==='calibrating'?Math.min(95,Math.max(5,(state.quality?.referenceSeconds||0)/4*100)):0)+'%';
    text('qualityState',state.quality?.valid?'Usable sample':state.phase==='idle'?'No samples yet':state.phase==='calibrating'?'Building reference':'Waiting for usable data');
    const cov=state.coverage;
    text('coverageState',cov?.totalSamples?cov.validSamples+' / '+cov.totalSamples+' received samples usable':'Measurement starts when you choose');
    const metrics=state.metrics;
    text('ratioState',metrics && Number.isFinite(metrics.mouth)&&Number.isFinite(metrics.eyes)?metrics.mouth.toFixed(2)+' / '+metrics.eyes.toFixed(2):'— / —');
    if(state.quality?.description && lastQuality!==state.quality.description){$('qualityState').title=state.quality.description;lastQuality=state.quality.description;}
  }
  function renderControls() {
    document.querySelectorAll('[data-mode]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.mode===mode)));
    show('demoSetup',mode==='demo');show('clipSetup',mode==='clip');show('cameraSetup',mode==='camera');
    show('demoCanvas',mode==='demo');show('practiceVideo',mode!=='demo'&&(fileReady||!!stream));
    show('faceOverlay',mode!=='demo'&&(running||loading));
    show('stageEmpty',mode==='clip'?!fileReady:mode==='camera'?!stream:false);
    text('stageEmptyTitle',mode==='camera'?'Your practice. Your camera.':'Bring a moment into focus.');
    text('stageEmptyText',mode==='camera'?'Agree above, then start your own camera preview.':'Choose a short practice clip to begin.');
    text('sourceBadge',mode==='demo'?'Synthetic walkthrough':mode==='camera'?'Live · self-practice':'Local practice clip');
    const label=$('stageLabel');label.replaceChildren(Object.assign(document.createElement('span'),{}),document.createTextNode(mode==='demo'?'SYNTHETIC DATA · NO PERSON':mode==='camera'?'LIVE · NOT RECORDED · UNMIRRORED':'LOCAL CLIP · ON THIS DEVICE'));
    text('startMeasurement',mode==='demo'?(demoTime>0?'Run walkthrough again':'Run walkthrough'):loading?'Loading model…':'Start measurement');
    $('startMeasurement').disabled=running||loading||(mode==='clip'&&!fileReady)||(mode==='camera'&&!stream);
    show('stopMeasurement',running||loading);text('stopMeasurement',loading?'Cancel measurement':'Stop measurement');
    $('startCamera').disabled=!$('cameraConsent').checked||cameraPending||!!stream;
    text('startCamera',cameraPending?'Waiting for camera…':'Start camera preview');
    show('stopCamera',cameraPending||!!stream);text('stopCamera',cameraPending?'Cancel camera request':'Stop camera');
    $('manualMark').disabled=$('startManual').disabled=mode!=='demo'&&!fileReady&&!stream;
    video.controls=mode==='clip';
    text('sessionClock',formatTime(getTime()));
  }
  function renderMoments() {
    const list=$('momentList');list.replaceChildren();
    for(const record of records){
      const button=document.createElement('button');button.type='button';button.className='moment';button.setAttribute('aria-pressed',String(selected===record.id));
      const time=document.createElement('span');time.className='moment-time';time.textContent=formatTime(record.time);
      const detail=document.createElement('span');detail.className='moment-detail';const title=document.createElement('strong');title.textContent=record.review?.evidence||record.label;
      const sub=document.createElement('small');sub.textContent=record.origin==='manual'?'Your manual mark':record.origin==='synthetic'?'Synthetic measurement · check the diagram':'On-device measurement · review required';detail.append(title,sub);
      const state=document.createElement('span');state.className='moment-status';state.dataset.status=record.review?.decision||'pending';state.textContent=({confirmed:'Reviewed',relabelled:'Relabelled',dismissed:'Dismissed'})[record.review?.decision]||'Review →';
      button.append(time,detail,state);button.addEventListener('click',()=>openReview(record));list.append(button);
    }
    text('momentCount',records.length+(records.length===1?' moment':' moments'));show('momentsEmpty',records.length===0);
    const count=records.filter(r=>r.review&&r.review.decision!=='dismissed').length;
    text('reviewedCount',count);$('exportMarkdown').disabled=$('exportJson').disabled=!records.some(r=>r.review);
  }
  function receive(sample) {
    if(!running) return;
    latest=engine.add(sample);renderReadings();
    if(latest.event && records.length<MAX_MOMENTS){
      const e=latest.event;
      if(!records.some(r=>r.kind===e.kind&&Math.abs(r.time-e.time)<.5&&r.origin!=='manual')){
        records.push({...e,id:'moment-'+(++sequence),origin:mode==='demo'?'synthetic':'heuristic',review:null});renderMoments();
      }
    }
    if(records.length>=MAX_MOMENTS) text('limitMessage','This session has 64 moments. Review or export them, then clear the session to begin again.');
  }
  function drawClock() {cancelAnimationFrame(clockRaf);clockRaf=0;text('sessionClock',formatTime(getTime()));if(stream||!video.paused)clockRaf=requestAnimationFrame(drawClock);}
  function stopMeasure({pause=true,message}={}) {
    stopping=true;measureEpoch++;running=false;loading=false;
    faceAbort?.abort();faceAbort=null;faceTracker?.stop();faceTracker=null;
    cancelAnimationFrame(demoRaf);demoRaf=0;
    if(pause) video.pause();
    $('faceOverlay').getContext('2d')?.clearRect(0,0,$('faceOverlay').width,$('faceOverlay').height);
    stopping=false;renderControls();if(message)status(message);
  }
  function stopCamera(message) {
    cameraEpoch++;cameraPending=false;clearTimeout(cameraTimer);cameraTimer=null;
    if(stream)cameraElapsed+=Math.max(0,(performance.now()-cameraStart)/1000);
    stopMeasure();stream?.getTracks().forEach(track=>track.stop());stream=null;
    if(video.srcObject) video.srcObject=null;
    cancelAnimationFrame(clockRaf);clockRaf=0;
    $('cameraConsent').checked=false;renderControls();
    if(message)status(message);
  }
  function clearMedia() {
    stopCamera();fileEpoch++;clearTimeout(fileTimeout);fileTimeout=null;
    video.pause();video.removeAttribute('src');video.load();
    if(clipUrl)URL.revokeObjectURL(clipUrl);clipUrl=null;fileReady=false;
    video.onloadedmetadata=null;video.onerror=null;replayEnd=null;replayOnly=false;
    $('clipFile').value='';text('clipName','MP4, WebM or MOV · 1s–3min · up to 90 MB');
  }
  function resetNotes() {
    records=[];selected=null;sequence=0;editorDirty=false;demoTime=0;lastDemoSample=-1;cameraElapsed=0;
    engine.reset();latest=engine.snapshot();renderReadings();$('reviewForm').reset();
    show('reviewForm',false);show('reviewEmpty',true);text('reviewStatus','');text('limitMessage','');
    text('exportStatus','Your work stays in memory until you choose to export. Nothing is saved automatically.');renderMoments();
  }
  function changeMode(next) {
    if(next===mode)return;
    if(!allowClear())return;
    clearMedia();resetNotes();mode=next;duration=mode==='demo'?DEMO_LENGTH:0;
    renderControls();renderDemo(0);
    status(mode==='demo'?'Start the walkthrough to see two simulated changes.':mode==='clip'?'Choose a practice clip. You can review it manually or start on-device measurement.':'Agree to camera use, then start your own live preview.');
  }
  function demoTick(now) {
    if(!running||mode!=='demo')return;
    demoTime=Math.min(DEMO_LENGTH,(now-demoStart)/1000);
    const until=Math.floor(demoTime*8);
    for(let index=lastDemoSample+1;index<=until;index++){receive(syntheticSample(index/8));lastDemoSample=index;}
    renderDemo(demoTime);text('sessionClock',formatTime(demoTime));
    if(demoTime>=DEMO_LENGTH){stopMeasure({message:'Walkthrough complete. Select a suggested moment and check what the diagram actually showed.'});return;}
    demoRaf=requestAnimationFrame(demoTick);
  }
  async function startMeasurement() {
    if(running||loading)return;
    replayEnd=null;replayOnly=false;
    if(mode==='demo'){
      stopMeasure();engine.reset();latest=engine.snapshot();demoTime=0;lastDemoSample=-1;running=true;demoStart=performance.now();
      status('Walkthrough running: first a short reference, then two simulated changes.');renderControls();renderReadings();demoRaf=requestAnimationFrame(demoTick);return;
    }
    if((mode==='clip'&&!fileReady)||(mode==='camera'&&!stream))return;
    if(mode==='clip')video.pause();
    engine.reset();latest=engine.snapshot();renderReadings();
    const epoch=++measureEpoch;loading=true;faceAbort=new AbortController();const abort=faceAbort;
    status('Loading the on-device model. Your media stays on this device.');renderControls();
    try {
      if(mode==='clip'&&video.ended)video.currentTime=0;
      if(epoch!==measureEpoch||abort.signal.aborted)return;
      const tracker=await startFaceTracking(video,$('faceOverlay'),{
        signal:abort.signal,includeInvalid:true,
        onStatus(message){
          if(epoch!==measureEpoch)return;
          status(message,/unavailable|stopped|failed/i.test(message));
          if(/tracking stopped/i.test(message))stopMeasure({pause:false,message:'Measurement stopped. Your preview and manual observations remain available.'});
        },
        onSample(sample){if(epoch===measureEpoch){if(loading){loading=false;running=true;renderControls();}receive(mode==='camera'?{...sample,time:getTime()}:sample);}}
      });
      if(epoch!==measureEpoch||abort.signal.aborted){tracker.stop();return;}
      faceTracker=tracker;loading=false;running=true;
      await video.play();
      if(epoch!==measureEpoch||abort.signal.aborted)return;
      renderControls();drawClock();
      status('Collecting a short reference. Keep one face visible; use similar lighting and angle.');
    } catch(error) {
      if(epoch!==measureEpoch||abort.signal.aborted)return;
      stopMeasure({pause:false});status(measurementErrorMessage(error),true);
    }
  }
  async function startCamera() {
    if(!$('cameraConsent').checked||cameraPending||stream||mode!=='camera')return;
    if(!navigator.mediaDevices?.getUserMedia){status('Camera access is unavailable in this browser or page. Open the lab in a secure browser tab, or choose a recorded clip.',true);return;}
    const epoch=++cameraEpoch;cameraPending=true;renderControls();status('Waiting for your browser’s camera permission. You can cancel this request.');
    try {
      const acquired=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:960},height:{ideal:540}},audio:false});
      if(epoch!==cameraEpoch||mode!=='camera'||document.hidden||!$('cameraConsent').checked){acquired.getTracks().forEach(track=>track.stop());return;}
      stream=acquired;cameraPending=false;cameraStart=performance.now();video.srcObject=stream;video.muted=true;
      for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(stream===acquired)stopCamera('Camera access ended. You can restart the preview or choose a clip.');},{once:true});
      cameraTimer=setTimeout(()=>stopCamera('Camera stopped after three minutes. Your notes remain available; start another preview when ready.'),180000);
      await video.play();
      if(epoch!==cameraEpoch)return;
      renderControls();drawClock();status('Live preview ready. Start measurement or mark a moment. The view is unmirrored and nothing is recorded.');
    } catch(error) {
      if(epoch!==cameraEpoch)return;
      stopCamera();
      const message=error?.name==='NotAllowedError'?'Camera permission was not granted. You can allow access in your browser and try again, or choose a recorded clip.':error?.name==='NotFoundError'?'No camera was found. Try a recorded clip or the walkthrough.':error?.name==='NotReadableError'?'The camera is busy or unavailable. Close other camera apps, or use a recorded clip.':'The camera could not start. Try a recorded clip or the walkthrough.';
      status(message,true);
    }
  }
  async function chooseFile(file) {
    if(!file)return;
    if(!(file instanceof Blob)){status('Choose a local video file.',true);return;}
    const error=validateClipFile(file);if(error){status(error,true);return;}
    if(!allowClear())return;
    clearMedia();resetNotes();mode='clip';renderControls();status('Checking the clip’s duration and playback support…');
    const epoch=++fileEpoch;
    clipUrl=URL.createObjectURL(file);video.src=clipUrl;video.muted=true;
    const fail=message=>{if(epoch!==fileEpoch)return;clearMedia();renderControls();status(message,true);};
    fileTimeout=setTimeout(()=>fail('The clip did not load. Try an MP4 or WebM supported by your browser.'),15000);
    video.onerror=()=>fail('This video could not be played. Try another MP4, WebM or MOV clip.');
    video.onloadedmetadata=()=>{
      if(epoch!==fileEpoch)return;clearTimeout(fileTimeout);fileTimeout=null;
      if(!Number.isFinite(video.duration)||video.duration<1||video.duration>180){fail('Choose a clip between one second and three minutes.');return;}
      duration=video.duration;fileReady=true;text('clipName',file.name+' · '+formatTime(duration));renderControls();
      status('Clip ready. Use the playback controls, start measurement, or mark a moment yourself.');
    };
    video.load();
  }
  function decisionFields() {
    const dismiss=value('reviewDecision')==='dismissed';show('reviewFields',!dismiss);show('dismissFields',dismiss);
    for(const id of ['evidence','alternative','nextQuestion']){$(id).required=!dismiss;$(id).disabled=dismiss;}
    $('dismissReason').required=dismiss;
    text('saveReview',dismiss?'Save dismissal':'Save reviewed observation');
  }
  function openReview(record=null) {
    if(editorDirty&&!window.confirm('Discard the unsaved edits in the observation form?'))return;
    if(mode==='demo'&&running)stopMeasure({message:'Walkthrough paused for your review. You can run it again at any time.'});
    if(mode==='clip')video.pause();
    selected=record?.id||null;draftTime=record?.time??getTime();editorDirty=false;$('reviewForm').reset();
    const review=record?.review;
    $('reviewDecision').value=review?.decision||'confirmed';
    for(const [id,key] of [['evidence','evidence'],['bteTag','bte'],['contextBefore','before'],['contextAfter','after'],['assumption','assumption'],['alternative','alternative'],['nextQuestion','question'],['dismissReason','dismissReason']])$(id).value=review?.[key]||'';
    text('reviewOrigin',record?.origin==='synthetic'?'Synthetic suggestion':record?.origin==='heuristic'?'Unverified suggestion':'Your manual observation');
    text('reviewTime',formatTime(draftTime));text('candidateDescription',record?.label||'Describe the moment in your own words.');
    text('candidateReason',record?(record.measurement||'')+(record.reason?' · '+record.reason:''):'You choose the observation and any BTE tag.');
    show('replayMoment',mode==='clip'&&fileReady);show('noReplay',mode==='camera');show('reviewEmpty',false);show('reviewForm',true);text('reviewStatus','');
    decisionFields();renderMoments();
    if(mode==='demo'&&record){demoTime=record.time;renderDemo(demoTime);text('sessionClock',formatTime(demoTime));}
    if(window.matchMedia('(max-width: 850px)').matches)$('reviewHeading').scrollIntoView({block:'start',behavior:'auto'});
    $('reviewDecision').focus({preventScroll:true});
  }
  async function replay() {
    if(mode!=='clip'||!fileReady)return;
    stopMeasure({pause:true});const epoch=fileEpoch;const record=records.find(r=>r.id===selected);
    const range=replayRange(record?.time??draftTime,record?.end??draftTime,duration);
    replayOnly=true;replayEnd=range.end;video.currentTime=range.start;
    status('Replaying context from '+formatTime(range.start)+' to '+formatTime(range.end)+'. Measurement is paused.');
    try{await video.play();if(epoch!==fileEpoch||mode!=='clip')return;drawClock();}catch{if(epoch!==fileEpoch||mode!=='clip')return;status('Playback could not start. Use the clip’s playback controls.',true);replayEnd=null;replayOnly=false;}
  }
  function saveReview(event) {
    event.preventDefault();const decision=value('reviewDecision');
    const review={decision,evidence:value('evidence'),bte:value('bteTag'),before:value('contextBefore'),after:value('contextAfter'),assumption:value('assumption'),alternative:value('alternative'),question:value('nextQuestion'),dismissReason:value('dismissReason')};
    if(decision!=='dismissed'&&(!review.evidence||!review.alternative||!review.question)){text('reviewStatus','Add an observation, an alternative explanation and a neutral next question.');return;}
    if(decision==='dismissed'&&!review.dismissReason){text('reviewStatus','Add a short reason for dismissing the suggestion.');return;}
    let record=records.find(r=>r.id===selected);
    if(!record){
      if(records.length>=MAX_MOMENTS){text('reviewStatus','This session is full. Export your reviewed observations, then clear the session.');return;}
      record={id:'moment-'+(++sequence),time:draftTime,end:draftTime,kind:'manual',label:'Manual observation',origin:'manual',review:null};records.push(record);selected=record.id;
    }
    record.review=review;editorDirty=false;renderMoments();text('reviewStatus',decision==='dismissed'?'Dismissed. Export records the dismissal separately from your observations.':'Saved for this session. Export your portfolio before leaving.');
  }
  function exportWork(extension) {
    const report=createPortfolio({mode,records,snapshot:latest});if(!report.observations.length&&!report.dismissals.length)return;
    const body=extension==='json'?JSON.stringify(report,null,2):portfolioMarkdown(report);
    const blob=new Blob([body],{type:extension==='json'?'application/json;charset=utf-8':'text/markdown;charset=utf-8'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='BIL-Observation-Portfolio-'+new Date().toISOString().slice(0,10)+'.'+extension;
    document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
    text('exportStatus','Export prepared: '+report.observations.length+' reviewed observation'+(report.observations.length===1?'':'s')+'. Dismissals are separate. No media or licensed reference content included.');
  }

  document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>changeMode(button.dataset.mode)));
  $('startMeasurement').addEventListener('click',startMeasurement);
  $('stopMeasurement').addEventListener('click',()=>stopMeasure({message:'Measurement stopped. Your moments and notes remain available.'}));
  $('chooseClip').addEventListener('click',()=>{$('clipFile').value='';$('clipFile').click();});
  $('clipFile').addEventListener('change',()=>chooseFile($('clipFile').files[0]));
  $('cameraConsent').addEventListener('change',()=>{if(!$('cameraConsent').checked&&(stream||cameraPending))stopCamera('Camera consent withdrawn. The camera is stopped.');renderControls();});
  $('startCamera').addEventListener('click',startCamera);$('stopCamera').addEventListener('click',()=>stopCamera('Camera stopped. Your notes remain available.'));
  $('manualMark').addEventListener('click',()=>openReview());$('startManual').addEventListener('click',()=>openReview());
  $('reviewDecision').addEventListener('change',decisionFields);
  $('reviewForm').addEventListener('input',()=>{editorDirty=true;});$('reviewForm').addEventListener('change',()=>{editorDirty=true;});
  $('reviewForm').addEventListener('submit',saveReview);
  $('cancelReview').addEventListener('click',()=>{if(editorDirty&&!window.confirm('Discard the unsaved edits in this observation?'))return;editorDirty=false;selected=null;show('reviewForm',false);show('reviewEmpty',true);renderMoments();});
  $('replayMoment').addEventListener('click',replay);
  $('exportMarkdown').addEventListener('click',()=>exportWork('md'));$('exportJson').addEventListener('click',()=>exportWork('json'));
  $('clearSession').addEventListener('click',()=>{if(!allowClear())return;clearMedia();resetNotes();duration=mode==='demo'?DEMO_LENGTH:0;renderDemo(0);renderControls();status('Session cleared. Choose your next practice when ready.');});
  video.addEventListener('playing',drawClock);
  video.addEventListener('timeupdate',()=>{text('sessionClock',formatTime(getTime()));if(replayEnd!==null&&video.currentTime>=replayEnd){video.pause();replayEnd=null;replayOnly=false;status('Context replay complete. Check your observation against what you saw.');}});
  video.addEventListener('pause',()=>{if(running&&!stopping&&mode==='clip'){latest=engine.add({time:getTime(),valid:false,reason:'paused'});renderReadings();}});
  video.addEventListener('seeking',()=>{if(running&&mode==='clip'){latest=engine.add({time:getTime(),valid:false,reason:'seek'});renderReadings();}});
  video.addEventListener('ended',()=>{if(mode==='clip'&&(running||loading))stopMeasure({message:'Clip finished. Review your moments or play again to collect a new reference.'});});
  document.addEventListener('visibilitychange',()=>{if(document.hidden){if(mode==='camera')stopCamera('Camera stopped because this tab was hidden. Start a new preview when ready.');else stopMeasure({message:'Practice paused while this tab was hidden. Your notes remain available.'});}});
  window.addEventListener('pagehide',()=>{clearMedia();cancelAnimationFrame(demoRaf);cancelAnimationFrame(clockRaf);});
  window.addEventListener('beforeunload',event=>{if(hasWork()){event.preventDefault();event.returnValue='';}});
  renderDemo(0);renderControls();renderReadings();renderMoments();
}
if(typeof document!=='undefined')initialiseLab();
