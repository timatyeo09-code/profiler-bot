(function(){
  const cfg=window.BIL_CONFIG||{};
  const state={client:null,user:null,ready:false};
  const hasConfig=()=>Boolean(cfg.supabaseUrl&&cfg.supabaseAnonKey);
  const caseKey=cfg.localStorageKey||'bil-cases-v2';
  let workspace,workspaceId,opening;
  function matches(){
    const auth=window.BILAuth.state;
    return Boolean(workspaceId && !auth.closed && auth.profile?.id===workspaceId &&
      state.user?.id===workspaceId && state.client===auth.client);
  }
  function refreshControls(){
    for(const id of ['login','signup','logout','push','pull']){
      const button=document.getElementById(id);
      if(button)button.disabled=!(state.ready && state.client) ||
        (['push','pull'].includes(id) && !matches());
    }
  }
  function init(){
    if(!opening)opening=openWorkspace();
    return opening;
  }
  async function openWorkspace(){
    refreshControls();
    workspace=await window.BILAuth.workspace();
    workspaceId=window.BILAuth.state.profile?.id;
    if(!hasConfig())return {mode:'local',message:'Cloud connection is not configured.'};
    // The optional prototype may sync only to the verified portal's own project.
    const client=window.BILAuth.state.client;
    if(!client || client.supabaseUrl?.replace(/\/$/,'')!==cfg.supabaseUrl.replace(/\/$/,'')){
      throw new Error('Cloud sync requires the portal’s verified project.');
    }
    state.client=client;
    const {data,error}=await client.auth.getSession();
    if(error)throw error;
    state.user=data.session?.user||null;
    state.ready=true;
    refreshControls();
    client.auth.onAuthStateChange((_event,session)=>{
      state.user=session?.user||null;
      refreshControls();
      window.dispatchEvent(new CustomEvent('bil-auth-change',{detail:{user:state.user}}));
    });
    return {mode:'cloud',user:state.user};
  }
  async function signIn(email,password){if(!state.client)await init();if(!state.client)throw new Error('Cloud is not configured.');const {data,error}=await state.client.auth.signInWithPassword({email,password});if(error)throw error;state.user=data.user;return data;}
  async function signUp(email,password,fullName){if(!state.client)await init();if(!state.client)throw new Error('Cloud is not configured.');const {data,error}=await state.client.auth.signUp({email,password,options:{data:{full_name:fullName||''}}});if(error)throw error;return data;}
  async function signOut(){if(!state.client)return;await window.BILAuth.signOut();}
  function readCases(){
    const cases=JSON.parse(workspace.getItem(caseKey)||'[]');
    if(!Array.isArray(cases))throw new Error('Unexpected case data.');
    return cases;
  }
  function localCases(){
    if(!workspace)return [];
    try{return readCases();}catch{return [];}
  }
  function requireMatch(){
    if(!matches())throw new Error('Sign in to the same portal account before syncing.');
  }
  function setLocalCases(cases){
    requireMatch();
    if(!Array.isArray(cases))throw new Error('Unexpected case data.');
    workspace.setItem(caseKey,JSON.stringify(cases));
  }
  async function syncClient(){
    await init();
    requireMatch();
    // Pin the checked token for this transfer. Session changes cannot retarget it.
    const {Authorization}=await window.BILAuth.authHeaders();
    requireMatch();
    if(!Authorization)throw new Error('Sign in before syncing.');
    const token=Authorization.slice('Bearer '.length);
    return window.supabase.createClient(cfg.supabaseUrl,cfg.supabaseAnonKey,{accessToken:async()=>token});
  }
  async function pushCases(){
    const client=await syncClient();
    requireMatch();
    const cases=readCases();
    const rows=cases.map(c=>({external_id:c.id||c.ref,reference:c.ref||'',case_type:c.type||'',subject_reference:c.initials||'',status:c.status||'Open',risk_level:c.risk||'Not assessed',assigned_practitioner:c.practitioner||'',review_date:c.review||null,payload:c,updated_at:new Date(c.updated||Date.now()).toISOString()}));
    if(!rows.length)return {count:0};
    const {error}=await client.from('cases').upsert(rows,{onConflict:'external_id'});
    if(error)throw error;
    await logAudit(client,'sync_push',{count:rows.length});
    return {count:rows.length};
  }
  async function pullCases(){
    const client=await syncClient();
    requireMatch();
    const {data,error}=await client.from('cases').select('payload,updated_at').order('updated_at',{ascending:false});
    if(error)throw error;
    if(!Array.isArray(data))throw new Error('Cloud cases are unavailable.');
    const remote=data.map(r=>r.payload).filter(Boolean);
    setLocalCases(remote);
    await logAudit(client,'sync_pull',{count:remote.length});
    return {count:remote.length};
  }
  async function logAudit(client,action,details){
    requireMatch();
    await client.from('audit_log').insert({action,details,user_id:workspaceId});
  }
  window.BILCloud={init,signIn,signUp,signOut,pushCases,pullCases,localCases,setLocalCases,hasConfig,state};
})();
