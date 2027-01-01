import {availability, signIn, verify, request, lock} from './safeguarding-client.js';

// Operational records are scoped by the server. Keep only the current view in memory.
const $ = id => document.getElementById(id);
const gate = $('gate'), access = $('access'), view = $('view'), workspace = $('workspace');
const status = $('status'), problem = $('problem');
const roles = {lead:'Safeguarding lead', practitioner:'Practitioner', auditor:'Auditor'};
const priorities = {immediate:'Immediate', urgent:'Urgent', routine:'Routine'};
const kinds = {adult:'Adult', child:'Child'};
const states = {open:'Open', referred:'Referred', closed:'Closed'};
const actions = {
  create:'Concern recorded', note:'Note', review:'Review', referral:'External referral',
  assign:'Assignment', correction:'Correction', close:'Closure', reopen:'Reopening'
};
const tasks = {
  create:'Record a concern', note:'Add a note', review:'Record a review', referral:'Record a referral',
  assign:'Reassign', correction:'Add a correction', close:'Close record', reopen:'Reopen record'
};
const labels = {
  subject:'Local person reference', kind:'Safeguarding pathway', priority:'Priority',
  occurred:'When it happened', source:'Source of concern', facts:'What happened',
  words:'Person’s own words', wishes:'Wishes and views', safety:'Current safety',
  action:'Actions and next steps', review:'Next review due', text:'Details', reason:'Reason',
  destination:'Referred to', contacted:'When contact was made', reference:'External reference',
  owner:'Allocated to', entry:'Original entry'
};
const filters = {open:'Open', due:'Overdue or due in 24h', closed:'Closed', all:'All'};
const pageSize = 30;
let identity, staff, busy = false, locked = false, query = {page:0, filter:'open', q:''};

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function box(cls, ...children) {
  const node = el('div', cls);
  node.append(...children);
  return node;
}
function button(text, fn, cls = '') {
  const node = el('button', cls, text);
  node.type = fn ? 'button' : 'submit';
  if (fn) node.addEventListener('click', fn);
  return node;
}
function form(submit) {
  const node = el('form');
  node.autocomplete = 'off';
  node.method = 'post';
  node.addEventListener('submit', event => {
    event.preventDefault();
    if (!busy && !locked) submit();
  });
  return node;
}
const hint = text => el('p','hint',text);
function title(kicker, text, description, ...buttons) {
  const h = el('h1','',text);
  h.tabIndex = -1;
  const copy = box('',el('span','label',kicker),h);
  if (description) copy.append(hint(description));
  return box('stack-title',copy,box('tools',...buttons));
}
function show(...children) {
  if (locked) return;
  status.textContent = '';
  problem.textContent = '';
  view.replaceChildren(...children);
  window.scrollTo(0,0);
  view.querySelector('h1')?.focus({preventScroll:true});
}
function fail(text) {
  problem.textContent = text;
  problem.focus();
}
function endSession() {
  if (locked) return;
  locked = true;
  // The network client may already have cleared the document on revocation.
  if (!gate.isConnected) return;
  view.replaceChildren();
  access.replaceChildren();
  $('route').replaceChildren();
  $('account').textContent = 'Locked';
  status.textContent = problem.textContent = '';
  workspace.hidden = true;
  gate.hidden = false;
  $('lock').hidden = true;
  identity = staff = query = null;
  lock();
}
$('lock').addEventListener('click', endSession);
window.addEventListener('safeguardinglock', endSession);
document.querySelector('.skip').addEventListener('click',event => {
  event.preventDefault();
  $('main').focus();
});

async function run(message, task) {
  if (busy || locked) return;
  busy = true;
  problem.textContent = '';
  status.textContent = message;
  view.inert = true;
  try {
    await task();
  } catch (error) {
    if (locked || [401,403,404].includes(error.status)) return endSession();
    status.textContent = '';
    fail(error.message || 'Unable to confirm access. Follow your local reporting procedure.');
  } finally {
    busy = false;
    view.inert = false;
    if (status.textContent === message) status.textContent = '';
    if (!locked && !problem.textContent) view.querySelector('h1')?.focus({preventScroll:true});
  }
}

function labelled(id, caption, control, description = '') {
  const label = el('label','',caption);
  control.id = id;
  control.autocomplete = 'off';
  control.spellcheck = false;
  control.setAttribute('autocorrect','off');
  label.htmlFor = id;
  const field = box('field',label);
  if (description) {
    const help = hint(description);
    help.id = id+'-hint';
    control.setAttribute('aria-describedby',help.id);
    field.append(help);
  }
  field.append(control);
  return field;
}
function input(type, maxLength) {
  const node = el('input');
  node.type = type;
  node.required = true;
  if (maxLength) node.maxLength = maxLength;
  return node;
}
function select(options, empty = 'Choose an option') {
  const node = el('select');
  node.required = true;
  for (const [key,caption] of [['',empty],...Object.entries(options)]) {
    const option = el('option','',caption);
    option.value = key;
    node.append(option);
  }
  return node;
}

function closed(message) {
  access.replaceChildren(el('p','notice',message),
    button('Check availability',checkAccess));
}
async function checkAccess() {
  if (busy || locked) return;
  busy = true;
  const checking = el('p','notice','Checking whether staff access is available…');
  checking.setAttribute('role','status');
  access.replaceChildren(checking);
  try {
    const result = await availability();
    if (locked) return;
    if (result.enabled === true) login(false);
    else closed('Staff access is closed. Do not enter case details in Suite training.');
  } catch {
    closed('Staff access could not be verified. Use your organisation’s approved reporting route.');
  } finally { busy = false; }
}
function login(challenge) {
  const email = input('email'), password = input('password'), code = input('text',6);
  code.pattern = '[0-9]{6}';
  code.inputMode = 'numeric';
  const error = el('p');
  error.setAttribute('role','alert');
  const submit = button(challenge?'Verify and continue':'Sign in',null,'primary');
  const fields = el('fieldset');
  if (challenge) {
    fields.append(labelled('otp','Six-digit authenticator code',code,'Enter the current code for your staff account.'));
  } else {
    fields.append(labelled('email','Staff email',email),labelled('password','Password',password));
  }
  fields.append(submit);
  if (challenge) fields.append(button('Cancel and lock',endSession,'link'));
  const auth = form(async () => {
    busy = true;
    fields.disabled = true;
    error.textContent = '';
    error.className = '';
    const caption = submit.textContent;
    submit.textContent = 'Checking…';
    try {
      const session = challenge ? verify(code.value) : signIn(email.value.trim(),password.value);
      code.value = password.value = '';
      const data = await session;
      if (locked) return;
      if (!challenge) {
        if (data.challenge !== true) throw Error('Additional verification is required. Contact your administrator.');
        login(true);
        return;
      }
      if (data.services) chooseService(data.services);
      else register(data);
      if (locked) return;
      access.replaceChildren();
      gate.hidden = true;
      workspace.hidden = false;
      $('lock').hidden = false;
      window.scrollTo(0,0);
      view.querySelector('h1')?.focus({preventScroll:true});
    } catch (e) {
      code.value = password.value = '';
      error.className = 'error';
      error.textContent = e.message || 'Sign-in could not be verified.';
    } finally {
      fields.disabled = false;
      submit.textContent = caption;
      busy = false;
    }
  });
  auth.append(fields,error);
  access.replaceChildren(auth);
  if (challenge) code.focus();
}
function chooseService(services) {
  if (!Array.isArray(services) || !services.length) return endSession();
  const options = box('tools');
  for (const s of services) {
    options.append(button(s.name+' · '+s.nation,() => run('Checking service access…',async () => {
      register(await request('list',{service:s.id}));
    })));
  }
  show(title('Staff access','Choose a service','Open the service where the concern is being handled. Lock and sign in again to switch services.'),options);
}

// Use an explicit UK clock, including when a managed device uses another zone.
// The missing spring hour is invalid. The repeated autumn hour needs an offset.
const uk = new Intl.DateTimeFormat('en-GB',{
  timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23'
});
const display = new Intl.DateTimeFormat('en-GB',{
  timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric',
  hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZoneName:'short'
});
function dateText(iso) {return display.format(new Date(iso))}
function clockTime(date) {
  const parts = Object.fromEntries(uk.formatToParts(date).map(p => [p.type,p.value]));
  return parts.year+'-'+parts.month+'-'+parts.day+'T'+parts.hour+':'+parts.minute;
}
function dateControl(name, caption, future) {
  const node = input('datetime-local');
  const field = labelled(name,caption+' (UK time)',node,
    future ? 'Choose a future date and time in line with local policy.' : 'Use the date and time of the event, up to now.');
  const offset = select({'1':'First occurrence (BST)','0':'Second occurrence (GMT)'},'Choose the correct time');
  const choose = labelled(name+'-clock','This hour occurs twice. Which time?',offset);
  choose.classList.add('disambiguate');
  choose.hidden = offset.disabled = true;
  field.append(choose);
  function value() {
    if (!node.value) return '';
    const utc = Date.parse(node.value+'Z');
    const candidates = [1,0].filter(hours => clockTime(utc-hours*3600000) === node.value);
    choose.hidden = offset.disabled = candidates.length !== 2;
    const hours = candidates.length === 2 ? offset.value : candidates[0];
    const time = utc-Number(hours)*3600000;
    let message = '';
    if (!candidates.length) message = 'This time does not exist on the UK clock. Check the date and time.';
    else if (hours !== '' && (future ? time <= Date.now() : time > Date.now())) {
      message = future ? 'The next review must be in the future.' : 'Use a time that has already passed.';
    }
    node.setCustomValidity(message);
    return message || hours === '' ? '' : new Date(time).toISOString();
  }
  node.addEventListener('input',() => {
    offset.value = '';
    node.setCustomValidity('');
    choose.hidden = offset.disabled = true;
    if (node.value) value();
  });
  offset.addEventListener('change',value);
  return {field,value};
}

function badge(text, tone='') {return el('span','tag '+tone,text)}
function priority(value) {return badge(priorities[value],value==='immediate'?'danger':value==='urgent'?'warn':'')}
function state(value) {return badge(states[value],value==='referred'?'teal':'')}
function person(id) {
  if (id === identity.id) return identity.name+' (you)';
  return staff.find(s => s.id === id)?.name || 'Staff member unavailable';
}
function reviewTime(record) {
  if (record.state === 'closed') return el('span','','Closed');
  if (!record.review) return badge('No review set','danger');
  const node = box('dates',el('span','',dateText(record.review)));
  const flag = badge('');
  flag.dataset.due = Date.parse(record.review);
  node.append(flag);
  due(flag);
  return node;
}
function due(flag) {
  const remaining = Number(flag.dataset.due)-Date.now();
  flag.hidden = remaining > 86400000;
  flag.className = remaining <= 0 ? 'tag danger' : 'tag warn';
  flag.textContent = remaining <= 0 ? 'Overdue' : 'Due within 24h';
}
setInterval(() => view.querySelectorAll('[data-due]').forEach(due),30000);

function table(name, headings, rows) {
  const node = el('table'), head = node.createTHead().insertRow(), body = node.createTBody();
  node.setAttribute('aria-label', name);
  for (const label of headings) {
    const th = el('th','',label);
    th.scope = 'col';
    head.append(th);
  }
  for (const row of rows) {
    const tr = body.insertRow();
    row.forEach((cell,i) => {
      const td = tr.insertCell();
      td.dataset.label = headings[i];
      if (cell instanceof Node) td.append(cell);
      else td.textContent = cell;
    });
  }
  return box('table-wrap',node);
}
function pager(page, total, go) {
  const first = page*pageSize;
  const nav = box('pair pager',hint(first < total ? (first+1)+'–'+Math.min(total,first+pageSize)+' of '+total : '0 results'));
  if (page > 0 || first+pageSize < total) {
    const buttons = box('tools');
    if (page > 0) buttons.append(button('Previous page',() => go(page-1)));
    if (first+pageSize < total) buttons.append(button('Next page',() => go(page+1)));
    nav.append(buttons);
  }
  return nav;
}

function list(changes = {}) {
  const next = {...query,...changes};
  run('Loading the register…',async () => register(await request('list',next),next));
}
function register(result, next = query) {
  if (locked) return;
  const who = result.identity;
  if (!Object.hasOwn(roles,who?.role) || !who.id || !who.route || !who.serviceId ||
      !Array.isArray(result.staff) || !Array.isArray(result.cases) || !who.name ||
      !who.serviceName || !who.nation || !['adult','child','both'].includes(who.scope) ||
      (identity && (who.id !== identity.id || who.serviceId !== identity.serviceId || who.role !== identity.role))) {
    return endSession();
  }
  identity = who;
  staff = result.staff;
  query = next;
  $('account').textContent = [who.name,roles[who.role],who.organisation].join(' · ');
  $('route').replaceChildren(el('strong','',who.serviceName+' · '+who.nation),el('span','','Local reporting route — '+who.route));
  const scope = who.scope === 'both' ? 'Adults and children' : who.scope === 'adult' ? 'Adults' : 'Children';
  const roleInfo = who.role === 'practitioner' ? 'Your assigned records' : who.role === 'auditor' ? 'Read-only access' : 'Service records';
  const heading = title('Operational records','Safeguarding register',scope+' · '+roleInfo+' · UK time',
    button('Refresh',() => list()));
  if (who.role !== 'auditor') heading.lastChild.append(button('Record a concern',() => edit('create'),'primary'));
  const tabs = box('filters');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Filter register');
  for (const [filter,caption] of Object.entries(filters)) {
    const tab = button(caption,() => list({filter,page:0}));
    tab.setAttribute('aria-pressed',String(query.filter === filter));
    tabs.append(tab);
  }
  const search = input('search',80);
  search.required = false;
  search.value = query.q;
  const find = form(() => list({page:0,q:search.value.trim()}));
  find.className = 'search';
  find.append(labelled('query','Record or local person reference',search),button('Search',null));
  if (query.q) find.append(button('Clear',() => list({page:0,q:''})));
  const rows = result.cases.map(item => [
    box('',button(item.ref,() => read(item.id),'link'),el('small','sub',kinds[item.kind]+' · '+item.subject)),
    priority(item.priority),state(item.state),person(item.owner),reviewTime(item),dateText(item.updated)
  ]);
  const body = rows.length ? table('Safeguarding concerns',['Reference','Priority','Status','Allocated to','Next review','Updated'],rows) :
    box('panel',el('h2','','No records in this view'),hint('Try another filter or check the reference. Only records you are authorised to see appear here.'));
  show(heading,box('pair',tabs,find),body,pager(query.page,result.total,page => list({page})),
    hint('Refresh to check for changes. Lock before leaving this device. To switch services, lock and sign in again.'));
}

function read(id) {
  run('Opening record…',async () => {
    const {record} = await request('read',{id});
    if (!locked) detail(record);
  });
}
function item(dl, caption, value, wide=false) {
  const dd = el('dd');
  if (value instanceof Node) dd.append(value);
  else dd.textContent = value;
  dl.append(box(wide?'wide':'',el('dt','',caption),dd));
}
function summary(record) {
  const dl = el('dl','summary');
  item(dl,'Local person reference',record.subject);
  item(dl,'Pathway',kinds[record.kind]);
  item(dl,'Priority',priority(record.priority));
  item(dl,'Status',state(record.state));
  item(dl,'Allocated to',person(record.owner));
  item(dl,'Next review',reviewTime(record));
  return dl;
}
function description(data,record) {
  const dl = el('dl','data');
  for (const key of Object.keys(labels)) {
    if (!Object.hasOwn(data,key)) continue;
    let value = data[key];
    if (['occurred','contacted','review'].includes(key)) value = dateText(value);
    if (key === 'kind') value = kinds[value];
    if (key === 'priority') value = priorities[value];
    if (key === 'owner') value = person(value);
    if (key === 'entry') {
      const original = record.events.find(e => e.id === value);
      value = original ? 'Entry '+original.version+' · '+actions[original.type] : 'Earlier entry';
    }
    const wide = ['facts','words','wishes','safety','action','reason','text'].includes(key);
    item(dl,labels[key],value,wide);
  }
  return dl;
}
function permissions(record) {
  const lead = identity.role === 'lead';
  if (identity.role === 'auditor') return [];
  if (!record) return ['create'];
  if (record.state === 'closed') return lead ? ['correction','reopen'] : ['correction'];
  return ['note','review','referral','correction',...(lead?['assign','close']:[])];
}
function detail(record) {
  const allowed = permissions(record);
  const heading = title('Safeguarding record',record.ref,'Version '+record.version+' · Updated '+dateText(record.updated),
    button('Refresh record',() => read(record.id)));
  if (identity.role !== 'practitioner') heading.lastChild.append(button('Access history',() => audit(record.id,record.ref,0)));
  const controls = box('tools');
  for (const key of allowed) {
    if (key !== 'correction') controls.append(button(tasks[key],() => edit(key,record),key==='note'?'primary':''));
  }
  const entries = el('ol','timeline');
  const ordered = [...record.events].sort((a,b) => a.version-b.version);
  const corrections = new Map();
  for (const event of ordered) {
    if (event.type !== 'correction') continue;
    const target = event.data.entry;
    if (!corrections.has(target)) corrections.set(target,[]);
    corrections.get(target).push(event);
  }
  for (const event of ordered) {
    const row = el('li'), panel = el('article','panel'), meta = el('header','pair');
    meta.append(box('',el('h3','',event.version+' · '+actions[event.type]),
      el('p','sub',event.author+' · '+dateText(event.at))));
    if (allowed.includes('correction')) {
      const correct = button('Add a correction',() => edit('correction',record,event),'link');
      correct.setAttribute('aria-label','Add a correction to entry '+event.version);
      meta.append(correct);
    }
    panel.append(meta);
    const changes = corrections.get(event.id) || [];
    if (changes.length) {
      panel.append(el('p','caution','Correction recorded. See '+changes.map(e => 'entry '+e.version).join(', ')+'.'));
    }
    panel.append(description(event.data,record));
    row.append(panel);
    entries.append(row);
  }
  const note = !allowed.length ? 'You have read-only access.' :
    record.state === 'closed' ? 'Closed record. Corrections preserve the original entries.' :
    'Record contact with your local safeguarding team separately. Saving never sends a referral.';
  show(button('← Back to register',() => list(),'link'),heading,summary(record),controls,
    box('',el('h2','','Chronology'),hint('Oldest first. '+note)),entries,
    button('Back to register',() => list()));
}
function audit(id, ref, page, snapshot = null) {
  run('Checking access history…',async () => {
    const result = await request('audit',{id,page,snapshot});
    const {entries,total} = result;
    if (locked) return;
    const names = {...actions,read:'Record viewed',summary:'Summary viewed',audit:'Access history viewed',list:'Register viewed'};
    const rows = entries.map(e => [dateText(e.at),e.author,names[e.action] || e.action,e.version ?? '—']);
    show(button('← Back to record',() => read(id),'link'),title('Access history',ref,'Access and changes recorded for this concern.'),
      table('Access history',['Time (UK)','Staff member','Action','Version'],rows),
      pager(page,total,index => audit(id,ref,index,result.snapshot ?? snapshot)));
  });
}

// Each workflow builds its own allowed payload. Existing entries cannot be edited.
const prompts = {
  create:'The record will be allocated to you. Follow your local reporting route separately.',
  review:'Set the current priority and a new review time. Record who will take each action.',
  referral:'Only record a referral already made outside the Suite. Saving does not contact the receiving service.',
  assign:'Tell the new practitioner directly. This register does not send notifications.',
  close:'Closing removes the record from the open queue and ends review tracking here. Confirm who is responsible for any continuing work.',
  reopen:'Give the reason for reopening, the current priority and the next review date.',
  correction:'A correction adds an entry. It does not overwrite the original or change the record summary.',
  note:'Record new information and identify its source. Use a review to change priority or the next review date.'
};
const textHints = {
  note:'Include when this happened, what was observed or reported and any action taken.',
  correction:'State exactly what should be corrected and the accurate information.',
  referral:'Record how you contacted the service, its response and any follow-up agreed.',
  review:'What has changed? Record current safety, the person’s views and your decision.',
  close:'Record the outcome, current safety and any arrangements for continuing work.'
};
function edit(type,record,original) {
  if (!permissions(record).includes(type)) return;
  const fields = new Map(), editor = form(preview), body = box('panel');
  let staged;
  editor.className = 'editor';
  const context = record ? record.ref+' · '+record.subject : identity.serviceName;
  const heading = () => title(context,tasks[type],prompts[type]);
  function cancel() {
    if (window.confirm('Discard this unsaved entry?')) record ? detail(record) : list();
  }
  function group(title) {
    const section = box('panel',el('h2','',title));
    bodyFields = box('fields');
    section.append(bodyFields);
    editor.append(section);
  }
  let bodyFields;
  function add(key, node, help, wide, caption = labels[key]) {
    node.required = true;
    node.addEventListener('input',() => node.setCustomValidity(''));
    const field = labelled(key,caption,node,help);
    if (wide) field.classList.add('wide');
    fields.set(key,() => {
      const value = node.value.trim();
      node.setCustomValidity(value ? '' : 'Enter a value for '+caption.toLowerCase()+'.');
      return value;
    });
    bodyFields.append(field);
    return node;
  }
  function long(key, help, caption) {
    const node = el('textarea');
    node.maxLength = 4000;
    node.rows = 3;
    return add(key,node,help,true,caption);
  }
  function when(key) {
    const control = dateControl(key,labels[key],key==='review');
    fields.set(key,control.value);
    bodyFields.append(control.field);
  }
  function urgency() {
    const level = add('priority',select(priorities),'Choose the priority under your local policy.');
    const urgent = el('p','caution','Act now using the reporting route above. Do not wait for a review or a response from this system.');
    urgent.setAttribute('role','alert');
    urgent.hidden = true;
    level.addEventListener('change',() => {urgent.hidden = !['immediate','urgent'].includes(level.value);});
    level.parentNode.append(urgent);
  }
  body.append(hint('All fields are required. Record only what is necessary. If details are unknown, say what is unknown. Switching tabs or five minutes of inactivity will lock the register and clear unsaved work.'));
  if (original) {
    body.append(el('h2','','Original entry '+original.version+' · '+actions[original.type]),
      hint(original.author+' · '+dateText(original.at)),description(original.data,record));
    fields.set('entry',() => original.id);
  }
  editor.append(body);
  if (type === 'create') {
    group('Person and concern');
    add('subject',input('text',80),'Use your approved person reference. Avoid names in the register.');
    const pathways = identity.scope==='both' ? kinds : {[identity.scope]:kinds[identity.scope]};
    const kind = add('kind',select(pathways),'Use the pathway for your service.');
    if (identity.scope !== 'both') kind.value = identity.scope;
    when('occurred');
    add('source',input('text',160),'Who saw, heard or reported this? Use role or reference where possible.');
    group('Account and immediate safety');
    long('facts','Separate direct observations from information reported by others. Record relevant context.');
    long('words','Quote the person accurately. Make clear if you are paraphrasing or have no direct account.');
    long('wishes','Include any communication support, views on sharing information and how these were sought.');
    long('safety','Who may be at risk? Record immediate protective steps and any remaining concerns.');
    group('Response and review');
    long('action','Include who was informed, when, decisions made and who will act next.');
    urgency();
    when('review');
  } else if (type === 'referral') {
    group('External contact');
    add('destination',input('text',4000),'Receiving team or organisation.');
    when('contacted');
    add('reference',input('text',4000),'Enter their reference or state if one was not provided.',true);
    long('reason','Record the reason for referral and the information shared.');
    long('text',textHints.referral,'Response and next steps');
    when('review');
  } else if (type === 'assign') {
    group('New allocation');
    const choices = staff.filter(s => s.id !== record.owner && ['practitioner','lead'].includes(s.role));
    if (!choices.length) {
      show(heading(),el('p','notice','There is no other eligible member of staff. Contact your service administrator.'),
        button('Back to record',() => detail(record)));
      return;
    }
    const people = Object.fromEntries(choices.map(s => [s.id,person(s.id)+' · '+roles[s.role]]));
    add('owner',select(people),'Currently allocated to '+person(record.owner)+'.',true,'New practitioner');
    long('reason','Record the reason for the change and any handover arrangements.');
  } else {
    group(tasks[type]);
    if (type !== 'reopen') long('text',textHints[type],type==='correction'?'Corrected information':'Details');
    if (['close','reopen','correction'].includes(type)) long('reason','Explain why this change is needed.');
    if (type === 'review') long('action','Include responsibilities, contact made and how progress will be checked.');
    if (type === 'review' || type === 'reopen') {
      urgency();
      when('review');
    }
  }
  editor.append(box('tools',button('Check entry',null,'primary'),button('Cancel',cancel)));
  function compose() {show(heading(),editor)}
  compose();

  function preview() {
    const data = Object.fromEntries([...fields].map(([name,read]) => [name,read()]));
    if (!editor.reportValidity()) return;
    const op = type === 'create' ? 'create' : 'change';
    if (!staged || Object.keys(data).some(key => staged.data[key] !== data[key])) {
      staged = {data,key:crypto.randomUUID()};
    }
    const payload = {...staged};
    if (record) Object.assign(payload,{id:record.id,version:record.version,type});
    const check = form(commit);
    check.className = 'editor';
    const confirmed = input('checkbox');
    const confirmLabel = el('label');
    const agreement = type === 'referral' ?
      'I confirm the referral has already been made to the service recorded above.' :
      'I have checked this entry and the service. I understand saving does not notify anyone.';
    confirmLabel.append(confirmed,el('span','',agreement));
    const submit = button(type==='referral'?'Save referral record':'Save entry',null,'primary');
    const back = button('Edit entry',compose);
    const leave = button('Cancel',cancel);
    const buttons = box('tools',submit,back,leave);
    check.append(box('panel',el('h2','',tasks[type]),description(data,record)),
      box('panel',confirmLabel,buttons));
    show(title(context,'Check before saving','You are recording this for '+identity.serviceName+' as '+identity.name+'.'),check);

    // Retries use exactly the same operation and key. Do not offer a fresh
    // submission after an ambiguous result, or overwrite a newer version.
    function commit() {
      run('Saving entry…',async () => {
        try {
          const response = await request(op,payload);
          if (locked) return;
          if (!response.record?.id || !Array.isArray(response.record.events)) throw Error('No record returned.');
          detail(response.record);
          status.textContent = 'Entry saved to '+response.record.ref+'. No notification or referral was sent.';
        } catch (error) {
          if (locked || [401,403,404].includes(error.status)) return endSession();
          status.textContent = '';
          if (error.status === 409) {
            buttons.replaceChildren(button('Check latest record',() => record ? read(record.id) : list()));
            fail('This entry conflicts with an existing record. Check the latest version before making another entry.');
          } else if ([400,413,422].includes(error.status)) {
            fail(error.message || 'Check the entry and try again.');
          } else {
            submit.textContent = 'Retry same entry';
            buttons.replaceChildren(submit,button('Check register',() => list()));
            fail('Save not confirmed. Check the register or retry this same entry. Do not create a duplicate. Follow your local reporting procedure now.');
          }
        }
      });
    }
  }
}

checkAccess();
