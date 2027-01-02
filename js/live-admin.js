// Access management is a separate view. All permissions and identities are
// checked by the server. Never cache the directory or collect case information.
const purposes = {casework:'Live casework', safeguarding:'Safeguarding'};
const scopes = {adult:'Adults', child:'Children', both:'Adults and children'};
const roles = {practitioner:'Practitioner', lead:'Service lead', auditor:'Auditor'};
const roleHelp = {
  practitioner:'Can create cases and work on cases assigned to them.',
  lead:'Can view all cases in this service, reassign them, close them and reopen them.',
  auditor:'Can read every case and its access history in this service. Cannot edit cases.'
};
const nations = ['England','Wales','Scotland','Northern Ireland'];
const site = 'https://suite.behaviouralintelligencelab.com';

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function box(cls, ...children) {
  const node = el('div',cls);
  node.append(...children);
  return node;
}
function button(label, click, cls = '', context = '') {
  const node = el('button',cls,label);
  node.type = click ? 'button' : 'submit';
  if (click) node.addEventListener('click',click);
  if (context) node.setAttribute('aria-label',label+' for '+context);
  return node;
}
function form(onSubmit) {
  const node = el('form','editor');
  node.method = 'post';
  node.autocomplete = 'off';
  node.addEventListener('submit', event => {
    event.preventDefault();
    if (node.isConnected && node.reportValidity()) onSubmit();
  });
  return node;
}
function details(entries) {
  const list = el('dl','admin-review');
  for (const [term,value] of entries) list.append(el('dt','',term),el('dd','',value));
  return list;
}
const hint = text => el('p','hint',text);
const tag = (on,yes='Active',no='Paused') => el('span',on?'tag teal':'tag warn',on?yes:no);
const accountFields = [
  ['name','Full name',140],
  ['email','Verified work email',254],
  ['userId','Suite user ID',36,'Use the ID shown after the person completes account setup.']
];
function setupHelp() {
  return box('hint',hint('Check the person’s verified work email and Suite user ID through a trusted channel. Never ask for their password or authenticator code.'),
    address('Account setup link','/client-setup.html'));
}
function address(label,path) {
  // Allow manual copying of public links without clipboard permission or leaving this session.
  const link = el('details','admin-address');
  const url = el('input');
  url.type = 'text';
  url.value = site+path;
  url.readOnly = true;
  url.setAttribute('aria-label',label);
  for (const event of ['focus','click']) url.addEventListener(event,()=>url.select());
  link.append(el('summary','',label),url);
  return link;
}
function card(label, state, subtitle, actions) {
  return box('admin-row',box('admin-info',box('tools',el('h3','',label),state),hint(subtitle)),
    box('tools',...actions));
}

// The owner directory holds service access metadata and aggregate staff counts.
// An older or incomplete response must never look like a verified empty register.
function currentServices(org) {
  const list = org.services;
  if (!Array.isArray(list) || list.length !== org.serviceCount ||
      new Set(list.map(s=>s?.id)).size !== list.length ||
      !list.every(s=>s && typeof s.id==='string' && s.id && typeof s.name==='string' &&
        typeof s.enabled==='boolean' && typeof s.held==='boolean' &&
        Object.hasOwn(purposes,s.purpose) && Object.hasOwn(scopes,s.scope) &&
        nations.includes(s.nation) && Number.isSafeInteger(s.staffCount) && s.staffCount>=0)) return null;
  return list;
}
function accessState(org,s) {
  if (s.held) return 'BIL hold';
  if (!org.enabled) return 'Organisation paused';
  return s.enabled ? 'Active' : 'Paused locally';
}
function ownerOverview(organisations, changeStatus, changeHold) {
  const groups = organisations.map(org=>({org,services:currentServices(org)}));
  const complete = groups.every(g=>g.services);
  let active=0, held=0, paused=0, assignments=0;
  for (const {org,services} of groups) {
    for (const s of services || []) {
      if (accessState(org,s)==='Active') {
        active++;
        assignments+=s.staffCount;
      } else {
        paused++;
        if (s.held) held++;
      }
    }
  }
  function stat(tone,label,count,caption,known=complete) {
    return box('md-stat md-'+tone,el('span','md-statlabel',label),
      el('strong','',known ? count.toLocaleString('en-GB') : '—'),
      el('small','',known ? caption : 'Refresh to check'));
  }
  const stats = box('md-stats owner-stats',
    stat('blue','Organisations',groups.length,groups.filter(g=>g.org.enabled).length+' enabled',true),
    stat('mint','Active services',active,'Across all clients'),
    stat('amber','Paused services',paused,held+' on BIL hold'),
    stat('blue','Staff assignments',assignments,'In active services'));
  const directory = box('panel owner-directory',el('h2','','Organisations and services'));
  if (!groups.length) {
    directory.append(hint('No organisations yet. Follow the three steps above to give your first client access.'));
    return [stats,directory];
  }
  if (!complete) directory.append(el('p','caution','Some service details are unavailable. Refresh before making changes.'));
  const search = el('input'), filter = el('select'), matches = el('p','hint'), list = box('owner-list');
  search.type='search';
  search.autocomplete='off';
  search.spellcheck=false;
  search.placeholder='Organisation or service name';
  search.setAttribute('aria-label','Search organisations and services');
  filter.setAttribute('aria-label','Filter by access status');
  for (const title of ['All statuses','Active','BIL hold','Paused locally','Organisation paused','Awaiting setup']) {
    filter.append(el('option','',title));
  }
  matches.setAttribute('role','status');
  directory.append(box('owner-filters',search,filter),matches,list);
  function render() {
    const term=search.value.trim().toLowerCase();
    const status=filter.value;
    const all=status==='All statuses';
    list.replaceChildren();
    let count=0;
    for (const {org,services} of groups) {
      const found=org.name.toLowerCase().includes(term);
      const visible=(services||[]).filter(s=>(found||s.name.toLowerCase().includes(term)) &&
        (all || accessState(org,s)===status || status==='Organisation paused' && !org.enabled));
      if (!visible.length && !(found && (all || status==='Organisation paused' && !org.enabled ||
        status==='Awaiting setup' && org.enabled && services?.length===0))) continue;
      count++;
      const summary = org.leadName+' · Administrator · '+org.serviceCount+' service'+(org.serviceCount===1?'':'s');
      const buttons=[button(org.enabled?'Pause organisation':'Resume organisation',()=>changeStatus(org),'',org.name)];
      const group=box('owner-group',card(org.name,tag(org.enabled,'Enabled','Paused'),summary,buttons));
      if (!services) group.append(hint('Refresh to check service access.'));
      else if (!services.length) group.append(hint('Awaiting setup by the organisation administrator.'));
      for (const s of visible) {
        const state=accessState(org,s);
        const detail = [purposes[s.purpose],s.nation,scopes[s.scope],
          s.staffCount+' staff assignment'+(s.staffCount===1?'':'s')].join(' · ');
        const row = box('owner-service',box('admin-info',el('strong','',s.name),hint(detail)),tag(state==='Active','Active',state));
        if (org.enabled && (s.held || s.enabled)) {
          row.append(button(s.held?'Release hold':'Place hold',()=>changeHold(org,s),'',s.name+' · '+org.name));
        } else {
          row.append(el('small','',org.enabled?'Administrator can resume':s.held?'Resume organisation first':s.enabled?'Reopens with organisation':'Also paused locally'));
        }
        group.append(row);
      }
      list.append(group);
    }
    matches.textContent = count ? 'Showing '+count+' of '+groups.length+' organisations' : 'No matches. Try another name or status.';
  }
  search.addEventListener('input',render);
  filter.addEventListener('change',render);
  render();
  return [stats,directory];
}

export function mountAdmin(root, data, {send,lock}) {
  const owner = data.owner === true;
  const shell = box('live-admin'), notice = el('p','notice'), error = el('p','error'), content = box('admin-content');
  notice.setAttribute('role','status');
  error.setAttribute('role','alert');
  error.tabIndex = -1;
  shell.append(notice,error,content);
  root.replaceChildren(shell);
  let busy = false, selected = null;
  const service = () => !owner && data.services.find(s => s.id === selected);

  function show(heading, info, actions, ...body) {
    if (busy) return;
    notice.textContent = error.textContent = '';
    const title = el('h1','',heading);
    title.tabIndex = -1;
    const label = owner ? 'BIL owner' : data.organisation+' · Organisation administrator';
    const header = box('stack-title',box('admin-heading',el('span','label',label),title),
      box('tools',...actions));
    content.replaceChildren(header,hint(info),...body);
    window.scrollTo(0,0);
    title.focus({preventScroll:true});
  }
  async function save(payload, message) {
    if (busy || !shell.isConnected) return;
    busy = true;
    content.inert = true;
    shell.setAttribute('aria-busy','true');
    error.textContent = '';
    notice.textContent = payload.action === 'overview' ? 'Checking access…' : 'Saving access changes…';
    try {
      const result = await send(payload);
      if (!shell.isConnected) return;
      if (result?.owner !== owner || !Array.isArray(owner ? result.organisations : result.services)) {
        lock();
        return;
      }
      data = result;
      content.inert = false;
      busy = false;
      home();
      notice.textContent = message;
    } catch (e) {
      if (!shell.isConnected) return;
      notice.textContent = '';
      error.textContent = e?.message || 'Unable to confirm this change. Check the current access list before trying again.';
      error.focus();
    } finally {
      busy = false;
      content.inert = false;
      shell.removeAttribute('aria-busy');
    }
  }

  // Every write requires a separate review of the exact people, scope and effect.
  function review({action, context, entries, effect, attestation, payload, success, back}) {
    const agree = el('input');
    agree.type = 'checkbox';
    agree.id = 'live-confirm';
    agree.required = true;
    const label = el('label','admin-check');
    label.htmlFor = agree.id;
    label.append(agree,el('span','',attestation));
    const confirmation = form(() => {
      if (agree.checked) save(payload,success);
    });
    confirmation.append(box('panel',el('h2','',context),details(entries),
      el('p','caution',effect),label),
      box('tools',button(action,null,'primary'),button(back?'Edit details':'Cancel',back || home)));
    if (back) confirmation.lastChild.append(button('Cancel',home,'link'));
    show(action,'Review the details before you confirm. No email will be sent.',[],confirmation);
  }

  function editor(title, info, specs, next, account = false, preset = {}) {
    const fields = box('fields'), controls = {};
    const entry = form(() => {
      const values = {}, entries = [];
      for (const [key,label] of specs) {
        const field = controls[key];
        const value = field.value.trim();
        const line = key === 'route' ? value.replace(/[\r\n]/g,'') : value;
        if (!value || /[\u0000-\u001f\u007f]/.test(line)) {
          field.setCustomValidity('Enter a valid '+label.toLowerCase()+'.');
          field.reportValidity();
          return;
        }
        if (key === 'userId' && !preset.id && service()?.staff?.some(s => s.id.toLowerCase() === value.toLowerCase())) {
          field.setCustomValidity('This person is already listed. Return to staff access to manage their role.');
          field.reportValidity();
          return;
        }
        values[key] = value;
        entries.push([label,field.tagName === 'SELECT' ? field.selectedOptions[0].textContent : value]);
      }
      review({...next(values),entries,back:open});
    });
    for (const [key,caption,limit,help] of specs) {
      const select = typeof limit === 'object';
      const field = el(select ? 'select' : key === 'route' ? 'textarea' : 'input');
      const label = el('label','',caption);
      field.id = label.htmlFor = 'live-'+key;
      field.autocomplete = 'off';
      field.spellcheck = false;
      field.required = true;
      field.addEventListener('input',()=>field.setCustomValidity(''));
      const group = box(['route','approvalRef','userId','role'].includes(key)?'field wide':'field',label,field);
      const description = hint(help || '');
      description.id = field.id+'-help';
      if (select) {
        for (const [value,text] of [['','Choose an option'],...Object.entries(limit)]) {
          const option = el('option','',text);
          option.value = value;
          field.append(option);
        }
      } else {
        field.maxLength = limit;
        if (key === 'email') field.type = 'email';
        if (key === 'userId') {
          field.pattern = '[0-9A-Fa-f]{8}(?:-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}';
          field.title = 'Paste the 36-character Suite user ID, including the hyphens.';
          field.readOnly = Boolean(preset.id);
        }
      }
      field.value = (key === 'userId' ? preset.id : preset[key]) || '';
      if (key === 'role') {
        const describe = () => { description.textContent = roleHelp[field.value] || help; };
        describe();
        field.addEventListener('change',describe);
        description.setAttribute('aria-live','polite');
      }
      if (help) {
        group.append(description);
        field.setAttribute('aria-describedby',description.id);
      }
      fields.append(group);
      controls[key] = field;
    }
    const panel = box('panel',fields);
    if (account) panel.prepend(setupHelp());
    entry.append(panel,box('tools',button('Review details',null,'primary'),button('Cancel',home)));
    function open() { show(title,info,[],entry); }
    open();
  }

  function grant() {
    editor('Add organisation','Use the details of the administrator nominated by this client.',
      [['organisation','Organisation name',160],...accountFields], v => ({
        action:'Grant organisation access', context:v.organisation,
        effect:v.name+' will be able to open services, manage staff access and read every case in the services they create. This activates access immediately. Billing is separate.',
        attestation:'I have verified this person’s identity and the organisation’s written authority for them to manage access.',
        payload:{action:'grant',...v},
        success:'Organisation access granted. Share the administrator sign-in link below so they can set up their first service.'
      }),true);
  }
  function createService() {
    editor('Add service','Use a separate service for each purpose, reporting route and group of authorised staff.',[
      ['name','Service name',160],
      ['purpose','Purpose',purposes,'Choose live casework for day-to-day cases or safeguarding for concerns.'],
      ['nation','UK nation',Object.fromEntries(nations.map(n => [n,n]))],
      ['scope','Who the service supports',scopes],
      ['route','Verified reporting route',2000,'Tell staff who to contact, how to report and where to escalate. Saving a case sends no referral.'],
      ['approvalRef','Written approval reference',240,'Use the reference for your organisation’s approval. Leave out client and patient details.']
    ],v => ({
      action:'Create and enable service', context:data.organisation,
      effect:'This opens the service for real records immediately. You will be its first service lead. Add each authorised colleague separately.',
      attestation:'I confirm written approval for this purpose and scope. We have tested access, reporting, incident response and recovery, verified the route and agreed our privacy and retention arrangements.',
      payload:{action:'createService',...v}, success:'Service enabled. Choose Manage staff to give colleagues access.'
    }));
  }
  function changeStatus(item) {
    const enabled = !item.enabled;
    const type = owner ? 'organisation' : 'service';
    const action = (enabled?'Resume ':'Pause ')+type;
    const scope = owner ? 'the organisation’s enabled services' : 'this service';
    review({
      action,context:item.name,
      entries:owner ? [['Administrator',item.leadName],['Services',item.serviceCount]] :
        [['Organisation',data.organisation],['Purpose',purposes[item.purpose]],['Reporting route',item.route],
          ['Assigned staff',item.staff.filter(p=>p.active).map(p=>p.name+' · '+roles[p.role]).join('\n') || 'None']],
      effect:enabled ? 'Existing active staff will regain their assigned access to '+scope+'.' :
        'This will stop access to '+scope+'. Arrange cover for outstanding work and use your agreed alternative reporting route.',
      attestation:enabled ? 'I have checked current authorisation, staff access and readiness to resume.' :
        'I am authorised to pause access and have arranged handover.',
      payload:owner ? {action:'organisationStatus',orgId:item.id,enabled} : {action:'serviceStatus',service:item.id,enabled},
      success:item.name+(enabled?' resumed.':' paused.')
    });
  }
  function changeHold(org,s) {
    if (!owner || !org.enabled || (!s.held && !s.enabled)) return;
    const held = !s.held;
    review({
      action:held?'Place service on hold':'Release service hold',context:s.name,
      entries:[['Organisation',org.name],['Administrator',org.leadName],['Purpose',purposes[s.purpose]],
        ['UK nation',s.nation],['Scope',scopes[s.scope]],['Staff assignments',s.staffCount]],
      effect:held ? 'This stops staff access to this service. Only BIL can release the hold. Other services will stay as they are.' :
        'This reopens the service. Staff with active assignments will regain access.',
      attestation:held ? 'I am authorised to place this service on hold and have arranged cover for outstanding work.' :
        'I have checked authorisation, staff access and readiness to reopen this service.',
      payload:{action:'ownerServiceHold',orgId:org.id,service:s.id,held},
      success:org.name+' · '+s.name+(held?' placed on hold.':' reopened.')
    });
  }
  function staffEditor(s, member) {
    const title = !member ? 'Add staff member' : member.active ? 'Change staff role' : 'Restore staff access';
    editor(title,s.name+' · '+purposes[s.purpose]+'. Verify the person and choose the access they need.',
      [...accountFields,['role','Role',roles,'Choose the least access needed for this service.']],v => ({
        action:member ? title : 'Grant staff access', context:s.name,
        effect:roleHelp[v.role]+(s.enabled ? ' This takes effect immediately.' : ' Access takes effect when this service resumes.'),
        attestation:'I have checked this person’s identity and their authority to hold this role for this service.',
        payload:{action:'setStaff',service:s.id,...v},success:'Staff access updated for '+s.name+'.'
      }),true,member);
  }
  function remove(s,member) {
    review({
      action:'Remove staff access', context:s.name,
      entries:[['Staff member',member.name],['Suite user ID',member.id],['Role',roles[member.role]]],
      effect:'This removes access to this service only. Ask a service lead to check and reassign outstanding work.',
      attestation:'I am authorised to remove this person’s access and have arranged handover.',
      payload:{action:'removeStaff',service:s.id,userId:member.id},success:'Staff access removed for '+s.name+'.'
    });
  }

  function home() {
    const s = service();
    const actions = [button('Refresh',()=>save({action:'overview'},'Access list refreshed.'))];
    if (!owner) actions.push(button('Sign in to live casework',()=>lock(),'link'));
    if (s) {
      actions.unshift(button('All services',()=>{ selected=null; home(); }), button('Add staff member',()=>staffEditor(s),'primary'));
      const rows = s.staff.map(person => {
        const buttons = person.admin ? [el('span','tag','Organisation administrator')] :
          [button(person.active?'Change role':'Restore access',()=>staffEditor(s,person),'',person.name)];
        if (person.active && !person.admin) buttons.push(button('Remove access',()=>remove(s,person),'',person.name));
        return card(person.name,tag(person.active,'Assigned','Removed'),roles[person.role]+' · '+person.id,buttons);
      });
      const serviceInfo = box('panel',box('pair',el('h2','','Service details'),tag(s.enabled)),
        details([['Purpose',purposes[s.purpose]],['Reporting route',s.route]]));
      if (!s.enabled) serviceInfo.append(el('p','caution','This service is paused. Any staff assignments take effect when it resumes. If BIL placed a hold, only the BIL owner can release it.'));
      show(s.name,s.nation+' · '+scopes[s.scope],actions,serviceInfo,box('panel',el('h2','','Staff access'),...rows));
      return;
    }
    selected = null;
    actions.unshift(button(owner?'Add organisation':'Add service',owner?grant:createService,'primary'));
    const steps = el('ol','admin-steps');
    const guide = owner ? [
      ['Share the setup link','Ask the client’s nominated administrator to verify their work email and set up two-step sign-in.'],
      ['Add the organisation','Check their authority, verified email and Suite user ID. Select Add organisation and review the details.'],
      ['Hand over access','Send the administrator their sign-in link. They create approved services and assign staff.']
    ] : [
      ['Set up a service','Confirm written approval and the route staff should use for reporting.'],
      ['Assign staff','Check each colleague’s email and Suite user ID once they have set up their account.'],
      ['Start casework','Authorised staff sign in and choose their service.']
    ];
    for (const [title,copy] of guide) {
      const item = el('li');
      item.append(el('h3','',title),hint(copy));
      steps.append(item);
    }
    steps.children[owner ? 0 : 1].append(address('Account setup link','/client-setup.html'));
    steps.lastChild.append(owner ? address('Administrator sign-in link','/safeguarding.html#manage') :
      address('Staff sign-in link','/safeguarding.html'));
    if (owner) {
      const [stats,directory]=ownerOverview(data.organisations,changeStatus,changeHold);
      const guide=el('details','owner-setup');
      guide.open=!data.organisations.length || data.organisations.some(o=>o.serviceCount===0);
      guide.append(el('summary','','Set up a new client licence'),steps);
      show('Organisation overview','Manage access across all clients. Individual case records stay with each organisation.',
        actions,stats,guide,directory);
      return;
    }
    const directory = box('panel',el('h2','','Service access'));
    if (!data.services.length) directory.append(hint('Add your first approved service, then select Manage staff to assign roles.'));
    for (const item of data.services) {
      const toggle = button(item.enabled?'Pause':'Resume',()=>changeStatus(item),'',item.name);
      const summary = [purposes[item.purpose],item.nation,scopes[item.scope]].join(' · ');
      const manage = () => { selected=item.id; home(); };
      directory.append(card(item.name,tag(item.enabled),summary,[button('Manage staff',manage,'',item.name),toggle]));
    }
    if (data.services.some(item=>!item.enabled)) directory.append(hint('If BIL placed a service on hold, the BIL owner must release it before it can reopen.'));
    show('Services and staff','Manage who can use each service in your organisation. No case information belongs on this page.',actions,steps,directory);
  }
  home();
}
