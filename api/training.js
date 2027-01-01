import {authenticate} from './_auth.js';

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Use GET.'})}
 const access=await authenticate(req);
 if(access.error)return res.status(access.status).json({error:access.error});
 if(access.mode!=='authenticated'||!access.profile?.id||access.tier==='demo')
   return res.status(403).json({error:'An active full Suite account is required.'});
 if(req.query?.module==='face') return res.status(200).json({drills:faceDrills});
 return res.status(200).json({patterns,cases,endings});
}

const rows=`Sam|The handover|I can run the briefing.|Friday morning|a written summary|the client call|the rota|asking Jo to cover
Leah|A new client|I’d like to get started.|a March start|the deposit|weekly calls|the contract|sharing a draft
Tom|One more round|I’m ready for the next session.|training tonight|a different trainer|sparring|the early start|bringing a partner
Noor|Project review|The design looks good.|a public launch|the new colours|another review|the budget|showing the prototype
Kit|The interview|I’d love to join your team.|weekend shifts|the travel|the trial day|salary|meeting the team
Ella|Dinner plans|I’d like to cook tonight.|eating at six|the shopping list|inviting friends|the menu|trying a new recipe
Finn|The late delivery|I can sort the order.|a partial refund|a replacement|the delivery slot|the return label|calling the supplier
Asha|First presentation|I have some ideas to share.|opening the meeting|the slide deck|taking questions|the recording|presenting in pairs
Ben|A change of plan|I usually take that route.|a later train|the extra stop|driving instead|the fare|meeting halfway
Rae|A team decision|I’ve read the proposal.|a vote today|the deadline|the staffing plan|the cost|asking the wider team
Lee|Coaching goals|I want a fresh challenge.|a weekly target|the journal|a group session|the time commitment|starting small
Mia|The workshop|I’ll help with the event.|the introduction|the venue|a bigger audience|the equipment|a rehearsal
Dev|The renewal|I like working with you.|another year|the new price|monthly reports|the notice period|a shorter agreement
Alex|The shared flat|I’m happy to do my share.|Sunday cleaning|the bills|having guests|the kitchen|making a rota
Zoe|The school fair|I can volunteer.|the first shift|handling cash|the busy stall|closing time|working with a friend
Jay|Practice feedback|I’d like to hear your thoughts.|feedback today|the written notes|a video review|the group discussion|choosing one change
Chris|The team trip|I’d like to come along.|staying overnight|the room share|travelling together|the itinerary|joining for lunch
Tess|The new system|I’ve tried the software.|switching tomorrow|the training guide|the demo|the login process|testing it in pairs
Drew|A quiet weekend|I’d love to see everyone.|a big gathering|the location|Saturday afternoon|the journey home|a shorter visit
Robin|A fresh start|I’m looking for a new role.|a second interview|the commute|the induction|the start date|a call with the manager`.split('\n').map(r=>r.split('|'));
const patterns=[
 ['Timing','pauses before replying','a pause','speaks over the question','They have decided to say no','They might be checking their availability or considering how to reply.','What would you like to consider about','Let me think.'],
 ['Attention','looks down at the notes','a glance at the notes','closes the notebook','They disagree with the proposal','They could be finding a detail or recalling an earlier point.','What stands out to you about','Can we go over that?'],
 ['Wording','uses “we” in the reply','a change of pronoun','names another person','Someone else makes every decision','They might be including colleagues or simply using a familiar expression.','Who, if anyone, would you like to ask about','We could look at that.'],
 ['Specificity','asks for a precise detail','a request for detail','rejects the suggestion','They distrust the speaker','They may be clarifying scope or working out a practical next step.','What would be useful to know about','What exactly would that involve?'],
 ['Choice','offers a condition','a conditional reply','agrees without qualification','They are trying to avoid responsibility','They may want flexibility or a chance to try the idea first.','What would make it easier to decide about','If we can try it first, perhaps.']
];
const endings=["I\u2019ve never run this briefing before. I wanted to know who would be there.", "I\u2019m fitting this around another project. I haven\u2019t agreed a date with them yet.", "I want to keep training, but I\u2019m trying to make it fit around a new shift.", "I\u2019d like to show the team what\u2019s changed before they see the final design.", "I\u2019m comparing two roles. I need a clearer picture of an ordinary week.", "I want to make something everyone can eat. I still need to check with one guest.", "I\u2019m looking at two orders with similar numbers. I want to check which one we mean.", "I know the material. I\u2019m still working out how to involve people joining remotely.", "I need to pick someone up on the way. I\u2019m trying to make both journeys work.", "Someone on the team hasn\u2019t seen the latest version. I want them to have a say.", "I\u2019m trying to choose something I can keep doing once the first week is over.", "We\u2019ve got more people coming than I expected. I want everyone to be able to take part.", "I need to show the team what they\u2019d get for the next payment.", "I\u2019m away every other weekend. I\u2019d like to do my share on a weekday.", "This is my first time helping at the fair. I don\u2019t know how it usually runs.", "I want one thing to practise before I hear all the other suggestions.", "I need to be home that evening. I\u2019d still like to be part of the day.", "I can use the basics. What I need now is a chance to try a real task.", "I want to catch up with everyone and have some quiet time too.", "I\u2019m working out how much notice to give in my current job."];
const replies=`I need to check my diary.|Is there a template?|We could call after lunch.|Which shift do you mean?|If Jo is free, that could work.
March could work.|How much is that again?|We prefer mornings.|When would I sign?|Only if I can revise it.
Tonight might work.|Who did you have in mind?|We usually start slowly.|How early exactly?|If Pat can make it, yes.
I’d like a moment.|Can I see the sample?|We might have time.|Which costs are included?|If it stays in the team, yes.
Weekends are possible.|Is that every week?|We can work around it.|What is the starting rate?|If they have time, I’d love to.
I could start at five.|Did we include everything?|We could invite two people.|Which dishes were you thinking of?|If you help me shop, yes.
I’ll check the amount.|Is it the same model?|We can arrange that.|Where should I send it?|Only if the order is still open.
I could do that.|Is this the latest version?|We could split the questions.|Who will see it?|If we can practise together, yes.
I’ll need to check.|Is it on the same route?|We could take the car.|How much extra would it cost?|If there’s a direct train, yes.
Today might be possible.|Which date is that?|We should think it through.|Does that include training?|If there’s time for replies, yes.
I could try that.|What should I put in it?|We might enjoy that.|How many hours a week?|If I can build up gradually.
I could open the session.|Is this the same room?|We could adapt it.|How many microphones are there?|If the room is free, yes.
Another year could work.|Is that per month?|We could do that.|How many weeks would we need to give?|If we can renew it later.
I might manage Sundays.|Did those go up?|We could agree some dates.|Which jobs need doing?|If we can swap days, yes.
I could start early.|Is there a float?|We could share the shift.|What time do we pack up?|If they can sign up too.
I might have time today.|Are these for me to keep?|We could try that.|Who would be in the room?|If I get to pick it.
I could stay over.|How many beds are there?|We could take the train.|What time does the session finish?|If I can get back by four.
I could try tomorrow.|Is there a quick version?|We could attend that.|Do I need a separate account?|If we can take turns.
That might be fun.|Is there a bus stop nearby?|We have a few hours free.|When is the last train?|If we can leave after lunch.
I could come back.|Is it the same site?|We could plan for that.|Which week in May?|If you can send a time.`.split('\n').map(l=>l.split('|'));
const cases=Array.from({length:100},(_,id)=>{
 const n=id%20,k=(Math.floor(id/20)+n)%5,[name,title,first,...topics]=rows[n],topic=topics[k],pat=patterns[k];
 return {id,name,title,first,topic,pat,k,ask:'How do you feel about '+topic+'?',last:replies[n][k],q:pat[6]+' '+topic+'?'}
});

// Additional practice scenes share the Training Centre's active-account check.
// The two introductory scenes ship with the public preview.
const faceDrills = [
 {id:'knit', cue:'Follow the inner ends of the eyebrows. They draw together and dip towards the bridge of the nose.',
  scene:'Jo looks at the revised rota. “That’s a change.”',
  ask:'What stands out to you on this rota?', assume:'What’s bothering you about this rota?',
  why:'“Bothering” assumes Jo objects. Let Jo describe the change first.'},
 {id:'blink', cue:'Watch the gap between the lids close and reopen in both eyes. Replay at quarter speed to catch the brief closure.',
  scene:'Alex blinks as a new slide appears. “Can we go back a page?”',
  ask:'What would you like to go over?', assume:'Which part confused you?',
  why:'Alex asked to go back. They might simply want to copy a figure. A blink alone tells us very little.'},
 {id:'jaw', cue:'Track the chin as the mouth opens. It drops away from the nose, then returns to its starting position.',
  scene:'You quote a fee. Ellis opens their mouth, then says, “Right.”',
  ask:'How does that fit with what you had in mind?', assume:'How far over budget is that?',
  why:'No budget has been stated. Ellis could be about to speak or taking a breath.'},
 {id:'smile', cue:'Compare both corners of the mouth with the centre. They travel upwards and outwards as the cheeks lift.',
  scene:'You suggest presenting together. Pat says, “We could do that.”',
  ask:'How would you like to handle the presentation?', assume:'Which part are you excited to present?',
  why:'A lift at the corners of the mouth leaves Pat’s preference open. Check before assigning a role.'}
];
