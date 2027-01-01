// Key figures and charts.
// The calculations come first. They only take data and a date, so tests/charts.test.js can check them.
const inWeek = (w) => [...S.acts.values()].filter((a) => mon(a.date) === w);
const mean = (a) => a.reduce((t, x) => t + x, 0) / a.length,
  median = (a) => {
    const s = [...a].sort((x, y) => x - y),
      i = s.length >> 1;
    return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
  },
  byDay = (a, b) => (a.d < b.d ? -1 : 1);

// Minutes in the last 12 weeks. The newest week is still running, and weeks before the first training are empty.
function weekStats(acts, t) {
  const now = mon(t),
    first = acts.reduce((m, a) => (a.date < m ? a.date : m), t),
    rows = [...Array(12)].map((_, i) => {
      const w = add(now, (i - 11) * 7),
        r = { w, run: 0, gym: 0, oth: 0, known: acts.length > 0 && w >= mon(first), now: i === 11 };
      for (const a of acts)
        if (mon(a.date) === w) r[a.kind === 'run' || a.kind === 'gym' ? a.kind : 'oth'] += +a.min || 0;
      r.sum = r.run + r.gym + r.oth;
      return r;
    });
  return { rows, full: rows.filter((r) => r.known && !r.now) };
}
// Each text function returns [the takeaway, one line of detail].
function weekText({ rows, full }, goal) {
  if (!rows[11].known) return ['There are no trainings here yet.', ''];
  if (full.length < 2) return ['Your trend shows here after two full weeks.', ''];
  const n = Math.min(4, full.length >> 1),
    a = Math.round(mean(full.slice(-n).map((r) => r.sum))),
    b = Math.round(mean(full.slice(-2 * n, -n).map((r) => r.sum))),
    same = Math.abs(a - b) < Math.max(10, b * 0.1),
    hit = full.filter((r) => r.sum >= goal).length,
    goals = `You reached your goal in ${hit} of the last ${full.length} full weeks.`,
    then = n > 1 ? `the ${n} weeks before` : 'the week before';
  if (!a && !b) return [`There are no trainings in the last ${2 * n} full weeks.`, goals];
  return [
    (n > 1
      ? `You averaged ${hm(a)} a week over the last ${n} full weeks, `
      : `You trained ${hm(a)} last week, `) +
      (same ? `about the same as ${then}.` : `${a > b ? 'up' : 'down'} from ${hm(b)} in ${then}.`),
    goals,
  ];
}

// "4 Feb", or "4 Feb 2026" in the year after, when the same day this year could be meant.
const fdy = (d, t) => fd(d) + (d.slice(0, 4) !== t.slice(0, 4) && gap(d, t) > 180 ? ' ' + d.slice(0, 4) : '');
// Readings from the last 12 months, and the reading closest to eight weeks before the newest one.
function vo2Stats(list, t) {
  const y = D(t);
  y.setFullYear(y.getFullYear() - 1);
  const v = list
      .map((p) => ({ d: p.d, v: +p.v }))
      .filter((p) => p.v > 0 && p.d >= iso(y) && p.d <= t)
      .sort(byDay),
    last = v.at(-1);
  if (!last) return { v };
  const off = (p) => Math.abs(gap(p.d, last.d) - 56);
  return {
    v,
    t,
    last,
    peak: v.reduce((p, q) => (q.v > p.v ? q : p)),
    base: v.filter((p) => gap(p.d, last.d) >= 28).sort((p, q) => off(p) - off(q))[0],
    old: gap(last.d, t) > 28,
  };
}
function vo2Text({ v, t, last, peak, base, old }) {
  if (!last) return ['There are no VO2 max readings from the last 12 months.', ''];
  const start = old
    ? `Your last reading was ${last.v.toFixed(1)} on ${fd(last.d)}`
    : `Your VO2 max is ${last.v.toFixed(1)}`;
  if (!base) return [start + '.', 'Your trend shows here once you have readings four weeks apart.'];
  const x = Math.round((last.v - base.v) * 10) / 10,
    below = (peak.v - last.v).toFixed(1);
  return [
    start +
      (Math.abs(x) < 0.3
        ? `, about the same as on ${fdy(base.d, t)}.`
        : `, ${x > 0 ? 'up' : 'down'} ${Math.abs(x).toFixed(1)} since ${fdy(base.d, t)}.`),
    last.v < peak.v
      ? `Your best in 12 months was ${peak.v.toFixed(1)} on ${fdy(peak.d, t)}, ${below} higher.`
      : v.some((p) => p.v < last.v)
        ? 'That is your best in 12 months.'
        : '',
  ];
}
// Whole-number axis that always fits the data and covers at least 3 points, so small changes do not look big.
function axis(vals) {
  let lo = Math.floor(Math.min(...vals)),
    hi = Math.ceil(Math.max(...vals));
  while (hi - lo < 3) hi - lo === 1 ? hi++ : lo--;
  const step = [1, 2, 5, 10, 20].find((s) => (hi - lo) / s <= 5) || 50;
  lo = Math.floor(lo / step) * step;
  hi = Math.ceil(hi / step) * step;
  return { lo, hi, ticks: [...Array((hi - lo) / step + 1)].map((_, i) => lo + i * step) };
}
// First days of months between two dates, at most `max` of them. January carries the year.
function monthTicks(a, z, max) {
  const all = [];
  for (let d = new Date(D(a).getFullYear(), D(a).getMonth(), 1); iso(d) <= z; d.setMonth(d.getMonth() + 1))
    if (iso(d) >= a) all.push(iso(d));
  const step = [1, 2, 3, 4, 6].find((s) => all.length / s <= max) || 12,
    out = all.filter((d) => D(d).getMonth() % step === 0);
  return out.length > 1
    ? out.map((d) => [d, D(d).getMonth() ? fd(d, { month: 'short' }) : d.slice(0, 4)])
    : [a, z].map((d) => [d, fd(d)]);
}

// 28 calendar nights up to the newest one. A night without a recording stays empty. `now` holds the newest `size`
// nights and `before` the same number before them, so the text can speak about the nights a phone shows.
// The 8 hours are a mark to read the nights by, not a verdict. Advice for adults is 7 hours or more (Watson et al.
// 2015, doi.org/10.5665/sleep.4716) or 7 to 9, and people who train may need more, but the need differs from person
// to person (Walsh et al. 2021, doi.org/10.1136/bjsports-2020-102025). 8 is the middle, and what Garmin starts from.
const BED = -30, // 23:30, in minutes from midnight
  FULL = 8,
  AWAKE = 15; // shorter times awake are not drawn
function nightStats(list, size = 14) {
  const all = list
      .map((n) => {
        const [h, m] = String(n.up).split(':').map(Number);
        return { ...n, bed: n.bed == null ? NaN : +n.bed, h: +n.h, end: h * 60 + m };
      })
      .filter((n) => n.d && Number.isFinite(n.bed) && Number.isFinite(n.h) && n.end > n.bed)
      .sort(byDay),
    last = all.at(-1);
  if (!last) return { slots: [], now: [], before: [], size };
  const by = new Map(all.map((n) => [n.d, n])),
    slots = [...Array(28)].map((_, i) => ({ d: add(last.d, i - 27), n: by.get(add(last.d, i - 27)) })),
    some = (a, b) =>
      slots
        .slice(a, b)
        .map((s) => s.n)
        .filter(Boolean);
  return { slots, last, size, now: some(28 - size), before: some(28 - 2 * size, 28 - size) };
}
// The parts of a night's bar, split where you lay awake for at least 15 minutes in one go.
function sleepParts({ bed, end, wake }) {
  const gaps = [];
  for (const [a, b] of (Array.isArray(wake) ? wake : [])
    .filter(Array.isArray)
    .map(([a, b]) => [Math.max(+a, bed), Math.min(+b, end)])
    .filter(([a, b]) => b > a)
    .sort((p, q) => p[0] - q[0])) {
    const l = gaps.at(-1);
    if (l && a <= l[1]) l[1] = Math.max(l[1], b);
    else gaps.push([a, b]);
  }
  const out = [[bed, end]];
  for (const [a, b] of gaps.filter(([a, b]) => b - a >= AWAKE)) {
    out.at(-1)[1] = a;
    out.push([b, end]);
  }
  return out;
}
// The longest time awake in one go that shows as a gap, or null.
function longestAwake(n) {
  const parts = sleepParts(n);
  return parts
    .slice(1)
    .map((p, i) => [parts[i][1], p[0]])
    .reduce((m, g) => (m && m[1] - m[0] >= g[1] - g[0] ? m : g), null);
}
// Minutes awake: the recorded total, or the sum of the periods when there is no total. Null when not known.
function awakeMin({ aw, wake }) {
  if (aw != null && Number.isFinite(+aw)) return +aw;
  const s = (Array.isArray(wake) ? wake : []).reduce((t, p) => t + (p?.[1] - p?.[0] || 0), 0);
  return s > 0 ? s : null;
}
// How many nights fit side by side with their number: four weeks, two weeks, ten nights or one.
const nightCount = (width, wide) => [28, 14, 10].find((n) => width / n >= (wide ? 22 : 17.5)) || 7;
// "9 to 22 Dec" or "25 Nov to 8 Dec".
const span = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? D(a).getDate() : fd(a)) + ' to ' + fd(b);
// The text is about the nights in the chart: the newest ones, or the ones before them when `older` is set.
function nightText({ slots, last, now, before, size }, t, older) {
  if (!last) return ['There are no recorded nights yet.', ''];
  const bed = (a) => Math.round(median(a.map((n) => n.bed))),
    shown = older ? before : now,
    end = 28 - (older ? size : 0),
    words = size === 14 ? 'two weeks' : size + ' nights',
    when = older
      ? 'from ' + span(slots[end - size].d, slots[end - 1].d)
      : `in the ${gap(last.d, t) > 2 ? `${words} to ${fd(last.d)}` : 'last ' + words}`;
  if (shown.length < 5) return ['There are too few recorded nights to show a trend.', ''];
  const start = `You usually fell asleep around ${clock(bed(shown))} ${when}`,
    // A bar that says 8.0 counts, also when it was a minute less.
    detail = `Of ${shown.length} recorded nights, you were asleep by 23:30 on ${shown.filter((n) => n.bed <= BED).length} and slept ${FULL} hours or more on ${shown.filter((n) => +n.h.toFixed(1) >= FULL).length}.`;
  if ((older ? now : before).length < 5) return [start + '.', detail];
  const x = bed(shown) - bed(older ? now : before),
    other = `the ${words} ${older ? 'after' : 'before'}`;
  return [
    start +
      (Math.abs(x) < 15
        ? `, about the same as ${other}.`
        : `, ${hm(Math.abs(x))} ${x < 0 ? 'earlier' : 'later'} than ${other}.`),
    detail,
  ];
}

function figs() {
  const s = S.app.get('series') || {},
    sum = S.app.get('summary') || {},
    m = inWeek(mon(today())).reduce((t, a) => t + (+a.min || 0), 0),
    goal = weekGoal(mon(today())),
    v = vo2Stats(s.vo2 || [], today()),
    n = (s.nights || []).at(-1),
    all = s.rhr || [],
    rest = all.at(-1),
    r = all.filter((x) => gap(x.d, rest.d) < 14),
    // The variability comes without a date. It is measured at night, so it is as old as the last night.
    h = (!(n && gap(n.d, today()) > 7) && s.hrv) || {},
    unit = (t) => `<small> ${t}</small>`,
    units = (t) => t.replace(/ (h|min)/g, (_, u) => unit(u));
  const F = [[units(hm(m)), 'Trained this week', `Goal ${hm(goal)}`, Math.min(100, (m / goal) * 100)]];
  if (v.last)
    F.push([
      v.last.v.toFixed(1) + '<small class="long"> ml/kg/min</small>',
      'VO2 max',
      `${v.old ? `From ${fd(v.last.d)}. ` : ''}Best ${v.peak.v.toFixed(1)}`,
    ]);
  if (n)
    F.push([
      units(hm(+n.h * 60)),
      n.d === today() ? 'Sleep last night' : `Sleep, night to ${fd(n.d)}`,
      n.s == null ? `Asleep at ${clock(+n.bed)}` : `Score ${E(n.s)}`,
    ]);
  if (h.week)
    F.push([E(h.week) + unit('ms'), 'Heart rate variability', `7 days. Normal ${E(h.low)} to ${E(h.high)}`]);
  if (rest)
    F.push([
      E(rest.v) + unit('bpm'),
      'Resting heart rate',
      (gap(rest.d, today()) > 2 ? `From ${fd(rest.d)}. ` : '') +
        (r.length > 1 ? `Usual ${Math.round(mean(r.map((x) => +x.v)))}` : ''),
    ]);
  $('figs').innerHTML = F.map(
    (f) =>
      `<div><p>${f[1]}</p><div class="num">${f[0]}</div><p class="dim">${f[2]}</p>${f[3] == null ? '' : `<i class="ring" style="--p:${f[3]}" aria-hidden="true"></i>`}</div>`,
  ).join('');
}

// Keeps "1 h 5 min" and "8 Feb" on one line.
const tie = (t) =>
  t.replace(/(\d) (?=h\b|min\b|[A-Z][a-z]{2})/g, '$1\u00a0').replace(/\bh (?=\d+\smin)/g, 'h\u00a0');
// The number people look for stands large in `stat`. Then the sentences wait behind a tap.
const takeaway = (id, [main, more], stat = '') => {
  const big = { wsub: 'wstat', vsub: 'vstat' }[id];
  if (big) $(big).innerHTML = stat;
  $(id).classList.toggle('xt', id === 'ssub' ? !!more : !!stat);
  $(id).innerHTML = `<b>${E(tie(main))}</b> ${E(tie(more))}`;
};
// Lets you explore a chart with a mouse, a finger or the arrow keys. The chart is one tab stop, and the line
// under it always describes one point: the newest, or the one you picked. `at` gives each point's middle, 0 to 1.
function explore(el, label, texts, at, mark) {
  const out = $(el.id + '-read'),
    end = texts.length - 1;
  el.go = (i, on = true) => {
    el.i = Math.max(0, Math.min(end, i));
    out.textContent = tie(texts[el.i]);
    // Only the point you picked is read out.
    out.classList.toggle('xt', !on);
    el.setAttribute('aria-valuenow', el.i + 1);
    el.setAttribute('aria-valuetext', texts[el.i]);
    mark(on ? el.i : -1);
  };
  el.near = (e) => {
    const r = el.getBoundingClientRect(),
      x = (e.clientX - r.left) / r.width;
    el.go(at.reduce((b, p, i) => (Math.abs(p - x) < Math.abs(at[b] - x) ? i : b), 0));
  };
  el.rest = () => el.go(end, false);
  for (const [k, v] of Object.entries({
    role: 'slider',
    tabindex: 0,
    'aria-label': label,
    'aria-valuemin': 1,
    'aria-valuemax': end + 1,
  }))
    el.setAttribute(k, v);
  el.rest();
  if (el.ready) return;
  el.ready = true;
  el.addEventListener('pointerdown', (e) => el.near(e));
  el.addEventListener('pointermove', (e) => el.near(e));
  el.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && el.rest());
  el.addEventListener('focus', () => el.matches(':focus-visible') && el.go(el.i));
  el.addEventListener('blur', () => el.rest());
  el.addEventListener('keydown', (e) => {
    const to = {
      ArrowLeft: el.i - 1,
      ArrowDown: el.i - 1,
      ArrowRight: el.i + 1,
      ArrowUp: el.i + 1,
      Home: 0,
      End: Infinity,
    }[e.key];
    if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    el.go(to);
  });
}
const markIn = (el, sel) => (i) =>
  el.querySelectorAll(sel).forEach((c, j) => c.classList.toggle('on', j === i));
const middles = (n) => [...Array(n)].map((_, i) => (i + 0.5) / n);

function bars() {
  const goal = +S.app.get('summary')?.weekTarget || 160,
    st = weekStats([...S.acts.values()], today()),
    R = st.rows,
    mx = Math.max(goal * 1.2, ...R.map((r) => r.sum)),
    el = $('bars');
  const [main, more] = weekText(st, goal);
  const some = st.full.slice(-4);
  takeaway(
    'wsub',
    [main, more],
    st.full.length < 2
      ? ''
      : `<span class="num">${(mean(some.map((r) => r.sum)) / 60).toFixed(1)}<small> h</small></span> average, last ${some.length} full weeks`,
  );
  $('wgoal').textContent = `Goal, ${(goal / 60).toFixed(1).replace('.0', '')} hours`; // same unit as on the bars
  $('woth').hidden = !R.some((r) => r.oth);
  $('wcap').textContent = st.rows[11].known ? 'The numbers are hours trained.' : '';
  el.innerHTML =
    R.map(
      (r) =>
        `<div${r.now ? ' class="now"' : ''}><span class="v">${r.known ? (r.sum ? (r.sum / 60).toFixed(1) : 0) : ''}</span>${[
          'oth',
          'gym',
          'run',
        ]
          .filter((k) => r[k])
          .map((k) => `<i style="background:var(--${k});height:${(r[k] / mx) * 88}%"></i>`)
          .join('')}</div>`,
    ).join('') + `<span class="goal" style="bottom:${(goal / mx) * 88}%"></span>`;
  $('barx').innerHTML = R.map((r) => `<span>${r.now ? 'Now' : fd(r.w)}</span>`).join('');
  explore(
    el,
    'Training time per week',
    R.map((r) => {
      const parts = [
        ['running', r.run],
        ['gym', r.gym],
        ['other', r.oth],
      ].filter((p) => p[1]);
      return (
        (r.now ? 'This week so far: ' : `Week of ${fd(r.w)}: `) +
        (!r.known
          ? 'no data.'
          : !r.sum
            ? 'no training.'
            : parts.length > 1
              ? `${hm(r.sum)}. ${parts.map((p) => `${p[0]} ${hm(p[1])}`).join(', ')}.`.replace(/\. ./, (c) =>
                  c.toUpperCase(),
                )
              : `${hm(r.sum)}, all ${parts[0][0]}.`)
      );
    }),
    middles(12),
    markIn(el, ':scope > div'),
  );
}
// Which VO2 max readings get a number, and where. The latest, best and lowest come first. Then the last reading
// of each month, newest first, where a number fits without touching another number or the line.
function vo2Labels({ v, last, peak }, x, y, W) {
  const low = v.reduce((p, q) => (q.v < p.v ? q : p)),
    pts = v.map((p) => [x(p.d), y(p.v)]),
    boxes = [],
    out = [],
    // Checks a few places along each piece of the line, which is close enough for boxes this big.
    onLine = (b) =>
      pts.some(([x1, y1], i) => {
        const [x0, y0] = pts[i - 1] || [x1, y1],
          n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3) || 1;
        return [...Array(n + 1)].some((_, k) => {
          const px = x0 + ((x1 - x0) * k) / n,
            py = y0 + ((y1 - y0) * k) / n;
          return px > b.l - 1 && px < b.r + 1 && py > b.t - 1 && py < b.b + 1;
        });
      }),
    hits = (b) => boxes.some((c) => b.l < c.r + 5 && c.l < b.r + 5 && b.t < c.b + 2 && c.t < b.b + 2),
    put = (p, text, key, down) => {
      const w = text.length * 6.6 + 2,
        X = x(p.d),
        Y = y(p.v),
        tries = [];
      for (const off of key ? [0, 6, 12, 18, 26] : [0, 6, 12])
        for (const under of [down, !down])
          for (const dx of [0, -w / 4, w / 4, -w / 2, w / 2]) {
            const m = Math.min(Math.max(X + dx, 30 + w / 2), W - w / 2),
              t = under ? Y + 8 + off : Y - 20 - off;
            tries.push({ l: m - w / 2, r: m + w / 2, t, b: t + 12, m });
          }
      const free = tries.filter((b) => !hits(b) && b.t > -4),
        b = free.find((b) => !onLine(b)) || (key && free[0]);
      if (!b) return;
      boxes.push(b);
      out.push({ p, text, key, x: b.m, y: b.b - 1 });
    };
  boxes.push({ l: x(last.d) - 6, r: x(last.d) + 46, t: y(last.v) - 9, b: y(last.v) + 9 });
  if (peak.v > last.v) put(peak, 'Best ' + peak.v.toFixed(1), true, false);
  if (low.v < last.v) put(low, 'Lowest ' + low.v.toFixed(1), true, true);
  v.filter((p, i) => v[i + 1] && v[i + 1].d.slice(0, 7) !== p.d.slice(0, 7))
    .reverse()
    .forEach((p) => {
      const i = v.indexOf(p),
        near = ((v[i - 1] || p).v + v[i + 1].v) / 2;
      if (p !== peak && p !== low) put(p, p.v.toFixed(1), false, p.v < near);
    });
  return out;
}
function vo2() {
  const g = $('vo2'),
    st = vo2Stats(S.app.get('series')?.vo2 || [], today()),
    { v, last: l } = st;
  takeaway(
    'vsub',
    vo2Text(st),
    l && st.base
      ? `<span class="num">${l.v.toFixed(1)}</span> ${((x) => (Math.abs(x) < 0.3 ? 'steady' : `${x > 0 ? '▲' : '▼'} ${Math.abs(x).toFixed(1)}`))(Math.round((l.v - st.base.v) * 10) / 10)} since ${fdy(st.base.d, today())}`
      : '',
  );
  const few = v.length < 2 || v[0].d === l.d;
  g.toggleAttribute('hidden', few);
  $('vo2-read').hidden = $('vcap').hidden = few;
  const W = g.getBoundingClientRect().width,
    H = g.clientHeight || 266; // it grows with the card next to it
  if (few || !W) return;
  const a = v[0].d,
    z = today(),
    { lo, hi, ticks } = axis(v.map((p) => p.v)),
    x = (d) => 34 + (gap(a, d) / gap(a, z)) * (W - 84),
    y = (n) => 22 + ((hi - n) / (hi - lo)) * (H - 72),
    dot = (p, r, more) => `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="${r}" ${more}/>`;
  g.innerHTML =
    ticks
      .map(
        (n) =>
          `<line x1="34" x2="${W}" y1="${y(n)}" y2="${y(n)}" stroke="var(--line)"/><text x="0" y="${y(n) + 4}">${n}</text>`,
      )
      .join('') +
    monthTicks(a, z, Math.floor((W - 84) / 44))
      .map(([d, s]) => `<text x="${x(d)}" y="${H - 4}" text-anchor="middle">${s}</text>`)
      .join('') +
    `<path d="M${v.map((p) => x(p.d) + ' ' + y(p.v)).join('L')}" fill="none" stroke="var(--run)" stroke-width="2.5" stroke-linejoin="round"/>` +
    vo2Labels(st, x, y, W)
      .map(
        (t) =>
          dot(
            t.p,
            t.key ? 4.5 : 3,
            t.key ? 'fill="var(--card)" stroke="var(--run)" stroke-width="2.5"' : 'fill="var(--run)"',
          ) +
          `<text class="${t.key ? 'val key' : 'val'}" x="${t.x}" y="${t.y}" text-anchor="middle">${t.text}</text>`,
      )
      .join('') +
    dot(l, 5.5, 'fill="var(--run)" stroke="var(--card)" stroke-width="2"') +
    `<text class="end" x="${x(l.d) + 11}" y="${y(l.v) + 5}">${l.v.toFixed(1)}</text>` +
    `<g class="cross" visibility="hidden"><line y1="12" y2="${H - 26}" stroke="var(--dim)"/><circle r="5.5" fill="var(--ink)" stroke="var(--card)" stroke-width="2"/></g>`;
  explore(
    g,
    'VO2 max readings',
    v.map((p) => `${fd(p.d, { day: 'numeric', month: 'long', year: 'numeric' })}: ${p.v.toFixed(1)}`),
    v.map((p) => x(p.d) / W),
    (i) => {
      const c = g.querySelector('.cross'),
        p = v[i];
      c.setAttribute('visibility', p ? 'visible' : 'hidden');
      if (!p) return;
      c.setAttribute('transform', `translate(${x(p.d)} 0)`);
      c.lastChild.setAttribute('cy', y(p.v));
    },
  );
}
function nights() {
  const list = S.app.get('series')?.nights || [],
    all = nightStats(list).slots,
    el = $('nights'),
    box = $('nbox'),
    more = $('nold'),
    width = box.clientWidth,
    big = (s) => s?.n?.h >= 9.95,
    wide = all.some((s, i) => big(s) && big(all[i - 1])), // two numbers like 10.2 side by side
    count = nightCount((width || 330) - 36, wide),
    size = Math.min(14, count),
    st = nightStats(list, size),
    pages = count < 28 && st.before.length > 0,
    older = pages && !!el.older;
  takeaway('ssub', nightText(st, today(), older));
  box.hidden = !st.last;
  if (!st.last) return;
  const to = 28 - (older ? count : 0),
    slots = all.slice(to - count, to),
    N = slots.filter((s) => s.n).map((s) => s.n),
    H = el.clientHeight || 320,
    // The scale fits all four weeks, so a bar means the same on both pages of a phone.
    R = all.filter((s) => s.n).map((s) => s.n),
    lo = Math.min(-90, ...R.map((n) => n.bed)) - 60, // room for a number above the earliest bar
    hi = Math.max(480, ...R.map((n) => n.end)) + 15,
    y = (m) => ((m - lo) / (hi - lo)) * H,
    lines = [];
  more.hidden = !pages;
  more.textContent = older ? `Back to the last ${count} nights` : `See the ${count} nights before`;
  more.onclick = () => {
    el.older = !older;
    nights();
  };
  // The number of nights depends on the width, so draw again when the phone is turned or the window changes.
  el.dataset.w = width;
  if (!el.ro) {
    el.ro = new ResizeObserver(() => box.clientWidth && box.clientWidth !== +el.dataset.w && nights());
    el.ro.observe(box);
  }
  $('ncap').textContent = `The numbers are hours asleep${older ? '' : `, last ${count} nights`}.`;
  // The average stands over the nights it belongs to: two weeks each on a wide screen, all of them on a phone.
  $('navg').innerHTML = (count === 28 ? [slots.slice(0, 14), slots.slice(14)] : [slots])
    .map((part) => {
      const h = part.filter((s) => s.n).map((s) => s.n.h);
      // Like in the text above, an average needs at least five nights.
      const said =
        h.length > 4
          ? `<b>${mean(h).toFixed(1)} hours</b> on average`
          : h.length
            ? `${h.length} recorded night${h.length > 1 ? 's' : ''}`
            : 'Not recorded';
      return `<p>${said}, ${tie(span(part[0].d, part.at(-1).d))}</p>`;
    })
    .join('');
  $('ngap').hidden = !N.some((n) => sleepParts(n).length > 1);
  for (let m = Math.ceil(lo / 120) * 120; m < hi; m += 120) if (Math.abs(m - BED) > 60) lines.push(m);
  // A part is at least 2 px high, so a night that starts or ends awake still shows where it began and ended.
  const part = ([a, b], i, all) => {
    let top = y(a),
      h = y(b) - top;
    if (h < 2) {
      if (i === all.length - 1) top -= 2 - h;
      h = 2;
    }
    return `<i style="top:${top.toFixed(1)}px;height:${h.toFixed(1)}px"></i>`;
  };
  el.innerHTML =
    lines.map((m) => `<div class="g" style="top:${y(m)}px"><span>${clock(m)}</span></div>`).join('') +
    `<div class="g t" style="top:${y(BED)}px"><span>23:30</span></div>` +
    slots
      .map(({ n }) =>
        n
          ? `<div class="n${n.bed <= BED ? ' ok' : ''}">${sleepParts(n).map(part).join('')}<span class="v" style="bottom:${(H - y(n.bed) + 2).toFixed(1)}px">${n.h.toFixed(1)}</span></div>`
          : `<div class="n"><span class="v" style="bottom:${(H - y(BED) + 3).toFixed(1)}px">–</span></div>`,
      )
      .join('');
  // Every night has its day under it, and the month stands under its first night.
  const month = (i) => slots[i]?.d.slice(5, 7);
  $('nx').innerHTML = slots
    .map((s, i) => {
      const first = i ? month(i) !== month(i - 1) : month(0) === month(1) && month(0) === month(2);
      return `<span>${D(s.d).getDate()}${first ? `<b>${fd(s.d, { month: 'short' })}</b>` : ''}</span>`;
    })
    .join('');
  explore(
    el,
    'Sleep per night',
    slots.map(({ d, n }) => {
      const aw = n && awakeMin(n),
        long = n && longestAwake(n);
      return (
        `Night to ${fd(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ` +
        (n
          ? `${clock(n.bed)} to ${n.up}, ${hm(n.h * 60)} asleep${aw ? `, ${hm(aw)} awake` : ''}${n.nap ? `, nap ${hm(+n.nap)}` : ''}${n.s == null ? '' : ', score ' + n.s}.${long ? ` Longest time awake ${clock(long[0])} to ${clock(long[1])}.` : ''}`
          : 'not recorded.')
      );
    }),
    middles(count),
    markIn(el, '.n'),
  );
}
