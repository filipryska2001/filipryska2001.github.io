// Drags trainings in the week and the month, with a mouse and with a finger, with made-up data and a
// stand-in for GitHub's API. Any page error, blocked request or sideways scroll fails the test.
// Run: node tests/calendar.test.js [port]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8125;
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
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
// A gym session today, one missed on Sunday, runs later, and a dropped one.
function example() {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json'))),
    make = (date, kind, title, more) => ({
      date,
      kind,
      title,
      min: kind === 'gym' ? 50 : 30,
      status: 'planned',
      garmin: 'synced',
      garminName: 'Plan · ' + title,
      steps: ['Warm up', 'Main part'],
      why: 'Example reason.',
      ...more,
    });
  d.app.summary.today.text = 'Take it easy. Tomorrow is an easy run.';
  d.app.garmin.acts.g1.name = 'Plan · Gym session';
  d.plan = {
    missed: make('2026-12-20', 'run', 'Easy 4 km'),
    gym: make('2026-12-22', 'gym', 'Gym A', { steps: ['5 min warm-up', 'Row 3 × 8', 'Plank 3 × 30 sec'] }),
    run: make('2026-12-23', 'run', 'Easy 5 km'),
    gone: make('2026-12-26', 'run', 'Easy 3 km', { status: 'skipped' }),
    far: make('2027-01-06', 'run', 'Intervals 4 × 4 min', { hard: true }),
  };
  return d;
}
async function walk(browser, width) {
  let file = JSON.stringify(example()),
    sha = 1;
  const saved = () => JSON.parse(file),
    phone = width < 600,
    problems = [];
  const ctx = await browser.newContext({
    reducedMotion: 'reduce',
    viewport: { width, height: phone ? 800 : 900 },
    hasTouch: phone,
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
    if (q.headers().authorization !== 'Bearer good') return answer(401, {});
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
    if (q.method() === 'GET')
      return answer(200, { sha: 's' + sha, content: Buffer.from(file).toString('base64') });
    const d = q.postDataJSON();
    if (d.sha !== 's' + sha) return answer(409, {});
    // GitHub takes a moment, so the time in between is seen too.
    await new Promise((ok) => setTimeout(ok, 150));
    file = Buffer.from(d.content, 'base64').toString();
    return answer(200, { content: { sha: 's' + ++sha } });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => {
    console.error('Page error: ' + e.message);
    problems.push(e.message);
  });
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('dialog', (d) => problems.push('unexpected question: ' + d.message()) && d.dismiss());
  page.on('request', (q) => {
    const host = new URL(q.url()).hostname;
    if (host && host !== 'localhost' && host !== 'api.github.com') problems.push('asked ' + host);
  });
  const text = async (s) => (await page.textContent(s)).replace(/\s+/g, ' ').trim(),
    until = async (s, re) => {
      for (let i = 0; i < 100; i++) {
        if (re.test(await text(s))) return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      assert.match(await text(s), re);
    },
    ok = (name) => assert.deepEqual(problems, [], `${name} at ${width}`);
  await page.goto(`http://localhost:${port}/`);
  await page.fill('#tok', 'good');
  await page.fill('#p1', 'password-123');
  await page.fill('#p2', 'password-123');
  await page.click('#setup .ink');
  await page.waitForSelector('#lanes [data-s]');

  // The same hand for both: a finger on the phone, a mouse on the computer.
  const cdp = await ctx.newCDPSession(page),
    touch = (type, x, y) =>
      cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] }),
    hand = {
      down: async (x, y, wait = 400) => {
        if (!phone) await page.mouse.move(x, y);
        await (phone ? touch('touchStart', x, y) : page.mouse.down());
        if (phone) await page.waitForTimeout(wait);
      },
      to: async (x, y) => {
        const [a, b] = hand.at;
        for (let i = 1; i <= 6; i++) {
          const p = [a + ((x - a) * i) / 6, b + ((y - b) * i) / 6];
          await (phone ? touch('touchMove', ...p) : page.mouse.move(...p));
        }
        hand.at = [x, y];
      },
      up: () => (phone ? touch('touchEnd') : page.mouse.up()),
    },
    spot = async (s) => {
      const b = await page.locator(s).boundingBox();
      return [b.x + b.width / 2, b.y + Math.min(b.height / 2, 30)];
    },
    hold = async (s, wait) => {
      await page.locator('.week').evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 90));
      hand.at = await spot(s);
      // The message above the menu can lie over it for a while. Then you wait until it is gone.
      if (await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#msg'), hand.at))
        await page.waitForFunction(() => !document.querySelector('#msg').textContent, null, { timeout: 20000 });
      await hand.down(...hand.at, wait);
    },
    over = async (s) => hand.to(...(await spot(s))),
    day = (d) => `#lanes [data-date="${d}"]`,
    who = (id) => `#lanes [data-s="${id}"]`;

  // In the week: it stays on the new day while it is being saved, and undo brings it back.
  await hold(who('run'));
  await over(day('2026-12-24'));
  assert.equal(await text('.ghost small'), 'To Thu 24 Dec');
  await hand.up();
  assert.equal(await page.locator(day('2026-12-24') + ' [data-s="run"]').count(), 1, 'there at once');
  assert.equal(await page.locator('.ghost, .held, .over, .parked, .dragging').count(), 0);
  await until('#msg', /Easy 5 km is now on Thursday/);
  assert.deepEqual(
    [saved().plan.run.date, saved().plan.run.oldDate, saved().plan.run.garmin],
    ['2026-12-24', '2026-12-23', 'pending'],
  );
  assert.ok(await page.isHidden('#sd'), 'a drag does not open the workout');
  assert.equal(await page.locator('#lanes .going').count(), 0);
  await page.click('#msg button');
  await until('#msg', /is back tomorrow/);
  assert.equal(saved().plan.run.date, '2026-12-23');
  ok('week');

  // Onto a day with a run that no session has yet: the two become one done training, and undo splits them again.
  {
    const d = saved();
    d.app.garmin.acts.g9 = { date: '2026-12-22', time: '10:00', kind: 'run', name: 'Run', min: 27, km: 5, src: 'garmin' };
    file = JSON.stringify(d);
    sha++;
    await page.reload();
    await page.waitForSelector('#lanes [data-act="g9"]');
    await hold(who('run'));
    await over(day('2026-12-22'));
    await hand.up();
    await until('#msg', /Easy 5 km is done, together with your run today/);
    const p = saved().plan.run;
    assert.deepEqual([p.status, p.doneBy, p.date], ['done', 'g9', '2026-12-22']);
    assert.equal(await page.locator('#lanes [data-act="g9"]').count(), 0, 'no longer twice');
    await page.click('#msg button');
    await until('#msg', /is back tomorrow/);
    assert.deepEqual([saved().plan.run.status, saved().plan.run.doneBy], ['planned', null]);
    delete d.app.garmin.acts.g9;
    d.plan = saved().plan;
    file = JSON.stringify(d);
    sha++;
    await page.reload();
    await page.waitForSelector('#lanes [data-s]');
    ok('merged');
  }

  // To a later week: wait on the arrow, then drop.
  await hold(who('run'));
  await over('#next7');
  await until('#wkname', /^Next week/);
  await over(day('2026-12-30'));
  await until('#wkname', /^Next week/);
  await hand.up();
  await until('#msg', /Easy 5 km is now on Wednesday 30 Dec/);
  assert.equal(saved().plan.run.date, '2026-12-30');
  await page.click('#now');
  ok('next week');

  // Days that are over take nothing, and a done or dropped training cannot be picked up.
  await hold(who('gym'));
  await over(day('2026-12-21'));
  assert.equal(await text('.ghost small'), 'This day is over');
  await hand.up();
  await until('#msg', /That day is over/);
  assert.equal(saved().plan.gym.date, '2026-12-22');
  assert.equal(await page.locator('#lanes [data-act][data-drag], #lanes .skipped[data-drag]').count(), 0);

  // The month
  await page.click('#vmonth');
  await until('#wkname', /^December 2026$/);
  assert.equal(await page.locator('#lanes [data-date]').count(), 35);
  assert.equal(await page.isVisible(who('gym') + ' b.short'), phone);
  await hold(who('gym'));
  await over(day('2027-01-02'));
  await hand.up();
  await until('#msg', /Gym A is now on Saturday 2 Jan/);
  assert.equal(saved().plan.gym.date, '2027-01-02');
  await hold(who('gym'));
  await over('#next7');
  await until('#wkname', /^January 2027$/);
  await over(day('2027-01-20'));
  await hand.up();
  await until('#msg', /Gym A is now on Wednesday 20 Jan/);
  assert.equal(saved().plan.gym.date, '2027-01-20');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  ok('month');

  // A tap still opens it, and its window reaches later days.
  await page.click(who('far'));
  assert.ok(await page.isDisabled('[data-turn][aria-label="Earlier days"]') === false);
  await page.click('[aria-label="Later days"]');
  assert.match(await text('#mvl'), /18 Jan to 31 Jan/);
  await page.click('#sbody [data-day="2027-01-29"]');
  await until('#msg', /is now on Friday 29 Jan/);
  assert.equal(saved().plan.far.date, '2027-01-29');

  // Letting go outside, or Escape, changes nothing.
  const before = JSON.stringify(saved().plan);
  await hold(who('gym'));
  await over(day('2027-01-22'));
  await page.keyboard.press('Escape');
  await hand.up();
  await hold(who('gym'));
  await over('#wkname');
  await hand.up();
  await page.waitForTimeout(400);
  assert.equal(JSON.stringify(saved().plan), before);
  if (await page.isVisible('#sd')) await page.keyboard.press('Escape');
  if (phone) {
    // A quick swipe scrolls the page and picks nothing up.
    const y = () => page.evaluate(() => scrollY);
    await hold(who('gym'), 0);
    const from = await y();
    await hand.to(hand.at[0], hand.at[1] - 200);
    await hand.up();
    await page.waitForTimeout(300);
    assert.ok((await y()) > from + 50, 'a swipe scrolls');
    assert.equal(await page.locator('.ghost').count(), 0);
    // Holding still and letting go is a slow tap.
    await hold(who('gym'));
    await hand.up();
    await page.waitForSelector('#sd[open]');
    await page.keyboard.press('Escape');
    assert.equal(JSON.stringify(saved().plan), before);
  }

  // The choice is remembered.
  await page.reload();
  await page.waitForSelector('#lanes .chip');
  await until('#wkname', /^December 2026$/);
  await page.click('#vweek');
  await until('#wkname', /^This week/);
  ok('end');
  await ctx.close();
}
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const browser = await chromium.launch();
  for (const width of [390, 1280]) await walk(browser, width);
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
