// A staff session belongs to this document alone. Only the server can authorise
// a staff member, service, record or action. No shared training auth state.
let intent='records', staffId;
const endpoint = '/api/safeguarding';
const origin = 'https://lgzowigtdsrpzckgauhy.supabase.co';
const auth = origin + '/auth/v1';
const options = {cache:'no-store', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'};
const idleLimit = 5 * 60_000, absoluteLimit = 45 * 60_000;
const pending = new Set();
let key, token, factor, challenge, service, choices;
let locked = false, active = false, signing = false, selecting = false;
let idleAt, endAt, timer, reloadTimer;

const messages = {
  400:'Check the information entered and try again.',
  401:'Your staff session has ended. Sign in again.',
  403:'Staff access is unavailable. Contact your safeguarding lead.',
  404:'This record is no longer available to you. Check the register.',
  409:'The record has changed. Open the latest version before continuing.',
  503:'The result could not be confirmed. Use your organisation’s reporting procedure.'
};
function failure(status = 503, message) {
  return Object.assign(new Error(message || messages[status]), {status});
}
const present = value => typeof value === 'string' && value.length > 0;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function revoke(access, publicKey) {
  if (!access || !publicKey) return;
  // Only this sign-in. A failed or delayed network request must never keep
  // records on screen, nor should it log users out on other devices.
  void fetch(auth+'/logout?scope=local', {
    ...options, method:'POST', keepalive:true,
    headers:{apikey:publicKey, Authorization:'Bearer '+access}
  }).catch(() => {});
}
function clearSession() {
  disconnect();
  clearTimeout(timer);
  const access = token;
  active = false;
  token = factor = challenge = service = choices = idleAt = endAt = staffId = undefined;
  intent = 'records';
  revoke(access, key);
}
function reloadWhenVisible() {
  clearTimeout(reloadTimer);
  if (!document.hidden) reloadTimer = setTimeout(() => window.location.reload(), 250);
}
export function lock() {
  if (locked) return;
  locked = true;
  // Also release references held by the UI if this lock originated here.
  window.dispatchEvent(new Event('safeguardinglock'));
  // Remove the entire working tree synchronously, including form values.
  document.body.replaceChildren();
  for (const controller of pending) controller.abort();
  clearSession();
  key = undefined;
  reloadWhenVisible();
}
function guard() {
  const now = Date.now();
  if (now >= idleAt || now >= endAt || (active && document.hidden)) lock();
  if (locked) throw failure(401);
}
function touch() {
  const now = Date.now();
  if (now >= idleAt || now >= endAt) return lock();
  endAt ??= now + absoluteLimit;
  idleAt = now + idleLimit;
  clearTimeout(timer);
  timer = setTimeout(lock, Math.min(idleAt, endAt) - now);
}
if (typeof window !== 'undefined') {
  for (const name of ['keydown','pointerdown','wheel','input','touchstart']) {
    window.addEventListener(name, event => {
      if (token && event.isTrusted && !document.hidden) touch();
    }, {capture:true, passive:true});
  }
  // Switching to an authenticator before verification is expected. As soon
  // as access is granted, leaving the tab locks the register.
  document.addEventListener('visibilitychange', () => {
    if (active && document.hidden) lock();
    else if (locked) reloadWhenVisible();
  });
  window.addEventListener('popstate', lock);
  window.addEventListener('pagehide', () => { lock(); clearTimeout(reloadTimer); });
  window.addEventListener('pageshow', event => {
    if (event.persisted) { lock(); reloadWhenVisible(); }
  });
}

async function json(url, init, authError) {
  guard();
  const controller = new AbortController();
  pending.add(controller);
  const timeout = setTimeout(() => controller.abort(), 25_000);
  try {
    let response, data;
    try {
      response = await fetch(url, {...options, ...init, signal:controller.signal});
      if (response.ok) data = await response.json();
    } catch {
      guard();
      throw failure();
    }
    guard();
    if (controller.signal.aborted) throw failure();
    if (!response.ok || !object(data) || data.error) {
      const status = response.status;
      if (authError && [400,401,403,422].includes(status)) throw failure(400, authError);
      if (active && (status === 401 || status === 403)) {
        if (window.history && !locked) window.history.replaceState(null,'',intent==='manage'?'#manage-denied':'#denied');
        lock();
      }
      if (status === 413) throw failure(400, 'This entry is too long. Shorten it and try again.');
      throw failure([400,401,403,404,409].includes(status) ? status : 503);
    }
    return data;
  } finally {
    clearTimeout(timeout);
    pending.delete(controller);
  }
}

export async function availability() {
  if (signing || token) throw failure(400);
  key = undefined;
  const config = await json(endpoint, {method:'GET', mode:'same-origin'});
  guard();
  if (config.enabled === false) return {enabled:false};
  if (config.enabled !== true || config.supabaseUrl !== origin ||
      !present(config.supabaseAnonKey) || /\s|^sb_secret_/.test(config.supabaseAnonKey)) throw failure();
  key = config.supabaseAnonKey;
  return {enabled:true};
}
function authPost(path, body, error) {
  const headers = {apikey:key, 'Content-Type':'application/json'};
  if (token) headers.Authorization = 'Bearer '+token;
  return json(auth+path, {method:'POST', headers, body:JSON.stringify(body)}, error);
}
const codeError = 'Verification failed. Check the current six-digit code or cancel and sign in again.';
async function startChallenge() {
  const result = await authPost('/factors/'+factor+'/challenge', {}, codeError);
  guard();
  if (!present(result.id)) throw failure();
  challenge = result.id;
}
export async function signIn(email, password, mode='records') {
  if (!['records','manage','setup'].includes(mode)) throw failure(400);
  guard();
  if (!key || token || signing || !present(email) || !present(password)) throw failure(400);
  signing = true;
  try {
    const {access_token, user} = await authPost('/token?grant_type=password', {email,password},
      'Sign-in failed. Check your staff email and password.');
    guard();
    if (!present(access_token)) throw failure();
    token = access_token;
    intent = mode;
    staffId = user?.id;
    touch();
    factor = Array.isArray(user?.factors) && user.factors.find(f =>
      f?.factor_type === 'totp' && f.status === 'verified')?.id;
    if (!present(factor) || !/^[a-zA-Z0-9_-]+$/.test(factor)) {
      if (mode !== 'setup') throw failure(403, 'Set up two-step sign-in first. If you have lost your authenticator, contact your administrator.');
      if (!user?.email_confirmed_at || !present(staffId)) throw failure(403, 'Verify your work email before setting up your authenticator.');
      // This is only reached from an explicit setup form, never a normal sign-in.
      // Existing factors are never removed or replaced here.
      const pendingFactor = await authPost('/factors', {
        factor_type:'totp', issuer:'BIL Professional Suite'
      },'Setup unavailable. Contact your administrator before trying again.');
      guard();
      if (!/^[a-zA-Z0-9_-]+$/.test(pendingFactor.id||'') ||
          !/^[A-Z2-7]{16,128}={0,6}$/.test(pendingFactor.totp?.secret||'')) throw failure();
      factor=pendingFactor.id;
      return {challenge:true,setupKey:pendingFactor.totp.secret};

    }
    await startChallenge();
    guard();
    return {challenge:true};
  } catch (error) {
    clearSession();
    throw error;
  } finally { signing = false; }
}
export async function verify(code) {
  guard();
  if (!token || !factor || active || signing || typeof code !== 'string' || !/^\d{6}$/.test(code)) {
    throw failure(400, codeError);
  }
  signing = true;
  try {
    if (!challenge) await startChallenge();
    const challenge_id = challenge;
    challenge = undefined; // Failed or uncertain attempts need a fresh challenge.
    const {access_token} = await authPost('/factors/'+factor+'/verify', {challenge_id,code}, codeError);
    guard();
    if (!present(access_token)) throw failure();
    token = access_token;
    factor = undefined;
    active = true;
    guard();
    if (intent==='setup') {
      if (!present(staffId)) throw failure(403);
      return {enrolled:true,userId:staffId};
    }
    if (intent==='manage') return await manage({action:'overview'});
    return await request('list');
  } catch (error) {
    if (active) lock();
    throw error;
  } finally { signing = false; }
}

export async function manage(payload) {
  guard();
  if (!active || intent!=='manage') throw failure(401);
  try {
    return await json('/api/live-admin',{
      method:'POST',mode:'same-origin',referrerPolicy:'strict-origin',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({...payload,op:'admin'})
    });
  } catch(e) {
    if (e.status===400) throw failure(400,'Check the details. New users need a verified email, matching Suite user ID and an authenticator. They cannot belong to another organisation.');
    if (e.status===409) throw failure(409,'The details conflict with an existing account or service. Refresh the list before continuing.');
    if (e.status===503) throw failure(503,'Could not confirm the result. Refresh and check the list before trying again.');
    throw e;
  }
}

function post(body) {
  // Keep the POST's Origin for the API's exact-origin check. Never forward
  // the page path and never let these requests reach a different origin.
  return json(endpoint, {
    method:'POST', mode:'same-origin', referrerPolicy:'strict-origin', body:JSON.stringify(body),
    headers:{'Content-Type':'application/json', Authorization:'Bearer '+token}
  });
}
function bindService(data, expected) {
  if (!expected && Array.isArray(data.services) && data.services.length &&
      data.services.every(s => present(s?.id))) {
    choices = new Set(data.services.map(s => s.id));
    return;
  }
  const id = data.identity?.serviceId;
  if (!present(id) || (expected && expected !== id) || (choices && !choices.has(id))) {
    lock();
    throw failure(403);
  }
  service = id;
  choices = undefined;
}
async function loadHistory(record) {
  // Keep the first snapshot. Never merge a different record or a newer version
  // into an open correction, review or other action.
  const pages = [];
  let current = record, upper = Infinity;
  while (true) {
    if (current?.id !== record.id || current?.version !== record.version) throw failure(409);
    if (!Array.isArray(current.events)) throw failure();
    pages.push(current.events);
    const cursor = current.before;
    if (cursor == null) break;
    if (!present(record.id) || !Number.isSafeInteger(record.version) ||
        !Number.isSafeInteger(cursor) || cursor <= 0 || cursor >= upper) throw failure();
    upper = cursor;
    current = (await post({op:'read', id:record.id, before:cursor, service})).record;
    guard();
  }
  record.events = pages.reverse().flat();
  record.before = null;
}
export async function request(op, params = {}) {
  guard();
  if (!active || intent!=='records') throw failure(401);
  if (!object(params) || !['list','read','create','change','audit','watch'].includes(op) ||
      'op' in params || 'toJSON' in params || selecting ||
      (!service && op !== 'list') || (service && 'service' in params && params.service !== service) ||
      (choices && !choices.has(params.service))) throw failure(400);
  const target = service || params.service;
  selecting = !service;
  try {
    const data = await post({op,...params,...(target ? {service:target} : {})});
    guard();
    if (op === 'list') bindService(data, target);
    if (data.record) {
      if (params.id && data.record.id !== params.id) throw failure(409);
      await loadHistory(data.record);
      guard();
    }
    return data;
  } finally { selecting = false; }
}

// Supabase Realtime v1 private broadcast. A hint has no case content and is
// never treated as a read. The caller re-checks the authorised view by HTTPS.
let channel, reconnect, heartbeat, hintTimer, joinTimer;
function disconnect() {
  clearTimeout(reconnect);
  clearTimeout(hintTimer);
  clearTimeout(joinTimer);
  clearInterval(heartbeat);
  const socket=channel;
  channel=undefined;
  if (socket) {
    socket.onopen=socket.onclose=socket.onmessage=socket.onerror=null;
    socket.close();
  }
}
export function subscribe(changed) {
  if (channel || !active || locked || !service || intent!=='records' ||
      typeof WebSocket==='undefined' || !/^[a-f0-9-]{36}$/i.test(staffId)) return;
  const topic='realtime:bil-live:'+staffId;
  let n=1, ready=false, seen=Date.now(), socket;
  const retry=()=>{
    disconnect();
    if (active && !locked) reconnect=setTimeout(()=>subscribe(changed),15000);
  };
  try {
    socket=channel=new WebSocket(origin.replace('https:','wss:')+'/realtime/v1/websocket?vsn=1.0.0&apikey='+encodeURIComponent(key));
    joinTimer=setTimeout(retry,12000);
  } catch { retry(); return; }
  socket.onopen=()=>{
    if (channel!==socket || !active || locked) return;
    socket.send(JSON.stringify({
      topic,event:'phx_join',ref:'1',join_ref:'1',
      payload:{access_token:token,config:{private:true,broadcast:{ack:false,self:false},presence:{enabled:false},postgres_changes:[]}}
    }));
    heartbeat=setInterval(()=>{
      if (socket.readyState!==1 || Date.now()-seen>60000) return retry();
      socket.send(JSON.stringify({topic:'phoenix',event:'heartbeat',payload:{},ref:String(++n)}));
    },25000);
  };
  socket.onmessage=({data})=>{
    if (channel!==socket || locked || !active || typeof data!=='string' || data.length>4096) return;
    let m;
    try {m=JSON.parse(data)} catch {return}
    if (!m || (m.topic!==topic && m.topic!=='phoenix')) return;
    seen=Date.now();
    if (m.topic!==topic) return;
    if (['phx_error','phx_close'].includes(m.event)) return retry();
    if (m.event==='phx_reply' && m.ref==='1') {
      if (m.payload?.status!=='ok') return retry();
      clearTimeout(joinTimer);
      ready=true;
    } else if (ready && m.event==='broadcast' && m.payload?.event==='refresh') {
      clearTimeout(hintTimer);
      hintTimer=setTimeout(()=>{if (active && !locked) changed()},120);
    }
  };
  socket.onclose=socket.onerror=retry;
}

// Counts only. This is available during service selection, never in a bound
// register. Each request reuses the verified caller's existing staff session.
export async function compareServices() {
  guard();
  if (!active || intent!=='records') throw failure(401);
  if (service || !choices || choices.size<2 || selecting) throw failure(400);
  selecting=true;
  const ids=[...choices], rows=[];
  try {
    // Process at most three services concurrently, keeping the register locked
    // until all requests in the current group have settled.
    for (let i=0;i<ids.length;i+=3) {
      guard();
      const batch=await Promise.allSettled(ids.slice(i,i+3).map(async id=>{
        const result=await post({op:'compare',service:id});
        guard();
        const {service:matched,role,purpose,stamp,open,due,closed}=result;
        if (id!==matched || !['casework','safeguarding'].includes(purpose) ||
            !['lead','auditor','practitioner'].includes(role) || !/^[a-f0-9]{64}$/.test(stamp)) throw failure();
        if (role==='practitioner') return {service:id,role,purpose};
        if (![open,due,closed].every(n=>Number.isSafeInteger(n)&&n>=0) || due>open) throw failure();
        return {service:id,role,purpose,open,due,closed};
      }));
      guard();
      for (const item of batch) {
        if (item.status==='rejected') throw item.reason;
        rows.push(item.value);
      }
    }
    return rows;
  } finally { selecting=false; }
}

