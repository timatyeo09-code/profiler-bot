import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyCard, exampleCard, normaliseCard, completion,
  exportCardText, exportCardHtml, serializeCard, parseCardFile,
  createCardLibrary
} from '../js/next-session-core.js';

const CREATED='2026-12-21T15:00:00.000Z';
const UPDATED='2026-12-22T15:00:00.000Z';
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const clone=value=>JSON.parse(JSON.stringify(value));

function store(){
  const values=new Map();let writes=0,blocked=false;
  return {
    values,
    getItem:key=>values.get(key)??null,
    setItem(key,value){if(blocked)throw new Error('Storage quota exceeded');values.set(key,value);writes++;},
    removeItem:key=>values.delete(key),
    get writes(){return writes;},
    set blocked(value){blocked=value;}
  };
}
function library(storage=store(),options={}){
  let serial=0;
  return createCardLibrary({storage,mode:'guest',now:()=>CREATED,id:()=>uuid(++serial),...options});
}
function completeCard(){
  return {
    ...emptyCard(),title:'Next coaching session',facts:'The client said they would send a proposal on Tuesday. It was not sent.',
    assumption:'I assumed they were avoiding the task.',
    alternatives:'The task may be unclear; another priority may have arisen.',
    questions:['What happened between deciding and Tuesday?','What, if anything, got in the way?','What would you like to do next?'],
    nextStep:'Ask which next step the client wants to agree.',outcome:''
  };
}

test('blank and worked-example cards are separate, editable values',()=>{
  const first=emptyCard(),second=emptyCard();
  first.questions[0]='Changed';
  assert.equal(second.questions[0],'');
  assert.equal(first.version,1);
  assert.equal(first.source,'blank');
  assert.equal(first.questions.length,3);
  const sample=exampleCard();
  assert.equal(sample.source,'sam');
  assert.ok(sample.facts.trim());
  const progress=completion(sample);
  assert.equal(progress.done,progress.total);
  assert.deepEqual(progress.missing,[]);
  sample.questions[0]='Edited';
  assert.notEqual(exampleCard().questions[0],'Edited');
  assert.ok(completion(emptyCard()).done<completion(emptyCard()).total);
});

test('normalisation keeps only card fields and returns detached questions',()=>{
  const input=completeCard();input.title='  Next coaching session  ';
  input.accountId='not retained';input.media='private recording';input.score=99;
  const card=normaliseCard(input);
  assert.equal(card.title,'Next coaching session');
  assert.equal(card.accountId,undefined);assert.equal(card.media,undefined);assert.equal(card.score,undefined);
  input.questions[0]='Changed input';
  assert.notEqual(card.questions[0],'Changed input');
  assert.deepEqual(Object.keys(card).sort(),['version','title','source','facts','assumption','alternatives','questions','nextStep','outcome'].sort());
});

test('malformed types, unsupported versions and oversized text are rejected',()=>{
  for(const change of [
    c=>{c.version=2;},c=>{c.source='diagnosis';},c=>{c.title=7;},
    c=>{c.title='x'.repeat(121);},c=>{c.facts='x'.repeat(2001);},
    c=>{c.assumption=false;},c=>{c.alternatives={text:'other'};},
    c=>{c.questions=['Only one'];},c=>{c.questions=['One','Two',null];},
    c=>{c.questions[0]='x'.repeat(601);},c=>{c.nextStep='x'.repeat(2001);},
    c=>{c.outcome='x'.repeat(2001);}
  ]){
    const card=completeCard();change(card);
    assert.throws(()=>normaliseCard(card));
  }
  for(const input of [null,[],false,'text'])assert.throws(()=>normaliseCard(input));
  const boundary=completeCard();boundary.title='x'.repeat(120);boundary.facts='x'.repeat(2000);boundary.questions[0]='x'.repeat(600);
  assert.equal(normaliseCard(boundary).facts.length,2000);
});

test('completion requires preparation fields but a later outcome is optional',()=>{
  const card=completeCard(),ready=completion(card);
  assert.equal(ready.done,ready.total);assert.deepEqual(ready.missing,[]);
  assert.doesNotThrow(()=>normaliseCard(card,{complete:true}));
  card.questions[1]='  ';
  const incomplete=completion(card);
  assert.ok(incomplete.done<incomplete.total);assert.ok(incomplete.missing.length);
  assert.throws(()=>normaliseCard(card,{complete:true}));
});

test('portable JSON round trips without silently retaining unrelated data',()=>{
  const card=completeCard();card.facts+=' Résumé — café 📝';
  const text=serializeCard(card),payload=JSON.parse(text);
  assert.equal(payload.schema,'bil-next-session-card');assert.equal(payload.version,1);
  assert.deepEqual(parseCardFile(text),normaliseCard(card));
  for(const value of [null,[],{...payload,schema:'another-app'},{...payload,version:2}]){
    assert.throws(()=>parseCardFile(JSON.stringify(value)));
  }
  assert.throws(()=>parseCardFile('{bad json'));
  assert.throws(()=>parseCardFile('x'.repeat(2*1024*1024)));
  assert.throws(()=>parseCardFile({}));
});

test('HTML exports display hostile-looking input as text and contain all questions',()=>{
  const card=completeCard();
  card.title='<img src=x onerror=alert(1)>';
  card.facts='<script>alert("private")</script> & an observation';
  card.questions[0]='Is <this> what you meant?';
  const html=exportCardHtml(card),text=exportCardText(card);
  assert.doesNotMatch(html,/<script\b/i);assert.doesNotMatch(html,/<img\b/i);
  assert.match(html,/&lt;script&gt;/);assert.match(html,/&amp;/);
  assert.match(html,/Is &lt;this&gt; what you meant\?/);
  for(const q of card.questions)assert.ok(text.includes(q));
  assert.ok(text.includes(card.facts));
  assert.ok(html.includes('Next Session Card'));
});

test('libraries write only on explicit save and return detached snapshots',()=>{
  const storage=store(),lib=library(storage,{mode:'account'}),card=completeCard();
  assert.equal(lib.mode,'account');assert.deepEqual(lib.list(),[]);assert.equal(storage.writes,0);
  const saved=lib.save(card);
  assert.equal(saved.id,uuid(1));assert.equal(saved.createdAt,CREATED);assert.equal(storage.writes,1);
  card.facts='Changed input';saved.card.questions[0]='Changed result';
  const rows=lib.list();rows[0].card.title='Changed list';
  const reopened=lib.get(saved.id);reopened.card.facts='Changed get';
  const fresh=lib.get(saved.id);
  assert.equal(fresh.card.title,'Next coaching session');
  assert.notEqual(fresh.card.questions[0],'Changed result');assert.notEqual(fresh.card.facts,'Changed get');
  assert.equal(library(storage).list().length,1);
  assert.equal(lib.get(uuid(90)),null);
});

test('explicit incomplete saves require a title and some preparation content',()=>{
  const storage=store(),lib=library(storage),card=emptyCard();
  assert.throws(()=>lib.save(card));
  card.title='A draft';assert.throws(()=>lib.save(card));
  card.facts='An exact phrase to review.';
  const saved=lib.save(card);assert.equal(saved.card.facts,card.facts);
  assert.ok(completion(saved.card).done<completion(saved.card).total);
  assert.equal(storage.writes,1);
});

test('updating a reopened card changes only that entry and preserves creation time',()=>{
  const storage=store();let time=CREATED;
  const lib=library(storage,{now:()=>time});
  const first=lib.save(completeCard()),second=lib.save({...completeCard(),title:'Second case'});
  time=UPDATED;
  const changed=clone(first.card);changed.outcome='The client clarified a different priority.';
  const saved=lib.save(changed,first.id);
  assert.equal(saved.id,first.id);assert.equal(saved.createdAt,CREATED);
  assert.equal(saved.updatedAt,UPDATED);assert.equal(lib.list().length,2);
  assert.equal(lib.get(second.id).card.title,'Second case');
  assert.equal(lib.get(second.id).card.outcome,'');
  assert.throws(()=>lib.save(changed,uuid(99)));
  assert.equal(lib.list().length,2);
});

test('deleting one entry leaves other saved cards unchanged',()=>{
  const lib=library(),first=lib.save(completeCard()),second=lib.save({...completeCard(),title:'Keep me'});
  lib.remove(first.id);
  assert.equal(lib.get(first.id),null);assert.equal(lib.get(second.id).card.title,'Keep me');
  assert.equal(lib.list().length,1);
});

test('separate account stores do not see each other and revoked access fails closed',()=>{
  const storageA=store(),storageB=store(),a=library(storageA,{mode:'account'}),b=library(storageB,{mode:'account'});
  const saved=a.save({...completeCard(),title:'Account A private card'});
  assert.equal(b.get(saved.id),null);assert.deepEqual(b.list(),[]);
  let active=true;
  const guarded={
    getItem(key){if(!active)throw new Error('Session changed');return storageA.getItem(key);},
    setItem(key,value){if(!active)throw new Error('Session changed');storageA.setItem(key,value);}
  };
  const bound=library(guarded,{mode:'account'});assert.equal(bound.list().length,1);
  active=false;
  assert.throws(()=>bound.list());assert.throws(()=>bound.save(completeCard()));
  assert.equal(a.get(saved.id).card.title,'Account A private card');assert.equal(storageB.writes,0);
});

test('corrupt saved data and quota failures leave prior bytes unchanged',()=>{
  const storage=store(),lib=library(storage);lib.save(completeCard());
  const key=[...storage.values.keys()][0],before=storage.values.get(key),writes=storage.writes;
  storage.blocked=true;
  assert.throws(()=>lib.save({...completeCard(),title:'Cannot fit'}));
  assert.equal(storage.values.get(key),before);assert.equal(storage.writes,writes);
  storage.blocked=false;storage.values.set(key,'{broken data');
  assert.throws(()=>lib.list());assert.throws(()=>lib.save(completeCard()));
  assert.equal(storage.values.get(key),'{broken data');
});

test('duplicate identifiers and a full library cannot overwrite existing cards',()=>{
  const storage=store(),duplicate=library(storage,{id:()=>uuid(1)});
  duplicate.save(completeCard());assert.throws(()=>duplicate.save(completeCard()));
  assert.equal(duplicate.list().length,1);
  const full=library();
  for(let i=0;i<40;i++)full.save({...completeCard(),title:'Case '+i});
  assert.throws(()=>full.save(completeCard()));assert.equal(full.list().length,40);
  const existing=full.list()[0];full.save({...existing.card,outcome:'Reviewed'},existing.id);
  assert.equal(full.list().length,40);assert.equal(full.get(existing.id).card.outcome,'Reviewed');
});
