// Gym sets: reads the exercises from the plan, lets you tick off sets, and keeps the lifts table up to date.
// Saved on the plan session itself, so the Garmin activity can still mark the session as done:
// plan/<id>.sets = [{ n: name, kg: number or null, reps: [8, 8, 7], goal: reps or null, of: planned sets,
//   short: true when you chose fewer sets }]
const Gym = (() => {
  const STEP = 2.5,
    KEY = 'training-sets-';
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

  let id, ex, busy, short, others;
  const box = document.createElement('dialog');
  box.id = 'gd';
  box.setAttribute('aria-labelledby', 'gt');
  $('app').append(box);
  const keep = () => {
    try {
      sessionStorage.setItem(KEY + id, JSON.stringify(ex.map((e) => ({ n: e.n, kg: e.kg, r: e.r, short }))));
    } catch {}
  };
  const draft = () => {
    try {
      return JSON.parse(sessionStorage.getItem(KEY + id)) || [];
    } catch {
      return [];
    }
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
    $('gmore').innerHTML = more.length
      ? `<p class="gother"><b>Also in this session</b></p><ul>${more.map((s) => `<li>${E(s)}</li>`).join('')}</ul>`
      : '';
  }
  function open(pid) {
    const p = S.plan.get(pid);
    if (!p) return;
    id = pid;
    const d = draft(),
      saved = p.sets || [];
    ex = list(p).map((e) => {
      const s = start(e, id),
        old = saved.find((x) => key(x.n) === key(e.n)),
        mine = d.find((x) => key(x.n) === key(e.n)),
        r = mine?.r || old?.reps || [];
      return { ...e, was: s.was, old: s.old, kg: mine ? mine.kg : old ? (old.kg ?? null) : s.kg, r };
    });
    others = (p.steps || []).filter((s) => !read(s));
    short = d.length ? !!d[0].short : saved.some((x) => x.short);
    box.innerHTML = `<h2 id="gt">${E(p.title)}</h2><p class="dim">Tap a set when you have done it. Set the weight to 0 for bodyweight.</p><div id="gshort"></div>${ex.map((e, i) => `<section data-part="${i}"></section>`).join('')}<div id="gmore"></div><p class="err" role="alert"></p><div class="btns"><button type="button" class="ink" data-g="save">Save your sets</button><button type="button" data-close>Close</button></div>`;
    size();
    box.showModal();
    box.scrollTop = 0;
    awake();
  }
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
  box.addEventListener('close', () => lock?.release().catch(() => {}));
  const fresh = (i, b) => {
    const s = box.querySelector(`[data-part="${i}"]`);
    s.innerHTML = part(ex[i], i);
    s.querySelector(`[data-g="${b.g}"][data-v="${b.v}"]`)?.focus({ preventScroll: true });
    keep();
  };
  box.addEventListener('input', (e) => {
    if (!('i' in e.target.dataset)) return;
    const v = e.target.value;
    ex[e.target.dataset.i].kg = v === '' ? null : Math.min(500, Math.max(0, +v));
    keep();
  });
  box.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-g]')?.dataset;
    if (!b) return;
    if (b.g === 'save') return save_();
    if (b.g === 'short') {
      short = !short;
      size();
      $('gshort').firstChild.focus({ preventScroll: true });
      return keep();
    }
    const e = ex[b.i],
      v = +b.v;
    box.querySelector('.err').textContent = '';
    if (b.g === 'kg')
      e.kg = Math.min(500, Math.max(0, +((e.kg ?? (parseFloat(e.old?.last) || 0)) + v * STEP).toFixed(2)));
    if (b.g === 'rep') e.r[e.at] = Math.min(100, Math.max(0, e.r[e.at] == null ? 8 : e.r[e.at] + v));
    if (b.g === 'set') {
      if (e.r[v] === '') {
        e.r[v] = e.goal ?? e.was?.reps[v] ?? null;
        e.at = v;
      } else if (e.at === v) {
        e.r[v] = '';
        e.at = null;
      } else e.at = v;
    }
    fresh(b.i, b);
  });
  async function save_() {
    if (busy) return;
    const err = box.querySelector('.err'),
      p = S.plan.get(id),
      had = p?.sets || [],
      sets = ex
        .map((e) => ({
          n: e.n,
          kg: e.kg,
          reps: e.r.filter((r) => r !== ''),
          goal: e.goal,
          of: e.of,
          ...(short && e.r.length < e.of ? { short } : {}),
        }))
        .filter((e) => e.reps.length);
    err.textContent = '';
    if (!sets.length && !had.length) {
      err.textContent = 'Tap at least one set first.';
      return;
    }
    // Sets of exercises that are no longer in the plan stay as they were.
    const names = new Set(ex.map((e) => key(e.n))),
      rest = had.filter((x) => !names.has(key(x.n))),
      btn = box.querySelector('[data-g="save"]');
    busy = btn.disabled = true;
    const ok = await act(
      () => save('plan/' + id, { sets: [...sets, ...rest], setsAt: new Date().toISOString() }, 'update'),
      p.status === 'done'
        ? 'Your sets are saved.'
        : 'Your sets are saved. The session is marked done when it arrives from your watch.',
    );
    busy = btn.disabled = false;
    if (ok) {
      sessionStorage.removeItem(KEY + id);
      box.close();
    } else err.textContent = $('msg').textContent + ' Your sets are still here.';
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-sets]');
    if (b) {
      $('sd').close();
      open(b.dataset.sets);
    }
    if (e.target.closest('#lock'))
      for (const k of Object.keys(sessionStorage)) if (k.startsWith(KEY)) sessionStorage.removeItem(k);
  });
  // The button in the workout window. The day itself or later, and only when the plan lists sets.
  const button = (pid, p) =>
    p.date <= today() && p.status !== 'skipped' && list(p).length
      ? `<button class="ink" data-sets="${E(pid)}">${p.sets?.length ? 'Change your sets' : 'Log your sets'}</button>`
      : '';
  return { read, few, rows, source, button, open };
})();
