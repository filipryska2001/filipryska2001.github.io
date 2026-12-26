// A short look back at a week, under the week itself: what you did, one thing that went well, one thing to do next.
// It shows for every past week you page back to, on Sunday when nothing is left, and on Monday for the week before.
const Review = (() => {
  const many = (n, one, more = one + 's') => `${n} ${n === 1 ? one : more}`;
  // Which week to look back at, or '' when it is not the time for it.
  function due(plan, w, now) {
    if (w < mon(now)) return w;
    if (w > mon(now)) return '';
    if (now === mon(now)) return add(w, -7);
    const left = [...plan.values()].some((p) => p.status === 'planned' && p.date === now);
    return now === add(w, 6) && !left ? w : '';
  }
  function build(plan, acts, w, now, goal = 160) {
    const inside = (d, m) => d >= m && d < add(m, 7),
      A = [...acts].filter(([, a]) => inside(a.date, w)).sort((x, y) => (x[1].date < y[1].date ? -1 : 1)),
      total = (m) => [...acts.values()].reduce((t, a) => t + (inside(a.date, m) ? +a.min || 0 : 0), 0),
      day = (d) => fd(d, { weekday: 'long' }),
      sum = total(w),
      was = total(add(w, -7)),
      runs = A.filter(([, a]) => a.kind === 'run'),
      gyms = A.filter(([, a]) => a.kind === 'gym'),
      other = A.length - runs.length - gyms.length,
      planned = (id) => [...plan.values()].find((p) => p.doneBy === id),
      // Runs where most minutes were easy, and runs that were meant to be easy but were not.
      easy = runs.map(([id, a]) => ({ id, a, z: Detail.easy(a), p: planned(id) })).filter((r) => r.z),
      calm = easy.find((r) => !r.p?.hard && r.z.low >= r.z.high && !tooFast(r.a)),
      fast = easy.find((r) => r.p && !r.p.hard && tooFast(r.a)),
      // An easy run that got hard is not praised as a hard run.
      hard = runs.find(([id, a]) => {
        const p = planned(id);
        return p ? p.hard && isHard(a, p) : isHard(a) || Detail.mixed(a);
      }),
      fitter = runs.find(([id, a]) => Detail.compare(a, Detail.similar(plan, acts, id)).fitter),
      parts = [
        runs.length && many(runs.length, 'run'),
        gyms.length && many(gyms.length, 'gym session'),
        other && many(other, 'other training'),
      ].filter(Boolean),
      did = A.length
        ? `You trained ${hm(sum)}, with ${parts.join(' and ').replace(/ and (?=.* and )/, ', ')}.`
        : 'There were no trainings.',
      well = !A.length
        ? ''
        : sum >= goal
          ? `You reached your goal of ${hm(goal)}.`
          : fitter
            ? `Your run on ${day(fitter[1].date)} took less effort than usual for its pace.`
            : hard
              ? `You did a hard run on ${day(hard[1].date)}.`
              : calm
                ? `You kept most of your run on ${day(calm.a.date)} easy.`
                : was && sum - was >= 20
                  ? `You trained ${hm(sum - was)} more than the week before.`
                  : runs.length && gyms.length
                    ? 'You did both running and gym.'
                    : A.length > 1
                      ? `You trained on ${many(new Set(A.map(([, a]) => a.date)).size, 'day')}.`
                      : `You made time to train on ${day(A[0][1].date)}.`;
    // Advice only makes sense for the week that comes next.
    const n = add(w, 7);
    if (now >= add(n, 7) || now < add(w, 6)) return { did, well, todo: '' };
    const P = [...plan.values()]
        .filter((p) => p.status === 'planned' && inside(p.date, n) && p.date >= now)
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
      ahead = P.reduce((t, p) => t + (+p.min || 0), 0) + total(n),
      short = Math.ceil((goal - ahead) / 5) * 5,
      soft = P.find((p) => p.kind === 'run' && !p.hard),
      sharp = P.find((p) => p.kind === 'run' && p.hard),
      todo = !P.length
        ? total(n)
          ? ''
          : 'Nothing is planned yet. You can add four weeks at the top.'
        : fast && soft
          ? `On ${day(soft.date)}, run ${soft.title} so slowly that you can still talk.`
          : short > 0 && short <= 60
            ? `The plan has ${hm(ahead)}. An extra ${Math.max(20, short)} minutes would bring you to your goal.`
            : sharp && !hard
              ? `${sharp.title} on ${day(sharp.date)} is your next hard run, so keep that day free for it.`
              : `Start with ${P[0].title} on ${day(P[0].date)}. The plan has ${hm(ahead)} in total.`;
    return { did, well, todo };
  }
  const box = document.createElement('div');
  box.id = 'wrev';
  $('lanes').after(box);
  // Not under a month, because it is about one week.
  function draw(off) {
    const t = today(),
      w = due(S.plan, week, t),
      first = [...S.acts.values()].reduce((m, a) => (a.date < m ? a.date : m), t);
    // Before the first training there is nothing to look back at.
    box.hidden = off || !w || w < mon(first) || !S.acts.size;
    if (box.hidden) return;
    const r = build(S.plan, S.acts, w, t, +S.app.get('summary')?.weekTarget || 160),
      line = (k, v) => (v ? `<p><b>${k}</b> ${E(v)}</p>` : '');
    box.innerHTML =
      `<h3>${w === week ? 'The week in short' : 'Last week in short'}</h3><p>${E(r.did)}</p>` +
      line('Went well:', r.well) +
      line(t >= add(w, 7) ? 'This week:' : 'Next week:', r.todo);
  }
  return { due, build, draw };
})();
