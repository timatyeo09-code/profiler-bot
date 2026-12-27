import {useCallback,useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft, FolderOpen, LogOut, Plus, ScanFace, ShieldCheck} from 'lucide-react'
import {caseApi,NeedsActivation,type AccessInfo,type Overview} from './access'
import ProfileLab,{type OpenCase} from './ProfileLab'
import './base.css'
import './profiles.css'
import './shell.css'

function CommandCentre({initial}:{initial:Overview}){
  const [data,setData]=useState(initial)
  const [library,showLibrary]=useState(false)
  const [opened,openCase]=useState<OpenCase|null>(null)
  const [error,warn]=useState('')
  const [message,notify]=useState('')
  const request=useRef(0)
  async function refresh(){
    const seq=++request.current
    try{
      const info=await caseApi()
      if(seq===request.current){setData(info);warn('')}
    }catch(e){
      if(seq!==request.current)return
      if(e instanceof NeedsActivation) root.render(<MemberAccess initial={e.info}/>)
      else warn((e as Error).message)
    }
  }
  useEffect(()=>{
    const focus=()=>{if(!document.hidden)void refresh()}
    document.addEventListener('visibilitychange',focus)
    return ()=>document.removeEventListener('visibilitychange',focus)
  },[])
  useEffect(()=>{
    if(!message)return
    const timeout=window.setTimeout(()=>notify(''),4800)
    return ()=>window.clearTimeout(timeout)
  },[message])
  function go(page:string){
    showLibrary(page==='cases')
    window.scrollTo(0,0)
  }
  return <>
    <header className="topline"><nav aria-label="Suite navigation">
      <a href="/" className="home-link"><ArrowLeft size={16}/><span className="mark" aria-hidden="true"><i/><i/><i/></span>BIL Suite</a>
      <div className="switch">
        <button aria-current={!library?'page':undefined} onClick={()=>go('lab')}><ScanFace size={17}/>Profiling</button>
        <button aria-current={library?'page':undefined} onClick={()=>go('cases')}><FolderOpen size={17}/>Case library</button>
      </div>
      <button className="signout" onClick={()=>window.BILAuth.signOut().catch(()=>notify('Could not sign out. Check your connection and try again.'))}><LogOut size={16}/>Sign out</button>
    </nav></header>
    <main className="command-page">
      <div className="intro">
        <div><h1>{library?'Case library':'Profiling Command Centre'}</h1>
          <p className="scope"><ShieldCheck size={16}/>{library?'Saved to your Suite account. Use fictional practice cases only.':'Fictional practice only. Choose a focus or start with Sam.'}</p>
        </div>
        <div className="network-actions" style={{display:'flex',flexWrap:'wrap',justifyContent:'flex-end',gap:8}}>
          <a className="secondary" href="/evidence-network.html" target="_blank" rel="noopener">Evidence Network ↗</a>
          <button className="primary" onClick={()=>openCase({})}><Plus/>New case</button>
        </div>
      </div>
      <ProfileLab library={library} data={data} rows={data.cases} error={error} refresh={refresh}
        opened={opened} openCase={openCase} go={go} notify={notify}/>
      <footer className="privacy">Cases are saved to your Suite account. Only use fictional material. Running a review sends your written case notes to Claude. Video stays on this device. Check suggestions against the evidence.</footer>
    </main>
    {message&&<div className="toast" role="status">{message}</div>}
  </>
}

function MemberAccess({initial}:{initial:AccessInfo}){
  const [account,setAccount]=useState(initial)
  const [error,warn]=useState('')
  const [notice,setNotice]=useState('')
  const [working,setWorking]=useState(false)
  const busy=useRef(false)
  const active=useRef(true)
  const pending=account.status==='pending'
  const verified=account.confirmed&&!!account.email
  const canRequest=verified&&!pending
  const check=useCallback(async(action:'request'|'check'|'poll')=>{
    if(!active.current || busy.current || (action==='poll' && document.hidden))return
    if(action==='request'&&!canRequest)return
    busy.current=true
    if(action!=='poll'){
      setWorking(true)
      warn('')
      setNotice('')
    }
    try {
      // Only an explicit click sends a request. Polling and focus only read status.
      if(action==='request'){
        const result=await caseApi(undefined,{op:'request'})
        if(result.ok!==true)throw Error('Could not send your request. Please try again.')
        if(!active.current)return
        setAccount(a=>({...a,status:'pending'}))
      }
      const overview=await caseApi()
      if(active.current)root.render(<CommandCentre initial={overview}/>)
    }catch(e){
      if(!active.current)return
      if(e instanceof NeedsActivation){
        setAccount(e.info)
        warn('')
        if(e.info.status!=='pending')setNotice('')
        if(action==='check'){
          setNotice(e.info.status==='pending'?'Checked just now. Tim has your request.':!e.info.confirmed?'Email confirmation is still needed.':'Access status updated.')
        }else if(action==='request' && e.info.status==='pending'){
          setNotice('Request sent to Tim.')
        }
      }else warn((e as Error).message)
    }finally{
      busy.current=false
      if(active.current)setWorking(false)
    }
  },[canRequest])
  useEffect(()=>{
    active.current=true
    return ()=>{active.current=false}
  },[])
  useEffect(()=>{
    if(!pending)return
    const refresh=()=>void check('poll')
    const timer=window.setInterval(refresh,30000)
    document.addEventListener('visibilitychange',refresh)
    window.addEventListener('focus',refresh)
    return ()=>{
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',refresh)
      window.removeEventListener('focus',refresh)
    }
  },[pending,check])
  return <main className="activate">
    <nav className="between">
      <a href="/" className="text-btn"><ArrowLeft/>Back to the Suite</a>
      <button className="text-btn" disabled={working} onClick={()=>window.BILAuth.signOut().catch(()=>warn('Could not sign out. Check your connection and try again.'))}><LogOut/>Sign out</button>
    </nav>
    <section className="panel">
      <div className="activation-title"><span className="mark" aria-hidden="true"><i/><i/><i/></span>BIL Professional Suite</div>
      <h1>Profiling Command Centre</h1>
      <div className="identity">
        <small>Signed in{account.name?' as '+account.name:''}</small>
        <strong>{account.email||'Email address unavailable'}</strong>
      </div>
      <div className="access-info" aria-live="polite">
        {pending?<>
          <h2>Awaiting approval</h2>
          <p>Tim has your request and will check your Skool membership and payment if needed. You only need to ask once.</p>
          <p>This page checks every 30 seconds while visible and opens the Command Centre once approved.</p>
        </>:!verified?<>
          <h2>Confirm your email</h2>
          <p>Use the email you use for the AI Behavioural Profiling Lab on Skool. Open your Suite confirmation link, then return here and check access.</p>
        </>:<>
          {account.status!=='none'&&<p className="notice">{account.status==='declined'?'Tim declined your previous request.':'Your access has been removed.'} If your membership has changed, you can request access again or message Tim privately in Skool.</p>}
          <h2>Check your Skool email</h2>
          <p>If you were an active AI Behavioural Profiling Lab member when automatic access began, we match your verified Suite email to your Skool email. If they differ, sign out and use your Skool email.</p>
          <p>New members need a paid Skool membership. New free sign-ups don’t qualify.</p>
          <p>If you’re eligible and the match failed, select <strong>Request access</strong> once. Tim will receive your verified Suite email and profile name to check your membership and payment if needed.</p>
        </>}
      </div>
      {error?<p role="alert" className="alert">{error}</p>:notice&&<p className="access-notice" role="status">{notice}</p>}
      <div className="access-actions">
        <button className="primary" disabled={working} onClick={()=>void check(canRequest?'request':'check')}>
          <ShieldCheck/>{canRequest?(working?'Sending…':'Request access'):(working?'Checking…':'Check access')}
        </button>
        <a className="secondary" href="https://www.skool.com/ai-profiling/classroom/c1422877?md=4d20cb5badb146e1ba46bacb15a3cbeb" target="_blank" rel="noopener noreferrer">Open the Skool lesson</a>
      </div>
    </section>
  </main>
}

const container=document.getElementById('command')!
const root=createRoot(container)
async function start(){
  try{
    const access=await window.BILAuth.init({requireAuth:true})
    if(!access?.profile?.id)throw Error('Sign in to the Suite to open the Profiling Command Centre.')
    const initial=await caseApi()
    root.render(<CommandCentre initial={initial}/>)
  }catch(error){
    if(error instanceof NeedsActivation){root.render(<MemberAccess initial={error.info}/>);return}
    const reason=error instanceof Error&&window.BILAuth?error.message:'The Suite sign-in service is unavailable.'
    root.render(<main className="empty">
      <h1>Profiling Command Centre</h1><p role="alert">{reason}</p>
      <div className="action-row">
        <button className="primary" onClick={()=>window.location.reload()}>Try again</button>
        <a className="secondary" href="/">Return to the Suite</a>
      </div>
    </main>)
  }
}
void start()
