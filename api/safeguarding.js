// Isolated staff route. No legacy demo code, owner override, AI, usage event or admin key.
// Every operation is independently authorised and audited by the database under the caller's JWT.
import {browserConfig} from './_auth.js';

const origin='https://suite.behaviouralintelligencelab.com';
const db='https://lgzowigtdsrpzckgauhy.supabase.co';
const operations=new Set(['list','read','audit','create','change','watch']);
const failure=(res,status)=>res.status(status).json({error:'Request unavailable.'});

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store, max-age=0');
  res.setHeader('Pragma','no-cache');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Vary','Authorization, Origin');
  const config=browserConfig();
  const enabled=process.env.VERCEL_ENV==='production' &&
    process.env.BIL_SAFEGUARDING_ENABLED==='true' && req.headers.host===new URL(origin).host &&
    config.enabled && config.supabaseUrl===db;
  if(req.method==='GET') return res.status(200).json(enabled ? config : {enabled:false});
  if(req.method!=='POST'){
    res.setHeader('Allow','GET, POST');
    return failure(res,405);
  }
  if(!enabled) return failure(res,403);
  if(req.headers.origin!==origin || (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site']!=='same-origin')) return failure(res,403);
  if(req.url?.includes('?') || !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')) return failure(res,400);
  const bearer=req.headers.authorization;
  if(typeof bearer!=='string' || !/^Bearer [\w-]+\.[\w-]+\.[\w-]+$/i.test(bearer) || bearer.length>16384) return failure(res,401);
  try {
    const p=req.body;
    if(!p || typeof p!=='object' || Array.isArray(p) || !operations.has(p.op)) return failure(res,400);
    const body=JSON.stringify({p});
    if(Buffer.byteLength(body)>120000) return failure(res,413);
    const response=await fetch(db+'/rest/v1/rpc/bil_safeguarding',{
      method:'POST',headers:{'Content-Type':'application/json',apikey:config.supabaseAnonKey,Authorization:bearer},
      cache:'no-store', redirect:'error',signal:AbortSignal.timeout(12000),body
    });
    if(!response.ok) return failure(res,[400,401,403,404,409,413,429].includes(response.status)?response.status:503);
    const value=await response.json();
    if(!value || typeof value!=='object' || Array.isArray(value)) return failure(res,503);
    return res.status(200).json(value);
  } catch {
    return failure(res,503);
  }
}
