import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineEvents} from '../js/studio-timeline.js';

test('the timeline combines all lanes in media-time order without changing source labels',()=>{
  const data = {duration:15, marks:[{time:7,label:'Mouth change'},{time:0,label:'Start'}],
    pauses:[{start:3,end:4}],repeats:[{start:6,end:8,text:'I can',count:3}]};
  const original = structuredClone(data);
  const events = timelineEvents(data);
  assert.deepEqual(events.map(e=>[e.time,e.lane,e.label]),[
    [0,2,'Start'],[3,0,'Quiet interval'],[6,3,'I can ×3'],[7,2,'Mouth change']
  ]);
  assert.deepEqual(data,original);
});
test('invalid times are skipped, overlapping events survive and spans end at the clip boundary',()=>{
  const data = {duration:10,marks:[{time:NaN},{time:-1},{time:11},{time:9}],
    pauses:[{start:1,end:0},{start:9,end:25}]};
  assert.deepEqual(timelineEvents(data).map(e=>[e.time,e.end]),[[9,10],[9,9]]);
  assert.deepEqual(timelineEvents({duration:0}),[]);
});
