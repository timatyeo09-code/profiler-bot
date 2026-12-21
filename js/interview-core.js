// Structured practice questions and human notes only. No assessment of the
// participant, automatic scoring, capture or storage takes place in this module.
export const INTERVIEW_LIMITS=Object.freeze({questions:20,title:120,purpose:500,label:80,prompt:500,note:1200,importBytes:500000,time:86400});

const sets=[
  {id:'clarify',title:'Clarify a conversation',purpose:'Check the words, add context and invite a correction.',questions:[
    'What would you like me to understand about this conversation?',
    'What did you mean by the words you used?',
    'What context might I be missing?',
    'Have I understood you correctly? What would you change or add?'
  ]},
  {id:'coaching',title:'Coaching check-in',purpose:'Explore the person’s stated goal and a next step they choose.',questions:[
    'What would be useful for us to focus on today?',
    'What has happened since we last spoke?',
    'What has helped, and what has got in the way?',
    'What options would you like to explore?',
    'What next step, if any, would you like to take?'
  ]},
  {id:'learning',title:'Learning review',purpose:'Review an exercise using examples and identify the next practice.',questions:[
    'What were you trying to practise in this exercise?',
    'Which part can you show me with an example?',
    'What remains unclear or needs another attempt?',
    'What would help you practise the next step?'
  ]},
  {id:'plan',title:'Plan and next steps',purpose:'Clarify the current plan, choices and what still needs agreement.',questions:[
    'How does the plan stand now?',
    'What, if anything, has changed since we discussed it?',
    'What information or support would help?',
    'What would you like to agree as the next step?',
    'When would it be useful to review how that is going?'
  ]}
];
export const INTERVIEW_TEMPLATES=Object.freeze(sets.map(set=>Object.freeze({...set,questions:Object.freeze([...set.questions])})));

const isObject=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
const own=(value,key)=>Object.prototype.hasOwnProperty.call(value,key);
const noteFields=Object.freeze(['answer','observation','alternative','nextQuestion']);
const safeId=value=>typeof value==='string'&&/^[a-zA-Z0-9-]{1,60}$/.test(value);

export function emptyInterview(){return {version:1,title:'',purpose:'',questions:[],activeIndex:0};}

function field(value,key,max,label,strict){
  if(!own(value,key)||value[key]===undefined)return '';
  if(typeof value[key]!=='string'){
    if(strict)throw new Error(label+' must be text.');
    return '';
  }
  const result=value[key].trim();
  if(strict&&result.length>max)throw new Error(label+' must be no more than '+max+' characters.');
  return result.slice(0,max);
}

function time(value,label,strict){
  if(value===undefined||value===null)return null;
  if(typeof value!=='number'||!Number.isFinite(value)||value<0||value>INTERVIEW_LIMITS.time){
    if(strict)throw new Error(label+' must be a number between 0 and '+INTERVIEW_LIMITS.time+' seconds, or empty.');
    return null;
  }
  return value;
}

export function normaliseInterview(input,{strict=false}={}){
  if(!isObject(input)){
    if(strict)throw new Error('The interview must be an object.');
    return emptyInterview();
  }
  if(own(input,'version')&&input.version!==1){
    if(strict)throw new Error('This interview version is not supported.');
    return emptyInterview();
  }
  if(strict&&!Array.isArray(input.questions))throw new Error('The interview needs a questions list.');
  const questions=Array.isArray(input.questions)?input.questions:[];
  if(strict&&questions.length>INTERVIEW_LIMITS.questions)throw new Error('Use no more than '+INTERVIEW_LIMITS.questions+' questions.');
  const result={version:1,title:field(input,'title',INTERVIEW_LIMITS.title,'Interview title',strict),
    purpose:field(input,'purpose',INTERVIEW_LIMITS.purpose,'Practice purpose',strict),questions:[],activeIndex:0};
  const ids=new Set();
  for(const [index,raw] of questions.slice(0,INTERVIEW_LIMITS.questions).entries()){
    if(!isObject(raw)){
      if(strict)throw new Error('Question '+(index+1)+' must be an object.');
      continue;
    }
    const label='Question '+(index+1);
    let id=raw.id===undefined?'q-'+(index+1):raw.id;
    if(!safeId(id)||ids.has(id)){
      if(strict)throw new Error(label+' needs a unique, valid ID.');
      id='q-'+(index+1);
      let suffix=0;
      while(ids.has(id))id='q-'+(index+1)+'-'+(++suffix);
    }
    ids.add(id);
    const item={id,label:field(raw,'label',INTERVIEW_LIMITS.label,label+' label',strict),prompt:field(raw,'prompt',INTERVIEW_LIMITS.prompt,label,strict)};
    for(const key of noteFields)item[key]=field(raw,key,INTERVIEW_LIMITS.note,label+' '+key,strict);
    item.start=time(raw.start,label+' start',strict);item.end=time(raw.end,label+' end',strict);
    if(item.end!==null&&(item.start===null||item.end<item.start)){
      if(strict)throw new Error(label+' end needs a start time and must not be earlier than it.');
      item.end=null;
    }
    if(own(raw,'completed')&&typeof raw.completed!=='boolean'){
      if(strict)throw new Error(label+' completed status must be true or false.');
    }
    item.completed=raw.completed===true;
    result.questions.push(item);
  }
  const index=input.activeIndex===undefined?0:input.activeIndex,max=Math.max(0,result.questions.length-1);
  if(strict&&(!Number.isInteger(index)||index<0||index>max))throw new Error('The active question is outside this interview.');
  result.activeIndex=Number.isInteger(index)?Math.min(max,Math.max(0,index)):0;
  return result;
}

export function interviewFromTemplate(template){
  const value=isObject(template)?template:{};
  return normaliseInterview({version:1,title:value.title,purpose:value.purpose,
    questions:(Array.isArray(value.questions)?value.questions:[]).map((question,index)=>({id:'q-'+(index+1),label:typeof question==='string'?'':question?.label,prompt:typeof question==='string'?question:question?.prompt})),activeIndex:0});
}

export function templateForExport(interview){
  const value=normaliseInterview(interview);
  return {schema:'bil-interview-template',version:1,title:value.title,purpose:value.purpose,
    questions:value.questions.map(({id,label,prompt})=>({id,label,prompt}))};
}

export function parseInterviewTemplate(text){
  if(typeof text!=='string')throw new Error('Choose a JSON question-template file.');
  if(new TextEncoder().encode(text).byteLength>INTERVIEW_LIMITS.importBytes)throw new Error('This template is too large. Choose a file under 500 KB.');
  let input;
  try{input=JSON.parse(text);}catch{throw new Error('This file is not valid JSON.');}
  if(!isObject(input)||input.schema!=='bil-interview-template'||input.version!==1)throw new Error('Choose a BIL interview template, version 1.');
  if(!Array.isArray(input.questions)||!input.questions.length)throw new Error('The template needs at least one question.');
  // Validate before projecting template fields. A template cannot carry hidden
  // answer notes or timing into a new practice session.
  const value=normaliseInterview({...input,questions:input.questions.map((item,index)=>typeof item==='string'?{id:'q-'+(index+1),prompt:item}:item),activeIndex:0},{strict:true});
  if(value.questions.some(question=>!question.prompt))throw new Error('Every template question needs some words.');
  return interviewFromTemplate(value);
}

export function hasInterviewWork(interview){
  const value=normaliseInterview(interview);
  return !!(value.title||value.purpose||value.questions.length);
}

export function hasInterviewNotes(interview){
  return normaliseInterview(interview).questions.some(question=>question.completed||question.start!==null||question.end!==null||noteFields.some(key=>question[key]));
}

const html=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const md=value=>value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\\`*_[\]{}()#+.!|~-]/g,'\\$&');
const quote=value=>value.split(/\r?\n/).map(line=>'> '+md(line)).join('\n');
const at=value=>{
  const tenths=Math.round(value*10);
  return String(Math.floor(tenths/600)).padStart(2,'0')+':'+((tenths%600)/10).toFixed(1).padStart(4,'0');
};
const timing=question=>question.start===null?'No question window marked.':question.end===null?
  'Question started at '+at(question.start)+'; answer end not marked.':
  'Question window '+at(question.start)+'–'+at(question.end)+' ('+(question.end-question.start).toFixed(1)+' seconds).';
const labels=Object.freeze([['answer','Answer notes'],['observation','Observed evidence'],['alternative','Another possible explanation'],['nextQuestion','Next neutral question']]);
const questionHeading=(question,index)=>'Question '+(index+1)+(question.label?' — '+question.label.replace(/\s+/g,' '):'');

export function exportInterviewMarkdown(interview){
  const value=normaliseInterview(interview);
  if(!hasInterviewWork(value))return '';
  const out=['## Practice interview','',value.title?'**Title:** '+md(value.title):'Untitled practice interview',''];
  if(value.purpose)out.push('**Purpose:** '+md(value.purpose),'');
  out.push('Questions, timing and human-entered notes. No participant scores. Question windows are manual markers; check them against the source.','');
  value.questions.forEach((question,index)=>{
    out.push('### '+md(questionHeading(question,index)),'',quote(question.prompt||'Question wording not entered.'),'',
      '**Practice status:** '+(question.completed?'Marked complete by the learner.':'Not marked complete.'),timing(question),'');
    for(const [key,label] of labels)if(question[key])out.push('**'+label+'**','',quote(question[key]),'');
  });
  return out.join('\n');
}

export function exportInterviewHtml(interview){
  const value=normaliseInterview(interview);
  if(!hasInterviewWork(value))return '';
  const out=['<section class="interview"><h2>Practice interview</h2><h3>'+html(value.title||'Untitled practice interview')+'</h3>'];
  if(value.purpose)out.push('<p class="note">'+html(value.purpose)+'</p>');
  out.push('<p class="caption">Questions, timing and human-entered notes. No participant scores. Question windows are manual markers; check them against the source.</p>');
  if(value.questions.length){
    out.push('<h3>Question windows</h3><table class="interview-summary"><caption>Manual question markers and learner completion.</caption><thead><tr><th scope="col">Question</th><th scope="col">Start</th><th scope="col">End</th><th scope="col">Duration</th><th scope="col">Completion</th></tr></thead><tbody>');
    value.questions.forEach((question,index)=>{
      const start=question.start===null?'Not marked':at(question.start),end=question.end===null?'Not marked':at(question.end);
      const duration=question.start===null||question.end===null?'Not available':(question.end-question.start).toFixed(1)+' seconds';
      out.push('<tr><th scope="row">'+html(questionHeading(question,index))+'<br>'+html(question.prompt||'Question wording not entered.')+'</th><td>'+start+'</td><td>'+end+'</td><td>'+duration+'</td><td>'+(question.completed?'Marked complete':'Not marked complete')+'</td></tr>');
    });
    out.push('</tbody></table>');
  }
  value.questions.forEach((question,index)=>{
    out.push('<article class="review"><h3>'+html(questionHeading(question,index))+'</h3><blockquote>'+html(question.prompt||'Question wording not entered.')+'</blockquote>',
      '<p class="caption">Practice status: '+(question.completed?'Marked complete by the learner.':'Not marked complete.')+'</p>',
      '<p class="caption">'+html(timing(question))+'</p>');
    for(const [key,label] of labels)if(question[key])out.push('<p class="note-label">'+label+'</p><p class="note">'+html(question[key])+'</p>');
    out.push('</article>');
  });
  out.push('</section>');return out.join('\n');
}

// Quote every text cell and neutralise spreadsheet formula prefixes before
// CSV escaping. Numeric source times remain numbers, never executable text.
const csvText=value=>'"'+(/^\s*[=+\-@\t\r]/u.test(value)?"'"+value:value).replace(/"/g,'""')+'"';
export function exportInterviewCsv(interview){
  const value=normaliseInterview(interview);
  const header='question_index,label,question,start_seconds,end_seconds,duration_seconds,reviewed,response_notes,observed_evidence,alternative_explanation,follow_up_question';
  const rows=value.questions.map((question,index)=>[
    index+1,csvText(question.label),csvText(question.prompt),question.start??'',question.end??'',
    question.start===null||question.end===null?'':Number((question.end-question.start).toFixed(6)),
    question.completed,...noteFields.map(key=>csvText(question[key]))
  ].join(','));
  return [header,...rows].join('\r\n')+'\r\n';
}
