/* Structured professional review. No scoring, inference engine or network calls. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BILMarac = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const VERSION = 1;
  const PATTERNS = ['Coercive control', 'Post-separation abuse', 'Stalking / harassment', 'Economic abuse', 'Technology-facilitated abuse', 'Threats / intimidation', 'Child-related control', 'Use of systems / proceedings', 'Physical / sexual abuse'];
  const KINDS = ['Reported account', 'Direct observation', 'Documented record', 'Professional interpretation'];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => 'MR-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
  const text = value => typeof value === 'string' ? value.trim() : '';
  const required = (data, fields) => fields.filter(key => !text(data[key]));
  const dateValid = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(value + 'T12:00:00Z').getTime()) && new Date(value + 'T12:00:00Z').toISOString().slice(0,10) === value;
  function empty() {
    return {version:VERSION, survivor:{voice:'',outcomes:'',safeContact:'',advocate:'',participation:'',accessNeeds:'',feedback:'',sharing:''},
      context:{stage:'Not recorded',patterns:[],account:'',perpetrator:'',impact:'',interpretation:'',uncertainty:''},
      children:[], evidence:[], conflicts:[], actions:[],
      decision:{assessment:'',rationale:'',assessor:'',reviewDate:'',survivorResponse:''}};
  }
  function normalise(value) {
    const base = empty();
    if (!value || typeof value !== 'object') return base;
    for (const section of ['survivor','context','decision']) {
      for (const key of Object.keys(base[section])) {
        if (key !== 'patterns' && typeof value[section]?.[key] === 'string') base[section][key] = value[section][key];
      }
    }
    base.context.patterns = (Array.isArray(value.context?.patterns) ? value.context.patterns : []).filter(x => PATTERNS.includes(x));
    for (const key of ['children','evidence','conflicts','actions']) base[key] = Array.isArray(value[key]) ? clone(value[key]) : [];
    return base;
  }
  function addEvidence(review, entry) {
    if (required(entry,['agency','author','date','kind','account']).length) throw new Error('Add the agency, author or role, event date, source type and account.');
    if (!dateValid(entry.date) || !KINDS.includes(entry.kind)) throw new Error('Choose a valid event date and source type.');
    if (entry.corrects && !review.evidence.some(x => x.id === entry.corrects)) throw new Error('Choose an existing account to correct.');
    const next = clone(review);
    next.evidence.push({...entry,id:uid(),recordedAt:new Date().toISOString()});
    return next;
  }
  function addConflict(review, item) {
    if (required(item,['left','right','question','owner','due','interim']).length) throw new Error('Record two accounts, the disputed question, reviewer, review date and interim safety action.');
    if (item.left === item.right || ![item.left,item.right].every(id => review.evidence.some(e => e.id === id))) throw new Error('Select two different recorded accounts.');
    if (!dateValid(item.due)) throw new Error('Choose a valid review date.');
    const next = clone(review);
    next.conflicts.push({...item,id:uid(),status:'Open',resolution:'',resolvedBy:'',resolvedAt:''});
    return next;
  }
  function resolveConflict(review, id, data) {
    if (required(data,['resolution','resolvedBy']).length) throw new Error('Record who reviewed the disagreement and their rationale, including any remaining uncertainty.');
    const next = clone(review), item = next.conflicts.find(x => x.id === id);
    if (!item || item.status !== 'Open') throw new Error('This disagreement is not open. Add a new review if further information changes the position.');
    Object.assign(item,{status:'Reviewed',resolution:text(data.resolution),resolvedBy:text(data.resolvedBy),resolvedAt:new Date().toISOString()});
    return next;
  }
  function addAction(review, item) {
    if (required(item,['person','concern','action','agency','owner','due']).length) throw new Error('Record the affected person, concern, action, accountable agency and person, and due date.');
    if (!dateValid(item.due)) throw new Error('Choose a valid action due date.');
    const next = clone(review);
    next.actions.push({...item,id:uid(),status:'Open',completion:'',completedBy:'',completedAt:''});
    return next;
  }
  function completeAction(review,id,data) {
    if (required(data,['completion','completedBy']).length) throw new Error('Completion needs evidence or an official-record reference and the reviewing professional.');
    const next = clone(review), item = next.actions.find(x => x.id === id);
    if (!item || item.status !== 'Open') throw new Error('This action is not open.');
    Object.assign(item,{status:'Completed',completion:text(data.completion),completedBy:text(data.completedBy),completedAt:new Date().toISOString()});
    return next;
  }
  function updateChild(review,id,data) {
    if(required(data,['voice','needs','updatedBy']).length)throw new Error('Record the child’s voice or reason unavailable, individual needs and the updating professional.');
    const next=clone(review),child=next.children.find(x=>x.id===id);
    if(!child)throw new Error('Child record not found.');
    const previous={...child};delete previous.history;
    child.history=[...(child.history||[]),previous];
    for(const key of ['age','voice','needs','impact','support','response'])child[key]=text(data[key]);
    child.updatedBy=text(data.updatedBy);child.updatedAt=new Date().toISOString();
    return next;
  }
  function gaps(review) {
    const m = normalise(review), result = [];
    if (!m.survivor.voice || !m.survivor.participation) result.push('Record the survivor’s account, or why it has not been obtained and the safe plan to seek it.');
    if (!m.survivor.safeContact) result.push('Safe contact arrangements have not been recorded.');
    if (!m.decision.assessor || !m.decision.rationale) result.push('The professional review needs an assessor and decision rationale.');
    if (!m.decision.reviewDate) result.push('Agree the next professional review date.');
    const open = m.conflicts.filter(x=>x.status === 'Open').length;
    if (open) result.push(`${open} disagreement${open===1?' remains':'s remain'} open. Keep the accounts and interim actions visible.`);
    m.children.forEach(c=>{if (!c.voice || !c.needs) result.push(`${c.reference || 'Child'}: record their own voice or the reason it is unavailable, and their individual needs.`);});
    return result;
  }
  function field(id,label,value='',type='textarea',options=[],requiredField=false) {
    const attrs = `id="${esc(id)}" name="${esc(id)}" ${requiredField?'required':''}`;
    const control = type === 'textarea' ? `<textarea ${attrs} maxlength="6000">${esc(value)}</textarea>` : type === 'select' ? `<select ${attrs}>${options.map(o=>{const val=typeof o==='string'?o:o.value, lab=typeof o==='string'?o:o.label;return `<option value="${esc(val)}" ${val===value?'selected':''}>${esc(lab)}</option>`;}).join('')}</select>` : `<input ${attrs} type="${type}" value="${esc(value)}" ${type==='text'?'maxlength="300"':''}>`;
    return `<div class="field"><label for="${esc(id)}">${esc(label)}${requiredField?' *':''}</label>${control}</div>`;
  }
  const fact = (label,value) => `<div class="marac-fact"><strong>${esc(label)}</strong><div>${esc(value || 'Not recorded')}</div></div>`;
  const section = (n,title,description,content,open=false) => `<details class="marac-section" ${open?'open':''}><summary><span class="marac-step">${n}</span>${esc(title)}</summary><div class="marac-section-body"><p class="marac-help">${esc(description)}</p>${content}</div></details>`;
  function childCard(ch){
    const fields={age:'Age / developmental stage',voice:'Own words / communication / source or reason unavailable',needs:'Individual needs and accessible support',impact:'Daily impact and safety concerns',support:'Trusted adult / protective support',response:'Professional response and follow-up'};
    return `<article class="marac-entry"><h3>${esc(ch.reference)} <span class="status">${esc(ch.age||'Age not recorded')}</span></h3>${fact('Voice / communication / source',ch.voice)}${fact('Individual needs and access support',ch.needs)}${fact('Daily impact and safety concerns',ch.impact)}${fact('Trusted adult / protective support',ch.support)}${fact('Professional response and follow-up',ch.response)}<details><summary>Update this child’s record</summary><form data-child="${esc(ch.id)}">${Object.entries(fields).map(([key,label])=>field('child-'+ch.id+'-'+key,label,ch[key],key==='age'?'text':'textarea',[],['voice','needs'].includes(key))).join('')}${field('child-'+ch.id+'-updatedBy','Updating professional / agency','','text',[],true)}<button class="btn secondary small" type="submit">Save child update</button></form></details>${ch.history?.length?`<details><summary>Previous child records (${ch.history.length})</summary>${ch.history.map(h=>fact('Previous voice / needs / response',[h.voice,h.needs,h.response].join('\n'))).join('')}</details>`:''}</article>`;
  }
  function render(c) {
    if (c.id === 'new') return '<div class="empty">Save the case before opening the MARAC review.</div>';
    const m=normalise(c.marac), checks=gaps(m);
    const accountOptions = [{value:'',label:'Choose an account'},...m.evidence.map((e,i)=>({value:e.id,label:`${i+1}. ${e.agency} · ${e.date} · ${e.kind}`}))];
    let html=`<div id="maracWorkspace"><div class="marac-heading"><div><span class="status">Professional review</span><h2>Earlier recognition. A shared account. Clear actions.</h2><p class="marac-help">Keep the survivor’s wishes, each child’s experience and the source of every account alongside your professional judgement.</p></div><a class="btn secondary small" href="marac-assurance.html">Delivery &amp; assurance</a></div>
      <div class="notice"><b>Evaluation build · sample information only.</b> This record stays in this browser and is included in case exports. It is not automatically sent to AI or another agency. Follow local safeguarding procedures immediately where needed; do not wait for a completed review or MARAC meeting.</div>
      <div class="marac-stats"><span><b>${m.children.length}</b> child records</span><span><b>${m.evidence.length}</b> sourced accounts</span><span><b>${m.conflicts.filter(x=>x.status==='Open').length}</b> open disagreements</span><span><b>${m.actions.filter(x=>x.status==='Open').length}</b> open actions</span></div>
      <div class="marac-checks"><b>Recording reminders · not a risk assessment</b><ul>${checks.length?checks.map(x=>`<li>${esc(x)}</li>`).join(''):'<li>Core review fields are present. This does not establish safety, accuracy or readiness for live use.</li>'}</ul></div>
      <div id="maracStatus" role="status" aria-live="polite" tabindex="-1"></div><form id="maracMain">`;
    html += section('01','Survivor voice & safe involvement','Record their own words separately from professional interpretation. An unavailable account is an information gap; it does not imply agreement.',
      field('m-survivor-voice','Their words, concerns and what feels unsafe',m.survivor.voice)+
      field('m-survivor-outcomes','What they want to happen / what would improve safety',m.survivor.outcomes)+
      `<div class="row">${field('m-survivor-participation','How and when views were sought / reason unavailable and safe follow-up plan',m.survivor.participation)}${field('m-survivor-advocate','IDVA / independent advocate and agreed role',m.survivor.advocate)}</div>`+
      field('m-survivor-safeContact','Safe contact method, timing, restrictions and who may make contact',m.survivor.safeContact)+
      field('m-survivor-accessNeeds','Language, disability, communication and cultural needs',m.survivor.accessNeeds)+
      field('m-survivor-sharing','Information-sharing restrictions, rationale and local governance reference',m.survivor.sharing)+
      field('m-survivor-feedback','How decisions will be explained safely and feedback sought',m.survivor.feedback),true);
    html += section('02','Pattern, perpetrator behaviour & context','Record acts, timing and impact. Separation or a calm presentation does not establish that abuse has ended. These categories organise questions; they do not determine abuse, credibility or risk.',
      field('m-context-stage','Relationship / separation context',m.context.stage,'select',['Not recorded','Together','Planning separation','Recently separated','Ongoing post-separation contact','Other / uncertain'])+
      `<fieldset class="marac-patterns"><legend>Areas reported or needing professional exploration</legend>${PATTERNS.map(p=>`<label><input type="checkbox" name="m-pattern" value="${esc(p)}" ${m.context.patterns.includes(p)?'checked':''}>${esc(p)}</label>`).join('')}</fieldset>`+
      field('m-context-account','What changed over time? Include dates and source-account references',m.context.account)+
      field('m-context-perpetrator','Reported perpetrator acts, tactics, access and responses to previous interventions',m.context.perpetrator)+
      field('m-context-impact','Impact on daily life, autonomy, contact arrangements and safety',m.context.impact)+
      field('m-context-interpretation','Professional interpretation, alternatives and implications for intervention',m.context.interpretation)+
      field('m-context-uncertainty','Missing information / competing explanations / limits',m.context.uncertainty));
    html += section('03','Professional decision & review','The responsible practitioner records the decision, source-based rationale and follow-up. This page does not assign a risk score, decide referral eligibility or choose interventions.',
      field('m-decision-assessment','Assessment / referral / escalation decision and local procedure used',m.decision.assessment)+
      field('m-decision-rationale','Why this response? Link evidence, survivor wishes, each child and unresolved accounts',m.decision.rationale)+
      `<div class="row">${field('m-decision-assessor','Responsible practitioner and agency',m.decision.assessor,'text')}${field('m-decision-reviewDate','Next review date',m.decision.reviewDate,'date')}</div>`+
      field('m-decision-survivorResponse','Agreement or disagreement with survivor wishes, reason and safe feedback plan',m.decision.survivorResponse));
    html += '<button class="btn" type="submit">Save MARAC review</button></form>';
    html += section('04','Each child’s voice & individual needs','Create a separate entry for each child. Record their own words, non-verbal communication or why their view is not yet available. Assess their needs individually, including siblings.',
      m.children.map(childCard).join('')+
      `<form id="maracChild" class="marac-add"><h3>Add an individual child record</h3><div class="row">${field('ch-reference','Sample child reference','','text',[],true)}${field('ch-age','Age / developmental stage','','text')}</div>${field('ch-voice','Own words / communication method / who obtained them / date / reason unavailable','','textarea',[],true)}${field('ch-needs','Individual needs and accessible support','','textarea',[],true)}${field('ch-impact','Daily impact, contact arrangements and safety concerns')}${field('ch-support','Trusted adult / protective support')}${field('ch-response','Professional response / follow-up (assign accountable actions below)')}<button class="btn secondary" type="submit">Add child record</button></form>`);
    html += section('05','Source accounts & information conflicts','Keep each agency’s original account. A newer account or a majority view does not automatically override another. Corrections are appended and linked. Disagreements remain visible in the report.',
      m.evidence.map((e,i)=>`<article class="marac-entry"><h3>Account ${i+1} · ${esc(e.agency)}</h3><p class="marac-meta">${esc(e.date)} · ${esc(e.author)} · ${esc(e.kind)}</p>${fact('Account',e.account)}${fact('Limits / reference',e.limits)}<small>Recorded ${esc(e.recordedAt)}${e.corrects?` · Corrects account ${m.evidence.findIndex(x=>x.id===e.corrects)+1}; original retained`:''}</small></article>`).join('')+
      `<form id="maracEvidence" class="marac-add"><h3>Add a sourced account</h3><div class="row">${field('ev-agency','Agency / source','','text',[],true)}${field('ev-author','Author / role','','text',[],true)}${field('ev-date','Event / account date','','date',[],true)}${field('ev-kind','Source type',KINDS[0],'select',KINDS,true)}</div>${field('ev-account','Original account / observation','','textarea',[],true)}${field('ev-limits','Source reference, limitations and what remains unverified')}${field('ev-corrects','Correction to an earlier account (optional)','','select',[{value:'',label:'New account'},...accountOptions.slice(1)])}<button class="btn secondary" type="submit">Add sourced account</button></form>`+
      m.conflicts.map(cf=>`<article class="marac-entry"><h3>${esc(cf.question)} <span class="status">${esc(cf.status)}</span></h3><p>Accounts ${m.evidence.findIndex(x=>x.id===cf.left)+1} and ${m.evidence.findIndex(x=>x.id===cf.right)+1} · ${esc(cf.owner)} · review ${esc(cf.due)}</p>${fact('Interim safety action',cf.interim)}${cf.status==='Open'?`<form data-conflict="${esc(cf.id)}">${field('cf-who-'+cf.id,'Reviewing professional','','text',[],true)}${field('cf-why-'+cf.id,'Review rationale / evidence checked / remaining uncertainty','','textarea',[],true)}<button class="btn secondary small" type="submit">Record review of disagreement</button></form>`:fact('Review rationale',cf.resolution)+fact('Reviewed by',cf.resolvedBy+' · '+cf.resolvedAt)}</article>`).join('')+
      `<form id="maracConflict" class="marac-add"><h3>Record a disagreement</h3><div class="row">${field('cf-left','First account','','select',accountOptions,true)}${field('cf-right','Second account','','select',accountOptions,true)}</div>${field('cf-question','What is disputed or inconsistent?','','textarea',[],true)}<div class="row">${field('cf-owner','Responsible professional / agency','','text',[],true)}${field('cf-due','Review due','','date',[],true)}</div>${field('cf-interim','Interim safety action while the information is checked','','textarea',[],true)}<button class="btn secondary" type="submit">Record disagreement</button></form>`);
    html += section('06','Accountable actions & outcomes','Connect each intervention to the recorded concern and affected person. The named professional agrees the action; completion requires a recorded outcome or evidence reference.',
      m.actions.map(a=>`<article class="marac-entry"><h3>${esc(a.action)} <span class="status">${esc(a.status)}</span></h3>${fact('Person and concern',a.person+' · '+a.concern)}${fact('Accountable owner',a.owner+' · '+a.agency+' · due '+a.due)}${a.status==='Open'?`<form data-action="${esc(a.id)}">${field('ac-who-'+a.id,'Completion reviewed by','','text',[],true)}${field('ac-proof-'+a.id,'Outcome, completion evidence or official-record reference','','textarea',[],true)}<button class="btn secondary small" type="submit">Record completion</button></form>`:fact('Completion evidence',a.completion)+fact('Reviewed by',a.completedBy+' · '+a.completedAt)}</article>`).join('')+
      `<form id="maracAction" class="marac-add"><h3>Add an agreed action</h3>${field('ac-person','Affected adult / child reference','','text',[],true)}${field('ac-concern','Concern / source account / disagreement addressed','','textarea',[],true)}${field('ac-action','Agreed intervention or next action','','textarea',[],true)}<div class="row">${field('ac-agency','Accountable agency','','text',[],true)}${field('ac-owner','Named owner','','text',[],true)}${field('ac-due','Due date','','date',[],true)}</div><button class="btn secondary" type="submit">Add accountable action</button></form>`);
    return html+'</div>';
  }
  function bind(container,c,commit) {
    const initial=normalise(c.marac);
    const val=id=>text(container.querySelector('#'+id)?.value);
    const readMain=()=>{
      const m=clone(initial);
      for(const group of ['survivor','context','decision']) for(const key of Object.keys(m[group])) if(key!=='patterns') m[group][key]=val('m-'+group+'-'+key);
      m.context.patterns=[...container.querySelectorAll('[name="m-pattern"]:checked')].map(e=>e.value);
      return m;
    };
    const collect=(prefix,keys)=>Object.fromEntries(keys.map(k=>[k,val(prefix+'-'+k)]));
    const error=e=>{const box=container.querySelector('#maracStatus');box.textContent=e.message;box.className='marac-error';box.focus();};
    const handle=(form,fn,label)=>{if(form)form.addEventListener('submit',e=>{e.preventDefault();try{const next=fn(readMain());commit(next,label);}catch(err){error(err);}});};
    handle(container.querySelector('#maracMain'),m=>m,'MARAC review saved');
    handle(container.querySelector('#maracChild'),m=>{
      const ch=collect('ch',['reference','age','voice','needs','impact','support','response']);
      if(required(ch,['reference','voice','needs']).length)throw new Error('Record the child reference, voice or reason unavailable, and individual needs.');
      if(m.children.some(x=>x.reference.toLowerCase()===ch.reference.toLowerCase()))throw new Error('This child reference is already recorded. Use a distinct reference for each child.');
      m.children.push({...ch,id:uid(),recordedAt:new Date().toISOString()});return m;
    },'Individual child record added');
    handle(container.querySelector('#maracEvidence'),m=>addEvidence(m,collect('ev',['agency','author','date','kind','account','limits','corrects'])),'Source account added; originals retained');
    handle(container.querySelector('#maracConflict'),m=>addConflict(m,collect('cf',['left','right','question','owner','due','interim'])),'Information disagreement recorded');
    handle(container.querySelector('#maracAction'),m=>addAction(m,collect('ac',['person','concern','action','agency','owner','due'])),'Accountable action added');
    container.querySelectorAll('[data-conflict]').forEach(f=>handle(f,m=>resolveConflict(m,f.dataset.conflict,{resolvedBy:val('cf-who-'+f.dataset.conflict),resolution:val('cf-why-'+f.dataset.conflict)}),'Disagreement reviewed; both accounts retained'));
    container.querySelectorAll('[data-action]').forEach(f=>handle(f,m=>completeAction(m,f.dataset.action,{completedBy:val('ac-who-'+f.dataset.action),completion:val('ac-proof-'+f.dataset.action)}),'Action completion recorded'));
    container.querySelectorAll('[data-child]').forEach(f=>handle(f,m=>updateChild(m,f.dataset.child,collect('child-'+f.dataset.child,['age','voice','needs','impact','support','response','updatedBy'])),'Individual child record updated; previous version retained'));
  }
  function report(value) {
    const m=normalise(value), line=(label,value)=>`${label}: ${value || 'Not recorded'}`;
    return ['MARAC PROFESSIONAL REVIEW — EVALUATION RECORD',
      'No automated risk score, credibility decision or referral threshold. Professional review and local procedure remain required.',
      '\nSURVIVOR VOICE & SAFE INVOLVEMENT',...Object.entries(m.survivor).map(([k,v])=>line(({voice:'Own words',outcomes:'Desired outcomes',safeContact:'Safe contact',advocate:'Advocate',participation:'Participation / follow-up',accessNeeds:'Access needs',feedback:'Safe feedback',sharing:'Sharing restrictions / rationale'})[k],v)),
      '\nPATTERN & CONTEXT',...Object.entries(m.context).map(([k,v])=>line(({stage:'Separation context',patterns:'Areas for exploration',account:'Change over time',perpetrator:'Reported perpetrator behaviour',impact:'Impact',interpretation:'Professional interpretation',uncertainty:'Uncertainty'})[k],Array.isArray(v)?v.join('; '):v)),
      '\nEACH CHILD',m.children.length?m.children.map(c=>[line('Reference',c.reference),line('Age / stage',c.age),line('Voice / source',c.voice),line('Needs',c.needs),line('Impact',c.impact),line('Support',c.support),line('Response',c.response)].join('\n')).join('\n\n'):'No child records. Confirm whether children are affected; do not infer absence.',
      '\nSOURCE ACCOUNTS (originals retained)',m.evidence.map((e,i)=>[`Account ${i+1} [${e.id}]`,line('Agency / author',e.agency+' / '+e.author),line('Event date',e.date),line('Recorded at',e.recordedAt),line('Type',e.kind),line('Account',e.account),line('Limits',e.limits),line('Corrects account ID',e.corrects)].join('\n')).join('\n\n')||'No source accounts recorded.',
      '\nINFORMATION DISAGREEMENTS',m.conflicts.map(cf=>[line('Question',cf.question),line('Account IDs',cf.left+' / '+cf.right),line('Status',cf.status),line('Reviewer / due',cf.owner+' / '+cf.due),line('Interim safety action',cf.interim),line('Review rationale',cf.resolution),line('Reviewed by / at',cf.resolvedBy+' / '+cf.resolvedAt)].join('\n')).join('\n\n')||'No disagreements recorded; this does not establish agreement.',
      '\nACCOUNTABLE ACTIONS',m.actions.map(a=>[line('Affected person',a.person),line('Concern',a.concern),line('Action',a.action),line('Owner / agency',a.owner+' / '+a.agency),line('Due / status',a.due+' / '+a.status),line('Completion evidence',a.completion),line('Completion reviewed by / at',a.completedBy+' / '+a.completedAt)].join('\n')).join('\n\n')||'No actions recorded.',
      '\nPROFESSIONAL DECISION',...Object.entries(m.decision).map(([k,v])=>line(({assessment:'Decision / procedure',rationale:'Rationale',assessor:'Responsible professional',reviewDate:'Next review',survivorResponse:'Survivor wishes / feedback'})[k],v)),
      '\nRECORDING GAPS',gaps(m).join('\n')||'Core fields are present. Completeness does not establish safety or accuracy.'
    ].join('\n');
  }
  function demo() {
    const m=empty();
    m.survivor={voice:'Sample adult A: “The calls have changed, but I still feel watched.”',outcomes:'Safe arrangements for contact; retain control over how services communicate.',safeContact:'Synthetic example: agreed call via advocate only; do not leave voicemail.',advocate:'Sample IDVA role; no real professional assigned.',participation:'Scenario account represented through an advocate. Agree a safe follow-up before further contact.',accessNeeds:'Ask privately about interpretation and communication preferences.',feedback:'Advocate to explain proposed actions through agreed safe channel.',sharing:'Review purpose, minimum necessary information and local sharing protocol.'};
    m.context={stage:'Recently separated',patterns:['Post-separation abuse','Technology-facilitated abuse','Child-related control'],account:'Sample scenario: repeated contact has shifted from calls to child handover arrangements.',perpetrator:'Reported monitoring of shared accounts and repeated unplanned appearances. These are accounts to examine, not established findings.',impact:'Adult reports changing routines; two children describe different experiences around handovers.',interpretation:'Review the reported pattern across agencies and changes after separation; avoid treating reduced reported incidents as evidence of safety.',uncertainty:'Access to shared accounts and current contact arrangements are not yet independently established.'};
    m.children=[{id:'EXAMPLE-C1',reference:'Child A',age:'9',voice:'Sample school account: “I worry about who will collect me.”',needs:'Predictable, safely agreed collection arrangements; age-appropriate opportunity to speak privately.',impact:'Reported difficulty concentrating around handover days.',support:'Trusted school safeguarding adult.',response:'Seek an individual view and agree any response through local safeguarding procedures.'},{id:'EXAMPLE-C2',reference:'Child B',age:'4',voice:'Own account not yet obtained. Plan developmentally appropriate communication with a trained practitioner.',needs:'Separate assessment of routines and communication support.',impact:'Impact not yet established; do not assume the same experience as Child A.',support:'Identify a safe trusted adult.',response:'Assign a named practitioner to obtain their experience safely.'}];
    m.evidence=[{id:'EXAMPLE-E1',agency:'Sample police team',author:'Scenario officer',date:'2026-11-02',kind:'Documented record',account:'No new incidents recorded in the police log during the last fortnight.',limits:'Absence of a police record does not establish absence of abuse.',recordedAt:'2026-11-04T10:00:00Z',corrects:''},{id:'EXAMPLE-E2',agency:'Sample advocacy service',author:'Scenario IDVA',date:'2026-11-03',kind:'Reported account',account:'Adult reports ongoing monitoring and unplanned attendance at handovers after separation.',limits:'Record the adult’s words; verify details without unsafe contact.',recordedAt:'2026-11-04T11:00:00Z',corrects:''}];
    m.conflicts=[{id:'EXAMPLE-CF1',left:'EXAMPLE-E1',right:'EXAMPLE-E2',question:'Does a reduction in recorded incidents reflect reduced contact, or changed tactics / reporting?',owner:'Scenario safeguarding lead — assignment to be confirmed',due:'2026-11-06',interim:'Review safe contact with the advocate and existing safety arrangements while accounts are checked; use local escalation procedures as needed.',status:'Open',resolution:'',resolvedBy:'',resolvedAt:''}];
    m.actions=[{id:'EXAMPLE-A1',person:'Child A',concern:'School collection concerns in the sample account',action:'Obtain the child’s view and review safe collection arrangements with the appropriate professionals.',agency:'Sample education service',owner:'Scenario school safeguarding lead',due:'2026-11-06',status:'Open',completion:'',completedBy:'',completedAt:''}];
    return m;
  }
  return {VERSION,PATTERNS,KINDS,empty,normalise,addEvidence,addConflict,resolveConflict,addAction,completeAction,updateChild,gaps,render,bind,report,demo,esc,field};
});
