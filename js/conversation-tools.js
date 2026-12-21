import {LIMITS,normaliseWords,reviewTime,segmentsForReview} from './conversation-core.js';
import {hasInterviewWork,exportInterviewHtml} from './interview-core.js';

// Navigation and report helpers only. These functions make no judgements about
// a person's feelings, intent, identity or honesty and perform no I/O.
const text=value=>typeof value==='string'?value:'';
const compact=value=>text(value).replace(/\s+/g,' ').trim();
const object=value=>value&&typeof value==='object'&&!Array.isArray(value)?value:{};

export function filterReviewSegments(segments,query='') {
  if(!Array.isArray(segments))return [];
  const needle=compact(query).slice(0,160).toLowerCase();
  return segments.filter(segment=>segment&&typeof segment.text==='string'&&segment.text.trim()&&
    (!needle||compact(segment.text).toLowerCase().includes(needle)));
}

export function excerptAtTime(words,time,duration) {
  if(!Number.isFinite(time)||!Number.isFinite(duration)||duration<=0||duration>LIMITS.liveDuration||time<0||time>duration)return null;
  const segments=segmentsForReview(words,duration);
  let closest=null,distance=Infinity;
  for(const segment of segments){
    const gap=time<segment.start?segment.start-time:time>segment.end?time-segment.end:0;
    if(gap<distance){closest=segment;distance=gap;}
    if(gap===0)break;
  }
  return closest&&distance<=2?{...closest}:null;
}

export const QUESTION_TEMPLATES=Object.freeze([
  Object.freeze({id:'clarify-wording',label:'Clarify the wording',text:'What did you mean by the words you used in each statement?'}),
  Object.freeze({id:'changed-plan',label:'Check the plan',text:'How does the plan stand now, and has anything changed since we first discussed it?'}),
  Object.freeze({id:'missing-context',label:'Add context',text:'What context would help me understand these statements together?'}),
  Object.freeze({id:'invite-correction',label:'Invite a correction',text:'Have I understood your words correctly? What would you like me to correct or add?'})
]);

const escapeHtml=value=>text(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
  .replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const bounded=(value,max)=>text(value).trim().slice(0,max);
const quoteHtml=value=>'<blockquote>'+escapeHtml(bounded(value,LIMITS.quote))+'</blockquote>';
const sourceName=source=>source.mode==='demo'?'Scripted demonstration':source.mode==='camera'?
  (source.shared===true?'Live shared-call practice':'Live self-practice'):source.mode==='clip'?'Recorded practice clip':'Practice source not specified';
function timeRange(value) {
  return Number.isFinite(value.start)&&Number.isFinite(value.end)&&value.start>=0&&value.end>=value.start&&value.end<=LIMITS.liveDuration?
    reviewTime(value.start)+'–'+reviewTime(value.end):'Timing needs checking';
}
function statementHtml(value,label) {
  const item=object(value);
  if(!text(item.text).trim())return '<section class="statement"><h3>Statement '+label+'</h3><p>Statement not supplied.</p></section>';
  const out=['<section class="statement"><h3>Statement '+label+' <span>'+escapeHtml(timeRange(item))+'</span></h3>',quoteHtml(item.text),
    '<p class="caption">'+escapeHtml(bounded(item.timing,100)||'Check wording and timing against the source.')+'</p>'];
  const original=object(item.original);
  if(item.corrected&&text(original.text).trim())out.push('<div class="original"><h4>Transcript snapshot when selected</h4>',
    '<p class="caption">'+escapeHtml(timeRange(original))+' · '+(original.estimated===false?'Check timing against the source':'Estimated timing')+'</p>',quoteHtml(original.text),'</div>');
  out.push('</section>');return out.join('\n');
}

export function exportReviewHtml(snapshot={}) {
  const report=object(snapshot),source=object(report.source),metadata=object(report.metadata);
  const title=bounded(metadata.reviewTitle,120);
  const reviews=Array.isArray(report.reviews)?report.reviews.filter(review=>review&&typeof review==='object'&&!Array.isArray(review)).slice(0,LIMITS.reviews):[];
  const questions=reviews.filter(review=>text(review.question).trim()).length;
  const live=source.mode==='camera';
  const out=['<!doctype html>','<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>BIL Conversation Review</title>',
    '<style>body{margin:0;background:#eef3f5;color:#162f3d;font:16px/1.6 system-ui,sans-serif}main{max-width:900px;margin:32px auto;padding:36px;background:white;border:1px solid #ccd8de;border-radius:12px}header{border-bottom:2px solid #266b72;padding-bottom:20px;margin-bottom:24px}h1{margin:0;font-size:30px;line-height:1.25}h2{font-size:21px;margin:0 0 16px}h3{font-size:16px;margin:0 0 8px}h3 span{display:block;font-size:13px;font-weight:400}h4{font-size:13px;margin:12px 0 4px}p{margin:8px 0}.subtitle{font-size:20px;color:#245a61}.caption{font-size:13px;color:#445e6b}.counts{font-size:14px;font-weight:600}.review{border:1px solid #c7d9de;border-radius:8px;padding:20px;margin:0 0 20px;break-inside:avoid}.pair{display:grid;grid-template-columns:1fr 1fr;gap:22px}.statement{min-width:0}blockquote{margin:8px 0;padding:8px 12px;border-left:3px solid #47888c;white-space:pre-wrap;overflow-wrap:anywhere}.original{border-top:1px solid #dce5e8;margin-top:12px}.original blockquote{font-size:13px;color:#445e6b}.note{white-space:pre-wrap;overflow-wrap:anywhere}.note-label{font-weight:600;font-size:14px;margin-top:16px}footer{margin-top:24px;border-top:1px solid #c7d9de;padding-top:16px;font-size:13px;color:#445e6b}.interview{margin-top:24px}.interview table{width:100%;border-collapse:collapse;font-size:13px;margin:12px 0 24px}.interview th,.interview td{text-align:left;vertical-align:top;padding:8px;border-bottom:1px solid #ccd8de;overflow-wrap:anywhere}.interview th{background:#edf5f5}.interview table th:first-child{width:40%}.transcript{margin-top:24px}.transcript blockquote{font-size:14px}.notice{padding:10px 14px;background:#edf5f5;border-radius:6px}@media(max-width:650px){main{margin:0;padding:20px;border:0;border-radius:0}.pair{grid-template-columns:1fr}}@media print{body{background:white;font-size:11pt}main{max-width:none;margin:0;padding:0;border:0;border-radius:0}.review{break-inside:avoid}h1{font-size:24pt}h2{font-size:16pt}.notice{background:white}}@page{margin:18mm}</style>',
    '</head><body><main><header><p class="caption">BEHAVIOURAL INTELLIGENCE LAB</p><h1>BIL Conversation Review</h1>',
    title?'<p class="subtitle">'+escapeHtml(title)+'</p>':'',
    '<p>'+escapeHtml(sourceName(source))+'</p>',
    '<p class="counts">'+reviews.length+' saved review'+(reviews.length===1?'':'s')+' · '+questions+' next question'+(questions===1?'':'s')+'</p>',
    '<p class="caption">'+(live?'Live video and audio were not recorded. Timestamps identify notes; replay is unavailable.':source.mode==='demo'?'The demonstration is scripted. Words and movements are simulated.':'Check quoted words and timing against the original recording.')+'</p></header>',
    '<p class="notice">Selected statements and human observations. A difference in wording does not establish deception.</p>'];
  if(report.hasUnsavedDraft===true)out.push('<p class="caption">An unfinished statement-comparison draft was not included.</p>');
  if(!reviews.length)out.push('<p>No saved statement comparisons.</p>');
  reviews.forEach((review,index)=>{
    out.push('<article class="review"><h2>Review '+(index+1)+'</h2><div class="pair">',statementHtml(review.a,'A'),statementHtml(review.b,'B'),'</div>');
    for(const [key,label] of [['observation','Observed evidence'],['alternative','Another possible explanation'],['question','Next neutral question']]){
      const note=bounded(review[key],LIMITS.note);if(note)out.push('<p class="note-label">'+label+'</p><p class="note">'+escapeHtml(note)+'</p>');
    }
    out.push('</article>');
  });
  const words=normaliseWords(report.words,source.duration);
  if(words.length)out.push('<section class="transcript"><h2>Transcript at export</h2><blockquote>'+escapeHtml(words.map(word=>word.text).join(' '))+'</blockquote><p class="caption">Transcript wording and timing may be inaccurate. Saved excerpts preserve their own selected snapshot.</p></section>');
  if(hasInterviewWork(report.interview))out.push(exportInterviewHtml(report.interview));
  out.push('<footer>No media is included. This report records observations and questions, not findings about honesty, emotion, intent or risk.</footer></main></body></html>');
  return out.filter(Boolean).join('\n');
}
