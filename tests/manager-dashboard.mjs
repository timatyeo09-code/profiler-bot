import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {summarise,compareRows} from '../js/manager-dashboard.js';
const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
test('Review queue distinguishes overdue, upcoming and immediate priority across the UK spring clock change',()=>{
  const now=Date.parse('2027-03-27T23:30:00Z');
  const rows=['2027-03-27T23:00:00Z','2027-03-27T23:30:00Z','2027-03-28T01:20:00Z','2027-03-28T23:30:00Z','2027-03-29T01:10:00Z'].map((review,i)=>({review,state:i===1?'referred':'open',priority:['routine','immediate','urgent','routine','routine'][i]}));
  const s=summarise(rows,50,now);
  assert.equal(s.overdue,2);
  assert.equal(s.soon,2);
  assert.equal(s.partial,true);
  assert.deepEqual(s.counts,{routine:3,urgent:1,immediate:1});
  assert.deepEqual(s.daysAhead.slice(0,3).map(x=>x.count),[0,1,2]);
  assert.equal(s.daysAhead[1].urgent,1);
  assert.equal(summarise([],0,now,14).daysAhead.length,14);
  assert.throws(()=>summarise([{...rows[0],review:null}],1,now));
  assert.throws(()=>summarise([{...rows[0],state:'closed'}],1,now));
});
test('The comparison never merges purposes or includes practitioner-only totals',()=>{
  const services=['casework','casework','safeguarding','casework'].map((purpose,i)=>({id:String(i),purpose,name:'Service '+i}));
  const totals=services.map(({purpose,id},i)=>({purpose,service:id,role:['lead','auditor','lead','practitioner'][i],open:10,due:i+1,closed:3}));
  const result=compareRows(services,totals);
  assert.deepEqual(result.casework.map(x=>x.service.id),['1','0']);
  assert.deepEqual(result.assigned,[services[3]]);
  assert.deepEqual(result.safeguarding.map(x=>x.service.id),['2']);
  assert.throws(()=>compareRows(services,totals.slice(1)));
  assert.throws(()=>compareRows(services,[totals[0],...totals.slice(0,3)]));
  assert.throws(()=>compareRows(services,[{...totals[0],purpose:'safeguarding'},...totals.slice(1)]));
});
test('Manager entry and training are separate, with no demo records, browser storage, external code or unsafe HTML in live rendering',()=>{
  const live=read('js/manager-dashboard.js')+read('js/safeguarding.js');
  assert.doesNotMatch(live,/innerHTML|insertAdjacentHTML|localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(|Willow Lodge|BIL-1048|Preview mode|training\.js/);
  assert.match(read('index.html'),/safeguarding.html#dashboard" target="_top" rel="noreferrer"/);
  assert.match(read('dashboard.html'),/bil-cases-v2/);
  assert.doesNotMatch(read('sw.js'),/manager-dashboard|css\/manager\.css|safeguarding/);
  assert.match(live,/!w.board && pendingSearch/);
});

