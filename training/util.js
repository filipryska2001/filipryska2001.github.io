// Shared helpers and the data the page works with.
const $ = (i) => document.getElementById(i),
  E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const pad = (n) => String(n).padStart(2, '0'),
  iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()),
  D = (s) => {
    const [a, b, c] = String(s).split('-').map(Number);
    return new Date(a, b - 1, c);
  },
  add = (s, n) => {
    const d = D(s);
    d.setDate(d.getDate() + n);
    return iso(d);
  },
  mon = (s) => add(s, -((D(s).getDay() + 6) % 7)),
  gap = (a, b) => Math.round((D(b) - D(a)) / 864e5);
const fd = (s, o = { day: 'numeric', month: 'short' }) => D(s).toLocaleDateString('en-GB', o),
  hm = (min, m = Math.round(min)) =>
    m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + (m % 60) + ' min' : '') : m + ' min',
  clock = (m) => pad(Math.floor(((m + 1440) % 1440) / 60)) + ':' + pad((m + 1440) % 60);
const COL = { run: 'var(--run)', gym: 'var(--gym)' },
  col = (k) => COL[k] || 'var(--oth)',
  NAME = { run: 'Run', gym: 'Gym session', football: 'Football', bike: 'Bike ride', cardio: 'Cardio' };
// Names from Garmin start with the name of the calendar entry, which says nothing here.
const named = (a) => String(a.name ?? '').replace(/^Plan\s*·\s*/, '');
const S = { plan: new Map(), acts: new Map(), changes: new Map(), app: new Map() };
let mine = new Map(),
  db,
  week = mon(iso(new Date())),
  shown = 5;
const today = () => iso(new Date()),
  // A short message at the bottom. With an undo it stays longer, and it waits while you point at it or focus it.
  say = (t, undo) => {
    const m = $('msg'),
      dialog = [...document.querySelectorAll('dialog[open]')].pop(),
      hide = () =>
        m.matches(':hover, :focus-within') ? (say.t = setTimeout(hide, 2000)) : (m.textContent = '');
    // A popover sits above an open dialog, so a failed save is seen while the form is still open.
    if (m.matches('[popover]') && m.showPopover) {
      if (m.matches(':popover-open')) m.hidePopover();
      m.showPopover();
    }
    // Safari 16 has no popover, so there the message goes into the open dialog.
    else (dialog || $('app')).append(m);
    m.classList.toggle('top', !!dialog);
    m.textContent = t;
    if (undo) {
      const b = document.createElement('button');
      b.textContent = 'Undo';
      b.onclick = () => {
        m.textContent = '';
        undo();
      };
      m.append(b);
    }
    clearTimeout(say.t);
    say.t = setTimeout(hide, undo ? 15000 : 6000);
  };
async function save(path, data, op = 'set') {
  await db.doc(path)[op](data);
}
async function note(text) {
  const id = today() + '-' + Date.now();
  await save('changes/' + id, { at: new Date().toISOString(), text });
  return id;
}
// Claude moves changed days into the Garmin calendar three times a day, when the computer is on.
// "Update now" only reads from Garmin, so the page says when the other way happens.
const nextSync = (now = new Date()) => {
  const m = now.getHours() * 60 + now.getMinutes(),
    at = [465, 825, 1245].find((x) => x > m);
  return at ? `at about ${clock(at)}` : 'tomorrow at about 07:45';
};
const state = (p) => (p.status === 'planned' && p.date < today() ? 'missed' : p.status);
