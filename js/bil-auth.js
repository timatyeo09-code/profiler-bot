(function () {
  // Email settings may return a recovery link to the site root or login.
  // Hand these callbacks to the isolated form before normal session detection.
  const recoveryPending = (()=>{
    if (!['https://suite.behaviouralintelligencelab.com','https://profiler-bot.vercel.app'].includes(location.origin)) return false;
    const hash=new URLSearchParams(location.hash.slice(1)), query=new URLSearchParams(location.search);
    const raw=hash.get('type')==='recovery'?hash:query.get('type')==='recovery'?query:null;
    if(!raw)return false;
    const callback=new URLSearchParams({type:'recovery'});
    for(const field of ['access_token','token_hash','error','error_code']){
      if(raw===query&&field==='access_token')continue;
      if(raw.getAll(field).length>1){callback.set('error','ambiguous');break}
      if(raw.get(field))callback.set(field,raw.get(field));
    }
    history.replaceState(null,'',location.pathname);
    location.replace('/reset-password.html#'+callback);
    return true;
  })();
  const state = { enabled: false, client: null, session: null, profile: null, ready: null };
  // Public browsing never grants access to account data or the AI APIs.
  const publicPaths = new Set([
    '/', '/index.html', '/active-support.html', '/cases.html', '/dashboard.html',
    '/profiler.html', '/video.html', '/evidence-network.html', '/observation.html', '/facial-training.html', '/conversation-review.html', '/next-session.html', '/government-demo.html', '/governance.html', '/guided-demo.html',
    '/product-brief.html', '/cloud.html', '/admin.html', '/marac-assurance.html'
  ]);
  const publicPage = publicPaths.has(location.pathname);

  function loadSupabaseSdk() {
    if (window.supabase) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.1/dist/umd/supabase.js';
      script.integrity = 'sha384-FwcSWLQVADltHPNUvAcFYVAWQOxfo21+ooyn1d4/w2k41CctUzs4Fn9o3nO11RE7';
      script.crossOrigin = 'anonymous';
      script.onload = resolve;
      script.onerror = () => reject(new Error('The secure sign-in service could not be loaded.'));
      document.head.appendChild(script);
    });
  }

  async function configuration() {
    const response = await fetch('/api/auth-config', { cache: 'no-store' });
    if (!response.ok) throw new Error('The BIL access configuration could not be loaded.');
    return response.json();
  }

  function nextUrl() {
    return `${location.pathname}${location.search}${location.hash}`;
  }

  async function init(options = {}) {
    if (recoveryPending) return new Promise(()=>{});
    if (state.ready) return state.ready;
    const requireAuth = options.requireAuth ?? !publicPage;
    state.ready = (async () => {
      const config = await configuration();
      state.enabled = Boolean(config.enabled);
      if (!state.enabled) {
        if (requireAuth) throw new Error('Secure account access is unavailable. Please try again later.');
        return { mode: 'legacy', tier: 'demo' };
      }

      await loadSupabaseSdk();
      state.client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
      });
      const result = await state.client.auth.getSession();
      if (result.error) throw result.error;
      state.session = result.data.session;
      const initialId = state.session?.user?.id;
      // A different account or sign-out in another tab must evict open views.
      if (!location.pathname.endsWith('/login.html')) {
        state.client.auth.onAuthStateChange((event, session) => {
          if (event === 'INITIAL_SESSION' || session?.user?.id === initialId) return;
          if (!initialId && !session) return;
          resetView();
        });
      }
      if (initialId) clearPractice();

      if (!state.session && requireAuth) {
        location.replace(`/login.html?next=${encodeURIComponent(nextUrl())}`);
        return new Promise(() => {});
      }
      if (!state.session) return { mode: 'anonymous' };

      const me = await fetch('/api/me', {
        headers: { Authorization: `Bearer ${state.session.access_token}` },
        cache: 'no-store'
      });
      const data = await me.json().catch(() => ({}));
      if (!me.ok) {
        if (me.status === 401 || me.status === 403) await state.client.auth.signOut({ scope: 'local' });
        throw new Error(data.error || 'Your BIL account could not be verified.');
      }
      if (!data.profile?.id || data.profile.id !== initialId || data.user?.id !== initialId) {
        throw new Error('Account verification failed. Please sign in again.');
      }
      state.profile = data.profile;
      state.isOwner = data.is_owner === true;
      state.usageEnabled = data.usage_enabled === true;
      if (window.self === window.top && state.isOwner && !location.pathname.endsWith('/owner.html')) {
        const link=document.createElement('a');
        link.href='/owner.html';link.textContent='Owner dashboard';
        link.style.cssText='position:fixed;bottom:16px;right:16px;z-index:9999;padding:10px 16px;background:#f5a524;color:#15100a;border-radius:10px;font:600 14px system-ui;text-decoration:none';
        document.body.appendChild(link);
      }
      if(window.self === window.top && state.usageEnabled && !location.pathname.endsWith('/login.html')) {
        const notice=document.createElement('p');
        notice.textContent='BIL records account access, tool openings and AI request counts for service oversight. Case notes and AI content are not included in usage reports.';
        notice.style.cssText='padding:10px 16px;margin:0;font:12px/1.5 system-ui;background:#142032;color:#c7d2e0';
        document.body.prepend(notice);
      }
      document.documentElement.dataset.bilTier = data.tier;
      document.documentElement.dataset.bilRole = data.profile?.role || '';
      window.dispatchEvent(new CustomEvent('bil-access-ready', { detail: data }));
      return data;
    })().catch(error => {
      if (!publicPage || requireAuth) throw error;
      // A sign-in outage must not blank the public tools or expose account data.
      state.session = null;
      state.profile = null;
      state.isOwner = false;
      state.usageEnabled = false;
      return { mode: 'anonymous', accountUnavailable: true };
    });
    return state.ready;
  }

  async function authHeaders() {
    await init();
    if (!state.session) {
      if (publicPage || state.enabled) throw new Error('Sign in to use AI and account features.');
      return {};
    }
    const current = await state.client.auth.getSession();
    if (current.error) throw current.error;
    if (current.data.session?.user?.id !== state.profile?.id) {
      resetView();
      throw new Error('Your session changed. Open the portal again.');
    }
    state.session = current.data.session;
    if (!state.session) throw new Error('Your session has expired. Sign in again.');
    return { Authorization: `Bearer ${state.session.access_token}` };
  }

  async function signOut() {
    if (state.client) {
      const { error } = await state.client.auth.signOut({ scope: 'local' });
      if (error) throw error;
    }
    clearPractice();
    location.replace('/login.html');
  }

  async function trackTool(module) {
    try {
      await init();
      if(!state.usageEnabled||!state.session)return;
      // Self-reported navigation only, not a tamper-proof audit or duration measurement.
      const headers=await authHeaders();
      await fetch('/api/usage',{method:'POST',headers:{'Content-Type':'application/json',...headers},
        body:JSON.stringify({module,id:crypto.randomUUID()})});
    }catch{/* Navigation remains available if reporting is temporarily unavailable. */}
  }

  const practicePrefix = 'bil:practice:';
  function clearPractice() {
    try {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(practicePrefix)) sessionStorage.removeItem(key);
      }
    } catch { /* Browser storage may be disabled. */ }
  }
  function resetView() {
    if (state.closed) return;
    state.closed = true;
    state.session = state.profile = null;
    state.isOwner = state.usageEnabled = false;
    clearPractice();
    document.documentElement.style.visibility = 'hidden';
    location.replace('/login.html');
  }

  // Prevent old pages resurfacing after logout via Back/Forward cache.
  window.addEventListener('pageshow', event => {
    if (event.persisted) {
      document.documentElement.style.visibility = 'hidden';
      location.reload();
    }
  });

  // Bind each view once. A subsequent sign-in must never retarget an old
  // draft. Unassigned legacy keys stay untouched until ownership is resolved.
  function workspaceStorage() {
    if (!state.storage) throw new Error('Workspace is not ready.');
    return state.storage;
  }
  async function workspace() {
    await init();
    if (state.storage) return state.storage;
    const id = state.profile?.id;
    function access(key, op, value) {
      if (state.closed || id !== state.profile?.id) throw new Error('Session changed.');
      if (id) return localStorage[op](key + ':' + id, value);
      return sessionStorage[op](practicePrefix + key, value);
    }
    state.storage = Object.freeze({
      getItem: key => access(key, 'getItem'),
      setItem: (key, value) => access(key, 'setItem', value),
      removeItem: key => access(key, 'removeItem')
    });
    return state.storage;
  }

  window.BILAuth = { workspace, workspaceStorage, init, authHeaders, signOut, trackTool, state };
  if (!location.pathname.endsWith('/login.html') && location.pathname !== '/observation.html') {
    if (!publicPage) document.documentElement.style.visibility = 'hidden';
    init().then(() => {
      document.documentElement.style.visibility = '';
      // Embedded field tools are counted by the portal shell; external pages count themselves.
      const modules={'/':'suite','/index.html':'suite','/cases.html':'cases','/dashboard.html':'dashboard','/profiler.html':'profiler','/video.html':'profiler','/government-demo.html':'government','/governance.html':'governance','/guided-demo.html':'guided','/product-brief.html':'brief','/cloud.html':'cloud','/admin.html':'admin','/owner.html':'owner'};
      if(modules[location.pathname])trackTool(modules[location.pathname]);
    }).catch(error => {
      document.documentElement.style.visibility = '';
      const fallback = document.createElement('main');
      const message = document.createElement('p');
      const link = document.createElement('a');
      message.textContent = 'Secure access is unavailable. Please sign in again.';
      link.href = '/login.html';
      link.textContent = 'Return to sign in';
      fallback.append(message, link);
      document.body.replaceChildren(fallback);
    });
  }
})();
