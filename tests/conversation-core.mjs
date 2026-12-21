import test from 'node:test';
import assert from 'node:assert/strict';
import {LIMITS, reviewTime, normaliseWords, segmentsForReview, makeExcerpt, makeReview, exportConversationMarkdown} from '../js/conversation-core.js';

const word=(text,start,end,estimated=false)=>({text,start,end,estimated});
const options={duration:18,mode:'clip'};
const first={text:'I will finish by Friday.',start:1,end:4};
const second={text:'The figures arrive on Monday.',start:11,end:15};
const input=patch=>({id:'review-one',a:{...first},b:{...second},observation:'',alternative:'',question:'',...patch});

test('display time carries rounded tenths across minute boundaries',()=>{
  assert.equal(reviewTime(59.96),'01:00.0');
  assert.equal(reviewTime(119.96),'02:00.0');
  assert.equal(reviewTime(179.99),'03:00.0');
  assert.equal(reviewTime(0),'00:00.0');
});

test('word ingestion discards invalid timing and blank input without modifying its source',()=>{
  const supplied=[word('Hello',1,2),word('   ',2,3),word('negative',-1,2),word('reversed',4,3),
    word('outside',17,19),word('nan',NaN,4),word('infinite',4,Infinity),word('End.',17,18,true)];
  const before=structuredClone(supplied);
  const result=normaliseWords(supplied,18);
  assert.deepEqual(supplied,before);
  assert.deepEqual(result.map(w=>w.text),['Hello','End.']);
  assert.notEqual(result[0],supplied[0]);
  assert.equal(result.at(-1).estimated,true);
  for(const value of [null,undefined,{},'not words'])assert.deepEqual(normaliseWords(value,18),[]);
});

test('word ingestion is bounded and drops fields unrelated to quoted speech',()=>{
  assert.ok(Object.isFrozen(LIMITS));
  const words=Array.from({length:LIMITS.words+200},(_,i)=>({...word('word',i/100,(i+1)/100),secret:'unneeded'}));
  const result=normaliseWords(words,18);
  assert.ok(result.length<=LIMITS.words);
  assert.doesNotMatch(JSON.stringify(result),/unneeded|secret/);
  assert.ok(result.every(w=>Number.isFinite(w.start)&&Number.isFinite(w.end)));
});

test('review segments retain source wording and real boundaries instead of fabricating a verdict',()=>{
  const result=segmentsForReview([word('First',1,1.5),word('statement.',1.5,2),
    word('Later',7,7.5,true),word('words.',7.5,8,true)],18);
  assert.ok(result.length>=2);
  assert.equal(result[0].text,'First statement.');
  assert.equal(result[0].start,1);
  assert.equal(result[0].end,2);
  assert.equal(result[0].origin,'transcript');
  assert.ok(result.some(x=>x.estimated));
  assert.ok(result.every(x=>x.start>=0&&x.end<=18&&x.end>=x.start));
  assert.doesNotMatch(JSON.stringify(result),/deceptive|truthful|confidence|contradiction/i);
});

test('cumulative live sessions retain and save transcript excerpts beyond three minutes',()=>{
  const duration=420;
  const supplied=[word('Earlier.',5,6),word('After',240,241,true),word('restart.',241,242,true)];
  const words=normaliseWords(supplied,duration);
  assert.deepEqual(words.map(item=>item.text),['Earlier.','After','restart.']);
  const segments=segmentsForReview(supplied,duration);
  const original=segments.find(item=>item.start===240);
  assert.deepEqual(original,{text:'After restart.',start:240,end:242,estimated:true,origin:'transcript'});
  const context={duration,mode:'camera',shared:true};
  const excerpt=makeExcerpt({...original,original},context);
  assert.deepEqual(excerpt.errors,[]);
  assert.equal(excerpt.excerpt.end,242);
  assert.equal(excerpt.excerpt.original.estimated,true);
  const saved=makeReview(input({b:{...original,original}}),context);
  assert.deepEqual(saved.errors,[]);
  assert.equal(saved.review.b.start,240);
  assert.deepEqual(saved.review.source,{mode:'camera',shared:true});
});

test('an unchanged excerpt owns a detached frozen original snapshot',()=>{
  const original={...first,origin:'transcript',estimated:true};
  const {excerpt,errors}=makeExcerpt({...first},{...options,original});
  assert.deepEqual(errors,[]);
  assert.equal(excerpt.corrected,false);
  assert.equal(excerpt.original.text,first.text);
  assert.notEqual(excerpt.original,original);
  assert.ok(Object.isFrozen(excerpt.original));
  original.text='Later transcript correction';original.start=9;
  assert.equal(excerpt.original.text,first.text);
  assert.equal(excerpt.original.start,1);
  assert.throws(()=>{excerpt.original.text='Mutable?';},TypeError);
});

test('wording edits and timing-only edits are labelled as corrections',()=>{
  const original={...first,origin:'transcript',estimated:true};
  for(const patch of [{text:'I aim to finish by Friday.'},{start:1.2},{end:4.2}]){
    const {excerpt,errors}=makeExcerpt({...first,...patch},{...options,original});
    assert.deepEqual(errors,[]);
    assert.equal(excerpt.corrected,true);
    assert.equal(excerpt.original.text,first.text);
    assert.equal(excerpt.original.start,first.start);
    assert.equal(excerpt.original.end,first.end);
  }
});

test('manual quotations and marked points remain explicitly manually entered',()=>{
  const {excerpt,errors}=makeExcerpt({text:'A manually entered quotation',start:'3.5',end:'3.5'},options);
  assert.deepEqual(errors,[]);
  assert.equal(excerpt.start,3.5);
  assert.equal(excerpt.end,3.5);
  assert.equal(excerpt.original,null);
  assert.match(excerpt.timing,/manual/i);
});

test('empty, nonfinite, negative, reversed and out-of-source quote times reject',()=>{
  for(const patch of [{start:''},{end:''},{start:undefined},{end:undefined},{start:NaN},
    {end:Infinity},{start:-.01},{start:5,end:4},{end:18.01}]){
    const result=makeExcerpt({...first,...patch},options);
    assert.ok(result.errors.length,'Expected errors for '+JSON.stringify(patch));
    assert.equal(result.excerpt,null);
  }
});

test('quote bounds reject missing and excessive content without silently truncating a saved quote',()=>{
  for(const text of ['', '   ', 'x'.repeat(LIMITS.quote+1), {}, null]){
    const result=makeExcerpt({...first,text},options);
    assert.ok(result.errors.length);
    assert.equal(result.excerpt,null);
  }
  const allowed=makeExcerpt({...first,text:'x'.repeat(LIMITS.quote)},options);
  assert.deepEqual(allowed.errors,[]);
  assert.equal(allowed.excerpt.text.length,LIMITS.quote);
});

test('a review requires two valid quotations while notes remain optional',()=>{
  const valid=makeReview(input(),options);
  assert.deepEqual(valid.errors,[]);
  assert.equal(valid.review.a.text,first.text);
  assert.equal(valid.review.b.text,second.text);
  assert.equal(valid.review.observation,'');
  for(const patch of [{a:null},{b:null},{a:{...first,text:''}},{b:{...second,end:19}}]){
    const result=makeReview(input(patch),options);
    assert.ok(result.errors.length);
    assert.equal(result.review,null);
  }
});

test('a review cannot save before a valid source is ready or attach an out-of-source original',()=>{
  for(const context of [{...options,mode:''},{...options,mode:'unknown'},
    {...options,duration:0},{...options,duration:Infinity},{...options,duration:LIMITS.duration+1}]){
    const result=makeReview(input(),context);
    assert.ok(result.errors.length);
    assert.equal(result.review,null);
  }
  const result=makeExcerpt(first,{...options,original:{...first,end:19}});
  assert.ok(result.errors.length);
  assert.equal(result.excerpt,null);
});

test('live duration has its own explicit upper bound while clips remain capped at three minutes',()=>{
  assert.equal(LIMITS.duration,180);
  assert.equal(LIMITS.liveDuration,86400);
  for(const context of [{mode:'clip',duration:180.01},{mode:'camera',duration:86400.01}]){
    const result=makeReview(input(),context);
    assert.ok(result.errors.length,'Expected source duration rejection for '+context.mode);
    assert.equal(result.review,null);
  }
  const boundary={text:'End of cumulative practice.',start:86399,end:86400};
  const result=makeReview(input({b:boundary}),{mode:'camera',duration:86400});
  assert.deepEqual(result.errors,[]);
  assert.equal(result.review.b.end,86400);
});

test('review notes are bounded and saved data does not borrow mutable input objects',()=>{
  for(const name of ['observation','alternative','question']){
    const result=makeReview(input({[name]:'x'.repeat(LIMITS.note+1)}),options);
    assert.ok(result.errors.length);
    assert.equal(result.review,null);
  }
  const source=input({a:{...first,original:{...first,origin:'transcript',estimated:true}},question:'What happened next?'});
  const result=makeReview(source,options);
  assert.deepEqual(result.errors,[]);
  source.a.text='Different';source.a.original.text='Different original';source.question='Changed';
  assert.equal(result.review.a.text,first.text);
  assert.equal(result.review.a.original.text,first.text);
  assert.equal(result.review.question,'What happened next?');
});

test('Markdown export preserves quoted content without active HTML, links or injected headings',()=>{
  const malicious='[click](javascript:alert(1))\n# Forged heading\n<script>alert(1)</script>\n<SCRIPT>alert(2)</SCRIPT>\n<img src=x onerror=alert(1)>';
  const saved=makeReview(input({a:{...first,text:malicious},observation:malicious,question:'What happened next?'}),options).review;
  assert.ok(saved);
  const snapshot={version:1,source:{mode:'clip',shared:false,duration:18},words:[],reviews:[saved],hasUnsavedDraft:false};
  const output=exportConversationMarkdown(snapshot);
  assert.match(output,/Forged heading/);
  assert.equal(output.includes('<'),false,'All HTML opening delimiters must be escaped regardless of tag spelling.');
  assert.doesNotMatch(output,/\[click\]\(javascript:|\n# Forged heading/);
  assert.match(output,/What happened next/);
  assert.match(output,/1[.:]0|00:01|1\s*[–-]\s*4/);
});

test('corrected exported quotations retain the estimated timing of their original transcript snapshot',()=>{
  const original={...first,estimated:true,origin:'transcript'};
  const saved=makeReview(input({a:{...first,text:'I aim to finish by Friday.',start:1.5,original}}),options).review;
  assert.ok(saved);
  assert.equal(saved.a.corrected,true);
  const output=exportConversationMarkdown({version:1,source:{...options,shared:false},words:[],reviews:[saved],hasUnsavedDraft:false});
  assert.match(output,/manually corrected/);
  assert.match(output,/Transcript snapshot when selected · 00:01\.0–00:04\.0 · estimated timing/);
  assert.ok(output.includes('I aim to finish by Friday'));
  assert.ok(output.includes('I will finish by Friday'));
});

test('exports distinguish a live source from a replayable recording and acknowledge unsaved drafts',()=>{
  const review=makeReview(input(),{...options,mode:'camera'}).review;
  const output=exportConversationMarkdown({version:1,source:{mode:'camera',shared:false,duration:18},words:[],reviews:[review],hasUnsavedDraft:true});
  assert.match(output,/live|camera/i);
  assert.match(output,/draft|unsaved/i);
  assert.match(output,/no.*replay|not.*record|record.*not/i);
});


test('an optional review title is bounded and escaped in Markdown',()=>{
  const output=exportConversationMarkdown({source:{mode:'clip',duration:18},metadata:{reviewTitle:'<b>Practice</b> [link](https://example.test)'}});
  assert.match(output,/Review title/);
  assert.equal(output.includes('<'),false);
  assert.equal(output.includes('[link](https://example.test)'),false);
  const long=exportConversationMarkdown({metadata:{reviewTitle:'A'.repeat(121)}});
  assert.equal(long.includes('A'.repeat(121)),false);
});
