// Browser test of logging gym sets and the time trial line, with made-up data.
// Run: node tests/gym.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8123,
  shots = process.argv[3];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', webp: 'image/webp' };
const server = http.createServer((q, r) => {
  const file = path.join(root, q.url === '/' ? 'index.html' : q.url.split('?')[0]);
  try {
    r.setHeader('content-type', types[file.split('.').pop()] || 'text/plain');
    r.end(fs.readFileSync(file));
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
const steps = [
  '5 min warm-up',
  'Bench press 3 × 8, rest 2 min',
  'Pull-up 3 × 6',
  'Split squat 2 sets per side',
  'Plank 3 × 30 sec',
];
const gym = (date, more) => ({
  date,
  kind: 'gym',
  title: 'Gym A',
  min: 50,
  status: 'planned',
  steps,
  why: 'Example reason.',
  ...more,
});
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json')));
  data.plan = {
    old: gym('2026-12-15', { title: 'Gym B' }),
    now: gym('2026-12-22', { extra: 'keep me' }),
    soon: gym('2026-12-24'),
    run: { date: '2027-01-17', kind: 'run', title: '5 km time trial', min: 40, status: 'planned' },
  };
  data.app.lifts.rows.push({ n: 'Pull-up', day: 'A', last: 'Bodyweight', sets: '3 × 5', next: '3 × 6' });
  let file = JSON.stringify(data),
    sha = 1,
    fail = false;
  const saved = () => JSON.parse(file);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width: 360, height: 740 },
    hasTouch: true,
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await require('./show-all')(ctx);
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(),
      headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      answer = (status, body) =>
        route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
    if (q.method() === 'GET')
      return answer(200, { sha: 's' + sha, content: Buffer.from(file).toString('base64') });
    if (fail) return answer(500, {});
    file = Buffer.from(q.postDataJSON().content, 'base64').toString();
    return answer(200, { content: { sha: 's' + ++sha } });
  });
  const page = await ctx.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => /Content Security/.test(m.text()) && errors.push(m.text()));
  const shot = (n) => shots && page.screenshot({ path: path.join(shots, n + '.png') });
  const enter = async () => {
    await page.goto(`http://localhost:${port}/`);
    await page.waitForSelector('#main:not([hidden])');
    await page.waitForFunction(() => document.querySelector('#lifts').children.length, null, { polling: 50 });
  };
  const open = async (id) => {
    await page.click(`#lanes [data-s="${id}"], #nopen[data-s="${id}"]`);
    await page.click('#sbody [data-sets]');
  };
  const set = (i, k) => page.click(`[data-g="set"][data-i="${i}"][data-v="${k}"]`);
  await page.addInitScript(() => sessionStorage.setItem('training-session', 'good'));
  await enter();
  assert.equal(
    await page.textContent('#goal'),
    '5 km time trial on Sunday 17 January, in about 4 weeks. You have 2 trainings before it.',
  );
  assert.equal(await page.textContent('#lnote'), 'Example lifts.');

  // Reading the plan
  const read = await page.evaluate(() =>
    ['Row 3x8-10', '3 × 4 min hard', 'Plank 3 × 30 sec', 'Walking lunges', 'Lunge 3 sets per side'].map(
      Gym.read,
    ),
  );
  assert.deepEqual(read, [
    { n: 'Row', of: 3, goal: 8, more: 'Up to 10 reps' },
    null,
    null,
    null,
    { n: 'Lunge', of: 3, goal: null, more: 'Per side' },
  ]);

  // Not before the day itself
  await page.click('#lanes [data-s="soon"]');
  assert.equal(await page.locator('#sbody [data-sets]').count(), 0);
  await page.click('#sd [data-close]');

  await page.click('#nopen');
  await shot('gym-workout');
  await page.click('#sbody [data-sets]');
  assert.equal(await page.locator('#gd section').count(), 3);
  assert.equal(await page.inputValue('#gd input[data-i="0"]'), '62.5', 'starts at the weight in the plan');
  assert.equal(await page.inputValue('#gd input[data-i="1"]'), '0', 'bodyweight');
  assert.equal(await page.inputValue('#gd input[data-i="2"]'), '', 'unknown stays empty');
  await page.waitForTimeout(300);
  await page.click('#gd .btns [data-g="save"]');
  assert.match(await page.textContent('#gd .err'), /at least one set/);
  // What went wrong shows right above the buttons, and the bar for the next set does not hide it.
  const bar = await page.evaluate(() => {
    const r = (q) => document.querySelector('#gd ' + q).getBoundingClientRect();
    return { err: r('.err'), btns: r('.btns'), next: r('#gbar') };
  });
  assert.ok(
    bar.err.height > 0 &&
      bar.err.top >= 0 &&
      bar.err.bottom <= bar.next.top &&
      bar.btns.top - bar.err.bottom < 30,
    JSON.stringify(bar),
  );
  for (const k of [0, 1, 2]) await set(0, k);
  await page.click('[data-g="rep"][data-i="0"][data-v="-1"]');
  await page.click('[data-g="kg"][data-i="0"][data-v="-1"]');
  await set(2, 0);
  await shot('gym-sets');
  for (const width of [320, 360, 768]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok(await page.$eval('#gd', (d) => d.scrollWidth <= d.clientWidth), `sideways scroll at ${width}`);
    const small = await page.$$eval('#gd button, #gd input', (b) =>
      b.filter((x) => x.offsetWidth < 44 || x.offsetHeight < 44).map((x) => x.outerHTML),
    );
    assert.deepEqual(small, []);
  }
  await page.setViewportSize({ width: 360, height: 740 });

  // The phone reloads the page halfway: nothing is lost
  await enter();
  await page.waitForSelector('#gd[open]');
  assert.equal(await page.locator('#gd .gsets [aria-pressed="true"]').count(), 4);
  assert.equal(await page.inputValue('#gd input[data-i="0"]'), '60');

  fail = true;
  await page.click('[data-g="save"]');
  await page.waitForFunction(() => document.querySelector('#gd .err').textContent, null, { polling: 50 });
  assert.match(await page.textContent('#gd .err'), /did not save.*still here/);
  fail = false;
  await page.click('[data-g="save"]');
  await page.waitForSelector('#gd', { state: 'hidden' });
  const p = saved().plan.now;
  assert.deepEqual(p.sets, [
    { n: 'Bench press', kg: 60, reps: [8, 8, 7], goal: 8, of: 3 },
    { n: 'Split squat', kg: null, reps: [null], goal: null, of: 2 },
  ]);
  assert.deepEqual([p.status, p.extra, p.steps.length], ['planned', 'keep me', 5]);
  assert.deepEqual(saved().acts, {}, 'sets never count as a second training');
  await page.waitForFunction(() => /22 Dec/.test(document.querySelector('#lifts').textContent), null, {
    polling: 50,
  });
  let lifts = await page.textContent('#lifts');
  assert.match(lifts, /Bench press.*60 kg8, 8, 7 on 22 DecSame weight, aim for 3 × 8/);
  assert.match(lifts, /Pull-up.*Bodyweight3 × 5/, 'a lift without new sets keeps its old row');

  // An earlier session logged later: compared by the day of training
  await page.evaluate(() => Gym.open('old'));
  await page.fill('#gd input[data-i="0"]', '55');
  for (const k of [0, 1, 2]) await set(0, k);
  for (const k of [0, 1, 2]) await set(1, k);
  await page.click('[data-g="save"]');
  await page.waitForSelector('#gd', { state: 'hidden' });
  await page.waitForFunction(() => /up 5 kg/.test(document.querySelector('#lifts').textContent), null, {
    polling: 50,
  });
  lifts = await page.textContent('#lifts');
  assert.match(lifts, /Pull-upGym BBodyweight6, 6, 6 on 15 Dec3 × 7/);
  await page.locator('#lifts').scrollIntoViewIfNeeded();
  await shot('gym-lifts');

  // Changing sets that were saved, and taking them all away again
  await open('now');
  for (const k of [0, 1, 2]) {
    await set(0, k);
    await set(0, k);
  }
  await set(2, 0);
  await set(2, 0);
  await page.click('[data-g="save"]');
  await page.waitForSelector('#gd', { state: 'hidden' });
  assert.deepEqual(saved().plan.now.sets, []);

  // Short on time: fewer sets, the same weights, and no advice to add weight after it
  assert.deepEqual(
    await page.evaluate(() =>
      [
        [4, 3, 3, 3],
        [3, 3, 3, 3, 3],
        [2, 1],
        [3, 3, 3, 3, 3, 3, 3, 3, 3],
      ].map(Gym.few),
    ),
    [
      [2, 2, 2, 2],
      [2, 2, 2, 1, 1],
      [2, 1],
      [1, 1, 1, 1, 1, 1, 1, 1, 1],
    ],
  );
  await open('now');
  const weight = await page.inputValue('#gd input[data-i="0"]'),
    count = () => page.locator('#gd [data-part="0"] .gsets button').count();
  assert.equal(await count(), 3);
  await set(0, 0);
  await page.click('[data-g="short"]');
  assert.equal(await count(), 2);
  assert.match(await page.textContent('#gd [data-part="0"] h3'), /2 × 8/);
  assert.equal(await page.inputValue('#gd input[data-i="0"]'), weight);
  assert.equal(
    await page.locator('#gd [data-part="0"] [aria-pressed="true"]').count(),
    1,
    'a done set stays',
  );
  assert.ok(
    !/Plank/.test(await page.textContent('#gmore')) && /warm-up/.test(await page.textContent('#gmore')),
  );
  await shot('gym-short');
  await enter();
  await page.waitForSelector('#gd[open]');
  assert.equal(await count(), 2, 'still short after a reload');
  await page.click('[data-g="short"]');
  assert.equal(await count(), 3);
  await page.click('[data-g="short"]');
  await set(0, 1);
  await page.click('[data-g="save"]');
  await page.waitForSelector('#gd', { state: 'hidden' });
  assert.deepEqual(saved().plan.now.sets, [
    { n: 'Bench press', kg: +weight, reps: [8, 8], goal: 8, of: 3, short: true },
  ]);
  await page.waitForFunction(() => /short session/.test(document.querySelector('#lifts').textContent), null, {
    polling: 50,
  });
  assert.match(await page.textContent('#lifts'), /8, 8 on 22 Dec, short session.*?Same weight, 3 × 8/);

  // The rest from the plan: only between sets of an exercise that has one, counted from the clock, silent
  assert.deepEqual(
    await page.evaluate(() =>
      [
        'Rest 2 min',
        'heavy, rest 90 sec',
        'rest 2-3 min',
        'Rest 1.5 min',
        'rest 45 s',
        'Rest 2 sets',
        'rest 90 min',
        '',
      ].map(Gym.pause),
    ),
    [120, 90, 120, 90, 45, 0, 0, 0],
  );
  const line = () => page.textContent('#gbar p'),
    begin = new Date('2026-12-22T14:00:00+01:00').getTime(),
    clock = (s) => ctx.clock.setFixedTime(begin + s * 1000),
    shows = (t) =>
      page.waitForFunction((t) => document.querySelector('#gbar p').textContent.includes(t), t, {
        polling: 50,
        timeout: 3000,
      }),
    next = async () => {
      await page.waitForTimeout(400);
      await page.click('#gbar [data-g="next"]');
    },
    height = () => page.$eval('#gbar', (b) => b.offsetHeight);
  await clock(0);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => Gym.open('old'));
  for (const k of [0, 1, 2]) {
    await set(0, k);
    await set(0, k);
  }
  assert.equal(await line(), 'Bench pressSet 1 of 3, 8 reps, 55 kg', 'no rest before the first set');
  const high = await height();
  await next();
  assert.equal(await line(), 'Bench pressRest 2:00, 8 reps, 55 kg');
  assert.equal(await height(), high, 'the bar stays as high as it was at 320 px');
  await shot('gym-rest-320');
  await page.$eval('#gbar .ink', (b) => (b.mine = true));
  await clock(35);
  await shows('Rest 1:25');
  assert.ok(await page.$eval('#gbar .ink', (b) => b.mine), 'counting never redraws the buttons');
  await enter();
  await page.waitForSelector('#gd[open]');
  await clock(61);
  await shows('Rest 0:59');
  await page.click('[data-g="kg"][data-i="0"][data-v="1"]');
  await shows('Rest 0:59, 8 reps, 57.5 kg');
  await clock(1200);
  await shows('Set 2 of 3, 8 reps');
  await next();
  await shows('Rest 2:00');
  await next();
  await shows('Split squatSet 1 of 2');
  await page.waitForTimeout(400);
  await page.click('#gbar [data-g="undo"]');
  await shows('Set 3 of 3');
  await page.click('#gd [data-close]');
  await page.setViewportSize({ width: 360, height: 740 });
  await page.evaluate(() => localStorage.clear());

  // Names are shown as text, never as code
  const evil = saved();
  evil.plan.now.steps = ['<img src=x onerror=alert()> press 3 × 8'];
  evil.plan.now.sets = [
    { n: '<img src=x onerror=alert()> press', kg: '"><i id="bad">', reps: ['<i id="bad">'], of: 1 },
  ];
  file = JSON.stringify(evil);
  sha++;
  await enter();
  await open('now');
  assert.equal(await page.locator('#gd img, #bad').count(), 0);
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
