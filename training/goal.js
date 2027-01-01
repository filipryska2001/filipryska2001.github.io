// One line under the week: how long until the next time trial or race in the plan.
function goal() {
  unoffer();
  const t = today(),
    P = [...S.plan.values()].filter((p) => p.status === 'planned' && p.date >= t),
    g = P.filter((p) => TRIAL.test(p.title)).sort((a, b) => (a.date < b.date ? -1 : 1))[0],
    n = g ? gap(t, g.date) : 0,
    k = g ? P.filter((p) => p.date < g.date).length : 0;
  $('goal').hidden = n < 2 || !k;
  if (n >= 2)
    $('goal').textContent =
      `${g.title} on ${fd(g.date, { weekday: 'long', day: 'numeric', month: 'long' })}, in ${n < 14 ? n + ' days' : 'about ' + Math.round(n / 7) + ' weeks'}. You have ${k} ${k === 1 ? 'training' : 'trainings'} before it.`;
}

// When nothing is planned any more: a suggestion for the next four weeks. Pure, so tests/coach.test.js can check it.
// It repeats the shape of the plan before (gym on Monday and Friday, runs on Wednesday and Sunday) and only uses
// sessions that were in that plan, so every one has its workout in Garmin. Small steps on purpose:
// - Week 1 is light and has no hard run. Weeks 2 and 3 have one each. Week 4 is light and ends with the time trial.
// - The runs start at what you really did, and grow by one step a week at most.
const OFFER_DAYS = [0, 2, 4, 6];
function propose(plan, acts, now) {
  const all = [...plan.values()].filter((p) => p.title && p.status !== 'skipped');
  if (!all.length || [...plan.values()].some((p) => p.status === 'planned' && p.date >= now)) return [];
  // The newest version of each session, not one with steps written for a certain day.
  const kinds = (test) => {
      const by = new Map();
      for (const p of all.filter(test).sort((a, b) => (a.date < b.date ? -1 : 1)))
        if (!(p.steps || []).some((s) => DAYWORD.test(s))) by.set(p.title, p);
      return [...by.values()];
    },
    run = (hard) => (p) => p.kind === 'run' && !!p.hard === hard && !TRIAL.test(p.title),
    size = (a, b) => a.min - b.min,
    gyms = kinds((p) => p.kind === 'gym' && p.garminName)
      .sort((a, b) => (a.title < b.title ? -1 : 1))
      .slice(0, 2),
    easy = kinds(run(false)).sort(size),
    hard = kinds(run(true)).sort(size),
    trial = kinds((p) => p.kind === 'run' && TRIAL.test(p.title)).at(-1);
  if (!gyms.length || !easy.length || !hard.length) return [];
  // The biggest one you did, as a place in the list, or 0 when you did none.
  const did = (list) =>
      Math.max(
        0,
        list.findLastIndex((p) => all.some((q) => q.title === p.title && q.status === 'done')),
      ),
    at = (list, i) => list[Math.min(i, list.length - 1)],
    long = Math.min(1, did(easy)),
    reps = did(hard),
    tried = trial && all.some((p) => TRIAL.test(p.title) && p.status === 'done');
  // Two days of rest after the last hard training, and never before tomorrow.
  const by = finished(plan, acts),
    last = [...acts.values()]
      .filter((a) => a.date <= now && isHard(a, by.get(a)))
      .map((a) => a.date)
      .sort()
      .at(-1),
    from = [add(now, 1), last ? add(last, 2) : ''].sort().at(-1);
  let w = mon(from);
  if (OFFER_DAYS.filter((n) => add(w, n) >= from).length < 2) w = add(w, 7);
  const lift = 'Use the weights from last time, and a little more where every rep felt good.',
    calm = 'Easy running keeps you fit without making you tired.',
    A = gyms[0],
    B = gyms.at(-1);
  const weeks = [
    [
      [A, lift],
      [easy[0], 'An easy week to start with.'],
      [B, lift],
      [at(easy, long), calm],
    ],
    [
      [A, lift],
      [at(hard, reps), 'The one hard run of this week.'],
      [B, lift],
      [at(easy, long + 1), calm],
    ],
    [
      [A, lift],
      [at(hard, reps + 1), 'The one hard run of this week.'],
      [B, lift],
      [at(easy, long + 2), calm],
    ],
    [
      [A, lift],
      [easy[0], 'Kept short, so you are fresh at the end of the week.'],
      [B, 'Stop every set while you could still do two more reps.'],
      trial
        ? [
            trial,
            tried
              ? 'Compare your time with the last time trial.'
              : 'It shows how fast you are after four weeks.',
          ]
        : [at(easy, long), calm],
    ],
  ];
  return weeks.flatMap((days, i) =>
    days
      .map(([p, why], k) => {
        const date = add(w, i * 7 + OFFER_DAYS[k]),
          { title, kind, min, garminName = '', steps = [] } = p;
        let id = `${date}-${kind}`;
        while (plan.has(id)) id += '-2';
        return [
          id,
          {
            date,
            kind,
            title,
            min,
            hard: !!p.hard,
            garminName,
            steps: [...steps],
            why,
            status: 'planned',
            garmin: 'pending',
            offer: now,
          },
        ];
      })
      .filter(([, p]) => p.date >= from),
  );
}
// Shows the suggestion in the place of the next training, only while nothing is planned.
const spot = (id, after) => {
  let e = $(id);
  if (!e) {
    e = document.createElement('div');
    e.id = id;
    $(after).after(e);
  }
  return e;
};
function offer(open) {
  const list = open ? propose(S.plan, S.acts, today()) : [],
    box = spot('offer', 'nsub');
  box.hidden = !list.length;
  if (!list.length) return false;
  $('head').textContent = 'Your next four weeks';
  $('nsub').textContent = 'Nothing is planned yet. This is a suggestion, built like the weeks before.';
  const weeks = new Map();
  for (const [, p] of list) weeks.set(mon(p.date), [...(weeks.get(mon(p.date)) || []), p]);
  box.innerHTML = `<ol>${[...weeks]
    .map(
      ([m, ps]) =>
        `<li><b>${E(fd(ps[0].date))} to ${E(fd(add(m, 6)))}</b> <span>${E(hm(ps.reduce((t, p) => t + +p.min, 0)))}</span><br>${ps.map((p) => E(p.title)).join(', ')}</li>`,
    )
    .join(
      '',
    )}</ol><button class="main" data-offer>Add these ${list.length} trainings</button><p>Nothing is added until you tap. You can move or drop each one later.</p>`;
  return true;
}
// Takes the suggestion out again. What Garmin already has is dropped, so the calendar there follows.
async function offerBack(ids, noteId) {
  const mine = ids.filter((id) => S.plan.get(id)?.status === 'planned' && S.plan.get(id).offer);
  if (!mine.length) return say('These trainings have changed since then, so they stay as they are.');
  await act(async () => {
    for (const id of mine) {
      const p = S.plan.get(id);
      if (p.garmin === 'pending' && !p.oldDate) await db.doc('plan/' + id).delete();
      else await save('plan/' + id, dropped(p), 'update');
    }
    if (noteId) await db.doc('changes/' + noteId).delete();
    else await note('You took the suggested four weeks out again.');
  }, 'The suggested trainings are out of your plan again.');
}
// For three days after you added the suggestion, or until you did the first training of it, one button undoes it all.
function unoffer() {
  const box = spot('unoffer', 'goal'),
    all = [...S.plan].filter(([, p]) => p.offer && gap(p.offer, today()) <= 3),
    left = all.filter(([, p]) => p.status === 'planned');
  box.hidden = !left.length || all.some(([, p]) => p.status === 'done');
  box.innerHTML = box.hidden ? '' : `<button data-unoffer>Take the new weeks out again</button>`;
}
let offering = false;
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-offer], [data-unoffer]');
  if (!b || offering) return;
  offering = b.disabled = true;
  if ('unoffer' in b.dataset)
    await offerBack([...S.plan].filter(([, p]) => p.offer && gap(p.offer, today()) <= 3).map(([id]) => id));
  else {
    const list = propose(S.plan, S.acts, today()),
      ids = list.map(([id]) => id);
    let noteId;
    if (list.length)
      await act(
        async () => {
          for (const [id, p] of list) await save('plan/' + id, p);
          noteId = await note(
            `You added ${list.length} trainings for the next four weeks, from ${fd(list[0][1].date)} to ${fd(list.at(-1)[1].date)}.`,
          );
        },
        () =>
          say(`${list.length} trainings are in your plan. They go to Garmin ${nextSync()}, if your computer is on with Claude open.`, () =>
            offerBack(ids, noteId),
          ),
      );
  }
  offering = b.disabled = false;
});
