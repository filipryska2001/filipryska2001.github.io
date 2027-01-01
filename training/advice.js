// The advice of the day: what to do today, what goes well and what to work on. It is worked out again from the data
// each time the page is drawn, so it is never older than the last Garmin reading.
// Everything except draw() is pure, so tests/advice.test.js can check it.
const Advice = (() => {
  // What the research found, in the size the study allows, and where to read it. Read on 27 December 2026.
  const STUDIES = {
    easy: [
      '30 recreational runners took 2 minutes off their 10 km with mostly easy running, and 1:24 with more medium-hard running. The groups were too small to be sure of the difference.',
      'Muñoz 2014',
      'https://pubmed.ncbi.nlm.nih.gov/23752040/',
    ],
    talk: [
      'The heart rate where easy running ends differs a lot from person to person, so use your breathing as well as the number.',
      'Meixner 2025',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC11986187/',
    ],
    intervals: [
      'In 53 trials, intervals of 2 minutes or longer raised VO2 max more than very short ones.',
      'Wen 2019',
      'https://pubmed.ncbi.nlm.nih.gov/30733142/',
    ],
    rest: [
      'The usual advice is 48 to 72 hours between hard sessions.',
      'American Council on Exercise 2025',
      'https://www.acefitness.org/continuing-education/certified/june-2025/8891/',
    ],
    spike: [
      'Among 5,200 runners, injuries were more common when one run was over 10% longer than the longest of the past 30 days.',
      'Frandsen 2025',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC12421110/',
    ],
    sleep: [
      'In 31 studies, endurance was lower after too little sleep, most of all in exercise over 30 minutes.',
      'Meta-analysis 2023',
      'https://pubmed.ncbi.nlm.nih.gov/36472094/',
    ],
    strength: [
      'In 31 studies, heavy or mixed strength training helped runners use a little less energy at the same pace.',
      'Llanos-Lagos 2024',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC11052887/',
    ],
    hrv: [
      'In 8 studies, letting heart rate variability decide the hard days left fewer people without progress. The average gain was small.',
      'Düking 2021',
      'https://pubmed.ncbi.nlm.nih.gov/34489178/',
    ],
  };
  // The most useful point first, and the study that belongs to it.
  const RANK = {
      row: [1, 'rest'],
      hrv: [1, 'hrv'],
      rhr: [1],
      effort: [2],
      easy: [2, 'easy'],
      share: [2, 'easy'],
      longer: [3, 'spike'],
      nights: [3, 'sleep'],
      goal: [3],
      vo2: [4, 'intervals'],
      often: [4],
      recovery: [4, 'hrv'],
      strength: [5, 'strength'],
      plan: [5],
      nohard: [5, 'intervals'],
      hard: [6, 'intervals'],
      bed: [6],
    },
    MOST = 4, // points on each side
    SHORT = 6; // hours of a short night
  const pace = (s, r = Math.round(s)) => Math.floor(r / 60) + ':' + pad(r % 60),
    per = (a) => (a.kind === 'run' && +a.km > 0 ? (a.min * 60) / a.km : 0),
    many = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`,
    dayOf = (d) => fd(d, { day: 'numeric', month: 'long' }),
    when = (a) => a.date + (a.time || '');

  function facts({ plan, acts, series = {}, now }) {
    const planned = finished(plan, acts),
      A = [...acts.values()].filter((a) => a.date <= now).sort((a, b) => (when(a) < when(b) ? -1 : 1)),
      steady = (a) =>
        per(a) &&
        measured(a) &&
        +a.hr > 0 &&
        !Detail.mixed(a) &&
        !Detail.mixed({ name: planned.get(a)?.title }),
      hardRun = (d) => A.find((a) => a.date === d && a.kind === 'run' && isHard(a, planned.get(a))),
      N = (series.nights || []).filter((n) => n.d <= now && +n.h > 0 && gap(n.d, now) < 8).slice(-7),
      last = N.at(-1),
      calm = series.calm || {};
    return {
      A,
      N: N.filter((n) => !calm[n.d]),
      calm: calm[now],
      steady,
      hardRun,
      runs: A.filter((a) => a.kind === 'run'),
      short: last?.d === now && slept(last) < SHORT ? slept(last) : 0,
      // The latest run that really was easy: the pace to copy.
      model: A.filter(
        (a) => steady(a) && +a.easyMin >= a.min * 0.6 && +a.hardMin < 5 && gap(a.date, now) <= 120,
      ).at(-1),
    };
  }

  // The newest steady run against earlier ones at the same pace. Whole minutes make the pace up to 6 seconds wrong,
  // and hills or tired legs also count, so it takes three runs and at least 5 beats.
  function effort(F, now) {
    const a = F.runs.filter(F.steady).at(-1);
    if (!a || gap(a.date, now) > 10) return null;
    const old = F.runs.filter(
      (b) =>
        F.steady(b) &&
        when(b) < when(a) &&
        gap(b.date, a.date) <= 90 &&
        Math.abs(per(b) - per(a)) <= 15 &&
        Math.abs(b.km - a.km) <= a.km * 0.3,
    );
    if (old.length < 3) return null;
    const was = Math.round(median(old.map((b) => +b.hr))),
      d = Math.round(a.hr) - was;
    if (Math.abs(d) < 5) return null;
    const text = `On ${dayOf(a.date)} you ran ${pace(per(a))} per km with a heart rate of ${Math.round(a.hr)}. Your ${old.length} earlier runs at about this pace had ${was}.`;
    return d < 0
      ? {
          key: 'effort',
          good: true,
          title: 'The same pace takes less effort',
          text: `${text} That can be a sign that you are getting fitter.`,
        }
      : {
          key: 'effort',
          good: false,
          title: 'The same pace takes more effort',
          text: `${text} ${F.hardRun(add(a.date, -1)) ? 'You also ran hard the day before, so tired legs are a likely reason.' : 'Tired legs, hills or a break can do that.'}`,
        };
  }

  function points({ plan, acts, series = {}, now }, F) {
    const out = [],
      tell = (key, good, title, text) => out.push({ key, good, title, text }),
      month = F.runs.filter((a) => gap(a.date, now) < 28);
    // Two hard runs on two days in a row, in the past three days.
    for (const n of [0, 1, 2]) {
      const b = F.hardRun(add(now, -n)),
        a = F.hardRun(add(now, -n - 1));
      if (!a || !b) continue;
      const [x, y] = [a, b].map((r) => Math.round(r.hardMin)),
        mins = [a, b].every(measured)
          ? ` You spent ${x === y ? `${x} minutes of each` : `${x} and ${y} minutes`} in the hard zones 4 and 5.`
          : '';
      tell(
        'row',
        false,
        'You ran hard two days in a row',
        `That was on ${dayOf(a.date)} and ${dayOf(b.date)}.${mins} Leave two days before the next hard run.`,
      );
      break;
    }
    const e = effort(F, now);
    if (e) out.push(e);
    // How much of the running was easy, over four weeks.
    const Z = month.filter((a) => measured(a) && a.easyMin != null),
      all = Z.reduce((t, a) => t + +a.min, 0),
      calm = Math.min(
        all,
        Z.reduce((t, a) => t + +a.easyMin, 0),
      );
    if (Z.length >= 3 && calm < all / 2)
      tell(
        'share',
        false,
        'Most of your running is too fast to be easy',
        `In four weeks, ${Math.round(calm)} of ${Math.round(all)} running minutes were in the easy zones 1 and 2. Slow down on the easy days, so you have more left for the hard ones.`,
      );
    else if (Z.length >= 3 && calm >= all * 0.7)
      tell(
        'share',
        true,
        'Most of your running is easy',
        `In four weeks, ${Math.round(calm)} of ${Math.round(all)} running minutes were in the easy zones 1 and 2.`,
      );
    // Garmin's VO2 max now against six weeks ago or a little before.
    const V = (series.vo2 || []).filter((v) => v.d <= now),
      v = V.at(-1),
      w = V.filter((x) => gap(x.d, now) >= 42 && gap(x.d, now) <= 90).at(-1);
    if (v && w && gap(v.d, now) <= 14 && Math.abs(v.v - w.v) >= 0.8) {
      const up = v.v > w.v;
      tell(
        'vo2',
        up,
        `Your VO2 max is ${up ? 'going up' : 'slipping a little'}`,
        `Garmin estimates ${v.v} now, and it was ${w.v} on ${dayOf(w.d)}.${up ? '' : ' One hard run and one easy run every week is a good way to turn that around.'}`,
      );
    }
    // Regular running, only once there are four weeks to look at.
    if (F.runs.length && gap(F.runs[0].date, now) >= 28) {
      if (month.length >= 8)
        tell('often', true, 'You run regularly', `You ran ${month.length} times in the last four weeks.`);
      else if (month.length < 7)
        tell(
          'often',
          false,
          'You run less than twice a week',
          `You ran ${month.length ? many(month.length, 'time') : 'not once'} in the last four weeks. Try to keep two runs every week, also when one has to be short.`,
        );
    }
    const gyms = F.A.filter((a) => a.kind === 'gym' && gap(a.date, now) < 14).length;
    if (gyms >= 3)
      tell(
        'strength',
        true,
        'You keep up your strength training',
        `You did ${gyms} gym sessions in two weeks.`,
      );
    // Sleep over the last seven recorded nights.
    if (F.N.length >= 4) {
      const low = F.N.filter((n) => +n.h < SHORT),
        avg = hm(average(F.N.map((n) => +n.h)) * 60);
      if (low.length >= 2)
        tell(
          'nights',
          false,
          `${low.length} short nights in the last week`,
          `You slept less than ${SHORT} hours on ${low
            .map((n) => dayOf(n.d))
            .join(' and ')
            .replace(/ and (?=.* and )/g, ', ')}. Your average was ${avg}.`,
        );
      else if (average(F.N.map((n) => +n.h)) >= 7)
        tell(
          'nights',
          true,
          'You sleep enough',
          `You slept ${avg} a night on average over your last ${F.N.length} recorded nights.`,
        );
    }
    // A planned run that is much longer than what the legs are used to.
    const top = Math.max(0, ...F.runs.filter((a) => gap(a.date, now) <= 30).map((a) => +a.km || 0)),
      long = [...plan.values()]
        .filter((p) => p.status === 'planned' && p.kind === 'run' && p.date >= now && gap(now, p.date) <= 14)
        .map((p) => ({ p, km: +(/(\d+(?:[.,]\d+)?) ?km\b/i.exec(p.title)?.[1] || '').replace(',', '.') }))
        .filter((x) => top && x.km > top * 1.1)
        .sort((x, y) => (x.p.date < y.p.date ? -1 : 1))[0];
    if (long)
      tell(
        'longer',
        false,
        `${long.p.title} is a big step up`,
        `Your longest run of the past 30 days was ${top.toFixed(1)} km. Stop at about ${(Math.floor(top * 11) / 10).toFixed(1)} km on ${dayOf(long.p.date)} if your legs feel heavy.`,
      );
    return out;
  }

  // One thing to do today. The first case that fits wins.
  function doToday({ plan, acts, now, low = '' }, F, seen) {
    const say = (title, text, study) => ({ title, text, study }),
      P = [...plan.values()].filter((p) => p.status === 'planned'),
      due = P.filter((p) => p.date === now).sort((a, b) => order(a) - order(b))[0],
      then = P.filter((p) => p.date > now).sort((a, b) => (a.date < b.date ? -1 : 1))[0],
      next = then ? ` Next is ${then.title} ${wd(then.date, now)}.` : '',
      did = F.A.filter((a) => a.date === now),
      hardNow = F.hardRun(now),
      hardBefore = F.hardRun(add(now, -1)),
      tired = seen.has('hrv')
        ? 'your heart rate variability is low'
        : seen.has('rhr')
          ? 'your resting heart rate is up'
          : '';
    if (did.length && !due) {
      if (!hardNow) return say('Done for today', `Good work. Rest now.${next}`);
      const near = then && gap(now, then.date) === 1 ? then : null;
      return say(
        'You are done, so rest now',
        `${hardBefore ? 'That was your second hard run in two days.' : 'That was a hard run.'}` +
          (!near
            ? next
            : near.hard
              ? ` ${near.title} is tomorrow, so move it to give your legs two days.`
              : isLegs(near)
                ? ` ${near.title} is tomorrow. Take less weight for your legs, or move it a day if they feel heavy.`
                : near.kind === 'run'
                  ? ` Keep ${near.title} tomorrow really slow, or skip it if your legs feel heavy.`
                  : next),
        'rest',
      );
    }
    // A day you told Claude about has its own words.
    if (F.calm && !due && !did.length) return say(F.calm.title, `${F.calm.text}${next}`);
    const hardWhy = hardNow ? 'you already ran hard today' : hardBefore ? 'you ran hard yesterday' : '',
      // A readiness score under the limit holds back too, so the ring and this card never disagree.
      why = hardWhy || F.calm?.why || (F.short ? `you slept only ${hm(F.short * 60)}` : low || tired);
    if (due?.hard) {
      if (why)
        return say(
          'Make today an easy day',
          `${due.title} is planned, but ${why}. Move it, and rest or go for an easy run.`,
          hardWhy ? 'rest' : F.short ? 'sleep' : seen.has('hrv') ? 'hrv' : '',
        );
      return TRIAL.test(due.title)
        ? say(
            'Start slower than you want to',
            `${due.title} is today. Hold back in the first two kilometres and speed up only if it feels good.`,
          )
        : say(
            'Keep the first repeat calm',
            `${due.title} is today. Start at the slow end of the pace, and walk in the breaks until your heart rate has clearly dropped.`,
            'intervals',
          );
    }
    if (due?.kind === 'run') {
      const top = /between \d+ and (\d+)/.exec((due.steps || []).join(' '))?.[1],
        m = F.model;
      return say(
        'Run slower than feels natural',
        (hardWhy || low
          ? `${(hardWhy || low)[0].toUpperCase() + (hardWhy || low).slice(1)}, so skip ${due.title} if ${hardWhy ? 'your legs are heavy' : 'you feel tired'}. `
          : '') +
          `Keep ${top ? `your heart rate under ${top}, and slow enough to talk` : 'it slow enough to talk'}.` +
          (m
            ? ` Your last really easy run was on ${dayOf(m.date)}, at ${pace(per(m))} per km with a heart rate of ${Math.round(m.hr)}.`
            : ''),
        'talk',
      );
    }
    if (due?.kind === 'gym')
      return why
        ? say(
            'Go lighter in the gym today',
            `${due.title} is planned, and ${why}. Take less weight${isLegs(due) && hardWhy ? ' for your legs' : ''} and stop each set early.`,
          )
        : say(
            'Write down your weights today',
            `${due.title} is today. With your sets in the app you can see if you get stronger.`,
            'strength',
          );
    if (due) return say(`${due.title} is today`, why ? `Take it easy, because ${why}.` : 'Enjoy it.');
    if (why)
      return say(
        'Rest today',
        `A rest day fits well, because ${why}.${next}`,
        hardWhy ? 'rest' : F.short ? 'sleep' : seen.has('hrv') ? 'hrv' : '',
      );
    const last = F.A.at(-1),
      off = last ? gap(last.date, now) : 0;
    return off >= 4
      ? say(
          'A good day for a short easy run',
          `Your last training was ${off} days ago. 20 to 30 minutes, slow enough to talk, is plenty.${next}`,
        )
      : say('Rest day', `Nothing is planned today, and that is fine.${next}`);
  }

  function build(o) {
    const base = coachText(o),
      out = { today: null, good: [], fix: [], until: base.until };
    // Without recent data there is nothing true to say about today.
    if (!base.until || gap(base.until, o.now) > 3) return out;
    const F = facts(o),
      own = points(o, F),
      share = own.find((c) => c.key === 'share'),
      list = base.coach
        // Hard twice in a row is not good news as a hard run.
        .filter((c) => !(c.key === 'hard' && own.some((x) => x.key === 'row')))
        .concat(own.filter((c) => c.key !== 'share' || !base.coach.some((x) => x.key === 'easy')))
        // The planned easy runs say it best. The four weeks behind them make it complete.
        .map((c) =>
          c.key === 'easy' && !c.good && share && !share.good
            ? { ...c, text: `${c.text} ${sentences(share.text)[0]}` }
            : c,
        )
        .sort((a, b) => RANK[a.key][0] - RANK[b.key][0])
        .map((c) => ({ ...c, study: RANK[c.key][1] }));
    out.today = doToday(o, F, new Set(list.filter((c) => !c.good).map((c) => c.key)));
    // Each study is told once. The box for today comes first, then what to work on.
    const told = new Set([out.today.study]),
      once = (c) => {
        const twice = told.has(c.study);
        told.add(c.study);
        return twice ? { ...c, study: '' } : c;
      };
    out.fix = list
      .filter((c) => !c.good)
      .slice(0, MOST)
      .map(once);
    out.good = list
      .filter((c) => c.good)
      .slice(0, MOST)
      .map(once);
    return out;
  }

  function draw() {
    const now = today(),
      r = build({
        plan: S.plan,
        acts: S.acts,
        series: S.app.get('series') || {},
        goal: +S.app.get('summary')?.weekTarget || 160,
        now,
        low: Ready.reason(Ready.current()),
      });
    $('advd').textContent = fd(now, { weekday: 'long', day: 'numeric', month: 'long' });
    // The title says it. The reason opens with a tap. The studies behind the rules stay in the code.
    const more = (c) => `<details><summary>${E(c.title)}</summary><p>${E(c.text)}</p></details>`;
    $('do').innerHTML = r.today ? more(r.today) : '';
    for (const k of ['good', 'fix']) {
      $(k).innerHTML = r[k].map((c) => `<li>${more(c)}</li>`).join('');
      $(k).parentElement.hidden = !r[k].length;
    }
    $('basis').textContent = r.until
      ? `Worked out from your data up to ${dayOf(r.until)}. This is general training advice, so see a doctor if something hurts or you feel unwell.`
      : '';
  }
  return { build, draw, STUDIES, RANK };
})();
