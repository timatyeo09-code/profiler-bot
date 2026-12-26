import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../js/training.js',import.meta.url),'utf8');
const api=readFileSync(new URL('../api/training.js',import.meta.url),'utf8');
async function get(access,method='GET'){
 const ctx={authenticate:async()=>access};
 vm.runInNewContext(api.replace(/^import .*/,'').replace('export default ',''),ctx);
 const res={setHeader(){},status(code){this.code=code;return this},json(data){this.data=data}};
 await ctx.handler({method},res);return res
}
const library=(await get({mode:'authenticated',profile:{id:'member'},tier:'professional'})).data;
test('library requires a full active account',async()=>{
 for(const access of [{mode:'legacy'},{mode:'authenticated',tier:'demo',profile:{id:'x'}},{error:'expired',status:403},{error:'anonymous',status:401}]){
 const r=await get(access);assert.equal(r.code,access.status||403);assert.ok(!r.data.cases)}
 assert.equal((await get({},'POST')).code,405);
 assert.match((await start('demo')).main.innerHTML,/Member access required/);
});
async function start(id='member',search='',reply='[0,8,5]',store=new Map()){
 const requests=[], dom={},ui={};
 const element=k=>dom[k]??={focus(){},before(){},querySelector:element,style:{setProperty(){}},innerHTML:'',getContext:()=>new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:s=>({width:s.length*20})},{get:(o,k)=>o[k]||(()=>{})})};
 const db={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
 const ctx={localStorage:db,addEventListener(){},window:{BILAuth:{init:async()=>({}),workspace:async()=>db,state:{profile:{id}},authHeaders:async()=>({})},scrollTo(){}},location:{protocol:id==='local'?'file:':'https:',search},document:{querySelectorAll:()=>[],querySelector:element,addEventListener:(k,v)=>ui[k]=v},performance:{now:()=>0},setInterval(){},clearInterval(){},matchMedia:()=>({matches:false}),AbortController,setTimeout,clearTimeout,URLSearchParams,fetch:async(path,o)=>{if(path==="/api/training")return {ok:id!=="demo",status:id==="demo"?403:200,json:async()=>library};requests.push([path,JSON.parse(o.body)]);return {ok:true,json:async()=>({result:'What matters?',reply})}}};
 await vm.runInNewContext(source,ctx);
 return {store,requests,element,main:element('main'),click:(go,sure=false)=>ui.click({target:{closest:()=>({dataset:{go,sure},setAttribute(){}})}})};
}
test('active member required',async()=>assert.match((await start(null)).main.innerHTML,/Sign in/));
test('all cases, first attempts, AI consent and weekly score',async()=>{
 const {store,requests,element,main,click}=await start();
 await click('Cases');assert.equal(new Set(element('.cards').innerHTML.match(/case:\d+/g)).size,100);
 for(let i=0;i<100;i++){
  await click('case:'+i);await click('question');
  for(let j=0;j<3;j++)await click('pick:1');
  assert.match(main.innerHTML,/What would you say/);await click('finish');assert.match(main.innerHTML,/3 \/ 3/);
 }
 await click('case:0');await click('question');for(let j=0;j<3;j++)await click('pick:2');
 await click('finish');assert.match(main.innerHTML,/Replay/);const records=Object.values(JSON.parse(store.get('bil.training.v1')).log);
 assert.equal(records.length,100);assert.equal(records.filter(r=>r.daily).length,1);assert.ok(records.every(r=>r.score===3));
 await click('ai');assert.equal(requests.length,0);element('#ok').checked=true;element('#angle').value='needs';await click('ai');
 assert.equal(requests[0][0],'/api/next-question');assert.equal(requests[0][1].fictional,true);assert.ok(requests[0][1].context.length<=500);
 await click('Progress');assert.match(main.innerHTML,/100\/100/);await click('Weekly');assert.match(main.innerHTML,/3 \/ 21/);
 await click('Reset');await click('begin');assert.equal(element('#ring').textContent,'60s')
})
test('member path, review, search, rehearsal and saved cases',async()=>{
 const {element,click,main,store}=await start();
 assert.match(main.innerHTML,/Daily case/)
 await click('read:2');await click('star');await click('question')
 for(let j=0;j<3;j++)await click('pick:2');
 element('#line').value='Are you upset? Can I help?'
 await click('check');assert.match(element('#tips').innerHTML,/assumes an emotion/)
 await click('finish');assert.doesNotMatch(JSON.stringify([...store]),/upset/);
 await click('filter:Review');assert.match(element('#cards')?.innerHTML||element('.cards').innerHTML,/case:2"/)
 await click('filter:Saved');assert.match(element('.cards').innerHTML,/case:2"/)
 await click('case:2');await click('question');for(let i=0;i<3;i++)await click('pick:1');await click('finish')
 await click('filter:Review');assert.match(element('.cards').innerHTML,/No matches/)
 await click('all');element('#find').oninput({target:{value:'Sam'}});assert.equal(element('.cards').innerHTML.match(/case:/g).length,5)
 await click('case:0');element('#pause').onclick();assert.equal(element('#pause').textContent,'Resume');element('#pause').onclick();assert.equal(element('#pause').textContent,'Pause')
})

test('tree entry, filtering, 12 assistants, choice paths, privacy and separate progress',async()=>{
 const {main,element,requests,store,click}=await start('member','?view=tree');
 assert.match(main.innerHTML,/BIL Intelligence Tree/);
 assert.equal(element('#branches').innerHTML.match(/class="leaf"/g).length,12);
 element('#look').oninput({target:{value:'negotiation'}})
 assert.equal(element('#branches').innerHTML.match(/class="leaf"/g).length,1);
 element('#scene').onchange({target:{value:'0'}});
 for(let i=0;i<12;i++){
  await click('tool:'+i);
  assert.match(main.innerHTML,/Mark complete|Build a baseline/);
  if(i===2){await click('begin');assert.equal(element('#ring').textContent,'60s')}
  if(i===4){await click('branch:1');assert.match(element('#outcome').textContent,/decide/)}
  if(i===5){element('#line').value='Are you afraid?';await click('check');assert.match(element('#tips').innerHTML,/assumes an emotion/)}
  if(i===7){
    for(const answer of [0,1]){
      await click('tool:7');await click('branch:'+answer);await click('branch:1');
      assert.match(element('#outcome').innerHTML,answer?/timing first/:/time to think/);
    }
  }
  if(i===10){await click('case:0');await click('question');for(let k=0;k<3;k++)await click('pick:2');await click('finish');await click('tool:10');assert.match(main.innerHTML,/Across 1 first/)}
  if(i<10&&i!==2){
   const size=requests.length;
   element('#draft0').value='my private draft';
   element('#ok').checked=false;await click('ai');assert.equal(requests.length,size);
   element('#ok').checked=true;element('#focus').value='values';await click('ai');
   const data=requests.at(-1)[1];assert.ok(data.consent&&data.fictional&&data.context.length<=500);assert.match(data.context,/Sam says/);assert.doesNotMatch(data.context,/private draft|afraid/);
   assert.ok(['observe','values','decisions','needs'].includes(data.angle));assert.equal(element('#reply').textContent,'What matters?');
  }
  await click('trained')
 }
 assert.match(main.innerHTML,/12\/12 tried/);assert.equal(requests.length,9);
 assert.equal(Object.keys(JSON.parse(store.get('bil.training.v1')).log).length,1);
 assert.doesNotMatch(JSON.stringify([...store]),/private draft|afraid/);
})
test('Academy workbench, sources, privacy, portfolio and weekly report',async()=>{
 const {main,click,store,requests,element:e}=await start('member','?view=academy&week=7');
 assert.match(main.innerHTML,/Ground an answer/);
 assert.match(main.innerHTML,/My development report/);
 e('#findSource').oninput({target:{value:'zzz-not-found'}});assert.equal(e('#cardArea').hidden,true);
 e('#findSource').oninput({target:{value:'Sam'}});assert.match(e('#evidence').textContent,/Sam/);
 e('#why').onchange({target:{value:'2'}});assert.match(e('#promptText').value,/priorities/);
 e('#answer').value='Clearly lying. “Made-up text”';await click('audit');
 assert.match(e('#review').textContent,/no exact match/);assert.match(e('#review').textContent,/certainty/);
 await click('ai');assert.equal(requests.length,0);e('#ok').checked=true;await click('ai');
 assert.equal(requests[0][1].angle,'values');assert.doesNotMatch(JSON.stringify(requests),/Made-up/);
 assert.match(e('#aiProof').textContent,/Question returned/);
 await click('lesson:11');await click('markUnit');assert.match(e('#assess').textContent,/Complete weeks/);
 for(let i=0;i<11;i++){await click('lesson:'+i);await click('markUnit')}
 await click('lesson:11');for(let i=0;i<5;i++)e('#rub'+i).onchange({target:{checked:true}})
 await click('markUnit');assert.match(main.innerHTML,/12 of 12/);
 assert.doesNotMatch(JSON.stringify([...store]),/Made-up|What matters/);
 await click('wipeMem',true);assert.equal(store.has('bil.academy.v1'),false);
 await click('Weekly');assert.match(main.innerHTML,/My development report/);
})
test('Suite Brain matches locally, limits AI context and resumes a case across tools',async()=>{
 const {main,click,element:e,store,requests}=await start('member','?view=brain');
 assert.match(main.innerHTML,/Suite Brain/);
 const goal='Sam difficult meeting private8843';
 e('#goal').value=goal;await click('suggest');assert.match(e('#plan').innerHTML,/Handle disagreement/);
 const id=e('#facts').textContent.split(' ')[1];
 assert.match(e('#facts').textContent,/Sam/);
 assert.equal(requests.length,0);await click('ai');assert.equal(requests.length,0);
 e('#ok').checked=true;await click('ai');assert.equal(requests.length,1);
 assert.doesNotMatch(JSON.stringify(requests),/private8843/);
 await click('pinRun');assert.match(main.innerHTML,/loadRun:0/);
 await click('recipe:8');await click('loadRun:0');await click('startRun');
 assert.match(main.innerHTML,/One quiet minute/);assert.match(main.innerHTML,/Step done/);
 await click('stepDone');assert.match(main.innerHTML,/Difficult conversation simulator/);
 await click('Brain');assert.match(main.innerHTML,/Continue step 2/);await click('continueRun');
 await click('stepDone');assert.match(main.innerHTML,/Neutral question generator/);
 await click('stepDone');assert.match(main.innerHTML,/Completed/);
 assert.equal(store.has('bil.training.v1'),false);assert.doesNotMatch(JSON.stringify([...store]),/private8843/);
 await click('recipe:4');await click('startRun');assert.match(main.innerHTML,/Assistant builder/);
 assert.equal(e('#evidence').textContent.split(' ')[1],id);
 await click('stepDone');assert.equal(e('#evidence').textContent.split(' ')[1],id);
 await click('stepDone');await click('stepDone');
 await click('dropRun:0');await click('closeRun');assert.equal(store.has('bil.brain.v1'),false)
});
test('Suite Brain runs all presets and custom steps without side effects',async()=>{
 const {click,element:e,requests,main}=await start('member','?view=brain');
 assert.equal((e('#plan').innerHTML.match(/<option value="\d+"[^>]*>\d{3} ·/g)||[]).length,99);
 for(let n=0;n<13;n++){
  await click('recipe:'+n);await click('startRun');
  for(let k=0;k<3;k++){assert.match(main.innerHTML,/Step done/);await click('stepDone')}
  assert.match(main.innerHTML,/Completed/)
 }
 e('#part0').onchange({target:{value:'15'}});await click('startRun');assert.match(main.innerHTML,/My development report/);assert.equal(requests.length,0);
 await click('Brain');e('#goal').value='<svg onload=alert(1)>';await click('suggest');assert.match(e('#match').textContent,/No clear match/);
 assert.doesNotMatch(e('#plan').innerHTML,/onload=alert/);
});
test('Claude plan requires opt-in, validates tool IDs and waits for member review',async()=>{
 for(const reply of ['[0,8,5]','[0,8,555]','[1,1,2]','<img src=x>']){
 const {click,requests,element:e,main}=await start('member','?view=brain',reply);
 e('#goal').value='meeting secret55';await click('suggest');await click('aiPlan');assert.equal(requests.length,0);
 e('#planConsent').checked=true;await click('aiPlan');
 assert.equal(requests[0][0],'/api/chat');assert.doesNotMatch(JSON.stringify(requests),/secret55/);
 assert.match(main.innerHTML,/Suite Brain/);
 if(reply==='[0,8,5]'){assert.match(e('#offer').innerHTML,/Negotiation preparation/);await click('applyPlan');await click('startRun');await click('stepDone');assert.match(main.innerHTML,/Negotiation preparation/)}
 else {assert.equal(e('#offer').innerHTML,'');assert.match(e('#planStatus').textContent,/unchanged/)}
 }
})

test('Member can leave during a workflow and resume after reopening Suite Brain',async()=>{
 const first=await start('member','?view=brain');
 await first.click('recipe:1');await first.click('pinRun');await first.click('startRun');await first.click('stepDone');
 const next=await start('member','?view=brain',undefined,first.store);
 assert.match(next.main.innerHTML,/Continue step 2/);
 assert.match(next.main.innerHTML,/loadRun:0/);
 await next.click('continueRun');assert.match(next.main.innerHTML,/Difficult conversation simulator/);
 await next.click('stepDone');await next.click('stepDone');
 assert.match(next.main.innerHTML,/Completed/);
});
test('Sign-in retry retains the Suite Brain route',async()=>{
 const view=await start(null,'?view=brain');
 assert.match(view.main.innerHTML,/%2Ftraining.html%3Fview%3Dbrain/);
});
test('Blocked browser storage never reports a successful save',async()=>{
 const view=await start('member','?view=brain',undefined,{get(){},set(){throw Error('storage disabled')}});
 await view.click('pinRun');
 assert.match(view.element('#planStatus').textContent,/visit only/);
});
test('Chat sends supported model and returns the plan through the handler',async()=>{
 const chat=readFileSync(new URL('../api/chat.js',import.meta.url),'utf8');
 let payload;
 const ctx={process:{env:{ANTHROPIC_API_KEY:'test'}},AbortSignal,requireEngineAccess:async()=>({tier:'professional'}),demoWatermark:r=>r,fetch:async(url,o)=>{
   assert.equal(url,'https://api.anthropic.com/v1/messages');
   payload=JSON.parse(o.body);return {ok:true,json:async()=>({content:[{type:'text',text:'[2,7,5]'}]})}
 }};
 vm.runInNewContext(chat.replace(/^import .*/,'').replace('export default ',''),ctx);
 const view=await start('member','?view=brain');view.element('#planConsent').checked=true;await view.click('aiPlan');
 const res={setHeader(){},status(code){this.code=code;return this},json(data){this.data=data}};
 await ctx.handler({method:'POST',body:view.requests[0][1]},res);
 assert.equal(payload.model,'claude-sonnet-4-6');assert.equal(res.code,200);assert.equal(res.data.reply,'[2,7,5]');
});
