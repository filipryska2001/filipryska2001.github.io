// Browser test of the training app with made-up data and a stand-in for GitHub's API.
// Run: node tests/training.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training');
const port = +process.argv[2] || 8123,
  shots = process.argv[3];
const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  png: 'image/png',
  webp: 'image/webp',
  webmanifest: 'application/manifest+json',
};
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0];
  const file = path.join(root, name === '/' ? 'index.html' : name);
  try {
    const body = fs.readFileSync(file);
    r.setHeader('content-type', types[file.split('.').pop()] || 'text/plain');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  let file = fs.readFileSync(path.join(__dirname, 'example-data.json')),
    sha = 1,
    isPrivate = true,
    conflicts = 0,
    puts = 0;
  const saved = () => JSON.parse(file);
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
  await ctx.route('https://api.github.com/**', (route) => {
    const q = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*',
      'access-control-allow-methods': '*',
    };
    const answer = (status, body) =>
      route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (q.headers().authorization !== 'Bearer good') return answer(401, {});
    if (!q.url().includes('/contents/')) return answer(200, { private: isPrivate });
    if (q.method() === 'GET')
      return answer(200, { sha: 's' + sha, content: file.toString('base64').replace(/(.{60})/g, '$1\n') });
    puts++;
    const d = q.postDataJSON();
    if (conflicts-- > 0) {
      sha++;
      return answer(409, {});
    }
    if (d.sha !== 's' + sha) return answer(409, {});
    file = Buffer.from(d.content, 'base64');
    sha++;
    return answer(200, { content: { sha: 's' + sha } });
  });
  const page = await ctx.newPage(),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const shot = (n, o) => shots && page.screenshot({ path: path.join(shots, n + '.png'), ...o });
  const text = (s) => page.textContent(s);
  await page.goto(`http://localhost:${port}/`);
  await page.waitForSelector('#setup:not([hidden])');
  await shot('setup');
  const setup = async (key) => {
    await page.fill('#tok', key);
    await page.fill('#p1', 'password-123');
    await page.fill('#p2', 'password-123');
    await page.click('#setup .ink');
    await page.waitForFunction(() => !document.querySelector('#setup .ink').disabled, null, { polling: 50 });
  };
  await setup('bad');
  assert.match(await text('#serr'), /did not accept/);
  isPrivate = false;
  await setup('good');
  assert.match(await text('#serr'), /public/);
  isPrivate = true;
  await setup('good');
  await page.waitForSelector('#main:not([hidden])');
  assert.equal(await text('#head'), 'Easy 5 km tomorrow');
  assert.ok(
    !(await page.evaluate(() => JSON.stringify(localStorage))).includes('good'),
    'the key must be encrypted',
  );
  await shot('desktop', { fullPage: true });

  conflicts = 1; // someone else saved in between: the app must retry on top of the new version
  await page.click('#log');
  await page.selectOption('#f-kind', 'run');
  await page.fill('#f-min', '33');
  await page.fill('#f-date', '2026-12-23');
  await page.$eval('#f-eff', (e) => (e.value = 4));
  await page.click('#lf .ink');
  await page.waitForFunction(() => document.querySelector('#msg').textContent, null, { polling: 50 });
  assert.equal(puts, 2);
  assert.equal(saved().plan['2026-12-23-run'].status, 'done');
  await page.reload();
  await page.waitForSelector('#main:not([hidden])');
  await page.click('[data-del]');
  await page.waitForTimeout(500);
  assert.equal(saved().plan['2026-12-23-run'].status, 'planned');
  assert.deepEqual(saved().acts, {});

  await page.click('[data-day="2026-12-26"]');
  await page.waitForTimeout(500);
  assert.deepEqual(
    [saved().plan['2026-12-23-run'].date, saved().plan['2026-12-23-run'].garmin],
    ['2026-12-26', 'pending'],
  );
  assert.equal(await text('#head'), 'Gym A on Thursday');

  // A day that does not fit well gives a hint and an undo, and the undo puts everything back.
  const before = saved();
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:01:00+01:00'));
  await page.click('[data-day="2026-12-26"]');
  await page.waitForSelector('#msg button');
  assert.match(await text('#msg'), /Gym A is now on Saturday\. Easy 5 km is on the same day/);
  assert.equal(saved().plan['2026-12-24-gym'].date, '2026-12-26');
  await shot('hint');
  await page.click('#lanes [data-s="2026-12-24-gym"]');
  assert.match(await text('#sbody .tipline'), /Easy 5 km is on the same day/);
  await shot('hint-dialog');
  await page.click('#sbody [data-close]');
  await page.setViewportSize({ width: 320, height: 700 });
  await shot('hint-320');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click('#msg button');
  await page.waitForFunction(() => /is back/.test(document.querySelector('#msg').textContent), null, {
    polling: 50,
  });
  const { oldDate, ...back } = saved().plan['2026-12-24-gym'];
  assert.equal(oldDate, null);
  assert.deepEqual(back, before.plan['2026-12-24-gym']);
  assert.deepEqual(saved().changes, before.changes);
  assert.equal(await text('#lead'), 'Example headline.');

  // Two days later: the written texts are older than the data, and a session was missed.
  const kept = file;
  const later = saved();
  later.app.series.nights.push({ d: '2026-12-25', bed: 60, up: '07:00', h: 5.5, s: 60 });
  file = Buffer.from(JSON.stringify(later));
  sha++;
  await ctx.clock.setFixedTime(new Date('2026-12-25T13:00:00+01:00'));
  await page.reload();
  await page.waitForSelector('#missed:not([hidden])');
  assert.match(await text('#missed'), /Gym A on Thursday is still open. Your next gym session is today/);
  assert.match(await text('#lead'), /a week on average/);
  assert.match(await text('#basis'), /up to 25 December/);
  await shot('missed', { fullPage: true });
  await page.setViewportSize({ width: 320, height: 700 });
  await shot('missed-320', { fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click('#missed [data-skip]');
  await page.waitForSelector('#msg button');
  assert.equal(saved().plan['2026-12-24-gym'].status, 'skipped');
  assert.ok(await page.isHidden('#missed'));
  file = kept;
  sha++;
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
  await page.reload();
  await page.waitForSelector('#main:not([hidden])');

  await page.click('#lock');
  await page.waitForSelector('#login:not([hidden])');
  await page.fill('#pw', 'wrong');
  await page.click('#login .ink');
  await page.waitForFunction(() => document.querySelector('#lerr').textContent, null, { polling: 50 });
  assert.ok(await page.isHidden('#app'));
  await page.fill('#pw', 'password-123');
  await page.click('#login .ink');
  await page.waitForSelector('#main:not([hidden])');
  for (const width of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    assert.ok(
      (await page.evaluate(() => document.documentElement.scrollWidth)) <= width,
      `sideways scroll at ${width}`,
    );
    if (width === 375) await shot('phone', { fullPage: true });
  }
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
