import {drawFace} from './face-model.js';
import {createMirror} from './face-mirror.js';
import {hasCompleteSet, movement, names, preview, roundFor, result, shuffle} from './face-practice.js';

const $ = id => document.getElementById(id);
const canvas = $('face');
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const set = (id, value) => { $(id).textContent = value; };
const pressed = (el, yes) => el.setAttribute('aria-pressed', String(yes));
const modes = [...document.querySelectorAll('[data-mode]')];
let drills = [...preview], mode = 'explore', selected = drills[0];
let yaw = -12, pitch = 0, zoom = 1, wire = true, guide = true, pointer;
let seconds = 0, animation = null, lastTick = null, watched = false, pose = {};
let deck = [], scores = [], move, question, pendingFull = false;
const active = () => deck[scores.length];
const current = () => mode === 'challenge' && active() ? active().drill : selected;
const blind = () => mode === 'challenge' && active() && !move;
const canGuide = () => mode !== 'mirror' && !blind();

function paint() {
  const id = current().id;
  const live = mode === 'mirror';
  const highlight = guide && canGuide() ? id : null;
  drawFace(canvas, {yaw, pitch, zoom, wire, highlight,
    pose:live ? pose : {[id]:movement(id,seconds)}});
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(devicePixelRatio || 1, 920 / Math.max(w,h));
  canvas.width = Math.round(w*ratio);
  canvas.height = Math.round(h*ratio);
  paint();
}

function position(x, y, z) {
  yaw = clamp(x,-38,38);
  pitch = clamp(y,-18,18);
  zoom = clamp(z,.8,1.65);
  set('degrees', Math.round(yaw)+'° · '+Math.round(zoom*100)+'%');
  $('smaller').disabled = zoom <= .8;
  $('larger').disabled = zoom >= 1.65;
  paint();
}
canvas.onpointerdown = e => {
  if (!e.isPrimary || e.button !== 0) return;
  pointer = {id:e.pointerId, x:e.clientX, y:e.clientY, yaw, pitch};
  canvas.setPointerCapture(pointer.id);
};
canvas.onpointermove = e => {
  if (pointer?.id === e.pointerId) position(pointer.yaw + (e.clientX-pointer.x)*.28,
    pointer.pitch - (e.clientY-pointer.y)*.22,zoom);
};
canvas.onlostpointercapture = () => { pointer=null; };
canvas.onkeydown = e => {
  const keys = {ArrowLeft:[-5,0], ArrowRight:[5,0], ArrowUp:[0,4], ArrowDown:[0,-4]};
  if (Object.hasOwn(keys,e.key)) {
    e.preventDefault();
    position(yaw+keys[e.key][0],pitch+keys[e.key][1],zoom);
  } else if (e.key === 'Home') {
    e.preventDefault();
    position(0,0,1);
  }
};
$('reset').onclick = () => position(0,0,1);
$('smaller').onclick = () => position(yaw,pitch,zoom-.15);
$('larger').onclick = () => position(yaw,pitch,zoom+.15);
$('mesh').onclick = () => { pressed($('mesh'),wire=!wire); paint(); };
$('guide').onclick = () => { pressed($('guide'),guide=!guide); paint(); };

function stop() {
  if (animation !== null) cancelAnimationFrame(animation);
  animation = lastTick = null;
  set('play',seconds>=4?'Replay':'Play');
}
function seek(time) {
  seconds = clamp(time,0,4);
  $('seek').value = String(seconds);
  set('clock',seconds.toFixed(1)+' s');
  if (blind() && !watched && movement(current().id,seconds) >= .5) {
    watched = true;
    for (const button of document.querySelectorAll('#task .option')) button.disabled = false;
    set('instruction','Choose the change you noticed. Replay as often as you like.');
  }
  if (animation===null) set('play',seconds>=4?'Replay':'Play');
  paint();
}
function tick(now) {
  // Never skip a whole blink on a slower device.
  const step = lastTick === null ? 0 : Math.min(80,now-lastTick)/1000;
  lastTick=now;
  seek(seconds + step * Number($('speed').value));
  if (seconds >= 4) stop();
  else animation = requestAnimationFrame(tick);
}
function play() {
  stop();
  seek(0);
  animation = requestAnimationFrame(tick);
  set('play','Pause');
}
$('play').onclick = () => {
  if (animation !== null) return stop();
  if (seconds>=4) return play();
  set('play','Pause');
  animation = requestAnimationFrame(tick);
};
$('seek').oninput = e => { stop(); seek(Number(e.target.value)); };
$('rest').onclick = () => { stop(); seek(0); };
$('peak').onclick = () => { stop(); seek(2); };
document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
window.addEventListener('pagehide',stop);

function node(type, text, className) {
  const element=document.createElement(type);
  if (text) element.textContent=text;
  if (className) element.className=className;
  return element;
}
function showGuide() {
  $('guide').hidden = !canGuide();
  pressed($('guide'),guide);
}
function library() {
  const entries = drills.map((d,i) => {
    const button = node('button',names[d.id]);
    const number = node('span','0'+(i+1));
    number.setAttribute('aria-hidden','true');
    button.prepend(number);
    pressed(button,d===selected);
    button.onclick = () => {
      selected=d;
      for(const item of entries) pressed(item,item===button);
      describe();
      if (canvas.getBoundingClientRect().top<0) canvas.scrollIntoView({block:'start'});
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) { stop(); seek(2); }
      else play();
    };
    return button;
  });
  $('library').replaceChildren(...entries);
  describe();
}
function describe() {
  set('moveName',names[selected.id]);
  set('cue',selected.cue);
}

const mirror=createMirror({
  video:$('video'),
  onPose(next,count) {
    pose=next;
    if ($('blinks').textContent !== String(count)) set('blinks',count);
    if(mode==='mirror') paint();
  },
  onStatus:message => set('camStatus',message),
  onEnd() {
    $('during').hidden=true;
    $('before').hidden=false;
    $('start').disabled=true;
    $('consent').checked=false;
    set('source','3D model');
  }
});
$('consent').onchange = e => { $('start').disabled=!e.target.checked; };
$('start').onclick = () => {
  if (mode!=='mirror' || drills.length!==6 || !$('consent').checked || document.hidden) return;
  if (canvas.getBoundingClientRect().top<0) canvas.scrollIntoView({block:'start'});
  $('before').hidden=true;
  $('during').hidden=false;
  set('source','Self-practice');
  mirror.start();
};
$('stop').onclick = mirror.stop;
$('calibrate').onclick = mirror.calibrate;

function updateMode(next) {
  stop();
  mirror.stop();
  mode=next;
  for(const tab of modes) {
    const isCurrent=tab.dataset.mode===next;
    pressed(tab,isCurrent);
    $(tab.dataset.mode).hidden=!isCurrent;
  }
  $('consent').checked=false;
  $('start').disabled=true;
  set('camStatus','');
  $('playback').hidden=next==='mirror';
  set('source',next==='challenge'?'Spot the change':'3D model');
  position(0,0,1);
  if (next==='challenge' && (!deck.length || pendingFull)) return begin();
  if (next==='challenge') { promptRound(); seek(move ? 2 : 0); return; }
  showGuide();
  seek(0);
}

function begin(items=drills) {
  pendingFull=false;
  set('restart','Restart');
  deck=shuffle(items).map(d=>roundFor(d));
  scores=[];
  newRound();
}
function newRound() {
  stop();
  watched=false;
  move=question=null;
  promptRound();
  seek(0);
}
function action(text,handler) {
  const el=node('button',text,'primary wide');
  el.onclick=handler;
  return el;
}
function option(label,index,handler) {
  const el=node('button',label,'option');
  const letter=node('span',String.fromCharCode(65+index));
  letter.setAttribute('aria-hidden','true');
  el.prepend(letter);
  el.onclick=handler;
  return el;
}
function moveFocus() {
  const h=$('task').querySelector('h2');
  h.tabIndex=-1;
  h.focus({preventScroll:true});
}
function promptRound() {
  const round=active(), count=scores.length, box=$('task');
  showGuide();
  $('playback').hidden=!round;
  set('round',round?'Round '+(count+1)+' of '+deck.length:'Results');
  $('progress').replaceChildren(...deck.map((_,i)=>node('span','',i<count?'done':i===count?'current':'')));
  box.replaceChildren();
  if (!round) {
    const hits=scores.filter(s=>s.observed).length;
    const open=scores.filter(s=>s.neutral).length;
    const practice=scores.filter(s=>!s.observed||!s.neutral).map(s=>drills.find(d=>d.id===s.id));
    set('source','Round complete');
    box.append(node('h2','Practice complete'),
      node('p',hits+' / '+count+' movements identified','result'),
      node('p',open+' / '+count+' neutral questions chosen','result'),
      node('p',practice.length?'Revisit these movements and their follow-up questions. '+practice.map(d=>names[d.id]).join(' · '):'You described the movement and left room for an answer. Try a new angle on the next round.','note'));
    if (practice.length) box.append(action('Practise missed rounds',()=>begin(practice)));
    box.append(action('New challenge',()=>begin()),node('p','Results last until you restart or close this page.','small'));
    return;
  }
  set('source',move ? 'Review' : 'Spot the change');
  const {drill}=round;
  if (!move) {
    const hint=node('p',watched?'Choose the change you noticed. Replay as often as you like.':'Press Play or select Peak movement to unlock the answers.');
    hint.id='instruction';
    box.append(node('h2','What changed?'),hint);
    round.moves.forEach((id,i)=>{
      const el=option(names[id],i,()=>{
        if (!watched || move || active()!==round) return;
        stop();
        move=id;
        promptRound();
        seek(2);
        moveFocus();
      });
      el.disabled=!watched;
      box.append(el);
    });
    return;
  }
  const hit=move===drill.id;
  box.append(node('p',hit?'Correct · '+names[drill.id]:'You chose '+names[move]+'. The movement was '+names[drill.id]+'.','result'),
    node('p',drill.cue,'small'),node('h2','What would you ask?'),node('p',drill.scene,'scene'));
  round.questions.forEach((key,index)=>{
    const el=option(drill[key],index,()=>{
      if (question || active()!==round) return;
      question=key;
      promptRound();
      $('next').focus({preventScroll:true});
    });
    if(question) {
      el.disabled=true;
      if (key==='ask') el.classList.add('correct');
      else if (key===question) el.classList.add('missed');
      if (question===key) el.append(node('span','Your choice'));
    }
    box.append(el);
  });
  if (question) {
    const explanation=node('div','','note');
    explanation.append(node('strong',question==='ask'?'That leaves the answer open.':'Try the other question.'),node('p',drill.why));
    const next=action(count===deck.length-1?'See results':'Next movement',()=>{
      if (active()!==round) return;
      scores.push(result(round,move,question));
      newRound();
      moveFocus();
      if(canvas.getBoundingClientRect().top<0) (active()?canvas:$('task')).scrollIntoView({block:'start'});
    });
    next.id='next';
    box.append(explanation,next);
  }
}

for (const tab of modes) tab.onclick=()=> { if (mode!==tab.dataset.mode) updateMode(tab.dataset.mode); };
$('begin').onclick=()=>{ deck=[]; updateMode('challenge'); $('face').scrollIntoView({block:'nearest'}); };
$('restart').onclick=()=>begin();

async function loadMemberDrills() {
  try {
    const auth=await window.BILAuth.init({requireAuth:false});
    if (auth.accountUnavailable) throw Error();
    if (auth.mode!=='authenticated') return;
    if (auth.tier==='demo') {
      set('entryText','This account has preview access. Full Suite members can practise all six movements and use the camera mirror.');
      $('signin').href='https://www.skool.com/behaviouralintelligencelab';
      set('signin','Open BIL on Skool →');
      return;
    }
    const response=await fetch('/api/training?module=face',{headers:await window.BILAuth.authHeaders(),cache:'no-store'});
    if(!response.ok) throw Error();
    const {drills:extra}=await response.json();
    if (!hasCompleteSet(extra)) throw Error();
    drills=[...preview,...extra];
    // Don't interrupt a visitor already answering a preview question.
    if (deck.length) {
      pendingFull=true;
      if(mode==='challenge') set('restart','Start all six');
    }
    $('entry').hidden=true;
    $('camControls').hidden=false;
    set('access','Full access');
    library();
  } catch {
    set('entryText','We couldn’t verify full access. You can still use the two preview movements. Sign in again or refresh to retry.');
  }
}

try {
  library();
  resize();
  position(yaw,pitch,zoom);
  new ResizeObserver(resize).observe(canvas);
  loadMemberDrills();
} catch {
  $('fatal').hidden=false;
  document.querySelector('.desk').hidden=true;
}
