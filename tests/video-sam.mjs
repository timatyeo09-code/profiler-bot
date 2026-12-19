import test from 'node:test';
import assert from 'node:assert/strict';
import { samDuration, samContext, samCue, samReview, samQuestions } from '../js/video-sam.js';

test('Sam’s worked example is separate from the timed source', () => {
  assert.equal(samDuration, 45);
  assert.match(samCue(0), /team of eight/);
  assert.match(samCue(samDuration), /phone again/);
  for (let time = 0; time <= samDuration; time += 0.5) {
    assert.ok(samContext.includes(samCue(time)));
  }
  assert.doesNotMatch(samContext, /waiting for a message|What’s the last week/);
  assert.match(samReview, /waiting for a message/);
});

test('Sam question markers fall at cue boundaries, including the two-second gap', () => {
  assert.deepEqual(samQuestions.map(q => q.time), [12, 22, 33, 40]);
  for (const {time, label} of samQuestions) {
    assert.ok(samCue(time - 0.01).includes(label));
    assert.ok(!samCue(time).includes(label));
  }
  assert.match(samCue(33), /silence/);
  assert.match(samCue(34.99), /silence/);
  assert.match(samCue(35), /Not sure/);
});
