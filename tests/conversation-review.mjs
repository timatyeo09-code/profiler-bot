import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {mountConversationReview} from '../js/conversation-review.js';

const original={document:globalThis.document,window:globalThis.window,createObjectURL:URL.createObjectURL,revokeObjectURL:URL.revokeObjectURL};
afterEach(()=>{
  for(const key of ['document','window']){
    if(original[key]===undefined)delete globalThis[key];else globalThis[key]=original[key];
  }
  URL.createObjectURL=original.createObjectURL;URL.revokeObjectURL=original.revokeObjectURL;
});

// A small DOM fixture makes edits and source transitions observable without a
// browser dependency. Reading or writing HTML is deliberately unsupported.
function ui({time=0,parentHidden=false}={}){
  class El extends EventTarget{
    constructor(tag){super();this.tagName=tag.toUpperCase();this.children=[];this.value='';this.hidden=false;this.disabled=false;this._text='';this.attributes={};}
    append(...nodes){for(const node of nodes){node.parent=this;this.children.push(node);}}
    replaceChildren(...nodes){for(const node of this.children)node.parent=null;this.children=[];this.append(...nodes);}
    setAttribute(name,value){this.attributes[name]=String(value);}
    getAttribute(name){return this.attributes[name];}
    set textContent(value){this._text=String(value);this.replaceChildren();}
    get textContent(){return this._text+this.children.map(node=>node.textContent).join('');}
    set innerHTML(_){throw Error('HTML insertion is not allowed');}
    get innerHTML(){throw Error('HTML parsing is not allowed');}
    focus(){this.focused=true;}
    scrollIntoView(){}
    fire(type){this.dispatchEvent(new Event(type));}
    click(){if(!this.disabled)this.fire('click');}
    remove(){this.parent?.replaceChildren(...this.parent.children.filter(node=>node!==this));}
  }
  globalThis.document={createElement:tag=>new El(tag),body:new El('body')};
  globalThis.window={confirm:()=>true};
  const parent=new El('div');parent.hidden=parentHidden;
  const seeks=[],changes=[];
  const control=mountConversationReview({parent,getTime:()=>time,seek:t=>seeks.push(t),onChange:()=>changes.push(true)});
  const all=()=>{const nodes=[];const walk=node=>{nodes.push(node);node.children.forEach(walk);};walk(parent);return nodes;};
  const find=predicate=>all().find(predicate);
  const buttons=text=>all().filter(node=>node.tagName==='BUTTON'&&node.textContent===text);
  const button=text=>{const result=buttons(text)[0];assert.ok(result,'Button exists: '+text);return result;};
  const input=label=>{const result=find(node=>node.getAttribute('aria-label')===label);assert.ok(result,'Input exists: '+label);return result;};
  const type=(label,value)=>{const el=input(label);el.value=String(value);el.fire('input');return el;};
  const classNode=cls=>find(node=>node.className===cls);
  const manual=(key,text,start,end=start)=>{
    type('Words in statement '+key,text);type(key+' start (seconds)',start);type(key+' end (seconds)',end);
  };
  return {control,parent,seeks,changes,all,buttons,button,input,type,classNode,manual,setTime:value=>{time=value;}};
}
const words=[
  {text:'We agreed Monday.',start:1,end:2,estimated:true},
  {text:'Friday works.',start:4,end:5,estimated:false}
];

test('interview notes export without comparisons, survive live stop and clear with a new source',()=>{
  const u=ui({time:2});
  u.control.update({mode:'camera',duration:20,words:[],liveActive:true});
  u.button('Interview practice & saved sessions').click();
  assert.equal(u.classNode('iw-workspace').open,true);
  u.button('Add question').click();
  u.type('Current interview question','What should happen next?');
  u.type('Response notes','We agreed a review on Tuesday.');
  u.button('Mark question').click();u.setTime(5);u.button('End answer').click();
  assert.equal(u.control.hasEdits(),true);
  assert.equal(u.button('JSON').disabled,false);
  assert.match(u.classNode('cr-preview').textContent,/We agreed a review on Tuesday/);
  u.control.update({mode:'camera',duration:20,words:[],liveActive:false});
  assert.equal(u.control.exportSnapshot().interview.questions[0].answer,'We agreed a review on Tuesday.');
  assert.equal(u.control.exportSnapshot().interview.questions[0].end,5);
  assert.equal(u.button('Mark question').disabled,true);
  assert.deepEqual(u.seeks,[]);
  u.control.clear();
  assert.equal(u.control.hasEdits(),false);
  assert.equal(u.control.exportSnapshot().interview,undefined);
  assert.equal(u.button('JSON').disabled,true);
});

test('live question windows use the advancing clock and export a covering source duration',()=>{
  const u=ui({time:5});
  u.control.update({mode:'camera',duration:5,words:[],liveActive:true});
  u.button('Add question').click();u.setTime(5.2);u.button('Mark question').click();
  u.setTime(8.3);u.button('End answer').click();
  const report=u.control.exportSnapshot();
  assert.equal(report.interview.questions[0].start,5.2);
  assert.equal(report.interview.questions[0].end,8.3);
  assert.ok(report.source.duration>=8.3);
});

test('labelled current-source question windows navigate through the host seek callback',()=>{
  const u=ui({time:2});
  u.control.update({mode:'clip',duration:20,words:[]});
  u.button('Add question').click();u.type('Question label (optional)','Opening context');
  u.button('Mark question').click();u.setTime(9);u.button('End answer').click();
  u.button('Go to question time').click();
  assert.deepEqual(u.seeks,[2]);
  assert.equal(u.control.exportSnapshot().interview.questions[0].label,'Opening context');
  assert.match(u.classNode('cr-preview').textContent,/Opening context/);
  u.control.update({mode:'camera',duration:10,words:[],liveActive:true});
  u.button('Add question').click();u.button('Mark question').click();
  assert.equal(u.button('Go to question time').hidden,true);
  u.button('Go to question time').click();
  assert.deepEqual(u.seeks,[2]);
});

test('quoted statements survive transcript updates and corrections retain their selected snapshot',()=>{
  const u=ui({parentHidden:true});
  assert.equal(u.classNode('cr-review').hidden,true);
  u.control.update({mode:'clip',duration:0,words:[]});
  assert.equal(u.button('Save conversation review').disabled,true);
  assert.match(u.classNode('cr-source').textContent,/Choose a recorded clip/);
  u.control.update({mode:'clip',duration:20,words});
  assert.equal(u.parent.hidden,true,'The component never unhides the Training Mode host');
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();
  u.type('Words in statement A','We agreed on Monday.');
  u.type('A start (seconds)','1.2');
  const changedWords=words.map(word=>({...word,text:'Updated caption.'}));
  u.control.update({mode:'clip',duration:20,words:changedWords});
  assert.equal(u.input('Words in statement A').value,'We agreed on Monday.');
  assert.equal(u.input('A start (seconds)').value,'1.2');
  u.button('Save conversation review').click();
  const saved=u.control.snapshot().reviews[0];
  assert.equal(saved.a.text,'We agreed on Monday.');
  assert.equal(saved.a.original.text,'We agreed Monday.');
  assert.equal(saved.a.original.start,1);
  assert.equal(saved.a.original.estimated,true);
  assert.equal(saved.a.corrected,true);
  assert.equal(saved.b.corrected,false);
  assert.equal(u.input('Words in statement A').value,'');
  saved.a.original.text='External mutation';
  assert.equal(u.control.snapshot().reviews[0].a.original.text,'We agreed Monday.');
  u.button('Edit review 1').click();
  u.type('Words in statement A','Monday was proposed.');
  u.button('Update saved review').click();
  assert.equal(u.control.snapshot().reviews[0].a.original.text,'We agreed Monday.');
  assert.equal(u.control.snapshot().reviews.length,1);
  assert.ok(u.changes.length>5);
});

test('cumulative live captions and frozen work survive stop and feed restart without replay',()=>{
  const u=ui({time:190});
  const later=words.map(word=>({...word,start:word.start+180,end:word.end+180}));
  u.control.update({mode:'camera',duration:190,words:later,liveActive:true});
  assert.equal(u.input('A start (seconds)').max,'190');
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();
  assert.equal(u.input('A start (seconds)').value,'181');
  u.control.update({mode:'camera',duration:190,words:[],liveActive:false});
  assert.equal(u.input('Words in statement A').value,'We agreed Monday.');
  assert.equal(u.control.snapshot().words.length,0);
  assert.equal(u.button('Go to A').hidden,true);
  u.button('Go to A').click();
  assert.deepEqual(u.seeks,[]);
  assert.equal(u.buttons('Go to excerpt').length,0);
  assert.match(u.classNode('cr-source').textContent,/live replay is unavailable/);
  u.button('Save conversation review').click();
  assert.equal(u.control.snapshot().reviews.length,1);
  u.control.update({mode:'camera',duration:195,words:[{text:'New feed.',start:192,end:193}],liveActive:true});
  assert.equal(u.control.snapshot().reviews[0].a.original.start,181);
  assert.equal(u.control.snapshot().words[0].text,'New feed.');
  assert.equal(u.control.hasEdits(),true);
});

test('using the current time at a fractional source end creates a valid point marker',()=>{
  for(const mode of ['clip','camera']){
    const u=ui({time:17.98});
    u.control.update({mode,duration:17.98,words:[],liveActive:false});
    u.type('Words in statement A','First statement');u.type('Words in statement B','Second statement');
    u.buttons('Use current time').forEach(button=>button.click());
    assert.equal(u.input('A start (seconds)').value,'17.9');
    u.button('Save conversation review').click();
    assert.equal(u.control.snapshot().reviews.length,1);
    assert.equal(u.control.snapshot().reviews[0].a.point,true);
    assert.equal(u.control.snapshot().reviews[0].a.timing,'manually entered');
  }
});

test('clear and source changes remove drafts, selected originals and saved reviews',()=>{
  const u=ui();
  u.control.update({mode:'clip',duration:20,words});
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();
  u.button('Save conversation review').click();
  u.button('Edit review 1').click();
  u.control.clear();
  assert.equal(u.control.hasEdits(),false);
  assert.equal(u.classNode('cr-review').hidden,true);
  assert.equal(u.control.snapshot().reviews.length,0);
  assert.equal(u.input('Words in statement A').value,'');
  u.control.update({mode:'camera',duration:10,words,shared:false});
  u.buttons('Use as A')[0].click();
  u.control.update({mode:'camera',duration:10,words:[],shared:true});
  assert.equal(u.control.hasEdits(),false);
  u.manual('A','Manual',1);u.manual('B','Also manual',2);
  u.control.update({mode:'demo',duration:20,words});
  assert.equal(u.control.hasEdits(),false);
  assert.equal(u.input('Words in statement B').value,'');
});

test('manual input validation is visible and source text is rendered only as text',()=>{
  const u=ui();
  const literal='<img src=x onerror=alert(1)>.';
  u.control.update({mode:'clip',duration:20,words:[{text:literal,start:1,end:2}]});
  assert.equal(u.classNode('cr-quote').textContent,literal);
  assert.equal(u.all().filter(node=>node.tagName==='IMG').length,0);
  u.buttons('Use as A')[0].click();u.manual('B','Second statement',30);
  u.button('Save conversation review').click();
  assert.equal(u.control.snapshot().reviews.length,0);
  assert.match(u.classNode('cr-status').textContent,/Statement B: Use times between/);
  assert.equal(u.input('Words in statement A').maxLength,600);
  assert.equal(u.input('What did you see or hear?').maxLength,1200);
  u.type('B start (seconds)',3);u.type('B end (seconds)',4);
  u.button('Save conversation review').click();
  assert.equal(u.classNode('cr-saved-quote').textContent,literal);
  u.button('Remove review 1').click();
  assert.equal(u.control.hasEdits(),false);
});

test('local transcript search filters excerpts and never changes frozen statements',()=>{
  const u=ui();u.control.update({mode:'clip',duration:20,words});
  u.buttons('Use as A')[0].click();
  u.type('Search transcript excerpts',' FRIDAY ');
  assert.equal(u.buttons('Use as A').length,1);
  assert.equal(u.classNode('cr-quote').textContent,'Friday works.');
  assert.match(u.classNode('cr-results').textContent,/1 of 2 excerpts match/);
  assert.equal(u.input('Words in statement A').value,'We agreed Monday.');
  u.type('Search transcript excerpts','nonexistent words');
  assert.equal(u.buttons('Use as B').length,0);
  assert.match(u.classNode('cr-results').textContent,/No excerpts match/);
  assert.equal(u.input('Words in statement A').value,'We agreed Monday.');
  u.type('Search transcript excerpts','');
  assert.equal(u.buttons('Use as B').length,2);
  u.control.update({mode:'camera',duration:20,words:[]});
  assert.equal(u.input('Search transcript excerpts').value,'');
  assert.match(u.classNode('cr-results').textContent,/0 excerpts available/);
});

test('readiness reflects source, available words and saved reviews without opening the Training host',()=>{
  const u=ui({parentHidden:true});
  u.control.update({mode:'clip',duration:0,words:[],setup:{message:'Choose a clip above. No camera will start here.'}});
  assert.match(u.classNode('cr-readiness').textContent,/SourceChoose a source above/);
  assert.equal(u.classNode('cr-setup').textContent,'Choose a clip above. No camera will start here.');
  assert.equal(u.parent.hidden,true);
  u.control.update({mode:'clip',duration:20,words});
  assert.match(u.classNode('cr-readiness').textContent,/SourceReadyWords2 words available/);
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();u.button('Save conversation review').click();
  assert.match(u.classNode('cr-readiness').textContent,/Saved reviews1 saved/);
  u.control.update({mode:'camera',duration:20,words:[],setup:{message:'<b>Audio unavailable</b>; enter words manually.'}});
  assert.equal(u.classNode('cr-setup').textContent,'<b>Audio unavailable</b>; enter words manually.');
  assert.equal(u.all().filter(node=>node.tagName==='B').length,0);
  u.manual('A','A manual statement',1);
  assert.match(u.classNode('cr-readiness').textContent,/WordsManual statements entered/);
  u.button('Clear draft').click();
  assert.match(u.classNode('cr-readiness').textContent,/WordsAdd words or enter statements/);
  assert.equal(u.parent.hidden,true);
});

test('explicit moment selection copies nearby wording and falls back to manual entry without invention',()=>{
  const u=ui();u.control.update({mode:'clip',duration:20,words});
  assert.equal(u.control.selectMoment(4.5,'b'),true);
  assert.equal(u.input('Words in statement B').value,'Friday works.');
  assert.equal(u.input('Words in statement B').focused,true);
  assert.equal(u.input('B start (seconds)').value,'4');
  assert.deepEqual(u.seeks,[],'Selecting an excerpt never starts media playback');
  globalThis.window.confirm=()=>false;
  assert.equal(u.control.selectMoment(1.5,'b'),false);
  assert.equal(u.input('Words in statement B').value,'Friday works.');
  assert.equal(u.control.selectMoment(18,'a'),false);
  assert.equal(u.input('Words in statement A').value,'');
  assert.equal(u.input('A start (seconds)').value,'');
  assert.equal(u.input('Words in statement A').focused,true);
  assert.match(u.classNode('cr-status').textContent,/No transcript words are available near this moment/);
  u.control.update({mode:'camera',duration:200,words:[]});
  assert.equal(u.control.selectMoment(190,'a'),false);
  assert.equal(u.control.snapshot().reviews.length,0);
  assert.equal(u.control.selectMoment(1,'invalid'),false);
});

test('all four local question templates are editable and replacing a question respects confirmation',()=>{
  const u=ui();u.control.update({mode:'clip',duration:20,words});
  assert.equal(u.classNode('cr-templates').children.length,4);
  u.button('Clarify the wording').click();
  assert.match(u.input('Your next neutral question').value,/What did you mean/);
  u.type('Your next neutral question','What did Monday mean in your plan?');
  globalThis.window.confirm=()=>false;
  u.button('Check the plan').click();
  assert.equal(u.input('Your next neutral question').value,'What did Monday mean in your plan?');
  globalThis.window.confirm=()=>true;
  u.button('Add context').click();
  assert.match(u.input('Your next neutral question').value,/What context/);
  u.button('Invite a correction').click();
  u.type('Your next neutral question','Have I understood the plan correctly?');
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();u.button('Save conversation review').click();
  assert.equal(u.control.snapshot().reviews[0].question,'Have I understood the plan correctly?');
});

test('export preview and snapshots include only saved reviews until transcript sharing is chosen',()=>{
  const u=ui();
  u.control.update({mode:'clip',duration:20,words:[...words,{text:'UNSELECTED PRIVATE CONTEXT.',start:10,end:12}]});
  const include=u.input('Include current transcript in exports');
  assert.equal(include.checked,false);
  for(const label of ['Export review .md','JSON','Download print-ready HTML'])assert.equal(u.button(label).disabled,true);
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();u.button('Save conversation review').click();
  assert.equal(u.control.snapshot().words.length,3);
  assert.equal(u.control.exportSnapshot().words.length,0);
  assert.equal(u.control.exportSnapshot().exportOptions.includeCurrentTranscript,false);
  assert.doesNotMatch(u.classNode('cr-preview').textContent,/UNSELECTED PRIVATE CONTEXT/);
  assert.match(u.classNode('cr-preview').textContent,/We agreed Monday/);
  assert.equal(u.button('Download print-ready HTML').disabled,false);
  u.type('Review title (optional)','<img onerror=alert(1)> Team review');
  assert.equal(u.control.exportSnapshot().metadata.reviewTitle,'<img onerror=alert(1)> Team review');
  assert.match(u.classNode('cr-preview').textContent,/&lt;img/);
  assert.equal(u.all().filter(node=>node.tagName==='IMG').length,0);
  u.type('Review title (optional)','x'.repeat(140));
  assert.equal(u.control.exportSnapshot().metadata.reviewTitle.length,120);
  include.checked=true;include.fire('change');
  assert.equal(u.control.exportSnapshot().words.length,3);
  assert.match(u.classNode('cr-preview').textContent,/UNSELECTED PRIVATE CONTEXT/);
  include.checked=false;include.fire('change');
  assert.doesNotMatch(u.classNode('cr-preview').textContent,/UNSELECTED PRIVATE CONTEXT/);
  u.type('Words in statement A','Unfinished draft');
  assert.match(u.classNode('cr-preview').textContent,/An unfinished statement-comparison draft was not included/);
  u.button('Clear draft').click();
  assert.doesNotMatch(u.classNode('cr-preview').textContent,/An unfinished statement-comparison draft/);
});

test('clearing a source resets search, title and transcript export consent; live restart preserves them',()=>{
  const u=ui();u.control.update({mode:'camera',duration:190,words});
  u.type('Search transcript excerpts','Monday');u.type('Review title (optional)','Practice review');
  const include=u.input('Include current transcript in exports');include.checked=true;include.fire('change');
  assert.equal(u.button('JSON').disabled,false,'Transcript-only export requires the explicit option');
  u.control.update({mode:'camera',duration:190,words:[],liveActive:false});
  assert.equal(u.input('Review title (optional)').value,'Practice review');
  assert.equal(u.input('Search transcript excerpts').value,'Monday');
  assert.equal(include.checked,true);
  assert.equal(u.button('JSON').disabled,true,'No saved work and no current words cannot be exported');
  u.control.clear();
  assert.equal(include.checked,false);
  assert.equal(u.input('Search transcript excerpts').value,'');
  assert.equal(u.input('Review title (optional)').value,'');
  assert.equal(u.control.hasEdits(),false);
  u.control.update({mode:'clip',duration:20,words});
  assert.equal(u.button('JSON').disabled,true);
});

test('all downloads apply the same transcript choice and standalone HTML is offered locally',async()=>{
  const u=ui(),blobs=[];
  URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:test-only';};URL.revokeObjectURL=()=>{};
  u.control.update({mode:'clip',duration:20,words:[...words,{text:'EXTRA TRANSCRIPT.',start:10,end:11}]});
  u.buttons('Use as A')[0].click();u.buttons('Use as B')[1].click();u.button('Save conversation review').click();
  u.type('Review title (optional)','Team review');
  u.button('JSON').click();u.button('Export review .md').click();u.button('Download print-ready HTML').click();
  assert.equal(blobs.length,3);
  const [json,markdown,html]=await Promise.all(blobs.map(blob=>blob.text()));
  assert.equal(JSON.parse(json).words.length,0);
  assert.equal(JSON.parse(json).metadata.reviewTitle,'Team review');
  assert.match(markdown,/Review title:\*\* Team review/);
  assert.match(html,/<!doctype html>/);
  assert.match(html,/@media print/);
  assert.doesNotMatch(json+markdown+html,/EXTRA TRANSCRIPT/);
  const include=u.input('Include current transcript in exports');include.checked=true;include.fire('change');
  u.button('Download print-ready HTML').click();
  assert.match(await blobs[3].text(),/EXTRA TRANSCRIPT/);
  assert.equal(blobs[3].type,'text/html;charset=utf-8');
  u.control.clear();u.control.update({mode:'clip',duration:20,words:[]});
  u.button('Add question').click();u.button('Download print-ready HTML').click();
  assert.equal(u.classNode('cr-status').textContent,'Export prepared with 0 statement comparisons and 1 interview question.');
});
