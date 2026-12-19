// The live copy for the team (19 Oct): every tab of the app's data (Supabase, schema jl) written into the Google
// Sheet the app used before the move, so the Sheet shows today's people again. One way only: the app's data stays in
// Supabase; the Sheet is a read-only view. A tab is only sent when it changed since the last copy. Never the login tabs.
//
// 11 Nov: a Sheet cell holds 50,000 characters, and a starter's photo is up to 140,000. From the first Day 1 photo taken on
// the phone (2 Nov) the StarterPhotos tab was refused by Google every 5 minutes, and because the copy stopped at the first
// tab that failed, Users (next in the alphabet) was never copied again: the Sheet's team list stood still for 9 days.
// Now a picture is written as a short note (it's in the app), anything else too long for a cell is cut with a note, and a
// tab that fails is reported and skipped, never in the way of the others.
//
// 19 Dec: to find out that nothing had changed, every run downloaded every tab whole and compared it here: 8.8 MB each
// 5 minutes (7 MB of it the starters' photos, which only ever go to the Sheet as that short note), about 2.5 GB a day
// out of Supabase, whose free plan allows 5.5 GB a month. The organisation was restricted for it twice. Now the database
// works out each tab's fingerprint itself (one small answer for all tabs), a tab's rows are only downloaded when its
// fingerprint changed, and a picture never leaves the database: the short note is put in its place there.
'use strict';

const SKIP = ['Sessions', 'Codes'];
const CELL_MAX = 50000;  // Google Sheets' limit for one cell
const PICTURE = '(picture: in the app)', CUT = ' … (cut: too long for a Sheet cell, the rest is in the app)';
// How a stored fingerprint starts. Until 19 Dec it was a SHA-1 worked out here from the downloaded rows (no prefix): one of
// those never matches, so each tab is sent once more after the change and then has a fingerprint of this kind.
const FP = 'v2:';

/** A value as the Sheet can hold it. */
function fit(v) {
  if (typeof v !== 'string') return v;
  if (v.length > 200 && /^data:[a-z]+\/[a-z0-9.+-]+;base64,/i.test(v)) return PICTURE;
  return v.length > CELL_MAX ? v.slice(0, CELL_MAX - CUT.length) + CUT : v;
}

/**
 * @param {function} sql   postgres-js tagged template (live) — reads jl.tabs / jl.rows, keeps a fingerprint per tab in jl.props
 * @param {function} relay async (action, extra) → data: the Google relay (Code.gs relayMirror)
 * @param {object} [o]     { force: true } sends every tab even if unchanged
 * @returns {Promise<object[]>} what was sent: [{ tab, rows }], and [{ tab, error }] for a tab Google refused
 */
async function mirrorToSheet(sql, relay, o) {
  // Every tab's fingerprint, worked out by the database: the headers and each row's own md5, in order (row by row, so a big
  // tab is never one huge string). A few KB for all tabs together, however much they hold.
  const tabs = await sql`select t.name, t.headers,
      md5(t.headers::text || '|' || coalesce((select string_agg(md5(r.vals::text), '' order by r.pos) from jl.rows r where r.tab = t.name), '')) as fp
    from jl.tabs t order by t.name`;
  // The fingerprints as they were at the last copy (only these keys: the full-size photos live in jl.props too)
  const was = {};
  (await sql`select key, val from jl.props where left(key, 12) = 'MIRROR_HASH_'`).forEach(r => { was[r.key] = r.val; });
  const sent = [];
  for (const t of tabs) {
    if (SKIP.includes(t.name)) continue;
    const key = 'MIRROR_HASH_' + t.name, hash = FP + t.fp;
    if (!(o && o.force) && was[key] === hash) continue;
    try {
      // Only now the rows, with every picture already swapped for its short note by the database (same test as fit()), so
      // the photos themselves are never downloaded. The fingerprint kept is the one taken before this read: a save landing
      // in between sends the tab once more at the next run, never one time too few.
      const rows = (await sql`select case when jsonb_typeof(r.vals) = 'array' then coalesce((
          select jsonb_agg(case when jsonb_typeof(x.e) = 'string' and length(x.e #>> '{}') > 200
              and left(x.e #>> '{}', 120) ~* '^data:[a-z]+/[a-z0-9.+-]+;base64,' then to_jsonb(${PICTURE}::text) else x.e end order by x.n)
          from jsonb_array_elements(r.vals) with ordinality as x(e, n)), '[]'::jsonb) else r.vals end as vals
        from jl.rows r where r.tab = ${t.name} order by r.pos`).map(r => (Array.isArray(r.vals) ? r.vals.map(fit) : r.vals));
      await relay('relayMirror', { tab: t.name, headers: t.headers, rows });
      await sql`insert into jl.props (key, val) values (${key}, ${hash}) on conflict (key) do update set val = excluded.val`;
      sent.push({ tab: t.name, rows: rows.length });
    } catch (e) {
      console.error('mirror', t.name, e);
      sent.push({ tab: t.name, error: String((e && e.message) || e).slice(0, 200) });
    }
  }
  return sent;
}

module.exports = { mirrorToSheet, SKIP, fit, CELL_MAX };
