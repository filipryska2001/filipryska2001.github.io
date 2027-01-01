// Page text, dialogs, logging and login.
let told = 3; // how many plan changes are listed
function rest() {
  const s = summaryNow(),
    t = s.today || {},
    L = S.app.get('lifts') || {};
  $('lead').textContent = s.headline ? s.headline + '.' : '';
  // After you moved or dropped something, what the text says about tomorrow may be wrong, so that part goes.
  const changed = [...S.changes.values()].some(
    (c) => iso(new Date(c.at)) === today() && /^You (moved|dropped)/.test(c.text),
  );
  $('today').textContent =
    t.date !== today()
      ? ''
      : `${t.title}. ${t.text}`
          .match(/.+?(?:[.!?](?=\s|$)|$)\s*/g)
          .filter((x) => !changed || !/tomorrow/i.test(x))
          .join('')
          .trim();
  $('lnote').textContent = Gym.source(L.note);
  $('lifts').innerHTML = Gym.rows(L.rows)
    .map(
      (r) =>
        `<tr role="row"><td role="cell"><b>${E(r.n)}</b><br><span class="dim small">${r.day ? 'Gym ' + E(r.day) : ''}</span></td><td role="cell">${E(r.last)}<br><span class="dim small">${E(r.sets)}</span></td><td role="cell">${E(r.next)}</td></tr>`,
    )
    .join('');
  $('older').hidden = S.changes.size <= told;
  $('changes').innerHTML = [...S.changes.values()]
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, told)
    .map(
      (c) =>
        `<li><span class="dim">${fd(iso(new Date(c.at)))}</span><span style="grid-column:2/4">${E(c.text)}</span></li>`,
    )
    .join('');
  synced();
  const A = [...S.acts].sort((a, b) =>
    a[1].date + (a[1].time || '') < b[1].date + (b[1].time || '') ? 1 : -1,
  );
  $('list').innerHTML = A.slice(0, shown)
    .map(
      ([id, a]) =>
        `<li><span class="dim">${fd(a.date)}</span><button class="open" data-act="${E(id)}"><b>${E(named(a))}</b><span>${E(hm(+a.min))}</span><span class="dim small">${[
          a.km && (+a.km).toFixed(1) + ' km',
          a.km &&
            a.kind === 'run' &&
            ((p) => Math.floor(p / 60) + ':' + pad(p % 60) + ' per km')(Math.round((a.min * 60) / a.km)),
          a.hr && a.hr + ' bpm',
          a.effort && 'effort ' + a.effort + ' of 10',
          a.note,
        ]
          .filter(Boolean)
          .map(E)
          .join(
            ', ',
          )}</span></button>${a.src === 'you' ? `<button data-del="${E(id)}">Remove</button>` : ''}</li>`,
    )
    .join('');
  $('more').hidden = A.length <= shown;
}
// Starts a new Garmin reading and waits for it: when you open the app or come back to it after a while, and when you
// press the button.
let reading = false,
  readNote = '';
const garminRead = () => S.app.get('summary')?.updatedAt,
  // Changes when the job is done, also when Garmin did not answer.
  readMark = () => garminRead() + ' ' + S.app.get('sync')?.since,
  garminHas = () => JSON.stringify([S.app.get('garmin')?.acts, S.app.get('series')]);
async function readNow(force) {
  if (reading || document.hidden || !db?.ask || db.old() || db.trouble()) return;
  const read = Date.parse(garminRead());
  if (!force && Date.now() - read < 9e5) return;
  const was = readMark(),
    had = garminHas();
  reading = true;
  readNote = '';
  // A look by itself stays quiet until it is sure that a reading starts.
  if (force) synced();
  try {
    if (await db.ask(force, read)) {
      readNote = ' Reading it again now. This takes about half a minute.';
      synced();
      // About two minutes of waiting, not counting the time in the background.
      for (let n = 0; n < 24 && readMark() === was;) {
        await new Promise((ok) => setTimeout(ok, 5000));
        if (document.hidden) continue;
        n++;
        await db.retry();
      }
      readNote =
        readMark() === was
          ? ' The new reading takes longer than usual. It will show up here by itself.'
          : force && garminHas() === had && !S.app.get('sync')?.error
            ? ' There was nothing new. Open Garmin Connect on your phone to sync your watch.'
            : '';
    }
  } catch {
    readNote = force ? ' A new reading could not start. Try again in a minute.' : '';
  }
  reading = false;
  synced();
}
// Says when Garmin was last read, and stands out when that is too long ago or the app cannot reach GitHub.
function synced() {
  const at = new Date(S.app.get('summary')?.updatedAt ?? NaN),
    now = new Date(),
    hours = (now - at) / 36e5,
    e = db?.trouble?.(),
    // Until GitHub has answered, the page cannot know what is missing, so it does not warn yet.
    old = !!db?.old?.() && !e,
    // The job reads from about 6 to 23 in Denmark, so a gap over night is normal.
    late = !old && !reading && !(hours <= 6) && (now.getUTCHours() >= 8 || hours > 24),
    d = iso(at),
    time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
    when = d === today() ? 'today' : d === add(today(), -1) ? 'yesterday' : 'on ' + fd(d);
  let text = isNaN(at) ? 'Garmin has not been read yet.' : `Garmin was last read ${when} at ${time}.`;
  // The job says why it could not read Garmin. Older data has no such reason.
  const fault = !old && !reading && S.app.get('sync')?.error;
  if (fault === 'key')
    text += ' Garmin refused the key, so new trainings do not come in. Make a new key and save it on GitHub.';
  else if (fault === 'away') text += ' Garmin does not answer right now. The app tries again in an hour.';
  else if (late) text += ' New trainings may be missing.';
  text += readNote;
  const ends = Store.ends(),
    left = ends ? gap(today(), iso(ends)) : NaN;
  if (left >= 0 && left <= 28)
    text += ` Your GitHub access key ends around ${fd(iso(ends), { day: 'numeric', month: 'long' })}. Before then, log out and choose Set up again.`;
  if (e)
    text =
      e.status === 401
        ? 'Your access key has expired. Log out and choose Set up again.'
        : 'The app cannot reach your data right now, so this may be old. ' + text;
  if (old && performance.now() - opened > 1500) text = 'This is from last time. Checking for newer data.';
  $('reread').hidden = old || !!e || fault === 'key' || !db?.ask;
  $('reread').disabled = reading;
  $('upd').textContent = text + ' ';
  $('upd').className = late || e || fault ? 'late' : '';
  if ((late || fault) && !e) {
    const a = document.createElement('a');
    Object.assign(a, {
      href: fault === 'key' ? Store.secrets : Store.jobs,
      target: '_blank',
      rel: 'noopener',
      textContent: fault === 'key' ? 'Save a new key' : 'See the Garmin job',
    });
    $('upd').append(a);
  }
  if (e && e.status !== 401) {
    const b = document.createElement('button');
    b.textContent = 'Try again';
    b.onclick = async () => {
      b.disabled = true;
      await db.retry();
      synced();
    };
    $('upd').append(b);
  }
}
let opened = 0,
  looked = false;
function draw() {
  // One part with odd data must not take the rest of the page down.
  for (const part of [
    Arrived.draw,
    Gym.tidy,
    next,
    Advice.draw,
    Body.draw,
    Ready.draw,
    showMissed,
    lanes,
    goal,
    figs,
    bars,
    vo2,
    nights,
    rest,
  ])
    try {
      part();
    } catch (e) {
      setTimeout(() => {
        throw e;
      });
    }
}
// Two weeks of day buttons, with a way to earlier and later ones.
function dayPages(id, from) {
  const t = today(),
    p = S.plan.get(id),
    turn = (to, name, path) =>
      `<button data-turn="${to}" data-id="${E(id)}" aria-label="${name}"${to === from ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg></button>`,
    back = add(from, -14) > t ? add(from, -14) : t;
  return (
    `<div class="turn"><p class="label" id="mvl">Move it to another day <small>${fd(from)} to ${fd(add(from, 13))}</small></p>` +
    turn(back, 'Earlier days', 'M15 5l-7 7 7 7') +
    turn(add(from, 14), 'Later days', 'M9 5l7 7-7 7') +
    `</div><div class="days" role="group" aria-labelledby="mvl">${dayButtons(id, p, from, 14)}</div>`
  );
}
function openS(id) {
  const p = S.plan.get(id);
  if (!p) return;
  if (p.status === 'done' && S.acts.has(p.doneBy)) return Detail.open(p.doneBy);
  const s = state(p),
    t = today(),
    live = s === 'planned' || s === 'missed',
    h = s === 'planned' && clash(S.plan, S.acts, id, p.date, t),
    // Two rows of days, from the Monday of its week or from today.
    from = mon(p.date) > t ? mon(p.date) : t,
    sets = Gym.button(id, p),
    html = [
      `<h2>${E(p.title)}</h2><p class="dim">${fd(p.date, { weekday: 'long', day: 'numeric', month: 'long' })}, about ${E(hm(+p.min))}</p>`,
      `<ol>${(p.steps || []).map((x) => `<li>${E(x)}</li>`).join('')}</ol><p>${E(reason(id))}</p>`,
      h && `<p class="tipline">${E(h)}</p>`,
      p.garminName &&
        `<p class="dim small">${p.garmin === 'synced' ? 'In your Garmin calendar as' : `Goes to your Garmin calendar ${nextSync()}, if your computer is on with Claude open. Workout:`} ${E(p.garminName)}</p>`,
      live && `<div id="mvd">${dayPages(id, from)}</div>`,
      live &&
        p.date === t &&
        '<p class="dim small">If you wear your watch, this is marked as done for you within the hour.</p>',
      `<div class="btns">${sets}`,
      live && p.date <= t && `<button${sets ? '' : ' class="ink"'} data-done="${E(id)}">I did this</button>`,
      live && `<button data-skip="${E(id)}">Drop it</button>`,
      s === 'skipped' && `<button class="ink" data-back="${E(id)}">Put it back</button>`,
      '<button data-close>Close</button></div>',
    ];
  $('sbody').innerHTML = html.filter(Boolean).join('');
  $('sd').showModal();
  $('sd').scrollTop = 0;
}
const oops = (e) =>
  e.message === 'newer'
    ? 'Newer trainings came in just now, so nothing was changed. Look at it and try again if you still need to.'
    : ['changed', 'again'].includes(e.message)
      ? 'This training has changed in the meantime, for example because new data came in from Garmin. Look at it and try again if you still need to.'
      : e.message === 'broken'
        ? 'That did not save, because data.json on GitHub is damaged. Go back to its last good version there.'
        : e.status === 401 || e.status === 403
          ? 'GitHub refused the save. Your access key may have expired, so log out and set up again.'
          : e.status === 429
            ? 'GitHub got too many requests from this app. Try again in an hour.'
            : 'That did not save. Check your connection and try again.';
// One save at a time, so two quick taps cannot lose each other.
let line = Promise.resolve();
const act = (f, ok) => {
  const seen = db.era();
  return (line = line.then(async () => {
    try {
      // You may have tapped while the page still showed the data from last time. Then GitHub answers first, and
      // the tap only counts when the trainings are still the ones you saw.
      if (db.old()) say('Checking for newer data, then this is saved.');
      if (!(await db.settled(seen))) throw new Error('newer');
      for (let n = 0; ; n++)
        try {
          await f();
          await db.commit();
          break;
        } catch (e) {
          // The day changed on GitHub since it was on the screen. The page has the new one now, so once more from there.
          if (e.message !== 'again' || n > 2) throw e;
          db.drop();
        }
      typeof ok === 'function' ? ok() : say(ok);
      return true;
    } catch (e) {
      db.drop();
      say(oops(e));
      return false;
    }
  }));
};
const eff = () =>
  ($('efft').textContent =
    $('f-eff').value +
    ' of 10, ' +
    [
      '',
      'very easy',
      'very easy',
      'easy',
      'easy',
      'steady',
      'a bit hard',
      'hard',
      'hard',
      'very hard',
      'as hard as you can',
    ][$('f-eff').value]);
// Kilometres only for trainings that have them.
const fields = () => {
  const k = $('f-kind').value;
  $('f-kml').hidden = k === 'gym' || k === 'football';
  $('f-notel').textContent = k === 'gym' ? 'Weights, or how it felt' : 'How it felt';
};
// The session whose "I did this" was tapped, so the log finishes that one.
let filled = false,
  want = '';
function openL(p, id = '') {
  want = id;
  // What you typed stays when you close the form, but not what came from a planned session.
  if (p || filled) $('lf').reset();
  filled = !!p;
  if (p) {
    $('f-kind').value = p.kind;
    $('f-min').value = p.min;
    $('f-eff').value = p.hard ? 8 : p.kind === 'gym' ? 6 : 4;
  }
  $('f-date').value = p && p.date <= today() ? p.date : today();
  eff();
  fields();
  $('ld').showModal();
}
$('f-eff').oninput = eff;
$('f-kind').onchange = fields;
$('log').onclick = () => openL();
$('more').onclick = () => {
  shown += 20;
  rest();
};
$('cmore').onclick = (e) => {
  const all = document.querySelector('.coach').classList.toggle('all');
  e.target.textContent = all ? 'Show less' : 'Show more';
  e.target.setAttribute('aria-expanded', all);
};
$('older').onclick = () => {
  told += 10;
  rest();
};
let busy = false;
$('lf').onsubmit = async (e) => {
  e.preventDefault();
  if (busy) return;
  busy = true;
  const id = 'you-' + Date.now(),
    kind = $('f-kind').value,
    a = {
      date: $('f-date').value,
      kind,
      name: NAME[kind],
      min: +$('f-min').value,
      km: ($('f-kml').hidden ? 0 : +$('f-km').value) || null,
      effort: +$('f-eff').value,
      note: $('f-note').value.trim(),
      src: 'you',
      loggedAt: new Date().toISOString(),
    };
  let asked,
    same,
    ch = [];
  // Runs again when Garmin brought something in at the same moment, so the training is never counted twice.
  const put = async () => {
    const twin = [...S.acts]
      .filter(
        ([, x]) =>
          x.src === 'garmin' &&
          x.date === a.date &&
          x.kind === kind &&
          Math.abs(x.min - a.min) <= Math.max(15, x.min * 0.35),
      )
      // One without an effort comes first, but you may also log a training that you already gave one.
      .sort(
        ([, x], [, y]) => !!x.effort - !!y.effort || Math.abs(x.min - a.min) - Math.abs(y.min - a.min),
      )[0];
    // Already here from Garmin: add the effort and note to it instead of counting the training twice.
    if (twin && asked !== twin[0])
      same = confirm(
        `${NAME[kind]} of ${hm(+twin[1].min)} on ${fd(a.date)} already came in from Garmin. Is this the same training?`,
      );
    asked = twin?.[0];
    if (twin && same)
      return save(
        'app/garmin/acts/' + twin[0],
        {
          effort: a.effort,
          ...(a.note ? { note: [twin[1].note, a.note].filter(Boolean).join('. ') } : {}),
        },
        'update',
      );
    same = false;
    // If it is a different training, the one from Garmin must not count as this one.
    const others = new Map([...S.acts].filter(([k]) => k !== asked));
    ch = adapt(S.plan, { ...a, id }, others, today(), want);
    await save('acts/' + id, {
      ...a,
      undo: ch.map(([pid, f]) => {
        const p = S.plan.get(pid),
          o = {};
        for (const k in f) o[k] = p[k] ?? null;
        return { id: pid, was: o, now: f };
      }),
    });
    for (const [pid, f] of ch) await save('plan/' + pid, f, 'update');
    await note(
      ch.length ? ch.map((c) => c[2]).join(' ') : `${a.name} logged. The rest of the plan stays as it is.`,
    );
  };
  if (
    await act(put, () =>
      say(
        same
          ? 'Your effort and note are added to the training from Garmin.'
          : ch.length
            ? ch.map((c) => c[2]).join(' ')
            : 'Saved. Your plan stays as it is.',
      ),
    )
  ) {
    $('ld').close();
    $('lf').reset();
  }
  busy = false;
};
document.addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if ('close' in d) b.closest('dialog').close();
  if (d.s) openS(d.s);
  if (d.turn) {
    const name = b.getAttribute('aria-label');
    $('mvd').innerHTML = dayPages(d.id, d.turn);
    // The focus stays on the arrow, or goes to the other one when there is nothing earlier.
    const on = [...$('mvd').querySelectorAll('[data-turn]:enabled')];
    (on.find((x) => x.getAttribute('aria-label') === name) || on[0]).focus();
  }
  if (d.day) {
    $('sd').close();
    move(d.id, d.day);
  }
  if (d.done) {
    $('sd').close();
    openL(S.plan.get(d.done), d.done);
  }
  if (d.skip) {
    $('sd').close();
    drop(d.skip);
  }
  if (d.back) {
    $('sd').close();
    act(async () => {
      if (S.plan.get(d.back)?.status !== 'skipped') throw new Error('changed');
      await save('plan/' + d.back, { status: 'planned', garmin: 'pending' }, 'update');
    }, 'Back in the plan.');
  }
  if (d.del)
    act(async () => {
      if (!S.acts.has(d.del)) return;
      const undo = S.acts.get(d.del).undo || [];
      for (const u of undo) {
        const q = S.plan.get(u.id),
          back = { ...u.was };
        // A session that another training has finished since then stays finished, and one you changed stays changed.
        if (!q || ![undefined, null, d.del].includes(q.doneBy)) continue;
        if (['date', 'status'].some((k) => u.now && k in u.now && u.now[k] !== q[k])) continue;
        // A session that never left its day is still in Garmin, so it does not have to go there again.
        if ('garmin' in back) back.garmin = 'pending';
        // Garmin may have followed by now, so the old day is the one it has today.
        if (back.date) back.oldDate = moved(q, back.date).oldDate;
        else if (q.garmin === 'pending') delete back.oldDate;
        await save('plan/' + u.id, back, 'update');
      }
      await note(`You removed a logged training${undo.length ? ', so its plan changes were undone' : ''}.`);
      await db.doc('acts/' + d.del).delete();
    }, 'Removed.');
});
// A message shown over a dialog goes back to its own place when the dialog closes.
document.addEventListener(
  'close',
  (e) => {
    $('msg').classList.remove('top');
    if (e.target.contains($('msg'))) $('app').append($('msg'));
  },
  true,
);
// A tap beside the workout window closes it.
$('sd').onclick = (e) => {
  const r = $('sd').getBoundingClientRect();
  if (
    e.target === $('sd') &&
    (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)
  )
    $('sd').close();
};
const ro = new ResizeObserver(vo2);
ro.observe($('vo2'));
lanes();
function start(store) {
  db = store;
  $('app').hidden = false;
  $('gate').hidden = true;
  opened = performance.now();
  if (store.old()) setTimeout(synced, 1600);
  let era = store.era();
  store.onData(
    (d, same) => {
      if (same) return synced();
      // A window that was opened on the data from last time may be wrong now. The form to log a training is fine.
      if (era !== store.era()) {
        era = store.era();
        const open = document.querySelectorAll('dialog[open]:not(#ld)');
        for (const w of open) w.close();
        if (open.length)
          say('Newer trainings came in just now, so this window closed. You can open it again.');
      }
      for (const c of ['app', 'plan', 'acts', 'changes']) S[c] = new Map(Object.entries(d[c] || {}));
      // Leave out entries the page cannot show. They stay in the file.
      const good = (m, f) => new Map([...m].filter(([, x]) => x && typeof x === 'object' && f(x))),
        dated = (x) => /^\d{4}-\d\d-\d\d$/.test(x.date);
      S.plan = good(S.plan, dated);
      S.changes = good(S.changes, (x) => x.at);
      mine = good(S.acts, dated);
      S.acts = new Map([...good(Object.entries(S.app.get('garmin')?.acts || {}), dated), ...mine]);
      $('main').hidden = !S.app.size;
      if (!S.app.size) $('nsub').textContent = 'There is no training data here yet.';
      // Drawn right here and not in the next frame: a page in the background gets no frames, and then it would say
      // that it is loading until you look at it.
      draw();
      // The first data from GitHub, after the copy from last time.
      if (!looked && !db.old()) {
        looked = true;
        readNow();
      }
    },
    () => location.reload(),
  );
  document.documentElement.classList.remove('in');
}
let day = today();
setInterval(() => {
  if (today() !== day) {
    day = today();
    Calendar.home();
    draw();
  } else if (!$('app').hidden) synced();
}, 60000);

// Login. The GitHub access key is kept encrypted with the password; nothing personal is in this app's code.
const show = (id) => {
  document.documentElement.classList.remove('in');
  $('nojs').hidden = true;
  for (const f of ['login', 'setup', 'sorry']) $(f).hidden = f !== id;
  $('gate').hidden = false;
  $('app').hidden = true;
  $('again').hidden = !Store.known();
  $('joined').hidden = !Store.joining();
  // On an iPhone the app on the home screen keeps its own login, apart from Safari.
  $('forhome').hidden = !Store.joining() || navigator.standalone !== false;
  if (Store.joining() && matchMedia('(pointer: coarse)').matches) $('stay').checked = true;
  // A phone without a login most likely gets it from the computer, so there the link comes first.
  const first = !Store.known() && matchMedia('(pointer: coarse)').matches ? 'jlink' : 'tok';
  $({ login: 'pw', setup: first, sorry: 'retry' }[id]).focus({ preventScroll: first === 'jlink' });
};
// GitHub wants a different name for every key, so the name carries the time.
$('mk').href =
  'https://github.com/settings/personal-access-tokens/new?name=' +
  encodeURIComponent('Training dashboard ' + iso(new Date()) + ' ' + new Date().toTimeString().slice(0, 5)) +
  '&description=Lets+my+training+dashboard+read+and+save+my+data&target_name=' +
  Store.owner +
  '&expires_in=366&contents=write';
// Opens with the data from last time when this device has it, and otherwise waits for GitHub.
const begin = async (t) => {
  const st = Store.open(t),
    slow = setTimeout(() => ($('nsub').textContent = 'GitHub is slow to answer. Still trying.'), 5000);
  try {
    if (!(await st.peek())) await st.load();
  } finally {
    clearTimeout(slow);
    $('nsub').textContent = '';
  }
  if (closing) return;
  Store.keep(t);
  start(st);
};
// Shows the empty dashboard while the data is on its way. When it does not come, this says why.
const enter = async (t, form) => {
  document.documentElement.classList.add('in');
  try {
    await begin(t);
  } catch (e) {
    if (e.status === 401) Store.leave();
    if (Store.denied(e)) {
      Store.unstay();
      show(form);
      $(form === 'login' ? 'lerr' : 'serr').textContent = why(e);
    } else sorry(e, t, form);
  }
};
// The key is fine but the data did not come, so there is no need for the password again.
let again;
function sorry(e, t, form) {
  const from = Date.now(),
    go = async () => {
      if ($('retry').disabled) return;
      clearTimeout(again);
      // After half an hour it starts over, so a page left alone asks for what it needs again.
      if (Date.now() - from > 18e5 || (Store.session() && Store.ended())) return location.reload();
      $('retry').disabled = true;
      try {
        await begin(t);
      } catch (x) {
        if (Store.denied(x)) return enter(t, form);
        $('swhy').textContent = why(x);
        again = setTimeout(go, 20000);
      }
      $('retry').disabled = false;
    };
  $('swhy').textContent = why(e);
  $('retry').onclick = go;
  again = setTimeout(go, 20000);
  show('sorry');
}
const why = (e) =>
  e.message === 'public'
    ? 'The training-data repository is public. Make it private on GitHub first, so nobody else can read your data.'
    : e.message === 'broken'
      ? 'data.json on GitHub is damaged. Nothing was changed. Go back to its last good version there.'
      : e.status === 401
        ? 'GitHub did not accept this access key. It may have expired. Set up again with a new one.'
        : e.status === 403 || e.status === 404
          ? 'This access key cannot open the training-data repository. Check that you picked that repository.'
          : e.status === 429
            ? 'GitHub got too many requests from this app. Try again in an hour.'
            : 'Could not reach GitHub. Check your connection and try again.';
const wait = (f, on) => {
  f.querySelector('.ink').disabled = on;
};
// A private window may not be able to keep it. Then you log in with the password next time.
const remember = (on, t) => (on ? Store.stay(t).catch(() => {}) : Store.unstay());
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('lerr').textContent = '';
  wait(e.target, true);
  let t;
  try {
    t = await Store.unlock($('pw').value);
  } catch (x) {
    $('lerr').textContent =
      x.name === 'OperationError'
        ? 'That password is not right.'
        : 'The key saved on this device is damaged. Choose Set up again.';
    wait(e.target, false);
    return;
  }
  $('pw').value = '';
  await remember($('stay').checked, t);
  await enter(t, 'login');
  wait(e.target, false);
};
$('setup').onsubmit = async (e) => {
  e.preventDefault();
  $('serr').textContent = '';
  if ($('p1').value !== $('p2').value) {
    $('serr').textContent = 'The two passwords are different.';
    return;
  }
  wait(e.target, true);
  const t = $('tok').value.trim();
  try {
    await Store.check(t);
    await Store.lock(t, $('p1').value);
    const on = $('stay2').checked;
    e.target.reset();
    await remember(on, t);
    await enter(t, 'setup');
  } catch (x) {
    $('serr').textContent = why(x);
  }
  wait(e.target, false);
};
$('forget').onclick = () => {
  show('setup');
};
$('back').onclick = () => show('login');
// Closes this page. A save that is on its way gets the time to arrive.
let closing = false;
const quit = async () => {
  if (closing) return;
  closing = true;
  document.documentElement.classList.remove('in');
  $('app').hidden = $('sorry').hidden = true;
  $('gate').hidden = $('nojs').hidden = false;
  $('nojs').textContent = 'Logging out.';
  await Promise.race([line, new Promise((ok) => setTimeout(ok, 15000))]);
  location.reload();
};
const watch = () => {
  if ($('app').hidden || document.hidden) return;
  if (Store.ended()) quit();
};
$('lock').onclick = $('bye').onclick = () => {
  Store.leaveAll();
  Store.leave();
  quit();
};
// Hidden tabs hear of it here at once, and tabs that were asleep when they come back.
addEventListener('storage', (e) => {
  if ($('app').hidden) {
    // Still opening, or waiting to try again.
    if (e.key === 'training-out' && (!$('sorry').hidden || document.documentElement.className)) quit();
  } else if (Store.ended()) quit();
});
addEventListener('online', () => !$('sorry').hidden && $('retry').click());
document.addEventListener('visibilitychange', watch);
document.addEventListener('visibilitychange', () => setTimeout(readNow, 3000));
$('reread').onclick = () => readNow(true);
addEventListener('pageshow', watch);
setInterval(watch, 60000);
for (const e of ['pointerdown', 'keydown'])
  document.addEventListener(
    e,
    () => {
      watch();
      if (!closing && !$('app').hidden) Store.seen();
    },
    true,
  );
Body.start();
(async () => {
  // An open tab that was logged out stays logged out. A new tab or a restarted browser may come back by itself.
  const t = Store.session() || (await Store.back()),
    end = Store.session() && Store.ended(),
    form = Store.known() ? 'login' : 'setup';
  if (t && !end && !Store.joining()) return enter(t, form);
  if (end) {
    Store.leave();
    Store.wipe();
    // Sets that were not saved yet stay after a long break, but not after logging out.
    if (end === 'out')
      for (const k of Object.keys(sessionStorage))
        if (k.startsWith('training-')) sessionStorage.removeItem(k);
  }
  show(form);
  if (Store.halfLink()) $(form === 'login' ? 'lerr' : 'serr').textContent = Phone.half;
  if (end === 'idle' && form === 'login')
    $('lerr').textContent = 'You were logged out because this page was not used for a day and a half.';
})();
