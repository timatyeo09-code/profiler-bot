import {clusters} from './video-signals.js';

// Observable entries from the suite's BTE catalogue. No scores or inferred states.
export const tags = {
  Acc:'Arm Cross', Ht:'Head Tilt', Ct:'Chin Thrust', Ef:'Eyebrow Flash', Hd:'Head Downcast',
  Lc:'Lip Compression', Lr:'Lip Retraction', Br:'Blink Rate', Sh:'Shrug', Ss:'Single Shoulder Shrug',
  Dsr:'Dominant Shoulder Retreat', Bn:'Eyebrow Narrowing', Sw:'Swallow', Ft:'Facial Touching',
  Tp:'Tapping', Jc:'Jaw Clench', Hb:'Head Back', Cs:'Chin Stroke', Pt:'Posture Tilt'
};
export function stamp(seconds, precise = true) {
  const tenths = Math.round(seconds * 10);
  const pad = n => String(n).padStart(2,'0');
  return pad(Math.floor(tenths/600))+':'+pad(Math.floor(tenths/10)%60)+(precise?'.'+tenths%10:'');
}
export function nameOf(kind) {
  return ({question:'Question ends',reply:'Reply starts',baseline:'Reference',observation:'Observation'})[kind]
    || ('BTE · '+kind+' · '+tags[kind]);
}
export function observations(events) {
  return events.filter(e=>!e.supplied && !['reply','question'].includes(e.kind));
}
export function eventLine(e) {
  return stamp(e.time)+'  '+nameOf(e.kind)+'  '+e.label;
}
export function intervals(events) {
  const out=[];
  let q;
  for(const e of events) {
    if(e.kind==='question') q=e;
    if(e.kind==='reply' && q && e.time>q.time) {
      out.push({time:q.time, label:'Marked interval '+(e.time-q.time).toFixed(2)+' s before the reply at '+stamp(e.time)+' · '+q.label});
      q=null;
    }
  }
  return out;
}
export function reference(events, duration) {
  const start=events.find(e=>e.kind==='baseline')?.time ?? 0;
  return {start, end:Math.min(duration,start+5)};
}

// Only report ranges for windows with enough measured data. These ratios describe
// the picture, not the person's state. Samples are deduplicated on replay by caller.
export function faceSummary(samples, ref) {
  const base = samples.filter(s=>s.time>=ref.start && s.time<ref.end);
  const later = samples.filter(s=>s.time>=ref.end);
  if (!samples.length) return [];
  if (base.length<5 || later.length<5) return [{time:ref.start,label:'Play the reference window and a later section with one face visible to compare facial landmarks.'}];
  const mean=(a,k)=>a.reduce((n,s)=>n+s[k],0)/a.length;
  return [['mouth','Lip gap / mouth width'],['eyes','Eyelid gap / eye width']].map(([k,name])=>{
    const avg=mean(base,k);
    const peak=later.reduce((a,b)=>Math.abs(a[k]-avg)>=Math.abs(b[k]-avg)?a:b);
    return {time:peak.time,kind:k, label:name+' · reference mean '+avg.toFixed(2)+', later mean '+mean(later,k).toFixed(2)+'. Largest sampled difference at '+stamp(peak.time)+' ('+peak[k].toFixed(2)+').'};
  });
}
export function localReview(events, pauses, face, duration) {
  const ref=reference(events,duration);
  const quiet=pauses.map(p=>({time:p.start,kind:'quiet',label:'Quiet gap · '+(p.end-p.start).toFixed(2)+' s'}));
  const shifts=faceSummary(face,ref);
  const changes=observations(events).filter(e=>e.kind!=='baseline').concat(quiet,shifts.filter(e=>e.kind));
  const groups=clusters(changes).map(group=>({time:group[0].time,label:'Check together · '+group.map(e=>e.label).join(' / ')}));
  const points=[{time:ref.start,label:'Reference window to '+stamp(ref.end)+'. Check that this section is comparable.'}];
  const questions=events.filter(e=>e.kind==='question');
  questions.forEach((q,i)=>{
    const until=questions[i+1]?.time??duration+1;
    const after=changes.filter(e=>e.time>=q.time && e.time<until && e.time<=q.time+10)
      .sort((a,b)=>a.time-b.time).slice(0,3);
    if(after.length) points.push({time:q.time,label:'After “'+q.label+'” · '+after.map(e=>stamp(e.time)+' '+e.label).join(' / ')});
  });
  if(shifts.length) points.push(...shifts,{label:'Only sampled frames are included. Speech, camera angle, cuts and lighting can change these ratios.'});
  return [...points,...intervals(events),...quiet,...(groups.length?groups:[{label:'No cluster of different marked changes within four seconds yet.'}])];
}

// Construct a transparent preview of every text field that can leave the browser.
// In training, neither the first attempt nor its tags are included, even indirectly.
export function reviewContext({training, sam, events, pauses, script}) {
  const lines = sam ? [script] : ['Fictional role-play. No audio is supplied to the AI.'];
  if(!training) {
    const supplied=events.filter(e=>!e.supplied).map(eventLine);
    if(supplied.length) lines.push('Unverified observer annotations',...supplied);
    lines.push(...intervals(events).map(e=>stamp(e.time)+'  '+e.label));
  }
  if(pauses.length) lines.push('Estimated low-volume intervals only',...pauses.map(p=>stamp(p.start)+' to '+stamp(p.end)));
  const context=lines.join('\n');
  return context.length>6000 ? context.slice(0,5950)+'\n[Additional annotations omitted.]' : context;
}
