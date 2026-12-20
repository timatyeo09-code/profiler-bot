import assert from 'node:assert/strict';
import test from 'node:test';
import {distributeWords, demoSignals, pointAt} from '../js/studio.js';
import {repeatedPhrases} from '../js/studio-speech.js';

test('Manual transcript times fill the selected clip and remain marked as estimates',()=>{
  assert.deepEqual(distributeWords('   ',0,3),[]);
  assert.deepEqual(distributeWords(' One   two. ',1,4),[
    {text:'One',start:1,end:2.5,estimated:true},
    {text:'two.',start:2.5,end:4,estimated:true}
  ]);
});
test('Pitch cursor cannot borrow a future sample or hold a value over a gap',()=>{
  const data=[{time:1,hz:200},{time:1.05,hz:null},{time:3,hz:170}];
  assert.equal(pointAt(data,.97),null);
  assert.equal(pointAt(data,1.02),data[0]);
  assert.equal(pointAt(data,1.05).hz,null);
  assert.equal(pointAt(data,2),null);
  assert.equal(pointAt(data,3),data[2]);
});
test('Walkthrough links the first repeated phrase with a pause and pitch change',()=>{
  const {points,words,pauses}=demoSignals();
  const [phrase]=repeatedPhrases(words);
  assert.equal(phrase.count,2);
  assert.equal(phrase.start,pauses[0].end);
  assert.equal(pointAt(points,phrase.start-.1).hz,null);
  assert.ok(pointAt(points,phrase.start).hz>170);
  assert.ok(points.at(-1).time<18 && words.at(-1).end<=18);
});
