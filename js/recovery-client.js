// Use the same Auth project as the Suite. This dedicated client never reads,
// persists or refreshes a normal Suite session, or uses a privileged key.
const site='https://suite.behaviouralintelligencelab.com';
const project='https://lgzowigtdsrpzckgauhy.supabase.co';
const redirect=site+'/reset-password.html';
const opts={credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',redirect:'error'};
const invalid=()=>Object.assign(new Error('The link is no longer valid.'),{code:'invalid'});
const safeToken=value=>typeof value==='string' && value.length<=16384 && /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value);
const validId=id=>typeof id==='string'&&/^[a-z0-9-]{1,80}$/i.test(id);
export function readLink({hash,search}){
  const h=new URLSearchParams(hash.slice(1)),q=new URLSearchParams(search);
  const authFields=['type','access_token','token_hash','refresh_token','token','code'];
  if(authFields.some(k=>h.getAll(k).length+q.getAll(k).length>1)||
     (authFields.some(k=>h.has(k))&&authFields.some(k=>q.has(k)))||
     h.has('token')||q.has('token')||h.has('code')||
     (h.has('token_hash')&&(h.has('access_token')||h.has('refresh_token')))||q.has('refresh_token'))return {expired:true};
  if(h.has('error')||h.has('error_code')||q.has('error')||q.has('error_code')||q.has('code')||q.has('access_token'))return {expired:true};
  if(h.get('type')==='recovery'&&safeToken(h.get('access_token')) && h.getAll('access_token').length===1)return {token:h.get('access_token')};
  for(const src of [h,q])if(src.get('type')==='recovery'&&/^[a-z0-9_-]{20,256}$/i.test(src.get('token_hash')||''))return {hash:src.get('token_hash')};
  return hash||q.has('type')||q.has('token_hash')?{expired:true}:{};
}
export function createRecovery(origin,request=fetch){
  let key,token,identity,verifiedFactors=[],confirmed=false,closed=false,deadline=0;
  const assertLive=()=>{if(closed||(deadline&&Date.now()>=deadline))throw invalid()};
  async function init(){
    if(![site,'https://profiler-bot.vercel.app'].includes(origin))throw new Error('Unrecognised site');
    const response=await request('/api/auth-config',{...opts,mode:'same-origin',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw new Error('Configuration unavailable');
    const config=await response.json();
    if(config.enabled!==true||config.supabaseUrl!==project||typeof config.supabaseAnonKey!=='string'||
       !config.supabaseAnonKey||/\s|^sb_secret_/.test(config.supabaseAnonKey))throw new Error('Invalid configuration');
    key=config.supabaseAnonKey;
  }
  async function api(path,method='GET',body){
    assertLive();
    if(!key)throw invalid();
    const headers={apikey:key};
    if(token)headers.Authorization='Bearer '+token;
    if(body)headers['Content-Type']='application/json';
    const response=await request(project+'/auth/v1'+path,{...opts,method,headers,
      signal:AbortSignal.timeout(20000),body:body&&JSON.stringify(body)});
    const data=await response.json().catch(()=>null);
    assertLive();
    if(!response.ok){
      const code=data?.error_code||data?.code;
      // Never display a remote exception, email or token.
      const error=new Error('Request failed');
      error.status=response.status;
      error.code=typeof code==='string'?code:'';
      throw error;
    }
    return data;
  }
  async function send(email){
    if(token||closed||typeof email!=='string'||!email.trim())throw invalid();
    try{
      await api('/recover?redirect_to='+encodeURIComponent(redirect),'POST',{email:email.trim()});
    }catch(e){
      if(!['user_not_found','email_not_confirmed','user_banned'].includes(e.code))throw e;
    }
  }
  async function open(link){
    if(token||closed||link.expired)throw invalid();
    deadline=Date.now()+15*60_000;
    let access=link.token;
    if(link.hash)access=(await api('/verify','POST',{token_hash:link.hash,type:'recovery'}))?.access_token;
    if(!safeToken(access))throw invalid();
    token=access;
    const user=await api('/user');
    if(!validId(user?.id)||!user.email_confirmed_at||typeof user.email!=='string'||!user.email.includes('@'))throw invalid();
    identity=user.id;
    if(user.factors!=null&&!Array.isArray(user.factors))throw invalid();
    const active=(user.factors||[]).filter(f=>f.status==='verified');
    verifiedFactors=active.filter(f=>f.factor_type==='totp'&&validId(f.id)).map(f=>f.id);
    if(active.length&&!verifiedFactors.length)throw Object.assign(invalid(),{code:'factor_required'});
    confirmed=!active.length;
    const at=user.email.lastIndexOf('@');
    return {email:user.email.slice(0,Math.min(at,2))+'•••'+user.email.slice(at),
      factors:verifiedFactors.map((id,i)=>({id,label:'Authenticator '+(i+1)}))};
  }
  async function verify(id,code){
    if(!identity||confirmed||!verifiedFactors.includes(id)||typeof code!=='string'||!/^\d{6}$/.test(code))throw invalid();
    const path='/factors/'+id;
    const challenge=await api(path+'/challenge','POST',{});
    if(!validId(challenge?.id))throw invalid();
    const result=await api(path+'/verify','POST',{challenge_id:challenge.id,code});
    if(!safeToken(result?.access_token))throw invalid();
    token=result.access_token;
    try{
      if((await api('/user'))?.id!==identity)throw invalid();
    }catch{
      dispose();
      throw invalid();
    }
    confirmed=true;
  }
  async function update(password){
    if(!token||!identity||!confirmed||typeof password!=='string'||password.length<8)throw invalid();
    const changed=await api('/user','PUT',{password});
    if(changed?.id!==identity)throw invalid();
    dispose();
  }
  function dispose(){
    const access=token;
    token=identity=undefined;confirmed=false;closed=true;verifiedFactors=[];
    if(access&&key)void request(project+'/auth/v1/logout?scope=local',{...opts,method:'POST',keepalive:true,
      headers:{apikey:key,Authorization:'Bearer '+access}}).catch(()=>{});
    key=undefined;
  }
  return {init,send,open,verify,update,dispose};
}
