// Browser test of the line about a training that just came in, and of gym sets that must never get lost.
// Made-up data and a stand-in for GitHub's API. Run: node tests/arrived.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8126,
  shots = process.argv[3];
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  webp: 'image/webp',
  woff2: 'font/woff2',
};
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0],
    file = path.join(root, name === '/' ? 'index.html' : name);
  try {
    const body = fs.readFileSync(file);
    r.setHeader('content-type', types[file.split('.').pop()] || 'text/plain');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
const run = (date, more) => ({
  date,
  time: '10:00',
  kind: 'run',
  name: 'Run',
  min: 40,
  km: 6.2,
  hr: 135,
  max: 150,
  easyMin: 35,
  hardMin: 0,
  src: 'garmin',
  ...more,
});
const plan = (date, kind, title, more) => ({
  date,
  kind,
  title,
  min: 40,
  status: 'planned',
  garmin: 'synced',
  steps: ['5 min warm-up', 'Row 3 × 8', 'Barbell squat 2 × 5'],
  why: 'Example reason.',
  ...more,
});
const NOW = '2026-12-22T13:00:00+01:00',
  H = 36e5;
let browser;
// A phone that is logged in. `hub` is GitHub: `down` cuts the connection, `slow` makes saves wait.
async function phone(acts, plans, { width = 360, height = 640 } = {}) {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json')));
  data.app.garmin.acts = acts;
  data.app.lifts.rows = [];
  data.plan = plans;
  const hub = { text: JSON.stringify(data), sha: 1, puts: 0, errors: [] };
  hub.data = () => JSON.parse(hub.text);
  hub.edit = (f) => {
    const d = hub.data();
    f(d);
    hub.text = JSON.stringify(d);
    hub.sha++;
  };
  const ctx = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width, height },
    hasTouch: true,
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await require('./show-all')(ctx);
  await ctx.clock.setFixedTime(new Date(NOW));
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(),
      headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      answer = (status, body) =>
        route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (hub.down) return route.abort('internetdisconnected');
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
    if (q.method() === 'GET')
      return answer(200, { sha: 's' + hub.sha, content: Buffer.from(hub.text).toString('base64') });
    if (hub.slow) await hub.slow;
    hub.puts++;
    hub.text = Buffer.from(q.postDataJSON().content, 'base64').toString();
    return answer(200, { content: { sha: 's' + ++hub.sha } });
  });
  const visit = async () => {
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => hub.errors.push(e.message));
    await page.addInitScript(() => sessionStorage.setItem('training-session', 'good'));
    await page.goto(`http://localhost:${port}/`);
    await loaded(page);
    return page;
  };
  return { hub, ctx, visit, page: await visit() };
}
const loaded = async (page) => {
  await page.waitForSelector('#main:not([hidden])');
  await page.waitForFunction(() => $('list').children.length || !S.acts.size, null, { polling: 50 });
};
const reload = async (page) => {
  await page.reload();
  await loaded(page);
};
const text = async (page, s) => (await page.textContent(s)).replace(/\s+/g, ' ').trim();
const until = (page, f, x) => page.waitForFunction(f, x, { polling: 50 });
const shot = async (page, n) => {
  if (!shots) return;
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(shots, n + '.png') });
};
// Presses in the bar. A second tap within a moment is taken as a slip, so wait as a person would.
const bar = async (page, what) => {
  await page.waitForTimeout(400);
  await page.click(`#gbar [data-g="${what}"]`);
};
const ticks = (page) => page.locator('#gd .gsets [aria-pressed="true"]').count();
const come = (page) => page.isVisible('#came');

const checks = {
  async 'a run that came in is asked about once, and the next training stays in view'() {
    for (const width of [320, 360, 390]) {
      const { page, hub, ctx } = await phone(
        { a: run('2026-12-20'), b: run('2026-12-22', { km: 6.24 }) },
        {
          e: plan('2026-12-22', 'run', 'Easy 6 km', { status: 'done', doneBy: 'b' }),
          n: plan('2026-12-24', 'gym', 'Gym A'),
        },
        { width },
      );
      assert.match(
        await text(page, '#came'),
        /^Your run came in: 6\.2 km in 40 minutes\. See it ?How did it feel\?/,
      );
      assert.equal(await page.locator('[data-came]').count(), 4);
      const low = await page.$eval('#days', (e) => e.getBoundingClientRect().bottom);
      assert.ok(low <= 640, `the days end at ${low} at ${width}`);
      assert.deepEqual(
        await page.$$eval('#came button', (b) =>
          b.filter((x) => x.offsetHeight < 44 || x.scrollWidth > x.clientWidth).map((x) => x.textContent),
        ),
        [],
      );
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await shot(page, 'came-' + width);
      if (width === 360) {
        await page.click('#came .copen');
        assert.equal(await text(page, '#tdh'), 'Easy 6 km');
        await page.click('#td [data-close]');
      }
      await page.click('[data-came="3"]');
      await page.waitForSelector('#came [role="status"]');
      assert.match(await text(page, '#came'), /Saved\. It really was an easy run: .* 35 of 40 minutes\. ?OK/);
      assert.equal(hub.data().app.garmin.acts.b.effort, 3);
      assert.equal(hub.puts, 1, 'asking and seeing cost no save');
      await shot(page, 'came-after-' + width);
      await page.click('#came [data-no]');
      assert.equal(await come(page), false, 'the older run does not queue up');
      await reload(page);
      assert.equal(await come(page), false);
      assert.deepEqual(hub.errors, []);
      await ctx.close();
    }
  },
  async 'not now stays on the device and costs no save, and an answer clears every device'() {
    const { page, hub, ctx, visit } = await phone({ b: run('2026-12-21') }, {});
    assert.match(await text(page, '#came'), /^Your run from yesterday came in/);
    await page.click('#came [data-no]');
    assert.equal(await come(page), false);
    await reload(page);
    assert.equal(await come(page), false);
    assert.equal(hub.puts, 0);
    // A newer one is asked about again.
    hub.edit((d) => (d.app.garmin.acts.c = run('2026-12-22')));
    await reload(page);
    assert.equal(await come(page), true);
    const other = await visit();
    assert.equal(await come(other), true);
    await page.click('[data-came="5"]');
    await until(page, () => $('came').hidden || $('came').querySelector('[role]'));
    await other.evaluate(() => dispatchEvent(new Event('online')));
    await until(other, () => $('came').hidden);
    assert.deepEqual(hub.errors, []);
    await ctx.close();
  },
  async 'a failed answer keeps the question'() {
    const { page, hub } = await phone({ b: run('2026-12-22') }, {});
    hub.down = true;
    await page.click('[data-came="5"]');
    await until(page, () => /did not save/.test($('msg').textContent));
    await until(page, () => $('came').querySelectorAll('[aria-pressed="false"]').length === 4);
    hub.down = false;
    await page.click('[data-came="5"]');
    await until(page, () => S.acts.get('b').effort === 5);
  },
  async 'very hard: the next hard session moves with one tap'() {
    const { page, hub, ctx } = await phone(
      { b: run('2026-12-22') },
      { h: plan('2026-12-23', 'run', 'Intervals', { hard: true }), g: plan('2026-12-24', 'gym', 'Gym A') },
    );
    await page.click('[data-came="9"]');
    await page.waitForSelector('#came [data-day]');
    assert.match(
      await text(page, '#came'),
      /Intervals is tomorrow, and that makes two hard days in a row\. ?Move it to Saturday ?Not now/,
    );
    await shot(page, 'came-ease');
    await page.click('#came [data-day]');
    await until(page, () => /Intervals is now on Saturday/.test($('msg').textContent));
    assert.ok(await page.isHidden('#came'));
    assert.equal(hub.data().plan.h.date, '2026-12-26');
    await page.click('#msg button');
    await until(page, () => S.plan.get('h').date === '2026-12-23');
    assert.deepEqual(hub.errors, []);
    await ctx.close();
  },
  async 'who is asked, and what is said'() {
    const { page } = await phone({}, {});
    const r = await page.evaluate(
      ([a, p]) => {
        const T = '2026-12-22',
          now = (acts, no) => Arrived.latest(new Map(Object.entries(acts)), T, no),
          say = (act, ses, more = {}) =>
            Arrived.useful(
              new Map(
                Object.entries({ s: ses && { ...p, ...ses, status: 'done', doneBy: 'x' }, ...more }).filter(
                  ([, v]) => v,
                ),
              ),
              new Map([['x', { ...a, ...act }]]),
              'x',
              T,
            );
        return {
          none: [
            now({}),
            now({ x: { ...a, date: '2026-12-19' } }),
            now({ x: { ...a, effort: 5 } }),
            now({ x: { ...a, src: 'you' } }),
            now({ x: { ...a, date: '2026-12-23' } }),
            now({ x: a }, 'x'),
            now({ x: { ...a, time: '08:00' }, y: { ...a, effort: 3 } }),
          ],
          some: [now({ x: a, y: { ...a, date: '2026-12-21' } }), now({ x: { ...a, date: '2026-12-20' } })],
          calm: say({ effort: 3 }, {}),
          tired: say({ effort: 7 }, {}),
          mid: say({ effort: 5, easyMin: 25 }, {}),
          fast: say({ effort: 5, easyMin: 8 }, {}),
          sharp: say({ effort: 7, easyMin: 8, hardMin: 14 }, { hard: true }),
          unsure: say({ effort: 5, easyMin: 8, note: 'heart rate is an estimate' }, {}),
          alone: say({ effort: 5 }),
          two: say({ effort: 9 }, {}, { t: { ...p, date: '2026-12-23', hard: true, title: 'Intervals' } }),
          lines: [
            Arrived.line({ kind: 'gym', date: T, min: 73, km: 1 }, T),
            Arrived.line({ kind: 'cardio', date: '2026-12-20', min: 20 }, T),
          ],
        };
      },
      [run('2026-12-22'), plan('2026-12-22', 'run', 'Easy')],
    );
    assert.deepEqual(r.none, ['', '', '', '', '', '', '']);
    assert.deepEqual(r.some, ['x', 'x']);
    assert.match(r.calm, /really was an easy run/);
    assert.match(r.tired, /stayed easy .* even though it felt hard/);
    assert.match(r.mid, /25 of 40 minutes\. A slower start/);
    assert.match(r.fast, /8 of 40 minutes\. Start the next easy run a little slower/);
    assert.match(r.sharp, /^You spent 14 minutes/);
    assert.equal(r.unsure, '', 'nothing about a heart rate that was not measured');
    assert.equal(r.alone, '');
    assert.match(r.two, /^Intervals is tomorrow, and that makes two hard days/);
    assert.deepEqual(r.lines, [
      'Your gym session came in: 1\u00a0h\u00a013\u00a0min.',
      'Your training from Sunday came in: 20 minutes.',
    ]);
  },
  async 'gym leads to the sets, and then says what got better'() {
    const gym = { date: '2026-12-22', kind: 'gym', name: 'Gym session', km: null };
    const { page, hub } = await phone(
      { b: run('2026-12-22', gym) },
      {
        old: plan('2026-12-15', 'gym', 'Gym A', {
          status: 'done',
          sets: [{ n: 'Row', kg: 40, reps: [8, 8, 8], goal: 8, of: 3 }],
        }),
        g: plan('2026-12-22', 'gym', 'Gym A', { status: 'done', doneBy: 'b' }),
      },
    );
    await page.click('[data-came="7"]');
    await page.waitForSelector('#came [data-sets]');
    assert.match(
      await text(page, '#came'),
      /Add your sets while you still remember them\. ?Log your sets ?Not now/,
    );
    await shot(page, 'came-gym');
    await page.click('#came [data-sets]');
    await bar(page, 'all');
    assert.match(await text(page, '#gbar'), /^Barbell squat ?Set 1 of 2, 5 reps, no weight yet/);
    await page.click('[data-g="kg"][data-i="1"][data-v="1"]');
    assert.match(await text(page, '#gbar'), /5 reps, 20 kg/, 'an empty bar to begin with');
    await bar(page, 'all');
    await bar(page, 'save');
    await until(page, () => /went up/.test($('came').textContent));
    assert.match(await text(page, '#came'), /Row went up 2\.5 kg since last time/);
    assert.equal(hub.puts, 2);
    assert.deepEqual(hub.errors, []);
  },
  async 'the bar takes a slip, an undo and another order'() {
    const { page, hub, ctx } = await phone(
      {},
      { r: plan('2026-12-22', 'run', 'Easy 5 km'), g: plan('2026-12-22', 'gym', 'Gym A') },
      { width: 320, height: 568 },
    );
    assert.equal(await text(page, '#nsets'), 'Log Gym A sets', 'a run on the same day does not hide the gym');
    assert.ok(await page.isVisible('#ndone'));
    await page.click('#nsets button');
    await page.waitForTimeout(400);
    await page.dblclick('#gbar [data-g="next"]');
    assert.equal(await ticks(page), 1, 'a double tap is one set');
    await bar(page, 'all');
    assert.equal(await ticks(page), 3);
    await bar(page, 'undo');
    assert.equal(await ticks(page), 1);
    await page.click('[data-g="set"][data-i="1"][data-v="0"]');
    assert.match(await text(page, '#gbar'), /^Barbell squat ?Set 2 of 2/, 'stays with the one you are on');
    await page.click('#gd input[data-i="1"]');
    await page.keyboard.type('77.5');
    assert.equal(await page.inputValue('#gd input[data-i="1"]'), '77.5');
    await page.fill('#gd input[data-i="1"]', '80');
    await page.click('#gd input[data-i="1"]');
    await page.keyboard.type('90');
    assert.equal(await page.inputValue('#gd input[data-i="1"]'), '90', 'typing replaces the weight');
    await bar(page, 'next');
    assert.match(await text(page, '#gbar'), /^Row ?Set 2 of 3/);
    // The bar never covers the exercise it is about, nor the last buttons.
    await page.waitForTimeout(500);
    const seen = await page.evaluate(() => {
      const b = $('gbar').getBoundingClientRect(),
        sets = document.querySelector('[data-part="0"] .gsets').getBoundingClientRect();
      $('gd').scrollTop = 1e4;
      return [
        sets.bottom <= b.top,
        $('gd').querySelector('.btns').getBoundingClientRect().bottom <=
          $('gbar').getBoundingClientRect().top,
      ];
    });
    assert.deepEqual(seen, [true, true]);
    await shot(page, 'bar-320');
    // On a taller phone nothing else may stick to the bottom and hide the button for the next set.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const top of [0, 300, 1e4])
      assert.ok(
        await page.evaluate((y) => {
          $('gd').scrollTop = y;
          return [...$('gbar').querySelectorAll('button')].every((b) => {
            const r = b.getBoundingClientRect();
            return b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
          });
        }, top),
        'the buttons in the bar can be pressed, scrolled to ' + top,
      );
    assert.deepEqual(hub.errors, []);
    await ctx.close();
  },
  async 'a phone that closes the page, and a lost connection, lose nothing'() {
    const { page, hub, ctx, visit } = await phone({}, { g: plan('2026-12-22', 'gym', 'Gym A') });
    await page.click('#nsets button');
    await bar(page, 'next');
    await bar(page, 'next');
    await reload(page);
    await page.waitForSelector('#gd[open]');
    assert.equal(await ticks(page), 2, 'open again by itself');
    // The whole app is thrown away, so sessionStorage is gone too.
    await page.close();
    const p2 = await visit();
    await p2.waitForSelector('#gd[open]');
    assert.equal(await ticks(p2), 2);
    // Coming back to the page with newer data does not touch what is open.
    hub.edit((d) => (d.app.summary.headline = 'New'));
    await p2.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await until(p2, () => S.app.get('summary').headline === 'New');
    assert.equal(await ticks(p2), 2);
    // Closed on purpose: it does not open by itself, and the button says where you were.
    await p2.click('#gd [data-close]');
    await reload(p2);
    assert.equal(await p2.isVisible('#gd'), false);
    assert.equal(await text(p2, '#nsets'), 'Continue your sets');
    await p2.click('#nsets button');
    await bar(p2, 'next');
    await bar(p2, 'all');
    hub.down = true;
    await bar(p2, 'save');
    await until(p2, () => /when you are back online/.test(document.querySelector('#gd .err').textContent));
    await shot(p2, 'gym-offline');
    assert.equal(hub.data().plan.g.sets, undefined);
    // The page is thrown away while there is still no connection. Later it saves without a tap.
    await p2.close();
    hub.down = false;
    const p3 = await visit();
    await until(p3, () => S.plan.get('g').sets?.length === 2);
    assert.deepEqual(
      hub.data().plan.g.sets.map((x) => x.reps),
      [
        [8, 8, 8],
        [5, 5],
      ],
    );
    assert.equal(await p3.evaluate(() => Object.keys(localStorage).filter((k) => /sets-/.test(k)).length), 0);
    assert.deepEqual(hub.errors, []);
    await ctx.close();
  },
  async 'back online with the sets still open: saved, and you can go on'() {
    const { page, hub } = await phone({}, { g: plan('2026-12-22', 'gym', 'Gym A') });
    await page.click('#nsets button');
    await bar(page, 'next');
    hub.down = true;
    await page.click('#gd .btns [data-g="save"]');
    await until(page, () => /back online/.test(document.querySelector('#gd .err').textContent));
    hub.down = false;
    await page.evaluate(() => dispatchEvent(new Event('online')));
    await until(page, () => S.plan.get('g').sets?.length === 1);
    assert.ok(await page.isVisible('#gd'));
    // A set ticked while a slow save is on its way is kept, and the window stays open for it.
    let go;
    hub.slow = new Promise((ok) => (go = ok));
    await bar(page, 'next');
    await page.click('#gd .btns [data-g="save"]');
    await bar(page, 'next');
    go();
    await until(page, () => S.plan.get('g').sets[0].reps.length === 2);
    assert.ok(await page.isVisible('#gd'));
    assert.equal(await ticks(page), 3);
    await page.click('#gd .btns [data-g="save"]');
    await page.waitForSelector('#gd', { state: 'hidden' });
    assert.equal(hub.data().plan.g.sets[0].reps.length, 3);
    assert.deepEqual(hub.errors, []);
  },
  async 'sets you forgot to save are saved later, but never over newer ones'() {
    const { page, hub, ctx } = await phone({}, { g: plan('2026-12-22', 'gym', 'Gym A') });
    const at = Date.parse(NOW),
      leave = (when) =>
        page.evaluate(
          (at) =>
            localStorage.setItem(
              'training-sets-g',
              JSON.stringify({ at, ex: [{ n: 'Row', kg: 50, r: [8, 6, ''] }] }),
            ),
          when,
        );
    await leave(at - H);
    await reload(page);
    await page.waitForTimeout(300);
    assert.equal(hub.puts, 0, 'you may still be in the gym');
    await leave(at - 4 * H);
    await reload(page);
    await until(page, () => S.plan.get('g').sets);
    const g = hub.data().plan.g;
    assert.deepEqual(g.sets, [{ n: 'Row', kg: 50, reps: [8, 6], goal: 8, of: 3 }]);
    assert.equal(Date.parse(g.setsAt), at - 4 * H, 'the time of the sets, which the Garmin job goes by');
    await leave(at - 5 * H);
    await reload(page);
    await page.waitForTimeout(300);
    assert.equal(hub.puts, 1);
    assert.equal(await page.evaluate(() => localStorage.getItem('training-sets-g')), null);
    // The watch says the session is over: no need to wait for hours.
    hub.edit((d) => {
      delete d.plan.g.sets;
      delete d.plan.g.setsAt;
      d.plan.g.status = 'done';
    });
    await leave(at - H);
    await reload(page);
    await until(page, () => S.plan.get('g').sets);
    // Logging out saves too, and leaves nothing behind.
    await leave(at + 1);
    await page.evaluate(() => (S.plan.get('g').setsAt = null));
    await page.click('#lock');
    await page.waitForSelector('#setup:not([hidden])');
    assert.equal(hub.puts, 3);
    assert.equal(await page.evaluate(() => localStorage.getItem('training-sets-g')), null);
    assert.deepEqual(hub.errors, []);
    await ctx.close();
  },
};
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  browser = await chromium.launch();
  let failed = 0;
  for (const [name, f] of Object.entries(checks)) {
    try {
      await f();
      console.log('ok    ' + name);
    } catch (e) {
      failed++;
      console.log('FAIL  ' + name + '\n      ' + String(e.stack).split('\n').slice(0, 14).join('\n      '));
    }
    await Promise.all(browser.contexts().map((c) => c.close()));
  }
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
  console.log(failed ? failed + ' failed' : 'all good');
})();
