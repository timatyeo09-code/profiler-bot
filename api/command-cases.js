import { authenticate,TIERS } from './_auth.js';
import { recordUsage, serviceRequest } from './_usage.js';
import { requestAllowed,normalEmail,uuid,rpc,soleOwner } from './_command.js';
import { review,focusNames } from './_command-review.js';
import { networkNotes,reviewNetwork } from './_network-review.js';

const limit=10;
function remaining(member){
  const today=new Date().toISOString().slice(0,10);
  return member.review_day===today?Math.max(0,limit-member.runs.length):limit;
}
const lengths={title:120,context:3000,baseline:3000,trigger:3000,observations:16000,
  words:3000,aim:3000,impression:3000,update:6000,practice:10,focus:20};
const validText=(v,n)=>typeof v==='string' && v.length<=n && !v.includes('\0');
function readInput(p){
  if(!validText(p.next,3000)||!validText(p.conclusion,5000))return null;
  const clean={};
  for(const [k,n] of Object.entries(lengths)){
    if(!validText(p.input?.[k],n))return null;
    clean[k]=p.input[k];
  }
  clean.title=clean.title.trim();
  if(!clean.title||!Object.hasOwn(focusNames,clean.focus)||!['','sam','jo','rae'].includes(clean.practice))return null;
  return clean;
}
const changed=f=>!f.history[0]||Object.keys(lengths).some(k=>k!=='title' && f.history[0].source[k]!==f.input[k]);
function summary(f){
  return {id:f.id,updated:f.updated,title:f.input.title,focus:f.input.focus,practice:f.input.practice,
    status:f.reviewed?'Reviewed':!f.history.length?'Draft':changed(f)?'Notes updated':'In review',count:f.history.length};
}

// Reads always use the caller's own token, so database RLS is enforced
// independently of the account filters below.
async function read(access,path){
  const response=await fetch(process.env.SUPABASE_URL.replace(/\/$/,'')+'/rest/v1/'+path,{
    method:'GET',headers:{apikey:process.env.SUPABASE_ANON_KEY,Authorization:'Bearer '+access.token},
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6000)
  });
  if(!response.ok)throw Error('Case storage unavailable');
  const rows=await response.json();
  if(!Array.isArray(rows))throw Error('No rows');
  return rows;
}
export default async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  const fail=(status,error)=>res.status(status).json({error});
  const ok=data=>res.status(200).json(data);
  const conflict=()=>fail(409,'This case changed. Copy any unsaved notes and reopen the latest version.');
  try{
    const access=await authenticate(req);
    if(access.error)return fail(access.status,access.error);
    if(access.mode!=='authenticated'||!uuid(access.user?.id))return fail(401,'Sign in to your Suite account.');
    if(!requestAllowed(req,res))return;
    const uid=access.user.id;
    const where='user_id=eq.'+uid;
    const readMember=async()=> (await read(access,'bil_command_members?'+where+'&select=active,review_day,runs'))[0];
    let member=await readMember();
    if(soleOwner(uid)&&!member){
      await serviceRequest('bil_command_members?on_conflict=user_id',{method:'POST',
        headers:{Prefer:'resolution=ignore-duplicates,return=minimal'},body:JSON.stringify({user_id:uid})});
      member=await readMember();
    }
    const email=normalEmail(access.user.email);
    const name=String(access.profile?.full_name||'').trim().slice(0,120);
    const confirmed=Boolean(email&&access.user.email_confirmed_at);
    // Only the verified auth identity can claim one place from the private Skool roster.
    if(!member && confirmed && !soleOwner(uid) && req.method==='GET' && req.query?.id===undefined){
      if(await rpc('match',{p_user:uid,p_email:email,p_name:name}))member=await readMember();
    }
    if(req.method==='POST'&&req.body.op==='request'){
      if(member?.active)return ok({ok:true});
      if(!confirmed)return fail(403,'Confirm your Suite email before requesting access.');
      // Identity always comes from the authenticated Suite session.
      if(!await rpc('request',{p_user:uid,p_email:email,p_name:name}))return fail(409,'Check the current request status and try again.');
      return ok({ok:true});
    }
    if(!member?.active){
      if(req.method==='GET'&&req.query?.id===undefined){
        const rows=await serviceRequest('bil_command_requests?'+where+'&select=status');
        const status=rows[0]?.status || 'none';
        return ok({activationRequired:true,status,email,name,confirmed});
      }
      return fail(403,'Request access and wait for approval to open this workspace.');
    }
    const configured=Boolean(process.env.ANTHROPIC_API_KEY);
    const canAnalyse=configured&&TIERS[access.tier]?.engine===true;
    const base='bil_command_cases?'+where;
    if(req.method==='GET'&&req.query?.id===undefined){
      const rows=await read(access,base+'&select=summary&order=updated.desc');
      return ok({cases:rows.map(r=>r.summary),configured,canAnalyse,limit,remaining:remaining(member)});
    }
    const p=req.body;
    // Analyse a temporary extract. No case, case version or review history is written.
    if(req.method==='POST'&&p.op==='network'){
      if(!canAnalyse)return fail(403,'AI review is unavailable for this account.');
      const notes=networkNotes(p);
      if(!uuid(p.runId)||!notes)return fail(400,'Confirm permission and send 1 to 12 fictional notes, up to 400 characters each and 3,000 in total.');
      if(!await rpc('claim',{p_user:uid,p_run:p.runId}))
        return fail(429,'This request has already run or the daily review allowance is used up.');
      await recordUsage(access,'analysis_requested','profiler');
      const agents=await reviewNetwork(notes).catch(()=>null);
      const current=await readMember();
      if(!current?.active)return fail(403,'Access has changed. Please sign in again.');
      if(!agents)return res.status(502).json({
        error:'The AI review could not be verified. One review was used. Check your notes or try again later.',
        remaining:remaining(current)
      });
      return ok({agents,remaining:remaining(current)});
    }
    const id=req.method==='GET'?req.query.id:p.id;
    if(!uuid(id))return fail(400,'Invalid case reference.');
    const key=base+'&id=eq.'+id;
    const prev=(await read(access,key+'&select=body'))[0]?.body;
    if(req.method==='GET')return prev?ok({file:prev}):fail(404,'This case is unavailable.');
    if(!['save','delete','review','analyse','reopen'].includes(p.op))return fail(400,'Choose a valid action.');
    if(!Number.isSafeInteger(p.version)||p.version<0||(prev?.updated||0)!==p.version)return conflict();
    if(p.op==='delete'){
      if(!prev)return fail(404,'Case unavailable.');
      const removed=await serviceRequest(key+'&updated=eq.'+p.version+'&select=id',{method:'DELETE',headers:{Prefer:'return=representation'}});
      return removed?.length===1?ok({ok:true}):conflict();
    }
    const input=readInput(p);
    if(!input)return fail(400,'Check the case title and field lengths.');
    const now=Math.max(Date.now(),p.version+1);
    const file={id,updated:now,input,history:prev?.history||[],conclusion:p.conclusion,next:p.next,reviewed:false};
    if(p.op==='review'){
      if(changed(file)||!p.conclusion.trim())return fail(400,'Review the latest notes and record your own view first.');
      file.reviewed=true;
    }else if(p.op==='save'&&prev?.reviewed&&!changed(file)&&prev.conclusion===file.conclusion&&prev.next===file.next)file.reviewed=true;
    if(p.op==='analyse'){
      if(!canAnalyse)return fail(403,'The AI review is unavailable. Save your practice notes instead.');
      if(!uuid(p.runId)||!(input.words.trim()||input.observations.trim()))return fail(400,'Add what you saw or heard first.');
    }
    // The server alone writes review history. All writes use a verified user
    // ID, a validated case ID and the last-seen version, never a client owner.
    async function save(value,version){
      const row={updated:value.updated,summary:summary(value),body:value};
      const path=version?key+'&updated=eq.'+version+'&select=id':'bil_command_cases?on_conflict=user_id,id&select=id';
      const result=await serviceRequest(path,{method:version?'PATCH':'POST',
        headers:{Prefer:(version?'':'resolution=ignore-duplicates,')+'return=representation'},
        body:JSON.stringify(version?row:{...row,id,user_id:uid})});
      return result?.length===1;
    }
    if(!await save(file,p.version))return conflict();
    if(p.op!=='analyse')return ok({file});
    try{
      if(!await rpc('claim',{p_user:uid,p_run:p.runId}))
        return ok({file,warning:'Notes saved. This request has already run or the daily review allowance is used up.'});
      await recordUsage(access,'analysis_requested','profiler');
      const result=await review(input);
      const at=Math.max(Date.now(),now+1);
      const updated={...file,updated:at,history:[{...result,at},...file.history].slice(0,8)};
      if(!(await readMember())?.active)return fail(403,'Access has changed. Please sign in again.');
      if(!await save(updated,now))return conflict();
      return ok({file:updated});
    }catch{return ok({file,warning:'Your notes are saved. The AI review could not be completed. Please try again later.'});}
  }catch{return fail(503,'The practice library is unavailable. Keep your notes and try again.');}
}
