// Unit tests of the tiredness estimate and the coach views' rules, with made-up data. Run: node tests/body.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const ctx = vm.createContext({ console, addEventListener() {}, document: { addEventListener() {} } });
const el = () => ({ after() {}, append() {}, setAttribute() {}, addEventListener() {} });
Object.assign(ctx.document, { createElement: el, getElementById: el });
for (const f of ['util', 'plan', 'charts', 'coach', 'gym', 'detail', 'goal', 'advice', 'body', 'ready'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../training', f + '.js'), 'utf8'), ctx, {
    filename: f,
  });
const Body = vm.runInContext('Body', ctx);
const plain = (x) => JSON.parse(JSON.stringify(x));
// March 2030: the 4th is a Monday.
const d = (n) => '2030-03-' + String(n).padStart(2, '0');
const at = (n, h = 20) => new Date(2030, 2, n, h).getTime();
const NOW = at(4, 12);
const M = (o) => new Map(Object.entries(o));
const gym = (n, o) => ({
  date: d(n),
  kind: 'gym',
  title: 'Gym A',
  min: 50,
  hard: false,
  status: 'planned',
  steps: ['Back squat 4 × 6, rest 2 min', 'Bench press 3 × 8'],
  ...o,
});
const run = (n, o) => ({
  id: 'g' + n,
  date: d(n),
  time: '10:00',
  kind: 'run',
  name: 'Run',
  min: 30,
  km: 5,
  hr: 150,
  max: 170,
  easyMin: 10,
  hardMin: 10,
  src: 'garmin',
  ...o,
});

test('nothing done is fresh', () => {
  const F = Body.tired(Body.loads(M({}), M({}), NOW), NOW);
  assert.ok(Body.PARTS.every((m) => F[m] === 0));
});
test('a run tires the calves most and fades by half in a day', () => {
  const L = Body.loads(M({}), M({ a: run(4) }), NOW);
  const F = Body.tired(L, NOW);
  assert.ok(F.Calves > F.Quads && F.Quads > F.Core && F.Chest === 0);
  const pts = (t) => -Math.log(1 - Body.tired(L, t).Calves / 100);
  assert.ok(Math.abs(pts(NOW + 864e5) / pts(NOW) - 0.5) < 0.03);
});
test('hard minutes tire more than easy ones', () => {
  const f = (o) => Body.tired(Body.loads(M({}), M({ a: run(4, o) }), NOW), NOW).Calves;
  assert.ok(f({ easyMin: 0, hardMin: 25 }) > f({ easyMin: 25, hardMin: 0 }));
});
test('gym counts by sets, and logged sets win over the plan', () => {
  const p = Body.lifted(gym(4));
  assert.equal(p.Quads, 40);
  assert.equal(p.Chest, 30);
  const own = Body.lifted(gym(4, { sets: [{ n: 'Back squat', kg: 60, reps: [6, 6] }] }));
  assert.deepEqual(plain(own), { Quads: 20, Glutes: 14, 'Lower back': 8, Core: 4 });
});
test('a line that tells you to skip something is not an exercise', () => {
  assert.equal(Body.lifted({ steps: ['Skip squats 3 × 8 when your legs hurt'] }), null);
});
test('narrow names come before wide ones', () => {
  assert.ok(Body.lifted({ steps: ['Romanian deadlift 1 × 8'] }).Hamstrings === 10);
  assert.ok(Body.lifted({ steps: ['Calf raise 1 × 8'] }).Calves === 10);
  assert.ok(!Body.lifted({ steps: ['Barbell row 1 × 8'] }).Quads);
});
test('missed and skipped sessions do not tire, planned ones do later', () => {
  const plan = M({ a: gym(3), b: gym(4, { status: 'skipped' }), c: gym(5) });
  const L = Body.loads(plan, M({}), NOW);
  assert.deepEqual(plain(L.map((x) => x.id)), ['c']);
  assert.equal(Body.tired(L, NOW).Quads, 0);
  assert.ok(Body.tired(L, at(5)).Quads > 40);
});
test('a gym session outside the plan counts as an average one', () => {
  const a = { id: 'x', date: d(4), time: '09:00', kind: 'gym', name: 'Gym', min: 55, src: 'garmin' };
  assert.ok(Body.tired(Body.loads(M({}), M({ a }), NOW), NOW).Chest > 25);
});
test('a good night speeds recovery up a little, a bad one slows it down a little', () => {
  const nights = (h, s) =>
    [...Array(20)].map((_, i) => ({
      d: i < 16 ? '2030-02-' + String(i + 13).padStart(2, '0') : d(i - 15),
      h: i > 15 ? h : 7.5,
      s: i > 15 ? s : 80,
    }));
  const f = (series) => Body.tired(Body.loads(M({}), M({ a: run(2) }), NOW, series), NOW).Calves;
  const usual = f(undefined),
    good = f({ nights: nights(10, 98) }),
    bad = f({ nights: nights(3, 30) });
  assert.ok(good < usual && usual < bad, [good, usual, bad].join());
  assert.ok(bad - good <= 12, 'the effect stays small');
  assert.equal(f({}), usual);
  for (const v of Object.values(Body.pace({ nights: nights(1, 1) }, NOW))) assert.ok(v >= 0.9 && v <= 1.1);
});
test('ready is 0 for a fresh part and grows with the load', () => {
  const L = Body.loads(M({}), M({ a: run(4, { hardMin: 28, easyMin: 0 }) }), NOW);
  assert.equal(Body.ready(L, NOW, 'Chest'), 0);
  assert.ok(Body.ready(L, NOW, 'Calves') > 10);
});
test('heavy leg days in a row get a tip that makes the row shorter', () => {
  const steps = ['Back squat 6 × 6', 'Romanian deadlift 4 × 8', 'Split squat 3 × 8'];
  const plan = M({ a: gym(5, { steps }), b: gym(6, { steps }), c: gym(7, { steps }) });
  const row = Body.streak(Body.loads(plan, M({}), NOW), NOW);
  assert.ok(row.days.length >= 3);
  const fix = Body.relief(plan, M({}), NOW, row);
  assert.ok(fix && fix.s < row.days.length);
  assert.equal(Body.streak(Body.loads(M({ a: gym(5) }), M({}), NOW), NOW), null);
});
test('of two sessions that help as much, the one on a day of its own goes', () => {
  const steps = ['Back squat 4 × 6', 'Romanian deadlift 3 × 8'];
  const plan = M({
    r: { date: d(5), kind: 'run', title: 'Intervals', min: 35, hard: true, status: 'planned', steps: [] },
    a: gym(5, { steps }),
    b: gym(6, { steps }),
    e: { date: d(7), kind: 'run', title: 'Easy', min: 32, hard: false, status: 'planned', steps: [] },
    c: gym(8, { steps }),
  });
  const row = Body.streak(Body.loads(plan, M({}), NOW), NOW);
  assert.equal(Body.relief(plan, M({}), NOW, row).id, 'b');
});
test('the year so far counts weeks, easy share, sets and nights', () => {
  const plan = M({
    p: gym(4, { status: 'done', doneBy: 'g', sets: [{ n: 'Calf raise', kg: 20, reps: [10, 10] }] }),
  });
  const acts = M({ a: run(1), b: run(4), g: { id: 'g', date: d(4), kind: 'gym', name: 'Gym', min: 50 } });
  const y = Body.soFar(
    plan,
    acts,
    {
      nights: [
        { d: d(3), bed: -40, h: 7 },
        { d: d(4), bed: 30, h: 7 },
      ],
    },
    2030,
    d(4),
  );
  assert.deepEqual(plain(y), { weeks: '2 of 10', easy: '33%', sets: '1 of 1', calves: '2', bed: '50%' });
  assert.deepEqual(plain(Body.soFar(plan, acts, {}, 2031, d(4))), {});
});
