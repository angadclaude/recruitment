// Badges (Angad, 10 Nov 2026: "the team uses Canva right now. I don't want that to happen"): Day 1 → 🪪 Badges, admins
// type each starter's number(s) from the client, tick who to print and get the A4 PDF in the Canva files' layout: NDCS
// (Fundraising, 4 to a page, fold in the middle) and HelloFresh (8 fronts, then their backs mirrored for double-sided).
// The artwork never goes in this repo: the test draws its own. To look at the real thing, point it at the artwork file and
// a folder of photos (Name.jpg), both kept outside the repo:
//   BADGE_ART=/path/JL-badge-artwork.json BADGE_PHOTOS=/path/photos node app/dev/badges.js <dir>
// Usage: node app/build.js && node app/dev/badges.js <screenshot-dir>   (JL_BACKEND=pg: on the Supabase back end)
'use strict';
const { chromium } = require('playwright');
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = 8796, BASE = 'http://localhost:' + PORT, APP = BASE + '/join/';
const SHOTS = process.argv[2] || './shots-badges';
fs.mkdirSync(SHOTS, { recursive: true });
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true };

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
const setTime = async iso => { CLOCK_OFF = new Date(iso).getTime() - Date.now(); return post('/dev/time', { iso }); };
let passed = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); passed++; console.log('  ✓ ' + msg); };

(async () => {
  await ready;
  console.log('setup (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  await post('/dev/run', { fn: 'setup' });
  await setTime('2026-11-10T10:00:00+00:00');  // Tuesday 10 Nov, the morning after Day 1
  const angad = await loginApi('angad@linkmarketing.org.uk');
  await api(angad, 'saveUser', { user: { name: 'Abdullahi Ahmed', email: 'abdullahi@example.com', company: 'JUSS', roles: ['booker'], active: true } });
  const booker = await loginApi('abdullahi@example.com');
  await api(angad, 'saveUser', { user: { name: 'Christie Zammit', email: 'christie@example.com', company: 'JUSS', roles: ['booker', 'admin'], active: true } });
  // Jess and Rubal make the badges, nobody else (Angad, 10 Nov: "these three people only"; the third, Christie, left on 2 Dec)
  const jess = await loginApi('jess@linkmarketing.org.uk'), rubal = await loginApi('rubal@jussmarketing.co.uk');
  const christie = await loginApi('christie@example.com'), satpal = await loginApi('satpal@jussmarketing.co.uk');

  const browser = await chromium.launch();
  const pageErrors = require('./watch').watch(browser);  // every page's own errors, all the way through
  const ctx = await browser.newContext(PHONE);
  await ctx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await ctx.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, jess);
  const p = await ctx.newPage();
  await p.goto(APP + 'index.html'); await p.waitForSelector('.tabbar button');

  console.log('starters and their photos');
  const PH = process.env.BADGE_PHOTOS, realPhoto = n => { const f = PH && path.join(PH, n + '.jpg'); return f && fs.existsSync(f) ? 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') : null; };
  // A head-and-shoulders picture as the app saves them (480 × 572), a different colour each
  const fakePhoto = hue => p.evaluate(hue => { const c = document.createElement('canvas'); c.width = 480; c.height = 572; const g = c.getContext('2d');
    g.fillStyle = 'hsl(' + hue + ',45%,82%)'; g.fillRect(0, 0, 480, 572); g.fillStyle = 'hsl(' + hue + ',40%,35%)';
    g.beginPath(); g.arc(240, 230, 90, 0, 7); g.fill(); g.fillRect(110, 360, 260, 212); return c.toDataURL('image/jpeg', 0.85); }, hue);
  const START = [
    ['Sara Adeyemi', 'LINK', '2026-11-09', '2026-11-15'], ['Harvey Sandhu', 'LINK', '2026-11-09', '2026-11-15'], ['Ivan Ilic', 'LINK', '2026-11-09', '2026-11-15'],
    ['Dina Shah', 'LINK', '2026-11-02', '2026-11-08'], ['Lakshmi Venkataraman Priya Arulmozhi Murugan Subramaniam', 'LINK', '2026-11-09', '2026-11-15'],
    ['Eric Hale', 'JUSS', '2026-11-09', '2026-11-15'], ['Hana Begum', 'JUSS', '2026-11-09', '2026-11-15'], ['Jade Jones', 'JUSS', '2026-11-02', '2026-11-08'],
    ['Kira Fong-Sullivan', 'JUSS', '2026-11-02', '2026-11-08'], ['Ştefan Ionescu', 'JUSS', '2026-11-09', '2026-11-15'],
    ['Mira Milkman', 'JUSS', '2026-11-09', '2026-11-15', 'TMM'],  // the Modern Milkman (Angad, 10 Nov: "three campaigns now")
    ['Old Starter', 'LINK', '2026-09-21', '2026-09-27'],  // 7 weeks ago: off the list
  ];
  const S = {};
  for (let i = 0; i < START.length; i++) {
    const [name, co, day1, we, camp] = START[i];
    const r = await api(angad, 'addStarter', { weekEnding: we, full_name: name, company: co, day1_date: day1, campaign: camp || '' });
    if (name !== 'Ivan Ilic') await api(angad, 'saveStarterPhoto', { id: r.id, data: realPhoto(name) || await fakePhoto(i * 33) });  // Ivan: no photo yet
    S[name.split(' ')[0]] = r;
  }

  console.log('who can');
  for (const [who, t] of [['a booker', booker], ['Angad (an admin)', angad], ['Satpal (an admin)', satpal], ['Christie (an admin, off the badge team since she left)', christie]]) {
    const no = []; for (const a of ['badgeList', 'saveBadge', 'badgesPrinted', 'badgeArt', 'saveBadgeArt']) no.push(/Only Jess, Rubal and Renzy make badges/.test(await refused(t, a, { id: S.Sara.id, badge_no: '1', ids: [S.Sara.id], art: {} })));
    ok(no.every(Boolean) && !(await api(t, 'me', {})).badges, who + ' can\'t: no list, numbers, printing or artwork, and no Badges button');
  }
  for (const [who, t] of [['Jess', jess], ['Rubal', rubal]])
    ok((await api(t, 'me', {})).badges && (await api(t, 'badgeList', {})).rows.length > 0, who + ' can, from their own account');

  console.log('the list');
  let L = await api(jess, 'badgeList', {});
  const names = L.rows.map(r => r.full_name);
  ok(L.rows.length === 11 && !names.includes('Old Starter') && L.weeks === 6, 'everyone who started in the last 6 Day 1 weeks (11), not one from 7 weeks ago');
  ok(L.rows.filter(r => r.campaign === 'FR').length === 5 && L.rows.filter(r => r.campaign === 'HF').length === 5 && L.rows.filter(r => r.campaign === 'TMM').length === 1,
    'NDCS = Fundraising (5), HelloFresh = HF (5), the Modern Milkman = TMM (1): where they were placed');
  ok(!L.art.ndcs && !L.art.hf && !L.art.hfBack && !L.art.tmm && L.expiry.FR === '2027-03-31', 'no artwork yet; NDCS expiry 31/03/2027 unless typed');
  const bookerAvail = await api(booker, 'availWeek', { weekEnding: '2026-11-15' });
  ok(bookerAvail.rows.every(r => !('badge_no' in r)), 'badge numbers aren\'t sent to bookers with the availability');

  console.log('numbers');
  ok(/one ID number/.test(await refused(jess, 'saveBadge', { id: S.Sara.id, badge_no: '90145\n90146' })), 'NDCS: one ID number');
  ok(/three numbers/.test(await refused(jess, 'saveBadge', { id: S.Eric.id, badge_no: 'JU0145\nR0145\nGD2D014\nX1' })), 'HelloFresh: three numbers at most');
  ok(/one number \(MMC…\)/.test(await refused(jess, 'saveBadge', { id: S.Mira.id, badge_no: 'MMC10001\nMMC10002' })), 'Modern Milkman: one MMC number');
  ok(/letters and numbers only/.test(await refused(jess, 'saveBadge', { id: S.Eric.id, badge_no: 'JU0145\n<b>' })), 'letters and numbers only');
  ok(/numbers only/.test(await refused(jess, 'saveBadge', { id: S.Sara.id, badge_no: '9O145' })), 'NDCS ID numbers are numbers only: an O typed for a 0 is refused');
  ok(/Pick the expiry/.test(await refused(jess, 'saveBadge', { id: S.Sara.id, badge_no: '90145', badge_expiry: '07/04/2027' })), 'an expiry is a date');
  const su = await api(jess, 'saveBadge', { id: S.Sara.id, badge_no: ' 90145 ' });
  const dh = await api(jess, 'saveBadge', { id: S.Dina.id, badge_no: '90136', badge_expiry: '2027-04-07' });
  await api(jess, 'saveBadge', { id: S.Harvey.id, badge_no: '90133' });
  const mm = await api(jess, 'saveBadge', { id: S.Mira.id, badge_no: 'mmc 90001', badge_expiry: '2027-04-07' });
  await api(jess, 'saveBadge', { id: S.Ivan.id, badge_no: '90134' });
  await api(jess, 'saveBadge', { id: S.Lakshmi.id, badge_no: '90140' });
  const er = await api(jess, 'saveBadge', { id: S.Eric.id, badge_no: 'ju0145, r0145, gd2d014' });
  await api(jess, 'saveBadge', { id: S.Hana.id, badge_no: 'JU0148\nR0148\nGD2D018' });
  await api(jess, 'saveBadge', { id: S.Jade.id, badge_no: 'JU0149\nR0149\nGD2D019' });
  await api(jess, 'saveBadge', { id: S['Ştefan'].id, badge_no: 'JU0151\nR0151\nGD2D021' });
  ok(su.badge_no === '90145' && !su.badge_expiry && dh.badge_expiry === '2027-04-07' && er.badge_no === 'JU0145\nR0145\nGD2D014' && er.badge_by === 'Jess Grace',
    'saved, tidied (upper case, a line each), with who typed them; Mira\'s MMC90001 (no expiry on a Modern Milkman badge: ' + (mm.badge_no === 'MMC90001' && !mm.badge_expiry) + '); Dina\'s own expiry 07/04/2027 (one on the Canva file had its own)');
  const logs = await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'badge').map(l => l.detail))" });
  ok(!/90145|JU0145/.test(logs.out) && /Sara Adeyemi: number saved/.test(logs.out), 'the Log says a number was saved, never the number');

  console.log('the artwork, from a file');
  ok(/isn't a badge artwork file/.test(await refused(jess, 'saveBadgeArt', { art: { ndcs: 'data:text/html;base64,PHNjcmlwdD4=' } })), 'anything but a picture is refused');
  let artFile = process.env.BADGE_ART;
  if (!artFile) {  // the test's own stand-in (the real one carries a signature and logos: never in this public repo)
    const fake = await p.evaluate(() => {
      const mk = (w, hh, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = hh; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); draw(g); return c.toDataURL('image/png'); };
      return { kind: 'jl-badge-art',
        ndcs: mk(2270, 725, g => { g.fillStyle = '#6B1FAD'; g.fillRect(0, 0, 988, 284); g.fillRect(1010, 0, 1260, 284); g.fillStyle = '#fff'; g.font = 'bold 90px sans-serif'; g.fillText('PAID', 395, 110); g.fillStyle = '#6B1FAD'; g.font = 'bold 40px sans-serif'; g.fillText('NAME :', 418, 350); g.fillText('ID NUMBER:', 418, 441); g.fillText('EXPIRY DATE :', 418, 541); }),
        hf: mk(1036, 730, g => { g.lineWidth = 7; g.strokeRect(4, 4, 1028, 722); g.fillStyle = '#8CC63F'; g.beginPath(); g.arc(600, 150, 80, 0, 7); g.fill(); g.strokeRect(490, 296, 516, 78); }),
        hfBack: mk(1036, 730, g => { g.fillStyle = '#000'; g.font = '40px sans-serif'; g.textAlign = 'center'; g.fillText('To verify our agents', 518, 140); g.fillRect(400, 370, 240, 240); }),
        tmm: mk(1365, 1072, g => { g.fillStyle = '#6CC8EF'; g.fillRect(0, 0, 1365, 280); g.lineWidth = 6; g.strokeRect(98, 688, 486, 144); g.fillStyle = '#000'; g.font = '40px sans-serif'; g.fillText('modern milkman', 860, 900); }) };
    });
    artFile = path.join(SHOTS, 'test-badge-artwork.json'); fs.writeFileSync(artFile, JSON.stringify(fake));
  }
  // The same artwork as one picture (BADGE_SHEET: the four badges and a colour key), as an iPhone hands it over from Photos:
  // shrunk to 80% and turned into a JPEG
  const art0 = JSON.parse(fs.readFileSync(artFile, 'utf8'));
  const sheetB64 = await p.evaluate(async a => {
    const im = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = src; });
    const c = document.createElement('canvas'); c.width = 2402; c.height = 2185; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 2402, 2185);
    g.drawImage(await im(a.ndcs), 0, 0); g.drawImage(await im(a.tmm), 0, 725); g.drawImage(await im(a.hf), 1366, 725); g.drawImage(await im(a.hfBack), 1366, 1455);
    [[30, '#FF00FF'], [210, '#00C8FF'], [390, '#FFDC00'], [570, '#000000']].forEach(k => { g.fillStyle = k[1]; g.fillRect(2290, k[0], 100, 120); });
    const s = document.createElement('canvas'); s.width = Math.round(2402 * 0.8); s.height = Math.round(2185 * 0.8); s.getContext('2d').drawImage(c, 0, 0, s.width, s.height);
    return s.toDataURL('image/jpeg', 0.85).split(',')[1];
  }, art0);
  const holiday = await p.evaluate(() => { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'); g.fillStyle = '#4A90D9'; g.fillRect(0, 0, 1200, 900); return c.toDataURL('image/png').split(',')[1]; });

  console.log('the Badges screen');
  await p.click('.tabbar button[data-tab=academy]');
  await p.waitForSelector('#goBadges');
  await p.click('#goBadges');
  await p.waitForSelector('.bdrow');
  let txt = await p.innerText('#page');
  ok(/The badge artwork isn't in yet/.test(txt) && (await p.$$('[data-bdprint][disabled]')).length === 3, 'no artwork yet: it says so, and Print waits for it');
  ok(await p.$eval('#bdartf', el => !el.hasAttribute('accept')), 'the artwork picker lists every file (an iPhone greys out .json files in Files when the picker asks for JSON)');
  const toastIs = re => p.waitForFunction(r => new RegExp(r).test((document.getElementById('toast') || {}).textContent || ''), re.source, { timeout: 8000 }).then(() => true, () => false);
  await p.setInputFiles('#bdartf', { name: 'IMG_0420.PNG', mimeType: 'image/png', buffer: Buffer.from(holiday, 'base64') });
  ok(await toastIs(/"IMG_0420\.PNG" isn't the badge artwork\. Pick the "JL badge artwork" picture/) && !(await api(jess, 'badgeList', {})).art.ndcs,
    'a picture that isn\'t the artwork: it says which one it got and what to pick, and puts nothing in');
  if (process.env.BADGE_ART) await p.setInputFiles('#bdartf', artFile);  // a look at the real thing: the file
  else await p.setInputFiles('#bdartf', { name: 'IMG_0421.JPG', mimeType: 'image/jpeg', buffer: Buffer.from(sheetB64, 'base64') });
  await p.waitForFunction(() => !/badge artwork isn't in yet/.test(document.querySelector('#page').innerText), null, { timeout: 15000 });
  L = await api(jess, 'badgeList', {});
  ok(L.art.ndcs && L.art.hf && L.art.hfBack && L.art.tmm, 'the artwork picture from Photos (shrunk and made a JPEG by the phone) puts it in (admins), once: NDCS, HelloFresh front and back, the Modern Milkman');
  if (!process.env.BADGE_ART) {
    const parts = await post('/dev/eval', { js: "JSON.stringify(['BADGE_ART_NDCS', 'BADGE_ART_TMM'].map(k => { const v = PropertiesService.getScriptProperties().getProperty(k) || ''; return v.slice(0, 23); }))" });
    ok(/data:image\/jpeg;base64/.test(parts.out), 'cut into the four badges, each kept at its own size');
  }
  await p.waitForFunction(() => document.querySelectorAll('.bdrow img.avph').length >= 9);
  txt = await p.innerText('#page');
  const heads = await p.$$eval('.section-h', l => l.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  ok(heads.join('|') === '🟣 NDCS · Fundraising 5|🍋 HelloFresh 5|🥛 The Modern Milkman 1', 'three lists: ' + heads.join(', '));
  ok(/Print at 100% \(Actual size\)/.test(txt) && /double-sided, flip on the long edge/.test(txt), 'how to print: 100%, HelloFresh double-sided on the long edge');
  const rowTxt = n => p.$eval('.bdrow:has-text("' + n + '")', el => el.innerText);
  ok(/No photo yet/.test(await rowTxt('Ivan Ilic')) && !/Ready to print/.test(await rowTxt('Ivan Ilic')) && await p.$eval('.bdrow:has-text("Ivan Ilic") .bdpick', el => el.disabled), 'Ivan: his number\'s in but no photo yet, so not "ready" and he can\'t be ticked');
  ok(/Waiting for numbers/.test(await rowTxt('Kira Fong-Sullivan')) && /1 waiting for their numbers/.test(txt), 'Kira: waiting for her HelloFresh numbers');
  const picked = await p.$$eval('.bdrow .bdpick:checked', l => l.length);
  ok(picked === 9, 'ticked by themselves: everyone with their numbers and a photo, not printed yet (' + picked + ': 4 NDCS, 4 HelloFresh, 1 Modern Milkman)');
  await p.screenshot({ path: SHOTS + '/b1-badges.png', fullPage: true });

  console.log('what stops a wrong badge');
  const rowOf = n => '.bdrow:has-text("' + n + '")', lak = rowOf('Lakshmi Venkataraman') + ' .bdno';
  await p.click(rowOf('Sara Adeyemi') + ' .bdpick'); await p.click(rowOf('Sara Adeyemi') + ' .bdpick');  // unticked, then ticked by hand
  await p.fill(lak, '90145'); await p.click('.section-h');  // Sara's number, typed for Lakshmi by mistake
  await p.waitForFunction(() => /Same number as Sara Adeyemi/.test(document.querySelector('#page').innerText));
  const dupTxt = await p.innerText('#page');
  ok(/Same number as Sara Adeyemi/.test(dupTxt) && /Same number as Lakshmi/.test(dupTxt) && await p.$eval(rowOf('Sara Adeyemi') + ' .bdpick', el => el.disabled && !el.checked) &&
    await p.$eval(rowOf('Lakshmi Venkataraman') + ' .bdpick', el => el.disabled && !el.checked), 'the same number on two starters: both flagged red and neither can be printed until it\'s put right (a tick made by hand goes too)');
  await p.fill(lak, '90140'); await p.click('.section-h');
  await p.waitForFunction(() => !/Same number as/.test(document.querySelector('#page').innerText));
  ok(await p.$eval(rowOf('Sara Adeyemi') + ' .bdpick', el => !el.disabled && el.checked), 'put right: both ticked again');
  const jad = rowOf('Jade Jones') + ' .bdno';
  await p.fill(jad + '[data-i="0"]', 'R0149'); await p.fill(jad + '[data-i="1"]', 'JU0149'); await p.click('.section-h');  // JU and R swapped
  await p.waitForFunction(() => /Check the order: JU…, then R…, then GD2D…/.test(document.querySelector('#page').innerText));
  ok(true, 'HelloFresh numbers in the wrong boxes (R… first): "Check the order: JU…, then R…, then GD2D…"');
  await p.fill(jad + '[data-i="0"]', 'JU0149'); await p.fill(jad + '[data-i="1"]', 'R0149'); await p.click('.section-h');
  await p.waitForFunction(() => !/Check the order/.test(document.querySelector('#page').innerText));
  const har = rowOf('Harvey') + ' .bdno';
  await p.fill(har, '9013'); await p.click('.section-h');  // a digit short
  await p.waitForFunction(() => /NDCS ID numbers have 5 digits: check it/.test(document.querySelector('#page').innerText));
  ok(true, 'an NDCS ID a digit short (9013): "NDCS ID numbers have 5 digits: check it"');
  await p.fill(har, '90133'); await p.click('.section-h');
  await p.waitForFunction(() => !/have 5 digits/.test(document.querySelector('#page').innerText));

  console.log('typing them in on the phone');
  const kin = '.bdrow:has-text("Kira Fong-Sullivan") .bdno';
  // A slow connection: Ivan's number typed, straight on to Dina's box, typing there while Ivan's save comes back (11 Nov: the
  // redraw after a save wiped whatever was being typed in the next row, and closed the phone's keyboard)
  await post('/dev/delay', { ms: 700 });
  const ivn = rowOf('Ivan Ilic') + ' .bdno', din = rowOf('Dina Shah') + ' .bdno';
  await p.fill(ivn, '90135'); await p.click(din); await p.keyboard.press('End'); await p.keyboard.type('7');
  await toastIs(/Ivan's badge saved/); await p.waitForTimeout(400);
  const mid = await p.$eval(din, el => ({ v: el.value, focused: document.activeElement === el }));
  await post('/dev/delay', { ms: 0 });
  ok(mid.v === '901367' && mid.focused && (await api(jess, 'badgeList', {})).rows.find(r => r.full_name === 'Ivan Ilic').badge_no === '90135',
    'typing in the next row while the one before is still saving: nothing typed is lost and the cursor stays in the box ("' + mid.v + '")');
  await p.keyboard.press('Backspace'); await p.click('.section-h');
  // HelloFresh's R… and GD2D… typed before the JU…: each stays in its own box (they used to slide up into boxes 1 and 2)
  await p.fill(kin + '[data-i="1"]', 'r0146'); await p.fill(kin + '[data-i="2"]', 'gd2d016'); await p.click('.section-h');
  let kPart = null; for (let i = 0; i < 30 && !(kPart && kPart.badge_no); i++) { kPart = (await api(jess, 'badgeList', {})).rows.find(r => r.full_name === 'Kira Fong-Sullivan'); await p.waitForTimeout(150); }
  await p.waitForFunction(sel => document.querySelector(sel) && document.querySelector(sel).value === 'R0146', '.bdrow[data-bd="' + S.Kira.id + '"] .bdno[data-i="1"]');
  const kBoxes = await p.$$eval(kin, l => l.map(i => i.value));
  ok(kPart.badge_no === '\nR0146\nGD2D016' && kBoxes.join('|') === '|R0146|GD2D016' && /Waiting for numbers/.test(await rowTxt('Kira Fong-Sullivan')) && await p.$eval(rowOf('Kira Fong-Sullivan') + ' .bdpick', el => el.disabled),
    'HelloFresh numbers typed out of order keep their boxes (' + JSON.stringify(kBoxes) + '): still waiting for the JU…, not printable');
  await p.fill(kin + '[data-i="0"]', 'ju0146'); await p.fill(kin + '[data-i="1"]', 'r0146'); await p.fill(kin + '[data-i="2"]', 'gd2d016');
  await p.click('.section-h');  // leave the box: it saves
  await p.waitForFunction(() => /Ready to print/.test((document.querySelector('.bdrow[data-bd] ') || {}).innerText || '') || true);
  let keira = null; for (let i = 0; i < 30 && !(keira && keira.badge_no.split('\n').length === 3); i++) { keira = (await api(jess, 'badgeList', {})).rows.find(r => r.full_name === 'Kira Fong-Sullivan'); await p.waitForTimeout(150); }
  ok(keira.badge_no === 'JU0146\nR0146\nGD2D016', 'Kira\'s three numbers typed on the phone are saved (upper case)');
  await p.waitForFunction(() => document.querySelector('.bdrow:has(.name)') && /Ready to print/.test(Array.from(document.querySelectorAll('.bdrow')).find(r => /Kira/.test(r.innerText)).innerText));
  ok(await p.$eval('.bdrow:has-text("Kira Fong-Sullivan") .bdpick', el => el.checked), 'and she\'s ticked to print');

  console.log('NDCS: print');
  await p.fill(rowOf('Sara Adeyemi') + ' .bdno', '90146');  // corrected, and Print tapped without leaving the box
  await p.click('[data-bdprint=ndcs]');
  await p.waitForSelector('.pdfprev canvas');
  ok(/Preview · 1 page\b/i.test(await p.innerText('.pdfprev')) && /NDCS badges 10\.11\.2026/i.test(await p.innerText('.pdfprev')), 'NDCS: a preview first, 1 page (4 badges a page), "NDCS badges 10.11.2026"');
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#pdfgo')]);
  const pdf = fs.readFileSync(await dl.path());
  fs.writeFileSync(SHOTS + '/NDCS-badges.pdf', pdf);
  const head = pdf.slice(0, 1200).toString('latin1');
  ok(/^%PDF-1\.4/.test(head) && (pdf.toString('latin1').match(/\/DCTDecode/g) || []).length === 1 && /\/MediaBox \[0 0 595\.28 841\.89\]/.test(head) && pdf.length > 100000,
    'the PDF: A4, one 300 dpi page (' + Math.round(pdf.length / 1024) + ' KB)');
  let su2 = null; for (let i = 0; i < 30 && !(su2 && su2.badge_printed_at); i++) { su2 = (await api(jess, 'badgeList', {})).rows.find(r => r.full_name === 'Sara Adeyemi'); await p.waitForTimeout(150); }
  const after = (await api(jess, 'badgeList', {})).rows;
  const order = await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'badge' || l.action === 'badges_printed').map(l => l.action + ':' + l.detail).slice(-3))" });
  ok(su2.badge_no === '90146' && /Sara Adeyemi: number saved","badges_printed:4 NDCS"\]$/.test(order.out),
    'a number corrected and Print tapped straight away: the new number is saved first, then printed (' + order.out + ')');
  ok(su2.badge_printed_at && su2.badge_printed_by === 'Jess Grace' && !after.find(r => r.full_name === 'Ivan Ilic').badge_printed_at, 'shared / saved → ticked off as printed (who and when); Ivan (no photo) wasn\'t on it');
  await p.waitForFunction(() => /Printed/.test(Array.from(document.querySelectorAll('.bdrow')).find(r => /Sara/.test(r.innerText)).innerText));
  ok(!(await p.$eval('.bdrow:has-text("Sara Adeyemi") .bdpick', el => el.checked)), 'printed: not ticked next time (tick them again to reprint)');

  console.log('HelloFresh: print');
  await p.click('[data-bdprint=hf]');
  await p.waitForSelector('.pdfprev canvas');
  ok(/Preview · 2 pages/i.test(await p.innerText('.pdfprev')), 'HelloFresh: 2 pages (the fronts, then their backs)');
  await p.screenshot({ path: SHOTS + '/b2-hf-preview.png' });
  const [dl2] = await Promise.all([p.waitForEvent('download'), p.click('#pdfgo')]);
  const pdf2 = fs.readFileSync(await dl2.path());
  fs.writeFileSync(SHOTS + '/HelloFresh-badges.pdf', pdf2);
  ok((pdf2.toString('latin1').match(/\/DCTDecode/g) || []).length === 2 && /\/Count 2/.test(pdf2.toString('latin1')), 'the PDF has the two pages');

  console.log('what\'s on the pages');
  // The pages are pictures: take them out of the PDFs and look at the pixels where the photo, name and numbers go
  const jpegs = buf => { const out = [], s = buf.toString('latin1'); let i = 0;
    while ((i = s.indexOf('/DCTDecode', i)) >= 0) { const a = s.indexOf('stream\n', i) + 7, b = s.indexOf('\nendstream', a); out.push(buf.slice(a, b).toString('base64')); i = b; } return out; };
  const look = (b64, boxes) => p.evaluate(async a => {
    const im = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/jpeg;base64,' + a.b64; });
    const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0);
    return { w: im.width, h: im.height, dark: a.boxes.map(b => { const d = g.getImageData(b[0], b[1], b[2], b[3]).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 450) n++; return n; }) };
  }, { b64, boxes });
  const N = { x: 105, y: 164, dy: 790, photo: [33, 38], name: [633, 350], id: [735, 441.6], exp: [782, 540.8] };  // as BADGE.ndcs in the app
  const nd = jpegs(pdf), nboxes = [];
  [0, 1, 2, 3].forEach(j => { const y = N.y + j * N.dy;
    nboxes.push([N.x + N.photo[0] + 150, y + N.photo[1] + 120, 100, 100], [N.x + N.name[0], y + N.name[1] - 34, 300, 40], [N.x + N.id[0], y + N.id[1] - 34, 150, 40], [N.x + N.exp[0], y + N.exp[1] - 34, 250, 40]); });
  nboxes.push([N.x + N.name[0] + 471 + 8, N.y + 2 * N.dy + N.name[1] - 40, 1149 - N.name[0] - 471 - 12, 50]);  // after Lakshmi's line, before the right half
  nboxes.push([300, 3508 - 90, 1880, 50]);  // the print note under the badges
  const nl = await look(nd[0], nboxes);
  ok(nl.w === 2480 && nl.h === 3508, 'NDCS page: A4 at 300 dpi (2480 × 3508)');
  ok([0, 1, 2, 3].every(j => nl.dark[4 * j] > 1000 && nl.dark[4 * j + 1] > 200 && nl.dark[4 * j + 2] > 100 && nl.dark[4 * j + 3] > 100),
    'NDCS: 4 badges (Dina, Harvey, Lakshmi, Sara), each with their photo, name, ID number and expiry where the Canva file has them');
  ok(nl.dark[16] === 0, 'a very long name (LAKSHMI VENKATARAMAN PRIYA ARULMOZHI MURUGAN SUBRAMANIAM) is made to fit its line: nothing past the underline');
  ok(nl.dark[17] > 300, 'a small grey note under the badges: what it is and how to print it (A4, 100%)');
  const H = { x: 175, dx: 1070, y: 191, dy: 787, w: 1036, h: 730, name: [737.3, 349.1], codeX: 239, codes: [539.8, 611.5, 676.9] };  // as BADGE.hf
  const hj = jpegs(pdf2), slot = j => [H.x + (j % 2) * H.dx, H.y + Math.floor(j / 2) * H.dy];
  const front = await look(hj[0], [0, 1, 2, 3, 4].map(j => [slot(j)[0] + H.name[0] - 150, slot(j)[1] + H.name[1] - 36, 300, 44])
    .concat([0, 1, 2, 3, 4].map(j => [slot(j)[0] + H.codeX - 80, slot(j)[1] + H.codes[2] - 34, 160, 40])).concat([[slot(5)[0], slot(5)[1], H.w, H.h]]));
  ok(front.dark.slice(0, 5).every(n => n > 150) && front.dark.slice(5, 10).every(n => n > 100) && front.dark[10] === 0,
    'HelloFresh fronts: 5 badges, each name in its box and the three numbers in theirs; the 6th place empty');
  const back = await look(hj[1], [0, 1, 2, 3, 4, 5].map(j => [2480 - slot(j)[0] - H.w, slot(j)[1], H.w, H.h]));
  ok(back.dark.slice(0, 5).every(n => n > 1000) && back.dark[5] === 0, 'HelloFresh backs: behind each of the 5, mirrored across the page (double-sided, flip on the long edge); none behind the empty place');

  console.log('the Modern Milkman: print');
  await p.click('[data-bdprint=tmm]');
  await p.waitForSelector('.pdfprev canvas');
  ok(/Preview · 1 page\b/i.test(await p.innerText('.pdfprev')) && /TMM badges 10\.11\.2026/i.test(await p.innerText('.pdfprev')), 'Modern Milkman: 1 page, "TMM badges 10.11.2026"');
  const [dl3] = await Promise.all([p.waitForEvent('download'), p.click('#pdfgo')]);
  const pdf3 = fs.readFileSync(await dl3.path());
  fs.writeFileSync(SHOTS + '/TMM-badges.pdf', pdf3);
  const T = { x: 557, y: 118, dy: 1104, photo: [96, 76, 478, 571], name: [341.8, 740.4], code: [341.8, 793.6] };  // as BADGE.tmm
  const tl = await look(jpegs(pdf3)[0], [[T.x + T.photo[0] + 150, T.y + T.photo[1] + 150, 150, 150], [T.x + T.name[0] - 150, T.y + T.name[1] - 36, 300, 44], [T.x + T.code[0] - 120, T.y + T.code[1] - 36, 240, 44], [T.x, T.y + T.dy, 1365, 1072]]);
  ok(tl.dark[0] > 1000 && tl.dark[1] > 150 && tl.dark[2] > 150 && tl.dark[3] === 0, 'Modern Milkman: her photo, name and MMC number on the card (the shape of the Canva one), the next place empty');

  console.log('after a print');
  const rowsNow = async () => (await api(jess, 'badgeList', {})).rows, named = (l, n) => l.find(r => r.full_name.indexOf(n) === 0);
  // The client corrects a number after the badge was printed: it isn't "printed" any more, so it's ticked for the next print
  await p.fill(rowOf('Sara Adeyemi') + ' .bdno', '90147'); await p.click('.section-h');
  await p.waitForFunction(() => { const t = Array.from(document.querySelectorAll('.bdrow')).find(r => /Sara/.test(r.innerText)).innerText; return /Ready to print/.test(t) && !/Printed/.test(t); });
  ok(named(await rowsNow(), 'Sara').badge_printed_at === '' && named(await rowsNow(), 'Sara').badge_no === '90147' && await p.$eval(rowOf('Sara Adeyemi') + ' .bdpick', el => el.checked),
    'a number corrected after printing: not "printed" any more, and ticked for the next print (it used to stay "✓ Printed" and be left out)');
  // Harvey's number and photo are corrected on another phone (Rubal's) while this page is open. Print fetches both again.
  await api(rubal, 'saveBadge', { id: S.Harvey.id, badge_no: '90139' });
  await api(rubal, 'saveStarterPhoto', { id: S.Harvey.id, data: await fakePhoto(200) });
  const calls = []; const onReq = r => { if (/\/api$/.test(r.url())) { try { calls.push(JSON.parse(r.postData()).action); } catch (e) { /* not ours */ } } };
  p.on('request', onReq);
  ok(await p.inputValue(har) === '90133', 'another phone corrects Harvey\'s number and retakes his photo: this page, opened before, still shows the old 90133');
  await p.click('[data-bdprint=ndcs]');
  await p.waitForSelector('.pdfprev canvas');
  p.off('request', onReq);
  const hv = named(await rowsNow(), 'Harvey');
  ok(await p.inputValue(har) === '90139' && hv.badge_no === '90139' && hv.photo_at && calls.indexOf('badgeList') >= 0 && calls.indexOf('availPhotos') > calls.indexOf('badgeList') && calls.indexOf('saveBadge') < 0,
    'Print asks for the list and the changed photo again first (' + calls.join(', ') + '): Harvey prints as 90139 with his new photo, and this page\'s old copy never overwrites it');
  ok(/Preview · 1 page\b/i.test(await p.innerText('.pdfprev')), 'the two corrected ones (Sara, Harvey) are the ones on the page');
  await p.click('#pdfx'); await p.waitForSelector('.pdfprev', { state: 'detached' });
  ok(!named(await rowsNow(), 'Harvey').badge_printed_at, 'a preview closed without Share / Save marks nobody as printed');
  // A number the server refuses (a letter O for a zero): the print stops and says whose, the box keeps what was typed
  await p.fill(din, '9O136');
  await p.click('[data-bdprint=ndcs]');
  ok(await toastIs(/Dina's badge wasn't saved\. NDCS ID numbers are numbers only/) && !(await p.$('.pdfprev')) && await p.inputValue(din) === '9O136' && named(await rowsNow(), 'Dina').badge_no === '90136',
    'a number that won\'t save (9O136, a letter O) stops the print and says whose: "Dina\'s badge wasn\'t saved. NDCS ID numbers are numbers only (like 27545)."');
  await p.fill(din, '90136'); await p.click('.section-h');
  // Leaving by a tab without leaving the box first (an iPhone doesn't count a tab tap as leaving it): the number is saved on the way out
  await p.evaluate(id => { const i = document.querySelector('.bdrow[data-bd="' + id + '"] .bdno'); i.value = '90137'; i.dispatchEvent(new Event('input', { bubbles: true }));
    document.querySelector('.tabbar [data-tab="academy"]').click(); }, S.Ivan.id);
  let iv = null; for (let i = 0; i < 30 && !(iv && iv.badge_no === '90137'); i++) { iv = named(await rowsNow(), 'Ivan'); await p.waitForTimeout(150); }
  ok(iv.badge_no === '90137', 'a number typed and a tab tapped straight after (no tap outside the box first): saved on the way out of the page');
  await p.waitForSelector('#goBadges'); await p.click('#goBadges'); await p.waitForSelector('.bdrow');

  console.log('numbers belong to one client\'s badge');
  // Sam starts on Fundraising, gets his NDCS ID and his badge is printed. Then he's moved to the Modern Milkman.
  await post('/dev/eval', { js: `appendRow('Candidates', { id: 'sw1', created_at: nowStr(), attended_date: '2026-11-02', week_ending: '2026-11-08', full_name: 'Sam Switch', mobile: '07700900992', company: 'LINK',
    in_room: 'TRUE', rag: 'G', outcome: 'Academy booked', academy_date: '2026-11-09', day1_status: 'arrived' }); delete MEMO.Candidates; 1` });
  const sam = async () => named(await rowsNow(), 'Sam');
  const s0 = await sam();
  await api(jess, 'saveBadge', { id: s0.id, badge_no: '90160' }); await api(jess, 'badgesPrinted', { ids: [s0.id], kind: 'ndcs' });
  const s1 = await sam();
  await api(angad, 'setCampaign', { id: 'sw1', campaign: 'TMM' }); const s2 = await sam();
  await api(angad, 'setCampaign', { id: 'sw1', campaign: 'FR' }); const s3 = await sam();
  ok(s1.campaign === 'FR' && s1.badge_no === '90160' && s1.badge_printed_at && s2.campaign === 'TMM' && s2.badge_no === '' && !s2.badge_printed_at && s3.badge_no === '90160' && s3.badge_printed_at,
    'moved to the Modern Milkman after his NDCS ID was typed and printed: his Modern Milkman badge has no number yet and isn\'t "printed" (the NDCS ID never prints as an MMC number); moved back by mistake-fix, the ID is there again');
  await api(angad, 'fixName', { id: 'sw1', full_name: 'Sam Switcher' }); const s4 = await sam();
  ok(s4.full_name === 'Sam Switcher' && s4.badge_no === '90160' && !s4.badge_printed_at, 'his name corrected after printing: the badge is ticked to print again with the right spelling');
  await api(angad, 'setCampaign', { id: 'sw1', campaign: 'HF' }); await api(jess, 'saveBadge', { id: s0.id, badge_no: 'ju0160, r0160, gd2d060' });
  const s5 = await sam();
  ok(s5.campaign === 'HF' && s5.badge_no === 'JU0160\nR0160\nGD2D060', 'placed on HelloFresh, his three numbers typed: those are his badge now');
  await post('/dev/eval', { js: `readTable('Availability').filter(r => r.candidate_id === 'sw1').forEach(r => sheet('Availability').deleteRow(rowOfId('Availability', r.id))); delete MEMO.Availability;
    sheet('Candidates').deleteRow(rowOfId('Candidates', 'sw1')); delete MEMO.Candidates; 1` });

  console.log('three campaigns on Day 1');
  const camp = await post('/dev/eval', { js: `(() => {
    const a = usersAll().filter(u => u.email === 'angad@linkmarketing.org.uk')[0];
    appendRow('Candidates', { id: 'tmm1', created_at: nowStr(), attended_date: '2026-11-02', week_ending: '2026-11-08', full_name: 'Tom Milk', mobile: '07700900991', company: 'LINK', in_room: 'TRUE', rag: 'G',
      outcome: 'Academy booked', academy_date: '2026-11-09', day1_status: 'arrived' });
    delete MEMO.Candidates;
    const c = setCampaign({ id: 'tmm1', campaign: 'TMM' }, a), x = day1Results('2026-11-09');
    let bad = ''; try { setCampaign({ id: 'tmm1', campaign: 'MILK' }, a); } catch (e) { bad = e.message; }
    const r = [c.campaign, getC('tmm1').brand, campaignOf({ company: 'LINK', campaign: 'TMM' }), campaignOf({ company: 'JUSS', campaign: '' }), x.tmm, bad];
    // Their welcome email names the client they'll work for (11 Nov: a Modern Milkman starter was told to read up on Hello Fresh)
    const em = JSON.stringify(onboardEmail(getC('tmm1'), a)), hfEm = JSON.stringify(onboardEmail(Object.assign({}, getC('tmm1'), { campaign: 'HF' }), a));
    r.push(/our client, <b>The Modern Milkman<.b>/.test(em) && /themodernmilkman\.co\.uk/.test(em) && !/Hello Fresh|hellofresh/i.test(em) && /JUSS/.test(em),
      /our client, <b>Hello Fresh<.b>/.test(hfEm) && !/Modern Milkman/.test(hfEm));
    sheet('Candidates').deleteRow(rowOfId('Candidates', 'tmm1')); delete MEMO.Candidates;
    return JSON.stringify(r);
  })()` });
  const cr = JSON.parse(camp.out);
  ok(cr[0] === 'TMM' && cr[1] === 'JUSS' && cr[2] === 'TMM' && cr[3] === 'HF' && cr[4] === 1 && /FR, HF or TMM/.test(cr[5]),
    'Day 1: FR, HF or TMM; placed in TMM = joins JUSS (their messages come from JUSS); still nobody starts in TMM until it\'s picked; the morning-after results count TMM');
  ok(cr[6] === true && cr[7] === true, 'the welcome email of a starter placed on the Modern Milkman says "read up on our client, The Modern Milkman" (button and text too), from JUSS; a HelloFresh starter\'s still says Hello Fresh');

  console.log('a reprint, and who sees the button');
  const L26 = await api(jess, 'badgeList', { weeks: 26 });
  ok(L26.weeks === 26 && L26.rows.some(r => r.full_name === 'Old Starter') && (await api(jess, 'badgeList', { weeks: 999 })).weeks === 26,
    'a lost badge from weeks ago: "Show starters from the last 6 months" lists them (never more than 26 weeks)');
  const actx = await browser.newContext(PHONE);
  await actx.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await actx.addInitScript(t => { try { localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, angad);
  const ap = await actx.newPage(); await ap.goto(APP + 'index.html'); await ap.waitForSelector('.tabbar button');
  await ap.click('.tabbar button[data-tab=academy]'); await ap.waitForSelector('#goAvail');
  ok(!(await ap.$('#goBadges')), 'Angad\'s Day 1 tab: Availability, no Badges button (Jess and Rubal only)');
  await actx.close();

  console.log('the artwork as a file, however the phone saved it');
  await p.click('.sheet-back', { position: { x: 5, y: 5 } }).catch(() => {});
  await p.waitForSelector('#bdartf', { state: 'attached' });
  await p.setInputFiles('#bdartf', { name: 'JL badge artwork - add once in the app.json.txt', mimeType: 'text/plain', buffer: Buffer.from('\uFEFF' + fs.readFileSync(artFile, 'utf8')) });
  ok(await toastIs(/Badge artwork in ✓/), 'the artwork file still goes in, saved as .txt with a byte-order mark (as phones sometimes do)');

  await browser.close();

  console.log('Christie left the business (Angad, 2 Dec 2026)');
  // "Take her off every communication and every access": from 2 Dec the daily upkeep switches her off, once. Before then it doesn't
  const offNow = async () => { const u = (await api(angad, 'listUsers')).users.find(x => x.name === 'Christie Zammit'); return !(u.active === true || u.active === 'TRUE'); };
  await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await offNow()) && (await api(christie, 'me', {})).user.name === 'Christie Zammit', 'before 2 Dec: Christie is on and can log in (the one-off waits for the day she left)');
  await setTime('2026-12-02T09:00:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const meOff = await post('/api', { action: 'me', token: christie });
  const left = (await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'user_deactivate' && /^Christie Zammit \\(left the business on 2 Dec 2026/.test(l.detail)).length)" })).out;
  ok(await offNow() && !meOff.ok && meOff.auth === true && JSON.parse(left) === 1,
    '2 Dec: she\'s switched off (her record stays, so her past weeks keep her name), her login stops at once, and the Log says so once');

  console.log('Renzy in Christie\'s place (Angad, 3 Dec 2026: "same access as Christie had")');
  // Renzy, a JUSS booker on her own email, takes the shared recruitment mailbox (Christie's, here christie@example.com) and admin, once, from 3 Dec
  await api(angad, 'saveUser', { user: { name: 'Renzy Mendes', email: 'renzy@example.com', company: 'JUSS', roles: ['booker'], active: true } });
  const renzy = await loginApi('renzy@example.com');
  const userOf = async n => (await api(angad, 'listUsers')).users.find(x => x.name === n);
  const mails0 = (await getJson('/dev/mail')).length;
  await setTime('2026-12-03T09:00:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const rz = await userOf('Renzy Mendes'), chNow = await userOf('Christie Zammit'), meRz = await api(renzy, 'me', {});
  const setupMail = (await getJson('/dev/mail')).slice(mails0).filter(m => m.to === 'christie@example.com' && /Set up/.test(m.subject)).length;
  const saveLogs = JSON.parse((await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'user_save').map(l => l.detail))" })).out);
  ok(rz.email === 'christie@example.com' && rz.roles.indexOf('admin') >= 0 && rz.roles.indexOf('booker') >= 0 && (rz.active === true || rz.active === 'TRUE') && !chNow.email &&
    meRz.user.id === rz.id && meRz.badges && meRz.book.hyrreManager === true && meRz.recruitTeam.some(t => t.id === rz.id) && meRz.bookTeam.some(t => t.id === rz.id) && setupMail === 1 &&
    saveLogs.includes('Christie Zammit: email moved to Renzy Mendes (switched off)') && saveLogs.some(l => /^Renzy Mendes booker,admin active=TRUE/.test(l)) && !saveLogs.some(l => /renzy@|christie@/.test(l)),
    '3 Dec: Renzy\'s own record is booker + admin on the recruitment mailbox (moved off Christie\'s switched-off record), still logged in, with badges, Book Appts, the recruitment team and Megan\'s office phone; the setup email goes to the mailbox; the Log never says an address');
  await post('/dev/eval', { js: "(() => { const r = readTable('Users').filter(o => o.name === 'Renzy Mendes')[0]; r.roles = 'booker'; writeRow('Users', r); usersChanged(); return 1; })()" });
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await userOf('Renzy Mendes')).roles.join() === 'booker', 'Renzy\'s runs once only too: admin taken off by hand, the next upkeep leaves it off');
  await post('/dev/eval', { js: "(() => { const r = readTable('Users').filter(o => o.name === 'Christie Zammit')[0]; r.active = 'TRUE'; writeRow('Users', r); usersChanged(); return 1; })()" });
  await post('/dev/run', { fn: 'keepWarm' });
  ok(!(await offNow()), 'Christie\'s runs once only: switched back on by an admin, the next day\'s upkeep leaves her on');

  console.log('Mumtaz\'s recruits count for Monish (Angad, 14 Dec 2026), and names typed a little differently');
  // He added his team's names to Monish ("Sam - Zohra Marketing", "Mumtaz - Henrovia Marketing"…), but Mumtaz Farah was her own booker,
  // so a check-in that picked her at 09:54 was hers. From 14 Dec, once: her record off, her name one of Monish's, that week's to him
  await api(angad, 'saveUser', { user: { name: 'Monish Somalai', email: 'monish@example.com', company: 'LINK', roles: ['booker', 'presenter'], active: true,
    aliases: ['Sam - Zohra Marketing', 'William- Zohra Marketing', 'Mumtaz - Henrovia Marketing'] } });
  await api(angad, 'saveUser', { user: { name: 'Mumtaz Farah', email: 'mumtaz@example.com', company: 'LINK', roles: ['booker'], active: true } });
  await api(angad, 'saveUser', { user: { name: 'Samuel Adedayo', email: 'samuel@example.com', company: 'JUSS', roles: ['booker'], active: true } });
  const mo = await userOf('Monish Somalai'), mz = await userOf('Mumtaz Farah');
  const ci = form => api('', 'checkin', { form: Object.assign({ over18: 'Yes', privacy_ok: true, source: 'Indeed', rtw: 'British or Irish citizen' }, form) });
  const whose = async id => JSON.parse((await post('/dev/eval', { js: `JSON.stringify((readTable('Candidates').filter(x => x.id === '${id}')[0] || {}).booker_name || '')` })).out);
  await setTime('2026-12-11T09:40:00+00:00');
  const lastWk = await ci({ full_name: 'Lena Lastweek', mobile: '07700900961', email: 'lena@example.com', booker_id: mz.id, booker_typed: 'Mumtaz Farah' });
  await setTime('2026-12-14T09:54:00+00:00');
  const shona = await ci({ full_name: 'Shona Monday', mobile: '07700900962', email: 'shona@example.com', booker_id: mz.id, booker_typed: 'Mumtaz Farah' });
  const samCi = await ci({ full_name: 'Emma Sam', mobile: '07700900963', email: 'emmas@example.com', booker_typed: 'Sam' });
  const samA = await ci({ full_name: 'Stephen Sam', mobile: '07700900964', email: 'steph@example.com', booker_typed: 'Sam Adedayo' });
  const wz = await ci({ full_name: 'Will Zed', mobile: '07700900965', email: 'willz@example.com', booker_typed: 'William Zohra' });
  ok(await whose(shona.id) === 'Mumtaz Farah' && await whose(samCi.id) === 'Monish Somalai' && await whose(samA.id) === 'Samuel Adedayo' && await whose(wz.id) === 'Monish Somalai',
    'before the one-off: picking Mumtaz Farah is hers (as Shukri was at 09:54); "Sam" is Monish\'s (Angad: keep it), "Sam Adedayo" Samuel\'s (it was Monish\'s through the first name), "William Zohra" Monish\'s ("William- Zohra Marketing" had no space before the dash)');
  await setTime('2026-12-14T10:00:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const ang = await loginApi('angad@linkmarketing.org.uk');  // the test's 10 Nov login is past its 30 days by now
  const userAt = async n => (await api(ang, 'listUsers')).users.find(x => x.name === n);
  const mzNow = await userAt('Mumtaz Farah'), moNow = await userAt('Monish Somalai');
  const reLogs = JSON.parse((await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'reassign' && /Mumtaz/.test(l.detail)).map(l => l.candidate_id))" })).out);
  ok(!(mzNow.active === true || mzNow.active === 'TRUE') && moNow.aliases.indexOf('Mumtaz Farah') >= 0 && await whose(shona.id) === 'Monish Somalai' && await whose(lastWk.id) === 'Mumtaz Farah' &&
    reLogs.length === 1 && reLogs[0] === shona.id,
    '14 Dec: Mumtaz\'s record is switched off, "Mumtaz Farah" is one of Monish\'s other names, that week\'s check-in moves to Monish (logged as a correction); last week\'s stays hers');
  const typedMz = await ci({ full_name: 'Tia Typed', mobile: '07700900966', email: 'tia@example.com', booker_typed: 'Mumtaz Farah' });
  const oldList = await ci({ full_name: 'Olly Oldlist', mobile: '07700900967', email: 'olly@example.com', booker_id: mz.id });
  const listed = (await post('/api', { action: 'publicConfig' })).data.bookers;
  ok(await whose(typedMz.id) === 'Monish Somalai' && await whose(oldList.id) === 'Monish Somalai' && !listed.some(b => b.name === 'Mumtaz Farah') &&
    listed.some(b => b.name === 'Monish Somalai' && b.aliases.filter(a => a === 'Mumtaz Farah').length === 1),
    'after it: typing "Mumtaz Farah", or picking her from a check-in page left open since the morning, credits Monish; the check-in list has her name under Monish only, once (it showed twice live: his other name and his handover)');
  await post('/dev/eval', { js: "(() => { const r = readTable('Users').filter(o => o.name === 'Mumtaz Farah')[0]; r.active = 'TRUE'; writeRow('Users', r); usersChanged(); return 1; })()" });
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await userAt('Mumtaz Farah')).active, 'Mumtaz\'s runs once only: switched back on by an admin, the next upkeep leaves her on');

  console.log('The Indeed sessions\' appointments are Jess\'s (Angad, 16 Dec 2026: "for the bulletin, for everywhere")');
  // Both Indeed sessions book in Book Appts from Angad's login: from 16 Dec those are Jess's, and this week's already made move to her, once
  const bk = (t, first, mob, day, source) => api(t, 'saveBooking', { booking: { first_name: first, last_name: 'Indeed', mobile: mob, slot_date: day, source } });
  const bOf = async id => JSON.parse((await post('/dev/eval', { js: `JSON.stringify((readTable('Bookings').filter(x => x.id === '${id}')[0] || {}).booked_by || '')` })).out);
  const jessId = (await userAt('Jess Grace')).id, angadU = (await api(ang, 'me', {})).user;
  const mon1 = await bk(ang, 'Tue', '07700900971', '2026-12-15', 'Indeed'), mon2 = await bk(ang, 'Thu', '07700900972', '2026-12-17', 'Indeed'), monT = await bk(ang, 'Tilly', '07700900973', '2026-12-17', 'Teamtailor');
  await post('/dev/eval', { js: `(() => { appendRow('Bookings', { id: 'lastwk1', created_at: '2026-12-09 19:00', booked_by_id: '${angadU.id}', booked_by: '${angadU.name}', first_name: 'Lou', last_name: 'Lastweek', mobile: '07700900974', source: 'Indeed', slot_date: '2026-12-11', slot_time: '10:00', company: 'JUSS', status: 'came' });
    appendRow('Candidates', { id: 'lastwkc', created_at: '2026-12-11 09:50', attended_date: '2026-12-11', week_ending: '2026-12-13', full_name: 'Lou Lastweek', mobile: '07700900974', booker_id: '${angadU.id}', booker_name: '${angadU.name}', company: 'LINK', booking_id: 'lastwk1', over18: 'Yes', rtw: 'British or Irish citizen' });
    delete MEMO.Bookings; delete MEMO.Candidates; return 1; })()` });
  await setTime('2026-12-15T09:50:00+00:00');
  const tueIn = await ci({ full_name: 'Tue Indeed', mobile: '07700900971', email: 'tue.indeed@example.com' });
  ok(await bOf(mon1.id) === angadU.name && await whose(tueIn.id) === angadU.name,
    'before 16 Dec: an Indeed booking made from Angad\'s login is his, and so is the check-in that came from it (the booking\'s booker wins)');
  await setTime('2026-12-16T09:00:00+00:00'); await post('/dev/run', { fn: 'keepWarm' });
  const ang2 = await loginApi('angad@linkmarketing.org.uk'), rub2 = await loginApi('rubal@jussmarketing.co.uk');
  const credLogs = () => post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'booking_credit' || (l.action === 'reassign' && /Indeed sessions/.test(l.detail))).map(l => l.action + ':' + l.candidate_id))" }).then(r => JSON.parse(r.out));
  const logs1 = await credLogs();
  ok(await bOf(mon1.id) === 'Jess Grace' && await bOf(mon2.id) === 'Jess Grace' && await bOf(monT.id) === angadU.name && await whose(tueIn.id) === 'Jess Grace' &&
    await bOf('lastwk1') === angadU.name && await whose('lastwkc') === angadU.name && logs1.length === 2 && logs1.includes('reassign:' + tueIn.id),
    '16 Dec, once: this week\'s Indeed bookings from Angad\'s login (presentations from Mon 14 Dec) and the check-in from one are Jess\'s; his Teamtailor booking and last week\'s stay his; the Log says so');
  const newI = await bk(ang2, 'Fri', '07700900975', '2026-12-18', 'Indeed'), newT = await bk(ang2, 'Fran', '07700900976', '2026-12-18', 'Teamtailor'), rubI = await bk(rub2, 'Rory', '07700900977', '2026-12-18', 'Indeed');
  const meB = await api(ang2, 'me', {});
  ok(newI.booked_by === 'Jess Grace' && newI.booked_by_id === jessId && newT.booked_by === angadU.name && rubI.booked_by === 'Rubal Oshan' &&
    (meB.bulletinNotOffice || []).some(e => e.id === jessId && e.since === '2026-12-14'),
    'from 16 Dec: a new Indeed booking from Angad\'s login is Jess\'s as it\'s made, his Teamtailor one stays his, Rubal\'s own Indeed booking stays hers; the app is told Jess\'s appointments go on the bulletins from Mon 14 Dec');
  await post('/dev/run', { fn: 'keepWarm' });
  ok((await credLogs()).length === 2, 'the move runs once only');

  console.log('Bell sheets: nobody goes on until FR, HF or TMM is tapped, and the Modern Milkman has its own (Angad, 17 Dec 2026)');
  // Two JUSS starters went on the HF bell sheet on their company's default and were moved to The Modern Milkman two days later, so
  // the admins were told to clear them from it. From Day 1 Mon 21 Dec: held until someone taps where they go, then onto that sheet
  const samU = await userAt('Samuel Adedayo'), pHead = p => p.body.headings.en, pText = p => p.body.contents.en;
  const bellPush = async n => (await getJson('/dev/pushes')).slice(n).filter(p => /^🔔/.test(pHead(p)));
  const bellDue = async () => (await post('/dev/run', { fn: 'bellDue' })).out;
  const bellGo = async fake => (await post('/dev/bell', { fake: fake || {} })).out;  // the 5-minute step, with Google's side answering "added"
  await post('/dev/props', { ONESIGNAL_APP_ID: 'test-app', ONESIGNAL_API_KEY: 'test-key' });  // phone alerts on, so each one can be read
  const nAdmins = (await api(ang2, 'listUsers')).users.filter(x => (x.active === true || x.active === 'TRUE') && x.roles.indexOf('admin') >= 0 && x.email).length;
  await post('/dev/eval', { js: `(() => { [['bell1', 'Bella Hold', 'JUSS', '${samU.id}', 'Samuel Adedayo'], ['bell2', 'Bruno Hold', 'LINK', '${moNow.id}', 'Monish Somalai'], ['bell3', 'Tara Milk', 'JUSS', '${samU.id}', 'Samuel Adedayo']]
    .forEach((x, i) => appendRow('Candidates', { id: x[0], created_at: '2026-12-16 09:50', attended_date: '2026-12-16', week_ending: '2026-12-20', full_name: x[1], mobile: '0770090098' + i, booker_id: x[3], booker_name: x[4],
      company: x[2], over18: 'Yes', rtw: 'British or Irish citizen', outcome: 'Academy booked', academy_date: '2026-12-21', day1_status: 'arrived' }));
    delete MEMO.Candidates; return 1; })()` });
  await setTime('2026-12-22T15:00:00+00:00');
  const BWE = '2026-12-27', bRows = (await api(ang2, 'availWeek', { weekEnding: BWE })).rows;
  for (const r of bRows) await api(ang2, 'saveAvail', { id: r.id, w1: 'IIIII--', w2: '-------', driver: '' });
  await api(ang2, 'setBellSheets', { links: { FR: 'frBellSheetForTheTests000001', HF: 'hfBellSheetForTheTests000002' } });
  const meTap = await api(ang2, 'me', {});
  await setTime('2026-12-22T18:05:00+00:00');
  let b0 = (await getJson('/dev/pushes')).length;
  const dueHeld = await bellDue(), heldP = await bellPush(b0);
  b0 = (await getJson('/dev/pushes')).length; await bellDue();
  const heldAgain = await bellPush(b0), cardHeld = (await api(ang2, 'availWeek', { weekEnding: BWE })).bell;
  ok(bRows.length === 3 && bRows.every(r => r.campaign_set === false) && meTap.bellTapFrom === BWE && dueHeld === null && heldP.length === nAdmins &&
    pHead(heldP[0]) === '🔔 Bell sheets: 3 starters waiting for a campaign' &&
    pText(heldP[0]) === 'BELLA HOLD, BRUNO HOLD, TARA MILK have their Week 1 days in, but nobody has tapped FR, HF or TMM on their Day 1 row. Tap it and they go on the right bell sheet within 5 minutes.' &&
    /\?c=academy$/.test(heldP[0].body.web_url) && !heldAgain.length && cardHeld.held.join() === 'Bella Hold,Bruno Hold,Tara Milk' && cardHeld.sheets.map(x => x.key).join() === 'FR,HF,TMM',
    'Tuesday 18:05, their days are in but nobody has tapped FR, HF or TMM: nobody goes on a bell sheet (not on their company\'s default), the admins hear once "' + (heldP[0] ? pHead(heldP[0]) : 'none') + '", and the bell card names who\'s waiting');
  // On the Day 1 list: nothing is lit for them, their company's default shows as "HF?" / "FR?", and the day says who to place
  const br2 = await chromium.launch(), errs2 = require('./watch').watch(br2), cx2 = await br2.newContext(PHONE);
  await cx2.clock.setSystemTime(new Date(Date.now() + CLOCK_OFF));
  await cx2.addInitScript(t => { try { if (!localStorage.getItem('lr_tok')) localStorage.setItem('lr_tok', JSON.stringify(t)); } catch (e) {} }, ang2);
  const p2 = await cx2.newPage();
  await p2.goto(APP + 'index.html?c=academy'); await p2.waitForSelector('#d1prev');
  await p2.click('#d1prev'); await p2.waitForSelector('.trow[data-cand="bell1"]');  // Tuesday evening the tab opens on next week: back to this one
  const sw = id => p2.$eval('.trow[data-cand="' + id + '"] .campsw', e => (e.classList.contains('unset') ? 'unset ' : '') + [...e.querySelectorAll('button')].map(b => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' '));
  const sw0 = [await sw('bell1'), await sw('bell2'), await sw('bell3')].join(' | '), place0 = (await p2.innerText('.d1place')).replace(/\s+/g, ' ').trim();
  // One tap each: Bella on her company's default (HF, a tap on the one shown as "HF?"), Bruno on his (FR)
  await p2.click('.trow[data-cand="bell1"] .campsw [data-camp="HF"]');
  await p2.waitForFunction(() => /Bella → HF/.test((document.getElementById('toast') || {}).textContent || ''), null, { timeout: 8000 });
  const sw1 = await sw('bell1'), place1 = (await p2.innerText('.d1place')).replace(/\s+/g, ' ').trim();
  await p2.screenshot({ path: path.join(SHOTS, 'bell-held-day1.png') });
  ok(sw0 === 'unset FR HF? TMM | unset FR? HF TMM | unset FR HF? TMM' && place0 === '👆 3 not placed yet: Bella, Tara, Bruno. Tap FR, HF or TMM on their row. Nobody goes on a bell sheet until it\'s tapped.' &&
    sw1 === 'FR HF* TMM' && /^👆 2 not placed yet: Tara, Bruno\./.test(place1) && (await api(ang2, 'getCandidate', { id: 'bell1' })).campaign === 'HF',
    'the Day 1 list shows who isn\'t placed: nothing lit, "' + sw0.split(' | ')[0] + '", and "' + place0.slice(0, 40) + '…"; one tap on HF? saves it (' + sw1 + ') and the note counts down');
  await p2.goto(APP + 'index.html?c=avail'); await p2.waitForSelector('.avbell');
  const bellCard = (await p2.innerText('.avbell')).replace(/\s+/g, ' ');
  await p2.click('#avbellset'); await p2.waitForSelector('#bsTMM');
  const bsLabels = (await p2.$$eval('#bsf label.q', l => l.map(x => x.textContent))).join(' | ');
  await p2.click('#bscancel'); await p2.waitForSelector('#bsTMM', { state: 'detached' });
  ok(/TMM bell sheet: no link yet/.test(bellCard) && /⏳ Waiting for a campaign: Bruno Hold, Tara Milk\. Tap FR, HF or TMM on their Day 1 row/.test(bellCard) &&
    /TMM → TMM bell sheet\. Nobody goes on until FR, HF or TMM has been tapped on their Day 1 row\./.test(bellCard) &&
    bsLabels === 'FR (Fundraising): LINK FR bell sheet | HF (HelloFresh): JUSS HF bell sheet | TMM (The Modern Milkman): TMM bell sheet',
    'the bell sheets card names who\'s waiting and the rule, and Change the links has a third box, for the Modern Milkman\'s sheet');
  require('./watch').report(errs2); await br2.close();
  await api(ang2, 'setCampaign', { id: 'bell2', campaign: 'FR' });
  const dueTap = await bellDue(), onRows = k => (((dueTap || { sheets: [] }).sheets.find(x => x.key === k) || {}).rows || []).map(x => x.name + '|' + x.coach).join();
  b0 = (await getJson('/dev/pushes')).length;
  const went = await bellGo(), wentP = (await bellPush(b0)).filter(p => /^🔔 On the bell sheets/.test(pHead(p))), stillHeld = (await api(ang2, 'availWeek', { weekEnding: BWE })).bell;
  ok(dueTap && dueTap.tab === 'WE 27.12.26' && dueTap.sheets.map(x => x.key).join() === 'FR,HF' && onRows('HF') === 'BELLA HOLD|SAMUEL' && onRows('FR') === 'BRUNO HOLD|MONISH' &&
    went && wentP.length === nAdmins && pHead(wentP[0]) === '🔔 On the bell sheets: 2 new starters' && stillHeld.held.join() === 'Tara Milk' && await bellDue() === null,
    'tapped HF and FR: those two go on their sheets within the next run (' + onRows('HF') + ' · ' + onRows('FR') + '); the one nobody has tapped still waits');
  // Tara is placed on The Modern Milkman. Its sheet isn't linked yet: nothing to go on, and nothing said (she was never on another sheet)
  await api(ang2, 'setCampaign', { id: 'bell3', campaign: 'TMM' });
  b0 = (await getJson('/dev/pushes')).length;
  const dueNoLink = await bellDue(), noLinkP = await bellPush(b0);
  await api(ang2, 'setBellSheets', { links: { TMM: 'https://docs.google.com/spreadsheets/d/tmmBellSheetForTheTests00003/edit?usp=sharing' } });
  const dueTmm = await bellDue(); b0 = (await getJson('/dev/pushes')).length;
  await bellGo();
  const tmmP = (await bellPush(b0)).filter(p => /^🔔 On the bell sheets/.test(pHead(p))), cardTmm = (await api(ang2, 'availWeek', { weekEnding: BWE })).bell;
  const bellLog = JSON.parse((await post('/dev/eval', { js: "JSON.stringify(readTable('Log').filter(l => l.action === 'bell sheets').map(l => l.detail).pop())" })).out);
  ok(dueNoLink === null && !noLinkP.length && dueTmm && dueTmm.sheets.length === 1 && dueTmm.sheets[0].key === 'TMM' && dueTmm.sheets[0].section === 'NEW STARTS' &&
    dueTmm.sheets[0].rows.map(x => x.name + '|' + x.coach).join() === 'TARA MILK|SAMUEL' && tmmP.length === nAdmins && /^TMM 1: TARA MILK \(SAMUEL\)/.test(pText(tmmP[0])) &&
    cardTmm.sheets.find(x => x.key === 'TMM').on === 1 && cardTmm.sheets.find(x => x.key === 'TMM').url.includes('tmmBellSheetForTheTests00003') && !cardTmm.held.length &&
    bellLog === 'FR linked · HF linked · TMM linked' && !/tmmBell/.test(bellLog),
    'the Modern Milkman has a bell sheet of its own: with its link in, a starter tapped TMM goes under its New Starts ("' + (tmmP[0] ? pText(tmmP[0]).split('\n')[0] : 'none') + '"); the Log says linked, never the link');
  // Moved after going on (the 17 Dec case): onto the new sheet, and the admins are told to clear the old row, once
  await api(ang2, 'setCampaign', { id: 'bell1', campaign: 'TMM' });
  const dueMove = await bellDue(); b0 = (await getJson('/dev/pushes')).length;
  await bellGo();
  const moveP = (await bellPush(b0)).filter(p => /^🔔 Bell sheets: moved campaign/.test(pHead(p)));
  ok(dueMove && dueMove.sheets.map(x => x.key + ':' + x.rows.map(r => r.name).join()).join() === 'TMM:BELLA HOLD' && moveP.length === nAdmins &&
    pText(moveP[0]).startsWith('BELLA HOLD: clear them from the HF bell sheet') && await bellDue() === null,
    'moved HF → TMM after going on: onto the TMM sheet too, and the admins hear once to clear the HF row (the app never deletes rows)');
  // What's in the way is said once, and Google not answering for a run or two says nothing (17 Dec: a starter waiting on an empty row
  // was alerted four times in a day, because each timeout was sent to every admin and wiped what was already known)
  await post('/dev/eval', { js: `(() => { appendRow('Candidates', { id: 'bell4', created_at: '2026-12-16 09:50', attended_date: '2026-12-16', week_ending: '2026-12-20', full_name: 'Dora Full', mobile: '07700900984', booker_id: '${samU.id}', booker_name: 'Samuel Adedayo',
    company: 'JUSS', over18: 'Yes', rtw: 'British or Irish citizen', outcome: 'Academy booked', academy_date: '2026-12-21', day1_status: 'arrived', campaign: 'HF' }); delete MEMO.Candidates; return 1; })()` });
  const dRow = (await api(ang2, 'availWeek', { weekEnding: BWE })).rows.find(r => r.candidate_id === 'bell4');
  await api(ang2, 'saveAvail', { id: dRow.id, w1: 'IIIII--', w2: '-------', driver: '' });
  const notDone = async fake => { const n = (await getJson('/dev/pushes')).length; await bellGo(fake); return (await bellPush(n)).filter(p => /not done yet/.test(pHead(p))); };
  const FULL = { 'NEW STARTS - SLOUGH': { rows: ['full'] } }, DOWN = e => ({ 'NEW STARTS - SLOUGH': { error: e } }), PAGE = 'relay relayBell: 200 <!doctype html><html><head><script nonce="x">window.cfg = {}';
  const f1 = await notDone(FULL), f2 = await notDone(FULL);
  const h1 = await notDone(DOWN('The operation was aborted due to timeout')), f3 = await notDone(FULL);
  const h2 = await notDone(DOWN(PAGE)), h3 = await notDone(DOWN(PAGE)), h4 = await notDone(DOWN(PAGE)), h5 = await notDone(DOWN(PAGE)), f4 = await notDone(FULL);
  b0 = (await getJson('/dev/pushes')).length; await bellGo();
  const doraOn = (await bellPush(b0)).filter(p => /^🔔 On the bell sheets/.test(pHead(p))), cardAfter = (await api(ang2, 'availWeek', { weekEnding: BWE })).bell;
  ok(f1.length === nAdmins && pText(f1[0]) === 'No empty rows left under NEW STARTS - SLOUGH on the HF bell sheet for DORA FULL. Copy in more empty rows and they go on within 5 minutes.' &&
    !f2.length && !h1.length && !f3.length && !h2.length && !h3.length && h4.length === nAdmins &&
    pText(h4[0]) === 'The HF bell sheet hasn\'t answered for 15 minutes (Google answered with an error page). It\'s tried again every 5 minutes: they go on as soon as it answers.' &&
    !h5.length && !f4.length && doraOn.length === nAdmins && /^HF 1: DORA FULL \(SAMUEL\)/.test(pText(doraOn[0])) && !cardAfter.sheets.find(x => x.key === 'HF').problems.length,
    'no empty row for a starter: said once ("' + (f1[0] ? pText(f1[0]).slice(0, 44) : 'none') + '…"); Google not answering once says nothing and the standing one isn\'t said again; three times running is said once, in plain words ("' + (h4[0] ? pText(h4[0]).slice(0, 50) : 'none') + '…"); a row freed: she goes on and the card is clear');
  // An earlier week's starters are as they were: on their company's default without a tap
  await post('/dev/eval', { js: `(() => { appendRow('Candidates', { id: 'bell0', created_at: '2026-12-09 09:50', attended_date: '2026-12-09', week_ending: '2026-12-13', full_name: 'Olga Older', mobile: '07700900989', booker_id: '${samU.id}', booker_name: 'Samuel Adedayo',
    company: 'JUSS', over18: 'Yes', rtw: 'British or Irish citizen', outcome: 'Academy booked', academy_date: '2026-12-14', day1_status: 'arrived' }); delete MEMO.Candidates; return 1; })()` });
  const oldRow = (await api(ang2, 'availWeek', { weekEnding: '2026-12-20' })).rows.find(r => r.candidate_id === 'bell0');
  await api(ang2, 'saveAvail', { id: oldRow.id, w1: 'IIIII--', w2: '-------', driver: '' });
  b0 = (await getJson('/dev/pushes')).length;
  const dueOld = await bellDue(), oldP = (await bellPush(b0)).filter(p => /waiting for a campaign/.test(pHead(p)));
  ok(dueOld && dueOld.we === '2026-12-20' && dueOld.sheets.map(x => x.key + ':' + x.rows.map(r => r.name).join()).join() === 'HF:OLGA OLDER' && !oldP.length,
    'the week before (Day 1 Mon 14 Dec) is as it was: on their company\'s default with no tap, and no "waiting" alert');
  require('./watch').report(pageErrors); passed++;
  console.log('\nALL ' + passed + ' BADGE CHECKS PASSED (' + (process.env.JL_BACKEND === 'pg' ? 'Supabase back end' : 'Google back end') + ')');
  process.exit(0);
})().catch(e => { console.error('\nFAILED:', e); process.exit(1); });
