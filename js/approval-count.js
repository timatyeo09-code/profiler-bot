(async function () {
  const link = document.getElementById('codeLink');
  if (!link || !window.BILAuth) return;
  try {
    const data = await window.BILAuth.init();
    if (data?.is_owner !== true) return;
    async function refresh() {
      if (document.hidden) return;
      try {
        const headers = await window.BILAuth.authHeaders();
        if (!headers.Authorization) return;
        const reply = await fetch('/api/command-access?summary=count', {
          headers, cache:'no-store', redirect:'error'
        });
        if (!reply.ok) return;
        const {pending} = await reply.json();
        if (!Number.isSafeInteger(pending) || pending < 0) return;
        link.textContent = 'Member approvals' + (pending ? ' (' + pending + ')' : '');
        link.setAttribute('aria-label', 'Member approvals, ' + pending + ' pending');
      } catch { /* The link works without the count. */ }
    }
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', function (e) { if (e.persisted) refresh(); });
    await refresh();
  } catch { /* Sign-in is handled by the existing Suite page. */ }
})();
