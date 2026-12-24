import {PulseTracker, BlinkTracker, detectPitch, csvCell, escapeHTML} from './behaviour-read-core.js';

const $ = id => document.getElementById(id);
const video = $('video'), overlay = $('overlay'), ctx = overlay.getContext('2d');
const clamp = (n,a,b) => Math.max(a,Math.min(b,n));
const avg = (...values) => values.reduce((sum,n)=>sum+(Number.isFinite(n)?n:0),0)/values.length;
const median = a => {if(!a.length)return null; const b=[...a].sort((x,y)=>x-y);return b[Math.floor(b.length/2)];};
const esc=escapeHTML;
const fmtT=t=>{t=Math.max(0,Number(t)||0);const m=Math.floor(t/60);return String(m).padStart(2,'0')+':'+(t-m*60).toFixed(1).padStart(4,'0');};
const status=s=>$('status').textContent=s;
const CAL_SECS=20, LIVE_WINDOW=20, TL_SPAN=120, MAX_SECONDS=1800, MAX_BYTES=250*1024*1024;
const VISION_UNAVAILABLE='Manual review is ready. You can mark observations and export notes. Start a new source to retry automatic measurements.';
const LIB='https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21';
const MODEL_ROOT='https://storage.googleapis.com/mediapipe-models/';
const MODELS={face:MODEL_ROOT+'face_landmarker/face_landmarker/float16/1/face_landmarker.task',hand:MODEL_ROOT+'hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',pose:MODEL_ROOT+'pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'};
// Bundle, WASM and face model retain the suite's integrity-checked assets.
// The optional hand/pose model data use fixed official version URLs, not integrity pins.
const HASHES={'vision_bundle.mjs':'QPQSPfzXXPpYrdBGkZzG9S/eZvAJ/1gpl8CbpUxronw=','vision_wasm_internal.js':'SpfiUgulBsaA7Na6as+xRoiK+g4nRtV/IFNSvG67gus=','vision_wasm_internal.wasm':'8A7Ecx+qI7PnFNAOiNTRDi31wKQn06K0rm41Jv3RTvc=','vision_wasm_nosimd_internal.js':'kn3ve0ZcUbhuSzBg+TZGrKTicSH0uPwEg3huQH6pzx8=','vision_wasm_nosimd_internal.wasm':'OCHqmx9/uMVJ7yoGTvXIV1C/N1xUWkn9buoN9EqV8fQ=','face_landmarker.task':'ZBhOIpsmMQe8K4BMZiXbE0H/K7cxh0sLzC/mVE4Lyf8='};
const V={on:false,pitch:null,rate:null,basePitch:null,baseRate:null,level:0};
const MOVEMENTS=[
 {code:'FT',name:'Hand near face',ch:'hand',fixed:.5,hold:.3,val:f=>f.touch==='face'?1:0},
 {code:'FN',name:'Finger near nose',ch:'hand',fixed:.5,hold:.25,val:f=>f.touch==='nose'?1:0},
 {code:'FM',name:'Hand near mouth',ch:'hand',fixed:.5,hold:.25,val:f=>f.touch==='mouth'?1:0},
 {code:'S1',name:'One shoulder raised',ch:'body',fixed:.5,hold:.25,val:f=>f.shoulder==='one'?1:0},
 {code:'S2',name:'Both shoulders raised',ch:'body',fixed:.5,hold:.25,val:f=>f.shoulder==='both'?1:0},
 {code:'VP',name:'Pitch above reference',ch:'voice',fixed:.5,hold:.8,val:()=>V.on&&V.pitch&&V.basePitch&&V.pitch>V.basePitch*1.15?1:0},
 {code:'AP',name:'Audio pace above reference',ch:'voice',fixed:.5,hold:2,val:()=>V.on&&V.rate&&V.baseRate&&V.rate>V.baseRate*1.3?1:0},
 {code:'BN',name:'Brows lowered',ch:'face',min:.4,margin:.2,hold:.25,val:f=>avg(f.b.browDownLeft,f.b.browDownRight)},
 {code:'EN',name:'Eyelids narrowed',ch:'face',min:.45,margin:.2,hold:.3,val:f=>f.blink>.4?0:avg(f.b.eyeSquintLeft,f.b.eyeSquintRight)},
 {code:'LP',name:'Lips pressed',ch:'face',min:.35,margin:.18,hold:.2,val:f=>avg(f.b.mouthPressLeft,f.b.mouthPressRight)},
 {code:'LR',name:'Lips rolled inward',ch:'face',min:.35,margin:.18,hold:.2,val:f=>avg(f.b.mouthRollLower,f.b.mouthRollUpper)},
 {code:'HD',name:'Head angled down',ch:'head',fixed:12,angle:true,hold:.8,val:f=>f.pitch-base.pitch},
 {code:'HB',name:'Head angled back',ch:'head',fixed:10,angle:true,hold:.8,val:f=>base.pitch-f.pitch},
 {code:'HT',name:'Head tilt changed',ch:'head',fixed:10,angle:true,hold:.8,val:f=>Math.abs(f.roll-base.roll)},
 {code:'FD',name:'Face farther from camera',ch:'head',fixed:.5,hold:1.5,val:f=>base.faceW&&f.faceW/base.faceW<1-.12*sensitivity?1:0},
 {code:'BU',name:'Brows raised',ch:'face',min:.4,margin:.25,hold:.15,val:f=>avg(f.b.browOuterUpLeft,f.b.browOuterUpRight,f.b.browInnerUp)}
];
const BARS=[{code:'jaw',name:'Mouth opening',val:b=>b.jawOpen||0},{code:'browup',name:'Brow raising',val:b=>avg(b.browOuterUpLeft,b.browOuterUpRight,b.browInnerUp)},{code:'browdown',name:'Brow lowering',val:b=>avg(b.browDownLeft,b.browDownRight)},{code:'eye',name:'Eyelid closure',val:b=>avg(b.eyeBlinkLeft,b.eyeBlinkRight)},{code:'press',name:'Lip pressing',val:b=>avg(b.mouthPressLeft,b.mouthPressRight)},{code:'corner',name:'Mouth corner lift',val:b=>avg(b.mouthSmileLeft,b.mouthSmileRight)},{code:'asym',name:'Corner asymmetry',val:b=>Math.abs((b.mouthSmileLeft||0)-(b.mouthSmileRight||0))}];
const TAPS_V=[['PA','Pause heard'],['RP','Words repeated'],['QT','Question asked'],['CL','Clarification requested']];
const TAPS_B=[['ND','Head nod'],['SW','Swallow observed'],['HN','Hand movement'],['PS','Posture changed']];
const pulse=new PulseTracker(), blinks=new BlinkTracker();
let models=null, visionUnavailable=false, modelController=null, generation=0, starting=false, running=false, raf=0, sourceStream=null, micStream=null, blobURL=null;
let kind='',sourceName='',mirror=false,showMesh=true,sensitivity=1,T=0,lastFrameWall=0,lastNewFrameWall=0,frameStale=false,lastVideoTime=-1,frameNo=0,fps=0,calibrated=false,calTime=0,calAcc=null,sessionStart=null;
let lastHands=null,lastPose=null,lastBodyTime=-Infinity,lastNose=null,headMovement=0,shoulderReference=null,smooth={};
let events=[],questions=[],activeQ=null,samples=[],transcript=[],lastSample=-Infinity,lastPulse=-Infinity,hrNow=null,lightNow=null,blinkReading=null,lastBlinkCount=0,lastObservedT=null;
let base={pitch:0,roll:0,move:0,faceW:0,det:{},detMean:{}};
const states={};
const roiCanvas=document.createElement('canvas');roiCanvas.width=roiCanvas.height=24;
const roiCtx=roiCanvas.getContext('2d',{willReadFrequently:true});
let audioContext=null,analyser=null,audioNode=null,elementNode=null,audioBuffer=null,voiceHistory=[],paceHistory=[],pitchReference=[],paceReference=[],lastPace=-Infinity,lastPeak=-Infinity,envPrevious=0,envBeforePrevious=0;
let recognition=null,speechOn=false,speechToken=0,audioPending=false,audioGeneration=0,liveTimer=null,liveStarted=0;

$('tiles').innerHTML=MOVEMENTS.map(d=>`<div class="tile" id="t_${d.code}"><div class="c">${d.code}</div><div class="n">${d.name}</div><div class="x">${d.ch}</div></div>`).join('');
$('bars').innerHTML=BARS.map(b=>`<div class="bar"><span>${b.name}</span><span class="t"><i id="bar_${b.code}"></i></span><span class="n" id="value_${b.code}">—</span></div>`).join('');
const tapHTML=list=>list.map(([code,name])=>`<button class="tap" data-code="${code}" disabled><b>${code}</b>${name}</button>`).join('');
$('tapsV').innerHTML=tapHTML(TAPS_V);$('tapsB').innerHTML=tapHTML(TAPS_B);
document.querySelectorAll('.tap').forEach(button=>button.addEventListener('click',()=>{if(!running)return;const item=[...TAPS_V,...TAPS_B].find(x=>x[0]===button.dataset.code);logEvent({code:item[0],name:item[1]},'manual');}));
function hud(text,cls=''){const h=$('hud');h.hidden=!text;h.textContent=text;h.className='hud '+cls;}
function updateButtons(){const ready=$('consent').checked&&!starting;for(const id of ['bCam','bScreen','bFile'])$(id).disabled=!ready;$('bStop').disabled=!running&&!starting;$('bCal').disabled=!running||visionUnavailable;for(const id of ['bQ','bMark'])$(id).disabled=!running;document.querySelectorAll('.tap').forEach(b=>b.disabled=!running);$('bVoice').disabled=!running||starting||audioPending;$('bSr').disabled=!running||kind!=='camera'||!$('speechConsent').checked;const work=!!sessionStart||hasWork();$('bRep').disabled=!work;$('bCsv').disabled=!work;}
function hasWork(){return events.length||questions.length||transcript.length||['reviewObserved','reviewAlternative','reviewQuestion','manualTranscript','qLabel','manualText'].some(id=>$(id).value.trim());}
function resetVision(reason='Waiting for a clear face'){
 pulse.reset(reason);blinks.reset();hrNow=null;lastPulse=-Infinity;lastNose=null;headMovement=0;lastObservedT=null;lastBlinkCount=0;smooth={};blinkReading=null;lightNow=null;
 for(const d of MOVEMENTS){states[d.code]={on:false,since:null,event:null};$('t_'+d.code).classList.remove('lit');}
 for(const id of ['vHr','vBl','vMv','vGz'])$(id).textContent='—';$('sHr').textContent='Unavailable · '+reason;$('sBl').textContent='Waiting for tracked eye time';$('sMv').textContent='Image-plane movement';$('sGz').textContent='Picture direction only';$('dot').style.left='23px';$('dot').style.top='23px';for(const b of BARS){$('bar_'+b.code).style.width='0%';$('value_'+b.code).textContent='—';}ctx?.clearRect(0,0,overlay.width,overlay.height);
}
function resetReference(){calibrated=false;calTime=0;calAcc={n:0,pitch:0,roll:0,move:0,faceW:0,det:{}};for(const d of MOVEMENTS)if(d.fixed==null)calAcc.det[d.code]={n:0,sum:0,square:0};shoulderReference=null;base={pitch:0,roll:0,move:0,faceW:0,det:{},detMean:{}};resetVision(visionUnavailable?'Automatic facial measurements unavailable':'Acquiring a new reference');resetVoice();$('calbar').style.width='0%';}
function resetSession(){events=[];questions=[];activeQ=null;samples=[];transcript=[];T=0;frameNo=0;lastSample=-Infinity;lastVideoTime=-1;lastPulse=-Infinity;fps=0;sessionStart=new Date();$('log').replaceChildren();$('qlog').replaceChildren();$('logEmpty').hidden=false;$('qEmpty').hidden=false;$('trans').innerHTML='<div class="empty">Transcript is off. Add checked words below.</div>';$('qLabel').value='';$('manualText').value='';$('manualTranscript').value='';for(const id of ['reviewObserved','reviewAlternative','reviewQuestion'])$(id).value='';$('bQ').textContent='Mark question';$('bQ').classList.remove('on');resetReference();renderCount();drawTimeline();}

async function fetchAsset(url,type,signal){
 const known=HASHES[url.split('/').pop()];const response=await fetch(url,{signal,mode:'cors',credentials:'omit',referrerPolicy:'no-referrer',...(known?{integrity:'sha256-'+known}:{})});if(!response.ok)throw new Error('Model download unavailable');
 const declared=Number(response.headers.get('content-length')||0);if(declared>25*1024*1024)throw new Error('Model download too large');
 const reader=response.body?.getReader();let bytes;
 if(reader){const chunks=[];let size=0;for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>25*1024*1024){await reader.cancel();throw new Error('Model download too large');}chunks.push(value);}bytes=new Uint8Array(size);let at=0;for(const part of chunks){bytes.set(part,at);at+=part.length;}}
 else {bytes=new Uint8Array(await response.arrayBuffer());if(bytes.byteLength>25*1024*1024)throw new Error('Model download too large');}
 signal.throwIfAborted();return type?URL.createObjectURL(new Blob([bytes],{type})):bytes;
}
async function loadModels(signal,includeBody){
 if(models&&(!includeBody||models.bodyAttempted))return models;
 const urls=[],created=[];let current=models;
 try{
  if(!current){const bundle=await fetchAsset(LIB+'/vision_bundle.mjs','text/javascript',signal);urls.push(bundle);const mp=await import(bundle);const fs=await mp.FilesetResolver.forVisionTasks(LIB+'/wasm');const loader=await fetchAsset(fs.wasmLoaderPath,'text/javascript',signal);urls.push(loader);const wasm=await fetchAsset(fs.wasmBinaryPath,'application/wasm',signal);urls.push(wasm);const fileset={wasmLoaderPath:loader,wasmBinaryPath:wasm};const faceBytes=await fetchAsset(MODELS.face,null,signal);const face=await mp.FaceLandmarker.createFromOptions(fileset,{baseOptions:{modelAssetBuffer:faceBytes,delegate:'CPU'},runningMode:'VIDEO',numFaces:2,outputFaceBlendshapes:true});created.push(face);current={face,hand:null,pose:null,mp,fileset,urls:[...urls],bodyAttempted:false};}
  if(includeBody&&!current.bodyAttempted){
   for(const [name,Class,extra] of [['hand',current.mp.HandLandmarker,{numHands:2}],['pose',current.mp.PoseLandmarker,{numPoses:1}]]){
    try{const data=await fetchAsset(MODELS[name],null,signal);signal.throwIfAborted();current[name]=await Class.createFromOptions(current.fileset,{baseOptions:{modelAssetBuffer:data,delegate:'CPU'},runningMode:'VIDEO',...extra});created.push(current[name]);}
    catch(error){if(signal.aborted)throw error;current[name]=null;}
   }
   current.bodyAttempted=true;
  }
  signal.throwIfAborted();models=current;return models;
 }catch(error){for(const detector of created){try{detector.close();}catch{}if(current?.hand===detector)current.hand=null;if(current?.pose===detector)current.pose=null;}if(current!==models)for(const url of urls)URL.revokeObjectURL(url);throw error;}
}
function closeModels(){if(!models)return;for(const detector of [models.face,models.hand,models.pose])try{detector?.close();}catch{}for(const url of models.urls||[])URL.revokeObjectURL(url);models=null;}
function disableVision(){visionUnavailable=true;finishHeld(T);resetVision('Automatic facial measurements unavailable');lastHands=lastPose=null;lastBodyTime=-Infinity;calibrated=false;$('calbar').style.width='0%';closeModels();hud('Automatic facial measurements unavailable · manual review ready','cal');status(VISION_UNAVAILABLE);updateButtons();}

function resetVoice(){V.pitch=V.rate=V.basePitch=V.baseRate=null;V.level=0;voiceHistory=[];paceHistory=[];pitchReference=[];paceReference=[];lastPace=-Infinity;lastPeak=-Infinity;envPrevious=envBeforePrevious=0;for(const id of ['vPi','vSr'])$(id).textContent='—';$('sPi').textContent=V.on?'Waiting for voiced audio':'Audio off';$('lvl').style.width='0%';}
function disconnectAudio(){try{audioNode?.disconnect();}catch{}try{analyser?.disconnect();}catch{}audioNode=null;V.on=false;resetVoice();if(micStream){micStream.getTracks().forEach(track=>track.stop());micStream=null;}audioContext?.suspend().catch(()=>{});}
async function connectAudio(source,sourceToken=generation){
 if(!audioContext){const AC=window.AudioContext||window.webkitAudioContext;if(!AC)throw new Error('Audio measurements unsupported');audioContext=new AC();analyser=audioContext.createAnalyser();analyser.fftSize=2048;audioBuffer=new Float32Array(analyser.fftSize);}
 await audioContext.resume();if(sourceToken!==generation)throw new DOMException('Aborted','AbortError');try{audioNode?.disconnect();}catch{}try{analyser.disconnect();}catch{}
 if(source==='file'){if(!elementNode)elementNode=audioContext.createMediaElementSource(video);audioNode=elementNode;audioNode.connect(analyser);analyser.connect(audioContext.destination);}
 else {if(!source?.getAudioTracks().length)throw new Error('No audio track');audioNode=audioContext.createMediaStreamSource(source);audioNode.connect(analyser);}
 V.on=true;resetVoice();$('bVoice').textContent='Audio measurements on';$('bVoice').classList.add('on');
}
async function toggleAudio(){
 if(!running||audioPending)return;
 if(V.on){V.on=false;resetVoice();if(micStream){micStream.getTracks().forEach(t=>t.stop());micStream=null;try{audioNode?.disconnect();}catch{}}$('bVoice').textContent=kind==='camera'?'Enable microphone':'Enable audio measurements';$('bVoice').classList.remove('on');return;}
 const token=generation,request=++audioGeneration;let acquired=null;audioPending=true;updateButtons();
 try{
  if(kind==='camera'){acquired=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:false,autoGainControl:false},video:false});if(token!==generation||request!==audioGeneration||!running){acquired.getTracks().forEach(t=>t.stop());return;}await connectAudio(acquired,token);if(token!==generation){acquired.getTracks().forEach(t=>t.stop());return;}micStream=acquired;for(const track of acquired.getAudioTracks())track.addEventListener('ended',()=>{if(token===generation){V.on=false;resetVoice();$('bVoice').textContent='Enable microphone';$('bVoice').classList.remove('on');}});}
  else await connectAudio(kind==='file'?'file':sourceStream,token);
 }catch{acquired?.getTracks().forEach(t=>t.stop());if(token===generation){V.on=false;resetVoice();status(kind==='camera'?'Microphone unavailable or permission declined. Camera practice can continue.':'No usable source audio. For a shared call, select a browser tab and share its audio.');}}
 finally{if(request===audioGeneration){audioPending=false;updateButtons();}}
}
function voiceFrame(t){if(!V.on||!analyser)return;analyser.getFloatTimeDomainData(audioBuffer);let sum=0;for(const x of audioBuffer)sum+=x*x;const rms=Math.sqrt(sum/audioBuffer.length);V.level=clamp((20*Math.log10(rms+1e-6)+60)/60,0,1);const voiced=rms>.009;
 if(voiced){const pitch=detectPitch(audioBuffer,audioContext.sampleRate);if(pitch){voiceHistory.push({t,pitch});if(!V.basePitch){pitchReference.push(pitch);if(pitchReference.length>=100)V.basePitch=median(pitchReference);}}}
 voiceHistory=voiceHistory.filter(x=>x.t>=t-1);V.pitch=voiced&&voiceHistory.length>=4?median(voiceHistory.map(x=>x.pitch)):null;
 if(envPrevious>envBeforePrevious&&envPrevious>rms*1.12&&envPrevious>.012&&t-lastPeak>.12){paceHistory.push(t);lastPeak=t;}envBeforePrevious=envPrevious;envPrevious=rms;paceHistory=paceHistory.filter(at=>at>=t-5);V.rate=voiced&&paceHistory.length>=3?paceHistory.length/5:null;
 if(t-lastPace>1){lastPace=t;if(V.rate&&!V.baseRate){paceReference.push(V.rate);if(paceReference.length>=12)V.baseRate=avg(...paceReference);}}
 $('vPi').textContent=V.pitch?V.pitch.toFixed(0):'—';$('sPi').textContent=V.pitch?(V.basePitch?'Reference '+V.basePitch.toFixed(0)+' Hz':'Collecting a voice reference'):'No stable voiced pitch';$('vSr').textContent=V.rate?V.rate.toFixed(1):'—';$('lvl').style.width=(V.level*100)+'%';
}
function stopSpeech(){speechOn=false;speechToken++;if(recognition){recognition.onend=null;recognition.onresult=null;try{recognition.abort();}catch{}recognition=null;}$('bSr').textContent='Transcript off';$('bSr').classList.remove('on');}
function toggleSpeech(){if(speechOn){stopSpeech();return;}if(!running||kind!=='camera'||!$('speechConsent').checked)return;const SR=window.SpeechRecognition||window.webkitSpeechRecognition;if(!SR){status('Browser microphone transcription is unavailable. Add checked words manually.');return;}const token=++speechToken;recognition=new SR();recognition.continuous=true;recognition.interimResults=false;recognition.lang='en-GB';recognition.onresult=e=>{if(!speechOn||token!==speechToken||!running)return;for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)addWords(e.results[i][0].transcript,'browser microphone');};recognition.onerror=()=>{if(token!==speechToken)return;stopSpeech();status('Transcription stopped or permission was declined. You can add words manually.');};recognition.onend=()=>{if(token!==speechToken)return;stopSpeech();status('Browser transcription ended. Select Transcript to restart when ready.');};try{speechOn=true;recognition.start();$('bSr').textContent='Transcript on';$('bSr').classList.add('on');}catch{stopSpeech();status('Transcription could not start. Add checked words manually.');}}
function addWords(text,source='manual'){text=String(text||'').trim().slice(0,5000);if(!text)return;if(!sessionStart)sessionStart=new Date();if(transcript.length>=1000){status('Transcript limit reached. Export this practice and start a fresh source.');return;}const line={t:T,source,text,question:activeQ?.n||null};transcript.push(line);if(transcript.length===1)$('trans').replaceChildren();const row=document.createElement('div');row.className='tline';const time=document.createElement('time');time.textContent=fmtT(T)+' · '+source+' ';row.append(time,document.createTextNode(text));$('trans').prepend(row);updateButtons();}

function stopSource(message='Feed stopped. Export your notes before leaving.'){
 if($('bManual'))$('bManual').hidden=true;
 generation++;audioGeneration++;audioPending=false;clearTimeout(liveTimer);liveTimer=null;modelController?.abort();modelController=null;starting=false;running=false;cancelAnimationFrame(raf);raf=0;stopSpeech();finishHeld(T);if(activeQ)closeQuestion('Feed stopped');
 const streams=[sourceStream,micStream,video.srcObject];sourceStream=null;micStream=null;for(const stream of streams)stream?.getTracks?.().forEach(t=>t.stop());disconnectAudio();video.pause();video.srcObject=null;if(blobURL){URL.revokeObjectURL(blobURL);blobURL=null;}video.removeAttribute('src');video.load();resetVision('Feed stopped');lastHands=lastPose=null;lastBodyTime=-Infinity;$('chips').hidden=true;$('idle').hidden=false;$('bVoice').textContent='Enable microphone';$('bVoice').classList.remove('on');$('calbar').style.width='0%';hud('Feed stopped');status(message);updateButtons();
}
async function waitForMetadata(signal){if(video.readyState>=1)return;await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>finish(new Error('Video metadata unavailable')),15000);const done=()=>finish();const failed=()=>finish(new Error('Unsupported or unreadable video'));const aborted=()=>finish(new DOMException('Aborted','AbortError'));function finish(error){clearTimeout(timeout);video.removeEventListener('loadedmetadata',done);video.removeEventListener('error',failed);signal.removeEventListener('abort',aborted);error?reject(error):resolve();}video.addEventListener('loadedmetadata',done,{once:true});video.addEventListener('error',failed,{once:true});signal.addEventListener('abort',aborted,{once:true});});}
// Loading the optional detectors must never cancel the underlying video.
async function prepareMeasurements(signal,includeBody){
 const download=new AbortController(),button=$('bManual');
 let skip;
 const manual=new Promise(resolve=>{skip=()=>{resolve(false);download.abort();};});
 const timeout=setTimeout(skip,60000);
 if(button){button.hidden=false;button.addEventListener('click',skip);}
 signal.addEventListener('abort',skip,{once:true});
 try{
  return await Promise.race([manual,loadModels(download.signal,includeBody).then(()=>true,()=>false)]);
 }finally{
  clearTimeout(timeout);
  signal.removeEventListener('abort',skip);
  if(button){button.removeEventListener('click',skip);if(!signal.aborted)button.hidden=true;}
 }
}
async function startSource(nextKind,file){
 if(!$('consent').checked||starting)return;if(hasWork()&&!confirm('Starting a new source clears this tab’s current notes and events. Export first if you want to keep them. Start a new practice?'))return;
 if(nextKind==='file'&&(!file||!file.type.startsWith('video/')||file.size>MAX_BYTES)){status('Choose a video file up to 250 MB.');return;}
 if(nextKind==='screen'&&!navigator.mediaDevices?.getDisplayMedia){status('Call capture requires a supported desktop browser. You can still use your camera or load a recording.');return;}
 if(nextKind==='camera'&&!navigator.mediaDevices?.getUserMedia){status('Camera access is unavailable here. Open the HTTPS app in a supported browser, or load a video.');return;}
 stopSource('Preparing your source…');visionUnavailable=false;hud('Preparing your source…','cal');const token=generation;modelController=new AbortController();const controller=modelController,signal=controller.signal;starting=true;updateButtons();
 try{
  let stream=null;
  if(nextKind==='camera')stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720},facingMode:{ideal:$('facing').value}},audio:false});
  else if(nextKind==='screen')stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:{ideal:30,max:30}},audio:$('shareAudio').checked});
  if(token!==generation||signal.aborted){stream?.getTracks().forEach(t=>t.stop());return;}
  kind=nextKind;mirror=kind==='camera'&&$('facing').value==='user';video.classList.toggle('mirror',mirror);video.controls=kind==='file';video.muted=kind!=='file';video.playbackRate=1;
  if(kind==='file'){blobURL=URL.createObjectURL(file);video.src=blobURL;}else{sourceStream=stream;video.srcObject=stream;for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(token===generation)stopSource('Camera or sharing ended. Your notes remain available to export.');},{once:true});}
  await waitForMetadata(signal);signal.throwIfAborted();if(kind==='file'&&(!Number.isFinite(video.duration)||video.duration<=0||video.duration>MAX_SECONDS))throw new Error('Use a video up to 30 minutes long.');
  if(kind!=='file')await video.play();signal.throwIfAborted();$('idle').hidden=true;hud('Loading automatic measurements…','cal');status('Wait for automatic measurements or start manual review now.');
  const measured=await prepareMeasurements(signal,$('bodyTracking').checked);
  signal.throwIfAborted();if(token!==generation)return;
  visionUnavailable=!measured;
  if(kind!=='file'&&!sourceStream?.getVideoTracks().some(track=>track.readyState==='live'))throw new Error('Video source ended');sourceName=kind==='file'?'Recording: '+file.name:kind==='camera'?'Own camera':'Shared call window';resetSession();
  if(kind==='file'){try{await connectAudio('file');}catch{status('Video is available; audio measurements are not supported by this browser.');}}
  else if(kind==='screen'&&sourceStream.getAudioTracks().length){try{await connectAudio(sourceStream);}catch{}}
  signal.throwIfAborted();if(token!==generation)return;if(kind==='file'){video.currentTime=0;try{await video.play();}catch{}}signal.throwIfAborted();if(token!==generation)return;starting=false;running=true;lastFrameWall=performance.now();lastNewFrameWall=lastFrameWall;frameStale=false;liveStarted=lastFrameWall;if(kind!=='file'){liveTimer=setTimeout(()=>{if(token===generation)stopSource('30-minute live preview limit reached. Export your notes and start a fresh feed.');},MAX_SECONDS*1000);}overlay.width=video.videoWidth;overlay.height=video.videoHeight;$('chips').hidden=false;updateButtons();
  if(kind==='camera')$('bVoice').textContent='Enable microphone';else $('bVoice').textContent=V.on?'Audio measurements on':'Enable audio measurements';
  const bodyNote=$('bodyTracking').checked&&(!models?.hand||!models?.pose)?' Some optional body measurements are unavailable.':'';
  if(visionUnavailable)disableVision();else{hud('Collecting a movement reference…','cal');status('Source ready. Collecting 20 seconds of a clear face for the movement reference.'+bodyNote);}raf=requestAnimationFrame(loop);
 }catch(error){if(token!==generation)return;stopSource(error?.name==='NotAllowedError'?'Permission was declined. Choose a source when you are ready.':error?.name==='AbortError'?'Source preparation stopped. You can try again or use manual notes.':error?.message?.startsWith('Use a video')?error.message:'Source or model could not load. Check browser support and your connection, then try again.');}
 finally{if(token===generation){starting=false;updateButtons();}}
}

function features(result,t,dt){
 const f={valid:false,reason:'Waiting for one clear face',b:{},touch:null,shoulder:null};
 const faces=result?.faceLandmarks;if(faces?.length!==1){f.reason=faces?.length>1?'Multiple faces in view':'No face in view';return f;}
 const lm=faces[0],W=video.videoWidth,H=video.videoHeight;
 if(!lm?.[454]||![1,9,10,33,67,152,234,263,297,454].every(i=>lm[i]&&[lm[i].x,lm[i].y,lm[i].z].every(Number.isFinite)&&lm[i].x>=0&&lm[i].x<=1&&lm[i].y>=0&&lm[i].y<=1)){f.reason='Face is not fully visible';return f;}
 const P=i=>({x:lm[i].x*W,y:lm[i].y*H,z:lm[i].z*W});const left=P(234),right=P(454),top=P(10),chin=P(152),nose=P(1),e0=P(33),e1=P(263);
 f.faceW=Math.hypot(right.x-left.x,right.y-left.y);if(f.faceW<80||f.faceW/W<.12){f.reason='Face too small for measurement';return f;}
 f.valid=true;f.lm=lm;f.nose=nose;f.box={x0:Math.min(left.x,right.x),x1:Math.max(left.x,right.x),y0:top.y,y1:chin.y};
 for(const c of result.faceBlendshapes?.[0]?.categories||[]){const old=smooth[c.categoryName],a=c.categoryName.startsWith('eyeBlink')?1:.5;f.b[c.categoryName]=smooth[c.categoryName]=old==null?c.score:old+(c.score-old)*a;}
 f.blinkValid=Number.isFinite(f.b.eyeBlinkLeft)&&Number.isFinite(f.b.eyeBlinkRight);f.blink=f.blinkValid?avg(f.b.eyeBlinkLeft,f.b.eyeBlinkRight):null;f.roll=Math.atan2(e1.y-e0.y,e1.x-e0.x)*180/Math.PI;f.pitch=Math.atan2(chin.z-top.z,chin.y-top.y)*180/Math.PI;
 const speed=lastNose&&dt>0?Math.hypot(nose.x-lastNose.x,nose.y-lastNose.y)/f.faceW/dt:0;headMovement+=(clamp(speed,0,5)-headMovement)*Math.min(1,dt/.6);lastNose=nose;f.move=headMovement;f.instantMove=speed;
 f.gh=((f.b.eyeLookOutLeft||0)+(f.b.eyeLookInRight||0)-(f.b.eyeLookInLeft||0)-(f.b.eyeLookOutRight||0))/2;f.gv=avg(f.b.eyeLookUpLeft,f.b.eyeLookUpRight)-avg(f.b.eyeLookDownLeft,f.b.eyeLookDownRight);
 if(lastPose&&t-lastBodyTime<.5){const a=lastPose[11],b=lastPose[12];if(a&&b&&(a.visibility??0)>.6&&(b.visibility??0)>.6){const span=Math.hypot((a.x-b.x)*W,(a.y-b.y)*H);if(span>40){const ay=a.y*H,by=b.y*H;if(!shoulderReference)shoulderReference={a:ay,b:by};const ra=(shoulderReference.a-ay)/span,rb=(shoulderReference.b-by)/span;f.shoulders={a:{x:a.x*W,y:ay},b:{x:b.x*W,y:by}};if(ra>.07*sensitivity&&rb>.07*sensitivity)f.shoulder='both';else if((ra>.07*sensitivity&&rb<.03*sensitivity)||(rb>.07*sensitivity&&ra<.03*sensitivity))f.shoulder='one';shoulderReference.a+=(ay-shoulderReference.a)*Math.min(1,dt/15);shoulderReference.b+=(by-shoulderReference.b)*Math.min(1,dt/15);}}}
 if(lastHands&&t-lastBodyTime<.5){const mouth=P(13);for(const hand of lastHands)for(const i of [4,8,12,16,20]){const p=hand[i];if(!p)continue;const x=p.x*W,y=p.y*H;const nearNose=Math.hypot(x-nose.x,y-nose.y)/f.faceW,nearMouth=Math.hypot(x-mouth.x,y-mouth.y)/f.faceW;if(nearNose<.16)f.touch='nose';else if(nearMouth<.2&&!f.touch)f.touch='mouth';else if(!f.touch&&x>f.box.x0&&x<f.box.x1&&y>top.y&&y<chin.y)f.touch='face';}}
 const a=P(67),b=P(297),brow=P(9);f.roi={x:Math.min(a.x,b.x),y:top.y+(brow.y-top.y)*.3,w:Math.abs(b.x-a.x),h:(brow.y-top.y)*.7};
 return f;
}
function samplePulse(f,t,dt){
 let reason='';const r=f.roi;
 if(!f.valid)reason=f.reason;else if(kind==='file'&&video.playbackRate!==1)reason='Use normal-speed playback';else if(f.touch)reason='Face partly covered';else if(dt>.2||fps<15)reason='Frame rate too low';else if(f.instantMove>.35||f.move>.18)reason='Hold still for a pulse estimate';else if(!r||r.w<20||r.h<8||r.x<0||r.y<0||r.x+r.w>video.videoWidth||r.y+r.h>video.videoHeight)reason='Forehead not clear';
 let value=null;
 if(!reason){try{roiCtx.drawImage(video,r.x,r.y,r.w,r.h,0,0,24,24);const pixels=roiCtx.getImageData(0,0,24,24).data;let red=0,green=0,clipped=0;for(let i=0;i<pixels.length;i+=4){red+=pixels[i];green+=pixels[i+1];if(pixels[i]<5||pixels[i]>250||pixels[i+1]<5||pixels[i+1]>250)clipped++;}red/=576;green/=576;lightNow=green;if(red<30||green<35||red>235||green>235||clipped/576>.025)reason='Lighting not usable';else value=green/red;}catch{reason='Pixels unavailable';}}
 if(reason){pulse.add({t,valid:false,reason});hrNow=null;$('vHr').textContent='—';$('sHr').textContent='Unavailable · '+reason;lastPulse=-Infinity;return;}
 pulse.add({t,value,valid:true});
 if(t-lastPulse>=1){lastPulse=t;const p=pulse.result(t);hrNow=Number.isFinite(p.bpm)?p.bpm:null;$('vHr').textContent=hrNow==null?'—':Math.round(hrNow);$('sHr').textContent=hrNow==null?'Unavailable · '+String(p.reason||'Collecting signal').replaceAll('-',' '):'Experimental · signal screened, accuracy unverified';}
}
function calibrate(f,dt){if(!f.valid||f.touch)return;calTime+=Math.min(dt,.15);calAcc.n++;for(const k of ['pitch','roll','move','faceW'])calAcc[k]+=f[k]||0;for(const d of MOVEMENTS){const a=calAcc.det[d.code];if(a){const n=d.val(f);a.n++;a.sum+=n;a.square+=n*n;}}$('calbar').style.width=(Math.min(1,calTime/CAL_SECS)*100)+'%';hud('Reference '+Math.ceil(Math.max(0,CAL_SECS-calTime))+'s of tracked view','cal');if(calTime<CAL_SECS)return;for(const k of ['pitch','roll','move','faceW'])base[k]=calAcc[k]/calAcc.n;for(const d of MOVEMENTS){const a=calAcc.det[d.code];if(a?.n){const mean=a.sum/a.n,sd=Math.sqrt(Math.max(0,a.square/a.n-mean*mean));base.detMean[d.code]=mean;base.det[d.code]=Math.max(d.min,mean+Math.max(3*sd,d.margin));}}calibrated=true;$('calbar').style.width='0%';status('Movement reference ready. Check each suggested observation against the source.');}
function finishHeld(t){for(const d of MOVEMENTS){const st=states[d.code];if(st?.event&&st.on){st.event.held=Math.max(0,t-st.event.t);if(st.event.cell)st.event.cell.textContent=st.event.held.toFixed(1)+'s';}states[d.code]={on:false,since:null,event:null};$('t_'+d.code).classList.remove('lit');}}
function detectMovement(f,t){for(const d of MOVEMENTS){const st=states[d.code]||(states[d.code]={on:false,since:null,event:null});const usable=d.ch==='voice'?V.on:d.ch==='hand'?f.valid&&!!lastHands:d.ch==='body'?f.valid&&!!f.shoulders:f.valid&&!f.touch;const threshold=d.fixed!=null?d.fixed*(d.angle?sensitivity:1):base.detMean[d.code]+(base.det[d.code]-base.detMean[d.code])*sensitivity;const value=usable?d.val(f):0;const above=usable&&Number.isFinite(value)&&value>threshold*(st.on ? .8 : 1);if(above){if(st.since==null)st.since=t;if(!st.on&&t-st.since>=d.hold){st.on=true;st.event=logEvent(d,d.ch==='voice'?'audio model':'vision model');$('t_'+d.code).classList.add('lit');}}else{st.since=null;if(st.on){st.on=false;if(st.event){st.event.held=Math.max(0,t-st.event.t);if(st.event.cell)st.event.cell.textContent=st.event.held.toFixed(1)+'s';}$('t_'+d.code).classList.remove('lit');}}}}
function logEvent(def,source){if(events.length>=5000){status('Event limit reached. Export your notes and start a fresh practice.');return null;}const event={t:T,code:def.code,name:def.name,source,question:activeQ?.n||null,held:null};events.push(event);const row=document.createElement('tr');row.innerHTML=`<td>${fmtT(event.t)}</td><td><b>${esc(event.code)}</b></td><td class="wrapc">${esc(event.name)}</td><td></td><td>${esc(source)}</td><td>${event.question||''}</td>`;event.cell=row.children[3];if(kind==='file'){row.classList.add('seek');row.title='Seek to this recorded moment';row.tabIndex=0;row.addEventListener('click',()=>seekTo(event.t));row.addEventListener('keydown',e=>{if(e.key==='Enter')seekTo(event.t);});}$('log').prepend(row);while($('log').children.length>400)$('log').lastChild.remove();$('logEmpty').hidden=true;renderCount();updateButtons();return event;}
function renderCount(){const selected=activeQ?events.filter(e=>e.question===activeQ.n):events.filter(e=>e.t>T-LIVE_WINDOW&&e.t<=T);$('gTitle').textContent=activeQ?`Question ${activeQ.n} · ${fmtT(T-activeQ.start)}`:`Observations, last ${LIVE_WINDOW}s`;$('gNum').textContent=String(selected.length);$('gVerdict').textContent='Unweighted descriptive event count';const counts={};for(const e of selected)counts[e.code]=(counts[e.code]||0)+1;$('gCodes').textContent=Object.entries(counts).map(([c,n])=>c+' ×'+n).join(' · ');}
function closeQuestion(note=''){if(!activeQ)return;const q=activeQ;q.end=T;q.length=Math.max(0,T-q.start);q.note=note;q.events=events.filter(e=>e.question===q.n).length;q.observations=[...new Set(events.filter(e=>e.question===q.n).map(e=>e.name))];questions.push(q);activeQ=null;const row=document.createElement('tr');row.innerHTML=`<td>${q.n}</td><td>${fmtT(q.start)}</td><td>${q.length.toFixed(1)}s</td><td>${q.events}</td><td class="wrapc">${esc(q.label||'Question '+q.n)}${note?'<br>'+esc(note):''}<br>${q.observations.map(esc).join(', ')||'No marks'}</td>`;if(kind==='file'){row.classList.add('seek');row.tabIndex=0;row.addEventListener('click',()=>seekTo(q.start));row.addEventListener('keydown',e=>{if(e.key==='Enter')seekTo(q.start);});}$('qlog').prepend(row);$('qEmpty').hidden=true;$('qLabel').value='';$('bQ').textContent='Mark question';$('bQ').classList.remove('on');renderCount();}
function toggleQuestion(){if(!running)return;if(activeQ){closeQuestion();return;}activeQ={n:questions.length+1,label:$('qLabel').value.trim().slice(0,300),start:T};$('bQ').textContent='End answer';$('bQ').classList.add('on');renderCount();}
function seekTo(time){if(kind!=='file'||!running)return;video.currentTime=clamp(time,0,video.duration||time);}
function renderVitals(f,t){
 const chip=(id,text,good)=>{$(id).textContent=text;$(id).className='chip '+(good?'ok':'bad');};chip('cFps',Math.round(fps)+' fps',fps>=15);chip('cFace',f.valid?'One face':'Face unavailable',f.valid);chip('cLight',lightNow==null?'Light —':lightNow<35?'Low light':lightNow>235?'Bright light':'Light usable',lightNow!=null&&lightNow>=35&&lightNow<=235);chip('cMic',V.on?'Audio on':'Audio off',V.on);
 $('clock').textContent=fmtT(t);if(!f.valid)return;if(f.touch){for(const id of ['vBl','vMv','vGz'])$(id).textContent='—';$('sBl').textContent='Face partly covered';for(const b of BARS){$('bar_'+b.code).style.width='0%';$('value_'+b.code).textContent='—';}return;}
 $('vBl').textContent=Number.isFinite(blinkReading?.rate)?blinkReading.rate.toFixed(1):'—';$('sBl').textContent=Number.isFinite(blinkReading?.rate)?`${blinkReading.count} blinks / ${blinkReading.observedSeconds.toFixed(1)}s tracked`:'Collecting tracked eye time';$('vMv').textContent=f.move.toFixed(2);
 const hx=mirror?-f.gh:f.gh,vy=f.gv;$('dot').style.left=(23+clamp(hx*2,-1,1)*21)+'px';$('dot').style.top=(23-clamp(vy*2,-1,1)*21)+'px';$('vGz').textContent=vy>.22?'Up':vy<-.25?'Down':Math.abs(hx)>.22?(hx>0?'Picture right':'Picture left'):'Centre';$('sGz').textContent='Approximate picture direction';
 for(const b of BARS){const value=clamp(b.val(f.b),0,1);$('bar_'+b.code).style.width=(value*100)+'%';$('value_'+b.code).textContent=Math.round(value*100);}
}
function draw(f){const W=overlay.width,H=overlay.height,X=x=>mirror?W-x:x,u=Math.max(1,W/640);ctx.clearRect(0,0,W,H);if(!f.valid)return;
 if(showMesh){ctx.fillStyle='rgba(79,209,197,.55)';for(const point of f.lm)ctx.fillRect(X(point.x*W)-u/2,point.y*H-u/2,u,u);if(f.lm.length>473){ctx.fillStyle='#f2b441';for(const i of [468,473]){ctx.beginPath();ctx.arc(X(f.lm[i].x*W),f.lm[i].y*H,2.5*u,0,Math.PI*2);ctx.fill();}}if(f.roi){ctx.strokeStyle='rgba(111,207,127,.7)';ctx.lineWidth=u;ctx.strokeRect(mirror?W-f.roi.x-f.roi.w:f.roi.x,f.roi.y,f.roi.w,f.roi.h);}if(f.shoulders){ctx.strokeStyle='#6aa9ff';ctx.lineWidth=2*u;ctx.beginPath();ctx.moveTo(X(f.shoulders.a.x),f.shoulders.a.y);ctx.lineTo(X(f.shoulders.b.x),f.shoulders.b.y);ctx.stroke();}if(lastHands&&T-lastBodyTime<.5){ctx.fillStyle='rgba(242,180,65,.7)';for(const hand of lastHands)for(const point of hand)ctx.fillRect(X(point.x*W)-u,point.y*H-u,2*u,2*u);}}
 const box=f.box,pad=f.faceW*.1,x0=Math.min(X(box.x0),X(box.x1))-pad,x1=Math.max(X(box.x0),X(box.x1))+pad,y0=box.y0-pad,y1=box.y1+pad,length=f.faceW*.14;ctx.strokeStyle='#4fd1c5';ctx.lineWidth=2*u;ctx.beginPath();for(const [x,y,dx,dy] of [[x0,y0,1,1],[x1,y0,-1,1],[x0,y1,1,-1],[x1,y1,-1,-1]]){ctx.moveTo(x+dx*length,y);ctx.lineTo(x,y);ctx.lineTo(x,y+dy*length);}ctx.stroke();
 ctx.font=`600 ${12*u}px ui-monospace,monospace`;ctx.textBaseline='top';MOVEMENTS.filter(d=>states[d.code]?.on).slice(0,5).forEach((d,i)=>{const text=d.code+' '+d.name,width=ctx.measureText(text).width,x=clamp(x1+8*u,4,W-width-8),y=clamp(y0+i*20*u,38*u,H-22*u);ctx.fillStyle='rgba(10,14,17,.85)';ctx.fillRect(x-3*u,y-2*u,width+6*u,18*u);ctx.fillStyle='#dce7eb';ctx.fillText(text,x,y);});
}
function questionSnapshot(){return [...questions,...(activeQ?[{...activeQ,end:T,length:Math.max(0,T-activeQ.start),events:events.filter(e=>e.question===activeQ.n).length,observations:[...new Set(events.filter(e=>e.question===activeQ.n).map(e=>e.name))],note:'Open window at export'}]:[])];}
function drawTimeline(){const c=$('tl'),dpr=Math.min(devicePixelRatio||1,2),w=c.clientWidth,h=c.clientHeight;if(!w||!h)return;c.width=Math.round(w*dpr);c.height=Math.round(h*dpr);const g=c.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);const begin=Math.max(0,T-TL_SPAN),span=Math.max(15,Math.min(TL_SPAN,T)),x=t=>(t-begin)/span*w,top=8,bottom=h-24,y=bpm=>bottom-clamp((bpm-45)/135,0,1)*(bottom-top);g.clearRect(0,0,w,h);g.fillStyle='#2a2030';for(const q of questionSnapshot()){if(q.end<begin)continue;g.fillRect(x(Math.max(begin,q.start)),top,Math.max(2,x(q.end)-x(Math.max(begin,q.start))),bottom-top);g.fillStyle='#b79ad0';g.font='10px ui-monospace,monospace';g.fillText('Q'+q.n,Math.max(2,x(q.start)+3),top+11);g.fillStyle='#2a2030';}g.strokeStyle='#23313b';g.beginPath();g.moveTo(0,bottom);g.lineTo(w,bottom);g.stroke();g.fillStyle='#7f939e';g.font='9px ui-monospace,monospace';g.fillText('180 bpm',2,top+9);g.fillText('45 bpm',2,bottom-2);g.strokeStyle='#6aa9ff';g.lineWidth=1.5;g.beginPath();let connected=false;for(const sample of samples.filter(s=>s.t>=begin&&s.t<=T)){if(sample.pulse==null){connected=false;continue;}if(connected)g.lineTo(x(sample.t),y(sample.pulse));else g.moveTo(x(sample.t),y(sample.pulse));connected=true;}g.stroke();g.fillStyle='#4fd1c5';for(const event of events){if(event.t<begin||event.t>T)continue;g.beginPath();g.arc(x(event.t),bottom+11,2.5,0,Math.PI*2);g.fill();}g.fillStyle='#7f939e';g.fillText(fmtT(begin),3,h-1);g.fillText(fmtT(T),Math.max(0,w-54),h-1);}

const frameCanvas=document.createElement('canvas'),frameCtx=frameCanvas.getContext('2d',{alpha:false});
function sampleFrame(){if(T-lastSample>=.5||T<lastSample){lastSample=T;samples.push({t:T,pulse:hrNow,blinkRate:blinkReading?.rate??null,pitch:V.pitch});if(samples.length>7200)samples.shift();drawTimeline();}}
function manualFrame(){$('clock').textContent=fmtT(T);voiceFrame(T);for(const [id,text] of [['cFps',Math.round(fps)+' fps'],['cFace','Automatic vision unavailable'],['cLight','Light —'],['cMic',V.on?'Audio on':'Audio off']]){$(id).textContent=text;$(id).className='chip '+(id==='cFps'||id==='cMic'&&V.on?'ok':'bad');}hud('Automatic facial measurements unavailable · manual review ready','cal');renderCount();sampleFrame();}
function loop(now){
 raf=0;if(!running)return;raf=requestAnimationFrame(loop);
 const noFrame=video.paused||video.ended||video.seeking||video.readyState<2||video.currentTime===lastVideoTime;
 if(noFrame){if(now-lastNewFrameWall>500&&!frameStale){frameStale=true;finishHeld(T);resetVision('No new video frames');resetVoice();lastHands=lastPose=null;lastBodyTime=-Infinity;fps=0;for(const [id,text] of [['cFps','No new frames'],['cFace','Face unavailable'],['cLight','Light —']]){$(id).textContent=text;$(id).className='chip bad';}samples.push({t:T,pulse:null,blinkRate:null,pitch:null});if(samples.length>7200)samples.shift();drawTimeline();hud('Waiting for new video frames','cal');}return;}
 lastNewFrameWall=now;frameStale=false;const lastMedia=lastVideoTime;lastVideoTime=video.currentTime;const wallDt=(now-lastFrameWall)/1000;lastFrameWall=now;T=kind==='file'?video.currentTime:(now-liveStarted)/1000;const dt=kind==='file'&&lastMedia>=0?video.currentTime-lastMedia:wallDt;
 if(T>=MAX_SECONDS){stopSource('30-minute practice limit reached. Export your notes and start a fresh source.');return;}if(!(dt>0)||dt>.5){finishHeld(T);resetVision('Timeline interrupted');return;}
 fps=fps?fps*.9+(1/dt)*.1:1/dt;frameNo++;if(overlay.width!==video.videoWidth||overlay.height!==video.videoHeight){overlay.width=video.videoWidth;overlay.height=video.videoHeight;}
 if(kind==='file'&&video.playbackRate!==1){resetVision('Use normal-speed playback');return;}
 if(visionUnavailable){manualFrame();return;}
 let result;
 try{const scale=Math.min(1,640/Math.max(video.videoWidth,video.videoHeight));frameCanvas.width=Math.max(1,Math.round(video.videoWidth*scale));frameCanvas.height=Math.max(1,Math.round(video.videoHeight*scale));frameCtx.drawImage(video,0,0,frameCanvas.width,frameCanvas.height);result=models.face.detectForVideo(frameCanvas,now);if(frameNo%5===0){lastHands=models.hand?.detectForVideo(frameCanvas,now)?.landmarks||null;lastPose=models.pose?.detectForVideo(frameCanvas,now)?.landmarks?.[0]||null;lastBodyTime=T;}}
 catch{disableVision();manualFrame();return;}
 voiceFrame(T);const f=features(result,T,dt);
 if(!f.valid){finishHeld(T);resetVision(f.reason);pulse.add({t:T,valid:false,reason:f.reason});blinks.add({t:T,valid:false});if(!calibrated){calTime=0;calAcc={n:0,pitch:0,roll:0,move:0,faceW:0,det:{}};for(const d of MOVEMENTS)if(d.fixed==null)calAcc.det[d.code]={n:0,sum:0,square:0};}hud(f.reason,'cal');}
 else if(f.touch){pulse.add({t:T,valid:false,reason:'Face partly covered'});blinks.add({t:T,valid:false});hrNow=null;blinkReading=null;lastPulse=-Infinity;$('vHr').textContent='—';$('sHr').textContent='Unavailable · Face partly covered';if(calibrated)detectMovement(f,T);hud('Hand near face · facial readings paused','cal');}
 else {blinkReading=blinks.add({t:T,closure:f.blink,valid:f.blinkValid});if(blinkReading.totalCount>lastBlinkCount){logEvent({code:'BL',name:'Blink observed'},'vision model');}lastBlinkCount=blinkReading.totalCount;samplePulse(f,T,dt);if(!calibrated)calibrate(f,dt);else{detectMovement(f,T);hud(activeQ?'Question '+activeQ.n+' open':'Observation live','live');}}
 renderVitals(f,T);draw(f);if(frameNo%5===0)renderCount();sampleFrame();
}

const stamp=()=> (sessionStart||new Date()).toISOString().slice(0,16).replace(/[:T]/g,'-');
function notes(){return {observed:$('reviewObserved').value,alternative:$('reviewAlternative').value,nextQuestion:$('reviewQuestion').value,draftQuestion:$('qLabel').value,draftObservation:$('manualText').value,draftTranscript:$('manualTranscript').value};}
function buildReport(){const q=questionSnapshot(),n=notes(),counts={};for(const e of events){const key=e.code+'|'+e.name;if(!counts[key])counts[key]={code:e.code,name:e.name,count:0};counts[key].count++;}const estimates=samples.filter(s=>s.pulse!=null);return `<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Behaviour Read practice report</title><style>body{font:15px/1.5 system-ui,sans-serif;max-width:1000px;margin:30px auto;padding:0 20px;color:#18232c}h1{font-size:24px}h2{font-size:17px;margin-top:26px}table{border-collapse:collapse;width:100%;font-size:12px}th,td{padding:6px;text-align:left;border-bottom:1px solid #ddd;vertical-align:top}p{white-space:pre-wrap}.note{padding:12px;border:1px solid #ddd;background:#f5f7f8}@media print{body{margin:0}thead{display:table-header-group}}</style></head><body><h1>Behaviour Read Live · practice report</h1><p>${esc($('subj').value||'Untitled practice')}<br>${esc((sessionStart||new Date()).toLocaleString('en-GB'))}<br>${esc(sourceName||'Manual notes')} · source position ${fmtT(T)}</p><p class="note">Descriptive observations and your own notes. Automatic markers require review. No person is scored. Pulse is an experimental camera estimate, not a medical measurement; signal screening does not establish accuracy. Media and face coordinates are not included.</p>${visionUnavailable?'<p class="note">Automatic facial and body measurements became unavailable. Video, audio and manual review remained available.</p>':''}<h2>Summary</h2><p>${events.length} observation events · ${q.length} question windows · ${transcript.length} transcript entries<br>${estimates.length?estimates.length+' experimental pulse samples available':'No usable pulse estimates in this practice'}</p><h2>Your review</h2><h3>What I observed</h3><p>${esc(n.observed||'Not entered')}</p><h3>Another possible explanation</h3><p>${esc(n.alternative||'Not entered')}</p><h3>My next question</h3><p>${esc(n.nextQuestion||'Not entered')}</p><h3>Unadded drafts</h3><p>These drafts were typed but not added to a timestamped event or question window.\nQuestion label: ${esc(n.draftQuestion||'None')}\nObservation: ${esc(n.draftObservation||'None')}\nTranscript: ${esc(n.draftTranscript||'None')}</p><h2>Question windows</h2><table><thead><tr><th>Q</th><th>Label</th><th>Start</th><th>Length</th><th>Event count</th><th>Observations</th></tr></thead><tbody>${q.map(row=>`<tr><td>${row.n}</td><td>${esc(row.label)}${row.note?'<br>'+esc(row.note):''}</td><td>${fmtT(row.start)}</td><td>${row.length.toFixed(1)}s</td><td>${row.events}</td><td>${row.observations.map(esc).join(', ')}</td></tr>`).join('')}</tbody></table><h2>Observation counts</h2><table><thead><tr><th>Code</th><th>Observation</th><th>Count</th></tr></thead><tbody>${Object.values(counts).map(row=>`<tr><td>${esc(row.code)}</td><td>${esc(row.name)}</td><td>${row.count}</td></tr>`).join('')}</tbody></table><h2>Event log</h2><table><thead><tr><th>At</th><th>Observation</th><th>Source</th><th>Held</th><th>Q</th></tr></thead><tbody>${events.map(e=>`<tr><td>${fmtT(e.t)}</td><td>${esc(e.name)}</td><td>${esc(e.source)}</td><td>${e.held==null?'':e.held.toFixed(1)+'s'}</td><td>${e.question||''}</td></tr>`).join('')}</tbody></table><h2>Transcript / checked words</h2><p>Browser microphone transcripts may contain errors and cannot separate speakers. Manual entries are supplied by the reviewer.</p><table><thead><tr><th>At</th><th>Source</th><th>Words</th><th>Q</th></tr></thead><tbody>${transcript.map(line=>`<tr><td>${fmtT(line.t)}</td><td>${esc(line.source)}</td><td>${esc(line.text)}</td><td>${line.question||''}</td></tr>`).join('')}</tbody></table><h2>Sampled measurements</h2><p>Unavailable readings are blank. Blink rate uses tracked eye time. Pulse values are experimental and must not guide health decisions.</p><table><thead><tr><th>At</th><th>Pulse estimate (bpm)</th><th>Blinks/min</th><th>Pitch (Hz)</th></tr></thead><tbody>${samples.map(s=>`<tr><td>${fmtT(s.t)}</td><td>${s.pulse==null?'':Math.round(s.pulse)}</td><td>${s.blinkRate==null?'':s.blinkRate.toFixed(1)}</td><td>${s.pitch==null?'':Math.round(s.pitch)}</td></tr>`).join('')}</tbody></table></body></html>`;}
function buildCSV(){const rows=[['section','time_seconds','code','description','source','question','held_seconds']];for(const e of events)rows.push(['event',e.t.toFixed(3),e.code,e.name,e.source,e.question||'',e.held==null?'':e.held.toFixed(3)]);rows.push([],['section','question','label','start_seconds','length_seconds','event_count','observations','note']);for(const q of questionSnapshot())rows.push(['question',q.n,q.label,q.start.toFixed(3),q.length.toFixed(3),q.events,q.observations.join('; '),q.note||'']);rows.push([],['section','time_seconds','source','text','question']);for(const line of transcript)rows.push(['transcript',line.t.toFixed(3),line.source,line.text,line.question||'']);rows.push([],['section','time_seconds','experimental_pulse_bpm','estimated_blinks_per_minute','voice_pitch_hz']);for(const s of samples)rows.push(['measurement',s.t.toFixed(3),s.pulse==null?'':Math.round(s.pulse),s.blinkRate==null?'':s.blinkRate.toFixed(2),s.pitch==null?'':Math.round(s.pitch)]);rows.push([],['section','field','text']);for(const [key,value] of Object.entries(notes()))rows.push(['review',key,value]);rows.push(['notice','pulse','Experimental camera estimate; not a medical measurement. Unavailable readings are blank.']);if(visionUnavailable)rows.push(['notice','automatic_vision','Automatic facial and body measurements became unavailable; video, audio and manual review remained available.']);return rows.map(row=>row.map(csvCell).join(',')).join('\r\n');}
function download(name,text,type){const url=URL.createObjectURL(new Blob([text],{type}));const link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}

$('consent').addEventListener('change',()=>{
 if(!$('consent').checked&&(running||starting))stopSource('Consent unchecked. Feed stopped.');
 else if(!running&&!starting)status($('consent').checked?'Choose your camera, a call window or a video.':'Confirm consent below to get started.');
 updateButtons();
});
$('bCam').addEventListener('click',()=>startSource('camera'));
$('bScreen').addEventListener('click',()=>startSource('screen'));
$('bFile').addEventListener('click',()=>{if($('consent').checked)$('file').click();});
$('file').addEventListener('change',e=>{const file=e.target.files?.[0];e.target.value='';if(file)startSource('file',file);});
$('bStop').addEventListener('click',()=>stopSource());
$('bCal').addEventListener('click',()=>{if(activeQ)closeQuestion('Reference reset');finishHeld(T);resetReference();status('Collecting a new movement reference from 20 seconds of tracked view.');});
$('bMesh').addEventListener('click',()=>{showMesh=!showMesh;$('bMesh').textContent=showMesh?'Mesh on':'Mesh off';$('bMesh').classList.toggle('on',showMesh);$('bMesh').setAttribute('aria-pressed',String(showMesh));if(!showMesh)ctx.clearRect(0,0,overlay.width,overlay.height);});
$('bVoice').addEventListener('click',toggleAudio);$('bSr').addEventListener('click',toggleSpeech);
$('speechConsent').addEventListener('change',()=>{if(!$('speechConsent').checked)stopSpeech();updateButtons();});
$('sens').addEventListener('input',()=>{sensitivity=2-Number($('sens').value);$('sensV').textContent=sensitivity<.95?'high':sensitivity>1.05?'low':'standard';});
$('bQ').addEventListener('click',toggleQuestion);$('bMark').addEventListener('click',()=>{const text=$('manualText').value.trim();if(running&&text){logEvent({code:'NOTE',name:text},'manual');$('manualText').value='';}});
$('bWords').addEventListener('click',()=>{const text=$('manualTranscript').value.trim();if(text){addWords(text);$('manualTranscript').value='';}});
for(const id of ['reviewObserved','reviewAlternative','reviewQuestion','manualTranscript'])$(id).addEventListener('input',updateButtons);
$('bRep').addEventListener('click',()=>download('behaviour-read-report-'+stamp()+'.html',buildReport(),'text/html;charset=utf-8'));
$('bCsv').addEventListener('click',()=>download('behaviour-read-'+stamp()+'.csv',buildCSV(),'text/csv;charset=utf-8'));
addEventListener('keydown',e=>{if(e.code==='Space'&&!/INPUT|TEXTAREA|SELECT|BUTTON|VIDEO|A/.test(e.target.tagName)&&!e.target.isContentEditable){e.preventDefault();toggleQuestion();}});
video.addEventListener('seeking',()=>{if(!running||kind!=='file')return;if(activeQ)closeQuestion('Window closed before seek');finishHeld(T);T=video.currentTime;lastVideoTime=-1;resetReference();drawTimeline();status(visionUnavailable?VISION_UNAVAILABLE:'Seek changed the source position. Collecting a fresh movement reference.');});
video.addEventListener('ratechange',()=>{if(running&&kind==='file'){finishHeld(T);resetReference();status(video.playbackRate===1?(visionUnavailable?VISION_UNAVAILABLE:'Normal speed restored. Collecting a fresh reference.'):'Use normal-speed playback for measurements.');}});
video.addEventListener('pause',()=>{if(running&&kind==='file'){finishHeld(T);resetVision('Playback paused');resetVoice();}});
video.addEventListener('ended',()=>{if(running&&kind==='file')stopSource('Recording ended. Your notes and measurements are available to export.');});
video.addEventListener('error',()=>{if(running)stopSource('The video could not be played. Try an MP4 or WebM supported by your browser.');});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(running||starting))stopSource('Feed stopped because this page was hidden. Your notes remain available to export.');});
addEventListener('pagehide',()=>{stopSource();closeModels();audioContext?.close().catch(()=>{});});
addEventListener('beforeunload',e=>{if(hasWork()){e.preventDefault();e.returnValue='';}});
addEventListener('resize',drawTimeline);
resetReference();updateButtons();drawTimeline();
