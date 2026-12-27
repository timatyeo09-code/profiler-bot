(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const lenses = [
    ['change', 'Change', 'Behavioural change', '#59e4cc'],
    ['priorities', 'Priorities', 'Needs, values & decisions', '#69bbff'],
    ['axes', 'Six Axis', 'Six Axis review', '#9c9bff'],
    ['consistency', 'Consistency', 'Account consistency', '#d398ff'],
    ['language', 'Language', 'Language & meaning', '#ff8aba'],
    ['safety', 'Safety', 'Safety & support', '#ffaa77'],
    ['alternatives', 'Alternatives', 'Other explanations', '#efcf70'],
    ['questions', 'Questions', 'What to ask next', '#79dd9a']
  ];
  const cases = new Map(window.BILNetworkExamples.map(item => [item.id, item]));
  const selections = new Map();
  const auth = window.BILAuth;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const mobile = matchMedia('(max-width:745px)');
  const login = '/login.html?next=%2Fevidence-network.html%3Freview%3D1';
  const dialog = $('dialog'), detail = $('detail');
  let item, agents, active, graph, paused = false, pins, authReady = false, pending = false;
  let delay, generation = 0, draft = '';
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function button(text, run, cls = 'btn') {
    const el = node('button', text, cls);
    el.type = 'button';
    el.addEventListener('click', run);
    return el;
  }
  function link(text, href) {
    const el = node('a',text,'btn primary');
    el.href = href;
    return el;
  }
  function icon(id, name) { $(id).querySelector('use').setAttribute('href','#' + name); }
  function label(id,text) {
    $(id).title = text;
    $(id).setAttribute('aria-label',text);
  }
  function notify(text) {
    clearTimeout(delay);
    $('toast').textContent = text;
    delay = setTimeout(() => { $('toast').textContent = ''; }, 3200);
  }
  function show(title, ...elements) {
    $('dialogTitle').textContent = title;
    detail.replaceChildren(...elements);
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
    $('close').focus({preventScroll:true});
  }
  $('close').onclick = () => dialog.close();
  dialog.oncancel = event => { if (pending) event.preventDefault(); };
  dialog.onclose = () => { generation++; detail.replaceChildren(); };
  function guide() {
    show('How to use the network',
      node('h3','1  ·  Check the source'),
      node('p','Choose Sam or Jo. These are written exercises. Each numbered circle opens the original note and shows which lenses use it.'),
      node('h3','2  ·  Challenge your first read'),
      node('p','Pick any of the eight lenses or use Compare. A line means the lens cites that note. More lines do not mean greater certainty. Check every interpretation against the words and actions.'),
      node('h3','3  ·  Rehearse the conversation'),
      node('p','Pin up to three questions. Open the Next Session Card to edit, save or print a draft with the relevant notes and possible explanations.'),
      node('h3','Review your own example'),
      node('p','Approved Command Centre members can run three AI reviews in parallel using Claude. The observation, interaction and critical review prompts cover the eight lenses. Each run uses one shared review. The network does not diagnose, assess risk or judge honesty.'),
      button('Explore the network', () => dialog.close(),'btn primary'));
  }
  $('guide').onclick = guide;
  $('guide').setAttribute('aria-label','How it works');

  function noteView(index) {
    const related = agents.filter(a => a.refs.includes(index));
    const buttons = node('div',undefined,'row');
    for (const a of related) buttons.append(button(a.label, () => {
      dialog.close(); choose(a.id, true);
    }));
    show('Source note ' + index, node('p', item.notes[index-1], 'quote'),
      node('h3', related.length ? 'Lenses using this note' : 'No lens cites this note'),
      buttons, button('All source notes',allNotes));
  }
  function allNotes() {
    show('Source notes', ...item.notes.map((note,i) => {
      const el = button('', () => noteView(i+1), 'source');
      el.append(node('span',String(i+1)),document.createTextNode(note));
      return el;
    }));
  }
  $('sourceButton').onclick = allNotes;

  function choose(id, reveal = false) {
    const index = agents.findIndex(a => a.id === id);
    if (index < 0) return;
    active = agents[index];
    graph?.select(id);
    document.documentElement.style.setProperty('--accent',active.colour);
    $('position').textContent = 'Lens 0' + (index+1) + ' / 08';
    $('lensTitle').textContent = active.title;
    $('finding').textContent = active.finding;
    $('question').textContent = active.question;
    $('alternative').textContent = active.alternative;
    $('checkHeading').textContent = id === 'change' || id === 'alternatives' ? 'What else could explain it?' : 'What to check';
    $('axisHelp').hidden = id !== 'axes';
    $('axisHelp').open = false;
    $('refs').replaceChildren(document.createTextNode(active.refs.length ? 'Source notes' : 'Evidence gap'));
    for (const ref of active.refs) {
      const el = button(String(ref),() => noteView(ref),'ref');
      el.setAttribute('aria-label','Read source note '+ref);
      $('refs').append(el);
    }
    const buttons = Array.from($('sourceList').children);
    buttons.forEach((el,i) => el.classList.toggle('active',active.refs.includes(i+1)));
    const first = buttons[active.refs[0]-1];
    if(first) $('sourceList').scrollTop = first.offsetTop - buttons[0].offsetTop;
    Array.from($('comparison').children).forEach((el,i) => el.setAttribute('aria-pressed',String(i === index)));
    updatePin();
    if (reveal && mobile.matches) $('insight').scrollIntoView({block:'nearest'});
  }

  function shift(delta) {
    const i = (agents.indexOf(active) + delta + agents.length) % agents.length;
    choose(agents[i].id);
    if (!$('comparison').hidden) $('comparison').children[i].scrollIntoView({block:'nearest'});
  }
  $('previous').onclick = () => shift(-1);
  $('forward').onclick = () => shift(1);

  function present(id) {
    graph?.destroy(); graph = null;
    item = cases.get(id);
    if (!selections.has(id)) selections.set(id, []);
    pins = selections.get(id);
    $('scenario').replaceChildren(...Array.from(cases.values(), c => new Option(c.title,c.id)));
    $('scenario').value = id;
    $('mode').textContent = id === 'mine' ? 'AI review' : 'Worked example';
    $('clear').hidden = !(draft || cases.has('mine'));
    $('edit').hidden = id !== 'mine';
    $('sourceCount').textContent = item.notes.length;
    $('sourceList').replaceChildren(...item.notes.map((note,i) => {
      const el = button('', () => noteView(i+1),'source');
      el.append(node('span',String(i+1)), document.createTextNode(note));
      el.setAttribute('aria-label','Source note '+(i+1)+'. '+note);
      return el;
    }));
    agents = lenses.map(([id,label,title,colour]) => ({
      ...item.agents.find(a => a.id === id), id,label,title,colour
    }));
    $('nLinks').textContent = agents.reduce((n,a) => n+a.refs.length,0);
    $('comparison').replaceChildren(...agents.map(a => {
      const el = button('', () => choose(a.id,true),'compareRow');
      el.style.setProperty('--tint',a.colour);
      el.append(node('strong',a.title),document.createTextNode(a.finding),
        node('span',a.refs.length ? 'Notes  '+a.refs.join(' · ') : 'Evidence gap'));
      return el;
    }));
    $('comparison').scrollTop = 0;
    choose('change');
    graph = window.BILEvidenceNetwork.mount($('visual'), {
      selected:active.id, agents, notes:item.notes, paused,
      onSelect:id => choose(id,true), onNote:noteView
    });
    redrawCard();
  }
  $('scenario').onchange = e => present(e.target.value);
  function toggleView(compare) {
    $('showMap').setAttribute('aria-pressed', String(!compare));
    $('showList').setAttribute('aria-pressed', String(compare));
    $('visual').hidden = compare;
    $('comparison').hidden = !compare;
    $('motion').hidden = compare || motion.matches;
    $('expandMap').classList.toggle('push', $('motion').hidden);
  }
  $('showMap').onclick = () => toggleView(false);
  $('showList').onclick = () => toggleView(true);
  motion.addEventListener('change', () => toggleView(!$('comparison').hidden));
  $('motion').onclick = () => {
    paused = !paused;
    graph.pause(paused);
    icon('motion',paused?'play':'pause');
    label('motion',paused?'Resume animation':'Pause animation');
  };
  function expand(value) {
    document.body.classList.toggle('expanded',value);
    icon('expandMap',value?'cross':'expand');
    label('expandMap',value?'Exit expanded view':'Expand map');
    for (const el of document.querySelectorAll('.bar,.intro,.tray,footer')) el.inert = value;
  }
  $('expandMap').onclick = () => expand(!document.body.classList.contains('expanded'));
  mobile.addEventListener('change',() => expand(false));
  document.addEventListener('keydown',event => {
    if (event.key==='Escape' && !dialog.open && document.body.classList.contains('expanded')) expand(false);
  });

  // Pins belong to one exercise only and disappear when the page is closed.
  function updatePin() {
    const selected = pins.includes(active.id);
    $('pick').setAttribute('aria-pressed',String(selected));
    $('pick').querySelector('span').textContent = selected ? 'Remove from card' : 'Add to session card';
    icon('pick',selected?'tick':'pin');
  }
  function redrawCard() {
    $('handoff').textContent = authReady ? '' : 'Checking access to the session card…';
    $('pinned').textContent = pins.length + ' / 3';
    $('pinHelp').textContent = pins.length ?
      'Your selected questions, linked notes and alternatives open in a new tab.' :
      'Pick up to three questions. You can edit them in your card.';
    $('suggest').textContent = pins.length === 3 ? 'Clear questions' : pins.length ? 'Fill remaining' : 'Suggest three';
    $('openCard').disabled = !authReady || !pins.length;
    $('chosen').replaceChildren(...pins.map((id,i) => {
      const a = agents.find(v => v.id === id);
      const card = node('div',undefined,'chip'), content = node('div');
      content.append(node('b',(i+1)+'  ·  '+a.label),document.createTextNode(a.question));
      const remove = button('×', () => pin(id),'square push');
      remove.setAttribute('aria-label','Remove question '+(i+1));
      card.append(content,remove);
      return card;
    }));
    updatePin();
  }
  function pin(id) {
    const i = pins.indexOf(id);
    if (i >= 0) pins.splice(i,1);
    else if (pins.length === 3) {
      expand(false);
      $('tray').scrollIntoView({block:'nearest'});
      notify('Remove one question before adding another.');
      return;
    } else pins.push(id);
    redrawCard();
    notify(i>=0 ? 'Question removed' : 'Added to your card · '+pins.length+' of 3');
  }
  $('pick').onclick = () => pin(active.id);
  $('suggest').onclick = () => {
    if (pins.length === 3) pins.splice(0);
    else for(const id of ['language','priorities','questions']) {
      if (pins.length<3 && !pins.includes(id)) pins.push(id);
    }
    redrawCard();
    $('tray').scrollIntoView({block:'nearest'});
  };
  $('openCard').onclick = () => {
    const selected = pins.map(id => agents.find(v=>v.id===id));
    const refs = Array.from(new Set(selected.flatMap(a=>a.refs))).sort((a,b)=>a-b);
    const lines = refs.map(n => n+'. '+item.notes[n-1]);
    let facts = lines.join('\n');
    if (facts.length>2000) {
      const keep = [];
      while(lines.length && [...keep,lines[0]].join('\n').length <= 1900) keep.push(lines.shift());
      facts = keep.join('\n')+'\n[Additional source notes remain in the network.]';
    }
    const original = item;
    window.BILOpenNetworkCard({
      title:'Fictional practice · '+item.title, facts,
      alternatives:selected.map(a=>a.alternative).join('\n'),questions:selected.map(a=>a.question)
    }, (text,failed) => {
      if(original !== item) return;
      $('handoff').className = failed?'error':'';
      $('handoff').textContent = text;
    });
  };

  function completeReview(results, notes) {
    return Array.isArray(results) && results.length===lenses.length && lenses.every(([id]) => {
      const a=results.find(result=>result?.id===id);
      return a && [a.finding,a.alternative,a.question].every(text=>typeof text==='string' && text.trim()) &&
        Array.isArray(a.refs) && new Set(a.refs).size===a.refs.length &&
        a.refs.every(n=>Number.isInteger(n) && n>=1 && n<=notes.length);
    });
  }
  function reviewText() {
    return draft.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
  }
  async function request(url,body) {
    const headers = await auth.authHeaders();
    const result = await fetch(url,{method:body?'POST':'GET',cache:'no-store',redirect:'error',
      headers:{...headers,'Content-Type':'application/json','X-BIL':'1'},
      body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(body?59000:16000)});
    const data = await result.json().catch(()=>({}));
    if(!result.ok) {
      const error = Error(data.error || 'The service is unavailable. Try again later.');
      error.remaining = data.remaining;
      throw error;
    }
    return data;
  }
  const api = '/api/command-cases';
  function reviewForm(profile) {
    const form = node('form');
    form.autocomplete = 'off';
    const subtitle = node('p','Enter one observation or direct quote per line. Leave out real people, identifying details and real cases.');
    const select = node('select');
    select.setAttribute('aria-label','Start from an example or saved case');
    select.append(new Option('Load a fictional example or saved case',''));
    for (const c of cases.values()) select.append(new Option(c.title, c.id));
    for (const c of profile.cases||[]) select.append(new Option('Case · '+c.title, c.id));
    const field = node('textarea');
    field.id='inputNotes'; field.value=draft; field.spellcheck=false;
    field.placeholder='The coach asks about the meeting.\nSam turns the page and says, “Which meeting?”';
    const title = node('label','Fictional notes'); title.htmlFor = field.id;
    const counter = node('p','','smallCopy');
    const consent = node('label');
    const box = node('input'); box.type='checkbox'; box.required=true;
    consent.append(box,document.createTextNode('I confirm this is a fictional example and agree to send these notes to Claude for three parallel reviews.'));
    const explain = node('p','','smallCopy');
    const error = node('p','','error'); error.setAttribute('role','alert');
    const run = node('button','Run AI review','btn primary'); run.type='submit';
    const reset = button('Clear notes',() => { field.value=''; select.value=''; change(); },'plain');
    const actions = node('div',undefined,'row');
    actions.append(title,reset); reset.classList.add('push');
    form.append(subtitle,select,actions,field,counter,consent,explain,error,run);
    const update = () => {
      const lines = reviewText(), length = lines.join('').length;
      const tooLong = lines.some(t=>t.length>400);
      counter.textContent = lines.length+' / 12 notes · '+length+' / 3,000 characters · 400 per line';
      const invalid = tooLong || length>3000 || lines.length>12;
      counter.classList.toggle('error', invalid);
      explain.textContent = 'One shared review is used when the requests start, even if they fail. '+profile.remaining+' left today. This tool does not save your review to the case library.';
      run.disabled = pending || !lines.length || invalid || !box.checked || profile.remaining < 1;
    };
    function change() {
      draft=field.value; box.checked=false; error.textContent=''; update();
      $('clear').hidden = !(draft || cases.has('mine'));
    }
    field.oninput=change; box.onchange=update;
    select.onchange=async () => {
      const id=select.value;
      if (!id || pending) return;
      select.value='';
      if (draft.trim() && !confirm('Replace the notes in this draft? Your saved cases will stay unchanged.')) return;
      field.disabled=select.disabled=reset.disabled=box.disabled=true; run.disabled=true;
      try {
        if (cases.has(id)) field.value=cases.get(id).notes.join('\n');
        else {
          const {file}=await request(api+'?id='+encodeURIComponent(id));
          if (!dialog.open || !form.isConnected) return;
          // Never submit private assessments, case titles or prior AI responses.
          field.value=['baseline','trigger','observations','words','update'].map(k=>file.input[k].trim()).filter(Boolean).join('\n');
        }
        change();
      } catch {error.textContent='Could not open this case. Try again.';}
      finally {field.disabled=select.disabled=reset.disabled=box.disabled=false;update();}
    };
    form.onsubmit = async e => {
      e.preventDefault();
      if (pending || run.disabled || !box.checked) return;
      pending = true;
      const notes=reviewText();
      field.disabled=select.disabled=reset.disabled=box.disabled=run.disabled=$('close').disabled=true;
      run.textContent='Reviewing the evidence…';
      error.textContent='';
      explain.textContent='Three reviewers are checking the same notes. Each source reference must match your text.';
      try {
        const data=await request(api,{op:'network',consent:true,fictional:true,notes,runId:crypto.randomUUID()});
        if(Number.isInteger(data.remaining)) profile.remaining=data.remaining;
        if(!completeReview(data.agents,notes)) throw Error('The review was incomplete. Your previous work is unchanged.');
        cases.set('mine',{id:'mine',title:'My fictional case',notes,agents:data.agents});
        selections.delete('mine');
        draft=notes.join('\n');
        present('mine');
        dialog.close();
        notify('Eight lenses ready · '+data.remaining+' reviews left today');
      } catch (problem) {
        if(Number.isInteger(problem.remaining)) profile.remaining=problem.remaining;
        error.textContent=problem.name==='TimeoutError' ? 'The review timed out. Check your allowance before trying again.' : problem.message;
      } finally {
        pending=false;
        field.disabled=select.disabled=reset.disabled=box.disabled=$('close').disabled=false;
        run.textContent='Run AI review'; box.checked=false; update();
      }
    };
    show('New AI review',form);
    update();
  }
  async function startReview() {
    show('New AI review',node('p','Checking your Suite access…'));
    const turn=++generation;
    try {
      const session=await auth.init();
      if (!dialog.open || turn!==generation) return;
      if(session?.accountUnavailable) throw Error('Account unavailable');
      if(!session?.profile?.id) {
        show('Review your own notes',
          node('p','Sign in with an approved Command Centre account to review a fictional conversation. Three AI reviewers use the same notes to examine eight aspects of the conversation.'),
          node('p','You can explore the Sam and Jo exercises and build a session card without signing in.'),
          link('Sign in to the Suite',login), button('Continue with the examples',()=>dialog.close()));
        return;
      }
      const profile=await request(api);
      if (!dialog.open || turn!==generation) return;
      if(profile.activationRequired) {
        show('Command Centre access',node('p','Your account needs Command Centre approval before you can review your own notes. You can keep exploring the worked examples.'),
          link('Check access in the Command Centre','/command-centre.html'));
      } else if (!profile.canAnalyse || !profile.remaining) {
        show('AI review unavailable',node('p',profile.canAnalyse?'You’ve used today’s shared reviews. Try again tomorrow.':'AI review is unavailable for this account. You can still practise with Sam and Jo.'));
      } else reviewForm(profile);
    }catch{
      if(dialog.open && turn===generation) show('Access unavailable',node('p','Could not verify your access. Check your connection and try again.'),button('Try again',startReview));
    }
  }
  $('start').onclick=$('edit').onclick=startReview;
  $('clear').onclick=()=>{
    if(!confirm('Clear your AI review and draft from this tab? Saved cases and cards will stay unchanged.'))return;
    cases.delete('mine');selections.delete('mine');draft='';
    present('sam');notify('Review cleared from this tab');
  };
  $('logout').onclick=()=>auth.signOut().catch(()=>notify('Could not sign out. Check your connection.'));
  toggleView(false);
  present('sam');
  auth.init().then(session => {
    $('logout').hidden = !session?.profile?.id;
    $('login').hidden = !$('logout').hidden;
    authReady=!session?.accountUnavailable;
    redrawCard();
    if(!authReady) $('handoff').textContent='Account service unavailable. Reload before opening a card.';
    if(new URLSearchParams(location.search).get('review')==='1' && session?.profile?.id) startReview();
  });
})();
