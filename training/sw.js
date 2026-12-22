// Opens the page without a connection. The network always comes first; the copy is only for a gym in a cellar.
// - One copy of one whole version: a cache gets its page last, so a cache without a page is unfinished and never used.
//   A page from the copy gets all its files from the copy. A page from the network only gets a file with the same ?v=.
// - Only the page and the css, js, fonts and pictures it names. Nothing from api.github.com, nothing private, nothing
//   outside this folder.
// - To switch it off: remove <meta name="offline"> from index.html. Every device then cleans up on its next visit with
//   a connection. If this file itself is broken, publish it with only the two lines of `off` in an activate event.
const NAME = 'training-files-',
  SLOW = 3000,
  ROOT = new URL('./', self.location).href,
  ON = '<meta name="offline"',
  fromCopy = new Set();
const mine = async () => (await caches.keys()).filter((k) => k.startsWith(NAME));
async function copy() {
  for (const k of await mine()) {
    const c = await caches.open(k);
    if (await c.match(ROOT)) return c;
  }
}
async function off() {
  for (const k of await mine()) await caches.delete(k);
  await self.registration.unregister();
}
// The name says which page it is. A new day also makes a new copy, in case a file changed without a new number.
const name = async (html) => {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(html)));
  return (
    NAME +
    new Date().toISOString().slice(0, 10) +
    '-' +
    [...h.slice(0, 8)].map((x) => x.toString(16)).join('')
  );
};
const ask = async (url) => {
  const r = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout?.(60000) });
  if (!r.ok || r.redirected) throw new Error(url);
  return r;
};
const links = (text, find, base) =>
  [...text.matchAll(find)]
    .map((m) => new URL(m[1], base).href)
    .filter((u) => u.startsWith(ROOT) && /\.(css|js|woff2|webp)(\?|$)/.test(u));
let keeping;
// Downloads the version that is on the server now, all of it or nothing, and then drops the one before.
const keep = (seen) =>
  (keeping ??= (async () => {
    let made;
    try {
      if (seen && (await caches.has(await name(seen)))) return;
      const html = await (await ask(ROOT)).text();
      if (!html.includes(ON)) return await off();
      const id = await name(html);
      if (await caches.has(id)) {
        if (await (await caches.open(id)).match(ROOT)) return;
        await caches.delete(id);
      }
      const files = new Map(),
        get = async (u) => {
          if (files.has(u)) return;
          files.set(u);
          const r = await ask(u);
          files.set(u, r);
          if (/\.css(\?|$)/.test(u))
            await Promise.all(links(await r.clone().text(), /url\(["']?([^"')]+)/g, u).map(get));
        };
      await Promise.all(links(html, /(?:src|href)="([^"]+)"/g, ROOT).map(get));
      const c = await caches.open((made = id));
      for (const [u, r] of files) await c.put(u, r);
      // A new version that came in between would make a mix.
      if ((await (await ask(ROOT)).text()) !== html) throw new Error('changed');
      await c.put(ROOT, new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } }));
      made = '';
      for (const k of await mine()) if (k !== id) await caches.delete(k);
    } catch {
      if (made) await caches.delete(made);
    } finally {
      keeping = null;
    }
  })());
// The network, or `other` after SLOW ms, after an error and when the server is down. Without a copy: the network.
const first = (net, other) =>
  new Promise((ok, no) => {
    const instead = async (last) => {
        const c = await other().catch(() => {});
        if (c) ok(c);
        else last?.();
      },
      t = setTimeout(instead, SLOW);
    net.then(
      (r) => {
        clearTimeout(t);
        if (r.status >= 500) instead(() => ok(r));
        else ok(r);
      },
      (e) => {
        clearTimeout(t);
        instead(() => no(e));
      },
    );
  });
// Waits for the whole answer, because a weak connection also stops halfway.
const whole = async (req) => {
  const r = await fetch(req);
  if (r.ok) await r.clone().arrayBuffer();
  return r;
};
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(keep());
});
self.addEventListener('fetch', (e) => {
  const req = e.request,
    url = new URL(req.url),
    bare = url.origin + url.pathname;
  if (req.method !== 'GET' || !bare.startsWith(ROOT)) return;
  if (req.mode === 'navigate') {
    if (bare !== ROOT && bare !== ROOT + 'index.html') return;
    const net = whole(req);
    e.waitUntil(net.then(async (r) => r.ok && keep(await r.clone().text())).catch(() => {}));
    e.respondWith(
      first(
        net.then((r) => r.clone()),
        async () => {
          const r = await (await copy())?.match(ROOT);
          if (r) fromCopy.add(e.resultingClientId);
          return r;
        },
      ),
    );
    return;
  }
  const saved = async () => (await copy())?.match(req.url);
  e.respondWith(fromCopy.has(e.clientId) ? saved().then((r) => r || fetch(req)) : first(whole(req), saved));
});
