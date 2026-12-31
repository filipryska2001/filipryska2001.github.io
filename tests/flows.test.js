// Clicks through every main flow as a person would, on a phone and on a computer, with made-up data and a
// stand-in for GitHub's API. Any page error, blocked request or sideways scroll fails the test.
// Run: node tests/flows.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8125,
  shots = process.argv[3];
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
    shown = (s) => page.waitForSelector(s),
    gone = (s) => page.waitForSelector(s, { state: 'hidden' }),
    until = async (s, re) => {
      for (let i = 0; i < 100; i++) {
        if (re.test(await text(s))) return;
        await new Promise((ok) => setTimeout(ok, 50));
      }
      assert.match(await text(s), re);
    },
    // Every step ends here, so a mistake is reported with the step it came from.
    step = async (name) => {
      if (shots) {
        await page.waitForTimeout(300);
        await page.screenshot({ path: path.join(shots, `flow-${name}-${width}.png`) });
      }
      assert.deepEqual(problems, [], `${name} at ${width}`);
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `sideways scroll after ${name} at ${width}`,
      );
      assert.deepEqual(
        await page.$$eval('dialog[open]', (a) =>
          a.filter((d) => d.scrollWidth > d.clientWidth).map((d) => d.id),
        ),
        [],
        `sideways scroll in a window after ${name} at ${width}`,
      );
    };

  // First setup
  await page.goto(`http://localhost:${port}/`);
  await shown('#setup');
  await page.fill('#tok', 'good');
  await page.fill('#p1', 'password-123');
  await page.fill('#p2', 'password-124');
  await page.click('#setup .ink');
  assert.match(await text('#serr'), /two passwords are different/);
  await page.fill('#p2', 'password-123');
  await page.click('#setup .ink');
  await shown('#main');
  await step('setup');

  // The next training, and what is on the days around it
  await until('#head', /^Gym A today$/);
  assert.match(await text('#today'), /Tomorrow is an easy run/);
  const tomorrow = '#days [data-day="2026-12-23"]';
  assert.ok(await page.isVisible(tomorrow + ' .short'));
  assert.equal(await text(tomorrow + ' .short'), 'Run');
  assert.match(await page.getAttribute(tomorrow, 'aria-label'), /Easy 5 km/);
  assert.ok(await page.isHidden('#ndone'), 'a gym day offers the sets');
  assert.match(await text('#missed'), /Easy 4 km on Sunday is still open/);
  assert.ok(await page.isHidden('#now'), 'no way back is needed in the current week');

  // Move it by tapping a day that is taken: it says so, and undo puts it back
  await page.click(tomorrow);
  await until('#msg', /Gym A is now tomorrow\. Easy 5 km is on the same day/);
  assert.equal(saved().plan.gym.date, '2026-12-23');
  // What the text said about tomorrow no longer holds, so that part is gone.
  await until('#today', /^Rest today\. Take it easy\.$/);
  await step('moved');
  await page.click('#msg button');
  await until('#msg', /is back today/);
  assert.equal(saved().plan.gym.date, '2026-12-22');
  await until('#today', /Tomorrow/);

  // The workout, and moving a later one from its own window
  await page.click('#nopen');
  assert.match(await text('#sbody'), /marked as done for you/);
  assert.equal(await page.locator('#sbody .days button').count(), 14);
  await step('workout');
  await page.click('#sbody [data-close]');
  await page.click('#lanes [data-s="run"]');
  assert.equal(await page.locator('#sbody [data-done]').count(), 0, 'not before the day itself');
  await page.click('#sbody [data-day="2026-12-28"]');
  await gone('#sd');
  await until('#msg', /Easy 5 km is now on Monday/);
  assert.equal(saved().plan.run.date, '2026-12-28');

  // Gym sets, straight from the top of the page
  await page.click('#nsets [data-sets]');
  await page.click('#gd [data-g="set"][data-v="0"]');
  await page.click('#gd [data-g="set"][data-v="1"]');
  await page.click('#gd [data-g="rep"][data-v="-1"]');
  await page.fill('#gd input', '40');
  await step('sets');
  await page.click('#gd [data-g="save"]');
  await gone('#gd');
  assert.deepEqual(saved().plan.gym.sets, [{ n: 'Row', kg: 40, reps: [8, 7], goal: 8, of: 3 }]);
  await until('#lifts', /Row.*40 kg/);

  // Log a training. Kilometres only where they make sense, and never saved when they are not asked for.
  await page.click('#log');
  assert.match(await text('#lf'), /come in by themselves/);
  await page.fill('#f-km', '5');
  await page.selectOption('#f-kind', 'gym');
  assert.ok(await page.isHidden('#f-km'));
  await page.fill('#f-min', '45');
  await step('log');
  await page.click('#lf .ink');
  await gone('#ld');
  const logged = Object.values(saved().acts);
  assert.deepEqual([logged.length, logged[0].kind, logged[0].km], [1, 'gym', null]);
  assert.equal(saved().plan.gym.status, 'done');
  await page.click('#list [data-del]');
  await until('#msg', /Removed/);
  assert.deepEqual([saved().acts, saved().plan.gym.status], [{}, 'planned']);

  // Tick off a planned session: the form is filled in, and nothing of it stays for the next one
  await page.click('#lanes [data-s="gym"]');
  await page.click('#sbody [data-done]');
  assert.deepEqual([await page.inputValue('#f-kind'), await page.inputValue('#f-min')], ['gym', '50']);
  await page.click('#ld [data-close]');
  await page.click('#log');
  assert.deepEqual([await page.inputValue('#f-kind'), await page.inputValue('#f-min')], ['run', '']);
  assert.ok(await page.isVisible('#f-km'));
  await page.keyboard.press('Escape');

  // Drop and put back
  await page.click('#nopen');
  await page.click('#sbody [data-skip]');
  await until('#msg', /Gym A is dropped/);
  assert.equal(saved().plan.gym.status, 'skipped');
  await page.click('#lanes [data-s="gym"]');
  await page.click('#sbody [data-back]');
  await until('#msg', /Back in the plan/);
  assert.equal(saved().plan.gym.status, 'planned');

  // A missed session
  await step('missed');
  await page.click('#missed [data-skip]');
  await until('#msg', /Easy 4 km is dropped/);
  await gone('#missed');

  // Page through the weeks and back
  await page.click('#prev');
  await until('#wkname', /^Last week 14 Dec to 20 Dec$/);
  await page.click('#prev');
  await until('#wkname', /^2 weeks ago/);
  await step('paged');
  await page.click('#now');
  await until('#wkname', /^This week/);
  assert.ok(await page.isHidden('#now'));
  await page.click('#next7');
  await page.click('#next7');
  await until('#wkname', /^In 2 weeks/);
  await page.click('#lanes [data-s="far"]');
  assert.equal(await page.locator('#sbody [aria-pressed="true"]').count(), 1);
  await page.click('#sbody [data-close]');
  await page.click('#now');

  // Coach texts and the log
  await page.locator('#good').scrollIntoViewIfNeeded();
  assert.match(await text('#good'), /\w/);
  assert.match(await text('#fix'), /\w/);
  // A phone shows one point per side, and a button for the others only when there are any.
  const wide = page.viewportSize(),
    points = () => page.locator('.coach li:visible').count(),
    trim = () =>
      page.evaluate(() => document.querySelectorAll('.coach li + li').forEach((li) => li.remove()));
  assert.ok((await text('#do')).length > 20, 'what to do today');
  await trim();
  const all = await page.locator('.coach li').count();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(!(await page.isVisible('#cmore button')) && (await points()) === all, 'nothing more to show');
  await page.evaluate(() =>
    $('fix').insertAdjacentHTML('beforeend', '<li><b>One more</b>Example text.</li>'),
  );
  assert.equal(await points(), all);
  await page.click('#cmore button');
  assert.equal(await points(), all + 1);
  assert.equal(await page.getAttribute('#cmore button', 'aria-expanded'), 'true');
  await page.click('#cmore button');
  assert.equal(await points(), all);
  await page.setViewportSize(wide);
  assert.equal(await points(), wide.width > 560 ? all + 1 : all);
  await step('coach');
  assert.equal(await page.locator('#list li').count(), 5);
  await page.click('#more');
  assert.equal(await page.locator('#list li').count(), 25);
  while (await page.isVisible('#more')) await page.click('#more');
  assert.doesNotMatch(await text('#list'), /Plan ·/);
  await step('all');

  // Log out and in
  await page.click('#lock');
  await shown('#login');
  await step('login');
  await page.fill('#pw', 'not-this-one');
  await page.click('#login .ink');
  await until('#lerr', /not right/);
  await page.click('#forget');
  await shown('#setup');
  await page.click('#back');
  await page.fill('#pw', 'password-123');
  await page.click('#login .ink');
  await shown('#main');
  await until('#head', /^Gym A today$/);
  await step('back');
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
