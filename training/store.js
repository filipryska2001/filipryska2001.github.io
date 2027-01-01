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
    COPY = 'training-copy',
    STAY = 'training-stay',
    JOIN = 'training-join',
    // "Stay signed in" ends when this device has not opened the app for this long.
    STAY_AGE = 60 * 864e5,
    // An older copy is more confusing than helpful, and private data should not lie around.
    COPY_AGE = 14 * 864e5,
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
  // The last data this device has seen, so the page opens at once. It is encrypted with a key made from the GitHub
  // access key, which itself is only kept behind the password. So the copy opens for nobody who could not open the
  // data on GitHub, and it is thrown away on logging out. It is only for looking at: saves always start from GitHub.
  const copyKey = async (t, salt) =>
    crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt, info: new TextEncoder().encode(COPY) },
      await crypto.subtle.importKey('raw', new TextEncoder().encode(t), 'HKDF', false, ['deriveKey']),
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  const wipe = () => localStorage.removeItem(COPY);
  let writes = 0;
  // `mine` tells if this page may still keep a copy. It is asked again after encrypting, right before writing,
  // so a save that ends after logging out leaves nothing behind.
  async function keepCopy(t, data, sha, mine) {
    const n = ++writes;
    try {
      const salt = crypto.getRandomValues(new Uint8Array(16)),
        iv = crypto.getRandomValues(new Uint8Array(12)),
        ct = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv },
          await copyKey(t, salt),
          new TextEncoder().encode(JSON.stringify([sha, data])),
        );
      if (n === writes && mine())
        localStorage.setItem(
          COPY,
          JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct), at: Date.now() }),
        );
    } catch {
      // Full or blocked storage: the page works without a copy.
      wipe();
    }
  }
  // Gives [sha, data], or nothing when there is no copy that this key may open.
  async function readCopy(t) {
    try {
      const s = JSON.parse(localStorage.getItem(COPY));
      if (!s) return;
      const text = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: un(s.iv) },
        await copyKey(t, un(s.salt)),
        un(s.ct),
      );
      return JSON.parse(new TextDecoder().decode(text));
    } catch {
      wipe();
    }
  }
  // A copy that is too old, or from before the last time you logged out, is never opened.
  try {
    const { at } = JSON.parse(localStorage.getItem(COPY)) ?? { at: Date.now() },
      age = Date.now() - at;
    if (!(age >= -36e5 && age < COPY_AGE) || at < +localStorage.getItem(OUT)) wipe();
  } catch {
    wipe();
  }
  async function lock(t, pw) {
    wipe();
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
    drop();
  }
  const unwrap = async (pw, s) =>
    new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(s.iv) }, await key(pw, un(s.salt)), un(s.ct)),
    );
  // A login from another device comes in the address, after the #, which browsers never send to a server. It is the
  // same encrypted text that the other device keeps, so it opens only with the password. It waits here until that
  // password is given, and only then takes the place of what this device had.
  let join = null,
    halfLink = false;
  const saved = () => {
    try {
      return JSON.parse(localStorage.getItem(KEY));
    } catch {
      return null;
    }
  };
  const sec = (s) => Math.floor((s?.made || 0) / 1000);
  const drop = () => {
    join = null;
    sessionStorage.removeItem(JOIN);
  };
  // Gives true when this device waits for the password, false when it already has this login or a newer one.
  function offer(text) {
    const code = text.trim().match(/#in=([\w-]+)$/)?.[1];
    let u;
    try {
      u = un(code.replace(/-/g, '+').replace(/_/g, '/'));
    } catch {}
    // 4 bytes for the date, 16 salt, 12 iv, 2 for the length, and the encrypted key.
    if (!u || u.length < 51 || new DataView(u.buffer).getUint16(32) !== u.length - 34)
      throw new Error('link');
    const made = new DataView(u.buffer).getUint32(0) * 1000,
      s = { salt: b64(u.slice(4, 20)), iv: b64(u.slice(20, 32)), ct: b64(u.slice(34)), made };
    if (saved() && sec(saved()) >= sec(s)) return false;
    join = s;
    sessionStorage.setItem(JOIN, JSON.stringify(s));
    return true;
  }
  const pack = (s) => {
    const ct = un(s.ct),
      u = new Uint8Array(34 + ct.length),
      v = new DataView(u.buffer);
    v.setUint32(0, sec(s));
    u.set(un(s.salt), 4);
    u.set(un(s.iv), 20);
    v.setUint16(32, ct.length);
    u.set(ct, 34);
    const code = b64(u).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    return location.origin + location.pathname + '#in=' + code;
  };
  try {
    join = JSON.parse(sessionStorage.getItem(JOIN));
  } catch {}
  if (location.hash.startsWith('#in=')) {
    const text = location.hash;
    history.replaceState(null, '', location.pathname);
    try {
      offer(text);
    } catch {
      halfLink = true;
    }
  }
  async function unlock(pw) {
    if (join) {
      try {
        const t = await unwrap(pw, join);
        localStorage.setItem(KEY, JSON.stringify(join));
        wipe();
        drop();
        return t;
      } catch (e) {
        // The password may be the one this device already had.
        if (!saved()) throw e;
      }
    }
    const s = JSON.parse(localStorage.getItem(KEY));
    const t = await unwrap(pw, s);
    drop();
    // Keys saved before this date was kept: count from now, which is only a little late.
    if (!s.made) localStorage.setItem(KEY, JSON.stringify({ ...s, made: Date.now() }));
    return t;
  }
  // "Stay signed in on this device" keeps the access key without the password. It is encrypted with a key that the
  // browser holds and never gives out, so a copy of the stored text is of no use elsewhere. Whoever can use this
  // browser can open the app, so it is only on when you ask for it, and logging out throws it away.
  const vault = (f) =>
    new Promise((ok, no) => {
      const r = indexedDB.open('training', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('keys');
      r.onerror = () => no(r.error);
      r.onsuccess = () => {
        const tx = r.result.transaction('keys', 'readwrite'),
          q = f(tx.objectStore('keys'));
        tx.oncomplete = () => (r.result.close(), ok(q.result));
        tx.onabort = () => (r.result.close(), no(tx.error));
      };
    });
  const staying = () => {
    try {
      const { at } = JSON.parse(localStorage.getItem(STAY)) ?? {};
      return Date.now() - at < STAY_AGE;
    } catch {
      return false;
    }
  };
  async function stay(t) {
    const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]),
      iv = crypto.getRandomValues(new Uint8Array(12)),
      ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(t));
    await vault((s) => s.put(k, 'stay'));
    localStorage.setItem(STAY, JSON.stringify({ iv: b64(iv), ct: b64(ct), at: Date.now() }));
  }
  const unstay = () => {
    if (!localStorage.getItem(STAY)) return;
    localStorage.removeItem(STAY);
    vault((s) => s.delete('stay')).catch(() => {});
  };
  // Gives the access key when this device stays signed in.
  async function back() {
    try {
      if (!staying()) throw 0;
      const s = JSON.parse(localStorage.getItem(STAY)),
        k = await vault((x) => x.get('stay')),
        t = new TextDecoder().decode(
          await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(s.iv) }, k, un(s.ct)),
        );
      // Logged out in another tab in the meantime.
      if (!staying()) return;
      localStorage.setItem(STAY, JSON.stringify({ ...s, at: Date.now() }));
      return t;
    } catch {
      unstay();
    }
  }
  function open(t) {
    let data = {},
      sha,
      ops = [],
      cb = () => {},
      busy = false,
      saves = 0,
      trouble = null,
      // True while the page shows the copy and GitHub has not answered yet.
      old = false,
      // Goes up when GitHub turned out to have other trainings than the copy on the screen.
      era = 0,
      asking,
      live = false,
      gone = () => {};
    // Shows the data and keeps the copy up to date. `same` says that only the line about loading has to change,
    // so nothing moves under your finger.
    const tell = (same) => {
      cb(data, same);
      if (!old && live) keepCopy(t, data, sha, () => sessionStorage.getItem(SES) === t && !ended());
    };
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
    // One more try when GitHub has a hiccup. Without a connection there is no point in asking again at once.
    const twice = (f) =>
      f().catch(async (e) => {
        if (!(e.status >= 500)) throw e;
        await new Promise((ok) => setTimeout(ok, 500));
        return f();
      });
    const load = async () => {
      [, [data, sha]] = await Promise.all([twice(() => check(t)), twice(get).catch(missing)]);
    };
    // What decides about a move or a log. Other changes, such as a new night, do not matter for a save.
    const trainings = (d) => JSON.stringify([d.plan, d.acts, d.app?.garmin?.acts]);
    // Gets the data behind the copy on the screen. Everyone who needs it waits for the same answer.
    const renew = () =>
      (asking ??= (async () => {
        try {
          const [, [d, id]] = await Promise.all([twice(() => check(t)), twice(get)]),
            same = id === sha;
          if (trainings(d) !== trainings(data)) era++;
          [data, sha, old, trouble] = [d, id, false, null];
          tell(same);
        } catch (e) {
          if (denied(e)) {
            wipe();
            gone();
          }
          trouble = e;
          cb(data, true);
          throw e;
        } finally {
          asking = null;
        }
      })());
    // Tries again by itself, first soon and then less often.
    const chase = async () => {
      for (const s of [0, 5, 15, 40]) {
        await new Promise((ok) => setTimeout(ok, s * 1000));
        if (!old) return;
        if (await renew().then(() => 1, denied)) return;
      }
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
    const mark = (x) => x && JSON.stringify([x.status ?? null, x.doneBy ?? null]),
      // The day, and what Garmin's calendar has. A move or a drop is worked out from these.
      place = (x) => x && JSON.stringify([x.date ?? null, x.garmin ?? null, x.oldDate ?? null]),
      // Which trainings Garmin brought in. A training you log may be one of them.
      brought = (d) => Object.keys(d.app?.garmin?.acts || {}).join();
    const apply = (d, list) => {
      // Someone else may have finished, dropped or removed the same training since it was on the screen.
      let again = false;
      for (const [op, p, v, was, stood] of list) {
        const now = at(d, p);
        if (op === 'set' && stood !== undefined && !now && brought(d) !== stood) again = true;
        if (op !== 'update') continue;
        // Already so, for example because an earlier try did arrive.
        if (now && Object.keys(v).every((k) => JSON.stringify(now[k]) === JSON.stringify(v[k]))) continue;
        // Gym sets or an effort fit a session that was finished in the meantime just as well.
        if (now && !('status' in v || 'date' in v)) continue;
        if (!now || mark(now) !== was) throw new Error('changed');
        if (place(now) !== stood) again = true;
      }
      // The same training, but Garmin's calendar or another device moved it, or a new one came in:
      // whoever asked works it out again.
      if (again) throw new Error('again');
      for (const [op, p, v] of list) {
        const [parent, id] = find(d, p, true);
        if (op === 'delete') delete parent[id];
        else parent[id] = op === 'update' ? { ...parent[id], ...v } : v;
      }
    };
    async function commit() {
      // Never build a save on the copy.
      if (old) await renew();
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
              : !e.message.match(/^(broken|changed|again)$/);
            if (n > 2 || !again) throw e;
            await new Promise((ok) => setTimeout(ok, 300 * (n + 1)));
          }
        }
        trouble = null;
        tell();
      } catch (e) {
        if (sha !== was) tell();
        throw e;
      } finally {
        busy = false;
      }
    }
    const fresh = async () => {
      if (document.hidden || busy || ops.length) return;
      if (old) return renew().catch(() => {});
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
        if (denied(e)) wipe();
        trouble = e;
      }
      if (sha !== was) tell();
      else if (trouble !== had) cb(data, true);
    };
    return {
      // Shows the copy when there is one. Without one, load() has to come first.
      peek: async () => {
        const c = await readCopy(t);
        if (c) [sha, data, old] = [...c, true];
        return old;
      },
      load,
      // From here on the page shows this data. `f` runs on every change, `g` when GitHub no longer lets this key in.
      onData(f, g) {
        [cb, gone, live] = [f, g, true];
        tell();
        if (old) chase();
        document.addEventListener('visibilitychange', fresh);
        addEventListener('online', fresh);
        setInterval(fresh, 120000);
      },
      commit,
      // Waits for GitHub while the copy is on the screen. Gives false when that brought other trainings.
      settled: async (seen) => {
        if (old) await renew();
        return seen === era;
      },
      era: () => era,
      old: () => old,
      // Asks the Garmin job for a reading. Saving this small file starts it at once, while GitHub skips many of the
      // hourly runs. `read` is when Garmin was last read. Gives false when there is no need for a new reading yet.
      ask: async (force, read) => {
        const url = base + '/contents/sync/ask',
          f = await call(t, url).catch((e) => {
            if (e.status !== 404) throw e;
          }),
          last = f ? Date.parse(new TextDecoder().decode(un(f.content))) : NaN,
          ago = Date.now() - last;
        // Another device asked a moment ago and the answer is on its way.
        if (ago >= 0 && ago < 18e4 && !(read > last)) return true;
        if (!force && ago >= 0 && ago < 6e5) return false;
        await call(t, url, {
          method: 'PUT',
          body: JSON.stringify({
            message: 'Ask for a Garmin reading',
            content: btoa(new Date().toISOString()),
            ...(f ? { sha: f.sha } : {}),
          }),
        }).catch((e) => {
          if (![409, 422].includes(e.status)) throw e;
        });
        return true;
      },
      retry: () => (old ? renew().catch(() => {}) : fresh()),
      trouble: () => trouble,
      drop() {
        ops = [];
      },
      doc: (p) => ({
        set: async (v) => {
          ops.push(['set', p, v, null, ...(p.startsWith('acts/') ? [brought(data)] : [])]);
        },
        update: async (v) => {
          ops.push(['update', p, v, mark(at(data, p)), place(at(data, p))]);
        },
        delete: async () => {
          ops.push(['delete', p]);
        },
      }),
    };
  }
  // GitHub says this key may not see the data (any more), or the data is not private.
  const denied = (e) => [401, 403, 404].includes(e.status) || e.message === 'public';
  // Why this page has to close: 'out' after logging out in any tab, 'idle' after a long time without a tap.
  const ended = () =>
    !sessionStorage.getItem(SES) || +localStorage.getItem(OUT) > +sessionStorage.getItem(SINCE)
      ? 'out'
      : !staying() && Date.now() - (sessionStorage.getItem(SEEN) ?? Date.now()) > IDLE
        ? 'idle'
        : '';
  return {
    owner,
    denied,
    wipe,
    jobs: `https://github.com/${owner}/${repo}/actions`,
    secrets: `https://github.com/${owner}/${repo}/settings/secrets/actions`,
    check,
    lock,
    unlock,
    stay,
    unstay,
    staying,
    back,
    open,
    known: () => !!join || !!localStorage.getItem(KEY),
    offer,
    joining: () => !!join,
    halfLink: () => halfLink,
    // The address that logs in another device. The password is asked first, so an open page alone does not give it.
    link: async (pw) => {
      await unwrap(pw, saved());
      return pack({ ...saved(), made: saved().made || Date.now() });
    },
    // The address this device was just opened with.
    joinLink: () => pack(join),
    keep: (t) => {
      sessionStorage.setItem(SES, t);
      if (!sessionStorage.getItem(SINCE)) sessionStorage.setItem(SINCE, Date.now());
      sessionStorage.setItem(SEEN, Date.now());
    },
    seen: () => {
      if (Date.now() - sessionStorage.getItem(SEEN) > 60000) sessionStorage.setItem(SEEN, Date.now());
    },
    session: () => sessionStorage.getItem(SES),
    ended,
    leave: () => [SES, SINCE, SEEN].forEach((k) => sessionStorage.removeItem(k)),
    // Other tabs notice this and close too.
    leaveAll: () => {
      localStorage.setItem(OUT, Date.now());
      unstay();
      wipe();
    },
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
// With a login in this tab the page starts as the dashboard itself, still empty, instead of as the login box.
if (!Store.joining() && (Store.session() ? !Store.ended() : Store.staying()))
  document.documentElement.className = 'in';
