// Booking a presentation straight after the call (Angad, 23 Oct): Jess, Rubal and Angad book applicants, the app writes the
// confirmation / reminder / "sorry we missed you", the 18:00 and 10:30 alerts go to whoever booked them, check-in finds the
// booking by mobile, and admins see the show-up rate. Rules on the server, then the screens on a phone.
// Usage: node app/build.js && node app/dev/book.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8790, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const PUBLIC = require('../site.json').url;  // where the app lives (the links in messages point there)
const SHOTS = process.argv[2] || './shots-book';
fs.mkdirSync(SHOTS, { recursive: true });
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
async function loginApi(email) {
  await api('', 'requestCode', { email });
  const m = (await getJson('/dev/mail')).filter(x => x.to === email && /login code/.test(x.subject)).pop();
  return (await api('', 'verifyCode', { email, code: m.subject.match(/(\d{6})/)[1] })).token;
}
let CLOCK_OFF = 0;
const CONTEXTS = [];
const setTime = async iso => {
  CLOCK_OFF = new Date(iso).getTime() - Date.now();
  await Promise.all(CONTEXTS.map(c => c.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)).catch(() => {})));
  return post('/dev/time', { iso });
};
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ✓ ' + msg); };
const shot = async (page, name, full) => { await page.waitForTimeout(300); return page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: !!full }); };
const pushesSince = async n => (await getJson('/dev/pushes')).slice(n);
const to = (list, id) => list.filter(p => p.body.include_aliases.external_id.includes(id));
const textOf = href => decodeURIComponent(href.split(/[?&]text=|[?&]body=/)[1]);

// The approved wording (Angad, 23 Oct): the thank-you's style, no hearts, signed by whoever sends it, JUSS Marketing Ltd
const CONFIRM_SAM = 'Hey Sam! 👋\n\nGreat speaking with you! You’re *booked in* to *meet the team* 🎉\n\n' +
  '📅 *Tuesday 27th October · 10:00 AM*\n⏱️ Approximately 60–90 minutes\n\n' +
  '📍 *Where*\nJUSS Marketing, 2nd Floor East\nAutomotive House, Grays Place, Slough SL2 5AF\n🗺️ https://maps.app.goo.gl/zeP4MjS2hMJzB9V9A\n' +
  '🚗 Parking right outside the main entrance\n🚆 By train? Exit Slough station from *platform 5*\n\n' +
  '👔 *Dress code:* office wear / smart casual\n📄 *Documents:* none needed yet 🙌\n\n👇 Tap *CONFIRM* to lock in your spot ✅\n{LINK}\n\n' +
  'Questions before then? Just message me here 💬\n\nKind regards,\n*Jess Grace*\nIn association with *JUSS Marketing Ltd*';

(async () => {
  await ready;
  console.log('setup (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });
  await setTime('2026-10-26T13:00:00+00:00');  // Monday 26 Oct, 13:00 London (GMT from 25 Oct)
  const angad = await loginApi('angad@linkmarketing.org.uk'), jess = await loginApi('jess@linkmarketing.org.uk');
  const rubal = await loginApi('rubal@jussmarketing.co.uk'), satpal = await loginApi('satpal@jussmarketing.co.uk');
  const users = (await api(angad, 'listUsers')).users, idOf = re => users.find(u => re.test(u.email)).id;
  const angadId = idOf(/angad/), jessId = idOf(/jess/), rubalId = idOf(/rubal/);
  const mk = (name, email, company, roles) => api(angad, 'saveUser', { user: { name, email, company, roles, active: true } });
  await mk('Fiza Iqbal', 'fiza@example.com', 'LINK', ['booker']);
  await mk('Nathan Smith', 'nathan@example.com', 'LINK', ['presenter']);
  const fiza = await loginApi('fiza@example.com'), nathan = await loginApi('nathan@example.com');

  console.log('booking (server rules)');
  const me = await api(jess, 'me');
  ok(JSON.stringify(me.bookTeam.map(t => t.name).sort()) === '["Angad Oshan","Jess Grace","Rubal Oshan"]' && me.book.time === '10:00' && me.book.co === 'JUSS',
    'the booking team is Jess, Rubal and Angad; presentations at 10:00; everyone booked is JUSS\'s');
  const sam = await api(jess, 'saveBooking', { booking: { first_name: 'sam', last_name: 'carter', mobile: '07700 900123', slot_date: '2026-10-27', source: 'Teamtailor', notes: 'Driving in, has done sales before' } });
  ok(sam.first_name === 'Sam' && sam.last_name === 'Carter' && sam.mobile === '07700900123' && sam.status === 'booked' && sam.company === 'JUSS' &&
    sam.booked_by === 'Jess Grace' && sam.slot_time === '10:00' && !sam._row, 'Jess books Sam Carter for Tue 27 Oct (name tidied, mobile cleaned, JUSS, 10:00)');
  // Bookers and presenters book their own since 17 Dec (their section is further down); an admin who isn't on the booking team doesn't
  const se = await refused(satpal, 'saveBooking', { booking: { first_name: 'X', mobile: '07700900999', slot_date: '2026-10-27' } });
  ok(se === 'Presentations are booked by Angad, Jess or Rubal.', 'Satpal (an admin, not on the booking team: he looks, below) can\'t book: "' + se + '"');
  ok(/^Already booked for Tuesday 27th October \(by Jess\)/.test(await refused(rubal, 'saveBooking', { booking: { first_name: 'Sam', mobile: '+44 7700 900123', slot_date: '2026-10-28' } })),
    'the same mobile can\'t be booked twice (+44 counts as 07): "Already booked for Tuesday 27th October (by Jess)…"');
  ok(await refused(jess, 'saveBooking', { booking: { first_name: 'A', mobile: '07700900111', slot_date: '2026-10-31' } }) === 'Presentations are Monday to Friday.' &&
    await refused(jess, 'saveBooking', { booking: { first_name: 'A', mobile: '07700900111', slot_date: '2026-10-23' } }) === 'Pick the day of their presentation.' &&
    await refused(jess, 'saveBooking', { booking: { first_name: 'A', mobile: '0123', slot_date: '2026-10-27' } }) === 'Add a valid UK mobile (07…).' &&
    await refused(jess, 'saveBooking', { booking: { first_name: ' ', mobile: '07700900111', slot_date: '2026-10-27' } }) === 'Add their first name.',
    'a weekend, a day gone, a bad mobile or no name are refused in plain words');
  const ollie = await api(angad, 'saveBooking', { booking: { first_name: 'Ollie', last_name: 'Grant', mobile: '07700900124', slot_date: '2026-10-27', source: 'Indeed' } });
  const ruby = await api(jess, 'saveBooking', { booking: { first_name: 'Ruby', last_name: 'Khan', mobile: '07700900125', slot_date: '2026-10-27', source: 'Referral' } });
  const jb = await api(jess, 'bundle', {}), fb = await api(fiza, 'bundle', {});
  ok(jb.bookings.length === 3 && jb.bookings.every(b => !b._row) && fb.bookings.length === 0,
    'the week\'s bundle carries everyone\'s bookings for the booking team; Fiza (a booker) gets only her own (none yet)');
  // Angad, 17 Dec 2026: "Angad, Rubal, Jess, and Satpal, these 4 people should be able to see Hyrre and Indeed appointments status on their
  // logins. Just put that as a rule." Three are on the booking team. Satpal isn't: he's sent what they're sent, to look at, and can't change it
  const satBun = await api(satpal, 'bundle', {}), meS0 = await api(satpal, 'me'), meJ0 = await api(jess, 'me'), meF0 = await api(fiza, 'me');
  ok(meS0.bookView === true && !meJ0.bookView && !meF0.bookView && !meS0.bookOwn && !meS0.bookTeam.some(t => t.name === 'Satpal Oshan') &&
    JSON.stringify(satBun.bookings.map(b => b.id).sort()) === JSON.stringify(jb.bookings.map(b => b.id).sort()) && 'hyrre' in satBun && JSON.stringify(satBun.applicants) === JSON.stringify(jb.applicants) &&
    (await api(satpal, 'bookingList', {})).items.length === 3,
    'the rule: Satpal (an admin named to look, not on the booking team) is sent the same 3 bookings, Hyrre\'s last pull, and the website applicants to look at + invite (31 Dec); still look-only for booking');
  const sNo = [await refused(satpal, 'bookingAction', { id: sam.id, act: 'yes' }), await refused(satpal, 'bookingAction', { id: sam.id, act: 'cancel' }),
    await refused(satpal, 'bookingAction', { id: sam.id, act: 'sent', kind: 'confirm', via: 'whatsapp' }), await refused(satpal, 'saveBooking', { booking: Object.assign({}, sam, { slot_date: '2026-10-28' }) })];
  const samNow = (await api(jess, 'bookingList', {})).items.find(b => b.id === sam.id);
  ok(sNo.slice(0, 3).every(m => m === 'Only the booking team can do that.') && sNo[3] === 'Presentations are booked by Angad, Jess or Rubal.' &&
    samNow.status === 'booked' && samNow.slot_date === '2026-10-27' && !samNow.confirmed_at && !samNow.confirm_at,
    'look-only is the server\'s rule, not just the screen\'s: he can\'t mark as confirmed, cancel, record a send or move the day ("' + sNo[0] + '"), and Sam\'s booking is untouched');
  const lookers = (await post('/dev/eval', { js: "JSON.stringify([{ name: 'Satpal Oshan', roles: 'booker,presenter', active: true }, { name: 'Satpal Oshan', roles: 'admin', active: false }, " +
    "{ name: 'Sam Other', roles: 'admin', active: true }, { name: 'Satpal Oshan', roles: 'admin', active: true }].map(bookView))" })).out;
  ok(lookers === '[false,false,false,true]', 'only an admin who\'s named and switched on: the same name without admin, switched off, or an admin who isn\'t named gets nothing');
  let s = await api(jess, 'bookingAction', { id: sam.id, act: 'sent', kind: 'confirm', via: 'whatsapp' });
  ok(/^2026-10-26 13:00/.test(s.confirm_at) && s.confirm_by === 'Jess Grace' && s.confirm_via === 'whatsapp' && !s.no_whatsapp, 'sending the confirmation is saved: when, by whom, WhatsApp');
  s = await api(jess, 'bookingAction', { id: sam.id, act: 'yes' });
  ok(!!s.confirmed_at && s.confirmed_by === 'Jess Grace', 'Sam replies YES → one tap → confirmed');
  const r1 = await api(jess, 'bookingAction', { id: ruby.id, act: 'sent', kind: 'confirm', via: 'sms' });
  ok(r1.no_whatsapp === 'TRUE' && r1.confirm_via === 'sms', 'sent by text = not on WhatsApp: her next messages go by text too');
  ok(/booking team/.test(await refused(satpal, 'bookingAction', { id: sam.id, act: 'yes' })) && /isn't yours/.test(await refused(fiza, 'bookingAction', { id: sam.id, act: 'yes' })),
    'nobody else can change a booking (Fiza, who books her own: "That booking isn\'t yours…")');

  console.log('CONFIRM, like Day 1');
  ok([sam, ollie, ruby].every(b => /^[0-9a-f]{24}$/.test(b.confirm_token)) && new Set([sam, ollie, ruby].map(b => b.confirm_token)).size === 3, 'every booking has its own "You\'re booked in" page link');
  const info = await api('', 'bookingInfo', { t: sam.confirm_token });
  ok(info.first_name === 'Sam' && info.slot_date === '2026-10-27' && info.slot_time === '10:00' && info.company === 'JUSS' && info.booker === 'Jess' && !!info.confirmed_at &&
    !('mobile' in info) && !('last_name' in info) && !('notes' in info), 'the page gets only what it shows: first name, the day, JUSS, who booked them (first name), confirmed or not');
  ok(/expired/.test(await refused('', 'bookingInfo', { t: 'nope' })) && /expired/.test(await refused('', 'confirmBooking', { t: '' })), 'a wrong link: "This link has expired…"');
  let c0 = (await getJson('/dev/pushes')).length;
  const oc = await api('', 'confirmBooking', { t: ollie.confirm_token });
  const ol = (await api(angad, 'bookingList', {})).items.find(b => b.id === ollie.id), op = to(await pushesSince(c0), angadId)[0];
  ok(!!oc.confirmed_at && ol.confirmed_by === 'CONFIRM' && op && op.body.headings.en === '✅ Ollie confirmed Tuesday\'s presentation' && /tapped CONFIRM for Tuesday 27th October at 10:00/.test(op.body.contents.en) && /\?c=book$/.test(op.body.web_url),
    'Ollie taps 🔒 Confirm I\'m coming → confirmed in the app; Angad: "' + (op ? op.body.headings.en : 'none') + '"');
  c0 = (await getJson('/dev/pushes')).length; await api('', 'confirmBooking', { t: ollie.confirm_token });
  ok(!(await pushesSince(c0)).length, 'tapping it again: no second alert');

  console.log('18:00 the evening before');
  let n0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-10-26T17:55:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await pushesSince(n0)).some(p => /to remind for tomorrow/.test(p.body.headings.en)), 'nothing before 18:00');
  await setTime('2026-10-26T18:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const rem = await pushesSince(n0), rj = to(rem, jessId)[0], ra = to(rem, angadId)[0];
  ok(rj && rj.body.headings.en === '📲 2 to remind for tomorrow' && rj.body.contents.en === 'Tuesday\'s 10:00 presentation: Sam ✅, Ruby ⏳. Tap to send the reminders, signed by you.' &&
    /\?c=bookrem$/.test(rj.body.web_url) && ra && ra.body.headings.en === '📲 1 to remind for tomorrow' && !to(rem, rubalId).length,
    '18:00 → whoever booked them: Jess "' + (rj ? rj.body.headings.en + ' | ' + rj.body.contents.en : 'none') + '", Angad his 1, Rubal nothing');
  n0 = (await getJson('/dev/pushes')).length; await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await pushesSince(n0)).length, 'the 18:00 alert goes once');

  console.log('on the day: check-in finds the booking');
  await setTime('2026-10-27T09:40:00+00:00');
  const found = await api('', 'bookingByMobile', { mobile: '07700 900123' });
  ok(found.found && found.booker_id === jessId && found.booker_name === 'Jess Grace' && found.company === 'JUSS' && found.time === '10:00' && !found.first_name && !found.mobile,
    'the check-in page asks by mobile: who booked them and the time, nothing about the person');
  ok(!(await api('', 'bookingByMobile', { mobile: '07700900999' })).found, 'an unknown mobile finds nothing');
  n0 = (await getJson('/dev/pushes')).length;
  const ci = await api('', 'checkin', { form: { full_name: 'sam carter', mobile: '07700900123', email: 'sam@example.com', over18: 'Yes', booker_id: users.find(u => /satpal/.test(u.email)).id,
    rtw: 'British or Irish citizen', privacy_ok: true, source: 'Indeed' } });
  ok(ci.company === 'JUSS', 'Sam checks in (picking Satpal by mistake) → he\'s with JUSS Marketing');
  const sc = await api(angad, 'getCandidate', { id: ci.id });
  ok(sc.booker_id === jessId && sc.booker_name === 'Jess Grace' && sc.brand === 'JUSS' && sc.booking_id === sam.id && sc.booking_note === 'Driving in, has done sales before',
    'the booking wins: booked by Jess, his messages from JUSS, the notes from the call on his record');
  // Before 29 Oct a LINK tap on his thank-you was saved as the company he joins (Payam Safie): once, back to his booking's
  await post('/dev/eval', { js: `(() => { const c = readRow('Candidates', rowOfId('Candidates', '${ci.id}')); c.brand = 'LINK'; writeRow('Candidates', c);
    PropertiesService.getScriptProperties().deleteProperty('BRAND_TAP_UNDONE_2'); brandTapUndone(); brandTapUndone(); return 'ok'; })()` });
  const tapLog = (await getJson('/dev/sheet?name=Log')).filter(r => r[2] === 'brand' && r[3] === ci.id);
  ok((await api(angad, 'getCandidate', { id: ci.id })).brand === 'JUSS' && tapLog.length === 1 && tapLog[0][4] === "LINK → JUSS (their booking's: a tap on LINK was for that message only)",
    'once: a LINK tap saved on a Book Appts applicant before 29 Oct goes back to his booking\'s company (JUSS), one Log line');
  ok(to(await pushesSince(n0), jessId).some(p => p.body.headings.en === '🙌 Sam just checked in'), 'Jess gets "🙌 Sam just checked in"');
  const sb = (await api(jess, 'bookingList', {})).items.find(b => b.id === sam.id);
  ok(sb.status === 'came' && sb.candidate_id === ci.id && /^2026-10-27 09:40/.test(sb.came_at), 'his booking: came, at 09:40, linked to his check-in');
  const room = (await api(nathan, 'listDay', {})).items.find(c => c.id === ci.id);
  ok(room.limited && room.booking_note === 'Driving in, has done sales before' && !room.mobile, 'the presenter sees the notes from the call (and still not his mobile)');
  let su = (await api(satpal, 'payReport', {})).showup;
  ok(su.booked === 1 && su.came === 1, 'show-up before 10:30: only who has come counts so far (1 of 1)');
  ok(!(await api(fiza, 'payReport', {})).showup, 'bookers don\'t get the show-up numbers');

  console.log('10:30: who didn\'t come');
  n0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-10-27T10:35:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const mp = await pushesSince(n0), mj = to(mp, jessId)[0], ma = to(mp, angadId)[0];
  ok(mj && mj.body.headings.en === '😕 1 didn\'t come today' && /^Ruby didn't check in for the 10:00 presentation/.test(mj.body.contents.en) && /\?c=bookmiss$/.test(mj.body.web_url) &&
    ma && /^Ollie /.test(ma.body.contents.en), '10:30 → Jess: "' + (mj ? mj.body.headings.en + ' | ' + mj.body.contents.en : 'none') + '"; Angad hears about Ollie');
  su = (await api(satpal, 'payReport', {})).showup;
  ok(su.booked === 3 && su.came === 1 && JSON.stringify(su.rows.map(r => [r.name, r.booked, r.came])) === '[["Jess Grace",2,1],["Angad Oshan",1,0]]' &&
    JSON.stringify(su.sources.map(x => [x.source, x.booked, x.came]).sort()) === '[["Indeed",1,0],["Referral",1,0],["Teamtailor",1,1]]',
    'show-up after 10:30: 1 of 3 came; Jess 1 of 2, Angad 0 of 1; by where they applied');
  const ol2 = await api(angad, 'saveBooking', { booking: { first_name: 'Ollie', last_name: 'Grant', mobile: '07700900124', slot_date: '2026-10-28', source: 'Indeed', rebook_of: ollie.id } });
  const list = (await api(angad, 'bookingList', {})).items;
  ok(ol2.rebook_of === ollie.id && list.find(b => b.id === ollie.id).status === 'no_show' && (await api(satpal, 'payReport', {})).showup.booked === 3,
    'Ollie is rebooked for Wed 28: a new booking; the one he missed stays a no-show (still counts as booked)');
  const moved = await api(jess, 'saveBooking', { booking: Object.assign({}, ruby, { slot_date: '2026-10-29' }) });
  ok(moved.id === ruby.id && moved.slot_date === '2026-10-29' && !moved.confirm_at && moved.no_whatsapp === 'TRUE', 'Ruby\'s day changed to Thu 29: same booking, its messages start again (still by text)');
  const cx = await api(jess, 'bookingAction', { id: ruby.id, act: 'cancel' });
  ok(cx.status === 'cancelled' && !(await api(jess, 'bookingList', {})).items.some(b => b.id === ruby.id) && (await api(satpal, 'payReport', {})).showup.booked === 2,
    'a cancelled booking leaves the lists and the show-up count');

  console.log('the screens');
  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);  // every page's own errors, all the way through
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (...a) => { const ctx = await newContext(...a); CONTEXTS.push(ctx); await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)); return ctx; };
  const as = async (tok, url) => {
    const ctx = await browser.newContext(PHONE);
    await ctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, tok);
    const p = await ctx.newPage(); await p.goto(url || APP + 'index.html'); await p.waitForSelector('.tabbar button'); return p;
  };
  await setTime('2026-10-27T13:00:00+00:00');  // Tuesday afternoon
  const jp = await as(jess);
  ok(!(await jp.$('#bookNew')) && JSON.stringify(await jp.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) === '["today","book","chase","academy","all","pay"]',
    'Jess\'s tabs: Today, Book Appts, Chase, Day 1, All, Appts Attended (Team is under her initials); Today has no booking on it');
  await jp.click('.tabbar button[data-tab=book]'); await jp.waitForSelector('#bookNew');
  ok(/Book Appts/.test(await jp.textContent('#abTitle')) && /Book a presentation/.test(await jp.textContent('#bookNew')), 'its own tab, Book Appts: 📅 Book a presentation');
  const exp = await jp.innerText('#page');
  ok(/Today · 10:00 AM/i.test(exp) && /Tuesday 27 October/.test(exp) && /Sam Carter/.test(exp) && /Checked in 09:40/.test(exp) && /Ollie Grant/.test(exp) && /Rebooked/.test(exp) &&
    /Show-up/i.test(exp) && await jp.$('.bkmode .chip.on[data-bkmode=day]') && await jp.$('#bkprev') && await jp.$('#bknext'),
    'Day by day, like Today (Angad, 23 Oct): Today · Tuesday 27 October, Sam 🎓 checked in 09:40, Ollie didn\'t come (rebooked), the day\'s show-up');
  await shot(jp, 'b1-today', true);
  // Where they came from, under the tiles (Angad, 17 Dec 2026: "how many people from Indeed, how many people from Hyrre"): a row each,
  // the same columns as the tiles, adding up to them
  const tilesNow = pg => pg.$$eval('.kpis .kpi', l => l.map(k => k.querySelector('b').dataset.n));
  const splitNow = pg => pg.$$eval('.bksplit tr[data-from]', l => l.map(r => [r.dataset.from, r.querySelector('td').innerText.replace(/\s+/g, ' ').trim()].concat([...r.querySelectorAll('td')].slice(1).map(t => t.textContent))));
  const addsUp = (t, sp, n) => [...Array(n).keys()].every(i => sp.reduce((a, r) => a + Number(r[2 + i]), 0) === Number(t[i]));
  const sp1 = await splitNow(jp), t1 = await tilesNow(jp), head1 = await jp.$$eval('.bksplit th', l => l.map(x => x.textContent).join('|'));
  ok(head1 === 'From|Booked|Came|Didn\'t come|Show-up' && JSON.stringify(sp1.map(r => r.slice(0, 1).concat(r.slice(2)))) === '[["indeed","1","0","1","0%"],["other","1","1","0","100%"]]' &&
    sp1[1][1] === '🏢 Other Teamtailor 1' && /^🔎 Indeed/.test(sp1[0][1]) && addsUp(t1, sp1, 3),
    'under the day\'s tiles, where they came from: 🔎 Indeed 1 booked, didn\'t come (Ollie); 🏢 Other (Teamtailor 1) came (Sam); each column adds up to its tile');
  await jp.click('#bknext'); await jp.waitForFunction(() => /Wednesday 28 October/.test(document.querySelector('.bknav').textContent));
  const wed = await jp.innerText('#page');
  ok(/Tomorrow · 10:00 AM/i.test(wed) && /Ollie Grant/.test(wed) && !/Sam Carter/.test(wed) && /Not confirmed/i.test(wed) && /Send tomorrow's reminders/.test(wed),
    '› the next day: Tomorrow · Wednesday 28 October, Ollie, not confirmed, 📲 Send tomorrow\'s reminders');
  await jp.click('#bkprev'); await jp.waitForFunction(() => /Tuesday 27 October/.test(document.querySelector('.bknav').textContent));
  await jp.click('#bkprev'); await jp.waitForFunction(() => /Monday 26 October/.test(document.querySelector('.bknav').textContent));
  await jp.click('#bkprev'); await jp.waitForFunction(() => /Friday 23 October/.test(document.querySelector('.bknav').textContent));
  ok(true, '‹ goes back a weekday at a time, skipping the weekend (Monday → Friday)');
  await jp.click('[data-bkmode=week]'); await jp.waitForSelector('#bkwprev');
  let wk = await jp.innerText('#page');
  ok(/Week ending/i.test(wk) && /Sun 25 Oct/.test(wk) && /Nobody booked for this week/.test(wk), 'Week: the week of the day on screen (w/e Sun 25 Oct, nobody booked)');
  await jp.click('#bkwnext'); await jp.waitForFunction(() => /This week/i.test(document.querySelector('.bknav').textContent));
  wk = await jp.innerText('#page');
  ok(/Tue 27 Oct · today/i.test(wk) && /Wed 28 Oct · tomorrow/i.test(wk) && /Sam Carter/.test(wk) && wk.toLowerCase().indexOf('tue 27') < wk.toLowerCase().indexOf('wed 28') &&
    (wk.match(/Ollie Grant/g) || []).length === 2 && await jp.$('.bkremw [data-bkrem="2026-10-28"]') && !(await jp.$('[data-bkrem="2026-10-27"]')),
    '› this week in one go, like All: Tuesday then Wednesday, everyone booked, 📲 Remind on the days still to come');
  await shot(jp, 'b1-week', true);
  const spW = await splitNow(jp), tW = await tilesNow(jp), headW = await jp.$$eval('.bksplit th', l => l.map(x => x.textContent).join('|'));
  const tWl = await jp.$$eval('.kpis .kpi', l => l.map(k => k.querySelector('b').textContent + ' ' + k.querySelector('span').textContent)), noteW = await jp.textContent('.bksnote');
  const dayW = await jp.textContent('.bkdayh:has([data-bkday="2026-10-27"]) span');
  ok(headW === 'From|Booked|Confirmed|Came|Didn\'t come|Show-up' && spW.map(r => r[0]).join() === 'indeed,other' && spW[0][2] === '2' && addsUp(tW, spW, 4) &&
    tWl[4] === '50% Show-up' && spW[0][6] === '0%' && spW[1][6] === '100%' && noteW === 'Show-up = came out of everyone whose day has been (1 still to come).' && /^2 booked · 1 came · 50%$/.test(dayW.trim()),
    'the week: Booked · Confirmed · Came · Didn\'t come and a Show-up tile (Angad, 17 Dec: "the show up percentage"): 50% (1 of the 2 whose day has been; Wednesday\'s still to come isn\'t counted), Indeed 0%, Other 100%, and Tuesday\'s line says "' + dayW.trim() + '"');
  // Like the All tab's (Angad, 23 Oct): the week as a PDF, who was booked and who came
  ok((await jp.textContent('.bkpdf')).trim() === '📄 Booked appointments w/e Sun 1 Nov (PDF)', 'Week: "📄 Booked appointments w/e Sun 1 Nov (PDF)", like the All tab\'s');
  await jp.click('.bkpdf'); await jp.waitForSelector('.pdfprev #pdfgo');
  const bTitle = await jp.textContent('.pdfprev .display');
  const [bdl] = await Promise.all([jp.waitForEvent('download'), jp.click('#pdfgo')]);
  await jp.waitForFunction(() => !document.querySelector('.pdfprev'));
  const bPath = `${SHOTS}/b10-booked-week.pdf`; await bdl.saveAs(bPath);
  const bRaw = fs.readFileSync(bPath, 'latin1'), bHas = s => bRaw.includes('(' + s.replace(/[\\()]/g, '\\$&') + ') Tj');
  ok(bTitle === 'Booked Appointments w-e 01.11.2026' && bdl.suggestedFilename() === 'Booked Appointments w-e 01.11.2026.pdf' && /\/Title \(Booked Appointments w-e 01\.11\.2026\)/.test(bRaw) &&
    bHas('Booked appointments · week ending Sunday 1 November 2026') && bHas('Tuesday 27 October') && bHas('Wednesday 28 October') &&
    bHas('Sam Carter') && bHas('Came 09:40') && bHas('Didn\'t come (rebooked)') && bHas('Expected') && bHas('Show-up') && bHas('Came?') && bRaw.includes('(From \\(show-up so far\\): Indeed 2 \\(0%\\), Other 1 \\(100%\\)'),
    '📄 → "Booked Appointments w-e 01.11.2026.pdf": a table per day, confirmed or not, Sam came 09:40, Ollie didn\'t come (rebooked), Wednesday\'s expected');
  let bTxt = ''; try { bTxt = require('child_process').execFileSync('pdftotext', ['-layout', bPath, '-'], { encoding: 'utf8' }); } catch (e) { bTxt = ''; }
  if (bTxt) fs.writeFileSync(`${SHOTS}/b10-booked-week.txt`, bTxt);
  await jp.click('.bkdayh [data-bkday="2026-10-28"]'); await jp.waitForFunction(() => /Wednesday 28 October/.test(document.querySelector('.bknav').textContent));
  ok(await jp.$('.bkmode .chip.on[data-bkmode=day]'), 'tap a day in the week → that day');
  await jp.click('#bkprev'); await jp.waitForFunction(() => /Tuesday 27 October/.test(document.querySelector('.bknav').textContent));
  await jp.click('#bookNew'); await jp.waitForSelector('.bksheet #bkfn');
  await shot(jp, 'b2-book-form');
  await jp.fill('#bkfn', 'Leah'); await jp.fill('#bksn', 'Brown'); await jp.fill('#bkmob', '07700900126');
  await jp.click('#bksave');
  ok(/Pick the day of their presentation/.test(await jp.innerText('#bkerr')), 'no day picked → "Pick the day of their presentation."');
  const days = await jp.$$eval('#bkdays [data-day]', b => b.map(x => x.textContent));
  ok(JSON.stringify(days) === '["Wed 28 Oct","Thu 29 Oct","Fri 30 Oct","Mon 2 Nov","Tue 3 Nov"]', 'the next 5 presentation days, weekends skipped (today\'s 10:00 has gone): ' + days.join(', '));
  await jp.click('[data-day="2026-10-29"]'); await jp.click('.chips[data-name=bksrc] .chip:has-text("Teamtailor")');
  await jp.fill('#bknotes', 'Lives in Slough');
  await jp.click('#bksave'); await jp.waitForSelector('.waprev');
  const prev = await jp.innerText('.waprev');
  ok(/^Hey Leah! 👋/.test(prev) && /Thursday 29th October · 10:00 AM/.test(prev) && !/🧡|💙/.test(prev) && /In association with JUSS Marketing Ltd$/.test(prev.trim()),
    'Next → the confirmation to send: "Hey Leah!", Thursday 29th October · 10:00 AM, no hearts, In association with JUSS Marketing Ltd');
  const href = await jp.getAttribute('.bksheet a.btn.wa', 'href');
  const leahTok = (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Leah').confirm_token;
  const leahPage = PUBLIC + 'booked.html?t=' + leahTok + '&n=Leah&d=2026-10-29';
  ok(/^https:\/\/wa\.me\/447700900126\?text=/.test(href) && textOf(href) === CONFIRM_SAM.replace('Sam', 'Leah').replace('Tuesday 27th', 'Thursday 29th').replace('{LINK}', leahPage),
    'the WhatsApp opens to her number with the approved wording, word for word');
  const smsHref = await jp.getAttribute('.bksheet .bksend2 a.btn.sms', 'href');
  ok(await jp.$('.bksheet .bksend2 a.btn.wa') && /^sms:\+447700900126/.test(smsHref) && !/\*/.test(textOf(smsHref)) && /Thursday 29th October · 10:00 AM/.test(textOf(smsHref)),
    'WhatsApp and 📱 Text side by side (not on WhatsApp: text it from the phone), the text without WhatsApp\'s stars');
  ok(!(await jp.$('.deskpaste')) && /^Opens with this ready/.test(await jp.innerText('#bksent')), 'on a phone: no paste note, WhatsApp opens with the message ready');
  await shot(jp, 'b3-send');
  await jp.$eval('.bksheet a.btn.wa', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  await jp.waitForFunction(() => /Sent by you/.test(document.getElementById('bksent').textContent));
  let leah = null; for (let i = 0; i < 25 && !(leah && leah.confirm_at); i++) { leah = (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Leah'); if (!leah || !leah.confirm_at) await new Promise(r => setTimeout(r, 200)); }
  ok(leah && leah.confirm_by === 'Jess Grace' && leah.confirm_via === 'whatsapp' && leah.notes === 'Lives in Slough' && leah.slot_date === '2026-10-29', 'tapping Send saves it as sent (by Jess, WhatsApp)');
  await jp.click('#bkdone');
  await jp.click('#bknext'); await jp.waitForSelector('[data-bkrem="2026-10-28"]');
  await jp.click('[data-bkrem="2026-10-28"]'); await jp.waitForSelector('.bksheet [data-bks]');
  const rs = await jp.innerText('.bksheet');
  ok(/TOMORROW · Wednesday 28 October/i.test(rs) && /0 of 1 sent/.test(rs) && /Ollie Grant/.test(rs), 'Tomorrow → 📲 Send tomorrow\'s reminders: the send list ("0 of 1 sent")');
  const remTxt = textOf(await jp.getAttribute('.bksheet a.btn[data-bks]', 'href'));
  // The surer tone (Angad, 12 Nov): they're booked, so nothing asks "still coming?"; the hosts are named; "done by" is the slot + 90
  // minutes. Both links (settled from real messages on his own WhatsApp that evening): theirs first, "👉 Confirm your spot: …", so
  // WhatsApp's card is ours; "🗺️ Tap for directions: <Google Maps>" under the place. No earnings line, no "See you tomorrow!"
  const ol2B = (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Ollie' && b.slot_date === '2026-10-28');
  ok(/^[a-hjkmnp-z2-9]{8}$/.test(ol2B.short_code), 'every booking has a short code for its link: 8 random letters and numbers (' + ol2B.short_code.length + ' characters, none of 0 o 1 l i)');
  ok(remTxt === 'Hey Ollie! 👋\n\n*Tomorrow’s the day!* 🙌\nYou’re booked in to *meet the team* at *JUSS Marketing*\n👉 Confirm your spot: ' + PUBLIC + 'b/' + ol2B.short_code + '\n\n' +
    '📅 *Wednesday 28th October · 10:00 AM*\n📍 Automotive House, Slough (2 mins from the station)\n🗺️ Tap for directions: https://maps.app.goo.gl/zeP4MjS2hMJzB9V9A\n\n' +
    '🤝 *Rubal or Jess* will be hosting and expecting you\n⏰ Aim to arrive *10 minutes early* · done by 11:30\n👔 Office wear / smart casual\n\n' +
    'Kind regards,\n*Jess Grace*\nIn association with *JUSS Marketing Ltd*',
    'the reminder, word for word: "Tomorrow’s the day!", booked in to meet the team, her booking link, the day, the place with "Tap for directions", Rubal or Jess hosting, 10 minutes early · done by 11:30, office wear, signed by Jess');
  ok((remTxt.match(/https?:\/\//g) || []).length === 2 && remTxt.match(/https?:\/\/\S+/)[0] === PUBLIC + 'b/' + ol2B.short_code && remTxt.split(PUBLIC).length === 2 &&
    remTxt.indexOf(PUBLIC) < remTxt.indexOf('https://maps.app.goo.gl/') && !/still coming|Tap \*CONFIRM|\bYES\b|See you|earnings/i.test(remTxt),
    'her link once and first (so WhatsApp makes the card from it), the Google Maps link after it under the place; no "Still coming? Tap CONFIRM", no earnings line, no "See you tomorrow!"');
  const rsCard = await jp.innerText('.bksheet');
  ok(/their link turns into a card on top of the message\. Give it a second to appear, then send\./.test(rsCard), 'the send list says the link turns into a card: give it a second, then send');
  // The other two branches, in the same tone: already confirmed (no link, nothing to confirm) and no page at all (reply YES)
  // (the app's own functions, lifted from JS.html, with this booking and Jess's settings)
  const appJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'JS.html'), 'utf8');
  const fnOf = n => { const m = new RegExp('\\nfunction ' + n + '\\([^\\n]*\\{(?:[^\\n]*\\}(?=\\n)|[\\s\\S]*?\\n\\})').exec(appJs); if (!m) throw new Error('no function ' + n + ' in JS.html'); return m[0]; };
  const constOf = n => { const m = new RegExp('\\nconst ' + n + ' = (?:[^\\n]*;(?=\\n)|[\\s\\S]*?\\n\\};)').exec(appJs); if (!m) throw new Error('no const ' + n + ' in JS.html'); return m[0]; };
  const meJ = await api(jess, 'me', {});
  const msgs = new Function('S', ['D', 'addDays', 'fmtOrd', 'fmt12', 'bookCfg', 'bookCo', 'bookHy', 'bookDaysTo', 'bookPage', 'bookLink', 'bookHosts', 'bookDoneBy', 'bookSigner', 'bookSign', 'msgBookRemind', 'bookBA', 'bookBrand', 'bookArrive', 'ampm', 'bookMaps', 'msgBaRemind'].map(fnOf)
    .concat(['DAYS_LONG', 'MONTHS_LONG', 'OFFICES', 'BOOK_DEFAULT'].map(constOf)).join('\n') + '\nreturn { remind: msgBookRemind };');
  const asJess = () => msgs({ me: JSON.parse(JSON.stringify(meJ)) });
  ok(!/presentation/i.test(remTxt) && !/presentation/i.test(CONFIRM_SAM) && /booked in to \*meet the team\* at \*JUSS Marketing\*/.test(remTxt),
    'neither says "presentation" before they come: the confirmation and the reminder both say "meet the team"');
  ok(asJess().remind(ol2B) === remTxt, '(the same message from the app\'s own function, for the other branches)');
  const oneHost = { me: Object.assign(JSON.parse(JSON.stringify(meJ)), {}) }; oneHost.me.book.hosts = ['Sam'];
  const variants = {
    confirmed: asJess().remind(Object.assign({}, ol2B, { confirmed_at: '2026-10-27 12:00:00' })),
    noPage: asJess().remind(Object.assign({}, ol2B, { confirm_token: '', short_code: '' })),
    later: asJess().remind(Object.assign({}, ol2B, { slot_time: '14:00' })),
    hosts: msgs(oneHost).remind(ol2B),
  };
  const four = '🤝 *Rubal or Jess* will be hosting and expecting you\n⏰ Aim to arrive *10 minutes early* · done by 11:30\n👔 Office wear / smart casual\n\n';
  ok(variants.confirmed.includes(four + '✅ You’re confirmed. Anything changes, just message me.\n\nKind regards,') && /🗺️ Tap for directions: https:\/\/maps\.app\.goo\.gl\//.test(variants.confirmed) &&
    !variants.confirmed.includes('/b/') && !/Confirm your spot/.test(variants.confirmed) && /\*JUSS Marketing Ltd\*$/.test(variants.confirmed),
    'already confirmed: the same lines, "✅ You’re confirmed", the map link, and no link of hers to confirm with');
  ok(variants.noPage.includes(four + '👉 Reply *YES* and we’ll have your name ready at the door ✅\n\nKind regards,') && /🗺️ Tap for directions: https:\/\/maps\.app\.goo\.gl\//.test(variants.noPage) &&
    !/Confirm your spot/.test(variants.noPage) && !/still coming/i.test(variants.noPage) && !/still coming/i.test(variants.confirmed),
    'no page for them: "Reply YES and we’ll have your name ready at the door" (never "if you’re still coming"), the map link');
  ok(/· done by 3:30\n/.test(variants.later) && /· 2:00 PM\*\n/.test(variants.later) && /🤝 \*Sam\* will be hosting and expecting you/.test(variants.hosts),
    '"done by" is their slot + 90 minutes (a 2:00 PM slot → done by 3:30), and the hosts come from the settings (CONFIG.BOOK_HOSTS), not the message');
  await shot(jp, 'b4-reminders');
  // The two ways to send, the same on every list (Angad, 17 Dec 2026: "WhatsApp, Text instead of Send and Text instead. Make it simpler")
  const pairIn = (pg, sel) => pg.$$eval(sel + ' .tsend a', l => l.map(a => a.textContent.trim() + (a.classList.contains('alt') ? ' (outlined)' : '') + ' → ' + a.getAttribute('href').split(':')[0]).join(' | '));
  const remPair = await pairIn(jp, '.bksheet'), remHint = await jp.innerText('.bksheet .hint');
  ok(remPair === '💬 WhatsApp → https | 📱 Text (outlined) → sms' && /Tap WhatsApp or Text, come back, next one\./.test(remHint) && !/Text instead|💬 Send/.test(await jp.innerText('.bksheet')),
    'the reminders list: two buttons on each row, "💬 WhatsApp" and "📱 Text" (no more "Send" with a faint "Text instead" under it): ' + remPair);
  await jp.$eval('.bksheet a.btn[data-bks]', a => { a.addEventListener('click', e => e.preventDefault()); a.click(); });
  await jp.waitForFunction(() => /1 of 1 sent/.test(document.getElementById('bkprog').textContent));
  ok(true, 'each tap ticks them off ("1 of 1 sent")');
  await jp.click('#bkdone');

  // Leah taps the link in her WhatsApp: her "You're booked in" page, like Day 1's welcome page, with 🔒 Confirm I'm coming
  n0 = (await getJson('/dev/pushes')).length;
  const lctx = await browser.newContext(PHONE), lp = await lctx.newPage();
  await lp.goto(leahPage.replace(PUBLIC, APP)); await lp.waitForSelector('#conf');
  const lpt = await lp.innerText('#app');
  ok(/To meet the team at JUSS Marketing/.test(lpt) && !/presentation/i.test(lpt) && /text=Meet%20the%20team%20%E2%80%93%20JUSS%20Marketing/.test(await lp.getAttribute('a[href*="calendar.google.com"]', 'href')),
    'her page says "To meet the team at JUSS Marketing" (Angad, 12 Nov: the same words as Megan, not "Appointment Presentation"), and so does its calendar entry');
  ok(/You're booked in, Leah/.test(lpt) && /Thursday 29 October/.test(lpt) && /10:00 AM/.test(lpt) && /Automotive House/.test(lpt) && /JUSS Marketing/.test(lpt) && /from Jess/.test(lpt) &&
    await lp.evaluate(() => document.body.dataset.co) === 'JUSS', 'her page: "You\'re booked in, Leah 🎉", Thursday 29 October · 10:00 AM, where, Maps + calendar, JUSS look');
  const cal = await lp.getAttribute('a[href*="calendar.google.com"]', 'href');
  ok(/10:00 AM · approximately 60–90 minutes/.test(lpt) && /dates=20261029T100000\/20261029T113000/.test(cal),
    'how long: "approximately 60–90 minutes" (Angad, 23 Oct; was 1–2 hours), and the calendar books 10:00–11:30');
  ok(/📅 Google Calendar/.test(lpt) && /🍏 Apple \/ Outlook/.test(lpt) && await lp.getAttribute('#ics', 'download') === 'appointment.ics',
    'the booked page offers Apple / Outlook too (31 Dec): a 🍏 .ics download beside 📅 Google Calendar, so it drops into any phone\'s calendar');
  await shot(lp, 'b9-booked-page', true);
  await lp.click('#conf'); await lp.waitForSelector('.wl-done');
  ok(/locked in\. See you Thursday at 10:00 AM/.test(await lp.textContent('.wl-done')), 'tap 🔒 Confirm I\'m coming → "✅ You\'re locked in. See you Thursday at 10:00 AM! 🔥"');
  let lc = null; for (let i = 0; i < 25 && !(lc && lc.confirmed_at); i++) { lc = (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Leah'); if (!lc.confirmed_at) await new Promise(r => setTimeout(r, 200)); }
  ok(lc.confirmed_by === 'CONFIRM' && to(await pushesSince(n0), jessId).some(p => p.body.headings.en === '✅ Leah confirmed Thursday\'s presentation'), 'confirmed in the app, and Jess gets "✅ Leah confirmed Thursday\'s presentation"');
  await lctx.close();

  // Her short link (…/b/<code>, the reminder's last line): the same page, and what WhatsApp reads to draw the card (Angad, 12 Nov)
  const shortUrl = APP + 'b/' + lc.short_code;
  const sHtml = await (await fetch(shortUrl)).text(), sHead = sHtml.split('</head>')[0];
  const meta = (html, p) => (new RegExp('<meta property="' + p + '" content="([^"]*)"').exec(html) || [])[1];
  ok(meta(sHtml, 'og:title') === 'You\'re booked in' && meta(sHtml, 'og:description') === 'Tap to confirm you\'re coming. Rubal or Jess will have your name ready at the door.' &&
    meta(sHtml, 'og:image') === PUBLIC + 'img/og-booked-juss.jpg' && /<meta name="twitter:card" content="summary_large_image">/.test(sHead) && sHtml.indexOf('og:title') < sHtml.indexOf('<script src='),
    'the short link\'s page, as first served (no JavaScript): og:title "You\'re booked in", og:description "Tap to confirm you\'re coming. Rubal or Jess will have your name ready at the door.", the JUSS card image');
  ok(!/Leah|Brown|07700900126|7700900126|2026-10-29|29 Oct/i.test(sHtml) && sHtml.indexOf(lc.confirm_token) < 0 && !/property="og:url"/.test(sHtml) && /<meta name="robots" content="noindex, nofollow">/.test(sHead) &&
    !/leah|brown|900126/i.test(lc.short_code),
    'nothing about her in the tags or the code: no name, mobile, day or token; no og:url (the card opens the link that was sent); still noindex');
  const img = fs.statSync(path.join(__dirname, '..', '..', 'join', 'img', 'og-booked-juss.jpg')), imgL = fs.statSync(path.join(__dirname, '..', '..', 'join', 'img', 'og-booked-link.jpg'));
  ok(img.size > 10000 && img.size < 300000 && imgL.size > 10000 && imgL.size < 300000, 'the card images are in the build, JUSS and LINK, under 300 KB each (WhatsApp\'s limit): ' + Math.round(img.size / 1024) + ' KB and ' + Math.round(imgL.size / 1024) + ' KB');
  const sctx = await browser.newContext(PHONE), sp = await sctx.newPage();
  await sp.goto(shortUrl); await sp.waitForSelector('.wl-done');
  const spt = await sp.innerText('#app');
  ok(/You're booked in, Leah/.test(spt) && /Thursday 29 October/.test(spt) && /10:00 AM/.test(spt) && /locked in\. See you Thursday at 10:00 AM/.test(spt) && await sp.$('a[href*="maps.app.goo.gl"]') &&
    await sp.evaluate(() => getComputedStyle(document.querySelector('.wl-hero h1')).fontFamily.indexOf('Anton') >= 0 && !!document.querySelector('link[href^="app.css"]').sheet),
    'the short link opens the same "You\'re booked in, Leah" page: her day, the map button, already locked in, styles and fonts loaded');
  const lHtml = await (await fetch(APP + 'bl/' + lc.short_code)).text();
  ok(meta(lHtml, 'og:image') === PUBLIC + 'img/og-booked-link.jpg' && meta(lHtml, 'og:title') === 'You\'re booked in' && /class="t-LINK"/.test(lHtml), 'a LINK booking\'s link (…/bl/<code>) has the LINK card');
  const longHtml = await (await fetch(APP + 'booked.html')).text();
  ok(meta(longHtml, 'og:title') === 'You\'re booked in' && meta(longHtml, 'og:image') === PUBLIC + 'img/og-booked-juss.jpg' && !/<base /.test(longHtml) && /<base href="\/join\/">/.test(sHtml),
    'the long booked.html?t=… links (already sent) work as before and get the same card');
  await sp.goto(APP + 'b/zzzzzzzz'); await sp.waitForFunction(() => /link has expired/.test(document.body.innerText));
  ok(!(await sp.$('#conf')) && !/booked in,/.test(await sp.innerText('body')) && /link has expired/.test(await refused('', 'bookingInfo', { t: lc.short_code.slice(0, 7) })) &&
    /link has expired/.test(await refused('', 'bookingInfo', { t: '' })),
    'a made-up or cut-off code opens nothing: "This link has expired…"');
  await sctx.close();

  // Booked on another device (Angad, 23 Oct: booked Lucy on the laptop, couldn't open her on the phone). It shows up on Jess's
  // phone by itself (Angad, 23 Oct: "it should keep updating whenever someone books more people"), and opens with one tap
  await jp.click('[data-bkmode=week]'); await jp.waitForSelector('#bkwprev');
  await api(angad, 'saveBooking', { booking: { first_name: 'Lucy', last_name: 'Smith', mobile: '07700900130', slot_date: '2026-10-28' } });
  const t0 = Date.now(); await jp.waitForSelector('.bkrow:has-text("Lucy Smith")', { timeout: 25000 });
  ok(Date.now() - t0 < 20000, 'Week open on Jess\'s phone: Lucy, booked by Angad on his laptop, appears by itself (' + Math.round((Date.now() - t0) / 1000) + ' s, no refresh)');
  await jp.tap('.bkrow:has-text("Lucy Smith") .name'); await jp.waitForSelector('.bksheet .bkinfo');
  ok(/Booked by Angad Oshan/.test(await jp.innerText('.bksheet')) && /Lucy Smith/.test(await jp.innerText('.bksheet')), 'first and last name; tapping her opens the booking made on another device');
  await jp.click('#bkc'); await jp.waitForSelector('.bksheet .bksend2 a.btn.sms');
  ok(/Hey Lucy!/.test(textOf(await jp.getAttribute('.bksheet .bksend2 a.btn.sms', 'href'))), '→ 💬 Send the confirmation → 📱 Text: her confirmation by text from the phone');
  await jp.click('#bkdone'); await jp.waitForSelector('.bkrow:has-text("Lucy Smith") .markyes');
  // Two statuses and one button (Angad, 23 Oct: "Not confirmed, They replied Yes, Confirmed… too confusing")
  const lrow = await jp.innerText('.bkrow:has-text("Lucy Smith") .pills');
  ok(/⏳ Not confirmed yet/.test(lrow) && /✅ Mark as confirmed/.test(lrow) && !/They replied Yes/.test(lrow) &&
    await jp.$eval('.bkrow:has-text("Lucy Smith") .markyes', b => b.tagName === 'BUTTON' && b.classList.contains('btn') && !b.classList.contains('pill')),
    'a row says ⏳ Not confirmed yet, with a ✅ Mark as confirmed button (a white button, not a status pill)');
  await jp.click('.bkrow:has-text("Lucy Smith") .markyes'); await jp.waitForSelector('.bkrow:has-text("Lucy Smith") .pill.green:has-text("Confirmed")');
  ok(!(await jp.$('.bkrow:has-text("Lucy Smith") .markyes')) && !/not sent/i.test(await jp.innerText('.bkrow:has-text("Lucy Smith") .pills')) &&
    (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Lucy').confirmed_by === 'Jess Grace',
    'Mark as confirmed (she said yes on WhatsApp) → ✅ Confirmed, the button and "not sent" go, saved as confirmed by Jess');
  await shot(jp, 'b11-confirmed', true);
  await jp.context().close();

  // The 18:00 alert, tapped: the send list opens by itself
  const jp2 = await as(jess, APP + 'index.html?c=bookrem');
  await jp2.waitForSelector('.bksheet [data-bks], .bksheet .pill.green', { timeout: 15000 });
  ok(/Reminders/.test(await jp2.innerText('.bksheet')) && await jp2.$('.tabbar button.on[data-tab=book]'), 'tapping the 18:00 alert opens Book Appts with the reminders ready');
  await jp2.context().close();

  // Someone who didn't come: "sorry we missed you" + rebook, straight from Today
  await setTime('2026-10-28T10:40:00+00:00');
  const ap = await as(angad);
  await ap.click('.tabbar button[data-tab=book]'); await ap.waitForSelector('.bkrow');
  const missRow = await ap.innerText('.bkrow:has-text("Ollie")');
  ok(/Didn't come/.test(missRow) && await ap.$('.bkrow:has-text("Ollie") a[data-kind=missed]') && await ap.$('.bkrow:has-text("Ollie") [data-bkre]'), 'Wed 10:40, Ollie didn\'t come again → "Sorry we missed you" + 📅 Rebook on his row');
  const missTxt = textOf(await ap.getAttribute('.bkrow:has-text("Ollie") a.btn[data-kind=missed]', 'href'));
  ok(missTxt === 'Hey Ollie! 👋\n\nWe missed you today 😕 Everything OK?\n\nYour spot isn’t gone: let’s get you *rebooked* 📅\n' +
    'You can come in and *meet the team* *Monday to Friday at 10:00 AM*.\n\n👉 Which day suits you? Just reply here 💬\n\nKind regards,\n*Angad Oshan*\nIn association with *JUSS Marketing Ltd*',
    'the "sorry we missed you", signed by Angad');
  const missBtns = await ap.$$eval('.bkrow:has-text("Ollie") .tslbl, .bkrow:has-text("Ollie") .bkbtns .btn', l => l.map(x => x.textContent.trim()).join(' | '));
  ok(missBtns === 'Sorry we missed you, by: | 💬 WhatsApp | 📱 Text | 📅 Rebook' && !/Text instead/.test(missRow),
    'his "didn\'t come" row says it the same way: ' + missBtns);
  await shot(ap, 'b5-didnt-come', true);
  // The rule (Angad, 17 Dec 2026: "Angad, Rubal, Jess, and Satpal, these 4 people should be able to see Hyrre and Indeed appointments status
  // on their logins"). Satpal's login at the same moment: Angad's page to look at, and nothing on it that books, sends or changes
  const lk = await as(satpal);
  const sTabs = JSON.stringify(await lk.$$eval('.tabbar button', b => b.map(x => x.dataset.tab)));
  await lk.click('.tabbar button[data-tab=book]'); await lk.waitForSelector('.bklook'); await lk.waitForSelector('.bkrow');
  const sTxt = await lk.innerText('#page'), sRow = await lk.innerText('.bkrow:has-text("Ollie")'), sSplit = await splitNow(lk);
  ok(sTabs === '["today","book","chase","academy","all","pay"]' && sTabs === JSON.stringify(await ap.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) && sSplit.length > 0 && JSON.stringify(sSplit) === JSON.stringify(await splitNow(ap)) &&
    JSON.stringify(await tilesNow(lk)) === JSON.stringify(await tilesNow(ap)) && /Yours to look at/.test(sTxt) && /Booking, sending and changes stay with Angad, Jess and Rubal\./.test(sTxt),
    'Satpal\'s login: the tabs Angad sees, in the same order (' + sTabs + '; Angad, 17 Dec: "Satpal just need to see the tabs I see on my login"), "👀 Yours to look at", the same tiles and From table as Angad\'s: ' + JSON.stringify(sSplit));
  ok(/Didn't come/.test(sRow) && !(await lk.$('#bookNew, #webcard, #bkconfs, [data-bkyes], [data-bkre], [data-bkrem], .tsend, .tslbl, .bkbtns, a[data-kind]')) &&
    await lk.$('.bkpdf') && await lk.$('[data-bkmode=week]'),
    'nothing on it books, sends or changes: no 📅 Book a presentation, no reminders button, no WhatsApp / Text, no Rebook, no Mark as confirmed; Ollie\'s row just says he didn\'t come; the PDF and Day | Week stay');
  await lk.click('.bkrow:has-text("Ollie") .main[data-bk]'); await lk.waitForSelector('.bksheet .bklookn');
  const sSheet = await lk.innerText('.bksheet');
  ok(!(await lk.$('.bksheet #bkc, .bksheet #bkr, .bksheet #bky, .bksheet #bke, .bksheet #bkx, .bksheet #bkm, .bksheet #bkre')) && /Booked by /.test(sSheet) && /Indeed/.test(sSheet) &&
    /Yours to look at/.test(sSheet) && await lk.$('.bksheet #bkdone'),
    'tap a name: the booking as it stands (who booked it, where they applied, what was sent), "👀 Yours to look at", and only Done');
  await shot(lk, 'b5-look-only', true);
  await lk.click('.bksheet #bkdone');
  await lk.click('[data-bkmode=week]'); await lk.waitForSelector('#bkwprev');
  const sHeadW = await lk.$$eval('.bksplit th', l => l.map(x => x.textContent).join('|')), sWk = await splitNow(lk);
  ok(sHeadW === 'From|Booked|Confirmed|Came|Didn\'t come|Show-up' && sWk.some(r => r[0] === 'indeed') && (await lk.$$('.kpis .kpi')).length === 5 &&
    !(await lk.$('[data-bkrem], [data-bkyes], [data-bkre], .tsend')),
    'his week: the five tiles with Show-up and the From table (' + sWk.map(r => r[0]).join(', ') + '), still nothing to send');
  await lk.click('#abMe'); await lk.waitForSelector('#mTeam');
  ok(true, 'Team is under his initials now, as it is for Angad, Jess and Rubal (seven tabs don\'t fit a phone)');
  await lk.context().close();
  await ap.click('.bkrow:has-text("Ollie") [data-bkre]'); await ap.waitForSelector('.bksheet #bkfn');
  const rbv = [await ap.inputValue('#bkfn'), await ap.inputValue('#bkmob'), await ap.innerText('.bksheet .label')];
  ok(rbv[0] === 'Ollie' && rbv[1] === '07700900124' && /Rebook/i.test(rbv[2]), '📅 Rebook opens the form with his details filled in ' + JSON.stringify(rbv));
  await ap.click('#bkdone');
  await ap.click('.bkrow:has-text("Ollie") .name'); await ap.waitForSelector('.bksheet .bkinfo');
  ok(/Booked by Angad Oshan/.test(await ap.innerText('.bksheet')), 'tapping a name opens the booking: who booked them, when, what\'s been sent');
  await ap.context().close();

  // The check-in page: their mobile finds the booking
  await setTime('2026-10-29T09:45:00+00:00');
  const cctx = await browser.newContext(PHONE), cp = await cctx.newPage();
  await cp.goto(APP + 'checkin.html'); await cp.waitForSelector('#f');
  await cp.fill('[name=full_name]', 'Leah Brown'); await cp.fill('[name=mobile]', '07700 900126');
  await cp.waitForSelector('.bkfound');
  ok(/Found your booking: today 10:00 AM, booked by Jess Grace/.test(await cp.textContent('.bkfound')) && /Jess Grace/.test(await cp.textContent('#bk .picked')) && await cp.evaluate(() => document.body.dataset.co) === 'JUSS',
    'Leah types her mobile → "✓ Found your booking: today 10:00 AM, booked by Jess Grace", Jess filled in, JUSS look');
  await shot(cp, 'b6-checkin-found');
  await cp.fill('[name=email]', 'leah@example.com'); await cp.click('.chips[data-name=over18] .chip:has-text("Yes")');
  await cp.selectOption('[name=rtw]', 'British or Irish citizen'); await cp.check('[name=privacy_ok]');
  await cp.click('#go'); await cp.waitForSelector('text=You\'re checked in');
  let lb = null; for (let i = 0; i < 25 && !(lb && lb.status === 'came'); i++) { lb = (await api(jess, 'bookingList', {})).items.find(b => b.first_name === 'Leah'); if (lb.status !== 'came') await new Promise(r => setTimeout(r, 200)); }
  ok(lb.status === 'came', 'checked in → her booking says she came');
  await cctx.close();

  // Show-up by where they applied (Angad, 12 Nov): this week and the last 4 weeks, most came first, adding up to the card's totals.
  // Earlier weeks' bookings, as Hyrre's sources name them (and three that must not count: 5 weeks back, a Saturday, cancelled)
  const weNow = (await api(satpal, 'payReport', {})).weekEnding;
  const dayOf = (we, back, wd) => { const d = new Date(we + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * back - 7 + wd); return d.toISOString().slice(0, 10); };  // wd 1 = Monday
  const old = [[1, 1, 'Job Ad #1', 'came'], [1, 2, 'Job Ad #1', 'booked'], [1, 3, 'Hirematic', 'came'], [2, 2, 'Job Ad #2', 'no_show'], [2, 4, 'Job Ad #1', 'came'], [3, 5, 'Teamtailor', 'booked'],
    [3, 1, 'Hirematic', 'cancelled'], [2, 6, 'Job Ad #1', 'came'], [4, 3, 'Job Ad #1', 'came']];
  await post('/dev/eval', { js: `(() => { ${JSON.stringify(old.map(o => ({ d: dayOf(weNow, o[0], o[1]), s: o[2], st: o[3] })))}.forEach((o, i) => appendRow('Bookings', { id: 'old' + i, created_at: o.d + ' 09:00:00',
    booked_by_id: 'hyrremegan', booked_by: 'Megan Hyrre', first_name: 'Old' + i, last_name: 'Row', mobile: '0770090030' + i, source: o.s, notes: '', slot_date: o.d, slot_time: '10:00', company: 'JUSS', status: o.st })); return 'ok'; })()` });
  const sw = [0, 1, 2, 3].map(k => { const d = new Date(weNow + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 7 * k); return d.toISOString().slice(0, 10); });
  const weeks = []; for (const w of sw) weeks.push((await api(satpal, 'payReport', { weekEnding: w })).showup);
  const suNow = weeks[0], bs = suNow.bySource, sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
  ok(bs && sum(bs.rows, r => r.week.booked) === suNow.booked && sum(bs.rows, r => r.week.came) === suNow.came && suNow.booked > 0 &&
    JSON.stringify(bs.rows.filter(r => r.week.booked).map(r => [r.source, r.week.booked, r.week.came]).sort()) === JSON.stringify(suNow.sources.map(x => [x.source, x.booked, x.came]).sort()),
    'show-up by source, this week: the sources add up to the card\'s totals (' + suNow.came + ' of ' + suNow.booked + ' came) and match "where they applied"');
  ok(sum(bs.rows, r => r.four.booked) === bs.four.booked && sum(bs.rows, r => r.four.came) === bs.four.came && bs.four.booked === sum(weeks, w => w.booked) && bs.four.came === sum(weeks, w => w.came) &&
    bs.four.booked === suNow.booked + 6 && bs.four.came === suNow.came + 3,
    'the last 4 weeks: the sources add up to its total, which is the four weeks\' cards added together (' + bs.four.came + ' of ' + bs.four.booked + '); 5 weeks back, a Saturday and a cancelled booking don\'t count');
  const ja1 = bs.rows.find(r => r.source === 'Job Ad #1'), ja2 = bs.rows.find(r => r.source === 'Job Ad #2');
  ok(ja1 && ja1.four.booked === 3 && ja1.four.came === 2 && ja1.week.booked === 0 && ja2.four.booked === 1 && ja2.four.came === 0 &&
    bs.rows.every((r, i) => !i || bs.rows[i - 1].week.came > r.week.came || (bs.rows[i - 1].week.came === r.week.came && bs.rows[i - 1].four.came >= r.four.came)),
    'Job Ad #1: 2 of 3 came over the 4 weeks, Job Ad #2: 0 of 1; sorted by who came (this week, then the 4 weeks): ' + bs.rows.map(r => r.source + ' ' + r.week.came + '/' + r.four.came).join(', '));
  // Show-up for admins, on Appts Attended
  const spp = await as(satpal);
  await spp.click('.tabbar button[data-tab=pay]'); await spp.waitForSelector('.showup');
  const sut = await spp.innerText('.showup');
  const srcRows = await spp.$$eval('.susrc tr', l => l.map(tr => [...tr.children].map(td => td.textContent)));
  ok(JSON.stringify(srcRows[0]) === '["","This week","Last 4 weeks"]' && JSON.stringify(srcRows[1]) === '["Source","Booked","Came","%","Booked","Came","%"]' &&
    JSON.stringify(srcRows.find(r => r[0] === 'Job Ad #1')) === '["Job Ad #1","0","0","–","3","2","67%"]' &&
    JSON.stringify(srcRows[srcRows.length - 1].slice(0, 3)) === JSON.stringify(['All', String(suNow.booked), String(suNow.came)]) &&
    JSON.stringify(srcRows[srcRows.length - 1].slice(4, 6)) === JSON.stringify([String(bs.four.booked), String(bs.four.came)]) &&
    await spp.evaluate(() => document.querySelector('.susrc').scrollWidth <= document.querySelector('.showup').clientWidth),
    'on the card: Source | This week (Booked · Came · %) | Last 4 weeks (Booked · Came · %), "Job Ad #1 … 3 · 2 · 67%", and an "All" row with the card\'s totals; it fits a phone');
  ok(/Jess Grace/.test(sut) && /Angad Oshan/.test(sut) && /Teamtailor/.test(sut) && await spp.$('.tabbar button[data-tab=book]') && !(await spp.$('.tabbar button[data-tab=team]')), 'Satpal (admin): the 📅 Show-up card on Appts Attended; Book Appts is a tab to look at (17 Dec), so Team is under his initials');
  await shot(spp, 'b7-showup', true);
  // A week nobody counts for yet (next week, looked at now; a Monday before 10:30 is the same): the card stays, for the 4 weeks by source
  const nextWe = (() => { const d = new Date(weNow + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7); return d.toISOString().slice(0, 10); })();
  const suNext = (await api(satpal, 'payReport', { weekEnding: nextWe })).showup;
  const cardOf = new Function('S', 'h', 'fmt', 'addDays', 'weekEndingOf', 'bookCfg', fnOf('showupCard') + '\nreturn showupCard;')({ me: { today: nextWe } }, x => String(x), x => x, (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }, d => d, () => ({ missed: '10:30' }));
  const nextCard = cardOf(suNext);
  ok(suNext.booked === 0 && suNext.bySource.four.booked === bs.four.booked - 1 && sum(suNext.bySource.rows, r => r.four.booked) === suNext.bySource.four.booked &&
    /nobody counted yet this week/.test(nextCard) && /<td>Job Ad #1<\/td><td>0<\/td><td>0<\/td><td><b>–<\/b><\/td><td class="g2">3<\/td><td>2<\/td>/.test(nextCard) && !/Booked by/.test(nextCard) &&
    cardOf({ rows: [], sources: [], booked: 0, came: 0, bySource: { from: 'a', to: 'b', rows: [], four: { booked: 0, came: 0 } } }) === '',
    'a week with nobody counted yet still shows the card for its 4 weeks by source ("nobody counted yet this week", Job Ad #1 2 of 3); nothing at all in 4 weeks: no card');
  await spp.context().close();

  // On a laptop: WhatsApp's computer app turns pre-filled emojis into "�" (Angad, 23 Oct: Jake's confirmation from the laptop).
  // There the button copies the message and opens the chat empty, to paste in; on a phone the message is pre-filled as before.
  const jake = await api(angad, 'saveBooking', { booking: { first_name: 'Jake', last_name: 'Hill', mobile: '07700900131', slot_date: '2026-10-30' } });
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, permissions: ['clipboard-read', 'clipboard-write'] });
  await dctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, angad);
  const dp = await dctx.newPage(); await dp.goto(APP + 'index.html'); await dp.waitForSelector('.tabbar button[data-tab=book]');
  await dp.click('.tabbar button[data-tab=book]'); await dp.click('[data-bkmode=week]'); await dp.waitForSelector('.bkrow:has-text("Jake Hill")');
  await dp.click('.bkrow:has-text("Jake Hill") .name'); await dp.waitForSelector('#bkc'); await dp.click('#bkc'); await dp.waitForSelector('.bksheet .bksend2 a.btn.wa');
  ok(/opens the chat empty with the message copied: click the message box, press Ctrl\+V, then Send/.test(await dp.innerText('.bksheet .deskpaste')) && !/Opens with this ready/.test(await dp.innerText('#bksent')),
    'on a laptop the sheet says so before you press it: WhatsApp opens empty, press Ctrl+V (Angad, 23 Oct: "the whole details are wiped off")');
  const full = await dp.getAttribute('.bksheet .bksend2 a.btn.wa', 'href');
  await dp.$eval('.bksheet .bksend2 a.btn.wa', a => { a.addEventListener('click', e => { window.__href = a.getAttribute('href'); e.preventDefault(); }); a.click(); });
  await dp.waitForFunction(() => /paste it into WhatsApp/.test((document.getElementById('toast') || {}).textContent || ''));
  const clip = (await dp.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');  // Windows reads it back with \r\n
  ok(await dp.evaluate(() => window.__href) === 'https://wa.me/447700900131' && clip === textOf(full) && /^Hey Jake! 👋/.test(clip) && /📅 \*Friday 30th October · 10:00 AM\*/.test(clip),
    'on a laptop, 💬 WhatsApp copies the message (every emoji intact) and opens the chat empty: "📋 Copied the message: paste it into WhatsApp"');
  await dp.waitForTimeout(3000);
  ok(await dp.getAttribute('.bksheet .bksend2 a.btn.wa', 'href') === full, 'the button keeps its message for next time');
  ok(await dp.isVisible('#pastebar') && /Message copied\. In WhatsApp, click the message box, press Ctrl\+V, then Send\./.test(await dp.innerText('#pastebar')) && await dp.isHidden('#toast'),
    'and after: "Message copied… press Ctrl+V" stays on screen once the toast has gone, for when you come back from an empty chat');
  await shot(dp, 'b8-laptop-paste');
  await dp.click('#pastebar button'); ok(await dp.isHidden('#pastebar'), '"Got it" closes it');
  let jk = null; for (let i = 0; i < 25 && !(jk && jk.confirm_at); i++) { jk = (await api(angad, 'bookingList', {})).items.find(b => b.id === jake.id); if (!jk.confirm_at) await new Promise(r => setTimeout(r, 200)); }
  ok(jk.confirm_via === 'whatsapp' && jk.confirm_by === 'Angad Oshan', 'and it still counts as sent on WhatsApp');
  await dctx.close();

  // A booked person types another mobile than the one on their booking (Angad, 26 Oct: "make sure booked appointments,
  // when they check in, go on the list properly"): today's booking under the same full name, only if it's the only one
  console.log('check-in: a different mobile from the booking');
  await setTime('2026-11-02T09:45:00+00:00');  // Monday
  const form = (nm, mob) => ({ form: { full_name: nm, mobile: mob, email: mob + '@example.com', over18: 'Yes', rtw: 'British or Irish citizen', privacy_ok: true, source: 'Indeed' } });
  const priya = await api(rubal, 'saveBooking', { booking: { first_name: 'Priya', last_name: 'Patel', mobile: '07700900140', slot_date: '2026-11-02', notes: 'Retail background' } });
  const pci = await api('', 'checkin', form('  priya   PATEL ', '07700900199'));
  const pc = await api(angad, 'getCandidate', { id: pci.id }), pb = (await api(rubal, 'bookingList', {})).items.find(b => b.id === priya.id);
  ok(pci.company === 'JUSS' && pc.booker_id === rubalId && pc.booking_id === priya.id && pc.booking_note === 'Retail background' && pb.status === 'came' && pb.candidate_id === pci.id,
    'Priya types 07700900199 (booked as 07700900140): her booking is found by her name, credited to Rubal, the notes from the call, booking → came');
  const other = await api('', 'checkin', form('Priyanka Patel', '07700900198'));
  ok(!(await api(angad, 'getCandidate', { id: other.id })).booking_id, 'someone else (Priyanka Patel, no booking) isn\'t matched to anyone\'s booking');
  await api(jess, 'saveBooking', { booking: { first_name: 'Ali', last_name: 'Khan', mobile: '07700900150', slot_date: '2026-11-02' } });
  await api(angad, 'saveBooking', { booking: { first_name: 'Ali', last_name: 'Khan', mobile: '07700900151', slot_date: '2026-11-02' } });
  const ali = await api('', 'checkin', form('Ali Khan', '07700900152'));
  ok(!(await api(angad, 'getCandidate', { id: ali.id })).booking_id, 'two Ali Khans booked today and a third number: no guessing (by mobile only)');
  await api(jess, 'saveBooking', { booking: { first_name: 'Tom', last_name: 'Reed', mobile: '07700900160', slot_date: '2026-11-03' } });
  const tom = await api('', 'checkin', form('Tom Reed', '07700900161'));
  ok(!(await api(angad, 'getCandidate', { id: tom.id })).booking_id, 'by name only for today\'s bookings (Tom is booked for tomorrow)');
  const benie = await api(jess, 'saveBooking', { booking: { first_name: 'Benie', last_name: 'Bofoya', mobile: '07700900170', slot_date: '2026-11-02' } });
  const beni = await api('', 'checkin', form('Beni Bofoya', '07700900171'));
  ok((await api(angad, 'getCandidate', { id: beni.id })).booking_id === benie.id && (await api(jess, 'bookingList', {})).items.find(b => b.id === benie.id).status === 'came',
    'a name a letter out ("Beni" booked as "Benie", another mobile) still finds today\'s booking (30 Oct: Sitar / Sitara)');
  // Website applicants (Angad, 20 Nov 2026: "Yes, as recommended"). Everyone who sends the Apply form on jussmarketing.co.uk comes onto
  // Book Appts within 5 minutes with a phone alert, and one tap books them as "Website". /dev/site is Vercel's 5-minute read of the
  // website's own list (server/site.js), given the list as the website's table holds it; the same whole list every time, like the real one.
  console.log('website applicants → Book Appts');
  await setTime('2026-11-03T14:00:00+00:00');  // Tuesday 3 Nov, 14:00
  const site = rows => post('/dev/site', { rows }).then(r => r.out);
  const appl = (id, at, first, last, phone, more) => Object.assign({ id, created_at: at, first_name: first, last_name: last, phone, email: first.toLowerCase() + '@example.net',
    visa_status: 'British or Irish citizen', preferred_day: '', availability: 'Immediately', how_heard: 'Instagram', additional_notes: '' }, more || {});
  const webOf = async tok => (await api(tok, 'bundle', {})).applicants;
  const heads = l => l.map(p => p.body.headings.en);
  const tab = async () => { const t = await getJson('/dev/sheet?name=Applicants'); return t.slice(1).map(r => Object.fromEntries(t[0].map((k, i) => [k, r[i] === undefined || r[i] === null ? '' : String(r[i])]))); };
  ok(JSON.stringify(await webOf(jess)) === '[]' && JSON.stringify((await api(satpal, 'bundle', {})).applicants) === '[]' && (await api(fiza, 'bundle', {})).applicants === undefined,
    'before anyone applies: an empty list for the booking team and for Satpal (look-only, who can send the invite), and none at all for a booker');
  // Switch-on: the last month's come in quietly, without anyone the team already got to (a check-in, a booking) or anyone older
  const LIST = [
    appl(101, '2026-09-20T10:00:00Z', 'Too', 'Old', '07700 900401'),
    appl(102, '2026-10-20T11:00:00Z', 'Sam', 'Carter', '07700 900123'),      // checked in on 27 Oct
    appl(103, '2026-10-21T11:00:00Z', 'Priya', 'Patel', '+44 7700 900140'),  // booked on 2 Nov
    appl(104, '2026-10-28T12:00:00Z', 'amira', 'HASSAN', '07700 900402', { visa_status: 'British Citizen' }),
    appl(105, '2026-11-01T22:10:00Z', 'Dev', 'Rao', '+44 7700 900403'),
  ];
  let w0 = (await getJson('/dev/pushes')).length;
  const first = await site(LIST);
  let wp = await pushesSince(w0), at = await tab();
  ok(first.read === 5 && first.added === 0 && first.backfill === 2 && first.known === 2 && first.again === 0 && at.length === 4 && !at.some(a => a.site_id === '101') &&
    JSON.stringify(at.filter(a => a.status === 'closed').map(a => [a.site_id, a.closed_why])) === '[["102","Already in the app"],["103","Already in the app"]]',
    'switch-on: of the last month\'s 5, the 2 with no record in the app come in; the one who checked in and the one already booked don\'t; 6 weeks old never does');
  ok(heads(to(wp, jessId)).join() === '🌐 2 earlier website applicants to try' && heads(to(wp, rubalId)).join() === '🌐 2 earlier website applicants to try' && !to(wp, angadId).length &&
    to(wp, jessId)[0].body.contents.en === 'Amira, Dev applied on the website in the last month and the app had no record of any of them. Try each once, and close anyone you\'ve already spoken to.' &&
    /\?c=bookweb$/.test(to(wp, jessId)[0].body.web_url), 'one summary alert to the callers (Jess, Rubal), not one each: "' + heads(to(wp, jessId)).join() + '"; it opens Book Appts');
  w0 = (await getJson('/dev/pushes')).length;
  const twice = await site(LIST);
  ok(twice.read === 5 && twice.added + twice.backfill + twice.known + twice.again === 0 && !(await pushesSince(w0)).length && (await tab()).length === 4,
    '5 minutes later, the same list: nobody comes in twice (each application\'s own number is kept) and nobody is alerted again');
  // Someone applies now: on the list and on the callers' phones straight away
  LIST.push(appl(106, '2026-11-03T14:00:00Z', 'sam', 'taylor', '07700 900404', { visa_status: 'Visa with the right to work (Graduate, Skilled Worker, dependant…)', preferred_day: 'Thursday',
    availability: 'Within 1 week', additional_notes: 'Can do evenings too' }));
  w0 = (await getJson('/dev/pushes')).length;
  const live = await site(LIST);
  wp = await pushesSince(w0);
  const sj = to(wp, jessId)[0];
  ok(live.added === 1 && sj && sj.body.headings.en === '🌐 New website applicant: Sam' && sj.body.contents.en === 'Could come Thursday · Visa with the right to work. Tap to call and book.' &&
    /\?c=bookweb$/.test(sj.body.web_url) && to(wp, rubalId).length === 1 && !to(wp, angadId).length,
    'Sam applies → Jess and Rubal: "' + (sj ? sj.body.headings.en + ' | ' + sj.body.contents.en : 'none') + '" (first name and the day he picked; no mobile, no email)');
  let wl = await webOf(jess);
  ok(JSON.stringify(wl.map(a => [a.first_name + ' ' + a.last_name, a.mobile, a.applied_at, a.backfill])) ===
      JSON.stringify([['Sam Taylor', '07700900404', '2026-11-03 14:00', false], ['Dev Rao', '07700900403', '2026-11-01 22:10', true], ['Amira Hassan', '07700900402', '2026-10-28 12:00', true]]) &&
    wl[0].email === 'sam@example.net' && wl[0].preferred_day === 'Thursday' && wl[0].can_start === 'Within 1 week' && wl[0].note === 'Can do evenings too' &&
    wl.every(a => !('site_id' in a) && !('_row' in a) && !('alert_at' in a)),
    'the booking team\'s list: newest first, names tidied, mobiles as 07…, what they said on the form');
  const failed = (await post('/dev/site', { fail: 'relation "jsite.applications" does not exist' })).out;
  ok(/does not exist/.test(failed.error) && (await webOf(jess)).length === 3, 'the website\'s list can\'t be read (database busy; a test copy with no list): it says so, nothing changes, and it\'s read again in 5 minutes');
  const wlog = await getJson('/dev/sheet?name=Log');
  ok(wlog.some(r => r[1] === 'Website' && r[2] === 'web_applicants' && r[4] === '2 from before switch-on · 2 already in the app') && wlog.some(r => r[2] === 'alert' && /^🌐 New website applicant: Sam → /.test(r[4])) &&
    !/0770090040\d|example\.net/.test(JSON.stringify(wlog)), 'the Log says how many came in and who was alerted, by first name: never an applicant\'s mobile or email');
  // One working hour with no call logged and no booking: once, to the callers and to Angad
  w0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-03T14:59:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const soon = heads(await pushesSince(w0)).filter(t => /^⏰/.test(t));
  await setTime('2026-11-03T15:01:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  wp = (await pushesSince(w0)).filter(p => /^⏰/.test(p.body.headings.en));
  ok(!soon.length && heads(to(wp, angadId)).join() === '⏰ Sam applied an hour ago' && to(wp, angadId)[0].body.contents.en === 'On the website. No call logged and not booked yet. Tap to call.' &&
    to(wp, jessId).length === 1 && to(wp, rubalId).length === 1, 'an hour on, nobody has called or booked Sam → Jess, Rubal and Angad: "⏰ Sam applied an hour ago" (nothing at 59 minutes)');
  w0 = (await getJson('/dev/pushes')).length;
  await post('/dev/run', { fn: 'keepWarm' }); await setTime('2026-11-03T16:30:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!heads(await pushesSince(w0)).some(t => /^⏰|^🌐/.test(t)), 'that alert goes once, never a nag; and never for the ones from before switch-on');
  const dev = wl.find(a => a.first_name === 'Dev');
  const tried = await api(rubal, 'applicantAction', { id: dev.id, act: 'tried' });
  ok(tried.tries === 1 && tried.tried_by === 'Rubal Oshan' && /^2026-11-03 16:30/.test(tried.tried_at) && tried.status === 'new' && (await webOf(jess)).length === 3 &&
    await refused(fiza, 'applicantAction', { id: dev.id, act: 'tried' }) === 'Only the booking team can do that.' && await refused(rubal, 'applicantAction', { id: 'nope', act: 'tried' }) === 'They\'re no longer on the list. Pull down to refresh.',
    'No answer: Dev stays on the list with who tried and when; only the booking team can');
  // The same mobile applies again: one person, not two
  await setTime('2026-11-03T16:45:00+00:00');
  LIST.push(appl(109, '2026-11-03T16:40:00Z', 'Sam', 'Taylor', '07700900404', { availability: '', additional_notes: 'Any update?' }));
  w0 = (await getJson('/dev/pushes')).length;
  const again = await site(LIST);
  wl = await webOf(jess);
  ok(again.again === 1 && again.added === 0 && !(await pushesSince(w0)).length && wl.length === 3 && wl[0].first_name === 'Sam' && wl[0].again_at === '2026-11-03 16:40' && wl[0].note === 'Any update?' &&
    wl[0].preferred_day === 'Thursday' && wl[0].can_start === 'Within 1 week', 'Sam sends the form again: still one Sam on the list ("applied again", his newer message), no second alert');
  // Overnight: on the list at once, the phones at 08:00, together
  await setTime('2026-11-03T22:45:00+00:00');
  LIST.push(appl(107, '2026-11-03T22:30:00Z', 'Lena', 'Fox', '07700 900405', { preferred_day: 'As soon as possible' }), appl(108, '2026-11-03T22:40:00Z', 'Omar', 'Aziz', '+353 87 123 4567'));
  w0 = (await getJson('/dev/pushes')).length;
  const night = await site(LIST);
  const late = (await pushesSince(w0)).length, onList = (await webOf(jess)).length;
  await setTime('2026-11-04T07:55:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const early = heads(await pushesSince(w0)).filter(t => /^🌐/.test(t));
  await setTime('2026-11-04T08:02:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  wp = (await pushesSince(w0)).filter(p => /^🌐/.test(p.body.headings.en));
  ok(night.added === 2 && !late && onList === 5 && !early.length && heads(to(wp, jessId)).join() === '🌐 2 website applicants to call' &&
    to(wp, jessId)[0].body.contents.en === 'Lena, Omar applied on the website. Tap to call and book them.' && to(wp, rubalId).length === 1 && !to(wp, angadId).length,
    'two apply at 22:30: on the list straight away, no phone buzzes at night; at 08:00 one alert for both: "🌐 2 website applicants to call"');
  await setTime('2026-11-04T08:30:00+00:00');
  LIST.push(appl(110, '2026-11-04T08:30:00Z', 'Leah', 'Brown', '07700 900126', { preferred_day: 'Wednesday' }));  // she came in on 29 Oct
  w0 = (await getJson('/dev/pushes')).length;
  await site(LIST);
  wp = await pushesSince(w0);
  ok(heads(to(wp, rubalId)).join() === '🌐 New website applicant: Leah' && to(wp, rubalId)[0].body.contents.en === 'Could come Wednesday · British or Irish citizen. Tap to call and book.',
    'in the day each one has an alert of their own: "' + heads(to(wp, rubalId)).join() + '"');
  w0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-04T10:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  wp = (await pushesSince(w0)).filter(p => /^⏰/.test(p.body.headings.en));
  ok(heads(to(wp, angadId)).join() === '⏰ 3 website applicants still waiting' && to(wp, angadId)[0].body.contents.en === 'Lena, Omar, Leah: no call logged and not booked yet. Tap to call.' &&
    to(wp, jessId).length === 1 && to(wp, rubalId).length === 1,
    'the working hour runs from 09:00: at 10:05 the three still waiting go in one alert, to the callers and Angad ("' + heads(to(wp, angadId)).join() + '")');
  // Booked another way meanwhile (Megan, in Hyrre): the list says so
  await post('/dev/eval', { js: `(() => { appendRow('Bookings', { id: 'hyweb1', created_at: nowStr(), booked_by_id: 'hyrremegan', booked_by: 'Megan Hyrre', first_name: 'Lena', last_name: 'Fox',
    mobile: '07700900405', source: 'Hirematic', notes: '', slot_date: '2026-11-05', slot_time: '10:00', company: 'JUSS', status: 'booked' }); return 'ok'; })()` });
  wl = await webOf(rubal);
  ok(JSON.stringify(wl.map(a => a.first_name)) === '["Leah","Omar","Lena","Sam","Dev","Amira"]' && JSON.stringify(wl.find(a => a.first_name === 'Lena').booked_for) === '{"slot_date":"2026-11-05","by":"Megan Hyrre"}' &&
    wl.find(a => a.first_name === 'Leah').came_on === '2026-10-29' && !wl.find(a => a.first_name === 'Sam').came_on && wl.find(a => a.first_name === 'Omar').mobile === '+353871234567',
    'the list knows who\'s already booked another way (Lena, by Megan), who has been in before (Leah, 29 Oct), and keeps a number from abroad as typed');

  // The card, on Rubal's phone, from the alert's tap
  await setTime('2026-11-04T10:10:00+00:00');  // Wednesday
  const rp = await as(rubal, APP + 'index.html?c=bookweb');
  await rp.waitForSelector('#webcard .webrow');
  const cardNames = () => rp.$$eval('#webcard .webrow .name', l => l.map(x => x.firstChild.textContent.trim()));
  const rowText = n => rp.innerText('.webrow:has-text("' + n + '")');
  ok(/Book Appts/.test(await rp.textContent('#abTitle')) && JSON.stringify(await cardNames()) === '["Leah Brown","Omar Aziz","Lena Fox","Sam Taylor","Dev Rao","Amira Hassan"]' &&
    await rp.textContent('#webcard .webn') === '5' && await rp.textContent('.tabbar button[data-tab=book] .tbadge') === '5' && await rp.evaluate(() => document.querySelector('#page').firstElementChild.id === 'webcard'),
    'the alert opens Book Appts: "🌐 Website applicants to call" is the top card, newest first, 5 to call (the same number on the tab; Lena is already booked)');
  const samT = await rowText('Sam Taylor');
  ok(/yesterday 14:00/.test(samT) && /Could come Thursday · can start within 1 week · heard: Instagram/.test(samT) && /07700900404 · sam@example\.net/.test(samT) && /💬 Any update\?/.test(samT) &&
    /Visa with the right to work/.test(samT) && !/Graduate/.test(samT) && /↩️ Applied again yesterday 16:40/.test(samT) && /📅 Book Thu 5 Nov · 10:00/.test(samT) &&
    /Other day/.test(samT) && /No answer/.test(samT) && /Not going ahead/.test(samT),
    'Sam\'s row: when he applied, the day he picked, when he can start, his message, his right to work, "applied again", and 📅 Book Thu 5 Nov · 10:00');
  const samInv = await rp.getAttribute('.webrow:has-text("Sam Taylor") .webbtns a.btn.wa', 'href');
  ok(await rp.getAttribute('.webrow:has-text("Sam Taylor") .webbtns a.btn.ghost', 'href') === 'tel:07700900404' && /^https:\/\/wa\.me\/447700900404\?text=/.test(samInv) &&
    textOf(samInv) === 'Hey Sam! 👋 Thanks for applying to JUSS Marketing — we’ve got your application 🙌\n' +
      'We’d love to meet you face to face.\n' +
      'We’re holding appointments this week:\n' +
      '📅 Thursday 5th November · 10:00 AM\n' +
      '📅 Friday 6th November · 10:00 AM\n' +
      'Which suits you?\n' +
      'Reply 1 for Thursday\n' +
      'or\n' +
      '2 for Friday and we’ll book you in ✅\n\n' +
      '— Rubal, JUSS Marketing',
    '📞 Call rings his mobile; 💬 WhatsApp carries the invite (31 Dec): application received, the next two open days, reply 1 or 2, signed by whoever sends it');
  const stp = await as(satpal, APP + 'index.html?c=bookweb');
  await stp.waitForSelector('#webcard .webrow');
  const stWa = await stp.getAttribute('.webrow:has-text("Sam Taylor") a.btn.wa', 'href');
  ok(await stp.getAttribute('.webrow:has-text("Sam Taylor") .webbtns a.btn.ghost', 'href') === 'tel:07700900404' && /^https:\/\/wa\.me\/447700900404\?text=/.test(stWa) &&
    /applying to JUSS Marketing/.test(textOf(stWa)) && /— Satpal, JUSS Marketing$/.test(textOf(stWa)) &&
    !(await stp.$('.webrow:has-text("Sam Taylor") [data-webbook]')) && !(await stp.$('.webrow:has-text("Sam Taylor") [data-webtry]')) && !(await stp.$('.webrow:has-text("Sam Taylor") [data-webno]')) &&
    !(await stp.$('.webrow:has-text("Sam Taylor") [data-webday]')) && !(await stp.$('#webcard [data-webdone]')),
    'Satpal (look-only) sees the applicants card with 📞 Call and 💬 WhatsApp (signed Satpal), but no Book / Other day / No answer / Not going ahead / Take off');
  await stp.context().close();
  const leahT = await rowText('Leah Brown'), omarT = await rowText('Omar Aziz'), lenaT = await rowText('Lena Fox'), devT = await rowText('Dev Rao'), amiraT = await rowText('Amira Hassan');
  ok(/1 h ago/.test(leahT) && /Could come Wednesday/.test(leahT) && /📅 Book Wed 11 Nov · 10:00/.test(leahT) && /⚠️ Came in Thu 29 Oct/.test(leahT),
    'Leah picked Wednesday and today is Wednesday: the button books next Wednesday, never today; "⚠️ Came in Thu 29 Oct" says she\'s been in before');
  ok(/Check the number/.test(omarT) && /📅 Fix the number and book/.test(omarT) && /\+353871234567/.test(omarT), 'Omar\'s number isn\'t a UK mobile: "⚠️ Check the number", and his button opens the form to put it right');
  ok(/Already booked for Thu 5 Nov \(by Megan\)\. Nothing to do\./.test(lenaT) && /Take off this list/.test(lenaT) && !/Book Thu/.test(lenaT) && !/No answer/.test(lenaT),
    'Lena: "📅 Already booked for Thu 5 Nov (by Megan). Nothing to do." and no Book button');
  ok(/Sun 1 Nov/.test(devT) && /📵 Tried Tue 3 Nov 16:30 · Rubal/.test(devT) && /Wed 28 Oct/.test(amiraT) && /✅ British Citizen/.test(amiraT) && /📅 Book Thu 5 Nov · 10:00/.test(amiraT),
    'Dev: "📵 Tried Tue 3 Nov 16:30 · Rubal"; Amira (no day picked): the next weekday, Thu 5 Nov');
  await shot(rp, 'b9-website-applicants', true);
  await rp.click('.webrow:has-text("Lena Fox") [data-webdone]');
  await rp.waitForFunction(() => !/Lena Fox/.test(document.querySelector('#page').textContent));
  ok((await tab()).find(a => a.first_name === 'Lena').closed_why === 'Already booked' && await rp.textContent('#webcard .webn') === '5', '✓ Take off this list → Lena is off it ("Already booked"); still 5 to call');
  await rp.click('.webrow:has-text("Leah Brown") [data-webtry]');
  await rp.waitForSelector('.webrow:has-text("Leah Brown") .pill:has-text("Tried")');
  ok(/📵 Tried 10:10 · Rubal/.test(await rowText('Leah Brown')) && /No answer logged\. Leah stays on the list\./.test(await rp.textContent('#toast')) && await rp.textContent('#webcard .webn') === '5',
    'No answer → "📵 Tried 10:10 · Rubal" on her row; she stays on the list');
  await rp.click('.webrow:has-text("Amira Hassan") [data-webno]'); await rp.waitForSelector('.bksheet [data-why]');
  const whys = await rp.$$eval('.bksheet [data-why]', l => l.map(x => x.textContent));
  await shot(rp, 'b9-not-going-ahead');
  await rp.click('.bksheet [data-why="Not suitable"]');
  await rp.waitForFunction(() => !document.querySelector('.sheet-back') && !/Amira Hassan/.test(document.querySelector('#page').textContent));
  at = await tab();
  ok(JSON.stringify(whys) === '["Not interested","Not suitable","Can\'t reach them"]' && at.find(a => a.first_name === 'Amira').closed_why === 'Not suitable' && at.find(a => a.first_name === 'Amira').closed_by === 'Rubal Oshan' &&
    await rp.textContent('#webcard .webn') === '4', 'Not going ahead → why (not interested · not suitable · can\'t reach them) → off the list, and who closed it is kept');
  await rp.click('.webrow:has-text("Omar Aziz") [data-webbook]'); await rp.waitForSelector('.bksheet #bkfn');
  ok(/From the website · Omar Aziz/i.test(await rp.innerText('.bksheet .label')) && await rp.inputValue('#bkfn') === 'Omar' && await rp.inputValue('#bkmob') === '+353871234567' &&
    await rp.$('.bksheet .chips[data-name=bksrc] .chip.on:has-text("Website")'), 'his button (and "Other day") opens the usual booking form, filled in: "From the website · Omar Aziz", where they applied: Website');
  await rp.fill('#bkmob', '07700 900406'); await rp.click('[data-day="2026-11-05"]'); await rp.click('#bksave'); await rp.waitForSelector('.waprev');
  const omarB = (await api(rubal, 'bookingList', {})).items.find(b => b.first_name === 'Omar');
  ok(omarB.source === 'Website' && omarB.mobile === '07700900406' && omarB.slot_date === '2026-11-05' && omarB.booked_by === 'Rubal Oshan' && /Hey Omar! 👋/.test(await rp.innerText('.waprev')),
    'number put right, Thursday picked → booked as "Website" by Rubal, his confirmation ready');
  await rp.click('#bkdone'); await rp.waitForFunction(() => !document.querySelector('.sheet-back'));
  await rp.click('.webrow:has-text("Sam Taylor") [data-webbook]'); await rp.waitForSelector('.waprev');
  const samB = (await api(rubal, 'bookingList', {})).items.find(b => b.first_name === 'Sam' && b.last_name === 'Taylor');
  const samHref = await rp.getAttribute('.bksheet a.btn.wa', 'href');
  ok(samB.source === 'Website' && samB.slot_date === '2026-11-05' && samB.booked_by_id === rubalId && /✅ Sam Taylor is booked · Thursday 5th November, 10:00 AM/.test(await rp.innerText('.bksheet')),
    'one tap on 📅 Book Thu 5 Nov · 10:00 → Sam is booked for Thursday, by Rubal, where he applied: Website');
  ok(/^https:\/\/wa\.me\/447700900404\?text=/.test(samHref) && textOf(samHref) === CONFIRM_SAM.replace('Tuesday 27th October', 'Thursday 5th November').replace('Jess Grace', 'Rubal Oshan')
    .replace('{LINK}', PUBLIC + 'booked.html?t=' + samB.confirm_token + '&n=Sam&d=2026-11-05'), 'and what\'s ready to send is the usual confirmation, word for word, signed by whoever tapped');
  await shot(rp, 'b9-website-booked');
  await rp.click('#bkdone'); await rp.waitForFunction(() => !document.querySelector('.sheet-back'));
  ok(JSON.stringify(await cardNames()) === '["Leah Brown","Dev Rao"]' && await rp.textContent('.tabbar button[data-tab=book] .tbadge') === '2', 'booked = off the list: Leah and Dev are left, 2 on the tab');
  await rp.click('#bknext'); await rp.waitForFunction(() => /Thursday 5 November/.test(document.querySelector('.bknav').textContent));
  ok(/booked by Rubal · Website/.test(await rp.innerText('.bkrow:has-text("Sam Taylor")')), 'and he\'s on Thursday\'s list like any booking: "booked by Rubal · Website"');
  await rp.context().close();
  // Booked from the usual form instead: off the list too, with the source the form gave. A cancelled booking puts them back on it
  const devB = await api(jess, 'saveBooking', { booking: { first_name: 'Dev', last_name: 'Rao', mobile: '07700900403', slot_date: '2026-11-05', source: 'Indeed' } });
  ok(devB.source === 'Indeed' && !(await webOf(jess)).some(a => a.first_name === 'Dev') && (await tab()).find(a => a.first_name === 'Dev').booking_id === devB.id,
    'Jess books Dev from "📅 Book a presentation" instead: he leaves the list too (where he applied stays what she picked)');
  await api(rubal, 'bookingAction', { id: samB.id, act: 'cancel' });
  const samA = (await webOf(rubal)).find(a => a.first_name === 'Sam');
  const samB2 = samA && await api(jess, 'saveBooking', { booking: { first_name: 'Sam', last_name: 'Taylor', mobile: '07700900404', slot_date: '2026-11-05', source: 'Teamtailor', applicant_id: samA.id } });
  ok(!!samA && samB2.source === 'Website' && samB2.booked_by === 'Jess Grace' && !(await webOf(jess)).some(a => a.first_name === 'Sam'),
    'a booking made from the list and cancelled (a mis-tap; they pulled out): back on the list; booked again from it → "Website" again');
  // Which city (Angad, 29 Dec 2026). The website's form asks which office. Since 30 Dec 2026 this app is for Slough only: the timer
  // reads Slough's applications alone (server/site.js; backend.js checks that), so no row for another office arrives. These checks
  // hand the app such a row directly, to keep the second lock tested: it is marked, alerted with its city, and is never booked into
  // Slough's 10:00 by one tap. (/dev/run webAlerts, not keepWarm: only the applicants' alerts are wanted at these times.)
  await setTime('2026-11-04T11:00:00+00:00');
  LIST.push(appl(111, '2026-11-04T11:00:00Z', 'cerys', 'evans', '07700 900407', { city: 'cardiff' }));
  w0 = (await getJson('/dev/pushes')).length;
  const wc_cardiff = await site(LIST);
  wp = await pushesSince(w0);
  const wc_cj = to(wp, jessId)[0];
  wl = await webOf(jess);
  const wc_cerys = wl.find(a => a.first_name === 'Cerys'), wc_leahA = wl.find(a => a.first_name === 'Leah');
  ok(wc_cardiff.added === 1 && wc_cj && wc_cj.body.headings.en === '🌐 New website applicant: Cerys (Cardiff)' && wc_cj.body.contents.en === 'For the Cardiff office · British or Irish citizen. Tap to call.' &&
    to(wp, rubalId).length === 1 && !to(wp, angadId).length && wc_cerys.city === 'Cardiff' && wc_leahA.city === '' && (await api(jess, 'me')).book.webHome === 'Slough',
    'Cerys applies for Cardiff → the same callers: "' + (wc_cj ? wc_cj.body.headings.en + ' | ' + wc_cj.body.contents.en : 'none') + '" (the city, and never "book"); an applicant from before the form asked has no city');
  const wc_tapMsg = await refused(rubal, 'saveBooking', { booking: { first_name: 'Cerys', last_name: 'Evans', mobile: '07700900407', slot_date: '2026-11-05', source: 'Website', applicant_id: wc_cerys.id } });
  ok(wc_tapMsg === 'Cerys applied for Cardiff, not Slough. Close the app and open it again: their row says what to do.' && (await webOf(jess)).some(a => a.first_name === 'Cerys') &&
    !(await api(rubal, 'bookingList', {})).items.some(b => b.first_name === 'Cerys'),
    'one tap from a phone still on the old app is refused for her: "' + wc_tapMsg + '"; she stays on the list, nothing is booked');
  w0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-04T12:01:00+00:00'); await post('/dev/run', { fn: 'webAlerts' });
  wp = (await pushesSince(w0)).filter(p => /^⏰/.test(p.body.headings.en));
  ok(heads(to(wp, angadId)).join() === '⏰ Cerys applied an hour ago' && to(wp, angadId)[0].body.contents.en === 'On the website, for Cardiff. No call logged yet. Tap to call.' && to(wp, jessId).length === 1 && to(wp, rubalId).length === 1,
    'an hour on with no call logged → the callers and Angad, once: "⏰ Cerys applied an hour ago · On the website, for Cardiff. No call logged yet. Tap to call."');
  // She has agreed to come to Slough instead: the form opened from her row says so, and that one is let through. Cancelled: back on the list
  const wc_cerysB = await api(rubal, 'saveBooking', { booking: { first_name: 'Cerys', last_name: 'Evans', mobile: '07700900407', slot_date: '2026-11-06', source: 'Website', applicant_id: wc_cerys.id, city_ok: true } });
  const wc_goneC = !(await webOf(jess)).some(a => a.first_name === 'Cerys');
  await api(rubal, 'bookingAction', { id: wc_cerysB.id, act: 'cancel' });
  ok(wc_cerysB.source === 'Website' && wc_cerysB.slot_date === '2026-11-06' && wc_goneC && (await webOf(jess)).find(a => a.first_name === 'Cerys').city === 'Cardiff',
    '"Book into Slough instead" (she\'d rather come here) books her as "Website" like anyone; that booking cancelled → she\'s back on the list, still marked Cardiff');
  const wc_wcp = await as(jess, APP + 'index.html?c=bookweb');
  await wc_wcp.waitForSelector('#webcard .webrow');
  const wc_cT = await wc_wcp.innerText('.webrow:has-text("Cerys Evans")'), wc_lT = await wc_wcp.innerText('.webrow:has-text("Leah Brown")');
  ok(await wc_wcp.textContent('.webrow:has-text("Cerys Evans") .pill.city') === '📍 Cardiff' && /Applied for Cardiff, not Slough\. Call them as usual\. They aren't booked into Slough's 10:00 from here\./.test(wc_cT) &&
    /✅ Sorted for Cardiff/.test(wc_cT) && !/📅 Book/.test(wc_cT) && !(await wc_wcp.$('.webrow:has-text("Cerys Evans") [data-webbook]')) && /Book into Slough instead/.test(wc_cT) && /No answer/.test(wc_cT) && /Not going ahead/.test(wc_cT) &&
    await wc_wcp.getAttribute('.webrow:has-text("Cerys Evans") .webbtns a.btn.ghost', 'href') === 'tel:07700900407',
    'her row on the card: "📍 Cardiff", 📞 Call and 💬 WhatsApp as usual, no one-tap booking; "✅ Sorted for Cardiff" in its place, and "Book into Slough instead"');
  ok(await wc_wcp.getAttribute('.webrow:has-text("Cerys Evans") .webbtns a.btn.wa', 'href') === 'https://wa.me/447700900407',
    'an away applicant\'s 💬 WhatsApp stays empty: their office isn\'t booked from here, so no two-date invite with our dates');
  ok(/📅 Book Wed 11 Nov · 10:00/.test(wc_lT) && /Other day/.test(wc_lT) && !(await wc_wcp.$('.webrow:has-text("Leah Brown") .pill.city')) && !/Sorted for/.test(wc_lT) &&
    /Someone who applied for another office is yours to call too/.test(await wc_wcp.innerText('#webcard > .hint')) && await wc_wcp.textContent('.tabbar button[data-tab=book] .tbadge') === '2',
    'Leah\'s row is as it always was (📅 Book Wed 11 Nov · 10:00); the card says anyone for another office is theirs to call too; 2 to call on the tab');
  await shot(wc_wcp, 'b9-website-cardiff', true);
  await wc_wcp.click('.webrow:has-text("Cerys Evans") [data-webday]'); await wc_wcp.waitForSelector('.bksheet #bkfn');
  ok(/From the website · Cerys Evans · applied for Cardiff/i.test(await wc_wcp.innerText('.bksheet .label')) && await wc_wcp.inputValue('#bkfn') === 'Cerys', '"Book into Slough instead" opens the usual form, which says where she applied for: "From the website · Cerys Evans · applied for Cardiff"');
  await wc_wcp.click('#bkdone'); await wc_wcp.waitForFunction(() => !document.querySelector('.sheet-back'));
  await wc_wcp.click('.webrow:has-text("Cerys Evans") [data-webaway]');
  await wc_wcp.waitForFunction(() => !/Cerys Evans/.test(document.querySelector('#page').textContent));
  at = await tab();
  ok(at.find(a => a.first_name === 'Cerys').closed_why === 'Sorted for Cardiff' && at.find(a => a.first_name === 'Cerys').closed_by === 'Jess Grace' && at.find(a => a.first_name === 'Cerys').city === 'Cardiff' &&
    /Cerys is off the list · sorted for Cardiff/.test(await wc_wcp.textContent('#toast')) && await wc_wcp.textContent('.tabbar button[data-tab=book] .tbadge') === '1',
    '✅ Sorted for Cardiff → she\'s off the list ("Sorted for Cardiff", by Jess); 1 left to call');
  await wc_wcp.context().close();
  // Two at once, one for each office: one alert, which says who is for Cardiff
  await setTime('2026-11-04T12:30:00+00:00');
  LIST.push(appl(112, '2026-11-04T12:28:00Z', 'Gwen', 'Price', '07700 900408', { city: 'Cardiff' }), appl(113, '2026-11-04T12:29:00Z', 'Tom', 'Reed', '07700 900409', { city: 'Slough' }));
  w0 = (await getJson('/dev/pushes')).length;
  await site(LIST);
  wp = await pushesSince(w0);
  wl = await webOf(jess);
  const wc_gwen = wl.find(a => a.first_name === 'Gwen'), wc_tom = wl.find(a => a.first_name === 'Tom');
  ok(heads(to(wp, jessId)).join() === '🌐 2 website applicants to call' && to(wp, jessId)[0].body.contents.en === 'Gwen, Tom applied on the website (Gwen for Cardiff). Tap to call and book them.' &&
    wc_gwen.city === 'Cardiff' && wc_tom.city === 'Slough', 'two apply together, Gwen for Cardiff and Tom for Slough: "' + to(wp, jessId)[0].body.contents.en + '"');
  const wc_tomB = await api(jess, 'saveBooking', { booking: { first_name: 'Tom', last_name: 'Reed', mobile: '07700900409', slot_date: '2026-11-09', source: 'Website', applicant_id: wc_tom.id } });
  await api(jess, 'bookingAction', { id: wc_tomB.id, act: 'cancel' });
  await api(jess, 'applicantAction', { id: wc_tom.id, act: 'close', why: 'Sorted for Cardiff' });
  await api(jess, 'applicantAction', { id: wc_gwen.id, act: 'close', why: 'Sorted for Cardiff' });
  at = await tab();
  ok(wc_tomB.source === 'Website' && wc_tomB.slot_date === '2026-11-09' && at.find(a => a.first_name === 'Tom').closed_why === 'Other' && at.find(a => a.first_name === 'Gwen').closed_why === 'Sorted for Cardiff' &&
    JSON.stringify((await webOf(jess)).map(a => a.first_name)) === '["Leah"]',
    'someone who picked Slough is booked in one tap as before, and "Sorted for Cardiff" is only ever written on someone who applied for Cardiff');
  // Link's own website (Angad, 30 Dec 2026: on linkmarketing.org.uk "there should be two options: Slough, Manchester… and all the
  // applications should come into the J&L recruitment app"). Its list is read beside the JUSS website's. Its people come onto the same
  // card, to the same callers, marked LINK; booked from the card they are a LINK booking; someone who picked Manchester is marked and
  // is never booked into Slough's 10:00 in one tap. A Link application and a JUSS one with the same number are two people.
  await setTime('2026-11-04T13:00:00+00:00');
  const lappl = (id, at, first, last, phone, more) => Object.assign({ id, created_at: at, first_name: first, last_name: last, phone, email: first.toLowerCase() + '@example.net',
    visa_status: 'British Citizen', availability: '1week', source: 'instagram', message: '', city: 'Slough' }, more || {});
  const LINK = [lappl(112, '2026-11-04T12:58:00Z', 'Lina', 'Khan', '07700 900420')];
  const siteL = () => post('/dev/site', { rows: LIST, link: LINK }).then(r => r.out);
  w0 = (await getJson('/dev/pushes')).length;
  const ln1 = await siteL();
  wp = await pushesSince(w0);
  const ln_j = to(wp, jessId)[0];
  const ln_lina = (await webOf(jess)).find(a => a.first_name === 'Lina'), ln_row = (await tab()).find(a => a.first_name === 'Lina');
  ok(ln1.added === 1 && ln1.link === 1 && ln_j && ln_j.body.headings.en === '🌐 New website applicant: Lina (Link)' && ln_j.body.contents.en === 'On the Link website · British Citizen. Tap to call and book.' &&
    to(wp, rubalId).length === 1 && !to(wp, angadId).length && ln_lina && ln_lina.site === 'LINK' && ln_lina.city === 'Slough' && ln_lina.can_start === 'Within 1 week' && ln_lina.how_heard === 'Instagram' &&
    ln_row.site_id === 'L112' && (await tab()).filter(a => a.site_id === '112').length === 1 && (await tab()).filter(a => a.site === 'LINK').length === 1,
    'Lina applies on the Link website → the same callers: "' + (ln_j ? ln_j.body.headings.en + ' | ' + ln_j.body.contents.en : 'none') + '"; she is on the card marked LINK (kept as L112: the JUSS website\'s number 112 is someone else)');
  const lkp = await as(jess, APP + 'index.html?c=bookweb');
  await lkp.waitForSelector('.webrow:has-text("Lina Khan") a.btn.wa');
  const linaInv = textOf(await lkp.getAttribute('.webrow:has-text("Lina Khan") a.btn.wa', 'href'));
  ok(/^Hey Lina! 👋 Thanks for applying to LINK Marketing — we’ve got your application/.test(linaInv) && /📅 Thursday 5th November · 10:00 AM\n📅 Friday 6th November · 10:00 AM/.test(linaInv) && /— Jess, LINK Marketing$/.test(linaInv),
    'a Link-website applicant\'s invite is Link Marketing\'s, signed by the sender (Jess): the trail matches where they applied');
  await lkp.context().close();
  const ln_b = await api(jess, 'saveBooking', { booking: { first_name: 'Lina', last_name: 'Khan', mobile: '07700900420', slot_date: '2026-11-09', source: 'Website', applicant_id: ln_lina.id } });
  ok(ln_b.company === 'LINK' && ln_b.source === 'Website' && wc_tomB.company === 'JUSS' && !(await webOf(jess)).some(a => a.first_name === 'Lina'),
    'one tap books her into the 10:00 as a LINK booking from the "Website" (her confirmation, reminder and page are Link Marketing\'s); a JUSS website applicant\'s booking is JUSS\'s as before');
  await api(jess, 'bookingAction', { id: ln_b.id, act: 'cancel' });
  await api(jess, 'applicantAction', { id: ln_lina.id, act: 'close', why: 'Not interested' });
  // …and someone who picked Manchester on Link's form
  LINK.push(lappl(113, '2026-11-04T13:03:00Z', 'Manny', 'Shah', '07700 900421', { city: 'Manchester' }));
  await setTime('2026-11-04T13:05:00+00:00');
  w0 = (await getJson('/dev/pushes')).length;
  const ln2 = await siteL();
  wp = await pushesSince(w0);
  const ln_mj = to(wp, jessId)[0], ln_manny = (await webOf(jess)).find(a => a.first_name === 'Manny');
  const ln_tap = await refused(rubal, 'saveBooking', { booking: { first_name: 'Manny', last_name: 'Shah', mobile: '07700900421', slot_date: '2026-11-09', source: 'Website', applicant_id: ln_manny.id } });
  ok(ln2.added === 1 && ln_mj && ln_mj.body.headings.en === '🌐 New website applicant: Manny (Link · Manchester)' && ln_mj.body.contents.en === 'On the Link website, for the Manchester office · British Citizen. Tap to call.' &&
    ln_manny.city === 'Manchester' && ln_manny.site === 'LINK' && ln_tap === 'Manny applied for Manchester, not Slough. Close the app and open it again: their row says what to do.',
    'Manny picks Manchester on the Link website: "' + (ln_mj ? ln_mj.body.headings.en + ' | ' + ln_mj.body.contents.en : 'none') + '"; marked Manchester, never booked into Slough\'s 10:00 in one tap');
  await api(jess, 'applicantAction', { id: ln_manny.id, act: 'close', why: 'Sorted for Manchester' });
  const ln3 = await siteL();
  at = await tab();
  ok(ln3.added + ln3.backfill + ln3.again + ln3.known === 0 && at.find(a => a.first_name === 'Manny').closed_why === 'Sorted for Manchester' && at.filter(a => a.site === 'LINK').length === 2 &&
    JSON.stringify((await webOf(jess)).map(a => a.first_name)) === '["Leah"]', 'the same Link list read again adds nobody; "Sorted for Manchester" takes Manny off the card; the card is as it was');
  // Show-up by where they applied counts them
  await setTime('2026-11-05T09:50:00+00:00');
  await api('', 'checkin', form('Sam Taylor', '07700900404'));
  await setTime('2026-11-05T10:40:00+00:00');
  const wsu = (await api(satpal, 'payReport', {})).showup, wsrc = wsu.bySource.rows.find(r => r.source === 'Website');
  ok(wsrc && wsrc.week.booked === 2 && wsrc.week.came === 1 && JSON.stringify(wsu.sources.filter(x => x.source === 'Website').map(x => [x.booked, x.came])) === '[[2,1]]' &&
    sum(wsu.bySource.rows, r => r.week.booked) === wsu.booked && sum(wsu.bySource.rows, r => r.week.came) === wsu.came,
    'show-up by where they applied has a "Website" row: 2 booked (Sam, Omar), 1 came (Sam checked in); the rows still add up to the card');

  console.log('a booker\'s and a presenter\'s own Book Appts (Angad, 17 Dec)');
  // A BA's messages, page and card name neither company and no host: only their Indeed account (Google Maps' pin is the one exception)
  // (the company names in capitals or as names; the ordinary word "link", as in "This link has expired", is fine)
  const noCo = t => !/JUSS|LINK|\bJuss\b|\bLink\b|Rubal|Jess|Renzy/.test(String(t).replace(/https:\/\/maps\.app\.goo\.gl\/\S+/g, ''));
  await setTime('2026-11-06T13:00:00+00:00');  // Friday 6 Nov
  await mk('Hasini Perera', 'hasini@example.com', 'JUSS', ['booker', 'presenter']);
  const hasini = await loginApi('hasini@example.com');
  const users2 = (await api(angad, 'listUsers')).users, fizaId = users2.find(u => /^fiza@/.test(u.email)).id, hasId = users2.find(u => /^hasini@/.test(u.email)).id;
  const meF = await api(fiza, 'me'), meN = await api(nathan, 'me'), meJ2 = await api(jess, 'me'), meS = await api(satpal, 'me');
  ok(meF.bookOwn && meN.bookOwn && !meJ2.bookOwn && !meS.bookOwn, 'Fiza (a booker) and Nathan (a presenter) book their own; Jess (the booking team) and Satpal (an admin) stay as they are');
  const zara = await api(fiza, 'saveBooking', { booking: { first_name: 'zara', last_name: 'ali', mobile: '07700 900501', slot_date: '2026-11-09', source: 'Indeed', notes: 'Friend of a BA', account: '  Skye   Promotions ' } });
  ok(zara.booked_by_id === fizaId && zara.booked_by === 'Fiza Iqbal' && zara.company === 'LINK' && zara.status === 'booked' && zara.ba === 'TRUE' && zara.account === 'Skye Promotions' &&
    /^[0-9a-f]{24}$/.test(zara.confirm_token) && !!zara.short_code,
    'Fiza books Zara Ali for Mon 9 Nov from her Indeed account "Skye Promotions": hers, a BA\'s booking, LINK\'s underneath (her company, so Zara joins LINK)');
  const kofi = await api(hasini, 'saveBooking', { booking: { first_name: 'Kofi', last_name: 'Mensah', mobile: '07700900502', slot_date: '2026-11-09', source: 'Indeed', notes: 'Indeed · Link Maidenhead job', account: '' } });
  const lnk = await api(fiza, 'saveBooking', { booking: { first_name: 'Ama', last_name: 'Boateng', mobile: '07700900503', slot_date: '2026-11-10', source: 'Indeed', notes: 'Indeed · JUSS Uxbridge job', account: 'Zohra Marketing' } });
  ok(kofi.company === 'JUSS' && kofi.booked_by === 'Hasini Perera' && kofi.ba === 'TRUE' && kofi.account === '' && lnk.company === 'LINK',
    'Hasini (JUSS) books Kofi with no account: JUSS\'s; a BA\'s are always their own company\'s, whatever the note says (Kofi\'s "Indeed · Link…", Ama\'s "Indeed · JUSS…")');
  ok(JSON.stringify((await api(fiza, 'me')).book.accounts) === '["Zohra Marketing","Skye Promotions"]' && (await api(jess, 'me')).book.accounts.length === 0,
    'her form remembers the accounts she\'s booked from, newest first (Zohra Marketing, Skye Promotions); the booking team has none');
  const noor = await api(fiza, 'saveBooking', { booking: { first_name: 'Noor', last_name: 'Aziz', mobile: '07700900507', slot_date: '2026-11-12', source: 'Indeed', account: 'skye  PROMOTIONS' } });
  ok(noor.account === 'Skye Promotions' && (await api(fiza, 'me')).book.accounts.length === 2, 'typed in other capitals and spacing ("skye  PROMOTIONS", as an AI might): saved as the account she already has, "Skye Promotions", not a third one');
  await api(fiza, 'bookingAction', { id: noor.id, act: 'cancel' });
  ok(/^The office is closed on Friday 25th December\. Pick another day\.$/.test(await refused(fiza, 'saveBooking', { booking: { first_name: 'Lee', mobile: '07700900504', slot_date: '2026-12-25' } })),
    'a BA can\'t book a day the office is shut: "The office is closed on Friday 25th December. Pick another day."');
  await api(fiza, 'bookingAction', { id: lnk.id, act: 'cancel' });
  const fl = (await api(fiza, 'bookingList', {})).items, nl = (await api(nathan, 'bookingList', {})).items, jl = (await api(jess, 'bookingList', { ba: 1 })).items;
  ok(fl.length === 1 && fl[0].id === zara.id && nl.length === 0 && jl.some(b => b.id === zara.id) && jl.some(b => b.id === kofi.id) && jl.some(b => b.booked_by === 'Rubal Oshan'),
    'Fiza sees only Zara (Ama cancelled by her); Nathan nobody (he hasn\'t booked anyone); Jess still sees everyone\'s, Fiza\'s and Hasini\'s included');
  const oldApp = (await api(jess, 'bookingList', {})).items, oldBun = (await api(jess, 'bundle', {})).bookings, newBun = (await api(jess, 'bundle', { ba: 1 })).bookings;
  ok(oldApp.length > 0 && !oldApp.some(b => b.ba === 'TRUE') && !oldBun.some(b => b.ba === 'TRUE') && newBun.some(b => b.id === zara.id),
    'a phone still on the app from before this isn\'t sent the BAs\' bookings at all (it would list them as the office\'s, with the office\'s wording): only this version asks for them');
  // A BA's link that's been cancelled: "This link has expired", and still no company logos
  const xpg0 = await (await browser.newContext(PHONE)).newPage();
  await xpg0.goto(BASE + '/join/i/' + lnk.short_code); await xpg0.waitForSelector('.big-emoji');
  ok(/This link has expired/.test(await xpg0.innerText('body')) && !(await xpg0.$('img')) && /icons\/icon-plain\.png/.test(await xpg0.getAttribute('link[rel=icon]', 'href')) && noCo(await xpg0.innerText('body')),
    'a BA\'s link once the booking is cancelled: "This link has expired…", no logos; and the tab\'s icon is the plain tick, not the JUSS and LINK logos');
  await xpg0.context().close();
  const fbun = await api(fiza, 'bundle', {});
  ok(fbun.bookings.length === 1 && fbun.bookings[0].id === zara.id && fbun.hyrre === undefined && fbun.applicants === undefined && meF.book.hyrre === null,
    'Fiza\'s bundle: her one booking, no Hyrre and no website applicants');
  const nope = [
    await refused(nathan, 'saveBooking', { booking: { id: zara.id, first_name: 'Zara', mobile: '07700900501', slot_date: '2026-11-10' } }),
    await refused(nathan, 'bookingAction', { id: zara.id, act: 'yes' }),
    await refused(hasini, 'bookingAction', { id: zara.id, act: 'cancel' }),
    await refused(hasini, 'bookingAction', { id: zara.id, act: 'sent', kind: 'remind', via: 'whatsapp' }),
    await refused(nathan, 'saveBooking', { booking: { rebook_of: zara.id, first_name: 'Zara', mobile: '07700900509', slot_date: '2026-11-10' } }),
    await refused(fiza, 'saveBooking', { booking: { id: kofi.id, first_name: 'Kofi', mobile: '07700900502', slot_date: '2026-11-10' } })];
  ok(nope.every(e => e === 'That booking isn\'t yours.'),
    'nobody else\'s: Nathan and Hasini can\'t move, confirm, cancel, send or rebook Fiza\'s Zara, and Fiza can\'t move Hasini\'s Kofi ("That booking isn\'t yours…")');
  const dupE = await refused(fiza, 'saveBooking', { booking: { first_name: 'Kofi', mobile: '07700900502', slot_date: '2026-11-10' } });
  ok(dupE === 'They\'re already booked in by someone else, and the first booking stands. They can\'t be booked twice.',
    'Fiza tries to book Kofi too (Hasini\'s): "already booked in by someone else, and the first booking stands": no day, no name, and nothing sent to the office');
  ok(/^Already booked for Monday 9th November \(by Fiza\)/.test(await refused(jess, 'saveBooking', { booking: { first_name: 'Zara', mobile: '07700900501', slot_date: '2026-11-10' } })),
    'the booking team still get the day and who: "Already booked for Monday 9th November (by Fiza)…"');
  // Their page and its card: the account's name only, 9:50, no company
  const zi = await api('', 'bookingInfo', { t: zara.short_code });
  ok(zi.ba === true && zi.account === 'Skye Promotions' && zi.arrive === '09:50' && zi.booker === 'Fiza' && !('mobile' in zi), 'her page gets the account\'s name, 9:50 and who booked her (first name), still nothing private');
  const ipg = await (await browser.newContext(PHONE)).newPage();
  await ipg.goto(BASE + '/join/i/' + zara.short_code); await ipg.waitForSelector('#conf');
  const it = await ipg.innerText('body');
  const icls = await ipg.evaluate(() => document.documentElement.className + ' ' + document.querySelector('.wl').className + ' ' + document.title);
  const ical = decodeURIComponent(await ipg.getAttribute('a[href*="calendar.google"]', 'href'));
  ok(/You're booked in, Zara/.test(it) && /For your interview with Skye Promotions/.test(it) && /Please come in for 9:50 AM/.test(it) && noCo(it) && !/Arrive 10 minutes early/.test(it) &&
    !(await ipg.$('.wl-logo')) && !/LINK|JUSS/.test(icls) && /text=Interview – Skye Promotions/.test(ical) && noCo(ical) &&
    await ipg.getAttribute('a[href*="maps.app"]', 'href') === 'https://maps.app.goo.gl/f4pkh222EHHTyQSM9',
    'her link (…/i/<code>): "You\'re booked in, Zara · For your interview with Skye Promotions", come in for 9:50; no logo, no LINK or JUSS colours, title or name anywhere; "Add to calendar" is "Interview – Skye Promotions"; Maps is LINK\'s pin (Fiza is LINK)');
  await shot(ipg, 'b-own-page', true);
  await ipg.context().close();
  // The phone: her tabs, only her bookings, the account on the form
  const fpg = await as(fiza);
  ok(JSON.stringify(await fpg.$$eval('.tabbar button', b => b.map(x => x.dataset.tab))) === '["mine","book","academy","avail","pay"]',
    'Fiza\'s tabs: Mine (still first), Book Appts, New starts, NS Availability, Appts Attended');
  await fpg.click('.tabbar button[data-tab=book]'); await fpg.waitForSelector('#bookNew');
  await fpg.click('#bknext'); await fpg.waitForFunction(() => /Monday 9 November/.test(document.querySelector('.bknav').textContent));
  const fbt = await fpg.innerText('#page');
  ok(/Zara Ali/.test(fbt) && /Skye Promotions/.test(fbt) && !/Kofi|Sam Carter|Ruby Khan|Ama Boateng/.test(fbt) && !(await fpg.$('.webcard')) && !/Hyrre|Website applicants/.test(fbt) &&
    /Only you see the people you book here/.test(fbt) && /22:00 reminder the night before/.test(fbt),
    'her Book Appts: Monday 9 November, only Zara (· Skye Promotions); no website applicants, nothing about Hyrre; "the 22:00 reminder the night before", "Only you see the people you book here"');
  await shot(fpg, 'b-own-fiza', true);
  await fpg.click('[data-bk="' + zara.id + '"]'); await fpg.waitForSelector('.sheet');
  await fpg.click('.sheet a[data-kind=confirm][data-via=whatsapp], .sheet [data-bkconf]').catch(() => {});
  await fpg.evaluate(() => { const b = document.querySelector('.sheet-back'); if (b) b.remove(); });
  await fpg.click('#bookNew'); await fpg.waitForSelector('#bksave');
  const ft = await fpg.innerText('.sheet');
  ok(/Which Indeed account did they apply to\?/.test(ft) && await fpg.$eval('.chips[data-name=bkacct] .chip.on', c => c.dataset.v) === 'Skye Promotions' &&
    /Not from Indeed/.test(ft) && /Signed by you \(Fiza\)\. They're asked to come in for 9:50am, and your reminder alert comes at 22:00 the night before\. When they check in they're yours\./.test(ft),
    'her form: "Which Indeed account did they apply to?" with the last one already on (one tap), "＋ Another account", "Not from Indeed"; come in for 9:50am, reminder at 22:00');
  // A new account typed once, then it's a chip
  await fpg.fill('#bkfn', 'Tom'); await fpg.fill('#bksn', 'Reed'); await fpg.fill('#bkmob', '07700900505');
  await fpg.click('#bkdays [data-day="2026-11-10"]'); await fpg.click('.chips[data-name=bkacct] .chip[data-v="+"]');
  await fpg.fill('#bkacctx', 'Henrovia Marketing');
  await shot(fpg, 'b-own-form');
  await fpg.click('#bksave'); await fpg.waitForSelector('.sheet .waprev');
  const tconf = textOf(await fpg.getAttribute('.sheet a[data-bks][data-kind=confirm][data-via=whatsapp]', 'href'));
  ok(/^Hey Tom! 👋 It’s Fiza from Henrovia Marketing\.\n\nYou applied with us on Indeed, and you’re \*booked in\* for your interview 🎉\n👉 Confirm you’re coming: \S+\/i\/[a-z0-9]{8}\n\n📅 \*Tuesday 10th November\*\n⏰ Please come in for \*9:50am\*\n/.test(tconf) &&
    /🗺️ Directions: https:\/\/maps\.app\.goo\.gl\/f4pkh222EHHTyQSM9\n/.test(tconf) && noCo(tconf) && !/Kind regards/.test(tconf) && /\n\nFiza\nHenrovia Marketing$/.test(tconf) &&
    !!(await fpg.$('.sheet .wacard img[src*="og-booked-ba"]')) && noCo(await fpg.innerText('.sheet .wacard')),
    'Tom from her new account "Henrovia Marketing": "Hey Tom! 👋 It\'s Fiza from Henrovia Marketing. You applied with us on Indeed, and you\'re booked in…", his link first (/i/…, the card with no company), 9:50am, LINK\'s Maps pin, signed "Fiza / Henrovia Marketing"');
  await shot(fpg, 'b-own-confirm', true);
  await fpg.context().close();
  const tomB = (await api(fiza, 'bookingList', {})).items.find(b => b.first_name === 'Tom');
  ok(tomB && tomB.account === 'Henrovia Marketing' && tomB.source === 'Indeed' && (await api(fiza, 'me')).book.accounts[0] === 'Henrovia Marketing' && !/Where did they apply\?/.test(ft),
    'saved on his booking (where he applied: Indeed, no second question), and first on her list next time');
  const npg = await as(nathan), hpg = await as(hasini);
  const ntabs = await npg.$$eval('.tabbar button', b => b.map(x => x.dataset.tab)), htabs = await hpg.$$eval('.tabbar button', b => b.map(x => x.dataset.tab));
  const fits = await hpg.$eval('.tabbar', t => t.scrollWidth <= t.clientWidth + 1 && [...t.querySelectorAll('button')].every(b => b.getBoundingClientRect().right <= innerWidth + 1));
  ok(JSON.stringify(ntabs) === '["today","book","avail","pay"]' && JSON.stringify(htabs) === '["today","mine","book","academy","avail","pay"]' && fits,
    'Nathan (a presenter): Today, Book Appts, NS Availability, Appts Attended; Hasini (booker + presenter): six tabs, and they fit a phone');
  await shot(hpg, 'b-own-hasini-tabs');
  await npg.context().close(); await hpg.context().close();
  // Their alerts (Angad: "make sure that the guys keep getting alerts so they can keep on top of their own recruitment. Nothing should
  // be passed on back to the support team"). 📨 A confirmation not sent 10 minutes after the booking was made (their AI booked it): once
  const nudges = l => l.filter(x => /confirmations? to send/.test(x.body.headings.en));
  let q0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-06T13:06:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!nudges(await pushesSince(q0)).length, 'a booking made 6 minutes ago with no confirmation sent: no alert yet');
  await setTime('2026-11-06T13:20:00+00:00'); await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  const ng = nudges(await pushesSince(q0)), nf = to(ng, fizaId), nh = to(ng, hasId);
  ok(ng.length === 2 && nf.length === 1 && nf[0].body.headings.en === '📨 2 confirmations to send' &&
    nf[0].body.contents.en === 'Zara (Monday), Tom (Tuesday) are booked in but haven\'t had the confirmation yet. Tap to send them, signed by you.' && /\?c=bookconf$/.test(nf[0].body.web_url) &&
    nh.length === 1 && nh[0].body.headings.en === '📨 1 confirmation to send' && nh[0].body.contents.en === 'Kofi (Monday) is booked in but hasn\'t had the confirmation yet. Tap to send it, signed by you.' &&
    !to(ng, jessId).length && !to(ng, angadId).length && !to(ng, rubalId).length,
    'after 10 minutes: Fiza gets one "📨 2 confirmations to send" (Zara, Tom), Hasini "📨 1 confirmation to send" (Kofi); once each, and nothing to the office');
  const cpg = await as(fiza, APP + 'index.html?c=bookconf');
  await cpg.waitForSelector('.sheet [data-bks][data-kind=confirm]');
  const ctxt = await cpg.innerText('.sheet');
  ok(/📨 Confirmations/.test(ctxt) && /0 of 2 sent/.test(ctxt) && /Zara Ali/.test(ctxt) && /Tom Reed/.test(ctxt) && /Skye Promotions/.test(ctxt) &&
    await cpg.textContent('.tabbar button[data-tab=book] .tbadge') === '2' && /📨 Send 2 confirmations/.test(await cpg.textContent('#bkconfs')),
    'the alert opens her send list, "📨 Confirmations · 0 of 2 sent" (Zara, Tom); a red 2 on her Book Appts tab and "📨 Send 2 confirmations" on the page');
  await shot(cpg, 'b-own-confirmations');
  await cpg.context().close();
  // The day moved: its messages start again, and so does the alert
  q0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-06T13:25:00+00:00');
  await api(fiza, 'saveBooking', { booking: { id: tomB.id, first_name: 'Tom', last_name: 'Reed', mobile: '07700900505', slot_date: '2026-11-11', account: 'Henrovia Marketing' } });
  await setTime('2026-11-06T13:40:00+00:00'); await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  const ng2 = nudges(await pushesSince(q0));
  ok(ng2.length === 1 && to(ng2, fizaId).length === 1 && ng2[0].body.contents.en === 'Tom (Wednesday) is booked in but hasn\'t had the confirmation yet. Tap to send it, signed by you.',
    'Tom moved to Wednesday: the new day needs its own confirmation, so she\'s alerted again, once ("Tom (Wednesday)…")');
  // On a computer (where a BA's AI books) a click on WhatsApp only copies the message: nothing is "sent" until they say so
  const deskCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await deskCtx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, fiza);
  const deskPg = await deskCtx.newPage(); await deskPg.goto(APP + 'index.html?c=bookconf'); await deskPg.waitForSelector('.sheet [data-bks][data-kind=confirm]');
  await deskPg.click('.sheet .trow:has-text("Tom Reed") a[data-bks][data-via=whatsapp]'); await deskPg.waitForSelector('.sheet .bksure');
  await deskPg.waitForTimeout(700);
  const tomNow = (await api(fiza, 'bookingList', {})).items.find(b => b.id === tomB.id);
  ok(!tomNow.confirm_at && /0 of 2 sent/.test(await deskPg.innerText('.sheet')) && /Pasted and sent it/.test(await deskPg.innerText('.sheet .bksure')),
    'on a laptop, WhatsApp on Tom\'s confirmation copies it and opens the chat, and it is NOT recorded as sent: "0 of 2 sent", with "✓ Pasted and sent it" to tap once it has gone');
  await deskPg.click('.sheet .bksure'); await deskPg.waitForSelector('.sheet .bksured');
  let tsent = null; for (let i = 0; i < 25 && !(tsent && tsent.confirm_at); i++) { tsent = (await api(fiza, 'bookingList', {})).items.find(b => b.id === tomB.id); await deskPg.waitForTimeout(200); }
  ok(!!tsent.confirm_at && tsent.confirm_by === 'Fiza Iqbal', 'tapped: now it\'s recorded as sent by her');
  await deskCtx.close();
  await api(fiza, 'bookingAction', { id: zara.id, act: 'sent', kind: 'confirm', via: 'whatsapp' });
  // 22:00 the night before, not 18:00 (the office's 18:00 is unchanged); someone booked that evening is in it, someone reminded that day isn't
  let p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-08T18:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  let ev = await pushesSince(p0);
  ok(!to(ev, fizaId).length && !to(ev, hasId).some(p => /to remind/.test(p.body.headings.en)), 'at 18:00 Fiza and Hasini get nothing: theirs come at 22:00');
  await setTime('2026-11-08T20:00:00+00:00');
  const ivy = await api(fiza, 'saveBooking', { booking: { first_name: 'Ivy', last_name: 'Cole', mobile: '07700900506', slot_date: '2026-11-09', source: 'Indeed', account: 'Skye Promotions' } });
  await api(fiza, 'bookingAction', { id: ivy.id, act: 'sent', kind: 'confirm', via: 'whatsapp' });
  await api(hasini, 'bookingAction', { id: kofi.id, act: 'sent', kind: 'remind', via: 'whatsapp' });
  p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-08T21:55:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!to(await pushesSince(p0), fizaId).length, 'nothing at 21:55');
  await setTime('2026-11-08T22:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  ev = await pushesSince(p0);
  const fr = to(ev, fizaId).filter(p => /to remind for tomorrow/.test(p.body.headings.en));
  ok(fr.length === 1 && fr[0].body.headings.en === '📲 2 to remind for tomorrow' && /Ivy ⏳/.test(fr[0].body.contents.en) && /Zara ⏳/.test(fr[0].body.contents.en) && /signed by you/.test(fr[0].body.contents.en) && /^Monday's 9:50am interviews: /.test(fr[0].body.contents.en) &&
    /\?c=bookrem$/.test(fr[0].body.web_url) && !to(ev, hasId).some(p => /to remind/.test(p.body.headings.en)) && !!ivy.id,
    '22:00 the night before: Fiza gets one "📲 2 to remind for tomorrow" (Zara, and Ivy booked at 20:00); Hasini none (she sent Kofi\'s already)');
  const rpg = await as(fiza, APP + 'index.html?c=bookrem');
  await rpg.waitForSelector('.sheet [data-bks]');
  const zrem = textOf(await rpg.getAttribute('.sheet .trow:has-text("Zara") a[data-bks][data-via=whatsapp]', 'href'));
  ok(zrem === 'Hey Zara! 👋 It’s Fiza from Skye Promotions.\n\nA reminder of your interview tomorrow.\n👉 Confirm you’re coming: ' + PUBLIC + 'i/' + zara.short_code + '\n\n' +
    '📅 *Monday 9th November*\n⏰ Please come in for *9:50am*\n📍 2nd Floor East, Automotive House, Grays Place, Slough SL2 5AF\n' +
    '🗺️ Directions: https://maps.app.goo.gl/f4pkh222EHHTyQSM9\n\nAnything changes, just message me here.\n\nFiza\nSkye Promotions' && noCo(zrem),
    'the alert opens her reminders: Zara\'s, word for word: "It\'s Fiza from Skye Promotions. A reminder of your interview tomorrow", her link first, come in for 9:50am, directions, signed Fiza / Skye Promotions');
  await shot(rpg, 'b-own-remind', true);
  await rpg.context().close();
  // 🌅 08:00 on the day: who's confirmed and who isn't
  const c1 = (await getJson('/dev/pushes')).length;
  await api('', 'confirmBooking', { t: zara.confirm_token });
  const zcf = to(await pushesSince(c1), fizaId)[0];
  ok(zcf && zcf.body.headings.en === '✅ Zara confirmed Monday\'s presentation' && /tapped CONFIRM for Monday 9th November at 9:50am\.$/.test(zcf.body.contents.en), 'Zara taps CONFIRM: Fiza hears "…for Monday 9th November at 9:50am."');
  const mornings = l => l.filter(x => /^🌅 Today/.test(x.body.headings.en));
  p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-09T07:55:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!mornings(await pushesSince(p0)).length, 'nothing before 08:00');
  await setTime('2026-11-09T08:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  const mg = mornings(await pushesSince(p0)), mf = to(mg, fizaId), mh = to(mg, hasId);
  ok(mg.length === 2 && mf.length === 1 && mf[0].body.headings.en === '🌅 Today 9:50am: 2 of yours' && mf[0].body.contents.en === '✅ Confirmed: Zara. ⏳ Not confirmed: Ivy. Tap to send their reminder.' &&
    /\?c=bookrem$/.test(mf[0].body.web_url) && mh.length === 1 && mh[0].body.headings.en === '🌅 Today 9:50am: 1 of yours' && mh[0].body.contents.en === '⏳ Not confirmed: Kofi. Tap to send their reminder.',
    '08:00 on the day: Fiza "🌅 Today 9:50am: 2 of yours · ✅ Confirmed: Zara. ⏳ Not confirmed: Ivy", Hasini hers; once each, nothing to the office');
  // On the day: hers whatever name they pick, and the no-shows to whoever booked them
  await setTime('2026-11-09T09:45:00+00:00');
  const zci = await api('', 'checkin', { form: Object.assign(form('Zara Ali', '07700900501').form, { booker_id: hasId }) });
  const zc = await api(angad, 'getCandidate', { id: zci.id });
  ok(zc.booker_id === fizaId && zc.company === 'LINK' && zc.brand === 'LINK' && zc.booking_id === zara.id && zc.booking_note === 'Friend of a BA',
    'Zara checks in picking Hasini: she\'s Fiza\'s (the booking wins), LINK, the note from the call on her record');
  await api(nathan, 'saveNotes', { id: zci.id, rag: 'G', only: ['rag'] });  // rated in the room: an appointment for Fiza's week
  p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-09T10:35:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const dc = await pushesSince(p0), hm = to(dc, hasId).find(p => /didn't come today/.test(p.body.headings.en)), fm = to(dc, fizaId).find(p => /didn't come today/.test(p.body.headings.en));
  ok(hm && /Kofi/.test(hm.body.contents.en) && fm && /Ivy/.test(fm.body.contents.en) && !/Zara/.test(fm.body.contents.en), 'at 10:30 Hasini hears Kofi didn\'t come, Fiza hears Ivy didn\'t (Zara came)');
  // The same numbers on a BA's own Book Appts, day and week (Angad, 17 Dec: "the same should be able to be seen by the BAs on their
  // accounts daily and weekly"): the day's show-up once the 10:00 is over, the week's, and the week split by her Indeed accounts
  const fwp = await as(fiza);
  await fwp.click('.tabbar button[data-tab=book]'); await fwp.waitForSelector('.kpis .kpi');
  const kp = pg => pg.$$eval('.kpis .kpi', l => l.map(k => (k.querySelector('b').dataset.n || k.querySelector('b').textContent) + ' ' + k.querySelector('span').textContent).join(' | '));
  const fDay = await kp(fwp), fDaySplit = !!(await fwp.$('.bksplit'));
  await fwp.click('[data-bkmode=week]'); await fwp.waitForSelector('#bkwprev');
  const fWk = await kp(fwp), fHead = await fwp.$$eval('.bksplit th', l => l.map(x => x.textContent).join('|'));
  const fRows = await fwp.$$eval('.bksplit tr[data-from]', l => l.map(r => [...r.querySelectorAll('td')].map(t => t.textContent.trim()).filter((x, i) => i !== 2).join(' ')));
  const fNote = await fwp.textContent('.bksnote'), fLine = (await fwp.textContent('.bkdayh:has([data-bkday="2026-11-09"]) span')).trim();
  await shot(fwp, 'b-own-week', true);
  ok(fDay === '2 Booked | 1 Came | 1 Didn\'t come | 50% Show-up' && !fDaySplit && /^3 Booked \| \d Confirmed \| 1 Came \| 1 Didn't come \| 50% Show-up$/.test(fWk) &&
    fHead === 'Account|Booked|Confirmed|Came|Didn\'t come|Show-up' && JSON.stringify(fRows) === '["🔎 Skye Promotions 2 1 1 50%","🔎 Henrovia Marketing 1 0 0 –"]' &&
    fNote === 'Show-up = came out of everyone whose day has been (1 still to come).' && fLine === '2 booked · 1 came · 50%' && noCo(await fwp.innerText('.bksplit')),
    'Fiza\'s own Book Appts has them too: Monday "' + fDay + '" (one account that day, so no table); her week "' + fWk + '", split by her Indeed accounts (' + fRows.join(' · ') + ')');
  await fwp.context().close();
  const kpg = await as(hasini);
  await kpg.click('.tabbar button[data-tab=book]'); await kpg.waitForSelector('.bkrow a[data-kind=missed][data-via=whatsapp]');
  const kmiss = textOf(await kpg.getAttribute('.bkrow a[data-kind=missed][data-via=whatsapp]', 'href'));
  ok(/^Hey Kofi! 👋 It’s Hasini\.\n\nWe missed you at your interview today 😕/.test(kmiss) && /You can come in on \*Tuesday 10th November\* or \*Wednesday 11th November\* at \*9:50am\*\./.test(kmiss) && noCo(kmiss) && /\n\nHasini$/.test(kmiss),
    'Kofi (no Indeed account): "sorry we missed you" offers Tuesday 10th or Wednesday 11th at 9:50am and is signed just "Hasini": no company at all');
  // Known not to be on WhatsApp (one already went by text): the same two buttons in the same place, Text now the filled one
  const kPair = () => kpg.$$eval('.bkrow .tsend a', l => l.map(a => a.textContent.trim() + (a.classList.contains('alt') ? ' (outlined)' : '')).join(' | '));
  const kWa = await kPair();
  await api(hasini, 'bookingAction', { id: kofi.id, act: 'sent', kind: 'remind', via: 'sms' });  // a reminder by text: "sorry we missed you" still hasn't gone (the 16:00 alert below)
  await kpg.reload(); await kpg.waitForSelector('.tabbar button'); await kpg.click('.tabbar button[data-tab=book]'); await kpg.waitForSelector('.bkrow .tsend a');
  const kSms = await kPair();
  ok(kWa === '💬 WhatsApp | 📱 Text (outlined)' && kSms === '💬 WhatsApp (outlined) | 📱 Text',
    'a BA\'s list has the same two buttons; once someone is known not to be on WhatsApp, Text is the filled one and WhatsApp the outlined one, in the same order (' + kSms + ')');
  await kpg.context().close();
  // The booking team see a BA's booking but don't send for it, and a rebook by them stays the BA's
  const jpg2 = await as(jess);
  await jpg2.click('.tabbar button[data-tab=book]'); await jpg2.waitForSelector('#bkbas');
  const jday = await jpg2.innerText('#page');
  ok(/Nobody booked for Monday 9 November/.test(jday) && /👥 BAs' own bookings · 3/.test(jday) && /1 came\. They run these themselves/.test(jday) && !(await jpg2.$('.kpis')) &&
    !(await jpg2.$('#bkbas[open]')) && await jpg2.textContent('.tabbar button[data-tab=book] .tbadge') === '1',
    'on Jess\'s phone the day is the office\'s as before (nobody of theirs for Monday: no tiles; the 1 on her tab is the website applicant, not a BA\'s); the BAs\' three are folded under it: "👥 BAs\' own bookings · 3 · 1 came"');
  await jpg2.click('#bkbas summary'); await jpg2.waitForSelector('#bkbas[open]');
  const jrow = await jpg2.innerText('.bkrow:has-text("Kofi Mensah")');
  ok(/booked by Hasini/.test(jrow) && /Hasini sends their own from their phone/.test(jrow) && !(await jpg2.$('.bkrow:has-text("Kofi Mensah") a[data-bks]')) && !(await jpg2.$('.bkrow:has-text("Kofi Mensah") [data-bkre]')),
    'opened: Kofi ("booked by Hasini") with no send or rebook: "📱 Hasini sends their own from their phone"');
  await shot(jpg2, 'b-own-office', true);
  await jpg2.context().close();
  // 📅 16:00: anyone who didn't come and still hasn't been messaged or rebooked (Fiza messaged Ivy at 11:00, so only Hasini hears)
  await api(fiza, 'bookingAction', { id: ivy.id, act: 'sent', kind: 'missed', via: 'whatsapp' });
  const chases = l => l.filter(x => /still to message/.test(x.body.headings.en));
  p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-09T15:55:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(!chases(await pushesSince(p0)).length, 'nothing before 16:00');
  await setTime('2026-11-09T16:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  const cg = chases(await pushesSince(p0));
  ok(cg.length === 1 && to(cg, hasId).length === 1 && cg[0].body.headings.en === '📅 1 no-show still to message' &&
    cg[0].body.contents.en === 'Kofi didn\'t come today and hasn\'t had "sorry we missed you" yet. Tap to message them and rebook.' && /\?c=bookmiss$/.test(cg[0].body.web_url),
    '16:00: Hasini "📅 1 no-show still to message" (Kofi); Fiza, who messaged Ivy, hears nothing; once, nothing to the office');
  const kre = await api(hasini, 'saveBooking', { booking: { rebook_of: kofi.id, first_name: 'Kofi', last_name: 'Mensah', mobile: '07700900502', slot_date: '2026-11-11', source: 'Referral' } });
  const ire = await api(jess, 'saveBooking', { booking: { rebook_of: ivy.id, first_name: 'Ivy', last_name: 'Cole', mobile: '07700900506', slot_date: '2026-11-11', source: 'Indeed' } });
  const ire2 = await api(fiza, 'saveBooking', { booking: { id: ire.id, first_name: 'Ivy', last_name: 'Cole', mobile: '07700900506', slot_date: '2026-11-12' } });
  const hl = (await api(hasini, 'bookingList', {})).items;
  ok(kre.booked_by === 'Hasini Perera' && kre.company === 'JUSS' && kre.ba === 'TRUE' && hl.find(b => b.id === kofi.id).status === 'no_show' && hl.length === 2 &&
    ire.booked_by === 'Fiza Iqbal' && ire.ba === 'TRUE' && ire.account === 'Skye Promotions' && ire.company === 'LINK' && ire2.slot_date === '2026-11-12' && ire2.account === 'Skye Promotions',
    'Hasini rebooks Kofi for Wednesday: still hers, the missed one stays a no-show; Ivy rebooked by Jess is still Fiza\'s, with her account (Skye Promotions), and Fiza can move her');
  // Other names go to the public check-in page: never an email address (one already stored isn't sent; a new one isn't kept)
  await post('/dev/eval', { js: `(() => { const u = readTable('Users').filter(x => x.name === 'Hasini Perera')[0]; u.aliases = 'Northgate Promotions | someone.private@example.com'; writeRow('Users', u);
    PropertiesService.getScriptProperties().setProperty('USERS_VER', String(Date.now())); delete MEMO._users; delete MEMO._usersVer; delete MEMO.Users; return 1; })()` });
  const pcH = (await api('', 'publicConfig', {})).bookers.find(b => b.name === 'Hasini Perera');
  const hu = (await api(angad, 'listUsers')).users.find(x => x.name === 'Hasini Perera');
  await api(angad, 'saveUser', { user: Object.assign({}, hu, { aliases: ['Northgate Promotions', 'another.one@example.com'] }) });
  const hu2 = (await api(angad, 'listUsers')).users.find(x => x.name === 'Hasini Perera');
  ok(JSON.stringify(pcH.aliases) === '["Northgate Promotions"]' && /someone\.private@/.test(JSON.stringify(hu.aliases)) && JSON.stringify(hu2.aliases) === '["Northgate Promotions"]',
    'someone\'s other names with an email address among them: the check-in page is sent "Northgate Promotions" only, and an address typed in as a name isn\'t kept');
  // Friday's roundup: a BA's own bookings for the week; the admins' show-up card keeps the office's numbers and has a table for the BAs
  p0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-11-13T15:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const fri = await pushesSince(p0), fw = to(fri, fizaId).find(x => /^🏁 Week roundup/.test(x.body.headings.en)), hw = to(fri, hasId).find(x => /^📅 Your bookings this week/.test(x.body.headings.en));
  ok(fw && /\n📅 Booked in the app: 4 · came 1 \(25%\) · 2 no-shows not rebooked: Tom, Ivy$/.test(fw.body.contents.en) &&
    hw && hw.body.headings.en === '📅 Your bookings this week: 2 booked · 0 came' && hw.body.contents.en === '📅 Booked in the app: 2 · came 0 (0%) · 1 no-show not rebooked: Kofi',
    'Friday 15:00: Fiza\'s week roundup ends "📅 Booked in the app: 4 · came 1 (25%) · 2 no-shows not rebooked: Tom, Ivy"; Hasini (nobody came) gets "📅 Your bookings this week: 2 booked · 0 came"');
  const bsu = (await api(satpal, 'payReport', {})).showup;
  ok(bsu.booked === 0 && !bsu.rows.some(r => /Fiza|Hasini/.test(r.name)) && bsu.ba.booked === 6 && bsu.ba.came === 1 &&
    JSON.stringify(bsu.ba.rows.map(r => [r.name, r.booked, r.came])) === '[["Fiza Iqbal",4,1],["Hasini Perera",2,0]]',
    'the admins\' show-up card: the office\'s numbers don\'t count BAs\' bookings (0 that week); the BAs have their own table: Fiza 4 booked, 1 came; Hasini 2, 0');
  // Over Christmas her "sorry we missed you" offers the next two open days, not "Monday to Friday"
  await setTime('2026-12-22T09:00:00+00:00');
  const fiza2 = await loginApi('fiza@example.com');
  const lee = await api(fiza2, 'saveBooking', { booking: { first_name: 'Lee', last_name: 'Ward', mobile: '07700900504', slot_date: '2026-12-23', source: 'Indeed', account: 'Skye Promotions' } });
  await setTime('2026-12-23T10:40:00+00:00');
  const xpg = await as(fiza2);
  await xpg.click('.tabbar button[data-tab=book]'); await xpg.waitForSelector('.bkrow a[data-kind=missed][data-via=whatsapp]');
  const miss = textOf(await xpg.getAttribute('.bkrow a[data-kind=missed][data-via=whatsapp]', 'href'));
  ok(/^Hey Lee! 👋 It’s Fiza from Skye Promotions\.\n\nWe missed you at your interview today 😕/.test(miss) && /You can come in on \*Tuesday 29th December\* or \*Wednesday 30th December\* at \*9:50am\*\./.test(miss) &&
    !/Monday to Friday/.test(miss) && noCo(miss) && /\n\nFiza\nSkye Promotions$/.test(miss) && !!lee.id,
    'Wed 23 Dec, Lee didn\'t come: "You can come in on Tuesday 29th December or Wednesday 30th December at 9:50am" (closed 24, 25 and 28 December), signed Fiza / Skye Promotions');
  ok(!(await xpg.$$eval('.tabbar button', b => b.length === 0)), 'still her own tab bar');
  await xpg.click('#bookNew'); await xpg.waitForSelector('#bksave');
  ok(JSON.stringify(await xpg.$$eval('#bkdays [data-day]', b => b.map(x => x.dataset.day))) === '["2026-12-29","2026-12-30","2027-01-04","2027-01-05","2027-01-06"]',
    'and her form\'s days skip the closed ones: Tue 29, Wed 30 Dec, then Mon 4 Jan on');
  await xpg.context().close();

  // Satpal's live record is booker + presenter + admin (the test's Satpal is admin only). Seven tabs don't fit a phone, so his own
  // candidates ("Mine") go under his initials, where Team already is (Angad: "He doesn't need the mine tab"): still Angad's six tabs
  const satRec = users.find(u => u.name === 'Satpal Oshan'), adminNow = await loginApi(users.find(u => u.id === angadId).email);  // the October logins have run out by now
  await api(adminNow, 'saveUser', { user: { id: satRec.id, name: satRec.name, email: satRec.email, company: satRec.company, roles: ['booker', 'presenter', 'admin'], active: true } });
  const lk2 = await as(await loginApi('satpal@jussmarketing.co.uk'));
  const sLive = JSON.stringify(await lk2.$$eval('.tabbar button', b => b.map(x => x.dataset.tab)));
  await lk2.click('#abMe'); await lk2.waitForSelector('#mMine');
  ok(sLive === '["today","book","chase","academy","all","pay"]' && await lk2.$('#mTeam') && (await api(await loginApi('satpal@jussmarketing.co.uk'), 'me')).bookView === true,
    'as booker + presenter + admin (his live record): ' + sLive + ', with 📞 My candidates and 👥 Team under his initials');
  await lk2.context().close();

  await browser.close();
  require('./watch').report(pageErrors); passed++;

  console.log('GDPR');
  await setTime('2027-03-20T03:00:00+00:00'); await post('/dev/run', { fn: 'dailyMaintenance' });  // 12 weeks after the last booking's day (Lee's, Wed 23 Dec)
  const bt = await getJson('/dev/sheet?name=Bookings'), iN = bt[0].indexOf('notes');
  ok(bt.length > 1 && bt.slice(1).every(r => !r[iN]), 'after 12 weeks a booking keeps who and when; the notes from the call go');
  at = await tab();
  ok(at.length === 14 && at.find(a => a.first_name === 'Cerys').city === 'Cardiff' && at.find(a => a.first_name === 'Lina').site === 'LINK' && at.every(a => a.first_name && a.mobile && a.applied_at && !a.email && !a.right_to_work && !a.preferred_day && !a.can_start && !a.how_heard && !a.note) && !at.some(a => a.status === 'new') &&
    at.find(a => a.first_name === 'Leah').closed_why === 'Off the list after 14 days',
    'after 12 weeks a website applicant keeps their name, mobile and what happened; their email, right-to-work answer and message go. Nobody is left "to call" past 14 days');
  await setTime('2027-06-30T03:00:00+00:00'); await post('/dev/run', { fn: 'dailyMaintenance' });  // 6 months after it
  ok((await getJson('/dev/sheet?name=Bookings')).length === 1, 'after 6 months every booking is deleted');
  ok((await tab()).length === 0, 'and 180 days after they applied every website applicant is deleted (before the website\'s own copy goes at 6 months)');

  console.log('\nALL ' + passed + ' ✓');
  process.exit(0);
})().catch(e => { console.error('\n✗ ' + (e && e.message)); process.exit(1); });
