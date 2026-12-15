// Hand-off page for the old address of Study Greenhouse (it was called RUC Finance Lab).
// Saved progress lives in the browser per web address. This page is on the old address, so it can
// read the progress saved here and pass it on to the new address in the part of the link after #,
// which browsers never send to any server. The new site (js/boot.js) takes it in only if it has
// nothing saved yet, then removes it from the link.
//
// HOME is where the site lives now. While it is still on this same address, people are just sent on
// (nothing needs to move). On domain day this becomes 'https://studygreenhouse.me/'.
var HOME = 'https://filipryska2001.github.io/study-greenhouse/';
(function () {
  var q = new URLSearchParams(location.search);
  var to = q.get('to') || location.hash; // the page inside the site, like #/l/3
  if (!/^#\/[^#]*$/.test(to)) to = '';
  var home = new URL(HOME);
  if (home.origin === location.origin) { location.replace(HOME + to); return; }
  var send = q.get('send') === '1';
  var payload = 'none';
  try {
    if (send || !localStorage.getItem('rfl-moved-v1')) {
      var data = {};
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (/^rfl-[a-z0-9-]+$/.test(k) && k !== 'rfl-moved-v1') data[k] = localStorage.getItem(k);
      }
      var enc = function (o) { return btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
      if (Object.keys(data).length) {
        payload = enc(data);
        // Very long links can fail. Spreadsheet work is the biggest part, so drop it first and keep the progress.
        if (payload.length > 1500000) { delete data['rfl-state-v1']; payload = enc(data); }
        if (payload.length > 1500000) payload = 'none';
      }
      localStorage.setItem('rfl-moved-v1', new Date().toISOString());
    }
  } catch (e) { payload = 'none'; }
  location.replace(HOME + '#move=' + payload + '&to=' + encodeURIComponent(to));
})();
