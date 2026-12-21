import {INTERVIEW_LIMITS,INTERVIEW_TEMPLATES,emptyInterview,normaliseInterview,interviewFromTemplate,parseInterviewTemplate,templateForExport,hasInterviewWork,exportInterviewCsv} from './interview-core.js';
import {openPracticeLibrary,serializeSession} from './practice-library.js';
import {reviewTime,exportConversationMarkdown} from './conversation-core.js';
import {exportReviewHtml} from './conversation-tools.js';

// Human-authored practice questions and explicit saves. This panel cannot start
// capture or send practice content to a service. Seeking requires a deliberate
// action and is available only for the current recorded/demo source.
export function mountInterviewWorkspace({parent,getTime=()=>0,seek=()=>{},context=()=>({}),onChange=()=>{},getReport=()=>({}),libraryFactory=openPracticeLibrary}) {
  const add=(where,tag,cls,text='')=>{const el=document.createElement(tag);el.className='iw-'+cls;if(text)el.textContent=text;if(tag==='button')el.type='button';where.append(el);return el;};
  const button=(where,label,action,cls='button')=>{const el=add(where,'button',cls,label);el.addEventListener('click',action);return el;};
  const field=(where,label,tag='textarea',max=INTERVIEW_LIMITS.note)=>{
    const wrap=add(where,'label','field');add(wrap,'span','label',label);
    const el=add(wrap,tag,'input');el.setAttribute('aria-label',label);el.autocomplete='off';el.maxLength=max;
    if(tag==='textarea')el.rows=3;return el;
  };
  const root=add(parent,'details','workspace');
  add(root,'summary','summary','Interview practice & session library');
  add(root,'p','intro','Build a question set, work through it at your own pace and save a practice session. Your notes describe the conversation; no person is scored.');
  const setup=add(root,'div','setup');
  const choose=field(setup,'Interview question set','select');
  add(choose,'option','option','Choose a question set').value='';
  for(const template of INTERVIEW_TEMPLATES)add(choose,'option','option',template.title).value=template.id;
  add(choose,'option','option','Blank interview').value='blank';choose.value='';
  const templateActions=add(setup,'div','actions');
  button(templateActions,'Use question set',()=>{
    const selected=INTERVIEW_TEMPLATES.find(item=>item.id===choose.value);
    if(!selected&&choose.value!=='blank'){message('Choose a question set first.');return;}
    replaceInterview(selected?interviewFromTemplate(selected):emptyInterview(),'Replace your current questions and interview notes?');
  });
  const exportTemplate=button(templateActions,'Download question template',()=>{
    if(!state.questions.length||state.questions.some(q=>!q.prompt.trim())){message('Add a prompt to each question before downloading its template.');return;}
    try{download('BIL-Interview-Template.json',JSON.stringify(templateForExport(state),null,2),'application/json');message('Question template downloaded. Responses, observations and timestamps are not included.');}
    catch(error){message(error.message);}
  });
  const exportCsv=button(templateActions,'Download interview CSV',()=>{
    try{download('BIL-Interview.csv',exportInterviewCsv(snapshot()),'text/csv;charset=utf-8');message('Interview CSV downloaded with question labels, notes and manual windows. It does not include the transcript.');}
    catch(error){message(error.message);}
  });
  const templateFile=add(setup,'input','file');templateFile.type='file';templateFile.accept='.json,application/json';templateFile.hidden=true;templateFile.setAttribute('aria-label','Import interview question template');
  button(templateActions,'Import question template',()=>templateFile.click());
  templateFile.addEventListener('change',()=>readImport(templateFile,'template'));
  const metadata=add(root,'div','metadata');
  const title=field(metadata,'Interview title','input',INTERVIEW_LIMITS.title);title.type='text';title.placeholder='For example: Coaching practice';
  const purpose=field(metadata,'Purpose of this practice','textarea',INTERVIEW_LIMITS.purpose);purpose.rows=2;purpose.placeholder='What would you like the conversation to clarify?';
  title.addEventListener('input',()=>{state.title=title.value;changed();});
  purpose.addEventListener('input',()=>{state.purpose=purpose.value;changed();});
  const split=add(root,'div','split');
  const builder=add(split,'section','builder');add(builder,'h3','heading','Your questions');
  const questionCount=add(builder,'p','hint');
  const questionList=add(builder,'ol','question-list');questionList.setAttribute('aria-label','Interview questions');
  const addQuestion=button(builder,'Add question',()=>{
    if(state.questions.length>=INTERVIEW_LIMITS.questions){message('Use up to '+INTERVIEW_LIMITS.questions+' questions per practice.');return;}
    state.questions.push({id:nextId(),label:'',prompt:'What would you like to clarify?',answer:'',observation:'',alternative:'',nextQuestion:'',start:null,end:null,completed:false});
    state.activeIndex=state.questions.length-1;render();changed();prompt.focus();
  });
  const guide=add(split,'section','guide');guide.setAttribute('aria-label','Guided interview question');
  const progress=add(guide,'p','progress');progress.setAttribute('role','status');
  const empty=add(guide,'p','hint','Choose a question set or add your first question.');
  const active=add(guide,'div','active');
  const questionLabel=field(active,'Question label (optional)','input',INTERVIEW_LIMITS.label);questionLabel.type='text';questionLabel.placeholder='For example: Goal or timeline';
  questionLabel.addEventListener('input',()=>{const q=current();if(!q)return;q.label=questionLabel.value;renderQuestionList();changed();});
  const prompt=field(active,'Current interview question','textarea',INTERVIEW_LIMITS.prompt);prompt.rows=2;
  prompt.addEventListener('input',()=>{const q=current();if(!q)return;q.prompt=prompt.value;renderQuestionList();changed();});
  const edits=add(active,'div','actions');
  const up=button(edits,'Move question up',()=>move(-1),'small');
  const down=button(edits,'Move question down',()=>move(1),'small');
  button(edits,'Remove question',()=>{
    if(!current()||!window.confirm('Remove this question and its interview notes?'))return;
    state.questions.splice(state.activeIndex,1);state.activeIndex=Math.max(0,Math.min(state.activeIndex,state.questions.length-1));render();changed();
  },'small');
  const windowBar=add(active,'div','window');
  const startQuestion=button(windowBar,'Mark question',()=>mark('start'),'small');
  const endAnswer=button(windowBar,'End answer',()=>mark('end'),'small');
  const goQuestion=button(windowBar,'Go to question time',()=>{
    const q=current(),source=context();
    if(!q||!['clip','demo'].includes(source.mode)||!Number.isFinite(source.duration)||source.duration<=0||!Number.isFinite(q.start)||q.start<0||q.start>source.duration)return;
    seek(q.start);update();message('Moved the current source to the manually marked question time.');
  },'small');
  button(windowBar,'Clear question times',()=>{const q=current();if(!q)return;q.start=q.end=null;renderTiming();changed();},'small');
  const timing=add(active,'p','timing');timing.setAttribute('role','status');
  const sourceClock=add(active,'p','hint');
  add(active,'p','hint','Mark question and End answer use the current source time. They do not start capture. Live material cannot be replayed.');
  const noteFields={};
  for(const [key,label,placeholder] of [
    ['answer','Response notes','Write or paste the words you checked. Nothing is filled automatically.'],
    ['observation','Observed evidence for this question','Describe something you can check in the source.'],
    ['alternative','Another explanation for this question','What else could explain what you noticed?'],
    ['nextQuestion','Follow-up question','Give the person room to clarify or correct your understanding.']
  ]){
    const input=field(active,label);input.placeholder=placeholder;noteFields[key]=input;
    input.addEventListener('input',()=>{const q=current();if(q){q[key]=input.value;changed();}});
  }
  const doneLabel=add(active,'label','check');
  const done=add(doneLabel,'input','checkbox');done.type='checkbox';done.setAttribute('aria-label','Mark this question reviewed');
  add(doneLabel,'span','label','Mark this question reviewed');
  done.addEventListener('change',()=>{const q=current();if(q){q.completed=done.checked;renderQuestionList();renderProgress();changed();}});
  const nav=add(active,'div','actions');
  const previous=button(nav,'Previous question',()=>navigate(-1));
  const next=button(nav,'Next question',()=>navigate(1));
  const overview=add(root,'section','overview');overview.setAttribute('aria-label','Current question windows');
  add(overview,'h3','heading','Question windows');
  add(overview,'p','hint','Manually marked windows for the current practice. Select a row to edit that question. The band shows its position in the current source; it does not assess the answer.');
  const windowScroll=add(overview,'div','window-scroll');
  const windowTable=add(windowScroll,'table','window-table');
  const windowHead=add(windowTable,'thead','window-head'),headerRow=add(windowHead,'tr','window-header');
  for(const heading of ['Question','Start','End','Duration','Review']){const cell=add(headerRow,'th','window-column',heading);cell.setAttribute('scope','col');}
  const windowRows=add(windowTable,'tbody','window-rows');
  const noWindows=add(overview,'p','hint','Your questions and manual windows will appear here.');
  const status=add(root,'p','status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const librarySection=add(root,'section','library');librarySection.setAttribute('aria-label','Saved practice sessions');
  add(librarySection,'h3','heading','Saved session library');
  add(librarySection,'p','hint','Save explicitly to keep your questions, interview notes and saved statement comparisons. The transcript follows your export choice above. Unfinished statement drafts and media are excluded.');
  const libraryActions=add(librarySection,'div','actions');
  const openLibrary=button(libraryActions,'Open saved sessions',async()=>{await ensureLibrary();});
  const saveSession=button(libraryActions,'Save session to library',saveCurrent,'button iw-primary');saveSession.disabled=true;
  const sessionFile=add(librarySection,'input','file');sessionFile.type='file';sessionFile.accept='.json,application/json';sessionFile.hidden=true;sessionFile.setAttribute('aria-label','Import saved practice session');
  const importSession=button(libraryActions,'Import saved session',()=>sessionFile.click());importSession.disabled=true;
  sessionFile.addEventListener('change',()=>readImport(sessionFile,'session'));
  const libraryMode=add(librarySection,'p','hint','Open the library to check your storage. Signed-in sessions are saved in this browser for your BIL account. Guest sessions last for this tab only. Export a backup. Nothing is saved automatically or synced to another device.');
  const login=add(librarySection,'a','login','Export your work before signing in for a persistent browser library ↗');
  const hostPath=typeof location!=='undefined'&&['/observation.html','/video.html'].includes(location.pathname)?location.pathname:'/observation.html';
  login.href='/login.html?next='+encodeURIComponent(hostPath+'#conversation-review');login.target='_top';login.hidden=true;
  const libraryBody=add(librarySection,'div','library-body');libraryBody.hidden=true;
  const search=field(libraryBody,'Search saved sessions','input',160);search.type='search';search.placeholder='Find a title, question or note';
  search.addEventListener('input',renderLibrary);
  const trashLabel=add(libraryBody,'label','check');
  const trash=add(trashLabel,'input','checkbox');trash.type='checkbox';trash.setAttribute('aria-label','Show trashed sessions');
  add(trashLabel,'span','label','Show trashed sessions');trash.addEventListener('change',renderLibrary);
  const libraryResults=add(libraryBody,'p','hint');libraryResults.setAttribute('role','status');
  const libraryList=add(libraryBody,'div','library-list');
  const viewer=add(libraryBody,'section','viewer');viewer.hidden=true;viewer.setAttribute('aria-label','Saved session preview');
  const viewerTitle=add(viewer,'h4','heading');
  add(viewer,'p','hint','Saved snapshot · media was not saved and replay is unavailable. Opening this report does not change the current practice source.');
  const viewerText=add(viewer,'pre','preview');viewerText.tabIndex=0;viewerText.setAttribute('aria-label','Saved session report');
  const viewerActions=add(viewer,'div','actions');
  button(viewerActions,'Download saved session JSON',()=>withSelected(entry=>download('BIL-Practice-Session.json',serializeSession(entry),'application/json')),'small');
  button(viewerActions,'Download saved report HTML',()=>withSelected(entry=>download('BIL-Practice-Session.html',exportReviewHtml(entry.report),'text/html;charset=utf-8')),'small');
  const savedCsv=button(viewerActions,'Download saved interview CSV',()=>withSelected(entry=>download('BIL-Saved-Interview.csv',exportInterviewCsv(entry.report.interview),'text/csv;charset=utf-8')),'small');
  const reuse=button(viewerActions,'Use these questions again',()=>withSelected(entry=>{
    const template=templateForExport(entry.report.interview);
    replaceInterview(parseInterviewTemplate(JSON.stringify(template)),'Replace your current interview with these questions? Saved responses will not be copied.');
  }),'small');
  button(viewerActions,'Close saved preview',()=>{selectedId='';viewer.hidden=true;},'small');

  let state=emptyInterview(),serial=0,epoch=0,library=null,libraryPending=null,selectedId='',windowBands=[];
  function message(text){status.textContent=String(text||'');}
  function current(){return state.questions[state.activeIndex];}
  function nextId(){let id;do{id='q-'+(++serial);}while(state.questions.some(q=>q.id===id));return id;}
  function changed(){renderWindowRows();update();onChange();}
  function hasContent(report){return !!(hasInterviewWork(report?.interview)||report?.reviews?.length||report?.words?.length);}
  function snapshot(){return normaliseInterview(state);}
  function replaceInterview(fresh,promptText){
    if(hasInterviewWork(state)&&!window.confirm(promptText))return false;
    state=normaliseInterview(fresh);epoch++;render();changed();message('Questions ready. Work through them and add your own notes.');return true;
  }
  function navigate(step){
    state.activeIndex=Math.max(0,Math.min(state.questions.length-1,state.activeIndex+step));renderGuide();renderQuestionList();changed();
  }
  function move(step){
    const i=state.activeIndex,j=i+step;if(j<0||j>=state.questions.length)return;
    [state.questions[i],state.questions[j]]=[state.questions[j],state.questions[i]];state.activeIndex=j;render();changed();
  }
  function mark(kind){
    const q=current(),source=context(),time=Number(getTime());
    const live=source.mode==='camera'&&source.liveActive===true;
    if(!q||!source.mode||!Number.isFinite(source.duration)||source.duration<=0||!Number.isFinite(time)||time<0||time>(live?INTERVIEW_LIMITS.time:source.duration)||source.mode==='camera'&&!live){message('Start a practice source before marking a question time.');return;}
    const t=Math.floor(time*10)/10;
    if(kind==='start'){
      if(q.start!==null&&!window.confirm('Replace this question window? The existing end time will be cleared.'))return;
      q.start=t;q.end=null;message('Question marked at '+reviewTime(t)+'.');
    }else{
      if(q.start===null){message('Mark the question start first.');return;}
      if(t<q.start){message('The answer end must be at or after the question start.');return;}
      q.end=t;message('Question window recorded. Check the timing against the source.');
    }
    renderTiming();changed();
  }
  function renderQuestionList(){
    questionList.replaceChildren();
    state.questions.forEach((q,index)=>{
      const li=add(questionList,'li','question-item');
      const select=button(li,(index+1)+'. '+(q.label?.trim()||q.prompt.trim()||'Untitled question'),()=>{state.activeIndex=index;renderGuide();renderQuestionList();changed();},'question-choice');
      select.setAttribute('aria-current',index===state.activeIndex?'step':'false');
      if(q.completed)add(li,'span','reviewed','Reviewed');
    });
    questionCount.textContent=state.questions.length+' of '+INTERVIEW_LIMITS.questions+' questions';
    addQuestion.disabled=state.questions.length>=INTERVIEW_LIMITS.questions;
  }
  function renderProgress(){progress.textContent=state.questions.length?'Question '+(state.activeIndex+1)+' of '+state.questions.length+' · '+state.questions.filter(q=>q.completed).length+' reviewed':'No questions yet';}
  function renderWindowRows(){
    windowRows.replaceChildren();windowBands=[];noWindows.hidden=!!state.questions.length;windowScroll.hidden=!state.questions.length;
    state.questions.forEach((q,index)=>{
      const row=add(windowRows,'tr','window-row'),cell=add(row,'td','window-name');
      const text=(index+1)+'. '+(q.label?.trim()||q.prompt.trim()||'Untitled question');
      const select=button(cell,text,()=>{state.activeIndex=index;renderGuide();renderQuestionList();changed();},'window-select');
      select.setAttribute('aria-label','Select question '+(index+1)+': '+(q.label?.trim()||q.prompt.trim()||'Untitled question'));
      select.setAttribute('aria-current',index===state.activeIndex?'step':'false');
      const track=add(cell,'div','window-track');track.setAttribute('aria-hidden','true');
      const band=add(track,'span','window-band');windowBands.push({q,track,band});
      add(row,'td','window-value',q.start===null?'Not marked':reviewTime(q.start));
      add(row,'td','window-value',q.end===null?'Not marked':reviewTime(q.end));
      add(row,'td','window-value',q.start!==null&&q.end!==null?(q.end-q.start).toFixed(1)+' s':'—');
      add(row,'td','window-value',q.completed?'Reviewed':'Not reviewed');
    });
  }
  function updateWindowBands(source){
    for(const {q,track,band} of windowBands){
      const valid=Number.isFinite(source.duration)&&source.duration>0&&q.start!==null;
      track.hidden=!valid;if(!valid)continue;
      const start=Math.min(100,Math.max(0,q.start/source.duration*100));
      const end=q.end===null?start:Math.min(100,Math.max(start,q.end/source.duration*100));
      band.setAttribute('style','left:'+start+'%;width:'+(end-start)+'%;');
      band.setAttribute('data-open',String(q.end===null));
    }
  }
  function renderTiming(){
    const q=current();timing.textContent=q?.start!==null&&q?.start!==undefined?'Question '+reviewTime(q.start)+(q.end!==null?' → '+reviewTime(q.end)+' · '+(q.end-q.start).toFixed(1)+' s':' · waiting for answer end'):'No question window marked.';
  }
  function renderGuide(){
    const q=current();active.hidden=!q;empty.hidden=!!q;renderProgress();
    if(!q){
      questionLabel.value=prompt.value='';for(const input of Object.values(noteFields))input.value='';done.checked=false;
      previous.disabled=next.disabled=up.disabled=down.disabled=true;renderTiming();return;
    }
    questionLabel.value=q.label||'';prompt.value=q.prompt;
    for(const [key,input] of Object.entries(noteFields))input.value=q[key];
    done.checked=q.completed;previous.disabled=up.disabled=state.activeIndex===0;
    next.disabled=down.disabled=state.activeIndex===state.questions.length-1;renderTiming();
  }
  function render(){title.value=state.title;purpose.value=state.purpose;renderQuestionList();renderGuide();renderWindowRows();update();}
  function update(){
    const source=context();
    const clock=!!source.mode&&Number.isFinite(source.duration)&&source.duration>0&&(source.mode!=='camera'||source.liveActive===true);
    startQuestion.disabled=!current()||!clock;
    endAnswer.disabled=!current()||current().start===null||!clock;
    goQuestion.hidden=!['clip','demo'].includes(source.mode);
    goQuestion.disabled=goQuestion.hidden||!current()||!Number.isFinite(current().start)||!Number.isFinite(source.duration)||current().start>source.duration;
    const now=Number(getTime());
    sourceClock.textContent=clock&&Number.isFinite(now)?'Current '+(source.mode==='camera'?'live':'source')+' time: '+reviewTime(now)+' · '+reviewTime(source.duration)+' available.':source.mode==='camera'?'Live practice is stopped. Start it before marking a question.':'Load a practice source to mark question times.';
    exportTemplate.disabled=!state.questions.length||state.questions.some(q=>!q.prompt.trim());
    exportCsv.disabled=!state.questions.length;updateWindowBands(source);
    saveSession.disabled=!library||!hasContent(getReport());importSession.disabled=!library;
  }
  async function ensureLibrary(){
    if(library){renderLibrary();update();return library;}
    if(libraryPending)return libraryPending;
    const generation=epoch;openLibrary.disabled=true;libraryMode.textContent='Checking your BIL workspace…';
    libraryPending=(async()=>{
      try{
        const candidate=await libraryFactory();
        if(generation!==epoch){libraryMode.textContent='Practice source changed. Open saved sessions again when ready.';return null;}
        candidate.list();library=candidate;libraryBody.hidden=false;
        libraryMode.textContent=library.mode==='account'?'Saved in this browser for your verified BIL account. Export a backup; sessions are not synced across devices.':'Guest library: saved for this tab only. Download sessions to keep after closing. Signing in clears guest work, so export first.';
        login.hidden=library.mode==='account';openLibrary.textContent='Refresh saved sessions';renderLibrary();update();return library;
      }catch(error){message(error.message||'The library could not be opened. Your current practice is unchanged.');libraryMode.textContent='Library unavailable. Export your current review to keep a copy.';return null;}
      finally{libraryPending=null;openLibrary.disabled=false;}
    })();return libraryPending;
  }
  async function saveCurrent(){
    if(!library)return;
    try{
      const report=getReport();if(!hasContent(report)){message('Add interview questions or save a statement comparison first.');return;}
      const entry=library.save(report);renderLibrary();openEntry(entry.id);
      message(library.mode==='account'?'Session saved in this browser for your BIL account.':'Session saved for this tab. Download a copy before closing.');
    }catch(error){message(error.message||'Could not save. Your current practice is unchanged.');}
  }
  function renderLibrary(){
    if(!library)return;
    try{
      const rows=library.list({trash:trash.checked}),needle=search.value.trim().toLowerCase().slice(0,160);
      const matches=rows.filter(entry=>!needle||JSON.stringify(entry).toLowerCase().includes(needle));
      libraryList.replaceChildren();libraryResults.textContent=matches.length+' of '+rows.length+' '+(trash.checked?'trashed ':'')+'sessions';
      for(const entry of matches){
        const card=add(libraryList,'article','session');add(card,'h4','session-title',entry.title||'Untitled practice');
        const date=new Date(entry.createdAt);add(card,'p','hint',Number.isNaN(date.getTime())?'Saved practice':date.toLocaleString());
        const actions=add(card,'div','actions');button(actions,'Open '+(entry.title||'untitled practice'),()=>openEntry(entry.id),'small');
        button(actions,trash.checked?'Restore session':'Move to trash',()=>{
          try{library.setTrashed(entry.id,!trash.checked);if(selectedId===entry.id){selectedId='';viewer.hidden=true;}renderLibrary();message(trash.checked?'Session restored.':'Session moved to trash. Tick Show trashed sessions to restore it.');}
          catch(error){message(error.message);}
        },'small');
      }
      if(!matches.length)add(libraryList,'p','hint',needle?'No saved sessions match.':'Your saved sessions will appear here.');
    }catch(error){message(error.message||'Saved sessions could not be read.');libraryList.replaceChildren();viewer.hidden=true;}
  }
  function openEntry(id){
    try{
      const entry=library.get(id);if(!entry)throw Error('This saved session is no longer available.');
      selectedId=id;viewer.hidden=false;viewerTitle.textContent=entry.title||'Saved practice';
      viewerText.textContent=exportConversationMarkdown(entry.report);reuse.disabled=savedCsv.disabled=!entry.report.interview?.questions?.length;
    }catch(error){message(error.message);}
  }
  function withSelected(action){try{const entry=library?.get(selectedId);if(!entry)throw Error('Open a saved session first.');action(entry);}catch(error){message(error.message);}}
  async function readImport(input,kind){
    const file=input.files?.[0];input.value='';if(!file)return;
    const generation=epoch;
    try{
      if(file.size>INTERVIEW_LIMITS.importBytes)throw Error('Choose a JSON file smaller than 500 KB.');
      const content=await file.text();if(generation!==epoch)return;
      if(kind==='template')replaceInterview(parseInterviewTemplate(content),'Replace your current questions and interview notes with this template?');
      else{
        if(!library)throw Error('Open saved sessions before importing.');
        const entry=library.importSession(content);renderLibrary();openEntry(entry.id);message('Saved session imported as a detached report. Your current practice is unchanged.');
      }
    }catch(error){if(generation===epoch)message(error.message||'This file could not be imported. Your current practice is unchanged.');}
  }
  function download(name,content,type){
    const url=URL.createObjectURL(new Blob([content],{type})),link=document.createElement('a');
    link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function clear(){
    epoch++;state=emptyInterview();serial=0;choose.value='';templateFile.value=sessionFile.value='';message('');render();onChange();
  }
  render();
  return {snapshot,clear,hasEdits:()=>hasInterviewWork(state),update,open:()=>{root.open=true;root.scrollIntoView?.({block:'start'});}};
}
