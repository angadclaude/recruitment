// End-to-end walk-through of the whole journey in a real browser (phone-sized), using the
// installable app (/join, what Vercel serves) wired to the real Code.gs on a fake Google backend.
// Usage: node app/build.js && node app/dev/e2e.js <screenshot-dir>   (starts its own dev server on :8787)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const BASE = 'http://localhost:8787';
const APP = BASE + '/join/';
const PUBLIC = require('../site.json').url;  // where the app lives (Code.gs PUBLIC_URL must match)
const SHOTS = process.argv[2] || './shots';
fs.mkdirSync(SHOTS, { recursive: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const server = spawn(process.execPath, [path.join(__dirname, 'server.js'), '8787'], { stdio: ['ignore', 'pipe', 'inherit'] });
const ready = new Promise(r => server.stdout.on('data', d => { if (/dev server/.test(String(d))) r(); }));
process.on('exit', () => server.kill());

const post = (p, b) => fetch(BASE + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const getJson = p => fetch(BASE + p).then(r => r.json());
async function api(token, action, payload) {
  const r = await post('/api', Object.assign({ action, token }, payload || {}));
  if (!r.ok) throw new Error(action + ': ' + r.error);
  return r.data;
}
async function lastCode(email) {
  const m = (await getJson('/dev/mail')).filter(x => x.to === email && /login code/.test(x.subject)).pop();
  return m.subject.match(/(\d{6})/)[1];
}
async function loginApi(email) {
  await api('', 'requestCode', { email });
  return (await api('', 'verifyCode', { email, code: await lastCode(email) })).token;
}
/** door: which login they tap. Default = the right one (Admin login for the admins, BA login for everyone else). */
async function loginUi(page, email, url, door) {
  await page.goto(url || APP + 'index.html');
  await page.click('#doors button[data-door=' + (door || (/@(linkmarketing|jussmarketing)\./.test(email) ? 'admin' : 'ba')) + ']');
  await page.fill('#em', email);
  await page.click('#go');
  await page.waitForSelector('#codeBox:not([hidden])');
  await page.fill('#code', await lastCode(email));
  await page.click('#go');
  await page.waitForSelector('.tabbar button');
}
/** ms from the real tap to `text` appearing on screen (excludes the test robot's own scrolling). */
async function tapToText(page, selector, text, keepFocus) {
  await page.evaluate(t => {
    window.__tap = 0; window.__seen = 0;
    document.addEventListener('click', () => { window.__tap = performance.now(); }, { capture: true, once: true });
    const mo = new MutationObserver(() => { if (window.__tap && !window.__seen && document.body.innerText.includes(t)) { window.__seen = performance.now(); mo.disconnect(); } });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  }, text);
  if (keepFocus) await page.evaluate(sel => document.querySelector(sel).click(), selector);  // iPhone: text box stays focused
  else await page.click(selector);
  await page.waitForFunction(() => window.__seen > 0, null, { timeout: 10000 });
  return Math.round(await page.evaluate(() => window.__seen - window.__tap));
}
const shot = async (page, name, full) => { await page.waitForTimeout(300); return page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: !!full }); };
// The test server's clock and every test phone's clock move together, so the suite doesn't depend on today's real date
// (17 Oct: phones on the real clock were past the test week's Friday 18:00 deadline, so every save came back "late")
let CLOCK_OFF = 0;
const CONTEXTS = [];
const setTime = async iso => {
  CLOCK_OFF = iso ? new Date(iso).getTime() - Date.now() : 0;
  await Promise.all(CONTEXTS.map(c => c.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)).catch(() => {})));
  return post('/dev/time', { iso });
};
const ok = (cond, msg) => { assert.ok(cond, msg); console.log('  ✓ ' + msg); };
// Team: a tab, or (an admin on the booking team, or who also books) under their initials
const openTeam = async p => { if (await p.$('.tabbar button[data-tab=team]')) return p.click('.tabbar button[data-tab=team]'); await p.click('#abMe'); await p.click('#mTeam'); };
// Mine: a tab, or (an admin on the booking team who also books: 7 tabs don't fit) under their initials
const openMine = async p => { if (await p.$('.tabbar button[data-tab=mine]')) return p.click('.tabbar button[data-tab=mine]'); await p.click('#abMe'); await p.click('#mMine'); };
const pushesTo = async id => (await getJson('/dev/pushes')).filter(p => p.body.include_aliases.external_id.includes(id));

const coOf = p => p.evaluate(() => document.body.dataset.co || '');
async function fillCheckin(p, f) {
  await p.waitForSelector('#f');
  await p.fill('[name=full_name]', f.name);
  await p.fill('[name=mobile]', f.mobile);
  await p.fill('[name=email]', f.email);
  await p.click('.chips[data-name=over18] .chip:has-text("Yes")');
  if (f.booker) { await p.fill('#bkq', f.booker.slice(0, 3)); await p.click('#sg button:has-text("' + f.booker + '")'); }
  else await p.check('#unsure');
  await p.selectOption('[name=rtw]', f.rtw || 'British or Irish citizen');
  if (f.expiry) await p.fill('[name=visa_expiry]', f.expiry);
  await p.check('[name=privacy_ok]');
}
async function fillEval(p) {
  // Who ran the presentation (the names come from Google: on a phone that didn't check in, a moment after the form)
  await p.waitForSelector('.chips[data-name=q0_presenter]', { timeout: 5000 }).catch(() => {});
  if (await p.$('.chips[data-name=q0_presenter]')) await p.click('.chips[data-name=q0_presenter] .chip:has-text("Nathan")');
  await p.click('.chips[data-name=q1_excitement] .chip[data-v="9"]');
  await p.fill('[name=q2_stood_out]', 'The Business Development Programme and the ladder to ownership');
  await p.click('.chips[data-name=q3_reason] .chip:has-text("Uncapped earnings")');
  await p.click('.chips[data-name=q4_situation] .chip:has-text("Looking for work")');
  await p.click('.chips[data-name=q4_looking_for] .chip:has-text("1–3 months")');
  await p.fill('[name=q5_start_date]', '2026-10-19');
  await p.click('.chips[data-name=q6_days] .chip:has-text("6–7 days")');
  await p.click('.chips[data-name=q7_commute] .chip:has-text("Yes")');
  await p.fill('[name=q8_resilience]', 'Worked nights in a warehouse while finishing my degree. Never missed a shift.');
  await p.click('.chips[data-name=q9_results_paid] .chip:has-text("Yes")');
  await p.fill('[name=q9_results_detail]', 'Commission selling phones in Turkey');
  await p.click('.chips[data-name=q10_door] .chip:has-text("A)")');
  await p.click('.chips[data-name=q11_coach] .chip:has-text("D)")');
  await p.click('.chips[data-name=q12_bdp_stage] .chip:has-text("Ownership")');
  await p.click('.chips[data-name=q13_unspent] .chip:has-text("No")');
}

(async () => {
  await ready;
  console.log('setup');
  await post('/dev/run', { fn: 'setup' });
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });
  // Simulate Angad's live Sheet (15 Oct): created before the who-sent-it columns existed, with the presenter-question
  // headers written twice (two people opened the app the moment that version went live)
  await post('/dev/eval', { js: "(() => { const h = SpreadsheetApp.getActive().getSheetByName('Candidates').data[0]; h.splice(-7); h.push('presented_by_id', 'presented_by'); return h.length; })()" });
  await setTime('2026-10-12T09:30:00+01:00'); // Monday morning
  let admin = await loginApi('angad@linkmarketing.org.uk');
  const users = (await api(admin, 'listUsers')).users;
  ok(users.length === 4 && users.every(u => u.roles.includes('admin')), '4 admins seeded (Angad, Jess, Satpal, Rubal)');
  ok((await post('/dev/eval', { js: 'JSON.stringify(ScriptApp.getProjectTriggers().map(t => t.fn))' })).out.includes('keepWarm'), 'keep-warm trigger installed');
  const angadId = users.find(u => /angad/.test(u.email)).id;

  const mk = (name, email, company, roles) => api(admin, 'saveUser', { user: { name, email, company, roles, active: true } });
  const fiza = await mk('fiza iqbal', 'fiza@example.com', 'LINK', ['booker']);
  const abd = await mk('Abdullahi Ahmed', 'abdullahi@example.com', 'JUSS', ['booker']);
  const mo = await mk('Mo Aden', 'mo@example.com', 'LINK', ['booker']);
  await mk('Nathan Smith', 'nathan@example.com', 'LINK', ['presenter']);
  ok(fiza.name === 'Fiza Iqbal', 'names are tidied (fiza iqbal → Fiza Iqbal)');
  ok((await getJson('/dev/mail')).some(m => m.to === 'fiza@example.com' && /Set up the Juss & Link Recruitment App/.test(m.subject) && /Alerts: on ✅/.test(m.htmlBody)),
    'adding someone emails them the 2-minute setup steps straight away (log in, Add to Home Screen, turn on alerts)');
  const nathan = await loginApi('nathan@example.com');

  // Old Google Form history (last 6 months imported = the repeat window)
  await post('/dev/eval', { js: `
    const s = SpreadsheetApp.getActive().insertSheet('Form Responses 1');
    s.data = [['Timestamp','FOR OFFICE USE ONLY :','Full Name :','Phone number : ','Email ID :','Please tell us who booked you in to meet with us today?','Earliest start date : ','Who was the presentation run by today? '],
      [new Date('2026-06-05T10:00:00Z'),'','jagpreet kular','07700 900999','jag@example.com','Abdullahi','asap','Nathan'],
      [new Date('2026-03-01T10:00:00Z'),'','Seven Months','07700 900777','seven@example.com','Ian','asap','Mo'],
      [new Date('2025-01-05T10:00:00Z'),'','Too Old','07700 900888','old@example.com','X','asap','Y']];
    PropertiesService.getScriptProperties().setProperty('HISTORY_SOURCE_ID', 'FAKE-HISTORY');  // the old form sheet's id is a Script Property, never in the repo
    importHistory();` });
  const hist = await getJson('/dev/sheet?name=History');
  ok(hist.length === 2, 'history import keeps the last 6 months only');

  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);  // every page's own errors, all the way through
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const ctx = await newContext(...a); CONTEXTS.push(ctx); await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)); return ctx; };

  // ── 1. QR #1 on the first slide → check-in ──
  console.log('candidate check-in (QR 1)');
  const cand = await browser.newContext(PHONE);
  const cp = await cand.newPage();
  await cp.goto(APP + 'checkin.html');
  await cp.waitForSelector('#f');
  await shot(cp, '01-checkin-empty');
  ok(await coOf(cp) === '' && (await cp.$$('.brandbar img')).length === 2, 'check-in opens in the shared look with both logos (company not known yet)');
  await fillCheckin(cp, { name: 'jasraj bhuller', mobile: '07700 900123', email: 'jasraj@example.com', booker: 'Fiza Iqbal', rtw: 'Graduate visa (PSW)', expiry: '2027-11-30' });
  ok(await coOf(cp) === 'LINK' && await cp.evaluate(() => document.documentElement.classList.contains('t-LINK')) && /You're with\s+LINK Marketing/.test(await cp.innerText('#with')),
    'picking a LINK booker (Fiza) switches the check-in to LINK colours ("You\'re with LINK Marketing")');
  await cp.click('#go');
  await cp.waitForSelector('text=You\'re checked in, Jasraj!');
  ok(await coOf(cp) === 'LINK' && (await cp.$$('.brandbar img')).length === 1, 'checked-in screen: LINK colours + LINK logo only');
  ok(/After the presentation, please scan the second QR code on the screen \(Evaluation form\) for us to proceed with your application\./.test(await cp.innerText('body')), 'checked-in screen: "After the presentation, please scan the second QR code… to proceed with your application."');
  await shot(cp, '02-checked-in');
  ok(true, 'candidate checked in from the static slide QR (no presenter action)');
  ok((await pushesTo(fiza.id)).some(p => /Jasraj just checked in/.test(p.body.headings.en)), 'PUSH → booker: "Jasraj just checked in"');
  const push1 = (await getJson('/dev/pushes'))[0];
  ok(push1.headers.Authorization === 'Key test-key' && push1.url.indexOf('api.onesignal.com') > 0, 'push sent via OneSignal API with the stored key');

  // Same phone scans QR #1 again → recognised
  const again1 = await cand.newPage();
  await again1.goto(APP + 'checkin.html');
  await again1.waitForSelector('text=You\'re checked in, Jasraj!');
  await again1.close();
  ok(true, 'same phone re-scanning check-in goes straight back to "checked in"');

  // More candidates (API) — mirrors the handwritten sheet
  const ci = form => api('', 'checkin', { form: Object.assign({ over18: 'Yes', privacy_ok: true, source: 'Indeed', rtw: 'British or Irish citizen' }, form) });
  const ishita = await ci({ full_name: 'Ishita Rani', mobile: '07700900200', email: 'ishita@example.com', booker_id: mo.id, rtw: 'Student visa (Tier 4)' });
  const adham = await ci({ full_name: 'Adham Soliman', mobile: '07700900300', email: 'adham@example.com', booker_id: abd.id, source: 'Friend who works here (BA referral)' });
  const ali = await ci({ full_name: 'Ali Yilmaz', mobile: '+44 7700 900400', email: 'ali@example.com', booker_typed: 'Ian' });
  const jag = await ci({ full_name: 'Jagpreet Kular', mobile: '07700900999', email: 'jag@example.com', booker_id: abd.id });
  const seven = await ci({ full_name: 'Seven Months', mobile: '07700900777', email: 'seven@example.com', booker_id: mo.id });
  const kid = await ci({ full_name: 'Young Person', mobile: '07700900500', email: 'yp@example.com', booker_id: fiza.id, over18: 'No' });
  // Non-qualifiers (under 18, Tier 4 and the other no-right-to-work answers): Jess + Rubal + their booker hear straight away
  const jId = users.find(u => /^jess@/.test(u.email)).id, rId = users.find(u => /^rubal@/.test(u.email)).id;
  const nqTo = async name => (await getJson('/dev/pushes')).filter(p => p.body.headings.en === '⛔ Non-qualifier checked in: ' + name);
  const kidP = await nqTo('Young Person'), ishP = await nqTo('Ishita Rani');
  const ids = list => list.map(p => p.body.include_aliases.external_id[0]).sort().join();
  ok(ids(kidP) === [jId, rId, fiza.id].sort().join() && /^Under 18 · booked by Fiza Iqbal\. No evaluation form/.test(kidP[0].body.contents.en),
    'under-18 checks in → instant push to Jess, Rubal and their booker only: "⛔ Non-qualifier checked in: Young Person"');
  ok(ids(ishP) === [jId, rId, mo.id].sort().join() && /Student visa \(Tier 4\) · booked by Mo Aden/.test(ishP[0].body.contents.en), 'Tier 4 checks in → the same alert (to Jess, Rubal and Mo)');
  ok(!(await pushesTo(fiza.id)).some(p => /Young just checked in/.test(p.body.headings.en)) && (await pushesTo(abd.id)).some(p => /Adham just checked in/.test(p.body.headings.en)),
    'the booker gets the non-qualifier alert instead of "just checked in" (everyone else still gets "just checked in")');
  const nbP = (await getJson('/dev/pushes')).filter(p => /^❓ No booker: Ali Yilmaz just checked in$/.test(p.body.headings.en));
  ok(ids(nbP) === [jId, rId].sort().join() && /They typed "Ian" \(not on the team list\)/.test(nbP[0].body.contents.en),
    'check-in with a booker not on the list → Jess + Rubal: "❓ No booker: Ali Yilmaz just checked in · They typed "Ian"…" (otherwise nobody hears about them)');
  let bad = null; try { await ci({ full_name: 'Bad', mobile: '123', email: 'x@y.z', booker_id: fiza.id }); } catch (e) { bad = e.message; }
  ok(/full name/.test(bad), 'validation: single-word name rejected');
  ok((await api(admin, 'getCandidate', { id: jag.id })).flags.some(f => /Seen before/.test(f.text)), 'repeat within 6 months flagged (Jagpreet, June)');
  ok(!(await api(admin, 'getCandidate', { id: seven.id })).flags.some(f => /Seen before/.test(f.text)), 'NOT flagged when last seen 7 months ago');

  // ── 2. Presenter rates on their phone (rating = in the room) ──
  console.log('presenter');
  const pres = await browser.newContext(PHONE);
  const pp = await pres.newPage();
  await pp.goto(APP + 'index.html'); await pp.waitForSelector('#doors');
  ok((await pp.$$eval('#doors button', b => b.map(x => x.textContent.trim()))).join(' | ') === '🛡️ Admin login | 🙌 BA login' && /BA login/.test(await pp.innerText('#doorHead')),
    'login screen: two doors, Admin login + BA login (BA picked on a new phone)');
  await pp.click('#doors button[data-door=admin]');
  ok(/Angad, Jess, Satpal and Rubal/.test(await pp.innerText('#doorHead')), 'Admin login says it\'s for Angad, Jess, Satpal and Rubal');
  await api('', 'requestCode', { email: 'fiza@example.com' });
  const fizaCode = await lastCode('fiza@example.com');
  const wrong = await api('', 'verifyCode', { email: 'fiza@example.com', code: fizaCode, door: 'admin' });
  const right = await api('', 'verifyCode', { email: 'fiza@example.com', code: fizaCode, door: 'ba' });
  ok(wrong.wrongDoor === 'ba' && !wrong.token && right.token, 'a BA trying Admin login is pointed to BA login (no admin session), and the same code still works there');
  await loginUi(pp, 'nathan@example.com');
  await pp.waitForSelector('text=Jasraj Bhuller');
  ok(!(await pp.$('#qr')) && !(await pp.$('#ev')), 'presenter has no QR / "open evaluations" buttons to press');
  // Under 18 (Young Person) and Tier 4 (Ishita): no rating needed, so no rating buttons, and not in "N of M rated"
  const nqRow = async c => (await pp.$('.quick[data-for="' + c.id + '"]')) ? 'buttons' : await pp.innerText('.item[data-id="' + c.id + '"] .pills');
  const prTxt = await pp.innerText('.section-h:has-text("In the room")');
  ok(/No rating needed/.test(await nqRow(kid)) && /No rating needed/.test(await nqRow(ishita)) && /0 of 5 rated/.test(prTxt) && await pp.$('.quick[data-for="' + adham.id + '"] .q-G'),
    'presenter\'s Today: under 18 and Tier 4 show "No rating needed" (no buttons); everyone else has Green / Amber / Red ("' + prTxt.replace(/\n/g, ' ') + '")');
  await shot(pp, '03-presenter-today', true);
  await pp.click('.item:has-text("Jasraj Bhuller")');
  await pp.waitForSelector('#savenotes');
  await pp.click('.rag button.G');
  await pp.click('.stars button[data-s="4"]');
  ok(!(await pp.$('.chips[data-name=why]')), 'presenter types the answers (no tap options in presenter notes)');
  await pp.fill('#whynote', 'Wants to earn on results, saving for a house');
  await pp.fill('#interesting', 'Plays semi-pro football');
  await pp.click('.chips[data-name=tags] .chip:has-text("Great energy")');
  await pp.click('.chips[data-name=tags] .chip:has-text("Future owner")');
  await pp.fill('#notes', 'Southall. Likes performance-based earnings, looking for personal development + environment. Strong.');
  await pp.click('#savenotes');
  await pp.waitForSelector('text=In the room · saved');
  await shot(pp, '04-presenter-notes', true);
  ok((await api(admin, 'getCandidate', { id: (await api(admin, 'search', { q: 'Jasraj' })).items[0].id })).in_room === 'TRUE', 'rating Jasraj automatically confirmed "in the room"');
  const jasId = (await api(admin, 'search', { q: 'Jasraj' })).items[0].id;
  // A presenter rating the room finds someone else's candidate by name, never by their mobile or email (28 Oct)
  const nSearch = async q => (await api(nathan, 'search', { q: q })).items.map(c => c.id);
  ok((await nSearch('Jasraj')).includes(jasId) && !(await nSearch('07700 900123')).includes(jasId) && !(await nSearch('jasraj@')).includes(jasId) &&
    (await api(admin, 'search', { q: 'jasraj@' })).items.some(c => c.id === jasId),
    'a presenter finds someone else\'s candidate by name, but not by their mobile or email (an admin can)');
  // Not their candidate (Fiza booked Jasraj): the presenter sees who booked them and the room rating, nothing else
  const lockedTxt = await pp.innerText('#page');
  ok(/Not your candidate/.test(lockedTxt) && /booked by Fiza Iqbal/.test(lockedTxt) && !/07700|jasraj@example|Call outcome|Graduate visa/.test(lockedTxt) && !(await pp.$('a[href^="tel:"]')) && !(await pp.$('a[data-kind]')) && !(await pp.$('#jump')),
    'presenter on someone else\'s candidate: who booked them ("booked by Fiza Iqbal"), rating + notes; no phone, email, right to work, evaluation, outcome or WhatsApp');
  await pp.goBack(); await pp.waitForSelector('.item[data-id="' + jasId + '"]');
  const jasRow = await pp.innerText('.item[data-id="' + jasId + '"] .sub');
  ok(/^Fiza Iqbal LINK · in \d\d:\d\d$/.test(jasRow), 'presenter\'s Today list: who booked each one: "' + jasRow + '"');
  await pp.click('.item[data-id="' + jasId + '"]'); await pp.waitForSelector('text=Not your candidate');
  const nathView = await api(nathan, 'getCandidate', { id: jasId });
  ok(nathView.limited && !nathView.mobile && !nathView.email && nathView.booker_name === 'Fiza Iqbal' && !nathView.booker_id && !nathView.rtw && !nathView.q2_stood_out && !nathView.outcome && nathView.notes && nathView.rag === 'G',
    'server: a presenter gets the room fields + who booked them for someone else\'s candidate, nothing else (the app can\'t show what it never receives)');
  const nope = await post('/api', { action: 'markSent', token: nathan, id: jasId, kind: 'offer' });
  ok(!nope.ok && /No access/.test(nope.error), 'server: nobody can send or log messages for someone else\'s candidate');
  // One tap on the Today list: Green / Amber / Red = in the room, and notes another presenter just wrote are kept
  await api(nathan, 'saveNotes', { id: jag.id, rag: '', stars: 0, tags: ['Quiet'], notes: 'Sat at the back' });
  await pp.goBack(); await pp.waitForSelector('.kpis');
  await pp.click('.quick[data-for="' + jag.id + '"] .q-R');
  await pp.waitForFunction(() => !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length);
  const jagNow = await api(admin, 'getCandidate', { id: jag.id });
  ok(jagNow.rag === 'R' && jagNow.in_room === 'TRUE' && jagNow.notes === 'Sat at the back' && jagNow.tags === 'Quiet', 'presenter taps Red on the list → in the room; notes + tags already written are kept');
  ok(!(await pp.$('.quick[data-for="' + jag.id + '"]')), 'rated card drops its Green / Amber / Red buttons');
  // After the presentation: only Jess / Rubal (and admins) see the thank-you list
  ok(!(await pp.$('#thanksAll')) && /name, who booked them and the room rating only/.test(await pp.innerText('#page')) && !(await pp.$('.act.call')),
    'presenter\'s Today: no thank-you list, no call / WhatsApp on anyone else\'s card, "🔒 name, who booked them and the room rating only"');
  // Jess (LINK recruitment team): all her LINK appointments in one list, whoever booked them
  const jessCtx = await browser.newContext(PHONE);
  const jsp = await jessCtx.newPage();
  await loginUi(jsp, 'jess@linkmarketing.org.uk');
  await jsp.click('#thanksAll'); await jsp.waitForSelector('.sheet .trow');
  const trows = await jsp.$$eval('.sheet .trow', r => r.map(x => x.innerText));
  const linkRows = trows.slice(0, 5), jussRows = trows.slice(5);
  ok(trows.length === 7 && linkRows.some(t => /Ishita/.test(t) && /Mo Aden/.test(t)) && linkRows.some(t => /Ali Yilmaz/.test(t) && /booker not confirmed/.test(t)) && !linkRows.some(t => /Adham|Jagpreet/.test(t)) &&
    jussRows.length === 2 && jussRows.every(t => /Adham|Jagpreet/.test(t)) && /JUSS · Rubal usually sends these/i.test(await jsp.innerText('.sheet')),
    'Jess: "Thank everyone" = her 5 LINK appointments first (whatever booker, even no booker), then the 2 JUSS ones she can send too');
  const jessJuss = decodeURIComponent((await jsp.getAttribute('[data-thanks="' + adham.id + '"][data-co=JUSS]', 'href')).split('?text=')[1]);
  ok(/in association with \*JUSS Marketing\*/.test(jessJuss) && /jussmarketing\.co\.uk\/magazine\//.test(jessJuss) && /\*Jess Grace\*, on behalf of JUSS Marketing recruitment team$/.test(jessJuss),
    'Jess sending a JUSS thank-you: JUSS wording + magazine, signed "*Jess Grace*, on behalf of JUSS Marketing recruitment team"');
  // Non-qualifiers get an honest version: why we can't take them on, no "by Friday" promise, door left open
  const tmsg = async c => decodeURIComponent((await jsp.getAttribute('[data-thanks="' + c.id + '"][data-co=LINK]', 'href')).split('?text=')[1]);
  const ishMsg = await tmsg(ishita), kidMsg = await tmsg(kid);
  fs.writeFileSync(`${SHOTS}/msg-thanks-nonqual-visa.txt`, ishMsg); fs.writeFileSync(`${SHOTS}/msg-thanks-nonqual-under18.txt`, kidMsg);
  ok(/^Hey Ishita! 👋/.test(ishMsg) && /\*self-employed\*, and your current visa or status doesn't allow self-employed work/.test(ishMsg) && /🔁 \*If your status changes\*, message us here/.test(ishMsg) &&
    !/Friday|next steps/.test(ishMsg) && /\*Jess Grace\*, on behalf of LINK Marketing recruitment team$/.test(ishMsg), 'Tier 4 thank-you: honest "visa or status doesn\'t allow self-employed work", no Friday promise, signed Jess');
  ok(/\*18 or over\*, so we can't take you on just yet/.test(kidMsg) && /🔁 \*When you turn 18\*, message us here and we'll book you straight back in/.test(kidMsg) && !/Friday/.test(kidMsg), 'under-18 thank-you: "18 or over… When you turn 18, message us"');
  ok(/⛔ Non-qualifier message/.test(await jsp.innerText('.sheet .trow:has-text("Ishita")')) && !/Non-qualifier/.test(await jsp.innerText('.sheet .trow:has-text("Jasraj")')), 'Jess\'s list marks which ones get the non-qualifier message');
  const thanks = decodeURIComponent((await jsp.getAttribute('[data-thanks="' + jasId + '"][data-co=LINK]', 'href')).split('?text=')[1]);
  fs.writeFileSync(`${SHOTS}/msg-thanks.txt`, thanks);
  ok(thanks === "Hey Jasraj! 👋\n\nThanks for coming through for your *Appointment Presentation* today in association with *LINK Marketing* 🙌\nWe loved meeting you in person.\n\n📲 *What happens next*\nOur Team will contact you at the latest by *close of business on Friday 6PM* about your next steps.\nKeep your phone close! 👀\n\n📖 *While you wait*, flick through the *LINK Organisation Magazine 2026* 👇\nhttps://www.linkmarketing.org.uk/magazine/\n\n*Jess Grace*, on behalf of LINK Marketing recruitment team",
    'thank-you WhatsApp = Angad\'s wording, laid out to scan (LINK, contact by Friday 6PM) + the LINK magazine, signed Jess Grace for the LINK recruitment team');
  const rowMsgJ = async (id, co) => decodeURIComponent((await jsp.getAttribute('.sheet .trow[data-tr="' + id + '"] a[data-thanks][data-co=' + co + ']', 'href')).split(/\?text=|[?&]body=/)[1] || '');
  ok(/in association with \*LINK Marketing\*/.test(await rowMsgJ(ishita.id, 'LINK')) && /in association with \*JUSS Marketing\*/.test(await rowMsgJ(ishita.id, 'JUSS')) && /\*Jess Grace\*, on behalf of JUSS Marketing/.test(await rowMsgJ(ishita.id, 'JUSS')) &&
    (await jsp.$$eval('.sheet .trow[data-tr="' + ishita.id + '"] .cosm', e => e.map(x => x.textContent.replace(/[^A-Z]/g, '') + (x.classList.contains('alt') ? '(plain)' : '')))).join() === 'LINK,JUSS(plain)',
    'every row: two buttons, each opening that company\'s message, signed by Jess: the company they join first in its colours (Ishita: LINK), the other one plain');
  await jsp.locator('.sheet .trow[data-tr="' + ishita.id + '"]').screenshot({ path: SHOTS + '/04c-link-juss-row.png' });
  await jsp.$eval('.sheet .trow[data-tr="' + ishita.id + '"] a[data-thanks][data-co=LINK]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  await jsp.waitForSelector('.sheet .trow:has-text("Ishita") .pill.green');
  let ishNow2 = null; for (let i = 0; i < 20 && !(ishNow2 && ishNow2.thanks_sent_at); i++) { ishNow2 = await api(admin, 'getCandidate', { id: ishita.id }); if (!ishNow2.thanks_sent_at) await new Promise(r => setTimeout(r, 200)); }
  ok(!!ishNow2.thanks_sent_at && ishNow2.thanks_by === 'Jess Grace' && ishNow2.thanks_co === 'LINK' && !ishNow2.brand,
    'Jess taps LINK → WhatsApp opens, the row turns "✓ Sent" and it\'s saved as sent by Jess Grace, as LINK');
  await shot(jsp, '04d-thank-everyone');
  await jessCtx.close();
  for (const [c, rag] of [[ishita, 'R'], [adham, 'G'], [ali, 'A'], [jag, 'A'], [kid, 'R']]) {
    await api(nathan, 'saveNotes', { id: c.id, rag, stars: rag === 'G' ? 3 : 2, tags: [], notes: 'test' });
  }

  // ── 3. QR #2 on the last slide → evaluation ──
  console.log('evaluation (QR 2)');
  await cp.goto(APP + 'eval.html');
  await cp.waitForSelector('text=Your evaluation, Jasraj');
  ok(true, 'same phone: evaluation QR opens straight into Jasraj\'s evaluation');
  ok(await coOf(cp) === 'LINK', 'LINK candidate\'s evaluation is in LINK colours');
  const q3 = await cp.$$eval('.chips[data-name=q3_reason] .chip', els => els.map(e => e.textContent));
  ok(['Uncapped earnings', 'Career progression', 'Learn new skills'].every(x => q3.includes(x)), 'evaluation keeps the standard options: earnings, career progression, learn new skills');
  ok((await cp.$$('.sl .slc')).length === 6 && /Mastery/.test(await cp.innerText('.sl')) && !/£10k/.test(await cp.innerText('body')), 'evaluation shows the Sales Skill Ladder (6 levels); Stage 6 has no £10k line');
  ok(/£400\+ OTE in 30 days/.test(await cp.innerText('.sl-wrap')) && /OTE = On Target Earnings/.test(await cp.innerText('.sl-wrap')) && !/ABAE/.test(await cp.innerText('body')), 'ladder says OTE (On Target Earnings), not ABAE');
  // A follow-up is part of its question: no number of its own, only there when it applies
  ok(!(await cp.$('[name=q9_results_detail]')) && !(await cp.$('.chips[data-name=q4_looking_for]')), 'before answering: no follow-up boxes ("What was it?", "How long looking?")');
  await cp.click('.chips[data-name=q9_results_paid] .chip:has-text("No")');
  ok(!(await cp.$('[name=q9_results_detail]')), 'Q9 "earned money on results?" → No: no "What was it?" box');
  await cp.click('.chips[data-name=q9_results_paid] .chip:has-text("Yes")');
  await cp.waitForSelector('.qcard[data-k=q9_results_paid] .qsub [name=q9_results_detail]');
  ok(/What was it\? One line is fine/.test(await cp.innerText('.qcard[data-k=q9_results_paid]')), 'Yes → "What was it? One line is fine" appears inside question 9 (one question, not a separate one)');
  await cp.locator('.qcard[data-k=q9_results_paid]').screenshot({ path: SHOTS + '/05b-q9-one-question.png', animations: 'disabled' });  // after its scroll-in fade
  const presChips = await cp.$$eval('.chips[data-name=q0_presenter] .chip', e => e.map(x => x.textContent));
  ok(await cp.textContent('.qcard[data-k=q0_presenter] .qn') === '01' && /Who ran today's presentation\?/.test(await cp.innerText('.qcard[data-k=q0_presenter]')) &&
    presChips.includes('Nathan') && presChips.slice(-2).join() === 'Someone else,Not sure' && !presChips.some(n => /Angad|Fiza|Mo\b/.test(n)),
    'question 1: "Who ran today\'s presentation?": one tap on a presenter\'s first name (' + presChips.join(', ') + ')');
  await cp.click('.chips[data-name=q0_presenter] .chip:has-text("Someone else")');
  await cp.waitForSelector('.qcard[data-k=q0_presenter] .qsub [name=q0_presenter_other]');
  ok(/Their name/.test(await cp.innerText('.qcard[data-k=q0_presenter]')), '"Someone else" → a "Their name" box inside question 1');
  await cp.locator('.qcard[data-k=q0_presenter]').screenshot({ path: SHOTS + '/05c-who-ran-it.png' });
  const nums = await cp.$$eval('.qcard .qn', e => e.map(x => x.textContent));
  ok(nums.join() === '01,02,03,04,05,06,07,08,09,10,11,12,13,14,15' && await cp.textContent('.qcard[data-k=q10_door] .qn') === '11',
    'questions are numbered 1–15 with no extra numbers for follow-ups ("A door gets shut…" is 11)');
  await fillEval(cp);
  ok(await cp.$('.qcard[data-k=q4_situation] .qsub .chips[data-name=q4_looking_for]') && await cp.$('.qcard[data-k=q12_bdp_stage] .qsub [name=q12_bdp_why]'),
    '"How long looking for work?" sits inside Q4 and "What would your own business mean?" inside Q12');
  ok(/All done/.test(await cp.innerText('#evcount')), 'progress bar fills as they answer → "All done. Hit submit 🚀"');
  await shot(cp, '05-evaluation', true);
  ok(!(await cp.$('[name=q0_presenter_other]')), 'picking Nathan instead → the name box goes');
  await cp.click('#go');
  await cp.waitForSelector('text=Thank you, Jasraj!');
  ok(/by close of business on Friday 6PM/.test(await cp.innerText('body')), 'after the evaluation: "Thank you, Jasraj!" + contact by Friday 6PM');
  const nathanId = (await api(admin, 'listUsers')).users.find(u => /^nathan@/.test(u.email)).id;
  let jEv = null; for (let i = 0; i < 25 && !(jEv && jEv.eval_at); i++) { jEv = await api(admin, 'getCandidate', { id: jasId }); if (!jEv.eval_at) await new Promise(r => setTimeout(r, 200)); }
  ok(jEv.presented_by === 'Nathan Smith' && jEv.presented_by_id === nathanId, 'saved on Jasraj\'s row: presentation run by Nathan Smith (presented_by + presented_by_id columns in the Sheet)');
  const presAns = (await post('/dev/eval', { js: "JSON.stringify([presenterAnswer({ q0_presenter: 'Someone else', q0_presenter_other: 'angad oshan' }), presenterAnswer({ q0_presenter: 'Not sure' }), presenterAnswer({ q0_presenter: 'gone' }), presenterAnswer({})])" })).out;
  ok(presAns === JSON.stringify([{ id: '', name: 'Angad Oshan' }, { id: '', name: 'Not sure' }, { id: '', name: 'Not sure' }, null]),
    '"Someone else" keeps the name they typed; "Not sure" (or a name no longer on the team) saved as "Not sure"; a form without the question changes nothing');
  ok((await cp.$$('.mag')).length === 1 && (await cp.getAttribute('.mag[data-mag=LINK]', 'href')) === 'https://www.linkmarketing.org.uk/magazine/' && /LINK Organisation Magazine 2026/.test(await cp.innerText('.mag')) && (await cp.innerText('.mag-cover b')).trim() === '2026',
    'thank-you screen: the LINK Organisation Magazine 2026 to flick through, 2026 on its little cover (LINK candidate)');
  await shot(cp, '06-eval-done');
  ok((await pushesTo(fiza.id)).some(p => /evaluation is in/.test(p.body.headings.en) && /\?c=/.test(p.body.web_url)), 'PUSH → booker: "evaluation is in" (opens the snapshot)');
  ok((await getJson('/dev/mail')).filter(m => /evaluation/.test(m.subject)).length === 0, 'no email sent when push is set up');

  // Different phone, already checked in → finds them by mobile
  const p2c = await browser.newContext(PHONE);
  const p2 = await p2c.newPage();
  await p2.goto(APP + 'eval.html');
  await p2.waitForSelector('text=Evaluation time');
  await shot(p2, '07-eval-find-by-mobile');
  await p2.fill('#m', '07700 900300');
  await p2.click('#go');
  await p2.waitForSelector('text=Is this you, Adham?');
  ok(true, 'typed mobile → "Is this you, Adham?" first (a typo can\'t open someone else\'s form)');
  await p2.click('#yes');
  await p2.waitForSelector('text=Your evaluation, Adham');
  ok(true, 'different phone: evaluation QR finds Adham by mobile number');
  await p2.waitForSelector('.chips[data-name=q0_presenter] .chip:has-text("Nathan")');
  ok(true, 'different phone: the presenters\' names arrive a moment after the form opens');
  ok(await coOf(p2) === 'JUSS', 'JUSS candidate (booked by Abdullahi) gets the JUSS colours, even on a different phone');
  await shot(p2, '07b-eval-juss', true);
  await p2c.close();
  // Same person scans the evaluation QR again after sending it → told it's already done (not a confusing "thank you")
  const p2d = await browser.newContext(PHONE);
  const p2e = await p2d.newPage();
  await p2e.goto(APP + 'eval.html'); await p2e.fill('#m', '07700 900123'); await p2e.click('#go');
  await p2e.waitForSelector('text=Already done, Jasraj');
  ok(/already sent your evaluation today/.test(await p2e.innerText('body')), 'evaluation sent already → "Already done, Jasraj. You\'ve already sent your evaluation today."');
  await p2e.click('#edit');
  await p2e.waitForSelector('text=Change your answers, Jasraj');
  ok((await p2e.$$('.chips[data-name=q3_reason] .chip.on')).length === 1 && await p2e.$eval('.chips[data-name=q0_presenter] .chip.on', b => b.textContent) === 'Nathan',
    'made a mistake → "Change my answers" opens the form with their answers filled in (Nathan still picked)');
  // …except the convictions answer (senior admin only): anyone with their mobile can open this on the day (28 Oct)
  ok(!(await p2e.$('.chips[data-name=q13_unspent] .chip.on')) && !(await api('', 'myEval', { id: jasId, resume: (await post('/dev/eval', { js: `getC('${jasId}').resume_token` })).out })).answers.q13_unspent,
    '…except the convictions question, which comes back blank (only senior admin sees that answer): they answer it again');
  await p2e.click('.chips[data-name=q13_unspent] .chip:has-text("No")');
  await p2e.fill('textarea[name=q14_questions]', 'Changed my mind: when is Day 1?');
  await post('/dev/eval', { js: 'globalThis.__lockBusy = 2' });  // Google busy: 2 people ahead in the queue
  const tEdit = Date.now();
  await p2e.click('#go');
  await p2e.waitForSelector('text=Updated, Jasraj!', { timeout: 30000 });
  const tShown = Date.now() - tEdit;
  let jasNow = null;
  for (let i = 0; i < 60 && !(jasNow && jasNow.eval_edited_at); i++) { jasNow = await api(admin, 'getCandidate', { id: jasId }); if (!jasNow.eval_edited_at) await new Promise(r => setTimeout(r, 500)); }
  ok(tShown < 1500 && jasNow.q14_questions === 'Changed my mind: when is Day 1?' && !!jasNow.eval_edited_at && !(await p2e.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('lr_sendq') || '{}')).length)),
    'Google busy → "Updated" shows straight away (' + tShown + 'ms); the save waits its turn behind and goes through by itself (' + Math.round((Date.now() - tEdit) / 1000) + 's), answers updated');
  ok((await pushesTo(fiza.id)).some(p => /Jasraj changed their evaluation answers/.test(p.body.headings.en)), 'PUSH → booker: "Jasraj changed their evaluation answers"');
  await p2d.close();

  // Never checked in → evaluation QR offers check-in, then evaluation straight after
  const p3c = await browser.newContext(PHONE);
  const p3 = await p3c.newPage();
  await p3.goto(APP + 'eval.html');
  await p3.fill('#m', '07700 900600');
  await p3.click('#go');
  await p3.waitForSelector('text=can\'t find a check-in');
  await p3.click('#ci');
  await fillCheckin(p3, { name: 'Late Arrival', mobile: '07700 900600', email: 'late@example.com', booker: 'Mo Aden' });
  await post('/dev/eval', { js: 'globalThis.__lockBusy = 2' });
  await p3.click('#go');
  await p3.waitForSelector('text=Busy, still checking you in…', { timeout: 5000 });
  await p3.waitForSelector('text=Your evaluation, Late', { timeout: 30000 });
  ok(true, '10am rush: Google busy → candidate sees "Busy, still checking you in…" and gets in by itself (no error)');
  ok(true, 'missed the check-in QR → checks in from the evaluation QR, then evaluates');
  await p3c.close();

  const ev = (c, extra) => api('', 'submitEval', { id: c.id, resume: c.resume, answers: Object.assign({
    q1_excitement: '8', q2_stood_out: 'x', q3_reason: 'Leadership', q4_situation: 'Studying', q5_start_date: '2026-10-19', q6_days: '5 days',
    q7_commute: 'Yes', q8_resilience: 'x', q9_results_paid: 'No', q10_door: 'D) "Annoying, but I\'ll keep going."', q11_coach: 'A) Ask them to show me, then copy it',
    q12_bdp_stage: 'Not sure yet', q13_unspent: 'No' }, extra || {}) });
  const blocked = async c => { try { await ev(c); return ''; } catch (e) { return e.message; } };
  ok(/don't need to fill in the evaluation/.test(await blocked(ishita)) && /don't need to fill in the evaluation/.test(await blocked(kid)), 'non-qualifiers can\'t send an evaluation (server says no)');
  // Young Person tapped "No" to 18+ by mistake: an admin fixes it, then they can do the evaluation
  const fixed = await api(admin, 'fixEligibility', { id: kid.id, over18: 'Yes', rtw: 'British or Irish citizen' });
  ok(!fixed.non_qual && !fixed.flags.some(f => f.text === 'Under 18'), 'admin fixes a wrong "18 or over" answer → no longer a non-qualifier');
  await ev(adham); await ev(ali); await ev(jag); await ev(kid);

  // Speed: once loaded, switching tabs and opening a candidate needs no waiting on Google
  await post('/dev/delay', { ms: 1500 });  // Google-like latency
  let t0 = Date.now(); await pp.click('.tabbar button[data-tab=pay]'); await pp.waitForSelector('.payrow, .empty');
  const tPay = Date.now() - t0;
  t0 = Date.now(); await pp.click('.tabbar button[data-tab=today]'); await pp.waitForSelector('.kpis');
  const tToday = Date.now() - t0;
  ok(tPay < 500 && tToday < 500, 'tabs switch instantly even with 1.5s Google delay (Pay ' + tPay + 'ms, Today ' + tToday + 'ms)');
  // Timed from the tap itself: the robot waits for the cards' entrance animation before it taps, a finger doesn't.
  const tCand = await tapToText(pp, '.item:has-text("Adham Soliman")', 'Not your candidate');
  await pp.waitForSelector('.profile h1:has-text("Adham Soliman")');
  ok(tCand < 500, 'candidate page opens instantly from the phone\'s copy (' + tCand + 'ms)');
  await pp.goBack(); await pp.waitForSelector('.kpis');
  // Non-qualifiers in the day's summary, next to Checked in (Angad, 26 Oct): from what the presenter sees (no_rating) too
  // Non-qual = came in but doesn't count (not eligible, a repeat, removed by admin): the same for a presenter as for an admin (28 Oct)
  const dayAll = (await api(admin, 'listDay', {})).items, nqToday = dayAll.filter(c => (c.in_room === true || c.in_room === 'TRUE' || c.non_qual) && c.pay_reason).length;
  await pp.waitForFunction(([n, q]) => { const b = document.querySelectorAll('.hero .kpi b'); return b.length === 5 && b[0].dataset.n === String(n) && b[1].dataset.n === String(q); },
    [dayAll.length, nqToday], { timeout: 20000 });  // its copy has caught up with the admin's change (Young Person no longer a non-qualifier)
  const heroK = await pp.$$eval('.hero .kpi', k => k.map(x => x.querySelector('span').textContent + '=' + x.querySelector('b').dataset.n));
  ok(nqToday > 0 && heroK.join() === 'Checked in=' + dayAll.length + ',Non-qual=' + nqToday + ',' + heroK.slice(2).join() && /^Rated=/.test(heroK[2]) && heroK.length === 5,
    'the day\'s summary: Checked in · Non-qual · Rated · Evaluated · To call (' + heroK.join(' · ') + ')');
  await pp.locator('.hero').screenshot({ path: SHOTS + '/05b-today-nonqual.png' });
  ok(!(await pp.$('#bullDaily')), "presenters don't see the bulletin buttons (admins only)");
  await post('/dev/delay', { ms: 0 });
  ok(true, 'phone back button returns to the list');

  // Level 1: offline engine, instant saves, swipe, dark mode
  await pp.reload(); await pp.waitForSelector('.tabbar button');
  ok(await pp.evaluate(() => navigator.serviceWorker.getRegistration().then(r => !!(r && r.active))), 'app is installed on the phone (service worker active)');
  // A new version is published while the phone has the old one saved → must show on the very next open
  const idx = path.join(__dirname, '..', '..', 'join', 'index.html');
  const orig = fs.readFileSync(idx, 'utf8');
  fs.writeFileSync(idx, orig.replace('<head>', '<head><meta name="build-test" content="NEW">'));
  await pp.reload(); await pp.waitForSelector('.tabbar button');
  const gotNew = await pp.$('meta[name="build-test"]');
  fs.writeFileSync(idx, orig);
  ok(!!gotNew, 'a newly published version shows on the very next open (not stuck on the old copy)');
  await pp.reload(); await pp.waitForSelector('.tabbar button');
  // OneSignal registers the same worker file with its own "?appId=…": the app must not fight it or reload
  await pp.evaluate(() => { window.__still = 1; return navigator.serviceWorker.register('OneSignalSDKWorker.js?appId=test&sdkVersion=160000', { scope: './' }); });
  await pp.waitForFunction(() => navigator.serviceWorker.controller && /appId=test/.test(navigator.serviceWorker.controller.scriptURL), null, { timeout: 10000 });
  await pp.waitForTimeout(3000);
  ok(await pp.evaluate(() => window.__still === 1), 'OneSignal taking over the worker does not reload the app');
  await pp.reload(); await pp.waitForSelector('.tabbar button'); await pp.waitForTimeout(1500);
  ok(await pp.evaluate(() => navigator.serviceWorker.getRegistration().then(r => /appId=test/.test(r.active.scriptURL))), "next open keeps OneSignal's worker (no swapping back and forth)");
  await pp.click('#abMe');
  ok(/Alerts: not set up yet/.test(await pp.innerText('#menu')), 'account menu shows the alerts status');
  await pp.click('#menu', { position: { x: 5, y: 5 } });
  await pres.setOffline(true);
  await pp.reload(); await pp.waitForSelector('text=Jasraj Bhuller', { timeout: 8000 });
  ok(true, 'app opens with NO signal (from the phone\'s copy)');
  await pp.click('.item:has-text("Jagpreet Kular")'); await pp.waitForSelector('#savenotes');
  await pp.fill('#notes', 'Did Day 1 in June already. Saved with no signal.');
  const tSave = await tapToText(pp, '#savenotes', '⏳ Syncing');
  ok(tSave < 300, 'save shows instantly even offline (' + tSave + 'ms after the tap)');
  ok(/No signal/.test(await pp.innerText('#bars')), 'banner: "No signal, 1 change saved on your phone"');
  ok((await api(admin, 'getCandidate', { id: jag.id })).notes !== 'Did Day 1 in June already. Saved with no signal.', 'not on the server yet (offline)');
  await pres.setOffline(false);
  await pp.waitForFunction(() => !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length, null, { timeout: 15000 });
  ok((await api(admin, 'getCandidate', { id: jag.id })).notes === 'Did Day 1 in June already. Saved with no signal.', 'signal back → change synced to Google automatically');
  await post('/dev/eval', { js: 'globalThis.__lockBusy = 1' });
  await pp.fill('#notes', 'Saved while Google was busy.');
  await pp.click('#savenotes');
  await pp.waitForFunction(() => !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length, null, { timeout: 20000 });
  ok((await api(admin, 'getCandidate', { id: jag.id })).notes === 'Saved while Google was busy.', "presenter's save while Google is busy → kept and retried, not lost");
  await pp.goBack(); await pp.waitForSelector('.kpis');
  ok(!(await pp.$('.swipe')), 'presenter: no swipe-to-call on anyone else\'s card');
  const dark = await browser.newContext(Object.assign({ colorScheme: 'dark' }, PHONE));
  const dp = await dark.newPage();
  await loginUi(dp, 'nathan@example.com', null, 'admin'); await dp.waitForSelector('text=Jasraj Bhuller');
  ok(await dp.$('text=You\'re a BA, so you\'re in through BA login') && !(await dp.$('.tabbar button[data-tab=team]')), 'BA who taps Admin login by mistake lands in the BA app (no admin tabs), told to use BA login');
  await shot(dp, '04c-phone-in-dark-mode');
  ok(await dp.evaluate(() => getComputedStyle(document.body).backgroundColor) === 'rgb(247, 241, 236)', 'stays in the normal light (LINK) look even when the phone is in dark mode');
  await dark.close();

  // ── 4. Booker: snapshot → outcome → Gen Z WhatsApp with welcome link ──
  console.log('booker');
  const bk = await browser.newContext(PHONE);
  const bp = await bk.newPage();
  await loginUi(bp, 'fiza@example.com');
  await bp.waitForSelector('text=Jasraj Bhuller');
  await shot(bp, '08-booker-my-candidates', true);
  const mineTxt = await bp.innerText('body');
  ok(!/Adham|Ishita/.test(mineTxt), 'booker only sees their own candidates');
  // Simpler for bookers (Angad, 29 Oct): Do now, Day 1, this week's outcomes; a 📞 right on each Do now row (no swipe needed)
  await bp.waitForSelector('.drow .dic[href^="tel:"]');
  ok(/^tel:/.test(await bp.getAttribute('.drow .dic[href^="tel:"]', 'href')) && /📞 Do now · \d+/i.test(await bp.innerText('#page')) && /This week's outcomes/i.test(await bp.innerText('#page')),
    'a booker\'s Mine: "📞 Do now" with a 📞 on each row, then this week\'s outcomes');
  ok(/3 more to hit 5/.test(mineTxt) && /0 don't count/.test(mineTxt), 'net attended 2/5 (Young Person counts once their 18+ answer was fixed)');
  await bp.click('[data-open]:has-text("Jasraj Bhuller")');
  await bp.waitForSelector('#saveout');
  const snap = await bp.innerText('body');
  ok(/Southall/.test(snap) && /Commission selling phones/.test(snap), 'one-page snapshot: presenter notes + evaluation together');
  ok(/💡 Plays semi-pro football/.test(snap) && /Wants to earn on results, saving for a house/.test(snap), 'booker sees the room answers: 💡 ice-breaker + why sales');
  ok(/🎤 Presentation by Nathan Smith/.test(snap) && !/rated by/.test(snap), 'their page says who ran the presentation: "🎤 Presentation by Nathan Smith" (he rated the room too)');
  const hdr = (await getJson('/dev/sheet?name=Candidates'))[0];
  ok(hdr.slice(-25).join() === 'recruit_source,databyte_at,databyte_by,onboard_email_at,onboard_email_by,brand,presented_by_id,presented_by,offer_by,offer_via,offer_co,thanks_via,thanks_co,outcome_log,callback_at,callback_by_id,callback_nudged,booking_id,booking_note,campaign,day1_left_at,day1_left_by,fieldiq_at,fieldiq_by,admin_note_private' && new Set(hdr).size === hdr.length,
    'live Sheet with the presenter headers written twice: the empty copies cleared, the new columns added in the right place (no data moved)');
  ok(!/unspent criminal convictions/i.test(snap), 'conviction answer hidden from bookers');
  ok(/A door gets shut in your face\. What's your first thought\?/.test(snap) && /Tell us about a time you kept going when things got tough\. What did you do\?/.test(snap) &&
    /Have you ever earned money based on results\?/.test(snap) && /Where do you want to be in 2 years\?/.test(snap) && /How many days a week do you want to work\?/.test(snap) &&
    !/Door shut in face|Earned on results|Kept going when it got tough/.test(snap),
    'evaluation: every answer under the full question the candidate was asked, not a short label (Angad, 22 Oct)');
  await bp.locator('#sec-ev').screenshot({ path: SHOTS + '/14b-evaluation-full-questions.png' });
  await bp.click('.chips[data-name=outcome] .chip:has-text("Academy booked")');
  await bp.fill('#adate', '2026-10-19');
  await bp.fill('#onotes', 'Great call.');
  await post('/dev/delay', { ms: 1500 });  // Google-like delay, like on Angad's phone
  const tOut = await tapToText(bp, '#saveout', 'Outcome saved ✓', true);
  ok(tOut < 300, 'outcome save feels instant (' + tOut + 'ms after the tap)');
  await bp.waitForSelector('a.wa[data-kind=offer]', { timeout: 10000 });
  await post('/dev/delay', { ms: 0 });
  ok(true, 'iPhone-style save (notes box still focused): 🎉 congratulations button appears once synced');
  await shot(bp, '09-booker-outcome', true);
  await bp.goBack(); await bp.waitForSelector('text=🎉 Send congratulations');
  ok(true, 'list shows "🎉 Send congratulations" until it\'s sent');
  await bp.waitForSelector('.drow [data-send=offer]');
  ok(/^https:\/\/wa\.me\//.test(await bp.getAttribute('.drow [data-send=offer]', 'href')) && /🎓 Day 1 · Mon 19 Oct/i.test(await bp.innerText('#page')) && /📲 Day 1 details not sent/.test(await bp.innerText('#page')),
    'Mine → 🎓 Day 1 · Mon 19 Oct: "📲 Day 1 details not sent" with a one-tap "🎉 Send" on WhatsApp');
  await bp.click('.drow[data-for="' + kid.id + '"] [data-out]');
  await bp.waitForSelector('.sheet #sosave');
  await shot(bp, '09b-booker-outcome-sheet');
  await bp.click('.sheet .chips[data-name=outcome] .chip:has-text("No answer")');
  await bp.fill('#sonotes', 'Rang twice, voicemail');
  await bp.click('#sosave');
  await bp.waitForFunction(() => !document.querySelector('.sheet-back') && !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length);
  const kidNow = await api(admin, 'getCandidate', { id: kid.id });
  ok(kidNow.outcome === 'No answer' && kidNow.outcome_notes === 'Rang twice, voicemail' && kidNow.outcome_by === 'Fiza Iqbal', 'booker logs a call outcome straight from the list card (sheet), no need to open the page');
  await bp.waitForSelector('.drow[data-for="' + kid.id + '"] [data-na]');
  const na = decodeURIComponent((await bp.getAttribute('.drow[data-for="' + kid.id + '"] [data-na]', 'href')).split('?text=')[1]);
  fs.writeFileSync(`${SHOTS}/msg-no-answer.txt`, na);
  ok(/📵 No answer: call again/i.test(await bp.innerText('body')) && /^Hey Young! 👋/.test(na) && /in association with \*LINK Marketing\*/.test(na) && /We tried calling you/.test(na) && /\*call or text me back on this number\*/.test(na) && /\*Fiza Iqbal\*, on behalf of LINK Marketing recruitment team 🧡$/.test(na),
    'no answer → "📵 No answer: call again" in Do now with a ready WhatsApp: "we tried calling you, call or text back", signed Fiza Iqbal for the LINK recruitment team');
  await bp.click('[data-open]:has-text("Jasraj Bhuller")'); await bp.waitForSelector('a.wa[data-kind=offer]');
  const msg = decodeURIComponent((await bp.getAttribute('a.wa[data-kind=offer]', 'href')).split('?text=')[1]);
  fs.writeFileSync(`${SHOTS}/msg-link.txt`, msg);
  const wurl = (msg.match(/https:\/\/\S+welcome-link\.html\?t=\w+/) || [])[0];
  ok(/^JASRAJ!! 🎉 You're IN\./.test(msg) && /Pre-Coaching Module/.test(msg) && wurl, 'LINK WhatsApp: Gen Z copy + personal welcome link');
  ok(/🪪 Please bring your \*digital photo ID\* \+ your right-to-work share code/.test(msg), 'Day 1 details: "please bring your digital photo ID" (Angad, 22 Oct)');
  ok(/– Jess, LINK Marketing$/.test(msg), 'LINK message signed by Jess (sent by Fiza)');
  ok(/Week 1 game plan \+ Sales Skill Ladder 📈 \+ tap \*CONFIRM\*/.test(msg), 'WhatsApp tells them the link has their Week 1 plan + the Sales Skill Ladder');
  const links = msg.match(/https:\/\/\S+/g);
  ok(/welcome-link\.html/.test(links[0]), 'first link is the welcome page (so WhatsApp shows the poster card)');
  ok(links.some(l => l.indexOf('forms.office.com') >= 0 && l.indexOf('QT4blMNFxEuaVSUMKK6uNT5Z') > 0), 'LINK message carries the Pre-Coaching Module link');
  ok(links.indexOf('https://maps.app.goo.gl/f4pkh222EHHTyQSM9') >= 0, 'LINK message carries LINK Marketing\'s Google Maps listing');
  // Their company's playbook, after the Pre-Coaching Module; they make their own login there (Angad, 27 Oct)
  ok(/📘 \*Read your Link Org Playbook\* so you walk in on Day 1 already knowing how we work 👇\nhttps:\/\/link-fr-playbook\.vercel\.app\/\nFirst time\? Tap \*New BA – set up profile\* to make your login 🔐\n/.test(msg) &&
    msg.indexOf('link-fr-playbook') > msg.indexOf('forms.office.com') && msg.indexOf('juss-playbook') < 0,
    'LINK Day 1 details carry the Link Org Playbook (after the Pre-Coaching Module), with "First time? Tap New BA – set up profile"');
  ok(/⏳ Not confirmed yet/.test(await bp.innerText('body')), 'snapshot shows "not confirmed yet"');

  // ── 5. Candidate opens their welcome page from WhatsApp → confirms ──
  console.log('welcome page');
  const wp = await cand.newPage();
  await wp.goto(wurl.replace(PUBLIC, APP));
  await wp.waitForSelector('text=You\'re in, Jasraj');
  await shot(wp, '10-welcome-page', true);
  ok(await coOf(wp) === 'LINK' && (await wp.$$('.sl .slc')).length === 6 && (await wp.$$('.bdp .steps li')).length === 6, 'LINK welcome page: LINK colours + Sales Skill Ladder (6 levels) + Business Development Programme');
  const wtxt = await wp.innerText('body');
  ok(/Monday 19 October/.test(wtxt) && /Day 1 is in 7 days/.test(wtxt) && /Pre-Coaching Module/.test(wtxt) && /Practical Learning Day/.test(wtxt), 'welcome page: date, countdown, pre-coaching, Week 1 plan');
  ok(/forms\.office\.com/.test(await wp.getAttribute('a:has-text("Open the Pre-Coaching Module")', 'href')) && (await wp.getAttribute('a:has-text("Google Maps")', 'href')) === 'https://maps.app.goo.gl/f4pkh222EHHTyQSM9', 'LINK welcome page: Pre-Coaching Module button + LINK Google Maps listing');
  const lTags = await wp.$$eval('.wl-week .wk', ds => ds.map(d => [...d.querySelectorAll('.wk-g span')].map(s => s.textContent)));
  ok(!(await wp.$('.wl-poster, img[src*="poster-"], .wl-guide')) && lTags.length === 4 && /Industry & product knowledge/.test(lTags[0]) && /Self-employment fundamentals/.test(lTags[0]) &&
    /Master sales techniques/.test(lTags[1]) && lTags[2].length === 0 && /Earn & grow/.test(lTags[3]) &&
    (await wp.$$eval('.wl-week .wk-ic', es => es.map(e => e.textContent).join('').replace(/️/g, ''))) === '🗓🏢👣💰',
    'LINK welcome page: the poster\'s Week 1 guide is folded into the game plan as tags under each day; no poster or separate list repeating it; 🏢 Sales Coaching, 👣 Practical Learning Day (Angad, 20 Oct)');
  const og = await (await fetch(wurl.replace(PUBLIC, APP))).text();
  ok(og.includes('og:image" content="' + PUBLIC + 'img/og-link.jpg"'), 'WhatsApp link preview shows the LINK poster card (og:image)');
  await wp.click('#conf');
  await wp.waitForSelector('text=You\'re locked in');
  await shot(wp, '11-welcome-confirmed');
  ok((await pushesTo(fiza.id)).some(p => /confirmed Day 1/.test(p.body.headings.en)), 'PUSH → booker: "Jasraj confirmed Day 1!"');
  await bp.reload(); await bp.waitForSelector('.tabbar button');
  await bp.click('[data-open]:has-text("Jasraj Bhuller")');
  await bp.waitForSelector('text=confirmed Day 1 on their welcome page');
  ok(true, 'booker snapshot shows ✅ confirmed');

  // ── 6. Admin: JUSS message, RED approval, slide QR codes ──
  console.log('admin');
  await api(await loginApi('abdullahi@example.com'), 'saveOutcome', { id: adham.id, outcome: 'Academy booked', academy_date: '2026-10-19', outcome_notes: '' });
  const lockedEdit = await post('/api', { action: 'myEval', id: adham.id, resume: adham.resume });
  ok(!lockedEdit.ok && /can't be changed/.test(lockedEdit.error), 'once the booker has logged the call, the candidate can no longer change their answers');
  const pend = await api(await loginApi('mo@example.com'), 'saveOutcome', { id: ishita.id, outcome: 'Academy booked', academy_date: '2026-10-19', outcome_notes: 'keen' });
  ok(pend.admin_status === 'pending', 'RED candidate booked by booker → waits for admin');
  ok((await pushesTo(angadId)).some(p => /Decision needed/.test(p.body.headings.en)), 'PUSH → admins: "Decision needed"');
  const d1p = await api(admin, 'academyList', {});
  ok((d1p.pending || []).some(c => c.id === ishita.id) && !d1p.items.some(c => c.id === ishita.id) && !(await api(await loginApi('mo@example.com'), 'academyList', {})).pending &&
    !(await api(admin, 'chaseList', {})).items.some(c => c.id === ishita.id),
    'the decision waits on the Day 1 tab for admins, not on Chase (bookers don\'t get that list)');

  const ad = await browser.newContext(PHONE);
  const ap = await ad.newPage();
  await loginUi(ap, 'angad@linkmarketing.org.uk');
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.card.needs');
  ok(/⚖️ Waiting on your decision · 1/.test(await ap.innerText('.card.needs')) && /Ishita/.test(await ap.innerText('.card.needs')),
    'Day 1 tab: "⚖️ Waiting on your decision · 1: Ishita" (tap the name to approve or decline)');
  await ap.goto(APP + 'index.html?c=' + adham.id);
  await ap.waitForSelector('a.wa[data-kind=offer]');
  ok(!(await ap.$('a.wa[data-kind=thanks]')) && /Thank-you not sent yet · Rubal Oshan sends it/.test(await ap.innerText('body')), 'admin (Angad) can see Adham\'s JUSS thank-you isn\'t sent yet, and that Rubal sends it');
  const rubCtx = await browser.newContext(PHONE);
  const rbp = await rubCtx.newPage();
  await loginUi(rbp, 'rubal@jussmarketing.co.uk', APP + 'index.html?c=' + adham.id);
  await rbp.waitForSelector('.cobig[data-kind=thanks][data-co=JUSS]');
  const jthanks = decodeURIComponent((await rbp.getAttribute('.cobig[data-kind=thanks][data-co=JUSS]', 'href')).split('?text=')[1]);
  const jasT = await api(admin, 'getCandidate', { id: (await api(admin, 'search', { q: 'Jasraj' })).items[0].id });
  await rbp.goto(APP + 'index.html?c=' + jasT.id); await rbp.waitForSelector('.cobig[data-kind=thanks][data-co=LINK]');
  const rubLink = decodeURIComponent((await rbp.getAttribute('.cobig[data-kind=thanks][data-co=LINK]', 'href')).split('?text=')[1]);
  ok(/in association with \*LINK Marketing\*/.test(rubLink) && /linkmarketing\.org\.uk\/magazine\//.test(rubLink) && /\*Rubal Oshan\*, on behalf of LINK Marketing recruitment team$/.test(rubLink),
    'Rubal can send a LINK thank-you too: LINK wording + magazine, signed "*Rubal Oshan*, on behalf of LINK Marketing recruitment team"');
  await rubCtx.close();
  const rubSent = await api(await loginApi('rubal@jussmarketing.co.uk'), 'markSent', { id: jasT.id, kind: 'thanks' });
  ok(rubSent.ok && (await api(admin, 'getCandidate', { id: jasT.id })).thanks_by === 'Rubal Oshan', 'server accepts Rubal sending a LINK thank-you and records "sent by Rubal Oshan"');
  fs.writeFileSync(`${SHOTS}/msg-thanks-juss.txt`, jthanks);
  ok(/in association with \*JUSS Marketing\*/.test(jthanks) && /\*JUSS Marketing Organisation Magazine 2027\* 👇\nhttps:\/\/jussmarketing\.co\.uk\/magazine\/\n/.test(jthanks) && !/Magazine 2026/.test(jthanks) && !/linkmarketing\.org\.uk\/magazine\//.test(jthanks) && /\*Rubal Oshan\*, on behalf of JUSS Marketing recruitment team$/.test(jthanks),
    'JUSS thank-you WhatsApp: JUSS wording + the JUSS Marketing Organisation Magazine 2027 (renamed 30 Dec 2026; LINK\'s is still 2026), signed Rubal Oshan for the JUSS recruitment team');
  const jmsg = decodeURIComponent((await ap.getAttribute('a.wa[data-kind=offer]', 'href')).split('?text=')[1]);
  fs.writeFileSync(`${SHOTS}/msg-juss.txt`, jmsg);
  ok(/JUSS Marketing BA Academy/.test(jmsg) && /welcome-juss\.html/.test(jmsg) && !/Pre-Coaching/.test(jmsg), 'JUSS booker → JUSS message + JUSS welcome page');
  ok(jmsg.indexOf('https://maps.app.goo.gl/zeP4MjS2hMJzB9V9A') >= 0 && jmsg.indexOf('f4pkh222') < 0 && !/forms\.office\.com/.test(jmsg), 'JUSS message carries JUSS Marketing\'s Google Maps listing (no LINK pre-coaching)');
  ok(/– Rubal, JUSS Marketing$/.test(jmsg), 'JUSS message signed by Rubal (sent by Angad)');
  ok(/📘 \*Read your JUSS Playbook\* so you walk in on Day 1 already knowing how we work 👇\nhttps:\/\/juss-playbook\.vercel\.app\/\nFirst time\? Tap \*New BA – set up profile\*/.test(jmsg) && jmsg.indexOf('link-fr-playbook') < 0,
    'JUSS Day 1 details carry the JUSS Playbook (not LINK\'s), with the set-up-profile line');
  const jwurl = jmsg.match(/https:\/\/\S+welcome-juss\.html\?t=\w+/)[0];
  const jp = await cand.newPage();
  await jp.goto(jwurl.replace(PUBLIC, APP));
  await jp.waitForSelector('text=You\'re in, Adham');
  await shot(jp, '12-welcome-juss', true);
  ok(await coOf(jp) === 'JUSS' && (await jp.$$('.sl .slc')).length === 6, 'JUSS welcome page: JUSS colours + Sales Skill Ladder');
  ok(/Thursday onwards/.test(await jp.innerText('body')), 'JUSS welcome page uses the JUSS schedule');
  ok((await jp.getAttribute('a:has-text("Google Maps")', 'href')) === 'https://maps.app.goo.gl/zeP4MjS2hMJzB9V9A' && !(await jp.$('a:has-text("Pre-Coaching Module")')), 'JUSS welcome page: JUSS Google Maps listing, no pre-coaching button');
  ok(!(await jp.$('.wl-poster, img[src*="poster-"], .wl-guide')) && (await jp.$$('.wl-week .wk-g span')).length === 5, 'JUSS welcome page: the Week 1 guide as tags in the game plan, no poster');
  const jog = await (await fetch(jwurl.replace(PUBLIC, APP))).text();
  ok(jog.includes('og:image" content="' + PUBLIC + 'img/og-juss.jpg"'), 'JUSS WhatsApp link preview shows the JUSS poster card');
  // Not on WhatsApp: same message by text or email, and the app remembers it for the next message
  const smsAlt = await ap.getAttribute('.altsend a[data-kind=offer][data-via=sms]', 'href');
  const mailAlt = await ap.getAttribute('.altsend a[data-kind=offer][data-via=email]', 'href');
  const smsBody = decodeURIComponent(smsAlt.split('body=')[1]);
  ok(/^sms:\+447700900300[?&]body=/.test(smsAlt) && /Welcome to the JUSS Marketing BA Academy/.test(smsBody) && !/\*/.test(smsBody) && /welcome-juss\.html/.test(smsBody),
    'Day 1 details: "Not on WhatsApp? 📱 Text" opens their texts with the same message (no WhatsApp *stars*)');
  ok(/^mailto:adham@example\.com\?subject=/.test(mailAlt) && /You're in! BA Academy Day 1 – JUSS Marketing/.test(decodeURIComponent(mailAlt)), '"✉️ Email" opens an email to them with a subject line');
  await ap.$eval('.altsend a[data-kind=offer][data-via=sms]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  let adNow = null; for (let i = 0; i < 25 && !(adNow && adNow.no_whatsapp); i++) { adNow = await api(admin, 'getCandidate', { id: adham.id }); if (!adNow.no_whatsapp) await new Promise(r => setTimeout(r, 200)); }
  ok(adNow.no_whatsapp === 'TRUE' && !!adNow.offer_sent_at && (await getJson('/dev/sheet?name=Log')).some(r => r[2] === 'sms_offer'), 'texting them saves "not on WhatsApp" + Day 1 sent (logged as sms_offer)');
  await ap.reload(); await ap.waitForSelector('a.sms[data-kind=offer]');
  ok(/^sms:/.test(await ap.getAttribute('a.sms[data-kind=offer]', 'href')) && /📵 Not on WhatsApp/.test(await ap.innerText('body')) && !!(await ap.$('.altsend a[data-via=whatsapp]')),
    'next time: the big button texts them ("📵 Not on WhatsApp" shown), WhatsApp still there as the small option');
  await ap.locator('.wa-grid').screenshot({ path: SHOTS + '/12b-not-on-whatsapp.png' });
  // A booking's link in WhatsApp (Angad, 12 Nov): the card's tags are in the page as it's served, the same for everyone, and the short
  // link (…/b/<code>) is sent to that page by vercel.json
  const metaOf = (html, p) => (new RegExp('<meta property="' + p + '" content="([^"]*)"').exec(html) || [])[1];
  const hosts = (/BOOK_HOSTS:\s*\[([^\]]*)\]/.exec(fs.readFileSync(path.join(__dirname, '..', 'src', 'Code.gs'), 'utf8'))[1].match(/'([^']+)'/g) || []).map(x => x.slice(1, -1));
  const cardDesc = 'Tap to confirm you\'re coming. ' + (hosts.length > 1 ? hosts.slice(0, -1).join(', ') + ' or ' + hosts[hosts.length - 1] : hosts[0]) + ' will have your name ready at the door.';
  const bookedPages = {}; for (const f of ['booked.html', 'b.html', 'bl.html']) bookedPages[f] = await (await fetch(APP + f)).text();
  ok(Object.keys(bookedPages).every(f => metaOf(bookedPages[f], 'og:title') === 'You\'re booked in' && metaOf(bookedPages[f], 'og:description') === cardDesc &&
      metaOf(bookedPages[f], 'og:image') === PUBLIC + 'img/og-booked-' + (f === 'bl.html' ? 'link' : 'juss') + '.jpg' && !/property="og:url"/.test(bookedPages[f]) &&
      /<meta name="robots" content="noindex, nofollow">/.test(bookedPages[f]) && /data-mode="booked"/.test(bookedPages[f])) && hosts.length > 0,
    'a booking\'s link in WhatsApp: "You\'re booked in · ' + cardDesc + '" with its card picture (JUSS, and LINK for …/bl/), in the page as served; noindex, no og:url');
  const vj = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'vercel.json'), 'utf8'));
  // …and a BA's own booking (17 Dec 2026): /i/<code> → i.html, a card with no company and no hosts on it
  const iHtml = await (await fetch(APP + 'i.html')).text();
  ok(JSON.stringify(vj.rewrites) === '[{"source":"/b/:code","destination":"/b.html"},{"source":"/bl/:code","destination":"/bl.html"},{"source":"/i/:code","destination":"/i.html"}]' && /<base href="\/">/.test(bookedPages['b.html']) &&
    /<base href="\/">/.test(bookedPages['bl.html']) && /<base href="\/">/.test(iHtml) && !/<base /.test(bookedPages['booked.html']) && /\(\?:bl\?\|i\)\\\/\(\[a-z0-9\]\{6,12\}\)/.test(bookedPages['b.html']) &&
    metaOf(iHtml, 'og:image') === PUBLIC + 'img/og-booked-ba.jpg' && metaOf(iHtml, 'og:description') === 'Tap to confirm you\'re coming.' && !/JUSS|LINK|Rubal|Jess/.test(iHtml.split('<body')[0]) &&
    /<link rel="icon" href="icons\/icon-plain\.png">/.test(iHtml) && !/icon-192|icon-180/.test(iHtml) && /icon-192\.png/.test(bookedPages['b.html']) &&  // its tab icon too: the app's is the two logos
    ['og-booked-juss.jpg', 'og-booked-link.jpg', 'og-booked-ba.jpg'].every(f => { const n = fs.statSync(path.join(__dirname, '..', '..', 'join', 'img', f)).size; return n > 10000 && n < 300000; }),
    'the short link: vercel.json sends /b/<code> to b.html, /bl/<code> to bl.html and a BA\'s /i/<code> to i.html (no company or host in its head or card), which load from the app\'s root and read the code from the address; the card pictures are built, under 300 KB');
  const appHtml = await (await fetch(APP + 'index.html')).text();
  ok(appHtml.includes('og:title" content="Juss & Link Recruitment App"') && appHtml.includes('img/og-app.jpg') && appHtml.includes('apple-mobile-web-app-title" content="Juss & Link Recruitment App"'),
    'sharing the app link shows "Juss & Link Recruitment App" + logo card; same name when added to the home screen');
  // The app's own icon (1 Jan 2027, his picture: "I want Slough at the bottom… as I have a few apps I've built"): the two logos on white over a
  // dark band with the office's name. Each link carries a mark of the picture, so a phone fetches a new icon as a new file.
  const iconMark = '?v=' + require('crypto').createHash('sha1').update(fs.readFileSync(path.join(__dirname, '..', '..', 'join', 'icons', 'icon-192.png'))).digest('hex').slice(0, 6);
  const manifest = await (await fetch(APP + 'manifest.webmanifest')).json();
  const iconLook = await ap.evaluate(async files => {
    const out = [];
    for (const f of files) {
      const r = await fetch(f), bmp = await createImageBitmap(await r.blob()), c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
      const x = c.getContext('2d'); x.drawImage(bmp, 0, 0);
      const at = (fx, fy) => Array.from(x.getImageData(Math.round(bmp.width * fx), Math.min(bmp.height - 1, Math.round(bmp.height * fy)), 1, 1).data).join(',');
      out.push([r.ok, bmp.width + 'x' + bmp.height, at(0.02, 0.02), at(0.02, 0.6), at(0.02, 0.72), at(0.02, 0.98)].join(' '));
    }
    return out;
  }, ['icons/icon-180.png' + iconMark, 'icons/icon-192.png' + iconMark, 'icons/icon-512.png' + iconMark, 'icons/icon-maskable-512.png' + iconMark]);
  const iconWant = px => 'true ' + px + 'x' + px + ' 255,255,255,255 255,255,255,255 13,40,51,255 13,40,51,255';  // white, white, then the band to the bottom edge
  ok(appHtml.includes('<link rel="icon" href="icons/icon-192.png' + iconMark + '">') && appHtml.includes('<link rel="apple-touch-icon" href="icons/icon-180.png' + iconMark + '">') &&
    appHtml.includes('<link rel="manifest" href="manifest.webmanifest">') && bookedPages['b.html'].includes('icons/icon-180.png' + iconMark) &&
    manifest.icons.map(i => [i.src, i.sizes, i.purpose].join(' ')).join(' | ') === ['icons/icon-192.png' + iconMark + ' 192x192 any', 'icons/icon-512.png' + iconMark + ' 512x512 any', 'icons/icon-maskable-512.png' + iconMark + ' 512x512 maskable'].join(' | ') &&
    iconLook.join(' | ') === [180, 192, 512, 512].map(iconWant).join(' | '),
    'the app\'s icon: the logos on white over the dark SLOUGH band, at 180 (iPhone\'s Home Screen), 192 and 512, and one for Android\'s shapes; every link carries the picture\'s own mark, the manifest\'s address doesn\'t');

  await ap.goto(APP + 'index.html?c=' + ishita.id);
  await ap.waitForSelector('#approve');
  ok(!(await ap.$('a.wa[data-kind=offer]')), 'no Academy WhatsApp until admin approves');
  await ap.click('#reject');
  await ap.waitForSelector('text=Rejected by');
  const ishLog = JSON.parse((await api(admin, 'getCandidate', { id: ishita.id })).outcome_log || '[]');
  ok(ishLog.length === 2 && ishLog[0].o === 'Academy booked' && ishLog[0].by === 'Mo Aden' && ishLog[1].o === 'Not suitable' && ishLog[1].by === 'Angad Oshan' && /^Academy booking rejected/.test(ishLog[1].n),
    'call log keeps both: Mo\'s "Academy booked", then Angad\'s rejection ("Not suitable · Academy booking rejected")');

  await openTeam(ap);
  await ap.waitForSelector('#slideqr');
  await ap.click('#slideqr');
  await ap.waitForSelector('.qrcard img');
  await shot(ap, '13-slide-qr-codes', true);
  const qrs = await ap.$$eval('.qrcard p.small', els => els.map(e => e.textContent));
  ok(qrs[0] === PUBLIC + 'checkin.html' && qrs[1] === PUBLIC + 'eval.html', 'slide QR codes point to the permanent check-in / evaluation pages');

  await api(admin, 'reassignBooker', { id: ali.id, booker_id: fiza.id });
  await api(admin, 'setPayExcluded', { id: jag.id, excluded: true, reason: 'Share code failed at Academy' });

  // Shared phone: someone else's check-in is saved on it → "Not you?" gives a fresh form
  const shc = await browser.newContext(PHONE);
  const shp = await shc.newPage();
  await shp.goto(APP + 'checkin.html');
  await shp.evaluate(a => localStorage.setItem('lr_cand', JSON.stringify(a)), { id: adham.id, resume: adham.resume, first_name: 'Adham' });
  await shp.goto(APP + 'checkin.html');
  await shp.waitForSelector('#notme');
  await shp.click('#notme'); await shp.waitForSelector('[name=full_name]');
  ok(true, 'shared phone: "Not you? Check someone else in" → a fresh check-in form');
  await shc.close();

  // ── 12:00: Jess / Rubal get "N thank-you messages to send" (theirs only, only if any are left; not the bookers) ──
  const staffIds = (await api(admin, 'listUsers', {})).users;
  const jessId = staffIds.find(u => /^jess@/.test(u.email)).id, rubalId = staffIds.find(u => /^rubal@/.test(u.email)).id;
  await setTime('2026-10-12T11:55:00+01:00');
  const before12 = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === before12, 'no thank-you reminder before 12:00');
  await setTime('2026-10-12T12:05:00+01:00');
  await post('/dev/run', { fn: 'keepWarm' });
  const at12 = (await getJson('/dev/pushes')).slice(before12);
  const rJess = at12.find(p => p.body.include_aliases.external_id.includes(jessId)), rRubal = at12.find(p => p.body.include_aliases.external_id.includes(rubalId));
  ok(at12.length === 2 && rJess && /^💬 \d+ thank-you messages? to send$/.test(rJess.body.headings.en) && !/Ishita/.test(rJess.body.contents.en) && /\?c=thanks$/.test(rJess.body.web_url) &&
    rRubal && /Adham/.test(rRubal.body.contents.en) && !/Jasraj/.test(rRubal.body.contents.en),
    '12:00 → Jess: "' + (rJess ? rJess.body.headings.en + ' | ' + rJess.body.contents.en : 'none') + '", Rubal gets the JUSS ones; nobody else (bookers don\'t)');
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === before12 + 2, 'thank-you reminder goes once a day');
  const j12 = await browser.newContext(PHONE);
  const j12p = await j12.newPage();
  await loginUi(j12p, 'jess@linkmarketing.org.uk', APP + 'index.html?c=thanks');
  await j12p.waitForSelector('.sheet .trow [data-thanks]');
  ok(true, 'tapping the 12:00 alert opens Jess\'s send list straight away');
  await j12.close();

  // ── The recruitment team: Jess and Rubal work for both companies (Fiza until 26 Oct, Angad: "only Jess and Rubal").
  //    They tap Send (thank-you or Day 1 details), choose LINK or JUSS, and everything after follows that choice ──
  console.log('recruitment team: which company?');
  await mk('Zara Iqbal', 'recruitment@jussmarketing.co.uk', 'JUSS', ['booker', 'admin']);
  const zaraT = await loginApi('recruitment@jussmarketing.co.uk');
  ok((await api(zaraT, 'me')).recruitTeam.map(x => x.name).sort().join() === 'Jess Grace,Rubal Oshan',
    'the recruitment team is Jess and Rubal only (Angad, 26 Oct): Fiza\'s address (recruitment@jussmarketing.co.uk) isn\'t on it any more');
  // RECRUIT_TEAM still adds anyone else who sends for both companies: from here on recruitment@ is on it again, to test that
  await post('/dev/eval', { js: "CONFIG.RECRUIT_TEAM = ['recruitment@jussmarketing.co.uk']; 1" });
  ok((await api(zaraT, 'me')).recruitTeam.map(x => x.name).sort().join() === 'Jess Grace,Rubal Oshan,Zara Iqbal', 'RECRUIT_TEAM still works for whoever is added next (recruitment@ again, for the tests below)');
  const rtc = await browser.newContext(PHONE), rtp = await rtc.newPage();
  await loginUi(rtp, 'recruitment@jussmarketing.co.uk', APP + 'index.html?c=thanks');
  await rtp.waitForSelector('.sheet .trow [data-thanks]');
  const zRows = await rtp.$$eval('.sheet .trow', r => r.map(x => x.dataset.tr));
  ok(zRows.length === (await api(admin, 'listDay', {})).items.length && /Every appointment today, LINK and JUSS/.test(await rtp.innerText('.sheet .hint')) && !(await rtp.$('.sheet .datehead')) && /The coloured button is the company they're joining; the plain one sends just that message as the other/.test(await rtp.innerText('.sheet .hint')),
    'Fiza\'s thank-you list: every appointment today, LINK and JUSS (she works for both): "The coloured button is the company they\'re joining…"');
  const zrow = async co => decodeURIComponent((await rtp.getAttribute('.sheet .trow[data-tr="' + adham.id + '"] a[data-thanks][data-co=' + co + ']', 'href')).split(/\?text=|[?&]body=/)[1] || '').replace(/\*/g, '');
  const zTy = await zrow('LINK');
  ok(/in association with LINK Marketing/.test(zTy) && /linkmarketing\.org\.uk\/magazine\//.test(zTy) && /Zara Iqbal, on behalf of LINK Marketing recruitment team$/.test(zTy) && /in association with JUSS Marketing/.test(await zrow('JUSS')) &&
    (await rtp.$$eval('.sheet .trow[data-tr="' + adham.id + '"] .cosm', e => e.map(x => x.textContent.replace(/[^A-Z]/g, '') + (x.classList.contains('alt') ? '(plain)' : '')))).join() === 'JUSS,LINK(plain)',
    'Adham (JUSS booker): JUSS first in its colours (the company he joins), LINK plain after it; LINK opens the LINK thank-you (wording, magazine, hearts) signed by Fiza; JUSS the JUSS one');
  await rtp.$eval('.sheet .trow[data-tr="' + adham.id + '"] a[data-thanks][data-co=LINK]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  await rtp.waitForSelector('.sheet .trow[data-tr="' + adham.id + '"] .pill.green');
  const zToast = await rtp.waitForFunction(() => /Sent as LINK this once · Adham still joins JUSS/.test(document.getElementById('toast').textContent), null, { timeout: 5000 }).then(() => true, () => false);
  let zA = null; for (let i = 0; i < 25 && !(zA && zA.thanks_sent_at); i++) { zA = await api(admin, 'getCandidate', { id: adham.id }); if (!zA.thanks_sent_at) await new Promise(r => setTimeout(r, 200)); }
  ok(zA.thanks_by === 'Zara Iqbal' && zA.thanks_co === 'LINK' && !zA.brand && zA.company === 'JUSS' && (await rtp.innerText('.sheet .trow[data-tr="' + adham.id + '"] .co')) === 'JUSS' && zToast,
    'Aatif (Angad, 29 Oct): Fiza taps LINK on Adham (JUSS booker) → that thank-you goes as LINK (saved: sent by Fiza, as LINK), the toast says "Sent as LINK this once · Adham still joins JUSS", his row stays JUSS');
  ok(/welcome-juss\.html/.test(zA.welcome_url) && (await post('/api', { action: 'welcomeInfo', t: zA.welcome_url.match(/[?&]t=(\w+)/)[1] })).data.company === 'JUSS' &&
    (await api(admin, 'onboardPreview', { id: adham.id })).co === 'JUSS',
    '…and nothing after follows it: his welcome page and welcome email stay JUSS, his booker\'s company');
  const oldTap = await post('/api', { action: 'setBrand', token: zaraT, id: adham.id, co: 'LINK' });
  ok(oldTap.ok && !(await api(admin, 'getCandidate', { id: adham.id })).brand, 'a phone still on the old app (it saves the tap as "the company they join"): accepted, changes nothing');
  // Everyone else (Angad, the booker): one button as before, the company he joins
  await ap.goto(APP + 'index.html?c=' + adham.id); await ap.waitForSelector('#wacard a.btn[data-kind=offer]');
  const aDy = decodeURIComponent((await ap.getAttribute('#wacard a.btn[data-kind=offer]', 'href')).split(/\?text=|[?&]body=/)[1] || '');
  ok(!(await ap.$('.cobig')) && /JUSS Marketing BA Academy/.test(aDy) && /, JUSS Marketing$/.test(aDy) && !(await ap.$('#joinco')),
    'everyone else (Angad, the booker): one Send button as before, as the company he joins (JUSS), and no "Joining LINK" line on his page');
  // Candidate page: 🎉 Day 1 details as two buttons, LINK and JUSS
  const zcb = async co => decodeURIComponent((await rtp.getAttribute('#wacard .cobig[data-kind=offer][data-co=' + co + ']', 'href')).split(/\?text=|[?&]body=/)[1] || '').replace(/\*/g, '');
  await rtp.goto(APP + 'index.html?c=' + adham.id); await rtp.waitForSelector('#wacard .cobig[data-kind=offer][data-co=JUSS]');
  const dLink = await zcb('LINK'), dJuss = await zcb('JUSS');
  fs.writeFileSync(`${SHOTS}/msg-academy-fiza-link.txt`, dLink);
  ok(/LINK Marketing BA Academy/.test(dLink) && /welcome-link\.html/.test(dLink) && /forms\.office\.com/.test(dLink) && dLink.indexOf('f4pkh222') >= 0 && /– Zara, LINK Marketing$/.test(dLink) &&
    /JUSS Marketing BA Academy/.test(dJuss) && /welcome-juss\.html/.test(dJuss) && !/forms\.office\.com/.test(dJuss) && dJuss.indexOf('zeP4MjS2hMJzB9V9A') >= 0 && /– Zara, JUSS Marketing$/.test(dJuss) &&
    (await rtp.$$eval('#wacard .cobig[data-kind=offer]', e => e.map(x => x.querySelector('b').textContent + (x.classList.contains('alt') ? '(plain)' : '')))).join() === 'JUSS,LINK(plain)' &&
    /Just this one as/.test(await rtp.innerText('#wacard .cobig.alt')),
    'candidate page: "🎉 Day 1 details": JUSS first (the company he joins), "Just this one as LINK" plain; LINK = LINK wording, welcome page, pre-coaching, Maps pin; JUSS = the JUSS versions; signed by Fiza');
  ok(/^sms:/.test(await rtp.getAttribute('#wacard .cobig[data-kind=offer][data-co=LINK]', 'href')) && /^sms:/.test(await rtp.getAttribute('#wacard .cobig[data-kind=offer][data-co=JUSS]', 'href')) &&
    /by text/.test(await rtp.innerText('#wacard .cobig[data-kind=offer][data-co=JUSS]')),
    'Adham isn\'t on WhatsApp: both buttons text him');
  await rtp.click('#wacard .altsend button[data-chan=whatsapp]'); await rtp.waitForSelector('#wacard .cobig[data-kind=offer][data-via=whatsapp]');
  ok(/^https:\/\/wa\.me\//.test(await rtp.getAttribute('#wacard .cobig[data-kind=offer][data-co=JUSS]', 'href')), '"💬 WhatsApp" under them → the LINK / JUSS buttons switch to WhatsApp');
  await rtp.locator('#wacard').screenshot({ path: SHOTS + '/37-link-juss-buttons.png' });
  await rtp.$eval('#wacard .cobig[data-kind=offer][data-co=JUSS]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  for (let i = 0; i < 25 && zA.offer_by !== 'Zara Iqbal'; i++) { zA = await api(admin, 'getCandidate', { id: adham.id }); if (zA.offer_by !== 'Zara Iqbal') await new Promise(r => setTimeout(r, 200)); }
  ok(!zA.brand && /welcome-juss\.html/.test(zA.welcome_url), 'one tap on JUSS (his own) → sent as JUSS, JUSS welcome page');
  // Who sent the Day 1 details, when, how, as which company
  ok(zA.offer_by === 'Zara Iqbal' && zA.offer_via === 'whatsapp' && zA.offer_co === 'JUSS' && /^2026-10-\d\d \d\d:\d\d/.test(zA.offer_sent_at) && zA.thanks_co === 'LINK' && /^(whatsapp|sms)$/.test(zA.thanks_via),
    'saved: Day 1 details sent by Fiza at ' + zA.offer_sent_at.slice(11, 16) + ', by WhatsApp, as JUSS (and her thank-you: as LINK, by ' + zA.thanks_via + ')');
  await rtp.waitForFunction(() => /Zara Iqbal/.test((document.querySelector('#wacard [data-sent=offer]') || {}).textContent || ''));
  const sentRe = /Zara Iqbal · \w{3} \d+ \w{3} \d\d:\d\d · JUSS · WhatsApp/;
  ok(sentRe.test(await rtp.innerText('#wacard [data-sent=offer]')) && /Day 1 details sent by Zara Iqbal/.test(await rtp.innerText('#d1sent')) && sentRe.test(await rtp.innerText('#d1sent')),
    'straight away on her phone: "✓ Sent by Zara Iqbal · ' + (await rtp.innerText('#wacard [data-sent=offer]')).split(' · ').slice(1).join(' · ') + '" under the buttons, and at the top of their page');
  const zList = await rtp.innerText('#out .sentlist');
  ok(/Messages sent/i.test(zList) && /Thank-you\s+Zara Iqbal · .* · LINK/.test(zList) && /BA Academy Day 1 details\s+Zara Iqbal · .* · JUSS · WhatsApp/.test(zList),
    'Outcome section: "📨 Messages sent": thank-you and Day 1 details, each with who, when, company, how');
  await rtp.locator('#out .sentlist').screenshot({ path: SHOTS + '/38-messages-sent.png' });
  const zBk = await loginApi('fiza@example.com');
  const bkTry = await post('/api', { action: 'setBrand', token: zBk, id: jasId, co: 'JUSS' }), bkThanks = await post('/api', { action: 'markSent', token: zBk, id: jasId, kind: 'thanks' });
  ok(!bkTry.ok && /recruitment team/.test(bkTry.error) && !bkThanks.ok && /Jess Grace, Rubal Oshan or Zara Iqbal/.test(bkThanks.error),
    'bookers can\'t choose the company or send thank-yous (the server checks): "' + bkThanks.error + '"');
  await rtc.close();

  // ── Daily 18:00 round-up for every booker (runs from the 5-minute keep-warm, no extra trigger) ──
  await setTime('2026-10-12T17:55:00+01:00');
  let before18 = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === before18, 'no round-up before 18:00');
  await setTime('2026-10-12T18:05:00+01:00');
  await post('/dev/run', { fn: 'keepWarm' });
  const digests = (await getJson('/dev/pushes')).slice(before18);
  const dFiza = digests.find(p => p.body.include_aliases.external_id.includes(fiza.id));
  ok(dFiza && /^📊 Today: \d+ attended · \d+ evaluations?/.test(dFiza.body.headings.en) && /Week: \d+\/5 net attended/.test(dFiza.body.contents.en),
    '18:00 round-up → Fiza: "' + (dFiza ? dFiza.body.headings.en + ' | ' + dFiza.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"');

  ok(!digests.some(p => p.body.include_aliases.external_id.includes(jessId)), 'no round-up for someone with no appointments (no spam)');
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === before18 + digests.length, 'sent once a day only (the next run 5 minutes later sends nothing)');
  // Friday 15:00: week roundup to each booker + team roundup to admins (instead of the 18:00 round-up)
  await setTime('2026-10-16T14:55:00+01:00');
  const beforeFri = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === beforeFri, 'Friday: nothing before 15:00');
  await setTime('2026-10-16T15:05:00+01:00');
  await post('/dev/run', { fn: 'keepWarm' });
  const fri = (await getJson('/dev/pushes')).slice(beforeFri);
  const rFiza = fri.find(p => p.body.include_aliases.external_id.includes(fiza.id));
  ok(rFiza && /^🏁 Week roundup: \d+ appointments? · \d+ booked$/.test(rFiza.body.headings.en) && /✅ Booked: /.test(rFiza.body.contents.en) && /Day 1 text/.test(rFiza.body.contents.en),
    'Friday 15:00 → Fiza: "' + (rFiza ? rFiza.body.headings.en + ' | ' + rFiza.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"');
  const rTeam = fri.find(p => p.body.include_aliases.external_id.includes(angadId) && /^📋 Team week/.test(p.body.headings.en));
  ok(rTeam && /Fiza Iqbal: \d+ attended/.test(rTeam.body.contents.en) && /Day 1 texts sent \d+\/\d+/.test(rTeam.body.contents.en),
    'Friday 15:00 → admins get the team roundup: "' + (rTeam ? rTeam.body.headings.en + ' | ' + rTeam.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"');
  ok(rTeam && /Tap to chase them in one go/.test(rTeam.body.contents.en) && /\?c=chase$/.test(rTeam.body.web_url), 'the team roundup opens the Chase tab when tapped');
  ok(rFiza && /\?c=chase$/.test(rFiza.body.web_url), "each booker's roundup opens their own Chase tab");

  // ── Chase tab, week by week: each week shows only its own people at risk (Angad, 11 Nov: nothing is carried forward), one tap nudges every booker ──
  const BL = ['stale', 'log', 'callback'];
  const weOfE = ymd => { const d = new Date(ymd + 'T12:00:00Z'), w = d.getUTCDay(); return new Date(d.getTime() + (w ? 7 - w : 0) * 86400000).toISOString().slice(0, 10); };
  // (a missed or unticked Day 1 belongs to that Day 1's week)
  const chaseWk = c => { if (c.leak === 'noshow' || c.leak === 'tick') return weOfE(c.academy_date); const cb = String(c.callback_at || '').slice(0, 10); return weOfE(cb > c.attended_date ? cb : c.attended_date); };
  const badgeOf = (all, carry) => carry && all > carry ? (all - carry) + '+' + carry : String(all);
  const pipeR = await api(admin, 'chaseList', {}), pipe = pipeR.items, cw = pipeR.weekEnding;
  const thisP = pipe.filter(c => chaseWk(c) === cw), nowP = thisP, carryP = [];  // the Chase tab and its number: this week's people only
  const toChase = [...new Set(nowP.filter(c => c.booker_id).map(c => c.booker_id))];
  const fizaLog = thisP.filter(c => c.booker_id === fiza.id && c.leak === 'log').map(c => c.first_name);
  ok(cw === '2026-10-18' && toChase.includes(fiza.id) && fizaLog.length > 0 && !pipe.some(c => c.id === ishita.id) && pipe.some(c => c.leak === 'callback' && c.outcome === 'No answer') && pipe.every(c => BL.includes(c.leak)),
    'Friday 15:00, week ending 18 Oct: ' + thisP.length + ' this week, across ' + toChase.length + ' bookers: ' + nowP.map(c => c.first_name + ' (' + c.leak + ')').join(', ') + '. "No answer" stays on until it\'s resolved; rejected Ishita isn\'t chased');
  ok(!pipe.some(c => c.outcome === 'Academy booked'), 'Day 1 people still to come (Day 1 text, not confirmed) are on the Day 1 tab, not Chase');
  await ap.goto(APP + 'index.html?c=chase');
  await ap.waitForSelector('#nudgeAll');
  ok(await ap.textContent('#abTitle') === 'Chase' && await ap.$('.tabbar button.on[data-tab=chase]') &&
    JSON.stringify(await ap.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) === '["today","book","chase","academy","all","pay"]',
    'admin tab bar: Today · Chase · Day 1 · All · Appts Attended · Team, and the alert lands on Chase');
  ok(await ap.textContent('.tabbar button[data-tab=chase] .tbadge') === badgeOf(nowP.length, carryP.length) && new RegExp('^' + thisP.length + ' (person|people) to chase this week').test(await ap.innerText('.card .display')) &&
    /This week · ending/i.test(await ap.innerText('.seg-nav')),
    'Chase opens on this week (ending 18 Oct): ' + thisP.length + ' to chase this week, badge "' + badgeOf(nowP.length, carryP.length) + '" (badge and headline agree)');
  await ap.click('#cprev');
  await ap.waitForFunction(() => /^Week ending/i.test(document.querySelector('.seg-nav .lbl span').innerText));
  const prevHead = await ap.innerText('.card .display');
  ok(/still open|All closed out/.test(prevHead) && !(await ap.$('details.carry')), '‹ goes back a week (ending 11 Oct): "' + prevHead + '", that week on its own');
  await ap.click('#cnext');
  await ap.waitForFunction(() => /^This week/i.test(document.querySelector('.seg-nav .lbl span').innerText));
  await ap.waitForSelector('#nudgeAll');
  ok(await ap.$eval('#cnext', b => b.disabled), '› brings it back to this week (and stops there: no call-backs booked for later weeks yet)');
  ok((await ap.$$('[data-nudge]')).length === toChase.length && new RegExp('across ' + toChase.length + ' bookers?').test(await ap.innerText('#page')),
    'one card per booker with someone to chase (' + toChase.length + ')');
  const fizaRow = await ap.$eval('[data-nudge="' + fiza.id + '"]', b => b.closest('.trow').innerText);
  ok(fizaLog.every(n => new RegExp('Log the call: .*' + n).test(fizaRow)), 'each card says exactly who: "' + fizaRow.replace(/\n/g, ' | ') + '"');
  ok(!(await ap.$('.card.needs')), 'no "Needs you" box when the admins have nothing outstanding themselves');
  const grp = decodeURIComponent((await ap.getAttribute('#waGroup', 'href')).replace('https://wa.me/?text=', ''));
  ok(/^⏰ \*Pipeline check: week ending [^*]+\*/.test(grp) && /Outcomes due Fri 18:00/.test(grp) && new RegExp('\\*Fiza\\*\\n📞 Log the call: ' + fizaLog[0]).test(grp) && /Sort them now 👉 http/.test(grp),
    "Post to team WhatsApp: the week's list by booker in one message, ready for the bookers' group");
  // Like the All tab's (Angad, 23 Oct): the week's chase list as a PDF, a table per booker
  ok((await ap.textContent('#chasePdf')).trim() === '📄 Chase w/e Sun 18 Oct (PDF)', 'Chase (admins): "📄 Chase w/e Sun 18 Oct (PDF)" for the week on screen');
  await ap.click('#chasePdf'); await ap.waitForSelector('.pdfprev #pdfgo');
  const cTitle = await ap.textContent('.pdfprev .display');
  const [cdl] = await Promise.all([ap.waitForEvent('download'), ap.click('#pdfgo')]);
  await ap.waitForFunction(() => !document.querySelector('.pdfprev'));
  const cPath = `${SHOTS}/25-chase.pdf`; await cdl.saveAs(cPath);
  const cRaw = fs.readFileSync(cPath, 'latin1'), cHas = s => cRaw.includes('(' + s.replace(/[\\()]/g, '\\$&') + ') Tj');
  const fizaRows = nowP.filter(c => c.booker_id === fiza.id);
  ok(cTitle === 'Chase w-e 18.10.2026' && cdl.suggestedFilename() === 'Chase w-e 18.10.2026.pdf' && /\/Title \(Chase w-e 18\.10\.2026\)/.test(cRaw) &&
    cHas('Chase · week ending Sunday 18 October 2026') && cHas('Fiza Iqbal') && cHas('To chase') && cHas('Last call') &&
    nowP.every(c => cRaw.includes(c.full_name)) && fizaRows.filter(c => c.leak === 'log').every(c => cRaw.includes(c.full_name)) && /\((Carried: )?Log the call( LATE)?\) Tj/.test(cRaw),
    '📄 → "Chase w-e 18.10.2026.pdf": all ' + nowP.length + ' to chase that week, a table per booker, what each needs and their last call');
  await shot(ap, '25-chase-admin', true);
  await ap.click('[data-nudge="' + fiza.id + '"] >> xpath=.. >> .nm'); await ap.waitForSelector('text=Call outcome');
  ok(true, 'tapping a name opens that candidate');
  await ap.goBack(); await ap.waitForSelector('#nudgeAll');
  const beforeChase = (await getJson('/dev/pushes')).length;
  await ap.click('#nudgeAll');
  await ap.waitForSelector('#cres .flag');
  const chased = (await getJson('/dev/pushes')).slice(beforeChase);
  const cFiza = chased.find(p => p.body.include_aliases.external_id.includes(fiza.id));
  ok(chased.length === toChase.length && toChase.every(id => chased.some(p => p.body.include_aliases.external_id.includes(id))) &&
    cFiza && /^⏰ Angad: \d+ (person|people) to chase$/.test(cFiza.body.headings.en) && new RegExp('📞 Log the call: ' + fizaLog[0] + '.*\\((by Fri 18:00|\\d+ LATE)\\)').test(cFiza.body.contents.en) && /\?c=chase$/.test(cFiza.body.web_url),
    'Nudge all → each booker gets their own list: "' + (cFiza ? cFiza.body.headings.en + ' | ' + cFiza.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"');
  ok(/Nudged: .*Fiza/.test(await ap.innerText('#cres')), 'the screen confirms who was nudged');
  await ap.click('#nudgeAll');
  await ap.waitForFunction(() => /Already nudged/.test(document.getElementById('cres').innerText));
  ok((await getJson('/dev/pushes')).length === beforeChase + chased.length, 'tapping again within 30 minutes doesn\'t spam them');
  const fizaTok = await loginApi('fiza@example.com');
  let notAdmin = null; try { await api(fizaTok, 'chaseOutcomes', {}); } catch (e) { notAdmin = e.message; }
  ok(/Admin only/.test(notAdmin), 'bookers can\'t nudge each other (admins only)');
  // The booker taps the nudge → Mine, "Do now": their own people to chase, this week and carried over, buttons right there
  // (Angad, 29 Oct: no Chase tab for bookers, it only repeated it)
  const fc = await browser.newContext(PHONE);
  const fcp = await fc.newPage();
  await loginUi(fcp, 'fiza@example.com', APP + 'index.html?c=chase');
  await fcp.waitForSelector('.drow');
  const fizaPipe = (await api(fizaTok, 'chaseList', {})).items;
  const fNow = fizaPipe.filter(c => chaseWk(c) <= cw), fThis = fNow.filter(c => chaseWk(c) === cw), fCarry = fNow.filter(c => chaseWk(c) < cw);
  ok(fizaPipe.length && fizaPipe.every(c => c.booker_id === fiza.id && BL.includes(c.leak)), 'a booker\'s Chase list is their own people only');
  await fcp.waitForFunction(n => new RegExp('📞 Do now · ' + n + '\\b', 'i').test(document.getElementById('page').innerText), fNow.length, { timeout: 15000 });
  const fTabs = await fcp.$$eval('.tabbar button span', b => b.map(x => x.textContent.trim()));
  ok(await fcp.$('.tabbar button.on[data-tab=mine]') && JSON.stringify(await fcp.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) === '["mine","book","academy","avail","pay"]' &&
    fTabs.join(' · ') === 'Mine · Book Appts · New starts · NS Availability · Appts Attended' &&  // Book Appts: their own bookings (17 Dec 2026) await fcp.textContent('.tabbar button[data-tab=mine] .tbadge') === String(fNow.length),
    'Fiza taps it → Mine, "📞 Do now · ' + fNow.length + '" (this week ' + fThis.length + ' + carried over ' + fCarry.length + '); tabs: ' + fTabs.join(' · '));
  ok(await fcp.$('.drow [data-out]') && await fcp.$('.drow .dic[href^="tel:"]'), 'each with 📞 and Outcome / Update right on the row');
  ok(!(await fcp.$('#chasePdf')), 'no Chase PDF for a booker (admins only, like the All tab\'s)');
  await shot(fcp, '26-chase-booker', true);
  await fcp.click('.drow [data-out]'); await fcp.waitForSelector('.sheet #sosave');
  ok(/Log the call · /i.test(await fcp.innerText('.sheet')), 'Outcome opens straight from Do now (even for last week\'s appointments)');
  // Their own starters: the New starts tab (Day 1 week by week, no back arrow)
  await fcp.click('#socancel');
  await fcp.click('.tabbar button[data-tab=academy]'); await fcp.waitForSelector('#d1prev');
  ok((await fcp.textContent('#abTitle')) === 'New starts' && (await fcp.$eval('#abBack', b => b.hidden)) && !/Adham/.test(await fcp.innerText('#page')) && !(await fcp.$('#goAvail')),
    'New starts: their own starters, week by week (title "New starts", no back arrow, nobody else\'s)');
  await fc.close();
  const reLog = () => getJson('/dev/sheet?name=Log').then(rows => rows.filter(r => r[2] === 'reassign' && r[3] === ali.id).length);
  const reBefore = await reLog();
  const rsame = await api(admin, 'reassignBooker', { id: ali.id, booker_id: fiza.id });
  ok(reBefore > 0 && rsame.booker_id === fiza.id && await reLog() === reBefore, 'saving the same booker again changes nothing (no duplicate Log lines)');
  await setTime('2026-10-16T18:05:00+01:00');
  const before1805 = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === before1805, 'no extra 18:00 message on Friday');

  // ── 7. Sunday close → logged but LATE; pay ──
  await setTime('2026-10-18T15:00:00+01:00');
  const late = await api(fizaTok, 'saveOutcome', { id: ali.id, outcome: 'No answer', outcome_notes: '' });
  ok(late.outcome_late === 'TRUE', 'outcome logged on Sunday accepted but flagged LATE');
  const pay = await api(admin, 'payReport', { weekEnding: '2026-10-18' });
  ok(pay.deadline === '2026-10-16 18:00' && (await api(admin, 'me', {})).deadlineLabel === 'Fri 18:00', 'outcome deadline = Friday 18:00 (matches "by Friday 6PM" in the thank-you WhatsApp)');
  const prow = n => pay.rows.find(r => r.name === n);
  ok(prow('Fiza Iqbal').net === 3 && prow('Fiza Iqbal').late === 1, 'incentive: Fiza net 3, 1 late');
  ok(prow('Mo Aden').net === 0, 'incentive: Mo net 0 (Tier 4 excluded; Seven + Late Arrival not rated by presenter)');
  ok(prow('Abdullahi Ahmed').net === 1, 'incentive: Abdullahi net 1 (Jagpreet repeat + removed)');
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button');
  await ap.click('.tabbar button[data-tab=pay]'); await ap.waitForSelector('.payrow');
  await shot(ap, '14-admin-pay', true);
  // Every PDF button shows the PDF first (a preview, page by page), then "📤 Share / Save" hands it over (a download here)
  const pdfDl = async (page, sel) => {
    await page.click(sel); await page.waitForSelector('.pdfprev #pdfgo');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#pdfgo')]);
    await page.waitForFunction(() => !document.querySelector('.pdfprev'));
    return d;
  };
  // Admins: the week's incentive as one grid (like Angad's old sheet): a row per BA, how many attended each day Mon-Fri,
  // the total and the non-qualifiers, "Appointments Attended" along the bottom
  await ap.click('#payPdf'); await ap.waitForSelector('.pdfprev .pdfpages canvas');
  const prevInfo = await ap.evaluate(() => {
    const cvs = [...document.querySelectorAll('.pdfprev .pdfpages canvas')], g = cvs[0].getContext('2d'), px = g.getImageData(0, 0, cvs[0].width, cvs[0].height).data;
    let ink = 0, green = 0;
    for (let i = 0; i < px.length; i += 4) { if (px[i] < 200 || px[i + 1] < 200 || px[i + 2] < 200) ink++; if (Math.abs(px[i] - 120) < 6 && Math.abs(px[i + 1] - 168) < 6 && Math.abs(px[i + 2] - 92) < 6) green++; }
    return { pages: cvs.length, label: document.querySelector('.pdfprev .label').textContent, title: document.querySelector('.pdfprev .display').textContent, ink: ink / (px.length / 4), green: green };
  });
  ok(prevInfo.pages === 1 && /Preview · 1 page/.test(prevInfo.label) && prevInfo.title === 'Appointments Total w-e 18.10.2026' && prevInfo.ink > 0.02 && prevInfo.green > 50,
    '📄 opens a preview first: the PDF on screen ("' + prevInfo.title + '", ' + prevInfo.label + ', drawn with its grid and the green total: ink ' + prevInfo.ink.toFixed(3) + ', green ' + prevInfo.green + 'px), then 📤 Share / Save');
  await shot(ap, '14d-pdf-preview');
  await ap.click('#pdfx'); await ap.waitForFunction(() => !document.querySelector('.pdfprev'));
  const ipd = await pdfDl(ap, '#payPdf');
  const ipPath = `${SHOTS}/14c-incentive.pdf`; await ipd.saveAs(ipPath);
  const ipRaw = fs.readFileSync(ipPath, 'latin1');
  // Attended = rated in the room, or a non-qualifier (often not rated); the non qualifiers = those that don't count (as on the poster)
  const inR = c => c.in_room === true || c.in_room === 'TRUE', cnt = c => inR(c) || !!c.non_qual, wkDays = ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16'];
  const attW = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items.filter(c => cnt(c) && wkDays.includes(c.attended_date));
  const big = n => new RegExp('BT /F2 12 Tf [\\d.]+ [\\d.]+ Td \\(' + n + '\\) Tj').test(ipRaw);
  const attN = attW.filter(c => !c.pay_reason);  // attended = minus the non-qualifiers, as on the poster (Angad, 26 Oct)
  const hitN = pay.rows.filter(r => r.net >= pay.target).length, greensP = (ipRaw.match(/0\.47 0\.66 0\.36 rg/g) || []).length;
  ok(ipd.suggestedFilename() === 'Appointments Total w-e 18.10.2026.pdf' && /\/Title \(Appointments Total w-e 18\.10\.2026\)/.test(ipRaw) && /Appointments total · week ending Sunday 18 October 2026/.test(ipRaw) &&
    /📄 Appointments total w\/e /.test(await ap.textContent('#payPdf')) &&
    ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', '12/10/2026', '16/10/2026', 'APPTS', 'QUALIFIERS', 'Appointments Attended'].every(t => ipRaw.includes('(' + t + ') Tj')) &&
    pay.rows.every(r => ipRaw.includes('(' + r.name + ') Tj')) && big(attN.length) && wkDays.every(x => big(attN.filter(c => c.attended_date === x).length)) &&
    new RegExp('0\\.83 0\\.18 0\\.16 rg BT /F2 12 Tf [\\d.]+ [\\d.]+ Td \\(' + attW.filter(c => c.pay_reason).length + '\\) Tj').test(ipRaw) && greensP === hitN + 1 &&
    !/\(\d+\. /.test(ipRaw) && !/\(No: /.test(ipRaw),
    '📄 "Appointments total" PDF ("Appointments Total w-e 18.10.2026.pdf") is one grid like the old sheet: every BA, Mon-Fri with dates, ' + attN.length + ' appointments attended (' + attW.length + ' came in, non-qualifiers left out; each day adds up), ' +
    attW.filter(c => c.pay_reason).length + ' non-qualifiers in red, ' + hitN + ' hit the incentive (green); no per-person detail');
  const nqWhy = /\(Non qualifiers: ([^)]*)\) Tj/.exec(ipRaw);
  ok(nqWhy && /\d+ not eligible/.test(nqWhy[1]) && /\d+ repeat/.test(nqWhy[1]), 'under the grid, what the non qualifiers are: "Non qualifiers: ' + (nqWhy ? nqWhy[1] : '?') + '"');
  const daySizes = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'].map(d => Number((new RegExp('BT /F2 ([\\d.]+) Tf [\\d.]+ [\\d.]+ Td \\(' + d + '\\) Tj').exec(ipRaw) || [])[1]));
  ok(daySizes[0] >= 6.5 && daySizes[0] < 8 && daySizes.every(z => z === daySizes[0]), 'the day names all fit their columns at one size (' + daySizes[0] + 'pt): WEDNESDAY no longer runs into THURSDAY');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', ipPath, `${SHOTS}/14c-incentive`]); } catch (e) { /* no renderer here */ }
  ok(await ap.$eval('.tabbar button[data-tab=pay]', b => b.textContent.trim()) === 'Appts Attended' && await ap.textContent('#abTitle') === 'Appts Attended' &&
    !/\bpay\b/i.test(await ap.$eval('#page', e => e.innerText)), 'the tab and its page say "Appts Attended" (was Incentive), never "Pay"');
  ok(!pay.rows.some(r => /Angad|Jess|Satpal|Rubal/.test(r.name)) && !(await ap.$$eval('.payrow .name', e => e.map(x => x.textContent))).some(n => /Angad|Jess|Satpal|Rubal/.test(n)),
    'incentive board: bookers only, no admins on it');
  const presTxt = await ap.innerText('#page');
  const nathanRow = await ap.innerText('.pres-row:has-text("Nathan Smith")');
  ok(/🎤 Presenters this week/i.test(presTxt) && /\d+ in the room/.test(nathanRow) && /\d+ evaluated/.test(nathanRow) && /\d+ booked/.test(nathanRow) && /\d+ started/.test(nathanRow),
    'admins: "🎤 Presenters this week": each presenter\'s room → evaluated → booked → started (Nathan: ' + nathanRow.replace(/\n/g, ' · ') + ')');
  await ap.locator('.pres-row').first().scrollIntoViewIfNeeded(); await shot(ap, '14b-presenters');

  // ── Bulletins: one tap for admins, same numbers as Pay ──
  const toMonday = async () => {
    await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily');
    for (let i = 0; i < 6; i++) await ap.click('#dprev');
    await ap.waitForFunction(() => document.querySelectorAll('.hero .kpi b').length === 5 && /Monday/.test(document.querySelector('.hero').innerText));
  };
  const bInfo = async () => JSON.parse(await ap.getAttribute('#bimg', 'data-info'));
  const infoIs = (re) => ap.waitForFunction(r => { const i = document.getElementById('bimg'); return i && new RegExp(r).test(i.dataset.info || ''); }, re, { timeout: 15000 });
  // The office's appointments aren't on a bulletin at all (Angad, 19 Nov: "the office appointments should go off the bulletin
  // that we post daily and weekly"; 20 Nov: "office stats should not appear as well… Daily, weekly, and half weekly bulletins").
  // Fiza is an office booker in the app's settings (OFFICE_BOOKERS), like the admins and Megan. So first the posters as they
  // really are: her 3 on Monday aren't in "attended", and she's on none of the three by name.
  await toMonday();
  ok(!(await ap.$('#bullMid')), 'Today on a Monday: "Today\'s bulletin" and "Week top 5" (the midweek button is for Wednesday and Thursday)');
  await ap.click('#bullDaily'); await infoIs('"kind":"daily"');
  const offDay = await bInfo(), offNote = await ap.innerText('#bnotes').catch(() => '');
  const monCnt = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items.filter(c => c.attended_date === '2026-10-12' && (c.in_room === true || c.in_room === 'TRUE' || c.non_qual));
  const offMon = monCnt.filter(c => !c.pay_reason), fizaMon = offMon.filter(c => c.booker_name === 'Fiza Iqbal'), offN = offMon.filter(c => c.office).length, offNq = monCnt.filter(c => c.pay_reason && c.office).length;
  ok((await ap.$$eval('#bkind button', b => b.map(x => x.textContent))).join(' | ') === '📊 Daily | 📈 Midweek | 🏆 Week top 5', 'the bulletin screen has three: 📊 Daily | 📈 Midweek | 🏆 Week top 5');
  await ap.click('#bkind button[data-k=weekly]'); await infoIs('"kind":"weekly"');
  const offWeek = await bInfo();
  await ap.click('#bkind button[data-k=midweek]'); await infoIs('"kind":"midweek"');
  const offMid = await bInfo(), namesOffice = i => i.rows.some(r => /Fiza|Office/.test(r));
  ok(fizaMon.length >= 2 && fizaMon.every(c => c.office) && offN >= fizaMon.length && offDay.attended === offMon.length - offN && offDay.office.attended === offN && offDay.office.nonQual === offNq &&
    offDay.nonQual === monCnt.filter(c => c.pay_reason && !c.office).length && offWeek.office.attended >= offN && offMid.office.attended >= offN && !namesOffice(offDay) && !namesOffice(offWeek) && !namesOffice(offMid) &&
    offNote.includes('🏢 Not on the bulletin: the office\'s ' + offN + ' attended' + (offNq ? ' and ' + offNq + ' non-qualifier' + (offNq === 1 ? '' : 's') : '') + ' today. Today and Appts Attended still count them.'),
    'the office is off the bulletins (Angad, 19 + 20 Nov): Fiza, an office booker, has ' + fizaMon.length + ' on Monday: none of the office\'s ' + offN + ' is in "attended" (' + offDay.attended + ' of the ' + offMon.length +
    ' who came), and she\'s not on Top performers (' + (offDay.rows.join(' · ') || 'nobody') + '), Week top 5 (' + (offWeek.rows.join(' · ') || 'nobody') + ') or the midweek (' + (offMid.rows.join(' · ') || 'nobody') + '); the screen says "' + offNote.replace(/\n/g, ' / ') + '"');
  await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
  // The rest of this section runs with Fiza as a field booker (the office list without her), so the names, medals and (BAR)
  // tags are tested on someone who is named. Put back, with a fresh app, before the numbers are checked everywhere.
  const officeWas = (await post('/dev/eval', { js: 'JSON.stringify(CONFIG.OFFICE_BOOKERS)' })).out;
  // (the phone's saved copy of the weeks is cleared from a page where the app isn't running, so nothing saves it again)
  const freshApp = async () => { await ap.goto(APP + 'config.js'); await ap.evaluate(() => localStorage.removeItem('lr_cache')); await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=today]'); };
  await post('/dev/eval', { js: "CONFIG.OFFICE_BOOKERS = ['Christie Zammit']; 'ok'" });
  await freshApp();
  await toMonday();
  const monHero = await ap.$$eval('.hero .kpi', k => k.map(x => Number(x.querySelector('b').dataset.n)));
  await ap.click('#bullDaily');
  await infoIs('"kind":"daily".*Fiza');
  const monAll = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items.filter(c => c.attended_date === '2026-10-12');
  const monday = monAll.filter(c => c.in_room === true || c.in_room === 'TRUE' || c.non_qual);
  let bi = await bInfo();
  const fld = c => !c.office, offNow = monday.filter(c => c.office);  // with Fiza a field booker: the office is the admins only
  ok(bi.kind === 'daily' && bi.attended > offDay.attended && bi.attended === monday.filter(c => !c.pay_reason && fld(c)).length && bi.nonQual === monday.filter(c => c.pay_reason && fld(c)).length && bi.nonQual > 0 &&
    bi.office.attended === offNow.filter(c => !c.pay_reason).length && bi.office.nonQual === offNow.filter(c => c.pay_reason).length,
    'daily bulletin: ' + bi.attended + ' attended (' + monday.length + ' came in, minus the non-qualifiers and the office\'s ' + offNow.length + '), ' + bi.nonQual + ' non-qualifiers (same rules as the incentive); with Fiza a field booker her ' +
    fizaMon.length + ' are in it (' + offDay.attended + ' → ' + bi.attended + ')');
  // The headline adds up (Angad, 26 Oct): Today's Checked in = attended + non-qualifiers + not rated yet.
  // Top performers = bookers on 2+ only (Angad, 27 Oct: "anyone that gets one appointment in should not be on the bulletin").
  const rowSum = rows => rows.reduce((t, r) => t + Number(/ (\d+)(?: BAR)?$/.exec(r)[1]), 0);
  const monNet = {}; monday.filter(c => !c.pay_reason && c.booker_name && !c.office).forEach(c => { const k = c.booker_id || c.booker_name; monNet[k] = (monNet[k] || 0) + 1; });
  const mon2 = Object.values(monNet).filter(n => n >= 2);
  ok(rowSum(bi.rows) === mon2.reduce((t, n) => t + n, 0) && bi.rows.every(r => Number(/ (\d+)(?: BAR)?$/.exec(r)[1]) >= 2) && monHero[1] === bi.nonQual + bi.office.nonQual &&
    monHero[0] === bi.attended + bi.nonQual + bi.office.attended + bi.office.nonQual + (monAll.length - monday.length),
    'it adds up: Today\'s Checked in ' + monHero[0] + ' = the poster\'s ' + bi.attended + ' attended + ' + bi.nonQual + ' non-qual + the office\'s ' + bi.office.attended + ' + ' + bi.office.nonQual + ' (Today\'s Non-qual ' + monHero[1] + ' = both) + ' +
    (monAll.length - monday.length) + ' not rated; top performers = the ' + mon2.length + ' bookers on 2+ (' + rowSum(bi.rows) + ' of the ' + bi.attended + ')');
  // A busy day like 26 Oct (13 bookers, 23 attended; Fiza's 2 were Angad's). Two is a bell, three is a gong (Angad, 27 Oct):
  // only bookers on 2+ are on the bulletin at all. Nobody on 1, no "1 each" line, no "no booker yet" line.
  const busy = await ap.evaluate(() => {
    const mk = a => a.map(x => ({ key: x[0], name: x[0], n: x[1], bars: 0, bar: x[0] === 'Tia' }));
    const L = mk([['Hasini', 5], ['Mamadou', 5], ['Angad', 3], ['Samuel', 2], ['Martin', 1], ['Nathan', 1], ['Priya', 1], ['Rubal', 1], ['Sam', 1], ['Tia', 1], ['Usman', 1], ['Zara', 1]]);
    const M = mk([['A1', 2], ['B2', 2], ['C3', 2], ['D4', 2], ['E5', 2], ['F6', 2], ['G7', 2], ['H8', 2], ['Tia', 2], ['X', 1], ['Y', 1], ['Z', 1]]);
    const sum = r => r.reduce((t, x) => t + x.n, 0), txt = r => r.map(x => x.medal + ' ' + x.name + ' ' + x.n);
    const a = JLBulletin.dailyRows(L), c = JLBulletin.dailyRows(L.slice(4)), d = JLBulletin.dailyRows(M);
    return { a: txt(a), sa: sum(a), c: txt(c), d: txt(d), sd: sum(d), icons: a.map(x => x.icons[0]), w: JLBulletin.weeklyRows(L, 5).map(x => x.name) };
  });
  ok(busy.sa === 15 && JSON.stringify(busy.a) === JSON.stringify(['🥇 Hasini 5', '🥇 Mamadou 5', '🥉 Angad 3', '💪 Samuel 2']) && busy.c.length === 0,
    'a busy day: only the bookers on 2+ are on it (' + busy.a.join(' · ') + '); the eight on 1 are not on it at all, and a day of 1s has nobody');
  ok(JSON.stringify(busy.icons) === JSON.stringify(['💿', '💿', '💿', '🔔']), 'three is a gong (💿), two is a bell (🔔)');
  ok(busy.sd === 18 && busy.d.length === 6 && busy.d[5] === '💪 F6 ×2, G7 ×2, H8 ×2, Tia ×2 (BAR) 8',
    'nine bookers on 2: five get a line, the rest share the last one by name (never dropped): "' + busy.d[5] + '" (= ' + busy.sd + ')');
  ok(JSON.stringify(busy.w) === JSON.stringify(['Hasini', 'Mamadou', 'Angad', 'Samuel']), 'Week top 5 names 2 and above only: ' + busy.w.join(', '));
  const busyJpg = await ap.evaluate(() => JLBulletin.load('').then(assets => new Promise(res => {
    const L = [['Hasini', 5], ['Mamadou', 5], ['Angad', 3], ['Samuel', 2], ['Martin', 1], ['Nathan', 1], ['Priya', 1], ['Rubal', 1], ['Sam', 1], ['Tia', 1], ['Usman', 1], ['Zara', 1]]
      .map(x => ({ key: x[0], name: x[0], n: x[1], bars: 0 }));
    const cv = JLBulletin.draw(document.createElement('canvas'), 'daily', { day: '2026-10-26', weekday: 1, target: 5, attended: 23, nonQual: 6, walkOuts: 0, weekTotal: null, rows: JLBulletin.dailyRows(L) },
      { mission: 200, tag: '#PLAN1', cash: 50, tagline: 'Great energy today, team! Let\'s keep the momentum rolling!' }, assets);
    cv.toBlob(b => b.arrayBuffer().then(x => res(Array.from(new Uint8Array(x)))), 'image/jpeg', 0.9);
  })));
  fs.writeFileSync(`${SHOTS}/15d-bulletin-busy-day.jpg`, Buffer.from(busyJpg));
  ok(busyJpg.length > 50000, 'the busy-day poster draws (15d-bulletin-busy-day.jpg)');
  const payDay = pay.rows.filter(r => r.net > 0).sort((a, b) => b.net - a.net);
  const expRows = payDay.filter(r => r.net >= 2).map(r => r.name.split(' ')[0] + ' ' + r.net), expOnes = payDay.filter(r => r.net === 1).map(r => r.name.split(' ')[0]).sort();
  ok(JSON.stringify(bi.rows.map(r => r.replace(/^\S+ /, '').replace(/ BAR$/, ''))) === JSON.stringify(expRows) && /^🥇 /.test(bi.rows[0]) &&
    expOnes.length === 1 && !bi.rows.some(r => /^👏|1 each|No booker/.test(r)),
    'top performers match the incentive, gold for #1, only 2+ on it (' + expOnes[0] + ' on 1 is not): ' + bi.rows.join(' · '));
  ok(await ap.$eval('#bimg', i => i.complete && i.naturalWidth === 1536 && i.naturalHeight === 2304), 'poster image made on the phone (1536×2304)');
  const saveImg = async f => fs.writeFileSync(`${SHOTS}/${f}`, Buffer.from(await ap.$eval('#bimg', i => fetch(i.src).then(r => r.arrayBuffer()).then(b => Array.from(new Uint8Array(b))))));
  await saveImg('15-bulletin-daily.jpg');
  await shot(ap, '15b-bulletin-screen');
  ok(!bi.rows.some(r => /Abdullahi/.test(r)) && !/BAR/.test(bi.rows[0]), 'recognition is 2 and above: Abdullahi (1, a BA referral) is not on the bulletin');
  await ap.click('#bedit summary');
  ok((await ap.$$eval('#bbar .chip', c => c.map(x => x.textContent))).join() === 'Fiza', '(BAR) tags only for the named bookers (Fiza)');
  await ap.click('#bbar .chip');
  await ap.waitForFunction(() => /Fiza 3 BAR/.test(document.getElementById('bimg').dataset.info), null, { timeout: 5000 });
  ok(/BAR$/.test((await bInfo()).rows[0]), 'admin can still tap a name to add/remove (BAR)');
  await ap.click('.daybar .dchip[data-d="2026-10-13"]'); await infoIs('"attended":0');
  ok(await ap.$('.daybar .dchip.on[data-d="2026-10-13"]'), "tap Tue inside the bulletin → Tuesday's poster (no going back to Today)");
  await ap.click('#bwprev'); await ap.waitForSelector('.daybar .dchip.on[data-d="2026-10-06"]');
  ok(true, '‹ jumps to the same day last week');
  await ap.click('#bwnext'); await ap.waitForSelector('.daybar .dchip.on[data-d="2026-10-13"]');
  ok(await ap.$('#bwnext[disabled]'), "› stops at this week (can't go into the future)");
  await ap.click('.daybar .dchip[data-d="2026-10-16"]'); await infoIs('"weekTotal":\\d');
  const friWk = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items.filter(c => c.attended_date >= '2026-10-12' && c.attended_date <= '2026-10-16' && (c.in_room === true || c.in_room === 'TRUE' || c.non_qual));
  ok((await bInfo()).weekTotal === friWk.filter(c => !c.pay_reason && !c.office).length && friWk.some(c => c.pay_reason),
    'Friday poster: "Weekly total appointments" ' + (await bInfo()).weekTotal + ' (' + friWk.length + ' came in, minus the non-qualifiers and the office\'s ' + friWk.filter(c => c.office).length + ')');
  await ap.click('.daybar .dchip[data-d="2026-10-12"]'); await infoIs('"attended":[1-9]');
  await ap.click('#bkind button[data-k=weekly]');
  await ap.waitForFunction(() => /weekly/.test((document.getElementById('bimg') || {}).dataset ? document.getElementById('bimg').dataset.info || '' : ''), null, { timeout: 10000 });
  bi = await bInfo();
  ok(bi.rows[0] === '🥇 ' + expRows[0], 'Week top 5 poster: ' + bi.rows.join(' · '));
  const blue = await ap.inputValue('#bm1').catch(async () => { await ap.click('#bedit summary'); return ap.inputValue('#bm1'); });
  ok(/Abdullahi.*BAR incentive.*1 BAR/.test(blue), 'blue box writes itself: "' + blue + '"');
  await saveImg('16-bulletin-week.jpg');
  const [dl] = await Promise.all([ap.waitForEvent('download'), ap.click('#bshare')]);
  ok(dl.suggestedFilename() === 'JL-top5-2026-10-18.jpg', 'Share → image ready for WhatsApp (saved where sharing isn\'t available)');
  // The midweek bulletin (Angad, 19 Nov: "I need a midweek bulletin. So from the appointments from Monday, Tuesday & Wednesday"):
  // the Week top 5's poster and rules on those three days, with how many attended and its own wording.
  await ap.click('#bkind button[data-k=midweek]'); await infoIs('"kind":"midweek"');
  const mw = await bInfo(), wkItems = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items;
  const netC = c => (c.in_room === true || c.in_room === 'TRUE' || !!c.non_qual) && !c.pay_reason, midDays = ['2026-10-12', '2026-10-13', '2026-10-14'];
  const midNet = {}; wkItems.filter(c => netC(c) && midDays.includes(c.attended_date) && c.booker_name && !c.office).forEach(c => { const f = c.booker_name.split(' ')[0]; midNet[f] = (midNet[f] || 0) + 1; });
  const midExp = Object.keys(midNet).filter(f => midNet[f] >= 2).sort((a, b) => midNet[b] - midNet[a] || a.localeCompare(b)).map(f => f + ' ' + midNet[f]);
  const midMsgs = [await ap.inputValue('#bm0').catch(async () => { await ap.click('#bedit summary'); return ap.inputValue('#bm0'); }), await ap.inputValue('#bm1'), await ap.inputValue('#bm2')];
  ok(mw.day === '2026-10-18' && mw.midTotal === wkItems.filter(c => netC(c) && midDays.includes(c.attended_date) && !c.office).length && mw.midTotal > 0 && midExp.length >= 1 && midExp.length <= 5 &&
    JSON.stringify(mw.rows.map(r => r.replace(/^\S+ /, ''))) === JSON.stringify(midExp) && /^🥇 /.test(mw.rows[0]) && /Mon to Wed · w\/e Sun 18 Oct/.test(await ap.innerText('.daybar')),
    '📈 Midweek: Monday to Wednesday\'s ' + mw.midTotal + ' attended, the bookers on 2+ with their three days\' net (' + mw.rows.join(' · ') + '); "' + (await ap.innerText('.daybar .dweek')) + '"');
  ok(/^The weekly recruitment incentive is still up for grabs!/.test(midMsgs[0]) && /BAR incentive|so far this week!!$|everyone booking this week!!$/.test(midMsgs[1]) && midMsgs[2] === 'Two days left to hit {5}!\nLet\'s have a big Thursday and Friday team!!',
    'its wording writes itself: "' + midMsgs.join('" / "').replace(/\n/g, ' ') + '"');
  await saveImg('16b-bulletin-midweek.jpg');
  await shot(ap, '16c-bulletin-midweek-screen');
  const [dlM] = await Promise.all([ap.waitForEvent('download'), ap.click('#bshare')]);
  ok(dlM.suggestedFilename() === 'JL-midweek-2026-10-18.jpg', 'Share → "JL-midweek-2026-10-18.jpg"');
  await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
  // Today on a Wednesday (and Thursday): one tap to the midweek
  for (let i = 0; i < 2; i++) await ap.click('#dnext');
  await ap.waitForFunction(() => /Wednesday/.test(document.querySelector('.hero').innerText) && document.getElementById('bullMid'));
  await shot(ap, '16d-today-wednesday-buttons');
  ok((await ap.textContent('#bullMid')).trim() === '📈 Midweek bulletin · Mon to Wed', 'Today on a Wednesday: a third button, "📈 Midweek bulletin · Mon to Wed"');
  await ap.click('#bullMid'); await infoIs('"kind":"midweek"');
  ok(await ap.$('#bkind button.on[data-k=midweek]') && (await bInfo()).midTotal === mw.midTotal, 'it opens the midweek poster for that week');
  await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
  // Back to the app's real office list (Fiza on it) for everything after this
  await post('/dev/eval', { js: 'CONFIG.OFFICE_BOOKERS = ' + officeWas + '; "ok"' });
  await freshApp();
  await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily');

  // ── The numbers agree everywhere (Angad, 26 Oct: "make sure I don't have to explain this again"). One week, every place
  //    a figure shows: Today's summary, each daily poster, Friday's weekly total, Week top 5, Appts Attended, its PDF and
  //    the Friday team roundup. Came in = attended + non-qualifiers + not rated yet; attended never includes a non-qualifier.
  const figuresAgree = async (WE, DD) => {
    console.log('figures agree w/e ' + WE);
    await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=today]');
    await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily');
    const all = (await api(admin, 'listWeek', { weekEnding: WE })).items, prW = await api(admin, 'payReport', { weekEnding: WE });
    const cntd = c => c.in_room === true || c.in_room === 'TRUE' || !!c.non_qual, net = c => cntd(c) && !c.pay_reason;
    const long = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
    const span = Array.from({ length: 14 }, (_, i) => new Date(Date.parse(WE + 'T12:00:00Z') - (13 - i) * 864e5).toISOString().slice(0, 10));
    const heroOf = {};
    for (const day of DD) {  // Today, walked day by day with its ‹ › arrows
      for (let i = 0; i < 14; i++) {
        const t = await ap.textContent('.hero-date'), cur = span.findIndex(x => t.includes(long(x)));
        if (span[cur] === day) break;
        await ap.click(cur < span.indexOf(day) ? '#dnext' : '#dprev');
        await ap.waitForFunction(was => document.querySelector('.hero-date') && document.querySelector('.hero-date').textContent !== was, t);
      }
      await ap.waitForFunction(() => document.querySelectorAll('.hero .kpi b').length === 5);
      heroOf[day] = await ap.$$eval('.hero .kpi', k => k.map(x => Number(x.querySelector('b').dataset.n)));
    }
    await ap.click('#bullDaily'); await ap.waitForSelector('#bimg[data-info]', { timeout: 15000 });
    const posterOf = {};
    for (const day of DD) {
      await ap.click('.daybar .dchip[data-d="' + day + '"]');
      await ap.waitForFunction(d => { const i = document.getElementById('bimg'); return i && (i.dataset.info || '').includes('"day":"' + d + '"'); }, day, { timeout: 15000 });
      posterOf[day] = JSON.parse(await ap.getAttribute('#bimg', 'data-info'));
    }
    await ap.click('#bkind button[data-k=weekly]');
    await ap.waitForFunction(() => /"kind":"weekly"/.test((document.getElementById('bimg') || { dataset: {} }).dataset.info || ''), null, { timeout: 10000 });
    const top5 = JSON.parse(await ap.getAttribute('#bimg', 'data-info')).rows;
    await ap.click('#bkind button[data-k=midweek]');
    await ap.waitForFunction(() => /"kind":"midweek"/.test((document.getElementById('bimg') || { dataset: {} }).dataset.info || ''), null, { timeout: 10000 });
    const midP = JSON.parse(await ap.getAttribute('#bimg', 'data-info'));
    await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
    await ap.click('.tabbar button[data-tab=pay]'); await ap.waitForSelector('#payPdf');
    const payHero = await ap.$$eval('.hero .kpi', k => k.map(x => x.querySelector('span').textContent + '=' + x.querySelector('b').dataset.n));
    const paySum = await ap.$eval('#paySum', e => e.textContent).catch(() => '');
    if (paySum) { await ap.locator('#paySum').scrollIntoViewIfNeeded(); await shot(ap, '14f-appts-attended-sum'); }
    const tpd = await pdfDl(ap, '#payPdf'), tpPath = `${SHOTS}/14e-figures.pdf`; await tpd.saveAs(tpPath);
    const big12 = [...fs.readFileSync(tpPath, 'latin1').matchAll(/BT \/F2 12 Tf [\d.]+ [\d.]+ Td \((\d+)\) Tj/g)].map(m => Number(m[1]));
    const roundup = (await post('/dev/eval', { js: `(() => { const rows = readTable('Candidates').filter(c => c.week_ending === '${WE}'); return teamRoundup(usersAll().filter(u => truthy(u.active) && has(u, 'booker')).map(u => weekStats(u, rows)).filter(s => s.all.length), rows).title; })()` })).out;
    const rowSum2 = rows => rows.reduce((t, r) => t + Number(/ (\d+)(?: BAR)?$/.exec(r)[1]), 0);
    const bad = [];
    DD.forEach((day, i) => {
      const dayAll = all.filter(c => c.attended_date === day), p = posterOf[day], hro = heroOf[day], unrated = dayAll.filter(c => !cntd(c)).length, po = p.office;
      // The poster is the field bookers' (Angad, 20 Nov: "office stats should not appear as well"): everyone's minus the office's,
      // and what it left off (shown on the bulletin screen) is exactly the office's attended and non-qualifiers that day
      if (p.attended !== dayAll.filter(c => net(c) && !c.office).length) bad.push(day + ': poster attended ' + p.attended);
      if (po.attended !== dayAll.filter(c => net(c) && c.office).length || po.nonQual !== dayAll.filter(c => cntd(c) && c.pay_reason && c.office).length) bad.push(day + ': the office\'s left off ' + JSON.stringify(po));
      if (p.walkOuts !== dayAll.filter(c => cntd(c) && c.rag === 'W' && !c.office).length) bad.push(day + ': poster walk outs ' + p.walkOuts);
      // Top performers = the bookers on 2+ that day, each with their net (two is a bell, three is a gong; nobody on 1)
      const nb = {}; dayAll.filter(c => net(c) && c.booker_name && !c.office).forEach(c => { const k = c.booker_id || c.booker_name; nb[k] = (nb[k] || 0) + 1; });
      const two = Object.values(nb).filter(n => n >= 2).reduce((t, n) => t + n, 0);
      if (rowSum2(p.rows) !== two) bad.push(day + ': top performers ' + rowSum2(p.rows) + ' ≠ the bookers on 2+ ' + two);
      if (hro[0] !== p.attended + p.nonQual + po.attended + po.nonQual + unrated) bad.push(day + ': Today checked in ' + hro[0] + ' ≠ ' + p.attended + ' + ' + p.nonQual + ' + office ' + po.attended + ' + ' + po.nonQual + ' + ' + unrated);
      if (hro[1] !== p.nonQual + po.nonQual) bad.push(day + ': Today non-qual ' + hro[1] + ' ≠ poster ' + p.nonQual + ' + office ' + po.nonQual);
      if (big12[i] !== p.attended + po.attended) bad.push(day + ': PDF day ' + big12[i] + ' ≠ poster ' + p.attended + ' + office ' + po.attended);
      if (p.rows.some(r => /^(👏|❓)|1 each|No booker/.test(r) || (!/×/.test(r) && Number(/ (\d+)(?: BAR)?$/.exec(r)[1]) < 2))) bad.push(day + ': someone on 1 (or a 1s / no-booker line) on the poster');
    });
    // The week: the posters' days added up (the field's) is Friday's weekly total; with the office's it's everyone's, which is
    // what Appts Attended, its PDF and the roundup say
    const fieldWk = DD.reduce((t, d) => t + posterOf[d].attended, 0), offWk = DD.reduce((t, d) => t + posterOf[d].office.attended, 0);
    const wkAtt = fieldWk + offWk, wkNq = DD.reduce((t, d) => t + posterOf[d].nonQual + posterOf[d].office.nonQual, 0);
    const fri = DD[4];  // Friday's poster carries the week's total (only once Friday has come)
    if (fri && posterOf[fri].weekTotal !== fieldWk) bad.push('Friday weekly total ' + posterOf[fri].weekTotal + ' ≠ the days ' + fieldWk);
    if (big12[5] !== wkAtt || big12[6] !== wkNq) bad.push('PDF total ' + big12[5] + ' / non-qual ' + big12[6] + ' ≠ ' + wkAtt + ' / ' + wkNq);
    if (payHero[0] !== 'Attended=' + wkAtt) bad.push('Appts Attended hero ' + payHero[0] + ' ≠ ' + wkAtt);
    const bookersNet = prW.rows.reduce((t, r) => t + r.net, 0), sumParts = /Bookers (\d+)(?: \+ booked by admins (\d+))?(?: \+ no booker yet (\d+))? = (\d+) attended/.exec(paySum);
    if (bookersNet !== wkAtt && !(sumParts && Number(sumParts[1]) === bookersNet && Number(sumParts[1]) + Number(sumParts[2] || 0) + Number(sumParts[3] || 0) === wkAtt && Number(sumParts[4]) === wkAtt))
      bad.push('Appts Attended list ' + bookersNet + ' doesn\'t add up to ' + wkAtt + ' (' + paySum + ')');
    if (!new RegExp('Team week: ' + wkAtt + ' appointments').test(roundup)) bad.push('roundup "' + roundup + '" ≠ ' + wkAtt);
    // The names are the field bookers' only (Angad, 19 Nov: the office is off the bulletin): each with their own net, never the
    // office's. The midweek is the same on Monday to Wednesday, and its total is those three days' posters added up.
    const byFirst = days => { const m = {}; all.filter(c => net(c) && days.includes(c.attended_date) && c.booker_name && !c.office).forEach(c => { const f = c.booker_name.split(' ')[0]; m[f] = (m[f] || 0) + 1; }); return m; };
    const namesAre = (what, rows, by) => rows.forEach(r => { const m = /^\S+ (.+) (\d+)$/.exec(r); if (m && !/×|more/.test(m[1]) && by[m[1]] !== Number(m[2])) bad.push(what + ' ' + r + ' ≠ ' + by[m[1]]); if (m && Number(m[2]) < 2) bad.push(what + ' names ' + r); });
    const netBy = byFirst(DD), midD = DD.slice(0, 3), midBy = byFirst(midD), midTot = midD.reduce((t, d) => t + posterOf[d].attended, 0);
    namesAre('Week top 5', top5, netBy); namesAre('Midweek', midP.rows, midBy);
    if (midP.midTotal !== midTot) bad.push('midweek total ' + midP.midTotal + ' ≠ its days\' posters ' + midTot);
    if (Object.keys(midBy).some(f => midBy[f] >= 2) !== midP.rows.length > 0) bad.push('midweek names ' + (midP.rows.join(' · ') || 'nobody') + ', bookers on 2+ Mon–Wed: ' + JSON.stringify(midBy));
    const offFirst = [...new Set(all.filter(c => c.office && c.booker_name).map(c => c.booker_name.split(' ')[0]))];
    top5.concat(midP.rows, ...DD.map(d => posterOf[d].rows)).forEach(r => { if (/\bOffice\b/.test(r) || offFirst.some(f => new RegExp('\\b' + f + '\\b').test(r))) bad.push('the office is named: ' + r); });
    ok(!bad.length, 'the numbers agree everywhere, w/e ' + WE + ' (' + DD.length + ' days): each day Today\'s checked in = attended + non-qual + not rated, the poster = that minus the office\'s, poster + office = the PDF\'s day, top performers = the field bookers on 2+ only; ' +
      wkAtt + ' attended = the PDF = Appts Attended (' + payHero[0] + (paySum ? ', ' + paySum : '') + ') = the roundup; ' + wkNq + ' non-qualifiers; the posters\' ' + fieldWk + (fri ? ' = Friday\'s weekly total' : '') + ' + the office\'s ' + offWk +
      ' = that ' + wkAtt + '; Week top 5 = each person\'s net; the midweek = Mon–Wed\'s ' + midTot + ' and each person\'s net for those days; nobody from the office (' + (offFirst.join(', ') || 'none that week') + ') is named or counted' +
      (bad.length ? ' ✗ ' + bad.join(' | ') : ''));
    return { wkAtt: wkAtt, paySum: paySum };
  };
  await figuresAgree('2026-10-18', ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']);

  // ── The week's appointments as a PDF (All tab, admins): everyone who checked in, by day, with evaluation + outcome ──
  await ap.click('.tabbar button[data-tab=all]'); await ap.waitForSelector('#weekPdf');
  ok((await ap.textContent('#weekPdf')).trim() === '📄 Appointments w/e Sun 18 Oct (PDF)', 'All tab (admins): "📄 Appointments w/e Sun 18 Oct (PDF)" for the week on screen');
  await ap.click('#flt .chip[data-f=late]'); await ap.waitForSelector('#flt .chip.on[data-f=late]');
  await ap.click('#weekPdf'); await ap.waitForSelector('.pdfprev .pdfpages canvas');
  const wPrev = await ap.evaluate(() => ({ pages: document.querySelectorAll('.pdfprev .pdfpages canvas').length, title: document.querySelector('.pdfprev .display').textContent }));
  ok(wPrev.pages >= 1 && wPrev.title === 'Appointments w-e 18.10.2026', 'the All tab\'s appointments PDF opens the same preview ("' + wPrev.title + '", ' + wPrev.pages + ' page' + (wPrev.pages === 1 ? '' : 's') + ')');
  await ap.click('#pdfx'); await ap.waitForFunction(() => !document.querySelector('.pdfprev'));
  const wdl = await pdfDl(ap, '#weekPdf');
  const wPath = `${SHOTS}/17-week-appointments.pdf`; await wdl.saveAs(wPath);
  await ap.click('#flt .chip[data-f=all]');
  const wRaw = fs.readFileSync(wPath, 'latin1'), wHas = s => wRaw.includes('(' + s.replace(/[\\()]/g, '\\$&') + ') Tj');
  const wk = (await api(admin, 'listWeek', { weekEnding: '2026-10-18' })).items, wkMon = wk.filter(c => c.attended_date === '2026-10-12');
  ok(wdl.suggestedFilename() === 'Appointments w-e 18.10.2026.pdf' && /^%PDF-1\.4/.test(wRaw) && /%%EOF\s*$/.test(wRaw) && /\/Title \(Appointments w-e 18\.10\.2026\)/.test(wRaw),
    '📄 → "Appointments w-e 18.10.2026.pdf" (the PDF\'s own title too)');
  ok(wHas('Appointments · week ending Sunday 18 October 2026') && wHas('Monday 12 October') && wHas(String(wk.length)) && wHas('Checked in') && wHas('Evaluated') && wHas('No outcome yet'),
    'a summary on top (checked in, evaluated, Academy booked, follow-ups, declined, no outcome yet), then the week day by day');
  ok(wk.length > 3 && wk.every(c => wHas(c.full_name) && (!c.mobile || wHas(c.mobile))),
    'everyone who checked in that week (all ' + wk.length + ', whatever filter is on screen), with their mobile');
  ok((wRaw.match(/\(Yes\) Tj/g) || []).length === wk.filter(c => !c.non_qual && c.eval_at).length && (wRaw.match(/\(No\) Tj/g) || []).length === wk.filter(c => !c.non_qual && !c.eval_at).length,
    'Eval: Yes / No for each one (evaluation form filled or not)');
  ok(/\(Academy booked: Mon 19 Oct[^)]*\) Tj/.test(wRaw) && /\(No answer \\\(late\\\)\) Tj/.test(wRaw) && (!wk.some(c => c.non_qual) || /\(Non-qualifier: /.test(wRaw)),
    'outcomes filled in automatically: "Academy booked: Mon 19 Oct", "No answer (late)", non-qualifiers say why');
  ok(wHas(wkMon.length + ' checked in  ·  ' + wkMon.filter(c => c.eval_at).length + ' evaluated  ·  ' + wkMon.filter(c => !c.non_qual && c.admin_status !== 'rejected' && c.outcome === 'Academy booked').length + ' Academy booked  ·  ' +
    wkMon.filter(c => !c.non_qual && c.admin_status !== 'rejected' && !c.outcome).length + ' no outcome yet') && /\(Page 1 of \d\) Tj/.test(wRaw), 'each day has its own totals line; pages numbered');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', wPath, `${SHOTS}/17-week-appointments`]); } catch (e) { /* no renderer here */ }

  // ── Who's expected on Monday: the evening-before briefing + the Day 1 list ──
  await setTime('2026-10-18T17:55:00+01:00');
  const beforeBrief = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === beforeBrief, 'no Academy briefing before 18:00');
  const monStarters = (await api(admin, 'academyList', {})).items.filter(c => c.academy_date === '2026-10-19');
  ok(monStarters.some(c => c.id === jasId) && monStarters.some(c => c.id === adham.id) && !monStarters.some(c => c.id === ishita.id),
    'Day 1 list for Mon 19 Oct: ' + monStarters.map(c => c.first_name).join(', ') + ' (not Ishita: an admin rejected her booking)');
  await setTime('2026-10-18T18:05:00+01:00');
  await post('/dev/run', { fn: 'keepWarm' });
  const brief = (await getJson('/dev/pushes')).slice(beforeBrief);
  const bFiza = brief.find(p => p.body.include_aliases.external_id.includes(fiza.id)), bAbd = brief.find(p => p.body.include_aliases.external_id.includes(abd.id));
  const bTeam = brief.find(p => p.body.include_aliases.external_id.includes(angadId));
  const nConf = monStarters.filter(c => c.academy_confirmed_at).length;
  ok(bFiza && /^🎓 Tomorrow's BA Academy: 1 starter of yours$/.test(bFiza.body.headings.en) && /Jasraj [✅⏳]/.test(bFiza.body.contents.en) && !/Adham/.test(bFiza.body.contents.en) && /\?c=academy$/.test(bFiza.body.web_url),
    'Sunday 18:00 → Fiza: "' + (bFiza ? bFiza.body.headings.en + ' | ' + bFiza.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"');
  ok(bAbd && /Adham/.test(bAbd.body.contents.en) && !/Jasraj/.test(bAbd.body.contents.en), 'Abdullahi gets his own starter (Adham) only');
  ok(bTeam && bTeam.body.headings.en === '🎓 Tomorrow: ' + monStarters.length + ' starters expected · ' + nConf + ' confirmed',
    'admins: "' + (bTeam ? bTeam.body.headings.en + ' | ' + bTeam.body.contents.en : 'none') + '"');
  ok(!brief.some(p => p.body.include_aliases.external_id.includes(mo.id)), 'nobody with no starters tomorrow gets one (Mo\'s Ishita is still pending)');
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === beforeBrief + brief.length, 'the briefing goes once');
  await ap.goto(APP + 'index.html?c=academy');
  await ap.waitForSelector('.trow[data-cand="' + jasId + '"]');
  const d1Txt = await ap.innerText('#page');
  const adD1 = await ap.innerText('.trow[data-cand="' + adham.id + '"] .d1by');
  ok(/🎉 Day 1 details sent by Zara Iqbal · \w{3} \d+ \w{3} \d\d:\d\d · JUSS · WhatsApp/.test(adD1), 'Day 1 tab: each starter shows who sent their Day 1 details and when: "' + adD1 + '"');
  await ap.click('.trow[data-cand="' + adham.id + '"] .name'); await ap.waitForSelector('#d1sent');
  ok(/Day 1 details sent by Zara Iqbal · .* · JUSS · WhatsApp/.test(await ap.innerText('#d1sent')) && /BA Academy Day 1 details\s+Zara Iqbal/.test(await ap.innerText('#out .sentlist')),
    'tap them on the Day 1 tab → top of their page: "🎉 Day 1 details sent by Zara Iqbal · <time> · JUSS · WhatsApp" (and in Messages sent)');
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.trow[data-cand="' + jasId + '"]');
  // Sends from before this version: filled in once from the Log (who, and how), the latest send winning
  const adB4 = await api(admin, 'getCandidate', { id: adham.id });
  await post('/dev/eval', { js: `(() => { MEMO = {}; const c = getC('${adham.id}'); c.offer_by = ''; c.offer_via = ''; c.offer_co = ''; c.thanks_via = ''; writeRow('Candidates', c); return 1; })()` });
  await ap.goto(APP + 'index.html?c=' + adham.id); await ap.waitForSelector('#d1sent');
  const noBy = await ap.innerText('#d1sent');
  ok(/^🎉 Day 1 details sent \w{3} \d+ \w{3} \d\d:\d\d · JUSS$/.test(noBy) && !/sent by/.test(noBy), 'who sent it not known yet (Google code not updated): "' + noBy + '", never "sent by" with no name');
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.trow[data-cand="' + jasId + '"]');
  const adFill = JSON.parse((await post('/dev/eval', { js: `(() => { MEMO = {};
    PropertiesService.getScriptProperties().setProperty('SENDS_BACKFILLED', ''); backfillSends(); MEMO = {};
    const sends = readTable('Log').filter(l => l.candidate_id === '${adham.id}' && /_offer$/.test(l.action)).map(l => l.user);
    return JSON.stringify([getC('${adham.id}'), PropertiesService.getScriptProperties().getProperty('SENDS_BACKFILLED'), sends]); })()` })).out);
  ok(adB4.offer_by === 'Zara Iqbal' && adFill[2].length >= 2 && adFill[2][0] !== 'Zara Iqbal' && adFill[2][adFill[2].length - 1] === 'Zara Iqbal' &&
    adFill[0].offer_by === 'Zara Iqbal' && adFill[0].offer_via === adB4.offer_via && adFill[0].thanks_via === adB4.thanks_via && !!adFill[1],
    'older sends filled in once from the Log: Adham\'s Day 1 details went ' + adFill[2].length + ' times (' + adFill[2].join(', ') + ') → "' + adFill[0].offer_by + ' · ' + adFill[0].offer_via + '" (the latest), then never again');
  ok(await ap.textContent('#abTitle') === 'Day 1' && await ap.$('.tabbar button.on[data-tab=academy]') && /Monday 19 October · TOMORROW/i.test(d1Txt) && new RegExp(monStarters.length + ' expected · ' + nConf + ' confirmed').test(d1Txt),
    'tapping it opens the Day 1 tab: "Monday 19 October · TOMORROW · ' + monStarters.length + ' expected · ' + nConf + ' confirmed"');
  const d1Nav = await ap.innerText('.d1nav');
  ok(/Next week · ending/i.test(d1Nav) && /25 Oct/.test(d1Nav) && await ap.$('#d1prev') && await ap.$('#d1next'),
    'the Day 1 tab goes week by week like All: on Sunday it opens on the week ahead ("' + d1Nav.replace(/\n/g, ' ') + '", ‹ ›)');
  ok(/📅 Tuesday/.test(await ap.textContent('[data-d1="next_day"][data-id="' + jasId + '"]')) && await ap.$('.trow[data-cand="' + jasId + '"] a.btn[data-rem1]'),
    'before the day too: each Monday starter has "📅 Tuesday" under 💬 Remind (some are booked for Tuesday instead)');
  const jasD1Row = await ap.innerText('.trow[data-cand="' + jasId + '"]');
  ok(/Confirmed/.test(jasD1Row) && !/Day 1 text not sent/.test(jasD1Row), 'someone who has confirmed never shows "Day 1 text not sent" (they had the details, however they were sent)');
  const remind = decodeURIComponent((await ap.$eval('.trow[data-cand="' + jasId + '"] a.btn', a => a.href)).split('?text=')[1]);
  ok(/^Hi Jasraj,\n\nHope you are well\.\n\nJust a quick reminder that you’re due to start your training tomorrow, Monday 19th October at 1:30 PM 🕜/.test(remind) &&
    /https:\/\/maps\.app\.goo\.gl\/f4pkh222EHHTyQSM9/.test(remind) && /Kind Regards\nAngad Oshan\nIn Association with LINK Marketing$/.test(remind) && /at 1:30 PM 🕜, with LINK Marketing\n/.test(remind) && !/JUSS|Juss/.test(remind),
    '💬 Remind: Jess / Rubal\'s wording, "…due to start your training tomorrow, Monday 19th October at 1:30 PM", with LINK Marketing only (Angad, 26 Oct: one company, not both), LINK Maps pin, signed by the sender');
  ok(!(await ap.$('[data-d1="arrived"], [data-d1="no_show"]')), 'no Arrived / No-show buttons before Day 1');
  await shot(ap, '27-day1-list', true);
  let early = null; try { await api(admin, 'markDay1', { id: jasId, status: 'arrived' }); } catch (e) { early = e.message; }
  ok(/hasn't happened yet/.test(early), 'can\'t mark someone arrived before their Day 1');
  const fizaD1 = (await api(fizaTok, 'academyList', {})).items;
  ok(fizaD1.length && fizaD1.every(c => c.booker_id === fiza.id), 'a booker\'s Day 1 list shows their own starters only');
  ok(!(await api(nathan, 'academyList', {})).items.length, 'a presenter sees nobody (no access to other people\'s candidates)');

  // ── New starter onboarding (admins only): 1 · their details to copy into Databyte, 2 · the welcome email with FieldIQ.
  //    Databyte is done by hand (Angad, 27 Oct): no Databyte buttons, and the email doesn't wait for it ──
  console.log('onboarding');
  const allP = await getJson('/dev/pushes');
  const nsJ = allP.find(p => p.body.headings.en === '🚀 New starter to onboard: Jasraj Bhuller'), nsA = allP.find(p => p.body.headings.en === '🚀 New starter to onboard: Adham Soliman');
  ok(nsJ && nsJ.body.include_aliases.external_id.join() === jessId && nsA && nsA.body.include_aliases.external_id.join() === rubalId &&
    /^Booked by Abdullahi Ahmed for Monday 19th October\. Tap: add them on Databyte, send Databyte's welcome email, then send ours\.$/.test(nsA.body.contents.en) && nsA.body.web_url.endsWith('?c=' + adham.id),
    'booked → straight to Jess (LINK: Jasraj) / Rubal (JUSS: Adham): "🚀 New starter to onboard: Adham Soliman · ' + (nsA ? nsA.body.contents.en : '') + '"');
  ok(!allP.some(p => /New starter to onboard: Ishita/.test(p.body.headings.en)), 'not for a booking waiting on an admin (Ishita was rejected)');
  const denied = async (a, x) => { try { await api(fizaTok, a, x); return ''; } catch (e) { return e.message; } };
  ok(/Admin only/.test(await denied('onboardStep', { id: jasId, databyte: true })) && /Admin only/.test(await denied('onboardPreview', { id: jasId })) && /Admin only/.test(await denied('onboardSend', { id: jasId })),
    'bookers can\'t touch onboarding (Databyte, welcome email): admins only');
  let tooSoon = null; try { await api(admin, 'onboardSend', { id: adham.id }); } catch (e) { tooSoon = e.message; }
  ok(!/Databyte/.test(tooSoon || ''), 'the welcome email doesn\'t wait for Databyte (the team does that by hand)');
  await ap.goto(APP + 'index.html?c=' + adham.id); await ap.waitForSelector('#onb');
  const onbTxt = await ap.innerText('#onb');
  ok(/First name\s*Adham/.test(onbTxt) && /Last name\s*Soliman/.test(onbTxt) && /adham@example\.com/.test(onbTxt) && /Phone number\s*07700900300/.test(onbTxt) && !/07700 900300/.test(onbTxt) && /Recruitment source\s*Personal Recruitment/.test(onbTxt) && (await ap.$$('#onb [data-copy]')).length === 5,
    'candidate page (admin): "🚀 Onboard Adham": first name, last name, email, phone exactly as stored (07700900300, no space), recruitment source, each with Copy');
  // What you see is what you copy, character for character (Angad, 5 Nov: the formatted "07700 900300" pasted into Databyte broke FieldIQ activation)
  const cpRows = await ap.$$eval('#onb .cprow', rs => rs.map(r => [r.querySelector('b').textContent, (r.querySelector('[data-copy]') || {}).dataset ? r.querySelector('[data-copy]').dataset.copy : null]));
  await ad.grantPermissions(['clipboard-read', 'clipboard-write']);
  await ap.click('#onb .cprow:has(span:text-is("Phone number")) [data-copy]');
  await ap.waitForSelector('#toast:has-text("Copied phone number")');
  const clip = await ap.evaluate(() => navigator.clipboard.readText());
  ok(cpRows.length === 5 && cpRows.every(r => r[1] === r[0]) && cpRows.some(r => r[0] === '07700900300') && clip === '07700900300',
    'every Copy button copies exactly the text shown; Copy next to the phone puts 07700900300 on the clipboard (no space, as stored: what Databyte and FieldIQ expect)');
  ok(/Booked by Abdullahi Ahmed \(a booker\) → Personal Recruitment/.test(onbTxt) && !(await ap.$('#onb .chips')),
    'recruitment source is a rule, not a choice: booked by a booker → "Personal Recruitment"');
  const srcOf = async id => (await post('/dev/eval', { js: `recruitSourceOf({ booker_id: '${id}' })` })).out;
  ok(await srcOf(abd.id) === 'Personal Recruitment' && await srcOf(jessId) === 'Office Recruitment' && await srcOf(rubalId) === 'Office Recruitment' && await srcOf('') === 'Office Recruitment',
    'the rule: any booker → Personal Recruitment; Jess / Rubal (the office) or no booker → Office Recruitment');
  ok(/📤 From Rubal Oshan · rubal@jussmarketing\.co\.uk not set up yet/i.test(onbTxt),
    'step 2 says who it comes from (Angad onboarding a JUSS starter → Rubal\'s address), flagged until Gmail can send as it');
  ok(/1 · Their details for Databyte/.test(onbTxt) && !(await ap.$('#onb a[href*="databyte"]')) && !(await ap.$('#dbdone')) && !/Added to Databyte|Unlocks once/.test(onbTxt) && await ap.$('#obsend:not([disabled])'),
    'no Databyte buttons (it\'s done by hand): just the boxes to copy, and "📧 Preview & send welcome email" is open straight away');
  ok(/2 · Send Databyte's welcome email/.test(onbTxt) && /On-Boarding → tap Adham's row → ⋮ in the panel that opens → Send Welcome Email/.test(onbTxt) && /Search Databyte for their name first/.test(onbTxt) &&
    /First time\? Tap <b>New BA – set up profile<\/b> to make your login\./.test((await api(admin, 'onboardPreview', { id: adham.id })).html) && /Adding them doesn't send it/.test(onbTxt) && /3 · Send our welcome email/.test(onbTxt) && !/sends them its own invite/.test(onbTxt),
    'the card names the step that got lost: Databyte\'s own Send Welcome Email, which activates the login FieldIQ uses, before ours (found 5 Nov: Arifah was never sent it)');
  await ap.locator('#onb').screenshot({ path: SHOTS + '/33-onboard.png' });
  await ap.click('#obsend'); await ap.waitForSelector('.obframe'); await ap.waitForSelector('#oberr .err');
  ok(/Can't send as rubal@jussmarketing\.co\.uk yet/.test(await ap.innerText('#oberr')) && await ap.$('#obgo[disabled]') && /From Rubal Oshan <rubal@jussmarketing\.co\.uk>/.test(await ap.innerText('#obfrom')),
    'until the app\'s Gmail can send as Rubal: the preview says so and Send stays off (never falls back to another address)');
  let notReady = null; try { await api(admin, 'onboardSend', { id: adham.id }); } catch (e) { notReady = e.message; }
  ok(/Can't send as rubal@jussmarketing\.co\.uk yet/.test(notReady), 'the server refuses too');
  await post('/dev/eval', { js: "globalThis.__sendAs = ['rubal@jussmarketing.co.uk', 'jess@linkmarketing.org.uk']; CacheService.getScriptCache().remove('send_as'); 1" });
  await ap.click('#obcancel'); await ap.waitForSelector('.sheet-back', { state: 'detached' });
  await ap.click('#obsend'); await ap.waitForSelector('.obframe');
  await ap.waitForFunction(() => document.querySelector('#obgo') && !document.querySelector('#obgo').disabled);
  const prevHtml = await ap.$eval('.obframe', f => f.srcdoc);
  ok(await ap.textContent('#obsubj') === 'JUSS Marketing - Your Brand Ambassador Journey Begins!' && /Hi Adham,/.test(prevHtml) && /Monday 19th October @ 1:30 PM/.test(prevHtml) &&
    /fieldiqdownload/.test(prevHtml) && /Hello Fresh/.test(prevHtml) && /077823 77774/.test(prevHtml) && /You're in, Adham(<\/span>)* 🎉/.test(prevHtml) && /Tuesday 20th October/.test(prevHtml) &&
    /1:30pm – 6:00pm/.test(prevHtml) && /1:00pm – 6:00pm/.test(prevHtml) && /img\/logo-juss\.png/.test(prevHtml) && /See my Week 1 plan \+ CONFIRM/.test(prevHtml) && /<b>Rubal Oshan<\/b>/.test(prevHtml) &&
    /Read your <b>JUSS Playbook<\/b>/.test(prevHtml) && /href="https:\/\/juss-playbook\.vercel\.app\/"[^>]*>📘 (<span[^>]*>)*Open my JUSS Playbook/.test(prevHtml),
    'preview: Rubal\'s JUSS email in the congratulations-page look ("You\'re in, Adham 🎉", JUSS logo, Day 1 / Day 2 cards, FieldIQ, JUSS Playbook, Week 1 plan + CONFIRM, Hello Fresh, JUSS number, signed Rubal: it\'s from her address)');
  ok(/<b>Activate your login first:<\/b> look for the email from <b>DataByte<\/b> \(check Junk \/ Spam\) and tap its link to activate your account\. <b>Then<\/b> get FieldIQ through TFO's download page below \(it isn't in the App Store search: iPhone users must use the link on that page\), sign in with that same email and your DataByte password/.test(prevHtml) &&
    /⚠️ <b>FieldIQ says “Your account isn't activated yet”\?<\/b> You haven't tapped the link in DataByte's email yet\. Can't find that email, or forgotten your password\? Reply to this email and we'll sort it\./.test(prevHtml) &&
    />Then: get FieldIQ \(TFO's download page\)</.test(prevHtml) && /🔑 First: activate your login/.test(prevHtml) && /Open the email from <b>DataByte<\/b> \(check Junk \/ Spam\) and tap its link\./.test(prevHtml) &&
    /href="mailto:rubal%40jussmarketing\.co\.uk\?subject=Please%20resend%20my%20DataByte%20email&amp;body=Hi%20Rubal%2C/.test(prevHtml) && />Can't find it\? Tap to ask us to resend it</.test(prevHtml) &&
    prevHtml.indexOf('First: activate your login') < prevHtml.indexOf('Then: get FieldIQ') && /href="https:\/\/www\.tfo\.group\/fieldiqdownload"/.test(prevHtml) && !/apps\.apple\.com|play\.google\.com/.test(prevHtml) && !/invitation|invite/i.test(prevHtml),
    'FieldIQ step 1 (5 Nov): activate the login from DataByte\'s email first (FieldIQ has no invite of its own), then TFO\'s download page (the one button: the first download goes through it, the App Store search finds nothing), sign in with the same email and DataByte password; the error with what it means and the fix; no talk of a FieldIQ invitation');
  ok(/reply <b>GOT IT<\/b> to this email so we know it reached you/.test(prevHtml), 'the email asks them to reply GOT IT (the strongest "not spam" signal, and Rubal knows it arrived)');
  // The whole email as the candidate sees it (images from this dev server instead of the live site)
  fs.writeFileSync(`${SHOTS}/welcome-email-juss.html`, prevHtml);
  const ep = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ep.setContent(prevHtml.split(PUBLIC).join(APP), { waitUntil: 'load' });
  ok(await ep.evaluate(() => [...document.images].every(i => i.complete && i.naturalWidth > 0) && document.documentElement.scrollWidth <= innerWidth),
    'the email renders on a phone: the logo loads, nothing wider than the screen');
  // Week 1 day by day, like the Sales Skill Ladder (Angad, 20 Oct): a card a day with its level meter, number, date, time and what
  // happens; the first day on badge is framed in the brand's gradient (white like the rest); no poster picture any more
  const dayCards = await ep.evaluate(() => [...document.querySelectorAll('td')].filter(td => /^0[1-4]$/.test((td.querySelector('span') || {}).textContent || '') && td.style.width === '58px').length);
  ok(/Day 1 · Monday 19th October/.test(prevHtml) && /Day 2 · Tuesday 20th October/.test(prevHtml) && /Day 3 · Wednesday 21st October/.test(prevHtml) && /Day 4 onwards · Thursday 22nd October/.test(prevHtml) &&
    ['Induction Day', 'Sales Coaching', 'Practical Learning Day', 'Sales Days', '1st day on badge!', '10:30am – 8:30pm'].every(t => prevHtml.includes(t)) && dayCards === 4 &&
    !/poster-juss\.jpg/.test(prevHtml) && /Google Maps/.test(prevHtml) && /Add to calendar/.test(prevHtml),
    'Week 1 in the email, day by day like the Sales Skill Ladder: 4 dated cards (Induction → Sales Coaching → Practical Learning → 1st day on badge), Day 1 with the address, Maps and calendar; no poster picture');
  await ep.screenshot({ path: SHOTS + '/35-welcome-email-full.png', fullPage: true });
  // Google garbled emojis like 🎉 📅 🔥 into "������" (20 Oct): the HTML goes to Google as plain ASCII (&#…;), looking the same
  const { asciiHtml, emailSafe } = require('../../server/email.js');
  const safeHtml = asciiHtml(prevHtml), textBefore = await ep.evaluate(() => document.body.innerText);
  await ep.setContent(safeHtml.split(PUBLIC).join(APP), { waitUntil: 'load' });
  const textAfter = await ep.evaluate(() => document.body.innerText);
  const gm = emailSafe({ via: 'gmail', to: 'x@example.com', subject: 'Hi 🎉', body: 'b 🎉', opts: { htmlBody: '<b>🎉 Day 1 ✅</b>', name: 'n' } });
  const mm = emailSafe({ via: 'mail', msg: { to: 'x@example.com', subject: '📋 Team week: 46 appointments · 15 booked ✅ ⚠️', htmlBody: '<p>📅 Mon</p>' } });
  ok(/^[\x00-\x7E]*$/.test(safeHtml) && /&#127881;/.test(safeHtml) && textAfter === textBefore && /🎉/.test(textAfter) &&
    gm.opts.htmlBody === '<b>&#127881; Day 1 &#9989;</b>' && gm.subject === 'Hi' && gm.body === 'b' && mm.msg.htmlBody === '<p>&#128197; Mon</p>' &&
    mm.msg.subject === 'Team week: 46 appointments · 15 booked ✅ ⚠️',
    'emails go to Google with emojis written as &#…; (plain ASCII), so 🎉 📅 🔥 can\'t arrive as "������"; on screen it reads exactly the same. ' +
    'Subjects and plain text can\'t use &#…;: there those emojis are left out (✅ ⚠️ stay), so no more "������ Team week" (23 Oct)');
  // Gmail's dark theme turned the white header text and button labels dark: kept white (Gmail-only CSS), the logo box keeps its shape
  const keptWhite = (prevHtml.match(/<span class="jls"[^>]*><span class="jld"/g) || []).length;
  ok(/<body class="body"/.test(prevHtml) && /u \+ \.body \.jls\{background:#000;mix-blend-mode:screen\}/.test(prevHtml) && /<span class="jld"[^>]*>You're in, Adham<\/span><\/span> 🎉/.test(prevHtml) &&
    />📲 <span class="jls"/.test(prevHtml) &&
    keptWhite >= 6 && /<img src="[^"]*logo-juss\.png"[^>]*width="90" height="56"/.test(prevHtml) && /background-image:linear-gradient\(#ffffff,#ffffff\)/.test(prevHtml) &&
    await ep.evaluate(() => getComputedStyle(document.querySelector('.jls')).mixBlendMode === 'normal'),
    'Gmail dark theme: header text and button labels stay white (' + keptWhite + ' places, Gmail-only CSS, nothing changes elsewhere); the logo box keeps its size even before the image loads');
  // …and the light page and cards stay light, their dark text dark (Angad, 20 Oct: "still coming through as a dark background")
  const keptDark = (prevHtml.match(/<span class="jks"[^>]*><span class="jkd"/g) || []).length;
  const plainBg = (prevHtml.match(/background:#(?:ffffff|EDF5F5|DDF2F3);(?!background-image)/g) || []).length;
  ok(/u \+ \.body \.jks\{background:#fff;mix-blend-mode:difference\}u \+ \.body \.jkd\{background:#fff;mix-blend-mode:difference\}/.test(prevHtml) && keptDark >= 25 && plainBg === 0 &&
    /background:#EDF5F5;background-image:linear-gradient\(#EDF5F5,#EDF5F5\)/.test(prevHtml) && /✅<\/td><td[^>]*><span class="jks"/.test(prevHtml) && /<span class="jkd"[^>]*>Hi Adham, you’re coming on board/.test(prevHtml) &&
    !/border:\d+px solid/.test(prevHtml) && /📅<\/td><td[^>]*><span class="jls"/.test(prevHtml) && /🏢<\/td><td[^>]*><span class="jks"[^>]*><span class="jkd"[^>]*>Sales Coaching/.test(prevHtml) && /👣<\/td><td[^>]*><span class="jks"[^>]*><span class="jkd"[^>]*>Practical Learning Day/.test(prevHtml) && /💰<\/td><td[^>]*><span class="jks"[^>]*><span class="jkd"[^>]*>Sales Days/.test(prevHtml) &&
    !/rgba\(255,255,255,\.16\)/.test(prevHtml),
    'Gmail dark theme: every light background is set so Gmail leaves it light, the dark text is kept dark with nothing behind it (' + keptDark + ' places: no grey boxes), ' +
    'outlines are frames not borders (no black outlines), no see-through pills, and 📅 / 🏢 sit beside their text, not above it; ' +
    '🏢 is Sales Coaching and 👣 the Practical Learning Day (Angad, 20 Oct)');
  // In Gmail (light theme: no recolouring), the dark-text trick is invisible: the page behind shows through and the text keeps its colour
  await ep.setContent(prevHtml.replace(/<body class="body" style="([^"]*)">/, '<body style="margin:0"><u></u><div class="body" style="$1">').split(PUBLIC).join(APP), { waitUntil: 'load' });
  const gmailLight = await ep.evaluate(() => getComputedStyle(document.querySelector('.jks')).mixBlendMode);
  // [0] the intro on the page's colour, [1] "Quick one" on white: with the trick vs without it, pixel by pixel
  const blended = [await ep.locator('.jks').nth(0).screenshot(), await ep.locator('.jks').nth(1).screenshot()];
  await ep.addStyleTag({ content: '.jks,.jkd{mix-blend-mode:normal!important;background:transparent!important}' });
  const plain = [await ep.locator('.jks').nth(0).screenshot(), await ep.locator('.jks').nth(1).screenshot()];
  const pxDiff = (a, b) => ep.evaluate(async ([a, b]) => {
    const load = async s => { const im = new Image(); im.src = 'data:image/png;base64,' + s; await im.decode(); const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
      const x = c.getContext('2d'); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height).data; };
    const p = await load(a), q = await load(b); let m = 0; for (let i = 0; i < p.length; i++) m = Math.max(m, Math.abs(p[i] - q[i])); return p.length === q.length ? m : 999;
  }, [a.toString('base64'), b.toString('base64')]);
  const dOnPage = await pxDiff(blended[0], plain[0]), dOnWhite = await pxDiff(blended[1], plain[1]);
  ok(gmailLight === 'difference' && dOnWhite <= 3 && dOnPage <= 24, 'in Gmail\'s light theme the dark-text trick shows no box: on white no pixel changes (' + dOnWhite + '), on the page colour the text is a shade darker at most (' + dOnPage + ')');
  // iPhone Mail can open it in "quirks" mode, where a table forgets the colour, size and weight around it: Day 4's title and
  // words went dark on its dark card and the day titles thin (Angad's phone, 20 Oct). Every day is a white card now, text in a
  // table sets its own colour, size and weight, and dates and times aren't turned into underlined links
  await ep.setContent(prevHtml.replace(/^<!doctype html>/i, '').split(PUBLIC).join(APP), { waitUntil: 'load' });
  const qk = await ep.evaluate(() => {
    const cell = t => [...document.querySelectorAll('td')].find(td => td.textContent.trim() === t);
    const st = el => { const s = getComputedStyle(el); return s.color + ' ' + s.fontSize + ' ' + s.fontWeight; };
    const desc = [...document.querySelectorAll('div')].find(d => d.textContent.trim().startsWith('1st day on badge!'));
    return { mode: document.compatMode, title: st(cell('Sales Days').querySelector('.jkd')), coaching: st(cell('Sales Coaching').querySelector('.jkd')), desc: st(desc.querySelector('.jkd')) };
  });
  ok(qk.mode === 'BackCompat' && qk.title === 'rgb(34, 34, 43) 20px 900' && qk.coaching === qk.title && qk.desc === 'rgb(58, 57, 66) 15px 400' &&
    prevHtml.split('radial-gradient(130% 160% at 85% 0%').length === 2 && /<meta name="format-detection" content="date=no,address=no,email=no">/.test(prevHtml) &&
    /a\[x-apple-data-detectors\]\{color:inherit!important;text-decoration:none!important/.test(prevHtml),
    'iPhone Mail (quirks mode): Day 4 is a white card like the others, its title dark, 20px, heavy (' + qk.title + ') and its words dark (' + qk.desc + '); dates and times not underlined as links');
  await ep.close();
  await ap.locator('.sheet').screenshot({ path: SHOTS + '/34-welcome-email.png' });
  const mbOnb = (await getJson('/dev/mail')).length;
  await ap.click('#obgo'); await ap.waitForSelector('#onb .pill.green:has-text("Onboarded")');
  const wm = (await getJson('/dev/mail')).slice(mbOnb).find(m => m.to === 'adham@example.com');
  ok(wm && wm.via === 'gmail' && wm.subject === 'JUSS Marketing - Your Brand Ambassador Journey Begins!' && wm.from === 'rubal@jussmarketing.co.uk' && wm.name === 'Rubal Oshan | JUSS Marketing' &&
    !wm.bcc && !wm.replyTo && /FieldIQ/.test(wm.body) && /juss-playbook\.vercel\.app/.test(wm.body) && /reply GOT IT/.test(wm.body) &&
    /YOUR WEEK 1\nDay 1 · Monday 19th October: Induction Day, 1:30pm – 6:00pm/.test(wm.body) &&
    /1\. Activate your login first: look for the email from DataByte \(check Junk \/ Spam\) and tap its link to activate your account\. Then get FieldIQ through TFO's download page \(https:\/\/www\.tfo\.group\/fieldiqdownload; it isn't in the App Store search, use the link on that page\), sign in with that same email and your DataByte password/.test(wm.body) &&
    /FieldIQ says "Your account isn't activated yet"\? You haven't tapped the link in DataByte's email yet\. Can't find that email, or forgotten your password\? Reply to this email and we'll sort it\./.test(wm.body),
    'sent from rubal@jussmarketing.co.uk as "Rubal Oshan | JUSS Marketing" (replies go to Rubal; no BCC copy back, Angad 22 Oct), even though Angad pressed Send');
  ok((await api(admin, 'getCandidate', { id: adham.id })).onboard_email_by === 'Angad Oshan', 'saved: welcome email sent (who, when)');
  const huHref = await ap.getAttribute('#obwa', 'href'), hu = decodeURIComponent(huHref.split(/\?text=|[?&]body=/)[1] || '');
  ok(/^sms:\+447700900300/.test(huHref) && /^Hi Adham 👋 It's Angad from JUSS Marketing\./.test(hu) && /emailed your starter pack to adham@example\.com/.test(hu) && /JUSS Playbook/.test(hu) &&
    /It's from rubal@jussmarketing\.co\.uk\. Can't see it\? Check Spam or Promotions and tap Not spam/.test(hu) && /reply GOT IT/.test(hu) &&
    /1\. Tap the link in the email from \*?DataByte\*? \(check Junk\) to activate your account\n2\. Get FieldIQ through TFO's page \(iPhone: use the link on that page, the App Store search won't find it\): https:\/\/www\.tfo\.group\/fieldiqdownload\n3\. Sign in with that same email and your DataByte password/.test(hu) &&
    /⚠️ FieldIQ says \*?"Your account isn't activated yet"\*?\? You haven't tapped the link in DataByte's email yet\. Can't find that email, or forgotten your password\? Reply here and we'll sort it\./.test(hu),
    'once sent: a one-tap heads-up (by text: Adham isn\'t on WhatsApp) "just emailed your starter pack… from rubal@… check Spam / Promotions, tap Not spam… reply GOT IT"');
  ok(!/not set up yet/i.test(await ap.innerText('#onb')), 'after a send the card no longer says "not set up yet"');
  await ap.locator('#onb').screenshot({ path: SHOTS + '/36-onboarded.png' });
  const lp = await api(admin, 'onboardPreview', { id: jasId });
  ok(lp.from === 'Jess Grace <jess@linkmarketing.org.uk>' && !lp.notReady && /<b>Jess Grace<\/b>/.test(lp.html) && /Read your <b>Link Org Playbook<\/b>/.test(lp.html) &&
    /href="https:\/\/link-fr-playbook\.vercel\.app\/"[^>]*>📘 (<span[^>]*>)*Open my Link Org Playbook/.test(lp.html) && /3\. Read your Link Org Playbook: https:\/\/link-fr-playbook\.vercel\.app\//.test(lp.text),
    'LINK starter → from Jess (jess@linkmarketing.org.uk), signed Jess, with the Link Org Playbook as step 3 (after FieldIQ and the Pre-Coaching Module)');
  const jessT = await loginApi('jess@linkmarketing.org.uk');  // one sign-in for all of these (codes per person are limited)
  const jessPrev = await api(jessT, 'onboardPreview', { id: adham.id });
  ok(jessPrev.from === 'Jess Grace <jess@linkmarketing.org.uk>' && /<b>Jess Grace<\/b>/.test(jessPrev.html) && /^JUSS Marketing - /.test(jessPrev.subject),
    'Jess or Rubal can send either brand: Jess sending a JUSS starter\'s email → from her address, signed by her');
  // Signed under the other company: "In association with …" (Angad, 20 Oct); under her own, just the company
  const signOf = h => (/<b>[^<]+<\/b>(?:<\/span>)*<\/div><div[^>]*>(?:<span[^>]*>)*([^<]+)</.exec(h) || [])[1];
  ok(signOf(jessPrev.html) === 'In association with JUSS Marketing' && /Jess Grace\nIn association with JUSS Marketing$/.test(jessPrev.text) &&
    signOf(lp.html) === 'Link Marketing' && signOf(prevHtml) === 'JUSS Marketing',
    'Jess signing a JUSS email: "Jess Grace · In association with JUSS Marketing"; her own LINK email and Rubal\'s JUSS one: just the company');
  ok(lp.subject === 'Link Marketing - Your Brand Ambassador Journey Begins!' && /NDCS/.test(lp.html) && /Pre-Coaching Module/.test(lp.html) && /073110 27272/.test(lp.html) && /Day 3 · Wednesday 21st October/.test(lp.html) && /Practical Learning Day/.test(lp.html) && /Sales Days</.test(lp.html) && /Day 4 onwards · Thursday 22nd October/.test(lp.html) && /img\/logo-link\.png/.test(lp.html) && /Link Magazine/.test(lp.html),
    'LINK version: NDCS, the pre-coaching module, Day 3 timings, "Day 4 onwards" Sales Days like JUSS (Angad, 20 Oct), Link Magazine, LINK numbers');
  // Jess and Rubal, each sending as LINK and as JUSS (Angad, 20 Oct): the email carries that company's look throughout, from
  // the sender's own address, and the starter's own details (name, Day 1, their welcome link, in the same company)
  const rubT = await loginApi('rubal@jussmarketing.co.uk');
  const adTok = (/[?&]t=([^&]+)/.exec((await api(admin, 'getCandidate', { id: adham.id })).welcome_url) || [])[1];
  const LOOK = { LINK: ['logo-link.png', '#F15A24', 'Link Marketing', 'link-fr-playbook', 'maps.app.goo.gl/2wmckhXokt3KhCyE9'], JUSS: ['logo-juss.png', '#2BA9B8', 'JUSS Marketing', 'juss-playbook', 'maps.app.goo.gl/n2wTFyzScHLr1Voy9'] };
  const combos = [[jessT, 'Jess Grace', 'jess@linkmarketing.org.uk', 'LINK', 'Link Marketing'], [jessT, 'Jess Grace', 'jess@linkmarketing.org.uk', 'JUSS', 'In association with JUSS Marketing'],
    [rubT, 'Rubal Oshan', 'rubal@jussmarketing.co.uk', 'JUSS', 'JUSS Marketing'], [rubT, 'Rubal Oshan', 'rubal@jussmarketing.co.uk', 'LINK', 'In association with Link Marketing']];
  const comboOut = [];
  for (const [tok, nm, em, co, sign] of combos) {
    const p = await api(tok, 'onboardPreview', { id: adham.id, co }), L = LOOK[co], other = LOOK[co === 'LINK' ? 'JUSS' : 'LINK'];
    const good = p.co === co && p.subject === L[2] + ' - Your Brand Ambassador Journey Begins!' && p.from === nm + ' <' + em + '>' && signOf(p.html) === sign &&
      p.html.includes('img/logo-' + co.toLowerCase() + '.png') && !p.html.includes(other[0]) && p.html.includes(L[1]) && !p.html.includes(other[1]) && p.html.includes(L[3]) && p.html.includes(L[4]) &&
      /You're in, Adham/.test(p.html) && /Day 1 · Monday 19th October/.test(p.html) && !!adTok && p.html.includes('welcome-' + co.toLowerCase() + '.html?t=' + adTok);
    comboOut.push(nm.split(' ')[0] + ' as ' + co + (good ? ' ✓' : ' ✗'));
  }
  ok(comboOut.every(x => /✓$/.test(x)), 'each sender × company carries that company\'s look (logo, colours, Playbook, Maps, signature) and Adham\'s own details and welcome link: ' + comboOut.join(' · '));
  // A Tuesday starter: every date follows their own Day 1
  const tueM = JSON.parse((await post('/dev/eval', { js: "JSON.stringify(onboardEmail({ full_name: 'Tia Tuesday', email: 'tia@example.com', academy_date: '2026-10-27', welcome_token: 'tok123', company: 'LINK' }, { name: 'Jess Grace', email: 'jess@linkmarketing.org.uk' }, 'LINK'))" })).out);
  ok(/You're in, Tia/.test(tueM.html) && /Day 1 · Tuesday 27th October/.test(tueM.html) && /Day 4 onwards · Friday 30th October/.test(tueM.html) && /done before Tuesday/.test(tueM.html) && /Tuesday 27th October · 1:30 PM/.test(tueM.html) &&
    /welcome-link\.html\?t=tok123&n=Tia&d=2026-10-27/.test(tueM.html.replace(/&amp;/g, '&')) && tueM.to === 'tia@example.com',
    'a Tuesday starter\'s email: Day 1 Tuesday 27th → Day 4 Friday 30th, "done before Tuesday", their own welcome link with their name and date');
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.onbq');
  const onbq = await ap.innerText('.onbq');
  ok(/To onboard · 1/.test(onbq) && /Jasraj/.test(onbq) && !/Adham/.test(onbq) && /Onboarded/.test(await ap.innerText('.trow[data-cand="' + adham.id + '"]')),
    'Day 1 tab (admins): "🚀 To onboard · 1" (Jasraj); Adham shows 🚀 Onboarded');
  // Fiza's welcome emails: from her own address, as whichever company she has chosen
  const zT2 = await loginApi('recruitment@jussmarketing.co.uk');
  const zPj = await api(zT2, 'onboardPreview', { id: jasId, co: 'JUSS' });
  ok(zPj.from === 'Zara Iqbal <recruitment@jussmarketing.co.uk>' && /^JUSS Marketing - /.test(zPj.subject) && /<b>Zara Iqbal<\/b>/.test(zPj.html) && /JUSS Playbook/.test(zPj.html) &&
    /Can't send as recruitment@jussmarketing\.co\.uk yet/.test(zPj.notReady) && zPj.co === 'JUSS',
    'Fiza previewing Jasraj (LINK booker) as JUSS → JUSS email from recruitment@jussmarketing.co.uk, signed Fiza; flagged until Gmail can send as her address');
  ok((await api(admin, 'getCandidate', { id: jasId })).brand !== 'JUSS', 'a preview never changes anything');
  const aPj = await api(admin, 'onboardPreview', { id: jasId, co: 'JUSS' });
  ok(/^Link Marketing - /.test(aPj.subject) && aPj.from === 'Jess Grace <jess@linkmarketing.org.uk>', 'only the recruitment team choose the company (Angad still gets the LINK email from Jess)');
  await post('/dev/eval', { js: "globalThis.__sendAs = ['rubal@jussmarketing.co.uk', 'jess@linkmarketing.org.uk', 'recruitment@jussmarketing.co.uk']; CacheService.getScriptCache().remove('send_as'); 1" });
  ok((await api(zT2, 'me')).welcomeFrom.mine.email === 'recruitment@jussmarketing.co.uk' && (await api(zT2, 'me')).welcomeFrom.mine.ready, 'her card shows "From Zara Iqbal · recruitment@jussmarketing.co.uk", ready once Gmail can send as it');
  const mbZ = (await getJson('/dev/mail')).length;
  await api(zT2, 'onboardSend', { id: jasId, co: 'LINK' });
  const zm = (await getJson('/dev/mail')).slice(mbZ).find(m => m.to === 'jasraj@example.com');
  ok(zm && zm.from === 'recruitment@jussmarketing.co.uk' && zm.name === 'Zara Iqbal | Link Marketing' && !zm.bcc && zm.subject === 'Link Marketing - Your Brand Ambassador Journey Begins!' && /Link Org Playbook/.test(zm.body),
    'Fiza sends it as LINK → from recruitment@jussmarketing.co.uk as "Zara Iqbal | Link Marketing", no BCC copy back');
  ok(/Zara Iqbal\nIn association with Link Marketing$/.test(zm.body),
    'a JUSS address sending a LINK email signs "In association with Link Marketing" (as Rubal would)');

  // ── Monday 10:00: Jess / Rubal get "N starters to remind" → Day 1 tab → Send reminders (one tap each) → print the sign-in sheet ──
  await setTime('2026-10-19T09:55:00+01:00');
  const beforeRem = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await getJson('/dev/pushes')).slice(beforeRem).some(p => /to remind$/.test(p.body.headings.en)), 'no Day 1 reminder alert before 10:00');
  await setTime('2026-10-19T10:05:00+01:00');
  await post('/dev/run', { fn: 'keepWarm' });
  const remP = (await getJson('/dev/pushes')).slice(beforeRem).filter(p => /to remind$/.test(p.body.headings.en));
  const rmJ = remP.find(p => p.body.include_aliases.external_id.includes(jessId)), rmR = remP.find(p => p.body.include_aliases.external_id.includes(rubalId));
  ok(remP.length === 2 && rmJ && rmJ.body.headings.en === '🎓 Day 1 today: 1 starter to remind' && /Jasraj ✅/.test(rmJ.body.contents.en) && /\?c=remind$/.test(rmJ.body.web_url) &&
    rmR && /Adham ⏳/.test(rmR.body.contents.en) && /Not confirmed yet: Adham/.test(rmR.body.contents.en),
    '10:00 on Day 1 → Jess: "' + (rmJ ? rmJ.body.headings.en + ' | ' + rmJ.body.contents.en.replace(/\n/g, ' | ') : 'none') + '"; Rubal gets the JUSS starter (Adham)');
  const afterRem = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).length === afterRem, 'the 10:00 reminder alert goes once');
  const jr = await browser.newContext(PHONE); const jrp = await jr.newPage();
  await loginUi(jrp, 'jess@linkmarketing.org.uk', APP + 'index.html?c=remind');
  await jrp.waitForSelector('.sheet [data-r1]');
  ok(await jrp.$('.tabbar button.on[data-tab=academy]') && JSON.stringify(await jrp.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) === '["today","book","chase","academy","all","pay"]',
    'Jess taps it → the Day 1 tab with the send list already open');
  const remSheet = await jrp.innerText('.sheet');
  ok(/0 of 2 sent/.test(remSheet) && remSheet.indexOf('Jasraj') < remSheet.indexOf('Adham') && /TODAY · Monday 19 October/i.test(remSheet), 'send list: "0 of 2 sent", her LINK starters first');
  const remMsg = decodeURIComponent((await jrp.getAttribute('.sheet a.btn[data-r1="' + jasId + '"]', 'href')).split('?text=')[1]);
  ok(remMsg === 'Hi Jasraj,\n\nHope you are well.\n\nJust a quick reminder that you’re due to start your training today, Monday 19th October at 1:30 PM 🕜, with LINK Marketing\n\n' +
    '📍 Address:\n2nd Floor East, Automotive House,\nGrays Place, Slough, SL2 5AF.\nhttps://maps.app.goo.gl/f4pkh222EHHTyQSM9\n\n' +
    'Please aim to arrive 10 minutes early ⏰ and let us know if you have any questions 😊\n\nKindly reply ‘Yes’ to confirm your attendance ✅\nWe look forward to seeing you! 👋\n\n' +
    'Thanks\nKind Regards\nJess Grace\nIn Association with LINK Marketing',
    'the reminder in Jess / Rubal\'s words: "' + remMsg.replace(/\n+/g, ' | ') + '"');
  // 💬 WhatsApp and 📱 Text on every row, in that order (17 Dec 2026: was "Send" with "Text instead" under it); the filled one is the one to use
  const pairOf = id => jrp.$$eval('.sheet a.btn[data-r1="' + id + '"]', l => l.map(a => a.textContent.trim() + (a.classList.contains('alt') ? ' (outlined)' : '')).join(' | '));
  const adhamSend = await jrp.getAttribute('.sheet a.btn:not(.alt)[data-r1="' + adham.id + '"]', 'href');
  ok(/^sms:/.test(adhamSend) && /maps\.app\.goo\.gl\/zeP4MjS2hMJzB9V9A/.test(decodeURIComponent(adhamSend)) && /Kindly reply ‘Yes’/.test(decodeURIComponent(adhamSend)) &&
    await pairOf(jasId) === '💬 WhatsApp | 📱 Text (outlined)' && await pairOf(adham.id) === '💬 WhatsApp (outlined) | 📱 Text' && !/Text instead|💬 Send/.test(remSheet),
    'each row has 💬 WhatsApp and 📱 Text; Adham isn\'t on WhatsApp → 📱 Text is the filled one, with the JUSS Maps pin');
  const adhamRem = decodeURIComponent(adhamSend);
  ok(/at 1:30 PM 🕜, with JUSS Marketing\n/.test(adhamRem) && /In Association with JUSS Marketing$/.test(adhamRem) && !/LINK|Link Marketing/.test(adhamRem),
    'Adham\'s reminder names JUSS Marketing only (his company), Jasraj\'s LINK only: never both');
  await shot(jrp, '29-day1-reminders');
  for (const id of [jasId, adham.id]) await jrp.$eval('.sheet a.btn:not(.alt)[data-r1="' + id + '"]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  await jrp.waitForFunction(() => /2 of 2 sent/.test(document.getElementById('d1prog').textContent));
  let jR = null; for (let i = 0; i < 25 && !(jR && jR.day1_reminded_at); i++) { jR = await api(admin, 'getCandidate', { id: jasId }); if (!jR.day1_reminded_at) await new Promise(r => setTimeout(r, 200)); }
  ok(jR.day1_reminded_by === 'Jess Grace' && /^2026-10-19 /.test(jR.day1_reminded_at), 'each tap ticks them off ("2 of 2 sent") and saves who sent it and when');
  await jrp.click('#d1done');
  await jrp.waitForSelector('[data-remall="2026-10-19"]');
  ok(/Send reminders · 2\/2/.test(await jrp.textContent('[data-remall="2026-10-19"]')) && /Reminded/.test(await jrp.innerText('#page')), 'the Day 1 tab shows 2/2 reminded');
  ok(!(await jrp.$('[data-yes="' + jasId + '"]')) && await jrp.$('[data-yes="' + adham.id + '"]'), '"👍 They replied Yes" on anyone not confirmed yet (Adham), not on Jasraj (already confirmed)');
  await jrp.click('[data-yes="' + adham.id + '"]');
  await jrp.waitForFunction(() => /2 expected · 2 confirmed/.test(document.getElementById('page').innerText));
  const adYes = await api(admin, 'getCandidate', { id: adham.id });
  ok(!!adYes.academy_confirmed_at && !(await jrp.$('[data-yes="' + adham.id + '"]')) && await jrp.textContent('#abTitle') === 'Day 1',
    'Adham replies "Yes" on WhatsApp → one tap → confirmed in the app too ("2 expected · 2 confirmed"), no page change');
  let noYes = null; try { await api(nathan, 'markConfirmed', { id: adham.id }); } catch (e) { noYes = e.message; }
  ok(/No access/.test(noYes), 'only admins or their booker can mark someone confirmed');
  const pdl = await pdfDl(jrp, '[data-pdf="2026-10-19"]');
  const pdfPath = `${SHOTS}/30-day1-signin.pdf`; await pdl.saveAs(pdfPath);
  const pdfRaw = fs.readFileSync(pdfPath, 'latin1');
  ok(pdl.suggestedFilename() === 'New Starts List 19.10.2026.pdf' && /^%PDF-1\.4/.test(pdfRaw) && /%%EOF\s*$/.test(pdfRaw) && /\/Title \(New Starts List 19\.10\.2026\)/.test(pdfRaw),
    '📄 New Starts List → "New Starts List 19.10.2026.pdf" (the PDF\'s own title too)');
  let pdfTxt = '';
  try { pdfTxt = require('child_process').execFileSync('pdftotext', ['-enc', 'UTF-8', '-layout', pdfPath, '-'], { encoding: 'utf8' }); } catch (e) { pdfTxt = pdfRaw; }
  ok(/New Starts List 19\.10\.2026/.test(pdfTxt) && /BA Academy Day 1 · Monday 19 October 2026 · 1:30pm/.test(pdfTxt) && /Adham Soliman/.test(pdfTxt) && /Jasraj Bhuller/.test(pdfTxt) &&
    /2 expected · JUSS 1 · LINK 1 · 2 confirmed/.test(pdfTxt) && /Arrived: ______ of 2/.test(pdfTxt) && /shred it after Day 1/.test(pdfTxt) && /Page 1 of 1/.test(pdfTxt),
    'the PDF is a real sign-in sheet: names, mobiles, booker, confirmed, an Arrived box to tick, totals, "shred after Day 1"');
  // Closed by, right after Booked by (Angad, 25 Oct): whoever logged "Academy booked" on the call
  const closer = c => { let l = []; try { l = JSON.parse(c.outcome_log || '[]'); } catch (e) { l = []; } const e = (Array.isArray(l) ? l : []).filter(x => x.o === 'Academy booked').pop(); return (e && e.by) || c.outcome_by || ''; };
  const shortN = n => { const w = String(n).split(' '); return w[0] + (w[1] ? ' ' + w[1][0] + '.' : ''); };
  const adC = await api(admin, 'getCandidate', { id: adham.id }), jaC = await api(admin, 'getCandidate', { id: jasId });
  ok(closer(adC) && closer(jaC) && /Booked by\s+Closed by\s+Confirmed/.test(pdfTxt) && pdfTxt.includes(shortN(closer(adC))) && pdfTxt.includes(shortN(closer(jaC))),
    'Closed by, right after Booked by: who logged "Academy booked" on the call (Adham: ' + closer(adC) + ', Jasraj: ' + closer(jaC) + ')');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', pdfPath, `${SHOTS}/30-day1-signin`]); } catch (e) { /* no renderer here */ }
  await jr.close();

  // ── 8. Check-in outside hours: accepted, flagged amber for admins only ──
  await setTime('2026-10-19T21:00:00+01:00');
  const owl = await ci({ full_name: 'Night Owl', mobile: '07700900111', email: 'n@example.com', booker_id: fiza.id });
  ok(!!owl.id, 'check-in after 17:00 still goes through (candidate just sees "checked in")');
  ok((await api(admin, 'getCandidate', { id: owl.id })).flags.some(f => /outside office hours/.test(f.text)), 'admin sees amber "checked in at 21:00 (outside office hours)"');

  // Day 1: tick who turned up → the real show-up rate
  await ap.goto(APP + 'index.html?c=academy');
  await ap.waitForSelector('[data-d1="arrived"][data-id="' + jasId + '"]');
  ok(/Monday 19 October · TODAY/i.test(await ap.innerText('#page')), 'on the day it says TODAY with Arrived / No-show for each starter');
  ok((await ap.innerText('.trow[data-cand="' + jasId + '"] .sub')).includes('closed by ' + closer(jaC)), 'each starter on the Day 1 tab: "booked by … · closed by ' + closer(jaC) + '"');
  await ap.click('[data-d1="arrived"][data-id="' + jasId + '"]');
  await ap.waitForSelector('[data-d1="arrived"][data-id="' + jasId + '"].green');
  await ap.click('[data-d1="no_show"][data-id="' + adham.id + '"]');
  await ap.waitForSelector('[data-d1="no_show"][data-id="' + adham.id + '"].red');
  const jD1 = await api(admin, 'getCandidate', { id: jasId }), aD1 = await api(admin, 'getCandidate', { id: adham.id });
  ok(jD1.day1_status === 'arrived' && jD1.day1_by === 'Angad Oshan' && aD1.day1_status === 'no_show', 'saved on their row in the Sheet: Jasraj arrived, Adham no-show (with who marked it and when)');
  ok(/1 arrived · 1 no-show/.test(await ap.innerText('#page')), 'the day\'s count updates: "… 1 arrived · 1 no-show"');
  const monIds = (await api(admin, 'academyList', {})).items.filter(c => c.academy_date === '2026-10-19').map(c => c.id);
  const monRows = (await ap.$$eval('.trow[data-cand]', els => els.map(e => ({ id: e.dataset.cand, green: e.classList.contains('arrived') })))).filter(x => monIds.includes(x.id));
  ok(monRows.find(x => x.id === jasId).green && !monRows.find(x => x.id === adham.id).green && monRows[0].id === adham.id && monRows[monRows.length - 1].id === jasId,
    'arrived rows turn light green (Jasraj); JUSS on top, LINK below (Angad, 25 Oct: "always"): Adham (JUSS, no-show) above Jasraj (LINK)');
  const grpHeads = await ap.$$eval('.d1grp', l => l.map(e => e.innerText.replace(/\s+/g, ' ').trim()));
  ok(grpHeads.length >= 2 && grpHeads.every(x => /^(JUSS|LINK) .+ · \d+$/.test(x)), 'each booker\'s starters under a heading with how many (Angad, 30 Oct): ' + grpHeads.join(' / '));
  // The rule itself, straight from the app's source (the page keeps its functions to itself)
  const d1Src = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'JS.html'), 'utf8');
  const d1Order = new Function(d1Src.match(/function d1Order\(list\) \{[\s\S]*?\n\}/)[0] + '\n' + d1Src.match(/function d1Grp\(c\) \{[^\n]*\}/)[0] + '\nreturn d1Order;')();
  const ord = d1Order([
    { full_name: 'Lena Link', company: 'LINK', academy_date: '2026-10-19' }, { full_name: 'Zed Juss', company: 'JUSS', academy_date: '2026-10-20' },
    { full_name: 'Amy Juss', company: 'JUSS', academy_date: '2026-10-19', day1_status: 'no_show' }, { full_name: 'Bob Juss', company: 'JUSS', academy_date: '2026-10-19' },
    { full_name: 'Al Link', company: 'LINK', academy_date: '2026-10-20' }]).map(c => c.full_name).join(', ');
  ok(ord === 'Bob Juss, Zed Juss, Amy Juss, Lena Link, Al Link', 'the order, always: JUSS then LINK; in each, Monday then Tuesday, by name, no-shows at the bottom (' + ord + ')');
  // Each booker's together (Angad, 30 Oct: Nathan's were "three on top and one at the bottom"): the Office first, then whoever
  // booked the most, no booker last; in each booker's, Monday then Tuesday, by name, their no-shows last
  const C = (full_name, booker_name, extra) => Object.assign({ full_name, booker_name, company: 'JUSS', academy_date: '2026-11-02' }, extra || {});
  const byB = d1Order([C('Aatif Ahmed', 'Nathan Mcgrath'), C('DéJa Payne', 'Hasini Yadavelly'), C('Arifah Akthar', 'Nathan Mcgrath', { day1_status: 'no_show' }),
    C('Hibba Bukhari', 'Hasini Yadavelly'), C('Joell Nare', 'Nathan Mcgrath'), C('Muhsin Farah', 'Rubal Oshan', { office: true }), C('Zed Nobody', ''),
    C('Jaouad Sadiki', 'Megan Hyrre', { office: true }), C('Yaesha Patel', 'Nathan Mcgrath', { academy_date: '2026-11-03' }), C('Erjon Hiseni', 'Zayaan Adil'),
    C('Kamran Ahmadzai', 'Hasini Yadavelly'), C('Amal Ismail', 'Hanad Omar', { company: 'LINK' }), C('Abubakar Mohamed', 'Fiza Iqbal', { company: 'LINK', office: true })])
    .map(c => c.full_name.split(' ')[0]).join(', ');
  ok(byB === 'Jaouad, Muhsin, Aatif, Joell, Yaesha, Arifah, DéJa, Hibba, Kamran, Erjon, Zed, Abubakar, Amal',
    'each booker\'s together: JUSS Office (Megan\'s, Rubal\'s), Nathan 4 (Monday, Tuesday, his no-show last), Hasini 3, Zayaan 1, no booker; then LINK Office, Hanad (' + byB + ')');
  const pdl2 = await pdfDl(ap, '[data-pdf="2026-10-19"]');
  const pdf2 = `${SHOTS}/30-day1-ticked.pdf`; await pdl2.saveAs(pdf2);
  const raw2 = fs.readFileSync(pdf2, 'latin1');
  ok(raw2.indexOf('(Adham Soliman)') > 0 && raw2.indexOf('(Adham Soliman)') < raw2.indexOf('(Jasraj Bhuller)') && /\(No-show\) Tj/.test(raw2) && /0\.88 0\.96 0\.9 rg/.test(raw2) &&
    /JUSS 1 · LINK 1/.test(raw2) && /1\.5 w/.test(raw2) && /1 arrived · 1 no-show/.test(raw2) && /Arrived: 1 of 2  ·  No-show: 1/.test(raw2),
    'the New Starts List PDF matches the screen: JUSS on top (Adham, "No-show"), a line, then LINK (Jasraj, green "Yes"); "JUSS 1 · LINK 1", "Arrived: 1 of 2 · No-show: 1"');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', pdf2, `${SHOTS}/30-day1-ticked`]); } catch (e) { /* no renderer here */ }
  await shot(ap, '28-day1-arrivals', true);
  const abdT = await loginApi('abdullahi@example.com');
  const abdD1 = (await api(abdT, 'academyList', {})).items.find(c => c.id === adham.id);
  ok(abdD1 && abdD1.day1_status === 'no_show' && (await api(abdT, 'chaseList', {})).items.some(c => c.id === adham.id && c.leak === 'noshow'),
    'a no-show stays in that Day 1\'s list, and is on Chase for their booker to rebook (their Do now), from the moment it\'s ticked (Angad, 11 Nov)');
  const adQ = '.trow[data-cand="' + adham.id + '"] .quick';
  ok(await ap.$(adQ + ' [data-out]') && /Rebook/.test(await ap.innerText(adQ)), 'Day 1 tab: the no-show gets Call / WhatsApp / Rebook right there');
  await ap.click('[data-d1="no_show"][data-id="' + adham.id + '"]');
  await ap.waitForSelector('[data-d1="no_show"][data-id="' + adham.id + '"].ghost');
  ok((await api(admin, 'getCandidate', { id: adham.id })).day1_status === '', 'tap again to undo a mistake');
  await api(admin, 'markDay1', { id: adham.id, status: 'no_show' });
  const reb = await api(abdT, 'saveOutcome', { id: adham.id, outcome: 'Academy booked', academy_date: '2026-10-26', outcome_notes: 'missed the train' });
  const rebD1 = (await api(abdT, 'academyList', {})).items.find(c => c.id === adham.id);
  ok(reb.day1_status === '' && !reb.academy_confirmed_at && rebD1 && rebD1.academy_date === '2026-10-26' && !rebD1.day1_status && !rebD1.academy_confirmed_at,
    'rebooking (new Day 1 date) clears the no-show; on the Day 1 tab for 26 Oct, to be confirmed again');
  ok(reb.outcome_late === '', 'rebooking a no-show the next week doesn\'t make his outcome (logged on time) LATE: last week\'s late count stays as it was');
  await api(abdT, 'saveOutcome', { id: adham.id, outcome: 'Academy booked', academy_date: '2026-10-19', outcome_notes: '' });
  // Starting Tuesday instead: a third button on the day moves their Day 1 (off Monday's list and its PDF, onto Tuesday's)
  await ap.goto(APP + 'index.html?c=academy');
  const tueB = '[data-d1="next_day"][data-id="' + adham.id + '"]';
  await ap.waitForSelector(tueB);
  ok(/📅 Tuesday/.test(await ap.textContent(tueB)), 'a third button on the day: Arrived · No-show · "📅 Tuesday"');
  // The tap asks on a sheet that stays until it's answered (24 Nov: it was a second tap on the same button inside four seconds,
  // and a tap that came later was lost without a word)
  await ap.click(tueB); await ap.waitForSelector('.d1ask[data-kind="move"] #d1yes');
  ok(/Move to Tuesday\?/.test(await ap.innerText('.d1ask')) && /Yes, move Adham to Tuesday/.test(await ap.textContent('#d1yes')) && /📅 Tuesday/.test(await ap.textContent(tueB)) &&
    (await api(admin, 'getCandidate', { id: adham.id })).academy_date === '2026-10-19', 'the tap asks on a sheet: "📅 Move to Tuesday?" · "📅 Yes, move Adham to Tuesday" (nothing moved yet)');
  await ap.click('#d1yes');
  await ap.waitForFunction(() => /Tuesday 20 October · TOMORROW/i.test(document.getElementById('page').innerText));
  const tue = await api(admin, 'getCandidate', { id: adham.id });
  ok(tue.academy_date === '2026-10-20' && !tue.day1_status && !(await api(admin, 'academyList', {})).items.some(c => c.id === adham.id && c.academy_date === '2026-10-19'),
    'Yes moves Adham\'s Day 1 to Tue 20 Oct: on Tuesday\'s list to tick there, off Monday\'s (and its PDF)');
  await shot(ap, '28b-day1-moved-to-tuesday', true);
  // One New Starts List for the week (one 📄 for the week, under ‹ ›), each person with their start day
  const wkPdf = async x => {
    const d = await pdfDl(ap, '[data-pdf="' + x + '"]');
    const pth = `${SHOTS}/31-week-starts-${x}.pdf`; await d.saveAs(pth);
    return { name: d.suggestedFilename(), raw: fs.readFileSync(pth, 'latin1'), pth: pth };
  };
  ok((await ap.$$('[data-pdf]')).length === 1 && !(await ap.$('[data-pdf="2026-10-20"]')), 'one 📄 New Starts List for the week (not one per day)');
  const pMon = await wkPdf('2026-10-19');
  const facts = p => [p.name, /Monday 19 & Tuesday 20 October 2026/.test(p.raw), /2 expected \\\(Mon 19 Oct: 1 · Tue 20 Oct: 1\\\)/.test(p.raw),
    /\(Starts\) Tj/.test(p.raw), /\(Mon 19 Oct\) Tj/.test(p.raw), /\(Tue 20 Oct\) Tj/.test(p.raw), p.raw.indexOf('(Adham Soliman)') > 0 && p.raw.indexOf('(Adham Soliman)') < p.raw.indexOf('(Jasraj Bhuller)')].join('|');
  ok(facts(pMon) === 'New Starts List 19.10.2026.pdf|true|true|true|true|true|true',
    'the week\'s 📄 New Starts List has Monday\'s and Tuesday\'s starters: "Monday 19 & Tuesday 20 October 2026", "2 expected (Mon 19 Oct: 1 · Tue 20 Oct: 1)", a Starts column; JUSS first (Adham, Tue 20 Oct), then LINK (Jasraj, Mon 19 Oct)');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', pMon.pth, `${SHOTS}/31-week-starts`]); } catch (e) { /* no renderer here */ }
  const monB = '[data-d1="prev_day"][data-id="' + adham.id + '"]';
  await ap.waitForSelector(monB);
  ok(/📅 Monday/.test(await ap.textContent(monB)) && !(await ap.$('[data-d1="next_day"][data-id="' + adham.id + '"]')), 'on Tuesday\'s list he has "📅 Monday" instead, to undo it');
  await ap.click(monB); await ap.click('.d1ask[data-kind="move"] #d1yes');  // "Move to Monday?" → Yes
  await ap.waitForFunction(() => !/Tuesday 20 October/i.test(document.getElementById('page').innerText));
  const backMon = await api(admin, 'getCandidate', { id: adham.id });
  ok(backMon.academy_date === '2026-10-19' && !backMon.day1_status, '📅 Monday, then Yes, puts him back on Monday\'s list');

  // ── Day 1: campaign (FR / HF), search, sort by name, one campaign (Angad, 26 Oct) ──
  const campOf = id => ap.$eval('.trow[data-cand="' + id + '"] [data-campsw] button.on', b => b.textContent);
  ok(await campOf(jasId) === 'FR' && await campOf(adham.id) === 'HF', 'each starter starts on their company\'s campaign (JUSS = HF, LINK = FR): Jasraj (LINK) FR, Adham (JUSS) HF');
  // Placed on Day 1 (Angad, 27 Oct: his 26 Oct list had 6 JUSS starters in FR): one tap, saved
  const campSaved = async (id, k) => { for (let i = 0; i < 40; i++) { if ((await api(admin, 'getCandidate', { id: id })).campaign === k) return true; await new Promise(r => setTimeout(r, 150)); } return false; };
  await ap.click('.trow[data-cand="' + adham.id + '"] [data-campsw] button[data-camp="FR"]');
  await ap.waitForFunction(id => { const b = document.querySelector('.trow[data-cand="' + id + '"] [data-campsw] button.on'); return b && b.textContent === 'FR'; }, adham.id);
  ok(await campSaved(adham.id, 'FR') && /FR\s*2/.test(await ap.textContent('[data-d1camp="FR"]')) && await ap.$('.trow.campFR[data-cand="' + adham.id + '"]'),
    'one tap on FR moves Adham (JUSS) to FR: saved, his row goes FR purple, the FR chip counts him (FR 2)');
  // …and the company he's joining moves with it (Angad, 28 Oct: Ellexie, booked by a LINK booker and moved to JUSS, still
  // showed Link Marketing, so her welcome email and texts would have gone out as LINK)
  const joinsNow = async id => { const c = await api(admin, 'getCandidate', { id: id }); return [c.brand, (await api(admin, 'onboardPreview', { id: id })).co, c.company].join(' '); };
  const toastSays = re => ap.waitForFunction(r => new RegExp(r).test(document.getElementById('toast').textContent), re.source, { timeout: 5000 }).then(() => true, () => false);
  const appSrc = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'JS.html'), 'utf8'), fnSrc = re => appSrc.match(re)[0];
  const joinLineOf = new Function(fnSrc(/function brandCo\(c\) \{[^\n]*\}/) + '\n' + fnSrc(/function brandOf\(c\) \{[^\n]*\}/) + '\n' + fnSrc(/function joinLine\(c\) \{[\s\S]*?\n\}/) + '\nreturn joinLine;')();
  const adFR = await api(admin, 'getCandidate', { id: adham.id });
  ok(await joinsNow(adham.id) === 'LINK LINK JUSS' && await toastSays(/Adham → FR · joins LINK Marketing/) && /Joining <span class="co LINK">LINK<\/span> · FR · messages and welcome email from LINK Marketing/.test(joinLineOf(adFR)),
    'placed in FR, Adham joins LINK: his welcome email, welcome page and messages come from LINK, his page says "🏢 Joining LINK · FR", the toast says so; his booker\'s company (pay, lists) stays JUSS');
  await ap.click('.trow[data-cand="' + adham.id + '"] [data-campsw] button[data-camp="HF"]');
  ok(await campSaved(adham.id, 'HF') && await joinsNow(adham.id) === 'JUSS JUSS JUSS' && joinLineOf(await api(admin, 'getCandidate', { id: adham.id })) === '',
    '…and HF moves him back: JUSS again, and no "Joining" line (same as his booker\'s)');
  // Their default, lit already: a tap saves it (it sets the company they join too)
  ok((await api(admin, 'getCandidate', { id: jasId })).campaign === '', '(Jasraj: no placement saved yet, FR lit as his company\'s)');
  await ap.click('.trow[data-cand="' + jasId + '"] [data-campsw] button[data-camp="FR"]');
  ok(await campSaved(jasId, 'FR') && await toastSays(/Jasraj → FR · joins LINK Marketing/), 'a tap on the FR already lit saves it ("Jasraj → FR · joins LINK Marketing")');
  await api(admin, 'setCampaign', { id: jasId, campaign: '' });
  // A LINK starter moved to HF (Ellexie's case), and a booker corrected afterwards
  await api(admin, 'setCampaign', { id: jasId, campaign: 'HF' });
  const jasHF = await joinsNow(jasId);
  await api(admin, 'setCampaign', { id: jasId, campaign: '' });
  const jasBack = await joinsNow(jasId), jasWas = (await api(admin, 'getCandidate', { id: jasId })).booker_id;
  await api(admin, 'reassignBooker', { id: jasId, booker_id: abd.id });
  const jasAbd = await joinsNow(jasId);
  await api(admin, 'reassignBooker', { id: jasId, booker_id: jasWas }); await api(admin, 'setCampaign', { id: jasId, campaign: 'FR' });
  await api(admin, 'reassignBooker', { id: jasId, booker_id: abd.id });
  const jasPlaced = await joinsNow(jasId);
  await api(admin, 'reassignBooker', { id: jasId, booker_id: jasWas }); await api(admin, 'setCampaign', { id: jasId, campaign: '' });
  ok(jasHF === 'JUSS JUSS LINK' && jasBack === ' LINK LINK' && jasAbd === ' JUSS JUSS' && jasPlaced === 'LINK LINK JUSS' && await joinsNow(jasId) === ' LINK LINK',
    'Jasraj (LINK) moved to HF joins JUSS; blank = his booker\'s company again; a booker corrected to a JUSS booker moves him to JUSS, unless he\'s placed (FR keeps him LINK)');
  // Once, for everyone placed before this (Ellexie): the company follows the placement, unless their welcome email has gone
  const rawC = (id, f) => post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${id}')), was = { campaign: c.campaign, brand: c.brand, onboard_email_at: c.onboard_email_at };
    Object.assign(c, ${JSON.stringify(f)}); writeRow('Candidates', c); return JSON.stringify(was); })()` }).then(r => JSON.parse(r.out));
  const adRaw = await rawC(adham.id, { campaign: 'FR', brand: 'JUSS', onboard_email_at: '' }), jasRaw = await rawC(jasId, { campaign: 'HF', brand: 'LINK', onboard_email_at: '2026-10-19 12:00:00' });
  await post('/dev/eval', { js: "PropertiesService.getScriptProperties().deleteProperty('BRAND_FOLLOWS_PLACEMENT'); brandFollowsPlacement(); brandFollowsPlacement(); 'ok'" });
  const bfpLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'brand' && /\(follows their (FR|HF) placement\)/.test(r[4]));
  const adFix = await api(admin, 'getCandidate', { id: adham.id }), jasKept = await api(admin, 'getCandidate', { id: jasId });
  await rawC(adham.id, adRaw); await rawC(jasId, jasRaw);
  ok(adFix.brand === 'LINK' && jasKept.brand === 'LINK' && bfpLog.length === 1 && bfpLog[0][3] === adham.id && bfpLog[0][4] === 'LINK (follows their FR placement)',
    'once, for everyone already placed: Adham (placed in FR, welcome email not sent) now joins LINK; Jasraj (welcome email already sent) is left as sent; one Log line');
  // Once (Angad, 29 Oct: Aatif): a company that came from a tap goes back to their booker's, for everyone still to come
  const rawSet = (id, f) => post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${id}')), f = ${JSON.stringify(f)}, was = {};
    Object.keys(f).forEach(k => { was[k] = c[k]; }); Object.assign(c, f); writeRow('Candidates', c); return JSON.stringify(was); })()` }).then(r => JSON.parse(r.out));
  const tapDay = (await post('/dev/eval', { js: 'todayStr()' })).out;
  const tapF = { campaign: '', onboard_email_at: '', booking_id: '' };
  const adW = await rawSet(adham.id, Object.assign({ brand: 'LINK', academy_date: tapDay }, tapF)), jasW = await rawSet(jasId, Object.assign({ brand: 'JUSS', academy_date: '2026-01-05' }, tapF));
  await post('/dev/eval', { js: "PropertiesService.getScriptProperties().deleteProperty('BRAND_TAP_UNDONE_2'); brandTapUndone(); brandTapUndone(); 'ok'" });
  const btLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'brand' && /a tap on (LINK|JUSS) was for that message only/.test(r[4]));
  const adTap = await api(admin, 'getCandidate', { id: adham.id }), jasTap = await api(admin, 'getCandidate', { id: jasId });
  await rawSet(adham.id, adW); await rawSet(jasId, jasW);
  ok(!adTap.brand && jasTap.brand === 'JUSS' && btLog.length === 1 && btLog[0][3] === adham.id && btLog[0][4] === "LINK → JUSS (their booker's: a tap on LINK was for that message only)",
    'once, for the taps saved before 29 Oct: Adham (JUSS booker, LINK from a tap, Day 1 today) is JUSS again; Jasraj (Day 1 gone) reads as it happened; one Log line');
  await ap.click('[data-d1camp="FR"]'); await ap.waitForSelector('[data-d1camp="FR"].on');
  ok(await ap.$('.trow[data-cand="' + jasId + '"]') && !(await ap.$('.trow[data-cand="' + adham.id + '"]')) && /FR only · 1 expected/.test(await ap.innerText('#page')),
    'the FR chip: only the FR starters (Jasraj), "FR only · 1 expected"');
  await ap.click('[data-d1camp="HF"]'); await ap.waitForSelector('[data-d1camp="HF"].on');
  ok(!(await ap.$('.trow[data-cand="' + jasId + '"]')) && await ap.$('.trow[data-cand="' + adham.id + '"]') && /HF\s*1/.test(await ap.textContent('[data-d1camp="HF"]')),
    'the HF chip: only Adham (the chip says how many: HF 1)');
  await ap.click('[data-d1camp=""]'); await ap.waitForSelector('[data-d1camp=""].on');
  await ap.fill('#d1q', 'jas');
  ok(await ap.isVisible('.trow[data-cand="' + jasId + '"]') && await ap.isHidden('.trow[data-cand="' + adham.id + '"]'), 'search "jas": only Jasraj');
  await ap.fill('#d1q', '0770 0900 300');
  ok(await ap.isHidden('.trow[data-cand="' + jasId + '"]') && await ap.isVisible('.trow[data-cand="' + adham.id + '"]'), 'search by mobile ("0770 0900 300"): only Adham');
  await ap.fill('#d1q', ''); ok(await ap.isVisible('.trow[data-cand="' + jasId + '"]') && await ap.isVisible('.trow[data-cand="' + adham.id + '"]'), 'cleared: everyone');
  await ap.evaluate(() => { const d = document.querySelector('.d1search'); if (d) d.scrollIntoView({ block: 'start' }); window.scrollBy(0, -80); });
  await ap.screenshot({ path: SHOTS + '/31c-day1-tools.png' });
  await ap.click('[data-d1sort="az"]'); await ap.waitForSelector('[data-d1sort="az"].on');
  const azDl = await pdfDl(ap, '[data-pdf="2026-10-19"]'), azPath = `${SHOTS}/31-az.pdf`; await azDl.saveAs(azPath);
  const azRaw = fs.readFileSync(azPath, 'latin1');
  ok(/\(Camp\) Tj/.test(azRaw) && /\(FR\) Tj/.test(azRaw) && /\(HF\) Tj/.test(azRaw) && !/1\.5 w/.test(azRaw) && azRaw.indexOf('(Adham Soliman)') < azRaw.indexOf('(Jasraj Bhuller)'),
    'Name A–Z → the New Starts List follows it (no JUSS / LINK line), with a Camp column (FR / HF)');
  await ap.click('[data-d1sort=""]');
  // The rules, with starters that tell the orders apart
  const jsSrc = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'JS.html'), 'utf8');
  const grab = re => jsSrc.match(re)[0];
  const viewWith = new Function('S', grab(/function campaignOf\(c\) \{[^\n]*\}/) + '\n' + grab(/function d1Order\(list\) \{[\s\S]*?\n\}/) + '\n' + grab(/function d1Grp\(c\) \{[^\n]*\}/) + '\n' + grab(/function d1View\(list\) \{[\s\S]*?\n\}/) + '\nreturn d1View;');
  const four = [{ full_name: 'Zed Juss', company: 'JUSS', academy_date: '2026-10-19' }, { full_name: 'Amy Link', company: 'LINK', academy_date: '2026-10-19' },
    { full_name: 'Bob Juss', company: 'JUSS', academy_date: '2026-10-19', campaign: 'FR' /* placed in FR on Day 1 */ }, { full_name: 'Cal Link', company: 'LINK', academy_date: '2026-10-19', day1_status: 'no_show' }];
  const nm = l => l.map(c => c.full_name).join(', ');
  ok(nm(viewWith({})(four)) === 'Bob Juss, Zed Juss, Amy Link, Cal Link' && nm(viewWith({ d1Sort: 'az' })(four)) === 'Amy Link, Bob Juss, Zed Juss, Cal Link' &&
    nm(viewWith({ d1Camp: 'FR' })(four)) === 'Bob Juss, Amy Link, Cal Link' && nm(viewWith({ d1Camp: 'HF' })(four)) === 'Zed Juss',
    'the rules: JUSS · LINK (default) / Name A–Z (no-shows still last) / FR = the LINK starters and anyone placed in FR (Bob, JUSS) / HF = the rest of JUSS');
  let gone = null; try { await api(admin, 'markDay1', { id: jasId, status: 'prev_day' }); } catch (e) { gone = e.message; }
  ok(/already gone/.test(gone), 'never onto a day that has gone (Monday → Sunday refused)');
  await api(admin, 'markDay1', { id: adham.id, status: 'arrived' });
  // Call log: every response logged, who and when (not just the latest)
  const adLog = JSON.parse((await api(admin, 'getCandidate', { id: adham.id })).outcome_log || '[]');
  ok(adLog.length === 3 && adLog.every(e => e.o === 'Academy booked' && e.by === 'Abdullahi Ahmed' && /^2026-10-\d\d \d\d:\d\d$/.test(e.at)) && adLog[1].d === '2026-10-26' && adLog[1].n === 'missed the train' && adLog[2].d === '2026-10-19',
    'call log saved: all 3 of Abdullahi\'s responses on Adham, each with day + time, Day 1 date and notes');
  await ap.goto(APP + 'index.html?c=' + adham.id); await ap.waitForSelector('#out .calllog');
  const clRows = await ap.$$eval('#out .calllog .sl-r', r => r.map(x => x.innerText.replace(/\n+/g, ' | ')));
  ok(clRows.length === 3 && /^Academy booked · Day 1 Mon 19 Oct \| Abdullahi Ahmed · \w{3} \d+ Oct \d\d:\d\d/.test(clRows[0]) && /Day 1 Mon 26 Oct \| Abdullahi Ahmed · \w{3} \d+ Oct \d\d:\d\d · LATE \| missed the train$/.test(clRows[1]) && !(await ap.$('#out #logged')),
    'their page, Outcome: "📞 Call log", newest first, each with who, day and time: ' + clRows.join(' / '));
  await ap.locator('#out .calllog').screenshot({ path: SHOTS + '/39-call-log.png' });
  // Outcomes logged before the call log existed: rebuilt from the Log. Like the live Log tab, its times read back as dates.
  await post('/dev/eval', { js: `(() => { SpreadsheetApp.getActive().getSheetByName('Log').data.forEach((r, i) => { if (i && r[3] === '${adham.id}' && /^\\d{4}-/.test(r[0])) r[0] = String(new Date(r[0].replace(' ', 'T') + ':00+01:00')); }); MEMO = {}; return 1; })()` });
  const olRun = async log => JSON.parse((await post('/dev/eval', { js: `(() => { MEMO = {}; const c = getC('${adham.id}'); c.outcome_log = ${JSON.stringify(typeof log === 'string' ? log : JSON.stringify(log))}; writeRow('Candidates', c);
    PropertiesService.getScriptProperties().setProperty('OUTCOMES_BACKFILLED_2', ''); backfillOutcomes(); MEMO = {};
    return JSON.stringify([getC('${adham.id}').outcome_log, PropertiesService.getScriptProperties().getProperty('OUTCOMES_BACKFILLED_2')]); })()` })).out);
  const same = l => l.length === 3 && l.map(e => e.at + '|' + e.by + '|' + e.o).join() === adLog.map(e => e.at + '|' + e.by + '|' + e.o).join();
  const olFill = await olRun(''), olB = JSON.parse(olFill[0] || '[]');
  ok(same(olB) && olB[2].d === '2026-10-19' && !!olFill[1], 'older outcomes rebuilt from the Log (its times stored as dates): same 3 entries, who and when (the latest with its Day 1 date)');
  // 15 Oct: the first fill read those times as blank. This one fills them in, keeping anything saved since
  const blank = adLog.slice(0, 2).map(e => ({ at: '', by: e.by, o: e.o })).concat([adLog[2]]);
  const olFix = JSON.parse((await olRun(blank))[0] || '[]');
  ok(same(olFix) && olFix.every(e => /^2026-10-\d\d \d\d:\d\d$/.test(e.at)) && olFix[2].n === adLog[2].n, 'call logs filled with blank times on 15 Oct: times filled in from the Log, newer entries kept as they were');

  // ── 9. Rejected person returns next week → red; scheduled pushes ──
  await setTime('2026-10-20T10:00:00+01:00');
  const back = await ci({ full_name: 'Ishita Rani', mobile: '07700900200', email: 'ishita@example.com', booker_id: abd.id, rtw: 'Graduate visa (PSW)', visa_expiry: '2028-01-01' });
  await api(nathan, 'saveNotes', { id: back.id, rag: 'A', stars: 2, tags: [], notes: '' });
  const again = await api(admin, 'getCandidate', { id: back.id });
  ok(again.flags.some(f => f.level === 'red' && /Previously not suitable/.test(f.text)), 'rejected candidate returning shows red "do not progress"');
  ok(/Repeat/.test(again.pay_reason), 'repeat attendee does not count for the incentive');
  // Admins can book people, but don't earn the recruitment incentive
  await api(admin, 'saveUser', { user: Object.assign({}, staffIds.find(u => u.id === jessId), { roles: ['admin', 'booker'] }) });
  const byJess = await ci({ full_name: 'Grace Okafor', mobile: '07700900787', email: 'grace@example.com', booker_id: jessId });
  await api(nathan, 'saveNotes', { id: byJess.id, rag: 'G', stars: 4, tags: [], notes: '' });
  const inc = await api(admin, 'payReport', { weekEnding: '2026-10-25' });
  ok(!inc.rows.some(r => r.booker_id === jessId) && !inc.unassigned.some(x => x.id === byJess.id) && inc.rows.some(r => r.booker_id === fiza.id),
    'admin who also books (Jess): her bookings aren\'t on the incentive and aren\'t "no booker"; bookers still are');
  const before = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'weeklyProgressEmails' });
  const prog = (await getJson('/dev/pushes')).slice(before);
  ok(prog.some(p => /net attended|target/.test(p.body.headings.en)), 'scheduled progress alert goes out as a push');
  ok(!prog.some(p => p.body.include_aliases.external_id.includes(jessId)), 'no incentive progress alert for an admin');
  const jb = await browser.newContext(PHONE); const jbp = await jb.newPage();
  await loginUi(jbp, 'jess@linkmarketing.org.uk');
  await openMine(jbp); await jbp.waitForSelector('[data-open]:has-text("Grace Okafor")');
  ok(!(await jbp.$('.hero .ring')) && /booked/i.test(await jbp.$eval('.hero', e => e.innerText)) && !/more to hit|target/i.test(await jbp.$eval('.hero', e => e.innerText)),
    'admin\'s "Mine": her numbers, no incentive ring or target');
  const tb6 = await jbp.$$eval('.tabbar button', b => b.map(x => { const r = x.getBoundingClientRect(), s = x.querySelector('span'); return { t: x.dataset.tab, fits: s.scrollWidth <= r.width + 1 && r.right <= innerWidth }; }));
  ok(tb6.map(x => x.t).join() === 'today,book,chase,academy,all,pay' && tb6.every(x => x.fits), 'an admin who also books and is on the booking team (Jess): Today · Book Appts · Chase · Day 1 · All · Appts Attended, every label fits on a phone (Mine and Team under her initials)');
  await jbp.click('#abMe'); await jbp.click('#mTeam'); await jbp.waitForSelector('#slideqr');
  ok(await jbp.textContent('#abTitle') === 'Team', '…and Team is under their initials (7 tabs don\'t fit a phone)');
  await shot(jbp, '31-team-from-menu');
  await openMine(jbp); await jbp.click('[data-open]:has-text("Grace Okafor")'); await jbp.waitForSelector('.profile h1');
  ok(/Booked by Jess Grace \(admin\), so no incentive/.test(await jbp.$eval('#page', e => e.innerText)) && !(await jbp.$('#excl')), 'candidate page: "Booked by Jess Grace (admin), so no incentive"');
  await jb.close();
  // Admins who book (like Jess) get nudged for their own people too
  const jessU = (await api(admin, 'listUsers', {})).users.find(u => u.id === jessId);
  await api(admin, 'saveUser', { user: Object.assign({}, jessU, { roles: ['admin'] }) });
  const jn = await api(admin, 'chaseOutcomes', { ids: [jessId] });
  ok(jn.nudged.includes('Jess Grace'), 'Nudge reaches an admin who booked someone (Jess → Grace), not just people with the booker role');
  await api(admin, 'saveUser', { user: Object.assign({}, jessU, { roles: ['admin', 'booker'] }) });
  const tim = await ci({ full_name: 'Tiny Tim', mobile: '07700900888', email: 'tim@example.com', booker_id: abd.id, over18: 'No' });
  await api(nathan, 'saveNotes', { id: tim.id, rag: 'A', stars: 2, tags: [], notes: '' });
  const ev1 = await browser.newContext(PHONE); const evp = await ev1.newPage();
  await evp.goto(APP + 'eval.html'); await evp.waitForSelector('#m');
  await evp.fill('#m', '07700900888'); await evp.click('#go');
  await evp.waitForSelector('text=No form needed');
  ok(!(await evp.$('.qcard')) && /Our team will speak to you directly/.test(await evp.innerText('body')), 'under-18 scans the evaluation QR → "No form needed", no questions');
  await shot(evp, '17-nonqual-eval');
  await ev1.close();
  const incW2 = (await api(admin, 'payReport', { weekEnding: '2026-10-25' })).rows.find(r => r.booker_id === abd.id);
  ok(incW2.excluded.some(x => x.name === 'Tiny Tim' && x.why === 'Under 18') && incW2.missing === 1, 'under-18: never counts for the incentive and nobody is chased for their outcome');
  // A booker moves company in Team (Angad, 28 Oct: Mamadou Bamba LINK → JUSS; Ellexie, booked by him that week, still said LINK
  // on her page and her onboarding): this week's check-ins follow him; earlier weeks read as they happened
  const abdSave = co => api(admin, 'saveUser', { user: { id: abd.id, name: 'Abdullahi Ahmed', email: 'abdullahi@example.com', company: co, roles: ['booker'], active: true } });
  const coBrand = async id => { const c = await api(admin, 'getCandidate', { id: id }); return c.company + '/' + (c.brand || '-'); };
  const abdPast = [await coBrand(adham.id), await coBrand(jag.id)];
  const abdLink = await abdSave('LINK');
  const abdMoved = [await coBrand(back.id), await coBrand(tim.id)], abdPastNow = [await coBrand(adham.id), await coBrand(jag.id)];
  const abdJuss = await abdSave('JUSS');
  ok(abdLink.moved === 2 && abdMoved.join() === 'LINK/-,LINK/-' && abdPastNow.join() === abdPast.join() && abdJuss.moved === 2 && await coBrand(back.id) === 'JUSS/-' &&
    (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'company' && r[3] === tim.id).map(r => r[4]).join(' | ') === 'JUSS → LINK (Abdullahi Ahmed is LINK now) | LINK → JUSS (Abdullahi Ahmed is JUSS now)',
    'Abdullahi moved to LINK: his 2 check-ins this week go LINK (their messages and welcome email too), last week\'s stay JUSS; moved back, they follow again; a Log line each');
  // …and once, for a booker moved before this was built: this week's catch up
  await post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${tim.id}')); c.company = 'LINK'; writeRow('Candidates', c);
    PropertiesService.getScriptProperties().deleteProperty('COMPANY_FOLLOWS_BOOKER'); companyFollowsBooker(); companyFollowsBooker(); return 'ok'; })()` });
  ok(await coBrand(tim.id) === 'JUSS/-' && await coBrand(back.id) === 'JUSS/-' && abdPast.join() === [await coBrand(adham.id), await coBrand(jag.id)].join(),
    'once, for bookers moved before: Tim (still LINK under JUSS Abdullahi) catches up to JUSS; last week\'s untouched');
  await ap.goto(APP + 'index.html?c=' + tim.id); await ap.waitForSelector('.profile h1');
  const timTxt = await ap.$eval('#page', e => e.innerText);
  ok(/⛔ Non-qualifier: Under 18/.test(timTxt) && /No evaluation form, doesn't count for the incentive, no outcome needed/.test(timTxt) && /not needed/i.test(timTxt), 'candidate page: ⛔ Non-qualifier banner, outcome "not needed"');
  await shot(ap, '18-nonqual-candidate', true);
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button');
  await ap.click('.tabbar button[data-tab=all]'); await ap.waitForSelector('#flt'); await ap.click('#flt .chip[data-f=nq]');
  await ap.waitForSelector('.item:has-text("Tiny Tim")');
  // = Today's Non-qual (28 Oct): not eligible, a repeat, removed by admin; the not-eligible ones with a ⛔ badge
  const nqWeek = (await api(admin, 'listWeek', {})).items.filter(c => (c.in_room === true || c.in_room === 'TRUE' || c.non_qual) && c.pay_reason).map(c => c.full_name).sort();
  const nqShown = (await ap.$$eval('.item', e => e.map(x => x.innerText))), timRow = nqShown.find(t => /Tiny Tim/.test(t)) || '';
  ok(nqShown.length === nqWeek.length && nqWeek.every(n => nqShown.some(t => t.includes(n))) && /⛔ Non-qualifier/.test(timRow),
    'All → "Non-qualifiers" lists everyone who came in but doesn\'t count (' + nqWeek.join(', ') + '), the not-eligible with a ⛔ badge');
  await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily'); await ap.click('#bullDaily');
  await ap.waitForSelector('#bimg[data-info]', { timeout: 15000 });
  const bi2 = JSON.parse(await ap.getAttribute('#bimg', 'data-info'));
  const bi2Day = (await api(admin, 'listWeek', {})).items.filter(c => c.attended_date === bi2.day && (c.in_room === true || c.in_room === 'TRUE' || c.non_qual));
  const jessToday = bi2Day.filter(c => c.booker_id === jessId && !c.pay_reason).length;
  ok(jessToday === 1 && bi2.attended === bi2Day.filter(c => !c.pay_reason && !c.office).length && bi2.office.attended === bi2Day.filter(c => !c.pay_reason && c.office).length && bi2.office.attended >= jessToday &&
    !bi2.rows.some(r => /Jess|Abdullahi/.test(r)) && bi2.nonQual >= 1,
    'bulletin: an admin\'s appointment is the office\'s, so it\'s left off (Jess\'s 1 is among the office\'s ' + bi2.office.attended + ', not in the ' + bi2.attended + ' attended, and she isn\'t named); a non-qualifier is never credited to the booker, only in the Non-qualifiers number');
  await ap.click('#abBack');
  await post('/dev/eval', { js: `globalThis.__pushOff = ['${abd.id}']` });
  const mailBefore = (await getJson('/dev/mail')).length;
  await post('/dev/run', { fn: 'weeklyProgressEmails' });
  const newMail = (await getJson('/dev/mail')).slice(mailBefore);
  ok(newMail.some(m => m.to === abd.email && /net attended|target/.test(m.subject)), 'booker who never turned alerts on still gets it, by email');
  ok(!newMail.some(m => m.to === fiza.email), 'booker with alerts on gets the push only (no duplicate email)');
  const alertLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'alert').map(r => r[4]);
  ok(alertLog.some(d => /just checked in → 📲 Fiza/.test(d)) && alertLog.some(d => /→ .*✉️ Abdullahi/.test(d)),
    'every alert is logged with who got it on their phone (📲) and who by email (✉️)');
  // Alerts check (Team → 🔔 Alerts check): who actually gets their alerts
  await post('/dev/eval', { js: `globalThis.__pushOff = ['${abd.id}']; globalThis.__pushNever = ['${mo.id}']` });
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button');
  await openTeam(ap); await ap.click('#alertsck'); await ap.waitForSelector('.achk');
  const ach = await ap.innerText('#page');
  const offTxt = await ap.innerText('.datehead:has-text("Not getting") + .list'), onTxt = await ap.innerText('.datehead:has-text("Alerts on") + .list');
  ok(/of \d+ get alerts on their phone/.test(ach) && /Abdullahi Ahmed/.test(offTxt) && /Mo Aden/.test(offTxt) && /Gets alerts by email instead: abdullahi@example\.com/.test(offTxt) && /Fiza Iqbal/.test(onTxt) && !/Fiza/.test(offTxt),
    'Alerts check: Abdullahi + Mo listed as not getting phone alerts (email instead), Fiza on');
  ok(/Phone alerts: connected/.test(ach) && /Email backup: \d+ emails left today/.test(ach) && /Scheduled alerts running/.test(ach), 'Alerts check: OneSignal connected, email allowance, scheduled alerts running');
  await shot(ap, '18-alerts-check', true);
  const mb = (await getJson('/dev/mail')).length;
  await ap.click('#setupMail'); await ap.waitForSelector('text=Setup steps sent to');
  const setupMails = (await getJson('/dev/mail')).slice(mb);
  ok(setupMails.some(m => m.to === abd.email && /Set up the Juss & Link Recruitment App/.test(m.subject) && /Add to Home Screen/.test(m.htmlBody)) && setupMails.some(m => m.to === mo.email) && !setupMails.some(m => m.to === fiza.email),
    '"Email setup steps" → only the people not set up get the 2-minute guide (iPhone: Add to Home Screen…)');
  const pb = (await getJson('/dev/pushes')).length;
  await ap.click('.trow:has-text("Fiza Iqbal") [data-test]'); await ap.waitForSelector('text=Test reached: Fiza Iqbal');
  ok((await getJson('/dev/pushes')).slice(pb).some(p => /Test alert from Angad/.test(p.body.headings.en) && p.body.include_aliases.external_id.includes(fiza.id)), 'Test button → a test alert lands on Fiza\'s phone');
  await post('/dev/eval', { js: 'globalThis.__pushOff = []; globalThis.__pushNever = []' });

  // ── 9b. A booker who isn't in the app yet: the candidate types their name, admin adds them by name, the credit follows ──
  console.log('booker not on the list');
  const nb = await browser.newContext(PHONE); const nbp = await nb.newPage();
  await nbp.goto(APP + 'checkin.html'); await nbp.waitForSelector('#f');
  await nbp.fill('[name=full_name]', 'Tara Newman'); await nbp.fill('[name=mobile]', '07700900801'); await nbp.fill('[name=email]', 'tara@example.com');
  await nbp.click('.chips[data-name=over18] .chip:has-text("Yes")');
  await nbp.fill('#bkq', 'Priya Sharma');
  ok(/Not on the list\? Type their full name/.test(await nbp.innerText('#sg')), 'booker not on the list → "Not on the list? Type their full name and carry on"');
  await nbp.locator('.qcard.ci:has(#bk)').screenshot({ path: SHOTS + '/19a-checkin-booker-not-listed.png' });
  await nbp.selectOption('[name=rtw]', 'British or Irish citizen'); await nbp.check('[name=privacy_ok]');
  await nbp.click('#go'); await nbp.waitForSelector('text=You\'re checked in, Tara!');
  ok(true, 'candidate checks in with the typed name (no need to tick "not sure")');
  await nb.close();
  const tara = (await api(admin, 'search', { q: 'Tara Newman' })).items[0];
  ok(!tara.booker_id && tara.booker_typed === 'Priya Sharma', 'saved as "Booker not confirmed: Priya Sharma"');
  const omar = await ci({ full_name: 'Omar Second', mobile: '07700900802', email: 'omar2@example.com', booker_id: '', booker_typed: 'priya' });
  await ap.goto(APP + 'index.html?c=' + tara.id); await ap.waitForSelector('#rb');
  await ap.selectOption('#rb', '__new');
  ok(await ap.inputValue('#nbkn') === 'Priya Sharma', 'Booker → "＋ Someone not on the list…" opens with the name the candidate typed');
  await ap.click('#nbk .chip:has-text("JUSS")');
  await ap.locator('#sec-adm').screenshot({ path: SHOTS + '/19b-add-booker-by-name.png' });
  await ap.click('#nbksave'); await ap.waitForSelector('text=Priya added and credited');
  const tNow = await api(admin, 'getCandidate', { id: tara.id }), oNow = await api(admin, 'getCandidate', { id: omar.id });
  ok(tNow.booker_name === 'Priya Sharma' && tNow.company === 'JUSS' && oNow.booker_name === 'Priya Sharma',
    'Priya added by name (JUSS): Tara credited to her, and Omar (who typed "priya") linked automatically');
  const priya = (await api(admin, 'listUsers')).users.find(x => x.name === 'Priya Sharma');
  ok(priya && !priya.email && (await api('', 'publicConfig')).bookers.some(b => b.name === 'Priya Sharma'), 'Priya is on the team with no email (not in the app yet) and in the check-in booker list straight away');
  await api(nathan, 'saveNotes', { id: tara.id, rag: 'G', stars: 4, tags: [], notes: '' });
  ok(((await api(admin, 'payReport', {})).rows.find(r => r.name === 'Priya Sharma') || {}).net === 1, 'Tara rated in the room → counts for Priya on the recruitment incentive');
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=today]');
  await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily'); await ap.click('#bullDaily');
  await ap.waitForSelector('#bimg[data-info]', { timeout: 15000 });
  const biP = JSON.parse(await ap.getAttribute('#bimg', 'data-info'));
  ok(!biP.rows.some(r => /Priya/.test(r)) && biP.attended >= 1, 'Priya\'s 1 counts in "attended" on the daily bulletin, but she\'s not on it until she has 2 (two is a bell)');
  await ap.click('#abBack');
  const mb2 = (await getJson('/dev/mail')).length;
  await api(admin, 'saveUser', { user: Object.assign({}, priya, { email: 'priya@example.com' }) });
  ok((await getJson('/dev/mail')).slice(mb2).some(m => m.to === 'priya@example.com' && /Set up the/.test(m.subject)), 'adding her email later → she gets the setup email');
  const prTok = await loginApi('priya@example.com');
  const prView = await api(prTok, 'getCandidate', { id: tara.id });
  ok(!prView.limited && prView.mobile === '07700900801', 'she logs in and Tara is already hers, in full');
  // Near-duplicate names: the same person added twice splits their credit (live: "Ramis - Ali Abbas" + "Ramis - Ali Abass")
  const zedTypo = await ci({ full_name: 'Zed Typo', mobile: '07700900804', email: 'zedt@example.com', booker_id: '', booker_typed: 'Priya Sharmah' });
  ok((await api(admin, 'getCandidate', { id: zedTypo.id })).booker_id === priya.id, 'a check-in typed "Priya Sharmah" (typo) is credited to Priya Sharma straight away');
  const zed = await ci({ full_name: 'Zed Unsure', mobile: '07700900803', email: 'zed@example.com', booker_id: '', booker_typed: 'Not sure' });
  const tryAdd = async name => { try { await api(admin, 'saveUser', { user: { name: name, email: '', company: 'JUSS', roles: ['booker'], active: true } }); return 'added'; } catch (e) { return e.message; } };
  ok(new RegExp('SIMILAR\\|' + priya.id + '\\|Priya Sharma\\|JUSS\\|$').test(await tryAdd('Priya Sharmah')), 'adding "Priya Sharmah" when "Priya Sharma" is on the team is stopped (a typo = the same person twice)');
  ok(/SIMILAR\|/.test(await tryAdd('Ramis - Priya Sharma')) && /SIMILAR\|/.test(await tryAdd('Sharma Priya')), '…and so is the same name inside a longer one ("Ramis - Priya Sharma") or the other way round');
  await ap.goto(APP + 'index.html?c=' + zed.id); await ap.waitForSelector('#rb');
  await ap.selectOption('#rb', '__new');
  await ap.fill('#nbkn', 'Priya Sharmah');
  await ap.click('#nbksave'); await ap.waitForSelector('#nbkuse');
  ok(/Priya Sharma \(JUSS\) is already on the team\. Same person\?/.test(await ap.innerText('#nbksim')), '"＋ Someone not on the list…" with a near-match asks: "Priya Sharma (JUSS) is already on the team. Same person?"');
  await ap.locator('#sec-adm').screenshot({ path: SHOTS + '/19c-same-person.png' });
  await ap.click('#nbkuse'); await ap.waitForSelector('text=Booker updated');
  ok((await api(admin, 'getCandidate', { id: zed.id })).booker_id === priya.id && !(await api(admin, 'listUsers')).users.some(x => x.name === 'Priya Sharmah'),
    '"✅ Yes: credit Priya Sharma" → Zed is credited to her, no duplicate created');
  const twin = await api(admin, 'saveUser', { allowSimilar: true, user: { name: 'Priya Sharmah', email: '', company: 'LINK', roles: ['booker'], active: true } });
  ok(twin.name === 'Priya Sharmah', 'a genuinely different person can still be added ("Different person: add anyway")');
  await api(admin, 'deleteUser', { id: twin.id });
  const priyaNow = (await api(admin, 'listUsers')).users.find(x => x.id === priya.id);
  await api(admin, 'saveUser', { user: Object.assign({}, priyaNow, { name: 'Priya Sharma-Khan' }) });
  ok((await api(admin, 'getCandidate', { id: tara.id })).booker_name === 'Priya Sharma-Khan', 'renaming someone updates "booked by" on all their candidates');
  await api(admin, 'saveUser', { user: Object.assign({}, priyaNow, { name: 'Priya Sharma' }) });

  // ── 9d. A booker's other names (team members, their company): typed at check-in → credited automatically ──
  console.log('other names');
  const userOf = async id => (await api(admin, 'listUsers', {})).users.find(x => x.id === id);
  const saveAl = (usr, al) => api(admin, 'saveUser', { user: Object.assign({}, usr, { aliases: al }) });
  const fzAl = await saveAl(await userOf(fiza.id), ['Daniel Thompson', 'Sophie - Skye Promotions', '  ', 'daniel thompson', 'Fiza Iqbal']);
  ok(JSON.stringify(fzAl.aliases) === '["Daniel Thompson","Sophie - Skye Promotions"]', 'other names saved and tidied (blanks, repeats and their own name dropped): ' + fzAl.aliases.join(' · '));
  ok((await api('', 'publicConfig')).bookers.find(x => x.id === fiza.id).aliases.includes('Daniel Thompson'), 'they\'re in the check-in booker list');
  let clash = null; try { await saveAl(await userOf(abd.id), ['Daniel Thompson']); } catch (e) { clash = e.message; }
  ok(/"Daniel Thompson" is already one of Fiza Iqbal's other names/.test(clash), 'one name can only credit one booker: "Daniel Thompson is already one of Fiza Iqbal\'s other names"');
  await saveAl(await userOf(abd.id), ['Ali Milad']);
  await saveAl(await userOf(mo.id), ['Ramis - Ali Abbas']);
  const before9d = (await getJson('/dev/pushes')).length;
  let alN = 10;
  const alc = (n, typed) => ci({ full_name: 'Alias ' + n, mobile: '077009008' + (alN++), email: 'al' + n.toLowerCase() + '@example.com', booker_id: '', booker_typed: typed });
  const al1 = await alc('One', 'Daniel Thompson'), al2 = await alc('Two', 'Sophie from Skye Promotions'), al3 = await alc('Three', 'daniel'),
    al4 = await alc('Four', 'Daniel Thomson'), al5 = await alc('Fiver', 'Ali'), al6 = await alc('Sixteen', 'Ali Abbas');
  const bOf = async c => (await api(admin, 'getCandidate', { id: c.id })).booker_id;
  ok(await bOf(al1) === fiza.id, 'typed "Daniel Thompson" (one of Fiza\'s other names) → credited to Fiza straight away');
  ok(await bOf(al2) === fiza.id && await bOf(al3) === fiza.id && await bOf(al4) === fiza.id, '…and "Sophie from Skye Promotions", "daniel" and the typo "Daniel Thomson"');
  ok(!(await bOf(al5)) && await bOf(al6) === mo.id, '"Ali" could be Abdullahi\'s Ali Milad or Mo\'s Ali Abbas → nobody guessed; "Ali Abbas" → Mo');
  const p9d = (await getJson('/dev/pushes')).slice(before9d);
  ok(p9d.filter(p => p.body.include_aliases.external_id.includes(fiza.id) && /just checked in$/.test(p.body.headings.en)).length === 4 && p9d.some(p => /^❓ No booker: Alias Fiver/.test(p.body.headings.en)),
    'Fiza gets her 4 "just checked in" alerts; the unclear one goes to Jess + Rubal as "❓ No booker"');
  ok((await getJson('/dev/sheet?name=Log')).some(r => r[2] === 'auto_booker' && /"Daniel Thompson" → Fiza Iqbal/.test(r[4])), 'each automatic match is in the Log ("Daniel Thompson" → Fiza Iqbal)');
  const al7 = await alc('Seventeen', 'Zuzanna Sroda');
  ok(!(await bOf(al7)), 'typed "Zuzanna Sroda" (nobody\'s other name yet) → no booker');
  // Someone who left: until the date, check-ins naming them (or picking them from an old list) go to who took over
  // (Angad, 26 Oct: Fiza left; anyone in for her that week is Angad's). After it: no booker, an admin sets it.
  const hoWas = (await post('/dev/eval', { js: 'JSON.stringify(CONFIG.HANDOVER)' })).out;
  ok(/"from":"Fiza Iqbal".*"to":"angad@linkmarketing\.org\.uk","until":"2026-11-01"\}/.test(hoWas), 'the rule is set: Fiza → Angad until Sunday 1 Nov');
  const leah = await mk('Leah Leaver', 'leah@example.com', 'JUSS', ['booker']), angadU = (await api(admin, 'me', {})).user;
  const lc1 = await alc('Eighteen', 'Leah Leaver'), lc0 = await alc('Nought', 'Leah Leaver');
  await api(admin, 'saveOutcome', { id: lc0.id, outcome: 'Declined', notes: 'not for them' });
  // The week as it stood, to prove nobody's past appointments move when someone leaves (Angad, 27 Oct: w/e 25 Oct showed him
  // with appointments he never had, after Fiza's were moved to him)
  const weekNow = async () => { const r = await api(admin, 'payReport', {}), w = (await api(admin, 'listWeek', {})).items;
    return JSON.stringify([r.rows.map(x => [x.name, x.attended, x.net]), w.map(c => [c.id, c.booker_id, c.company]).sort()]); };
  const wkBefore = await weekNow();
  ok(await bOf(lc1) === leah.id && (await api(admin, 'deleteUser', { id: leah.id })).deactivated, 'Leah books two, then leaves: deleting her switches her off (she has candidates)');
  await post('/dev/eval', { js: "CONFIG.HANDOVER = [{ from: 'Leah Leaver', also: ['Leahh'], to: 'angad@linkmarketing.org.uk', until: '2026-10-20' }]; undoHandoverOpen(); 'ok'" });
  ok(await weekNow() === wkBefore && await bOf(lc1) === leah.id && await bOf(lc0) === leah.id, 'her appointments stay hers: the week reads exactly as before she left (who booked, company, every incentive row)');
  const pushL = (await getJson('/dev/pushes')).length;
  await post('/dev/eval', { js: "notify([usersAll().filter(u => u.name === 'Leah Leaver')[0]], '📞 Call Alias back', 'test', ''); 'ok'" });
  const lPush = (await getJson('/dev/pushes')).slice(pushL);
  ok(lPush.length === 1 && lPush[0].body.include_aliases.external_id.join() === angadU.id, 'an alert about one of hers goes to ' + angadU.name + ' (who took over), never to her');
  // PR #140's move, put back once: who booked, company and the week's figures as they were
  await post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${lc1.id}')), a = usersAll().filter(u => u.email === 'angad@linkmarketing.org.uk')[0];
    c.booker_id = a.id; c.booker_name = a.name; c.company = a.company; writeRow('Candidates', c); log(null, 'reassign', c.id, 'Leah Leaver → ' + a.name + ' (Leah left; still in play)');
    PropertiesService.getScriptProperties().deleteProperty('HANDOVER_OPEN_UNDONE'); return 'ok'; })()` });
  ok(await bOf(lc1) === angadU.id && await weekNow() !== wkBefore, '(as PR #140 left it: one of hers under ' + angadU.name + ', the week reads differently)');
  await post('/dev/eval', { js: 'undoHandoverOpen(); undoHandoverOpen(); "ok"' });
  const putBack = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'reassign' && /→ Leah Leaver \(put back: who booked an appointment never changes\)/.test(r[4]));
  ok(await weekNow() === wkBefore && (await api(admin, 'getCandidate', { id: lc1.id })).company === 'JUSS' && putBack.length === 1,
    'put back once: hers again (JUSS, her company), the week reads exactly as before, one "put back" line in the Log');
  // …and the alerts from the timers and Nudge about hers, not just one-off alerts (28 Oct: they skipped anyone switched off,
  // so Fiza's and Megan Hyrre's people were never chased)
  await api(nathan, 'saveNotes', { id: lc1.id, rag: 'G', stars: 3, tags: [], notes: '' });  // in the room, no outcome yet
  const pLv = (await getJson('/dev/pushes')).length;
  const lvNudge = await api(jessT, 'chaseOutcomes', { ids: [leah.id] });
  await post('/dev/eval', { js: 'dailyDigests(todayStr()); "ok"' });
  const lvP = (await getJson('/dev/pushes')).slice(pLv).filter(p => p.body.include_aliases.external_id.join() === angadU.id).map(p => p.body.headings.en);
  ok(lvNudge.nudged.includes('Leah Leaver') && lvP.some(t => /^⏰ Jess: \d+ (person|people) to chase \(Leah's\)$/.test(t)) && lvP.some(t => /^📊 .* \(Leah's\)$/.test(t)) &&
    !(await getJson('/dev/pushes')).slice(pLv).some(p => p.body.include_aliases.external_id.includes(leah.id)),
    'Nudge and the evening digest about Leah\'s people go to ' + angadU.name + ', saying whose: "' + lvP.join('" / "') + '"');
  const pcH = await api('', 'publicConfig'), angB = pcH.bookers.find(b => b.id === angadU.id);
  ok(!pcH.bookers.some(b => b.id === leah.id) && angB && angB.aliases.includes('Leah Leaver'), 'check-in list: Leah is gone, and typing her name finds "Leah Leaver", credited to ' + angadU.name);
  const lc2 = await alc('Nineteen', 'Leahh'), lc3 = await alc('Twenty', 'leah'),
    lc4 = await ci({ full_name: 'Alias Old List', mobile: '077009008' + (alN++), email: 'aloldlist@example.com', booker_id: leah.id, booker_typed: '' });
  ok(await bOf(lc2) === angadU.id && await bOf(lc3) === angadU.id && await bOf(lc4) === angadU.id,
    'that week: typed "Leahh" or "leah", or picked Leah on an old list on the office tablet → all credited to ' + angadU.name);
  ok((await getJson('/dev/sheet?name=Log')).some(r => r[2] === 'auto_booker' && /picked Leah Leaver \(switched off\) → /.test(r[4])), 'the Log says why: "picked Leah Leaver (switched off) → ' + angadU.name + '"');
  await post('/dev/eval', { js: "CONFIG.HANDOVER[0].until = '2026-10-19'; 'ok'" });
  const lc5 = await alc('TwentyOne', 'Leah Leaver'), lc6 = await ci({ full_name: 'Alias Older List', mobile: '077009008' + (alN++), email: 'alolderlist@example.com', booker_id: leah.id, booker_typed: '' });
  const lc6c = await api(admin, 'getCandidate', { id: lc6.id });
  ok(!(await bOf(lc5)) && !lc6c.booker_id && lc6c.booker_typed === 'Leah Leaver' && !(await api('', 'publicConfig')).bookers.find(b => b.id === angadU.id).aliases.includes('Leah Leaver'),
    'after the date: no booker (Jess + Rubal pick one); someone switched off is never credited, and the check-in keeps the name they picked');
  const lc7 = await ci({ full_name: 'Alias Open Form', mobile: '077009008' + (alN++), email: 'alopenform@example.com', booker_id: angadU.id, booker_typed: 'Leah Leaver' });
  const lc7c = await api(admin, 'getCandidate', { id: lc7.id });
  ok(!lc7c.booker_id && lc7c.booker_typed === 'Leah Leaver', 'a check-in form left open since then: "Leah Leaver" picked from its old list (under ' + angadU.name + ') → no booker, like typing it today');
  await post('/dev/eval', { js: 'CONFIG.HANDOVER = ' + hoWas + '; "ok"' });
  const fa2 = await figuresAgree('2026-10-25', ['2026-10-19', '2026-10-20']);
  ok(/^Bookers \d+ \+ booked by admins \d+ = \d+ attended$/.test(fa2.paySum), 'Appts Attended shows how its list adds up when admins booked some (they\'re not on the incentive): "' + fa2.paySum + '"');
  // ── 🗓️ New starters' availability, Week 1 and Week 2 (Angad, 27 Oct): replaces the "NS Availability" Google Sheet and the
  //    Canva poster. Filled in at the one-to-one by admins and whoever's ticked "Availability"; everyone sees it, numbers too. ──
  console.log('availability');
  {
    const WE = '2026-10-25';
    const arrived = (await api(admin, 'academyList', { weekEnding: WE })).items.filter(c => c.day1_status === 'arrived');
    let av = await api(admin, 'availWeek', { weekEnding: WE });
    ok(arrived.length >= 1 && av.canEdit && av.rows.length === arrived.length && arrived.every(c => av.rows.some(r => r.candidate_id === c.id && r.full_name === c.full_name &&
      r.mobile === c.mobile && r.coach_id === c.booker_id && r.w1 === '-------' && r.w2 === '-------')),
      'everyone ticked Arrived on Day 1 (w/e 25 Oct) is on the list by themselves: name, mobile, coach = who booked them (' + av.rows.map(r => r.full_name + ' · coach ' + r.coach_name).join('; ') + ')');
    const s1 = av.rows[0], viewer = await api(abdT, 'availWeek', { weekEnding: WE });
    let refused = null; try { await api(abdT, 'saveAvail', { id: s1.id, w1: 'IIIIIOO', w2: '-------', driver: '' }); } catch (e) { refused = e.message; }
    ok(!viewer.canEdit && viewer.rows.length === av.rows.length && viewer.rows.every(r => r.mobile) && viewer.rows.every(r => !r.said_days) && /Only Angad, Satpal and the people they pick/.test(refused || ''),
      'a booker sees every starter (numbers and notes too, for the PDF; Angad 27 Oct), but can\'t change anything');
    const coachPush = async fn => { const n0 = (await getJson('/dev/pushes')).length; await fn(); return (await getJson('/dev/pushes')).slice(n0).filter(x => /days changed$/.test(x.body.headings.en)); };
    let first = await coachPush(() => api(admin, 'saveAvail', { id: s1.id, w1: 'IIIIIOO', w2: 'IIIIIIO', driver: 'Yes', notes: 'Windsor | Law graduate', coach_id: s1.coach_id }));
    av = await api(admin, 'availWeek', { weekEnding: WE });
    const s1b = av.rows.find(r => r.id === s1.id);
    ok(s1b.w1 === 'IIIIIOO' && s1b.w2 === 'IIIIIIO' && s1b.driver === 'Yes' && s1b.notes === 'Windsor | Law graduate' && s1b.updated_by === 'Angad Oshan' && !first.length,
      'the one-to-one: driver, Week 1 Mon–Fri, Week 2 Mon–Sat, notes saved (no alert on the first fill)');
    const changed = await coachPush(() => api(admin, 'saveAvail', { id: s1.id, w1: 'IIIIIOO', w2: 'IIIOOOO', driver: 'Yes', notes: s1b.notes }));
    ok(changed.length === 1 && changed[0].body.include_aliases.external_id.join() === s1.coach_id && /Week 2: Mon Tue Wed/.test(changed[0].body.contents.en),
      'days changed afterwards → their coach hears: "' + (changed[0] ? changed[0].body.headings.en + ' · ' + changed[0].body.contents.en.replace(/\n/g, ' · ') : 'none') + '"');
    let bad = null; try { await api(admin, 'saveAvail', { id: s1.id, w1: 'YES', w2: '-------' }); } catch (e) { bad = e.message; }
    ok(/Tap in or out/.test(bad || ''), 'nothing but in / out / not said is saved');
    // A photo, made small on the phone first; a week's photos load in one go
    const jpg = await ap.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 360; const g = c.getContext('2d'); g.fillStyle = '#3BB4C1'; g.fillRect(0, 0, 360, 360);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(180, 150, 70, 0, 7); g.fill(); g.fillRect(95, 240, 170, 120); return c.toDataURL('image/jpeg', 0.8); });
    await api(admin, 'saveStarterPhoto', { id: s1.id, data: jpg });
    let badPh = null; try { await api(admin, 'saveStarterPhoto', { id: s1.id, data: 'data:text/html;base64,PHNjcmlwdD4=' }); } catch (e) { badPh = e.message; }
    const phs = (await api(abdT, 'availPhotos', { weekEnding: WE })).photos;
    ok(phs[s1.id] === jpg && /didn't come through/.test(badPh || '') && (await api(admin, 'availWeek', { weekEnding: WE })).rows.find(r => r.id === s1.id).has_photo,
      'photo saved (' + jpg.length + ' characters) and anyone can see it; anything that isn\'t a photo is refused');
    // Someone who started without coming through the app; delegating = one tick in Team
    let noAdd = null; try { await api(abdT, 'addStarter', { weekEnding: WE, full_name: 'Not Allowed', company: 'LINK' }); } catch (e) { noAdd = e.message; }
    const mira = await api(admin, 'addStarter', { weekEnding: WE, full_name: 'mira manual', mobile: '07700 900555', company: 'LINK', coach_id: fiza.id, day1_date: '2026-10-20' });
    ok(/Only Angad, Satpal/.test(noAdd || '') && mira.full_name === 'Mira Manual' && mira.manual && mira.day1_date === '2026-10-20' && mira.mobile === '07700900555' && mira.coach_name === 'Fiza Iqbal',
      'admins add someone who started without the app (Mira, Day 1 Tue 20 Oct); bookers can\'t');
    const tmp = await api(admin, 'addStarter', { weekEnding: WE, full_name: 'Temp Person', company: 'JUSS' });
    // Anyone can be taken off (Angad, 27 Oct: "add option to delete someone"): kept, so Day 1 doesn't add them back, and put back in one tap
    let bkRm = null; try { await api(abdT, 'removeStarter', { id: s1.id }); } catch (e) { bkRm = e.message; }
    await api(admin, 'removeStarter', { id: tmp.id }); await api(admin, 'removeStarter', { id: s1.id });
    const afterRm = await api(admin, 'availWeek', { weekEnding: WE });
    ok(/Not allowed/.test(bkRm || '') && !afterRm.rows.some(r => r.id === tmp.id || r.id === s1.id) && afterRm.removed.map(x => x.full_name).sort().join() === [s1.full_name, 'Temp Person'].sort().join() &&
      !(await api(abdT, 'availWeek', { weekEnding: WE })).removed.length,
      'remove anyone, hand-added (Temp) or from Day 1 (' + s1.full_name + '): off the list, listed as removed for the editors; bookers can\'t');
    const s1Back = await api(admin, 'restoreStarter', { id: s1.id }), afterBack = await api(admin, 'availWeek', { weekEnding: WE });
    ok(s1Back && s1Back.w1 === s1b.w1 && s1Back.has_photo && afterBack.rows.some(r => r.id === s1.id) && afterBack.removed.map(x => x.full_name).join() === 'Temp Person',
      '↩️ put back: ' + s1.full_name + ' returns with their days and photo as they were');
    const abdU = await userOf(abd.id);
    await api(admin, 'saveUser', { user: Object.assign({}, abdU, { roles: ['booker', 'availability'] }) });
    const deleg = await api(abdT, 'availWeek', { weekEnding: WE });
    await api(abdT, 'saveAvail', { id: mira.id, w1: '-IIIIOO', w2: 'IIIIIOO', driver: 'No', notes: '' });
    await api(admin, 'saveUser', { user: Object.assign({}, abdU, { roles: ['booker'] }) });
    ok(deleg.canEdit && deleg.coaches.length > 0, 'Team → tick "Availability" on a BA (Abdullahi): he can fill it in; untick and he can\'t');
    await api(admin, 'saveAvail', { id: mira.id, w1: '-------', w2: '-------', driver: '', notes: '' });
    // 18:00 from the day after Day 1 (Angad, 27 Oct: the one-to-one is Tuesday 2-3pm and can run long). Satpal, Rubal, Jess and Angad (the admins)
    // get all the new starters, done vs missing, then "✅ ready" once; each coach gets their own starters, done vs missing
    const blanks = (await api(admin, 'availWeek', { weekEnding: WE })).rows.filter(r => r.day1_date <= '2026-10-20' && !/[IO]/.test(r.w1)), bNames = blanks.map(r => r.full_name.split(' ')[0]);
    const due = (await api(admin, 'availWeek', { weekEnding: WE })).rows.filter(r => r.day1_date < '2026-10-20'), dueBlank = due.filter(r => !/[IO]/.test(r.w1));
    const runRem = async () => { const n0 = (await getJson('/dev/pushes')).length; await post('/dev/run', { fn: 'maybeAvailReminder' }); return (await getJson('/dev/pushes')).slice(n0); };
    const adminIds = (await api(admin, 'listUsers')).users.filter(u => u.active && u.roles.includes('admin')).map(u => u.id), isAdm = id => adminIds.includes(id);
    const to = x => x.body.include_aliases.external_id, ttl = x => x.body.headings.en;
    const coachIds = [...new Set(due.map(r => r.coach_id).filter(id => id && !isAdm(id)))];
    const coachMsg = (id, rows) => { const mine = rows.filter(r => r.coach_id === id), left = mine.filter(r => !/[IO]/.test(r.w1));
      return { title: left.length ? '🗓️ Your new starters: ' + (mine.length - left.length) + ' of ' + mine.length + ' done' : '✅ Your new starters\' days',
        body: mine.map(r => r.full_name.split(' ')[0] + ': ' + (/[IO]/.test(r.w1) ? r.w1.split('').map((x, i) => x === 'I' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][i] : '').filter(Boolean).join(' ') || 'none' : 'not filled in yet')).join('\n') }; };
    const coachOk = (pushes, ids, rows) => ids.every(id => { const got = pushes.filter(x => to(x).includes(id)), m = coachMsg(id, rows); return got.length === 1 && ttl(got[0]) === m.title && got[0].body.contents.en === m.body; });
    await setTime('2026-10-20T18:05:00+01:00');
    const rem = await runRem(), again = await runRem();
    const miss = rem.filter(x => /^🗓️ Availability: /.test(ttl(x))), coachP = rem.filter(x => /Your new starters/.test(ttl(x)));
    ok(dueBlank.length >= 1 && !due.some(r => r.full_name === 'Mira Manual') && miss.length === 0 && !rem.some(x => /Availability ready/.test(ttl(x))) && !again.length,
      '18:00 the day after Day 1, days still missing: no "still to fill in" nag to the admins (Angad, 2 Nov: not needed), and no "ready" yet; the coaches hear about their own');
    const jasCoach = coachP.find(x => to(x).join() === s1.coach_id), blankCoach = coachIds.find(id => due.some(r => r.coach_id === id && !/[IO]/.test(r.w1)));
    ok(coachIds.length >= 2 && coachP.length === coachIds.length && coachP.every(x => to(x).length === 1 && !isAdm(to(x)[0])) && coachOk(coachP, coachIds, due) &&
      jasCoach && ttl(jasCoach) === '✅ Your new starters\' days' && /^Jasraj: Mon Tue Wed Thu Fri$/m.test(jasCoach.body.contents.en) && !!blankCoach,
      '…and each coach gets their own, done vs missing: "' + (jasCoach ? ttl(jasCoach) + ' · ' + jasCoach.body.contents.en : 'none') + '"; "' +
      coachP.filter(x => to(x).join() === blankCoach).map(x => ttl(x) + ' · ' + x.body.contents.en.replace(/\n/g, ' · ')).join() + '"');
    for (const r of dueBlank) await api(admin, 'saveAvail', { id: r.id, w1: 'IIIIIOO', w2: '-------', driver: '' });
    const dueNow = (await api(admin, 'availWeek', { weekEnding: WE })).rows.filter(r => r.day1_date < '2026-10-20');
    await post('/dev/props', { AVAIL_REMINDED: '' });
    const rem2 = await runRem(), ready = rem2.filter(x => /^✅ Availability ready/.test(ttl(x))), coach2 = rem2.filter(x => /Your new starters/.test(ttl(x)));
    await post('/dev/props', { AVAIL_REMINDED: '' });
    const rem3 = await runRem();
    for (const r of dueBlank) await api(admin, 'saveAvail', { id: r.id, w1: '-------', w2: '-------', driver: '' });
    await setTime('2026-10-20T10:00:00+01:00');
    const lateIds = coachIds.filter(id => id !== s1.coach_id && dueBlank.some(r => r.coach_id === id));
    ok(ready.length === adminIds.length && ready.every(x => isAdm(to(x)[0])) && ttl(ready[0]) === '✅ Availability ready: ' + due.length + ' new starters' && /^Week 1 in: Mon \d+ · Tue \d+ · Wed \d+ · Thu \d+ · Fri \d+ · 🚗 \d+ drive\nTap for the poster/.test(ready[0].body.contents.en) &&
      !rem2.some(x => /^🗓️ Availability: /.test(ttl(x))) && rem3.length === 0,
      'all done → "' + (ready[0] ? ttl(ready[0]) + ' · ' + ready[0].body.contents.en.replace(/\n/g, ' · ') : 'none') + '" to the admins, once (nothing the next day)');
    ok(lateIds.length >= 1 && coach2.length === lateIds.length && coachOk(coach2, lateIds, dueNow) && coach2.every(x => ttl(x) === '✅ Your new starters\' days') && !coach2.some(x => to(x).join() === s1.coach_id),
      'a coach whose starters were missing gets "✅ Your new starters\' days" once they\'re in; Jasraj\'s coach (told already) isn\'t told twice');

    // The bell sheets (Angad, 27 Oct): once their days are in, the week's starters go under NEW STARTS on that week's tab, FR on
    // the LINK FR bell sheet, HF on the JUSS HF one: NAME and COACH in capitals, OFFICE when there's no coach. Columns A and B
    // only; the plan already in those rows (BA AC = BA Academy Mon + Tue, S = Shadow day Wed) and the totals stay as they are.
    const PG = process.env.JL_BACKEND === 'pg', BRS = 'bell-test-secret-0123456789abcdefghijkl';
    await post('/dev/props', { RELAY_SECRET_SHA256: require('crypto').createHash('sha256').update(BRS).digest('hex') });
    const bellDue = async () => (await post('/dev/run', { fn: 'bellDue' })).out;
    const bellRun = async fake => { const n0 = (await getJson('/dev/pushes')).length, out = (await post('/dev/bell', { secret: BRS, fake: PG ? fake : undefined })).out;
      return { out, pushes: (await getJson('/dev/pushes')).slice(n0) }; };
    const books = async js => JSON.parse((await post('/dev/eval', { js: (js || '') + '; JSON.stringify(globalThis.__books || null)' })).out);
    ok(await bellDue() === null, 'bell sheets: nothing goes on until an admin adds their links');
    let bellNo = null; try { await api(abdT, 'setBellSheets', { links: { FR: 'x' } }); } catch (e) { bellNo = e.message; }
    let bellBad = null; try { await api(admin, 'setBellSheets', { links: { FR: 'https://example.com/not-a-sheet' } }); } catch (e) { bellBad = e.message; }
    const FRID = 'FAKEfrBELLsheet0123456789abcdefXYZ', HFID = 'FAKEhfBELLsheet0123456789abcdefXYZ';
    await api(admin, 'setBellSheets', { links: { FR: 'https://docs.google.com/spreadsheets/d/' + FRID + '/edit?usp=sharing', HF: HFID } });
    const bst0 = (await api(admin, 'availWeek', { weekEnding: WE })).bell;
    ok(/Only admins/.test(bellNo || '') && /doesn't look like a Google Sheets link/.test(bellBad || '') && bst0.tab === 'WE 25.10.26' &&
      bst0.sheets.map(x => x.key + ' ' + x.url).join() === 'FR https://docs.google.com/spreadsheets/d/' + FRID + '/edit,HF https://docs.google.com/spreadsheets/d/' + HFID + '/edit,TMM ' &&  // the Modern Milkman's (17 Dec): no link here
      (await api(abdT, 'availWeek', { weekEnding: WE })).bell === null,
      'an admin pastes the two bell sheets\' links once, on availability (kept in the app\'s settings, never in the public code); bookers can\'t, and don\'t see them');
    for (const r of dueBlank) await api(admin, 'saveAvail', { id: r.id, w1: 'IIIIIOO', w2: '-------', driver: '' });
    await api(admin, 'saveAvail', { id: mira.id, w1: '-IIIIOO', w2: '-------', driver: '' });
    // Two more, for the order (office first, then each coach's): a FR one with a coach, a HF one booked from the office
    const zara = await api(admin, 'addStarter', { weekEnding: WE, full_name: 'Zara Field', company: 'LINK', coach_id: abd.id, day1_date: '2026-10-19' });
    const ben = await api(admin, 'addStarter', { weekEnding: WE, full_name: 'Ben Okafor', company: 'JUSS', coach_id: fiza.id, day1_date: '2026-10-19' });
    for (const r of [zara, ben]) await api(admin, 'saveAvail', { id: r.id, w1: 'IIIOOOO', w2: '-------', driver: '' });
    const filled = (await api(admin, 'availWeek', { weekEnding: WE })).rows.filter(r => r.day1_date < '2026-10-20' && /[IO]/.test(r.w1) && !r.no_longer);
    const want = k => filled.filter(r => r.campaign === k).map(r => { const c = !r.office && r.coach_name ? r.coach_name.split(' ')[0] : 'Office';
      return { name: r.full_name.toUpperCase(), coach: c.toUpperCase(), office: c === 'Office' }; }).sort((a, b) => (b.office - a.office) || a.coach.localeCompare(b.coach) || a.name.localeCompare(b.name));
    const wFR = want('FR'), wHF = want('HF'), nb = x => x.name + ' (' + x.coach + ')';
    const before = await bellDue();
    await setTime('2026-10-20T18:05:00+01:00');
    const due1 = await bellDue(), dueRows = k => ((due1.sheets.find(x => x.key === k) || {}).rows || []).map(x => x.name + '|' + x.coach).join();
    ok(before === null && due1 && due1.tab === 'WE 25.10.26' && wFR.length >= 2 && wHF.length >= 1 && dueRows('FR') === wFR.map(x => x.name + '|' + x.coach).join() &&
      dueRows('HF') === wHF.map(x => x.name + '|' + x.coach).join() && !/MIRA/.test(dueRows('FR')),
      'from 18:00 the day after Day 1, everyone with Week 1 days in: FR "' + wFR.map(nb).join(', ') + '" and HF "' + wHF.map(nb).join(', ') + '" (office first, then each coach\'s; Mira, Day 1 on the Tuesday, isn\'t due till Wednesday)');
    // Google's side: the team's sheets as they are (a starter typed in by hand already, the empty rows with the plan, the totals underneath)
    const frRow = ['', '', 'NS', '', '', 'BA AC', 'BA AC', 'S', '', '', '', '-', '0'], hfRow = ['', '', '', '', 'BA AC', 'BA AC', 'S', '', '', '', '', '0', '£0.00', '£0.00'];
    const rowsOf = (n, r) => Array.from({ length: n }, () => r.slice()), total = ['Daily Total (Please DO NOT TOUCH)', '', '', '', '', '7', '0', '0', '0', '0', '0', '0', '7'];
    const cardiff = ['', '', '3️⃣', '', '1', '', '', '', '', '', '-', '1', '£20.00', '£30.00'];
    if (!PG) await books('globalThis.__books = ' + JSON.stringify({
      [FRID]: { title: '🧏🏻‍♂️LINK 2026 FR BELL SHEET  ', tabs: { 'WE 18.10.26': [['NEW STARTS']].concat(rowsOf(3, frRow)),
        'WE 25.10.26': [['LINK 2026'], ['BA NAME/ TEAM NAME ', 'COACH', 'COD STAGE'], ['ANGAD (L)', 'SATPAL', '7️⃣', '-'], ['NEW STARTS'],
          [wFR[0].name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()), 'TYPED', 'NS', '', '', 'BA AC', 'BA AC', 'S', '', '', '', '-', '0']].concat(rowsOf(wFR.length + 1, frRow), [total]) } },
      [HFID]: { title: '🍋JUSS HF🍋 BELLSHEET ', tabs: { ' WE 25.10.2026': [['', 'LEADER'], ['JUSS SLOUGH'], ['NEW STARTS - SLOUGH']].concat(rowsOf(wHF.length - 1, hfRow), [['M1 CLUB CARDIFF'], cardiff]) } },
    }));
    const b1 = await bellRun({ 'NEW STARTS': { rows: ['already'] }, 'NEW STARTS - SLOUGH': { rows: wHF.map((x, i) => (i === wHF.length - 1 ? 'full' : 'added')) } });
    const st = k => b1.out.sheets.find(x => x.key === k).rows.map(x => x.status).join();
    ok(st('FR') === ['already'].concat(wFR.slice(1).map(() => 'added')).join() && st('HF') === wHF.map((x, i) => (i === wHF.length - 1 ? 'full' : 'added')).join(),
      'Google writes them in: FR ' + st('FR') + ' (the one the team typed in already is left alone); HF ' + st('HF') + ' (one more than the empty rows)');
    if (!PG) {
      const bk = await books(), fr = bk[FRID].tabs['WE 25.10.26'], hf = bk[HFID].tabs[' WE 25.10.2026'];
      const frNew = fr.slice(5, 5 + wFR.length - 1), frLeft = fr.slice(5 + wFR.length - 1, -1);
      ok(frNew.map(r => r[0] + '|' + r[1]).join() === wFR.slice(1).map(x => x.name + '|' + x.coach).join() && frNew.concat(frLeft).every(r => r.slice(2).join() === frRow.slice(2).join()) &&
        frLeft.length === 2 && frLeft.every(r => !r[0] && !r[1]) && fr[4][1] === 'TYPED' && fr[fr.length - 1].join() === total.join() &&
        hf.slice(3, 3 + wHF.length - 1).every((r, i) => r[0] === wHF[i].name && r[1] === wHF[i].coach && r.slice(2).join() === hfRow.slice(2).join()) &&
        hf[hf.length - 2][0] === 'M1 CLUB CARDIFF' && hf[hf.length - 1].join() === cardiff.join() && bk[FRID].tabs['WE 18.10.26'].slice(1).every(r => !r[0]),
        'on the sheets: NAME and COACH in columns A and B of the empty rows, in order; NS / BA AC / BA AC / S, the totals, the next section (M1 CLUB CARDIFF) and last week\'s tab untouched; tab "WE 25.10.26" and " WE 25.10.2026" both found');
    }
    const nAdd = wFR.length - 1 + wHF.length - 1, onP = b1.pushes.filter(x => /^🔔 On the bell sheets/.test(ttl(x))), notP = b1.pushes.filter(x => /^🔔 Bell sheets: not done yet/.test(ttl(x)));
    const lastHF = wHF[wHF.length - 1];
    const addBody = [wFR.length > 1 ? 'FR ' + (wFR.length - 1) + ': ' + wFR.slice(1).map(nb).join(', ') : '', wHF.length > 1 ? 'HF ' + (wHF.length - 1) + ': ' + wHF.slice(0, -1).map(nb).join(', ') : ''].filter(Boolean).join('\n') + '\nWE 25.10.26, under New Starts.';
    ok(onP.length === adminIds.length && onP.every(x => isAdm(to(x)[0])) && ttl(onP[0]) === '🔔 On the bell sheets: ' + nAdd + ' new starter' + (nAdd === 1 ? '' : 's') && onP[0].body.contents.en === addBody &&
      notP.length === adminIds.length && notP[0].body.contents.en === 'No empty rows left under NEW STARTS - SLOUGH on the HF bell sheet for ' + lastHF.name + '. Copy in more empty rows and they go on within 5 minutes.',
      'the admins hear: "' + (onP[0] ? ttl(onP[0]) + ' · ' + onP[0].body.contents.en.replace(/\n/g, ' · ') : 'none') + '" and "' + (notP[0] ? notP[0].body.contents.en : 'none') + '"');
    const b2 = await bellRun({ 'NEW STARTS - SLOUGH': { rows: ['full'] } }), bst1 = (await api(admin, 'availWeek', { weekEnding: WE })).bell, sh = k => bst1.sheets.find(x => x.key === k);
    ok(b2.out.sheets.length === 1 && b2.out.sheets[0].rows.map(x => x.name).join() === lastHF.name && !b2.pushes.length && sh('FR').on === wFR.length && sh('HF').on === wHF.length - 1 &&
      sh('HF').problems.length === 1 && /No empty rows left/.test(sh('HF').problems[0]) && !sh('FR').problems.length && (PG || sh('FR').title === '🧏🏻‍♂️LINK 2026 FR BELL SHEET'),
      'five minutes later only the one left over is tried again, with no second alert; the card on availability: FR ' + sh('FR').on + ' on, HF ' + sh('HF').on + ' on, "No empty rows left…"');
    if (!PG) await books('globalThis.__books["' + HFID + '"].tabs[" WE 25.10.2026"].splice(3 + ' + (wHF.length - 1) + ', 0, ' + JSON.stringify(hfRow) + ')');
    const b3 = await bellRun({ 'NEW STARTS - SLOUGH': { rows: ['added'] } }), on3 = b3.pushes.filter(x => /^🔔 On the bell sheets/.test(ttl(x)));
    const bst2 = (await api(admin, 'availWeek', { weekEnding: WE })).bell, b4 = await bellRun({});
    ok(on3.length === adminIds.length && ttl(on3[0]) === '🔔 On the bell sheets: 1 new starter' && on3[0].body.contents.en.startsWith('HF 1: ' + nb(lastHF)) &&
      bst2.sheets.find(x => x.key === 'HF').on === wHF.length && !bst2.sheets.find(x => x.key === 'HF').problems.length && b4.out === null && !b4.pushes.length,
      'a row copied in → on within 5 minutes ("' + (on3[0] ? on3[0].body.contents.en.split('\n')[0] : 'none') + '"), the warning goes; then nothing more to do');
    // Switched FR → HF after going on the FR sheet (28 Oct): onto the HF sheet too, and the admins clear the FR row (the app never deletes rows)
    const mvR = filled.find(r => r.campaign === 'FR' && r.candidate_id), sentB4 = (await post('/dev/eval', { js: 'PropertiesService.getScriptProperties().getProperty("BELL_SENT_' + WE + '")' })).out;
    const mvWas = (await api(admin, 'getCandidate', { id: mvR.candidate_id })).campaign;
    await api(admin, 'setCampaign', { id: mvR.candidate_id, campaign: 'HF' });
    if (!PG) await books('globalThis.__books["' + HFID + '"].tabs[" WE 25.10.2026"].splice(3 + ' + wHF.length + ', 0, ' + JSON.stringify(hfRow) + ')');
    const dueMv = await bellDue(), bMv = await bellRun({ 'NEW STARTS - SLOUGH': { rows: ['added'] } }), mvP = bMv.pushes.filter(x => /^🔔 Bell sheets: moved campaign/.test(ttl(x)));
    ok(dueMv && dueMv.sheets.length === 1 && dueMv.sheets[0].key === 'HF' && dueMv.sheets[0].rows.map(x => x.name).join() === mvR.full_name.toUpperCase() &&
      mvP.length === adminIds.length && mvP[0].body.contents.en.startsWith(mvR.full_name.toUpperCase() + ': clear them from the FR bell sheet'),
      'placed in HF after going on the FR sheet: onto the HF one too, and the admins hear "' + (mvP[0] ? mvP[0].body.contents.en.split('\n')[0] : 'none') + '"');
    await api(admin, 'setCampaign', { id: mvR.candidate_id, campaign: mvWas || '' });
    await post('/dev/props', { ['BELL_SENT_' + WE]: sentB4 });
    // Placed on the Modern Milkman after going on the FR sheet (11 Nov): no TMM bell sheet is linked here, so they're on neither, and
    // the admins are told once to clear the FR row (before: nothing was said, and they stayed counted as on the FR sheet). Since
    // 17 Dec the Modern Milkman has a bell sheet of its own: with its link in, they'd go on it (badges.js)
    const frOn = async () => (await api(admin, 'availWeek', { weekEnding: WE })).bell.sheets.find(x => x.key === 'FR').on, frOn0 = await frOn();
    await api(admin, 'setCampaign', { id: mvR.candidate_id, campaign: 'TMM' });
    const tm0 = (await getJson('/dev/pushes')).length, dueTm = await bellDue(), tmP = (await getJson('/dev/pushes')).slice(tm0).filter(x => /^🔔 Bell sheets: moved campaign/.test(ttl(x)));
    const tm1 = (await getJson('/dev/pushes')).length; await bellDue();
    const tmAgain = (await getJson('/dev/pushes')).slice(tm1).filter(x => /^🔔 Bell sheets/.test(ttl(x)));
    ok(dueTm === null && tmP.length === adminIds.length && tmP[0].body.contents.en.startsWith(mvR.full_name.toUpperCase() + ': clear them from the FR bell sheet') &&
      /No bell sheet is linked for where they are now/.test(tmP[0].body.contents.en) && !tmAgain.length && await frOn() === frOn0 - 1,
      'placed on the Modern Milkman after going on the FR sheet: on neither sheet, the admins hear once "' + (tmP[0] ? tmP[0].body.contents.en.split('\n')[0] : 'none') + '", and the FR count drops by one');
    await api(admin, 'setCampaign', { id: mvR.candidate_id, campaign: mvWas || '' });
    await post('/dev/props', { ['BELL_SENT_' + WE]: sentB4 });
    if (!PG) {  // the same person typed a little differently by hand is already there (28 Oct: "HILAIRE (EMMANUEL) EBILA" went on twice)
      const hand = mvR.full_name.toUpperCase().split(' '), handName = hand[0] + ' (NICK) ' + hand.slice(1).join('-');
      const relayB = rows => post('/api', { action: 'relayBell', secret: BRS, id: FRID, we: '2026-10-25', section: 'NEW STARTS', rows: rows });
      ok((await relayB([[handName, 'OFFICE']])).data.rows[0] === 'already', '"' + handName + '" counts as ' + mvR.full_name.toUpperCase() + ', already on the sheet: not added again');
    }
    await setTime('2026-10-21T18:05:00+01:00');
    const due5 = await bellDue(), b5 = await bellRun({}), on5 = b5.pushes.filter(x => /^🔔 On the bell sheets/.test(ttl(x)));
    ok(due5 && due5.sheets.length === 1 && due5.sheets[0].key === 'FR' && due5.sheets[0].rows.map(nb).join() === 'MIRA MANUAL (OFFICE)' && on5.length === adminIds.length &&
      on5[0].body.contents.en.startsWith('FR 1: MIRA MANUAL (OFFICE)') && (PG || (await books())[FRID].tabs['WE 25.10.26'].some(r => r[0] === 'MIRA MANUAL' && r[1] === 'OFFICE')),
      'Wednesday 18:00 (the day after her Day 1): Mira goes on, under the FR ones, coach OFFICE (booked by Fiza)');
    // What's in the way, once each: no tab for the week yet; Google not updated yet
    const sentWas = JSON.parse((await post('/dev/eval', { js: 'PropertiesService.getScriptProperties().getProperty("BELL_SENT_' + WE + '")' })).out);
    await post('/dev/props', { ['BELL_SENT_' + WE]: '{}' });
    const prob = { 'NEW STARTS': { error: 'no tab' }, 'NEW STARTS - SLOUGH': { error: 'relay relayBell: Not allowed' } };
    const b6 = await bellRun(prob), b7 = await bellRun(prob), not6 = b6.pushes.filter(x => /^🔔 Bell sheets: not done yet/.test(ttl(x)));
    const left6 = await bellDue();
    if (PG) ok(not6.length === adminIds.length && not6[0].body.contents.en === 'The FR bell sheet has no "WE 25.10.26" tab yet: they go on as soon as it\'s there.\nGoogle\'s copy of the app needs the new Code.gs (paste it, then Deploy → New version).' &&
      !b7.pushes.length && left6.sheets.length === 2, 'what\'s in the way, once each: "' + (not6[0] ? not6[0].body.contents.en.replace(/\n/g, ' · ') : 'none') + '"; nobody is marked as on');
    else ok(!b6.pushes.length && b6.out.sheets.every(x => x.rows.every(r => r.status === 'already')) && left6 === null,
      'everyone already on the sheet (asked again from scratch): nothing written twice, no alert');
    await post('/dev/props', { ['BELL_SENT_' + WE]: JSON.stringify(sentWas), ['BELL_PROBLEM_' + WE]: '{}' });
    if (!PG) {
      const rb = x => relay2('relayBell', Object.assign({ secret: BRS, id: FRID, we: '2026-10-25', section: 'NEW STARTS', rows: [['NEW PERSON', 'OFFICE']] }, x));
      const relay2 = (action, extra) => post('/api', Object.assign({ action }, extra || {}));
      ok((await rb({ secret: 'guess' })).error === 'Not allowed' && (await rb({ section: 'TOTALS' })).error === 'Not allowed' && (await rb({ id: 'x' })).error === 'Not allowed' &&
        (await rb({ we: '2026-11-01' })).data.error === 'no tab' && (await rb({ we: '2026-10-18', section: 'NEW STARTS - SLOUGH', id: HFID })).data.error === 'no tab' &&
        (await rb({ section: 'NEW STARTERS' })).data.rows[0] === 'added',
        'Google only writes a NEW STARTS section on a week\'s tab, with the key: no tab for the week → "no tab"; one NEW STARTS section by another name is still found');
    }
    for (const r of dueBlank) await api(admin, 'saveAvail', { id: r.id, w1: '-------', w2: '-------', driver: '' });
    await api(admin, 'saveAvail', { id: mira.id, w1: '-------', w2: '-------', driver: '' });
    for (const r of [zara, ben]) await api(admin, 'removeStarter', { id: r.id });
    await setTime('2026-10-20T10:00:00+01:00');
    // Every booker has a New starts tab (Angad, 27 Oct: Hasini, coaching in the BA Academy, couldn't find hers; "they can see the
    // entire availability for everyone"): every new starter in the office, read-only, no back arrow
    await api(admin, 'gradeStarter', { id: s1.id, grade: 'A' });  // everyone sees the A (Angad, 27 Oct: "whatever I see on my account is what the booker should be able to see")
    await bp.goto(APP + 'index.html'); await bp.waitForSelector('.tabbar button[data-tab=avail]');
    const bTabs = await bp.$$eval('.tabbar button', e => e.map(x => x.innerText.trim().replace(/\s+/g, ' ')));
    await bp.click('.tabbar button[data-tab=avail]'); await bp.waitForSelector('.avrow');
    const allNow = (await api(admin, 'availWeek', { weekEnding: WE })).rows.filter(r => !r.no_longer);
    const nsNames = await bp.$$eval('.avrow .name', e => e.map(x => x.textContent));
    ok(bTabs.includes('NS Availability') && (await bp.textContent('#abTitle')) === 'NS Availability' && (await bp.$eval('#abBack', b => b.hidden)) &&
      nsNames.length === allNow.length && allNow.every(r => nsNames.includes(r.full_name)) && nsNames.includes('Adham Soliman') &&
      !(await bp.$('button.avrow')) && !(await bp.$('#avadd')) && (await ap.$$('.tabbar button[data-tab=avail]')).length === 0 &&
      !(await bp.$('#avposter')) && !(await bp.$('#avpdf')) && !!(await bp.$('#avpdfw1')) && !!(await bp.$('#avpdfw2')) && !(await bp.$('.avdays')) && !(await bp.$('#avwk')) && !(await bp.$('a[href^="tel:"]')) &&
      (await bp.$$('.avrow .avwk2')).length === 2 * nsNames.length && !/Windsor \| Law graduate/.test(await bp.innerText('#page')) &&
      (await bp.$$('.avA')).length === 1 && !!(await bp.$('.avcell:has-text("' + s1.full_name + '") .avA.on')) && !(await bp.$('[data-ava]')),
      'every booker has a New starts tab (' + bTabs.join(' · ') + '): all ' + nsNames.length + ' new starters in the office, anyone\'s coach (Adham is Abdullahi\'s): name, coach, Week 1 and Week 2 days on screen (no poster, day counts, numbers or notes); admins keep the full page in Day 1');
    // …and the details in the PDF, a week at a time (Angad, 27 Oct: "bookers should be able to click on the PDF and see the details")
    const bpd = await pdfDl(bp, '#avpdfw2'), bpdPath = `${SHOTS}/52b-booker-availability.pdf`; await bpd.saveAs(bpdPath);
    const bpdRaw = fs.readFileSync(bpdPath, 'latin1');
    ok(bpd.suggestedFilename() === 'NS Availability W2 w-e 25.10.2026.pdf' && bpdRaw.includes('(' + s1.mobile + ') Tj') && /\(Notes: Windsor \| Law graduate\) Tj/.test(bpdRaw) &&
      [...bpdRaw.matchAll(/0\.5 0\.66 0\.18 rg [\d.]+ [\d.]+ 133 19 re f\n[^\n]*\n[^\n]*\(([^)]*)\) Tj/g)].map(m => m[1]).join() === s1.full_name,
      'a booker\'s 📄 Week 2 PDF has the details: numbers, coach, days and notes, and the A\'s name in green, as on everyone\'s');
    // Presenters fill it in (Angad, 27 Oct: "whoever is the presenter… the ability to edit the availability"): the full page in their own
    // New starts tab, but the A is the admins'
    await pp.goto(APP + 'index.html'); await pp.waitForSelector('.tabbar button[data-tab=avail]');
    await pp.click('.tabbar button[data-tab=avail]'); await pp.waitForSelector('.avrow');
    const pSave = await api(nathan, 'saveAvail', { id: s1.id, w1: s1b.w1, w2: (await api(admin, 'availWeek', { weekEnding: WE })).rows.find(r => r.id === s1.id).w2, driver: 'Yes', notes: 'Windsor | Law graduate' });
    ok(!!(await pp.$('button.avrow')) && !!(await pp.$('#avposter')) && !!(await pp.$('#avpdf')) && !!(await pp.$('#avadd')) && !(await pp.$('[data-ava]')) && !!(await pp.$('.avA.on.ro')) &&
      (await pp.textContent('#abTitle')) === 'NS Availability' && pSave && pSave.updated_by === 'Nathan Smith',
      'a presenter (Nathan) has New starts with the full page and fills it in (saved by Nathan Smith); the A shows for them, but only admins set it');
    await api(admin, 'gradeStarter', { id: s1.id, grade: '' });
    const jasW = await bp.$eval('.avrow:has-text("' + s1.full_name + '")', e => [...e.querySelectorAll('.avwk2')].map(w => w.querySelector('b').textContent + ' ' + [...w.querySelectorAll('.avc.in')].map(x => x.textContent).join(' ')).join(' | '));
    ok(/^W1 Mo Tu We Th Fr \| W2 /i.test(jasW), 'each starter shows Week 1 and Week 2 together: "' + jasW + '"');
    await bp.click('#abMe'); await bp.waitForSelector('#mLogout');
    const noMenu = !(await bp.$('#mAvail'));
    await bp.evaluate(() => { document.getElementById('menu').hidden = true; });
    ok(noMenu, 'with New starts in the bottom bar, the account menu doesn\'t repeat it');
    await shot(bp, '50d-booker-new-starts');
    // On the phone: Day 1 → 🗓️ Availability
    await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=academy]');
    await ap.click('.tabbar button[data-tab=academy]'); await ap.waitForSelector('#goAvail');
    await ap.click('#goAvail'); await ap.waitForSelector('#avprev');
    for (let i = 0; i < 4 && (await ap.textContent('.seg-nav b')) !== 'Sun 25 Oct'; i++) {  // it opens on the Day 1 tab's week (this one or next)
      const was = await ap.textContent('.seg-nav b'); await ap.click('#avprev'); await ap.waitForFunction(w => document.querySelector('.seg-nav b').textContent !== w, was);
    }
    await ap.waitForSelector('.avrow');
    const avTxt = await ap.innerText('#page'), monIn = av.rows.filter(r => r.id === s1.id ? true : false).length;
    ok(/Started .*Day 1 w\/e/i.test(avTxt) && /Sun 25 Oct/.test(avTxt) && (await ap.$$('.avrow')).length === av.rows.length + 1 && new RegExp(blanks.length + ' with no Week 1 days yet: ' + bNames.join(', '), 'i').test(avTxt) &&
      (await ap.$$eval('.avd i', e => e.map(x => x.textContent)))[0] === String(monIn) && /🚗 1/.test(await ap.innerText('.avdays')) && !!(await ap.$('.avrow img.avph')),
      'Day 1 → 🗓️ Availability: Week 1 w/e 25 Oct, headcount per day (Mon ' + monIn + ', 🚗 1), each starter\'s days, photo, and "' + blanks.length + ' with no Week 1 days yet: ' + bNames.join(', ') + '"');
    // Pictures on the list: bigger, and cropped to the face (Angad, 27 Oct: "so it's clearly visible")
    // (336 × 400 since 23 Nov, twice what they were: sharp on a phone's screen)
    await ap.waitForFunction(() => { const i = document.querySelector('.avrow img[data-thumb]'); return i && i.naturalWidth === 336; }, null, { timeout: 15000 });
    const thumb = await ap.$eval('.avrow img[data-thumb]', i => i.naturalWidth + '×' + i.naturalHeight + ' shown ' + i.clientWidth + '×' + i.clientHeight);
    ok(thumb === '336×400 shown 64×76', 'each starter\'s picture on availability is bigger and cropped to the face (' + thumb + ')');
    await shot(ap, '50-availability');
    // The bell sheets card (admins): how many are on each, and the links pasted once
    const bellTxt = await ap.innerText('.avbell');
    ok(/🔔 Bell sheets · WE 25\.10\.26/.test(bellTxt) && bellTxt.includes((wFR.length + 1) + ' on ✓') && bellTxt.includes(wHF.length + ' on ✓') && /from 18:00 the day after their Day 1/.test(bellTxt) &&
      (await ap.$$eval('.avbell a', a => a.map(x => x.href))).join() === 'https://docs.google.com/spreadsheets/d/' + FRID + '/edit,https://docs.google.com/spreadsheets/d/' + HFID + '/edit',
      'availability shows the admins the bell sheets card: "' + bellTxt.split('\n').slice(0, 3).join(' · ') + '"');
    await ap.click('#avbellset'); await ap.waitForSelector('#bsHF');
    const bsWas = await ap.inputValue('#bsFR'), bsWasHF = await ap.inputValue('#bsHF');
    await ap.fill('#bsFR', ''); await ap.fill('#bsHF', ''); await ap.click('#bssave'); await ap.waitForSelector('#bserr .err');
    const bsEmpty = await ap.innerText('#bserr');
    await ap.fill('#bsFR', bsWas); await ap.fill('#bsHF', bsWasHF);
    await ap.fill('#bsHF', 'not a link'); await ap.click('#bssave'); await ap.waitForFunction(() => /doesn't look like/.test(document.querySelector('#bserr').textContent), null, { timeout: 8000 }).catch(() => {});
    const bsErr = await ap.innerText('#bserr');
    await ap.click('#bscancel'); await ap.waitForSelector('#bsHF', { state: 'detached' });
    ok(bsWas === 'https://docs.google.com/spreadsheets/d/' + FRID + '/edit' && /doesn't look like a Google Sheets link \(HF\)/.test(bsErr) && /Paste each bell sheet's link into its box first/.test(bsEmpty) &&
      (await api(admin, 'availWeek', { weekEnding: WE })).bell.sheets.find(x => x.key === 'HF').url.includes(HFID),
      '🔗 Change the links: the current ones are filled in; something that isn\'t a link is refused ("' + bsErr.trim() + '"), and nothing changes');
    // A = one of the best new starts (Angad, 27 Oct: "so I can just tap on that"): green, one tap on and one off, for the people
    // who do the one-to-ones only
    const aSel = '.avcell:has-text("' + s1.full_name + '") .avA', aOf = async tok => ((await api(tok, 'availWeek', { weekEnding: WE })).rows.find(r => r.id === s1.id) || {}).grade;
    const aSaved = async want => { for (let i = 0; i < 50 && (await aOf(admin)) !== want; i++) await new Promise(r => setTimeout(r, 100)); return aOf(admin); };  // the tap shows at once, saves just after
    const aBtns = (await ap.$$('.avA')).length, aRows = (await ap.$$('.avrow')).length;
    await ap.click(aSel); await ap.waitForSelector(aSel + '.on');
    const aBg = await ap.$eval(aSel, b => getComputedStyle(b).backgroundColor), aSheet = !!(await ap.$('.sheet-back'));
    const aOn = await aSaved('A'), aBooker = await aOf(abdT), aPres = await aOf(nathan);
    let aNo = null; try { await api(abdT, 'gradeStarter', { id: s1.id, grade: 'A' }); } catch (e) { aNo = e.message; }
    let aNoP = null; try { await api(nathan, 'gradeStarter', { id: s1.id, grade: '' }); } catch (e) { aNoP = e.message; }
    let aBad = null; try { await api(admin, 'gradeStarter', { id: s1.id, grade: 'B' }); } catch (e) { aBad = e.message; }
    await ap.click(aSel); await ap.waitForSelector(aSel + ':not(.on)');
    const aOff = await aSaved('');
    await ap.click(aSel); await ap.waitForSelector(aSel + '.on');
    ok(aBtns === aRows && aRows > 0 && aBg === 'rgb(22, 128, 74)' && !aSheet && aOn === 'A' && aBooker === 'A' && aPres === 'A' && /Only admins mark an A/.test(aNo || '') && /Only admins mark an A/.test(aNoP || '') && /A, or nothing/.test(aBad || '') &&
      aOff === '' && (await aSaved('A')) === 'A',
      'tap A on a starter: it goes green (' + aBg + ') and is kept, without opening their page; tap again and it\'s off; bookers and presenters see it, only admins set it');
    await ap.$eval(aSel, b => b.scrollIntoView({ block: 'center' })); await shot(ap, '50c-availability-A');
    await ap.click('.avrow:has-text("Mira Manual")'); await ap.waitForSelector('#avw1');
    ok(await ap.$('#avw1 button[data-i="0"][disabled]') && !(await ap.$('#avw1 button[data-i="1"][disabled]')), 'her Monday is before her Day 1 (Tuesday): blank, can\'t be ticked');
    await ap.click('#avw1 button[data-i="1"]'); await ap.click('#avw1 button[data-i="2"]'); await ap.click('#avw1 button[data-i="2"]');
    ok((await ap.textContent('#avw1 button[data-i="1"] small')) === 'IN' && (await ap.textContent('#avw1 button[data-i="2"] small')) === 'OUT', 'tap a day: in, tap again: out');
    await ap.click('.avfill[data-w="w2"]'); await ap.click('.sheet .chip[data-v="No"]');
    const photoBuf = Buffer.from(jpg.split(',')[1], 'base64');
    // A photo goes through the crop screen first (Angad, 27 Oct: head and shoulders, like the Canva pages): framed by itself,
    // drag / pinch / the slider to adjust, ✅ Use photo. Camera or photo library (no capture= here, so both are offered).
    ok(!(await ap.$('#avcam[capture]')), 'the availability photo can be taken or picked from the library');
    await ap.setInputFiles('#avcam', { name: 'mira.jpg', mimeType: 'image/jpeg', buffer: photoBuf });
    await ap.waitForSelector('.cropback .cropbox img');
    const cropTxt = await ap.innerText('.cropcard'), boxAR = await ap.$eval('.cropbox', b => b.clientWidth / b.clientHeight);
    const zoomBefore = await ap.$eval('.cropbox img', i => i.style.transform);
    await ap.fill('#cropz', '40'); await ap.dispatchEvent('#cropz', 'input');
    const zoomAfter = await ap.$eval('.cropbox img', i => i.style.transform);
    ok(/Mira's photo/.test(cropTxt) && /head and shoulders/i.test(cropTxt) && Math.abs(boxAR - 214 / 255) < 0.02 && zoomBefore !== zoomAfter,
      'the crop screen: "Mira\'s photo", a portrait frame the shape of the poster\'s, the slider zooms');
    await shot(ap, '51b-photo-crop');
    await ap.click('#cropok');
    await ap.waitForSelector('.sheet #avph img.avph');
    const miraPh = (await api(admin, 'availPhotos', { weekEnding: WE })).photos[mira.id] || '';
    const miraDim = await ap.evaluate(src => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth + '×' + i.naturalHeight); i.src = src; }), miraPh);
    ok(miraDim === '480×572' && miraPh.length < 140000, 'saved cropped: the small copy for lists is 480×572 (' + Math.round(miraPh.length / 1000) + 'k characters); the full-size one is kept beside it (dev/photos.js)');
    // A long note, as the team write them (Angad, 27 Oct: "I want to see all the notes" on the PDF)
    const MIRA_NOTE = 'Slough | retail. Lives in Southall, two buses to the office, so 10:00 on Thursdays; wants HelloFresh later on; her sister works at Tesco Slough and may refer two friends';
    await ap.fill('#avnotes', MIRA_NOTE);
    await shot(ap, '51-availability-edit');
    await ap.click('#avsave'); await ap.waitForFunction(() => !document.querySelector('.sheet-back'));
    const miraNow = (await api(admin, 'availWeek', { weekEnding: WE })).rows.find(r => r.id === mira.id);
    ok(miraNow.w1 === '-IO----' && miraNow.w2 === 'IIIIIOO' && miraNow.driver === 'No' && miraNow.notes === MIRA_NOTE && miraNow.has_photo,
      'saved from the phone: Week 1 Tue in, Wed out; Week 2 "Mon–Fri in, weekend out"; no car; notes; the photo taken with the camera');
    await ap.click('#avwk button[data-wk="2"]'); await ap.waitForSelector('#avwk button.on[data-wk="2"]');
    ok(/Week 2: Mon 26 Oct – Sun 1 Nov/.test(await ap.innerText('#page')), 'Week 2 = the week after their Day 1 week');
    const apd = await pdfDl(ap, '#avpdf'), apPath = `${SHOTS}/52-availability.pdf`; await apd.saveAs(apPath);
    const apRaw = fs.readFileSync(apPath, 'latin1');
    ok(apd.suggestedFilename() === 'NS Availability W2 w-e 25.10.2026.pdf' && /\(NS Availability · Week 2\) Tj/.test(apRaw) && /\(Mira Manual\) Tj/.test(apRaw) && /\(IN\) Tj/.test(apRaw) &&
      /\(Fundraising · \d+\) Tj/.test(apRaw) && /\(Sun\) Tj/.test(apRaw), '📄 PDF like the old sheet: "NS Availability W2 w-e 25.10.2026.pdf", a table per campaign, Monday to Sunday IN / OUT');
    const pdfLines = [...apRaw.matchAll(/\(((?:[^()\\]|\\.)*)\) Tj/g)].map(m => m[1].replace(/\\(.)/g, '$1')), noteAt = pdfLines.findIndex(l => l.startsWith('Notes: Slough'));
    const noteTxt = noteAt < 0 ? '' : pdfLines.slice(noteAt).filter((l, i, a) => i === 0 || !/^Notes: |^\d+$/.test(l)).slice(0, 4).join(' ');
    ok(noteTxt.startsWith('Notes: ' + MIRA_NOTE) && pdfLines.slice(noteAt, noteAt + 3).every(l => !/\.\.\.$/.test(l)) && !pdfLines.includes('Notes'),
      'every note in full on the PDF, under the starter, across the table (no Notes column cutting it short): "' + pdfLines.slice(noteAt, noteAt + 2).join(' / ') + '"');
    // An A (best new start) shows on the PDF as their name highlighted in HelloFresh green (Angad, 27 Oct), with a key
    const greens = [...apRaw.matchAll(/0\.5 0\.66 0\.18 rg ([\d.]+) ([\d.]+) 133 19 re f\n[^\n]*\n[^\n]*\(([^)]*)\) Tj/g)].map(m => m[3]);
    ok(greens.join() === s1.full_name && pdfLines.some(l => /Name in green = A, one of the best new starts/.test(l)),
      'an A on availability = their name highlighted in HelloFresh green on the PDF (' + greens.join() + '), and a key: "Name in green = A, one of the best new starts"');
    try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', apPath, `${SHOTS}/52-availability`]); } catch (e) { /* no renderer here */ }
    // 📸 The poster (Angad, 27 Oct): the app's welcome header, HELLO FRESH and FUNDRAISING ribbons and Mission footer, with each
    // starter as on the team's Canva pages: photo, NAME, then "OFFICE" (booked from the office) or "<COACH> - PR". 🏢 Office can be the coach.
    const avNow = (await api(admin, 'availWeek', { weekEnding: WE })).rows, frOne = avNow.find(r => !r.office && r.coach_id);
    if (frOne) {
      await ap.click('.avrow:has-text("' + frOne.full_name + '")'); await ap.waitForSelector('#avcoach');
      await ap.selectOption('#avcoach', 'office'); await ap.click('#avsave'); await ap.waitForFunction(() => !document.querySelector('.sheet-back'));
    }
    const avOff = (await api(admin, 'availWeek', { weekEnding: WE })).rows;
    const frOff = frOne && avOff.find(r => r.id === frOne.id);
    ok(frOff && frOff.coach_id === 'office' && frOff.coach_name === 'Office' && frOff.office, 'Coach → 🏢 Office: saved, and marked office (' + (frOne ? frOne.full_name : '?') + ')');
    await ap.click('#avposter'); await ap.waitForSelector('#avpimg[data-info]', { timeout: 15000 });
    const pInfo = JSON.parse(await ap.getAttribute('#avpimg', 'data-info')), allP = pInfo.groups.map(pg => pg.camp + ': ' + pg.people.join(', ')).join(' / ');
    const expLabel = r => (r.office ? 'OFFICE' : (r.coach_name || '').split(' ')[0].toUpperCase() + ' - PR');
    const camps = pInfo.groups.map(pg => pg.camp).join(), pageDims = await ap.$$eval('#avpimg', a => a.map(i => i.naturalWidth + '×' + i.naturalHeight));
    ok(pInfo.we === WE && (camps === 'HF,FR' || camps === 'FR' || camps === 'HF') && pageDims.join() === '1536×2304' &&
      avOff.every(r => allP.includes(r.full_name + ' · ' + expLabel(r))) && allP.includes('Mira Manual · OFFICE · photo') && allP.includes(s1.full_name + ' · ' + expLabel(s1) + ' · photo') &&
      pInfo.groups.every(pg => { const ls = pg.people.map(x => / · OFFICE/.test(x)); return ls.indexOf(false) < 0 || ls.lastIndexOf(true) < ls.indexOf(false); }),
      '📸 Poster (' + pageDims.join() + '): HelloFresh then Fundraising, Office first, then each coach\'s: ' + allP);
    fs.writeFileSync(`${SHOTS}/53-new-starters-poster.jpg`, Buffer.from(await ap.$eval('#avpimg', im => fetch(im.src).then(r => r.arrayBuffer()).then(b => Array.from(new Uint8Array(b))))));
    if (frOne) await api(admin, 'saveAvail', { id: frOne.id, w1: frOne.w1, w2: frOne.w2, driver: frOne.driver, notes: frOne.notes, coach_id: frOne.coach_id });
    const posterNames = ['JL-new-starters-' + WE + '.jpg'];
    const posterDls = [], onDl = d => posterDls.push(d.suggestedFilename());
    ap.on('download', onDl);
    await ap.click('#avpsave');
    for (let i = 0; i < 50 && posterDls.length < posterNames.length; i++) await ap.waitForTimeout(100);
    ap.off('download', onDl);
    ok(JSON.stringify(posterDls) === JSON.stringify(posterNames), '⬇️ Save on a computer / Android: downloads it (' + posterDls.join(', ') + ')');
    // iPhone (Angad, 27 Oct): a download there only reaches Files, as a grey "JPG" page with "Open in Preview". Save opens the
    // Share sheet instead, whose "Save Image" puts it in Photos. Same for the daily bulletin's Save.
    const iosCtx = await browser.newContext(Object.assign({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1' }, PHONE));
    await iosCtx.addInitScript(() => { navigator.canShare = d => !!(d && d.files); navigator.share = d => { window.__shared = (window.__shared || []).concat(d.files.map(f => f.name + ' ' + f.type)); return Promise.resolve(); }; });
    const ip = await iosCtx.newPage();
    let iosDl = 0; ip.on('download', () => { iosDl++; });
    await loginUi(ip, 'angad@linkmarketing.org.uk');
    await ip.click('.tabbar button[data-tab=academy]'); await ip.waitForSelector('#goAvail');
    await ip.click('#goAvail'); await ip.waitForSelector('#avprev');
    for (let i = 0; i < 4 && (await ip.textContent('.seg-nav b')) !== 'Sun 25 Oct'; i++) {
      const was = await ip.textContent('.seg-nav b'); await ip.click('#avprev'); await ip.waitForFunction(w => document.querySelector('.seg-nav b').textContent !== w, was);
    }
    await ip.waitForSelector('#avposter'); await ip.click('#avposter'); await ip.waitForSelector('#avpimg[data-info]', { timeout: 15000 });
    await ip.click('#avpsave');
    await ip.waitForFunction(n => (window.__shared || []).length === n, posterNames.length);
    const iosToast = await ip.textContent('#toast').catch(() => '');
    await ip.click('.sheet-back', { position: { x: 5, y: 5 } }); await ip.waitForFunction(() => !document.querySelector('.sheet-back'));
    await ip.click('.tabbar button[data-tab=today]'); await ip.waitForSelector('#bullDaily'); await ip.click('#bullDaily');
    await ip.waitForSelector('#bsave:not([hidden])', { timeout: 15000 }); await ip.click('#bsave');
    await ip.waitForFunction(n => (window.__shared || []).length === n + 1, posterNames.length);
    const shared = await ip.evaluate(() => window.__shared), nP = posterNames.length;
    ok(JSON.stringify(shared.slice(0, nP)) === JSON.stringify(posterNames.map(n => n + ' image/jpeg')) && /^JL-stats-\d{4}-\d\d-\d\d\.jpg image\/jpeg$/.test(shared[nP]) && iosDl === 0 &&
      /Save (\d+ Images|Image)/.test(iosToast || ''),
      'iPhone: ⬇️ Save opens the Share sheet with the JPEGs ("' + (iosToast || '').trim() + '"), not the grey file page (poster: ' + shared.slice(0, nP).join(', ') + '; bulletin: ' + shared[nP] + ')');
    await iosCtx.close();
    // 🗑️ Remove from the phone: two taps, then "↩️ Put back" at the top of the list. The poster fills the screen, so it has a ✕ (Angad, 27 Oct)
    ok(await ap.isVisible('#avpx'), 'the poster has a ✕ at the top to close it');
    await ap.click('#avpx'); await ap.waitForFunction(() => !document.querySelector('.sheet-back'));
    await ap.click('.avrow:has-text("Mira Manual")'); await ap.waitForSelector('#avdel');
    await ap.click('#avdel');
    const armTxt = await ap.textContent('#avdel');
    await ap.click('#avdel'); await ap.waitForFunction(() => !document.querySelector('.sheet-back'));
    await ap.waitForSelector('.avgone [data-avback]');
    const goneTxt = await ap.innerText('.avgone');
    ok(/Tap again to remove Mira/.test(armTxt) && !(await ap.$('.avrow:has-text("Mira Manual")')) && /Removed this week:[\s\S]*Mira Manual/.test(goneTxt) && !(await api(admin, 'availWeek', { weekEnding: WE })).rows.some(r => r.id === mira.id),
      '🗑️ Remove from availability (two taps): off the list, and "' + goneTxt.replace(/\n/g, ' ') + '"');
    await shot(ap, '54-availability-removed');
    await ap.click('.avgone [data-avback="' + mira.id + '"]'); await ap.waitForSelector('.avrow:has-text("Mira Manual")');
    const miraBack = (await api(admin, 'availWeek', { weekEnding: WE })).rows.find(r => r.id === mira.id);
    ok(miraBack && miraBack.has_photo && miraBack.notes === MIRA_NOTE && miraBack.w2 === 'IIIIIOO', '↩️ Put back: Mira is on the list again, days, notes and photo as they were');
    // 📷 Photos from a file (Angad, 27 Oct: put in the week's photos cut from his Canva pages, no retaking). The file is
    // sent to him privately (never in the repo, which is public); it runs in his own session, shows who, saves when he says
    const mkPh = col => ap.evaluate(c => { const v = document.createElement('canvas'); v.width = 480; v.height = 572; const g = v.getContext('2d'); g.fillStyle = c; g.fillRect(0, 0, 480, 572); return v.toDataURL('image/jpeg', 0.8); }, col);
    const pack = { we: WE, photos: [{ name: 'Jasraj', data: await mkPh('#123456') }, { name: 'adham', data: await mkPh('#654321') }, { name: 'Nobody', data: await mkPh('#999999') }] };
    await ap.setInputFiles('#avimpf', { name: 'not-photos.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
    await ap.waitForSelector('#toast:has-text("isn\'t a photos file")');
    await ap.setInputFiles('#avimpf', { name: 'NS-photos.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(pack)) });
    await ap.waitForSelector('.impsheet #impgo');
    const impTxt = await ap.innerText('.impsheet');
    ok(/2 new starters' photos/.test(impTxt) && /Jasraj Bhuller/.test(impTxt) && /Adham Soliman/.test(impTxt) && /left out: Nobody/.test(impTxt),
      '📥 Add photos from a file: "2 new starters\' photos" with the app\'s names (Jasraj Bhuller, Adham Soliman), "Nobody" left out; any other file is refused');
    await shot(ap, '56-photos-file');
    await ap.click('#impgo'); await ap.waitForSelector('#toast:has-text("photos in")', { timeout: 15000 });
    const phNow = (await api(admin, 'availPhotos', { weekEnding: WE })).photos, avIds = (await api(admin, 'availWeek', { weekEnding: WE })).rows;
    const idOf = f => avIds.find(r => r.full_name.split(' ')[0] === f).id;
    ok(phNow[idOf('Jasraj')] === pack.photos[0].data && phNow[idOf('Adham')] === pack.photos[1].data, '✅ Put in: both photos saved');
    await ap.click('#abMe'); await ap.waitForSelector('#mAvail');
    ok(/New starters' availability/.test(await ap.textContent('#mAvail')), 'everyone has it in the menu: "🗓️ New starters\' availability"');
  }
  // ── The morning after Day 1 (Angad, 27 Oct: the team marks up the printed list and brings it to him on Tuesday) ──
  //    FR / HF placed per starter, "didn't continue", the results card, the 09:00 alert, the list marked up as a PDF
  console.log('day 1 results');
  {
    const D1 = '2026-10-19', d1c = (await api(admin, 'academyList', { weekEnding: '2026-10-25' })).items.filter(c => c.academy_date === D1);
    const jas = d1c.find(c => c.id === jasId), adh = d1c.find(c => c.id === adham.id);
    ok(jas && adh && jas.day1_status === 'arrived' && adh.day1_status === 'arrived' && jas.office && !adh.office,
      'Day 1 Mon 19 Oct: Jasraj (booked by Fiza: "Office", like the team\'s tally) and Adham (booked by Abdullahi) both arrived');
    const resNow = async () => JSON.parse((await post('/dev/eval', { js: `JSON.stringify(day1ResultsText(day1Results('${D1}')))` })).out);
    let rt = await resNow();
    ok(rt.title === '🎓 Day 1 Monday 19th October: ' + d1c.length + ' of ' + d1c.length + ' started' && rt.body.split('\n')[0] === 'FR 1 · HF 1' && rt.body.split('\n')[1] === 'Office 1 · Abdullahi 1',
      'the results: "' + rt.title + ' · ' + rt.body.replace(/\n/g, ' · ') + '"');
    await api(admin, 'setCampaign', { id: adham.id, campaign: 'FR' });
    rt = await resNow();
    const avAd = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === adham.id);
    ok(rt.body.split('\n')[0] === 'FR 2 · HF 0' && avAd && avAd.campaign === 'FR' && avAd.company === 'JUSS',
      'Adham (JUSS) placed in FR: the results say FR 2 · HF 0, and availability lists him under Fundraising');
    // On the phone: the results card on the Day 1 tab, and "🚪 Didn't continue"
    await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=academy]');
    await ap.click('.tabbar button[data-tab=academy]'); await ap.waitForSelector('#d1prev');
    for (let i = 0; i < 4 && !(await ap.$('.d1res[data-res="' + D1 + '"]')); i++) { await ap.click('#d1prev'); await ap.waitForTimeout(300); }
    const card = await ap.innerText('.d1res[data-res="' + D1 + '"]');
    ok(/2 of 2 started/.test(card) && /FR 2 · HF 0/.test(card) && /Office 1 · Abdullahi 1/.test(card), 'Day 1 tab, Monday 19 Oct: a results card ("' + card.replace(/\n/g, ' · ') + '")');
    // 📷 on the Day 1 list (Angad, 27 Oct: Jess / Rubal take each starter's photo as they arrive): it's their availability photo
    const camJpg = Buffer.from((await ap.evaluate(() => { const c = document.createElement('canvas'); c.width = c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#E5409A'; g.fillRect(0, 0, 300, 300);
      g.fillStyle = '#fff'; g.beginPath(); g.arc(150, 120, 60, 0, 7); g.fill(); return c.toDataURL('image/jpeg', 0.8); })).split(',')[1], 'base64');
    await ap.setInputFiles('[data-cam="' + adham.id + '"]', { name: 'adham.jpg', mimeType: 'image/jpeg', buffer: camJpg });
    await ap.waitForSelector('.cropback #cropok'); await ap.click('#cropok');
    await ap.waitForSelector('.trow[data-cand="' + adham.id + '"] img.avph', { timeout: 15000 });
    const avAdPh = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === adham.id);
    ok(avAdPh && avAdPh.has_photo && /Retake/.test(await ap.textContent('.trow[data-cand="' + adham.id + '"] .d1cam')) && !(await ap.$('[data-cam="' + adham.id + '"][capture="user"]')),
      '📷 Photo on Adham\'s Day 1 row (back camera): saved as his availability photo, shows as his picture, the button says Retake');
    // Tap the picture on the Day 1 list: his photo, as big as there is (Angad, 23 Nov: pressing and holding the little picture
    // saved a 168 px copy). The test's "camera" picture is only 300 px, so nothing is claimed as full size and it says low-res.
    await ap.click('.trow[data-cand="' + adham.id + '"] img.avph[data-view]'); await ap.waitForSelector('#pvimg[data-size]');
    const pvTxt = await ap.innerText('#pvsize');
    ok(!avAdPh.photo_hd && pvTxt === 'Low-res photo · 480 × 572' && !(await ap.$eval('#pvnote', n => n.hidden)) && await ap.$('#pvsave'),
      'tap his picture on the Day 1 list → it opens with Share and Save ("' + pvTxt + '": a 300 px picture is never blown up and called full size)');
    await ap.click('#pvx');
    const avJrow = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === jasId);
    if (avJrow) await api(admin, 'saveAvail', { id: avJrow.id, w1: avJrow.w1, w2: avJrow.w2, driver: avJrow.driver || '', notes: 'Filled in before he left' });
    const lb = '[data-d1="left"][data-id="' + jasId + '"]';
    await ap.click(lb); await ap.click('.d1ask[data-kind="left"] #d1yes');
    await ap.waitForSelector('.trow.left[data-cand="' + jasId + '"]');
    const card2 = await ap.innerText('.d1res[data-res="' + D1 + '"]'), jasNow = await api(admin, 'getCandidate', { id: jasId });
    const avJ = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === jasId);
    ok(jasNow.day1_status === 'arrived' && !!jasNow.day1_left_at && /1 didn't continue/.test(card2) && /2 of 2 started/.test(card2) && (!avJ || avJ.left),
      '🚪 Didn\'t continue, then Yes, on Jasraj: still a Day 1 start (2 of 2), "1 didn\'t continue", off availability (or flagged there if already filled in)');
    // Flagged for the editors (his notes are kept), but off the bookers' New starts, the poster, the PDFs and the day counts (28 Oct)
    if (avJ) {
      await bp.goto(APP + 'index.html'); await bp.waitForSelector('.tabbar button[data-tab=avail]');
      await bp.click('.tabbar button[data-tab=avail]'); await bp.waitForSelector('.avrow');
      const bpNs = await bp.$$eval('.avrow .name', e => e.map(x => x.textContent));
      ok(avJ.no_longer && bpNs.length > 0 && !bpNs.includes(jasNow.full_name), 'kept for the editors (flagged, notes kept), but off the bookers\' New starts (' + bpNs.length + ' there), the poster, the PDFs and the day counts');
    } else ok(false, '(Jasraj\'s availability row should be there: he has notes)');
    // C6: a booker corrected after Day 1 → their availability coach follows (poster, bell sheet, coach alerts)
    const avCoach = async () => ((await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === adham.id) || {}).coach_name;
    const coachWas = await avCoach();
    await api(admin, 'reassignBooker', { id: adham.id, booker_id: mo.id });
    const coachMo = await avCoach();
    await api(admin, 'reassignBooker', { id: adham.id, booker_id: abd.id });
    ok(coachWas === 'Abdullahi Ahmed' && coachMo === 'Mo Aden' && await avCoach() === 'Abdullahi Ahmed',
      'a booker corrected after Day 1: their coach on availability follows (' + coachWas + ' → ' + coachMo + ' and back): the poster, the bell sheet and the coach alerts');
    await shot(ap, '54-day1-results');
    // The list, marked up the way the team did it by hand: rows in the campaign's colour (FR NDCS purple / HF HelloFresh green), struck through, results underneath
    const rDl = await pdfDl(ap, '[data-pdf="' + D1 + '"]'), rPath = `${SHOTS}/55-day1-results.pdf`; await rDl.saveAs(rPath);
    const rRaw = fs.readFileSync(rPath, 'latin1');
    ok(/0\.89 0\.81 0\.89 rg/.test(rRaw) && /\(Left\) Tj/.test(rRaw) && /0\.25 0\.25 0\.3 RG 0\.9 w/.test(rRaw) && /\(2 of 2 started  ·  FR 2 · HF 0 · 1 didn't continue\) Tj/.test(rRaw.replace(/\\'/g, "'")) &&
      /\(By booker: Office 1 · Abdullahi 1\) Tj/.test(rRaw), '📄 the next day, the New Starts List comes out marked up: FR rows NDCS purple, "Left" struck through, "2 of 2 started · FR 2 · HF 0 · 1 didn\'t continue", by booker underneath');
    try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', rPath, `${SHOTS}/55-day1-results`]); } catch (e) { /* no renderer here */ }
    // 09:00 the next morning: the results come to the admins by themselves
    await post('/dev/props', { D1_RESULTS: '' });
    const fromWas = (await post('/dev/eval', { js: 'CONFIG.D1_RESULTS_FROM' })).out;
    await setTime('2026-10-20T09:05:00+01:00');
    const pBefore = (await getJson('/dev/pushes')).length;
    await post('/dev/run', { fn: 'maybeDay1Results' });
    ok(fromWas === '2026-11-02' && (await getJson('/dev/pushes')).length === pBefore, 'the first results alert is for Day 1 on Mon 2 Nov (26 Oct\'s FR / HF were only on paper): none before');
    await post('/dev/props', { D1_RESULTS: '' }); await post('/dev/eval', { js: 'CONFIG.D1_RESULTS_FROM = ""; "ok"' });
    const p0 = (await getJson('/dev/pushes')).length;
    await post('/dev/run', { fn: 'maybeDay1Results' });
    const d1p = (await getJson('/dev/pushes')).slice(p0).filter(x => /^🎓 Day 1 /.test(x.body.headings.en)), p1 = (await getJson('/dev/pushes')).length;
    await post('/dev/run', { fn: 'maybeDay1Results' });
    const d1again = (await getJson('/dev/pushes')).length - p1;
    await setTime('2026-10-20T10:00:00+01:00');
    ok(d1p.length >= 1 && !d1again && d1p.every(x => x.body.headings.en === '🎓 Day 1 Monday 19th October: 2 of 2 started') && d1p.some(x => x.body.include_aliases.external_id.includes(angadU.id)) &&
      /^FR 2 · HF 0 · 1 didn't continue\nOffice 1 · Abdullahi 1/.test(d1p[0].body.contents.en) && d1p[0].body.web_url.endsWith('?c=academy'),
      '09:00 the morning after: "' + (d1p[0] ? d1p[0].body.headings.en + ' · ' + d1p[0].body.contents.en.replace(/\n/g, ' · ') : 'none') + '" → admins (once), tap → Day 1');
    await post('/dev/eval', { js: 'CONFIG.D1_RESULTS_FROM = "' + fromWas + '"; "ok"' });
    // Undo, and put everything back for the rest of the run
    await api(admin, 'markDay1', { id: jasId, status: 'stayed' }); await api(admin, 'setCampaign', { id: adham.id, campaign: '' });
    if (avJrow) await api(admin, 'saveAvail', { id: avJrow.id, w1: avJrow.w1, w2: avJrow.w2, driver: avJrow.driver || '', notes: avJrow.notes || '' });
    ok(!(await api(admin, 'getCandidate', { id: jasId })).day1_left_at && JSON.parse((await post('/dev/eval', { js: `JSON.stringify(day1Results('${D1}'))` })).out).fr === 1,
      '↩️ Undo: back to continuing; and blank = their company\'s campaign again');
    // A name typed wrong at check-in ("Mel Anouman" → "Mel Abraham" on 26 Oct's list): fixed everywhere it shows
    let short = null; try { await api(admin, 'fixName', { id: jasId, full_name: 'Jasraj' }); } catch (e) { short = e.message; }
    await api(admin, 'fixName', { id: jasId, full_name: 'jasraj bhuller-singh' });
    const fixed = (await api(admin, 'getCandidate', { id: jasId })).full_name, avFixed = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === jasId);
    await api(admin, 'fixName', { id: jasId, full_name: 'Jasraj Bhuller' });
    ok(/First and last name/.test(short || '') && fixed === 'Jasraj Bhuller-Singh' && (!avFixed || avFixed.full_name === 'Jasraj Bhuller-Singh'),
      'Fix their name (admins, on their page): "Jasraj Bhuller-Singh" on their record and on availability');
    // A new mobile or email (Angad, 30 Oct: "in case an applicant has changed or wants to be contacted on a different email or number")
    const jWas = await api(admin, 'getCandidate', { id: jasId });
    await ap.goto(APP + 'index.html?c=' + jasId); await ap.waitForSelector('#fixct');
    await ap.click('#fixct summary'); await ap.fill('#ctmob', '+44 7700 900 777'); await ap.fill('#ctem', 'Jasraj.New@Example.com');
    await ap.click('#ctsave');
    await ap.waitForFunction(() => /New mobile and email saved: every message goes there now/.test(document.getElementById('toast').textContent), null, { timeout: 8000 });
    const jNew = await api(admin, 'getCandidate', { id: jasId }), avNew = (await api(admin, 'availWeek', { weekEnding: '2026-10-25' })).rows.find(r => r.candidate_id === jasId);
    const ctLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'contact_fixed' && r[3] === jasId);
    let badMob = null; try { await api(admin, 'fixContact', { id: jasId, mobile: '12345', email: 'x@example.com' }); } catch (e) { badMob = e.message; }
    let notAdm = null; try { await api(nathan, 'fixContact', { id: jasId, mobile: '07700900111', email: 'x@example.com' }); } catch (e) { notAdm = e.message; }
    ok(jNew.mobile === '07700900777' && jNew.email === 'jasraj.new@example.com' && !jNew.no_whatsapp && (!avNew || avNew.mobile === '07700900777') &&
      ctLog.length === 1 && ctLog[0][4] === 'mobile + email changed' && !/0770|example/.test(ctLog[0].join(' ')) && /valid UK mobile/.test(badMob || '') && /Admin only/.test(notAdm || ''),
      'Change their mobile or email (admins, on their page): "+44 7700 900 777" saved as 07700900777 (availability too), email in lower case, "not on WhatsApp" cleared; the Log says what changed, never the numbers; a bad number refused; bookers can\'t');
    await api(admin, 'fixContact', { id: jasId, mobile: jWas.mobile, email: jWas.email });
    if (jWas.no_whatsapp) await post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${jasId}')); c.no_whatsapp = 'TRUE'; writeRow('Candidates', c); return 1; })()` });
  }
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button'); await openTeam(ap);
  await ap.click('.item[data-u="' + mo.id + '"]'); await ap.waitForSelector('#ual');
  ok(await ap.inputValue('#ual') === 'Ramis - Ali Abbas', 'Team → Mo: "Other names they use" shows what he has');
  await ap.fill('#ual', 'Ramis - Ali Abbas\nZuzanna Sroda');
  await shot(ap, '32-other-names', true);
  await ap.click('#usave'); await ap.waitForSelector('text=1 check-in that typed their name or other names now credited');
  ok(await bOf(al7) === mo.id, 'admin adds "Zuzanna Sroda" to Mo in the app → the check-in that typed it earlier is credited to Mo there and then');
  await ap.waitForSelector('.item[data-u="' + mo.id + '"]');
  ok(/also: Ramis - Ali Abbas · Zuzanna Sroda/.test(await ap.innerText('.item[data-u="' + mo.id + '"]')), 'the Team list shows everyone\'s other names');
  await saveAl(await userOf(abd.id), ['Ali Milad', 'John - Mayba', 'Sally - MSA', 'William - Zohra Marketing', 'Rajan - RS Global', 'Stones Recruitment Limited']);
  await ap.reload(); await ap.waitForSelector('.tabbar button'); await openTeam(ap); await ap.waitForSelector('.item[data-u="' + abd.id + '"]');
  await ap.waitForFunction(id => /William - Zohra/.test((document.querySelector('.item[data-u="' + id + '"]') || {}).innerText || ''), abd.id);
  await ap.waitForTimeout(600);  // opened from the menu, the page slides in: measure once it has landed
  const widths = await ap.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  ok(widths[0] <= widths[1], 'a long "also: …" line wraps: the Team page stays phone-width (' + widths[0] + 'px of ' + widths[1] + 'px; live it had doubled)');
  // Switched-off people are off the Team list, folded under 🔒 Switched off (Angad, 7 Dec 2026: "I've just deleted a lot of people
  // to take off access. Can you take them off the team list")
  const allU = (await api(admin, 'listUsers')).users, offU = allU.filter(u => !u.active);
  const tl = await ap.evaluate(() => ({
    on: [...document.querySelectorAll('#teamon .item[data-u]')].map(e => ({ id: e.dataset.u, off: /No access/.test(e.innerText) })),
    off: [...document.querySelectorAll('#teamoff .item[data-u]')].map(e => e.dataset.u),
    open: (document.querySelector('#teamoff') || {}).open, sum: (document.querySelector('#teamoff summary') || {}).innerText || '',
    hint: (document.querySelector('#teamn') || {}).innerText || '' }));
  ok(offU.length > 0 && tl.on.length === allU.length - offU.length && tl.on.every(x => !x.off) && tl.off.length === offU.length && offU.every(u => tl.off.indexOf(u.id) >= 0) &&
    tl.open === false && new RegExp('Switched off · ' + offU.length).test(tl.sum) && new RegExp('^' + tl.on.length + ' people with access').test(tl.hint),
    'Team: only people with access are on the list (' + tl.on.length + '); the ' + offU.length + ' switched off are folded away, closed, under "🔒 Switched off · ' + offU.length + '"');
  await ap.click('#teamoff summary'); await ap.click('#teamoff .item[data-u="' + offU[0].id + '"]'); await ap.waitForSelector('#ua');
  ok(!(await ap.isChecked('#ua')), 'tap 🔒 Switched off → one of them → their page with "Has access" unticked, to switch them back on if it was a mistake');
  await ap.goto(APP + 'index.html?c=' + al1.id); await ap.waitForSelector('.profile h1');
  ok(/booked by Fiza Iqbal.*\(they said "Daniel Thompson"\)/.test(await ap.innerText('#page')), 'candidate page: "booked by Fiza Iqbal (they said "Daniel Thompson")" so admins can see why');
  let simA = null; try { await api(admin, 'saveUser', { user: { name: 'Daniel Thompson', email: '', company: 'LINK', roles: ['booker'], active: true } }); } catch (e) { simA = e.message; }
  ok(new RegExp('SIMILAR\\|' + fiza.id + '\\|Fiza Iqbal\\|LINK\\|Daniel Thompson').test(simA), 'adding "Daniel Thompson" as a new person → "Daniel Thompson is one of Fiza Iqbal\'s other names. Same person?"');
  const cx = await browser.newContext(PHONE); const cxp = await cx.newPage();
  await cxp.goto(APP + 'checkin.html'); await cxp.waitForSelector('#f');
  await cxp.fill('#bkq', 'Skye');
  await cxp.waitForSelector('#sg button[data-name="Sophie - Skye Promotions"]');
  ok(/Sophie - Skye Promotions\s*LINK/.test(await cxp.innerText('#sg')), 'check-in: typing "Skye" suggests "Sophie - Skye Promotions"');
  await cxp.click('#sg button[data-name="Sophie - Skye Promotions"]');
  ok(/Sophie - Skye Promotions/.test(await cxp.innerText('.picked')) && await coOf(cxp) === 'LINK', '…picking it switches to Fiza\'s LINK colours');
  await cxp.fill('[name=full_name]', 'Picked Alias'); await cxp.fill('[name=mobile]', '07700900899'); await cxp.fill('[name=email]', 'pickal@example.com');
  await cxp.click('.chips[data-name=over18] .chip:has-text("Yes")'); await cxp.selectOption('[name=rtw]', 'British or Irish citizen'); await cxp.check('[name=privacy_ok]');
  await cxp.click('#go'); await cxp.waitForSelector('text=You\'re checked in, Picked!');
  const pa = (await api(admin, 'search', { q: 'Picked Alias' })).items[0];
  ok(pa.booker_id === fiza.id && pa.booker_typed === 'Sophie - Skye Promotions', '…and the check-in is Fiza\'s (it remembers they picked "Sophie - Skye Promotions")');
  await cx.close();

  // ── 9c. Logging in: someone added mid-session can log in straight away; an admin can show them a code ──
  console.log('login codes');
  // The race that hit Monish: a check-in read the team list just before he was added, then saved that old list back afterwards
  await post('/dev/eval', { js: "MEMO = {}; globalThis.__ver0 = PropertiesService.getScriptProperties().getProperty('USERS_VER') || '0'; globalThis.__stale = JSON.stringify(readTable('Users')); 1" });
  const monish = await api(admin, 'saveUser', { user: { name: 'Monish Somalai', email: 'monish.s@example.com', company: 'LINK', roles: ['booker', 'presenter'], active: true } });
  await post('/dev/eval', { js: "CacheService.getScriptCache().put('users_v3_' + __ver0, __stale, 600); 1" });
  const mb3 = (await getJson('/dev/mail')).length;
  await api('', 'requestCode', { email: ' Monish.S@example.com ' });
  ok((await getJson('/dev/mail')).slice(mb3).some(m => m.to === 'monish.s@example.com' && /login code/.test(m.subject)),
    'someone added a moment ago gets their login code, even if a check-in saved the old team list at that moment (capitals / spaces don\'t matter)');
  await api('', 'requestCode', { email: 'nobody@example.com' });
  const codeLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'login_code').map(r => r[4]);
  ok(codeLog.some(d => d === 'Monish Somalai · emailed') && codeLog.some(d => d === 'no…@example.com · no active team member with this email') && !codeLog.some(d => /monish\.s@|nobody@/.test(d)),
    'every code request is logged (emailed / no such person), so "I never got a code" can be checked: by name for someone on the team, and never a whole address (22 Dec)');
  for (let i = 0; i < 4; i++) await api('', 'requestCode', { email: 'monish.s@example.com' });
  const lim = await post('/api', { action: 'requestCode', email: 'monish.s@example.com' });
  ok((await getJson('/dev/sheet?name=Log')).some(r => r[2] === 'login_code' && r[4] === 'Monish Somalai · limit reached'), 'the sixth is logged as "Monish Somalai · limit reached"');
  ok(!lim.ok && /Check Spam\/Junk/.test(lim.error) && /show you a code/.test(lim.error), 'after 5 codes in 15 minutes: "Check Spam/Junk… or ask an admin to show you a code"');
  await ap.evaluate(() => localStorage.removeItem('lr_cache'));
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button');
  await openTeam(ap); await ap.click('.item:has-text("Monish Somalai")');
  await ap.click('#ucode'); await ap.waitForSelector('.codeshow .code');
  const shown = (await ap.innerText('.codeshow .code')).trim();
  ok(/^\d{6}$/.test(shown) && /BA login/.test(await ap.innerText('.codeshow')) && /Already have a code\?/.test(await ap.innerText('.codeshow')),
    'Team → Monish → 🔑 shows a 6-digit login code on the admin\'s screen, with exactly what to tap');
  await ap.locator('#uf').screenshot({ path: SHOTS + '/20-admin-login-code.png' });
  const mc = await browser.newContext(PHONE); const mp = await mc.newPage();
  await mp.goto(APP + 'index.html'); await mp.click('#doors button[data-door=ba]');
  await mp.fill('#em', 'monish.s@example.com'); await mp.click('#haveCode'); await mp.fill('#code', shown); await mp.click('#go');
  await mp.waitForSelector('.tabbar button');
  ok(true, 'Monish logs in with that code via "Already have a code?", even after hitting the limit');
  await mc.close();
  const rc = await browser.newContext(PHONE); const rp = await rc.newPage();
  await rp.goto(APP + 'index.html'); await rp.click('#doors button[data-door=ba]');
  await rp.fill('#em', 'nobody2@example.com'); await rp.click('#go'); await rp.waitForSelector('#codeBox:not([hidden])');
  await rp.reload(); await rp.waitForSelector('#em');
  ok(!(await rp.$('#codeBox[hidden]')) && /We emailed a code to/.test(await rp.innerText('#err')) && (await rp.innerText('#go')).trim() === 'Log in',
    'back from the email app: the code box is still open ("We emailed a code to…"), so nobody taps "Email me a code" again and again');
  await rc.close();
  await ap.click('#abBack');
  // Adding someone in the room: the app stays on their page, ready to show a login code
  await ap.click('#add'); await ap.waitForSelector('#un');
  await ap.fill('#un', 'Zara Newstarter'); await ap.fill('#ue', 'zara@example.com');
  await ap.click('#uf .chips[data-name=company] .chip:has-text("JUSS")');
  await ap.click('#usave'); await ap.waitForSelector('text=Zara is set up');
  ok(!!(await ap.$('#ucode')), 'adding someone keeps you on their page: "Zara is set up… With them now? Tap 🔑"');
  await ap.click('#ucode'); await ap.waitForSelector('.codeshow .code');
  const zcode = (await ap.innerText('.codeshow .code')).trim();
  const zc = await browser.newContext(PHONE); const zp = await zc.newPage();
  await zp.goto(APP + 'index.html'); await zp.click('#doors button[data-door=ba]');
  await zp.fill('#em', 'zara@example.com'); await zp.click('#haveCode'); await zp.fill('#code', zcode); await zp.click('#go');
  await zp.waitForSelector('.tabbar button'); await zc.close();
  ok(true, 'she logs in on the spot with that code, without waiting for any email');
  // Adding someone who's already on the team (Angad, 30 Oct: Jess added Shiloh Fisher with a typo in her email, and "Add a person"
  // on his phone only said "already on the team. Tap their name"): who's on file, what would change, one tap to update them
  await ap.click('#abBack'); await ap.click('#add'); await ap.waitForSelector('#un');
  const marty = await api(admin, 'saveUser', { user: { name: 'Marty Little', email: 'marty.typo@example.com', company: 'JUSS', roles: ['booker', 'availability'], active: true } });  // added on another phone: this one's team list doesn't have him
  await ap.fill('#un', 'Marty Little'); await ap.fill('#ue', 'marty@example.com');
  await ap.click('#uf .chips[data-name=company] .chip:has-text("JUSS")');
  await ap.click('#usave'); await ap.waitForSelector('#uonfile #uupd');
  const onf = await ap.innerText('#uonfile');
  ok(/Marty Little is already on the team/.test(onf) && /On file: JUSS · Booker, Availability · marty\.typo@example\.com/.test(onf) && /email marty\.typo@example\.com → marty@example\.com/.test(onf) &&
    /− Availability/.test(onf) && /✏️ Update Marty/.test(onf),
    'adding Marty when another admin has already added him: "Marty Little is already on the team · On file: JUSS · Booker, Availability · marty.typo@… · Update with what you typed: email → marty@… · − Availability · ✏️ Update Marty"');
  await ap.locator('#uonfile').screenshot({ path: SHOTS + '/40-already-on-team.png' });
  await ap.click('#uupd'); await ap.waitForSelector('text=Marty is set up');
  const martys = (await api(admin, 'listUsers', {})).users.filter(x => x.name === 'Marty Little');
  ok(martys.length === 1 && martys[0].id === marty.id && martys[0].email === 'marty@example.com' && martys[0].roles.join() === 'booker' && !!(await ap.$('#ucode')),
    'one tap → still one Marty (same record, so his check-ins and pay stay his), email fixed, setup email sent, his page open ready for a login code');
  await ap.click('#abBack');
  const mb4 = (await getJson('/dev/mail')).length;
  await api(admin, 'saveUser', { user: Object.assign({}, monish, { email: 'monish.somalai@example.com' }) });
  ok((await getJson('/dev/mail')).slice(mb4).some(m => m.to === 'monish.somalai@example.com' && /Set up the/.test(m.subject)), 'correcting someone\'s email sends the setup steps to the new address');

  // ── Candidate side is instant, and nothing is ever lost: no signal, Google busy, or Google says no ──
  console.log('candidate: instant + nothing lost');
  const pollFor = async (fn, ms) => { for (let i = 0; i < (ms || 30000) / 400; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 400)); } return null; };
  const nsC = await browser.newContext(PHONE); const nsP = await nsC.newPage();
  await nsP.goto(APP + 'checkin.html'); await nsP.waitForSelector('[name=full_name]');
  await nsP.waitForFunction(() => !!localStorage.getItem('lr_cfg'));  // bookers' names have arrived
  await nsC.setOffline(true);
  await fillCheckin(nsP, { name: 'nia offline', mobile: '07700 911111', email: 'nia@example.com', booker: 'Fiza Iqbal' });
  const tNsCi = Date.now(); await nsP.click('#go'); await nsP.waitForSelector('text=You\'re checked in, Nia');
  ok(Date.now() - tNsCi < 1000 && !(await api(admin, 'search', { q: 'Nia Offline' })).items.length,
    'no signal: "You\'re checked in, Nia!" straight away (' + (Date.now() - tNsCi) + 'ms); the check-in waits on the phone');
  await nsC.setOffline(false);
  const niaC = await pollFor(async () => (await api(admin, 'search', { q: 'Nia Offline' })).items[0]);
  ok(niaC && niaC.booker_name === 'Fiza Iqbal' && await nsP.evaluate(() => !!JSON.parse(localStorage.getItem('lr_cand') || '{}').id && localStorage.getItem('lr_sendq') === '{}'),
    'signal back → the check-in reaches Google by itself (booked by Fiza), the phone now knows who she is');
  const tNsEv = Date.now(); await nsP.goto(APP + 'eval.html'); await nsP.waitForSelector('text=Your evaluation, Nia');
  ok(Date.now() - tNsEv < 1500, 'same phone scans the evaluation QR → her form, straight in (' + (Date.now() - tNsEv) + 'ms, Google double-checks behind)');
  await nsC.setOffline(true);
  await fillEval(nsP);
  const tNsSub = Date.now(); await nsP.click('#go'); await nsP.waitForSelector('text=Thank you, Nia');
  ok(Date.now() - tNsSub < 1000 && !(await api(admin, 'getCandidate', { id: niaC.id })).eval_at, 'no signal: "Thank you, Nia!" straight away; the answers wait safely on the phone');
  await nsC.setOffline(false);
  ok(await pollFor(async () => (await api(admin, 'getCandidate', { id: niaC.id })).eval_at) && await nsP.evaluate(id => !localStorage.getItem('lr_evaldraft_' + id), niaC.id),
    'signal back → her evaluation reaches Google by itself, and the copy on the phone is cleared');
  await nsC.close();
  // Google says no (something only Google can check): back to her form, everything still filled in, with the reason
  const nsX = await browser.newContext(PHONE); const nsXP = await nsX.newPage();
  await nsXP.route('**/api', route => {
    const b = JSON.parse(route.request().postData() || '{}');
    if (b.action === 'checkin') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'This mobile is already checked in under another name today.' }) });
    return route.continue();
  });
  await nsXP.goto(APP + 'checkin.html'); await nsXP.waitForSelector('[name=full_name]'); await nsXP.waitForFunction(() => !!localStorage.getItem('lr_cfg'));
  await fillCheckin(nsXP, { name: 'Omar Refused', mobile: '07700 922222', email: 'omar@example.com', booker: 'Fiza Iqbal' });
  await nsXP.click('#go'); await nsXP.waitForSelector('text=We couldn\'t check you in');
  ok(await nsXP.inputValue('[name=full_name]') === 'Omar Refused' && await nsXP.inputValue('[name=email]') === 'omar@example.com' && /Fiza Iqbal/.test(await nsXP.innerText('.picked')) &&
    await nsXP.$eval('[name=privacy_ok]', e => e.checked) && /already checked in under another name/.test(await nsXP.innerText('#err')),
    'Google says no → back to the form with everything still filled in (booker too) and the reason');
  await nsXP.unroute('**/api');
  await nsXP.click('#go'); await nsXP.waitForSelector('text=You\'re checked in, Omar');
  ok(await pollFor(async () => (await api(admin, 'search', { q: 'Omar Refused' })).items.length), 'fix it, tap again → checked in');
  await nsX.close();
  // The congratulations link: on screen without waiting for Google; Confirm with no signal still lands
  await api(admin, 'saveOutcome', { id: niaC.id, outcome: 'Academy booked', academy_date: '2026-10-26', outcome_notes: '' });
  const niaLink = (await api(admin, 'getCandidate', { id: niaC.id })).welcome_url;
  ok(/[?&]n=Nia&d=2026-10-26$/.test(niaLink), 'the congratulations link carries her first name and Day 1 date');
  const nsW = await browser.newContext(PHONE); const nsWP = await nsW.newPage();
  let slowG = true;  // Google slow today
  await nsWP.route('**/api', route => (slowG ? new Promise(r => setTimeout(r, 4000)) : Promise.resolve()).then(() => route.continue()).catch(() => {}));
  const tNsWl = Date.now(); await nsWP.goto(niaLink.replace(PUBLIC, APP)); await nsWP.waitForSelector('text=You\'re in, Nia');
  ok(Date.now() - tNsWl < 2500 && /Monday 26 October/.test(await nsWP.innerText('.wl-date')), 'welcome page on screen without waiting for Google (' + (Date.now() - tNsWl) + 'ms, Google taking 4s)');
  slowG = false; await nsWP.waitForTimeout(4500);
  await nsW.setOffline(true);
  await nsWP.click('#conf'); await nsWP.waitForSelector('.wl-done');
  ok(!(await api(admin, 'getCandidate', { id: niaC.id })).academy_confirmed_at, 'no signal: tap Confirm → "You\'re locked in" straight away');
  await nsW.setOffline(false);
  ok(await pollFor(async () => (await api(admin, 'getCandidate', { id: niaC.id })).academy_confirmed_at), 'signal back → her confirmation reaches Google by itself');
  const tNsAgain = Date.now(); await nsWP.reload(); await nsWP.waitForSelector('.wl-done');
  ok(Date.now() - tNsAgain < 1500 && (await nsWP.$$('link[rel=preconnect]')).length >= 3, 'opens again later already locked in, instantly; Maps / Calendar / Pre-Coaching links warmed up before the tap');
  await nsW.close();

  // ── "Thinking it over": when to call back → a reminder at that time + the "speak soon" message. "No answer": LINK / JUSS for the team ──
  const tia = await ci({ full_name: 'Tia Overton', mobile: '07700900611', email: 'tia@example.com', booker_id: abd.id });
  const meId = (await api(admin, 'me', {})).user.id;
  await ap.goto(APP + 'index.html?c=' + tia.id); await ap.waitForSelector('#saveout');
  await ap.click('#out .chips[data-name=outcome] .chip:has-text("Thinking it over")');
  ok(!(await ap.$eval('#cbk', e => e.hidden)) && (await ap.$$eval('#cbk .chip', b => b.map(x => x.textContent))).some(t => /Tomorrow 6pm/.test(t)),
    '"Thinking it over" → "When did they ask us to call back?": In 1 hour / Today 6pm / Tomorrow 12pm / Tomorrow 6pm / Another day');
  await ap.click('#saveout'); await ap.waitForSelector('#oerr .err, #oerr:not(:empty)');
  ok(/When did they ask us to call back/.test(await ap.innerText('#oerr')), 'can\'t save "Thinking it over" without a call-back time');
  await ap.click('#cbk .chip[data-v=pick]'); await ap.fill('#cbk .cbd', '2026-10-20'); await ap.fill('#cbk .cbt', '18:00');
  await ap.click('#saveout');
  const tiaNow = await pollFor(async () => { const x = await api(admin, 'getCandidate', { id: tia.id }); return x.callback_at === '2026-10-20 18:00' && x; });
  ok(tiaNow && tiaNow.outcome === 'Thinking it over' && tiaNow.callback_by_id === meId && JSON.parse(tiaNow.outcome_log).pop().cb === '2026-10-20 18:00',
    'saved: call back Tue 20 Oct 18:00, reminder goes to whoever logged it (Angad), and it\'s in the call log');
  await ap.waitForSelector('#wacard a[data-kind=thinking]');
  const spk = decodeURIComponent((await ap.getAttribute('#wacard a[data-kind=thinking]', 'href')).split(/\?text=|[?&]body=/)[1] || '');
  ok(/🔁 Call back Tue 20 Oct 18:00/.test(await ap.innerText('.profile')) && /^Hey Tia! 👋/.test(spk) && /I'll call you back (on \*Tuesday 20th October|\*today|\*tomorrow) at 6:00 PM\*/.test(spk) && /call or text me on this number/.test(spk) && /\*Angad Oshan\*, on behalf of JUSS Marketing recruitment team/.test(spk),
    'their pill says "🔁 Call back Tue 20 Oct 18:00"; one tap sends "speak soon, I\'ll call you back on Tuesday 20th October at 6:00 PM", signed by the sender, in their company\'s branding');
  fs.writeFileSync(`${SHOTS}/msg-speak-soon.txt`, spk);
  await ap.locator('#out').screenshot({ path: SHOTS + '/40-thinking-it-over.png' });
  const cbHead = p => p.body.headings.en === '🔁 Call Tia back now';
  await setTime('2026-10-20T17:55:00+01:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await getJson('/dev/pushes')).some(cbHead), 'no reminder before the time');
  await setTime('2026-10-20T18:02:00+01:00'); await post('/dev/run', { fn: 'keepWarm' });
  const cbPush = (await getJson('/dev/pushes')).filter(cbHead);
  ok(cbPush.length === 1 && cbPush[0].body.include_aliases.external_id.includes(meId) && /asked for a call back at 18:00/.test(cbPush[0].body.contents.en),
    'at 18:00 → whoever logged it: "🔁 Call Tia back now · They asked for a call back at 18:00"');
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await getJson('/dev/pushes')).filter(cbHead).length === 1, 'the reminder goes once');
  // "Call back" (Angad, 30 Oct: they were busy, so the team couldn't log an answer): a day and time, the reminder, the busy message
  const bea = await ci({ full_name: 'Bea Busy', mobile: '07700900612', email: 'bea@example.com', booker_id: abd.id });
  await api(nathan, 'saveNotes', { id: bea.id, rag: 'G', stars: 3, tags: [], notes: 'test' });  // in the room: only they are chased
  await ap.goto(APP + 'index.html?c=' + bea.id); await ap.waitForSelector('#saveout');
  const outChips = await ap.$$eval('#out .chips[data-name=outcome] .chip', b => b.map(x => x.textContent.trim()));
  await ap.click('#out .chips[data-name=outcome] .chip:has-text("Call back")');
  ok(outChips.indexOf('Call back') === outChips.indexOf('Thinking it over') + 1 && !(await ap.$eval('#cbk', e => e.hidden)),
    'outcomes: ' + outChips.join(' · ') + '; "Call back" opens the same "When did they ask us to call back?" picker');
  await ap.click('#saveout'); await ap.waitForSelector('#oerr:not(:empty)');
  ok(/When did they ask us to call back/.test(await ap.innerText('#oerr')), 'can\'t save "Call back" without a day and time');
  await ap.click('#cbk .chip[data-v=pick]'); await ap.fill('#cbk .cbd', '2026-10-20'); await ap.fill('#cbk .cbt', '18:30');
  await ap.click('#saveout');
  const beaNow = await pollFor(async () => { const x = await api(admin, 'getCandidate', { id: bea.id }); return x.callback_at === '2026-10-20 18:30' && x; });
  await ap.waitForSelector('#wacard a[data-kind=thinking]');
  const beaMsg = decodeURIComponent((await ap.getAttribute('#wacard a[data-kind=thinking]', 'href')).split(/\?text=|[?&]body=/)[1] || '');
  fs.writeFileSync(`${SHOTS}/msg-call-back.txt`, beaMsg);
  ok(beaNow && beaNow.outcome === 'Call back' && beaNow.callback_by_id === meId && /📞 Busy, call back Tue 20 Oct 18:30/.test(await ap.innerText('.profile')) &&
    /^Hey Bea! 👋/.test(beaMsg) && /Sorry I caught you at a busy time\. As agreed, I'll call you back \*today at 6:30 PM\* about the opportunity with \*/.test(beaMsg) && /call or text me on this number/.test(beaMsg),
    'saved "Call back · Tue 20 Oct 18:30" (reminder to whoever logged it); pill "📞 Busy, call back Tue 20 Oct 18:30"; one tap sends "Sorry I caught you at a busy time… I\'ll call you back today at 6:30 PM"');
  const beaHead = p => p.body.headings.en === '🔁 Call Bea back now';
  await setTime('2026-10-20T18:31:00+01:00'); await post('/dev/run', { fn: 'keepWarm' });
  const beaPush = (await getJson('/dev/pushes')).filter(beaHead);
  const beaChase = (await api(admin, 'chaseList', {})).items.find(x => x.id === bea.id);
  ok(beaPush.length === 1 && /asked for a call back at 18:30 \(Call back\)/.test(beaPush[0].body.contents.en) && beaChase && beaChase.leak === 'callback',
    'at 18:30 → "🔁 Call Bea back now · They asked for a call back at 18:30 (Call back)"; and she\'s on Chase as a call-back');
  // The recruitment team: LINK / JUSS for both follow-up messages, signed by them
  const rt2 = await browser.newContext(PHONE), rt2p = await rt2.newPage();
  await loginUi(rt2p, 'recruitment@jussmarketing.co.uk', APP + 'index.html?c=' + tia.id); await rt2p.waitForSelector('#wacard .cobig[data-kind=thinking][data-co=LINK]');
  const rtMsg = async (k, co) => decodeURIComponent((await rt2p.getAttribute('#wacard .cobig[data-kind=' + k + '][data-co=' + co + ']', 'href')).split(/\?text=|[?&]body=/)[1] || '');
  ok(/opportunity with \*LINK Marketing\*/.test(await rtMsg('thinking', 'LINK')) && /opportunity with \*JUSS Marketing\*/.test(await rtMsg('thinking', 'JUSS')) && /\*Zara Iqbal\*, on behalf of JUSS/.test(await rtMsg('thinking', 'JUSS')),
    'Fiza: "speak soon" as LINK or JUSS buttons, signed by her');
  await api(admin, 'saveOutcome', { id: tia.id, outcome: 'No answer', outcome_notes: '' });
  ok((await api(admin, 'getCandidate', { id: tia.id })).callback_at === '', 'a different outcome clears the call-back time');
  await rt2p.reload(); await rt2p.waitForSelector('#wacard .cobig[data-kind=noanswer][data-co=JUSS]');
  const naL = await rtMsg('noanswer', 'LINK');
  ok(/in association with \*LINK Marketing\*/.test(naL) && /call or text me back on this number/.test(naL) && /\*Zara Iqbal\*, on behalf of LINK Marketing/.test(naL) && /in association with \*JUSS Marketing\*/.test(await rtMsg('noanswer', 'JUSS')),
    '"No answer": "we tried calling you, call or text me back on this number" as LINK or JUSS, signed by her');
  await rt2.close();
  // Day 1 date changed and the details sent straight away, before Google has answered: the link still carries the new date
  await api(admin, 'saveOutcome', { id: tia.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' });
  await ap.goto(APP + 'index.html?c=' + tia.id); await ap.waitForSelector('#wacard a[data-kind=offer]');
  ok(/[?&]d=2026-11-02/.test(decodeURIComponent(await ap.getAttribute('#wacard a[data-kind=offer]', 'href'))), 'booked for Mon 2 Nov: the Day 1 link says 2 Nov');
  await ap.route('**/api', route => new Promise(r => setTimeout(r, 6000)).then(() => route.continue()).catch(() => {}));  // Google slow
  await ap.fill('#adate', '2026-11-09'); await ap.click('#saveout');
  await ap.waitForFunction(() => /Day 1: Mon 9 Nov/.test(decodeURIComponent((document.querySelector('#wacard a[data-kind=offer]') || {}).href || '')));
  const d1Now = decodeURIComponent(await ap.getAttribute('#wacard a[data-kind=offer]', 'href'));
  ok(/[?&]d=2026-11-09/.test(d1Now) && !/d=2026-11-02/.test(d1Now) && /welcome-juss\.html/.test(d1Now),
    'moved to 9 Nov and sent straight away, Google still saving: the message AND its link both say 9 Nov (not the old 2 Nov)');
  await ap.unroute('**/api');
  ok(await pollFor(async () => (await api(admin, 'getCandidate', { id: tia.id })).academy_date === '2026-11-09'), 'and the new date reaches Google');

  // ── 🚫 Dropped out (Angad, 26 Oct): any time before they've arrived; it asks on a sheet that stays until it's answered
  //    (24 Nov: day1.js has the slow tap, the failed save and two phones); off the reminders, onboarding and the expected
  //    count, at the bottom of the list and the New Starts List; ↩️ Undo puts them back ──
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('#d1next');
  const dropB = '[data-d1="dropped"][data-id="' + tia.id + '"]';
  for (let i = 0; i < 6 && !(await ap.$(dropB)); i++) { await ap.click('#d1next'); await ap.waitForTimeout(500); }
  ok(/🚫 Dropped out/.test(await ap.textContent(dropB)) && await ap.$('.quick[data-for="' + tia.id + '"]'), 'Tia (Day 1 Mon 9 Nov, details not sent yet): 🚫 Dropped out on her row, before the day too');
  await ap.click(dropB); await ap.waitForSelector('.d1ask[data-kind="drop"] #d1yes');
  ok(/Dropped out\?/.test(await ap.innerText('.d1ask')) && /Yes, Tia dropped out/.test(await ap.textContent('#d1yes')) && (await ap.textContent(dropB)).trim() === '🚫 Dropped out' && !(await api(admin, 'getCandidate', { id: tia.id })).day1_status,
    'the tap asks on a sheet that names her ("🚫 Dropped out?" · "🚫 Yes, Tia dropped out"): nothing saved yet, and the button behind it keeps its words');
  await ap.click('#d1yes'); await ap.waitForSelector('.trow.dropped[data-cand="' + tia.id + '"]');
  const tD = await api(admin, 'getCandidate', { id: tia.id }), tRow = await ap.innerText('.trow.dropped[data-cand="' + tia.id + '"]');
  ok(tD.day1_status === 'dropped' && tD.day1_by === 'Angad Oshan' && /🚫 Dropped out/.test(tRow) && /↩️ Undo/.test(tRow) && !(await ap.$('.quick[data-for="' + tia.id + '"]')) && !(await ap.$('[data-rem1="' + tia.id + '"]')) &&
    /0 expected · 0 confirmed · 1 dropped out/.test(await ap.innerText('#page')) && !(await ap.$$eval('.onbq .nm', b => b.map(x => x.dataset.cand))).includes(tia.id),
    'Yes saves it (by Angad): "🚫 Dropped out" with ↩️ Undo, no Day 1 details or Remind to send, off 🚀 To onboard, the day says "0 expected · 0 confirmed · 1 dropped out"');
  await ap.locator('.trow.dropped[data-cand="' + tia.id + '"]').screenshot({ path: SHOTS + '/31-dropped-row.png' });
  const tPdl = await pdfDl(ap, '[data-pdf="2026-11-09"]'), tPath = `${SHOTS}/31-dropped.pdf`; await tPdl.saveAs(tPath);
  const tRaw = fs.readFileSync(tPath, 'latin1');
  ok(tRaw.includes('(Tia ') && /\(Dropped\) Tj/.test(tRaw) && /0 expected · JUSS 0 · LINK 0 · 0 confirmed · 0 not confirmed · 1 dropped out/.test(tRaw) && /Arrived: ______ of 0/.test(tRaw),
    'the New Starts List: still listed, "Dropped" in light grey, not expected ("0 expected … · 1 dropped out")');
  const p18 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-08T18:05:00+00:00'); await post('/dev/run', { fn: 'maybeAcademyBriefing' });
  ok(!(await getJson('/dev/pushes')).slice(p18).some(x => /Tia/.test(x.body.contents.en) || /Tomorrow/.test(x.body.headings.en)), 'the evening before: no "Tomorrow\'s BA Academy" briefing for her');
  await ap.click(dropB); await ap.waitForSelector('.quick[data-for="' + tia.id + '"]');
  ok(!(await api(admin, 'getCandidate', { id: tia.id })).day1_status && !(await ap.$('.trow.dropped[data-cand="' + tia.id + '"]')), '↩️ Undo (one tap) puts her back: her Day 1 details to send again, expected again');

  // ── Stale: "No answer" / "Thinking it over" never just drop off Chase after 2 weeks ──
  await setTime('2026-10-27T10:00:00+00:00');  // Ali (in on Mon 12 Oct, "No answer") is now over 2 weeks old
  await api(admin, 'saveOutcome', { id: kid.id, outcome: 'Thinking it over', callback_at: '2026-10-29 18:00', outcome_notes: 'call me Thursday' });
  const st = (await api(admin, 'chaseList', {})).items, stOf = id => (st.find(c => c.id === id) || {}).leak;
  ok(stOf(ali.id) === 'stale' && stOf(kid.id) === 'callback',
    'over 2 weeks on "No answer": still on Chase as "🔴 Stale: close it out" (Ali); a call-back time still to come keeps them a call back (Young, Thu 18:00)');
  const kidC = st.find(c => c.id === kid.id), aliC = st.find(c => c.id === ali.id);
  ok(chaseWk(aliC) === '2026-10-18' && chaseWk(kidC) === '2026-11-01', 'week ending 1 Nov: Ali (week ending 18 Oct) is carried over; Young\'s call-back this Thursday makes them this week\'s');
  await ap.goto(APP + 'index.html?c=chase'); await ap.waitForSelector('.seg-nav');
  // Each week shows only its own people (Angad, 11 Nov: "just put the people that need to be chased from that particular week
  // ending… not always keep carried forward"). Ali isn't listed again under this week: one line says how many are still open
  // in earlier weeks, and takes you there.
  const earlierN = st.filter(c => chaseWk(c) < '2026-11-01').length, lastEarlier = st.map(chaseWk).filter(w => w < '2026-11-01').sort().pop();
  await ap.waitForFunction(() => /still open in earlier weeks/.test(document.getElementById('page').innerText), null, { timeout: 10000 }).catch(() => {});
  const wkTxt = await ap.innerText('#page');
  ok(/This week · ending/i.test(await ap.innerText('.seg-nav')) && !/Carried over/.test(wkTxt) && !/\bAli\b/.test(wkTxt) && !(await ap.$('details.carry')) &&
    new RegExp('↩️ ' + earlierN + ' still open in earlier weeks: go to w/e ').test(wkTxt) && await ap.textContent('.tabbar button[data-tab=chase] .tbadge') === String(st.filter(c => chaseWk(c) === '2026-11-01').length),
    'admin Chase tab, this week: only this week\'s people (no "Carried over", no Ali), the number on the tab is this week\'s, and one line: "↩️ ' + earlierN + ' still open in earlier weeks"');
  await ap.click('#cearlier');
  await ap.waitForFunction(() => /^Week ending/i.test(document.querySelector('.seg-nav .lbl span').innerText));
  ok(new RegExp(new Date(lastEarlier + 'T12:00:00Z').getUTCDate() + ' ').test(await ap.innerText('.seg-nav .lbl b')), 'tap it → the latest earlier week with someone still open (w/e ' + lastEarlier + ')');
  for (let i = 0; i < 4 && !/18 Oct/.test(await ap.innerText('.seg-nav .lbl b')); i++) { await ap.click('#cprev'); await ap.waitForTimeout(300); }
  await ap.waitForFunction(() => /Stale: close it out: Ali/.test(document.getElementById('page').innerText), null, { timeout: 10000 }).catch(() => {});
  ok(/18 Oct/.test(await ap.innerText('.seg-nav .lbl b')) && /🔴 Stale: close it out: Ali/.test(await ap.innerText('#page')) && /still open/.test(await ap.innerText('.card .display')),
    'Ali\'s own week (ending 18 Oct): "🔴 Stale: close it out: Ali" on Fiza\'s card, "N still open"');
  const closeN = st.filter(c => chaseWk(c) === '2026-10-18' && c.leak !== 'tick').length;
  ok(new RegExp('✅ Close them out · ' + closeN).test(await ap.innerText('details.carry summary')) && !(await ap.$eval('details.carry', d => d.open)),
    'a folded "✅ Close them out · ' + closeN + '" card for that week (folded for admins: each booker\'s card already says who)');
  await ap.click('details.carry summary');
  const aliClose = '.ccard:has(.item[data-id="' + ali.id + '"]) .qclose';
  await ap.waitForSelector(aliClose);
  await shot(ap, '45-chase-earlier-week', true);
  ok(JSON.stringify(await ap.$$eval(aliClose + ' button', b => b.map(x => x.dataset.out))) === '["Academy booked","Declined","Not suitable","Call back"]',
    'each person still open: ✅ Booked · Declined · Not suitable · 🔁 Call back');
  await ap.click(aliClose + ' [data-out="Declined"]'); await ap.waitForSelector('.sheet #sosave');
  ok(await ap.textContent('.sheet .chips[data-name=outcome] .chip.on') === 'Declined', 'tapping Declined opens the outcome sheet with Declined picked (Save confirms it)');
  await ap.click('#socancel');
  const stP0 = (await pushesTo(fiza.id)).length;
  const thisWkNudge = await api(admin, 'chaseOutcomes', { ids: [fiza.id] });
  const stP1 = (await pushesTo(fiza.id)).slice(stP0);
  await post('/dev/eval', { js: "CacheService.getScriptCache().remove('chase_" + fiza.id + "_' + todayStr()); 1" });
  await api(admin, 'chaseOutcomes', { ids: [fiza.id], week: '2026-10-18' });
  ok(!stP1.some(p => /Ali/.test(p.body.contents.en)) && (await pushesTo(fiza.id)).slice(stP0 + stP1.length).some(p => /🔴 Stale: close it out: Ali/.test(p.body.contents.en)),
    'a nudge covers the week on screen only: this week\'s doesn\'t list Ali (' + (thisWkNudge.nudged.length ? 'she has others this week' : 'nobody of hers this week') + '); the one sent from his week does: "🔴 Stale: close it out: Ali"');
  const nextWk = await api(admin, 'chaseOutcomes', { ids: [fiza.id], week: '2026-11-08' });
  ok(!nextWk.nudged.length && !nextWk.recently.length, 'a nudge for a later week only covers that week (nothing booked for Fiza then: nobody nudged)');
  await api(admin, 'saveOutcome', { id: ali.id, outcome: 'Declined', outcome_notes: 'not for him' });
  ok(!(await api(admin, 'chaseList', {})).items.some(c => c.id === ali.id), 'log a final answer (Declined) → off Chase');

  // ── Walk out (Angad, 20 Oct): the presenter's fourth option. Non-qualifiers in the stats, rated or not ──
  console.log('walk out');
  const wally = await ci({ full_name: 'Wally Walker', mobile: '07700900881', email: 'wally@example.com', booker_id: fiza.id });
  const nadia = await ci({ full_name: 'Nadia Novisa', mobile: '07700900882', email: 'nadia@example.com', booker_id: fiza.id, rtw: 'Skilled Worker / Health & Care visa' });
  const rita = await ci({ full_name: 'Rita Rated', mobile: '07700900883', email: 'rita@example.com', booker_id: fiza.id });
  await api(nathan, 'saveNotes', { id: rita.id, rag: 'G', stars: 3, tags: [], notes: '' });
  const wo = await browser.newContext(PHONE), wop = await wo.newPage();
  await loginUi(wop, 'nathan@example.com');
  await wop.waitForSelector('.quick[data-for="' + wally.id + '"] .q-W');
  ok(JSON.stringify(await wop.$$eval('.quick[data-for="' + wally.id + '"] button', b => b.map(x => x.textContent.trim()))) === '["Green","Amber","Red","🚶 Walk out"]' &&
    await wop.$eval('.quick[data-for="' + wally.id + '"] .q-W', b => b.scrollWidth <= b.clientWidth + 1 && b.getBoundingClientRect().height < 44),
    'presenter\'s Today list: Green · Amber · Red · 🚶 Walk out on each person still to rate (on one line, fits a phone)');
  await shot(wop, '04b-presenter-walk-out');
  await wop.click('.quick[data-for="' + wally.id + '"] .q-W');
  await wop.waitForFunction(() => !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length);
  const wNow = await api(admin, 'getCandidate', { id: wally.id });
  ok(wNow.rag === 'W' && wNow.in_room === 'TRUE' && !wNow.pay_reason && wNow.flags.some(f => f.level === 'red' && /Walked out of the presentation: no call, messages or BA Academy booking/.test(f.text)),
    'one tap "🚶 Walk out" → saved: came (in the room) and still counts for the incentive; red flag "Walked out of the presentation: no call, messages or BA Academy booking"');
  ok(!(await wop.$('.quick[data-for="' + nadia.id + '"]')) && /No rating needed/.test(await wop.innerText('.item[data-id="' + nadia.id + '"]')), 'Nadia (no right to work): no rating needed');
  await wop.click('.item[data-id="' + wally.id + '"]'); await wop.waitForSelector('#pres .rag');
  ok(await wop.$('#pres .rag button.W.on') && (await wop.$$('#pres .rag button')).length === 4, 'their page: the rating has Green / Amber / Red / 🚶 Walk out (Walk out on)');
  await wop.evaluate(() => document.querySelector('#pres .rag').scrollIntoView({ block: 'center' }));
  await wop.screenshot({ path: SHOTS + '/04c-rating-walk-out.png' });
  await wo.close();
  const chaseNow2 = (await api(admin, 'chaseList', {})).items;
  const fzPay = (await api(admin, 'payReport', {})).rows.find(r => r.booker_id === fiza.id);
  ok(!chaseNow2.some(c => c.id === wally.id || c.id === nadia.id) && !fzPay.excluded.some(x => x.id === wally.id) && fzPay.excluded.some(x => x.id === nadia.id && /Not eligible/.test(x.why)),
    'a walk out needs no call (not on Chase) but counts for Fiza\'s incentive (nobody\'s fault); the non-qualifier doesn\'t');
  // Their booker sees them, but can't reach them: no number, no call / WhatsApp / outcome, and the server refuses it too
  const refused = async (tok, a, x) => { try { await api(tok, a, x); return ''; } catch (e) { return e.message; } };
  const wFz = await api(fizaTok, 'getCandidate', { id: wally.id });
  ok(!wFz.mobile && !wFz.email && (await api(admin, 'getCandidate', { id: wally.id })).mobile === '07700900881', 'their booker (Fiza) gets no mobile or email for a walk out; admins still do');
  ok(/walked out/.test(await refused(fizaTok, 'saveOutcome', { id: wally.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' })) &&
    /walked out/.test(await refused(fizaTok, 'saveOutcome', { id: wally.id, outcome: 'Declined', outcome_notes: '' })) &&
    /walked out/.test(await refused(fizaTok, 'markSent', { id: wally.id, kind: 'noanswer', via: 'whatsapp' })) &&
    /walked out/.test(await refused(admin, 'saveOutcome', { id: wally.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' })),
    'a walk out can\'t be booked onto the BA Academy (not even by an admin), and their booker can\'t log an outcome or send a message');
  const wb = await browser.newContext(PHONE), wbp = await wb.newPage();
  // Fiza (test booker), signed in with her session (her code requests for the day are used up by now)
  await wbp.goto(APP + 'index.html'); await wbp.evaluate(t => localStorage.setItem('lr_tok', JSON.stringify(t)), fizaTok);
  await wbp.goto(APP + 'index.html?c=' + wally.id); await wbp.waitForSelector('.profile h1');
  const wbTxt = await wbp.innerText('#page');
  const wbHas = await wbp.evaluate(() => ['.profile .actions', '#saveout', '#wacard', 'a[href^="tel:"], a[href*="wa.me"], a[href^="sms:"]'].filter(s => document.querySelector(s)));
  ok(!wbHas.length && /Walked out of the presentation/.test(wbTxt) && /Not needed: they walked out/.test(wbTxt) && /Hidden: walked out/.test(wbTxt),
    'Fiza\'s phone: she sees Wally, "🚶 Walked out", but no Call / WhatsApp / Email, no outcome to log, no messages' + (wbHas.length ? ' (found: ' + wbHas.join(', ') + ')' : ''));
  await shot(wbp, '41-walk-out-booker', true);
  await wb.close();
  await api(admin, 'saveOutcome', { id: wally.id, outcome: 'Declined', outcome_notes: 'walked out' });
  ok((await api(admin, 'getCandidate', { id: wally.id })).outcome === 'Declined', 'an admin can still log a final answer (anything but booked)');
  // The outcome shows on Today next to their name (Angad, 28 Oct: "rather than us opening his profile and seeing at the bottom that
  // he is declined… it should say next to his name"); someone else's candidate in a presenter's view shows no outcome
  const todayPills = async page => {
    await page.goto(APP + 'index.html'); await page.waitForSelector('.tabbar button[data-tab=today]'); await page.click('.tabbar button[data-tab=today]');
    await page.waitForSelector('.item[data-id="' + wally.id + '"]');
    return page.$$eval('.item[data-id]', e => Object.fromEntries(e.map(x => [x.dataset.id, x.querySelector('.pills').innerText.replace(/\s+/g, ' ')])));
  };
  const tdA = await todayPills(ap), tdP = await todayPills(pp);
  ok(/❌ Declined/.test(tdA[wally.id]) && tdP[wally.id] !== undefined && !/Declined/.test(tdP[wally.id]),
    'Today shows the outcome next to their name (Wally: "' + tdA[wally.id] + '"); a presenter doesn\'t see other people\'s outcomes ("' + tdP[wally.id] + '")');
  await shot(ap, '41b-today-outcome');
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=all]');
  await ap.click('.tabbar button[data-tab=all]'); await ap.waitForSelector('#flt .chip[data-f=walk]');
  ok(/Walk outs 1/.test(await ap.textContent('#flt .chip[data-f=walk]')) && await ap.$('.ccard.walkout .item[data-id="' + wally.id + '"]') &&
    await ap.$eval('.ccard.walkout', e => getComputedStyle(e).backgroundColor) === 'rgb(253, 236, 236)' && await ap.$('.ccard.walkout .item[data-id="' + nadia.id + '"]') &&
    !(await ap.$('.ccard.walkout .item[data-id="' + rita.id + '"]')),
    'All tab: a "Walk outs" filter; the walk out and the non-qualifier stand out in light red (not Rita)');
  const wpd = await pdfDl(ap, '#weekPdf'), wpPath = `${SHOTS}/42-week-walk-out.pdf`; await wpd.saveAs(wpPath);
  const wpRaw = fs.readFileSync(wpPath, 'latin1');
  ok(/\(Walk out: do not book/.test(wpRaw) && (wpRaw.match(/0\.99 0\.88 0\.88 rg/g) || []).length === 2 && /1 walk out/.test(wpRaw),
    'the week\'s Appointments PDF: the whole row in light red for the walk out ("Walk out: do not book") and the non-qualifier; "1 walk out" in the day\'s line');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', wpPath, `${SHOTS}/42-week-walk-out`]); } catch (e) { /* no renderer here */ }
  // The poster. Wally and Nadia were booked by Fiza, an office booker, so as things are neither is on it (Angad, 20 Nov: "office
  // stats should not appear as well"): not in attended, non-qualifiers or walk outs, and the screen says what was left off.
  await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily');
  await ap.click('#bullDaily'); await ap.waitForSelector('#bimg[data-info]', { timeout: 15000 });
  const tueOf = async () => (await api(admin, 'listWeek', {})).items.filter(c => c.attended_date === '2026-10-27' && (c.in_room === 'TRUE' || c.non_qual));
  const tueOff = await tueOf(), bwOff = await bInfo();
  ok(tueOff.some(c => c.id === wally.id && c.office && c.rag === 'W') && tueOff.some(c => c.id === nadia.id && c.office && c.pay_reason) && bwOff.walkOuts === tueOff.filter(c => c.rag === 'W' && !c.office).length &&
    bwOff.attended === tueOff.filter(c => !c.pay_reason && !c.office).length && bwOff.nonQual === tueOff.filter(c => c.pay_reason && !c.office).length &&
    bwOff.office.attended === tueOff.filter(c => !c.pay_reason && c.office).length && bwOff.office.nonQual === tueOff.filter(c => c.pay_reason && c.office).length && bwOff.office.attended >= 1 && bwOff.office.nonQual >= 1 &&
    /🏢 Not on the bulletin: the office's \d+ attended and \d+ non-qualifiers? today\./.test(await ap.innerText('#bnotes')),
    'daily stats poster: an office booker\'s walk out and non-qualifier (Wally, Nadia: Fiza\'s) are left off: ' + bwOff.attended + ' attended, ' + bwOff.nonQual + ' non-qualifiers, ' + bwOff.walkOuts + ' walk outs; "' +
    (await ap.innerText('#bnotes')).split('\n').filter(l => /🏢/.test(l)).join('') + '"');
  await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
  // With Fiza a field booker (as before, then put back): Nadia (not eligible, never rated: the team spoke to her) counts as a
  // non-qualifier, not in "attended"; Wally the walk out is in "attended" and in the walk outs strip
  await post('/dev/eval', { js: "CONFIG.OFFICE_BOOKERS = ['Christie Zammit']; 'ok'" });
  await freshApp();
  await ap.click('.tabbar button[data-tab=today]'); await ap.waitForSelector('#bullDaily');
  await ap.click('#bullDaily'); await infoIs('"kind":"daily".*"walkOuts":1');
  const tueCnt = await tueOf();
  const bw = await bInfo();
  ok(tueCnt.some(c => c.id === nadia.id && c.in_room !== 'TRUE' && c.pay_reason && !c.office) && tueCnt.some(c => c.id === wally.id && !c.pay_reason && !c.office) && bw.attended === tueCnt.filter(c => !c.pay_reason && !c.office).length &&
    bw.nonQual === tueCnt.filter(c => c.pay_reason && !c.office).length && bw.nonQual >= 1 && !/not rated by the presenter/.test(await ap.innerText('#page')) && bw.walkOuts === 1,
    'daily stats poster: the unrated non-qualifier (Nadia) is in "non qualifiers" (' + bw.nonQual + ') and not in "attended" (' + bw.attended + ', with the walk out), and isn\'t "not rated"; then "🚶 WALK OUTS ' + bw.walkOuts + '"');
  ok(bw.rows.every(r => Number(/ (\d+)(?: BAR)?$/.exec(r)[1]) >= 2) && rowSum(bw.rows) <= bw.attended, 'and its top performers are the bookers on 2+ only: ' + (bw.rows.join(' · ') || 'nobody yet'));
  await saveImg('15c-bulletin-walk-outs.jpg');
  await ap.click('#abBack'); await ap.waitForSelector('#bullDaily');
  await post('/dev/eval', { js: 'CONFIG.OFFICE_BOOKERS = ' + officeWas + '; "ok"' });
  await freshApp();
  // The Appointments total grid: the same, and what the non qualifiers are
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=pay]');
  await ap.click('.tabbar button[data-tab=pay]'); await ap.waitForSelector('#payPdf');
  const gd = await pdfDl(ap, '#payPdf'), gPath = `${SHOTS}/14e-grid-walkout.pdf`; await gd.saveAs(gPath);
  const gRaw = fs.readFileSync(gPath, 'latin1');
  const wkAtt = (await api(admin, 'listWeek', {})).items.filter(c => (c.in_room === 'TRUE' || c.non_qual) && !['0', '6'].includes(String(new Date(c.attended_date + 'T00:00:00Z').getUTCDay())));
  ok(new RegExp('BT /F2 12 Tf [\\d.]+ [\\d.]+ Td \\(' + wkAtt.filter(c => !c.pay_reason).length + '\\) Tj').test(gRaw) && new RegExp('0\\.83 0\\.18 0\\.16 rg BT /F2 12 Tf [\\d.]+ [\\d.]+ Td \\(' + wkAtt.filter(c => c.pay_reason).length + '\\) Tj').test(gRaw) &&
    /\(Non qualifiers: 1 not eligible\.\) Tj/.test(gRaw) && /\(WALK\) Tj/.test(gRaw) && /\(OUTS\) Tj/.test(gRaw) &&
    (gRaw.match(/0\.83 0\.18 0\.16 rg BT \/F2 12 Tf [\d.]+ [\d.]+ Td \(1\) Tj/g) || []).length === 2,
    'Appointments total PDF: ' + wkAtt.filter(c => !c.pay_reason).length + ' attended (the walk out included; Nadia, a non-qualifier, in her own column), ' + wkAtt.filter(c => c.pay_reason).length + ' non qualifier in red, then a WALK OUTS column (1), and under the grid "Non qualifiers: 1 not eligible."');
  try { require('child_process').execFileSync('pdftoppm', ['-png', '-r', '70', '-singlefile', gPath, `${SHOTS}/14e-grid-walkout`]); } catch (e) { /* no renderer here */ }
  // Who wasn't rated, by name (Angad, 7 Dec 2026: Simran's BA referral checked in at 10:44, after the 10:00 had started, wasn't
  // rated, and the footnote only said "1 checked in but not rated in the room")
  const lateBar = await ci({ full_name: 'Late Referral', mobile: '07700900987', email: 'late.referral@example.com', booker_id: abd.id, source: 'Friend who works here (BA referral)' });
  await freshApp(); await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=pay]');
  await ap.click('.tabbar button[data-tab=pay]'); await ap.waitForSelector('#payPdf');
  const nrd = await pdfDl(ap, '#payPdf'), nrPath = `${SHOTS}/14f-grid-not-rated.pdf`; await nrd.saveAs(nrPath);
  const nrRaw = fs.readFileSync(nrPath, 'latin1');
  const wkNow = (await api(admin, 'listWeek', {})).items, unr = wkNow.filter(c => !(c.in_room === 'TRUE' || c.non_qual)), lb = wkNow.find(c => c.id === lateBar.id) || {};
  const lateLine = '(' + 'Late Referral · ' + abd.name.split(' ')[0] + '\'s · BA referral \\(BAR\\)) Tj';
  ok(unr.length >= 1 && nrRaw.includes('Not on the grid \\(they don\'t count\\): ' + unr.length + ' checked in but not rated in the room') &&
    nrRaw.includes('(Not rated in the room yet. In the presentation? Rate them on Today \\(Green / Amber / Red / Walk out\\), then print again:) Tj') &&
    unr.every(c => nrRaw.includes(' ' + c.full_name.replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/[\\()]/g, '\\$&') + ' · ')) && nrRaw.includes(' ' + String(lb.created_at || 'x').slice(11, 16) + '  ' + lateLine.slice(1)) &&
    !nrRaw.includes('Late Referral · ' + abd.name.split(' ')[0] + '\'s) Tj'),
    'Appointments total PDF names everyone not rated (' + unr.length + '), with the time they checked in, whose they are and "BA referral (BAR)": "' + 'Late Referral · ' + abd.name.split(' ')[0] + '\'s · BA referral (BAR)"');
  await post('/dev/eval', { js: `(() => { const r = rowOfId('Candidates', '${lateBar.id}'); if (r) sheet('Candidates').deleteRow(r); delete MEMO.Candidates; return r; })()` });
  await freshApp();

  // ── Unspent conviction (Angad, 3 Nov: a new starter started with one, and the client won't badge him) ──
  // "Yes" → red for everyone like a non-qualifier, the reason admin-only; "Academy booked" waits for an admin; nothing happens by itself:
  // Jess or Rubal approve, decline (Not suitable) or correct a Yes tapped by mistake. They still count for the incentive.
  console.log('unspent conviction');
  const cv1 = await ci({ full_name: 'Connor Vickers', mobile: '07700900884', email: 'connor@example.com', booker_id: fiza.id });
  const cv2 = await ci({ full_name: 'Mia Mistap', mobile: '07700900885', email: 'mia@example.com', booker_id: fiza.id });
  const cv3 = await ci({ full_name: 'Dev Declined', mobile: '07700900886', email: 'dev@example.com', booker_id: fiza.id });
  const cv4 = await ci({ full_name: 'Ade Adminbooked', mobile: '07700900887', email: 'ade@example.com', booker_id: fiza.id });
  for (const c of [cv1, cv2, cv3, cv4]) await api(nathan, 'saveNotes', { id: c.id, rag: 'G', stars: 4, tags: [], notes: '' });
  const pushN = (id, re) => pushesTo(id).then(ps => ps.filter(p => re.test(p.body.headings.en)).length);
  const fzBefore = (await pushesTo(fiza.id)).length;
  await ev(cv1, { q13_unspent: 'Yes' }); await ev(cv2, { q13_unspent: 'Yes' }); await ev(cv3, { q13_unspent: 'Yes' }); await ev(cv4, { q13_unspent: 'Yes' });
  const fzNew = (await pushesTo(fiza.id)).slice(fzBefore);
  ok(await pushN(angadId, /^⛔ Connor declared an unspent conviction$/) === 1 && await pushN(jessId, /^⛔ Connor declared an unspent conviction$/) === 1 &&
    (await pushesTo(angadId)).some(p => /^⛔ Connor declared/.test(p.body.headings.en) && /The client won't badge them\. Approve or decline on Connor's page before anyone books Day 1 \(booked by Fiza Iqbal\)\./.test(p.body.contents.en)) &&
    fzNew.filter(p => /'s evaluation is in$/.test(p.body.headings.en)).length === 4 && fzNew.every(p => !/convict/i.test(p.body.headings.en + p.body.contents.en)),
    'PUSH → admins: "⛔ Connor declared an unspent conviction · The client won\'t badge them. Approve or decline on Connor\'s page before anyone books Day 1"; the booker\'s "evaluation is in" says nothing about it');
  const cvAdm = await api(admin, 'getCandidate', { id: cv1.id }), cvBk = await api(fizaTok, 'getCandidate', { id: cv1.id });
  ok(cvAdm.q13_unspent === 'Yes' && cvAdm.admin_check === 'TRUE' && !cvAdm.pay_reason &&
    cvAdm.flags.some(f => f.level === 'red' && f.text === '⛔ Declared an unspent conviction: the client won\'t badge them · an admin decides before any Day 1 booking'),
    'admin: red flag "⛔ Declared an unspent conviction: the client won\'t badge them · an admin decides before any Day 1 booking"; still counts for the incentive');
  ok(cvBk.q13_unspent === '' && cvBk.admin_check === 'TRUE' && cvBk.flags.some(f => f.level === 'red' && f.text === '⛔ Admin check needed before a Day 1 booking') && !/convict/i.test(JSON.stringify(cvBk)),
    'booker: red "⛔ Admin check needed before a Day 1 booking", and nothing says why (the answer is senior-admin only)');
  // Angad's Today: a red card like a non-qualifier, "⛔ Admin check"
  await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button[data-tab=today]'); await ap.click('.tabbar button[data-tab=today]');
  await ap.waitForSelector('.ccard.walkout .item[data-id="' + cv1.id + '"]');
  ok(/⛔ Admin check/.test(await ap.innerText('.item[data-id="' + cv1.id + '"]')) && /1 red/.test(await ap.innerText('.item[data-id="' + cv1.id + '"]')), 'Today (admin): Connor\'s card is red like a non-qualifier, "⛔ Admin check · 1 red"');
  // Fiza's phone (bookers have Mine, not Today): his Do now row and his outcome line are red with "⛔ Admin check", and no word of why
  const cvB = await browser.newContext(PHONE), cvbp = await cvB.newPage();
  await cvbp.goto(APP + 'index.html'); await cvbp.evaluate(t => localStorage.setItem('lr_tok', JSON.stringify(t)), fizaTok);
  await cvbp.goto(APP + 'index.html'); await cvbp.waitForSelector('.drow.chk[data-for="' + cv1.id + '"]');
  ok(/⛔ Admin check/.test(await cvbp.innerText('.drow[data-for="' + cv1.id + '"]')) && /📞 Log the call/.test(await cvbp.innerText('.drow[data-for="' + cv1.id + '"]')) &&
    /⛔ Admin check/.test(await cvbp.innerText('.dout.chk[data-open="' + cv1.id + '"]')) && !/convict/i.test(await cvbp.innerText('body')),
    'booker\'s Mine: Connor\'s Do now row is red, "⛔ Admin check · 📞 Log the call" (she still calls him), his outcome line too; "conviction" appears nowhere on her screen');
  await shot(cvbp, '42-conviction-booker-mine');
  // 1. Connor: booked by his booker → waits for an admin, no Day 1 details, no welcome page; the admins hear why
  const cvPend = await api(fizaTok, 'saveOutcome', { id: cv1.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' });
  const cvTok = (String(cvPend.welcome_url || '').match(/[?&]t=([^&]+)/) || [])[1];
  const dn = (await pushesTo(angadId)).find(p => /Decision needed: Connor Vickers/.test(p.body.headings.en));
  ok(cvPend.admin_status === 'pending' && dn && /^Fiza Iqbal wants to book BA Academy, but they declared an unspent conviction \(the client won't badge them\)\.$/.test(dn.body.contents.en) &&
    !(await post('/api', { action: 'welcomeInfo', t: cvTok })).ok && !(await api(admin, 'academyList', {})).items.some(c => c.id === cv1.id) && (await api(admin, 'academyList', {})).pending.some(c => c.id === cv1.id),
    'his booker books Day 1 → "Awaiting admin": PUSH → admins "🔴 Decision needed: Fiza Iqbal wants to book BA Academy, but they declared an unspent conviction"; no welcome page, not on the Day 1 list, waiting on the admins\' Day 1 tab');
  await cvbp.goto(APP + 'index.html?c=' + cv1.id); await cvbp.waitForSelector('.profile h1');
  const cvbTxt = await cvbp.innerText('#page');
  ok(/Awaiting admin/.test(cvbTxt) && /Waiting for admin to approve this Academy booking \(admin check needed\)\./.test(cvbTxt) && !(await cvbp.$('a.wa[data-kind=offer]')) && !/convict/i.test(cvbTxt),
    'her phone: "Awaiting admin · Waiting for admin to approve this Academy booking (admin check needed)", no 🎉 Day 1 details button, still no why');
  await cvB.close();
  await ap.goto(APP + 'index.html?c=' + cv1.id); await ap.waitForSelector('#approve');
  const cvaTxt = await ap.innerText('#page');
  ok(/Decision needed: Fiza Iqbal wants to book BA Academy, and they declared an unspent conviction \(the client won't badge them\)\. Tapped Yes by mistake\? Correct the answer below\./.test(cvaTxt) &&
    /Waiting for admin to approve this Academy booking \(they declared an unspent conviction\)/.test(cvaTxt) && await ap.$('#fixcv[open] #fxcv') && (await ap.$eval('#fxcv', s => s.value)) === 'Yes' && await ap.$('#reject:has-text("Reject")'),
    'Angad\'s phone: "Decision needed: … they declared an unspent conviction (the client won\'t badge them). Tapped Yes by mistake? Correct the answer below." + Approve / Reject + the Convictions answer (Yes) open');
  await shot(ap, '42b-conviction-admin-decision', true);
  const cvOk = await api(jessT, 'adminDecision', { id: cv1.id, decision: 'approved', note: 'spent by Day 1, client confirmed' });
  const cvBk2 = await api(fizaTok, 'getCandidate', { id: cv1.id });
  ok(cvOk.admin_status === 'approved' && cvOk.admin_by === 'Jess Grace' && cvOk.admin_check === '' && cvOk.flags.some(f => f.level === 'amber' && /unspent conviction: the client won't badge them · approved by Jess Grace$/.test(f.text)) &&
    cvBk2.admin_check === '' && !cvBk2.flags.some(f => /Admin check/.test(f.text)) && (await post('/api', { action: 'welcomeInfo', t: cvTok })).ok && (await api(admin, 'academyList', {})).items.some(c => c.id === cv1.id),
    'Jess approves → booked as normal: welcome page live, on the Day 1 list; her flag turns amber "· approved by Jess Grace", the booker\'s red goes');
  ok(cvOk.admin_note === 'spent by Day 1, client confirmed' && cvBk2.admin_status === 'approved' && cvBk2.admin_by === 'Jess Grace' && cvBk2.admin_note === '' && !/client confirmed|spent by/.test(JSON.stringify(cvBk2)),
    'what Jess wrote with her decision stays with the admins: the booker sees "Approved by Jess Grace", not the note (11 Nov: it showed word for word)');
  // 2. Mia tapped Yes by mistake (Angad: "sometimes that also happens"): booked → waiting; Angad corrects the answer → the booking goes ahead
  ok((await api(fizaTok, 'saveOutcome', { id: cv2.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' })).admin_status === 'pending', 'Mia (Yes by mistake) booked by her booker → waits too');
  ok(/Admin only/.test(await refused(fizaTok, 'fixConviction', { id: cv2.id, answer: 'No' })) && /Choose Yes or No/.test(await refused(admin, 'fixConviction', { id: cv2.id, answer: 'Maybe' })), 'only an admin can correct the convictions answer, and only to Yes or No');
  await ap.goto(APP + 'index.html?c=' + cv2.id); await ap.waitForSelector('#fixcv[open] #fxcv');
  await ap.selectOption('#fxcv', 'No');
  await tapToText(ap, '#fxcvsave', 'No conviction declared: their Day 1 booking goes ahead');
  const miaNow = await api(admin, 'getCandidate', { id: cv2.id }), miaLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'answer_fixed' && r[3] === cv2.id);
  ok(miaNow.q13_unspent === 'No' && miaNow.admin_status === '' && miaNow.admin_check === '' && !miaNow.flags.some(f => /conviction|Admin check/.test(f.text)) && miaNow.outcome === 'Academy booked' &&
    (await api(admin, 'academyList', {})).items.some(c => c.id === cv2.id) && miaLog.length === 1 && miaLog[0][4] === 'convictions question' && !/\bYes\b|\bNo\b/.test(miaLog[0].join('|')),
    'Angad: Convictions answer → No → "Saved ✓ No conviction declared: their Day 1 booking goes ahead": flags gone, on the Day 1 list; the Log says "convictions question", never the answer');
  // 3. Dev: declined by an admin before anyone calls (nothing happens by itself: the decline is the admins'); a re-book waits again
  const devNo = await api(jessT, 'adminDecision', { id: cv3.id, decision: 'rejected', note: 'client badge' });
  const devBk = await api(fizaTok, 'getCandidate', { id: cv3.id }), devLog = JSON.parse(devNo.outcome_log || '[]');
  ok(devNo.outcome === 'Not suitable' && devNo.admin_status === 'rejected' && devNo.outcome_by === 'Jess Grace' && devNo.outcome_at && !devNo.outcome_late && devLog.length === 1 && devLog[0].o === 'Not suitable' && devLog[0].n === 'Declined by admin: client badge' &&
    devBk.outcome === 'Not suitable' && devBk.admin_check === '' && !devBk.flags.some(f => /Admin check/.test(f.text)) && !(await api(admin, 'chaseList', {})).items.some(c => c.id === cv3.id),
    'Jess declines Dev before any call → Not suitable (logged "Declined by admin: client badge", not LATE, off Chase); his booker sees Not suitable and no more red');
  ok(devBk.admin_note === '' && /"n":"Declined by admin"[,}]/.test(devBk.outcome_log) && !/client badge/.test(JSON.stringify(devBk)), 'his booker\'s call log says "Declined by admin", without what Jess wrote');
  ok((await api(fizaTok, 'saveOutcome', { id: cv3.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' })).admin_status === 'pending', 'booking him after the decline waits for an admin again');
  await api(jessT, 'adminDecision', { id: cv3.id, decision: 'rejected', note: '' });
  // 4. Ade: an admin books them directly → the phone asks first ("Book Day 1 anyway? That counts as your approval"); saved as approved
  await ap.goto(APP + 'index.html?c=' + cv4.id); await ap.waitForSelector('#saveout');
  await ap.click('#out .chips[data-name=outcome] .chip:has-text("Academy booked")'); await ap.fill('#adate', '2026-11-02');
  let asked = ''; ap.once('dialog', d => { asked = d.message(); d.dismiss(); });
  await ap.click('#saveout'); await ap.waitForTimeout(400);
  ok(/^⛔ Ade declared an unspent conviction: the client won't badge them\.\n\nBook Day 1 anyway\? That counts as your approval\.$/.test(asked) && !(await api(admin, 'getCandidate', { id: cv4.id })).outcome,
    'Angad books Ade himself → "⛔ Ade declared an unspent conviction: the client won\'t badge them. Book Day 1 anyway? That counts as your approval." Cancel → nothing saved');
  ap.once('dialog', d => d.accept());
  await ap.click('#saveout'); await ap.waitForFunction(() => !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length);
  const adeNow = await api(admin, 'getCandidate', { id: cv4.id });
  ok(adeNow.outcome === 'Academy booked' && adeNow.admin_status === 'approved' && adeNow.admin_by === 'Angad Oshan' && adeNow.admin_check === '' && (await api(admin, 'academyList', {})).pending.length === 0,
    'OK → booked and approved by Angad (no "Awaiting admin"); nothing left waiting on the Day 1 tab');
  // 5. Nia (11 Nov): the Log, the page anyone with her mobile can open, a note, and a "Yes" that was a mistake after all
  const cv5 = await ci({ full_name: 'Nia Noted', mobile: '07700900888', email: 'nia@example.com', booker_id: fiza.id });
  const cv6 = await ci({ full_name: 'Lee Lateform', mobile: '07700900889', email: 'lee@example.com', booker_id: fiza.id });
  for (const c of [cv5, cv6]) await api(nathan, 'saveNotes', { id: c.id, rag: 'G', stars: 4, tags: [], notes: '' });
  await ev(cv5, { q13_unspent: 'Yes' });
  const niaLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'alert' && r[3] === cv5.id).map(r => r[4]).join(' | ');
  ok(await pushN(angadId, /^⛔ Nia declared an unspent conviction$/) === 1 && /⛔ Admin check needed: Nia → /.test(niaLog) && !/convict/i.test(niaLog),
    'the admins\' phones say "⛔ Nia declared an unspent conviction"; the Log (kept 6 months, copied to the Sheet) says only "⛔ Admin check needed: Nia"');
  const evAgain = await api('', 'submitEval', { id: cv5.id, resume: cv5.resume, edit: true, answers: { q1_excitement: '8', q2_stood_out: 'x', q3_reason: 'Leadership', q4_situation: 'Studying', q5_start_date: '2026-10-19',
    q6_days: '5 days', q7_commute: 'Yes', q8_resilience: 'x', q9_results_paid: 'No', q10_door: 'D) "Annoying, but I\'ll keep going."', q11_coach: 'A) Ask them to show me, then copy it', q12_bdp_stage: 'Not sure yet', q13_unspent: 'No' } });
  const niaAfterEdit = await api(admin, 'getCandidate', { id: cv5.id });
  ok(evAgain.status === 'edited' && niaAfterEdit.q13_unspent === 'Yes' && niaAfterEdit.admin_check === 'TRUE',
    '"Change my answers" on the evaluation page (anyone with the mobile can open it) with the convictions answer now "No": it stays "Yes", still red. A "Yes" tapped by mistake is Jess\'s and Rubal\'s to correct');
  await api(jessT, 'adminDecision', { id: cv5.id, decision: 'rejected', note: 'unspent conviction, client won\'t badge' });
  await api(jessT, 'fixConviction', { id: cv5.id, answer: 'No' });  // she rings: it was a mis-tap
  const niaBooked = await api(fizaTok, 'saveOutcome', { id: cv5.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' });
  const niaTok = (String(niaBooked.welcome_url || '').match(/[?&]t=([^&]+)/) || [])[1], niaBk = await api(fizaTok, 'getCandidate', { id: cv5.id });
  ok(niaBooked.outcome === 'Academy booked' && niaBooked.admin_status === '' && (await post('/api', { action: 'welcomeInfo', t: niaTok })).ok && (await api(admin, 'academyList', {})).items.some(c => c.id === cv5.id),
    'declined, then the "Yes" corrected to "No", then booked by her booker: the booking goes ahead (welcome page live, on the Day 1 list). She used to be stuck as "rejected": booked, but off Day 1 and onboarding with no way out');
  ok((await api(admin, 'getCandidate', { id: cv5.id })).admin_note === 'unspent conviction, client won\'t badge' && niaBk.admin_note === '' && !/convict|badge/i.test(JSON.stringify(niaBk)) && !('admin_note_private' in niaBk),
    'Jess\'s note on that decline stays the admins\' for good, even with the answer corrected: nothing on the booker\'s copy says "conviction"');
  // 6. Lee: his booker books Day 1 before he's filled in the form; the form then says "Yes" → the booking waits, like one made after it
  const leeB = await api(fizaTok, 'saveOutcome', { id: cv6.id, outcome: 'Academy booked', academy_date: '2026-11-02', outcome_notes: '' });
  await ev(cv6, { q13_unspent: 'Yes' });
  const leeNow = await api(admin, 'getCandidate', { id: cv6.id }), leeTok = (String(leeB.welcome_url || '').match(/[?&]t=([^&]+)/) || [])[1];
  const leeP = (await pushesTo(angadId)).find(p => /^🔴 Decision needed: Lee Lateform$/.test(p.body.headings.en));
  ok(leeB.admin_status === '' && leeNow.admin_status === 'pending' && leeP && /^Lee is already booked for BA Academy on Monday 2nd November, and has now declared an unspent conviction \(the client won't badge them\)\. The booking waits: approve or decline on Lee's page \(booked by Fiza Iqbal\)\.$/.test(leeP.body.contents.en) &&
    !(await post('/api', { action: 'welcomeInfo', t: leeTok })).ok && (await api(admin, 'academyList', {})).pending.some(c => c.id === cv6.id) && await pushN(angadId, /^⛔ Lee declared/) === 0,
    'booked first, the evaluation (with a "Yes") after: the booking waits for an admin: "🔴 Decision needed: Lee Lateform · Lee is already booked… and has now declared an unspent conviction" (it used to stay live: Day 1 list, welcome page, onboarding)');
  const leeRound = (await post('/dev/eval', { js: `JSON.stringify(roundupFor(weekStats(userById('${fiza.id}'), readTable('Candidates').filter(c => c.id === '${cv6.id}' || c.id === '${cv5.id}'))))` })).out;
  ok(/⏳ Waiting for an admin: Lee/.test(JSON.parse(leeRound).body) && !/NOT sent: [^\n]*Lee/.test(JSON.parse(leeRound).body) && /NOT sent: Nia/.test(JSON.parse(leeRound).body),
    'the Friday roundup: Lee is "⏳ Waiting for an admin", not "⚠️ Day 1 text NOT sent" (his booker has nothing to send yet)');
  for (const c of [cv5, cv6]) await api(admin, 'saveOutcome', { id: c.id, outcome: 'Declined', outcome_notes: '' });

  // ── Day 1 tab, week by week (Angad, 20 Oct: "week ending wise similar to All tab") ──
  const d1Week = await api(admin, 'academyList', { weekEnding: '2026-10-25' });
  ok(d1Week.weekEnding === '2026-10-25' && d1Week.items.length && d1Week.items.every(c => c.academy_date >= '2026-10-19' && c.academy_date <= '2026-10-25') && d1Week.items.some(c => c.id === jasId) && !d1Week.pending,
    'server: one week of Day 1 starters when asked (w/e 25 Oct: ' + d1Week.items.map(c => c.first_name).join(', ') + ')');
  await api(admin, 'markDay1', { id: adham.id, status: 'no_show' });
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.d1nav');
  // The Day 1 tab is To onboard, Availability and the list. A no-show from an earlier week (or a Day 1 nobody ticked) is on
  // Chase only, for 14 days from that Day 1 (Angad, 11 Nov: "these people should only stay for 14 days. Keep it as a blanket
  // rule. And they should only be on the chase tab"); it used to sit here as "Still to sort from an earlier week"
  ok(!(await ap.$('.d1behind')) && !/Still to sort/.test(await ap.innerText('#page')) && !/Last week/.test(await ap.innerText('.d1nav')) && await ap.$('#goAvail'),
    'Tuesday after: the Day 1 tab has moved on from last week, and has no "Still to sort from an earlier week" card: Availability and the week\'s list');
  await shot(ap, '27b-day1-week-ahead', true);
  const chAd = (await api(admin, 'chaseList', {})).items.find(c => c.id === adham.id), chBk = (await api(abdT, 'chaseList', {})).items.find(c => c.id === adham.id);
  const d1Rule = (await post('/dev/eval', { js: `JSON.stringify((() => { const c = (d, st, x) => Object.assign({ outcome: 'Academy booked', academy_date: d, day1_status: st }, x || {});
    return [leakOf(c('2026-10-19', 'no_show'), '2026-11-01'), leakOf(c('2026-10-19', 'no_show'), '2026-11-02'), leakOf(c('2026-10-19', ''), '2026-10-20'), leakOf(c('2026-10-19', ''), '2026-11-02'),
      leakOf(c('2026-10-19', ''), '2026-10-19'), leakOf(c('2026-10-19', 'arrived'), '2026-10-20'), leakOf(c('2026-10-19', 'dropped'), '2026-10-20'), leakOf(c('2026-10-19', 'no_show', { admin_status: 'pending' }), '2026-10-20'),
      BOOKER_LEAKS.indexOf('noshow') >= 0, BOOKER_LEAKS.indexOf('tick') >= 0]; })())` })).out;
  ok(chAd && chAd.leak === 'noshow' && chBk && chBk.leak === 'noshow' && d1Rule === '["noshow","","tick","","","","","",true,false]',
    'a Day 1 no-show is on Chase (the admins\', and his booker\'s Do now) for 14 days from that Day 1, then off it, a blanket rule; a Day 1 nobody ticked too, for the admins only; arrived, dropped out or waiting on an admin: never (' + d1Rule + ')');
  await ap.goto(APP + 'index.html?c=chase'); await ap.waitForSelector('.seg-nav');
  await ap.waitForFunction(() => /still open in earlier weeks: go to w\/e Sun 25 Oct/.test(document.getElementById('page').innerText), null, { timeout: 10000 }).catch(() => {});
  ok(/This week · ending/i.test(await ap.innerText('.seg-nav')) && !/Adham/.test(await ap.innerText('#page')) && /still open in earlier weeks: go to w\/e Sun 25 Oct ›/.test(await ap.innerText('#page')),
    'admin Chase tab, this week: Adham (Day 1 last week) isn\'t listed under this week; "… still open in earlier weeks: go to w/e Sun 25 Oct ›"');
  await ap.click('#cearlier');
  await ap.waitForFunction(() => /Missed Day 1: rebook: Adham/.test(document.getElementById('page').innerText), null, { timeout: 10000 }).catch(() => {});
  const chTxt = await ap.innerText('#page');
  ok(/25 Oct/.test(await ap.innerText('.seg-nav .lbl b')) && /🎓 Missed Day 1: rebook: Adham/.test(chTxt) && /is listed under that Day 1's week for 14 days from that Day 1, then drops off/.test(chTxt),
    'his Day 1\'s week (ending 25 Oct): "🎓 Missed Day 1: rebook: Adham" on his booker\'s card, and "listed under that Day 1\'s week for 14 days from that Day 1, then drops off"');
  await shot(ap, '25c-chase-missed-day1', true);
  await ap.goto(APP + 'index.html?c=academy'); await ap.waitForSelector('.d1nav');
  // (the tab opens on the week with the next Day 1, which may be next week: ‹ until it says Last week)
  for (let i = 0; i < 3 && !/Last week · ending/i.test(await ap.innerText('.d1nav')); i++) { await ap.click('#d1prev'); await ap.waitForTimeout(400); }
  await ap.waitForFunction(() => /Last week · ending/i.test(document.querySelector('.d1nav').innerText));
  ok(/25 Oct/.test(await ap.innerText('.d1nav')) && /Monday 19 October/i.test(await ap.innerText('#page')) && await ap.$('.trow[data-cand="' + adham.id + '"] .quick [data-out]'),
    '‹ on Day 1 → last week (ending Sun 25 Oct): Adham in that week\'s list with his Rebook buttons');
  await ap.click('#d1prev');
  await ap.waitForFunction(() => /Week ending/i.test(document.querySelector('.d1nav').innerText) && !document.querySelector('#page .item.sk'));
  ok(/18 Oct/.test(await ap.innerText('.d1nav')) && !(await ap.$('.trow[data-cand="' + adham.id + '"]')), '‹ goes back a week (Week ending Sun 18 Oct, fetched on its own)');
  await ap.click('#d1next'); await ap.click('#d1next'); await ap.click('#d1next');
  await ap.waitForFunction(() => !/Last week/i.test(document.querySelector('.d1nav').innerText));
  ok(/Next week · ending/i.test(await ap.innerText('.d1nav')) || /Week ending/i.test(await ap.innerText('.d1nav')), '› goes forward again');
  await api(admin, 'markDay1', { id: adham.id, status: 'arrived' });

  // ── One login for every LINK × JUSS app (link-juss.vercel.app): Supabase only, hidden until Angad launches it ──
  const hubOff = await post('/api', { action: 'loginInfo' });
  ok(hubOff.ok && hubOff.data.hub === '', 'one login: hidden until launch (no "Sign in with your work email" button)');
  if (process.env.JL_BACKEND === 'pg') {
    const hubCore = require('../../hub/lib/core.js');
    const hq = async (text, params) => (await post('/dev/sql', { sql: text, params: params || [] })).rows;
    const person = async email => (await hq('insert into core.people (email) values ($1) on conflict (email) do update set email = excluded.email returning id::text as id, email', [email]))[0];
    // A ticket made by hand, skipping the hub's own checks (to prove the app checks too)
    const rawTicket = async (email, app, secs) => {
      const code = require('crypto').randomBytes(24).toString('base64url'), p = await person(email);
      await hq('insert into core.handoffs (code_hash, person_id, app, expires_at) values ($1, $2::uuid, $3, now() + make_interval(secs => $4::int))', [hubCore.sha(code), p.id, app, secs || 120]);
      return code;
    };
    const hubIn = ticket => post('/api', { action: 'hubLogin', ticket });
    const t1 = await hubCore.createHandoff(hq, await person('angad@linkmarketing.org.uk'), 'recruit');
    const h1 = await hubIn(t1);
    ok(h1.ok && h1.data.user.email === 'angad@linkmarketing.org.uk' && (await api(h1.data.token, 'me')).user.email === 'angad@linkmarketing.org.uk',
      'one login: a ticket from the hub signs Angad straight in (the same session a login code gives)');
    ok(/expired/.test((await hubIn(t1)).error), 'a ticket works once');
    ok(/expired/.test((await hubIn(await rawTicket('angad@linkmarketing.org.uk', 'fr'))).error), 'a ticket for another app (FR Playbook) doesn\'t open Recruitment');
    ok(/expired/.test((await hubIn(await rawTicket('angad@linkmarketing.org.uk', 'recruit', -60))).error), 'an old ticket (over 2 minutes) doesn\'t work');
    ok(/expired/.test((await hubIn('made-up')).error) && (await hubIn('')).ok === false, 'a made-up ticket doesn\'t work');
    await hq("insert into public.users (username, password, display_name) values ('zz.starter@example.com', 'x', 'Zz Starter')");
    ok(await hubCore.createHandoff(hq, await person('zz.starter@example.com'), 'recruit') === null && /expired/.test((await hubIn(await rawTicket('zz.starter@example.com', 'recruit'))).error),
      'new starters never get into Recruitment through the hub: only people active in Users (admins add them)');
    // Who, by name, in the Log's own column: never the address (23 Dec 2026)
    const hubLog = async () => (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'hub_login').map(r => r[1] + '|' + r[4]);
    ok((await hubLog()).join() === 'Angad Oshan|', 'each hub sign-in is in the Log, by name, with no address');

    // Launch: the button appears, the welcome email's playbook link goes through the hub, the playbook opens by itself
    await post('/dev/props', { HUB_SIGNIN: '1' });
    const HUB_RECRUIT = 'https://link-juss.vercel.app/?app=recruit&r=%2F';
    ok((await post('/api', { action: 'loginInfo' })).data.hub === HUB_RECRUIT, 'launched: the login screen gets the hub link');
    const hc = await browser.newContext(PHONE), hp = await hc.newPage();
    await hp.goto(APP + 'index.html'); await hp.waitForSelector('#hubIn:not([hidden]) #hubGo');
    ok(await hp.getAttribute('#hubGo', 'href') === HUB_RECRUIT && await hp.$('#go'), 'login screen: "Sign in with your work email" (to the hub), with the 6-digit code login still underneath');
    await shot(hp, '60-login-hub');
    await hp.goto('about:blank');  // coming from the hub (another site) is always a fresh page load
    await hp.goto(APP + 'index.html#hub='+ encodeURIComponent(await hubCore.createHandoff(hq, await person('jess@linkmarketing.org.uk'), 'recruit')) + '&r=%2F');
    await hp.waitForSelector('.tabbar button');
    ok(!/hub=/.test(hp.url()) && (await hubLog()).pop() === 'Jess Grace|',
      'arriving from the hub: signed in as Jess straight away, and the ticket is wiped from the address bar');
    await hp.reload(); await hp.waitForSelector('.tabbar button');
    ok(true, 'and she stays signed in (reopening the app doesn\'t ask again)');
    await hc.close();

    const welcome = async (id, to) => {
      const mb = (await getJson('/dev/mail')).length;
      await api(admin, 'onboardSend', { id });
      return (await getJson('/dev/mail')).slice(mb).find(m => m.to === to);
    };
    const adWm = await welcome(adham.id, 'adham@example.com');
    const adHf = await hq('select username, password_hash, full_name, start_date, role from hf.users where username = $1', ['adham@example.com']);
    const adNow2 = await api(admin, 'getCandidate', { id: adham.id });
    ok(adHf.length === 1 && adHf[0].full_name === 'Adham Soliman' && adHf[0].password_hash === '!hub-login-only' && adHf[0].start_date === adNow2.academy_date && adHf[0].role === 'rep',
      'onboarded (JUSS) → his JUSS Playbook opens by itself: email sign-in only, no password anyone could guess');
    ok(adWm && /https:\/\/link-juss\.vercel\.app\/\?app=hf&r=%2F/.test(adWm.body) && /href="https:\/\/link-juss\.vercel\.app\/\?app=hf&amp;r=%2F"|href="https:\/\/link-juss\.vercel\.app\/\?app=hf&r=%2F"/.test(adWm.htmlBody || ''),
      'his welcome email\'s playbook button goes through the hub (JUSS look, JUSS Playbook)');
    const jasWm = await welcome(jasId, 'jasraj@example.com');
    const jasFr = await hq('select username, password, display_name from public.users where username = $1', ['jasraj@example.com']);
    ok(jasFr.length === 1 && jasFr[0].display_name === 'Jasraj Bhuller' && jasFr[0].password === '!hub-login-only' && jasWm && /link-juss\.vercel\.app\/\?app=fr&r=%2F/.test(jasWm.body),
      'onboarded (LINK) → his FR Playbook opens, and the email links to it through the hub (LINK look)');
    const acc = await hubCore.accounts(hq, 'jasraj@example.com');
    ok(acc.fr && !acc.recruit && !acc.hf && await hubCore.createHandoff(hq, await person('jasraj@example.com'), 'recruit') === null,
      'a new starter gets their own company\'s playbook only: never Recruitment, never the other company\'s');
    await welcome(jasId, 'jasraj@example.com');
    ok((await hq('select count(*)::int as n from public.users where username = $1', ['jasraj@example.com']))[0].n === 1, 'sending the email again never makes a second account (or touches the one there)');
    const unl = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'playbook_unlocked').map(r => r[4]);
    ok(unl.includes('hf opened') && unl.includes('fr opened') && unl.includes('fr already open'), 'the Log says which playbook opened for whom');
    await post('/dev/props', { HUB_SIGNIN: '' });
  } else {
    ok(/isn't available here/.test((await post('/api', { action: 'hubLogin', ticket: 'x' })).error), 'one login: Supabase only (on Google the code login carries on)');
    await post('/dev/props', { HUB_SIGNIN: '1' });
    ok((await post('/api', { action: 'loginInfo' })).data.hub === '', 'even switched on, Google never shows the hub button');
    await post('/dev/props', { HUB_SIGNIN: '' });
  }

  // ── 10. Access removed / Apps Script fallback / GDPR ──
  await api(admin, 'saveUser', { user: Object.assign({}, fiza, { active: false }) });
  const fz = await loginApi('mo@example.com');
  await api(admin, 'saveUser', { user: Object.assign({}, mo, { active: false }) });
  ok((await post('/api', { action: 'me', token: fz })).auth === true, 'switched-off user is locked out immediately');

  const gas = await browser.newContext(PHONE);
  const gp = await gas.newPage();
  await gp.goto(BASE + '/exec?go=eval');
  await gp.waitForSelector('text=Evaluation time');
  ok(true, 'Google Apps Script link still works as a fallback');

  // GDPR, as the check-in page says: full details 12 weeks → only the basics → deleted after 6 months
  // Day 1 ticks are the admins' (30 Oct: a booker marked their starter "didn't continue" at 2 am)
  ok(/ticked by Jess or Rubal/.test(await refused(abdT, 'markDay1', { id: adham.id, status: 'no_show' })) && /ticked by Jess or Rubal/.test(await refused(abdT, 'markDay1', { id: adham.id, status: 'left' })),
    'a booker can\'t tick Arrived / No-show / Didn\'t continue on their own starter: "ticked by Jess or Rubal"');
  ok(/work email/.test(await refused('', 'requestCode', { email: '' })) && /work email/.test(await refused('', 'verifyCode', { email: ' ', code: '123456' })), 'no login code for an empty email (someone on the team by name only can\'t be signed in as)');
  const nathanRec = (await api(admin, 'listUsers')).users.find(u => u.id === nathanId);
  ok(/already on the team/.test(await refused(admin, 'saveUser', { user: Object.assign({}, nathanRec, { name: 'Abdullahi Ahmed' }) })), 'renaming someone to a name already on the team is refused (two records would split their check-ins)');
  // A leaver's record is never turned into someone else's (5 Nov: Fiza's switched-off record was renamed to the new recruiter, Christie)
  const fizaRec = (await api(admin, 'listUsers')).users.find(u => u.id === fiza.id);
  const fizaN = async () => (await post('/dev/eval', { js: `readTable('Candidates').filter(c => c.booker_id === '${fiza.id}' && c.booker_name === 'Fiza Iqbal').length` })).out;
  const nFiza = await fizaN();
  ok(fizaRec && !fizaRec.active && nFiza > 0 && /Fiza Iqbal has left: their past weeks keep their name\. To add someone new, use Add a person \(an email they share with Fiza moves across by itself\)\.$/.test(await refused(admin, 'saveUser', { user: Object.assign({}, fizaRec, { name: 'Christie Zammit', company: 'JUSS' }) })) && await fizaN() === nFiza,
    'a leaver\'s record can\'t be renamed into someone else: Fiza → "Christie Zammit" refused ("has left: their past weeks keep their name… use Add a person"); her ' + nFiza + ' candidates still read Fiza Iqbal');
  const fzTypo = await api(admin, 'saveUser', { user: Object.assign({}, fizaRec, { name: 'Fiza Iqbaal' }) });
  await api(admin, 'saveUser', { user: Object.assign({}, fizaRec, { name: 'Fiza Iqbal' }) });
  ok(fzTypo.name === 'Fiza Iqbaal' && await fizaN() === nFiza, 'a typo fix to a leaver\'s name (Fiza Iqbaal) still goes through, and back');
  // The live repair (fizaRecordRestored): the record renamed by mistake is Fiza's again, so are her candidates, and Christie gets her own
  const setupTo = async e => (await getJson('/dev/mail')).filter(m => m.to === e && /Set up the/.test(m.subject)).length;
  await post('/dev/eval', { js: `(() => { const r = readTable('Users').filter(o => o.id === '${fiza.id}')[0]; r.name = 'Christie Zammit'; r.company = 'JUSS'; writeRow('Users', r); readTable('Candidates').filter(c => c.booker_id === r.id).forEach(c => { c.booker_name = 'Christie Zammit'; writeRow('Candidates', c); }); usersChanged(); return 1; })()` });
  const setupWas = await setupTo('fiza@example.com');
  ok(await fizaN() === 0 && (await api(admin, 'listUsers')).users.find(u => u.id === fiza.id).name === 'Christie Zammit', 'the live mess, replayed: Fiza\'s record and every candidate of hers read "Christie Zammit"');
  await post('/dev/eval', { js: `fizaRecordRestored('${fiza.id}')` });
  const usersNow = (await api(admin, 'listUsers')).users, fzR = usersNow.find(u => u.id === fiza.id), chR = usersNow.find(u => u.name === 'Christie Zammit');
  ok(fzR && fzR.name === 'Fiza Iqbal' && fzR.company === 'LINK' && !fzR.active && !fzR.email && await fizaN() === nFiza &&
    chR && chR.id !== fiza.id && chR.email === 'fiza@example.com' && chR.company === 'JUSS' && chR.active && chR.roles.indexOf('admin') >= 0 && chR.roles.indexOf('booker') >= 0 &&
    await setupTo('fiza@example.com') === setupWas + 1 && (await post('/dev/eval', { js: "PropertiesService.getScriptProperties().getProperty('FIZA_RECORD_RESTORED')" })).out,
    'fizaRecordRestored (once): Fiza Iqbal again (LINK · off · no email), her ' + nFiza + ' candidates read Fiza Iqbal, and Christie Zammit gets her own record (JUSS · booker + admin · on) with the mailbox and the setup email');
  const logRows = await getJson('/dev/sheet?name=Log');
  const chNo = await refused(admin, 'saveUser', { user: { id: chR.id, name: 'Christy Zammit', email: chR.email, company: 'JUSS', roles: ['booker', 'admin'], active: true } });
  const named = (await post('/dev/eval', { js: `JSON.stringify((() => { const u = { name: 'Christie Zammit', email: 'office@example.com' }; return [namedAs(u, 'christie  zammit'), namedAs(u, 'Christy Zammit'), namedAs(u, 'Office@Example.com'), namedAs(u, 'someone@example.com'), namedAs(u, '')]; })())` })).out;
  // (Since she left on 2 Dec the settings know Christie for Office bookings only: her past bookings stay Office)
  ok(/^(saveUser: )?Christie Zammit is set up by that exact name for Office bookings\. Changing it here would switch those off for them\. Ask Angad to have the name changed in the app's settings first\.$/.test(chNo) &&
    (await api(admin, 'listUsers')).users.find(u => u.id === chR.id).name === 'Christie Zammit' && named === '[true,false,true,false,false]',
    'someone the settings know by name can\'t be renamed in Team by accident (Christie → "Christy" would quietly take her bookings out of Office); a setting can name a person by name or by email' +
    ' [refused: "' + chNo.slice(0, 60) + '…" · by name / email: ' + named + ']');
  ok(logRows.some(r => r[2] === 'user_save' && /^Fiza Iqbal restored .*: \d+ of her candidates read Fiza Iqbal again; her email cleared$/.test(r[4])) && logRows.some(r => r[2] === 'user_save' && /^Christie Zammit booker,admin active=TRUE/.test(r[4])) && !logRows.some(r => r[2] === 'user_save' && /@/.test(r[4])),
    'the Log says what was put right, never the email address');
  // Someone new on a leaver's shared mailbox: Add a person just works, the email moves across (Mo is switched off, with candidates)
  const setupMo = await setupTo('mo@example.com');
  const mona = await api(admin, 'saveUser', { user: { name: 'Mona Newperson', email: 'mo@example.com', company: 'JUSS', roles: ['booker', 'admin'], active: true } });
  const moRec = (await api(admin, 'listUsers')).users.find(u => u.id === mo.id);
  ok(mona.took_email_from === 'Mo Aden' && mona.email === 'mo@example.com' && mona.active && moRec && !moRec.email && moRec.name === 'Mo Aden' && await setupTo('mo@example.com') === setupMo + 1 &&
    (await getJson('/dev/sheet?name=Log')).some(r => r[2] === 'user_save' && r[4] === 'Mo Aden: email moved to Mona Newperson (switched off)') &&
    /already used/.test(await refused(admin, 'saveUser', { user: { name: 'Another Nathan', email: 'nathan@example.com', company: 'LINK', roles: ['booker'], active: true } })),
    'Add a person with a leaver\'s email (Mo\'s): it moves to the new person (took_email_from "Mo Aden", Mo keeps his name and candidates, setup email sent, logged without the address); an email someone with access holds is still "already used"');
  const abdRec = (await api(admin, 'listUsers')).users.find(u => u.id === abd.id), adhamWe = (await api(admin, 'getCandidate', { id: adham.id })).week_ending;
  await api(admin, 'saveUser', { user: Object.assign({}, abdRec, { roles: ['presenter'] }) });
  const prFormer = await api(admin, 'payReport', { weekEnding: adhamWe });
  ok(prFormer.rows.some(r => r.booker_id === abd.id && r.attended >= 1) && !prFormer.unassigned.some(x => x.id === adham.id),
    'a booker made presenter keeps their past weeks on Appts Attended (Adham stays Abdullahi\'s, not "no confirmed booker")');
  await api(admin, 'saveUser', { user: abdRec });

  await setTime('2027-01-20T03:00:00+00:00');  // ~14 weeks after the Monday check-ins
  await post('/dev/run', { fn: 'dailyMaintenance' });
  const tsheet = await getJson('/dev/sheet?name=Candidates'), th = tsheet[0];
  const trow = tsheet.find(r => r[th.indexOf('full_name')] === 'Jasraj Bhuller');
  const trimmed = trow && Object.fromEntries(th.map((k, i) => [k, trow[i] === undefined ? '' : trow[i]]));
  ok(trimmed && trimmed.full_name === 'Jasraj Bhuller' && trimmed.mobile === '07700900123' && trimmed.outcome && !trimmed.q1_excitement && !trimmed.notes && !trimmed.q13_unspent && !trimmed.p_interesting,
    'after 12 weeks: name, mobile and outcome kept; evaluation answers, convictions answer and presenter notes wiped');
  const adRow = tsheet.find(r => r[th.indexOf('full_name')] === 'Adham Soliman'), adOl = JSON.parse(adRow[th.indexOf('outcome_log')] || '[]');
  ok(adOl.length === 3 && adOl.every(e => e.at && e.by && e.o && !e.n) && !/missed the train/.test(adRow.join('|')), 'call log after 12 weeks: who, when and outcome kept; the call notes wiped with the rest');
  await setTime('2027-10-25T03:00:00+01:00');
  // A year on, the admin's token is a year past its 30 days: refused even though the 6-hour token cache still holds it (30 Oct)
  const staleTok = admin;
  ok(/log in again/i.test(await refused(staleTok, 'listUsers', {})), 'a token is good for 30 days exactly: a year later it\'s "Please log in again", cache or no cache');
  admin = await loginApi('angad@linkmarketing.org.uk');
  await post('/dev/run', { fn: 'dailyMaintenance' });
  ok((await getJson('/dev/sheet?name=Candidates')).length === 1, 'records older than 6 months deleted automatically');
  const avKept = await getJson('/dev/sheet?name=Availability');
  ok(avKept.length >= 3 && avKept.some(r => r.includes('Mira Manual')) && (await getJson('/dev/sheet?name=StarterPhotos')).length >= 3,
    'new starters\' availability is kept for good (Angad, 27 Oct): every week\'s starters, numbers, notes and photos still there a year on');
  ok(!(await getJson('/dev/sheet?name=Log')).slice(1).some(r => /2026/.test(String(r[0]))), 'Log entries older than 6 months deleted too, including ones whose times the Sheet turned into dates');

  // ── 11. Moving to Supabase: Google's email relay, handover and switch (Google only; switched off on Supabase) ──
  const relay = (action, extra) => post('/api', Object.assign({ action }, extra || {}));
  ok((await relay('relayInfo')).ok === false && (await relay('relayInfo', { secret: 'guess' })).error === 'Not allowed', 'relay: refused without the secret');
  const RS = 'relay-test-secret-0123456789abcdefghij';  // the test key; Code.gs only ever holds its SHA-256
  await post('/dev/props', { RELAY_SECRET_SHA256: require('crypto').createHash('sha256').update(RS).digest('hex') });
  ok((await relay('relayInfo', { secret: RS.slice(0, -1) + 'X' })).error === 'Not allowed', 'relay: a wrong key is refused');
  if (process.env.JL_BACKEND === 'pg') {
    ok((await relay('relayInfo', { secret: RS })).error === 'Not allowed', 'relay: switched off on the Supabase back end, even with the key');
  } else {
    const ri = await relay('relayInfo', { secret: RS, withKeys: true });
    ok(ri.ok && ri.data.owner === 'angad@linkmarketing.org.uk' && ri.data.timers.includes('keepWarm') && !ri.data.frozen && !ri.data.movedTo && ri.data.onesignalKey === 'test-key',
      'relay: Google reports its owner, timers and switch state, and hands Vercel the phone-alert key (nobody copies it)');
    const mb = (await getJson('/dev/mail')).length;
    await relay('relayMail', { secret: RS, mail: { via: 'gmail', to: 'x@example.com', subject: 'Relayed', body: 'hi', opts: { from: 'jess@linkmarketing.org.uk', name: 'Jess Grace | Link Marketing' } } });
    const rm = (await getJson('/dev/mail')).slice(mb)[0];
    ok(rm && rm.to === 'x@example.com' && rm.via === 'gmail' && rm.from === 'jess@linkmarketing.org.uk', 'relay: Vercel\'s emails go out from Gmail, "send mail as" Jess / Rubal / Fiza as before');
    const ex = (await relay('relayExport', { secret: RS })).data;
    ok(ex.tabs.Candidates.headers.includes('full_name') && ex.tabs.Users.rows.length >= 4 && !('RELAY_SECRET_SHA256' in ex.props) && !('ONESIGNAL_API_KEY' in ex.props),
      'handover: every tab as text plus the settings, never the secret ones');
    await relay('relayFreeze', { secret: RS, on: true });
    const fr = await post('/api', { action: 'publicConfig' });
    ok(fr.ok === false && fr.retry === true, 'switch day: while the data is copied, saves wait ("Trying again…") and phones retry by themselves');
    await relay('relayFreeze', { secret: RS, on: false });
    ok((await post('/api', { action: 'publicConfig' })).ok === true, 'unfrozen: back to normal');
    ok((await relay('relaySwitch', { secret: RS, to: '' })).data.movedTo === '' &&
      JSON.parse((await post('/dev/eval', { js: 'JSON.stringify(ScriptApp.getProjectTriggers().map(t => t.fn))' })).out).includes('keepWarm'), 'undo the switch: Google\'s timers come back');

    // The JUSS Playbook fetches Satpal's weekly earnings summaries from this inbox (25 Oct): only his "… Earnings Summary … .xlsx"
    // files, newest first, a new one at a time; ones it already has come back as a name only.
    const sat = 'Satpal Singh <satpal@jussmarketing.co.uk>';
    const es = (we, d) => ({ name: `Hello Fresh Earnings Summary WE ${d} Juss.xlsx`, text: 'HF ' + we }), gc = (we, d) => ({ name: `Green Chef Earnings Summary WE ${d} Juss.xlsx`, text: 'GC ' + we });
    await post('/dev/eval', { js: 'globalThis.__inbox = ' + JSON.stringify([
      [{ id: 'm18', from: sat, date: '2026-10-21T14:38:11Z', subject: 'HF & GC ES WE 18.10.26 - JUSS', files: [es('18.10.26', '2026.10.18'), gc('18.10.26', '2026.10.18'), { name: 'Outlook-logo.png', text: 'png' }] },
        { id: 'r18', from: 'a.reply@example.org', date: '2026-10-23T10:29:08Z', subject: 'Re: HF & GC ES WE 18.10.26 - JUSS', files: [] }],
      [{ id: 'x1', from: 'someone@example.com', date: '2026-10-22T09:00:00Z', subject: 'Fwd: HF & GC ES WE 18.10.26 - JUSS', files: [es('fake', '2026.10.18')] }],
      [{ id: 'm11', from: sat, date: '2026-10-14T14:28:26Z', subject: 'HF & GC ES WE 11.10.26 - JUSS', files: [es('11.10.26', '2026.10.11'), gc('11.10.26', '2026.10.11')] }],
    ]) + '; "ok"' });
    const e1 = (await relay('relayEarnings', { secret: RS })).data.emails;
    const text = f => Buffer.from(f.data, 'base64').toString();
    ok(e1.map(e => e.id).join() === 'm18,m11' && e1[0].files.length === 2 && text(e1[0].files[0]) === 'HF 18.10.26' && text(e1[0].files[1]) === 'GC 18.10.26' && !e1[1].files &&
      e1[1].names.length === 2 && /from:satpal@jussmarketing\.co\.uk/.test(JSON.parse((await post('/dev/eval', { js: 'JSON.stringify(globalThis.__lastSearch)' })).out)),
      'JUSS earnings: only Satpal\'s emails, newest first, the HelloFresh + Green Chef summaries (not the logo, not a forward from someone else)');
    const e2 = (await relay('relayEarnings', { secret: RS, seen: ['m18'] })).data.emails;
    ok(!e2[0].files && e2[1].files && text(e2[1].files[0]) === 'HF 11.10.26', 'JUSS earnings: a week it already has comes back as names only, the next new one with its files');
    ok((await relay('relayEarnings', { secret: 'guess' })).error === 'Not allowed', 'JUSS earnings: refused without the key');
  }

  // ── Stress test, 28 Oct: what four reviewers found, each fixed ──
  {
    const ev = async js => JSON.parse((await post('/dev/eval', { js: 'JSON.stringify(' + js + ')' })).out);
    const src = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'JS.html'), 'utf8'), fnOf = re => src.match(re)[0];
    // Names with accents (they came out "GarcíA", "şTefan", "BartłOmiej")
    const cn = await ev("[cleanName('josé  garcía'), cleanName('ŞTEFAN bartłomiej'), cleanName(\"o'brien smith-jones\"), cleanName('hilaire (emmanuel) ebila')]");
    const firstOf = new Function(fnOf(/function firstOf\(name\) \{[^\n]*\}/) + '; return firstOf;')();
    ok(cn.join(' | ') === "José García | Ştefan Bartłomiej | O'Brien Smith-Jones | Hilaire (Emmanuel) Ebila" && firstOf('josé') === 'José' && firstOf('ŞTEFAN') === 'Ştefan',
      'names with accents keep their capitals: ' + cn.join(', '));
    // Someone checking in twice the same day on another mobile (a typo the first time), same email: counted once
    const t = await ev('todayStr()');
    const rp = await ev(`[findRepeat([{ id: 'x1', mobile: '07700900111', email: 'same@example.com', attended_date: '${t}', booker_name: 'Mo Aden' }], '07700900112', 'same@example.com', '${t}'),
      findRepeat([{ id: 'x1', mobile: '07700900111', email: 'same@example.com', attended_date: '${t}' }], '07700900111', 'same@example.com', '${t}')]`);
    ok(rp[0] && rp[0].ref === 'x1' && rp[1] === null, 'the same person twice today on another mobile (same email): flagged as a repeat, so they count once');
    // A presenter's Today "Non-qual" counts someone else's repeat too (not why)
    const rs = await ev(`[roomShape({ id: 'r1', full_name: 'Rita Repeat', attended_date: '${t}', in_room: 'TRUE', rag: 'G', over18: 'Yes', rtw: 'British or Irish citizen', repeat_of: 'x' }),
      roomShape({ id: 'r2', full_name: 'Nina Normal', attended_date: '${t}', in_room: 'TRUE', rag: 'G', over18: 'Yes', rtw: 'British or Irish citizen' })]`);
    const notCountingOf = new Function(['inRoom', 'noRating', 'counted', 'notCounting'].map(n => fnOf(new RegExp('function ' + n + '\\(c\\) \\{[^\\n]*\\}'))).join('\n') + '; return notCounting;')();
    ok(rs[0].not_counting === true && !rs[0].repeat_info && !rs[0].pay_reason && !rs[1].not_counting && notCountingOf(rs[0]) && !notCountingOf(rs[1]),
      'a presenter\'s view says that someone else\'s repeat doesn\'t count (not why), so their Today Non-qual matches the admins\'');
    // Came at the weekend: due the coming Friday (they were LATE before they arrived)
    const dl = await ev("[outcomeDeadline('2026-10-23'), outcomeDeadline('2026-10-24'), outcomeDeadline('2026-10-25'), outcomeDeadline('2026-10-26')]");
    ok(dl.join() === '2026-10-23 18:00,2026-10-30 18:00,2026-10-30 18:00,2026-10-30 18:00', 'a Saturday or Sunday check-in is due the coming Friday: ' + dl.join(', '));
    // The 12-week trim keeps what the figures stand on: a visa expired is still a non-qualifier, a walk out still a walk out
    const tr = await ev(`(() => {
      appendRow('Candidates', { id: 'trv1', created_at: '2027-06-01 10:00:00', attended_date: '2027-06-01', week_ending: '2027-06-06', full_name: 'Vee Expired', mobile: '07700900401', email: 'v@example.com',
        over18: 'Yes', rtw: 'Graduate visa (PSW)', visa_expiry: '2027-05-30', in_room: 'TRUE', rag: 'G', notes: 'note' });
      appendRow('Candidates', { id: 'trw1', created_at: '2027-06-01 10:00:00', attended_date: '2027-06-01', week_ending: '2027-06-06', full_name: 'Wally Out', mobile: '07700900402', email: 'w@example.com',
        over18: 'Yes', rtw: 'British or Irish citizen', in_room: 'TRUE', rag: 'W', notes: 'left early' });
      delete MEMO.Candidates; trimOldDetails('2027-06-15'); delete MEMO.Candidates;
      const v = getC('trv1'), w = getC('trw1'), out = [nonQualifier(v), walkedOut(w), !!v.notes || !!w.notes];
      [v, w].forEach(c => { sheet('Candidates').deleteRow(rowOfId('Candidates', c.id)); delete MEMO.Candidates; });
      return out;
    })()`);
    ok(/^Visa expired/.test(tr[0]) && tr[1] === true && tr[2] === false, 'the 12-week trim wipes their notes but keeps a visa expired a non-qualifier and a walk out a walk out: past weeks and pay never change');
    // The admin's decision note: on them (trimmed at 12 weeks), not in the Log (kept 6 months)
    const ad = await ev(`(() => {
      const a = usersAll().filter(u => u.email === 'angad@linkmarketing.org.uk')[0];
      appendRow('Candidates', { id: 'adn1', created_at: nowStr(), attended_date: todayStr(), week_ending: weekEnding(todayStr()), full_name: 'Dee Cision', mobile: '07700900403', email: 'd@example.com',
        over18: 'Yes', rtw: 'British or Irish citizen', in_room: 'TRUE', rag: 'R', booker_id: a.id, booker_name: a.name, company: 'LINK', outcome: 'Academy booked', academy_date: addDays(todayStr(), 7), admin_status: 'pending' });
      delete MEMO.Candidates;
      adminDecision({ id: 'adn1', decision: 'approved', note: 'spent conviction, fine' }, a);
      const l = readTable('Log').filter(x => x.candidate_id === 'adn1' && /^admin_/.test(x.action)).map(x => x.detail), note = getC('adn1').admin_note;
      sheet('Candidates').deleteRow(rowOfId('Candidates', 'adn1')); delete MEMO.Candidates;
      return [l, note];
    })()`);
    ok(ad[0].join() === 'with a note' && ad[1] === 'spent conviction, fine', 'an admin\'s decision note stays on the candidate (trimmed at 12 weeks), and the Log just says "with a note"');
    // Rebooked after "didn't continue": their new Day 1 starts clean (it said they'd left again)
    const rb = await ev(`(() => {
      const a = usersAll().filter(u => u.email === 'angad@linkmarketing.org.uk')[0];
      appendRow('Candidates', { id: 'dlc1', created_at: nowStr(), attended_date: addDays(todayStr(), -14), week_ending: weekEnding(addDays(todayStr(), -14)), full_name: 'Dee Left', mobile: '07700900404', email: 'dl@example.com',
        over18: 'Yes', rtw: 'British or Irish citizen', in_room: 'TRUE', rag: 'G', booker_id: a.id, booker_name: a.name, company: 'LINK', outcome: 'Academy booked', academy_date: addDays(todayStr(), -7),
        day1_status: 'arrived', day1_left_at: nowStr(), day1_left_by: 'Jess Grace' });
      delete MEMO.Candidates;
      const c = saveOutcome({ id: 'dlc1', outcome: 'Academy booked', academy_date: addDays(todayStr(), 7), outcome_notes: 'second go' }, a);
      sheet('Candidates').deleteRow(rowOfId('Candidates', 'dlc1')); delete MEMO.Candidates;
      return [c.day1_status, c.day1_left_at, c.day1_left_by];
    })()`);
    ok(rb.join('|') === '||', 'rebooked after "didn\'t continue": the new Day 1 starts clean (not marked as left again)');
    // A check-in that waited for signal and got through the next day: the day they came
    // (made → sent by the phone's own clock: a phone set to 2020 still lands today)
    const yd = await ev('addDays(todayStr(), -1)'), late = await ci({ full_name: 'Sig Nal', mobile: '07700900405', email: 'signal@example.com', booker_id: mo.id, made: 1e12, sent: 1e12 + 26 * 3600000 });
    const lateC = await api(admin, 'getCandidate', { id: late.id }), far = await ci({ full_name: 'Far Back', mobile: '07700900406', email: 'far@example.com', booker_id: mo.id, made: Date.UTC(2020, 0, 1), sent: Date.UTC(2020, 0, 1) + 60000 });
    const farC = await api(admin, 'getCandidate', { id: far.id });
    await post('/dev/eval', { js: `['${late.id}', '${far.id}'].forEach(id => { sheet('Candidates').deleteRow(rowOfId('Candidates', id)); delete MEMO.Candidates; }); 'ok'` });
    ok(lateC.attended_date === yd && lateC.week_ending === await ev(`weekEnding('${yd}')`) && farC.attended_date === t,
      'a check-in kept on the phone with no signal and sent the next day counts on the day they came (' + yd + '); one from long ago counts today');
    // Notes saved from an open page don't wipe a rating given meanwhile (the app sends only what changed)
    const nr = await ev(`(() => {
      const a = usersAll().filter(u => u.email === 'angad@linkmarketing.org.uk')[0];
      appendRow('Candidates', { id: 'nrt1', created_at: nowStr(), attended_date: todayStr(), week_ending: weekEnding(todayStr()), full_name: 'Rae Ting', mobile: '07700900407', email: 'r@example.com',
        over18: 'Yes', rtw: 'British or Irish citizen', in_room: 'TRUE', rag: 'G', stars: '4' });
      delete MEMO.Candidates;
      const c = saveNotes({ id: 'nrt1', only: ['tags', 'notes'], rag: '', stars: 0, tags: ['Great energy'], notes: 'Typed while someone rated them' }, a);
      sheet('Candidates').deleteRow(rowOfId('Candidates', 'nrt1')); delete MEMO.Candidates;
      return [c.rag, c.stars, c.in_room, c.notes];
    })()`);
    ok(nr.join('|') === 'G|4|TRUE|Typed while someone rated them', 'notes saved from a page opened before someone rated them keep the rating and "in the room"');
    // Week top 5's shout-out: only someone on 2 or more (anyone on 1 isn't on the bulletin)
    const bw = new Function(fnOf(/const TAGLINE = [^\n]*/) + '\n' + fnOf(/const TAGLINE_FRI = [^\n]*/) + '\n' + fnOf(/function joinAnd\(a\) \{[^\n]*\}/) + '\n' +
      fnOf(/function bulletinWording\(n\) \{[\s\S]*?\n\}/) + '; return bulletinWording;')();
    const quiet = bw({ weekday: 5, target: 5, week: [{ name: 'Hasini', n: 1 }, { name: 'Ramis', n: 1 }], bars2w: [] }).msgs[1], busy = bw({ weekday: 5, target: 5, week: [{ name: 'Hasini', n: 3 }, { name: 'Ramis', n: 1 }], bars2w: [] }).msgs[1];
    ok(quiet === 'Big shout out to everyone booking this week!!' && busy === 'Big shout out to {Hasini} leading the way with {3} this week!!',
      'Week top 5\'s shout-out never names someone on 1: "' + quiet + '" / "' + busy + '"');
    // The office isn't on the bulletins (Angad, 19 + 20 Nov): admins, OFFICE_BOOKERS and Megan (Hyrre's AI caller, "Office" on the
    // posters from 28 Oct until then) are neither named nor counted. And the midweek is Monday, Tuesday and Wednesday only.
    const bn = new Function('S', [/function D\(ymd\) \{[^\n]*\}/, /function addDays\(ymd, n\) \{[^\n]*\}/, /function weekEndingOf\(ymd\) \{[^\n]*\}/, /function isBar\(c\) \{[^\n]*\}/, /function inRoom\(c\) \{[^\n]*\}/,
      /function counted\(c\) \{[^\n]*\}/, /function notCounting\(c\) \{[^\n]*\}/, /const HYRRE_BOOKER_ID = [^\n]*/, /function officeAppt\(c\) \{[^\n]*\}/, /function bulletinNotOffice\(c\) \{[^\n]*\}/, /const TAGLINE = [^\n]*/, /function joinAnd\(a\) \{[^\n]*\}/,
      /function bulletinNumbers\(items, day, prevItems\) \{[\s\S]*?\n\}/, /function midweekWording\(n\) \{[\s\S]*?\n\}/].map(fnOf).join('\n') + '; return { numbers: bulletinNumbers, wording: midweekWording };')({ users: [], me: { payTarget: 5 } });
    const appts = (day, booker, n, extra) => Array.from({ length: n }, () => Object.assign({ in_room: true, attended_date: day, booker_name: booker, booker_id: booker.toLowerCase().replace(/\W/g, '') }, extra || {}));
    const wkB = [].concat(appts('2026-11-16', 'Hasini Perera', 2), appts('2026-11-17', 'Hasini Perera', 2), appts('2026-11-18', 'Hasini Perera', 1), appts('2026-11-19', 'Hasini Perera', 1),  // 5 by Wednesday, 6 in the week
      appts('2026-11-16', 'Nathan Mcgrath', 2), appts('2026-11-18', 'Nathan Mcgrath', 2), appts('2026-11-20', 'Nathan Mcgrath', 3),  // 4 by Wednesday, 7 in the week
      appts('2026-11-19', 'Ramis Ali', 4),  // Thursday only: in the week, not the midweek
      // the office: Megan 3 + a walk out (4 attended), a repeat (a non-qualifier) and one not rated on Monday; an admin's 4; Christie's 2
      appts('2026-11-16', 'Megan Hyrre', 3, { booker_id: 'hyrremegan' }), appts('2026-11-16', 'Megan Hyrre', 1, { booker_id: 'hyrremegan', rag: 'W' }), appts('2026-11-16', 'Megan Hyrre', 1, { booker_id: 'hyrremegan', pay_reason: 'Repeat' }),
      appts('2026-11-16', 'Megan Hyrre', 1, { booker_id: 'hyrremegan', in_room: false }), appts('2026-11-17', 'Jess Admin', 4, { office: true }), appts('2026-11-18', 'Christie Zammit', 2, { office: true }),
      appts('2026-11-16', 'Zara Khan', 1, { pay_reason: 'Under 18' }), appts('2026-11-18', 'Tia Lee', 1), appts('2026-11-16', 'Tia Lee', 1, { rag: 'W' }), appts('2026-11-16', '', 1, { booker_id: '' }));
    const bN = bn.numbers(wkB, '2026-11-16'), rowsTxt = l => l.map(r => r.name + ' ' + r.n).join(', '), bW = bn.wording(bN).msgs, offIs = (o, a, q) => o.attended === a && o.nonQual === q;
    ok(rowsTxt(bN.today) === 'Hasini 2, Nathan 2, Tia 1' && bN.attended === 6 && bN.nonQual === 1 && bN.walkOuts === 1 && bN.unrated === 0 && bN.noBooker === 1 && offIs(bN.office, 4, 1) &&
      rowsTxt(bN.week) === 'Nathan 7, Hasini 6, Ramis 4, Tia 2' && bN.weekAttended === 20 && offIs(bN.weekOffice, 10, 1),
      'the office isn\'t on a bulletin at all, Megan included: Monday "' + rowsTxt(bN.today) + '" with ' + bN.attended + ' attended, ' + bN.nonQual + ' non-qualifier, ' + bN.walkOuts + ' walk out, nobody "not rated" (the office\'s ' + bN.office.attended +
      ' attended, its non-qualifier, its walk out and its unrated one are left off); the week "' + rowsTxt(bN.week) + '" with ' + bN.weekAttended + ' attended (the office\'s ' + bN.weekOffice.attended + ' left off)');
    ok(rowsTxt(bN.mid) === 'Hasini 5, Nathan 4, Tia 2' && bN.midAttended === 12 && offIs(bN.midOffice, 10, 1) &&
      bW[0] === 'Already qualified for the weekly recruitment incentive: {Hasini}!! {Nathan} just {1} away!' && bW[1] === 'Big shout out to {Hasini} leading the way with {5} so far this week!!' && /^Two days left to hit \{5\}!/.test(bW[2]),
      'the midweek is Monday to Wednesday only: "' + rowsTxt(bN.mid) + '" of ' + bN.midAttended + ' attended (Thursday\'s and Friday\'s aren\'t in it, nor the office\'s ' + bN.midOffice.attended + '); "' + bW[0] + '" / "' + bW[1] + '"');
    // The bell sheets: the same person typed a little differently is the same person
    const bk = await ev("[bellKey('HILAIRE (EMMANUEL) EBILA'), bellKey('Hilaire Ebila'), bellKey('Jasraj Bhuller-Singh'), bellKey('JOSÉ  GARCÍA')]");
    ok(bk.join() === 'HILAIRE EBILA,HILAIRE EBILA,JASRAJ SINGH,JOSE GARCIA', 'bell sheets match a name however it was typed: ' + bk.join(', '));
    // The 30 Oct audit's rules
    const nn = await ev("[nameNear('Sitar Iqbal', 'Sitara Iqbal'), nameNear('Beni Bofoya', 'BENIE BOFOYA'), nameNear('Larry Oguabia Oguabia', 'Larry Oguabia'), nameNear('Priya Patel', 'Priyanka Patel'), nameNear('Sam Jones', 'Sam Smith'), nameNear('Sitara', 'Sitara Iqbal')]");
    ok(nn.join() === 'true,true,true,false,false,false', 'a booking and a check-in are the same person when the surname matches and the first name is a letter or two out (Sitar / Sitara), never Priya / Priyanka: ' + nn.join());
    ok((await ev("onboardable({ outcome: 'Academy booked', academy_date: '2026-11-09', admin_status: '', day1_status: 'dropped' })")) === false &&
      (await ev("onboardable({ outcome: 'Academy booked', academy_date: '2026-11-09', admin_status: '' })")) === true, 'dropped out: no welcome email, no onboarding (Angad: "left out of counts and onboarding")');
    const jsSrc2 = fs.readFileSync(require('path').join(__dirname, '..', 'src', 'JS.html'), 'utf8');
    ok(/outcome_late: c\.outcome_at \? c\.outcome_late :/.test(jsSrc2) && jsSrc2.match(/const offerReady = [^\n]*/g).every(l => /day1_status !== 'dropped'/.test(l)),
      'the phone\'s copy keeps an on-time outcome on time when it\'s changed later, and a dropped-out starter gets no onboard card');
    ok(/\[data-remind\]'\)\.forEach\(a => \{ a\.onclick = /.test(jsSrc2), 'Mine\'s Remind is wired once per row (a refresh keeps the rows, so a stacked listener logged one tap five times)');
  }

  await browser.close();
  require('./watch').report(pageErrors);
  console.log('\nALL CHECKS PASSED');
  process.exit(0);
})().catch(e => { console.error('\nFAILED:', e); process.exit(1); });
