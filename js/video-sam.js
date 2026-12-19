// A silent, scripted exercise. Times belong to the script, not inferred behaviour.
// A single cue sheet drives the visible text, transcript and question markers.
const cues = [
  [0,  'Background', 'Sam leads a team of eight.', 'For three months, Sam has arrived early for every session.'],
  [5,  'Today', 'Sam arrives ten minutes late and sits nearer the door.'],
  [9,  'Coach', 'How’s the team doing?'],
  [12, 'Sam', 'We’ve covered Friday’s shifts. Two of us are training the new starters.'],
  [18, 'Coach', 'How’s last week’s restructure going?'],
  [22, 'Scene', 'Sam laughs.'],
  [24, 'Sam', 'It’s fine, honestly.'],
  [27, 'Scene', 'Sam checks the phone.'],
  [30, 'Coach', 'What changes in your own role?'],
  [33, 'Scene', 'Two seconds pass in silence.'],
  [35, 'Sam', 'Not sure.'],
  [37, 'Coach', 'And your hours?'],
  [40, 'Sam', 'Same.'],
  [42, 'Scene', 'Sam checks the phone again.']
];
export const samDuration = 45;

const stamp = seconds => '00:' + String(seconds).padStart(2, '0');
const script = cues.map(([start, speaker, text, detail], i) => {
  const end = cues[i + 1]?.[0] ?? samDuration;
  const dialogue = speaker === 'Coach' || speaker === 'Sam';
  const line = dialogue ? '“' + text + '”' : text;
  const range = stamp(start) + ' – ' + stamp(end);
  return { start, end, speaker, line, detail, dialogue, range,
    transcript: [range, speaker, line, detail].filter(Boolean).join(' ') };
});
const cueAt = time => script.find(cue => time < cue.end) ?? script[script.length - 1];
export const samCue = time => cueAt(time).transcript;

export const samQuestions = cues.flatMap(([, speaker, text], i) =>
  speaker === 'Coach' ? [{ time: script[i].end, label: text }] : []);

export const samContext = [
  'Sam • Fictional coaching exercise. Silent, timed transcript. The images are text slides. Only the script describes what happened.',
  ...script.map(cue => cue.transcript)
].join('\n');

export const samReview = [
  'Worked example • Sam',
  'What changed?',
  'Sam usually arrives early. Today Sam arrives ten minutes late and sits nearer the door (00:05). Sam gives detail about the team (00:12), then answers questions about the role and hours in just one or two words (00:35 and 00:40).',
  'What happened together?',
  'The question about the restructure ends at 00:22. Sam laughs, says “It’s fine, honestly” and checks the phone at 00:27. Sam checks it again at 00:42. A separate two-second silence follows the question about Sam’s own role at 00:33.',
  'What else could explain it?',
  'Sam might be waiting for a message about a delay unrelated to work. Or Sam might know the team’s arrangements but have little information about the role. Both explanations need checking.',
  'What can’t we tell?',
  'Only arrival time has a three-month baseline. We don’t know what was on the phone, why Sam laughed or how Sam usually answers these questions. Nothing here establishes deception or motive.',
  'A question to try',
  '“What’s the last week been like for you?”'
].join('\n\n');

const sans = 'Arial, sans-serif';
const serif = 'Georgia, "Times New Roman", serif';

// Measure with the device’s fonts so the same slide works in the player and JPEG previews.
function linesFor(ctx, text, size, font, maxLines) {
  for (;; size -= 2) {
    ctx.font = font(size);
    const lines = [''];
    for (const word of text.split(' ')) {
      const last = lines.length - 1;
      const next = (lines[last] + ' ' + word).trim();
      if (ctx.measureText(next).width <= 818) lines[last] = next;
      else lines.push(word);
    }
    if (lines.length <= maxLines || size <= 32) return { lines, height: size * 1.19 };
  }
}

export function drawSam(ctx, time) {
  const cue = cueAt(time);
  const accent = cue.speaker === 'Sam' ? '#f5c46c' : cue.dialogue ? '#74e2ef' : '#a9c7e1';
  ctx.save();
  ctx.scale(ctx.canvas.width / 960, ctx.canvas.height / 540);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const glow = ctx.createRadialGradient(900, 530, 20, 900, 530, 750);
  glow.addColorStop(0, '#103854');
  glow.addColorStop(1, '#071525');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 960, 540);

  // An abstract page motif, static so a paused or exported frame reads identically.
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#66d6ed38';
  for (let i = 0; i < 15; i++) {
    ctx.beginPath();
    ctx.moveTo(95 + i * 19, 563);
    ctx.bezierCurveTo(420, 356 + i * 13, 760, 692, 1000, 272 + i * 14);
    ctx.stroke();
  }

  ctx.fillStyle = '#72deee';
  ctx.font = '700 24px ' + sans;
  ctx.fillText('SAM', 68, 62);
  ctx.fillStyle = '#a9bfd3';
  ctx.font = '500 23px ' + sans;
  ctx.fillText('/   FICTIONAL CASE', 143, 62);
  ctx.font = '500 23px ui-monospace, monospace';
  ctx.textAlign = 'right';
  ctx.fillText(cue.range, 892, 62);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#28425a';
  ctx.fillRect(68, 102, 824, 2);

  ctx.fillStyle = accent;
  ctx.fillRect(68, 163, 36, 4);
  ctx.font = '700 26px ' + sans;
  ctx.fillText(cue.speaker.toUpperCase(), 120, 165);

  ctx.fillStyle = '#f4f8fd';
  const body = cue.dialogue
    ? linesFor(ctx, cue.line, 70, size => '400 ' + size + 'px ' + serif, 3)
    : linesFor(ctx, cue.line, 54, size => '600 ' + size + 'px ' + sans, cue.detail ? 1 : 3);
  body.lines.forEach((line, i) => ctx.fillText(line, 68, 248 + i * body.height));
  if (cue.detail) {
    ctx.fillStyle = '#bfcee1';
    const note = linesFor(ctx, cue.detail, 38, size => '400 ' + size + 'px ' + sans, 2);
    note.lines.forEach((line, i) => ctx.fillText(line, 68, 330 + i * note.height));
  }
  ctx.restore();
}
