import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8');
const html=read('evidence-network.html');
const classList=()=>({toggle(){},add(){},contains(){return false}});
class El {
 constructor(tag,text='',value=''){
  Object.assign(this,{tag,textContent:text,value,children:[],classList:classList(),style:{setProperty(){}},checked:false,open:false,isConnected:true});
 }
 append(...a){this.children.push(...a)}
 replaceChildren(...a){for(const el of this.children)el.isConnected=false;this.children=[];this.append(...a)}
 addEventListener(k,v){this['on'+k]=v}
 setAttribute(k,v){this[k]=v}
 querySelector(tag){return new El(tag)}
 showModal(){this.open=true}
 close(){this.open=false;this.onclose?.()}
 focus(){}
 scrollIntoView(){}
}
const saved='18e952c8-513a-4fc5-8838-a67969cf0542';
const tick=()=>new Promise(r=>setImmediate(r));
async function boot(mode='member',search='') {
 const elements=Object.fromEntries([...html.matchAll(/<(\w+)[^>]*?\bid="([^"]+)"[^>]*>/g)].map(([a,t,id])=>[id,Object.assign(new El(t),{hidden:/\bhidden\b/.test(a)})]));
 const document={getElementById:id=>elements[id],createElement:t=>new El(t),createTextNode:t=>new El('text',t),documentElement:new El('html'),body:new El('body'),addEventListener(){}};
 const calls=[], opts={mode};
 const window={
  BILEvidenceNetwork:{mount(el,data){opts.graph=data;return {select(){},pause(){},destroy(){}}}},
  BILAuth:{async init(){return opts.mode==='guest'?{mode:'anonymous'}:{profile:{id:'test'}}},async authHeaders(){return {Authorization:'Bearer mock'}}},
  BILOpenNetworkCard(data){opts.card=data}
 };
 const fetch=async(url,init)=>{
  calls.push([url,init]);
  assert.equal(init.headers.Authorization,'Bearer mock');
  assert.equal(init.headers['X-BIL'],'1');
  const reply=(data,status=200)=>({ok:status===200,json:async()=>data});
  if(url==='/api/command-cases?id='+saved)return reply({file:{input:{baseline:'He reads slowly.',trigger:'What happened?',words:'Please allow time.',observations:'Sam paused.',update:'The page turned.',impression:'PRIVATE',title:'PRIVATE',aim:'PRIVATE'},conclusion:'PRIVATE'}});
  assert.equal(url,'/api/command-cases');
  if(init.method==='GET')return reply({canAnalyse:true,remaining:opts.mode==='spent'?0:3,cases:[{title:'Practice 1',id:saved}],activationRequired:opts.mode==='pending'});
  if(opts.mode==='error')return reply({error:'Invalid review',remaining:2},502);
  if(opts.mode==='malformed')return reply({agents:window.BILNetworkExamples[0].agents.map(({id})=>({id})),remaining:2});
  return reply({agents:window.BILNetworkExamples[0].agents,remaining:2});
 };
 const c={window,document,location:{search},fetch,crypto,AbortSignal,URLSearchParams,Option:class extends El{constructor(text,value){super('option',text,value)}},matchMedia:()=>({matches:false,addEventListener(){}}),setTimeout(){},clearTimeout(){},confirm:()=>true};
 for(const js of ['network-examples','network-workspace'])runInNewContext(read('js/'+js+'.js'),c);
 await tick();
 const e=elements;
 const form=()=>{
    const f=e.detail.children[0];assert.equal(f.tag,'form');const [ ,select,row,field,counter,consent,explain,error,run]=f.children;
    return {f,select,field,reset:row.children[1],box:consent.children[0],counter,explain,error,run,submit:()=>f.onsubmit({preventDefault(){}})};
 };
 return {e,calls,opts,form};
}
test('guest examples, card and sign-in gate', async()=>{
 const {e,calls,opts}=await boot('guest');
 assert.equal(e.mode.textContent,'Worked example');
 assert.equal(e.logout.hidden,true);
 e.suggest.onclick(); e.openCard.onclick();assert.equal(opts.card.questions.length,3);
 await e.start.onclick();assert.match(e.dialogTitle.textContent,/Review your own/);
 assert.match(e.detail.children[2].href,/login\.html\?next=%2Fevidence-network/);assert.equal(calls.length,0);
});
test('pending approval and exhausted shared quota',async()=>{
 for(const [mode,msg] of [['pending','Command Centre access'],['spent','AI review unavailable']]){
 const {e,calls}=await boot(mode);await e.start.onclick();assert.equal(e.dialogTitle.textContent,msg);assert.equal(calls.length,1);}
});
test('verify access on return, load saved, edit, reset consent, send fictional sample, pin questions and clear',async()=>{
 const {e,calls,opts,form}=await boot('member','?review=1');
 assert.equal(e.login.hidden,true);
 const {select,field,reset,box,run,submit}=form();
 const load=async id=>{select.value=id;await select.onchange()};
 const agree=()=>{box.checked=true;box.onchange()};
 await load(saved);
 assert.equal(field.value,'He reads slowly.\nWhat happened?\nSam paused.\nPlease allow time.\nThe page turned.');
 assert.equal(run.disabled,true);await submit();assert.equal(calls.length,2);
 agree();assert.equal(run.disabled,false);
 field.value+='\nAdded line.';field.oninput();assert.equal(box.checked,false);
 agree();reset.onclick();assert.equal(box.checked,false);assert.equal(field.value,'');
 field.value='A'.repeat(401);field.oninput();agree();assert.equal(run.disabled,true);
 await load('sam');assert.equal(box.checked,false);agree();
 const waiting=submit(); assert.ok(e.close.disabled);await submit();await waiting;
 assert.equal(calls.length,3); const body=JSON.parse(calls[2][1].body);
 assert.deepEqual(Object.keys(body).sort(),['consent','fictional','notes','op','runId']);
 assert.equal(body.op,'network');assert.ok(body.fictional&&body.consent);
 assert.equal(body.notes.length,6);assert.doesNotMatch(JSON.stringify(body),/PRIVATE/);
 assert.equal(e.mode.textContent,'AI review');assert.equal(e.dialog.open,false);
 assert.equal(e.scenario.value,'mine');assert.equal(opts.graph.agents.length,8);
 e.pick.onclick();e.openCard.onclick();assert.equal(opts.card.questions.length,1);
 e.clear.onclick();assert.equal(e.scenario.value,'sam');assert.equal(e.clear.hidden,true);
 await e.start.onclick();assert.equal(form().field.value,'');
});
test('provider failure preserves active case and draft, updates remaining, resets consent',async()=>{
 const {e,form}=await boot('error');await e.start.onclick();
 const {field,box,run,submit,error,explain}=form();
 field.value='Sam paused.';field.oninput();box.checked=true;box.onchange();await submit();
 assert.equal(e.scenario.value,'sam');assert.ok(e.dialog.open);assert.ok(run.disabled);assert.ok(!e.close.disabled);assert.ok(!box.checked);
 assert.equal(error.textContent,'Invalid review');assert.equal(field.value,'Sam paused.');assert.match(explain.textContent,/2 left/);
 e.dialog.close();await e.start.onclick();assert.equal(form().field.value,'Sam paused.');
});
test('unsent drafts remain clearable after switching examples',async()=>{
 const {e,form}=await boot();await e.start.onclick();const {field}=form();
 field.value='Sam paused.';field.oninput();e.dialog.close();
 assert.equal(e.clear.hidden,false);e.scenario.onchange({target:{value:'jo'}});assert.equal(e.clear.hidden,false);
});
test('incomplete success payload should preserve active example',async()=>{
 const {e,form}=await boot('malformed');await e.start.onclick();
 const {field,box,submit}=form(); field.value='Sam paused.';field.oninput();box.checked=true;box.onchange();await submit();
 assert.ok(e.dialog.open);assert.equal(e.scenario.value,'sam');
});
