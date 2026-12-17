// The Indeed appointments are Jess's (Angad, 16 Dec 2026: "These appointments should be credited to Jess. On the J&L recruitment
// app. Bulletins also should be same"). New Indeed bookings from his sign-in, the ones already in moved over once, whose alerts
// they are, and the bulletins: hers are named and counted, the rest of the office still isn't, and she's never said to be
// qualified for the incentive (an admin doesn't earn it). Both back ends.
// Usage: node app/build.js && node app/dev/indeed.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8801, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const SHOTS = process.argv[2] || './shots-indeed';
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

(async () => {
  await ready;
  console.log('setup (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });
  await setTime('2026-12-09T12:00:00+00:00');
  // Whoever the settings name: no address is written here
  const addr = k => ev('usersAll().filter(u => namedAs(u, CONFIG.BOOK_CREDIT[0].' + k + '))[0].email');
  const from = await loginApi(await addr('by')), jess = await loginApi(await addr('to'));
  const me = (await api(from, 'me')).user, her = (await api(jess, 'me')).user;
  const otherMail = (await ev('CONFIG.BOOK_TEAM.filter(e => e.indexOf("@") >= 0).join()')).split(',').filter(e => e !== me.email && e !== her.email)[0];
  const other = await loginApi(otherMail), third = (await api(other, 'me')).user;
  await api(from, 'saveUser', { user: { name: 'Nathan Mcgrath', email: 'nathan@example.com', company: 'JUSS', roles: ['booker'], active: true } });
  const nathan = (await api(from, 'listUsers')).users.find(u => u.name === 'Nathan Mcgrath');
  let seq = 0;
  const book = async (tok, name, day, source, extra) => { seq++; return api(tok, 'saveBooking', { booking: Object.assign({ first_name: name, last_name: 'Test', mobile: '07700900' + (200 + seq), slot_date: day, source }, extra || {}) }); };
  const come = (b, name) => api('', 'checkin', { form: { full_name: name + ' Test', mobile: b ? b.mobile : '07700900' + (200 + (++seq)), email: name.toLowerCase() + '@example.com', over18: 'Yes', rtw: 'British or Irish citizen', privacy_ok: true,
    source: 'Indeed', booker_id: b ? '' : nathan.id, booker_typed: b ? '' : nathan.name } });
  const rate = () => ev("(() => { readTable('Candidates').filter(c => !c.rag).forEach(c => { c.in_room = 'TRUE'; c.rag = 'G'; c.stars = '4'; writeRow('Candidates', c); }); delete MEMO.Candidates; return 1; })()");
  const rows = async () => JSON.parse(await ev("JSON.stringify({ b: readTable('Bookings').map(b => [b.first_name, b.booked_by, b.status]), c: readTable('Candidates').map(c => [c.full_name.split(' ')[0], c.booker_name]) })"));
  const whoB = async () => Object.fromEntries((await rows()).b.map(x => [x[0], x[1]])), whoC = async () => Object.fromEntries((await rows()).c);

  console.log('before: whoever was signed in');
  const old = await book(from, 'Olda', '2026-12-10', 'Indeed');
  await setTime('2026-12-10T09:45:00+00:00'); await come(old, 'Olda'); await rate();
  await setTime('2026-12-14T12:00:00+00:00');
  const ada = await book(from, 'Ada', '2026-12-15', 'Indeed'), ben = await book(from, 'Ben', '2026-12-15', 'Indeed');
  const cat = await book(from, 'Cat', '2026-12-16', 'Indeed'), dan = await book(from, 'Dan', '2026-12-16', 'Indeed'), eve = await book(from, 'Eve', '2026-12-16', 'Indeed');
  const fay = await book(from, 'Fay', '2026-12-17', 'Indeed'), gus = await book(from, 'Gus', '2026-12-16', 'Teamtailor'), hal = await book(other, 'Hal', '2026-12-16', 'Indeed');
  // Booked from Link's own Indeed ad before the change went live: one still to come, one who has been
  await book(from, 'Amy', '2026-12-21', 'Indeed', { notes: 'Indeed · Link Maidenhead job' }); const abe = await book(from, 'Abe', '2026-12-15', 'Indeed', { notes: 'Indeed · Link Maidenhead job' });
  await ev("(() => { readTable('Bookings').filter(b => /^(Amy|Abe)$/.test(b.first_name)).forEach(b => { b.company = 'JUSS'; writeRow('Bookings', b); }); return 1; })()");
  await post('/dev/run', { fn: 'keepWarm' });
  await setTime('2026-12-15T09:45:00+00:00'); await come(ada, 'Ada'); await come(ben, 'Ben'); await come(abe, 'Abe');
  await post('/dev/run', { fn: 'keepWarm' });
  let b = await whoB();
  ok(Object.keys(b).length === 11 && Object.keys(b).every(n => b[n] === (n === 'Hal' ? third.name : me.name)), 'up to 15 Dec nothing changes: an Indeed booking is whoever made it\'s (10 from ' + me.name.split(' ')[0] + '\'s sign-in, 1 ' + third.name.split(' ')[0] + '\'s)');
  await setTime('2026-12-16T09:45:00+00:00');
  for (const [x, n] of [[cat, 'Cat'], [dan, 'Dan'], [gus, 'Gus'], [hal, 'Hal'], [null, 'Ned'], [null, 'Nia']]) await come(x, n);
  await rate();

  console.log('16 Dec: the ones already in move to ' + her.name + ', once');
  await setTime('2026-12-16T16:20:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  b = await whoB(); let c = await whoC();
  ok(['Ada', 'Ben', 'Cat', 'Dan', 'Eve', 'Fay', 'Amy', 'Abe'].every(n => b[n] === her.name) && b.Gus === me.name && b.Hal === third.name && b.Olda === me.name,
    'the 8 Indeed bookings from his sign-in with a presentation from Mon 14 Dec are ' + her.name + '\'s (came, missed and still to come); his Teamtailor one, ' + third.name.split(' ')[0] + '\'s Indeed one and the week before\'s stay as they were');
  ok(['Ada', 'Ben', 'Cat', 'Dan', 'Abe'].every(n => c[n] === her.name) && c.Gus === me.name && c.Hal === her.name && c.Olda === me.name && c.Ned === nathan.name,
    'and so are the 5 check-ins that came from them (Appts Attended, the daily stats, their page); nobody else\'s move');
  const logs = JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.action === 'reassign').map(l => l.detail))"));
  const cos = JSON.parse(await ev("JSON.stringify([readTable('Bookings').filter(b => b.company === 'LINK').map(b => b.first_name), readTable('Candidates').filter(c => c.brand === 'LINK').map(c => c.full_name.split(' ')[0])])"));
  ok(cos[0].sort().join() === 'Abe,Amy' && cos[1].join() === 'Abe', 'the two from Link\'s own ad become LINK\'s in the same pass (so does the check-in of the one who came); everyone else\'s stays JUSS\'s');
  ok(logs.length === 5 && logs.every(l => l.indexOf(me.name + ' → ' + her.name) === 0), 'each one is in the log: "' + logs[0] + '"');
  await ev("(() => { const r = readTable('Bookings').filter(o => o.first_name === 'Fay')[0], f = usersAll().filter(u => namedAs(u, CONFIG.BOOK_CREDIT[0].by))[0]; r.booked_by_id = f.id; r.booked_by = f.name; writeRow('Bookings', r); return 1; })()");
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await whoB()).Fay === me.name, 'it runs once: a booking changed by hand afterwards is left alone');
  await ev("(() => { const r = readTable('Bookings').filter(o => o.first_name === 'Fay')[0], f = usersAll().filter(u => namedAs(u, CONFIG.BOOK_CREDIT[0].to))[0]; r.booked_by_id = f.id; r.booked_by = f.name; writeRow('Bookings', r); return 1; })()");

  console.log('from now on');
  const ian = await book(from, 'Ian', '2026-12-17', 'Indeed'), joy = await book(from, 'Joy', '2026-12-17', 'Teamtailor'), kit = await book(other, 'Kit', '2026-12-17', 'Indeed');
  ok(ian.booked_by === her.name && joy.booked_by === me.name && kit.booked_by === third.name, 'a new Indeed booking from his sign-in is ' + her.name + '\'s; another source is his, and anyone else\'s Indeed booking is theirs');
  const eve2 = await api(from, 'saveBooking', { booking: { first_name: 'Eve', last_name: 'Test', mobile: eve.mobile, slot_date: '2026-12-18', source: 'Indeed', rebook_of: eve.id } });
  ok(eve2.booked_by === her.name && eve2.slot_date === '2026-12-18' && (await rows()).b.find(x => x[0] === 'Eve')[2] === 'no_show', 'a no-show rebooked from his sign-in stays ' + her.name.split(' ')[0] + '\'s: the missed one is a no-show, the new day is hers');
  // Link's own Indeed ad (Angad, 16 Dec: hers to send "from the app from Link marketing")
  const lia = await book(from, 'Lia', '2026-12-17', 'Indeed', { notes: 'Indeed · Link Maidenhead job' }), jus = await book(from, 'Jul', '2026-12-18', 'Indeed', { notes: 'Indeed · JUSS Uxbridge job' });
  const say = await book(from, 'Say', '2026-12-18', 'Indeed', { notes: 'Sent her the link, driving in' }), tee = await book(from, 'Tee', '2026-12-18', 'Teamtailor', { notes: 'Indeed · Link Maidenhead job' });
  const page = await api('', 'bookingInfo', { t: lia.confirm_token });
  ok(lia.company === 'LINK' && lia.booked_by === her.name && page.company === 'LINK' && page.booker === her.name.split(' ')[0] && [jus, say, tee, ian].every(x => x.company === 'JUSS') && jus.booked_by === her.name,
    'booked as "Indeed · Link Maidenhead job": ' + her.name.split(' ')[0] + '\'s and LINK\'s, on their page too; "Indeed · JUSS Uxbridge job", a note that only says "link" and another source stay JUSS\'s');
  const n0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-12-16T18:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const rem = (await getJson('/dev/pushes')).slice(n0).filter(p => /to remind for tomorrow/.test(p.body.headings.en)), forWho = id => rem.filter(p => JSON.stringify(p.body).indexOf(id) >= 0)[0];
  ok(forWho(her.id) && /Fay ⏳, Ian ⏳, Lia ⏳/.test(forWho(her.id).body.contents.en) && forWho(me.id) && /Joy/.test(forWho(me.id).body.contents.en) && !/Fay|Ian|Lia/.test(forWho(me.id).body.contents.en),
    '18:00: the reminders to send are ' + her.name.split(' ')[0] + '\'s ("' + (forWho(her.id) || { body: { headings: {} } }).body.headings.en + '"), his own Teamtailor one is his');

  console.log('the bulletins');
  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);
  const ctx = await browser.newContext(PHONE);
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, from);
  const open = async () => { const p = await ctx.newPage(); await p.goto(APP + 'index.html'); await p.waitForSelector('.tabbar button[data-tab=today]'); await p.click('.tabbar button[data-tab=today]'); await p.waitForSelector('#bullDaily'); return p; };
  let p = await open();
  const infoIs = re => p.waitForFunction(r => { const i = document.getElementById('bimg'); return i && new RegExp(r).test(i.dataset.info || ''); }, re, { timeout: 15000 }).then(async () => JSON.parse(await p.getAttribute('#bimg', 'data-info')));
  const names = i => i.rows.map(r => r.replace(/^\S+ /, '')).join(', '), notes = () => p.innerText('#bnotes').catch(() => ''), first = her.name.split(' ')[0];
  const kind = async k => { await p.click('#bkind button[data-k=' + k + ']'); return infoIs('"kind":"' + k + '"'); };
  const saveImg = async f => fs.writeFileSync(path.join(SHOTS, f), Buffer.from(await p.$eval('#bimg', i => fetch(i.src).then(r => r.arrayBuffer()).then(x => Array.from(new Uint8Array(x))))));
  await p.click('#bullDaily');
  const day = await infoIs('"kind":"daily"');
  ok(day.attended === 5 && names(day) === first + ' 3, Nathan 2' && day.office.attended === 1 && /the office's 1 attended today/.test(await notes()),
    'Wednesday\'s poster: 4 attended, "' + names(day) + '"; ' + me.name.split(' ')[0] + '\'s and ' + third.name.split(' ')[0] + '\'s own are still off it (' + day.office.attended + ')');
  await saveImg('1-daily.jpg');
  const mid = await kind('midweek');
  await p.click('#bedit summary');
  let msg = await p.inputValue('#bm0');
  ok(mid.midTotal === 8 && names(mid) === first + ' 6, Nathan 2' && msg === 'The weekly recruitment incentive is still up for grabs!', 'Midweek: 8 attended, "' + names(mid) + '"; on 6 she isn\'t "already qualified" for an incentive she can\'t earn: "' + msg + '"');
  await saveImg('2-midweek.jpg');
  const wk = await kind('weekly');
  ok(names(wk) === first + ' 6, Nathan 2' && wk.office.attended === 1, 'Week top 5: "' + names(wk) + '"');

  // "When she sends the end of the day, like WhatsApp, she's able to send it from the app from Juss Marketing" (Angad, 16 Dec 2026)
  console.log(first + '\'s phone: the WhatsApps');
  const jctx = await browser.newContext(PHONE);
  await jctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await jctx.addInitScript(x => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(x)); } catch (e) {} }, jess);
  const jp = await jctx.newPage();
  const waText = href => decodeURIComponent((String(href).match(/[?&]text=([^&]*)/) || [])[1] || '');
  await jp.goto(APP + 'index.html?c=bookrem'); await jp.waitForSelector('.sheet #bkprog');
  const remind = waText(await jp.getAttribute('.sheet .trow:has-text("Fay Test") a[data-bks]', 'href')), list = await jp.innerText('.sheet');
  ok(/Fay Test/.test(list) && /Ian Test/.test(list) && /Signed by you/.test(list) && /^Hey Fay! 👋/.test(remind) && /\*Tomorrow’s the day!\*/.test(remind) && /at \*JUSS Marketing\*/.test(remind) &&
    remind.endsWith('Kind regards,\n*' + her.name + '*\nIn association with *JUSS Marketing Ltd*'),
    'the 18:00 alert opens tomorrow\'s reminders: one tap each, from JUSS Marketing, ending "' + remind.split('\n').slice(-3).join(' / ') + '"');
  await jp.screenshot({ path: path.join(SHOTS, '4-jess-reminders.png') });
  const lRem = waText(await jp.getAttribute('.sheet .trow:has-text("Lia Test") a[data-bks]', 'href'));
  ok(/at \*LINK Marketing\*/.test(lRem) && lRem.endsWith('Kind regards,\n*' + her.name + '*\nIn association with *LINK Marketing Ltd*') && !/JUSS/.test(lRem),
    'Link\'s own ad: the reminder is LINK Marketing\'s all the way through, ending "' + lRem.split('\n').slice(-3).join(' / ') + '"');
  await jp.goto(APP + 'index.html?c=thanks'); await jp.waitForSelector('.sheet .trow:has-text("Cat Test")');
  const ty = waText(await jp.getAttribute('.sheet .trow:has-text("Cat Test") a.JUSS', 'href')), alt = await jp.getAttribute('.sheet .trow:has-text("Cat Test") a.JUSS', 'class');
  ok(/in association with \*JUSS Marketing\*/.test(ty) && ty.endsWith('*' + her.name + '*, on behalf of JUSS Marketing recruitment team') && !/\balt\b/.test(alt),
    'and today\'s thank-yous: JUSS is the button offered first for an Indeed one, ending "' + ty.split('\n').pop() + '"');
  await jp.screenshot({ path: path.join(SHOTS, '5-jess-thanks.png') });
  await jctx.close();
  // One more the next day: still never "qualified"
  await setTime('2026-12-17T09:45:00+00:00'); await come(fay, 'Fay'); await rate(); await setTime('2026-12-17T13:00:00+00:00');
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)); await p.close(); p = await open();
  await p.click('#bullWeek'); const wk5 = await infoIs(first + ' 7'); await p.click('#bedit summary'); msg = await p.inputValue('#bm0');
  ok(names(wk5) === first + ' 7, Nathan 2' && /still up for grabs/.test(msg) && !/Well done to those who hit/.test(msg), 'on 7: top of the Week top 5, and the incentive is "still up for grabs" (only bookers earn it)');
  await saveImg('3-week.jpg');
  const last = (await api(from, 'listWeek', { weekEnding: '2026-12-13' })).items;
  ok(last.length === 1 && last[0].booker_name === me.name && last[0].office === true, 'the week before is as it was posted: not hers, not on it');
  // Lia missed the 17th and was rebooked from his sign-in, with nothing said about Link this time
  const lia2 = await api(from, 'saveBooking', { booking: { first_name: 'Lia', last_name: 'Test', mobile: lia.mobile, slot_date: '2026-12-18', source: 'Indeed', rebook_of: lia.id } });
  await setTime('2026-12-18T09:45:00+00:00'); await come(lia2, 'Lia');
  const lc = (await api(from, 'listDay', { date: '2026-12-18' })).items.find(x => /^Lia/.test(x.full_name));
  ok(lia2.company === 'LINK' && lia2.booked_by === her.name && lc.brand === 'LINK' && lc.booker_name === her.name, 'a Link no-show rebooked stays LINK\'s and hers; and checked in, the thank-you is LINK\'s');
  // Appts Attended (Angad, 17 Dec: "I can't see them updating. We've had more appointments than what I can see there"): her own row from
  // that week, counted, with no target; the incentive figures and Monday's email still count bookers only
  const pay = await api(from, 'payReport', { weekEnding: '2026-12-20' }), jr = pay.rows.find(r => r.name === her.name), nr = pay.rows.find(r => r.name === nathan.name);
  const payOld = await api(from, 'payReport', { weekEnding: '2026-12-13' });
  ok(jr && jr.admin === true && jr.active === false && jr.net === 7 && jr.attended === 8 && nr && !nr.admin && !payOld.rows.some(r => r.name === her.name),
    'Appts Attended has a row for ' + first + ' from that week: ' + (jr ? jr.net + ' appointments, ' + jr.attended + ' checked in' : 'none') + ', marked no incentive; the week before has none, as it was');
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF)); await p.close(); p = await open();
  await p.click('.tabbar button[data-tab=pay]'); await p.waitForSelector('.payrow.payadmin');
  const prow = await p.innerText('.payrow.payadmin'), psum = await p.innerText('#page');
  ok(new RegExp('^·\\s*' + her.name).test(prow.trim()) && /Indeed · no incentive/.test(prow) && /8 checked in/.test(prow) && !/\/5/.test(prow) && !(await p.$('.payrow.payadmin .bar')) &&
    /HIT 5/i.test(psum) && /0\/1/.test(psum) && /except Jess, whose appointments \(the Indeed sessions'\) have a row of their own, with no target/.test(psum),
    'on the page: "' + her.name + ' · Indeed · no incentive · 8 checked in", no rank, no bar, no "/5"; "Hit 5" still counts bookers only (0/1)');
  await p.screenshot({ path: path.join(SHOTS, '6-appts-attended.png'), fullPage: true });
  const m0 = (await getJson('/dev/pushes')).length;
  await setTime('2026-12-21T09:05:00+00:00'); await post('/dev/run', { fn: 'mondayPayReportEmail' });
  const mon = (await getJson('/dev/pushes')).slice(m0).find(x => /Recruitment incentive report/.test(x.body.headings.en));
  ok(mon && /^0 of 1 bookers hit 5 net\./.test(mon.body.contents.en), 'Monday\'s incentive report counts bookers only: "' + (mon ? mon.body.contents.en : '') + '"');
  // An Indeed booking's appointment stays hers: nobody but the rule's owner moves one, and one moved before is put back, once
  const lid = lc.id, moved = () => api(from, 'getCandidate', { id: lid }).then(c => c.booker_name);
  const no = await api(other, 'reassignBooker', { id: lid, booker_id: nathan.id }).then(() => '', e => e.message);
  ok(no === 'Lia came from an Indeed booking, and those are ' + first + '\'s (Angad\'s rule, for the bulletin and everywhere). Only ' + me.name.split(' ')[0] + ' can move one.' && await moved() === her.name,
    'another admin can\'t move it off her: "' + no + '"');
  await ev("(() => { const c = readTable('Candidates').filter(x => x.id === '" + lid + "')[0], n = usersAll().filter(u => u.name === 'Nathan Mcgrath')[0]; c.booker_id = n.id; c.booker_name = n.name; writeRow('Candidates', c); " +
    "PropertiesService.getScriptProperties().deleteProperty('INDEED_BACK_TO_JESS'); delete MEMO.Candidates; return 1; })()");
  await post('/dev/run', { fn: 'keepWarm' });
  const back = JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.action === 'reassign' && l.candidate_id === '" + lid + "').map(l => l.detail))")).pop();
  ok(await moved() === her.name && /^Nathan Mcgrath → /.test(back) && /whoever it was moved to\)$/.test(back), 'one moved to someone else before this (as on the morning of 17 Dec) goes back to her, once: "' + back + '"');
  await api(from, 'reassignBooker', { id: lid, booker_id: nathan.id }); await post('/dev/run', { fn: 'keepWarm' });
  ok(await moved() === nathan.name, me.name.split(' ')[0] + ' himself can still move one, and it stays where he put it');

  // The office's appointments are credited to Jess (Angad, 17 Dec: "Rubal's appointment also goes to Jess in the office… And Satpal's
  // appointments are also credited to Jess. Make it a rule"): from the week of Mon 14 Dec, at check-in, on Booker → Save, and once for
  // the ones already in. Rubal's booking stays hers (Hal's, above: booked by her, his check-in is Jess's and on Jess's bulletin numbers)
  const sat = (await api(from, 'listUsers')).users.find(u => u.name === 'Satpal Oshan');
  const when = JSON.parse(await ev("JSON.stringify(['2026-12-13', '2026-12-14'].map(d => [" + JSON.stringify(third.name) + ", 'Satpal Oshan'].map(n => creditTo(usersAll().filter(u => u.name === n)[0], d).name)))"));
  ok(JSON.stringify(when) === JSON.stringify([[third.name, 'Satpal Oshan'], [her.name, her.name]]) && (await whoB()).Hal === third.name,
    'the rule starts the week of Mon 14 Dec: before it ' + third.name.split(' ')[0] + '\'s and Satpal\'s are their own, from it they\'re ' + first + '\'s; ' + third.name.split(' ')[0] + '\'s booking on Book Appts stays hers');
  await setTime('2026-12-21T09:50:00+00:00');
  const sci = await api('', 'checkin', { form: { full_name: 'Sol Test', mobile: '07700900299', email: 'sol@example.com', over18: 'Yes', rtw: 'British or Irish citizen', privacy_ok: true, source: 'Indeed', booker_id: sat.id, booker_typed: sat.name } });
  const sc2 = await api(from, 'getCandidate', { id: sci.id });
  const slog = JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.candidate_id === '" + sci.id + "' && l.action === 'auto_booker').map(l => l.detail))"))[0];
  ok(sc2.booker_name === her.name && sc2.booker_typed === 'Satpal Oshan' && sc2.company === sat.company && /^Satpal Oshan's → /.test(slog || ''),
    'someone picks Satpal at check-in: credited to ' + first + ', still in Satpal\'s company (' + sat.company + '), and the log says why: "' + slog + '"');
  const nc = await api(other, 'reassignBooker', { id: lid, booker_id: third.id });
  const rlog = JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.candidate_id === '" + lid + "' && l.action === 'reassign').map(l => l.detail))")).pop();
  ok(nc.booker_name === her.name && /\(picked /.test(rlog) && /theirs are credited to /.test(rlog), 'Booker → Save with ' + third.name.split(' ')[0] + ' picked: it lands on ' + first + ' ("' + rlog + '")');
  await ev("(() => { const c = readTable('Candidates').filter(x => x.id === '" + sci.id + "')[0], s = usersAll().filter(u => u.name === 'Satpal Oshan')[0]; c.booker_id = s.id; c.booker_name = s.name; writeRow('Candidates', c); " +
    "PropertiesService.getScriptProperties().deleteProperty('OFFICE_TO_JESS'); delete MEMO.Candidates; return 1; })()");
  await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
  const olog = JSON.parse(await ev("JSON.stringify(readTable('Log').filter(l => l.candidate_id === '" + sci.id + "' && l.action === 'reassign').map(l => l.detail))"));
  ok((await api(from, 'getCandidate', { id: sci.id })).booker_name === her.name && olog.length === 1 && /^Satpal Oshan → /.test(olog[0]) && /Satpal's appointments are credited to /.test(olog[0]),
    'one already under Satpal\'s name this week goes to ' + first + ', once: "' + olog[0] + '"');

  // Once: a rating changed by mistake on 17 Dec goes back to what it was, only if it's still exactly as that tap left it
  const putBack = async (rag, at) => {
    await ev("(() => { delete MEMO.Candidates; const old = readTable('Candidates').filter(x => x.id === '5109a973543e')[0]; " +
      "const row = { id: '5109a973543e', created_at: '2026-11-02 09:28', attended_date: '2026-11-02', week_ending: '2026-11-08', full_name: 'Put Back', mobile: '07700900998', email: 'pb@example.com', " +
      "in_room: 'TRUE', rag: '" + rag + "', stars: '4', notes_at: '" + at + "' }; if (old) { Object.assign(old, row); writeRow('Candidates', old); } else appendRow('Candidates', row); " +
      "PropertiesService.getScriptProperties().deleteProperty('RATING_PUT_BACK'); delete MEMO.Candidates; return 1; })()");
    await post('/dev/run', { fn: 'keepWarm' }); await post('/dev/run', { fn: 'keepWarm' });
    return JSON.parse(await ev("JSON.stringify((() => { delete MEMO.Candidates; const c = readTable('Candidates').filter(x => x.id === '5109a973543e')[0]; return [c.rag, String(c.stars), readTable('Log').filter(l => l.candidate_id === c.id && /put back/.test(l.detail)).length]; })())"));
  };
  const pb1 = await putBack('A', '2026-12-17 12:27'), pb2 = await putBack('G', '2026-12-17 12:40');
  ok(JSON.stringify(pb1) === '["R","",1]' && JSON.stringify(pb2) === '["G","4",1]',
    'a rating changed by mistake at 12:27 on 17 Dec goes back to Red with no stars, once, with a log line; one changed by hand since is left as it is');

  // The reminders are the office phone's job (Angad, 17 Dec 2026: "Only the Office login should get the alert to send reminders"). From
  // 17 Dec the 18:00 alert for every booking that isn't a BA's own is one alert to whoever has the office phone, whoever booked them
  // (on 16 Dec, above, each went to whoever booked them). Jess and Rubal can still send from the list ("Jess should be able to send
  // reminders… And Rubal")
  console.log('the reminders: the office phone\'s');
  const officeName = await ev('CONFIG.HYRRE.MANAGER');
  await api(from, 'saveUser', { user: { name: officeName, email: 'officephone@example.com', company: 'JUSS', roles: ['booker', 'admin'], active: true } });
  const office = (await api(from, 'listUsers')).users.find(u => u.name === officeName), officeTok = await loginApi('officephone@example.com');
  await setTime('2026-12-21T12:00:00+00:00');
  const pat = await book(from, 'Pat', '2026-12-22', 'Indeed'), quin = await book(other, 'Quin', '2026-12-22', 'Indeed'), rae = await book(jess, 'Rae', '2026-12-22', 'Teamtailor');
  const n1 = (await getJson('/dev/pushes')).length;
  await setTime('2026-12-21T18:05:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const rem2 = (await getJson('/dev/pushes')).slice(n1).filter(p => /to remind for tomorrow/.test(p.body.headings.en));
  const got = id => rem2.filter(p => JSON.stringify(p.body).indexOf(id) >= 0).map(p => p.body.headings.en).sort().join(' | ');
  const one = rem2[0] || { body: { headings: {}, contents: {} } }, f1 = u => u.name.split(' ')[0];
  ok(pat.booked_by === her.name && quin.booked_by === third.name && rae.booked_by === her.name && rem2.length === 1 && got(office.id) === '📲 3 to remind for tomorrow' &&
    one.body.contents.en === 'Tuesday\'s 10:00 presentation: Pat ⏳, Quin ⏳, Rae ⏳. Tap to send the reminders, signed by you.',
    'Mon 21 Dec 18:00: one alert, to the office phone (' + f1(office) + '), for everyone booked for tomorrow whoever booked them: "' + one.body.headings.en + '" / "' + one.body.contents.en + '"');
  ok(got(her.id) === '' && got(third.id) === '' && got(me.id) === '' &&
    (await ev("JSON.stringify([remindOffice('2026-12-16'), (remindOffice('2026-12-17') || {}).name])")) === JSON.stringify([null, office.name]),
    'nobody else is alerted: not ' + f1(her) + ' (who booked two of them), not ' + f1(third) + ', not ' + f1(me) + '; the rule starts on 17 Dec (before it, each booking\'s alert went to whoever booked it)');
  const sent = [await api(other, 'bookingAction', { id: pat.id, act: 'sent', kind: 'remind', via: 'whatsapp' }), await api(officeTok, 'bookingAction', { id: quin.id, act: 'sent', kind: 'remind', via: 'whatsapp' }),
    await api(jess, 'bookingAction', { id: rae.id, act: 'sent', kind: 'remind', via: 'sms' })];
  await setTime('2026-12-21T18:20:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  ok(sent[0].remind_by === third.name && sent[1].remind_by === office.name && sent[2].remind_by === her.name && sent.every(b => /^2026-12-21 18:0/.test(b.remind_at)) &&
    (await getJson('/dev/pushes')).slice(n1).filter(p => /to remind for tomorrow/.test(p.body.headings.en)).length === 1,
    'all three can still send from the list: ' + f1(third) + ' sends ' + f1(her) + '\'s Pat, the office phone sends ' + f1(third) + '\'s Quin, ' + f1(her) + ' sends her own; no second alert that evening');
  // With nobody named for the office phone (their login switched off), it falls back: each booking's alert to whoever booked it
  await api(from, 'saveUser', { user: { id: office.id, name: office.name, email: office.email, company: 'JUSS', roles: ['booker', 'admin'], active: false } });
  ok((await ev("String(remindOffice('2026-12-22'))")) === 'null', 'the office phone\'s login switched off: nobody is "the office", so each booking\'s alert goes back to whoever booked it');

  await browser.close();
  require('./watch').report(pageErrors); passed++;
  console.log('\nALL ' + passed + ' INDEED CREDIT CHECKS PASSED (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  process.exit(0);
})().catch(e => { console.error('\nFAILED:', e); process.exit(1); });
