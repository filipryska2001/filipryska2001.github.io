// Measures how long the app takes to show your training on slow networks. Not a pass or fail test.
// GitHub is a small local HTTPS server here, so preflights, connections and waiting are real.
// Run: node tests/speed.js [port] [folder of the app]. It also uses the next port. ONLY=3G runs just that row.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'),
  http2 = require('http2'),
  os = require('os'),
  path = require('path'),
  zlib = require('zlib');
const port = +process.argv[2] || 8126,
  root = process.argv[3] || path.join(__dirname, '..', 'training');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'speed-'));
execFileSync(
  'openssl',
  ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost'].concat([
    '-keyout',
    tmp + '/key',
    '-out',
    tmp + '/crt',
  ]),
  { stdio: 'ignore' },
);
const tls = { key: fs.readFileSync(tmp + '/key'), cert: fs.readFileSync(tmp + '/crt'), allowHTTP1: true };
fs.rmSync(tmp, { recursive: true });
const types = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };
// Like GitHub Pages: compressed, and kept by the browser for ten minutes.
const pages = http2.createSecureServer(tls, (q, r) => {
  const name = q.url.split('?')[0],
    file = name === '/' ? 'index.html' : name.slice(1),
    ext = file.split('.').pop();
  try {
    let body = fs.readFileSync(path.join(root, file));
    const head = { 'content-type': types[ext] || 'application/octet-stream', 'cache-control': 'max-age=600' };
    if (types[ext]) {
      // The page talks to the stand-in, and its own security policy then blocks the real GitHub.
      body = zlib.gzipSync(
        String(body).replaceAll('https://api.github.com', `https://localhost:${port + 1}`),
      );
      head['content-encoding'] = 'gzip';
    }
    r.writeHead(200, head);
    r.end(body);
  } catch {
    r.writeHead(404);
    r.end();
  }
});
let delay = 0,
  asked = [];
const example = fs.readFileSync(path.join(__dirname, 'example-data.json'));
const api = http2.createSecureServer(tls, async (q, r) => {
  asked.push(q.method);
  await new Promise((ok) => setTimeout(ok, delay));
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-max-age': '86400',
  };
  if (q.method === 'OPTIONS') return r.writeHead(204, cors).end();
  const body = q.url.includes('/contents/')
    ? { sha: 's1', size: example.length, content: example.toString('base64') }
    : { private: true };
  r.writeHead(200, { ...cors, 'content-type': 'application/json' });
  r.end(JSON.stringify(body));
});
(async () => {
  await Promise.all([
    new Promise((ok) => pages.listen(port, ok)),
    new Promise((ok) => api.listen(port + 1, ok)),
  ]);
  const browser = await chromium.launch();
  const row = async (label, wait, net, stalled) => {
    if (process.env.ONLY && !label.includes(process.env.ONLY)) return;
    delay = 0;
    const ctx = await browser.newContext({
    reducedMotion: 'reduce',
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
      timezoneId: 'Europe/Copenhagen',
      locale: 'en-GB',
    });
  await require('./show-all')(ctx);
    // Writes down when the login form, the first calm view and the training itself can be seen.
    await ctx.addInitScript((stalled) => {
      if (stalled) window.requestAnimationFrame = () => 0;
      const T = (window.T = {}),
        vis = (e) => e && e.getClientRects().length > 0;
      const tick = setInterval(() => {
        const at = Math.round(performance.now()),
          $ = (i) => document.getElementById(i);
        if (vis($('login'))) T.form ??= at;
        if (vis($('next'))) T.view ??= at;
        if (vis($('main')) && vis($('head')) && !/^Loading/.test($('head').textContent)) {
          T.data ??= at;
          clearInterval(tick);
        }
      }, 5);
    }, stalled);
    const page = await ctx.newPage();
    const slow = async (p) => {
      const c = await ctx.newCDPSession(p);
      await c.send('Network.enable');
      if (net) await c.send('Network.emulateNetworkConditions', { offline: false, ...net });
      return c;
    };
    const url = `https://localhost:${port}/`,
      drawn = (p) =>
        p
          .waitForFunction(() => T.data, null, { polling: 20, timeout: 20000 })
          .then(
            () => 1,
            () => 0,
          );
    // Set up once at full speed, as Filip did long ago.
    await page.goto(url);
    await page.evaluate(() => Store.lock('good', 'password-123'));
    const login = async (p) => {
      await p.waitForSelector('#login:not([hidden])', { timeout: 60000 });
      await p.fill('#pw', 'password-123');
      const from = await p.evaluate(() => {
        document.querySelector('#login .ink').click();
        return performance.now();
      });
      if (!(await drawn(p))) return 'never';
      return Math.round((await p.evaluate(() => T.data)) - from);
    };
    // First open: empty file cache and no earlier data on this device.
    let c = await slow(page);
    await c.send('Network.clearBrowserCache');
    delay = wait;
    asked = [];
    await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
    const first = await login(page),
      form = await page.evaluate(() => T.form),
      n = asked.length;
    await page.waitForTimeout(stalled ? 200 : 2500 + 4 * wait);
    const re = [];
    for (let i = 0; i < 3; i++) {
      await page.reload({ waitUntil: 'commit', timeout: 60000 });
      const done = !stalled || page.waitForTimeout(6000).then(() => page.evaluate(() => !!T.data));
      const ok = stalled ? await done : await drawn(page);
      re.push(ok ? await page.evaluate(() => [T.view, T.data]) : [0, 'never']);
      if (!stalled) await page.waitForTimeout(500 + 4 * wait);
    }
    // A new tab later on: the password again, with the files and any earlier data still on the device.
    const tab = await ctx.newPage();
    await slow(tab);
    await tab.goto(url, { waitUntil: 'commit', timeout: 60000 });
    const again = stalled ? '' : await login(tab);
    re.sort((a, b) => a[1] - b[1]);
    console.log(
      [label.padEnd(30), form, first, again, re[1][0], re[1][1], n]
        .map((x) => String(x).padStart(9))
        .join(' '),
    );
    await ctx.close();
  };
  console.log('Milliseconds. "login" counts from the tap on Log in until your training is on the screen.');
  console.log(
    ['network'.padEnd(30), 'form', 'login 1st', 'login 2nd', 'rel. view', 'rel. data', 'requests']
      .map((x) => x.padStart(9))
      .join(' '),
  );
  const g3 = { latency: 400, downloadThroughput: 50000, uploadThroughput: 50000 };
  await row('fast', 20);
  await row('API 300 ms', 300);
  await row('API 800 ms', 800);
  await row('API 300 ms and slow 3G', 300, g3);
  await row('page in the background', 20, null, true);
  await browser.close();
  pages.close();
  api.close();
  process.exit();
})();
