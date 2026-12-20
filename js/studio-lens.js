// Shared by the clip player and the lab. Display controls never start a camera,
// send a frame or feed the contrast treatment back into the measurement model.
import {drawCloseups,drawManualCloseup} from './studio-face.js';
import {faceRatios} from './video-face.js';
import {paintDemoEyes,paintDemoMouth} from './studio-demo.js';
import {addReading,drawTrace} from './studio-trace.js';

const set = (el,str) => { if(el.textContent!==str)el.textContent=str; };
const pressed = (btn,value) => btn.setAttribute('aria-pressed',String(value));
function wipe(c){ c.getContext('2d')?.clearRect(0,0,c.width,c.height); }
function timecode(t) {
  const tenths=Math.floor(t*10+1e-6);
  return String(Math.floor(tenths/600)).padStart(2,'0')+':'+String(Math.floor(tenths/10)%60).padStart(2,'0')+'.'+tenths%10;
}

export function mountLens({video, getTime, seek, toggle, playing, demoAt, side, make, button, canvas, header}) {
  let mode='', manual=false, tracking=false, measuring=false, x=.5, y=.5;
  let region='both', guides=true, contrast=false, demoSample=null;
  const history=[];
  const lens=make(side,'section','box');
  lens.classList.add('ins-lens');
  const top=header(lens,'Eye detail');
  const manualBtn=button(top,'Manual zoom',()=>{
    manual=!manual; display(); drawManual();
  },'link');
  const expand=button(top,'Expand',open,'expand');
  expand.setAttribute('aria-haspopup','dialog');
  const holder=make(lens,'div','holder');
  const body=make(holder,'div','optics');
  const view=make(body,'div','view');
  const eyes=canvas(view,1320,400,'Both eyes in the current frame');
  eyes.classList.add('ins-eyes');
  const corners=make(view,'span','corners');
  corners.setAttribute('aria-hidden','true');
  const blank=make(view,'p','blank');
  const switches=make(body,'div','switches');
  const tabs=make(switches,'div','tabs');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Eyes by position in the picture');
  const options=[['both','Both'],['frame-left','Left'],['frame-right','Right']];
  const selectors=options.map(([key,title])=>{
    const btn=button(tabs,title,()=>{
      if(key===region)return;
      region=key;
      updateLens();
    },'option');
    btn.title=key==='both'?'Both eyes':'Eye on the '+title.toLowerCase()+' of the picture';
    return btn;
  });
  const guideBtn=button(switches,'Guides',()=>{guides=!guides;updateLens();},'effect');
  guideBtn.title='Show the eyelid points and gap';
  const contrastBtn=button(switches,'Contrast',()=>{contrast=!contrast;display();},'effect');
  contrastBtn.title='Boost contrast on the eye close-up only';
  const note=make(body,'p','hint');

  const zoomBox=make(lens,'div','zoom');
  const nav=canvas(zoomBox,256,144,'Choose a point with the arrow keys or a tap');
  const detail=canvas(zoomBox,528,297,'Enlarged section of the current frame');
  const zRow=make(lens,'div','row');
  const zLabel=make(zRow,'label','hint','Zoom ×3');
  const zoom=make(zRow,'input','slider');
  Object.assign(zoom,{type:'range',min:'1',max:'8',step:'.5',value:'3',id:'studioZoom'});
  zLabel.htmlFor=zoom.id;
  const zNote=make(lens,'p','hint','Tap the frame on the left or use the arrow keys.');

  // The same canvas is moved into the dialog. Closing does not keep a copy.
  const dialog=make(side,'dialog','theatre');
  dialog.setAttribute('aria-label','Expanded eye detail');
  const toolbar=make(dialog,'div','row');
  const sourceName=make(toolbar,'strong','title');
  const clock=make(toolbar,'span','time');
  const close=button(toolbar,'Close',()=>dialog.close(),'expand');
  const transport=make(dialog,'div','transport');
  const play=button(transport,'Play',()=>{toggle();sync(getTime());},'btn');
  const slider=make(transport,'input','scrub');
  Object.assign(slider,{type:'range',min:'0',step:'.01'});
  slider.setAttribute('aria-label','Seek the expanded view in seconds');
  slider.addEventListener('input',()=>{seek(slider.valueAsNumber);sync(getTime());});

  const strip=document.getElementById('studioSignals');
  const home=strip.parentElement, afterStrip=strip.nextSibling;
  const metric=(label,alt)=>{
    const item=make(strip,'div','metric');
    const title=make(item,'div','stat');
    make(title,'span','key',label);
    const value=make(title,'strong','value','—');
    const plot=canvas(item,300,84,alt+' · last five seconds');
    return {value,plot};
  };
  const eyeStat=metric('Avg. eyelid gap','Mean eyelid gap divided by eye width');
  const lipStat=metric('Mouth gap','Lip gap divided by mouth width');
  const mouthBox=make(strip,'div','lip');
  const mouth=canvas(mouthBox,360,150,'Mouth detail');
  mouth.classList.add('ins-mouth');
  strip.title='Gap divided by width · eyelids averaged across both eyes · last five seconds';
  function open(){
    if(!tracking || manual || dialog.open || typeof dialog.showModal!=='function')return;
    sourceName.textContent=mode==='demo'?'Eye detail · Simulation':mode==='camera'?'Eye detail · Live':'Eye detail · Local clip';
    transport.hidden=mode==='camera';
    slider.max=String(mode==='demo'?18:mode==='clip'?video.duration:0);
    holder.style.minHeight=holder.offsetHeight+'px';
    dialog.insertBefore(body,transport);
    dialog.insertBefore(strip,transport);
    dialog.showModal();
    close.focus();
    sync(getTime());
  }
  dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    holder.append(body);holder.style.minHeight='';
    home.insertBefore(strip,afterStrip);
    display();
    if(!expand.disabled)expand.focus({preventScroll:true});
  });
  function sync(t){
    if(!dialog.open)return;
    set(clock,timecode(t));
    if(!transport.hidden){
      slider.value=String(t);
      set(play,playing()?'Pause':t>=Number(slider.max)?'Replay':'Play');
    }
  }
  function display(){
    pressed(manualBtn,manual);
    manualBtn.textContent=manual?'Auto crops':'Manual zoom';
    top.firstChild.textContent=manual?'Manual lens':'Eye detail';
    holder.hidden=manual;
    zoomBox.hidden=zRow.hidden=zNote.hidden=!manual;
    expand.hidden=manual||typeof dialog.showModal!=='function';
    expand.disabled=!tracking;
    blank.hidden=tracking;
    const waiting=measuring || dialog.open;
    const prompt=mode==='camera'?'Start a live source and measurement':
      demoAt?'Start measurement to see the eyes':'Select “Show facial landmarks & close-ups”';
    blank.textContent=waiting?'Waiting for one clear face':prompt;
    switches.hidden=!tracking&&!dialog.open;
    view.classList.toggle('ins-ready',tracking);
    corners.hidden=!guides||!tracking;
    eyes.classList.toggle('ins-contrast',contrast);
    pressed(guideBtn,guides);pressed(contrastBtn,contrast);
    selectors.forEach((btn,i)=>{pressed(btn,options[i][0]===region);});
    eyes.setAttribute('aria-label',selectors[options.findIndex(([key])=>region===key)].title);
    note.textContent=tracking ? (mode==='demo'?'Simulated':'On device')+' · Left and right follow the picture.' :
      waiting?'The close-up clears whenever tracking is lost.':'One clear face is needed for automatic close-ups.';
  }
  function updateLens(){
    display();
    if(mode==='demo'&&demoSample) paintDemoEyes(eyes,demoSample,{region,guides});
    else if(tracking){
      // A paused video won't produce a new frame on its own.
      wipe(eyes);
      video.dispatchEvent(new Event('bil-lenschange'));
    }
    if(!window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      view.animate?.([{opacity:.7,transform:'scale(.985)'},{opacity:1,transform:'scale(1)'}],{duration:190,easing:'ease-out'});
    }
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
  function readings(sample){
    const ok=!!sample;
    if(ok!==tracking){tracking=ok;display();}
    if(ok)strip.hidden=false;
    addReading(history,sample);
    set(eyeStat.value,ok?sample.eyes.toFixed(2):'—');
    set(lipStat.value,ok?sample.mouth.toFixed(2):'—');
    drawTrace(eyeStat.plot,history,'eyes','#71f8dc');
    drawTrace(lipStat.plot,history,'mouth','#b9a6ff');
  }
  function face(points){
    if(!mode||mode==='demo')return;
    // A small camera frame cannot supply extra pixels for a large buffer.
    // Keep the aspect ratio fixed while reducing redraw work on those devices.
    const width=video.videoWidth<=1280?660:1320;
    if(points && eyes.width!==width){eyes.width=width;eyes.height=width*10/33;}
    const ok=drawCloseups(video,points,eyes,mouth,{region,guides});
    readings(ok?{time:getTime(),...faceRatios([points],video.videoWidth,video.videoHeight)}:null);
  }
  function demoFrame(c,sample){
    if(mode!=='demo')return;
    // Recompute from the script on any seek, including a jump backwards.
    const t=sample.time;
    if(playing() && demoSample && t>demoSample.time && t-demoSample.time<1/24 &&
       Math.abs(sample.eyes-demoSample.eyes)<.01 && Math.abs(sample.mouth-demoSample.mouth)<.01 && t!==18)return;
    history.length=0;
    for(let i=40;i>0;i--)if(t>=i/8)addReading(history,demoAt(t-i/8));
    demoSample=sample;
    paintDemoEyes(eyes,sample,{region,guides});
    paintDemoMouth(mouth,sample);
    readings(sample);
  }
  function stop(){
    if(mode==='demo')return;
    if(dialog.open)dialog.close();
    measuring=false;
    face(null);
    strip.hidden=true;
    display();
  }
  function showDemo(){
    if(mode!=='demo'||!demoSample)return;
    region='frame-left';
    guides=true;
    contrast=false;
    updateLens();
    open();
  }
  function clear(){
    if(dialog.open)dialog.close();
    mode='';measuring=false;demoSample=null;manual=false;guides=true;contrast=false;region='both';
    x=y=.5;zoom.value='3';zLabel.textContent='Zoom ×3';
    readings(null);
    strip.hidden=true;
    for(const c of [nav,detail,eyes,mouth])wipe(c);
    manualBtn.hidden=true;
    display();
  }
  function source(kind){
    mode=kind;
    guideBtn.title=mode==='demo'?'Show the scripted eyelid points and gap':'Show the measured eyelid points and gap';
    if(mode==='demo' && eyes.width!==1320){eyes.width=1320;eyes.height=400;}
    display();
  }
  function available(on){
    manualBtn.hidden=!on;
    if(on)return;
    manual=false;stop();wipe(nav);wipe(detail);
  }
  video.addEventListener('seeking',()=>{face(null);wipe(nav);wipe(detail);});
  for(const name of ['play','pause','ended'])video.addEventListener(name,()=>sync(getTime()));
  function measuredFrame(points){
    if(!measuring){measuring=true;display();}
    face(points);
  }
  return {face:measuredFrame,demoFrame,clear,stop,showDemo,source,available,tick(t){sync(t);drawManual();}};
}
