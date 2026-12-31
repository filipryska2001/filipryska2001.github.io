// Browser test of the training app with made-up data and a stand-in for GitHub's API.
// Run: node tests/training.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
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
  woff2: 'font/woff2',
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
    // The charts grow in when a view opens. The numbers are checked where they end up.
    reducedMotion: 'reduce',
    viewport: { width: 1280, height: 900 },
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await require('./show-all')(ctx);
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
  await ctx.route('https://api.github.com/**', async (route) => {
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
    if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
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
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && errors.push(m.text()));
  const outside = new Set();
  page.on('request', (q) => {
    const host = new URL(q.url()).hostname;
    if (host !== 'localhost' && host !== 'api.github.com') outside.add(host);
  });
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

  // Charts: one tab stop each, arrow keys and pointer both pick a point, and the line below reads it out.
  for (const id of ['bars', 'vo2', 'nights']) {
    const read = () => text(`#${id}-read`),
      newest = await read();
    await page.focus('#' + id);
    await page.keyboard.press('ArrowLeft');
    const before = await read();
    assert.notEqual(before, newest, id + ' answers to the arrow keys');
    assert.equal(
      (await page.getAttribute('#' + id, 'aria-valuetext')).replace(/\s/g, ' '),
      before.replace(/\s/g, ' '),
    );
    await page.keyboard.press('Home');
    assert.notEqual(await read(), before);
    await page.$eval('#' + id, (e) => e.blur());
    assert.equal(await read(), newest);
    await page.hover('#' + id, { position: { x: 60, y: 100 } });
    assert.notEqual(await read(), newest, id + ' answers to the pointer');
    await page.mouse.move(0, 0);
  }
  // Every bar carries its number, big enough to read, clear of the other numbers, the lines and the card's edge.
  const chartFaults = () =>
    page.evaluate(() => {
      const bad = [],
        rect = (e) => {
          const g = document.createRange();
          g.selectNodeContents(e);
          return g.getBoundingClientRect();
        };
      for (const sel of [
        '#vo2 text',
        '#barx span',
        '#nx span',
        '#nights .g span',
        '#bars .v',
        '#nights .v',
        '.figs .num',
      ]) {
        const r = [...document.querySelectorAll(sel)]
          .filter((e) => getComputedStyle(e).visibility !== 'hidden' && e.textContent)
          .map((e) => {
            if (parseFloat(getComputedStyle(e).fontSize) < 11) bad.push(e.textContent + ' is too small');
            return [e.textContent, rect(e)];
          });
        for (const [i, [t, a]] of r.entries()) {
          if (a.right > innerWidth - 14 || a.left < 14) bad.push(t + ' leaves the card');
          for (const [u, b] of r.slice(i + 1))
            if (a.left < b.right && b.left < a.right && a.top + 2 < b.bottom && b.top + 2 < a.bottom)
              bad.push(t + ' touches ' + u);
        }
      }
      for (const bars of ['#nights .n', '#bars > div']) {
        for (const bar of document.querySelectorAll(bars)) {
          const n = bar.querySelector('.v'),
            a = n && n.getBoundingClientRect(),
            i = bar.querySelector('i')?.getBoundingClientRect();
          if (!n || !n.textContent) bad.push(bars + ' without a number');
          else if (i && (a.bottom > i.top + 1 || i.top - a.bottom > 5))
            bad.push(n.textContent + ' is not on top of its bar');
        }
      }
      return bad;
    });
  for (const [width, count] of [
    [320, 10],
    [360, 14],
    [390, 14],
    [768, 28],
    [1280, 28],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForFunction((n) => document.querySelectorAll('#nights .n').length === n, count, {
      polling: 50,
    });
    await page.waitForTimeout(100);
    assert.deepEqual(await chartFaults(), [], 'charts at ' + width);
    assert.match(await text('#ncap'), new RegExp(`hours asleep.*last ${count} nights`));
  }
  // A phone shows the nights before with one tap, and the text, average and numbers follow. A wide screen has them all.
  const sleepNow = () =>
    page.evaluate(() => {
      const list = S.app.get('series').nights,
        from = nightStats(list).slots,
        days = [...document.querySelectorAll('#nx span')].map((e) => parseInt(e.textContent));
      return {
        days,
        last: from.map((s) => D(s.d).getDate()),
        text: document.querySelector('#ssub').textContent.replace(/\s/g, ' '),
        shown: [...document.querySelectorAll('#nights .v')].map((e) => parseFloat(e.textContent)),
        avg: [...document.querySelectorAll('#navg b')].map((e) => parseFloat(e.textContent)),
        raw: from.map((s) => s.n?.h),
      };
    });
  const meanOf = (a) => a.filter((x) => x != null).reduce((t, x, _, l) => t + x / l.length, 0);
  assert.ok(await page.isHidden('#nold'));
  let sl = await sleepNow();
  assert.equal(sl.avg.length, 2);
  sl.avg.forEach((a, i) => assert.ok(Math.abs(a - meanOf(sl.raw.slice(i * 14, i * 14 + 14))) < 0.051));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.waitForSelector('#nold:not([hidden])');
  assert.equal(await text('#nold'), 'See the 14 nights before');
  await page.click('#nold');
  assert.equal(await text('#nold'), 'Back to the last 14 nights');
  sl = await sleepNow();
  assert.deepEqual(sl.days, sl.last.slice(0, 14));
  assert.match(sl.text, / from .* than the two weeks after|as the two weeks after/);
  assert.ok(Math.abs(sl.avg[0] - meanOf(sl.raw.slice(0, 14))) < 0.051);
  sl.shown.forEach((v, i) => sl.raw[i] != null && assert.ok(Math.abs(v - sl.raw[i]) < 0.051));
  assert.deepEqual(await chartFaults(), [], 'the nights before');
  await page.click('#nold');
  assert.deepEqual((await sleepNow()).days, sl.last.slice(14));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForSelector('#nold', { state: 'hidden' });
  // Time awake: a real gap for 15 minutes or more in one go, and the total in the line below.
  const nightOf = (day) =>
    page.evaluate((d) => {
      const i = [...document.querySelectorAll('#nx span')].findLastIndex(
        (e) => parseInt(e.textContent) === d,
      );
      document.querySelector('#nights').go(i);
      return {
        parts: document.querySelectorAll('#nights .n')[i].querySelectorAll('i').length,
        read: document.querySelector('#nights-read').textContent.replace(/\s/g, ' '),
      };
    }, day);
  assert.equal((await nightOf(17)).parts, 3);
  assert.match((await nightOf(17)).read, /asleep, 1 h 36 min awake, score.*Longest time awake \d\d:\d\d to/);
  assert.doesNotMatch((await nightOf(20)).read, /Longest/);
  assert.deepEqual([(await nightOf(16)).parts, (await nightOf(20)).parts], [1, 1], 'short or unknown times');
  assert.match((await nightOf(20)).read, /22 min awake/);
  assert.doesNotMatch((await nightOf(15)).read, /awake/);
  // Hard cases: awake at the very start and end, long nights side by side, nights that start around 23:30, no gaps.
  await page.evaluate(() => {
    const s = S.app.get('series'),
      night = (i, more) => ({ d: add('2026-12-22', -i), bed: 0, up: '08:00', h: 7, s: 70, ...more });
    S.app.set('series', {
      ...s,
      nights: [
        night(0, { bed: -20, wake: [[-20, 10]], aw: 30 }),
        night(1, { wake: [[450, 480]], aw: 30 }),
        night(2, { bed: -150, up: '09:00', h: 10.5 }),
        night(3, { bed: -150, up: '09:00', h: 11.2 }),
        ...[-60, -45, -31, -30, -29, -15, 0, 15, 200].map((bed, i) => night(i + 4, { bed })),
      ],
    });
    nights();
  });
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    assert.deepEqual(
      (await chartFaults()).filter((b) => !/without a number/.test(b)),
      [],
      'hard nights at ' + width,
    );
    const ends = await page.$$eval('#nights .n', (a) =>
      a.slice(-2).map((n) => [...n.querySelectorAll('i')].map((i) => i.getBoundingClientRect().height)),
    );
    assert.ok(ends[1][0] >= 2 && ends[1][0] < 4 && ends[0].at(-1) >= 2 && ends[0].at(-1) < 4);
    if (shots) await (await page.$('#nbox')).screenshot({ path: `${shots}/hard-nights-${width}.png` });
  }
  // Few or no data must give a sentence, not an empty or broken chart.
  await page.evaluate(() => {
    S.app.set('series', { vo2: [{ d: '2026-12-20', v: 47 }] });
    S.app.set('garmin', {});
    S.acts = new Map();
    draw();
  });
  assert.match(await text('#vsub'), /47\.0.*four weeks apart/);
  assert.match(await text('#wsub'), /no trainings/);
  assert.match(await text('#ssub'), /no recorded nights/);
  assert.ok((await page.isHidden('#vo2')) && (await page.isHidden('#nights')));
  await page.reload();
  await page.waitForSelector('#main:not([hidden])');
  await page.setViewportSize({ width: 1280, height: 900 });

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
  await page.waitForFunction(() => /Gym A/.test(document.querySelector('#msg').textContent), null, {
    polling: 50,
  });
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
  // A page without a tap for a day and a half logs out, so pretend it was used in between.
  await page.evaluate(() => sessionStorage.setItem('training-seen', Date.now()));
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
  await page.waitForSelector('#missed', { state: 'hidden' });
  file = kept;
  sha++;
  await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
  await page.reload();
  await page.waitForSelector('#main:not([hidden])');

  // The plan is over: a suggestion that adds nothing until you tap, and can be taken out again in two ways.
  const over = saved();
  for (const p of Object.values(over.plan)) Object.assign(p, { status: 'done', garmin: 'synced' });
  file = Buffer.from(JSON.stringify(over));
  sha++;
  await ctx.clock.setFixedTime(new Date('2027-01-12T09:00:00+01:00'));
  await page.evaluate(() => sessionStorage.setItem('training-seen', Date.now()));
  puts = 0;
  await page.reload();
  await page.waitForSelector('#offer:not([hidden])');
  assert.equal(await text('#head'), 'Your next four weeks');
  assert.equal(await page.locator('#offer li').count(), 4);
  await shot('offer');
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 740 });
    assert.ok((await page.evaluate(() => document.documentElement.scrollWidth)) <= width);
    await shot('offer-' + width);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  assert.equal(puts, 0, 'nothing is saved without a tap');
  const settle = (re) =>
    page.waitForFunction((r) => new RegExp(r).test(document.querySelector('#msg').textContent), re, {
      polling: 50,
    });
  await page.$eval('[data-offer]', (b) => (b.click(), b.click()));
  await settle('are in your plan');
  assert.equal(puts, 1, 'a double tap adds once');
  const added = Object.entries(saved().plan).filter(([, p]) => p.offer);
  assert.ok(added.length >= 14 && added.every(([, p]) => p.garmin === 'pending' && p.garminName));
  await page.waitForSelector('#offer', { state: 'hidden' });
  assert.ok(await page.isVisible('#pick'));
  await shot('offer-added');
  await page.click('#msg button');
  await settle('out of your plan');
  assert.deepEqual(saved().plan, over.plan, 'undo puts everything back');
  assert.deepEqual(saved().changes, over.changes);
  await page.click('[data-offer]');
  await settle('are in your plan');
  const inGarmin = saved(),
    one = Object.keys(inGarmin.plan).find((k) => inGarmin.plan[k].offer);
  inGarmin.plan[one].garmin = 'synced';
  file = Buffer.from(JSON.stringify(inGarmin));
  sha++;
  await page.reload();
  await page.click('[data-unoffer]');
  await settle('out of your plan');
  assert.deepEqual([saved().plan[one].status, saved().plan[one].garmin], ['skipped', 'pending']);
  assert.equal(Object.values(saved().plan).filter((p) => p.offer).length, 1);
  await page.waitForSelector('#offer:not([hidden])');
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
    const small = await page.evaluate(() =>
      [...document.querySelectorAll('#app button, #app summary')]
        .filter((b) => b.checkVisibility())
        .map((b) => [b.textContent.trim() || b.ariaLabel, b.offsetWidth, b.offsetHeight])
        .filter(([, w, h]) => h < 44 || w < 36),
    );
    assert.deepEqual(small, [], `buttons too small for a thumb at ${width}`);
    if (width === 375) await shot('phone', { fullPage: true });
  }

  // Layout: no figure alone in half a row, cards side by side end together without an empty corner, and a lift
  // is two lines on a phone. The list of plan changes starts short.
  await page.evaluate(() => {
    S.changes = new Map(
      [1, 2, 3, 4, 5].map((i) => ['c' + i, { at: `2026-12-1${i}T10:00:00Z`, text: 'Change ' + i }]),
    );
    draw();
  });
  assert.equal(await page.locator('#changes li').count(), 3);
  assert.match(await text('#changes'), /Change 5.*Change 4.*Change 3/);
  await page.click('#older');
  assert.equal(await page.locator('#changes li').count(), 5);
  assert.ok(await page.isHidden('#older'));
  for (const width of [320, 390, 700, 820, 960, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.waitForTimeout(150);
    const bad = await page.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(),
        out = [],
        rows = {},
        full = box(document.querySelector('#figs')).width;
      for (const f of document.querySelectorAll('#figs > div')) (rows[Math.round(box(f).top)] ??= []).push(f);
      const n = Object.values(rows).map((r) => r.length);
      if (n.slice(1).some((x) => x === 1)) out.push('a figure stands alone: ' + n);
      if (Object.values(rows).some((r) => Math.abs(box(r.at(-1)).right - box(r[0]).left - full) > 6))
        out.push('a row of figures is not full');
      const chart = document.querySelector('#vo2').closest('.card');
      if (box(chart).bottom - box(document.querySelector('#vo2-read')).bottom > 40)
        out.push('empty space under VO2 max');
      if (innerWidth <= 560 && document.querySelector('#lifts tr').offsetHeight > 72)
        out.push('a lift takes more than two lines');
      return out;
    });
    assert.deepEqual(bad, [], 'layout at ' + width);
  }

  // The log form on a phone: big enough text that iPhones do not zoom in, and a failed save shows above it.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.click('#log');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'ldh');
  assert.ok(
    await page.$$eval('#lf input, #lf select, #lf textarea', (a) =>
      a.every((e) => parseFloat(getComputedStyle(e).fontSize) >= 16),
    ),
  );
  await page.waitForTimeout(300);
  const onTop = await page.evaluate(() => {
    say('That did not save.');
    const m = document.querySelector('#msg'),
      r = m.getBoundingClientRect();
    return m.matches(':popover-open') && r.width > 0 && r.bottom <= innerHeight;
  });
  assert.ok(onTop, 'the message must show above an open dialog');
  await shot('phone-log');
  await page.keyboard.press('Escape');
  assert.deepEqual([...outside], [], 'no other site may be asked for anything');
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('all good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
