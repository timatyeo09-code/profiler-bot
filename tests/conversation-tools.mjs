import test from 'node:test';
import assert from 'node:assert/strict';
import {makeReview} from '../js/conversation-core.js';
import {filterReviewSegments,excerptAtTime,QUESTION_TEMPLATES,exportReviewHtml} from '../js/conversation-tools.js';

const words=[
  {text:'Friday',start:1,end:1.6,estimated:false},
  {text:'works.',start:1.6,end:2,estimated:false},
  {text:'Monday',start:8,end:8.6,estimated:true},
  {text:'instead.',start:8.6,end:9,estimated:true}
];
const segments=[
  {text:'We   will finish on Friday.',start:1,end:3,estimated:true,origin:'transcript'},
  {text:'Use [the plan] (version 2).',start:5,end:7,estimated:false,origin:'transcript'},
  {text:'The cost is $5 + tax?',start:9,end:11,estimated:true,origin:'transcript'}
];
function snapshot(patch={}){
  const original={text:'Friday works.',start:1,end:2,estimated:true,origin:'transcript'};
  const result=makeReview({
    id:'review-1',
    a:{text:'Friday may work.',start:1.1,end:2,original},
    b:{text:'Monday instead.',start:8,end:9},
    observation:'The stated day changed.',
    alternative:'The plan may have changed after new information.',
    question:'What changed between these statements?'
  },{mode:'clip',duration:12});
  assert.deepEqual(result.errors,[]);
  return {version:1,source:{mode:'clip',duration:12,shared:false},reviews:[result.review],words:[],hasUnsavedDraft:false,...patch};
}

test('transcript search is case-insensitive and normalises whitespace without changing excerpts',()=>{
  const before=structuredClone(segments);
  const result=filterReviewSegments(segments,'  WILL\n finish\tON  ');
  assert.deepEqual(result,[segments[0]]);
  assert.equal(result[0].text,'We   will finish on Friday.');
  assert.deepEqual(segments,before);
  assert.deepEqual(filterReviewSegments(segments,'  \n\t '),segments);
});

test('search treats punctuation and regex-like input literally',()=>{
  assert.deepEqual(filterReviewSegments(segments,'[the plan] (version 2)'),[segments[1]]);
  assert.deepEqual(filterReviewSegments(segments,'$5 + tax?'),[segments[2]]);
  for(const query of ['.*','[','(a+)+$','Friday|Monday']){
    assert.doesNotThrow(()=>filterReviewSegments(segments,query));
  }
  assert.deepEqual(filterReviewSegments(segments,'.*'),[]);
  assert.deepEqual(filterReviewSegments(segments,'Friday|Monday'),[]);
});

test('search bounds queries and tolerates malformed input',()=>{
  const bounded='x'.repeat(160);
  const source=[{text:bounded,start:0,end:1}];
  assert.deepEqual(filterReviewSegments(source,bounded+'not searched'),source);
  for(const invalid of [null,undefined,{},'not segments',42])assert.deepEqual(filterReviewSegments(invalid,'word'),[]);
  assert.deepEqual(filterReviewSegments([null,{},undefined,{text:42},segments[0]],'Friday'),[segments[0]]);
  assert.doesNotThrow(()=>filterReviewSegments(segments,{query:'Friday'}));
});

test('an excerpt at a contained moment preserves original words, bounds and timing provenance',()=>{
  const before=structuredClone(words);
  const first=excerptAtTime(words,1.7,12);
  assert.deepEqual(first,{text:'Friday works.',start:1,end:2,estimated:false,origin:'transcript'});
  const later=excerptAtTime(words,8.2,12);
  assert.deepEqual(later,{text:'Monday instead.',start:8,end:9,estimated:true,origin:'transcript'});
  first.text='Caller correction';first.start=0;
  assert.deepEqual(words,before);
  assert.equal(excerptAtTime(words,1.7,12).text,'Friday works.');
});

test('nearby excerpts use the nearest boundary within two seconds and never reach across a longer gap',()=>{
  assert.equal(excerptAtTime(words,4,12)?.text,'Friday works.');
  assert.equal(excerptAtTime(words,6,12)?.text,'Monday instead.');
  assert.equal(excerptAtTime(words,11,12)?.text,'Monday instead.');
  assert.equal(excerptAtTime(words,4.01,12),null);
  assert.equal(excerptAtTime(words,5.99,12),null);
  assert.equal(excerptAtTime(words,11.01,12),null);
});

test('excerpt lookup rejects unavailable and out-of-source moments',()=>{
  for(const time of [null,undefined,NaN,Infinity,-1,12.1,'1.5'])assert.equal(excerptAtTime(words,time,12),null);
  for(const duration of [null,undefined,NaN,Infinity,-1,0,'12'])assert.equal(excerptAtTime(words,1.5,duration),null);
  for(const invalid of [null,undefined,{},'words'])assert.equal(excerptAtTime(invalid,1.5,12),null);
  assert.equal(excerptAtTime([{text:'Outside.',start:15,end:16}],12,12),null);
  assert.equal(excerptAtTime([{text:'Reversed.',start:2,end:1}],1,12),null);
});

test('question choices are distinct, complete prompts without invented conclusions',()=>{
  assert.equal(QUESTION_TEMPLATES.length,4);
  assert.equal(new Set(QUESTION_TEMPLATES.map(item=>item.id)).size,4);
  for(const item of QUESTION_TEMPLATES){
    assert.match(item.id,/^[a-z][a-z0-9-]*$/);
    assert.equal(typeof item.label,'string');assert.ok(item.label.trim());
    assert.equal(typeof item.text,'string');assert.ok(item.text.trim().length>15);
    assert.doesNotMatch(item.text,/you are lying|you lied|deceptive|dishonest|your emotion|your stress|you must be/i);
  }
});

test('the printable report contains saved quotations, context, questions and original corrections',()=>{
  const report=exportReviewHtml(snapshot({metadata:{reviewTitle:'Friday plan practice'}}));
  assert.match(report,/<!doctype html>/i);
  assert.match(report,/<title>BIL Conversation Review<\/title>/);
  for(const text of ['Friday plan practice','Friday may work.','Monday instead.','Friday works.',
    'The stated day changed.','The plan may have changed after new information.','What changed between these statements?'])assert.ok(report.includes(text),text);
  assert.match(report,/estimated/i);
  assert.match(report,/00:01\.0/);
  assert.match(report,/recorded/i);
  assert.match(report,/@media\s+print/);
});

test('a report omits the transcript unless transcript words are explicitly supplied',()=>{
  const without=exportReviewHtml(snapshot());
  assert.ok(!without.includes('Unselected transcript sentence.'));
  const withWords=exportReviewHtml(snapshot({words:[{text:'Unselected transcript sentence.',start:10,end:11,estimated:true}]}));
  assert.ok(withWords.includes('Unselected transcript sentence.'));
  assert.ok(!exportReviewHtml(snapshot({words:[]})).includes('Unselected transcript sentence.'));
});

test('HTML report treats mixed-case markup in every user field as text',()=>{
  const attack='<ScRiPt>alert(1)</ScRiPt><IMG src=x onerror=alert(2)> & "quoted"';
  const original={text:attack,start:1,end:2,estimated:true,origin:'transcript'};
  const result=makeReview({id:'unsafe-text',a:{text:'Corrected '+attack,start:1,end:2,original},b:{text:attack,start:8,end:9},
    observation:attack,alternative:attack,question:attack},{mode:'clip',duration:12});
  assert.deepEqual(result.errors,[]);
  const html=exportReviewHtml(snapshot({metadata:{reviewTitle:attack},reviews:[result.review],words:[{text:attack,start:10,end:11,estimated:true}]}));
  assert.ok(!html.includes(attack));
  assert.ok(html.includes('&lt;ScRiPt&gt;'));
  assert.ok(html.includes('&amp;'));
  const lower=html.toLowerCase();
  for(const opening of ['<script','<img','<iframe','<object','<svg','<link'])assert.equal(lower.includes(opening),false,opening);
  assert.doesNotMatch(html,/url\(\s*["']?https?:/i);
});

test('report titles are bounded and malformed snapshots remain readable',()=>{
  const title='T'.repeat(120)+'UNBOUNDED_TITLE_SUFFIX';
  const html=exportReviewHtml(snapshot({metadata:{reviewTitle:title}}));
  assert.ok(html.includes('T'.repeat(120)));
  assert.ok(!html.includes('UNBOUNDED_TITLE_SUFFIX'));
  for(const input of [null,undefined,42,'snapshot',{}, {reviews:null,words:null}, {reviews:[null,{}],source:null,metadata:null}]){
    const result=exportReviewHtml(input);
    assert.equal(typeof result,'string');
    assert.ok(result.includes('BIL Conversation Review'));
  }
});

test('live reports identify the lack of a recording or replay and do not add scores',()=>{
  const html=exportReviewHtml(snapshot({source:{mode:'camera',shared:true,duration:200},hasUnsavedDraft:true}));
  assert.match(html,/live/i);
  assert.match(html,/not recorded|no recording/i);
  assert.match(html,/replay/i);
  assert.match(html,/unfinished|unsaved|draft/i);
  assert.doesNotMatch(html,/truth score|deception score|confidence score|honesty score|risk score/i);
});
