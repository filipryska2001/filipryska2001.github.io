// Browser test of one training's view and the short look back at a week, with made-up data only.
// Run: node tests/detail.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8124,
  shots = process.argv[3];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0],
    file = path.join(root, name === '/' ? 'index.html' : name);
  try {
    const body = fs.readFileSync(file);
    r.setHeader('content-type', types[file.split('.').pop()] || 'application/octet-stream');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
const run = (date, min, km, hr, more) => ({
  date,
  time: '10:00',
  kind: 'run',
  name: 'Run',
  min,
  km,
  hr,
  max: hr + 20,
  easyMin: 5,
  hardMin: min - 5,
  src: 'garmin',
  ...more,
});
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json')));
  data.app.garmin.acts = {
    r1: run('2026-11-03', 30, 5, 150),
    r2: run('2026-11-10', 30, 5.1, 151),
    odd: run('2026-11-12', 22, 5, 175, { name: '6x2 fast' }),
    long: run('2026-11-14', 60, 10, 150),
    guess: run('2026-11-15', 30, 5, 190, { note: 'heart rate is an estimate' }),
    r3: run('2026-11-17', 30, 4.9, 149),
    fit: run('2026-12-15', 27, 5, 150),
    fast: run('2026-12-17', 28, 5, 165, { hardMin: 14, name: '<img src=x onerror=boom()>' }),
    gym: {
      date: '2026-12-21',
      time: '18:00',
      kind: 'gym',
      name: 'Gym session',
      min: 60,
      hr: 110,
      max: 150,
      src: 'garmin',
    },
  };
  data.acts = {
    'you-1': { date: '2026-12-18', kind: 'gym', name: 'Gym session', min: 45, km: null, src: 'you' },
  };
  const base = { garmin: 'synced', garminName: '', steps: ['Bench press 3 × 8'], why: '', hard: false };
  data.plan = {
    a: {
      ...base,
      date: '2026-12-17',
      kind: 'run',
      title: 'Easy run',
      min: 30,
      status: 'done',
      doneBy: 'fast',
    },
    g: {
      ...base,
      date: '2026-12-21',
      kind: 'gym',
      title: 'Gym A',
      min: 60,
      status: 'done',
      doneBy: 'gym',
      sets: [{ n: 'Bench press', kg: 50, reps: [8, 8, null], goal: 8, of: 3 }],
    },
    b: { ...base, date: '2026-12-24', kind: 'run', title: 'Easy 5 km', min: 32, status: 'planned' },
  };
  let file = Buffer.from(JSON.stringify(data)),
    sha = 1,
    fail = false;
  const saved = () => JSON.parse(file);
  const browser = await chromium.launch(),
    ctx = await browser.newContext({
      reducedMotion: 'reduce',
      viewport: { width: 320, height: 700 },
      timezoneId: 'Europe/Copenhagen',
      locale: 'en-GB',
    }),
    at = (d) => ctx.clock.setFixedTime(new Date(d + 'T13:00:00+01:00'));
  await require('./show-all')(ctx);
  await at('2026-12-22');
  await ctx.route('https://api.github.com/**', async (route) => {
    const q = route.request(),
      headers = {
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': '*',
      },
      answer = (status, json) => route.fulfill({ status, headers, json });
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
    if (q.method() === 'GET') return answer(200, { sha: 's' + sha, content: file.toString('base64') });
    if (fail) return answer(422, {});
    file = Buffer.from(q.postDataJSON().content, 'base64');
    return answer(200, { content: { sha: 's' + ++sha } });
  });
  const page = await ctx.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n) => shots && page.screenshot({ path: path.join(shots, n + '.png') }),
    text = (s) => page.$eval(s, (e) => e.innerText.replace(/\s+/g, ' ')),
    said = (r) =>
      page.waitForFunction((s) => new RegExp(s).test(document.querySelector('#msg').textContent), r, {
        polling: 50,
      });
  await page.goto(`http://localhost:${port}/`);
  await page.fill('#tok', 'good');
  await page.fill('#p1', 'password-123');
  await page.fill('#p2', 'password-123');
  await page.click('#setup .ink');
  await page.waitForSelector('#main:not([hidden])');

  // What counts as similar, and what is said about it.
  const calc = await page.evaluate(() => {
    const like = (id) => Detail.similar(S.plan, S.acts, id).map(([k]) => k),
      say = (id) => Detail.compare(S.acts.get(id), Detail.similar(S.plan, S.acts, id)),
      vs = (min, hr) =>
        Detail.compare({ kind: 'run', min, km: 5, hr }, Detail.similar(S.plan, S.acts, 'fit')).text;
    return {
      fit: like('fit'),
      first: like('r1'),
      odd: like('odd'),
      gym: like('gym'),
      better: say('fit'),
      few: say('r2').text,
      guess: Detail.easy(S.acts.get('guess')),
      same: vs(30, 151),
      slow: vs(33, 140),
      tired: vs(30, 160),
      fast: vs(26, 165),
    };
  });
  assert.deepEqual(calc.fit, ['r3', 'guess', 'r2', 'r1'], 'no intervals and no other distances');
  assert.deepEqual([calc.first, calc.odd, calc.gym], [[], [], ['you-1']]);
  assert.match(calc.better.text, /36 seconds per km faster.*heart rate was about the same.*getting fitter/);
  assert.ok(calc.better.fitter);
  assert.equal(calc.few, '');
  assert.equal(calc.guess, null, 'an estimated heart rate is left out');
  assert.match(calc.same, /^About the same pace.*about the same\.$/);
  assert.match(calc.slow, /slower.*lower\. So it was an easier run/);
  assert.match(calc.tired, /same pace.*higher\. Hills/);
  assert.match(calc.fast, /faster.*higher\. So it was a harder run too/);

  // From the log: the numbers are there without tapping, and names from Garmin stay text.
  await page.click('#list [data-act="fast"]');
  await page.waitForSelector('#td[open]');
  assert.match(await text('#td'), /Easy run .*5\.0 km .*28 min .*5:36 per km .*165 bpm/);
  assert.match(await text('#td .split'), /^5 min Easy 9 min Steady 14 min Hard$/);
  assert.match(await text('#td'), /Steady is between easy and hard \(zone 3\)/);
  assert.match(await text('#td'), /The plan asked for an easy run/);
  assert.equal(await page.$$eval('#td tr.on', (a) => a.length), 1);
  assert.equal(await page.$$eval('#list img, #td img', (a) => a.length), 0);
  await page.waitForTimeout(300);
  await shot('detail-run-320');
  assert.ok(await page.$eval('#td', (e) => e.scrollWidth <= e.clientWidth), 'fits 320 px');
  assert.deepEqual(
    await page.$$eval('#td button, #td summary', (a) => a.filter((b) => b.offsetHeight < 44).length),
    0,
  );
  // One tap saves the effort and nothing else. A failed save takes the mark back.
  const was = saved().app.garmin.acts.fast;
  await page.click('#td [data-feel="7"]');
  await said('Saved how it felt');
  assert.deepEqual(saved().app.garmin.acts.fast, { ...was, effort: 7 });
  assert.equal(await page.getAttribute('#td [data-feel="7"]', 'aria-pressed'), 'true');
  fail = true;
  await page.click('#td [data-feel="3"]');
  await said('did not save');
  assert.equal(await page.getAttribute('#td [data-feel="3"]', 'aria-pressed'), 'false');
  assert.equal(await page.getAttribute('#td [data-feel="7"]', 'aria-pressed'), 'true');
  fail = false;
  await page.click('#td [data-close]');
  await page.click('#list [data-act="you-1"]');
  await page.click('#td [data-feel="5"]');
  await page.waitForFunction(() => S.acts.get('you-1').effort === 5, null, { polling: 50 });
  assert.equal(saved().acts['you-1'].effort, 5, 'also for one logged by hand');
  await page.click('#td [data-close]');
  // An estimated heart rate is never shown as measured.
  while (!(await page.$('#list [data-act="guess"]'))) await page.click('#more');
  await page.click('#list [data-act="guess"]');
  assert.match(await text('#td'), /only an estimate/);
  assert.doesNotMatch(await text('#td'), /190/);
  await page.click('#td [data-close]');
  // Zones that cannot be right are not drawn.
  await page.evaluate(() => {
    Object.assign(S.acts.get('fit'), { easyMin: 20, hardMin: 20 });
    Detail.open('fit');
  });
  assert.match(await text('#td'), /do not add up to the time of this run/);
  assert.equal(await page.$('#td .split'), null);
  await page.click('#td [data-close]');
  // After a very hard training, the hard session of the next day moves with one tap, and back with another.
  const swap = (f) => page.evaluate((f) => save('plan/b', f, 'update').then(() => db.commit()), f);
  await swap({ date: '2026-12-22', hard: true });
  await page.click('#lanes [data-s="g"]');
  assert.equal(await text('#ease'), '');
  await page.click('#td [data-feel="9"]');
  await page.waitForSelector('#ease button');
  assert.match(
    await text('#ease'),
    /^Easy 5 km is today, and that makes two hard days in a row\. Move it to tomorrow$/,
  );
  await page.waitForTimeout(300);
  await shot('detail-ease-320');
  const low = await page.evaluate(() => [
    $('ease').getBoundingClientRect().bottom,
    $('td').querySelector('.btns').getBoundingClientRect().top,
  ]);
  assert.ok(low[0] <= low[1], 'the buttons do not cover it');
  await page.click('#ease button');
  await said('Easy 5 km is now tomorrow');
  assert.ok(await page.isHidden('#td'));
  assert.equal(saved().plan.b.date, '2026-12-23');
  await page.click('#msg button');
  await said('is back today');
  assert.equal(saved().plan.b.date, '2026-12-22');
  await swap({ date: '2026-12-24', hard: false });
  // From the week: a finished session opens the training, with its sets.
  await page.click('#lanes [data-s="g"]');
  assert.match(await text('#td'), /Gym A .*Bench press 50 kg, 8, 8, ✓/);
  await page.click('#td [data-sets]');
  assert.ok((await page.isVisible('#gd')) && !(await page.isVisible('#td')));
  await page.click('#gd [data-close]');

  // The look back: not on a Tuesday, but there for a past week.
  assert.ok(await page.isHidden('#wrev'));
  await page.click('#prev');
  assert.match(
    await text('#wrev'),
    /You trained 1 h 40 min, with 2 runs and 1 gym session\. Went well: Your run on Tuesday took less effort.*This week: On Thursday, run Easy 5 km so slowly/,
  );
  await page.locator('#wrev').scrollIntoViewIfNeeded();
  await shot('review-320');
  await page.click('#prev');
  assert.match(await text('#wrev'), /There were no trainings\.$/);
  const due = await page.evaluate(() => {
    const p = new Map([['x', { status: 'planned', date: '2026-12-27' }]]),
      w = '2026-12-21';
    return [
      Review.due(p, w, '2026-12-27'),
      Review.due(new Map(), w, '2026-12-27'),
      Review.due(new Map(), w, '2026-12-26'),
      Review.due(p, '2026-12-28', '2026-12-28'),
      Review.due(p, '2026-12-28', '2026-12-29'),
      Review.due(p, '2027-01-04', '2026-12-28'),
    ];
  });
  assert.deepEqual(due, ['', '2026-12-21', '', '2026-12-21', '', '']);
  await at('2026-12-28');
  await page.evaluate(() => sessionStorage.setItem('training-seen', Date.now()));
  await page.reload();
  await page.waitForSelector('#wrev:not([hidden])');
  assert.match(
    await text('#wrev'),
    /^Last week in short .*This week: Nothing is planned yet. You can add four weeks at the top/,
  );
  // A brand new user has nothing to look back at.
  await page.evaluate(() => {
    S.acts = new Map();
    draw();
  });
  assert.ok(await page.isHidden('#wrev'));
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
