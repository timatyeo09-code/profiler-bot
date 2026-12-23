export const lenses=[
 {id:'baseline',name:'Baseline',colour:'#b095ff',about:'What did you observe earlier in a similar situation? Record the comparison before interpreting a change.'},
 {id:'behaviour',name:'Behaviour',colour:'#55c4ff',about:'Log the sequence of actions. Use what a camera or microphone could capture.'},
 {id:'language',name:'Language',colour:'#66dcb1',about:'Keep exact words separate from your paraphrase. Which phrase needs clarifying?'},
 {id:'needs',name:'Needs & values',colour:'#f5bd62',about:'What matters to the person in their own words? What decision, if any, have they actually made?'},
 {id:'counter',name:'Counter-read',colour:'#f18fb3',about:'What else fits the same observations? Include your first impression so you can challenge it.'},
 {id:'question',name:'Questions',colour:'#6bd6df',about:'What do you still need to know? Prepare a neutral opening question and a follow-up.'}
]
export const fields=[
 ['context','Context','Where, when and who was present? Use aliases.'],
 ['baseline','Baseline','What happened earlier in a comparable situation?'],
 ['trigger','Immediately before','What was said or changed just beforehand?'],
 ['observations','Observations or transcript','What did you see or hear? Paste notes or a transcript here.'],
 ['words','Exact words','Record the person’s words, if known.'],
 ['aim','Conversation goal','What do you want to clarify?'],
 ['impression','Your initial read','Optional. What might you be assuming?'],
 ['update','What happened next','Record what you asked and what you heard back.']
] as const
export type FKey=typeof fields[number][0]
export type CaseInput=Record<FKey,string>&{title:string,focus:string,practice:string}
export const sections=[
 ['observed','What changed'],['language','Language to clarify'],['needs','Needs, values & decisions'],['read','The read'],['counter','The counter-read'],['missing','What would change the read?'],['question','Your next question'],['follow','Follow-up'],['plan','Next session']
] as const
export type Section=typeof sections[number][0]
export type Report=Record<Section,string>
export type Review={at:number,model:string,tokens:number,report:Report,source:CaseInput}
export type FileRecord={id:string,updated:number,input:CaseInput,history:Review[],conclusion:string,next:string,reviewed:boolean}
export type CaseRow={id:string,updated:number,title:string,focus:string,practice:string,status:string,count:number}
export const emptyInput:CaseInput={title:'',focus:'full',practice:'',context:'',baseline:'',trigger:'',observations:'',words:'',aim:'',impression:'',update:''}
export const focusName=(id:string)=>lenses.find(l=>l.id===id)?.name||'Full review'
export const changed=(entry:FileRecord)=>!entry.history[0]||Object.keys(emptyInput).some(key=>key!=='title'&&entry.input[key as keyof CaseInput]!==entry.history[0].source[key as keyof CaseInput])
export const caseStatus=(c:FileRecord)=>c.reviewed?'Reviewed':!c.history.length?'Draft':changed(c)?'Notes updated':'In review'
export const asRow=(c:FileRecord):CaseRow=>({id:c.id,updated:c.updated,title:c.input.title,practice:c.input.practice,focus:c.input.focus,count:c.history.length,status:caseStatus(c)})
export const formatTime=(time:number)=>new Date(time).toLocaleString('en-GB',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})
export function renderRecord(c:FileRecord){
 const r=c.history[0]
 return ['BIL • Behavioural profiling',c.input.title,c.input.practice?'Fictional practice case':'Fictional practice notes',caseStatus(c),'',
 ...fields.filter(([id])=>c.input[id]).map(([id,title])=>title+'\n'+c.input[id]+'\n'),
 ...(r?['AI review · '+formatTime(r.at),changed(c)?'These notes changed after this review. Recheck the original material.':'',...sections.map(([id,name])=>name+'\n'+(id==='question'?questionCheck(r).question:r.report[id])+'\n')]:[]),
 ...(r?questionCheck(r).issues.map(x=>'Wording check · '+x):[]),'My review',c.conclusion||'Pending','', 'My next question',c.next||(r&&questionCheck(r).question)||'To decide','','Working hypotheses only. Check interpretations in conversation.'].join('\n')
}

// A deterministic second check. It inspects wording in the review, never the person.
export function questionCheck(review:Review){
 const {report,source}=review
 const normal=(s:string)=>s.toLowerCase().replace(/[“”‘’"'.?!,;:]/g,'').replace(/\s+/g,' ').trim()
 const words=normal(source.words)
 const raw=[source.observations,source.words,source.update].map(normal).join(' ')
 const proposed=report.question
 const issues:string[]=[]
 const ambiguous=words.match(/\b(which one|that one|this one|the other one|that part|the usual|the first one|the next one)\b/i)?.[0]
 const gender=/\b(he|him|his|she|her|hers)\b/i
 if(gender.test(Object.values(report).join(' '))&&!gender.test(Object.values(source).join(' ')))issues.push('The review adds a gendered pronoun that does not appear in the notes.')
 const premise=/\b(what (?:made|makes|caused) you|why (?:did|were|are|do) you|made you feel|your (?:anxiety|hesitation|reluctance|frustration)|you (?:were|are|seem|felt|became) (?:unsure|uncertain|upset|worried|nervous|reluctant|angry|anxious|stressed|uncomfortable|defensive))\b/i
 const phrases=Array.from(proposed.matchAll(/[“"]([^"”\n]{2,120})[”"]/g),m=>normal(m[1]))
 const quoteMismatch=phrases.some(p=>p&&!raw.includes(p))
 const changedReferent=ambiguous==='which one'&&/\bwhich (?!one\b)[a-z]+/i.test(proposed)
 if(quoteMismatch||changedReferent)issues.push('The suggested question changes the speaker’s wording. Clarify the reference first.')
 if(premise.test(proposed))issues.push('The question may assume a cause or a feeling. Ask for clarification first.')
 const clarify=ambiguous&&!source.update.trim()
 const revise=clarify||quoteMismatch||changedReferent||premise.test(proposed)
 const question=clarify?'When you say “'+ambiguous+'”, what are you referring to?':revise?'What would you like me to understand about that?':proposed
 return {issues,question,adjusted:normal(question)!==normal(proposed)}
}
