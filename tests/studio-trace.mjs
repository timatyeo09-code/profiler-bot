import assert from 'node:assert/strict';
import test from 'node:test';
import {addReading} from '../js/studio-trace.js';

test('strip only retains the last five seconds of ratio values, including a zero gap',()=>{
  const trace=[];
  for(let i=0;i<=56;i++)addReading(trace,{time:i/8,mouth:.2,eyes:.1,landmarks:[1],video:{}});
  assert.equal(trace.length,41);
  assert.deepEqual(trace[0],{time:2,mouth:.2,eyes:.1});
  addReading(trace,{time:7,mouth:0,eyes:0});
  assert.equal(trace.length,41);
  assert.deepEqual(trace.at(-1),{time:7,eyes:0,mouth:0});
});
test('invalid data, loss, long gaps and backwards playback cannot join separate traces',()=>{
  const trace=[];
  const good=time=>({time,eyes:.2,mouth:.1});
  for(const item of [null,undefined,{...good(1),valid:false},{...good(1),eyes:NaN},{...good(1),mouth:-1}]){
    addReading(trace,good(0));
    addReading(trace,item);
    assert.equal(trace.length,0);
  }
  for(const t of [0,.1,.2,2,.4])addReading(trace,good(t));
  assert.deepEqual(trace,[good(.4)]);
});
