import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stamp,reference,observations,intervals,localReview,reviewContext,faceSummary} from '../js/video-core.js';
const events=[
  {kind:'question',time:1,label:'How is the work?',supplied:true},
  {kind:'question',time:2,label:'Private note?'},
  {kind:'Lc',time:3,label:'Private observation'},
  {kind:'reply',time:4.5,label:'Private reply'},
  {kind:'reply',time:5,label:'Another reply'}
];
test('Timing uses the latest question and first subsequent reply only',()=>{
  assert.equal(stamp(59.98),'01:00.0');
  assert.equal(intervals(events).length,1);
  assert.match(intervals(events)[0].label,/2.50 s/);
  assert.equal(observations(events).length,1);
  assert.ok(localReview(events,[{start:2,end:3}],[],10).find(e=>e.label.includes('Check together')));
});
test('Independent read excludes all participant annotations',()=>{
  const props={sam:true,script:'Original transcript',events,pauses:[]};
  assert.equal(reviewContext({...props,training:true}),'Original transcript');
  assert.match(reviewContext({...props,training:false}),/BTE · Lc/);
  assert.doesNotMatch(reviewContext({...props,training:true,sam:false}),/Private|Another|transcript/);
});
test('Face comparisons require observations both inside and after the reference',()=>{
  const ref=reference([{kind:'baseline',time:1}],15);
  assert.deepEqual(ref,{start:1,end:6});
  const samples=Array.from({length:12},(_,time)=>({time,mouth:time===10?.3:.15,eyes:.2}));
  assert.equal(faceSummary(samples,ref)[0].time,10);
  assert.equal(faceSummary(samples.slice(0,9),ref)[0].kind,undefined);
});
