import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import M from '../js/bil-marac.js';
import A from '../js/bil-marac-assurance.js';
import {requireEngineAccess} from '../api/_auth.js';

test('source corrections append a linked record and preserve the original',()=>{
  const original=M.demo(),snapshot=JSON.stringify(original.evidence);
  const updated=M.addEvidence(original,{agency:'Synthetic agency',author:'QA role',date:'2026-11-05',kind:'Documented record',account:'Corrected time',corrects:'EXAMPLE-E1',limits:'Time only'});
  assert.equal(updated.evidence.length,3);
  assert.equal(JSON.stringify(original.evidence),snapshot);
  assert.deepEqual(updated.evidence[0],original.evidence[0]);
  assert.equal(updated.evidence[2].corrects,'EXAMPLE-E1');
  assert.ok(updated.evidence[2].recordedAt);
  assert.throws(()=>M.addEvidence(original,{agency:'X',author:'Y',date:'2026-02-30',kind:'Documented record',account:'X'}),/valid/);
  assert.throws(()=>M.addEvidence(original,{agency:'X',author:'Y',date:'2026-13-30',kind:'Documented record',account:'X'}),/valid/);
});
test('conflicts require different real sources and an interim safety response',()=>{
  const m=M.demo(),item={left:'EXAMPLE-E1',right:'EXAMPLE-E2',question:'Difference',owner:'QA reviewer',due:'2026-11-06',interim:'Check safe arrangements'};
  assert.throws(()=>M.addConflict(m,{...item,right:'EXAMPLE-E1'}),/different/);
  assert.throws(()=>M.addConflict(m,{...item,right:'unknown'}),/different/);
  assert.throws(()=>M.addConflict(m,{...item,interim:''}),/interim/);
  const next=M.addConflict(m,item);assert.equal(next.conflicts.length,2);assert.equal(m.conflicts.length,1);
});
test('reviewing a disagreement does not select a winner or overwrite evidence',()=>{
  const m=M.demo();
  assert.throws(()=>M.resolveConflict(m,'EXAMPLE-CF1',{resolvedBy:'QA',resolution:''}),/rationale/);
  const next=M.resolveConflict(m,'EXAMPLE-CF1',{resolvedBy:'QA reviewer',resolution:'Both accounts retained; distinction concerns recording and reporting. Further review needed.'});
  assert.deepEqual(next.evidence,m.evidence);
  assert.equal(next.conflicts[0].status,'Reviewed');assert.equal(m.conflicts[0].status,'Open');
  assert.ok(next.conflicts[0].resolvedAt);
  assert.throws(()=>M.resolveConflict(next,'EXAMPLE-CF1',{resolvedBy:'QA',resolution:'Rewrite'}),/not open/);
});
test('actions need an owner and evidence before completion',()=>{
  const m=M.demo(),item={person:'Child B',concern:'Own view missing',action:'Seek view safely',agency:'QA service',owner:'QA practitioner',due:'2026-11-06'};
  assert.throws(()=>M.addAction(m,{...item,owner:''}),/accountable/);
  assert.throws(()=>M.completeAction(m,'EXAMPLE-A1',{completion:'',completedBy:'QA'}),/evidence/);
  const next=M.completeAction(m,'EXAMPLE-A1',{completion:'QA test record ABC; outcome recorded',completedBy:'QA practitioner'});
  assert.equal(next.actions[0].status,'Completed');assert.equal(m.actions[0].status,'Open');
});
test('reports retain separate child views, unresolved accounts, wishes and actions',()=>{
  const report=M.report(M.demo());
  for(const text of ['Child A','Child B','Own account not yet obtained','EXAMPLE-E1','EXAMPLE-E2','Status: Open','Safe contact','Completion evidence','Professional interpretation','Next review'])assert.ok(report.includes(text),text);
  assert.doesNotMatch(report,/Computed risk band|Evidence confidence: \d+%/);
  assert.ok(M.gaps(M.empty()).length>=3);
  const saved=JSON.parse(JSON.stringify(M.demo()));assert.equal(M.report(saved),M.report(M.demo()));
});
test('rendered user content is escaped; legacy cases receive empty fields safely',()=>{
  const m=M.demo();m.survivor.voice='<img src=x onerror=alert(1)>';
  m.evidence[0].agency='<script>alert(1)</script>';
  const html=M.render({id:'case',marac:m});
  assert.ok(html.includes('&lt;img'));assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('<img src=x'));assert.ok(!html.includes('<script>alert(1)'));
  assert.equal(M.normalise(undefined).children.length,0);
  const a=M.empty(),b=M.empty();a.children.push({id:'a'});assert.equal(b.children.length,0);
});
test('capacity, assurance and test results cannot claim completion without evidence',()=>{
  const p=A.empty();assert.deepEqual(A.validate(p),[]);
  assert.ok(p.roles.every(r=>r.status==='Unconfirmed'));assert.ok(p.tests.every(t=>t.result==='Not run'));
  p.roles[0].status='Confirmed';p.controls[0].status='Organisation approved';p.tests[0].result='Pass';
  assert.equal(A.validate(p).length,3);
  Object.assign(p.roles[0],{days:'3',period:'November 2026',evidence:'Synthetic commitment reference'});
  Object.assign(p.controls[0],{owner:'QA',evidence:'Synthetic test reference',reviewer:'QA',date:'2026-11-05'});
  Object.assign(p.tests[0],{tester:'QA',date:'2026-11-05',evidence:'Synthetic result'});
  assert.deepEqual(A.validate(p),[]);
});
test('case workspace preserves MARAC content in reports and removes computed certainty',()=>{
  const html=fs.readFileSync(new URL('../cases.html',import.meta.url),'utf8');
  const inline=[...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map(m=>m[1]).find(s=>s.includes("const KEY='bil-cases-v2'"));
  assert.ok(inline);new vm.Script(inline);
  const els=new Map();const el=id=>{if(!els.has(id))els.set(id,{value:'',innerHTML:'',style:{}});return els.get(id);};
  const context=vm.createContext({BILMarac:M,localStorage:{getItem:()=>null},document:{getElementById:el,querySelectorAll:()=>[]},window:{},location:{hash:'',search:''},URLSearchParams,console});
  vm.runInContext(inline,context);
  context.caseFixture={id:'QA',ref:'QA',type:'Domestic Abuse',status:'Open',risk:'Not assessed',events:[],behaviours:[],documents:[],marac:M.demo()};
  const report=vm.runInContext("reportText(caseFixture,'Domestic Abuse / MARAC Summary')",context);
  assert.ok(report.includes('EXAMPLE-E2'));assert.ok(report.includes('Child B'));
  assert.doesNotMatch(report,/Computed risk band|Evidence confidence: \d+%/);
  const risk=vm.runInContext('riskPane(caseFixture)',context);
  assert.ok(risk.includes('Practitioner-led assessment'));
  assert.ok(risk.includes('<option selected>Not assessed</option>'));
  assert.ok(!risk.includes('<option selected>Low</option>'));
});
test('each child can be updated while previous accounts and sibling records are retained',()=>{
  const m=M.demo();
  const changed=M.updateChild(m,'EXAMPLE-C2',{age:'4',voice:'New fictional play-based account',needs:'Communication support',impact:'Recorded separately',support:'QA adult',response:'Review with specialist',updatedBy:'QA practitioner'});
  assert.deepEqual(changed.children[0],m.children[0]);
  assert.equal(changed.children[1].history[0].voice,m.children[1].voice);
  assert.equal(changed.children[1].voice,'New fictional play-based account');
  assert.throws(()=>M.updateChild(m,'EXAMPLE-C2',{voice:'',needs:'',updatedBy:''}),/professional/);
});
test('unconfigured legacy AI access fails closed and configured code remains required',async()=>{
  const old={...process.env};delete process.env.SUPABASE_URL;delete process.env.SUPABASE_ANON_KEY;delete process.env.BIL_DEMO_CODE;
  const response=()=>({code:200,setHeader(){},status(n){this.code=n;return this;},json(x){this.body=x;return this;}});
  try{
    let res=response();assert.equal(await requireEngineAccess({body:{},headers:{}},res),null);assert.equal(res.code,503);
    process.env.BIL_DEMO_CODE='synthetic-test-code';res=response();assert.equal(await requireEngineAccess({body:{accessCode:'wrong'},headers:{}},res),null);assert.equal(res.code,401);
    res=response();assert.ok(await requireEngineAccess({body:{accessCode:'synthetic-test-code'},headers:{}},res));
  }finally{for(const k of ['SUPABASE_URL','SUPABASE_ANON_KEY','BIL_DEMO_CODE']){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});
