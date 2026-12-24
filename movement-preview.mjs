import http from 'node:http';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
const require=createRequire('/tmp/lab/package.json');
const pw=require('playwright-core'),chrome=require('@sparticuz/chromium');
const server=http.createServer((req,res)=>{
 const path=req.url.split('?')[0];
 if(path.includes('..')||!/^\/(js\/|mr-assets\/|movement-lab.html|observation.html|profiler.html)/.test(path)){res.writeHead(404);res.end();return}
 if(path==='/movement-lab.html')for(const group of JSON.parse(readFileSync('vercel.json')).headers){
  if(group.source.startsWith('/((?!js')||group.source===path)for(const {key,value} of group.headers)res.setHeader(key,value)
 }
 res.setHeader('Content-Type',path.endsWith('html')?'text/html':path.endsWith('js')?'text/javascript':path.endsWith('wasm')?'application/wasm':'application/octet-stream');
 try{res.end(readFileSync('.'+path))}catch{res.writeHead(404);res.end()}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const url='http://127.0.0.1:'+server.address().port+'/movement-lab.html?speed=25';
let b;
try{
 b=await pw.chromium.launch({executablePath:await chrome.executablePath(),args:[...chrome.args,'--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const c=await b.newContext();
 let tier='demo';
 await c.route('**/api/auth-config',r=>r.fulfill({json:{enabled:true}}));
 await c.route('**/api/me',r=>r.fulfill({json:{mode:'authenticated',profile:{id:'test'},user:{id:'test'},tier}}));
 await c.addInitScript(()=>{window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user:{id:'test'}}}}),onAuthStateChange:()=>{}}})}});
 const a=await c.newPage();
 a.on('pageerror',e=>console.error('PAGE',e.message));
 a.setDefaultTimeout(12000);
 await a.goto(url);await a.waitForSelector('text=Movement Intelligence Lab requires');
 tier='professional';
 for(const width of [390,1350]){
  await a.setViewportSize({width,height:850});await a.goto(url);
  await a.waitForSelector('main:not([inert])');
  console.log('layout',width,await a.evaluate(()=>document.body.scrollWidth));
  await a.check('#sConsent');await a.click('#startBtn');
  await a.waitForSelector('#log >> text=Red');
  await a.click('[data-m="Question asked"]');await a.click('#stopBtn');
  await a.fill('#observed','Head moved');await a.selectOption('#tag',{index:2});
  await a.locator('#review textarea').nth(1).fill('Camera moved');await a.click('text=Confirm observation');
  assert((await a.locator('#review pre').textContent()).includes('Ht · Head tilt'));
  await a.check('#review input');
  for(const label of ['Behaviour Engine','Conversation Review']){
    const [tab]=await Promise.all([c.waitForEvent('page',{timeout:10000}),a.click('text=Open in '+label)]);
    tab.setDefaultTimeout(10000);
    if(label==='Behaviour Engine'){
     await tab.waitForFunction(()=>document.querySelector('#content')?.value.includes('Head moved'));
     assert(!await tab.isChecked('#dataConfirm'));
    }else await tab.waitForSelector('text=Confirmed movement notes');
    await tab.close();
  }
  if(width===1350){
   await a.click('#encBtn');
   await a.fill('#passIn','synthetic-test-123');
   const [download]=await Promise.all([a.waitForEvent('download'),a.click('#passOk')]);
   await a.locator('#review input[type=file]').setInputFiles(await download.path());
   await a.fill('#passIn','synthetic-test-123');await a.click('#passOk');
   await a.waitForSelector('text=Saved exercise ·');
   console.log('Encrypted comparison passed');
  }
  await a.click('#sumClose');console.log('Passed practice and both transfers',width);
 }
 await a.selectOption('#mode','live');await a.check('#sConsent');await a.click('#startBtn');
 await a.waitForTimeout(3000);console.log('Camera start',await a.textContent('#gateErr'));
 await a.waitForSelector('#stopBtn:enabled');
 await a.waitForFunction(()=>document.querySelector('video').currentTime>1);
 await a.evaluate(async()=>{
    const stream=document.querySelector('video').srcObject;
    window.track=stream.getVideoTracks()[0];
    const recorder=new MediaRecorder(stream);
    const ready=new Promise(resolve=>recorder.ondataavailable=e=>{window.blob=e.data;resolve()});
    recorder.start(); await new Promise(resolve=>setTimeout(resolve,3500));recorder.stop();await ready;
 });
 await a.click('#stopBtn');await a.click('#sumClose');
 assert(await a.evaluate(()=>window.track.readyState==='ended'));
 console.log('Camera stopped');
 await a.selectOption('#mode','clip');
 await a.evaluate(()=>{
    const d=new DataTransfer();d.items.add(new File([window.blob],'practice.webm',{type:'video/webm'}));
    document.querySelector('#clip').files=d.files;
 });
 await a.check('#sConsent');await a.click('#startBtn');
 await a.waitForSelector('#stopBtn:enabled');await a.click('#pause');await a.click('#pause');
 await a.waitForSelector('#sumDlg[open]');
 assert(!/interrupted/i.test(await a.locator('#review pre').textContent()));
 console.log('Passed video review');
}finally{await b?.close();server.close()}
