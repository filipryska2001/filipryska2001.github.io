// Unit tests of the page "Last workout": what was planned, what was done, and when the heart rate cannot be true.
// Made-up data only. Run: node tests/last.test.js
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const el = () => ({ after() {}, append() {}, setAttribute() {}, addEventListener() {} }),
  ctx = vm.createContext({
    console,
    addEventListener() {},
    document: { addEventListener() {}, createElement: el, getElementById: el },
  });
for (const f of [
  'util',
  'plan',
  'charts',
  'coach',
  'gym',
  'detail',
  'goal',
  'advice',
  'body',
  'ready',
  'last',
])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'training', f + '.js'), 'utf8'), ctx, {
    filename: f,
  });
const Last = vm.runInContext('Last', ctx),
  plain = (x) => JSON.parse(JSON.stringify(x)),
  rep = (n, v) => Array(n).fill(v);
const STEPS = [
    '8 min warm-up',
    '5 × 2 min at 5:00 to 5:20 per km',
    '3 min walking between them',
    '5 min cool-down',
  ],
  hard = {
    date: '2026-12-20',
    kind: 'run',
    hard: true,
    title: 'Short intervals',
    min: 35,
    km: 5,
    load: 70,
    steps: STEPS,
    status: 'done',
    doneBy: 'a',
  },
  easy = {
    ...hard,
    hard: false,
    title: 'Easy 5 km',
    min: 32,
    steps: ['5 km with your heart rate between 120 and 141'],
  },
  act = {
    date: '2026-12-20',
    time: '10:00',
    kind: 'run',
    name: 'Run',
    min: 35,
    km: 5,
    hr: 150,
    max: 180,
    load: 70,
    easyMin: 20,
    hardMin: 8,
    src: 'garmin',
  };
const look = (p, a = {}, more) =>
  plain(
    Last.look(new Map(p ? [['p', p]] : []), new Map([['a', { ...act, ...a }]]), more && { a: more }, 'a'),
  );
// Intervals: metres of every repeat, metres of the breaks, and the heart rate at the end of both.
const laps = (reps, rest, up = 175, down = 140) => [
  { kind: 'warmup', s: 340, m: 1000, end: 130 },
  { kind: 'warmup', s: 140, m: 400, end: 130 },
  ...reps.flatMap((m, i) => [
    { kind: 'active', s: 120, m, end: up },
    ...(i < reps.length - 1 ? [{ kind: 'recovery', s: 180, m: rest, end: down }] : []),
  ]),
  { kind: 'cooldown', s: 300, m: 700, end: 140 },
];
const tone = (r, k) => r.checks.find((c) => c.key === k)?.tone;

// As planned: 2 min at 5:10 is 387 m, and breaks of 240 m are walked.
let r = look(hard, {}, { laps: laps(rep(5, 387), 240) });
assert.deepEqual([r.word, r.tone], ['As planned', 'good']);
assert.deepEqual(
  r.checks.map((c) => c.tone),
  rep(6, 'good'),
);
assert.equal(r.reps.length, 5);
assert.deepEqual([r.reps[0].from, r.reps[0].to, r.reps[0].pace], [480, 600, 310]);
// Too fast, one short, jogged breaks, and the heart rate stays up.
r = look(hard, { min: 25 }, { laps: laps([400, 423, 415, 422], 520, 180, 172) });
assert.deepEqual([r.word, r.tone], ['Fast and short', 'fair']);
assert.deepEqual(
  ['reps', 'pace', 'even', 'breaks', 'fall'].map((k) => tone(r, k)),
  ['fair', 'fair', 'good', 'fair', 'poor'],
);
assert.match(r.next, /5:10 per km and walk/);
// Too slow, uneven, and a repeat that was broken off does not count.
assert.equal(look(hard, {}, { laps: laps(rep(5, 340), 240) }).word, 'Slower than plan');
assert.equal(look(hard, {}, { laps: laps([387, 387, 400, 365, 387], 240) }).word, 'Good, but uneven');
const cut = laps(rep(5, 387), 240);
Object.assign(cut.at(-2), { s: 40, m: 130 });
assert.equal(look(hard, {}, { laps: cut }).word, 'Good, a bit short');
// Intervals without laps say so and do not guess.
r = look(hard);
assert.equal(r.checks.find((c) => c.key === 'reps').value, 'Not recorded');

// Easy runs, by the line and, without one, by the minutes in the zones.
r = look(easy, {}, { step: 10, hr: rep(190, 135).join(' '), cms: rep(190, 270).join(' ') });
assert.deepEqual([r.word, r.tone, r.heart.doubt], ['Easy, as planned', 'good', 0]);
assert.deepEqual(
  [look(easy, { easyMin: 1, hardMin: 18 }).word, look(easy, { easyMin: 1, hardMin: 18 }).tone],
  ['Too hard', 'poor'],
);
assert.equal(look(easy, { easyMin: 30, hardMin: 0, km: 3.5 }).word, 'Good, a bit short');
assert.equal(look(easy, { easyMin: 33, hardMin: 0, km: 7 }).word, 'Longer than plan');
// No heart rate, or an estimated one, is never judged.
for (const [a, state] of [
  [{ hr: null, max: null, easyMin: 0, hardMin: 0 }, 'none'],
  [{ note: 'heart rate is an estimate' }, 'estimated'],
]) {
  r = look(easy, a);
  assert.equal(r.heart.state, state);
  assert.deepEqual(
    [r.heart.avg, r.heart.easy, tone(r, 'beats'), r.word],
    [null, null, undefined, 'As planned'],
  );
}

// The watch finds the heart rate again: a leap at the same pace. A leap with a faster pace is real, and so is a slow climb.
const leap = [...rep(60, 130), 140, 158, ...rep(60, 168)];
assert.equal(Last.jump(leap, rep(122, 285), 10), 610);
assert.equal(Last.jump(leap, [...rep(56, 285), ...rep(66, 350)], 10), 0);
assert.equal(
  Last.jump([...rep(60, 130), ...[...Array(30)].map((_, i) => 130 + i), ...rep(30, 160)], rep(120, 285), 10),
  0,
);
assert.equal(Last.jump([90, 120, 150, ...rep(60, 160)], rep(63, 285), 10), 0);
assert.equal(Last.jump([...rep(60, 130), 0, 0, ...rep(60, 168)], [], 10), 0);
r = look(easy, {}, { step: 10, hr: leap.join(' '), cms: rep(122, 285).join(' ') });
assert.deepEqual([r.heart.doubt, r.heart.sureAvg, r.word], [610, 168, 'Too hard']);
// Breaks from before the leap say nothing.
r = look(
  hard,
  {},
  {
    laps: laps(rep(5, 387), 240),
    step: 10,
    hr: [...rep(180, 130), 140, 158, ...rep(60, 168)].join(' '),
    cms: rep(242, 285).join(' '),
  },
);
assert.equal(tone(r, 'fall'), undefined);

// Gym, other trainings, and words that fit the widget.
const gym = {
  ...hard,
  kind: 'gym',
  hard: false,
  title: 'Gym A',
  min: 50,
  steps: ['Back squat 4 × 6, rest 2 min', 'Bench press 3 × 8'],
};
r = look(gym, { kind: 'gym', min: 52, km: null });
assert.deepEqual(
  [r.word, r.km, r.checks.at(-1).value, r.checks.at(-1).tone],
  ['As planned', null, 'Not logged', ''],
);
r = look(
  {
    ...gym,
    sets: [
      { n: 'Back squat', kg: 60, of: 4, reps: [6, 6, 6, 6] },
      { n: 'Bench press', kg: 50, of: 3, reps: [8, 8, 8] },
    ],
  },
  { kind: 'gym', min: 20 },
);
assert.deepEqual([r.checks.at(-1).value, r.word, r.tone], ['7 of 7', 'Much shorter', 'poor']);
r = look(null, { kind: 'cardio', name: 'Indoor rowing', km: null });
assert.deepEqual(
  [r.planned, r.word, r.tone, r.checks.length, r.min.plan, r.title],
  [false, 'Not in the plan', '', 0, null, 'Indoor rowing'],
);
assert.equal(Last.look(new Map(), new Map(), {}, 'x'), null);
const src = fs.readFileSync(path.join(__dirname, '..', 'training', 'last.js'), 'utf8');
for (const w of [
  'Good, a bit short',
  'Good, but uneven',
  'Slower than plan',
  'Longer than plan',
  'Not in the plan',
  'Easy, as planned',
])
  assert.ok(src.includes(`'${w}'`) && w.length <= 18, w);
// Newest first, nothing tiny, nothing from tomorrow.
assert.deepEqual(
  plain(
    Last.order(
      new Map([
        ['x', { date: '2026-12-01', min: 30 }],
        ['y', { date: '2026-12-03', min: 30 }],
        ['z', { date: '2026-12-04', min: 2 }],
        ['w', { date: '2026-12-09', min: 30 }],
      ]),
      '2026-12-05',
    ),
  ),
  ['y', 'x'],
);
console.log('all good');
