// This is the only optional cloud action in the local observation panel.
// The preview is a snapshot. No automatic send, media, continuous transcript or notes.
function snapshot(moment) {
  const text = v => typeof v === 'string' ? v.trim() : '';
  const context = [text(moment.label), text(moment.detail), text(moment.quote)]
    .filter(Boolean).join('\n').slice(0,500);
  const time = Number.isFinite(moment.time) ? moment.time.toFixed(1) + ' s' : 'selected moment';
  return {context, time};
}

export function mountQuestion(parent) {
  function add(where, tag, text, cls) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (cls) el.className = cls;
    if (tag === 'button') el.type = 'button';
    where.append(el);
    return el;
  }
  const panel = add(parent, 'details', '', 'bil-ask');
  add(panel, 'summary', 'Ask AI for a question');
  const note = add(panel, 'p');
  note.setAttribute('role','status');
  const login = add(panel, 'a', 'Sign in before starting a new session ↗');
  login.target = '_top';
  const next = location.pathname === '/video.html'
    ? '/video.html' + (location.search === '?mode=training' ? '?mode=training' : '') : '/observation.html';
  login.href = '/login.html?next=' + encodeURIComponent(next);
  const fields = add(panel, 'div', '', 'bil-ask-fields');
  const preview = add(fields, 'label');
  const title = add(preview, 'span');
  const draft = add(preview, 'textarea');
  draft.rows = 4;
  draft.maxLength = 500;
  draft.autocomplete = 'off';
  draft.spellcheck = false;
  const update = add(fields, 'button', 'Load latest moment');
  const focus = add(fields, 'label', 'Question focus');
  const angle = add(focus, 'select');
  for (const [value,label] of [['observe','Six-Minute X-Ray · Clarify'],['needs','Needs'],['values','Values'],['decisions','Decisions']]) {
    add(angle,'option',label).value = value;
  }
  const check = add(fields, 'label', '', 'bil-ask-check');
  const ack = add(check, 'input');
  ack.type = 'checkbox';
  ack.autocomplete = 'off';
  add(check, 'span', 'This is fictional practice. I agree to send the text above and my chosen focus to Anthropic through BIL.');
  const send = add(fields, 'button', 'Generate a question', 'bil-ask-send');
  const cancel = add(fields, 'button', 'Cancel request');
  const status = add(fields, 'p');
  status.setAttribute('role','status');
  const result = add(fields, 'blockquote');
  let latest, selected, job, ready = false, opening = 0, edited = false;
  function controls() {
    cancel.hidden = !job;
    send.hidden = !!job;
    draft.disabled = angle.disabled = ack.disabled = !!job;
    send.disabled = !ready || !ack.checked || !draft.value.trim() || draft.value.length > 500;
    update.hidden = latest === selected;
    result.hidden = !result.textContent;
  }
  function abort(message = '') {
    job?.abort();
    job = null;
    ack.checked = false;
    status.textContent = message;
    result.textContent = '';
    controls();
  }
  function load() {
    selected = latest;
    edited = false;
    title.textContent = selected ? 'Text to send · ' + selected.time : '';
    draft.value = selected?.context || '';
    abort();
  }
  function clear() {
    opening++;
    panel.open = false;
    panel.hidden = fields.hidden = login.hidden = true;
    latest = null;
    ready = false;
    angle.value = 'observe';
    note.textContent = '';
    load();
  }
  function set(moment) {
    if (!moment) return clear();
    const item = snapshot(moment);
    if (latest?.context === item.context && latest.time === item.time) return;
    latest = item.time === selected?.time && item.context === selected.context ? selected : item;
    panel.hidden = false;
    if (!panel.open && !edited) return load();
    if (job) abort('The moment changed. Check the preview before sending again.');
    controls();
  }
  panel.addEventListener('toggle', async () => {
    const id = ++opening;
    ready = false;
    fields.hidden = login.hidden = true;
    abort();
    if (!panel.open || !selected) return;
    note.textContent = 'Checking your BIL account…';
    try {
      if (!window.BILAuth) await import('/js/bil-auth.js?v=44');
      const account = await window.BILAuth.init({requireAuth:false});
      if (id !== opening || !panel.open) return;
      if (account?.accountUnavailable) throw new Error();
      if (!window.BILAuth.state.session || !window.BILAuth.state.profile) {
        note.textContent = 'AI questions require a BIL account. Signing in reloads this page and clears local work.';
        login.hidden = false;
        return;
      }
      ready = true;
      fields.hidden = false;
      note.textContent = 'Remove names and personal details. Only the preview and focus go to AI. No pictures or audio are sent.';
      controls();
    } catch {
      if (id === opening) note.textContent = 'Sign-in is unavailable. You can still use the local suggestion.';
    }
  });
  draft.addEventListener('input', () => { edited = true; abort(); });
  angle.addEventListener('change', () => abort());
  ack.addEventListener('change', controls);
  update.addEventListener('click', () => {
    if (!edited || window.confirm('Replace your edited preview with the latest moment?')) load();
  });
  cancel.addEventListener('click', () => abort('Cancelled. A request already sent cannot be recalled.'));
  send.addEventListener('click', async () => {
    if (!panel.open || !ready || job || send.disabled || !ack.checked || !draft.value.trim()) return;
    const current = job = new AbortController();
    const body = JSON.stringify({angle:angle.value, context:draft.value, fictional:true, consent:true});
    status.textContent = 'Preparing a question…';
    result.textContent = '';
    controls();
    try {
      const headers = await window.BILAuth.authHeaders();
      if (job !== current || !panel.open) return;
      if (!headers.Authorization) throw new Error();
      const response = await fetch('/api/next-question', {
        method:'POST', signal:current.signal, cache:'no-store', redirect:'error',
        headers:{'Content-Type':'application/json', Authorization:headers.Authorization}, body
      });
      const data = await response.json();
      if (job !== current || !panel.open) return;
      if (!response.ok || typeof data?.result !== 'string' || !data.result.trim()) {
        status.textContent = response.status === 422 ? 'Try rephrasing your extract. AI did not return a usable question.' :
          response.status === 429 ? 'AI is busy. Try again later.' :
          'AI could not generate a question. Check your access or try again later.';
        return;
      }
      status.textContent = 'AI suggestion · Check it fits the conversation.';
      result.textContent = data.result;
    } catch {
      if (job === current) status.textContent = 'Could not reach AI. Check your connection and BIL account.';
    } finally {
      if (job === current) {
        job = null;
        ack.checked = false;
        controls();
      }
    }
  });
  window.addEventListener('pagehide', clear);
  clear();
  return {set,clear};
}
