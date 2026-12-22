// Coaching: hints about the plan, missed sessions, and texts worked out from the data when no fresh ones are written.
// Everything except the last part is pure: it gets its data as arguments, so tests/coach.test.js can check it.

// Rules used here, and where they come from:
// - A hard run needs about 48 hours after leg strength work. Doma et al. 2019, Sports Medicine - Open,
//   https://link.springer.com/10.1186/s40798-019-0195-y
// - 48 to 72 hours between high-intensity sessions. American Council on Exercise, 2025,
//   https://www.acefitness.org/continuing-education/certified/june-2025/8891/
// The plan works in whole days, so only the day right before and right after a session count as too close.
const LEGS = /squat|deadlift|lunge|leg (press|curl|extension|day)|\blegs\b|hip thrust|full body/i,
  HARD_MIN = 10, // minutes in heart rate zones 4 and 5, the same limit the Garmin import uses
  estimated = (a) => /estimate/i.test(a.note || ''),
  isLegs = (p) =>
    p.kind === 'gym' &&
    [p.title, p.garminName, ...(p.steps || []).filter((s) => !/skip/i.test(s))].some((s) =>
      LEGS.test(s || ''),
    ),
  isHard = (a) => a.kind !== 'gym' && (+a.effort ? +a.effort >= 7 : !estimated(a) && +a.hardMin >= HARD_MIN);

// What is on a day: sessions still to come and trainings already done. Missed and dropped sessions do not count.
function onDay(plan, acts, date, skip, now) {
  const out = [],
    used = new Set();
  for (const [id, p] of plan) {
    if (p.doneBy) used.add(p.doneBy);
    if (id === skip || p.date !== date) continue;
    const a = acts.get(p.doneBy);
    if (p.status === 'done')
      out.push({
        title: p.title,
        kind: p.kind,
        min: +(a || p).min,
        hard: a && (a.effort || a.hardMin != null) && !estimated(a) ? isHard(a) : !!p.hard,
        legs: isLegs(p),
        done: true,
      });
    else if (p.status === 'planned' && date >= now)
      out.push({ title: p.title, kind: p.kind, min: +p.min, hard: !!p.hard, legs: isLegs(p) });
  }
  for (const [id, a] of acts)
    if (a.date === date && !used.has(id))
      out.push({ title: a.name, kind: a.kind, min: +a.min, hard: isHard(a), legs: false, done: true });
  return out;
}
// One short sentence when a session does not fit well on a day, or '' when it does.
function clash(plan, acts, id, date, now) {
  const p = plan.get(id),
    at = (n) => onDay(plan, acts, add(date, n), id, now),
    same = at(0)[0],
    me = { hard: !!p.hard, run: p.kind === 'run', legs: isLegs(p) };
  if (same?.done) return `You already did a training that day: ${same.title}.`;
  if (same) {
    const runFirst = (me.hard && me.run && same.legs) || (me.legs && same.hard && same.kind === 'run');
    return (
      `${same.title} is on the same day, about ${hm(+p.min + same.min)} in total.` +
      (runFirst ? ' Do the run first, while your legs are fresh.' : '')
    );
  }
  const before = at(-1),
    after = at(1);
  if (me.hard) {
    const b = before.find((x) => x.hard),
      a = after.find((x) => x.hard);
    if (b || a)
      return `${(b || a).title} is the day ${b ? 'before' : 'after'}, so that makes two hard days in a row.`;
    const g = me.run && before.find((x) => x.legs);
    if (g) return `${g.title} trains your legs the day before, so they may still feel heavy.`;
  }
  if (me.legs) {
    const r = after.find((x) => x.hard && x.kind === 'run');
    if (r) return `${r.title} is the day after, and your legs may still feel heavy then.`;
  }
  return '';
}
// The nearest day without a clash, at most `reach` days from `date` and never in the past.
function clearDay(plan, acts, id, date, now, reach = 3) {
  for (let i = 0; i <= reach; i++)
    for (const n of i ? [i, -i] : [0]) {
      const d = add(date, n);
      if (d >= now && d !== plan.get(id).date && !clash(plan, acts, id, d, now)) return d;
    }
  return '';
}
function hint(plan, acts, id, date, now) {
  const text = clash(plan, acts, id, date, now);
  const day = text && clearDay(plan, acts, id, date, now),
    home = plan.get(id).date;
  // When the day it came from is as near and fits, undo is the better way and no other day is named.
  const stay =
    day &&
    home >= now &&
    Math.abs(gap(date, home)) <= Math.abs(gap(date, day)) &&
    !clash(plan, acts, id, home, now);
  return { text, day: stay ? '' : day };
}
// The latest session of the past week that did not happen, with the easiest way to go on.
function missedOne(plan, acts, now) {
  const all = [...plan]
    .filter(([, p]) => p.status === 'planned' && p.date < now && gap(p.date, now) <= 7)
    .sort((a, b) => (a[1].date < b[1].date ? 1 : -1));
  if (!all.length) return null;
  const [id, p] = all[0],
    nextSame = [...plan.values()]
      .filter((q) => q.status === 'planned' && q.date >= now && q.kind === p.kind && !!q.hard === !!p.hard)
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    day = clearDay(plan, acts, id, now, now, 4),
    // Two of the same close together adds little, so then letting it go is the simpler choice.
    letGo = !!nextSame && (!day || gap(day, nextSame.date) <= 1);
  return { id, p, day: letGo ? '' : day, next: letGo ? nextSame : null };
}

// Texts from the data. Same shape as the written summary: {headline, today, coach: [{good, title, text}]}.
const average = (a) => a.reduce((t, x) => t + x, 0) / a.length,
  newest = (acts, series, now) =>
    [
      ...[...acts.values()].map((a) => a.date),
      ...['nights', 'rhr'].flatMap((k) => (series[k] || []).map((x) => x.d)),
    ]
      .filter((d) => d <= now)
      .sort()
      .at(-1) || '';
// updatedAt is the time of the last Garmin read, not of the writing, so it cannot tell how old the text is.
// writtenAt is optional. Without it, the day the text for today was written for is used.
function isFresh(summary, acts, series, now) {
  const at = String(summary.writtenAt || summary.today?.date || ''),
    day = at.slice(0, 10),
    time = at.slice(11, 16);
  if (!day || !(summary.coach || []).length || gap(day, now) > 3 || newest(acts, series, now) > day)
    return false;
  return !(time && [...acts.values()].some((a) => a.date === day && a.time > time));
}
function coachText({ plan, acts, series = {}, goal = 160, now }) {
  const A = [...acts.values()].filter((a) => a.date <= now),
    last = newest(acts, series, now),
    out = { headline: '', today: null, coach: [], until: last },
    tell = (good, title, text) => out.coach.push({ good, title, text }),
    day = (d) => fd(d, { weekday: 'long', day: 'numeric', month: 'long' });
  if (!last) return out;
  const current = gap(last, now) <= 3,
    w = mon(now),
    minutes = (from, to) => A.filter((a) => a.date >= from && a.date < to).reduce((t, a) => t + +a.min, 0),
    todo = [...plan.values()].filter((p) => p.status === 'planned' && p.date >= now),
    first = A.map((a) => a.date).sort()[0];
  if (!current) {
    out.headline = `There is no new data since ${day(last)}, so there is nothing new to say yet`;
    return out;
  }
  // Weekly minutes against the goal.
  const weeks = [-4, -3, -2, -1].map((n) => add(w, n * 7)).filter((m) => first && m >= mon(first));
  if (weeks.length) {
    const avg = Math.round(average(weeks.map((m) => minutes(m, add(m, 7)))));
    out.headline = `You trained ${hm(avg)} a week on average over the last ${weeks.length > 1 ? weeks.length + ' full weeks' : 'full week'}, and your goal is ${hm(goal)}`;
  }
  const done = minutes(w, add(w, 7)),
    left = todo.filter((p) => p.date < add(w, 7)),
    ahead = left.reduce((t, p) => t + +p.min, 0);
  if (done >= goal)
    tell(
      true,
      'You reached your weekly goal',
      `You trained ${hm(done)} this week. Your goal is ${hm(goal)}.`,
    );
  else if (done + ahead >= goal)
    tell(
      true,
      'This week can reach your goal',
      `You have done ${hm(done)}, and the plan has ${hm(ahead)} more before Monday. Your goal is ${hm(goal)}.`,
    );
  else
    tell(
      false,
      'This week is below your goal',
      `You have done ${hm(done)}${ahead ? `, and the plan has ${hm(ahead)} more` : ' and nothing more is planned'}. That is ${hm(goal - done - ahead)} short of your goal.`,
    );
  // Days since the last hard run. Runs without a measured heart rate or an effort cannot be judged.
  const runs = A.filter((a) => a.kind === 'run' && (+a.effort || (!estimated(a) && a.hardMin != null))),
    lastHard = runs
      .filter(isHard)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .at(-1),
    hard = lastHard?.date,
    soon = todo.filter((p) => p.hard && p.kind === 'run').sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    since = hard && gap(hard, now),
    plus = soon ? ` ${soon.title} is planned on ${day(soon.date)}.` : '';
  if (hard && since <= 7)
    tell(
      true,
      'You did a hard run this past week',
      `It was on ${day(hard)}${+lastHard.effort ? `, with an effort of ${lastHard.effort} of 10` : `, with ${Math.round(lastHard.hardMin)} minutes in heart rate zones 4 and 5`}.${since < 2 ? ' Keep the next run easy.' : ''}`,
    );
  else if (runs.length && (!hard || since > 10))
    tell(
      false,
      hard ? `Your last hard run was ${since} days ago` : 'No hard run in your data yet',
      (plus || ' None is planned right now.').trim(),
    );
  // Bedtime: the last seven recorded nights against the three weeks before.
  const N = (series.nights || []).filter((n) => n.d <= now && Number.isFinite(+n.bed)),
    recent = N.filter((n) => gap(n.d, now) < 10).slice(-7),
    older = recent.length ? N.filter((n) => n.d < recent[0].d && gap(n.d, recent[0].d) <= 21) : [];
  if (recent.length >= 4 && older.length >= 7) {
    const a = Math.round(average(recent.map((n) => +n.bed))),
      diff = a - Math.round(average(older.map((n) => +n.bed))),
      base = `Over your last ${recent.length} recorded nights you fell asleep at ${clock(a)} on average`;
    if (diff >= 20)
      tell(false, 'You fall asleep later', `${base}, ${hm(diff)} later than in the three weeks before.`);
    else if (diff <= -20)
      tell(true, 'You fall asleep earlier', `${base}, ${hm(-diff)} earlier than in the three weeks before.`);
    else if (a <= -30) tell(true, 'Your bedtime is steady', `${base}.`);
    else tell(false, 'Your bedtime is still late', `${base}. Your target is 23:30.`);
  }
  // Resting heart rate: three days against the days before. HRV: Garmin's 7-day average against your own range.
  const R = (series.rhr || []).filter((r) => r.d <= now && gap(r.d, now) <= 21),
    r3 = R.slice(-3),
    r0 = R.slice(0, -3),
    h = series.hrv || {},
    known = +h.week > 0 && +h.low > 0,
    low = known && +h.week < +h.low,
    up =
      r3.length === 3 &&
      r0.length >= 7 &&
      gap(r3[2].d, now) <= 3 &&
      average(r3.map((r) => +r.v)) - average(r0.map((r) => +r.v));
  if (low)
    tell(
      false,
      'Your HRV is below your usual range',
      `The 7-day average is ${h.week} ms and your range is ${h.low} to ${h.high}. If you also feel tired, swap a hard session for an easy one.`,
    );
  if (up >= 4)
    tell(
      false,
      'Your resting heart rate is up',
      `It was ${Math.round(average(r3.map((r) => +r.v)))} over the last three days, against ${Math.round(average(r0.map((r) => +r.v)))} before. An easy day is a good choice if you feel tired.`,
    );
  if (known && !low && +h.week <= +h.high && up !== false && up < 4)
    tell(
      true,
      'Your recovery numbers look normal',
      `Your HRV is within your usual range, and your resting heart rate is about the same as before.`,
    );
  // The line at the top of the page appears only when it can change what you do today.
  const night = N.at(-1),
    due = todo.find((p) => p.date === now);
  if (due && night?.d === now && +night.h < 6)
    out.today = {
      date: now,
      title: 'Short night',
      text: `You slept ${hm(Math.round(night.h * 60))}. If you feel tired, move ${due.title} to another day.`,
    };
  return out;
}

// The parts that touch the page.
function summaryNow() {
  const s = S.app.get('summary') || {},
    series = S.app.get('series') || {},
    now = today();
  if (isFresh(s, S.acts, series, now)) return s;
  return { ...s, ...coachText({ plan: S.plan, acts: S.acts, series, goal: +s.weekTarget || 160, now }) };
}
function showMissed() {
  const m = missedOne(S.plan, S.acts, today());
  $('missed').hidden = !m;
  if (!m) return;
  const { id, p, day, next: n } = m;
  $('missed').innerHTML =
    `<span>${E(p.title)} on ${E(fd(p.date, { weekday: 'long' }))} is still open.${n ? ` Your next ${n.kind === 'gym' ? 'gym session' : n.kind === 'run' ? (n.hard ? 'hard run' : 'easy run') : 'one like it'} is ${E(wd(n.date))}, so you can let this one go.` : ''}</span>` +
    (day ? `<button data-day="${E(day)}" data-id="${E(id)}">Do it ${E(wd(day))}</button>` : '') +
    `<button data-skip="${E(id)}">Drop it</button>`;
}
