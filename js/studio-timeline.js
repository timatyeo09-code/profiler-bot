// All tracks use media seconds. The playhead is a separate layer so playback
// doesn't repaint the waveform, text or pins on every video frame.
const HEIGHT = 172, AQUA = '#67f5d8', GOLD = '#ffc176', PURPLE = '#c2acff';
const clamp = (v, max) => Math.min(max, Math.max(0, v));
function stamp(t, tenths = true) {
  const n = Math.floor(t * 10 + 1e-6);
  return String(Math.floor(n / 600)).padStart(2, '0') + ':' +
    String(Math.floor(n / 10) % 60).padStart(2, '0') + (tenths ? '.' + n % 10 : '');
}

export function timelineEvents({duration, pauses = [], marks = [], repeats = []}) {
  const events = [];
  function add(time, end, label, lane) {
    if (!Number.isFinite(time) || time < 0 || time > duration) return;
    events.push({time, end:Number.isFinite(end) && end > time ? Math.min(end,duration) : time,
      label:String(label).slice(0,120), lane});
  }
  for (const p of pauses) if (p.end > p.start) add(p.start,p.end,'Quiet interval',0);
  for (const m of marks) add(m.time,m.time,m.label || 'Observation',2);
  for (const r of repeats) add(r.start,r.end,(r.text || 'Repetition') + (r.count ? ' ×' + r.count : ''),3);
  return events.sort((a,b) => a.time - b.time);
}

// Point marks have no duration. Keep the most recent one legible for a short
// time, without stretching its position on the chart or anticipating a cue.
export function currentEvent(events, time) {
  let active = null;
  for (const event of events) {
    if (event.time > time) break;
    const until = event.end > event.time ? event.end : event.time + 0.9;
    if (time < until && (!active || event.time > active.time || event.lane === 2)) active = event;
  }
  return active;
}

function cueLabel(event) {
  if (event.lane === 0) return event.label + ' · ' + (event.end - event.time).toFixed(1) + ' s';
  return (event.lane === 2 ? 'Mark · ' : 'Repeat · ') + event.label;
}

function paint(canvas, duration, points, events) {
  const width = canvas.clientWidth, dpr = Math.min(devicePixelRatio || 1,2);
  if (!width) return [];
  const hitAreas = [];
  canvas.width = Math.round(width*dpr);
  canvas.height = HEIGHT*dpr;
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr,dpr);
  const x = t => clamp(t / (duration || 1),1) * width;
  function rect(colour,l,t,w,h) {
    ctx.fillStyle = colour;
    ctx.fillRect(l,t,w,h);
  }
  ctx.font = '10px ui-monospace,monospace';
  ctx.textBaseline = 'middle';
  const target = duration / Math.max(1, Math.floor(width/72));
  const step = [0.1,0.2,0.5,1,2,3,5,10,15,20,30,60,90,120,180].find(n => n >= target) || target;
  for (let i = 0; i * step/4 < duration; i++) {
    const left = x(i * step/4);
    if (i % 4 === 0) {
      rect('#20384b',Math.floor(left),21,1,HEIGHT-21);
      ctx.textAlign = i === 0 ? 'left' : 'center';
      ctx.fillStyle = '#a3b8cc';
      if (left < width-72) ctx.fillText(stamp(i*step/4,step<1),left,11);
    } else rect('#2c465c',left,22,1,4);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#a3b8cc';
  if (duration) ctx.fillText(stamp(duration,!Number.isInteger(duration)),width,11);
  for (const top of [26,70,112,142]) rect('#20384b',0,top,width,1);
  rect('#23394c',0,48,width,1);
  // Peak envelope per screen column avoids lost transients on narrow screens.
  const bars = new Float32Array(Math.ceil(width/3));
  let prev, voiced = false;
  ctx.lineWidth = 1.65;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = GOLD;
  ctx.beginPath();
  for (const p of points) {
    if (!Number.isFinite(p.time) || p.time < 0 || p.time > duration) continue;
    const at = x(p.time), slot = Math.min(bars.length-1,Math.floor(at/3));
    if (Number.isFinite(p.level)) bars[slot] = Math.max(bars[slot],clamp(p.level,1));
    if (!(p.hz > 0) || !Number.isFinite(p.hz)) { prev = null; continue; }
    const y = 106 - 30 * clamp(Math.log2(p.hz/60)/Math.log2(500/60),1);
    if (prev && p.time - prev.time <= 0.16) ctx.lineTo(at,y);
    else { ctx.moveTo(at,y); rect(GOLD,at-1,y-1,2,2); }
    prev = p;
    voiced = true;
  }
  ctx.shadowColor = '#ffb85655';
  ctx.shadowBlur = 5;
  ctx.stroke();
  ctx.shadowBlur = 0;
  const amplitude = ctx.createLinearGradient(0,30,0,66);
  amplitude.addColorStop(0,'#2ba4a9');
  amplitude.addColorStop(.5,AQUA);
  amplitude.addColorStop(1,'#2ba4a9');
  bars.forEach((v,i) => {
    if (!v) return;
    const h = Math.sqrt(v)*18;
    rect(amplitude,i*3,48-h,2,2*h);
  });
  ctx.textAlign = 'left';
  ctx.font = '12px system-ui,sans-serif';
  ctx.fillStyle = '#8da7bf';
  if (!points.length) ctx.fillText('No audio data',7,48);
  if (!voiced) ctx.fillText('No pitch readings',7,91);
  for (const lane of [0,2,3]) {
    const items = events.filter(e => e.lane === lane);
    if (lane && !items.length) rect('#23394c',0,lane === 2 ? 127 : 157,width,1);
    items.forEach((e,i) => {
      const at = x(e.time), span = x(e.end) - at;
      if (lane === 0) {
        rect('#ffbe7822',at,27,Math.max(2,span),43);
        rect(GOLD,at,67,Math.max(2,span),2);
        if (span > 53) {
          ctx.fillStyle = GOLD;
          ctx.textAlign = 'center';
          ctx.fillText((e.end-e.time).toFixed(1)+' s',at+span/2,48);
          ctx.textAlign = 'left';
        }
        return;
      }
      const y = lane === 2 ? 127 : 157, colour = lane === 2 ? AQUA : PURPLE;
      if (span) rect('#b19bff38',at,y-9,span,18);
      const mid = Math.max(4,Math.min(width-4,at));
      ctx.save();
      ctx.translate(mid,y);
      if (lane === 2) ctx.rotate(Math.PI/4);
      rect(colour,-3.5,-3.5,7,7);
      ctx.restore();
      const room = (items[i+1] ? x(items[i+1].time) : width) - mid - 16;
      if (room < 39) return;
      let text = e.label;
      while (text.length && ctx.measureText(text).width > room-10) text = text.slice(0,-1);
      ctx.fillStyle = colour;
      if (text.length < e.label.length) text += '…';
      ctx.fillText(text,mid+9,y);
      hitAreas.push({event:e,left:mid,right:mid+9+ctx.measureText(text).width});
    });
  }
  return hitAreas;
}

export function mountTimeline(container, {seek, mark, canMark} = {}) {
  const make = (parent,tag,cls,text='') => {
    const el = document.createElement(tag);
    el.className = 'stl-' + cls;
    el.textContent = text;
    parent.append(el);
    return el;
  };
  const root = make(container,'section','wrap');
  root.setAttribute('aria-label','Synchronised timeline');
  const head = make(root,'div','head');
  make(head,'strong','title','Timeline');
  const clock = make(head,'span','clock');
  const cue = make(head,'div','cue');
  const cueTime = make(cue,'span','when');
  const cueText = make(cue,'span','what');
  const actions = make(head,'div','actions');
  const button = (label, action) => {
    const el = make(actions,'button','btn',label);
    el.type = 'button';
    el.addEventListener('click',action);
    return el;
  };
  const back = button('‹ Previous',() => jump(false));
  const next = button('Next ›',() => jump(true));
  const add = mark && button('+ Mark',() => { if (!add.disabled) mark(time); });
  const tracks = make(root,'div','tracks');
  const names = make(tracks,'div','names');
  for (const label of ['TIME','Audio','Pitch','Marks','Repeats']) make(names,'span','lane',label);
  const chart = make(tracks,'div','chart');
  const canvas = make(chart,'canvas','canvas');
  canvas.setAttribute('aria-hidden','true');
  const progress = make(chart,'div','progress');
  progress.setAttribute('aria-hidden','true');
  const played = make(progress,'span','played');
  make(played,'span','pin');
  const range = make(chart,'input','range');
  range.type = 'range';
  range.min = '0';
  range.step = '0.01';
  range.setAttribute('aria-label','Seek timeline in seconds');
  const tip = make(chart,'span','tip');
  const hint = make(root,'div','hint');
  let duration = 0, points = [], events = [], hitAreas = [], time = 0, live = false;
  let shown, lastState;

  function showCue(event, state) {
    if (shown === event && lastState === state) return;
    shown = event;
    lastState = state;
    cue.dataset.lane = event && (state === 'At' || state === 'From') ? String(event.lane) : '';
    cueTime.textContent = event ? state + ' · ' + stamp(event.time) : 'No events yet';
    cueText.textContent = event ? cueLabel(event) : '';
    cue.title = cueText.textContent;
  }
  function target(forward) {
    return forward ? events.find(e => e.time > time + 0.005) : events.findLast(e => e.time < time - 0.005);
  }
  function move(t) {
    if (!live && duration && seek) { tick(t); seek(time); }
  }
  function jump(forward) {
    const item = target(forward);
    if (item) move(item.time);
  }
  function tick(t) {
    time = clamp(Number.isFinite(t) ? t : 0,duration);
    const reading = stamp(time) + (live ? ' · Live' : ' / ' + stamp(duration));
    if (clock.textContent !== reading) clock.textContent = reading;
    range.value = String(time);
    const percent = duration ? time / duration * 100 : 0;
    played.style.transform = 'translateX('+(percent-100)+'%)';
    if (add) add.disabled = canMark ? !canMark() : !duration;
    const active = currentEvent(events,time);
    const upcoming = live ? null : target(true);
    if (active) showCue(active,active.end === active.time ? 'At' : 'From');
    else if (upcoming) showCue(upcoming,'Next');
    else showCue(events.at(-1),'Last');
    range.setAttribute('aria-valuetext',stamp(time) + (active ? ' · ' + cueText.textContent : ''));
    if (live) return;
    for (const el of [back,next]) {
      const event = el===next ? upcoming : target(false);
      el.disabled = !event || !seek;
      el.title = event ? event.label + ' · ' + stamp(event.time) : 'No further events';
    }
  }
  function draw() { hitAreas = paint(canvas,duration,points,events); }
  function set(data) {
    live = Boolean(data.live);
    duration = Number.isFinite(data.duration) ? Math.max(0,data.duration) : 0;
    points = data.points || [];
    events = timelineEvents({...data,duration});
    tip.hidden = true;
    back.hidden = next.hidden = live;
    progress.hidden = !duration;
    range.max = String(duration);
    range.disabled = live || !duration || !seek;
    chart.classList.toggle('stl-seekable',!range.disabled);
    hint.textContent = live ? 'Live self-practice · No replay' : !duration ? 'Choose a clip to begin.' :
      'Select a point to seek. Previous and Next jump between events.';
    tick(time);
    draw();
  }
  range.addEventListener('input',() => move(range.valueAsNumber));
  range.addEventListener('keydown',e => {
    if (!['ArrowRight','ArrowLeft'].includes(e.key)) return;
    e.preventDefault();
    move(time + (e.shiftKey ? 1 : 0.1)*(e.key==='ArrowRight' ? 1 : -1));
  });
  function hover(e) {
    const box = chart.getBoundingClientRect();
    const ratio = clamp((e.clientX-box.left)/box.width,1);
    const y = e.clientY-box.top;
    const lane = y<26 ? -1 : y<70 ? 0 : y<112 ? 1 : y<142 ? 2 : 3;
    const t = ratio * duration;
    const event = events.filter(item => item.lane===lane && Math.abs(item.time-t)*box.width <= duration*8)
      .sort((a,b) => Math.abs(a.time-t)-Math.abs(b.time-t))[0] ||
      hitAreas.find(a => a.event.lane === lane && e.clientX-box.left >= a.left && e.clientX-box.left <= a.right)?.event;
    const hz = lane===1 && points.find(p => Math.abs(p.time-t)<0.05)?.hz;
    const value = event?.time ?? t;
    tip.textContent = stamp(value) + (event ? ' · '+event.label : hz ? ' · '+Math.round(hz)+' Hz' : '');
    tip.style.left = ratio*100+'%';
    tip.style.transform = 'translateX(-'+ratio*100+'%)';
    tip.hidden = false;
    return value;
  }
  chart.addEventListener('pointermove',e => { if (duration) hover(e); });
  chart.addEventListener('pointerleave',() => { tip.hidden = true; });
  chart.addEventListener('click',e => {
    if (range.disabled || e.target === range) return;
    range.focus({preventScroll:true});
    move(hover(e));
    if (e.pointerType === 'touch') tip.hidden = true;
  });
  const clear = () => { tip.textContent = ''; set({}); };
  clear();
  const observer = new ResizeObserver(draw);
  observer.observe(chart);
  return {set,tick,clear,destroy(){ observer.disconnect(); root.remove(); }};
}
