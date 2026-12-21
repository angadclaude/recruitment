// The alerts banner tells each phone the truth (Angad, 18 Dec 2026, with a screenshot of "🔕 Alerts are blocked. Phone Settings →
// Notifications → Juss & Link Recruitment App → Allow Notifications": "A lot of the users, even though they've got the app, they've
// downloaded it and turned the notifications on, they still get this error"). His screenshot showed the app inside a Safari frame
// (the address on top, back / share / reload / open-in-Safari underneath): not the Home Screen app. One banner covered three different
// things, and its advice only fixes one of them:
//   1. an icon added at the app's OLD address (before 18 Oct): the old page forwards to the new one inside a Safari frame, where an
//      iPhone can never deliver alerts, whatever its Settings say;
//   2. the app opened in a browser (a link in WhatsApp or email) instead of from the Home Screen icon: the same;
//   3. notifications really refused for the Home Screen app.
// Here: five phones, one in each situation (and one not turned on yet, one on Android). Each gets its own banner and its own steps,
// reports where it stands once, and Team → Alerts check shows what each phone said.
// 21 Dec 2026 ("do whatever we need to"): three phones on an old icon were still getting alerts through it (set up before the move), so a
// phone that says old icon, switched off or error asks the server first whether OneSignal reaches that kind of phone anyway, and says
// nothing if it does; OneSignal that won't start is tried once more before it's an error, and an error goes to the office with its words.
// Usage: node app/build.js && node app/dev/alerts.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8802, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const SHOTS = process.argv[2] || './shots-alerts';
fs.mkdirSync(SHOTS, { recursive: true });
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const server = spawn(process.execPath, [path.join(__dirname, 'server.js'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
const ready = new Promise(r => server.stdout.on('data', d => { if (/dev server/.test(String(d))) r(); }));
process.on('exit', () => server.kill());

const post = (p, b) => fetch(BASE + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const getJson = p => fetch(BASE + p).then(r => r.json());
async function api(token, action, payload) {
  const r = await post('/api', Object.assign({ action, token }, payload || {}));
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
const refused = (token, action, payload) => api(token, action, payload).then(() => '', e => e.message);
const ev = async js => (await post('/dev/eval', { js })).out;
async function loginApi(email) {
  await api('', 'requestCode', { email });
  const m = (await getJson('/dev/mail')).filter(x => x.to === email && /login code/.test(x.subject)).pop();
  return (await api('', 'verifyCode', { email, code: m.subject.match(/(\d{6})/)[1] })).token;
}
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ✓ ' + msg); };
const shot = async (page, name) => { await page.waitForTimeout(300); return page.screenshot({ path: `${SHOTS}/${name}.png` }); };

// OneSignal as the app sees it: whether the phone allows notifications is window.__perm (what the phone itself says), and
// whether this app is connected is window.__opted
const FAKE_SDK = `(function () {
  var OS = {
    init: function () { window.__inits++; return Promise.resolve(); },
    login: function () { window.__logins++; if (window.__loginFails > 0) { window.__loginFails--; return Promise.reject(new Error('Login failed: 409 conflict for 0123456789abcdef0123 (subscription)')); } return Promise.resolve(); },
    logout: function () { return Promise.resolve(); },
    Notifications: { get permission() { return window.__perm === 'granted'; }, addEventListener: function () {},
      requestPermission: function () { window.__asked++; if (window.__grant && window.__perm === 'default') window.__perm = 'granted'; return Promise.resolve(); } },
    User: { PushSubscription: { get optedIn() { return !!window.__opted; }, optIn: function () { window.__optIns++; window.__opted = true; return Promise.resolve(); } } }
  };
  var q = window.OneSignalDeferred || [];
  window.OneSignalDeferred = { push: function (f) { f(OS); } };
  q.forEach(function (f) { f(OS); });
})();`;

(async () => {
  await ready;
  console.log('setup (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });
  // Signed in as the app's first admin, whoever the server's settings say that is: the address is asked for, never written here
  const admin = await loginApi(await ev('usersAll().filter(u => isAdmin(u) && truthy(u.active))[0].email'));
  const PEOPLE = [['Ivy Icon', 'ivy'], ['Bea Browser', 'bea'], ['Sal Settings', 'sal'], ['Tia Turnon', 'tia'], ['Andy Android', 'andy'], ['Rae Reached', 'rae'], ['Ron Retry', 'ron'], ['Eve Error', 'eve']];
  const tok = {};
  for (const [name, key] of PEOPLE) {
    await api(admin, 'saveUser', { user: { name, email: key + '@example.com', company: 'JUSS', roles: ['booker'], active: true } });
    tok[key] = await loginApi(key + '@example.com');
  }
  // What OneSignal has for each of them (the fake on the server): nothing working for most; Andy's computer only; Rae an iPhone (the old
  // icon she set up before the move)
  const uid = {}; (await api(admin, 'listUsers')).users.forEach(u => { uid[u.name] = u.id; });
  await ev('globalThis.__pushOff = ' + JSON.stringify(['Ivy Icon', 'Bea Browser', 'Sal Settings', 'Tia Turnon', 'Ron Retry', 'Eve Error'].map(n => uid[n])) +
    '; globalThis.__pushSubs = ' + JSON.stringify({ [uid['Andy Android']]: [{ type: 'ChromePush', enabled: true, notification_types: 1, device_model: 'Win32' }] }));
  const said = async name => JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.action === 'alert_state' && l.user === " + JSON.stringify(name) + ").map(l => l.detail))"));

  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);
  // A phone: which kind, opened from the Home Screen icon or not, and what it says about notifications
  const phone = async (o) => {
    const ctx = await browser.newContext(Object.assign({}, PHONE, { userAgent: o.ua, permissions: ['clipboard-read', 'clipboard-write'] }));
    await ctx.route('**/config.js*', r => r.fulfill({ contentType: 'text/javascript', body: "window.APP_CONFIG={API_URL:'/api',ONESIGNAL_APP_ID:'test-app'};" }));
    await ctx.route('https://cdn.onesignal.com/**', r => r.fulfill({ contentType: 'text/javascript', body: FAKE_SDK }));
    await ctx.addInitScript(P => {
      window.__perm = P.perm; window.__opted = false; window.__asked = 0; window.__optIns = 0; window.__grant = !!P.grant;
      window.__inits = 0; window.__logins = 0; window.__loginFails = P.loginFails || 0;
      Object.defineProperty(window, 'Notification', { configurable: true, value: { get permission() { return window.__perm; } } });
      if (P.standalone) Object.defineProperty(Navigator.prototype, 'standalone', { configurable: true, get: () => true });
      try { if (P.tok && !localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(P.tok)); } catch (e) {}
    }, { perm: o.perm, grant: o.grant, standalone: o.standalone, tok: o.tok || '', loginFails: o.loginFails || 0 });
    const p = await ctx.newPage();
    await p.goto(o.url || APP + 'index.html'); await p.waitForSelector('.tabbar button');
    return p;
  };
  const bar = p => p.evaluate(() => { const b = document.querySelector('#bars .pushbar'); return b ? { pc: b.dataset.pc || '', text: b.innerText.replace(/\s+/g, ' ').trim(), x: !!b.querySelector('#barX'), how: !!b.querySelector('#pushhow'), on: !!b.querySelector('#pushon') } : null; });
  const menuLine = async p => { await p.click('#abMe'); await p.waitForSelector('#mRefresh'); const t = (await p.innerText('#menu')).split('\n').filter(l => /^Alerts:/.test(l))[0] || ''; return t.trim(); };
  const REPORT = 6200;  // the report goes a few seconds after the last change

  console.log('an iPhone, opened from the Home Screen icon, alerts never asked for');
  const tia = await phone({ ua: IPHONE, standalone: true, perm: 'default', grant: true, tok: tok.tia });
  await tia.waitForSelector('#bars .pushbar');
  let b = await bar(tia);
  ok(b.pc === 'off' && /Turn on alerts/.test(b.text) && b.on && !b.x, 'in the app, not asked yet: "🔔 Turn on alerts…" with Turn on (as before)');
  await tia.waitForTimeout(REPORT);
  await tia.click('#pushon'); await tia.waitForFunction(() => !document.querySelector('#bars .pushbar'));
  ok(await tia.evaluate(() => window.__asked === 1 && window.__optIns === 1), 'Turn on → the phone asks once, they allow it, the app connects itself, and the banner goes');
  const tiaMenu = await menuLine(tia);
  ok(tiaMenu === 'Alerts: on ✅', 'their menu says "' + tiaMenu + '"');
  await tia.waitForTimeout(REPORT);
  ok(JSON.stringify(await said('Tia Turnon')) === '["off · iPhone · app","on · iPhone · app"]', 'the office is told where the phone stands each time it changes: off, then on (the state and the kind of phone, nothing else)');

  console.log('an iPhone, in the app, notifications refused');
  const sal = await phone({ ua: IPHONE, standalone: true, perm: 'denied', tok: tok.sal });
  await sal.waitForSelector('#bars .pushbar');
  b = await bar(sal);
  ok(b.pc === 'blocked' && /^🔕 Alerts are switched off for this app on your iPhone\. It takes a minute to switch them back on\./.test(b.text) && b.how && !b.x && !b.on,
    'really refused, in the app: "' + b.text + '"');
  await sal.click('#pushhow'); await sal.waitForSelector('.phsheet');
  let sheet = (await sal.innerText('.phsheet')).replace(/\s+/g, ' ');
  ok(await sal.getAttribute('.phsheet', 'data-pc') === 'blocked' && /Settings → Notifications → Juss & Link Recruitment App → switch Allow Notifications on\. Already on\? Switch it off, then on again\./.test(sheet) &&
    /Close the app fully \(swipe it away\) and open it again from the icon\./.test(sheet) && /Still says switched off, or the app isn't in that list\? Delete the icon and add it again:/.test(sheet) &&
    /Remove App → Delete from Home Screen/.test(sheet) && /Add to Home Screen\. Leave Open as Web App switched on → Add\./.test(sheet) && /tap 🔔 Turn on → Allow/.test(sheet),
    'How: Settings → Notifications → the app (off and on again), close and reopen, and if it still says so, delete the icon and add it again, step by step');
  await sal.click('#phcopy');
  ok(await sal.evaluate(() => navigator.clipboard.readText()) === APP, '📋 Copy the app\'s link puts the address on the clipboard, for Safari');
  await shot(sal, 'a1-switched-off');
  await sal.click('#phdone');
  await sal.waitForTimeout(REPORT);
  // Back from Settings with notifications allowed: no reload, no tap
  await sal.evaluate(() => { window.__perm = 'granted'; document.dispatchEvent(new Event('visibilitychange')); });
  await sal.waitForFunction(() => !document.querySelector('#bars .pushbar'));
  ok(await sal.evaluate(() => window.__optIns === 1 && window.__asked === 0), 'they allow it in Settings and come back: the banner goes and the app connects itself, without a reload or another tap');
  await sal.waitForTimeout(REPORT);
  ok(JSON.stringify(await said('Sal Settings')) === '["blocked · iPhone · app","on · iPhone · app"]', 'reported: switched off, then on');

  console.log('an iPhone, opened in a browser (a link in WhatsApp), not from the icon');
  const bea = await phone({ ua: IPHONE, standalone: false, perm: 'denied', tok: tok.bea });
  await bea.waitForSelector('#bars .pushbar');
  b = await bar(bea);
  ok(b.pc === 'browser' && /^📲 You're in the browser, not the app, so alerts can't reach you here\. Open it from your Home Screen icon\. No icon yet\? Share → Add to Home Screen\./.test(b.text) &&
    b.how && b.x && !/switched off|blocked|Settings/.test(b.text), 'in a browser: "' + b.text + '" (never "blocked": Settings can\'t fix a browser)');
  await bea.click('#pushhow'); await bea.waitForSelector('.phsheet');
  sheet = (await bea.innerText('.phsheet')).replace(/\s+/g, ' ');
  ok(await bea.getAttribute('.phsheet', 'data-pc') === 'browser' && /Already have the icon on your Home Screen\? Close this and open the app from the icon\./.test(sheet) && /No icon yet\?/.test(sheet) &&
    /Open Safari, paste the link/.test(sheet) && !/Delete from Home Screen/.test(sheet), 'How: got the icon? open it from there. No icon yet? the steps to add it (nothing to delete)');
  await shot(bea, 'a2-in-the-browser');
  await bea.click('#phdone');
  const beaMenu = await menuLine(bea);
  ok(/^Alerts: open the app from your Home Screen icon · How to fix$/.test(beaMenu) && await bea.$('#mPushHow'), 'their menu says "' + beaMenu + '"');
  await bea.evaluate(() => { document.getElementById('menu').hidden = true; });
  // The bug: ✕ on this banner used to leave "🔕 Alerts are blocked. Phone Settings → Notifications…" in its place for three days
  await bea.click('#barX'); await bea.waitForTimeout(400);
  ok((await bar(bea)) === null && !/Alerts are blocked|switched off/.test(await bea.innerText('#bars')), '✕ closes it and nothing takes its place (it used to say "Alerts are blocked. Phone Settings…", which is what was on Angad\'s screenshot)');
  await bea.waitForTimeout(REPORT);
  await bea.reload(); await bea.waitForSelector('.tabbar button'); await bea.waitForTimeout(REPORT);
  ok(JSON.stringify(await said('Bea Browser')) === '["browser · iPhone · browser"]', 'reported once: "browser · iPhone · browser" (opening it again the same week says nothing new)');

  console.log('an iPhone, opened from an icon added at the old address');
  // What the old page does as it forwards (move.js): the login and the mark that it was opened as an installed app
  const carry = '#lr_move=' + encodeURIComponent(JSON.stringify({ lr_tok: JSON.stringify(tok.ivy), lr_app: '1' }));
  const ivy = await phone({ ua: IPHONE, standalone: false, perm: 'denied', url: APP + 'index.html' + carry });
  await ivy.waitForSelector('#bars .pushbar');
  b = await bar(ivy);
  ok(!/#/.test(ivy.url()) && b.pc === 'old' && /^🔁 This is the old app icon, and alerts aren't reaching this phone\. Swap it for the new one\./.test(b.text) && b.how && !b.x,
    'forwarded from the old icon, still logged in, and OneSignal has nothing working for her: "' + b.text + '" (no ✕: it stays until the icon is swapped)');
  await ivy.click('#pushhow'); await ivy.waitForSelector('.phsheet');
  sheet = (await ivy.innerText('.phsheet')).replace(/\s+/g, ' ');
  const order = ['Copy the app\'s link above', 'Remove App → Delete from Home Screen', 'Open Safari, paste the link', 'Add to Home Screen', 'tap 🔔 Turn on → Allow'].map(x => sheet.indexOf(x));
  ok(await ivy.getAttribute('.phsheet', 'data-pc') === 'old' && /Swap the old icon/.test(sheet) && /The app moved to a new address in October\./.test(sheet) && /switching notifications on in Settings can't change that\. An icon added from the new address fixes it\./.test(sheet) &&
    order.every((x, i) => x >= 0 && (!i || x > order[i - 1])), 'How: why, then in order: copy the link, delete the old icon, Safari, Add to Home Screen, Turn on');
  await shot(ivy, 'a3-old-icon');
  await ivy.click('#phdone');
  await ivy.reload(); await ivy.waitForSelector('#bars .pushbar');
  ok((await bar(ivy)).pc === 'old', 'still says so after a refresh');
  await ivy.waitForTimeout(REPORT);
  ok(JSON.stringify(await said('Ivy Icon')) === '["old · iPhone · old icon"]', 'reported: "old · iPhone · old icon"');

  console.log('an Android phone, notifications refused');
  const andy = await phone({ ua: ANDROID, standalone: false, perm: 'denied', tok: tok.andy });
  await andy.waitForSelector('#bars .pushbar');
  b = await bar(andy);
  await andy.click('#pushhow'); await andy.waitForSelector('.phsheet');
  sheet = (await andy.innerText('.phsheet')).replace(/\s+/g, ' ');
  ok(b.pc === 'blocked' && /Alerts are switched off for this app on your phone\./.test(b.text) && /press and hold the app's icon → App info → Notifications/.test(sheet) &&
    /tap the 🔒 or ⓘ next to the address/.test(sheet) && !/iPhone|Safari/.test(sheet),
    'Android: "…on your phone", and Android\'s own steps (App info, or the 🔒 by the address); his computer gets alerts, his phone doesn\'t, so he\'s still told');
  await andy.click('#phdone');
  await andy.waitForTimeout(REPORT);
  ok(JSON.stringify(await said('Andy Android')) === '["blocked · Android · browser"]', 'reported: "blocked · Android · browser"');

  console.log('an iPhone on the old icon that still gets alerts');
  const carryR = '#lr_move=' + encodeURIComponent(JSON.stringify({ lr_tok: JSON.stringify(tok.rae), lr_app: '1' }));
  const rae = await phone({ ua: IPHONE, standalone: false, perm: 'denied', url: APP + 'index.html' + carryR });
  await rae.waitForTimeout(REPORT);
  const raeBar = await bar(rae), raeMenu = await menuLine(rae);
  ok(raeBar === null && raeMenu === 'Alerts: on ✅' && !(await rae.$('#mPushHow')),
    'an old icon whose alerts still arrive (OneSignal has a working iPhone subscription for her, set up before the move): no banner, nothing to fix, her menu says "' + raeMenu + '"');
  ok(JSON.stringify(await said('Rae Reached')) === '["elsewhere · iPhone · old icon"]', 'reported as fine: "elsewhere · iPhone · old icon"');
  const reach = [await api(tok.rae, 'alertReach', { kind: 'iPhone' }), await api(tok.rae, 'alertReach', { kind: 'Android' }), await api(tok.andy, 'alertReach', { kind: 'Android' }),
    await api(tok.andy, 'alertReach', { kind: 'computer' }), await api(tok.ivy, 'alertReach', { kind: 'iPhone' }), await api(tok.ivy, 'alertReach', { kind: 'a phone' })];
  ok(JSON.stringify(reach.map(r => r.reach)) === '[true,false,false,true,false,null]' && !!(await refused('', 'alertReach', { kind: 'iPhone' })),
    'the server goes by the kind of device: Rae\'s iPhone yes, an Android of hers no; Andy\'s Android no, his computer yes; Ivy nothing; a kind it doesn\'t know: can\'t tell; nobody logged in: refused');

  console.log('alerts that won\'t connect: once (tried again), twice (an error, with its words)');
  const ron = await phone({ ua: IPHONE, standalone: true, perm: 'granted', tok: tok.ron, loginFails: 1 });
  await ron.waitForTimeout(4000 + REPORT + 500);
  const ronMenu = await menuLine(ron);
  ok(await ron.evaluate(() => window.__inits === 1 && window.__logins === 2) && ronMenu === 'Alerts: on ✅' && (await bar(ron)) === null &&
    JSON.stringify(await said('Ron Retry')) === '["on · iPhone · app"]',
    'fails once: tried again a few seconds later (set up once, logged in twice), on, and no error is ever shown or reported');
  const eve = await phone({ ua: IPHONE, standalone: true, perm: 'granted', tok: tok.eve, loginFails: 2 });
  await eve.waitForSelector('#bars .pushbar[data-pc=error]', { timeout: 15000 });
  b = await bar(eve);
  ok(/^⚠️ Alerts couldn't connect on this phone\. Close the app fully \(swipe it away\) and open it again\./.test(b.text) && b.how && await eve.evaluate(() => window.__logins === 2 && window.__inits === 1),
    'fails twice: "' + b.text + '"');
  await eve.click('#pushhow'); await eve.waitForSelector('.phsheet');
  sheet = (await eve.innerText('.phsheet')).replace(/\s+/g, ' ');
  ok(await eve.getAttribute('.phsheet', 'data-pc') === 'error' && /This phone said: Login failed: 409 conflict for 0123456789abcdef0123 \(subscription\)/.test(sheet) &&
    /Close the app fully \(swipe it away\) and open it again from the icon\./.test(sheet) && /send the office a screenshot/.test(sheet) && /Delete from Home Screen/.test(sheet),
    'How: what the phone said, close and reopen, send a screenshot of the Alerts line, else delete the icon and add it again');
  await shot(eve, 'a5-error');
  await eve.click('#phdone');
  await eve.waitForTimeout(REPORT);
  const eveSaid = await said('Eve Error');
  ok(JSON.stringify(eveSaid) === '["error · iPhone · app · Login failed: 409 conflict for … (subscription)"]', 'reported with the error\'s words, the long code taken out: "' + eveSaid[0] + '"');

  console.log('the office');
  await api(tok.andy, 'alertState', { state: 'on', where: 'computer · browser' });  // his computer, after his phone
  const junk = [await refused(tok.bea, 'alertState', { state: '<b>x</b>', where: 'iPhone · app' }), await refused(tok.bea, 'alertState', { state: 'on', where: 'my phone number is…' }), await refused('', 'alertState', { state: 'on', where: 'iPhone · app' })];
  ok(junk[0] === 'Unknown alert state' && junk[1] === 'Unknown alert state' && !!junk[2] && (await said('Bea Browser')).length === 1,
    'only the known states and kinds of phone are taken, and only from someone logged in: anything else is refused and nothing is written');
  const chk = await api(admin, 'alertsCheck'), who = n => chk.people.find(p => p.name === n);
  ok(who('Ivy Icon').said.state === 'old' && who('Ivy Icon').said.says === 'the old icon' && who('Bea Browser').said.state === 'browser' && who('Andy Android').said.state === 'blocked' &&
    who('Tia Turnon').said.state === 'on' && who('Rae Reached').said.state === 'elsewhere' && who('Eve Error').said.why === 'Login failed: 409 conflict for … (subscription)' &&
    await refused(tok.bea, 'alertsCheck') === 'Admin only',
    'Alerts check (admins only) is sent what each person\'s phones said: Andy\'s switched-off phone, though his computer spoke last; Rae fine; Eve\'s error with its words');
  const ap = await phone({ ua: IPHONE, standalone: true, perm: 'granted', tok: admin });
  await ap.click('#abMe'); await ap.waitForSelector('#mTeam'); await ap.click('#mTeam'); await ap.waitForSelector('#alertsck'); await ap.click('#alertsck');
  await ap.waitForSelector('.asaid');
  const rows = await ap.$$eval('.asaid', l => l.map(x => x.dataset.said + ': ' + x.innerText.replace(/\s+/g, ' ').trim()));
  const top = (await ap.innerText('.achk')).replace(/\s+/g, ' ');
  ok(rows.some(r => /^old: 📱 Their phone says: the old icon \(iPhone · old icon, .+\)\. They delete the icon and add the app again from Safari/.test(r)) &&
    rows.some(r => /^browser: 📱 Their phone says: opened in the browser, not the app .+ They open the app from their Home Screen icon, not from a link\./.test(r)) &&
    rows.some(r => /^blocked: 📱 Their phone says: switched off on the phone \(Android · browser, .+ They switch notifications back on/.test(r)) && !rows.some(r => /^(on|elsewhere):/.test(r)) &&
    rows.some(r => /^error: 📱 Their phone says: an error \(iPhone · app, .+\): Login failed: 409 conflict for … \(subscription\)\. They close the app fully/.test(r)) &&
    /📱 What their phones say: /.test(top) && ['1 the old icon', '1 opened in the browser, not the app', '1 switched off on the phone', '1 an error'].every(x => top.indexOf(x) > 0),
    'on the Alerts check screen: next to each name, what their phone says and what they do about it; at the top, "📱 What their phones say: …"');
  await shot(ap, 'a4-alerts-check');

  await browser.close();
  require('./watch').report(pageErrors); passed++;
  console.log('\nALL ' + passed + ' ALERTS BANNER CHECKS PASSED (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  process.exit(0);
})().catch(e => { console.error('\nFAILED:', e); process.exit(1); });
