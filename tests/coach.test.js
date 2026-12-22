// Unit tests of the plan and coaching rules, with made-up data. Run: node tests/coach.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'),
  path = require('path'),
  vm = require('vm');
const ctx = vm.createContext({ console, document: { addEventListener() {} } });
for (const f of ['util', 'plan', 'coach', 'goal'])
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../training', f + '.js'), 'utf8'), ctx, {
    filename: f,
  });
const { adapt, clash, clearDay, hint, missedOne, coachText, isFresh, reason, propose, add, mon, gap } =
  vm.runInContext(
    '({ adapt, clash, clearDay, hint, missedOne, coachText, isFresh, reason, propose, add, mon, gap })',
    ctx,
  );
const plain = (x) => JSON.parse(JSON.stringify(x));
// March 2030: the 4th is a Monday.
const d = (n) => '2030-03-' + String(n).padStart(2, '0');
const NOW = d(4);
const run = (n, o) => ({
  date: d(n),
  kind: 'run',
  title: 'Easy run',
  min: 30,
  hard: false,
  status: 'planned',
  garmin: 'synced',
  ...o,
});
const hardRun = (n, o) => run(n, { title: 'Intervals', hard: true, ...o });
const gym = (n, o) => run(n, { kind: 'gym', title: 'Gym A', min: 50, steps: ['Back squat 4 × 6'], ...o });
const plan = (o) => new Map(Object.entries(o));
const act = (n, o) => ({
  id: 'you-1',
  date: d(n),
  kind: 'run',
  name: 'Run',
  min: 30,
  effort: 4,
  src: 'you',
  ...o,
});
const none = new Map();
const fit = (p, a, acts = none, now = NOW) => plain(adapt(plan(p), a, acts, now));

test('adapt: the planned session on the same day is done and keeps its day', () => {
  assert.deepEqual(fit({ e: run(5), h: hardRun(7) }, act(5)), [
    ['e', { status: 'done', doneBy: 'you-1' }, 'Easy run is done.'],
  ]);
});
test('adapt: a session done on another day moves there', () => {
  const [[id, f]] = fit({ g: gym(6) }, act(5, { kind: 'gym' }));
  assert.equal(id, 'g');
  assert.deepEqual(f, { status: 'done', doneBy: 'you-1', date: d(5), oldDate: d(6), garmin: 'pending' });
});
test('adapt: an easy run does not tick off intervals on another day', () => {
  assert.deepEqual(fit({ h: hardRun(7) }, act(5)), []);
  assert.equal(fit({ h: hardRun(5) }, act(5))[0][1].status, 'done');
});
test('adapt: a hard run takes the intervals, not the nearer easy run', () => {
  assert.equal(fit({ e: run(6), h: hardRun(7) }, act(5, { effort: 8 }))[0][0], 'h');
});
test('adapt: other weeks and finished sessions are left alone', () => {
  assert.deepEqual(
    fit({ a: run(11), b: run(10, { status: 'done' }), c: run(9, { status: 'skipped' }) }, act(10)),
    [],
  );
});
test('adapt: of two sessions equally far away the earlier one counts', () => {
  assert.equal(fit({ late: gym(7), early: gym(5) }, act(6, { kind: 'gym' }))[0][0], 'early');
});
test('adapt: hard football replaces the hard run of the same week only', () => {
  const foot = (n) => act(n, { kind: 'football', name: 'Football', min: 60, effort: 8 });
  assert.equal(fit({ h: hardRun(9) }, foot(6))[0][1].status, 'skipped');
  assert.deepEqual(fit({ h: hardRun(13) }, foot(8)), []);
  assert.deepEqual(fit({ h: hardRun(9) }, { ...foot(6), min: 20 }), []);
});
test('adapt: a hard run the day before intervals moves them on', () => {
  const r = fit({ e: run(5), h: hardRun(6) }, act(5, { effort: 8, kind: 'bike', min: 30 }));
  assert.deepEqual(
    r.map((x) => [x[0], x[1].date]),
    [['h', d(7)]],
  );
});
test('adapt: a very hard day clears the next day, and never fills a taken one', () => {
  const very = act(5, { effort: 9, kind: 'cardio' });
  assert.equal(fit({ g: gym(6) }, very)[0][1].date, d(7));
  assert.equal(fit({ g: gym(6), e: run(7) }, very)[0][1].date, d(8));
  assert.equal(fit({ g: gym(6), e: run(7), f: run(8) }, very)[0][1].status, 'skipped');
  // Gym on the 7th would come right before the intervals on the 8th.
  assert.equal(fit({ g: gym(6), h: hardRun(8) }, very)[0][1].status, 'skipped');
});
test('adapt: two sessions on the day after do not land on the same day', () => {
  const r = fit({ g: gym(6), e: run(6) }, act(5, { effort: 10, kind: 'cardio' }));
  assert.deepEqual(
    r.map((x) => x[1].date),
    [d(7), d(8)],
  );
});
test('adapt: a training logged late never moves or drops sessions in the past', () => {
  const p = { g: gym(5), h: hardRun(6) };
  assert.deepEqual(fit(p, act(4, { effort: 10, kind: 'football', min: 60 }), none, d(9)), []);
});
test('adapt: a training Garmin already brought in does not take a second session', () => {
  const acts = new Map([['g1', { date: d(5), kind: 'run', min: 31, src: 'garmin' }]]);
  assert.deepEqual(fit({ a: run(5, { status: 'done', doneBy: 'g1' }), b: run(7) }, act(5), acts), []);
});
test('adapt: a second move keeps the day Garmin still has', () => {
  const p = { e: run(7, { garmin: 'pending', oldDate: d(6) }) };
  assert.equal(fit(p, act(8))[0][1].oldDate, d(6));
});

const at = (p, id, n, acts = none, now = NOW) => clash(plan(p), acts, id, d(n), now);
test('clash: free days and easy sessions next to each other are fine', () => {
  assert.equal(at({ e: run(5), g: gym(6), h: hardRun(9) }, 'e', 7), '');
  assert.equal(at({ g: gym(6), h: hardRun(9) }, 'g', 10), '');
});
test('clash: two hard days, both directions', () => {
  assert.match(at({ a: hardRun(5), b: hardRun(9) }, 'b', 6), /day before, so that makes two hard days/);
  assert.match(at({ a: hardRun(5), b: hardRun(9) }, 'b', 4), /day after, so that makes two hard days/);
});
test('clash: leg gym right before a hard run, both ways of getting there', () => {
  assert.match(at({ g: gym(5), h: hardRun(9) }, 'h', 6), /trains your legs the day before/);
  assert.match(at({ g: gym(5), h: hardRun(9) }, 'g', 8), /legs may still feel heavy then/);
  assert.equal(at({ g: gym(5, { steps: ['Bench press', 'Skip the squats'] }), h: hardRun(9) }, 'h', 6), '');
});
test('clash: two on one day, planned or done, but not dropped or missed', () => {
  assert.match(at({ g: gym(5), e: run(9) }, 'e', 5), /Gym A is on the same day, about 1 h 20 min/);
  assert.match(at({ g: gym(5), h: hardRun(9) }, 'h', 5), /Do the run first/);
  assert.equal(at({ g: gym(5, { status: 'skipped' }), e: run(9) }, 'e', 5), '');
  assert.match(at({ e: run(9) }, 'e', 4, new Map([['g1', act(4, { name: 'Bike ride' })]])), /already did/);
  assert.equal(
    at({ g: gym(5), h: hardRun(9) }, 'h', 6, none, d(6)),
    '',
    'a missed gym session makes no legs tired',
  );
});
test('clash: an estimated heart rate does not make a run hard', () => {
  const g = (note) => new Map([['g1', { date: d(4), kind: 'run', name: 'Run', min: 30, hardMin: 20, note }]]);
  assert.match(at({ h: hardRun(9) }, 'h', 5, g('')), /two hard days/);
  assert.equal(at({ h: hardRun(9) }, 'h', 5, g('heart rate is an estimate')), '');
});
test('hint: names a clear day that is not in the past', () => {
  const h = hint(plan({ g: gym(4), h: hardRun(9) }), none, 'h', d(5), NOW);
  assert.equal(h.day, d(6));
  const near = plan({ g: gym(5), h: hardRun(7) });
  assert.deepEqual(plain(hint(near, none, 'h', d(6), NOW)).day, '', 'the day it came from is just as near');
  assert.equal(clearDay(plan({ e: run(9) }), none, 'e', NOW, NOW), NOW);
});

test('missed: offers a clear day, or letting go when the same is planned soon', () => {
  const m = (p, now) => missedOne(plan(p), none, now);
  assert.equal(m({ e: run(5) }, d(5)), null);
  assert.equal(m({ g: gym(5), e: run(6) }, d(6)).day, d(7));
  const go = m({ a: run(5), b: run(7) }, d(6));
  assert.deepEqual([go.day, go.next.date], ['', d(7)]);
  assert.equal(m({ e: run(5) }, d(13)), null, 'older than a week is left in peace');
  assert.equal(m({ a: run(5), b: gym(6) }, d(7)).id, 'b');
});

const night = (n, bed, h = 7.5) => ({ d: d(n), bed, up: '07:30', h });
const tell = (o) => plain(coachText({ plan: none, acts: none, series: {}, goal: 160, now: d(28), ...o }));
const titles = (o) => tell(o).coach.map((c) => c.title);
const acts = (...a) =>
  new Map(a.map((x, i) => ['g' + i, { ...x, id: undefined, effort: x.effort === 4 ? undefined : x.effort }]));
test('coach: nothing to say without data, and says so when the data is old', () => {
  assert.deepEqual(tell({}).coach, []);
  const t = tell({ acts: acts(act(20)) });
  assert.match(t.headline, /no new data since/);
  assert.deepEqual(t.coach, []);
});
test('coach: weekly minutes, done plus planned', () => {
  const a = acts(act(26, { min: 60 }), act(13, { min: 100 }), act(20, { min: 60 }));
  assert.match(tell({ acts: a }).headline, /1 h 20 min a week on average over the last 2 full weeks/);
  assert.match(tell({ acts: a }).coach[0].text, /1 h and nothing more is planned. That is 1 h 40 min short/);
  assert.ok(
    titles({ acts: a, plan: plan({ x: gym(30, { min: 100 }) }) }).includes('This week can reach your goal'),
  );
  assert.ok(
    !titles({ acts: a, plan: plan({ x: gym(27, { min: 100 }) }) }).includes('This week can reach your goal'),
    'a missed session is not still to come',
  );
});
test('coach: last hard run counts measured runs only', () => {
  const old = act(10, { hardMin: 20 }),
    guess = act(26, { hardMin: 20, note: 'heart rate is an estimate' });
  assert.ok(titles({ acts: acts(old, guess) }).includes('Your last hard run was 18 days ago'));
  assert.ok(
    titles({ acts: acts(old, act(26, { hardMin: 20 })) }).includes('You did a hard run this past week'),
  );
});
test('coach: bedtime trend', () => {
  const N = (late) => ({ nights: [...Array(28)].map((_, i) => night(i + 1, i >= 21 ? late : -30)) });
  assert.ok(titles({ series: N(30) }).includes('You fall asleep later'));
  assert.match(tell({ series: N(30) }).coach.at(-1).text, /00:30 on average, 1 h later/);
  assert.ok(titles({ series: N(-90) }).includes('You fall asleep earlier'));
  assert.ok(titles({ series: N(-30) }).includes('Your bedtime is steady'));
});
test('coach: recovery numbers in and out of range', () => {
  const s = (v, week) => ({
    rhr: [...Array(14)].map((_, i) => ({ d: d(15 + i), v: i > 10 ? v : 50 })),
    hrv: { week, low: 55, high: 80 },
  });
  assert.ok(titles({ series: s(50, 60) }).includes('Your recovery numbers look normal'));
  assert.ok(titles({ series: s(55, 60) }).includes('Your resting heart rate is up'));
  const low = titles({ series: s(50, 50) });
  assert.ok(
    low.includes('Your HRV is below your usual range') && !low.includes('Your recovery numbers look normal'),
  );
  assert.ok(!titles({ series: s(50, 90) }).includes('Your recovery numbers look normal'));
});
test('coach: a short night is mentioned only on a training day', () => {
  const series = { nights: [night(28, 100, 4.5)] };
  assert.equal(tell({ series }).today, null);
  assert.match(
    tell({ series, plan: plan({ h: hardRun(28) }) }).today.text,
    /slept 4 h 30 min.*move Intervals/,
  );
});
test('coach: written text is used only while no newer data exists', () => {
  const s = { coach: [{}], today: { date: d(5) }, updatedAt: d(6) + 'T10:00:00+01:00' };
  const fresh = (o, a, series, now = d(5)) => isFresh({ ...s, ...o }, a || none, series || {}, now);
  assert.equal(fresh(), true);
  assert.equal(fresh({}, acts(act(6)), {}, d(6)), false);
  assert.equal(fresh({}, none, { nights: [night(6, 0)] }, d(6)), false);
  assert.equal(fresh({}, none, {}, d(9)), false);
  assert.equal(fresh({ writtenAt: d(5) + 'T12:00:00+01:00' }, acts(act(5, { time: '17:00' }))), false);
  assert.equal(fresh({ writtenAt: d(5) + 'T20:00:00+01:00' }, acts(act(5, { time: '17:00' }))), true);
  assert.equal(fresh({ coach: [] }), false);
});

test('adapt: "I did this" finishes that session, whatever the effort or the week', () => {
  const p = plan({ e: run(5), h: hardRun(7), old: run(1) }),
    first = (a, want) => adapt(p, a, none, NOW, want)[0][0];
  assert.equal(first(act(5, { effort: 8 }), 'e'), 'e');
  assert.equal(first(act(5, { effort: 8 })), 'h');
  assert.equal(first(act(4), 'old'), 'old');
  assert.notEqual(first(act(5, { kind: 'run' }), 'gone'), undefined);
});
test('reason: sentences about other days go when they stop being true', () => {
  const why = 'Add 2.5 kg. Moved to Friday so you can rest. Your legs worked yesterday.',
    p = (o) => plan({ g: gym(6, { why, ...o }), b: gym(5) }),
    say = (m) => reason('g', m, none, NOW);
  assert.equal(say(p()), why);
  assert.equal(say(p({ staleWhy: why })), 'Add 2.5 kg.');
  assert.equal(say(p({ staleWhy: 'An older text.' })), why, 'a new text counts again');
  assert.equal(say(plan({ g: gym(6, { why }) })), 'Add 2.5 kg. Moved to Friday so you can rest.');
  assert.equal(say(plan({ g: gym(6) })), '');
  const moves = adapt(plan({ g: gym(6, { why }) }), act(5, { kind: 'gym' }), none, NOW);
  assert.equal(moves[0][1].staleWhy, why);
});
test('missed: letting go is said for two days, not all week', () => {
  const m = (now) => missedOne(plan({ a: gym(5), h: hardRun(8), b: gym(9), c: gym(7) }), none, d(now));
  assert.equal(m(6).next.date, d(7));
  const p = plan({ a: gym(1), b: gym(5) });
  assert.equal(missedOne(p, none, d(3)).day, d(3));
  assert.equal(missedOne(p, none, d(4)), null);
  assert.equal(missedOne(plan({ t: hardRun(3, { title: '5 km time trial' }) }), none, d(7)).day, d(7));
  assert.equal(missedOne(plan({ t: hardRun(3, { title: '5 km time trial' }) }), none, d(8)), null);
});
test('coach: easy runs are judged by measured minutes only, in one sentence', () => {
  const done = (n, easyMin, o) => [
      ['p' + n, run(n, { status: 'done', doneBy: 'a' + n })],
      ['a' + n, { date: d(n), kind: 'run', name: 'Run', min: 30, easyMin, hardMin: 28 - easyMin, ...o }],
    ],
    line = (...r) =>
      tell({ plan: new Map(r.map((x) => x[0])), acts: new Map(r.map((x) => x[1])) }).coach.filter((c) =>
        /easy run/.test(c.title),
      );
  const [good] = line(done(20, 25), done(22, 27), done(26, 26), done(10, 0));
  assert.ok(good.good);
  assert.equal(
    good.text,
    'Your heart rate was in zones 1 and 2 for 78 of 90 minutes in your last 3 easy runs.',
  );
  const bad = line(done(27, 4));
  assert.equal(bad.length, 1);
  assert.ok(!bad[0].good);
  assert.match(bad[0].text, /4 of 30 minutes in your last easy run, so slow down/);
  const all = tell({
    plan: new Map([done(27, 4)[0]]),
    acts: new Map([done(27, 4)[1]]),
  }).coach.map((c) => c.title);
  assert.ok(!all.includes('You did a hard run this past week'), 'not praised as a hard run at the same time');
  assert.deepEqual(line(done(26, 26, { note: 'heart rate is an estimate' })), []);
  assert.deepEqual(line(done(26, 26, { easyMin: undefined })), []);
  assert.deepEqual(line(done(26, 0, { hardMin: 0 })), [], 'no heart rate at all');
  assert.deepEqual(line(done(3, 26), [['q', run(27)], done(27, 0)[1]]), [], 'too long ago');
});
test('coach: a hard run in the coming week is not something to work on', () => {
  const a = acts(act(10, { hardMin: 20 })),
    t = (n) =>
      titles({ acts: new Map([...a, ['x', act(27, { hardMin: 0 })]]), plan: plan({ h: hardRun(n) }) });
  assert.ok(!t(30).some((x) => /last hard run/.test(x)));
  assert.ok(t(28 + 3).every((x) => !/last hard run/.test(x)));
  const next = tell({
    acts: acts(act(28, { effort: 8 })),
    plan: plan({ h: hardRun(29) }),
  }).coach.find((c) => /did a hard run/.test(c.title));
  assert.match(next.text, /Intervals is planned tomorrow, so move it if your legs feel heavy/);
});

const sess = (n, o) => run(n, { garminName: 'Plan · ' + o.title, steps: ['Go'], ...o });
const oldPlan = (status = 'done') =>
  plan({
    a: sess(4, { kind: 'gym', title: 'Gym A', min: 50, status }),
    b: sess(8, { kind: 'gym', title: 'Gym B', min: 50, status }),
    b2: sess(9, { kind: 'gym', title: 'Gym B', steps: ['Skip squats today'], status }),
    x: sess(9, { kind: 'gym', title: 'Gym session', garminName: '', status }),
    e5: sess(5, { title: 'Easy 5 km', min: 32, status }),
    e6: sess(7, { title: 'Easy 6 km', min: 38, status }),
    e7: sess(10, { title: 'Easy 7 km', min: 44, status }),
    i3: sess(6, { title: 'Intervals 3', min: 31, hard: true, status }),
    i4: sess(13, { title: 'Intervals 4', min: 38, hard: true, status }),
    t: sess(17, { title: '5 km time trial', min: 40, hard: true, status }),
  });
const trialDone = new Map([['g', { date: d(17), kind: 'run', min: 27, hardMin: 22 }]]);
test('propose: nothing while something is planned, or without a plan to copy', () => {
  assert.equal(propose(none, none, NOW).length, 0);
  assert.equal(propose(plan({ e: run(5), g: gym(1) }), none, NOW).length, 0);
  assert.equal(propose(plan({ e: run(1), g: gym(1) }), none, NOW).length, 0);
});
test('propose: four safe weeks from sessions Garmin already knows', () => {
  for (const [p, now, a] of [
    [oldPlan(), d(17), trialDone],
    [oldPlan(), d(18), trialDone],
    [oldPlan(), d(21), trialDone],
    [oldPlan('planned'), d(18), none],
    [oldPlan(), d(30), none],
  ]) {
    const list = plain(propose(p, a, now)),
      known = new Set([...p.values()].map((x) => x.garminName)),
      weeks = {},
      dates = list.map(([, x]) => x.date);
    assert.ok(list.length >= 14 && list.length <= 16);
    assert.equal(new Set(dates).size, dates.length, 'one a day at most');
    assert.ok(dates[0] > now);
    if (a.size) assert.ok(dates[0] >= d(19), 'a day of rest after the time trial');
    for (const [id, x] of list) {
      assert.ok(!p.has(id));
      assert.ok(x.garminName && known.has(x.garminName));
      assert.deepEqual(
        [x.garmin, x.status, x.oldDate, x.doneBy],
        ['pending', 'planned', undefined, undefined],
      );
      assert.ok(!x.steps.includes('Skip squats today'));
      (weeks[mon(x.date)] ??= []).push(x);
    }
    const w = Object.values(weeks);
    assert.equal(w.length, 4);
    assert.deepEqual(
      w.map((x) => x.filter((y) => y.hard).length),
      [0, 1, 1, 1],
    );
    assert.equal(list.at(-1)[1].title, '5 km time trial');
    // No session clashes with its neighbours, and the longest run never grows by more than a step.
    const all = new Map([...p, ...list]);
    for (const [id, x] of list) assert.equal(clash(all, a, id, x.date, now), '', `${x.title} on ${x.date}`);
    const long = w
      .slice(0, 3)
      .map((x) => Math.max(...x.filter((y) => y.kind === 'run' && !y.hard).map((y) => y.min)));
    assert.ok(
      long.every((m, i) => !i || m - long[i - 1] <= 6),
      String(long),
    );
    assert.equal(propose(all, a, now).length, 0, 'not offered again once it is in the plan');
  }
});
test('propose: after four weeks without training it starts small', () => {
  const t = plain(propose(oldPlan('planned'), none, d(18))).map(([, x]) => x.title);
  assert.ok(t.indexOf('Intervals 3') > 0 && t.indexOf('Intervals 3') < t.indexOf('Intervals 4'));
  assert.ok(
    t.indexOf('Easy 5 km') < t.indexOf('Easy 6 km') && t.indexOf('Easy 6 km') < t.indexOf('Easy 7 km'),
  );
});
test('coach: points to the suggestion, and does not complain about its light first week', () => {
  const p = oldPlan(),
    say = (q, now) => plain(coachText({ plan: q, acts: trialDone, series: {}, goal: 160, now })).coach;
  const t = say(p, d(18));
  assert.match(t[0].text, /add the next four weeks/);
  assert.ok(!t.some((c) => /None is planned/.test(c.text)));
  const q = new Map([...p, ...propose(p, trialDone, d(18))]);
  assert.equal(say(q, d(18))[0].title, 'This is a light week on purpose');
});
