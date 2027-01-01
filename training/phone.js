// Logging in on another device: a code to scan or a link to paste. Both hold the GitHub access key only in the
// encrypted form that store.js keeps, so they open nothing without the password.
const Phone = (() => {
  const half = 'That link is not complete. Copy it again on your other device.';
  let link = '';
  const clear = () => {
    link = '';
    $('pf').reset();
    $('perr').textContent = '';
    $('pqr').replaceChildren();
    $('pask').hidden = $('pgo').hidden = false;
    $('pshow').hidden = $('pcopy').hidden = true;
    $('pcopy').textContent = 'Copy link';
  };
  // The drawing of the code is only needed here, so it loads on the first use.
  let lib;
  const drawer = () =>
    (lib ??= new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = 'qr.js?v=19';
      s.onload = ok;
      s.onerror = () => {
        lib = null;
        s.remove();
        no(new Error('qr'));
      };
      document.head.append(s);
    }));
  const draw = (text) => {
    const q = qrcode(0, 'L');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(),
      ns = 'http://www.w3.org/2000/svg',
      svg = document.createElementNS(ns, 'svg'),
      path = document.createElementNS(ns, 'path');
    let d = '';
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    svg.setAttribute('viewBox', `0 0 ${n + 8} ${n + 8}`);
    svg.setAttribute('shape-rendering', 'crispEdges');
    path.setAttribute('d', d);
    svg.append(path);
    $('pqr').replaceChildren(svg);
  };
  const copy = async (b, text) => {
    try {
      await navigator.clipboard.writeText(text);
      b.textContent = 'Copied';
    } catch {
      b.textContent = 'Could not copy';
    }
    setTimeout(() => (b.textContent = 'Copy link'), 4000);
  };
  $('addp').onclick = () => {
    clear();
    $('pd').showModal();
    $('ppw').focus();
  };
  $('pd').addEventListener('close', clear);
  $('pd').querySelector('[data-close]').onclick = () => $('pd').close();
  $('pf').onsubmit = async (e) => {
    e.preventDefault();
    if (link || $('pgo').disabled) return;
    $('perr').textContent = '';
    $('pgo').disabled = true;
    try {
      const [l] = await Promise.all([Store.link($('ppw').value), drawer()]);
      // Closed in the meantime.
      if (!$('pd').open) return;
      link = l;
      $('ppw').value = '';
      draw(link);
      $('pask').hidden = $('pgo').hidden = true;
      $('pshow').hidden = $('pcopy').hidden = false;
      $('pcopy').focus();
    } catch (x) {
      $('perr').textContent =
        x.name === 'OperationError'
          ? 'That password is not right.'
          : x.message === 'qr'
            ? 'The code could not load. Check your connection and try again.'
            : 'This device has no saved key. Log out and choose Set up again.';
    } finally {
      $('pgo').disabled = false;
    }
  };
  $('pcopy').onclick = () => copy($('pcopy'), link);
  $('jcopy').onclick = () => copy($('jcopy'), Store.joinLink());
  $('juse').onclick = () => {
    $('jerr').textContent = '';
    try {
      Store.offer($('jlink').value);
      $('jlink').value = '';
      show('login');
    } catch {
      $('jerr').textContent = half;
    }
  };
  $('jlink').onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    $('juse').click();
  };
  // A link opened in a tab that already shows the app changes only the address, so start over with it.
  addEventListener('hashchange', () => location.hash.startsWith('#in=') && location.reload());
  return { half };
})();
