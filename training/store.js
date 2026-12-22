// Reads and saves data.json in a private GitHub repository, with an access key that only its owner has.
const Store = (() => {
  const owner = 'filipryska2001',
    repo = 'training-data',
    base = `https://api.github.com/repos/${owner}/${repo}`,
    KEY = 'training-login',
    SES = 'training-session',
    SINCE = 'training-since',
    SEEN = 'training-seen',
    OUT = 'training-out',
    // An open page logs out after this long without a tap. A look once a day, at any hour, never reaches it.
    IDLE = 36 * 36e5,
    YEAR = 366 * 864e5,
    ITER = 600000;
  const b64 = (u) => {
      let s = '';
      for (const x of new Uint8Array(u)) s += String.fromCharCode(x);
      return btoa(s);
    },
    un = (s) => Uint8Array.from(atob(s.replace(/\s/g, '')), (c) => c.charCodeAt(0));
  const key = async (pw, salt) =>
    crypto.subtle.deriveKey(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITER },
      await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  // Safari knows AbortSignal.timeout from version 16.
  const limit = (ms) => {
    if (AbortSignal.timeout) return AbortSignal.timeout(ms);
    const c = new AbortController();
    setTimeout(() => c.abort(), ms);
    return c.signal;
  };
  const call = async (t, url, o = {}) => {
    const r = await fetch(url, {
      cache: 'no-store',
      signal: limit(20000),
      ...o,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + t,
        ...(o.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (!r.ok) {
      // GitHub also answers 403 when an hour's requests are used up. That says nothing about the key.
      const status = r.status === 403 && r.headers.get('x-ratelimit-remaining') === '0' ? 429 : r.status;
      throw Object.assign(new Error('GitHub ' + status), { status });
    }
    return r.json();
  };
  async function check(t) {
    const r = await call(t, base);
    if (!r.private) throw new Error('public');
  }
  async function lock(t, pw) {
    const salt = crypto.getRandomValues(new Uint8Array(16)),
      iv = crypto.getRandomValues(new Uint8Array(12)),
      ct = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv },
        await key(pw, salt),
        new TextEncoder().encode(t),
      );
    localStorage.setItem(
      KEY,
      JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct), made: Date.now() }),
    );
  }
  async function unlock(pw) {
    const s = JSON.parse(localStorage.getItem(KEY));
    const t = new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(s.iv) }, await key(pw, un(s.salt)), un(s.ct)),
    );
    // Keys saved before this date was kept: count from now, which is only a little late.
    if (!s.made) localStorage.setItem(KEY, JSON.stringify({ ...s, made: Date.now() }));
    return t;
  }
  function open(t) {
    let data = {},
      sha,
      ops = [],
      cb = () => {},
      busy = false,
      saves = 0,
      trouble = null;
    const get = async () => {
      let f = await call(t, base + '/contents/data.json');
      const id = f.sha;
      // Above 1 MB this address leaves the content out, and the blob address still has it.
      if (!f.content && f.size) f = await call(t, base + '/git/blobs/' + id);
      let d;
      try {
        d = JSON.parse(new TextDecoder().decode(un(f.content)));
      } catch {}
      if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('broken');
      return [d, id];
    };
    const missing = (e) => {
      if (e.status !== 404) throw e;
      return [{}, undefined];
    };
    const load = async () => {
      [, [data, sha]] = await Promise.all([check(t), get().catch(missing)]);
      cb(data);
    };
    // 'app/garmin/acts/g1' names one entry; 'parent' is the object that holds it.
    const find = (d, p, make) => {
      const way = p.split('/'),
        id = way.pop();
      let parent = d;
      for (const k of way) parent = make ? (parent[k] ??= {}) : parent?.[k];
      return [parent, id];
    };
    const at = (d, p) => {
      const [parent, id] = find(d, p);
      return parent?.[id];
    };
    const mark = (x) => x && JSON.stringify([x.status ?? null, x.doneBy ?? null]);
    const apply = (d, list) => {
      // Someone else may have finished, dropped or removed the same training since it was on the screen.
      for (const [op, p, v, was] of list) {
        const now = at(d, p);
        if (op !== 'update' || (now && mark(now) === was)) continue;
        // Gym sets or an effort fit a session that was finished in the meantime just as well.
        if (now && !('status' in v || 'date' in v)) continue;
        if (!now || Object.keys(v).some((k) => JSON.stringify(now[k]) !== JSON.stringify(v[k])))
          throw new Error('changed');
      }
      for (const [op, p, v] of list) {
        const [parent, id] = find(d, p, true);
        if (op === 'delete') delete parent[id];
        else parent[id] = op === 'update' ? { ...parent[id], ...v } : v;
      }
    };
    async function commit() {
      const list = ops,
        was = sha;
      ops = [];
      if (!list.length) return;
      busy = true;
      saves++;
      try {
        for (let n = 0; ; n++) {
          try {
            if (n || !sha) [data, sha] = await get().catch(missing);
            const next = JSON.parse(JSON.stringify(data));
            apply(next, list);
            const text = JSON.stringify(next, null, 1);
            // The save before this one may have arrived although its answer got lost.
            if (n && text === JSON.stringify(data, null, 1)) break;
            const r = await call(t, base + '/contents/data.json', {
              method: 'PUT',
              body: JSON.stringify({
                message: 'Update training',
                content: b64(new TextEncoder().encode(text)),
                ...(sha ? { sha } : {}),
              }),
            });
            data = next;
            sha = r.content.sha;
            break;
          } catch (e) {
            // Try again after another save came first, after a lost connection and when GitHub has a hiccup.
            // Every change sets fixed values, so sending it twice does no harm.
            const again = e.status
              ? [409, 422].includes(e.status) || e.status >= 500
              : !e.message.match(/^(broken|changed)$/);
            if (n > 2 || !again) throw e;
            await new Promise((ok) => setTimeout(ok, 300 * (n + 1)));
          }
        }
        trouble = null;
        cb(data);
      } catch (e) {
        if (sha !== was) cb(data);
        throw e;
      } finally {
        busy = false;
      }
    }
    const fresh = async () => {
      if (document.hidden || busy || ops.length) return;
      const n = saves,
        was = sha,
        had = trouble;
      try {
        const got = await get();
        // A save that started meanwhile knows better than this answer.
        if (n !== saves) return;
        [data, sha] = got;
        trouble = null;
      } catch (e) {
        if (n !== saves) return;
        trouble = e;
      }
      if (sha !== was || trouble !== had) cb(data);
    };
    return {
      load: async () => {
        await load();
        document.addEventListener('visibilitychange', fresh);
        addEventListener('online', fresh);
        setInterval(fresh, 120000);
      },
      commit,
      trouble: () => trouble,
      drop() {
        ops = [];
      },
      onData(f) {
        cb = f;
        f(data);
      },
      doc: (p) => ({
        set: async (v) => {
          ops.push(['set', p, v]);
        },
        update: async (v) => {
          ops.push(['update', p, v, mark(at(data, p))]);
        },
        delete: async () => {
          ops.push(['delete', p]);
        },
      }),
    };
  }
  return {
    owner,
    jobs: `https://github.com/${owner}/${repo}/actions`,
    secrets: `https://github.com/${owner}/${repo}/settings/secrets/actions`,
    check,
    lock,
    unlock,
    open,
    known: () => !!localStorage.getItem(KEY),
    keep: (t) => {
      sessionStorage.setItem(SES, t);
      if (!sessionStorage.getItem(SINCE)) sessionStorage.setItem(SINCE, Date.now());
      sessionStorage.setItem(SEEN, Date.now());
    },
    seen: () => {
      if (Date.now() - sessionStorage.getItem(SEEN) > 60000) sessionStorage.setItem(SEEN, Date.now());
    },
    session: () => sessionStorage.getItem(SES),
    // Why this page has to close: 'out' after logging out in any tab, 'idle' after a long time without a tap.
    ended: () =>
      !sessionStorage.getItem(SES) || +localStorage.getItem(OUT) > +sessionStorage.getItem(SINCE)
        ? 'out'
        : Date.now() - (sessionStorage.getItem(SEEN) ?? Date.now()) > IDLE
          ? 'idle'
          : '',
    leave: () => [SES, SINCE, SEEN].forEach((k) => sessionStorage.removeItem(k)),
    // Other tabs notice this and close too.
    leaveAll: () => localStorage.setItem(OUT, Date.now()),
    // GitHub does not let a web page read when a key ends, so this counts a year from the setup, as the link asks for.
    ends: () => {
      try {
        const { made } = JSON.parse(localStorage.getItem(KEY));
        return made ? new Date(made + YEAR) : null;
      } catch {
        return null;
      }
    },
  };
})();
