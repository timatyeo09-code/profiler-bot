import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {makeReview,exportConversationMarkdown,hasConversationContent} from '../js/conversation-core.js';

const videoSource=readFileSync(new URL('../js/video.js',import.meta.url),'utf8');
// Run the real host functions with their surrounding browser dependencies
// replaced. This checks visibility and report composition, not copied logic.
const renderSource=videoSource.slice(videoSource.indexOf('function render() {'),videoSource.indexOf('function changed() {'));
const reportSource=videoSource.slice(videoSource.indexOf('function report() {'),videoSource.indexOf("$('download').onclick"));

function videoHarness({training=false,locked=false,sam=false,transcriptOnly=false,interviewOnly=false}={}) {
  const elements=new Map();
  const $=id=>{
    if(!elements.has(id))elements.set(id,{hidden:false,textContent:'',readOnly:false,value:'',replaceChildren(){},classList:{toggle(){}}});
    return elements.get(id);
  };
  const round={locked,events:[],points:[]};
  const source={sam,duration:18,analysis:false};
  let analysisCalls=0;
  const review=makeReview({id:'review-one',a:{text:'The meeting is on Friday.',start:1,end:3},
    b:{text:'The draft arrives Monday.',start:8,end:10},observation:'Two dates were stated.',
    alternative:'They may describe different steps.',question:'Which event does each date describe?'
  },{mode:'clip',duration:18}).review;
  const snapshot={version:1,source:{mode:'clip',shared:false,duration:18},words:[],reviews:[review],hasUnsavedDraft:false};
  if(transcriptOnly){snapshot.reviews=[];snapshot.words=[{text:'Explicitly included transcript.',start:1,end:2,estimated:true}];}
  if(interviewOnly){snapshot.reviews=[];snapshot.interview={version:1,title:'Planning practice',purpose:'Clarify next steps',activeIndex:0,questions:[{id:'q-1',prompt:'What happens next?',answer:'We will review the draft.'}]};}
  const context={$,round,source,training,independent:()=>training&&!round.locked,
    text:(id,value)=>{$(id).textContent=value;},show:(id,value)=>{$(id).hidden=!value;},
    field:id=>$(id).value.trim(),observations:events=>events,
    beginAnalysis:()=>{analysisCalls++;},waveform(){},drawResults(){},
    stamp:value=>String(value),studio:{review:()=>structuredClone(snapshot)},exportConversationMarkdown,hasConversationContent
  };
  vm.createContext(context);
  vm.runInContext(renderSource+'\n'+reportSource,context);
  return {$,round,source,render:()=>vm.runInContext('render()',context),report:()=>vm.runInContext('report()',context),analysisCalls:()=>analysisCalls};
}

test('Conversation Review stays hidden during the first training attempt and appears after it is saved',()=>{
  const h=videoHarness({training:true});
  h.render();
  for(const id of ['studioSide','studioTimeline','conversationReview'])assert.equal(h.$(id).hidden,true,id);
  assert.equal(h.analysisCalls(),0);
  assert.equal(h.report(),'','training exports must not expose review material early');
  h.round.locked=true;h.render();
  for(const id of ['studioSide','studioTimeline','conversationReview'])assert.equal(h.$(id).hidden,false,id);
  assert.equal(h.analysisCalls(),1);
  assert.match(h.report(),/Conversation Review/);
});

test('recorded analysis exposes Conversation Review while the separate Sam case does not',()=>{
  const clip=videoHarness();clip.render();
  assert.equal(clip.$('conversationReview').hidden,false);
  assert.equal(clip.analysisCalls(),1);
  for(const training of [false,true]){
    const sam=videoHarness({sam:true,training,locked:true});sam.render();
    assert.equal(sam.$('conversationReview').hidden,true);
    assert.equal(sam.analysisCalls(),0);
  }
});

test('the common video report contains the saved statement comparison and learner question',()=>{
  const report=videoHarness().report();
  assert.match(report,/Conversation Review/);
  assert.match(report,/The meeting is on Friday/);
  assert.match(report,/The draft arrives Monday/);
  assert.match(report,/Which event does each date describe/);
  assert.match(report,/Two dates were stated/);
});


test('the common video report honours an explicitly included transcript without comparisons',()=>{
  const report=videoHarness({transcriptOnly:true}).report();
  assert.match(report,/Transcript at export/);
  assert.match(report,/Explicitly included transcript/);
});

test('the common video report includes interview-only work after the training gate',()=>{
  const h=videoHarness({training:true,interviewOnly:true});
  assert.equal(h.report(),'');
  h.round.locked=true;
  assert.match(h.report(),/Practice interview/);
  assert.match(h.report(),/What happens next/);
  assert.match(h.report(),/We will review the draft/);
});
