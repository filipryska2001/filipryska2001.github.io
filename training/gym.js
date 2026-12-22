// Gym sets: reads the exercises from the plan, lets you tick off sets, and keeps the lifts table up to date.
// Saved on the plan session itself, so the Garmin activity can still mark the session as done:
// plan/<id>.sets = [{ n: name, kg: number or null, reps: [8, 8, 7], goal: reps or null, of: planned sets,
//   short: true when you chose fewer sets }]
const Gym = (() => {
  const STEP = 2.5,
    BAR = 20, // an empty barbell
    // A phone may close the page when it locks, and then sessionStorage is gone. So ticks wait in localStorage until
    // they are on GitHub: { at: last change, open: true while the sets are open, send: true after a tap on Save, ... }
    KEY = 'training-sets-',
    LATE = 3 * 36e5;
  const key = (n) => String(n).trim().toLowerCase(),
    kilo = (n) => (n === 0 ? 'Bodyweight' : +(+n).toFixed(2) + ' kg'),
    count = (r) => r.map((x) => x ?? '✓').join(', ');
  // "Bench press 3 × 8, rest 2 min" becomes { n, of, goal, more }. Steps without sets give null.
  function read(step) {
    const m = String(step).match(/^(\D+?)\s+(\d{1,2})\s*(?:[×x]\s*(\d{1,3})|sets?)(?!\d)(.*)$/i);
    if (!m || +m[2] < 1 || +m[2] > 10 || /^\s*(s|sec|seconds?|min|minutes?|m|km)\b/i.test(m[4])) return null;
    return {
      n: m[1],
      of: +m[2],
      goal: m[3] ? +m[3] : null,
      more: m[4]
        .replace(/^\s*(?:-|–|to)\s*(\d+)/, 'Up to $1 reps')
        .replace(/^[\s,.]+/, '')
        .replace(/^./, (c) => c.toUpperCase()),
    };
  }
  // "Rest 2 min" or "rest 90 sec" in the plan, in seconds. Of "rest 2-3 min" the first counts. Without it: 0.
  function pause(text) {
    const m = String(text).match(/\brest (\d+(?:\.\d+)?)(?: ?(?:-|–|to) ?\d+)? ?(min|sec|s\b)/i),
      s = m ? Math.round(m[1] * (/^m/i.test(m[2]) ? 60 : 1)) : 0;
    return s <= 600 ? s : 0;
  }
  const list = (p) => (p.kind === 'gym' ? (p.steps || []).map(read).filter(Boolean) : []);
  // Every logged lift, newest first, for one exercise or for all of them.
  const past = (n, skip) =>
    [...S.plan]
      .filter(([id, p]) => id !== skip && Array.isArray(p.sets))
      .flatMap(([, p]) => p.sets.filter((x) => !n || key(x.n) === key(n)).map((x) => ({ ...x, p })))
      .sort((a, b) => (a.p.date < b.p.date ? 1 : -1));
  // Short on time: the same weights with fewer sets, two per exercise and about eight in all. With some five minutes
  // to warm up and two and a half per set that is about 25 minutes. Strength holds with little volume as long as the
  // weight stays: Spiering 2021, https://pubmed.ncbi.nlm.nih.gov/33629972
  const few = (of) => of.map((n, i) => Math.min(n, i < 8 - of.length ? 2 : 1));
  const full = (x) => !!x.goal && x.reps.length >= x.of && x.reps.every((r) => r >= x.goal);
  function advice(x) {
    if (x.kg == null) return 'Note the weight next time';
    if (!x.goal) return x.kg ? 'Same weight' : 'Same again';
    // Fewer sets on purpose are no reason to aim for more next time.
    if (x.short && x.reps.every((r) => r >= x.goal))
      return `${x.kg ? 'Same weight' : 'Same again'}, ${x.of} × ${x.goal}`;
    if (!full(x)) return `${x.kg ? 'Same weight' : 'Same again'}, aim for ${x.of} × ${x.goal}`;
    return x.kg ? `${kilo(x.kg + STEP)} × ${x.goal}` : `${x.of} × ${x.goal + 1}`;
  }
  // The rows of the lifts table: what you logged here replaces the older row with the same name.
  function rows(old = []) {
    const seen = new Set(),
      out = old.map((r) => ({ ...r }));
    for (const x of past()) {
      if (seen.has(key(x.n))) continue;
      seen.add(key(x.n));
      const i = out.findIndex((r) => key(r.n) === key(x.n));
      if (i >= 0 && out[i].date > x.p.date) continue;
      const before = past(x.n).find((y) => y.p.date < x.p.date && y.kg != null),
        diff = before && x.kg != null ? +(x.kg - before.kg).toFixed(2) : 0,
        row = {
          n: x.n,
          day: (x.p.title.match(/^Gym (\S+)$/) || [])[1] || out[i]?.day || '',
          last: x.kg == null ? 'No weight noted' : kilo(x.kg),
          sets: `${count(x.reps)} on ${fd(x.p.date)}${x.short ? ', short session' : ''}${diff > 0 ? `, up ${diff} kg` : ''}`,
          next: advice(x),
        };
      if (i >= 0) out[i] = row;
      else out.push(row);
    }
    return out;
  }
  const source = (text) => {
    const x = past()[0];
    return x ? `Lifts with a date are the sets you logged here, last on ${fd(x.p.date)}.` : text || '';
  };
  // A starting weight, only when the plan or your own log gives a clear one.
  function start(e, id) {
    const x = past(e.n, id)[0];
    if (x) return { kg: x.kg == null ? null : full(x) && x.kg ? x.kg + STEP : x.kg, was: x };
    const r = (S.app.get('lifts')?.rows || []).find((o) => key(o.n) === key(e.n));
    if (!r) return { kg: null };
    const m = String(r.next).match(/(\d+(?:\.\d+)?)\s*kg/);
    return { kg: m ? +m[1] : /^bodyweight$/i.test(r.last) ? 0 : null, old: r };
  }

  let id, ex, busy, short, others, send, cur, back, rest;
  const box = document.createElement('dialog');
  box.id = 'gd';
  box.setAttribute('aria-labelledby', 'gt');
  $('app').append(box);
  const memory = {}; // for a browser without storage
  const raw = (pid) => {
    try {
      return localStorage.getItem(KEY + pid) ?? memory[pid];
    } catch {
      return memory[pid];
    }
  };
  const put = (pid, d) => {
    memory[pid] = JSON.stringify(d);
    try {
      localStorage.setItem(KEY + pid, memory[pid]);
    } catch {}
  };
  const forget = (pid) => {
    delete memory[pid];
    try {
      localStorage.removeItem(KEY + pid);
    } catch {}
  };
  const waiting = () => {
    const all = Object.keys(memory);
    try {
      all.push(
        ...Object.keys(localStorage)
          .filter((k) => k.startsWith(KEY))
          .map((k) => k.slice(KEY.length)),
      );
    } catch {}
    return [...new Set(all)];
  };
  // The ticks that are not on GitHub yet. Sets saved later, for example on the computer, win over older ticks here.
  function draft(pid) {
    try {
      const d = JSON.parse(raw(pid));
      return Array.isArray(d.ex) && !(new Date(S.plan.get(pid)?.setsAt) > d.at) ? d : null;
    } catch {
      return null;
    }
  }
  const ticked = (d) => !!d?.ex.some((e) => e.r.some((r) => r !== ''));
  const keep = () => {
    put(id, {
      at: Date.now(),
      open: true,
      send,
      short,
      rest,
      ex: ex.map((e) => ({ n: e.n, kg: e.kg, r: e.r })),
    });
  };
  const word = (r) => (r == null ? 'done' : r + ' reps');
  function part(e, i) {
    const at = e.at != null && e.at in e.r && e.r[e.at] !== '' ? e.at : null,
      last = e.was
        ? `Last time ${e.was.kg == null ? '' : kilo(e.was.kg).toLowerCase() + ', '}${count(e.was.reps)}`
        : e.old
          ? `Last time ${String(e.old.last).toLowerCase()}, ${e.old.sets}`
          : '';
    return `<h3>${E(e.n)} <span>${short ? e.r.length : e.of} ${e.goal ? '× ' + e.goal : 'sets'}</span></h3><p class="dim small">${E([e.more, last].filter(Boolean).join('. '))}</p>
      <div class="gkg"><button type="button" data-g="kg" data-i="${i}" data-v="-1" aria-label="Less weight for ${E(e.n)}">−</button><label><input type="number" inputmode="decimal" min="0" max="500" step="any" data-i="${i}" value="${E(e.kg)}" aria-label="Weight in kg for ${E(e.n)}, 0 is bodyweight" />kg</label><button type="button" data-g="kg" data-i="${i}" data-v="1" aria-label="More weight for ${E(e.n)}">+</button></div>
      <div class="gsets">${e.r.map((r, k) => `<button type="button" data-g="set" data-i="${i}" data-v="${k}" aria-pressed="${r !== ''}" class="${k === at ? 'at' : ''}" aria-label="${E(e.n)}, set ${k + 1}, ${r === '' ? 'not done' : word(r)}"><small>Set ${k + 1}</small>${r === '' ? (e.goal ?? '–') : E(r ?? '✓')}</button>`).join('')}</div>
      ${at == null ? '' : `<div class="grep"><button type="button" data-g="rep" data-i="${i}" data-v="-1" aria-label="One rep less in set ${at + 1}">−</button><span aria-live="polite">Set ${at + 1}: ${E(word(e.r[at]))}</span><button type="button" data-g="rep" data-i="${i}" data-v="1" aria-label="One rep more in set ${at + 1}">+</button></div>`}`;
  }
  // Draws the sets for the full or the short session. Sets you already did always stay.
  function size() {
    const n = few(ex.map((e) => e.of)),
      more = short ? others.filter((s) => /warm/i.test(s)) : others;
    ex.forEach((e, i) => {
      const done = e.r.findLastIndex((r) => r !== '') + 1;
      e.r = Array.from({ length: Math.max(short ? n[i] : e.of, done) }, (_, k) => (k in e.r ? e.r[k] : ''));
      box.querySelector(`[data-part="${i}"]`).innerHTML = part(e, i);
    });
    $('gshort').innerHTML =
      `<button type="button" data-g="short" aria-pressed="${short}">${short ? 'Back to the full session' : 'Short on time?'}</button><p class="dim small" aria-live="polite">${short ? 'About 25 minutes. Same weights, fewer sets. That is enough to keep your strength.' : ''}</p>`;
    bar();
    $('gmore').innerHTML = more.length
      ? `<p class="gother"><b>Also in this session</b></p><ul>${more.map((s) => `<li>${E(s)}</li>`).join('')}</ul>`
      : '';
  }
  // The exercises of a session with what is ticked here, what was saved, or a starting weight.
  function load(pid, p, d) {
    const saved = p.sets || [];
    return list(p).map((e) => {
      const s = start(e, pid),
        old = saved.find((x) => key(x.n) === key(e.n)),
        mine = d?.ex.find((x) => key(x.n) === key(e.n)),
        r = mine?.r || old?.reps || [];
      return { ...e, was: s.was, old: s.old, kg: mine ? mine.kg : old ? (old.kg ?? null) : s.kg, r: [...r] };
    });
  }
  // Where + and - begin when no weight is known: the older weight, or an empty bar for a barbell lift.
  const first = (e, v) =>
    parseFloat(e.old?.last) || (v > 0 && /barbell|squat|bench|deadlift/i.test(e.n) ? BAR - STEP : 0);
  function open(pid) {
    const p = S.plan.get(pid);
    if (!p) return;
    id = pid;
    const d = draft(pid);
    ex = load(pid, p, d);
    others = (p.steps || []).filter((s) => !read(s));
    short = d ? !!d.short : (p.sets || []).some((x) => x.short);
    send = !!d?.send;
    rest = d?.rest;
    // The exercise you are resting from, or else the last one with a set.
    cur = ex.findIndex((e) => e.n === rest?.n);
    if (cur < 0)
      cur = Math.max(
        0,
        ex.findLastIndex((e) => e.r.some((r) => r !== '')),
      );
    back = null;
    box.innerHTML = `<h2 id="gt">${E(p.title)}</h2><p class="dim">Press the blue button after each set. Tap a set to change it, and set the weight to 0 for bodyweight.</p><div id="gshort"></div>${ex.map((e, i) => `<section data-part="${i}"></section>`).join('')}<div id="gmore"></div><p class="err" role="alert"></p><div class="btns"><button type="button" data-g="save">Save your sets</button><button type="button" data-close>Close</button></div><div id="gbar"></div>`;
    size();
    box.showModal();
    box.scrollTop = 0;
    tick();
    if (d) {
      put(pid, { ...d, open: true });
      look();
    }
    awake();
  }
  // The bar at the bottom always holds the next thing to press, so your thumb can stay where it is.
  function bar(focus) {
    const free = (e) => e.r.includes(''),
      // Stay with the exercise you are on, also when you do them in another order.
      at = [...ex.keys()].map((_, k) => (cur + k) % ex.length).find((k) => free(ex[k])),
      e = ex[at],
      k = e?.r.indexOf(''),
      left = e?.r.filter((r) => r === '').length;
    cur = at ?? cur;
    $('gbar').innerHTML =
      `<div><p>${e ? `<b>${E(e.n)}</b><br><span></span>${E([e.goal && e.goal + ' reps', e.kg == null ? 'no weight yet' : kilo(e.kg).toLowerCase()].filter(Boolean).join(', '))}` : '<b>All sets are done</b>'}</p>${back ? '<button type="button" data-g="undo">Undo</button>' : ''}</div>` +
      (e
        ? `<div><button type="button" class="ink" data-g="next">Set ${k + 1} done</button>${left > 1 ? `<button type="button" data-g="all">${left === e.r.length ? `All ${left}` : `Last ${left}`} done</button>` : ''}</div>`
        : '<div><button type="button" class="ink" data-g="save">Save your sets</button></div>');
    tick();
    if (focus)
      ($('gbar').querySelector(`[data-g="${focus}"]`) || $('gbar').querySelector('.ink')).focus({
        preventScroll: true,
      });
  }
  // The rest from the plan, between two sets of the same exercise. It takes the place of "Set 2 of 4", which the blue
  // button says as well, so the bar gets no fuller. It counts from the clock, so a locked phone or a new page changes
  // nothing, and when it is over the line is simply back. You can always go on earlier.
  function tick() {
    clearTimeout(tick.t);
    const s = $('gbar').querySelector('span'),
      e = ex[cur];
    if (!s) return;
    const left = rest?.n === e.n ? Math.ceil((rest.till - Date.now()) / 1000) : 0,
      on = left > 0 && left <= pause(e.more);
    s.textContent = on
      ? `Rest ${Math.floor(left / 60)}:${pad(left % 60)}, `
      : `Set ${e.r.indexOf('') + 1} of ${e.r.length}, `;
    if (on && box.open) tick.t = setTimeout(tick, 250);
  }
  const relax = (e) => {
    const s = pause(e.more);
    rest = s && e.r.includes('') ? { n: e.n, till: Date.now() + s * 1000 } : null;
  };
  // Brings the exercise of the bar into view, and moves no more than needed, so the last one can still be corrected.
  const look = () =>
    box.querySelector(`[data-part="${cur}"]`)?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  // Keeps the screen on while the sets are open. Phones that cannot do this just carry on.
  let lock;
  async function awake() {
    try {
      const l = await navigator.wakeLock.request('screen');
      if (box.open) lock = l;
      else l.release();
    } catch {}
  }
  document.addEventListener('visibilitychange', () => !document.hidden && box.open && awake());
  box.addEventListener('close', () => {
    lock?.release().catch(() => {});
    const d = draft(id);
    if (d) put(id, { ...d, open: false });
  });
  const fresh = (i, b) => {
    const s = box.querySelector(`[data-part="${i}"]`);
    s.innerHTML = part(ex[i], i);
    s.querySelector(`[data-g="${b.g}"][data-v="${b.v}"]`)?.focus({ preventScroll: true });
    bar();
    keep();
  };
  // A tap in the weight selects it, so typing replaces it at once. Enter puts the keyboard away.
  for (const e of ['focusin', 'click'])
    box.addEventListener(e, (e) => e.target.matches('input') && e.target.select());
  box.addEventListener('keydown', (e) => e.key === 'Enter' && e.target.matches('input') && e.target.blur());
  box.addEventListener('input', (e) => {
    if (!('i' in e.target.dataset)) return;
    const v = e.target.value;
    ex[e.target.dataset.i].kg = v === '' ? null : Math.min(500, Math.max(0, +v));
    cur = +e.target.dataset.i;
    bar();
    keep();
  });
  let tapped = -1e3;
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-g]')?.dataset;
    if (!b) return;
    if (ev.target.closest('#gbar')) {
      // Wet fingers tap twice.
      if (ev.timeStamp - tapped < 350) return;
      tapped = ev.timeStamp;
    }
    if (b.g === 'save') return save_();
    if (b.g === 'undo') {
      const e = ex[back.i];
      e.r = back.r;
      e.at = null;
      cur = back.i;
      back = rest = null;
    }
    if (b.g === 'next' || b.g === 'all') {
      const e = ex[cur];
      back = { i: cur, r: [...e.r] };
      do {
        e.at = e.r.indexOf('');
        e.r[e.at] = e.goal ?? e.was?.reps[e.at] ?? null;
      } while (b.g === 'all' && e.r.includes(''));
      relax(e);
    }
    if (['undo', 'next', 'all'].includes(b.g)) {
      ex.forEach((e, i) => (box.querySelector(`[data-part="${i}"]`).innerHTML = part(e, i)));
      bar(b.g);
      look();
      return keep();
    }
    back = null;
    if (b.g === 'short') {
      short = !short;
      size();
      $('gshort').firstChild.focus({ preventScroll: true });
      return keep();
    }
    const e = ex[b.i],
      v = +b.v;
    box.querySelector('.err').textContent = '';
    cur = +b.i;
    if (b.g === 'kg') e.kg = Math.min(500, Math.max(0, +((e.kg ?? first(e, v)) + v * STEP).toFixed(2)));
    if (b.g === 'rep') e.r[e.at] = Math.min(100, Math.max(0, e.r[e.at] == null ? 8 : e.r[e.at] + v));
    if (b.g === 'set') {
      if (e.r[v] === '') {
        e.r[v] = e.goal ?? e.was?.reps[v] ?? null;
        e.at = v;
        relax(e);
      } else if (e.at === v) {
        e.r[v] = '';
        e.at = rest = null;
      } else e.at = v;
    }
    fresh(b.i, b);
  });
  // Sends the ticks of one session to GitHub. They stay here until they have arrived.
  async function send_(pid, d, quiet) {
    const p = S.plan.get(pid),
      had = p.sets || [],
      now = raw(pid),
      done = load(pid, p, d),
      sets = done
        .map((e) => ({
          n: e.n,
          kg: e.kg,
          reps: e.r.filter((r) => r !== ''),
          goal: e.goal,
          of: e.of,
          ...(d.short && e.r.length < e.of ? { short: true } : {}),
        }))
        .filter((e) => e.reps.length),
      // Sets of exercises that are no longer in the plan stay as they were.
      names = new Set(done.map((e) => key(e.n))),
      rest = had.filter((x) => !names.has(key(x.n)));
    // The time of the last tick, not of the save: the Garmin job uses it to find the session of that day.
    const ok = await act(
      () => save('plan/' + pid, { sets: [...sets, ...rest], setsAt: new Date(d.at).toISOString() }, 'update'),
      quiet
        ? `Your sets of ${p.title} are saved.`
        : p.status === 'done'
          ? 'Your sets are saved.'
          : 'Your sets are saved. The session is marked done when it arrives from your watch.',
    );
    // Ticks made while it was saving are newer, so those stay.
    const same = raw(pid) === now;
    if (ok && same) forget(pid);
    return { ok, same };
  }
  async function save_() {
    if (busy) return;
    const err = box.querySelector('.err'),
      btns = () => box.querySelectorAll('[data-g="save"]').forEach((b) => (b.disabled = busy));
    err.textContent = '';
    if (!ex.some((e) => e.r.some((r) => r !== '')) && !S.plan.get(id)?.sets?.length) {
      err.textContent = 'Tap at least one set first.';
      return;
    }
    busy = send = true;
    btns();
    keep();
    const { ok, same } = await send_(id, draft(id));
    busy = false;
    btns();
    if (ok) {
      send = false;
      if (same) box.close();
      else keep();
      return;
    }
    // Without a connection it goes by itself later. Anything else needs you.
    if (lost())
      err.textContent = `${$('msg').textContent} Your sets are still here, and they save by themselves when you are back online.`;
    else {
      send = false;
      put(id, { ...draft(id), send });
      err.textContent = $('msg').textContent + ' Your sets are still here.';
    }
    err.scrollIntoView({ block: 'center' });
  }
  const lost = () => $('msg').textContent.startsWith(oops({}));
  // Runs with every new look at the data. Opens the sets again after a reload in the gym, and saves what was left:
  // a save that did not arrive, a session the watch has finished, or ticks you forgot to save hours ago.
  let begun, resting;
  async function tidy() {
    if (!begun) {
      begun = true;
      const pid = waiting().find((k) => S.plan.has(k) && draft(k)?.open && Date.now() - draft(k).at < LATE);
      if (pid && !document.querySelector('dialog[open]')) open(pid);
    }
    if (busy || resting) return;
    for (const pid of waiting()) {
      const d = draft(pid),
        p = S.plan.get(pid),
        old = Date.now() - d?.at > LATE,
        here = box.open && id === pid;
      if (!d || (old && !here && (!p || !ticked(d)))) {
        if (!here) forget(pid);
        continue;
      }
      if (!p || !(d.send || (!here && ticked(d) && (old || (p.status === 'done' && !p.sets?.length)))))
        continue;
      busy = true;
      const { ok, same } = await send_(pid, d, true);
      busy = false;
      if (ok && here) {
        send = false;
        box.querySelector('.err').textContent = '';
        if (!same) keep();
      }
      // Try again when you come back or when there is a connection, not all the time.
      if (!ok) resting = true;
    }
  }
  const again = () => {
    if (document.hidden || !S.app.size) return;
    resting = false;
    tidy();
  };
  addEventListener('online', again);
  document.addEventListener('visibilitychange', again);
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sets]');
    if (b) {
      $('sd').close();
      open(b.dataset.sets);
    }
  });
  // Logging out saves what is ticked and leaves nothing on this device. This runs first, so logging out waits for it.
  document.addEventListener(
    'click',
    (e) => {
      if (!e.target.closest?.('#lock')) return;
      for (const pid of waiting()) {
        const d = draft(pid);
        if (S.plan.has(pid) && ticked(d)) send_(pid, d, true);
        forget(pid);
      }
    },
    true,
  );
  // The button in the workout window. The day itself or later, and only when the plan lists sets.
  // With `named` it says which session, for a place where another training stands above it.
  const button = (pid, p, named) => {
    if (!(p.date <= today() && p.status !== 'skipped' && list(p).length)) return '';
    const what = ticked(draft(pid)) ? 'Continue' : p.sets?.length ? 'Change' : 'Log';
    return `<button class="ink" data-sets="${E(pid)}">${what} ${named ? E(p.title) + ' sets' : 'your sets'}</button>`;
  };
  // One good thing about the sets of a session against the time before, or what comes next, or ''.
  function news(pid) {
    const p = S.plan.get(pid),
      sum = (x) => x.reps.reduce((t, r) => t + (+r || 0), 0),
      pairs = (p?.sets || [])
        .filter((x) => x.kg != null)
        .map((x) => [x, past(x.n, pid).find((y) => y.p.date < p.date && y.kg != null)]),
      up = pairs
        .filter(([x, y]) => y && x.kg > y.kg)
        .sort((a, b) => b[0].kg - b[1].kg - a[0].kg + a[1].kg)[0],
      more = pairs.find(([x, y]) => y && x.kg === y.kg && sum(x) > sum(y)),
      ready = pairs.find(([x]) => !x.short && full(x));
    if (up) return `${up[0].n} went up ${+(up[0].kg - up[1].kg).toFixed(2)} kg since last time.`;
    if (more)
      return `You did ${sum(more[0]) - sum(more[1])} more reps of ${more[0].n} than last time, at the same weight.`;
    return ready ? `You did every rep of ${ready[0].n}. Next time: ${advice(ready[0])}.` : '';
  }
  return { read, pause, few, rows, source, button, news, open, tidy };
})();
