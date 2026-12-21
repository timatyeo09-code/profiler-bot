import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPracticeLibrary,openPracticeLibrary,serializeSession} from '../js/practice-library.js';
import {makeReview} from '../js/conversation-core.js';

const KEY='bil-practice-library-v1';
const CREATED='2026-12-21T10:30:00.000Z';
const IMPORTED='2026-12-22T11:00:00.000Z';
const copy=value=>JSON.parse(JSON.stringify(value));
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

function store(){
  const values=new Map();let writes=0,blocked=false;
  return {
    getItem:key=>values.get(key)??null,
    setItem(key,value){if(blocked)throw new Error('Storage quota exceeded');writes++;values.set(key,value);},
    get writes(){return writes;},
    set blocked(value){blocked=value;}
  };
}

function library(storage=store(),options={}){
  let sequence=0;
  return createPracticeLibrary({storage,mode:'guest',now:()=>CREATED,id:()=>uuid(++sequence),...options});
}

function interview(){
  return {version:1,title:'Clarify a conversation',purpose:'Check context',questions:[{
    id:'q-1',prompt:'What context might I be missing?',answer:'A manual note',
    observation:'',alternative:'',nextQuestion:'',start:null,end:null,completed:false
  }],activeIndex:0};
}

function report(){
  const source={mode:'clip',shared:false,duration:18};
  const input={id:'review-one',
    a:{text:'I will finish on Friday.',start:1,end:4,original:{text:'I will finish by Friday.',start:1,end:4,estimated:true}},
    b:{text:'I need to check the figures.',start:11,end:15},
    observation:'The wording changed.',alternative:'The plan may have changed.',question:'What changed?'};
  const result=makeReview(input,source);
  assert.deepEqual(result.errors,[]);
  return {version:1,metadata:{reviewTitle:'Practice review'},source,
    words:[{text:'Hello.',start:1,end:2,estimated:true}],reviews:[result.review],
    exportOptions:{includeCurrentTranscript:false},interview:interview()};
}

function sessionFile(overrides={}){
  return {schema:'bil-practice-session',version:1,title:'Imported practice',createdAt:CREATED,report:report(),...overrides};
}

test('libraries write only when asked and return detached snapshots',()=>{
  const storage=store(),lib=library(storage,{mode:'account'}),input=report();
  assert.equal(lib.mode,'account');
  assert.deepEqual(lib.list(),[]);
  assert.equal(lib.get(uuid(1)),null);
  assert.equal(storage.writes,0);
  const saved=lib.save(input);
  assert.equal(saved.id,uuid(1));
  assert.equal(saved.createdAt,CREATED);
  assert.equal(saved.title,'Practice review');
  assert.equal(storage.writes,1);
  input.reviews[0].a.text='Changed input';
  saved.report.interview.questions[0].answer='Changed result';
  const first=lib.list();
  first[0].report.reviews[0].a.text='Changed list';
  const found=lib.get(saved.id);
  found.title='Changed get';
  assert.equal(lib.get(saved.id).title,'Practice review');
  assert.equal(lib.get(saved.id).report.reviews[0].a.text,'I will finish on Friday.');
  assert.equal(lib.get(saved.id).report.interview.questions[0].answer,'A manual note');
  assert.equal(library(storage).list()[0].id,saved.id);
  assert.deepEqual(library(store()).list(),[]);
});

test('only selected excerpts and explicit transcript consent survive a save',()=>{
  const lib=library(),input=report();
  input.hasUnsavedDraft=true;
  input.draft={text:'Do not retain this editor draft'};
  input.media='data:video/private';
  input.metadata.name='Do not retain this unrelated field';
  input.interview.riskScore=99;
  input.interview.questions[0].inference='Do not retain this unrelated field';
  const saved=lib.save(input);
  assert.deepEqual(Object.keys(saved.report).sort(),['exportOptions','interview','metadata','reviews','source','version','words'].sort());
  assert.deepEqual(saved.report.words,[]);
  assert.deepEqual(saved.report.metadata,{reviewTitle:'Practice review'});
  assert.equal(saved.report.interview.riskScore,undefined);
  assert.equal(saved.report.interview.questions[0].inference,undefined);
  assert.equal(saved.report.reviews[0].a.corrected,true);
  assert.equal(saved.report.reviews[0].a.original.text,'I will finish by Friday.');
  assert.equal(saved.report.reviews[0].a.original.estimated,true);
  const exported=serializeSession(saved);
  assert.doesNotMatch(exported,/hasUnsavedDraft|Do not retain|data:video/);
  input.exportOptions.includeCurrentTranscript=true;
  input.words[0].unknown='drop this';
  assert.deepEqual(lib.save(input).report.words,[{text:'Hello.',start:1,end:2,estimated:true}]);
});

test('manual question planning works without media and cannot imply media timing',()=>{
  const lib=library();
  const input={version:1,source:{mode:'',duration:0},interview:interview()};
  const saved=lib.save(input);
  assert.equal(saved.title,'Clarify a conversation');
  assert.deepEqual(saved.report.source,{mode:'',duration:0,shared:false});
  assert.deepEqual(saved.report.reviews,[]);
  assert.deepEqual(saved.report.words,[]);
  input.interview.questions[0].start=0;
  assert.throws(()=>lib.save(input),/question window/);
  input.interview.questions[0].start=null;
  input.source.duration=3;
  assert.throws(()=>lib.save(input),/source duration/);
  assert.equal(lib.list().length,1);
});

test('round-trip files retain originals but imports create a fresh saved session',()=>{
  const source=library(),original=source.save(report()),payload=serializeSession(original);
  const json=JSON.parse(payload);
  assert.deepEqual(Object.keys(json),['schema','version','title','createdAt','report']);
  assert.equal(json.schema,'bil-practice-session');
  assert.equal(json.report.reviews[0].a.original.text,'I will finish by Friday.');
  const destination=library(store(),{id:()=>uuid(20),now:()=>IMPORTED});
  json.title='<img src=x onerror=alert(1)> practice';
  const imported=destination.importSession(JSON.stringify(json));
  assert.equal(imported.id,uuid(20));
  assert.notEqual(imported.id,original.id);
  assert.equal(imported.createdAt,IMPORTED);
  assert.equal(imported.title,json.title);
  assert.equal(imported.trashed,false);
  assert.deepEqual(imported.report,original.report);
});

test('older session backups remain readable and optional question labels persist',()=>{
  const lib=library(),legacy=sessionFile();
  delete legacy.report.interview.questions[0].label;
  const old=lib.importSession(JSON.stringify(legacy));
  assert.equal(old.report.interview.questions[0].label,'');
  const current=report();current.interview.questions[0].label='Opening context';
  const saved=lib.save(current);
  const imported=lib.importSession(serializeSession(saved));
  assert.equal(imported.report.interview.questions[0].label,'Opening context');
  assert.equal(imported.report.interview.questions[0].answer,'A manual note');
});

test('import rejects malformed wrappers and preserves the prior library',()=>{
  const storage=store(),lib=library(storage);
  lib.save(report());
  const before=storage.getItem(KEY),writes=storage.writes;
  const invalid=[
    '{',JSON.stringify(null),JSON.stringify([]),
    JSON.stringify(sessionFile({schema:'another-product'})),
    JSON.stringify(sessionFile({version:2})),
    JSON.stringify(sessionFile({title:3})),
    JSON.stringify(sessionFile({title:' '})),
    JSON.stringify(sessionFile({title:'x'.repeat(121)})),
    JSON.stringify(sessionFile({createdAt:'yesterday'})),
    JSON.stringify(sessionFile({createdAt:'2026-12-21'})),
    ' '.repeat(500001),
    '漢'.repeat(180000)
  ];
  for(const text of invalid)assert.throws(()=>lib.importSession(text));
  assert.throws(()=>lib.importSession({}));
  assert.equal(storage.getItem(KEY),before);
  assert.equal(storage.writes,writes);
});

test('strict report validation rejects invalid values rather than truncating',()=>{
  const storage=store(),lib=library(storage);
  lib.save(report());
  const before=storage.getItem(KEY);
  const changes=[
    item=>{item.version=2;},
    item=>{item.source.mode='unknown';},
    item=>{item.source.duration='18';},
    item=>{item.source.duration=181;},
    item=>{item.source.shared=true;},
    item=>{item.metadata.reviewTitle='x'.repeat(121);},
    item=>{item.exportOptions.includeCurrentTranscript='true';},
    item=>{item.words[0].start='1';},
    item=>{item.words[0].end=19;},
    item=>{item.words[0].text='x'.repeat(121);},
    item=>{item.words=Array.from({length:1001},()=>item.words[0]);},
    item=>{item.reviews={};},
    item=>{item.reviews[0].id='invalid id';},
    item=>{item.reviews.push(copy(item.reviews[0]));},
    item=>{item.reviews[0].a=null;},
    item=>{item.reviews[0].a.start='1';},
    item=>{item.reviews[0].a.end=19;},
    item=>{item.reviews[0].a.original.end=19;},
    item=>{item.reviews[0].a.original.estimated='true';},
    item=>{item.reviews[0].a.text='x'.repeat(601);},
    item=>{item.reviews[0].observation=123;},
    item=>{item.reviews[0].question='x'.repeat(1201);},
    item=>{item.reviews[0].source.mode='camera';},
    item=>{item.reviews=Array.from({length:33},(_,i)=>({...copy(item.reviews[0]),id:'review-'+i}));},
    item=>{item.interview.version=2;},
    item=>{item.interview.questions[0].completed='true';},
    item=>{item.interview.questions[0].start=19;},
    item=>{item.interview.questions[0].end=3;},
    item=>{item.interview.activeIndex=2;}
  ];
  for(const change of changes){
    const item=copy(report());change(item);
    assert.throws(()=>lib.importSession(JSON.stringify(sessionFile({report:item}))));
    assert.equal(storage.getItem(KEY),before);
  }
});

test('corrupt or incompatible storage fails closed without replacing its contents',()=>{
  const valid=library().save(report());
  const corruptedEntry=copy(valid);corruptedEntry.report.reviews[0].a.start=-1;
  const invalid=[
    '{broken',JSON.stringify({schema:'wrong',version:1,entries:[]}),
    JSON.stringify({schema:'bil-practice-library',version:2,entries:[]}),
    JSON.stringify({schema:'bil-practice-library',version:1,entries:[corruptedEntry]}),
    JSON.stringify({schema:'bil-practice-library',version:1,entries:[valid,valid]}),
    JSON.stringify({schema:'bil-practice-library',version:1,entries:Array(41).fill(valid)}),
    ' '.repeat(2*1024*1024+1)
  ];
  for(const text of invalid){
    const storage=store();storage.setItem(KEY,text);
    const lib=library(storage);
    assert.throws(()=>lib.list(),/could not be read/);
    assert.throws(()=>lib.save(report()),/could not be read/);
    assert.throws(()=>lib.importSession(JSON.stringify(sessionFile())),/could not be read/);
    assert.throws(()=>lib.setTrashed(valid.id,true),/could not be read/);
    assert.equal(storage.getItem(KEY),text);
    assert.equal(storage.writes,1);
  }
});

test('storage failures preserve existing data and do not alter the working report',()=>{
  const storage=store(),lib=library(storage),input=report();
  const saved=lib.save(input),before=storage.getItem(KEY),original=copy(input);
  storage.blocked=true;
  assert.throws(()=>lib.save(input),/quota/);
  assert.throws(()=>lib.setTrashed(saved.id,true),/quota/);
  assert.throws(()=>lib.importSession(JSON.stringify(sessionFile())),/quota/);
  assert.equal(storage.getItem(KEY),before);
  assert.deepEqual(input,original);
  const inaccessible=library({getItem(){throw new Error('Session changed');},setItem(){assert.fail('Must not write');}});
  assert.throws(()=>inaccessible.list(),/Session changed/);
  assert.throws(()=>inaccessible.save(input),/Session changed/);
});

test('Trash is reversible, includes entries in capacity and never deletes them',()=>{
  const lib=library(),saved=lib.save(report());
  const trashed=lib.setTrashed(saved.id,true);
  assert.equal(trashed.trashed,true);
  assert.deepEqual(lib.list(),[]);
  assert.equal(lib.list({trash:true})[0].id,saved.id);
  assert.equal(lib.get(saved.id).trashed,true);
  lib.setTrashed(saved.id,false);
  assert.equal(lib.list()[0].trashed,false);
  assert.deepEqual(lib.list({trash:true}),[]);
  assert.throws(()=>lib.list({trash:'true'}));
  assert.throws(()=>lib.setTrashed(saved.id,'true'));
  assert.throws(()=>lib.setTrashed(uuid(999),true),/could not be found/);
  assert.equal(lib.delete,undefined);
  assert.equal(lib.remove,undefined);
  for(let i=1;i<40;i++)lib.save(report());
  lib.setTrashed(saved.id,true);
  assert.equal(lib.list().length,39);
  assert.equal(lib.list({trash:true}).length,1);
  assert.throws(()=>lib.save(report()),/40 sessions, including Trash/);
  lib.setTrashed(saved.id,false);
  assert.equal(lib.list().length,40);
});

test('UTF-8 file and whole-library limits preserve the last successful state',()=>{
  const storage=store(),lib=library(storage),large=report();
  large.exportOptions.includeCurrentTranscript=true;
  large.words=Array.from({length:1000},()=>({text:'漢'.repeat(110),start:1,end:2,estimated:true}));
  const saved=lib.save(large);
  assert.ok(new TextEncoder().encode(serializeSession(saved)).length<500000);
  let count=1;
  for(;count<40;count++){
    const before=storage.getItem(KEY);
    try{lib.save(large);}catch(error){
      assert.match(error.message,/library has reached its size limit/);
      assert.equal(storage.getItem(KEY),before);
      break;
    }
  }
  assert.ok(count>1&&count<40);
  const oversized=report();
  oversized.exportOptions.includeCurrentTranscript=true;
  oversized.words=Array.from({length:1000},()=>({text:'漢'.repeat(120),start:1,end:2,estimated:true}));
  oversized.reviews=Array.from({length:32},(_,index)=>{
    const review=copy(oversized.reviews[0]);review.id='review-'+index;
    review.observation='漢'.repeat(1200);review.alternative='漢'.repeat(1200);review.question='漢'.repeat(1200);
    return review;
  });
  const independent=library();
  assert.throws(()=>independent.save(oversized),/too large to download/);
  assert.deepEqual(independent.list(),[]);
});

test('entry identifiers must be fresh UUIDs and input adapters are validated',()=>{
  const storage=store(),lib=library(storage,{id:()=>uuid(1)});
  lib.save(report());
  const before=storage.getItem(KEY);
  assert.throws(()=>lib.save(report()),/identifier could not be created/);
  assert.equal(storage.getItem(KEY),before);
  assert.throws(()=>library(store(),{id:()=>'<bad>'}).save(report()),/identifier is invalid/);
  assert.throws(()=>library(store(),{now:()=>new Date()}).save(report()),/date is invalid/);
  assert.throws(()=>createPracticeLibrary({mode:'guest'}),/storage is unavailable/);
  assert.throws(()=>createPracticeLibrary({storage,mode:'shared'}),/mode is invalid/);
});

test('opening awaits the existing workspace and verifies account state without a shared fallback',async()=>{
  const oldWindow=globalThis.window;
  const oldStorage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){assert.fail('Shared localStorage must not be touched');}});
  try{
    const storage=store();let resolved=false;
    const state={profile:null,session:null};
    globalThis.window={BILAuth:{state,workspace:async()=>{
      await Promise.resolve();resolved=true;
      state.profile={id:'member-a'};state.session={user:{id:'member-a'}};
      return storage;
    }}};
    const account=await openPracticeLibrary();
    assert.equal(resolved,true);
    assert.equal(account.mode,'account');
    account.save(report());
    assert.equal(storage.writes,1);
    globalThis.window.BILAuth={state:{profile:null,session:null},workspace:async()=>store()};
    assert.equal((await openPracticeLibrary()).mode,'guest');
    globalThis.window.BILAuth={state:{profile:null,session:{user:{id:'unverified'}}},workspace:async()=>store()};
    assert.equal((await openPracticeLibrary()).mode,'guest');
    globalThis.window.BILAuth={state:{closed:true},workspace:async()=>store()};
    await assert.rejects(openPracticeLibrary(),/account changed/);
    globalThis.window.BILAuth={state:{profile:{id:'a'},session:{user:{id:'b'}}},workspace:async()=>store()};
    await assert.rejects(openPracticeLibrary(),/could not be verified/);
    globalThis.window.BILAuth={state:{},workspace:async()=>{throw new Error('Workspace unavailable');}};
    await assert.rejects(openPracticeLibrary(),/Workspace unavailable/);
  }finally{
    if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
    if(oldStorage)Object.defineProperty(globalThis,'localStorage',oldStorage);else delete globalThis.localStorage;
  }
});
