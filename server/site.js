// Website applicants onto Book Appts (Angad, 20 Nov 2026). The Apply form on jussmarketing.co.uk saves each application in the
// website's own list (the shared Supabase, schema `jsite`, table `applications`: JUSS Website/lib/apply.js) and emails it to the
// recruitment inbox. Every 5 minutes this reads the last month of that list and hands it to Code.gs (siteImport), which adds the
// ones it hasn't got yet, by the application's own number, and alerts the people who call them.
// Look-only: nothing in the website's list is ever written. Nothing changes on the website and no key is shared: the app's
// database login can already read that list (checked on the live database, 20 Nov).
// Link's own website too (Angad, 30 Dec 2026: "all the applications should come into the J&L recruitment app"): the Apply form on
// linkmarketing.org.uk saves into schema `site`, table `applications` (Link Website/lib/apply.js) with the office they picked
// (Slough or Manchester). Those are read the same way and handed over marked site 'link', numbered 'L<id>' so a Link application
// and a JUSS one with the same number are never taken for each other.
'use strict';

const WINDOW_DAYS = 31;  // a day more than Code.gs's back-fill at switch-on (CONFIG.WEB.BACKFILL_DAYS), so nobody at its edge is missed

/** A moment as London's 'yyyy-MM-dd HH:mm': the app's own way of writing a time. */
function london(d) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(d).reduce((a, x) => (a[x.type] = x.value, a), {});
  return p.year + '-' + p.month + '-' + p.day + ' ' + p.hour + ':' + p.minute;
}

/**
 * @param {object}   rt  the Runtime (server/runtime.js): rt.call(fn, ...args) runs a Code.gs function
 * @param {function} sql postgres-js tagged template (live): reads jsite.applications
 * @returns {Promise<object>} { read, added, backfill, again, known }, or { error } when the website's list couldn't be read
 */
async function siteApplicants(rt, sql) {
  let rows;
  try {
    try {
      // This app is for Slough only (Angad, 30 Dec 2026: "keep the J&L recruitment app for now, only for Slough… and no Cardiff as well";
      // Manchester gets an app of its own). The website's form asks which city (Slough, Cardiff, Manchester) and saves an applicant for
      // another office under an origin of their own ('website-cardiff', 'website-manchester'): **only 'website' is read here**, so nobody
      // for another office ever reaches the call card. They reach the team by the website's email. (From the evening of 29 Dec to 30 Dec
      // 'website-cardiff' was read too and shown marked; nobody applied for Cardiff in that time.) city still comes with each row:
      // Slough, or '' from before the form asked.
      rows = await sql`select id::text as id, created_at, first_name, last_name, phone, email, visa_status, preferred_day, availability, how_heard, additional_notes, city
        from jsite.applications where origin = 'website' and created_at > now() - ${WINDOW_DAYS + ' days'}::interval order by id`;
    } catch (e) {
      // A copy of the list from before the form asked which city: read as it always was, and nobody has a city
      if (!/column "?city"? does not exist/i.test(String((e && e.message) || e))) throw e;
      rows = await sql`select id::text as id, created_at, first_name, last_name, phone, email, visa_status, preferred_day, availability, how_heard, additional_notes
        from jsite.applications where origin = 'website' and created_at > now() - ${WINDOW_DAYS + ' days'}::interval order by id`;
    }
  } catch (e) {
    // No such list in this database (a test copy), or the database was busy: said, and tried again in 5 minutes. Nobody is lost:
    // they stay in the website's list until they're read
    return { error: String((e && e.message) || e).slice(0, 200) };
  }
  const link = await linkApplicants(sql);
  const out = await rt.call('siteImport', rows.map(r => ({
    id: String(r.id), at: london(new Date(r.created_at)), first_name: r.first_name, last_name: r.last_name, phone: r.phone, email: r.email,
    visa_status: r.visa_status, preferred_day: r.preferred_day, availability: r.availability, how_heard: r.how_heard, notes: r.additional_notes, city: r.city || '',
  })).concat(link.rows));
  return Object.assign({ read: rows.length, link: link.error ? link.error : link.rows.length }, out);
}

// What Link's form calls its answers, in the words the JUSS form uses (the card shows them as typed)
const LINK_WORDS = { immediately: 'Immediately', '1week': 'Within 1 week', '2weeks': 'Within 2 weeks', '1month': 'Within 1 month',
  indeed: 'Indeed', google: 'Google Search', instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', linkedin: 'LinkedIn',
  'word-of-mouth': 'Word of Mouth', referral: 'Referral', other: 'Other' };

/** The Link website's applications of the last month, in siteImport's shape. A failure here never stops the JUSS website's:
 *  { rows: [], error } and they're read again in 5 minutes (they stay in Link's list until they are). */
async function linkApplicants(sql) {
  let rows;
  try {
    try {
      rows = await sql`select id::text as id, created_at, first_name, last_name, phone, email, visa_status, availability, source, message, city
        from site.applications where created_at > now() - ${WINDOW_DAYS + ' days'}::interval order by id`;
    } catch (e) {
      // Link's list from before its form asked which office: read as it was, and nobody has an office
      if (!/column "?city"? does not exist/i.test(String((e && e.message) || e))) throw e;
      rows = await sql`select id::text as id, created_at, first_name, last_name, phone, email, visa_status, availability, source, message
        from site.applications where created_at > now() - ${WINDOW_DAYS + ' days'}::interval order by id`;
    }
  } catch (e) {
    return { rows: [], error: String((e && e.message) || e).slice(0, 200) };
  }
  const word = v => LINK_WORDS[String(v || '')] || String(v || '');
  return { rows: rows.map(r => ({
    id: 'L' + String(r.id), site: 'link', at: london(new Date(r.created_at)), first_name: r.first_name, last_name: r.last_name, phone: r.phone, email: r.email,
    visa_status: r.visa_status, preferred_day: '', availability: word(r.availability), how_heard: word(r.source), notes: r.message, city: r.city || '',
  })) };
}

module.exports = { siteApplicants, linkApplicants, london, WINDOW_DAYS };
