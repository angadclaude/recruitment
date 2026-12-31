window.APP_VERSION = 'ce4fd8d9';

(function () {
'use strict';

// ───────────── basics ─────────────
const BOOT = document.getElementById('boot').dataset;
const $app = document.getElementById('app');
const S = { token: '', me: null, tab: '', week: '', day: '', timer: null, users: null, filter: 'all' };

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem('lr_' + k) || 'null'); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('lr_' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('lr_' + k); } catch (e) {} },
};
function h(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}
const CFG = window.APP_CONFIG || {};
const BA_REFERRAL = 'Friend who works here (BA referral)';
function call(action, payload) {
  const req = Object.assign({}, payload || {}, { action: action, token: S.token });
  let p;
  if (CFG.API_URL) {
    // Installable app (GitHub Pages): plain-text POST to the Apps Script /exec URL. Give up on a hung request after 45s.
    const ctl = window.AbortController ? new AbortController() : null, t = ctl && setTimeout(() => ctl.abort(), 45000);
    p = fetch(CFG.API_URL, { method: 'POST', body: JSON.stringify(req), signal: ctl ? ctl.signal : undefined })
      .then(r => r.json()).then(j => { clearTimeout(t); return j; }, e => { clearTimeout(t); throw e; });
  } else if (window.google && google.script) {
    p = new Promise((res, rej) => google.script.run.withSuccessHandler(res).withFailureHandler(rej).api(req));
  } else {
    return Promise.reject(new Error('This app is not connected yet (admin: add the Apps Script link to config.js).'));
  }
  return p.then(res => {
    if (res && res.ok) return res.data;
    if (res && res.auth) { store.del('tok'); S.token = ''; S.me = null; startStaff(); return new Promise(() => {}); } // session expired → login
    const e = new Error((res && res.error) || 'Something went wrong'); e.retry = !!(res && res.retry); throw e;
  }, err => {
    const m = (err && err.message) || '';
    const offline = !err || err.name === 'TypeError' || err.name === 'AbortError' || /fetch|load failed|network|internet|offline|abort|JSON/i.test(m);
    const e = new Error(offline ? 'No connection — check your signal and try again' : m); e.retry = offline; throw e;
  });
}
/** Candidate pages: when Google is busy (lots sending at once) or the signal drops, quietly try again
 *  (after 2, 4, 8, 12s) instead of showing an error. Safe: check-in and evaluation can't be sent twice. */
function callRetry(action, payload, onWait, tries) {
  const waits = [2000, 4000, 8000, 12000].slice(0, tries === undefined ? 4 : tries);
  const attempt = i => call(action, payload).catch(e => {
    if (!e.retry || i >= waits.length) throw e;
    if (onWait) onWait(i + 1);
    return new Promise(r => setTimeout(r, waits[i])).then(() => attempt(i + 1));
  });
  return attempt(0);
}
function stopTimer() { if (S.timer) { clearInterval(S.timer); S.timer = null; } }
function londonToday() { return londonNow().slice(0, 10); }
/** Same rule as Google's: a UK mobile, however it's typed (+44, 0044, spaces). '' if it isn't one. */
function ukMobile(s) {
  let d = String(s || '').replace(/[^\d+]/g, '');
  if (d.indexOf('+44') === 0) d = '0' + d.slice(3); else if (d.indexOf('0044') === 0) d = '0' + d.slice(4); else if (d.indexOf('44') === 0 && d.length === 12) d = '0' + d.slice(2);
  d = d.replace(/\D/g, ''); if (/^7\d{9}$/.test(d)) d = '0' + d;
  return /^07\d{9}$/.test(d) ? d : '';
}
function firstOf(name) { return String(name || '').trim().split(/\s+/)[0].toLowerCase().replace(/(^|[^\p{L}\p{M}\d_])(\p{L})/gu, (m, a, c) => a + c.toUpperCase()); }
// ───── Candidate sends (check-in, evaluation, Confirm): shown as done straight away, delivered in the background ─────
// Kept on the phone until Google has it: retried with back-off, and again the next time any of our pages opens.
const SEND_GEN = {};
function sendq() { return store.get('sendq') || {}; }
function sendSoon(key, action, payload, onDone, onFail) {
  const q = sendq(); q[key] = { action: action, payload: payload }; store.set('sendq', q);
  const gen = SEND_GEN[key] = (SEND_GEN[key] || 0) + 1;
  const drop = () => { const x = sendq(); delete x[key]; store.set('sendq', x); };
  // A check-in says how long it waited on the phone (made → sent, both by the phone's clock): the day they came, even if sent later
  const go = n => call(action, payload.form && payload.form.made ? Object.assign({}, payload, { form: Object.assign({}, payload.form, { sent: Date.now() }) }) : payload).then(r => {
    if (SEND_GEN[key] === gen) drop();
    afterSend(action, payload, r); if (onDone) onDone(r);
  }, e => {
    if (SEND_GEN[key] !== gen) return;  // a newer send of the same thing took over
    if (e.retry) return void setTimeout(() => go(n + 1), Math.min(30000, 2000 * Math.pow(2, n)));
    drop(); if (onFail) onFail(e);
  });
  go(0);
}
function resendPending() { const q = sendq(); Object.keys(q).forEach(k => sendSoon(k, q[k].action, q[k].payload)); }
/** What the phone remembers once Google has it (also when it lands after the page was closed and opened again). */
function afterSend(action, p, r) {
  if (action === 'submitEval') store.del('evaldraft_' + p.id);
  if (action === 'confirmAcademy') { const w = store.get('wl_' + p.t); if (w && !w.confirmed_at) { w.confirmed_at = londonNow(); store.set('wl_' + p.t, w); } }
  if (action === 'checkin' && r && r.id && ukMobile(p.form.mobile) === store.get('lastCheckin')) {
    store.set('cand', { id: r.id, resume: r.resume, first_name: r.first_name, company: coOf(r.company), nq: !!r.nonQual, date: londonToday(), evalDone: !!r.evalDone });
  }
}
/** Warm up the sites behind a page's buttons (DNS + secure connection), so they open the moment they're tapped. */
function warm(urls) {
  urls.filter(Boolean).forEach(u => {
    let o; try { o = new URL(u).origin; } catch (e) { return; }
    if (document.querySelector('link[rel=preconnect][href="' + o + '"]')) return;
    ['preconnect', 'dns-prefetch'].forEach(rel => { const l = document.createElement('link'); l.rel = rel; l.href = o; if (rel === 'preconnect') l.crossOrigin = ''; document.head.appendChild(l); });
  });
}
function scrollTop() { window.scrollTo(0, 0); }
function logos(size) {
  if (C.co) return '<div class="brandbar"><img alt="' + C.co + ' Marketing" src="' + LOGOS[C.co] + '" style="height:' + size + 'px"></div>';
  return '<div class="brandbar"><img alt="LINK Marketing" src="' + LOGOS.LINK + '" style="height:' + size + 'px">' +
    '<span class="x">×</span><img alt="JUSS Marketing" src="' + LOGOS.JUSS + '" style="height:' + size + 'px"></div>';
}

// ───────────── brand look: LINK (orange + charcoal) or JUSS (coral → amber → teal); none = LINK × JUSS ─────────────
function coOf(x) { return x === 'JUSS' ? 'JUSS' : x === 'LINK' ? 'LINK' : ''; }
/** dark: the top of the page is a dark panel, so the phone's status bar goes dark to match. */
function setTheme(co, dark) {
  co = coOf(co);
  const root = document.documentElement;
  root.classList.toggle('t-LINK', co === 'LINK');
  root.classList.toggle('t-JUSS', co === 'JUSS');
  if (document.body) { if (co) document.body.dataset.co = co; else delete document.body.dataset.co; }
  let m = document.querySelector('meta[name=theme-color]');
  if (!m) { m = document.createElement('meta'); m.name = 'theme-color'; document.head.appendChild(m); }
  m.content = dark ? (co === 'JUSS' ? '#0D2833' : '#17171D') : (co === 'JUSS' ? '#EDF5F5' : co === 'LINK' ? '#F7F1EC' : '#F4F2EF');  // dark = the stage colour
}
/** The stage inside a dark header: two slow brand lights and the brand as a floating 3D shape (Styles: "Immersive layer"). */
const FX = '<div class="fx" aria-hidden="true"><i class="orb o1"></i><i class="orb o2"></i><div class="prism"><div><span></span><span></span><span></span></div></div></div>';
/** Candidate page logos: both until we know the booker's company (on check-in the other one dims the moment they pick), then just theirs. */
function heroLogos() {
  if (C.co) return '<div class="brandbar c-logos"><img class="lg-' + C.co + '" alt="' + C.co + ' Marketing" src="' + LOGOS[C.co] + '"></div>';
  return '<div class="brandbar c-logos"><img class="lg-LINK" alt="LINK Marketing" src="' + LOGOS.LINK + '"><span class="x">×</span><img class="lg-JUSS" alt="JUSS Marketing" src="' + LOGOS.JUSS + '"></div>';
}
function tickSvg() { return '<div class="tick"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></div>'; }
function greeting() { const hr = Number(londonNow().slice(11, 13)); return hr < 12 ? 'Good morning,' : hr < 17 ? 'Good afternoon,' : 'Good evening,'; }
const REDUCED = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
/** Big numbers count up from 0 on a fresh screen (instant on the quiet background refresh). */
function countUp(root, instant) {
  root.querySelectorAll('[data-n]').forEach(el => {
    const to = Number(el.dataset.n) || 0;
    if (instant || REDUCED || to === 0) { el.textContent = to; return; }
    const t0 = performance.now(), dur = Math.min(900, 380 + to * 60);
    el.textContent = '0';
    const step = t => { const p = Math.min(1, (t - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
/** Cards rise in one after another: each gets its place in the queue. */
function stagger(root) {
  let i = 0;
  root.querySelectorAll('.list > *, :scope > .card, :scope > .hero, :scope > .kpis, :scope > .tiles, :scope > .profile, :scope > section > .card')
    .forEach(el => { el.style.setProperty('--i', Math.min(i++, 10)); });
}

// ───────────── dates (YYYY-MM-DD strings, no time zone surprises) ─────────────
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function D(ymd) { return new Date(ymd + 'T00:00:00Z'); }
function addDays(ymd, n) { const d = D(ymd); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function fmt(ymd) { if (!ymd) return ''; const d = D(ymd); return DAYS[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()]; }
function fmtLong(ymd) { const d = D(ymd); return DAYS_LONG[d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + MONTHS_LONG[d.getUTCMonth()]; }
function fmtTs(ts) { return ts ? fmt(ts.slice(0, 10)) + ' ' + ts.slice(11, 16) : ''; }
function nextMonday(ymd) { const w = D(ymd).getUTCDay(); return addDays(ymd, w === 1 ? 7 : (8 - w) % 7 || 7); }
/** BA Academy's break a day falls in (the server's CONFIG.ACADEMY_BREAKS, his Christmas poster), and the Day 1 a form starts on:
 *  next Monday, or the first Monday once a break is over (23 Dec 2026: it started on Mon 28 Dec, when there's no Academy). */
function academyBreak(ymd) { return ((S.me && S.me.academyBreaks) || []).filter(b => ymd >= b.from && ymd <= b.to)[0] || null; }
function academyBreakMsg(b) { return 'BA Academy is on a break from ' + fmtOrd(b.from) + ' to ' + fmtOrd(b.to) + '. Day 1s start again on ' + fmtOrd(addDays(b.to, 1)) + '.'; }
function day1Default() {
  let d = nextMonday(S.me.today);
  for (let b = academyBreak(d), i = 0; b && i < 10; b = academyBreak(d), i++) { d = addDays(b.to, 1); if (D(d).getUTCDay() !== 1) d = nextMonday(d); }
  return d;
}

// ───────────── shared form bits ─────────────
/** opts: values, or [value, label] pairs. */
function chips(name, opts, val, stack) {
  return '<div class="chips' + (stack ? ' stack' : '') + '" data-name="' + name + '">' +
    opts.map(o => { const v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<button type="button" class="chip' + (v === val ? ' on' : '') + '" data-v="' + h(v) + '">' + h(l) + '</button>'; }).join('') + '</div>';
}
function bindChips(root, onChange) {
  root.querySelectorAll('.chips[data-name]').forEach(g => {
    g.addEventListener('click', e => {
      const b = e.target.closest('.chip'); if (!b) return;
      const multi = g.dataset.multi === '1';
      if (multi) b.classList.toggle('on');
      else { g.querySelectorAll('.chip').forEach(x => x.classList.remove('on')); b.classList.add('on'); }
      if (onChange) onChange(g.dataset.name, b.dataset.v);
    });
  });
}
function chipVal(root, name) {
  const b = root.querySelector('.chips[data-name="' + name + '"] .chip.on');
  return b ? b.dataset.v : '';
}
function chipVals(root, name) {
  return Array.from(root.querySelectorAll('.chips[data-name="' + name + '"] .chip.on')).map(b => b.dataset.v);
}
function busy(btn, on, label) {
  if (!btn) return;
  if (on) { btn.dataset.l = btn.innerHTML; btn.disabled = true; btn.innerHTML = label || 'Saving…'; }
  else { btn.disabled = false; btn.innerHTML = btn.dataset.l || btn.innerHTML; }
}
function showErr(el, msg) { el.innerHTML = msg ? '<div class="err">' + h(msg) + '</div>' : ''; if (msg) el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }

// ═════════════════════════ CANDIDATE ═════════════════════════
const C = { cfg: null, rec: null, co: '' };

/** Candidate pages wear the booker's company look: LINK = orange + charcoal, JUSS = coral → amber → teal (from their logos).
 *  '' = not known yet (no booker picked, or "not sure"): the joint LINK × JUSS look with both logos. */
function brandTheme(co) { C.co = coOf(co); setTheme(C.co, true); }

function startCandidate() {
  if (BOOT.mode === 'welcome') return startWelcome();
  if (BOOT.mode === 'booked') return startBooked();
  const saved = store.get('cand');
  resendPending();
  if (saved && saved.id && saved.date === londonToday()) {
    C.rec = saved; brandTheme(saved.company);
    if (BOOT.mode === 'eval') saved.evalDone ? renderDone('already') : saved.nq ? renderNoEval() : renderEval();
    else renderCheckedIn(saved.first_name, saved.evalDone, false, saved.nq);
    callRetry('candidateStatus', { id: saved.id, resume: saved.resume }, null, 2).then(reconcile).catch(e => { if (!e.retry) reconcile(null); });
    return;
  }
  // Checked in moments ago and it's still on its way to Google: show that, not an empty form
  const ci = Object.keys(sendq()).filter(k => /^checkin_/.test(k)).map(k => sendq()[k].payload.form).filter(f => ukMobile(f.mobile) === store.get('lastCheckin'))[0];
  if (ci && BOOT.mode !== 'eval') { C.rec = { first_name: firstOf(ci.full_name), company: '', nq: false }; brandTheme(''); return renderCheckedIn(C.rec.first_name, false, false, false); }
  const known = saved && saved.id
    ? callRetry('candidateStatus', { id: saved.id, resume: saved.resume }, null, 2).then(st => (st.attended_date === st.today ? st : null))
      // Busy or no signal: carry on with what this phone already knows (only forget it if Google says it doesn't exist)
      .catch(e => (e.retry ? { first_name: saved.first_name, unknown: true } : null))
    : Promise.resolve(null);
  known.then(st => {
    if (st) {
      C.rec = saved; C.rec.first_name = st.first_name || saved.first_name; C.rec.company = coOf(st.company) || coOf(saved.company);
      if (!st.unknown) C.rec.nq = !!st.nonQual;
      store.set('cand', C.rec);
    } else store.del('cand');
    brandTheme(C.rec && C.rec.company);
    if (BOOT.mode === 'eval') {
      if (st) return st.evalDone ? renderDone('already', st.canEdit) : C.rec.nq ? renderNoEval() : renderEval();
      return renderFind();
    }
    if (st) return renderCheckedIn(C.rec.first_name, st.evalDone, st.canEdit, C.rec.nq);
    loadCheckin('');
  });
}

/** then = 'eval' when someone scans the evaluation QR without having checked in. */
/** Google's answer about someone this phone showed straight in: put right anything it knows better. */
function reconcile(st) {
  if (!st || st.attended_date !== st.today) {
    store.del('cand'); C.rec = null;
    if ($app.dataset.screen !== 'done') BOOT.mode === 'eval' ? renderFind() : loadCheckin('');
    return;
  }
  const was = { nq: !!C.rec.nq, co: C.rec.company }, scr = $app.dataset.screen;
  Object.assign(C.rec, { first_name: st.first_name || C.rec.first_name, company: coOf(st.company) || C.rec.company, nq: !!st.nonQual, evalDone: !!st.evalDone || !!C.rec.evalDone });
  store.set('cand', C.rec);
  if (C.rec.company !== was.co) brandTheme(C.rec.company);
  if (st.evalDone && (scr === 'eval' || scr === 'checkedin')) return renderDone('already', st.canEdit);
  if (scr === 'done' && $app.dataset.donemode === 'already' && st.canEdit) return renderDone('already', true);
  if (C.rec.nq !== was.nq) {
    if (BOOT.mode === 'eval' && scr !== 'done') return C.rec.nq ? renderNoEval() : renderEval();
    if (scr === 'checkedin') return renderCheckedIn(C.rec.first_name, false, false, C.rec.nq);
  }
}

// Same list as Google's (RTW in Code.gs): the form shows straight away; Google's own copy replaces it the moment it arrives.
const RTW_DEFAULT = [['British or Irish citizen', 'ok'], ['Settled status / Indefinite Leave to Remain', 'ok'], ['Pre-settled status', 'ok'], ['Refugee / humanitarian protection', 'ok'],
  ['Graduate visa (PSW)', 'visa'], ['Spouse / partner / family visa', 'visa'], ['Dependant of a Skilled Worker', 'visa'], ['Youth Mobility visa', 'visa'], ['BNO visa', 'visa'], ['Ukraine scheme', 'visa'],
  ['Dependant of a student', 'check'], ['Student visa (Tier 4)', 'no'], ['Skilled Worker / Health & Care visa', 'no'], ['Asylum seeker (decision pending)', 'no'], ['I need visa sponsorship', 'no'], ['Other', 'check']]
  .map(r => ({ label: r[0], level: r[1] }));
/** The check-in form is on screen at once (bookers' names arrive a moment later, before anyone gets to that box). */
function loadCheckin(then, pre, preErr) {
  brandTheme('');
  C.cfg = store.get('cfg') || { bookers: null, rtw: RTW_DEFAULT };
  C.cfg.today = londonToday();
  renderCheckin(then, pre, preErr);
  callRetry('publicConfig', {}, null, 3).then(cfg => { store.set('cfg', cfg); C.cfg = cfg; if (C.onCfg) C.onCfg(); }).catch(() => {});  // typed names are still matched by Google
}

function renderCheckin(then, pre, preErr) {
  scrollTop(); brandTheme('');
  pre = pre || {}; $app.dataset.screen = 'checkin'; $app.dataset.mark = '';
  const sources = ['Indeed', 'TikTok', 'Instagram', 'Facebook', 'LinkedIn', BA_REFERRAL, 'Other'];
  const sec = (icon, title) => '<section class="evsec"><div class="evsec-h"><span>' + icon + '</span>' + title + '</div><div class="qcard ci">';
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">Recruitment day' + (C.cfg.today ? ' · ' + h(fmtLong(C.cfg.today)) : '') + '</span>' +
    (then === 'eval' ? '<h1>Quick <span class="gtext">check-in</span> first 👋</h1><p>We couldn\'t find you, so fill this in, then your evaluation opens straight after.</p>'
      : '<h1><span class="gtext">Welcome</span> 👋</h1><p>Let\'s check you in. Takes about a minute.</p>') +
    '<div class="evtags"><span>⏱ 1 min</span><span>🔒 Private</span></div><div id="with"></div></div>' +
    '<form id="f" class="evform" novalidate autocomplete="on">' +
    sec('🙋', 'About you') +
    '<label class="q">Full name <span class="req">*</span></label><input type="text" name="full_name" autocomplete="name" placeholder="First and last name" value="' + h(pre.full_name || '') + '">' +
    '<label class="q">Mobile number <span class="req">*</span></label><input type="tel" name="mobile" autocomplete="tel" inputmode="tel" placeholder="07…" value="' + h(pre.mobile || '') + '"><div id="bkfound"></div>' +
    '<label class="q">Email <span class="req">*</span></label><input type="email" name="email" autocomplete="email" placeholder="you@email.com" value="' + h(pre.email || '') + '">' +
    '<label class="q">Are you 18 or over? <span class="req">*</span></label>' + chips('over18', ['Yes', 'No'], pre.over18) + '</div></section>' +
    sec('🤝', 'Your booking') +
    '<label class="q">Who booked you in today? <span class="req">*</span></label>' +
    '<div class="help">Start typing their name, then tap it.</div>' +
    '<div id="bk"></div>' +
    '<label class="check"><input type="checkbox" id="unsure"' + (pre.unsure ? ' checked' : '') + '> I\'m not sure who booked me</label>' +
    '<label class="q">Where did you find us?</label>' + chips('source', sources, pre.source) + '</div></section>' +
    sec('🛂', 'Right to work') +
    '<label class="q">Your right to work in the UK <span class="req">*</span></label>' +
    '<select name="rtw">' + rtwOptions(pre.rtw) + '</select>' +
    '<div id="exp"' + (rtwLevelOf(pre.rtw) === 'visa' ? '' : ' hidden') + '><label class="q">Visa expiry date <span class="req">*</span></label><input type="date" name="visa_expiry" value="' + h(pre.visa_expiry || '') + '"></div>' +
    '<label class="check"><input type="checkbox" name="privacy_ok"' + (pre.privacy_ok ? ' checked' : '') + '> <span>I agree that LINK Marketing and JUSS Marketing can use these details to assess my application and contact me about it. They are kept in full for 12 weeks. After that, only basic details and the result of my application are kept, for up to 6 months, then deleted.</span></label>' +
    '</div></section>' +
    '<div id="err">' + (preErr ? '<div class="err">' + h(preErr) + '</div>' : '') + '</div>' +
    '<button class="btn block evsubmit" id="go" type="submit">Check me in ✅</button>' +
    '</form>';

  const f = document.getElementById('f');
  bindChips(f);
  let booker = pre.booker || null, redraw = null, booking = null;  // booking: booked from the app after a call (found by their mobile)
  // Their company: the booking's (everyone booked after a call is JUSS's), else their booker's
  const coNow = () => booker ? (booking && booking.booker_id === booker.id ? coOf(booking.company) : coOf(booker.company)) : '';
  // Each booker under their own name and every other name they use (a team member, their company): same booker either way
  const bookerNames = () => [].concat.apply([], (C.cfg.bookers || []).map(b => [b].concat((b.aliases || []).map(a => ({ id: b.id, name: a, company: b.company })))));
  // Google's names (and its right-to-work list) landing after the form is already on screen
  C.onCfg = () => {
    if (redraw && document.getElementById('bkq')) redraw();
    if (f.isConnected && !f.rtw.value) f.rtw.innerHTML = rtwOptions('');
  };
  const bk = document.getElementById('bk');
  const withEl = document.getElementById('with');
  document.documentElement.classList.add('theme-anim');
  const drawBooker = (typed) => {
    // Picking the booker switches the page to their company's look (LINK or JUSS)
    const co = coNow();
    brandTheme(co);
    withEl.innerHTML = co ? '<div class="c-with"><img src="' + LOGOS[co] + '" alt="">You\'re with <b>' + co + ' Marketing</b></div>' : '';
    if (booker) {
      bk.innerHTML = '<div class="picked"><span>✓ ' + h(booker.name) + ' <span class="co ' + h(booker.company) + '">' + h(booker.company) + '</span></span>' +
        '<button type="button" class="btn ghost sm" id="chg">Change</button></div>';
      document.getElementById('chg').onclick = () => { booker = null; drawBooker(''); bk.querySelector('input').focus(); };
      return;
    }
    bk.innerHTML = '<input type="text" id="bkq" autocomplete="off" placeholder="Type their name…" value="' + h(typed || '') + '"><div id="sg"></div>';
    const inp = document.getElementById('bkq');
    const sg = document.getElementById('sg');
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      if (q.length < 2) { sg.innerHTML = ''; return; }
      if (!C.cfg.bookers) { sg.innerHTML = '<div class="help" style="margin-top:6px"><span class="spinner inline"></span>Loading names…</div>'; return; }
      const hits = bookerNames().filter(b => b.name.toLowerCase().split(/[\s-]+/).some(p => p.indexOf(q) === 0) || b.name.toLowerCase().indexOf(q) === 0).slice(0, 6);
      sg.innerHTML = hits.length
        ? '<div class="suggest">' + hits.map(b => '<button type="button" data-id="' + h(b.id) + '" data-name="' + h(b.name) + '"><span>' + h(b.name) + '</span><span class="co ' + h(b.company) + '">' + h(b.company) + '</span></button>').join('') + '</div>'
        : '<div class="help" style="margin-top:6px">Not on the list? Type their <b>full name</b> and carry on, we\'ll match it up.</div>';
    };
    inp.addEventListener('input', draw);
    redraw = draw;
    sg.addEventListener('click', e => {
      const b = e.target.closest('button[data-id]'); if (!b) return;
      booker = bookerNames().filter(x => x.id === b.dataset.id && x.name === b.dataset.name)[0];
      document.getElementById('unsure').checked = false;
      drawBooker('');
    });
    draw();
  };
  drawBooker('');
  // Booked from the app after a call: typing their mobile finds the booking and fills in who booked them
  let looked = '';
  const lookUp = () => {
    const m = ukMobile(f.mobile.value); if (!m || m === looked) return; looked = m;
    call('bookingByMobile', { mobile: m }).then(r => {
      if (!r || !r.found || ukMobile(f.mobile.value) !== m || !f.isConnected) return;
      booking = r;
      document.getElementById('bkfound').innerHTML = '<div class="bkfound">✓ Found your booking: today ' + h(fmt12(r.time || '10:00')) + ', booked by ' + h(r.booker_name) + '</div>';
      if (!booker) { booker = (C.cfg.bookers || []).filter(b => b.id === r.booker_id)[0] || { id: r.booker_id, name: r.booker_name, company: r.booker_company }; document.getElementById('unsure').checked = false; }
      drawBooker('');
    }).catch(() => {});
  };
  f.mobile.addEventListener('input', () => { clearTimeout(lookUp.t); lookUp.t = setTimeout(lookUp, 350); });
  f.mobile.addEventListener('blur', lookUp);
  if (f.mobile.value) lookUp();

  f.rtw.addEventListener('change', () => { document.getElementById('exp').hidden = rtwLevelOf(f.rtw.value) !== 'visa'; });

  f.addEventListener('submit', e => {
    e.preventDefault();
    const err = document.getElementById('err');
    const unsure = document.getElementById('unsure').checked;
    const typedEl = document.getElementById('bkq');
    const typed = typedEl ? typedEl.value.trim() : '';
    // Exact typed match counts as a pick.
    if (!booker && typed) {
      const exact = bookerNames().filter(b => b.name.toLowerCase() === typed.toLowerCase());
      if (exact.length === 1) booker = exact[0];
    }
    const form = {
      full_name: f.full_name.value, mobile: f.mobile.value, email: f.email.value,
      over18: chipVal(f, 'over18'), source: chipVal(f, 'source'),
      booker_id: booker ? booker.id : '', booker_typed: booker ? booker.name : typed,
      rtw: f.rtw.value, visa_expiry: f.visa_expiry.value, privacy_ok: f.privacy_ok.checked,
      made: Date.now(),  // waiting for signal and sent tomorrow: still today's check-in (see sendSoon)
    };
    if (!form.full_name.trim() || !form.mobile.trim() || !form.email.trim()) return showErr(err, 'Please fill in your name, mobile and email.');
    // Google's own checks, here first: a check-in shown as done is one Google will take
    if (form.full_name.trim().split(/\s+/).length < 2) return showErr(err, 'Please enter your full name (first and last).');
    if (!ukMobile(form.mobile)) return showErr(err, 'Please enter a valid UK mobile number (07…).');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) return showErr(err, 'Please enter a valid email.');
    if (!form.over18) return showErr(err, 'Please answer whether you are 18 or over.');
    if (!booker && !unsure && typed.length < 2) return showErr(err, 'Who booked you in? Tap their name from the list as you type, or tick "I\'m not sure".');
    if (!form.rtw) return showErr(err, 'Please choose your right to work status.');
    if (!document.getElementById('exp').hidden && !form.visa_expiry) return showErr(err, 'Please add your visa expiry date.');
    if (!form.privacy_ok) return showErr(err, 'Please tick the privacy box to continue.');
    showErr(err, '');
    const mobile = ukMobile(form.mobile), today = londonToday();
    store.set('lastCheckin', mobile);
    if (then === 'eval') {
      // Scanned the evaluation QR without checking in: the evaluation needs the check-in's id, so wait for it here
      const btn = document.getElementById('go'); busy(btn, true, 'Checking in…');
      return callRetry('checkin', { form: form }, () => { btn.innerHTML = 'Busy, still checking you in…'; }).then(r => {
        C.rec = { id: r.id, resume: r.resume, first_name: r.first_name, company: coOf(r.company) || coNow(), nq: !!r.nonQual, date: today, evalDone: !!r.evalDone };
        store.set('cand', C.rec); brandTheme(C.rec.company);
        if (r.evalDone) return renderDone('already');
        r.nonQual ? renderNoEval() : renderEval();
      }).catch(ex => { busy(btn, false); showErr(err, ex.message); });
    }
    // Checked in, on screen now. The check-in carries on to Google in the background (busy moments, no signal: it keeps trying).
    const nq = form.over18 !== 'Yes' || rtwLevelOf(form.rtw) === 'no' || !!(form.visa_expiry && form.visa_expiry < today);
    store.del('cand');
    C.rec = { first_name: firstOf(form.full_name), company: coNow(), nq: nq, date: today };
    brandTheme(C.rec.company);
    renderCheckedIn(C.rec.first_name, false, false, nq);
    const mark = $app.dataset.mark = 'ci' + Date.now();
    sendSoon('checkin_' + mobile, 'checkin', { form: form }, r => {
      if ($app.dataset.mark !== mark) return;  // the phone has moved on to the next person
      C.rec = store.get('cand') || C.rec;
      if (r.evalDone) return renderDone('already');
      if (!!r.nonQual !== nq || C.rec.company !== C.co) { brandTheme(C.rec.company); renderCheckedIn(C.rec.first_name, false, false, !!r.nonQual); $app.dataset.mark = mark; }
    }, ex => {
      if ($app.dataset.mark !== mark) return;
      loadCheckin(then, Object.assign({}, form, { booker: booker, unsure: unsure }), 'We couldn\'t check you in: ' + ex.message);
    });
  });
}
function rtwLevelOf(label) { const r = (C.cfg && C.cfg.rtw || RTW_DEFAULT).filter(x => x.label === label)[0]; return r ? r.level : ''; }
function rtwOptions(sel) { return '<option value="">Choose one…</option>' + (C.cfg && C.cfg.rtw || RTW_DEFAULT).map(r => '<option' + (r.label === sel ? ' selected' : '') + '>' + h(r.label) + '</option>').join(''); }

/** Evaluation QR scanned on a phone we don't recognise: find today's check-in by mobile. */
function renderFind(notFound) {
  scrollTop(); brandTheme(''); $app.dataset.screen = 'find';
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">Last slide · evaluation</span><h1><span class="gtext">Evaluation</span> time 📝</h1>' +
    '<p>Enter the mobile number you checked in with this morning.</p></div>' +
    '<div class="card c-form"><label class="q">Your mobile</label><input type="tel" id="m" inputmode="tel" autocomplete="tel" placeholder="07…" value="' + h(store.get('lastMobile') || '') + '"><div id="err">' +
    (notFound ? '<div class="err">We can\'t find a check-in for that number today. Check the number, or check in now.</div>' : '') + '</div>' +
    '<button class="btn block" id="go" style="margin-top:14px">Start my evaluation</button>' +
    (notFound ? '<button class="btn ghost block" id="ci" style="margin-top:8px">I didn\'t check in — do it now</button>' : '') + '</div>';
  document.getElementById('go').onclick = () => {
    const btn = document.getElementById('go'); busy(btn, true, 'Looking…');
    const mobile = document.getElementById('m').value;
    store.set('lastMobile', mobile);
    callRetry('resumeByMobile', { mobile: mobile }, () => { btn.innerHTML = 'Busy, still looking…'; }).then(r => {
      if (!r.found) return renderFind(true);
      C.rec = { id: r.id, resume: r.resume, first_name: r.first_name, company: coOf(r.company), nq: !!r.nonQual, date: londonToday(), evalDone: !!r.evalDone }; store.set('cand', C.rec); brandTheme(C.rec.company);
      r.evalDone ? renderDone('already', r.canEdit) : r.nonQual ? renderNoEval() : renderIsThisYou();
    }).catch(ex => { busy(btn, false); showErr(document.getElementById('err'), ex.message); });
  };
  const ci = document.getElementById('ci'); if (ci) ci.onclick = () => loadCheckin('eval');
}

function renderIsThisYou() {
  scrollTop(); brandTheme(C.rec.company);
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">Evaluation</span><h1>Is this you, <span class="gname">' + h(C.rec.first_name) + '</span>?</h1>' +
    '<p>Just checking we\'ve got the right person.</p></div><div class="card c-form" style="padding-top:18px">' +
    '<button class="btn block" id="yes">Yes, start my evaluation</button>' +
    '<button class="btn ghost block" id="no" style="margin-top:8px">No, that\'s not me</button></div>';
  document.getElementById('yes').onclick = () => renderEval();
  document.getElementById('no').onclick = () => { store.del('cand'); C.rec = null; renderFind(); };
}
function renderCheckedIn(first, evalDone, canEdit, nonQual) {
  if (evalDone) return renderDone('already', canEdit);
  scrollTop(); brandTheme(C.rec && C.rec.company); $app.dataset.screen = 'checkedin';
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">Checked in</span><h1>You\'re checked in, <span class="gname">' + h(first) + '</span>!</h1>' +
    '<p>We aim to begin at 10 AM 🕙</p></div><div class="card c-done">' + tickSvg() +
    (nonQual ? '<div class="ok">🙋 <b>Thanks for coming in.</b> A member of our team will have a quick chat with you today.</div></div>'
      : '<div class="ok">📝 <b>After the presentation</b>, please scan the second QR code on the screen (<b>Evaluation form</b>) for us to proceed with your application.</div></div>');
  const nm = document.createElement('button'); nm.className = 'btn ghost sm'; nm.id = 'notme'; nm.style.marginTop = '14px';
  nm.textContent = 'Not you? Check someone else in';
  nm.onclick = () => { store.del('cand'); C.rec = null; loadCheckin(''); };
  const card = $app.querySelector('.card'); if (card) card.appendChild(nm);
}

/** Non-qualifier (under 18 / no right to work self-employed) scanned the evaluation QR: no form, the team speaks to them. */
function renderNoEval() {
  stopTimer(); scrollTop(); brandTheme(C.rec && C.rec.company); $app.dataset.screen = 'noeval';
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">Evaluation</span><h1>No form needed, <span class="gname">' + h(C.rec.first_name) + '</span></h1>' +
    '<p>Thanks for coming in today 🙏</p></div><div class="card c-done">' + tickSvg() +
    '<p>You don\'t need to fill in the evaluation. <b>Our team will speak to you directly</b> about your options 📲</p>' +
    (C.co ? magCard(C.co) : magCard('LINK') + magCard('JUSS')) +
    '<button class="btn ghost sm" id="notme" style="margin-top:10px">Not you? ' + (BOOT.mode === 'eval' ? 'Enter your number again' : 'Check someone else in') + '</button></div>';
  document.getElementById('notme').onclick = () => { store.del('cand'); C.rec = null; if (BOOT.mode === 'eval') renderFind(); else loadCheckin(''); };
  warm(Object.keys(MAGAZINES).map(k => MAGAZINES[k].url));
}

/** Everyone with the Presenter role (from Google, saved on the phone at check-in), for "Who ran today's presentation?". */
function presenterOpts() { const p = (C.cfg && C.cfg.presenters) || (store.get('cfg') || {}).presenters; return p || []; }
const EVAL = [
  { k: 'q0_presenter', t: 'Who ran today\'s presentation?', type: 'presenter', showIf: () => presenterOpts().length > 0 },
  { k: 'q0_presenter_other', t: 'Their name', type: 'text', optional: true, placeholder: 'First name is fine', under: 'q0_presenter', showIf: a => a.q0_presenter === 'Someone else' },
  { k: 'q1_excitement', t: 'On a scale of 1–10, how excited are you about this opportunity right now?', type: 'scale' },
  { k: 'q2_stood_out', t: 'What stood out to you most from today?', type: 'text' },
  { k: 'q3_reason', t: 'Pick your #1 reason for joining (choose one)', opts: ['Uncapped earnings', 'Career progression', 'Learn new skills', 'Leadership', 'Sales skills', 'Personal development', 'Travel', 'Team environment'] },
  { k: 'q4_situation', t: 'What is your current situation?', opts: ['Working full-time', 'Working part-time', 'Studying', 'Looking for work'] },
  { k: 'q4_looking_for', t: 'How long have you been looking for work?', opts: ['Less than 1 month', '1–3 months', '3–6 months', '6+ months'], under: 'q4_situation', showIf: a => a.q4_situation === 'Looking for work' },
  { k: 'q5_start_date', t: 'What is your earliest start date?', type: 'date' },
  { k: 'q6_days', t: 'How many days a week do you want to work?', opts: ['4 days', '5 days', '6–7 days'] },
  { k: 'q7_commute', t: 'Can you commute to our office in Slough (next to the train station) every day?', opts: ['Yes', 'No'] },
  { k: 'q8_resilience', t: 'Tell us about a time you kept going when things got tough. What did you do?', type: 'area' },
  { k: 'q9_results_paid', t: 'Have you ever earned money based on results? (commission, tips, targets, selling anything)', opts: ['Yes', 'No'] },
  { k: 'q9_results_detail', t: 'What was it? One line is fine', type: 'text', optional: true, placeholder: 'e.g. Commission selling phones at Carphone Warehouse', under: 'q9_results_paid', showIf: a => a.q9_results_paid === 'Yes' },
  { k: 'q10_door', t: 'A door gets shut in your face. What\'s your first thought?', opts: ['A) "Next door."', 'B) "What did I do wrong?"', 'C) "Maybe this isn\'t for me."', 'D) "Annoying, but I\'ll keep going."'], stack: true },
  { k: 'q11_coach', t: 'Your coach tells you your pitch isn\'t working. You…', opts: ['A) Ask them to show me, then copy it', 'B) Keep doing it my way', 'C) Feel knocked back', 'D) Practise it until it lands'], stack: true },
  { k: 'q12_bdp_stage', t: 'Where do you want to be in 2 years?', type: 'bdp', opts: ['Stage 2 – Brand Ambassador', 'Stage 3–4 – Leadership', 'Stage 5–6 – Ownership (my own business)', 'Not sure yet'], stack: true },
  { k: 'q12_bdp_why', t: 'What would running your own business mean to you? (one line)', type: 'text', optional: true, under: 'q12_bdp_stage', showIf: a => !!a.q12_bdp_stage },
  { k: 'q13_unspent', t: 'Do you have any unspent criminal convictions?', opts: ['No', 'Yes'], help: 'You do not need to tell us about spent convictions. Only senior admin can see this answer.' },
  { k: 'q14_questions', t: 'Any questions for us?', type: 'area', optional: true },
];

const LADDER = [
  ['#F0A23A', 'Stage 1 · 6 Days Evaluation', 'learn the systems, first week'],
  ['#8CC152', 'Stage 2 · Brand Ambassador', 'pass COD 1, lead by example'],
  ['#3BAA5C', 'Stage 3 · Leadership', 'coach others, run sectors'],
  ['#3BB6B2', 'Stage 4 · Crew Leadership', 'develop leaders, travel'],
  ['#2D8FD5', 'Stage 5 · Assistant Ownership', 'learn to run the business'],
  ['#5AA05A', 'Stage 6 · Owner', 'open your own marketing company'],
];

// The form's look (questions and answer options above are unchanged: flags and pay rely on them).
const EVAL_EMOJI = { q0_presenter: '🎤', q0_presenter_other: '✍️', q1_excitement: '🔥', q2_stood_out: '👀', q3_reason: '🎯', q4_situation: '🧭', q4_looking_for: '🔎', q5_start_date: '📆',
  q6_days: '🗓️', q7_commute: '🚆', q8_resilience: '💪', q9_results_paid: '💷', q9_results_detail: '✍️', q10_door: '🚪', q11_coach: '🎤',
  q12_bdp_stage: '🪜', q12_bdp_why: '👑', q13_unspent: '🔒', q14_questions: '💬' };
const EVAL_SECTIONS = [
  ['⚡', 'The vibe', ['q0_presenter', 'q1_excitement', 'q2_stood_out', 'q3_reason']],
  ['📅', 'The practical stuff', ['q4_situation', 'q5_start_date', 'q6_days', 'q7_commute']],
  ['🧠', 'Your mindset', ['q8_resilience', 'q9_results_paid', 'q10_door', 'q11_coach']],
  ['🚀', 'Your future', ['q12_bdp_stage'], 'ladders'],
  ['🏁', 'Last bits', ['q13_unspent', 'q14_questions']],
];
/** Angad's Sales Skill Ladder slide: [level, name, time, earnings, while…, what you learn] */
const SALES_LADDER = [
  ['01', 'Beginner', '0–2 weeks', 'Building to £400 OTE p/week', '', ['Learn the basic pitch + campaign', 'Daily habits: knocks, chats, pitches', 'Be coachable, apply feedback fast']],
  ['02', 'Competency', '3–4 weeks', '£400 p/week', '', ['Handle blocks + objections', 'Create passion + empathy', 'Close with clarity']],
  ['03', 'Proficiency', '5–12 weeks', '£400–£500 p/week', '', ['Adapt to any area + household', 'Work territory strategically', 'Hit every quality KPI']],
  ['04', 'Advanced', '3–6 months', '£500–£600 p/week', 'whilst coaching', ['Coach + support new BAs', 'Diagnostic questions + active listening', 'Plan routes for max efficiency']],
  ['05', 'Expert', '6–12 months', '£600–£800 p/week', 'whilst coaching multiple people', ['Top 10% on quality (Super Green)', 'Develop others to proficiency', 'Shape campaign strategy']],
  ['06', 'Mastery', '12+ months', '£800–£1,000 p/week', 'whilst performance influencing a team', ['Inspire high-performing teams', 'Excellence through others', 'Build a high-performance culture']],
];
function excitementReact(v) {
  const n = Number(v);
  return !n ? 'Tap a number 👆' : n <= 3 ? '😴 Not feeling it yet' : n <= 5 ? '🤔 Curious' : n <= 7 ? '🙂 Into it' : n <= 9 ? '😍 Hyped' : '🔥 Can\'t wait!';
}
/** Shown on the evaluation form and again on the welcome page (congratulations link). */
function salesLadderHtml() {
  return '<div class="sl-wrap"><div class="sl-h">💷 The Sales Skill Ladder</div>' +
    '<p class="sl-sub">Beginner → Mastery, through practice and coaching</p><div class="sl-goal">🎯 Goal: £400+ OTE in 30 days</div>' +
    '<div class="sl">' + SALES_LADDER.map((l, i) => '<div class="slc' + (i === 5 ? ' top' : '') + '" style="--i:' + i + '"><div class="slc-meter">' + [0, 1, 2, 3, 4, 5].map(j => '<i' + (j <= i ? ' class="on"' : '') + '></i>').join('') + '</div><div class="slc-n">' + l[0] + '</div>' +
      '<div class="slc-name">' + h(l[1]) + '</div><div class="slc-time">' + h(l[2]) + '</div><div class="slc-money">' + h(l[3]) + '</div>' +
      (l[4] ? '<div class="slc-sub">' + h(l[4]) + '</div>' : '') + '<ul>' + l[5].map(b => '<li>' + h(b) + '</li>').join('') + '</ul></div>').join('') + '</div>' +
    '<div class="sl-swipe">Swipe to level up →</div>' +
    '<p class="sl-note">OTE = On Target Earnings. Illustrative timeframes, to be confirmed. Progress depends on practice and coaching.</p></div>';
}
function bdpHtml() {
  return '<div class="bdp"><div class="sl-h">🪜 Business Development Programme</div>' +
    '<p class="sl-sub">Start with no experience and progress all the way to running your own marketing company. We are actively looking for future business owners.</p>' +
    '<ol class="steps">' + LADDER.map((l, i) => '<li><b>' + (i + 1) + '</b><div><strong>' + h(l[1].split(' · ')[1] || l[1]) + '</strong><span>' + h(l[2]) + '</span></div></li>').join('') + '</ol></div>';
}
function renderEval(edit) {
  stopTimer(); scrollTop(); $app.dataset.screen = 'eval';
  const a = store.get('evaldraft_' + C.rec.id) || {};
  const byKey = {}; EVAL.forEach(q => { byKey[q.k] = q; });
  let num = 0;
  const input = q => {
    if (q.type === 'scale') return chips(q.k, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'], a[q.k]).replace('class="chips"', 'class="chips scale"') +
      '<div class="row between small muted"><span>Not really</span><span>Can\'t wait</span></div><div class="react" id="react">' + excitementReact(a[q.k]) + '</div>';
    if (q.type === 'text') return '<input type="text" name="' + q.k + '" maxlength="300" value="' + h(a[q.k] || '') + '" placeholder="' + h(q.placeholder || 'Type here…') + '">';
    if (q.type === 'area') return '<textarea name="' + q.k + '" maxlength="1000" placeholder="Type here…">' + h(a[q.k] || '') + '</textarea>';
    if (q.type === 'date') return '<input type="date" name="' + q.k + '" value="' + h(a[q.k] || '') + '">';
    if (q.type === 'presenter') {
      // First names (the full name if two share one), then "Someone else" / "Not sure"
      const ps = presenterOpts(), firsts = {};
      ps.forEach(p => { const f = p.name.split(' ')[0]; firsts[f] = (firsts[f] || 0) + 1; });
      return chips(q.k, ps.map(p => [p.id, firsts[p.name.split(' ')[0]] > 1 ? p.name : p.name.split(' ')[0]]).concat(['Someone else', 'Not sure']), a[q.k]);
    }
    return chips(q.k, q.opts, a[q.k], q.stack);
  };
  // A follow-up ("What was it?" after Yes) sits inside its question's card: one question, one number
  const follow = q => EVAL.filter(x => x.under === q.k && (!x.showIf || x.showIf(a))).map(x => '<div class="qwrap qsub" data-k="' + x.k + '">' +
    '<label class="q">' + h(x.t) + (x.optional ? ' <span class="opt">optional</span>' : ' <span class="req">*</span>') + '</label>' + input(x) + '</div>').join('');
  const qhtml = q => {
    if (q.under || (q.showIf && !q.showIf(a))) return '';
    num++;
    let w = '<div class="qwrap qcard" data-k="' + q.k + '"><div class="qhead"><span class="qn">' + (num < 10 ? '0' : '') + num + '</span><span class="qe">' + (EVAL_EMOJI[q.k] || '') + '</span></div>' +
      '<label class="q">' + h(q.t) + (q.optional ? ' <span class="opt">optional</span>' : ' <span class="req">*</span>') + '</label>';
    if (q.help) w += '<div class="help">' + h(q.help) + '</div>';
    return w + input(q) + follow(q) + '</div>';
  };
  const required = () => EVAL.filter(q => !q.optional && (!q.showIf || q.showIf(a)));
  const progress = () => {
    const r = required(), done = r.filter(q => String(a[q.k] || '').trim()).length, bar = document.getElementById('evbar');
    if (!bar) return;
    bar.style.width = Math.round(done / r.length * 100) + '%';
    document.getElementById('evcount').textContent = done === r.length ? 'All done. Hit submit 🚀' : done + ' of ' + r.length + ' answered';
    r.forEach(q => { const c = document.querySelector('.qwrap[data-k="' + q.k + '"]'); if (c && String(a[q.k] || '').trim()) c.classList.remove('miss'); });
  };
  const meter = () => { const v = Number(a.q1_excitement) || 0; document.querySelectorAll('.chips.scale .chip').forEach(c => c.classList.toggle('lit', Number(c.dataset.v) <= v)); };
  C.co = coOf(C.rec.company); setTheme(C.co, true);  // the progress bar sits on the dark stage, so a dark status bar
  const draw = () => {
    num = 0;
    $app.innerHTML = '<div class="evprog"><div class="evtrack"><i id="evbar"></i></div><span id="evcount"></span></div>' +
      '<div class="evhero">' + FX + heroLogos() + (edit
        ? '<h1>Change your answers, <span class="gname">' + h(C.rec.first_name) + '</span> ✏️</h1><p>Your answers are filled in. Change what you need, then save.</p>'
        : '<h1>Your evaluation, <span class="gname">' + h(C.rec.first_name) + '</span> 👋</h1><p>About 4 minutes. Your answers shape your next step with us, so make them count.</p>') +
      '<div class="evtags"><span>⏱ 4 min</span><span>🔒 Private</span><span>📲 Saves as you go</span></div></div>' +
      '<form id="f" class="evform" novalidate>' + EVAL_SECTIONS.map(sec => '<section class="evsec"><div class="evsec-h"><span>' + sec[0] + '</span>' + h(sec[1]) + '</div>' +
        (sec[3] === 'ladders' ? salesLadderHtml() + bdpHtml() : '') + sec[2].map(k => qhtml(byKey[k])).join('') + '</section>').join('') +
      '<div id="err"></div><button class="btn block evsubmit" id="go" type="submit">' + (edit ? 'Save my changes ✅' : 'Submit my evaluation 🚀') + '</button></form>';
    const f = document.getElementById('f');
    bindChips(f, (name, v) => {
      a[name] = v; store.set('evaldraft_' + C.rec.id, a);
      if (name === 'q1_excitement') { document.getElementById('react').textContent = excitementReact(v); meter(); }
      if (EVAL.some(x => x.under === name)) { const y = window.scrollY; draw(); window.scrollTo(0, y); return; }  // show / hide its follow-up
      progress();
    });
    f.addEventListener('input', e => { if (e.target.name) { a[e.target.name] = e.target.value; store.set('evaldraft_' + C.rec.id, a); progress(); } });
    progress(); meter();
    f.addEventListener('submit', e => {
      e.preventDefault();
      const err = document.getElementById('err');
      const missing = EVAL.filter(q => !q.optional && (!q.showIf || q.showIf(a)) && !String(a[q.k] || '').trim());
      if (missing.length) {
        showErr(err, 'Nearly there! ' + missing.length + ' to go. Missing: "' + missing[0].t + '"');
        missing.forEach(q => { const c = f.querySelector('.qwrap[data-k="' + q.k + '"]'); if (c) c.classList.add('miss'); });
        const w = f.querySelector('.qwrap[data-k="' + missing[0].k + '"]'); if (w) w.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      EVAL.forEach(q => { if (q.showIf && !q.showIf(a)) delete a[q.k]; });  // e.g. typed a detail, then changed to "No"
      const id = C.rec.id;
      store.set('evaldraft_' + id, a);  // stays until Google has it
      C.rec.evalDone = true; store.set('cand', C.rec);
      renderDone(edit ? 'updated' : 'new', true);
      sendSoon('eval_' + id, 'submitEval', { id: id, resume: C.rec.resume, answers: a, edit: !!edit }, r => {
        if (r.status === 'already' && $app.dataset.screen === 'done') renderDone('already', false);
      }, ex => {
        if (C.rec && C.rec.id === id) { C.rec.evalDone = false; store.set('cand', C.rec); }
        const card = $app.dataset.screen === 'done' && $app.querySelector('.c-done');
        if (!card) return;
        card.insertAdjacentHTML('afterbegin', '<div class="err">Your answers didn\'t send: ' + h(ex.message) + '</div><button class="btn block" id="evretry">Try again (your answers are saved)</button>');
        document.getElementById('evretry').onclick = () => renderEval(edit);
      });
    });
  };
  draw();
  // A phone that didn't check in here has no presenter names yet: fetch them, then add the question (answers and scroll kept)
  if (!presenterOpts().length) callRetry('publicConfig', {}, null, 2).then(cfg => {
    store.set('cfg', cfg); C.cfg = Object.assign(C.cfg || {}, cfg);
    if (presenterOpts().length && $app.dataset.screen === 'eval' && document.getElementById('f')) { const y = window.scrollY; draw(); window.scrollTo(0, y); }
  }).catch(() => {});
}

/** mode: 'new' (just sent) · 'already' (sent before: one evaluation per person per day) · 'updated' (answers changed).
 *  canEdit: same day and the booker hasn't logged the call yet → they can fix a mistake. */
function renderDone(mode, canEdit) {
  stopTimer(); scrollTop(); brandTheme(C.rec && C.rec.company); $app.dataset.screen = 'done'; $app.dataset.donemode = mode;
  const first = C.rec && C.rec.first_name ? ', <span class="gname">' + h(C.rec.first_name) + '</span>' : '';
  const top = mode === 'already' ? ['Evaluation', 'Already done' + first, '<p>You\'ve already sent your evaluation today. No need to do it again.</p>']
    : mode === 'updated' ? ['Evaluation', 'Updated' + first + '!', '<p>Your changes have been saved.</p>'] : ['Evaluation sent 🙌', 'Thank you' + first + '!', '<p>Your evaluation is in 🚀</p>'];
  $app.innerHTML = '<div class="c-hero">' + FX + heroLogos() + '<span class="label">' + top[0] + '</span><h1>' + top[1] + '</h1></div>' +
    '<div class="card c-done">' + tickSvg() + top[2] + '<div class="evsec-h c-next"><span>📲</span>What happens next</div>' +
    '<p>Our team will contact you about your next steps by close of business on Friday 6PM at the latest 📲</p>' +
    '<p class="muted">Keep your phone close and check WhatsApp.</p>' +
    (C.co ? magCard(C.co) : magCard('LINK') + magCard('JUSS')) +
    (canEdit && C.rec ? '<div id="err"></div><button class="btn ghost block" id="edit" style="margin-top:14px">✏️ Made a mistake? Change my answers</button>' : '') +
    (mode === 'already' ? '<button class="btn ghost sm" id="notme" style="margin-top:10px">Not you? ' + (BOOT.mode === 'eval' ? 'Enter your number again' : 'Check someone else in') + '</button>' : '') + '</div>';
  if (mode === 'new') burst();
  warm(Object.keys(MAGAZINES).map(k => MAGAZINES[k].url));
  const ed = document.getElementById('edit');
  if (ed) ed.onclick = () => {
    if (C.rec && store.get('evaldraft_' + C.rec.id)) return renderEval(true);  // still on the phone: no need to ask Google
    busy(ed, true, 'Opening your answers…');
    callRetry('myEval', { id: C.rec.id, resume: C.rec.resume }).then(r => { store.set('evaldraft_' + C.rec.id, r.answers); renderEval(true); })
      .catch(ex => { busy(ed, false); showErr(document.getElementById('err'), ex.message); });
  };
  const nm = document.getElementById('notme');
  if (nm) nm.onclick = () => { store.del('cand'); C.rec = null; if (BOOT.mode === 'eval') renderFind(); else loadCheckin(''); };
}

// ═════════════════════════ WELCOME PAGE (link in the WhatsApp) ═════════════════════════
const WEEK1 = {
  LINK: [
    ['🗓️', 'Monday', 'Induction Day', '1:30pm – 6:00pm', 'Meet the team and learn more about the industry'],
    ['🏢', 'Tuesday', 'Sales Coaching', '1:00pm – 6:00pm', 'Deep dive into office-based sales coaching'],
    ['👣', 'Wednesday', 'Practical Learning Day', '10:00am – 8:30pm', 'Meet your 1-on-1 coach & mentor and shadow them'],
    ['💰', 'Thursday onwards', 'Sales Days', '10:30am – 8:30pm', '1st day on badge! Your coach is side by side with you. Apply what you\'ve learnt and bag your incentives'],
  ],
  JUSS: [
    ['🗓️', 'Monday', 'Induction Day', '1:30pm – 6:00pm', 'Meet the team and learn more about the industry'],
    ['🏢', 'Tuesday', 'Sales Coaching', '1:00pm – 6:00pm', 'Deep dive into in-house sales coaching'],
    ['👣', 'Wednesday', 'Practical Learning Day', '10:00am – 8:30pm', 'Meet your 1-on-1 coach & mentor and shadow them'],
    ['💰', 'Thursday onwards', 'Sales Days', '10:30am – 8:30pm', '1st day on badge! Your coach is side by side with you. Apply what you\'ve learnt and bag your incentives'],
  ],
};
// The poster's "Week 1 guide", folded into the game plan as tags under the day each one belongs to, so the page shows it
// once and keeps the game plan's look (Angad, 20 Oct: "merge the poster into that so it's not a repeat"). The poster's
// other parts are on the page already: the schedule is the game plan, the address and the Pre-Coaching Module have
// their own boxes.
const WEEK1_TAGS = [['Industry & product knowledge', 'Self-employment fundamentals & earnings'],
  ['Extensive product training', 'Master sales techniques'], [], ['Earn & grow']];
// Each company's office + its own Google Maps listing (share links from Angad).
const OFFICES = {
  LINK: { address: '2nd Floor East, Automotive House, Grays Place, Slough SL2 5AF', maps: 'https://maps.app.goo.gl/f4pkh222EHHTyQSM9' },
  JUSS: { address: '2nd Floor East, Automotive House, Grays Place, Slough SL2 5AF', maps: 'https://maps.app.goo.gl/zeP4MjS2hMJzB9V9A' },
};
// Only the recruitment team send the thank-you WhatsApp (THANKS_TEAM in Code.gs). Jess looks after LINK appointments and Rubal JUSS
// (their list + 12:00 reminder), but either can send any of them, LINK or JUSS, signed with their own name.
// This default is for Google code that predates THANKS_TEAM.
const THANKS_DEFAULT = { LINK: { name: 'Jess Grace', email: 'jess@linkmarketing.org.uk' }, JUSS: { name: 'Rubal Oshan', email: 'rubal@jussmarketing.co.uk' } };
function thanksTeam() { return (S.me && S.me.thanksTeam) || THANKS_DEFAULT; }
function thanksName(co) { return thanksTeam()[co].name || THANKS_DEFAULT[co].name; }
/** No confirmed booker yet = LINK, like the message itself. */
function thanksCo(c) { return c.company === 'JUSS' ? 'JUSS' : 'LINK'; }
/** The companies whose thank-yous this person sends: ['LINK'] for Jess, ['JUSS'] for Rubal, [] for everyone else. */
function myThanks() {
  const t = thanksTeam(), me = S.me && S.me.user;
  return me ? Object.keys(t).filter(co => (t[co].id && t[co].id === me.id) || String(t[co].email).toLowerCase() === String(me.email).toLowerCase()) : [];
}
/** Their own company's appointment (Jess: LINK, Rubal: JUSS). */
function signsThanks(c) { return myThanks().indexOf(thanksCo(c)) >= 0; }
/** The recruitment team (Jess, Rubal, Fiza): RECRUIT_TEAM in Code.gs. Older Google code doesn't send it: then Jess + Rubal. */
function recruitTeam() { return (S.me && S.me.recruitTeam) || null; }
/** On the recruitment team: can send any thank-you, for LINK or JUSS. */
function canThank() {
  const t = recruitTeam(), me = S.me && S.me.user;
  return t ? !!me && t.some(x => x.id === me.id) : myThanks().length > 0;
}
/** The appointments in "your" list: Jess LINK, Rubal JUSS; Fiza (both companies) all of them. */
function mineToThank(c) { return myThanks().length ? signsThanks(c) : canThank(); }
/** The company they join (their messages, welcome page and welcome email): their placement's, else their booking's, else their booker's. */
function brandCo(c) { return c.brand === 'JUSS' || c.brand === 'LINK' ? c.brand : (c.company === 'JUSS' ? 'JUSS' : 'LINK'); }
/** The recruitment team choose LINK or JUSS before sending (needs the new Google code, which knows who's on the team). */
function canPickBrand() { return !!recruitTeam() && canThank(); }
/** Their welcome page, in the colours of the company the messages come from. */
/** The link carries the Day 1 date on screen now: change the date and send straight away, before Google has sent back
 *  the new link, and it still says the new date (16 Oct: Keira's said Mon 19 Oct in a "Mon 2nd November" message). */
function welcomeLink(c) {
  if (!c.welcome_url) return '';
  const u = String(c.welcome_url).replace(/welcome-(link|juss)\.html/, 'welcome-' + brandCo(c).toLowerCase() + '.html');
  return /^\d{4}-\d{2}-\d{2}$/.test(c.academy_date || '') ? u.replace(/([?&]d=)\d{4}-\d{2}-\d{2}/, '$1' + c.academy_date) : u;
}
/** One company's version of the thank-you / Day 1 details (the recruitment team's LINK and JUSS buttons). */
function brandUrl(c, kind, via, co) {
  const x = Object.assign({}, c, { brand: co }), text = { thanks: msgThanks, offer: msgAcademy, noanswer: msgNoAnswer, thinking: msgThinking }[kind](x);
  return via === 'sms' ? smsUrl(c.mobile, text) : via === 'email' ? mailUrl(c.email, MSG_SUBJECT[kind](x), text) : waUrl(c.mobile, text);
}
/** How the team's buttons send to this person: WhatsApp, or text once they're known not to be on it. "📱 Text" / "✉️ Email" switch it. */
function chanOf(c) { return (S.chan || {})[c.id] || (c.no_whatsapp ? 'sms' : 'whatsapp'); }
const CHAN_LABEL = { whatsapp: '💬 WhatsApp', sms: '📱 Text', email: '✉️ Email' };
/** Jess / Rubal / Fiza work for both companies: two buttons. The company they join comes first, in its colours; the other one is
 *  plain, and a tap on it sends just that one message as the other company (Angad, 29 Oct: Jess's LINK tap on Aatif's thank-you
 *  made him "Joining LINK" for everything after, though Nathan, his booker, is JUSS). */
const BRAND_KINDS = ['thanks', 'offer', 'noanswer', 'thinking'];
function coPair(c) { const k = brandCo(c); return [k, k === 'JUSS' ? 'LINK' : 'JUSS']; }
const coAlt = (c, co) => co === brandCo(c) ? '' : ' alt';
const coTitle = (c, co) => co === brandCo(c) ? '' : ' title="Just this message as ' + co + '. ' + h(c.first_name || '') + ' still joins ' + brandCo(c) + '."';
function brandSend(c, kind) {
  const via = chanOf(c), what = { thanks: 'Thank-you' + (c.non_qual ? ' (non-qualifier)' : ''), offer: 'Day 1 details', noanswer: '"We tried calling you"', thinking: '"Speak soon" + call-back time' }[kind];
  const lead = via === 'sms' ? '📱 ' : via === 'email' ? '✉️ ' : { thanks: '💬 ', offer: '🎉 ', noanswer: '📞 ', thinking: '🔁 ' }[kind];
  const other = ['whatsapp', 'sms', 'email'].filter(v => v !== via && (v !== 'email' || c.email));
  return '<div class="cosend">' + coPair(c).map(co => '<a class="cobig ' + co + coAlt(c, co) + '"' + coTitle(c, co) + ' target="_blank" rel="noopener" data-kind="' + kind + '" data-via="' + via + '" data-co="' + co + '" href="' + h(brandUrl(c, kind, via, co)) + '">' +
      '<small>' + (coAlt(c, co) ? 'Just this one as' : lead + what + (via === 'sms' ? ' by text' : via === 'email' ? ' by email' : '')) + '</small><b>' + co + '</b></a>').join('') + '</div>' +
    '<div class="altsend"><span>' + (via === 'whatsapp' ? 'Not on WhatsApp?' : via === 'sms' ? '📵 Not on WhatsApp' : 'Or') + '</span>' +
      other.map(v => '<button type="button" data-chan="' + v + '">' + CHAN_LABEL[v] + '</button>').join('') + '</div>' + (via === 'whatsapp' ? deskPasteNote() : '');
}
/** A tap on the other company's button: that one message only, nothing saved. They still join their own company (changed only by
 *  their FR | HF placement on Day 1, or their booker). */
function oneOff(c, co) {
  if (c && co && brandCo(c) !== co) toast('Sent as ' + co + ' this once · ' + (c.first_name || String(c.full_name || '').split(' ')[0]) + ' still joins ' + brandCo(c));
}
/** The name at the bottom: whichever of Jess / Rubal is sending it (everyone else only sees who will). */
function thanksSigner(c) { return canThank() ? S.me.user.name : thanksName(thanksCo(c)); }
// Each company's digital magazine: in the thank-you WhatsApp and on the thank-you screen after the evaluation.
// The JUSS one is named 2027 since 30 Dec 2026 (Angad, the day its own cover and titles were renamed on jussmarketing.co.uk:
// "Can you rename the magazine as 2027?", then "Yes, both" for here and Linktree). LINK's is still 2026. Each has its own
// year for the little cover (`year`): it was one "2026" for both.
const MAGAZINES = {
  LINK: { title: 'LINK Organisation Magazine 2026', year: '2026', url: 'https://www.linkmarketing.org.uk/magazine/' },
  JUSS: { title: 'JUSS Marketing Organisation Magazine 2027', year: '2027', url: 'https://jussmarketing.co.uk/magazine/' },
};
function magCard(co) {
  const m = MAGAZINES[co];
  return '<a class="mag mag-' + co + '" href="' + h(m.url) + '" target="_blank" rel="noopener" data-mag="' + co + '">' +
    '<div class="mag-cover"><img src="' + LOGOS[co] + '" alt=""><span>Organisation<br>Magazine</span><b>' + h(m.year) + '</b></div>' +
    '<div class="mag-txt"><span class="label">While you wait</span><b>' + h(m.title) + '</b><span class="mag-go">Flick through it 📖</span></div></a>';
}
// Their company's playbook, in the Day 1 details (Angad, 27 Oct); the same as Code.gs CONFIG.<co>.playbook. New starters make their own
// login there ("New BA – set up profile"): nobody hands them one
const PLAYBOOKS = { LINK: ['Link Org Playbook', 'https://link-fr-playbook.vercel.app/'], JUSS: ['JUSS Playbook', 'https://juss-playbook.vercel.app/'] };
const PRE_COACHING = { LINK: 'https://forms.office.com/pages/responsepage.aspx?id=QT4blMNFxEuaVSUMKK6uNT5ZuU1A_UdDsSk-r6KY6olUQ0JEWFU0NDU1MEI5REZZRzY3WEc1SEVaTC4u&route=shorturl' };

function startWelcome() {
  const q = new URLSearchParams(location.search), key = 'wl_' + BOOT.k;
  const pageCo = document.documentElement.classList.contains('t-JUSS') ? 'JUSS' : 'LINK';
  // The link carries the first name + Day 1 date, so the page needs nothing from Google to appear
  const quick = store.get(key) || (q.get('n') && /^\d{4}-\d{2}-\d{2}$/.test(q.get('d') || '')
    ? { first_name: q.get('n').slice(0, 40), academy_date: q.get('d'), company: pageCo, confirmed_at: '' } : null);
  if (quick) { quick.today = londonToday(); renderWelcome(quick); }
  resendPending();
  const confirming = !!sendq()['confirm_' + BOOT.k];
  callRetry('welcomeInfo', { t: BOOT.k }, null, 3).then(w => {
    if (confirming && !w.confirmed_at) w.confirmed_at = londonNow();
    store.set(key, w);
    if (!quick || quick.first_name !== w.first_name || quick.academy_date !== w.academy_date || coOf(quick.company) !== coOf(w.company)) renderWelcome(w, !!quick);
    else if (!!quick.confirmed_at !== !!w.confirmed_at && C.wlCta) C.wlCta(!!w.confirmed_at);
  }).catch(e => { if (!quick) $app.innerHTML = logos(56) + '<div class="card center"><div class="big-emoji">🔗</div><p>' + h(e.message) + '</p></div>'; });
}

function renderWelcome(w, keepScroll) {
  if (!keepScroll) scrollTop();
  const co = w.company === 'JUSS' ? 'JUSS' : 'LINK';
  brandTheme(co);
  const brand = co + ' Marketing';
  const office = OFFICES[co];
  w.address = office.address;
  const days = Math.round((D(w.academy_date) - D(w.today)) / 86400000);
  const when = days > 1 ? 'Day 1 is in ' + days + ' days' : days === 1 ? 'Day 1 is TOMORROW 👀' : days === 0 ? 'Day 1 is TODAY 🔥' : 'Day 1 was ' + fmt(w.academy_date);
  const mon = D(w.academy_date).getUTCDay() === 1;
  const ymd = w.academy_date.replace(/-/g, '');
  const title = 'BA Academy Day 1 – ' + brand;
  const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) +
    '&dates=' + ymd + 'T133000/' + ymd + 'T180000&ctz=Europe/London&location=' + encodeURIComponent(w.address) +
    '&details=' + encodeURIComponent('Induction Day 1:30pm – 6:00pm. Bring photo ID + your right-to-work share code.');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LINK x JUSS//Recruitment//EN', 'BEGIN:VEVENT', 'UID:' + BOOT.k + '@recruit',
    'DTSTAMP:' + ymd + 'T090000', 'DTSTART:' + ymd + 'T133000', 'DTEND:' + ymd + 'T180000', 'SUMMARY:' + title,
    'LOCATION:' + w.address.replace(/,/g, '\\,'), 'DESCRIPTION:Bring photo ID + your right-to-work share code.', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const steps = WEEK1[co].map((r, i) => '<div class="wk"><div class="wk-ic">' + r[0] + '</div><div class="wk-b"><span class="wk-d">' + h(mon ? r[1] : 'Day ' + (i + 1) + (i === 3 ? ' onwards' : '')) +
    '</span><div class="wk-n">' + h(r[2]) + '</div><div class="wk-t">⏰ ' + h(r[3]) + '</div><div class="wk-x">' + h(r[4]) + '</div>' +
    (WEEK1_TAGS[i].length ? '<div class="wk-g">' + WEEK1_TAGS[i].map(g => '<span>' + h(g) + '</span>').join('') + '</div>' : '') + '</div></div>').join('');
  const sec = (icon, title) => '<section class="evsec"><div class="evsec-h"><span>' + icon + '</span>' + title + '</div>';

  $app.innerHTML = '<div class="wl wl-' + co + '">' +
    '<div class="wl-hero">' + FX + '<img class="wl-logo" src="' + LOGOS[co] + '" alt="' + h(brand) + '">' +
    '<h1>You\'re in, <span class="gname">' + h(w.first_name) + '</span> 🎉</h1><p>Welcome to the <b>' + h(brand) + ' BA Academy</b></p>' +
    '<span class="wl-pill">' + h(when) + '</span></div>' +

    sec('📅', 'Day 1 · Induction') + '<div class="qcard"><div class="wl-date">' + h(fmtLong(w.academy_date)) + '</div>' +
    '<div class="wl-time">⏰ 1:30pm – 6:00pm</div><p>📍 ' + h(w.address) + '<br><span class="muted small">2 mins from Slough station</span></p>' +
    '<div class="row"><a class="btn sm" href="' + h(office.maps) + '" target="_blank" rel="noopener">🗺️ Google Maps</a>' +
    '<a class="btn ghost sm" href="' + h(gcal) + '" target="_blank" rel="noopener">📅 Google Calendar</a>' +
    '<a class="btn ghost sm" id="ics" href="#" download="ba-academy-day1.ics">🍏 Apple / Outlook</a></div></div></section>' +

    (PRE_COACHING[co] ? sec('⚡', 'Before Day 1') + '<div class="qcard wl-alert">Complete your <b>Pre-Coaching Module</b> before Day 1.' +
      '<a class="btn block evsubmit" href="' + h(PRE_COACHING[co]) + '" target="_blank" rel="noopener">📝 Open the Pre-Coaching Module</a></div></section>' : '') +
    sec('🎒', 'Bring with you') + '<div class="wl-bring"><div><span>🪪</span>Photo ID</div><div><span>🔑</span>Your right-to-work share code</div></div></section>' +

    sec('🗓️', 'Your Week 1 game plan') + '<div class="qcard wl-week"><div class="wl-steps">' + steps + '</div></div></section>' +

    sec('🚀', 'Where this can take you') + salesLadderHtml() + bdpHtml() + '</section>' +

    '<p class="center muted small" style="margin:18px 0 110px">Questions? Just reply to the WhatsApp message 💬</p>' +
    '<div class="wl-cta" id="cta"></div></div>';

  const icsA = document.getElementById('ics');
  icsA.onclick = e => {
    e.preventDefault();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'ba-academy-day1.ics';
    document.body.appendChild(a); a.click(); a.remove();
  };
  const cta = document.getElementById('cta');
  const drawCta = (confirmed) => {
    cta.innerHTML = confirmed
      ? '<div class="wl-done">✅ You\'re locked in. See you ' + h(mon ? 'Monday' : fmt(w.academy_date)) + '! 🔥</div>'
      : '<button class="btn block evsubmit wl-btn" id="conf">🔒 Confirm I\'m coming</button>';
    const b = document.getElementById('conf');
    // Locked in the moment they tap; it reaches Google in the background (and keeps trying with no signal)
    if (b) b.onclick = () => {
      const key = 'wl_' + BOOT.k, saved = store.get(key) || w;
      saved.confirmed_at = londonNow(); store.set(key, saved);
      drawCta(true); burst();
      sendSoon('confirm_' + BOOT.k, 'confirmAcademy', { t: BOOT.k }, null, ex => {
        const x = store.get(key); if (x) { x.confirmed_at = ''; store.set(key, x); }
        drawCta(false); toast('Couldn\'t confirm: ' + ex.message);
      });
    };
  };
  C.wlCta = drawCta;
  drawCta(!!w.confirmed_at);
  warm([office.maps, 'https://www.google.com/maps', gcal, PRE_COACHING[co]]);
}

// ───── "You're booked in" (booked.html?t=…, the link in the booking confirmation): the day, where, and 🔒 Confirm I'm coming ─────
function startBooked() {
  const q = new URLSearchParams(location.search), key = 'bk_' + BOOT.k;
  // The link carries the first name + day, so the page needs nothing from the server to appear
  const quick = store.get(key) || (q.get('n') && /^\d{4}-\d{2}-\d{2}$/.test(q.get('d') || '')
    ? { first_name: q.get('n').slice(0, 40), slot_date: q.get('d'), slot_time: '10:00', company: 'JUSS', confirmed_at: '' } : null);
  if (quick) { quick.today = londonToday(); renderBooked(quick); }
  resendPending();
  const confirming = !!sendq()['bkconfirm_' + BOOT.k];
  callRetry('bookingInfo', { t: BOOT.k }, null, 3).then(w => {
    if (confirming && !w.confirmed_at) w.confirmed_at = londonNow();
    store.set(key, w);
    if (!quick || quick.first_name !== w.first_name || quick.slot_date !== w.slot_date || !!quick.booker !== !!w.booker) renderBooked(w, !!quick);
    else if (!!quick.confirmed_at !== !!w.confirmed_at && C.bkCta) C.bkCta(!!w.confirmed_at);
    else if (!!quick.over !== !!w.over) renderBooked(w, true);
  }).catch(e => {
    // The server's answer (cancelled, or rebooked for another day), not a lost signal: that's what the page says now, in place of
    // "You're booked in" for the old day (11 Nov), and this phone's copy of the old booking goes
    // (only those two answers: a server hiccup leaves the page they already have alone)
    const gone = !e.retry && /link has expired|been rebooked/.test(e.message);
    if (gone) store.del(key);
    // A BA's link (…/i/<code>): never the company logos, expired or not
    if (!quick || gone) $app.innerHTML = (/\/i\/[a-z0-9]{6,12}\/?$/.test(location.pathname) ? '' : logos(56)) + '<div class="card center"><div class="big-emoji">🔗</div><p>' + h(e.message) + '</p></div>';
  });
}
function renderBooked(w, keepScroll) {
  if (!keepScroll) scrollTop();
  // A BA's (17 Dec): the Indeed account they applied to is the only name on it (no company logo), and they come in at 9:45
  // (Angad: "should not carry any JUSS Marketing or Link Marketing logos or name"): no logo, the app's neutral colours; Maps is their company's pin
  const co = w.company === 'LINK' ? 'LINK' : 'JUSS', ba = !!w.ba, brand = ba ? w.account || '' : co + ' Marketing', time = (ba && w.arrive) || w.slot_time || '10:00';
  const office = OFFICES[co];
  brandTheme(ba ? '' : co);
  const days = Math.round((D(w.slot_date) - D(w.today || londonToday())) / 86400000);
  const when = days > 1 ? 'In ' + days + ' days' : days === 1 ? 'TOMORROW 👀' : days === 0 ? 'TODAY 🔥' : fmt(w.slot_date);
  const see = days === 0 ? 'today' : days === 1 ? 'tomorrow' : DAYS_LONG[D(w.slot_date).getUTCDay()];
  // In their calendar for 90 minutes, the long end of "approximately 60–90 minutes"
  const end = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + 90, pad = n => String(n).padStart(2, '0');
  const ymd = w.slot_date.replace(/-/g, ''), t0 = time.replace(':', '') + '00', t1 = pad(Math.floor(end / 60)) + pad(end % 60) + '00';
  const evTitle = ba ? 'Interview' + (brand ? ' – ' + brand : '') : 'Meet the team – ' + brand;
  const evDesc = 'Office wear / smart casual. No documents needed.' + (ba ? '' : ' Arrive 10 minutes early.');
  const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(evTitle) +
    '&dates=' + ymd + 'T' + t0 + '/' + ymd + 'T' + t1 + '&ctz=Europe/London&location=' + encodeURIComponent(office.address) +
    '&details=' + encodeURIComponent(evDesc);
  // Apple / Outlook download too, as the BA Academy page has (Angad, 31 Dec 2026: "so it drops into any phone's calendar like my bank")
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//LINK x JUSS//Recruitment//EN', 'BEGIN:VEVENT', 'UID:' + BOOT.k + '@recruit',
    'DTSTAMP:' + ymd + 'T000000', 'DTSTART:' + ymd + 'T' + t0, 'DTEND:' + ymd + 'T' + t1, 'SUMMARY:' + evTitle,
    'LOCATION:' + office.address.replace(/,/g, '\\,'), 'DESCRIPTION:' + evDesc, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const sec = (icon, title) => '<section class="evsec"><div class="evsec-h"><span>' + icon + '</span>' + title + '</div>';
  $app.innerHTML = '<div class="wl wl-' + (ba ? 'BA' : co) + '">' +
    '<div class="wl-hero">' + FX + (ba ? '' : '<img class="wl-logo" src="' + LOGOS[co] + '" alt="' + h(brand) + '">') +
    '<h1>You\'re booked in, <span class="gname">' + h(w.first_name) + '</span> 🎉</h1><p>' + (ba ? 'For your <b>interview</b>' + (brand ? ' with <b>' + h(brand) + '</b>' : '') : 'To <b>meet the team</b> at <b>' + h(brand) + '</b>') + '</p>' +
    '<span class="wl-pill">' + h(when) + '</span></div>' +
    sec('📅', 'When and where') + '<div class="qcard"><div class="wl-date">' + h(fmtLong(w.slot_date)) + '</div>' +
    '<div class="wl-time">⏰ ' + (ba ? 'Please come in for ' : '') + h(fmt12(time)) + ' · approximately 60–90 minutes</div><p>📍 ' + h(office.address) + '<br><span class="muted small">2 mins from Slough station · exit from platform 5</span></p>' +
    '<div class="row"><a class="btn sm" href="' + h(office.maps) + '" target="_blank" rel="noopener">🗺️ Google Maps</a>' +
    '<a class="btn ghost sm" href="' + h(gcal) + '" target="_blank" rel="noopener">📅 Google Calendar</a>' +
    '<a class="btn ghost sm" id="ics" href="#" download="appointment.ics">🍏 Apple / Outlook</a></div></div></section>' +
    sec('✅', 'Good to know') + '<div class="wl-bring"><div><span>👔</span>Office wear / smart casual</div><div><span>📄</span>No documents needed yet</div>' +
    '<div><span>🚗</span>Parking right outside the main entrance</div>' + (ba ? '' : '<div><span>⏰</span>Arrive 10 minutes early</div>') + '</div></section>' +
    '<p class="center muted small" style="margin:18px 0 110px">Questions? Just reply to the message' + (w.booker ? ' from ' + h(w.booker) : '') + ' 💬</p>' +
    '<div class="wl-cta" id="cta"></div></div>';
  const icsA = document.getElementById('ics');
  if (icsA) icsA.onclick = e => {
    e.preventDefault();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' })); a.download = 'appointment.ics';
    document.body.appendChild(a); a.click(); a.remove();
  };
  const cta = document.getElementById('cta');
  // The day has been and gone (and they didn't come): nothing to confirm, and never "locked in" for a day that's passed
  const gone = !w.came && (days < 0 || !!w.over);
  const drawCta = confirmed => {
    cta.innerHTML = gone ? '<div class="wl-done">📅 ' + h(fmtLong(w.slot_date)) + ' has been and gone. Reply to the message' + (w.booker ? ' from ' + h(w.booker) : '') + ' and we\'ll book you another day.</div>'
      : confirmed
      ? '<div class="wl-done">✅ You\'re locked in. See you ' + h(see) + ' at ' + h(fmt12(time)) + '! 🔥</div>'
      : '<button class="btn block evsubmit wl-btn" id="conf">🔒 Confirm I\'m coming</button>';
    const b = document.getElementById('conf');
    // Locked in the moment they tap; it reaches the server in the background (and keeps trying with no signal)
    if (b) b.onclick = () => {
      const key = 'bk_' + BOOT.k, saved = store.get(key) || w;
      saved.confirmed_at = londonNow(); store.set(key, saved);
      drawCta(true); burst();
      sendSoon('bkconfirm_' + BOOT.k, 'confirmBooking', { t: BOOT.k }, null, ex => {
        const x = store.get(key); if (x) { x.confirmed_at = ''; store.set(key, x); }
        drawCta(false); toast('Couldn\'t confirm: ' + ex.message);
      });
    };
  };
  C.bkCta = drawCta;
  drawCta(!!w.confirmed_at);
  warm([office.maps, 'https://www.google.com/maps', gcal]);
}

function burst() {
  const em = ['🎉', '🔥', '🧡', C.co === 'LINK' ? '🖤' : '💙', '✨', '🙌'];
  for (let i = 0; i < 28; i++) {
    const sp = document.createElement('span');
    sp.className = 'confetti'; sp.textContent = em[i % em.length];
    sp.style.left = Math.random() * 100 + 'vw'; sp.style.animationDelay = (Math.random() * 0.6) + 's';
    document.body.appendChild(sp); setTimeout(() => sp.remove(), 2600);
  }
}

// ═════════════════════════ STAFF ═════════════════════════
// Speed: the week's data comes down in ONE request, is kept on the phone, and refreshes quietly
// in the background. Tabs and candidate pages render instantly from that copy.
function roles() { return (S.me && S.me.user.roles) || []; }
function isAdmin() { return roles().indexOf('admin') >= 0; }
function isPresenter() { return isAdmin() || roles().indexOf('presenter') >= 0; }
function isBooker() { return roles().indexOf('booker') >= 0; }

Object.assign(S, { data: {}, inflight: {}, view: '', params: {}, viewId: 0, booted: false, syncing: 0 });
const STALE_MS = 20000, POLL_MS = 30000, LIST_STALE_MS = 300000, D1_POLL_MS = 8000;

// ───── A busy room (20 people checking in): never rebuild a page under someone's finger, or over taps they haven't saved ─────
const FINGER = { down: false, up: 0 };
document.addEventListener('touchstart', () => { FINGER.down = true; }, { passive: true, capture: true });
['touchend', 'touchcancel'].forEach(t => document.addEventListener(t, () => { FINGER.down = false; FINGER.up = Date.now(); }, { passive: true, capture: true }));
function calm() { return !isTyping() && !FINGER.down && Date.now() - FINGER.up > 400; }
/** A background redraw waits until the screen is calm (nobody typing, no finger on it). The latest one of each kind wins. */
const CALM = {};
function whenCalm(key, fn) {
  const waiting = !!CALM[key]; CALM[key] = fn;
  if (waiting) return;
  const go = () => { if (!calm()) return setTimeout(go, 250); const f = CALM[key]; delete CALM[key]; f(); };
  go();
}
// Taps on a candidate's page that aren't saved yet (Green, stars, tags, notes, an outcome): background refreshes leave the page alone
document.addEventListener('input', e => { if (S.view === 'cand' && e.target.closest('#page')) S.candDirty = S.params.id; }, true);
document.addEventListener('click', e => { if (S.view === 'cand' && e.target.closest('#page .chip, #page .rag button, #page .stars button')) S.candDirty = S.params.id; }, true);

function weekEndingOf(ymd) { const w = D(ymd).getUTCDay(); return addDays(ymd, w === 0 ? 0 : 7 - w); }
/** The copy on the phone (opens the app instantly next time): written once things settle, not on every tap. */
function saveCache() { clearTimeout(saveCache._t); saveCache._t = setTimeout(saveCacheNow, 800); }
window.addEventListener('pagehide', () => saveCacheNow());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && saveCache._t) saveCacheNow(); });
function saveCacheNow() {
  clearTimeout(saveCache._t); saveCache._t = 0;
  if (!S.me) return;
  const keep = {};
  Object.keys(S.data).sort().slice(-3).forEach(k => { keep[k] = S.data[k]; });
  const base = { me: S.me, data: keep, users: S.users };
  // Phone storage full? Keep the essentials rather than lose the whole cache.
  try { localStorage.setItem('lr_cache', JSON.stringify(Object.assign({ chase: S.chase || null, academy: S.academy || null, bookings: S.bookings || null, applicants: S.applicants || null }, base))); } catch (e) { store.set('cache', base); }
}
function setSync(d) {
  S.syncing = Math.max(0, S.syncing + d);
  const el = document.getElementById('sync'); if (el) el.classList.toggle('on', S.syncing > 0);
}
function fetchWeek(we, extra) {
  if (S.inflight[we] && !extra) return S.inflight[we];
  setSync(1);
  const req = Object.assign({ weekEnding: we, ba: 1 }, extra || {});  // ba: this version knows a BA's own bookings (the booking team are only sent them then)
  const p = call('bundle', req).catch(e => {
    if (!/Unknown action/.test(e.message)) throw e;
    // Google code not updated yet: build the same bundle from the older requests (slower, still works).
    return Promise.all([req.withMe ? call('me') : null, call('listWeek', { weekEnding: we }), call('payReport', { weekEnding: we })]).then(r => {
      const b = { weekEnding: r[1].weekEnding, items: r[1].items, pay: r[2] };
      if (r[0]) b.me = r[0];
      return (req.withUsers && b.me && b.me.user.roles.indexOf('admin') >= 0 ? call('listUsers').then(u => { b.users = u.users; return b; }) : b);
    });
  }).then(b => {
    const pend = pendingIds();
    if (pend.length) b.items = b.items.map(x => pend.indexOf(x.id) >= 0 ? (findCand(x.id) || x) : x);
    S.data[b.weekEnding] = { items: b.items, pay: b.pay, at: Date.now() };
    if (b.users) S.users = b.users;
    if (b.bookings) S.bookings = { items: b.bookings, at: Date.now() };  // Jess, Rubal, Angad: presentations they've booked
    if (b.applicants) { const was = webToCall().length; S.applicants = { items: b.applicants, at: Date.now() }; if (webToCall().length !== was) paintTabs(); }  // website applicants still to call
    if (b.hyrre && !b.me && S.me && S.me.book) S.me.book.hyrre = b.hyrre;  // Hyrre's last pull, as it is now (11 Nov: "Not today yet" stayed up after the 08:45 pull, until a reload)
    if (typeof b.chase === 'number' && (b.chase !== S.chaseN || (b.chaseCarry || 0) !== (S.chaseCarry || 0))) { S.chaseN = b.chase; S.chaseCarry = b.chaseCarry || 0; paintTabs(); }
    if (b.me) {
      const old = S.me;
      S.me = b.me;
      if (!S.day || (old && S.day === old.today)) S.day = b.me.today;
      if (!S.week || (old && S.week === old.weekEnding)) S.week = b.me.weekEnding;
    }
    saveCache();
    return b;
  });
  const done = () => { delete S.inflight[we]; setSync(-1); };
  p.then(done, done);
  S.inflight[we] = p;
  return p;
}
/** Cached week (or null) for the current view; refreshes it in the background when stale. */
function want(we) {
  const d = S.data[we], id = S.viewId;
  if (!d || Date.now() - d.at > STALE_MS) {
    fetchWeek(we).then(() => whenCalm('list', () => { if (S.viewId === id) render(true); }))
      .catch(e => { if (!S.data[we] && S.viewId === id) paint(titleOf(S.view), '<div class="err">' + h(e.message) + '</div>'); else if (!/connection/i.test(e.message)) toast(e.message); });
  }
  return d || null;
}
function findCand(id) {
  for (const k of Object.keys(S.data)) { const c = S.data[k].items.filter(x => x.id === id)[0]; if (c) return c; }
  const ch = S.chase ? S.chase.items.filter(x => x.id === id)[0] : null;
  if (ch) return ch;
  // The Day 1 tab: the list, then any earlier week fetched on its own
  const d1 = [S.academy].concat(Object.keys(S.d1Old || {}).map(k => S.d1Old[k])).filter(Boolean);
  for (const w of d1) { const c = w.items.filter(x => x.id === id)[0]; if (c) return c; }
  return null;
}
function chaseKeep(c) { if (S.chase) { const i = S.chase.items.findIndex(x => x.id === c.id); if (i >= 0) S.chase.items[i] = Object.assign({ leak: S.chase.items[i].leak }, c); } }
const SENDING = {}, SENT_DONE = {};  // who sent what, still on its way to Google: see noteSent
const SAVED_AT = {};  // candidate id → this phone's count of saves when they last came back from one (not a clock time: phones' clocks jump): see loadAcademy
let SAVES = 0;
// A save sent straight to the server and still on its way, by candidate id (how many): FR / HF / TMM on a Day 1 row is shown
// before it's saved, so a list answer that lands meanwhile leaves their row as this phone has it (loadAcademy), like a change
// still in the queue (31 Dec 2026: the switch went back to what it was until the next refresh)
const D1_SAVING = {};
function upsert(c) {
  SAVED_AT[c.id] = ++SAVES;
  sendingOver(c);
  chaseKeep(c);
  if (S.academy) { const i = S.academy.items.findIndex(x => x.id === c.id); if (i >= 0) S.academy.items[i] = c; }
  const d = S.data[c.week_ending];
  if (d) {
    const i = d.items.findIndex(x => x.id === c.id);
    if (i >= 0) d.items[i] = c; else d.items.push(c);
    d.at = 0;  // pay summary may have changed → refresh next time
  }
  saveCache();
}

/** Signed in (login code or the hub): keep the token, start fresh. */
function signedIn(token) {
  S.token = token; store.set('tok', token); store.del('cache'); store.del('codeSent'); S.data = {}; S.users = null; S.chase = null; S.chaseN = 0; S.chaseCarry = 0; S.academy = null; S.d1Old = null; S.d1Pick = null; S.bookings = null; S.applicants = null; Object.keys(D1_SAVING).forEach(k => delete D1_SAVING[k]); startStaff();
}
function startStaff() {
  stopTimer();
  // Arriving from the one-login hub (link-juss.vercel.app): index.html#hub=<one-use ticket>
  const hub = /(?:^#|&)hub=([^&]+)/.exec(location.hash);
  if (hub) {
    history.replaceState(history.state, '', location.href.replace(/#.*$/, ''));  // the ticket leaves the address bar
    $app.innerHTML = '<div class="splash">' + logos(56) + '<div class="spinner"></div></div>';
    call('hubLogin', { ticket: decodeURIComponent(hub[1]) }).then(r => signedIn(r.token))
      .catch(ex => { store.del('tok'); renderLogin(); showErr(document.getElementById('err'), ex.message); });
    return;
  }
  S.token = store.get('tok') || '';
  if (!S.token) return renderLogin();
  const cached = store.get('cache');
  const first = fetchWeek(weekEndingOf(cached && cached.me ? cached.me.today : new Date().toISOString().slice(0, 10)), { withMe: true, withUsers: true });
  if (cached && cached.me) {
    S.me = cached.me; S.data = Object.assign(cached.data || {}, S.data); S.users = cached.users || null;
    S.chase = S.chase || cached.chase || null; S.academy = S.academy || cached.academy || null;
    S.bookings = S.bookings || (cached.bookings ? { items: cached.bookings.items || [], at: 0 } : null);
    S.applicants = S.applicants || (cached.applicants ? { items: cached.applicants.items || [], at: 0 } : null);
    Object.keys(S.data).forEach(k => { if (!S.inflight[k]) S.data[k].at = 0; });
    boot();
  } else {
    setTheme(store.get('lastCo'));
    $app.innerHTML = '<div class="splash">' + logos(56) + '<div class="spinner"></div></div>';
  }
  first
    .then(() => { if (!S.booted) boot(); else render(true); })
    .catch(e => { if (!S.booted && S.token) $app.innerHTML = logos(48) + '<div class="err">' + h(e.message) + '</div><button class="btn block" onclick="location.reload()">Try again</button>'; });
}

// Two doors: Admin login (the four admins) and BA login (bookers and presenters Angad gives access).
const ADMIN_NAMES = 'Angad, Jess, Satpal and Rubal';
const DOORS = {
  admin: ['🛡️ Admin login', 'Admin login', 'For ' + ADMIN_NAMES + '.'],
  ba: ['🙌 BA login', 'BA login', 'For bookers and presenters with access.'],
};
function renderLogin() {
  stopTimer(); scrollTop();
  setTheme(store.get('lastCo'));  // the last person on this phone's brand; co-branded on a new phone
  let door = store.get('door') === 'admin' ? 'admin' : 'ba';
  $app.innerHTML = '<div class="login"><div class="login-hero">' + FX + logos(58) + '<div class="label">Juss &amp; Link</div><div class="display">Recruitment</div></div>' +
    '<div class="seg doors" id="doors" role="tablist">' + Object.keys(DOORS).map(k => '<button type="button" role="tab" data-door="' + k + '">' + DOORS[k][0] + '</button>').join('') + '</div>' +
    '<div class="card c-form"><div id="hubIn" hidden></div><div id="doorHead"></div>' +
    '<label class="q">Work email</label><input type="email" id="em" autocomplete="email" placeholder="you@company.co.uk" value="' + h(store.get('lastEmail') || '') + '">' +
    '<div id="codeBox" hidden><label class="q">6-digit code</label><input type="text" id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="••••••" style="letter-spacing:.4em;font-weight:800;text-align:center"></div>' +
    '<div id="err"></div><button class="btn block" id="go" style="margin-top:16px">Email me a code</button>' +
    '<div class="login-alt"><button type="button" class="linkbtn" id="haveCode">Already have a code?</button><button type="button" class="linkbtn" id="newCode" hidden>Send me a new code</button></div></div></div>';
  const drawDoor = () => {
    document.querySelectorAll('#doors button').forEach(b => { const on = b.dataset.door === door; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    document.getElementById('doorHead').innerHTML = '<h1 style="margin-top:12px">' + DOORS[door][1] + '</h1><p class="muted">' + h(DOORS[door][2]) + ' We\'ll email you a 6-digit code. No password needed.</p>';
  };
  document.getElementById('doors').onclick = e => { const b = e.target.closest('button[data-door]'); if (b && b.dataset.door !== door) { door = b.dataset.door; store.set('door', door); drawDoor(); } };
  drawDoor();
  // One login for every LINK × JUSS app: shown once Angad launches it (the code login stays underneath)
  call('loginInfo').then(i => {
    const box = document.getElementById('hubIn');
    if (!box || !i || !i.hub) return;
    box.innerHTML = '<a class="btn block" id="hubGo" href="' + h(i.hub) + '">Sign in with your work email</a><p class="muted small" style="text-align:center;margin:10px 0 0">One login for all your LINK × JUSS apps · or use a code below</p>';
    box.hidden = false;
  }).catch(() => {});
  let sent = false;
  const btn = document.getElementById('go');
  // Code box open, button = Log in. Remembered for 10 minutes, so coming back from the email app doesn't start over.
  const showCodeBox = msg => {
    sent = true; btn.textContent = 'Log in';
    document.getElementById('codeBox').hidden = false;
    document.getElementById('haveCode').hidden = true; document.getElementById('newCode').hidden = false;
    if (msg) document.getElementById('err').innerHTML = msg;
    document.getElementById('code').focus();
  };
  const pending = store.get('codeSent');
  if (pending && Date.now() - pending.at < 10 * 60000 && pending.email === (store.get('lastEmail') || '')) {
    showCodeBox('<div class="ok">We emailed a code to <b>' + h(pending.email) + '</b> at ' + h(new Date(pending.at).toTimeString().slice(0, 5)) + '. Type it below.<br><span class="small">Not there? Check Spam/Junk.</span></div>');
  }
  document.getElementById('haveCode').onclick = () => showCodeBox('<div class="ok">Type your work email and the 6-digit code.</div>');
  document.getElementById('newCode').onclick = () => {
    sent = false; store.del('codeSent'); btn.textContent = 'Email me a code';
    document.getElementById('codeBox').hidden = true; document.getElementById('newCode').hidden = true; document.getElementById('haveCode').hidden = false;
    document.getElementById('err').innerHTML = ''; btn.click();
  };
  const verify = (email, note) => call('verifyCode', { email: email, code: document.getElementById('code').value, door: door }).then(r => {
    if (r.wrongDoor && !note) {
      // Their door is the other one: switch to it and carry on (the code is still good)
      door = r.wrongDoor; store.set('door', door); drawDoor();
      return verify(email, door === 'admin' ? 'You\'re an admin, so you\'re in through Admin login 👍' : 'You\'re a BA, so you\'re in through BA login 👍');
    }
    signedIn(r.token);
    if (note) toast(note);
  });
  btn.onclick = () => {
    const email = document.getElementById('em').value.trim();
    const err = document.getElementById('err');
    if (!sent) {
      busy(btn, true, 'Sending…');
      call('requestCode', { email: email }).then(() => {
        store.set('lastEmail', email); store.set('codeSent', { email: email, at: Date.now() }); busy(btn, false);
        showCodeBox('<div class="ok">If that email has access, a code is on its way.<br><span class="small">Not there in a minute? Check Spam/Junk. Still nothing? Ask an admin to show you a code (Team → your name → 🔑).</span></div>');
      }).catch(ex => { busy(btn, false); showErr(err, ex.message); });
    } else {
      busy(btn, true, 'Checking…');
      verify(email).catch(ex => { busy(btn, false); showErr(err, ex.message); });
    }
  };
}

function boot() {
  S.booted = true; S.painted = false;
  S.week = S.week || S.me.weekEnding; S.day = S.day || S.me.today;
  setTheme(S.me.user.company); store.set('lastCo', coOf(S.me.user.company)); store.set('door', isAdmin() ? 'admin' : 'ba');
  initPush();
  S.tab = S.tab || (isPresenter() ? 'today' : isBooker() ? 'mine' : 'all');
  hist('replace', { v: S.tab, p: {} });
  if (BOOT.cid === 'thanks') {
    // From the 12:00 "thank-you messages to send" alert: Today, then the send list once today's data is in
    BOOT.cid = ''; if (isPresenter()) S.tab = 'today'; nav(S.tab, {}, false);
    let tries = 0;
    const open = () => { if (S.view !== 'today') return; if (S.data[weekEndingOf(S.day)] || tries++ > 40) thanksSheet(); else setTimeout(open, 250); };
    if (S.tab === 'today') setTimeout(open, 300);
  } else if (BOOT.cid === 'avail') {
    BOOT.cid = ''; nav(S.tab, {}, false); nav('avail', {}, true);
  } else if (BOOT.cid === 'chase') {
    BOOT.cid = ''; if (isAdmin()) S.tab = 'chase'; else if (isBooker()) S.tab = 'mine'; nav(S.tab, {}, false);
  } else if (BOOT.cid === 'academy' || BOOT.cid === 'remind') {
    // From the evening-before briefing / the 10:00 "starters to remind" alert (that one opens the send list too)
    S.openRemind = BOOT.cid === 'remind' && isAdmin(); BOOT.cid = '';
    if (isAdmin() || isBooker()) { S.tab = 'academy'; nav('academy', {}, false); } else { nav(S.tab, {}, false); nav('academy', {}, true); }
  } else if (BOOT.cid === 'bookrem' || BOOT.cid === 'bookmiss' || BOOT.cid === 'book' || BOOT.cid === 'bookwel' || BOOT.cid === 'bookconf') {
    // From the 18:00 "N to remind for tomorrow" alert (opens the send list) / the 10:30 "N didn't come": the Book Appts tab.
    // bookwel: an old "N of Megan's to welcome" alert still on a lock screen (the welcome was taken out on 30 Nov): just the tab
    // bookconf: a BA's "📨 N confirmations to send" (17 Dec): the tab, and their send list
    const rem = BOOT.cid === 'bookrem', conf = BOOT.cid === 'bookconf'; BOOT.cid = ''; nav(bookAny() ? 'book' : S.tab, {}, false);
    let tries = 0;
    const open = () => {
      if (S.view !== 'book') return;
      if (!(S.bookings && S.bookings.at)) { if (tries++ < 40) setTimeout(open, 250); return; }
      if (conf) { if (baUnsent().length) bookConfSheet(); return; }
      // Before the presentation (the morning alert after the 08:45 pull, or last night's tapped late) it's today's list
      const early = londonNow().slice(11, 16) < bookCfg().time;
      const next = bookShown().filter(b => b.status === 'booked' && (early ? b.slot_date >= S.me.today : b.slot_date > S.me.today)).map(b => b.slot_date).sort()[0];
      const p = bookPick(); p.mode = 'day'; p.day = rem && next ? next : bookWeekday(S.me.today, 1); p.we = weekEndingOf(p.day); render(true);
      if (rem && next && !bookLook()) bookRemindSheet(next);
    };
    setTimeout(open, 300);
  } else if (BOOT.cid === 'bookweb') {
    // From "🌐 New website applicant" / "⏰ … still waiting": Book Appts, where they're the top card (Satpal looks + can send the invite, 31 Dec)
    BOOT.cid = ''; nav(bookSee() ? 'book' : S.tab, {}, false);
  } else if (BOOT.cid) { const id = BOOT.cid; BOOT.cid = ''; nav('cand', { id: id }, true); } else nav(S.tab, {}, false);
  stopTimer();
  S.lastPoll = Date.now();
  S.timer = setInterval(tick, 5000);
  FLUSHING = false; flush();
  registerSW();
  setTimeout(() => prefetchLists(1), 600);
}
function registerSW() {
  if (!CFG.API_URL || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  const sw = navigator.serviceWorker, hadOld = !!sw.controller;
  // OneSignal registers this same file with its own "?appId=…" on the end. Registering it again without that would
  // swap the worker back and forth on every open, so keep whichever registration is already there.
  const ours = reg => reg && [reg.active, reg.waiting, reg.installing].some(w => w && /\/OneSignalSDKWorker\.js(\?|$)/.test(w.scriptURL));
  sw.getRegistration('./').then(reg => ours(reg) ? reg : sw.register('OneSignalSDKWorker.js', { scope: './' }))
    .then(reg => { S.swReg = reg; reg.update().catch(() => {}); }).catch(() => {});
  // A new version just took over: reload once so it's on screen straight away (never mid-typing or with unsynced saves).
  // OneSignal re-registering the same version also swaps the worker; that needs no reload.
  sw.addEventListener('controllerchange', () => {
    if (!hadOld || S.reloading) return;
    swVersion().then(v => {
      if (v && v === window.APP_VERSION) return;
      const go = () => { if (isTyping() || outbox().length) return setTimeout(go, 3000); S.reloading = true; location.reload(); };
      go();
    });
  });
}
function swVersion() {
  const c = navigator.serviceWorker.controller;
  if (!c || !window.MessageChannel) return Promise.resolve('');
  return new Promise(res => {
    const ch = new MessageChannel();
    ch.port1.onmessage = e => res(String(e.data || ''));
    c.postMessage('version', [ch.port2]);
    setTimeout(() => res(''), 2000);
  });
}
function tick() {
  if (document.visibilityState !== 'visible' || !S.me) return;
  const hr = Number(londonNow().slice(11, 13));
  // A Day 1 today, its list on screen: live like Today (the room is being ticked in on two or three phones at once)
  const d1Live = S.view === 'academy' && !!S.academy && S.academy.items.some(c => c.academy_date === S.me.today);
  const live = (S.view === 'book' || (S.view === 'today' && S.day === S.me.today) || d1Live) && hr >= 7 && hr < 17;
  if (Date.now() - S.lastPoll >= (live ? 10000 : POLL_MS)) { S.lastPoll = Date.now(); refreshQuiet(); }
  if (outbox().length) { flush(); if (stuckOp() && !document.querySelector('[data-pc="unsent"]')) refreshBars(); }  // a minute unsent: the bar says so
  if (S.swReg && Date.now() - (S.swCheck || 0) > 15 * 60000) { S.swCheck = Date.now(); S.swReg.update().catch(() => {}); }
}
function refreshQuiet() {
  if (!S.me) return;
  const we = S.view === 'today' ? weekEndingOf(S.day) : S.week;
  prefetchLists();
  // Left open overnight (11 Nov: Monday morning's reminders still said "tomorrow"): once the day has moved on, "today", this week
  // and everything worked out from them come again with the refresh. Once per day on this phone's clock, in case it's set wrong.
  const lt = londonToday(), newDay = lt !== S.me.today && S.dayAsked !== lt;
  if (newDay) S.dayAsked = lt;
  fetchWeek(we, newDay ? { withMe: true } : undefined).then(() => whenCalm('list', () => { if (['today', 'book', 'mine', 'all', 'pay'].indexOf(S.view) >= 0) render(true); })).catch(() => {});
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.booted) refreshQuiet(); });
window.addEventListener('popstate', e => {
  if (BOOT.mode !== 'staff' || !S.booted) return;
  const st = e.state || { v: S.tab, p: {} };
  bdLeave(st.v);
  S.view = st.v; S.params = st.p || {}; S.viewId++; S.navKind = 'back';
  render();
});
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';  // we put you back where you were ourselves

/** Where you were on each page, so coming back (a tab, or ← back) lands you in the same place, like a native app. */
function scrollKey(v, p) { return v === 'cand' || v === 'user' ? v + ':' + ((p && p.id) || '') : v; }
function nav(view, params, push) {
  bdLeave(view);
  S.scrollMem = S.scrollMem || {};
  if (S.view) S.scrollMem[scrollKey(S.view, S.params)] = window.scrollY;
  const isTab = tabs().some(t => t[0] === view);
  if (isTab) S.tab = view;
  S.navKind = push ? 'sub' : isTab ? 'tab' : 'back';
  S.view = view; S.params = params || {}; S.viewId++;
  hist(push ? 'push' : 'replace', { v: view, p: S.params });
  render();
}
function hist(kind, st) { try { kind === 'push' ? history.pushState(st, '') : history.replaceState(st, ''); S.hist = kind === 'push' ? (S.hist || 0) + 1 : (S.hist || 0); } catch (e) { /* not allowed in this frame */ } }
function back() { if (S.hist > 0 && history.state && ['cand', 'user', 'slideqr', 'bulletin', 'alerts', 'academy', 'avail', 'badges'].indexOf(history.state.v) >= 0) { S.hist--; history.back(); } else nav(S.tab); }
function go(tab) { nav(tab, {}, false); }
function titleOf(v) { return { today: 'Today', mine: 'My candidates', all: 'All candidates', pay: 'Appts Attended', team: 'Team', slideqr: 'Slide QR codes', user: 'Team', bulletin: 'Bulletin', alerts: 'Alerts check', chase: 'Chase', academy: 'Day 1', book: 'Book Appts', avail: 'Availability', badges: 'Badges' }[v] || ''; }

function render(quiet) {
  const v = S.view;
  if (v === 'cand') return viewCandidate(S.params.id);
  if (v === 'user') return editUser(S.params.id ? (S.users || []).filter(u => u.id === S.params.id)[0] : null);
  if (v === 'slideqr') return viewSlideQR();
  if (v === 'alerts') return viewAlerts();
  if (v === 'chase') return viewChase(quiet);
  if (v === 'academy') return viewAcademy(quiet);
  if (v === 'book') return viewBook(quiet);
  if (v === 'bulletin') return viewBulletin();
  if (v === 'avail') return viewAvail(quiet);
  if (v === 'badges') return viewBadges(quiet);
  ({ today: viewToday, mine: viewMine, all: viewAll, pay: viewPay, team: viewTeam }[v] || viewToday)(quiet);
}

// ───── App shell: top bar, page, tab bar ─────
const ICONS = {
  today: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  mine: '<path d="M5 4h3.5l2 5-2.4 1.6a11 11 0 0 0 5.3 5.3L15 13.5l5 2V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  all: '<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  chase: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  academy: '<path d="M22 10 12 5 2 10l10 5 10-5z"/><path d="M6 12v5c3 2 9 2 12 0v-5"/><path d="M22 10v6"/>',
  pay: '<path d="M17 7.5A4.5 4.5 0 0 0 9 10v9M6 13.5h8M6 19h12"/>',
  book: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4M12 13.5v5M9.5 16h5"/>',
  avail: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 11.5l2 2 4-4.5"/>',
  team: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17.5" cy="9" r="2.5"/><path d="M16.5 14.6A5 5 0 0 1 21.5 19.5"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  phone: '<path d="M5 4h3.5l2 5-2.4 1.6a11 11 0 0 0 5.3 5.3L15 13.5l5 2V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M4 7l8 6 8-6"/>',
  chat: '<path d="M4 19.5l1.4-4A8 8 0 1 1 8.6 19z"/>',
};
function icon(n, size) { return '<svg width="' + (size || 22) + '" height="' + (size || 22) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[n] + '</svg>'; }
function initials(name) { return String(name || '?').split(' ').filter(String).slice(0, 2).map(p => p[0].toUpperCase()).join(''); }
function tabs() {
  const t = [];
  if (isPresenter()) t.push(['today', 'Today']);
  // Jess, Rubal, Angad: book after the call, send the details (Angad, 23 Oct). And whoever is named to look (Satpal, 17 Dec: "me and
  // Satpal just need to see the tabs I see on my login"): the same tabs in the same order as Angad's, Book Appts second
  if (bookSee()) t.push(['book', 'Book Appts']);
  if (isBooker()) t.push(['mine', 'Mine']);
  if (ownBook()) t.push(['book', 'Book Appts']);  // a booker or presenter: their own bookings only (17 Dec), after Mine so it stays their first tab
  // Bookers chase from Mine's "Do now" (Angad, 29 Oct: "a much simpler view"); admins keep the Chase tab
  if (isAdmin()) t.push(['chase', 'Chase']);
  if (isBooker() && !isAdmin()) t.push(['academy', 'New starts']);  // their own starters (Day 1, week by week)
  if ((isBooker() || roles().indexOf('presenter') >= 0) && !isAdmin()) t.push(['avail', 'NS Availability']);  // everyone's: bookers read it, presenters fill it in (Angad, 27 Oct); admins have it in Day 1
  if (isAdmin()) t.push(['academy', 'Day 1']);
  if (isAdmin()) t.push(['all', 'All']);
  t.push(['pay', 'Appts Attended']);  // was "Incentive" (Angad, 20 Oct)
  if (isAdmin() && !isBooker() && !bookSee()) t.push(['team', 'Team']);  // an admin who also books (or books appointments): Team is in the menu (7 tabs don't fit a phone)
  if (t.length > 6) t.splice(t.findIndex(x => x[0] === 'mine'), 1);  // still too many: their own candidates move to the menu too
  return t;
}
function ensureShell() {
  const co = coOf(S.me.user.company) || 'LINK';
  if (document.getElementById('page') && $app.dataset.co === co) return;
  $app.dataset.co = co;
  $app.innerHTML =
    '<header class="appbar"><div class="appbar-in">' +
      '<button class="iconbtn" id="abBack" hidden aria-label="Back">' + icon('back') + '</button>' +
      '<div class="ab-brand" id="abBrand"><img src="' + LOGOS[co] + '" alt="' + co + ' Marketing"></div>' +
      '<div class="ab-title" id="abTitle"></div><span class="sync" id="sync"></span>' +
      '<button class="avatar-btn" id="abMe" aria-label="Your account"><span>' + h(initials(S.me.user.name)) + '</span></button>' +
    '</div></header>' +
    '<div id="bars"></div><div id="ptr"><span class="spinner sm"></span></div><main id="page"></main><div id="menu" hidden></div>' +
    '<nav class="tabbar" id="tabbar"></nav>';
  document.getElementById('abBack').onclick = back;
  document.getElementById('abMe').onclick = toggleMenu;
  document.getElementById('tabbar').onclick = e => { const b = e.target.closest('button[data-tab]'); if (b) { if (b.dataset.tab === S.view) window.scrollTo({ top: 0, behavior: 'smooth' }); else go(b.dataset.tab); } };
}
function paint(title, html, quiet, sub) {
  setTheme(S.me.user.company, true);  // dark status bar: the top bar is the stage
  ensureShell();
  if (!quiet) closeSheet(true);
  const y = window.scrollY;
  const abt = document.getElementById('abTitle');
  abt.textContent = title; abt.classList.toggle('long', title.length > 16);  // e.g. "Recruitment incentive": smaller, so it fits
  document.getElementById('abBack').hidden = !sub;
  document.getElementById('abBrand').hidden = !!sub;
  paintTabs();
  document.getElementById('sync').classList.toggle('on', S.syncing > 0);
  refreshBars();
  const page = document.getElementById('page');
  // A background refresh of a list: change only the rows that changed. The rest stay exactly as they are,
  // so a finger aiming at someone still lands on them (rebuilding the whole list swallowed taps on slower phones).
  const key = S.view + '|' + JSON.stringify(S.params || {});
  const patch = quiet && ['today', 'book', 'mine', 'all', 'pay', 'badges'].indexOf(S.view) >= 0 && paint._key === key;
  paint._key = key;
  clearTimeout(paint._t);
  if (patch) { if (paint._html !== html) { const t = document.createElement('div'); t.innerHTML = html; morph(page, t, true); } paint._html = html; return page; }
  paint._html = html;
  page.innerHTML = html;
  if (quiet) {
    page.classList.remove('cascade'); window.scrollTo(0, y); countUp(page, true);
    page.querySelectorAll('.ring-fg[data-dash]').forEach(el => { el.style.transition = 'none'; el.setAttribute('stroke-dasharray', el.dataset.dash); });
  } else {
    // The full rise-in only on the first screen after opening the app. Moving between pages is instant:
    // a quick fade (or a slide for a page you open), numbers already in place, and you land where you were.
    const kind = S.painted ? S.navKind || '' : 'first';
    S.painted = true; S.navKind = '';
    page.classList.remove('enter', 'enter-sub', 'enter-fade', 'cascade'); void page.offsetWidth;
    if (kind === 'first') {
      window.scrollTo(0, 0);
      page.classList.add(sub ? 'enter-sub' : 'enter', 'cascade');
      stagger(page); countUp(page); fillRings(page);
      paint._t = setTimeout(() => page.classList.remove('cascade'), 1000);
    } else {
      window.scrollTo(0, kind === 'tab' || kind === 'back' ? (S.scrollMem || {})[scrollKey(S.view, S.params)] || 0 : 0);
      page.classList.add(kind === 'sub' ? 'enter-sub' : 'enter-fade');
      countUp(page, true);
      page.querySelectorAll('.ring-fg[data-dash]').forEach(el => { el.style.transition = 'none'; el.setAttribute('stroke-dasharray', el.dataset.dash); });
    }
  }
  return page;
}
// The top bar is see-through over the Today / Mine stage until you scroll (Styles: "Immersive layer")
addEventListener('scroll', () => { const s = window.scrollY > 6; if (s !== paint._scrolled) { paint._scrolled = s; document.documentElement.classList.toggle('scrolled', s); } }, { passive: true });
// Pull down at the top of a list to refresh
const PTR = { y: 0, d: 0, on: false };
document.addEventListener('touchstart', e => {
  PTR.on = BOOT.mode === 'staff' && S.booted && window.scrollY <= 0 && ['today', 'book', 'mine', 'all', 'pay', 'team'].indexOf(S.view) >= 0 && !e.target.closest('.swipe, input, textarea');
  PTR.y = e.touches[0].clientY; PTR.d = 0;
}, { passive: true });
document.addEventListener('touchmove', e => {
  if (!PTR.on) return;
  PTR.d = e.touches[0].clientY - PTR.y;
  const el = document.getElementById('ptr'); if (!el) return;
  el.style.height = Math.max(0, Math.min(64, PTR.d / 2.2)) + 'px';
  el.classList.toggle('ready', PTR.d > 130);
}, { passive: true });
document.addEventListener('touchend', () => {
  if (!PTR.on) return;
  PTR.on = false;
  const el = document.getElementById('ptr'); if (!el) return;
  if (PTR.d > 130) { el.style.height = '44px'; pullRefresh().then(() => { el.style.height = '0'; el.classList.remove('ready'); }); }
  else { el.style.height = '0'; el.classList.remove('ready'); }
});
function pullRefresh() {
  if (navigator.vibrate) navigator.vibrate(10);
  Object.keys(S.data).forEach(k => { S.data[k].at = 0; });
  if (S.view === 'team') S.users = null;
  const we = S.view === 'today' ? weekEndingOf(S.day) : S.week;
  return fetchWeek(we, S.view === 'team' ? { withUsers: true } : null).then(() => render(true), e => toast(e.message));
}

function toggleMenu() {
  const m = document.getElementById('menu');
  if (!m.hidden) { m.hidden = true; return; }
  const u = S.me.user;
  m.innerHTML = '<div class="menu-card"><div class="row" style="flex-wrap:nowrap"><span class="av lg co-' + h(coOf(u.company) || 'LINK') + '">' + h(initials(u.name)) + '</span><div style="min-width:0"><b>' + h(u.name) + '</b><div class="small muted" style="overflow:hidden;text-overflow:ellipsis">' + h(u.email) + '</div>' +
    '<div class="small muted"><span class="co ' + h(u.company) + '">' + h(u.company) + '</span> · ' + (isAdmin() ? '<b>Admin</b>' : '<b>BA</b> · ' + h(u.roles.join(', '))) + '</div></div></div>' +
    (isAdmin() && !tabs().some(t => t[0] === 'team') ? '<button class="btn ghost block" id="mTeam" style="margin-top:12px">👥 Team</button>' : '') +
    (isBooker() && !tabs().some(t => t[0] === 'mine') ? '<button class="btn ghost block" id="mMine" style="margin-top:8px">📞 My candidates</button>' : '') +
    (tabs().some(t => t[0] === 'avail') ? '' : '<button class="btn ghost block" id="mAvail" style="margin-top:8px">🗓️ New starters\' availability</button>') +
    '<button class="btn ghost block" id="mRefresh" style="margin-top:8px">↻ Refresh now</button>' +
    '<button class="btn ghost block" id="mLogout" style="margin-top:8px;color:var(--red)">Log out</button>' +
    '<p class="small muted center" style="margin:10px 0 0">App version ' + h(window.APP_VERSION || 'dev') + '<br>Alerts: ' + h(pushStatus()) +
      (['old', 'browser', 'blocked', 'error'].indexOf(pushCase()) >= 0 ? ' · <button class="linkbtn" id="mPushHow">How to fix</button>' : '') + '</p></div>';
  m.hidden = false;
  m.onclick = e => { if (e.target === m) m.hidden = true; };
  document.getElementById('mRefresh').onclick = () => { m.hidden = true; pullRefresh(); };
  const mh = document.getElementById('mPushHow'); if (mh) mh.onclick = () => { m.hidden = true; pushHow(pushCase()); };
  const mt = document.getElementById('mTeam'); if (mt) mt.onclick = () => { m.hidden = true; nav('team', {}, true); };
  const mm = document.getElementById('mMine'); if (mm) mm.onclick = () => { m.hidden = true; nav('mine', {}, true); };
  const ma = document.getElementById('mAvail'); if (ma) ma.onclick = () => { m.hidden = true; nav('avail', {}, true); };
  document.getElementById('mLogout').onclick = () => {
    if (outbox().length && !navigator.onLine) { toast('Wait for signal first: you have changes that haven\'t synced'); return; }
    store.del('outbox'); OUTBOX_MEM = null; store.del('tok'); store.del('cache'); S.token = ''; S.me = null; S.data = {}; S.users = null; S.chase = null; S.chaseN = 0; S.chaseCarry = 0; S.academy = null; S.d1Old = null; S.d1Pick = null; S.bookings = null; S.applicants = null; S.booted = false; S.tab = '';
    if (PUSH.os) PUSH.os.logout().catch(() => {});
    startStaff();
  };
}
function skeleton(n) { let s = ''; for (let i = 0; i < (n || 4); i++) s += '<div class="item sk"><span class="av"></span><div class="main"><div class="sk-line w60"></div><div class="sk-line w40"></div></div></div>'; return '<div class="list">' + s + '</div>'; }
function heroSkeleton() { return '<div class="hero sk" style="min-height:190px"><div class="sk-line w40" style="opacity:.25"></div><div class="sk-line w60" style="height:34px;opacity:.25;margin-top:12px"></div><div class="sk-line w40" style="opacity:.25"></div></div>'; }

// ───── Install + alerts banners ─────
let INSTALL_EVT = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL_EVT = e; refreshBars(); });
function refreshBars() {
  const el = document.getElementById('bars'); if (!el) return;
  const dismissed = (store.get('barsHidden') || 0) > Date.now();
  let html = '';
  const pend = outbox().length, raw = pushCaseRaw(), pc = pushCase(), how = '<button class="btn sm" id="pushhow">How</button>';
  // Old icon, switched off or an error: the server is asked first whether this person's alerts reach this kind of phone anyway (21 Dec);
  // until it answers, those banners wait
  pushReach(raw);
  const asking = PUSH_RECHECK.indexOf(raw) >= 0 && !PUSH.reachAt;
  if (pend && !navigator.onLine) {
    html = '<div class="pushbar"><div>📶 <b>No signal.</b> ' + pend + ' change' + (pend > 1 ? 's' : '') + ' saved on your phone. They\'ll sync automatically.</div></div>';
  } else if (stuckOp()) {
    // Signal, and still not sent after a minute (22 Dec): never a silent "saved ✓" again
    html = '<div class="pushbar" data-pc="unsent"><div>⏳ <b>' + pend + ' change' + (pend > 1 ? 's' : '') + ' not sent yet.</b> ' +
      (FLUSH_ERR ? h(FLUSH_ERR.replace(/[.!?]?\s*$/, '.')) + ' ' : '') + 'They\'re kept on this phone until they go.</div><button class="btn sm" id="sendnow">Send now</button></div>';
  } else if (pc === 'old' && !asking) {
    // An icon added at the app's old address (before 18 Oct), opening the app inside a Safari frame. Only when OneSignal has no working
    // subscription for this person on this kind of phone (21 Dec: three phones on an old icon were still getting alerts through it, set
    // up before the move, and this told them "Alerts can't reach it"). Until 18 Dec it said "Alerts are blocked… Phone Settings"
    html = '<div class="pushbar" data-pc="old"><div>🔁 <b>This is the old app icon' + (PUSH.reach === false ? ', and alerts aren\'t reaching this phone.' : '.') + '</b>' +
      (PUSH.reach === false ? '' : ' Alerts may not reach it.') + ' Swap it for the new one.</div>' + how + '</div>';
  } else if (pc === 'browser' && !dismissed) {
    html = '<div class="pushbar" data-pc="browser"><div><b>📲 You\'re in the browser, not the app,</b> so alerts can\'t reach you here. Open it from your Home Screen icon. No icon yet? <b>Share</b> → <b>Add to Home Screen</b>.</div>' + how + '<button class="x" id="barX">✕</button></div>';
  } else if (!IS_IOS && !IS_STANDALONE && INSTALL_EVT && !dismissed) {
    html = '<div class="pushbar"><div><b>📲 Install the app</b> for full screen + alerts.</div><button class="btn sm" id="barInstall">Install</button><button class="x" id="barX">✕</button></div>';
  } else if (pc === 'blocked' && !asking) {
    html = '<div class="pushbar" data-pc="blocked"><div>🔕 <b>Alerts are switched off for this app on your ' + (IS_IOS ? 'iPhone' : 'phone') + '.</b> It takes a minute to switch them back on.</div>' + how + '</div>';
  } else if (pc === 'error' && !asking) {
    // OneSignal wouldn't start on this phone, twice (pushStart tries again by itself first)
    html = '<div class="pushbar" data-pc="error"><div>⚠️ <b>Alerts couldn\'t connect on this phone.</b> Close the app fully (swipe it away) and open it again.</div>' + how + '</div>';
  } else if (pc === 'off') {
    html = '<div class="pushbar" data-pc="off"><div>🔔 Turn on alerts so you never miss a check-in or evaluation.</div><button class="btn sm" id="pushon">Turn on</button></div>';
  }
  el.innerHTML = html;
  const x = document.getElementById('barX'); if (x) x.onclick = () => { store.set('barsHidden', Date.now() + 3 * 86400000); refreshBars(); };
  const ins = document.getElementById('barInstall'); if (ins) ins.onclick = () => { INSTALL_EVT.prompt(); INSTALL_EVT = null; refreshBars(); };
  const pb = document.getElementById('pushon'); if (pb) pb.onclick = pushOn;
  const hw = document.getElementById('pushhow'); if (hw) hw.onclick = () => pushHow(pc);
  const sn = document.getElementById('sendnow'); if (sn) sn.onclick = () => { FLUSH_AT = 0; FLUSHING = false; toast('Sending…'); flush(); };
  pushReport(); stuckReport();
}
/** The office hears once per change that a phone's changes aren't going (the Log: outbox_stuck), so the next "it's not changing"
 *  has an answer. Straight to the server, never through the queue it's about. */
var STUCK_TOLD = {};
function stuckReport() {
  const op = stuckOp(); if (!op || STUCK_TOLD[op.t] || !S.token) return;
  STUCK_TOLD[op.t] = 1;
  call('outboxStuck', { n: outbox().length, act: op.action, mins: Math.round((Date.now() - op.t) / 60000), why: FLUSH_ERR, store: OUTBOX_MEM ? 'memory' : 'phone' }).catch(() => {});
}
/** 🔔 Turn on: the phone's own question, then connect it (allowed but not connected happens after a re-install). */
function pushOn() {
  const os = PUSH.os; if (!os) return;
  Promise.resolve(os.Notifications.requestPermission()).then(() => {
    PUSH.granted = os.Notifications.permission;
    const sub = os.User && os.User.PushSubscription;
    if (PUSH.granted && sub && !sub.optedIn && sub.optIn) return sub.optIn();
  }).catch(() => {}).then(refreshBars);
}
/** The steps, for whichever banner is showing (Angad, 18 Dec 2026: "A lot of the users, even though they've got the app, they've
 *  downloaded it and turned the notifications on, they still get this error"). One banner said "Alerts are blocked… Phone Settings →
 *  Notifications" for three different things, and that only fixes one of them. */
function pushHow(pc) {
  closeSheet(true);
  const link = location.origin + location.pathname.replace(/[^/]*$/, ''), shown = link.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const steps = l => '<ol class="phsteps">' + l.map(x => '<li>' + x + '</li>').join('') + '</ol>';
  const copy = '<button class="btn ghost block" id="phcopy">📋 Copy the app\'s link</button>';
  const add = ['Open <b>Safari</b>, paste the link (<b>' + h(shown) + '</b>) and log in.',
    'Tap <b>Share</b> (the square with the arrow; on newer iPhones it\'s under <b>⋯</b>) → <b>Add to Home Screen</b>. Leave <b>Open as Web App</b> switched on → <b>Add</b>.',
    'Open the app from the new icon → tap <b>🔔 Turn on</b> → <b>Allow</b>.'];
  const swap = ['Tap <b>📋 Copy the app\'s link</b> above.', 'On your Home Screen, press and hold this app\'s icon → <b>Remove App</b> → <b>Delete from Home Screen</b>.'].concat(add);
  const body = pc === 'old' ? '<div class="display">🔁 Swap the old icon</div>' +
      '<p class="hint">The app moved to a new address in October. Your icon is from the old one: it still opens the app, but alerts aren\'t reaching this phone, and switching notifications on in Settings can\'t change that. An icon added from the new address fixes it.</p>' + copy + steps(swap)
    : pc === 'browser' ? '<div class="display">📲 Alerts only work in the app</div>' +
      '<p class="hint"><b>Already have the icon on your Home Screen?</b> Close this and open the app from the icon. That\'s all: links in WhatsApp or email open the browser, where an iPhone can\'t deliver alerts.</p>' +
      '<p class="hint"><b>No icon yet?</b></p>' + copy + steps(['Tap <b>📋 Copy the app\'s link</b> above.'].concat(add))
    : pc === 'error' ? '<div class="display">⚠️ Alerts couldn\'t connect</div>' +
      '<p class="hint">This phone said: <b>' + h(PUSH.err || 'no answer') + '</b></p>' +
      steps(['Close the app fully (swipe it away) and open it again from the icon. That fixes it most of the time.',
        'Still here? Tap your initials (top right) and send the office a screenshot: the <b>Alerts:</b> line says what went wrong.']) +
      (IS_IOS ? '<p class="hint"><b>Still not right?</b> Delete the icon and add it again:</p>' + copy + steps(swap) : '')
    : IS_IOS ? '<div class="display">🔕 Switch alerts back on</div>' +
      '<p class="hint">An iPhone only asks once. If <b>Don\'t Allow</b> was tapped, this is the way back.</p>' +
      steps(['iPhone <b>Settings</b> → <b>Notifications</b> → <b>Juss &amp; Link Recruitment App</b> → switch <b>Allow Notifications</b> on. Already on? Switch it off, then on again.',
        'Close the app fully (swipe it away) and open it again from the icon.']) +
      '<p class="hint"><b>Still says switched off, or the app isn\'t in that list?</b> Delete the icon and add it again:</p>' + copy + steps(swap)
    : '<div class="display">🔕 Switch alerts back on</div>' +
      steps(['<b>The installed app (Android):</b> press and hold the app\'s icon → <b>App info</b> → <b>Notifications</b> → switch them on.',
        '<b>In the browser:</b> tap the 🔒 or ⓘ next to the address → <b>Permissions</b> (or Site settings) → <b>Notifications</b> → <b>Allow</b>.',
        'Come back here and pull down to refresh.']);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet phsheet" role="dialog" aria-label="Alerts" data-pc="' + h(pc) + '"><div class="grab"></div>' + body + '<button class="btn block" id="phdone" style="margin-top:14px">Done</button></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#phdone').onclick = () => closeSheet();
  const c = back.querySelector('#phcopy'); if (c) c.onclick = () => copyText(link, 'the link');
}

// ───── Phone push notifications (OneSignal, only in the installable app) ─────
const PUSH = { os: null, granted: false };
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent), IS_ANDROID = /Android/.test(navigator.userAgent);
/** Opened from a Home Screen icon that was added at the app's old address (move.js leaves the mark as it forwards): the app moved on
 *  18 Oct, and a phone only delivers alerts to an icon added from the address it lives at now. */
const OLD_ICON = (() => { try { return window.sessionStorage.getItem('lr_oldicon') === '1'; } catch (e) { return false; } })();
const IS_STANDALONE = window.navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
const PUSH_RETRY_MS = 4000;
function initPush() {
  if (!CFG.ONESIGNAL_APP_ID || !window.OneSignalDeferred) return;
  // Logged out and in as someone else without closing the app: this phone's alerts are theirs now (they stayed with nobody)
  if (PUSH.started) { if (PUSH.os && S.me) Promise.resolve().then(() => PUSH.os.login(S.me.user.id)).catch(() => {}); return; }
  PUSH.started = true;
  window.OneSignalDeferred.push(OneSignal => pushStart(OneSignal, 0));
}
/** OneSignal: set up once, then this person logged in. A step that fails is tried once more PUSH_RETRY_MS later (21 Dec: Jess's and
 *  Satpal's phones said "error" a minute after logging in, and Jess's had gone the next time she opened the app); only a second failure
 *  is an error, and its words go to the office with the report. */
function pushStart(OneSignal, tries) {
  const base = location.pathname.replace(/[^/]*$/, '');  // e.g. /recruitment/join/
  return Promise.resolve().then(() => PUSH.inited ? null : Promise.resolve(OneSignal.init({
    appId: CFG.ONESIGNAL_APP_ID,
    serviceWorkerPath: base.slice(1) + 'OneSignalSDKWorker.js',
    serviceWorkerParam: { scope: base },
    notifyButton: { enable: false },
  })).then(() => { PUSH.inited = true; })).then(() => {
    if (!S.me) throw new Error('logged out');
    return OneSignal.login(S.me.user.id);
  }).then(() => {
    PUSH.err = ''; PUSH.os = OneSignal; PUSH.granted = OneSignal.Notifications.permission;
    OneSignal.Notifications.addEventListener('permissionChange', g => { PUSH.granted = g; refreshBars(); });
    pushSync();
    refreshBars();  // show the "turn on" bar if needed
  }).catch(e => {
    const msg = String((e && e.message) || e).slice(0, 160);
    if (/already initiali[sz]ed/i.test(msg)) PUSH.inited = true;
    if (!S.me) return;
    if (!tries) { setTimeout(() => pushStart(OneSignal, 1), PUSH_RETRY_MS); return; }
    PUSH.err = msg; console.warn('push init', e); refreshBars();
  });
}
function pushBlocked() { return !!window.Notification && Notification.permission === 'denied'; }
/** What the phone says now, and: allowed on the phone but not connected (the icon added again, or allowed in Settings while the app
 *  was open) → connect it, no tap needed. */
function pushSync() {
  const os = PUSH.os; if (!os) return;
  PUSH.granted = os.Notifications.permission;
  const sub = os.User && os.User.PushSubscription;
  if (!PUSH.granted || !sub || sub.optedIn || !sub.optIn || PUSH.opting) return;
  PUSH.opting = true;
  Promise.resolve().then(() => sub.optIn()).catch(() => {}).then(() => { PUSH.opting = false; refreshBars(); });
}
/** Where this phone stands with alerts, in one word. The banner, the menu's line and what's reported to the office all go by it.
 *  old: an icon from the old address · browser: an iPhone not in the Home Screen app (alerts can't work there, so never "blocked" or
 *  "turn on": until 18 Dec, ✕ on the install banner left "Alerts are blocked… Phone Settings", which fixes nothing in a browser) ·
 *  blocked: refused on the phone · off: not asked yet · unsub: allowed but not connected · on. */
function pushCaseRaw() {
  if (!CFG.ONESIGNAL_APP_ID) return 'none';
  if (OLD_ICON && IS_IOS) return 'old';
  if (IS_IOS && !IS_STANDALONE) return 'browser';
  if (PUSH.err) return 'error';
  if (window.__osLoadErr) return 'offline';
  if (!PUSH.os) return 'wait';
  if (!PUSH.granted && pushBlocked()) return 'blocked';
  if (!PUSH.granted) return 'off';
  const sub = PUSH.os.User && PUSH.os.User.PushSubscription;
  return sub && sub.optedIn ? 'on' : 'unsub';
}
/** …and elsewhere: an old icon, switched off or an error, but OneSignal has a working subscription for this person on this kind of phone,
 *  so their alerts arrive anyway (another icon on it, or one set up before the move: 21 Dec, three on an old icon were getting them).
 *  Nothing to fix, so no banner. */
const PUSH_RECHECK = ['old', 'blocked', 'error'];
function pushCase() {
  const pc = pushCaseRaw();
  return PUSH_RECHECK.indexOf(pc) >= 0 && PUSH.reach === true ? 'elsewhere' : pc;
}
function deviceKind() { return IS_IOS ? 'iPhone' : IS_ANDROID ? 'Android' : 'computer'; }
/** Ask the server once (and again after PUSH_REACH_MS) whether this person's alerts reach this kind of phone. reach: true / false, or
 *  null when it can't tell (the banners then show, with "may"). */
const PUSH_REACH_MS = 30 * 60000;
function pushReach(raw) {
  if (PUSH_RECHECK.indexOf(raw) < 0 || !S.me || !S.token || PUSH.reachP || (PUSH.reachAt && Date.now() - PUSH.reachAt < PUSH_REACH_MS)) return;
  PUSH.reachP = call('alertReach', { kind: deviceKind() }).then(r => { PUSH.reach = r && typeof r.reach === 'boolean' ? r.reach : null; }, () => { PUSH.reach = null; })
    .then(() => { PUSH.reachAt = Date.now(); PUSH.reachP = null; refreshBars(); });
}
/** One line for the account menu, so anyone can see (and screenshot) why alerts aren't arriving. */
function pushStatus() {
  return { none: 'not set up yet', old: 'this is the old icon: swap it for the new one', browser: 'open the app from your Home Screen icon', error: 'error: ' + PUSH.err,
    offline: "couldn't reach OneSignal (check signal)", wait: 'connecting…', blocked: 'switched off on this phone', off: 'off (tap 🔔 Turn on)',
    on: 'on ✅', elsewhere: 'on ✅', unsub: 'allowed, not subscribed yet' }[pushCase()];
}
/** Tell the office where this phone stands, each time it changes and again after a week: Team → Alerts check shows it next to their
 *  name, so nobody has to work it out from a screenshot. No phone details: the state, iPhone / Android / computer, app or browser.
 *  A few seconds after the last change, so "connecting → off → on" is one line, the last one. */
const PUSH_REP_MS = 5000;
function pushReport() {
  clearTimeout(PUSH.repT);
  PUSH.repT = setTimeout(() => {
    const pc = pushCase(), raw = pushCaseRaw();
    if (!S.me || !S.token || pc === 'none' || pc === 'wait' || !navigator.onLine || (PUSH_RECHECK.indexOf(raw) >= 0 && !PUSH.reachAt)) return;
    const where = deviceKind() + ' · ' + (OLD_ICON ? 'old icon' : IS_STANDALONE ? 'app' : 'browser'), why = pc === 'error' ? PUSH.err : '';
    const key = S.me.user.id + '|' + pc + '|' + why, all = store.get('pushReps') || {}, last = all[where] || {};
    if (last.key === key && Date.now() - last.at < 7 * 86400000) return;
    call('alertState', { state: pc, where: where, why: why }).then(() => { const a = store.get('pushReps') || {}; a[where] = { key: key, at: Date.now() }; store.set('pushReps', a); }, () => {});
  }, PUSH_REP_MS);
}
// Back from the phone's Settings: read the permission again (the banner goes by itself once it's on)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.me) { pushSync(); refreshBars(); } });


// ───── Shared list bits ─────
function flagCounts(c) {
  const r = c.flags.filter(f => f.level === 'red').length, a = c.flags.filter(f => f.level === 'amber').length;
  return (r ? '<span class="pill red">' + r + ' red</span>' : '') + (a ? '<span class="pill amber">' + a + ' amber</span>' : '');
}
/** The answers that come with a call-back time and a reminder (same as Code.gs): "Thinking it over", and "Call back" (busy). */
const CB_OUTCOMES = ['Thinking it over', 'Call back'];
const wantsCb = o => CB_OUTCOMES.indexOf(o) >= 0;
function statusPill(c) {
  if (c.limited) return c.in_room ? '<span class="pill green">✅ In the room</span>' : '';
  if (c.admin_status === 'pending') return '<span class="pill red">Awaiting admin</span>';
  if (c.outcome === 'Academy booked' && c.day1_status === 'dropped') return '<span class="pill red">🚫 Dropped out · Day 1 ' + fmt(c.academy_date) + '</span>';
  if (c.outcome === 'Academy booked' && c.welcome_url && !c.offer_sent_at && !c.academy_confirmed_at && c.admin_status !== 'pending' && c.admin_status !== 'rejected' && S.me && (isAdmin() || c.booker_id === S.me.user.id))
    return '<span class="pill orange">🎉 Send congratulations</span>';
  if (c.outcome === 'Academy booked') return '<span class="pill green">' + (c.academy_confirmed_at ? '✅ Day 1 confirmed' : 'Academy ' + fmt(c.academy_date)) + (c.outcome_late ? ' · late' : '') + '</span>';
  if (wantsCb(c.outcome) && c.callback_at) return '<span class="pill ' + (c.callback_at < londonNow() ? 'red' : 'blue') + '">' + (c.outcome === 'Call back' ? '📞 Busy, call back ' : '🔁 Call back ') + h(fmtTs(c.callback_at)) + '</span>';
  const look = { Declined: ['red', '❌ '], 'Not suitable': ['red', '🚫 '], 'No answer': ['amber', '📵 '], 'Thinking it over': ['blue', '🤔 '], 'Call back': ['blue', '📞 '] }[c.outcome] || ['blue', ''];
  if (c.outcome) return '<span class="pill ' + look[0] + '">' + look[1] + h(c.outcome) + (c.outcome_late ? ' · late' : '') + '</span>';
  if (c.non_qual) return '';  // nqPill says it: no evaluation, no call needed
  if (c.rag === 'W') return '<span class="pill">🚶 Walked out</span>';  // left the presentation: no evaluation, no call needed
  if (c.eval_at) return '<span class="pill orange">📞 Call needed</span>';
  return '<span class="pill">Awaiting evaluation</span>';
}
/** Non-qualifier (under 18 / no right to work self-employed): set by their check-in answers. */
function nqPill(c) {
  if (c.non_qual) return '<span class="pill red">⛔ Non-qualifier</span>';
  // Declared an unspent conviction (Angad, 3 Nov): red until an admin decides. Bookers see only that a check is needed.
  if (c.admin_check) return '<span class="pill red">⛔ Admin check</span>';
  return '';
}
/** Under 18 / no right to work: the presenter doesn't rate them (Angad, 20 Oct). no_rating: someone else's candidate. */
function noRating(c) { return !!(c.non_qual || c.no_rating); }
/** Walked out (Angad, 20 Oct): their booker sees them, but can't call, message, log an outcome or book them. Admins can. */
function walkLocked(c) { return c.rag === 'W' && !isAdmin(); }
function avatar(c, cls) { return '<span class="av ' + (cls || '') + ' rag-' + (c.rag || 'X') + '">' + h(initials(c.full_name)) + '</span>'; }
function waFor(c) {
  const offerReady = c.outcome === 'Academy booked' && c.admin_status !== 'pending' && c.admin_status !== 'rejected' && c.day1_status !== 'dropped' && c.welcome_url;
  if (offerReady && (isAdmin() || c.booker_id === S.me.user.id)) return msgUrl(c, msgAcademy(c));
  if (canThank()) return msgUrl(c, msgThanks(c));
  return msgUrl(c, '');
}
/** One-tap actions under a card: 'rate' (presenter: Green/Amber/Red = in the room, or Walk out) or 'call' (booker: call, WhatsApp, log outcome). */
function quickRow(c, kind) {
  if (kind === 'rate') return '<div class="quick" data-for="' + h(c.id) + '"><button type="button" class="q-G" data-rate="G">Green</button><button type="button" class="q-A" data-rate="A">Amber</button><button type="button" class="q-R" data-rate="R">Red</button>' +
    '<button type="button" class="q-W" data-rate="W">🚶 Walk out</button></div>';
  if (kind === 'call') return '<div class="quick" data-for="' + h(c.id) + '"><a href="tel:' + h(c.mobile) + '">' + icon('phone', 16) + 'Call</a>' +
    '<a class="q-wa" href="' + h(waFor(c)) + '" target="_blank" rel="noopener">' + icon('chat', 16) + chanName(c) + '</a><button type="button" class="q-go" data-out="1">Log outcome</button></div>';
  if (kind === 'noanswer' && canPickBrand()) {
    const via = c.no_whatsapp ? 'sms' : 'whatsapp';
    return '<div class="quick" data-for="' + h(c.id) + '"><a href="tel:' + h(c.mobile) + '">' + icon('phone', 16) + 'Call again</a><span class="q-lbl">📞 Missed you' + (via === 'sms' ? '<br>by text' : '') + '</span>' +
      coPair(c).map(co => '<a class="q-co ' + co + coAlt(c, co) + '"' + coTitle(c, co) + ' data-send="noanswer" data-co="' + co + '" data-via="' + via + '" href="' + h(brandUrl(c, 'noanswer', via, co)) + '" target="_blank" rel="noopener">' + co + '</a>').join('') + '</div>';
  }
  if (kind === 'noanswer') return '<div class="quick" data-for="' + h(c.id) + '"><a href="tel:' + h(c.mobile) + '">' + icon('phone', 16) + 'Call again</a>' +
    '<a class="q-wa" data-na="1" href="' + h(msgUrl(c, msgNoAnswer(c))) + '" target="_blank" rel="noopener">' + icon('chat', 16) + chanName(c) + '</a><button type="button" class="q-go" data-out="1">Update</button></div>';
  if (kind === 'remind') return '<div class="quick" data-for="' + h(c.id) + '"><a href="tel:' + h(c.mobile) + '">' + icon('phone', 16) + 'Call</a>' +
    '<a class="q-wa" href="' + h(msgUrl(c, msgDay1Reminder(c))) + '" target="_blank" rel="noopener">' + icon('chat', 16) + 'Remind</a><button type="button" class="q-go" data-yes="1">Said Yes 👍</button></div>';
  if (kind === 'rebook') return '<div class="quick" data-for="' + h(c.id) + '"><a href="tel:' + h(c.mobile) + '">' + icon('phone', 16) + 'Call</a>' +
    '<a class="q-wa" href="' + h(msgUrl(c, msgRebook(c))) + '" target="_blank" rel="noopener">' + icon('chat', 16) + chanName(c) + '</a><button type="button" class="q-go" data-out="1">Rebook</button></div>';
  if (kind === 'offer' && canPickBrand()) {
    const via = c.no_whatsapp ? 'sms' : 'whatsapp';
    return '<div class="quick" data-for="' + h(c.id) + '"><span class="q-lbl">🎉 Day 1' + (via === 'sms' ? '<br>by text' : '') + '</span>' + coPair(c).map(co => '<a class="q-co ' + co + coAlt(c, co) + '"' + coTitle(c, co) + ' data-send="offer" data-co="' + co + '" data-via="' + via + '" href="' + h(brandUrl(c, 'offer', via, co)) + '" target="_blank" rel="noopener">' + co + '</a>').join('') + '</div>';
  }
  if (kind === 'offer') return '<div class="quick" data-for="' + h(c.id) + '"><a class="q-go" data-send="offer" data-via="' + (c.no_whatsapp ? 'sms' : 'whatsapp') + '" href="' + h(msgUrl(c, msgAcademy(c))) + '" target="_blank" rel="noopener">🎉 Send Day 1 details ' + (c.no_whatsapp ? 'by text' : 'on WhatsApp') + '</a></div>';
  // Chase, carried over: close them out (each opens the outcome sheet with that answer picked), or a call-back to keep chasing
  if (kind === 'close') return '<div class="quick qclose" data-for="' + h(c.id) + '"><button type="button" class="q-go" data-out="Academy booked">✅ Booked</button>' +
    '<button type="button" data-out="Declined">Declined</button><button type="button" data-out="Not suitable">Not suitable</button><button type="button" data-out="Call back">📞 Call back</button></div>';
  return '';
}
function item(c, showStatus, kind) {
  const q = kind ? quickRow(c, kind) : '';
  // Someone else's candidate (presenter rating the room): name + rating only, no call / WhatsApp. A walk out: no call either.
  const cls = 'ccard' + (q ? ' has-quick' : '') + (c.rag === 'W' || c.non_qual || c.admin_check ? ' walkout' : '');  // a walk out, non-qualifier or admin check (unspent conviction) stands out in light red (Angad, 20 Oct + 3 Nov)
  if (c.limited || walkLocked(c)) return '<div class="' + cls + '">' + itemBtn(c, showStatus, kind === 'rate') + q + '</div>';
  return '<div class="' + cls + '"><div class="swipe"><div class="acts"><a class="act call" href="tel:' + h(c.mobile) + '">' + icon('phone', 20) + '<span>Call</span></a>' +
    '<a class="act wa" href="' + h(waFor(c)) + '" target="_blank" rel="noopener">' + icon('chat', 20) + '<span>' + chanName(c) + '</span></a></div>' + itemBtn(c, showStatus, kind === 'rate') + '</div>' + q + '</div>';
}
/** Presenters in the room: who booked someone else's appointment. '' from Google code that doesn't send it yet. */
function bookedBy(c, long) {
  if (c.booker_name === undefined && c.booker_typed === undefined) return '';
  return c.booker_name ? (long ? 'booked by <b>' + h(c.booker_name) + '</b>' : h(c.booker_name))
    : '<i>' + (long ? 'booker' : 'Booker') + ' not confirmed' + (c.booker_typed ? ': "' + h(c.booker_typed) + '"' : '') + '</i>';
}
function itemBtn(c, showStatus, rating) {
  return '<button class="item" data-id="' + h(c.id) + '">' + avatar(c) + '<div class="main">' +
    '<div class="name">' + h(c.full_name) + (c.stars ? ' <span class="stars-sm">' + '★'.repeat(Number(c.stars)) + '</span>' : '') + '</div>' +
    '<div class="sub">' + (c.limited ? (bookedBy(c) ? bookedBy(c) + ' ' : '') + (c.company ? '<span class="co ' + h(c.company) + '">' + h(c.company) + '</span> ' : '') + '· in ' + h(String(c.created_at).slice(11, 16))
      : c.booker_name ? h(c.booker_name) + ' <span class="co ' + h(c.company) + '">' + h(c.company) + '</span>' : '<i>Booker not confirmed' + (c.booker_typed ? ': "' + h(c.booker_typed) + '"' : '') + '</i>') + '</div>' +
    '<div class="pills">' + nqPill(c) + (showStatus === 'outcome' ? (c.outcome && !c.limited ? statusPill(c) : '') : showStatus ? statusPill(c) : '') + (c.in_room || rating || noRating(c) ? '' : '<span class="pill">Not rated yet</span>') +
      (c.limited && c.no_rating && !c.in_room ? '<span class="pill">No rating needed</span>' : '') + (c._pending ? '<span class="pill">⏳ Syncing</span>' : '') + flagCounts(c) + '</div>' +
    '</div><span class="chev">›</span></button>';
}
function bindItems(root) {
  (root || document).querySelectorAll('.item[data-id]').forEach(el => {
    el.onclick = () => {
      const sw = el.parentNode.classList.contains('swipe') ? el.parentNode : null;
      if (sw && sw.classList.contains('open')) { closeSwipes(); return; }
      nav('cand', { id: el.dataset.id }, true);
    };
  });
  (root || document).querySelectorAll('.swipe').forEach(bindSwipe);
  (root || document).querySelectorAll('.quick[data-for], .drow[data-for]').forEach(q => {
    const id = q.dataset.for;
    q.querySelectorAll('[data-rate]').forEach(b => { b.onclick = () => quickRate(id, b.dataset.rate); });
    q.querySelectorAll('[data-out]').forEach(b => { b.onclick = () => outcomeSheet(id, b.dataset.out === '1' ? '' : b.dataset.out); });
    q.querySelectorAll('[data-send]').forEach(a => {
      if (a._wired) return; a._wired = 1;  // kept by a background refresh: already wired
      a.addEventListener('click', () => {
        const co = a.dataset.co || '', kind = a.dataset.send || 'offer';  // the recruitment team's LINK / JUSS buttons
        let c = findCand(id);
        oneOff(c, co);
        if (c) noteSent(id, kind, a.dataset.via || 'whatsapp', co);
        call('markSent', Object.assign({ id: id, kind: kind, via: a.dataset.via }, co ? { co: co } : {})).then(() => sentDone(id, kind), () => sentDone(id, kind));
      });
    });
  });
}
/** Presenter taps Green/Amber/Red (or Walk out) on the list: saved instantly, keeps their stars, tags and notes. */
function quickRate(id, rag) {
  const c = findCand(id); if (!c) return;
  if (navigator.vibrate) navigator.vibrate(8);
  // only: ['rag'] = the Google code changes just the rating. The rest is this phone's copy, for Google code that predates "only".
  const payload = { id: c.id, in_room: true, rag: rag, only: ['rag'], stars: Number(c.stars) || 0, tags: c.tags ? String(c.tags).split(', ').filter(String) : [], notes: c.notes || '' };
  const local = Object.assign({}, c, { rag: rag, in_room: 'TRUE', presenter_id: S.me.user.id, presenter_name: S.me.user.name, notes_at: londonNow() });
  queueSave('saveNotes', payload, local, rag === 'W' ? '🚶 ' + c.first_name + ' walked out: no evaluation or call needed'
    : { G: '🟢 Green', A: '🟠 Amber', R: '🔴 Red' }[rag] + ' · ' + c.first_name + ' is in the room ✓');
  render(true);
}
// Swipe a candidate left to reveal Call / WhatsApp
function closeSwipes(except) { document.querySelectorAll('.swipe.open').forEach(x => { if (x !== except) { x.classList.remove('open'); x.querySelector('.item').style.transform = ''; } }); }
function bindSwipe(sw) {
  if (sw._wired) return; sw._wired = 1;
  const it = sw.querySelector('.item'); const W = 152;
  let x0 = 0, y0 = 0, dx = 0, mode = '';
  sw.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; mode = ''; it.style.transition = 'none'; }, { passive: true });
  sw.addEventListener('touchmove', e => {
    const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0;
    if (!mode) mode = Math.abs(mx) > 8 && Math.abs(mx) > Math.abs(my) ? 'x' : (Math.abs(my) > 8 ? 'y' : '');
    if (mode !== 'x') return;
    dx = Math.max(-W - 20, Math.min(0, mx + (sw.classList.contains('open') ? -W : 0)));
    it.style.transform = 'translateX(' + dx + 'px)';
  }, { passive: true });
  sw.addEventListener('touchend', () => {
    it.style.transition = '';
    if (mode !== 'x') return;
    if (dx < -W / 2) { closeSwipes(sw); sw.classList.add('open'); it.style.transform = 'translateX(' + (-W) + 'px)'; }
    else { sw.classList.remove('open'); it.style.transform = ''; }
  });
}
function groupByDate(items) {
  const g = {};
  items.forEach(c => { (g[c.attended_date] = g[c.attended_date] || []).push(c); });
  return Object.keys(g).sort().reverse().map(d => '<div class="datehead">' + fmt(d) + '<span>' + g[d].length + '</span></div><div class="list">' + g[d].map(c => item(c, true)).join('') + '</div>').join('');
}
function weekArrows(light) {
  const cls = 'iconbtn' + (light ? ' light' : '');
  return '<button class="' + cls + '" id="wprev" aria-label="Previous week">‹</button><button class="' + cls + '" id="wnext" aria-label="Next week"' + (S.week >= S.me.weekEnding ? ' disabled' : '') + '>›</button>';
}
function weekNav() {
  return '<div class="seg-nav"><div class="lbl"><span>' + (S.week === S.me.weekEnding ? 'This week · ending' : 'Week ending') + '</span><b>' + fmt(S.week) + '</b></div>' + weekArrows() + '</div>';
}
function bindWeekNav() {
  document.getElementById('wprev').onclick = () => { S.week = addDays(S.week, -7); render(); };
  document.getElementById('wnext').onclick = () => { S.week = addDays(S.week, 7); render(); };
}
function empty(icon_, text) { return '<div class="empty"><div class="big-emoji">' + icon_ + '</div><p>' + text + '</p></div>'; }
/** [value, label, alert?]: plain numbers count up; anything else (e.g. "2/3") shows as it is. */
function kpis(list) {
  return '<div class="kpis' + (list.length === 5 ? ' k5' : '') + '">' + list.map(k => '<div class="kpi' + (k[2] ? ' alert' : '') + '"><b' + (typeof k[0] === 'number' ? ' data-n="' + k[0] + '"' : '') + '>' + h(k[0]) + '</b><span>' + h(k[1]) + '</span></div>').join('') + '</div>';
}
function ring(n, target) {
  const pct = Math.min(1, n / target), r = 42, c = 2 * Math.PI * r;
  return '<svg class="ring" viewBox="0 0 100 100"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--b1)"/><stop offset=".5" style="stop-color:var(--b2)"/><stop offset="1" style="stop-color:var(--b3)"/></linearGradient></defs>' +
    '<circle cx="50" cy="50" r="' + r + '" class="ring-bg"/><circle cx="50" cy="50" r="' + r + '" class="ring-fg' + (n >= target ? ' done' : '') + '" stroke-dasharray="' + (REDUCED ? c * pct : 0) + ' ' + c + '" data-dash="' + (c * pct) + ' ' + c + '"/>' +
    '<text x="50" y="60" text-anchor="middle">' + n + '<tspan>/' + target + '</tspan></text></svg>';
}
/** The ring fills up just after the screen appears. */
function fillRings(root) { requestAnimationFrame(() => requestAnimationFrame(() => root.querySelectorAll('.ring-fg[data-dash]').forEach(el => { el.setAttribute('stroke-dasharray', el.dataset.dash); }))); }

// ───── Today (presenter) ─────
function viewToday(quiet) {
  const d = want(weekEndingOf(S.day));
  const isToday = S.day === S.me.today;
  const top = '<div class="hero-top"><div class="grow"><div class="label">' + (isToday ? h(greeting()) : 'Looking back at') + '</div>' +
    '<div class="hero-name">' + h(isToday ? S.me.user.name.split(' ')[0] : DAYS_LONG[D(S.day).getUTCDay()]) + '</div><div class="hero-date">' + h(isToday ? 'Today · ' + fmtLong(S.day) : fmtLong(S.day)) + '</div></div>' +
    '<div class="hero-nav"><button class="iconbtn light" id="dprev" aria-label="Previous day">‹</button><button class="iconbtn light" id="dnext" aria-label="Next day"' + (isToday ? ' disabled' : '') + '>›</button></div></div>';
  let body;
  if (!d) body = '<div class="hero">' + FX + top + '</div>' + skeleton();
  else {
    const items = d.items.filter(c => c.attended_date === S.day).sort((a, b) => a.created_at.localeCompare(b.created_at));
    // Non-qualifiers aren't rated, so "N of M rated" leaves them out; a walk out is nobody's call
    const toRate = items.filter(c => !noRating(c)), rated = toRate.filter(c => c.in_room).length;
    const toCall = items.filter(c => !c.limited && c.eval_at && !c.outcome && c.rag !== 'W').length;
    // Non-qualifiers next to who checked in, the same number as the poster's (Angad, 26 Oct)
    body = '<div class="hero">' + FX + top + kpis([[items.length, 'Checked in'], [items.filter(notCounting).length, 'Non-qual'], [rated, 'Rated'], [items.filter(c => c.eval_at).length, 'Evaluated'], [toCall, 'To call', toCall > 0]]) + '</div>' +
      (isAdmin() || canThank() ? thanksButton(items) : '') +
      (isAdmin() ? '<div class="bullbtns"><button class="btn" id="bullDaily">📣 ' + (isToday ? 'Today\'s' : DAYS[D(S.day).getUTCDay()]) + ' bulletin</button><button class="btn ghost" id="bullWeek">🏆 Week top 5</button>' +
        // Wednesday and Thursday, when it's posted (any day: the middle tab on the bulletin screen)
        ([3, 4].indexOf(D(S.day).getUTCDay()) >= 0 ? '<button class="btn ghost" id="bullMid">📈 Midweek bulletin · Mon to Wed</button>' : '') + '</div>' : '') +
      (items.length ? '<div class="section-h"><b>In the room</b><span>' + rated + ' of ' + toRate.length + ' rated</span></div>' +
        (isPresenter() ? '<p class="hint">Tap Green, Amber or Red to rate. Rating = they were in the room (that\'s what counts for the recruitment incentive). Left before the end? Tap 🚶 Walk out. Under 18 or no right to work: no rating needed. Tap a name for stars and notes.</p>' : '') +
        (items.some(c => c.limited) ? '<p class="hint">🔒 You see your own candidates in full. Everyone else\'s: name, who booked them and the room rating only.</p>' : '') +
        // Their outcome next to their name once it's logged (Angad, 28 Oct: "rather than us opening his profile… it should say next to his name")
        '<div class="list">' + items.map(c => item(c, 'outcome', isPresenter() && !c.in_room && !noRating(c) ? 'rate' : '')).join('') + '</div>'
        : empty('📷', 'No check-ins yet. They appear here live as people scan the check-in QR on your first slide.'));
  }
  const page = paint('', body, quiet);
  bindItems(page);
  const ta = document.getElementById('thanksAll'); if (ta) ta.onclick = thanksSheet;
  [['bullDaily', 'daily'], ['bullWeek', 'weekly'], ['bullMid', 'midweek']].forEach(b => { const el = document.getElementById(b[0]); if (el) el.onclick = () => nav('bulletin', { day: S.day, kind: b[1] }, true); });
  document.getElementById('dprev').onclick = () => { S.day = addDays(S.day, -1); render(); };
  document.getElementById('dnext').onclick = () => { if (S.day < S.me.today) { S.day = addDays(S.day, 1); render(); } };
}

// ───── My candidates (booker) ─────
function viewMine(quiet) {
  const d = want(S.week);
  const thisWeek = S.week === S.me.weekEnding;
  const top = '<div class="hero-top"><div class="grow"><div class="label">' + (thisWeek ? h(greeting()) : 'Looking back,') + '</div>' +
    '<div class="hero-name">' + h(S.me.user.name.split(' ')[0]) + '</div><div class="hero-date">Week ending ' + h(fmt(S.week)) + '</div></div>' +
    '<div class="hero-nav">' + weekArrows(true) + '</div></div>';
  // What to do now and who's due on Day 1 come from the Chase and Day 1 lists (loaded in the background)
  if (!S.chase && !S.chaseP) loadChase().then(() => { if (S.view === 'mine' && !document.querySelector('.sheet-back')) render(true); paintTabs(); }).catch(() => {});
  if (!S.academy && !S.academyP) loadAcademy().then(() => { if (S.view === 'mine' && !document.querySelector('.sheet-back')) render(true); }).catch(() => {});
  let body;
  if (!d) body = '<div class="hero">' + FX + top + '</div>' + skeleton();
  else {
    const me = S.me.user.id;
    const items = d.items.filter(c => c.booker_id === me);
    const r = d.pay.rows.filter(x => x.booker_id === me)[0] || { net: 0, attended: 0, excluded: [], late: 0, missing: 0 };
    const left = Math.max(0, d.pay.target - r.net), nq = items.filter(notCounting);
    // Admins can book people but don't earn the recruitment incentive: their numbers, no target
    const hero = '<div class="hero">' + FX + top + (isAdmin() ? kpis([[items.filter(c => counted(c) && !c.pay_reason).length, 'Attended'], [items.filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected').length, 'Booked'], [doNow().length, 'To do', doNow().length > 0]]) :
      '<div class="hero-body">' + ring(r.net, d.pay.target) + '<div class="hero-txt"><b>' + (left ? left + ' more to hit ' + d.pay.target : 'Target smashed 🔥') + '</b>' +
      '<span>' + items.length + ' checked in · ' + nq.length + ' don\'t count</span></div></div>') + '</div>';
    // Simpler for bookers (Angad, 29 Oct): 1. what to do now, 2. who's due on Day 1, 3. this week's outcomes, one line each
    const todo = thisWeek ? doNow() : [];
    const day1 = thisWeek ? myDay1() : [];
    body = hero + (todo.length ? '<div class="section-h"><b>📞 Do now · ' + todo.length + '</b><span>by ' + h(S.me.deadlineLabel || 'Fri 18:00') + '</span></div><div class="dcard">' + todo.map(doRow).join('') + '</div>' : '') +
      day1.map(g => '<div class="section-h"><b>🎓 Day 1 · ' + h(fmt(g.date)) + '</b><span>' + g.list.length + ' expected</span></div><div class="dcard">' +
        '<div class="dhead">' + g.list.filter(c => c.academy_confirmed_at || c.day1_status === 'arrived').length + ' of ' + g.list.length + ' confirmed</div>' + g.list.map(d1Row).join('') + '</div>').join('') +
      (items.length ? '<div class="section-h"><b>📋 ' + (thisWeek ? 'This week\'s outcomes' : 'Outcomes') + '</b><span>' + items.length + ' checked in</span></div><div class="dcard">' +
        items.filter(c => !notCounting(c)).sort((a, b) => outRank(a) - outRank(b) || a.full_name.localeCompare(b.full_name))
          .map(c => '<button type="button" class="dout' + (c.admin_check ? ' chk' : '') + '" data-open="' + h(c.id) + '"><span>' + h(c.full_name) + '</span><span class="pills">' + nqPill(c) + outPill(c) + '</span></button>').join('') +
        (nq.length ? '<div class="dfold">⛔ Don\'t count (' + nq.length + '): ' + h(foldWhy(nq)) + '</div>' : '') + '</div>'
        : empty('🗓️', 'No candidates this week yet.'));
  }
  const page = paint('', body, quiet);
  bindItems(page); bindWeekNav();
  page.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => nav('cand', { id: b.dataset.open }, true); });
  // onclick, not addEventListener: a background refresh keeps these rows (morph), so a listener added each time stacked up
  // and one tap logged the reminder five times (30 Oct)
  page.querySelectorAll('[data-remind]').forEach(a => { a.onclick = () => { const c = findCand(a.dataset.remind); markReminded(c, a.dataset.via); setTimeout(() => render(true), 400); }; });
}
/** Mine → Do now: everyone of yours Chase has, this week and carried over (log the call, call back, over 2 weeks). */
function doNow() {
  if (!S.me) return [];
  const r = S.chase || {}, today = r.today || S.me.today, cw = weekEndingOf(today), rank = { log: 0, noshow: 1, callback: 2, stale: 3 };
  // The Chase list (carried over too), with this week's list on top of it: someone checked in or logged a minute ago is right
  const all = myCands((r.items || []).concat((S.data[cw] || {}).items || []));
  return all.map(c => ({ c: c, k: leakOf(c, today, r.days) })).filter(x => BOOKER_LEAKS.indexOf(x.k) >= 0 && chaseWeek(x.c) <= cw)
    .sort((a, b) => rank[a.k] - rank[b.k] || String(a.c.attended_date).localeCompare(String(b.c.attended_date)));
}
/** Yours, once each (a later copy of the same person wins). */
function myCands(list) {
  const by = {}; list.forEach(c => { if (c && c.booker_id === S.me.user.id) by[c.id] = c; });
  return Object.keys(by).map(k => by[k]);
}
function doRow(x) {
  const c = x.c, na = c.outcome === 'No answer', via = c.no_whatsapp ? 'sms' : 'whatsapp';
  // Missed their Day 1 (the last 14 days): call, "we missed you", rebook
  if (x.k === 'noshow') return '<div class="drow" data-for="' + h(c.id) + '">' + avatar(c) + '<button type="button" class="dmain" data-open="' + h(c.id) + '"><b>' + h(c.full_name) + '</b><span><span class="pill red">🎓 Missed Day 1 ' + h(fmt(c.academy_date)) + '</span></span></button>' +
    '<a class="dic" href="tel:' + h(c.mobile) + '" aria-label="Call">' + icon('phone', 18) + '</a>' +
    '<a class="dic" href="' + h(msgUrl(c, msgRebook(c))) + '" target="_blank" rel="noopener" aria-label="We missed you">' + icon('chat', 18) + '</a>' +
    '<button type="button" class="dgo" data-out="1">Rebook</button></div>';
  const pill = x.k === 'log' ? '<span class="pill red">📞 Log the call' + (c.deadline && londonNow() > c.deadline ? ' · LATE' : '') + '</span>'
    : x.k === 'stale' ? '<span class="pill red">🔴 Over 2 weeks: close it</span>'
    : na ? '<span class="pill amber">📵 No answer: call again</span>' : '<span class="pill amber">🔁 Call back' + (c.callback_at ? ' ' + h(whenShort(c.callback_at)) : '') + '</span>';
  return '<div class="drow' + (c.admin_check ? ' chk' : '') + '" data-for="' + h(c.id) + '">' + avatar(c) + '<button type="button" class="dmain" data-open="' + h(c.id) + '"><b>' + h(c.full_name) + '</b><span>' + nqPill(c) + pill +
    (c.stars ? '<i class="stars-sm">' + '★'.repeat(Number(c.stars)) + '</i>' : '') + '</span></button>' +
    '<a class="dic" href="tel:' + h(c.mobile) + '" aria-label="Call">' + icon('phone', 18) + '</a>' +
    (na ? '<a class="dic" data-na="1" data-send="noanswer" data-via="' + via + '" href="' + h(msgUrl(c, msgNoAnswer(c))) + '" target="_blank" rel="noopener" aria-label="We tried calling you">' + icon('chat', 18) + '</a>' : '') +
    '<button type="button" class="dgo" data-out="1">' + (x.k === 'log' ? 'Outcome' : 'Update') + '</button></div>';
}
/** "today 14:00", "tomorrow 14:00", "Mon 14:00": short enough for a row. */
function whenShort(ts) {
  const d = String(ts).slice(0, 10), t = String(ts).slice(11, 16), today = S.me.today;
  return (d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : d > today && d <= addDays(today, 6) ? DAYS[D(d).getUTCDay()] : fmt(d)) + ' ' + t;
}
/** Mine → Day 1: your starters with a Day 1 still to come (today included), by day. */
function myDay1() {
  if (!S.me) return [];
  const r = S.academy || {}, today = r.today || S.me.today, by = {};
  // The Day 1 list, with this and last week's lists on top: someone booked a minute ago shows straight away
  const cw = weekEndingOf(today), all = myCands((r.items || []).concat((S.data[addDays(cw, -7)] || {}).items || [], (S.data[cw] || {}).items || []));
  all.filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected' && c.academy_date >= today && c.day1_status !== 'dropped')
    .forEach(c => { (by[c.academy_date] = by[c.academy_date] || []).push(c); });
  return Object.keys(by).sort().map(k => ({ date: k, list: by[k].sort((a, b) => a.full_name.localeCompare(b.full_name)) }));
}
function d1Row(c) {
  const via = c.no_whatsapp ? 'sms' : 'whatsapp';
  let pill, act = '';
  if (c.day1_status === 'arrived') pill = '<span class="pill green">🎉 Arrived</span>';
  else if (c.day1_status === 'no_show') pill = '<span class="pill red">No-show</span>';
  else if (c.admin_status === 'pending') pill = '<span class="pill red">Awaiting admin</span>';
  else if (!c.offer_sent_at && !c.academy_confirmed_at) {
    pill = '<span class="pill red">📲 Day 1 details not sent</span>';
    if (c.welcome_url) act = '<a class="dgo" data-send="offer" data-via="' + via + '" href="' + h(msgUrl(c, msgAcademy(c))) + '" target="_blank" rel="noopener">🎉 Send</a>';
  } else if (c.academy_confirmed_at) pill = '<span class="pill green">✅ Confirmed</span>';
  else {
    pill = '<span class="pill amber">⏳ Not confirmed yet' + (remindedToday(c) ? ' · reminded' : '') + '</span>';
    act = '<a class="dgo wa" data-remind="' + h(c.id) + '" data-via="' + via + '" href="' + h(msgUrl(c, msgDay1Reminder(c))) + '" target="_blank" rel="noopener">' + icon('chat', 16) + 'Remind</a>';
  }
  return '<div class="drow" data-for="' + h(c.id) + '">' + avatar(c) + '<button type="button" class="dmain" data-open="' + h(c.id) + '"><b>' + h(c.full_name) + '</b><span>' + pill + '</span></button>' + act + '</div>';
}
/** This week's outcomes, one line each: booked first, then the ones still open, then the rest. */
function outRank(c) {
  if (c.outcome === 'Academy booked') return 0;
  if (wantsCb(c.outcome) || c.outcome === 'No answer') return 1;
  if (!c.outcome && c.rag !== 'W' && counted(c)) return 2;
  if (!counted(c)) return 3;
  return 4;
}
function outPill(c) {
  if (!counted(c)) return '<span class="pill">⏳ Not rated yet</span>';
  if (!c.outcome && c.rag !== 'W' && c.admin_status !== 'pending') return '<span class="pill red">📞 No outcome yet</span>';
  return statusPill(c);
}
/** "Zehra, Omar, Parishka · student visa": who doesn't count and why, short. */
function foldWhy(list) {
  const why = c => { const r = String(c.pay_reason || c.non_qual || ''), m = /^Not eligible[^:]*: (.*)$/.exec(r);
    return m ? m[1].replace(/\s*\(.*\)\s*/g, '').toLowerCase() : /^Under 18/.test(r) ? 'under 18' : /^Visa expired/.test(r) ? 'visa expired' : /^Repeat/.test(r) ? 'repeat' : /^Removed/.test(r) ? 'removed by admin' : r.split(' ').slice(0, 3).join(' ').toLowerCase(); };
  const ws = list.map(why), same = ws.every(w => w === ws[0]);
  return same ? list.map(c => c.first_name).join(', ') + (ws[0] ? ' · ' + ws[0] : '') : list.map((c, i) => c.first_name + (ws[i] ? ' (' + ws[i] + ')' : '')).join(', ');
}

// ───── All (admin) ─────
function viewAll(quiet) {
  const d = want(S.week);
  const F = {
    all: ['All', () => true],
    call: ['Needs outcome', c => !c.outcome && !c.non_qual && c.rag !== 'W'],
    pending: ['Awaiting admin', c => c.admin_status === 'pending'],
    red: ['Red flags', c => c.flags.some(f => f.level === 'red')],
    nq: ['Non-qualifiers', c => notCounting(c)],  // = Today's Non-qual: not eligible, a repeat, removed by admin
    walk: ['Walk outs', c => c.rag === 'W'],
    nobooker: ['No booker', c => !c.booker_id],
    late: ['Late', c => !!c.outcome_late],
  };
  let body;
  if (!d) body = skeleton();
  else {
    const items = d.items.filter(F[S.filter][1]);
    body = (isAdmin() ? '<button class="btn ghost block" id="weekPdf" style="margin:2px 0 12px">📄 Appointments w/e ' + h(fmt(S.week)) + ' (PDF)</button>' : '') +
      '<div class="chips scroll fchips" id="flt">' + Object.keys(F).map(k => '<button class="chip' + (S.filter === k ? ' on' : '') + '" data-f="' + k + '">' + F[k][0] + ' <b>' + d.items.filter(F[k][1]).length + '</b></button>').join('') + '</div>' +
      (items.length ? groupByDate(items) : empty('✨', 'Nothing here.'));
  }
  const page = paint('All', '<div class="search"><input type="search" id="q" placeholder="Search name, mobile or email" value="' + h(S.q || '') + '"></div><div id="sr"></div>' + weekNav() + body, quiet);
  bindItems(page); bindWeekNav();
  const wp = document.getElementById('weekPdf');
  if (wp) wp.onclick = () => { const x = want(S.week); if (x) savePdf(weekPdf(S.week, x.items), weekPdfName(S.week) + '.pdf'); };
  page.querySelectorAll('#flt .chip').forEach(b => { b.onclick = () => { S.filter = b.dataset.f; render(true); }; });
  let t;
  const q = document.getElementById('q');
  const run = () => {
    const sr = document.getElementById('sr');
    if ((S.q || '').trim().length < 2) { sr.innerHTML = ''; return; }
    call('search', { q: S.q }).then(r => { sr.innerHTML = '<div class="list">' + (r.items.length ? r.items.map(c => item(c, true)).join('') : '<p class="muted">No matches.</p>') + '</div>'; bindItems(sr); });
  };
  q.oninput = e => { S.q = e.target.value; clearTimeout(t); t = setTimeout(run, 300); };
  if (S.q) run();
}

// ───── Recruitment incentive (leaderboard). Bookers only: admins don't earn it, so they're not on it. ─────
function viewPay(quiet) {
  const d = want(S.week);
  let body;
  if (!d) body = skeleton(5);
  else {
    const p = d.pay;
    const rows = p.rows.filter(r => r.attended > 0 || isAdmin());
    // r.admin: an admin whose appointments have a row of their own (Jess's from the Indeed sessions, Angad 17 Dec): counted, never a target
    const earn = rows.filter(r => !r.admin), hit = earn.filter(r => r.net >= p.target).length, rankOf = r => earn.indexOf(r);
    const late = rows.reduce((n, r) => n + r.late, 0), missing = rows.reduce((n, r) => n + r.missing, 0);
    // Attended this week = the Friday poster's weekly total and the PDF's: the bookers' net, plus anyone booked by an admin
    // (no incentive) or with no booker yet. Under the list, the sum that gets there (Angad, 26 Oct: the numbers add up).
    const wk = (d.items || []).filter(c => counted(c) && !c.pay_reason), onBoard = {}; p.rows.forEach(r => { onBoard[r.booker_id] = 1; });
    const byAdmin = wk.filter(c => c.booker_id && !onBoard[c.booker_id]).length, noBk = wk.filter(c => !c.booker_id).length, bookersNet = rows.reduce((n, r) => n + r.net, 0);
    body = (isAdmin() ? '<div class="hero">' + FX + '<div class="label">Team this week</div>' + kpis([[wk.length, 'Attended'], [hit + '/' + earn.filter(r => r.attended).length, 'Hit ' + p.target],
      [late, 'Late', late > 0], [missing, 'No outcome', missing > 0]]) + '</div>' +
      '<button class="btn ghost block" id="payPdf" style="margin:12px 0">📄 Appointments total w/e ' + h(fmt(S.week)) + ': per BA per day (PDF)</button>' : '') +
      '<div class="list">' + (rows.length ? rows.map((r, i) => '<div class="payrow' + (r.admin ? ' payadmin' : '') + '" data-i="' + i + '"><div class="rank' + (!r.admin && rankOf(r) < 3 && r.net ? ' top' + (rankOf(r) + 1) : '') + '">' + (r.admin ? '·' : rankOf(r) + 1) + '</div>' +
        '<div class="main"><div class="name">' + h(r.name) + ' <span class="co ' + h(r.company) + '">' + h(r.company) + '</span></div>' +
        (r.admin ? '' : '<div class="bar' + (r.net >= p.target ? ' done' : '') + '"><i style="width:' + Math.min(100, r.net / p.target * 100) + '%"></i></div>') +
        '<div class="pills">' + (r.admin ? '<span class="pill blue">Indeed · no incentive</span>' : '') + (r.late ? '<span class="pill amber">' + r.late + ' late</span>' : '') + (r.missing ? '<span class="pill red">' + r.missing + ' no outcome</span>' : '') + '<span class="pill">' + r.attended + ' checked in</span></div>' +
        '<div class="small muted excl" hidden>' + (r.excluded.length ? r.excluded.map(x => h(x.name) + ': ' + h(x.why)).join('<br>') : 'Nothing excluded') + '</div></div>' +
        '<div class="net"><b>' + r.net + '</b>' + (r.admin ? '' : '<span>/' + p.target + '</span>') + '</div></div>').join('') : empty('💷', 'No appointments this week.')) + '</div>' +
      (isAdmin() && (byAdmin || noBk) ? '<p class="small addsup" id="paySum">Bookers ' + bookersNet + (byAdmin ? ' + booked by admins ' + byAdmin : '') + (noBk ? ' + no booker yet ' + noBk : '') + ' = <b>' + wk.length + ' attended</b></p>' : '') +
      '<p class="hint">Net ' + p.target + ' attended, Mon–Fri, rated by the presenter. Doesn\'t count: under 18, not eligible to work self-employed, seen in the last 6 months, removed by admin (a walk out still counts). ' +
        (isAdmin() ? 'Admins don\'t earn the incentive, so people you book aren\'t on here' + (rows.some(r => r.admin) ? ', except ' + rows.filter(r => r.admin).map(r => firstOf(r.name)).join(' and ') +
          ', whose appointments (the Indeed sessions\') have a row of their own, with no target' : '') + '. ' : '') + 'Tap a row for details. Outcomes due ' + fmtTs(p.deadline) + '.</p>' +
      (p.unassigned.length ? '<div class="section-h">No confirmed booker <span>' + p.unassigned.length + '</span></div><div class="list">' + p.unassigned.map(x => '<button class="item" data-id="' + h(x.id) + '"><span class="av">?</span><div class="main"><div class="name">' + h(x.name) + '</div><div class="sub">Typed "' + h(x.typed || '—') + '" · tap to assign</div></div><span class="chev">›</span></button>').join('') + '</div>' : '') +
      (isAdmin() ? showupCard(p.showup) + presenterFunnel(d.items || []) : '');
  }
  const page = paint('Appts Attended', weekNav() + body, quiet);
  bindItems(page); bindWeekNav();
  const pp = document.getElementById('payPdf');
  if (pp) pp.onclick = () => { const x = want(S.week); if (x) savePdf(payPdf(S.week, x), payPdfName(S.week) + '.pdf'); };
  page.querySelectorAll('.payrow').forEach(r => { r.onclick = () => { const x = r.querySelector('.excl'); x.hidden = !x.hidden; }; });
}

// ───── Who ran the presentation: what they said on their evaluation, else whoever rated them in the room ─────
/** The presenter we credit for this person: their evaluation answer (unless "Not sure"), else the presenter who rated them. */
function presenterOf(c) { return c.presented_by && c.presented_by !== 'Not sure' ? c.presented_by : c.presenter_name || ''; }
/** "🏢 Joining JUSS · HF" under "booked by", when the company they're joining isn't their booker's (placed in the other
 *  campaign on Day 1, or their booking's): their messages, welcome page and welcome email come from it. */
function joinLine(c) {
  const co = brandCo(c);
  if (co === (c.company === 'JUSS' ? 'JUSS' : 'LINK')) return '';
  return '<div class="small" id="joinco">🏢 Joining <span class="co ' + co + '">' + co + '</span>' + (['FR', 'HF', 'TMM'].indexOf(c.campaign) >= 0 ? ' · ' + c.campaign : '') +
    ' · messages and welcome email from ' + brandOf(c) + '</div>';
}
/** "🎤 Presentation by Nathan Mcgrath" under "booked by", with the room rater if that's someone else. */
function presentedLine(c) {
  const said = c.presented_by && c.presented_by !== 'Not sure' ? c.presented_by : '', rater = c.presenter_name || '';
  if (!said && !rater) return c.presented_by === 'Not sure' ? '<div class="muted small">🎤 Presentation: they weren\'t sure who ran it</div>' : '';
  return '<div class="muted small">🎤 Presentation by <b>' + h(said || rater) + '</b>' + (said && rater && normName(said) !== normName(rater) ? ' · rated by ' + h(rater) : '') + '</div>';
}
// ───── Who sent what and when: the Day 1 details, thank-you, welcome email and reminder ─────
const VIA_LABEL = { whatsapp: 'WhatsApp', sms: 'Text', email: 'Email' };
/** "<b>Fiza Iqbal</b> · Thu 15 Oct 16:03 · LINK · WhatsApp" (whatever's known: sends from before this was recorded have no company or channel). */
function sentInfo(by, at, via, co) { return [by ? '<b>' + h(by) + '</b>' : '', fmtTs(at), co ? h(co) : '', VIA_LABEL[via] || ''].filter(Boolean).join(' · '); }
/** "sent by <b>Fiza Iqbal</b> · Thu 15 Oct 16:03 · LINK · WhatsApp" ("sent Thu 15 Oct 16:03 · LINK" until the new Google code has filled in who). */
function sentBy(by, at, via, co) { return (by ? 'sent by ' : 'sent ') + sentInfo(by, at, via, co); }
function offerBy(c) { return sentBy(c.offer_by, c.offer_sent_at, c.offer_via, c.offer_co || brandCo(c)); }
function offerInfo(c) { return sentInfo(c.offer_by, c.offer_sent_at, c.offer_via, c.offer_co || brandCo(c)); }
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
/** Under "booked by" on their page: who sent the BA Academy Day 1 details and when, or that nobody has yet. */
function day1SentLine(c) {
  if (c.outcome !== 'Academy booked' || c.admin_status === 'pending' || c.admin_status === 'rejected') return '';
  return c.offer_sent_at ? '<div class="muted small" id="d1sent">🎉 Day 1 details ' + offerBy(c) + '</div>'
    : '<div class="small" id="d1sent" style="color:var(--red)">🎉 Day 1 details not sent yet</div>';
}
/** Every message they've been sent, who by and when (in the Outcome section). */
function sentList(c) {
  const rows = [
    ['💬 Thank-you' + (c.non_qual ? ' (non-qualifier)' : ''), c.thanks_sent_at, sentInfo(c.thanks_by, c.thanks_sent_at, c.thanks_via, c.thanks_co)],
    ['🎉 BA Academy Day 1 details', c.offer_sent_at, offerInfo(c)],
    ['🚀 Welcome email', c.onboard_email_at, sentInfo(c.onboard_email_by, c.onboard_email_at, 'email', '')],
    ['📲 Day 1 reminder', c.day1_reminded_at, sentInfo(c.day1_reminded_by, c.day1_reminded_at, '', '')],
  ].filter(r => r[1]);
  const notYet = c.outcome === 'Academy booked' && !c.offer_sent_at && !c.academy_confirmed_at && c.admin_status !== 'pending' && c.admin_status !== 'rejected';
  if (!rows.length && !notYet) return '';
  return '<div class="sentlist"><div class="sl-h">📨 Messages sent</div>' + rows.map(r => '<div class="sl-r"><span>' + r[0] + '</span><div>' + r[2] + '</div></div>').join('') +
    (notYet ? '<div class="sl-r no"><span>🎉 BA Academy Day 1 details</span><div>Not sent yet</div></div>' : '') + '</div>';
}
/** Sends on their way to Google (SENDING, next to upsert): kept on top of anything Google answers before it has them (the LINK / JUSS switch can answer first). */
function sendingOver(c) {
  const p = SENDING[c.id]; if (!p) return c;
  Object.keys(p).forEach(k => Object.assign(c, p[k]));
  sentClear(c.id);
  return c;
}
/** Google has the send. Let go once nothing else for them is still on its way either (the LINK / JUSS save can answer after it). */
function sentDone(id, kind) { SENT_DONE[id + '|' + kind] = true; sentClear(id); }
function sentClear(id) {
  const p = SENDING[id]; if (!p || pendingIds().indexOf(id) >= 0) return;
  Object.keys(p).forEach(k => { if (SENT_DONE[id + '|' + k]) { delete p[k]; delete SENT_DONE[id + '|' + k]; } });
}
// ───── Call log: every response logged on the call, not just the latest ─────
/** [{at, by, o, d, late, n}], newest first. Saved by the Google code; before that version, just the latest outcome. */
function callLog(c) {
  let l = []; try { l = JSON.parse(c.outcome_log || '[]'); } catch (e) { l = []; }
  if (!Array.isArray(l)) l = [];
  const min = t => String(t || '').slice(0, 16);  // a save still on its way to Google isn't in the log yet
  if (c.outcome && c.outcome_at && !l.some(e => min(e.at) === min(c.outcome_at))) {
    l = l.concat([{ at: min(c.outcome_at), by: c.outcome_by, o: c.outcome, d: c.academy_date, cb: wantsCb(c.outcome) ? c.callback_at : '', late: c.outcome_late ? 1 : 0, n: c.outcome_notes }]);
  }
  return l.reverse();
}
/** Who closed them (Angad, 25 Oct: "after Booked by, Closed by"): whoever logged "Academy booked" on the call, newest first
 *  (their call log), else whoever logged the outcome. */
function closedBy(c) {
  const e = callLog(c).filter(x => x.o === 'Academy booked')[0];
  return (e && e.by) || (c.outcome === 'Academy booked' && c.outcome_by) || '';
}
function callLogHtml(c) {
  return '<div class="sentlist calllog"><div class="sl-h">📞 Call log</div>' + callLog(c).map((e, i) =>
    '<div class="sl-r' + (i ? ' old' : '') + '"><span>' + (i ? '' : '<b>') + h(e.o) + (e.o === 'Academy booked' && e.d ? ' · Day 1 ' + fmt(e.d) : '') + (e.cb ? ' · call back ' + fmtTs(e.cb) : '') + (i ? '' : '</b>') + '</span>' +
    '<div>' + sentInfo(e.by, e.at, '', '') + (e.late ? ' · <b style="color:var(--amber)">LATE</b>' : '') + '</div>' +
    (e.n ? '<p class="sl-n">' + h(e.n) + '</p>' : '') + '</div>').join('') + '</div>';
}
/** Straight away on this phone, on every copy of them (lists, Chase, Day 1): who sent it, when, how, as which company. The Google code saves the same. */
function noteSent(id, kind, via, co) {
  const c0 = findCand(id); if (!c0) return null;
  const at = londonNow(), by = S.me.user.name, as = co || brandCo(c0), f = {};
  if (kind === 'offer') Object.assign(f, { offer_sent_at: at, offer_by: by, offer_via: via, offer_co: as });
  if (kind === 'thanks') Object.assign(f, { thanks_sent_at: at, thanks_by: by, thanks_via: via, thanks_co: as });
  if (via !== 'whatsapp') f.no_whatsapp = 'TRUE';
  (SENDING[id] = SENDING[id] || {})[kind] = f; delete SENT_DONE[id + '|' + kind];
  Object.keys(S.data).map(k => S.data[k].items).concat(S.chase ? [S.chase.items] : [], S.academy ? [S.academy.items] : [])
    .forEach(l => l.forEach(x => { if (x.id === id) Object.assign(x, f); }));
  saveCache();
  return findCand(id);
}
/** Pay tab (admins): each presenter's week, start to finish: in the room → evaluated → Academy booked → started (arrived on Day 1). */
function presenterFunnel(items) {
  const m = {}, unknown = { n: 0 };
  items.filter(c => c.eval_at || inRoom(c)).forEach(c => {
    const who = presenterOf(c);
    const r = who ? (m[normName(who)] = m[normName(who)] || { name: who, n: 0, ev: 0, booked: 0, started: 0 }) : unknown;
    r.n++;
    if (who) { if (c.eval_at) r.ev++; if (c.outcome === 'Academy booked' && c.admin_status !== 'rejected') r.booked++; if (c.day1_status === 'arrived') r.started++; }
  });
  const rows = Object.keys(m).map(k => m[k]).sort((a, b) => b.booked - a.booked || b.n - a.n || a.name.localeCompare(b.name));
  if (!rows.length) return '';
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
  return '<div class="section-h">🎤 Presenters this week <span>' + rows.length + '</span></div><div class="list">' + rows.map(r =>
    '<div class="trow pres-row"><div class="main"><div class="name">' + h(r.name) + '</div>' +
      '<div class="pills"><span class="pill">' + r.n + ' in the room</span><span class="pill">' + r.ev + ' evaluated</span><span class="pill green">' + r.booked + ' booked</span><span class="pill' + (r.started ? ' green' : '') + '">' + r.started + ' started</span></div></div>' +
      '<div class="net"><b>' + pct(r.booked, r.n) + '</b><span>booked</span></div></div>').join('') + '</div>' +
    '<p class="hint">Who ran it: what each person picked on their evaluation, or whoever rated them in the room.' + (unknown.n ? ' ' + unknown.n + ' not known yet (not rated, no answer).' : '') +
    ' Started = arrived on Day 1. Same week as the appointments above.</p>';
}

// ───── Bulletins (admins): the daily stats poster and the weekly top 5, shared to WhatsApp in one tap ─────
const BULL_DEFAULTS = { mission: '200', tag: '#PLAN1', cash: '50' };
/** BAR = BA Referral: a BA referred a friend (refer a friend → friend does 10 sign-ups → £100). Picked by the candidate at check-in. */
function isBar(c) { return /BA referral|^Friend \/ referral$/i.test(c.source || ''); }
const TAGLINE = 'Great energy today, team! Let\'s keep the momentum rolling!';
const TAGLINE_FRI = 'Great energy today, team! Let\'s keep the momentum rolling over the weekend ready for a big week next week!!';
function inRoom(c) { return c.in_room === true || c.in_room === 'TRUE'; }
function joinAnd(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
/** Attended, for the stats: rated in the room by the presenter, or a non-qualifier. They came, and are often not rated (the
 *  team speaks to them instead), so they went missing from the stats (Angad, 20 Oct). */
function counted(c) { return inRoom(c) || !!c.non_qual; }
/** A non-qualifier on the poster and in Today's summary, so both show the same number: came in but doesn't count (not
 *  eligible, a repeat, removed by admin). A presenter's view of someone else's candidate only knows "no rating needed". */
function notCounting(c) { return c.limited ? noRating(c) || !!c.not_counting : counted(c) && !!c.pay_reason; }
/** Poster numbers, on the same rules as the recruitment incentive: rated by the presenter (or a non-qualifier), Mon–Fri,
 *  and only people who count. "First appointments attended" and the Friday weekly total leave the non-qualifiers out:
 *  they have their own bubble (Angad, 26 Oct). And they're the field bookers' only: the office's are left off (next). */
const HYRRE_BOOKER_ID = 'hyrremegan';  // = HYRRE_BOOKER_ID in Code.gs
/** The office's appointments aren't on the bulletins at all (Angad, 19 Nov: "the office appointments should go off the bulletin
 *  that we post daily and weekly"; 20 Nov: "office stats should not appear as well. That means Christy or Megan. Daily, weekly,
 *  and half weekly bulletins"). Office = booked by an admin, by OFFICE_BOOKERS (Christie) or by Megan (Hyrre's AI caller, who
 *  showed as "Office" from 28 Oct until then): the app's one "Office", as in the Day 1 results. Not named, and not counted in
 *  any number on a poster (attended, non-qualifiers, walk outs, the week's and the midweek's totals). So a poster's numbers are
 *  Today's and Appts Attended's minus the office's; the bulletin screen says how many were left off. */
function officeAppt(c) { return (!!c.office || c.booker_id === HYRRE_BOOKER_ID) && !bulletinNotOffice(c); }
/** An admin whose appointments are on the bulletins all the same (Angad, 16 Dec 2026: the Indeed sessions' appointments are Jess's,
 *  "for the bulletin, for everywhere"), from the week the server says (BULLETIN_NOT_OFFICE in Code.gs). Only the bulletins. */
// …and until the day the server says, when there is one (Jess: off the bulletins again from Mon 21 Dec, Angad's "moving forward"). One line:
// the main suite reads it from this file
function bulletinNotOffice(c) { const d = String(c.attended_date || ''); return ((S.me && S.me.bulletinNotOffice) || []).some(e => e.id === c.booker_id && d >= e.since && (!e.until || d <= e.until)); }
function bulletinNumbers(items, day, prevItems) {
  const we = weekEndingOf(day), week = [6, 5, 4, 3, 2].map(n => addDays(we, -n)), midDays = week.slice(0, 3);  // midweek = Mon, Tue, Wed
  const field = items.filter(c => !officeAppt(c)), off = items.filter(c => counted(c) && officeAppt(c));
  const att = field.filter(counted), today = att.filter(c => c.attended_date === day), inWeek = att.filter(c => week.indexOf(c.attended_date) >= 0);
  const mid = inWeek.filter(c => midDays.indexOf(c.attended_date) >= 0), prevAtt = (prevItems || []).filter(c => counted(c) && !officeAppt(c));
  // What the office had on the same days: left off the poster, shown on the screen so the numbers can be squared with Today
  const offOf = days => { const l = off.filter(c => days.indexOf(c.attended_date) >= 0); return { attended: l.filter(c => !c.pay_reason).length, nonQual: l.filter(notCounting).length }; };
  // First names, unless two people on the team share one (then the full name)
  const firsts = {};
  (S.users || []).map(u => u.name).concat(items.map(c => c.booker_name)).forEach(n => { if (n) { const f = n.split(' ')[0].toLowerCase(); (firsts[f] = firsts[f] || {})[n] = 1; } });
  const short = n => (Object.keys(firsts[n.split(' ')[0].toLowerCase()] || {}).length > 1 ? n : n.split(' ')[0]);
  const tally = list => {
    const m = {};
    list.forEach(c => {
      if (c.pay_reason || !c.booker_name) return;
      const k = c.booker_id || c.booker_name, r = (m[k] = m[k] || { key: k, name: short(c.booker_name), n: 0, bars: 0, office: !!c.office });  // office: Jess, who's on the posters but, an admin, doesn't earn the incentive
      r.n++; if (isBar(c)) r.bars++;
    });
    return Object.keys(m).map(k => m[k]).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  };
  const noBooker = list => list.filter(c => !c.pay_reason && !c.booker_name).length;
  const bars = list => tally(list).filter(r => r.bars).sort((a, b) => b.bars - a.bars);
  return {
    day: day, weekday: D(day).getUTCDay(), target: (S.me && S.me.payTarget) || 5,
    attended: today.filter(c => !c.pay_reason).length, nonQual: today.filter(notCounting).length, walkOuts: today.filter(c => c.rag === 'W').length,
    unrated: field.filter(c => c.attended_date === day && !counted(c)).length,
    noBooker: noBooker(today), weekNoBooker: noBooker(inWeek), midNoBooker: noBooker(mid),
    office: offOf([day]), weekOffice: offOf(week), midOffice: offOf(midDays),
    today: tally(today), week: tally(inWeek), weekAttended: inWeek.filter(c => !c.pay_reason).length,
    mid: tally(mid), midAttended: mid.filter(c => !c.pay_reason).length, midUnrated: field.filter(c => midDays.indexOf(c.attended_date) >= 0 && !counted(c)).length,
    bars2w: bars(inWeek.concat(prevAtt)), barsMid: bars(mid.concat(prevAtt)), twoWeeksKnown: !!prevItems,
  };
}
function bulletinWording(n) {
  const close = n.week.filter(r => !r.office && r.n === n.target - 1).map(r => r.name), top = n.week.filter(r => r.n >= 2)[0];  // 1 isn't on the bulletin
  return {
    tagline: n.weekday === 5 ? TAGLINE_FRI : TAGLINE,
    msgs: [
      (n.week.some(r => !r.office && r.n >= n.target) ? 'Well done to those who hit qualified for the weekly recruitment incentive!' : 'The weekly recruitment incentive is still up for grabs!') +
        (close.length ? ' Great effort {' + joinAnd(close) + '}, so close!' : ''),
      n.bars2w.length ? 'Big shout out to {' + n.bars2w[0].name + '} shooting for the BAR incentive after having {' + n.bars2w[0].bars + ' BAR' + (n.bars2w[0].bars > 1 ? 's' : '') + '} over the past ' + (n.twoWeeksKnown ? '2 weeks' : 'week') + '!!'
        : top ? 'Big shout out to {' + top.name + '} leading the way with {' + top.n + '} this week!!' : 'Big shout out to everyone booking this week!!',
      'Let\'s have a big Monday next week\nhave a great weekend team!!',
    ],
  };
}
/** The midweek bulletin (Angad, 19 Nov: "I need a midweek bulletin. So from the appointments from Monday, Tuesday & Wednesday"):
 *  the Week top 5's poster and rules (2 and above, nobody from the office) on Monday to Wednesday's appointments, with what's
 *  attended so far and two days left to hit the incentive. */
function midweekWording(n) {
  const hit = n.mid.filter(r => !r.office && r.n >= n.target).map(r => r.name), close = n.mid.filter(r => !r.office && r.n === n.target - 1).map(r => r.name), top = n.mid.filter(r => r.n >= 2)[0];
  return {
    tagline: TAGLINE,
    msgs: [
      (hit.length ? 'Already qualified for the weekly recruitment incentive: {' + joinAnd(hit) + '}!!' : 'The weekly recruitment incentive is still up for grabs!') +
        (close.length ? ' {' + joinAnd(close) + '} just {1} away!' : ''),
      n.barsMid.length ? 'Big shout out to {' + n.barsMid[0].name + '} shooting for the BAR incentive after having {' + n.barsMid[0].bars + ' BAR' + (n.barsMid[0].bars > 1 ? 's' : '') + '} over the past ' + (n.twoWeeksKnown ? '2 weeks' : 'week') + '!!'
        : top ? 'Big shout out to {' + top.name + '} leading the way with {' + top.n + '} so far this week!!' : 'Big shout out to everyone booking this week!!',
      'Two days left to hit {' + n.target + '}!\nLet\'s have a big Thursday and Friday team!!',
    ],
  };
}
const BULL_KINDS = [['daily', '📊 Daily'], ['midweek', '📈 Midweek'], ['weekly', '🏆 Week top 5']];
function viewBulletin() {
  const day = S.params.day || S.day, kind = BULL_KINDS.some(k => k[0] === S.params.kind) ? S.params.kind : 'daily';
  const we = weekEndingOf(day), d = want(we), prev = kind !== 'daily' ? want(addDays(we, -7)) : null;
  if (!S.users && !S.usersAsked) { S.usersAsked = true; fetchWeek(we, { withUsers: true }).then(() => { if (S.view === 'bulletin') render(true); }).catch(() => {}); }
  const seg = '<div class="seg bullseg" id="bkind">' + BULL_KINDS.map(k => '<button data-k="' + k[0] + '" class="' + (kind === k[0] ? 'on' : '') + '">' + k[1] + '</button>').join('') + '</div>';
  const mon = addDays(we, -6), days = [0, 1, 2, 3, 4].map(i => addDays(mon, i)), today = S.me.today;
  const dayBar = '<div class="daybar"><button class="iconbtn" id="bwprev" aria-label="Previous week">‹</button>' +
    (kind === 'daily' ? days.map(x => '<button class="dchip' + (x === day ? ' on' : '') + '" data-d="' + x + '"' + (x > today ? ' disabled' : '') + '><b>' + DAYS[D(x).getUTCDay()] + '</b><span>' + Number(x.slice(8)) + '</span></button>').join('')
      : '<div class="dweek">' + (kind === 'midweek' ? 'Mon to Wed · w/e ' : 'Week ending ') + h(fmt(we)) + '</div>') +
    '<button class="iconbtn" id="bwnext" aria-label="Next week"' + (addDays(mon, 7) > today ? ' disabled' : '') + '>›</button></div>';
  if (!window.JLBulletin) return paint('Bulletin', '<div class="err">Bulletins work in the installed app. Open it from your home-screen icon.</div>', false, true);
  if (!d) return bindBullSeg(paint('Bulletin', seg + dayBar + skeleton(3), false, true), day);
  const n = bulletinNumbers(d.items, day, prev && prev.items);
  const key = kind + day + (prev ? '+' : '');
  // Fresh wording when the day/kind changes, or once last week's numbers arrive (unless already edited)
  if (!S.bull || (S.bull.key !== key && !(S.bull.edited && S.bull.key.replace('+', '') === key.replace('+', '')))) S.bull = Object.assign({ key: key }, kind === 'midweek' ? midweekWording(n) : bulletinWording(n));
  const o = Object.assign({}, BULL_DEFAULTS, store.get('bullOpts') || {});
  const barSet = () => { const ov = (store.get('barTags') || {})[day] || {}; const m = {}; n.today.forEach(r => { m[r.key] = r.key in ov ? ov[r.key] : r.bars > 0; }); return m; };
  const bar = barSet();
  const warn = [], pick = (a, b, c) => (kind === 'daily' ? a : kind === 'midweek' ? b : c), wed = addDays(mon, 2);
  // The midweek is Monday to Wednesday: opened before Wednesday it's what's in so far, and says so
  if (kind === 'midweek' && today < wed) warn.push('⚠️ Wednesday isn\'t in yet: this is ' + (today === mon ? 'Monday' : 'Monday and Tuesday') + ' so far.');
  if (pick(n.unrated, n.midUnrated, 0)) warn.push('⚠️ ' + pick(n.unrated, n.midUnrated, 0) + ' checked in ' + (kind === 'midweek' ? 'Monday to Wednesday ' : '') + 'but not rated by the presenter yet, so not counted.');
  if (pick(n.noBooker, n.midNoBooker, n.weekNoBooker)) warn.push('⚠️ ' + pick(n.noBooker, n.midNoBooker, n.weekNoBooker) + ' with no confirmed booker, so nobody\'s credited for them. Assign them in Appts Attended.');
  // The office's appointments aren't on the bulletin (Angad, 19 + 20 Nov). Said here, with how many, so the poster's numbers
  // can be squared with Today and Appts Attended (which count everyone).
  const off = pick(n.office, n.midOffice, n.weekOffice);
  if (off.attended + off.nonQual) warn.push('🏢 Not on the bulletin: the office\'s ' + off.attended + ' attended' + (off.nonQual ? ' and ' + off.nonQual + ' non-qualifier' + (off.nonQual === 1 ? '' : 's') : '') +
    pick(' today', ', Monday to Wednesday', ' this week') + '. Today and Appts Attended still count them.');
  const field = (id, label, val, area) => '<label class="q">' + label + '</label>' + (area ? '<textarea id="' + id + '" rows="2">' + h(val) + '</textarea>' : '<input type="text" id="' + id + '" value="' + h(val) + '">');
  const edit = '<details class="card" id="bedit"><summary><b>✏️ Edit wording</b> <span class="small muted">· optional</span></summary>' +
    (kind === 'daily'
      ? field('btag', 'Message under the date', S.bull.tagline, true) +
        (n.today.some(r => r.n >= 2) ? '<label class="q">(BAR) BA referral</label><p class="hint" style="margin:0 0 8px">Set automatically when the candidate picked "BA referral" at check-in. Tap to change.</p><div class="chips" id="bbar">' + n.today.filter(r => r.n >= 2).map(r => '<button class="chip' + (bar[r.key] ? ' on' : '') + '" data-k="' + h(r.key) + '">' + h(r.name) + '</button>').join('') + '</div>' : '')
      : field('bm0', '🏆 Yellow box', S.bull.msgs[0], true) + field('bm1', '🎯 Blue box', S.bull.msgs[1], true) + field('bm2', '🚀 Green box', S.bull.msgs[2], true) +
        '<p class="hint">Put {curly brackets} around words to colour them.</p>') +
    '<div class="bullopts">' + field('bmis', 'Mission', o.mission) + field('bhash', 'Hashtag', o.tag) + field('bcash', 'Cash £', o.cash) + '</div>' +
    '<button class="btn ghost sm" id="breset" style="margin-top:12px">↺ Reset wording</button></details>';
  const page = paint('Bulletin', seg + dayBar +
    '<div class="bullbtns"><button class="btn wa" id="bshare" disabled>📤 Share to WhatsApp</button><button class="btn ghost" id="bsave" hidden>⬇️ Save</button></div>' +
    (warn.length ? '<div class="card tight small" id="bnotes">' + warn.map(h).join('<br>') + '</div>' : '') +
    '<div class="bullimg"><img id="bimg" alt="Bulletin"><div class="loading" id="bload"><span class="spinner inline"></span> Making your bulletin…</div></div>' + edit, false, true);
  bindBullSeg(page, day);
  const draw = () => {
    // Only the latest drawing lands: tap Tue then Fri quickly and a slow Tue mustn't replace Fri's poster (found 26 Oct)
    const tok = S.bullTok = (S.bullTok || 0) + 1;
    const opts = Object.assign({}, BULL_DEFAULTS, store.get('bullOpts') || {}, { tagline: S.bull.tagline });
    const data = kind === 'daily'
      ? { day: day, weekday: n.weekday, target: n.target, attended: n.attended, nonQual: n.nonQual, walkOuts: n.walkOuts, weekTotal: n.weekday === 5 ? n.weekAttended : null,
          rows: JLBulletin.dailyRows(n.today.map(r => Object.assign({}, r, { bar: !!barSet()[r.key] }))) }
      : kind === 'midweek'
        ? { target: n.target, rows: JLBulletin.weeklyRows(n.mid, n.target), msgs: S.bull.msgs, midTotal: n.midAttended, title: 'MIDWEEK TOP 5 RECRUITERS:',
            sub: 'MONDAY TO WEDNESDAY · {' + n.midAttended + '} APPOINTMENT' + (n.midAttended === 1 ? '' : 'S') + ' ATTENDED' }
        : { target: n.target, rows: JLBulletin.weeklyRows(n.week, n.target), msgs: S.bull.msgs };
    return JLBulletin.load('').then(assets => new Promise(res => {
      const cv = JLBulletin.draw(document.createElement('canvas'), kind, data, opts, assets);
      cv.toBlob(blob => {
        if (S.view !== 'bulletin' || S.bullTok !== tok) return res();
        const name = kind === 'daily' ? 'JL-stats-' + day + '.jpg' : kind === 'midweek' ? 'JL-midweek-' + we + '.jpg' : 'JL-top5-' + we + '.jpg';
        S.bullFile = new File([blob], name, { type: 'image/jpeg' });
        const img = document.getElementById('bimg'), sv = document.getElementById('bsave');
        if (!img) return;
        if (S.bullUrl) URL.revokeObjectURL(S.bullUrl);
        S.bullUrl = URL.createObjectURL(blob);
        img.src = S.bullUrl;
        img.dataset.info = JSON.stringify({ kind: kind, day: kind === 'daily' ? day : we, attended: data.attended, nonQual: data.nonQual, walkOuts: data.walkOuts, weekTotal: data.weekTotal, midTotal: data.midTotal, office: off, rows: data.rows.map(r => r.medal + ' ' + r.name + ' ' + r.n + (r.bar ? ' BAR' : '')) });
        document.getElementById('bload').hidden = true;
        document.getElementById('bshare').disabled = false;
        sv.hidden = false;
        res();
      }, 'image/jpeg', 0.92);
    }));
  };
  let timer = null;
  const redraw = () => { clearTimeout(timer); timer = setTimeout(draw, 250); };
  draw();
  document.getElementById('bshare').onclick = () => {
    const f = S.bullFile;
    if (!f) return;
    if (navigator.canShare && navigator.canShare({ files: [f] })) {
      navigator.share({ files: [f] }).catch(e => { if (e && e.name !== 'AbortError') toast('Couldn\'t open sharing. Use Save image instead.'); });
    } else { savePoster(f, S.bullUrl); toast('Saved. Open WhatsApp and attach the image.'); }
  };
  document.getElementById('bsave').onclick = () => { if (S.bullFile) savePoster(S.bullFile, S.bullUrl); };
  const on = (id, fn) => { const el = document.getElementById(id); if (el) el.oninput = () => { fn(el.value); redraw(); }; };
  on('btag', v => { S.bull.tagline = v; S.bull.edited = true; });
  [0, 1, 2].forEach(i => on('bm' + i, v => { S.bull.msgs[i] = v; S.bull.edited = true; }));
  [['bmis', 'mission'], ['bhash', 'tag'], ['bcash', 'cash']].forEach(f => on(f[0], v => { const x = store.get('bullOpts') || {}; x[f[1]] = v.trim(); store.set('bullOpts', x); }));
  page.querySelectorAll('#bbar .chip').forEach(c => {
    c.onclick = () => {
      const all = store.get('barTags') || {}, k = c.dataset.k;
      all[day] = all[day] || {}; all[day][k] = !barSet()[k];
      Object.keys(all).sort().slice(0, -14).forEach(x => { delete all[x]; });  // keep the last 2 weeks only
      store.set('barTags', all); c.classList.toggle('on', all[day][k]); redraw();
    };
  });
  document.getElementById('breset').onclick = () => { S.bull = null; store.del('bullOpts'); const t = store.get('barTags') || {}; delete t[day]; store.set('barTags', t); render(); };
}
function bindBullSeg(page, day) {
  const go = (d, k) => { S.params = { day: d, kind: k || S.params.kind }; hist('replace', { v: 'bulletin', p: S.params }); render(); };
  page.querySelectorAll('#bkind button').forEach(b => { b.onclick = () => { if (!b.classList.contains('on')) go(day, b.dataset.k); }; });
  page.querySelectorAll('.daybar .dchip').forEach(b => { b.onclick = () => { if (!b.classList.contains('on')) go(b.dataset.d); }; });
  // Week arrows keep the same weekday (Friday → last Friday), never past today
  const wk = n => { let d = addDays(day, n); if (d > S.me.today) d = S.me.today; if (D(d).getUTCDay() === 0) d = addDays(d, -2); else if (D(d).getUTCDay() === 6) d = addDays(d, -1); go(d); };
  const p = page.querySelector('#bwprev'), n = page.querySelector('#bwnext');
  if (p) p.onclick = () => wk(-7);
  if (n) n.onclick = () => wk(7);
  return page;
}

// ───── Team (admin) ─────
function viewTeam() {
  if (!S.users) {
    paint('Team', skeleton(5));
    const id = S.viewId;
    call('listUsers').then(r => { S.users = r.users; saveCache(); if (S.viewId === id) viewTeam(); }).catch(e => toast(e.message));
    return;
  }
  // Only people with access are on the list. Someone deleted who has candidates is only switched off (their past weeks and pay
  // keep their name), so they're folded away under 🔒 Switched off, closed, to switch back on if it was a mistake (Angad, 7 Dec
  // 2026: "I've just deleted a lot of people to take off access. Can you take them off the team list").
  const us = S.users, on = us.filter(u => u.active), off = us.filter(u => !u.active);
  const row = u => '<button class="item" data-u="' + h(u.id) + '"><span class="av co-' + h(u.company) + '">' + h(initials(u.name)) + '</span><div class="main"><div class="name">' + h(u.name) + ' <span class="co ' + h(u.company) + '">' + h(u.company) + '</span>' +
    (u.active ? '' : ' <span class="pill red">No access</span>') + '</div><div class="sub">' + (u.email ? h(u.email) : '<span class="pill amber">Not in the app yet · name only</span>') + '</div>' +
    ((u.aliases || []).length ? '<div class="sub wrap">also: ' + h(u.aliases.join(' · ')) + '</div>' : '') + '<div class="pills">' + u.roles.map(r => '<span class="pill">' + h(r) + '</span>').join('') + '</div></div><span class="chev">›</span></button>';
  const page = paint('Team', '<div class="tiles"><button class="tile hot" id="add"><i>＋</i><b>Add person</b><span>BA (booker, presenter) or admin</span></button>' +
    '<button class="tile" id="slideqr"><i>📲</i><b>Slide QR codes</b><span>Check-in + evaluation</span></button>' +
    '<button class="tile" id="alertsck"><i>🔔</i><b>Alerts check</b><span>Who gets their alerts?</span></button></div>' +
    '<p class="hint" id="teamn">' + on.length + ' people with access. Bookers appear in the check-in type-ahead.</p>' +
    '<div class="list" id="teamon">' + on.map(row).join('') + '</div>' +
    (off.length ? '<details class="card teamoff" id="teamoff"' + (S.teamOff ? ' open' : '') + '><summary><b>🔒 Switched off · ' + off.length + '</b><span>No access. Kept so their past weeks and pay keep their name.</span></summary>' +
      '<div class="list">' + off.map(row).join('') + '</div><p class="hint">Switched off by mistake? Tap them → tick <b>Has access</b> → Save.</p></details>' : ''));
  const fold = page.querySelector('#teamoff');
  if (fold) fold.ontoggle = () => { S.teamOff = fold.open; };
  document.getElementById('add').onclick = () => nav('user', {}, true);
  document.getElementById('slideqr').onclick = () => nav('slideqr', {}, true);
  document.getElementById('alertsck').onclick = () => nav('alerts', {}, true);
  page.querySelectorAll('.item[data-u]').forEach(el => { el.onclick = () => nav('user', { id: el.dataset.u }, true); });
}

function editUser(u) {
  const x = u || { name: '', email: '', company: 'LINK', roles: ['booker'], active: true };
  const page = paint(u ? u.name : 'Add a person', '<div class="card" id="uf">' +
    '<label class="q">Full name</label><input type="text" id="un" value="' + h(x.name) + '">' +
    '<label class="q">Email (used to log in)</label><input type="email" id="ue" value="' + h(x.email) + '" placeholder="Leave blank if they\'re not using the app yet">' +
    '<div class="help" style="margin-top:6px">No email yet? Add them by name: they\'re in the check-in list and credited on the bulletin and incentive straight away. Add their email later and they can log in, with everything already theirs.</div>' +
    '<label class="q">Company</label>' + chips('company', ['LINK', 'JUSS'], x.company) +
    '<div class="help" style="margin-top:6px">Decides which WhatsApp welcome message (LINK or JUSS) they send.</div>' +
    '<label class="q">Other names they use</label><textarea id="ual" class="short" placeholder="One per line, e.g.\nDaniel Thompson\nStones Recruitment\nSophie - Skye Promotions">' + h((x.aliases || []).join('\n')) + '</textarea>' +
    '<div class="help" style="margin-top:6px">Team members or company names candidates might say booked them. A check-in with any of these names is credited to ' + h(x.name ? x.name.split(' ')[0] : 'them') + ' automatically (bulletin, incentive, alerts), and so are the last 2 weeks\' check-ins that typed them.</div>' +
    '<label class="q">Access</label><div class="chips" data-name="roles" data-multi="1">' +
    [['booker', 'Booker'], ['presenter', 'Presenter'], ['admin', 'Admin (adds/removes people, sees everything)'], ['availability', 'Availability (fills in new starters\' days)']].map(r => '<button type="button" class="chip' + (x.roles.indexOf(r[0]) >= 0 ? ' on' : '') + '" data-v="' + r[0] + '">' + r[1] + '</button>').join('') + '</div>' +
    '<div class="help" style="margin-top:8px">Booker or presenter = they log in with <b>BA login</b>. Admin = <b>Admin login</b>.</div>' +
    '<label class="check"><input type="checkbox" id="ua"' + (x.active ? ' checked' : '') + '> Has access (untick to switch off instantly)</label>' +
    '<div id="uerr"></div><button class="btn block" id="usave">Save</button>' +
    (u && u.email && u.active ? '<button class="btn ghost block" id="ucode" style="margin-top:8px">🔑 Show a login code for ' + h(u.name.split(' ')[0]) + '</button><div id="ucodebox"></div>' : '') +
    (u && u.id !== S.me.user.id ? '<button class="btn ghost block" id="udel" style="margin-top:8px;color:var(--red)">Delete person</button>' : '') + '</div>', false, true);
  const uf = page.querySelector('#uf'); bindChips(uf);
  const uc = document.getElementById('ucode');
  if (uc) uc.onclick = () => {
    busy(uc, true, 'Making a code…');
    call('adminCode', { id: u.id }).then(r => {
      busy(uc, false);
      document.getElementById('ucodebox').innerHTML = '<div class="codeshow"><div class="small muted">Login code for ' + h(u.name.split(' ')[0]) + ' · valid 10 minutes</div><div class="code">' + h(r.code) + '</div>' +
        '<p class="small">On their phone: open the app → <b>' + (r.door === 'admin' ? 'Admin login' : 'BA login') + '</b> → type <b>' + h(r.email) + '</b> → tap <b>Already have a code?</b> → type this code → Log in.</p></div>';
    }).catch(ex => { busy(uc, false); showErr(document.getElementById('uerr'), /Unknown action/.test(ex.message) ? 'Paste the new Google code (Code.gs) first.' : ex.message); });
  };
  const typed = () => ({ id: u ? u.id : '', name: document.getElementById('un').value, email: document.getElementById('ue').value, company: chipVal(uf, 'company'), roles: chipVals(uf, 'roles'), active: document.getElementById('ua').checked,
    aliases: document.getElementById('ual').value.split('\n').map(a => a.trim()).filter(String) });
  const doSave = (btn, allowSimilar, over) => {
    busy(btn, true);
    const was = over ? (S.users || []).filter(o => o.id === over.id)[0] : u;
    call('saveUser', { allowSimilar: !!allowSimilar, user: over || typed() })
      .then(saved => {
        S.users = (S.users || []).filter(o => o.id !== saved.id).concat([saved]).sort((a, b) => a.name.localeCompare(b.name));
        if (saved.id === S.me.user.id) { S.me.user = saved; }
        saveCache(); toast((saved.linked ? 'Saved ✓ ' + saved.linked + ' check-in' + (saved.linked > 1 ? 's' : '') + ' that typed their name' + ((saved.aliases || []).length ? ' or other names' : '') + ' now credited to them' : 'Saved ✓') +
          (saved.moved ? ' · this week\'s ' + saved.moved + ' now ' + saved.company : '') +
          (saved.took_email_from ? ' · that email was ' + saved.took_email_from + '\'s (switched off): it\'s ' + saved.name.split(' ')[0] + '\'s now' : ''));
        // Just added (or email changed) and they can log in: stay on their page, ready to show a login code if they're with you
        if (saved.email && saved.active && (!was || String(was.email || '').toLowerCase() !== saved.email.toLowerCase())) {
          S.params = { id: saved.id }; hist('replace', { v: 'user', p: S.params });
          editUser(saved);
          const box = document.getElementById('ucodebox');
          if (box) box.innerHTML = '<div class="flag green" style="margin-top:10px">✅ ' + h(saved.name.split(' ')[0]) + ' is set up. We\'ve emailed them the setup steps. <b>With them now?</b> Tap 🔑 above and they\'re in within a minute, no email needed.</div>';
          return;
        }
        back();
      }).catch(x2 => {
        busy(btn, false);
        const sim = similarOf(x2.message), err = document.getElementById('uerr'), t = typed();
        (u ? Promise.resolve(null) : findOnFile(x2.message, t.name)).then(o => {
        if (!sim && !o) return showErr(err, x2.message);
        // Already on the team: who's on file, what saving would change, and one tap to update them (no hunting in the Team list)
        const ch = o ? fileChanges(o, t) : [], first = o ? h(o.name.split(' ')[0]) : '';
        err.innerHTML = '<div class="flag amber" id="uonfile">' + (sim ? similarText(sim) : '<b>' + h(o.name) + '</b> is already on the team.') +
          (o ? '<div class="small" style="margin-top:6px">On file: ' + h(o.company) + ' · ' + h((o.roles || []).map(r => ROLE_LABEL[r]).join(', ')) + ' · ' + (o.email ? h(o.email) : '<b>no email</b> (can\'t log in)') + (o.active ? '' : ' · access off') + '</div>' +
            (ch.length ? '<div class="small" style="margin-top:4px">Update with what you typed: ' + ch.join(' · ') + '</div><button class="btn block" id="uupd" style="margin-top:8px">✏️ Update ' + first + '</button>'
              : '<button class="btn block" id="uopen" style="margin-top:8px">Open ' + first + '</button>') : '') +
          (sim ? '<button class="btn ghost sm block" id="usim" style="margin-top:8px">Different person: add anyway</button>' : '') + '</div>';
        const upd = document.getElementById('uupd'), opn = document.getElementById('uopen'), any = document.getElementById('usim');
        if (upd) upd.onclick = ev => doSave(ev.currentTarget, true, fileMerge(o, t));
        if (opn) opn.onclick = () => nav('user', { id: o.id });
        if (any) any.onclick = ev => doSave(ev.currentTarget, true);
        });
      });
  };
  document.getElementById('usave').onclick = e => doSave(e.currentTarget);
  const del = document.getElementById('udel');
  if (del) {
    let armed = false;
    del.onclick = () => {
      if (!armed) { armed = true; del.textContent = 'Tap again to confirm delete'; setTimeout(() => { armed = false; if (del.isConnected) del.textContent = 'Delete person'; }, 4000); return; }
      call('deleteUser', { id: u.id }).then(r => {
        if (r.deleted) S.users = S.users.filter(o => o.id !== u.id); else u.active = false;
        saveCache(); toast(r.deleted ? 'Deleted' : 'Access off ✓ Off the team list (kept under 🔒 Switched off: they have candidates, so their past weeks keep their name)'); back();
      }).catch(x2 => toast(x2.message));
    };
  }
}

// ───── New starters' availability, Week 1 and Week 2 (Angad, 27 Oct: replaces the "NS Availability" Google Sheet and the Canva
// poster) ─────
// Everyone who started (ticked Arrived on Day 1, or added by hand), grouped HelloFresh then Fundraising, Monday to Sunday in or
// out, driver, notes and a photo. Filled in at the one-to-one on Day 1 by Angad, Satpal or whoever they tick in Team; everyone
// can see it, phone numbers included (like the sheet). Every week is kept: ‹ › goes back through them.
const AV_DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function canAvail() { return isAdmin() || isPresenter() || (S.me.user.roles || []).indexOf('availability') >= 0; }
function avIn(w) { return String(w || '').split('').filter(x => x === 'I').length; }
/** "5 days" → 5 (their evaluation answer), so someone ticked in for fewer days than they said stands out. */
function saidDays(s) { const m = /^(\d)/.exec(String(s || '')); return m ? Number(m[1]) : 0; }
/** HF or FR: where they were placed on Day 1 (the server sends it), else their company's. */
function avCamp(r) { return ['FR', 'HF', 'TMM'].indexOf(r.campaign) >= 0 ? r.campaign : r.company === 'JUSS' ? 'HF' : 'FR'; }
const AV_CAMPS = ['HF', 'FR', 'TMM'];  // HelloFresh, Fundraising, then the Modern Milkman (Angad, 10 Nov)
function avOrder(rows) { return rows.slice().sort((a, b) => AV_CAMPS.indexOf(avCamp(a)) - AV_CAMPS.indexOf(avCamp(b)) || a.day1_date.localeCompare(b.day1_date) || a.full_name.localeCompare(b.full_name)); }
function avName(we, wk) { return 'NS Availability W' + wk + ' w-e ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(0, 4); }
function loadAvail(we) {
  return call('availWeek', { weekEnding: we }).then(r => {
    (S.avail = S.avail || {})[we] = Object.assign(r, { at: Date.now() });
    if (r.rows.some(x => x.has_photo && !(S.avPh || {})[x.id])) call('availPhotos', { weekEnding: we }).then(p => {
      S.avPh = Object.assign(S.avPh || {}, p.photos);
      if ((S.view === 'avail' || S.view === 'academy') && !document.querySelector('.sheet-back')) render(true);  // the Day 1 list shows them too
    }).catch(() => {});
    return r;
  });
}
function viewAvail(quiet) {
  const asTab = S.tab === 'avail', title = asTab ? 'NS Availability' : 'Availability';
  const today = S.me.today, thisWe = weekEndingOf(today), we = S.params.we || thisWe, wk = S.params.wk === 2 ? 2 : 1, id = S.viewId;
  const d = (S.avail || {})[we];
  if (!d || Date.now() - d.at > STALE_MS) loadAvail(we).then(() => { if (S.viewId === id && !document.querySelector('.sheet-back')) render(true); })
    .catch(e => { if (S.viewId === id && !(S.avail || {})[we]) paint(title, '<div class="err">' + h(e.message) + '</div>', false, !asTab); });
  const mon = addDays(we, -6 + (wk === 2 ? 7 : 0)), days = AV_DAY.map((x, i) => addDays(mon, i));
  const go = p => { S.params = Object.assign({ we: we, wk: wk }, p); hist('replace', { v: 'avail', p: S.params }); render(); };
  // Bookers see the names and their Week 1 + Week 2 days, nothing else (Angad, 27 Oct: no poster, PDF or day counts for them)
  const edit = d ? d.canEdit : isAdmin() || roles().indexOf('availability') >= 0 || roles().indexOf('presenter') >= 0, w2mon = addDays(we, 1);
  const top = (edit ? '<div class="seg bullseg" id="avwk"><button data-wk="1" class="' + (wk === 1 ? 'on' : '') + '">Week 1</button><button data-wk="2" class="' + (wk === 2 ? 'on' : '') + '">Week 2</button></div>' : '') +
    '<div class="seg-nav"><div class="lbl"><span>' + (we === thisWe ? 'Started this week · Day 1 w/e' : we === addDays(thisWe, -7) ? 'Started last week · Day 1 w/e' : 'Started · Day 1 w/e') + '</span><b>' + fmt(we) + '</b></div>' +
    '<button class="iconbtn" id="avprev" aria-label="Previous week">‹</button><button class="iconbtn" id="avnext" aria-label="Next week"' + (we >= thisWe ? ' disabled' : '') + '>›</button></div>' +
    '<p class="small muted avrange">' + (edit ? 'Week ' + wk + ': ' + fmt(days[0]) + ' – ' + fmt(days[6]) :
      'Week 1: ' + fmt(addDays(we, -6)) + ' – ' + fmt(we) + ' · Week 2: ' + fmt(w2mon) + ' – ' + fmt(addDays(w2mon, 6))) + '</p>';
  if (!d) { bindAvail(paint(title, top + skeleton(4), quiet, !asTab), go, we); return; }
  // Didn't continue (or not ticked Arrived any more): editors still see them, flagged; they're off the day counts, the poster,
  // the PDFs and the bookers' list, like the alerts and the bell sheets
  const all = avOrder(d.rows), live = all.filter(r => !r.no_longer), rows = edit ? all : live, key = wk === 2 ? 'w2' : 'w1';
  const pre = (r, i) => wk === 1 && days[i] < r.day1_date;  // before their Day 1
  const inOn = i => live.filter(r => r[key][i] === 'I'), drivers = i => inOn(i).filter(r => r.driver === 'Yes').length;
  const strip = edit && rows.length ? '<div class="avdays">' + days.map((x, i) => '<div class="avd' + (inOn(i).length ? '' : ' none') + '"><b>' + AV_DAY[i] + '</b><span>' + Number(x.slice(8)) + '</span><i>' + inOn(i).length + '</i>' +
    '<em>' + (drivers(i) ? '🚗 ' + drivers(i) : '&nbsp;') + '</em></div>').join('') + '</div><p class="small muted center" style="margin:4px 0 10px">In each day · 🚗 drivers</p>' : '';
  const blank = live.filter(r => r.day1_date <= today && !/[IO]/.test(r[key]));
  const warn = edit && blank.length ? '<div class="card tight small avwarn">⚠️ <b>' + blank.length + ' with no Week ' + wk + ' days yet:</b> ' + blank.map(r => h(r.full_name.split(' ')[0])).join(', ') + (edit ? '. Tap a name to fill it in.' : '.') + '</div>' : '';
  // Bookers: no poster, but the PDF for each week, with everyone's details (Angad, 27 Oct: "click on the PDF and see the details")
  const tools = !edit ? (rows.length ? '<div class="bullbtns avtools"><button class="btn ghost" id="avpdfw1">📄 Week 1 PDF</button><button class="btn ghost" id="avpdfw2">📄 Week 2 PDF</button></div>' : '') :
    '<div class="bullbtns avtools">' + (rows.length ? '<button class="btn ghost" id="avposter">📸 Poster</button><button class="btn ghost" id="avpdf">📄 PDF</button>' : '') +
    (edit ? '<button class="btn ghost" id="avadd">＋ Add someone</button>' : '') + '</div>' +
    (edit ? '<label class="linkbtn avimp">📥 Add photos from a file<input type="file" id="avimpf" hidden></label>' : '');
  // A booker's card: their picture, name, coach, and Week 1 / Week 2 days
  const chips = (w, before) => '<div class="avchips">' + w.split('').map((x, i) => '<span class="avc ' + (before(i) ? 'pre' : x === 'I' ? 'in' : x === 'O' ? 'out' : 'na') + '">' + AV_DAY[i].slice(0, 2) + '</span>').join('') + '</div>';
  const view = r => { const ph = (S.avPh || {})[r.id], mon1 = addDays(we, -6);
    return '<div class="item avrow avview">' +
      (ph ? '<img class="av avph avpic" src="' + (thumbNow(r.id) || ph) + '" data-thumb="' + h(r.id) + '" alt="">' : '<span class="av avpic co-' + (avCamp(r) === 'FR' ? 'LINK' : 'JUSS') + '">' + h(initials(r.full_name)) + '</span>') +
      '<div class="main"><div class="name">' + h(r.full_name) + '</div><div class="sub">' + (r.coach_name ? 'Coach ' + h(r.coach_name.split(' ')[0]) + ' · ' : '') + 'Day 1 ' + h(fmt(r.day1_date)) + '</div>' +
      '<div class="avwk2"><b>W1</b>' + chips(r.w1, i => addDays(mon1, i) < r.day1_date) + '</div>' +  // days before their Day 1: blank
      '<div class="avwk2"><b>W2</b>' + chips(r.w2, () => false) + '</div>' +
      (r.left ? '<div class="pills"><span class="pill red">🚪 Didn\'t continue</span></div>' : '') + '</div></div>'; };
  const card = r => {
    if (!edit) return view(r);
    const w = r[key], ph = (S.avPh || {})[r.id], said = saidDays(r.said_days), short = wk === 1 && said && /[IO]/.test(w) && avIn(w) < said;
    const tag = edit ? 'button type="button"' : 'div';
    return '<' + tag + ' class="item avrow" data-av="' + h(r.id) + '">' +
      (ph ? '<img class="av avph avpic" src="' + (thumbNow(r.id) || ph) + '" data-thumb="' + h(r.id) + '" alt="">' : '<span class="av avpic co-' + (avCamp(r) === 'FR' ? 'LINK' : 'JUSS') + '">' + h(initials(r.full_name)) + '</span>') +
      '<div class="main"><div class="name">' + h(r.full_name) + '</div>' +
      '<div class="sub">' + (r.coach_name ? 'Coach ' + h(r.coach_name.split(' ')[0]) + ' · ' : '') + (r.mobile ? (edit ? h(r.mobile) : '<a href="tel:' + h(r.mobile) + '">' + h(r.mobile) + '</a>') + ' · ' : '') + 'Day 1 ' + h(fmt(r.day1_date)) + '</div>' +
      '<div class="avchips">' + w.split('').map((x, i) => '<span class="avc ' + (pre(r, i) ? 'pre' : x === 'I' ? 'in' : x === 'O' ? 'out' : 'na') + '">' + AV_DAY[i].slice(0, 2) + '</span>').join('') + '</div>' +
      '<div class="pills">' + (r.driver === 'Yes' ? '<span class="pill green">🚗 Driver</span>' : r.driver === 'No' ? '<span class="pill">No car</span>' : '') +
        (short ? '<span class="pill amber">Said ' + said + ' days, in ' + avIn(w) + '</span>' : '') + (r.left ? '<span class="pill red">🚪 Didn\'t continue</span>' : r.no_longer ? '<span class="pill red">Not ticked Arrived any more</span>' : '') + '</div>' +
      (r.notes ? '<div class="small muted avnote">' + h(r.notes) + '</div>' : '') + '</div></' + (edit ? 'button' : 'div') + '>';
  };
  // A = one of the best new starts (Angad, 27 Oct: "so I can just tap on that"): admins tap it; everyone sees it green
  const cell = r => isAdmin() && edit ? '<div class="avcell">' + card(r) + '<button type="button" class="avA' + (r.grade === 'A' ? ' on' : '') + '" data-ava="' + h(r.id) + '" aria-pressed="' +
    (r.grade === 'A') + '" aria-label="A: one of the best new starts">A</button></div>' :
    r.grade === 'A' ? '<div class="avcell">' + card(r) + '<span class="avA on ro" role="img" aria-label="A: one of the best new starts">A</span></div>' : card(r);
  const group = (camp, label) => { const l = rows.filter(r => avCamp(r) === camp); return l.length ? '<div class="section-h"><b>' + label + '</b><span>' + l.length + '</span></div><div class="list">' + l.map(cell).join('') + '</div>' : ''; };
  // Taken off (Angad, 27 Oct): kept, and one tap puts them back
  const gone = edit && (d.removed || []).length ? '<div class="card tight small avgone"><b>Removed this week:</b> ' + d.removed.map(x => '<span class="avback">' + h(x.full_name) +
    ' <button type="button" class="btn ghost sm" data-avback="' + h(x.id) + '">↩️ Put back</button></span>').join(' ') + '</div>' : '';
  // The bell sheets (admins, Angad 27 Oct): the week's starters go on by themselves; their links are set here once
  const bl = d.bell, bell = bl ? '<div class="card tight small avbell"><b>🔔 Bell sheets · ' + h(bl.tab) + '</b>' + bl.sheets.map(x => '<div class="avbl">' +
      (x.url ? '<a href="' + h(x.url) + '" target="_blank" rel="noopener">' + h(x.title || x.name) + '</a>' : '<span class="muted">' + h(x.name) + ': no link yet</span>') +
      ' · ' + (x.on ? x.on + ' on ✓' : 'nobody on yet') + x.problems.map(t => '<div class="avbp">⚠️ ' + h(t) + '</div>').join('') + '</div>').join('') +
    ((bl.held || []).length ? '<div class="avbp avheld">⏳ Waiting for a campaign: ' + h(bl.held.join(', ')) + '. Tap FR, HF or TMM on their Day 1 row and they go on within 5 minutes.</div>' : '') +
    '<p class="muted" style="margin:6px 0 0">Each starter goes under New Starts (name and coach in capitals, OFFICE if there\'s no coach) by themselves, from ' + h(bl.time) +
      ' the day after their Day 1, once their Week 1 days are in. FR → FR bell sheet, HF → HF bell sheet, TMM → TMM bell sheet.' +
      (bl.tapFrom && we >= bl.tapFrom ? ' Nobody goes on until FR, HF or TMM has been tapped on their Day 1 row.' : '') + ' You get an alert.</p>' +
    '<button type="button" class="linkbtn" id="avbellset">🔗 ' + (bl.sheets.some(x => x.url) ? 'Change the links' : 'Add the bell sheets\' links') + '</button></div>' : '';
  const page = paint(title, top + strip + warn + tools + gone +
    (rows.length ? group('HF', 'HelloFresh') + group('FR', 'Fundraising') + group('TMM', 'The Modern Milkman') : empty('🗓️', we > addDays(thisWe, -7) && we >= thisWe ? 'Nobody\'s started this week yet. Starters appear here when they\'re ticked Arrived on Day 1.' : 'Nobody started that week.')) + bell +
    (!edit ? '<p class="hint">W1 is their Day 1 week, W2 the week after. Green = in, crossed out = out, blank = not said yet (the days are filled in at the one-to-one, Tuesday afternoon). A green <b>A</b> = one of the best new starts. Their number and notes are in the PDF. ‹ › for other weeks.</p>' :
    '<p class="hint">Tap a starter to fill in their days (tap a day: in → out → not said), driver, notes and photo, or to remove them. ' +
      'Week 1 is their Day 1 week, Week 2 the week after. Everyone who started is here as soon as they\'re ticked Arrived on Day 1, with the photo taken there (📷 on the Day 1 list); their coach is whoever booked them. Days stay blank until the one-to-one (Tuesday afternoon); at 18:00 you hear it\'s ready, or who\'s missing. ' +
      'Days changed after the one-to-one? Their coach gets an alert. ' + (isAdmin() ? 'Tap <b>A</b> on your best new starts: it goes green for everyone, and on the PDF. ' : 'A green <b>A</b> = one of the best new starts (the admins mark them). ') +
      'Bookers see the names, their Week 1 and Week 2 days and the A, and the details in the PDF. Every week is kept: ‹ › to go back.</p>'), quiet, !asTab);
  bindAvail(page, go, we);
  page.querySelectorAll('[data-av]').forEach(b => { if (edit) b.onclick = () => availSheet(rows.filter(r => r.id === b.dataset.av)[0], we, wk); });
  page.querySelectorAll('[data-ava]').forEach(b => {
    b.onclick = () => {
      const r = d.rows.filter(x => x.id === b.dataset.ava)[0]; if (!r) return;
      const was = r.grade || '', now = was === 'A' ? '' : 'A';
      r.grade = now; render(true);
      call('gradeStarter', { id: r.id, grade: now }).then(() => toast(now ? '🟢 A: ' + r.full_name.split(' ')[0] + ', one of the best new starts' : 'A taken off ' + r.full_name.split(' ')[0]))
        .catch(e => { r.grade = was; render(true); toast(e.message); });
    };
  });
  page.querySelectorAll('[data-avback]').forEach(b => {
    b.onclick = () => { busy(b, true, '…'); call('restoreStarter', { id: b.dataset.avback }).then(() => loadAvail(we)).then(() => { render(true); toast('Put back ✓'); }).catch(e => { busy(b, false); toast(e.message); }); };
  });
  fillThumbs(page);
  const ps = page.querySelector('#avposter'); if (ps) ps.onclick = () => availPoster(we, wk, live);
  const pd = page.querySelector('#avpdf'); if (pd) pd.onclick = () => savePdf(availPdf(we, wk, live), avName(we, wk) + '.pdf');
  [1, 2].forEach(n => { const b = page.querySelector('#avpdfw' + n); if (b) b.onclick = () => savePdf(availPdf(we, n, live), avName(we, n) + '.pdf'); });
  const ad = page.querySelector('#avadd'); if (ad) ad.onclick = () => addStarterSheet(we, d.coaches);
  const im = page.querySelector('#avimpf'); if (im) im.onchange = () => { const f = im.files && im.files[0]; im.value = ''; if (f) photoImportFile(f); };
  const bs = page.querySelector('#avbellset'); if (bs) bs.onclick = () => bellLinksSheet(we, bl);
}
/** The bell sheets' links (admins): pasted once, kept in the app's settings (never in the public code). */
function bellLinksSheet(we, bl) {
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Bell sheets"><div class="grab"></div>' +
    '<div class="sheet-h"><div style="min-width:0"><div class="label muted">New starters go on by themselves</div><div class="display">🔔 Bell sheets</div></div></div>' +
    '<div id="bsf"><p class="small muted" style="margin:0 0 6px">Open each bell sheet in Google Sheets, tap <b>Share → Copy link</b>, and paste it here. A new sheet next year? Paste its link here instead.</p>' +
    bl.sheets.map(x => '<label class="q">' + ({ FR: 'FR (Fundraising): LINK FR bell sheet', HF: 'HF (HelloFresh): JUSS HF bell sheet', TMM: 'TMM (The Modern Milkman): TMM bell sheet' }[x.key] || h(x.name)) + '</label>' +
      '<input type="url" id="bs' + x.key + '" autocomplete="off" placeholder="https://docs.google.com/spreadsheets/d/…" value="' + h(x.url) + '">').join('') +
    '<div id="bserr"></div><button class="btn block" id="bssave" style="margin-top:14px">Save</button><button class="btn ghost block" id="bscancel" style="margin-top:8px">Cancel</button></div></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#bscancel').onclick = () => closeSheet();
  back.querySelector('#bssave').onclick = e => {
    const btn = e.currentTarget, links = {};
    bl.sheets.forEach(x => { links[x.key] = back.querySelector('#bs' + x.key).value; });
    // Nothing pasted: say so (Angad, 27 Oct: tapped it twice and the card still said "no link yet")
    if (!Object.keys(links).some(k => links[k].trim())) return showErr(back.querySelector('#bserr'), 'Paste each bell sheet\'s link into its box first (in Google Sheets: Share → Copy link), then tap Save.');
    busy(btn, true, 'Saving…');
    call('setBellSheets', { links: links }).then(() => loadAvail(we)).then(() => { closeSheet(); render(true); toast('Saved ✓'); })
      .catch(x => { busy(btn, false); showErr(back.querySelector('#bserr'), x.message); });
  };
}
function bindAvail(page, go, we) {
  page.querySelectorAll('#avwk button').forEach(b => { b.onclick = () => go({ wk: Number(b.dataset.wk) }); });
  page.querySelector('#avprev').onclick = () => go({ we: addDays(we, -7) });
  page.querySelector('#avnext').onclick = () => go({ we: addDays(we, 7) });
}
/** Tap a day: in → out → not said. Days before their Day 1 (Week 1) stay blank. */
function avDayBtns(id, w, from) {
  return '<div class="avpick" id="' + id + '">' + w.split('').map((x, i) => '<button type="button" class="avc ' + (from && from[i] ? 'pre' : x === 'I' ? 'in' : x === 'O' ? 'out' : 'na') + '" data-i="' + i + '"' + (from && from[i] ? ' disabled' : '') + '>' +
    AV_DAY[i] + '<small>' + (from && from[i] ? '–' : x === 'I' ? 'IN' : x === 'O' ? 'OUT' : '?') + '</small></button>').join('') + '</div>';
}
function availSheet(r, we, wk) {
  if (!r) return;
  closeSheet(true);
  const d = S.avail[we], mon = addDays(we, -6), pre1 = AV_DAY.map((x, i) => addDays(mon, i) < r.day1_date);
  const st = { w1: r.w1.split(''), w2: r.w2.split(''), photo: (S.avPh || {})[r.id] || '' };
  const said = saidDays(r.said_days);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  const ph = () => st.photo ? '<img class="av lg avph avpic" src="' + (thumbNow(r.id) || st.photo) + '" data-thumb="' + h(r.id) + '" data-view="' + h(r.id) + '" alt="">' : '<span class="av lg avpic co-' + h(r.company) + '">' + h(initials(r.full_name)) + '</span>';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Availability"><div class="grab"></div>' +
    '<div class="sheet-h"><span id="avph">' + ph() + '</span><div style="min-width:0"><div class="label muted">' + (avCamp(r) === 'TMM' ? 'The Modern Milkman' : avCamp(r) === 'HF' ? 'HelloFresh' : 'Fundraising') + ' · Day 1 ' + h(fmt(r.day1_date)) + '</div><div class="display">' + h(r.full_name) + '</div></div></div>' +
    '<div id="avf"><div class="row" style="gap:8px;margin:2px 0 6px"><label class="btn ghost sm" style="margin:0">📷 ' + (st.photo ? 'New photo' : 'Add photo') + '<input type="file" id="avcam" accept="image/*" hidden></label>' +
      '<button type="button" class="btn ghost sm" id="avphview"' + (st.photo ? '' : ' hidden') + '>🔍 Full size</button>' +
      '<button type="button" class="btn ghost sm" id="avphadj"' + (st.photo ? '' : ' hidden') + '>✂️ Adjust</button>' +
      '<button type="button" class="btn ghost sm" id="avphx"' + (st.photo ? '' : ' hidden') + '>Remove</button></div>' +
    '<label class="q">Driver</label>' + chips('driver', ['Yes', 'No'], r.driver) +
    '<label class="q">Week 1 · ' + h(fmt(mon)) + ' – ' + h(fmt(we)) + '</label>' + avDayBtns('avw1', r.w1, pre1) +
    '<button type="button" class="btn ghost sm avfill" data-w="w1">Mon–Fri in, weekend out</button>' +
    '<label class="q">Week 2 · ' + h(fmt(addDays(mon, 7))) + ' – ' + h(fmt(addDays(we, 7))) + '</label>' + avDayBtns('avw2', r.w2) +
    '<button type="button" class="btn ghost sm avfill" data-w="w2">Mon–Fri in, weekend out</button>' +
    (said ? '<p class="small muted" style="margin:8px 0 0">At their evaluation they said <b>' + h(r.said_days) + '</b> a week.</p>' : '') +
    '<label class="q">Coach</label><select id="avcoach"><option value="">—</option><option value="office"' + (r.coach_id === 'office' ? ' selected' : '') + '>🏢 Office</option>' + (d.coaches || []).map(c => '<option value="' + h(c.id) + '"' + (c.id === r.coach_id ? ' selected' : '') + '>' + h(c.name) + '</option>').join('') +
      (r.coach_id && r.coach_id !== 'office' && !(d.coaches || []).some(c => c.id === r.coach_id) ? '<option value="' + h(r.coach_id) + '" selected>' + h(r.coach_name) + '</option>' : '') + '</select>' +
    '<label class="q">Notes</label><textarea id="avnotes" class="short" placeholder="Where they live, background… (e.g. Windsor | Law graduate)">' + h(r.notes) + '</textarea>' +
    '<div id="averr"></div><button class="btn block" id="avsave" style="margin-top:14px">Save</button>' +
    '<button class="btn ghost block" id="avdel" style="margin-top:8px;color:var(--red)">🗑️ Remove from availability</button>' +
    '<button class="btn ghost block" id="avcancel" style="margin-top:8px">Cancel</button></div></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const f = back.querySelector('#avf');
  bindChips(f);
  const paintDays = k => { const el = back.querySelector('#av' + k); el.outerHTML = avDayBtns('av' + k, st[k].join(''), k === 'w1' ? pre1 : null); bindDays(k); };
  const bindDays = k => back.querySelectorAll('#av' + k + ' button[data-i]').forEach(b => {
    b.onclick = () => { const i = Number(b.dataset.i); st[k][i] = st[k][i] === '-' ? 'I' : st[k][i] === 'I' ? 'O' : '-'; paintDays(k); };
  });
  bindDays('w1'); bindDays('w2');
  back.querySelectorAll('.avfill').forEach(b => { b.onclick = () => { const k = b.dataset.w; st[k] = st[k].map((x, i) => k === 'w1' && pre1[i] ? '-' : i < 5 ? 'I' : 'O'); paintDays(k); }; });
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#avcancel').onclick = () => closeSheet();
  const viewIt = () => bindPhotoViews(back, () => r);
  const setPhoto = (pic, btn) => call('saveStarterPhoto', { id: r.id, data: pic ? pic.data : '', hd: pic ? pic.hd : '' }).then(res => {
    const data = pic ? pic.data : '';
    st.photo = data; S.avPh = S.avPh || {}; if (data) S.avPh[r.id] = data; else delete S.avPh[r.id];
    hdKeep(r, res, pic && pic.hd);
    r.has_photo = !!data; back.querySelector('#avph').innerHTML = ph(); fillThumbs(back); viewIt();
    back.querySelector('#avphx').hidden = back.querySelector('#avphadj').hidden = back.querySelector('#avphview').hidden = !data; toast(data ? 'Photo saved ✓' : 'Photo removed');
  }).catch(e => toast(e.message)).then(() => { if (btn) busy(btn, false); });
  viewIt();
  back.querySelector('#avphview').onclick = () => photoView(r);
  back.querySelector('#avcam').onchange = e => {
    const file = e.target.files && e.target.files[0]; e.target.value = ''; if (!file) return;
    framePhoto(file, r.full_name).then(pic => { if (pic) setPhoto(pic); }).catch(() => toast('Couldn\'t read that photo. Try again.'));
  };
  // ✂️ Adjust cuts the new frame from the full-size photo, so moving it doesn't cost any sharpness
  back.querySelector('#avphadj').onclick = () => { if (st.photo) hdPhoto(r).then(src => framePhoto(src || st.photo, r.full_name)).then(pic => { if (pic) setPhoto(pic); }).catch(() => toast('Couldn\'t open that photo.')); };
  back.querySelector('#avphx').onclick = e => { busy(e.currentTarget, true, 'Removing…'); setPhoto(null, e.currentTarget); };
  // Anyone can be taken off (Angad, 27 Oct). Two taps, and "↩️ Put back" on the list undoes it.
  const del = back.querySelector('#avdel');
  let armed = false;
  del.onclick = () => {
    if (!armed) { armed = true; del.textContent = 'Tap again to remove ' + r.full_name.split(' ')[0]; return; }
    busy(del, true, 'Removing…');
    call('removeStarter', { id: r.id }).then(x => {
      d.rows = d.rows.filter(y => y.id !== r.id); d.removed = (d.removed || []).concat([{ id: x.id, full_name: x.full_name }]);
      closeSheet(); render(true); toast(r.full_name.split(' ')[0] + ' removed. ↩️ Put back is at the top.');
    }).catch(x => { busy(del, false); toast(x.message); });
  };
  fillThumbs(back);
  back.querySelector('#avsave').onclick = e => {
    const btn = e.currentTarget; busy(btn, true, 'Saving…');
    call('saveAvail', { id: r.id, w1: st.w1.join(''), w2: st.w2.join(''), driver: chipVal(f, 'driver') || '', coach_id: back.querySelector('#avcoach').value, notes: back.querySelector('#avnotes').value })
      .then(nr => { if (nr) d.rows = d.rows.map(x => x.id === nr.id ? nr : x); closeSheet(); render(true); toast('Saved ✓'); })
      .catch(x => { busy(btn, false); showErr(back.querySelector('#averr'), x.message); });
  };
}
/** A starter's photo at full size (their row says photo_hd), asked for once and kept while the app is open; a retake (a new
 *  photo_at) is asked for again. Someone with only the small copy (taken before 23 Nov, or over 6 months ago) gets that.
 *  strict: a badge print must not quietly fall back to the small copy when the full-size one didn't arrive. */
function hdPhoto(r, strict) {
  const small = (S.avPh || {})[r.id] || '';
  if (!r.photo_hd) return Promise.resolve(small);
  S.avHd = S.avHd || {};
  const have = S.avHd[r.id], at = r.photo_at || '';
  if (have && have.at === at) return have.p;
  const p = call('starterPhoto', { id: r.id }).then(x => x.data || small);
  S.avHd[r.id] = { at: at, p: p };
  p.catch(() => { if (S.avHd[r.id] && S.avHd[r.id].p === p) delete S.avHd[r.id]; });
  return strict ? p.catch(() => { throw new Error('Couldn\'t get ' + r.full_name.split(' ')[0] + '\'s full-size photo. Check your signal and try again.'); }) : p.catch(() => small);
}
/** After a photo is saved: this phone has the full-size one already, so it isn't fetched back. */
function hdKeep(r, res, hd) {
  r.photo_at = (res && res.photo_at) || ''; r.photo_hd = !!(res && res.photo_hd);
  S.avHd = S.avHd || {};
  if (hd && r.photo_hd) S.avHd[r.id] = { at: r.photo_at, p: Promise.resolve(hd) }; else delete S.avHd[r.id];
}
function canSeePhotos() { return canAvail() || !!(S.me && S.me.badges); }
/** Tap a starter's picture: their photo at full size, with Save and Share (Angad, 23 Nov: pressing and holding the little
 *  picture on a list saved a 168 px copy). For the people who make the poster and the badges. */
function photoView(r) {
  if (!r || !canSeePhotos()) return;
  const old = document.getElementById('pvback'); if (old) old.remove();
  // On top of whatever is open (a starter's sheet stays as it was underneath), like the framing screen
  const back = document.createElement('div');
  back.className = 'cropback photoback'; back.id = 'pvback';
  back.innerHTML = '<div class="cropcard photocard" role="dialog" aria-label="Photo"><div class="pvhead"><div style="min-width:0;text-align:left"><b>' + h(r.full_name) + '</b><div class="small muted" id="pvsize">Getting the full-size photo…</div></div>' +
    '<button type="button" class="iconbtn" id="pvx" aria-label="Close">✕</button></div>' +
    '<img id="pvimg" alt="' + h(r.full_name) + '" src="' + ((S.avPh || {})[r.id] || '') + '">' +
    '<p class="small muted" id="pvnote" hidden></p>' +
    '<div class="row" style="gap:8px;margin-top:10px"><button class="btn wa" id="pvshare" disabled>📤 Share</button><button class="btn ghost" id="pvsave" disabled>⬇️ Save</button></div></div>';
  document.body.appendChild(back);
  const close = () => back.remove();
  back.onclick = e => { if (e.target === back) close(); };
  back.querySelector('#pvx').onclick = close;
  hdPhoto(r).then(src => {
    const im = back.querySelector('#pvimg'); if (!im.isConnected || !src) return;
    im.onload = () => {
      const w = im.naturalWidth, hh = im.naturalHeight, low = w < 600;
      back.querySelector('#pvsize').textContent = (low ? 'Low-res photo · ' : 'Full size · ') + w + ' × ' + hh;
      const note = back.querySelector('#pvnote');
      note.hidden = !low;
      if (low) note.textContent = 'This one was taken before photos were kept at full size (23 Nov), so this is all there is. Take it again (📷 New photo) for a sharp one.';
      im.dataset.size = w + 'x' + hh;
      fetch(src).then(x => x.blob()).then(blob => {
        const file = new File([blob], r.full_name.replace(/[^\p{L}\p{N} .'-]/gu, '').trim() + '.jpg', { type: 'image/jpeg' }), url = URL.createObjectURL(blob);
        const sv = back.querySelector('#pvsave'), sh = back.querySelector('#pvshare');
        if (!sv) return;
        sv.disabled = sh.disabled = false;
        sv.onclick = () => savePoster(file, url);
        sh.onclick = () => {
          if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(e => { if (e && e.name !== 'AbortError') toast('Couldn\'t open sharing. Use Save instead.'); });
          else { savePoster(file, url); toast('Saved. Attach it from your photos.'); }
        };
      });
    };
    im.src = src;
  });
}
/** Pictures that open at full size when tapped (data-view = their availability row's id). */
function bindPhotoViews(root, rowOf) {
  if (!canSeePhotos()) return;
  root.querySelectorAll('img[data-view]').forEach(im => { im.style.cursor = 'zoom-in'; im.onclick = e => { e.stopPropagation(); photoView(rowOf(im.dataset.view)); }; });
}
/** A starter's picture in the app, cropped to their face so it's clearly visible (Angad, 27 Oct). New photos are head and
 *  shoulders already; the first ones (360 px squares, head to waist) are framed from the face. Made once per photo, kept. */
function thumbKey(src) { return src ? src.length + src.slice(-24) : ''; }
function thumbNow(id) { const t = (S.avTh || {})[id], src = (S.avPh || {})[id]; return t && t.url && t.key === thumbKey(src) ? t.url : null; }
function avThumb(id) {
  const src = (S.avPh || {})[id], key = thumbKey(src);
  if (!src || !window.JLBulletin) return Promise.resolve(src || '');
  S.avTh = S.avTh || {};
  if (S.avTh[id] && S.avTh[id].key === key) return S.avTh[id].p;
  const p = new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; })
    .then(img => (!img ? src : JLBulletin.autoFrame(img, '').then(f => {
      const cv = document.createElement('canvas'); cv.width = 336; cv.height = 400;  // twice the 168 × 200 they were to 23 Nov: sharp on a phone's screen
      cv.getContext('2d').drawImage(img, f.x, f.y, f.w, f.h, 0, 0, 336, 400);
      return cv.toDataURL('image/jpeg', 0.86);
    }))).catch(() => src);
  S.avTh[id] = { key: key, p: p, url: null };
  p.then(u => { if (S.avTh[id] && S.avTh[id].key === key) S.avTh[id].url = u; });
  return p;
}
/** Swap each picture on screen for its face crop, one at a time (the face finder takes a moment per photo). */
function fillThumbs(root) {
  const todo = Array.from(root.querySelectorAll('img[data-thumb]')).filter(im => !thumbNow(im.dataset.thumb) || im.src !== thumbNow(im.dataset.thumb));
  todo.reduce((chain, im) => chain.then(() => avThumb(im.dataset.thumb).then(u => { if (u && im.isConnected) im.src = u; })), Promise.resolve()).catch(() => {});
}
/** Photos for a week's starters from a file (Angad, 27 Oct: "update the pictures for all the new starts", cut from his
 *  Canva pages, no retaking). The file ({ we, photos: [{ name, data }] }) is sent to him privately, never put in the repo,
 *  which is public. Runs in the opener's own session: shows who each photo is for, saves them when they say so. */
function photoImportFile(file) {
  if (!canAvail()) return toast('Only Angad, Satpal and the people they pick can put photos in.');
  const rd = new FileReader();
  rd.onload = () => {
    let pk = null;
    try { pk = JSON.parse(rd.result); } catch (e) { /* not JSON */ }
    if (!pk || !/^\d{4}-\d\d-\d\d$/.test(pk.we || '') || !Array.isArray(pk.photos) || pk.photos.some(p => !p.name || !/^data:image\/jpeg;base64,/.test(p.data || ''))) return toast('That isn\'t a photos file.');
    photoImport(pk);
  };
  rd.onerror = () => toast('Couldn\'t read that file.');
  rd.readAsText(file);
}
function photoImport(pk) {
  toast('Opening the photos…');
  loadAvail(pk.we).then(() => pk)
    .then(pk => {
      const rows = ((S.avail || {})[pk.we] || {}).rows || [];
      const list = pk.photos.map(p => { const m = rows.filter(r => r.full_name.split(' ')[0].toLowerCase() === String(p.name).toLowerCase()); return { p: p, r: m.length === 1 ? m[0] : null }; });
      const ok = list.filter(x => x.r), miss = list.filter(x => !x.r);
      closeSheet(true); document.getElementById('toast').hidden = true;
      const back = document.createElement('div');
      back.className = 'sheet-back';
      back.innerHTML = '<div class="sheet impsheet" role="dialog" aria-label="Photos"><div class="grab"></div><div class="sheet-h"><div style="min-width:0"><div class="label muted">Day 1 w/e ' + h(fmt(pk.we)) + '</div><div class="display">' + ok.length + ' new starters\' photos</div></div>' +
        '<button type="button" class="iconbtn sheetx" id="impx" aria-label="Close">✕</button></div>' +
        '<div class="impgrid">' + ok.map(x => '<div><img src="' + x.p.data + '" alt=""><b>' + h(x.r.full_name) + '</b></div>').join('') + '</div>' +
        (miss.length ? '<p class="small muted">Not on availability that week, so left out: ' + miss.map(x => h(x.p.name)).join(', ') + '.</p>' : '') +
        '<p class="small muted">These replace the photos they have now.</p>' +
        '<button class="btn block" id="impgo"' + (ok.length ? '' : ' disabled') + '>✅ Put in ' + ok.length + ' photo' + (ok.length === 1 ? '' : 's') + '</button>' +
        '<button class="btn ghost block" id="impno" style="margin-top:8px">Cancel</button></div>';
      document.body.appendChild(back);
      document.body.style.overflow = 'hidden';
      back.onclick = e => { if (e.target === back) closeSheet(); };
      back.querySelector('#impx').onclick = back.querySelector('#impno').onclick = () => closeSheet();
      back.querySelector('#impgo').onclick = ev => {
        const b = ev.currentTarget; let n = 0; b.disabled = true;
        ok.reduce((chain, x) => chain.then(() => { b.textContent = 'Saving ' + (++n) + ' of ' + ok.length + '…'; return call('saveStarterPhoto', { id: x.r.id, data: x.p.data }); })
          .then(() => { S.avPh = S.avPh || {}; S.avPh[x.r.id] = x.p.data; x.r.has_photo = true; }), Promise.resolve())
          .then(() => { closeSheet(); nav('avail', { we: pk.we }, true); toast('📷 ' + ok.length + ' photos in ✓'); })
          .catch(e => { b.disabled = false; b.textContent = '✅ Try again'; toast(e.message); });
      };
    })
    .catch(e => toast(e.message));
}
/** A starter's photo, framed head and shoulders like the team's Canva pages (Angad, 27 Oct: "you can't even see someone's
 *  face"). Their face is found and framed by itself; drag or pinch (or the slider) if it needs moving, then ✅ Use photo.
 *  src: the phone's photo (a File) or a saved one (a data URL). Gives { data, hd }, or null when cancelled:
 *  - data: the small copy, 480 × 572, for lists;
 *  - hd: the same frame at full size (Angad, 23 Nov: "this needs to be high res to the best of the capabilities"): every pixel the
 *    camera gave for that frame, up to PHOTO_HD_W wide, never blown up. '' when the source has no more than the small copy does.
 *  Until 23 Nov only the 480 × 572 one was kept, and the poster, the badges and anything saved from the app were made from it. */
const PHOTO_HD_W = 1440, PHOTO_HD_CHARS = 1300000;
function framePhoto(src, who) {
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  const img = new Image();
  return new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('bad image')); img.src = url; })
    .then(() => (window.JLBulletin ? JLBulletin.findFace(img, '').catch(() => null) : null))
    .then(face => new Promise(done => {
      const W0 = img.naturalWidth, H0 = img.naturalHeight, A = window.JLBulletin ? JLBulletin.NS_ASPECT : 214 / 255;
      const f = window.JLBulletin ? JLBulletin.faceFrame(W0, H0, face, A) : { x: 0, y: 0, w: Math.min(W0, H0 * A), h: Math.min(W0, H0 * A) / A };
      const VW = Math.min(280, window.innerWidth - 80), VH = VW / A, kMin = Math.max(VW / W0, VH / H0);
      let k = Math.max(kMin, VW / f.w), ox = -f.x * k, oy = -f.y * k;
      const back = document.createElement('div');
      back.className = 'cropback';
      back.innerHTML = '<div class="cropcard"><b>' + h(who ? who.split(' ')[0] + '\'s photo' : 'Photo') + '</b><p class="small">' + (face ? 'Head and shoulders, like the poster. Move or zoom if you need to.' : 'Move and zoom it so it\'s their head and shoulders, like the poster.') + '</p>' +
        '<div class="cropbox" style="width:' + VW + 'px;height:' + VH + 'px"><img alt="" src="' + h(url) + '" style="width:' + W0 + 'px;height:' + H0 + 'px"></div>' +
        '<input type="range" id="cropz" min="0" max="100" value="0" aria-label="Zoom">' +
        '<div class="row" style="gap:8px;margin-top:10px"><button class="btn ghost" id="cropx">Cancel</button><button class="btn" id="cropok">✅ Use photo</button></div></div>';
      document.body.appendChild(back);
      const box = back.querySelector('.cropbox'), pic = box.querySelector('img'), zoom = back.querySelector('#cropz'), KMAX = kMin * 6;
      const toZ = () => { zoom.value = Math.round(100 * Math.log(k / kMin) / Math.log(KMAX / kMin)); };
      const paint = () => {
        k = Math.max(kMin, Math.min(KMAX, k));
        ox = Math.min(0, Math.max(VW - W0 * k, ox)); oy = Math.min(0, Math.max(VH - H0 * k, oy));
        pic.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + k + ')';
      };
      const zoomAt = (nk, px, py) => { nk = Math.max(kMin, Math.min(KMAX, nk)); ox = px - (px - ox) * nk / k; oy = py - (py - oy) * nk / k; k = nk; paint(); };
      paint(); toZ();
      zoom.oninput = () => zoomAt(kMin * Math.pow(KMAX / kMin, zoom.value / 100), VW / 2, VH / 2);
      const pts = {}; let last = null;
      const state = () => { const p = Object.values(pts); if (p.length > 1) return { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) }; return p[0] ? { x: p[0].x, y: p[0].y, d: 0 } : null; };
      box.onpointerdown = e => { box.setPointerCapture(e.pointerId); pts[e.pointerId] = { x: e.clientX, y: e.clientY }; last = state(); };
      box.onpointermove = e => {
        if (!pts[e.pointerId]) return;
        pts[e.pointerId] = { x: e.clientX, y: e.clientY };
        const now = state(), rc = box.getBoundingClientRect();
        if (last && now) { ox += now.x - last.x; oy += now.y - last.y; if (last.d && now.d) zoomAt(k * now.d / last.d, now.x - rc.left, now.y - rc.top); else paint(); toZ(); }
        last = now;
      };
      box.onpointerup = box.onpointercancel = e => { delete pts[e.pointerId]; last = state(); };
      box.onwheel = e => { e.preventDefault(); const rc = box.getBoundingClientRect(); zoomAt(k * (e.deltaY < 0 ? 1.1 : 0.9), e.clientX - rc.left, e.clientY - rc.top); toZ(); };
      const close = v => { back.remove(); if (typeof src !== 'string') URL.revokeObjectURL(url); done(v); };
      back.querySelector('#cropx').onclick = () => close(null);
      back.querySelector('#cropok').onclick = () => {
        const sx = -ox / k, sy = -oy / k, sw = VW / k, sh = VH / k;  // the frame, in the photo's own pixels
        const cut = (OW, q, max) => {
          const cv = document.createElement('canvas'), OH = Math.round(OW / A);
          cv.width = OW; cv.height = OH;
          const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, OW, OH);
          g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
          g.drawImage(img, sx, sy, sw, sh, 0, 0, OW, OH);
          let data = cv.toDataURL('image/jpeg', q);
          while (data.length > max && q > 0.4) { q -= 0.08; data = cv.toDataURL('image/jpeg', q); }
          return data;
        };
        const HW = Math.round(Math.min(PHOTO_HD_W, sw));
        close({ data: cut(480, 0.86, 120000), hd: HW > 560 ? cut(HW, 0.92, PHOTO_HD_CHARS) : '' });
      };
    }));
}
/** Someone who started without coming through the app (a referral, another office). */
function addStarterSheet(we, coaches) {
  closeSheet(true);
  const mon = addDays(we, -6), back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Add a starter"><div class="grab"></div>' +
    '<div class="sheet-h"><div style="min-width:0"><div class="label muted">Day 1 week ending ' + h(fmt(we)) + '</div><div class="display">Add someone who started</div></div></div>' +
    '<div id="asf"><p class="small muted" style="margin:0 0 6px">Only for someone who didn\'t come through the app. Everyone ticked Arrived on Day 1 is on the list already.</p>' +
    '<label class="q">Full name</label><input type="text" id="asname" autocomplete="off" placeholder="First and last name">' +
    '<label class="q">Mobile</label><input type="tel" id="asmob" placeholder="07…">' +
    '<label class="q">Campaign</label>' + chips('co', ['HelloFresh', 'Fundraising', 'Modern Milkman'], 'HelloFresh') +
    '<label class="q">Day 1</label>' + chips('day1', [fmt(mon), fmt(addDays(mon, 1))], fmt(mon)) +
    '<label class="q">Coach</label><select id="ascoach"><option value="">—</option>' + (coaches || []).map(c => '<option value="' + h(c.id) + '">' + h(c.name) + '</option>').join('') + '</select>' +
    '<div id="aserr"></div><button class="btn block" id="assave" style="margin-top:14px">Add</button><button class="btn ghost block" id="ascancel" style="margin-top:8px">Cancel</button></div></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const f = back.querySelector('#asf'); bindChips(f);
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#ascancel').onclick = () => closeSheet();
  back.querySelector('#assave').onclick = e => {
    const btn = e.currentTarget; busy(btn, true, 'Adding…');
    call('addStarter', { weekEnding: we, full_name: back.querySelector('#asname').value, mobile: back.querySelector('#asmob').value,
      company: chipVal(f, 'co') === 'Fundraising' ? 'LINK' : 'JUSS', campaign: chipVal(f, 'co') === 'Modern Milkman' ? 'TMM' : '', day1_date: chipVal(f, 'day1') === fmt(addDays(mon, 1)) ? addDays(mon, 1) : mon, coach_id: back.querySelector('#ascoach').value })
      .then(nr => { S.avail[we].rows.push(nr); closeSheet(); render(true); toast('Added ✓ Tap them to fill in their days'); })
      .catch(x => { busy(btn, false); showErr(back.querySelector('#aserr'), x.message); });
  };
}
/** The week as the old sheet looked: a table per campaign, Monday to Sunday IN / OUT, in the Appointments PDF's look. */
function availPdf(we, wk, rows) {
  const mon = addDays(we, -6 + (wk === 2 ? 7 : 0)), key = wk === 2 ? 'w2' : 'w1', inN = i => rows.filter(r => r[key][i] === 'I').length;
  // A = one of the best new starts (Angad, 27 Oct): their name highlighted in HelloFresh green
  const row = r => ({ fill: /[IO]/.test(r[key]) ? '' : 'amber', mark: r.grade === 'A' ? 'hf' : '', note: r.notes || '', cells: [r.full_name, r.mobile || '', (r.coach_name || '').split(' ')[0], r.driver || ''].concat(
    r[key].split('').map((x, i) => wk === 1 && addDays(mon, i) < r.day1_date ? ['-', 'grey'] : x === 'I' ? ['IN', 'green', true] : x === 'O' ? ['OUT', 'grey'] : '')) });
  const g = (camp, head) => { const l = rows.filter(r => avCamp(r) === camp); return { head: head + ' · ' + l.length, rows: l.map(row) }; };
  return listPdf({
    name: avName(we, wk), heading: 'NS Availability · Week ' + wk, sub: 'Started week ending ' + fmtLong(we) + ' ' + we.slice(0, 4) + '  ·  Week ' + wk + ': ' + fmt(mon) + ' – ' + fmt(addDays(mon, 6)) + '  ·  LINK Marketing & JUSS Marketing',
    boxes: [[rows.length, 'Starters'], [rows.filter(r => r.driver === 'Yes').length, 'Drivers', 'green'], [rows.filter(r => !/[IO]/.test(r[key])).length, 'No days yet', rows.some(r => !/[IO]/.test(r[key])) ? 'amber' : '']],
    line: 'In each day: ' + AV_DAY.map((d, i) => d + ' ' + inN(i)).join(' · ') + (rows.some(r => r.grade === 'A') ? '   ·   Name in green = A, one of the best new starts' : ''),
    cols: [['#', 16], ['Name', 133], ['Contact', 68], ['Coach', 70], ['Driver', 40]].concat(AV_DAY.map(d => [d, 28])),  // notes in full under each row
    groups: [g('HF', 'HelloFresh'), g('FR', 'Fundraising')].concat(rows.some(r => avCamp(r) === 'TMM') ? [g('TMM', 'The Modern Milkman')] : []), empty: 'Nobody started that week.',
  });
}
/** ⬇️ Save on a poster. iPhone: the Share sheet, whose "Save Image" puts it in Photos (a download there only lands in Files,
 *  as a grey "JPG" page with "Open in Preview": Angad, 27 Oct). Everywhere else: a normal download. */
function savePoster(file, url) {
  const files = [].concat(file), urls = [].concat(url);
  if (IS_IOS && navigator.canShare && navigator.canShare({ files: files })) {
    toast(files.length > 1 ? 'Tap "Save ' + files.length + ' Images" to put them in Photos.' : 'Tap "Save Image" to put it in Photos.');
    navigator.share({ files: files }).catch(e => { if (e && e.name !== 'AbortError') toast('Press and hold the poster, then "Save to Photos".'); });
    return;
  }
  files.forEach((f, i) => { const a = document.createElement('a'); a.href = urls[i]; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); });
}
/** The new starters poster (Angad, 27 Oct): the app's welcome header, HELLO FRESH and FUNDRAISING ribbons and Mission footer,
 *  with each starter as on the team's Canva pages: their head-and-shoulders photo, NAME, and "OFFICE" (booked from the office)
 *  or "HASINI - PR" (their coach). Office first, then each coach's starters together. */
function availPoster(we, wk, rows) {
  if (!window.JLBulletin) return toast('Posters work in the installed app. Open it from your home-screen icon.');
  const img = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  // From each starter's full-size photo (23 Nov), one at a time; someone with only the small copy is drawn from that
  toast(rows.some(r => r.photo_hd) ? 'Getting the full-size photos…' : 'Making the poster…');
  rows.reduce((ch, r) => ch.then(l => hdPhoto(r).then(img).then(i => l.concat([i]))), Promise.resolve([])).then(pics => JLBulletin.load('').then(assets =>
    Promise.all(pics.map(p => (p ? JLBulletin.autoFrame(p, '') : null))).then(frames => {
      const coach = r => (r.office ? '' : (r.coach_name || '').split(' ')[0]);
      const n = {}; rows.forEach(r => { n[coach(r)] = (n[coach(r)] || 0) + 1; });
      const groups = [['JUSS', 'HELLO FRESH', 'HF'], ['LINK', 'FUNDRAISING', 'FR'], ['JUSS', 'THE MODERN MILKMAN', 'TMM']].map(g => {
        const mine = rows.map((r, i) => ({ r: r, i: i })).filter(x => avCamp(x.r) === g[2]).sort((a, b) => {
          const ca = coach(a.r), cb = coach(b.r);
          return (ca ? 1 : 0) - (cb ? 1 : 0) || n[cb] - n[ca] || ca.localeCompare(cb) || a.r.full_name.localeCompare(b.r.full_name);
        });
        return { co: g[0], label: g[1], camp: g[2], people: mine.map(x => ({ name: x.r.full_name, label: coach(x.r) ? coach(x.r) + ' - PR' : 'Office', photo: pics[x.i], frame: frames[x.i] })) };
      });
      const cv = JLBulletin.draw(document.createElement('canvas'), 'starters', { title: 'WELCOME OUR NEW STARTERS', sub: 'WEEK ' + wk + '  |  DAY 1 W/E ' + we.slice(8, 10) + '/' + we.slice(5, 7) + '/' + we.slice(0, 4), groups: groups },
        Object.assign({}, BULL_DEFAULTS, store.get('bullOpts') || {}), assets);
      cv.toBlob(blob => {
        const name = 'JL-new-starters-' + we + '.jpg', file = new File([blob], name, { type: 'image/jpeg' }), url = URL.createObjectURL(blob);
        const info = { we: we, groups: groups.filter(g => g.people.length).map(g => ({ camp: g.camp, people: g.people.map(p => p.name + ' · ' + p.label.toUpperCase() + (p.photo ? ' · photo' : '')) })) };
        closeSheet(true);
        const back = document.createElement('div');
        back.className = 'sheet-back';
        back.innerHTML = '<div class="sheet pdfprev" role="dialog" aria-label="Poster"><div class="grab"></div><div class="sheet-h"><div style="min-width:0"><div class="label muted">Poster · ' + rows.length + ' starters</div><div class="display">New starters</div></div>' +
          '<button type="button" class="iconbtn sheetx" id="avpx" aria-label="Close">✕</button></div>' +
          '<img id="avpimg" src="' + url + '" alt="New starters poster" style="width:100%;border-radius:14px" data-info="' + h(JSON.stringify(info)) + '">' +
          '<div class="bullbtns pdfbtns"><button class="btn wa" id="avpshare">📤 Share to WhatsApp</button><button class="btn ghost" id="avpsave">⬇️ Save</button></div></div>';
        document.body.appendChild(back);
        document.body.style.overflow = 'hidden';
        back.onclick = e => { if (e.target === back) closeSheet(); };
        back.querySelector('#avpx').onclick = () => closeSheet();  // the poster fills the screen: nothing outside it to tap (Angad, 27 Oct)
        back.querySelector('#avpshare').onclick = () => {
          if (navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file] }).catch(() => {});
          else { savePoster(file, url); toast('Saved. Open WhatsApp and attach the image.'); }
        };
        back.querySelector('#avpsave').onclick = () => savePoster(file, url);
      }, 'image/jpeg', 0.9);
    }))).catch(e => toast('Couldn\'t make the poster: ' + e.message));
}

// ───── QR codes for the presentation slides (admin) ─────
/** Slide-ready PNG: title, big QR, caption. Same code forever, so it can live on the slides. */
function slideQR(url, title, caption, colour) {
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  const n = qr.getModuleCount(), cell = Math.floor(860 / (n + 4)), size = cell * (n + 4);
  const W = 1000, H = size + 300;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.fillStyle = colour; x.fillRect(0, 0, W, 150);
  x.fillStyle = '#fff'; x.font = '800 64px -apple-system, Segoe UI, Roboto, Arial'; x.textAlign = 'center';
  x.fillText(title, W / 2, 98);
  const ox = Math.floor((W - size) / 2), oy = 170;
  x.fillStyle = '#111';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) x.fillRect(ox + (c + 2) * cell, oy + (r + 2) * cell, cell, cell);
  x.fillStyle = '#2F2F38'; x.font = '600 38px -apple-system, Segoe UI, Roboto, Arial';
  x.fillText(caption, W / 2, oy + size + 80);
  return cv.toDataURL('image/png');
}

const QR_CAPTIONS = { checkin: 'Takes 1 minute 👋', eval: '4 minutes · your answers shape your next step' };
// ───── Chase tab: nobody drops out of the pipeline. Admins: everyone, by booker (one tap nudges them). Bookers: their own. ─────
// Week by week (week ending Sunday); anything older still open is "carried over". Day 1 people are on the Day 1 tab only.
// Same rule as leakOf() / chaseWeek() in Code.gs (the nudges and the badge use those); re-run here so a change shows straight away.
const LEAKS = { stale: '🔴 Stale: close it out', log: '📞 Log the call', callback: '🔁 Call back', noshow: '🎓 Missed Day 1: rebook', tick: '☑️ Day 1 not ticked' };
const BOOKER_LEAKS = ['stale', 'log', 'callback', 'noshow'];
/** Same rule as the server's. noshow / tick: a missed Day 1 to rebook, a Day 1 nobody ticked: on Chase only, for 14 days from that
 *  Day 1 (Angad, 11 Nov: off the Day 1 tab's "Still to sort from an earlier week"). */
function leakOf(c, today, days) {
  const from = addDays(today, -((days || 14) - 1));
  if (c.outcome === 'Academy booked') {
    if (c.admin_status === 'pending' || c.admin_status === 'rejected' || !c.academy_date || c.academy_date > today || c.academy_date < from) return '';
    return c.day1_status === 'no_show' ? 'noshow' : !c.day1_status && c.academy_date < today ? 'tick' : '';
  }
  if (!(c.in_room === true || c.in_room === 'TRUE') || c.non_qual || c.rag === 'W') return '';
  if (c.outcome === 'No answer' || wantsCb(c.outcome)) return c.attended_date < from && !(c.callback_at > londonNow()) ? 'stale' : 'callback';
  if (c.attended_date < from) return '';
  return c.outcome ? '' : 'log';
}
/** The week a chase belongs to: its appointment's week, or a later call-back's week ("call me next Tuesday"). */
function chaseWeek(c) {
  if (c.outcome === 'Academy booked') return weekEndingOf(c.academy_date);  // a missed or unticked Day 1: that Day 1's week
  const cb = String(c.callback_at || '').slice(0, 10); return weekEndingOf(cb > c.attended_date ? cb : c.attended_date);
}
/** The Chase tab's number: this week's people to chase (an older server's "3+8", carried over, still reads right). */
function chaseBadge() { const n = S.chaseN || 0, cc = S.chaseCarry || 0; return cc && n > cc ? (n - cc) + '+' + cc : n > 99 ? '99+' : String(n); }
function msgRebook(c) {
  return 'Hey ' + c.first_name + '! 👋' + heartOf(c) + '\n\n' +
    'We missed you at *BA Academy Day 1* with *' + brandOf(c) + '* on ' + fmtLong(c.academy_date) + ' 😕 Everything OK?\n\n' +
    'Your place is still there: let\'s get you *rebooked*. Which day works for you? 📅\n\n' +
    '– ' + S.me.user.name.split(' ')[0] + ', ' + brandOf(c);
}
function paintTabs() { const tb = document.getElementById('tabbar'); if (tb && S.me) setHtml(tb, tabs().map(t => '<button data-tab="' + t[0] + '" class="' + (S.tab === t[0] ? 'on' : '') + '">' + icon(t[0]) + (t[0] === 'chase' && S.chaseN ? '<i class="tbadge">' + chaseBadge() + '</i>' : '') + (t[0] === 'mine' && !isAdmin() && doNow().length ? '<i class="tbadge">' + doNow().length + '</i>' : '') + (t[0] === 'book' && (webToCall().length || baToDo()) ? '<i class="tbadge">' + (webToCall().length || baToDo()) + '</i>' : '') + '<span' + (t[1].length > 10 ? ' class="tl"' : '') + '>' + t[1] + '</span></button>').join('')); }
/** Make `from` look like `to`, keeping every node that's already right (and its taps / listeners). Rows match by data-id. */
function morph(from, to, inner) {
  if (!inner) {  // the page itself keeps its own id / classes; only what's inside it changes
    const at = from.attributes, bt = to.attributes;
    for (let i = at.length - 1; i >= 0; i--) if (!to.hasAttribute(at[i].name)) from.removeAttribute(at[i].name);
    for (let i = 0; i < bt.length; i++) if (from.getAttribute(bt[i].name) !== bt[i].value) from.setAttribute(bt[i].name, bt[i].value);
  }
  const a = Array.from(from.childNodes), b = Array.from(to.childNodes);
  b.forEach((n, i) => {
    const o = a[i];
    if (!o) return from.appendChild(n);
    if (o.isEqualNode(n)) return;
    const idOf = x => x.nodeType === 1 ? x.getAttribute('data-id') || x.getAttribute('data-for') || '' : '';
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName || idOf(o) !== idOf(n)) return from.replaceChild(n, o);
    if (o.nodeType !== 1) { o.nodeValue = n.nodeValue; return; }
    morph(o, n);
  });
  for (let i = b.length; i < a.length; i++) from.removeChild(a[i]);
}
/** Only touch the page when the markup really changed (a tap on a button that's being replaced gets lost). */
function setHtml(el, html) { if (el._html !== html) { el.innerHTML = html; el._html = html; } }
function loadChase() {
  if (S.chaseP) return S.chaseP;
  S.chaseP = call('chaseList').then(r => {
    const pend = pendingIds(), old = S.chase;  // keep changes still on their way to the Sheet
    if (old && pend.length) r.items = r.items.map(x => pend.indexOf(x.id) >= 0 ? old.items.filter(y => y.id === x.id)[0] || x : x);
    S.chase = r; S.chaseAt = Date.now(); saveCache();
    return r;
  });
  const done = () => { S.chaseP = null; }; S.chaseP.then(done, done);
  return S.chaseP;
}
function loadAcademy() {
  if (S.academyP) return S.academyP;
  const asked = SAVES;
  S.academyP = call('academyList').then(r => {
    // Someone saved on this phone after this request left (a tick, 🚫 Dropped out), or a change still on its way: this answer
    // may have been read before it, so their row stays as this phone has it (24 Nov: nothing stopped an older answer putting a
    // just-dropped starter back to "expected" until the next refresh, five minutes later)
    const pend = pendingIds(), old = S.academy;
    if (old) r.items = r.items.map(x => SAVED_AT[x.id] > asked || pend.indexOf(x.id) >= 0 || D1_SAVING[x.id] > 0 ? old.items.filter(y => y.id === x.id)[0] || x : x);
    S.academy = r; S.academyAt = Date.now(); saveCache(); return r;
  });
  const done = () => { S.academyP = null; }; S.academyP.then(done, done);
  return S.academyP;
}
/** What a Day 1 list shows, as one string: has anything on it changed? */
function d1Sig(r) { return JSON.stringify([r.today, r.items, r.pending || []]); }
/** The Day 1 list again, quietly. The page is rebuilt only when something on it changed (another phone's tick), never under a
 *  finger or behind a sheet: a rebuild every few seconds for nothing would swallow taps. */
function academyQuiet() {
  return loadAcademy().then(r => {
    const quiet = () => !document.querySelector('.sheet-back');
    if (S.view === 'mine') { if (quiet()) render(true); return; }
    if (S.view !== 'academy' || d1Sig(r) === S.d1Drawn) return;
    whenCalm('d1', () => { if (S.view === 'academy' && S.academy && quiet() && d1Sig(S.academy) !== S.d1Drawn) drawAcademy(S.academy, true); });
  }).catch(() => {});
}
/** Chase and Day 1 load quietly in the background when the app opens (and every few minutes while it's open),
 *  so the first tap on them is as instant as every other tab. */
function prefetchLists(maxAge) {
  if (!S.me) return;
  const old = at => Date.now() - (at || 0) > (maxAge || LIST_STALE_MS);
  const quiet = () => !document.querySelector('.sheet-back');
  if ((isAdmin() || isBooker()) && old(S.chaseAt)) loadChase().then(() => { if (S.view === 'chase' && quiet()) drawChase(true); else if (S.view === 'mine' && quiet()) render(true); paintTabs(); }).catch(() => {});
  // The Day 1 tab on screen: on every poll, so a tick or a 🚫 Dropped out made on another phone shows here in seconds (24 Nov: it
  // was every five minutes, so Jess, Rubal and Christie each worked from their own copy of Monday's list)
  const d1Open = S.view === 'academy' && Math.abs(Date.now() - (S.academyAt || 0)) > D1_POLL_MS;
  if ((isAdmin() || isBooker()) && (old(S.academyAt) || d1Open)) academyQuiet();
}
function viewChase(quiet) {
  const id = S.viewId;
  if (S.chase) drawChase(quiet); else paint('Chase', '<p class="hint">Finding everyone who needs chasing…</p>' + skeleton(4));
  if (S.chase && Date.now() - (S.chaseAt || 0) < STALE_MS) return;  // fetched moments ago
  loadChase().then(() => { if (S.viewId === id) drawChase(true); }).catch(e => { if (S.viewId === id && !S.chase) paint('Chase', '<div class="err">' + h(/Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) into Apps Script first, then open this again.' : e.message) + '</div>'); });
}
function drawChase(quiet) {
  const r = S.chase, today = r.today || S.me.today, admin = isAdmin(), due = S.me.deadlineLabel || 'Fri 18:00', cw = weekEndingOf(today);
  const all = r.items.map(c => ({ c: c, k: leakOf(c, today, r.days), w: chaseWeek(c) })).filter(x => x.k && (admin || BOOKER_LEAKS.indexOf(x.k) >= 0));
  if (S.chaseWeekOn !== cw) { S.chaseWeek = cw; S.chaseWeekOn = cw; }  // a new week has started: back to this week
  const week = S.chaseWeek, isNow = week === cw;
  // Each week shows only its own people (Angad, 11 Nov: "just put the people that need to be chased from that particular week
  // ending… not always keep carried forward"). Nobody from an earlier week is listed again under this one: they stay open
  // under their own week, one line here says how many, and ‹ goes back to them.
  const list = all.filter(x => x.w === week), carry = [], before = all.filter(x => x.w < week);
  S.chaseN = all.filter(x => x.w === cw).length; S.chaseCarry = 0;
  const late = l => l.filter(x => x.k === 'log' && x.c.deadline && londonNow() > x.c.deadline).length;
  const count = (k, l) => (l || list).filter(x => x.k === k).length;
  const ahead = week < cw || all.some(x => x.w > week);  // after this week there's only somewhere to go if call-backs are booked
  const wk = '<div class="seg-nav"><div class="lbl"><span>' + (isNow ? 'This week · ending' : week < cw ? 'Week ending' : 'Coming up · week ending') + '</span><b>' + fmt(week) + '</b></div>' +
    '<button class="iconbtn" id="cprev" aria-label="Previous week">‹</button><button class="iconbtn" id="cnext" aria-label="Next week"' + (ahead ? '' : ' disabled') + '>›</button></div>';
  const v = { week: week, cw: cw, isNow: isNow, due: due, late: late, count: count, earlier: before.length, earlierWeek: before.map(x => x.w).sort().pop() || '' };
  const pdf = admin ? '<button class="btn ghost block" id="chasePdf" style="margin:2px 0 12px">📄 Chase w/e ' + h(fmt(week)) + ' (PDF)</button>' : '';
  const page = paint('Chase', wk + pdf + (admin ? chaseAdmin(list, carry, v) : chaseBooker(list, carry, v)), quiet);
  paintTabs();
  bindItems(page);
  const go = w => { S.chaseWeek = w; drawChase(true); window.scrollTo(0, 0); };
  page.querySelector('#cprev').onclick = () => go(addDays(week, -7));
  page.querySelector('#cnext').onclick = () => go(addDays(week, 7));
  const det = page.querySelector('details.carry'); if (det) det.ontoggle = () => { S.carryOpen = det.open; };
  const ce = page.querySelector('#cearlier'); if (ce) ce.onclick = () => go(v.earlierWeek);
  page.querySelectorAll('[data-cand]').forEach(b => { b.onclick = () => nav('cand', { id: b.dataset.cand }, true); });
  const ga = page.querySelector('#goAcademy'); if (ga) ga.onclick = () => nav('academy', {}, true);
  page.querySelectorAll('[data-d1wk]').forEach(b => { b.onclick = () => { S.d1Pick = { on: today, auto: false, we: b.dataset.d1wk }; nav('academy', {}, true); }; });
  if (!admin) return;
  page.querySelector('#chasePdf').onclick = () => savePdf(chasePdf(week, list, carry, due), chasePdfName(week) + '.pdf');
  const res = page.querySelector('#cres'), first = n => String(n).split(' ')[0];
  const nudge = (ids, btn) => {
    busy(btn, true, 'Sending…');
    call('chaseOutcomes', { ids: ids, week: week }).then(x => {
      busy(btn, false);
      // The list may have refreshed in the background while Google was sending: show it on the one on screen
      (document.getElementById('cres') || res).innerHTML = (x.nudged.length ? '<div class="flag green">🔔 Nudged: ' + h(x.nudged.map(first).join(', ')) + '</div>' : '') +
        (x.recently.length ? '<div class="flag amber">Already nudged in the last 30 min: ' + h(x.recently.map(first).join(', ')) + '</div>' : '') +
        (x.noApp.length ? '<div class="flag amber">Not in the app (use WhatsApp): ' + h(x.noApp.map(first).join(', ')) + '</div>' : '') +
        (!x.nudged.length && !x.recently.length && !x.noApp.length ? '<div class="flag green">Nothing left to chase 🎉</div>' : '');
    }).catch(e => { busy(btn, false); toast(/Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) first.' : e.message); });
  };
  const na = page.querySelector('#nudgeAll'); if (na) na.onclick = () => nudge([], na);
  page.querySelectorAll('[data-nudge]').forEach(b => { b.onclick = () => nudge([b.dataset.nudge], b); });
}
/** The headline for the week on screen: this week, an earlier week (what's still open) or a later one (call-backs booked). */
function chaseHead(n, v, unit) {
  if (v.isNow) return n ? n + ' ' + unit(n) + 'to chase this week' : 'Nothing to chase this week 🎉';
  if (v.week < v.cw) return n ? n + ' still open' : 'All closed out 🎉';
  return n ? n + ' call-back' + (n === 1 ? '' : 's') + ' booked' : 'No call-backs booked';
}
/** An earlier week on screen: everyone from it with no final answer yet, each with the buttons to close them out (or a call-back
 *  to keep chasing them: they move to that week). A missed Day 1 gets Call / message / Rebook. */
function carryCard(list, v, openFirst) {
  const l = list.filter(x => x.k !== 'tick');
  if (v.week >= v.cw || !l.length) return '';
  const open = S.carryOpen === undefined ? openFirst : S.carryOpen;
  return '<details class="card carry"' + (open ? ' open' : '') + '><summary><b>✅ Close them out · ' + l.length + '</b><span>w/e ' + fmt(v.week) + '</span></summary>' +
    '<p class="hint" style="margin:6px 0 2px">No final answer yet. Close each one out, or book a call-back to keep chasing them (they move to that week).</p>' +
    '<div class="list">' + l.map(x => item(x.c, true, x.k === 'noshow' ? 'rebook' : 'close')).join('') + '</div></details>';
}
/** One line, not a list: how many are still open in the weeks before the one on screen, and the way back to them. */
function earlierLine(v) {
  return v.earlier ? '<button type="button" class="linkbtn" id="cearlier" style="display:block;margin:10px 0 0;text-align:left">↩️ ' + v.earlier + ' still open in earlier weeks: go to w/e ' + h(fmt(v.earlierWeek)) + ' ›</button>' : '';
}
/** Booker: their own people for the week, grouped by what to do, with the call / WhatsApp / log buttons right there. */
function chaseBooker(list, carry, v) {
  const kind = x => x.k === 'noshow' ? 'rebook' : v.week < v.cw ? 'close' : x.k === 'log' || x.c.outcome !== 'No answer' ? 'call' : 'noanswer';
  const why = { stale: 'over 2 weeks: booked or declined?', log: 'by ' + v.due, callback: 'still warm: call them', noshow: 'the last 14 days: get them rebooked' };
  const n = list.length, lt = v.late(list);
  const sub = v.isNow ? (n ? 'Everyone here could drop out of your pipeline. Sort them before ' + h(v.due) + '.' + (lt ? ' <b class="red">' + lt + ' outcome' + (lt === 1 ? '' : 's') + ' LATE.</b>' : '') : 'This week\'s pipeline is clean. Keep it that way.')
    : v.week < v.cw ? (n ? 'Still no final answer from that week. Close each one out.' : 'Everyone from that week has a final answer.') : 'The call-back times people asked for. You get a reminder at each one.';
  return '<div class="card"><div class="display" style="font-size:24px">' + chaseHead(n, v, () => '') + '</div><p class="hint" style="margin:6px 0 0">' + sub + '</p>' + earlierLine(v) + '</div>' +
    carryCard(list, v, true) +
    BOOKER_LEAKS.map(k => {
      const l = list.filter(x => x.k === k);
      return l.length ? '<div class="section-h"><b>' + LEAKS[k] + ' · ' + l.length + '</b><span>' + h(k === 'log' && v.late(l) ? v.late(l) + ' LATE' : why[k]) + '</span></div><div class="list">' + l.map(x => item(x.c, true, kind(x))).join('') + '</div>' : '';
    }).join('') +
    '<button class="btn ghost block" id="goAcademy" style="margin-top:14px">🎓 My Day 1 starters</button>';
}
/** Admin: the week's people at risk, one card per booker (with what they're carrying over), one tap to nudge them all (or post
 *  the list to the team WhatsApp). */
function chaseAdmin(list, carry, v) {
  const users = S.users || [], first = n => String(n).split(' ')[0], by = {};
  const KEYS = BOOKER_LEAKS.concat('carry'), label = k => k === 'carry' ? '↩️ Carried over' : LEAKS[k];
  const add = (x, k) => { const b = (by[x.c.booker_id] = by[x.c.booker_id] || { id: x.c.booker_id, name: x.c.booker_name, company: x.c.company, L: {}, n: 0 }); (b.L[k] = b.L[k] || []).push(x); b.n++; };
  // A Day 1 nobody ticked is the admins' own job (Arrived / No-show on the Day 1 tab), not a booker's
  const ticks = list.filter(x => x.k === 'tick'), missed = list.filter(x => x.k === 'noshow').length;
  list.filter(x => x.c.booker_id && x.k !== 'tick').forEach(x => add(x, x.k));
  carry.filter(x => x.c.booker_id).forEach(x => add(x, 'carry'));
  const rows = Object.keys(by).map(k => by[k]).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const noBooker = list.concat(carry).filter(x => !x.c.booker_id && x.k !== 'tick');
  const nm = l => l.map(x => '<button class="nm" data-cand="' + h(x.c.id) + '">' + h(x.c.first_name) + '</button>').join('');
  const names = l => l.map(x => x.c.first_name).join(', ');
  const people = list.length, lt = v.late(list), canNudge = rows.length && v.week <= v.cw;
  const tally = BOOKER_LEAKS.map(k => v.count(k) ? LEAKS[k].split(' ')[0] + ' ' + v.count(k) + ' ' + { stale: 'stale', log: 'to log' + (lt ? ' (' + lt + ' LATE)' : ''), callback: 'call back', noshow: 'missed Day 1' }[k] : '')
    .concat(ticks.length ? ['☑️ ' + ticks.length + ' Day 1 not ticked'] : [], carry.length ? ['↩️ ' + carry.length + ' carried over'] : []).filter(String).join(' · ');
  const group = '⏰ *Pipeline check: week ending ' + fmt(v.week) + '*\n_Outcomes due ' + v.due + '_\n' +
    rows.map(b => '\n*' + first(b.name) + '*\n' + KEYS.filter(k => b.L[k]).map(k => label(k) + ': ' + names(b.L[k])).join('\n')).join('\n') +
    '\n\nSort them now 👉 ' + ((S.me.links && S.me.links.staff) || '');
  const noApp = id => { const u = users.filter(x => x.id === id)[0]; return u && !u.email; };
  const row = b => '<div class="trow"><span class="av co-' + h(b.company) + '">' + h(initials(b.name)) + '</span><div class="main"><div class="name">' + h(b.name) + ' <span class="co ' + h(b.company) + '">' + h(b.company) + '</span></div>' +
    KEYS.filter(k => b.L[k]).map(k => '<div class="leakline">' + label(k) + ': ' + nm(b.L[k]) + '</div>').join('') +
    (noApp(b.id) ? '<div class="sub wrap muted">Not in the app yet: WhatsApp only</div>' : '') + '</div>' +
    (noApp(b.id) || !canNudge ? '' : '<button class="btn ghost sm" data-nudge="' + h(b.id) + '">🔔 Nudge</button>') + '</div>';
  const sub = rows.length || noBooker.length || ticks.length
    ? 'across ' + rows.length + ' booker' + (rows.length === 1 ? '' : 's') + (noBooker.length ? ' + ' + noBooker.length + ' with no booker' : '') + (tally ? ' · ' + h(tally) : '')
    : v.isNow ? 'Every appointment this week has an outcome.' : v.week < v.cw ? 'Everyone from that week has a final answer.' : 'Call-backs people ask for that week show here.';
  return '<div class="card"><div class="display" style="font-size:24px">' + chaseHead(people, v, n => (n === 1 ? 'person' : 'people') + ' ') + '</div>' +
    '<p class="hint" style="margin:6px 0 0">' + sub + '</p>' +
    (canNudge ? '<div class="bullbtns" style="margin-top:12px"><button class="btn" id="nudgeAll">🔔 Nudge all ' + rows.length + '</button><a class="btn wa" id="waGroup" target="_blank" rel="noopener" href="' + h('https://wa.me/?text=' + encodeURIComponent(group)) + '">💬 Post to team WhatsApp</a></div>' +
      '<p class="hint" style="margin:8px 0 0">Nudge = an alert on each booker\'s phone listing exactly who to chase from ' + (v.isNow ? 'this' : 'that') + ' week (email if they\'re not set up). WhatsApp = the same list for the bookers\' group.</p>' : '') +
    earlierLine(v) + '</div>' +
    '<div id="cres"></div>' +
    (noBooker.length || ticks.length ? '<div class="card needs"><b>👀 Needs you</b>' + (noBooker.length ? '<div class="leakline">❓ No booker: ' + nm(noBooker) + '</div>' : '') +
      (ticks.length ? '<div class="leakline">' + LEAKS.tick + ': ' + ticks.map(x => '<button class="nm" data-d1wk="' + weekEndingOf(x.c.academy_date) + '">' + h(x.c.first_name) + ' · ' + h(fmt(x.c.academy_date)) + '</button>').join('') +
        '</div><p class="small muted" style="margin:6px 0 0">Tap a name for that Day 1 list, then Arrived or No-show.</p>' : '') + '</div>' : '') +
    (missed || ticks.length ? '<p class="hint" style="margin:0 2px 10px">🎓 A missed Day 1, or one nobody ticked, is listed under that Day 1\'s week for 14 days from that Day 1, then drops off. Rebook them (tap the name) or close them out.</p>' : '') +
    carryCard(list, v, false) +
    (rows.length ? '<div class="list alist">' + rows.map(row).join('') + '</div>' : '');
}

// ───── Day 1 list: everyone booked onto the BA Academy, who's confirmed, who turned up ─────
/** "Monday 5th October" */
function fmtOrd(ymd) { const d = D(ymd), n = d.getUTCDate(), v = n % 100, sx = ['th', 'st', 'nd', 'rd']; return DAYS_LONG[d.getUTCDay()] + ' ' + n + (sx[(v - 20) % 10] || sx[v] || sx[0]) + ' ' + MONTHS_LONG[d.getUTCMonth()]; }
/** The Day 1 reminder (Jess / Rubal's wording). Jess / Rubal send it to every starter at 10:00 on the day (Day 1 tab → Send reminders).
 *  Fills in: first name, today / tomorrow + the date, their company (one, the one their Day 1 details came from: Angad, 26 Oct,
 *  not "Juss Marketing & Link Marketing") and its Google Maps pin, the sender's full name. */
function msgDay1Reminder(c) {
  const days = Math.round((D(c.academy_date) - D(S.me.today)) / 86400000);
  const when = (days === 0 ? 'today, ' : days === 1 ? 'tomorrow, ' : 'on ') + fmtOrd(c.academy_date);
  return 'Hi ' + c.first_name + ',\n\n' +
    'Hope you are well.\n\n' +
    'Just a quick reminder that you’re due to start your training ' + when + ' at 1:30 PM 🕜, with ' + brandOf(c) + '\n\n' +
    '📍 Address:\n2nd Floor East, Automotive House,\nGrays Place, Slough, SL2 5AF.\n' + OFFICES[brandCo(c)].maps + '\n\n' +
    'Please aim to arrive 10 minutes early ⏰ and let us know if you have any questions 😊\n\n' +
    'Kindly reply ‘Yes’ to confirm your attendance ✅\n' +
    'We look forward to seeing you! 👋\n\n' +
    'Thanks\nKind Regards\n' + S.me.user.name + '\nIn Association with ' + brandOf(c);
}
/** Day 1: a tab for admins (Jess / Rubal tap through it on the day), a page for bookers (their own starters). */
function viewAcademy(quiet) {
  const id = S.viewId;
  if (S.academy) drawAcademy(S.academy, quiet); else paint(d1Title(), '<p class="hint">Loading everyone booked onto the Academy…</p>' + skeleton(4), false, d1Sub());
  if (S.academy && Date.now() - (S.academyAt || 0) < STALE_MS && !S.openRemind) return;  // fetched moments ago
  loadAcademy().then(r => {
    if (S.viewId !== id) return;
    if (!document.querySelector('.sheet-back')) drawAcademy(r, true);
    if (S.openRemind) { S.openRemind = false; const next = r.items.map(c => c.academy_date).filter(x => x >= r.today).sort()[0]; if (next) day1Sheet(next); }
  }).catch(e => { if (S.viewId === id && !S.academy) paint(d1Title(), '<div class="err">' + h(/Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) into Apps Script first, then open this again.' : e.message) + '</div>', false, d1Sub()); });
}
/** Day 1 for admins; a booker's own starters are their "New starts" tab (Angad, 29 Oct). */
function d1Title() { return isAdmin() ? 'Day 1' : 'New starts'; }
function d1Sub() { return !isAdmin() && S.tab !== 'academy'; }
function remindedToday(c) { return String(c.day1_reminded_at || '').slice(0, 10) === ((S.academy && S.academy.today) || S.me.today); }
/** One order for a Day 1 list on screen and in the week's New Starts List: JUSS on top, LINK below (Angad, 25 Oct: "always"); in
 *  each company everyone one booker booked together (Angad, 30 Oct: Nathan's were "three on top and one at the bottom"), the Office
 *  first, then whoever booked the most, as on the poster and the bell sheets, no booker last; in each booker's, Monday's then
 *  Tuesday's, by name, their no-shows last (19 Oct) and dropped out below them. */
function d1Order(list) {
  const co = c => c.company === 'JUSS' ? 0 : 1, out = c => c.day1_status === 'dropped' ? 2 : c.day1_status === 'no_show' ? 1 : 0;
  const rank = c => !c.booker_name ? 2 : c.office ? 0 : 1, key = c => co(c) + '|' + d1Grp(c), n = {};
  list.forEach(c => { n[key(c)] = (n[key(c)] || 0) + 1; });
  return list.slice().sort((a, b) => co(a) - co(b) || rank(a) - rank(b) || n[key(b)] - n[key(a)] || d1Grp(a).localeCompare(d1Grp(b)) ||
    String(a.booker_name || '').localeCompare(String(b.booker_name || '')) ||  // the Office's by who booked them (Megan's together, Rubal's together)
    out(a) - out(b) || a.academy_date.localeCompare(b.academy_date) || a.full_name.localeCompare(b.full_name));
}
/** Whose group a starter is in on the Day 1 list: the Office (admins and the office team), their booker, or no booker. */
function d1Grp(c) { return !c.booker_name ? 'No booker' : c.office ? 'Office' : String(c.booker_name); }
/** FR or HF: where a starter is placed, picked on Day 1 (Angad's 26 Oct list put JUSS starters in FR), else their company's: JUSS = HF, LINK = FR. */
function campaignOf(c) { return ['FR', 'HF', 'TMM'].indexOf(c.campaign) >= 0 ? c.campaign : c.company === 'JUSS' ? 'HF' : 'FR'; }
/** Not placed yet (Angad, 17 Dec 2026): nobody has tapped FR, HF or TMM for them, so it's only their company's default, and from
 *  me.bellTapFrom's week they don't go on a bell sheet until someone does. */
function campUnset(c) { return !!(S.me && S.me.bellTapFrom) && weekEndingOf(c.academy_date) >= S.me.bellTapFrom && ['FR', 'HF', 'TMM'].indexOf(c.campaign) < 0; }
/** The three campaigns (Angad, 10 Nov 2026): Fundraising (NDCS), HelloFresh and The Modern Milkman (JUSS). */
const CAMPS = ['FR', 'HF', 'TMM'], CAMP_NAME = { FR: 'Fundraising', HF: 'HelloFresh', TMM: 'Modern Milkman' };
/** A Day 1's results, as the team used to mark up the printed list for Angad on Tuesday morning (27 Oct): started of everyone
 *  booked, FR / HF, didn't continue after the day, starts by booker ("Office" for admins and the office team), and why the
 *  rest didn't start. Counted the same way as the 09:00 alert (day1Results in Code.gs). */
function d1Results(l) {
  const started = l.filter(c => c.day1_status === 'arrived'), by = {}, rest = l.filter(c => c.day1_status !== 'arrived' && c.day1_status !== 'dropped');
  started.forEach(c => { const k = !c.booker_name ? 'No booker' : c.office ? 'Office' : String(c.booker_name).split(' ')[0]; by[k] = (by[k] || 0) + 1; });
  return { booked: l.length, started: started.length, fr: started.filter(c => campaignOf(c) === 'FR').length, hf: started.filter(c => campaignOf(c) === 'HF').length, tmm: started.filter(c => campaignOf(c) === 'TMM').length,
    left: started.filter(c => c.day1_left_at).length, dropped: l.filter(c => c.day1_status === 'dropped').length,
    noShow: rest.filter(c => c.day1_status === 'no_show' || c.academy_confirmed_at).length, notConfirmed: rest.filter(c => c.day1_status !== 'no_show' && !c.academy_confirmed_at).length,
    byBooker: Object.keys(by).map(k => [k, by[k]]).sort((a, b) => b[1] - a[1] || (a[0] === 'Office' ? -1 : b[0] === 'Office' ? 1 : a[0].localeCompare(b[0]))) };
}
function d1ResultsLines(x) {
  const not = [x.dropped ? x.dropped + ' dropped out' : '', x.notConfirmed ? x.notConfirmed + ' didn\'t confirm' : '', x.noShow ? x.noShow + ' no-show' + (x.noShow > 1 ? 's' : '') : ''].filter(String);
  return [x.started + ' of ' + x.booked + ' started', 'FR ' + x.fr + ' · HF ' + x.hf + (x.tmm ? ' · TMM ' + x.tmm : '') + (x.left ? ' · ' + x.left + ' didn\'t continue' : ''),
    x.byBooker.map(b => b[0] + ' ' + b[1]).join(' · '), not.length ? 'Didn\'t start: ' + not.join(', ') : ''];
}
/** The Day 1 list as chosen on the tab (Angad, 26 Oct): only FR or HF (or both), By booker (JUSS then LINK, d1Order, the default) or names
 *  A–Z (no-shows, then dropped out, still at the bottom). The New Starts List follows it. */
function d1View(list) {
  const l = S.d1Camp ? list.filter(c => campaignOf(c) === S.d1Camp) : list;
  if (S.d1Sort !== 'az') return d1Order(l);
  const out = c => c.day1_status === 'dropped' ? 2 : c.day1_status === 'no_show' ? 1 : 0;
  return l.slice().sort((a, b) => out(a) - out(b) || a.full_name.localeCompare(b.full_name));
}
/** The Day 1 search box: rows that don't match the name or mobile hide as you type (the list isn't rebuilt, so the box keeps its place). */
function d1Search(root) {
  const q = String(S.d1Q || '').trim().toLowerCase();
  let digits = q.replace(/\D/g, ''); if (digits.indexOf('44') === 0) digits = '0' + digits.slice(2);
  root.querySelectorAll('.trow[data-q]').forEach(r => { r.hidden = !!q && r.dataset.q.indexOf(q) < 0 && !(digits.length >= 3 && r.dataset.q.replace(/\D/g, '').indexOf(digits) >= 0); });
  root.querySelectorAll('.d1grp').forEach(g => { g.hidden = !!q; });  // the booker headings go while searching
}
/** A tap on a starter's row means the search is done: the cursor leaves the search box first (27 Nov 2026). The list is never
 *  rebuilt while someone is typing there (drawAcademy waits for them to leave it), so with the cursor still in the box a save
 *  wasn't shown: on Thu 26 Nov Jess marked two starters dropped out, their rows stayed as they were, and she tapped No-show on
 *  both a minute later. iPhones don't move the cursor out of a box when a button is tapped. */
function d1Unfocus() { const a = document.activeElement; if (a && a.id === 'd1q') a.blur(); }
/** Some starters are booked for Tuesday instead of the usual Monday (Angad, 19 Oct): a Monday starter can move to
 *  Tuesday, a Tuesday one back to Monday (the undo), before the day or on it, while that day is still to come. */
function d1Move(c, today) {
  const w = D(c.academy_date).getUTCDay(), st = w === 1 ? 'next_day' : w === 2 ? 'prev_day' : '';
  if (!st) return null;
  const to = addDays(c.academy_date, st === 'next_day' ? 1 : -1);
  return to >= today ? { st: st, day: DAYS_LONG[D(to).getUTCDay()] } : null;
}
/** The Day 1 tab's week (its Sunday) until someone picks another with ‹ ›: this week while it still has a Day 1 to come
 *  (today or later), else next week. So Monday and Tuesday show the starters arriving, and from then on the week ahead. */
function d1DefaultWeek(r, today) {
  const we = weekEndingOf(today);
  return r.items.some(c => c.academy_date >= today && c.academy_date <= we) ? we : addDays(we, 7);
}
/** A week before what the Day 1 list holds (it starts at last week's Monday): fetched on its own when you go back to it. */
function loadD1Week(we) {
  S.d1Old = S.d1Old || {};
  if (S.d1Old[we] || S.d1Asking === we) return;
  S.d1Asking = we;
  call('academyList', { weekEnding: we }).then(x => {
    S.d1Old[we] = x; S.d1Asking = '';
    if (S.view === 'academy' && S.academy && S.d1Pick && S.d1Pick.we === we && !document.querySelector('.sheet-back')) drawAcademy(S.academy, true);
  }).catch(e => { S.d1Asking = ''; toast(e.message); });
}
function drawAcademy(r, quiet) {
  if (quiet && document.activeElement && document.activeElement.id === 'd1q') { S.d1Later = true; return; }
  const today = r.today || S.me.today, admin = isAdmin(), thisWe = weekEndingOf(today), from = r.from || addDays(today, -7);
  // Week by week, like the All tab (Angad, 20 Oct): the week picked with ‹ › (until the day changes), else the default
  if (!S.d1Pick || S.d1Pick.on !== today) S.d1Pick = { on: today, auto: true };
  if (S.d1Pick.auto) S.d1Pick.we = d1DefaultWeek(r, today);
  const we = S.d1Pick.we, mon = addDays(we, -6);
  const wk = mon < from ? (S.d1Old || {})[we] : { items: r.items.filter(c => c.academy_date >= mon && c.academy_date <= we) };
  if (!wk) loadD1Week(we);
  const items = wk ? wk.items : [], pool = items.concat(r.items), dates = [];
  // Photos (taken on this list on Day 1) live on availability: fetch the week's once anyone has arrived
  if (admin && items.some(c => c.day1_status === 'arrived') && !(S.avail || {})[we] && (S.avAsk || {})[we] !== true) {
    (S.avAsk = S.avAsk || {})[we] = true;
    loadAvail(we).then(() => { if (S.view === 'academy' && S.academy && !document.querySelector('.sheet-back')) drawAcademy(S.academy, true); }).catch(() => { S.avAsk[we] = false; });
  }
  items.forEach(c => { if (dates.indexOf(c.academy_date) < 0) dates.push(c.academy_date); });
  dates.sort();
  const label = x => { const n = Math.round((D(x) - D(today)) / 86400000); return fmtLong(x) + (n === 0 ? ' · TODAY' : n === 1 ? ' · TOMORROW' : ''); };
  const row = c => {
    const started = c.academy_date <= today, dropped = c.day1_status === 'dropped';
    // Dropped out (Angad, 26 Oct): just that, and Undo; no reminders, Day 1 details or onboarding for them
    const dq = ' data-q="' + h((c.full_name + ' ' + (c.mobile || '')).toLowerCase()) + '"', cp = campaignOf(c);
    // Where they go, FR, HF or TMM, picked on Day 1 (Angad, 27 Oct; TMM 10 Nov): FR in the NDCS purple, HF in HelloFresh green, TMM in Modern Milkman blue
    // Not tapped yet: nothing is lit, their company's default shows as "HF?", and they wait off the bell sheets until someone taps
    const unset = admin && campUnset(c);
    const camp = admin ? '<span class="campsw' + (unset ? ' unset' : '') + '" data-campsw="' + h(c.id) + '"' + (unset ? ' title="Not placed yet: tap FR, HF or TMM"' : '') + '>' +
        CAMPS.map(k => '<button type="button" class="' + k + (cp !== k ? '' : unset ? ' maybe' : ' on') + '" data-camp="' + k + '">' + k + (unset && cp === k ? '?' : '') + '</button>').join('') + '</span>'
      : '<span class="pill camp ' + cp + '">' + cp + '</span>';
    const left = c.day1_status === 'arrived' && c.day1_left_at;
    // Their photo, taken here on Day 1 by Jess / Rubal (Angad, 27 Oct): it's their availability photo, and it shows as their picture
    const avr = ((S.avail || {})[weekEndingOf(c.academy_date)] || { rows: [] }).rows.filter(x => x.candidate_id === c.id)[0], ph = avr && (S.avPh || {})[avr.id];
    const pic = ph ? '<img class="av avph" src="' + (thumbNow(avr.id) || ph) + '" data-thumb="' + h(avr.id) + '" data-view="' + h(avr.id) + '" alt="">' : avatar(c);
    const camBtn = admin && started && c.day1_status === 'arrived' && !left ? '<label class="btn sm ghost d1cam">📷 ' + (ph ? 'Retake' : 'Photo') +
      '<input type="file" accept="image/*" capture="environment" data-cam="' + h(c.id) + '" hidden></label>' : '';
    if (dropped) return '<div class="trow dropped" data-cand="' + h(c.id) + '"' + dq + '>' + avatar(c) + '<div class="main"><div class="name">' + h(c.full_name) + ' <span class="co ' + h(c.company) + '">' + h(c.company) + '</span></div>' +
      '<div class="sub">' + (c.booker_name ? 'booked by ' + h(c.booker_name) : 'no booker') + (closedBy(c) ? ' · closed by ' + h(closedBy(c)) : '') + '</div>' +
      '<div class="pills"><span class="pill">' + cp + '</span><span class="pill red">🚫 Dropped out</span>' + (c.day1_by ? '<span class="pill">' + h(String(c.day1_by).split(' ')[0]) + ' · ' + h(fmtTs(c.day1_at)) + '</span>' : '') + '</div></div>' +
      '<div class="d1btns"><button class="btn ghost sm" data-d1="dropped" data-id="' + h(c.id) + '">↩️ Undo</button></div></div>';
    // Two statuses only (⏳ / ✅) and one button to move them, so the button can't be read as a third status (Angad, 23 Oct)
    const pills = camp + (c.academy_confirmed_at ? '<span class="pill green">✅ Confirmed</span>' : '<span class="pill amber">⏳ Not confirmed yet</span>' +
        (c.day1_status ? '' : '<button type="button" class="btn ghost sm markyes" data-yes="' + h(c.id) + '">✅ Mark as confirmed</button>')) +
      // Not for someone who has confirmed: they had the details, however they were sent (20 Oct: Jasraj confirmed, still "not sent")
      (c.offer_sent_at || c.academy_confirmed_at || started ? '' : '<span class="pill red">Day 1 text not sent</span>') +
      (remindedToday(c) && !c.day1_status ? '<span class="pill blue">📲 Reminded ' + h(String(c.day1_reminded_at).slice(11, 16)) + '</span>' : '') +
      (left ? '<span class="pill red">🚪 Didn\'t continue</span>' : c.day1_status === 'arrived' ? '<span class="pill green">🎓 Arrived</span>' : c.day1_status === 'no_show' ? '<span class="pill red">❌ No-show</span>' : '') +
      (!admin || started ? '' : c.onboard_email_at ? '<span class="pill green">🚀 Onboarded</span>' : '<span class="pill amber">🚀 Welcome email to send</span>');
    // Moved here from Chase (19 Oct): the Day 1 details still to send come first (the reminder only makes sense after them),
    // and a no-show gets the rebook buttons
    const offer = !started && !c.offer_sent_at && !c.academy_confirmed_at && c.welcome_url && (admin || c.booker_id === S.me.user.id);
    const q = offer ? quickRow(c, 'offer') : started && c.day1_status === 'no_show' ? quickRow(c, 'rebook') : '';
    // Booked for Tuesday instead of Monday: "📅 Tuesday" on a Monday starter ("📅 Monday" on a Tuesday one, to undo),
    // before the day or on it: their Day 1 moves there
    const mv = d1Move(c, today);
    // A move, 🚫 Dropped out and 🚪 Didn't continue ask first, on a sheet that stays until it's answered (d1Ask, 24 Nov)
    const mvBtn = mv ? '<button class="btn sm ghost" data-d1="' + mv.st + '" data-day="' + mv.day + '" data-id="' + h(c.id) + '">📅 ' + mv.day + '</button>' : '';
    // 🚫 Dropped out (Angad, 26 Oct): any time until they've arrived
    const dropBtn = c.day1_status === 'arrived' ? '' : '<button class="btn sm ghost" data-d1="dropped" data-id="' + h(c.id) + '">🚫 Dropped out</button>';
    // Came on Day 1 but not back after it (the struck-through arrivals on the team's Tuesday list): Undo puts them back
    const leftBtn = c.day1_status !== 'arrived' ? '' : left ? '<button class="btn sm ghost" data-d1="stayed" data-id="' + h(c.id) + '">↩️ Undo</button>'
      : '<button class="btn sm ghost" data-d1="left" data-id="' + h(c.id) + '">🚪 Didn\'t continue</button>';
    // On the day and after it the ticks are the admins' (Jess, Rubal); a booker sees how it went (the pills)
    const act = started
      ? (!admin ? '' : '<div class="d1btns"><button class="btn sm ' + (c.day1_status === 'arrived' ? 'green' : 'ghost') + '" data-d1="arrived" data-id="' + h(c.id) + '">Arrived</button>' +
        '<button class="btn sm ' + (c.day1_status === 'no_show' ? 'red' : 'ghost') + '" data-d1="no_show" data-id="' + h(c.id) + '">No-show</button>' + camBtn + mvBtn + dropBtn + leftBtn + '</div>')
      : '<div class="d1btns">' + (offer ? '' : '<a class="btn ' + (c.no_whatsapp ? 'sms' : 'wa') + ' sm" data-rem1="' + h(c.id) + '" data-via="' + (c.no_whatsapp ? 'sms' : 'whatsapp') + '" target="_blank" rel="noopener" href="' + h(msgUrl(c, msgDay1Reminder(c))) + '">💬 Remind</a>') + mvBtn + dropBtn + '</div>';
    return '<div class="trow' + (q ? ' d1q' : '') + (left ? ' left' : c.day1_status === 'arrived' ? ' arrived' : '') + ' camp' + cp + '" data-cand="' + h(c.id) + '"' + dq + '>' + pic + '<div class="main"><div class="name">' + h(c.full_name) + ' <span class="co ' + h(c.company) + '">' + h(c.company) + '</span></div>' +
      '<div class="sub">' + (c.booker_name ? 'booked by ' + h(c.booker_name) : 'no booker') + (closedBy(c) ? ' · closed by ' + h(closedBy(c)) : '') + '</div>' +
      (c.offer_sent_at ? '<div class="sub d1by">🎉 Day 1 details ' + offerBy(c) + '</div>' : '') + '<div class="pills">' + pills + '</div></div>' + act + q + '</div>';
  };
  const block = x => {
    const all = d1View(items.filter(c => c.academy_date === x)), l = all.filter(c => c.day1_status !== 'dropped'), drop = all.length - l.length;
    if (!all.length) return '';  // nobody on that campaign that day
    const conf = l.filter(c => c.academy_confirmed_at).length;
    const arr = l.filter(c => c.day1_status === 'arrived').length, ns = l.filter(c => c.day1_status === 'no_show').length;
    const toRemind = l.filter(c => !c.day1_status), rem = toRemind.filter(remindedToday).length;
    const counts = (S.d1Camp ? S.d1Camp + ' only · ' : '') + l.length + ' expected · ' + conf + ' confirmed' + (l.length - conf ? ' · ' + (l.length - conf) + ' not' : '') + (drop ? ' · ' + drop + ' dropped out' : '') +
      (x <= today ? ' · ' + arr + ' arrived' + (ns ? ' · ' + ns + ' no-show' : '') + (x < today && toRemind.length ? ' · ' + toRemind.length + ' not ticked' : '') : '');
    const tools = admin && x >= today && toRemind.length ? '<div class="bullbtns d1tools"><button class="btn ' + (rem < toRemind.length ? 'wa' : 'ghost') + '" data-remall="' + x + '">📲 Send reminders · ' + rem + '/' + toRemind.length + '</button></div>' : '';
    // The day's results once it's happened (all of that day's starters, whatever the campaign filter): what Angad used to get on paper
    const res = admin && x <= today ? d1ResultsLines(d1Results(items.filter(c => c.academy_date === x))) : null;
    const resCard = res ? '<div class="card d1res" data-res="' + x + '"><b>🎓 ' + h(res[0]) + '</b><div>' + h(res[1]) + '</div><div class="small">' + h(res[2]) + '</div>' + (res[3] ? '<div class="small muted">' + h(res[3]) + '</div>' : '') + '</div>' : '';
    // Arrived, and nobody has tapped where they go: they're held off the bell sheets until someone does (Angad, 17 Dec)
    const toPlace = admin ? l.filter(c => c.day1_status === 'arrived' && !c.day1_left_at && campUnset(c)) : [];
    const place = toPlace.length ? '<div class="card tight small d1place" data-place="' + x + '">👆 <b>' + toPlace.length + ' not placed yet:</b> ' + h(toPlace.map(c => c.first_name).join(', ')) +
      '. Tap <b>FR</b>, <b>HF</b> or <b>TMM</b> on their row. Nobody goes on a bell sheet until it\'s tapped.</div>' : '';
    // Each booker's starters under their name (Angad, 30 Oct: "visually easier"), in the default order
    const grpN = {}, gk = c => c.company + '|' + d1Grp(c); all.forEach(c => { grpN[gk(c)] = (grpN[gk(c)] || 0) + 1; });
    const heads = S.d1Sort !== 'az' && Object.keys(grpN).length > 1;  // a booker's own New starts: just theirs, no heading
    const rows = all.map((c, i) => (heads && (!i || gk(all[i - 1]) !== gk(c)) ? '<div class="d1grp" data-grp="' + h(gk(c)) + '"><span class="co ' + h(c.company) + '">' + h(c.company) + '</span> ' +
      (d1Grp(c) === 'Office' ? '🏢 ' : '') + h(d1Grp(c)) + ' · ' + grpN[gk(c)] + '</div>' : '') + row(c)).join('');
    return '<div class="datehead">' + h(label(x)) + '</div><p class="hint" style="margin:-4px 4px 8px">' + h(counts) + '</p>' + resCard + place + tools + '<div class="list alist">' + rows + '</div>';
  };
  // Only the week on screen (31 Dec 2026: it listed every future starter on every week, a Day 1 booked for March included)
  const toOnb = admin ? r.items.filter(c => c.academy_date >= today && weekEndingOf(c.academy_date) === we && !c.onboard_email_at && c.day1_status !== 'dropped') : [];
  const pend = admin ? r.pending || [] : [];  // Academy bookings waiting on an admin (moved here from Chase)
  // (A no-show to rebook and a Day 1 nobody ticked from an earlier week used to sit here as "Still to sort": they're on Chase
  // only now, for 14 days from that Day 1 (Angad, 11 Nov). This tab is To onboard, Availability and the list.)
  const weekLbl = we === thisWe ? 'This week · ending' : we === addDays(thisWe, 7) ? 'Next week · ending' : we === addDays(thisWe, -7) ? 'Last week · ending' : 'Week ending';
  const lastWe = weekEndingOf(r.items.reduce((m, c) => c.academy_date > m ? c.academy_date : m, today)), maxWe = lastWe > addDays(thisWe, 7) ? lastWe : addDays(thisWe, 7);
  const weekNav1 = '<div class="seg-nav d1nav"><div class="lbl"><span>' + weekLbl + '</span><b>' + fmt(we) + '</b></div>' +
    '<button class="iconbtn" id="d1prev" aria-label="Previous week"' + (we <= addDays(thisWe, -26 * 7) ? ' disabled' : '') + '>‹</button>' +
    '<button class="iconbtn" id="d1next" aria-label="Next week"' + (we >= maxWe ? ' disabled' : '') + '>›</button></div>';
  // One New Starts List for the week: Monday's and Tuesday's starters together, each with their start day
  const weekTools = admin && items.length ? '<div class="bullbtns d1tools"><button class="btn ghost" data-pdf="' + mon + '">📄 New Starts List (PDF)</button></div>' : '';
  // Find someone, sort by name, one campaign (Angad, 26 Oct). The PDF follows the sort and the campaign.
  const live = items.filter(c => c.day1_status !== 'dropped'), nCamp = k => live.filter(c => campaignOf(c) === k).length;
  const fchip = (attr, v, on, label) => '<button type="button" class="chip' + (on ? ' on' : '') + '" ' + attr + '="' + v + '">' + label + '</button>';
  const filt = items.length ? '<div class="search d1search"><input type="search" id="d1q" placeholder="Search name or mobile" value="' + h(S.d1Q || '') + '"></div>' +
    '<div class="chips d1chips"><span class="d1lbl">Sort</span>' + fchip('data-d1sort', '', S.d1Sort !== 'az', 'By booker') + fchip('data-d1sort', 'az', S.d1Sort === 'az', 'Name A–Z') + '</div>' +
    '<div class="chips d1chips"><span class="d1lbl">Campaign</span>' + fchip('data-d1camp', '', !S.d1Camp, 'All <b>' + live.length + '</b>') + fchip('data-d1camp', 'FR', S.d1Camp === 'FR', 'FR <b>' + nCamp('FR') + '</b>') + fchip('data-d1camp', 'HF', S.d1Camp === 'HF', 'HF <b>' + nCamp('HF') + '</b>') +
      (nCamp('TMM') || S.d1Camp === 'TMM' ? fchip('data-d1camp', 'TMM', S.d1Camp === 'TMM', 'TMM <b>' + nCamp('TMM') + '</b>') : '') + '</div>' : '';  // the Modern Milkman, when anyone's placed there
  S.d1Drawn = d1Sig(r);
  const page = paint(d1Title(),
    (pend.length ? '<div class="card needs"><b>⚖️ Waiting on your decision · ' + pend.length + '</b><p class="small muted" style="margin:4px 0 2px">Booked onto the Academy, but marked RED or not suitable before. Tap a name to approve or decline.</p>' +
      pend.map(c => '<button class="nm" data-cand="' + h(c.id) + '">' + h(c.first_name) + ' · ' + h(fmt(c.academy_date)) + '</button>').join('') + '</div>' : '') +
    (toOnb.length ? '<div class="card needs onbq"><b>🚀 To onboard · ' + toOnb.length + '</b><p class="small muted" style="margin:4px 0 2px">Add them on Databyte, send Databyte\'s welcome email (it activates their FieldIQ login), then send ours. Tap a name.</p>' +
      toOnb.map(c => '<button class="nm" data-cand="' + h(c.id) + '">' + h(c.first_name) + '</button>').join('') + '</div>' : '') +
    (pend.length || toOnb.length ? '<div style="height:14px"></div>' : '') +
    (admin ? '<button class="btn ghost block" id="goAvail" style="margin:0 0 ' + (S.me.badges ? 8 : 12) + 'px">🗓️ Availability · Week 1 &amp; Week 2</button>' : '') +  // bookers: their NS Availability tab
    (S.me.badges ? '<button class="btn ghost block" id="goBadges" style="margin:0 0 12px">🪪 Badges · NDCS, HelloFresh &amp; TMM</button>' : '') +  // the badge team only (Angad, 10 Nov)
    weekNav1 + weekTools + filt +
    (!wk ? skeleton(3) : dates.length ? dates.map(block).join('')
      : empty('🎓', we === thisWe ? 'Nobody booked to start this week.' : we > thisWe ? 'Nobody booked to start that week yet.' : 'Nobody started that week.')) +
    '<p class="hint">' + (admin ? '📲 Send reminders: the Day 1 reminder to every starter, signed by you (Jess / Rubal: you get a nudge at 10:00 on the day). ✅ Confirmed = they tapped CONFIRM on their welcome page. Said yes on WhatsApp instead? Tap "Mark as confirmed". 📄 New Starts List: the week\'s sign-in sheet for the room. ' : '💬 Remind sends them the Day 1 reminder (time, address, Maps pin). ✅ Confirmed = they tapped CONFIRM on their welcome page. Said yes on WhatsApp instead? Tap "Mark as confirmed". ') +
    'Pulled out? Tap 🚫 Dropped out, then Yes, any time: they leave the reminders and the expected count and go to the bottom of the list (↩️ Undo puts them back). On Day 1, tap Arrived or No-show for everyone: that\'s your show-up rate. Booked for Tuesday instead of Monday? Tap 📅 Tuesday, then Yes, before the day or on it: they move to Tuesday\'s list (📅 Monday moves them back). The PDF shows the same ticks. ‹ › go week by week.</p>', quiet, d1Sub());
  const go = w => { S.d1Pick = { on: today, auto: false, we: w }; drawAcademy(r, true); window.scrollTo(0, 0); };
  page.querySelector('#d1prev').onclick = () => go(addDays(we, -7));
  const gav = page.querySelector('#goAvail'); if (gav) gav.onclick = () => nav('avail', { we: we }, true);
  const gbd = page.querySelector('#goBadges'); if (gbd) gbd.onclick = () => nav('badges', {}, true);
  page.querySelector('#d1next').onclick = () => go(addDays(we, 7));
  page.querySelectorAll('.trow[data-cand] .main').forEach(el => { el.onclick = () => nav('cand', { id: el.parentNode.dataset.cand }, true); });
  page.querySelectorAll('.nm[data-cand]').forEach(b => { b.onclick = () => nav('cand', { id: b.dataset.cand }, true); });
  bindItems(page);  // the Day 1 details / rebook buttons
  // Sent the Day 1 details from here → the reminder button takes its place straight away
  page.querySelectorAll('[data-send]').forEach(a => a.addEventListener('click', () => {
    const c = pool.filter(x => x.id === a.closest('.quick').dataset.for)[0];
    d1Unfocus();
    if (c) { c.offer_sent_at = londonNow(); setTimeout(() => { if (S.view === 'academy') drawAcademy(r, true); }, 400); }
  }));
  page.querySelectorAll('[data-remall]').forEach(b => { b.onclick = () => day1Sheet(b.dataset.remall); });
  // 📷 on an arrived starter: the phone's camera, saved as their availability photo (a small copy for lists and the full-size one)
  fillThumbs(page);
  bindPhotoViews(page, id => Object.keys(S.avail || {}).reduce((f, we) => f || (S.avail[we].rows || []).filter(x => x.id === id)[0], null));
  page.querySelectorAll('[data-cam]').forEach(inp => {
    inp.onchange = () => {
      d1Unfocus();
      const file = inp.files && inp.files[0], c = pool.filter(x => x.id === inp.dataset.cam)[0]; inp.value = ''; if (!file || !c) return;
      framePhoto(file, c.full_name).then(pic => {
        if (!pic) return;
        toast('Saving ' + c.first_name + '\'s photo…');
        return call('day1Photo', { id: c.id, data: pic.data, hd: pic.hd }).then(res => {
          S.avPh = S.avPh || {}; S.avPh[res.avail_id] = pic.data;
          hdKeep({ id: res.avail_id }, res, pic.hd);
          return loadAvail(res.weekEnding).then(() => { drawAcademy(S.academy || r, true); toast('📷 ' + c.first_name + '\'s photo saved'); });
        });
      }).catch(e => toast(e.message || 'Couldn\'t read that photo. Try again.'));
    };
  });
  // FR / HF: one tap, saved straight away (the list, the PDF, availability and the results follow it)
  page.querySelectorAll('[data-campsw] button').forEach(b => {
    b.onclick = e => {
      e.stopPropagation(); d1Unfocus();
      // A tap on the one already lit saves it too (their default, now set: it also sets the company they join)
      const c = pool.filter(x => x.id === b.parentNode.dataset.campsw)[0]; if (!c || c.campaign === b.dataset.camp) return;
      const was = c.campaign; c.campaign = b.dataset.camp; drawAcademy(r, true);
      // On its way: a list answer that lands before the save's own leaves this row as it's shown (D1_SAVING)
      let going = true; const landed = () => { if (going) { going = false; if (!--D1_SAVING[c.id]) delete D1_SAVING[c.id]; } };
      D1_SAVING[c.id] = (D1_SAVING[c.id] || 0) + 1;
      call('setCampaign', { id: c.id, campaign: b.dataset.camp }).then(nc => { Object.assign(c, nc); upsert(nc); landed(); toast(c.first_name + ' → ' + b.dataset.camp + ' · joins ' + brandOf(c)); })
        .catch(x => { landed(); c.campaign = was; drawAcademy(S.academy || r, true); toast(x.message); });
    };
  });
  page.querySelectorAll('[data-pdf]').forEach(b => { b.onclick = () => savePdf(day1Pdf(mon, d1View(items), { line: S.d1Sort !== 'az', camp: S.d1Camp }), newStartsName(mon) + '.pdf'); });
  page.querySelectorAll('[data-d1sort]').forEach(b => { b.onclick = () => { S.d1Sort = b.dataset.d1sort; drawAcademy(r, true); }; });
  page.querySelectorAll('[data-d1camp]').forEach(b => { b.onclick = () => { S.d1Camp = b.dataset.d1camp; drawAcademy(r, true); }; });
  const qbox = page.querySelector('#d1q');
  if (qbox) {
    qbox.oninput = () => { S.d1Q = qbox.value; d1Search(page); };
    qbox.onblur = () => { if (S.d1Later) { S.d1Later = false; drawAcademy(S.academy || r, true); } };
    d1Search(page);
  }
  page.querySelectorAll('[data-rem1]').forEach(a => a.addEventListener('click', () => markReminded(pool.filter(x => x.id === a.dataset.rem1)[0], a.dataset.via)));
  page.querySelectorAll('[data-yes]').forEach(b => {
    b.onclick = e => {
      e.stopPropagation();
      const c = pool.filter(x => x.id === b.dataset.yes)[0]; if (!c) return;
      d1Unfocus();
      saidYes(c, b).then(() => drawAcademy(r, true));
    };
  });
  page.querySelectorAll('[data-d1]').forEach(b => {
    b.onclick = () => {
      const c = pool.filter(x => x.id === b.dataset.id)[0]; if (!c) return;
      d1Unfocus();
      const move = b.dataset.d1 === 'next_day' || b.dataset.d1 === 'prev_day', drop = b.dataset.d1 === 'dropped' && c.day1_status !== 'dropped', leave = b.dataset.d1 === 'left';
      const st = move || leave || b.dataset.d1 === 'stayed' ? b.dataset.d1 : c.day1_status === b.dataset.d1 ? '' : b.dataset.d1;  // tap again to clear
      // `from` on a move: asked twice (the first answer lost on a bad signal), they still only move one day
      const save = () => call('markDay1', Object.assign({ id: c.id, status: st }, move ? { from: c.academy_date } : {})).then(nc => {
        Object.assign(c, nc); upsert(nc); closeSheet(true); drawAcademy(S.academy || r, true);
        toast(move ? '📅 ' + c.first_name + ' starts ' + fmtLong(nc.academy_date) + ' instead' : st === 'left' ? '🚪 ' + c.first_name + ': didn\'t continue' : st === 'stayed' ? '↩️ ' + c.first_name + ' is back on' : st === 'arrived' ? '🎓 ' + c.first_name + ' arrived' : st === 'no_show' ? c.first_name + ': no-show' : st === 'dropped' ? '🚫 ' + c.first_name + ': dropped out' : 'Cleared');
      });
      // Moving their Day 1, dropped out and "didn't continue" are bigger than a tick: they ask first (d1Ask). A tick and every Undo save on the tap.
      if (move || drop || leave) return d1Ask(c, move ? 'move' : drop ? 'drop' : 'left', save, move ? addDays(c.academy_date, st === 'next_day' ? 1 : -1) : '');
      busy(b, true, '…');
      save().catch(e => { busy(b, false); toast(e.message); });
    };
  });
}
/** "Are you sure?" for the three Day 1 changes that are bigger than a tick: 🚫 Dropped out, a move to the other day, 🚪 Didn't
 *  continue. A sheet that stays until it's answered (Angad, 24 Nov 2026: "we're clicking dropped out and it's not saving… it's
 *  just going back to its original form"). Until then the first tap turned the button into "Dropped out?" and only a second tap
 *  inside four seconds saved it: it read as done, so it was tapped once, and it went back by itself with nothing saved (Mon 23
 *  Nov: one drop reached the server all morning; four in a month). A save that fails says so here, and stays to be tried again. */
function d1Ask(c, kind, save, to) {
  closeSheet(true);
  const n = h(c.first_name), was = S.academy, day = to ? DAYS_LONG[D(to).getUTCDay()] : '';
  const T = kind === 'move' ? { h: '📅 Move to ' + day + '?', yes: '📅 Yes, move ' + n + ' to ' + day, cls: '',
      p: n + '\'s Day 1 moves from ' + h(fmtLong(c.academy_date)) + ' to <b>' + h(fmtLong(to)) + '</b>. They go onto that day\'s list to tick there (📅 ' + h(DAYS_LONG[D(c.academy_date).getUTCDay()]) + ' on their row moves them back).' }
    : kind === 'left' ? { h: '🚪 Didn\'t continue?', yes: '🚪 Yes, ' + n + ' didn\'t continue', cls: ' red',
      p: n + ' came on Day 1 but hasn\'t come back. They still count as a Day 1 start, and they come off availability (↩️ Undo on their row puts them back).' }
    : { h: '🚫 Dropped out?', yes: '🚫 Yes, ' + n + ' dropped out', cls: ' red',
      p: n + ' comes off the reminders, the expected count and onboarding, and goes to the bottom of the list as dropped out (↩️ Undo on their row puts them back).' };
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet d1ask" role="dialog" aria-label="' + h(T.h) + '" data-kind="' + kind + '" data-id="' + h(c.id) + '"><div class="grab"></div>' +
    '<div class="sheet-h">' + avatar(c) + '<div style="min-width:0"><div class="label muted">' + h(c.full_name) + ' · Day 1 ' + h(fmtLong(c.academy_date)) + '</div><div class="display">' + T.h + '</div></div></div>' +
    '<p class="hint" style="margin:0 2px 4px">' + T.p + '</p><div id="d1err"></div>' +
    '<button class="btn block' + T.cls + '" id="d1yes" style="margin-top:12px">' + T.yes + '</button>' +
    '<button class="btn ghost block" id="d1no" style="margin-top:8px">No, go back</button>' +
    '<p class="small muted center">Nothing is saved until you tap Yes.</p></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  // Left without a Yes: the list as it is now (a refresh that came in behind the sheet wasn't drawn)
  const leave = () => { closeSheet(); if (S.view === 'academy' && S.academy && S.academy !== was) drawAcademy(S.academy, true); };
  back.onclick = e => { if (e.target === back) leave(); };
  back.querySelector('#d1no').onclick = leave;
  const yes = back.querySelector('#d1yes');
  yes.onclick = () => {
    busy(yes, true, 'Saving…'); showErr(back.querySelector('#d1err'), '');
    save().catch(e => { busy(yes, false); showErr(back.querySelector('#d1err'), 'Not saved yet: ' + e.message + (/[.!?]$/.test(e.message) ? '' : '.') + ' Tap Yes again.'); });
  };
}
/** They replied "Yes" to the reminder on WhatsApp (instead of tapping CONFIRM): count them as confirmed in the app too. */
function saidYes(c, btn) {
  busy(btn, true, '…');
  return call('markConfirmed', { id: c.id }).then(nc => { Object.assign(c, nc); upsert(nc); toast('✅ ' + c.first_name + ' confirmed'); })
    .catch(e => { busy(btn, false); toast(/Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) first.' : e.message); });
}
function markReminded(c, via) {
  if (!c) return;
  c.day1_reminded_at = ((S.academy && S.academy.today) || S.me.today) + ' ' + londonNow().slice(11); c.day1_reminded_by = S.me.user.name;
  if (via && via !== 'whatsapp') c.no_whatsapp = 'TRUE';
  call('markSent', { id: c.id, kind: 'day1', via: via || 'whatsapp' }).catch(e => toast(e.message));
}
/** Day 1 reminders, one after another: tap send, WhatsApp opens with the message ready (signed by you), come back, next one. */
function day1Sheet(date) {
  const r = S.academy; if (!r) return;
  const mine = myThanks(), all = r.items.filter(c => c.academy_date === date && !c.day1_status);
  const items = all.filter(c => mine.indexOf(thanksCo(c)) >= 0).concat(all.filter(c => mine.indexOf(thanksCo(c)) < 0));
  const n = (r.today === date ? 'TODAY · ' : '') + fmtLong(date);
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  const sent = c => '<span class="pill green">✓ Sent ' + h(String(c.day1_reminded_at).slice(11, 16)) + (!c.day1_reminded_by || c.day1_reminded_by === S.me.user.name ? '' : ' · ' + h(String(c.day1_reminded_by).split(' ')[0])) + '</span>';
  const prog = () => items.filter(remindedToday).length + ' of ' + items.length + ' sent';
  const send = c => sendPair('data-r1="' + h(c.id) + '"', c.mobile, msgDay1Reminder(c), !!c.no_whatsapp);
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Day 1 reminders"><div class="grab"></div>' +
    '<div class="sheet-h"><div><div class="label muted">BA Academy Day 1 · ' + h(n) + '</div><div class="display">Send reminders 📲</div></div></div>' +
    '<p class="hint" style="margin-top:-6px"><b id="d1prog">' + prog() + '</b>. Short and snappy, signed by you' + (mine.length ? ', your ' + mine.join(' + ') + ' starters first' : '') + '. Tap WhatsApp or Text, come back, next one.</p>' +
    '<div class="list sendlist">' + items.map(c => '<div class="trow">' + avatar(c) + '<div class="main"><div class="name">' + h(c.full_name) + '</div><div class="sub"><span class="co ' + brandCo(c) + '">' + brandCo(c) + '</span> ' +
      (c.academy_confirmed_at ? '✅ confirmed' : '⏳ not confirmed') + '</div></div>' + (remindedToday(c) ? sent(c) : send(c)) + '</div>').join('') + '</div>' +
    '<button class="btn ghost block" id="d1done" style="margin-top:14px">Done</button></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const done = () => { closeSheet(); drawAcademy(r, true); };
  back.onclick = e => { if (e.target === back) done(); };
  back.querySelector('#d1done').onclick = done;
  back.querySelectorAll('[data-r1]').forEach(a => a.addEventListener('click', () => {
    const c = items.filter(x => x.id === a.dataset.r1)[0]; if (!c) return;
    markReminded(c, a.dataset.via);
    setTimeout(() => { (a.closest('.tsend') || a).outerHTML = sent(c); back.querySelector('#d1prog').textContent = prog(); }, 300);  // after WhatsApp / Messages has opened
  }));
}

// ───── Booking a presentation straight after the call (Angad, 23 Oct): Jess, Rubal and Angad book, the app writes the messages ─────
const BOOK_DEFAULT = { time: '10:00', co: 'JUSS', missed: '10:30', sources: ['Teamtailor', 'Indeed', 'Website', 'Referral', 'Other'], hosts: ['Rubal', 'Jess'], lengthMin: 90 };
function canBook() { return !!S.me && (S.me.bookTeam || []).some(t => t.id === S.me.user.id); }
/** Every other booker and presenter books their own (Angad, 17 Dec 2026): Book Appts with only the bookings they made (the server's ownBook). */
function ownBook() { return !!S.me && !!S.me.bookOwn && !canBook(); }
/** Named to see the Hyrre and Indeed appointments' status without being on the booking team (the server's bookView: Satpal. Angad,
 *  17 Dec 2026: "Angad, Rubal, Jess, and Satpal, these 4 people should be able to see Hyrre and Indeed appointments status on their
 *  logins"): Book Appts to look at only. What the booking team sees, and nothing to tap that books, sends or changes anything. */
function bookLook() { return !!S.me && !!S.me.bookView && !canBook(); }
/** Sees the office's Book Appts: the booking team, and whoever is named to look. */
function bookSee() { return canBook() || bookLook(); }
function bookAny() { return canBook() || ownBook() || bookLook(); }
function bookCfg() { return (S.me && S.me.book) || BOOK_DEFAULT; }
function bookings() { return (S.bookings && S.bookings.items) || []; }
function bookById(id) { return bookings().filter(b => b.id === id)[0] || null; }
/** What Book Appts lists and counts. A BA: all of theirs. The booking team: the office's and Megan's only, as before; the BAs' own
 *  bookings sit in their own folded card under it (Angad, 17 Dec: "Nothing should be passed on back to the support team"), so the
 *  office's tiles, reminders and PDF mean what they always did. */
function bookShown() { return bookSee() ? bookings().filter(b => !bookBA(b)) : bookings(); }
function bookBas(from, to) { return bookSee() ? bookings().filter(b => bookBA(b) && b.slot_date >= from && b.slot_date <= to).sort((a, b) => a.slot_date.localeCompare(b.slot_date) || bookByName(a, b)) : []; }
/** The BAs' own bookings for the day or week on screen, folded: look-only for the office (who's expected in the room), nothing to send. */
function bookBasCard(l, day) {
  if (!l.length) return '';
  const o = bookOrder(l), after = l.every(b => bookAfter(b.slot_date)), days = l.map(b => b.slot_date).filter((d, i, a) => a.indexOf(d) === i);
  return '<details class="card teamoff bkbas" id="bkbas"' + (S.bkBas ? ' open' : '') + '><summary><b>👥 BAs\' own bookings · ' + l.length + '</b><span>' +
    (after ? o.came.length + ' came' : l.filter(bookOk).length + ' confirmed') + '. They run these themselves: nothing here for the office to send or chase.</span></summary>' +
    days.map(d => (day ? '' : '<div class="section-h bkdayh"><b>' + h(fmt(d)) + '</b><span>' + l.filter(b => b.slot_date === d).length + ' booked</span></div>') +
      '<div class="list alist">' + l.filter(b => b.slot_date === d).map(bookRow).join('') + '</div>').join('') + '</details>';
}
/** A BA's to-do: confirmations not sent yet (their AI books for them from Indeed, so nothing else tells them), soonest first… */
function baUnsent() {
  const t = S.me.today;
  return ownBook() ? bookings().filter(b => b.status === 'booked' && b.slot_date >= t && !bookMissed(b) && !b.confirm_at).sort((a, b) => a.slot_date.localeCompare(b.slot_date) || bookByName(a, b)) : [];
}
/** …and today's who didn't come and haven't had "sorry we missed you": the red number on their Book Appts tab. */
function baToDo() { return ownBook() ? baUnsent().length + bookings().filter(b => b.status === 'booked' && b.slot_date === S.me.today && bookMissed(b) && !b.missed_at).length : 0; }
function bookName(b) { return (b.first_name + ' ' + (b.last_name || '')).trim(); }
function bookCo(b) { return b.company === 'LINK' ? 'LINK' : 'JUSS'; }
/** Booked by a BA (a booker or presenter) for themselves (17 Dec 2026): their own wording, the Indeed account's name, 9:45, 22:00. */
function bookBA(b) { return String((b && b.ba) || '').toUpperCase() === 'TRUE'; }
/** The one name on everything they get: JUSS / LINK Marketing, or for a BA's the Indeed account they applied to and nothing else
 *  (Angad, 17 Dec 2026: "The BA's message should not carry any JUSS Marketing or Link Marketing logos or name. It should be the person's
 *  Indeed account… they're recruiting on behalf of themselves"). A BA's with no account: no name at all (''). */
function bookBrand(b) { return bookBA(b) ? b.account || '' : bookCo(b) + ' Marketing'; }
/** "9:45am": when a BA's people are asked to come in (the presentation is still 10:00). */
function bookArrive(b) { return bookBA(b) ? bookCfg().baTime || '09:45' : b.slot_time || bookCfg().time; }
function ampm(hm) { return fmt12(hm).replace(' AM', 'am').replace(' PM', 'pm'); }
/** The office's Google Maps pin: the one exception to "no company name" for a BA's (Angad, 17 Dec: a JUSS BA's shows JUSS Marketing's
 *  pin, a LINK BA's LINK Marketing's, "that is okay"). A BA's booking is always in their own company. */
function bookMaps(b) { return OFFICES[bookCo(b)].maps; }
function bookClosed(ymd) { return (bookCfg().closed || []).indexOf(ymd) >= 0; }
/** One of the next five weekdays is a day the office is closed: "Monday to Friday" would be untrue in a message. */
function bookClosedSoon() { let n = 0; for (let d = addDays(S.me.today, 1); n < 5; d = addDays(d, 1)) { const w = D(d).getUTCDay(); if (w > 0 && w < 6) { n++; if (bookClosed(d)) return true; } } return false; }
/** The next n weekdays the office is open, from tomorrow (a BA's "sorry we missed you": not "Monday to Friday" over Christmas). */
function bookOpenDays(n) { const out = []; for (let d = addDays(S.me.today, 1); out.length < n; d = addDays(d, 1)) { const w = D(d).getUTCDay(); if (w > 0 && w < 6 && !bookClosed(d)) out.push(d); } return out; }
/** Booked in Hyrre (Megan, or by hand there): approved there, Hyrre sends their confirmation; ours is only the reminder (30 Oct). */
function bookHy(b) { return !!b.hyrre_id; }
/** From Hyrre, or a rebook (of a rebook…) of one that was: still Megan's, or whoever Hyrre credited (the server decides the same way). */
function bookFromHyrre(b) { for (let x = b, i = 0; x && i < 6; x = x.rebook_of ? bookById(x.rebook_of) : null, i++) if (bookHy(x) || meganOf(x)) return true; return false; }
/** Hyrre's who didn't come get Hyrre's rebook link once they're marked absent there: by the pull after the presentation (30 Oct). */
/** Megan's no-shows get our "sorry we missed you" and a rebook here too (Angad, 30 Oct); what happens in Hyrre. */
function bookHyAbsent() {
  const at = bookCfg().hyrreMarks;
  return at ? '🤖 The ' + h(at) + ' pull marks them absent in Hyrre, and Hyrre sends its rebook link as usual.'
    : '🤖 Mark them absent in Hyrre too (Shift + click their appointment).';
}
/** Reminded the evening before or on the day (so the morning list doesn't send them a second one). */
function bookReminded(b) { return !!b.remind_at && String(b.remind_at).slice(0, 10) >= addDays(b.slot_date, -1); }
/** Confirmed = they said yes: tapped CONFIRM, or someone tapped "Mark as confirmed". Approved in Hyrre isn't confirmed: it means Rubal
 *  accepted Megan's booking, not that the candidate said yes (Angad, 10 Nov: "11 booked, 11 confirmed" with 2 who'd tapped CONFIRM). */
function bookOk(b) { return !!b.confirmed_at; }
/** Where an office booking came from (Angad, 17 Dec 2026: "show Indeed and Office separate… how many people from Indeed, how many people
 *  from Hyrre"): Indeed (the booking says so, whoever made it), Hyrre (Megan's, her rebooks included), or anything else (Teamtailor, the
 *  website, a referral…). */
function bookFrom(b) { return /indeed/i.test(b.source || '') ? 'indeed' : bookFromHyrre(b) ? 'hyrre' : 'other'; }
const BOOK_FROM = [['indeed', '🔎 Indeed'], ['hyrre', '🤖 Hyrre'], ['other', '🏢 Other']];
/** How a list of bookings splits: the office's by where they came from (Indeed / Hyrre / Other, only those with anyone); a BA's own by
 *  the Indeed account they booked from, most first ("Not from Indeed" for none): Angad, 17 Dec, "the same should be able to be seen by
 *  the BAs on their accounts daily and weekly". */
function bookGroups(l) {
  if (bookSee()) return BOOK_FROM.map(f => ({ key: f[0], icon: f[1].split(' ')[0], name: f[1].split(' ')[1], l: l.filter(b => bookFrom(b) === f[0]) })).filter(x => x.l.length);
  const by = {}; l.forEach(b => { const k = bookBA(b) ? b.account || '' : ''; (by[k] = by[k] || []).push(b); });
  return Object.keys(by).sort((a, b) => by[b].length - by[a].length || a.localeCompare(b)).map(k => ({ key: k ? 'account' : 'none', icon: k ? '🔎' : '', name: k || 'Not from Indeed', l: by[k] }));
}
/** The split under the day's or week's tiles: a row per group (bookGroups), the same columns as the tiles, so each column adds up to
 *  the tile above it. The office's Other says what it holds ("Website, Teamtailor"). A BA with one account has no table (the tiles
 *  are that account's), only the note. */
function bookSplit(l, cols, note) {
  if (!l.length || !bookAny()) return '';
  const rows = bookGroups(l), ba = !bookSee();
  if (ba && rows.length < 2) return note ? '<p class="hint bksnote">' + h(note) + '</p>' : '';
  const srcs = x => x.key !== 'other' ? '' : '<div class="small muted">' + h(pdfTally(x.l, b => b.source || 'not said')) + '</div>';
  return '<div class="card tight bksplit' + (cols.length > 4 ? ' c5' : '') + '"><table class="sutab"><tr><th>' + (ba ? 'Account' : 'From') + '</th>' + cols.map(c => '<th>' + c[0] + '</th>').join('') + '</tr>' +
    rows.map(x => '<tr data-from="' + x.key + '"><td>' + (x.icon ? x.icon + ' ' : '') + h(x.name) + srcs(x) + '</td>' + cols.map(c => '<td>' + c[1](x.l) + '</td>').join('') + '</tr>').join('') + '</table>' +
    (note ? '<p class="small muted bksnote">' + h(note) + '</p>' : '') + '</div>';
}
/** Show-up so far (Angad, 17 Dec 2026: "on the weekly totals, I want to be able to see the show up percentage"): came out of everyone
 *  whose day has been (came + didn't come), so the days still to come don't pull it down; '–' before anyone's day. The same sum as the
 *  PDF's "Show-up (days so far)". */
function bookShowUp(l) { const o = bookOrder(l), n = o.came.length + o.missed.length; return n ? Math.round(o.came.length / n * 100) + '%' : '–'; }
/** "Indeed 9, Hyrre 5, Other 1" (the PDF). */
function bookFromTally(l, pct) {
  return bookGroups(l).map(x => x.name + ' ' + x.l.length + (pct && bookShowUp(x.l) !== '–' ? ' (' + bookShowUp(x.l) + ')' : '')).join(', ');
}
/** Who booked them, short: "Jess", or "Megan Hyrre" in full (she isn't on the team). */
function bookBy(b) { const n = String(b.booked_by || ''); return n === (bookCfg().hyrreBy || 'Megan Hyrre') ? n : n.split(' ')[0]; }
function bookDaysTo(ymd) { return Math.round((D(ymd) - D(S.me.today)) / 86400000); }
/** Not checked in by 10:30 on the day (or rebooked after missing it) = didn't come. */
function bookMissed(b) {
  return b.status === 'no_show' || (b.status === 'booked' && (b.slot_date < S.me.today || (b.slot_date === S.me.today && londonNow().slice(11, 16) >= bookCfg().missed)));
}
function bookUpsert(b) {
  S.bookings = S.bookings || { items: [], at: Date.now() };
  const l = S.bookings.items, i = l.findIndex(x => x.id === b.id);
  if (b.status === 'cancelled') { if (i >= 0) l.splice(i, 1); } else if (i >= 0) l[i] = b; else l.push(b);
  saveCache();
}
/** Their "You're booked in" page with the CONFIRM button (the link carries their first name + day, so it opens instantly). */
function bookPage(b) {
  if (bookBA(b)) return bookLink(b);  // a BA's: the short link, whose page and card carry no company name
  const base = ((S.me.links && S.me.links.checkin) || '').replace(/checkin\.html.*$/, '');
  return b.confirm_token && base ? base + 'booked.html?t=' + b.confirm_token + '&n=' + encodeURIComponent(b.first_name) + '&d=' + b.slot_date : '';
}
/** Their page's short link (…/b/<code>; a LINK booking's is …/bl/<code>), in the reminder (Angad, 12 Nov).
 *  WhatsApp turns the FIRST link in a message into a card on top of it, so theirs goes first ("👉 Confirm your spot: …", under the opening
 *  line) and the card is the page's "You're booked in · Tap to confirm"; the Google Maps link comes after it, under the address, so
 *  both are in the message. No code yet (a phone's older copy of the booking): the long link. */
function bookLink(b) {
  const base = ((S.me.links && S.me.links.checkin) || '').replace(/checkin\.html.*$/, '');
  if (bookBA(b)) return b.short_code && base ? base + 'i/' + b.short_code : '';  // a BA's (…/i/<code>): a card with no company on it
  return b.short_code && base ? base + (bookCo(b) === 'LINK' ? 'bl/' : 'b/') + b.short_code : bookPage(b);
}
/** "Rubal or Jess": who hosts the presentation (CONFIG.BOOK_HOSTS in Code.gs, never a name typed into a message). */
function bookHosts() { const a = bookCfg().hosts || BOOK_DEFAULT.hosts; return a.length > 1 ? a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1] : (a[0] || 'The team'); }
/** "11:30": their slot plus the presentation's length (CONFIG.BOOK_LENGTH_MIN, 90 minutes), for "done by 11:30". */
function bookDoneBy(b) {
  const t = b.slot_time || bookCfg().time, m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) + (bookCfg().lengthMin || BOOK_DEFAULT.lengthMin);
  return fmt12(String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')).replace(/ [AP]M$/, '');
}
/** The card WhatsApp shows for their link: the same words as the page's preview tags (app/build.js makes those from BOOK_HOSTS too). */
const BOOK_CARD_TITLE = 'You\'re booked in';
function bookCardDesc(b) { return 'Tap to confirm you\'re coming.' + (b && bookBA(b) ? '' : ' ' + bookHosts() + ' will have your name ready at the door.'); }
/** "Kind regards, *Jess Grace*, In association with *JUSS Marketing Ltd*": whoever sends it (it's their WhatsApp they reply to).
 *  Hyrre's: whoever booked them, "Megan" for hers (Angad, 30 Oct: "she's the one booking"). */
function bookSigner(b) {
  const n = String(b.booked_by || ''), megan = bookCfg().hyrreBy || 'Megan Hyrre';
  // Megan's, from Hyrre or rebooked here: the same Megan they've heard from, whoever sends it (Angad, 2 Dec 2026: "It should be Megan";
  // from 5 Nov to 2 Dec the office phone's sender signed "Christie / Megan")
  if (n === megan) return megan.split(' ')[0];
  return bookHy(b) && n ? n : S.me.user.name;
}
function bookSign(b) {
  if (bookBA(b)) return bookSigner(b).split(' ')[0] + (bookBrand(b) ? '\n' + bookBrand(b) : '');  // a BA's: their first name and the Indeed account's name, nothing else
  return 'Kind regards,\n*' + bookSigner(b) + '*\nIn association with *' + bookCo(b) + ' Marketing Ltd*';
}
/** Megan's messages go from the office phone only, when someone is named for it (CONFIG.HYRRE.MANAGER; Renzy since 3 Dec). On anyone
 *  else's phone her bookings say who sends them instead of offering a send (Angad, 9 Nov: Rubal sent one signed Megan from her own phone,
 *  "it confuses somebody"). Nobody managing Megan: everyone sends them, signed Megan, as before. */
function meganOf(b) { return String(b.booked_by || '') === (bookCfg().hyrreBy || 'Megan Hyrre'); }
/** A BA's own booking on someone else's phone (the booking team see everyone's, 17 Dec): the BA sends theirs from their own number
 *  ("It's Fiza from Skye Promotions"), so there's no send, rebook or change-the-day here; Mark as confirmed and Cancel stay. */
function bookBaOther(b) { return bookBA(b) && b.booked_by_id !== S.me.user.id; }
function bookCanSend(b) { return !bookLook() && !bookBaOther(b) && (!meganOf(b) || !bookCfg().hyrreSender || !!bookCfg().hyrreManager); }
function officeNote(b) {
  if (b && bookBaOther(b)) return '📱 ' + String(b.booked_by).split(' ')[0] + ' sends their own from their phone';
  return '📱 ' + String(bookCfg().hyrreSender).split(' ')[0] + ' sends Megan\'s from the office phone';
}
/** "Signed by you" / "Signed Megan", for the send screens. */
function bookSignedBy(b) { return bookSigner(b) === S.me.user.name ? 'signed by you' : 'signed ' + bookSigner(b); }
/** The booking confirmation (Angad, 23 Oct): the thank-you's style, no hearts. Before they come it's "meet the team", never
 *  "Appointment Presentation" (Angad, 12 Nov: the same words as Megan's final wording, in every message and on their page). */
function msgBookConfirm(b) {
  if (bookBA(b)) return msgBaConfirm(b);
  const co = bookCo(b);
  return 'Hey ' + b.first_name + '! 👋\n\n' +
    'Great speaking with you! You’re *booked in* to *meet the team* 🎉\n\n' +
    '📅 *' + fmtOrd(b.slot_date) + ' · ' + fmt12(b.slot_time || bookCfg().time) + '*\n' +
    '⏱️ Approximately 60–90 minutes\n\n' +  // Angad, 23 Oct (was "About 1–2 hours")
    '📍 *Where*\n' + co + ' Marketing, 2nd Floor East\nAutomotive House, Grays Place, Slough SL2 5AF\n' +
    '🗺️ ' + OFFICES[co].maps + '\n' +
    '🚗 Parking right outside the main entrance\n' +
    '🚆 By train? Exit Slough station from *platform 5*\n\n' +
    '👔 *Dress code:* office wear / smart casual\n' +
    '📄 *Documents:* none needed yet 🙌\n\n' +
    (bookPage(b) ? '👇 Tap *CONFIRM* to lock in your spot ✅\n' + bookPage(b) + '\n\n' : '👉 Reply *YES* to lock in your spot ✅\n\n') +
    'Questions before then? Just message me here 💬\n\n' + bookSign(b);
}
/** The evening before (or that morning): "Tomorrow's the day!" In the surer tone Angad approved on 12 Nov (2 of 41 had tapped CONFIRM):
 *  they're booked, so nothing asks "still coming?"; the hosts are named (bookHosts). Both links are in it, as he settled that evening
 *  from real messages on his own WhatsApp: theirs first ("👉 Confirm your spot: …"), so WhatsApp's card is ours, and "🗺️ Tap for
 *  directions: <Google Maps>" under the place ("I need people to click on it and get to the place"). No earnings line and no "See
 *  you tomorrow!" (he took both out). Already confirmed: no link of theirs (nothing to confirm). No page: YES in the same tone. */
function msgBookRemind(b) {
  if (bookBA(b)) return msgBaRemind(b);
  const n = bookDaysTo(b.slot_date), day = n === 0 ? 'today' : n === 1 ? 'tomorrow' : DAYS_LONG[D(b.slot_date).getUTCDay()], co = bookCo(b);
  const link = b.confirmed_at ? '' : bookLink(b);
  return 'Hey ' + b.first_name + '! 👋\n\n' +
    '*' + day.charAt(0).toUpperCase() + day.slice(1) + '’s the day!* 🙌\n' +
    'You’re booked in to *meet the team* at *' + co + ' Marketing*\n' +
    (link ? '👉 Confirm your spot: ' + link + '\n' : '') + '\n' +
    '📅 *' + fmtOrd(b.slot_date) + ' · ' + fmt12(b.slot_time || bookCfg().time) + '*\n' +
    '📍 Automotive House, Slough (2 mins from the station)\n' +
    '🗺️ Tap for directions: ' + OFFICES[co].maps + '\n\n' +
    '🤝 *' + bookHosts() + '* will be hosting and expecting you\n' +
    '⏰ Aim to arrive *10 minutes early* · done by ' + bookDoneBy(b) + '\n' +
    '👔 Office wear / smart casual\n\n' +
    (b.confirmed_at ? '✅ You’re confirmed. Anything changes, just message me.\n\n' : link ? '' : '👉 Reply *YES* and we’ll have your name ready at the door ✅\n\n') +
    bookSign(b);
}
/** The first link in the message is theirs: that's the one WhatsApp makes its card from (not the confirmation, where the Google
 *  Maps link comes first, nor a reminder to someone already confirmed, which has no link of theirs). */
function bookHasCard(msg) { const m = /https?:\/\/\S+/.exec(msg); return !!m && /\/(bl?|i)\/[a-z0-9]{6,12}$|\/booked\.html\?t=/.test(m[0]); }
const BOOK_CARD_TIP = '💡 In WhatsApp their link turns into a card on top of the message. Give it a second to appear, then send.';
/** That card, as they'll see it, on top of "What they'll get". */
function bookCardHtml(b) {
  return '<div class="wacard"><img src="img/og-booked-' + (bookBA(b) ? 'ba' : bookCo(b).toLowerCase()) + '.jpg" alt="" loading="lazy"><div class="wacard-t"><b>' + h(BOOK_CARD_TITLE) + '</b><span>' + h(bookCardDesc(b)) + '</span>' +
    '<i>' + h(bookLink(b).replace(/^https?:\/\//, '').split('/')[0]) + '</i></div></div>';
}
/** Didn't come: their spot isn't gone, which day suits them? */
function msgBookMissed(b) {
  if (bookBA(b)) return msgBaMissed(b);
  return 'Hey ' + b.first_name + '! 👋\n\n' +
    'We missed you ' + (b.slot_date === S.me.today ? 'today' : 'on ' + DAYS_LONG[D(b.slot_date).getUTCDay()]) + ' 😕 Everything OK?\n\n' +
    'Your spot isn’t gone: let’s get you *rebooked* 📅\n' +
    // A closed day in the coming week (Christmas): the next two open days, as a BA's says it, never "Monday to Friday" (23 Dec 2026)
    (bookClosedSoon() ? 'You can come in and *meet the team* on *' + fmtOrd(bookOpenDays(2)[0]) + '* or *' + fmtOrd(bookOpenDays(2)[1]) + '* at *' + fmt12(bookCfg().time) + '*.\n\n'
      : 'You can come in and *meet the team* *Monday to Friday at ' + fmt12(bookCfg().time) + '*.\n\n') +
    '👉 Which day suits you? Just reply here 💬\n\n' + bookSign(b);
}
// A BA's own bookings (Angad, 17 Dec 2026, through the Indeed session: "a simple reminder. Hey, here's the directions, Google Maps
// link, and a reminder of the appointment to come in for 9:45"). The only name in them is the Indeed account they applied to; their
// link goes first so WhatsApp's card is ours (no company on it), and the directions are by address. Wording for his OK.
/** The first line says who it is (Angad, 17 Dec: "the candidates are not expecting a message from a normal number because everything is
 *  from Indeed… so the person knows to expect the message"): it's what the phone's preview shows. */
function baHi(b) { return 'Hey ' + b.first_name + '! 👋 It’s ' + bookSigner(b).split(' ')[0] + (bookBrand(b) ? ' from ' + bookBrand(b) : '') + '.\n\n'; }
function msgBaConfirm(b) {
  const link = bookLink(b);
  return baHi(b) +
    'You applied with us' + (b.source === 'Indeed' ? ' on Indeed' : '') + ', and you’re *booked in* for your interview 🎉\n' +
    (link ? '👉 Confirm you’re coming: ' + link + '\n' : '') + '\n' +
    '📅 *' + fmtOrd(b.slot_date) + '*\n' +
    '⏰ Please come in for *' + ampm(bookArrive(b)) + '*\n' +
    '⏱️ Approximately 60–90 minutes\n' +
    '📍 ' + OFFICES.JUSS.address + '\n' +
    '🗺️ Directions: ' + bookMaps(b) + '\n' +
    '🚗 Parking right outside the main entrance\n' +
    '🚆 By train? Exit Slough station from *platform 5*\n\n' +
    '👔 *Dress code:* office wear / smart casual\n' +
    '📄 *Documents:* none needed yet 🙌\n\n' +
    (link ? '' : '👉 Reply *YES* to confirm you’re coming ✅\n\n') +
    'Questions before then? Just message me here 💬\n\n' + bookSign(b);
}
function msgBaRemind(b) {
  const n = bookDaysTo(b.slot_date), when = n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'on ' + DAYS_LONG[D(b.slot_date).getUTCDay()];
  const link = b.confirmed_at ? '' : bookLink(b);
  return baHi(b) +
    'A reminder of your interview ' + when + '.\n' +
    (link ? '👉 Confirm you’re coming: ' + link + '\n' : '') + '\n' +
    '📅 *' + fmtOrd(b.slot_date) + '*\n' +
    '⏰ Please come in for *' + ampm(bookArrive(b)) + '*\n' +
    '📍 ' + OFFICES.JUSS.address + '\n' +
    '🗺️ Directions: ' + bookMaps(b) + '\n\n' +
    (b.confirmed_at ? '✅ You’re confirmed. ' : link ? '' : '👉 Reply *YES* to confirm you’re coming ✅\n\n') + 'Anything changes, just message me here.\n\n' +
    bookSign(b);
}
function msgBaMissed(b) {
  const two = bookOpenDays(2);
  return baHi(b) +
    'We missed you at your interview ' + (b.slot_date === S.me.today ? 'today' : 'on ' + DAYS_LONG[D(b.slot_date).getUTCDay()]) + ' 😕 Everything OK?\n\n' +
    'Your spot isn’t gone: let’s get you *rebooked* 📅\n' +
    'You can come in on *' + fmtOrd(two[0]) + '* or *' + fmtOrd(two[1]) + '* at *' + ampm(bookArrive(b)) + '*.\n\n' +
    '👉 Which suits you? Just reply here 💬\n\n' + bookSign(b);
}
const BOOK_MSG = { confirm: msgBookConfirm, remind: msgBookRemind, missed: msgBookMissed };
const BOOK_SENT = { confirm: 'Confirmation', remind: 'Reminder', missed: 'Sorry we missed you' };
/** WhatsApp's *bold* as bold, for the preview of what they'll get. */
function waHtml(text) { return h(text).replace(/\*([^*\n]+)\*/g, '<b>$1</b>'); }
/** The two ways to send, the same on every list (Angad, 17 Dec 2026, on the reminders list: "WhatsApp, Text instead of Send and Text
 *  instead. Make it simpler"): 💬 WhatsApp then 📱 Text, always in that order, each a button that says what it opens. WhatsApp is the
 *  filled one; once they're known not to be on WhatsApp, Text is. attrs = the row's own data-… (which list, whose).
 *  row: side by side, for a row of buttons (Book Appts' "didn't come": WhatsApp · Text · Rebook). */
function sendPair(attrs, mobile, msg, sms, row) {
  const a = (via, inner, on) => '<a class="btn sm ' + (via === 'sms' ? 'sms' : 'wa') + (on ? '' : ' alt') + '" ' + attrs + ' data-via="' + via + '" href="' + h(via === 'sms' ? smsUrl(mobile, msg) : waUrl(mobile, msg)) +
    '" target="_blank" rel="noopener">' + inner + '</a>';
  return '<span class="tsend' + (row ? ' row' : '') + '">' + a('whatsapp', '💬 WhatsApp', !sms) + a('sms', '📱 Text', !!sms) + '</span>';
}
function bookSend(b, kind, row) {
  return sendPair('data-bks="' + h(b.id) + '" data-kind="' + kind + '"', b.mobile, BOOK_MSG[kind](b), !!b.no_whatsapp, row);
}
// Any booking message opened (WhatsApp / Messages): who sent it, when, how. Not on WhatsApp = their next one goes by text too.
/** A tap on a send button records the message as sent, because on a phone it opens WhatsApp or Messages with it ready. Not for a
 *  BA's booking on a computer (17 Dec): there the button only copies the message and opens an empty chat, and a BA's AI assistant
 *  books from a laptop. Nothing is "sent" until they say so ("✓ Pasted and sent"), so a click-through never leaves a candidate with no
 *  confirmation and their BA with no alert. The office's own bookings behave as before. */
function bookAutoSent(b) { return !(IS_DESKTOP && bookBA(b)); }
document.addEventListener('click', e => {
  const a = e.target.closest && e.target.closest('[data-bks]'); if (!a) return;
  const b = bookById(a.dataset.bks), kind = a.dataset.kind, via = a.dataset.via === 'sms' ? 'sms' : 'whatsapp'; if (!b) return;
  if (!bookAutoSent(b) && !a.dataset.sure) {
    const box = a.closest('.tsend, .bksend2') || a.parentNode;
    if (box && !box.parentNode.querySelector('.bksure')) box.insertAdjacentHTML('afterend', '<button type="button" class="btn sm ghost block bksure" style="margin-top:8px" data-bks="' + h(b.id) + '" data-kind="' + h(kind) + '" data-via="' + via + '" data-sure="1">✓ Pasted and sent it</button>');
    return;
  }
  if (a.dataset.sure) a.outerHTML = '<span class="pill green bksured">✓ Sent by you · ' + h(londonNow().slice(11, 16)) + '</span>';
  b[kind + '_at'] = londonNow(); b[kind + '_by'] = S.me.user.name; b[kind + '_via'] = via;
  if (via === 'sms') b.no_whatsapp = 'TRUE';
  saveCache();
  call('bookingAction', { id: b.id, act: 'sent', kind: kind, via: via }).then(nb => { Object.assign(b, nb); bookUpsert(b); }).catch(ex => toast(ex.message));
  if (!a.closest('.sheet')) setTimeout(() => { if (S.view === 'book' && !document.querySelector('.sheet-back')) render(true); }, 400);  // after WhatsApp has opened
}, true);

// Tap a name (Expected today, Tried calling, Coming up) → its booking. One listener for the whole page, so a background refresh
// can never leave a name without its tap (Angad, 23 Oct: booked Lucy on the laptop, couldn't open her on the phone).
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-bk]'), page = document.getElementById('page');
  if (!el || !page || !page.contains(el)) return;
  const inner = e.target.closest('a, button'); if (inner && inner !== el && !inner.matches('[data-bk]')) return;  // its own buttons
  openBooking(el.dataset.bk);
});
/** Open a booking; not on this phone yet (booked on another device a moment ago) → fetch the list first. */
function openBooking(id) {
  const show = () => { try { bookSheet(id); } catch (ex) { console.error(ex); toast('Couldn\'t open that booking: ' + ex.message); } };
  if (bookById(id)) return show();
  call('bookingList', { ba: 1 }).then(r => { S.bookings = { items: r.items, at: Date.now() }; saveCache(); if (bookById(id)) show(); else toast('That booking has gone. Pull down to refresh.'); })
    .catch(ex => toast(ex.message));
}
/** The Book Appts tab (Jess, Rubal, Angad): 📅 Book, then a day at a time (‹ ›, like Today) or the whole week in one go
 *  (‹ ›, like All). Angad (23 Oct): "Can it not just be day-wise, like all the other tabs… the week in one go." Live: the week's
 *  bundle brings everyone's bookings, every 10 s while this tab is open (7am–5pm). */
function viewBook(quiet) {
  if (!bookAny()) return go(tabs()[0][0]);
  const own = ownBook();  // a booker or presenter: only theirs, no website applicants or Hyrre (17 Dec)
  const look = bookLook();  // named to see how the Hyrre and Indeed appointments stand (Satpal, 17 Dec): everything the booking team sees, nothing to tap
  const d = want(weekEndingOf(S.me.today));  // the week's bundle brings the bookings, and keeps them fresh
  const p = bookPick();
  const page = paint('Book Appts', webCard() + (look ? '<div class="card bookcard bklook"><b>👀 Yours to look at</b>' +
      '<p class="hint" style="margin:4px 2px 0">Who\'s booked, where they came from (🔎 Indeed · 🤖 Hyrre · 🏢 Other) and how each one stands, by day or by week. ' +
        'Booking, sending and changes stay with ' + h(joinAnd((S.me.bookTeam || []).map(t => String(t.name).split(' ')[0])) || 'the booking team') + '.</p>' + bookHyLine() + '</div>'
    : '<div class="card bookcard"><button class="btn block" id="bookNew">📅 Book a presentation</button>' +
      '<p class="hint" style="margin:8px 2px 0">Just booked someone on the phone? Tap here: their confirmation is ready to send on WhatsApp, signed by you.</p>' + bookHyLine() +
      // A BA's: the confirmations still to send, one after another (their AI books for them, so these wait for their tap)
      (baUnsent().length ? '<button class="btn wa block" id="bkconfs" style="margin-top:10px">📨 Send ' + baUnsent().length + ' confirmation' + (baUnsent().length === 1 ? '' : 's') + '</button>' : '') + '</div>') +
    '<div class="chips bkmode">' + [['day', 'Day'], ['week', 'Week']].map(m => '<button type="button" class="chip' + (p.mode === m[0] ? ' on' : '') + '" data-bkmode="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>' +
    (d || S.bookings ? (p.mode === 'week' ? bookWeekHtml(p.we) : bookDayHtml(p.day)) : skeleton(3)) +
    (look ? '<p class="hint">⏳ Not confirmed yet turns ✅ Confirmed by itself when they tap CONFIRM in their message. Came and Didn\'t come are from the check-in QR (didn\'t come from ' + h(bookCfg().missed) + '). ' +
      '🤖 Hyrre\'s come in at 08:45 and 15:45. Show-up = came out of everyone whose day has been. Tap a name for their booking.</p>' :
    '<p class="hint">⏳ Not confirmed yet turns ✅ Confirmed by itself when they tap CONFIRM in your message. Said yes on WhatsApp instead? Tap "Mark as confirmed". ' +
      'Booked here = the confirmation, the ' + h(own ? bookCfg().baRemind || '22:00' : '18:00') + ' reminder the ' + (own ? 'night' : 'evening') + ' before, "didn\'t come" at ' + h(bookCfg().missed) + ', and check-in knows who booked them. ' +
      (own ? 'Only you see the people you book here, and they\'re yours when they check in (whatever name they pick). ' +
        'Your alerts: 📨 a confirmation waiting, ' + h(bookCfg().baRemind || '22:00') + ' tomorrow\'s reminders, ' + h(bookCfg().baMorning || '08:00') + ' today\'s list, ' + h(bookCfg().missed) + ' who didn\'t come, ' +
        h(bookCfg().baChase || '16:00') + ' anyone still to message. ' :
      '🤖 Hyrre\'s come in at 08:45 and 15:45: Hyrre sends their confirmation and texts, and 📲 our reminder goes to them too, signed ' +
        h(bookSigner({ booked_by: bookCfg().hyrreBy || 'Megan Hyrre' })) + (bookCfg().hyrreSender && !bookCfg().hyrreManager ? ' from the office phone' : '') + ' ' +
      '(18:00 the evening before, or after the 08:45 pull). ') + 'Tap a name for their booking.</p>'), quiet);
  bindBookings(page);
}
/** The morning pull from Hyrre: when it last ran and what it brought. Amber on a weekday it hasn't run by 09:15. */
function bookHyLine() {
  const x = bookCfg().hyrre; if (!x || !x.at) return '';
  const day = String(x.at).slice(0, 10), today = S.me.today, wd = D(today).getUTCDay();
  const late = day !== today && wd > 0 && wd < 6 && londonNow().slice(11, 16) >= '09:15';
  const when = day === today ? 'today at ' + String(x.at).slice(11, 16) : fmtTs(x.at);
  const n = x.approved || 0;
  return '<p class="hint bkhy' + (late ? ' late' : '') + '" style="margin:8px 2px 0">🤖 <b>Hyrre</b> · pulled ' + h(when) + ': ' + n + ' approved booking' + (n === 1 ? '' : 's') +
    (x.added ? ', ' + x.added + ' new' : '') + (x.cancelled ? ', ' + x.cancelled + ' taken off' : '') + '.' +
    (late ? ' Not today yet: is Angad\'s computer on?' : '') + '</p>';
}
/** What Book Appts shows: Day or Week, which day, which week. Today (Monday at the weekend) until someone picks another
 *  with ‹ ›, until the date changes. */
function bookPick() {
  const today = S.me.today;
  if (!S.bkPick || S.bkPick.on !== today) { const d0 = bookWeekday(today, 1); S.bkPick = { on: today, mode: (S.bkPick && S.bkPick.mode) || 'day', day: d0, we: weekEndingOf(d0) }; }
  return S.bkPick;
}
/** ymd if it's Mon–Fri, else the next (dir 1) or previous (dir -1) weekday: presentations are Mon–Fri. */
function bookWeekday(ymd, dir) { let d = ymd; while (D(d).getUTCDay() === 0 || D(d).getUTCDay() === 6) d = addDays(d, dir); return d; }
/** The bookings this phone has: from last week's Monday (what the server sends) to 2 months ahead (the furthest anyone can book). */
function bookRange() { const t = S.me.today; return { from: addDays(weekEndingOf(t), -13), to: addDays(t, 60) }; }
function bookByName(a, b) { return bookName(a).localeCompare(bookName(b)); }
/** Not come yet first, then didn't come, then came. */
function bookOrder(l) {
  const came = l.filter(b => b.status === 'came'), missed = l.filter(b => b.status !== 'came' && bookMissed(b));
  return { came: came, missed: missed, due: l.filter(b => came.indexOf(b) < 0 && missed.indexOf(b) < 0) };
}
/** That day's presentation has happened (its "didn't come" time has passed). */
function bookAfter(day) { return day < S.me.today || (day === S.me.today && londonNow().slice(11, 16) >= bookCfg().missed); }
function bookRemBtn(day, o, small) {
  const due = o.due.filter(bookCanSend), n = bookDaysTo(day), sent = due.filter(bookReminded).length;  // Hyrre's too (Angad, 30 Oct); Megan's only on the office phone
  return day >= S.me.today && due.length ? '<button type="button" class="btn ghost ' + (small ? 'sm' : 'block bkremd') + '" data-bkrem="' + day + '">📲 ' +
    (small ? 'Remind' : 'Send ' + (n === 0 ? 'today\'s' : n === 1 ? 'tomorrow\'s' : DAYS_LONG[D(day).getUTCDay()] + '\'s') + ' reminders') + (sent ? ' · ' + sent + '/' + due.length : '') + '</button>' : '';
}
/** Like the All tab's: the week as a PDF, who was booked and who came (Angad, 23 Oct). */
function bookPdfBtn(we) { return '<button class="btn ghost block bkpdf" data-bkpdf="' + we + '">📄 Booked appointments w/e ' + h(fmt(we)) + ' (PDF)</button>'; }
/** One day: ‹ › a weekday at a time, how it stands, everyone booked for it. */
function bookDayHtml(day) {
  const cfg = bookCfg(), r = bookRange(), n = bookDaysTo(day);
  const l = bookShown().filter(b => b.slot_date === day).sort(bookByName), o = bookOrder(l), after = bookAfter(day), bas = bookBasCard(bookBas(day, day), day);
  const prev = bookWeekday(addDays(day, -1), -1), next = bookWeekday(addDays(day, 1), 1);
  const lbl = n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 0 ? 'Coming up' : 'Looking back';
  const nav = '<div class="seg-nav bknav"><div class="lbl"><span>' + lbl + ' · ' + h(fmt12(cfg.time)) + '</span><b>' + h(fmtLong(day)) + '</b></div>' +
    '<button class="iconbtn" id="bkprev" aria-label="Previous day"' + (prev < r.from ? ' disabled' : '') + '>‹</button>' +
    '<button class="iconbtn" id="bknext" aria-label="Next day"' + (next > r.to ? ' disabled' : '') + '>›</button></div>';
  // A day the office is closed (his Christmas poster): said on the day's own page, and anyone on it (Hyrre can still put someone there) needs moving
  const shut = bookClosed(day) ? '<div class="flag red bkshut">🚫 <b>The office is closed on ' + h(fmtOrd(day)) + ':</b> no 1st appointments.' +
    (l.length ? ' Move ' + (l.length === 1 ? 'this one' : 'these ' + l.length) + ' to an open day.' : '') + '</div>' : '';
  if (!l.length) return nav + shut + bookPdfBtn(weekEndingOf(day)) + empty('📅', bookClosed(day) ? 'Nobody booked for ' + h(fmtLong(day)) + ', as it should be.' : 'Nobody booked for ' + h(fmtLong(day)) + (after ? '.' : ' yet.')) + bas;
  const unconfOf = x => bookOrder(x).due.filter(b => !bookOk(b)).length, unsentOf = x => bookOrder(x).due.filter(b => !b.confirm_at && !bookHy(b)).length;
  const unconf = unconfOf(l), unsent = unsentOf(l), pct = bookShowUp;
  return nav + shut + bookPdfBtn(weekEndingOf(day)) + (after ? kpis([[l.length, 'Booked'], [o.came.length, 'Came'], [o.missed.length, 'Didn\'t come', o.missed.length > 0], [pct(l), 'Show-up']]) +
        bookSplit(l, [['Booked', x => x.length], ['Came', x => bookOrder(x).came.length], ['Didn\'t come', x => bookOrder(x).missed.length], ['Show-up', pct]])
      : kpis([[l.length, 'Booked'], [l.filter(bookOk).length, 'Confirmed'], [unconf, 'Not confirmed', unconf > 0], [unsent, 'Not sent', unsent > 0]]) +
        bookSplit(l, [['Booked', x => x.length], ['Confirmed', x => x.filter(bookOk).length], ['Not confirmed', unconfOf], ['Not sent', unsentOf]])) +
    bookRemBtn(day, o) + '<div class="list alist">' + o.due.concat(o.missed, o.came).map(bookRow).join('') + '</div>' + bas;
}
/** The whole week in one go, a day at a time (‹ › a week at a time, like All). */
function bookWeekHtml(we) {
  const today = S.me.today, r = bookRange(), mon = addDays(we, -6);
  const l = bookShown().filter(b => b.slot_date >= mon && b.slot_date <= we), bas = bookBasCard(bookBas(mon, we));
  const nav = '<div class="seg-nav bknav"><div class="lbl"><span>' + (we === weekEndingOf(today) ? 'This week · ending' : 'Week ending') + '</span><b>' + h(fmt(we)) + '</b></div>' +
    '<button class="iconbtn" id="bkwprev" aria-label="Previous week"' + (addDays(we, -7) < weekEndingOf(r.from) ? ' disabled' : '') + '>‹</button>' +
    '<button class="iconbtn" id="bkwnext" aria-label="Next week"' + (addDays(we, 1) > r.to ? ' disabled' : '') + '>›</button></div>';
  if (!l.length) return nav + bookPdfBtn(we) + empty('📅', 'Nobody booked for this week yet.') + bas;
  const all = bookOrder(l);
  return nav + bookPdfBtn(we) + kpis([[l.length, 'Booked'], [l.filter(bookOk).length, 'Confirmed'], [all.came.length, 'Came'], [all.missed.length, 'Didn\'t come', all.missed.length > 0], [bookShowUp(l), 'Show-up']]) +
    bookSplit(l, [['Booked', x => x.length], ['Confirmed', x => x.filter(bookOk).length], ['Came', x => bookOrder(x).came.length], ['Didn\'t come', x => bookOrder(x).missed.length], ['Show-up', bookShowUp]],
      all.due.length && all.came.length + all.missed.length ? 'Show-up = came out of everyone whose day has been (' + all.due.length + ' still to come).' : '') +
    [0, 1, 2, 3, 4].map(i => addDays(mon, i)).map(day => {
      const dl = l.filter(b => b.slot_date === day).sort(bookByName); if (!dl.length) return '';
      const o = bookOrder(dl), n = bookDaysTo(day);
      // Short dates and the Remind button on a line of its own, like All's day headers: a phone is too narrow for both
      const rem = bookRemBtn(day, o, true);
      return '<div class="section-h bkdayh"><b data-bkday="' + day + '">' + h(fmt(day)) + (n === 0 ? ' · today' : n === 1 ? ' · tomorrow' : '') + '</b><span>' + dl.length + ' booked · ' +
          (bookAfter(day) ? o.came.length + ' came · ' + bookShowUp(dl) : dl.filter(bookOk).length + ' confirmed') + '</span></div>' + (rem ? '<div class="bkremw">' + rem + '</div>' : '') +
        '<div class="list alist">' + o.due.concat(o.missed, o.came).map(bookRow).join('') + '</div>';
    }).join('') + bas;
}
/** Where a booking stands: ⏳ Not confirmed yet or ✅ Confirmed. yes: with the "Mark as confirmed" button (they said yes on WhatsApp). */
function bookPills(b, yes) {
  const missed = bookMissed(b), t = s => h(String(s).slice(11, 16)), rd = String(b.remind_at).slice(0, 10);
  const reminded = bookReminded(b) ? '<span class="pill blue">📲 Reminded ' + (rd === S.me.today ? t(b.remind_at) : rd === addDays(S.me.today, -1) ? 'yesterday ' + t(b.remind_at) : h(fmtTs(b.remind_at))) + '</span>' : '';
  return b.status === 'came' ? '<span class="pill green">🎓 Checked in ' + t(b.came_at) + '</span>'
    : b.status === 'no_show' ? '<span class="pill red">❌ Didn\'t come</span><span class="pill blue">📅 Rebooked</span>'
    : missed ? '<span class="pill red">❌ Didn\'t come</span>' + (b.missed_at ? '<span class="pill green">✓ Messaged ' + t(b.missed_at) + '</span>' : '')
    // Hyrre sends their confirmation; they may tap CONFIRM in our reminder
    : bookHy(b) ? '<span class="pill">🤖 Approved in Hyrre</span>' + (b.confirmed_at ? '<span class="pill green">✅ Confirmed</span>' : '<span class="pill amber">⏳ Not confirmed yet</span>' +
        (yes ? '<button type="button" class="btn ghost sm markyes" data-bkyes="' + h(b.id) + '">✅ Mark as confirmed</button>' : '')) +
        reminded
    : (b.confirmed_at ?'<span class="pill green">✅ Confirmed</span>' : '<span class="pill amber">⏳ Not confirmed yet</span>' + (yes ? '<button type="button" class="btn ghost sm markyes" data-bkyes="' + h(b.id) + '">✅ Mark as confirmed</button>' : '')) +
      (b.confirm_at || b.confirmed_at ? '' : '<span class="pill red">Confirmation not sent</span>') +  // confirmed = they had it, however it reached them
      reminded;
}
function bookRow(b) {
  const missed = bookMissed(b);
  const act = missed && b.status === 'booked' && !bookLook() ? (bookCanSend(b) ? '<div class="tslbl">Sorry we missed you, by:</div><div class="bkbtns">' + bookSend(b, 'missed', true) + '<button class="btn ghost sm" data-bkre="' + h(b.id) + '">📅 Rebook</button></div>'
      : '<p class="hint bkoffice">' + h(officeNote(b)) + ': the "sorry we missed you" and the rebook.</p>') +
    (bookHy(b) ? '<p class="hint bkhyact">' + bookHyAbsent() + '</p>' : '') : '';
  return '<div class="trow bkrow' + (b.status === 'came' ? ' arrived' : '') + '"><span class="av co-' + bookCo(b) + '">' + h(initials(bookName(b))) + '</span>' +
    '<div class="main" data-bk="' + h(b.id) + '"><div class="name">' + h(bookName(b)) + ' <span class="co ' + bookCo(b) + '">' + bookCo(b) + '</span></div>' +
    '<div class="sub">booked by ' + h(bookBy(b)) + ' · ' + h(b.source) + (bookBA(b) && b.account ? ' · ' + h(b.account) : '') + (bookHy(b) ? ' · 🤖 Hyrre' : '') + '</div><div class="pills">' + bookPills(b, !bookLook()) + '</div>' + act + '</div></div>';
}
function bindBookings(root) {
  const nb = root.querySelector('#bookNew'); if (nb) nb.onclick = () => bookForm({});
  const cf = root.querySelector('#bkconfs'); if (cf) cf.onclick = () => bookConfSheet();
  const fold = root.querySelector('#bkbas'); if (fold) fold.ontoggle = () => { S.bkBas = fold.open; };
  const p = bookPick(), on = (id, fn) => { const el = root.querySelector('#' + id); if (el) el.onclick = fn; };
  const day = d => { p.day = d; p.we = weekEndingOf(d); render(); };
  on('bkprev', () => day(bookWeekday(addDays(p.day, -1), -1)));
  on('bknext', () => day(bookWeekday(addDays(p.day, 1), 1)));
  on('bkwprev', () => { p.we = addDays(p.we, -7); render(); });
  on('bkwnext', () => { p.we = addDays(p.we, 7); render(); });
  root.querySelectorAll('[data-bkmode]').forEach(b => { b.onclick = () => {
    if (p.mode === b.dataset.bkmode) return;
    p.mode = b.dataset.bkmode;
    // Week → the week of the day on screen; Day → that day if it's in the week on screen, else the week's first day still to come
    if (p.mode === 'week') p.we = weekEndingOf(p.day);
    else if (weekEndingOf(p.day) !== p.we) p.day = bookWeekday(p.we === weekEndingOf(S.me.today) ? S.me.today : addDays(p.we, -6), 1);
    render(true);
  }; });
  root.querySelectorAll('[data-bkday]').forEach(el => { el.onclick = () => { p.mode = 'day'; day(el.dataset.bkday); }; });
  root.querySelectorAll('[data-bkpdf]').forEach(b => { b.onclick = () => savePdf(bookPdf(b.dataset.bkpdf), bookPdfName(b.dataset.bkpdf) + '.pdf'); });
  root.querySelectorAll('[data-bkyes]').forEach(b => { b.onclick = e => { e.stopPropagation(); bookYes(b.dataset.bkyes, b); }; });
  root.querySelectorAll('[data-bkre]').forEach(b => { b.onclick = e => { e.stopPropagation(); const x = bookById(b.dataset.bkre); if (x) bookForm(x, 'rebook'); }; });
  root.querySelectorAll('[data-bkrem]').forEach(b => { b.onclick = () => bookRemindSheet(b.dataset.bkrem); });
  // Website applicants (the top card). onclick, never addEventListener: this page is patched in place on every refresh
  const web = (attr, fn) => root.querySelectorAll('[data-' + attr + ']').forEach(b => { b.onclick = () => fn(b.getAttribute('data-' + attr), b); });
  web('webbook', webBook);
  // (someone who applied for Cardiff and has agreed to come here instead: the form says so, and the server lets that one through)
  web('webday', id => { const a = webById(id); if (a) bookForm(Object.assign(webPre(a), webAway(a) ? { city_ok: a.city } : {}), 'web'); });
  web('webaway', (id, b) => { const a = webById(id); if (a) webCloseSheet(id, 'Sorted for ' + a.city, b); });
  web('webtry', webTried);
  web('webno', id => webCloseSheet(id));
  web('webdone', (id, b) => webCloseSheet(id, 'Already booked', b));
}
/** They replied YES on WhatsApp: one tap and they show as ✅ Confirmed. */
function bookYes(id, btn, then) {
  busy(btn, true, '…');
  call('bookingAction', { id: id, act: 'yes' }).then(b => {
    bookUpsert(b); toast('✅ ' + b.first_name + ' confirmed');
    if (then) then(b); else if (S.view === 'book' && !document.querySelector('.sheet-back')) render(true);
  }).catch(e => { busy(btn, false); toast(e.message); });
}
function bookSheetOpen(label, html) {
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet bksheet" role="dialog" aria-label="' + h(label) + '"><div class="grab"></div>' + html + '</div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const done = () => { closeSheet(); if (S.view === 'book') render(true); };
  back.onclick = e => { if (e.target === back) done(); };
  const d = back.querySelector('#bkdone'); if (d) d.onclick = done;
  return back;
}
/** 📅 Book a presentation (or change the day, or rebook someone who didn't come): 20 seconds at the end of the call. */
function bookForm(pre, mode) {
  const cfg = bookCfg(), today = S.me.today, now = londonNow().slice(11, 16), days = [];
  const ba = (mode === 'edit' || mode === 'rebook') ? bookBA(pre) : ownBook();  // a BA's own (17 Dec): the Indeed account, no closed days
  for (let d = today; days.length < 5; d = addDays(d, 1)) { const w = D(d).getUTCDay(); if (w > 0 && w < 6 && (d > today || now < cfg.time) && !bookClosed(d)) days.push(d); }  // no closed days as a chip, for anyone (23 Dec: three of the five were Christmas Eve, Christmas Day and the 28th); and nobody can pick one under "Later date…" either (his poster)"
  const sel = mode === 'edit' ? pre.slot_date : '', later = !!sel && days.indexOf(sel) < 0, hyRe = mode === 'rebook' && bookFromHyrre(pre);
  const ownSrc = mode === 'edit' && !!pre.source && cfg.sources.indexOf(pre.source) < 0;  // "Hirematic" (Megan's): not one of the chips, so it stays as it is
  const dayChip = d => '<button type="button" class="chip' + (d === sel ? ' on' : '') + '" data-day="' + d + '">' + DAYS[D(d).getUTCDay()] + ' ' + D(d).getUTCDate() + ' ' + MONTHS[D(d).getUTCMonth()] + '</button>';
  // Which Indeed account they applied to: the ones this BA has booked from before, the last one picked already on (one tap)
  const accts = (cfg.accounts || []).slice(), lastAc = (() => { try { return localStorage.getItem('lr_bkacct') || ''; } catch (e) { return ''; } })();
  const curAc = mode === 'edit' || mode === 'rebook' ? pre.account || '' : accts.indexOf(lastAc) >= 0 ? lastAc : accts[0] || '';
  if (curAc && accts.indexOf(curAc) < 0) accts.unshift(curAc);
  const acctHtml = !ba ? '' : '<label class="q">Which Indeed account did they apply to?</label>' +
    (accts.length ? chips('bkacct', accts.concat([['+', '＋ Another account'], ['-', 'Not from Indeed']]), curAc || (mode === 'edit' || mode === 'rebook' ? '-' : accts[0])) : '') +
    '<input type="text" id="bkacctx" maxlength="60" autocomplete="off" autocapitalize="words" placeholder="Exactly as Indeed shows it, e.g. Skye Promotions"' + (accts.length ? ' hidden style="margin-top:8px"' : '') + '>' +
    '<p class="hint" style="margin:6px 2px 0">Their messages and their page use only this name, never LINK or JUSS' + (accts.length ? '' : ' (not from Indeed? leave it blank: no name is used)') + '.</p>';
  const back = bookSheetOpen('Book a presentation',
    '<div class="sheet-h"><div><div class="label muted">' + (mode === 'edit' ? 'Change the day · ' + h(bookName(pre)) : mode === 'rebook' ? 'Rebook · they didn\'t come' : mode === 'web' ? 'From the website · ' + h(bookName(pre)) + (pre.city_ok ? ' · applied for ' + h(pre.city_ok) : '') : 'After the call') + '</div><div class="display">📅 Book a presentation</div></div></div>' +
    '<div class="two"><div><label class="q" for="bkfn">First name <span class="req">*</span></label><input type="text" id="bkfn" autocomplete="off" autocapitalize="words" value="' + h(pre.first_name || '') + '"></div>' +
    '<div><label class="q" for="bksn">Surname</label><input type="text" id="bksn" autocomplete="off" autocapitalize="words" value="' + h(pre.last_name || '') + '"></div></div>' +
    '<label class="q" for="bkmob">Mobile <span class="req">*</span></label><input type="tel" id="bkmob" inputmode="tel" placeholder="07…" value="' + h(pre.mobile || '') + '">' +
    '<label class="q">Which day? <span class="muted">' + (ba ? 'They\'re asked to come in for ' + h(ampm(cfg.baTime || '09:45')) : 'All at ' + h(fmt12(cfg.time))) + '</span></label><div class="chips" id="bkdays">' + days.map(dayChip).join('') +
      '<button type="button" class="chip' + (later ? ' on' : '') + '" id="bklater">Later date…</button></div>' +
    '<input type="date" id="bkdate" min="' + today + '" value="' + h(later ? sel : '') + '"' + (later ? '' : ' hidden') + ' style="margin-top:8px">' +
    // A BA's: the one question is which Indeed account (picked = "Indeed", "Not from Indeed" = "Other"), not the office's list
    (hyRe || ownSrc || ba ? '' : '<label class="q">Where did they apply?</label>' + chips('bksrc', cfg.sources, pre.source || cfg.sources[0])) + acctHtml +
    '<label class="q" for="bknotes">Notes for the presenter <span class="muted">(optional)</span></label><textarea id="bknotes" class="short" maxlength="300" placeholder="e.g. driving in, has done sales before">' + h(pre.notes || '') + '</textarea>' +
    '<div class="help" style="margin-top:8px">' + (hyRe ? '🤖 Still ' + h(pre.booked_by === cfg.hyrreBy ? 'Megan' : String(pre.booked_by).split(' ')[0]) + '\'s (from Hyrre · ' + h(pre.source) + '), booked for <b>' + h(cfg.co) + ' Marketing</b>, signed ' +
      h(bookSigner(Object.assign({}, pre, { hyrre_id: '' }))) + '. Ours from now on: confirm, remind and change it here.'
      : ba ? 'Signed by you (' + h(S.me.user.name.split(' ')[0]) + '). They\'re asked to come in for <b>' + h(ampm(cfg.baTime || '09:45')) + '</b>, and your reminder alert comes at ' +
        h(cfg.baRemind || '22:00') + ' the night before. When they check in they\'re yours.'
      : 'Booked for <b>' + h(pre.company ? bookCo(pre) : cfg.co) + ' Marketing</b>, signed by you (' + h(S.me.user.name) + ').') + '</div>' +
    '<div id="bkerr"></div><button class="btn block" id="bksave" style="margin-top:12px">' + (mode === 'edit' ? 'Save the new day →' : 'Next: send the confirmation →') + '</button>' +
    '<button class="btn ghost block" id="bkdone" style="margin-top:8px">Cancel</button>');
  const box = back.querySelector('.sheet'), di = box.querySelector('#bkdate');
  bindChips(box);
  let day = sel;
  const pick = c => box.querySelectorAll('#bkdays .chip').forEach(x => x.classList.toggle('on', x === c));
  box.querySelectorAll('[data-day]').forEach(c => { c.onclick = () => { day = c.dataset.day; pick(c); di.hidden = true; di.value = ''; }; });
  box.querySelector('#bklater').onclick = e => { pick(e.currentTarget); di.hidden = false; day = di.value; di.focus(); };
  di.onchange = () => { day = di.value; };
  if (!pre.first_name) setTimeout(() => box.querySelector('#bkfn').focus(), 350);
  const acx = box.querySelector('#bkacctx'), acg = box.querySelector('.chips[data-name="bkacct"]');
  if (acg && acx) acg.addEventListener('click', () => { const on = chipVal(box, 'bkacct') === '+'; acx.hidden = !on; if (on) acx.focus(); });
  const account = () => !acx ? undefined : !acg || chipVal(box, 'bkacct') === '+' ? acx.value.trim() : chipVal(box, 'bkacct') === '-' ? '' : chipVal(box, 'bkacct');
  box.querySelector('#bksave').onclick = () => {
    const err = box.querySelector('#bkerr'), val = id => box.querySelector(id).value;
    const f = { id: mode === 'edit' ? pre.id : '', rebook_of: mode === 'rebook' ? pre.id : '', first_name: val('#bkfn'), last_name: val('#bksn'), mobile: val('#bkmob'),
      slot_date: day, source: ba ? (account() ? 'Indeed' : 'Other') : hyRe || ownSrc ? pre.source : chipVal(box, 'bksrc'), notes: val('#bknotes'), applicant_id: pre.applicant_id || '', city_ok: !!pre.city_ok, account: account() };
    if (acg && chipVal(box, 'bkacct') === '+' && !f.account) return showErr(err, 'Type the Indeed account\'s name, or pick one.');
    if (!f.first_name.trim()) return showErr(err, 'Add their first name.');
    if (!ukMobile(f.mobile)) return showErr(err, 'Add a valid UK mobile (07…).');
    if (!f.slot_date) return showErr(err, 'Pick the day of their presentation.');
    if (f.slot_date < today) return showErr(err, 'That day has already gone.');
    const w = D(f.slot_date).getUTCDay(); if (w === 0 || w === 6) return showErr(err, 'Presentations are Monday to Friday.');
    if (bookClosed(f.slot_date)) return showErr(err, 'The office is closed on ' + fmtOrd(f.slot_date) + '. Pick another day.');  // nobody books a closed day (his poster, 23 Dec)
    showErr(err, '');
    const btn = box.querySelector('#bksave'); busy(btn, true, 'Booking…');
    call('saveBooking', { booking: f }).then(b => {
      bookUpsert(b);
      // The account as the server kept it (the spelling they've used before), remembered for next time
      if (b.account) { try { localStorage.setItem('lr_bkacct', b.account); } catch (e) {} if ((cfg.accounts || []).indexOf(b.account) < 0) cfg.accounts = [b.account].concat(cfg.accounts || []); }
      if (mode === 'rebook') bookUpsert(Object.assign({}, pre, { status: 'no_show' }));
      if (pre.applicant_id) webDrop(pre.applicant_id);  // booked: off the website applicants' card
      bookSendSheet(b, 'confirm');
    }).catch(e => { busy(btn, false); showErr(err, e.message); });
  };
}
/** The message, ready to send: what they'll get, and one tap opens WhatsApp with it (signed by you). */
function bookSendSheet(b, kind) {
  const msg = BOOK_MSG[kind](b), sms = !!b.no_whatsapp;
  const link = (via, inner, cls) => '<a class="' + (cls || '') + '" data-bks="' + h(b.id) + '" data-kind="' + kind + '" data-via="' + via + '" href="' + h(via === 'sms' ? smsUrl(b.mobile, msg) : waUrl(b.mobile, msg)) + '" target="_blank" rel="noopener">' + inner + '</a>';
  const back = bookSheetOpen(BOOK_SENT[kind],
    (kind === 'confirm' ? '<div class="flag green" style="margin-bottom:10px">✅ ' + h(bookName(b)) + ' is booked · ' + h(fmtOrd(b.slot_date)) + ', ' + h(fmt12(bookArrive(b))) + '</div>' : '') +
    '<div class="sheet-h"><div><div class="label muted">' + h(bookName(b)) + ' · ' + h(b.mobile) + '</div><div class="display">' + { confirm: 'Send the confirmation', remind: 'Send the reminder', missed: 'Sorry we missed you' }[kind] + '</div></div></div>' +
    // The two ways to send first, then what they'll get: on a phone the buttons are on screen without scrolling (Angad, 23 Oct)
    '<div class="bksend2">' + (sms ? link('sms', '📱 Text', 'btn sms') + link('whatsapp', '💬 WhatsApp', 'btn wa') : link('whatsapp', '💬 WhatsApp', 'btn wa') + link('sms', '📱 Text', 'btn sms')) + '</div>' + deskPasteNote() +
    '<p class="hint center" id="bksent">' + (b[kind + '_at'] ? '✓ Sent ' + h(fmtTs(b[kind + '_at'])) + ' by ' + h(String(b[kind + '_by']).split(' ')[0]) + ' (' + h(VIA_LABEL[b[kind + '_via']] || 'WhatsApp') + '). Send it again if you need to.'
      : (IS_DESKTOP ? bookSignedBy(b).replace(/^s/, 'S') + '.' : 'Opens with this ready, ' + bookSignedBy(b) + '.') + ' Not on WhatsApp? 📱 Text sends it from your phone\'s Messages. Tap send and come back.') + '</p>' +
    (bookHasCard(msg) ? '<p class="hint center bkcardtip">' + BOOK_CARD_TIP + '</p>' : '') +
    '<div class="label muted" style="margin:10px 2px 6px">What they\'ll get</div><div class="waprev">' + (bookHasCard(msg) ? bookCardHtml(b) : '') + waHtml(msg) + '</div>' +
    '<button class="btn ghost block" id="bkdone">Done</button>');
  back.querySelectorAll('[data-bks]').forEach(a => a.addEventListener('click', () => setTimeout(() => {
    if (!bookAutoSent(b)) return;  // a BA's on a computer: sent when they say so
    const s = back.querySelector('#bksent'); if (s) s.innerHTML = '<span class="pill green">✓ Sent by you · ' + h(londonNow().slice(11, 16)) + '</span>';
  }, 300)));
}
/** A BA's confirmations still to send, one after another (the "📨 N confirmations to send" alert opens it): their AI books for them
 *  from Indeed, and sending is their own tap. */
function bookConfSheet() {
  const items = baUnsent();
  if (!items.length) return toast('Every confirmation has been sent ✅');
  const sent = b => '<span class="pill green">✓ Sent ' + h(String(b.confirm_at).slice(11, 16)) + '</span>';
  const prog = () => items.filter(x => (bookById(x.id) || x).confirm_at).length + ' of ' + items.length + ' sent';
  const back = bookSheetOpen('Confirmations to send',
    '<div class="sheet-h"><div><div class="label muted">Booked in, not told yet</div><div class="display">📨 Confirmations</div></div></div>' +
    '<p class="hint" style="margin-top:-6px"><b id="bkprog">' + prog() + '</b>. Signed by you. Tap WhatsApp or Text, come back, next one.</p>' + deskPasteNote() +
    '<p class="hint bkcardtip" style="margin-top:-4px">' + BOOK_CARD_TIP + '</p>' +
    '<div class="list sendlist">' + items.map(b => '<div class="trow"><span class="av co-' + bookCo(b) + '">' + h(initials(bookName(b))) + '</span><div class="main"><div class="name">' + h(bookName(b)) + '</div>' +
      '<div class="sub">' + h(fmt(b.slot_date)) + (b.account ? ' · ' + h(b.account) : '') + '</div></div>' + bookSend(b, 'confirm') + '</div>').join('') + '</div>' +
    '<button class="btn ghost block" id="bkdone" style="margin-top:14px">Done</button>');
  back.querySelectorAll('[data-bks]').forEach(a => a.addEventListener('click', () => {
    setTimeout(() => { const b = bookById(a.dataset.bks); if (!b || !bookAutoSent(b)) return; (a.closest('.tsend') || a).outerHTML = sent(b); back.querySelector('#bkprog').textContent = prog(); }, 300);  // after WhatsApp / Messages has opened
  }));
}
/** Reminders for one day, one after another: tap send, WhatsApp opens with it ready (signed by you), come back, next one. */
function bookRemindSheet(date) {
  // Hyrre's too (Angad, 30 Oct), signed by whoever booked them: Megan for hers
  const day = bookShown().filter(b => b.slot_date === date && b.status === 'booked').sort((a, b) => bookName(a).localeCompare(bookName(b)));
  const items = day.filter(bookCanSend), bas = day.filter(bookBaOther).length, office = day.length - items.length - bas;  // Megan's: the office phone's (Angad, 9 Nov); a BA's: their own phone's
  if (!items.length) return toast(office ? officeNote() : bas ? 'The BAs send their own ' + bas + ' from their phones' : 'Nobody to remind for ' + fmtLong(date));
  const n = bookDaysTo(date), reminded = bookReminded, hy = items.some(b => bookHy(b) || bookSigner(b) !== S.me.user.name);  // Megan's rebooked here too
  const sent = b => '<span class="pill green">✓ Sent ' + h(String(b.remind_at).slice(11, 16)) + (b.remind_by && b.remind_by !== S.me.user.name ? ' · ' + h(String(b.remind_by).split(' ')[0]) : '') + '</span>';
  const prog = () => items.filter(x => reminded(bookById(x.id) || x)).length + ' of ' + items.length + ' sent';
  const back = bookSheetOpen('Presentation reminders',
    '<div class="sheet-h"><div><div class="label muted">' + (n === 0 ? 'TODAY · ' : n === 1 ? 'TOMORROW · ' : '') + h(fmtLong(date)) + ' · ' + h(bookCfg().time) + '</div><div class="display">📲 Reminders</div></div></div>' +
    '<p class="hint" style="margin-top:-6px"><b id="bkprog">' + prog() + '</b>. ' + (hy ? 'Signed by you, and 🤖 Hyrre\'s by whoever booked them (Megan\'s: ' + h(bookSigner({ booked_by: bookCfg().hyrreBy || 'Megan Hyrre' })) + ').' : 'Signed by you.') +
      ' Tap WhatsApp or Text, come back, next one.' + (office ? ' <b>' + h(officeNote()) + ' (' + office + ').</b>' : '') + (bas ? ' <b>📱 The BAs send their own (' + bas + ').</b>' : '') + '</p>' + deskPasteNote() +
    '<p class="hint bkcardtip" style="margin-top:-4px">' + BOOK_CARD_TIP + '</p>' +
    '<div class="list sendlist">' + items.map(b => '<div class="trow"><span class="av co-' + bookCo(b) + '">' + h(initials(bookName(b))) + '</span><div class="main"><div class="name">' + h(bookName(b)) + '</div>' +
      '<div class="sub"><span class="co ' + bookCo(b) + '">' + bookCo(b) + '</span> ' + (bookHy(b) ? '🤖 ' + h(bookSignedBy(b)) + ' · ' : '') + (b.confirmed_at ? '✅ confirmed' : '⏳ not confirmed') + ' · ' + h(b.source) + '</div></div>' +
      (reminded(b) ? sent(b) : bookSend(b, 'remind')) + '</div>').join('') + '</div>' +
    '<button class="btn ghost block" id="bkdone" style="margin-top:14px">Done</button>');
  back.querySelectorAll('[data-bks]').forEach(a => a.addEventListener('click', () => {
    if (!items.some(x => x.id === a.dataset.bks)) return;
    // The booking as it is now: coming back from WhatsApp refreshes the list, so the one this sheet opened with is an old copy
    setTimeout(() => { const b = bookById(a.dataset.bks); if (!b || !bookAutoSent(b)) return; (a.closest('.tsend') || a).outerHTML = sent(b); back.querySelector('#bkprog').textContent = prog(); }, 300);  // after WhatsApp / Messages has opened
  }));
}
/** One booking: who, when, what's been sent, and what you can do next. */
function bookSheet(id) {
  const b = bookById(id); if (!b) return;
  // Hyrre's: changed in Hyrre, which sends their confirmation; ours is the reminder (signed Megan for hers) and "Mark as confirmed"
  const hy = bookHy(b), missed = bookMissed(b), open = b.status === 'booked' && !missed && !hy, hyOpen = b.status === 'booked' && !missed && hy, can = bookCanSend(b);
  const look = bookLook();  // named to look (Satpal): their booking as it stands, no send, confirm, change or cancel
  const sentLine = k => b[k + '_at'] ? '<div>📨 ' + BOOK_SENT[k] + ': ' + h(fmtTs(b[k + '_at'])) + ' · ' + h(String(b[k + '_by']).split(' ')[0]) + ' · ' + h(VIA_LABEL[b[k + '_via']] || 'WhatsApp') + '</div>' : '';
  const back = bookSheetOpen('Booking',
    '<div class="sheet-h"><span class="av co-' + bookCo(b) + '">' + h(initials(bookName(b))) + '</span><div style="min-width:0"><div class="label muted">📅 ' + h(fmtLong(b.slot_date)) + ' · ' + h(fmt12(b.slot_time || bookCfg().time)) + '</div>' +
      '<div class="display">' + h(bookName(b)) + '</div></div></div>' +
    '<div class="pills">' + bookPills(b, false) + '</div>' +
    '<div class="bkinfo"><div>📱 <a href="tel:' + h(b.mobile) + '">' + h(b.mobile) + '</a>' + (b.no_whatsapp ? ' · not on WhatsApp' : '') + '</div>' +
      '<div>🙋 Booked by ' + h(b.booked_by) + ' · ' + h(fmtTs(b.created_at)) + ' · ' + h(b.source) + '</div>' +
      (b.notes ? '<div>📝 ' + h(b.notes) + '</div>' : '') +
      sentLine('confirm') + sentLine('remind') + sentLine('missed') +
      (b.confirmed_at ? '<div>✅ ' + (b.confirmed_by === 'CONFIRM' ? 'Tapped CONFIRM · ' + h(fmtTs(b.confirmed_at)) : 'Replied YES · ' + h(fmtTs(b.confirmed_at)) + (b.confirmed_by ? ' · ' + h(String(b.confirmed_by).split(' ')[0]) : '')) + '</div>' : '') +
      (hy ? '<div>🤖 From Hyrre, approved there' + (b.hyrre_at ? ' · seen ' + h(fmtTs(b.hyrre_at)) : '') + '. Hyrre sends their confirmation and texts; our 📲 reminder is ' +
        (can ? h(bookSignedBy(b)) : 'sent from the office phone') + '. ' +
        (missed && b.status === 'booked' && !look ? ' Didn\'t come? Send "sorry we missed you" and rebook them here. ' + bookHyAbsent() : look ? '' : 'To change the day or cancel, do it in Hyrre: the next pull brings it here.') + '</div>' : '') + '</div>' +
    (can ? '' : look ? '<p class="flag bklookn">👀 Yours to look at. Booking, sending and changes stay with the booking team.</p>' : '<p class="flag amber bkoffice">' + h(officeNote(b)) + (bookBaOther(b) ? (b.account ? ', as ' + h(b.account) : '') + '. Nothing to send from this phone.' : ', signed Megan. Nothing to send from this phone.') + '</p>') +
    (hyOpen && !look ? (can ? '<button class="btn wa block" id="bkr">📲 Send a reminder · ' + h(bookSignedBy(b)) + '</button>' : '') +
      (b.confirmed_at ? '' : '<button class="btn ghost block" id="bky" style="margin-top:8px">✅ Mark as confirmed (they said yes)</button>') : '') +
    (open && can ? '<button class="btn wa block" id="bkc">💬 ' + (b.confirm_at ? 'Send the confirmation again' : 'Send the confirmation') + ' · WhatsApp or 📱 Text</button>' +
      '<button class="btn ghost block" id="bkr" style="margin-top:8px">📲 Send a reminder</button>' +
      (b.confirmed_at ? '' : '<button class="btn ghost block" id="bky" style="margin-top:8px">✅ Mark as confirmed (they said yes)</button>') +
      '<button class="btn ghost block" id="bke" style="margin-top:8px">📅 Change the day</button>' : '') +
    (open && !can && !look && !b.confirmed_at ? '<button class="btn ghost block" id="bky">✅ Mark as confirmed (they said yes)</button>' : '') +
    (missed && b.status === 'booked' && can ? '<button class="btn wa block" id="bkm">💬 Sorry we missed you' + (hy ? ' · ' + h(bookSignedBy(b)) : '') + '</button><button class="btn ghost block" id="bkre" style="margin-top:8px">📅 Rebook</button>' : '') +
    (b.status === 'came' && b.candidate_id ? '<button class="btn block" id="bko">🎓 Open their check-in</button>' : '') +
    (b.status === 'booked' && !hy && !look ? '<button class="linkbtn block center" id="bkx" style="margin-top:12px">Cancel this booking</button>' : '') +
    '<button class="btn ghost block" id="bkdone" style="margin-top:10px">Done</button>');
  const on = (sel, fn) => { const el = back.querySelector(sel); if (el) el.onclick = fn; };
  on('#bkc', () => bookSendSheet(b, 'confirm'));
  on('#bkr', () => bookSendSheet(b, 'remind'));
  on('#bkm', () => bookSendSheet(b, 'missed'));
  on('#bke', () => bookForm(b, 'edit'));
  on('#bkre', () => bookForm(b, 'rebook'));
  on('#bky', e => bookYes(b.id, e.currentTarget, nb => bookSheet(nb.id)));
  on('#bko', () => { closeSheet(true); nav('cand', { id: b.candidate_id }, true); });
  on('#bkx', e => {
    if (!window.confirm('Cancel ' + bookName(b) + '\'s presentation on ' + fmtLong(b.slot_date) + '?')) return;
    busy(e.currentTarget, true, 'Cancelling…');
    call('bookingAction', { id: b.id, act: 'cancel' }).then(nb => {
      bookUpsert(nb); closeSheet(); toast('Booking cancelled');
      if (nb.source === 'Website') { const d = S.data[weekEndingOf(S.me.today)]; if (d) d.at = 0; }  // from the website's list: they're back on it
      if (S.view === 'book') render(true);
    })
      .catch(ex => { busy(e.currentTarget, false); toast(ex.message); });
  });
}
// ───── Website applicants (Angad, 20 Nov): everyone who sent the Apply form on jussmarketing.co.uk and is still to call, on a card at the
//       top of Book Appts (the booking team only). Call or WhatsApp from the row; one tap books them into the 10:00 on the day they picked,
//       as "Website", with their usual confirmation ready to send. No answer: they stay, with who tried and when. Not going ahead: why, and
//       off the card. Nothing new is sent to them (his decision). The rules are the server's: Code.gs "WEBSITE APPLICANTS". ─────
const WEB_WHY = ['Not interested', 'Not suitable', 'Can\'t reach them', 'Already booked'];
function webList() { return (S.applicants && S.applicants.items) || []; }
/** Still to call: the number on the Book Appts tab (someone already booked another way needs nothing). */
function webToCall() { return canBook() ? webList().filter(a => !a.booked_for) : []; }
function webById(id) { return webList().filter(a => a.id === id)[0] || null; }
function webName(a) { return (a.first_name + ' ' + (a.last_name || '')).trim(); }
/** Applied for another office than the one Book Appts books into (the website's form asks Slough or Cardiff since 29 Dec 2026). The same
 *  team calls them (Angad: "Slough team"), but they're never booked into this office's 10:00 in one tap: their row says the city. */
function webAway(a) { return !!a.city && a.city !== (bookCfg().webHome || 'Slough'); }
/** The day one tap books them for: the next 10:00 on the weekday they picked, from tomorrow. No day, or "As soon as possible": the next weekday. */
function webDay(a) {
  const want = DAYS_LONG.indexOf(a.preferred_day), any = want < 1 || want > 5;
  // Never a day the office is closed (23 Dec 2026: "As soon as possible" offered one tap onto Christmas Eve)
  for (let d = addDays(S.me.today, 1), i = 0; i < 21; d = addDays(d, 1), i++) { const w = D(d).getUTCDay(); if (w > 0 && w < 6 && !bookClosed(d) && (any || w === want)) return d; }
  return bookOpenDays(1)[0];
}
/** "4 min ago" · "2 h ago" · "yesterday 22:04" · "Fri 13 Nov" */
function webAgo(ts) {
  const now = londonNow(), day = String(ts).slice(0, 10), n = Math.round((D(now.slice(0, 10)) - D(day)) / 86400000);
  const mins = Math.round((new Date(now.replace(' ', 'T') + ':00Z') - new Date(String(ts).replace(' ', 'T') + ':00Z')) / 60000);
  return n <= 0 ? (mins < 60 ? Math.max(1, mins) + ' min ago' : Math.floor(mins / 60) + ' h ago') : n === 1 ? 'yesterday ' + String(ts).slice(11, 16) : fmt(day);
}
/** What the booking form starts with, opened from their row: their name and mobile, "Website", and which applicant it is. */
function webPre(a) { return { first_name: a.first_name, last_name: a.last_name, mobile: a.mobile, source: 'Website', applicant_id: a.id }; }
function webDrop(id) { if (!S.applicants) return; S.applicants.items = S.applicants.items.filter(a => a.id !== id); saveCache(); paintTabs(); }
/** First-touch WhatsApp to a website applicant (Angad, 31 Dec 2026): "we've got your application", the next two open days, reply
 *  1 or 2. Branded by where they applied (JUSS or Link website), signed by whoever sends it — so the trail is proper, and any
 *  admin can send it for either company. They reply, the team taps Book, and the usual confirmation (with its add-to-calendar
 *  page) goes then. Not for an away applicant (their office isn't booked from here). */
function webInvite(a) {
  const co = a.site === 'LINK' ? 'LINK' : 'JUSS', days = bookOpenDays(2), t = fmt12(bookCfg().time);
  const wd = d => DAYS_LONG[D(d).getUTCDay()], me = String((S.me.user && S.me.user.name) || '').split(' ')[0];
  return 'Hey ' + a.first_name + '! \uD83D\uDC4B Thanks for applying to ' + co + ' Marketing \u2014 we\u2019ve got your application \uD83D\uDE4C\n' +
    'We\u2019d love to meet you face to face.\n' +
    'We\u2019re holding appointments this week:\n' +
    '\uD83D\uDCC5 ' + fmtOrd(days[0]) + ' \u00b7 ' + t + '\n' +
    '\uD83D\uDCC5 ' + fmtOrd(days[1]) + ' \u00b7 ' + t + '\n' +
    'Which suits you?\n' +
    'Reply 1 for ' + wd(days[0]) + '\n' +
    'or\n' +
    '2 for ' + wd(days[1]) + ' and we\u2019ll book you in \u2705\n\n' +
    '\u2014 ' + me + ', ' + co + ' Marketing';
}
function webRow(a) {
  const uk = !!ukMobile(a.mobile), day = webDay(a), rtw = String(a.right_to_work || '').replace(/\s*\(.*$/, ''), ok = /citizen|settled/i.test(rtw), away = webAway(a);
  const acts = canBook();  // Satpal (look-only, 17 Dec) can send the invite but not book, close or change (Angad, 31 Dec): Call + WhatsApp only
  const when = ts => (String(ts).slice(0, 10) === S.me.today ? '' : fmt(String(ts).slice(0, 10)) + ' ') + String(ts).slice(11, 16);
  const sub = [a.preferred_day ? (/^as soon as/i.test(a.preferred_day) ? 'As soon as possible' : 'Could come ' + a.preferred_day) : '',
    a.can_start ? 'can start ' + a.can_start.charAt(0).toLowerCase() + a.can_start.slice(1) : '', a.how_heard ? 'heard: ' + a.how_heard : ''].filter(String).join(' · ');
  const note = String(a.note || '');
  return '<div class="webrow" data-id="web' + h(a.id) + '"><div class="webtop"><span class="av co-' + (a.site === 'LINK' ? 'LINK' : 'JUSS') + '">' + h(initials(webName(a))) + '</span><div class="main">' +
    '<div class="name">' + h(webName(a)) + ' <small class="webago">' + h(webAgo(a.applied_at)) + '</small></div>' +
    (sub ? '<div class="sub wrap">' + h(sub) + '</div>' : '') +
    '<div class="sub wrap webcontact"><a href="tel:' + h(a.mobile) + '">' + h(a.mobile) + '</a>' + (a.email ? ' · <a href="mailto:' + h(a.email) + '">' + h(a.email) + '</a>' : '') + '</div>' +
    (note ? '<div class="sub wrap webnote">💬 ' + h(note.length > 180 ? note.slice(0, 177) + '…' : note) + '</div>' : '') +
    '<div class="pills">' + (rtw ? '<span class="pill ' + (ok ? 'green' : /visa/i.test(rtw) ? 'blue' : '') + '">' + (ok ? '✅ ' : '') + h(rtw) + '</span>' : '') +
      (a.site === 'LINK' ? '<span class="pill site">LINK website</span>' : '') +
      (away ? '<span class="pill city">📍 ' + h(a.city) + '</span>' : '') +
      (uk ? '' : '<span class="pill red">⚠️ Check the number</span>') +
      (a.tries ? '<span class="pill amber">📵 Tried ' + (a.tries > 1 ? a.tries + '× · last ' : '') + h(when(a.tried_at)) + ' · ' + h(String(a.tried_by).split(' ')[0]) + '</span>' : '') +
      (a.again_at ? '<span class="pill blue">↩️ Applied again ' + h(webAgo(a.again_at)) + '</span>' : '') +
      (a.came_on ? '<span class="pill amber">⚠️ Came in ' + h(fmt(a.came_on)) + '</span>' : '') + '</div></div></div>' +
    (a.booked_for ? '<p class="hint weboff">📅 Already booked for ' + h(fmt(a.booked_for.slot_date)) + ' (by ' + h(String(a.booked_for.by).split(' ')[0]) + '). Nothing to do.</p>' +
        (acts ? '<button type="button" class="btn ghost sm" data-webdone="' + h(a.id) + '">✓ Take off this list</button>' : '')
      : '<div class="webbtns"><a class="btn ghost sm" href="tel:' + h(a.mobile) + '">📞 Call</a>' +
          '<a class="btn wa sm" href="https://wa.me/' + h(intlNo(a.mobile)) + (away ? '' : '?text=' + h(encodeURIComponent(webInvite(a)))) + '" target="_blank" rel="noopener">💬 WhatsApp</a></div>' +
        (away ? '<p class="hint webaway">📍 Applied for <b>' + h(a.city) + '</b>, not ' + h(bookCfg().webHome || 'Slough') + '. Call them as usual. They aren\'t booked into ' + h(bookCfg().webHome || 'Slough') + '\'s ' + h(bookCfg().time) + ' from here.</p>' : '') +
        (acts ? (away ? '<button type="button" class="btn block webbook" data-webaway="' + h(a.id) + '">✅ Sorted for ' + h(a.city) + '</button>'
            : '<button type="button" class="btn block webbook" data-webbook="' + h(a.id) + '">📅 ' + (uk ? 'Book ' + h(fmt(day)) + ' · ' + h(bookCfg().time) : 'Fix the number and book') + '</button>') +
          '<div class="weblinks"><button type="button" class="linkbtn" data-webday="' + h(a.id) + '">' + (away ? 'Book into ' + h(bookCfg().webHome || 'Slough') + ' instead' : 'Other day') + '</button>' +
            '<button type="button" class="linkbtn" data-webtry="' + h(a.id) + '">No answer</button>' +
            '<button type="button" class="linkbtn" data-webno="' + h(a.id) + '">Not going ahead</button></div>' : '')) +
    '</div>';
}
function webCard() {
  const l = (canBook() || bookLook()) ? webList() : [], n = webToCall().length;
  if (!l.length) return '';
  return '<div class="card webcard" id="webcard"><div class="webh"><b>🌐 Website applicants to call</b>' + (n ? '<span class="webn">' + n + '</span>' : '') + '</div>' +
    l.map(webRow).join('') +
    '<p class="hint">From the Apply form on jussmarketing.co.uk, newest first. The site told them we\'ll call. Booked here = where they applied is "Website", and their ' +
      'confirmation is ready to send. Off this list after ' + (bookCfg().webDays || 14) + ' days.' +
      (l.some(webAway) ? ' 📍 Someone who applied for another office is yours to call too: tap ✅ Sorted once their visit there is arranged.' : '') + '</p></div>';
}
/** One tap: booked into the 10:00 on the day they picked, by you, and their confirmation ready to send. */
function webBook(id, btn) {
  const a = webById(id); if (!a || webAway(a)) return;  // (someone for another office has no one-tap booking: the server refuses it too)
  if (!ukMobile(a.mobile)) return bookForm(webPre(a), 'web');  // a booking needs a UK mobile: put it right in the form
  busy(btn, true, 'Booking…');
  call('saveBooking', { booking: Object.assign(webPre(a), { slot_date: webDay(a), notes: '' }) })
    .then(b => { bookUpsert(b); webDrop(a.id); bookSendSheet(b, 'confirm'); })
    .catch(e => { busy(btn, false); toast(e.message); });
}
/** Called, no answer: they stay on the card, with who tried and when (so two people don't ring the same person twice). */
function webTried(id, btn) {
  const a = webById(id); if (!a) return;
  busy(btn, true, '…');
  call('applicantAction', { id: id, act: 'tried' })
    .then(na => { Object.assign(a, na); saveCache(); toast('📵 No answer logged. ' + a.first_name + ' stays on the list.'); if (S.view === 'book') render(true); })
    .catch(e => { busy(btn, false); toast(e.message); });
}
/** Not going ahead: why, then off the card. Nothing is sent to them. (why given: straight away, for "already booked".) */
function webCloseSheet(id, why, btn) {
  const a = webById(id); if (!a) return;
  const send = (w, b) => {
    busy(b, true, '…');
    call('applicantAction', { id: id, act: 'close', why: w })
      .then(() => { webDrop(id); closeSheet(); toast(a.first_name + ' is off the list · ' + (/^Sorted for /.test(w) ? 's' + w.slice(1) : w.toLowerCase())); if (S.view === 'book') render(true); })
      .catch(e => { busy(b, false); toast(e.message); });
  };
  if (why) return send(why, btn);
  const back = bookSheetOpen('Not going ahead',
    '<div class="sheet-h"><div><div class="label muted">' + h(webName(a)) + ' · from the website</div><div class="display">Not going ahead</div></div></div>' +
    '<p class="hint" style="margin-top:-6px">Why? They come off the list. Nothing is sent to them.</p>' +
    (bookCfg().webWhy || WEB_WHY).filter(w => w !== 'Already booked').map(w => '<button type="button" class="btn ghost block" data-why="' + h(w) + '" style="margin-top:8px">' + h(w) + '</button>').join('') +
    '<button class="btn ghost block" id="bkdone" style="margin-top:14px">Cancel</button>');
  back.querySelectorAll('[data-why]').forEach(b => { b.onclick = () => send(b.dataset.why, b); });
}
/** Appts Attended (admins): of the people booked after a call, how many came, by who booked them and where they applied. */
function showupCard(s) {
  if (!s || !(s.booked || (s.bySource && s.bySource.four.booked) || (s.ba && s.ba.booked))) return '';
  const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '–';
  // By where they applied (Angad, 12 Nov): booked, came and show-up for this week and the last 4 weeks; each column adds up to "All"
  const bs = s.bySource, now = !!bs && addDays(bs.to, 2) === weekEndingOf(S.me.today);
  const cells = (x, cls) => '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + x.booked + '</td><td>' + x.came + '</td><td><b>' + pct(x.came, x.booked) + '</b></td>';
  // A week with nobody counted yet (Monday before 10:30): the card stays, for the last 4 weeks by where they applied
  return '<div class="section-h"><b>📅 Show-up</b><span>' + (s.booked ? s.came + ' of ' + s.booked + ' came · ' + pct(s.came, s.booked) : 'nobody counted yet this week') + '</span></div>' +
    '<div class="card showup">' + (s.rows.length ? '<table class="sutab"><tr><th>Booked by</th><th>Booked</th><th>Came</th><th>Show-up</th></tr>' +
      s.rows.map(r => '<tr><td>' + h(r.name) + '</td><td>' + r.booked + '</td><td>' + r.came + '</td><td><b>' + pct(r.came, r.booked) + '</b></td></tr>').join('') + '</table>' : '') +
    '<div class="label muted" style="margin:' + (s.rows.length ? '14px' : '0') + ' 0 2px">Where they applied</div>' +
      (bs ? '<table class="sutab susrc"><tr class="grp"><th></th><th colspan="3">' + (now ? 'This week' : 'That week') + '</th><th colspan="3">' + (now ? 'Last 4 weeks' : '4 weeks to it') + '</th></tr>' +
          '<tr><th>Source</th><th>Booked</th><th>Came</th><th>%</th><th class="g2">Booked</th><th>Came</th><th>%</th></tr>' +
          bs.rows.map(r => '<tr><td>' + h(r.source) + '</td>' + cells(r.week, '') + cells(r.four, 'g2') + '</tr>').join('') +
          '<tr class="tot"><td>All</td>' + cells(s, '') + cells(bs.four, 'g2') + '</tr></table>'
        // a phone's older copy of the week (before 12 Nov): the week only
        : s.sources.map(x => '<div class="su-src"><div class="su-l"><span><b>' + h(x.source) + '</b> · ' + x.booked + ' booked → ' + x.came + ' came</span><b>' + pct(x.came, x.booked) + '</b></div>' +
          '<div class="bar"><i style="width:' + (x.booked ? Math.round(x.came / x.booked * 100) : 0) + '%"></i></div></div>').join('')) +
      // The BAs' own bookings (17 Dec), by BA: their own table, never in the office's numbers above
      (s.ba && s.ba.booked ? '<div class="label muted" style="margin:14px 0 2px">👥 BAs\' own bookings · ' + s.ba.came + ' of ' + s.ba.booked + ' came · ' + pct(s.ba.came, s.ba.booked) + '</div>' +
        '<table class="sutab suba"><tr><th>BA</th><th>Booked</th><th>Came</th><th>Show-up</th></tr>' +
        s.ba.rows.map(r => '<tr><td>' + h(r.name) + '</td><td>' + r.booked + '</td><td>' + r.came + '</td><td><b>' + pct(r.came, r.booked) + '</b></td></tr>').join('') + '</table>' : '') + '</div>' +
    '<p class="hint">Booked from the app after a call, or in Hyrre (Megan Hyrre, or by hand there), Mon–Fri. Today\'s count once ' + h(bookCfg().missed) + ' has passed. Cancelled bookings are left out.' +
      (s.ba && s.ba.booked ? ' The BAs\' own bookings are in their own table, not in the numbers above it.' : '') +
      (bs ? ' Where they applied: most came first; the 4 weeks are ' + h(fmt(bs.from)) + ' to ' + h(fmt(bs.to)) + ', this week and the three before it.' : '') + '</p>';
}

// ───── New starter onboarding (admins only): their details to copy into Databyte, and the welcome email with the FieldIQ link.
//       Databyte is done by hand, in Databyte; the welcome email can go any time (Angad, 27 Oct: no buttons, no lock). ─────
/** The server's rule: booked by a booker → Personal; booked by the office (Jess, Rubal) or nobody → Office. */
function recruitSource(c) { return c.recruit_source || 'Office Recruitment'; }
const FIELDIQ_URL = 'https://www.tfo.group/fieldiqdownload';  // same as ONBOARD.FIELDIQ_URL in Code.gs: the first download goes through TFO's page
/** After the email: a WhatsApp nudge so they find it (spam / Promotions) and reply GOT IT. The FieldIQ link is in it too: the one
 *  thing they must do before Day 1 never depends on the email getting through (Angad, 20 Oct: "it lands in the spam"). */
function msgWelcomeHeadsUp(c, fr) {
  const co = brandCo(c);
  return 'Hi ' + c.first_name + ' 👋 It\'s ' + S.me.user.name.split(' ')[0] + ' from ' + brandOf(c) + '.\n\n' +
    'I\'ve just emailed your starter pack to ' + c.email + ' 📧\n' +
    '📲 *FieldIQ, before Day 1:*\n' +
    '1. Tap the link in the email from *DataByte* (check Junk) to activate your account\n' +
    '2. Get FieldIQ through TFO\'s page (iPhone: use the link on that page, the App Store search won\'t find it): ' + FIELDIQ_URL + '\n' +
    '3. Sign in with that same email and your DataByte password\n' +
    // The one FieldIQ error starters hit (Angad, 29 Oct: Arifah): what it means and the fix, so they sort it themselves
    '⚠️ FieldIQ says *"Your account isn\'t activated yet"*? You haven\'t tapped the link in DataByte\'s email yet. Can\'t find that email, or forgotten your password? Reply here and we\'ll sort it.\n' + (co === 'LINK' ? '📝 Your Pre-Coaching Module\n' : '') +
    '📘 Your ' + (co === 'JUSS' ? 'JUSS' : 'Link Org') + ' Playbook\n🗓️ Your Week 1 plan\n\n' +
    'It\'s from ' + (fr ? fr.email : 'us') + '. Can\'t see it? Check *Spam* or *Promotions* and tap *Not spam*, so nothing else goes missing.\n\n' +
    'Please reply *GOT IT* once you have it ✅';
}
/** Who the welcome email comes from (same rule as the server): you if you're on the recruitment team, else the company's. */
function welcomeFrom(c) {
  const W = S.me.welcomeFrom || {}, T = S.me.thanksTeam || {}, mine = Object.keys(T).filter(k => T[k].id === S.me.user.id)[0];
  if (W.mine) return W.mine;
  return W[mine || brandCo(c)] || null;
}
/** Exactly what Databyte should get: the stored value, no invisible characters, no stray spaces (Angad, 5 Nov: the Copy button's
 *  "07555 083217" with a space broke FieldIQ activation after Databyte; highlighting the stored "07555083217" worked). */
function dbValue(v) { return String(v == null ? '' : v).replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, '').replace(/\u00A0/g, ' ').replace(/\s+/g, ' ').trim(); }
function copyText(v, label) {
  const done = () => toast('📋 Copied ' + label);
  const fallback = () => {
    const t = document.createElement('textarea'); t.value = v; t.setAttribute('readonly', ''); t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    try { document.execCommand('copy'); done(); } catch (e) { toast(v); }
    t.remove();
  };
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(v).then(done, fallback); else fallback();
}
function onboardCard(c) {
  const parts = String(c.full_name).trim().split(/\s+/), first = parts[0], last = parts.slice(1).join(' ');
  // What's shown is what's copied, character for character (dbValue): the phone as stored, 07… with no space
  const row = (k, v) => { v = dbValue(v); return '<div class="cprow"><span>' + h(k) + '</span><b>' + h(v || '—') + '</b>' + (v ? '<button type="button" class="btn ghost sm" data-copy="' + h(v) + '" data-label="' + h(k.toLowerCase()) + '">Copy</button>' : '') + '</div>'; };
  const sent = !!c.onboard_email_at, brand = brandCo(c) === 'JUSS' ? 'JUSS Marketing' : 'Link Marketing';
  const src = recruitSource(c), fr = welcomeFrom(c);
  const by = (who, at) => h(String(who || '').split(' ')[0]) + ' ' + h(fmtTs(at));
  return '<div class="card onb" id="onb"><div class="onb-h"><b>🚀 Onboard ' + h(first) + '</b>' +
      (sent ? '<span class="pill green">✅ Onboarded</span>' : '<span class="pill">admins only</span>') + '</div>' +
    '<div class="onb-step"><div class="onb-t"><b>1 · Their details for Databyte</b></div>' +
      '<p class="small muted">Search Databyte for their name first: some starters already have a record, and a second one sits unactivated (5 Nov). Not there? Add them and copy each box across:</p>' +
      '<div class="cplist">' + row('First name', first) + row('Last name', last) + row('Email', String(c.email || '').toLowerCase()) + row('Phone number', c.mobile) + row('Recruitment source', src) + '</div>' +
      '<p class="small muted" style="margin:8px 0 0">' + (c.booker_name ? 'Booked by <b>' + h(c.booker_name) + '</b> ' + (src === 'Personal Recruitment' ? '(a booker)' : '(the office)') : 'No booker') + ' → ' + h(src) + '</p></div>' +
    // The step that got lost (found 5 Nov): adding someone on Databyte sends nothing; Databyte's own welcome email activates the login FieldIQ uses
    '<div class="onb-step"><div class="onb-t"><b>2 · Send Databyte\'s welcome email</b></div>' +
      '<p class="small muted">On Databyte: <b>On-Boarding</b> → tap ' + h(first) + '\'s row → <b>⋮</b> in the panel that opens → <b>Send Welcome Email</b>. Adding them doesn\'t send it, and its link is what activates the login FieldIQ uses. Until they\'ve tapped it, FieldIQ says "Your account isn\'t activated yet".</p></div>' +
    '<div class="onb-step' + (sent ? ' done' : '') + '"><div class="onb-t"><b>3 · Send our welcome email</b>' + (sent ? '<span class="pill green">✓ Sent ' + by(c.onboard_email_by, c.onboard_email_at) + '</span>' : '') + '</div>' +
      '<p class="small muted">"' + brand + ' - Your Brand Ambassador Journey Begins!" with the FieldIQ steps and their Playbook, to <b>' + h(c.email) + '</b>.</p>' +
      (fr ? '<p class="small obfrom">📤 From <b>' + h(fr.name || fr.email) + '</b> · ' + h(fr.email) + (fr.ready ? '' : ' <span class="pill amber">not set up yet</span>') + '</p>' : '') +
      (sent && c.mobile ? '<a class="btn ' + (c.no_whatsapp ? 'sms' : 'wa') + ' block" id="obwa" target="_blank" rel="noopener" href="' + h(msgUrl(c, msgWelcomeHeadsUp(c, fr))) + '">' +
        (c.no_whatsapp ? '📱' : '💬') + ' Heads-up: "check your email, reply GOT IT"</a>' : '') +
      '<button type="button" class="btn block' + (sent ? ' ghost' : '') + '" id="obsend"' + (sent ? ' style="margin-top:8px"' : '') + '>' + (sent ? '📧 Send it again' : '📧 Preview &amp; send welcome email') + '</button></div></div>';
}
function bindOnboard(c) {
  const box = document.getElementById('onb'); if (!box) return;
  box.querySelectorAll('[data-copy]').forEach(b => { b.onclick = () => copyText(b.dataset.copy, b.dataset.label); });
  const send = box.querySelector('#obsend'); if (send) send.onclick = () => onboardSheet(c);
}
/** See exactly what goes out and who it's from (Jess's or Rubal's address), then send it. */
function onboardSheet(c) {
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Welcome email"><div class="grab"></div>' +
    '<div class="sheet-h"><div><div class="label muted">To ' + h(c.email) + '</div><div class="display">Welcome email 📧</div></div></div>' +
    '<div id="obbody"><p class="hint">Loading the email…</p></div><div id="oberr"></div>' +
    '<button class="btn block" id="obgo" disabled style="margin-top:12px">📧 Send to ' + h(c.first_name) + '</button>' +
    '<button class="btn ghost block" id="obcancel" style="margin-top:8px">Cancel</button></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#obcancel').onclick = () => closeSheet();
  call('onboardPreview', { id: c.id, co: brandCo(c) }).then(m => {
    back.querySelector('#obbody').innerHTML = '<div class="small muted" id="obfrom">From ' + h(m.from) + '</div><div class="small" style="margin-bottom:6px"><b id="obsubj">' + h(m.subject) + '</b></div><iframe class="obframe" sandbox="" title="Email preview"></iframe>';
    back.querySelector('.obframe').srcdoc = m.html;
    const fr = welcomeFrom(c); if (fr) fr.ready = !m.notReady;  // keep the card's "not set up yet" in step with the server
    if (m.notReady) showErr(back.querySelector('#oberr'), m.notReady); else back.querySelector('#obgo').disabled = false;
  }).catch(e => showErr(back.querySelector('#oberr'), /Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) first.' : e.message));
  back.querySelector('#obgo').onclick = ev => {
    const b = ev.currentTarget; busy(b, true, 'Sending…');
    call('onboardSend', { id: c.id, co: brandCo(c) }).then(nc => { Object.assign(c, nc); upsert(nc); closeSheet(); renderCandidate(c, true); toast('📧 Sent. Now tap the heads-up so ' + c.first_name + ' finds it'); })
      .catch(e => { busy(b, false); showErr(back.querySelector('#oberr'), e.message); });
  };
}

// ───── Day 1 sign-in sheet as a PDF (A4). Built by hand: no library to load, works offline. ─────
function pdfStr(s) {
  return String(s == null ? '' : s).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/[\\()]/g, '\\$&');
}
/** "New Starts List 19.10.2026": the Day 1 list's title and file name, for the week it's for (Angad, 18 Oct). */
function newStartsName(date) { return 'New Starts List ' + date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4); }
/** "Monday 19 October 2026", or "Monday 19 & Tuesday 20 October 2026" when some start on the Tuesday. */
function d1Days(dates) {
  const d = dates.map(D), last = d[d.length - 1], sameMonth = d.every(x => x.getUTCMonth() === last.getUTCMonth());
  return (sameMonth ? d.map(x => DAYS_LONG[x.getUTCDay()] + ' ' + x.getUTCDate()).join(' & ') + ' ' + MONTHS_LONG[last.getUTCMonth()]
    : dates.map(fmtLong).join(' & ')) + ' ' + last.getUTCFullYear();
}
/** The week's New Starts List: everyone starting that week (Monday and Tuesday), each with their start day and date. */
function day1Pdf(mon, list, opts) {
  opts = opts || {};
  const W = 595.28, H = 841.89, M = 36, RH = 24, PER = 24;
  const cols = [['#', 16], ['Name', 96], ['Co', 28], ['Camp', 28], ['Mobile', 58], ['Starts', 48], ['Booked by', 66], ['Closed by', 66], ['Confirmed', 50], ['Arrived', 40], ['Notes', 27]];
  /** "Abdullahi A.": Booked by and Closed by side by side on A4 */
  const who = n => { const w = String(n || '').trim().split(/\s+/); return w[0] ? w[0] + (w[1] ? ' ' + w[1][0] + '.' : '') : '-'; };
  // Same order and ticks as the Day 1 tab (d1Order): each booker's together, arrived rows light green, their no-shows last
  const rows = list, live = rows.filter(c => c.day1_status !== 'dropped'), drop = rows.length - live.length;  // dropped out: listed, not expected
  const conf = live.filter(c => c.academy_confirmed_at).length, nJuss = live.filter(c => c.company === 'JUSS').length;
  const arr = rows.filter(c => c.day1_status === 'arrived').length, ns = rows.filter(c => c.day1_status === 'no_show').length, ticked = arr + ns > 0;
  const dates = rows.map(c => c.academy_date).filter((x, i, a) => a.indexOf(x) === i).sort();
  const perDay = dates.length > 1 ? ' (' + dates.map(x => fmt(x) + ': ' + live.filter(c => c.academy_date === x).length).join(' · ') + ')' : '';
  const fit = (s, w, size) => { s = String(s || ''); const max = Math.floor(w / (size * 0.55)); return s.length <= max ? s : s.slice(0, Math.max(1, max - 2)) + '...'; };
  // From the morning after the day (the day itself prints the sign-in sheet), the list comes out marked up the way the team used to do it by hand for Angad (27 Oct):
  // starters in their campaign's colour (Angad, 27 Oct: HF in HelloFresh green, FR in the NDCS purple), everyone who didn't start (or didn't continue) struck through,
  // and the results under the table
  const done = rows.length && dates.every(x => x < S.me.today), res = done ? d1ResultsLines(d1Results(rows)) : null;
  const pages = [];
  for (let p = 0; p === 0 || p * PER < rows.length; p++) pages.push(rows.slice(p * PER, (p + 1) * PER));
  const streams = pages.map((chunk, p) => {
    const o = [];
    const txt = (x, y, s, size, bold, grey, col) => o.push((col || (grey ? '0.42 0.42 0.47' : '0.13 0.13 0.17')) + ' rg BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x.toFixed(2) + ' ' + y.toFixed(2) + ' Td (' + pdfStr(s) + ') Tj ET');
    o.push('0.95 0.42 0.11 rg 0 ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f', '0.05 0.6 0.6 rg ' + (W / 2).toFixed(2) + ' ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f');
    txt(M, H - 50, newStartsName(mon), 20, true);
    txt(M, H - 68, 'BA Academy Day 1 · ' + d1Days(dates.length ? dates : [mon]) + ' · 1:30pm · ' + (S.me.address || 'Automotive House, Grays Place, Slough SL2 5AF'), 10);
    txt(M, H - 84, live.length + ' expected' + perDay + ' · JUSS ' + nJuss + ' · LINK ' + (live.length - nJuss) + ' · ' + conf + ' confirmed · ' + (live.length - conf) + ' not confirmed' + (ticked ? ' · ' + arr + ' arrived · ' + ns + ' no-show' : '') + (drop ? ' · ' + drop + ' dropped out' : '') + (opts.camp ? ' · ' + opts.camp + ' only' : ''), 8.5, false, true);
    txt(M, H - 96, 'JUSS Marketing & LINK Marketing  |  printed ' + fmt(S.me.today) + ' ' + londonNow().slice(11) + ' by ' + S.me.user.name, 8.5, false, true);
    const top = H - 110;
    o.push('0.94 0.93 0.91 rg ' + M + ' ' + (top - 20).toFixed(2) + ' 523 20 re f');
    let x = M; cols.forEach(c => { txt(x + 4, top - 14, c[0], 8, true); x += c[1]; });
    chunk.forEach((c, i) => {
      const t = top - 20 - i * RH, b = t - RH, y = t - 15;
      const at = k => { let v = M; for (let j = 0; j < k; j++) v += cols[j][1]; return v + 4; };
      const left = c.day1_status === 'arrived' && c.day1_left_at;
      if (done && c.day1_status === 'arrived') o.push(({ HF: '0.89 0.94 0.79', TMM: '0.85 0.93 0.98' }[campaignOf(c)] || '0.89 0.81 0.89') + ' rg ' + M + ' ' + b.toFixed(2) + ' 523 ' + RH + ' re f');  // HF HelloFresh green, FR NDCS purple
      else if (c.day1_status === 'arrived') o.push('0.88 0.96 0.9 rg ' + M + ' ' + b.toFixed(2) + ' 523 ' + RH + ' re f');  // light green, like the app
      else if (c.day1_status === 'dropped') o.push('0.94 0.94 0.94 rg ' + M + ' ' + b.toFixed(2) + ' 523 ' + RH + ' re f');  // light grey: dropped out
      const prev = rows[p * PER + i - 1];  // JUSS on top, LINK below: a dark line where LINK starts
      if (opts.line !== false && i && prev.company === 'JUSS' && c.company !== 'JUSS') o.push('0.2 0.2 0.25 RG 1.5 w ' + M + ' ' + t.toFixed(2) + ' m ' + (M + 523) + ' ' + t.toFixed(2) + ' l S');
      else if (opts.line !== false && i && d1Grp(prev) !== d1Grp(c)) o.push('0.45 0.45 0.5 RG 0.9 w ' + M + ' ' + t.toFixed(2) + ' m ' + (M + 523) + ' ' + t.toFixed(2) + ' l S');  // the next booker's
      txt(at(0), y, String(p * PER + i + 1), 9, false, true);
      txt(at(1), y, fit(c.full_name, cols[1][1] - 8, 10), 10, true);
      txt(at(2), y, c.company || '', 9);
      txt(at(3), y, campaignOf(c), 9, true);
      txt(at(4), y, c.mobile || '', 8.5);
      txt(at(5), y, fmt(c.academy_date), 8, D(c.academy_date).getUTCDay() !== 1);  // a Tuesday start in bold: it's the exception
      txt(at(6), y, fit(who(c.booker_name), cols[6][1] - 8, 8.5), 8.5);
      txt(at(7), y, fit(who(closedBy(c)), cols[7][1] - 8, 8.5), 8.5);
      txt(at(8), y, c.academy_confirmed_at ? 'Yes' : 'No', 9, !c.academy_confirmed_at);
      // Arrived: what was ticked in the app, or an empty box to tick by hand
      if (left) txt(at(9), y, 'Left', 9, true, false, '0.8 0.15 0.15');
      else if (c.day1_status === 'arrived') txt(at(9), y, 'Yes', 9, true, false, '0.08 0.5 0.25');
      else if (c.day1_status === 'no_show') txt(at(9), y, 'No-show', 8.5, true, false, '0.8 0.15 0.15');
      else if (c.day1_status === 'dropped') txt(at(9), y, 'Dropped', 8.5, true, false, '0.8 0.15 0.15');
      else if (done) txt(at(9), y, 'No', 9, true, false, '0.8 0.15 0.15');
      else o.push('0.2 0.2 0.25 RG 0.8 w ' + (at(9) + 12).toFixed(2) + ' ' + (b + 6.5).toFixed(2) + ' 11 11 re S');
      if (done && (c.day1_status !== 'arrived' || left)) o.push('0.25 0.25 0.3 RG 0.9 w ' + (M + 20) + ' ' + (b + RH / 2).toFixed(2) + ' m ' + (M + 496) + ' ' + (b + RH / 2).toFixed(2) + ' l S');  // struck through
      o.push('0.85 0.84 0.82 RG 0.5 w ' + M + ' ' + b.toFixed(2) + ' m ' + (M + 523) + ' ' + b.toFixed(2) + ' l S');
    });
    if (!chunk.length) txt(M + 4, top - 38, 'Nobody booked for this week.', 10, false, true);
    if (p === pages.length - 1) {
      const y = top - 20 - Math.max(chunk.length, 1) * RH - 34;
      if (done) {
        txt(M, y, res[0] + '  ·  ' + res[1], 11, true);
        txt(M, y - 16, 'By booker: ' + res[2], 9.5);
        if (res[3]) txt(M, y - 30, res[3], 9.5, false, true);
      } else txt(M, y, (ticked ? 'Arrived: ' + arr + ' of ' + live.length + (ns ? '  ·  No-show: ' + ns : '') : 'Arrived: ______ of ' + live.length) + '          Checked by: ___________________________', 10);
    }
    txt(M, 24, 'Personal data: keep this sheet safe and shred it after Day 1.', 8, false, true);
    txt(W - M - 52, 24, 'Page ' + (p + 1) + ' of ' + pages.length, 8, false, true);
    return o.join('\n');
  });
  return pdfFile(streams, newStartsName(mon));
}
/** The PDF file around A4 pages of drawing commands (Helvetica F1, Helvetica-Bold F2). title: what PDF viewers show. */
function pdfFile(streams, title) {
  const W = 595.28, H = 841.89;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'], kids = [];
  streams.forEach(st => {
    kids.push(objs.length + 1);
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + (objs.length + 2) + ' 0 R >>');
    objs.push('<< /Length ' + st.length + ' >>\nstream\n' + st + '\nendstream');
  });
  objs[1] = '<< /Type /Pages /Kids [' + kids.map(k => k + ' 0 R').join(' ') + '] /Count ' + kids.length + ' >>';
  objs.push('<< /Title (' + pdfStr(title) + ') /Author (' + pdfStr(S.me.user.name) + ') >>');
  let out = '%PDF-1.4\n', offs = [];
  objs.forEach((ob, i) => { offs.push(out.length); out += (i + 1) + ' 0 obj\n' + ob + '\nendobj\n'; });
  const xref = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + offs.map(n => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
    'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R /Info ' + objs.length + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 255;
  bytes.pages = streams;  // the drawing commands, page by page: savePdf shows them as a preview first
  return bytes;
}
/** One page of our own PDF drawing commands (the handful pdfFile pages use: colours, lines, boxes, Helvetica text) drawn
 *  on a canvas, for the preview before sharing (Angad, 20 Oct: the phone's Share sheet only shows a file icon). */
function drawPdfPage(cv, stream) {
  const W = 595.28, H = 841.89, k = cv.width / W, g = cv.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
  const toks = stream.match(/\((?:\\.|[^\\)])*\)|[^\s()]+/g) || [];
  const rgb = a => 'rgb(' + a.map(v => Math.round(Number(v) * 255)).join(',') + ')';
  let st = [], path = [], font = 'F1', size = 10, tx = 0, ty = 0;
  const run = draw => { g.beginPath(); path.forEach(p => { if (p[0] === 're') g.rect(p[1] * k, (H - p[2] - p[4]) * k, p[3] * k, p[4] * k); else if (p[0] === 'm') g.moveTo(p[1] * k, (H - p[2]) * k); else g.lineTo(p[1] * k, (H - p[2]) * k); }); draw(); path = []; };
  toks.forEach(t => {
    switch (t) {
      case 'rg': g.fillStyle = rgb(st.slice(-3)); break;
      case 'RG': g.strokeStyle = rgb(st.slice(-3)); break;
      case 'w': g.lineWidth = Math.max(0.5, Number(st[st.length - 1]) * k); break;
      case 're': path.push(['re'].concat(st.slice(-4).map(Number))); break;
      case 'm': case 'l': path.push([t].concat(st.slice(-2).map(Number))); break;
      case 'f': run(() => g.fill()); break;
      case 'S': run(() => g.stroke()); break;
      case 'Tf': font = String(st[st.length - 2]); size = Number(st[st.length - 1]); break;
      case 'Td': tx = Number(st[st.length - 2]); ty = Number(st[st.length - 1]); break;
      case 'Tj':
        g.font = (font === '/F2' ? 'bold ' : '') + (size * k) + 'px Helvetica, Arial, sans-serif';
        g.fillText(String(st[st.length - 1]).slice(1, -1).replace(/\\(.)/g, '$1'), tx * k, (H - ty) * k);
        break;
      case 'BT': case 'ET': break;
      default: st.push(t); return;
    }
    st = [];
  });
}

// ───── The week's appointments as a PDF (All tab, admins): everyone who checked in, day by day, with their evaluation
// and outcome, and a summary on top (Angad, 19 Oct) ─────
/** "Appointments w-e 25.10.2026": the title and file name, for the week ending that Sunday. */
function weekPdfName(we) { return 'Appointments w-e ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(0, 4); }
/** booked / follow / no / none / nq / walk: which summary box someone counts in. */
function outcomeKind(c) {
  if (c.non_qual) return 'nq';
  if (c.rag === 'W') return 'walk';
  if (c.admin_status === 'rejected') return 'no';
  if (c.outcome === 'Academy booked') return 'booked';
  if (wantsCb(c.outcome) || c.outcome === 'No answer') return 'follow';
  if (c.outcome) return 'no';
  return 'none';
}
function outcomeText(c) {
  const late = c.outcome_late ? ' (late)' : '';
  if (c.non_qual) return 'Non-qualifier: ' + (/^Not eligible/.test(c.non_qual) ? 'not eligible to work' : /^Visa expired/.test(c.non_qual) ? 'visa expired' : c.non_qual.toLowerCase());
  if (c.rag === 'W') return 'Walk out: do not book' + (c.outcome ? ' (' + c.outcome + ')' : '');
  if (c.admin_status === 'rejected') return 'Academy booking rejected by admin';
  if (c.outcome === 'Academy booked') return 'Academy booked: ' + fmt(c.academy_date) + (c.admin_status === 'pending' ? ', awaiting admin' : c.academy_confirmed_at ? ', confirmed' : '') + late;
  if (wantsCb(c.outcome) && c.callback_at) return (c.outcome === 'Call back' ? 'Busy: call back ' : 'Thinking it over: call back ') + fmtTs(c.callback_at) + late;
  if (c.outcome) return c.outcome + late;
  return c.eval_at ? 'No outcome yet' : 'No outcome yet (no evaluation)';
}
/** Helvetica's letter widths (1/1000 of the font size), space to ~: so text is cut to fit its column exactly. */
const HELV_W = '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'.split(',').map(Number);
function pdfTextW(s, size, bold) {
  let w = 0;
  for (const ch of pdfStr(s).replace(/\\(.)/g, '$1')) { const k = ch.charCodeAt(0) - 32; w += k >= 0 && k < 95 ? HELV_W[k] : 556; }
  return w * size / 1000 * (bold ? 1.07 : 1);  // Helvetica-Bold runs ~7% wider
}
/** s in lines no wider than w points (a word too long for a line is cut). */
function pdfWrap(s, w, size, bold) {
  const fits = t => pdfTextW(t, size, bold) <= w, lines = [];
  let line = '';
  String(s == null ? '' : s).replace(/\s+/g, ' ').trim().split(' ').forEach(word => {
    if (line && fits(line + ' ' + word)) { line += ' ' + word; return; }
    if (line) lines.push(line);
    line = word;
    while (!fits(line)) { let n = line.length - 1; while (n > 1 && !fits(line.slice(0, n))) n--; lines.push(line.slice(0, n)); line = line.slice(n); }
  });
  if (line) lines.push(line);
  return lines;
}
/** s, shortened with "..." if it's wider than w points. */
function pdfFit(s, w, size, bold) {
  s = String(s == null ? '' : s);
  if (pdfTextW(s, size, bold) <= w) return s;
  while (s.length > 1 && pdfTextW(s + '...', size, bold) > w) s = s.slice(0, -1);
  return s.trim() + '...';
}
function weekPdf(we, list) {
  const W = 595.28, H = 841.89, M = 36, RH = 19, BOTTOM = 48, TW = 523;
  const cols = [['#', 18], ['Time', 30], ['Name', 106], ['Co', 30], ['Mobile', 70], ['Booked by', 78], ['Eval', 28], ['Outcome', 163]];
  const colX = []; cols.reduce((x, c) => { colX.push(x + 4); return x + c[1]; }, M);
  const items = list.slice().sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const days = [6, 5, 4, 3, 2, 1, 0].map(n => addDays(we, -n)).filter(d => items.some(c => c.attended_date === d));
  const count = (l, k) => l.filter(c => outcomeKind(c) === k).length, evals = l => l.filter(c => c.eval_at).length;
  const fit = (s, i, size, bold) => pdfFit(s, cols[i][1] - 7, size, bold);
  /** Long names / outcomes: a smaller size first (down to min), "..." only if it still doesn't fit. */
  const shrink = (s, i, size, min, bold) => { let z = size; while (z > min && pdfTextW(s, z, bold) > cols[i][1] - 7) z -= 0.5; return [fit(s, i, z, bold), z]; };
  const INK = { grey: '0.42 0.42 0.47', green: '0.05 0.5 0.3', amber: '0.75 0.38 0.02', red: '0.75 0.15 0.15' };
  const pages = [];
  let o, y;
  const txt = (x, yy, s, size, bold, ink) => o.push((INK[ink] || '0.13 0.13 0.17') + ' rg BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x.toFixed(2) + ' ' + yy.toFixed(2) + ' Td (' + pdfStr(s) + ') Tj ET');
  const newPage = () => {
    o = []; pages.push(o);
    o.push('0.95 0.42 0.11 rg 0 ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f', '0.05 0.6 0.6 rg ' + (W / 2).toFixed(2) + ' ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f');
    y = H - 34;
  };
  const room = need => { if (y - need >= BOTTOM) return false; newPage(); return true; };
  const colHead = () => {
    o.push('0.94 0.93 0.91 rg ' + M + ' ' + (y - 17).toFixed(2) + ' ' + TW + ' 17 re f');
    cols.forEach((c, i) => txt(colX[i], y - 12, c[0], 8, true));
    y -= 17;
  };
  const dayHead = (d, dl, cont) => {
    y -= 10;
    txt(M, y - 12, fmtLong(d) + (cont ? ' (continued)' : ''), 12, true);
    if (!cont) txt(M + 190, y - 12, dl.length + ' checked in  ·  ' + evals(dl) + ' evaluated  ·  ' + count(dl, 'booked') + ' Academy booked  ·  ' + count(dl, 'none') + ' no outcome yet' +
      (count(dl, 'walk') ? '  ·  ' + count(dl, 'walk') + ' walk out' : ''), 8.5, false, 'grey');
    y -= 20;
  };
  const row = (c, i) => {
    const yy = y - 13, k = outcomeKind(c), ev = c.eval_at ? 'Yes' : c.non_qual || c.rag === 'W' ? '-' : 'No';
    // A walk out or a non-qualifier: the whole row in light red, so it's clear nobody books them (Angad, 20 Oct)
    if (k === 'walk' || k === 'nq') o.push('0.99 0.88 0.88 rg ' + M + ' ' + (y - RH).toFixed(2) + ' ' + TW + ' ' + RH + ' re f');
    txt(colX[0], yy, String(i + 1), 8, false, 'grey');
    txt(colX[1], yy, String(c.created_at || '').slice(11, 16), 8.5);
    const nm = shrink(c.full_name, 2, 9, 7, true), oc = shrink(outcomeText(c), 7, 8, 6.5);
    txt(colX[2], yy, nm[0], nm[1], true);
    txt(colX[3], yy, c.company || '', 8.5);
    txt(colX[4], yy, fit(c.mobile, 4, 8.5), 8.5);
    txt(colX[5], yy, fit(c.booker_name || (c.booker_typed ? c.booker_typed + '?' : '-'), 5, 8.5), 8.5);
    txt(colX[6], yy, ev, 8.5, ev === 'No', ev === 'No' ? 'amber' : '');
    txt(colX[7], yy, oc[0], oc[1], k === 'walk' || k === 'nq', { booked: 'green', none: 'amber', nq: 'red', walk: 'red' }[k] || '');
    o.push('0.85 0.84 0.82 RG 0.5 w ' + M + ' ' + (y - RH).toFixed(2) + ' m ' + (M + TW) + ' ' + (y - RH).toFixed(2) + ' l S');
    y -= RH;
  };

  newPage();
  txt(M, H - 50, 'Appointments · week ending ' + fmtLong(we) + ' ' + we.slice(0, 4), 18, true);
  txt(M, H - 67, 'Everyone who checked in (Mon-Sun) with their evaluation and call outcome  |  LINK Marketing & JUSS Marketing', 9.5);
  txt(M, H - 82, 'Printed ' + fmt(S.me.today) + ' ' + londonNow().slice(11) + ' by ' + S.me.user.name + '. Outcomes as logged in the app at that moment.', 8.5, false, 'grey');
  y = H - 94;
  // Summary: six boxes, then the rest on one line
  const boxes = [[items.length, 'Checked in'], [evals(items), 'Evaluated'], [count(items, 'booked'), 'Academy booked', 'green'],
    [count(items, 'follow'), 'Call back, thinking\nor no answer'], [count(items, 'no'), 'Declined or\nnot suitable'], [count(items, 'none'), 'No outcome yet', count(items, 'none') ? 'amber' : '']];
  const bw = (TW - 5 * 6) / 6;
  boxes.forEach((b, i) => {
    const x = M + i * (bw + 6);
    o.push('0.97 0.96 0.94 rg ' + x.toFixed(2) + ' ' + (y - 52).toFixed(2) + ' ' + bw.toFixed(2) + ' 52 re f');
    txt(x + 7, y - 23, String(b[0]), 17, true, b[2]);
    b[1].split('\n').forEach((l, j) => txt(x + 7, y - 36 - j * 9, pdfFit(l, bw - 12, 7.5), 7.5, false, 'grey'));
  });
  y -= 66;
  const late = items.filter(c => c.outcome_late).length, co = k => items.filter(c => c.company === k).length;
  txt(M, y, 'Late outcomes ' + late + '  ·  Non-qualifiers ' + count(items, 'nq') + '  ·  Walk outs ' + items.filter(c => c.rag === 'W').length + '  ·  LINK ' + co('LINK') + '  ·  JUSS ' + co('JUSS') +
    (days.length ? '  ·  Checked in ' + days.map(d => DAYS[D(d).getUTCDay()] + ' ' + items.filter(c => c.attended_date === d).length).join(', ') : ''), 8.5, false, 'grey');
  y -= 8;
  if (!items.length) { y -= 24; txt(M, y, 'Nobody checked in this week.', 11, false, 'grey'); }
  days.forEach(d => {
    const dl = items.filter(c => c.attended_date === d);
    room(30 + 17 + RH);
    dayHead(d, dl, false); colHead();
    dl.forEach((c, i) => { if (room(RH)) { dayHead(d, dl, true); colHead(); } row(c, i); });
  });
  const streams = pages.map((p, i) => {
    o = p;
    txt(M, 24, 'Personal data: keep it safe, share it only inside LINK / JUSS, and delete it when you\'re done.', 8, false, 'grey');
    txt(W - M - 52, 24, 'Page ' + (i + 1) + ' of ' + pages.length, 8, false, 'grey');
    return p.join('\n');
  });
  return pdfFile(streams, weekPdfName(we));
}

// ───── A week as a PDF in the Appointments PDF's look, for Book Appts and Chase (Angad, 23 Oct: "the exact same way" as
// the All tab's): title, summary boxes, a line of totals, then a table per group (a day, a booker), rows coloured by how
// they stand. ─────
/** o: { name (title + file name), heading, sub, boxes [[n, label, ink]], line, cols [[head, width]] ('#' first, 523 in all),
 *  groups [{ head, note, rows [{ cells [text or [text, ink, bold]], fill: green / red / amber, note }] }], empty }
 *  A row's note is printed in full under it, across the table (Angad, 27 Oct: "I want to see all the notes").
 *  A row's mark highlights its name: 'hf' = HelloFresh green (an A on availability). */
function listPdf(o) {
  const W = 595.28, H = 841.89, M = 36, RH = 19, BOTTOM = 48, TW = 523, cols = o.cols;
  const colX = []; cols.reduce((x, c) => { colX.push(x + 4); return x + c[1]; }, M);
  const INK = { grey: '0.42 0.42 0.47', green: '0.05 0.5 0.3', amber: '0.75 0.38 0.02', red: '0.75 0.15 0.15' };
  const FILL = { green: '0.88 0.96 0.9', red: '0.99 0.88 0.88', amber: '1 0.95 0.86' }, MARK = { hf: '0.5 0.66 0.18' };  // #7FA82E, the app's HelloFresh green
  const shrink = (s, i, size, min, bold) => { let z = size; while (z > min && pdfTextW(s, z, bold) > cols[i][1] - 7) z -= 0.5; return [pdfFit(s, cols[i][1] - 7, z, bold), z]; };
  const pages = [];
  let out, y;
  const txt = (x, yy, s, size, bold, ink) => out.push((INK[ink] || '0.13 0.13 0.17') + ' rg BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x.toFixed(2) + ' ' + yy.toFixed(2) + ' Td (' + pdfStr(s) + ') Tj ET');
  const newPage = () => {
    out = []; pages.push(out);
    out.push('0.95 0.42 0.11 rg 0 ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f', '0.05 0.6 0.6 rg ' + (W / 2).toFixed(2) + ' ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f');
    y = H - 34;
  };
  const room = need => { if (y - need >= BOTTOM) return false; newPage(); return true; };
  const colHead = () => {
    out.push('0.94 0.93 0.91 rg ' + M + ' ' + (y - 17).toFixed(2) + ' ' + TW + ' 17 re f');
    cols.forEach((c, i) => txt(colX[i], y - 12, c[0], 8, true));
    y -= 17;
  };
  const groupHead = (g, cont) => {
    y -= 10;
    const head = g.head + (cont ? ' (continued)' : '');
    txt(M, y - 12, head, 12, true);
    if (!cont && g.note) { const x = M + pdfTextW(head, 12, true) + 14; txt(x, y - 12, pdfFit(g.note, M + TW - x, 8.5), 8.5, false, 'grey'); }
    y -= 20;
  };
  const noteLines = r => (r.note ? pdfWrap('Notes: ' + r.note, M + TW - colX[1] - 6, 8) : []);
  const rowH = r => RH + (r.note ? noteLines(r).length * 10.5 + 3 : 0);
  const row = (r, i) => {
    const yy = y - 13, rh = rowH(r);
    if (r.fill) out.push(FILL[r.fill] + ' rg ' + M + ' ' + (y - rh).toFixed(2) + ' ' + TW + ' ' + rh.toFixed(2) + ' re f');
    if (MARK[r.mark]) out.push(MARK[r.mark] + ' rg ' + (colX[1] - 4).toFixed(2) + ' ' + (y - RH).toFixed(2) + ' ' + cols[1][1] + ' ' + RH + ' re f');
    txt(colX[0], yy, String(i + 1), 8, false, 'grey');
    r.cells.forEach((c, j) => {
      const v = Array.isArray(c) ? c : [c], z = shrink(String(v[0] == null ? '' : v[0]), j + 1, j ? 8.5 : 9, 6.5, j === 0 || v[2]);
      txt(colX[j + 1], yy, z[0], z[1], j === 0 || v[2], v[1]);
    });
    noteLines(r).forEach((l, k) => txt(colX[1], yy - 12 - k * 10.5, l, 8, false, 'grey'));
    out.push('0.85 0.84 0.82 RG 0.5 w ' + M + ' ' + (y - rh).toFixed(2) + ' m ' + (M + TW) + ' ' + (y - rh).toFixed(2) + ' l S');
    y -= rh;
  };

  newPage();
  txt(M, H - 50, o.heading, 18, true);
  txt(M, H - 67, pdfFit(o.sub, TW, 9.5), 9.5);
  txt(M, H - 82, 'Printed ' + fmt(S.me.today) + ' ' + londonNow().slice(11) + ' by ' + S.me.user.name + '. As it stood in the app at that moment.', 8.5, false, 'grey');
  y = H - 94;
  const bw = (TW - (o.boxes.length - 1) * 6) / o.boxes.length;
  o.boxes.forEach((b, i) => {
    const x = M + i * (bw + 6);
    out.push('0.97 0.96 0.94 rg ' + x.toFixed(2) + ' ' + (y - 52).toFixed(2) + ' ' + bw.toFixed(2) + ' 52 re f');
    txt(x + 7, y - 23, String(b[0]), 17, true, b[2]);
    b[1].split('\n').forEach((l, j) => txt(x + 7, y - 36 - j * 9, pdfFit(l, bw - 12, 7.5), 7.5, false, 'grey'));
  });
  y -= 66;
  if (o.line) txt(M, y, pdfFit(o.line, TW, 8.5), 8.5, false, 'grey');
  y -= 8;
  const groups = o.groups.filter(g => g.rows.length);
  if (!groups.length) { y -= 24; txt(M, y, o.empty, 11, false, 'grey'); }
  groups.forEach(g => {
    room(30 + 17 + rowH(g.rows[0]));
    groupHead(g, false); colHead();
    g.rows.forEach((r, i) => { if (room(rowH(r))) { groupHead(g, true); colHead(); } row(r, i); });
  });
  const streams = pages.map((p, i) => {
    out = p;
    txt(M, 24, 'Personal data: keep it safe, share it only inside LINK / JUSS, and delete it when you\'re done.', 8, false, 'grey');
    txt(W - M - 52, 24, 'Page ' + (i + 1) + ' of ' + pages.length, 8, false, 'grey');
    return p.join('\n');
  });
  return pdfFile(streams, o.name);
}
/** "Name 3, Name 1": how many of l each key has, most first. */
function pdfTally(l, key) {
  const t = {}; l.forEach(x => { const k = key(x) || '-'; t[k] = (t[k] || 0) + 1; });
  return Object.keys(t).sort((a, b) => t[b] - t[a] || a.localeCompare(b)).map(k => k + ' ' + t[k]).join(', ');
}
/** "Booked Appointments w-e 01.11.2026": the Book Appts week as a PDF (title and file name). */
function bookPdfName(we) { return 'Booked Appointments w-e ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(0, 4); }
/** Everyone booked into a presentation that week, a table per day: confirmed or not, and who came. */
function bookPdf(we) {
  const mon = addDays(we, -6), l = bookShown().filter(b => b.slot_date >= mon && b.slot_date <= we), all = bookOrder(l), first = n => String(n || '').split(' ')[0];
  const conf = l.filter(bookOk).length, happened = all.came.length + all.missed.length;
  const confirmed = b => b.confirmed_at ? [b.confirmed_by === 'CONFIRM' ? 'Tapped CONFIRM' : 'Replied YES', 'green'] : bookHy(b) ? ['No (approved in Hyrre)', 'amber', true]
    : b.confirm_at ? ['No', 'amber', true] : ['Not sent', 'red', true];
  const came = b => b.status === 'came' ? ['Came ' + String(b.came_at || '').slice(11, 16), 'green', true] : b.status === 'no_show' ? ['Didn\'t come (rebooked)', 'red', true]
    : bookMissed(b) ? ['Didn\'t come', 'red', true] : [b.slot_date === S.me.today ? 'Expected today' : 'Expected', 'grey'];
  return listPdf({
    name: bookPdfName(we), heading: 'Booked appointments · week ending ' + fmtLong(we) + ' ' + we.slice(0, 4),
    sub: 'Everyone booked into a ' + fmt12(bookCfg().time) + ' presentation after their call (Mon-Fri), confirmed or not, and who came  |  ' + bookCfg().co + ' Marketing',
    boxes: [[l.length, 'Booked'], [conf, 'Confirmed', 'green'], [l.length - conf, 'Not confirmed', l.length > conf ? 'amber' : ''], [all.came.length, 'Came', 'green'],
      [all.missed.length, 'Didn\'t come', all.missed.length ? 'red' : ''], [happened ? Math.round(all.came.length / happened * 100) + '%' : '-', 'Show-up\n(days so far)']],
    line: l.length ? (bookSee() ? 'From' : 'By account') + (happened ? ' (show-up so far): ' : ': ') + bookFromTally(l, true) + '  ·  Booked by: ' + pdfTally(l, bookBy) + '  ·  Applied via: ' + pdfTally(l, b => b.source) + '  ·  Still to come: ' + all.due.length : '',
    cols: [['#', 18], ['Name', 112], ['Mobile', 68], ['Booked by', 64], ['Applied via', 62], ['Confirmed', 80], ['Came?', 119]],
    groups: [0, 1, 2, 3, 4].map(i => addDays(mon, i)).map(day => {
      const dl = l.filter(b => b.slot_date === day).sort(bookByName), o = bookOrder(dl);
      return { head: fmtLong(day), note: dl.length + ' booked' + (dl.length ? ' (' + bookFromTally(dl) + ')' : '') + ' · ' + dl.filter(bookOk).length + ' confirmed' + (bookAfter(day) ? ' · ' + o.came.length + ' came · ' + o.missed.length + ' didn\'t come' : ''),
        rows: o.due.concat(o.missed, o.came).map(b => ({ fill: b.status === 'came' ? 'green' : o.missed.indexOf(b) >= 0 ? 'red' : '',
          cells: [bookName(b), b.mobile, bookBy(b), b.source, confirmed(b), came(b)] })) };
    }),
    empty: 'Nobody booked for this week.',
  });
}
/** "Chase w-e 25.10.2026": the Chase week as a PDF (title and file name). */
function chasePdfName(we) { return 'Chase w-e ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(0, 4); }
/** Everyone on the Chase tab's week (carried over included, this week): no final answer yet, a table per booker. */
function chasePdf(week, list, carry, due) {
  const l = list.concat(carry), first = n => String(n || '').split(' ')[0], cnt = k => l.filter(x => x.k === k).length;
  const late = x => x.k === 'log' && x.c.deadline && londonNow() > x.c.deadline, nLate = l.filter(late).length;
  const todo = x => (carry.indexOf(x) >= 0 ? 'Carried: ' : '') + { stale: 'Stale', log: 'Log the call', callback: 'Call back', noshow: 'Missed Day 1: rebook', tick: 'Day 1 not ticked' }[x.k] + (late(x) ? ' LATE' : '');
  const last = c => {
    const e = callLog(c)[0];
    return e ? [e.o + (e.cb ? ', call back ' + fmtTs(e.cb) : '') + ' · ' + first(e.by) + ' ' + fmtTs(e.at)] : ['No call logged yet', 'amber'];
  };
  const by = {};
  l.forEach(x => { const k = x.c.booker_id || ''; (by[k] = by[k] || { name: x.c.booker_name || 'No booker', l: [] }).l.push(x); });
  const order = { log: 0, noshow: 1, tick: 1, callback: 2, stale: 3 };
  return listPdf({
    name: chasePdfName(week), heading: 'Chase · week ending ' + fmtLong(week) + ' ' + week.slice(0, 4),
    sub: 'Everyone with no final answer yet: no outcome logged, a call-back to make, stale, or a missed Day 1 from the last 14 days. Outcomes due ' + due + '.',
    boxes: [[l.length, 'To chase'], [cnt('log'), 'No outcome\nlogged', cnt('log') ? 'amber' : ''], [nLate, 'LATE', nLate ? 'red' : ''], [cnt('callback'), 'No answer or\nthinking it over'],
      [cnt('stale'), 'Stale\n(over 2 weeks)', cnt('stale') ? 'red' : ''], [cnt('noshow') + cnt('tick'), 'Missed or\nunticked Day 1']],
    line: l.length ? 'Bookers: ' + pdfTally(l, x => first(x.c.booker_name) || 'No booker') + '  ·  LINK ' + l.filter(x => x.c.company === 'LINK').length + '  ·  JUSS ' + l.filter(x => x.c.company === 'JUSS').length : '',
    cols: [['#', 18], ['Name', 104], ['Co', 28], ['Mobile', 66], ['Appt', 50], ['Eval', 26], ['To do', 74], ['Last call', 157]],
    groups: Object.keys(by).map(k => by[k]).sort((a, b) => b.l.length - a.l.length || a.name.localeCompare(b.name)).map(g => {
      const n = k => g.l.filter(x => x.k === k).length, gl = g.l.filter(late).length;
      return { head: g.name, note: [n('log') ? n('log') + ' to log' + (gl ? ' (' + gl + ' LATE)' : '') : '', n('callback') ? n('callback') + ' call back' : '', n('stale') ? n('stale') + ' stale' : '', n('noshow') ? n('noshow') + ' missed Day 1' : '', n('tick') ? n('tick') + ' Day 1 not ticked' : '',
          g.l.filter(x => carry.indexOf(x) >= 0).length ? g.l.filter(x => carry.indexOf(x) >= 0).length + ' carried over' : ''].filter(String).join(' · '),
        rows: g.l.slice().sort((a, b) => order[a.k] - order[b.k] || a.c.attended_date.localeCompare(b.c.attended_date)).map(x => ({ fill: late(x) || x.k === 'stale' ? 'red' : '',
          cells: [x.c.full_name, x.c.company || '', x.c.mobile || '', fmt(x.c.attended_date), x.c.eval_at ? 'Yes' : ['No', 'amber', true], [todo(x), late(x) || x.k === 'stale' ? 'red' : x.k === 'log' ? 'amber' : '', true], last(x.c)] })) };
    }),
    empty: 'Nobody to chase this week.',
  });
}

// ───── "Appointments total": the week as a PDF (Incentive tab, admins), one grid like Angad's old sheet (20 Oct):
// a row per BA (JUSS, then LINK, then admins who booked), Monday-Friday with the dates, how many attended each day, the
// total and the non-qualifiers, "Appointments Attended" along the bottom. The detail per person is in the All tab's PDF. ─────
/** "Appointments Total w-e 25.10.2026": the title and file name (Angad: "appointments total", not "incentive"). */
function payPdfName(we) { return 'Appointments Total w-e ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(0, 4); }
function payPdf(we, d) {
  const W = 595.28, H = 841.89, M = 36, TW = 523, RH = 17, HEAD = 34, FOOT = 26, BOTTOM = 70, p = d.pay, items = d.items || [];
  const mon = addDays(we, -6), days = [0, 1, 2, 3, 4].map(n => addDays(mon, n));
  // Walk outs after the non qualifiers (Angad, 20 Oct): they count in the total and for the incentive, but stand out
  const cols = [['BA NAME', 122], ['MC', 32]].concat(days.map(x => [DAYS_LONG[D(x).getUTCDay()].toUpperCase(), 49])).concat([['APPTS TOTAL', 42], ['NON QUALIFIERS', 42], ['WALK OUTS', 40]]);
  const colL = []; cols.reduce((x, c) => { colL.push(x); return x + c[1]; }, M);
  const mid = i => colL[i] + cols[i][1] / 2;
  // Came in = rated in the room by the presenter (a walk out too), or a non-qualifier, Monday to Friday. Attended = came in
  // minus the non qualifiers (not eligible, repeat, removed by admin), the same number as the poster and the incentive's net
  // (Angad, 26 Oct). The non qualifiers have their own column, so attended + non qualifiers = everyone who came in.
  const att = items.filter(c => counted(c) && days.indexOf(c.attended_date) >= 0);
  const netOf = {}, noTarget = {}; p.rows.forEach(r => { netOf[r.booker_id] = r.net; if (r.admin) noTarget[r.booker_id] = 1; });  // noTarget: an admin's row (Jess's Indeed appointments): counted, never "hit 5"
  const line = (id, name, co, group) => {
    const l = att.filter(c => (c.booker_id || '') === id), net = l.filter(c => !c.pay_reason);
    return { name: name, co: co, group: group, per: days.map(x => net.filter(c => c.attended_date === x).length), total: net.length,
      nq: l.length - net.length, wo: l.filter(c => c.rag === 'W').length, hit: id && netOf[id] !== undefined && !noTarget[id] && netOf[id] >= p.target };
  };
  const bookers = p.rows.map(r => line(r.booker_id, r.name, r.company, r.company === 'JUSS' ? 0 : r.company === 'LINK' ? 1 : 2));
  // People booked by admins (no incentive) and check-ins with no confirmed booker: on the grid too, so every day adds up
  const others = {};
  att.forEach(c => { if (c.booker_id && netOf[c.booker_id] === undefined && !others[c.booker_id]) others[c.booker_id] = line(c.booker_id, c.booker_name || 'Admin', '', 3); });
  const rows = bookers.concat(Object.keys(others).map(k => others[k])).sort((a, b) => a.group - b.group || a.name.localeCompare(b.name));
  if (att.some(c => !c.booker_id)) rows.push(line('', 'No booker yet', '', 4));
  const sumDay = days.map((x, i) => rows.reduce((n, r) => n + r.per[i], 0)), total = rows.reduce((n, r) => n + r.total, 0), nqAll = rows.reduce((n, r) => n + r.nq, 0);
  const woAll = rows.reduce((n, r) => n + r.wo, 0);
  const INK = { grey: '0.42 0.42 0.47', red: '0.83 0.18 0.16', JUSS: '0.1 0.35 0.72', LINK: '0.82 0.4 0.08' };
  const GREEN = '0.47 0.66 0.36';
  const pages = [];
  let o, y;
  const txt = (x, yy, s, size, bold, ink) => o.push((INK[ink] || '0.13 0.13 0.17') + ' rg BT /' + (bold ? 'F2' : 'F1') + ' ' + size + ' Tf ' + x.toFixed(2) + ' ' + yy.toFixed(2) + ' Td (' + pdfStr(s) + ') Tj ET');
  const ctr = (i, yy, s, size, bold, ink) => txt(mid(i) - pdfTextW(s, size, bold) / 2, yy, s, size, bold, ink);
  const hline = yy => o.push('0.55 0.55 0.58 RG 0.6 w ' + M + ' ' + yy.toFixed(2) + ' m ' + (M + TW) + ' ' + yy.toFixed(2) + ' l S');
  const vlines = (top, bot) => colL.concat([M + TW]).forEach(x => o.push('0.55 0.55 0.58 RG 0.6 w ' + x.toFixed(2) + ' ' + top.toFixed(2) + ' m ' + x.toFixed(2) + ' ' + bot.toFixed(2) + ' l S'));
  let tableTop;
  const blankPage = () => {
    o = []; pages.push(o);
    o.push('0.95 0.42 0.11 rg 0 ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f', '0.05 0.6 0.6 rg ' + (W / 2).toFixed(2) + ' ' + (H - 10).toFixed(2) + ' ' + (W / 2).toFixed(2) + ' 10 re f');
    y = H - 34;
  };
  const newPage = first => {
    blankPage();
    if (first) {
      txt(M, H - 50, 'Appointments total · week ending ' + fmtLong(we) + ' ' + we.slice(0, 4), 17, true);
      txt(M, H - 66, 'Attended per BA per day, Mon-Fri (rated in the room; non qualifiers in their own column)  |  green = hit the incentive (' + p.target + ')', 9);
      txt(M, H - 80, 'Printed ' + fmt(S.me.today) + ' ' + londonNow().slice(11) + ' by ' + S.me.user.name + '. Outcomes due ' + fmtTs(p.deadline) + '.  LINK Marketing & JUSS Marketing', 8, false, 'grey');
      y = H - 92;
    }
    // Header: day names over their dates, the rest across both lines
    tableTop = y;
    o.push('0.94 0.93 0.91 rg ' + M + ' ' + (y - HEAD).toFixed(2) + ' ' + TW + ' ' + HEAD + ' re f');
    ctr(0, y - 21, 'BA NAME', 10, true); ctr(1, y - 21, 'MC', 9, true);
    // All five day names one size, the largest at which the longest still fits its column ("WEDNESDAY" ran into
    // "THURSDAY" at 8pt, 20 Oct)
    let dz = 8;
    while (dz > 5.5 && days.some((x, i) => pdfTextW(cols[i + 2][0], dz, true) > cols[i + 2][1] - 3)) dz -= 0.25;
    days.forEach((x, i) => { ctr(i + 2, y - 13, cols[i + 2][0], dz, true); ctr(i + 2, y - 27, x.slice(8, 10) + '/' + x.slice(5, 7) + '/' + x.slice(0, 4), 7.5); });
    ctr(7, y - 13, 'APPTS', 8, true); ctr(7, y - 24, 'TOTAL', 8, true);
    ctr(8, y - 13, 'NON', 8, true, 'red'); ctr(8, y - 24, 'QUALIFIERS', 6.2, true, 'red');
    ctr(9, y - 13, 'WALK', 8, true, 'red'); ctr(9, y - 24, 'OUTS', 8, true, 'red');
    hline(y); y -= HEAD; hline(y);
  };
  const closeTable = () => vlines(tableTop, y);
  newPage(true);
  rows.forEach(r => {
    if (y - RH < BOTTOM) { closeTable(); newPage(false); }
    const yy = y - 12;
    if (r.hit) o.push(GREEN + ' rg ' + colL[7].toFixed(2) + ' ' + (y - RH).toFixed(2) + ' ' + cols[7][1] + ' ' + RH + ' re f');
    txt(colL[0] + 5, yy, pdfFit(r.name, cols[0][1] - 10, 9, true), 9, true, r.total ? '' : 'grey');
    if (r.co) ctr(1, yy, r.co, 7.5, true, r.co);
    r.per.forEach((n, i) => { if (n) ctr(i + 2, yy, String(n), 9.5); });
    ctr(7, yy, String(r.total), 9.5, true, r.total ? '' : 'grey');  // an admin's or no-booker row can be all non qualifiers: 0
    if (r.nq) ctr(8, yy, String(r.nq), 9.5, true, 'red');
    if (r.wo) ctr(9, yy, String(r.wo), 9.5, true, 'red');
    y -= RH; hline(y);
  });
  if (y - FOOT < BOTTOM) { closeTable(); newPage(false); }
  // Bottom line: everyone who attended each day, the week's total (green, like the old sheet) and the non-qualifiers
  o.push(GREEN + ' rg ' + colL[7].toFixed(2) + ' ' + (y - FOOT).toFixed(2) + ' ' + cols[7][1] + ' ' + FOOT + ' re f');
  let az = 10.5; while (az > 7 && pdfTextW('Appointments Attended', az, true) > cols[0][1] - 10) az -= 0.25;  // fits the name column
  txt(colL[0] + 5, y - 16, 'Appointments Attended', az, true);
  sumDay.forEach((n, i) => ctr(i + 2, y - 17, String(n), 12, true));
  ctr(7, y - 17, String(total), 12, true);
  ctr(8, y - 17, String(nqAll), 12, true, 'red');
  ctr(9, y - 17, String(woAll), 12, true, 'red');
  y -= FOOT; hline(y); closeTable();
  // What the non qualifiers are, and what isn't on the grid, so nobody wonders why a check-in is missing
  const why = [['not eligible', c => c.non_qual], ['repeat', c => /^Repeat/.test(c.pay_reason || '')], ['removed by admin', c => /^Removed/.test(c.pay_reason || '')]]
    .map(x => [x[0], att.filter(c => c.pay_reason && x[1](c)).length]).filter(x => x[1]);
  if (why.length) { txt(M, y - 16, 'Non qualifiers: ' + why.map(x => x[1] + ' ' + x[0]).join(', ') + '.', 8, false, 'grey'); y -= 12; }
  const notRated = items.filter(c => !counted(c)).sort((a, b) => String(a.created_at || '').localeCompare(String(b.created_at || '')));
  const weekend = items.filter(c => counted(c) && days.indexOf(c.attended_date) < 0).length;
  const notes = [notRated.length ? notRated.length + ' checked in but not rated in the room' : '', weekend ? weekend + ' at the weekend' : ''].filter(String);
  if (notes.length) { txt(M, y - 16, 'Not on the grid (they don\'t count): ' + notes.join(', ') + '. Every check-in, with outcomes: the All tab\'s PDF.', 8, false, 'grey'); y -= 12; }
  // Who wasn't rated, by name, so nobody has to ask (Angad, 7 Dec 2026: Simran's BA referral checked in at 10:44, after the 10:00
  // had started, wasn't rated, and the footnote only said "1"): when they checked in, who booked them, and a BAR. Rated on Today,
  // they're on the grid the next time it's printed. Admins only print this, and they see everyone.
  if (notRated.length) {
    const room = () => { if (y - 14 < 40) blankPage(); };
    room(); txt(M, y - 16, 'Not rated in the room yet. In the presentation? Rate them on Today (Green / Amber / Red / Walk out), then print again:', 8, true); y -= 12;
    notRated.forEach(c => {
      room();
      const who = c.booker_name ? firstOf(c.booker_name) + '\'s' : 'no booker yet' + (c.booker_typed ? ' (typed "' + c.booker_typed + '")' : '');
      const s = fmt(c.attended_date) + ' ' + String(c.created_at || '').slice(11, 16) + '  ' + c.full_name + ' · ' + who + (isBar(c) ? ' · BA referral (BAR)' : '');
      txt(M + 8, y - 16, pdfFit(s, TW - 8, 8, false), 8); y -= 11;
    });
  }
  const streams = pages.map((pg, i) => {
    o = pg;
    txt(M, 24, 'Personal data: keep it safe, share it only inside LINK / JUSS, and delete it when you\'re done.', 8, false, 'grey');
    txt(W - M - 52, 24, 'Page ' + (i + 1) + ' of ' + pages.length, 8, false, 'grey');
    return pg.join('\n');
  });
  return pdfFile(streams, payPdfName(we));
}

/** Phone: the share sheet (Print, Save to Files, WhatsApp, AirDrop). Computer: a download. */
/** A PDF button: the PDF on screen first (every page), then "Share / Save" sends it to the phone's Share sheet. */
function savePdf(bytes, name) {
  if (!bytes.pages || !bytes.pages.length) return sharePdf(bytes, name);
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet pdfprev" role="dialog" aria-label="PDF preview"><div class="grab"></div>' +
    '<div class="sheet-h"><div style="min-width:0"><div class="label muted">Preview · ' + bytes.pages.length + ' page' + (bytes.pages.length === 1 ? '' : 's') + '</div><div class="display">' + h(name.replace(/\.pdf$/i, '')) + '</div></div>' +
    '<button type="button" class="iconbtn sheetx" id="pdfxt" aria-label="Close">✕</button></div>' +
    '<div class="pdfpages"></div>' +
    '<div class="bullbtns pdfbtns"><button class="btn" id="pdfgo">📤 Share / Save</button><button class="btn ghost" id="pdfx">Close</button></div></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const box = back.querySelector('.pdfpages'), dpr = Math.min(2, window.devicePixelRatio || 1), wpx = Math.max(280, box.clientWidth || 340);
  bytes.pages.forEach(stream => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(wpx * dpr); cv.height = Math.round(cv.width * 841.89 / 595.28);
    box.appendChild(cv);
    if (stream && stream.img) { const im = new Image(); im.onload = () => cv.getContext('2d').drawImage(im, 0, 0, cv.width, cv.height); im.src = stream.img; return; }  // a page that's a picture (badges)
    try { drawPdfPage(cv, stream); } catch (e) { console.error('preview', e); }
  });
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#pdfx').onclick = back.querySelector('#pdfxt').onclick = () => closeSheet();
  back.querySelector('#pdfgo').onclick = () => { sharePdf(bytes, name); closeSheet(); if (bytes.onShare) bytes.onShare(); };  // the tap itself opens the Share sheet
}
/** The PDF to the phone's Share sheet (save to Files, WhatsApp, email…), or a download where there isn't one. */
function sharePdf(bytes, name) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  let file = null; try { file = new File([blob], name, { type: 'application/pdf' }); } catch (e) { /* old browser */ }
  if (file && navigator.canShare && navigator.canShare({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

// ───── Badges (Angad, 10 Nov 2026: "the team uses Canva right now. I don't want that to happen") ─────
// Each new starter's ID badge from Day 1 → 🪪 Badges (admins): NDCS for Fundraising (FR), HelloFresh for HF (front and back).
// The client gives the numbers separately; the team types them in here, ticks who to print and gets an A4 PDF in the exact
// layout of their Canva files (same sizes, so the badges fit the holders). The artwork (their badge with the photo, name and
// numbers left blank) goes in once from a file: it's kept in the app's settings, never in this public repo.
const BADGE = {
  W: 2480, H: 3508,  // A4 at 300 dpi
  // the NDCS badge folds in the middle (photo half, details half): 4 to a page, as on the Canva file
  ndcs: { w: 2270, h: 725, x: 105, y: 164, dy: 790, per: 4, photo: [33, 38, 396, 52], ink: '#6B1FAD', size: 41.5,
    name: [633, 350, 471], id: [735, 441.6, 369], exp: [782, 540.8, 322] },
  // HelloFresh: 8 fronts to a page, then their backs on the next page, mirrored, for double-sided (flip on the long edge)
  hf: { w: 1036, h: 730, x: 175, dx: 1070, y: 191, dy: 787, cols: 2, rows: 4, photo: [52, 48, 396, 48],
    name: [737.3, 349.1, 480, 45.8], codes: [539.8, 611.5, 676.9], codeX: 239, codeW: 280, codeSize: 41.5 },
  // The Modern Milkman (10 Nov): a portrait card that folds (front with photo, name and MMC number; back with how to check), 3 to a page
  tmm: { w: 1365, h: 1072, x: 557, y: 118, dy: 1104, per: 3, photo: [96, 76, 478, 571, 10], name: [341.8, 740.4, 460, 42.4], code: [341.8, 793.6], font: 'Roboto' },  // Roboto Bold, as on the Canva card
};
const BADGE_HINT = { ndcs: ['ID number'], hf: ['JU…', 'R…', 'GD2D…'], tmm: ['MMC…'] }, BADGE_LABEL = { ndcs: 'NDCS', hf: 'HelloFresh', tmm: 'Modern Milkman' };
function bdKind(r) { return { HF: 'hf', TMM: 'tmm' }[avCamp(r)] || 'ndcs'; }
/** This kind's artwork is in (HelloFresh needs its back too). */
function bdArtOk(kind) { const a = (S.badges || {}).art || {}; return kind === 'hf' ? !!(a.hf && a.hfBack) : !!a[kind]; }
/** Their numbers by box ('' = that box is empty: HelloFresh's three keep their places). */
function bdLines(r) { return String(r.badge_no || '').split('\n'); }
function bdNums(r) { return bdLines(r).filter(Boolean); }
function bdFilled(r) { const l = bdLines(r); return bdKind(r) === 'hf' ? !!(l[0] && l[1] && l[2]) : !!l[0]; }
function bdRowOf(id) { return ((S.badges || {}).rows || []).filter(x => x.id === id)[0] || null; }
function bdElOf(id) { const pg = S.view === 'badges' && document.getElementById('page'); return (pg && Array.from(pg.querySelectorAll('.bdrow')).filter(el => el.dataset.bd === id)[0]) || null; }
function bdPhoto(r) { return !!(S.avPh || {})[r.id]; }
function bdReady(r) { return bdFilled(r) && (bdPhoto(r) || r.has_photo) && !bdDupOf(r); }
/** Someone else on the list with one of the same numbers (a typo, or the client's slip): neither prints until it's put right. */
function bdDupOf(r) {
  const mine = bdNums(r); if (!mine.length) return null;
  return ((S.badges || {}).rows || []).filter(x => x.id !== r.id && bdNums(x).some(l => mine.indexOf(l) >= 0))[0] || null;
}
/** Numbers that don't look like the client's (HelloFresh JU…, R…, then GD2D… / GU…; the Modern Milkman MMC…; NDCS 5 digits): flagged, still printable. */
function bdOdd(r) {
  const k = bdKind(r), l = bdLines(r);
  if (k === 'hf' && bdFilled(r) && !(/^JU/.test(l[0]) && /^R/.test(l[1]) && /^G/.test(l[2]))) return 'Check the order: JU…, then R…, then GD2D…';
  if (k === 'tmm' && l[0] && !/^MMC/.test(l[0])) return 'Modern Milkman numbers start MMC: check it';
  if (k === 'ndcs' && l[0] && !/^\d{5}$/.test(l[0])) return 'NDCS ID numbers have 5 digits: check it';
  return '';
}
/** The same person on the list twice (two Day 1 weeks). */
function bdTwice(r) { const n = normName(r.full_name); return ((S.badges || {}).rows || []).filter(x => x.id !== r.id && normName(x.full_name) === n)[0] || null; }
/** Ticked to print: what they ticked, else everyone not printed yet; never someone who isn't ready (no number, no photo, a number
 *  someone else has too), whatever was ticked before. */
function bdPicked(r) { const t = (S.bdPick || {})[r.id]; return bdReady(r) && (t === undefined ? !r.badge_printed_at : t); }
function bdExpiry(r) { return r.badge_expiry || ((S.badges || {}).expiry || {}).FR || ''; }
/** The list, one request at a time. A copy that was on its way while a number was being saved may predate the save: it's dropped
 *  and asked for again, so a "saved" number is never put back to the old one on screen. `fresh`: ask now, whatever is on its way. */
function loadBadges(fresh) {
  if (S.badgesP && !fresh) return S.badgesP;
  const epoch = S.bdEpoch || 0;
  const p = call('badgeList', { weeks: S.bdWeeks || 6 }).then(r => {
    if ((S.bdEpoch || 0) !== epoch || S.bdSaving) return (S.bdSaveP || Promise.resolve()).catch(() => {}).then(() => loadBadges(true));
    S.badges = Object.assign(r, { at: Date.now() });
    const weeks = r.rows.filter(x => x.has_photo && !(S.avPh || {})[x.id]).map(x => x.week_ending).filter((w, i, a) => a.indexOf(w) === i);
    weeks.reduce((ch, we) => ch.then(() => bdPhotos(we)), Promise.resolve())
      .then(() => { if (weeks.length && S.view === 'badges' && !document.querySelector('.sheet-back')) render(true); }).catch(() => {});
    return r;
  });
  S.badgesP = p;
  const done = () => { if (S.badgesP === p) S.badgesP = null; };
  p.then(done, done);
  return p;
}
/** A week's photos, as they are now: a new one replaces this phone's copy, one taken off goes; each remembered with when it changed. */
function bdPhotos(we) {
  return call('availPhotos', { weekEnding: we }).then(p => {
    S.avPh = S.avPh || {}; S.bdPhAt = S.bdPhAt || {};
    ((S.badges || {}).rows || []).filter(r => r.week_ending === we).forEach(r => {
      if (p.photos[r.id]) S.avPh[r.id] = p.photos[r.id]; else delete S.avPh[r.id];
      S.bdPhAt[r.id] = r.photo_at || '';
    });
  });
}
function viewBadges(quiet) {
  const id = S.viewId, d = S.badges;
  if (!S.me.badges) return paint('Badges', '<div class="err">Only Jess, Rubal and Renzy make badges.</div>', quiet, true);
  if (!d || Date.now() - d.at > STALE_MS) loadBadges().then(() => { if (S.viewId === id && !document.querySelector('.sheet-back')) render(true); })
    .catch(e => { if (S.viewId === id && !S.badges) paint('Badges', '<div class="err">' + h(e.message) + '</div>', false, true); });
  if (!d) return paint('Badges', skeleton(4), quiet, true);
  const artOk = ['ndcs', 'hf', 'tmm'].every(bdArtOk);
  const rows = d.rows.slice().sort((a, b) => b.day1_date.localeCompare(a.day1_date) || a.full_name.localeCompare(b.full_name));
  const sec = kind => {
    const l = rows.filter(r => bdKind(r) === kind), n = l.filter(bdPicked).length, waiting = l.filter(r => !bdFilled(r)).length;
    const title = { hf: '🍋 HelloFresh', tmm: '🥛 The Modern Milkman', ndcs: '🟣 NDCS · Fundraising' }[kind];
    return '<div class="section-h">' + title + ' <span>' + l.length + '</span></div>' +
      (l.length ? '<div class="list">' + l.map(bdRow).join('') + '</div>' : empty('🪪', 'Nobody placed on ' + { hf: 'HelloFresh', tmm: 'the Modern Milkman', ndcs: 'Fundraising' }[kind] + ' in the last ' + d.weeks + ' weeks.')) +
      (l.length ? '<button class="btn block bdprint" data-bdprint="' + kind + '"' + (n && bdArtOk(kind) ? '' : ' disabled') + '>📄 Print ' + (n || '') + ' ' + BADGE_LABEL[kind] + ' badge' + (n === 1 ? '' : 's') + '</button>' : '') +
      (waiting ? '<p class="hint" style="margin-top:6px">' + waiting + ' waiting for ' + { hf: 'their numbers', tmm: 'an MMC number', ndcs: 'an ID number' }[kind] + ' from the client.</p>' : '');
  };
  const hold = bdHold();
  const page = paint('Badges',
    (artOk ? '' : '<div class="card needs"><b>🎨 The badge artwork isn\'t in yet</b><p class="small muted" style="margin:4px 0 8px">Once only: save the <b>JL badge artwork</b> picture you were sent to your phone (Photos or Files), then tap below and pick it. It\'s your Canva badges with the photo, name and numbers left blank.</p>' +
      '<label class="btn ghost block">📥 Add the badge artwork<input type="file" id="bdartf" hidden></label></div>') +
    '<p class="hint" style="margin:0 2px 10px">Type each starter\'s number' + ' as the client sends it, tick who to print, then 📄 Print. Starters from the last ' + d.weeks + ' weeks, newest first. ' +
      '<b>Print at 100% (Actual size)</b> so they fit the holders. HelloFresh: <b>double-sided, flip on the long edge</b> (page 2 is the backs).</p>' +
    bdLowRes(rows) + sec('ndcs') + sec('hf') + sec('tmm') +
    (d.weeks < 26 ? '<button type="button" class="linkbtn" id="bdolder" style="display:block;margin:14px auto 0">Show starters from the last 6 months (to reprint a lost badge)</button>' : '<p class="hint" style="text-align:center">Showing everyone from the last 6 months.</p>') +
    (artOk ? '<label class="linkbtn" style="display:block;margin:14px auto 0;text-align:center">🎨 Change the badge artwork<input type="file" id="bdartf" hidden></label>' : ''), quiet, true);
  bindBadges(page);
  bdSync(page, hold);
  fillThumbs(page);
  bindPhotoViews(page, bdRowOf);
}
/** Whose badge would still be printed from a low-res photo (taken before 23 Nov, when only a 480 px copy was kept): said once,
 *  by name, for badges not printed yet, so they can be retaken first. A badge is physical: better to know before it's printed. */
function bdLowRes(rows) {
  const low = rows.filter(r => r.has_photo && !r.photo_hd && !r.badge_printed_at);
  if (!low.length) return '';
  const names = low.slice(0, 8).map(r => h(r.full_name.split(' ')[0])).join(', ') + (low.length > 8 ? ' and ' + (low.length - 8) + ' more' : '');
  return '<div class="card tight small" id="bdlow">📷 <b>' + low.length + ' low-res photo' + (low.length === 1 ? '' : 's') + '</b> (taken before photos were kept at full size): ' + names +
    '. Their badge will print soft. For a sharp one, take the photo again first: <b>Day 1 → 🗓️ Availability → their name → 📷 New photo</b>.</div>';
}
/** What's typed and not saved yet, and where the cursor is, before the list is redrawn. */
function bdHold() {
  const pg = S.view === 'badges' && document.getElementById('page'), a = document.activeElement, hold = { rows: {}, focus: null };
  if (!pg) return hold;
  pg.querySelectorAll('.bdrow').forEach(el => {
    const id = el.dataset.bd, ex = el.querySelector('.bdexp');
    if ((S.bdDirty || {})[id]) hold.rows[id] = { nos: Array.from(el.querySelectorAll('.bdno')).map(i => i.value), exp: ex ? ex.value : '' };
    if (a && el.contains(a) && (a.classList.contains('bdno') || a.classList.contains('bdexp')))
      hold.focus = { id: id, sel: a.classList.contains('bdexp') ? '.bdexp' : '.bdno[data-i="' + a.dataset.i + '"]', start: a.selectionStart, end: a.selectionEnd };
  });
  return hold;
}
/** After a redraw (a save coming back, the photos arriving, the list refreshed): every box shows what's saved, except a row being
 *  typed in, which keeps what was typed, the cursor where it was (11 Nov: a number typed in the next row was wiped when the one
 *  before finished saving). Ticks follow the rules, not what the box was left as. */
function bdSync(page, hold) {
  page.querySelectorAll('.bdrow').forEach(el => {
    const id = el.dataset.bd, r = bdRowOf(id), nos = Array.from(el.querySelectorAll('.bdno')), ex = el.querySelector('.bdexp'), pk = el.querySelector('.bdpick');
    if (!r) return;
    if (pk) { pk.checked = bdPicked(r); pk.disabled = !bdReady(r); }
    const kept = (S.bdDirty || {})[id] && hold && hold.rows[id];
    if ((S.bdDirty || {})[id] && !kept) return;  // typed in, and its boxes are still the ones on the page
    const l = bdLines(r);
    nos.forEach((i, k) => { const v = kept ? kept.nos[k] || '' : l[k] || ''; if (i.value !== v) i.value = v; });
    if (ex) { const v = kept ? kept.exp : bdExpiry(r); if (ex.value !== v) ex.value = v; }
  });
  const f = hold && hold.focus, el = f && bdElOf(f.id), box = el && el.querySelector(f.sel);
  if (box && document.activeElement !== box) { try { box.focus({ preventScroll: true }); if (f.start !== null && f.start !== undefined) box.setSelectionRange(f.start, f.end); } catch (e) { /* a date box has no cursor */ } }
}
function bdRow(r) {
  const kind = bdKind(r), lines = bdLines(r), ph = (S.avPh || {})[r.id], pick = bdPicked(r);
  const st = r.badge_printed_at ? '<span class="pill green">✓ Printed ' + h(fmt(String(r.badge_printed_at).slice(0, 10))) + (r.badge_printed_by ? ' · ' + h(String(r.badge_printed_by).split(' ')[0]) : '') + '</span>'
    : !bdFilled(r) ? '<span class="pill amber">⏳ Waiting for ' + { hf: 'numbers', tmm: 'MMC number', ndcs: 'ID number' }[kind] + '</span>' : !ph && !r.has_photo ? '' : '<span class="pill blue">Ready to print</span>';
  const noPh = !ph && !r.has_photo ? '<span class="pill red">📷 No photo yet: take it on the Day 1 list</span>' : '';
  const dup = bdDupOf(r), odd = bdOdd(r), twice = bdTwice(r);
  const warn = (dup ? '<span class="pill red">⚠️ Same number as ' + h(dup.full_name) + ': check it</span>' : '') + (odd ? '<span class="pill amber">⚠️ ' + h(odd) + '</span>' : '') +
    (twice ? '<span class="pill amber">Also on the list for Day 1 ' + h(fmt(twice.day1_date)) + '</span>' : '');
  const ins = BADGE_HINT[kind].map((p, i) => '<input class="bdno" data-i="' + i + '" value="' + h(lines[i] || '') + '" placeholder="' + h(p) + '" autocapitalize="characters" autocomplete="off" spellcheck="false"' +
    (kind === 'ndcs' ? ' inputmode="numeric"' : '') + ' aria-label="' + (kind === 'hf' ? 'Number ' + (i + 1) : kind === 'tmm' ? 'MMC number' : 'ID number') + '">').join('') +
    (kind === 'ndcs' ? '<label class="bdexpl">Expiry <input type="date" class="bdexp" value="' + h(bdExpiry(r)) + '" aria-label="Expiry date"></label>' : '');
  return '<div class="trow bdrow" data-id="bd-' + h(r.id) + '" data-bd="' + h(r.id) + '"><label class="bdtick"><input type="checkbox" class="bdpick"' + (pick ? ' checked' : '') + (bdReady(r) ? '' : ' disabled') + ' aria-label="Print ' + h(r.full_name) + '"></label>' +
    (ph ? '<img class="av avph" src="' + (thumbNow(r.id) || ph) + '" data-thumb="' + h(r.id) + '" data-view="' + h(r.id) + '" alt="">' : '<span class="av co-' + (kind === 'ndcs' ? 'LINK' : 'JUSS') + '">' + h(initials(r.full_name)) + '</span>') +
    '<div class="main"><div class="name">' + h(r.full_name) + '</div><div class="sub">Day 1 ' + h(fmt(r.day1_date)) + (r.coach_name ? ' · ' + h(String(r.coach_name).split(' ')[0]) : '') + '</div>' +
    '<div class="pills">' + (dup ? '' : st) + noPh + warn + '</div><div class="bdin">' + ins + '</div></div></div>';
}
function bindBadges(page) {
  const art = page.querySelector('#bdartf'); if (art) art.onchange = () => { const f = art.files && art.files[0]; art.value = ''; if (f) badgeArtFile(f); };
  page.querySelectorAll('.bdrow').forEach(el => {
    const id = el.dataset.bd;
    const save = () => bdSave(el).then(r => {
      if (!r) return;
      toast('✓ ' + r.full_name.split(' ')[0] + '\'s badge ' + (bdNums(r).length ? 'saved' : 'cleared'));
      if (S.view === 'badges') render(true);
    }).catch(e => toast(e.message));
    el.querySelectorAll('.bdno, .bdexp').forEach(i => { i.oninput = () => { (S.bdDirty = S.bdDirty || {})[id] = true; }; i.onchange = () => { (S.bdDirty = S.bdDirty || {})[id] = true; save(); }; });
    const pk = el.querySelector('.bdpick'); if (pk) pk.onchange = () => { (S.bdPick = S.bdPick || {})[id] = pk.checked; render(true); };
  });
  page.querySelectorAll('[data-bdprint]').forEach(b => { b.onclick = () => badgePdf(b.dataset.bdprint); });
  const old = page.querySelector('#bdolder'); if (old) old.onclick = () => { S.bdWeeks = 26; S.badges = null; render(); };
}
/** A row's boxes, tidied as the server keeps them (upper case, no spaces, a line each, each in its box's place). */
function bdTyped(el) {
  const ex = el.querySelector('.bdexp'), nos = Array.from(el.querySelectorAll('.bdno')).map(i => i.value.trim().toUpperCase().replace(/\s+/g, ''));
  while (nos.length && !nos[nos.length - 1]) nos.pop();
  return { no: nos.join('\n'), exp: ex ? (ex.value === ((S.badges || {}).expiry || {}).FR ? '' : ex.value) : '' };
}
/** Saves a row someone typed in, when it differs from what's saved: resolves with the row when it saved, null when there was
 *  nothing to save. Only a row typed in on this phone is ever saved (a box still showing an older number never overwrites a
 *  correction made on another phone). A save already on its way is shared (leaving the box and tapping Print at once save once).
 *  The answer goes onto the list as it is then, by id: the list may have been refreshed while the save was on its way. */
function bdSave(el) {
  const id = el.dataset.bd, r = bdRowOf(id);
  if (!r || !(S.bdDirty || {})[id]) return Promise.resolve(null);
  const t = bdTyped(el), key = t.no + '|' + t.exp;
  if (t.no === (r.badge_no || '') && t.exp === (r.badge_expiry || '')) { delete S.bdDirty[id]; return Promise.resolve(null); }
  S.bdSaves = S.bdSaves || {};
  if (S.bdSaves[id] && S.bdSaves[id].key === key) return S.bdSaves[id].p;
  S.bdSaving = (S.bdSaving || 0) + 1;
  const end = () => { S.bdSaving--; S.bdEpoch = (S.bdEpoch || 0) + 1; if (S.bdSaves[id] && S.bdSaves[id].p === p) delete S.bdSaves[id]; };
  const p = call('saveBadge', { id: id, badge_no: t.no, badge_expiry: t.exp }).then(x => {
    end();
    const cur = bdRowOf(id) || r, now = bdElOf(id), tn = now && bdTyped(now);
    Object.assign(cur, x);
    if (!tn || tn.no + '|' + tn.exp === key) delete S.bdDirty[id];  // nothing typed since: the boxes show what's saved again
    if (S.bdPick) delete S.bdPick[id];
    return cur;
  }, e => { end(); throw new Error(r.full_name.split(' ')[0] + '\'s badge wasn\'t saved. ' + e.message); });
  S.bdSaves[id] = { key: key, p: p };
  S.bdSaveP = p;
  return p;
}
/** Everything typed and not saved yet, saved now (before a print, and on the way out of the page). */
function bdFlush() {
  const pg = S.view === 'badges' && document.getElementById('page');
  return Promise.all(pg ? Array.from(pg.querySelectorAll('.bdrow')).map(bdSave) : []);
}
/** Leaving Badges by a tab or ← back: on a phone that doesn't count as leaving the box, so the number typed last is saved here. */
function bdLeave(to) { if (S.view === 'badges' && to !== 'badges' && S.bdDirty && Object.keys(S.bdDirty).length) bdFlush().catch(e => toast(e.message)); }
/** The artwork goes in once (admins), as a picture or as a file.
 *  - The picture (Angad, 10 Nov: the .json file wouldn't go in from his iPhone): the four blank badges on one sheet, laid out as
 *    BADGE_SHEET, with a colour key down its top right so no other picture goes in by mistake. Saved to Photos or Files, it's
 *    picked like any picture; one a phone has shrunk still works (it's cut by proportion).
 *  - The file ({ kind: 'jl-badge-art', ndcs, hf, hfBack, tmm }, PNG data: URLs), read however the phone saved it.
 *  The pickers list every file: with accept=".json" an iPhone greyed the file out in Files. A wrong pick says what it got. */
const BADGE_SHEET = { w: 2402, h: 2185, parts: { ndcs: [0, 0, 2270, 725], tmm: [0, 725, 1365, 1072], hf: [1366, 725, 1036, 730], hfBack: [1366, 1455, 1036, 730] },
  key: [[2290, 30, [255, 0, 255]], [2290, 210, [0, 200, 255]], [2290, 390, [255, 220, 0]], [2290, 570, [0, 0, 0]]] };  // 100 × 120 blocks
function badgeArtFile(file) {
  const name = String(file.name || ''), type = String(file.type || '');
  const wrong = () => toast('"' + (name || 'That') + '" isn\'t the badge artwork. Pick the "JL badge artwork" picture: four blank badges with coloured squares in the top corner.');
  if (/^image\//.test(type) || /\.(png|jpe?g|heic|heif|webp|gif)$/i.test(name)) return badgeArtSheet(file, wrong);
  const rd = new FileReader();
  rd.onload = () => {
    const t = String(rd.result || '').replace(/^﻿/, ''), a = t.indexOf('{'), b = t.lastIndexOf('}');
    let pk = null;
    try { pk = JSON.parse(a >= 0 && b > a ? t.slice(a, b + 1) : t); } catch (e) { /* not JSON */ }
    if (!pk || pk.kind !== 'jl-badge-art' || !(pk.ndcs || pk.hf || pk.hfBack || pk.tmm)) return wrong();
    badgeArtSave({ ndcs: pk.ndcs || '', hf: pk.hf || '', hfBack: pk.hfBack || '', tmm: pk.tmm || '' });
  };
  rd.onerror = () => toast('Couldn\'t read "' + name + '".');
  rd.readAsText(file);
}
function badgeArtSave(art) {
  toast('Putting the artwork in…');
  call('saveBadgeArt', { art: art }).then(a => {
    S.bdArt = null; if (S.badges) S.badges.art = a;
    toast('🎨 Badge artwork in ✓'); render(true);
  }).catch(e => toast(e.message));
}
/** The sheet picture → the four badges, each at its own size. */
function badgeArtSheet(file, wrong) {
  const url = URL.createObjectURL(file);
  bdImg(url).then(img => {
    URL.revokeObjectURL(url);
    const B = BADGE_SHEET;
    if (!img || Math.abs(img.naturalHeight / img.naturalWidth - B.h / B.w) > 0.01 || img.naturalWidth < B.w * 0.4) return wrong();
    const k = img.naturalWidth / B.w, c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = img.naturalWidth; c.height = img.naturalHeight; g.drawImage(img, 0, 0);
    const keyOk = B.key.every(m => {
      const d = g.getImageData(Math.round((m[0] + 30) * k), Math.round((m[1] + 30) * k), Math.max(1, Math.round(40 * k)), Math.max(1, Math.round(60 * k))).data;
      let r = 0, gr = 0, bl = 0; const n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gr += d[i + 1]; bl += d[i + 2]; }
      return Math.abs(r / n - m[2][0]) + Math.abs(gr / n - m[2][1]) + Math.abs(bl / n - m[2][2]) < 90;
    });
    if (!keyOk) return wrong();
    const art = {};
    Object.keys(B.parts).forEach(p => {
      const r = B.parts[p], o = document.createElement('canvas');
      o.width = r[2]; o.height = r[3];
      o.getContext('2d').drawImage(img, r[0] * k, r[1] * k, r[2] * k, r[3] * k, 0, 0, r[2], r[3]);
      art[p] = o.toDataURL('image/jpeg', 0.95);
    });
    badgeArtSave(art);
  });
}
function bdImg(src) { return new Promise(res => { if (!src) return res(null); const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }); }
/** The artwork and the badge fonts (Arimo, the Canva files' font), once a session. */
function badgeAssets() {
  const at = (((S.badges || {}).art || {}).at) || '';  // when the artwork last went in: new artwork from another phone is fetched again
  if (S.bdArt && S.bdArtAt === at) return S.bdArt;
  S.bdArtAt = at;
  const fonts = !window.FontFace ? Promise.resolve() : Promise.all([['Arimo', 'arimo-latin-400-normal.woff2', '400'], ['Arimo', 'arimo-latin-700-normal.woff2', '700'],
    ['ArimoX', 'arimo-latin-ext-400-normal.woff2', '400'], ['ArimoX', 'arimo-latin-ext-700-normal.woff2', '700'], ['Roboto', 'roboto-latin-700-normal.woff2', '700']]
    .map(f => new FontFace(f[0], 'url(fonts/' + f[1] + ')', { weight: f[2] }).load().then(ff => document.fonts.add(ff)).catch(() => {})));
  S.bdArt = Promise.all([call('badgeArt'), fonts]).then(r => Promise.all([bdImg(r[0].ndcs), bdImg(r[0].hf), bdImg(r[0].hfBack), bdImg(r[0].tmm)]))
    .then(i => ({ ndcs: i[0], hf: i[1], hfBack: i[2], tmm: i[3] }));
  S.bdArt.catch(() => { S.bdArt = null; });
  return S.bdArt;
}
/** Their photo for the badge, cut from their availability photo around the face: a square (NDCS, HelloFresh), or the photo's own
 *  head and shoulders shape (the Modern Milkman's portrait card). */
function bdFace(r, tall) {
  return hdPhoto(r, true).then(bdImg).then(img => !img ? null : (window.JLBulletin ? JLBulletin.autoFrame(img, '') : Promise.resolve(null)).then(f => {
    const w = img.naturalWidth, hh = img.naturalHeight;
    f = f || { x: 0, y: 0, w: w, h: hh };
    if (tall) return { img: img, x: f.x, y: f.y, s: f.w, t: f.h };
    const s = Math.min(f.w, f.h), x = f.x + (f.w - s) / 2, y = Math.max(0, Math.min(hh - s, f.y + (f.h - s) * 0.3));
    return { img: img, x: x, y: y, s: s };
  }).catch(() => ({ img: img, x: 0, y: 0, s: Math.min(img.naturalWidth, img.naturalHeight) })));
}
function bdRound(g, x, y, w, hh, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + hh, r); g.arcTo(x + w, y + hh, x, y + hh, r); g.arcTo(x, y + hh, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function bdPhotoDraw(g, face, ox, oy, p) {
  const ph = p.length > 4 ? p[3] : p[2], r = p.length > 4 ? p[4] : p[3];  // [x, y, w, r] square or [x, y, w, h, r]
  g.save(); bdRound(g, ox + p[0], oy + p[1], p[2], ph, r); g.clip();
  if (face) g.drawImage(face.img, face.x, face.y, face.s, face.t || face.s, ox + p[0], oy + p[1], p[2], ph);
  else { g.fillStyle = '#E7E3DE'; g.fillRect(ox + p[0], oy + p[1], p[2], ph); }
  g.restore();
}
/** Text that fits: the Canva size, smaller for a long name, never wider than its line. */
function bdText(g, t, x, y, maxW, size, weight, align, fam) {
  let sz = size;
  const set = () => { g.font = weight + ' ' + sz + 'px ' + (fam ? fam + ', ' : '') + 'Arimo, ArimoX, Arial, Helvetica, sans-serif'; };
  // a long name: smaller first (to 72%), then narrower (to 70% wide), and only smaller again past that, so it stays readable on the doorstep
  set(); while (g.measureText(t).width > maxW && sz > size * 0.72) { sz -= 1; set(); }
  while (g.measureText(t).width * 0.7 > maxW && sz > size * 0.4) { sz -= 1; set(); }
  g.textAlign = align || 'left'; g.textBaseline = 'alphabetic';
  const w = g.measureText(t).width;
  if (w <= maxW) return g.fillText(t, x, y);
  // squeeze it into its line, so it never runs past the underline or out of its box
  g.save(); g.translate(x, y); g.scale(maxW / w, 1); g.fillText(t, 0, 0); g.restore();
}
function bdDrawNdcs(g, a, r, face, ox, oy) {
  const B = BADGE.ndcs, lines = bdLines(r), e = bdExpiry(r);
  g.drawImage(a.ndcs, ox, oy, B.w, B.h);
  bdPhotoDraw(g, face, ox, oy, B.photo);
  g.fillStyle = B.ink;
  bdText(g, r.full_name.toUpperCase(), ox + B.name[0], oy + B.name[1], B.name[2], B.size, '700');
  bdText(g, lines[0] || '', ox + B.id[0], oy + B.id[1], B.id[2], B.size, '700');
  bdText(g, e ? e.slice(8, 10) + '/' + e.slice(5, 7) + '/' + e.slice(0, 4) : '', ox + B.exp[0], oy + B.exp[1], B.exp[2], B.size, '700');
}
function bdDrawHf(g, a, r, face, ox, oy) {
  const B = BADGE.hf, lines = bdLines(r);
  g.drawImage(a.hf, ox, oy, B.w, B.h);
  bdPhotoDraw(g, face, ox, oy, B.photo);
  g.fillStyle = '#000';
  bdText(g, r.full_name, ox + B.name[0], oy + B.name[1], B.name[2], B.name[3], '700', 'center');
  B.codes.forEach((y, i) => bdText(g, lines[i] || '', ox + B.codeX, oy + y, B.codeW, B.codeSize, '400', 'center'));
}
function bdDrawTmm(g, a, r, face, ox, oy) {
  const B = BADGE.tmm, lines = bdLines(r);
  g.drawImage(a.tmm, ox, oy, B.w, B.h);
  bdPhotoDraw(g, face, ox, oy, B.photo);
  g.fillStyle = '#000';
  bdText(g, r.full_name, ox + B.name[0], oy + B.name[1], B.name[2], B.name[3], '700', 'center', B.font);
  bdText(g, lines[0] || '', ox + B.code[0], oy + B.code[1], B.name[2], B.name[3], '700', 'center', B.font);
}
function bdPage() { const cv = document.createElement('canvas'); cv.width = BADGE.W; cv.height = BADGE.H; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); return { cv: cv, g: g }; }
function bdJpeg(cv) { const u = cv.toDataURL('image/jpeg', 0.92), b = atob(u.split(',')[1]), out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i); return { url: u, bytes: out, w: cv.width, h: cv.height }; }
/** The ticked badges as A4 pages (pictures at 300 dpi), in the Canva files' layout. */
/** A small grey line under the badges (the margin, cut off anyway): what it is and how to print it. */
function bdFoot(g, t) { g.save(); g.fillStyle = '#8a8a8a'; g.font = '400 26px Arimo, Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText(t, BADGE.W / 2, BADGE.H - 52); g.restore(); }
function badgePages(kind, a, list, faces) {
  const pages = [], of = (i, per) => ' · page ' + (Math.floor(i / per) + 1) + ' of ' + Math.ceil(list.length / per);
  if (kind === 'tmm') {
    for (let i = 0; i < list.length; i += BADGE.tmm.per) {
      const p = bdPage();
      list.slice(i, i + BADGE.tmm.per).forEach((r, j) => bdDrawTmm(p.g, a, r, faces[i + j], BADGE.tmm.x, BADGE.tmm.y + j * BADGE.tmm.dy));
      bdFoot(p.g, 'Modern Milkman badges · print on A4 at 100% (Actual size) · cut out and fold in the middle' + of(i, BADGE.tmm.per));
      pages.push(bdJpeg(p.cv));
    }
    return pages;
  }
  if (kind === 'ndcs') {
    for (let i = 0; i < list.length; i += BADGE.ndcs.per) {
      const p = bdPage();
      list.slice(i, i + BADGE.ndcs.per).forEach((r, j) => bdDrawNdcs(p.g, a, r, faces[i + j], BADGE.ndcs.x, BADGE.ndcs.y + j * BADGE.ndcs.dy));
      bdFoot(p.g, 'NDCS badges · print on A4 at 100% (Actual size) · cut out and fold in the middle' + of(i, BADGE.ndcs.per));
      pages.push(bdJpeg(p.cv));
    }
    return pages;
  }
  const B = BADGE.hf, per = B.cols * B.rows;
  for (let i = 0; i < list.length; i += per) {
    const fr = bdPage(), bk = bdPage();
    list.slice(i, i + per).forEach((r, j) => {
      const c = j % B.cols, rr = Math.floor(j / B.cols), x = B.x + c * B.dx, y = B.y + rr * B.dy;
      bdDrawHf(fr.g, a, r, faces[i + j], x, y);
      bk.g.drawImage(a.hfBack, BADGE.W - x - B.w, y, B.w, B.h);  // its back, mirrored across the page: double-sided, long edge
    });
    bdFoot(fr.g, 'HelloFresh badges: FRONTS · print double-sided on A4, flip on the long edge, at 100% (Actual size)' + of(i, per));
    bdFoot(bk.g, 'HelloFresh badges: BACKS (this side goes behind the fronts)' + of(i, per));
    pages.push(bdJpeg(fr.cv), bdJpeg(bk.cv));
  }
  return pages;
}
/** One PDF of picture pages (JPEG), the size of A4. */
function pdfImageFile(imgs, title) {
  const W = 595.28, H = 841.89, parts = [], offs = [];
  let len = 0;
  const enc = t => { const b = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) b[i] = t.charCodeAt(i) & 255; return b; };
  const put = b => { parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; put(enc(n + ' 0 obj\n')); body.forEach(put); put(enc('\nendobj\n')); };
  put(enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n'));
  obj(1, [enc('<< /Type /Catalog /Pages 2 0 R >>')]);
  obj(2, [enc('<< /Type /Pages /Kids [' + imgs.map((x, i) => (3 + 3 * i) + ' 0 R').join(' ') + '] /Count ' + imgs.length + ' >>')]);
  imgs.forEach((im, i) => {
    const p = 3 + 3 * i, cs = 'q ' + W + ' 0 0 ' + H + ' 0 0 cm /Im0 Do Q';
    obj(p, [enc('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + W + ' ' + H + '] /Resources << /XObject << /Im0 ' + (p + 2) + ' 0 R >> >> /Contents ' + (p + 1) + ' 0 R >>')]);
    obj(p + 1, [enc('<< /Length ' + cs.length + ' >>\nstream\n' + cs + '\nendstream')]);
    obj(p + 2, [enc('<< /Type /XObject /Subtype /Image /Width ' + im.w + ' /Height ' + im.h + ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' + im.bytes.length + ' >>\nstream\n'), im.bytes, enc('\nendstream')]);
  });
  const info = 3 + 3 * imgs.length;
  obj(info, [enc('<< /Title (' + pdfStr(title) + ') /Author (' + pdfStr(S.me.user.name) + ') >>')]);
  const xref = len;
  let x = 'xref\n0 ' + (info + 1) + '\n0000000000 65535 f \n';
  for (let k = 1; k <= info; k++) x += String(offs[k]).padStart(10, '0') + ' 00000 n \n';
  put(enc(x + 'trailer\n<< /Size ' + (info + 1) + ' /Root 1 0 R /Info ' + info + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF\n'));
  const out = new Uint8Array(len); let o = 0;
  parts.forEach(b => { out.set(b, o); o += b.length; });
  out.pages = imgs.map(im => ({ img: im.url }));  // savePdf's preview
  return out;
}
/** Print. A badge is on paper for good, so it's made from what's true now, never from this screen's copy (11 Nov):
 *  1. anything typed and not saved yet is saved (typed, then Print straight away); one that won't save stops the print, by name;
 *  2. the list is fetched again (a number corrected, a name fixed or someone moved campaign on another phone since this page opened);
 *  3. a photo retaken since this phone got it is fetched again, and new artwork too. */
function badgePdf(kind) {
  if (S.bdPrinting) return;
  S.bdPrinting = true;
  const done = () => { S.bdPrinting = false; };
  toast('Checking the latest numbers and photos…');
  bdFlush().then(() => loadBadges(true)).then(() => {
    const stale = S.badges.rows.filter(r => bdKind(r) === kind && bdPicked(r) && r.has_photo && (!bdPhoto(r) || (r.photo_at || '') !== ((S.bdPhAt || {})[r.id] || '')));
    return stale.map(r => r.week_ending).filter((w, i, a) => a.indexOf(w) === i).reduce((ch, we) => ch.then(() => bdPhotos(we)), Promise.resolve());
  }).then(() => {
    // 4. each one's full-size photo (23 Nov), one at a time: a badge is never printed from the small copy when a full-size one exists
    const big = S.badges.rows.filter(r => bdKind(r) === kind && bdPicked(r) && r.photo_hd);
    if (big.length) toast('Getting ' + big.length + ' full-size photo' + (big.length === 1 ? '' : 's') + '…');
    return big.reduce((ch, r) => ch.then(() => hdPhoto(r, true)), Promise.resolve());
  }).then(() => { done(); if (S.view !== 'badges') return; render(true); badgePdfNow(kind); }, e => { done(); toast(e.message); });
}
function badgePdfNow(kind) {
  const d = S.badges; if (!d) return;
  const list = d.rows.filter(r => bdKind(r) === kind && bdPicked(r)).sort((a, b) => a.day1_date.localeCompare(b.day1_date) || a.full_name.localeCompare(b.full_name));
  if (!list.length) return toast('Tick who to print first.');
  const bad = list.filter(r => !bdFilled(r) || !bdPhoto(r) || bdDupOf(r));
  if (bad.length) return toast(firstNamesOf(bad) + ': ' + (bad.some(r => !bdFilled(r)) ? 'numbers missing' : bad.some(bdDupOf) ? 'the same number as someone else' : 'photo still loading or missing') + '.');
  toast('Making the badges…');
  const label = { hf: 'HelloFresh', tmm: 'TMM', ndcs: 'NDCS' }[kind], t = S.me.today, name = label + ' badges ' + t.slice(8, 10) + '.' + t.slice(5, 7) + '.' + t.slice(0, 4);
  Promise.all([badgeAssets(), Promise.all(list.map(r => bdFace(r, kind === 'tmm')))]).then(r => {
    const art = r[0];
    if (!(kind === 'hf' ? art.hf && art.hfBack : art[kind])) throw new Error('The ' + BADGE_LABEL[kind] + ' badge artwork isn\'t in yet. Add it from the file first.');
    const bytes = pdfImageFile(badgePages(kind, r[0], list, r[1]), name);
    bytes.onShare = () => call('badgesPrinted', { ids: list.map(x => x.id), kind: kind }).then(x => {
      list.forEach(row => { const cur = bdRowOf(row.id) || row; cur.badge_printed_at = x.at; cur.badge_printed_by = x.by; if (S.bdPick) delete S.bdPick[row.id]; });
      const again = k => { if (S.view !== 'badges') return; if (document.querySelector('.sheet-back') && k < 20) return setTimeout(() => again(k + 1), 250); render(true); };
      again(0);  // once the preview has closed
    }).catch(() => {});
    savePdf(bytes, name + '.pdf');
  }).catch(e => toast(e.message));
}
function firstNamesOf(l) { const n = l.map(r => r.full_name.split(' ')[0]); return n.length > 3 ? n.slice(0, 3).join(', ') + ' +' + (n.length - 3) : n.join(', '); }

// ───── Alerts check (admin): is everyone actually getting their alerts? ─────
function viewAlerts() {
  const id = S.viewId;
  paint('Alerts check', '<p class="hint">Asking OneSignal about everyone\'s phone…</p>' + skeleton(5), false, true);
  call('alertsCheck').then(r => { if (S.viewId === id) drawAlerts(r); }).catch(e => {
    if (S.viewId !== id) return;
    paint('Alerts check', '<div class="err">' + h(/Unknown action/.test(e.message) ? 'Paste the new Google code (Code.gs) into Apps Script first, then open this again.' : e.message) + '</div>', false, true);
  });
}
function drawAlerts(r) {
  const P = r.people, on = P.filter(p => p.status === 'on'), off = P.filter(p => p.status !== 'on');
  const neverIn = off.filter(p => !p.logins).length;
  const pill = p => p.status === 'on' ? '<span class="pill green">✅ Alerts on</span>'
    : !p.logins ? '<span class="pill red">Never logged in</span>'
    : p.status === 'off' || p.status === 'never' ? '<span class="pill amber">Logged in · alerts off</span>'
    : '<span class="pill">Can\'t check' + (p.note ? ' · ' + h(p.note) : '') + '</span>';
  // What their own phone says (18 Dec): why it isn't getting alerts, and what they do about it
  const SAID_FIX = { old: 'They delete the icon and add the app again from Safari (the banner on their phone has the steps).', browser: 'They open the app from their Home Screen icon, not from a link.',
    blocked: 'They switch notifications back on for the app in their phone\'s Settings (the banner has the steps).', off: 'They tap 🔔 Turn on in the app.',
    error: 'They close the app fully and open it again; still there, they send you a screenshot of the Alerts line under their initials.' };
  const fine = st => st === 'on' || st === 'elsewhere';
  const said = p => p.said && !fine(p.said.state) ? '<div class="small asaid" data-said="' + h(p.said.state) + '">📱 Their phone says: <b>' + h(p.said.says) + '</b> (' + h(p.said.where) + ', ' + h(fmtTs(p.said.at)) + ')' +
    (p.said.why ? ': ' + h(p.said.why) : '') + '. ' + h(SAID_FIX[p.said.state] || '') + '</div>' : '';
  const how = p => (p.status === 'on' ? '📲 ' + h(p.devices || 'phone') + (p.phones > 1 ? ' (' + p.phones + ')' : '') + (p.last_active ? ' · last opened ' + h(fmtTs(p.last_active)) : '')
    : '✉️ Gets alerts by email instead: ' + h(p.email)) + said(p);
  const row = p => '<div class="trow"><span class="av co-' + h(p.company) + '">' + h(initials(p.name)) + '</span><div class="main"><div class="name">' + h(p.name) + ' <span class="co ' + h(p.company) + '">' + h(p.company) + '</span></div>' +
    '<div class="sub">' + how(p) + '</div><div class="pills">' + pill(p) + '</div></div>' +
    (p.status === 'on' ? '<button class="btn ghost sm" data-test="' + h(p.id) + '">Test</button>' : '') + '</div>';
  // Everyone whose phone says something's wrong, whatever OneSignal thinks (it can still count an old icon's phone as on)
  const why = {}; P.forEach(p => { if (p.said && !fine(p.said.state)) why[p.said.says] = (why[p.said.says] || 0) + 1; });
  const whyLine = Object.keys(why).sort((a, b) => why[b] - why[a]).map(k => why[k] + ' ' + k).join(' · ');
  const sys = [
    whyLine ? '📱 What their phones say: ' + h(whyLine) : '',
    r.push ? (r.pushError ? '⚠️ Phone alerts: couldn\'t reach OneSignal (' + h(r.pushError) + ')' : '✅ Phone alerts: connected (OneSignal)') : '❌ Phone alerts: OneSignal keys missing in Script properties. Everyone gets email only.',
    r.mailLeft < 0 ? '' : (r.mailLeft >= 50 ? '✅' : '⚠️') + ' Email backup: ' + r.mailLeft + ' emails left today',
    r.timersMissing.length ? '❌ Scheduled alerts not running: ' + h(r.timersMissing.join(', ')) + '. In Apps Script, run <b>setup</b> once.' : '✅ Scheduled alerts running (check-in, 12:00 thank-yous, 18:00 + Friday round-ups)',
    r.lastDigest ? '🗓️ Last round-up sent: ' + h(fmt(r.lastDigest)) : '',
  ].filter(String);
  const page = paint('Alerts check',
    '<div class="card"><div class="display" style="font-size:22px">' + on.length + ' of ' + P.length + ' get alerts on their phone</div>' +
    '<p class="hint" style="margin:6px 0 0">' + (off.length ? off.length + ' don\'t' + (neverIn ? ' (' + neverIn + ' have never logged in)' : '') + ': their alerts go to email, which is slower and easy to miss.' : 'Everyone is set up 🎉') + '</p>' +
    '<div class="achk">' + sys.map(x => '<div>' + x + '</div>').join('') + '</div></div>' +
    (off.length ? '<button class="btn block" id="setupMail">📧 Email setup steps to the ' + off.length + ' not set up</button>' : '') +
    (on.length ? '<button class="btn ghost block" id="testAll" style="margin-top:8px">🔔 Send a test alert to the ' + on.length + ' who are on</button>' : '') +
    '<div id="ares"></div>' +
    (off.length ? '<div class="datehead">Not getting phone alerts (' + off.length + ')</div><div class="list alist">' + off.map(row).join('') + '</div>' : '') +
    (on.length ? '<div class="datehead">Alerts on (' + on.length + ')</div><div class="list alist">' + on.map(row).join('') + '</div>' : '') +
    '<p class="hint">New people get the setup steps by email automatically when you add them.</p>', false, true);
  const res = page.querySelector('#ares');
  const test = (ids, btn) => {
    busy(btn, true, 'Sending…');
    call('testAlert', { ids: ids }).then(t => {
      busy(btn, false);
      res.innerHTML = '<div class="flag green">📲 Test reached: ' + (h(t.reached.join(', ')) || 'nobody') + '</div>' + (t.missed.length ? '<div class="flag amber">Didn\'t reach: ' + h(t.missed.join(', ')) + '</div>' : '') +
        '<p class="hint">Ask them: did it buzz? If not, their phone is blocking it: Settings → Notifications → the app → Allow.</p>';
    }).catch(e => { busy(btn, false); toast(e.message); });
  };
  const sm = page.querySelector('#setupMail');
  if (sm) sm.onclick = () => {
    busy(sm, true, 'Sending…');
    call('sendSetupEmails', { ids: off.map(p => p.id) }).then(t => {
      sm.outerHTML = '<div class="flag green">📧 Setup steps sent to ' + t.sent.length + ': ' + h(t.sent.map(n => n.split(' ')[0]).join(', ')) + '</div>' + (t.failed.length ? '<div class="flag red">Couldn\'t email: ' + h(t.failed.join(', ')) + '</div>' : '');
    }).catch(e => { busy(sm, false); toast(e.message); });
  };
  const ta = page.querySelector('#testAll'); if (ta) ta.onclick = () => test(on.map(p => p.id), ta);
  page.querySelectorAll('[data-test]').forEach(b => { b.onclick = () => test([b.dataset.test], b); });
}

function viewSlideQR() {
  const L = S.me.links;
  const card = (url, title, cap, col, file, where) => {
    const png = slideQR(url, title, cap, col);
    return '<div class="card qrcard"><h2>' + h(where) + '</h2><img src="' + png + '" alt="' + h(title) + ' QR">' +
      '<div class="row" style="justify-content:center;margin-top:10px"><a class="btn sm" href="' + png + '" download="' + file + '">⬇️ Download PNG</a></div>' +
      '<p class="small muted" style="word-break:break-all">' + h(url) + '</p></div>';
  };
  paint('Slide QR codes', '<p class="hint">These never change. Put them on the presentation once and you\'re done.</p>' +
    card(L.checkin, 'SCAN TO CHECK IN', QR_CAPTIONS.checkin, '#F15A24', 'qr-1-checkin.png', '1 · First slide: Check-in') +
    card(L.eval, 'SCAN FOR YOUR EVALUATION', QR_CAPTIONS.eval, '#2FB5C0', 'qr-2-evaluation.png', '2 · Last slide: Evaluation') +
    '<p class="hint">If Download doesn\'t work on your phone, press and hold the image → Save.</p>', false, true);
}

// ───── Candidate snapshot (the one page) ─────
const TAGS = ['Sales experience', 'Customer service exp', 'Confident', 'Quiet', 'Great energy', 'Holiday booked', 'Leadership potential', 'Future owner'];

function viewCandidate(id) {
  const c = findCand(id);
  if (c) {
    renderCandidate(c);
    const vid = S.viewId;
    call('getCandidate', { id: id }).then(x => {
      if (pendingIds().indexOf(id) >= 0 || JSON.stringify(x) === JSON.stringify(c)) return;
      const d = S.data[x.week_ending]; if (d) { const i = d.items.findIndex(y => y.id === x.id); if (i >= 0) d.items[i] = x; }
      saveCache();
      // Something changed on Google's side: show it once the screen is calm, unless they've started changing the page
      if (isTyping() || S.candDirty === id) return;
      whenCalm('cand', () => { if (S.viewId === vid && S.candDirty !== id && !isTyping()) renderCandidate(findCand(id) || x, true); });
    }).catch(() => {});
    return;
  }
  paint('', skeleton(3), false, true);
  const vid = S.viewId;
  const need = isAdmin() && !S.users ? call('listUsers').then(r => { S.users = r.users; }) : Promise.resolve();
  Promise.all([call('getCandidate', { id: id }), need]).then(([x]) => { if (S.viewId === vid) renderCandidate(x); })
    .catch(e => { if (S.viewId === vid) paint('', '<div class="err">' + h(e.message) + '</div>', false, true); });
}
/** Same as the Google code's: lower case, letters and single spaces only ("  Hasini!" → "hasini"). */
/** "SIMILAR|id|name|company" from saveUser: someone nearly the same is already on the team. */
function similarOf(msg) { const m = /^SIMILAR\|([^|]*)\|([^|]*)\|([^|]*)(?:\|([^|]*))?$/.exec(String(msg || '')); return m ? { id: m[1], name: m[2], company: m[3], via: m[4] || '' } : null; }
/** Adding someone who's already on the team (Angad, 30 Oct: Shiloh Fisher was added with a typo in her email, Martin Little by name
 *  only, and "Add a person" just said "already on the team"): the one on file, or null. Same name, or the near one saveUser found. */
function onFile(msg, name) {
  const sim = similarOf(msg);
  if (sim) return (S.users || []).filter(o => o.id === sim.id)[0] || null;
  return /is already on the team/.test(String(msg || '')) ? (S.users || []).filter(o => normName(o.name) === normName(name))[0] || null : null;
}
/** The same, after fetching the team list again if this phone's copy doesn't have them yet (someone else added them: Jess added
 *  Shiloh on her phone, Angad tried on his). */
function findOnFile(msg, name) {
  const o = onFile(msg, name);
  if (o || !/is already on the team/.test(String(msg || ''))) return Promise.resolve(o);
  return call('listUsers').then(r => { S.users = r.users; saveCache(); return onFile(msg, name); }).catch(() => null);
}
/** What saving the typed details over the one on file would change, in words ("email shh… → shy…", "+ Availability"). */
const ROLE_LABEL = { booker: 'Booker', presenter: 'Presenter', admin: 'Admin', availability: 'Availability' };
function fileChanges(o, t) {
  const out = [], em = String(t.email || '').trim().toLowerCase(), was = String(o.email || '').toLowerCase();
  if (em && em !== was) out.push('email ' + (was ? h(was) + ' → ' : '') + '<b>' + h(em) + '</b>');
  if (t.company && t.company !== o.company) out.push(h(o.company) + ' → <b>' + h(t.company) + '</b>');
  const r0 = o.roles || [], r1 = t.roles || [];
  r1.filter(r => r0.indexOf(r) < 0).forEach(r => out.push('+ ' + ROLE_LABEL[r]));
  r0.filter(r => r1.indexOf(r) < 0).forEach(r => out.push('− ' + ROLE_LABEL[r]));
  if (t.active && !o.active) out.push('access back on');
  (t.aliases || []).filter(a => !(o.aliases || []).some(b => normName(b) === normName(a))).forEach(a => out.push('other name "' + h(a) + '"'));
  return out;
}
/** The one on file with the typed details: their email if one was typed (else the one on file), the company, access and other
 *  names typed, and the name on file (a near spelling becomes one of their other names, so its check-ins are credited too). */
function fileMerge(o, t) {
  const al = (o.aliases || []).slice();
  (t.aliases || []).concat(normName(t.name) !== normName(o.name) ? [t.name.trim()] : []).forEach(a => { if (a && !al.some(b => normName(b) === normName(a))) al.push(a); });
  return { id: o.id, name: o.name, email: String(t.email || '').trim() || o.email || '', company: t.company || o.company, roles: (t.roles || []).length ? t.roles : o.roles,
    active: t.active || o.active, aliases: al };
}
function similarText(sim) { return sim.via ? '"' + h(sim.via) + '" is one of <b>' + h(sim.name) + '</b>\'s other names (' + h(sim.company) + ').' : '<b>' + h(sim.name) + '</b> (' + h(sim.company) + ') is already on the team.'; }
function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function saved(nc, msg) { upsert(nc); toast(msg); if (S.view === 'cand' && S.params.id === nc.id) renderCandidate(nc, true); }

// ───── Instant saves: change shows straight away, syncs in the background, retries when signal returns ─────
// Never lost without a word (22 Dec 2026: Angad's outcome changes all day never reached the server, with "Outcome saved ✓" on screen
// and nothing to say they hadn't gone). The queue lives in memory too whenever the phone's storage refuses it (full: store.set fails
// silently, so the change went nowhere); a send that never answers is given up on after FLUSH_STUCK_MS and tried again; anything
// still not sent after STUCK_MS with signal shows a bar with "Send now", and the phone tells the office once (outboxStuck).
let FLUSHING = false;
var FLUSH_AT = 0, FLUSH_ERR = '', OUTBOX_MEM = null, FLUSH_STUCK_MS = 60000, STUCK_MS = 60000;  // var: the top bar reads them from the first paint
function outbox() { return OUTBOX_MEM ? OUTBOX_MEM.slice() : (store.get('outbox') || []); }
function setOutbox(q) {
  const put = () => { localStorage.setItem('lr_outbox', JSON.stringify(q)); OUTBOX_MEM = null; };
  try { put(); } catch (e) {
    try { localStorage.removeItem('lr_cache'); put(); } catch (e2) { OUTBOX_MEM = q.slice(); }  // the cache only opens the app faster: make room, else keep it in memory
  }
  showPending();
}
/** One change off the queue: this one, wherever it now sits (a send given up on can still answer later). */
function dropOp(op) { const q = outbox(), i = q.findIndex(o => o.t === op.t && o.action === op.action && o.id === op.id); if (i >= 0) { q.splice(i, 1); setOutbox(q); } }
/** The oldest change still waiting, if it's waited STUCK_MS with signal: the bar and the report go by it. */
function stuckOp() { const op = outbox()[0]; return op && navigator.onLine && Date.now() - op.t > STUCK_MS ? op : null; }
function pendingIds() { return outbox().map(o => o.id); }
function whenNotTyping(fn) {
  const later = () => setTimeout(() => { if (!isTyping()) { document.removeEventListener('focusout', later); fn(); } }, 50);
  document.addEventListener('focusout', later);
}
function isTyping() { return document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName); }
function londonNow() {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date()).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
}
function showPending() {
  const n = outbox().length;
  const el = document.getElementById('sync'); if (el) el.classList.toggle('on', S.syncing > 0 || n > 0);
  refreshBars();
}
function queueSave(action, payload, local, msg) {
  local._pending = true;
  chaseKeep(local);
  const d = S.data[local.week_ending];
  if (d) { const i = d.items.findIndex(x => x.id === local.id); if (i >= 0) d.items[i] = local; else d.items.push(local); }
  saveCache();
  setOutbox(outbox().concat([{ action: action, payload: payload, id: local.id, t: Date.now() }]));
  toast(msg);
  if (S.view === 'cand' && S.params.id === local.id) renderCandidate(local, true);
  flush();
}
function flush() {
  if (FLUSHING && Date.now() - FLUSH_AT > FLUSH_STUCK_MS) FLUSHING = false;  // a send that never answered: try again (its late answer only takes its own change off)
  if (FLUSHING || !S.token) return;
  const op = outbox()[0]; if (!op) return;
  FLUSHING = true; FLUSH_AT = Date.now();
  const at = FLUSH_AT, mine = () => FLUSHING && FLUSH_AT === at;
  call(op.action, op.payload).then(nc => {
    dropOp(op);
    if (!mine()) return;  // given up on and sent again meanwhile: that send carries on
    FLUSHING = false; FLUSH_ERR = '';
    if (pendingIds().indexOf(nc.id) < 0) {
      upsert(nc);
      const show = () => {
        if (S.view === 'cand' && S.params.id === nc.id) { if (S.candDirty !== nc.id) renderCandidate(findCand(nc.id) || nc, true); }
        else if (['today', 'mine', 'all'].indexOf(S.view) >= 0) render(true);  // the "⏳ Syncing" tag on the card goes away
      };
      whenCalm('saved:' + nc.id, show);
    }
    flush();
  }, err => {
    if (!mine()) return;
    FLUSHING = false; FLUSH_ERR = String(err.message || '');
    if (err.retry || /connection|network|fetch/i.test(err.message)) { showPending(); return; }  // no signal or Google busy: keep it, retry on the next tick
    dropOp(op);
    toast('Not saved: ' + err.message);
    call('getCandidate', { id: op.id }).then(nc => { upsert(nc); if (S.view === 'cand' && S.params.id === nc.id) renderCandidate(nc, true); }).catch(() => {});
    flush();
  });
}
window.addEventListener('online', () => flush());

function brandOf(c) { return brandCo(c) === 'JUSS' ? 'JUSS Marketing' : 'LINK Marketing'; }
/** A mobile with its country code, digits only: 07… is the UK's (44…); +353… or 00353… (kept as Hyrre gave it) is its own. */
function intlNo(mobile) { const m = String(mobile || '').replace(/[^\d+]/g, ''); return m.charAt(0) === '+' ? m.slice(1).replace(/\D/g, '') : m.slice(0, 2) === '00' ? m.slice(2) : m.charAt(0) === '0' ? '44' + m.slice(1) : m; }
function waUrl(mobile, text) { return 'https://wa.me/' + intlNo(mobile) + '?text=' + encodeURIComponent(text); }
/** A laptop or desktop computer: not a phone or tablet, no touch screen. */
const IS_DESKTOP = !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) && !(navigator.maxTouchPoints > 0);
// WhatsApp on a computer (the Windows / Mac app) turns the emojis in a pre-filled message into "�" (Angad, 23 Oct: Jake's
// confirmation, sent from the laptop). Pasted, they arrive fine. So on a computer a WhatsApp button copies the message and
// opens the chat empty: paste it in (Ctrl+V). On a phone nothing changes.
const PASTE_KEYS = /Mac/.test(navigator.platform || navigator.userAgent) ? '⌘V' : 'Ctrl+V';
/** Said next to the WhatsApp button on a computer, before it's pressed: the chat opens empty, paste the message in. */
function deskPasteNote() {
  return IS_DESKTOP ? '<p class="hint deskpaste">💻 On a computer, 💬 WhatsApp opens the chat <b>empty</b> with the message copied: click the message box, press <b>' + PASTE_KEYS + '</b>, then Send.</p>' : '';
}
/** And after it's pressed, on screen until closed: the 2-second toast had gone by the time they were looking at an empty
 *  chat (Angad, 23 Oct: "sent the confirmation on WhatsApp and the whole details are wiped off"). */
function pasteBar() {
  let bar = document.getElementById('pastebar');
  if (!bar) { bar = document.createElement('div'); bar.id = 'pastebar'; bar.className = 'pastebar'; bar.setAttribute('role', 'status'); document.body.appendChild(bar); }
  bar.innerHTML = '<span>📋 <b>Message copied.</b> In WhatsApp, click the message box, press <b>' + PASTE_KEYS + '</b>, then Send.</span><button type="button" class="btn sm">Got it</button>';
  bar.hidden = false;
  bar.querySelector('button').onclick = () => { bar.hidden = true; };
  clearTimeout(pasteBar._t); pasteBar._t = setTimeout(() => { bar.hidden = true; }, 180000);
}
document.addEventListener('click', e => {
  if (!IS_DESKTOP) return;
  const a = e.target.closest && e.target.closest('a[href^="https://wa.me/"]'); if (!a) return;
  const full = a.getAttribute('href'), m = /^(https:\/\/wa\.me\/[^?]*)\?text=(.*)$/.exec(full); if (!m) return;
  copyText(decodeURIComponent(m[2]), 'the message: paste it into WhatsApp (' + PASTE_KEYS + ')');
  pasteBar();
  a.setAttribute('href', m[1]);
  setTimeout(() => a.setAttribute('href', full), 1500);  // the button keeps its message for next time
}, true);
// ───── Not on WhatsApp: the same message by text (from the sender's own phone) or email ─────
/** WhatsApp's *bold* stars would show as stars in a text or email. */
function plainMsg(text) { return String(text).replace(/\*([^*\n]+)\*/g, '$1'); }
function smsUrl(mobile, text) { return 'sms:+' + intlNo(mobile) + (IS_IOS ? '&' : '?') + 'body=' + encodeURIComponent(plainMsg(text)); }
function mailUrl(email, subject, text) { return 'mailto:' + email + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(plainMsg(text)); }
/** Once someone has texted or emailed them (= not on WhatsApp), every message to them goes by text. */
function msgUrl(c, text) { return c.no_whatsapp ? smsUrl(c.mobile, text) : waUrl(c.mobile, text); }
function chanName(c) { return c.no_whatsapp ? 'Text' : 'WhatsApp'; }
const MSG_SUBJECT = {
  thanks: c => 'Thanks for coming in today – ' + brandOf(c),
  offer: c => 'You\'re in! BA Academy Day 1 – ' + brandOf(c),
  noanswer: c => 'We tried calling you – ' + brandOf(c),
  thinking: c => 'Speak soon – ' + brandOf(c),
};
/** The big send button (WhatsApp; text once they're known not to be on it) + "Not on WhatsApp? 📱 Text · ✉️ Email" under it. */
function sendButtons(c, kind, label, text) {
  if (canPickBrand() && BRAND_KINDS.indexOf(kind) >= 0) return brandSend(c, kind);
  const sms = !!c.no_whatsapp;
  const link = (via, href, inner, cls) => '<a' + (cls ? ' class="' + cls + '"' : '') + ' target="_blank" rel="noopener" data-kind="' + kind + '" data-via="' + via + '" href="' + h(href) + '">' + inner + '</a>';
  const main = sms ? link('sms', smsUrl(c.mobile, text), '📱 ' + label.replace(/^\S+\s/, '') + ' by text', 'btn sms block')
    : link('whatsapp', waUrl(c.mobile, text), label, 'btn wa block');
  return main + '<div class="altsend"><span>' + (sms ? '📵 Not on WhatsApp' : 'Not on WhatsApp?') + '</span>' +
    (sms ? link('whatsapp', waUrl(c.mobile, text), '💬 WhatsApp') : link('sms', smsUrl(c.mobile, text), '📱 Text')) +
    (c.email ? link('email', mailUrl(c.email, MSG_SUBJECT[kind](c), text), '✉️ Email') : '') + '</div>' + (sms ? '' : deskPasteNote());
}

const HEART = { LINK: '🧡', JUSS: '🧡💙' };
function heartOf(c) { return HEART[brandCo(c)]; }
function msgThanks(c) {
  const co = brandCo(c), mag = MAGAZINES[co];
  if (c.non_qual) return msgThanksNonQual(c);
  // No hearts in the thank-you, from anyone (Angad, 22 Oct)
  return 'Hey ' + c.first_name + '! 👋\n\n' +
    'Thanks for coming through for your *Appointment Presentation* today in association with *' + brandOf(c) + '* 🙌\n' +
    'We loved meeting you in person.\n\n' +
    '📲 *What happens next*\n' +
    'Our Team will contact you at the latest by *close of business on Friday 6PM* about your next steps.\n' +
    'Keep your phone close! 👀\n\n' +
    '📖 *While you wait*, flick through the *' + mag.title + '* 👇\n' +
    mag.url + '\n\n' +
    '*' + thanksSigner(c) + '*, on behalf of ' + co + ' Marketing recruitment team';
}
/** Non-qualifier's thank-you: honest about why we can't take them on (no "next steps by Friday"), and an open door to come back. */
function msgThanksNonQual(c) {
  const co = brandCo(c), mag = MAGAZINES[co];
  const why = /^Under 18/.test(c.non_qual)
    ? ['To join us as a Brand Ambassador you need to be *18 or over*, so we can\'t take you on just yet.', 'When you turn 18']
    : /^Visa expired/.test(c.non_qual)
      ? ['The visa expiry date you gave us has passed, so we can\'t take you on right now.', 'Once your visa is renewed']
      : ['Our Brand Ambassador role is *self-employed*, and your current visa or status doesn\'t allow self-employed work, so we can\'t take you on right now.', 'If your status changes'];
  return 'Hey ' + c.first_name + '! 👋\n\n' +
    'Thanks for coming through for your *Appointment Presentation* today in association with *' + brandOf(c) + '* 🙌\n' +
    'It was great meeting you.\n\n' +
    why[0] + '\n\n' +
    '🔁 *' + why[1] + '*, message us here and we\'ll book you straight back in 💪\n\n' +
    '📖 In the meantime, flick through the *' + mag.title + '* 👇\n' +
    mag.url + '\n\n' +
    '*' + thanksSigner(c) + '*, on behalf of ' + co + ' Marketing recruitment team';
}
function msgNoAnswer(c) {
  const co = brandCo(c);
  return 'Hey ' + c.first_name + '! 👋' + heartOf(c) + '\n\n' +
    'We\'re contacting you with regards to the *Appointment Presentation* you came to in association with *' + brandOf(c) + '*.\n\n' +
    '📞 *We tried calling you*\n' +
    'Could you please *call or text me back on this number* so we can have a chat over the phone as soon as possible?\n\n' +
    'Speak soon! 🙌\n\n' +
    '*' + S.me.user.name + '*, on behalf of ' + co + ' Marketing recruitment team ' + heartOf(c);
}
/** "Thinking it over": thanks for the chat + the call-back time they asked for. Signed by the sender: it's their number they call back.
 *  "Call back" (they were busy): sorry to catch them at a bad time + the time they picked. */
function msgThinking(c) {
  if (c.outcome === 'Call back') return 'Hey ' + c.first_name + '! 👋' + heartOf(c) + '\n\n' +
    'Sorry I caught you at a busy time. As agreed, I\'ll call you back ' + cbWhen(c.callback_at) + ' about the opportunity with *' + brandOf(c) + '* 📞\n\n' +
    'Free sooner, or easier another time? Just *call or text me on this number*.\n\n' +
    'Speak soon!\n\n' +
    '*' + S.me.user.name + '*, on behalf of ' + brandCo(c) + ' Marketing recruitment team ' + heartOf(c);
  return 'Hey ' + c.first_name + '! 👋' + heartOf(c) + '\n\n' +
    'Great speaking with you about the opportunity with *' + brandOf(c) + '* 🙌\n\n' +
    'Take your time to think it over. As agreed, I\'ll call you back ' + cbWhen(c.callback_at) + ' 📞\n\n' +
    'Any questions before then, or made your mind up? Just *call or text me on this number*.\n\n' +
    'Speak soon!\n\n' +
    '*' + S.me.user.name + '*, on behalf of ' + brandCo(c) + ' Marketing recruitment team ' + heartOf(c);
}
/** "18:00" → "6:00 PM" */
function fmt12(hm) { const H = +hm.slice(0, 2), M = hm.slice(3, 5); return ((H + 11) % 12 + 1) + ':' + M + ' ' + (H < 12 ? 'AM' : 'PM'); }
/** "*today at 6:00 PM*" / "*tomorrow at 12:00 PM*" / "on *Monday 19th October at 6:00 PM*" */
function cbWhen(ts) {
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d/.test(ts || '')) return '*very soon*';
  const today = londonNow().slice(0, 10), d = ts.slice(0, 10), at = ' at ' + fmt12(ts.slice(11, 16));
  return d === today ? '*today' + at + '*' : d === addDays(today, 1) ? '*tomorrow' + at + '*' : 'on *' + fmtOrd(d) + at + '*';
}
/** Short, scannable, one link. The link opens their personal page (schedule, poster, map, calendar, CONFIRM). */
function msgAcademy(c) {
  const juss = brandCo(c) === 'JUSS';
  const lines = [
    c.first_name.toUpperCase() + '!! 🎉 You\'re IN.',
    '',
    'Welcome to the *' + brandOf(c) + ' BA Academy* ' + heartOf(c),
    '',
    '📅 *Day 1: ' + fmt(c.academy_date) + ' · 1:30pm*',
    '📍 Automotive House, Slough (2 mins from the station)',
    '',
  ];
  const co = juss ? 'JUSS' : 'LINK';
  // Welcome link first: WhatsApp previews the first link, which is the poster card.
  if (c.welcome_url) lines.push('👇 Your Week 1 game plan + Sales Skill Ladder 📈 + tap *CONFIRM* to lock in your spot:', welcomeLink(c), '');
  if (PRE_COACHING[co]) lines.push('⚡ *Before Day 1:* complete your *Pre-Coaching Module* 👇', PRE_COACHING[co], '');
  lines.push('📘 *Read your ' + PLAYBOOKS[co][0] + '* so you walk in on Day 1 already knowing how we work 👇', PLAYBOOKS[co][1], 'First time? Tap *New BA – set up profile* to make your login 🔐', '');
  lines.push('🗺️ Find us on Google Maps:', OFFICES[co].maps, '');
  // The recruitment team sign with their own name, whichever company; anyone else: Jess (LINK) / Rubal (JUSS)
  const sign = (canPickBrand() ? '' : (S.me.signoff || {})[co]) || S.me.user.name.split(' ')[0];
  lines.push('🪪 Please bring your *digital photo ID* + your right-to-work share code', '', 'Let\'s get it 🔥', '– ' + sign + ', ' + brandOf(c));
  return lines.join('\n');
}


/** Outcome rules shared by the candidate page and the "Log outcome" sheet on the list. False (with the reason shown) if not ready. */
// ───── "Thinking it over": when they asked to be called back (a reminder comes at that time) ─────
function cbPicks() {
  const now = londonNow(), today = now.slice(0, 10), mins = +now.slice(11, 13) * 60 + +now.slice(14, 16), t = addDays(today, 1);
  const hm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const in1 = Math.ceil((mins + 60) / 15) * 15, out = [];
  if (in1 <= 21 * 60) out.push([today + ' ' + hm(in1), 'In 1 hour · ' + fmt12(hm(in1))]);
  if (mins < 17 * 60) out.push([today + ' 18:00', 'Today 6pm']);
  return out.concat([[t + ' 12:00', 'Tomorrow 12pm'], [t + ' 18:00', 'Tomorrow 6pm'], ['pick', 'Another day / time…']]);
}
function cbPicker(c) {
  const picks = cbPicks(), cur = wantsCb(c.outcome) ? c.callback_at || '' : '';
  const sel = !cur ? '' : picks.some(p => p[0] === cur) ? cur : 'pick', tmr = addDays(londonNow().slice(0, 10), 1);
  return '<label class="q">When did they ask us to call back?</label>' + chips('cb', picks, sel) +
    '<div class="cbpick"' + (sel === 'pick' ? '' : ' hidden') + '><input type="date" class="cbd" value="' + h(cur ? cur.slice(0, 10) : tmr) + '"><input type="time" class="cbt" value="' + h(cur ? cur.slice(11, 16) : '18:00') + '"></div>' +
    '<div class="help">🔔 You get a reminder on your phone at that time. Then send them the "speak soon" message with it.</div>';
}
function cbVal(root) {
  const v = chipVal(root, 'cb'); if (v !== 'pick') return v || '';
  const d = root.querySelector('.cbd').value, t = root.querySelector('.cbt').value;
  return d && t ? d + ' ' + t.slice(0, 5) : '';
}
function submitOutcome(c, payload, errEl) {
  if (!payload.outcome) { showErr(errEl, 'Choose an outcome.'); return false; }
  if (wantsCb(payload.outcome) && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(payload.callback_at || '')) { showErr(errEl, 'When did they ask us to call back? Pick a time.'); return false; }
  if (payload.outcome === 'Academy booked' && !/^\d{4}-\d{2}-\d{2}$/.test(payload.academy_date)) { showErr(errEl, 'Pick the BA Academy Day 1 date.'); return false; }
  if (payload.outcome === 'Academy booked' && payload.academy_date !== c.academy_date && academyBreak(payload.academy_date)) { showErr(errEl, academyBreakMsg(academyBreak(payload.academy_date))); return false; }
  if (payload.outcome === 'Academy booked' && isAdmin() && c.admin_check && !window.confirm('⛔ ' + c.first_name + ' declared an unspent conviction: the client won\'t badge them.\n\nBook Day 1 anyway? That counts as your approval.')) return false;
  const acad = payload.outcome === 'Academy booked' ? payload.academy_date : '';
  const now = londonNow();
  const local = Object.assign({}, c, {
    outcome: payload.outcome, academy_date: acad, outcome_notes: payload.outcome_notes, outcome_by: S.me.user.name, outcome_at: now,
    callback_at: wantsCb(payload.outcome) ? payload.callback_at : '',
    outcome_late: c.outcome_at ? c.outcome_late : (now > c.deadline ? 'TRUE' : ''),  // a change never turns an on-time outcome late (the server goes by the first one logged)
    academy_confirmed_at: acad === c.academy_date ? c.academy_confirmed_at : '',
    day1_status: acad === c.academy_date ? c.day1_status : '',
    admin_status: acad && (c.rag === 'R' || c.rag === 'W' || c.repeat_block || c.admin_check) && !isAdmin() && c.admin_status !== 'approved' ? 'pending' : (acad ? (c.admin_check && isAdmin() ? 'approved' : c.admin_status) : (c.admin_status === 'pending' ? '' : c.admin_status)),
  });
  queueSave('saveOutcome', payload, local, local.outcome_late && !c.outcome_at ? 'Saved — flagged late' : 'Outcome saved ✓');
  return true;
}

// ───── "Log outcome" sheet: straight from the list card, no need to open the candidate ─────
function closeSheet(now) {
  const b = document.querySelector('.sheet-back'); if (!b) return;
  document.body.style.overflow = '';
  if (now || REDUCED) { b.remove(); return; }
  b.querySelector('.sheet').classList.add('closing'); b.style.transition = 'opacity .22s'; b.style.opacity = '0';
  setTimeout(() => b.remove(), 230);
}
/** preset: an answer already picked (Chase's close-out buttons); Save still confirms it. */
function outcomeSheet(id, preset) {
  const c = findCand(id); if (!c) return;
  const sel = preset || c.outcome;
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Log the call outcome"><div class="grab"></div>' +
    '<div class="sheet-h">' + avatar(c) + '<div style="min-width:0"><div class="label muted">Log the call · ' + h(c.full_name) + '</div><div class="display">How did it go?</div></div></div>' +
    '<div id="sh">' + chips('outcome', S.me.outcomes, sel, true) +
    '<div id="sacad"' + (sel === 'Academy booked' ? '' : ' hidden') + '><label class="q">BA Academy Day 1 date</label><input type="date" id="sadate" value="' + h(c.academy_date || day1Default()) + '"></div>' +
    '<div id="scbk"' + (wantsCb(sel) ? '' : ' hidden') + '>' + cbPicker(c) + '</div>' +
    '<label class="q">Notes from the call</label><textarea id="sonotes" class="short" placeholder="Anything the team should know">' + h(c.outcome_notes) + '</textarea>' +
    '<div id="soerr"></div><button class="btn block" id="sosave" style="margin-top:14px">Save outcome</button>' +
    '<button class="btn ghost block" id="socancel" style="margin-top:8px">Cancel</button>' +
    '<p class="small muted center">Logging after ' + h(S.me.deadlineLabel || 'the deadline') + ' is allowed but shows as late.</p></div></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  const sh = back.querySelector('#sh');
  bindChips(sh, (n, v) => {
    if (n === 'outcome') { back.querySelector('#sacad').hidden = v !== 'Academy booked'; back.querySelector('#scbk').hidden = !wantsCb(v); }
    if (n === 'cb') sh.querySelector('.cbpick').hidden = v !== 'pick';
  });
  back.onclick = e => { if (e.target === back) closeSheet(); };
  back.querySelector('#socancel').onclick = () => closeSheet();
  back.querySelector('#sosave').onclick = () => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    const ok = submitOutcome(findCand(id) || c, { id: id, outcome: chipVal(sh, 'outcome'), academy_date: back.querySelector('#sadate').value, callback_at: cbVal(sh), outcome_notes: back.querySelector('#sonotes').value }, back.querySelector('#soerr'));
    if (ok) { closeSheet(); render(true); }
  };
}

// ───── After the presentation: Jess (LINK) and Rubal (JUSS) thank every appointment, whoever booked them ─────
/** Today's button: "send yours" for Jess / Rubal, "sent or not" for everyone else on Today. */
function thanksButton(items) {
  items = items.filter(c => c.rag !== 'W');  // no thank-you for a walk out
  if (!items.length) return '';
  const mine = items.filter(mineToThank), sentN = l => l.filter(c => c.thanks_sent_at).length;
  if (mine.length) return sentN(mine) < mine.length
    ? '<button class="btn wa block" id="thanksAll" style="margin-bottom:10px">💬 Your thank-you messages · ' + sentN(mine) + ' of ' + mine.length + ' sent</button>'
    : '<button class="btn ghost block" id="thanksAll" style="margin-bottom:10px">✅ Your thank-you messages · all ' + mine.length + ' sent</button>';
  const parts = ['LINK', 'JUSS'].map(co => { const l = items.filter(c => thanksCo(c) === co); return l.length ? co + ' ' + sentN(l) + '/' + l.length + ' (' + h(thanksName(co).split(' ')[0]) + ')' : ''; }).filter(String);
  return '<button class="btn ghost block' + (sentN(items) < items.length ? ' tpend' : '') + '" id="thanksAll" style="margin-bottom:10px">' + (sentN(items) < items.length ? '💬' : '✅') + ' Thank-yous sent · ' + parts.join(' · ') + '</button>';
}
function thanksSheet() {
  const d = S.data[weekEndingOf(S.day)];
  const all = d ? d.items.filter(c => c.attended_date === S.day && c.rag !== 'W').sort((a, b) => a.created_at.localeCompare(b.created_at)) : [];  // no thank-you for a walk out
  const sender = canThank(), own = all.filter(mineToThank), other = all.filter(c => !mineToThank(c));
  const items = sender ? own.concat(other) : all;
  const otherCo = ['LINK', 'JUSS'].filter(co => myThanks().indexOf(co) < 0)[0];
  closeSheet(true);
  const back = document.createElement('div');
  back.className = 'sheet-back';
  const sent = c => '<span class="pill green">✓ Sent ' + h(String(c.thanks_sent_at).slice(11, 16)) + (!c.thanks_by || c.thanks_by === S.me.user.name ? '' : ' · ' + h(String(c.thanks_by).split(' ')[0])) + '</span>';
  const who = co => '<b>' + h(thanksName(co)) + '</b> (' + co + ')';
  // 💬 WhatsApp and 📱 Text on every row (sendPair)
  const tsend = c => {
    // The recruitment team: LINK and JUSS buttons, one tap each
    if (canPickBrand()) {
      const via = chanOf(c);
      return '<span class="tsend"><span class="copair">' + coPair(c).map(co => '<a class="cosm ' + co + coAlt(c, co) + '"' + coTitle(c, co) + ' data-thanks="' + h(c.id) + '" data-co="' + co + '" data-via="' + via + '" href="' + h(brandUrl(c, 'thanks', via, co)) + '" target="_blank" rel="noopener">' + (via === 'sms' ? '📱 ' : '') + co + '</a>').join('') + '</span>' +
        // How the LINK / JUSS buttons send: the same two words as everywhere, the one in use lit
        '<span class="chansw">' + [['whatsapp', 'WhatsApp'], ['sms', 'Text']].map(x => '<button type="button" class="' + (via === x[0] ? 'on' : '') + '" data-chan="' + x[0] + '" data-for="' + h(c.id) + '">' + x[1] + '</button>').join('') + '</span></span>';
    }
    return sendPair('data-thanks="' + h(c.id) + '"', c.mobile, msgThanks(c), !!c.no_whatsapp);
  };
  const coTag = c => '<span class="co ' + brandCo(c) + '">' + brandCo(c) + '</span>';
  back.innerHTML = '<div class="sheet" role="dialog" aria-label="Thank-you messages"><div class="grab"></div>' +
    '<div class="sheet-h"><div><div class="label muted">After the presentation</div><div class="display">' + (sender ? 'Thank everyone 💬' : 'Thank-yous 💬') + '</div></div></div>' +
    '<p class="hint" style="margin-top:-6px">' + (sender
      ? (myThanks().length
        ? 'Your ' + myThanks().join(' + ') + ' appointments first, whoever booked them' + (otherCo && other.length ? ', then ' + otherCo + ' (' + h(thanksName(otherCo).split(' ')[0]) + '\'s): you can send those too' : '')
        : 'Every appointment today, LINK and JUSS, whoever booked them') +
        '. Each one opens with the message ready, signed by you. Tap, send it, come back, next one.' +
        (canPickBrand() ? ' The coloured button is the company they\'re joining; the plain one sends just that message as the other.' : '')
      : 'Sent by ' + who('LINK') + ' and ' + who('JUSS') + ' for every appointment. They get a reminder at 12:00.') + '</p>' +
    '<div class="list">' + items.map(c => (sender && own.length && other.length && c === other[0] ? '<div class="datehead">' + otherCo + ' · ' + h(thanksName(otherCo).split(' ')[0]) + ' usually sends these</div>' : '') + '<div class="trow" data-tr="' + h(c.id) + '">' + avatar(c) + '<div class="main"><div class="name">' + h(c.full_name) + '</div><div class="sub">' + coTag(c) + ' ' +
      (c.booker_name ? 'booked by ' + h(c.booker_name) : 'booker not confirmed') + '</div>' + (c.non_qual ? '<div class="sub nqsub">⛔ Non-qualifier message</div>' : '') + '</div>' +
      (c.thanks_sent_at ? sent(c) : sender ? tsend(c) : '<span class="pill amber">Not sent</span>') + '</div>').join('') + '</div>' +
    '<button class="btn ghost block" id="tdone" style="margin-top:14px">Done</button></div>';
  document.body.appendChild(back);
  document.body.style.overflow = 'hidden';
  back.onclick = e => { if (e.target === back) { closeSheet(); render(true); } };
  back.querySelector('#tdone').onclick = () => { closeSheet(); render(true); };
  // One listener for the whole list
  back.addEventListener('click', e => {
    const ch = e.target.closest('[data-chan][data-for]');
    if (ch) {  // 💬 WhatsApp | 📱 Text: how this row's LINK / JUSS buttons send
      (S.chan = S.chan || {})[ch.dataset.for] = ch.dataset.chan;
      const c1 = findCand(ch.dataset.for), ts = ch.closest('.tsend'); if (c1 && ts) ts.outerHTML = tsend(c1);
      return;
    }
    const a = e.target.closest('[data-thanks]'); if (!a) return;
    const c0 = findCand(a.dataset.thanks); if (!c0) return;
    const via = a.dataset.via || 'whatsapp', row = a.closest('.trow');
    const done = co => {
      let c = findCand(c0.id) || c0;
      oneOff(c, co);
      c = noteSent(c.id, 'thanks', via, co) || c;
      call('markSent', Object.assign({ id: c.id, kind: 'thanks', via: via }, co ? { co: co } : {})).then(() => sentDone(c.id, 'thanks'), e2 => { sentDone(c.id, 'thanks'); toast(e2.message); });
      setTimeout(() => {
        if (!row) return;
        const tag = row.querySelector('.co'); if (tag) tag.outerHTML = coTag(c);
        const ts = row.querySelector('.tsend'); if (ts) ts.outerHTML = sent(c);
      }, 300);  // after WhatsApp / Messages has opened
    };
    done(a.dataset.co || '');  // LINK / JUSS: the company they tapped
  });
}

// ───── Candidate page: summary on top, section tabs that stay pinned, the part you act on first ─────
function spy() {
  const bar = S.view === 'cand' && document.getElementById('jump'); if (!bar) return;
  const secs = Array.from(document.querySelectorAll('.csec')); if (!secs.length) return;
  let cur = secs[0];
  secs.forEach(s => { if (s.getBoundingClientRect().top <= 170) cur = s; });
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) cur = secs[secs.length - 1];
  let moved = null;
  bar.querySelectorAll('button').forEach(b => { const on = b.dataset.go === cur.id; if (on && !b.classList.contains('on')) moved = b; b.classList.toggle('on', on); });
  if (moved && (moved.offsetLeft < bar.scrollLeft || moved.offsetLeft + moved.offsetWidth > bar.scrollLeft + bar.clientWidth)) bar.scrollTo({ left: moved.offsetLeft - 16, behavior: REDUCED ? 'auto' : 'smooth' });
}
window.addEventListener('scroll', () => { if (!spy.raf) spy.raf = requestAnimationFrame(() => { spy.raf = 0; spy(); }); }, { passive: true });

/** Appointment feedback: the presenter's rating + notes (editable for presenters, read-only for everyone else). */
function presCard(c, canNotes) {
  const kv = (k, v) => v ? '<dt>' + h(k) + '</dt><dd>' + h(v) + '</dd>' : '';
  let pres = '<div class="card" id="pres">' + (c.booking_note ? '<div class="flag amber" style="margin-bottom:12px">📝 From the call: ' + h(c.booking_note) + '</div>' : '');
  if (canNotes) {
    pres += '<label class="q" style="margin-top:0">💬 Why work in sales?</label>' +
      '<textarea id="whynote" maxlength="300" class="short" placeholder="Type their answer, e.g. wants to earn on results, saving for a house">' + h(c.p_why_sales_note || c.p_why_sales) + '</textarea>' +
      '<label class="q">✨ Tell us something interesting about you</label>' +
      '<textarea id="interesting" maxlength="300" class="short" placeholder="Type their answer, e.g. plays semi-pro football">' + h(c.p_interesting) + '</textarea>' +
      '<label class="q">Rating</label><div class="rag"><button type="button" class="G' + (c.rag === 'G' ? ' on' : '') + '" data-r="G">Green</button>' +
      '<button type="button" class="A' + (c.rag === 'A' ? ' on' : '') + '" data-r="A">Amber</button><button type="button" class="R' + (c.rag === 'R' ? ' on' : '') + '" data-r="R">Red</button>' +
      // Left the presentation before the end (Angad, 20 Oct): no evaluation or call needed
      '<button type="button" class="W' + (c.rag === 'W' ? ' on' : '') + '" data-r="W">🚶 Walk out</button></div>' +
      '<div class="stars">' + [1, 2, 3, 4, 5].map(n => '<button type="button" data-s="' + n + '" class="' + (Number(c.stars) >= n ? 'on' : '') + '" aria-label="' + n + ' star' + (n > 1 ? 's' : '') + '">★</button>').join('') + '</div>' +
      '<label class="q">Quick tags</label><div class="chips" data-name="tags" data-multi="1">' + TAGS.map(t => '<button type="button" class="chip' + ((c.tags || '').split(', ').indexOf(t) >= 0 ? ' on' : '') + '" data-v="' + h(t) + '">' + h(t) + '</button>').join('') + '</div>' +
      '<label class="q">Other notes</label><textarea id="notes" placeholder="Anything else, e.g. done sales in Turkey, holiday in December">' + h(c.notes) + '</textarea>' +
      '<div id="perr"></div><div class="dock"><button class="btn block" id="savenotes">Save notes</button></div>' +
      '<p class="small muted center">' + (c.in_room ? '✅ In the room · ' : '') + (c.notes_at ? 'saved ' + fmtTs(c.notes_at) + ' by ' + h(c.presenter_name) : 'Rating them confirms they were in the room') + '</p>';
  } else {
    pres += (c.p_why_sales || c.p_why_sales_note || c.p_interesting
      ? '<div class="qa"><div class="qq">💬 Why work in sales?</div><div class="aa">' + (h(c.p_why_sales_note || c.p_why_sales) || '<span class="muted">—</span>') + '</div></div>' +
        '<div class="qa"><div class="qq">✨ Something interesting about them</div><div class="aa">' + (h(c.p_interesting) || '<span class="muted">—</span>') + '</div></div><hr>'
      : '') +
      '<dl class="kv">' + kv('In the room', c.in_room ? 'Yes' : noRating(c) ? 'No rating needed' : 'Not rated yet') + kv('Recommendation', { G: 'Green', A: 'Amber', R: 'Red', W: '🚶 Walked out' }[c.rag] || '') +
      kv('Stars', c.stars ? c.stars + ' / 5' : '') + kv('Tags', c.tags) + kv('Presenter', c.presenter_name) + '</dl>' +
      (c.notes ? '<p style="white-space:pre-wrap;margin-top:10px">' + h(c.notes) + '</p>' : '<p class="muted">No notes yet.</p>');
  }
  pres += '</div>';
  return pres;
}
function bindPres(c) {
  const st = { rag: c.rag, stars: Number(c.stars) || 0 }, was = { rag: st.rag || '', stars: st.stars };
  const presEl = document.getElementById('pres');
  bindChips(presEl);
  presEl.querySelectorAll('.rag button').forEach(b => { b.onclick = () => { st.rag = st.rag === b.dataset.r ? '' : b.dataset.r; presEl.querySelectorAll('.rag button').forEach(x => x.classList.toggle('on', x.dataset.r === st.rag)); }; });
  presEl.querySelectorAll('.stars button').forEach(b => { b.onclick = () => { st.stars = Number(b.dataset.s); presEl.querySelectorAll('.stars button').forEach(x => x.classList.toggle('on', Number(x.dataset.s) <= st.stars)); }; });
  document.getElementById('savenotes').onclick = () => {
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    // Only what you changed here: a rating someone gave meanwhile (a tap on the list) isn't wiped by this page's older copy
    const only = ['tags', 'notes'].concat((st.rag || '') !== was.rag ? ['rag'] : [], st.stars !== was.stars ? ['stars'] : []);
    const payload = { id: c.id, only: only, rag: st.rag || '', stars: st.stars, tags: chipVals(presEl, 'tags'), notes: document.getElementById('notes').value,
      why_note: document.getElementById('whynote').value, interesting: document.getElementById('interesting').value };
    const cur = findCand(c.id) || c;  // the latest copy on the phone
    const local = Object.assign({}, c, {
      rag: only.indexOf('rag') >= 0 ? payload.rag : cur.rag, stars: only.indexOf('stars') >= 0 ? (payload.stars ? String(payload.stars) : '') : cur.stars, tags: payload.tags.join(', '), notes: payload.notes,
      p_why_sales_note: payload.why_note, p_interesting: payload.interesting,
      in_room: (cur.in_room || c.in_room || payload.rag || payload.stars) ? 'TRUE' : '', presenter_id: S.me.user.id, presenter_name: S.me.user.name, notes_at: londonNow(),
    });
    queueSave('saveNotes', payload, local, 'Notes saved ✓');
  };
}
function renderCandidate(c, quiet) {
  S.candDirty = '';
  const canNotes = isPresenter();
  // A walk out: their booker sees them, but no call, messages or outcome (admins can, but never book them)
  const walk = c.rag === 'W', locked = walkLocked(c);
  const canOutcome = (isAdmin() || c.booker_id === S.me.user.id) && !locked;
  // Someone else's candidate (a presenter rating the room): who + appointment feedback, nothing else
  if (c.limited) {
    const lim = '<div class="profile">' + FX + avatar(c, 'xl') + '<h1>' + h(c.full_name) + '</h1>' +
      '<div class="muted small">Checked in ' + fmtTs(c.created_at) + (bookedBy(c, true) ? ' · ' + bookedBy(c, true) : '') +
        (c.company ? ' <span class="co ' + h(c.company) + '">' + h(c.company) + '</span>' : '') + '</div>' +
      '<div class="pills center-pills">' + statusPill(c) + (c._pending ? '<span class="pill">⏳ Syncing…</span>' : '') + '</div>' +
      '<p class="hint" style="margin:10px 0 0">🔒 Not your candidate: you can rate the room. Their answers and outcome stay with the person who booked them.</p></div>';
    paint(c.first_name, lim + '<section class="csec" id="sec-pres"><div class="section-h"><b>Appt feedback</b></div>' + presCard(c, canNotes) + '</section>', quiet, true);
    if (canNotes) bindPres(c);
    return;
  }
  // Non-qualifier: one clear banner instead of the separate under-18 / right-to-work flags
  const elig = f => c.non_qual && (f.text === 'Under 18' || /^Not eligible: |^Visa expired/.test(f.text));
  const nqBan = c.non_qual ? '<div class="flag red nq">⛔ Non-qualifier: ' + h(c.non_qual) + '<span>No evaluation form, doesn\'t count for the incentive, no outcome needed.</span></div>' : '';
  const flags = c.flags.filter(f => f.level === 'red' && !elig(f)).concat(c.flags.filter(f => f.level === 'amber'), c.flags.filter(f => f.level === 'green'));
  const kv = (k, v) => v ? '<dt>' + h(k) + '</dt><dd>' + h(v) + '</dd>' : '';
  const qa = (q, a) => '<div class="qa"><div class="qq">' + h(q) + '</div><div class="aa">' + (a ? h(a) : '<span class="muted">—</span>') + '</div></div>';
  const glance = (k, v, cls) => '<div class="evt' + (cls ? ' ' + cls : '') + '"><span>' + h(k) + '</span><b>' + (v ? h(v) : '<span class="muted">—</span>') + '</b></div>';
  // Each answer under the exact question the candidate was asked, not a short label (Angad, 22 Oct: the team couldn't
  // tell what "Door shut in face" or "Earned on results" had asked)
  const Q = k => (EVAL.find(e => e.k === k) || {}).t || k;
  const evalHtml = c.eval_at
    ? '<div class="evgrid"><div class="evt big"><span>' + h(Q('q1_excitement')) + '</span><b>' + h(c.q1_excitement || '—') + '</b><i>out of 10</i></div>' +
        glance(Q('q3_reason'), c.q3_reason) + glance(Q('q5_start_date'), c.q5_start_date ? fmt(c.q5_start_date) : '') +
        glance(Q('q6_days'), c.q6_days) + glance(Q('q7_commute'), c.q7_commute) +
        glance(Q('q4_situation'), c.q4_situation, c.q4_looking_for ? '' : 'full') + (c.q4_looking_for ? glance(Q('q4_looking_for'), c.q4_looking_for) : '') +
        glance(Q('q12_bdp_stage'), c.q12_bdp_stage, 'full') + '</div>' +
      qa(Q('q2_stood_out'), c.q2_stood_out) + qa(Q('q8_resilience'), c.q8_resilience) + qa(Q('q9_results_paid'), c.q9_results_paid) +
      (c.q9_results_detail ? qa(Q('q9_results_detail'), c.q9_results_detail) : '') +
      qa(Q('q10_door'), c.q10_door) + qa(Q('q11_coach'), c.q11_coach) +
      (c.q12_bdp_why ? qa(Q('q12_bdp_why'), c.q12_bdp_why) : '') +
      (isAdmin() ? qa(Q('q13_unspent') + ' (admin only)', c.q13_unspent) : '') + qa(Q('q14_questions'), c.q14_questions)
    : '<p class="muted">' + (c.non_qual ? 'Non-qualifier: no evaluation form.' : 'Not submitted yet.') + '</p>';
  const academyDefault = c.academy_date || day1Default();
  const offerReady = c.outcome === 'Academy booked' && c.admin_status !== 'pending' && c.admin_status !== 'rejected' && c.day1_status !== 'dropped';
  const waMain = canOutcome && offerReady ? msgUrl(c, msgAcademy(c)) : canThank() ? msgUrl(c, msgThanks(c)) : msgUrl(c, '');


  // Summary: who, how they did, one-tap contact
  const summary = '<div class="profile">' + FX + avatar(c, 'xl') + '<h1>' + h(c.full_name) + '</h1>' +
    '<div class="muted small">Attended ' + fmt(c.attended_date) + ' · ' + (c.booker_name ? 'booked by <b>' + h(c.booker_name) + '</b> <span class="co ' + h(c.company) + '">' + h(c.company) + '</span>' +
      (c.booker_typed && normName(c.booker_typed) !== normName(c.booker_name) ? ' <span class="small">(they said "' + h(c.booker_typed) + '")</span>' : '') : '<b>booker not confirmed</b>' + (c.booker_typed ? ' ("' + h(c.booker_typed) + '")' : '')) + '</div>' +
    joinLine(c) + presentedLine(c) + day1SentLine(c) +
    (c.stars ? '<div class="stars-lg">' + '★'.repeat(Number(c.stars)) + '<span>' + '★'.repeat(5 - Number(c.stars)) + '</span></div>' : '') +
    (c.p_interesting ? '<div class="icebreak">💡 ' + h(c.p_interesting) + '</div>' : '') +
    '<div class="pills center-pills">' + nqPill(c) + statusPill(c) + (c._pending ? '<span class="pill">⏳ Syncing…</span>' : '') + '</div>' +
    (locked ? '' : '<div class="actions"><a href="tel:' + h(c.mobile) + '">' + icon('phone') + '<span>Call</span></a>' +
    '<a href="' + h(waMain) + '" target="_blank" rel="noopener">' + icon('chat') + '<span>' + chanName(c) + '</span></a>' +
    '<a href="mailto:' + h(c.email) + '">' + icon('mail') + '<span>Email</span></a></div>') +
    (flags.length || nqBan ? '<div class="flags">' + nqBan + flags.map(f => '<div class="flag ' + f.level + '">' + h(f.text) + '</div>').join('') + '</div>' : '') + '</div>';

  // In the room (presenter)
  const pres = presCard(c, canNotes);

  // Call outcome (booker / admin)
  let out = '<div class="card" id="out">';
  if (c.outcome) {
    out += '<p>' + statusPill(c) + (c.academy_date ? ' <b>Day 1: ' + fmtLong(c.academy_date) + '</b>' : '') + '</p>' +
      (callLog(c).length > 1 ? callLogHtml(c) : '<p class="small muted" id="logged">Logged ' + fmtTs(c.outcome_at) + ' by ' + h(c.outcome_by) + (c.outcome_late ? ' · <b style="color:var(--amber)">LATE</b>' : '') + '</p>' +
      (c.outcome_notes ? '<p style="white-space:pre-wrap">' + h(c.outcome_notes) + '</p>' : '')) +
      (c.outcome === 'Academy booked' && offerReady ? (c.academy_confirmed_at
        ? '<div class="flag green">✅ ' + h(c.first_name) + ' confirmed Day 1 on their welcome page · ' + fmtTs(c.academy_confirmed_at) + '</div>'
        : '<div class="flag amber">⏳ Not confirmed yet. They confirm by tapping the link in your WhatsApp.</div>') : '') +
      (c.admin_status === 'pending' ? '<div class="flag red">Waiting for admin to approve this Academy booking (' + (c.admin_check ? (isAdmin() ? 'they declared an unspent conviction' : 'admin check needed') : 'presenter marked RED or previously not suitable') + ').</div>' : '') +
      (c.admin_status === 'approved' ? '<div class="flag green">Approved by ' + h(c.admin_by) + (c.admin_note ? ': ' + h(c.admin_note) : '') + '</div>' : '') +
      (c.admin_status === 'rejected' ? '<div class="flag red">Rejected by ' + h(c.admin_by) + (c.admin_note ? ': ' + h(c.admin_note) : '') + '</div>' : '') +
      sentList(c);
    if (canOutcome) out += '<hr>';
  } else if (!canOutcome) out += '<p class="muted">' + (walk ? '🚶 Not needed: they walked out of the presentation. No call, messages or BA Academy booking.' : 'Not logged yet.') + '</p>';
  if (canOutcome) {
    out += '<label class="q" style="margin-top:0">' + (c.outcome ? 'Update outcome' : 'How did the call go?') + '</label>' +
      chips('outcome', walk ? S.me.outcomes.filter(o => o !== 'Academy booked') : S.me.outcomes, c.outcome, true) +
      '<div id="acad"' + (c.outcome === 'Academy booked' ? '' : ' hidden') + '><label class="q">BA Academy Day 1 date</label><input type="date" id="adate" value="' + h(academyDefault) + '"></div>' +
      '<div id="cbk"' + (wantsCb(c.outcome) ? '' : ' hidden') + '>' + cbPicker(c) + '</div>' +
      '<label class="q">Notes from the call</label><textarea id="onotes" placeholder="Anything the team should know">' + h(c.outcome_notes) + '</textarea>' +
      '<div id="oerr"></div><div class="dock"><button class="btn block" id="saveout">Save outcome</button></div>' +
      '<p class="small muted center">Logging after the deadline is allowed but shows as late.</p>';
  }
  out += '</div>';

  // WhatsApp, ready to send
  const wa = [];
  // No thank-you for a walk out
  if (canThank() && !walk) wa.push(sendButtons(c, 'thanks', '💬 Send thank-you message' + (c.non_qual ? ' (non-qualifier)' : ''), msgThanks(c)) +
    (c.thanks_sent_at ? '<p class="small muted center sentby" data-sent="thanks">✓ ' + cap1(sentBy(c.thanks_by, c.thanks_sent_at, c.thanks_via, c.thanks_co)) + '</p>' : ''));
  const thanksFlag = canThank() || walk ? '' : c.thanks_sent_at
    ? '<div class="flag green">💬 Thank-you ' + sentBy(c.thanks_by, c.thanks_sent_at, c.thanks_via, c.thanks_co) + '</div>'
    : '<div class="flag amber">💬 Thank-you not sent yet · ' + h(thanksName(thanksCo(c))) + ' sends it</div>';
  if (canOutcome && offerReady && !c.welcome_url && c._pending) wa.push('<div class="flag amber"><span class="spinner sm inline"></span> Saving to Google… the 🎉 congratulations button appears here in a few seconds.</div>');
  if (canOutcome && offerReady && (c.welcome_url || !c._pending)) wa.push(sendButtons(c, 'offer', '🎉 Send BA Academy Day 1 details (' + brandCo(c) + ')', msgAcademy(c)) +
    (c.offer_sent_at ? '<p class="small muted center sentby" data-sent="offer">✓ ' + cap1(offerBy(c)) + '</p>' : '') +
    (c.welcome_url ? '<a class="btn ghost sm" target="_blank" rel="noopener" href="' + h(welcomeLink(c)) + '">👀 Preview their welcome page</a>' : ''));
  if (canOutcome && c.outcome === 'No answer') wa.push(sendButtons(c, 'noanswer', '📞 Send "we tried calling you" message', msgNoAnswer(c)));
  if (canOutcome && wantsCb(c.outcome)) wa.push(sendButtons(c, 'thinking', '🔁 Send "speak soon" + call-back time', msgThinking(c)));
  const noWa = c.no_whatsapp && !walk ? '<div class="flag amber">📵 Not on WhatsApp: message them by text (or email)</div>' : '';
  const waCard = walk && !wa.length ? '' : '<div class="card wa-grid" id="wacard">' + noWa + thanksFlag + wa.join('') + (wa.length ? '<p class="small muted center" style="margin:0">' + (canPickBrand() ? 'Tap <b>LINK</b> or <b>JUSS</b>: opens ' : 'Opens ') + ({ sms: 'your Messages app', email: 'your email' }[canPickBrand() ? chanOf(c) : c.no_whatsapp ? 'sms' : ''] || 'WhatsApp') +
    (canPickBrand() ? ' with that company\'s message ready, signed by you.' : ' with the message ready, then just tap send.') + '</p>' : '') + '</div>';

  // Admin
  let adm = '';
  if (isAdmin()) {
    adm = '<div class="card">';
    if (c.admin_status === 'pending' || c.admin_check) {
      // An unspent conviction (Angad, 3 Nov): nothing happens by itself. Approve = they can be booked; Decline = Not suitable, nobody books them.
      adm += '<p><b>Decision needed:</b> ' + (c.admin_status === 'pending' ? h(c.outcome_by) + ' wants to book BA Academy' + (c.admin_check ? ', and they declared an unspent conviction (the client won\'t badge them)' : '') + '.'
          : '⛔ They declared an unspent conviction: the client won\'t badge them. <b>Approve</b> and they can be booked onto Day 1 as normal; <b>Decline</b> marks them Not suitable, so nobody books them.') +
        (c.admin_check ? ' Tapped Yes by mistake? Correct the answer below.' : '') + '</p><input type="text" id="anote" placeholder="' + (c.q13_unspent === 'Yes' ? 'Note (optional · only admins see it)' : 'Note (optional)') + '">' +
        '<div class="row" style="margin-top:8px"><button class="btn green grow" id="approve">Approve</button><button class="btn red grow" id="reject">' + (c.admin_status === 'pending' ? 'Reject' : 'Decline') + '</button></div><hr>';
    } else if (c.admin_status === 'rejected' && c.outcome === 'Not suitable') {
      // A Decline tapped by mistake (Angad, 22 Dec): one tap puts it back as it was, and the decision is needed again
      adm += '<p><b>Declined by ' + h(c.admin_by) + '</b>' + (c.admin_at ? ' · ' + fmtTs(c.admin_at) : '') + ', so they\'re Not suitable. Tapped Decline by mistake?</p>' +
        '<button class="btn ghost block" id="undodec">↩️ Undo the decline</button><hr>';
    }
    const byAdmin = (S.users || []).some(u => u.id === c.booker_id && u.roles.indexOf('admin') >= 0);
    adm += '<p><b>Recruitment incentive:</b> ' + (byAdmin ? '<span class="muted">Booked by ' + h(c.booker_name) + ' (admin), so no incentive</span>'
      : c.pay_reason ? '<span style="color:var(--red)">Doesn\'t count — ' + h(c.pay_reason) + '</span>' : '<span style="color:var(--green)">Counts towards ' + h(c.booker_name || 'booker') + '\'s net ' + S.me.payTarget + '</span>') + '</p>' +
      (byAdmin ? '' : c.pay_excluded
        ? '<button class="btn ghost sm" id="incl">Count it again</button>'
        : '<div class="row"><input type="text" id="exr" placeholder="Reason, e.g. share code failed" style="flex:1"><button class="btn ghost sm" id="excl">Remove from incentive</button></div>') +
      '<hr><details class="fixel" id="fixnm"><summary><b>Fix their name</b></summary><label class="q">Full name</label><input type="text" id="fnname" value="' + h(c.full_name) + '">' +
        '<button class="btn ghost sm" id="fnsave" style="margin-top:10px">Save name</button></details>' +
      // They've changed number or email, or want contacting on another (Angad, 30 Oct): every message after goes to the new one
      '<details class="fixel" id="fixct"><summary><b>Change their mobile or email</b></summary>' +
        '<label class="q">Mobile</label><input type="tel" id="ctmob" inputmode="tel" value="' + h(c.mobile || '') + '">' +
        '<label class="q">Email</label><input type="email" id="ctem" value="' + h(c.email || '') + '">' +
        '<button class="btn ghost sm" id="ctsave" style="margin-top:10px">Save contact details</button></details>' +
      '<details class="fixel"' + (c.non_qual ? ' open' : '') + '><summary><b>' + (c.non_qual ? 'Ticked the wrong answer at check-in?' : 'Fix their check-in answers') + '</b></summary>' +
        '<label class="q">18 or over</label><select id="fx18">' + ['Yes', 'No'].map(v => '<option' + (c.over18 === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
        '<label class="q">Right to work</label><select id="fxrtw">' + (S.me.rtw || []).map(r => '<option' + (c.rtw === r.label ? ' selected' : '') + '>' + h(r.label) + '</option>').join('') + '</select>' +
        '<label class="q">Visa expiry (visas only)</label><input type="date" id="fxexp" value="' + h(c.visa_expiry) + '">' +
        '<button class="btn ghost sm" id="fxsave" style="margin-top:10px">Save answers</button></details>' +
      // The convictions answer (senior-admin only): a "Yes" tapped by mistake (Angad, 3 Nov), or a conviction the team learns of
      (c.eval_at ? '<details class="fixel" id="fixcv"' + (c.admin_check ? ' open' : '') + '><summary><b>Convictions answer</b></summary>' +
        '<label class="q">' + h(Q('q13_unspent')) + '</label><select id="fxcv">' + ['No', 'Yes'].map(v => '<option' + (c.q13_unspent === v ? ' selected' : '') + '>' + v + '</option>').join('') + '</select>' +
        '<div class="help">Only admins see this answer. Changing it is logged (not the answer itself).</div>' +
        '<button class="btn ghost sm" id="fxcvsave" style="margin-top:10px">Save answer</button></details>' : '') +
      '<hr><label class="q" style="margin-top:0">Booker</label><div class="row"><select id="rb" style="flex:1"><option value="">Choose booker…</option>' +
      (S.users || []).filter(u => u.active && (u.roles.indexOf('booker') >= 0 || u.roles.indexOf('admin') >= 0)).map(u => '<option value="' + h(u.id) + '"' + (u.id === c.booker_id ? ' selected' : '') + '>' + h(u.name) + ' (' + h(u.company) + ')</option>').join('') +
      '<option value="__new">＋ Someone not on the list…</option></select><button class="btn ghost sm" id="reas">Save</button></div>' +
      '<div id="nbk" hidden><label class="q">Their name</label><input type="text" id="nbkn" value="' + h(c.booker_id ? '' : c.booker_typed) + '" placeholder="First and last name">' +
      '<label class="q">Company</label>' + chips('nbkco', ['LINK', 'JUSS'], 'LINK') +
      '<div class="help" style="margin-top:6px">Added to the team by name: credited on the bulletin and incentive now. Add their email in Team later so they can log in.</div>' +
      '<button class="btn block" id="nbksave" style="margin-top:10px">Add and credit them</button><div id="nbksim"></div></div></div>';
  }

  // Sections, in the order this person works through them
  const SEC = {
    out: ['Outcome', '<b>Call outcome</b><span>' + ((c.non_qual || c.rag === 'W') && !c.outcome ? 'not needed' : 'due ' + fmtTs(c.deadline)) + '</span>', out + (canOutcome ? waCard : '')],
    pres: ['Appt Feedback', '<b>Appt feedback</b>', pres + (canOutcome ? '' : waCard)],
    ev: ['Evaluation', '<b>Evaluation</b>' + (c.eval_at ? '<span>' + fmtTs(c.eval_at) + '</span>' : ''), '<div class="card">' + evalHtml + '</div>'],
    ci: ['Details', '<b>Check-in</b>', '<div class="card"><dl class="kv">' + kv('Mobile', locked ? '🔒 Hidden: walked out' : c.mobile) + kv('Email', c.email) + kv('18 or over', c.over18) + kv('Right to work', c.rtw) +
      kv('Visa expiry', c.visa_expiry ? fmt(c.visa_expiry) : '') + kv('Found us via', c.source) + kv('Typed booker', c.booker_typed) + kv('Checked in', fmtTs(c.created_at)) + '</dl></div>'],
    adm: ['Admin', '<b>Admin</b>', adm],
  };
  // Same order for everyone, the order they work through it: who they are → how the appointment went → their answers → the call
  const order = ['ci', 'pres', 'ev', 'out'].concat(isAdmin() ? ['adm'] : []);
  const onb = isAdmin() && offerReady && !c.limited ? onboardCard(c) : '';
  const html = summary + onb +
    '<nav class="jump' + (order.length > 4 ? ' five' : '') + '" id="jump"><div class="jump-in">' + order.map((k, i) => '<button type="button" data-go="sec-' + k + '"' + (i ? '' : ' class="on"') + '>' + SEC[k][0] + '</button>').join('') + '</div></nav>' +
    order.map(k => '<section class="csec" id="sec-' + k + '"><div class="section-h">' + SEC[k][1] + '</div>' + SEC[k][2] + '</section>').join('');

  paint(c.first_name, html, quiet, true);
  if (onb) bindOnboard(c);
  document.querySelectorAll('#jump button').forEach(b => {
    b.onclick = () => { const s = document.getElementById(b.dataset.go); if (s) s.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); };
  });
  spy();

  if (canNotes) bindPres(c);
  if (canOutcome) {
    const outEl = document.getElementById('out');
    bindChips(outEl, (n, v) => {
      if (n === 'outcome') { document.getElementById('acad').hidden = v !== 'Academy booked'; document.getElementById('cbk').hidden = !wantsCb(v); }
      if (n === 'cb') outEl.querySelector('.cbpick').hidden = v !== 'pick';
    });
    document.getElementById('saveout').onclick = () => {
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      submitOutcome(c, { id: c.id, outcome: chipVal(outEl, 'outcome'), academy_date: document.getElementById('adate').value, callback_at: cbVal(outEl), outcome_notes: document.getElementById('onotes').value }, document.getElementById('oerr'));
    };
  }
  document.querySelectorAll('a[data-kind]').forEach(a => {
    a.addEventListener('click', () => {
      const via = a.dataset.via || 'whatsapp', kind = a.dataset.kind;
      const sent = co => {
        let lc = findCand(c.id) || c;
        oneOff(lc, co);  // the other company's button: this message only
        call('markSent', Object.assign({ id: c.id, kind: kind, via: via }, co ? { co: co } : {})).then(() => sentDone(c.id, kind), () => sentDone(c.id, kind));  // in the Log: who sent it, when
        if (kind === 'thanks' || kind === 'offer' || (via !== 'whatsapp' && !lc.no_whatsapp)) {
          lc = noteSent(c.id, kind, via, co) || lc;  // "✓ Sent by you · 16:03" shows when they come back from WhatsApp
          setTimeout(() => { if (S.view === 'cand' && S.params.id === c.id) renderCandidate(findCand(c.id) || lc, true); }, 800);
        }
      };
      sent(a.dataset.co || '');  // the recruitment team's LINK / JUSS buttons carry the company they tapped
    });
  });
  // "📱 Text" / "✉️ Email" under the LINK / JUSS buttons: send this way instead
  document.querySelectorAll('#wacard [data-chan]').forEach(b => { b.onclick = () => { (S.chan = S.chan || {})[c.id] = b.dataset.chan; renderCandidate(findCand(c.id) || c, true); }; });
  if (isAdmin()) {
    const dec = d => () => call('adminDecision', { id: c.id, decision: d, note: (document.getElementById('anote') || {}).value || '' }).then(nc => saved(nc, d === 'rejected' ? 'Declined: ' + nc.first_name + ' is Not suitable · a mistake? ↩️ Undo it under Admin' : 'Decision saved ✓')).catch(x => toast(x.message));
    const ap = document.getElementById('approve'), rj = document.getElementById('reject');
    if (ap) [[ap, 'approved'], [rj, 'rejected']].forEach(x => { x[0].onclick = () => { if (ap.disabled) return; ap.disabled = rj.disabled = true; Promise.resolve(dec(x[1])()).then(() => { ap.disabled = rj.disabled = false; }); }; });  // one tap, one decision (a second tap sent it twice)
    const ud = document.getElementById('undodec');
    if (ud) ud.onclick = () => { ud.disabled = true; call('adminUndo', { id: c.id }).then(nc => saved(nc, 'Decline undone ✓ ' + (nc.admin_status === 'pending' ? 'Their booking waits for an admin again' : 'Approve or Decline again'))).catch(x => { ud.disabled = false; toast(x.message); }); };
    const ex = document.getElementById('excl');
    if (ex) ex.onclick = () => {
      const r = document.getElementById('exr').value.trim();
      if (!r) return toast('Add a reason first');
      call('setPayExcluded', { id: c.id, excluded: true, reason: r }).then(nc => saved(nc, 'Removed from the incentive count')).catch(x => toast(x.message));
    };
    const fn = document.getElementById('fnsave');
    if (fn) fn.onclick = () => call('fixName', { id: c.id, full_name: document.getElementById('fnname').value }).then(nc => saved(nc, 'Name saved ✓ ' + nc.full_name)).catch(x => toast(x.message));
    const ct = document.getElementById('ctsave');
    if (ct) ct.onclick = () => {
      busy(ct, true, 'Saving…');
      call('fixContact', { id: c.id, mobile: document.getElementById('ctmob').value, email: document.getElementById('ctem').value }).then(nc => {
        const ch = nc.changed || [];
        // The welcome email went to the old address: send it again; and Databyte is typed by hand, so it needs the change too
        const more = ch.indexOf('email') >= 0 && nc.onboard_email_at ? ' · welcome email went to the old one: tap 📧 Send it again' : '';
        saved(nc, ch.length ? '✓ New ' + ch.join(' and ') + ' saved: every message goes there now' + more + (nc.onboard_email_at || nc.outcome === 'Academy booked' ? ' · update Databyte too' : '') : 'Nothing changed');
      }).catch(x => { busy(ct, false); toast(x.message); });
    };
    const fx = document.getElementById('fxsave');
    if (fx) fx.onclick = () => call('fixEligibility', { id: c.id, over18: document.getElementById('fx18').value, rtw: document.getElementById('fxrtw').value, visa_expiry: document.getElementById('fxexp').value })
      .then(nc => saved(nc, nc.non_qual ? 'Saved: still a non-qualifier' : 'Saved ✓ They can do the evaluation now')).catch(x => toast(x.message));
    const inc = document.getElementById('incl');
    if (inc) inc.onclick = () => call('setPayExcluded', { id: c.id, excluded: false }).then(nc => saved(nc, 'Counted again')).catch(x => toast(x.message));
    const cv = document.getElementById('fxcvsave');
    if (cv) cv.onclick = () => call('fixConviction', { id: c.id, answer: document.getElementById('fxcv').value })
      .then(nc => saved(nc, nc.q13_unspent === 'Yes' ? 'Saved: an admin decides before any Day 1 booking' : 'Saved ✓ No conviction declared' + (nc.outcome === 'Academy booked' && !nc.admin_status ? ': their Day 1 booking goes ahead' : ''))).catch(x => toast(x.message));
    const rb = document.getElementById('rb'), nbk = document.getElementById('nbk');
    rb.onchange = () => { nbk.hidden = rb.value !== '__new'; document.getElementById('reas').hidden = rb.value === '__new'; };
    bindChips(nbk);
    document.getElementById('reas').onclick = e => {
      const v = rb.value, btn = e.currentTarget; if (!v || v === '__new') return toast('Choose a booker');
      if (v === c.booker_id) return toast('Already ' + (c.booker_name || 'their booker') + ' ✓');
      busy(btn, true, 'Saving…');
      // Picked Rubal or Satpal: theirs are credited to Jess (the server's CREDIT_TO rule, Angad 17 Dec), so say whose it is now
      call('reassignBooker', { id: c.id, booker_id: v }).then(nc => saved(nc, nc.booker_id && nc.booker_id !== v ? 'Credited to ' + firstOf(nc.booker_name) + ' ✓ (the office\'s appointments are ' + firstOf(nc.booker_name) + '\'s)' : 'Booker updated ✓'))
        .catch(x => { busy(btn, false); toast(x.message); });
    };
    const addNew = (btn, allowSimilar) => {
      const name = document.getElementById('nbkn').value.trim();
      if (name.split(/\s+/).length < 2) return toast('Add their first and last name');
      busy(btn, true, 'Adding…');
      call('saveUser', { allowSimilar: !!allowSimilar, user: { id: '', name: name, email: '', company: chipVal(nbk, 'nbkco') || 'LINK', roles: ['booker'], active: true } })
        .then(u2 => {
          S.users = (S.users || []).filter(o => o.id !== u2.id).concat([u2]).sort((a, b) => a.name.localeCompare(b.name)); saveCache();
          return call('reassignBooker', { id: c.id, booker_id: u2.id }).then(nc => {
            const t = normName(c.booker_typed), full = normName(u2.name), self = !c.booker_id && t && (t === full || t === full.split(' ')[0]);
            const more = Math.max(0, (u2.linked || 0) - (self ? 1 : 0));
            saved(nc, '✓ ' + u2.name.split(' ')[0] + ' added and credited' + (more ? ' (+' + more + ' more check-in' + (more > 1 ? 's' : '') + ' that typed their name)' : ''));
          });
        }).catch(x => {
          busy(btn, false);
          findOnFile(x.message, name).then(o => {
          const sim = similarOf(x.message) || (o ? { id: o.id, name: o.name, company: o.company, via: '' } : null), box = document.getElementById('nbksim');
          if (!sim) return toast(x.message);
          // Nearly the same name as someone already on the team: almost always the same person
          box.innerHTML = '<div class="flag amber" style="margin-top:10px">' + similarText(sim) + ' Same person?' +
            '<button class="btn block" id="nbkuse" style="margin-top:8px">✅ Yes: credit ' + h(sim.name) + '</button>' +
            (similarOf(x.message) ? '<button class="btn ghost sm block" id="nbkany" style="margin-top:6px">Different person: add ' + h(name) + '</button>' : '') + '</div>';
          const any = document.getElementById('nbkany'); if (any) any.onclick = ev => addNew(ev.currentTarget, true);
          document.getElementById('nbkuse').onclick = ev => { busy(ev.currentTarget, true, 'Saving…'); call('reassignBooker', { id: c.id, booker_id: sim.id }).then(nc => saved(nc, 'Booker updated ✓ ' + sim.name)).catch(y => toast(y.message)); };
          });
        });
    };
    document.getElementById('nbksave').onclick = e => addNew(e.currentTarget);
  }
}

// ───────────── go ─────────────
if (BOOT.mode === 'staff') startStaff(); else startCandidate();
})();
