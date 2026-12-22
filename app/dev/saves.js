// A change is never lost without a word, and a Decline tapped by mistake can be undone (22 Dec 2026). Angad, with screenshots of a
// candidate he'd declined at the "⛔ Admin check" by mistake: "I've changed someone by mistake… It's not changing on the app", then
// "there's another person as well. I changed their status today. It's not changing on the app." The Decline (straight to the server)
// was in the Log; nothing he changed after it was: outcome changes go through the phone's queue, and nothing said they hadn't gone.
// Both back ends. Usage: node app/build.js && node app/dev/saves.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8803, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const SHOTS = process.argv[2] || './shots-saves';
fs.mkdirSync(SHOTS, { recursive: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

const server = spawn(process.execPath, [path.join(__dirname, 'server.js'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
const ready = new Promise(r => server.stdout.on('data', d => { if (/dev server/.test(String(d))) r(); }));
process.on('exit', () => server.kill());

const post = (p, b) => fetch(BASE + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const getJson = p => fetch(BASE + p).then(r => r.json());
const call = (token, action, payload) => post('/api', Object.assign({ action, token }, payload || {}));
async function api(token, action, payload) { const r = await call(token, action, payload); if (!r.ok) throw new Error(r.error); return r.data; }
const ev = async js => (await post('/dev/eval', { js })).out;
async function loginApi(email) {
  await api('', 'requestCode', { email });
  const m = (await getJson('/dev/mail')).filter(x => x.to === email && /login code/.test(x.subject)).pop();
  return (await api('', 'verifyCode', { email, code: m.subject.match(/(\d{6})/)[1] })).token;
}
let CLOCK_OFF = 0;
const setTime = async iso => { CLOCK_OFF = new Date(iso).getTime() - Date.now(); return post('/dev/time', { iso }); };
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ✓ ' + msg); };
const row = async id => JSON.parse(await ev("JSON.stringify(readTable('Candidates').find(x => x.id === '" + id + "'))"));
const logOf = async (action, id) => JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.action === '" + action + "'" + (id ? " && l.candidate_id === '" + id + "'" : '') + ").map(l => l.detail))"));
const until = async (fn, ms) => { const end = Date.now() + (ms || 10000); for (;;) { const v = await fn(); if (v || Date.now() > end) return v; await new Promise(r => setTimeout(r, 250)); } };

(async () => {
  await ready;
  console.log('setup (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await setTime('2026-12-22T10:10:00+00:00');
  // Whoever the server's first admin is: no address is written here
  const admin = await loginApi(await ev('usersAll().filter(u => isAdmin(u) && u.email && truthy(u.active))[0].email'));
  await api(admin, 'saveUser', { user: { name: 'Nina Booker', email: 'nina@example.com', company: 'JUSS', roles: ['booker'], active: true } });
  const nina = (await api(admin, 'listUsers')).users.find(u => u.name === 'Nina Booker'), ninaTok = await loginApi('nina@example.com');
  let seq = 0;
  // In, rated Green, evaluation in with the "⛔ Admin check" answer (set here: never written anywhere else)
  const come = async (name, booker) => {
    seq++;
    await api('', 'checkin', { form: { full_name: name + ' Check', mobile: '07700900' + (300 + seq), email: name.toLowerCase() + '@example.com', over18: 'Yes', rtw: 'British or Irish citizen', privacy_ok: true, source: 'Indeed', booker_id: booker ? booker.id : '', booker_typed: booker ? booker.name : '' } });
    return ev("(() => { const c = readTable('Candidates').find(x => x.full_name === '" + name + " Check'); c.in_room = 'TRUE'; c.rag = 'G'; c.stars = '5'; c.eval_at = nowStr(); c.q13_unspent = 'Yes'; writeRow('Candidates', c); delete MEMO.Candidates; return c.id; })()");
  };

  console.log('a Decline tapped by mistake, before anyone had called them');
  const amy = await come('Amy', null);
  await setTime('2026-12-22T11:20:00+00:00');
  let c = await api(admin, 'adminDecision', { id: amy, decision: 'rejected', note: '' });
  ok(c.outcome === 'Not suitable' && c.admin_status === 'rejected' && !c.admin_check, 'Decline: Not suitable, and the Approve / Decline box goes (as before)');
  c = await api(admin, 'adminUndo', { id: amy });
  let r = await row(amy);
  ok(c.outcome === '' && c.admin_status === '' && c.admin_check === 'TRUE' && r.outcome_at === '' && r.outcome_by === '' && !r.outcome_log && !r.admin_by && !r.admin_at,
    '↩️ Undo: back to exactly how it was (no outcome, nothing in the call log, the admin check waiting again)');
  ok((await logOf('admin_undone', amy)).join() === 'decline undone', 'the Log says "admin_undone · decline undone", and nothing about the answer');
  r = await call(admin, 'adminUndo', { id: amy });
  ok(!r.ok && /logged since the decline/.test(r.error), 'nothing to undo any more: refused ("' + r.error + '")');
  await setTime('2026-12-22T14:00:00+00:00');
  c = await api(admin, 'saveOutcome', { id: amy, outcome: 'Academy booked', academy_date: '2026-12-29', outcome_notes: '' });
  r = await row(amy);
  ok(c.outcome === 'Academy booked' && c.admin_status === 'approved' && JSON.parse(r.outcome_log).length === 1 && JSON.parse(r.outcome_log)[0].at === '2026-12-22 14:00',
    'then booked by an admin: approved, and the call log starts with that call (the decline never counts as their first outcome)');

  console.log('a booking the Decline rejected waits for an admin again');
  await setTime('2026-12-22T10:30:00+00:00');
  const bea = await come('Bea', nina);
  c = await api(ninaTok, 'saveOutcome', { id: bea, outcome: 'Academy booked', academy_date: '2026-12-29', outcome_notes: 'keen' });
  ok(c.admin_status === 'pending', 'their booker books Day 1: it waits for an admin');
  await setTime('2026-12-22T11:00:00+00:00');
  c = await api(admin, 'adminDecision', { id: bea, decision: 'rejected', note: '' });
  ok(c.outcome === 'Not suitable' && c.academy_date === '', 'Reject: Not suitable, Day 1 date gone');
  c = await api(admin, 'adminUndo', { id: bea });
  r = await row(bea);
  ok(c.outcome === 'Academy booked' && c.academy_date === '2026-12-29' && c.admin_status === 'pending' && r.outcome_by === 'Nina Booker' && JSON.parse(r.outcome_log).length === 1,
    '↩️ Undo: Academy booked for Tue 29 Dec again, still Nina\'s, waiting for an admin');
  r = await call(ninaTok, 'adminUndo', { id: bea });
  ok(!r.ok && /Admin only/.test(r.error), 'a booker can\'t undo an admin\'s decision');

  console.log('something logged since: update the outcome instead');
  const cal = await come('Cal', null);
  await api(admin, 'adminDecision', { id: cal, decision: 'rejected', note: '' });
  await api(admin, 'saveOutcome', { id: cal, outcome: 'Not suitable', outcome_notes: 'spoke to them' });
  r = await call(admin, 'adminUndo', { id: cal });
  ok(!r.ok && (await row(cal)).outcome === 'Not suitable', 'a call logged after the decline: refused, nothing changed');

  console.log('the phone: ↩️ Undo the decline on their page');
  await setTime('2026-12-22T11:30:00+00:00');
  const dee = await come('Dee', null);
  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);
  const ctx = await browser.newContext(PHONE);
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, admin);
  const p = await ctx.newPage();
  p.on('dialog', d => d.accept());
  await p.goto(APP + '?c=' + dee); await p.waitForSelector('#reject');
  await p.click('#reject');
  await p.waitForSelector('#undodec');
  ok(/a mistake\? ↩️ Undo it under Admin/.test(await p.textContent('#toast')), 'Decline\'s toast says it can be undone ("' + (await p.textContent('#toast')) + '")');
  ok(/Declined by .+, so they're Not suitable\. Tapped Decline by mistake\?/.test(await p.textContent('.card:has(#undodec)')), 'under Admin: "Declined by … so they\'re Not suitable. Tapped Decline by mistake?" and ↩️ Undo the decline');
  await p.locator('#undodec').scrollIntoViewIfNeeded();
  await p.screenshot({ path: path.join(SHOTS, 'saves-undo.png') });
  await p.click('#undodec');
  await p.waitForSelector('#approve');
  r = await row(dee);
  ok(r.outcome === '' && r.admin_status === '' && /Decline undone ✓ Approve or Decline again/.test(await p.textContent('#toast')), 'one tap: undone on the server, Approve / Decline are back, "Decline undone ✓ Approve or Decline again"');

  console.log('a phone whose storage is full still sends');
  await p.evaluate(() => { const real = Storage.prototype.setItem; window.__realSet = real; Storage.prototype.setItem = function () { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }; });
  await p.click('[data-name="outcome"] [data-v="No answer"]');
  await p.click('#saveout');
  ok(await until(async () => (await row(dee)).outcome === 'No answer'), 'Save outcome with the phone\'s storage refusing everything: it still reaches the server (it waited in memory)');
  ok(await p.evaluate(() => !document.querySelector('[data-pc="unsent"]')), 'and no "not sent" bar: it went');
  await p.evaluate(() => { Storage.prototype.setItem = window.__realSet; });

  console.log('a send that never answers is tried again, and a change that won\'t go says so');
  let held = null, block = false;
  await p.route('**/api', route => {
    let a = ''; try { a = JSON.parse(route.request().postData() || '{}').action; } catch (e) { /* not ours */ }
    if (a !== 'saveOutcome') return route.continue();
    if (!held) { held = route; return; }  // the first one never answers
    if (block) return route.abort('internetdisconnected');
    return route.continue();
  });
  await p.click('[data-name="outcome"] [data-v="Declined"]');
  await p.click('#saveout');
  await until(() => held, 5000);
  await new Promise(r => setTimeout(r, 1500));
  ok(held && (await row(dee)).outcome === 'No answer', 'the send hangs: nothing reached the server yet');
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF + 3 * 60000));
  ok(await until(async () => (await row(dee)).outcome === 'Declined', 15000), 'three minutes on, the phone gives up on it and sends it again: it arrives');
  ok(await until(async () => (await logOf('outbox_stuck')).some(d => /^1 waiting · saveOutcome · [23] min$/.test(d))), 'and the office is told once: the Log says "outbox_stuck · 1 waiting · saveOutcome · 3 min"');
  await held.abort('failed').catch(() => {});
  ok(await until(() => p.evaluate(() => !document.querySelector('[data-pc="unsent"]') && !JSON.parse(localStorage.getItem('lr_outbox') || '[]').length)), 'its late answer changes nothing: the queue is empty, no bar');

  block = true;
  await p.click('[data-name="outcome"] [data-v="Not suitable"]');
  await p.click('#saveout');
  await new Promise(r => setTimeout(r, 1500));
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF + 6 * 60000));
  await p.waitForSelector('[data-pc="unsent"]', { timeout: 15000 });
  const bar = await p.textContent('[data-pc="unsent"]');
  ok(/1 change not sent yet\. No connection — check your signal and try again\. They're kept on this phone until they go\./.test(bar) && /Send now/.test(bar), 'still not gone after a minute with signal: the bar says so, with Send now ("' + bar.replace(/\s+/g, ' ').trim() + '")');
  await p.screenshot({ path: path.join(SHOTS, 'saves-unsent.png') });
  ok((await row(dee)).outcome === 'Declined', 'and the server still has the last one that went');
  block = false;
  await p.click('#sendnow');
  ok(await until(async () => (await row(dee)).outcome === 'Not suitable'), 'Send now: it goes');
  ok(await until(() => p.evaluate(() => !document.querySelector('[data-pc="unsent"]'))), 'and the bar goes');

  console.log('the report itself');
  r = await call(admin, 'outboxStuck', { n: 2, act: 'saveOutcome', mins: 7, why: 'No connection — for sam@example.com 0123456789', store: 'memory' });
  const said = (await logOf('outbox_stuck')).pop();
  ok(r.ok && said === '2 waiting · saveOutcome · 7 min · No connection for … … · phone storage full', 'its words are cleaned (no address, no number), and a full phone says so ("' + said + '")');
  r = await call(admin, 'outboxStuck', { n: 1, act: '<script>', mins: 1 });
  ok(!r.ok, 'only a change\'s name is taken');

  await browser.close();
  require('./watch').report(pageErrors);
  console.log('\nsaves: ' + passed + ' checks passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
