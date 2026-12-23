import {useEffect,useState,useRef,type Dispatch,type SetStateAction} from 'react'
import {FileText,Play,BookOpen,ChevronRight,Plus,Search,Video,Paperclip,Download,X,Check,CheckCheck,Clock3,Activity,MessageCircleQuestion,Eye,FolderOpen,NotebookPen,Copy,Save,History,ChevronLeft,LoaderCircle,ScanFace,Trash2,ScanSearch,BookOpenCheck,RotateCcw,MessageSquareText,ClipboardList,Columns2,RefreshCw} from 'lucide-react'
import Network,{icons,cssVar} from './Network'
import {practiceCases} from './practice'
import {questionCheck,fields,emptyInput,lenses,caseStatus,focusName,formatTime,changed,renderRecord,sections,type FileRecord,type CaseInput,type CaseRow,type FKey} from './profiles'
import {caseApi,type Overview} from './access'
export type OpenCase={id?:string,focus?:string,notes?:string,practice?:string,clip?:boolean}
type Props={library:boolean,data:Overview,rows:CaseRow[],error:string,refresh:()=>Promise<void>,opened:OpenCase|null,openCase:Dispatch<SetStateAction<OpenCase|null>>,go:(page:string)=>void,notify:(s:string)=>void}
function makeEntry(action:OpenCase):FileRecord{
 const example=practiceCases.find(x=>x.id===action.practice)
 const input={...emptyInput,observations:action.notes||'',focus:action.focus||'full'}
 if(example){
  const {id,reveal,...caseNotes}=example
  Object.assign(input,caseNotes,{practice:id})
 }
 return {id:action.id||crypto.randomUUID(),updated:0,input,history:[],conclusion:'',next:'',reviewed:false}
}
function caseDownload(file:FileRecord){
 const url=URL.createObjectURL(new Blob([renderRecord(file)],{type:'text/plain;charset=utf-8'}))
 const a=document.createElement('a');a.href=url;a.download='BIL-'+file.input.title.replace(/[^A-Za-z0-9_-]+/g,'-')+'.txt';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),2000)
}
const prettyTime=(time:number)=>new Date(time).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})
const stamp=(n:number)=>[Math.floor(n/60),Math.floor(n%60)].map(v=>String(v).padStart(2,'0')).join(':')
function Pill({value}:{value:string}){return <span className={'status '+(value==='Reviewed'?'approved':value==='Draft'?'draft':'review')}>{value==='Reviewed'?<CheckCheck size={14}/>:<Clock3 size={14}/>}{value}</span>}
const PracticeIcons=[MessageSquareText,ClipboardList,BookOpen]
const practiceLabel=['Supervision','Coaching','Group facilitation']
export default function ProfileLab(props:Props){
 const {library,rows,openCase,error,refresh,go,notify,opened}=props
 const [query,search]=useState(''),[filter,choose]=useState('All cases'),[expanded,expand]=useState(false),[note,setNote]=useState('')
 const input=useRef<HTMLInputElement>(null)
 const visible=library?rows.filter(r=>(filter==='All cases'||r.status===filter||(filter==='In review'&&r.status==='Notes updated'))&&(r.title+' '+focusName(r.focus)).toLowerCase().includes(query.toLowerCase().trim())):rows.slice(0,5)
 function launch(action:OpenCase){expand(false);openCase(action)}
 useEffect(()=>{const fn=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!opened)expand(false)};window.addEventListener('keydown',fn);return()=>window.removeEventListener('keydown',fn)},[opened])
 async function importText(f?:File){
  if(!f)return
  if(f.size>80000||!/[.](txt|md|srt|vtt|csv)$/i.test(f.name))return notify('Choose a short text file, CSV or subtitle file.')
  try{const text=await f.text();if(text.length+note.length>15999)return notify('Choose an excerpt under 16,000 characters.');launch({notes:(note+'\n'+text).trim()})}catch{notify('Could not read this file.')}
 }
 const statuses=['Draft','In review','Reviewed']
 return <>
 {!library&&<div className="dashboard lab">
  <section className={'panel hero'+(expanded?' full':'')}>
   <Network select={focus=>launch({focus,notes:note})} expanded={expanded} setExpanded={expand}/>
   <div className="composer-wrap">
    <div className="composer">
     <button className="icon" title="Import text or subtitles" aria-label="Import text or subtitles" onClick={()=>input.current?.click()}><Paperclip/></button>
     <input type="file" ref={input} hidden accept=".txt,.md,.srt,.vtt,.csv" onChange={e=>{importText(e.target.files?.[0]);e.target.value=''}}/>
     <textarea rows={1} placeholder="Paste fictional observations…" aria-label="Observations or transcript" maxLength={16000} value={note} onChange={e=>setNote(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();launch({notes:note})}}}/>
     <button className="icon clip-action" title="Review video locally" aria-label="Review video locally" onClick={()=>launch({clip:true,notes:note})}><Video/></button>
     <button className="send" aria-label="Open case workspace" title="Open case workspace" onClick={()=>launch({notes:note})}><ScanSearch size={20}/></button>
    </div>
   </div>
  </section>
  <div className="rail">
   <section className="panel quick-panel"><div className="section-heading"><h2>Practice cases</h2><span className="muted">Fictional</span></div>
   <div className="quicks">{practiceCases.map((item,i)=>{const Icon=PracticeIcons[i];return <button className="quick" key={item.id} onClick={()=>launch({practice:item.id})}><span className="flow-icon"><Icon size={19}/></span><span><strong>{item.title}</strong><small>{practiceLabel[i]}</small></span><span className="play"><Play size={14}/></span></button>})}
    <button className="quick" onClick={()=>launch({clip:true,notes:note})}><span className="flow-icon"><Video size={19}/></span><span><strong>Review a practice video</strong><small>Log time-stamped notes</small></span><ChevronRight size={17}/></button>
   </div></section>
   <section className="panel snapshot"><div className="section-heading"><h2>Case overview</h2><Activity size={18}/></div><div className="counter-row">
   {statuses.map(item=><button key={item} onClick={()=>{search('');choose(item);go('cases')}}><strong>{rows.filter(r=>r.status===item||(item==='In review'&&r.status==='Notes updated')).length}</strong><small>{item==='Draft'?'Drafts':item}</small></button>)}</div></section>
  </div>
 </div>}
 <section className={'panel case-table '+(library?'board':'recent')}>
  {library?<div className="toolbar"><label className="q"><Search/><input value={query} aria-label="Find cases" onChange={e=>search(e.target.value)} placeholder="Find a case by title or focus"/></label>
    <select aria-label="Case status" value={filter} onChange={e=>choose(e.target.value)}>{['All cases',...statuses,'Notes updated'].map(s=><option key={s}>{s}</option>)}</select>
    <button className="icon" title="Refresh cases" onClick={refresh} aria-label="Refresh cases"><RefreshCw/></button></div>:
   <div className="section-heading"><h2>Recent cases</h2><button className="text-btn" onClick={()=>{choose('All cases');search('');go('cases')}}>View all</button></div>}
  {error?<div className="alert">{error} <button onClick={refresh}>Retry</button></div>:visible.length?<div className="task-table"><div className="tr th"><span>Case</span><span>Focus</span><span>Status</span><span>Updated</span><span/></div>{visible.map(r=><button key={r.id} className="tr" onClick={()=>launch({id:r.id})}><span className="task-title">{r.practice?<BookOpen size={18}/>:<FileText size={18}/>}<span>{r.title}</span></span><span className="case-focus">{focusName(r.focus)}</span><span><Pill value={r.status}/></span><span className="muted">{prettyTime(r.updated)}</span><ChevronRight size={16}/></button>)}</div>:<div className="empty lab-empty"><FolderOpen/>{rows.length?'No cases match your filters.':'Save a case or try a fictional scenario to start your library.'}<button className="secondary" onClick={()=>rows.length?(choose('All cases'),search('')):launch({practice:'sam'})}>{rows.length?'Clear filters':'Practise with Sam'}</button></div>}
 </section>
 {opened&&<CaseEditor {...props} action={opened} clear={()=>setNote('')}/>}
 </>
}
function CaseEditor({action,data,refresh,openCase,clear,notify}:Props&{action:OpenCase,clear:()=>void}){
 const modal=useRef<HTMLDialogElement>(null),player=useRef<HTMLVideoElement>(null),pending=useRef(false)
 const [file,set]=useState<FileRecord>(()=>makeEntry(action)),[saved,remember]=useState(file)
 const [loading,wait]=useState(!!action.id),[fatal,crash]=useState(''),[error,warn]=useState(''),[feedback,say]=useState(''),[running,run]=useState(''),[sure,confirm]=useState('')
 const [view,tab]=useState<'notes'|'result'|'plan'>('notes'),[index,select]=useState(0),[revealed,reveal]=useState(false)
 const [clip,showVideo]=useState(!!action.clip),[src,source]=useState(''),[moment,annotate]=useState(''),[timing,time]=useState(0)
 const current=file.history[index],i=file.input,example=practiceCases.find(s=>s.id===i.practice)
 const title=i.title.trim(),dirty=JSON.stringify(file)!==JSON.stringify(saved)
 const busy=!!running||loading,focus=lenses.find(l=>l.id===i.focus)
 const selected=focus?icons[focus.id]:ScanFace,Symbol=selected
 const originalChanged=changed(file)
 const check=current?questionCheck(current):null
 const step=(name:'notes'|'result'|'plan')=>{warn('');say('');confirm('');tab(name);modal.current?.scrollTo(0,0)}
 function update(patch:Partial<CaseInput>){set(f=>({...f,input:{...f.input,...patch},reviewed:false}));say('');confirm('')}
 function leave(){
  if(busy)return
  if(dirty&&sure!=='discard'){confirm('discard');return}
  openCase(null)
 }
 useEffect(()=>{
  const dialog=modal.current!;dialog.showModal()
  let mounted=true
  if(action.id)caseApi(action.id).then(r=>{if(!mounted)return;set(r.file);remember(r.file);if(r.file.history.length&&!changed(r.file))tab(r.file.reviewed?'plan':'result')}).catch(e=>crash(e.message)).finally(()=>{if(mounted)wait(false)})
  return()=>{mounted=false;dialog.close()}
 },[action.id])
 useEffect(()=>()=>{if(src)URL.revokeObjectURL(src)},[src])
 useEffect(()=>{const check=(e:BeforeUnloadEvent)=>{if(dirty||running){e.preventDefault();e.returnValue=true}};window.addEventListener('beforeunload',check);return()=>window.removeEventListener('beforeunload',check)},[dirty,running])
 async function copy(s:string){try{await navigator.clipboard.writeText(s);say('Copied to clipboard.')}catch{warn('Copy the text directly or use Export.')}}
 async function save(op:'save'|'analyse'|'review'|'reopen'|'delete'){
  if(pending.current||busy)return
  if(op==='delete'&&sure!=='delete'){confirm('delete');return}
  if(!title&&op!=='delete'){step('notes');warn('Give this case a short title first.');return}
  if(op==='analyse'&&!i.observations.trim()&&!i.words.trim()){step('notes');warn('Record an observation or a direct quote first.');return}
  const input={...i,title:op==='delete'?saved.input.title:title}
  pending.current=true;run(op);warn('');say('');confirm('')
  try{
   const result=await caseApi(undefined,{id:file.id,version:file.updated,input,next:file.next,conclusion:file.conclusion,op,runId:crypto.randomUUID()})
   if(op==='delete'){openCase(null);notify('Case removed.');void refresh();return}
   set(result.file);remember(result.file);clear();select(0)
   if(result.warning)warn(result.warning)
   else if(op==='analyse'){step('result');say('Review saved. Check each suggestion against the notes.')}
   else if(op==='review'){step('plan');say('Marked as reviewed.')}
   else say(op==='reopen'?'Reopened for review.':'Case saved.')
   void refresh()
  }catch(e){warn((e as Error).message);void refresh()}
  finally{pending.current=false;run('')}
 }
 function field(key:FKey,lines:number){
  const [,name,hint]=fields.find(([id])=>key===id)!
  return <label className="field"><span>{name}</span><textarea placeholder={hint} value={i[key]} maxLength={key==='observations'?16000:key==='update'?6000:3000} onChange={e=>update({[key]:e.target.value})} rows={lines}/></label>
 }
 const disabled=!data.configured||!data.canAnalyse||data.remaining<=0
 const analyse=<button className="primary" disabled={busy||disabled} onClick={()=>save('analyse')}>{running==='analyse'?<LoaderCircle className="spin"/>:<ScanSearch/>}{running==='analyse'?'Reviewing…':file.history.length?'Run new review':'Run AI review'}</button>
 const personal=<><label className="field"><span>My working view</span><textarea rows={4} maxLength={5000} value={file.conclusion} onChange={e=>{set({...file,conclusion:e.target.value,reviewed:false});say('')}} placeholder="What fits the evidence? What is still uncertain?"/></label>
 <label className="field"><span>My next question</span><textarea rows={3} value={file.next} maxLength={3000} onChange={e=>{set({...file,next:e.target.value,reviewed:false});say('')}} placeholder="Write the words you will use."/></label></>
 const tool=<section className="side-block" style={cssVar(focus?.colour||'#ff9858')}><h3 className="lab-sub"><Symbol size={17}/>{focus?.name||'Full review'}</h3>
 <p>{focus?.about||'Start with what you saw or heard. Compare it with an earlier example, then check what else could explain the change.'}</p></section>
 const practice=example&&<section className="side-block practice-box"><h3 className="lab-sub"><BookOpen size={17}/>Fictional practice</h3>
 {revealed||i.update.includes(example.reveal)?<><p>{example.reveal}</p>
 {!i.update.includes(example.reveal)&&<button className="text-btn" onClick={()=>{if(i.update.length+example.reveal.length>5980){warn('Shorten the follow-up notes first.');return}update({update:[i.update,example.reveal].filter(Boolean).join('\n')});say('Follow-up added. Save your case to keep it.') }}><Plus/>Add to follow-up</button>}</>:<><p>Write your question in Next session. Then check it against the speaker’s reply.</p><button className="secondary" onClick={()=>reveal(true)}><Eye/>Reveal reply</button></>}
 </section>
 return <dialog ref={modal} className="case-modal" aria-labelledby="case-name" onCancel={e=>{e.preventDefault();leave()}}>
 <div className="case-head"><div className="inline"><span className="case-avatar"><ScanFace/></span><div><h2 id="case-name">{title||'New case'}</h2><small>{'Fictional practice only'}{file.updated?' · '+caseStatus(file):''}</small></div></div>
 <div className="inline small-gap">{file.updated>0&&<button className="secondary export-btn" disabled={busy} onClick={()=>caseDownload(file)}><Download/>Export</button>}<button className="icon" disabled={busy} aria-label="Close case" onClick={leave}><X/></button></div></div>
 {loading?<div className="empty"><LoaderCircle className="spin"/>Opening case…</div>:fatal?<div className="alert">{fatal}</div>:<>
 <div className="case-tabs">{([['notes','Case notes'],['result','AI review'],['plan','Next session']] as const).map(([v,s])=><button className={view===v?'focused':''} onClick={()=>{select(0);step(v)}} key={v} disabled={busy||v==='result'&&!file.history.length}>{s}</button>)}</div>
 <fieldset disabled={busy} className="case-content">
 {view==='notes'&&<>
 <div className="case-stack">
  <div className="case-pair"><label className="field"><span>Case title</span><input maxLength={120} value={i.title} placeholder="Give this exercise a name" onChange={e=>update({title:e.target.value})}/></label>
  <label className="field"><span>Focus</span><select value={i.focus} onChange={e=>update({focus:e.target.value})}><option value="full">Full review</option>{lenses.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label></div>
  {field('context',2)}
  <div className="case-pair">{field('baseline',3)}{field('trigger',3)}</div>
  {field('observations',5)}
  <div className="between lab-tools">
   <label className="text-btn file"><Paperclip/>Import notes<input type="file" hidden accept=".txt,.csv,.md,.vtt,.srt" onChange={async e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;if(f.size>80000||!/[.](txt|csv|md|srt|vtt)$/i.test(f.name)){warn('Choose a short text, CSV or subtitle file.');return}try{const text=[i.observations,await f.text()].filter(Boolean).join('\n');if(text.length>16000){warn('Use a shorter transcript. The maximum is 16,000 characters.');return}update({observations:text});warn('')}catch{warn('Could not read that file.')}}}/></label>
   <button className="text-btn" onClick={()=>showVideo(!clip)}><Video/>{clip?'Hide clip':'Add local video'}</button>
  </div>
  {field('words',2)}{field('update',3)}
 </div>
 <div className="case-stack side-stack">
 {clip&&<section className="side-block local-clip">
 <h3 className="lab-sub"><Video size={17}/>Local video review</h3>
 <small>Use a fictional practice clip. The video stays on this device. Only your written notes are saved.</small>
 <label className="secondary file">{src?'Replace video':'Choose video'}<input type="file" hidden accept="video/*" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;source(URL.createObjectURL(f));time(0);warn('')}}/></label>
 {src&&<><video ref={player} src={src} onError={()=>warn('Your browser could not play this clip. Try an MP4.')} controls playsInline onTimeUpdate={e=>time(e.currentTarget.currentTime)}/>
 <label className="field"><span>Observation at {stamp(timing)}</span><textarea rows={2} value={moment} onFocus={()=>player.current?.pause()} onChange={e=>annotate(e.target.value)} placeholder="What changed at this moment?"/></label>
 <button className="secondary" disabled={!moment.trim()} onClick={()=>{const note=[i.observations,'['+stamp(player.current?.currentTime||0)+'] '+moment.trim()].filter(Boolean).join('\n');if(note.length>16000){warn('The observation field is full.');return}update({observations:note});annotate('');say('Time-stamped observation added.')}}><Plus/>Log moment</button></>}
 </section>}
 {tool}
 {field('aim',3)}
 {field('impression',3)}
 {practice}
 </div>
 </>}
 {view==='result'&&current&&<>
 <div className="case-stack">
 {file.history.length>1&&<label className="field"><span>Review history</span><select value={index} onChange={e=>select(Number(e.target.value))}>{file.history.map((h,n)=><option value={n} key={h.at}>{n===0?'Latest': 'Earlier'} · {formatTime(h.at)} · {focusName(h.source.focus)} · v{file.history.length-n}</option>)}</select></label>}
 {(originalChanged||index>0)&&<div className="notice">This review belongs to an earlier set of notes. Check the source below.</div>}
 {check&&check.issues.length>0&&<div className="notice wording"><strong>Check the AI wording</strong>{check.issues.map(x=><div key={x}>{x}</div>)}</div>}
 {current.source.words.trim()&&<div className="verbatim"><small>Recorded words</small><p>{current.source.words}</p></div>}
 <div className="report-list">{sections.slice(0,6).map(([k,name])=><section key={k} className={'read-block '+k}><h3>{name}</h3><p>{current.report[k]}</p></section>)}</div>
 <details className="evidence"><summary>Source notes for this review</summary>{fields.map(([k,name])=>current.source[k]?<div key={k}><strong>{name}</strong><p>{current.source[k]}</p></div>:null)}</details>
 <small>{formatTime(current.at)} · {current.model} · {current.tokens} tokens</small>
 </div>
 <div className="case-stack side-stack">
 <div className="side-block question-card"><h3 className="lab-sub"><MessageCircleQuestion size={18}/>Your next question</h3><p>{check!.question}</p>{check?.adjusted&&<details className="source-question"><summary>Compare original suggestion</summary><p>{current.report.question}</p></details>}<button className="text-btn" onClick={()=>{set({...file,next:check!.question,reviewed:false});step('plan')}}><NotebookPen/>Use in my plan</button></div>
 <section className="side-block"><h3 className="lab-sub">Follow-up</h3><p>{current.report.follow}</p></section>
 {practice}
 <p className="guard">These are possibilities to check. A behavioural change alone cannot establish intent or honesty.</p>
 </div></>}
 {view==='plan'&&<>
 <div className="case-stack">
 <h2>Next session card</h2>
 {originalChanged&&file.history.length>0&&<div className="notice">These notes have changed. Save your plan as a draft or run a new review first.</div>}
 {personal}
 <div className="action-row"><button className="secondary" disabled={!file.next.trim()&&!file.conclusion.trim()} onClick={()=>copy([title,file.conclusion,file.next].filter(Boolean).join('\n\n'))}><Copy/>Copy my plan</button>
 <button className="secondary" disabled={!title} onClick={()=>caseDownload(file)}><Download/>Export case</button></div>
 </div>
 <div className="case-stack side-stack">
 {file.history[0]?<><section className="side-block"><h3 className="lab-sub">Suggested action</h3><p>{file.history[0].report.plan}</p></section>
 <section className="side-block"><h3 className="lab-sub">Suggested question</h3><p>{questionCheck(file.history[0]).question}</p>
 <button className="text-btn" onClick={()=>set({...file,next:questionCheck(file.history[0]).question,reviewed:false})}>Use this question</button></section></>:tool}
 {practice}
 <button className="secondary" onClick={()=>step('notes')}><Plus/>Add follow-up notes</button>
 </div>
 </>}
 </fieldset>
 <div className="case-foot">
 {sure?<div className="between notice"><span>{sure==='delete'?'Permanently delete this case and every review?':'Discard unsaved changes?'}</span><button className="text-btn" onClick={()=>confirm('')}>Cancel</button><button className="secondary danger" onClick={()=>sure==='delete'?save('delete'):leave()}>{sure==='delete'?'Delete case':'Discard'}</button></div>:<>
 {error?<div className="alert" role="alert">{error}</div>:feedback?<div className="case-ok" role="status"><Check size={15}/> {feedback}</div>:null}
 <div className="case-actions">
 {file.updated>0&&<button className="icon" disabled={busy} title="Delete case" aria-label="Delete case" onClick={()=>confirm('delete')}><Trash2 size={17}/></button>}
 <small>{view==='notes'?(disabled?(data.remaining===0?'No AI reviews left today. You can still save notes and write your plan.':'AI review is unavailable. You can still save a case and write your plan.'):'AI review sends written case notes to Claude. '+data.remaining+' of '+data.limit+' reviews left today.'):view==='result'?'The latest eight reviews are retained.':(file.history.length?'Record your own view to finish the review.':'Save your plan as a draft. Mark reviewed becomes available after an AI review.')}</small>
 <div className="inline small-gap">
 <button className="secondary" disabled={busy} onClick={()=>save('save')}><Save/>{running==='save'?'Saving…':'Save case'}</button>
 {view==='notes'?analyse:view==='result'?<button className="primary" disabled={busy} onClick={()=>{select(0);step('plan')}}>Next session</button>:!file.history.length?null:file.reviewed?<button className="secondary" disabled={busy} onClick={()=>save('reopen')}>Reopen</button>:<button className="primary" disabled={busy||originalChanged||!file.conclusion.trim()} onClick={()=>save('review')}><CheckCheck/>Mark reviewed</button>}
 </div></div></>}
 </div></>}
 </dialog>
}
