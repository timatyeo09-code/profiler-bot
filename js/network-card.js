// Open synchronously on the user's click. The editor supplies a private,
// single-use reply port only after its own workspace has finished opening.
(() => {
  'use strict';
  const route = '/next-session.html#network-draft';
  const valid = (value, max) => typeof value === 'string' && value.length <= max;

  function account(win) {
    const state = win.BILAuth?.state;
    if (!state || state.closed) throw Error();
    if (!state.profile && !state.session) return null;
    if (!state.profile?.id || state.profile.id !== state.session?.user?.id) throw Error();
    return state.profile.id;
  }

  window.BILOpenNetworkCard = (input, onStatus = () => {}) => {
    const {title, facts, alternatives, questions} = input || {};
    if (!valid(title, 120) || !valid(facts, 2000) || !valid(alternatives, 2000) ||
        !Array.isArray(questions) || questions.length < 1 || questions.length > 3 ||
        ![...questions].every(q => valid(q, 600) && q.trim())) {
      return onStatus('Check the length of your notes and pin one to three questions.', true);
    }
    const draft = {title, facts, alternatives, questions: [...questions]};
    const {origin} = window.location;
    const accountError = 'Check that both tabs are using the same workspace and try again.';
    let owner, child, port;
    try { owner = account(window); } catch { return onStatus(accountError, true); }
    try { child = window.open(route, '_blank'); } catch { /* Browser blocked the tab. */ }
    if (!child) return onStatus('Allow pop-ups for this site and open the card again.', true);

    const expires = Date.now() + 30000;
    const timer = window.setTimeout(expired, 30000);
    let done = false;
    function cleanup() {
      done = true;
      window.clearTimeout(timer);
      window.removeEventListener('message', ready);
      window.removeEventListener('pagehide', cleanup);
      port?.close();
    }
    function finish(text, error = true) {
      if (done) return;
      cleanup();
      onStatus(text, error);
    }
    function expired() { finish('The card transfer timed out. Check the other tab before trying again.'); }
    async function ready(event) {
      if (event.origin !== origin || event.source !== child ||
          event.data !== 'bil:network-card:ready' || event.ports?.length !== 1) return;
      window.removeEventListener('message', ready);
      port = event.ports[0];
      try {
        const states = await Promise.all([window.BILAuth.init(), child.BILAuth.init()]);
        if (done) return;
        if (Date.now() >= expires) return expired();
        if (child.closed || child.opener !== window || child.location.href !== origin + route ||
            account(window) !== owner || account(child) !== owner ||
            states.some(s => !s || s.accountUnavailable || (owner ? s.profile?.id !== owner :
              !['anonymous', 'legacy'].includes(s.mode)))) throw Error();
        port.onmessage = ({data}) => {
          if (data === 'loaded') finish('Your draft is open in the Next Session Card tab. Nothing has been saved.', false);
          else finish('The editor kept your existing work. Open a fresh card to try again.');
        };
        port.postMessage({draft, expires, owner});
      } catch {
        port.postMessage(null);
        finish(accountError);
      }
    }
    window.addEventListener('message', ready);
    window.addEventListener('pagehide', cleanup);
  };
})();
