import {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowLeft, FolderOpen, LogOut, Plus, ScanFace, ShieldCheck} from 'lucide-react'
import {caseApi,NeedsActivation,type Overview} from './access'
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
      if(e instanceof NeedsActivation) root.render(<Activate/>)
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
        <button className="primary" onClick={()=>openCase({})}><Plus/>New case</button>
      </div>
      <ProfileLab library={library} data={data} rows={data.cases} error={error} refresh={refresh}
        opened={opened} openCase={openCase} go={go} notify={notify}/>
      <footer className="privacy">Cases are saved to your Suite account. Only use fictional material. Running a review sends your written case notes to Claude. Video stays on this device. Check suggestions against the evidence.</footer>
    </main>
    {message&&<div className="toast" role="status">{message}</div>}
  </>
}

function Activate(){
  const [code,update]=useState('')
  const [error,warn]=useState('')
  const [working,wait]=useState(false)
  async function activate(){
    if(working||!code.trim())return
    wait(true)
    warn('')
    try{
      const result=await caseApi(undefined,{op:'activate',code:code.trim()})
      if(!result.ok)throw Error('Could not activate your account. Check your code and try again.')
      update('')
      const overview=await caseApi()
      root.render(<CommandCentre initial={overview}/>)
    }catch(e){warn((e as Error).message);wait(false)}
  }
  return <main className="activate">
    <nav className="between">
      <a href="/" className="text-btn"><ArrowLeft/>Back to the Suite</a>
      <button className="text-btn" onClick={()=>window.BILAuth.signOut().catch(()=>warn('Could not sign out. Check your connection and try again.'))}><LogOut/>Sign out</button>
    </nav>
    <section className="panel">
      <div className="activation-title"><span className="mark" aria-hidden="true"><i/><i/><i/></span>BIL Professional Suite</div>
      <h1>Activate your Profiling Command Centre</h1>
      <p>Ask Tim for your personal code in the AI Behavioural Profiling Lab. Use the email you gave Tim for this Suite account. Enter the code once and keep it private.</p>
      <form onSubmit={event=>{event.preventDefault();void activate()}}>
        <label className="field"><span>Personal access code (hyphens optional)</span>
          <input type="text" value={code} onChange={e=>update(e.target.value)} required disabled={working}
            autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={96} placeholder="XXXX-XXXX-XXXX-XXXX"/>
        </label>
        {error&&<p role="alert" className="alert">{error}</p>}
        <button className="primary" disabled={working||!code.trim()}><ShieldCheck/>{working?'Activating…':'Activate access'}</button>
      </form>
      <a className="secondary" href="https://www.skool.com/ai-profiling/classroom" target="_blank" rel="noopener noreferrer">Open Skool classroom</a>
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
    if(error instanceof NeedsActivation){root.render(<Activate/>);return}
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
