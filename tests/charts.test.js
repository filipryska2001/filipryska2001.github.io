// Unit tests for the chart calculations, with made-up numbers. Run: node tests/charts.test.js
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
if (!process.env.TZ) process.env.TZ = 'Europe/Copenhagen'; // clocks change here, which must not shift a week
const box = vm.createContext({});
for (const f of ['util.js', 'charts.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'training', f), 'utf8'), box);
const X = vm.runInContext(
  '({ add, mon, hm, weekStats, weekText, vo2Stats, vo2Text, axis, monthTicks, nightStats, nightText, sleepParts, awakeMin, longestAwake, nightCount, vo2Labels })',
  box,
);
const same = (a, b) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b);

assert.equal(X.hm(59.6), '1 h');
assert.equal(X.hm(119.7), '2 h');
assert.equal(X.hm(95), '1 h 35 min');

// Training weeks. Today is Wednesday 6 January 2027, so the week began on Monday 4 January.
const T = '2027-01-06';
const acts = (mins, kind = 'run') =>
  mins.map((min, i) => ({ date: X.add('2027-01-04', (i - mins.length) * 7 + 6), kind, min }));
const wk = (a, goal = 160) => X.weekText(X.weekStats(a, T), goal);
{
  const { rows } = X.weekStats(
    [
      { date: '2027-01-03', kind: 'gym', min: 50 }, // Sunday belongs to the week before
      { date: '2027-01-04', kind: 'run', min: 30 },
      { date: '2027-01-05', kind: 'bike', min: 20 },
      { date: '2027-01-05', kind: 'run', min: null },
    ],
    T,
  );
  assert.equal(rows.length, 12);
  assert.equal(rows[11].w, '2027-01-04');
  assert.equal(rows[10].w, '2026-12-28');
  same([rows[10].gym, rows[11].run, rows[11].oth, rows[11].sum], [50, 30, 20, 50]);
  assert.ok(rows.every((r) => X.mon(r.w) === r.w));
  same(
    rows.map((r) => r.known),
    [...Array(10).fill(false), true, true],
  );
}
assert.match(wk([])[0], /no trainings/);
assert.match(wk(acts([60]))[0], /after two full weeks/);
assert.equal(wk(acts([60, 100]))[0], 'You trained 1 h 40 min last week, up from 1 h in the week before.');
assert.equal(
  wk(acts([200, 200, 200, 200, 60, 60, 60, 60]))[0],
  'You averaged 1 h a week over the last 4 full weeks, down from 3 h 20 min in the 4 weeks before.',
);
assert.equal(
  wk(acts([100, 100, 100, 105, 105, 105]))[0],
  'You averaged 1 h 45 min a week over the last 3 full weeks, about the same as the 3 weeks before.',
);
assert.match(wk(acts([0, 0, 40, 40]))[0], /40 min a week .* up from 0 min/);
assert.equal(
  wk([...acts([60, 0, 0, 0, 0, 0, 0, 0, 0])])[0],
  'There are no trainings in the last 8 full weeks.',
);
assert.match(wk(acts([200, 160, 159]))[1], /in 2 of the last 3 full weeks/);
// The running week never counts, whatever is in it.
assert.equal(
  wk([...acts([60, 100]), { date: '2027-01-05', kind: 'run', min: 500 }])[0],
  wk(acts([60, 100]))[0],
);

// VO2 max.
const v = (...a) => a.map(([d, v]) => ({ d, v }));
const vt = (a, t = T) => X.vo2Text(X.vo2Stats(a, t));
assert.match(vt([])[0], /no VO2 max readings/);
assert.match(vt(v(['2025-03-01', 60]))[0], /no VO2 max readings/, 'older than 12 months');
assert.match(vt(v(['2027-01-02', 50]))[1], /four weeks apart/);
assert.equal(vt(v(['2026-11-05', 49], ['2027-01-02', 50.5]))[0], 'Your VO2 max is 50.5, up 1.5 since 5 Nov.');
assert.match(vt(v(['2026-11-05', 49], ['2027-01-02', 50.5]))[1], /your best/);
assert.equal(
  vt(v(['2026-11-05', 50.5], ['2027-01-02', 49]))[0],
  'Your VO2 max is 49.0, down 1.5 since 5 Nov.',
);
assert.match(
  vt(v(['2026-11-05', 50.5], ['2027-01-02', 49]))[1],
  /best in 12 months was 50\.5 on 5 Nov, 1\.5 higher/,
);
assert.equal(
  vt(v(['2026-11-05', 50.2], ['2027-01-02', 50]))[0],
  'Your VO2 max is 50.0, about the same as on 5 Nov.',
);
assert.match(
  vt(v(['2026-09-01', 50], ['2026-11-05', 51]))[0],
  /^Your last reading was 51\.0 on 5 Nov, up 1\.0/,
);
assert.equal(vt(v(['2026-11-01', 50], ['2027-01-02', 50]))[1], '', 'all equal: no best to speak of');
assert.equal(X.vo2Stats(v(['2027-01-02', 50], ['2026-11-05', 'x'], ['2026-11-07', 48]), T).v.length, 2);
assert.equal(X.vo2Stats(v(['2024-02-29', 50]), '2024-02-29').v.length, 1);

// A day in the year before carries its year once the same day this year could be meant.
assert.match(
  vt(v(['2026-02-04', 55], ['2026-11-05', 50], ['2027-01-02', 51]))[1],
  /55\.0 on 4 Feb 2026, 4\.0/,
);
for (const vals of [[50], [53, 56], [52.9, 56.1], [40.2, 40.3], [30, 62], [61]]) {
  const { lo, hi, ticks } = X.axis(vals);
  assert.ok(lo <= Math.min(...vals) && hi >= Math.max(...vals), 'the axis must hold ' + vals);
  assert.ok(hi - lo >= 3 && ticks.length >= 3 && ticks.length <= 7);
  same([ticks[0], ticks.at(-1)], [lo, hi]);
}
same(
  X.monthTicks('2026-10-15', '2027-02-10', 6).map((t) => t[1]),
  ['Nov', 'Dec', '2027', 'Feb'],
);
assert.ok(X.monthTicks('2026-01-06', '2027-01-06', 6).length <= 6);
same(
  X.monthTicks('2026-12-20', '2027-01-06', 6).map((t) => t[1]),
  ['20 Dec', '6 Jan'],
);

// Nights: `beds` are minutes from midnight, oldest first, null for a night that was not recorded.
const sleep = (beds, last = T) =>
  beds
    .map((bed, i) => ({ d: X.add(last, i - beds.length + 1), bed, up: '07:30', h: 7, s: 80 }))
    .filter((n) => n.bed !== null);
const nt = (n, t = T) => X.nightText(X.nightStats(n), t);
const f14 = (x) => Array(14).fill(x);
assert.match(nt([])[0], /no recorded nights/);
assert.match(nt(sleep([0, 0, 0]))[0], /too few/);
assert.equal(nt(sleep(f14(20)))[0], 'You usually fell asleep around 00:20 in the last two weeks.');
assert.equal(
  nt(sleep([...f14(20), ...f14(-40)]))[0],
  'You usually fell asleep around 23:20 in the last two weeks, 1 h earlier than the two weeks before.',
);
assert.match(nt(sleep([...f14(-40), ...f14(20)]))[0], /00:20 .* 1 h later/);
assert.match(nt(sleep([...f14(0), ...f14(10)]))[0], /about the same/);
assert.match(
  nt(sleep([...f14(0), ...f14(-30)]))[1],
  /^Of 14 recorded nights, you were asleep by 23:30 on 14 and slept 8 hours or more on 0\.$/,
);
assert.match(nt(sleep(f14(20), '2026-12-20'))[0], /in the two weeks to 20 Dec/);
{
  const n = sleep(f14(0)).map((x, i) => ({ ...x, h: [7.94, 7.96, 8, 9.5][i] ?? 6 }));
  assert.match(nt(n)[1], /8 hours or more on 3\.$/, 'a bar that says 8.0 counts');
}
{
  const { slots, now } = X.nightStats(sleep([...f14(0), ...Array(5).fill(null), ...Array(9).fill(0)]));
  assert.equal(slots.length, 28);
  same([slots[27].d, slots[0].d, now.length], [T, '2026-12-10', 9]);
  assert.equal(slots[14].n, undefined, 'a missing night keeps its place');
}
assert.equal(
  X.nightStats([
    { d: T, bed: null, up: '07:00', h: 7 },
    { d: T, bed: 10, h: 7 },
  ]).last,
  undefined,
  'broken nights are left out',
);

// The nights before the ones shown, and a small phone that shows ten: the text follows the chart.
{
  const n = sleep([...f14(20), ...f14(-40)]),
    old = X.nightText(X.nightStats(n), T, true);
  same(old, [
    'You usually fell asleep around 00:20 from 10 to 23 Dec, 1 h later than the two weeks after.',
    'Of 14 recorded nights, you were asleep by 23:30 on 0 and slept 8 hours or more on 0.',
  ]);
  const small = X.nightText(X.nightStats(sleep([...f14(20), ...f14(-40)]), 10), T);
  assert.match(small[0], /23:20 in the last 10 nights, 1 h earlier than the 10 nights before/);
  assert.match(small[1], /Of 10 .* on 10 and/);
}

// Times awake. The bar is split only by 15 minutes or more in one go.
{
  const night = (wake, more) => ({ bed: -20, end: 420, wake, ...more });
  const parts = (wake) => X.sleepParts(night(wake));
  for (const none of [undefined, null, 'x', [], [null], [[100, 114]], [[100, 'x']], [[500, 600]], [[90, 60]]])
    same(parts(none), [[-20, 420]]);
  same(parts([[100, 115]]), [[-20, 100], [115, 420]]); // prettier-ignore
  same(
    parts([
      [300, 330],
      [100, 110],
      [110, 120],
      [105, 108],
    ]),
    [
      [-20, 100],
      [120, 300],
      [330, 420],
    ],
    'any order, and periods that touch are one period',
  );
  // Awake at the very start or end leaves an empty part there, which is drawn as a thin edge.
  same(parts([[-40, 10], [400, 420]]), [[-20, -20], [10, 400], [420, 420]]); // prettier-ignore
  same(X.longestAwake(night([[60, 80], [200, 230], [225, 240], [300, 320]])), [200, 240]); // prettier-ignore
  assert.equal(X.longestAwake(night([[60, 70]])), null);
  assert.equal(X.awakeMin({ aw: 47, wake: [[1, 2]] }), 47);
  assert.equal(X.awakeMin({ aw: 0 }), 0);
  assert.equal(X.awakeMin({ wake: [[1, 21]] }), 20);
  assert.equal(X.awakeMin({}), null);
}
same(
  [224, 264, 294, 688, 1190].map((w) => X.nightCount(w)),
  [10, 14, 14, 28, 28],
);
assert.equal(X.nightCount(294, true), 10, 'fewer nights when wide numbers stand side by side');
// VO2 max numbers: always the best and the lowest, then month ends, and none on top of another.
{
  const list = [...Array(37)].map((_, i) => ({
    d: X.add('2026-01-10', i * 10),
    v: 50 + 3 * Math.sin(i / 3),
  }));
  const st = X.vo2Stats(list, T);
  for (const W of [258, 330, 540]) {
    const x = (d) => 34 + ((Date.parse(d) - Date.parse(list[0].d)) / 864e5 / 361) * (W - 84),
      y = (n) => 22 + ((53 - n) / 6) * 194,
      out = X.vo2Labels(st, x, y, W);
    same(
      out.slice(0, 2).map((o) => o.text.split(' ')[0]),
      ['Best', 'Lowest'],
    );
    assert.ok(out.length >= 6, `only ${out.length} numbers at ${W}`);
    for (const [i, a] of out.entries())
      for (const b of out.slice(i + 1))
        assert.ok(
          Math.abs(a.y - b.y) >= 12 || Math.abs(a.x - b.x) >= (a.text.length + b.text.length) * 3.3,
          `${a.text} touches ${b.text} at ${W}`,
        );
  }
}
console.log('chart calculations good');
