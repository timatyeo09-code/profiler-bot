// One media clock drives the subtitles, voice trace and review list. Local
// prompts stay distinct from the explicit, text-only AI review action.
import {buildMoments,wordKind} from './live-events.js';
import {mountQuestion} from './live-question.js';

function add(parent,tag,cls,text) {
  const node=document.createElement(tag);
  node.className='lv-'+cls;
  if(text)node.textContent=text;
  if(tag==='button')node.type='button';
  parent.append(node);
  return node;
}
const stamp=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+(t%60).toFixed(1).padStart(4,'0');
const assign=(el,s)=>{if(el.textContent!==s)el.textContent=s;};
const key=m=>m?m.time+'|'+m.label:'';

export function mountDisplay({video,getTime,seek,onReviewMoment}) {
  const stage=document.getElementById('stage'),panel=document.getElementById('liveInsights');
  const mesh=document.getElementById('faceOverlay')||document.getElementById('overlay');
  const lab=!!document.getElementById('faceOverlay');
  const host=stage.parentElement;
  const overlay=add(stage,'div','hud');
  const line=add(overlay,'div','sub');
  const caption=add(line,'span','caption');
  const data=add(overlay,'div','signal');
  const wave=add(data,'canvas','wave');wave.width=280;wave.height=52;
  wave.setAttribute('aria-hidden','true');
  const number=add(data,'span','hz');
  const cue=add(overlay,'span','cue');
  const tool=add(host,'div','tools');
  const cluster=add(tool,'div','switch');
  cluster.setAttribute('role','group');cluster.setAttribute('aria-label','Face overlay style');
  const choices=[['detail','3D mesh'],['minimal','Contours'],['off','Clean']];
  const setStyle=value=>{
    mesh.dataset.mesh=value;
    for(const item of cluster.children)item.setAttribute('aria-pressed',String(item.dataset.value===value));
    video.dispatchEvent(new Event('bil-lenschange'));
  };
  for(const [value,name] of choices){
    const btn=add(cluster,'button','mini',name);btn.dataset.value=value;
    btn.title='Overlay style during face measurement';
    btn.onclick=()=>setStyle(value);
  }
  const captions=add(tool,'button','mini','Subtitles');
  captions.title='Show available words on the picture';
  captions.setAttribute('aria-pressed','true');
  const focus=add(tool,'button','mini','Enlarge ↗');
  focus.hidden=!host.requestFullscreen;
  focus.onclick=async()=>{
    try{if(document.fullscreenElement===host)await document.exitFullscreen();else await host.requestFullscreen();}
    catch{focus.textContent='Unavailable';}
  };
  document.addEventListener('fullscreenchange',()=>{focus.textContent=document.fullscreenElement===host?'Exit full screen':'Enlarge ↗';});
  // Keep play controls reachable in full screen, even with compact viewports.
  const controls=lab?host.querySelector('.control-bar'):host.querySelector('#transport');
  controls.after(tool);
  const heading=add(panel,'div','heading');
  add(heading,'strong','title','Face & speech');
  const count=add(heading,'span','count');
  const follow=add(heading,'button','mini','Follow playback');
  const empty=add(panel,'p','empty');
  const grid=add(panel,'div','grid');
  const list=add(grid,'div','list');
  list.setAttribute('role','group');list.setAttribute('aria-label','Review moments');
  const card=add(grid,'section','card');
  const when=add(card,'span','when'),title=add(card,'h3','label'),quote=add(card,'p','quote'),detail=add(card,'p','detail');
  const action=add(card,'div','action');
  add(action,'span','when','TRY ASKING');
  const question=add(action,'p','question');
  const ai=mountQuestion(action);
  const compare=add(card,'div','action');
  const comparisonButtons=['a','b'].map(target=>{
    const button=add(compare,'button','mini','Use words as '+target.toUpperCase());
    button.disabled=true;
    button.title='Copy a nearby transcript excerpt into Conversation Review. Check the words and timing.';
    button.onclick=()=>{if(current&&onReviewMoment)onReviewMoment(current.time,target);};
    return button;
  });
  compare.hidden=typeof onReviewMoment!=='function';
  const footer=add(panel,'p','foot','Check the timing and context. A nearby word may come from another speaker. Changes alone cannot establish feelings or honesty.');
  let mode='',events=[],fixed='',current=null,previous='',speech=[],kinds=[],points=[],lastSeen=-1,delayUntil=0,signalAt=-1;
  let subtitles=true,available=false;
  const isLive=()=>mode==='camera';
  function select(m,explicit=false){
    if(!m)return;
    if(!explicit&&action.querySelector('details[open]'))return;
    const id=key(m);
    if(m===current)return;
    current=m;
    for(const node of list.children){
      const active=node.dataset.moment===id;
      node.setAttribute('aria-pressed',String(active));
      if(active&&!explicit&&(node.offsetTop<list.scrollTop||node.offsetTop+node.offsetHeight>list.scrollTop+list.clientHeight))list.scrollTop=node.offsetTop;
    }
    assign(when,stamp(m.time)+(mode==='demo'?'   /   SIMULATION':m.kind==='combined'?'   /   LINKED MOMENT':'   /   FOR REVIEW'));
    assign(title,m.label);assign(quote,m.quote?'“'+m.quote+'”':'');quote.hidden=!m.quote;assign(detail,m.detail);assign(question,m.question);
    for(const button of comparisonButtons)button.disabled=!m.quote;
    ai.set(m);
  }
  function reviewAt(t){
    let choice;
    for(const m of events)if(m.time<=t+.04)choice=m;
    if(!fixed)select(choice||events[0]);
    const active=choice&&t>=choice.time&&t-choice.time<2.15;
    cue.hidden=!(active&&mode!=='demo');
    if(active)assign(cue,choice.label.split(' · ')[0]);
  }
  follow.onclick=()=>{fixed='';follow.hidden=true;current=null;reviewAt(getTime());};
  function update(snapshot){
    if(!mode)return;
    const {words,repeats}=snapshot;
    points=snapshot.points;
    if(words!==speech){
      speech=words;kinds=words.map(w=>wordKind(w,words,repeats));lastSeen=-1;
      if(isLive()&&speech.length)delayUntil=getTime()+5;
    }
    const next=buildMoments(snapshot);
    const hash=JSON.stringify(next);
    if(previous===hash)return;
    previous=hash;events=next;
    count.textContent=events.length===1?'1 moment':events.length+' moments';
    empty.hidden=!!events.length;grid.hidden=footer.hidden=!events.length;
    if(!events.length){list.replaceChildren();current=null;ai.clear();fixed='';follow.hidden=true;cue.hidden=true;return;}
    const ids=events.map(key);
    if(ids.length!==list.children.length||ids.some((id,i)=>list.children[i]?.dataset.moment!==id)){
      list.replaceChildren();
      for(const m of events){
        const row=add(list,'button','item');row.dataset.moment=key(m);
        add(row,'span','stamp',stamp(m.time));add(row,'span','line',m.label);
        row.onclick=()=>{
          const chosen=events.find(v=>key(v)===row.dataset.moment);
          if(!chosen)return;
          fixed=key(chosen);follow.hidden=false;select(chosen,true);if(!isLive())seek(chosen.time);
        };
      }
    }
    const chosen=events.find(m=>key(m)===fixed);
    if(chosen)select(chosen);
    else{fixed='';follow.hidden=true;reviewAt(getTime());}
  }
  function drawSignal(t) {
    if(t>=signalAt&&t-signalAt<.081)return;
    signalAt=t;
    let i=points.length-1;
    while(i>=0&&points[i].time>t)i--;
    const p=points[i];
    data.hidden=!available||!p||t-p.time>.22;
    if(data.hidden)return;
    const c=wave.getContext('2d');if(!c)return;
    c.clearRect(0,0,280,52);
    for(;i>=0&&points[i].time>=t-3.5;i--){
      const pt=points[i],h=Math.max(2,46*Math.min(1,Math.sqrt(pt.level||0)*1.15));
      c.fillStyle=pt.hz?'#64f6df':'#65899a';c.fillRect(276-(t-pt.time)*78,26-h/2,2.6,h);
    }
    assign(number,p.hz?Math.round(p.hz)+' Hz':'— Hz');
  }
  function tick(t){
    if(!mode||!Number.isFinite(t))return;
    reviewAt(t);drawSignal(t);
    const idx=isLive()?(t<delayUntil?speech.length-1:-1):speech.findIndex(w=>w.start<=t&&w.end>t);
    line.hidden=!subtitles||idx<0;
    if(line.hidden||lastSeen===idx)return;
    lastSeen=idx;caption.replaceChildren();
    let first=isLive()?Math.max(0,idx-6):Math.floor(idx/5)*5;
    if(isLive())for(let j=idx;j>first;j--)if(speech[j].start-speech[j-1].end>1)first=j;
    const end=isLive()?idx+1:Math.min(speech.length,first+5);
    for(let j=first;j<end;j++){
      if(j>first)caption.append(document.createTextNode(' '));
      const span=add(caption,'span','token',speech[j].text);
      span.dataset.kind=kinds[j]||'';
      if(!isLive()&&j===idx)span.classList.add('lv-now');
    }
  }
  captions.onclick=()=>{subtitles=!subtitles;captions.setAttribute('aria-pressed',String(subtitles));tick(getTime());};
  function clear(){
    ai.clear();mode='';events=[];current=null;fixed=previous='';speech=[];points=[];kinds=[];
    available=false;lastSeen=signalAt=-1;delayUntil=0;
    for(const button of comparisonButtons)button.disabled=true;
    for(const el of [caption,cue,title,detail,question,quote,list,when,number])el.replaceChildren();
    wave.getContext('2d')?.clearRect(0,0,280,52);
    tool.hidden=panel.hidden=overlay.hidden=line.hidden=data.hidden=cue.hidden=follow.hidden=true;
    if(document.fullscreenElement===host)document.exitFullscreen().catch(()=>{});
  }
  function source(kind,ready){
    mode=kind;available=kind!=='camera';
    tool.hidden=panel.hidden=overlay.hidden=!ready;cluster.hidden=kind==='demo';
    overlay.dataset.source=kind;
    follow.textContent=isLive()?'Follow latest':'Follow playback';
    empty.textContent=isLive()?'Enable measurement and audio to line up changes with words. A steady view of one person works best.':'Start measurement or add words to connect changes on the timeline.';
    setStyle('detail');
  }
  clear();
  return {source,clear,update,tick,ready(on){available=on;tool.hidden=overlay.hidden=!on;panel.hidden=!on&&!events.length;if(!on){line.hidden=data.hidden=true;delayUntil=0;}}};
}
