// Browser test of saving, login and odd data, with made-up data and a stand-in for GitHub's API.
// Run: node tests/reliability.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training');
const port = +process.argv[2] || 8124,
  shots = process.argv[3];
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
const example = fs.readFileSync(path.join(__dirname, 'example-data.json'), 'utf8');
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0];
  try {
    const body = fs.readFileSync(path.join(root, name === '/' ? 'index.html' : name));
    r.setHeader('content-type', types[name === '/' ? 'html' : name.split('.').pop()] || 'image/png');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
let browser;
// A browser that is logged in, and a stand-in for GitHub that each check can disturb.
async function open(change = () => {}, { now = '2026-12-22T13:00:00+01:00', raw, key = 'good' } = {}) {
  const start = JSON.parse(example);
  start.app.summary.updatedAt = '2026-12-22T12:30:00+01:00';
  change(start);
  const hub = {
    text: raw ?? JSON.stringify(start),
    sha: 1,
    puts: 0,
    key: 'good',
    before: async () => {},
    big: false,
  };
  hub.data = () => JSON.parse(hub.text);
  hub.edit = (f) => {
    const d = hub.data();
    f(d);
    hub.text = JSON.stringify(d);
    hub.sha++;
  };
  const ctx = await browser.newContext({
    viewport: { width: 375, height: 800 },
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await ctx.clock.setFixedTime(new Date(now));
  await ctx.route('https://fonts.googleapis.com/**', (r) => r.abort());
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
    if (q.headers().authorization !== 'Bearer ' + hub.key) return answer(401, {});
    const content = Buffer.from(hub.text).toString('base64'),
      sha = 's' + hub.sha;
    if (q.url().includes('/git/blobs/')) return answer(200, { sha, content });
    if (!q.url().includes('/contents/')) return answer(200, { private: true });
    if (await hub.before(q, route)) return;
    if (q.method() === 'GET')
      return answer(200, { sha, size: hub.text.length, content: hub.big ? '' : content }).catch(() => {});
    hub.puts++;
    const d = q.postDataJSON();
    if (d.sha !== 's' + hub.sha) return answer(409, {});
    hub.text = Buffer.from(d.content, 'base64').toString();
    hub.sha++;
    if (hub.lose) {
      hub.lose = false;
      return route.abort('connectionreset');
    }
    return answer(200, { content: { sha: 's' + hub.sha } });
  });
  const page = await ctx.newPage();
  hub.errors = [];
  page.on('pageerror', (e) => hub.errors.push(e.message));
  page.setDefaultTimeout(6000);
  await page.addInitScript((k) => {
    if (!sessionStorage.getItem('was')) sessionStorage.setItem('training-session', k);
    sessionStorage.setItem('was', 1);
  }, key);
  await page.goto(`http://localhost:${port}/`);
  return {
    hub,
    ctx,
    page,
    msg: () =>
      page
        .waitForFunction(() => document.querySelector('#msg').textContent, null, { polling: 50 })
        .then((x) => x.jsonValue()),
  };
}
const ready = (page) => page.waitForSelector('#main:not([hidden])');
const logRun = async (page, min, date, effort) => {
  await page.click('#log');
  await page.selectOption('#f-kind', 'run');
  await page.fill('#f-min', String(min));
  await page.fill('#f-date', date);
  await page.$eval('#f-eff', (e, v) => (e.value = v), effort);
  await page.fill('#f-note', 'legs fine');
  await page.click('#lf .ink');
};
const run = '2026-12-23-run';
const checks = {
  async 'text from the data never becomes markup, and odd entries are left out'() {
    const bad = '"><img src=x onerror=boom()>';
    const spoil = (x) => {
      for (const k in x)
        if (x[k] && typeof x[k] === 'object') spoil(x[k]);
        else if (
          typeof x[k] === 'string' &&
          !/^\d{4}-|^\d\d:|^(planned|done|run|gym|garmin|synced)$/.test(x[k])
        )
          x[k] = bad;
    };
    const { page, hub } = await open((d) => {
      spoil(d);
      Object.assign(d.plan, {
        ['x' + bad]: { ...d.plan[run], status: bad, kind: bad, garmin: bad },
        n: null,
        e: {},
      });
      d.acts = {
        [bad]: { date: '2026-12-22', kind: bad, name: bad, min: bad, km: bad, note: bad, src: 'you' },
        n: null,
      };
      d.changes.n = null;
    });
    await ready(page);
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#head'), /tomorrow/);
    await page.click('#nopen');
    assert.equal(await page.locator('img, [onerror]').count(), 0);
    assert.deepEqual(hub.errors, []);
  },
  async 'two quick taps are both saved'() {
    const { page, hub } = await open();
    await ready(page);
    hub.before = (q) => q.method() === 'PUT' && new Promise((ok) => setTimeout(ok, 300));
    await page.evaluate((id) => {
      move(id, '2026-12-22');
      setTimeout(() => move('2026-12-24-gym', '2026-12-25'), 150);
    }, run);
    await page.waitForTimeout(1500);
    assert.deepEqual(
      [hub.data().plan[run].date, hub.data().plan['2026-12-24-gym'].date],
      ['2026-12-22', '2026-12-25'],
    );
  },
  async 'a save whose answer got lost is not reported as failed or done twice'() {
    const { page, hub, msg } = await open();
    await ready(page);
    hub.lose = true;
    await logRun(page, 33, '2026-12-23', 4);
    await msg();
    assert.match(await page.textContent('#msg'), /is done/);
    assert.equal(Object.keys(hub.data().acts).length, 1);
    assert.equal(hub.puts, 1);
  },
  async 'a training that Garmin finished meanwhile stays finished'() {
    const { page, hub, msg } = await open();
    await ready(page);
    hub.edit((d) => Object.assign(d.plan[run], { status: 'done', doneBy: 'g999' }));
    await page.click('[data-day="2026-12-26"]');
    await msg();
    assert.match(await page.textContent('#msg'), /changed in the meantime/);
    assert.deepEqual([hub.data().plan[run].status, hub.data().plan[run].date], ['done', '2026-12-23']);
    await page.waitForTimeout(300);
    assert.doesNotMatch(await page.textContent('#head'), /Easy 5 km tomorrow/);
  },
  async 'a slow refresh cannot undo a save'() {
    const { page, hub } = await open();
    await ready(page);
    const old = { sha: 's' + hub.sha, size: 9, content: Buffer.from(hub.text).toString('base64') };
    let held;
    hub.before = async (q, route) => {
      if (q.method() !== 'GET' || held) return false;
      held = () =>
        route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*' },
          contentType: 'application/json',
          body: JSON.stringify(old),
        });
      return true;
    };
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(200);
    // The old answer arrives while the save is on its way, and then a second save follows.
    const before = hub.before;
    hub.before = (q, route) =>
      q.method() === 'PUT' ? new Promise((ok) => setTimeout(ok, 500)) : before(q, route);
    await page.click('[data-day="2026-12-26"]');
    await page.waitForTimeout(200);
    await held();
    await page.waitForTimeout(700);
    await page.evaluate(() => move('2026-12-24-gym', '2026-12-25'));
    assert.deepEqual(
      [hub.data().plan[run].date, hub.data().plan['2026-12-24-gym'].date],
      ['2026-12-26', '2026-12-25'],
    );
  },
  async 'a file above 1 MB still opens'() {
    const { page, hub } = await open();
    hub.big = true;
    await page.reload();
    await ready(page);
  },
  async 'a damaged file is named and never written over'() {
    for (const raw of ['', '{"app": ', 'null', '[]']) {
      const { page, hub, ctx } = await open(undefined, { raw });
      await page.waitForSelector('#setup:not([hidden])');
      assert.match(await page.textContent('#serr'), /damaged/);
      assert.equal(hub.puts, 0);
      await ctx.close();
    }
  },
  async 'the Garmin line stands out only when the data is old in daytime'() {
    for (const [read, now, late, words] of [
      ['2026-12-22T12:30:00+01:00', '2026-12-22T13:00:00+01:00', false, /today at 12:30\. *$/],
      [
        '2026-12-22T06:30:00+01:00',
        '2026-12-22T13:00:00+01:00',
        true,
        /today at 06:30\. New trainings may be missing/,
      ],
      ['2026-12-21T21:30:00+01:00', '2026-12-22T07:00:00+01:00', false, /yesterday at 21:30/],
      ['2026-12-19T21:30:00+01:00', '2026-12-22T07:00:00+01:00', true, /on 19 Dec at 21:30/],
      [undefined, '2026-12-22T13:00:00+01:00', true, /not been read/],
    ]) {
      const { page, ctx, hub } = await open((d) => (d.app.summary.updatedAt = read), { now });
      await ready(page);
      await page.waitForFunction(() => document.querySelector('#upd').textContent, null, { polling: 50 });
      assert.match(await page.textContent('#upd'), words);
      assert.equal(
        await page.evaluate(() => document.querySelector('#upd').className === 'late'),
        late,
        words,
      );
      assert.deepEqual(hub.errors, []);
      if (shots) await page.screenshot({ path: path.join(shots, late ? 'late.png' : 'fresh.png') });
      await ctx.close();
    }
  },
  async 'a training that came in from Garmin gets the effort instead of a copy'() {
    const { page, hub, msg } = await open((d) => {
      d.app.garmin.acts.g900 = {
        ...d.app.garmin.acts.g2,
        date: '2026-12-22',
        min: 31,
        note: 'heart rate is an estimate',
      };
    });
    await ready(page);
    page.on('dialog', (d) => d.accept());
    await logRun(page, 33, '2026-12-22', 4);
    await msg();
    const d = hub.data();
    assert.deepEqual(d.acts, {});
    assert.deepEqual(
      [d.app.garmin.acts.g900.effort, d.app.garmin.acts.g900.note, d.app.garmin.acts.g900.min],
      [4, 'heart rate is an estimate. legs fine', 31],
    );
    assert.equal(d.plan[run].status, 'planned');
  },
  async 'an expired key is named while the page is open'() {
    const { page, hub } = await open();
    await ready(page);
    hub.key = 'new';
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(500);
    assert.match(await page.textContent('#upd'), /access key has expired/);
  },
  async 'opening without a connection keeps the login and says why'() {
    const { page, ctx } = await open();
    await ready(page);
    await ctx.route('https://api.github.com/**', (r) => r.abort('internetdisconnected'));
    await page.reload();
    await page.waitForSelector('#setup:not([hidden])');
    assert.match(await page.textContent('#serr'), /Could not reach GitHub/);
    await ctx.unroute('https://api.github.com/**');
    assert.ok(await page.evaluate(() => sessionStorage.getItem('training-session')));
  },
  async 'the login page explains setting up again and has a way back'() {
    const { page } = await open(undefined, { key: '' });
    await page.waitForSelector('#setup:not([hidden])');
    assert.ok(await page.isHidden('#back'));
    await page.evaluate(() => localStorage.setItem('training-login', '{"salt":"broken'));
    await page.reload();
    await page.waitForSelector('#login:not([hidden])');
    assert.match(await page.textContent('#login'), /Forgot your password\?/);
    if (shots) await page.screenshot({ path: path.join(shots, 'login.png') });
    await page.fill('#pw', 'password-123');
    await page.click('#login .ink');
    await page.waitForFunction(() => document.querySelector('#lerr').textContent, null, { polling: 50 });
    assert.match(await page.textContent('#lerr'), /damaged/);
    await page.click('#forget');
    if (shots) await page.screenshot({ path: path.join(shots, 'again.png'), fullPage: true });
    await page.click('#back');
    assert.ok(await page.isVisible('#login'));
  },
  async 'moving twice before the sync remembers the day Garmin has'() {
    const { page, hub } = await open();
    await ready(page);
    await page.evaluate(async (id) => {
      await move(id, '2026-12-25');
      await move(id, '2026-12-26');
    }, run);
    assert.deepEqual([hub.data().plan[run].date, hub.data().plan[run].oldDate], ['2026-12-26', '2026-12-23']);
  },
  async 'an easy run does not finish the intervals of another day'() {
    const { page } = await open();
    await ready(page);
    const out = await page.evaluate(() => {
      const p = { kind: 'run', status: 'planned', hard: true, title: 'Intervals', date: '2026-12-27' };
      const hits = (date, effort) =>
        adapt(new Map([['i', p]]), { id: 'you-1', kind: 'run', min: 30, date, effort }).length;
      return [hits('2026-12-25', 3), hits('2026-12-27', 3), hits('2026-12-26', 8)];
    });
    assert.deepEqual(out, [0, 1, 1]);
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
      console.log('FAIL  ' + name + '\n      ' + String(e.message).split('\n').slice(0, 6).join('\n      '));
    }
    await Promise.all(browser.contexts().map((c) => c.close()));
  }
  await browser.close();
  server.close();
  process.exitCode = failed ? 1 : 0;
  console.log(failed ? failed + ' failed' : 'all good');
})();
