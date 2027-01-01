// Unit tests of the readiness score, with made-up data. Run: node tests/ready.test.js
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
const [Ready, Advice, add] = ['Ready', 'Advice', 'add'].map((n) => vm.runInContext(n, ctx));
const NOW = '2030-03-30';
// 31 days that all look the same, the last one today.
const days = (f) => [...Array(31)].map((_, i) => ({ d: add(NOW, i - 30), ...f(i) }));
const normal = () => ({
  nights: days(() => ({ h: 7.5, s: 80, bed: -40, up: '07:30' })),
  hrvs: days((i) => ({ v: 80 + (i % 2 ? 5 : -5) })),
  rhr: days(() => ({ v: 45 })),
  daily: days(() => ({ steps: 8000, stress: 28 })),
});
const run = (n, o) => ({
  date: add(NOW, -n),
  kind: 'run',
  min: 30,
  km: 5,
  hr: 135,
  load: 70,
  easyMin: 28,
  hardMin: 0,
  ...o,
});
// An easy run every third day.
const easy = () => new Map([...Array(13)].map((_, i) => ['r' + i, run(i * 3 + 2)]));
const score = (o = {}) =>
  Ready.score({ now: NOW, acts: easy(), series: normal(), F: { Calves: 20, Quads: 10 }, ...o });
const last = (k, v) => {
  const s = normal();
  Object.assign(s[k].at(-1), v);
  return s;
};

test('a normal day is about 75', () => {
  const r = score();
  assert.ok(r.score >= 70 && r.score <= 82, String(r.score));
  assert.equal(r.rows.length, 6);
  assert.equal(r.gone.length, 0);
});
test('a day you told Claude about holds back that day and does not change what is normal', () => {
  const plain = score({ series: last('hrvs', { v: 40 }) }),
    s = { ...normal(), calm: { [NOW]: { hold: 'Long night' } } };
  const r = score({ series: s });
  assert.equal(r.score, 59);
  assert.equal(r.hold, 'Long night');
  // A night that already scores lower is not counted twice.
  const low = last('hrvs', { v: 40 });
  Object.assign(low.nights.at(-1), { h: 4, s: 30 });
  assert.equal(
    score({ series: { ...low, calm: { [NOW]: { hold: 'Long night' } } } }).score,
    score({ series: low }).score,
  );
  assert.ok(plain.score < 75);
  // The day after is measured against the other days only.
  const y = add(NOW, -1),
    odd = normal(),
    bad = { nights: { h: 3, s: 20 }, hrvs: { v: 30 }, rhr: { v: 60 } };
  for (const k in bad)
    Object.assign(
      odd[k].find((x) => x.d === y),
      bad[k],
    );
  const was = (x) => x.rows.slice(0, 3).map((q) => q.usual);
  assert.deepEqual(
    was(score({ series: { ...odd, calm: { [y]: { hold: 'x' } } } })),
    was(score({ series: normal() })),
  );
});
test('a low week that comes later does not change the days before it', () => {
  const series = { ...normal(), hrv: { week: 60, low: 70, high: 100, d: NOW } };
  assert.equal(score({ series }).hold, 'Variability is low');
  series.hrv.d = add(NOW, 1);
  assert.equal(score({ series }).hold, '');
});
test('load is compared with the plan, and a jump still counts when it was planned', () => {
  const session = (n, load) => ({
      date: add(NOW, -n),
      kind: 'run',
      title: 'x',
      status: 'done',
      min: 30,
      load,
    }),
    row = (o) => score(o).rows.find((r) => r.key === 'load');
  // Three easy runs of 70 in the last 7 days: just what was planned.
  const even = row({ plan: new Map([['a', session(2, 140)]]) });
  assert.deepEqual([even.value, even.usual, even.than, even.points], ['140', '140', 'planned', 75]);
  assert.ok(row({ plan: new Map([['a', session(2, 70)]]) }).points < 50);
  const acts = easy();
  acts.set('big', run(1, { load: 400 }));
  assert.ok(row({ acts, plan: new Map([['a', session(1, 540)]]) }).points < 75);
  // A dropped session was not asked of you.
  assert.equal(row({ plan: new Map([['a', { ...session(2, 140), status: 'skipped' }]]) }).than, undefined);
});
test('a nap adds to the night, and a long enough one ends a short night', () => {
  const short = { h: 5.2, s: 50 },
    a = score({ series: last('nights', short) }),
    b = score({ series: last('nights', { ...short, nap: 75 }) });
  assert.equal(a.hold, 'Short night');
  assert.notEqual(b.hold, 'Short night');
  assert.ok(b.rows[0].points > a.rows[0].points);
  assert.equal(b.rows[0].value, '5 h 12 min + nap 1 h 15 min');
  assert.equal(b.rows[0].usual, a.rows[0].usual);
});
test('each sign moves the score the right way', () => {
  const n = score().score;
  assert.ok(score({ series: last('nights', { h: 6.2, s: 55 }) }).score < n);
  assert.ok(score({ series: last('nights', { h: 9, s: 93 }) }).score > n);
  assert.ok(score({ series: last('hrvs', { v: 55 }) }).score < n);
  assert.ok(score({ series: last('rhr', { v: 52 }) }).score < n);
  assert.ok(score({ F: { Calves: 65, Quads: 60, Glutes: 60 } }).score < n);
  const busy = easy();
  for (const i of [1, 2, 3, 4, 5]) busy.set('x' + i, run(i, { load: 90 }));
  assert.ok(score({ acts: busy }).score < n);
  const s = normal();
  Object.assign(s.daily.at(-2), { steps: 25000, stress: 50 });
  assert.ok(score({ series: s }).score < n);
});
test('it always stays between 0 and 100', () => {
  const bad = normal();
  Object.assign(bad.nights.at(-1), { h: 0.5, s: 1 });
  Object.assign(bad.hrvs.at(-1), { v: 1 });
  Object.assign(bad.rhr.at(-1), { v: 120 });
  const r = score({ series: bad, F: { Calves: 100, Quads: 100, Glutes: 100 }, feel: { Calves: 3 } });
  assert.ok(r.score >= 0 && r.score < 45);
  assert.equal(r.word, 'Rest');
});
test('without anything from last night there is no score', () => {
  const s = normal();
  for (const k of ['nights', 'hrvs', 'rhr']) s[k].pop();
  const r = score({ series: s });
  assert.equal(r.score, null);
  assert.equal(r.gone.find((g) => g.key === 'sleep').last, add(NOW, -1));
  assert.equal(score({ series: {} }).score, null);
});
test('one missing sign is named and not guessed', () => {
  const s = normal();
  s.hrvs.pop();
  const r = score({ series: s });
  assert.ok(r.score > 60);
  assert.deepEqual(
    [...r.gone].map((g) => g.key),
    ['hrv'],
  );
});
test('too few days say nothing about what is normal', () => {
  const s = normal();
  s.hrvs = s.hrvs.slice(-5);
  assert.ok(score({ series: s }).gone.some((g) => g.key === 'hrv'));
});
test('a hard run, a short night and sore muscles hold it under the limit', () => {
  const hard = (n) => easy().set('h', run(n, { hardMin: 15, easyMin: 3 }));
  for (const [o, why] of [
    [{ acts: hard(1) }, /Hard run yesterday/],
    [{ acts: hard(0) }, /Hard run today/],
    [{ series: last('nights', { h: 5.5, s: 80 }) }, /Short night/],
    [{ feel: { Calves: 2 } }, /Calves: sore/],
    [{ F: { Quads: 75 } }, /Quads: very tired/],
  ]) {
    const r = score(o);
    assert.ok(r.score < Ready.CALM, String(why));
    if (r.hold) assert.match(r.hold, why);
    assert.ok(Ready.reason(r));
  }
});
test('the advice of the day never says go hard when the score says take it easy', () => {
  const plan = new Map([
    ['p', { date: NOW, kind: 'run', title: 'Intervals 4 × 4 min', hard: true, status: 'planned', min: 35 }],
  ]);
  const series = last('rhr', { v: 45 }),
    acts = easy().set('t', run(1, { load: 20 }));
  const say = (feel, F) => {
    const r = Ready.score({ now: NOW, plan, acts, series, F, feel });
    return [r, Advice.build({ plan, acts, series, goal: 160, now: NOW, low: Ready.reason(r) }).today];
  };
  const [good, go] = say({}, { Calves: 10 });
  assert.ok(good.score >= Ready.CALM);
  assert.equal(go.title, 'Keep the first repeat calm');
  const [bad, calm] = say({ Calves: 3 }, { Calves: 85 });
  assert.ok(bad.score < 45);
  assert.equal(calm.title, 'Make today an easy day');
  assert.match(calm.text, /calves are painful/);
});
