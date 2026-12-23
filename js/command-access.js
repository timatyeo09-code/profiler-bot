const byId = id => document.getElementById(id);
const session = new AbortController();
const end = session.signal;
let invites = [], selected = null, busy = false, mounted = false;

function clearSensitive() {
  for (const id of ['message','code','email','search']) {
    const el = byId(id);
    if (el) el.value = '';
  }
  for (const id of ['recipient','copied','warning','revokeError','feedback','people']) {
    byId(id)?.replaceChildren();
  }
  invites = [];
  selected = null;
}

function stop(text) {
  session.abort();
  clearSensitive();
  if (mounted) {
    for (const dialog of document.querySelectorAll('dialog')) dialog.remove();
    byId('access')?.remove();
    mounted = false;
  }
  if (!byId('gate')) return;
  byId('gate').hidden = false;
  byId('check').textContent = text;
}

addEventListener('pagehide', () => stop('Sign in again to manage access.'), {once:true});

async function request(body) {
  const headers = await window.BILAuth.authHeaders();
  if (!headers.Authorization) throw Error('Sign in again to continue.');
  let response;
  try {
    response = await fetch('/api/command-access', {
      method:body ? 'POST' : 'GET', cache:'no-store', credentials:'same-origin',
      redirect:'error', signal:end, headers:{...headers,'Content-Type':'application/json','x-bil':'1'},
      body:body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw Error('Could not reach the Suite. Refresh the list before trying again.');
  }
  if (response.status === 401 || response.status === 403) {
    stop('Access restricted. Use your Suite owner account to continue.');
    throw Error('Owner access required.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) {
    throw Error(typeof data?.error === 'string' ? data.error : 'The request could not be confirmed. Refresh the list.');
  }
  return data;
}

function displayDate(when) {
  const date = new Date(when);
  return when && Number.isFinite(+date) ? date.toLocaleString('en-GB', {
    day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',
    timeZone:'Europe/London',timeZoneName:'short'
  }) : 'Date unavailable';
}

const reference = row => String(row.id).slice(0,8);
const statusNames = {active:'Active',pending:'Pending',revoked:'Revoked',expired:'Expired'};

function status(target,text,error=false) {
  const node = byId(target);
  if (node) {
    node.textContent = text;
    node.classList.toggle('error',error);
  }
}

function lock(value) {
  busy = value;
  document.querySelectorAll('#issue button, #email, #reload, #people button, #confirm button')
    .forEach(el => { el.disabled = value; });
}

function promptRevoke(row) {
  if (busy) return;
  selected = row;
  const active = row.status === 'active';
  const title = active ? 'Revoke member access' : 'Cancel unused code';
  byId('revokeTitle').textContent = title + '?';
  byId('revoke').textContent = title;
  byId('warning').textContent = row.email + ' · Ref ' + reference(row) + '. ' + (active
    ? 'This member will lose access to the Profiling Command Centre. Their Suite account stays in place.'
    : 'This code will stop working. You can issue another code later.');
  status('revokeError','');
  byId('confirm').showModal();
}

function render() {
  if (end.aborted) return;
  const search = byId('search').value.toLowerCase().trim();
  const filter = byId('filter').value;
  const rows = invites.filter(row => (!filter || row.status === filter)
    && (row.email + ' ' + reference(row)).toLowerCase().includes(search));
  const list = byId('people');
  list.replaceChildren();
  status('count', !invites.length ? 'No invitations yet.' : !rows.length ? 'No matching records.'
    : 'Showing ' + rows.length + ' of ' + invites.length + '. Email addresses are masked for privacy.');
  for (const row of rows) {
    const item = document.createElement('li');
    const info = document.createElement('div');
    const email = document.createElement('strong');
    email.textContent = row.email;
    const details = document.createElement('small');
    details.textContent = 'Ref ' + reference(row) + ' · ' + (row.status === 'active' && row.redeemed_at
      ? 'Activated ' + displayDate(row.redeemed_at)
      : row.status === 'pending' ? 'Activate by ' + displayDate(row.expires_at)
        : 'Issued ' + displayDate(row.created_at));
    info.append(email,details);
    const tag = document.createElement('span');
    tag.className = row.status;
    tag.textContent = statusNames[row.status] || 'Unavailable';
    item.append(info,tag);
    if (['pending','active'].includes(row.status)) {
      const button = document.createElement('button');
      button.textContent = row.status === 'active' ? 'Revoke access' : 'Cancel code';
      button.setAttribute('aria-label',button.textContent + ' for ' + row.email + ', ref ' + reference(row));
      button.disabled = busy;
      button.addEventListener('click', () => promptRevoke(row));
      item.append(button);
    }
    list.append(item);
  }
}

async function loadList() {
  if (busy || end.aborted) return;
  lock(true);
  status('count','Refreshing invitations…');
  try {
    const data = await request();
    if (end.aborted) return;
    if (!Array.isArray(data.invites)) throw Error('Invitations are unavailable. Please refresh.');
    invites = data.invites;
    render();
  } catch (e) {
    if (end.aborted) return;
    invites = [];
    byId('people').replaceChildren();
    status('count',e.message,true);
  } finally { lock(false); }
}

async function issue(event) {
  event.preventDefault();
  if (busy) return;
  const email = byId('email').value.trim();
  lock(true);
  status('feedback','Generating your code…');
  try {
    const data = await request({op:'issue',email});
    if (end.aborted) return;
    if (!data.code || !data.expires_at) throw Error('No code was returned. Refresh the list before issuing another.');
    byId('email').value = '';
    byId('recipient').textContent = 'For ' + email;
    byId('code').value = data.code;
    byId('message').value = [
      'Here’s your personal code for the BIL Profiling Command Centre.',
      '',
      'Open https://profiler-bot.vercel.app/command-centre.html',
      'Sign in or create your Suite account using ' + email + '.',
      'Enter ' + data.code + ' before ' + displayDate(data.expires_at) + '.',
      '',
      'You only need this code once. Please keep it private.',
      'Tim'
    ].join('\n');
    status('copied','');
    status('feedback','Code generated. No message was sent.');
    byId('result').showModal();
  } catch (e) {
    status('feedback',e.message,true);
  } finally { lock(false); }
  await loadList();
}

async function revoke() {
  if (!selected || busy) return;
  const row = selected;
  lock(true);
  try {
    const data = await request({op:'revoke',id:row.id});
    if (end.aborted) return;
    if (data.ok !== true) throw Error('This change could not be confirmed. Refresh the list.');
    byId('confirm').close();
    status('feedback',(row.status === 'active' ? 'Access revoked' : 'Unused code cancelled') + ' for ref ' + reference(row) + '.');
    byId('feedback').tabIndex = -1;
    byId('feedback').focus();
  } catch (e) {
    status('revokeError',e.message,true);
    return;
  } finally { lock(false); }
  await loadList();
}

async function copy(id) {
  const field = byId(id);
  try {
    await navigator.clipboard.writeText(field.value);
    if (byId('result')?.open) status('copied',id === 'code' ? 'Code copied.' : 'Private message copied. Send it directly to this member.');
  } catch {
    if (!byId('result')?.open) return;
    field.focus();
    field.select();
    status('copied','The text is selected. Use your device’s Copy command.');
  }
}

async function start() {
  const data = await window.BILAuth.init({requireAuth:true});
  if (end.aborted) return;
  if (data?.is_owner !== true) return stop('Access restricted. Use your Suite owner account to continue.');
  byId('gate').hidden = true;
  document.body.append(byId('ownerView').content.cloneNode(true));
  mounted = true;
  byId('issue').addEventListener('submit',issue);
  byId('reload').addEventListener('click',loadList);
  byId('filter').addEventListener('change',render);
  byId('search').addEventListener('input',render);
  byId('copyCode').addEventListener('click',() => copy('code'));
  byId('copyMessage').addEventListener('click',() => copy('message'));
  byId('dismiss').addEventListener('click',() => byId('result').close());
  byId('result').addEventListener('close',() => {
    if (end.aborted) return;
    byId('message').value = '';
    byId('code').value = '';
    byId('recipient').textContent = '';
    status('copied','');
  });
  byId('cancel').addEventListener('click',() => byId('confirm').close());
  byId('revoke').addEventListener('click',revoke);
  byId('confirm').addEventListener('cancel',event => { if (busy) event.preventDefault(); });
  byId('confirm').addEventListener('close',() => { selected = null; });
  await loadList();
}
start().catch(() => stop('Unable to verify owner access. Please sign in again.'));
