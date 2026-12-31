// Checks every number, bar, gap and sentence of the charts and the key figures against the raw data.
// Nothing here uses the code of the app: the expected values are worked out again, in another way.
//
//   node tests/judge.js [data.json] [--port=8080] [--today=2026-12-22] [--shots=folder] [--values]
//
// The default is the made-up data on the day it was made for, and 45 days later without any new data.
// For another file the day is the date in summary.updatedAt. It prints only what is wrong, and ends with code 1 then. The data can be private, so a
// problem is named by its place, like "night 3". With --values it also prints what is shown and what is right.
const { chromium } = require('playwright');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training');

// Dates as plain text in UTC, so no clock change can matter.
const ms = (d) => Date.parse(d + 'T12:00Z'),
  day = (d, n) => new Date(ms(d) + n * 864e5).toISOString().slice(0, 10),
  apart = (a, b) => (ms(b) - ms(a)) / 864e5,
  monday = (d) => day(d, -((new Date(ms(d)).getUTCDay() + 6) % 7)),
  MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' '),
  short = (d) => +d.slice(8) + ' ' + MONTHS[+d.slice(5, 7) - 1],
  // With the year when the same day this year could be meant.
  far = (d, t) =>
    short(d) + (d.slice(0, 4) !== t.slice(0, 4) && apart(d, t) > 180 ? ' ' + d.slice(0, 4) : ''),
  span = (a, b) => (a.slice(0, 7) === b.slice(0, 7) ? +a.slice(8) : short(a)) + ' to ' + short(b);
const sum = (a) => a.reduce((t, x) => t + x, 0),
  avg = (a) => sum(a) / a.length,
  mid = (a) => {
    const s = [...a].sort((x, y) => x - y);
    return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
  },
  // "1 h 35 min" to 95, or NaN when there is no time in the text.
  mins = (t) => {
    const h = /(\d+) h/.exec(t),
      m = /(\d+) min/.exec(t);
    return h || m ? (h ? h[1] * 60 : 0) + (m ? +m[1] : 0) : NaN;
  },
  // "23:20" to -40, on the scale of the nights. Evening times count back from midnight.
  toMin = (t) => {
    const m = +t.slice(0, 2) * 60 + +t.slice(3, 5);
    return m > 720 ? m - 1440 : m;
  };

// What the page must show.
function truth(raw, today) {
  const app = raw.app || {},
    series = app.series || {},
    acts = Object.values({ ...app.garmin?.acts, ...raw.acts }),
    goal = +app.summary?.weekTarget || 160,
    first = acts.map((a) => a.date).sort()[0],
    weeks = [...Array(12)].map((_, i) => {
      const w = day(monday(today), (i - 11) * 7),
        of = (f) => sum(acts.filter((a) => monday(a.date) === w && f(a.kind)).map((a) => +a.min || 0));
      return {
        w,
        run: of((k) => k === 'run'),
        gym: of((k) => k === 'gym'),
        oth: of((k) => k !== 'run' && k !== 'gym'),
        sum: of(() => true),
        known: !!first && w >= monday(first),
      };
    }),
    nights = new Map(
      (series.nights || [])
        .filter((n) => n.bed != null && n.h != null && /^\d/.test(n.up))
        .map((n) => [n.d, { ...n, h: +n.h, bed: +n.bed, end: +n.up.slice(0, -3) * 60 + +n.up.slice(-2) }]),
    ),
    year = +today.slice(0, 4) - 1 + today.slice(4),
    vo2 = (series.vo2 || [])
      .filter((p) => +p.v > 0 && p.d >= year && p.d <= today)
      .map((p) => ({ d: p.d, v: +p.v }))
      .sort((a, b) => ms(a.d) - ms(b.d));
  return { app, series, goal, weeks, full: weeks.slice(0, 11).filter((w) => w.known), nights, vo2, today };
}

// Everything the page does show. Runs in the page.
function read() {
  const R = (e) => {
      const r = e.getBoundingClientRect();
      return { t: r.top, b: r.bottom, l: r.left, r: r.right, h: r.height };
    },
    q = (s) => [...document.querySelectorAll(s)],
    at = (s) => document.querySelector(s),
    ink = (e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return R(r);
    },
    clean = (e) =>
      e.textContent
        .replace(/\s+/g, ' ')
        .replace(/Sept\b/g, 'Sep')
        .trim(),
    seen = (e) => !!e && e.getClientRects().length > 0,
    reads = (id) => {
      const e = document.getElementById(id),
        out = [];
      if (!seen(e) || !e.go) return out;
      for (let i = 0; i < +e.getAttribute('aria-valuemax'); i++) {
        e.go(i);
        out.push(clean(document.getElementById(id + '-read')));
      }
      e.rest();
      return out;
    };
  return {
    wide: document.documentElement.scrollWidth,
    figs: q('#figs > div').map((e) => [...e.children].map(clean)),
    text: Object.fromEntries(['wsub', 'vsub', 'ssub', 'ncap', 'wgoal'].map((i) => [i, clean(at('#' + i))])),
    bars: q('#bars > div').map((e) => ({
      v: clean(e.querySelector('.v')),
      n: ink(e.querySelector('.v')),
      i: [...e.querySelectorAll('i')].map((i) => ({ c: i.getAttribute('style'), h: R(i).h })),
    })),
    base: R(at('#bars')).b,
    goal: R(at('#bars .goal')).b,
    barx: q('#barx span').map((e) => ({
      s: clean(e),
      on:
        getComputedStyle(e).visibility === 'visible' &&
        +getComputedStyle(e).opacity > 0 &&
        +getComputedStyle(e).fontSize.slice(0, -2) > 0,
      ...ink(e),
    })),
    nbox: seen(at('#nbox')),
    plot: seen(at('#nights')) && R(at('#nights')),
    navg: q('#navg p').map((e) => ({ s: clean(e), ...R(e) })),
    nights: q('#nights .n').map((e) => ({
      ok: e.classList.contains('ok'),
      v: clean(e.querySelector('.v')),
      n: R(e.querySelector('.v')),
      ...R(e),
      i: [...e.querySelectorAll('i')].map(R),
    })),
    lines: q('#nights .g').map((e) => ({ s: clean(e), y: R(e).t })),
    nx: q('#nx span').map((e) => [
      parseInt(e.textContent),
      e.querySelector('b') ? clean(e.querySelector('b')) : '',
      e.querySelector('b') ? ink(e.querySelector('b')) : null,
    ]),
    vo: seen(at('#vo2'))
      ? q('#vo2 text').map((e) => ({
          s: clean(e),
          x: +e.getAttribute('x'),
          y: +e.getAttribute('y'),
          k: e.getAttribute('class') || '',
          ...R(e),
        }))
      : null,
    path: at('#vo2 path')?.getAttribute('d') || '',
    rb: reads('bars'),
    rn: reads('nights'),
    rv: reads('vo2'),
  };
}

// Compares the two. `note(ok, place, shown, right)` collects the results.
function compare(d, T, W, older, note) {
  const { today, weeks, full, goal, nights, vo2, series } = T;
  const same = (where, a, b) => note(a === b, where, a, b),
    near = (where, a, b, by) => note(Math.abs(a - b) <= by, where, a, b), // NaN fails
    apartOk = (where, boxes) =>
      boxes.slice(1).forEach((b, i) => note(b.l >= boxes[i].r - 0.5, `${where} ${i + 1} and ${i + 2} touch`));
  note(d.wide <= W, 'the page scrolls sideways', d.wide, W);

  // Key figures, found by their label. A figure without data must be missing, never empty.
  const figs = new Map(d.figs.map((f) => [f[0].replace(/^Sleep.*/, 'Sleep'), f])),
    want = ['Trained this week'],
    lastNight = [...nights.values()].sort((a, b) => ms(a.d) - ms(b.d)).at(-1),
    h = series.hrv || {},
    rest = (series.rhr || []).slice(-14),
    fig = (k) => figs.get(k) || ['', '', ''],
    vLast = vo2.at(-1),
    vBest = vo2.find((p) => p.v === Math.max(...vo2.map((q) => q.v)));
  near('figure trained', mins(fig('Trained this week')[1]), weeks[11].sum, 0.6);
  near('figure goal', mins(fig('Trained this week')[2]), goal, 0.6);
  if (vLast) {
    want.push('VO2 max');
    const f = fig('VO2 max');
    same('figure VO2 max', parseFloat(f[1]).toFixed(1), vLast.v.toFixed(1));
    const m = /best ([\d.]+), (\d+ \w+(?: \d{4})?)$/.exec(f[2]) || [];
    same('figure VO2 max best', m[1], vBest.v.toFixed(1));
    same('figure VO2 max best date', m[2], far(vBest.d, today));
    same(
      'figure VO2 max old reading',
      /Last reading (\d+ \w+)/.exec(f[2])?.[1],
      apart(vLast.d, today) > 28 ? short(vLast.d) : undefined,
    );
  }
  if (lastNight) {
    want.push('Sleep');
    const f = fig('Sleep');
    same(
      'figure sleep label',
      f[0],
      lastNight.d === today ? 'Sleep last night' : 'Sleep, night to ' + short(lastNight.d),
    );
    near('figure sleep hours', mins(f[1]), lastNight.h * 60, 0.6);
    same('figure asleep at', toMin(/Asleep at (\d\d:\d\d)/.exec(f[2])?.[1] || ''), lastNight.bed);
    same(
      'figure sleep score',
      /score (\d+) of 100/.exec(f[2])?.[1],
      lastNight.s == null ? undefined : String(lastNight.s),
    );
  }
  // The variability has no date of its own. It is measured at night, so it is as old as the last night.
  if (h.week && !(lastNight && apart(lastNight.d, today) > 7)) {
    want.push('Heart rate variability');
    const f = fig('Heart rate variability');
    same('figure variability', parseInt(f[1]), +h.week);
    same('figure variability range', f[2], `7-day average. ${h.status}, normal is ${h.low} to ${h.high}`);
  }
  if (rest.length) {
    want.push('Resting heart rate');
    const f = fig('Resting heart rate'),
      end = rest.at(-1).d,
      two = rest.filter((r) => apart(r.d, end) < 14).map((r) => +r.v),
      m = /Average over (\d+) days (\d+)/.exec(f[2]);
    same('figure resting heart rate', parseInt(f[1]), +rest.at(-1).v);
    same(
      'figure resting heart rate old',
      / on (\d+ \w+)/.exec(f[2])?.[1],
      apart(end, today) > 2 ? short(end) : undefined,
    );
    if (two.length > 1) {
      near('figure resting heart rate average', +m?.[2], avg(two), 0.51);
      same(
        'figure resting heart rate days',
        +m?.[1],
        apart(rest.find((r) => apart(r.d, end) < 14).d, end) + 1,
      );
    }
  }
  same('which key figures there are', [...figs.keys()].join(), want.join());

  // Weeks.
  const px = (d.base - d.goal) / goal;
  same('number of weeks', d.bars.length, 12);
  same('goal in the legend', d.text.wgoal, `Goal, ${+(goal / 60).toFixed(1)} hours`);
  d.bars.forEach((x, i) => {
    const w = weeks[i],
      at = `week ${i + 1} `;
    if (w.known) near(at + 'number', x.v === '' ? NaN : +x.v, w.sum / 60, 0.0501);
    else same(at + 'number', x.v, '');
    for (const k of ['run', 'gym', 'oth'])
      near(
        at + k + ' height',
        sum(x.i.filter((s) => s.c.includes('--' + k)).map((s) => s.h)) / px,
        w[k],
        2.5,
      );
    same(at + 'label', d.barx[i].s, i === 11 ? 'Now' : short(w.w));
    const t = d.rb[i] || '',
      [head, body] = [t.slice(0, t.indexOf(':')), t.slice(t.indexOf(':') + 2)];
    same(at + 'line date', head, i === 11 ? 'This week so far' : 'Week of ' + short(w.w));
    if (!w.known) same(at + 'line', body, 'no data.');
    else if (!w.sum) same(at + 'line', body, 'no training.');
    else {
      near(at + 'line total', mins(body.split(/[.,]/)[0]), w.sum, 0.6);
      const only = ['run', 'gym', 'oth'].filter((k) => w[k]).length === 1;
      for (const [k, name] of [
        ['run', 'running'],
        ['gym', 'gym'],
        ['oth', 'other'],
      ]) {
        // prettier-ignore
        const m = new RegExp(only ? `all ${name}` : `${name} ([^,.]*)`, 'i').exec(body);
        if (only) note(!!m === w[k] > 0, at + 'line ' + k, body, w[k]);
        else near(at + 'line ' + k, m ? mins(m[1]) : 0, w[k], 0.6);
      }
    }
  });
  apartOk(
    'week labels',
    d.barx.filter((x) => x.on),
  );
  apartOk(
    'week numbers',
    d.bars.filter((x) => x.v).map((x) => x.n),
  );
  const s = d.text.wsub,
    k = Math.min(4, full.length >> 1);
  if (!weeks[11].known) same('week sentence', s, 'There are no trainings here yet.');
  else if (full.length < 2) same('week sentence', s, 'Your trend shows here after two full weeks.');
  else {
    const a = avg(full.slice(-k).map((w) => w.sum)),
      b = avg(full.slice(-2 * k, -k).map((w) => w.sum)),
      m = (
        k > 1
          ? /^You averaged (.+?) a week over the last (\d) full weeks, (?:(about the same) as|(up|down) from (.+?) in) the (\d) weeks before\./
          : /^You trained (.+?) last week,()? (?:(about the same) as|(up|down) from (.+?) in) the week before()?\./
      ).exec(s);
    const none = `There are no trainings in the last ${2 * k} full weeks.`;
    if (a + b === 0) same('week sentence', s.slice(0, none.length), none);
    else note(m, 'week sentence', s, 'a known sentence');
    if (m) {
      near('week sentence minutes', mins(m[1]), a, 0.6);
      if (k > 1) same('week sentence weeks', m[2] + m[6], '' + k + k);
      const dif = Math.round(a) - Math.round(b);
      same(
        'week sentence direction',
        m[3] || m[4],
        Math.abs(dif) < Math.max(10, Math.round(b) * 0.1) ? 'about the same' : dif > 0 ? 'up' : 'down',
      );
      if (m[5]) near('week sentence before', mins(m[5]), b, 0.6);
    }
    const g = /You reached your goal in (\d+) of the last (\d+) full weeks\.$/.exec(s) || [];
    same(
      'weeks at the goal',
      g[1] + ' of ' + g[2],
      full.filter((w) => w.sum >= goal).length + ' of ' + full.length,
    );
  }

  // Nights.
  same('sleep chart is there', d.nbox, !!lastNight);
  if (!lastNight) same('sleep sentence', d.text.ssub, 'There are no recorded nights yet.');
  else {
    const n = d.nights.length,
      size = Math.min(14, n),
      end = day(lastNight.d, older ? -n : 0),
      dates = [...Array(n)].map((_, i) => day(end, i - n + 1)),
      scale = d.lines
        .map((g) => ({
          m: g.s === '12:00' ? (g.y > d.plot.t + d.plot.h / 2 ? 720 : -720) : toMin(g.s),
          y: g.y,
        }))
        .sort((a, b) => a.y - b.y),
      [A, B] = [scale[0], scale.at(-1)],
      perPx = (B.m > A.m ? B.m - A.m : B.m - A.m + 1440) / (B.y - A.y),
      fine = 1.5 + 2 * perPx, // a part is at least 2 px high
      time = (y) => A.m + (y - A.y) * perPx;
    note([28, 14, 10, 7].includes(n), 'number of nights', n);
    if (!older) same('caption of the nights', d.text.ncap, `The numbers are hours asleep, last ${n} nights.`);
    dates.forEach((date, i) => {
      const x = nights.get(date),
        e = d.nights[i],
        t = d.rn[i] || '',
        at = `night ${i + 1} `,
        wd = 'Sun Mon Tue Wed Thu Fri Sat'.split(' ')[new Date(ms(date)).getUTCDay()];
      same(at + 'day', d.nx[i][0], +date.slice(8));
      if (d.nx[i][1]) same(at + 'month', d.nx[i][1], MONTHS[+date.slice(5, 7) - 1]);
      same(at + 'line date', t.split(': ')[0].replace(',', ''), `Night to ${wd} ${short(date)}`);
      if (!x) {
        same(at + 'without data', e.v + e.i.length, '–0');
        same(at + 'line', t.split(': ')[1], 'not recorded.');
        return;
      }
      same(at + 'number', e.v, x.h.toFixed(1));
      same(at + 'colour', e.ok, x.bed <= -30);
      near(at + 'start', time(e.i[0].t), x.bed, fine);
      near(at + 'end', time(e.i.at(-1).b), x.end, fine);
      note(e.n.t >= d.plot.t - 14, at + 'number is outside the chart', e.n.t, d.plot.t);
      // Mark each minute awake, then look for stretches. Slow and simple, and not how the app does it.
      const line = Array(x.end - x.bed).fill(0);
      for (const [a, b] of Array.isArray(x.wake) ? x.wake : [])
        for (let m = Math.max(a, x.bed); m < Math.min(b, x.end); m++) line[m - x.bed] = 1;
      const long = [...line.join('').matchAll(/1{15,}/g)].map((m) => [
        x.bed + m.index,
        x.bed + m.index + m[0].length,
      ]);
      same(at + 'gaps', e.i.length - 1, long.length);
      long.forEach(([a, b], j) => {
        if (!e.i[j + 1]) return;
        near(at + `gap ${j + 1} start`, time(e.i[j].b), a, fine);
        near(at + `gap ${j + 1} end`, time(e.i[j + 1].t), b, fine);
      });
      const c =
        /: (\d\d:\d\d) to (\d+:\d\d), (.+?) asleep(?:, (.+?) awake)?(?:, score (\d+))?\.(?: Longest time awake (\d\d:\d\d) to (\d\d:\d\d)\.)?$/.exec(
          t,
        );
      note(c, at + 'line', t, 'a known line');
      if (!c) return;
      same(at + 'line start', (toMin(c[1]) + 1440) % 1440, (x.bed + 1440) % 1440);
      same(at + 'line end', c[2], x.up);
      near(at + 'line asleep', mins(c[3]), x.h * 60, 0.6);
      near(at + 'line awake', c[4] ? mins(c[4]) : 0, x.aw ?? sum((x.wake || []).map(([a, b]) => b - a)), 0.6);
      same(at + 'line score', c[5], x.s == null ? undefined : String(x.s));
      const most = Math.max(0, ...long.map(([a, b]) => b - a));
      same(at + 'line longest awake', c[6] ? (toMin(c[7]) - toMin(c[6]) + 1440) % 1440 : 0, most);
    });
    apartOk(
      'night numbers',
      d.nights.map((x) => x.n),
    );
    apartOk(
      'month names',
      d.nx.filter((x) => x[2]).map((x) => x[2]),
    );
    note(d.navg.length > 0, 'average of the nights is missing');
    d.navg.forEach((p, j) => {
      const under = dates.filter((_, i) => d.nights[i].l >= p.l - 2 && d.nights[i].r <= p.r + 2),
        hrs = under.map((x) => nights.get(x)?.h).filter((x) => x != null);
      same(
        `average ${j + 1}`,
        p.s,
        `${hrs.length > 4 ? avg(hrs).toFixed(1) + ' hours on average' : hrs.length ? hrs.length + (hrs.length > 1 ? ' recorded nights' : ' recorded night') : 'Not recorded'}, ${span(under[0], under.at(-1))}`,
      );
    });
    // The sentences are about two weeks, or about the nights a small phone shows.
    const take = (to) => [...Array(size)].map((_, i) => nights.get(day(to, -i))).filter(Boolean),
      it = take(end),
      other = take(day(end, older ? size : -size)),
      t = d.text.ssub,
      words = size === 14 ? 'two weeks' : size + ' nights';
    if (it.length < 5) same('sleep sentence', t, 'There are too few recorded nights to show a trend.');
    else {
      const m =
        /^You usually fell asleep around (\d\d:\d\d) (in the last|in the|from) (.+?)(?:\.|, (?:(about the same) as|(.+?) (earlier|later) than) the (.+?) (before|after)\.) Of (\d+) recorded nights, you were asleep by 23:30 on (\d+) and slept 8 hours or more on (\d+)\.$/.exec(
          t,
        );
      note(m, 'sleep sentence', t, 'a known sentence');
      if (m) {
        const bed = mid(it.map((x) => x.bed)),
          dif = bed - mid(other.map((x) => x.bed));
        near('usually fell asleep around', toMin(m[1]), bed, 0.6);
        same(
          'sleep sentence nights',
          m[2] + ' ' + m[3],
          older
            ? `from ${span(day(end, 1 - size), end)}`
            : apart(lastNight.d, today) > 2
              ? `in the ${words} to ${short(lastNight.d)}`
              : `in the last ${words}`,
        );
        same('sleep sentence compares', !!m[7], other.length >= 5);
        if (m[7]) {
          same('sleep sentence compared with', m[7] + ' ' + m[8], words + (older ? ' after' : ' before'));
          if (m[4]) note(Math.abs(dif) < 15.6, 'sleep sentence about the same', dif, 'under 15 min');
          else {
            near('sleep sentence difference', mins(m[5]), Math.abs(dif), 1.1);
            same('sleep sentence direction', m[6], dif < 0 ? 'earlier' : 'later');
          }
        }
        same('recorded nights', +m[9], it.length);
        same('nights by 23:30', +m[10], it.filter((x) => x.bed <= -30).length);
        same('nights of 8 hours or more', +m[11], it.filter((x) => +x.h.toFixed(1) >= 8).length);
      }
    }
  }

  // VO2 max.
  const v = d.text.vsub;
  if (!vLast) same('VO2 max sentence', v, 'There are no VO2 max readings from the last 12 months.');
  else {
    const m =
        /^(?:Your VO2 max is ([\d.]+)|Your last reading was ([\d.]+) on (\d+ \w+))(?:\.|, (?:(about the same) as on|(up|down) ([\d.]+) since) (\d+ \w+(?: \d{4})?)\.)/.exec(
          v,
        ),
      rest = m ? v.slice(m[0].length).trim() : '',
      // The reading nearest to eight weeks before the last one, and the newer of two that are as near.
      before = vo2
        .filter((p) => apart(p.d, vLast.d) >= 28)
        .sort((a, b) => Math.abs(apart(a.d, vLast.d) - 56) - Math.abs(apart(b.d, vLast.d) - 56))[0];
    note(m, 'VO2 max sentence', v, 'a known sentence');
    if (m) {
      same('VO2 max sentence value', m[1] || m[2], vLast.v.toFixed(1));
      same('VO2 max sentence old reading', m[3], apart(vLast.d, today) > 28 ? short(vLast.d) : undefined);
      same('VO2 max sentence compares', !!m[7], !!before);
      if (before && m[7]) {
        const dif = +(vLast.v - before.v).toFixed(1),
          then = vo2.filter((p) => far(p.d, today) === m[7])[0];
        note(
          then &&
            Math.abs(Math.abs(apart(then.d, vLast.d) - 56) - Math.abs(apart(before.d, vLast.d) - 56)) < 0.5,
          'VO2 max sentence date',
          m[7],
          far(before.d, today),
        );
        same(
          'VO2 max sentence direction',
          m[4] || m[5],
          Math.abs(dif) < 0.3 ? 'about the same' : dif > 0 ? 'up' : 'down',
        );
        if (m[6]) near('VO2 max sentence difference', +m[6], Math.abs(dif), 0.01);
      }
      const top = vBest.v,
        b = /^Your best in 12 months was ([\d.]+) on (\d+ \w+(?: \d{4})?), ([\d.]+) higher\.$/.exec(rest);
      if (!before)
        same(
          'VO2 max second sentence',
          rest,
          'Your trend shows here once you have readings four weeks apart.',
        );
      else if (vLast.v < top) {
        same('VO2 max best', b?.[1], top.toFixed(1));
        same('VO2 max best date', b?.[2], far(vBest.d, today));
        near('VO2 max below the best', +b?.[3], top - vLast.v, 0.051);
      } else
        same(
          'VO2 max second sentence',
          rest,
          vo2.some((p) => p.v < vLast.v) ? 'That is your best in 12 months.' : '',
        );
    }
  }
  const drawn = vo2.length > 1 && vo2[0].d !== vLast.d;
  same('VO2 max chart is there', !!d.vo, drawn);
  if (drawn && d.vo) {
    const ticks = d.vo.filter((t) => !t.k && t.x === 0),
      [a, b] = [ticks[0], ticks.at(-1)],
      value = (y) => +a.s + ((y + 4 - a.y) / (b.y - a.y)) * (+b.s - +a.s),
      pts = d.path.slice(1).split('L').map((p) => p.split(' ').map(Number)), // prettier-ignore
      perDay = (pts.at(-1)[0] - pts[0][0]) / apart(vo2[0].d, vLast.d),
      when = (x) => (x - pts[0][0]) / perDay;
    same('VO2 max points', pts.length, vo2.length);
    vo2.forEach((p, i) => {
      if (!pts[i]) return;
      near(`VO2 max point ${i + 1} height`, value(pts[i][1]), p.v, 0.03);
      near(`VO2 max point ${i + 1} date`, when(pts[i][0]), apart(vo2[0].d, p.d), 0.3);
      note(
        (d.rv[i] || '').endsWith(': ' + p.v.toFixed(1)) &&
          d.rv[i].includes(' ' + p.d.slice(0, 4)) &&
          d.rv[i].startsWith(+p.d.slice(8) + ' '),
        `VO2 max line ${i + 1}`,
        d.rv[i],
        p.d + ' ' + p.v,
      );
    });
    // Month names stand at the first day of their month. The two dates at the ends stand at that day.
    d.vo
      .filter((t) => !t.k && t.x > 0)
      .forEach((t, i) => {
        const on = day(vo2[0].d, Math.round(when(t.x))),
          ok = / /.test(t.s)
            ? short(on) === t.s
            : on.endsWith('-01') &&
              (/^\d/.test(t.s) ? on.startsWith(t.s + '-01') : MONTHS[+on.slice(5, 7) - 1] === t.s);
        note(ok, `VO2 max month ${i + 1}`, t.s, on);
      });
    const all = vo2.map((p) => p.v),
      labels = d.vo.filter((t) => t.k);
    labels.forEach((t, i) => {
      const n = t.s.replace(/[^\d.]/g, ''),
        right = /Best/.test(t.s)
          ? [Math.max(...all)]
          : /Lowest/.test(t.s)
            ? [Math.min(...all)]
            : t.k === 'end'
              ? [vLast.v]
              : all;
      note(
        right.some((x) => x.toFixed(1) === n),
        `VO2 max number ${i + 1}`,
        t.s,
        right.join(),
      );
      note(t.r <= W && t.l >= 0, `VO2 max number ${i + 1} is cut off`);
    });
    d.vo.forEach((t, i) =>
      d.vo
        .slice(i + 1)
        .forEach((u) =>
          note(
            t.r <= u.l || u.r <= t.l || t.b - 4 <= u.t || u.b - 4 <= t.t,
            `VO2 max texts "${t.k || 'axis'}" and "${u.k || 'axis'}" touch`,
            t.s,
            u.s,
          ),
        ),
    );
    for (const [word, x] of [
      ['Best', Math.max(...all)],
      ['Lowest', Math.min(...all)],
    ])
      // prettier-ignore
      same(`VO2 max ${word} has a number`, labels.some((t) => t.s.startsWith(word)), word === 'Best' ? vLast.v < x : vLast.v > x);
  }
}

const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', woff2: 'font/woff2' }; // prettier-ignore
// Serves the app. `change(file, text)` can hide a mistake in it, to see if the checks find it.
const serve = (port, change = (f, t) => t) =>
  new Promise((ok) => {
    const s = http
      .createServer((q, r) => {
        const f = q.url.split('?')[0].slice(1) || 'index.html';
        try {
          let b = fs.readFileSync(path.join(root, f));
          if (/\.(js|css|html)$/.test(f)) b = change(f, b.toString());
          r.setHeader('content-type', TYPES[f.split('.').pop()] || 'text/plain');
          r.end(b);
        } catch {
          r.statusCode = 404;
          r.end();
        }
      })
      .listen(port, () => ok(s));
  });

// Opens the app with this data on this day and checks it at each width. Gives back { n, bad }.
async function judge(browser, port, raw, today, { widths = [320, 360, 390, 820, 1440], shots } = {}) {
  const T = truth(raw, today),
    bad = [];
  let n = 0;
  const ctx = await browser.newContext({
    // The charts grow in when a view opens. The numbers are checked where they end up.
    reducedMotion: 'reduce', viewport: { width: 390, height: 844 }, timezoneId: 'Europe/Copenhagen', locale: 'en-GB' }); // prettier-ignore
  await ctx.clock.setFixedTime(new Date(today + 'T13:00:00Z'));
  await ctx.route('https://api.github.com/**', async (r) => {
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }; // prettier-ignore
    if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers });
    const file = { sha: 'x', content: Buffer.from(JSON.stringify(raw)).toString('base64') };
    if (r.request().url().includes('/sync/ask'))
      return r.fulfill({ status: 200, headers, json: await require('./ask.js')(r.request()) });
    r.fulfill({
      status: 200,
      headers,
      json: r.request().url().includes('/contents/') ? file : { private: true },
    });
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => bad.push({ where: 'error in the page: ' + e.message }));
  await p.goto(`http://localhost:${port}/`);
  await p.fill('#tok', 'good');
  await p.fill('#p1', 'password-123');
  await p.fill('#p2', 'password-123');
  await p.click('#setup .ink');
  await p.waitForSelector('#main:not([hidden])');
  await p.evaluate(() => document.fonts.ready);
  const check = async (W, older) => {
    compare(await p.evaluate(read), T, W, older, (ok, where, shown, right) => {
      n++;
      if (!ok) bad.push({ where: `${where}, ${W} px${older ? ', nights before' : ''}`, shown, right });
    });
    if (shots)
      for (const id of ['figs', 'bars', 'vo2', 'ssub']) {
        const el = await p.$(id === 'figs' ? '#figs' : `.card:has(#${id})`);
        await el.screenshot({ path: path.join(shots, `${today}-${W}-${id}${older ? '-before' : ''}.png`) });
      }
  };
  for (const W of widths) {
    await p.setViewportSize({ width: W, height: 844 });
    // The charts draw again when their box has a new width.
    await p.evaluate(() => new Promise((ok) => requestAnimationFrame(() => setTimeout(ok, 60))));
    await check(W, false);
    if (await p.isVisible('#nold')) {
      await p.click('#nold');
      await check(W, true);
      await p.click('#nold');
    }
  }
  await ctx.close();
  return { n, bad };
}
module.exports = { serve, judge, truth, day };

if (require.main === module)
  (async () => {
    const opt = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('='))), // prettier-ignore
      given = process.argv.slice(2).find((a) => !a.startsWith('--')),
      file = given || path.join(__dirname, 'example-data.json'),
      raw = JSON.parse(fs.readFileSync(file)),
      port = +opt.port || 8080,
      today = opt.today || String(raw.app?.summary?.updatedAt || new Date().toISOString()).slice(0, 10);
    if (opt.shots) fs.mkdirSync(opt.shots, { recursive: true });
    const srv = await serve(port),
      browser = await chromium.launch();
    try {
      let n = 0;
      const bad = [];
      for (const t of given || opt.today ? [today] : [today, day(today, 45)]) {
        const r = await judge(browser, port, raw, t, { shots: opt.shots });
        n += r.n;
        bad.push(...r.bad.map((b) => ({ ...b, where: t === today ? b.where : b.where + ', 45 days later' })));
      }
      for (const b of bad)
        console.log('WRONG ' + b.where + ('values' in opt && 'right' in b ? `: shows ${b.shown}, should be ${b.right}` : '')); // prettier-ignore
      if (n < 500) console.log(`WRONG only ${n} checks ran`);
      process.exitCode = bad.length || n < 500 ? 1 : 0;
    } finally {
      await browser.close();
      srv.close();
    }
  })();
