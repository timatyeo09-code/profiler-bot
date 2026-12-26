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
async function start(id='member'){
 const store=new Map(), requests=[], dom={},ui={};
 const element=k=>dom[k]??={focus(){},before(){},querySelector:element,style:{setProperty(){}},innerHTML:'',getContext:()=>new Proxy({createLinearGradient:()=>({addColorStop(){}}),measureText:s=>({width:s.length*20})},{get:(o,k)=>o[k]||(()=>{})})};
 const db={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
 const ctx={localStorage:db,addEventListener(){},window:{BILAuth:{init:async()=>({}),workspace:async()=>db,state:{profile:{id}},authHeaders:async()=>({})},scrollTo(){}},location:{protocol:id==='local'?'file:':'https:',search:''},document:{querySelector:element,addEventListener:(k,v)=>ui[k]=v},performance:{now:()=>0},setInterval(){},clearInterval(){},matchMedia:()=>({matches:false}),AbortController,setTimeout,clearTimeout,URLSearchParams,fetch:async(path,o)=>{if(path==="/api/training")return {ok:id!=="demo",status:id==="demo"?403:200,json:async()=>library};requests.push([path,JSON.parse(o.body)]);return {ok:true,json:async()=>({result:'What matters?'})}}};
 await vm.runInNewContext(source,ctx);
 return {store,requests,element,main:element('main'),click:go=>ui.click({target:{closest:()=>({dataset:{go},setAttribute(){}})}})};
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
