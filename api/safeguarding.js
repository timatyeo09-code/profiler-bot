// Isolated staff route. No legacy demo code, owner override, AI, usage event or admin key.
// Every operation is independently authorised and audited by the database under the caller's JWT.
import {browserConfig} from './_auth.js';

const origin='https://suite.behaviouralintelligencelab.com';
const db='https://lgzowigtdsrpzckgauhy.supabase.co';
const operations=new Set(['list','read','audit','create','change','watch','compare']);
const failure=(res,status)=>res.status(status).json({error:'Request unavailable.'});
const uuid=value=>typeof value==='string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);

// The existing audited RPC returns the exact total even on an empty page.
// Request its last permitted page, never a page of identifiable records.
async function compare(service,rpc,res) {
  let first, result;
  for (const filter of ['open','due','closed']) {
    const {status,value}=await rpc(JSON.stringify({p:{op:'list',service,filter,page:1000000}}));
    if (status!==200) return failure(res,status);
    const {identity,stamp,total,cases}=value;
    if (!uuid(identity?.id) || !uuid(identity.serviceId) ||
        !['casework','safeguarding'].includes(identity.purpose) ||
        typeof stamp!=='string' || !/^[0-9a-f]{64}$/.test(stamp) ||
        !Number.isSafeInteger(total) || total<0 || !Array.isArray(cases) || cases.length!==0) {
      return failure(res,503);
    }
    if (!['lead','auditor','practitioner'].includes(identity.role)) return failure(res,403);
    if (!first) {
      if (identity.serviceId!==service) return failure(res,503);
      first=identity;
      result={service,role:identity.role,purpose:identity.purpose,stamp};
      // An assignment count must never be presented as a whole-service figure.
      if (identity.role==='practitioner') return res.status(200).json(result);
    } else if (result.stamp!==stamp || Object.keys(first).length!==Object.keys(identity).length ||
        Object.keys(first).some(key=>first[key]!==identity[key])) {
      return failure(res,409);
    }
    result[filter]=total;
    if (filter==='due' && total>result.open) return failure(res,409);
  }
  return res.status(200).json(result);
}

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
    // A comparison shares one timeout budget across all its register queries.
    const signal=AbortSignal.timeout(12000);
    async function rpc(payload) {
      const response=await fetch(db+'/rest/v1/rpc/bil_safeguarding',{
        method:'POST',headers:{'Content-Type':'application/json',apikey:config.supabaseAnonKey,Authorization:bearer},
        cache:'no-store', redirect:'error',signal,body:payload
      });
      if(!response.ok) return {status:[400,401,403,404,409,413,429].includes(response.status)?response.status:503};
      const value=await response.json();
      if(!value || typeof value!=='object' || Array.isArray(value) || value.error) return {status:503};
      return {status:200,value};
    }
    if (p.op==='compare') {
      if (!Object.hasOwn(p,'op') || !Object.hasOwn(p,'service') ||
          !uuid(p.service) || Object.keys(p).length!==2) return failure(res,400);
      return await compare(p.service,rpc,res);
    }
    const {status,value}=await rpc(body);
    if (status!==200) return failure(res,status);
    return res.status(200).json(value);
  } catch {
    return failure(res,503);
  }
}
