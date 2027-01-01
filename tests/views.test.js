// Browser test of the pages as a person sees them: what each page shows, what a tap opens, and the readiness score.
// Run: node tests/views.test.js [port]
const { chromium } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8123,
  types = {
    html: 'text/html',
    js: 'text/javascript',
    css: 'text/css',
    webp: 'image/webp',
    woff2: 'font/woff2',
  };
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0];
  try {
    const body = fs.readFileSync(path.join(root, name === '/' ? 'index.html' : name));
    r.setHeader('content-type', types[name === '/' ? 'html' : name.split('.').pop()] || 'text/plain');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
const day = (n) => new Date(Date.UTC(2026, 11, 22 - n)).toISOString().slice(0, 10);
const month = (f) => [...Array(30)].map((_, i) => ({ d: day(29 - i), ...f(i) }));

(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const browser = await chromium.launch();
  for (const [width, height] of [
    [320, 640],
    [768, 1024],
    [1000, 800],
    [1440, 900],
  ]) {
    const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'example-data.json')));
    Object.assign(data.app.series, {
      nights: month(() => ({ h: 7.5, s: 80, bed: -40, up: '07:30' })),
      hrvs: month((i) => ({ v: 80 + (i % 2) * 6 })),
      rhr: month(() => ({ v: 45 })),
      daily: month(() => ({ steps: 8000, stress: 28 })),
    });
    data.app.coach = {
      year: 2026,
      blocks: [
        { name: 'Example', from: '2026-01', to: '2026-06', list: ['One'] },
        { name: 'Second', from: '2026-07', to: '2026-12', list: ['Two'] },
      ],
      goals: [{ key: 'x', what: 'Weeks', was: '10 of 52', goal: '40 of 52' }],
    };
    let file = Buffer.from(JSON.stringify(data)),
      sha = 1;
    const ctx = await browser.newContext({
      viewport: { width, height },
      timezoneId: 'Europe/Copenhagen',
      locale: 'en-GB',
    });
    await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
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
      file = Buffer.from(q.postDataJSON().content, 'base64');
      return answer(200, { content: { sha: 's' + ++sha } });
    });
    const page = await ctx.newPage(),
      errors = [];
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`http://localhost:${port}/`);
    await page.fill('#tok', 'good');
    await page.fill('#p1', 'password-123');
    await page.fill('#p2', 'password-123');
    await page.click('#setup .ink');
    await page.waitForSelector('#main:not([hidden])');
    const sees = (s) => page.isVisible(s),
      go = async (v) => {
        await page.click(`#tabs a[href="#${v}"]`);
        await page.waitForSelector(`#tabs a[href="#${v}"][aria-current]`);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        assert.ok(wide <= 0, `${v} is ${wide}px too wide at ${width}`);
      };
    // Each page has its own cards and no others.
    const PAGES = {
      train: ['#ready', '#head', '#mini', '#advice', '#bars'],
      last: ['#lh', '#lamount', '#lfeel'],
      body: ['#bfig', '#bparts', '#blegbars'],
      plan: ['#vh', '#lanes', '#wlist', '#list'],
      trends: ['#vh', '#figs', '#bars', '#vo2', '#nights', '#lifts'],
      year: ['#yblocks', '#ygoals'],
      safe: ['#scap', '.pain', '.sos', '#slist'],
    };
    const all = [...new Set(Object.values(PAGES).flat())];
    for (const [v, want] of Object.entries(PAGES)) {
      await go(v);
      for (const s of all) assert.equal(await sees(s), want.includes(s), `${s} on ${v} at ${width}`);
      // A tap area for each small i.
      const small = await page.$$eval(
        '.inf',
        (b) => b.filter((x) => x.offsetParent && (x.offsetWidth < 44 || x.offsetHeight < 44)).length,
      );
      assert.equal(small, 0);
    }
    // The last workout: the newest one first, back and forth, and how it felt is saved.
    await go('last');
    const newest = await page.textContent('#lwhen');
    assert.match(newest, /^Last workout/);
    assert.ok(await page.isDisabled('#lnext'));
    await page.click('#lprev');
    assert.notEqual(await page.textContent('#lwhen'), newest);
    await page.click('#lnext');
    assert.equal(await page.textContent('#lwhen'), newest);
    await page.click('[data-lfeel="7"]');
    await page.waitForSelector('[data-lfeel="7"][aria-pressed="true"]');
    await page.waitForFunction(() => /Saved/.test($('msg').textContent));
    assert.ok(Object.values(JSON.parse(file).app.garmin.acts).some((a) => a.effort === 7));
    // Charts that were hidden have their full size.
    await go('trends');
    assert.ok(
      await page.$eval('#vo2', (e) => e.querySelectorAll('path').length > 0 || e.hasAttribute('hidden')),
    );
    // The score, its reasons behind a tap, and the numbers at their end after running up.
    await go('train');
    await page.waitForTimeout(1200);
    const n = await page.evaluate(() => Ready.current().score);
    assert.equal(await page.textContent('#rnum'), String(n));
    if (width < 561) assert.ok(!(await sees('#rrows')));
    await page.click('#ready .inf');
    assert.ok(await sees('#rrows'));
    assert.ok(await sees('#ready .xt'));
    assert.equal(await page.getAttribute('#ready .inf', 'aria-expanded'), 'true');
    assert.equal(await page.locator('#rdays span').count(), 14);
    // No sources in the advice of the day.
    assert.equal(await page.locator('#advice a').count(), 0);
    // Painful calves: a mark beside the number, which stays as it is. The score and the advice hold back.
    await go('body');
    assert.ok(!(await sees('#bfeel')));
    const calves = () => page.locator('#bparts li', { hasText: 'Calves' }).locator('strong').textContent();
    const was = await calves();
    await page.click('#bopen');
    await page.click('[data-feel="Calves"]');
    assert.ok(!(await sees('#bsave')), 'one tap marks nothing');
    await page.click('[data-level="3"]');
    await page.click('#bsave');
    await page.waitForFunction(() => $('bsave').hidden);
    assert.ok((await page.locator('#bfig .own').count()) > 0);
    assert.equal(await calves(), was);
    assert.match(await page.locator('#bparts .you').textContent(), /you: painful/);
    await go('train');
    await page.waitForTimeout(1000);
    assert.ok(+(await page.textContent('#rnum')) < 45);
    assert.match(await page.textContent('#rhold'), /Calves: painful/);
    // And away again with one tap.
    await go('body');
    await page.click('#bclear');
    await page.waitForFunction(() => $('bclear').hidden && $('bsave').hidden);
    assert.deepEqual(JSON.parse(file).app.sore.parts, {});
    assert.equal(await page.locator('#bfig .own').count(), 0);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
