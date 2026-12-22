// Key figures and charts.
const inWeek = (w) => [...S.acts.values()].filter((a) => mon(a.date) === w);
function figs() {
  const s = S.app.get('series') || {},
    sum = S.app.get('summary') || {},
    w = mon(today()),
    m = inWeek(w).reduce((t, a) => t + +a.min, 0),
    goal = +sum.weekTarget || 160,
    v = s.vo2 || [],
    n = (s.nights || []).at(-1),
    r = (s.rhr || []).at(-1),
    h = s.hrv || {},
    peak = v.reduce((x, y) => (y.v > x.v ? y : x), v[0] || { v: 0 });
  const F = [[hm(m).replace(/ (h|min)/g, '<small> $1</small>'), 'Trained this week', `Goal is ${hm(goal)}`]];
  if (v.length) F.push([E(v.at(-1).v), 'VO2 max', `Year's best ${E(peak.v)}, ${fd(peak.d)}`]);
  if (n)
    F.push([
      E(Math.floor(n.h)) + '<small> h</small> ' + Math.round((n.h % 1) * 60) + '<small> min</small>',
      'Sleep last night',
      `Asleep at ${clock(+n.bed)}, score ${E(n.s ?? '–')}`,
    ]);
  if (h.week)
    F.push([
      E(h.week) + '<small> ms</small>',
      'HRV, 7-day average',
      `${E(h.status)}. Your range is ${E(h.low)} to ${E(h.high)}`,
    ]);
  if (r)
    F.push([
      E(r.v) + '<small> bpm</small>',
      'Resting heart rate',
      `Two-week average ${Math.round(s.rhr.reduce((t, x) => t + x.v, 0) / s.rhr.length)}`,
    ]);
  $('figs').innerHTML = F.map(
    (f) => `<div><p>${f[1]}</p><div class="num">${f[0]}</div><p class="dim">${f[2]}</p></div>`,
  ).join('');
}
function bars() {
  const goal = +S.app.get('summary')?.weekTarget || 160,
    ws = [...Array(12)].map((_, i) => add(mon(today()), (i - 11) * 7)),
    R = ws.map((w) => {
      const a = inWeek(w),
        q = (f) => a.filter(f).reduce((t, x) => t + +x.min, 0);
      return {
        w,
        run: q((x) => x.kind === 'run'),
        gym: q((x) => x.kind === 'gym'),
        oth: q((x) => x.kind !== 'run' && x.kind !== 'gym'),
      };
    }),
    mx = Math.max(goal * 1.2, ...R.map((r) => r.run + r.gym + r.oth));
  const hit = R.slice(0, -1).filter((r) => r.run + r.gym + r.oth >= goal).length;
  $('wsub').textContent = `You reached ${hm(goal)} in ${hit} of the last 11 full weeks.`;
  $('bars').innerHTML =
    R.map((r) => {
      const t = r.run + r.gym + r.oth;
      return `<div tabindex="0" data-tip="Week of ${fd(r.w)}: ${hm(t)}. Running ${hm(r.run)}, gym ${hm(r.gym)}${r.oth ? ', other ' + hm(r.oth) : ''}"><span class="v">${t ? (t / 60).toFixed(1) : 0}</span>${[
        'oth',
        'gym',
        'run',
      ]
        .filter((k) => r[k])
        .map((k) => `<i style="background:var(--${k});height:${(r[k] / mx) * 88}%"></i>`)
        .join('')}</div>`;
    }).join('') + `<span class="goal" style="bottom:${(goal / mx) * 88}%"></span>`;
  $('barx').innerHTML = R.map((r, i) => `<span>${i === 11 ? 'Now' : fd(r.w)}</span>`).join('');
  $('wsub').textContent += ' Hours are above each bar, and the dashed line is the goal.';
}
function vo2() {
  const v = S.app.get('series')?.vo2 || [],
    g = $('vo2'),
    W = g.clientWidth,
    H = 266;
  if (!W || v.length < 2) return;
  const a = D(v[0].d),
    z = D(v.at(-1).d),
    lo = 52.5,
    hi = Math.max(56.5, ...v.map((p) => p.v + 0.5)),
    x = (d) => 34 + ((D(d) - a) / (z - a)) * (W - 84),
    y = (n) => 12 + ((hi - n) / (hi - lo)) * (H - 44),
    pk = v.reduce((p, q) => (q.v > p.v ? q : p)),
    l = v.at(-1);
  $('vsub').textContent =
    `Now ${l.v}, down ${(pk.v - l.v).toFixed(1)} from the best of ${pk.v} on ${fd(pk.d)}.`;
  if (l.v >= pk.v) $('vsub').textContent = `Now ${l.v}, your best this year.`;
  g.innerHTML =
    [53, 54, 55, 56]
      .map(
        (n) =>
          `<line x1="34" x2="${W}" y1="${y(n)}" y2="${y(n)}" stroke="var(--line)"/><text x="0" y="${y(n) + 4}">${n}</text>`,
      )
      .join('') +
    [...Array(12)]
      .map((_, i) => new Date(a.getFullYear(), i, 1))
      .filter((d) => d >= a && d <= z && d.getMonth() % 2 === 0)
      .map(
        (d) =>
          `<text x="${x(iso(d))}" y="${H - 4}" text-anchor="middle">${d.toLocaleDateString('en-GB', { month: 'short' })}</text>`,
      )
      .join('') +
    `<path d="M${v.map((p) => x(p.d) + ' ' + y(p.v)).join('L')}" fill="none" stroke="var(--run)" stroke-width="2.5" stroke-linejoin="round"/>` +
    v
      .map(
        (p) =>
          `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="12" fill="transparent" data-tip="${fd(p.d)}: ${E(p.v)}"/>`,
      )
      .join('') +
    [l]
      .map(
        (p) =>
          `<circle cx="${x(p.d)}" cy="${y(p.v)}" r="5.5" fill="var(--run)" stroke="var(--bg)" stroke-width="2" pointer-events="none"/><text x="${x(p.d) + 11}" y="${y(p.v) + 5}" style="fill:var(--ink);font-weight:600;font-size:16px">${E(p.v)}</text>`,
      )
      .join('');
}
function nights() {
  const N = (S.app.get('series')?.nights || []).slice(-28);
  if (!N.length) return;
  const lo = -180,
    hi = 660,
    y = (m) => ((m - lo) / (hi - lo)) * 100,
    ok = N.filter((n) => n.bed <= -30).length;
  $('ssub').textContent =
    `Asleep by 23:30 on ${ok} of the last ${N.length} recorded nights, with ${(N.reduce((t, n) => t + n.h, 0) / N.length).toFixed(1)} hours of sleep on average.`;
  $('nights').innerHTML =
    [-120, 120, 240, 360, 480, 600]
      .map((m) => `<div class="g" style="top:${y(m)}%"><span>${clock(m)}</span></div>`)
      .join('') +
    `<div class="g t" style="top:${y(-30)}%"><span>23:30</span></div>` +
    N.map((n) => {
      const [a, b] = String(n.up).split(':').map(Number),
        u = a * 60 + b;
      return `<div class="n${n.bed <= -30 ? ' ok' : ''}" tabindex="0" data-tip="Night to ${fd(n.d)}: ${clock(+n.bed)} to ${E(n.up)}, ${(+n.h).toFixed(1)} h, score ${E(n.s ?? '–')}"><i style="top:${y(n.bed)}%;height:${y(u) - y(n.bed)}%"></i></div>`;
    }).join('');
  $('nx').innerHTML = N.map(
    (n, i) =>
      `<span style="visibility:visible;width:0">${i % 7 === 0 && i < N.length - 4 ? fd(n.d) : ''}</span>`,
  ).join('');
}
