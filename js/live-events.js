// Local review prompts on the media clock. Temporal proximity does not establish
// a speaker, cause or mental state. The thresholds below are display heuristics.
const valid = t => Number.isFinite(t) && t >= 0;
const timed = item => valid(item?.start) && valid(item.end) && item.end >= item.start;
const token = text => String(text || '').toLowerCase().replace(/[’‘]/g, "'")
  .replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '');
const trim = (s,max) => s.length <= max ? s : s.slice(0,max-1).trimEnd()+'…';
const phrase = words => words.map(w => w.text).join(' ').trim().replace(/^[“"‘]+|[.,!?;:”"’]+$/gu, '');
const fillers = /^(?:u+h+|u+m+|e+r+m*|h+m+|m{2,})$/;
const qualifiers = new Set('maybe perhaps possibly probably might could roughly approximately seems apparently depends try'.split(' '));
function lexical(key) {
  if (fillers.test(key)) return 'filler';
  return qualifiers.has(key) ? 'qualifier' : '';
}

// A repeat's start/end span includes intervening speech. Match the complete
// token sequence at each occurrence rather than highlighting the whole span.
function matches(words,i,keys,r) {
  if (i<0 || i+keys.length>words.length || words[i].start<r.start ||
      words[i+keys.length-1].end>r.end) return false;
  return keys.every((key,j)=>token(words[i+j].text)===key &&
    (!j || words[i+j].start-words[i+j-1].end<=1.5));
}
export function wordKind(word,words=[],repeats=[]) {
  const key=token(word?.text);
  if (!key) return '';
  for (const r of repeats) {
    if (!timed(r) || word.start<r.start || word.end>r.end || !r.text) continue;
    const keys=r.text.split(/\s+/).map(token);
    if (keys.length>4 || !keys.includes(key)) continue;
    const i=words.indexOf(word);
    if (keys.length===1 || (i>=0 && keys.some((_,j)=>matches(words,i-j,keys,r)))) return 'repeat';
  }
  return lexical(key);
}

// Keep only measured quiet bounded by two sustained sounds. Lost frames,
// muted devices and leading/trailing silence cannot establish an interval.
export function findLivePauses(points=[]) {
  const pauses=[];
  let last=-1, loud=0, reference=0, start=null, end=null;
  for (const p of points) {
    const ok=valid(p?.time) && valid(p.level) && p.level<=1;
    if (!ok || p.time<=last || p.time-last>.16) {
      reference=loud=0;
      start=end=null;
    }
    if (!ok) { last=-1; continue; }
    last=p.time;
    if (p.level >= Math.max(.007,reference*.1)) {
      reference=Math.max(p.level,reference*.91);
      if (loud===0) end=last;
      if (loud===1 && start!==null) {
        if (end-start>=.4-1e-8) pauses.push({start,end});
        start=null;
      }
      loud++;
    } else {
      if (loud) start=loud>=2 ? last : null;
      loud=0;
    }
  }
  return pauses.slice(-32);
}

function pitchChanges(points,median) {
  const changes=[];
  if (!(median>=60 && median<=500) || !Number.isFinite(median)) return changes;
  let start=0,last=-1,direction=0,n=0,total=0,near=0;
  for (const p of points) {
    if (!valid(p?.time) || !Number.isFinite(p.hz) || p.hz<60 || p.hz>500 ||
        (p.level!==undefined && !(p.level>=.002 && p.level<=1))) { n=0; continue; }
    const ratio=p.hz/median;
    if (Math.abs(ratio-1)<.15) near++;
    // Ignore isolated estimates and likely octave jumps.
    const side=ratio>1.2 && ratio<1.8 ? 1 : ratio<.8 && ratio>.55 ? -1 : 0;
    if (!side) { n=0; continue; }
    if (!n || p.time-last>.16 || p.time<=last || side!==direction) {
      start=p.time;
      n=total=0;
      direction=side;
    }
    last=p.time;
    n++;
    total+=p.hz;
    if (n>=5 && last-start>=.20-1e-8 && (start-(changes.at(-1)?.time??-10))>2) {
      const hz=Math.round(total/n);
      changes.push({time:start,kind:'pitch',label:'Pitch '+(side>0?'above':'below')+' median',
        note:hz+' Hz vs '+Math.round(median)+' Hz median'});
    }
  }
  return near>=8 ? changes : [];
}

function languageEvents(words,repeats) {
  const result=[], repeated=new Set();
  for (const r of repeats) {
    if (!timed(r) || !r.text || !Number.isInteger(r.count) || r.count<2) continue;
    const keys=r.text.split(/\s+/).map(token);
    if (keys.length>4) continue;
    const hits=[];
    for (let i=0;i<words.length && words[i].start<=r.end;i++) {
      if (!matches(words,i,keys,r)) continue;
      hits.push(words[i].start);
      keys.forEach((_,j)=>repeated.add(words[i+j]));
      i+=keys.length-1;
    }
    const first=words.findIndex(w=>w.start===hits[0]);
    const exact=first===-1 ? r.text : phrase(words.slice(first,first+keys.length));
    result.push({time:r.start,hits,kind:'repeat',label:'Repeated words',
      note:'“'+trim(exact,38)+'” ×'+r.count});
  }
  for (const w of words) {
    if (repeated.has(w)) continue;
    const kind=lexical(token(w.text));
    if (!kind) continue;
    const label=kind==='filler'?'Spoken filler':'Wording to check';
    result.push({time:w.start,kind,label,note:label+' · “'+trim(phrase([w]),26)+'”'});
  }
  return result;
}

function contextAt(words,time) {
  // Select the closest utterance. Avoid joining two separate sentences in
  // a quote simply because the cue was near a break in speech.
  const groups=[];
  const distance=w=>Math.max(0,time-w.end,w.start-time);
  for (const word of words) {
    if (distance(word)>1.25) continue;
    const prev=groups.at(-1)?.at(-1);
    if (!prev || word.start-prev.end>.7 || /[.?!][”’"]?$/.test(prev.text)) groups.push([]);
    groups.at(-1).push(word);
  }
  const nearest=group=>Math.min(...group.map(distance));
  const nearby=groups.sort((a,b)=>nearest(a)-nearest(b))[0]||[];
  const quote=trim(nearby.map(w=>w.text).join(' '),110);
  const keys=nearby.map(w=>token(w.text)).join(' ');
  let question='What was happening for you at that point?';
  if (/\b(?:depends|depending)\b/.test(keys)) question='What does it depend on for you?';
  else if (/\btry\b/.test(keys)) question='What would help you make that work?';
  else if (/\b(?:prefer|matters|important|value|priority)\b/.test(keys)) question='What matters most to you here?';
  else if (/\b(?:need|needs|help|support)\b/.test(keys)) question='What would be useful to you right now?';
  else if (/\b(?:decide|decided|decision|choose|choice|options|might|maybe|perhaps|could)\b/.test(keys)) question='What options are you considering?';
  else if (/\b(?:friday|deadline|tomorrow|today|week)\b/.test(keys)) question='What timing would work for you?';
  else if (nearby.length) {
    const exact=phrase(nearby);
    question=exact.length>0 && exact.length<=48 && !fillers.test(keys)
      ? 'What do you mean by “'+exact+'”?' : 'What would you like me to understand about that?';
  }
  return {quote,question,estimated:nearby.some(w=>w.estimated)};
}

const faceLabels={
  eyes:'Eyelid gap measured',mouth:'Mouth gap measured',
  'mouth-change':'Mouth opening changed','eye-reduction':'Eye opening reduced','head-change':'Head position changed'
};
function faceLabel(m) {
  if (m.origin==='manual') return '';
  if (Object.hasOwn(faceLabels,m.kind)) return faceLabels[m.kind];
  if (['Mouth opening changed','Eye opening reduced','Head orientation changed'].includes(m.label)) return m.label;
  return '';
}

// Anchor on the measured change, then look no further than 1.25 seconds
// either side. A quiet interval can overlap the anchor. A phrase can recur
// without the intervening words becoming part of the repetition.
export function buildMoments({marks=[],words=[],points=[],pauses,repeats=[],median,live=false}={}) {
  const transcript=words.filter(w=>timed(w) && typeof w.text==='string' && w.text.trim());
  const quiet=pauses??(live?findLivePauses(points):[]);
  const cues=[
    ...languageEvents(transcript,repeats),
    ...quiet.filter(p=>timed(p)&&p.end-p.start>=.4-1e-8).map(p=>({
      time:p.start,end:p.end,kind:'pause',label:'Quiet interval',note:(p.end-p.start).toFixed(1)+' s quiet'})),
    ...pitchChanges(points,median)
  ];
  const out=[],used=new Set();
  function add(time,mark,cue) {
    const signals=new Map();
    const include=event=>{
      used.add(event);
      if (!signals.has(event.kind)) signals.set(event.kind,event.note);
    };
    if (cue) include(cue);
    for (const event of cues) {
      if (Math.abs(event.time-time)<=1.25 || (event.end && time>=event.time && time<=event.end+.5) ||
          event.hits?.some(at=>Math.abs(at-time)<=1.25)) include(event);
    }
    const {quote,question,estimated}=contextAt(transcript,time);
    const face=mark && faceLabel(mark);
    const title=face || (mark?'Your mark':cue.label);
    const kind=mark?(face?'face':'mark'):cue.kind;
    const notes=[...signals.values()].slice(0,3);
    if (mark && !face && mark.label) notes.unshift(trim(String(mark.label),65));
    if (estimated) notes.push('Approximate word timing');
    const combined=!!face && (!!signals.size || !!quote);
    const label=combined ? title+(quote?' · words nearby':' · audio nearby') : title;
    out.push({time,label,kind:combined?'combined':kind,quote,question,
      detail:notes.join(' · ') || 'Check the context around this moment.'});
  }
  for (const m of marks) if (valid(m?.time)) add(m.time,m,null);
  // Prefer complete phrases to filler and pitch markers. Limit standalone
  // prompts without deleting any of the original observations or chart data.
  const rank={repeat:0,pause:1,filler:2,qualifier:3,pitch:4};
  cues.sort((a,b)=>rank[a.kind]-rank[b.kind] || a.time-b.time);
  for (const cue of cues) {
    if (!used.has(cue) && !out.some(m=>Math.abs(m.time-cue.time)<1.65)) add(cue.time,null,cue);
  }
  return out.sort((a,b)=>a.time-b.time).slice(-64);
}
