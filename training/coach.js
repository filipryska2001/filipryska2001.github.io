// Coaching: hints about the plan, missed sessions, and texts worked out from the data when no fresh ones are written.
// Everything except the last part is pure: it gets its data as arguments, so tests/coach.test.js can check it.

// Rules used here, and where they come from:
// - A hard run needs about 48 hours after leg strength work. Doma et al. 2019, Sports Medicine - Open,
//   https://link.springer.com/10.1186/s40798-019-0195-y
// - 48 to 72 hours between high-intensity sessions. American Council on Exercise, 2025,
//   https://www.acefitness.org/continuing-education/certified/june-2025/8891/
// - A run comes before leg gym on the same day, whatever its pace, with half a day between them if possible.
//   James Cook University, 2019, https://www.jcu.edu.au/news/releases/2019/april/how-to-combine-leg-day-with-running
//   The same page says strength work can tire the legs for several days, so two leg days in a row get a mild hint.
// The plan works in whole days, so only the day right before and right after a session count as too close.
const TRIAL = /time trial|\brace\b/i;
const LEGS = /squat|deadlift|lunge|leg (press|curl|extension|day)|\blegs\b|hip thrust|full body/i,
  // Minutes in heart rate zones 4 and 5. Zone 3 counts in neither easyMin nor hardMin.
  HARD_MIN = 10, // makes any run a hard one, the same limit the Garmin import uses
  HARD_PLANNED = 5, // enough when the plan asked for a hard run, because the heart rate rises late in short repeats
  estimated = (a) => /estimate/i.test(a.note || ''),
  // Was there a heart rate at all? Without one the import writes 0 easy and 0 hard minutes.
  measured = (a) =>
    !estimated(a) && a.hardMin != null && (+a.hr > 0 || (+a.easyMin || 0) + (+a.hardMin || 0) > 0),
  isLegs = (p) =>
    p.kind === 'gym' &&
    [p.title, p.garminName, ...(p.steps || []).filter((s) => !/skip/i.test(s))].some((s) =>
      LEGS.test(s || ''),
    ),
  // p is the planned session it finished, if there was one.
  isHard = (a, p) =>
    a.kind !== 'gym' &&
    (+a.effort
      ? +a.effort >= 7
      : measured(a)
        ? +a.hardMin >= (p?.hard ? HARD_PLANNED : HARD_MIN)
        : !!p?.hard),
  // A run that was meant to be easy but was not: less than half of it in zones 1 and 2, or enough hard minutes.
  tooFast = (a) => measured(a) && a.easyMin != null && (+a.easyMin < a.min / 2 || +a.hardMin >= HARD_MIN);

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
        hard: a ? isHard(a, p) : !!p.hard,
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
// Which planned session each training finished.
const finished = (plan, acts) =>
  new Map([...plan.values()].filter((p) => p.doneBy).map((p) => [acts.get(p.doneBy), p]));
// One short sentence when a session does not fit well on a day, or '' when it does.
function clash(plan, acts, id, date, now) {
  const p = plan.get(id),
    at = (n) => onDay(plan, acts, add(date, n), id, now),
    same = at(0)[0],
    me = { hard: !!p.hard, run: p.kind === 'run', legs: isLegs(p) };
  if (same?.done) return `You already did a training that day: ${same.title}.`;
  if (same) {
    const runFirst = (me.run && same.legs) || (me.legs && same.kind === 'run');
    return (
      `${same.title} is on the same day, about ${hm(+p.min + same.min)} in total.` +
      (runFirst ? ' Do the run first, and the gym later in the day.' : '')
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
    const b = before.find((x) => x.legs),
      g = b || after.find((x) => x.legs);
    if (g)
      return `${g.title} also trains your legs the day ${b ? 'before' : 'after'}, so go easier on your legs.`;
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
// The day after a hard training: a hard session, or leg gym when it was very hard. The same limits as adapt() has for a
// training you log yourself. The one from Garmin only gets an offer, because nobody asked for a change.
function ease(plan, acts, id, now) {
  const a = acts.get(id),
    done = a && [...plan.values()].find((p) => p.doneBy === id),
    very = +a?.effort >= 9,
    date = a && add(a.date, 1);
  if (!a || date < now || !(very || isHard(a, done))) return null;
  const [k, p] =
    [...plan]
      .filter(([, q]) => q.status === 'planned' && q.date === date && (q.hard || (very && isLegs(q))))
      .sort((x, y) => !!y[1].hard - !!x[1].hard)[0] || [];
  if (!p) return null;
  const day = clearDay(plan, acts, k, date, now);
  return {
    id: k,
    day,
    text:
      `${p.title} is ${wd(date, now)}, and ` +
      (p.hard ? 'that makes two hard days in a row.' : 'your legs may still feel heavy then.') +
      (day ? '' : ' No clearer day is close by, so take it easy then or drop it.'),
  };
}
// The button that goes with it. app.js moves a session for every button with a day, and offers to undo it.
const moveTo = ({ id, day }) =>
  day
    ? `<button type="button" data-day="${E(day)}" data-id="${E(id)}">Move it to ${E(wd(day).replace(/^on /, ''))}</button>`
    : '';
// The latest session of the past days that did not happen, with the easiest way to go on.
function missedOne(plan, acts, now) {
  const all = [...plan]
    .filter(
      ([, p]) => p.status === 'planned' && p.date < now && gap(p.date, now) <= (TRIAL.test(p.title) ? 4 : 3),
    )
    .sort((a, b) => (a[1].date < b[1].date ? 1 : -1));
  if (!all.length) return null;
  const [id, p] = all[0],
    nextSame = [...plan.values()]
      .filter((q) => q.status === 'planned' && q.date >= now && q.kind === p.kind && !!q.hard === !!p.hard)
      .sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    day = clearDay(plan, acts, id, now, now, 4),
    // Two of the same close together adds little, so then letting it go is the simpler choice.
    letGo = !!nextSame && (!day || gap(day, nextSame.date) <= 1);
  // There is nothing to do about it then, so it is said for two days and not all week.
  if (letGo && gap(p.date, now) > 2) return null;
  return { id, p, day: letGo ? '' : day, next: letGo ? nextSame : null };
}

// Were the easy runs easy? Looks at the last three runs that were planned easy, from the past three weeks, and
// only at measured heart rate. Easy means at least half of the time in zones 1 and 2, and a newest run that was not hard.
function easyRuns(plan, acts, now) {
  const runs = [...plan.values()]
    .filter((p) => p.kind === 'run' && !p.hard && p.status === 'done')
    .map((p) => acts.get(p.doneBy))
    .filter(
      (a) => a?.kind === 'run' && measured(a) && a.easyMin != null && a.date <= now && gap(a.date, now) <= 21,
    )
    .sort((a, b) => (a.date < b.date ? 1 : -1))
    .slice(0, 3);
  if (!runs.length) return null;
  const total = runs.reduce((t, a) => t + +a.min, 0),
    calm = Math.min(
      total,
      runs.reduce((t, a) => t + +a.easyMin, 0),
    ),
    many = runs.length > 1;
  // The minutes together can be fine while the newest run was a hard one, and then that one is what counts.
  if (calm >= total / 2 && +runs[0].hardMin >= HARD_MIN)
    return {
      good: false,
      ids: new Set([runs[0]]),
      title: 'Your last easy run was faster than easy',
      text: `Your heart rate was in the hard zones 4 and 5 for ${Math.round(runs[0].hardMin)} of ${Math.round(runs[0].min)} minutes. Slow down or walk for a minute when it climbs.`,
    };
  const good = calm >= total / 2;
  return {
    good,
    ids: new Set(runs),
    title: good
      ? `Your easy ${many ? 'runs were' : 'run was'} easy`
      : `Your easy ${many ? 'runs were' : 'run was'} faster than easy`,
    text:
      `Your heart rate was in the easy zones 1 and 2 for ${Math.round(calm)} of ${Math.round(total)} minutes in your last ${many ? runs.length + ' easy runs' : 'easy run'}` +
      (good ? '.' : '. Slow down or walk for a minute when it climbs.'),
  };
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
    // The key says what a point is about, so advice.js can rank it and add the research behind it.
    tell = (key, good, title, text) => out.coach.push({ key, good, title, text }),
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
    out.headline = `You trained ${hm(avg)} a week on average over the last ${weeks.length > 1 ? weeks.length + ' full weeks' : 'full week'}, ${avg >= goal ? 'which reaches your goal of' : 'and your goal is'} ${hm(goal)}`;
  }
  const done = minutes(w, add(w, 7)),
    left = todo.filter((p) => p.date < add(w, 7)),
    ahead = left.reduce((t, p) => t + +p.min, 0),
    offered = !todo.length && propose(plan, acts, now).length > 0,
    // The first week of the suggested plan is light on purpose, so it is no reason to complain.
    week1 = [...plan.values()].filter((p) => p.offer && mon(p.date) === w && p.status !== 'skipped'),
    light =
      week1.length > 0 &&
      week1.every((p) => p.status === 'done' || p.date >= now) &&
      ![...plan.values()].some((p) => p.offer === week1[0].offer && p.date < w),
    sum = !done
      ? `The plan has ${hm(ahead)} this week.`
      : `You have done ${hm(done)}${ahead ? `, and the plan has ${hm(ahead)} more this week` : ' and nothing more is planned'}.`;
  if (done >= goal)
    tell(
      'goal',
      true,
      'You reached your weekly goal',
      `You trained ${hm(done)} this week. Your goal is ${hm(goal)}.`,
    );
  else if (done + ahead >= goal)
    tell('goal', true, 'This week can reach your goal', `${sum} Your goal is ${hm(goal)}.`);
  else if (offered)
    tell(
      'plan',
      false,
      'Nothing is planned right now',
      `${done ? `You have done ${hm(done)} this week. ` : ''}You can add the next four weeks at the top of the page.`,
    );
  else if (light) tell('goal', true, 'This is a light week on purpose', `${sum} Your goal is ${hm(goal)}.`);
  else if (done + ahead >= goal * 0.9)
    tell('goal', true, 'This week comes close to your goal', `${sum} Your goal is ${hm(goal)}.`);
  else if (!done && !ahead)
    tell('plan', false, 'Nothing is planned this week', `Your goal is ${hm(goal)} a week.`);
  else
    tell(
      'plan',
      false,
      'The plan is below your goal this week',
      `${sum} That is ${hm(goal - done - ahead)} less than your goal.`,
    );
  // Days since the last hard run. Runs without a measured heart rate or an effort cannot be judged.
  const planned = finished(plan, acts),
    runs = A.filter((a) => a.kind === 'run' && (+a.effort || measured(a) || planned.get(a)?.hard)),
    lastHard = runs
      .filter((a) => isHard(a, planned.get(a)))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .at(-1),
    hard = lastHard?.date,
    soon = todo.filter((p) => p.hard && p.kind === 'run').sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    since = hard && gap(hard, now),
    easy = easyRuns(plan, acts, now),
    nextRun = todo.filter((p) => p.kind === 'run').sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    // The day after a hard run is not for another one. Without a next run there is nothing to say about it.
    then =
      since < 2 && nextRun
        ? !nextRun.hard
          ? ' Keep the next run easy.'
          : gap(hard, nextRun.date) < 2
            ? ` ${nextRun.title} is planned ${wd(nextRun.date, now)}, so move it if your legs feel heavy.`
            : ''
        : '';
  // A run that was meant to be easy is not good news as a hard one, and the line about easy runs covers it.
  if (hard && since <= 7 && easy && !easy.good && easy.ids.has(lastHard)) {
  } else if (hard && since <= 7)
    tell(
      'hard',
      true,
      'You did a hard run this past week',
      `It was on ${day(hard)}${+lastHard.effort ? `, with an effort of ${lastHard.effort} of 10` : measured(lastHard) ? `, with ${Math.round(lastHard.hardMin)} minutes in the hard heart rate zones 4 and 5` : ''}.${then}`,
    );
  // A hard run in the coming days is in the plan already, so there is nothing to work on.
  else if (runs.length && (!hard || since > 10) && !offered && !(soon && gap(now, soon.date) <= 10))
    tell(
      'nohard',
      false,
      hard ? `Your last hard run was ${since} days ago` : 'No hard run in your data yet',
      soon ? `The next one is ${soon.title} on ${day(soon.date)}.` : 'None is planned right now.',
    );
  if (easy) tell('easy', easy.good, easy.title, easy.text);
  // Bedtime: the last seven recorded nights against the three weeks before.
  const N = (series.nights || []).filter((n) => n.d <= now && Number.isFinite(+n.bed) && !series.calm?.[n.d]),
    recent = N.filter((n) => gap(n.d, now) < 10).slice(-7),
    older = recent.length ? N.filter((n) => n.d < recent[0].d && gap(n.d, recent[0].d) <= 21) : [];
  if (recent.length >= 4 && older.length >= 7) {
    const a = Math.round(average(recent.map((n) => +n.bed))),
      diff = a - Math.round(average(older.map((n) => +n.bed))),
      base = `Over your last ${recent.length} recorded nights you fell asleep at ${clock(a)} on average`;
    if (diff >= 20)
      tell(
        'bed',
        false,
        'You fall asleep later',
        `${base}, ${hm(diff)} later than in the three weeks before.`,
      );
    else if (diff <= -20)
      tell(
        'bed',
        true,
        'You fall asleep earlier',
        `${base}, ${hm(-diff)} earlier than in the three weeks before.`,
      );
    else if (a <= -30) tell('bed', true, 'Your bedtime is steady', `${base}.`);
    else tell('bed', false, 'You fall asleep after 23:30', `${base}. Your target is 23:30.`);
  }
  // Resting heart rate: three days against the days before. HRV: Garmin's 7-day average against your own range.
  const { r3, r0, h, known, low, up } = signs(series, now);
  if (low)
    tell(
      'hrv',
      false,
      'Your heart rate variability is below your usual range',
      `The 7-day average is ${h.week} ms, and your usual range is ${h.low} to ${h.high}. If you also feel tired, do an easy session in place of a hard one.`,
    );
  if (up >= 4)
    tell(
      'rhr',
      false,
      'Your resting heart rate is up',
      `It was ${Math.round(average(r3.map((r) => +r.v)))} over the last three days, against ${Math.round(average(r0.map((r) => +r.v)))} before. An easy day is a good choice if you feel tired.`,
    );
  if (!series.calm?.[now] && known && !low && +h.week <= +h.high && up !== false && up < 4)
    tell(
      'recovery',
      true,
      'Your recovery numbers look normal',
      `Your heart rate variability is within your usual range, and your resting heart rate is about the same as before.`,
    );
  // The line at the top of the page appears only when it can change what you do today.
  const night = N.at(-1),
    due = todo.find((p) => p.date === now);
  if (due && night?.d === now && slept(night) < 6)
    out.today = {
      date: now,
      title: 'Short night',
      text: `You slept ${hm(Math.round(slept(night) * 60))}. If you feel tired, move ${due.title} to another day.`,
    };
  return out;
}

// Hours asleep in a night and in the naps of the day after it. Sleep needs are counted over 24 hours, and naps of 30 to 60
// minutes helped athletes, also after a normal night (Mesas 2023, pubmed.ncbi.nlm.nih.gov/36690376).
const slept = (n) => +n.h + (+n.nap || 0) / 60;
// The signs of a body that has not recovered. The advice and the readiness score both use them.
// series.calm holds single days you told Claude about: { day: { why, hold, title, text } }. Such a day holds back the day
// itself, and it is left out of what is normal for you, so one night does not change the days after it.
function signs(series, now) {
  const calm = series.calm || {},
    R = (series.rhr || []).filter((r) => r.d <= now && gap(r.d, now) <= 21 && !calm[r.d]),
    r3 = R.slice(-3),
    r0 = R.slice(0, -3),
    // Garmin's 7-day average is from its newest night and has that one night in it. So for an earlier day, or with such a
    // night in the week, it is worked out again.
    week = (series.hrvs || []).filter((x) => x.d <= now && gap(x.d, now) < 7 && !calm[x.d]),
    odd = series.hrv?.d > now || Object.keys(calm).some((d) => d <= now && gap(d, now) < 7),
    h = {
      ...series.hrv,
      ...(odd && week.length >= 3 && { week: Math.round(average(week.map((x) => +x.v))) }),
    },
    known = +h.week > 0 && +h.low > 0,
    low = known && +h.week < +h.low,
    up =
      r3.length === 3 &&
      r0.length >= 7 &&
      gap(r3[2].d, now) <= 3 &&
      average(r3.map((r) => +r.v)) - average(r0.map((r) => +r.v));
  return { r3, r0, h, known, low, up };
}

// Planned against done. Each session in the plan has its expected load, on the same scale as Garmin's load, and its km.
// app.coach.weeks holds what each week was planned to be, so a dropped session still counts as planned.
// Garmin's training load, or a rough stand-in from the minutes for trainings without one.
const strain = (a) => +a.load || (+a.min || 0) * (a.kind === 'gym' ? 1.2 : a.kind === 'run' ? 4 : 2),
  // A session without a number of its own, for example one from the four-week suggestion.
  expected = (p) =>
    Number.isFinite(+p.load) && p.load != null
      ? +p.load
      : Math.round((+p.min || 0) * (p.kind === 'gym' ? 0.5 : p.hard ? 2.5 : 1.4)),
  sumOf = (L, f) => L.reduce((t, x) => t + f(x), 0);
// From day `a` to day `b`. What is planned for today counts once it is done, so the morning does not look behind.
function against(plan, acts, a, b, now) {
  const P = [...plan.values()].filter(
      (p) => p.status !== 'skipped' && p.date >= a && p.date <= b && (p.date < now || p.status === 'done'),
    ),
    A = [...acts.values()].filter((x) => x.date >= a && x.date <= b && x.date <= now),
    km = (x) => (x.kind === 'run' ? +x.km || 0 : 0);
  return {
    planned: sumOf(P, expected),
    done: Math.round(sumOf(A, strain)),
    plannedKm: sumOf(P, km),
    doneKm: sumOf(A, km),
    plannedMin: sumOf(P, (p) => +p.min || 0),
    doneMin: sumOf(A, (x) => +x.min || 0),
  };
}
// One week: the whole plan for it (load, km, min), and `soFar` with planned and done up to now.
function weekPlan(plan, acts, coach, w, now) {
  const own = (coach?.weeks || []).find((x) => x.w === w),
    P = [...plan.values()].filter((p) => p.status !== 'skipped' && mon(p.date) === w);
  if (!own && !P.length) return null;
  return {
    w,
    kind: own?.kind || '',
    load: own?.load ?? sumOf(P, expected),
    km: own?.km ?? sumOf(P, (p) => (p.kind === 'run' ? +p.km || 0 : 0)),
    min: own?.min ?? sumOf(P, (p) => +p.min || 0),
    soFar: against(plan, acts, w, add(w, 6), now),
  };
}
// Minutes to aim for in a week: what the coach planned, or your fixed weekly goal without a plan for it.
const weekGoal = (w) =>
  (S.app.get('coach')?.weeks || []).find((x) => x.w === w)?.min || +S.app.get('summary')?.weekTarget || 160;

// The parts that touch the page.
function summaryNow() {
  const s = S.app.get('summary') || {},
    series = S.app.get('series') || {},
    now = today();
  if (isFresh(s, S.acts, series, now)) {
    // You changed the plan after the text for today was written, so what it says about other days may be wrong.
    const from = new Date(s.writtenAt || s.today?.date + 'T00:00:00'),
      changed = [...S.changes].some(([id, c]) => /-\d{13}$/.test(id) && new Date(c.at) > from);
    if (!changed || !s.today) return s;
    const text = sentences(s.today.text).filter((t) => !/tomorrow|day\b/i.test(t.replace(/today/gi, '')));
    return { ...s, today: { ...s.today, text: text.join(' ') } };
  }
  // What to do today is in the advice card, so only a written text shows at the top of the page.
  return {
    ...s,
    ...coachText({ plan: S.plan, acts: S.acts, series, goal: weekGoal(mon(now)), now }),
    today: null,
  };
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
