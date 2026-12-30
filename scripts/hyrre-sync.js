// The 08:45 / 15:45 pull from Hyrre, the part that runs on Angad's computer (the scheduled tasks "hyrre-backup-morning" and "hyrre-pull-1545" call it).
//
//   node scripts/hyrre-sync.js setup    once: makes the key (.env.hyrre, gitignored, never printed) and gives J&L its SHA-256
//   node scripts/hyrre-sync.js ticket   prints a one-time ticket (15 minutes) for scripts/hyrre-pull.js to send Hyrre's bookings with
//   node scripts/hyrre-sync.js snippet  prints scripts/hyrre-pull.js with a fresh ticket in it, ready to run in a Hyrre tab
//   node scripts/hyrre-sync.js last     what the last pull brought, no secrets
//   node scripts/hyrre-sync.js sql      prints the look-only query for Hyrre's own connector (data_sql): who's approved, today to 45 days on
//   node scripts/hyrre-sync.js send <file> <md5> [--dry]   the query's lines, saved in a file, into J&L. The md5 is Hyrre's own of the
//                                       same lines: one wrong character and nothing is sent. Marks nothing in Hyrre (the connector is look-only).
//
// The task runs main's copy of this file from a temp folder (`git show origin/main:scripts/hyrre-sync.js`) with --root <the repo>,
// so whatever branch the folder is on, the pull matches what's live; the snippet is main's scripts/hyrre-pull.js too.
// Reads .env.hyrre (the key) and, for setup / last, .env.supabase, from the repo root.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const arg = process.argv.indexOf('--root');
const ROOT = arg > 0 ? path.resolve(process.argv[arg + 1]) : path.join(__dirname, '..');
const site = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'app', 'site.json'), 'utf8')).url; } catch (e) { return 'https://jl-recruitment.vercel.app/'; } })();
const API = site.replace(/\/$/, '') + '/api/rpc';

function readEnv(file) {
  const p = path.join(ROOT, file), env = {};
  if (fs.existsSync(p)) fs.readFileSync(p, 'utf8').split(/\r?\n/).forEach(l => { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(l); if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, ''); });
  return env;
}
async function withDb(fn) {
  const env = readEnv('.env.supabase');
  if (!env.DATABASE_URL) throw new Error('.env.supabase is missing (needed for setup / last).');
  const { postgresAdapter } = require(path.join(ROOT, 'server', 'db'));
  const db = postgresAdapter({ url: env.DATABASE_URL, password: env.DATABASE_PASSWORD });
  try { await db.migrate(); return await fn(db.sql); } finally { await db.end(); }
}
async function ticket() {
  const key = readEnv('.env.hyrre').HYRRE_SYNC_KEY;
  if (!key) throw new Error('No key yet: run `node scripts/hyrre-sync.js setup` once.');
  const r = await fetch(API, { method: 'POST', body: JSON.stringify({ action: 'hyrreTicket', key }), signal: AbortSignal.timeout(60000) });
  const j = await r.json();
  if (!j.ok) throw new Error('J&L refused the ticket: ' + j.error);
  return j.data.ticket;
}
/** main's copy of the snippet (what's live), else the one in the folder */
function pullSource() {
  try { return execFileSync('git', ['-C', ROOT, 'show', 'origin/main:scripts/hyrre-pull.js'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch (e) { return fs.readFileSync(path.join(ROOT, 'scripts', 'hyrre-pull.js'), 'utf8'); }
}

/** The query's lines → what hyrreImport takes. id|day|time|name|mobile|source|booked by */
function readLines(text, md5) {
  const body = text.replace(/\r\n/g, '\n').replace(/\n+$/, '');
  const got = crypto.createHash('md5').update(body).digest('hex');
  if (!body || got !== md5) throw new Error('The lines don\'t match Hyrre\'s md5 (' + got + '): something was lost in copying. Nothing was sent.');
  return body.split('\n').map(l => {
    const f = l.split('|');
    if (f.length !== 7 || !/^\d+$/.test(f[0]) || !/^\d{4}-\d{2}-\d{2}$/.test(f[1])) throw new Error('A line has changed shape. Nothing was sent.');
    // attendance 'unread': J&L then asks for no attended / no-show marks, which this way in can't make
    return { id: f[0], date: f[1], time: f[2], name: f[3], phone: f[4], source: f[5], note: f[6] ? 'Booked by ' + f[6] : '', approval: 'approved', attendance: 'unread', archived: false, active: true };
  });
}
const steps = {
  async sql() {
    try { process.stdout.write(execFileSync('git', ['-C', ROOT, 'show', 'origin/main:scripts/hyrre-approved.sql'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
    catch (e) { process.stdout.write(fs.readFileSync(path.join(ROOT, 'scripts', 'hyrre-approved.sql'), 'utf8')); }
  },
  async send() {
    const items = readLines(fs.readFileSync(process.argv[3], 'utf8'), process.argv[4]), day = n => new Date(Date.now() + n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
    const byDay = items.reduce((o, x) => (o[x.date] = (o[x.date] || 0) + 1, o), {});
    if (process.argv.includes('--dry')) return console.log(JSON.stringify({ dry: true, found: items.length, byDay }));
    const r = await fetch(API, { method: 'POST', signal: AbortSignal.timeout(60000), body: JSON.stringify({ action: 'hyrreImport', ticket: await ticket(), pipeline: '403', window: { from: day(0), to: day(45) }, items }) });
    const j = await r.json();
    if (!j.ok) throw new Error('J&L refused it: ' + j.error);
    delete j.data.marks;
    console.log(JSON.stringify(Object.assign({ ok: true }, j.data)));
  },
  async setup() {
    const p = path.join(ROOT, '.env.hyrre');
    let key = readEnv('.env.hyrre').HYRRE_SYNC_KEY;
    if (!key) { key = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(p, 'HYRRE_SYNC_KEY=' + key + '\n'); }
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    await withDb(sql => sql`insert into jl.props (key, val) values ('HYRRE_SYNC_SHA256', ${hash}) on conflict (key) do update set val = excluded.val`);
    console.log('Key ready in .env.hyrre (not printed); J&L has its fingerprint. Try: node scripts/hyrre-sync.js ticket');
  },
  async ticket() { console.log(await ticket()); },
  async snippet() {
    const src = pullSource();
    if (!/'__TICKET__', __DRY__\);\s*$/.test(src)) throw new Error('scripts/hyrre-pull.js has changed shape: expected it to end with (\'__TICKET__\', __DRY__);');
    process.stdout.write(src.replace(/'__TICKET__', __DRY__\);\s*$/, JSON.stringify(await ticket()) + ', false);\n'));
  },
  async last() {
    const row = (await withDb(sql => sql`select val from jl.props where key = 'HYRRE_LAST'`))[0];
    console.log(row ? row.val : 'No pull from Hyrre yet.');
  },
};

const step = process.argv[2];
if (!steps[step]) { console.log('Usage: node scripts/hyrre-sync.js setup | ticket | snippet | sql | send | last  [--root <repo folder>]'); process.exit(1); }
steps[step]().catch(e => { console.error(e.message); process.exit(1); });
