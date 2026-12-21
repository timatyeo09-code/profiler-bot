import {test,afterEach} from 'node:test';
import assert from 'node:assert/strict';
import {mountConversationReview} from '../js/conversation-review.js';

const original={document:globalThis.document,window:globalThis.window};
afterEach(()=>{
  for(const key of ['document','window']){
    if(original[key]===undefined)delete globalThis[key];else globalThis[key]=original[key];
  }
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
