// The plan: how a training changes it, the next training, the week view.
// What to store when a session leaves its day. oldDate is the day Garmin still has it on, so it must not change
// again while an earlier move is waiting for the sync.
// A reason that names a day may be wrong on another one, so it is marked and reason() leaves those sentences out.
const DAYWORD = /\b(yesterday|today|tomorrow|moved|(mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
const moved = (p, date) => ({
    ...(DAYWORD.test(p.why) ? { staleWhy: p.why } : {}),
    date,
    oldDate: p.garmin === 'pending' && p.oldDate ? p.oldDate : p.date,
    garmin: 'pending',
  }),
  dropped = (p) => ({
    status: 'skipped',
    garmin: 'pending',
    ...(p.garmin === 'synced' ? { oldDate: p.date } : {}),
  });
const sentences = (t) =>
  String(t || '')
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .filter(Boolean);
// Why a session is there, without sentences that are no longer true.
function reason(id, plan = S.plan, acts = S.acts, now = today()) {
  const p = plan.get(id),
    old = p.staleWhy && p.staleWhy === p.why,
    rested = !onDay(plan, acts, add(p.date, -1), id, now).length;
  return sentences(p.why)
    .filter((t) => !(old && DAYWORD.test(t)) && !(rested && /\byesterday\b/i.test(t)))
    .join(' ');
}
// Works out how a logged training changes the plan. Returns [id, fields, sentence] rows.
// `want` is the session whose "I did this" was tapped, so there is nothing to guess.
// Only sessions from today on are moved or dropped. The day rules are in coach.js.
function adapt(plan, a, acts = S.acts, now = today(), want = '') {
  const out = [],
    P = [...plan].map(([id, p]) => ({ id, ...p })).filter((p) => p.status === 'planned'),
    hard = a.effort >= 7,
    // Garmin may have brought in the same training already, and that copy has taken its session.
    twin = [...acts].some(
      ([id, b]) =>
        id !== a.id &&
        b.src === 'garmin' &&
        b.date === a.date &&
        b.kind === a.kind &&
        Math.abs(b.min - a.min) <= Math.max(15, b.min * 0.35),
    ),
    far = (p) => Math.abs(gap(p.date, a.date));
  // An easy run does not stand in for intervals on another day, or the other way round.
  const hit = P.filter(
    (p) =>
      p.kind === a.kind &&
      (p.id === want ||
        (mon(p.date) === mon(a.date) &&
          far(p) <= 3 &&
          (a.kind !== 'run' || !!p.hard === hard || p.date === a.date))),
  ).sort(
    (x, y) =>
      (y.id === want) - (x.id === want) ||
      (a.kind === 'run' ? (!!y.hard === hard) - (!!x.hard === hard) : 0) ||
      far(x) - far(y) ||
      (x.date < y.date ? -1 : 1),
  )[0];
  if (hit && !twin)
    out.push([
      hit.id,
      { status: 'done', doneBy: a.id, ...(hit.date !== a.date ? moved(hit, a.date) : {}) },
      `${hit.title} is done.`,
    ]);
  else if (!twin && hard && a.min >= 40 && a.kind !== 'gym') {
    const t = P.filter(
      (p) => p.hard && p.date >= now && p.date >= a.date && mon(p.date) === mon(a.date),
    ).sort((x, y) => (x.date < y.date ? -1 : 1))[0];
    if (t)
      out.push([
        t.id,
        dropped(t),
        `${NAME[a.kind]} was your hard session, so ${t.title} on ${fd(t.date)} is dropped.`,
      ]);
  }
  // The day after a very hard training is for recovery, and the day after a hard one is not for another hard one.
  const nx = add(a.date, 1),
    very = a.effort >= 9;
  if (nx >= now && (very || (hard && a.kind !== 'gym'))) {
    const later = new Map(plan),
      did = new Map(acts).set(a.id, a);
    for (const [id, f] of out) later.set(id, { ...later.get(id), ...f });
    for (const n of P) {
      if (n.date !== nx || later.get(n.id).status !== 'planned' || !(very || n.hard)) continue;
      const free = [2, 3].map((i) => add(a.date, i)).find((d) => !clash(later, did, n.id, d, now)),
        f = free ? moved(n, free) : very ? dropped(n) : null;
      if (!f) continue;
      later.set(n.id, { ...later.get(n.id), ...f });
      out.push([
        n.id,
        f,
        `That was ${very ? 'very hard' : 'a hard day'}, so ${n.title} ` +
          (free ? `moves to ${fd(free)}.` : `on ${fd(nx)} is dropped to let you recover.`),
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
const wd = (d, now = today()) =>
  d === now
    ? 'today'
    : d === add(now, 1)
      ? 'tomorrow'
      : 'on ' + fd(d, { weekday: 'long' }) + (gap(now, d) > 6 ? ' ' + fd(d) : '');
// Two on one day: the hard run comes first, then any other run, then gym. The same order as the hint in clash().
const order = (p) => (p.hard ? 0 : p.kind === 'run' ? 1 : 2);
// The next training and its day picker, at the top of the page.
function next() {
  const t = today(),
    P = [...S.plan]
      .filter(([, p]) => p.status === 'planned' && p.date >= t)
      .sort((a, b) => (a[1].date === b[1].date ? order(a[1]) - order(b[1]) : a[1].date < b[1].date ? -1 : 1)),
    [id, p] = P[0] || [],
    offered = offer(!p);
  for (const x of ['pick', 'nopen', 'ndone', 'nst']) $(x).hidden = !p;
  if (!p) {
    if (offered) return;
    $('head').textContent = 'Nothing planned yet';
    $('nsub').textContent = 'Tell Claude when you want to train again.';
    return;
  }
  $('head').textContent = `${p.title} ${wd(p.date)}`;
  const also = P.slice(1).filter(([, q]) => q.date === p.date);
  $('nsub').textContent =
    `About ${hm(+p.min)}. ${reason(id)}` +
    (also.length
      ? ` ${also.map(([, q]) => q.title).join(' and ')} ${also.length > 1 ? 'are' : 'is'} on the same day.`
      : '');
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
// Saves one change to a session and offers to undo it.
async function change(id, f, told, ok) {
  const p = S.plan.get(id),
    was = Object.fromEntries(Object.keys(f).map((k) => [k, p[k] ?? null]));
  let noteId;
  const undo = () => {
    const q = S.plan.get(id);
    if (!q || Object.keys(f).some((k) => k !== 'garmin' && q[k] !== f[k]))
      return say('This training has changed again since then, so it stays as it is.');
    // If Garmin already followed, it has to follow back.
    const back =
      q.garmin === f.garmin ? was : { ...was, garmin: 'pending', ...(f.date ? { oldDate: f.date } : {}) };
    act(
      async () => {
        await save('plan/' + id, back, 'update');
        await db.doc('changes/' + noteId).delete();
      },
      `${p.title} is back ${wd(p.date)}.`,
    );
  };
  await act(
    async () => {
      await save('plan/' + id, f, 'update');
      noteId = await note(told);
    },
    () => say(ok, undo),
  );
}
async function move(id, v) {
  const p = S.plan.get(id);
  if (!p || !v || v === p.date) return;
  const h = hint(S.plan, S.acts, id, v, today());
  await change(
    id,
    { ...moved(p, v), status: 'planned' },
    `You moved ${p.title} from ${fd(p.date)} to ${fd(v)}.`,
    `${p.title} is now ${wd(v)}. ` +
      (h.text
        ? h.text + (h.day ? ` A clearer day is ${wd(h.day).replace(/^on /, '')}.` : '')
        : 'Garmin follows at the next sync.'),
  );
}
async function drop(id) {
  const p = S.plan.get(id);
  await change(id, dropped(p), `You dropped ${p.title} on ${fd(p.date)}.`, `${p.title} is dropped.`);
}
