// Proves the address move (app/move.js) before it goes live: two pretend addresses in one browser.
// Usage: node app/dev/move-test.js   (prints ✓ lines; exits non-zero on a failure)
'use strict';
const { chromium } = require('playwright');
const moveScript = require('../move.js');
const OLD = 'https://old.example/recruitment/join/', NEW = 'https://new.example/';
const snippet = moveScript(NEW, [OLD]);
const pageHtml = who => '<!DOCTYPE html><html><head><meta charset="utf-8">' + snippet + '</head><body><p id="who">' + who + '</p>' +
  '<script>document.getElementById("who").dataset.tok = localStorage.getItem("lr_tok") || ""; document.getElementById("who").dataset.cand = localStorage.getItem("lr_cand") || ""; document.getElementById("who").dataset.old = sessionStorage.getItem("lr_oldicon") || "";</script></body></html>';
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ✓ ' : '  ✗ ') + m); if (!c) fails++; };

(async () => {
  ok(moveScript(NEW, []) === '', 'nothing added to the pages until there is an old address to move from');
  const browser = await chromium.launch();
  const run = async (seedOld, seedNew, path, icon) => {
    const ctx = await browser.newContext();
    await ctx.route('https://old.example/**', r => r.fulfill({ contentType: 'text/html', body: pageHtml('OLD') }));
    await ctx.route('https://new.example/**', r => r.fulfill({ contentType: 'text/html', body: pageHtml('NEW') }));
    await ctx.addInitScript(([o, n, icon]) => {
      // icon: the old address opened from an icon on the Home Screen (the phone says so on that page only)
      if (icon && location.host === 'old.example') Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
      const s = location.host === 'old.example' ? o : location.host === 'new.example' ? n : null;
      if (s && !sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); }
    }, [seedOld || {}, seedNew || {}, !!icon]);
    const p = await ctx.newPage();
    await p.goto(OLD + path);
    await p.waitForLoadState('load'); await p.waitForTimeout(300);
    const r = { url: p.url(), who: await p.textContent('#who'), tok: await p.getAttribute('#who', 'data-tok'), cand: await p.getAttribute('#who', 'data-cand'), old: await p.getAttribute('#who', 'data-old') };
    await ctx.close();
    return r;
  };
  const tok = JSON.stringify('t0ken-abc'), cand = JSON.stringify({ id: 'c1', resume: 'r1', first_name: 'Keira' });
  let r = await run({ lr_tok: tok }, null, 'index.html?c=abc123');
  ok(r.who === 'NEW' && r.url === NEW + 'index.html?c=abc123', 'staff app: old address → same page at the new one (' + r.url + ')');
  ok(r.tok === tok && !/#/.test(r.url), 'still logged in there, and the login is cleared from the address bar');
  ok(r.old === '', 'opened in a browser: nothing says "old icon"');
  // An icon added to the Home Screen at the old address (18 Dec 2026): the new page is told, so the app can say why alerts
  // can't reach that icon and how to swap it
  r = await run({ lr_tok: tok }, null, 'index.html?c=abc123', true);
  ok(r.who === 'NEW' && r.url === NEW + 'index.html?c=abc123' && r.tok === tok && r.old === '1', 'opened from an icon added at the old address: same page, still logged in, and the new page knows it came from the old icon');
  r = await run({}, null, 'index.html', true);
  ok(r.who === 'NEW' && r.url === NEW + 'index.html' && r.old === '1', 'the same with nobody logged in on the old icon: it still knows');
  r = await run({ lr_cand: cand }, null, 'eval.html');
  ok(r.who === 'NEW' && r.cand === cand && r.url === NEW + 'eval.html', 'candidate on the evaluation QR: lands on the new page, still known (no need to find themselves again)');
  r = await run({}, null, 'welcome-juss.html?t=tk1&n=Keira&d=2026-11-02');
  ok(r.who === 'NEW' && r.url === NEW + 'welcome-juss.html?t=tk1&n=Keira&d=2026-11-02', 'a welcome link sent last week: same page at the new address, link intact');
  r = await run({ lr_tok: tok, lr_outbox: JSON.stringify([{ action: 'saveNotes' }]) }, null, 'index.html');
  ok(r.who === 'NEW' && r.tok === tok, 'a save left waiting at the old address (it can never be sent from there now): moves all the same, still logged in');
  r = await run({ lr_sendq: JSON.stringify({ confirm_tk1: { t: 1 } }) }, null, 'welcome-link.html?t=tk1');
  ok(r.who === 'NEW' && r.url === NEW + 'welcome-link.html?t=tk1', 'a Confirm left waiting at the old address: moves all the same, to the same page (they tap Confirm again there)');
  r = await run({ lr_tok: tok }, { lr_tok: JSON.stringify('newer-login') }, 'index.html');
  ok(r.who === 'NEW' && r.tok === JSON.stringify('newer-login'), 'already logged in at the new address: that login is kept');
  await browser.close();
  console.log(fails ? '\n' + fails + ' FAILED' : '\nALL MOVE CHECKS PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
