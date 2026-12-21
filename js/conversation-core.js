import {hasInterviewWork,exportInterviewMarkdown} from './interview-core.js';

// Conversation Review records evidence and human questions. It performs no
// classification of emotion, identity, personality, honesty or intent.
export const LIMITS = Object.freeze({words:1000,reviews:32,quote:600,note:1200,duration:180,liveDuration:86400});

const boundedDuration = (value,max=LIMITS.liveDuration) => Number.isFinite(value) ? Math.max(0,Math.min(max,value)) : 0;
const clean = value => typeof value === 'string' ? value.trim() : '';
const seconds = value => typeof value === 'number' ? value :
  typeof value === 'string' && value.trim() && /^\d+(\.\d+)?$/.test(value.trim()) ? Number(value) : NaN;

export function reviewTime(value) {
  const tenths = Math.round(Math.max(0,Number.isFinite(value)?value:0)*10);
  return String(Math.floor(tenths/600)).padStart(2,'0')+':'+((tenths%600)/10).toFixed(1).padStart(4,'0');
}

export function normaliseWords(input,duration) {
  if(!Array.isArray(input))return [];
  const end = boundedDuration(duration);
  return input.slice(-LIMITS.words).filter(word => word && typeof word.text==='string' && word.text.trim() &&
    Number.isFinite(word.start) && Number.isFinite(word.end) && word.start>=0 && word.end>=word.start && word.end<=end)
    .map(word=>({text:word.text.trim().slice(0,120),start:word.start,end:word.end,estimated:word.estimated!==false}));
}

export function segmentsForReview(input,duration) {
  const words=normaliseWords(input,duration),result=[];
  let current=null,count=0;
  const flush=()=>{if(current){result.push(current);current=null;count=0;}};
  for(const word of words){
    if(current&&(word.start-current.end>1.2||word.start<current.start||count>=14||current.text.length+word.text.length+1>LIMITS.quote))flush();
    if(!current)current={text:word.text,start:word.start,end:word.end,estimated:word.estimated,origin:'transcript'};
    else{current.text+=' '+word.text;current.end=Math.max(current.end,word.end);current.estimated ||= word.estimated;}
    count++;
    if(/[.!?][”"']?$/.test(word.text))flush();
  }
  flush();return result.slice(-80);
}

function originalCopy(value,duration) {
  if(!value||typeof value!=='object')return null;
  const text=clean(value.text),start=seconds(value.start),end=seconds(value.end);
  if(!text||text.length>LIMITS.quote||!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<start||end>duration)return null;
  return Object.freeze({text,start,end,estimated:value.estimated!==false,origin:'transcript'});
}

export function makeExcerpt(input={},context={}) {
  if(!input||typeof input!=='object')input={};
  if(!context||typeof context!=='object')context={};
  const errors=[],duration=boundedDuration(context.duration,context.mode==='camera'?LIMITS.liveDuration:LIMITS.duration),text=clean(input.text);
  const start=seconds(input.start),end=seconds(input.end);
  if(!text)errors.push('Enter the words for this statement.');
  else if(text.length>LIMITS.quote)errors.push('Keep each statement to '+LIMITS.quote+' characters.');
  if(!Number.isFinite(start)||!Number.isFinite(end))errors.push('Enter a start and end time in seconds.');
  else if(start<0||end<start||end>duration)errors.push('Use times between 0 and '+duration.toFixed(1)+' seconds, with the end after or at the start.');
  const source=context.original??input.original;
  const original=originalCopy(source,duration);
  if(source&&!original)errors.push('The original excerpt is outside this source. Select it again.');
  if(errors.length)return {excerpt:null,errors};
  const corrected=!!original&&(text!==original.text||start!==original.start||end!==original.end);
  return {excerpt:{text,start,end,timing:original?(corrected?'manually corrected':original.estimated?'estimated transcript timing':'transcript timing; check playback'):'manually entered',original,corrected,point:start===end},errors:[]};
}

export function makeReview(input={},context={}) {
  if(!input||typeof input!=='object')input={};
  if(!context||typeof context!=='object')context={};
  const errors=[],a=makeExcerpt(input.a,context),b=makeExcerpt(input.b,context);
  errors.push(...a.errors.map(error=>'Statement A: '+error),...b.errors.map(error=>'Statement B: '+error));
  const notes={};
  for(const [key,label] of [['observation','Observation'],['alternative','Another explanation'],['question','Next question']]){
    notes[key]=clean(input[key]);
    if(notes[key].length>LIMITS.note)errors.push(label+' must be no more than '+LIMITS.note+' characters.');
  }
  if(!['demo','clip','camera'].includes(context.mode))errors.push('Choose a practice source first.');
  if(!Number.isFinite(context.duration)||context.duration<=0||context.duration>(context.mode==='camera'?LIMITS.liveDuration:LIMITS.duration))errors.push('The practice source is not ready.');
  if(errors.length)return {review:null,errors};
  const id=typeof input.id==='string'&&/^[a-zA-Z0-9-]{1,60}$/.test(input.id)?input.id:'review';
  return {review:{id,source:Object.freeze({mode:context.mode,shared:context.mode==='camera'&&context.shared===true}),a:a.excerpt,b:b.excerpt,...notes},errors:[]};
}

const md=value=>clean(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/[\\`*_[\]{}()#+.!|~-]/g,'\\$&');
const quote=value=>String(value||'').split(/\r?\n/).map(line=>'> '+md(line)).join('\n');
const sourceName=source=>source?.mode==='demo'?'Scripted demonstration':source?.mode==='camera'?(source.shared?'Live shared-call practice':'Live self-practice'):source?.mode==='clip'?'Recorded practice clip':'Practice questions · no media source';

export function hasConversationContent(snapshot) {
  return !!(snapshot?.reviews?.length||snapshot?.words?.length||hasInterviewWork(snapshot?.interview));
}

export function exportConversationMarkdown(snapshot={}) {
  const reviews=Array.isArray(snapshot.reviews)?snapshot.reviews.slice(0,LIMITS.reviews):[];
  const out=['## Conversation Review','',sourceName(snapshot.source),'',
    'Selected statements and learner notes. A difference in wording does not establish deception. No media is included.',
    snapshot.source?.mode==='camera'?'Live material was not recorded; these timestamps do not provide replay.':'Check quoted words and timing against the recording.', ''];
  const reviewTitle=typeof snapshot.metadata?.reviewTitle==='string'?snapshot.metadata.reviewTitle.trim().slice(0,120):'';
  if(reviewTitle)out.push('**Review title:** '+md(reviewTitle),'');
  if(snapshot.hasUnsavedDraft)out.push('An unfinished statement-comparison draft was not included.','');
  if(!reviews.length)out.push('No saved statement comparisons.','');
  for(let i=0;i<reviews.length;i++){
    const review=reviews[i];out.push('### Review '+(i+1),'');
    for(const [label,item] of [['A',review.a],['B',review.b]]){
      if(!item)continue;
      out.push('**Statement '+label+' · '+reviewTime(item.start)+'–'+reviewTime(item.end)+'**','',quote(item.text),'','Timing: '+md(item.timing)+'.');
      if(item.corrected&&item.original)out.push('','Transcript snapshot when selected · '+reviewTime(item.original.start)+'–'+reviewTime(item.original.end)+
        (item.original.estimated?' · estimated timing':' · check timing against the source')+':','',quote(item.original.text));
      out.push('');
    }
    for(const [key,label] of [['observation','Observed evidence'],['alternative','Another possible explanation'],['question','Next neutral question']]){
      if(review[key])out.push('**'+label+'**','',quote(review[key]),'');
    }
  }
  const words=normaliseWords(snapshot.words,snapshot.source?.duration);
  if(words.length){out.push('### Transcript at export','',quote(words.map(word=>word.text).join(' ')),'','Transcript wording and timing may be inaccurate. Saved excerpts preserve their own original snapshot.','');}
  if(hasInterviewWork(snapshot.interview))out.push(exportInterviewMarkdown(snapshot.interview),'');
  return out.join('\n');
}
