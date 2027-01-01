// Management only. Case contents never pass through this endpoint.
// The database rechecks the verified session and allocation on each operation.
import {authenticate, browserConfig} from './_auth.js';
import {isOwner} from './_usage.js';

const host='suite.behaviouralintelligencelab.com';
const db='https://lgzowigtdsrpzckgauhy.supabase.co';
const actions={
  overview:[], grant:['organisation','userId','name','email'],
  organisationStatus:['orgId','enabled'],
  createService:['name','nation','scope','purpose','route','approvalRef'],
  serviceStatus:['service','enabled'], setStaff:['service','userId','name','email','role'],
  removeStaff:['service','userId']
};
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Vary','Authorization, Origin');
  const deny=status=>res.status(status).json({error:'Management request unavailable.'});
  if(req.method!=='POST'){res.setHeader('Allow','POST');return deny(405)}
  const cfg=browserConfig(), key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(process.env.VERCEL_ENV!=='production'||process.env.BIL_SAFEGUARDING_ENABLED!=='true'||
    !key||!cfg.enabled||cfg.supabaseUrl!==db||req.headers.host!==host||
    req.headers.origin!=='https://'+host|| (req.headers['sec-fetch-site']&&req.headers['sec-fetch-site']!=='same-origin'))return deny(403);
  if(req.url?.includes('?')||!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return deny(400);
  if(!/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(req.headers.authorization||'')||req.headers.authorization.length>16384)return deny(401);
  const p=req.body;
  if(!p||p.op!=='admin'||typeof p.action!=='string'||!Object.hasOwn(actions,p.action))return deny(400);
  const allowed=['op','action',...actions[p.action]];
  if(Object.keys(p).length!==allowed.length||!allowed.every(k=>Object.hasOwn(p,k)&&typeof p[k]===(k==='enabled'?'boolean':'string'))||
    Buffer.byteLength(JSON.stringify(p))>16000)return deny(400);
  try{
    // Get the identity from Supabase Auth *before* reading the session ID.
    const user=await authenticate(req);
    if(user.error||user.mode!=='authenticated')return deny(user.status===503?503:401);
    const claims=JSON.parse(Buffer.from(user.token.split('.')[1],'base64url').toString('utf8'));
    if(claims.aal!=='aal2'||claims.role!=='authenticated'||!uuid.test(claims.session_id)||
       !uuid.test(user.user.id)||claims.sub!==user.user.id)return deny(403);
    const owner=isOwner(user.user.id);
    if(p.action!=='overview'&&owner!==['grant','organisationStatus'].includes(p.action))return deny(403);
    // Do not allow the platform owner to be made a client lead or team member.
    if(p.userId&&(!uuid.test(p.userId)||isOwner(p.userId.toLowerCase())))return deny(400);
    const response=await fetch(db+'/rest/v1/rpc/bil_live_admin',{
      method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
      body:JSON.stringify({p_actor:user.user.id,p_session:claims.session_id,p_owner:owner,p})
    });
    if(!response.ok)return deny([400,403,409].includes(response.status)?response.status:503);
    const data=await response.json();
    if(data?.owner!==owner||!Array.isArray(owner?data.organisations:data.services))return deny(503);
    return res.status(200).json(data);
  }catch{return deny(503)}
}
