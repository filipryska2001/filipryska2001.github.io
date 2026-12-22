// Page text, dialogs, logging and login.
function rest() {
  const s = summaryNow(),
    t = s.today || {},
    L = S.app.get('lifts') || {};
  $('lead').textContent = s.headline ? s.headline + '.' : '';
  $('today').textContent = t.date === today() ? `${t.title}. ${t.text}` : '';
  $('basis').textContent = s.until
    ? `Worked out from your data up to ${fd(s.until, { day: 'numeric', month: 'long' })}.`
    : '';
  for (const [id, g] of [
    ['good', true],
    ['fix', false],
  ])
    $(id).innerHTML = (s.coach || [])
      .filter((c) => !!c.good === g)
      .map((c) => `<li><b>${E(c.title)}</b>${E(c.text)}</li>`)
      .join('');
  $('lnote').textContent = L.note || '';
  $('lifts').innerHTML = (L.rows || [])
    .map(
      (r) =>
        `<tr><td><b>${E(r.n)}</b><br><span class="dim small">Gym ${E(r.day)}</span></td><td>${E(r.last)}<br><span class="dim small">${E(r.sets)}</span></td><td>${E(r.next)}</td></tr>`,
    )
    .join('');
  $('changes').innerHTML = [...S.changes.values()]
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 8)
    .map(
      (c) =>
        `<li><span class="dim">${fd(iso(new Date(c.at)))}</span><span style="grid-column:2/4">${E(c.text)}</span></li>`,
    )
    .join('');
  if (s.updatedAt)
    $('upd').textContent =
      'Garmin data last read ' +
      new Date(s.updatedAt).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
      }) +
      '.';
  const A = [...S.acts].sort((a, b) =>
    a[1].date + (a[1].time || '') < b[1].date + (b[1].time || '') ? 1 : -1,
  );
  $('list').innerHTML = A.slice(0, shown)
    .map(
      ([id, a]) =>
        `<li><span class="dim">${fd(a.date)}</span><span><b>${E(a.name)}</b><br><span class="dim small">${[a.km && (+a.km).toFixed(1) + ' km', a.km && a.kind === 'run' && ((p) => Math.floor(p / 60) + ':' + pad(p % 60) + ' per km')(Math.round((a.min * 60) / a.km)), a.hr && 'average ' + a.hr + ' bpm', a.effort && 'effort ' + a.effort + ' of 10', a.note].filter(Boolean).map(E).join(', ')}</span></span><span>${E(hm(+a.min))}${a.src === 'you' ? ` <button data-del="${E(id)}">Remove</button>` : ''}</span></li>`,
    )
    .join('');
  $('more').hidden = A.length <= shown;
}
function draw() {
  next();
  showMissed();
  lanes();
  figs();
  bars();
  vo2();
  nights();
  rest();
}
let q;
const later = () => {
  cancelAnimationFrame(q);
  q = requestAnimationFrame(draw);
};
function openS(id) {
  const p = S.plan.get(id);
  if (!p) return;
  const s = state(p),
    live = s === 'planned' || s === 'missed',
    h = s === 'planned' && clash(S.plan, S.acts, id, p.date, today());
  $('sbody').innerHTML =
    `<h2>${E(p.title)}</h2><p class="dim">${fd(p.date, { weekday: 'long', day: 'numeric', month: 'long' })}, about ${E(hm(+p.min))}</p><ol>${(p.steps || []).map((x) => `<li>${E(x)}</li>`).join('')}</ol><p>${E(p.why)}</p>${h ? `<p class="tipline">${E(h)}</p>` : ''}${p.garminName ? `<p class="dim small" style="margin-top:10px">${p.garmin === 'synced' ? 'In your Garmin calendar as' : 'Not in your Garmin calendar yet. Workout:'} ${E(p.garminName)}</p>` : ''}${live ? `<label>Move to another day<input type="date" id="mv" value="${E(p.date)}"></label>` : ''}<div class="btns">${live ? `<button class="ink" data-done="${E(id)}">I did this</button><button data-skip="${E(id)}">Drop it</button>` : p.status === 'skipped' ? `<button class="ink" data-back="${E(id)}">Put it back</button>` : ''}<button data-close>Close</button></div>`;
  const m = $('mv');
  if (m)
    m.onchange = () => {
      move(id, m.value);
      $('sd').close();
    };
  $('sd').showModal();
}
async function act(f, ok) {
  try {
    await f();
    await db.commit();
    typeof ok === 'function' ? ok() : say(ok);
    return true;
  } catch (e) {
    db.drop();
    say(
      e.status === 401 || e.status === 403
        ? 'GitHub refused the save. Your access key may have expired, so log out and set up again.'
        : 'That did not save. Check your connection and try again.',
    );
    return false;
  }
}
const eff = () =>
  ($('efft').textContent =
    $('f-eff').value +
    ' of 10, ' +
    ['', 'very easy', 'very easy', 'easy', 'easy', 'steady', 'solid', 'hard', 'hard', 'very hard', 'all out'][
      $('f-eff').value
    ]);
function openL(p) {
  if (p) {
    $('f-kind').value = p.kind;
    $('f-min').value = p.min;
    $('f-eff').value = p.hard ? 8 : p.kind === 'gym' ? 6 : 4;
  }
  $('f-date').value = p && p.date <= today() ? p.date : today();
  eff();
  $('ld').showModal();
}
$('f-eff').oninput = eff;
$('log').onclick = () => openL();
$('prev').onclick = () => {
  week = add(week, -7);
  lanes();
};
$('next7').onclick = () => {
  week = add(week, 7);
  lanes();
};
$('now').onclick = () => {
  week = mon(today());
  lanes();
};
$('more').onclick = () => {
  shown += 20;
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
      km: +$('f-km').value || null,
      effort: +$('f-eff').value,
      note: $('f-note').value.trim(),
      src: 'you',
      loggedAt: new Date().toISOString(),
    },
    ch = adapt(S.plan, { ...a, id });
  if (
    await act(
      async () => {
        await save('acts/' + id, {
          ...a,
          undo: ch.map(([pid, f]) => {
            const p = S.plan.get(pid),
              o = {};
            for (const k in f) o[k] = p[k] ?? null;
            return { id: pid, was: o };
          }),
        });
        for (const [pid, f] of ch) await save('plan/' + pid, f, 'update');
        await note(
          ch.length
            ? ch.map((c) => c[2]).join(' ')
            : `${a.name} logged. The rest of the plan stays as it is.`,
        );
      },
      ch.length ? ch.map((c) => c[2]).join(' ') : 'Saved. Your plan stays as it is.',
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
  if (d.day) move(d.id, d.day);
  if (d.done) {
    $('sd').close();
    openL(S.plan.get(d.done));
  }
  if (d.skip) {
    $('sd').close();
    drop(d.skip);
  }
  if (d.back) {
    $('sd').close();
    act(
      () => save('plan/' + d.back, { status: 'planned', garmin: 'pending' }, 'update'),
      'Back in the plan.',
    );
  }
  if (d.del)
    act(async () => {
      for (const u of S.acts.get(d.del)?.undo || [])
        if (S.plan.has(u.id))
          await save(
            'plan/' + u.id,
            // A session that never left its day is still in Garmin, so it does not have to go there again.
            { ...u.was, ...('garmin' in u.was ? { garmin: 'pending' } : {}) },
            'update',
          );
      await note('You removed a logged training, so its plan changes were undone.');
      await db.doc('acts/' + d.del).delete();
    }, 'Removed.');
});
const tip = (e) => {
  const t = e.target.closest?.('[data-tip]');
  $('tip').style.display = t ? 'block' : 'none';
  if (!t) return;
  $('tip').textContent = t.dataset.tip;
  const r = t.getBoundingClientRect(),
    w = $('tip').offsetWidth,
    h = $('tip').offsetHeight,
    cx = e.clientX ?? r.left + r.width / 2,
    cy = e.clientY ?? r.top;
  $('tip').style.left = Math.max(8, Math.min(innerWidth - w - 8, cx - w / 2)) + 'px';
  $('tip').style.top = Math.max(8, cy - h - 14) + 'px';
};
document.addEventListener('pointermove', tip);
document.addEventListener('focusin', (e) => e.target.dataset?.tip && tip(e));
document.addEventListener('focusout', () => ($('tip').style.display = 'none'));
const ro = new ResizeObserver(vo2);
ro.observe($('vo2'));
lanes();
let fail;
function start(store) {
  db = store;
  $('app').hidden = false;
  $('gate').hidden = true;
  store.onData((d) => {
    for (const c of ['app', 'plan', 'acts', 'changes']) S[c] = new Map(Object.entries(d[c] || {}));
    mine = S.acts;
    S.acts = new Map([...Object.entries(S.app.get('garmin')?.acts || {}), ...mine]);
    clearTimeout(fail);
    $('main').hidden = !S.app.size;
    if (!S.app.size) $('nsub').textContent = 'There is no training data here yet.';
    later();
  });
}
let day = today();
setInterval(() => {
  if (today() !== day) {
    day = today();
    week = mon(day);
    draw();
  }
}, 60000);

// Login. The GitHub access key is kept encrypted with the password; nothing personal is in this app's code.
const show = (id) => {
  $('nojs').hidden = true;
  for (const f of ['login', 'setup']) $(f).hidden = f !== id;
  $('gate').hidden = false;
  $('app').hidden = true;
  $(id === 'login' ? 'pw' : 'tok').focus();
};
$('mk').href =
  'https://github.com/settings/personal-access-tokens/new?name=Training+dashboard&description=Lets+my+training+dashboard+read+and+save+my+data&target_name=' +
  Store.owner +
  '&expires_in=366&contents=write';
const begin = async (t) => {
  const st = Store.open(t);
  await st.load();
  Store.keep(t);
  start(st);
};
const why = (e) =>
  e.message === 'public'
    ? 'The training-data repository is public. Make it private on GitHub first, so nobody else can read your data.'
    : e.status === 401
      ? 'GitHub did not accept this access key. It may have expired.'
      : e.status === 403 || e.status === 404
        ? 'This access key cannot open the training-data repository. Check that you picked that repository.'
        : 'Could not reach GitHub. Check your connection and try again.';
const wait = (f, on) => {
  f.querySelector('.ink').disabled = on;
};
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('lerr').textContent = '';
  wait(e.target, true);
  let t;
  try {
    t = await Store.unlock($('pw').value);
  } catch {
    $('lerr').textContent = 'That password is not right.';
    wait(e.target, false);
    return;
  }
  try {
    await begin(t);
    $('pw').value = '';
  } catch (x) {
    $('lerr').textContent = why(x);
  }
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
    await begin(t);
    e.target.reset();
  } catch (x) {
    $('serr').textContent = why(x);
  }
  wait(e.target, false);
};
$('forget').onclick = () => {
  show('setup');
};
$('lock').onclick = () => {
  Store.leave();
  location.reload();
};
(async () => {
  const t = Store.session();
  if (t)
    try {
      return await begin(t);
    } catch {
      Store.leave();
    }
  show(Store.known() ? 'login' : 'setup');
})();
