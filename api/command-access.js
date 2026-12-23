import { requireOwner, serviceRequest } from './_usage.js';
import { requestAllowed, uuid, rpc, soleOwner } from './_command.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  const fail=(status,error)=>res.status(status).json({error});
  try {
    const access=await requireOwner(req,res);
    if(!access)return;
    const owner=access.user.id;
    if(!soleOwner(owner))return fail(403,'Only the designated Suite owner can manage access.');
    if(!requestAllowed(req,res))return;
    if(req.method==='GET'){
      if(req.query?.summary==='count'){
        const pending=await serviceRequest('bil_command_requests?select=id&status=eq.pending');
        return res.status(200).json({pending:pending.length});
      }
      const rows=await serviceRequest('bil_command_requests?select=id,email,name,status,source,created_at,decided_at&order=created_at.desc');
      const requests=rows.map(({id,email,name,status,source,created_at,decided_at})=>({id,email,name,status,source,created_at,decided_at}));
      requests.sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending'));
      return res.status(200).json({requests});
    }
    const {op,id}=req.body;
    if(!['approve','decline','revoke'].includes(op)||!uuid(id))return fail(400,'Choose a valid request and action.');
    if(!await rpc('decide',{p_owner:owner,p_id:id,p_op:op}))return fail(409,'This request has already changed. Refresh the list.');
    return res.status(200).json({ok:true});
  }catch{return fail(503,'Member approvals are temporarily unavailable. Refresh before trying again.');}
}
