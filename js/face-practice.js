// Observation exercises use only authored motion. Live measurements never set a score.
export const names = {
  press:'Lip press', raise:'Brow raise', knit:'Brow draw', blink:'Blink',
  jaw:'Jaw drop', smile:'Mouth corners lift'
};
export const preview = [
  {id:'press', cue:'Watch the lips press together. They look thinner and flatter, then return to their resting shape.',
   scene:'Sam pauses after you mention Friday’s deadline. “Should be fine.”',
   ask:'How does Friday fit with your plans?', assume:'What’s worrying you about Friday?',
   why:'“Worrying” puts a feeling into the question. Sam has paused. Give Sam space to say what Friday means to them.'},
  {id:'raise', cue:'Compare the space between the brows and the upper eyelids. Both brows move upwards and settle back down.',
   scene:'You suggest changing the meeting time. Lee says, “Eight o’clock?”',
   ask:'What time would work for you?', assume:'Why is eight too early for you?',
   why:'Lee repeated the time. They may simply be checking what they heard. Ask about their preference.'}
];

export function hasCompleteSet(extra) {
  const ids = new Set(preview.map(d => d.id));
  if (!Array.isArray(extra) || extra.length !== 4) return false;
  for (const d of extra) {
    if (!d || !Object.hasOwn(names,d.id) || ids.has(d.id)) return false;
    if (!['cue','scene','ask','assume','why'].every(key => typeof d[key] === 'string' && d[key].trim())) return false;
    ids.add(d.id);
  }
  return true;
}

export function shuffle(items, random = Math.random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i+1));
    [copy[i],copy[j]] = [copy[j],copy[i]];
  }
  return copy;
}

export function roundFor(drill, random = Math.random) {
  const others = shuffle(Object.keys(names).filter(id => id !== drill.id), random);
  return {drill, moves:shuffle([drill.id,...others.slice(0,2)], random),
    questions:shuffle(['ask','assume'], random)};
}

export function result(round, move, question) {
  if (!round.moves.includes(move) || !round.questions.includes(question)) return null;
  return {id:round.drill.id, observed:move === round.drill.id, neutral:question === 'ask'};
}

// Each four-second teaching clip starts and ends at rest. A blink is much shorter.
export function movement(id, seconds) {
  const half = id === 'blink' ? .18 : 1.28;
  const rest = id === 'blink' ? .025 : .45;
  const x = Math.max(0, Math.min(1, (half - Math.abs(seconds - 2)) / (half - rest)));
  return x*x*(3-2*x);
}
