import { createHash, randomInt } from 'node:crypto';
import { isOwner, serviceRequest } from './_usage.js';

export const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v);
export const digest = text => createHash('sha256').update(text).digest('hex');
export const normalEmail = v => typeof v === 'string' ? v.trim().toLowerCase() : '';
export const emailDigest = email => digest('bil-command-email:' + email);
export const codeDigest = code => digest('bil-command-code:' + code);
export const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const generateCode = () => Array.from({length:16}, () => alphabet[randomInt(alphabet.length)]).join('');
export const rpc = (fn,payload) => serviceRequest('rpc/bil_command_'+fn, {method:'POST',body:JSON.stringify(payload)});

// Do not silently turn a future multi-owner reporting list into multiple issuers.
export function soleOwner(id) {
  const owners=new Set((process.env.BIL_OWNER_USER_IDS||'').split(',').map(v=>v.trim()).filter(Boolean));
  return owners.size===1 && isOwner(id);
}

export function requestAllowed(req,res) {
  if(!['GET','POST'].includes(req.method)) {
    res.setHeader('Allow','GET, POST');
    res.status(405).json({error:'Use GET or POST.'}); return false;
  }
  if(req.method==='GET')return true;
  const h=req.headers;
  let sameOrigin=!h.origin;
  try { if(h.origin) sameOrigin=new URL(h.origin).origin==='https://'+h.host; } catch { sameOrigin=false; }
  if(!sameOrigin || h['x-bil']!=='1' || !/^application\/json(?:;|$)/i.test(h['content-type']||'')) {
    res.status(403).json({error:'Open this tool in the BIL Professional Suite.'}); return false;
  }
  if(!req.body || typeof req.body!=='object' || Array.isArray(req.body) || JSON.stringify(req.body).length>65000){
    res.status(400).json({error:'Please check the submitted details and try again.'}); return false;
  }
  return true;
}
