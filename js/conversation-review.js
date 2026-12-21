import {LIMITS,reviewTime,normaliseWords,segmentsForReview,makeReview,exportConversationMarkdown} from './conversation-core.js';

// Local, session-only evidence review shared by the two video workspaces.
// Transcript excerpts are copied when selected; later ASR batches cannot rewrite them.
export function mountConversationReview({parent,seek=()=>{},getTime=()=>0,onChange=()=>{}}) {
  const add=(where,tag,cls,text='')=>{
    const el=document.createElement(tag);el.className='cr-'+cls;
    if(text)el.textContent=text;if(tag==='button')el.type='button';where.append(el);return el;
  };
  const button=(where,text,action,cls='button')=>{const el=add(where,'button',cls,text);el.addEventListener('click',action);return el;};
  const field=(where,label,kind='textarea',max=LIMITS.note)=>{
    const wrap=add(where,'label','field');add(wrap,'span','label',label);
    const el=add(wrap,kind,'input');el.setAttribute('aria-label',label);
    if(kind==='textarea'){el.rows=3;el.maxLength=max;}
    el.autocomplete='off';return el;
  };
  const root=add(parent,'section','review');root.setAttribute('aria-label','Conversation Review');
  const head=add(root,'div','heading');
  const title=add(head,'div','title-group');add(title,'p','eyebrow','CHECK THE WORDS · KEEP THE CONTEXT');
  add(title,'h2','title','Conversation Review');
  const badge=add(head,'span','badge');
  add(root,'p','intro','Select two statements, check the wording and decide what to ask next. A difference in wording is not proof of deception.');
  const sourceNote=add(root,'p','source');sourceNote.setAttribute('role','status');
  const picker=add(root,'details','picker');picker.open=true;
  add(picker,'summary','summary','1. Choose two statements');
  const pickerHint=add(picker,'p','hint');
  const snippetList=add(picker,'div','snippets');snippetList.setAttribute('aria-label','Transcript excerpts');
  const manual=button(picker,'Enter statements manually',()=>{pair.scrollIntoView?.({block:'nearest'});fields.a.text.focus();},'text-button');
  const pair=add(root,'div','pair');
  const fields={};
  for(const key of ['a','b']){
    const pane=add(pair,'fieldset','statement');add(pane,'legend','legend','Statement '+key.toUpperCase());
    const text=field(pane,'Words in statement '+key.toUpperCase(),'textarea',LIMITS.quote);
    text.placeholder='Choose an excerpt above or enter the words yourself.';
    const row=add(pane,'div','times');
    const start=field(row,key.toUpperCase()+' start (seconds)','input');
    const end=field(row,key.toUpperCase()+' end (seconds)','input');
    for(const el of [start,end]){el.type='number';el.min='0';el.max=String(LIMITS.duration);el.step='0.1';el.inputMode='decimal';el.placeholder='0.0';}
    const actions=add(pane,'div','actions');
    const now=button(actions,'Use current time',()=>{
      if(!ready())return;
      const t=Math.max(0,Math.min(duration,Number(getTime())||0));start.value=end.value=(Math.floor(t*10)/10).toFixed(1);changed(key);
    },'small');
    const replay=button(actions,'Go to '+key.toUpperCase(),()=>{
      const t=Number(start.value);if(mode!=='camera'&&start.value!==''&&Number.isFinite(t)&&t>=0&&t<=duration)seek(t);
    },'small');
    button(actions,'Clear '+key.toUpperCase(),()=>{resetStatement(key);changed(key);},'small');
    const provenance=add(pane,'p','provenance');
    fields[key]={text,start,end,now,replay,provenance,original:null};
    for(const el of [text,start,end])el.addEventListener('input',()=>changed(key));
  }
  const notes=add(root,'details','notes');
  add(notes,'summary','summary','2. Add your review (optional)');
  const noteGrid=add(notes,'div','note-grid');
  const observation=field(noteGrid,'What did you see or hear?');
  observation.placeholder='Describe only what you can check in the source.';
  const alternative=field(noteGrid,'Another possible explanation');
  alternative.placeholder='Could context, wording or a transcription error explain this?';
  const question=field(noteGrid,'Your next neutral question');
  question.placeholder='Give the speaker space to clarify or correct your understanding.';
  const questionBtn=button(notes,'Suggest a neutral question',()=>{
    if(question.value.trim()&&!window.confirm('Replace your current question with a local suggestion?'))return;
    question.value='How would you clarify what you meant in each statement?';notes.open=true;changed();
  },'small');
  questionBtn.title='Local wording suggestion. Nothing is sent to AI.';
  add(notes,'p','hint','This suggestion is generated locally. Check that it fits the conversation.');
  for(const el of [observation,alternative,question])el.addEventListener('input',()=>changed());
  const controls=add(root,'div','save-row');
  const save=button(controls,'Save conversation review',saveDraft,'button cr-primary');
  const cancel=button(controls,'Clear draft',()=>{resetDraft();status.textContent='Draft cleared. Saved reviews remain below.';onChange();},'button');
  const status=add(root,'p','status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const savedHead=add(root,'div','saved-heading');add(savedHead,'h3','subtitle','Saved reviews');
  const count=add(savedHead,'span','badge','0');
  const exports=add(savedHead,'div','actions');
  const md=button(exports,'Export review .md',()=>download('md'),'small');
  const json=button(exports,'JSON',()=>download('json'),'small');
  const savedList=add(root,'div','saved');
  const savedEmpty=add(root,'p','hint','Your saved comparisons will appear here.');
  add(root,'p','foot','Everything stays in this tab until you export. No recording, identity matching, emotion labels or truth/lie scores are created here.');

  let mode='',shared=false,duration=0,liveActive=false,words=[],wordSignature='',reviews=[],editing='',serial=0;
  const ready=()=>!!mode&&duration>0;
  const hasDraft=()=>!!(editing||['a','b'].some(k=>fields[k].text.value.trim()||fields[k].start.value||fields[k].end.value)||
    observation.value.trim()||alternative.value.trim()||question.value.trim());
  const context=()=>({mode,shared,duration});
  const readStatement=k=>({text:fields[k].text.value,start:fields[k].start.value,end:fields[k].end.value,original:fields[k].original});
  const readDraft=()=>({id:editing||'review-'+(serial+1),a:readStatement('a'),b:readStatement('b'),
    observation:observation.value,alternative:alternative.value,question:question.value});
  function changed(key){
    if(key)showProvenance(key);
    cancel.disabled=!hasDraft();save.disabled=!ready();status.textContent='';onChange();
  }
  function showProvenance(key){
    const f=fields[key],o=f.original;
    if(!f.text.value.trim()){f.provenance.textContent='Choose an excerpt or enter words and times.';return;}
    if(!o){f.provenance.textContent='Manually entered wording and timing. Check against the source.';return;}
    const edited=f.text.value.trim()!==o.text||Number(f.start.value)!==o.start||Number(f.end.value)!==o.end;
    f.provenance.textContent=(edited?'Edited copy':'Copied transcript excerpt')+' · '+reviewTime(o.start)+'–'+reviewTime(o.end)+
      (o.estimated?' · estimated timing':' · check timing')+'. The transcript snapshot when selected is kept with your review.';
  }
  function resetStatement(key){
    const f=fields[key];f.text.value=f.start.value=f.end.value='';f.original=null;showProvenance(key);
  }
  function resetDraft(){
    for(const key of ['a','b'])resetStatement(key);
    for(const el of [observation,alternative,question])el.value='';
    editing='';save.textContent='Save conversation review';cancel.disabled=true;
  }
  function select(segment,key){
    const f=fields[key];
    if(f.text.value.trim()&&!window.confirm('Replace statement '+key.toUpperCase()+' with this excerpt?'))return;
    f.original=Object.freeze({...segment});f.text.value=segment.text;f.start.value=String(segment.start);f.end.value=String(segment.end);
    changed(key);status.textContent='Statement '+key.toUpperCase()+' copied. Check the words and timing before saving.';
  }
  function renderSnippets(){
    snippetList.replaceChildren();
    const segments=segmentsForReview(words,duration);
    pickerHint.textContent=segments.length?'Choose A and B from the transcript. Copies stay fixed if captions or words change.':'No transcript yet. Use the transcript controls above, or enter two statements and their times below.';
    for(const segment of segments){
      const row=add(snippetList,'article','snippet');
      const when=add(row,'span','stamp',reviewTime(segment.start)+'–'+reviewTime(segment.end));
      when.title=segment.estimated?'Estimated transcript timing':'Check timing against the source';
      add(row,'p','quote',segment.text);
      const actions=add(row,'div','actions');
      button(actions,'Use as A',()=>select(segment,'a'),'small');
      button(actions,'Use as B',()=>select(segment,'b'),'small');
      if(mode!=='camera')button(actions,'Go to excerpt',()=>seek(segment.start),'small');
    }
    snippetList.hidden=!segments.length;
  }
  function renderReviews(){
    savedList.replaceChildren();count.textContent=String(reviews.length);savedEmpty.hidden=!!reviews.length;
    reviews.forEach((review,index)=>{
      const card=add(savedList,'article','card'),bar=add(card,'div','card-head');
      add(bar,'h4','card-title','Review '+(index+1));
      const actions=add(bar,'div','actions');
      button(actions,'Edit review '+(index+1),()=>{
        if(hasDraft()&&!window.confirm('Replace the unfinished draft with this saved review?'))return;
        editing=review.id;
        for(const key of ['a','b']){
          const f=fields[key],item=review[key];f.text.value=item.text;f.start.value=String(item.start);f.end.value=String(item.end);
          f.original=item.original?Object.freeze({...item.original}):null;showProvenance(key);
        }
        observation.value=review.observation;alternative.value=review.alternative;question.value=review.question;
        notes.open=!!(review.observation||review.alternative||review.question);
        save.textContent='Update saved review';changed();pair.scrollIntoView?.({block:'nearest'});fields.a.text.focus();
      },'small');
      button(actions,'Remove review '+(index+1),()=>{
        reviews=reviews.filter(item=>item.id!==review.id);
        if(editing===review.id)resetDraft();
        renderReviews();refresh();status.textContent='Review removed from this session.';onChange();
      },'small');
      const comparison=add(card,'div','comparison');
      for(const [key,item] of [['A',review.a],['B',review.b]]){
        const block=add(comparison,'div','saved-statement');
        add(block,'p','stamp',key+' · '+reviewTime(item.start)+'–'+reviewTime(item.end));
        add(block,'blockquote','saved-quote',item.text);
        add(block,'p','provenance',item.timing+(item.corrected?' · original retained':''));
      }
      for(const [key,label] of [['observation','Observed evidence'],['alternative','Another explanation'],['question','Next question']]){
        if(review[key]){add(card,'strong','note-label',label);add(card,'p','saved-note',review[key]);}
      }
    });
  }
  function saveDraft(){
    if(!editing&&reviews.length>=LIMITS.reviews){status.textContent='This session has '+LIMITS.reviews+' reviews. Export them before starting a new session.';return;}
    const result=makeReview(readDraft(),context());
    if(result.errors.length){status.textContent=result.errors.join(' ');return;}
    if(editing)reviews=reviews.map(item=>item.id===editing?result.review:item);
    else{reviews.push(result.review);serial++;}
    resetDraft();renderReviews();refresh();status.textContent='Saved in this session. Export a copy before leaving.';onChange();
  }
  function snapshot(){
    return JSON.parse(JSON.stringify({version:1,source:{mode,shared,duration},words:normaliseWords(words,duration),reviews,hasUnsavedDraft:hasDraft(),
      limits:['Quoted words and timings need human review.','A difference in wording does not establish deception.','No media is included in this export.']}));
  }
  function download(type){
    if(!words.length&&!reviews.length)return;
    const report=snapshot(),content=type==='json'?JSON.stringify(report,null,2):exportConversationMarkdown(report);
    const blob=new Blob([content],{type:type==='json'?'application/json':'text/markdown;charset=utf-8'});
    const url=URL.createObjectURL(blob),link=document.createElement('a');
    link.href=url;link.download='BIL-Conversation-Review.'+type;document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    status.textContent='Export prepared with '+reviews.length+' saved review'+(reviews.length===1?'':'s')+(hasDraft()?'. Your unfinished draft was not included.':'.');
  }
  function refresh(){
    root.hidden=!mode;
    badge.textContent=mode==='demo'?'Scripted demo':mode==='camera'?(shared?'Live shared call':'Live self-practice'):'Recorded clip';
    sourceNote.textContent=mode==='camera'?(liveActive?'Live session · ':'Live session stopped · ')+'No video or audio is recorded. Review your words and notes here; live replay is unavailable.':
      mode==='demo'?'Scripted example. The displayed words and movements are simulated.':
      duration>0?'Recorded clip. Check each quotation and its timing against playback.':'Choose a recorded clip above to start reviewing statements.';
    save.disabled=manual.disabled=!ready();cancel.disabled=!hasDraft();
    md.disabled=json.disabled=!words.length&&!reviews.length;
    for(const f of Object.values(fields)){
      f.now.disabled=!ready();f.replay.hidden=mode==='camera';f.replay.disabled=!ready();f.start.max=f.end.max=String(duration);
    }
  }
  function clear(){
    mode='';shared=false;duration=0;liveActive=false;words=[];wordSignature='';reviews=[];editing='';serial=0;
    resetDraft();renderSnippets();renderReviews();status.textContent='';notes.open=false;refresh();onChange();
  }
  function update(next={}){
    if(!['demo','clip','camera'].includes(next.mode))return;
    if(mode&&(next.mode!==mode||(next.mode==='camera'&&shared!==!!next.shared)))clear();
    mode=next.mode;shared=mode==='camera'&&!!next.shared;
    duration=Number.isFinite(next.duration)?Math.max(0,Math.min(mode==='camera'?LIMITS.liveDuration:LIMITS.duration,next.duration)):0;liveActive=!!next.liveActive;
    // Do not rebuild focused controls on every playback tick or overwrite a draft.
    words=normaliseWords(next.words,duration);
    const signature=JSON.stringify(words);
    if(signature!==wordSignature){wordSignature=signature;renderSnippets();}
    refresh();
  }
  clear();
  return {update,clear,hasEdits:()=>reviews.length>0||hasDraft(),snapshot};
}
