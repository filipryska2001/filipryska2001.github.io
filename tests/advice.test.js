// Unit tests of the advice of the day, with made-up data. Run: node tests/advice.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const ctx = vm.createContext({ console, addEventListener() {}, document: { addEventListener() {} } });
const el = () => ({ after() {}, append() {}, setAttribute() {}, addEventListener() {} });
Object.assign(ctx.document, { createElement: el, getElementById: el });
for (const f of ['util', 'plan', 'charts', 'coach', 'gym', 'detail', 'goal', 'advice'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../training', f + '.js'), 'utf8'), ctx, {
    filename: f,
  });
const { Advice, add } = vm.runInContext('({ Advice, add })', ctx);
const NOW = '2030-03-28', // a Thursday
  back = (n) => add(NOW, -n),
  map = (list) => new Map(list.map((x, i) => [x.id || 'x' + i, x])),
  easy = (n, o) => ({
    date: back(n),
    kind: 'run',
    name: 'Run',
    min: 30,
    km: 5,
    hr: 130,
    easyMin: 26,
    hardMin: 0,
    src: 'garmin',
    ...o,
  }),
  hard = (n, o) => easy(n, { min: 27, hr: 170, easyMin: 1, hardMin: 18, ...o }),
  gym = (n, o) => ({
    date: back(n),
    kind: 'gym',
    name: 'Gym session',
    min: 50,
    hr: 110,
    easyMin: 45,
    hardMin: 0,
    ...o,
  }),
  plan = (n, o) => ({
    date: add(NOW, n),
    kind: 'run',
    title: 'Easy 5 km',
    min: 32,
    hard: false,
    status: 'planned',
    steps: [],
    ...o,
  }),
  night = (n, h, o) => ({ d: back(n), h, bed: -60, ...o }),
  get = (acts, plans = [], series = {}, o = {}) =>
    JSON.parse(
      JSON.stringify(Advice.build({ acts: map(acts), plan: map(plans), series, goal: 160, now: NOW, ...o })),
    ),
  keys = (r, side) => r[side].map((c) => c.key),
  point = (r, k) => [...r.good, ...r.fix].find((c) => c.key === k);

test('without recent data it says nothing', () => {
  for (const r of [get([]), get([easy(4)])]) assert.deepEqual([r.today, r.good, r.fix], [null, [], []]);
});
test('two hard runs in a row: rest, and the hard run is not praised', () => {
  const r = get([hard(1), hard(0)], [plan(1, { kind: 'gym', title: 'Gym A', steps: ['Back squat 4 × 6'] })]);
  assert.match(r.today.text, /second hard run in two days.*Gym A is tomorrow.*less weight/);
  assert.equal(r.fix[0].key, 'row');
  assert.match(r.fix[0].text, /27 March and 28 March\. You spent 18 minutes of each/);
  assert.ok(!point(r, 'hard'));
  assert.ok(!point(get([hard(2), hard(0)]), 'row'), 'a day between is no row');
  assert.ok(!point(get([hard(4), hard(3)]), 'row'), 'old news goes');
});
test('a hard session today is only for fresh legs', () => {
  const due = [plan(0, { hard: true, title: 'Intervals' })];
  assert.match(get([easy(3)], due).today.title, /first repeat calm/);
  assert.match(get([hard(1)], due).today.text, /you ran hard yesterday/);
  assert.match(get([easy(3)], due, { nights: [night(0, 5)] }).today.text, /slept only 5 h/);
  assert.match(get([easy(3)], due, { nights: [night(1, 5)] }).today.title, /first repeat/, 'not last night');
  const low = { hrv: { week: 60, low: 70, high: 100 } };
  assert.match(get([easy(3)], due, low).today.text, /variability is low/);
  assert.equal(get([easy(3)], due, low).today.study, 'hrv');
  assert.match(
    get([easy(3)], [plan(0, { hard: true, title: '5 km time trial' })]).today.title,
    /Start slower/,
  );
});
test('an easy run gets its limit and the pace of the last really easy run', () => {
  const steps = ['5 km with your heart rate between 120 and 141'],
    r = get([easy(20, { min: 31, km: 5, hr: 128 }), hard(2)], [plan(0, { steps })]);
  assert.match(r.today.text, /under 141.*8 March, at 6:12 per km with a heart rate of 128/);
  assert.doesNotMatch(get([hard(2)], [plan(0)]).today.text, /under|really easy/);
});
test('other days', () => {
  assert.match(
    get([hard(1)], [plan(0, { kind: 'gym', title: 'Gym A', steps: ['Back squat'] })]).today.text,
    /less weight for your legs/,
  );
  assert.match(get([easy(2)], [plan(0, { kind: 'gym', title: 'Gym A' })]).today.title, /Write down/);
  assert.equal(get([hard(1)]).today.title, 'Rest today');
  assert.match(get([easy(1)], [plan(2)]).today.text, /Next is Easy 5 km on Saturday/);
  assert.match(get([easy(5)], [], { nights: [night(0, 8)] }).today.title, /short easy run/);
  assert.match(get([easy(0)], [plan(1)]).today.text, /Good work.*Next is Easy 5 km tomorrow/);
  assert.doesNotMatch(
    get([easy(0)], [plan(0, { kind: 'gym', title: 'Gym B' })]).today.title,
    /done/i,
    'one is still to come',
  );
});
test('the same pace with more or fewer beats', () => {
  const old = [20, 30, 40].map((n) => hard(n, { hr: 160 }));
  assert.match(
    point(get([...old, hard(2)]), 'effort').text,
    /5:24 per km with a heart rate of 170\. Your 3 earlier runs.*had 160/,
  );
  assert.ok(keys(get([...old, hard(2, { hr: 150 })]), 'good').includes('effort'));
  assert.ok(!point(get([...old, hard(2, { hr: 163 })]), 'effort'), 'less than 5 beats is nothing');
  assert.ok(!point(get([...old.slice(1), hard(2)]), 'effort'), 'two runs are too few');
  assert.ok(!point(get([...old, hard(2, { min: 24 })]), 'effort'), 'another pace');
  assert.ok(
    !point(get([...old, hard(2, { note: 'heart rate is an estimate' })]), 'effort'),
    'an estimate is no measurement',
  );
  assert.match(
    point(get([...old, hard(3, { hr: 160, min: 24 }), hard(2)]), 'effort').text,
    /hard the day before/,
  );
});
test('the share of easy running, told once', () => {
  assert.match(point(get([hard(3), hard(9), hard(15)]), 'share').text, /3 of 81 running minutes/);
  assert.ok(keys(get([easy(3), easy(9), easy(15)]), 'good').includes('share'));
  const r = get([hard(3, { id: 'a' }), hard(9), hard(15)], [plan(-3, { status: 'done', doneBy: 'a' })]);
  assert.ok(!point(r, 'share'));
  assert.match(point(r, 'easy').text, /1 of 27 minutes.*In four weeks, 3 of 81/);
});
test('sleep, VO2 max, regular runs and strength', () => {
  const nights = (h) => ({ nights: h.map((x, i) => night(h.length - 1 - i, x)) });
  assert.match(
    point(get([easy(2)], [], nights([8, 5, 8, 4, 8])), 'nights').text,
    /25 March and 27 March\. Your average was 6 h 36 min/,
  );
  assert.ok(keys(get([easy(2)], [], nights([8, 8, 5, 8, 8])), 'good').includes('nights'));
  assert.ok(!point(get([easy(2)], [], nights([5, 5])), 'nights'), 'too few nights');
  const vo2 = (a, b) => ({
    vo2: [
      { d: back(50), v: a },
      { d: back(1), v: b },
    ],
  });
  assert.ok(keys(get([easy(2)], [], vo2(55, 54)), 'fix').includes('vo2'));
  assert.ok(keys(get([easy(2)], [], vo2(54, 55)), 'good').includes('vo2'));
  assert.ok(!point(get([easy(2)], [], vo2(54, 54.5)), 'vo2'));
  assert.match(point(get([easy(40), easy(2)]), 'often').text, /1 time in/);
  assert.ok(!point(get([easy(2)]), 'often'), 'a new runner has no four weeks yet');
  assert.ok(point(get([gym(2), gym(6), gym(12)]), 'strength'));
});
test('a run that is a big step up', () => {
  const p = [plan(5, { title: 'Easy 6.5 km' })];
  assert.match(point(get([easy(2)], p), 'longer').text, /was 5\.0 km\. Stop at about 5\.5 km on 2 April/);
  assert.ok(!point(get([easy(2, { km: 6 })], p), 'longer'));
});
test('at most four points a side, every study once, and every one is complete', () => {
  const r = get(
    [...[1, 0, 8, 12, 20].map((n) => hard(n)), ...[2, 5, 9].map((n) => gym(n)), easy(60)],
    [plan(5, { title: 'Easy 8 km' })],
    {
      nights: [5, 5, 5, 8].map((h, i) => night(i, h)),
      vo2: [
        { d: back(50), v: 56 },
        { d: back(0), v: 54 },
      ],
    },
  );
  assert.equal(r.fix.length, 4);
  const used = [r.today, ...r.fix, ...r.good].map((c) => c.study).filter(Boolean);
  assert.equal(new Set(used).size, used.length);
  for (const [text, name, url] of Object.values(Advice.STUDIES))
    assert.ok(text.endsWith('.') && /\d{4}$/.test(name) && /^https:/.test(url));
  for (const [, study] of Object.values(Advice.RANK)) assert.ok(!study || Advice.STUDIES[study], study);
});
test('every point of the coach has a place in the order', () => {
  const src = fs.readFileSync(path.join(__dirname, '../training/coach.js'), 'utf8');
  const used = [...src.matchAll(/tell\(\s*'(\w+)'/g)].map((m) => m[1]);
  assert.ok(used.length > 10);
  for (const k of used) assert.ok(Advice.RANK[k], k);
});
