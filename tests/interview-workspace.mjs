import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {mountInterviewWorkspace} from '../js/interview-workspace.js';
import {INTERVIEW_TEMPLATES,INTERVIEW_LIMITS,templateForExport,emptyInterview} from '../js/interview-core.js';

const original={document:globalThis.document,window:globalThis.window,createObjectURL:URL.createObjectURL,revokeObjectURL:URL.revokeObjectURL};
afterEach(()=>{
  for(const key of ['document','window']){
    if(original[key]===undefined)delete globalThis[key];else globalThis[key]=original[key];
  }
  URL.createObjectURL=original.createObjectURL;URL.revokeObjectURL=original.revokeObjectURL;
});
const clone=value=>JSON.parse(JSON.stringify(value));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function memoryLibrary(mode='guest'){
  const rows=[];let serial=0,saves=0,reads=0;
  return {mode,rows,get saves(){return saves;},get reads(){return reads;},
    list({trash=false}={}){reads++;return clone(rows.filter(row=>row.trashed===trash));},
    get(id){return clone(rows.find(row=>row.id===id)||null);},
    save(report){saves++;const entry={id:'00000000-0000-4000-8000-'+String(++serial).padStart(12,'0'),title:report.interview?.title||report.metadata?.reviewTitle||'Untitled practice',createdAt:'2026-12-21T10:00:00.000Z',trashed:false,report:clone(report)};rows.push(entry);return clone(entry);},
    setTrashed(id,value){rows.find(row=>row.id===id).trashed=value;},
    importSession(text){return this.save(JSON.parse(text).report);}
  };
}

// No HTML parser or media methods exist in this DOM fixture. All state changes
// must be deliberate events; saved report previews cannot control a player.
function ui({time=0,source={mode:'',duration:0,shared:false,liveActive:false},mode='guest',factory,parentHidden=false}={}){
  class El extends EventTarget{
    constructor(tag){super();this.tagName=tag.toUpperCase();this.children=[];this.value='';this.checked=false;this.hidden=false;this.disabled=false;this._text='';this.attributes={};}
    append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
    replaceChildren(...nodes){for(const node of this.children)node.parent=null;this.children=[];this.append(...nodes);}
    setAttribute(name,value){this.attributes[name]=String(value);}
    getAttribute(name){return this.attributes[name];}
    set textContent(value){this._text=String(value);this.replaceChildren();}
    get textContent(){return this._text+this.children.map(node=>node.textContent).join('');}
    set innerHTML(_){throw Error('HTML insertion is not allowed');}
    get innerHTML(){throw Error('HTML parsing is not allowed');}
    focus(){this.focused=true;}
    scrollIntoView(){this.scrolled=true;}
    fire(type){this.dispatchEvent(new Event(type));}
    click(){if(!this.disabled)this.fire('click');}
    remove(){this.parent?.replaceChildren(...this.parent.children.filter(node=>node!==this));}
  }
  globalThis.document={createElement:tag=>new El(tag),body:new El('body')};
  const confirmations=[];globalThis.window={confirm:text=>{confirmations.push(text);return true;}};
  const downloads=[];URL.createObjectURL=blob=>{downloads.push(blob);return 'blob:test';};URL.revokeObjectURL=()=>{};
  const library=memoryLibrary(mode),parent=new El('div');parent.hidden=parentHidden;
  let opens=0,changes=0,control,reportExtras={};const seeks=[];
  control=mountInterviewWorkspace({parent,getTime:()=>time,seek:value=>{seeks.push(value);time=value;},context:()=>source,onChange:()=>changes++,
    getReport:()=>({version:1,metadata:{reviewTitle:''},source:{mode:source.mode,duration:source.duration,shared:source.shared},words:[],reviews:[],exportOptions:{includeCurrentTranscript:false},...reportExtras,interview:control?.snapshot()||emptyInterview()}),
    libraryFactory:()=>{opens++;return factory?factory(library):Promise.resolve(library);}
  });
  const all=()=>{const nodes=[];const walk=node=>{nodes.push(node);node.children.forEach(walk);};walk(parent);return nodes;};
  const find=predicate=>all().find(predicate);
  const buttons=text=>all().filter(node=>node.tagName==='BUTTON'&&node.textContent===text);
  const button=text=>{const result=buttons(text)[0];assert.ok(result,'Button exists: '+text);return result;};
  const input=label=>{const result=find(node=>node.getAttribute('aria-label')===label);assert.ok(result,'Input exists: '+label);return result;};
  const type=(label,value)=>{const el=input(label);el.value=String(value);el.fire('input');return el;};
  const classNode=cls=>find(node=>node.className===cls);
  const setSource=value=>{source={...source,...value};control.update();};
  const selectTemplate=(id=INTERVIEW_TEMPLATES[0].id)=>{input('Interview question set').value=id;button('Use question set').click();};
  const importFile=(kind,file)=>{const el=input(kind==='template'?'Import interview question template':'Import saved practice session');el.files=[file];el.fire('change');};
  const open=async()=>{button('Open saved sessions').click();await tick();};
  return {control,parent,library,downloads,confirmations,seeks,all,find,buttons,button,input,type,classNode,setSource,selectTemplate,importFile,open,get opens(){return opens;},get changes(){return changes;},setTime:value=>{time=value;control.update();},setReport:value=>{reportExtras=value;control.update();}};
}

test('template questions preserve separate notes, completion and order through guided navigation',()=>{
  const u=ui({parentHidden:true});
  assert.equal(u.opens,0);assert.equal(u.control.hasEdits(),false);
  assert.equal(u.button('Download question template').disabled,true);
  u.selectTemplate();
  const first=u.control.snapshot().questions[0].id;
  u.type('Response notes','First response');u.type('Observed evidence for this question','A checked quotation');
  u.type('Another explanation for this question','Needs context');u.type('Follow-up question','Can you clarify?');
  u.input('Mark this question reviewed').checked=true;u.input('Mark this question reviewed').fire('change');
  u.button('Next question').click();u.type('Response notes','Second response');
  u.control.update();assert.equal(u.input('Response notes').value,'Second response');
  u.button('Previous question').click();
  assert.equal(u.input('Response notes').value,'First response');
  assert.equal(u.input('Observed evidence for this question').value,'A checked quotation');
  assert.equal(u.input('Another explanation for this question').value,'Needs context');
  assert.equal(u.input('Follow-up question').value,'Can you clarify?');
  assert.equal(u.input('Mark this question reviewed').checked,true);
  u.button('Move question down').click();
  assert.equal(u.control.snapshot().questions[1].id,first);
  assert.equal(u.input('Response notes').value,'First response');
  u.control.open();assert.equal(u.classNode('iw-workspace').open,true);
  assert.equal(u.parent.hidden,true,'Opening the panel does not expose a hidden training host');
  assert.equal(u.opens,0,'Editing must not initialise authentication or storage');
});

test('manual question windows reject invalid clocks and do not start or replay media',()=>{
  const u=ui({time:7.98});u.button('Add question').click();
  assert.equal(u.button('Mark question').disabled,true);
  u.setSource({mode:'clip',duration:20});u.button('Mark question').click();
  assert.equal(u.control.snapshot().questions[0].start,7.9);
  u.setTime(5);u.button('End answer').click();
  assert.equal(u.control.snapshot().questions[0].end,null);
  assert.match(u.classNode('iw-status').textContent,/at or after/);
  u.setTime(12.99);u.button('End answer').click();
  assert.equal(u.control.snapshot().questions[0].end,12.9);
  u.setTime(30);u.button('Mark question').click();
  assert.equal(u.control.snapshot().questions[0].start,7.9);
  u.setSource({mode:'camera',duration:40,liveActive:false});
  assert.equal(u.button('Mark question').disabled,true);assert.equal(u.button('End answer').disabled,true);
  u.setSource({liveActive:true});u.setTime(33.28);u.button('Mark question').click();
  assert.equal(u.control.snapshot().questions[0].start,33.2);
  assert.equal(u.control.snapshot().questions[0].end,null);
  u.button('Clear question times').click();assert.equal(u.control.snapshot().questions[0].start,null);
  assert.equal(u.all().some(el=>el.tagName==='VIDEO'||el.tagName==='CANVAS'),false);
});

test('question template export is portable and cannot leak response notes or windows',async()=>{
  const u=ui({source:{mode:'clip',duration:30,shared:false},time:2});u.selectTemplate();
  u.type('Interview title','Reusable questions');u.type('Response notes','PRIVATE ANSWER');u.type('Observed evidence for this question','PRIVATE OBSERVATION');
  u.button('Mark question').click();u.button('Download question template').click();
  const raw=await u.downloads.at(-1).text(),template=JSON.parse(raw);
  assert.equal(template.schema,'bil-interview-template');assert.equal(template.title,'Reusable questions');
  assert.ok(template.questions.length>1);assert.equal(raw.includes('PRIVATE'),false);
  for(const question of template.questions)assert.deepEqual(Object.keys(question).sort(),['id','label','prompt']);
  u.type('Current interview question',' ');assert.equal(u.button('Download question template').disabled,true);
  const snapshot=u.control.snapshot();window.confirm=()=>false;u.selectTemplate('blank');
  assert.deepEqual(u.control.snapshot(),snapshot,'Cancelling replacement preserves all draft fields');
});

test('active live marking tolerates a clock advancing after the previous update, while clip marking stays bounded',()=>{
  const u=ui({time:5.2,source:{mode:'camera',duration:5,shared:false,liveActive:true}});
  u.button('Add question').click();u.button('Mark question').click();
  assert.equal(u.control.snapshot().questions[0].start,5.2);
  u.button('Clear question times').click();u.setSource({mode:'clip',duration:5,liveActive:false});
  u.button('Mark question').click();assert.equal(u.control.snapshot().questions[0].start,null);
  u.setSource({mode:'camera',duration:5,liveActive:true});u.setTime(INTERVIEW_LIMITS.time+1);
  u.button('Mark question').click();assert.equal(u.control.snapshot().questions[0].start,null);
});

test('bounded template imports escape text, require confirmation and ignore reads after clear',async()=>{
  const u=ui();u.selectTemplate();u.type('Response notes','Keep this');
  const template={schema:'bil-interview-template',version:1,title:'<script>no</script>',purpose:'Practice',questions:[{id:'q-import',prompt:'<img src=x onerror=alert(1)>'}]};
  const text=JSON.stringify(template),file={size:text.length,text:async()=>text};
  window.confirm=()=>false;u.importFile('template',file);await tick();
  assert.equal(u.input('Response notes').value,'Keep this');
  window.confirm=()=>true;u.importFile('template',file);await tick();
  assert.equal(u.input('Interview title').value,'<script>no</script>');
  assert.equal(u.input('Current interview question').value,'<img src=x onerror=alert(1)>');
  assert.equal(u.input('Response notes').value,'');
  const before=u.control.snapshot();u.importFile('template',{size:INTERVIEW_LIMITS.importBytes+1,text:()=>{throw Error('must not read');}});await tick();
  assert.deepEqual(u.control.snapshot(),before);assert.match(u.classNode('iw-status').textContent,/500 KB/);
  u.importFile('template',{size:2,text:async()=>'{x'});await tick();
  assert.deepEqual(u.control.snapshot(),before);
  let resolve;u.importFile('template',{size:text.length,text:()=>new Promise(done=>{resolve=done;})});
  u.control.clear();resolve(text);await tick();
  assert.equal(u.control.hasEdits(),false);assert.equal(u.control.snapshot().questions.length,0);
  assert.equal(u.input('Current interview question').value,'');assert.equal(u.input('Response notes').value,'');
  assert.equal(u.input('Observed evidence for this question').value,'');
});

test('library opens explicitly and saves a selected snapshot only when asked',async()=>{
  const u=ui();u.type('Interview title','Question planning');
  assert.equal(u.button('Save session to library').disabled,true);assert.equal(u.opens,0);
  await u.open();assert.equal(u.opens,1);assert.equal(u.button('Save session to library').disabled,false);
  assert.match(u.classNode('iw-library').textContent,/Guest library: saved for this tab only/);
  assert.equal(u.library.saves,0);u.control.update();assert.equal(u.library.saves,0);
  u.button('Save session to library').click();assert.equal(u.library.saves,1);
  assert.equal(u.library.rows[0].report.interview.title,'Question planning');
  assert.equal(u.library.rows[0].report.exportOptions.includeCurrentTranscript,false);
  assert.deepEqual(u.library.rows[0].report.words,[]);
  u.type('Interview title','Changed since saving');assert.equal(u.library.rows[0].report.interview.title,'Question planning');
  const reads=u.library.reads;u.button('Refresh saved sessions').click();await tick();assert.ok(u.library.reads>reads);
  assert.equal(u.opens,1,'Refreshing does not initialise another workspace');
  u.control.clear();assert.equal(u.library.rows.length,1,'Clearing the source keeps separately saved library entries');
});

test('saved reports stay detached, export to HTML/JSON and reuse only their questions',async()=>{
  const u=ui({mode:'account'});u.selectTemplate();u.type('Interview title','Saved coaching');u.type('Response notes','PRIVATE RESPONSE');
  await u.open();u.button('Save session to library').click();
  assert.match(u.classNode('iw-library').textContent,/verified BIL account/);
  const preview=u.input('Saved session preview');assert.equal(preview.hidden,false);
  assert.match(preview.textContent,/media was not saved and replay is unavailable/);
  assert.equal(u.all().filter(el=>el.tagName==='TEXTAREA'&&preview.children.includes(el)).length,0);
  u.type('Interview title','Current unsaved practice');u.type('Response notes','CURRENT NOTES');
  const before=u.control.snapshot();u.button('Open Saved coaching').click();
  assert.deepEqual(u.control.snapshot(),before,'Opening a saved entry does not restore into the active source');
  assert.match(u.input('Saved session report').textContent,/PRIVATE RESPONSE/);
  u.button('Download saved session JSON').click();u.button('Download saved report HTML').click();
  const json=JSON.parse(await u.downloads[0].text());assert.equal(json.schema,'bil-practice-session');
  assert.equal(json.report.interview.questions[0].answer,'PRIVATE RESPONSE');
  assert.match(await u.downloads[1].text(),/<!doctype html>/i);
  u.button('Use these questions again').click();
  assert.equal(u.control.snapshot().title,'Saved coaching');assert.equal(u.input('Response notes').value,'');
  assert.equal(u.control.snapshot().questions[0].start,null);
  assert.equal(u.library.rows[0].report.interview.questions[0].answer,'PRIVATE RESPONSE');
});

test('saved library search, reversible trash and imported reports keep the active interview intact',async()=>{
  const u=ui();u.selectTemplate();u.type('Interview title','First practice');await u.open();u.button('Save session to library').click();
  u.type('Search saved sessions','missing title');assert.equal(u.buttons('Open First practice').length,0);
  u.type('Search saved sessions','First');assert.equal(u.buttons('Open First practice').length,1);
  u.button('Move to trash').click();assert.equal(u.library.rows[0].trashed,true);
  u.input('Show trashed sessions').checked=true;u.input('Show trashed sessions').fire('change');
  u.button('Restore session').click();assert.equal(u.library.rows[0].trashed,false);
  u.input('Show trashed sessions').checked=false;u.input('Show trashed sessions').fire('change');u.type('Search saved sessions','');
  const before=u.control.snapshot(),saved=clone(u.library.rows[0]);saved.report.interview.title='Imported practice';
  const text=JSON.stringify({schema:'bil-practice-session',version:1,report:saved.report});
  u.importFile('session',{size:text.length,text:async()=>text});await tick();
  assert.equal(u.library.rows.length,2);assert.deepEqual(u.control.snapshot(),before);
  assert.match(u.classNode('iw-status').textContent,/detached report/);
});

test('quota failures and stale asynchronous library or import operations preserve current work',async()=>{
  let resolve;const u=ui({factory:()=>new Promise(done=>{resolve=done;})});
  u.type('Interview title','Keep me');u.button('Open saved sessions').click();u.control.clear();resolve(u.library);await tick();
  assert.equal(u.classNode('iw-library-body').hidden,true);assert.equal(u.button('Save session to library').disabled,true);
  u.button('Open saved sessions').click();resolve(u.library);await tick();u.selectTemplate();u.type('Response notes','Current work');
  const before=u.control.snapshot();u.library.save=()=>{throw Error('Browser storage is full. Export your current review.');};
  u.button('Save session to library').click();assert.deepEqual(u.control.snapshot(),before);
  assert.match(u.classNode('iw-status').textContent,/storage is full/);
  const session=JSON.stringify({report:{}});let resolveFile;
  u.importFile('session',{size:session.length,text:()=>new Promise(done=>{resolveFile=done;})});
  u.control.clear();resolveFile(session);await tick();
  assert.equal(u.library.rows.length,0,'An import begun for an earlier source is discarded');
});

test('question builder enforces the cap and reports retain frozen copies',()=>{
  const u=ui();for(let i=0;i<INTERVIEW_LIMITS.questions+1;i++)u.button('Add question').click();
  assert.equal(u.control.snapshot().questions.length,INTERVIEW_LIMITS.questions);
  assert.equal(u.button('Add question').disabled,true);
  const copy=u.control.snapshot();copy.questions[0].prompt='External edit';
  assert.notEqual(u.control.snapshot().questions[0].prompt,'External edit');
  window.confirm=()=>false;u.button('Remove question').click();assert.equal(u.control.snapshot().questions.length,20);
  window.confirm=()=>true;u.button('Remove question').click();assert.equal(u.control.snapshot().questions.length,19);
  assert.equal(u.button('Add question').disabled,false);
});

test('question labels survive navigation and template reuse while imported templates remove responses and windows',async()=>{
  const u=ui({time:3,source:{mode:'clip',duration:30,shared:false}});u.selectTemplate();
  u.type('Question label (optional)','Context check');u.type('Response notes','PRIVATE response');u.button('Mark question').click();
  u.button('Next question').click();u.type('Question label (optional)','Next step');u.button('Previous question').click();
  assert.equal(u.input('Question label (optional)').value,'Context check');
  assert.equal(u.control.snapshot().questions[0].label,'Context check');
  u.control.update();assert.equal(u.input('Question label (optional)').value,'Context check');
  u.button('Download question template').click();const text=await u.downloads.at(-1).text();
  assert.equal(JSON.parse(text).questions[0].label,'Context check');assert.equal(text.includes('PRIVATE response'),false);
  u.importFile('template',{size:text.length,text:async()=>text});await tick();
  assert.equal(u.control.snapshot().questions[0].label,'Context check');
  assert.equal(u.control.snapshot().questions[0].answer,'');assert.equal(u.control.snapshot().questions[0].start,null);
  u.control.clear();assert.equal(u.input('Question label (optional)').value,'');
});

test('current question overview remains stable during ticks and recorded seeks are explicit and bounded',()=>{
  const u=ui({time:2,source:{mode:'clip',duration:20,shared:false}});u.selectTemplate();u.type('Question label (optional)','Opening');
  u.button('Mark question').click();u.setTime(6);u.button('End answer').click();
  const first=u.input('Select question 1: Opening'),rows=u.classNode('iw-window-rows');
  assert.match(rows.textContent,/4\.0 s/);assert.match(rows.textContent,/Not reviewed/);
  const band=u.classNode('iw-window-band');assert.equal(band.getAttribute('style'),'left:10%;width:20%;');
  first.focus();u.control.update();u.control.update();
  assert.equal(u.input('Select question 1: Opening'),first,'Playback ticks never recreate overview buttons');
  assert.equal(first.focused,true);assert.deepEqual(u.seeks,[],'Markers and selection do not seek automatically');
  u.button('Go to question time').click();assert.deepEqual(u.seeks,[2]);
  assert.equal(u.all().find(node=>node.tagName==='P'&&node.textContent.startsWith('Current source time:')).textContent,'Current source time: 00:02.0 · 00:20.0 available.');
  u.button('Next question').click();first.click();assert.equal(u.control.snapshot().activeIndex,0);
  assert.equal(u.input('Question label (optional)').value,'Opening');
  u.setSource({mode:'camera',liveActive:true});assert.equal(u.button('Go to question time').hidden,true);
  u.button('Go to question time').fire('click');assert.deepEqual(u.seeks,[2],'Live sources cannot seek even if invoked directly');
  u.setSource({mode:'demo',duration:20});u.button('Go to question time').click();assert.deepEqual(u.seeks,[2,2]);
  u.setSource({mode:'clip',duration:1});u.button('Go to question time').fire('click');assert.deepEqual(u.seeks,[2,2]);
});

test('question CSV downloads use the current or selected snapshot and saved reports cannot seek',async()=>{
  const u=ui({time:1,source:{mode:'clip',duration:20,shared:false}});u.selectTemplate();u.type('Interview title','Saved window');
  u.type('Question label (optional)','Saved label');u.type('Response notes','Saved response');u.button('Mark question').click();
  u.setReport({words:[{text:'TRANSCRIPT_ONLY',start:10,end:11,estimated:false}],exportOptions:{includeCurrentTranscript:true}});
  await u.open();u.button('Save session to library').click();
  u.type('Question label (optional)','Current label');u.type('Response notes','Current response');
  u.button('Download interview CSV').click();u.button('Download saved interview CSV').click();
  const currentCsv=await u.downloads[0].text(),savedCsv=await u.downloads[1].text();
  assert.match(currentCsv,/Current label/);assert.match(currentCsv,/Current response/);
  assert.equal(currentCsv.includes('Saved response'),false);assert.match(savedCsv,/Saved label/);assert.match(savedCsv,/Saved response/);
  assert.equal(currentCsv.includes('TRANSCRIPT_ONLY'),false);assert.equal(savedCsv.includes('TRANSCRIPT_ONLY'),false);
  const preview=u.input('Saved session preview'),descendants=[];const visit=node=>{descendants.push(node);node.children.forEach(visit);};visit(preview);
  assert.equal(descendants.some(node=>node.tagName==='BUTTON'&&/Go to|Seek|Replay/i.test(node.textContent)),false);
  u.button('Open Saved window').click();assert.deepEqual(u.seeks,[]);
  assert.equal(u.input('Question label (optional)').value,'Current label','Saved preview cannot bind its timestamps to the current source');
});
