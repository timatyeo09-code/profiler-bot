import test from 'node:test';
import assert from 'node:assert/strict';
import {timelineEvents,currentEvent} from '../js/studio-timeline.js';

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

test('cue follows playback, returns to an underlying repeat and clears at a span boundary',()=>{
  const events = timelineEvents({duration:10,pauses:[{start:3,end:4}],
    repeats:[{start:4,end:8,text:'I can',count:2}],marks:[{time:6,label:'Lips'}]});
  assert.equal(currentEvent(events,2.999),null);
  assert.equal(currentEvent(events,3.45).label,'Quiet interval');
  assert.equal(currentEvent(events,4).label,'I can ×2');
  assert.equal(currentEvent(events,6).label,'Lips');
  assert.equal(currentEvent(events,7).label,'I can ×2');
  assert.equal(currentEvent(events,8),null);
  assert.equal(currentEvent(events,0),null);
});

test('a simultaneous mark is legible without stretching its timeline position',()=>{
  const events = timelineEvents({duration:5,marks:[{time:2,label:'Pause'}],
    repeats:[{start:2,end:3,text:'Here',count:2}],pauses:[{start:2.8,end:4}]});
  assert.equal(currentEvent(events,2.6).label,'Pause');
  assert.equal(currentEvent(events,2.6).end,2);
  assert.equal(currentEvent(events,2.8).label,'Quiet interval');
  assert.equal(currentEvent([],1),null);
});
