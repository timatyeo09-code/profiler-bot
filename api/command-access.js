import { requireOwner,serviceRequest } from './_usage.js';
import { requestAllowed,normalEmail,generateCode,codeDigest,emailDigest,uuid,rpc,soleOwner } from './_command.js';

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  const fail=(status,error)=>res.status(status).json({error});
  try {
    const access=await requireOwner(req,res);
    if(!access)return;
    const owner=access.user.id;
    if(!soleOwner(owner))return fail(403,'Code management requires one designated Suite owner.');
    if(!requestAllowed(req,res))return;
    if(req.method==='GET'){
      const rows=await serviceRequest('bil_command_invites?issued_by=eq.'+encodeURIComponent(owner)+
        '&select=id,email,created_at,expires_at,redeemed_at,revoked_at&order=created_at.desc');
      const invites=rows.map(({id,email,created_at,expires_at,redeemed_at,revoked_at})=>({
        id,email,created_at,expires_at,redeemed_at,
        status:revoked_at?'revoked':redeemed_at?'active':Date.parse(expires_at)<=Date.now()?'expired':'pending'
      }));
      return res.status(200).json({invites});
    }
    const {op,id}=req.body;
    if(op==='issue'){
      const email=normalEmail(req.body.email);
      if(email.length>254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return fail(400,'Enter their Suite sign-in email.');
      if(email===normalEmail(access.user.email))return fail(400,'Your owner account already has access.');
      const [local,domain]=email.split('@');
      const masked=local[0]+'•••'+(local.length>2?local.slice(-1):'')+'@'+domain;
      const code=generateCode();
      const expiry=await rpc('issue',{p_owner:owner,p_email_digest:emailDigest(email),p_email:masked,p_code_digest:codeDigest(code)});
      if(!expiry)return fail(409,'This member already has access. Revoke their existing access before issuing another code.');
      return res.status(200).json({code:code.match(/.{4}/g).join('-'),expires_at:expiry});
    }
    if(op==='revoke' && uuid(id)){
      if(!await rpc('revoke',{p_owner:owner,p_id:id}))return fail(409,'This code is no longer available. Refresh and check the list.');
      return res.status(200).json({ok:true});
    }
    return fail(400,'Choose a valid access action.');
  }catch{return fail(503,'Member codes are temporarily unavailable. Refresh before trying again.');}
}
