import {CARD_LIMITS,emptyCard,exampleCard,normaliseCard,completion,hasCardWork,exportCardText,serializeCard,parseCardFile,openCardLibrary} from './next-session-core.js';
import {mountFollowupForm} from './next-session-followup.js';

// Only the launching page receives this port. Navigating either tab or
// changing account invalidates the request before the editor takes the draft.
function receiveNetworkCard(win, load, status) {
  const opener = win.opener, {origin} = win.location;
  const failed = () => status('Could not open the draft. Return to Evidence Network and try again.', true);
  const owner = win.BILAuth.state.profile?.id ?? null;
  function sameWorkspace(page) {
    const state = page.BILAuth?.state;
    return state && !state.closed && (owner ? state.profile?.id === owner && state.session?.user?.id === owner :
      !state.profile && !state.session);
  }
  try {
    if (!opener || opener.closed || opener.location.origin !== origin || opener.location.pathname !== '/evidence-network.html' ||
        typeof opener.BILOpenNetworkCard !== 'function') return failed();
    const {port1, port2} = new win.MessageChannel();
    const timer = win.setTimeout(() => { close(); failed(); }, 30000);
    function close() {
      win.clearTimeout(timer);
      win.removeEventListener('pagehide', close);
      port1.close();
    }
    win.addEventListener('pagehide', close);
    port1.onmessage = ({data}) => {
      try {
        if (!data || data.owner !== owner || !Number.isFinite(data.expires) || Date.now() >= data.expires ||
            win.opener !== opener || opener.closed || win.location.hash !== '#network-draft' ||
            !sameWorkspace(win) || !sameWorkspace(opener)) throw Error();
        const {title, facts, alternatives, questions} = data.draft;
        if (![title, facts, alternatives].every(v => typeof v === 'string') ||
            !Array.isArray(questions) || questions.length < 1 || questions.length > 3 ||
            ![...questions].every(q => typeof q === 'string' && q.trim())) throw Error();
        const card = normaliseCard({...emptyCard(), title, facts, alternatives,
          questions: [...questions, '', ''].slice(0, 3)});
        port1.postMessage(load(card) ? 'loaded' : 'declined');
      } catch { port1.postMessage('declined'); failed(); }
      finally { close(); }
    };
    opener.postMessage('bil:network-card:ready', origin, [port2]);
  } catch { failed(); }
}

// The card stays in memory until an explicit save/export. No card content is
// sent to an API. Saved storage uses the existing verified BILAuth workspace.
export function mountNextSessionCard({doc=document,win=window,libraryFactory=openCardLibrary}={}){
  const $=id=>doc.getElementById(id);
  const fields={title:$('cardTitle'),facts:$('facts'),assumption:$('assumption'),alternatives:$('alternatives'),nextStep:$('nextStep'),outcome:$('outcome')};
  const questions=[1,2,3].map(n=>$('question'+n));
  let source='blank',savedId='',dirty=false,epoch=0,library=null,pending=null;
  const available=()=>!win.BILAuth?.state?.closed;
  const status=(message,error=false)=>{$('status').textContent=message;$('status').className='status'+(error?' error':'');};
  const snapshot=()=>normaliseCard({version:1,source,...Object.fromEntries(Object.entries(fields).map(([key,input])=>[key,input.value])),questions:questions.map(input=>input.value)});
  const followup=mountFollowupForm({doc,win,snapshot,getRevision:()=>epoch,available,download});
  const add=(parent,tag,text,cls='')=>{const e=doc.createElement(tag);e.textContent=text;if(cls)e.className=cls;parent.append(e);return e;};
  function changed(){epoch++;dirty=true;followup.cardChanged();render();status(savedId?'Unsaved changes to this card. Select Save card to update the saved copy.':'Unsaved draft. Select Save card or download a backup before leaving.');}
  function replace(card,{id='',saved=false}={}){
    const clean=normaliseCard(card);source=clean.source;savedId=id;epoch++;dirty=!saved&&hasCardWork(clean);followup.cardChanged();
    for(const [key,input] of Object.entries(fields))input.value=clean[key];
    questions.forEach((input,i)=>input.value=clean.questions[i]);render();
  }
  function confirmReplace(message){return (!hasCardWork(snapshot())&&!followup.hasEdits())||win.confirm(message);}
  function cardSections(c){return [['Exact words or observable facts',c.facts],['My initial assumption',c.assumption],['Other possible explanations',c.alternatives],...c.questions.map((v,i)=>['Question '+(i+1),v]),['Next step to agree',c.nextStep],['What happened afterwards',c.outcome]];}
  function renderCard(parent,card,print=false){
    parent.replaceChildren();const progress=completion(card);
    add(parent,'p',print?'AI PROFILING LAB · NEXT SESSION CARD':(progress.done===progress.total?'Ready to review and rehearse':'Draft · '+progress.done+' of '+progress.total+' fields filled'),'card-meta');
    add(parent,print?'h1':'h3',card.title||'Untitled card');
    add(parent,'p',card.source==='sam'?'Fictional practice: the unsent proposal. Separate from Sam’s video challenge.':'Learner-authored preparation. Use anonymised notes.','card-meta');
    for(const [label,value] of cardSections(card)){const section=doc.createElement('section');parent.append(section);add(section,print?'h2':'h4',label);add(section,'p',value||'Not yet added.','card-value');}
    if(print)add(parent,'footer','AI organises. You judge. No mind reading. Possible explanations are not findings about honesty, emotion or intention.');
  }
  function render(){
    const card=snapshot(),progress=completion(card),has=hasCardWork(card);
    $('progress').textContent=progress.done+' of '+progress.total+' fields filled';
    $('sourceNote').textContent=source==='sam'?'Fictional practice: Sam and the unsent proposal. Edit the worked example to practise your own questions.':'Your practice notes. Leave out names and identifying details.';
    for(const id of ['print','downloadText','downloadJson'])$(id).disabled=!has;
    if(has)renderCard($('cardPreview'),card);else{$('cardPreview').replaceChildren();add($('cardPreview'),'p','Your notes and questions will appear here as you write.','empty');}
    $('save').textContent=savedId?'Save card · update':'Save card';
    followup.refresh();
  }
  function download(name,content,type){
    if(!available())return;
    const blob=new Blob([content],{type}),url=URL.createObjectURL(blob),a=doc.createElement('a');
    a.href=url;a.download=name;doc.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function ensureLibrary(){
    if(!available())throw Error('Your account changed. Reopen this page.');
    if(library)return library;
    if(!pending)pending=Promise.resolve().then(libraryFactory).then(value=>{
      if(!available())throw Error('Your account changed. Reopen this page.');
      library=value;renderLibrary();return library;
    }).finally(()=>{pending=null;});
    return pending;
  }
  function renderLibrary(){
    if(!library||!available())return;
    const container=$('savedCards');container.replaceChildren();
    $('storageNote').textContent=library.mode==='account'?'Saved for your verified BIL account in this browser on this device. Nothing is saved automatically or synced. Export a backup.':'Guest saves last for this tab only. Export a backup before closing the tab or signing in. Nothing is synced.';
    $('loginLink').hidden=library.mode!=='guest';
    const entries=library.list();
    if(!entries.length){add(container,'p','No cards saved here yet.','fine');return;}
    for(const entry of entries){
      const row=add(container,'article','','saved-card');add(row,'h3',entry.card.title);add(row,'p','Updated '+new Date(entry.updatedAt).toLocaleString());
      const actions=add(row,'div','','actions');
      const open=add(actions,'button','Reopen','button secondary');open.type='button';open.addEventListener('click',()=>{
        try{if(!available())return;const selected=library.get(entry.id);if(!selected)throw Error('That card is no longer available.');
          if(!confirmReplace('Replace your current draft with this saved card? Unsaved changes will be lost.'))return;
          replace(selected.card,{id:selected.id,saved:true});status('Saved card reopened. Edit it and select Save card to update it.');$('cardForm').scrollIntoView({behavior:'smooth',block:'start'});fields.title.focus();
        }catch(error){status(error.message,true);}
      });
      open.setAttribute('aria-label','Reopen '+entry.card.title);
      const remove=add(actions,'button','Delete','button secondary delete');remove.type='button';remove.addEventListener('click',()=>{
        if(!available()||!win.confirm('Delete this saved card from this browser? Export a backup first if you need it. This cannot be undone.'))return;
        try{library.remove(entry.id);if(savedId===entry.id){savedId='';dirty=hasCardWork(snapshot());render();}renderLibrary();status('Saved copy deleted. Any open draft is still on this page.');}catch(error){status(error.message,true);}
      });
      remove.setAttribute('aria-label','Delete '+entry.card.title);
    }
  }
  for(const input of [...Object.values(fields),...questions])input.addEventListener('input',changed);
  $('example').addEventListener('click',()=>{if(!available()||!confirmReplace('Replace your current draft with Sam’s fictional example? Unsaved changes will be lost.'))return;replace(exampleCard());status('Sam’s worked example is ready. Adapt the three questions, then save or export your own version.');$('cardForm').scrollIntoView({behavior:'smooth',block:'start'});fields.title.focus();});
  $('blank').addEventListener('click',()=>{if(!available()||!confirmReplace('Start a blank card? Unsaved changes will be lost; saved copies stay in your library.'))return;replace(emptyCard());dirty=false;status('Blank card ready. Describe one anonymised situation.');fields.title.focus();});
  doc.querySelectorAll('[data-question]').forEach(button=>button.addEventListener('click',()=>{if(!available())return;const index=Number(button.dataset.question);if(questions[index].value.trim()&&!win.confirm('Replace this question with the starter prompt?'))return;questions[index].value=exampleCard().questions[index];changed();questions[index].focus();}));
  $('previewButton').addEventListener('click',()=>{render();$('previewPanel').scrollIntoView({behavior:'smooth',block:'start'});$('previewPanel').focus();});
  $('cardForm').addEventListener('submit',async event=>{
    event.preventDefault();const token=epoch;
    try{const store=await ensureLibrary();if(!available()||token!==epoch){status('Your draft changed while storage opened. Select Save card again to save the current version.');return;}
      const saved=store.save(snapshot(),savedId);savedId=saved.id;dirty=false;render();renderLibrary();status(store.mode==='account'?'Card saved for your account in this browser. Export a backup for another device.':'Card saved for this tab only. Download a backup before closing this tab or signing in.');
    }catch(error){status(error.message,true);}
  });
  $('openLibrary').addEventListener('click',async()=>{try{await ensureLibrary();renderLibrary();}catch(error){status(error.message,true);}});
  $('downloadText').addEventListener('click',()=>{try{download('Next-Session-Card.txt',exportCardText(snapshot()),'text/plain;charset=utf-8');status('Text downloaded. Your browser library is unchanged.');}catch(error){status(error.message,true);}});
  $('downloadJson').addEventListener('click',()=>{try{download('Next-Session-Card.json',serializeCard(snapshot()),'application/json');status('Backup downloaded. Use Import a card to reopen it; keep the file privately.');}catch(error){status(error.message,true);}});
  $('print').addEventListener('click',()=>{if(!available()||!hasCardWork(snapshot()))return;renderCard($('printCard'),snapshot(),true);win.print();});
  win.addEventListener('beforeprint',()=>{if(available())renderCard($('printCard'),snapshot(),true);});
  $('importButton').addEventListener('click',()=>{if(available())$('importFile').click();});
  $('importFile').addEventListener('change',async()=>{
    const file=$('importFile').files?.[0],token=epoch;$('importFile').value='';if(!file)return;
    try{if(file.size>CARD_LIMITS.fileBytes)throw Error('Choose a Next Session Card JSON file no larger than 64 KB.');
      const card=parseCardFile(await file.text());if(!available()||token!==epoch){status('Your draft changed while the file loaded. Import again if you still want to replace it.');return;}
      if(!confirmReplace('Replace the current draft with this imported card? The file will not be saved automatically.'))return;
      replace(card);status('Card imported into the editor. Review it, then select Save card if you want to keep it here.');fields.title.focus();
    }catch(error){status(error.message,true);}
  });
  win.addEventListener('beforeunload',event=>{if(available()&&((dirty&&hasCardWork(snapshot()))||followup.hasEdits())){event.preventDefault();event.returnValue='';}});
  win.addEventListener('pageshow',event=>{if(event.persisted){doc.documentElement.style.visibility='hidden';win.location.reload();}});
  render();
  if(win.location?.hash==='#network-draft'){
    receiveNetworkCard(win,card=>{
      if(epoch || hasCardWork(snapshot()) || followup.hasEdits() || $('agreementConfirmed').checked){
        status('Your edits are still here. Return to Evidence Network to open a fresh card.',true);
        return false;
      }
      replace(card);
      status('Draft from Evidence Network. Review your notes and questions before saving.');
      $('cardForm').scrollIntoView({block:'start'});
      return true;
    },status);
  }
  return {snapshot,hasEdits:()=>dirty||followup.hasEdits()};
}
// Bind the verified account (or guest tab) before editing begins. Otherwise a
// draft typed under one identity could be saved to another on its first save.
export async function bootNextSessionCard({doc=document,win=window,authLoader=()=>import('/js/bil-auth.js?v=45'),mount=mountNextSessionCard}={}){
  const shell=doc.getElementById('cardShell'),loading=doc.getElementById('pageLoading');
  shell.inert=true;
  try{
    await authLoader();
    const auth=win.BILAuth;
    if(!auth||typeof auth.init!=='function'||typeof auth.workspace!=='function')throw Error('The private workspace could not be opened.');
    await auth.init({requireAuth:false});
    await auth.workspace();
    if(auth.state?.closed)throw Error('Your account changed. Reopen this page before practising.');
    const controller=mount({doc,win});shell.inert=false;loading.hidden=true;return controller;
  }catch(error){loading.textContent=error.message+' Reload this page to try again. Your draft has not been opened.';loading.hidden=false;return null;}
}
if(typeof document!=='undefined'&&document.getElementById('cardForm'))bootNextSessionCard();

