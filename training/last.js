// The page "Last workout": one training against what was planned for it, and its heart rate.
// look() and everything above it are pure: they take data and give back plain values. The iPhone widget uses look() as it
// is, and tests/last.test.js checks it. What the watch file says (laps, heart rate over time) is in app.garmin.more, from
// sync/fit.py in the data repository, for the newest trainings only.
const Last = (() => {
  // Where "as planned" ends. Chosen by us.
  const SHORT = 0.85, // less of the time or the distance than this is short
    LONG = 1.25,
    ROOM = 3, // seconds per km beside the planned pace that do not count
    EVEN = 20, // seconds per km between the fastest and the slowest repeat
    WALK = 2.1, // metres a second, about 7:55 per km. Above it you were jogging.
    FALL = [20, 10]; // beats the heart rate falls in a break: good, and fair
  const sec = (m, s) => +m * 60 + +s,
    mmss = (s, r = Math.round(s)) => Math.floor(r / 60) + ':' + pad(r % 60),
    many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`,
    nums = (t) => (t ? String(t).split(' ').map(Number) : []),
    when = (a) => a.date + (a.time || '');

  // The trainings to page through, newest first. Something of less than five minutes is no workout.
  const order = (acts, now) =>
    [...acts]
      .filter(([, a]) => a.date <= now && +a.min >= 5)
      .sort((x, y) => (when(x[1]) < when(y[1]) ? 1 : -1))
      .slice(0, 6)
      .map(([id]) => id);

  // What the steps of a planned run ask for. A part that is not in the steps stays null.
  function wanted(p) {
    const T = (p?.steps || []).join('\n'),
      r = T.match(/^(\d+) ?[×x] ?(\d+(?:\.\d+)?) min at (\d+):(\d\d) to (\d+):(\d\d) per km/m),
      b = T.match(/heart rate between (\d+) and (\d+)/),
      top = T.match(/heart rate close to \d+, never over (\d+)/);
    return {
      reps: r ? { n: +r[1], s: r[2] * 60, fast: sec(r[3], r[4]), slow: sec(r[5], r[6]) } : null,
      walk: /min walking between/.test(T),
      // Strides and a time trial raise the heart rate on purpose, so there the top is not for the whole run.
      beats: b ? [+b[1], +b[2]] : top ? [0, +top[1]] : null,
      strides: /strides/.test(T),
    };
  }

  // Laps of the same kind in a row are one block: the watch also starts a new lap at every kilometre.
  function join(laps) {
    const out = [];
    let at = 0;
    for (const l of laps || []) {
      const p = out.at(-1);
      if (p && p.kind === l.kind)
        Object.assign(p, { s: p.s + l.s, m: p.m + (l.m || 0), end: l.end, to: at + l.s });
      else out.push({ kind: l.kind, s: l.s, m: l.m || 0, end: l.end, from: at, to: at + l.s });
      at += l.s;
    }
    return out;
  }

  // A heart rate cannot climb 22 beats in 20 seconds while the pace stays the same. When the line does, the watch had
  // lost it and found it again, so what came before was too low. Gives the second it was right again, or 0.
  // The first two minutes do not count, because every run starts with a climb.
  function jump(hr, cms, step) {
    if (!cms.length) return 0;
    const w = Math.max(1, Math.round(20 / step)),
      about = (L) => (L.length ? L.reduce((t, x) => t + x, 0) / L.length : 0);
    for (let i = Math.ceil(120 / step); i + w < hr.length; i++) {
      if (!hr[i] || !hr[i + w] || hr[i + w] - hr[i] < 22) continue;
      const before = about(cms.slice(Math.max(0, i - 5 * w), i - w)),
        now = about(cms.slice(i - w, i + w + 1));
      if (before && now <= before * 1.06) return (i + w) * step;
    }
    return 0;
  }

  // Everything about one training, without drawing.
  function look(plan, acts, more, id) {
    const a = acts.get(id);
    if (!a) return null;
    const [pid, p] = Detail.planOf(plan, id),
      m = more?.[id] || {},
      run = a.kind === 'run',
      want = wanted(run ? p : null),
      hr = nums(m.hr),
      cms = nums(m.cms),
      step = m.step || 10,
      guess = estimated(a),
      known = +a.hr > 0 && !guess,
      doubt = known ? jump(hr, cms, step) : 0,
      sure = hr.slice(Math.ceil(doubt / step)).filter(Boolean),
      blocks = join(m.laps),
      fast = blocks.some((b) => b.kind === 'recovery')
        ? blocks.filter((b) => b.kind === 'active' && b.m)
        : [],
      checks = [],
      check = (key, name, value, tone, plan = '') => checks.push({ key, name, value, tone, plan }),
      amount = (done, of) => {
        const x = done / of;
        return x < 0.5 ? 'poor' : x < SHORT || x > LONG ? 'fair' : 'good';
      },
      min = { done: Math.round(+a.min || 0), plan: p ? +p.min || 0 : null },
      km = run ? { done: +a.km || 0, plan: p ? +p.km || null : null } : null,
      load = { done: +a.load || null, plan: p && p.load != null ? +p.load : null },
      z = known ? Detail.zones({ ...a, kind: 'run' }) : null,
      out = {
        id,
        date: a.date,
        time: a.time || '',
        kind: a.kind,
        title: p?.title || named(a),
        planned: !!p,
        planId: pid || '',
        min,
        km,
        load,
        effort: +a.effort || null,
        heart: {
          state: guess ? 'estimated' : known ? 'measured' : 'none',
          avg: known ? +a.hr : null,
          max: known ? +a.max || null : null,
          // Seconds from the start in which the watch read too low, and the average after them.
          doubt,
          sureAvg: doubt && sure.length ? Math.round(sure.reduce((t, x) => t + x, 0) / sure.length) : null,
          easy: z ? z.easy : null,
          steady: z ? z.steady : null,
          hard: z ? z.hard : null,
          band: want.beats,
          line: known ? hr : [],
          step,
        },
        reps: [],
        blocks,
        checks,
      };
    let well = '',
      next = '',
      word = '',
      tone = '';
    if (!p) return Object.assign(out, { word: 'Not in the plan', tone, well, next });

    const long = amount(min.done, min.plan || min.done),
      share = km?.plan && !want.reps ? km.done / km.plan : min.plan ? min.done / min.plan : 1,
      short = share < SHORT,
      over = share > LONG;

    if (want.reps && fast.length) {
      const { n, s, fast: top, slow } = want.reps,
        full = fast.filter((b) => b.s >= s * 0.8),
        L = full.length ? full : fast;
      out.reps = L.map((b) => ({ pace: Math.round((b.s * 1000) / b.m), from: b.from, to: b.to }));
      const P = out.reps.map((r) => r.pace),
        pace = Math.round(L.reduce((t, b) => t + b.s, 0) / (L.reduce((t, b) => t + b.m, 0) / 1000)),
        spread = Math.max(...P) - Math.min(...P),
        off = pace < top - ROOM ? pace - top : pace > slow + ROOM ? pace - slow : 0,
        rests = blocks.filter((b, i) => b.kind === 'recovery' && b.m && blocks[i + 1]?.kind === 'active'),
        speed = rests.length ? rests.reduce((t, b) => t + b.m, 0) / rests.reduce((t, b) => t + b.s, 0) : 0,
        jogged = want.walk && speed > WALK,
        // Only breaks after the watch had the heart rate right.
        falls = rests
          .map((b) => [blocks[blocks.indexOf(b) - 1], b])
          .filter(([r, b]) => known && r?.end && b.end && r.from >= doubt)
          .map(([r, b]) => r.end - b.end),
        missed = full.length < n,
        uneven = L.length > 1 && spread > EVEN,
        drop = falls.length ? Math.round(median(falls)) : null,
        say = mmss;
      check(
        'reps',
        'Repeats',
        `${full.length} of ${n}`,
        full.length >= n ? 'good' : full.length < n / 2 ? 'poor' : 'fair',
        String(n),
      );
      check(
        'pace',
        'Pace',
        `${say(pace)} per km`,
        !off ? 'good' : Math.abs(off) > 30 ? 'poor' : 'fair',
        `${say(top)} to ${say(slow)}`,
      );
      if (L.length > 1)
        check('even', 'Evenness', `${spread} s apart`, spread <= EVEN ? 'good' : 'fair', `under ${EVEN} s`);
      if (want.walk && speed)
        check('breaks', 'Breaks', jogged ? 'Jogged' : 'Walked', jogged ? 'fair' : 'good', 'walk');
      if (drop != null)
        check(
          'fall',
          'Heart rate in breaks',
          drop > 0 ? `${drop} beats down` : 'Did not fall',
          drop >= FALL[0] ? 'good' : drop >= FALL[1] ? 'fair' : 'poor',
          `${FALL[0]} down`,
        );
      check('time', 'Time', `${min.done} of ${min.plan} min`, long, '');
      word =
        off < 0
          ? missed || short
            ? 'Fast and short'
            : 'A bit too fast'
          : off > 0
            ? missed || short
              ? 'Slow and short'
              : 'Slower than plan'
            : missed || short
              ? 'Good, a bit short'
              : over
                ? 'Longer than plan'
                : uneven
                  ? 'Good, but uneven'
                  : 'As planned';
      well = !missed
        ? `You did all ${n} repeats${L.length > 1 && spread <= EVEN ? ', and they were even' : ''}.`
        : L.length > 1 && spread <= EVEN
          ? `Your repeats were even, all within ${spread} seconds per km.`
          : `You did ${many(full.length, 'good repeat')}.`;
      const goal = say((top + slow) / 2);
      next =
        off < 0
          ? `Start the repeats at ${goal} per km${jogged ? ' and walk the breaks' : ''}.`
          : jogged
            ? 'Walk the breaks, so your heart rate comes down.'
            : off > 0
              ? `Aim for ${say(slow)} per km, with one repeat less if you need it.`
              : missed
                ? 'The same again, with one repeat more.'
                : drop != null && drop < FALL[1]
                  ? 'Take the breaks slower, so your heart rate comes down.'
                  : uneven
                    ? 'Start a little slower, so every repeat has the same pace.'
                    : 'The same again.';
    } else {
      if (km?.plan && !want.reps)
        check('km', 'Distance', `${km.done.toFixed(1)} of ${+km.plan} km`, amount(km.done, km.plan));
      else check('time', 'Time', `${min.done} of ${min.plan} min`, long);
      let hot = '';
      if (want.beats) {
        const top = want.beats[1],
          // From the line when there is one, otherwise from the minutes in zones 1 and 2, which end at the same number.
          calm = sure.length
            ? sure.filter((x) => x <= top).length / sure.length
            : z && min.done
              ? z.easy / min.done
              : null,
          room = want.strides ? 0.15 : 0;
        if (calm != null) {
          hot = calm >= 0.75 - room ? 'good' : calm >= 0.5 - room ? 'fair' : 'poor';
          check('beats', `Under ${top} bpm`, `${Math.round(calm * 100)}% of the time`, hot, 'most of it');
        }
        well =
          hot === 'good'
            ? 'Your heart rate stayed easy, just as it should.'
            : !short
              ? 'You did the whole distance.'
              : '';
        next =
          hot === 'good'
            ? 'The same again.'
            : hot
              ? `Start slower, and walk for a minute when your heart rate passes ${top}.`
              : '';
      } else if (a.kind === 'gym') {
        const G = (p.steps || []).map(Gym.read).filter(Boolean),
          of = G.reduce((t, x) => t + x.of, 0),
          done = (p.sets || []).reduce((t, x) => t + (x.reps || []).length, 0);
        if (of)
          check(
            'sets',
            'Sets',
            done ? `${done} of ${of}` : 'Not logged',
            done ? amount(Math.min(done, of), of) : '',
            String(of),
          );
        well = short ? '' : done >= of && of ? 'You did every set.' : 'You trained as long as planned.';
        next = !of || done ? '' : 'Log your sets, so you can see your strength grow.';
      } else if (want.reps) {
        check('reps', 'Repeats', 'Not recorded', '', String(want.reps.n));
        next = 'Start the workout on your watch, so every repeat is measured.';
      } else if (!short) well = 'You did all of it.';
      word =
        hot === 'poor'
          ? 'Too hard'
          : hot === 'fair'
            ? 'A bit too hard'
            : share < 0.5
              ? 'Much shorter'
              : short
                ? 'Good, a bit short'
                : over
                  ? 'Longer than plan'
                  : hot
                    ? 'Easy, as planned'
                    : 'As planned';
      if (short && !next) next = 'Try to do the whole session next time.';
    }
    tone = checks.some((c) => c.tone === 'poor' && c.key !== 'fall')
      ? 'poor'
      : checks.some((c) => c.tone === 'fair' || c.tone === 'poor')
        ? 'fair'
        : 'good';
    return Object.assign(out, { word, tone, well, next });
  }

  // From here on: the page.
  let at = '',
    busy = false;
  const MARK = { good: '✓', fair: '▲', poor: '▼' },
    SAY = { good: 'As planned', fair: 'A bit off', poor: 'Off the plan' },
    WHAT = { run: 'Run', gym: 'Gym', football: 'Football', bike: 'Bike ride' },
    clockOf = (s) => `${Math.round(s / 60)}`,
    show = (id, on) => ($(id).hidden = !on);
  const ids = () => order(S.acts, today());
  function bar(name, { done, plan }, unit, digits = 0) {
    if (!done && !plan) return '';
    const top = Math.max(done || 0, plan || 0),
      n = (x) => (+x).toFixed(digits);
    return `<li><span>${name}</span><strong>${done ? n(done) : '–'}<small>${plan ? ` of ${n(plan)}` : ''} ${unit}</small></strong><i><b style="width:${((done || 0) / top) * 100}%"></b>${plan ? `<u style="width:${(plan / top) * 100}%"></u>` : ''}</i></li>`;
  }
  // Columns for the repeats, or for the kilometres of a steady run. Higher is faster.
  function paces(r, p) {
    const w = wanted(p),
      goal = r.reps.length ? w.reps : null,
      laps = (S.app.get('garmin')?.more?.[r.id]?.laps || []).filter((l) => l.m >= 500),
      list = r.reps.length ? r.reps.map((x) => x.pace) : laps.map((l) => Math.round((l.s * 1000) / l.m));
    show('lpacec', r.kind === 'run' && list.length > 1);
    if (r.kind !== 'run' || list.length < 2) return;
    const all = goal ? [...list, goal.fast, goal.slow] : list,
      hi = Math.min(...all) - 8,
      lo = Math.max(...all) + 25,
      y = (s) => ((lo - s) / (lo - hi)) * 100,
      gone = goal ? Math.max(0, goal.n - list.length) : 0;
    $('lpaceh').textContent = r.reps.length ? 'Pace of each repeat, per km' : 'Pace of each km';
    $('lpace').innerHTML =
      (goal
        ? `<div class="aim" style="bottom:${y(goal.slow)}%;height:${y(goal.fast) - y(goal.slow)}%"></div>`
        : '') +
      list
        .map((s) => {
          const ok = !goal || (s >= goal.fast - ROOM && s <= goal.slow + ROOM);
          return `<span${ok ? '' : ' class="off2"'}><i style="height:${y(s)}%"><b>${mmss(s)}</b></i></span>`;
        })
        .join('') +
      '<span class="gone"><i><b>Not done</b></i></span>'.repeat(gone);
    $('lpacex').innerHTML = [...list, ...Array(gone)].map((_, i) => `<small>${i + 1}</small>`).join('');
    show('lpacel', goal);
    if (goal)
      $('lpacel').innerHTML =
        `<span><i class="aimk"></i>Planned ${mmss(goal.fast)} to ${mmss(goal.slow)}</span>`;
  }
  function heart(r) {
    const g = $('lhr'),
      { line, step, doubt, band, state } = r.heart,
      W = g.getBoundingClientRect().width,
      H = 230;
    const has = line.filter(Boolean).length > 3;
    g.toggleAttribute('hidden', !has);
    if (!has || !W) return;
    const good = line.filter(Boolean),
      lo = Math.min(...good, band?.[0] || 999) - 6,
      hi = Math.max(...good, band?.[1] || 0) + 8,
      T = line.length * step,
      x = (s) => 2 + (s / T) * (W - 4),
      y = (n) => 26 + ((hi - n) / (hi - lo)) * (H - 52),
      path = (from, to) => {
        let pen = 'M',
          d = '';
        for (let i = from; i < to; i++) {
          if (!line[i]) {
            pen = 'M';
            continue;
          }
          d += `${pen}${x((i + 0.5) * step).toFixed(1)} ${y(line[i]).toFixed(1)}`;
          pen = 'L';
        }
        return d;
      },
      cut = Math.min(line.length, Math.ceil(doubt / step)),
      // The highest point of every repeat, or of the whole training.
      spans = (r.reps.length ? r.reps : [{ from: 0, to: T }]).map((s) => {
        const a = Math.floor(s.from / step),
          // The heart follows late, so the top can come a little after the repeat.
          b = Math.min(line.length, Math.ceil((s.to + (r.reps.length ? 20 : 0)) / step));
        let i = a;
        for (let k = a; k < b; k++) if (line[k] > line[i]) i = k;
        return i;
      }),
      tick = [5, 10, 15, 20, 30].find((m) => T / 60 / m <= W / 60) || 60;
    g.setAttribute('viewBox', `0 0 ${W} ${H}`);
    g.innerHTML =
      (doubt ? `<rect class="blur" x="0" width="${x(doubt)}" y="18" height="${H - 42}" rx="8"/>` : '') +
      (band
        ? `<rect class="easyb" x="0" width="${W}" y="${y(band[1])}" height="${y(band[0] || lo) - y(band[1])}" rx="4"/>`
        : '') +
      r.reps
        .map(
          (s) =>
            `<rect class="repb" x="${x(s.from)}" width="${x(s.to) - x(s.from)}" y="18" height="${H - 42}" rx="4"/>`,
        )
        .join('') +
      `<path class="weak" d="${path(0, Math.min(line.length, cut + 1))}"/><path class="hr" d="${path(cut, line.length)}"/>` +
      spans
        .map((i) => {
          const cx = x((i + 0.5) * step);
          return `<circle cx="${cx}" cy="${y(line[i])}" r="4"/><text class="val" x="${Math.max(14, Math.min(W - 14, cx))}" y="${y(line[i]) - 9}" text-anchor="middle">${r.reps.length ? line[i] : r.heart.max || line[i]}</text>`;
        })
        .join('') +
      (band ? `<text x="6" y="${y(band[1]) - 5}">${band[1]}</text>` : '') +
      [...Array(Math.floor(T / 60 / tick) + 1)]
        .map((_, i) => i * tick)
        .filter((m) => x(m * 60) < W - 30)
        .map(
          (m) =>
            `<text x="${m ? x(m * 60) : 0}" y="${H - 4}"${m ? ' text-anchor="middle"' : ''}>${m ? m : '0 min'}</text>`,
        )
        .join('');
    g.setAttribute('role', 'img');
    g.setAttribute(
      'aria-label',
      `Heart rate over ${Math.round(T / 60)} minutes, ${state === 'measured' ? `highest ${Math.max(...good)}` : 'estimated'}.`,
    );
  }
  function sets(r, p) {
    const list = Array.isArray(p?.sets) ? p.sets : [],
      G = (p?.steps || []).map(Gym.read).filter(Boolean);
    show('lsetc', r.kind === 'gym' && (list.length || G.length));
    if (r.kind !== 'gym') return;
    const key = (n) => String(n).trim().toLowerCase(),
      // What you did, and what was planned but is not logged.
      rows = [
        ...list.map((x) => ({
          n: x.n,
          done: `${x.kg ? x.kg + ' kg, ' : ''}${(x.reps || []).map((n) => n ?? '✓').join(', ')}`,
          part: Math.min(1, (x.reps || []).length / (x.of || 1)),
          of: `${x.of}${x.goal ? ' × ' + x.goal : ' sets'}`,
        })),
        ...G.filter((g) => !list.some((x) => key(x.n) === key(g.n))).map((g) => ({
          n: g.n,
          done: '',
          part: 0,
          of: `${g.of}${g.goal ? ' × ' + g.goal : ' sets'}`,
        })),
      ];
    $('lsets').innerHTML = rows
      .map(
        (x) =>
          `<li><span>${E(x.n)}</span><strong>${E(x.done || '–')}<small> of ${E(x.of)}</small></strong><i><b class="g" style="width:${x.part * 100}%"></b></i></li>`,
      )
      .join('');
    $('lsetb').innerHTML = p ? Gym.button(r.planId, p) : '';
  }
  function draw() {
    const L = ids();
    if (!L.includes(at)) at = L[0] || '';
    const r = look(S.plan, S.acts, S.app.get('garmin')?.more, at),
      i = L.indexOf(at);
    show('lbody', r);
    $('lprev').disabled = i < 0 || i >= L.length - 1;
    $('lnext').disabled = i <= 0;
    if (!r) {
      $('lh').textContent = 'No workout yet.';
      $('lwhen').textContent = '';
      return;
    }
    const p = S.plan.get(r.planId),
      h = r.heart,
      late = Math.ceil(h.doubt / 60);
    $('lh').innerHTML = `${E(r.word)}. <em>${E(r.title)}</em>`;
    $('lwhen').textContent =
      `${i ? '' : 'Last workout, '}${fd(r.date, { weekday: 'long', day: 'numeric', month: 'long' })}${r.time ? ' at ' + r.time : ''}`;
    $('lamount').innerHTML =
      bar('Time', r.min, 'min') +
      (r.km ? bar('Distance', r.km, 'km', 1) : '') +
      bar(`Load${late ? ', likely more' : ''}`, r.load, '');
    $('lamounth').textContent = r.planned ? 'Done, against the plan' : 'What you did';
    show('lamountl', r.planned);
    $('lchecks').innerHTML = r.checks
      .filter((c) => !['time', 'km'].includes(c.key) || r.checks.length < 3)
      .map(
        (c) =>
          `<li class="${c.tone || 'none'}"><em role="img" aria-label="${SAY[c.tone] || 'Not known'}">${MARK[c.tone] || '–'}</em><span>${E(c.name)}${c.plan ? `<small>Plan: ${E(c.plan)}</small>` : ''}</span><strong>${E(c.value)}</strong></li>`,
      )
      .join('');
    // For the gym the sets have their own card.
    show('lcheckc', r.checks.length && r.kind !== 'gym');
    $('lsay').innerHTML =
      (r.well ? `<p><b>Went well</b>${E(r.well)}</p>` : '') +
      (r.next ? `<p><b>Next time</b>${E(r.next)}</p>` : '');
    show('lsay', r.well || r.next);
    paces(r, p);
    sets(r, p);
    // Heart rate
    const fig = (n, name) => `<div><span class="num">${n}</span><small>${name}</small></div>`;
    $('lhrn').innerHTML =
      h.state === 'measured'
        ? (late ? fig(h.sureAvg ?? '–', `average from minute ${late}`) : fig(h.avg, 'average')) +
          (h.max ? fig(h.max, 'highest') : '')
        : `<p class="mut">${h.state === 'estimated' ? 'The heart rate of this one is only an estimate, so it is left out.' : 'Heart rate was not measured.'}</p>`;
    $('lhrl').innerHTML = [
      r.reps.length && h.line.length && '<span><i class="repk"></i>Repeat</span>',
      h.band &&
        h.line.length &&
        `<span><i class="easyk"></i>Planned${h.band[0] ? ` ${h.band[0]} to` : ' up to'} ${h.band[1]}</span>`,
      late && '<span><i class="weakk"></i>Watch likely read too low</span>',
    ]
      .filter(Boolean)
      .join('');
    heart(r);
    const Z = [
      ['easy', 'Easy'],
      ['steady', 'Between'],
      ['hard', 'Hard'],
    ].filter(([k]) => h[k]);
    // The minutes come from Garmin, which took the low numbers for true.
    show('lsplit', Z.length && !late);
    $('lsplit').innerHTML = Z.map(
      ([k, name]) => `<div class="${k}" style="flex-grow:${h[k]}"><b>${h[k]} min</b>${name}</div>`,
    ).join('');
    $('lhrx').textContent =
      (late
        ? `Around minute ${late} your heart rate jumped while your pace stayed the same. A heart does not do that, so the watch had most likely read too low until then. Garmin's average (${h.avg}), easy minutes and load use those numbers too. Wear the watch tighter, a finger above the wrist bone, before you start. `
        : '') +
      'Easy means you can still talk (zones 1 and 2). Hard is zones 4 and 5. ' +
      (h.line.length ? '' : 'The line over time is only kept for the newest workouts.');
    const f = Detail.FEEL.reduce((b, x) =>
      Math.abs(x[0] - r.effort) < Math.abs(b[0] - r.effort) ? x : b,
    )[0];
    $('lfeel').innerHTML = Detail.FEEL.map(
      ([n, t]) =>
        `<button type="button" data-lfeel="${n}" aria-pressed="${!!r.effort && f === n}">${t}</button>`,
    ).join('');
  }
  document.addEventListener('click', async (e) => {
    const turn = e.target.closest?.('#lprev, #lnext'),
      n = +e.target.closest?.('[data-lfeel]')?.dataset.lfeel;
    if (turn) {
      const L = ids();
      at = L[L.indexOf(at) + (turn.id === 'lprev' ? 1 : -1)] || at;
      draw();
    }
    if (!n || busy) return;
    busy = true;
    await Detail.rate(at, n);
    busy = false;
    draw();
  });
  let wide = 0;
  addEventListener('resize', () => {
    if (innerWidth === wide || $('v-last').hidden) return;
    wide = innerWidth;
    draw();
  });
  // The page opens on the newest one again.
  return { look, order, wanted, jump, join, draw, home: () => (at = '') };
})();
