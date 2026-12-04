(function(root){
 'use strict';
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fresh=()=>({schema:1,people:[],reviews:[],learning:{name:'',completed:{},attempts:[]},audit:[],created:new Date().toISOString()});
 function grade(questions,answers){if(!Array.isArray(questions)||!questions.length)return{correct:0,total:0,percent:0,passed:false};const correct=questions.filter((q,i)=>(typeof answers[i]==='number'||typeof answers[i]==='string')&&String(answers[i]).trim()!==''&&Number(answers[i])===q[2]).length;const percent=Math.round(correct/questions.length*100);return{correct,total:questions.length,percent,passed:percent>=80};}
 function checklistStats(review,sections){const qs=sections.filter(s=>s.part==='core'||review.enhanced).flatMap(s=>s.questions);let reviewed=0,met=0,action=0,na=0,incomplete=0;for(const q of qs){const a=review.answers[q.id]||{};if(a.status&&a.status!=='unassessed')reviewed++;if(a.status==='met')met++;if(a.status==='action')action++;if(a.status==='na')na++;if(a.status&&a.status!=='unassessed'&&(!a.note?.trim()||(a.status==='action'&&(!a.owner?.trim()||!a.due))))incomplete++;}return{total:qs.length,reviewed,met,action,na,incomplete,percent:qs.length?Math.round(reviewed/qs.length*100):0};}
 function validateImport(value){
  const object=x=>x&&typeof x==='object'&&!Array.isArray(x),safeId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(x),strings=x=>object(x)&&Object.values(x).every(v=>typeof v==='string'&&v.length<50000);
  const types=['profile','plan','log','observation','review','coaching','assessment'];
  if(!object(value)||value.schema!==1||!Array.isArray(value.people)||!Array.isArray(value.reviews)||!object(value.learning)||!Array.isArray(value.learning.attempts)||!object(value.learning.completed)||!Array.isArray(value.audit))throw Error('This is not a supported BIL Active Support export.');
  if(value.people.length>1000||value.reviews.length>1000)throw Error('This export is too large for the evaluation workspace.');
  const ids=new Set();for(const p of value.people){if(!object(p)||!safeId(p.id)||ids.has(p.id)||typeof p.reference!=='string'||!object(p.records))throw Error('A person record is invalid or duplicated.');ids.add(p.id);for(const [type,entries] of Object.entries(p.records)){if(!types.includes(type)||!Array.isArray(entries)||entries.some(r=>!object(r)||!safeId(r.id)||typeof r.saved!=='string'||!strings(r.values)))throw Error('A support entry is invalid.');}}
  for(const r of value.reviews){if(!object(r)||!safeId(r.id)||ids.has(r.id)||typeof r.title!=='string'||!object(r.answers)||typeof r.enhanced!=='boolean')throw Error('An environment review is invalid.');ids.add(r.id);for(const [key,a] of Object.entries(r.answers)){if(!safeId(key)||!strings(a)||!['met','action','na','unassessed'].includes(a.status))throw Error('An environment response is invalid.');}}
  if(value.learning.attempts.some(a=>!object(a)||typeof a.at!=='string'||!Number.isFinite(a.percent)||a.percent<0||a.percent>100||typeof a.passed!=='boolean'||!Number.isInteger(a.correct)||!Number.isInteger(a.total)))throw Error('An assessment result is invalid.');
  return value;
 }
 function metrics(data){const records=data.people.flatMap(p=>Object.values(p.records||{}).flat());return{people:data.people.length,records:records.length,lessons:Object.keys(data.learning.completed).length,reviews:data.reviews.length};}
 const api={esc,fresh,grade,checklistStats,validateImport,metrics};root.BILActiveCore=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
