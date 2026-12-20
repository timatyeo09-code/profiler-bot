import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMoments, findLivePauses, wordKind} from '../js/live-events.js';
import {demoSignals,distributeWords} from '../js/studio.js';
import {repeatedPhrases} from '../js/studio-speech.js';

const samples = (levels,start=0) => levels.map((level,i)=>({time:start+i/20,level,hz:null}));
const sound = [.1,.2,.08], gap=Array(12).fill(.001);
test('Live quiet intervals require sound on both sides, including after the final quiet sample',()=>{
  assert.deepEqual(findLivePauses(samples([...sound,...gap,...sound])),[{start:.15,end:.75}]);
  for(const levels of [gap,[...gap,...sound],[...sound,...gap],[...sound,...gap,.12],
    [.1,...gap,...sound],[...sound,0,0,...sound]]) {
    assert.deepEqual(findLivePauses(samples(levels)),[]);
  }
});
test('A dropped or corrupt audio sample interrupts a quiet interval',()=>{
  const points=samples([...sound,...gap,...sound]);
  const extra=samples([...gap,...sound],4);
  assert.deepEqual(findLivePauses([...points.slice(0,14),...extra]),[]);
  for (const level of [undefined,NaN,Infinity,-.1]) {
    assert.deepEqual(findLivePauses(points.map((p,i)=>i===7?{...p,level}:p)),[]);
  }
});
test('The guided walkthrough matches the correct quote to the nearest facial mark',()=>{
  const source=demoSignals();
  const marks=[{time:11,label:'Eye opening reduced'},{time:6,label:'Mouth opening changed'}];
  const moments=buildMoments({...source,repeats:repeatedPhrases(source.words),median:148,marks});
  const [mouth,eyes]=moments;
  assert.equal(mouth.kind,'combined');
  assert.equal(mouth.time,6);
  assert.equal(mouth.quote,'I’ll try.');
  assert.match(mouth.detail,/“I’ll try” ×2.*1.7 s quiet.*Hz.*Approximate/);
  assert.equal(eyes.time,11);
  assert.equal(eyes.quote,'make it work.');
  assert.match(eyes.detail,/1.3 s quiet/);
  assert.ok(!eyes.detail.includes('×2'));
  assert.match(eyes.question,/“make it work”/);
  assert.equal(moments.filter(m=>m.detail.includes('×2')).length,1);
  assert.equal(marks[0].time,11);
});
test('Filler, qualifier and exact phrase matches leave intervening words unmarked',()=>{
  const words=distributeWords('I’ll try. Umm, maybe see this. I’ll try!',0,5);
  const repeats=repeatedPhrases(words);
  assert.deepEqual(words.map(w=>wordKind(w,words,repeats)),[
    'repeat','repeat','filler','qualifier','','','repeat','repeat'
  ]);
  assert.equal(wordKind(null),'');
});
test('Pitch changes require a sustained run relative to a supported reference',()=>{
  const build=hz=>buildMoments({points:hz.map((h,i)=>({time:i/20,hz:h,level:.2})),median:150});
  const normal=Array(20).fill(150);
  for(const values of [[210],Array(8).fill(300),[210,210,210,null,210,210,210]]) {
    assert.deepEqual(build([...normal,...values]),[]);
  }
  assert.deepEqual(build(Array(20).fill(215)),[]);
  const notes=build([...normal,...Array(60).fill(110)]);
  assert.equal(notes.length,1);
  assert.equal(notes[0].kind,'pitch');
  assert.match(notes[0].detail,/110 Hz vs 150 Hz/);
});
test('Manual observations and isolated face changes stay distinct from speech cues',()=>{
  const marks=[{time:3,label:'Picked up a cup',origin:'manual'},{time:6,kind:'eye-reduction'}];
  const words=distributeWords('Maybe next week.',10,11);
  const result=buildMoments({marks,words});
  assert.deepEqual(result.map(m=>m.kind),['mark','face','qualifier']);
  assert.equal(result[0].detail,'Picked up a cup');
  assert.equal(result[1].quote,'');
  assert.match(result[2].question,/options/);
  assert.deepEqual(buildMoments({marks:[null,{time:-1}],words:[null],pauses:[{},null]}),[]);
});
test('A burst of filler words does not create a prompt per word',()=>{
  const words=distributeWords('um er um err uh erm um uh',0,1);
  const result=buildMoments({words});
  assert.equal(result.length,1);
  assert.equal(result[0].kind,'filler');
});
