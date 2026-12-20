import test from 'node:test';
import assert from 'node:assert/strict';
import {validateClipFile,replayRange,syntheticSample,createPortfolio,portfolioMarkdown,formatTime,measurementErrorMessage} from '../js/observation.js';
import {createMovementTracker} from '../js/observation-core.js';

test('Clip preflight accepts supported containers within the size limit and rejects invalid choices',()=>{
  assert.equal(validateClipFile({name:'role-play.MP4',type:'',size:90*1024*1024}),'');
  assert.equal(validateClipFile({name:'clip',type:'video/webm',size:2000}),'');
  assert.match(validateClipFile({name:'clip.mp4',size:90*1024*1024+1}),/90 MB/);
  assert.match(validateClipFile({name:'clip.mp4',size:0}),/non-empty/);
  assert.match(validateClipFile({name:'notes.txt',type:'text/plain',size:100}),/MP4/);
});

test('Context replay clamps to the media boundaries and covers the event end',()=>{
  assert.deepEqual(replayRange(.3,.9,30),{start:0,end:2.9});
  assert.deepEqual(replayRange(29,29.5,30),{start:27,end:30});
  assert.deepEqual(replayRange(6,6.5,18),{start:4,end:8.5});
  assert.deepEqual(replayRange(-9,-8,0),{start:0,end:0});
});

test('The full synthetic walkthrough produces both explicitly simulated review moments',()=>{
  const tracker=createMovementTracker(),events=[];
  for(let i=0;i<=18*8;i++){
    const result=tracker.add(syntheticSample(i/8));
    if(result.event)events.push(result.event);
  }
  assert.deepEqual(events.map(e=>e.kind),['mouth-change','eye-reduction']);
  assert.equal(events[0].time,6);
  assert.equal(events[1].time,11);
  assert.ok(events.every(e=>e.reviewRequired));
  assert.equal(tracker.snapshot().coverage.validSamples,145);
});

const review={decision:'relabelled',evidence:'The visible mouth gap narrowed.',bte:'Lc',before:'A question ended.',after:'The speaker resumed.',assumption:'I assumed reluctance.',alternative:'The person finished speaking.',question:'What would you like to add?',dismissReason:''};
const records=[
  {time:6,end:6.5,origin:'synthetic',kind:'mouth-change',label:'Mouth opening changed',measurement:'0.160 → 0.040',reason:'Sustained ratio difference',review},
  {time:11,end:11.5,origin:'synthetic',kind:'eye-reduction',label:'Eye opening reduced',measurement:'0.270 → 0.100',reason:'Sustained ratio difference',review:{...review,decision:'dismissed',dismissReason:'The diagram is not a person.'}},
  {time:13,end:13.5,origin:'synthetic',kind:'mouth-change',label:'Unreviewed',review:null}
];

test('Portfolio separates reviewed work, dismissal decisions and omitted suggestions',()=>{
  const report=createPortfolio({mode:'demo',records,createdAt:'2026-12-20T12:00:00.000Z'});
  assert.equal(report.observations.length,1);
  assert.equal(report.observations[0].observation,review.evidence);
  assert.equal(report.observations[0].candidate.label,'Mouth opening changed');
  assert.equal(report.observations[0].bteCode,'Lc');
  assert.equal(report.dismissals.length,1);
  assert.equal(report.dismissals[0].reason,'The diagram is not a person.');
  assert.equal(report.dismissals[0].originalCandidate,'Eye opening reduced');
  assert.deepEqual(report.reviewSummary,{reviewed:1,dismissed:1,unreviewedExcluded:1});
  assert.match(report.source.description,/Synthetic/);
  assert.match(report.method.model,/None/);
  assert.equal(JSON.stringify(report).includes('Unreviewed"'),false);
});

test('Manual-only live portfolio does not claim the landmark model ran or that replay exists',()=>{
  const report=createPortfolio({mode:'camera',records:[{time:3,origin:'manual',review}],snapshot:{coverage:{totalSamples:0}}});
  assert.match(report.method.model,/Not used/);
  assert.match(report.source.description,/not recorded/);
  assert.equal(report.observations[0].candidate,null);
  assert.equal(report.observations[0].neutralNextQuestion,review.question);
});

test('Markdown preserves an audit trail and prevents notes becoming active Markdown links or HTML',()=>{
  const report=createPortfolio({mode:'demo',records:structuredClone(records)});
  report.observations[0].observation='[click](https://example.com) <script>alert(1)</script>';
  const md=portfolioMarkdown(report);
  assert.match(md,/Dismissed suggestions/);
  assert.match(md,/Original candidate/);
  assert.match(md,/What would you like to add/);
  assert.equal(md.includes('<script>'),false);
  assert.equal(md.includes('[click]('),false);
  assert.match(md,/unreviewed/i);
});

test('Time display carries tenth-second rounding correctly across a minute',()=>{
  assert.equal(formatTime(59.97),'01:00.0');
  assert.equal(formatTime(0),'00:00.0');
  assert.equal(formatTime(-1),'00:00.0');
  assert.equal(formatTime(180),'03:00.0');
});


test('Only the known graphics compatibility error is shown directly; unexpected errors stay generic',()=>{
  const message='Compatible browser graphics are unavailable. Continue with manual observations.';
  assert.equal(measurementErrorMessage({code:'GRAPHICS_UNAVAILABLE',message}),message);
  assert.match(measurementErrorMessage(new Error('Internal diagnostics')),/Measurement could not start/);
  assert.equal(measurementErrorMessage(new Error('Internal diagnostics')).includes('Internal diagnostics'),false);
  assert.match(measurementErrorMessage({code:'GRAPHICS_UNAVAILABLE'}),/Measurement could not start/);
});
