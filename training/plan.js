// The plan: how a training changes it, the next training, the week view.
// The day Garmin's calendar still has. After a second move before the sync that is the first one.
const inGarmin = (p) => (p.garmin === 'pending' && p.oldDate) || p.date;
// Works out how a logged training changes the plan. Returns [id, fields, sentence] rows.
function adapt(plan, a) {
  const out = [],
    P = [...plan].map(([id, p]) => ({ id, ...p })).filter((p) => p.status === 'planned'),
    hard = a.effort >= 7;
  let c = P.filter(
    (p) => p.kind === a.kind && mon(p.date) === mon(a.date) && Math.abs(gap(p.date, a.date)) <= 3,
  );
  if (a.kind === 'run') {
    const s = c.filter((p) => !!p.hard === hard);
    // An easy run does not finish the intervals of another day, nor the other way round.
    c = s.length ? s : c.filter((p) => p.date === a.date);
  }
  c.sort((x, y) => Math.abs(gap(x.date, a.date)) - Math.abs(gap(y.date, a.date)));
  const hit = c[0];
  if (hit)
    out.push([
      hit.id,
      {
        status: 'done',
        doneBy: a.id,
        ...(hit.date !== a.date ? { date: a.date, oldDate: inGarmin(hit), garmin: 'pending' } : {}),
      },
      `${hit.title} is done.`,
    ]);
  else if (hard && a.min >= 40 && a.kind !== 'gym') {
    const t = P.filter((p) => p.hard && gap(a.date, p.date) >= 0 && gap(a.date, p.date) <= 7).sort((x, y) =>
      x.date < y.date ? -1 : 1,
    )[0];
    if (t)
      out.push([
        t.id,
        { status: 'skipped', garmin: 'pending' },
        `${NAME[a.kind]} was your hard session, so ${t.title} on ${fd(t.date)} is dropped.`,
      ]);
  }
  if (a.effort >= 9) {
    const nx = add(a.date, 1),
      used = new Set(out.map((o) => o[0])),
      n = P.find((p) => p.date === nx && !used.has(p.id)),
      free = add(a.date, 2);
    if (n) {
      if (!P.some((p) => p.date === free))
        out.push([
          n.id,
          { date: free, oldDate: inGarmin(n), garmin: 'pending' },
          `That was very hard, so ${n.title} moves a day to ${fd(free)}.`,
        ]);
      else
        out.push([
          n.id,
          { status: 'skipped', garmin: 'pending' },
          `That was very hard, so ${n.title} on ${fd(nx)} is dropped to let you recover.`,
        ]);
    }
  }
  return out;
}
function lanes() {
  const t = today();
  $('wkname').textContent =
    (week === mon(t)
      ? 'This week'
      : week === add(mon(t), 7)
        ? 'Next week'
        : week === add(mon(t), -7)
          ? 'Last week'
          : 'Week of ' + fd(week)) +
    ', ' +
    `${fd(week)} to ${fd(add(week, 6))}`.replace(/ /g, '\u00a0');
  $('lanes').innerHTML = [0, 1, 2, 3, 4, 5, 6]
    .map((i) => {
      const d = add(week, i),
        ps = [...S.plan].filter(([, p]) => p.date === d),
        claimed = new Set([...S.plan.values()].map((p) => p.doneBy)),
        ex = [...S.acts].filter(([id, a]) => a.date === d && !claimed.has(id));
      const b =
        ps
          .map(([id, p]) => {
            const s = state(p);
            return `<button class="bib ${E(s)}" data-s="${E(id)}"><b>${E(p.title)}</b><i style="background:${col(p.kind)}"></i>${E(hm(+p.min))}<span class="st">${{ done: 'Done', skipped: 'Dropped', missed: 'Missed', planned: p.garmin === 'synced' ? 'In Garmin' : 'Waiting for Garmin' }[s] || ''}</span></button>`;
          })
          .join('') +
        ex
          .map(
            ([, a]) =>
              `<div class="bib done"><b>${E(a.name)}</b><i style="background:${col(a.kind)}"></i>${E(hm(+a.min))}<span class="st">Done</span></div>`,
          )
          .join('');
      return `<div class="lane${d === t ? ' today' : ''}"><div class="day"><span>${d === t ? 'Today' : fd(d, { weekday: 'short' })}</span><span class="num">${D(d).getDate()}</span></div>${b || '<p class="rest">Rest</p>'}</div>`;
    })
    .join('');
}
const wd = (d) =>
  d === today()
    ? 'today'
    : d === add(today(), 1)
      ? 'tomorrow'
      : 'on ' + fd(d, { weekday: 'long' }) + (gap(today(), d) > 6 ? ' ' + fd(d) : '');
// The next training and its day picker, at the top of the page.
function next() {
  const t = today(),
    P = [...S.plan]
      .filter(([, p]) => p.status === 'planned' && p.date >= t)
      .sort((a, b) => (a[1].date < b[1].date ? -1 : 1)),
    [id, p] = P[0] || [];
  for (const x of ['pick', 'nopen', 'ndone', 'nst']) $(x).hidden = !p;
  if (!p) {
    $('head').textContent = 'Nothing planned yet';
    $('nsub').textContent = 'Tell Claude when you want to train again.';
    return;
  }
  $('head').textContent = `${p.title} ${wd(p.date)}`;
  $('nsub').textContent = `About ${hm(+p.min)}. ${p.why || ''}`;
  $('nst').textContent = p.garmin === 'synced' ? 'In your Garmin calendar' : 'Waiting to go to Garmin';
  $('nst').className = p.garmin === 'synced' ? 'ok' : '';
  $('nopen').dataset.s = id;
  $('ndone').dataset.done = id;
  $('ndone').hidden = p.date !== t;
  const n = Math.max(7, Math.min(14, gap(t, p.date) + 1));
  $('days').innerHTML = [...Array(n)]
    .map((_, i) => {
      const d = add(t, i),
        on = d === p.date,
        o = [...S.plan]
          .filter(([k, q]) => k !== id && q.date === d && q.status !== 'skipped')
          .map(([, q]) => q.title);
      return `<button data-day="${d}" data-id="${E(id)}" aria-pressed="${on}" aria-label="${E(fd(d, { weekday: 'long', day: 'numeric', month: 'long' }) + (o.length ? ', also ' + o.join(', ') : ', free'))}"><span>${i ? fd(d, { weekday: 'short' }) : 'Today'}</span><b>${D(d).getDate()}</b><small${o.length ? ' class="has"' : ''}>${on ? 'Planned' : o.length ? E(o.join(', ')) : 'Free'}</small></button>`;
    })
    .join('');
}
async function move(id, v) {
  const p = S.plan.get(id);
  if (!p || !v || v === p.date) return;
  await act(
    async () => {
      await save(
        'plan/' + id,
        { date: v, oldDate: inGarmin(p), status: 'planned', garmin: 'pending' },
        'update',
      );
      await note(`You moved ${p.title} from ${fd(p.date)} to ${fd(v)}.`);
    },
    `${p.title} is now ${wd(v)}. Garmin follows at the next sync.`,
  );
}
