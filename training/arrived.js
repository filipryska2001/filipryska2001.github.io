// One calm line above the next training when a training has come in from Garmin: how did it feel?
// There is no list of what you have seen. The effort itself is the mark: it is in data.json, so an answer on the phone
// also clears the line on the computer, and asking costs no save. "Not now" stays on the device, because it is not
// worth a save. The other device may then ask once more, and after two days nobody asks.
const Arrived = (() => {
  const KEY = 'training-notnow',
    DAYS = 2,
    WHAT = { run: 'run', gym: 'gym session', football: 'football', bike: 'bike ride' },
    long = (min) => (min < 60 ? `${Math.round(min)} minutes` : hm(min)),
    when = (a) => a.date + (a.time || '');
  // The newest training from Garmin, when it is at most two days old and has no effort yet. Older ones never queue up.
  function latest(acts, now, no) {
    const [id, a] =
      [...acts].filter(([, x]) => x.src === 'garmin').sort((x, y) => (when(x[1]) < when(y[1]) ? 1 : -1))[0] ||
      [];
    return id && !a.effort && id !== no && a.date <= now && gap(a.date, now) <= DAYS ? id : '';
  }
  function line(a, now) {
    const day =
        a.date === now
          ? ''
          : a.date === add(now, -1)
            ? ' from yesterday'
            : ` from ${fd(a.date, { weekday: 'long' })}`,
      km = a.kind !== 'gym' && +a.km > 0 ? `${(+a.km).toFixed(1)} km in ` : '';
    return `Your ${WHAT[a.kind] || 'training'}${day} came in: ${km}${long(+a.min)}.`;
  }
  // One useful sentence after the answer, only from what was measured or planned. Often there is none, and that is fine.
  function useful(plan, acts, id, now) {
    const a = acts.get(id),
      p = Detail.planOf(plan, id)[1],
      tired = +a.effort >= 7,
      after = [...plan.values()].find((q) => q.status === 'planned' && q.hard && q.date === add(a.date, 1));
    if (tired && a.kind !== 'gym' && after && after.date >= now)
      return `${after.title} is ${wd(after.date, now)}, and that makes two hard days in a row. You can move it to another day.`;
    if (a.kind !== 'run') return '';
    const z = Detail.easy(a),
      share = z && z.low / a.min,
      minutes = z && `${z.low} of ${Math.round(a.min)} minutes`;
    if (p && !p.hard && z) {
      if (share < 0.5)
        return `Your heart rate was easy for ${minutes}. Start the next easy run a little slower.`;
      if (share < 0.75) return `Your heart rate was easy for ${minutes}. A slower start would bring that up.`;
      return tired
        ? `Your heart rate stayed easy for ${minutes}, even though it felt hard.`
        : `It really was an easy run: your heart rate was easy for ${minutes}.`;
    }
    if (p?.hard && z && a.hardMin >= HARD_MIN)
      return `You spent ${Math.round(a.hardMin)} minutes in your two highest heart rate zones, and that is what this session is for.`;
    return p?.hard ? '' : Detail.compare(a, Detail.similar(plan, acts, id)).text;
  }

  const box = $('came');
  let told = '',
    busy = 0,
    html = '',
    no = '';
  try {
    no = localStorage.getItem(KEY) || '';
  } catch {}
  // What to say about the training you just answered: a sentence, or the way to your sets.
  function answer() {
    const a = S.acts.get(told),
      [pid, p] = Detail.planOf(S.plan, told),
      sets = a?.kind === 'gym' && p && !p.sets?.length ? Gym.button(pid, p) : '',
      text = !a?.effort
        ? ''
        : sets
          ? 'Add your sets while you still remember them.'
          : (p?.sets?.length && Gym.news(pid)) || useful(S.plan, S.acts, told, today());
    return { text, sets };
  }
  function draw() {
    const id = latest(S.acts, today(), no),
      a = S.acts.get(id),
      { text, sets } = told && !busy ? answer() : {};
    let now = '';
    if (text)
      now = `<p role="status" tabindex="-1"><b>Saved.</b> ${E(text)}</p><div class="cbtns">${sets}<button type="button" data-no>${sets ? 'Not now' : 'OK'}</button></div>`;
    else if (a)
      now = `<div class="cline"><button type="button" class="copen" data-act="${E(id)}">${E(line(a, today()))} <span>See it</span></button></div><div class="cask"><p id="cfeel">How did it feel?</p><button type="button" data-no>Not now</button></div><div class="feel" role="group" aria-labelledby="cfeel">${Detail.FEEL.map(([n, t]) => `<button type="button" data-came="${n}" aria-pressed="${busy === n}">${t}</button>`).join('')}</div>`;
    box.hidden = !now;
    if (now !== html) box.innerHTML = html = now;
  }
  box.addEventListener('click', async (e) => {
    const n = +e.target.closest('[data-came]')?.dataset.came;
    if (e.target.closest('[data-no]')) {
      if (told) told = '';
      else {
        no = latest(S.acts, today(), no);
        try {
          localStorage.setItem(KEY, no);
        } catch {}
      }
      draw();
      return $('nopen').focus({ preventScroll: true });
    }
    if (!n || busy) return;
    told = latest(S.acts, today(), no);
    busy = n;
    draw();
    const ok = await Detail.rate(told, n, () => {
      busy = 0;
      if (!answer().text) say('Saved how it felt.');
    });
    busy = 0;
    if (!ok) told = '';
    draw();
    box.querySelector('[role="status"]')?.focus({ preventScroll: true });
  });
  return { latest, line, useful, draw };
})();
// Gyms often have no reception, so the page itself is kept for opening without it. See sw.js, also to switch it off.
if (document.querySelector('meta[name="offline"]'))
  addEventListener('load', () =>
    navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch(() => {}),
  );
