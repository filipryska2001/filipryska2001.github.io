// Browser test of opening without a connection (training/sw.js), with made-up data and a server that can misbehave.
// Run: node tests/offline.test.js [port]
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..'),
  port = +process.argv[2] || 8156,
  site = `http://localhost:${port}/`,
  app = site + 'training/';
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  css: 'text/css',
  webp: 'image/webp',
  woff2: 'font/woff2',
};
const example = fs.readFileSync(path.join(__dirname, 'example-data.json'));
// What the server does. `v` is the version on it: every script and style sheet says which version it is.
let hub;
const fresh = () =>
  (hub = { v: 5, down: false, slow: 0, fail: () => false, half: () => false, hits: [], sw: null, on: true });
const server = http.createServer(async (q, r) => {
  const h = hub,
    [name, query] = q.url.split('?'),
    file = path.join(root, name.endsWith('/') ? name + 'index.html' : name),
    kind = file.split('.').pop();
  h.hits.push(q.url);
  if (h.down) return q.socket.destroy();
  if (h.slow) await new Promise((ok) => setTimeout(ok, h.slow));
  if (h.down || h.fail(name)) return q.socket.destroy();
  let body;
  // The real pages there lead to another address.
  if (['/', '/ruc-finance-lab/'].includes(name))
    return (r.setHeader('content-type', types.html), r.end('theirs'));
  try {
    body = fs.readFileSync(file);
  } catch {
    r.statusCode = 404;
    return r.end('no');
  }
  if (name.startsWith('/training/')) {
    if (kind === 'html') {
      body = String(body)
        .replace(/\?v=\d+"/g, (m) => (m === '?v=2"' ? m : `?v=${h.v}"`))
        .replace('Next training<', `Next training<!--${h.v}--><`);
      if (!h.on) body = body.replace(/.*<meta name="offline".*\n/, '');
    } else if (name.endsWith('/sw.js')) body = h.sw ?? body;
    else if (kind === 'js') body += `\n;(self.V ??= {})['${path.basename(name)}'] = ${h.v};`;
    else if (kind === 'css') body += `\n:root{--v-${path.basename(name, '.css')}:${h.v}}`;
  }
  // The same as GitHub Pages: kept for ten minutes, and the part after ? means nothing.
  r.setHeader('cache-control', 'max-age=600');
  r.setHeader('content-type', types[kind] || 'text/plain');
  if (h.half(name)) {
    r.setHeader('content-length', body.length);
    r.write(body.slice(0, body.length / 2));
    return setTimeout(() => q.socket.destroy(), 50);
  }
  r.end(body);
});
let browser;
async function phone() {
  fresh();
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, locale: 'en-GB' }),
    api = { down: false, hits: 0 };
  await ctx.route('https://api.github.com/**', (route) => {
    const q = route.request(),
      headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (api.down || hub.down) return route.abort('internetdisconnected');
    if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    api.hits++;
    const body = q.url().includes('/contents/')
      ? { sha: 's1', content: example.toString('base64') }
      : { private: true };
    return route.fulfill({ status: 200, headers, json: body });
  });
  const visit = async (login = true) => {
    const page = await ctx.newPage();
    if (login) await page.addInitScript(() => sessionStorage.setItem('training-session', 'secret-key'));
    page.setDefaultTimeout(9000);
    return page;
  };
  // Without the browser's own memory, as after a day. A service worker and its copy are not part of that.
  const forget = async (page) => {
    const c = await ctx.newCDPSession(page);
    await c.send('Network.clearBrowserCache');
    await c.detach();
  };
  return { ctx, visit, forget, api };
}
const open = async (page) => {
  const from = Date.now();
  await page.goto(app);
  await page.waitForFunction(() => !document.querySelector('#main').hidden);
  return Date.now() - from;
};
// The version of the page and of every script and style sheet in it. More than one means a mix.
const versions = (page) =>
  page.evaluate(() => {
    const css = getComputedStyle(document.documentElement);
    return [
      ...new Set([
        +document.querySelector('.kick').innerHTML.match(/<!--(\d+)/)[1],
        ...Object.values(self.V),
        ...['style', 'gym', 'detail', 'charts'].map((n) => +css.getPropertyValue('--v-' + n)),
      ]),
    ];
  });
const copies = (page) =>
  page.evaluate(async () => {
    const out = [];
    for (const k of await caches.keys())
      out.push({
        k,
        files: (await (await caches.open(k)).keys()).map((r) => r.url.replace(location.origin, '')),
      });
    return out;
  });
const until = async (f, what) => {
  for (let n = 0; n < 100; n++) {
    if (await f()) return;
    await new Promise((ok) => setTimeout(ok, 100));
  }
  assert.fail('never: ' + what);
};
const ready = (page, v) =>
  until(async () => {
    const c = await copies(page);
    return (
      c.length === 1 && c[0].files.includes('/training/') && c[0].files.includes(`/training/app.js?v=${v}`)
    );
  }, 'one whole copy of version ' + v);
const regs = (page) =>
  page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope));
const controlled = (page) => page.evaluate(() => !!navigator.serviceWorker.controller);

const checks = {
  async 'opens without a connection, also after the app was closed, and never keeps private data'() {
    const { visit, forget, api, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    const [c] = await copies(page);
    assert.equal(new Set(c.files.map((f) => f.split('?')[0])).size, c.files.length, 'one copy per file');
    assert.ok(c.files.length > 20 && c.files.every((f) => f.startsWith('/training/')), String(c.files));
    const text = await page.evaluate(async () => {
      let t = '';
      for (const k of await caches.keys())
        for (const r of await (await caches.open(k)).matchAll()) t += await r.text();
      return t;
    });
    assert.ok(!text.includes('secret-key') && !text.includes('"garmin"') && !text.includes('Example lifts.'));
    await page.evaluate(() => Store.lock('secret-key', 'a good password'));
    await open(page);
    await until(() => page.evaluate(() => !!localStorage.getItem('training-copy')), 'the encrypted data');
    assert.ok(api.hits > 1, 'GitHub is asked directly');
    // The whole app is gone from memory, and there is no connection at all.
    await forget(page);
    await page.close();
    hub.down = true;
    const p2 = await visit(false);
    await p2.goto(app);
    await p2.fill('#pw', 'a good password');
    await p2.keyboard.press('Enter');
    await p2.waitForFunction(() => !document.querySelector('#main').hidden);
    assert.deepEqual(await versions(p2), [5]);
    assert.ok(await p2.evaluate(() => document.fonts.check('16px Barlow')));
    await ctx.close();
  },
  async 'without the worker the same visit fails, so the gain is real'() {
    const { visit, forget, ctx } = await phone();
    hub.on = false;
    const page = await visit();
    await open(page);
    assert.deepEqual([await regs(page), await copies(page)], [[], []]);
    await forget(page);
    hub.down = true;
    await assert.rejects(page.goto(app), /ERR_/);
    await ctx.close();
  },
  async 'a new version shows at once and replaces the whole copy'() {
    const { visit, forget, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    for (const v of [6, 7, 6]) {
      // The last one goes back.
      await forget(page);
      hub.v = v;
      await open(page);
      assert.deepEqual(await versions(page), [v]);
      await ready(page, v);
      await forget(page);
      hub.down = true;
      await open(page);
      assert.deepEqual(await versions(page), [v], 'without a connection');
      hub.down = false;
    }
    await ctx.close();
  },
  async 'half of the files of a new version fail: the old copy stays whole, and nothing is ever mixed'() {
    const { visit, forget, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    for (const way of ['fail', 'half']) {
      await forget(page);
      hub.v = 6;
      hub[way] = (n) => /(app|gym|charts)\.js|detail\.css|barlow-400\.woff2/.test(n);
      await page.goto(app).catch(() => {});
      await page.waitForTimeout(1500);
      await until(async () => (await copies(page)).length === 1, 'cleaned up');
      const [c] = await copies(page);
      assert.ok(c.files.includes('/training/app.js?v=5') && !c.files.some((f) => f.endsWith('v=6')));
      // The connection goes: the old version, all of it.
      await forget(page);
      hub.down = true;
      await open(page);
      assert.deepEqual(await versions(page), [5]);
      hub.down = false;
      hub[way] = () => false;
    }
    await forget(page);
    await open(page);
    assert.deepEqual(await versions(page), [6], 'and the new one as soon as it can');
    await ready(page, 6);
    // The same version with files that fail on the way opens from the copy.
    await forget(page);
    hub.fail = (n) => /(app|gym|plan)\.js|style\.css/.test(n);
    await open(page);
    assert.deepEqual(await versions(page), [6]);
    await ctx.close();
  },
  async 'the browser still remembers the old page when a new version is there'() {
    const { visit, ctx, forget } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    hub.v = 6;
    const p2 = await visit();
    await open(p2);
    // The page may be the old one from memory for ten minutes, as without a worker. The copy is the new one.
    assert.equal((await versions(p2)).length, 1);
    await forget(p2);
    await open(p2);
    await ready(p2, 6);
    hub.down = true;
    await forget(p2);
    await open(p2);
    assert.deepEqual(await versions(p2), [6]);
    await ctx.close();
  },
  async 'a very slow connection opens the copy after three seconds, and the new version the next time'() {
    const { visit, forget, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    await forget(page);
    hub.v = 6;
    hub.slow = 4500;
    const ms = await open(page);
    assert.ok(ms > 2800 && ms < 4400, ms + ' ms');
    assert.deepEqual(await versions(page), [5]);
    hub.slow = 0;
    await ready(page, 6);
    await forget(page);
    await open(page);
    assert.deepEqual(await versions(page), [6]);
    await ctx.close();
  },
  async 'one line in index.html switches it off everywhere'() {
    const { visit, forget, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    await forget(page);
    hub.on = false;
    await open(page);
    await until(async () => !(await copies(page)).length, 'no copy');
    await until(async () => !(await regs(page)).length, 'no worker');
    await open(page);
    assert.equal(await controlled(page), false);
    hub.down = true;
    await forget(page);
    await assert.rejects(page.goto(app), /ERR_/);
    await ctx.close();
  },
  async 'a broken worker is replaced or removed by a new sw.js'() {
    const { visit, forget, ctx } = await phone();
    // The worst case: it answers every page and file with nonsense.
    hub.sw =
      "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('fetch',(e)=>e.respondWith(new Response('broken')))";
    const page = await visit();
    await open(page);
    await until(
      () => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active),
      'active',
    );
    await page.goto(app);
    assert.equal(await page.textContent('body'), 'broken');
    hub.sw =
      "self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',(e)=>e.waitUntil(caches.keys().then((ks)=>Promise.all(ks.filter((k)=>k.startsWith('training-files-')).map((k)=>caches.delete(k)))).then(()=>self.registration.unregister())))";
    hub.on = false;
    let n = 0;
    await until(async () => {
      n++;
      await page.goto(app);
      if ((await page.textContent('body')) !== 'broken') return true;
      // Chromium looks for a new sw.js about a second after the page has loaded.
      await page.waitForTimeout(3000);
    }, 'the page again');
    await forget(page);
    await open(page);
    console.log(`      back after ${n} visits`);
    assert.deepEqual(await versions(page), [5]);
    assert.deepEqual(await regs(page), []);
    await ctx.close();
  },
  async 'forty visits with random versions and lost files never mix, and open more often than without'() {
    const opened = {};
    // The same row of numbers every time.
    let seed;
    const dice = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const on of [true, false]) {
      seed = 42;
      const { visit, forget, ctx } = await phone();
      hub.on = on;
      const page = await visit();
      await open(page);
      if (on) await ready(page, 5);
      opened[on] = 0;
      for (let n = 0; n < 40; n++) {
        await forget(page);
        hub.v = 5 + Math.floor(dice() * 3);
        const lost = [0, 0.05, 0.3, 1][Math.floor(dice() * 4)];
        hub.fail = () => dice() < lost;
        const came = await page.goto(app).catch(() => {});
        if (!came) continue;
        await page.waitForTimeout(250);
        const v = (await versions(page)).filter(Boolean);
        assert.equal(v.length, 1, `visit ${n}: a mix of ${v}`);
        if (await page.evaluate(() => Object.keys(self.V || {}).length === 11 && !$('main').hidden))
          opened[on]++;
      }
      await ctx.close();
    }
    console.log(`      opened ${opened.true} of 40 with it, ${opened.false} of 40 without`);
    assert.ok(opened.true > opened.false);
  },
  async 'other folders are left alone'() {
    const { visit, ctx } = await phone();
    const page = await visit();
    await open(page);
    await ready(page, 5);
    await page.evaluate(async () =>
      (await caches.open('rfl-v7')).put('/ruc-finance-lab/x', new Response('theirs')),
    );
    assert.deepEqual(await regs(page), [app]);
    await page.goto(site + 'ruc-finance-lab/');
    assert.equal(await controlled(page), false);
    await page.goto(site);
    assert.equal(await controlled(page), false);
    hub.on = false;
    await open(page);
    await until(async () => (await copies(page)).length === 1, 'only their cache');
    assert.equal((await copies(page))[0].k, 'rfl-v7');
    await ctx.close();
  },
};
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  browser = await chromium.launch();
  let bad = 0;
  for (const [name, f] of Object.entries(checks)) {
    if (process.argv[3] && !name.includes(process.argv[3])) continue;
    try {
      await f();
      console.log('ok    ' + name);
    } catch (e) {
      bad++;
      console.log('WRONG ' + name + '\n', e);
    }
  }
  await browser.close();
  server.close();
  server.closeAllConnections();
  console.log(bad ? bad + ' wrong' : 'all good');
  process.exit(bad ? 1 : 0);
})();
