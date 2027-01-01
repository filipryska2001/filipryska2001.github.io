// Browser test of logging in on a phone with the code or the link from a computer. Made-up data, no real GitHub.
// Run: node tests/phone.test.js [port] [folder for screenshots]. With JSQR set to the jsqr package it also reads the
// drawn code the way a camera does.
const { chromium, devices } = require('playwright');
const recent = require('./ask.js');
const assert = require('node:assert/strict');
const fs = require('fs'),
  http = require('http'),
  path = require('path');
const root = path.join(__dirname, '..', 'training'),
  port = +process.argv[2] || 8133,
  shots = process.argv[3],
  url = `http://localhost:${port}/`,
  // As long as a real one.
  KEY = 'github_pat_' + 'a1B2c3D4e5F'.repeat(8).slice(0, 82),
  PW = 'password-123';
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml', webp: 'image/webp', woff2: 'font/woff2' }; // prettier-ignore
const server = http.createServer((q, r) => {
  const name = q.url.split('?')[0];
  try {
    const f = path.join(root, name === '/' ? 'index.html' : name),
      body = fs.readFileSync(f);
    r.setHeader('content-type', types[f.split('.').pop()] || 'text/plain');
    r.end(body);
  } catch {
    r.statusCode = 404;
    r.end();
  }
});
(async () => {
  await new Promise((ok) => server.listen(port, ok));
  const browser = await chromium.launch(),
    file = fs.readFileSync(path.join(__dirname, 'example-data.json')),
    errors = [],
    asked = [];
  let valid = KEY;
  const device = async (o, init) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', timezoneId: 'Europe/Copenhagen', ...o });
    await ctx.clock.setFixedTime(new Date('2026-12-22T13:00:00+01:00'));
    if (init) await ctx.addInitScript(init);
    await ctx.route('https://api.github.com/**', async (route) => {
      const q = route.request(),
        headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, // prettier-ignore
        answer = (status, body) =>
          route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(body) });
      if (q.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      if (q.headers().authorization !== 'Bearer ' + valid) return answer(401, {});
      if (!q.url().includes('/contents/')) return answer(200, { private: true });
      if (q.url().includes('/sync/ask')) return answer(200, await recent(q));
      return answer(200, { sha: 's1', content: file.toString('base64') });
    });
    ctx.on('request', (q) => asked.push(q.url()));
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => /Content Security Policy/.test(m.text()) && errors.push(m.text()));
    return page;
  };
  const shot = (p, n) => shots && p.screenshot({ path: path.join(shots, n + '.png') });
  const inside = (p) => p.waitForSelector('#app:not([hidden]) #main');
  const shown = (p, id) => p.waitForSelector(`#${id}:not([hidden])`);
  const setup = async (p, key, pw) => {
    await p.fill('#tok', key);
    await p.fill('#p1', pw);
    await p.fill('#p2', pw);
    await p.click('#setup .ink');
    await inside(p);
  };
  const login = async (p, pw) => {
    await p.fill('#pw', pw);
    await p.click('#login .ink');
  };
  const code = async (p, pw) => {
    await p.click('#addp');
    await p.fill('#ppw', pw);
    await p.click('#pgo');
    await p.waitForSelector('#pqr svg');
    await p.click('#pcopy');
    return p.evaluate(() => navigator.clipboard.readText());
  };
  const phone = devices['iPhone 13'];
  delete phone.defaultBrowserType;
  const wide = { viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] };

  const pc = await device(wide);
  await pc.goto(url);
  await shown(pc, 'setup');
  await setup(pc, KEY, PW);

  // The code needs the password, also on a page that is open already.
  await pc.click('#addp');
  await pc.fill('#ppw', 'not-this-one');
  await pc.click('#pgo');
  await pc.waitForFunction(() => /not right/.test(document.getElementById('perr').textContent));
  assert.equal(await pc.locator('#pqr svg').count(), 0);
  await pc.click('#pd [data-close]');
  const link = await code(pc, PW);
  await shot(pc, 'computer-code');
  assert.ok(link.startsWith(url + '#in='));
  const raw = Buffer.from(link.split('#in=')[1], 'base64url').toString('latin1');
  assert.ok(
    !link.includes('github_pat') && !raw.includes('github_pat'),
    'the key is not readable in the link',
  );
  if (process.env.JSQR) {
    const scan = require(process.env.JSQR);
    const px = await pc.evaluate(async () => {
      const svg = document.querySelector('#pqr svg').cloneNode(true),
        n = svg.viewBox.baseVal.width * 4,
        c = Object.assign(document.createElement('canvas'), { width: n, height: n }),
        g = c.getContext('2d');
      g.fillStyle = '#fff';
      g.fillRect(0, 0, n, n);
      g.fillStyle = '#000';
      g.scale(4, 4);
      g.fill(new Path2D(svg.querySelector('path').getAttribute('d')));
      return { n, d: [...g.getImageData(0, 0, n, n).data] };
    });
    assert.equal(scan(Uint8ClampedArray.from(px.d), px.n, px.n)?.data, link, 'a camera reads the same link');
    console.log('ok the drawn code reads back as the link');
  }
  await pc.click('#pd [data-close]');
  // Closing takes the code away.
  await pc.waitForSelector('#pqr svg', { state: 'detached' });
  console.log('ok the computer shows a code after the password');

  // Scanned on a phone that has never been set up.
  const ph = await device(phone);
  await ph.goto(link);
  await shown(ph, 'login');
  assert.equal(await ph.evaluate(() => location.href), url, 'the link leaves the address bar');
  assert.ok(await ph.isVisible('#joined'));
  assert.ok(await ph.isChecked('#stay'), 'staying signed in is ticked on a phone');
  await shot(ph, 'phone-login');
  await login(ph, 'not-this-one');
  await ph.waitForFunction(() => /not right/.test(document.getElementById('lerr').textContent));
  assert.equal(await ph.evaluate(() => localStorage.getItem('training-login')), null, 'nothing kept yet');
  await ph.reload();
  await shown(ph, 'login');
  await login(ph, PW);
  await inside(ph);
  await shot(ph, 'phone-in');
  for (const w of [320, 390]) {
    await ph.setViewportSize({ width: w, height: 700 });
    assert.ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'fits at ' + w);
    const [a, b] = await ph.evaluate(() =>
      ['log', 'lock'].map((i) => document.getElementById(i).getBoundingClientRect().top),
    );
    assert.equal(a, b, 'the buttons stay on one line at ' + w);
    await shot(ph, 'phone-top-' + w);
  }
  const again = await ph.context().newPage();
  await again.goto(url);
  await inside(again);
  // The saved link keeps working as a bookmark and goes straight in.
  await again.goto(link.replace('#', '?b#'));
  await inside(again);
  console.log('ok the phone is in with the password, and stays in');

  // After logging out the password is enough, without the link.
  await ph.click('#lock');
  await shown(ph, 'login');
  await login(ph, PW);
  await inside(ph);

  // The app on an iPhone's home screen starts empty, so the link is pasted there.
  const safari = await device({ ...phone, permissions: ['clipboard-read', 'clipboard-write'] }, () =>
    Object.defineProperty(navigator, 'standalone', { value: false }),
  );
  await safari.goto(link);
  await shown(safari, 'forhome');
  await shot(safari, 'iphone-safari');
  await safari.click('#jcopy');
  assert.equal(await safari.evaluate(() => navigator.clipboard.readText()), link);
  const home = await device(phone, () => Object.defineProperty(navigator, 'standalone', { value: true }));
  await home.goto(url);
  await shown(home, 'setup');
  await shot(home, 'iphone-home-empty');
  await home.fill('#jlink', link.slice(0, -9));
  await home.click('#juse');
  await home.waitForFunction(() => /not complete/.test(document.getElementById('jerr').textContent));
  await home.fill('#jlink', ' ' + link + '\n');
  await home.click('#juse');
  await shown(home, 'login');
  assert.ok(await home.isHidden('#forhome'));
  await login(home, PW);
  await inside(home);
  console.log('ok a pasted link works in the home screen app');

  // A broken link says so.
  const bad = await device(phone);
  await bad.goto(url + '#in=abc');
  await shown(bad, 'setup');
  assert.match(await bad.textContent('#serr'), /not complete/);

  // Somebody else's link does not replace your login: your own password still opens your own data.
  const other = await device(wide);
  await other.goto(url);
  await other.clock.setFixedTime(new Date('2026-12-25T13:00:00+01:00'));
  valid = 'stranger';
  await setup(other, 'stranger', 'their-password');
  const theirs = await code(other, 'their-password');
  valid = KEY;
  const before = await ph.evaluate(() => localStorage.getItem('training-login'));
  await ph.goto(theirs);
  await shown(ph, 'login');
  await login(ph, PW);
  await inside(ph);
  assert.equal(await ph.evaluate(() => localStorage.getItem('training-login')), before);
  // A new key next year: the newer link takes over from the login that was there.
  valid = 'stranger';
  await ph.goto(theirs);
  await shown(ph, 'login');
  await login(ph, 'their-password');
  await inside(ph);
  assert.notEqual(await ph.evaluate(() => localStorage.getItem('training-login')), before);
  console.log('ok broken, strange and newer links');

  assert.ok(!asked.some((u) => u.includes('in=') || u.includes('github_pat')), 'the link is never sent');
  assert.deepEqual(errors, []);
  await browser.close();
  server.close();
  console.log('All good');
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
