import {test} from 'node:test';
import assert from 'node:assert/strict';
import {INTERVIEW_LIMITS,INTERVIEW_TEMPLATES,emptyInterview,normaliseInterview,interviewFromTemplate,templateForExport,parseInterviewTemplate,hasInterviewWork,hasInterviewNotes,exportInterviewMarkdown,exportInterviewHtml} from '../js/interview-core.js';

const question=(overrides={})=>({id:'q-1',prompt:'What happened?',answer:'',observation:'',alternative:'',nextQuestion:'',start:null,end:null,completed:false,...overrides});
const interview=(overrides={})=>({version:1,title:'Practice',purpose:'Check the context.',questions:[question()],activeIndex:0,...overrides});

test('four original starter sets produce fresh editable questions without mutating defaults',()=>{
  assert.equal(INTERVIEW_TEMPLATES.length,4);
  const ids=new Set();
  for(const template of INTERVIEW_TEMPLATES){
    assert.ok(!ids.has(template.id));ids.add(template.id);
    assert.ok(template.questions.length>=3&&template.questions.length<=5);
    assert.ok(Object.isFrozen(template)&&Object.isFrozen(template.questions));
    const one=interviewFromTemplate(template),two=interviewFromTemplate(template);
    assert.equal(one.title,template.title);
    assert.equal(one.questions[0].prompt,template.questions[0]);
    one.questions[0].answer='My answer';one.questions[0].prompt='An edited question';
    assert.equal(two.questions[0].answer,'');assert.equal(two.questions[0].prompt,template.questions[0]);
    assert.equal(one.activeIndex,0);assert.equal(one.questions[0].start,null);
  }
});

test('normalisation clones authored notes and strips unknown data',()=>{
  const input=interview({extra:'ignore',questions:[question({answer:' My reply ',observation:' A manual note ',start:1.25,end:3.75,completed:true,media:'ignore'})]});
  const out=normaliseInterview(input,{strict:true});
  assert.equal(out.questions[0].answer,'My reply');assert.equal(out.questions[0].observation,'A manual note');
  assert.equal(out.questions[0].start,1.25);assert.equal(out.questions[0].end,3.75);
  assert.equal(out.questions[0].completed,true);assert.equal(out.extra,undefined);assert.equal(out.questions[0].media,undefined);
  out.questions[0].answer='Another reply';assert.equal(input.questions[0].answer,' My reply ');
});

test('strict session validation rejects invalid shapes and oversized values',()=>{
  for(const value of [null,[],false,'text',{},interview({version:2}),interview({questions:{}}),interview({questions:[null]}),interview({questions:['A string']}),interview({title:22}),interview({purpose:null}),interview({questions:[question({answer:4})]})]){
    assert.throws(()=>normaliseInterview(value,{strict:true}),Error);
  }
  for(const [field,limit] of [['title',INTERVIEW_LIMITS.title],['purpose',INTERVIEW_LIMITS.purpose]])assert.throws(()=>normaliseInterview(interview({[field]:'x'.repeat(limit+1)}),{strict:true}),/characters/);
  for(const field of ['prompt','answer','observation','alternative','nextQuestion']){
    const limit=field==='prompt'?INTERVIEW_LIMITS.prompt:INTERVIEW_LIMITS.note;
    assert.throws(()=>normaliseInterview(interview({questions:[question({[field]:'x'.repeat(limit+1)})]}),{strict:true}),/characters/);
  }
  assert.throws(()=>normaliseInterview(interview({questions:Array.from({length:21},(_,i)=>question({id:'q-'+i}))}),{strict:true}),/20 questions/);
});

test('strict timing and navigation validation preserves open windows but rejects misleading ranges',()=>{
  assert.equal(normaliseInterview(interview({questions:[question({start:1.2})]}),{strict:true}).questions[0].end,null);
  assert.equal(normaliseInterview(interview({questions:[question({start:0,end:0})]}),{strict:true}).questions[0].end,0);
  for(const times of [{start:-1},{start:Infinity},{start:NaN},{start:'1'},{start:86401},{start:2,end:1},{end:2},{start:1,end:86401}])assert.throws(()=>normaliseInterview(interview({questions:[question(times)]}),{strict:true}),Error);
  for(const activeIndex of [-1,1,0.5,'0',NaN])assert.throws(()=>normaliseInterview(interview({activeIndex}),{strict:true}),/active question/);
  assert.throws(()=>normaliseInterview(interview({questions:[question({completed:'false'})]}),{strict:true}),/true or false/);
  assert.throws(()=>normaliseInterview(interview({questions:[question(),question()]}),{strict:true}),/unique/);
  assert.throws(()=>normaliseInterview(interview({questions:[question({id:'<script>'})]}),{strict:true}),/valid ID/);
});

test('lenient normalisation bounds incomplete local edits without shared references',()=>{
  assert.deepEqual(normaliseInterview(null),emptyInterview());
  const out=normaliseInterview(interview({title:'x'.repeat(200),questions:[question({start:3,end:2}),question({id:'bad id',answer:4})],activeIndex:99}));
  assert.equal(out.title.length,120);assert.equal(out.questions[0].end,null);assert.equal(out.questions[1].answer,'');
  assert.equal(out.activeIndex,1);assert.notEqual(out.questions[0].id,out.questions[1].id);
  assert.equal(normaliseInterview(interview({version:9})).questions.length,0);
  const collision=normaliseInterview(interview({questions:Array.from({length:20},(_,i)=>question({id:i===19?'bad id':i===0?'q-20':'q-20-'+i}))}));
  assert.equal(new Set(collision.questions.map(item=>item.id)).size,20);
  assert.doesNotThrow(()=>normaliseInterview(collision,{strict:true}));
});

test('template download and import removes all answers, timing and completion state',()=>{
  const input=interview({questions:[question({answer:'private reply',observation:'note',alternative:'context',nextQuestion:'follow up',start:5,end:10,completed:true})]});
  const saved=templateForExport(input),text=JSON.stringify(saved),loaded=parseInterviewTemplate(text);
  assert.equal(saved.schema,'bil-interview-template');assert.equal(saved.version,1);
  assert.equal(saved.questions[0].prompt,'What happened?');assert.deepEqual(Object.keys(saved.questions[0]),['id','prompt']);
  assert.doesNotMatch(text,/private reply|follow up|completed|start|observation/);
  assert.equal(loaded.questions[0].answer,'');assert.equal(loaded.questions[0].start,null);assert.equal(loaded.questions[0].completed,false);
  const contaminated={...saved,questions:[{...input.questions[0],secret:'not imported'}]};
  const fresh=parseInterviewTemplate(JSON.stringify(contaminated));
  assert.equal(fresh.questions[0].answer,'');assert.equal(fresh.questions[0].secret,undefined);
  assert.equal(fresh.questions[0].id,'q-1');
});

test('template importer accepts string prompts but rejects unrelated, malformed and oversized files',()=>{
  const saved=templateForExport(interview());
  assert.equal(parseInterviewTemplate(JSON.stringify({...saved,questions:['What happened?']})).questions[0].prompt,'What happened?');
  for(const value of [undefined,'{','null','[]','{}',JSON.stringify({...saved,schema:'other'}),JSON.stringify({...saved,version:2}),JSON.stringify({...saved,questions:[]}),JSON.stringify({...saved,questions:[{prompt:' '}]})])assert.throws(()=>parseInterviewTemplate(value),Error);
  assert.throws(()=>parseInterviewTemplate(JSON.stringify({...saved,purpose:'é'.repeat(INTERVIEW_LIMITS.importBytes/2)})),/too large/);
});

test('work and note flags distinguish a prepared question set from authored answers',()=>{
  assert.equal(hasInterviewWork(emptyInterview()),false);assert.equal(hasInterviewNotes(emptyInterview()),false);
  assert.equal(hasInterviewWork(interview()),true);assert.equal(hasInterviewNotes(interview()),false);
  assert.equal(hasInterviewWork({...emptyInterview(),title:'Planned practice'}),true);
  for(const patch of [{answer:'reply'},{observation:'note'},{alternative:'context'},{nextQuestion:'what next?'},{completed:true},{start:0}])assert.equal(hasInterviewNotes(interview({questions:[question(patch)]})),true);
});

test('HTML and Markdown reports escape entered content and make manual status and timing explicit',()=>{
  const dangerous='<img src=x onerror="alert(1)"> [click](javascript:alert(1))';
  const value=interview({title:dangerous,purpose:dangerous,questions:[question({prompt:dangerous,answer:dangerous,observation:'First line\n<script>alert(1)</script>',alternative:'Another explanation',nextQuestion:'What next?',start:1.2,end:3.7,completed:true})]});
  const h=exportInterviewHtml(value),m=exportInterviewMarkdown(value);
  assert.match(h,/&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);assert.doesNotMatch(h,/<img|<script|<iframe|<a\s/);
  assert.match(h,/Marked complete by the learner/);assert.match(h,/Question window 00:01.2–00:03.7 \(2.5 seconds\)/);
  assert.match(h,/Answer notes/);assert.match(h,/Another possible explanation/);assert.match(h,/Next neutral question/);
  assert.match(m,/&lt;img/);assert.doesNotMatch(m,/<script|\[click\]\(javascript:/);
  assert.match(m,/> First line\n> &lt;script&gt;/);assert.match(m,/No participant scores/);
  assert.equal(exportInterviewHtml(emptyInterview()),'');assert.equal(exportInterviewMarkdown(emptyInterview()),'');
});

test('unfinished questions and open question windows are represented honestly',()=>{
  const value=interview({questions:[question({prompt:'',start:5})]});
  const h=exportInterviewHtml(value),m=exportInterviewMarkdown(value);
  assert.match(h,/Question wording not entered/);assert.match(m,/Not marked complete/);
  assert.match(m,/answer end not marked/);assert.doesNotMatch(h,/NaN|undefined/);
});
