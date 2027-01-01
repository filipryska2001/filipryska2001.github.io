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
    // A good or bad night makes recovery this much faster or slower at most. Small on purpose, and our own choice: 48
    // hours without sleep did not delay the return of leg strength (Dattilo 2020, pubmed.ncbi.nlm.nih.gov/31469710),
    // and heart rate variability did not follow how muscles recover (Flatt 2019, pubmed.ncbi.nlm.nih.gov/31635206).
    SWAY = 0.1;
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
  // How fast you recover on each of the last days: 1 is normal for you. Worked out from the night before (hours and score
  // count half), the heart rate variability and the resting heart rate, each against your own last 30 days.
  function pace(series, now, days = 10) {
    const out = {},
      part = { sleep: 2, hrv: 1, rhr: 1 };
    for (let i = 0; i < days; i++) {
      const d = add(iso(new Date(now)), -i),
        R = Ready.night(series, d).rows,
        w = R.reduce((t, r) => t + part[r.key], 0);
      if (!w) continue;
      const x = R.reduce((t, r) => t + (r.points - Ready.USUAL) * part[r.key], 0) / w;
      out[d] = 1 + Math.max(-1, Math.min(1, x / 25)) * SWAY;
    }
    return out;
  }
  // Hours between two moments, where an hour of a day with good recovery counts a little more.
  function hours(from, to, speed) {
    let h = (to - from) / HOUR;
    for (const [d, k] of Object.entries(speed || {})) {
      const a = D(d).getTime(),
        b = D(add(d, 1)).getTime(),
        inside = Math.min(to, b) - Math.max(from, a);
      if (inside > 0) h += (inside / HOUR) * (k - 1);
    }
    return h;
  }
  function loads(plan, acts, now, series) {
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
    out.sort((a, b) => a.end - b.end);
    if (series) out.speed = pace(series, now);
    return out;
  }
  // 0 is fresh and 100 as tired as it gets, for every body part at one moment.
  function tired(list, t) {
    const out = Object.fromEntries(PARTS.map((m) => [m, 0]));
    for (const s of list) {
      if (s.end > t) continue;
      const left = 0.5 ** (hours(s.end, t, list.speed) / s.half);
      for (const m of PARTS) out[m] += (s.load[m] || 0) * left;
    }
    for (const m of PARTS) out[m] = Math.round(100 * (1 - Math.exp(-out[m] / FULL)));
    return out;
  }
  // Hours until a part is fresh again when nothing new comes.
  function ready(list, t, m) {
    const past = Object.assign(
      list.filter((s) => s.end <= t),
      { speed: list.speed },
    );
    for (let h = 0; h <= 168; h++) if (tired(past, t + h * HOUR)[m] < FRESH) return h;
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
  function relief(plan, acts, now, row, series) {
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
          s = size(loads(next, acts, now, series)),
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
  // own = the parts where your own answer counts. They get a white edge.
  function figure(L, F, name, own = []) {
    const half =
      `<path class="sil" d="${SIL}"/>` +
      L.map(
        ([d, m]) =>
          `<path class="${m ? tone(F[m]) + (own.includes(m) ? ' own' : '') : 'non'}" d="${d}">${m ? `<title>${m}: ${F[m]} of 100${own.includes(m) ? ', your answer' : ''}</title>` : ''}</path>`,
      ).join('');
    return `<svg viewBox="22 2 156 448" role="img" aria-label="${name} of the body, coloured by tiredness"><ellipse class="non" cx="100" cy="35" rx="18" ry="24"/>${half}<g transform="matrix(-1 0 0 1 200 0)">${half}</g><text x="100" y="445" text-anchor="middle">${name}</text></svg>`;
  }

  const VIEWS = ['train', 'last', 'body', 'plan', 'trends', 'year', 'safe'],
    WORDS = ['fine', 'a bit sore', 'sore', 'painful'],
    BACK = 7,
    AHEAD = 14,
    TIME = 'training-week-time';
  let view = 'train',
    sel = null, // a day you picked with the slider, or null for right now
    feel = {},
    dirty = false,
    asked = '', // the part you are answering for
    at = -1; // the step of the year you tapped
  const why = (k) =>
      k
        ? `<span class="why">${E(STUDIES[k][0])} <a href="${E(STUDIES[k][2])}" target="_blank" rel="noopener">${E(STUDIES[k][1])}</a></span>`
        : '<span class="why">Common coaching practice.</span>',
    // A few words, and the rest with a tap.
    tip = (t, x, k) =>
      `<li><details><summary>${E(t)}</summary><p>${E(x)}</p>${k === undefined ? '' : why(k)}</details></li>`,
    // Name, bar and number on one line, and what is behind it in the opened card.
    row = (name, pct, end, cls, more) =>
      `<li class="${cls}"><span>${E(name)}</span><i><b style="width:${Math.max(3, Math.min(100, pct))}%"></b></i><strong>${E(end)}</strong>${more ? `<p class="xt small dim">${more}</p>` : ''}</li>`,
    allLoads = (now) => loads(S.plan, S.acts, now, S.app.get('series') || {}),
    // What you said, as a mark beside the number. It never changes the number.
    said = () => PARTS.filter((m) => feel[m]),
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
      list = allLoads(now),
      F = tired(list, at),
      own = real ? said() : [],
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
    else head('bh', `Your whole body ${be[0]} fresh.`, '');
    $('bwhen').textContent = real ? 'Right now' : full(sel);
    $('bnow').setAttribute('aria-pressed', real);
    $('bfig').innerHTML = figure(FR, F, 'Front', own) + figure(BK, F, 'Back', own);
    $('bown').hidden = !own.length;
    const d = real ? t : sel,
      on = list.filter((s) => s.date === d).map((s) => s.title + (s.plan ? ' (planned)' : ''));
    $('bday').value = gap(t, d);
    $('bday').setAttribute('aria-valuetext', full(d));
    $('bon').textContent =
      `${fd(d, { weekday: 'short', day: 'numeric', month: 'short' })}: ` +
      (on.length ? on.join(', ') : 'no training') +
      (d > t ? '. Estimate for 20:00.' : '');
    const wait = (m) => {
      const h = F[m] < FRESH ? 0 : ready(list, at, m);
      return !h
        ? ''
        : `<small>fresh in ${h < 36 ? h + ' h' : h > 168 ? 'a week+' : Math.round(h / 24) + ' days'}</small>`;
    };
    $('bparts').innerHTML = sorted
      .map(
        (m) =>
          `<li><span>${m}${own.includes(m) ? `<small class="you">you: ${WORDS[feel[m]]}</small>` : ''}</span><i><b class="${tone(F[m])}" style="width:${Math.max(2, F[m])}%"></b></i><strong>${F[m]}</strong>${wait(m)}</li>`,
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

    // The most tired leg muscle on each evening ahead.
    $('blegbars').innerHTML = [...Array(7)]
      .map((_, i) => {
        const x = add(t, i),
          f = tired(list, evening(x)),
          v = Math.max(...LEG.map((m) => f[m]));
        return `<span${i ? '' : ' class="on"'}><b>${v}</b><i class="${tone(v)}" style="height:${Math.max(3, v)}%"></i><small>${i ? fd(x, { weekday: 'short' }) : 'Today'}</small></span>`;
      })
      .join('');
    const row = streak(list, now),
      fix = row && relief(S.plan, S.acts, now, row, S.app.get('series') || {});
    $('btip').hidden = !row;
    if (row)
      $('btip').innerHTML =
        `<h2>Tired ${row.m === 'Quads' ? 'thighs' : row.m.toLowerCase()}, ${row.days.length} days in a row</h2><p class="mut">${fd(row.days[0])} to ${fd(row.days.at(-1))}</p>` +
        (fix
          ? `<p>${fix.to ? `Move ${E(fix.p.title)} to ${fd(fix.to, { weekday: 'short', day: 'numeric', month: 'short' })}?` : `Leave out ${E(fix.p.title)} on ${fd(fix.p.date)}?`}</p><button data-s="${E(fix.id)}">Open ${E(fix.p.title)}</button>`
          : '<p>Keep the easy days really easy.</p>');
  }
  // The small one on the first page: the same body, and what is most tired.
  function drawMini() {
    const now = Date.now(),
      list = allLoads(now),
      F = tired(list, now),
      own = said(),
      top = [...PARTS].sort((a, b) => F[b] - F[a]).slice(0, 7),
      n = PARTS.filter((m) => F[m] < FRESH).length;
    $('mini').hidden = !S.app.size;
    $('mini').innerHTML =
      `<h2>Your body</h2><div class="mfig" aria-hidden="true">${figure(FR, F, 'Front', own)}${figure(BK, F, 'Back', own)}</div>` +
      `<p class="mnum"><span class="num">${n}<small> of ${PARTS.length}</small></span>parts fresh</p>` +
      `<ul>${top.map((m) => `<li><span>${m}</span><i><b class="${tone(F[m])}" style="width:${Math.max(2, F[m])}%"></b></i><strong>${F[m]}</strong></li>`).join('')}</ul>` +
      (own.length ? `<p class="mown"><i class="you"></i>You marked ${own.length}</p>` : '');
  }
  // Two taps for each answer, the part and then how it feels, and nothing counts until you save.
  function drawFeel() {
    $('bfeel').innerHTML =
      `<div class="pills">${PARTS.map((m) => `<button data-feel="${m}" aria-pressed="${m === asked}"${feel[m] ? ' class="marked"' : ''}>${m}${feel[m] ? ': ' + WORDS[feel[m]] : ''}</button>`).join('')}</div>` +
      (asked
        ? `<p>${asked}?</p><div class="pills" role="group" aria-label="${asked}">${WORDS.map((w, i) => `<button data-level="${i}" aria-pressed="${i === (feel[asked] || 0)}">${w[0].toUpperCase() + w.slice(1)}</button>`).join('')}</div>`
        : '');
    const n = said().length;
    $('bsave').hidden = !dirty;
    $('bsave').textContent = n ? `Save ${n} answer${n > 1 ? 's' : ''}` : 'Save';
    $('bmine').textContent = dirty
      ? 'Not saved yet'
      : n
        ? `${n} marked, for today only`
        : 'A note beside the number.';
    $('bclear').hidden = !n;
    const v = Math.max(0, ...Object.values(feel));
    $('bsay').textContent =
      v === 3
        ? 'Skip training that loads it. See Safety.'
        : v === 2
          ? 'Train other parts, or keep it easy.'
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
          '',
        ],
        more: [
          'One more easy run',
          'Only when the other four are done and your legs feel good. Keep it shorter than your longest run.',
          'spike',
        ],
      },
      L = WEEKS[v],
      sum = A.reduce((s, a) => s + (+a.min || 0), 0);
    $('wtime').innerHTML = Object.keys(WEEKS)
      .map((k) => `<button data-time="${k}" aria-pressed="${k === v}">${hm(+k)}</button>`)
      .join('');
    $('wdid').textContent = `${hm(sum)} done since Monday`;
    $('wlist').innerHTML = L.map((k) =>
      row(
        T[k][0],
        (MIN[k] / 45) * 100,
        did[k] ? '✓' : MIN[k] + ' min',
        (did[k] ? 'did ' : '') + (/gym|short/.test(k) ? 'gym' : 'run'),
        E(T[k][1]) + (T[k][2] ? why(T[k][2]) : ''),
      ),
    ).join('');
    const list = allLoads(now);
    $('wnext').innerHTML =
      P.slice(0, 3)
        .map((p) => {
          const s = list.find((x) => x.plan === p),
            F = tired(list, Math.max(now, s.end - p.min * 6e4 - 1)),
            m = (
              p.kind === 'gym' ? ['Quads', 'Glutes', 'Back', 'Chest'] : ['Calves', 'Quads', 'Hamstrings']
            ).reduce((a, b) => (F[b] > F[a] ? b : a));
          return row(
            p.title,
            F[m],
            F[m],
            tone(F[m]),
            F[m] >= TIRED
              ? `Your ${m.toLowerCase()} may still be tired. ${p.kind === 'gym' ? 'Take a little less weight, or move it a day.' : p.hard ? 'Move it a day if your legs feel heavy.' : 'Keep it really slow.'}`
              : 'You should be ready for it.',
          ).replace(
            '</span>',
            `<small>${fd(p.date, { weekday: 'short', day: 'numeric', month: 'short' })}, ${m.toLowerCase()}</small></span>`,
          );
        })
        .join('') || '<li><p>Nothing is planned yet.</p></li>';
    const calf = G.some((p) => setsOf(p).some(([n]) => /calf|calves/i.test(n)));
    $('wgym').innerHTML =
      (calf
        ? ''
        : tip(
            'Add calf raises',
            'Three sets of 10 to 15 on one leg, in the breaks of another exercise. It costs almost no time. Your plan has no calf work, and running loads the calves the most.',
            'calf',
          )) +
      tip(
        'Stop before your limit',
        'End each set when you could still do one or two good reps. Then your legs are ready for the next run sooner.',
        'fail',
      ) +
      tip(
        'Go heavy on one lift',
        'Once your technique is steady, do the first exercise with a weight you can lift 4 to 6 times.',
        'heavy',
      ) +
      tip(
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
      `Your ${year}.`,
      cur ? `Now: ${cur.name.toLowerCase()}.` : B[0] ? `First step: ${B[0].name.toLowerCase()}.` : '',
    );
    const m = (x) => D(x + '-01').getMonth(),
      pick = B[at] || cur || B[0],
      day =
        t.slice(0, 4) === String(year)
          ? (gap(year + '-01-01', t) / 365) * 100
          : t < year + '-01-01'
            ? 0
            : 100;
    $('yblocks').innerHTML = B.length
      ? `<div class="tl">${B.map((b, i) => `<button data-block="${i}" aria-pressed="${b === pick}" style="flex:${m(b.to) - m(b.from) + 1}"><b>${E(b.name)}</b><small>${fd(b.from + '-01', { month: 'short' })}–${fd(b.to + '-01', { month: 'short' })}</small></button>`).join('')}</div><div class="tm" style="--x:${day}%"><i></i><span>${day ? 'Today' : 'Starts ' + fd(year + '-01-01')}</span></div>`
      : '<p>There are no goals for the year yet. Ask Claude to write them.</p>';
    $('yshow').innerHTML = pick ? `<ul>${pick.list.map((x) => `<li>${E(x)}</li>`).join('')}</ul>` : '';
    // Where last year ended, where you are now, and the goal at the end of the bar.
    const part = (x) => {
      const r = /^(\d+) of (\d+)/.exec(x || ''),
        p = /^(\d+)%/.exec(x || '');
      return r ? r[1] / r[2] : p ? p[1] / 100 : /^all/i.test(x || '') ? 1 : /^\d+$/.test(x || '') ? +x : null;
    };
    $('ygoals').innerHTML = (C.goals || [])
      .map((g) => {
        const v = now[g.key] || g.now || '',
          [a, b, z] = [g.was, v, g.goal].map(part),
          pc = (x) => Math.min(100, (x / z) * 100);
        return `<li><span>${E(g.what)}</span>${z ? `<i><b class="was" style="width:${pc(a || 0)}%"></b>${b == null ? '' : `<b style="width:${pc(b)}%"></b>`}</i>` : '<i class="none"></i>'}<small>${year - 1}: ${E(g.was)}${v ? ` · now: ${E(v)}` : ''}</small><strong>${E(g.goal)}</strong></li>`;
      })
      .join('');
    // The planned time of each 5 km test, and the real one once you ran it.
    const X = C.five?.tests || [],
      nextTest = X.find((x) => !x.time && x.d >= t);
    $('ytestc').hidden = !X.length;
    $('ytests').innerHTML = X.map(
      (x) =>
        `<span class="${x === nextTest ? 'on' : ''}"><small>${fd(x.d)}</small><b>${E(x.time || x.plan)}</b><small>${x.time ? 'plan ' + E(x.plan) : 'planned'}</small></span>`,
    ).join('');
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
    $('scap').innerHTML = far ? `${cap}<small> km</small>` : 'Start short';
    $('scbar').innerHTML = far ? `<i style="width:${(far / (far * 1.1)) * 100}%"></i>` : '';
    $('scapt').textContent =
      off >= 14
        ? `${off} days without a run: start with half, all easy.`
        : far
          ? `Longest in 30 days: ${far.toFixed(1)} km`
          : '20 to 30 easy minutes';
    $('shard').textContent =
      !hard || !free ? 'Any day' : fd(free, { weekday: 'short', day: 'numeric', month: 'short' });
    $('shardt').textContent = hard ? `Last one ${fd(hard.date)}. Two days between.` : 'No hard runs yet';
    // Being on plan does not make a jump safe, so this one is always against your own last weeks.
    const all = [...S.acts.values()].filter((a) => a.date <= t),
      took = (from, to) =>
        sumOf(
          all.filter((a) => gap(a.date, t) >= from && gap(a.date, t) < to),
          strain,
        ),
      base = all.some((a) => gap(a.date, t) >= 28) ? took(7, 35) / 4 : 0,
      jump = base ? took(0, 7) / base : 0;
    $('sjump').innerHTML = jump ? `${jump.toFixed(1)}<small> × your last 4 weeks</small>` : '–';
    $('sjumpt').textContent = !jump
      ? 'Needs four weeks of trainings'
      : jump > Ready.JUMP
        ? 'A jump. Keep the next days easy.'
        : `Fine. A jump starts at ${Ready.JUMP}.`;
    $('sbed').innerHTML = N.length ? `${N.length - low}<small> of ${N.length} over 6 hours</small>` : '–';
    $('sdots').innerHTML = N.map(
      (n) =>
        `<span class="${+n.h < 6 ? 'bad' : ''}"><b>${(+n.h).toFixed(1)}</b><small>${fd(n.d, { weekday: 'short' })}</small></span>`,
    ).join('');
    $('slist').innerHTML =
      tip(
        'No sudden long run',
        'Stay within 10% of your longest run of the past 30 days, also after a break.',
        'spike',
      ) +
      tip(
        'Two days between hard runs',
        hard ? `Your last hard run was on ${long(hard.date)}.` : 'You have no hard runs in the log yet.',
        'day',
      ) +
      tip(
        'Protect your sleep',
        N.length
          ? `${low ? `${low} of your last ${N.length} nights ${low === 1 ? 'was' : 'were'}` : `None of your last ${N.length} nights was`} under 6 hours. After a short night, make a hard day easy.`
          : 'After a night under 6 hours, make a hard day easy.',
        'bed',
      ) +
      tip(
        'Keep lifting',
        'Strength training can make you a better runner. That it prevents injuries is less certain, and good technique matters.',
        'prevent',
      ) +
      tip(
        'One change at a time',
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
    else if (view === 'last') Last.draw();
    else if (view === 'body') (drawBody(), drawFeel());
    else if (view === 'plan') (drawWeek(), drawAgainst(), title());
    else if (view === 'trends') title();
    else if (view === 'year') drawYear();
    else if (view === 'safe') drawSafe();
  }
  // One line on top of the pages without a card of their own for it.
  // The weeks around this one: the planned load as an outline, what you did inside it.
  function drawAgainst() {
    const t = today(),
      C = S.app.get('coach') || {},
      W = [-3, -2, -1, 0, 1, 2, 3, 4, 5]
        .map((n) => weekPlan(S.plan, S.acts, C, add(mon(t), n * 7), t))
        .filter(Boolean)
        .filter((x) => !C.weeks || C.weeks.some((y) => y.w === x.w))
        .slice(0, 8),
      cur = W.find((x) => x.w === mon(t)),
      top = Math.max(1, ...W.map((x) => Math.max(x.load, x.soFar.done)));
    $('against').hidden = !C.weeks || !W.length;
    if (!W.length) return;
    $('asub').innerHTML = cur
      ? `<span class="num">${cur.soFar.done}</span> done of ${cur.load} planned this week`
      : '';
    $('abars').innerHTML = W.map((x) => {
      const past = x.w <= t,
        pc = (v) => (v / top) * 100;
      return `<span class="${x === cur ? 'on' : ''}"><b>${x.load}</b><i><u style="height:${pc(x.load)}%"></u>${past ? `<s style="height:${pc(x.soFar.done)}%"></s>` : ''}</i><em>${past ? x.soFar.done : ''}</em><small>${x === cur ? 'Now' : fd(x.w)}</small><small>${E(['Light', 'Test'].includes(x.kind) ? x.kind : '')}</small></span>`;
    }).join('');
  }
  function title() {
    const t = today(),
      P = [...S.plan.values()].filter((p) => p.status === 'planned' && p.date >= t),
      n = P.filter((p) => gap(t, p.date) < 14).length,
      st = vo2Stats(S.app.get('series')?.vo2 || [], t),
      wk = weekStats([...S.acts.values()], t).full.map((r) => r.sum),
      n4 = Math.min(4, wk.length >> 1),
      // Up, down or steady, with room for the small changes that mean nothing.
      way = (a, b, room) => (Math.abs(a - b) < room ? 'steady' : a > b ? 'up' : 'down'),
      was = n4 && mean(wk.slice(-2 * n4, -n4));
    if (view === 'plan')
      head(
        'vh',
        n ? `${n} training${n > 1 ? 's' : ''} ahead.` : 'Nothing planned yet.',
        n ? 'Drag to move them.' : '',
      );
    else
      head(
        'vh',
        n4 ? `Training time is ${way(mean(wk.slice(-n4)), was, Math.max(10, was * 0.1))}.` : 'Your numbers.',
        st.last && st.base ? `VO2 max is ${way(st.last.v, st.base.v, 0.3)}.` : '',
      );
  }
  // Big numbers run up to their value when a page opens.
  let counting = [];
  function count() {
    // One that still runs jumps to its end first, or its value on the way would count as the end.
    for (const c of counting) c.n.data = c.end;
    counting = [];
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const L = [...document.querySelectorAll('.num')]
        .filter((e) => e.offsetParent && !e.closest('.days, .day, .cell, dialog'))
        .map((e) => e.firstChild)
        .filter((n) => n?.nodeType === 3 && /^\d+(\.\d+)?$/.test(n.data.trim()))
        .map((n) => ({ n, end: n.data, v: +n.data, k: (n.data.split('.')[1] || '').length })),
      from = performance.now(),
      step = (now) => {
        const x = Math.min(1, (now - from) / 800),
          y = 1 - (1 - x) ** 3;
        if (counting !== L) return;
        for (const c of L) c.n.data = x < 1 ? (c.v * y).toFixed(c.k) : c.end;
        if (x < 1) requestAnimationFrame(step);
      };
    counting = L;
    if (L.length) requestAnimationFrame(step);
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
    // After every part of the page is drawn.
    setTimeout(count);
  }
  function show(top) {
    const h = location.hash.slice(1);
    view = VIEWS.includes(h) ? h : 'train';
    const coach = ['last', 'body', 'year', 'safe'].includes(view);
    moved = false;
    if (top) Last.home();
    document.querySelector('.hero').hidden = view !== 'train';
    $('vh').hidden = !['plan', 'trends'].includes(view);
    for (const e of document.querySelectorAll('[data-v]'))
      e.classList.toggle('off', !e.dataset.v.split(' ').includes(view));
    $('train').hidden = coach;
    $('coachv').hidden = !coach;
    for (const v of VIEWS) {
      if ($('v-' + v)) $('v-' + v).hidden = v !== view;
      const a = document.querySelector(`#tabs a[href="#${v}"]`);
      if (v === view) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    draw();
    // A chart that was hidden has no size, so it is drawn when its page opens.
    if (S.app.size && !coach) (bars(), vo2(), nights());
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
      const { feel: m, level } = e.target.dataset || {};
      if (m) asked = asked === m ? '' : m;
      else if (level) {
        if (+level === (feel[asked] || 0)) return;
        if (+level) feel[asked] = +level;
        else delete feel[asked];
        dirty = true;
        sel = null;
      } else return;
      const back = m || asked;
      drawBody();
      drawFeel();
      $('bfeel')
        .querySelector(level ? `[data-level="${level}"]` : `[data-feel="${back}"]`)
        ?.focus();
    };
    $('bclear').onclick = () => {
      feel = {};
      asked = '';
      dirty = true;
      drawBody();
      drawFeel();
      $('bsave').click();
    };
    $('yblocks').onclick = (e) => {
      const b = e.target.closest('[data-block]');
      if (!b) return;
      at = +b.dataset.block;
      drawYear();
      $('yblocks').querySelector('[aria-pressed="true"]').focus();
    };
    // The small i opens what is behind a card.
    document.addEventListener('click', (e) => {
      const b =
        e.target.closest?.('.inf, [data-open]') ||
        e.target.closest?.('.rtop')?.parentElement.querySelector('.inf');
      if (!b) return;
      const on = b.closest('.card, .cc, .tile').classList.toggle('open');
      b.setAttribute('aria-expanded', on);
    });
    $('bsave').onclick = async () => {
      const parts = Object.fromEntries(Object.entries(feel).filter(([, v]) => v)),
        sent = JSON.stringify(feel);
      const ok = await act(() => save('app/sore', { date: today(), parts }), 'Saved for today.');
      if (ok && JSON.stringify(feel) === sent) {
        dirty = false;
        asked = '';
        drawBody();
      }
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
  return {
    PARTS,
    STUDIES,
    pace,
    hours,
    WEEKS,
    lifted,
    loads,
    tired,
    ready,
    streak,
    relief,
    soFar,
    draw,
    start,
  };
})();
