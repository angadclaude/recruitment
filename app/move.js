// Moving the app to a new address (e.g. GitHub Pages → Vercel) without losing anyone.
// app/site.json: "url" = where the app lives now; "movedFrom" = its old addresses. build.js puts the script below at the
// very top of every page. The same files are served at both addresses, so the script works out where it is:
//  - on an old address: forward to the same page at the new one (same ?c= / ?t= link), carrying the login (lr_tok) and,
//    for candidates, who they are (lr_cand) in the #, which never reaches any server. Always: until 23 Dec 2026 it held back
//    while a save on this phone was still waiting to be sent "from here first", but since 19 Oct nothing can be sent from the
//    old address (the app's API is only at the new one), so such a phone stayed on a page where nothing worked, for good.
//    What was waiting is never carried in the #: a link could then make a logged-in phone send anything.
//  - on the new address: take the login from the #, then clear the # from the address bar.
//  - an icon added to the Home Screen at an OLD address still opens the old page, which forwards here: the mark lr_app goes with it
//    (18 Dec 2026). An iPhone shows the new address inside a Safari frame then, where alerts can never be switched on, whatever its
//    Settings say; the app reads lr_oldicon and tells them to swap the icon (JS.html: OLD_ICON).
'use strict';
const KEYS = ['lr_tok', 'lr_cand'];
module.exports = function moveScript(to, from) {
  if (!from || !from.length) return '';
  return `<script>(function () {
    var T = ${JSON.stringify(to)}, F = ${JSON.stringify(from)}, K = ${JSON.stringify(KEYS)}, ls;
    try { ls = window.localStorage; } catch (e) { return; }
    try {
      var m = /(?:^#|&)lr_move=([^&]*)/.exec(location.hash);
      if (m) {
        var got = JSON.parse(decodeURIComponent(m[1]));
        K.forEach(function (k) { if (typeof got[k] === 'string' && !ls.getItem(k)) ls.setItem(k, got[k]); });
        if (got.lr_app === '1') { try { window.sessionStorage.setItem('lr_oldicon', '1'); } catch (e) {} }
        history.replaceState(history.state, '', location.href.replace(/#.*$/, ''));
      }
    } catch (e) {}
    var h = location.href;
    for (var i = 0; i < F.length; i++) if (h.indexOf(F[i]) === 0) {
      var carry = {}, n = 0;
      K.forEach(function (k) { var v = ls.getItem(k); if (v && v !== 'null') { carry[k] = v; n++; } });
      try { if (navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)) { carry.lr_app = '1'; n++; } } catch (e) {}
      location.replace(T + h.slice(F[i].length).replace(/#.*$/, '') + (n ? '#lr_move=' + encodeURIComponent(JSON.stringify(carry)) : ''));
      return;
    }
  })();</script>`;
};
