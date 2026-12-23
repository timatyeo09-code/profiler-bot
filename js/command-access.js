const byId = id => document.getElementById(id);
const session = new AbortController();
const end = session.signal;
let requests = [], selected = null, busy = false, mounted = false;

function clearSensitive() {
  for (const id of ['search']) {
    const el = byId(id);
    if (el) el.value = '';
  }
  for (const id of ['copied','warning','decisionError','feedback','people']) {
    byId(id)?.replaceChildren();
  }
  requests = [];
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

const statusNames = {active:'Active',pending:'Pending',revoked:'Revoked',declined:'Declined'};
const actions = {approve:'Approve',decline:'Decline',revoke:'Revoke access'};
const outcomes = {approve:'Access approved',decline:'Request declined',revoke:'Access revoked'};
const memberLink = 'https://profiler-bot.vercel.app/command-centre.html';

function status(target,text,error=false) {
  const node = byId(target);
  if (node) {
    node.textContent = text;
    node.classList.toggle('error',error);
  }
}

function lock(value) {
  busy = value;
  document.querySelectorAll('#reload, #people button, #confirm button')
    .forEach(el => { el.disabled = value; });
}

function ask(row,op) {
  if (busy || end.aborted) return;
  selected = {row,op};
  const title = op === 'revoke' ? 'Revoke access' : 'Decline request';
  byId('decisionTitle').textContent = title + '?';
  byId('decide').textContent = title;
  byId('warning').textContent = row.email + ' · ' + (op === 'revoke'
    ? 'This member will lose Command Centre access and cannot regain it automatically. Their other Suite permissions stay in place.'
    : 'This person will not receive Command Centre access.');
  status('decisionError','');
  byId('confirm').showModal();
}

function buttonFor(row,op) {
  const button = document.createElement('button');
  button.textContent = actions[op];
  button.setAttribute('aria-label',actions[op] + ' for ' + row.email);
  button.disabled = busy;
  if (op === 'approve') button.className = 'primary';
  button.addEventListener('click',() => op === 'approve' ? decide(row,op) : ask(row,op));
  return button;
}

function render() {
  if (end.aborted) return;
  const search = byId('search').value.toLowerCase().trim();
  const filter = byId('filter').value;
  const rows = requests.filter(row => (!filter || row.status === filter)
    && (row.name + ' ' + row.email).toLowerCase().includes(search));
  const pending = requests.filter(row => row.status === 'pending').length;
  const list = byId('people');
  list.replaceChildren();
  status('count', !requests.length ? 'No requests yet. Members can ask for access from the member link.'
    : !rows.length ? 'No matching requests.' : pending + ' pending · Showing ' + rows.length + ' of ' + requests.length);
  for (const row of rows) {
    const item = document.createElement('li');
    const info = document.createElement('div');
    const name = document.createElement('strong');
    name.textContent = row.name || 'Name unavailable';
    const email = document.createElement('small');
    email.className = 'email';
    email.textContent = row.email;
    const details = document.createElement('small');
    details.textContent = row.decided_at && row.status !== 'pending'
      ? 'Updated ' + displayDate(row.decided_at) : 'Requested ' + displayDate(row.created_at);
    info.append(name,email,details);
    const tag = document.createElement('span');
    tag.className = row.status;
    const source = row.source === 'existing' ? 'Automatic · Existing member'
      : row.source === 'paid' ? 'Automatic · Paid member' : 'Manual approval';
    tag.textContent = row.status === 'active' ? 'Active · ' + source : statusNames[row.status];
    item.append(info,tag);
    if (row.status === 'pending' || row.status === 'active') {
      const buttons = document.createElement('div');
      buttons.className = 'actions';
      if (row.status === 'pending') buttons.append(buttonFor(row,'approve'),buttonFor(row,'decline'));
      else buttons.append(buttonFor(row,'revoke'));
      item.append(buttons);
    }
    list.append(item);
  }
}

async function loadList() {
  if (busy || end.aborted) return;
  lock(true);
  status('count','Refreshing requests…');
  try {
    const data = await request();
    if (end.aborted) return;
    if (!Array.isArray(data.requests)) throw Error('Requests are unavailable. Please refresh.');
    requests = data.requests.filter(row => row?.id && row.email && Object.hasOwn(statusNames,row.status))
      .sort((a,b) => Number(b.status === 'pending') - Number(a.status === 'pending'));
    render();
  } catch (e) {
    if (end.aborted) return;
    requests = [];
    byId('people').replaceChildren();
    status('count',e.message,true);
  } finally { lock(false); }
}

async function decide(row,op) {
  if (busy || end.aborted) return;
  lock(true);
  try {
    const data = await request({op,id:row.id});
    if (end.aborted) return;
    if (data.ok !== true) throw Error('This change could not be confirmed. Refresh the list.');
    if (byId('confirm').open) byId('confirm').close();
    status('feedback',outcomes[op] + ' for ' + row.email + '.' +
      (op === 'approve' ? ' The member can refresh the Command Centre now.' : ''));
  } catch (e) {
    if (end.aborted) return;
    if (byId('confirm').open) {
      status('decisionError',e.message,true);
      return;
    }
    status('feedback',e.message,true);
  } finally { lock(false); }
  await loadList();
}

async function copy() {
  try {
    await navigator.clipboard.writeText(memberLink);
    status('copied','Member link copied. Unmatched requests will appear here for review.');
  } catch {
    status('copied','Copy this member link manually — ' + memberLink);
  }
}

async function start() {
  const data = await window.BILAuth.init({requireAuth:true});
  if (end.aborted) return;
  if (data?.is_owner !== true) return stop('Access restricted. Use your Suite owner account to continue.');
  byId('gate').hidden = true;
  document.body.append(byId('ownerView').content.cloneNode(true));
  mounted = true;
  byId('reload').addEventListener('click',loadList);
  byId('filter').addEventListener('change',render);
  byId('search').addEventListener('input',render);
  byId('copy').addEventListener('click',copy);
  byId('cancel').addEventListener('click',() => byId('confirm').close());
  byId('decide').addEventListener('click',() => selected && decide(selected.row,selected.op));
  byId('confirm').addEventListener('cancel',event => { if (busy) event.preventDefault(); });
  byId('confirm').addEventListener('close',() => {
    selected = null;
    status('warning','');
    status('decisionError','');
  });
  await loadList();
}
start().catch(() => stop('Unable to verify owner access. Please sign in again.'));
