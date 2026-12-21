import {LIMITS,makeReview,normaliseWords} from './conversation-core.js';
import {INTERVIEW_LIMITS,normaliseInterview} from './interview-core.js';

// Explicit saves only. BILAuth owns account/tab isolation; this module never
// falls back to a shared browser key and never stores media or editor drafts.
const KEY='bil-practice-library-v1';
const SCHEMA='bil-practice-library';
const SESSION_SCHEMA='bil-practice-session';
const MAX_ENTRIES=40,MAX_DOCUMENT_BYTES=2*1024*1024,MAX_FILE_BYTES=INTERVIEW_LIMITS.importBytes;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const clone=value=>JSON.parse(JSON.stringify(value));
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const bytes=value=>new TextEncoder().encode(value).byteLength;
const fail=message=>{throw new Error(message);};

function string(value,label,max,optional=false){
  if(value===undefined&&optional)return '';
  if(typeof value!=='string')fail(label+' must be text.');
  const result=value.trim();
  if(result.length>max)fail(label+' is too long.');
  return result;
}
function boolean(value,label,fallback=false){
  if(value===undefined)return fallback;
  if(typeof value!=='boolean')fail(label+' must be true or false.');
  return value;
}
function timestamp(value){
  if(typeof value!=='string'||value.length>30)fail('The saved date is invalid.');
  const date=new Date(value);
  if(!Number.isFinite(date.getTime())||date.toISOString()!==value)fail('The saved date is invalid.');
  return value;
}
function checkQuote(value,label){
  if(!record(value))fail(label+' is missing or invalid.');
  if(!string(value.text,label+' words',LIMITS.quote))fail(label+' words are empty.');
  if(!Number.isFinite(value.start)||!Number.isFinite(value.end))fail(label+' times must be numbers.');
  if(value.original!==undefined&&value.original!==null){
    if(!record(value.original))fail(label+' original excerpt is invalid.');
    if(!string(value.original.text,label+' original words',LIMITS.quote))fail(label+' original words are empty.');
    if(!Number.isFinite(value.original.start)||!Number.isFinite(value.original.end))fail(label+' original times must be numbers.');
    boolean(value.original.estimated,label+' original timing flag',true);
  }
}

function sanitiseReport(value){
  if(!record(value)||value.version!==1)fail('Use a supported version 1 practice report.');
  if(!record(value.source))fail('The report source is missing.');
  const {mode,duration}=value.source;
  if(!['','demo','clip','camera'].includes(mode))fail('The report source mode is invalid.');
  const maximum=mode==='camera'?LIMITS.liveDuration:LIMITS.duration;
  if(!Number.isFinite(duration)||duration<0||duration>maximum||(mode===''&&duration!==0))fail('The report source duration is invalid.');
  const shared=boolean(value.source.shared,'The shared-source flag');
  if(shared&&mode!=='camera')fail('Only a live source can be shared.');
  if(value.metadata!==undefined&&!record(value.metadata))fail('Report details are invalid.');
  const reviewTitle=string(value.metadata?.reviewTitle,'Review title',120,true);
  if(value.exportOptions!==undefined&&!record(value.exportOptions))fail('Export options are invalid.');
  const includeCurrentTranscript=boolean(value.exportOptions?.includeCurrentTranscript,'The transcript choice');
  const suppliedWords=value.words===undefined?[]:value.words;
  if(!Array.isArray(suppliedWords)||suppliedWords.length>LIMITS.words)fail('The transcript is invalid or too long.');
  for(const word of suppliedWords){
    if(!record(word)||!string(word.text,'Transcript word',120)||!Number.isFinite(word.start)||!Number.isFinite(word.end)||
      word.start<0||word.end<word.start||word.end>duration||duration===0)fail('A transcript word or its timing is invalid.');
    boolean(word.estimated,'The transcript timing flag',true);
  }
  const suppliedReviews=value.reviews===undefined?[]:value.reviews;
  if(!Array.isArray(suppliedReviews)||suppliedReviews.length>LIMITS.reviews)fail('The saved comparisons are invalid or too numerous.');
  const reviewIds=new Set();
  const source={mode,shared,duration};
  const reviews=suppliedReviews.map(item=>{
    if(!record(item)||typeof item.id!=='string'||!/^[a-zA-Z0-9-]{1,60}$/.test(item.id)||reviewIds.has(item.id))fail('A comparison identifier is invalid or repeated.');
    reviewIds.add(item.id);
    checkQuote(item.a,'Statement A');checkQuote(item.b,'Statement B');
    for(const key of ['observation','alternative','question'])string(item[key],key,LIMITS.note,true);
    if(item.source!==undefined&&(!record(item.source)||item.source.mode!==mode||
      boolean(item.source.shared,'The comparison source flag')!==shared))fail('A comparison belongs to a different source.');
    const result=makeReview(item,source);
    if(result.errors.length)fail('A saved comparison is invalid: '+result.errors.join(' '));
    return result.review;
  });
  const report={version:1,metadata:{reviewTitle},source,
    words:includeCurrentTranscript?normaliseWords(suppliedWords,duration):[],reviews,
    exportOptions:{includeCurrentTranscript}};
  if(value.interview!==undefined&&value.interview!==null){
    report.interview=normaliseInterview(value.interview,{strict:true});
    for(const question of report.interview.questions){
      if((question.start!==null&&(duration===0||question.start>duration))||
        (question.end!==null&&(duration===0||question.end>duration)))fail('A question window is outside this report source.');
    }
  }
  return report;
}

function validateEntry(value){
  if(!record(value)||typeof value.id!=='string'||!UUID.test(value.id))fail('A library entry identifier is invalid.');
  const title=string(value.title,'Session title',120);
  if(!title)fail('A session title is missing.');
  if(typeof value.trashed!=='boolean')fail('The library entry state is invalid.');
  return {id:value.id,title,createdAt:timestamp(value.createdAt),trashed:value.trashed,report:sanitiseReport(value.report)};
}

function filePayload(entry){
  const item=validateEntry(entry);
  return {schema:SESSION_SCHEMA,version:1,title:item.title,createdAt:item.createdAt,report:item.report};
}

export function serializeSession(entry){
  const text=JSON.stringify(filePayload(entry),null,2);
  if(bytes(text)>MAX_FILE_BYTES)fail('This session is too large to download. Remove unnecessary transcript text and save a smaller copy.');
  return text;
}

export function createPracticeLibrary({storage,mode,now=()=>new Date().toISOString(),id=()=>globalThis.crypto.randomUUID()}={}){
  if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')fail('Practice storage is unavailable.');
  if(!['account','guest'].includes(mode))fail('The practice storage mode is invalid.');
  function read(){
    const text=storage.getItem(KEY);
    if(text===null||text===undefined)return [];
    try{
      if(typeof text!=='string'||bytes(text)>MAX_DOCUMENT_BYTES)fail('Stored library is too large.');
      const data=JSON.parse(text);
      if(!record(data)||data.schema!==SCHEMA||data.version!==1||!Array.isArray(data.entries)||data.entries.length>MAX_ENTRIES)fail('Stored library format is invalid.');
      const entries=data.entries.map(validateEntry),ids=new Set(entries.map(entry=>entry.id));
      if(ids.size!==entries.length)fail('Stored library identifiers are repeated.');
      return entries;
    }catch{
      fail('The saved library could not be read. Nothing was changed. Export the current session separately and contact support.');
    }
  }
  function write(entries){
    const text=JSON.stringify({schema:SCHEMA,version:1,entries});
    if(bytes(text)>MAX_DOCUMENT_BYTES)fail('This browser library has reached its size limit. Export the current session instead.');
    // localStorage/sessionStorage setItem is atomic on quota failure. Do not
    // remove or clear an existing value before attempting this replacement.
    storage.setItem(KEY,text);
  }
  function add(report,title){
    const cleaned=sanitiseReport(report),entries=read();
    if(entries.length>=MAX_ENTRIES)fail('This library holds up to 40 sessions, including Trash. Export this session instead.');
    const entry={id:id(),title:title||cleaned.metadata.reviewTitle||cleaned.interview?.title||'Untitled practice session',createdAt:now(),trashed:false,report:cleaned};
    const valid=validateEntry(entry);
    if(entries.some(item=>item.id===valid.id))fail('A new session identifier could not be created. Try saving again.');
    serializeSession(valid); // Every library item must also fit its backup file.
    write([valid,...entries]);return clone(valid);
  }
  return Object.freeze({mode,
    list({trash=false}={}){
      if(typeof trash!=='boolean')fail('Choose saved sessions or Trash.');
      return clone(read().filter(entry=>entry.trashed===trash));
    },
    get(entryId){
      const entry=read().find(item=>item.id===entryId);return entry?clone(entry):null;
    },
    save:report=>add(report),
    setTrashed(entryId,trashed){
      if(typeof trashed!=='boolean')fail('Choose whether to move or restore the session.');
      const entries=read(),entry=entries.find(item=>item.id===entryId);
      if(!entry)fail('That saved session could not be found.');
      entry.trashed=trashed;write(entries);return clone(entry);
    },
    importSession(text){
      if(typeof text!=='string'||bytes(text)>MAX_FILE_BYTES)fail('Choose a practice-session JSON file no larger than 500 KB.');
      let data;try{data=JSON.parse(text);}catch{fail('This file is not valid JSON.');}
      if(!record(data)||data.schema!==SESSION_SCHEMA||data.version!==1)fail('Choose a version 1 BIL practice-session file.');
      const title=string(data.title,'Session title',120);
      if(!title)fail('The imported session needs a title.');
      timestamp(data.createdAt);
      return add(sanitiseReport(data.report),title);
    }
  });
}

export async function openPracticeLibrary(){
  if(!globalThis.window?.BILAuth)await import('/js/bil-auth.js?v=44');
  const auth=globalThis.window?.BILAuth;
  if(!auth||typeof auth.workspace!=='function')fail('Practice storage is unavailable. Export a file instead.');
  const storage=await auth.workspace();
  const state=auth.state;
  if(state?.closed)fail('Your account changed. Reopen the workspace before using saved sessions.');
  if(state?.profile?.id&&state.session?.user?.id!==state.profile.id)fail('Your account could not be verified. Export a file instead.');
  const mode=state?.profile?.id&&state?.session?.user?.id===state.profile.id?'account':'guest';
  return createPracticeLibrary({storage,mode});
}
