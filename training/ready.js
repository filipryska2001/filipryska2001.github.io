// How ready you are to train today, 0 to 100. Garmin's own score is not in the interface this app may use, so this is our
// own estimate. Each sign is compared with what is normal for you: 75 is a normal day, more is better.
// Everything except draw() is pure, so tests/ready.test.js can check it.
const Ready = (() => {
  // How much each sign counts. Chosen by us: the night and the heart say most, the day before says least.
  const WEIGHT = { sleep: 30, hrv: 25, rhr: 15, load: 10, body: 15, day: 5 },
    NAME = {
      sleep: 'Sleep',
      hrv: 'Heart rate variability',
      rhr: 'Resting heart rate',
      load: 'Training, 7 days',
      body: 'Tired body parts',
      day: 'Yesterday',
    },
    USUAL = 75,
    READY = 75,
    CALM = 60, // under this, a hard session waits
    REST = 45,
    JUMP = 1.5, // times the average of your last four weeks: more than this is a jump
    ENOUGH = 7, // days it takes to know what is normal for you
    clamp = (n) => Math.max(0, Math.min(100, n)),
    word = (n) => (n >= READY ? 'Ready' : n >= CALM ? 'Good to go' : n >= REST ? 'Take it easy' : 'Rest'),
    // Above, at or below your normal.
    side = (p) => (p >= 84 ? 1 : p <= 64 ? -1 : 0),
    spread = (a, m = mean(a)) => Math.sqrt(mean(a.map((x) => (x - m) ** 2)));

  // The signs of one night: sleep, heart rate variability and resting heart rate, each against what is normal for you.
  function night(series, now) {
    const rows = [],
      gone = [],
      // The value of one day against the 30 days before it.
      split = (list, d, k) => {
        const L = (list || []).filter(
          (x) => x.d <= d && gap(x.d, d) <= 30 && Number.isFinite(x[k] == null ? NaN : +x[k]),
        );
        return {
          at: L.find((x) => x.d === d),
          last: L.at(-1),
          was: L.filter((x) => x.d < d && !series.calm?.[x.d]).map((x) => +x[k]),
        };
      },
      put = (key, points, value, usual) =>
        rows.push({
          key,
          name: NAME[key],
          points: Math.round(clamp(points)),
          value,
          usual,
          side: side(clamp(points)),
        }),
      miss = (key, last) => gone.push({ key, name: NAME[key], last: last?.d || '' });

    const H = split(
        (series.nights || []).map((n) => ({ ...n, all: slept(n) })),
        now,
        'all',
      ),
      Q = split(series.nights, now, 's');
    if (H.at && H.was.length >= ENOUGH) {
      const h = H.at.all,
        by = [USUAL + (h - mean(H.was)) * 18];
      if (Q.at && Q.was.length >= ENOUGH) by.push(USUAL + (+Q.at.s - mean(Q.was)) * 1.3);
      // A long average does not make a very short night a good one.
      put(
        'sleep',
        Math.min(mean(by), h < 6 ? 45 : 100),
        hm(Math.round(+H.at.h * 60)) + (H.at.nap ? ` + nap ${hm(+H.at.nap)}` : ''),
        hm(Math.round(mean(H.was) * 60)),
      );
    } else miss('sleep', H.last);

    // One night alone jumps around, so the last night and the average of 7 nights count half each.
    const V = split(series.hrvs, now, 'v');
    if (V.at && V.was.length >= ENOUGH) {
      const m = mean(V.was),
        sd = Math.max(5, spread(V.was)),
        week = mean([...V.was.slice(-6), +V.at.v]);
      put(
        'hrv',
        USUAL + ((+V.at.v - m) / sd) * 9 + ((week - m) / sd) * 14,
        V.at.v + ' ms',
        Math.round(m) + ' ms',
      );
    } else miss('hrv', V.last);

    const R = split(series.rhr, now, 'v');
    if (R.at && R.was.length >= ENOUGH)
      put('rhr', USUAL - (+R.at.v - mean(R.was)) * 6, String(R.at.v), String(Math.round(mean(R.was))));
    else miss('rhr', R.last);
    return { rows, gone, split, put, miss, short: !!H.at && H.at.all < 6 };
  }

  // o = { now: the day, plan, acts, series, F: tiredness per body part (0 to 100), feel: your own answers }.
  // Training of the day itself counts, so the score drops after you trained.
  function score({ now, plan = new Map(), acts, series = {}, F = {}, feel = {} }) {
    const { rows, gone, split, put, miss, short } = night(series, now);
    // Without anything from last night there is nothing new to say about today.
    if (!rows.length) return { score: null, word: '', rows, gone, hold: '' };

    const A = [...acts.values()].filter((a) => a.date <= now),
      sum = (from, to) =>
        A.filter((a) => gap(a.date, now) >= from && gap(a.date, now) < to).reduce((t, a) => t + strain(a), 0),
      usual = sum(7, 35) / 4,
      week = sum(0, 7),
      { planned } = against(plan, acts, add(now, -6), now, now),
      known = usual > 0 && A.some((a) => gap(a.date, now) >= 28),
      // The plan is what you are compared with. A jump over your last four weeks still counts, also when it was planned.
      jump = known ? week / usual : 0,
      cut = jump > JUMP ? USUAL - (jump - JUMP) * 45 : 100,
      side = (x) => (x > 1 ? USUAL - (x - 1) * 45 : USUAL + (1 - x) * 25);
    if (planned > 0) {
      put('load', Math.min(side(week / planned), cut), String(Math.round(week)), String(Math.round(planned)));
      rows.at(-1).than = 'planned';
    } else if (known) put('load', side(jump), String(Math.round(week)), String(Math.round(usual)));
    else miss('load');

    const hot = Object.entries(F).sort((a, b) => b[1] - a[1]),
      top = hot.slice(0, 3);
    if (top.length) {
      const n = hot.filter(([, v]) => v >= 50).length;
      put(
        'body',
        100 - mean(top.map((x) => x[1])),
        n ? `${n} tired` : hot[0][1] >= 25 ? 'A little' : 'None',
        '',
      );
    }

    const y = add(now, -1),
      S1 = split(series.daily, y, 'stress'),
      S2 = split(series.daily, y, 'steps'),
      day = [];
    if (S1.at && S1.was.length >= ENOUGH) day.push((mean(S1.was) - S1.at.stress) * 2.5);
    if (S2.at && S2.was.length >= ENOUGH)
      day.push(Math.max(-25, Math.min(8, (1 - S2.at.steps / Math.max(1, mean(S2.was))) * 14)));
    if (day.length)
      put(
        'day',
        USUAL + day.reduce((t, x) => t + x, 0),
        [
          S2.at?.steps != null && (S2.at.steps / 1000).toFixed(1) + 'k steps',
          S1.at?.stress != null && 'stress ' + S1.at.stress,
        ]
          .filter(Boolean)
          .join(', '),
        '',
      );
    else miss('day', S2.last || S1.last);

    let n =
      rows.reduce((t, r) => t + r.points * WEIGHT[r.key], 0) / rows.reduce((t, r) => t + WEIGHT[r.key], 0);
    // Some things matter more than an average, whatever the other signs say. The advice of the day uses the same ones.
    const by = finished(plan, acts),
      hard = (d) => A.some((a) => a.date === d && a.kind === 'run' && isHard(a, by.get(a))),
      sore = (v) => Object.keys(feel).filter((m) => feel[m] >= v),
      hurt = sore(3),
      sign = signs(series, now),
      caps = [
        hurt.length && [REST - 1, `${hurt[0]}: painful`],
        series.calm?.[now] && [CALM - 1, series.calm[now].hold],
        hard(now) && [CALM - 1, 'Hard run today'],
        hard(y) && [CALM - 1, 'Hard run yesterday'],
        short && [CALM - 1, 'Short night'],
        sign.low && [CALM - 1, 'Variability is low'],
        sign.up >= 4 && [CALM - 1, 'Resting heart rate is up'],
        sore(2).length && [CALM - 1, `${sore(2)[0]}: sore`],
        hot[0]?.[1] >= 70 && [CALM - 1, `${hot[0][0]}: very tired`],
      ].filter(Boolean),
      cap = caps.filter((c) => c[0] < n).sort((a, b) => a[0] - b[0])[0];
    if (cap) n = cap[0];
    n = Math.round(n);
    const over =
      A.some((a) => a.date === now) &&
      ![...plan.values()].some((p) => p.date === now && p.status === 'planned');
    return {
      score: n,
      word: over ? 'Done for today' : word(n),
      rows,
      gone,
      hold: cap?.[1] || '',
      hurt: hurt[0] || '',
    };
  }

  // The words the advice of the day uses when it should hold back, or ''.
  const reason = (r) =>
    r.score == null || r.score >= CALM
      ? ''
      : r.hurt
        ? `you said your ${r.hurt.toLowerCase()} ${/s$/.test(r.hurt) ? 'are' : 'is'} painful`
        : 'your readiness is low';

  const own = () => {
    const s = S.app.get('sore');
    return s?.date === today() ? s.parts || {} : {};
  };
  // Today, with everything up to this moment.
  function current() {
    const now = Date.now(),
      feel = own();
    return score({
      now: today(),
      plan: S.plan,
      acts: S.acts,
      series: S.app.get('series') || {},
      F: Body.tired(Body.loads(S.plan, S.acts, now, S.app.get('series') || {}), now),
      feel,
    });
  }
  // The mornings before, each with only what was known then, so without the nap later that day.
  function history(days = 14) {
    const t = today(),
      now = Date.now(),
      all = Body.loads(S.plan, S.acts, now, S.app.get('series') || {}),
      list = Object.assign(
        all.filter((x) => !x.plan),
        { speed: all.speed },
      );
    const series = S.app.get('series') || {};
    return [...Array(days - 1)].map((_, i) => {
      const d = add(t, i - days + 1),
        acts = new Map([...S.acts].filter(([, a]) => a.date < d)),
        r = score({
          now: d,
          plan: S.plan,
          acts,
          series: {
            ...series,
            nights: (series.nights || []).map((n) => (n.d === d ? { ...n, nap: 0 } : n)),
          },
          F: Body.tired(list, D(d).getTime() + 288e5),
        });
      return { d, n: r.score };
    });
  }

  const arrow = (s) => (s > 0 ? '▲' : s < 0 ? '▼' : '●');
  function draw() {
    const el = $('ready'),
      r = current(),
      n = r.score,
      tone = n == null ? '' : n >= CALM ? 'ok' : n >= REST ? 'calm' : 'low',
      H = [...history(), { d: today(), n }];
    el.hidden = !S.app.size;
    el.className = 'tile ' + tone;
    $('rnum').textContent = n ?? '–';
    $('rword').textContent = n == null ? 'Waiting for last night' : r.word;
    // A phone first shows only this: what holds it back, or the signs that pull it down.
    const down = r.rows.filter((x) => x.side < 0).map((x) => x.name.toLowerCase().replace(/,.*/, ''));
    $('rhold').innerHTML = r.hold
      ? E(r.hold)
      : down.length
        ? `<span class="brief">▼ ${E(down.slice(0, 2).join(', '))}</span>`
        : '';
    $('rring').style.setProperty('--p', n ?? 0);
    $('rring').setAttribute(
      'aria-label',
      n == null ? 'No readiness score yet' : `Readiness ${n} of 100. ${r.word}`,
    );
    $('rrows').innerHTML =
      r.rows
        .map(
          (x) =>
            `<li class="s${x.side}"><span>${x.name}</span><b>${E(x.value)}</b><small>${x.usual ? (x.than || 'usual') + ' ' + E(x.usual) : ''}</small><i aria-label="${x.side > 0 ? 'pulls it up' : x.side < 0 ? 'pulls it down' : 'normal'}">${arrow(x.side)}</i></li>`,
        )
        .join('') +
      r.gone
        .filter((x) => x.key !== 'load')
        .map(
          (x) =>
            `<li class="gone"><span>${x.name}</span><b>No data</b><small>${x.last ? 'last ' + fd(x.last) : ''}</small><i></i></li>`,
        )
        .join('');
    $('rdays').innerHTML = H.map(
      (x) =>
        `<span title="${E(fd(x.d))}: ${x.n ?? 'no score'}"${x.d === today() ? ' class="on"' : ''}><b>${x.n ?? '–'}</b><i style="height:${x.n == null ? 2 : Math.max(4, x.n)}%" class="${x.n == null ? '' : x.n >= CALM ? 'ok' : x.n >= REST ? 'calm' : 'low'}"></i><small>${D(x.d).getDate()}</small></span>`,
    ).join('');
  }
  return { score, night, USUAL, JUMP, reason, current, history, draw, word, WEIGHT, CALM };
})();
