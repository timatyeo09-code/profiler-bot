// Human-authored preparation, not a score or finding about another person.
export const CARD_LIMITS=Object.freeze({title:120,note:2000,question:600,entries:40,fileBytes:65536,libraryBytes:1048576});
const KEY='bil-next-session-cards-v1',SCHEMA='bil-next-session-card',LIBRARY='bil-next-session-library';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const clone=x=>JSON.parse(JSON.stringify(x));
const bytes=x=>new TextEncoder().encode(x).byteLength;
const fail=message=>{throw new Error(message);};
function text(value,label,max){
  if(value===undefined)return '';
  if(typeof value!=='string')fail(label+' must be text.');
  const result=value.trim();if(result.length>max)fail(label+' is too long.');return result;
}
export function emptyCard(){return {version:1,title:'',source:'blank',facts:'',assumption:'',alternatives:'',questions:['','',''],nextStep:'',outcome:''};}
export function exampleCard(){return {version:1,title:'Sam practice: the unsent proposal',source:'sam',
  facts:'Sam said, “I will send the proposal on Tuesday.” At the next coaching session, Sam says it has not been sent.',
  assumption:'My first thought was: “Sam is avoiding it.” That is my interpretation, not an established fact.',
  alternatives:'The task might be unclear; another priority may have taken over; a resource may be missing; or Sam may no longer want to send it. These possibilities need checking.',
  questions:['What happened between deciding to send it and Tuesday?','What, if anything, got in the way?','Given what matters now, what would you like to do next?'],
  nextStep:'Ask Sam which next step, if any, they want to take, when they want to do it and what support would help. Agree the next step together.',outcome:''};}
const required=card=>[['Card title',card.title],['Exact words or observable facts',card.facts],['Your initial assumption',card.assumption],['Other possible explanations',card.alternatives],...card.questions.map((v,i)=>['Question '+(i+1),v]),['Next step to agree',card.nextStep]];
export function normaliseCard(value,{complete=false}={}){
  if(!record(value)||value.version!==1)fail('Use a supported version 1 Next Session Card.');
  const source=value.source??'blank';if(!['blank','sam'].includes(source))fail('The card source is invalid.');
  const card={version:1,title:text(value.title,'Card title',CARD_LIMITS.title),source};
  for(const key of ['facts','assumption','alternatives','nextStep','outcome'])card[key]=text(value[key],key,CARD_LIMITS.note);
  if(!Array.isArray(value.questions)||value.questions.length!==3)fail('Keep exactly three question fields.');
  card.questions=value.questions.map((v,i)=>text(v,'Question '+(i+1),CARD_LIMITS.question));
  if(complete){const missing=required(card).filter(([,v])=>!v).map(([label])=>label);if(missing.length)fail('Complete: '+missing.join(', ')+'.');}
  return card;
}
export function completion(value){const c=normaliseCard(value),missing=required(c).filter(([,v])=>!v).map(([label])=>label);return {done:8-missing.length,total:8,missing};}
export function hasCardWork(value){const c=normaliseCard(value);return !!(c.title||c.facts||c.assumption||c.alternatives||c.questions.some(Boolean)||c.nextStep||c.outcome);}
function saveable(card){
  if(!card.title)fail('Add a card title before saving.');
  if(![card.facts,card.assumption,card.alternatives,...card.questions,card.nextStep,card.outcome].some(Boolean))fail('Add a note or question before saving.');
}
export function serializeCard(value){const card=normaliseCard(value);if(!hasCardWork(card))fail('Add something to your card before exporting.');return JSON.stringify({schema:SCHEMA,version:1,card},null,2);}
export function parseCardFile(input){
  if(typeof input!=='string'||bytes(input)>CARD_LIMITS.fileBytes)fail('Choose a Next Session Card JSON file no larger than 64 KB.');
  let data;try{data=JSON.parse(input);}catch{fail('This file is not valid JSON.');}
  if(!record(data)||data.schema!==SCHEMA||data.version!==1)fail('Choose a version 1 BIL Next Session Card file.');
  const card=normaliseCard(data.card);if(!hasCardWork(card))fail('This card is empty.');return card;
}
function sections(card){return [['Exact words or observable facts',card.facts],['My initial assumption',card.assumption],['Other possible explanations',card.alternatives],...card.questions.map((v,i)=>['Question '+(i+1),v]),['Next step to agree',card.nextStep],['What happened afterwards',card.outcome]];}
export function exportCardText(value){
  const card=normaliseCard(value),progress=completion(card);
  return ['NEXT SESSION CARD',card.title||'Untitled card',card.source==='sam'?'Fictional practice: the unsent proposal. This is separate from Sam’s video challenge.':'Learner-authored preparation. Use anonymised practice notes.',
    progress.done===progress.total?'All preparation fields filled. Review the questions before use.':'Draft: '+progress.done+' of '+progress.total+' preparation fields filled.','',
    ...sections(card).flatMap(([label,v])=>[label.toUpperCase(),v||'Not yet added.','']),
    'AI Profiling Lab • AI organises. You judge. No mind reading.','This card records your observations and possible explanations; it does not establish another person’s honesty, emotion or intention.'].join('\n');
}
const escape=value=>String(value).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export function exportCardHtml(value){
  const card=normaliseCard(value),progress=completion(card);
  return '<!doctype html><html lang="en-GB"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Next Session Card</title><style>body{font:16px/1.6 system-ui;color:#102137;max-width:760px;margin:40px auto;padding:24px}h1{font-size:32px;line-height:1.2}h2{font-size:17px;color:#006c68;margin-top:24px}p{white-space:pre-wrap;overflow-wrap:anywhere}.meta,footer{font-size:13px;color:#4d6170}section{break-inside:avoid}footer{border-top:1px solid #ccc;margin-top:32px;padding-top:16px}@page{margin:18mm}@media print{body{margin:0;padding:0}}</style><body><header><p class="meta">AI PROFILING LAB · NEXT SESSION CARD</p><h1>'+escape(card.title||'Untitled card')+'</h1><p class="meta">'+(card.source==='sam'?'Fictional practice: the unsent proposal. Separate from Sam’s video challenge.':'Learner-authored preparation. Use anonymised practice notes.')+'</p><p class="meta">'+progress.done+' of '+progress.total+' preparation fields filled. Review before use.</p></header>'+sections(card).map(([label,v])=>'<section><h2>'+escape(label)+'</h2><p>'+escape(v||'Not yet added.')+'</p></section>').join('')+'<footer>AI organises. You judge. No mind reading. Possible explanations are not findings about honesty, emotion or intention. No media is included.</footer></body></html>';
}
function date(value){if(typeof value!=='string'||value.length>30)fail('A saved date is invalid.');const d=new Date(value);if(!Number.isFinite(d.getTime())||d.toISOString()!==value)fail('A saved date is invalid.');return value;}
function entry(value){if(!record(value)||typeof value.id!=='string'||!UUID.test(value.id))fail('A saved card identifier is invalid.');const card=normaliseCard(value.card);saveable(card);return {id:value.id,createdAt:date(value.createdAt),updatedAt:date(value.updatedAt),card};}
export function createCardLibrary({storage,mode,now=()=>new Date().toISOString(),id=()=>globalThis.crypto.randomUUID()}={}){
  if(!storage||typeof storage.getItem!=='function'||typeof storage.setItem!=='function')fail('Card storage is unavailable. Export a file instead.');
  if(!['guest','account'].includes(mode))fail('The card storage mode is invalid.');
  function read(){
    const raw=storage.getItem(KEY);if(raw===null||raw===undefined)return [];
    try{if(typeof raw!=='string'||bytes(raw)>CARD_LIMITS.libraryBytes)fail('Invalid library size.');
      const data=JSON.parse(raw);if(!record(data)||data.schema!==LIBRARY||data.version!==1||!Array.isArray(data.entries)||data.entries.length>CARD_LIMITS.entries)fail('Invalid library.');
      const entries=data.entries.map(entry);if(new Set(entries.map(e=>e.id)).size!==entries.length)fail('Repeated card identifier.');return entries;
    }catch{fail('Your saved cards could not be read. Nothing was changed. Export this card separately and contact support.');}
  }
  function write(entries){const raw=JSON.stringify({schema:LIBRARY,version:1,entries});if(bytes(raw)>CARD_LIMITS.libraryBytes)fail('Card storage is full. Export a backup.');storage.setItem(KEY,raw);}
  return Object.freeze({mode,list:()=>clone(read()),get:cardId=>clone(read().find(e=>e.id===cardId)||null),
    save(value,existingId=''){
      const card=normaliseCard(value);saveable(card);const entries=read(),previous=existingId?entries.find(e=>e.id===existingId):null;
      if(existingId&&!previous)fail('That saved card no longer exists. Save a new copy.');
      if(!previous&&entries.length>=CARD_LIMITS.entries)fail('You can keep up to 40 cards here. Export a backup before removing an old card.');
      const at=now(),saved=entry({id:previous?.id||id(),createdAt:previous?.createdAt||at,updatedAt:at,card});
      if(!previous&&entries.some(e=>e.id===saved.id))fail('A new card identifier could not be created. Try again.');
      const next=previous?entries.map(e=>e.id===existingId?saved:e):[saved,...entries];write(next);return clone(saved);
    },
    remove(cardId){const entries=read();if(!entries.some(e=>e.id===cardId))fail('That card could not be found.');write(entries.filter(e=>e.id!==cardId));}
  });
}
export async function openCardLibrary(){
  if(!globalThis.window?.BILAuth)await import('/js/bil-auth.js?v=45');
  const auth=globalThis.window?.BILAuth;
  if(!auth||typeof auth.workspace!=='function')fail('Card storage is unavailable. Export a file instead.');
  const storage=await auth.workspace(),state=auth.state;
  if(state?.closed)fail('Your account changed. Reopen this page.');
  if(state?.profile?.id&&state.session?.user?.id!==state.profile.id)fail('Your account could not be verified. Export a file instead.');
  return createCardLibrary({storage,mode:state?.profile?.id?'account':'guest'});
}
