import {useState,type CSSProperties} from 'react'
import {Activity,Eye,MessagesSquare,Compass,Split,MessageCircleQuestion,Maximize2,Minimize2,Pause,Play} from 'lucide-react'
import Orb from './Orb'
import {lenses} from './profiles'
export const icons:Record<string,typeof Eye>={baseline:Activity,behaviour:Eye,language:MessagesSquare,needs:Compass,counter:Split,question:MessageCircleQuestion}
export const cssVar=(color:string)=>({'--tone':color}as CSSProperties)
const points=[[24,17],[13,49],[24,81],[76,17],[87,49],[76,81]]
const paths=['M 476,216 C 360,216 360,85 240,85','M 459,245 C 315,245 275,245 130,245','M 476,284 C 360,284 360,405 240,405','M 524,216 C 640,216 640,85 760,85','M 541,245 C 681,245 730,245 870,245','M 524,284 C 640,284 640,405 760,405']
export default function Network({select,expanded,setExpanded}:{select:(id:string)=>void,expanded:boolean,setExpanded:(v:boolean)=>void}){
 const [paused,setPause]=useState(false)
 
 return <div className={'map-section'+(paused?' pause':'')}>
  <div className="section-heading"><div className="inline"><h2>Behavioural profiling</h2></div>
   <div className="inline small-gap"><button className="icon" aria-label={paused?'Resume animation':'Pause animation'} title={paused?'Resume animation':'Pause animation'} onClick={()=>setPause(!paused)}>{paused?<Play/>:<Pause/>}</button>
   <button className="icon" title={expanded?'Exit full view':'Expand network'} aria-label={expanded?'Exit full view':'Expand network'} onClick={()=>setExpanded(!expanded)}>{expanded?<Minimize2/>:<Maximize2/>}</button></div>
  </div>
  <div className="map">
    <div className="map-lines">
     <svg viewBox="0 0 1000 500" preserveAspectRatio="none" width="100%" height="100%" aria-hidden="true">
       <defs>{lenses.map((a,i)=><linearGradient key={a.id} id={'g'+i} gradientUnits="userSpaceOnUse" x1="500" y1="250" x2={points[i][0]*10} y2={points[i][1]*5}><stop stopColor="#ff813c" stopOpacity=".95"/><stop offset=".82" stopColor={a.colour} stopOpacity=".68"/><stop offset="1" stopColor={a.colour} stopOpacity=".8"/></linearGradient>)}</defs>
       {[0,1,2].map(i=><ellipse key={i} cx="500" cy="250" rx={210+i*72} ry={146+i*48} fill="none" stroke="#aaa7a8" strokeOpacity={.14-i*.025} strokeWidth="1" strokeDasharray={i===1?'2 6':i===2?'4 7':'none'} vectorEffect="non-scaling-stroke"/>)}
       {lenses.map((a,i)=><g key={a.id}>
        <path d={paths[i]} fill="none" vectorEffect="non-scaling-stroke" stroke={'url(#g'+i+')'} strokeWidth={1} opacity={.8}/>
        <path d={paths[i]} fill="none" stroke={a.colour} pathLength={100} className="signal" style={{animationDelay:(-i*.87)+'s'}} strokeLinecap="round" strokeDasharray="1 99" strokeWidth="4"/>
       </g>)}
     </svg>
    </div>
    <div className="core"><Orb active={false} paused={paused}/></div>
    {lenses.map((a,i)=>{
     const Icon=icons[a.id]
     return <button className="node" style={{...cssVar(a.colour),left:points[i][0]+'%',top:points[i][1]+'%'}} key={a.id} title={a.about} onClick={()=>select(a.id)} aria-label={'Review with focus on '+a.name}>
      <span className="node-orbit"><Icon size={22}/></span><span className="node-text">{a.name}</span>
     </button>
    })}
  </div>
 </div>
}
