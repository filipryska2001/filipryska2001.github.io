// The coach views: how tired each body part is, a week for the time you have, the year, and safe habits.
// Watches do not measure muscles, so the tiredness is an estimate from trainings and plan. Everything in the first
// part is pure, so tests/body.test.js can check it. Personal goals are not in this code: they are in data.json, app.coach.
const Body = (() => {
  // [what the study found, its name, link]. The others are in advice.js. Read on 31 December 2026.
  const STUDIES = {
    ...Advice.STUDIES,
    sets: [
      'A review advises at least 4 sets per muscle a week when time is short. How you spread them matters less.',
      'Iversen 2021',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC8449772',
    ],
    fail: [
      '10 trained men recovered faster between 24 and 48 hours when they stopped their sets before the limit.',
      'Morán-Navarro 2017',
      'https://pubmed.ncbi.nlm.nih.gov/28965198/',
    ],
    heavy: [
      'In 31 studies of runners, lifting 80% of the maximum or more gave a small improvement in running economy. Medium weights alone did not clearly help.',
      'Llanos-Lagos 2024',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC11052887/',
    ],
    hold: [
      'Endurance held for up to 15 weeks on 2 sessions a week, and strength for up to 32 weeks on 1, as long as the effort stayed high.',
      'Spiering 2021',
      'https://pubmed.ncbi.nlm.nih.gov/33629972',
    ],
    mix: [
      'Mixes with more easy running were not clearly better for race times than other mixes. Easy runs are here mainly to keep you fresh for the hard ones.',
      'Oliveira 2024',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC11329428',
    ],
    calf: [
      'The deep calf muscle (soleus) carries about 6.7 times body weight in each step, already at a normal running pace.',
      'Dorn 2012',
      'https://cob.silverchair.com/jeb/article-pdf/215/11/1944/1445059/1944.pdf',
    ],
    day: [
      '20 club runners still had about 3% less thigh strength 24 hours after hard 800 m intervals. Hip strength was down too.',
      'Club runners 2022',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC9201250',
    ],
    bed: [
      '339 runners were followed for 26 weeks. Those with poorer sleep quality had 36% more injuries. It shows a link, not a cause.',
      'Sleep and running injuries 2025',
      'https://pubmed.ncbi.nlm.nih.gov/41239840/',
    ],
    prevent: [
      'Nine trials with 1,904 runners found no clear drop in injuries from exercise programs. The three with a supervisor did find fewer.',
      'Wu 2024',
      'https://pmc.ncbi.nlm.nih.gov/articles/PMC11127851/',
    ],
  };
  const PARTS = [
    'Calves',
    'Shins',
    'Quads',
    'Hamstrings',
    'Glutes',
    'Hip flexors',
    'Lower back',
    'Core',
    'Back',
    'Chest',
    'Shoulders',
    'Biceps',
    'Triceps',
  ];
  // Points for one set of an exercise. The first name that fits counts, so the narrow ones come first.
  const LIFTS = [
    [/split squat|lunge|step.?up/i, { Quads: 8, Glutes: 10, Hamstrings: 3 }],
    [/romanian|stiff|good morning/i, { Hamstrings: 10, Glutes: 7, 'Lower back': 5, Back: 2 }],
    [/deadlift/i, { Quads: 7, Glutes: 10, Hamstrings: 5, 'Lower back': 6, Back: 5 }],
    [/squat|leg press/i, { Quads: 10, Glutes: 7, 'Lower back': 4, Core: 2 }],
    [/hip (raise|thrust)|glute|bridge/i, { Glutes: 8, Hamstrings: 4, Core: 3 }],
    [/leg curl/i, { Hamstrings: 10 }],
    [/leg extension/i, { Quads: 10 }],
    [/calf|calves/i, { Calves: 10 }],
    [/push press|overhead|shoulder|lateral/i, { Shoulders: 10, Triceps: 5, Core: 2 }],
    [/bench|push.?up|chest|\bdips?\b/i, { Chest: 10, Triceps: 5, Shoulders: 4 }],
    [/pull.?up|chin.?up|pull.?down|\brow/i, { Back: 10, Biceps: 5, 'Lower back': 2 }],
    [/curl/i, { Biceps: 10 }],
    [/triceps/i, { Triceps: 10 }],
    [/plank|sit.?up|crunch|dead bug|\bab\b|\babs\b/i, { Core: 8 }],
  ];
  // Points for one minute of steady effort.
  const MOVES = {
    run: {
      Calves: 1,
      Quads: 0.8,
      Shins: 0.6,
      Hamstrings: 0.6,
      Glutes: 0.6,
      'Hip flexors': 0.6,
      'Lower back': 0.25,
      Core: 0.2,
    },
    football: {
      Calves: 0.8,
      Quads: 0.8,
      Hamstrings: 0.7,
      Glutes: 0.6,
      'Hip flexors': 0.7,
      Shins: 0.5,
      'Lower back': 0.3,
      Core: 0.3,
    },
    bike: { Quads: 0.9, Glutes: 0.6, Hamstrings: 0.4, Calves: 0.3, 'Lower back': 0.2 },
    row: { Back: 1, Quads: 0.7, 'Lower back': 0.6, Glutes: 0.5, Hamstrings: 0.5, Biceps: 0.5, Core: 0.3 },
    cardio: { Quads: 0.5, Glutes: 0.4, Calves: 0.4, Hamstrings: 0.3, Core: 0.2 },
  };
  // A gym session nobody described: a bit of everything.
  const GENERAL = Object.fromEntries(PARTS.map((m) => [m, /Shins|Calves|Hip/.test(m) ? 0 : 22]));
  // Half of it is gone after this many hours. Chosen to fit the usual two to three days, not fitted to one person.
  const HALF = { gym: 30, other: 24 },
    FULL = 45, // the points that make 63 of 100
    HOUR = 36e5,
    FRESH = 25,
    TIRED = 50,
    VERY = 70,
    // What your own answer counts as.
    FEEL = [0, 35, 60, 85];
  const scale = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v * f])),
    ms = (date, time = '00:00') => {
      const [h, m] = String(time).split(':').map(Number),
        d = D(date);
      d.setHours(h || 0, m || 0);
      return d.getTime();
    };
  // The sets you ticked off count first, then the ones in the plan. 'Skip ...' lines are advice, not exercises.
  function setsOf(p) {
    if (p?.sets?.length) return p.sets.map((x) => [x.n, x.reps?.length || 0]);
    return (p?.steps || [])
      .filter((s) => !/\bskip\b/i.test(s))
      .map(Gym.read)
      .filter(Boolean)
      .map((x) => [x.n, x.of]);
  }
  function lifted(p) {
    const out = {};
    let any = false;
    for (const [n, of] of setsOf(p)) {
      const hit = LIFTS.find(([r]) => r.test(n));
      if (!hit) continue;
      any = true;
      for (const [m, v] of Object.entries(hit[1])) out[m] = (out[m] || 0) + v * of;
    }
    return any ? out : null;
  }
  // What a gym session without a plan most likely was: the average of the ones in the plan.
  function usual(plan) {
    const L = [...plan.values()]
      .filter((p) => p.kind === 'gym')
      .map(lifted)
      .filter(Boolean);
    if (!L.length) return GENERAL;
    return Object.fromEntries(PARTS.map((m) => [m, L.reduce((t, l) => t + (l[m] || 0), 0) / L.length]));
  }
  // Minutes at a steady effort: easy ones count half, hard ones almost double.
  const effort = (easy, mid, hard) => easy * 0.5 + mid + hard * 1.8;
  function doneLoad(a, p, avg) {
    if (a.kind === 'gym') return lifted(p) || scale(avg, Math.min(1.2, Math.max(0.4, a.min / 55)));
    const e = +a.easyMin || 0,
      h = +a.hardMin || 0,
      m = +a.min || 0,
      w = a.kind === 'cardio' && /row/i.test(a.name || '') ? MOVES.row : MOVES[a.kind] || MOVES.cardio;
    // Without a heart rate the plan or your own effort says how hard it was.
    if (!(measured(a) || (estimated(a) && e + h)))
      return scale(w, m * (a.effort ? 0.3 + a.effort * 0.13 : p?.hard ? 1.1 : p ? 0.6 : 0.9));
    return scale(w, effort(e, Math.max(0, m - e - h), h));
  }
  function plannedLoad(p, avg) {
    if (p.kind === 'gym') return lifted(p) || avg;
    const m = +p.min || 0,
      w = MOVES[p.kind] || MOVES.cardio;
    return scale(
      w,
      !p.hard
        ? m * 0.5
        : TRIAL.test(p.title)
          ? effort(m * 0.3, m * 0.1, m * 0.6)
          : effort(m * 0.38, m * 0.34, m * 0.28),
    );
  }
  // Every training that counts, with the moment it ended. Planned ones are taken as done, missed ones are not there.
  function loads(plan, acts, now) {
    const by = finished(plan, acts),
      avg = usual(plan),
      day = iso(new Date(now)),
      out = [];
    for (const a of acts.values())
      if (gap(a.date, day) < 40)
        out.push({
          date: a.date,
          end: Math.min(now, ms(a.date, a.time || '17:00') + a.min * 6e4),
          half: a.kind === 'gym' ? HALF.gym : HALF.other,
          load: doneLoad(a, by.get(a), avg),
          title: by.get(a)?.title || named(a),
        });
    for (const [id, p] of plan)
      if (p.status === 'planned' && p.date >= day)
        out.push({
          id,
          date: p.date,
          end: Math.max(now + HOUR, ms(p.date, p.kind === 'gym' ? '17:00' : '12:00') + p.min * 6e4),
          half: p.kind === 'gym' ? HALF.gym : HALF.other,
          load: plannedLoad(p, avg),
          title: p.title,
          plan: p,
        });
    return out.sort((a, b) => a.end - b.end);
  }
  // 0 is fresh and 100 as tired as it gets, for every body part at one moment. feel = { part: 0 to 3 }.
  function tired(list, t, feel = {}) {
    const out = {};
    for (const m of PARTS) {
      let x = 0;
      for (const s of list)
        if (s.end <= t && s.load[m]) x += s.load[m] * 0.5 ** ((t - s.end) / HOUR / s.half);
      out[m] = Math.max(Math.round(100 * (1 - Math.exp(-x / FULL))), FEEL[feel[m]] || 0);
    }
    return out;
  }
  // Hours until a part is fresh again when nothing new comes.
  function ready(list, t, m, feel = {}) {
    const past = list.filter((s) => s.end <= t),
      own = -Math.log(1 - (FEEL[feel[m]] || 0) / 100);
    for (let h = 0; h <= 168; h++)
      if (tired(past, t + h * HOUR)[m] < FRESH && 1 - Math.exp(-own * 0.5 ** (h / HALF.gym)) < FRESH / 100)
        return h;
    return 169;
  }
  const evening = (d) => ms(d, '20:00'),
    LEG = ['Quads', 'Glutes', 'Hamstrings', 'Calves'];
  // The longest row of days ahead with very tired legs. Three or more is worth a word.
  function streak(list, now, days = 14) {
    const day = iso(new Date(now));
    let best = null;
    for (const m of LEG) {
      let run = [];
      for (let i = 0; i <= days; i++) {
        const d = add(day, i);
        run = tired(list, evening(d))[m] >= VERY ? [...run, d] : [];
        if (run.length > (best?.days.length || 2)) best = { m, days: run };
      }
    }
    return best;
  }
  // One gym session to move or leave out, so that the row gets shorter. Moving is better than leaving out.
  function relief(plan, acts, now, row) {
    const day = iso(new Date(now)),
      size = (L) => streak(L, now)?.days.length || 0,
      // Between two that help as much, the one that leaves a day without any training wins.
      busy = (id, d) =>
        [...plan].some(([k, p]) => k !== id && p.date === d && p.status === 'planned') ||
        [...acts.values()].some((a) => a.date === d);
    let best = null;
    for (const [id, p] of plan) {
      if (p.kind !== 'gym' || p.status !== 'planned' || p.date < row.days[0] || p.date > row.days.at(-1))
        continue;
      for (const n of [1, -1, 2, -2, 3, 0]) {
        const to = n ? add(p.date, n) : '';
        if (to && (to < day || clash(plan, acts, id, to, day))) continue;
        const next = new Map(plan).set(id, to ? { ...p, date: to } : { ...p, status: 'skipped' }),
          s = size(loads(next, acts, now)),
          v = +busy(id, p.date);
        if (s < row.days.length && (!best || s < best.s || (s === best.s && v < best.v)))
          best = { id, p, to, s, v };
      }
    }
    return best;
  }
  // A week that fits the time you have, the most useful training first.
  const WEEKS = {
      60: ['hard', 'short'],
      80: ['hard', 'gym1'],
      115: ['hard', 'gym1', 'easy'],
      160: ['hard', 'gym1', 'easy', 'gym2'],
      200: ['hard', 'gym1', 'easy', 'gym2', 'more'],
    },
    MIN = { hard: 35, short: 25, gym1: 45, easy: 35, gym2: 45, more: 40 };
  // The numbers of the year up to now, by the names that app.coach.goals uses.
  function soFar(plan, acts, series, year, now) {
    const from = year + '-01-01',
      A = [...acts.values()].filter((a) => a.date >= from && a.date <= now),
      R = A.filter((a) => a.kind === 'run'),
      by = finished(plan, acts),
      G = A.filter((a) => a.kind === 'gym'),
      Z = R.filter((a) => measured(a) && a.easyMin != null),
      sum = (L, k) => L.reduce((t, a) => t + (+a[k] || 0), 0),
      N = (series.nights || []).filter((n) => n.d <= now && gap(n.d, now) < 30 && +n.h > 0),
      wk = mon(now);
    if (now < from) return {};
    return {
      weeks: `${new Set(R.map((a) => mon(a.date))).size} of ${gap(mon(from), wk) / 7 + 1}`,
      easy: sum(Z, 'min') ? Math.round((sum(Z, 'easyMin') / sum(Z, 'min')) * 100) + '%' : '',
      sets: G.length ? `${G.filter((a) => by.get(a)?.sets?.length).length} of ${G.length}` : '',
      calves: String(
        [...plan.values()]
          .filter((p) => p.kind === 'gym' && mon(p.date) === wk && p.status !== 'skipped')
          .flatMap(setsOf)
          .reduce((t, [n, of]) => t + (/calf|calves/i.test(n) ? of : 0), 0),
      ),
      bed: N.length ? Math.round((N.filter((n) => +n.bed <= -30).length / N.length) * 100) + '%' : '',
    };
  }

  // The drawing. One half, mirrored. [outline, body part or '' for parts without an estimate]
  const SIL =
    'M91 58L91 74C88 82 70 82 60 88C50 93 47 104 46 116L42 150C37 166 33 185 31 206C28 216 27 226 31 233C35 237 40 230 41 221L43 208C49 190 54 172 56 154L61 122C64 140 70 152 71 166C70 182 65 196 64 212C61 240 64 270 72 304C72 316 71 322 70 334C67 352 70 374 77 402C78 412 70 420 67 427L88 427C90 416 89 408 90 400C95 372 96 350 92 330C91 318 93 308 94 296C97 270 99 245 99.5 226L100.5 226L100.5 58Z';
  const DEL = 'M62 88C51 92 47 104 47 118C54 116 61 107 66 97C67 91 65 88 62 88Z',
    ARM = 'M47 121C44 132 43 143 44 151C49 155 54 151 56 145C58 135 60 124 60 114C56 118 51 120 47 121Z',
    FA = 'M43 156C38 170 35 188 34 203L41 204C47 188 52 172 54 156C50 158 46 158 43 156Z';
  const FR = [
    [DEL, 'Shoulders'],
    ['M98.5 95C88 90 76 90 69 96C63 104 61 113 63 120C72 131 90 131 98.5 123Z', 'Chest'],
    [ARM, 'Biceps'],
    [FA, ''],
    ...[132, 150, 168].map((y) => [
      `M98.5 ${y}L89 ${y}Q86 ${y} 86 ${y + 3}L86 ${y + 13}Q86 ${y + 16} 89 ${y + 16}L98.5 ${y + 16}Z`,
      'Core',
    ]),
    ['M98.5 186L86 186Q86 204 98.5 218Z', 'Core'],
    [
      'M83 134C76 133 70 130 66 127C69 142 73 155 73 168C72 180 70 189 69 196C75 203 80 207 86 210C83 196 83 160 83 134Z',
      'Core',
    ],
    ['M68 200C76 209 90 219 97.5 223L97.5 236C86 230 73 220 66 213Z', 'Hip flexors'],
    ['M66 217C62 245 66 276 75 304C80 300 81 292 81 280C82 256 77 234 66 217Z', 'Quads'],
    ['M70 220C82 234 86 262 84 297C88 301 91 298 93 290C96 268 96 250 94 238C85 233 77 226 70 220Z', 'Quads'],
    ['M73 311Q82 304 92 311Q93 320 90 324Q82 328 74 324Q71 318 73 311Z', ''],
    ['M72 331C69 350 73 374 80 400C83 380 83 350 80 332Z', 'Shins'],
    ['M89 332C95 350 93 372 86 396C84 372 84 350 86 334Z', 'Calves'],
  ];
  const BK = [
    ['M98.5 62C96 76 84 84 71 87C82 94 92 112 98.5 136Z', 'Back'],
    [DEL, 'Shoulders'],
    ['M68 97C64 108 63 120 64 128C68 144 76 156 83 165C91 156 96 148 97.5 140C92 120 82 104 68 97Z', 'Back'],
    [ARM, 'Triceps'],
    [FA, ''],
    ['M98.5 146C94 158 88 166 80 172C76 180 72 187 70 192C80 187 91 189 98.5 195Z', 'Lower back'],
    ['M98.5 199C88 190 74 192 67 201C63 214 66 228 74 234C84 239 95 235 98.5 227Z', 'Glutes'],
    ['M67 235C64 256 68 284 74 309C79 306 81 296 81 284C82 264 80 248 78 239Z', 'Hamstrings'],
    [
      'M81 241C85 260 84 286 83 305C88 309 91 304 93 294C97 270 98 252 97 237C92 241 86 242 81 241Z',
      'Hamstrings',
    ],
    ['M71 325C66 344 69 362 76 374C81 366 82 346 80 327Z', 'Calves'],
    ['M83 327C82 346 83 366 87 376C94 362 96 344 92 327Z', 'Calves'],
    ['M76 379C78 392 80 406 82 416C85 402 87 391 88 381C84 377 80 376 76 379Z', 'Calves'],
  ];

  const tone = (v) => (v >= VERY ? 'f3' : v >= TIRED ? 'f2' : v >= FRESH ? 'f1' : 'f0');
  function figure(L, F, name) {
    const half =
      `<path class="sil" d="${SIL}"/>` +
      L.map(
        ([d, m]) =>
          `<path class="${m ? tone(F[m]) : 'non'}" d="${d}">${m ? `<title>${m}: ${F[m]} of 100</title>` : ''}</path>`,
      ).join('');
    return `<svg viewBox="22 2 156 448" role="img" aria-label="${name} of the body, coloured by tiredness"><ellipse class="non" cx="100" cy="35" rx="18" ry="24"/>${half}<g transform="matrix(-1 0 0 1 200 0)">${half}</g><text x="100" y="445" text-anchor="middle">${name}</text></svg>`;
  }

  const VIEWS = ['train', 'body', 'plan', 'year', 'safe'],
    WORDS = ['fine', 'a bit sore', 'sore', 'painful'],
    BACK = 7,
    AHEAD = 14,
    TIME = 'training-week-time';
  let view = 'train',
    sel = null, // a day you picked with the slider, or null for right now
    feel = {},
    dirty = false;
  const why = (k) =>
      k
        ? `<span class="why">${E(STUDIES[k][0])} <a href="${E(STUDIES[k][2])}" target="_blank" rel="noopener">${E(STUDIES[k][1])}</a></span>`
        : '<span class="why">Common coaching practice.</span>',
    item = (t, x, k, r = '') =>
      `<li><h3>${E(t)}${r ? `<span>${E(r)}</span>` : ''}</h3><p>${E(x)}</p>${k === undefined ? '' : why(k)}</li>`,
    long = (d) => fd(d, { day: 'numeric', month: 'long' }),
    full = (d) => fd(d, { weekday: 'long', day: 'numeric', month: 'long' }),
    names = (L) =>
      L.map((m, i) => (i ? m.toLowerCase() : m))
        .join(', ')
        .replace(/, (?=[^,]*$)/, ' and '),
    one = (L) => L.length === 1 && /^(Core|Chest|Back|Lower back)$/.test(L[0]),
    head = (id, a, b) => ($(id).innerHTML = `${E(a)} <em>${E(b)}</em>`);

  function drawBody() {
    const now = Date.now(),
      t = today(),
      real = !sel || sel === t,
      at = real ? now : evening(sel),
      list = loads(S.plan, S.acts, now),
      mineNow = real ? feel : {},
      F = tired(list, at, mineNow),
      sorted = [...PARTS].sort((a, b) => F[b] - F[a]),
      hot = sorted.filter((m) => F[m] >= TIRED),
      warm = sorted.filter((m) => F[m] >= FRESH),
      be = real ? ['is', 'are'] : sel > t ? ['will be', 'will be'] : ['was', 'were'];
    if (hot.length) {
      const top = hot.slice(0, 3),
        cool = PARTS.length - warm.length;
      head(
        'bh',
        `${names(top)} ${be[one(top) ? 0 : 1]} tired.`,
        hot.length > 3
          ? `${hot.length - 3} more body part${hot.length > 4 ? 's' : ''} too.`
          : cool
            ? `${cool} of ${PARTS.length} body parts ${be[1]} fresh.`
            : 'The rest is a little tired.',
      );
    } else if (warm.length)
      head(
        'bh',
        `No body part ${be[0]} really tired.`,
        `${names(warm.slice(0, 3))} ${be[one(warm) ? 0 : 1]} a little tired.`,
      );
    else head('bh', `Your whole body ${be[0]} fresh.`, 'All of it is under 25 of 100.');
    $('bwhen').textContent = real ? 'Right now' : full(sel);
    $('bnow').setAttribute('aria-pressed', real);
    $('bfig').innerHTML = figure(FR, F, 'Front') + figure(BK, F, 'Back');
    const d = real ? t : sel,
      on = list.filter((s) => s.date === d).map((s) => s.title + (s.plan ? ' (planned)' : ''));
    $('bday').value = gap(t, d);
    $('bday').setAttribute('aria-valuetext', full(d));
    $('bon').textContent =
      (on.length ? on.join(', ') : 'No training') +
      ` on ${full(d)}.` +
      (d > t ? ' This is the estimate for 20:00, if you follow your plan.' : '');
    const wait = (m) => {
      const h = F[m] < FRESH ? 0 : ready(list, at, m, mineNow);
      return !h
        ? ''
        : `<small>Fresh in about ${h < 36 ? h + (h === 1 ? ' hour' : ' hours') : h > 168 ? 'a week or more' : Math.round(h / 24) + ' days'}</small>`;
    };
    $('bparts').innerHTML = sorted
      .map(
        (m) =>
          `<li><span>${m}</span><i><b class="${tone(F[m])}" style="width:${Math.max(2, F[m])}%"></b></i><strong>${F[m]}</strong>${wait(m)}</li>`,
      )
      .join('');

    const days = [...Array(12)].map((_, i) => add(t, i - 4)),
      H = days.map((x) => tired(list, evening(x)));
    $('bheat').innerHTML =
      `<tr><td></td>${days.map((x) => `<th scope="col"${x === t ? ' class="on"' : ''}>${fd(x, { weekday: 'short' })}<br>${D(x).getDate()}</th>`).join('')}</tr>` +
      PARTS.map(
        (m) =>
          `<tr><th scope="row">${m}</th>${H.map((f) => `<td class="${tone(f[m])}">${f[m]}</td>`).join('')}</tr>`,
      ).join('');

    const row = streak(list, now),
      fix = row && relief(S.plan, S.acts, now, row);
    $('btip').hidden = !row;
    if (row)
      $('btip').innerHTML =
        `<h2>${row.days.length} days in a row with very tired ${row.m === 'Quads' ? 'thighs' : row.m.toLowerCase()}</h2><p>That is from ${long(row.days[0])} to ${long(row.days.at(-1))}, because hard runs and leg work are close together.` +
        (fix
          ? ` ${E(fix.p.title)} on ${long(fix.p.date)} is the best one to ${fix.to ? `move, to ${long(fix.to)}` : 'leave out'}.</p><button data-s="${E(fix.id)}">Open ${E(fix.p.title)}</button>`
          : ' Keep the easy days really easy.</p>');
  }
  // The small one on the first page: the same body, and what is most tired.
  function drawMini() {
    const now = Date.now(),
      F = tired(loads(S.plan, S.acts, now), now, feel),
      top = [...PARTS].sort((a, b) => F[b] - F[a]).slice(0, 4),
      n = PARTS.filter((m) => F[m] < FRESH).length;
    $('mini').hidden = !S.app.size;
    $('mini').innerHTML =
      `<h2>Your body right now</h2><div class="mfig" aria-hidden="true">${figure(FR, F, 'Front')}${figure(BK, F, 'Back')}</div>` +
      `<p class="mnum"><span class="num">${n}<small> of ${PARTS.length}</small></span> body parts are fresh</p>` +
      `<ul>${top.map((m) => `<li><span>${m}</span><i><b class="${tone(F[m])}" style="width:${Math.max(2, F[m])}%"></b></i><strong>${F[m]}</strong></li>`).join('')}</ul>`;
  }
  function drawFeel() {
    $('bfeel').innerHTML = PARTS.map(
      (m) =>
        `<button data-feel="${m}" class="${feel[m] ? 'f' + feel[m] : ''}">${m}: ${WORDS[feel[m] || 0]}</button>`,
    ).join('');
    $('bsave').hidden = !dirty;
    const v = Math.max(0, ...Object.values(feel));
    $('bsay').textContent =
      v === 3
        ? 'Skip training that loads the painful part today, and read "If something hurts" under Safety.'
        : v === 2
          ? 'Train other body parts today, or keep it easy.'
          : '';
  }

  const time = () => {
    let v = '';
    try {
      v = localStorage.getItem(TIME);
    } catch {}
    return WEEKS[v] ? v : '160';
  };
  function drawWeek() {
    const t = today(),
      now = Date.now(),
      wk = mon(t),
      v = time(),
      P = [...S.plan.values()]
        .filter((p) => p.status === 'planned' && p.date >= t)
        .sort((a, b) => (a.date === b.date ? order(a) - order(b) : a.date < b.date ? -1 : 1)),
      by = finished(S.plan, S.acts),
      A = [...S.acts.values()].filter((a) => mon(a.date) === wk),
      hardDone = A.filter((a) => a.kind === 'run' && isHard(a, by.get(a))).length,
      runs = A.filter((a) => a.kind === 'run').length,
      gyms = A.filter((a) => a.kind === 'gym').length,
      did = {
        hard: hardDone > 0,
        short: gyms > 0,
        gym1: gyms > 0,
        gym2: gyms > 1,
        easy: runs - Math.min(1, hardDone) > 0,
        more: runs - Math.min(1, hardDone) > 1,
      },
      say1 = (p, or) =>
        p ? `Next in your plan: ${p.title}, ${wd(p.date)}. ${(p.steps || []).slice(0, 3).join('. ')}.` : or,
      nextHard = P.find((p) => p.kind === 'run' && p.hard && !TRIAL.test(p.title)),
      nextEasy = P.find((p) => p.kind === 'run' && !p.hard),
      G = P.filter((p) => p.kind === 'gym'),
      T = {
        hard: [
          'Interval run',
          say1(nextHard, 'Repeats of 2 to 4 minutes with walking between them.') +
            ' Keep this one when time is short.',
          'intervals',
        ],
        short: [
          'Short gym',
          'One leg exercise, one push and one pull, two hard sets each. That is enough to hold your strength in a busy week.',
          'hold',
        ],
        gym1: [
          'First gym session',
          G[0]
            ? `Next in your plan: ${G[0].title}, ${wd(G[0].date)}.`
            : 'A squat or deadlift, a push and a pull.',
          'sets',
        ],
        easy: [
          'Easy run',
          say1(nextEasy, 'About 30 minutes.') + ' Being able to talk matters more than the pace.',
          'mix',
        ],
        gym2: [
          'Second gym session',
          G[1]
            ? `After that: ${G[1].title}, ${wd(G[1].date)}. It takes most muscles past the useful minimum for a week.`
            : 'It takes most muscles past the useful minimum for a week.',
          'sets',
        ],
        more: [
          'One more easy run',
          'Only when the other four are done and your legs feel good. Keep it shorter than your longest run.',
          'spike',
        ],
      },
      L = WEEKS[v],
      sum = A.reduce((s, a) => s + (+a.min || 0), 0);
    head(
      'wh2',
      `${hm(+v)} this week.`,
      `${['', '', 'Two', 'Three', 'Four', 'Five'][L.length]} trainings, the most important first.`,
    );
    $('wtime').innerHTML = Object.keys(WEEKS)
      .map((k) => `<button data-time="${k}" aria-pressed="${k === v}">${hm(+k)}</button>`)
      .join('');
    $('wdid').textContent = A.length
      ? `You have trained ${hm(sum)} since Monday.`
      : 'No trainings yet since Monday.';
    $('wlist').innerHTML =
      L.map((k) => item(T[k][0], T[k][1], T[k][2], did[k] ? 'Done this week' : MIN[k] + ' min')).join('') +
      item(
        'How to spread them',
        'Leave two days between hard runs, and no heavy leg work the day before intervals. With a run and gym on one day, run first and lift later.',
        'day',
      );
    const list = loads(S.plan, S.acts, now);
    $('wnext').innerHTML =
      P.slice(0, 3)
        .map((p) => {
          const s = list.find((x) => x.plan === p),
            F = tired(list, Math.max(now, s.end - p.min * 6e4 - 1)),
            m = (
              p.kind === 'gym' ? ['Quads', 'Glutes', 'Back', 'Chest'] : ['Calves', 'Quads', 'Hamstrings']
            ).reduce((a, b) => (F[b] > F[a] ? b : a));
          return item(
            p.title,
            F[m] >= TIRED
              ? `Your ${m.toLowerCase()} may still be tired by then (${F[m]} of 100). ${p.kind === 'gym' ? 'Take a little less weight, or move it a day.' : p.hard ? 'Move it a day if your legs feel heavy.' : 'Keep it really slow.'}`
              : `You should be ready for it. Most tired by then: ${m.toLowerCase()}, ${F[m]} of 100.`,
            undefined,
            fd(p.date, { weekday: 'short', day: 'numeric', month: 'short' }),
          );
        })
        .join('') || '<li><p>Nothing is planned yet. You can add four weeks under Training.</p></li>';
    const calf = G.some((p) => setsOf(p).some(([n]) => /calf|calves/i.test(n)));
    $('wgym').innerHTML =
      (calf
        ? ''
        : item(
            'Add calf raises',
            'Three sets of 10 to 15 on one leg, in the breaks of another exercise. It costs almost no time. Your plan has no calf work, and running loads the calves the most.',
            'calf',
          )) +
      item(
        'Stop before your limit',
        'End each set when you could still do one or two good reps. Then your legs are ready for the next run sooner.',
        'fail',
      ) +
      item(
        'Go heavy on one lift',
        'Once your technique is steady, do the first exercise with a weight you can lift 4 to 6 times.',
        'heavy',
      ) +
      item(
        'Pair the small exercises',
        'Do two small exercises in turns to save time. Keep full breaks for squats, deadlifts and bench press.',
        'sets',
      );
  }

  function drawYear() {
    const t = today(),
      C = S.app.get('coach') || {},
      year = +C.year || +t.slice(0, 4),
      B = C.blocks || [],
      now = soFar(S.plan, S.acts, S.app.get('series') || {}, year, t),
      cur = B.find((b) => t.slice(0, 7) >= b.from && t.slice(0, 7) <= b.to);
    head(
      'yh',
      `Your ${year}, one step at a time.`,
      cur ? `Now: ${cur.name.toLowerCase()}.` : B[0] ? `It starts with: ${B[0].name.toLowerCase()}.` : '',
    );
    const month = (m) => fd(m + '-01', { month: 'long' });
    $('yblocks').innerHTML =
      B.map(
        (b) =>
          `<div${b === cur ? ' class="cur"' : ''}><h3>${E(b.name)}</h3><p class="mut">${month(b.from)} to ${month(b.to)}${b === cur ? ', you are here' : ''}</p><ul>${b.list.map((x) => `<li>${E(x)}</li>`).join('')}</ul></div>`,
      ).join('') || '<p>There are no goals for the year yet. Ask Claude to write them.</p>';
    $('ygoals').innerHTML = (C.goals || []).length
      ? `<tr><th scope="col">What</th><th scope="col">${year - 1}</th><th scope="col">Now</th><th scope="col">Goal</th></tr>` +
        C.goals
          .map(
            (g) =>
              `<tr><th scope="row">${E(g.what)}</th><td>${E(g.was)}</td><td>${E(now[g.key] || g.now || '–')}</td><td><b>${E(g.goal)}</b></td></tr>`,
          )
          .join('')
      : '';
    $('ynote').textContent = C.note || '';
  }

  function drawSafe() {
    const t = today(),
      by = finished(S.plan, S.acts),
      R = [...S.acts.values()]
        .filter((a) => a.kind === 'run' && a.date <= t)
        .sort((a, b) => (a.date < b.date ? -1 : 1)),
      far = Math.max(0, ...R.filter((a) => gap(a.date, t) <= 30).map((a) => +a.km || 0)),
      last = R.at(-1),
      hard = R.filter((a) => isHard(a, by.get(a))).at(-1),
      free = hard && add(hard.date, 3) > t ? add(hard.date, 3) : '',
      off = last ? gap(last.date, t) : 0,
      N = (S.app.get('series')?.nights || []).filter((n) => n.d <= t && gap(n.d, t) < 7 && +n.h > 0),
      low = N.filter((n) => +n.h < 6).length,
      cap = (Math.floor(far * 11 + 1e-6) / 10).toFixed(1);
    $('scap').textContent = far ? `Up to ${cap} km` : 'Start short';
    $('scapt').textContent =
      off >= 14
        ? `Your last run was ${off} days ago. Start with about half of your usual distance, all easy, and leave out intervals for a week. This is a careful habit, not a tested rule.`
        : far
          ? `Your longest run of the past 30 days was ${far.toFixed(1)} km. This is a limit, not a goal.`
          : 'There is no run from the past 30 days, so begin with 20 to 30 easy minutes.';
    $('slist').innerHTML =
      item(
        'No sudden long run',
        'Stay within 10% of your longest run of the past 30 days, also after a break.',
        'spike',
      ) +
      item(
        'Two days between hard runs',
        hard
          ? `Your last hard run was on ${long(hard.date)}. ${free ? `The next one fits from ${long(free)}.` : 'You are free to run hard again.'}`
          : 'You have no hard runs in the log yet.',
        'day',
      ) +
      item(
        'Protect your sleep',
        N.length
          ? `${low ? `${low} of your last ${N.length} nights ${low === 1 ? 'was' : 'were'}` : `None of your last ${N.length} nights was`} under 6 hours. After a short night, make a hard day easy.`
          : 'After a night under 6 hours, make a hard day easy.',
        'bed',
      ) +
      item(
        'Keep lifting, but do not count on it as protection',
        'Strength training can make you a better runner. That it prevents injuries is less certain, and good technique matters.',
        'prevent',
      ) +
      item(
        'Change one thing at a time',
        'New shoes, more distance and faster intervals should not come in the same week.',
        null,
      );
  }

  function draw() {
    // Your answer counts for one day. What you tapped but did not save yet stays.
    const s = S.app.get('sore');
    if (!dirty) feel = s?.date === today() ? { ...s.parts } : {};
    // The charts grow in once, when a view opens with its data.
    if (!moved && S.app.size) enter();
    if (view === 'train') drawMini();
    else if (view === 'body') (drawBody(), drawFeel());
    else if (view === 'plan') drawWeek();
    else if (view === 'year') drawYear();
    else if (view === 'safe') drawSafe();
  }
  let moved = false,
    calm;
  function enter() {
    moved = true;
    const c = document.documentElement.classList;
    c.remove('enter');
    void document.body.offsetWidth;
    c.add('enter');
    clearTimeout(calm);
    calm = setTimeout(() => c.remove('enter'), 1600);
  }
  function show(top) {
    const h = location.hash.slice(1);
    view = VIEWS.includes(h) ? h : 'train';
    const coach = view !== 'train';
    moved = false;
    document.querySelector('.hero').hidden = coach;
    $('train').hidden = coach;
    $('coachv').hidden = !coach;
    for (const v of VIEWS) {
      if (v !== 'train') $('v-' + v).hidden = v !== view;
      const a = document.querySelector(`#tabs a[href="#${v}"]`);
      if (v === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    draw();
    if (top) scrollTo(0, 0);
  }
  function start() {
    $('bday').min = -BACK;
    $('bday').max = AHEAD;
    $('bday').oninput = (e) => {
      sel = add(today(), +e.target.value);
      drawBody();
    };
    $('bnow').onclick = () => {
      sel = null;
      drawBody();
    };
    $('bfeel').onclick = (e) => {
      const m = e.target.dataset?.feel;
      if (!m) return;
      feel[m] = ((feel[m] || 0) + 1) % 4;
      dirty = true;
      sel = null;
      drawBody();
      drawFeel();
      $('bfeel').querySelector(`[data-feel="${m}"]`).focus();
    };
    $('bsave').onclick = async () => {
      const parts = Object.fromEntries(Object.entries(feel).filter(([, v]) => v)),
        sent = JSON.stringify(feel);
      const ok = await act(() => save('app/sore', { date: today(), parts }), 'Saved for today.');
      if (ok && JSON.stringify(feel) === sent) dirty = false;
      drawFeel();
    };
    $('wtime').onclick = (e) => {
      const k = e.target.dataset?.time;
      if (!k) return;
      try {
        localStorage.setItem(TIME, k);
      } catch {}
      drawWeek();
      $('wtime').querySelector('[aria-pressed="true"]').focus();
    };
    addEventListener('hashchange', () => show(true));
    show();
  }
  return { PARTS, STUDIES, WEEKS, lifted, loads, tired, ready, streak, relief, soFar, draw, start };
})();
