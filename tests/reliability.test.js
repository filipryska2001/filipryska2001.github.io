// Browser test of saving, login and odd data, with made-up data and a stand-in for GitHub's API.
// Run: node tests/reliability.test.js [port] [folder for screenshots]
const { chromium } = require('playwright');
const recent = require('./ask.js');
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
    reducedMotion: 'reduce',
    viewport: { width: 375, height: 800 },
    timezoneId: 'Europe/Copenhagen',
    locale: 'en-GB',
  });
  await require('./show-all')(ctx);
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
    if (q.url().includes('/sync/ask')) return hub.ask ? hub.ask(q, answer) : answer(200, await recent(q));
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
// Waits until this device has kept a copy of the data.
const kept = async (page) => {
  await ready(page);
  await page.waitForFunction(() => localStorage.getItem('training-copy'), null, { polling: 50 });
};
// GitHub does not answer until the function this gives back is called.
const hold = (hub) => {
  let go;
  const free = new Promise((ok) => (go = ok));
  hub.before = async () => {
    await free;
  };
  return go;
};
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
      await page.waitForSelector('#sorry:not([hidden])');
      assert.match(await page.textContent('#swhy'), /damaged/);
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
  async 'a training you already gave an effort is not logged as a second one'() {
    const { page, hub, msg } = await open((d) => {
      d.app.garmin.acts.g900 = { ...d.app.garmin.acts.g2, date: '2026-12-22', min: 31, effort: 5 };
    });
    await ready(page);
    page.on('dialog', (d) => d.accept());
    await logRun(page, 33, '2026-12-22', 7);
    await msg();
    assert.deepEqual([hub.data().acts, hub.data().app.garmin.acts.g900.effort], [{}, 7]);
  },
  async 'a training that Garmin brings in while you log it is counted once'() {
    const { page, hub, msg } = await open();
    await ready(page);
    let asked = 0;
    page.on('dialog', (d) => (asked++, d.accept()));
    // The page does not know of it yet.
    hub.edit(
      (d) => (d.app.garmin.acts.g900 = { ...d.app.garmin.acts.g2, date: '2026-12-22', min: 31, note: '' }),
    );
    await logRun(page, 33, '2026-12-22', 4);
    assert.match(await msg(), /added to the training from Garmin/);
    assert.deepEqual([hub.data().acts, hub.data().app.garmin.acts.g900.effort, asked], [{}, 4, 1]);
    assert.equal(hub.data().plan[run].status, 'planned');
  },
  async 'a move, a drop and an undo use the day that Garmin has by now'() {
    const { page, hub } = await open();
    await ready(page);
    const settle = () => page.evaluate(() => line),
      follow = () => hub.edit((d) => (d.plan[run].garmin = 'synced')),
      now = () => {
        const p = hub.data().plan[run];
        return [p.date, p.oldDate, p.garmin, p.status];
      };
    await page.click('[data-day="2026-12-26"]');
    await settle();
    assert.deepEqual(now(), ['2026-12-26', '2026-12-23', 'pending', 'planned']);
    // Garmin's calendar follows, and this page has not heard of it.
    follow();
    await page.evaluate((id) => move(id, '2026-12-28'), run);
    await settle();
    assert.deepEqual(now(), ['2026-12-28', '2026-12-26', 'pending', 'planned']);
    follow();
    await page.click('#msg button');
    await settle();
    assert.deepEqual(now(), ['2026-12-26', '2026-12-28', 'pending', 'planned']);
    follow();
    await page.evaluate((id) => drop(id), run);
    await settle();
    assert.deepEqual(now(), ['2026-12-26', '2026-12-26', 'pending', 'skipped']);
    assert.deepEqual(hub.errors, []);
  },
  async 'a second quick tap cannot open a session again that Garmin has finished'() {
    const { page, hub } = await open();
    await ready(page);
    hub.edit((d) => Object.assign(d.plan[run], { status: 'done', doneBy: 'g999' }));
    await page.evaluate((id) => {
      move(id, '2026-12-25');
      move(id, '2026-12-26');
      return line;
    }, run);
    const p = hub.data().plan[run];
    assert.deepEqual([p.status, p.doneBy, p.date], ['done', 'g999', '2026-12-23']);
    assert.match(await page.textContent('#msg'), /changed in the meantime/);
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
    await page.evaluate(() => Store.wipe());
    await page.reload();
    await page.waitForSelector('#sorry:not([hidden])');
    assert.match(await page.textContent('#swhy'), /Could not reach GitHub/);
    assert.ok(await page.isHidden('#app'));
    if (shots) await page.screenshot({ path: path.join(shots, 'sorry.png') });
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
  async 'a double tap moves a training and writes it down once'() {
    const { page, hub } = await open();
    await ready(page);
    hub.before = (q) => q.method() === 'PUT' && new Promise((ok) => setTimeout(ok, 200));
    await page.dblclick('[data-day="2026-12-26"]');
    await page.waitForTimeout(1200);
    assert.equal(hub.data().plan[run].date, '2026-12-26');
    assert.equal(hub.puts, 1);
  },
  async 'undo after two quick moves goes back one step'() {
    const { page, hub } = await open();
    await ready(page);
    await page.evaluate((id) => {
      move(id, '2026-12-25');
      return move(id, '2026-12-26');
    }, run);
    await page.click('#msg button');
    await page.waitForTimeout(600);
    const p = hub.data().plan[run];
    assert.deepEqual([p.date, p.oldDate, p.garmin], ['2026-12-25', '2026-12-23', 'pending']);
  },
  async 'removing a logged training leaves later changes alone'() {
    const { page, hub, msg } = await open((d) => delete d.plan['2026-12-25-gym']);
    await ready(page);
    // A very hard ride today moves the run of tomorrow. Garmin follows, and then you move it yourself.
    await page.click('#log');
    await page.selectOption('#f-kind', 'bike');
    await page.fill('#f-min', '60');
    await page.fill('#f-date', '2026-12-22');
    await page.$eval('#f-eff', (e) => (e.value = 10));
    await page.click('#lf .ink');
    await msg();
    const [id] = Object.keys(hub.data().acts),
      moved = hub.data().plan[run].date;
    assert.notEqual(moved, '2026-12-23');
    hub.edit((d) => Object.assign(d.plan[run], { garmin: 'synced', oldDate: null }));
    const kept = JSON.stringify(hub.data());
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForTimeout(400);
    const remove = async () => {
      await page.click(`[data-del="${id}"]`);
      await page.waitForFunction((x) => !S.acts.has(x), id, { polling: 50 });
    };
    await remove();
    let p = hub.data().plan[run];
    assert.deepEqual([p.date, p.oldDate, p.garmin], ['2026-12-23', moved, 'pending'], 'garmin moves it back');
    hub.text = kept;
    hub.sha++;
    await page.reload();
    await ready(page);
    await page.waitForSelector(`[data-del="${id}"]`);
    await page.evaluate((x) => move(x, '2026-12-28'), run);
    await remove();
    p = hub.data().plan[run];
    assert.deepEqual([p.date, p.oldDate], ['2026-12-28', moved], 'your own later move stays');
  },
  async 'I did this finishes the session you pressed it on'() {
    const { page, hub, msg } = await open((d) => {
      d.plan.x = { ...d.plan[run], title: 'Intervals', hard: true, date: '2026-12-22' };
    });
    await ready(page);
    await page.click('#ndone');
    await page.$eval('#f-eff', (e) => (e.value = 4));
    await page.click('#lf .ink');
    await msg();
    assert.deepEqual([hub.data().plan.x.status, hub.data().plan[run].status], ['done', 'planned']);
  },
  async 'sets are saved although Garmin finished the session a moment before'() {
    const { page, hub } = await open((d) =>
      Object.assign(d.plan['2026-12-24-gym'], { date: '2026-12-22', steps: ['Bench press 3 × 8'] }),
    );
    await ready(page);
    await page.evaluate(() => Gym.open('2026-12-24-gym'));
    await page.click('#gd [data-g="set"]');
    hub.edit((d) => Object.assign(d.plan['2026-12-24-gym'], { status: 'done', doneBy: 'g999' }));
    await page.click('#gd [data-g="save"]');
    await page.waitForTimeout(1200);
    const p = hub.data().plan['2026-12-24-gym'];
    assert.deepEqual([p.status, p.doneBy, p.sets?.length], ['done', 'g999', 1]);
    assert.ok(await page.isHidden('#gd'));
  },
  async 'logging out waits for a save that is on its way'() {
    const { page, hub } = await open();
    await ready(page);
    hub.before = (q) => q.method() === 'PUT' && new Promise((ok) => setTimeout(ok, 500));
    await page.click('[data-day="2026-12-26"]');
    // The first request is still being prepared here.
    await page.evaluate((id) => {
      move('2026-12-24-gym', '2026-12-25');
      $('lock').click();
    }, run);
    await page.waitForSelector('#setup:not([hidden])');
    const d = hub.data();
    assert.deepEqual([d.plan[run].date, d.plan['2026-12-24-gym'].date], ['2026-12-26', '2026-12-25']);
  },
  async 'logging out closes every open tab'() {
    const { page, ctx } = await open();
    await ready(page);
    const other = await ctx.newPage();
    await other.addInitScript(() => {
      if (!sessionStorage.getItem('was')) {
        sessionStorage.setItem('training-session', 'good');
        sessionStorage.setItem('training-sets-x', '[]');
      }
      sessionStorage.setItem('was', 1);
    });
    await other.goto(`http://localhost:${port}/`);
    await ready(other);
    await ctx.clock.setFixedTime(new Date('2026-12-22T13:05:00+01:00'));
    await page.click('#lock');
    for (const p of [page, other]) {
      await p.waitForSelector('#setup:not([hidden])');
      assert.deepEqual(
        await p.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('training-'))),
        [],
      );
    }
  },
  async 'a page nobody used for a day and a half logs out, a daily look does not'() {
    const { page, ctx } = await open();
    await ready(page);
    await page.evaluate(() => {
      localStorage.setItem('training-login', '{}');
      sessionStorage.setItem('training-sets-x', '[]');
    });
    const wake = async (time) => {
      await ctx.clock.setFixedTime(new Date(time));
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await page.waitForTimeout(400);
    };
    await wake('2026-12-23T23:00:00+01:00');
    assert.ok(await page.isVisible('#main'));
    await page.keyboard.press('Shift');
    await wake('2026-12-25T10:00:00+01:00');
    assert.ok(await page.isVisible('#main'));
    await page.keyboard.press('Shift');
    await wake('2026-12-26T23:00:00+01:00');
    await page.waitForSelector('#login:not([hidden])');
    assert.match(await page.textContent('#lerr'), /not used for a day and a half/);
    if (shots) await page.screenshot({ path: path.join(shots, 'idle.png') });
    assert.deepEqual(
      await page.evaluate(() =>
        ['training-session', 'training-sets-x'].map((k) => sessionStorage.getItem(k)),
      ),
      [null, '[]'],
    );
  },
  async 'the reason why Garmin was not read is told in plain words'() {
    for (const [error, words, link] of [
      ['key', /Garmin refused the key.*Save a new key/, /settings\/secrets\/actions$/],
      ['away', /Garmin does not answer right now.*See the Garmin job/, /actions$/],
      ['new', /See the Garmin job/, /actions$/],
    ]) {
      const { page, ctx } = await open((d) => (d.app.sync = { error, since: '2026-12-22T12:00:00+01:00' }));
      await ready(page);
      await page.waitForSelector('#upd a');
      assert.match(await page.textContent('#upd'), words);
      assert.match(await page.getAttribute('#upd a', 'href'), link);
      if (shots) await page.screenshot({ path: path.join(shots, 'garmin-' + error + '.png') });
      await ctx.close();
    }
  },
  async 'the end of the GitHub key is told four weeks before'() {
    const { page } = await open();
    await ready(page);
    const told = (made) =>
      page.evaluate((m) => {
        localStorage.setItem('training-login', JSON.stringify(m ? { made: Date.parse(m) } : {}));
        synced();
        return $('upd').textContent;
      }, made);
    assert.match(await told('2026-01-05T12:00:00Z'), /access key ends around 6 January\. Before then/);
    if (shots) await page.screenshot({ path: path.join(shots, 'ends.png') });
    for (const made of ['2026-03-01T12:00:00Z', '2025-12-01T12:00:00Z', null])
      assert.doesNotMatch(await told(made), /access key/);
    // A real login: setting up keeps the date, and a key from before that gets one at the next login.
    const dates = await page.evaluate(async () => {
      const made = () => JSON.parse(localStorage.getItem('training-login')).made;
      await Store.lock('good', 'password-123');
      const a = made(),
        { made: _, ...old } = JSON.parse(localStorage.getItem('training-login'));
      localStorage.setItem('training-login', JSON.stringify(old));
      return [a, await Store.unlock('password-123'), made()];
    });
    const now = Date.parse('2026-12-22T13:00:00+01:00');
    assert.deepEqual(dates, [now, 'good', now]);
  },
  async 'an older iPhone without the newest browser features can save and see messages'() {
    const { page, ctx, hub, msg } = await open();
    await ctx.addInitScript(() => {
      delete AbortSignal.timeout;
      delete window.structuredClone;
      delete window.CompressionStream;
      delete window.BroadcastChannel;
      delete Navigator.prototype.wakeLock;
      for (const k of ['popover', 'showPopover', 'hidePopover', 'togglePopover'])
        delete HTMLElement.prototype[k];
      const p = Element.prototype.matches;
      Element.prototype.matches = function (s) {
        if (s.includes(':popover-open')) throw new SyntaxError(s);
        return p.call(this, s);
      };
      new MutationObserver(() => document.querySelector('#msg[popover]')?.removeAttribute('popover')).observe(
        document,
        { childList: true, subtree: true },
      );
    });
    await page.reload();
    await ready(page);
    await page.click('[data-day="2026-12-26"]');
    await msg();
    assert.equal(hub.data().plan[run].date, '2026-12-26');
    // A save that fails while a dialog is open is still readable on top of it.
    hub.key = 'new';
    await logRun(page, 33, '2026-12-22', 4);
    await page.waitForFunction(() => /GitHub refused/.test($('msg').textContent), null, { polling: 50 });
    assert.ok(
      await page.evaluate(() => {
        const r = $('msg').getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === $('msg');
      }),
    );
    if (shots) await page.screenshot({ path: path.join(shots, 'old-phone.png') });
    await page.click('#ld [data-close]');
    await page.waitForTimeout(100);
    assert.ok(await page.isVisible('#msg'));
    assert.deepEqual(hub.errors, []);
  },
  async 'old data shows at once, and newer data takes its place'() {
    const { page, hub } = await open();
    await kept(page);
    hub.edit((d) => Object.assign(d.plan[run], { date: '2026-12-26' }));
    const go = hold(hub);
    await page.reload();
    await ready(page);
    assert.match(await page.textContent('#head'), /Easy 5 km tomorrow/);
    assert.match(await page.textContent('#upd'), /last read today at 12:30/);
    await page.waitForFunction(() => /This is from last time/.test($('upd').textContent), null, {
      polling: 50,
    });
    if (shots) await page.screenshot({ path: path.join(shots, 'old-data.png') });
    // A window that was opened on the old data closes, because its buttons may be wrong now.
    await page.click('#nopen');
    const before = await page.evaluate(() => localStorage.getItem('training-copy'));
    go();
    await page.waitForFunction(() => !/tomorrow/.test($('head').textContent), null, { polling: 50 });
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.match(await page.textContent('#msg'), /this window closed/);
    assert.match(await page.textContent('#upd'), /last read today at 12:30\. *$/);
    await page.waitForFunction((b) => localStorage.getItem('training-copy') !== b, before, { polling: 50 });
    assert.deepEqual(hub.errors, []);
  },
  async 'when nothing is newer, the page does not move'() {
    const { page, hub } = await open();
    await kept(page);
    const go = hold(hub);
    await page.reload();
    await ready(page);
    await page.focus('#days button:nth-child(3)');
    await page.evaluate(() => (document.activeElement.mark = 1));
    go();
    await page.waitForFunction(() => !db.old(), null, { polling: 50 });
    assert.equal(await page.evaluate(() => document.activeElement.mark), 1);
  },
  async 'a save while old data shows is built on the newest data'() {
    const { page, hub, msg } = await open();
    await kept(page);
    // Only a night came in, so your tap still means the same.
    hub.edit((d) => (d.app.series.extra = 'new'));
    const go = hold(hub);
    await page.reload();
    await ready(page);
    await page.click('[data-day="2026-12-26"]');
    await msg();
    assert.match(await page.textContent('#msg'), /Checking for newer data/);
    await page.waitForTimeout(200);
    assert.equal(hub.puts, 0);
    go();
    await page.waitForFunction(() => /is now/.test($('msg').textContent), null, { polling: 50 });
    assert.equal(hub.data().plan[run].date, '2026-12-26');
    assert.equal(hub.data().app.series.extra, 'new');
    assert.equal(hub.puts, 1);
  },
  async 'a tap on old trainings that have changed saves nothing and says so'() {
    const { page, hub } = await open();
    await kept(page);
    // On the phone the same run was moved, and Garmin followed.
    hub.edit((d) => Object.assign(d.plan[run], { date: '2026-12-25', garmin: 'synced', oldDate: null }));
    const go = hold(hub);
    await page.reload();
    await ready(page);
    await page.evaluate((id) => {
      move(id, '2026-12-26');
      move(id, '2026-12-27');
    }, run);
    await page.waitForTimeout(200);
    go();
    await page.waitForFunction(() => /Newer trainings came in/.test($('msg').textContent), null, {
      polling: 50,
    });
    await page.waitForTimeout(300);
    assert.equal(hub.puts, 0);
    assert.equal(hub.data().plan[run].date, '2026-12-25');
    // The same tap again counts, now that you have seen the new day.
    await page.evaluate((id) => move(id, '2026-12-26'), run);
    assert.deepEqual([hub.data().plan[run].date, hub.data().plan[run].oldDate], ['2026-12-26', '2026-12-25']);
  },
  async 'without GitHub the old data stays readable, a save fails clearly and trying again works'() {
    const { page, hub } = await open();
    await kept(page);
    hub.before = async (q, route) => (await route.abort('internetdisconnected'), true);
    await page.reload();
    await ready(page);
    await page.waitForSelector('#upd button');
    assert.match(await page.textContent('#upd'), /cannot reach your data right now/);
    if (shots) await page.screenshot({ path: path.join(shots, 'offline.png') });
    await page.click('[data-day="2026-12-26"]');
    await page.waitForFunction(() => /did not save/.test($('msg').textContent), null, { polling: 50 });
    assert.match(await page.textContent('#head'), /tomorrow/);
    hub.before = async () => {};
    await page.click('#upd button');
    await page.waitForFunction(() => !$('upd').querySelector('button'), null, { polling: 50 });
    assert.equal(await page.evaluate(() => db.old()), false);
    assert.equal(hub.puts, 0);
  },
  async 'a first open that fails can be tried again without the password'() {
    const { page, hub } = await open();
    await kept(page);
    await page.evaluate(() => Store.wipe());
    hub.before = async (q, route) => (
      await route.fulfill({ status: 502, headers: { 'access-control-allow-origin': '*' }, body: '{}' }),
      true
    );
    await page.reload();
    await page.waitForSelector('#sorry:not([hidden])');
    hub.before = async () => {};
    await page.click('#retry');
    await ready(page);
    assert.match(await page.textContent('#head'), /tomorrow/);
    assert.ok(await page.isHidden('#gate'));
  },
  async 'the empty dashboard shows while GitHub is slow'() {
    const { page, hub } = await open();
    await kept(page);
    await page.evaluate(() => Store.wipe());
    const go = hold(hub);
    await page.reload();
    await page.waitForSelector('#ghost');
    assert.ok(await page.isHidden('#gate'));
    assert.ok(await page.isHidden('#log'));
    assert.ok(await page.isVisible('#lock'));
    await page.waitForFunction(() => /slow to answer/.test($('nsub').textContent), null, {
      polling: 50,
      timeout: 8000,
    });
    if (shots) await page.screenshot({ path: path.join(shots, 'empty.png') });
    go();
    await ready(page);
    assert.ok(await page.isHidden('#ghost'));
    assert.doesNotMatch(await page.textContent('#nsub'), /slow/);
  },
  async 'a page in the background is drawn too'() {
    const { page, ctx } = await open();
    await ctx.addInitScript(() => (window.requestAnimationFrame = () => 0));
    await page.reload();
    await ready(page);
    assert.match(await page.textContent('#head'), /Easy 5 km tomorrow/);
  },
  async 'opening the app after a while asks Garmin for a reading and shows what came in'() {
    const { page, hub } = await open((d) => (d.app.summary.updatedAt = '2026-12-22T10:00:00+01:00'));
    const puts = [];
    hub.ask = (q, answer) => {
      if (q.method() === 'GET') return answer(404, {});
      puts.push(Buffer.from(q.postDataJSON().content, 'base64').toString());
      setTimeout(
        () =>
          hub.edit((d) => {
            d.app.summary.updatedAt = '2026-12-22T13:00:20+01:00';
            d.app.garmin.acts.new = { date: '2026-12-22', time: '12:00', kind: 'run', name: 'Run', min: 30, km: 5, src: 'garmin' }; // prettier-ignore
          }),
        1000,
      );
      return answer(201, {});
    };
    await ready(page);
    await page.waitForFunction(() => /last read today at 10:00\. Reading it again now/.test($('upd').textContent), null, { polling: 50 }); // prettier-ignore
    assert.ok(await page.isDisabled('#reread'));
    if (shots) await page.screenshot({ path: path.join(shots, 'reading.png') });
    await page.waitForFunction(() => /last read today at 13:00\. *$/.test($('upd').textContent), null, { polling: 50, timeout: 9000 }); // prettier-ignore
    assert.equal(await page.evaluate(() => S.acts.has('new')), true);
    assert.deepEqual(puts, ['2026-12-22T12:00:00.000Z']);
    if (shots) await page.screenshot({ path: path.join(shots, 'read.png') });
    assert.deepEqual(hub.errors, []);
  },
  async 'Update now asks again, says when there is nothing new and when it cannot start'() {
    const { page, hub } = await open((d) => (d.app.summary.updatedAt = '2026-12-22T12:55:00+01:00'));
    let puts = 0,
      status = 201;
    hub.ask = async (q, answer) => {
      if (q.method() === 'GET') return answer(200, await recent(q));
      puts++;
      if (status === 201) hub.edit((d) => (d.app.summary.updatedAt = '2026-12-22T13:00:20+01:00'));
      return answer(status, {});
    };
    await ready(page);
    await page.waitForTimeout(500);
    assert.equal(puts, 0);
    await page.click('#reread');
    await page.waitForFunction(() => /nothing new/.test($('upd').textContent), null, { polling: 50, timeout: 9000 }); // prettier-ignore
    assert.equal(puts, 1);
    status = 500;
    await page.click('#reread');
    await page.waitForFunction(() => /could not start/.test($('upd').textContent), null, { polling: 50 });
    assert.ok(await page.isEnabled('#reread'));
    assert.deepEqual(hub.errors, []);
  },
  async 'staying signed in opens a new tab without the password, until you log out'() {
    const { page, ctx, hub } = await open();
    await ready(page);
    const fresh = async () => {
      const p = await ctx.newPage();
      p.setDefaultTimeout(6000);
      await p.addInitScript(() => {
        if (!sessionStorage.getItem('was')) sessionStorage.setItem('was', 1), sessionStorage.removeItem('training-session'); // prettier-ignore
      });
      await p.goto(`http://localhost:${port}/`);
      return p;
    };
    // Set up with the box ticked.
    await page.click('#lock');
    await page.waitForSelector('#setup:not([hidden])');
    for (const [id, v] of [['#tok', hub.key], ['#p1', 'password-123'], ['#p2', 'password-123']]) await page.fill(id, v); // prettier-ignore
    await page.check('#stay2');
    if (shots) await page.screenshot({ path: path.join(shots, 'stay.png'), fullPage: true });
    await page.click('#setup .ink');
    await ready(page);
    const kept = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    assert.ok(!kept.includes(btoa('good')) && !kept.includes('"good'));
    // The key in the browser does not give itself out.
    assert.equal(
      await page.evaluate(
        () =>
          new Promise((ok) => {
            const r = indexedDB.open('training', 1);
            r.onsuccess = () => {
              const q = r.result.transaction('keys').objectStore('keys').get('stay');
              q.onsuccess = () => (r.result.close(), ok(q.result.extractable));
            };
          }),
      ),
      false,
    );
    const second = await fresh();
    await ready(second);
    // Three days without a tap does not log out now, and a month later it still opens.
    await ctx.clock.setFixedTime(new Date('2027-01-25T10:00:00+01:00'));
    await second.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await second.waitForTimeout(400);
    assert.ok(await second.isVisible('#main'));
    const third = await fresh();
    await ready(third);
    // Logging out ends it everywhere.
    await third.click('#lock');
    await third.waitForSelector('#login:not([hidden])');
    await second.waitForSelector('#login:not([hidden])');
    if (shots) await third.screenshot({ path: path.join(shots, 'login.png'), fullPage: true });
    const fourth = await fresh();
    await fourth.waitForSelector('#login:not([hidden])');
    // Without the tick a new tab asks for the password.
    await fourth.fill('#pw', 'password-123');
    await fourth.click('#login .ink');
    await ready(fourth);
    await (await fresh()).waitForSelector('#login:not([hidden])');
    // With it, but not opened for more than two months.
    const last = await fresh();
    await last.waitForSelector('#login:not([hidden])');
    await last.fill('#pw', 'password-123');
    await last.check('#stay');
    await last.click('#login .ink');
    await ready(last);
    await ctx.clock.setFixedTime(new Date('2027-03-28T10:00:00+01:00'));
    await (await fresh()).waitForSelector('#login:not([hidden])');
    assert.deepEqual(hub.errors, []);
  },
  async 'the copy on this device is encrypted, and only the right key opens it'() {
    const { page } = await open();
    await kept(page);
    const all = await page.evaluate(() => JSON.stringify({ ...localStorage }));
    for (const word of ['Easy 5 km', 'garmin', 'plan', 'good', '2026-12-23'])
      assert.ok(!all.includes(word), word + ' is readable');
    assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).sort()), [
      'training-seen',
      'training-session',
      'training-since',
      'was',
    ]);
    const read = (key) => page.evaluate((k) => Store.open(k).peek(), key);
    assert.equal(await read('good'), true);
    assert.equal(await read('goof'), false);
    assert.equal(await page.evaluate(() => localStorage.getItem('training-copy')), null);
  },
  async 'logging out throws the copy away, also when a save arrives later'() {
    const { page, hub, ctx } = await open();
    await kept(page);
    const other = await ctx.newPage();
    await other.goto(`http://localhost:${port}/training-none`);
    const copy = () => other.evaluate(() => localStorage.getItem('training-copy'));
    let arrived;
    hub.before = async (q) => {
      if (q.method() !== 'PUT') return;
      await new Promise((ok) => (arrived = ok));
    };
    await page.click('[data-day="2026-12-26"]');
    await page.waitForTimeout(200);
    await page.click('#lock');
    assert.equal(await copy(), null);
    arrived();
    await page.waitForSelector('#setup:not([hidden])');
    assert.equal(hub.data().plan[run].date, '2026-12-26');
    await page.waitForTimeout(200);
    assert.equal(await copy(), null);
    assert.doesNotMatch(await page.evaluate(() => document.body.textContent), /Easy 5 km/);
  },
  async 'a copy from before logging out, or older than two weeks, is not opened'() {
    const { page, ctx } = await open();
    await kept(page);
    const copy = await page.evaluate(() => localStorage.getItem('training-copy'));
    const left = async (change) => {
      await page.evaluate((c) => {
        sessionStorage.removeItem('training-session');
        localStorage.setItem('training-copy', c);
      }, copy);
      await change();
      await page.reload();
      await page.waitForSelector('#setup:not([hidden])');
      return page.evaluate(() => localStorage.getItem('training-copy'));
    };
    assert.equal(await left(() => {}), copy);
    await ctx.clock.setFixedTime(new Date('2027-01-06T13:00:00+01:00'));
    assert.equal(await left(() => {}), null);
    await ctx.clock.setFixedTime(new Date('2026-12-22T14:00:00+01:00'));
    assert.equal(
      await left(() => page.evaluate(() => localStorage.setItem('training-out', Date.now()))),
      null,
    );
  },
  async 'a key that GitHub no longer accepts closes the old data'() {
    const { page, hub } = await open();
    await kept(page);
    hub.key = 'new';
    await page.reload();
    await page.waitForSelector('#setup:not([hidden])');
    assert.match(await page.textContent('#serr'), /did not accept this access key/);
    assert.ok(await page.isHidden('#app'));
    assert.deepEqual(
      await page.evaluate(() => [
        localStorage.getItem('training-copy'),
        sessionStorage.getItem('training-session'),
      ]),
      [null, null],
    );
  },
  async 'after the password the data from last time shows before GitHub answers'() {
    const { page, hub, ctx } = await open();
    await kept(page);
    await page.evaluate(() => Store.lock('good', 'password-123'));
    await page.reload();
    await kept(page);
    const go = hold(hub),
      tab = await ctx.newPage();
    await tab.goto(`http://localhost:${port}/`);
    await tab.waitForSelector('#login:not([hidden])');
    await tab.fill('#pw', 'wrong-password');
    await tab.click('#login .ink');
    await tab.waitForFunction(() => /not right/.test($('lerr').textContent), null, { polling: 50 });
    assert.ok(await tab.isHidden('#app'));
    await tab.fill('#pw', 'password-123');
    await tab.click('#login .ink');
    await ready(tab);
    assert.equal(await tab.evaluate(() => db.old()), true);
    assert.equal(await tab.inputValue('#pw'), '');
    go();
    await tab.waitForFunction(() => !db.old(), null, { polling: 50 });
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
