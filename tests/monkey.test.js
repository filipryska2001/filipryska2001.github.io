// A monkey that uses the app with made-up data: thousands of random taps on a phone and a computer page that share one
// login, while the network fails, time passes, Garmin's job writes to the file and sessions go to Garmin's calendar.
// After every step it checks rules that must always hold. The same seed always gives the same choices.
// Run: node tests/monkey.test.js [port] [steps] [seed,seed,...]
// The job itself (sync.py) is in the private data repository. TRAINING_SYNC=/path/to/sync.py lets the real one take part;
// without it those steps are left out. SHRINK=1 looks for the fewest steps that still give the same failure,
// ONLY=3,9,20 runs just those steps, LOG=1 prints every step.
const { chromium } = require('playwright');
const recent = require('./ask.js');
const { spawn } = require('child_process');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8149,
  STEPS = +process.argv[3] || 90,
  SEEDS = (process.argv[4] || '1,2,3').split(',').map(Number),
  JOB = process.env.TRAINING_SYNC;
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const files = new Map();
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0].replace(/^\/$/, '/index.html');
  try {
    if (!files.has(name)) files.set(name, fs.readFileSync(path.join(root, name)));
    r.setHeader('content-type', types[name.split('.').pop()] || 'image/png');
    r.end(files.get(name));
  } catch {
    r.statusCode = 404;
    r.end();
  }
});

// Runs main() of the real sync.py on a file in a temporary folder, with a made-up clock and made-up answers from Garmin.
const HELPER = `
import sys, json, pathlib, tempfile, importlib.util, contextlib, io, datetime as real
sys.path.insert(0, str(pathlib.Path(sys.argv[1]).parent))
spec = importlib.util.spec_from_file_location("sync", sys.argv[1])
sync = importlib.util.module_from_spec(spec); sys.dont_write_bytecode = True; spec.loader.exec_module(sync)
sync.FILE = pathlib.Path(tempfile.mkdtemp()) / "data.json"
class Clock(real.datetime):
    at = None
    @classmethod
    def now(cls, tz=None): return cls.fromtimestamp(cls.at, tz)
sync.dt = type("dt", (), {**{k: getattr(real, k) for k in ("date", "timedelta", "timezone")}, "datetime": Clock})
class Refused(Exception): pass
for line in sys.stdin:
    q = json.loads(line)
    Clock.at = q["now"] / 1000
    sync.FILE.write_text(q["text"], encoding="utf-8")
    def answer(now, known=()):
        if q["fail"]:
            e = Refused(); e.status_code = q["fail"]; raise e
        return q["news"]
    sync.read_garmin = answer
    with contextlib.redirect_stdout(io.StringIO()) as out: code = sync.main()
    print(json.dumps({"text": sync.FILE.read_text(encoding="utf-8"), "code": code, "out": out.getvalue()}), flush=True)
`;
let job;
const python = (q) => {
  if (!job) {
    job = spawn('python3', ['-c', HELPER, JOB], { stdio: ['pipe', 'pipe', 'inherit'] });
    let buf = '';
    job.stdout.on('data', (b) => {
      buf += b;
      for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) job.next(JSON.parse(buf.slice(0, i)));
    });
    job.on('exit', (c) => job.next?.({ crash: c }));
  }
  return new Promise((ok) => {
    job.next = ok;
    job.stdin.write(JSON.stringify(q) + '\n');
  });
};

// Dates as text, on the clock in Denmark.
const two = (n) => String(n).padStart(2, '0'),
  plus = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10),
  local = (ms) => new Date(ms).toLocaleString('sv-SE', { timeZone: 'Europe/Copenhagen' }),
  monday = (d) => plus(d, -((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7));
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const PASSWORD = 'monkey-password',
  NAMES = { run: 'Run', gym: 'Gym session', football: 'Football', bike: 'Bike ride', cardio: 'Cardio' },
  KEYS = { run: 'running', gym: 'strength_training', football: 'soccer', bike: 'cycling', cardio: 'hiit' };
const GYM = [
  '5 min warm-up',
  'Bench press 3 × 8, rest 2 min',
  'Squat 3 × 5',
  'Pull-up 2 × 6',
  'Plank 3 × 30 sec',
];

class Broken extends Error {}
const must = (ok, text) => {
  if (!ok) throw new Broken(text);
};

function begin(seed) {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json'), 'utf8'));
  d.app.summary.updatedAt = '2026-12-22T07:30:00+01:00';
  // Fields that nobody knows, everywhere. They must still be there at the end.
  Object.assign(d, { later: { a: 1 } });
  // Some seeds start with almost nothing planned, so that the next four weeks are offered, others with gym today.
  if (seed % 3 === 1)
    for (const [k, p] of Object.entries(d.plan))
      if (p.date > '2026-12-24' && !p.hard) delete d.plan[k];
      else if (p.date > '2026-12-24') Object.assign(p, { date: '2026-12-20', status: 'skipped' });
  if (seed % 3 === 2) d.plan['2026-12-24-gym'].date = '2026-12-22';
  d.app.later = [1, { b: null }];
  d.app.garmin.later = 'x';
  d.app.summary.later = 2;
  d.app.series.later = { c: 3 };
  for (const [k, p] of Object.entries(d.plan)) {
    p.later = 'p ' + k;
    if (p.kind === 'gym') p.steps = GYM;
  }
  for (const [k, a] of Object.entries(d.app.garmin.acts)) a.later = 'a ' + k;
  for (const n of d.app.series.nights || []) n.later = 'n ' + n.d;
  return d;
}

async function play(browser, seed, only) {
  const hub = { text: JSON.stringify(begin(seed), null, 1), sha: 1, mode: '', race: null, online: true };
  const data = () => JSON.parse(hub.text);
  const edit = (f) => {
    const d = data();
    f(d);
    hub.text = JSON.stringify(d, null, 1);
    hub.sha++;
  };
  let ahead = Date.parse('2026-12-22T08:00:00+01:00') - Date.now();
  const now = () => Date.now() + ahead,
    day = () => local(now()).slice(0, 10);
  // What really happened: trainings on the watch, those logged by hand, and what Garmin's calendar holds.
  const watch = [],
    hand = new Map(),
    calendar = new Map(),
    known = new Map(Object.keys(data().plan).map((k) => [k, k]));
  for (const [id, p] of Object.entries(data().plan))
    if (p.garmin === 'synced' && p.status === 'planned') calendar.set(id, p.date);
  // Garmin still has the newest trainings of the example too.
  for (const [k, a] of Object.entries(data().app.garmin.acts))
    if (a.date >= '2026-12-08')
      watch.push({
        id: +k.slice(1),
        date: a.date,
        time: a.time,
        kind: a.kind,
        name: a.name,
        min: a.min,
        hard: 0,
        in: true,
      });
  // How many gym sets were ticked last, for each session. They are on this device until they are in the file.
  const ticked = new Map();
  let number = 5000,
    offered = false,
    taken = false;

  const ctx = await browser.newContext({
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
    reducedMotion: 'reduce',
  });
  await require('./show-all')(ctx);
  await ctx.clock.install({ time: new Date(now()) });
  // The short waits between tries to save would only cost time here.
  await ctx.addInitScript(() => {
    const real = window.setTimeout;
    window.setTimeout = (f, ms, ...a) => real(f, ms >= 300 && ms <= 1200 ? ms / 20 : ms, ...a);
  });
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(),
      headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      answer = (status, body) =>
        route
          .fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) })
          .catch(() => {});
    if (!hub.online) return route.abort('internetdisconnected').catch(() => {});
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers }).catch(() => {});
    if (q.headers().authorization !== 'Bearer good') return answer(401, {});
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
    const mode = hub.mode;
    if (q.method() === 'GET') {
      if (mode === 'get500') {
        hub.mode = '';
        return answer(502, {});
      }
      return answer(200, {
        sha: 's' + hub.sha,
        size: hub.text.length,
        content: Buffer.from(hub.text).toString('base64'),
      });
    }
    if (mode !== 'get500') hub.mode = '';
    if (mode === 'put500') return answer(500, {});
    if (mode === 'refuse') return answer(403, {});
    if (mode === 'slow') await new Promise((ok) => setTimeout(ok, 120));
    if (hub.race) {
      const f = hub.race;
      hub.race = null;
      await f();
    }
    const d = q.postDataJSON();
    if (d.sha !== 's' + hub.sha) return answer(409, {});
    hub.text = Buffer.from(d.content, 'base64').toString();
    hub.sha++;
    if (mode === 'lost') return route.abort('connectionreset').catch(() => {});
    return answer(200, { content: { sha: 's' + hub.sha } });
  });

  const errors = [],
    did = {},
    history = [];
  let same = true;
  const fresh = async (size) => {
    const page = await ctx.newPage();
    await page.setViewportSize(size);
    page.setDefaultTimeout(4000);
    page.on('pageerror', (e) => errors.push(e.stack.split('\n').slice(0, 3).join(' ')));
    page.on('dialog', (d) => (same ? d.accept() : d.dismiss()).catch(() => {}));
    await page.goto(`http://localhost:${port}/`);
    return page;
  };
  const PHONE = [
      { width: 320, height: 640 },
      { width: 375, height: 760 },
      { width: 412, height: 860 },
    ][seed % 3],
    DESK = { width: 1280, height: 860 };
  const pages = [await fresh(PHONE), null];
  let page = pages[0];

  // Which part shows: the dashboard, or one of the boxes before it.
  const part = (p = page) =>
    p.evaluate(() =>
      typeof show === 'undefined' || document.documentElement.className === 'in'
        ? ''
        : !document.getElementById('app').hidden
          ? 'app'
          : ['login', 'setup', 'sorry'].find((i) => !document.getElementById(i).hidden) || '',
    );
  const where = async (p = page) => {
    for (let i = 0; i < 400; i++) {
      const s = await part(p).catch(() => '');
      if (s) return s;
      await new Promise((ok) => setTimeout(ok, 15));
    }
    throw new Broken('the page never opened');
  };
  const enter = async (p = page) => {
    for (let i = 0; i < 6; i++) {
      const s = await where(p);
      if (s === 'app') return;
      if (s === 'login') {
        await p.fill('#pw', PASSWORD);
        await p.click('#login .ink');
      } else if (s === 'setup') {
        must(!history.length, 'the saved login is gone');
        await p.fill('#tok', 'good');
        await p.fill('#p1', PASSWORD);
        await p.fill('#p2', PASSWORD);
        await p.click('#setup .ink');
      } else {
        hub.online = true;
        await p.click('#retry').catch(() => {});
      }
      await p
        .waitForFunction(
          (s) => document.getElementById(s).hidden || !document.querySelector('.box .ink:disabled'),
          s,
        )
        .catch(() => {});
      await new Promise((ok) => setTimeout(ok, 30));
    }
    throw new Broken('could not log in');
  };
  // Waits until every save in the queue is through.
  const calm = async (p = page) => {
    for (let i = 0; i < 3; i++)
      try {
        await p.evaluate(async () => {
          if (typeof line === 'undefined') return;
          for (let n = 0, l; n < 60; n++) {
            l = line;
            await l;
            await new Promise((ok) => setTimeout(ok, 0));
            await new Promise((ok) => setTimeout(ok, 0));
            if (l === line && !busy && !offering) return;
          }
        });
        return;
      } catch (e) {
        await where(p);
      }
  };
  const said = () => page.textContent('#msg');
  const shut = async () => {
    for (let i = 0; i < 4; i++) {
      const b = page.locator('dialog[open] [data-close]').last();
      if (!(await b.count())) return;
      await b.click();
    }
  };
  // Runs the hourly job, or only leaves what it would do for later.
  const sync = async (fail = 0) => {
    const a = await python({
      now: now(),
      text: hub.text,
      fail,
      news: {
        activities: watch
          .filter((w) => w.date > plus(day(), -15) && w.date <= day())
          .map((w) => ({
            activityId: w.id,
            activityName: w.name,
            startTimeLocal: `${w.date} ${w.time}:00`,
            activityType: { typeKey: KEYS[w.kind] },
            duration: w.min * 60,
            distance: w.kind === 'gym' ? 0 : w.min * 170,
            averageHR: 140,
            maxHR: 170,
            activityTrainingLoad: 50,
            hrTimeInZone_2: (w.min - w.hard) * 60,
            hrTimeInZone_4: w.hard * 60,
          })),
        sleep: [
          {
            calendarDate: day(),
            sleepStartTimestampLocal: Date.parse(plus(day(), -1) + 'T23:10:00Z'),
            sleepEndTimestampLocal: Date.parse(day() + 'T06:40:00Z'),
            sleepTimeSeconds: 25000,
            awakeSleepSeconds: 1500,
          },
        ],
        vo2: null,
        hrv: null,
        days: [{ calendarDate: day(), heartRate: { restingValue: 52 } }],
      },
    });
    must(!a.crash && 'text' in a, 'sync.py crashed');
    if (a.text !== hub.text) {
      hub.text = a.text;
      hub.sha++;
    }
    if (fail) return;
    for (const w of watch) if (w.min >= 5 && w.date <= day() && w.date >= plus(day(), -14)) w.in = true;
    for (const [k, h] of hand) if (h.g?.in) hand.delete(k);
  };
  // Sends what is waiting to Garmin's calendar, only from what the file says.
  const send = () =>
    edit((d) => {
      for (const [id, p] of Object.entries(d.plan)) {
        if (p.garmin !== 'pending') continue;
        if (calendar.get(id) === (p.oldDate || p.date)) calendar.delete(id);
        if (p.status !== 'skipped') calendar.set(id, p.date);
        p.garmin = 'synced';
      }
    });

  // One random choice for each step, with its own random numbers, so leaving out a step does not change the others.
  let R;
  const pick = (a) => a[Math.floor(R() * a.length)],
    int = (a, b) => a + Math.floor(R() * (b - a + 1));
  // Taps one of the visible things a selector finds, with a real mouse click where it stands.
  const tap = async (css) => {
    const e = (
      await page.evaluateHandle(
        ([css, r]) => {
          const all = [...document.querySelectorAll(css)].filter(
            (x) => !x.disabled && x.checkVisibility() && x.getClientRects().length,
          );
          return all[Math.floor(r * all.length)];
        },
        [css, R()],
      )
    ).asElement();
    if (!e) return null;
    const b = await e.evaluate((x) => {
      // A message at the bottom goes away by itself. A person waits for that or scrolls.
      x.scrollIntoView({ block: 'nearest' });
      const r = x.getBoundingClientRect(),
        m = document.getElementById('msg');
      if (!m.contains(x) && m.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)))
        m.textContent = '';
      return { ...x.dataset, text: x.outerHTML.slice(0, 140) };
    });
    try {
      await e.click({ timeout: 2500 });
    } catch (x) {
      // New data may redraw a list right before the tap lands. Then this one hits nothing.
      if (!/not attached/.test(x.message)) throw x;
      return null;
    }
    return b;
  };
  const form = async (just) => {
    const busyDay = (date, kind) =>
      watch.some((w) => w.date === date && w.kind === kind) ||
      [...hand.values()].some((h) => h.date === date && h.kind === kind);
    const recent = watch.filter(
        (w) => w.date >= plus(day(), -3) && ![...hand.values()].some((h) => h.g === w),
      ),
      g = just || (recent.length && R() < 0.6 ? pick(recent) : null);
    let a;
    if (g) {
      a = { date: g.date, kind: g.kind, min: Math.max(1, g.min + int(-2, 2)), g };
      if (watch.some((w) => w !== g && w.date === g.date && w.kind === g.kind)) a = null;
    } else {
      const preset = await page.evaluate(() => [$('f-date').value, $('f-kind').value]);
      a = {
        date: R() < 0.6 ? preset[0] : plus(day(), -int(0, 4)),
        kind: R() < 0.6 ? preset[1] : pick(Object.keys(NAMES)),
      };
      a.min = int(5, 90);
      if (
        busyDay(a.date, a.kind) ||
        Object.values(data().app.garmin.acts).some((x) => x.date === a.date && x.kind === a.kind)
      )
        a = null;
    }
    if (!a) {
      await page.click('#lf [data-close]');
      return 'no free day';
    }
    await page.selectOption('#f-kind', a.kind);
    await page.fill('#f-date', a.date);
    await page.fill('#f-min', String(a.min));
    await page.$eval('#f-eff', (e, v) => ((e.value = v), e.dispatchEvent(new Event('input'))), int(1, 10));
    if (R() < 0.3) await page.fill('#f-note', 'felt <b>fine</b> & "light"');
    same = true;
    const before = new Set(Object.keys(data().acts));
    await page.click('#lf .ink');
    if (R() < 0.2) await page.click('#lf .ink', { timeout: 300 }).catch(() => {});
    await calm();
    const own = Object.keys(data().acts).filter((k) => !before.has(k));
    must(own.length <= 1, 'one log was saved twice');
    if (own.length) hand.set(own[0], a);
    const open = await page.evaluate(() => $('ld').open);
    if (open) await page.click('#lf [data-close]');
    else must(own.length || (g && g.in), 'the form closed but nothing was saved');
    return `${a.kind} ${a.date} ${a.min} min${g ? ' same as g' + g.id : ''}, saved ${own[0] || (open ? 'nothing' : 'on Garmin')}`;
  };
  const acts = {
    async day() {
      const b = await tap('#days button');
      if (!b) return;
      await calm();
      const m = await said();
      if (/is now/.test(m))
        must(data().plan[b.id].date === b.day, `it said "${m}", but the file has ${data().plan[b.id].date}`);
      // Undo at once, or after Garmin's calendar followed.
      if (R() < 0.4) {
        if (R() < 0.4) send();
        return `${b.id} to ${b.day}: ${await acts.undo()}`;
      }
      return `${b.id} to ${b.day}: ${m}`;
    },
    async undo() {
      const b = page.locator('#msg button');
      if (!(await b.isVisible())) return;
      const m = await said();
      taken = true;
      await b.click();
      await calm();
      return m + ' -> ' + (await said());
    },
    async session() {
      const b = await tap('#lanes [data-s]');
      if (!b) return;
      const s = '#sd[open] ';
      const c =
        R() < 0.85 &&
        (await tap(s + '[data-day], ' + s + '[data-skip], ' + s + '[data-back], ' + s + '[data-done]'));
      if (c && 'done' in c) return b.s + ' I did this: ' + (await form());
      await calm();
      return `${b.s} ${c ? JSON.stringify({ ...c, text: '' }) : 'looked'}: ${await said()}`;
    },
    async did() {
      if (await tap('#ndone')) return form();
    },
    async missed() {
      const b = await tap('#missed button');
      await calm();
      return b?.text;
    },
    async log() {
      await page.click('#log');
      return form();
    },
    async remove() {
      const b = await tap('[data-del]');
      if (!b) return;
      await calm();
      if (!data().acts[b.del]) hand.delete(b.del);
      return b.del + ' ' + (await said());
    },
    async gym() {
      let b = await tap('[data-sets]');
      if (!b && (await tap('#lanes .bib.done[data-s], #lanes .bib.missed[data-s]')))
        b = await tap('dialog[open] [data-sets]');
      if (!b) return;
      const log = [];
      for (let n = int(1, 9); n--;) {
        const g = await tap(
          '#gd[open] [data-g="next"], #gd[open] [data-g="all"], #gd[open] [data-g="set"], #gd[open] [data-g="rep"], #gd[open] [data-g="kg"], #gd[open] [data-g="undo"], #gd[open] [data-g="short"]',
        );
        if (g) log.push(g.g);
        if (R() < 0.7) await page.evaluate(() => new Promise((ok) => setTimeout(ok, 0)));
      }
      const end = pick(['save', 'save', 'save', 'close', 'reload', 'stay']),
        ticks = await page.locator('#gd .gsets [aria-pressed="true"]').count();
      if (log.length) ticked.set(b.sets, ticks);
      if (end === 'close') await page.click('#gd [data-close]');
      if (end === 'reload') await page.reload();
      if (end === 'save') {
        await page.locator('#gd .btns [data-g="save"]').click();
        await calm();
        if (!(await page.evaluate(() => document.getElementById('gd').open))) {
          const n = (data().plan[b.sets].sets || []).reduce((t, x) => t + x.reps.length, 0);
          must(n === ticks, `${ticks} sets were ticked, but the file has ${n}`);
        }
      }
      return `${b.sets} ${log} ${end}`;
    },
    async feel() {
      const b = await tap('#came button');
      if (!b) return;
      await calm();
      const m = await said();
      return `${b.came || b.act || 'no'} ${m}`;
    },
    async training() {
      const b = await tap('#list [data-act], #lanes [data-act]');
      if (!b) return;
      const c = R() < 0.7 && (await tap('#td[open] [data-feel]'));
      await calm();
      if (c && /^Saved/.test(await said())) {
        const d = data(),
          a = d.acts[b.act] || d.app.garmin.acts[b.act];
        must(+a?.effort === +c.feel, 'the effort was not saved');
      }
      return b.act + ' ' + (c?.feel || '');
    },
    async look() {
      const b = await tap('#prev, #next7, #now, #vweek, #vmonth, #more, #older, #nold, .pt');
      return b?.text;
    },
    async offer() {
      const b = await tap('[data-offer]');
      if (!b) return;
      offered = true;
      await calm();
      return said();
    },
    async unoffer() {
      const b = await tap('[data-unoffer]');
      if (!b) return;
      taken = true;
      await calm();
      return said();
    },
    // Anything that can be tapped, also twice, except what needs to know what really happened.
    async any() {
      const top = (await page.locator('dialog[open]').count()) ? 'dialog[open] ' : '#app ';
      const b = await tap(
        top +
          'button:not([data-del], #lock, [data-done], #ndone, #lf .ink, [data-offer], [data-unoffer], #msg button)',
      );
      if (b && R() < 0.3) {
        await tap('#days button').catch(() => {});
      }
      await calm();
      if (/data-g=/.test(b?.text)) ticked.clear();
      return b?.text;
    },
    // Several quick taps, before the first one is saved.
    async burst() {
      await page.evaluate(
        (rs) => {
          for (const r of rs) {
            const all = document.querySelectorAll(
              r < 0.5 ? '#days button' : r < 0.8 ? '#missed button, #msg button' : '#lanes [data-s]',
            );
            all[Math.floor(((r * 100) % 1) * all.length)]?.click();
            if (r < 0.8) continue;
            const open = document.querySelectorAll('#sd[open] :is([data-day], [data-skip], [data-back])');
            open[Math.floor(((r * 1000) % 1) * open.length)]?.click();
            document.querySelector('dialog[open] [data-close]')?.click();
          }
        },
        [R(), R(), R(), R()],
      );
      taken = true;
      await calm();
      return said();
    },
    async keys() {
      for (let n = int(1, 6); n--;)
        await page.keyboard.press(pick(['Tab', 'Tab', 'Escape', 'ArrowRight', 'ArrowDown']));
    },
    async reload() {
      await page.reload();
    },
    async second() {
      if (!pages[1]) pages[1] = await fresh(DESK);
      page = page === pages[0] ? pages[1] : pages[0];
      await page.bringToFront();
      if (R() < 0.15) {
        const other = pages.findIndex((p) => p !== page);
        await calm(pages[other]);
        await pages[other].close();
        pages[other] = await fresh(other ? DESK : PHONE);
        await page.bringToFront();
      }
      return page === pages[0] ? 'phone' : 'computer';
    },
    async logout() {
      if (R() < 0.6) return;
      // Without a connection, sets that were not saved go too, so that nothing private stays behind.
      if (!hub.online || hub.mode) ticked.clear();
      await page.click('#lock');
      await where();
      for (const p of pages)
        if (p) {
          await p
            .waitForFunction(() => typeof show !== 'undefined' && document.getElementById('app').hidden)
            .catch(() => {});
          await where(p);
        }
      await new Promise((ok) => setTimeout(ok, 40));
      for (const p of pages) {
        if (!p) continue;
        const left = await p.evaluate(() => [
          ...Object.entries(localStorage).map((x) => ['local', ...x]),
          ...Object.entries(sessionStorage).map((x) => ['session', ...x]),
        ]);
        for (const [s, k, v] of left)
          must(
            s === 'local' && (k === 'training-login' || k === 'training-out' || k === 'training-notnow'),
            `after logging out ${s}Storage still has ${k} = ${v.slice(0, 80)}`,
          );
        must(!/good/.test(JSON.stringify(left)), 'the access key is left behind');
        const text = await p.evaluate(
          () => document.body.innerText + document.getElementById('lanes').textContent,
        );
        must(!/Gym A|Easy 5|Bench/.test(text), 'after logging out the page still shows data');
      }
      return 'nothing left behind';
    },
    async time() {
      const h = pick([0.3, 1, 3, 6, 9, 14]);
      ahead += h * 36e5;
      await ctx.clock.setSystemTime(new Date(now()));
      // What the page does by itself every minute.
      for (const p of pages)
        if (p)
          await p
            .evaluate(() => {
              if (typeof day === 'undefined' || document.getElementById('app').hidden || !S.app.size) return;
              if (today() !== day) {
                day = today();
                week = mon(day);
                draw();
              }
              watch();
            })
            .catch(() => {});
      return `${h} hours, now ${local(now())}`;
    },
    async network() {
      if (hub.online && R() < 0.35) hub.online = false;
      else {
        hub.online = true;
        if (R() < 0.8) hub.mode = pick(['put500', 'refuse', 'lost', 'slow', 'get500']);
        if (R() < 0.5) await page.evaluate(() => dispatchEvent(new Event('online')));
        await calm();
      }
      return hub.online ? hub.mode || 'online' : 'offline';
    },
    async train() {
      const d = data(),
        soon = Object.entries(d.plan).filter(
          ([id, p]) => p.status !== 'done' && p.date >= plus(day(), -2) && p.date <= plus(day(), 2),
        ),
        p = soon.length && R() < 0.75 ? pick(soon)[1] : null,
        w = {
          id: ++number,
          date: R() < 0.8 ? day() : plus(day(), -int(1, 2)),
          time: '0' + int(0, 7) + ':' + two(int(0, 59)),
          kind: p?.kind || pick(Object.keys(NAMES)),
          name: p && R() < 0.6 ? p.garminName : 'City run',
          min: R() < 0.05 ? int(2, 4) : Math.max(5, (p?.min || 40) + int(-12, 12)),
        };
      w.hard = (p ? p.hard : R() < 0.3) ? Math.min(w.min, int(8, 20)) : int(0, 6);
      const all = [...watch, ...hand.values(), ...Object.values(d.app.garmin.acts)];
      if (all.some((x) => x.date === w.date && x.kind === w.kind)) return;
      watch.push(w);
      // Often you log it by hand before the job has read it.
      if (R() < 0.5) return JSON.stringify(w);
      await shut();
      await page.click('#log');
      return JSON.stringify(w) + ' ' + (await form(w));
    },
    async job() {
      if (!JOB) return;
      const fail = R() < 0.1 ? pick([401, 503]) : 0;
      await sync(fail);
      return fail || 'read';
    },
    // The job writes just before the next save arrives.
    async race() {
      if (JOB && R() < 0.7) hub.race = () => sync();
      else hub.race = async () => send();
    },
    async calendar() {
      send();
    },
    // Someone changes a training in Garmin itself.
    async garmin() {
      if (!JOB) return;
      const w = pick(watch.filter((x) => x.in && x.date >= plus(day(), -9)));
      if (!w || [...hand.values()].some((h) => h.date === w.date && h.kind === w.kind)) return;
      const how = pick(['delete', 'number', 'length', 'day']);
      if (how === 'delete') {
        // The job does not trust an answer without any training.
        if (!watch.some((x) => x !== w && x.date >= plus(day(), -13) && x.date <= day())) return;
        watch.splice(watch.indexOf(w), 1);
      }
      if (how === 'number') {
        w.old = w.id;
        w.id = ++number;
      }
      if (how === 'length') w.min += int(0, 9);
      if (how === 'day') {
        const to = plus(w.date, -1);
        if (
          [...watch, ...hand.values(), ...Object.values(data().app.garmin.acts)].some(
            (x) => x.date === to && x.kind === w.kind,
          )
        )
          return;
        w.date = to;
      }
      await sync();
      return how + ' ' + JSON.stringify(w);
    },
  };
  const weights = {
    day: 9,
    undo: 6,
    session: 9,
    did: 3,
    missed: 4,
    log: 5,
    remove: 4,
    gym: 7,
    feel: 6,
    training: 4,
    look: 4,
    offer: 6,
    unoffer: 2,
    any: 9,
    burst: 5,
    keys: 1,
    reload: 3,
    second: 4,
    logout: 2,
    time: 8,
    network: 5,
    train: 6,
    job: 7,
    race: 5,
    calendar: 5,
    garmin: 2,
  };
  const names = Object.entries(weights).flatMap(([k, n]) => Array(n).fill(k));

  // The rules for the file.
  const first = data();
  const file = () => {
    let d;
    try {
      d = data();
    } catch {
      throw new Broken('data.json is not valid JSON');
    }
    const A = { ...d.app.garmin.acts, ...d.acts };
    for (const [k, p] of Object.entries(first.plan))
      must(d.plan[k]?.later === p.later, `plan ${k} is lost or lost an unknown field`);
    for (const [k, a] of Object.entries(first.app.garmin.acts))
      must(
        d.app.garmin.acts[k]?.later === a.later || a.date >= '2026-12-08',
        `${k} is lost or lost an unknown field`,
      );
    for (const f of [(x) => x, (x) => x.app, (x) => x.app.garmin, (x) => x.app.summary, (x) => x.app.series])
      must(JSON.stringify(f(d)?.later) === JSON.stringify(f(first).later), 'an unknown field is lost');
    for (const n of d.app.series.nights)
      must(
        n.later || !first.app.series.nights.some((x) => x.d === n.d),
        `night ${n.d} lost an unknown field`,
      );
    // Sessions.
    for (const k of known.keys())
      if (!d.plan[k]) {
        must(taken && !first.plan[k], `session ${k} is lost`);
        must(!calendar.has(k), `session ${k} is gone here but still in Garmin on ${calendar.get(k)}`);
        known.delete(k);
      }
    const by = new Set();
    for (const [k, p] of Object.entries(d.plan)) {
      if (!known.has(k)) {
        must(offered && p.offer, `session ${k} came from nowhere`);
        known.set(k, k);
      }
      must(/^\d{4}-\d\d-\d\d$/.test(p.date), `session ${k} has the date ${p.date}`);
      must(['planned', 'done', 'skipped'].includes(p.status), `session ${k} has the status ${p.status}`);
      must(['none', 'synced', 'pending'].includes(p.garmin), `session ${k} has garmin ${p.garmin}`);
      if (p.status === 'done') {
        const a = A[p.doneBy];
        // The example has one session whose training is older than the file.
        must(
          a || first.plan[k]?.doneBy === p.doneBy,
          `session ${k} is done by ${p.doneBy}, which is not there`,
        );
        must(!by.has(p.doneBy), `${p.doneBy} finished two sessions`);
        by.add(p.doneBy);
        if (a)
          must(
            a.date === p.date && a.kind === p.kind,
            `session ${k} is on ${p.date}, its training on ${a.date}`,
          );
      } else must(!p.doneBy, `session ${k} is ${p.status} but has doneBy ${p.doneBy}`);
      const at = calendar.get(k);
      if (at && (at !== p.date || p.status === 'skipped')) {
        must(p.garmin === 'pending', `session ${k} left ${at}, but Garmin is not told`);
        must((p.oldDate || p.date) === at, `session ${k} is in Garmin on ${at}, but oldDate is ${p.oldDate}`);
      }
      if (!at && p.status === 'planned')
        must(p.garmin === 'pending', `session ${k} is not in Garmin, and Garmin is not told`);
    }
    // Trainings: each one that really happened is there once.
    for (const [k, a] of Object.entries(d.acts)) {
      const h = hand.get(k);
      must(h, `${k} came from nowhere`);
      must(!h.g?.in, `${k} and g${h.g?.id} are the same training, so it is counted twice`);
      must(a.min === h.min && a.date === h.date && a.kind === h.kind, `${k} has other facts than were typed`);
    }
    for (const k of hand.keys()) must(d.acts[k], `the training ${k} you logged is lost`);
    const inside = new Set(watch.filter((w) => w.in).map((w) => 'g' + w.id));
    for (const k of inside) must(d.app.garmin.acts[k], `${k} from Garmin is lost`);
    for (const k of Object.keys(d.app.garmin.acts))
      must(inside.has(k) || first.app.garmin.acts[k]?.date < '2026-12-08', `${k} is not in Garmin any more`);
    for (const c of Object.values(d.changes))
      must(c.text && !/undefined|NaN|null/.test(c.text), 'a change says ' + c.text);
    return d;
  };
  // The rules for one page. `d` is the file, when the page has had the chance to read it.
  const view = async (p, d) => {
    const v = await p.evaluate(() => {
      const t = (q) => [...document.querySelectorAll(q)],
        box = document.querySelector('dialog[open]');
      return {
        wide: document.documentElement.scrollWidth - innerWidth,
        box: box ? box.scrollWidth - box.clientWidth : 0,
        head: $('head').textContent,
        days: t('#days [aria-pressed="true"]').map((b) => b.dataset.day + ' ' + b.dataset.id),
        week,
        lanes: t('#lanes .lane').map((l) =>
          [...l.querySelectorAll('.bib')].map(
            (b) => b.querySelector('b').textContent + '|' + b.querySelector('.st').textContent,
          ),
        ),
        list: t('#list [data-act]').map((b) => b.dataset.act),
        shown,
        now: t('#bars .now .v')[0]?.textContent,
        text: document.body.innerText,
        sets: Object.fromEntries(
          Object.entries(localStorage)
            .filter(([k]) => k.startsWith('training-sets-'))
            .map(([k, x]) => [
              k.slice(14),
              JSON.parse(x)
                .ex.flatMap((e) => e.r)
                .filter((r) => r !== '').length,
            ]),
        ),
        old: db.old(),
        trouble: !!db.trouble(),
      };
    });
    must(v.wide <= 0, `the page scrolls ${v.wide} px sideways`);
    must(v.box <= 0, `an open window scrolls ${v.box} px sideways`);
    const odd = v.text.match(/.{0,30}(undefined|NaN|\bnull\b|Invalid Date|\[object).{0,30}/);
    must(!odd, 'the page says: ' + odd?.[0]);
    if (!d || v.old || v.trouble) return;
    for (const [k, n] of ticked) {
      const saved = (d.plan[k]?.sets || []).reduce((t, x) => t + x.reps.length, 0);
      must(
        (v.sets[k] ?? saved) === n || !d.plan[k],
        `${n} sets of ${k} were ticked, but ${v.sets[k]} wait here and ${saved} are saved`,
      );
    }
    const t = day(),
      plan = Object.entries(d.plan),
      A = Object.entries({ ...d.app.garmin.acts, ...d.acts }),
      used = new Set(plan.map(([, x]) => x.doneBy)),
      next = plan.filter(([, x]) => x.status === 'planned' && x.date >= t).map(([k, x]) => x.date + ' ' + k),
      soonest = next.map((x) => x.slice(0, 10)).sort()[0];
    if (soonest) {
      // The day buttons reach two weeks ahead.
      const near = soonest <= plus(t, 13);
      must(
        near
          ? v.days.length === 1 && next.includes(v.days[0]) && v.days[0].startsWith(soonest)
          : !v.days.length,
        `the next training is ${v.days}, not ${soonest}`,
      );
      must(
        next.some((x) => x.startsWith(soonest) && v.head.startsWith(d.plan[x.slice(11)].title)),
        `the top says ${v.head}`,
      );
    }
    v.lanes.forEach((l, i) => {
      const on = plus(v.week, i),
        want = [
          ...plan
            .filter(([, x]) => x.date === on)
            .map(([, x]) =>
              [
                x.title,
                x.status === 'done'
                  ? 'Done'
                  : x.status === 'skipped'
                    ? 'Dropped'
                    : on < t
                      ? 'Not done'
                      : x.garmin === 'synced'
                        ? 'In Garmin'
                        : 'Waiting for Garmin',
              ].join('|'),
            ),
          ...A.filter(([k, a]) => a.date === on && !used.has(k)).map(
            ([, a]) => a.name.replace(/^Plan · /, '') + '|Done',
          ),
        ];
      must(
        JSON.stringify([...l].sort()) === JSON.stringify(want.sort()),
        `the week shows ${JSON.stringify(l)} on ${on}, but the file has ${JSON.stringify(want)}`,
      );
    });
    const when = new Map(A.map(([k, a]) => [k, a.date + (a.time || '')])),
      order = [...when.values()].sort().reverse().slice(0, v.shown);
    must(
      JSON.stringify(v.list.map((k) => when.get(k))) === JSON.stringify(order),
      'the training log does not show the newest trainings',
    );
    const sum = A.filter(([, a]) => a.date >= monday(t) && a.date <= t).reduce((n, [, a]) => n + +a.min, 0);
    must(
      v.now === (sum ? (sum / 60).toFixed(1) : '0'),
      `this week shows ${v.now} hours, but it was ${sum} minutes`,
    );
  };

  let step = -1;
  try {
    await enter();
    await calm();
    for (const i of only || [...Array(STEPS).keys()]) {
      step = i;
      R = random(seed * 1e5 + i);
      const name = pick(names);
      offered = taken = false;
      // The clock moves a little between steps, as it does for a person.
      ahead += 4000;
      if (!hub.online && R() < 0.2) hub.online = true;
      await ctx.clock.setSystemTime(new Date(now()));
      await enter();
      if (!['any', 'keys', 'reload', 'time', 'job', 'calendar', 'train', 'network', 'race'].includes(name))
        await shut();
      const what = await acts[name]();
      if (what != null) did[name] = (did[name] || 0) + 1;
      if (what != null) history.push(`${i} ${name}: ${String(what).replace(/\s+/g, ' ')}`);
      if (process.env.LOG && what != null) console.log(history.at(-1));
      await calm();
      const live = (await where()) === 'app';
      must(!errors.length, 'page error: ' + errors[0]);
      let d = file();
      if (!live) continue;
      const read = hub.online && R() < 0.7;
      if (read) {
        for (const p of i % 6 ? [page] : pages.filter(Boolean)) {
          if ((await where(p)) !== 'app') continue;
          hub.mode = hub.mode === 'get500' ? '' : hub.mode;
          await p.evaluate(() => db.retry());
          await calm(p);
          // Reading may bring something to save, such as sets that were still waiting.
          d = file();
          if ((await where(p)) === 'app') await view(p, d);
        }
      } else await view(page);
      must(!errors.length, 'page error: ' + errors[0]);
    }
    return { did };
  } catch (e) {
    return {
      step,
      message: e.message
        .split('\n')
        .slice(0, e instanceof Broken ? 1 : 12)
        .join('\n'),
      history,
      stack: e.stack,
    };
  } finally {
    if (process.env.KEEP) fs.writeFileSync(process.env.KEEP, hub.text);
    await ctx.close();
  }
}

(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const browser = await chromium.launch(),
    only = process.env.ONLY?.split(',').map(Number),
    start = Date.now();
  let failed = 0;
  if (!JOB) console.log('note  without TRAINING_SYNC the Garmin job takes no part');
  for (const seed of SEEDS) {
    const bad = await play(browser, seed, only);
    if (!bad.message) {
      console.log(`ok    seed ${seed}, ${only?.length || STEPS} steps`);
      if (process.env.LOG) console.log(bad.did);
      continue;
    }
    failed++;
    console.log(`FAIL  seed ${seed}, step ${bad.step}: ${bad.message}`);
    if (process.env.SHRINK) {
      // Leaves out smaller and smaller pieces while the failure stays the same.
      const kind = (m) => m.replace(/\d[\d-]*|run|gym/g, '#').slice(0, 45);
      let list = (only || [...Array(STEPS).keys()]).filter((i) => i <= bad.step),
        last = bad;
      for (let size = Math.ceil(list.length / 2); size; size = size > 1 ? Math.ceil(size / 2) : 0)
        for (let at = 0; at < list.length;) {
          const less = list.filter((_, i) => i < at || i >= at + size),
            r = less.length ? await play(browser, seed, less) : {};
          if (r.message && kind(r.message) === kind(bad.message)) {
            list = less.filter((i) => i <= r.step);
            last = r;
          } else at += size;
        }
      console.log(
        `      ONLY=${list.join(',')}\n      ${last.message}\n      ${last.history.join('\n      ')}`,
      );
    } else console.log('      ' + bad.history.slice(-12).join('\n      '));
  }
  await browser.close();
  server.close();
  job?.kill();
  process.exitCode = failed ? 1 : 0;
  console.log(`${failed ? failed + ' failed' : 'all good'}, ${Math.round((Date.now() - start) / 1000)} s`);
})();
