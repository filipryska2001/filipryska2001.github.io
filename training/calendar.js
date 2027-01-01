// The calendar: a week or a whole month, and dragging a training to another day.
let month = today().slice(0, 7) + '-01';
const Calendar = (() => {
  const KEY = 'training-view',
    box = $('lanes');
  let view = 'week',
    // The training that is being dragged, and whether the page wanted to draw meanwhile.
    drag = null,
    late = false;
  // Dropped trainings that are still being saved, so they do not jump back in between.
  const going = new Map();
  try {
    if (localStorage.getItem(KEY) === 'month') view = 'month';
  } catch {}
  const shift = (m, n) => {
    const d = D(m);
    return iso(new Date(d.getFullYear(), d.getMonth() + n, 1));
  };
  // Every day of the weeks this month touches.
  const span = (m) => {
    const from = mon(m),
      last = add(shift(m, 1), -1);
    return [...Array(gap(from, add(mon(last), 7)))].map((_, i) => add(from, i));
  };
  const where = (p) =>
    ({
      done: 'Done',
      skipped: 'Dropped',
      missed: 'Not done',
      planned: p.garmin === 'synced' ? 'In Garmin' : p.garmin === 'later' ? '' : 'Waiting for Garmin',
    })[state(p)] || '';
  const canMove = (p) => ['planned', 'missed'].includes(state(p));
  // What is on a day: planned sessions, and trainings that were not in the plan.
  function on(d, claimed) {
    return [
      ...[...S.plan]
        .filter(([id, p]) => (going.get(id) ?? p.date) === d)
        .map(([id, p]) => ({
          key: `data-s="${E(id)}"${canMove(p) ? ' data-drag' : ''}`,
          title: p.title,
          kind: p.kind,
          // What you really did, once it is done.
          min: +(S.acts.get(p.doneBy) || p).min,
          hard: p.hard,
          s: going.has(id) ? 'planned going' : state(p),
          st: going.has(id) ? 'Saving' : where(p),
        })),
      ...[...S.acts]
        .filter(([id, a]) => a.date === d && !claimed.has(id))
        .map(([id, a]) => ({
          key: `data-act="${E(id)}"`,
          title: named(a),
          kind: a.kind,
          min: +a.min,
          s: 'done',
          st: 'Done',
        })),
    ];
  }
  const dot = (x) => `<i style="background:${col(x.kind)}"></i>`;
  const lane = (d, xs, t) =>
    `<div class="lane${d === t ? ' today' : ''}" data-date="${d}"><div class="day"><span>${d === t ? 'Today' : fd(d, { weekday: 'short' })}</span><span class="num">${D(d).getDate()}</span></div>${
      xs
        .map(
          (x) =>
            `<button class="bib ${E(x.s)}" ${x.key}><b>${E(x.title)}</b>${dot(x)}${E(hm(x.min))}<span class="st">${x.st}</span></button>`,
        )
        .join('') || '<p class="rest">Rest</p>'
    }</div>`;
  // On a phone a day is as wide as a thumb, so there the kind of training stands in for its name.
  const short = (x) =>
    x.kind === 'run' && x.hard ? 'Hard run' : { run: 'Run', gym: 'Gym', bike: 'Bike' }[x.kind] || 'Sport';
  const cell = (d, xs, t) =>
    `<div class="cell${d === t ? ' today' : d < t ? ' past' : ''}${d.slice(0, 7) === month.slice(0, 7) ? '' : ' other'}" data-date="${d}"><span class="num" aria-hidden="true">${D(d).getDate()}</span>${xs
      .map(
        (x) =>
          `<button class="chip ${E(x.s)}" style="--k:${col(x.kind)}" ${x.key} aria-label="${E(`${x.title}, ${fd(d, { weekday: 'long', day: 'numeric', month: 'long' })}, ${hm(x.min)}, ${x.st}`)}"><b class="long">${E(x.title)}</b><b class="short">${short(x)}</b><small class="long">${E(hm(x.min))}</small><small class="short">${Math.round(x.min)} min</small></button>`,
      )
      .join('')}</div>`;
  function render() {
    const t = today(),
      m = view === 'month',
      claimed = new Set([...S.plan.values()].map((p) => p.doneBy)),
      n = gap(mon(t), week) / 7,
      days = m ? span(month) : [0, 1, 2, 3, 4, 5, 6].map((i) => add(week, i));
    $('wkname').innerHTML = m
      ? `${fd(month, { month: 'long' })} <small>${month.slice(0, 4)}</small>`
      : `${n === 0 ? 'This week' : n === 1 ? 'Next week' : n === -1 ? 'Last week' : n > 0 ? `In ${n} weeks` : `${-n} weeks ago`} <small>${fd(week)} to ${fd(add(week, 6))}</small>`;
    $('now').hidden = m ? month.slice(0, 7) === t.slice(0, 7) : !n;
    $('prev').setAttribute('aria-label', m ? 'Previous month' : 'Previous week');
    $('next7').setAttribute('aria-label', m ? 'Next month' : 'Next week');
    $('vweek').setAttribute('aria-pressed', !m);
    $('vmonth').setAttribute('aria-pressed', m);
    box.className = m ? 'month' : '';
    box.innerHTML =
      (m
        ? days
            .slice(0, 7)
            .map((d) => `<span class="wday">${fd(d, { weekday: 'short' })}</span>`)
            .join('')
        : '') + days.map((d) => (m ? cell : lane)(d, on(d, claimed), t)).join('');
    $('calhint').hidden = !box.querySelector('[data-drag]');
    if (S.app.size) Review.draw(m);
  }
  function draw() {
    // A redraw would take the training out of your hand, so it waits until you let go.
    if (drag?.on) late = true;
    else render();
  }
  function go(n) {
    if (view === 'month') month = shift(month, n);
    else week = add(week, 7 * n);
    render();
  }
  function home() {
    week = mon(today());
    month = today().slice(0, 7) + '-01';
  }
  function show(v) {
    if (v === view) return;
    const t = today();
    // The other view opens on the same time.
    if (v === 'month') month = (week === mon(t) ? t : add(week, 3)).slice(0, 7) + '-01';
    else week = mon(month.slice(0, 7) === t.slice(0, 7) ? t : month);
    view = v;
    try {
      localStorage.setItem(KEY, v);
    } catch {}
    render();
  }

  // Dragging. A mouse drags at once. A finger holds for a moment first, because a quick swipe scrolls the page.
  const HOLD = 280,
    SLACK = 8,
    EDGE = 70;
  function begin(src, x, y, touch) {
    drag = { src, id: src.dataset.s, x, y, x0: x, y0: y, touch, on: false, day: '', arrow: null, moved: false };
  }
  function lift() {
    const p = S.plan.get(drag.id);
    if (!p) return finish();
    drag.on = true;
    drag.src.classList.add('held');
    const g = (drag.ghost = document.createElement('div'));
    g.className = 'ghost' + (drag.touch ? ' touch' : '');
    g.setAttribute('aria-hidden', 'true');
    g.style.setProperty('--k', col(p.kind));
    g.innerHTML = `<b>${E(p.title)}</b><small></small>`;
    document.body.append(g);
    document.documentElement.classList.add('dragging');
    aim();
    drag.frame = requestAnimationFrame(creep);
  }
  // Finds the day or the arrow under the pointer.
  function aim() {
    const { x, y, ghost } = drag,
      el = document.elementFromPoint(x, y),
      c = el?.closest('#lanes [data-date]'),
      p = S.plan.get(drag.id),
      day = c?.dataset.date || '',
      ok = day >= today() && day !== p?.date;
    ghost.style.transform = `translate(${x}px, ${y}px)`;
    // Close to the right side of the screen it hangs to the left of the pointer.
    ghost.classList.toggle('left', x > innerWidth - 170);
    for (const o of box.querySelectorAll('.over')) if (o !== c) o.classList.remove('over');
    if (ok) c.classList.add('over');
    drag.day = day;
    ghost.lastChild.textContent = !day
      ? 'Pick a day'
      : day === p?.date
        ? 'Stays here'
        : day < today()
          ? 'This day is over'
          : 'To ' + fd(day, { weekday: 'short', day: 'numeric', month: 'short' });
    // Wait on an arrow to reach another week or month.
    let a = el?.closest('#prev, #next7');
    if (a?.id === 'prev' && (view === 'month' ? month : week) <= today()) a = null;
    if (a) ghost.lastChild.textContent = a.getAttribute('aria-label');
    if (a === drag.arrow) return;
    drag.arrow?.classList.remove('over');
    clearInterval(drag.turn);
    drag.arrow = a;
    if (!a) return;
    a.classList.add('over');
    drag.turn = setInterval(() => {
      // The held training stays on the page out of sight, because a finger's events end with the element.
      drag.src.classList.add('parked');
      box.after(drag.src);
      go(a.id === 'prev' ? -1 : 1);
      box.querySelector(`[data-s="${CSS.escape(drag.id)}"]`)?.classList.add('held');
      aim();
    }, 650);
  }
  // The page scrolls when you hold a training near its top or bottom.
  function creep() {
    if (!drag?.on) return;
    const { y } = drag,
      by = y < EDGE ? y - EDGE : y > innerHeight - EDGE ? y - innerHeight + EDGE : 0;
    if (by && drag.moved) {
      scrollBy({ top: Math.max(-14, Math.min(14, by / 4)), behavior: 'instant' });
      aim();
    }
    drag.frame = requestAnimationFrame(creep);
  }
  function follow(x, y) {
    drag.x = x;
    drag.y = y;
    if (Math.hypot(x - drag.x0, y - drag.y0) > SLACK) drag.moved = true;
    if (drag.on) aim();
  }
  function finish() {
    if (!drag) return;
    const { src, ghost, arrow, on: was } = drag;
    clearTimeout(drag.hold);
    clearInterval(drag.turn);
    cancelAnimationFrame(drag.frame);
    drag.quit.abort();
    drag = null;
    if (!was) return;
    ghost.remove();
    arrow?.classList.remove('over');
    document.documentElement.classList.remove('dragging');
    src.classList.remove('held');
    if (src.classList.contains('parked')) src.remove();
    for (const o of box.querySelectorAll('.over, .held')) o.classList.remove('over', 'held');
    if (late) render();
    late = false;
  }
  function release() {
    const { id, day, on: was, moved, touch } = drag,
      p = S.plan.get(id);
    finish();
    if (!was || !p) return;
    // Held and let go without moving: that is a slow tap.
    if (touch && !moved) return openS(id);
    if (!day || day === p.date) return;
    if (day < today()) return say('That day is over. Pick today or a later day.');
    going.set(id, day);
    render();
    say(`Moving ${p.title} to ${fd(day, { weekday: 'long', day: 'numeric', month: 'long' })}.`);
    move(id, day).finally(() => {
      if (going.get(id) === day) going.delete(id);
      draw();
    });
  }
  const start = (e) => (drag ? null : e.target.closest('[data-drag]'));
  box.addEventListener('pointerdown', (e) => {
    const src = e.pointerType === 'mouse' && e.button === 0 && start(e);
    if (!src) return;
    begin(src, e.clientX, e.clientY, false);
    drag.quit = new AbortController();
    const o = { signal: drag.quit.signal };
    addEventListener(
      'pointermove',
      (m) => {
        // The button was let go outside the window.
        if (!m.buttons) return finish();
        follow(m.clientX, m.clientY);
        if (!drag.on && drag.moved) lift();
      },
      o,
    );
    addEventListener(
      'pointerup',
      () => {
        if (drag.on) {
          // The click that follows would open the workout.
          const stop = (c) => (c.stopPropagation(), c.preventDefault());
          addEventListener('click', stop, { capture: true, once: true });
          setTimeout(() => removeEventListener('click', stop, true));
        }
        release();
      },
      o,
    );
    addEventListener('pointercancel', finish, o);
    addEventListener('blur', finish, o);
  });
  box.addEventListener(
    'touchstart',
    (e) => {
      // A second finger means zooming.
      if (drag?.touch) return finish();
      const src = e.touches.length === 1 && start(e);
      if (!src) return;
      const f = e.touches[0];
      begin(src, f.clientX, f.clientY, true);
      drag.quit = new AbortController();
      const o = { signal: drag.quit.signal, passive: false };
      drag.hold = setTimeout(lift, HOLD);
      src.addEventListener(
        'touchmove',
        (m) => {
          const g = m.touches[0];
          follow(g.clientX, g.clientY);
          if (drag.on && m.cancelable) m.preventDefault();
          else if (drag.on || drag.moved) finish();
        },
        o,
      );
      src.addEventListener(
        'touchend',
        (m) => {
          if (drag.on) m.preventDefault();
          release();
        },
        o,
      );
      src.addEventListener('touchcancel', finish, o);
    },
    { passive: true },
  );
  // iPhones only let a drag stop the scrolling when such a listener was there before the touch.
  box.addEventListener('touchmove', () => {}, { passive: false });
  box.addEventListener('contextmenu', (e) => {
    if (drag?.touch) e.preventDefault();
  });
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag?.on) finish();
  });

  $('prev').onclick = () => go(-1);
  $('next7').onclick = () => go(1);
  $('now').onclick = () => {
    home();
    render();
    $('prev').focus({ preventScroll: true });
  };
  $('vweek').onclick = () => show('week');
  $('vmonth').onclick = () => show('month');
  return { draw, home };
})();
const lanes = Calendar.draw;
