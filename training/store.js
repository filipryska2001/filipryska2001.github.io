// Reads and saves data.json in a private GitHub repository, with an access key that only its owner has.
const Store = (() => {
  const owner = 'filipryska2001',
    repo = 'training-data',
    base = `https://api.github.com/repos/${owner}/${repo}`,
    KEY = 'training-login',
    SES = 'training-session',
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
  const call = async (t, url, o = {}) => {
    const r = await fetch(url, {
      cache: 'no-store',
      ...o,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + t,
        ...(o.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
    if (!r.ok) throw Object.assign(new Error('GitHub ' + r.status), { status: r.status });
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
    localStorage.setItem(KEY, JSON.stringify({ salt: b64(salt), iv: b64(iv), ct: b64(ct) }));
  }
  async function unlock(pw) {
    const s = JSON.parse(localStorage.getItem(KEY));
    return new TextDecoder().decode(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: un(s.iv) }, await key(pw, un(s.salt)), un(s.ct)),
    );
  }
  function open(t) {
    let data = {},
      sha,
      ops = [],
      cb = () => {},
      busy = false;
    const get = async () => {
      const f = await call(t, base + '/contents/data.json');
      sha = f.sha;
      data = JSON.parse(new TextDecoder().decode(un(f.content)));
    };
    const load = async () => {
      await check(t);
      try {
        await get();
      } catch (e) {
        if (e.status !== 404) throw e;
        data = {};
      }
      cb(data);
    };
    const apply = () => {
      for (const [op, p, v] of ops) {
        const [c, id] = p.split('/');
        data[c] ??= {};
        if (op === 'delete') delete data[c][id];
        else data[c][id] = op === 'update' ? { ...data[c][id], ...v } : v;
      }
    };
    async function commit() {
      if (!ops.length) return;
      busy = true;
      try {
        for (let n = 0; ; n++) {
          if (n || !sha)
            await get().catch((e) => {
              if (e.status !== 404) throw e;
            });
          const keep = structuredClone(data);
          apply();
          try {
            const r = await call(t, base + '/contents/data.json', {
              method: 'PUT',
              body: JSON.stringify({
                message: 'Update training',
                content: b64(new TextEncoder().encode(JSON.stringify(data, null, 1))),
                ...(sha ? { sha } : {}),
              }),
            });
            sha = r.content.sha;
            break;
          } catch (e) {
            data = keep;
            if (n > 2 || (e.status !== 409 && e.status !== 422)) throw e;
          }
        }
        ops = [];
        cb(data);
      } finally {
        busy = false;
      }
    }
    const fresh = () => {
      if (!document.hidden && !busy && !ops.length) {
        const was = sha;
        get()
          .then(() => {
            if (sha !== was) cb(data);
          })
          .catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', fresh);
    setInterval(fresh, 120000);
    return {
      load,
      commit,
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
          ops.push(['update', p, v]);
        },
        delete: async () => {
          ops.push(['delete', p]);
        },
      }),
    };
  }
  return {
    owner,
    check,
    lock,
    unlock,
    open,
    known: () => !!localStorage.getItem(KEY),
    keep: (t) => sessionStorage.setItem(SES, t),
    session: () => sessionStorage.getItem(SES),
    leave: () => sessionStorage.removeItem(SES),
  };
})();
