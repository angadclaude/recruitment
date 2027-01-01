// The 23 Dec 2026 fault hunt (Angad: "identify any faults in the app… Find faults, rectify them, and come back"): one check for
// each thing found and fixed, so none comes back. Christmas closures (the one-tap day, the form's days, "sorry we missed you";
// the alerts themselves go as normal: his decision), a decision or an outcome sent twice, a Team save over a list read before the lock, half an emoji, a starter
// added twice, an approval from before a conviction was declared, a leaver's record and logins, a booker's Day 1 changes from the
// day on, a Day 1 link after the day, what the login says and logs. Both back ends.
// Usage: node app/build.js && node app/dev/faults.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8804, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const SHOTS = process.argv[2] || './shots-faults';
fs.mkdirSync(SHOTS, { recursive: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const PG = process.env.JL_BACKEND === 'pg';

const server = spawn(process.execPath, [path.join(__dirname, 'server.js'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'] });
const ready = new Promise(r => server.stdout.on('data', d => { if (/dev server/.test(String(d))) r(); }));
process.on('exit', () => server.kill());

const post = (p, b) => fetch(BASE + p, { method: 'POST', body: JSON.stringify(b) }).then(r => r.json());
const getJson = p => fetch(BASE + p).then(r => r.json());
const call = (token, action, payload) => post('/api', Object.assign({ action, token }, payload || {}));
async function api(token, action, payload) { const r = await call(token, action, payload); if (!r.ok) throw new Error(action + ': ' + r.error); return r.data; }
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
const pushes = async () => (await getJson('/dev/pushes')).map(p => p.body.headings.en);

(async () => {
  await ready;
  console.log('setup (' + (PG ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });
  await setTime('2026-12-21T09:00:00+00:00');
  // Whoever the server's first admin is: no address is written here
  const adminMail = await ev('usersAll().filter(u => isAdmin(u) && u.email && truthy(u.active))[0].email');
  const admin = await loginApi(adminMail), adminName = (await api(admin, 'me')).user.name;
  const add = (name, mail, roles) => api(admin, 'saveUser', { user: { name, email: mail, company: 'JUSS', roles, active: true } });
  await add('Nina Booker', 'nina@example.com', ['booker']);
  const nina = (await api(admin, 'listUsers')).users.find(u => u.name === 'Nina Booker'), ninaT = await loginApi('nina@example.com');
  let seq = 0;
  const come = async (name, booker, extra) => {
    seq++;
    const r = await api('', 'checkin', { form: { full_name: name + ' Fault', mobile: '07700900' + (500 + seq), email: name.toLowerCase() + '@example.com', over18: 'Yes', rtw: 'British or Irish citizen', privacy_ok: true, source: 'Indeed', booker_id: booker ? booker.id : '', booker_typed: booker ? booker.name : '' } });
    await ev("(() => { const c = readTable('Candidates').find(x => x.id === '" + r.id + "'); c.in_room = 'TRUE'; c.rag = '" + ((extra && extra.rag) || 'G') + "'; c.stars = '4';" + (extra && extra.noEval ? '' : " c.eval_at = nowStr();") + (extra && extra.yes ? " c.q13_unspent = 'Yes';" : '') + " writeRow('Candidates', c); delete MEMO.Candidates; return 1; })()");
    return r;
  };

  console.log('the login: what it logs and what it says');
  await ev("(() => { log(null, 'login_code', '', 'stranger.person@example.org · no active team member with this email'); log(null, 'login_code', '', 'nina@example.com · emailed'); log({ name: 'Jess Grace' }, 'user_save', '', 'Pat Booker booker active=TRUE · other names: Sam | someone.else@example.org'); log({ name: 'Jess Grace' }, 'welcome_email', 'abc', 'from team@example.com'); const u = readTable('Users').find(x => x.name === 'Nina Booker'); u.aliases = 'Nina B | nina.private@example.org'; writeRow('Users', u); usersChanged(); return 1; })()");
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await logOf('login_code')).some(d => /^stranger\.person@/.test(d)), 'before 22 Dec the old lines are left as they were');
  await setTime('2026-12-23T07:00:00+00:00');
  await post('/dev/run', { fn: 'keepWarm' });
  let lc = await logOf('login_code');
  ok(lc.indexOf('st…@example.org · no active team member with this email') >= 0 && lc.indexOf('Nina Booker · emailed') >= 0 && !lc.some(d => /[a-z]{3,}@/i.test(d)),
    'once, from 22 Dec: every login line already in the Log says who by name, or with the address cut ("st…@example.org"), never a whole address');
  ok((await logOf('user_save')).some(d => d === 'Pat Booker booker active=TRUE · other names: Sam | so…@example.org') && (await logOf('welcome_email')).join() === 'from team@example.com',
    'an address typed in as an "other name" is cut the same way in the Log; the welcome-email line keeps the team mailbox it went from');
  ok((await ev("readTable('Users').find(x => x.name === 'Nina Booker').aliases")) === 'Nina B', 'and an "other name" still held that was an address is gone from Team');
  await call('', 'requestCode', { email: 'Someone.New@Example.org' });
  for (let i = 0; i < 5; i++) await call('', 'requestCode', { email: 'nina@example.com' });
  lc = await logOf('login_code');
  ok(lc.indexOf('so…@example.org · no active team member with this email') >= 0 && lc.indexOf('Nina Booker · limit reached') >= 0 && !lc.some(d => /[a-z]{3,}@/i.test(d)), 'new login lines the same: "so…@example.org · no active team member…", "Nina Booker · limit reached"');
  await setTime('2026-12-23T07:20:00+00:00');
  await call('', 'requestCode', { email: 'nina@example.com' });
  const own = (await getJson('/dev/mail')).filter(x => x.to === adminMail).pop();
  await call('', 'requestCode', { email: adminMail, for: 'slides' });
  const sl = (await getJson('/dev/mail')).filter(x => x.to === adminMail).pop();
  ok(/^Your login code: \d{6}$/.test(own.subject) && !/Slough/.test(own.htmlBody) && /^Slough Appointment Slides: your login code: \d{6}$/.test(sl.subject) && /code to open the <b>Slough Appointment Slides<\/b> is:/.test(sl.htmlBody),
    'a code asked for from the Slough slides says so in its email ("' + sl.subject.replace(/\d{6}/, '123456') + '"); the app\'s own email is unchanged');
  const said = [];
  for (let i = 0; i < 7; i++) said.push((await call('', 'verifyCode', { email: 'nina@example.com', code: '000000' })).error);
  const stranger = (await call('', 'verifyCode', { email: 'nobody@example.org', code: '000000' })).error;
  ok(said.every(x => x === stranger) && /isn't right or has expired/.test(stranger), 'seven wrong codes for someone on the team read exactly like one for a stranger (it used to say "Too many attempts" only for a team member)');
  let r = await call(admin, 'saveUser', { user: { name: 'someone@example.org', email: 'so@example.com', company: 'LINK', roles: ['booker'], active: true } });
  ok(!r.ok && /looks like an email address/.test(r.error), 'an address typed as a name is refused (names go to the public check-in page): "' + r.error + '"');
  await api(admin, 'saveUser', { user: Object.assign({}, nina, { email: 'nina@example.com', aliases: 'Nina B | Nina 07700 900111 | Skye Promotions' }) });
  ok((await ev("readTable('Users').find(x => x.name === 'Nina Booker').aliases")) === 'Nina B | Skye Promotions', 'an other name with a phone number in it is dropped');

  console.log('a decision or an outcome sent twice');
  await setTime('2026-12-23T09:50:00+00:00');
  const amy = (await come('Amy', null, { yes: true })).id;
  await setTime('2026-12-23T11:00:00+00:00');
  await api(admin, 'adminDecision', { id: amy, decision: 'rejected', note: '' });
  await setTime('2026-12-23T11:01:00+00:00');
  await api(admin, 'adminDecision', { id: amy, decision: 'rejected', note: '' });
  let a = await row(amy);
  ok(JSON.parse(a.outcome_log).length === 1 && (await logOf('admin_rejected', amy)).length === 1 && a.admin_at === '2026-12-23 11:00', 'Decline sent twice (a second tap, or the phone asking again): one line in the call log, one in the Log');
  const un = await api(admin, 'adminUndo', { id: amy });
  a = await row(amy);
  ok(un.outcome === '' && un.admin_check === 'TRUE' && a.outcome_at === '' && !a.outcome_log, '↩️ Undo then puts them right back: no outcome, the admin check waiting (it used to say "undone" and leave them Not suitable)');
  await ev("(() => { const c = readTable('Candidates').find(x => x.id === '" + amy + "'); c.outcome = 'Not suitable'; c.admin_status = 'rejected'; c.admin_at = '2026-12-23 11:05'; c.admin_by = 'X'; c.outcome_at = '2026-12-23 11:04'; c.outcome_log = JSON.stringify([{ at: '2026-12-23 11:04', by: 'X', o: 'Not suitable', n: 'Declined by admin' }, { at: '2026-12-23 11:05', by: 'X', o: 'Not suitable', n: 'Declined by admin' }]); writeRow('Candidates', c); delete MEMO.Candidates; return 1; })()");
  await api(admin, 'adminUndo', { id: amy });
  a = await row(amy);
  ok(a.outcome === '' && a.outcome_at === '' && !a.outcome_log, 'a double decline already in the data: Undo takes both lines off');
  const bea = (await come('Bea', nina, { rag: 'R' })).id;
  await api(ninaT, 'saveOutcome', { id: bea, outcome: 'Academy booked', academy_date: '2027-01-04', outcome_notes: '' });
  const p0 = (await pushes()).filter(t => /New starter to onboard: Bea/.test(t)).length;
  await api(admin, 'adminDecision', { id: bea, decision: 'approved', note: '' });
  await api(admin, 'adminDecision', { id: bea, decision: 'approved', note: '' });
  ok((await pushes()).filter(t => /New starter to onboard: Bea/.test(t)).length === p0 + 1 && (await logOf('admin_approved', bea)).length === 1, 'Approve sent twice: one "🚀 New starter to onboard", one Log line');
  const cal = (await come('Cal', nina)).id;
  await setTime('2026-12-23T12:00:00+00:00');
  const out = { id: cal, outcome: 'No answer', outcome_notes: 'rang twice' };
  await api(ninaT, 'saveOutcome', out); await setTime('2026-12-23T12:01:00+00:00'); await api(ninaT, 'saveOutcome', out);
  ok(JSON.parse((await row(cal)).outcome_log).length === 1 && (await logOf('outcome', cal)).length === 1, 'the same outcome sent twice inside two minutes: one call-log line, one Log line');
  await api(ninaT, 'saveOutcome', Object.assign({}, out, { outcome_notes: 'rang a third time' }));
  await setTime('2026-12-23T12:10:00+00:00'); await api(ninaT, 'saveOutcome', Object.assign({}, out, { outcome_notes: 'rang a third time' }));
  ok(JSON.parse((await row(cal)).outcome_log).length === 3, 'a different note, or the same call logged again ten minutes later, is a new line as before');
  const longNote = 'a'.repeat(1999) + '😀 and more';
  r = await call(ninaT, 'saveOutcome', { id: cal, outcome: 'Declined', outcome_notes: longNote });
  const kept = (await row(cal)).outcome_notes;
  ok(r.ok && (await row(cal)).outcome === 'Declined' && (!PG || kept.length === 1999), 'a note cut at 2,000 characters in the middle of an emoji still saves' + (PG ? ' (the half emoji is dropped: ' + kept.length + ' characters kept)' : '') + '; it used to be refused for ever, with every later save on that phone waiting behind it');

  console.log('Team: a save never lands on the wrong person');
  await add('Bob Leaver', 'bob@example.com', ['booker']); await add('Cara Stays', 'cara@example.com', ['booker']); await add('Dan Next', 'dan@example.com', ['booker']);
  const cara = (await api(admin, 'listUsers')).users.find(u => u.name === 'Cara Stays');
  // As two server copies do it: this copy read the team before the lock, another deleted Bob meanwhile, then this one saves Cara
  await ev("(() => { MEMO = {}; const me = usersAll().find(u => u.name === '" + adminName + "'); const all = readTable('Users'); const bob = all.find(u => u.name === 'Bob Leaver'); sheet('Users').deleteRow(bob._row); " +
    "saveUser({ user: { id: '" + cara.id + "', name: 'Cara Stays', email: 'cara@example.com', company: 'JUSS', roles: ['booker', 'presenter'], active: true } }, me); return 1; })()");
  const team = JSON.parse(await ev("(() => { delete MEMO.Users; return JSON.stringify(readTable('Users').map(u => u.name + ':' + u.roles)); })()"));
  ok(team.indexOf('Cara Stays:booker,presenter') >= 0 && team.indexOf('Dan Next:booker') >= 0 && team.filter(x => /^Cara Stays/.test(x)).length === 1 && !team.some(x => /^Bob Leaver/.test(x)),
    'someone deleted while another admin\'s save was on its way: the save lands on the right person, nobody is overwritten or doubled (' + team.filter(x => /Cara|Dan/.test(x)).join(' · ') + ')');
  await setTime('2026-12-23T13:00:00+00:00');
  const st = { full_name: 'Sam Starter', mobile: '07700900777', company: 'JUSS', campaign: 'HF', weekEnding: '2026-12-27' };
  await api(admin, 'addStarter', st); r = await call(admin, 'addStarter', st);
  ok(!r.ok && /already on this week's list/.test(r.error) && Number(await ev("readTable('Availability').filter(a => a.full_name === 'Sam Starter').length")) === 1, 'the same starter added twice to a week: refused, one row ("' + r.error + '")');

  console.log('someone who has left');
  await add('Lea Leaver', 'lea@example.com', ['booker', 'presenter']);
  const lea = (await api(admin, 'listUsers')).users.find(u => u.name === 'Lea Leaver'), leaT = await loginApi('lea@example.com');
  ok((await call(leaT, 'me')).ok, 'Lea is logged in');
  await api(admin, 'saveUser', { user: Object.assign({}, lea, { email: 'lea@example.com', active: false }) });
  ok(!(await call(leaT, 'me')).ok, 'switched off: refused at once');
  r = await call(admin, 'saveUser', { user: Object.assign({}, lea, { name: 'Zoe Newperson', email: 'zoe@example.com', roles: ['admin'], active: true }) });
  ok(!r.ok && /has left/.test(r.error), 'her record can\'t be turned into someone else\'s, though she has no candidates ("' + r.error.slice(0, 70) + '…")');
  await api(admin, 'saveUser', { user: Object.assign({}, lea, { email: 'lea@example.com', active: true }) });
  ok(!(await call(leaT, 'me')).ok && (await call(await loginApi('lea@example.com'), 'me')).ok, 'switched on again: her old phone is still logged out (she logs in afresh)');
  const dee = (await come('Dee', nina)).id;
  await api(admin, 'saveUser', { user: Object.assign({}, lea, { email: 'lea@example.com', active: false }) });
  r = await call(admin, 'reassignBooker', { id: dee, booker_id: lea.id });
  ok(!r.ok && /no longer has access/.test(r.error) && (await row(dee)).booker_id === nina.id, 'Booker → Save to someone switched off is refused ("' + r.error + '")');

  console.log('an approval from before a conviction was declared');
  await setTime('2026-12-23T13:30:00+00:00');
  const eva = await come('Eva', nina, { rag: 'R', noEval: true });
  await api(ninaT, 'saveOutcome', { id: eva.id, outcome: 'Academy booked', academy_date: '2027-01-04', outcome_notes: '' });
  await api(admin, 'adminDecision', { id: eva.id, decision: 'approved', note: 'fine on the RED' });
  const answers = {}; JSON.parse(await ev('JSON.stringify(EVAL_REQUIRED)')).forEach(k => { answers[k] = k === 'q1_excitement' ? '8' : 'x'; });
  answers.q13_unspent = 'Yes';
  const needed = async () => (await logOf('alert', eva.id)).filter(d => /Decision needed: Eva/.test(d)).length, d0 = await needed();
  r = await call('', 'submitEval', { id: eva.id, resume: eva.resume, answers });
  a = await row(eva.id);
  ok(r.ok && a.admin_status === 'pending' && (await needed()) === d0 + 1, 'rated RED, booked, approved for the RED, then the evaluation arrives with the answer: the booking waits again and the admins are told (the earlier approval used to cover it)');
  const fox = (await come('Fox', nina, { rag: 'R' })).id;
  await api(ninaT, 'saveOutcome', { id: fox, outcome: 'Academy booked', academy_date: '2027-01-04', outcome_notes: '' });
  await api(admin, 'adminDecision', { id: fox, decision: 'approved', note: '' });
  await api(admin, 'fixConviction', { id: fox, answer: 'Yes' });
  ok((await row(fox)).admin_status === 'pending', 'the same when an admin sets the answer on someone approved before it');

  console.log('Day 1: a booker from the day on, and the link after the day');
  await setTime('2026-12-23T14:00:00+00:00');
  const gil = (await come('Gil', nina)).id, hue = (await come('Hue', nina)).id;
  for (const id of [gil, hue]) await api(ninaT, 'saveOutcome', { id, outcome: 'Academy booked', academy_date: '2027-01-04', outcome_notes: '' });
  r = await call(ninaT, 'markDay1', { id: gil, status: 'next_day', from: '2027-01-04' });
  ok(r.ok && r.data.academy_date === '2027-01-05', 'before the day a booker can still move their own starter (Mon → Tue)');
  await api(ninaT, 'markDay1', { id: gil, status: 'prev_day', from: '2027-01-05' });
  await setTime('2027-01-04T10:00:00+00:00');
  await api(admin, 'markDay1', { id: gil, status: 'arrived' });
  const tried = [];
  for (const s of ['dropped', 'next_day', '']) tried.push(await call(ninaT, 'markDay1', { id: gil, status: s, from: '2027-01-04' }));
  const g = await row(gil);
  ok(tried.every(x => !x.ok && /From their Day 1 on|ticked by Jess or Rubal/.test(x.error)) && g.day1_status === 'arrived' && g.academy_date === '2027-01-04', 'from the day on their booker can\'t drop, move or undo: the admin\'s Arrived stands ("' + tried[0].error + '")');
  const tokOf = id => ev("readTable('Candidates').find(x => x.id === '" + id + "').welcome_token");
  await api(admin, 'markDay1', { id: hue, status: 'no_show' });
  await setTime('2027-01-06T10:30:00+00:00');
  const c0 = (await pushes()).filter(t => /confirmed Day 1/.test(t)).length;
  r = await call('', 'confirmAcademy', { t: await tokOf(hue) });
  ok(!r.ok && /been and gone/.test(r.error) && !(await row(hue)).academy_confirmed_at && (await pushes()).filter(t => /confirmed Day 1/.test(t)).length === c0, 'a no-show tapping Confirm two days later: "' + r.error + '", nothing recorded, no "✅ confirmed Day 1!" to their booker');
  const ian = (await come('Ian', nina)).id;
  await api(ninaT, 'saveOutcome', { id: ian, outcome: 'Academy booked', academy_date: '2027-01-11', outcome_notes: '' });
  r = await call('', 'confirmAcademy', { t: await tokOf(ian) });
  ok(r.ok && !!(await row(ian)).academy_confirmed_at, 'a Day 1 still to come confirms as before');
  await api(ninaT, 'markDay1', { id: ian, status: '' }).catch(() => {});
  const jo = (await come('Jo', nina)).id;
  await api(ninaT, 'saveOutcome', { id: jo, outcome: 'Academy booked', academy_date: '2027-01-11', outcome_notes: '' });
  await api(ninaT, 'markDay1', { id: jo, status: 'dropped' });
  r = await call('', 'confirmAcademy', { t: await tokOf(jo) });
  ok(!r.ok && /isn't active/.test(r.error), 'someone who dropped out can\'t confirm ("' + r.error + '")');

  console.log('Christmas: the office is closed 24, 25, 28, 31 Dec and 1 Jan');
  await setTime('2026-12-23T08:00:00+00:00');
  await api(admin, 'saveBooking', { booking: { first_name: 'Mia', last_name: 'Missed', mobile: '07700900803', slot_date: '2026-12-23', source: 'Indeed' } });
  await post('/dev/props', { HYRRE_LAST: JSON.stringify({ at: '2026-12-22 15:46', approved: 1, added: 0, updated: 0, cancelled: 0, skipped: 0 }) });
  const late = async iso => { await setTime(iso); const n = (await pushes()).filter(t => /Hyrre's bookings didn't come in/.test(t)).length; await post('/dev/run', { fn: 'keepWarm' }); return (await pushes()).filter(t => /Hyrre's bookings didn't come in/.test(t)).length > n ? 1 : 0; };
  const lateDays = [await late('2026-12-24T09:20:00+00:00'), await late('2026-12-25T09:20:00+00:00'), await late('2026-12-28T09:20:00+00:00'), await late('2026-12-29T09:20:00+00:00')];
  ok(lateDays.join() === '1,1,1,1', 'alerts go as on any other day over Christmas (Angad, 23 Dec, asked whether to keep them quiet: "Let the app working as normal"): "🤖 Hyrre\'s bookings didn\'t come in this morning" on Christmas Eve, Christmas Day, Mon 28th and Tue 29th alike');
  await setTime('2026-12-23T11:00:00+00:00');
  // His Christmas & New Year poster (23 Dec: "You have my rules, which days to book, which not to book… make sure this is followed")
  const shut = [];
  for (const d of ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-31', '2027-01-01']) shut.push((await call(admin, 'saveBooking', { booking: { first_name: 'Shut', last_name: 'Day', mobile: '07700900810', slot_date: d, source: 'Indeed' } })).error || 'BOOKED ' + d);
  const open29 = await call(admin, 'saveBooking', { booking: { first_name: 'Open', last_name: 'Day', mobile: '07700900811', slot_date: '2026-12-29', source: 'Indeed' } });
  ok(shut.every(e => /^The office is closed on .+\. Pick another day\.$/.test(e)) && shut[0] === 'The office is closed on Thursday 24th December. Pick another day.' && open29.ok,
    'no 1st appointment on 24, 25, 28, 31 Dec or 1 Jan for anyone, the booking team and his own login included ("' + shut[0] + '"); Tue 29 Dec books as normal');
  r = await call(admin, 'saveBooking', { booking: { id: open29.data.id, first_name: 'Open', last_name: 'Day', mobile: '07700900811', slot_date: '2026-12-31', source: 'Indeed' } });
  ok(!r.ok && /closed on Thursday 31st December/.test(r.error), 'nor can a booking be moved onto one');
  const kay = (await come('Kay', nina)).id, leo = (await come('Leo', nina)).id;
  const inBreak = [];
  for (const d of ['2026-12-28', '2026-12-29', '2027-01-03']) inBreak.push((await call(ninaT, 'saveOutcome', { id: kay, outcome: 'Academy booked', academy_date: d, outcome_notes: '' })).error || 'BOOKED ' + d);
  const jan4 = await call(ninaT, 'saveOutcome', { id: kay, outcome: 'Academy booked', academy_date: '2027-01-04', outcome_notes: '' });
  ok(inBreak.every(e => e === 'BA Academy is on a break from Tuesday 15th December to Sunday 3rd January. Day 1s start again on Monday 4th January.') && jan4.ok && jan4.data.academy_date === '2027-01-04',
    'no Day 1 inside BA Academy\'s break (15 Dec to 3 Jan): "' + inBreak[0] + '"; Mon 4 Jan books');
  await setTime('2027-01-02T11:00:00+00:00');
  r = await call(ninaT, 'markDay1', { id: kay, status: 'prev_day', from: '2027-01-04' });
  ok(!r.ok && /on a break/.test(r.error) && (await row(kay)).academy_date === '2027-01-04', 'and a Day 1 can\'t be moved back into it');
  await setTime('2026-12-23T11:00:00+00:00');
  await post('/dev/site', { rows: [
    { id: 9001, created_at: '2026-12-23T10:40:00Z', first_name: 'Asap', last_name: 'Web', phone: '07700900801', email: 'asap@example.com', visa_status: 'British citizen', preferred_day: 'As soon as possible', availability: 'Now', how_heard: 'Google', additional_notes: '' },
    { id: 9002, created_at: '2026-12-23T10:41:00Z', first_name: 'Thurs', last_name: 'Web', phone: '07700900802', email: 'thurs@example.com', visa_status: 'British citizen', preferred_day: 'Thursday', availability: 'Now', how_heard: 'Google', additional_notes: '' },
  ] });
  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);
  const ctx = await browser.newContext(PHONE);
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, admin);
  const p = await ctx.newPage();
  await p.goto(APP + '?c=bookweb'); await p.waitForSelector('.webbook');
  const btns = await p.$$eval('.webbook', l => l.map(b => b.textContent.replace(/\s+/g, ' ').trim()));
  ok(btns.length === 2 && btns.every(t => !/2[458] Dec|31 Dec|1 Jan/.test(t)) && btns.some(t => /Book Tue 29 Dec/.test(t)) && btns.some(t => /Book Thu 7 Jan/.test(t)),
    'Wed 23 Dec, website applicants: "As soon as possible" is one tap onto Tue 29 Dec, "Thursday" onto Thu 7 Jan, never Christmas Eve or New Year\'s Eve (' + btns.join(' · ') + ')');
  await p.screenshot({ path: path.join(SHOTS, 'faults-web.png') });
  await p.click('#bookNew'); await p.waitForSelector('#bkdays .chip');
  const chipsTxt = await p.$$eval('#bkdays .chip[data-day]', l => l.map(b => b.dataset.day));
  ok(chipsTxt.join() === '2026-12-29,2026-12-30,2027-01-04,2027-01-05,2027-01-06', 'the booking form\'s five days skip every closed day for the booking team too (' + chipsTxt.map(d => d.slice(5)).join(', ') + ')');
  await p.fill('#bkfn', 'Later'); await p.fill('#bkmob', '07700900812');
  await p.click('#bklater'); await p.fill('#bkdate', '2026-12-24'); await p.dispatchEvent('#bkdate', 'change');
  await p.click('#bksave'); await p.waitForFunction(() => /closed/.test((document.querySelector('#bkerr') || {}).textContent || ''));
  ok((await p.textContent('#bkerr')).trim() === 'The office is closed on Thursday 24th December. Pick another day.' && Number(await ev("readTable('Bookings').filter(b => b.first_name === 'Later').length")) === 0,
    'and "Later date…" refuses one too: "' + (await p.textContent('#bkerr')).trim() + '"');
  await p.screenshot({ path: path.join(SHOTS, 'faults-form.png') });
  await p.click('#bkdone');
  await p.click('#bknext'); await p.waitForSelector('.bkshut');
  const shutTxt = (await p.textContent('.bkshut')).replace(/\s+/g, ' ').trim();
  ok(shutTxt === '🚫 The office is closed on Thursday 24th December: no 1st appointments.', 'Book Appts says so on a closed day\'s own page: "' + shutTxt + '"');
  await p.click('#bkprev'); await p.waitForSelector('a[data-kind="missed"]');
  const missedMsg = async pg => { await pg.waitForSelector('a[data-kind="missed"][data-via="whatsapp"]', { timeout: 15000 }); return decodeURIComponent((await pg.getAttribute('a[data-kind="missed"][data-via="whatsapp"]', 'href')).split('text=')[1] || ''); };
  const m1 = await missedMsg(p);
  ok(/You can come in and \*meet the team\* on \*Tuesday 29th December\* or \*Wednesday 30th December\* at \*10:00 AM\*\./.test(m1) && !/Monday to Friday/.test(m1) && /^Hey Mia! 👋\n\nWe missed you today 😕/.test(m1),
    '"Sorry we missed you" on Wed 23 Dec names the next two open days ("on Tuesday 29th December or Wednesday 30th December at 10:00 AM"), not "Monday to Friday"');
  await p.screenshot({ path: path.join(SHOTS, 'faults-missed.png') });
  await setTime('2026-12-23T11:30:00+00:00');
  const p3 = await ctx.newPage();
  await p3.goto(APP + '?c=' + leo); await p3.waitForSelector('#saveout');
  await p3.click('[data-name="outcome"] [data-v="Academy booked"]');
  ok((await p3.inputValue('#adate')) === '2027-01-04', 'the Day 1 date a form starts on, on Wed 23 Dec, is Mon 4 Jan (it was Mon 28 Dec, in the break)');
  await p3.fill('#adate', '2026-12-28'); await p3.click('#saveout');
  await p3.waitForFunction(() => /on a break/.test((document.querySelector('#oerr') || {}).textContent || ''));
  ok(/BA Academy is on a break from Tuesday 15th December to Sunday 3rd January\. Day 1s start again on Monday 4th January\./.test(await p3.textContent('#oerr')) && !(await row(leo)).outcome, 'and typing Mon 28 Dec is refused on the spot, nothing saved');
  await p3.close();
  await setTime('2027-01-05T11:00:00+00:00');
  await api(admin, 'saveBooking', { booking: { first_name: 'Jan', last_name: 'Missed', mobile: '07700900804', slot_date: '2027-01-06', source: 'Indeed' } });
  await setTime('2027-01-06T11:00:00+00:00');
  const ctx2 = await browser.newContext(PHONE);
  await ctx2.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  const admin2 = await loginApi(adminMail);
  await ctx2.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, admin2);
  const p2 = await ctx2.newPage();
  await p2.goto(APP + '?c=book');
  const m2 = await missedMsg(p2);
  ok(/You can come in and \*meet the team\* \*Monday to Friday at 10:00 AM\*\./.test(m2), 'in an ordinary week (Wed 6 Jan) it reads exactly as before: "Monday to Friday at 10:00 AM"');

  await browser.close();
  require('./watch').report(pageErrors);
  console.log('\nALL ' + passed + ' FAULT CHECKS PASSED (' + (PG ? 'Supabase' : 'Google') + ' back end)');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
