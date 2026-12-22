// One training: what you did, how it compares with your earlier ones, and one tap for how hard it felt.
// `similar`, `compare` and `easy` are pure, so tests/detail.test.js can check them.
const Detail = (() => {
  const when = (a) => a.date + (a.time || ''),
    per = (a) => (a.kind === 'run' && +a.km > 0 ? (a.min * 60) / a.km : 0), // seconds per km
    pace = (s, r = Math.round(s)) => Math.floor(r / 60) + ':' + pad(r % 60),
    beats = (a) => (+a.hr > 0 && !estimated(a) ? +a.hr : 0),
    // The average pace of intervals mixes fast parts and breaks, so it says nothing next to a steady run.
    mixed = (a) => /interval|time trial|\d\s*[x×]\s*\d/i.test(a.name || ''),
    planOf = (plan, id) => [...plan].find(([, p]) => p.doneBy === id) || [];

  // Earlier trainings like this one, newest first. Runs count when the distance is within 15%.
  function similar(plan, acts, id) {
    const a = acts.get(id),
      odd = (k, b) => mixed(b) || mixed({ name: planOf(plan, k)[1]?.title });
    if (!a || (a.kind === 'run' && (!per(a) || odd(id, a)))) return [];
    return [...acts]
      .filter(
        ([k, b]) =>
          k !== id &&
          b.kind === a.kind &&
          when(b) < when(a) &&
          (a.kind !== 'run' || (per(b) && Math.abs(b.km - a.km) <= a.km * 0.15 && !odd(k, b))),
      )
      .sort((x, y) => (when(x[1]) < when(y[1]) ? 1 : -1))
      .slice(0, 5);
  }
  // One sentence about a run against the middle of its earlier ones. Minutes are whole numbers, so over 5 km
  // the pace can be 6 seconds off. Less than 10 seconds therefore counts as the same.
  function compare(a, before) {
    if (a.kind !== 'run' || before.length < 3) return { text: '' };
    const old = before.map(([, b]) => b),
      d = Math.round(per(a) - median(old.map(per))),
      known = old.filter(beats),
      h = beats(a) && known.length >= 3 ? Math.round(beats(a) - median(known.map(beats))) : null,
      than = `your last ${old.length} runs of about this length`,
      speed =
        Math.abs(d) < 10
          ? `About the same pace as ${than}`
          : `${Math.abs(d)} seconds per km ${d < 0 ? 'faster' : 'slower'} than ${than}`;
    if (h == null) return { text: speed + '.' };
    const level = h >= 5 ? 1 : h <= -5 ? -1 : 0,
      fast = d <= -10 ? 1 : d >= 10 ? -1 : 0,
      heart = level
        ? `your heart rate was ${Math.abs(h)} beats ${h > 0 ? 'higher' : 'lower'}`
        : 'your heart rate was about the same',
      fitter = (fast > 0 && level <= 0) || (!fast && level < 0),
      end = fitter
        ? 'That can be a sign that you are getting fitter.'
        : fast > 0
          ? 'So it was a harder run too.'
          : fast < 0 && level < 0
            ? 'So it was an easier run.'
            : fast || level
              ? 'Hills, wind or tired legs can do that.'
              : '';
    return { fitter, text: `${speed}, and ${heart}. ${end}`.trim() };
  }
  // Minutes in the easy heart rate zones 1 and 2, and the rest of the run. Null when it was not measured.
  const easy = (a) => {
    if (a.kind !== 'run' || !beats(a) || a.easyMin == null) return null;
    const low = Math.min(+a.min, Math.round(a.easyMin));
    return { low, high: Math.max(0, a.min - low) };
  };

  const FEEL = [
    [3, 'Easy'],
    [5, 'Steady'],
    [7, 'Hard'],
    [9, 'Very hard'],
  ];
  const feel = (n) => FEEL.reduce((b, f) => (Math.abs(f[0] - n) < Math.abs(b[0] - n) ? f : b))[0];
  // Saves how hard a training felt. Used here and by the line at the top of the page.
  const rate = (k, n, told = 'Saved how it felt.') =>
    act(() => save((mine.has(k) ? 'acts/' : 'app/garmin/acts/') + k, { effort: n }, 'update'), told);
  const fig = (n, unit, name) =>
    `<div><p>${name}</p><div class="num">${E(n)}<small> ${unit}</small></div></div>`;
  const split = (z) => {
    const part = (k, n, name) =>
      n ? `<div class="${k}" style="flex-grow:${n}"><b>${n} min</b>${name}</div>` : '';
    return `<h3>Heart rate during the run</h3><div class="split">${part('low', z.low, 'Easy')}${part('high', z.high, 'Above easy')}</div>`;
  };
  function table(a, id, before) {
    const row = ([k, b]) =>
      `<tr${k === id ? ' class="on"' : ''}><td>${E(fd(b.date))}</td><td>${(+b.km).toFixed(1)} km</td><td><b>${pace(per(b))}</b></td><td>${beats(b) || '–'}</td></tr>`;
    return `<table><thead><tr><th scope="col">Run</th><th scope="col">Distance</th><th scope="col">Per km</th><th scope="col">Heart rate</th></tr></thead><tbody>${[[id, a], ...before].map(row).join('')}</tbody></table>`;
  }
  function lifts(p, pid) {
    const s = Array.isArray(p?.sets) ? p.sets : [];
    return (
      (s.length
        ? `<h3>Your sets</h3><ul class="sets">${s
            .map(
              (x) =>
                `<li><b>${E(x.n)}</b><span>${x.kg ? E(x.kg) + ' kg, ' : ''}${E((x.reps || []).map((r) => r ?? '✓').join(', '))}</span></li>`,
            )
            .join('')}</ul>`
        : '') + (p ? Gym.button(pid, p) : '')
    );
  }

  const box = document.createElement('dialog');
  box.id = 'td';
  box.setAttribute('aria-labelledby', 'tdh');
  $('app').append(box);
  let id;
  function fill() {
    const a = S.acts.get(id);
    if (!a) return false;
    const [pid, p] = planOf(S.plan, id),
      before = similar(S.plan, S.acts, id),
      z = easy(a),
      cmp = compare(a, before),
      note = (a.note || '').replace(/heart rate is an estimate\.?\s*/i, ''),
      F = [
        +a.km && fig((+a.km).toFixed(1), 'km', 'Distance'),
        fig(
          ...(a.min < 60
            ? [Math.round(a.min), 'min']
            : [Math.floor(a.min / 60) + ':' + pad(Math.round(a.min % 60)), 'h']),
          'Time',
        ),
        per(a) && fig(pace(per(a)), 'per km', 'Average pace'),
        beats(a) && fig(beats(a), 'bpm', 'Average heart rate'),
        beats(a) && +a.max && a.kind !== 'run' && fig(a.max, 'bpm', 'Highest heart rate'),
      ].filter(Boolean),
      // Only an easy session in the plan can be run too fast. Without a plan the numbers speak for themselves.
      slow = z && p && !p.hard && z.high > z.low;
    box.innerHTML =
      `<h2 id="tdh" tabindex="-1" autofocus>${E(p?.title || a.name)}</h2><p class="dim">${E(fd(a.date, { weekday: 'long', day: 'numeric', month: 'long' }))}${a.time ? ' at ' + E(a.time) : ''}</p>` +
      `<div class="tf">${F.join('')}</div>` +
      (estimated(a)
        ? '<p class="dim small">The heart rate of this run is only an estimate, so it is left out here.</p>'
        : '') +
      (z ? split(z) : '') +
      (slow
        ? '<p>The plan asked for an easy run. Start the next one slower, and walk for a minute when your heart rate climbs.</p>'
        : '') +
      (a.kind === 'run' && before.length
        ? `<h3>Runs of about this length</h3>${cmp.text ? `<p>${E(cmp.text)}</p>` : ''}${table(a, id, before)}`
        : '') +
      (a.kind === 'gym' && before.length >= 3
        ? `<p>Your ${before.length} gym sessions before this one took about ${E(hm(median(before.map(([, b]) => +b.min))))}.</p>`
        : '') +
      (a.kind === 'gym' ? lifts(p, pid) : '') +
      (note ? `<h3>Your note</h3><p>${E(note)}</p>` : '') +
      `<h3 id="feel">How hard did it feel?</h3><div class="feel" role="group" aria-labelledby="feel">${FEEL.map(([n, t]) => `<button type="button" data-feel="${n}" aria-pressed="${!!a.effort && feel(+a.effort) === n}">${t}</button>`).join('')}</div>` +
      (p?.steps?.length
        ? `<details><summary>What was planned</summary><ol>${p.steps.map((s) => `<li>${E(s)}</li>`).join('')}</ol></details>`
        : '') +
      '<div class="btns"><button type="button" data-close>Close</button></div>';
    return true;
  }
  function open(k) {
    id = k;
    if (!fill()) return;
    box.showModal();
    box.scrollTop = 0;
  }
  let busy;
  box.addEventListener('click', async (e) => {
    const n = +e.target.closest('[data-feel]')?.dataset.feel,
      a = S.acts.get(id);
    if (e.target.closest('[data-sets]')) box.close();
    if (!n || busy || !a) return;
    busy = true;
    const at = id,
      press = (v) =>
        box
          .querySelectorAll('[data-feel]')
          .forEach((b) => b.setAttribute('aria-pressed', !!v && feel(+v) === +b.dataset.feel));
    press(n);
    const ok = await rate(at, n);
    if (!ok && id === at) press(a.effort);
    busy = false;
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b) open(b.dataset.act);
  });
  return { open, similar, compare, easy, mixed, planOf, rate, FEEL };
})();
