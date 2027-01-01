/**
 * LINK × JUSS Recruitment App — server (Google Apps Script)
 *
 * Data lives in tabs of the Google Sheet this script is attached to.
 * Run `setup()` once from the Apps Script editor. See SETUP.md.
 */

// ───────────────────────── CONFIG ─────────────────────────
const CONFIG = {
  TZ: 'Europe/London',
  APP_NAME: 'Juss & Link Recruitment App',
  OFFICE_ADDRESS: '2nd Floor East, Automotive House, Grays Place, Slough SL2 5AF',
  PAY_TARGET: 5,                  // recruitment incentive: net attended appointments per booker, Mon–Fri (admins don't earn it)
  OUTCOME_DEADLINE_DAY: 5,        // 5 = Friday (Mon=1 … Fri=5, Sat=6). Matches the thank-you WhatsApp: "by Friday 6PM"
  OUTCOME_DEADLINE_TIME: '18:00', // outcomes logged after this are flagged LATE
  REPEAT_DAYS: 183,               // "seen before" window: 6 months
  REPEAT_COUNTS_FOR_PAY: false,   // a repeat attendee (within REPEAT_DAYS) does not count
  FULL_DETAILS_DAYS: 84,          // 12 weeks: full application details, then trimmed to the basics (name, contact, result)
  RETENTION_DAYS: 183,            // 6 months: everything deleted (= the repeat-candidate window). Matches the check-in notice.
  CHECKIN_FROM: '07:00',          // check-ins outside these times are flagged amber for admins (never blocked)
  CHECKIN_TO: '17:00',
  // Where the app lives for staff and candidates (the Vercel / custom domain address, ending in /). Same as app/site.json "url".
  // Leave '' to use the Google Apps Script link instead (no push notifications).
  PUBLIC_URL: 'https://jl-recruitment.vercel.app/',
  ACADEMY_SIGNOFF: { LINK: 'Jess', JUSS: 'Rubal' }, // who signs the BA Academy WhatsApp, whoever sends it
  // Who sends the thank-you WhatsApp to every appointment (their company's candidates), and gets the reminder.
  // The same email for both = one person sends them all.
  THANKS_TEAM: { LINK: 'jess@linkmarketing.org.uk', JUSS: 'rubal@jussmarketing.co.uk' },  // recruitment team: thank-yous (either can send LINK or JUSS) + non-qualifier alerts
  // Also on the recruitment team (they work for both companies): send thank-yous, congratulations and welcome emails for either one,
  // choosing LINK or JUSS before they send. Jess and Rubal (above) are always on it and keep their reminders.
  RECRUIT_TEAM: ['Renzy Mendes'],  // anyone else who sends for both companies, by email or (on a shared mailbox) by name: Renzy, the recruiter in Christie's place on the shared recruitment mailbox (Angad, 3 Dec 2026). Christie Zammit (5 Nov to 2 Dec) left
  THANKS_TIME: '12:00',           // every day: "N thank-you messages to send" to Jess / Rubal (only if there are any)
  DAY1_REMIND_TIME: '10:00',      // on a BA Academy Day 1: Jess / Rubal get "N starters to remind" (Day 1 tab → Send reminders)
  DIGEST_TIME: '18:00',           // Mon–Thu: each booker's round-up of their day
  ROUNDUP_TIME: '15:00',          // Friday: week roundup to each booker + a team roundup to admins
  TEAM_ROUNDUP: true,             // false = admins don't get the Friday team roundup
  CHASE_DAYS: 14,                 // Chase tab: appointments from the last 2 weeks stay on it until they're dealt with; a missed or unticked Day 1 for 2 weeks from that Day 1
  // Booking a presentation straight after the call (Angad, 23 Oct): these three book applicants (Teamtailor CVs) from the app,
  // which writes the confirmation, the evening-before reminder and "sorry we missed you", and check-in finds the booking.
  BOOK_TEAM: ['angad@linkmarketing.org.uk', 'jess@linkmarketing.org.uk', 'rubal@jussmarketing.co.uk', 'Renzy Mendes'],  // a name for someone on a shared mailbox (never a team member's email here). Christie left 2 Dec; Renzy from 3 Dec
  // Who sees the Hyrre and Indeed appointments' status on Book Appts (Angad, 17 Dec 2026: "Angad, Rubal, Jess, and Satpal, these 4 people
  // should be able to see Hyrre and Indeed appointments status on their logins. Just put that as a rule"). By name. Anyone here who isn't
  // on the booking team (Satpal) gets Book Appts to look at only: bookView
  BOOK_VIEW: ['Angad Oshan', 'Rubal Oshan', 'Jess Grace', 'Satpal Oshan'],
  // The reminders are the office phone's job (Angad, 17 Dec 2026: "Only the Office login should get the alert to send reminders"). From
  // this day the "📲 N to remind for tomorrow" alert for every booking that isn't a BA's own goes to whoever has the office phone
  // (HYRRE.MANAGER) and to nobody else, whoever booked them. Everyone on the booking team can still send from the list ("Jess should be
  // able to send reminders… And Rubal"). Earlier that evening he'd asked for the Indeed bookings' alert to go to Jess, Rubal and the
  // office phone; it was live for an hour and never sent (no 18:00 came). Before this day, and with nobody named for the office phone:
  // each booking's alert goes to whoever booked it, as it always did
  REMIND_OFFICE_FROM: '2026-12-17',
  // Someone who left: until the date, a check-in that names them (or picks them from an old list) is credited to who took
  // over, as if an admin had moved it (Angad, 26 Oct: Fiza left; anyone in for her that week is Angad's). After it: no booker.
  // Their earlier appointments stay theirs (who booked an appointment never changes after the fact: Angad, 27 Oct); the alerts
  // about them go to who took over instead (successorOf), with no end date.
  // Christie Zammit left on 2 Dec 2026 (Angad: "she has left the business as of today… take her off every communication and every
  // access"): anyone in that week who names her, and the alerts about her candidates, go to Renzy, who took her place on 3 Dec
  // (Rubal on 2 Dec, my call; Renzy since she has "same access as Christie had").
  // Mumtaz Farah's recruits count for Monish from 14 Dec 2026 (Angad: she's on his team, "Mumtaz - Henrovia Marketing"; mumtazToMonish
  // switches her record off and makes "Mumtaz Farah" one of his other names). `since`: never before that day (the test runs' days).
  HANDOVER: [{ from: 'Fiza Iqbal', also: ['Fiza', 'Fizza'], to: 'angad@linkmarketing.org.uk', until: '2026-11-01' },
    { from: 'Christie Zammit', also: ['Christie', 'Christy', 'Christy Zammit'], to: 'Renzy Mendes', until: '2026-12-06' },
    { from: 'Mumtaz Farah', to: 'Monish Somalai', since: '2026-12-14', until: '2026-12-31' }],
  BOOK_CO: 'JUSS',                // every applicant applies to JUSS Marketing, whoever books them (Link's own Indeed ad aside: bookCompany)
  BOOK_TIME: '10:00',             // presentations: Mon–Fri at 10:00
  BOOK_REMIND_TIME: '18:00',      // the evening before (Sunday for Monday's): whoever booked them gets "N to remind for tomorrow"
  BOOK_MISSED_TIME: '10:30',      // on the day: anyone booked who hasn't checked in by now "didn't come" (and their booker is told)
  // A BA's own bookings (bookers and presenters, Angad 17 Dec 2026): "Their last confirmation message should go at 10 p.m. the night
  // before", and their people are asked to come in for 9:50 (the presentation is still 10:00, "didn't come" still 10:30)
  BA_REMIND_TIME: '22:00',
  BA_ARRIVE_TIME: '09:50',
  // …and the alerts that keep each BA on top of their own (Angad, 17 Dec: "make sure that the guys keep getting alerts so they can keep
  // on top of their own recruitment. Nothing should be passed on back to the support team"). All to the BA, never the office
  BA_CONFIRM_WAIT_MIN: 10,        // a booking with no confirmation sent after this long (their AI booked it): "📨 N confirmations to send", once per booking
  BA_NUDGE_FROM: '08:00', BA_NUDGE_TO: '21:59',  // …only in these hours (one booked overnight is alerted at 08:00)
  BA_MORNING_TIME: '08:00',       // on the day: "🌅 Today 9:50am: N of yours", who's confirmed and who isn't
  BA_CHASE_TIME: '16:00',         // on the day: anyone who didn't come and still hasn't had "sorry we missed you" or a rebook
  // Weekdays with no 1st appointments (his Christmas & New Year poster: 24, 25, 28, 31 Dec and 1 Jan). Nobody can book one: a BA
  // from 17 Dec, the booking team and the Indeed sessions on his login from 23 Dec 2026 (Angad, with the poster: "You have my rules,
  // which days to book, which not to book… make sure this is followed"). "Sorry we missed you" offers the next open days.
  CLOSED_DAYS: ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-31', '2027-01-01'],
  // BA Academy's break (the same poster: last Academy Mon 14 Dec, "on break from 15 December to 3 January", it resumes Mon 4 Jan):
  // no Day 1 is booked or moved into it
  ACADEMY_BREAKS: [{ from: '2026-12-15', to: '2027-01-03' }],
  BOOK_LENGTH_MIN: 90,            // "done by 11:30" in the reminder: the slot time plus this (the long end of "approximately 60–90 minutes")
  // Who hosts the presentation, by first name (Angad, 12 Nov): "Rubal or Jess will be hosting and expecting you" in the reminder,
  // and "…will have your name ready at the door" on the link's preview card (app/build.js reads this line for the card)
  BOOK_HOSTS: ['Rubal', 'Jess'],
  // Website applicants (Angad, 20 Nov: "Yes, as recommended"): everyone who sends the Apply form on jussmarketing.co.uk comes onto Book Appts
  // within 5 minutes, with a phone alert to the people who call them (webAlerts). The email to the recruitment inbox carries on as before.
  // People are named here by their name in the app, never by an address (this repo is public).
  WEB: {
    CALLERS: ['Rubal Oshan', 'Jess Grace', 'Renzy Mendes'],  // alerted for each new applicant (Christie until she left, 2 Dec; Renzy from 3 Dec)
    STALLED_ALSO: ['Angad Oshan'],  // …and he hears too, once, when nobody has called or booked after STALL_MIN working minutes
    ALERT_FROM: '08:00', ALERT_TO: '20:00',  // alerts go between these, every day; anyone who applies overnight arrives in one alert at ALERT_FROM
    WORK_FROM: '09:00', WORK_TO: '18:00', STALL_MIN: 60,  // "one working hour": Monday to Friday between these
    CARD_DAYS: 14,      // off the card after this, whatever happened (the same blanket rule as a missed Day 1 on Chase)
    KEEP_DAYS: 180,     // the app's copy is deleted this long after they applied: before the website's own 6 months, so it never outlives it
    BACKFILL_DAYS: 30,  // at switch-on: the last month's with no record in the app come in quietly (one summary alert)
    // Which office they applied for: the website's form asks since 29 Dec 2026 (Slough, Cardiff; Manchester since 30 Dec).
    // **This app is for Slough only (Angad, 30 Dec 2026: "only for Slough… and no Cardiff as well").** server/site.js reads Slough's
    // applications alone, so nobody for another office comes onto the card; they reach the team by the website's email. What follows
    // is kept as the second lock, and for the day he asks for an office back: a row that does carry another city (webAway) is marked,
    // says so in its alert, comes off as "Sorted for Cardiff", and is never booked into HOME's 10:00 in one tap.
    CITIES: ['Slough', 'Cardiff', 'Manchester'], HOME: 'Slough',
    // Link's own website too (Angad, 30 Dec 2026: on linkmarketing.org.uk's Apply page "there should be two options: Slough, Manchester…
    // and all the applications should come into the J&L recruitment app"). server/site.js reads that website's list as well
    // (site.applications) and marks each of its rows 'link'. They come onto the same card, to the same callers, marked LINK: booked
    // from the card they are a LINK booking (the confirmation, reminder and their page are Link Marketing's). Someone who picked
    // Manchester there is on the card marked Manchester and is never booked into Slough's 10:00 in one tap (webAway, as above).
    // The JUSS website's Cardiff and Manchester applicants still never come here (his decision the same day, above).
    SITES: { link: { key: 'LINK', name: 'Link', co: 'LINK' } },
  },
  // Hyrre (Angad, 27 Oct): its AI caller "Megan" screens Slough's CVs and pencils them into the 10:00; Rubal approves them in Hyrre.
  // At 08:45 and 15:45 (no backups since 2 Dec 2026, no 16:45 since 3 Dec) a scheduled task on Angad's computer reads the approved ones from Hyrre (Rubal's login, look-only) and sends
  // them here (hyrreImport). They show on Book Appts as booked by Megan Hyrre (Office Recruitment, no incentive), or by Rubal / Jess when
  // Hyrre's note says they booked them by hand. Hyrre sends their confirmation and its reminders; since 30 Oct the team also sends our
  // reminder (signed Megan, 18:00 the evening before or after the 08:45 pull). Megan's alerts go to ALERTS_TO. No pull by LATE on a
  // weekday: the booking team hears about it.
  // MARK_FROM: from this day the pulls also mark Hyrre's attended / no-show from our check-ins (Script Property HYRRE_MARK_FROM wins);
  // MARK_PULL: the first pull after the presentation (the scheduled tasks run at 08:45 and 15:45; 11:45 until 2 Dec 2026).
  HYRRE: { PIPELINE: '403', BOOKER: 'Megan Hyrre', ALERTS_TO: ['rubal@jussmarketing.co.uk', 'jess@linkmarketing.org.uk'], LATE: '09:15', MARK_FROM: '2026-11-02', MARK_PULL: '15:45',
    // Whoever has the office phone (the number Hyrre's texts come from), by name: only they send Megan's, and her alerts reach them too.
    // Christie Zammit 5 Nov to 2 Dec 2026; nobody on 2 Dec; Renzy from 3 Dec ("same access as Christie had"). Whoever sends them, Megan's
    // are signed plain "Megan" (Angad, 2 Dec).
    MANAGER: 'Renzy Mendes' },
  D1_RESULTS_TIME: '09:00',       // the morning after a Day 1: the results to admins (Angad's Tuesday list, 27 Oct)
  D1_RESULTS_FROM: '2026-11-02',  // the first Day 1 with FR / HF set in the app (26 Oct's were only on paper): no alert with a wrong split
  OFFICE_BOOKERS: ['Fiza Iqbal', 'Christie Zammit', 'Renzy Mendes'],  // with the admins, "Office" in the results' starts by booker (bookings made from the office). Fiza and Christie have left: kept so their past weeks read as they happened
  // Bookings credited to someone else (Angad, 16 Dec 2026: the Indeed sessions, "Indeed : Link marketing" and "Juss Indeed Sales
  // Assistant", book Indeed applicants in Book Appts from his login; "the appointments that come in from there should be credited to
  // Jess and her J&L recruitment app login. For the bulletin, for everywhere"). A new booking made by `by` with that source is `to`'s.
  // Booked or picked as themselves, credited to someone else (Angad, 17 Dec 2026: "Rubal's appointment also goes to Jess in the office…
  // And Satpal's appointments are also credited to Jess. Make it a rule"): the office's appointments read as one name, Jess, on the
  // weekly stats, the bulletins and Appts Attended. From the week of Mon 14 Dec; earlier weeks read as they happened. Their bookings on
  // Book Appts stay theirs (their reminders, their alerts): it's the appointment, once the person checks in, that is Jess's.
  CREDIT_TO: [{ from: 'Rubal Oshan', to: 'Jess Grace', since: '2026-12-14' }, { from: 'Satpal Oshan', to: 'Jess Grace', since: '2026-12-14' }],
  BOOK_CREDIT: [{ by: 'Angad Oshan', source: 'Indeed', to: 'Jess Grace', since: '2026-12-16' }],  // since: never before that day (the test runs' days)
  // Admins whose appointments are on the bulletins all the same (the office's aren't: Angad, 19–20 Nov). Jess since 16 Dec, for the
  // Indeed appointments credited to her. Only the bulletins: Day 1, the poster and the bell sheets still read her as Office.
  // since: from that week's appointments on (earlier weeks read as they happened). until: the last day they're on the bulletins
  // (Angad, 21 Dec 2026: "moving forward, I want you to take off Jess and Renzy because she's recruiting for the office… Of the
  // bulletins"): Jess's appointments from Mon 21 Dec are the office's again, off every poster; up to Sun 20 Dec they read as they did.
  // Renzy (the recruiter, an admin and in OFFICE_BOOKERS) was never on them. Appts Attended keeps Jess's row (it goes by since only)
  BULLETIN_NOT_OFFICE: [{ name: 'Jess Grace', since: '2026-12-14', until: '2026-12-20' }],
  // Badges (Angad, 10 Nov: printed from the app, not Canva): NDCS's expiry unless one is typed for them. HelloFresh's is on its artwork.
  BADGE_EXPIRY: { FR: '2027-03-31' },
  // Who makes them (Angad, 10 Nov: "Jess and Rubal and Christy should be able to do it from their accounts, these three people only"), by name.
  // Christie left on 2 Dec 2026; Renzy from 3 Dec, in her place
  BADGE_TEAM: ['Jess Grace', 'Rubal Oshan', 'Renzy Mendes'],
  AVAIL_REMIND_TIME: '18:00',     // after Tuesday's 2-3pm one-to-ones: done vs missing → admins (all starters) and each coach (their own)
  // Nobody goes on a bell sheet until their campaign has been tapped on their Day 1 row (Angad, 17 Dec 2026, with three campaigns: two JUSS
  // starters went on the HF sheet on its company default and were moved to The Modern Milkman two days later). From the Day 1 week ending this
  // day: Monday 21 Dec's starters are the first.
  BELL_TAP_FROM: '2026-12-27',
  EMAIL_ALERTS: false,            // true = also email every alert. Push is used when OneSignal keys are set.
  SESSION_DAYS: 30,               // staff stay logged in for this long
  SHEET_ID: '',                   // the data Sheet; only needed if this script isn't opened from the Sheet itself
  HISTORY_SOURCE_ID: '',           // the old Google Form sheet: its id is the Script Property HISTORY_SOURCE_ID (never in this public repo)
  HISTORY_SOURCE_TAB: 'Form Responses 1',
};

// Right-to-work options. level: ok | visa (ask expiry) | check (amber) | no (red, not paid)
const RTW = [
  ['British or Irish citizen', 'ok'],
  ['Settled status / Indefinite Leave to Remain', 'ok'],
  ['Pre-settled status', 'ok'],
  ['Refugee / humanitarian protection', 'ok'],
  ['Graduate visa (PSW)', 'visa'],
  ['Spouse / partner / family visa', 'visa'],
  ['Dependant of a Skilled Worker', 'visa'],
  ['Youth Mobility visa', 'visa'],
  ['BNO visa', 'visa'],
  ['Ukraine scheme', 'visa'],
  ['Dependant of a student', 'check'],
  ['Student visa (Tier 4)', 'no'],
  ['Skilled Worker / Health & Care visa', 'no'],
  ['Asylum seeker (decision pending)', 'no'],
  ['I need visa sponsorship', 'no'],
  ['Other', 'check'],
];

// Admins can add, edit, switch off and delete users. Created by setup().
const ADMINS = [
  { name: 'Angad Oshan', email: 'angad@linkmarketing.org.uk', company: 'LINK' },
  { name: 'Jess Grace', email: 'jess@linkmarketing.org.uk', company: 'LINK' },
  { name: 'Satpal Oshan', email: 'satpal@jussmarketing.co.uk', company: 'JUSS' },
  { name: 'Rubal Oshan', email: 'rubal@jussmarketing.co.uk', company: 'JUSS' },
];

const OUTCOMES = ['Academy booked', 'Thinking it over', 'Call back', 'No answer', 'Declined', 'Not suitable'];
/** The answers that come with a call-back time and its reminder: "Thinking it over" (they've heard it, want to think), and "Call back"
 *  (Angad, 30 Oct: they were busy, so the team couldn't log an answer; they picked a day and time to be called back). */
const CALLBACK_OUTCOMES = ['Thinking it over', 'Call back'];
function wantsCallback(o) { return CALLBACK_OUTCOMES.indexOf(o) >= 0; }

/** New starter onboarding (admins): Databyte, then the "Your Brand Ambassador Journey Begins!" email (Rubal's wording, LINK / JUSS). */
const ONBOARD = {
  DATABYTE_URL: 'https://uk.databyte.live/onboarding/dashboard/list',
  FIELDIQ_URL: 'https://www.tfo.group/fieldiqdownload',  // TFO's "How to Download the App" page: the first download goes through it (Angad, 5 Nov: the app can't be found in the App Store); "sign in using your usual Databyte details"
  LINK: {
    brand: 'Link Marketing', colour: '#F3901D', phone: '073110 27272 / 074789 60080', maps: 'https://maps.app.goo.gl/2wmckhXokt3KhCyE9', day3: true,
    preCoaching: ['Link Marketing BA Academy - Pre Coaching Module - Fill in form', 'https://forms.office.com/pages/responsepage.aspx?id=QT4blMNFxEuaVSUMKK6uNT5ZuU1A_UdDsSk-r6KY6olUQ0JEWFU0NDU1MEI5REZZRzY3WEc1SEVaTC4u&route=shorturl'],
    client: ['NDCS', 'https://www.ndcs.org.uk/'], magazine: ['Link Magazine', 'https://www.linkmarketing.org.uk/magazine/'],  // moved off Manus with the website, 21 Oct 2026
    playbook: ['Link Org Playbook', 'https://link-fr-playbook.vercel.app/'],  // was "Link FR Playbook" (renamed 21 Oct; same address)
    from: 'jess@linkmarketing.org.uk',  // welcome emails only ever go from Jess's or Rubal's inbox (either can send either brand)
    // Week 1, day by day (same as the welcome page's WEEK1 in JS.html): [emoji, what, time, about]
    week1: [
      ['🗓️', 'Induction Day', '1:30pm – 6:00pm', 'Meet the team and learn more about the industry. Expected finish between 5:30 and 6:00 PM.'],
      ['🏢', 'Sales Coaching', '1:00pm – 6:00pm', 'Deep dive into office-based sales coaching. Expected finish between 5:30 and 6:00 PM.'],
      ['👣', 'Practical Learning Day', '10:00am – 8:30pm', 'Meet your 1-on-1 coach & mentor and shadow them.'],
      ['💰', 'Sales Days', '10:30am – 8:30pm', '1st day on badge! Your coach is side by side with you. Apply what you’ve learnt and bag your incentives.'],
    ],
  },
  JUSS: {
    brand: 'JUSS Marketing', colour: '#E4613F', phone: '077823 77774', maps: 'https://maps.app.goo.gl/n2wTFyzScHLr1Voy9', day3: false,
    client: ['Hello Fresh', 'http://www.hellofresh.co.uk/'], clientTMM: ['The Modern Milkman', 'https://themodernmilkman.co.uk/'], website: ['JUSS Marketing', 'https://jussmarketing.co.uk/'], magazine: ['JUSS Magazine', 'https://jussmarketing.co.uk/magazine/'],  // moved off Manus with the JUSS website, 21 Oct 2026
    playbook: ['JUSS Playbook', 'https://juss-playbook.vercel.app/'],  // its own address since 21 Oct 2026 (juss-hf-playbook.vercel.app is the same app and keeps working)
    from: 'rubal@jussmarketing.co.uk',
    week1: [
      ['🗓️', 'Induction Day', '1:30pm – 6:00pm', 'Meet the team and learn more about the industry. Expected finish between 5:30 and 6:00 PM.'],
      ['🏢', 'Sales Coaching', '1:00pm – 6:00pm', 'Deep dive into in-house sales coaching. Expected finish between 5:30 and 6:00 PM.'],
      ['👣', 'Practical Learning Day', '10:00am – 8:30pm', 'Meet your 1-on-1 coach & mentor and shadow them.'],
      ['💰', 'Sales Days', '10:30am – 8:30pm', '1st day on badge! Your coach is side by side with you. Apply what you’ve learnt and bag your incentives.'],
    ],
  },
};

const SHEETS = {
  Users: ['id', 'name', 'email', 'company', 'roles', 'active', 'created_at', 'aliases'],
  Candidates: [
    'id', 'created_at', 'attended_date', 'week_ending', 'resume_token',
    'full_name', 'mobile', 'email', 'over18', 'booker_typed', 'booker_id', 'booker_name', 'company',
    'source', 'rtw', 'visa_expiry', 'privacy_ok',
    'repeat_of', 'repeat_info', 'repeat_block',
    'in_room', 'presenter_id', 'presenter_name', 'rag', 'stars', 'tags', 'notes', 'notes_at',
    'eval_at', 'q1_excitement', 'q2_stood_out', 'q3_reason', 'q4_situation', 'q4_looking_for',
    'q5_start_date', 'q6_days', 'q7_commute', 'q8_resilience', 'q9_results_paid', 'q9_results_detail',
    'q10_door', 'q11_coach', 'q12_bdp_stage', 'q12_bdp_why', 'q13_unspent', 'q14_questions',
    'outcome', 'academy_date', 'outcome_notes', 'outcome_by', 'outcome_at', 'outcome_late',
    'admin_status', 'admin_note', 'admin_by', 'admin_at',
    'pay_excluded', 'pay_excluded_reason', 'thanks_sent_at', 'offer_sent_at',
    'welcome_token', 'academy_confirmed_at',
    'p_why_sales', 'p_why_sales_note', 'p_interesting', 'eval_edited_at', 'thanks_by', 'no_whatsapp', 'day1_status', 'day1_by', 'day1_at', 'day1_reminded_at', 'day1_reminded_by', 'recruit_source', 'databyte_at', 'databyte_by', 'onboard_email_at', 'onboard_email_by',
    'brand',  // LINK / JUSS: the company they join (their messages, welcome page, welcome email), when it isn't their booker's: their placement's, or their booking's
    'presented_by_id', 'presented_by',  // who ran the presentation, from their evaluation (a presenter on the team, a typed name, or "Not sure")
    'offer_by', 'offer_via', 'offer_co', 'thanks_via', 'thanks_co',  // the BA Academy Day 1 details / thank-you: who sent it, how (whatsapp / sms / email), as which company
    'outcome_log',  // every call outcome logged, oldest first: [{at, by, o: outcome, d: Day 1 date, cb: call back at, late: 1, n: notes}]
    'callback_at', 'callback_by_id', 'callback_nudged',  // "Thinking it over": when they asked to be called back, who logged it (gets the reminder), reminder sent for
    'booking_id', 'booking_note',  // booked from the app after a call (Bookings tab): which booking, and the notes for the presenter
    'campaign',  // HF / FR: where they're placed, set on Day 1. Blank = their company's (JUSS = HF, LINK = FR). Angad's 26 Oct
                 // list: 6 JUSS starters went to FR, so the company alone can't say (27 Oct)
    'day1_left_at', 'day1_left_by',  // arrived on Day 1 but didn't come back after it (still a Day 1 start)
    'fieldiq_at', 'fieldiq_by',  // unused: a FieldIQ tick on Day 1, built and taken out on 29 Oct (Angad: "no more ticks"); kept so the columns stay put
    'admin_note_private',  // an admin's decision on a declared conviction: its notes are the admins' only (shape). NEW COLUMNS GO HERE, AT THE END, ALWAYS:
                           // on 11 Nov this one went in beside admin_note, and every read of this tab stopped for 13 minutes (readTable's check)
  ],
  // Presentations booked after a call. status: booked · came (checked in) · no_show (rebooked after missing it) · cancelled.
  // Each message sent (confirmation, reminder, "sorry we missed you"): when, by whom, how.
  Bookings: ['id', 'created_at', 'booked_by_id', 'booked_by', 'first_name', 'last_name', 'mobile', 'source', 'notes',
    'slot_date', 'slot_time', 'company', 'status', 'rebook_of', 'no_whatsapp',
    'confirm_at', 'confirm_by', 'confirm_via', 'confirmed_at', 'confirmed_by', 'remind_at', 'remind_by', 'remind_via',
    'missed_at', 'missed_by', 'missed_via', 'candidate_id', 'came_at', 'updated_at',
    'confirm_token',  // their "You're booked in" page (booked.html?t=…) with the CONFIRM button
    'hyrre_id', 'hyrre_at',  // booked in Hyrre (its application id) and when the morning pull last saw it there
    'short_code',  // their page's short link (…/b/<code>): 8 random letters and numbers, nothing about them in it
    'welcome_at', 'welcome_by', 'welcome_via',  // unused since 30 Nov 2026: Megan's same-day welcome, taken out (Angad: "not needed… I just need the reminders for the next day")
    'ba', 'account',  // booked by a BA, a booker or presenter, for themselves (17 Dec 2026), and the Indeed account they applied to (their messages and page use its name)
    'nudged_at'],  // a BA's: when they were alerted that its confirmation hadn't been sent (once per booking)
  History: ['attended_date', 'full_name', 'mobile', 'email', 'booker_raw', 'presenter_raw'],
  Codes: ['email', 'code_hash', 'expires', 'attempts'],
  Sessions: ['token', 'user_id', 'expires'],
  Log: ['at', 'user', 'action', 'candidate_id', 'detail'],
  // New starters' availability, Week 1 and Week 2 (Angad, 27 Oct: replaces the "NS Availability" Google Sheet). One row per
  // starter, kept for good (his call): name and mobile are copied in, so the 6-month clear-out of Candidates doesn't touch it.
  // w1 / w2: Monday to Sunday, one letter a day: I = in, O = out, - = not said yet.
  Availability: ['id', 'created_at', 'week_ending', 'candidate_id', 'day1_date', 'full_name', 'mobile', 'company', 'coach_id', 'coach_name',
    'driver', 'w1', 'w2', 'notes', 'has_photo', 'updated_at', 'updated_by', 'campaign', 'removed_at', 'removed_by', 'grade', 'grade_by', 'grade_at',
    // their ID badge (Angad, 10 Nov): the number(s) the client gives (NDCS one, HelloFresh three, one a line), NDCS's expiry if not the usual
    'badge_no', 'badge_expiry', 'badge_by', 'badge_at', 'badge_printed_at', 'badge_printed_by', 'badge_camp', 'photo_at',
    'photo_hd'],  // TRUE = their photo is also kept full size (PHOTO_HD, 23 Nov). NEW COLUMNS GO HERE, AT THE END, ALWAYS
  StarterPhotos: ['id', 'data', 'updated_at'],  // one photo per Availability row (same id): the small copy for lists, a JPEG as a data: URL
  // Everyone who sent the Apply form on jussmarketing.co.uk (Angad, 20 Nov), copied from the website's own list every 5 minutes.
  // site_id: the application's number on that list (never added twice). status: new (to call) · booked · closed.
  // tries: "No answer" taps. alert_at / stalled_at: their alerts, marked before they go. backfill: applied before switch-on.
  Applicants: ['id', 'created_at', 'site_id', 'applied_at', 'first_name', 'last_name', 'mobile', 'email', 'right_to_work', 'preferred_day',
    'can_start', 'how_heard', 'note', 'status', 'tries', 'tried_at', 'tried_by', 'booking_id', 'closed_at', 'closed_by', 'closed_why',
    'alert_at', 'stalled_at', 'backfill', 'again_at', 'updated_at', 'city', 'site'],
};

// ───────────────────────── WEB APP ─────────────────────────
function doGet(e) {
  const p = (e && e.parameter) || {};
  const mode = p.app === 'staff' ? 'staff' : (['eval', 'welcome'].indexOf(p.go) >= 0 ? p.go : 'checkin');
  let out;
  if (CONFIG.PUBLIC_URL) {
    // Only Code.gs is needed in Apps Script: the screens load from the app's own web address.
    const b = CONFIG.PUBLIC_URL;
    out = HtmlService.createHtmlOutput('<!DOCTYPE html><html><head><base target="_top"><meta charset="utf-8">' +
      '<link rel="stylesheet" href="' + b + 'app.css"></head><body>' +
      '<div id="boot" data-mode="' + esc(mode) + '" data-k="' + esc(p.t) + '" data-cid="' + esc(p.c) + '"></div>' +
      '<div id="app"><div class="loading">Loading…</div></div><div id="toast" class="toast" hidden></div>' +
      '<script src="' + b + 'logos.js"></script><script src="' + b + 'qr.js"></script><script src="' + b + 'app.js"></script></body></html>');
  } else {
    // No web address: serve the bundled HTML files (Index, Styles, JS, Logos, QR) from this project.
    const t = HtmlService.createTemplateFromFile('Index');
    t.mode = mode; t.k = p.t || ''; t.cid = p.c || '';
    out = t.evaluate();
  }
  return out
    .setTitle(CONFIG.APP_NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

/** JSON API for the installable app (GitHub Pages). Plain-text POST keeps it a CORS "simple request". */
function doPost(e) {
  let req = {};
  try { req = JSON.parse((e && e.postData && e.postData.contents) || '{}'); } catch (err) { req = {}; }
  return ContentService.createTextOutput(JSON.stringify(api(req))).setMimeType(ContentService.MimeType.JSON);
}

function include(name) {
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

// ───────────────────────── MOVE TO SUPABASE (the Vercel back end, server/) ─────────────────────────
// This same file also runs on Vercel, where SUPABASE_BACKEND is defined and none of this applies. On Google it is:
//  - the email relay: Vercel asks Google to send its emails, so they still go from Gmail ("send mail as" Jess / Rubal / Fiza);
//  - the handover: the Sheet's tabs and settings, read once on switch day (relayExport);
//  - the switch: FROZEN = saves wait ("Trying again…", phones retry by themselves) while the data is copied;
//    MOVED_TO = every request from a phone that still has the old address open is passed on to Vercel. Undo = relaySwitch({ to: '' });
//  - the JUSS earnings summaries: Satpal's weekly email lands in this account, so the JUSS Playbook fetches them here (relayEarnings);
//  - the bell sheets: the week's new starters into their NEW STARTS section (relayBell).
// Every relay call carries Vercel's RELAY_SECRET (a long random key in Vercel's settings). Only its SHA-256 fingerprint
// is here (safe to publish: it can't be turned back into the key), so nobody has to copy the key into Google.
const RELAY_SECRET_SHA256 = 'f648c4393028bfc5db8e40b94fd30bb09f068d190d024534f9c9e88e076a3163';
const RELAY_ACTIONS = { relayInfo: relayInfo, relayMail: relayMail, relayExport: relayExport, relayFreeze: relayFreeze, relaySwitch: relaySwitch, relayMirror: relayMirror, relayEarnings: relayEarnings, relayBell: relayBell };
/** The live copy for the team (19 Oct): Vercel writes each tab here every 5 minutes when it changed, so the Sheet keeps
 *  showing today's people. Read-only: the app's data lives in Supabase, and edits made here are overwritten (each tab
 *  warns before an edit). Never the login tabs. Everything as plain text, so mobiles keep their leading 0. */
const MIRROR_SKIP = ['Sessions', 'Codes'], MIRROR_INFO = 'ℹ️ Live copy';
function relayMirror(req) {
  relayCheck(req);
  const name = String(req.tab || ''), head = (req.headers || []).map(String), rows = req.rows || [];
  if (!/^[A-Za-z][\w ]{0,40}$/.test(name) || MIRROR_SKIP.indexOf(name) >= 0) throw new Error('Not allowed');
  const book = ss(), width = Math.max(1, head.length);
  const sh = book.getSheetByName(name) || book.insertSheet(name);
  const cell = v => (v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const values = [head.length ? head : ['']].concat(rows.map(r => head.map((_, i) => cell(r[i]))));
  if (sh.getMaxColumns() < width) sh.insertColumnsAfter(sh.getMaxColumns(), width - sh.getMaxColumns());
  if (sh.getMaxRows() < values.length) sh.insertRowsAfter(sh.getMaxRows(), values.length - sh.getMaxRows());
  sh.getRange(1, 1, sh.getMaxRows(), sh.getMaxColumns()).clearContent();
  sh.getRange(1, 1, values.length, width).setNumberFormat('@').setValues(values);
  sh.setFrozenRows(1);
  if (!sh.getProtections(SpreadsheetApp.ProtectionType.SHEET).length) {
    sh.protect().setWarningOnly(true).setDescription('Live copy from the recruitment app: changes here are overwritten every 5 minutes. Use the app.');
  }
  const info = book.getSheetByName(MIRROR_INFO) || book.insertSheet(MIRROR_INFO, 0);
  info.getRange(1, 1, 3, 1).setValues([['Live copy from the recruitment app (jl-recruitment.vercel.app)'],
    ['Updated every 5 minutes. Read-only: changes made in this Sheet are overwritten, so make them in the app.'],
    ['Last copy: ' + nowStr() + ' (' + name + ')']]);
  return { tab: name, rows: rows.length };
}
function onSupabase() { return typeof SUPABASE_BACKEND !== 'undefined'; }
function relayCheck(req) {
  const want = onSupabase() ? '' : String(PropertiesService.getScriptProperties().getProperty('RELAY_SECRET_SHA256') || RELAY_SECRET_SHA256);
  const given = String((req && req.secret) || ''), got = given.length >= 32 ? sha(given) : '';
  let diff = want && got.length === want.length ? 0 : 1;
  for (let i = 0; i < got.length && i < want.length; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  if (!want || diff) throw new Error('Not allowed');
}
function relayInfo(req) {
  relayCheck(req);
  const p = PropertiesService.getScriptProperties();
  let quota = -1; try { quota = MailApp.getRemainingDailyQuota(); } catch (e) { /* not available */ }
  let aliases = []; try { aliases = GmailApp.getAliases(); } catch (e) { console.error(e); }
  return { owner: scriptEmail(), quota: quota, aliases: aliases, frozen: !!p.getProperty('FROZEN'), movedTo: p.getProperty('MOVED_TO') || '',
    timers: ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction()),
    // The phone-alert key stays in Google's Script Properties; Vercel asks for it here instead of anyone copying it
    onesignalKey: req.withKeys ? p.getProperty('ONESIGNAL_API_KEY') || '' : undefined };
}
function relayMail(req) {
  relayCheck(req);
  const m = req.mail || {};
  if (m.via === 'mail') MailApp.sendEmail(m.msg);
  else GmailApp.sendEmail(m.to, m.subject, m.body, m.opts || {});
  return { sent: true };
}
/** Every tab exactly as readTable sees it (text), plus the Script Properties (never the secret ones). */
function relayExport(req) {
  relayCheck(req);
  const tabs = {};
  ss().getSheets().forEach(sh => {
    const values = sh.getDataRange().getValues().map(r => r.map(v => (v === null || v === undefined ? '' : String(v))));
    tabs[sh.getName()] = { headers: values.length ? values[0] : [], rows: values.slice(1), max_rows: sh.getMaxRows(), max_cols: sh.getMaxColumns() };
  });
  const props = PropertiesService.getScriptProperties().getProperties(), secret = ['RELAY_SECRET_SHA256', 'ONESIGNAL_API_KEY', 'FROZEN', 'MOVED_TO', 'SS_ID'];
  secret.forEach(k => { delete props[k]; });
  return { at: nowStr(), tabs: tabs, props: props };
}
/** on: saves wait and Google's timers stop (nothing changes in the Sheet while it's copied). off: back to normal. */
function relayFreeze(req) {
  relayCheck(req);
  const p = PropertiesService.getScriptProperties();
  if (req.on) { p.setProperty('FROZEN', nowStr()); ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t)); }
  else { p.deleteProperty('FROZEN'); if (!p.getProperty('MOVED_TO')) installTriggers(); }
  return { frozen: !!req.on };
}
/** to = the Vercel API address: pass everything on and stop Google's timers (Vercel runs them). to = '' undoes it. */
function relaySwitch(req) {
  relayCheck(req);
  const p = PropertiesService.getScriptProperties();
  if (req.to) {
    p.setProperty('MOVED_TO', String(req.to));
    ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  } else {
    p.deleteProperty('MOVED_TO');
    installTriggers();
  }
  p.deleteProperty('FROZEN');
  return { movedTo: p.getProperty('MOVED_TO') || '' };
}
/** JUSS Playbook scorecard (Angad, 25 Oct 2026: "I don't want to be every week that email comes in… figure out a way for
 *  you to open it up"). Satpal's "HF & GC ES WE dd.mm.yy - JUSS" email comes into this account every week; the JUSS
 *  Playbook asks here for its HelloFresh and Green Chef earnings summaries. Read only: one fixed search, only Satpal's
 *  messages, only the "… Earnings Summary … .xlsx" files; nothing in Gmail is marked, moved or changed.
 *  seen = message ids the JUSS Playbook already has (they come back without their files); limit = new ones with files. */
const EARNINGS_QUERY = 'from:satpal@jussmarketing.co.uk subject:ES subject:JUSS has:attachment filename:xlsx';
function relayEarnings(req) {
  relayCheck(req);
  const seen = (req.seen || []).map(String), limit = Math.max(1, Math.min(4, Number(req.limit) || 1)), emails = [];
  GmailApp.search(EARNINGS_QUERY, 0, 12).forEach(t => t.getMessages().forEach(m => {
    if (!/satpal@jussmarketing\.co\.uk/i.test(m.getFrom())) return;
    const files = m.getAttachments().filter(a => /earnings summary.*\.xlsx$/i.test(a.getName()));
    if (files.length) emails.push({ id: m.getId(), date: m.getDate().toISOString(), subject: m.getSubject(), files: files });
  }));
  emails.sort((a, b) => (a.date < b.date ? 1 : -1));
  let sent = 0;
  return { emails: emails.map(e => {
    const send = seen.indexOf(e.id) < 0 && sent < limit;
    if (send) sent++;
    return { id: e.id, date: e.date, subject: e.subject, names: e.files.map(a => a.getName()),
      files: send ? e.files.map(a => ({ name: a.getName(), data: Utilities.base64Encode(a.getBytes()) })) : undefined };
  }) };
}
/** The week's new starters onto a bell sheet (Angad, 27 Oct; Vercel's 5-minute timer, server/bell.js): into the empty rows of
 *  the NEW STARTS section on that week's tab, columns A and B only (NAME, COACH). The plan already typed in those rows (BA AC =
 *  BA Academy, in-house, Monday and Tuesday; S = Shadow day, Wednesday; NS on FR) and every formula stay as they are: nothing is
 *  inserted, moved or deleted, and a name that's already there is left alone. rows = [[name, coach], …] → each 'added',
 *  'already' or 'full'. */
function relayBell(req) {
  relayCheck(req);
  const id = String(req.id || ''), we = String(req.we || ''), section = bellNorm(req.section), rows = (req.rows || []).slice(0, 80);
  if (!/^[\w-]{25,80}$/.test(id) || !/^\d{4}-\d\d-\d\d$/.test(we) || section.indexOf('NEW START') !== 0) throw new Error('Not allowed');
  const book = SpreadsheetApp.openById(id), title = String(book.getName()).trim();
  const sh = book.getSheets().filter(x => bellTabDate(x.getName()) === we)[0];
  if (!sh) return { title: title, error: 'no tab' };
  const v = sh.getDataRange().getDisplayValues(), a = i => bellNorm(v[i][0]);
  let start = v.findIndex((r, i) => a(i) === section);
  if (start < 0) { const like = v.map((r, i) => i).filter(i => a(i).indexOf('NEW START') === 0); start = like.length === 1 ? like[0] : -1; }
  if (start < 0) return { title: title, tab: sh.getName(), error: 'no section' };
  const free = [], have = {};
  for (let i = start + 1; i < v.length; i++) {
    // The end: a blank row, the next section's title (a name and nothing else) or the totals
    if (!v[i].slice(1).some(x => String(x).trim()) || /DO NOT TOUCH/.test(a(i))) break;
    if (a(i)) have[bellKey(v[i][0])] = true; else if (!bellNorm(v[i][1])) free.push(i + 1);
  }
  return { title: title, tab: sh.getName(), rows: rows.map(r => {
    const name = String(r[0] || '').trim(), key = bellKey(name);
    if (!key) return 'skipped';
    if (have[key]) return 'already';
    if (!free.length) return 'full';
    sh.getRange(free.shift(), 1, 1, 2).setValues([[name, String(r[1] || '').trim()]]);
    have[key] = true;
    return 'added';
  }) };
}
function bellNorm(s) { return String(s || '').trim().replace(/\s+/g, ' ').toUpperCase(); }
/** Who a name on the sheet is, however it was typed: first and last word, letters only, no accents or nickname in brackets
 *  ("HILAIRE (EMMANUEL) EBILA" = "HILAIRE EBILA", "BHULLER-SINGH" = "BHULLER SINGH", "JOSÉ" = "JOSE"). */
function bellKey(s) {
  const w = bellNorm(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\([^)]*\)/g, ' ').replace(/[^A-Z ]+/g, ' ').trim().split(/\s+/).filter(String);
  return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : w.join(' ');
}
/** The team's tab names vary ("WE 01.11.26", "WE 5.07.26", " WE 23.11.2025"): the date they stand for, or ''. */
function bellTabDate(name) {
  const m = /^\s*W\/?E\s*(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})\s*$/i.exec(String(name || ''));
  if (!m) return '';
  const two = n => ('0' + n).slice(-2);
  return (m[3].length === 2 ? '20' + m[3] : m[3]) + '-' + two(m[2]) + '-' + two(m[1]);
}
function switchover(req) {
  if (onSupabase()) return null;
  const p = PropertiesService.getScriptProperties(), to = p.getProperty('MOVED_TO');
  if (to) {
    const r = UrlFetchApp.fetch(to, { method: 'post', contentType: 'text/plain', payload: JSON.stringify(req), muteHttpExceptions: true });
    try { return JSON.parse(r.getContentText()); } catch (e) { return { ok: false, retry: true, error: 'Lots of people are sending at once. Trying again…' }; }
  }
  if (p.getProperty('FROZEN')) return { ok: false, retry: true, error: 'Lots of people are sending at once. Trying again…' };
  return null;
}

/** Single entry point for the browser: google.script.run.api({action, token, ...}) */
function api(req) {
  MEMO = {};
  try {
    if (RELAY_ACTIONS[req.action]) return { ok: true, data: RELAY_ACTIONS[req.action](req) };
    const moved = switchover(req);
    if (moved) return moved;
    const fn = PUBLIC_ACTIONS[req.action];
    if (fn) return { ok: true, data: fn(req) };
    const sfn = STAFF_ACTIONS[req.action];
    if (!sfn) throw new Error('Unknown action');
    const user = userFromToken(req.token);
    if (!user) return { ok: false, auth: true, error: 'Please log in again.' };
    return { ok: true, data: sfn(req, user) };
  } catch (err) {
    const msg = String((err && err.message) || err);
    // Google being busy (lock queue, too many at once, a Sheets hiccup) → the app retries by itself
    const retry = !!(err && err.retry) || /timed out|Service invoked too many|try again later|Lock|Service Spreadsheets|Service error/i.test(msg);
    return { ok: false, error: retry ? 'Lots of people are sending at once. Trying again…' : msg, retry: retry };
  }
}

// ───────────────────────── UTIL ─────────────────────────
function ss() {
  if (MEMO._ss) return MEMO._ss;
  const id = PropertiesService.getScriptProperties().getProperty('SS_ID');
  return (MEMO._ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActive());
}
function sheet(name) { return ss().getSheetByName(name) || newTab(name); }
/** A tab a new version added (Bookings, 23 Oct) is made the first time it's needed, so nothing has to be run by hand. */
function newTab(name) {
  const cols = SHEETS[name];
  if (!cols) return null;
  const sh = ss().insertSheet(name);
  ensureCols(sh, cols.length, name);
  sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
  sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
  sh.setFrozenRows(1);
  return sh;
}

let MEMO = {};  // sheet reads cached for the length of one request
function readTable(name, retried) {
  if (MEMO[name]) return MEMO[name];
  const sh = sheet(name);
  const values = sh.getDataRange().getValues();
  const headers = values.shift().map(String);
  const want = SHEETS[name];
  if (want) tidyHeaders(sh, name, headers, values);
  if (want && headers.length < want.length && headers.every((h, i) => h === want[i])) {
    // New version added columns: append their headers so nothing needs re-running.
    const add = want.slice(headers.length);
    ensureCols(sh, want.length, name);
    sh.getRange(1, headers.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
    sh.getRange(1, headers.length + 1, sh.getMaxRows(), add.length).setNumberFormat('@');
    add.forEach(h => headers.push(h));
  }
  // Rows are written by column position, so a column inserted or moved by hand would scramble data. Stop instead.
  if (want && !want.every((h, i) => headers[i] === h)) {
    // Someone else's request may be adding a new version's columns this very second: look again once before giving up
    if (!retried) { Utilities.sleep(1500); SpreadsheetApp.flush(); return readTable(name, true); }
    throw new Error('The "' + name + '" tab\'s columns were changed in the Google Sheet. Undo that change (File → Version history) and try again.');
  }
  const rows = values.map((r, i) => {
    const o = { _row: i + 2 };
    headers.forEach((h, j) => { o[h] = r[j] === null || r[j] === undefined ? '' : String(r[j]); });
    return o;
  });
  MEMO[name] = rows;
  return rows;
}
/** Two people opening the app the moment a new version went live could both add its new columns: the second insert
 *  pushed the first copy along, so the same headers appeared twice (Candidates, 15 Oct: presented_by_id, presented_by).
 *  Clear a repeated header whose column is empty, and empty headers off the end, so new columns go in the right place. */
function tidyHeaders(sh, name, headers, values) {
  const empty = j => values.every(r => r[j] === '' || r[j] === null || r[j] === undefined);
  const dups = hs => hs.map((h, j) => j).filter(j => hs[j] && hs.indexOf(hs[j]) < j && empty(j));
  let dup = dups(headers);
  if (dup.length) {  // look at the header row as it is now: another request may have just written new columns there
    const now = sh.getRange(1, 1, 1, Math.max(headers.length, 1)).getValues()[0].map(String);
    dup = dups(now).filter(j => headers[j] === now[j]);
  }
  dup.forEach(j => { sh.getRange(1, j + 1).clearContent(); headers[j] = ''; });
  if (dup.length) console.warn(name + ': cleared ' + dup.length + ' repeated empty column header(s)');
  while (headers.length && !headers[headers.length - 1] && empty(headers.length - 1)) headers.pop();
}
function writeRow(name, obj) {
  const cols = SHEETS[name], sh = sheet(name);
  const row = cols.map(c => (obj[c] === undefined || obj[c] === null) ? '' : String(obj[c]));
  ensureCols(sh, cols.length, name);
  sh.getRange(obj._row, 1, 1, cols.length).setValues([row]);
  delete MEMO[name];
}
function appendRow(name, obj) {
  const cols = SHEETS[name];
  const sh = sheet(name);
  const row = cols.map(c => (obj[c] === undefined || obj[c] === null) ? '' : String(obj[c]));
  const r = sh.getLastRow() + 1;
  ensureRows(sh, r, cols.length);
  ensureCols(sh, cols.length, name);
  sh.getRange(r, 1, 1, cols.length).setValues([row]);
  delete MEMO[name];
  obj._row = r;
  return obj;
}
/** One row, read fresh by position (cheap, safe inside a lock). */
function readRow(name, r) {
  const cols = SHEETS[name], sh = sheet(name), n = Math.min(cols.length, sh.getLastColumn());
  const v = sh.getRange(r, 1, 1, n).getValues()[0];
  const o = { _row: r };
  cols.forEach((c, i) => { o[c] = i < n && v[i] !== null && v[i] !== undefined ? String(v[i]) : ''; });
  return o;
}
/** Row number of a record by its id (first column) — reads one narrow column, not the whole tab. */
function rowOfId(name, id) {
  const sh = sheet(name), last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  const ids = sh.getRange(2, 1, last - 1, 1).getValues();
  for (let i = ids.length - 1; i >= 0; i--) if (String(ids[i][0]) === id) return i + 2;
  return 0;
}
/** Sheets start with 1,000 rows; grow in blocks of 500 (formatted as text) before writing past the end. */
function ensureRows(sh, lastNeeded, ncols) {
  const max = sh.getMaxRows();
  if (lastNeeded <= max) return;
  const add = Math.max(500, lastNeeded - max);
  sh.insertRowsAfter(max, add);
  sh.getRange(max + 1, 1, add, ncols).setNumberFormat('@');
}
/** A new version can add columns at the end: make sure the tab is wide enough (checked once per request). */
function ensureCols(sh, n, name) {
  if (MEMO['_cols_' + name]) return;
  const max = sh.getMaxColumns();
  // 20 spare: the next version's new columns then need no insert, so two people can't both insert them at once
  if (max < n) sh.insertColumnsAfter(max, n - max + 20);
  MEMO['_cols_' + name] = true;
}
function withLock(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw busyError();
  // flush() makes this write visible before the next person in the queue reads the sheet
  try { const r = fn(); SpreadsheetApp.flush(); return r; } finally { lock.releaseLock(); }
}
/** A once-only alert (a day's reminder: key = the date): true if this run gets to send it. The claim is saved before anything
 *  goes out (on Vercel the lock commits it), so a failure later in the same 5-minute run can't undo it after the alert has
 *  gone (and send it again 5 minutes later), and two runs at once can't both send it. */
function claim(key, val) {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty(key) === val) return false;
  return withLock(() => { if (p.getProperty(key) === val) return false; p.setProperty(key, val); return true; });
}
function busyError() { const e = new Error('Lots of people are sending at once. Trying again…'); e.retry = true; return e; }
/** Audit line. Sheet.appendRow is atomic, so this is safe outside the lock (keeps the lock short). */
function log(user, action, cid, detail) {
  try {
    const sh = sheet('Log'), cols = SHEETS.Log;
    const o = { at: nowStr(), user: user ? user.name : 'candidate', action: action, candidate_id: cid || '', detail: detail || '' };
    ensureRows(sh, sh.getLastRow() + 2, cols.length);
    sh.appendRow(cols.map(c => String(o[c] == null ? '' : o[c])));
    delete MEMO.Log;
  } catch (e) { console.error(e); }
}

function nowStr() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd HH:mm'); }
function todayStr() { return Utilities.formatDate(new Date(), CONFIG.TZ, 'yyyy-MM-dd'); }
function addDays(ymd, n) {
  const d = new Date(ymd + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function weekday(ymd) { return new Date(ymd + 'T00:00:00Z').getUTCDay(); } // 0=Sun … 6=Sat
function weekMonday(ymd) { const w = weekday(ymd); return addDays(ymd, w === 0 ? -6 : 1 - w); }
function weekEnding(ymd) { return addDays(weekMonday(ymd), 6); } // Sunday
function deadlineLabel() { return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][CONFIG.OUTCOME_DEADLINE_DAY % 7] + ' ' + CONFIG.OUTCOME_DEADLINE_TIME; }
function outcomeDeadline(attendedYmd) {
  // Came on a Saturday or Sunday: due the coming Friday (not the Friday before, which made them LATE before they arrived)
  const d = weekday(attendedYmd) % 6 === 0 ? addDays(attendedYmd, 7) : attendedYmd;
  return addDays(weekMonday(d), CONFIG.OUTCOME_DEADLINE_DAY - 1) + ' ' + CONFIG.OUTCOME_DEADLINE_TIME;
}
function daysBetween(a, b) {
  return Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 86400000);
}

function uid() { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); }
function token() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }
function sha(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s)
    .map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

/** UK mobile → 07xxxxxxxxx (storage); returns '' if it doesn't look valid */
function normMobile(s) {
  let d = String(s || '').replace(/[^\d+]/g, '');
  if (d.indexOf('+44') === 0) d = '0' + d.slice(3);
  else if (d.indexOf('0044') === 0) d = '0' + d.slice(4);
  else if (d.indexOf('44') === 0 && d.length === 12) d = '0' + d.slice(2);
  d = d.replace(/\D/g, '');
  if (/^7\d{9}$/.test(d)) d = '0' + d;  // Sheets drops the leading 0 from numbers typed into the old form
  return /^07\d{9}$/.test(d) ? d : '';
}
function cleanName(s) {
  // Each word's first letter, accents too ("José García", "Ştefan", "Bartłomiej"; \b\w made them "GarcíA", "şTefan", "BartłOmiej")
  return String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[^\p{L}\p{M}\d_])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
}
function rtwLevel(rtw) {
  const r = RTW.filter(x => x[0] === rtw)[0];
  return r ? r[1] : 'check';
}
function truthy(v) { return v === true || v === 'TRUE' || v === 'true' || v === 'Yes'; }

// ───────────────────────── FLAGS / RULES ─────────────────────────
/** Traffic-light flags for a candidate. Conviction flag only for admins. */
function flagsFor(c, isAdmin) {
  const f = [];
  const red = t => f.push({ level: 'red', text: t });
  const amber = t => f.push({ level: 'amber', text: t });
  const green = t => f.push({ level: 'green', text: t });
  if (c.over18 === 'No') red('Under 18');
  const lvl = rtwLevel(c.rtw);
  if (lvl === 'no') red('Not eligible: ' + c.rtw);
  if (lvl === 'check') amber('Check right to work: ' + c.rtw);
  if (c.visa_expiry) {
    const left = daysBetween(todayStr(), c.visa_expiry);
    if (left < 0) red('Visa expired ' + c.visa_expiry);
    else if (left < 90) amber('Visa expires in ' + left + ' days');
  }
  if (truthy(c.repeat_block)) red('Previously not suitable — do not progress (' + c.repeat_info + ')');
  else if (c.repeat_of) amber('Seen before: ' + c.repeat_info);
  if (c.rag === 'R') red('Presenter marked RED — admin decides');
  if (c.rag === 'W') red('Walked out of the presentation: no call, messages or BA Academy booking');
  if (c.q7_commute === 'No') red("Can't commute to Slough");
  if (c.q1_excitement && Number(c.q1_excitement) <= 6) amber('Excitement only ' + c.q1_excitement + '/10');
  if (c.q10_door && c.q10_door.indexOf('C)') === 0) amber('Door scenario: "maybe this isn\'t for me"');
  if (c.q11_coach && (c.q11_coach.indexOf('B)') === 0 || c.q11_coach.indexOf('C)') === 0)) amber('Coachability answer: ' + c.q11_coach.slice(3));
  if (!c.booker_id) amber('Booker not confirmed' + (c.booker_typed ? ' (typed "' + c.booker_typed + '")' : ''));
  // An unspent conviction (Angad, 3 Nov: a new starter started with one, and the client won't badge him): red for everyone, like a
  // non-qualifier, and an admin decides before any Day 1 booking. Only admins see why (the answer is senior-admin only).
  if (c.q13_unspent === 'Yes') {
    if (isAdmin) (convictionCheck(c) ? red : amber)('⛔ Declared an unspent conviction: the client won\'t badge them' +
      (c.admin_status === 'approved' ? ' · approved by ' + c.admin_by : c.admin_status === 'rejected' ? ' · declined by ' + c.admin_by : ' · an admin decides before any Day 1 booking'));
    else if (convictionCheck(c)) red('⛔ Admin check needed before a Day 1 booking');
  }
  const at = String(c.created_at || '').slice(11, 16);
  if (isAdmin && at && (at < CONFIG.CHECKIN_FROM || at > CONFIG.CHECKIN_TO)) amber('Checked in at ' + at + ' (outside office hours)');
  if (truthy(c.outcome_late)) amber('Outcome logged late (after ' + deadlineLabel() + ')');
  if (c.q12_bdp_stage && c.q12_bdp_stage.indexOf('Ownership') >= 0) green('Future owner ambition');
  if (Number(c.stars) >= 4) green(c.stars + '★ from presenter');
  return f;
}

/** Declared an unspent conviction and no admin has decided yet (Angad, 3 Nov): red everywhere, "Academy booked" waits for an admin,
 *  and the booker's "Awaiting admin" says only that (the answer is senior-admin only). Nothing happens by itself: an admin approves
 *  (they can be booked) or declines (Not suitable), or corrects a "Yes" tapped by mistake (fixConviction). They still count for the incentive. */
function convictionCheck(c) { return c.q13_unspent === 'Yes' && c.admin_status !== 'approved' && c.admin_status !== 'rejected'; }
/** Why an Academy booking waits for an admin (for the admins' alert: the conviction answer is senior-admin only). */
function decisionWhy(c) {
  const w = [];
  if (c.q13_unspent === 'Yes') w.push('they declared an unspent conviction (the client won\'t badge them)');
  if (c.rag === 'R') w.push('the presenter marked RED');
  if (truthy(c.repeat_block)) w.push('they were previously not suitable');
  return w.join(', and ') || 'an admin\'s decision is needed';
}

/** Non-qualifier: can't be taken on, known from their check-in answers ('' = qualifies).
 *  No evaluation form, never counts for the incentive, nobody chased for an outcome; Jess + Rubal + booker alerted at check-in. */
function nonQualifier(c) {
  if (c.over18 !== 'Yes') return 'Under 18';
  if (rtwLevel(c.rtw) === 'no') return 'Not eligible to work self-employed: ' + c.rtw;
  if (c.visa_expiry && c.visa_expiry < c.attended_date) return 'Visa expired ' + c.visa_expiry;
  return '';
}
/** Walk out: came, but left the presentation before the end. The presenter taps "Walk out" instead of Green / Amber / Red
 *  (Angad, 20 Oct). They still count for the booker's incentive (they checked in and qualify: nobody's fault), but they're
 *  never booked onto the BA Academy, and bookers can see them but not call, message or log an outcome for them. */
function walkedOut(c) { return c.rag === 'W'; }
const WALKED_OUT = 'They walked out of the presentation: no call, messages or BA Academy booking.';
/** Nobody has to log an outcome for them: a non-qualifier or a walk out. */
function noCallNeeded(c) { return !!nonQualifier(c) || walkedOut(c); }

/** Why a candidate does NOT count towards the booker's net attended ('' = counts). */
function payExclusion(c) {
  // A non-qualifier first: they don't count, rated in the room or not (often they aren't: the team speaks to them instead)
  const nq = nonQualifier(c);
  if (nq) return nq;
  if (!truthy(c.in_room)) return 'Not rated by the presenter (not confirmed in the room)';
  const wd = weekday(c.attended_date);
  if (wd === 0 || wd === 6) return 'Weekend appointment';
  if (c.repeat_of && !CONFIG.REPEAT_COUNTS_FOR_PAY) return 'Repeat attendee (seen in the last 6 months)';
  if (truthy(c.pay_excluded)) return 'Removed by admin: ' + (c.pay_excluded_reason || 'no reason given');
  return '';
}

// ───────────────────────── AUTH ─────────────────────────
/** Staff list, cached between requests for speed (cleared whenever a user is saved or deleted). */
/** The team, cached for 10 minutes. The cache key carries a version that changes whenever someone is added or edited,
 *  so a request that read the old list at that moment can't put it back (a new person could log in straight away). */
function usersAll() {
  if (MEMO._users) return MEMO._users;
  const cache = CacheService.getScriptCache();
  if (MEMO._usersVer === undefined) MEMO._usersVer = PropertiesService.getScriptProperties().getProperty('USERS_VER') || '0';
  const key = 'users_v3_' + MEMO._usersVer, hit = cache.get(key);
  if (hit) return (MEMO._users = JSON.parse(hit));
  const rows = readTable('Users');
  try { cache.put(key, JSON.stringify(rows), 600); } catch (e) { /* too big to cache: fine */ }
  return (MEMO._users = rows);
}
function usersChanged() {
  PropertiesService.getScriptProperties().setProperty('USERS_VER', String(Date.now()));
  delete MEMO.Users; delete MEMO._users; delete MEMO._usersVer;
}
function userById(id) { return usersAll().filter(u => u.id === id)[0]; }
function rolesOf(u) { return String(u.roles || '').split(',').map(s => s.trim()).filter(String); }
function has(u, role) { const r = rolesOf(u); return r.indexOf('admin') >= 0 || r.indexOf(role) >= 0; }
function isAdmin(u) { return rolesOf(u).indexOf('admin') >= 0; }
/** Recruitment incentive: bookers only. Admins can book people, but they don't earn it. */
function earnsIncentive(u) { return !isAdmin(u) && rolesOf(u).indexOf('booker') >= 0; }
function publicUser(u) { return { id: u.id, name: u.name, email: u.email, company: u.company, roles: rolesOf(u), active: truthy(u.active), aliases: aliasesOf(u) }; }

function userFromToken(tok) {
  if (!tok) return null;
  const cache = CacheService.getScriptCache();
  const ck = 's_' + sha(tok);  // the cache is keyed by the token's hash, like the Sessions tab: never the token itself (23 Dec 2026)
  let uidv = cache.get(ck), exp = '';
  if (uidv && uidv.indexOf('|') > 0) { exp = uidv.split('|')[1]; uidv = uidv.split('|')[0]; }
  if (!uidv) {
    const s = readTable('Sessions').filter(x => x.token === sha(tok))[0];
    if (!s || s.expires < nowStr()) return null;
    uidv = s.user_id; exp = s.expires;
    cache.put(ck, uidv + '|' + exp, 21600);
  }
  if (exp && exp < nowStr()) return null;  // the 30 days are up: the cache gives no extra hours
  const u = userById(uidv);
  return u && truthy(u.active) ? u : null;
}

/** Emails are compared without spaces or invisible characters (copy-paste and phone keyboards add them). */
function normEmail(s) { return String(s || '').replace(/[\s\u200B-\u200D\uFEFF]/g, '').toLowerCase(); }
function codeLimitKey(email) { return 'codes_' + sha(email).slice(0, 20); }
/** A fresh 6-digit login code for this email (replaces any earlier one), valid 10 minutes. */
function issueCode(email) {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  withLock(() => {
    const rows = readTable('Codes').filter(x => x.email === email);
    const rec = rows[0] || { email: email };
    rec.code_hash = sha(code + '|' + email);
    rec.expires = Utilities.formatDate(new Date(Date.now() + 10 * 60000), CONFIG.TZ, 'yyyy-MM-dd HH:mm');
    rec.attempts = '0';
    rec._row ? writeRow('Codes', rec) : appendRow('Codes', rec);
  });
  return code;
}
/** Who asked for a login code, as the Log keeps it (22 Dec 2026: these lines carried every address typed into the login box, team
 *  members' and anyone else's, for six months, in a Log that's copied to the Sheet). Someone on the team: their name. Anyone else:
 *  the address with its first part cut ("ma…@gmail.com"), so a mistyped ending still shows and nobody's address is kept. */
function loginWho(email) {
  const all = usersAll().filter(x => normEmail(x.email) === email), u = all.filter(x => truthy(x.active))[0] || all[0];
  return u ? u.name + (truthy(u.active) ? '' : ' (switched off)') : maskEmail(email);
}
function maskEmail(e) { return String(e || '').replace(/^([^@]{0,2})[^@]*/, '$1…'); }
/** Once, from 22 Dec 2026: the login lines already in the Log (255 since October) said whose code it was by address; each now says it as
 *  a new one does (loginWho). Two Team saves from 7 Dec had addresses typed in as "other names": those are cut the same way. The
 *  welcome-email lines keep the team mailbox they went from (the rule since 30 Oct). */
function loginLogScrubbed() {
  if (todayStr() < '2026-12-22') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('LOGIN_LOG_SCRUBBED')) return;
  withLock(() => {
    if (p.getProperty('LOGIN_LOG_SCRUBBED')) return;
    let n = 0;
    readTable('Log').filter(l => ['login_code', 'hub_login', 'user_save'].indexOf(l.action) >= 0 && /\S@\S/.test(l.detail)).forEach(l => {
      const m = l.action === 'login_code' ? String(l.detail).match(/^(\S+@\S+)( · .*)$/) : null;
      const now = l.action === 'hub_login' ? '' : m ? loginWho(normEmail(m[1])) + m[2] : String(l.detail).replace(/[^\s|,;:"'()]+@[^\s|,;:"'()]+/g, maskEmail);
      if (now === l.detail) return;
      l.detail = now; writeRow('Log', l); n++;
    });
    // …and an "other name" still held that is an email address (never sent to the check-in page since 17 Dec, but still in Team and the Sheet)
    let m = 0;
    delete MEMO.Users;
    readTable('Users').filter(x => /@/.test(x.aliases || '')).forEach(x => { x.aliases = aliasesOf(x).filter(a => a.indexOf('@') < 0).join(' | '); writeRow('Users', x); m++; });
    if (m) usersChanged();
    p.setProperty('LOGIN_LOG_SCRUBBED', nowStr() + ' · ' + n + ' lines' + (m ? ' · ' + m + ' other names' : ''));
  });
}
function requestCode(req) {
  const email = normEmail(req.email);
  if (!email) throw new Error('Type your work email.');  // never a code for someone on the team by name only (no email)
  const cache = CacheService.getScriptCache(), rk = codeLimitKey(email), n = Number(cache.get(rk) || 0);
  if (n >= 5) {
    log(null, 'login_code', '', loginWho(email) + ' · limit reached');
    throw new Error('That\'s 5 codes in 15 minutes. Check Spam/Junk for the newest one, or ask Angad, Jess, Satpal or Rubal to show you a code in the app (Team → your name → 🔑).');
  }
  cache.put(rk, String(n + 1), 900);
  const u = usersAll().filter(x => normEmail(x.email) === email && truthy(x.active))[0];
  // Same response whether or not the email exists, so the list of staff can't be probed. The Log says which (admins only).
  log(null, 'login_code', '', loginWho(email) + (u ? ' · emailed' : ' · no active team member with this email'));
  if (!u) return { sent: true };
  const code = issueCode(email);
  // The Slough appointment slides (slough-appt-slides.vercel.app) log people in with this same code; their email says so (Angad, 1 Jan 2027)
  const slides = req.for === 'slides' ? 'Slough Appointment Slides' : '';
  MailApp.sendEmail({
    to: email,
    subject: (slides ? slides + ': your login code: ' : 'Your login code: ') + code,
    name: slides || CONFIG.APP_NAME,
    htmlBody: '<p>Hi ' + esc(u.name.split(' ')[0]) + ',</p><p>Your ' + (slides ? 'code to open the <b>' + slides + '</b>' : 'login code') + ' is:</p>' +
      '<p style="font-size:28px;font-weight:bold;letter-spacing:4px">' + code + '</p>' +
      '<p>It expires in 10 minutes. If you didn\'t ask for this, ignore this email.</p>',
  });
  return { sent: true };
}

/** Admin: show a login code for someone on the admin's screen (no email needed: when their email is slow, in Spam, or they hit the limit). */
function adminCode(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const x = usersAll().filter(o => o.id === req.id)[0];
  if (!x) throw new Error('Person not found');
  if (!x.email) throw new Error('Add their email first: it\'s what they log in with.');
  if (!truthy(x.active)) throw new Error('Tick "Has access" and save first.');
  const email = normEmail(x.email);
  CacheService.getScriptCache().remove(codeLimitKey(email));  // fresh start on the limit too
  const code = issueCode(email);
  log(u, 'admin_code', '', 'login code shown for ' + x.name);
  return { code: code, email: x.email, door: isAdmin(x) ? 'admin' : 'ba' };
}

function verifyCode(req) {
  const email = normEmail(req.email);
  if (!email) throw new Error('Type your work email.');
  const code = String(req.code || '').trim();
  return withLock(() => {
    const rec = readTable('Codes').filter(x => x.email === email)[0];
    if (!rec || rec.expires < nowStr()) throw new Error("That code isn't right or has expired. Check the latest email, or request a new code.");
    // The same words as any wrong code: "Too many attempts" was only ever said for an address with a live code, i.e. someone on the team (23 Dec 2026)
    if (Number(rec.attempts) >= 5) throw new Error("That code isn't right or has expired. Check the latest email, or request a new code.");
    if (rec.code_hash !== sha(code + '|' + email)) {
      rec.attempts = String(Number(rec.attempts) + 1); writeRow('Codes', rec);
      throw new Error("That code isn't right or has expired. Check the latest email, or request a new code.");
    }
    const u = usersAll().filter(x => normEmail(x.email) === email && truthy(x.active))[0];
    // Two doors on the login screen: Admin login (admins) and BA login (everyone else Angad gives access).
    // Wrong door: say which one is theirs and keep the code, so the app carries on through the right door.
    const door = u && isAdmin(u) ? 'admin' : 'ba';
    if (u && (req.door === 'admin' || req.door === 'ba') && req.door !== door) return { wrongDoor: door };
    rec.expires = '0000'; writeRow('Codes', rec);
    if (!u) throw new Error('Access not active.');
    return newSession(u);
  });
}
/** A logged-in session for this person (inside the lock). */
function newSession(u) {
  const t = token();
  appendRow('Sessions', {
    token: sha(t), user_id: u.id,
    expires: Utilities.formatDate(new Date(Date.now() + CONFIG.SESSION_DAYS * 86400000), CONFIG.TZ, 'yyyy-MM-dd HH:mm'),
  });
  return { token: t, user: publicUser(u) };
}

// ───── One login for every LINK × JUSS app: the hub (link-juss.vercel.app, hub/ in this repo) ─────
// Only on Supabase (CoreAuth comes from server/worker.js). The hub only ever gives a Recruitment ticket to someone active in
// the Users tab: new starters never get in here. The "Sign in with your work email" button, the automatic playbook unlock
// and the hub link in welcome emails switch on at launch with the HUB_SIGNIN setting (jl.props) = 1.
const HUB_URL = 'https://link-juss.vercel.app/';
function hubOn() { return onSupabase() && typeof CoreAuth !== 'undefined' && PropertiesService.getScriptProperties().getProperty('HUB_SIGNIN') === '1'; }
function hubLink(app, path) { return HUB_URL + '?app=' + app + '&r=' + encodeURIComponent(path || '/'); }
function loginInfo() { return { hub: hubOn() ? hubLink('recruit', '/') : '' }; }
/** Arriving from the hub (index.html#hub=<ticket>): the same session a login code gives. Works once, for 2 minutes. */
function hubLogin(req) {
  if (!onSupabase() || typeof CoreAuth === 'undefined') throw new Error('Signing in through the hub isn\'t available here.');
  const r = CoreAuth.redeem(String(req.ticket || ''), 'recruit');
  if (!r) throw new Error('That sign-in link has expired. Please try again.');
  const email = normEmail(r.email);
  const u = usersAll().filter(x => normEmail(x.email) === email && truthy(x.active))[0];
  if (!u) throw new Error('You don\'t have access to the recruitment app. Ask ' + ADMINS.map(a => a.name.split(' ')[0]).join(', ').replace(/, ([^,]*)$/, ' or $1') + '.');
  log(u, 'hub_login', '', '');  // who is in the Log's own column: never the address
  return withLock(() => newSession(u));
}
/** Onboarded → their company's playbook opens (LINK: FR Playbook, JUSS: HelloFresh), email sign-in only. Never Recruitment. */
function unlockPlaybook(c, co, u) {
  if (!hubOn()) return null;
  try {
    const r = CoreAuth.unlockPlaybook({ email: c.email, name: c.full_name, company: co, startDate: c.academy_date });
    log(u, 'playbook_unlocked', c.id, (r && r.app) + (r && r.created ? ' opened' : r && r.existed ? ' already open' : ' ' + (r && r.error)));
    return r;
  } catch (e) { console.error(e); log(u, 'playbook_unlock_failed', c.id, String(e.message || e)); return null; }
}

// ───────────────────────── PUBLIC (candidate) ─────────────────────────
function publicConfig(req) {
  // Anyone who left (CONFIG.HANDOVER) can still be picked by name, as an other name of who took over (typed spellings: matchBooker)
  const hand = handovers(todayStr());
  const bookers = usersAll().filter(u => truthy(u.active) && has(u, 'booker'))
    // …and never an email address: this list goes to the check-in page, which anyone can open (17 Dec: one person's other names held four)
    .map(u => ({ id: u.id, name: u.name, company: u.company, aliases: aliasesOf(u).concat(hand.filter(x => x.to.id === u.id).map(x => x.names[0]))
      .filter((a, i, l) => a.indexOf('@') < 0 && l.findIndex(b => normName(b) === normName(a)) === i) }))  // once each ("Mumtaz Farah" is Monish's other name and his handover, 14 Dec)
    .sort((a, b) => a.name.localeCompare(b.name));
  // For "Who ran today's presentation?" on the evaluation: everyone with the Presenter role
  const presenters = usersAll().filter(u => truthy(u.active) && rolesOf(u).indexOf('presenter') >= 0)  // not admins: tick Presenter on anyone who presents
    .map(u => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
  return { today: todayStr(), bookers: bookers, presenters: presenters, rtw: RTW.map(r => ({ label: r[0], level: r[1] })) };
}

function checkin(req) {
  const f = req.form || {};
  const name = cleanName(f.full_name);
  const mobile = normMobile(f.mobile);
  const email = String(f.email || '').trim().toLowerCase();
  if (name.split(' ').length < 2) throw new Error('Please enter your full name (first and last).');
  if (!mobile) throw new Error('Please enter a valid UK mobile number (07…).');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('Please enter a valid email.');
  if (['Yes', 'No'].indexOf(f.over18) < 0) throw new Error('Please answer whether you are 18 or over.');
  if (!f.rtw) throw new Error('Please choose your right to work status.');
  if (!truthy(f.privacy_ok)) throw new Error('Please tick the privacy notice to continue.');
  // Kept on the phone with no signal and sent later: the day they came, not the day it got through. The phone says how long it
  // waited (made → sent, both by its own clock, so a phone set to the wrong date can't move a check-in); up to 3 days.
  const waited = Number(f.sent) - Number(f.made);
  const today = waited > 0 && waited <= 3 * 86400000 ? Utilities.formatDate(new Date(new Date().getTime() - waited), CONFIG.TZ, 'yyyy-MM-dd') : todayStr();
  // Picked from a list that's out of date (someone since switched off): whoever took over from them, else nobody
  let pick = f.booker_id ? userById(f.booker_id) : null;
  // Picked by another name that isn't theirs any more (a form left open since a handover ended: "Fiza Iqbal" under Angad):
  // read as typed instead, so it's credited as it would be today
  const typedK = normName(f.booker_typed);
  if (pick && truthy(pick.active) && typedK && typedK !== normName(pick.name) && !aliasesOf(pick).some(a => normName(a) === typedK) &&
    !handovers(today).some(x => x.to.id === pick.id && x.names.some(n => normName(n) === typedK))) pick = null;
  const gone = pick && !truthy(pick.active) ? pick : null;
  let booker = liveBooker(pick, today);
  // Typed rather than picked ("Daniel Thompson", "Skye Promotions", "Hasini"): credit the booker it clearly means
  const auto = !booker && f.booker_typed ? matchBooker(f.booker_typed, today) : null;
  if (auto) booker = auto;
  // Booked from the app after a call: the booking says who booked them (whoever they picked) and that they're JUSS's
  const bk = bookingFor(mobile, today, name), bkBy = bk ? liveBooker(userById(bk.booked_by_id), today) : null;
  const picked = booker && bkBy && booker.id !== bkBy.id ? booker.name : '';
  if (bkBy) booker = bkBy;
  // Rubal's and Satpal's are credited to Jess (CONFIG.CREDIT_TO, 17 Dec): whoever they picked, typed or were booked by. The candidate
  // stays in that person's company (a JUSS recruiter's candidate is still JUSS's)
  const asBooked = booker, creditedTo = creditTo(booker, today);
  if (creditedTo && booker && creditedTo.id !== booker.id) booker = creditedTo;
  // Repeat check (last 6 months + old form history) before taking the lock: those rows don't change today.
  const rep = findRepeat(readTable('Candidates'), mobile, email, today);

  const res = withLock(() => {
    // Already checked in today on this mobile? Return the same record (scanned twice, double tap, retry).
    const dupe = todaysRowByMobile(mobile, today);
    if (dupe) return { c: dupe, isNew: false };
    const c = {
      id: uid(), created_at: nowStr(), attended_date: today, week_ending: weekEnding(today),
      resume_token: token().slice(0, 24),
      full_name: name, mobile: mobile, email: email, over18: f.over18,
      booker_typed: String(f.booker_typed || (gone ? gone.name : '')).trim().slice(0, 60),
      booker_id: booker ? booker.id : '', booker_name: booker ? booker.name : '',
      company: booker ? (asBooked || booker).company : '',
      source: String(f.source || '').slice(0, 40), rtw: f.rtw,
      visa_expiry: rtwLevel(f.rtw) === 'visa' ? String(f.visa_expiry || '') : '',
      privacy_ok: 'TRUE',
      repeat_of: rep ? rep.ref : '', repeat_info: rep ? rep.info : '', repeat_block: rep && rep.block ? 'TRUE' : '',
      brand: bk ? bk.company : '', booking_id: bk ? bk.id : '', booking_note: bk ? bk.notes : '',
    };
    appendRow('Candidates', c);
    if (bk) {  // the booking: they came (read fresh, inside the lock)
      const r = rowOfId('Bookings', bk.id), b = r ? readRow('Bookings', r) : null;
      if (b && b.status === 'booked') { b.status = 'came'; b.candidate_id = c.id; b.came_at = c.created_at; b.updated_at = c.created_at; writeRow('Bookings', b); }
      // Booked twice for today under the same mobile (a BA and Megan, 17 Dec): the first one made is the one credited (bookingFor),
      // and the other reads "came" too, so nobody is told they didn't come or sent "sorry we missed you"
      readTable('Bookings').filter(o => o.id !== bk.id && o.status === 'booked' && o.slot_date === today && o.mobile === mobile).forEach(o => {
        o.status = 'came'; o.candidate_id = c.id; o.came_at = c.created_at; o.updated_at = c.created_at; writeRow('Bookings', o);
      });
    }
    return { c: c, isNew: true };
  });
  if (res.isNew) log(null, 'checkin', res.c.id, name);
  if (res.isNew && auto && !bk) log(null, 'auto_booker', res.c.id, '"' + res.c.booker_typed + '" → ' + auto.name);
  if (res.isNew && gone && !bk) log(null, 'auto_booker', res.c.id, 'picked ' + gone.name + ' (switched off) → ' + (booker ? booker.name : 'no booker'));
  if (res.isNew && asBooked && booker && asBooked.id !== booker.id) log(null, 'auto_booker', res.c.id, asBooked.name + '\'s → ' + booker.name + ' (the office\'s appointments are credited to ' + booker.name.split(' ')[0] + ')');
  if (res.isNew && bk) log(null, 'booking_came', res.c.id, 'booked by ' + bk.booked_by + ' for ' + bk.slot_date + (picked ? ' (they picked ' + picked + ')' : '') +
    (bk.mobile !== mobile ? ' (found by name: booked under another mobile)' : ''));
  const nq = nonQualifier(res.c);
  if (res.isNew && nq) {
    // Straight to Jess + Rubal and the booker, so someone speaks to them before they leave
    const ids = [thanksTeam().LINK.id, thanksTeam().JUSS.id, booker ? booker.id : ''].filter(Boolean);
    notify(usersAll().filter(u => ids.indexOf(u.id) >= 0), '⛔ Non-qualifier checked in: ' + name,
      nq + ' · ' + (booker ? 'booked by ' + booker.name : 'booker not confirmed' + (res.c.booker_typed ? ' ("' + res.c.booker_typed + '")' : '')) +
      '. No evaluation form for them. Have a word before they leave.', res.c.id);
  } else if (res.isNew && booker) {
    notify([booker], whose(booker, '🙌 ' + name.split(' ')[0] + ' just checked in'), name + ' is in the room for your appointment.', res.c.id);
  } else if (res.isNew) {
    // Nobody to tell: no booker = no check-in or evaluation alert and nobody calls them. Jess + Rubal pick a booker.
    const ids = [thanksTeam().LINK.id, thanksTeam().JUSS.id].filter(Boolean);
    notify(usersAll().filter(u => ids.indexOf(u.id) >= 0), '❓ No booker: ' + name + ' just checked in',
      (res.c.booker_typed ? 'They typed "' + res.c.booker_typed + '" (not on the team list).' : 'They didn\'t say who booked them.') +
      ' Tap to set the booker, so someone gets their evaluation and calls them.', res.c.id);
  }
  return { id: res.c.id, resume: res.c.resume_token, first_name: res.c.full_name.split(' ')[0], company: res.c.brand || res.c.company || '', evalDone: !!res.c.eval_at, nonQual: !!nq };
}

/** Today's check-in for a mobile, read fresh: only the first columns (id … mobile), then that one row. */
function todaysRowByMobile(mobile, today) {
  const cols = SHEETS.Candidates, iM = cols.indexOf('mobile'), iD = cols.indexOf('attended_date');
  const sh = sheet('Candidates'), last = sh.getLastRow();
  if (last < 2) return null;
  const v = sh.getRange(2, 1, last - 1, Math.max(iM, iD) + 1).getValues();
  for (let i = v.length - 1; i >= 0; i--) if (String(v[i][iM]) === mobile && String(v[i][iD]) === today) return readRow('Candidates', i + 2);
  return null;
}

/** Look for the same person in the last 6 months (new app records + imported history). */
function findRepeat(all, mobile, email, today) {
  const since = addDays(today, -CONFIG.REPEAT_DAYS);
  // …or earlier today on another mobile with the same email (a typo the first time): counted once
  const prev = all.filter(c => (c.mobile === mobile || (email && c.email === email)) && c.attended_date >= since &&
    (c.attended_date < today || (c.attended_date === today && c.mobile !== mobile)))
    .sort((a, b) => b.attended_date.localeCompare(a.attended_date))[0];
  if (prev) {
    const block = prev.outcome === 'Not suitable' || prev.admin_status === 'rejected';
    let info = 'attended ' + prev.attended_date + (prev.booker_name ? ', booked by ' + prev.booker_name : '');
    if (prev.outcome) info += ' — outcome: ' + prev.outcome + (prev.academy_date ? ' (' + prev.academy_date + ')' : '');
    return { ref: prev.id, info: info, block: block };
  }
  const h = readTable('History').filter(x => (x.mobile === mobile || (email && x.email === email)) && x.attended_date >= since)
    .sort((a, b) => b.attended_date.localeCompare(a.attended_date))[0];
  if (h) return { ref: 'history', info: 'attended ' + h.attended_date + ' (old form)' + (h.booker_raw ? ', booked by ' + h.booker_raw : ''), block: false };
  return null;
}

function candidateByResume(req) {
  const c = readTable('Candidates').filter(x => x.id === req.id)[0];
  if (!c || !req.resume || c.resume_token !== req.resume) throw new Error('We could not find your check-in. Please scan the QR code again.');
  return c;
}

function candidateStatus(req) {
  const c = candidateByResume(req);
  return { first_name: c.full_name.split(' ')[0], company: c.brand || c.company || '', attended_date: c.attended_date, today: todayStr(), evalDone: !!c.eval_at, canEdit: canEditEval(c), nonQual: !!nonQualifier(c) };
}
/** A candidate can change their answers the same day, until their booker has logged the call outcome. */
function canEditEval(c) { return !!c.eval_at && c.attended_date === todayStr() && !c.outcome; }
/** Their own answers, to change them (same day, before the outcome). */
function myEval(req) {
  const c = candidateByResume(req);
  if (!canEditEval(c)) throw new Error("Your answers can't be changed now. Speak to the person who booked you in.");
  const a = {}; EVAL_FIELDS.forEach(k => { a[k] = c[k]; });
  // Anyone with their mobile can open this on the day (a different phone): the convictions answer is for senior admin only,
  // so it never comes back. Changing their answers means answering it again.
  a.q13_unspent = '';
  // Who ran the presentation, as they answered it
  a.q0_presenter = c.presented_by_id || (c.presented_by === 'Not sure' ? 'Not sure' : c.presented_by ? 'Someone else' : '');
  a.q0_presenter_other = !c.presented_by_id && c.presented_by && c.presented_by !== 'Not sure' && c.presented_by !== 'Someone else' ? c.presented_by : '';
  return { answers: a };
}
/** "Who ran today's presentation?": a presenter on the team (their id), "Someone else" (+ the name they typed) or "Not sure". null = not asked. */
function presenterAnswer(a) {
  const v = String(a.q0_presenter || '').trim();
  if (!v) return null;
  if (v === 'Not sure') return { id: '', name: 'Not sure' };
  if (v === 'Someone else') return { id: '', name: cleanName(String(a.q0_presenter_other || '').slice(0, 60)) || 'Someone else' };
  const u = userById(v);
  return u ? { id: u.id, name: u.name } : { id: '', name: 'Not sure' };
}

/** Evaluation QR on a different phone/page: find today's check-in by mobile number. */
function resumeByMobile(req) {
  const m = normMobile(req.mobile);
  if (!m) throw new Error('Please enter a valid UK mobile number (07…).');
  const c = readTable('Candidates').filter(x => x.mobile === m && x.attended_date === todayStr())[0];
  if (!c) return { found: false };
  return { found: true, id: c.id, resume: c.resume_token, first_name: c.full_name.split(' ')[0], company: c.brand || c.company || '', evalDone: !!c.eval_at, canEdit: canEditEval(c), nonQual: !!nonQualifier(c) };
}

const EVAL_FIELDS = ['q1_excitement', 'q2_stood_out', 'q3_reason', 'q4_situation', 'q4_looking_for', 'q5_start_date',
  'q6_days', 'q7_commute', 'q8_resilience', 'q9_results_paid', 'q9_results_detail', 'q10_door', 'q11_coach',
  'q12_bdp_stage', 'q12_bdp_why', 'q13_unspent', 'q14_questions'];
const EVAL_REQUIRED = ['q1_excitement', 'q2_stood_out', 'q3_reason', 'q4_situation', 'q5_start_date', 'q6_days',
  'q7_commute', 'q8_resilience', 'q9_results_paid', 'q10_door', 'q11_coach', 'q12_bdp_stage', 'q13_unspent'];

function submitEval(req) {
  const a = req.answers || {};
  EVAL_REQUIRED.forEach(k => { if (!String(a[k] || '').trim()) throw new Error('Please answer every question marked *.'); });
  const found = candidateByResume(req);  // the full read happens before the lock
  if (found.attended_date < addDays(todayStr(), -1)) throw new Error('This evaluation link has expired. Please speak to the person who booked you in.');
  if (nonQualifier(found) && !found.eval_at) throw new Error("You don't need to fill in the evaluation. Our team will speak to you directly.");
  const res = withLock(() => {
    const c = readRow('Candidates', found._row);  // fresh copy of just this row
    if (c.id !== found.id) throw busyError();      // rows only move in the 02:00 clean-up: just retry
    let status = 'new';
    if (c.eval_at) {
      if (!req.edit) return { c: c, status: 'already' };  // sent before (double tap or retry): keep the first answers
      if (!canEditEval(c)) throw new Error("Your answers can't be changed now. Speak to the person who booked you in.");
      status = 'edited';
    }
    const wasYes = c.q13_unspent === 'Yes';
    EVAL_FIELDS.forEach(k => { c[k] = String(a[k] || '').trim().slice(0, 1000); });
    // A "Yes" to the convictions question isn't taken back from this page: anyone with their mobile can open "Change my answers"
    // on the day. A "Yes" tapped by mistake is Jess's and Rubal's to correct (fixConviction), after speaking to them (11 Nov).
    if (status === 'edited' && wasYes) c.q13_unspent = 'Yes';
    // The form filled in after their booker already booked Day 1: the booking waits for an admin, like one made after it
    let waits = false;
    // …and an approval given before they declared it doesn't cover it (23 Dec 2026: rated RED, booked, approved for the RED, and the
    // evaluation then arrived with a "Yes": the flag read "approved by …" and nothing waited). Booked: it waits. Not booked: the decision is needed.
    if (c.q13_unspent === 'Yes' && !wasYes && c.outcome === 'Academy booked' && (!c.admin_status || c.admin_status === 'approved')) { c.admin_status = 'pending'; waits = true; }
    else if (c.q13_unspent === 'Yes' && !wasYes && c.admin_status === 'approved') c.admin_status = '';
    const pres = presenterAnswer(a);
    if (pres) { c.presented_by_id = pres.id; c.presented_by = pres.name; }
    if (status === 'new') c.eval_at = nowStr(); else c.eval_edited_at = nowStr();
    writeRow('Candidates', c);
    return { c: c, status: status, newYes: c.q13_unspent === 'Yes' && !wasYes, waits: waits };
  });
  const c = res.c, first = c.full_name.split(' ')[0];
  if (res.status !== 'already') log(null, res.status === 'edited' ? 'evaluation_changed' : 'evaluation', c.id, '');
  const b = c.booker_id ? userById(c.booker_id) : null;
  if (b && res.status === 'new') notify([b], whose(b, '📋 ' + first + "'s evaluation is in"), 'Call ' + c.full_name + ' — log the outcome by ' + deadlineLabel() + '.', c.id);
  if (b && res.status === 'edited') notify([b], whose(b, '✏️ ' + first + ' changed their evaluation answers'), 'Have a look before you call ' + first + '.', c.id);
  // An unspent conviction: the admins decide before anyone books Day 1 (Angad, 3 Nov). The booker's alert above says nothing about it.
  // The Log (kept 6 months, copied to the Sheet) says only that an admin check is needed, never the answer (11 Nov: the title was logged).
  const admins = usersAll().filter(x => truthy(x.active) && isAdmin(x));
  if (res.newYes && res.waits) notify(admins, '🔴 Decision needed: ' + c.full_name,
    first + ' is already booked for BA Academy' + (c.academy_date ? ' on ' + longDate(c.academy_date) : '') + ', and has now declared an unspent conviction (the client won\'t badge them). ' +
    'The booking waits: approve or decline on ' + first + '\'s page' + (c.booker_name ? ' (booked by ' + c.booker_name + ')' : '') + '.', c.id);
  else if (res.newYes) notify(admins, '⛔ ' + first + ' declared an unspent conviction',
    'The client won\'t badge them. Approve or decline on ' + first + '\'s page before anyone books Day 1' + (c.booker_name ? ' (booked by ' + c.booker_name + ')' : '') + '.', c.id,
    '⛔ Admin check needed: ' + first);
  return { status: res.status, booker_first: c.booker_name ? c.booker_name.split(' ')[0] : 'Our team' };
}

/** Candidate's personal BA Academy welcome page (link inside the WhatsApp message). */
function welcomeByToken(t) {
  const c = t ? readTable('Candidates').filter(x => x.welcome_token === t)[0] : null;
  if (!c || c.outcome !== 'Academy booked' || c.admin_status === 'pending' || c.admin_status === 'rejected') {
    throw new Error("This link isn't active. Message the person who booked you in.");
  }
  return c;
}
function welcomeInfo(req) {
  const c = welcomeByToken(req.t);
  return {
    first_name: c.full_name.split(' ')[0], company: brandCo(c), academy_date: c.academy_date,
    booker_first: c.booker_name ? c.booker_name.split(' ')[0] : '', confirmed_at: c.academy_confirmed_at,
    address: CONFIG.OFFICE_ADDRESS, today: todayStr(),
  };
}
function confirmAcademy(req) {
  const c = withLock(() => {
    const x = welcomeByToken(req.t);
    if (!x.academy_confirmed_at) {
      // Not for someone who dropped out, was a no-show, or whose Day 1 has gone (23 Dec 2026: a no-show tapping the link two days
      // later was told "You're locked in", and their booker got "✅ confirmed Day 1!"). As a booking's link says it (BOOK_GONE).
      if (x.day1_status === 'dropped') throw new Error("This link isn't active. Message the person who booked you in.");
      if (x.day1_status === 'no_show' || (x.academy_date && x.academy_date < todayStr())) throw new Error('That day has been and gone. Message the person who booked you in.');
      x.academy_confirmed_at = nowStr(); writeRow('Candidates', x); log(null, 'academy_confirmed', x.id, ''); x._new = true;
    }
    return x;
  });
  const b = c._new && c.booker_id ? userById(c.booker_id) : null;
  if (b) notify([b], whose(b, '✅ ' + c.full_name.split(' ')[0] + ' confirmed Day 1!'), c.full_name + ' locked in BA Academy for ' + c.academy_date + '.', c.id);
  return { confirmed_at: c.academy_confirmed_at };
}

// ───────────────────────── STAFF ─────────────────────────
function canSee(u, c) {
  if (fullAccess(u, c)) return true;
  if (has(u, 'presenter') && (c.attended_date === todayStr() || c.presenter_id === u.id)) return true;
  return false;
}
/** Everything about a candidate: admins, and the person who booked them. Nobody else. */
function fullAccess(u, c) { return isAdmin(u) || c.booker_id === u.id; }
/** A presenter's view of someone else's candidate: only what's needed to rate the room, and who booked them (Angad, 17 Oct).
 *  No evaluation answers, outcome, contact details or eligibility. */
const ROOM_FIELDS = ['id', 'created_at', 'attended_date', 'week_ending', 'full_name', 'company', 'booker_name', 'booker_typed', 'in_room', 'rag', 'stars', 'tags', 'notes',
  'presenter_id', 'presenter_name', 'notes_at', 'p_why_sales', 'p_why_sales_note', 'p_interesting', 'booking_note'];
function roomShape(c) {
  const o = { limited: true, flags: [], first_name: c.full_name.split(' ')[0], eval_at: c.eval_at ? 'yes' : '' };  // eval_at: for the day's count only
  ROOM_FIELDS.forEach(k => { o[k] = c[k]; });
  // Under 18 / no right to work: the presenter doesn't need to rate them (Angad, 20 Oct). Not why, just that.
  if (nonQualifier(c)) o.no_rating = true;
  // In Today's Non-qual like everyone else's (a repeat, removed by admin): that they don't count, not why
  if ((truthy(c.in_room) || nonQualifier(c)) && payExclusion(c)) o.not_counting = true;
  return o;
}
function shape(c, u) {
  if (!fullAccess(u, c)) return roomShape(c);
  const o = {};
  SHEETS.Candidates.forEach(k => { o[k] = c[k]; });
  delete o.resume_token;
  delete o.welcome_token;
  if (c.welcome_token) o.welcome_url = welcomeUrl(c);
  if (!isAdmin(u)) {
    o.q13_unspent = '';
    // An admin's decision on someone who declared a conviction: their booker sees the decision and who made it, never the note,
    // which may say why (11 Nov: "Rejected by Jess: unspent conviction…" showed on the booker's page and in the call log)
    if (c.q13_unspent === 'Yes' || truthy(c.admin_note_private)) { o.admin_note = ''; o.outcome_log = decisionNotesOff(c.outcome_log); }
    delete o.admin_note_private;
  }
  o.admin_check = convictionCheck(c) ? 'TRUE' : '';  // red card + "Academy booked" waits for an admin; the reason stays with the admins
  o.flags = flagsFor(c, isAdmin(u));
  o.pay_reason = payExclusion(c);
  o.non_qual = nonQualifier(c);
  o.deadline = outcomeDeadline(c.attended_date);
  o.first_name = c.full_name.split(' ')[0];
  if (isAdmin(u)) { o.recruit_source = recruitSourceOf(c); o.office = isOffice(c.booker_name, c.booker_id); }  // office: "Office" in the Day 1 results
  // Walked out: their booker still sees them, but not how to reach them (Angad, 20 Oct: "not be able to call them")
  if (walkedOut(c) && !isAdmin(u)) { o.mobile = ''; o.email = ''; }
  return o;
}
function getC(id) {
  const r = rowOfId('Candidates', id);
  if (!r) throw new Error('Candidate not found');
  return readRow('Candidates', r);
}

function me(req, u) {
  return {
    user: publicUser(u),
    today: todayStr(),
    weekEnding: weekEnding(todayStr()),
    outcomes: OUTCOMES,
    rtw: RTW.map(r => ({ label: r[0], level: r[1] })),
    address: CONFIG.OFFICE_ADDRESS,
    payTarget: CONFIG.PAY_TARGET,
    bulletinNotOffice: (CONFIG.BULLETIN_NOT_OFFICE || []).map(e => ({ u: usersAll().filter(x => namedAs(x, e.name))[0], since: e.since || '', until: e.until || '' }))
      .filter(e => e.u).map(e => ({ id: e.u.id, since: e.since, until: e.until })),  // their appointments are on the bulletins (Jess, 14 to 20 Dec)
    deadlineTime: CONFIG.OUTCOME_DEADLINE_TIME, deadlineLabel: deadlineLabel(),
    links: { checkin: publicLink('checkin'), eval: publicLink('eval'), staff: staffUrl('') },
    signoff: CONFIG.ACADEMY_SIGNOFF,
    thanksTeam: thanksTeam(),
    recruitTeam: recruitTeam(),
    welcomeFrom: isAdmin(u) ? welcomeFromInfo(u) : null,
    bookTeam: bookTeam(),
    bellTapFrom: CONFIG.BELL_TAP_FROM,  // from this week ending, a starter's campaign has to be tapped before they go on a bell sheet
    academyBreaks: CONFIG.ACADEMY_BREAKS || [],  // no Day 1 inside one (the form's date starts after it)
    bookOwn: ownBook(u),  // a booker or presenter: their own Book Appts, only the bookings they made (17 Dec)
    bookView: bookView(u),  // named to see the Hyrre and Indeed appointments' status, not on the booking team (Satpal): Book Appts to look at only
    badges: canBadge(u),  // Day 1 → 🪪 Badges: the badge team only (Jess, Rubal, Renzy)
    book: { time: CONFIG.BOOK_TIME, co: CONFIG.BOOK_CO, missed: CONFIG.BOOK_MISSED_TIME, sources: BOOK_SOURCES,
      hosts: CONFIG.BOOK_HOSTS, lengthMin: CONFIG.BOOK_LENGTH_MIN,  // "Rubal or Jess will be hosting…", "done by 11:30"
      webWhy: WEB_WHY, webDays: CONFIG.WEB.CARD_DAYS, webHome: CONFIG.WEB.HOME,
      baTime: CONFIG.BA_ARRIVE_TIME, baRemind: CONFIG.BA_REMIND_TIME, baMorning: CONFIG.BA_MORNING_TIME, baChase: CONFIG.BA_CHASE_TIME, closed: CONFIG.CLOSED_DAYS || [],  // a BA's own (17 Dec)
      accounts: ownBook(u) ? baAccounts(u) : [],  // the Indeed accounts they've booked from, newest first (one tap next time)  // website applicants: the reasons for "Not going ahead", and how long they stay on the card
      hyrre: bookSee(u) ? hyrreInfo() : null, hyrreBy: CONFIG.HYRRE.BOOKER,  // the last pull from Hyrre (Book Appts)
      hyrreManager: isHyrreManager(u),  // has the office phone: the only one who sends Megan's (Renzy since 3 Dec)
      hyrreSender: (hyrreSender() || {}).name || '',  // set: only that person sends Megan's (the office phone); everyone else sees who does
      hyrreMarks: hyrreMarking(todayStr()) ? CONFIG.HYRRE.MARK_PULL : '' },  // its no-shows are marked in Hyrre by the pull at this time
  };
}

function listDay(req, u) {
  const d = req.date || todayStr();
  const rows = readTable('Candidates').filter(c => c.attended_date === d && canSee(u, c));
  return { date: d, items: rows.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(c => shape(c, u)) };
}

function listWeek(req, u) {
  const we = req.weekEnding || weekEnding(todayStr());
  let rows = readTable('Candidates').filter(c => c.week_ending === we && canSee(u, c));
  if (req.mine) rows = rows.filter(c => c.booker_id === u.id);
  return { weekEnding: we, items: rows.sort((a, b) => a.created_at.localeCompare(b.created_at)).map(c => shape(c, u)) };
}

/** Everything the staff app needs for a week in ONE request (the phone caches it). */
function bundle(req, u) {
  const we = req.weekEnding || weekEnding(todayStr());
  const out = { weekEnding: we, items: listWeek({ weekEnding: we }, u).items, pay: payReport({ weekEnding: we }, u) };
  if (req.withMe) out.me = me(req, u);
  if (req.withUsers && isAdmin(u)) out.users = listUsers(req, u).users;
  out.today = todayStr();  // an app left open overnight asks for "me" again when this moves on (11 Nov: Monday's reminders said "tomorrow")
  if (bookAny(u) || bookView(u)) out.bookings = bookingList(req, u).items;  // the booking team: who's booked for the presentations; a booker or presenter: their own (17 Dec); named to look (bookView): everyone's
  if (bookSee(u)) out.hyrre = hyrreInfo();  // …and Hyrre's last pull
  if (canBook(u) || bookView(u)) out.applicants = webApplicants(u);  // …and who applied on the website and is still to call (Book Appts' top card; Satpal looks and can send the invite, 31 Dec)
  // The number on the Chase tab: this week's people to chase (nothing is carried over from earlier weeks since 11 Nov: chaseCarry stays 0)
  const cw = weekEnding(todayStr()), now = chaseNow(u);
  out.chase = now.length;
  out.chaseCarry = now.filter(x => chaseWeek(x.c) < cw).length;
  return out;
}

function search(req, u) {
  const q = String(req.q || '').trim().toLowerCase();
  if (q.length < 2) return { items: [] };
  const m = normMobile(q);
  // By mobile or email only for people you fully see: a presenter rating the room can't find (or confirm) someone else's
  // candidate's number or email
  const rows = readTable('Candidates').filter(c => canSee(u, c) &&
    (c.full_name.toLowerCase().indexOf(q) >= 0 || (fullAccess(u, c) && ((m && c.mobile === m) || c.email.indexOf(q) >= 0))));
  return { items: rows.slice(-50).reverse().map(c => shape(c, u)) };
}

function getCandidate(req, u) {
  const c = getC(req.id);
  if (!canSee(u, c)) throw new Error('You do not have access to this candidate.');
  return shape(c, u);
}

function saveNotes(req, u) {
  if (!has(u, 'presenter')) throw new Error('Only presenters can write notes.');
  return withLock(() => {
    const c = getC(req.id);
    if (!canSee(u, c)) throw new Error('No access');
    // One tap on the list (Green / Amber / Red / Walk out) sends only: ['rag'], so it never overwrites notes someone else just wrote.
    const set = k => !Array.isArray(req.only) || req.only.indexOf(k) >= 0;
    if (set('rag') && ['G', 'A', 'R', 'W', ''].indexOf(req.rag) >= 0) c.rag = req.rag;
    if (set('stars')) { const s = Number(req.stars); c.stars = s >= 1 && s <= 5 ? String(s) : ''; }
    // Rating someone = they were in the room (no extra tap needed). Untick only if explicitly set false with no rating.
    // Not sent (the app sends only what changed): as it is now
    c.in_room = ((req.in_room === undefined ? truthy(c.in_room) : req.in_room) || c.rag || c.stars) ? 'TRUE' : '';
    if (set('tags')) c.tags = (req.tags || []).join(', ').slice(0, 300);
    if (set('notes')) c.notes = String(req.notes || '').slice(0, 2000);
    // The two questions the presenter asks in the room (only touched when sent, so older app versions can't wipe them)
    if (req.why !== undefined) c.p_why_sales = (req.why || []).join(', ').slice(0, 300);
    if (req.why_note !== undefined) c.p_why_sales_note = String(req.why_note || '').slice(0, 300);
    if (req.interesting !== undefined) c.p_interesting = String(req.interesting || '').slice(0, 300);
    c.presenter_id = u.id; c.presenter_name = u.name; c.notes_at = nowStr();
    writeRow('Candidates', c);
    log(u, 'notes', c.id, c.rag + ' ' + c.stars + '★');
    return shape(c, u);
  });
}

function markInRoom(req, u) {
  if (!has(u, 'presenter')) throw new Error('Only presenters can confirm attendance.');
  return withLock(() => {
    const c = getC(req.id);
    if (!canSee(u, c)) throw new Error('No access');
    c.in_room = req.in_room ? 'TRUE' : '';
    if (!c.presenter_id) { c.presenter_id = u.id; c.presenter_name = u.name; }
    writeRow('Candidates', c);
    log(u, 'in_room', c.id, c.in_room);
    return shape(c, u);
  });
}

function saveOutcome(req, u) {
  const res = withLock(() => {
    const c = getC(req.id);
    c._wasPending = c.admin_status === 'pending';
    if (!(isAdmin(u) || c.booker_id === u.id)) throw new Error('Only the booker or admin can log the outcome.');
    if (OUTCOMES.indexOf(req.outcome) < 0) throw new Error('Choose an outcome.');
    // A walk out is never booked onto the Academy, and their booker logs nothing (an admin can, anything but booked)
    if (walkedOut(c) && (!isAdmin(u) || req.outcome === 'Academy booked')) throw new Error(WALKED_OUT);
    if (req.outcome === 'Academy booked') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(req.academy_date || '')) throw new Error('Pick the BA Academy Day 1 date.');
      // Not into BA Academy's break (his poster, 23 Dec 2026): the date the form starts on was Mon 28 Dec, a day there is none
      const brk = req.academy_date !== c.academy_date ? academyBreak(req.academy_date) : null;
      if (brk) throw new Error(academyBreakMsg(brk));
    }
    c._wasBooked = c.outcome === 'Academy booked' && c.admin_status !== 'pending';
    const newDate = req.outcome === 'Academy booked' ? req.academy_date : '';
    // The same save again inside two minutes (a double tap, or the phone asking twice after a slow or lost answer): nothing new for the
    // call log or the Log (23 Dec 2026: each one added a second "No answer" line; live, two "Thinking it over" in the same minute)
    const le = (() => { try { const l = JSON.parse(c.outcome_log || '[]'); return Array.isArray(l) ? l[l.length - 1] : null; } catch (x) { return null; } })();
    if (le && le.by === u.name && le.o === req.outcome && c.outcome === req.outcome && (le.d || '') === newDate &&
        (le.cb || '') === (wantsCallback(req.outcome) ? String(req.callback_at || '') : '') &&
        (le.n || '') === String(req.outcome_notes || '').slice(0, 2000).slice(0, 300) && Math.abs(minsBetween(le.at, nowStr())) <= 2) return { c: c, again: true };
    if (newDate !== c.academy_date) { c.academy_confirmed_at = ''; c.day1_status = ''; c.day1_by = ''; c.day1_at = ''; c.day1_left_at = ''; c.day1_left_by = ''; }  // new date (e.g. rebooking a no-show) → confirm + mark again
    c.outcome = req.outcome;
    c.academy_date = newDate;
    if (newDate && !c.welcome_token) c.welcome_token = token().slice(0, 20);
    c.outcome_notes = String(req.outcome_notes || '').slice(0, 2000);
    const firstAt = c.outcome && c.outcome_at ? firstOutcomeAt(c) : '';
    c.outcome_by = u.name; c.outcome_at = nowStr();
    // LATE goes by the first outcome logged: changing it later (a Day 1 no-show rebooked, an admin's correction) doesn't make
    // an outcome that was in on time LATE, or last week's late count change
    c.outcome_late = (firstAt || c.outcome_at) > outcomeDeadline(c.attended_date) ? 'TRUE' : '';
    // "Thinking it over": when they asked to be called back. Whoever logged it gets "🔁 Call them back now" at that time.
    if (wantsCallback(req.outcome) && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(req.callback_at || '')) throw new Error('When did they ask us to call back? Pick a time.');
    if (wantsCallback(req.outcome)) {
      if (req.callback_at !== c.callback_at) c.callback_nudged = '';
      c.callback_at = req.callback_at; c.callback_by_id = u.id;
    } else if (!wantsCallback(req.outcome)) { c.callback_at = ''; c.callback_by_id = ''; c.callback_nudged = ''; }
    // RED from presenter, a repeat block or an unspent conviction → admin has the final say on an Academy booking.
    if (req.outcome === 'Academy booked' && (c.rag === 'R' || truthy(c.repeat_block) || c.q13_unspent === 'Yes')) {
      if (isAdmin(u)) { c.admin_status = 'approved'; c.admin_by = u.name; c.admin_at = nowStr(); }
      else if (c.admin_status !== 'approved') c.admin_status = 'pending';
    } else if (c.admin_status === 'pending' || (req.outcome === 'Academy booked' && c.admin_status === 'rejected')) c.admin_status = '';  // nothing to decide any more (a "Yes" corrected to "No" after a decline, 11 Nov: they were booked but stuck as rejected, off Day 1 and onboarding)
    const wasPending = c._wasPending, wasBooked = c._wasBooked;
    // The call log marks each response that came after the deadline (a rebook the next week says LATE there; the outcome doesn't)
    addOutcomeLog(c, { at: c.outcome_at, by: u.name, o: c.outcome, d: c.academy_date, cb: c.callback_at, late: c.outcome_at > outcomeDeadline(c.attended_date) ? 1 : 0, n: c.outcome_notes });
    writeRow('Candidates', c);
    return { c: c, alert: c.admin_status === 'pending' && !wasPending, starter: c.outcome === 'Academy booked' && c.admin_status !== 'pending' && !wasBooked };
  });
  const c = res.c;
  if (res.again) return shape(c, u);
  if (res.starter) newStarterAlert(c);
  log(u, 'outcome', c.id, c.outcome + (c.outcome_late ? ' LATE' : ''));
  if (res.alert) {
    notify(usersAll().filter(x => truthy(x.active) && isAdmin(x)), '🔴 Decision needed: ' + c.full_name,
      c.booker_name + ' wants to book BA Academy, but ' + decisionWhy(c) + '.', c.id);
  }
  return shape(c, u);
}

/** When their first outcome was logged (the call log's first entry, else outcome_at). */
function firstOutcomeAt(c) {
  let l = []; try { l = JSON.parse(c.outcome_log || '[]'); } catch (x) { l = []; }
  const at = (Array.isArray(l) ? l : []).map(e => e && e.at).filter(Boolean).sort()[0];
  return at && at < c.outcome_at ? at : c.outcome_at;
}
/** Every response logged on the call (No answer, Thinking it over, Academy booked…), who and when: outcome / outcome_at only keep the latest. */
/** The call log without what an admin wrote on their decision ("Declined by admin: …" → "Declined by admin"). */
function decisionNotesOff(json) {
  let l = []; try { l = JSON.parse(json || '[]'); } catch (x) { return json; }
  if (!Array.isArray(l)) return json;
  return JSON.stringify(l.map(e => e && e.n && /^(Declined by admin|Academy booking rejected): /.test(e.n) ? Object.assign({}, e, { n: e.n.split(': ')[0] }) : e));
}
function addOutcomeLog(c, e) {
  let l = []; try { l = JSON.parse(c.outcome_log || '[]'); } catch (x) { l = []; }
  if (!Array.isArray(l)) l = [];
  const o = {}; Object.keys(e).forEach(k => { if (e[k]) o[k] = k === 'n' ? String(e[k]).slice(0, 300) : e[k]; });
  l.push(o); c.outcome_log = JSON.stringify(l.slice(-30));
}
function adminDecision(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const c = withLock(() => {
    const c = getC(req.id);
    if (['approved', 'rejected'].indexOf(req.decision) < 0) throw new Error('Bad decision');
    // The same decision again (a second tap, or the phone asking twice after a slow answer): nothing new to log, alert or undo
    // (23 Dec 2026: Decline twice left two "Declined by admin" lines, and Undo took only one off: "undone", and still Not suitable)
    if (c.admin_status === req.decision && (req.decision === 'approved' || c.outcome === 'Not suitable')) { c._again = true; return c; }
    c.admin_status = req.decision; c.admin_note = String(req.note || '').slice(0, 500);
    c.admin_by = u.name; c.admin_at = nowStr();
    if (c.q13_unspent === 'Yes') c.admin_note_private = 'TRUE';  // decided on a declared conviction: the notes are the admins' for good, whatever is corrected or decided later (shape)
    if (req.decision === 'rejected') {
      const why = (c.outcome === 'Academy booked' ? 'Academy booking rejected' : 'Declined by admin') + (c.admin_note ? ': ' + c.admin_note : '');
      c.outcome = 'Not suitable'; c.academy_date = '';
      if (!c.outcome_at) { c.outcome_at = c.admin_at; c.outcome_by = u.name; }  // declined before any call (an unspent conviction): the decision is the outcome, never LATE for the booker
      addOutcomeLog(c, { at: c.admin_at, by: u.name, o: 'Not suitable', n: why });
    }
    writeRow('Candidates', c);
    log(u, 'admin_' + req.decision, c.id, c.admin_note ? 'with a note' : '');  // the note stays on them (trimmed at 12 weeks), not in the Log
    return c;
  });
  if (req.decision === 'approved' && onboardable(c) && !c._again) newStarterAlert(c);  // approved = a new starter to onboard
  return shape(c, u);
}

/** A Decline tapped by mistake (Angad, 22 Dec 2026: "I've changed someone by mistake… It's not changing on the app"): back to exactly
 *  how it was before it, while nothing has been logged since: the decision is needed again (an unspent conviction, a RED, a repeat), and
 *  a booking it rejected is waiting again. The decline's line comes off the call log, so it never counts as their first outcome. */
function adminUndo(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  return withLock(() => {
    const c = getC(req.id);
    let l = []; try { l = JSON.parse(c.outcome_log || '[]'); } catch (x) { l = []; }
    if (!Array.isArray(l)) l = [];
    const last = l[l.length - 1] || {};
    const isDecline = last.o === 'Not suitable' && last.at === c.admin_at && /^(Declined by admin|Academy booking rejected)/.test(last.n || '');
    if (c.admin_status !== 'rejected' || c.outcome !== 'Not suitable' || !isDecline)
      throw new Error('Something has been logged since the decline, so it can\'t be undone here. Update the outcome instead.');
    const declineLine = e => !!e && e.o === 'Not suitable' && /^(Declined by admin|Academy booking rejected)/.test(e.n || '');
    let firstAt = c.admin_at;
    while (l.length && declineLine(l[l.length - 1])) firstAt = l.pop().at || firstAt;  // every decline line at the end, should it have been logged twice
    const was = l[l.length - 1];  // the response before the decline, if there was one
    c.outcome_log = l.length ? JSON.stringify(l) : '';
    if (was) {
      c.outcome = was.o || ''; c.academy_date = was.d || '';
      c.callback_at = wantsCallback(c.outcome) ? was.cb || '' : '';
    } else {
      c.outcome = ''; c.academy_date = ''; c.callback_at = '';
      if (c.outcome_at >= firstAt) { c.outcome_at = ''; c.outcome_by = ''; c.outcome_late = ''; }  // the decline was their only outcome
    }
    c.admin_status = c.outcome === 'Academy booked' ? 'pending' : '';  // a booking it rejected waits again; otherwise the decision is needed again
    c.admin_by = ''; c.admin_at = ''; c.admin_note = '';
    writeRow('Candidates', c);
    log(u, 'admin_undone', c.id, 'decline undone' + (c.outcome ? ' → ' + c.outcome : ''));
    return shape(c, u);
  });
}

function setPayExcluded(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  return withLock(() => {
    const c = getC(req.id);
    c.pay_excluded = req.excluded ? 'TRUE' : '';
    c.pay_excluded_reason = req.excluded ? String(req.reason || '').slice(0, 200) : '';
    writeRow('Candidates', c);
    log(u, 'pay_excluded', c.id, c.pay_excluded + ' ' + c.pay_excluded_reason);
    return shape(c, u);
  });
}

/** Admin: correct "18 or over" / right to work when a candidate tapped the wrong answer at check-in. */
function fixEligibility(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  if (['Yes', 'No'].indexOf(req.over18) < 0) throw new Error('Choose Yes or No for 18 or over');
  if (!RTW.some(r => r[0] === req.rtw)) throw new Error('Choose their right to work');
  return withLock(() => {
    const c = getC(req.id);
    const was = c.over18 + ' / ' + c.rtw;
    c.over18 = req.over18; c.rtw = req.rtw;
    c.visa_expiry = rtwLevel(req.rtw) === 'visa' ? String(req.visa_expiry || c.visa_expiry || '') : '';
    writeRow('Candidates', c);
    log(u, 'eligibility_fixed', c.id, was + ' → ' + c.over18 + ' / ' + c.rtw);
    return shape(c, u);
  });
}

/** Admin: correct the convictions answer when a candidate tapped "Yes" by mistake (Angad, 3 Nov: "sometimes that also happens"), or
 *  set it to "Yes" when the team learns of one. The Log says which question was corrected, never the answer.
 *  "No": a booking that was only waiting on this goes through (new-starter alert). "Yes": a booking already made waits for an admin. */
function fixConviction(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  if (['Yes', 'No'].indexOf(req.answer) < 0) throw new Error('Choose Yes or No');
  const res = withLock(() => {
    const c = getC(req.id);
    if (!c.eval_at) throw new Error("They haven't done the evaluation yet.");
    const changed = c.q13_unspent !== req.answer;
    c.q13_unspent = req.answer;
    let through = false;
    if (req.answer === 'No' && c.admin_status === 'pending' && c.rag !== 'R' && !truthy(c.repeat_block)) { c.admin_status = ''; through = c.outcome === 'Academy booked'; }
    if (req.answer === 'Yes' && changed && c.outcome === 'Academy booked' && (!c.admin_status || c.admin_status === 'approved')) c.admin_status = 'pending';  // an approval from before the "Yes" doesn't cover it
    else if (req.answer === 'Yes' && changed && c.admin_status === 'approved') c.admin_status = '';
    writeRow('Candidates', c);
    if (changed) log(u, 'answer_fixed', c.id, 'convictions question');
    return { c: c, through: through };
  });
  if (res.through && onboardable(res.c)) newStarterAlert(res.c);
  return shape(res.c, u);
}

/** Where a starter goes, FR, HF or TMM, set on Day 1 (Angad, 27 Oct: his list had JUSS starters placed in FR; 10 Nov: "we've got three
 *  campaigns now, fundraising, HelloFresh, and TMM"). '' = their company's.
 *  It moves the company they're joining too (Angad, 28 Oct): their messages, welcome page and welcome email come from it. */
function setCampaign(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  if (CAMPAIGNS.concat(['']).indexOf(req.campaign) < 0) throw new Error('FR, HF or TMM');
  const c = withLock(() => {
    const c = getC(req.id), was = campaignOf(c);
    c.campaign = req.campaign; c.brand = campBrand(c.campaign);  // '' = their booker's company again
    writeRow('Candidates', c);
    readTable('Availability').filter(r => r.candidate_id === c.id).forEach(r => {
      if (r.badge_no && !r.badge_camp) r.badge_camp = was;  // badge numbers typed before 11 Nov: they were for the client they were with (badgeRow)
      r.campaign = campaignOf(c); writeRow('Availability', r);
    });
    return c;
  });
  log(u, 'campaign', c.id, campaignOf(c));
  return shape(c, u);
}
/** The campaigns a starter can be placed in (Angad, 10 Nov 2026): Fundraising (NDCS), HelloFresh and The Modern Milkman. */
const CAMPAIGNS = ['FR', 'HF', 'TMM'];
/** FR, HF or TMM: the one picked on Day 1, else their company's (JUSS = HF, LINK = FR; nobody starts in TMM until it's picked). */
function campaignOf(c) { return CAMPAIGNS.indexOf(c.campaign) >= 0 ? c.campaign : c.company === 'JUSS' ? 'HF' : 'FR'; }
/** The company someone placed in a campaign joins: HF and TMM = JUSS (the Modern Milkman badges were JUSS starters), FR = LINK ('' when not placed). */
function campBrand(k) { return k === 'HF' || k === 'TMM' ? 'JUSS' : k === 'FR' ? 'LINK' : ''; }
/** Their booker's company is now co (a booker corrected, or their booker moved company in Team). The company they join follows
 *  it, unless they're placed in HF / FR (then the placement's). A booking's company that wasn't the old one stays. */
function followCompany(c, co) {
  const was = c.company; c.company = co;
  if (campBrand(c.campaign)) c.brand = campBrand(c.campaign);
  else if (c.brand === was || !c.booking_id) c.brand = '';
}
/** A booker moved company in Team (Angad, 28 Oct: Mamadou Bamba LINK → JUSS, and Ellexie, booked by him that week, still said
 *  LINK): their candidates from this week on follow them. Earlier weeks read as they happened. Returns how many moved. */
function bookerMovedCompany(b) {
  const since = weekMonday(todayStr());
  const rows = readTable('Candidates').filter(c => c.booker_id === b.id && c.attended_date >= since && c.company !== b.company);
  rows.forEach(c => { const was = c.company; followCompany(c, b.company); writeRow('Candidates', c); log({ name: 'App' }, 'company', c.id, was + ' → ' + b.company + ' (' + b.name + ' is ' + b.company + ' now)'); });
  return rows.length;
}
/** A name typed wrong at check-in ("Mel Anouman" → "Mel Abraham" on 26 Oct's list): fixed everywhere it shows. */
function fixName(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const name = cleanName(req.full_name);
  if (name.split(' ').length < 2) throw new Error('First and last name, please.');
  const res = withLock(() => {
    const c = getC(req.id), was = c.full_name;
    c.full_name = name; writeRow('Candidates', c);
    // A badge printed under the old spelling isn't "printed" any more: it's ticked again for the next print (11 Nov)
    readTable('Availability').filter(r => r.candidate_id === c.id).forEach(r => { if (r.full_name !== name) { r.badge_printed_at = ''; r.badge_printed_by = ''; } r.full_name = name; writeRow('Availability', r); });
    return { c: c, was: was };
  });
  log(u, 'name_fixed', res.c.id, res.was + ' → ' + name);
  return shape(res.c, u);
}
/** Their mobile or email changed (Angad, 30 Oct: "in case an applicant has changed or wants to be contacted on a different email or
 *  number"). Admins (Jess, Rubal), on their page, same rules as check-in. Every message after goes to the new one, and their
 *  availability row's copy of the mobile follows. A new mobile may be on WhatsApp, so "not on WhatsApp" is cleared. The Log says
 *  what changed, never the old or new details (GDPR: those live on the candidate only and are trimmed with them). */
function fixContact(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const mobile = normMobile(req.mobile), email = String(req.email || '').trim().toLowerCase();
  if (!mobile) throw new Error('Enter a valid UK mobile (07…).');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That email doesn\'t look right.');
  const res = withLock(() => {
    const c = getC(req.id), what = [];
    if (c.mobile !== mobile) { what.push('mobile'); c.mobile = mobile; c.no_whatsapp = ''; }
    if (String(c.email || '').toLowerCase() !== email) { what.push('email'); c.email = email; }
    if (!what.length) return { c: c, what: what };
    writeRow('Candidates', c);
    if (what.indexOf('mobile') >= 0) readTable('Availability').filter(r => r.candidate_id === c.id).forEach(r => { r.mobile = mobile; writeRow('Availability', r); });
    return { c: c, what: what };
  });
  if (res.what.length) log(u, 'contact_fixed', res.c.id, res.what.join(' + ') + ' changed');
  return Object.assign(shape(res.c, u), { changed: res.what });
}
function reassignBooker(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  return withLock(() => {
    const c = getC(req.id);
    const picked = userById(req.booker_id);
    if (!picked) throw new Error('Booker not found');
    if (!truthy(picked.active) && !isHyrreBooker(picked)) throw new Error(picked.name + ' no longer has access, so nothing new is credited to them.');  // nobody switched off is ever credited
    const b = creditTo(picked, c.attended_date);  // Rubal's and Satpal's are credited to Jess (CONFIG.CREDIT_TO)
    if (c.booker_id === b.id) return shape(c, u);
    // An appointment from the Indeed sessions stays with whoever those are credited to (Jess), whoever the candidate picked and
    // whichever sign-in booked it (Angad, 17 Dec 2026, after two were moved to someone else by hand that morning). Only he moves one.
    const held = creditHeld(c);
    if (held && b.id !== held.to.id && !namedAs(u, held.rule.by)) throw new Error(String(c.full_name).split(' ')[0] + ' came from an Indeed booking, and those are ' + held.to.name.split(' ')[0] +
      '\'s (Angad\'s rule, for the bulletin and everywhere). Only ' + String(held.rule.by).split(' ')[0] + ' can move one.');
    const before = c.booker_name || c.booker_typed, oldId = c.booker_id, was = coachOf(userById(c.booker_id)), now = coachOf(b);
    c.booker_id = b.id; c.booker_name = b.name; followCompany(c, picked.company);  // the company of whoever was picked
    writeRow('Candidates', c);
    // Already on availability: their coach is whoever booked them, so the new booker (not a coach picked by hand, or 🏢 Office)
    readTable('Availability').filter(r => r.candidate_id === c.id && (!r.coach_id || r.coach_id === oldId || (was && r.coach_id === was.id))).forEach(r => {
      r.coach_id = now ? now.id : ''; r.coach_name = now ? now.name : b.name; writeRow('Availability', r);
    });
    log(u, 'reassign', c.id, before + ' → ' + b.name + (b.id !== picked.id ? ' (picked ' + picked.name + ': theirs are credited to ' + b.name.split(' ')[0] + ')' : ''));
    return shape(c, u);
  });
}

/** Who an appointment is credited to when it would be b's (CONFIG.CREDIT_TO: Rubal's and Satpal's → Jess), for a check-in on that day.
 *  Nobody switched off is ever credited: with no one active to credit, it stays b's. */
function creditTo(b, day) {
  if (!b) return b;
  const r = (CONFIG.CREDIT_TO || []).filter(x => namedAs(b, x.from) && !(x.since && day < x.since))[0];
  return (r && usersAll().filter(x => truthy(x.active) && namedAs(x, r.to))[0]) || b;
}
/** Once (Angad, 17 Dec 2026): this week's appointments already under Rubal's or Satpal's name go to Jess (CONFIG.CREDIT_TO, from each
 *  rule's since). Their company stays as it was (a JUSS recruiter's candidate is still JUSS's). Never before 17 Dec. */
function officeToJess() {
  if (todayStr() < '2026-12-17') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('OFFICE_TO_JESS')) return;
  withLock(() => {
    if (p.getProperty('OFFICE_TO_JESS')) return;
    let n = 0;
    readTable('Candidates').filter(c => c.booker_id && c.attended_date >= '2026-12-14').forEach(c => {
      const old = userById(c.booker_id), to = creditTo(old, c.attended_date);
      if (!old || !to || to.id === old.id) return;
      const was = coachOf(old), now = coachOf(to);
      c.booker_id = to.id; c.booker_name = to.name; writeRow('Candidates', c);
      readTable('Availability').filter(a => a.candidate_id === c.id && (!a.coach_id || a.coach_id === old.id || (was && a.coach_id === was.id))).forEach(a => {
        a.coach_id = now ? now.id : ''; a.coach_name = now ? now.name : to.name; writeRow('Availability', a);
      });
      log({ name: 'App' }, 'reassign', c.id, old.name + ' → ' + to.name + ' (Angad, 17 Dec: ' + old.name.split(' ')[0] + '\'s appointments are credited to ' + to.name.split(' ')[0] + ')');
      n++;
    });
    p.setProperty('OFFICE_TO_JESS', nowStr() + ' · ' + n + ' check-ins');
  });
}
/** Once (Angad, 17 Dec 2026: "my bad… can you turn it back to what it was?"): pointed at the wrong day by me ("Tue 16 Dec": the 16th
 *  was the Wednesday), he re-rated someone from Tuesday who was already rated, at 12:27. Their rating goes back to what it was (Red, no
 *  stars), only if it's still exactly as that tap left it: changed by hand since, it's left alone. */
function ratingPutBack() {
  if (todayStr() < '2026-12-17') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('RATING_PUT_BACK')) return;
  withLock(() => {
    if (p.getProperty('RATING_PUT_BACK')) return;
    const r = rowOfId('Candidates', '5109a973543e'), c = r ? readRow('Candidates', r) : null;
    const asLeft = !!c && c.rag === 'A' && String(c.stars) === '4' && String(c.notes_at).slice(0, 16) === '2026-12-17 12:27';
    if (asLeft) {
      c.rag = 'R'; c.stars = ''; writeRow('Candidates', c);
      log({ name: 'App' }, 'notes', c.id, 'R (put back: changed by mistake at 12:27 on 17 Dec)');
    }
    p.setProperty('RATING_PUT_BACK', nowStr() + ' · ' + (asLeft ? 'put back' : c ? 'left as it is' : 'not found'));
  });
}
/** A check-in that came from a booking a CONFIG.BOOK_CREDIT rule credits to someone (the Indeed sessions' → Jess): { rule, to }, else null.
 *  Not Hyrre's, and only while the booking is still that person's. */
function creditHeld(c) {
  if (!c.booking_id) return null;
  const r = rowOfId('Bookings', c.booking_id), bk = r ? readRow('Bookings', r) : null;
  if (!bk || bk.hyrre_id) return null;
  const rule = (CONFIG.BOOK_CREDIT || []).filter(x => normName(x.source) === normName(bk.source))[0];
  const to = rule ? usersAll().filter(x => truthy(x.active) && namedAs(x, rule.to))[0] : null;
  return rule && to && bk.booked_by_id === to.id ? { rule: rule, to: to } : null;
}
/** Once (Angad, 17 Dec 2026: "They should be credited to Jess, whether they've been booked from whichever account… I can't see them
 *  updating"): that morning the two who came from Indeed bookings were credited to Jess at check-in and then moved to someone else by
 *  hand. Every check-in from a booking the rule credits to her, from Mon 14 Dec, that isn't hers goes back to her (creditHeld stops it
 *  happening again). Never before 17 Dec, so the test runs' days aren't touched. */
function indeedBackToJess() {
  if (todayStr() < '2026-12-17') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('INDEED_BACK_TO_JESS')) return;
  withLock(() => {
    if (p.getProperty('INDEED_BACK_TO_JESS')) return;
    let n = 0;
    readTable('Candidates').filter(c => c.booking_id && c.attended_date >= '2026-12-14').forEach(c => {
      const held = creditHeld(c);
      if (!held || c.booker_id === held.to.id) return;
      const old = userById(c.booker_id), was = coachOf(old), now = coachOf(held.to), before = c.booker_name || c.booker_typed, oldId = c.booker_id;
      c.booker_id = held.to.id; c.booker_name = held.to.name; followCompany(c, held.to.company); writeRow('Candidates', c);
      readTable('Availability').filter(a => a.candidate_id === c.id && (!a.coach_id || a.coach_id === oldId || (was && a.coach_id === was.id))).forEach(a => {
        a.coach_id = now ? now.id : ''; a.coach_name = now ? now.name : held.to.name; writeRow('Availability', a);
      });
      log({ name: 'App' }, 'reassign', c.id, before + ' → ' + held.to.name + ' (Angad, 17 Dec: an Indeed booking\'s appointment is ' + held.to.name.split(' ')[0] + '\'s, whoever it was moved to)');
      n++;
    });
    p.setProperty('INDEED_BACK_TO_JESS', nowStr() + ' · ' + n + ' check-ins');
  });
}
/** { LINK: {id, name, email}, JUSS: {...} }: who sends each company's thank-you WhatsApp. */
function thanksTeam() {
  const out = {};
  Object.keys(CONFIG.THANKS_TEAM).forEach(co => {
    const email = String(CONFIG.THANKS_TEAM[co]).toLowerCase();
    const u = usersAll().filter(x => x.email.toLowerCase() === email && truthy(x.active))[0];
    out[co] = { id: u ? u.id : '', name: u ? u.name : '', email: email };
  });
  return out;
}
/** A candidate's company for the thank-you (no confirmed booker yet = LINK, like the message). */
function thanksCo(c) { return c.company === 'JUSS' ? 'JUSS' : 'LINK'; }
/** The recruitment team: Jess, Rubal (THANKS_TEAM) + anyone in RECRUIT_TEAM (nobody since 26 Oct). Any of them thanks / congratulates anyone, as LINK or JUSS. */
function recruitTeam() {
  const list = Object.keys(CONFIG.THANKS_TEAM).map(k => CONFIG.THANKS_TEAM[k]).concat(CONFIG.RECRUIT_TEAM || []).map(e => String(e).toLowerCase());
  const emails = list.filter(e => e.indexOf('@') >= 0), names = list.filter(e => e.indexOf('@') < 0).map(normName);  // a name: someone on a shared mailbox (never a team member's email in this public repo)
  return usersAll().filter(x => truthy(x.active) && x.email && (emails.indexOf(String(x.email).toLowerCase()) >= 0 || names.indexOf(normName(x.name)) >= 0))
    .map(x => ({ id: x.id, name: x.name, email: String(x.email).toLowerCase() }));
}
function onRecruitTeam(u) { return !!u && recruitTeam().some(t => t.id === u.id); }
/** The company they join (their messages, welcome page and welcome email): their placement's (HF = JUSS, FR = LINK), else their
 *  booking's, else their booker's. (Pay, lists and reminders always follow the booker's company.) pick: this one message only. */
function brandCo(c, pick) {
  const b = pick === 'LINK' || pick === 'JUSS' ? pick : c.brand;
  return b === 'LINK' || b === 'JUSS' ? b : (c.company === 'JUSS' ? 'JUSS' : 'LINK');
}
/** "Jess Grace, Rubal Oshan or Fiza Iqbal" */
function orList(a) { return a.length > 1 ? a.slice(0, -1).join(', ') + ' or ' + a[a.length - 1] : (a[0] || ''); }
/** Phones still on the app from before 29 Oct send this when the team taps LINK / JUSS. It changes nothing any more: that tap is
 *  for that one message (Angad, 29 Oct: Jess sent Aatif's thank-you as LINK and his page said "Joining LINK", though Nathan,
 *  his booker, is JUSS). The company someone joins changes only with their placement (FR | HF on Day 1) or their booker. */
function setBrand(req, u) {
  if (!onRecruitTeam(u)) throw new Error('Only the recruitment team choose the company.');
  if (req.co !== 'LINK' && req.co !== 'JUSS') throw new Error('Choose LINK or JUSS.');
  const c = getC(req.id);
  if (!fullAccess(u, c)) throw new Error('No access');
  return shape(c, u);
}

/** A WhatsApp / text / email message was opened. kind: thanks · offer · noanswer. via: whatsapp (default) · sms · email.
 *  Sending by text or email means they're not on WhatsApp: remembered, so the next message goes by text too. */
function markSent(req, u) {
  const via = ['sms', 'email'].indexOf(req.via) >= 0 ? req.via : 'whatsapp';
  if (['thanks', 'offer', 'noanswer', 'thinking', 'day1'].indexOf(req.kind) < 0) throw new Error('Unknown message');
  return withLock(() => {
    const c = getC(req.id);
    if (!fullAccess(u, c)) throw new Error('No access');
    if (walkedOut(c) && !isAdmin(u)) throw new Error(WALKED_OUT);
    // The company the recruitment team sent it as: kept on the send (thanks_co / offer_co), never on them. The company they
    // join stays their placement's / booking's / booker's, so one tap on the other company can't move everything after (Aatif)
    const as = brandCo(c, brandPick(req, u));
    if (req.kind === 'thanks') {
      // The recruitment team (Jess, Rubal, Fiza) can each send any thank-you, LINK or JUSS (signed with their own name)
      if (!onRecruitTeam(u)) throw new Error('Thank-you messages are sent by ' + (orList(recruitTeam().map(t => t.name)) || 'the recruitment team') + '.');
      c.thanks_sent_at = nowStr(); c.thanks_by = u.name; c.thanks_via = via; c.thanks_co = as;
    }
    // Who sent the BA Academy Day 1 details, when, how and as which company (the latest send)
    if (req.kind === 'offer') { c.offer_sent_at = nowStr(); c.offer_by = u.name; c.offer_via = via; c.offer_co = as; }
    if (req.kind === 'day1') { c.day1_reminded_at = nowStr(); c.day1_reminded_by = u.name; }
    if (via !== 'whatsapp') c.no_whatsapp = 'TRUE';
    writeRow('Candidates', c);
    log(u, via + '_' + req.kind, c.id, '');
    return { ok: true };
  });
}

/** Weekly recruitment incentive: net attended per booker, Mon–Fri. Bookers see only their own row.
 *  Admins aren't on it (they don't earn it): people they booked are left off, not "no booker". */
function payReport(req, u) {
  const we = req.weekEnding || weekEnding(todayStr());
  const rows = readTable('Candidates').filter(c => c.week_ending === we);
  const by = {}, admin = {};
  // An admin whose appointments count like a booker's (CONFIG.BULLETIN_NOT_OFFICE: Jess, the Indeed sessions' appointments) has a row of
  // their own here too, from that week on (Angad, 17 Dec 2026, on Appts Attended: "I can't see them updating. We've had more appointments
  // than what I can see there"). No incentive: admin = true, and never "active", so the row is only there in a week they have someone.
  // Only since counts here, not until: off the bulletins from 21 Dec, Jess still has her row (Angad asked for the bulletins only)
  const shown = {};
  (CONFIG.BULLETIN_NOT_OFFICE || []).forEach(e => { if (!(e.since && we < weekEnding(e.since))) usersAll().filter(x => namedAs(x, e.name)).forEach(x => { shown[x.id] = true; }); });
  usersAll().forEach(b => {
    if (isAdmin(b) && !shown[b.id]) { admin[b.id] = true; return; }
    if (!shown[b.id] && !has(b, 'booker') && !rows.some(c => c.booker_id === b.id)) return;  // no longer a booker: the weeks they booked still read as they happened
    by[b.id] = { booker_id: b.id, name: b.name, company: b.company, active: truthy(b.active) && earnsIncentive(b) && has(b, 'booker'),
      attended: 0, net: 0, excluded: [], outcomes: 0, late: 0, missing: 0 };
    if (isAdmin(b)) by[b.id].admin = true;
  });
  const unassigned = [];
  rows.forEach(c => {
    if (admin[c.booker_id]) return;
    if (!c.booker_id || !by[c.booker_id]) { unassigned.push({ id: c.id, name: c.full_name, typed: c.booker_typed }); return; }
    const r = by[c.booker_id];
    r.attended++;
    const why = payExclusion(c);
    if (why) r.excluded.push({ id: c.id, name: c.full_name, why: why }); else r.net++;
    if (c.outcome) { r.outcomes++; if (truthy(c.outcome_late)) r.late++; } else if (!noCallNeeded(c)) r.missing++;
  });
  let list = Object.keys(by).map(k => by[k]).filter(r => r.attended > 0 || r.active);
  if (!isAdmin(u)) list = list.filter(r => r.booker_id === u.id);
  list.sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));
  return {
    weekEnding: we, deadline: outcomeDeadline(addDays(we, -6)),
    target: CONFIG.PAY_TARGET, rows: list, unassigned: isAdmin(u) ? unassigned : [],
    showup: isAdmin(u) ? showupFor(we) : null,
  };
}

function listUsers(req, u) {
  if (!isAdmin(u)) {
    // Non-admins only need the booker list (for nothing sensitive): names only.
    return { users: [] };
  }
  return { users: usersAll().filter(x => !isHyrreBooker(x)).map(publicUser).sort((a, b) => a.name.localeCompare(b.name)) };  // Megan isn't on the team list
}

/** Email is optional: a booker added by name only ("not in the app yet") is credited on the bulletin and incentive
 *  straight away, and logs in once you add their email. Check-ins where the candidate typed their name get linked. */
function saveUser(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const x = req.user || {};
  if (isHyrreBooker(x)) throw new Error('Megan Hyrre comes with the Hyrre link: she can\'t be edited.');
  const email = String(x.email || '').trim().toLowerCase();
  if (!String(x.name || '').trim()) throw new Error('Name required');
  if (/@/.test(String(x.name))) throw new Error('That looks like an email address. Put their name under Name and the address under Email.');  // names go to the public check-in page
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error('That email doesn\'t look right.');
  if (['LINK', 'JUSS'].indexOf(x.company) < 0) throw new Error('Company must be LINK or JUSS');
  const roles = (x.roles || []).filter(r => ['admin', 'presenter', 'booker', 'availability'].indexOf(r) >= 0);
  if (!roles.length) throw new Error('Pick at least one role');
  if (!email && roles.indexOf('booker') < 0) throw new Error('Add their email: only bookers can be added by name alone.');
  const isNew = !x.id;
  let oldEmail = '', moved = 0, tookFrom = '';
  const saved = withLock(() => {
    delete MEMO.Users;  // read fresh now the lock is held: the copy from before it can be a row out once someone's been deleted meanwhile (23 Dec 2026: the save then landed on the next person's record)
    const all = readTable('Users');
    // Someone who left still holding the email (5 Nov: the shared recruitment mailbox was Fiza's; Christie took it over, and "Add a
    // person" said "already used"): it moves to the new person. Someone with access keeps theirs.
    const holder = email ? all.filter(o => o.email.toLowerCase() === email && o.id !== x.id)[0] : null;
    if (holder && truthy(holder.active)) throw new Error('That email is already used.');
    if (all.some(o => o.id !== x.id && normName(o.name) === normName(x.name)))
      throw new Error(cleanName(x.name) + ' is already on the team.' + (isNew ? ' Tap their name to edit them.' : ' Two people with the same name would split the check-ins typed as it.'));
    // "Ali Abass" when "Ali Abbas" (or "Ramis - Ali Abbas") is already there = the same person twice, splitting their credit
    const sim = isNew && !req.allowSimilar ? similarUser(x.name, all) : null;
    if (sim) throw new Error('SIMILAR|' + sim.u.id + '|' + sim.u.name + '|' + sim.u.company + '|' + (sim.via || ''));
    let rec = x.id ? all.filter(o => o.id === x.id)[0] : null;
    if (x.id && !rec) throw new Error('User not found');
    oldEmail = rec ? normEmail(rec.email) : '';
    const renamed = rec && rec.name !== cleanName(x.name), oldCo = rec ? rec.company : '';
    // Someone the app knows by name (Christie: badges, Book Appts, Megan's bookings…): another spelling in Team would take all of
    // that away without a word (11 Nov). The name is changed in the app's settings first.
    const inSettings = rec && renamed && truthy(rec.active) && normName(rec.name) !== normName(x.name) ? namedInSettings(rec.name) : [];
    if (inSettings.length) throw new Error(rec.name + ' is set up by that exact name for ' + inSettings.join(', ') + '. Changing it here would switch those off for them. Ask Angad to have the name changed in the app\'s settings first.');
    // A leaver's record is never turned into someone else's (5 Nov: Fiza's switched-off record was renamed to the new recruiter, which
    // put her name on every appointment Fiza booked, and the record stayed switched off). A typo fix (a near spelling) is fine.
    // …with candidates or without (23 Dec 2026: a leaver with none could be renamed, and their phone, still logged in, was then the new person).
    if (rec && renamed && !truthy(rec.active) && !nameNear(rec.name, x.name) && !closeSpelling(rec.name, x.name))
      throw new Error(rec.name + ' has left: their past weeks keep their name. To add someone new, use Add a person (an email they share with ' + rec.name.split(' ')[0] + ' moves across by itself).');
    if (rec && rec.id === u.id && (roles.indexOf('admin') < 0 || !x.active)) throw new Error("You can't remove your own admin access.");
    const wasOn = !!rec && truthy(rec.active);
    if (!rec) rec = { id: uid(), created_at: nowStr() };
    if (x.aliases !== undefined) rec.aliases = checkAliases(x.aliases, rec, x.name, all);
    else rec.aliases = rec.aliases || '';
    rec.name = cleanName(x.name); rec.email = email; rec.company = x.company;
    rec.roles = roles.join(','); rec.active = x.active ? 'TRUE' : '';
    if (holder) { holder.email = ''; writeRow('Users', holder); tookFrom = holder.name; log(u, 'user_save', '', holder.name + ': email moved to ' + rec.name + ' (switched off)'); }
    rec._row ? writeRow('Users', rec) : appendRow('Users', rec);
    usersChanged();
    if (wasOn && !x.active) endSessions(rec.id);  // switched off: every phone of theirs is logged out for good, not just refused while they're off
    // Renamed: their candidates show the new name too
    if (renamed) readTable('Candidates').filter(c => c.booker_id === rec.id && c.booker_name !== rec.name).forEach(c => { c.booker_name = rec.name; writeRow('Candidates', c); });
    if (oldCo && oldCo !== rec.company) moved = bookerMovedCompany(rec);
    log(u, 'user_save', '', rec.name + ' ' + rec.roles + ' active=' + rec.active + (rec.aliases ? ' · other names: ' + rec.aliases : ''));
    return publicUser(rec);
  });
  // New person, email just added, or email corrected: the setup steps land in the (new) inbox
  if (saved.active && saved.email && normEmail(saved.email) !== oldEmail) sendSetupEmail(saved);
  const linked = saved.active && rolesOf(saved).indexOf('booker') >= 0 ? linkTypedBookings(saved, u) : 0;
  return Object.assign(saved, { linked: linked, moved: moved, took_email_from: tookFrom });
}

/** Once (Angad, 2 Dec 2026: "she has left the business as of today… take her off every communication and every access"): Christie
 *  Zammit is switched off, as Team → Delete does for someone with candidates. Her record stays, so her past weeks keep her name and
 *  her bookings stay Office; her logins stop at once (userFromToken refuses anyone switched off), and nothing reaches her any more
 *  (notify sends a switched-off person's alerts to whoever took over: CONFIG.HANDOVER, Rubal). Her email (the shared recruitment
 *  mailbox) stays on the record until someone is added with it: Add a person moves it across by itself. Never before 2 Dec, so the
 *  test runs, which build their own Christie on earlier days, aren't touched. */
function christieLeft() {
  if (todayStr() < '2026-12-02') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('CHRISTIE_LEFT')) return;
  withLock(() => {
    if (p.getProperty('CHRISTIE_LEFT')) return;
    delete MEMO.Users;
    const rec = readTable('Users').filter(o => normName(o.name) === normName('Christie Zammit'))[0];
    p.setProperty('CHRISTIE_LEFT', nowStr() + ' · ' + (!rec ? 'no record' : truthy(rec.active) ? 'switched off' : 'already off'));
    if (!rec || !truthy(rec.active)) return;
    rec.active = ''; writeRow('Users', rec); usersChanged();
    log({ name: 'App' }, 'user_deactivate', '', rec.name + ' (left the business on 2 Dec 2026: access and alerts off)');
  });
}
/** Once (Angad, 3 Dec 2026: "Renzy. Add her name to recruitment email and add her name for confirmation for Juss & Link. Same access
 *  as Christie had"): Renzy Mendes, a JUSS booker since October, takes Christie's place. Her own record (so her check-ins and pay stay
 *  hers) becomes booker + admin, and the shared recruitment mailbox moves to it from Christie's switched-off record, as Team does
 *  when someone is given a leaver's email; she gets the setup email there. The lists that name her (CONFIG: the recruitment team, Book
 *  Appts, badges, the website applicants, Megan's office phone, Office bookings) do the rest. Never before 3 Dec, so the test runs,
 *  which build their own people on earlier days, aren't touched. */
function renzyJoins() {
  if (todayStr() < '2026-12-03') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('RENZY_JOINED')) return;
  let setup = null;
  withLock(() => {
    if (p.getProperty('RENZY_JOINED')) return;
    delete MEMO.Users;
    const all = readTable('Users'), rz = all.filter(o => normName(o.name) === normName('Renzy Mendes'))[0];
    const ch = all.filter(o => normName(o.name) === normName('Christie Zammit'))[0];
    const mailbox = ch && !truthy(ch.active) ? normEmail(ch.email) : '';
    p.setProperty('RENZY_JOINED', nowStr() + ' · ' + (!rz ? 'no record' : mailbox ? 'admin + the recruitment mailbox' : 'admin (no mailbox to move)'));
    if (!rz) return;
    const roles = rolesOf(rz); ['booker', 'admin'].forEach(r => { if (roles.indexOf(r) < 0) roles.push(r); });
    rz.roles = roles.join(','); rz.active = 'TRUE';
    if (mailbox && normEmail(rz.email) !== mailbox && !all.some(o => o.id !== ch.id && truthy(o.active) && normEmail(o.email) === mailbox)) {
      ch.email = ''; writeRow('Users', ch);
      log({ name: 'App' }, 'user_save', '', ch.name + ': email moved to ' + rz.name + ' (switched off)');
      rz.email = mailbox; setup = true;
    }
    writeRow('Users', rz); usersChanged();
    log({ name: 'App' }, 'user_save', '', rz.name + ' ' + rz.roles + ' active=TRUE (in Christie\'s place, Angad 3 Dec)');
    if (setup) setup = publicUser(rz);
  });
  if (setup) sendSetupEmail(setup);
}
/** Once (Angad, 14 Dec 2026, asked and answered "Yes, hers count for Monish"): Mumtaz Farah recruits in Monish Somalai's team (his
 *  other name "Mumtaz - Henrovia Marketing"), but she was her own booker, so Shukri Husein, who picked "Mumtaz Farah" at 09:54 that day,
 *  was hers and Monish had 1 instead of 2 on the daily bulletin. Her record is switched off (her past weeks keep her name), "Mumtaz
 *  Farah" becomes one of Monish's other names (a check-in that types or picks her is his), and her check-ins from that week (w/e
 *  20 Dec) move to him, as an admin's Booker → Save does. Earlier weeks stay hers. Alerts about her candidates go to Monish
 *  (CONFIG.HANDOVER). Never before 14 Dec, so the test runs, which build their own people on earlier days, aren't touched. */
function mumtazToMonish() {
  if (todayStr() < '2026-12-14') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('MUMTAZ_TO_MONISH')) return;
  withLock(() => {
    if (p.getProperty('MUMTAZ_TO_MONISH')) return;
    delete MEMO.Users;
    const all = readTable('Users'), mz = all.filter(o => normName(o.name) === normName('Mumtaz Farah'))[0];
    const mo = all.filter(o => normName(o.name) === normName('Monish Somalai') && truthy(o.active))[0];
    if (!mz || !mo) { p.setProperty('MUMTAZ_TO_MONISH', nowStr() + ' · ' + (!mz ? 'no Mumtaz record' : 'no Monish')); return; }
    if (truthy(mz.active)) {
      mz.active = ''; writeRow('Users', mz);
      log({ name: 'App' }, 'user_deactivate', '', mz.name + ' (her recruits count for Monish from 14 Dec 2026: access off)');
    }
    const names = aliasesOf(mo);
    if (!names.some(a => normName(a) === normName(mz.name)) && names.length < 30) {
      mo.aliases = names.concat([mz.name]).join(' | '); writeRow('Users', mo);
      log({ name: 'App' }, 'user_save', '', mo.name + ' · other names: + ' + mz.name);
    }
    usersChanged();
    const now = coachOf(mo);
    const moved = readTable('Candidates').filter(c => c.booker_id === mz.id && c.week_ending === '2026-12-20');
    moved.forEach(c => {
      c.booker_id = mo.id; c.booker_name = mo.name; followCompany(c, mo.company); writeRow('Candidates', c);
      readTable('Availability').filter(r => r.candidate_id === c.id && (!r.coach_id || r.coach_id === mz.id)).forEach(r => {
        r.coach_id = now ? now.id : ''; r.coach_name = now ? now.name : mo.name; writeRow('Availability', r);
      });
      log({ name: 'App' }, 'reassign', c.id, mz.name + ' → ' + mo.name + ' (Angad, 14 Dec: Mumtaz\'s recruits count for Monish)');
    });
    p.setProperty('MUMTAZ_TO_MONISH', nowStr() + ' · switched off, other name added, ' + moved.length + ' moved');
  });
}
/** Once (Angad, 16 Dec 2026: "the appointments that come in from there should be credited to Jess… for the bulletin, for everywhere"):
 *  the Indeed sessions had booked from his login, so their bookings and the check-ins that came from them were his (an admin: Office, off
 *  the bulletin). From this week (presentations from Mon 14 Dec) they're Jess's, as an admin's Booker → Save does; earlier weeks stay as
 *  they happened. New ones are hers as they're made (CONFIG.BOOK_CREDIT). Never before 16 Dec, so the test runs' days aren't touched. */
function indeedToJess() {
  if (todayStr() < '2026-12-16') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('INDEED_TO_JESS')) return;
  withLock(() => {
    if (p.getProperty('INDEED_TO_JESS')) return;
    const r = (CONFIG.BOOK_CREDIT || [])[0] || {};
    const by = usersAll().filter(x => namedAs(x, r.by))[0], to = usersAll().filter(x => truthy(x.active) && namedAs(x, r.to))[0];
    if (!by || !to) { p.setProperty('INDEED_TO_JESS', nowStr() + ' · ' + (!by ? 'no booker record' : 'no one to credit')); return; }
    const FROM = '2026-12-14', ids = {};
    readTable('Bookings').filter(b => b.booked_by_id === by.id && normName(b.source) === normName(r.source) && b.slot_date >= FROM && !b.hyrre_id).forEach(b => {
      b.booked_by_id = to.id; b.booked_by = to.name; b.updated_at = nowStr(); writeRow('Bookings', b); ids[b.id] = 1;
    });
    const now = coachOf(to), was = coachOf(by);
    const cands = readTable('Candidates').filter(c => c.booking_id && ids[c.booking_id] && c.booker_id === by.id && c.attended_date >= FROM);
    cands.forEach(c => {
      c.booker_id = to.id; c.booker_name = to.name; followCompany(c, to.company); writeRow('Candidates', c);
      readTable('Availability').filter(a => a.candidate_id === c.id && (!a.coach_id || a.coach_id === by.id || (was && a.coach_id === was.id))).forEach(a => {
        a.coach_id = now ? now.id : ''; a.coach_name = now ? now.name : to.name; writeRow('Availability', a);
      });
      log({ name: 'App' }, 'reassign', c.id, by.name + ' → ' + to.name + ' (Angad, 16 Dec: the Indeed sessions\' appointments are ' + to.name.split(' ')[0] + '\'s)');
    });
    const nb = Object.keys(ids).length;
    if (nb) log({ name: 'App' }, 'booking_credit', '', nb + ' Indeed booking' + (nb > 1 ? 's' : '') + ' from ' + FROM + ' → ' + to.name + ' (were ' + by.name + '\'s login)');
    p.setProperty('INDEED_TO_JESS', nowStr() + ' · ' + nb + ' bookings, ' + cands.length + ' check-ins');
  });
}
/** Once (Angad, 5 Nov): on 4 Nov Fiza's switched-off record (the shared recruitment mailbox) was renamed to Christie Zammit, the new
 *  recruiter, instead of adding her: the rename put Christie's name on every appointment Fiza ever booked, the record stayed switched
 *  off, so Christie couldn't log in, and "Add a person" refused her email as already used. Fiza's record gets her name back (and so do
 *  her candidates), her email is cleared, and the mailbox moves to a new record for Christie (JUSS · booker + admin · access on), who
 *  gets the setup email. saveUser now refuses such a rename and moves a leaver's email by itself. */
function fizaRecordRestored(id) {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('FIZA_RECORD_RESTORED')) return;
  let christie = null;
  withLock(() => {
    if (p.getProperty('FIZA_RECORD_RESTORED')) return;
    delete MEMO.Users;
    const all = readTable('Users'), rec = all.filter(o => o.id === (id || '337e543add4e'))[0];
    if (!rec) return;  // not this database (the test one): the once-only key stays unset until the record is here
    let note = 'nothing to do';
    if (rec && normName(rec.name) === 'christie zammit') {
      const mailbox = normEmail(rec.email);
      rec.name = 'Fiza Iqbal'; rec.company = 'LINK'; rec.roles = 'booker,admin'; rec.active = ''; rec.email = '';
      writeRow('Users', rec);
      let n = 0;
      readTable('Candidates').filter(c => c.booker_id === rec.id && c.booker_name !== rec.name).forEach(c => { c.booker_name = rec.name; writeRow('Candidates', c); n++; });
      log(null, 'user_save', '', 'Fiza Iqbal restored (her record was renamed to Christie Zammit by mistake on 4 Nov): ' + n + ' of her candidates read Fiza Iqbal again; her email cleared');
      if (mailbox && !all.some(o => o.id !== rec.id && normName(o.name) === 'christie zammit')) {
        christie = { id: uid(), name: 'Christie Zammit', email: mailbox, company: 'JUSS', roles: 'booker,admin', active: 'TRUE', created_at: nowStr(), aliases: '' };
        appendRow('Users', christie);
        log(null, 'user_save', '', 'Christie Zammit booker,admin active=TRUE (her own record; the shared mailbox moved from Fiza Iqbal)');
      }
      usersChanged();
      note = nowStr() + ' · ' + n;
    }
    p.setProperty('FIZA_RECORD_RESTORED', note);
  });
  if (christie) sendSetupEmail(christie);
}

function normName(s) { return String(s || '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim(); }
// ── A booker's other names: what candidates might say booked them (a team member, their company) ──
/** Stored in Users.aliases as "Stones Recruitment | Daniel Thompson". */
function aliasesOf(u) {
  const seen = {};
  return String(u.aliases || '').split(/\n|\||;/).map(x => x.replace(/\s+/g, ' ').trim().slice(0, 60))
    .filter(x => { const k = normName(x); if (!k || seen[k]) return false; seen[k] = 1; return true; });
}
/** Every way to say it: their name, each other name, and each half of "Sophie - Skye Promotions". */
function bookerKeys(u) {
  const keys = [];
  [u.name].concat(aliasesOf(u)).forEach(a => {
    const k = normName(a); if (k && keys.indexOf(k) < 0) keys.push(k);
    // A dash with a space on either side splits ("William- Zohra Marketing" was one name only, 14 Dec 2026); "Fung-Saragih" doesn't
    String(a).split(/\s*-\s+|\s+-\s*|\s*[\/(),&]\s*/).forEach(p => { const q = normName(p); if (q && keys.indexOf(q) < 0) keys.push(q); });
  });
  return keys;
}
/** The booker a typed name clearly means, or null. Tried in order: exact ("Daniel Thompson", "MSA", "Amin"), inside what they
 *  typed ("Sophie from Skye Promotions"), surname with a short first name ("Sam Adedayo"), first name ("Daniel"; "Amin Musa" → Amin),
 *  typo ("Linas Rakaukas"). Two bookers fit = nobody:
 *  Jess / Rubal get the "No booker" alert and pick. */
/** CONFIG.HANDOVER on this day, once the leaver is switched off or deleted: [{ was (their record, if kept), names, to }]. */
function handovers(day) {
  return (CONFIG.HANDOVER || []).filter(x => day && day <= x.until && !(x.since && day < x.since)).map(x => {
    const was = usersAll().filter(u => normName(u.name) === normName(x.from))[0];
    const to = usersAll().filter(u => truthy(u.active) && namedAs(u, x.to))[0];
    return { was: was, to: to, names: [x.from].concat(x.also || [], was ? aliasesOf(was) : []) };
  }).filter(x => x.to && !(x.was && truthy(x.was.active)));
}
/** A CONFIG entry is this person: their email, or (no @) their name, for someone on a shared mailbox (11 Nov: HANDOVER's `to` only
 *  took an email, so "flip it to Christie's name" would have sent a leaver's alerts to nobody, without a word). */
function namedAs(u, entry) { const e = String(entry || ''); return !!e && (e.indexOf('@') >= 0 ? normEmail(e) === normEmail(u.email) : normName(e) === normName(u.name)); }
/** Where someone's name is written into the app's settings (CONFIG, by name): renaming them in Team would quietly take them off it. */
function namedInSettings(name) {
  const n = normName(name), is = l => (l || []).some(e => String(e).indexOf('@') < 0 && normName(e) === n), out = [];
  if (is(CONFIG.BADGE_TEAM)) out.push('badges');
  if (is(CONFIG.RECRUIT_TEAM)) out.push('the recruitment team');
  if (is(CONFIG.BOOK_TEAM) || is(CONFIG.BOOK_VIEW)) out.push('Book Appts');
  if (is(CONFIG.WEB.CALLERS.concat(CONFIG.WEB.STALLED_ALSO))) out.push('the website applicants\' alerts');
  if (is([CONFIG.HYRRE.MANAGER])) out.push('Megan\'s bookings');
  if (is(CONFIG.OFFICE_BOOKERS)) out.push('Office bookings');
  if (is((CONFIG.HANDOVER || []).map(h => h.to))) out.push('a leaver\'s alerts');
  if (is((CONFIG.BOOK_CREDIT || []).map(x => x.to).concat((CONFIG.BOOK_CREDIT || []).map(x => x.by)))) out.push('the Indeed bookings\' credit');
  if (is((CONFIG.BULLETIN_NOT_OFFICE || []).map(x => x.name))) out.push('the bulletins');
  if (is((CONFIG.CREDIT_TO || []).map(x => x.from).concat((CONFIG.CREDIT_TO || []).map(x => x.to)))) out.push('the office\'s credit');
  return out;
}
/** Someone whose alerts reach a person: switched on with an email, or switched off with someone taking theirs. */
function alertable(b) { return truthy(b.active) ? !!b.email : successorsOf(b).length > 0; }
/** An alert's title about someone switched off goes to whoever took over, so it says whose: "… (Fiza's)". */
function whose(b, title) { return truthy(b.active) ? title : title + ' (' + b.name.split(' ')[0] + '\'s)'; }
/** Who takes someone's alerts once they're switched off: whoever took over from them (CONFIG.HANDOVER, any date), else nobody. */
function successorOf(u) { return successorsOf(u)[0] || null; }
/** Everyone who takes someone's alerts: Megan Hyrre's go to CONFIG.HYRRE.ALERTS_TO (Rubal, Jess) and whoever has the office phone (Renzy since 3 Dec);
 *  anyone else's to who took over. */
function successorsOf(u) {
  const by = who => usersAll().filter(v => truthy(v.active) && who.some(e => namedAs(v, e)));
  if (isHyrreBooker(u)) {
    const l = by(CONFIG.HYRRE.ALERTS_TO || []);
    usersAll().filter(v => truthy(v.active) && isHyrreManager(v) && !l.some(w => w.id === v.id)).forEach(v => l.push(v));
    return l;
  }
  const x = (CONFIG.HANDOVER || []).filter(h => normName(h.from) === normName(u.name))[0];
  return x ? by([x.to]).slice(0, 1) : [];
}
/** Once (Angad, 27 Oct): PR #140 moved Fiza's candidates still in play to Angad by changing who booked them, which put her
 *  past appointments under his name (w/e 25 Oct showed Angad with appointments he never had). Each one goes back to her,
 *  company too: who booked an appointment never changes after the fact. Their alerts reach Angad through successorOf. */
function undoHandoverOpen() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('HANDOVER_OPEN_UNDONE')) return;
  withLock(() => {
    if (p.getProperty('HANDOVER_OPEN_UNDONE')) return;
    let n = 0;
    readTable('Log').filter(l => l.action === 'reassign' && / left; still in play\)$/.test(l.detail)).forEach(l => {
      const m = /^(.+) → (.+) \(\S+ left; still in play\)$/.exec(l.detail), r = rowOfId('Candidates', l.candidate_id);
      const was = m && usersAll().filter(u => u.name === m[1])[0], to = m && usersAll().filter(u => u.name === m[2])[0];
      if (!was || !to || !r) return;
      const c = readRow('Candidates', r);
      if (c.booker_id !== to.id) return;  // changed again since then: leave it
      c.booker_id = was.id; c.booker_name = was.name; c.company = was.company;
      writeRow('Candidates', c); n++;
      log(null, 'reassign', c.id, to.name + ' → ' + was.name + ' (put back: who booked an appointment never changes)');
    });
    p.setProperty('HANDOVER_OPEN_UNDONE', nowStr() + ' · ' + n);
  });
}
/** Once (Angad, 28 Oct): until then the HF / FR switch on Day 1 didn't move the company someone's messages and welcome email
 *  come from (Ellexie Hodson, booked by a LINK booker and moved to JUSS, still showed Link Marketing). Everyone placed whose
 *  welcome email hasn't gone yet now follows their placement. */
function brandFollowsPlacement() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('BRAND_FOLLOWS_PLACEMENT')) return;
  withLock(() => {
    if (p.getProperty('BRAND_FOLLOWS_PLACEMENT')) return;
    let n = 0;
    readTable('Candidates').forEach(c => {
      const k = campBrand(c.campaign);
      if (!k || c.onboard_email_at || brandCo(c) === k) return;
      c.brand = k; writeRow('Candidates', c); n++;
      log({ name: 'App' }, 'brand', c.id, k + ' (follows their ' + c.campaign + ' placement)');
    });
    p.setProperty('BRAND_FOLLOWS_PLACEMENT', nowStr() + ' · ' + n);
  });
}
/** Once (Angad, 29 Oct): until then one tap on LINK / JUSS by the recruitment team saved the company someone joins, for every
 *  message after (Jess sent Aatif's thank-you as LINK; Nathan, his booker, is JUSS, so his page said "Joining LINK"). Everyone
 *  still to come whose company came from a tap goes back to the right one: their booking's if they came from Book Appts (Payam
 *  Safie, Rubal's JUSS booking, still said LINK after the first pass), else their booker's. Not if placed, the welcome email has
 *  gone, or their Day 1 is past: past Day 1s read as they happened. (v2: the first pass, 29 Oct 15:25, skipped bookings.) */
function brandTapUndone() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('BRAND_TAP_UNDONE_2')) return;
  withLock(() => {
    if (p.getProperty('BRAND_TAP_UNDONE_2')) return;
    const today = todayStr(), bookings = {};
    readTable('Bookings').forEach(b => { bookings[b.id] = b; });
    let n = 0;
    readTable('Candidates').forEach(c => {
      if (!c.brand || !c.company || campBrand(c.campaign) || c.onboard_email_at) return;
      if (c.academy_date && String(c.academy_date) < today) return;
      const bk = c.booking_id ? bookings[c.booking_id] : null, booked = !!bk && (bk.company === 'LINK' || bk.company === 'JUSS');
      const want = booked ? bk.company : c.company;
      if (c.brand === want) return;
      const was = c.brand; c.brand = want === c.company && !booked ? '' : want; writeRow('Candidates', c); n++;
      log({ name: 'App' }, 'brand', c.id, was + ' → ' + want + ' (their ' + (booked ? 'booking' : 'booker') + '\'s: a tap on ' + was + ' was for that message only)');
    });
    p.setProperty('BRAND_TAP_UNDONE_2', nowStr() + ' · ' + n);
  });
}
/** Once (Angad, 28 Oct): bookers moved company in Team before their candidates followed them (Mamadou Bamba, LINK → JUSS).
 *  This week's catch up, as bookerMovedCompany would have done. */
function companyFollowsBooker() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('COMPANY_FOLLOWS_BOOKER')) return;
  withLock(() => {
    if (p.getProperty('COMPANY_FOLLOWS_BOOKER')) return;
    const since = weekMonday(todayStr()), moved = {};
    readTable('Candidates').forEach(c => {
      const b = c.booker_id && c.attended_date >= since && userById(c.booker_id);
      if (b && (b.company === 'LINK' || b.company === 'JUSS') && c.company !== b.company) moved[b.id] = b;
    });
    const n = Object.keys(moved).reduce((t, k) => t + bookerMovedCompany(moved[k]), 0);
    p.setProperty('COMPANY_FOLLOWS_BOOKER', nowStr() + ' · ' + n);
  });
}
/** Who gets the credit for a booker picked or found: themselves, or (switched off) whoever took over from them, else nobody. */
function liveBooker(b, day) {
  if (!b || truthy(b.active) || isHyrreBooker(b)) return b || null;  // Megan never logs in, but her bookings stay hers
  const h = handovers(day).filter(x => x.was && x.was.id === b.id)[0];
  return h ? h.to : null;
}
/** day: a check-in's day, so the names of anyone who left (CONFIG.HANDOVER) credit who took over from them. */
function matchBooker(typed, day) {
  const t = normName(typed); if (!t) return null;
  const tt = t.split(' '), w = k => k.split(' ');
  const people = usersAll().filter(u => truthy(u.active) && has(u, 'booker')).map(u => ({ u: u, keys: bookerKeys(u) }))
    .concat(handovers(day).map(x => ({ u: x.to, keys: bookerKeys({ name: x.names[0], aliases: x.names.slice(1).join(' | ') }) })));
  // Their surname, with their first name shortened ("Sam Adedayo" = Samuel Adedayo, "Mo Aden" = Mohamed Aden), before a first name
  // alone: on 14 Dec 2026 "Sam - Zohra Marketing" (one of Monish's other names) took "Sam Adedayo" through the first-name rule.
  const nick = (a, b) => a !== b && Math.min(a.length, b.length) >= 2 && (a.indexOf(b) === 0 || b.indexOf(a) === 0);
  const rules = [
    k => k === t,
    k => w(k).length >= 2 && w(k).every(x => tt.indexOf(x) >= 0),
    k => w(k).length >= 2 && w(k).length === tt.length && w(k)[w(k).length - 1] === tt[tt.length - 1] && nick(w(k)[0], tt[0]),
    k => w(k)[0] === tt[0] && (tt.length === 1 || w(k).length === 1),
    k => Math.min(k.length, t.length) >= 6 && editDistance(k, t) <= 2,
  ];
  for (let i = 0; i < rules.length; i++) {
    const hit = people.filter(p => p.keys.some(rules[i])).map(p => p.u).filter((u, j, a) => a.indexOf(u) === j);
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) return null;
  }
  return null;
}
/** Tidy the other names an admin typed; refuse one that already credits someone else (one name = one booker). */
function checkAliases(list, rec, name, all) {
  const raw = Array.isArray(list) ? list.join('\n') : String(list || '');
  // An email address isn't a name (other names are shown on the public check-in page): dropped when the person is next saved
  const out = aliasesOf({ aliases: raw }).filter(a => normName(a) !== normName(name) && a.indexOf('@') < 0 && a.replace(/\D/g, '').length < 7);  // nor a phone number
  if (out.length > 30) throw new Error('That\'s a lot of other names: 30 at most.');
  out.forEach(a => {
    const k = normName(a);
    all.filter(o => o.id !== rec.id && truthy(o.active)).forEach(o => {
      if (normName(o.name) === k) throw new Error('"' + a + '" is ' + o.name + ' on the team. One name can only credit one booker.');
      if (aliasesOf(o).some(x => normName(x) === k)) throw new Error('"' + a + '" is already one of ' + o.name + '\'s other names. One name can only credit one booker.');
    });
  });
  return out.join(' | ');
}
/** Someone already on the team with nearly the same name: a typo ("Ali Abass" / "Ali Abbas") or the same name
 *  inside a longer one ("Ali Abbas" / "Ramis - Ali Abbas"). Exact matches are caught before this. */
function similarUser(name, all) {
  const a = normName(name), at = a.split(' ');
  const al = all.filter(o => aliasesOf(o).some(x => normName(x) === a))[0];
  if (al) return { u: al, via: aliasesOf(al).filter(x => normName(x) === a)[0] };
  const near = all.filter(o => {
    const b = normName(o.name), bt = b.split(' ');
    if (!b || a === b) return false;
    const short = at.length <= bt.length ? at : bt, long = short === at ? bt : at;
    if (short.length >= 2 && short.every(t => long.indexOf(t) >= 0)) return true;
    return Math.min(a.length, b.length) >= 6 && editDistance(a, b) <= 2;
  })[0];
  return near ? { u: near, via: '' } : null;
}
function editDistance(a, b) {
  let prev = []; for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
/** Check-ins from the last 14 days with no booker, where the candidate typed this person's name (full name, or first name
 *  when nobody else on the team shares it): credit them to this booker. Returns how many were linked. */
function linkTypedBookings(b, u) {
  const since = addDays(todayStr(), -14), memo = {};
  const match = c => {
    if (c.booker_id || c.attended_date < since || !normName(c.booker_typed)) return false;
    const k = normName(c.booker_typed);
    if (!(k in memo)) { const m = matchBooker(c.booker_typed); memo[k] = m ? m.id : ''; }
    return memo[k] === b.id;
  };
  if (!readTable('Candidates').some(match)) return 0;
  const n = withLock(() => {
    delete MEMO.Candidates;  // fresh, now the lock is held
    const rows = readTable('Candidates').filter(match);
    rows.forEach(c => { const to = creditTo(b, c.attended_date); c.booker_id = to.id; c.booker_name = to.name; c.company = b.company; writeRow('Candidates', c); });
    return rows.length;
  });
  if (n) log(u, 'link_bookings', '', n + ' check-in' + (n > 1 ? 's' : '') + ' typed their name or other names → ' + b.name);
  return n;
}

/** Someone switched off or deleted: their logins end (the Sessions rows go), so a phone of theirs can't come back to life if the
 *  record is ever switched on again or reused (23 Dec 2026). Call with the lock held. */
function endSessions(userId) {
  try {
    delete MEMO.Sessions;
    const cache = CacheService.getScriptCache();
    readTable('Sessions').filter(r => r.user_id === userId).forEach(r => cache.remove('s_' + r.token));  // the cache is keyed by the same hash
    deleteWhere('Sessions', r => r.user_id === userId);
  } catch (e) { console.error(e); }
}
/** Delete a user outright. If they still own candidates, switch them off instead (keeps pay history intact). */
function deleteUser(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  if (req.id === u.id) throw new Error("You can't delete yourself.");
  if (isHyrreBooker({ id: req.id })) throw new Error('Megan Hyrre comes with the Hyrre link: she can\'t be deleted.');
  return withLock(() => {
    delete MEMO.Users;
    const rec = readTable('Users').filter(o => o.id === req.id)[0];
    if (!rec) throw new Error('User not found');
    const owns = readTable('Candidates').some(c => c.booker_id === rec.id);
    endSessions(rec.id);
    if (owns) {
      rec.active = ''; writeRow('Users', rec); usersChanged();
      log(u, 'user_deactivate', '', rec.name + ' (has candidates)');
      return { deleted: false, deactivated: true };
    }
    sheet('Users').deleteRow(rec._row);
    usersChanged();
    log(u, 'user_delete', '', rec.name);
    return { deleted: true };
  });
}

const PUBLIC_ACTIONS = {
  publicConfig: publicConfig, checkin: checkin, candidateStatus: candidateStatus,
  resumeByMobile: resumeByMobile, submitEval: submitEval, myEval: myEval, requestCode: requestCode, verifyCode: verifyCode,
  hubLogin: hubLogin, loginInfo: loginInfo, bookingByMobile: bookingByMobile, bookingInfo: bookingInfo, confirmBooking: confirmBooking,
  welcomeInfo: welcomeInfo, confirmAcademy: confirmAcademy,
  hyrreTicket: hyrreTicket, hyrreImport: hyrreImport,  // the 08:45 / 15:45 pull from Hyrre: key → one-time ticket → Slough's appointments
};
const STAFF_ACTIONS = {
  me: me, bundle: bundle, listDay: listDay, listWeek: listWeek, search: search, getCandidate: getCandidate,
  saveNotes: saveNotes, markInRoom: markInRoom, saveOutcome: saveOutcome,
  adminDecision: adminDecision, adminUndo: adminUndo, setPayExcluded: setPayExcluded, fixEligibility: fixEligibility, fixConviction: fixConviction, reassignBooker: reassignBooker,
  markSent: markSent, payReport: payReport, listUsers: listUsers, saveUser: saveUser, deleteUser: deleteUser,
  alertsCheck: alertsCheck, testAlert: testAlert, sendSetupEmails: sendSetupEmails, adminCode: adminCode, alertState: alertState, alertReach: alertReach, outboxStuck: outboxStuck,
  chaseOutcomes: chaseOutcomes, chaseList: chaseList, academyList: academyList, markDay1: markDay1, markConfirmed: markConfirmed,
  onboardStep: onboardStep, onboardPreview: onboardPreview, onboardSend: onboardSend, setBrand: setBrand,
  saveBooking: saveBooking, bookingAction: bookingAction, bookingList: bookingList, applicantAction: applicantAction,
  setCampaign: setCampaign, fixName: fixName, fixContact: fixContact, day1Photo: day1Photo,
  availWeek: availWeek, saveAvail: saveAvail, addStarter: addStarter, removeStarter: removeStarter, restoreStarter: restoreStarter, gradeStarter: gradeStarter, saveStarterPhoto: saveStarterPhoto, availPhotos: availPhotos, starterPhoto: starterPhoto,
  setBellSheets: setBellSheets,
  badgeList: badgeList, saveBadge: saveBadge, badgesPrinted: badgesPrinted, badgeArt: badgeArt, saveBadgeArt: saveBadgeArt,
};

// ───────────────────────── NEW STARTERS' AVAILABILITY (Angad, 27 Oct) ─────────────────────────
// Week 1 and Week 2 for everyone who started, as on the old "NS Availability" sheet: driver, Monday to Sunday in or out, notes
// and a photo. Filled in at the one-to-one on Day 1 by Angad, Satpal or whoever they tick in Team; everyone else can see it,
// phone numbers included (like the sheet). The coach is whoever booked them. Every week is kept, for good.
const AV_BLANK = '-------';
// Who fills it in: admins, presenters (Angad, 27 Oct: "whoever is the presenter… the ability to edit the availability") and anyone ticked Availability
function canAvail(u) { return has(u, 'availability') || has(u, 'presenter'); }
/** A starter's coach: whoever booked them; if they've left, whoever took over from them (Fiza → Angad). */
function coachOf(b) { return b && !truthy(b.active) ? successorOf(b) || b : b || null; }
function availFilled(r) { return !!(r.driver || /[IO]/.test(String(r.w1) + String(r.w2)) || r.notes || truthy(r.has_photo)); }
/** A week's starters (their Day 1 that week): everyone ticked Arrived gets a row the first time it's needed, plus anyone added
 *  by hand. Someone no longer ticked Arrived drops off while nothing has been filled in for them. */
function availRows(we) {
  const mon = addDays(we, -6), cands = readTable('Candidates'), byId = {};
  cands.forEach(c => { byId[c.id] = c; });
  const arrived = cands.filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected' && c.day1_status === 'arrived' && c.academy_date >= mon && c.academy_date <= we);
  let rows = readTable('Availability').filter(r => r.week_ending === we);
  if (arrived.some(c => !rows.some(r => r.candidate_id === c.id))) {
    withLock(() => {
      delete MEMO.Availability;  // read again now: another request may have added them since
      const have = readTable('Availability').filter(r => r.week_ending === we);
      arrived.filter(c => !have.some(r => r.candidate_id === c.id)).forEach(c => {
        const coach = coachOf(userById(c.booker_id));
        appendRow('Availability', { id: uid(), created_at: nowStr(), week_ending: we, candidate_id: c.id, day1_date: c.academy_date, full_name: c.full_name, mobile: c.mobile,
          company: c.company === 'JUSS' ? 'JUSS' : 'LINK', campaign: campaignOf(c), coach_id: coach ? coach.id : '', coach_name: coach ? coach.name : c.booker_name, driver: '', w1: AV_BLANK, w2: AV_BLANK, notes: '' });
      });
    });
    rows = readTable('Availability').filter(r => r.week_ending === we);
  }
  const still = c => c.day1_status === 'arrived' && !c.day1_left_at;  // didn't continue after Day 1: off the list (unless filled in)
  // Removed by an editor (Angad, 27 Oct): off the list, the poster, the PDF and the alerts. The row stays (so Day 1 doesn't add
  // them back) and can be put back.
  return rows.filter(r => !r.removed_at).filter(r => !r.candidate_id || !byId[r.candidate_id] || still(byId[r.candidate_id]) || availFilled(r)).map(r => {
    const c = byId[r.candidate_id];
    return { id: r.id, week_ending: r.week_ending, candidate_id: r.candidate_id, day1_date: r.day1_date, full_name: r.full_name, mobile: r.mobile,
      company: r.company, campaign: c ? campaignOf(c) : r.campaign || (r.company === 'JUSS' ? 'HF' : 'FR'), coach_id: r.coach_id, coach_name: r.coach_name, driver: r.driver, w1: r.w1 || AV_BLANK, w2: r.w2 || AV_BLANK, notes: r.notes,
      office: r.coach_id === 'office' || isOffice(r.coach_name, r.coach_id),  // "OFFICE" on the poster, else "HASINI - PR"
      grade: r.grade === 'A' ? 'A' : '',  // A = one of the best new starts (Angad, 27 Oct): green, a tap
      has_photo: truthy(r.has_photo), photo_at: r.photo_at || '', photo_hd: truthy(r.photo_hd), updated_at: r.updated_at, updated_by: r.updated_by, manual: !r.candidate_id,
      said_days: c ? c.q6_days : '', no_longer: !!(c && !still(c)), left: !!(c && c.day1_left_at),
      campaign_set: c ? CAMPAIGNS.indexOf(c.campaign) >= 0 : true };  // tapped on Day 1 (or picked when added by hand), not just their company's default
  });
}
function availWeek(req, u) {
  const we = weekEnding(/^\d{4}-\d\d-\d\d$/.test(req.weekEnding || '') ? req.weekEnding : todayStr());
  const edit = canAvail(u);
  // Bookers see the names, coaches, Week 1 / Week 2 days and the green A on screen, and the details (number, notes) in the PDF
  // (Angad, 27 Oct: "whatever I see on my account is what the booker should be able to see")
  return { weekEnding: we, today: todayStr(), canEdit: edit, rows: availRows(we).map(r => (edit ? r : Object.assign(r, { said_days: '' }))), bell: isAdmin(u) ? bellStatus(we) : null,
    removed: edit ? readTable('Availability').filter(r => r.week_ending === we && r.removed_at).map(r => ({ id: r.id, full_name: r.full_name, removed_by: r.removed_by })) : [],
    coaches: edit ? usersAll().filter(x => truthy(x.active) && has(x, 'booker')).map(x => ({ id: x.id, name: x.name, company: x.company })).sort((a, b) => a.name.localeCompare(b.name)) : [] };
}
function availRecord(id) {
  const r = rowOfId('Availability', id);
  if (!r) throw new Error('That starter isn\'t on the list any more. Pull down to refresh.');
  return readRow('Availability', r);
}
const AV_DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function availDaysText(w) { const d = AV_DAY.filter((x, i) => w[i] === 'I'); return d.length ? d.join(' ') : 'none'; }
function saveAvail(req, u) {
  if (!canAvail(u)) throw new Error('Only Angad, Satpal and the people they pick (presenters, Team → Availability) can fill this in.');
  const ok = w => /^[IO-]{7}$/.test(String(w || ''));
  if (!ok(req.w1) || !ok(req.w2)) throw new Error('Tap in or out for each day.');
  if (['Yes', 'No', ''].indexOf(req.driver || '') < 0) throw new Error('Driver: yes or no.');
  // 'office' = booked from the office, no field coach: "OFFICE" on the poster (Angad's Canva pages)
  const coach = req.coach_id === 'office' ? { id: 'office', name: 'Office' } : req.coach_id ? userById(req.coach_id) : null;
  if (req.coach_id && !coach) throw new Error('Coach not found');
  const res = withLock(() => {
    const r = availRecord(req.id), was = { w1: r.w1 || AV_BLANK, w2: r.w2 || AV_BLANK };
    r.w1 = req.w1; r.w2 = req.w2; r.driver = req.driver || ''; r.notes = String(req.notes || '').trim().slice(0, 500);
    if (coach) { r.coach_id = coach.id; r.coach_name = coach.name; }
    r.updated_at = nowStr(); r.updated_by = u.name;
    writeRow('Availability', r);
    return { r: r, was: was };
  });
  const r = res.r, filledBefore = /[IO]/.test(res.was.w1 + res.was.w2), changed = res.was.w1 !== r.w1 || res.was.w2 !== r.w2;
  log(u, 'availability', r.candidate_id, r.full_name + ': W1 ' + r.w1 + ' · W2 ' + r.w2 + (r.driver ? ' · driver ' + r.driver : ''));
  // Days changed after the one-to-one: their coach hears (not on the first fill, not when the coach made the change)
  const ch = userById(r.coach_id);
  if (filledBefore && changed && ch && ch.id !== u.id) notify([ch], whose(ch, '🗓️ ' + r.full_name.split(' ')[0] + '\'s days changed'),
    'Week 1: ' + availDaysText(r.w1) + '\nWeek 2: ' + availDaysText(r.w2) + '\nChanged by ' + u.name.split(' ')[0] + '.', 'avail');
  return availRows(r.week_ending).filter(x => x.id === r.id)[0] || null;
}
/** Someone who started without coming through the app (a referral, another office): added by hand to a week. */
function addStarter(req, u) {
  if (!canAvail(u)) throw new Error('Only Angad, Satpal and the people they pick (presenters, Team → Availability) can add starters.');
  const name = cleanName(req.full_name), mobile = normMobile(req.mobile);
  if (name.split(' ').length < 2) throw new Error('First and last name, please.');
  if (req.mobile && !mobile) throw new Error('That mobile doesn\'t look right (07…).');
  if (['LINK', 'JUSS'].indexOf(req.company) < 0 || (req.campaign === 'TMM' && req.company !== 'JUSS')) throw new Error('HelloFresh, Fundraising or Modern Milkman?');
  const we = weekEnding(/^\d{4}-\d\d-\d\d$/.test(req.weekEnding || '') ? req.weekEnding : todayStr()), coach = req.coach_id ? userById(req.coach_id) : null;
  const day1 = /^\d{4}-\d\d-\d\d$/.test(req.day1_date || '') && weekEnding(req.day1_date) === we ? req.day1_date : addDays(we, -6);
  const r = withLock(() => {
    // Already on this week's list (a second tap, or the same request sent twice after a slow answer): never the same starter twice
    delete MEMO.Availability;
    if (readTable('Availability').some(a => a.week_ending === we && !a.removed_at && normName(a.full_name) === normName(name)))
      throw new Error(name + ' is already on this week\'s list.');
    return appendRow('Availability', { id: uid(), created_at: nowStr(), week_ending: we, candidate_id: '', day1_date: day1, full_name: name, mobile: mobile,
    company: req.company, campaign: req.campaign === 'TMM' ? 'TMM' : req.company === 'JUSS' ? 'HF' : 'FR', coach_id: coach ? coach.id : '', coach_name: coach ? coach.name : '', driver: '', w1: AV_BLANK, w2: AV_BLANK, notes: '', updated_at: nowStr(), updated_by: u.name });
  });
  log(u, 'availability_add', '', name + ' (w/e ' + we + ')');
  return availRows(we).filter(x => x.id === r.id)[0];
}
/** Take anyone off availability (Angad, 27 Oct: "add option to delete someone"). Kept, so they can be put back. */
function removeStarter(req, u) {
  if (!canAvail(u)) throw new Error('Not allowed');
  const r = withLock(() => { const a = availRecord(req.id); a.removed_at = nowStr(); a.removed_by = u.name; writeRow('Availability', a); return a; });
  log(u, 'availability_remove', r.candidate_id || '', r.full_name);
  return { ok: true, id: r.id, full_name: r.full_name };
}
/** A = one of the best new starts (Angad, 27 Oct: "that's my best new start, so I can just tap on that"). One tap on, one off. */
function gradeStarter(req, u) {
  if (!isAdmin(u)) throw new Error('Only admins mark an A.');  // his best new starts: Angad, Satpal, Jess, Rubal; everyone sees them
  if (['A', ''].indexOf(req.grade || '') < 0) throw new Error('A, or nothing.');
  const r = withLock(() => { const a = availRecord(req.id); a.grade = req.grade || ''; a.grade_by = u.name; a.grade_at = nowStr(); writeRow('Availability', a); return a; });
  log(u, 'availability_grade', r.candidate_id || '', r.full_name + ': ' + (r.grade || 'not A'));
  return { ok: true, id: r.id, grade: r.grade };
}
function restoreStarter(req, u) {
  if (!canAvail(u)) throw new Error('Not allowed');
  const r = withLock(() => { const a = availRecord(req.id); a.removed_at = ''; a.removed_by = ''; a.updated_at = nowStr(); a.updated_by = u.name; writeRow('Availability', a); return a; });
  log(u, 'availability_restore', r.candidate_id || '', r.full_name);
  return availRows(r.week_ending).filter(x => x.id === r.id)[0] || null;
}
// ───── Badges (Angad, 10 Nov 2026: "the team uses Canva right now. I don't want that to happen") ─────
// Each new starter's ID badge, printed on A4 from Day 1 → 🪪 Badges: NDCS for Fundraising (FR: Link Marketing through Acwyre)
// and HelloFresh (HF, front and back). The numbers come from the client separately and are typed in there by an admin. The
// artwork (the team's own badge with the photo, name and numbers left blank, cut from their Canva files) goes in once from a
// file and lives in the app's settings, admins only: never in this repo, which is public (it carries a signature and logos).
const BADGE_WEEKS = 6, BADGE_WEEKS_MAX = 26;  // Day 1 weeks on the list (the client's numbers can take a few weeks); 6 months for a reprint
/** The badge team (CONFIG.BADGE_TEAM: Jess, Rubal, Renzy), switched on: nobody else, admins included. */
function canBadge(u) { return !!u && truthy(u.active) && CONFIG.BADGE_TEAM.some(n => normName(n) === normName(u.name)); }
function badgeTeamOnly() { const f = CONFIG.BADGE_TEAM.map(n => n.split(' ')[0]); return 'Only ' + f.slice(0, -1).join(', ') + (f.length > 1 ? ' and ' : '') + f[f.length - 1] + ' make badges.'; }
const BADGE_ART = { ndcs: 'BADGE_ART_NDCS', hf: 'BADGE_ART_HF', hfBack: 'BADGE_ART_HF_BACK', tmm: 'BADGE_ART_TMM' };
function badgeArtInfo() {
  const p = PropertiesService.getScriptProperties(), out = {};
  Object.keys(BADGE_ART).forEach(k => { out[k] = !!p.getProperty(BADGE_ART[k]); });
  out.at = p.getProperty('BADGE_ART_AT') || '';
  return out;
}
/** Their badge lines: one for NDCS (the ID number) and the Modern Milkman (MMC…), three for HelloFresh, upper case, one a line.
 *  Each keeps its place (11 Nov): HelloFresh's R… and GD2D… typed before the JU… stay in boxes 2 and 3, the first left empty. */
function badgeLines(v) {
  const l = String(v || '').split(/[\n,;]/).map(x => x.trim().toUpperCase().replace(/\s+/g, ''));
  while (l.length && !l[l.length - 1]) l.pop();
  return l;
}
/** A starter's badge row. Their numbers were typed for one client's badge (badge_camp): placed somewhere else since, they show as
 *  not typed yet, and not printed (11 Nov: an NDCS ID never prints as a Modern Milkman number). Moved back, they're there again. */
function badgeRow(r, a) {
  const mine = !a.badge_camp || a.badge_camp === r.campaign;
  return { id: r.id, week_ending: r.week_ending, day1_date: r.day1_date, full_name: r.full_name, campaign: r.campaign, coach_name: r.coach_name, has_photo: r.has_photo,
    photo_at: a.photo_at || '',  // when their photo last changed: a phone prints from a fresh one
    photo_hd: truthy(a.photo_hd),  // kept full size too: the badge prints from that
    badge_no: mine ? a.badge_no || '' : '', badge_expiry: mine ? a.badge_expiry || '' : '', badge_at: a.badge_at || '', badge_by: a.badge_by || '',
    badge_printed_at: mine ? a.badge_printed_at || '' : '', badge_printed_by: mine ? a.badge_printed_by || '' : '' };
}
/** Everyone who started in the last BADGE_WEEKS Day 1 weeks and is still with us, newest first, with their badge numbers. */
function badgeList(req, u) {
  if (!canBadge(u)) throw new Error(badgeTeamOnly());
  const thisWe = weekEnding(todayStr()), rows = [], weeks = Math.min(BADGE_WEEKS_MAX, Math.max(BADGE_WEEKS, Math.round(Number(req.weeks) || 0)));
  for (let i = 0; i < weeks; i++) availRows(addDays(thisWe, -7 * i)).filter(r => !r.no_longer).forEach(r => rows.push(r));
  const raw = {}; readTable('Availability').forEach(a => { raw[a.id] = a; });
  return { today: todayStr(), weeks: weeks, rows: rows.map(r => badgeRow(r, raw[r.id] || {})), art: badgeArtInfo(), expiry: CONFIG.BADGE_EXPIRY };
}
function saveBadge(req, u) {
  if (!canBadge(u)) throw new Error(badgeTeamOnly());
  const typed = badgeLines(req.badge_no), exp = String(req.badge_expiry || '');
  if (typed.some(x => x && !/^[A-Z0-9][A-Z0-9\-\/]{0,19}$/.test(x))) throw new Error('Badge numbers: letters and numbers only.');
  if (exp && !/^\d{4}-\d\d-\d\d$/.test(exp)) throw new Error('Pick the expiry date.');
  const a0 = availRecord(req.id), cur = availRows(a0.week_ending).filter(x => x.id === a0.id)[0];
  const camp = cur ? cur.campaign : a0.campaign || (a0.company === 'JUSS' ? 'HF' : 'FR'), hf = camp === 'HF';  // where they're placed now
  const lines = hf ? typed : typed.filter(Boolean);  // HelloFresh's three keep their boxes; the others have one
  const r = withLock(() => {
    const a = availRecord(req.id);
    if (camp === 'FR' && lines.some(x => !/^\d{3,8}$/.test(x))) throw new Error('NDCS ID numbers are numbers only (like 27545).');  // an O for a 0 never gets printed
    if (lines.length > (hf ? 3 : 1)) throw new Error(hf ? 'HelloFresh badges have three numbers.' : camp === 'TMM' ? 'Modern Milkman badges have one number (MMC…).' : 'NDCS badges have one ID number.');
    const no = lines.join('\n'), ex = camp === 'FR' ? exp : '';
    // A number or expiry corrected after printing: not printed any more, so the right one is ticked for the next print (11 Nov)
    if (no !== String(a.badge_no || '') || ex !== String(a.badge_expiry || '') || (a.badge_camp && a.badge_camp !== camp)) { a.badge_printed_at = ''; a.badge_printed_by = ''; }
    a.badge_no = no; a.badge_expiry = ex; a.badge_camp = no ? camp : ''; a.badge_by = u.name; a.badge_at = nowStr();
    writeRow('Availability', a);
    return a;
  });
  log(u, 'badge', r.candidate_id || '', r.full_name + ': ' + (r.badge_no ? 'number saved' : 'number cleared'));  // not the number itself
  const row = availRows(r.week_ending).filter(x => x.id === r.id)[0] || r;
  return badgeRow(row, r);
}
/** The badges just printed (the PDF was shared or saved): ticked off, so next time only the new ones are picked. */
function badgesPrinted(req, u) {
  if (!canBadge(u)) throw new Error(badgeTeamOnly());
  const ids = (Array.isArray(req.ids) ? req.ids : []).map(String).slice(0, 200);
  if (!ids.length) return { ok: true, n: 0 };
  const done = withLock(() => readTable('Availability').filter(a => ids.indexOf(a.id) >= 0).map(a => { a.badge_printed_at = nowStr(); a.badge_printed_by = u.name; writeRow('Availability', a); return a; }));
  log(u, 'badges_printed', '', done.length + ' ' + ({ hf: 'HelloFresh', tmm: 'Modern Milkman' }[req.kind] || 'NDCS'));
  return { ok: true, n: done.length, at: nowStr(), by: u.name };
}
/** The badge artwork for the PDF (admins), as data: URLs. */
function badgeArt(req, u) {
  if (!canBadge(u)) throw new Error(badgeTeamOnly());
  const p = PropertiesService.getScriptProperties(), out = {};
  Object.keys(BADGE_ART).forEach(k => { out[k] = p.getProperty(BADGE_ART[k]) || ''; });
  return out;
}
/** Puts the artwork in from the file the team was sent: the badge from their Canva design, the photo, name and numbers blank. */
function saveBadgeArt(req, u) {
  if (!canBadge(u)) throw new Error(badgeTeamOnly());
  const p = PropertiesService.getScriptProperties(), put = [];
  Object.keys(BADGE_ART).forEach(k => {
    const v = String((req.art || {})[k] || '');
    if (!v) return;
    if (!/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 3000000) throw new Error('That isn\'t a badge artwork file.');
    p.setProperty(BADGE_ART[k], v); put.push(k);
  });
  if (!put.length) throw new Error('That isn\'t a badge artwork file.');
  p.setProperty('BADGE_ART_AT', nowStr() + ' · ' + u.name);
  log(u, 'badge_art', '', put.join(', '));
  return badgeArtInfo();
}

/** A starter's photo (Angad, 23 Nov 2026: "the pictures taken from the app are absolutely rubbish. This needs to be high res to
 *  the best of the capabilities… I never had an issue with Canva"). Until then the phone shrank every photo to 480 × 572 at up
 *  to 120k characters, a limit from the Google Sheet days, and lists showed a 168 px copy of that. Now each photo is kept twice:
 *  - `data`: the small copy (480 × 572) in the StarterPhotos tab, for lists. A tab is loaded whole on Vercel, so nothing big
 *    may live in one.
 *  - `hd`: the full-size original (up to PHOTO_HD_W wide, cut to head and shoulders), by itself under its own key (PHOTO_HD_<id>,
 *    like the badge artwork): fetched one at a time, only when it's needed (the poster, a badge print, looking at it, saving it),
 *    never loaded with a tab and never copied to the Sheet. Kept for PHOTO_HD_WEEKS (as long as a badge can be reprinted), then
 *    only the small copy stays (trimHdPhotos).
 *  A phone still on the old version sends only `data`: that works as before, and any full-size copy of the old photo goes. */
const PHOTO_MAX = 140000, PHOTO_HD_MAX = 1500000, PHOTO_HD_WEEKS = 26;
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/;
function photoHdKey(id) { return 'PHOTO_HD_' + id; }
/** The photo taken in the app: the small copy and, from a phone on this version, the full-size one; '' takes it off. */
function saveStarterPhoto(req, u) {
  if (!canAvail(u)) throw new Error('Not allowed');
  const data = String(req.data || ''), hd = data ? String(req.hd || '') : '';
  // the small copy: 480 × 572 head and shoulders (framePhoto), ~40–120k characters; the first ones (to 27 Oct) were 360 px squares
  if (data && (!PHOTO_RE.test(data) || data.length > PHOTO_MAX)) throw new Error('That photo didn\'t come through. Try again.');
  if (hd && (!PHOTO_RE.test(hd) || hd.length > PHOTO_HD_MAX)) throw new Error('That photo didn\'t come through. Try again.');
  let at = '';
  withLock(() => {
    const a = availRecord(req.id), pr = rowOfId('StarterPhotos', a.id), p = PropertiesService.getScriptProperties();
    if (!data) { if (pr) deleteWhere('StarterPhotos', x => x.id === a.id); }
    else if (pr) writeRow('StarterPhotos', { _row: pr, id: a.id, data: data, updated_at: nowStr() });
    else appendRow('StarterPhotos', { id: a.id, data: data, updated_at: nowStr() });
    if (hd) p.setProperty(photoHdKey(a.id), hd); else if (truthy(a.photo_hd)) p.deleteProperty(photoHdKey(a.id));
    a.photo_hd = hd ? 'TRUE' : '';
    a.has_photo = data ? 'TRUE' : ''; a.photo_at = at = nowStr() + ' ' + uid().slice(0, 4);  // changes with every photo, even two in one minute: a phone holding the old one fetches it again before a badge print
    a.updated_at = nowStr(); a.updated_by = u.name;
    writeRow('Availability', a);
  });
  return { ok: true, has_photo: !!data, photo_at: at, photo_hd: !!hd };
}
/** One starter's photo at full size, for the people who make the poster and the badges (availability editors, the badge team).
 *  `data` is '' when only the small copy exists (a photo from before 23 Nov, or one over PHOTO_HD_WEEKS old): the app shows that. */
function starterPhoto(req, u) {
  if (!canAvail(u) && !canBadge(u)) throw new Error('Not allowed');
  const a = availRecord(req.id);
  const hd = truthy(a.photo_hd) ? String(PropertiesService.getScriptProperties().getProperty(photoHdKey(a.id)) || '') : '';
  return { id: a.id, data: hd, hd: !!hd, photo_at: a.photo_at || '' };
}
/** Once a day: the full-size copy of a photo goes PHOTO_HD_WEEKS after their Day 1 week (26: as long as a badge can be reprinted).
 *  The small copy, their name, numbers and notes stay for good, as before (Angad, 27 Oct). */
function trimHdPhotos() {
  const today = todayStr();
  if (!claim('PHOTO_HD_TRIMMED', today)) return 0;
  const before = addDays(weekEnding(today), -7 * PHOTO_HD_WEEKS);
  return withLock(() => {
    const p = PropertiesService.getScriptProperties();
    delete MEMO.Availability;  // fresh, now the lock is held
    const old = readTable('Availability').filter(a => truthy(a.photo_hd) && a.week_ending && a.week_ending < before);
    old.forEach(a => { p.deleteProperty(photoHdKey(a.id)); a.photo_hd = ''; writeRow('Availability', a); });
    if (old.length) log({ name: 'App' }, 'photos_trimmed', '', old.length + ' full-size photo' + (old.length === 1 ? '' : 's') + ' over ' + PHOTO_HD_WEEKS + ' weeks old (the small copies stay)');
    return old.length;
  });
}
/** A week's photos in one go: { id: data URL }. Read by position, so all the other weeks' photos aren't loaded. */
function availPhotos(req, u) {
  const we = weekEnding(/^\d{4}-\d\d-\d\d$/.test(req.weekEnding || '') ? req.weekEnding : todayStr());
  const want = {}; readTable('Availability').filter(r => r.week_ending === we && truthy(r.has_photo)).forEach(r => { want[r.id] = 1; });
  const sh = sheet('StarterPhotos'), last = sh.getLastRow(), out = {};
  if (last < 2 || !Object.keys(want).length) return { photos: out };
  sh.getRange(2, 1, last - 1, 1).getValues().forEach((v, i) => { if (want[String(v[0])]) out[String(v[0])] = String(sh.getRange(i + 2, 2, 1, 1).getValues()[0][0]); });
  return { photos: out };
}
/** Day 1 (Angad, 27 Oct): Jess and Rubal take each starter's photo on the Day 1 list as they arrive; it goes on their availability. */
function day1Photo(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const c = getC(req.id);
  if (c.day1_status !== 'arrived') throw new Error('Tick them Arrived first.');
  const we = weekEnding(c.academy_date), row = availRows(we).filter(r => r.candidate_id === c.id)[0];
  if (!row) throw new Error(readTable('Availability').some(r => r.candidate_id === c.id && r.removed_at) ? 'They were taken off availability. Put them back there first.' : 'They aren\'t on availability yet. Pull down to refresh.');
  const saved = saveStarterPhoto({ id: row.id, data: req.data, hd: req.hd }, u);
  return { avail_id: row.id, weekEnding: we, has_photo: !!req.data, photo_at: saved.photo_at, photo_hd: saved.photo_hd };
}
/** The afternoon after Day 1 (AVAIL_REMIND_TIME, Angad 27 Oct: the one-to-one where they commit to their days is Tuesday around
 *  2-3pm), every day Monday to Saturday, for the week's starters who've had their Day 1 before today. Done = Week 1 days in.
 *  - Admins (Satpal, Rubal, Jess, Angad): every starter, done vs missing, daily until all done; then "✅ ready" once.
 *  - Each coach (whoever booked them): their own starters, done vs missing, daily until all theirs are done; then once. */
function maybeAvailReminder() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < (CONFIG.AVAIL_REMIND_TIME || '18:00') || hm > '20:59' || weekday(today) === 0) return;
  if (!claim('AVAIL_REMINDED', today)) return;  // claimed (and saved) before anything goes out
  const thisWe = weekEnding(today);
  availNag(thisWe, today, '');
  availNag(addDays(thisWe, -7), today, ' (last week)');  // a one-to-one missed: still chased the week after
}
function availNag(we, today, tag) {
  const p = PropertiesService.getScriptProperties();
  const rows = availRows(we).filter(r => r.day1_date < today && !r.no_longer);
  if (!rows.length) return;
  const done = r => /[IO]/.test(r.w1), line = r => r.full_name.split(' ')[0] + ': ' + (done(r) ? availDaysText(r.w1) : 'not filled in yet');
  const admins = usersAll().filter(x => truthy(x.active) && isAdmin(x)), blank = rows.filter(r => !done(r));
  // No "still to fill in" nag to the admins (Angad, 2 Nov: "not needed"): they hear once, when everyone's days are in
  if (!blank.length && claim('AVAIL_READY', we)) {
    const inOn = i => rows.filter(r => r.w1[i] === 'I'), days = AV_DAY.map((d, i) => d + ' ' + inOn(i).length).filter((x, i) => inOn(i).length);
    notify(admins, '✅ Availability ready' + tag + ': ' + plural(rows.length, 'new starter'), 'Week 1 in: ' + days.join(' · ') + ' · 🚗 ' + rows.filter(r => r.driver === 'Yes').length + ' drive' +
      '\nTap for the poster (WhatsApp) and the PDF.', 'avail');
  }
  // Coaches: their own new starters, done vs missing (admins have the whole list above)
  let ready = []; try { ready = JSON.parse(p.getProperty('AVAIL_COACH_READY_' + we) || '[]'); } catch (e) { ready = []; }
  const byCoach = {};
  rows.filter(r => r.coach_id).forEach(r => { (byCoach[r.coach_id] = byCoach[r.coach_id] || []).push(r); });
  const coaches = Object.keys(byCoach).map(id => ({ ch: userById(id), mine: byCoach[id] })).filter(x => x.ch && truthy(x.ch.active) && !isAdmin(x.ch));
  const nowReady = coaches.filter(x => !x.mine.some(r => !done(r)) && ready.indexOf(x.ch.id) < 0);
  // Their once-only "ready" is saved (and, on Vercel, committed by the lock) before it goes, like every other once-only alert
  if (nowReady.length) withLock(() => p.setProperty('AVAIL_COACH_READY_' + we, JSON.stringify(ready.concat(nowReady.map(x => x.ch.id)))));
  coaches.forEach(x => {
    const left = x.mine.filter(r => !done(r));
    if (left.length) notify([x.ch], '🗓️ Your new starters' + tag + ': ' + (x.mine.length - left.length) + ' of ' + x.mine.length + ' done', x.mine.map(line).join('\n'), 'avail');
    else if (nowReady.indexOf(x) >= 0) notify([x.ch], '✅ Your new starters\' days' + tag, x.mine.map(line).join('\n'), 'avail');
  });
}

// ───────────────────────── BELL SHEETS (Angad, 27 Oct) ─────────────────────────
// Once their availability is in, the week's new starters go into the NEW STARTS section at the bottom of that week's tab on the
// bell sheet: FR on the LINK FR bell sheet, HF on the JUSS HF one ("NEW STARTS - SLOUGH"). NAME and COACH in capitals, as on
// the New Starts List; OFFICE when there's no coach (booked by an admin, by Fiza, or coach 🏢 Office). Office first, then each
// coach's together. From AVAIL_REMIND_TIME the day after their Day 1, anyone with Week 1 days in who isn't on yet: Vercel's
// 5-minute timer asks bellDue, Google writes them (relayBell) and bellDone keeps who went on and tells the admins. The sheets'
// links are an admin setting on availability (BELL_SHEETS), never in this public file: anyone with a bell sheet's link can open it.
const BELL = { FR: { section: 'NEW STARTS', name: 'FR bell sheet' }, HF: { section: 'NEW STARTS - SLOUGH', name: 'HF bell sheet' },
  TMM: { section: 'NEW STARTS', name: 'TMM bell sheet' } };  // The Modern Milkman's ("🥛JMO TMM 🥛 BELL SHEET", Angad 17 Dec): the same layout
function bellProp(k, dflt) { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(k) || 'null') || dflt; } catch (e) { return dflt; } }
function bellTab(we) { return 'WE ' + we.slice(8, 10) + '.' + we.slice(5, 7) + '.' + we.slice(2, 4); }
/** Their row: NAME, COACH (first name), in capitals; OFFICE when there's no coach. */
function bellRow(r) {
  const coach = !r.office && String(r.coach_name || '').trim() ? String(r.coach_name).trim().split(/\s+/)[0] : '';
  return { id: r.id, name: String(r.full_name || '').trim().replace(/\s+/g, ' ').toUpperCase(), coach: (coach || 'Office').toUpperCase(), office: !coach };
}
/** Who's due on the bell sheets now (null = nobody, or no links yet). */
function bellDue() {
  const ids = bellProp('BELL_SHEETS', {});
  if (!Object.keys(BELL).some(k => ids[k])) return null;
  const now = nowStr(), stamp = now.slice(0, 10) + ' ' + now.slice(11, 16), at = CONFIG.AVAIL_REMIND_TIME || '18:00', thisWe = weekEnding(now.slice(0, 10));
  let out = null;
  // This week's cohort, then last week's: a Week 1 filled in the week after still goes on that week's tab
  for (const we of [thisWe, addDays(thisWe, -7)]) {
    if (stamp < addDays(we, -5) + ' ' + at) continue;  // the first of them is due at 18:00 on the Tuesday
    let sent = bellProp('BELL_SENT_' + we, {});
    // On a sheet, then placed where there's no bell sheet (no link for that campaign's): they go on neither, and the admins clear the old row
    const off = availRows(we).filter(r => !(BELL[r.campaign] && ids[r.campaign]) && BELL[sent[r.id]] && sent[r.id] !== r.campaign);
    if (off.length) sent = bellMovedOff(we, off);
    const ready = r => !r.no_longer && /[IO]/.test(r.w1) && stamp >= addDays(r.day1_date, 1) + ' ' + at;
    // Their campaign not tapped yet (BELL_TAP_FROM): held back, and the admins are told who, once
    const tap = we >= CONFIG.BELL_TAP_FROM;
    if (tap) bellHeld(we, availRows(we).filter(r => ready(r) && !r.campaign_set && !sent[r.id]));
    // Not on their campaign's sheet yet: new, or switched campaign since they went on another one
    const due = availRows(we).filter(r => ready(r) && sent[r.id] !== r.campaign && (!tap || r.campaign_set));
    const sheets = Object.keys(BELL).filter(k => ids[k]).map(k => ({ key: k, id: ids[k], section: BELL[k].section,
      rows: due.filter(r => r.campaign === k).map(bellRow).sort((a, b) => (b.office - a.office) || a.coach.localeCompare(b.coach) || a.name.localeCompare(b.name)) }))
      .filter(x => x.rows.length);
    if (sheets.length && !out) out = { we: we, tab: bellTab(we), sheets: sheets };
  }
  return out;
}
/** Starters whose Week 1 days are in but whose campaign nobody has tapped (FR, HF or TMM on their Day 1 row): they wait, and the admins
 *  hear who, once per person (saved before the alert goes; a new name later is a new alert naming everyone still waiting). */
function bellHeld(we, held) {
  if (!held.length) return;
  const seen = bellProp('BELL_HELD_' + we, []);
  if (!held.some(r => seen.indexOf(r.id) < 0)) return;
  withLock(() => {
    const s = bellProp('BELL_HELD_' + we, []);
    held.forEach(r => { if (s.indexOf(r.id) < 0) s.push(r.id); });
    PropertiesService.getScriptProperties().setProperty('BELL_HELD_' + we, JSON.stringify(s));
  });
  const names = held.map(r => bellRow(r).name);
  notify(usersAll().filter(x => truthy(x.active) && isAdmin(x)), '🔔 Bell sheets: ' + plural(held.length, 'starter') + ' waiting for a campaign',
    names.join(', ') + (held.length === 1 ? ' has' : ' have') + ' their Week 1 days in, but nobody has tapped FR, HF or TMM on their Day 1 row. Tap it and they go on the right bell sheet within 5 minutes.', 'academy');
}
/** Someone on a bell sheet who's now placed where no bell sheet is linked (11 Nov: FR or HF → TMM, before it had one): marked as on
 *  none ('-': they go on their campaign's sheet once its link is added), saved before the alert goes, and the admins are told once to
 *  clear their old row (the app never deletes rows). */
function bellMovedOff(we, off) {
  const lines = [];
  const sent = withLock(() => {
    const s = bellProp('BELL_SENT_' + we, {});
    off.forEach(r => { if (!BELL[s[r.id]]) return; lines.push(bellRow(r).name + ': clear them from the ' + BELL[s[r.id]].name); s[r.id] = BELL[r.campaign] ? '-' : r.campaign; });
    PropertiesService.getScriptProperties().setProperty('BELL_SENT_' + we, JSON.stringify(s));
    return s;
  });
  if (lines.length) notify(usersAll().filter(x => truthy(x.active) && isAdmin(x)), '🔔 Bell sheets: moved campaign',
    lines.join('\n') + '\n(' + bellTab(we) + ', under New Starts. No bell sheet is linked for where they are now: add its link on Availability → 🔔 Bell sheets and they go on it.)', 'avail');
  return sent;
}
const BELL_HICCUPS = 3;  // Google not answering is said once it's happened this many times running (15 minutes)
/** Why Google didn't answer, short and readable: never its error page's HTML (that went out in an alert on 17 Dec). */
function bellWhy(e) {
  const t = String(e || '').replace(/^relay relayBell:\s*/, '');
  return /<\s*(!doctype|html|head|script|body)/i.test(t) ? 'Google answered with an error page' : t.replace(/\s+/g, ' ').trim().slice(0, 90) || 'no answer';
}
/** What Google wrote (server/bell.js): keeps who's on, tells the admins who went on and, once each, what's in the way. */
function bellDone(res) {
  const p = PropertiesService.getScriptProperties(), we = String((res && res.we) || '');
  if (!/^\d{4}-\d\d-\d\d$/.test(we)) throw new Error('Which week?');
  const sent = bellProp('BELL_SENT_' + we, {}), probs = bellProp('BELL_PROBLEM_' + we, {}), titles = bellProp('BELL_TITLES', {}), tab = bellTab(we);
  const fails = bellProp('BELL_FAILS_' + we, {});  // { HF: 2 }: how many times running Google hasn't answered for that sheet
  const added = [], fresh = [], moved = [];
  let n = 0;
  (res.sheets || []).forEach(s => {
    const b = BELL[s.key], rows = s.rows || [], now = {};
    if (!b) return;
    if (s.title) titles[s.key] = s.title;
    rows.forEach(r => {
      if (r.status !== 'added' && r.status !== 'already') return;
      if (sent[r.id] && sent[r.id] !== s.key && BELL[sent[r.id]]) moved.push(r.name + ': clear them from the ' + BELL[sent[r.id]].name);
      sent[r.id] = s.key;
    });
    const mine = rows.filter(r => r.status === 'added'), full = rows.filter(r => r.status === 'full');
    if (mine.length) { n += mine.length; added.push(s.key + ' ' + mine.length + ': ' + mine.map(r => r.name + ' (' + r.coach + ')').join(', ')); }
    if (s.error === 'no tab') now.tab = 'The ' + b.name + ' has no "' + tab + '" tab yet: they go on as soon as it\'s there.';
    else if (s.error === 'no section') now.section = 'There\'s no "' + b.section + '" section on the ' + b.name + '\'s ' + (s.tab || tab) + ' tab.';
    else if (/not allowed|unknown action/i.test(s.error || '')) now.google = 'Google\'s copy of the app needs the new Code.gs (paste it, then Deploy → New version).';
    // Google didn't answer this time (a timeout, an error page): it's tried again in 5 minutes, so it's nobody's to fix. Said only once
    // it has failed BELL_HICCUPS times running, and what was already in the way is kept as it was. (17 Dec 2026: one timeout sent
    // "couldn't be written to: …" to every admin, wiped the standing "no empty rows" and so sent that again five minutes later: four
    // alerts in a day for one starter waiting on a row, one of them with Google's error page in it.)
    const hiccup = !!s.error && !now.tab && !now.section && !now.google;
    if (hiccup) {
      fails[s.key] = (Number(fails[s.key]) || 0) + 1;
      if (fails[s.key] >= BELL_HICCUPS) now.error = 'The ' + b.name + ' hasn\'t answered for ' + fails[s.key] * 5 + ' minutes (' + bellWhy(s.error) + '). It\'s tried again every 5 minutes: they go on as soon as it answers.';
    } else delete fails[s.key];
    if (full.length) now.full = 'No empty rows left under ' + b.section + ' on the ' + b.name + ' for ' + full.map(r => r.name).join(', ') + '. Copy in more empty rows and they go on within 5 minutes.';
    // Each problem once (it's tried again every 5 minutes); one that's gone is cleared (not on a hiccup: nothing was learnt this time)
    if (!hiccup) Object.keys(probs).filter(k => k.indexOf(s.key + ' ') === 0 && !now[k.slice(s.key.length + 1)]).forEach(k => { delete probs[k]; });
    Object.keys(now).forEach(k => { if (!probs[s.key + ' ' + k]) fresh.push(now[k]); probs[s.key + ' ' + k] = now[k]; });
  });
  withLock(() => {  // saved (and, on Vercel, committed by the lock) before the alerts go, so a hiccup after can't repeat them
    p.setProperty('BELL_SENT_' + we, JSON.stringify(sent));
    p.setProperty('BELL_PROBLEM_' + we, JSON.stringify(probs));
    p.setProperty('BELL_FAILS_' + we, JSON.stringify(fails));
    p.setProperty('BELL_TITLES', JSON.stringify(titles));
  });
  const admins = usersAll().filter(x => truthy(x.active) && isAdmin(x));
  if (n) notify(admins, '🔔 On the bell sheets: ' + plural(n, 'new starter'), added.join('\n') + '\n' + tab + ', under New Starts.', 'avail');
  if (fresh.length) notify(admins, '🔔 Bell sheets: not done yet', fresh.join('\n'), 'avail');
  // Rows are never deleted by the app: someone moved FR ↔ HF is on the new sheet, and a person clears the old row
  if (moved.length) notify(admins, '🔔 Bell sheets: moved campaign', moved.join('\n') + '\n(' + tab + ', under New Starts.)', 'avail');
  return { added: n, problems: fresh.length };
}
/** The bell sheets card on availability (admins): which sheets, how many of the week are on, anything in the way. */
function bellStatus(we) {
  const ids = bellProp('BELL_SHEETS', {}), sent = bellProp('BELL_SENT_' + we, {}), probs = bellProp('BELL_PROBLEM_' + we, {}), titles = bellProp('BELL_TITLES', {});
  // Waiting for a campaign tap (BELL_TAP_FROM): their Week 1 days are in, they're on no sheet, and nobody has tapped FR, HF or TMM
  const held = we >= CONFIG.BELL_TAP_FROM ? availRows(we).filter(r => !r.no_longer && /[IO]/.test(r.w1) && !r.campaign_set && !sent[r.id]).map(r => r.full_name) : [];
  return { tab: bellTab(we), time: CONFIG.AVAIL_REMIND_TIME || '18:00', held: held, tapFrom: CONFIG.BELL_TAP_FROM, sheets: Object.keys(BELL).map(k => ({ key: k, name: BELL[k].name, section: BELL[k].section,
    url: ids[k] ? 'https://docs.google.com/spreadsheets/d/' + ids[k] + '/edit' : '', title: ids[k] ? titles[k] || '' : '',
    on: Object.keys(sent).filter(id => sent[id] === k).length, problems: Object.keys(probs).filter(x => x.indexOf(k + ' ') === 0).map(x => probs[x]) })) };
}
/** The bell sheets' links (admins, on availability). Kept in the app's settings, not in the code: the code is public. */
function setBellSheets(req, u) {
  if (!isAdmin(u)) throw new Error('Only admins can set the bell sheets.');
  const ids = bellProp('BELL_SHEETS', {}), links = req.links || {};
  Object.keys(BELL).forEach(k => {
    if (!(k in links)) return;
    const s = String(links[k] || '').trim(), m = /\/d\/([\w-]{25,80})/.exec(s) || /^([\w-]{25,80})$/.exec(s);
    if (s && !m) throw new Error('That doesn\'t look like a Google Sheets link (' + k + '). Open the bell sheet, tap Share → Copy link, and paste it here.');
    if (m && m[1] !== ids[k]) { ids[k] = m[1]; const t = bellProp('BELL_TITLES', {}); delete t[k]; PropertiesService.getScriptProperties().setProperty('BELL_TITLES', JSON.stringify(t)); }
    if (!m) delete ids[k];
  });
  PropertiesService.getScriptProperties().setProperty('BELL_SHEETS', JSON.stringify(ids));
  log(u, 'bell sheets', '', Object.keys(BELL).map(k => k + ' ' + (ids[k] ? 'linked' : 'none')).join(' · '));
  return bellStatus(weekEnding(todayStr()));
}

// ───────────────────────── LINKS ─────────────────────────
function scriptUrl() { return ScriptApp.getService().getUrl(); }
/** Candidate-facing pages: the static QR codes on the slides point here. */
function publicLink(page) {
  if (CONFIG.PUBLIC_URL) return CONFIG.PUBLIC_URL + page + '.html';
  return scriptUrl() + (page === 'checkin' ? '' : '?go=' + page);
}
function staffUrl(cid) {
  if (CONFIG.PUBLIC_URL) return CONFIG.PUBLIC_URL + (cid ? '?c=' + cid : '');
  return scriptUrl() + '?app=staff' + (cid ? '&c=' + cid : '');
}
function welcomeUrl(c) {
  // n + d: the page shows their name and Day 1 straight away, without waiting on Google
  const quick = c.academy_date ? '&n=' + encodeURIComponent(c.full_name.split(' ')[0]) + '&d=' + c.academy_date : '';
  if (CONFIG.PUBLIC_URL) return CONFIG.PUBLIC_URL + 'welcome-' + brandCo(c).toLowerCase() + '.html?t=' + c.welcome_token + quick;
  return scriptUrl() + '?go=welcome&t=' + c.welcome_token;
}

// ───────────────────────── ALERTS: phone push (OneSignal, free) + optional email ─────────────────────────
function esc(s) { return String(s || '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch])); }
function mail(to, subject, html) {
  try { MailApp.sendEmail({ to: to, subject: subject, htmlBody: html, name: CONFIG.APP_NAME }); return true; } catch (e) { console.error(e); return false; }
}
function pushKeys() {
  const p = PropertiesService.getScriptProperties();
  const app = p.getProperty('ONESIGNAL_APP_ID'), key = p.getProperty('ONESIGNAL_API_KEY');
  return app && key ? { app: app, key: key } : null;
}

/** Push notification to staff users' phones. Each user is identified in OneSignal by their app user id.
 *  Returns the ids it actually reached: someone who hasn't turned alerts on in the app isn't reached. */
function pushTo(userIds, title, body, url) {
  const k = pushKeys();
  if (!k || !userIds.length) return [];
  const send = scheme => UrlFetchApp.fetchAll(userIds.map(id => ({
    url: 'https://api.onesignal.com/notifications?c=push',
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: { Authorization: scheme + k.key },
    payload: JSON.stringify({
      app_id: k.app, target_channel: 'push',
      include_aliases: { external_id: [id] },
      headings: { en: title }, contents: { en: body }, web_url: url,
    }),
  })));
  try {
    // New OneSignal keys use "Key", older ones "Basic".
    let res = send('Key ');
    if (res.every(r => r.getResponseCode() === 401 || r.getResponseCode() === 403)) res = send('Basic ');
    // OneSignal still answers 200 when that person has no phone subscribed, just with an empty id.
    return userIds.filter((id, i) => {
      const code = res[i].getResponseCode();
      if (code < 200 || code >= 300) return false;
      try { return !!JSON.parse(res[i].getContentText()).id; } catch (e) { return false; }
    });
  } catch (e) { console.error(e); return []; }
}

/** Send an alert: phone push when set up; email to anyone the push didn't reach (or everyone, if EMAIL_ALERTS is on). */
function notify(users, title, body, cid, logAs) {
  // Someone switched off: whoever took over from them gets it instead (CONFIG.HANDOVER; Megan Hyrre's: Rubal and Jess), else nobody.
  // Never twice.
  const list = users.reduce((a, u) => a.concat(u && !truthy(u.active) ? successorsOf(u) : [u]), [])
    .filter((u, i, a) => u && truthy(u.active) && u.email && a.findIndex(v => v && v.id === u.id) === i);  // no email = added by name only
  if (!list.length) return;
  const url = staffUrl(cid || '');
  const reached = pushTo(list.map(u => u.id), title, body, url);
  const emailed = list.filter(u => CONFIG.EMAIL_ALERTS || reached.indexOf(u.id) < 0)
    .map(u => ({ u: u, ok: mail(u.email, title, '<p>' + esc(body).replace(/\n/g, '<br>') + '</p><p><a href="' + url + '">Open the app</a></p>') }));
  // One Log line per alert: who got it on their phone, who by email (and any email that failed), so "did they get it?" has an answer
  const first = l => l.map(u => u.name.split(' ')[0]).join(', ');
  const phone = list.filter(u => reached.indexOf(u.id) >= 0), ok = emailed.filter(e => e.ok).map(e => e.u), bad = emailed.filter(e => !e.ok).map(e => e.u);
  log({ name: 'alert' }, 'alert', cid || '', (logAs || title) + ' → ' + [phone.length ? '📲 ' + first(phone) : '', ok.length ? '✉️ ' + first(ok) : '', bad.length ? '❌ email failed: ' + first(bad) : ''].filter(String).join(' · '));
}

// ───────────────────────── ALERTS HEALTH (admin): is everyone actually reachable? ─────────────────────────
/** OneSignal's record for each person: 'on' (a phone subscribed), 'off' (opened the app, alerts not allowed), 'never' (no record yet). */
function oneSignalUsers(ids, k) {
  if (!ids.length) return {};
  const get = scheme => UrlFetchApp.fetchAll(ids.map(id => ({
    url: 'https://api.onesignal.com/apps/' + k.app + '/users/by/external_id/' + encodeURIComponent(id),
    method: 'get', muteHttpExceptions: true, headers: { Authorization: scheme + k.key },
  })));
  let res = get('Key ');
  if (res.every(r => r.getResponseCode() === 401 || r.getResponseCode() === 403)) res = get('Basic ');
  const out = {};
  ids.forEach((id, i) => {
    const code = res[i].getResponseCode();
    if (code === 404) { out[id] = { status: 'never', phones: 0 }; return; }
    if (code < 200 || code >= 300) { out[id] = { status: 'unknown', phones: 0, note: 'OneSignal said ' + code }; return; }
    let j = {};
    try { j = JSON.parse(res[i].getContentText()); } catch (e) { /* treated as no subscriptions */ }
    const subs = (j.subscriptions || []).filter(x => /Push$/.test(String(x.type || '')));
    const on = subs.filter(x => x.enabled === true || Number(x.notification_types) > 0);
    const last = j.properties && Number(j.properties.last_active);
    out[id] = {
      status: on.length ? 'on' : 'off', phones: on.length,
      devices: on.map(x => x.device_model || String(x.type).replace(/Push$/, '')).filter(String).join(', '),
      last_active: last ? Utilities.formatDate(new Date(last * 1000), CONFIG.TZ, 'yyyy-MM-dd HH:mm') : '',
    };
  });
  return out;
}

// What each phone says about its own alerts (Angad, 18 Dec 2026: "A lot of the users, even though they've got the app, they've downloaded
// it and turned the notifications on, they still get this error"). OneSignal only knows whether a phone is subscribed. The app knows why
// it isn't: opened from an icon added at the old address, opened in a browser instead of the Home Screen app, or switched off on the
// phone. It reports that (pushReport in the app) as a Log line, "alert_state · blocked · iPhone · app": the state, the kind of phone and
// app or browser, nothing else. Alerts check shows the newest one next to each name.
const ALERT_SAID = { old: 'the old icon', browser: 'opened in the browser, not the app', blocked: 'switched off on the phone', off: 'not turned on yet',
  unsub: 'allowed but not connected', on: 'on', error: 'an error', offline: 'couldn\'t reach OneSignal',
  elsewhere: 'on (this phone gets them through another icon)' };  // old icon / switched off / error, but OneSignal reaches this kind of phone (21 Dec)
const ALERT_SAID_DAYS = 14;
function alertState(req, u) {
  const st = String(req.state || ''), where = String(req.where || '');
  if (!Object.prototype.hasOwnProperty.call(ALERT_SAID, st) || !/^(iPhone|Android|computer) · (app|browser|old icon)$/.test(where)) throw new Error('Unknown alert state');
  const why = st === 'error' ? alertWhy(req.why) : '';  // an error says what OneSignal said (21 Dec: Satpal's said only "error")
  log(u, 'alert_state', '', st + ' · ' + where + (why ? ' · ' + why : ''));
  return { ok: true };
}
/** A phone whose changes haven't reached us for a minute or more with signal (22 Dec 2026: Angad's outcome changes never arrived, and
 *  nothing anywhere said so). Once per change, from the phone: how many are waiting, what the oldest is, for how long, what it was last
 *  told, and whether the phone's storage was full. Never the change itself. */
function outboxStuck(req, u) {
  const act = String(req.act || ''), n = Math.max(1, Math.min(999, Math.floor(Number(req.n) || 1))), mins = Math.max(0, Math.min(99999, Math.floor(Number(req.mins) || 0)));
  if (!/^[A-Za-z]{2,30}$/.test(act)) throw new Error('Unknown change');
  const why = alertWhy(req.why), full = req.store === 'memory';
  log(u, 'outbox_stuck', '', n + ' waiting · ' + act + ' · ' + mins + ' min' + (why ? ' · ' + why : '') + (full ? ' · phone storage full' : ''));
  return { ok: true };
}
/** An error's words, safe for the Log: letters, numbers and a little punctuation, 80 characters, no email or long number or code in it. */
function alertWhy(t) {
  return String(t || '').replace(/\S+@\S+/g, '…').replace(/[0-9a-f]{8,}|\d{6,}/gi, '…').replace(/[^A-Za-z0-9 .,:;'()_\-…]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}
/** The kind of device a OneSignal web push subscription is on, as the app names them. Its device_model is the browser's own platform name:
 *  "iPhone" / "iPad", "Linux armv8l" on Android, "MacIntel" / "Win32" on a computer; '' when it doesn't say. */
function subKind(s) {
  const m = String(s.device_model || '') + ' ' + String(s.device_os || '');
  if (/iphone|ipad|ipod|\bios\b/i.test(m)) return 'iPhone';
  if (/android|armv|aarch64/i.test(m)) return 'Android';
  if (/mac|win|linux|x86|cros/i.test(m)) return 'computer';
  return '';
}
/** One person's working push subscriptions in OneSignal: [] for none (or no record), null when OneSignal can't be asked. */
function oneSignalSubs(id, k) {
  const get = scheme => UrlFetchApp.fetch('https://api.onesignal.com/apps/' + k.app + '/users/by/external_id/' + encodeURIComponent(id),
    { method: 'get', muteHttpExceptions: true, headers: { Authorization: scheme + k.key } });
  let r = get('Key ');
  if (r.getResponseCode() === 401 || r.getResponseCode() === 403) r = get('Basic ');
  const code = r.getResponseCode();
  if (code === 404) return [];
  if (code < 200 || code >= 300) return null;
  let j = {};
  try { j = JSON.parse(r.getContentText()); } catch (e) { return null; }
  return (j.subscriptions || []).filter(x => /Push$/.test(String(x.type || '')) && (x.enabled === true || Number(x.notification_types) > 0));
}
/** Does OneSignal have a working subscription for this person on this kind of device? Asked by a phone that says "old icon", "switched
 *  off" or "error" before it tells them to change anything (21 Dec 2026: three phones on an old icon were still getting alerts through it,
 *  set up before the move, and the banner told them alerts couldn't reach it). reach: true / false, or null when it can't tell (no keys,
 *  OneSignal not answering). Subscriptions that don't say what they're on count for any kind, as long as none of theirs says otherwise.
 *  Only about the person asking, and kept for REACH_CACHE_S. */
const REACH_CACHE_S = 600;
function alertReach(req, u) {
  const kind = ['iPhone', 'Android', 'computer'].indexOf(req.kind) >= 0 ? req.kind : '', k = pushKeys();
  if (!kind || !k) return { reach: null };
  const cache = CacheService.getScriptCache(), key = 'REACH_' + u.id + '_' + kind, hit = cache.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) { /* asked again */ } }
  let subs;
  try { subs = oneSignalSubs(u.id, k); } catch (e) { return { reach: null }; }
  if (subs === null) return { reach: null };
  const kinds = subs.map(subKind), out = { reach: kinds.indexOf(kind) >= 0 || (subs.length > 0 && kinds.every(x => !x)), phones: subs.length };
  cache.put(key, JSON.stringify(out), REACH_CACHE_S);
  return out;
}
/** What each person's phones said, by name, from the alert_state lines of the last ALERT_SAID_DAYS: the newest line for each kind of
 *  device (iPhone, Android, computer), then the newest that's a problem if any is, else the newest. Someone with a working computer and a
 *  switched-off phone shows the phone (21 Dec: the newest line alone showed whichever device was opened last). */
function alertsSaid() {
  const from = addDays(todayStr(), -ALERT_SAID_DAYS), by = {}, out = {};
  readTable('Log').forEach(l => {
    if (l.action !== 'alert_state' || String(l.at).slice(0, 10) < from) return;
    const p = String(l.detail).split(' · ');
    if (p.length < 3 || !Object.prototype.hasOwnProperty.call(ALERT_SAID, p[0])) return;
    (by[l.user] = by[l.user] || {})[p[1]] = { state: p[0], says: ALERT_SAID[p[0]], where: p[1] + ' · ' + p[2], why: p.slice(3).join(' · '), at: l.at };  // later lines are newer
  });
  Object.keys(by).forEach(n => {
    const l = Object.keys(by[n]).map(k => by[n][k]).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    out[n] = l.filter(x => x.state !== 'on' && x.state !== 'elsewhere')[0] || l[0];
  });
  return out;
}
const SETUP_TIMERS = ['keepWarm', 'dailyMaintenance', 'weeklyProgressEmails', 'saturdayDeadlineEmails', 'mondayPayReportEmail'];
/** Everyone with access: phone alerts on / off / never set up, logged in or not, plus the system checks
 *  (OneSignal keys, email allowance left today, scheduled timers, last round-ups). */
function alertsCheck(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const users = usersAll().filter(x => truthy(x.active) && x.email);  // name-only bookers aren't in the app yet
  const now = nowStr(), logins = {};
  readTable('Sessions').forEach(x => { if (String(x.expires) > now) logins[x.user_id] = (logins[x.user_id] || 0) + 1; });
  const k = pushKeys();
  let os = {}, osErr = '';
  try { os = k ? oneSignalUsers(users.map(x => x.id), k) : {}; } catch (e) { osErr = String(e.message || e).slice(0, 160); }
  const p = PropertiesService.getScriptProperties();
  let mailLeft = -1; try { mailLeft = MailApp.getRemainingDailyQuota(); } catch (e) { /* not available */ }
  const timers = ScriptApp.getProjectTriggers().map(t => t.getHandlerFunction());
  const said = alertsSaid();
  return {
    push: !!k, pushError: osErr, mailLeft: mailLeft,
    timersMissing: SETUP_TIMERS.filter(f => timers.indexOf(f) < 0),
    lastDigest: p.getProperty('DIGEST_SENT') || '', lastThanksReminder: p.getProperty('THANKS_REMINDED') || '',
    people: users.map(x => Object.assign({ id: x.id, name: x.name, company: x.company, roles: rolesOf(x), email: x.email, logins: logins[x.id] || 0, said: said[x.name] || null },
      os[x.id] || { status: k ? 'unknown' : 'no-push', phones: 0 })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Admin: send a test push to some people (or everyone). Says who it reached. */
function testAlert(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const ids = Array.isArray(req.ids) && req.ids.length ? req.ids : usersAll().filter(x => truthy(x.active) && x.email).map(x => x.id);
  const users = usersAll().filter(x => truthy(x.active) && x.email && ids.indexOf(x.id) >= 0);
  const reached = pushTo(users.map(x => x.id), '🔔 Test alert from ' + u.name.split(' ')[0], 'If you can see this, your alerts work ✅', staffUrl(''));
  log(u, 'alert_test', '', users.length + ' sent, ' + reached.length + ' reached');
  return { reached: users.filter(x => reached.indexOf(x.id) >= 0).map(x => x.name), missed: users.filter(x => reached.indexOf(x.id) < 0).map(x => x.name) };
}

/** The 2-minute setup steps, by email: sent automatically when someone is added, and on demand from the alerts check. */
function setupEmailHtml(x) {
  const first = esc(x.name.split(' ')[0]), link = staffUrl('');
  return '<p>Hi ' + first + ',</p><p>You\'ve been added to the <b>' + esc(CONFIG.APP_NAME) + '</b>. It alerts you the moment your candidates check in, when their evaluation is in, and when outcomes are due. ' +
    'Set it up once on your phone (2 minutes):</p><ol>' +
    '<li>Open <a href="' + link + '">' + link + '</a></li>' +
    '<li>Log in with <b>' + esc(x.email) + '</b>. We\'ll email you a 6-digit code.</li>' +
    '<li><b>iPhone:</b> in <b>Safari</b>, tap <b>Share</b> → <b>Add to Home Screen</b> (leave <b>Open as Web App</b> switched on), then open the app from the new icon: alerts only work from the icon, never from a link. Had the app before October? Delete the old icon first. <b>Android:</b> tap <b>Install</b> when it asks.</li>' +
    '<li>Tap <b>🔔 Turn on</b> → <b>Allow</b>.</li>' +
    '<li>Check it worked: tap your initials (top right). It should say <b>Alerts: on ✅</b></li></ol>' +
    '<p>Until alerts are on, you\'ll get them by email instead, which is slower. Set it up today.</p>';
}
function sendSetupEmail(x) { return mail(x.email, '🔔 Set up the ' + CONFIG.APP_NAME + ' (2 minutes)', setupEmailHtml(x)); }
function sendSetupEmails(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const ids = Array.isArray(req.ids) ? req.ids : [];
  const users = usersAll().filter(x => truthy(x.active) && x.email && ids.indexOf(x.id) >= 0);
  const sent = users.filter(sendSetupEmail);
  log(u, 'setup_emails', '', sent.length + ' sent: ' + sent.map(x => x.name.split(' ')[0]).join(', '));
  return { sent: sent.map(x => x.name), failed: users.filter(x => sent.indexOf(x) < 0).map(x => x.name) };
}

/** Wed + Fri 10:00 — recruitment incentive progress nudge to every active booker (not admins: they don't earn it). */
function weeklyProgressEmails() {
  const we = weekEnding(todayStr());
  const rows = readTable('Candidates').filter(c => c.week_ending === we);
  usersAll().filter(b => truthy(b.active) && earnsIncentive(b)).forEach(b => {
    const net = rows.filter(c => c.booker_id === b.id && !payExclusion(c)).length;
    const need = Math.max(0, CONFIG.PAY_TARGET - net);
    notify([b], need === 0 ? '🔥 ' + net + '/' + CONFIG.PAY_TARGET + ' — target smashed' : '⏳ ' + net + '/' + CONFIG.PAY_TARGET + ' net attended',
      need === 0 ? "You've hit your " + CONFIG.PAY_TARGET + ' this week. Keep going.' : need + ' more needed by Friday. Get them booked 💪', '');
  });
}

/** Sat 14:00 (existing trigger) — outcomes were due Friday 18:00: chase anything still missing. They show as LATE. */
function saturdayDeadlineEmails() {
  const we = weekEnding(todayStr());
  const now = nowStr();
  const rows = readTable('Candidates').filter(c => c.week_ending === we && truthy(c.in_room) && !c.outcome && !noCallNeeded(c) && now > outcomeDeadline(c.attended_date));
  usersAll().filter(b => truthy(b.active) || successorsOf(b).length).forEach(b => {
    const mine = rows.filter(c => c.booker_id === b.id);
    if (!mine.length) return;
    notify([b], whose(b, '🔴 ' + mine.length + ' outcome' + (mine.length > 1 ? 's' : '') + ' LATE (due ' + deadlineLabel() + ')'),
      mine.map(c => c.full_name).join(', ') + '. Log ' + (mine.length > 1 ? 'them' : 'it') + ' now: they\'re waiting to hear from us.', '');
  });
}

/** Mon 09:00 — last week's recruitment incentive summary to admins. (Name kept: the Monday trigger calls it.) */
function mondayPayReportEmail() {
  const lastWe = addDays(weekEnding(todayStr()), -7);
  const admins = usersAll().filter(x => isAdmin(x) && truthy(x.active));
  if (!admins.length) return;
  const rep = payReport({ weekEnding: lastWe }, admins[0]);
  const active = rep.rows.filter(r => r.attended > 0 && !r.admin);  // an admin's row (Jess's Indeed appointments) earns nothing
  const hit = active.filter(r => r.net >= rep.target).length;
  notify(admins, '💷 Recruitment incentive report — w/e ' + lastWe,
    hit + ' of ' + active.length + ' bookers hit ' + rep.target + ' net. ' + active.reduce((n, r) => n + r.late, 0) + ' late outcomes.' +
    (rep.unassigned.length ? ' ' + rep.unassigned.length + ' need a booker assigned.' : ''), '');
}

/** Every 5 minutes: keeps Google's copy of the app loaded so people don't wait for a cold start. */
function keepWarm() {
  const t = nowStr().slice(11, 13);
  if (t >= '07' && t <= '20') usersAll();
  try { backfillSends(); } catch (e) { console.error(e); }  // once each, after this version goes live
  try { backfillOutcomes(); } catch (e) { console.error(e); }
  try { undoHandoverOpen(); } catch (e) { console.error(e); }  // once
  try { brandFollowsPlacement(); } catch (e) { console.error(e); }  // once
  try { companyFollowsBooker(); } catch (e) { console.error(e); }  // once
  try { brandTapUndone(); } catch (e) { console.error(e); }  // once
  try { fizaRecordRestored(); } catch (e) { console.error(e); }  // once
  try { christieLeft(); } catch (e) { console.error(e); }  // once, from 2 Dec 2026
  try { renzyJoins(); } catch (e) { console.error(e); }  // once, from 3 Dec 2026
  try { mumtazToMonish(); } catch (e) { console.error(e); }  // once, from 14 Dec 2026
  try { indeedToJess(); } catch (e) { console.error(e); }  // once, from 16 Dec 2026
  try { indeedBackToJess(); } catch (e) { console.error(e); }  // once, from 17 Dec 2026
  try { officeToJess(); } catch (e) { console.error(e); }  // once, from 17 Dec 2026
  try { ratingPutBack(); } catch (e) { console.error(e); }  // once, from 17 Dec 2026
  try { linkIndeedCompany(); } catch (e) { console.error(e); }  // once, from 16 Dec 2026
  try { loginLogScrubbed(); } catch (e) { console.error(e); }  // once, from 22 Dec 2026
  try { maybeAvailReminder(); } catch (e) { console.error(e); }
  try { maybeDay1Results(); } catch (e) { console.error(e); }
  try { maybeDailyDigest(); } catch (e) { console.error(e); }  // each on its own: one failing never stops the rest
  try { maybeThanksReminder(); } catch (e) { console.error(e); }
  try { maybeCallbackReminders(); } catch (e) { console.error(e); }
  try { maybeAcademyBriefing(); } catch (e) { console.error(e); }
  try { maybeDay1Reminder(); } catch (e) { console.error(e); }
  try { maybeBookingReminders(); } catch (e) { console.error(e); }
  try { maybeBaReminders(); } catch (e) { console.error(e); }
  try { maybeBaConfirmNudge(); } catch (e) { console.error(e); }
  try { maybeBaMorning(); } catch (e) { console.error(e); }
  try { maybeBaNoShows(); } catch (e) { console.error(e); }
  try { maybeMissedBookings(); } catch (e) { console.error(e); }
  try { maybeHyrreLate(); } catch (e) { console.error(e); }
  try { webAlerts(); } catch (e) { console.error(e); }  // website applicants: the 08:00 overnight alert, and the one "nobody's called yet"
  try { trimHdPhotos(); } catch (e) { console.error(e); }  // once a day
}

/** Every day at THANKS_TIME: Jess / Rubal get "N thank-you messages to send" for today's appointments not thanked yet.
 *  Nothing to send = no message. Tapping it opens their send list. */
function maybeThanksReminder() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.THANKS_TIME || hm > '20:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('THANKS_REMINDED', today)) return;  // claimed (and saved) before anything goes out
  const rows = readTable('Candidates').filter(c => c.attended_date === today && !c.thanks_sent_at && !walkedOut(c));  // no thank-you for a walk out
  const team = thanksTeam(), byUser = {};
  Object.keys(team).forEach(co => {
    const t = team[co]; if (!t.id) return;
    const mine = rows.filter(c => thanksCo(c) === co);
    if (mine.length) (byUser[t.id] = byUser[t.id] || []).push.apply(byUser[t.id], mine);
  });
  Object.keys(byUser).forEach(id => {
    const list = byUser[id], u = userById(id);
    notify([u], '💬 ' + plural(list.length, 'thank-you message') + ' to send',
      'Today\'s appointments: ' + firstNames(list, 4) + '. Tap to send them in one go.', 'thanks');
  });
}

/** "Thinking it over" → when the call-back time they asked for comes, whoever logged it gets "🔁 Call Pooja back now" (once per time;
 *  not for times more than 12 hours gone, e.g. after the app was down). Runs from keepWarm, every 5 minutes. */
function maybeCallbackReminders() {
  const now = nowStr(), from = Utilities.formatDate(new Date(Date.now() - 12 * 3600000), CONFIG.TZ, 'yyyy-MM-dd HH:mm');
  const due = c => wantsCallback(c.outcome) && c.callback_at && c.callback_at <= now && c.callback_at >= from && c.callback_nudged !== c.callback_at;
  const ids = readTable('Candidates').filter(due).map(c => c.id);
  if (!ids.length) return;
  const send = withLock(() => ids.map(id => getC(id)).filter(due).map(c => { c.callback_nudged = c.callback_at; writeRow('Candidates', c); return c; }));
  send.forEach(c => {
    const u = userById(c.callback_by_id) || userById(c.booker_id);
    if (!u) return;
    notify([u], whose(u, '🔁 Call ' + c.full_name.split(' ')[0] + ' back now'), 'They asked for a call back at ' + c.callback_at.slice(11, 16) + ' (' + c.outcome + '). Tap to call.', c.id);  // notify logs it
  });
}
/** Runs from keepWarm (every 5 min), so no extra trigger to install: one message a day, Mon–Thu at DIGEST_TIME, Friday at ROUNDUP_TIME. */
function maybeDailyDigest() {
  const now = nowStr(), today = now.slice(0, 10), wd = weekday(today), hm = now.slice(11, 16), fri = wd === 5;
  if (wd === 0 || wd === 6 || hm < (fri ? CONFIG.ROUNDUP_TIME : CONFIG.DIGEST_TIME) || hm > '20:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('DIGEST_SENT', today)) return;  // claimed (and saved) before anything goes out
  if (fri) weeklyRoundups(today); else dailyDigests(today);
}
// ───────────────────────── CHASE: nobody drops out of the pipeline ─────────────────────────
/** Why this candidate needs chasing ('' = they don't). One rule for the Chase tab, the nudges and the badge.
 *  log (rated in the room, no outcome yet) · callback (No answer / Thinking it over) · stale (those, over 2 weeks).
 *  noshow (missed their Day 1: rebook them) · tick (their Day 1 has gone and nobody ticked Arrived / No-show: the admins').
 *  Those two are on Chase only, under their Day 1's week, for CHASE_DAYS from that Day 1, then they're off it whatever happened
 *  (Angad, 11 Nov: "these people should only stay for 14 days. Keep it as a blanket rule. And they should only be on the chase
 *  tab": until then they sat on the Day 1 tab as "Still to sort from an earlier week"). The rest of Day 1 (the Day 1 text, not
 *  confirmed, an admin's decision) stays on the Day 1 tab (Angad, 19 Oct). */
const BOOKER_LEAKS = ['stale', 'log', 'callback', 'noshow'];
function leakOf(c, today) {
  const from = addDays(today, -(CONFIG.CHASE_DAYS - 1));
  if (c.outcome === 'Academy booked') {
    if (c.admin_status === 'pending' || c.admin_status === 'rejected' || !c.academy_date || c.academy_date > today || c.academy_date < from) return '';
    return c.day1_status === 'no_show' ? 'noshow' : !c.day1_status && c.academy_date < today ? 'tick' : '';
  }
  if (!truthy(c.in_room) || noCallNeeded(c)) return '';
  // No answer / Thinking it over never just drop off: after 2 weeks they're "stale" until someone logs a final answer
  // (Declined, Not suitable, Academy booked). A call-back time they asked for that's still to come keeps them as a call back.
  if (c.outcome === 'No answer' || wantsCallback(c.outcome)) return c.attended_date < from && !(c.callback_at > nowStr()) ? 'stale' : 'callback';
  if (c.attended_date < from) return '';
  return c.outcome ? '' : 'log';
}
/** Rows that need chasing that this person can act on: admins see everyone, a booker their own (booker jobs only). */
function chaseRows(u) {
  const today = todayStr(), admin = isAdmin(u);
  if (!admin && !has(u, 'booker')) return [];
  return readTable('Candidates').map(c => {
    if (!admin && c.booker_id !== u.id) return null;
    const k = leakOf(c, today);
    return k && (admin || BOOKER_LEAKS.indexOf(k) >= 0) ? { c: c, k: k } : null;
  }).filter(Boolean);
}
/** Chase goes week by week (week ending Sunday), and each week shows only its own people (Angad, 11 Nov: "just put the people
 *  that need to be chased from that particular week ending… not always keep carried forward"). A chase belongs to its
 *  appointment's week, or to a later call-back's week ("call me next Tuesday" is next week's job); a missed or unticked Day 1
 *  to that Day 1's week. Nothing from an earlier week is carried into this one: it stays open under its own week. */
function chaseWeek(c) {
  if (c.outcome === 'Academy booked') return weekEnding(c.academy_date);
  const cb = String(c.callback_at || '').slice(0, 10);
  return weekEnding(cb > c.attended_date ? cb : c.attended_date);
}
/** What's on Chase now: this week's (the number on the tab). Earlier weeks' are under their own week; call-backs booked for
 *  later weeks wait for theirs. */
function chaseNow(u) {
  const cw = weekEnding(todayStr());
  return chaseRows(u).filter(x => chaseWeek(x.c) === cw);
}
function chaseList(req, u) {
  return { today: todayStr(), weekEnding: weekEnding(todayStr()), days: CONFIG.CHASE_DAYS, items: chaseRows(u).map(x => Object.assign(shape(x.c, u), { leak: x.k })) };
}
const LEAK_LINES = [['stale', '🔴 Stale: close it out'], ['log', '📞 Log the call'], ['callback', '🔁 Call back'], ['noshow', '🎓 Missed Day 1: rebook']];
/** Admin, one tap (Chase tab): every booker with someone to chase gets an alert listing exactly who (email if they're not set up).
 *  Only the week on screen (req.week, else this week). The same booker isn't nudged twice in 30 minutes. */
function chaseOutcomes(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const today = todayStr(), now = nowStr(), only = Array.isArray(req.ids) && req.ids.length ? req.ids : null;
  const cw = weekEnding(today), week = /^\d{4}-\d{2}-\d{2}$/.test(req.week || '') ? weekEnding(req.week) : cw;
  const inView = c => chaseWeek(c) === week;
  const by = {};
  chaseRows(u).forEach(x => { if (x.c.booker_id && BOOKER_LEAKS.indexOf(x.k) >= 0 && inView(x.c)) { const b = (by[x.c.booker_id] = by[x.c.booker_id] || {}); (b[x.k] = b[x.k] || []).push(x.c); } });
  const cache = CacheService.getScriptCache(), out = { nudged: [], recently: [], noApp: [] };
  // Switched off (Fiza, Megan Hyrre): their people still get chased, through whoever took theirs over (Angad 26 Oct)
  usersAll().filter(b => b.id !== u.id && by[b.id] && (!only || only.indexOf(b.id) >= 0) && (truthy(b.active) || successorsOf(b).length)).forEach(b => {
    if (!alertable(b)) { out.noApp.push(b.name); return; }
    if (!truthy(b.active) && !successorsOf(b).some(x => x.id !== u.id)) return;  // theirs come to you: nothing to send yourself
    const key = 'chase_' + b.id + '_' + today;
    if (cache.get(key)) { out.recently.push(b.name); return; }
    const L = by[b.id], n = BOOKER_LEAKS.reduce((t, k) => t + (L[k] || []).length, 0);
    const late = (L.log || []).filter(c => now > outcomeDeadline(c.attended_date)).length;
    const lines = LEAK_LINES.filter(x => L[x[0]]).map(x => x[1] + ': ' + firstNames(L[x[0]], 6) + (x[0] === 'log' ? (late ? ' (' + late + ' LATE)' : ' (by ' + deadlineLabel() + ')') : ''));
    notify([b], whose(b, '⏰ ' + u.name.split(' ')[0] + ': ' + n + (n === 1 ? ' person' : ' people') + ' to chase'), lines.join('\n') + '\nDon\'t let them drop out. Tap to do it now.', 'chase');
    cache.put(key, '1', 1800);
    out.nudged.push(b.name);
  });
  log(u, 'chase', '', out.nudged.length + ' nudged' + (out.nudged.length ? ': ' + out.nudged.map(n => n.split(' ')[0]).join(', ') : ''));
  return out;
}

/** Everyone booked onto the BA Academy: admins see everyone, bookers their own. The Day 1 tab goes week by week, like the
 *  All tab (Angad, 20 Oct): with no week asked for, last week's Monday onwards (last week, this week, every week ahead);
 *  { weekEnding } = that week only (Mon–Sun), for going back further. Admins also get the bookings waiting on their
 *  decision (these used to be on Chase). */
function academyList(req, u) {
  try { backfillSends(); } catch (e) { console.error(e); }
  const today = todayStr(), longer = addDays(today, -(CONFIG.CHASE_DAYS - 1));
  const we = /^\d{4}-\d\d-\d\d$/.test(req.weekEnding || '') ? weekEnding(req.weekEnding) : '';
  const from = we ? addDays(we, -6) : addDays(weekEnding(today), -13);
  const booked = readTable('Candidates').filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected' && c.academy_date && fullAccess(u, c));
  const rows = booked.filter(c => c.admin_status !== 'pending' && c.academy_date >= from && (!we || c.academy_date <= we));
  const out = { today: today, from: from, items: rows.sort((a, b) => a.academy_date.localeCompare(b.academy_date) || a.full_name.localeCompare(b.full_name)).map(c => shape(c, u)) };
  if (we) out.weekEnding = we;
  else if (isAdmin(u)) out.pending = booked.filter(c => c.admin_status === 'pending' && c.academy_date >= longer).map(c => shape(c, u));
  return out;
}
/** Once: who sent the Day 1 details (and how each thank-you went) before those columns existed, from the Log
 *  ("whatsapp_offer" by Fiza Iqbal at 16:03…). The latest send wins, as it does from now on. */
function backfillSends() {
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('SENDS_BACKFILLED')) return;
  withLock(() => {
    if (p.getProperty('SENDS_BACKFILLED')) return;
    const last = {};
    readTable('Log').forEach(l => {
      const m = /^(whatsapp|sms|email)_(offer|thanks)$/.exec(l.action);
      if (m && l.candidate_id) last[l.candidate_id + '|' + m[2]] = { by: l.user, via: m[1] };
    });
    readTable('Candidates').forEach(c => {
      const o = last[c.id + '|offer'], t = last[c.id + '|thanks'];
      let changed = false;
      if (o && c.offer_sent_at && !c.offer_by) { c.offer_by = o.by; c.offer_via = o.via; changed = true; }
      if (t && c.thanks_sent_at && !c.thanks_via) { c.thanks_via = t.via; changed = true; }
      if (changed) writeRow('Candidates', c);
    });
    p.setProperty('SENDS_BACKFILLED', nowStr());
  });
}
/** A Log time as 'yyyy-MM-dd HH:mm'. The Log tab's time column turned its text into real dates (Sheets did it),
 *  so it reads back as "Thu Oct 15 2026 16:35:00 GMT+0100…": handle both. '' if it isn't a time. */
function tsText(v) {
  const s = String(v == null ? '' : v);
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d/.test(s)) return s.slice(0, 16);
  const d = s ? new Date(s) : null;
  return d && !isNaN(d.getTime()) ? Utilities.formatDate(d, CONFIG.TZ, 'yyyy-MM-dd HH:mm') : '';
}
/** Once: the call log for outcomes logged before it existed, from the Log ("outcome · No answer LATE" by Fiza at 11:59).
 *  The latest one gets its Day 1 date and notes from the candidate. One write for the whole column (runs from keepWarm). */
function backfillOutcomes() {
  // _2: the first run (15 Oct) read the Log's times as blank; it fills them in for those call logs
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('OUTCOMES_BACKFILLED_2')) return;
  withLock(() => {
    if (p.getProperty('OUTCOMES_BACKFILLED_2')) return;
    const by = {};
    readTable('Log').forEach(l => {
      if (!l.candidate_id || (l.action !== 'outcome' && l.action !== 'admin_rejected')) return;
      const at = tsText(l.at);
      const e = l.action === 'outcome' ? { at: at, by: l.user, o: String(l.detail).replace(/ LATE$/, '') }
        : { at: at, by: l.user, o: 'Not suitable', n: 'Academy booking rejected' + (l.detail ? ': ' + l.detail : '') };
      if (/ LATE$/.test(l.detail) && l.action === 'outcome') e.late = 1;
      (by[l.candidate_id] = by[l.candidate_id] || []).push(e);
    });
    const rows = readTable('Candidates');
    const vals = rows.map(c => {
      const l = by[c.id];
      let had = []; try { had = c.outcome_log ? JSON.parse(c.outcome_log) : []; } catch (e) { had = []; }
      if (!Array.isArray(had)) had = [];
      if (!l || (had.length && had.every(e => e.at))) return [c.outcome_log];  // nothing in the Log, or already complete
      // Keep entries saved since (they have their own time and notes); the rest come from the Log
      const keep = had.filter(e => e.at), add = l.slice();
      keep.forEach(k => { const i = add.findIndex(e => e.at === k.at && e.o === k.o); if (i >= 0) add.splice(i, 1); });  // one each: two saves can share a minute
      const all = add.concat(keep).sort((a, b) => String(a.at).localeCompare(String(b.at)) || (keep.indexOf(a) >= 0) - (keep.indexOf(b) >= 0));
      const last = all[all.length - 1];
      if (add.indexOf(last) >= 0 && last.o === c.outcome) { if (c.academy_date) last.d = c.academy_date; if (c.outcome_notes) last.n = c.outcome_notes.slice(0, 300); }
      return [JSON.stringify(all.slice(-30))];
    });
    if (rows.length) sheet('Candidates').getRange(2, SHEETS.Candidates.indexOf('outcome_log') + 1, rows.length, 1).setValues(vals);
    delete MEMO.Candidates;
    p.setProperty('OUTCOMES_BACKFILLED_2', nowStr());
  });
}
/** On Day 1: arrived / no-show (or clear it). Admins, or the person who booked them. Gives the real show-up rate.
 *  next_day / prev_day: some starters are booked for Tuesday instead of the usual Monday (Angad, 19 Oct). Their Day 1
 *  moves a day (still confirmed), before the day or on it, so they're on that day's list and its PDF, never a Monday
 *  no-show. prev_day undoes it. dropped: they've pulled out (Angad, 26 Oct), before the day or on it: off the reminders and the
 *  expected count, at the bottom of the list; '' puts them back. */
function markDay1(req, u) {
  if (['arrived', 'no_show', 'dropped', 'next_day', 'prev_day', 'left', 'stayed', ''].indexOf(req.status) < 0) throw new Error('Choose arrived, no-show or dropped out');
  const move = req.status === 'next_day' || req.status === 'prev_day';
  return withLock(() => {
    const c = getC(req.id);
    if (!fullAccess(u, c)) throw new Error('No access');
    // Arrived / No-show on the day and 🚪 Didn't continue after it are the admins' ticks (Jess, Rubal); a booker can still mark their
    // own starter dropped out or move them to Tuesday (30 Oct: a booker marked their starter "didn't continue" at 2 am)
    if (!isAdmin(u) && (['arrived', 'no_show', 'left', 'stayed'].indexOf(req.status) >= 0 || (req.status === '' && c.day1_status !== 'dropped')))
      throw new Error('Arrived, no-show and didn\'t continue are ticked by Jess or Rubal.');
    // …and only before the day: once their Day 1 has come, dropping, moving or undoing is the admins' too (23 Dec 2026: the app hid
    // those buttons for a booker from the day on, but the server still took them, over an admin's Arrived)
    if (!isAdmin(u) && (c.academy_date <= todayStr() || c.day1_status === 'arrived' || c.day1_status === 'no_show'))
      throw new Error('From their Day 1 on, changes are made by Jess or Rubal.');
    if (c.outcome !== 'Academy booked') throw new Error('They aren\'t booked onto the Academy.');
    // Came on Day 1 but didn't come back after it (Angad's Tuesday list, 27 Oct): still a Day 1 start, off availability. stayed = undo.
    if (req.status === 'left' || req.status === 'stayed') {
      if (c.day1_status !== 'arrived') throw new Error('Only someone who arrived on Day 1 can be marked as not continuing.');
      c.day1_left_at = req.status === 'left' ? nowStr() : ''; c.day1_left_by = req.status === 'left' ? u.name : '';
      writeRow('Candidates', c);
      log(u, 'day1_' + req.status, c.id, '');
      return shape(c, u);
    }
    // A move says which day it's moving them from (24 Nov): asked twice because the first answer was lost on a bad signal, they've
    // already moved, so the second isn't another day on top. Nothing is changed.
    if (move && /^\d{4}-\d\d-\d\d$/.test(req.from || '') && req.from !== c.academy_date) return shape(c, u);
    if (req.status !== 'arrived') { c.day1_left_at = ''; c.day1_left_by = ''; }
    if (req.status && !move && req.status !== 'dropped' && c.academy_date > todayStr()) throw new Error('Their Day 1 hasn\'t happened yet.');
    if (move) {
      const from = c.academy_date, to = addDays(from, req.status === 'next_day' ? 1 : -1);
      if (to < todayStr()) throw new Error('That day has already gone.');
      if (academyBreak(to)) throw new Error(academyBreakMsg(academyBreak(to)));
      c.academy_date = to; c.day1_status = ''; c.day1_by = ''; c.day1_at = '';
      writeRow('Candidates', c);
      log(u, 'day1_moved', c.id, from + ' → ' + to);
      return shape(c, u);
    }
    c.day1_status = req.status; c.day1_by = req.status ? u.name : ''; c.day1_at = req.status ? nowStr() : '';
    writeRow('Candidates', c);
    log(u, 'day1_' + (req.status || 'cleared'), c.id, '');
    return shape(c, u);
  });
}
/** They replied "Yes" to the Day 1 reminder on WhatsApp (instead of tapping CONFIRM): an admin or their booker marks them confirmed. */
function markConfirmed(req, u) {
  return withLock(() => {
    const c = getC(req.id);
    if (!fullAccess(u, c)) throw new Error('No access');
    if (c.outcome !== 'Academy booked' || !c.academy_date) throw new Error('They aren\'t booked onto the Academy.');
    if (!c.academy_confirmed_at) { c.academy_confirmed_at = nowStr(); writeRow('Candidates', c); log(u, 'day1_confirmed', c.id, 'replied Yes'); }
    return shape(c, u);
  });
}
/** Day 1 results (Angad, 27 Oct: what the team marks up on the printed list and brings him on Tuesday morning): how many
 *  started of everyone booked, FR / HF, who didn't continue after the day, starts by booker ("Office" for admins and the
 *  office team), and why the rest didn't start. Counted the same way as the Day 1 tab's results card (d1Results there). */
function isOffice(name, id) { const b = id ? userById(id) : null; return !!(b && isAdmin(b)) || (CONFIG.OFFICE_BOOKERS || []).some(n => normName(n) === normName(name)); }
function day1Results(date) {
  const l = readTable('Candidates').filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected' && c.admin_status !== 'pending' && c.academy_date === date);
  const started = l.filter(c => c.day1_status === 'arrived'), by = {};
  started.forEach(c => { const k = !c.booker_name ? 'No booker' : isOffice(c.booker_name, c.booker_id) ? 'Office' : String(c.booker_name).split(' ')[0]; by[k] = (by[k] || 0) + 1; });
  const rest = l.filter(c => c.day1_status !== 'arrived' && c.day1_status !== 'dropped');
  return { date: date, booked: l.length, started: started.length, fr: started.filter(c => campaignOf(c) === 'FR').length, hf: started.filter(c => campaignOf(c) === 'HF').length, tmm: started.filter(c => campaignOf(c) === 'TMM').length,
    left: started.filter(c => c.day1_left_at).length, dropped: l.filter(c => c.day1_status === 'dropped').length,
    noShow: rest.filter(c => c.day1_status === 'no_show' || c.academy_confirmed_at).length, notConfirmed: rest.filter(c => c.day1_status !== 'no_show' && !c.academy_confirmed_at).length,
    byBooker: Object.keys(by).map(k => [k, by[k]]).sort((a, b) => b[1] - a[1] || (a[0] === 'Office' ? -1 : b[0] === 'Office' ? 1 : a[0].localeCompare(b[0]))) };
}
function day1ResultsText(x) {
  const not = [x.dropped ? x.dropped + ' dropped out' : '', x.notConfirmed ? x.notConfirmed + ' didn\'t confirm' : '', x.noShow ? plural(x.noShow, 'no-show') : ''].filter(String);
  return { title: '🎓 Day 1 ' + longDate(x.date).split(' ').slice(0, 3).join(' ') + ': ' + x.started + ' of ' + x.booked + ' started',
    body: 'FR ' + x.fr + ' · HF ' + x.hf + (x.tmm ? ' · TMM ' + x.tmm : '') + (x.left ? ' · ' + x.left + ' didn\'t continue' : '') + '\n' + x.byBooker.map(b => b[0] + ' ' + b[1]).join(' · ') + (not.length ? '\nDidn\'t start: ' + not.join(', ') : '') };
}
/** The morning after a Day 1 (CONFIG.D1_RESULTS_TIME): the results to the admins, once. Tap → the Day 1 tab. */
function maybeDay1Results() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16), day = addDays(today, -1);
  if (hm < (CONFIG.D1_RESULTS_TIME || '09:00') || hm > '20:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('D1_RESULTS', day)) return;  // claimed (and saved) before anything goes out
  if (day < (CONFIG.D1_RESULTS_FROM || '')) return;
  const x = day1Results(day);
  if (!x.booked) return;
  const t = day1ResultsText(x);
  notify(usersAll().filter(u => truthy(u.active) && isAdmin(u)), t.title, t.body, 'academy');
}

/** 18:00 the evening before an Academy day: each booker gets their starters (✅ confirmed / ⏳ not yet), admins the full count.
 *  Nobody starting tomorrow = no message. Tapping it opens the Day 1 list. */
function maybeAcademyBriefing() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.DIGEST_TIME || hm > '20:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('ACADEMY_BRIEF', today)) return;  // claimed (and saved) before anything goes out
  const tomorrow = addDays(today, 1);
  const rows = readTable('Candidates').filter(c => c.outcome === 'Academy booked' && c.academy_date === tomorrow && c.admin_status !== 'rejected' && c.admin_status !== 'pending' &&
    c.day1_status !== 'dropped');
  if (!rows.length) return;
  const tag = c => c.full_name.split(' ')[0] + (c.academy_confirmed_at ? ' ✅' : ' ⏳');
  const by = {};
  rows.forEach(c => { if (c.booker_id) (by[c.booker_id] = by[c.booker_id] || []).push(c); });
  Object.keys(by).forEach(id => {
    const b = userById(id), list = by[id], not = list.filter(c => !c.academy_confirmed_at);
    if (b) notify([b], whose(b, '🎓 Tomorrow\'s BA Academy: ' + plural(list.length, 'starter') + (truthy(b.active) ? ' of yours' : '')), list.map(tag).join(', ') +
      (not.length ? '\n⏳ Not confirmed: ' + firstNames(not) + '. Send a reminder now.' : '\nAll confirmed 🔥'), 'academy');
  });
  const not = rows.filter(c => !c.academy_confirmed_at);
  notify(usersAll().filter(x => isAdmin(x) && truthy(x.active)), '🎓 Tomorrow: ' + plural(rows.length, 'starter') + ' expected · ' + (rows.length - not.length) + ' confirmed',
    not.length ? '⏳ Not confirmed: ' + firstNames(not, 8) : 'Everyone has confirmed 🔥', 'academy');
}

/** DAY1_REMIND_TIME on an Academy day: Jess (LINK) / Rubal (JUSS) get "N starters to remind today". Tapping it opens the Day 1 tab
 *  with the send list ready. Nobody starting today, or everyone already reminded = no message. */
function maybeDay1Reminder() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.DAY1_REMIND_TIME || hm > '16:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('DAY1_REMINDED', today)) return;  // claimed (and saved) before anything goes out
  const rows = readTable('Candidates').filter(c => c.outcome === 'Academy booked' && c.academy_date === today && c.admin_status !== 'rejected' && c.admin_status !== 'pending' &&
    !c.day1_status && String(c.day1_reminded_at).slice(0, 10) !== today);
  const team = thanksTeam(), byUser = {};
  Object.keys(team).forEach(co => {
    const t = team[co]; if (!t.id) return;
    const mine = rows.filter(c => thanksCo(c) === co);
    if (mine.length) (byUser[t.id] = byUser[t.id] || []).push.apply(byUser[t.id], mine);
  });
  Object.keys(byUser).forEach(id => {
    const list = byUser[id], not = list.filter(c => !c.academy_confirmed_at);
    notify([userById(id)], '🎓 Day 1 today: ' + plural(list.length, 'starter') + ' to remind', list.map(c => c.full_name.split(' ')[0] + (c.academy_confirmed_at ? ' ✅' : ' ⏳')).join(', ') +
      (not.length ? '\n⏳ Not confirmed yet: ' + firstNames(not) + '.' : '') + '\nTap to send the reminders in one go.', 'remind');
  });
}
// ───────────────────────── BOOKING A PRESENTATION, straight after the call (Angad, 23 Oct) ─────────────────────────
// Jess, Rubal and Angad call the applicants (Teamtailor CVs, all JUSS), book them into a 10:00 presentation in the app, and send
// the confirmation from their own WhatsApp. The evening before, whoever booked them gets "N to remind for tomorrow"; anyone who
// hasn't checked in by 10:30 "didn't come" (a "sorry we missed you" + rebook). At check-in their mobile finds the booking.
const BOOK_SOURCES = ['Teamtailor', 'Indeed', 'Website', 'Referral', 'Other'];  // "Website" (20 Nov): the Apply form on jussmarketing.co.uk (WEB_SOURCE)
function bookTeam() {
  const list = (CONFIG.BOOK_TEAM || []).map(e => String(e).toLowerCase()), emails = list.filter(e => e.indexOf('@') >= 0), names = list.filter(e => e.indexOf('@') < 0).map(normName);
  return usersAll().filter(x => truthy(x.active) && (emails.indexOf(String(x.email).toLowerCase()) >= 0 || names.indexOf(normName(x.name)) >= 0)).map(x => ({ id: x.id, name: x.name }));
}
/** Whoever has the office phone and sends Megan's (CONFIG.HYRRE.MANAGER, by name: Christie Zammit from 5 Nov to 2 Dec 2026; Renzy Mendes from 3 Dec). */
function isHyrreManager(u) { return !!u && !!CONFIG.HYRRE.MANAGER && normName(u.name) === normName(CONFIG.HYRRE.MANAGER); }
/** Whoever manages Megan, while they're switched on. Only they send Megan's messages, from the office phone (Angad, 9 Nov: Rubal sent
 *  one signed Megan from her own phone, "it confuses somebody"). Nobody on: everyone on the booking team sends them, as before. */
function hyrreSender() { return usersAll().filter(u => truthy(u.active) && isHyrreManager(u))[0] || null; }
function canBook(u) { return !!u && bookTeam().some(t => t.id === u.id); }
/** Every other booker and presenter books their own (Angad, 17 Dec 2026): their own Book Appts tab, with only the bookings they made.
 *  Admins stay as they are (the booking team sees everyone's; an admin who isn't on it has no Book Appts). */
function ownBook(u) { if (!u) return false; const r = rolesOf(u); return truthy(u.active) && !isAdmin(u) && !canBook(u) && (r.indexOf('booker') >= 0 || r.indexOf('presenter') >= 0); }
function bookAny(u) { return canBook(u) || ownBook(u); }
/** Named to see the Hyrre and Indeed appointments' status (CONFIG.BOOK_VIEW) without being on the booking team (Satpal): Book Appts to
 *  look at only. Everyone's bookings as the booking team sees them (the tiles, the From table, each person's status, Hyrre's last pull,
 *  the PDF), and nothing to do there: booking, sending, confirming, cancelling and the website applicants stay the booking team's
 *  (saveBooking, bookingAction and applicantAction refuse them as before). Admins only, switched on: the list carries candidates'
 *  mobiles, which an admin sees anyway, so a name there that isn't an admin's gets nothing. */
function bookView(u) { return !!u && truthy(u.active) && isAdmin(u) && !canBook(u) && (CONFIG.BOOK_VIEW || []).some(n => namedAs(u, n)); }
/** Sees the office's Book Appts: the booking team, and whoever is named to look (bookView). */
function bookSee(u) { return canBook(u) || bookView(u); }
/** Theirs to see and change: the booking team, everyone's; anyone else, only what they booked. */
function bookMine(u, b) { return canBook(u) || (ownBook(u) && b.booked_by_id === u.id); }
const BOOK_NOT_YOURS = 'That booking isn\'t yours.';  // no "ask the office": a BA's recruitment is their own, nothing goes back to the support team (Angad, 17 Dec)
function bookOut(b) { const o = Object.assign({}, b); delete o._row; return o; }
function getBooking(id) {
  const r = rowOfId('Bookings', id);
  if (!r) throw new Error('Booking not found');
  return readRow('Bookings', r);
}
/** Bookings from a week ago onwards (cancelled ones left off): the Today page's "Expected today", "Coming up" and "Didn't come". */
function bookingList(req, u) {
  if (!bookAny(u) && !bookView(u)) return { items: [] };
  const from = addDays(weekEnding(todayStr()), -13);  // last week's Monday: Book Appts goes back a week, day by day or the whole week
  // Booked before CONFIRM existed (23 Oct), or from Hyrre before our reminders went to them too (30 Oct): give them their page now
  // …and before the short link (12 Nov): give them their code
  const noPage = b => b.status === 'booked' && (!b.confirm_token || !b.short_code);
  if (readTable('Bookings').some(b => noPage(b) && b.slot_date >= from)) {
    withLock(() => {
      delete MEMO.Bookings;
      const rows = readTable('Bookings'), taken = bookCodes(rows);
      rows.filter(noPage).forEach(b => { if (!b.confirm_token) b.confirm_token = token().slice(0, 24); if (!b.short_code) b.short_code = bookCode(taken); writeRow('Bookings', b); });
    });
  }
  // A booker or presenter (ownBook): only the ones they booked, so nobody else's candidates or mobiles (17 Dec).
  // The booking team: everyone's, but the BAs' own only for an app that knows what they are (req.ba): a phone still on the version from
  // before would list them as the office's, with the office's wording and a send button on each
  const team = bookSee(u);  // …and whoever is named to look (bookView): what the booking team sees
  return { items: readTable('Bookings').filter(b => b.status !== 'cancelled' && b.slot_date >= from && (team ? !!req.ba || !truthy(b.ba) : bookMine(u, b))).map(bookOut) };
}
/** The open booking a check-in on this mobile belongs to: the one nearest today (they may come on another day than booked). */
function bookingFor(mobile, today, name) {
  const open = readTable('Bookings').filter(b => b.status === 'booked'), near = b => Math.abs(daysBetween(today, b.slot_date));
  const byMobile = open.filter(b => b.mobile === mobile && b.slot_date >= addDays(today, -14) && b.slot_date <= addDays(today, 60))
    .sort((a, b) => near(a) - near(b) || a.slot_date.localeCompare(b.slot_date))[0];
  if (byMobile || !name) return byMobile || null;
  // Typed another number than the one on their booking (a second phone, a typo at booking): today's booking under the same
  // name (or near enough, nameNear), if it's the only one (Angad, 26 Oct: "make sure booked appointments go on the list properly")
  const same = open.filter(b => b.slot_date === today && nameNear(bookingName(b), name));
  return same.length === 1 ? same[0] : null;
}
/** The same person, as Hyrre's caller or the booker heard their name: the same letters, or the same surname with the first
 *  names equal to a letter or two ("Sitar Iqbal" / "Sitara Iqbal", "Beni" / "Benie"; not "Priya" / "Priyanka"). 30 Oct: Sitara
 *  came, picked Megan, and her booking stayed "didn't come" because Hyrre had her as Sitar under another mobile. */
/** A typo fix, not a different person: the two names are within two letters of each other ("Fiza Iqbal" / "Fiza Iqbaal"). */
function closeSpelling(a, b) {
  const s = normName(a), t = normName(b);
  if (!s || !t) return false;
  if (Math.abs(s.length - t.length) > 2) return false;
  const d = [];
  for (let i = 0; i <= s.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= t.length; j++) d[0][j] = j;
  for (let i = 1; i <= s.length; i++) for (let j = 1; j <= t.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
  return d[s.length][t.length] <= 2;
}
function nameNear(a, b) {
  const key = s => String(s || '').toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ').trim();
  const ka = key(a), kb = key(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const wa = ka.split(' '), wb = kb.split(' ');
  if (wa.length < 2 || wb.length < 2 || wa[wa.length - 1] !== wb[wb.length - 1]) return false;
  const fa = wa[0], fb = wb[0], n = Math.min(fa.length, fb.length);
  return n >= 3 && Math.abs(fa.length - fb.length) <= 2 && fa.slice(0, n) === fb.slice(0, n);
}
/** A booking still "booked" though they came: they checked in that day under another mobile and a name heard a little
 *  differently (nameNear), or their booking only reached J&L after they were in the room (approved in Hyrre after the morning
 *  pull). The booking becomes came and the check-in points at it; who booked the check-in never changes (Angad, 27 Oct).
 *  From the 10:30 "didn't come" and every Hyrre pull, for the days in the window. */
function linkLateCheckins(from, to) {
  delete MEMO.Bookings; delete MEMO.Candidates;  // always called with the lock held: read both fresh, so a rating or a CONFIRM saved a moment ago isn't written back over (23 Dec 2026)
  const open = readTable('Bookings').filter(b => b.status === 'booked' && b.slot_date >= from && b.slot_date <= to);
  if (!open.length) return 0;
  const days = {}; open.forEach(b => { days[b.slot_date] = true; });
  const taken = {}; readTable('Bookings').forEach(b => { if (b.candidate_id) taken[b.candidate_id] = true; });
  const ins = readTable('Candidates').filter(c => days[c.attended_date] && !taken[c.id] && !c.booking_id);
  let n = 0;
  open.forEach(b => {
    const hits = ins.filter(c => c.attended_date === b.slot_date && !taken[c.id] && (c.mobile === b.mobile || nameNear(c.full_name, bookingName(b))));
    if (hits.length !== 1) return;  // two could be them: no guessing
    const c = hits[0];
    b.status = 'came'; b.candidate_id = c.id; b.came_at = c.created_at; b.updated_at = nowStr(); writeRow('Bookings', b); taken[c.id] = true;
    c.booking_id = b.id; if (!c.booking_note) c.booking_note = b.notes || ''; writeRow('Candidates', c);
    log(null, 'booking_came', c.id, 'booked by ' + b.booked_by + ' for ' + b.slot_date + ' (linked later: ' + (c.mobile === b.mobile ? 'same mobile' : 'checked in as ' + c.full_name + ', booked as ' + bookingName(b)) + ')');
    n++;
  });
  if (n) { delete MEMO.Bookings; delete MEMO.Candidates; }
  return n;
}
/** Check-in page: their mobile → "Found your booking: today 10:00, booked by Jess Grace" (who booked them, nothing about them). */
function bookingByMobile(req) {
  const m = normMobile(req.mobile), today = todayStr();
  const b = m ? readTable('Bookings').filter(x => x.status === 'booked' && x.mobile === m && x.slot_date === today)[0] : null;
  const u = b ? userById(b.booked_by_id) : null;
  return b && u ? { found: true, booker_id: u.id, booker_name: u.name, booker_company: u.company, company: b.company, time: b.slot_time } : { found: false };
}
/** The short link's code (…/b/<code>, Angad 12 Nov: one short link as the last line of the message, shown by WhatsApp as a card).
 *  Random, so it says nothing about them: no name, mobile or day in it. 8 characters from 31 (no 0/o, 1/l/i) = 850 billion codes,
 *  so nobody finds a live one by guessing. taken: the codes in use (the new one is added to it). */
const BOOK_CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789', BOOK_CODE_LEN = 8;
function bookCodes(rows) { const o = {}; rows.forEach(b => { if (b.short_code) o[b.short_code] = true; }); return o; }
function bookCode(taken) {
  for (let i = 0; i < 20; i++) {
    const hex = token();
    let s = '';
    for (let j = 0; j < BOOK_CODE_LEN; j++) s += BOOK_CODE_CHARS.charAt(parseInt(hex.substr(j * 4 + 20, 4), 16) % BOOK_CODE_CHARS.length);
    if (!taken[s]) { taken[s] = true; return s; }
  }
  throw new Error('Couldn\'t make their booking link. Try again.');
}
/** Their "You're booked in" page (booked.html?t=…, or the short link …/b/<code>): only what the page shows, nothing else about them. */
function bookingByToken(t) {
  const s = String(t || '');
  // The long link's token (24 characters), or the short link's code (…/b/<code>, BOOK_CODE_LEN characters)
  const b = s.length >= 16 ? readTable('Bookings').filter(x => x.confirm_token === s)[0]
    : s.length === BOOK_CODE_LEN ? readTable('Bookings').filter(x => x.short_code === s)[0] : null;
  if (!b || b.status === 'cancelled') throw new Error('This link has expired. Message the person who booked you and they\'ll sort it.');
  if (b.status === 'no_show') throw new Error('That day has passed and you\'ve been rebooked: your newest message has your new day and its own CONFIRM link.');
  return b;
}
function bookingInfo(req) {
  const b = bookingByToken(req.t), u = userById(b.booked_by_id);
  return { first_name: b.first_name, slot_date: b.slot_date, slot_time: b.slot_time || CONFIG.BOOK_TIME, company: b.company || CONFIG.BOOK_CO,
    confirmed_at: b.confirmed_at, came: b.status === 'came', over: b.status === 'booked' && bookingOver(b), booker: u ? u.name.split(' ')[0] : '', today: todayStr(),
    // A BA's (17 Dec): the Indeed account they applied to is the only name on the page, and they come in at 9:50
    ba: truthy(b.ba), account: truthy(b.ba) ? b.account || '' : '', arrive: truthy(b.ba) ? CONFIG.BA_ARRIVE_TIME : '' };
}
/** They tapped 🔒 Confirm I'm coming: confirmed in the app, and whoever booked them hears about it (once). */
function confirmBooking(req) {
  const b = withLock(() => {
    delete MEMO.Bookings;
    const x = bookingByToken(req.t);
    // A day that's been and gone can't be confirmed (11 Nov: "You're locked in. See you Monday" the day after they missed it)
    if (!x.confirmed_at && x.status === 'booked' && bookingOver(x)) throw new Error(BOOK_GONE);
    if (!x.confirmed_at && x.status === 'booked') { x.confirmed_at = nowStr(); x.confirmed_by = 'CONFIRM'; x.updated_at = nowStr(); writeRow('Bookings', x); x._new = true; }
    return x;
  });
  if (b._new) {
    log(null, 'booking_confirmed', b.candidate_id || '', b.first_name + ' ' + b.last_name + ' · ' + b.slot_date);
    notify([userById(b.booked_by_id)], '✅ ' + b.first_name + ' confirmed ' + DAYS_LONG[weekday(b.slot_date)] + '\'s presentation',
      bookingName(b) + ' tapped CONFIRM for ' + longDate(b.slot_date) + ' at ' + (truthy(b.ba) ? ampmOf(CONFIG.BA_ARRIVE_TIME) : b.slot_time || CONFIG.BOOK_TIME) + '.', 'book');
  }
  return { confirmed_at: b.confirmed_at };
}
const BOOK_GONE = 'That day has been and gone. Reply to the message you were sent and we\'ll book you another day.';
function bookingName(b) { return (b.first_name + ' ' + (b.last_name || '')).trim(); }
/** Their presentation is over: an earlier day, or today from BOOK_MISSED_TIME ("didn't come"). */
function bookingOver(b) { const now = nowStr(); return b.slot_date < now.slice(0, 10) || (b.slot_date === now.slice(0, 10) && now.slice(11, 16) >= CONFIG.BOOK_MISSED_TIME); }
/** New booking, or a booking moved to another day (its messages start again: the new day needs confirming).
 *  rebook_of: they missed one; it stays as a no-show and this is a new booking. */
function saveBooking(req, u) {
  if (!bookAny(u)) throw new Error('Presentations are booked by ' + (orList(bookTeam().map(t => t.name.split(' ')[0])) || 'the booking team') + '.');
  const f = req.booking || {}, today = todayStr(), own = !canBook(u);  // own: a booker or presenter booking their own (17 Dec)
  const first = cleanName(f.first_name), last = cleanName(f.last_name), mobile = normMobile(f.mobile), day = String(f.slot_date || '');
  if (!first) throw new Error('Add their first name.');
  if (!mobile) throw new Error('Add a valid UK mobile (07…).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < today) throw new Error('Pick the day of their presentation.');
  if (weekday(day) === 0 || weekday(day) === 6) throw new Error('Presentations are Monday to Friday.');
  if (day > addDays(today, 60)) throw new Error('That\'s more than 2 months away.');
  if (officeClosed(day)) throw new Error('The office is closed on ' + longDate(day) + '. Pick another day.');  // everyone: the booking team and the Indeed sessions too (23 Dec 2026)
  const source = BOOK_SOURCES.indexOf(f.source) >= 0 ? f.source : BOOK_SOURCES[0];
  const notes = String(f.notes || '').trim().slice(0, 300);
  return withLock(() => {
    if (f.id) {
      const b = getBooking(f.id);
      if (!bookMine(u, b)) throw new Error(BOOK_NOT_YOURS);
      if (b.hyrre_id) throw new Error(HYRRE_OWNS);
      if (b.status !== 'booked') throw new Error(b.status === 'came' ? 'They\'ve already checked in.' : 'This booking was cancelled.');
      const moved = b.slot_date !== day;
      // Where they applied stays unless one is picked (Megan's rebooks are "Hirematic", which isn't one of the chips)
      Object.assign(b, { first_name: first, last_name: last, mobile: mobile, source: BOOK_SOURCES.indexOf(f.source) >= 0 ? f.source : b.source || source, notes: notes, slot_date: day, updated_at: nowStr() });
      if (truthy(b.ba) && f.account !== undefined) b.account = baAccountFor(b.booked_by_id, f.account);  // a BA's: which Indeed account they applied to
      if (moved) ['confirm_at', 'confirm_by', 'confirm_via', 'confirmed_at', 'confirmed_by', 'remind_at', 'remind_by', 'remind_via', 'missed_at', 'missed_by', 'missed_via', 'nudged_at'].forEach(k => { b[k] = ''; });
      writeRow('Bookings', b);
      log(u, moved ? 'booking_moved' : 'booking_edited', '', first + ' ' + last + ' → ' + day);
      return bookOut(b);
    }
    const open = readTable('Bookings').filter(x => x.status === 'booked' && x.mobile === mobile && x.slot_date >= today && x.id !== f.rebook_of)[0];
    // Someone else's (a booker booking their own can't see it): no day or name, just who to ask
    if (open && !bookMine(u, open)) throw new Error('They\'re already booked in by someone else, and the first booking stands. They can\'t be booked twice.');
    if (open) throw new Error('Already booked for ' + longDate(open.slot_date) + ' (by ' + open.booked_by.split(' ')[0] + '). Open their booking to change the day.');
    const old = f.rebook_of ? getBooking(f.rebook_of) : null;
    if (old && !bookMine(u, old)) throw new Error(BOOK_NOT_YOURS);
    // Megan's no-show rebooked here (Angad, 30 Oct: Rubal "can't do anything for Megan's appointments"): still Megan's, from
    // where they applied, and ours from now on. Hyrre isn't told: "let it do what it does", J&L is the extra layer
    // …and so is a rebook of that rebook (11 Nov: the second one became the sender's, "Teamtailor", and every phone could send it)
    const hy = !!(old && (old.hyrre_id || hyrreRootOf(old, readTable('Bookings'))));
    if (old && old.hyrre_id && old.status === 'booked' && !bookingOver(old)) throw new Error(HYRRE_OWNS);
    if (old && old.status === 'booked') { old.status = 'no_show'; old.updated_at = nowStr(); writeRow('Bookings', old); }
    // Booked from the website's list (Book Appts → 🌐 Website applicants, 20 Nov): where they applied is the website, and they leave
    // that list. Booked from the form instead: anyone still on the list under that mobile leaves it too (the form's source stays)
    const ap = old ? null : webOpenFor(own ? '' : f.applicant_id, mobile), web = !!ap && !!f.applicant_id && ap.id === f.applicant_id;
    // Applied for another office (Cardiff, 29 Dec): never booked into this one by a single tap, nor from a phone still on the app
    // from before their row said so. The form opened from their row says it itself (city_ok): they've agreed to come here instead
    if (web && webAway(ap) && !truthy(f.city_ok)) throw new Error(ap.first_name + ' applied for ' + ap.city + ', not ' + CONFIG.WEB.HOME + '. Close the app and open it again: their row says what to do.');
    const cr = hy ? null : bookCredit(u, web ? WEB_SOURCE : source);  // the Indeed sessions' bookings from Angad's login are Jess's (16 Dec)
    // A BA's missed booking rebooked by the office: still the BA's, with their account (unless they've left)
    const baKeep = !own && !!old && truthy(old.ba) && truthy((userById(old.booked_by_id) || {}).active);
    const b = appendRow('Bookings', {
      id: uid(), created_at: nowStr(), booked_by_id: hy || baKeep ? old.booked_by_id : cr.id, booked_by: hy || baKeep ? old.booked_by : cr.name, first_name: first, last_name: last, mobile: mobile,
      source: hy ? old.source : web ? WEB_SOURCE : source, notes: notes, slot_date: day, slot_time: CONFIG.BOOK_TIME, company: own ? (old && old.company) || (u.company === 'LINK' || u.company === 'JUSS' ? u.company : CONFIG.BOOK_CO) : ap && ap.site === 'LINK' && !hy ? CONFIG.WEB.SITES.link.co : bookCompany(hy ? null : old, source, notes), status: 'booked', confirm_token: token().slice(0, 24),
      rebook_of: old ? old.id : '', no_whatsapp: old ? old.no_whatsapp : '', updated_at: nowStr(), short_code: bookCode(bookCodes(readTable('Bookings'))),
      // A BA's own (17 Dec): marked, so their messages, page, 22:00 alert and 9:50 follow; a rebook keeps the account they applied to
      ba: own || baKeep ? 'TRUE' : '', account: own || baKeep ? baAccountFor(baKeep ? old.booked_by_id : u.id, f.account) || (old ? old.account || '' : '') : '',
    });
    if (ap) { Object.assign(ap, { status: 'booked', booking_id: b.id, closed_at: '', closed_by: '', closed_why: '', updated_at: nowStr() }); writeRow('Applicants', ap); }
    log(u, old ? 'booking_rebooked' : 'booking', '', first + ' ' + last + ' → ' + day + (web ? ' (from the website)' : '') + (baKeep ? ' (still ' + old.booked_by + '\'s)' : cr && cr.id !== u.id ? ' (credited to ' + cr.name + ')' : ''));
    return bookOut(b);
  });
}
/** Whose applicant a new booking is, so which company every message to them is from. JUSS's, except someone who applied to Link
 *  Marketing's own Indeed ad (Angad, 16 Dec 2026, on Link's Indeed account: Jess sends theirs "from the app from Link marketing"):
 *  booked as "Indeed" with the note "Indeed · Link … job". Only that note, so "sent her the link" in someone's notes doesn't count.
 *  A rebook stays with the company it was booked for. A BA's own booking (17 Dec) is always in the BA's company instead (saveBooking),
 *  so a LINK booker's candidate still joins LINK (a check-in takes the booking's company), and their Maps pin is LINK's. */
function bookCompany(old, source, notes) {
  if (old && old.company) return old.company;
  return source === 'Indeed' && /^\s*indeed\s*[·\-–:]\s*link\b/i.test(notes) ? 'LINK' : CONFIG.BOOK_CO;
}
/** Once (Angad, 16 Dec 2026): the ones from Link's own Indeed ad booked before bookCompany went live were saved as JUSS's. They become
 *  LINK's, and so does anyone who has checked in from one. Never before 16 Dec, so the test runs' days aren't touched. */
function linkIndeedCompany() {
  if (todayStr() < '2026-12-16') return;
  const p = PropertiesService.getScriptProperties();
  if (p.getProperty('LINK_INDEED_COMPANY')) return;
  withLock(() => {
    if (p.getProperty('LINK_INDEED_COMPANY')) return;
    const ids = {}, rows = readTable('Bookings').filter(b => b.company !== 'LINK' && !b.hyrre_id && b.slot_date >= '2026-12-14' && bookCompany(null, b.source, b.notes) === 'LINK');
    rows.forEach(b => { b.company = 'LINK'; b.updated_at = nowStr(); writeRow('Bookings', b); ids[b.id] = 1; });
    const came = readTable('Candidates').filter(c => c.booking_id && ids[c.booking_id] && c.brand === 'JUSS');
    came.forEach(c => { c.brand = 'LINK'; writeRow('Candidates', c); });
    if (rows.length) log({ name: 'App' }, 'booking_edited', '', rows.length + ' from Link\'s own Indeed ad: JUSS → LINK (' + rows.map(b => bookingName(b)).join(', ') + ')');
    p.setProperty('LINK_INDEED_COMPANY', nowStr() + ' · ' + rows.length + ' bookings, ' + came.length + ' check-ins');
  });
}
/** Who a new booking is credited to: a CONFIG.BOOK_CREDIT rule for who booked it and where they applied (the Indeed sessions book
 *  from Angad's login, and theirs are Jess's: Angad, 16 Dec 2026), else whoever booked it. Nobody switched off is ever credited. */
function bookCredit(u, source) {
  const r = (CONFIG.BOOK_CREDIT || []).filter(x => namedAs(u, x.by) && normName(x.source) === normName(source) && !(x.since && todayStr() < x.since))[0];
  return (r && usersAll().filter(x => truthy(x.active) && namedAs(x, r.to))[0]) || u;
}
/** The Indeed account a BA's candidate applied to, as Indeed shows it ("Skye Promotions"): one line, 60 characters. */
function baAccount(s) { return String(s || '').replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
/** The Indeed accounts a BA has booked from, newest first (their form offers them as one tap). */
function baAccounts(u) {
  const seen = {}, out = [];
  readTable('Bookings').filter(b => b.booked_by_id === u.id && b.account).reverse().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))  // newest saved first, also within a minute
    .forEach(b => { const k = b.account.toLowerCase(); if (!seen[k] && out.length < 8) { seen[k] = 1; out.push(b.account); } });
  return out;
}
/** The account as this BA has it already, if they've booked from it before in other capitals or spacing ("skye  promotions" →
 *  "Skye Promotions"): a BA's AI types it each time, and one account must stay one account. A different name stays different. */
function baAccountFor(id, s) {
  const a = baAccount(s), key = x => String(x).toLowerCase().replace(/[^a-z0-9]+/g, '');
  if (!a) return '';
  const had = readTable('Bookings').filter(b => b.booked_by_id === id && b.account && key(b.account) === key(a)).pop();
  return had ? had.account : a;
}
function officeClosed(day) { return (CONFIG.CLOSED_DAYS || []).indexOf(day) >= 0; }
/** BA Academy's break that a day falls in (CONFIG.ACADEMY_BREAKS), else null; and what to say when a Day 1 is asked for inside one. */
function academyBreak(day) { return (CONFIG.ACADEMY_BREAKS || []).filter(b => day >= b.from && day <= b.to)[0] || null; }
function academyBreakMsg(b) { return 'BA Academy is on a break from ' + longDate(b.from) + ' to ' + longDate(b.to) + '. Day 1s start again on ' + longDate(addDays(b.to, 1)) + '.'; }
/** act: sent (kind confirm · remind · missed, via whatsapp · sms) · yes (they replied YES) · cancel. */
function bookingAction(req, u) {
  if (!bookAny(u)) throw new Error('Only the booking team can do that.');
  const via = req.via === 'sms' ? 'sms' : 'whatsapp';
  if (['sent', 'yes', 'cancel'].indexOf(req.act) < 0 || (req.act === 'sent' && ['confirm', 'remind', 'missed'].indexOf(req.kind) < 0)) throw new Error('Unknown action');
  return withLock(() => {
    const b = getBooking(req.id);
    if (!bookMine(u, b)) throw new Error(BOOK_NOT_YOURS);
    // Hyrre's: our reminder and "sorry we missed you" (signed Megan) and their yes, nothing else (Angad, 30 Oct)
    if (b.hyrre_id && !(req.act === 'yes' || (req.act === 'sent' && (req.kind === 'remind' || req.kind === 'missed')))) throw new Error(HYRRE_OWNS);
    if (b.hyrre_id && req.kind === 'missed' && !bookingOver(b)) throw new Error('Their presentation isn\'t over yet.');
    if (req.act === 'sent') {
      b[req.kind + '_at'] = nowStr(); b[req.kind + '_by'] = u.name; b[req.kind + '_via'] = via;
      if (via === 'sms') b.no_whatsapp = 'TRUE';  // not on WhatsApp: their next message goes by text too
    }
    if (req.act === 'yes' && !b.confirmed_at) { b.confirmed_at = nowStr(); b.confirmed_by = u.name; }
    if (req.act === 'cancel') { if (b.status !== 'booked') throw new Error('Only a booking still to come can be cancelled.'); b.status = 'cancelled'; webBack(b); }
    b.updated_at = nowStr();
    writeRow('Bookings', b);
    log(u, 'booking_' + (req.act === 'sent' ? via + '_' + req.kind : req.act), b.candidate_id || '', b.first_name + ' ' + b.last_name + ' · ' + b.slot_date);
    return bookOut(b);
  });
}
/** BOOK_REMIND_TIME the evening before (Sunday for Monday's): whoever booked them gets "📲 N to remind for tomorrow". */
function maybeBookingReminders() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BOOK_REMIND_TIME || hm > '21:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('BOOK_REMINDED', today)) return;  // claimed (and saved) before anything goes out
  const tomorrow = addDays(today, 1);
  // Hyrre's too (Angad, 30 Oct): the ones the pulls have brought in so far
  // A BA's own bookings have their own alert at 22:00 (maybeBaReminders)
  const rows = readTable('Bookings').filter(b => b.status === 'booked' && b.slot_date === tomorrow && String(b.remind_at).slice(0, 10) !== today && !truthy(b.ba));
  remindAlerts(rows, 'tomorrow', tomorrow);
}
/** BA_REMIND_TIME (22:00) the night before, Sunday for Monday's: a BA (a booker or presenter booking their own) gets "📲 N to remind for
 *  tomorrow" for theirs (Angad, 17 Dec 2026: "Their last confirmation message should go at 10 p.m. the night before. Put that as a rule").
 *  Anyone booked that evening is in it; anyone already reminded today isn't. The office's 18:00 alert is unchanged. */
function maybeBaReminders() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BA_REMIND_TIME) return;
  if (!claim('BOOK_BA_REMINDED', today)) return;  // claimed (and saved) before anything goes out
  const tomorrow = addDays(today, 1);
  remindAlerts(readTable('Bookings').filter(b => b.status === 'booked' && b.slot_date === tomorrow && String(b.remind_at).slice(0, 10) !== today && truthy(b.ba)), 'tomorrow', tomorrow);
}
/** Whoever has the office phone, once the reminders are theirs alone (CONFIG.REMIND_OFFICE_FROM). Nobody named for the office phone, or
 *  before that day: null, and each booking's alert goes to whoever booked it. */
function remindOffice(day) { const f = CONFIG.REMIND_OFFICE_FROM; return f && day >= f ? hyrreSender() : null; }
/** "📲 N to remind for tomorrow" to whoever booked them, signed by them. Megan's go to whoever has the office phone, signed Megan (nobody
 *  named for it: Rubal and Jess, notify). From REMIND_OFFICE_FROM every other booking that isn't a BA's own counts as the office login's
 *  too: one alert for all of them, to that login only (Angad, 17 Dec 2026: "Only the Office login should get the alert to send
 *  reminders"). A BA's own stay the BA's. */
function remindAlerts(rows, when, day) {
  const by = {}, megan = CONFIG.HYRRE.BOOKER.split(' ')[0], office = remindOffice(todayStr());
  rows.forEach(b => { const k = office && !truthy(b.ba) && b.booked_by_id !== HYRRE_BOOKER_ID ? office.id : b.booked_by_id; (by[k] = by[k] || []).push(b); });
  Object.keys(by).forEach(id => {
    const list = by[id], hy = id === HYRRE_BOOKER_ID, mgr = hy ? hyrreSender() : null;
    // Megan's go to whoever sends them (the office phone); with nobody named for it (since 2 Dec), to Rubal and Jess
    // A BA's own people are told 9:50 (the presentation is still BOOK_TIME)
    notify([mgr || userById(id)], '📲 ' + list.length + (hy ? ' of ' + megan + '\'s' : '') + ' to remind for ' + when, DAYS_LONG[weekday(day)] + '\'s ' +
      (list.every(b => truthy(b.ba)) ? ampmOf(CONFIG.BA_ARRIVE_TIME) + ' interviews: ' : CONFIG.BOOK_TIME + ' presentation: ') +
      list.map(b => b.first_name + (b.confirmed_at ? ' ✅' : ' ⏳')).join(', ') + '. Tap to send the reminders, signed ' + (hy ? megan : 'by you') + '.', 'bookrem');
  });
}
// ───── A BA's own bookings: the alerts that keep them on top of their own recruitment (Angad, 17 Dec 2026) ─────
// Each goes to the BA who booked them and to nobody else: the office isn't asked to chase, send or rebook a BA's people.
function baEach(rows, fn) {
  const by = {};
  rows.forEach(b => { (by[b.booked_by_id] = by[b.booked_by_id] || []).push(b); });
  Object.keys(by).forEach(id => { const u = userById(id); if (u) fn(u, by[id].sort((a, b) => a.slot_date.localeCompare(b.slot_date) || a.first_name.localeCompare(b.first_name))); });
}
function baNames(l, max) { return firstNames(l.map(b => ({ full_name: b.first_name })), max || 6); }
function ampmOf(hm) { const H = Number(hm.slice(0, 2)); return ((H + 11) % 12 + 1) + ':' + hm.slice(3, 5) + (H < 12 ? 'am' : 'pm'); }
function minsBetween(a, b) { const t = s => Date.parse(String(s).slice(0, 16).replace(' ', 'T') + ':00Z'); return Math.round((t(b) - t(a)) / 60000); }
/** "📨 2 confirmations to send": a BA's booking that has had no confirmation BA_CONFIRM_WAIT_MIN after it was made. Their AI books for
 *  them from Indeed, silently, so this is what tells them one is waiting. Once per booking (nudged_at, saved before the alert goes);
 *  08:00 to 21:59, so one booked overnight is alerted in the morning. */
function maybeBaConfirmNudge() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BA_NUDGE_FROM || hm > CONFIG.BA_NUDGE_TO) return;
  const due = b => truthy(b.ba) && b.status === 'booked' && b.slot_date >= today && !b.confirm_at && !b.nudged_at && minsBetween(b.created_at, now) >= CONFIG.BA_CONFIRM_WAIT_MIN;
  if (!readTable('Bookings').some(due)) return;  // nobody waiting: no lock, nothing written
  const rows = withLock(() => {
    delete MEMO.Bookings;
    const l = readTable('Bookings').filter(due);
    l.forEach(b => { b.nudged_at = now; writeRow('Bookings', b); });
    return l;
  });
  baEach(rows, (u, list) => notify([u], '📨 ' + plural(list.length, 'confirmation') + ' to send',
    list.map(b => b.first_name + ' (' + DAYS_LONG[weekday(b.slot_date)] + ')').join(', ') + (list.length === 1 ? ' is booked in but hasn\'t' : ' are booked in but haven\'t') +
    ' had the confirmation yet. Tap to send ' + (list.length === 1 ? 'it' : 'them') + ', signed by you.', 'bookconf'));
}
/** BA_MORNING_TIME on the day (before they're due in): "🌅 Today 9:50am: 3 of yours", who's confirmed and who isn't, opening their send list. */
function maybeBaMorning() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BA_MORNING_TIME || hm >= CONFIG.BA_ARRIVE_TIME) return;
  if (!claim('BOOK_BA_MORNING', today)) return;  // claimed (and saved) before anything goes out
  baEach(readTable('Bookings').filter(b => truthy(b.ba) && b.status === 'booked' && b.slot_date === today), (u, list) => {
    const yes = list.filter(b => b.confirmed_at), no = list.filter(b => !b.confirmed_at);
    notify([u], '🌅 Today ' + ampmOf(CONFIG.BA_ARRIVE_TIME) + ': ' + list.length + ' of yours',
      (yes.length ? '✅ Confirmed: ' + baNames(yes) + '. ' : '') + (no.length ? '⏳ Not confirmed: ' + baNames(no) + '. Tap to send their reminder.' : 'All confirmed 🙌'), 'bookrem');
  });
}
/** BA_CHASE_TIME on the day: anyone of theirs who didn't come and still hasn't had "sorry we missed you" or a rebook (a rebook turns
 *  the missed one into a no-show, so "booked" here means nothing's been done). Once a day. */
function maybeBaNoShows() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BA_CHASE_TIME || hm > '20:59') return;
  if (!claim('BOOK_BA_NOSHOW', today)) return;  // claimed (and saved) before anything goes out
  baEach(readTable('Bookings').filter(b => truthy(b.ba) && b.status === 'booked' && b.slot_date === today && !b.missed_at), (u, list) =>
    notify([u], '📅 ' + plural(list.length, 'no-show') + ' still to message', baNames(list) + ' didn\'t come today and ' + (list.length === 1 ? 'hasn\'t' : 'haven\'t') +
      ' had "sorry we missed you" yet. Tap to message them and rebook.', 'bookmiss'));
}
/** A BA's week of their own bookings, for Friday's roundup: booked for Mon–Fri, how many came, no-shows nobody has rebooked, and next week so far. */
function baWeek(u, today) {
  const we = weekEnding(today), mon = addDays(we, -6), fri = addDays(we, -2);
  const mine = readTable('Bookings').filter(b => truthy(b.ba) && b.booked_by_id === u.id && b.status !== 'cancelled');
  const wk = mine.filter(b => b.slot_date >= mon && b.slot_date <= fri), came = wk.filter(b => b.status === 'came').length;
  const lost = wk.filter(b => b.status === 'booked' && bookingOver(b)), next = mine.filter(b => b.status === 'booked' && b.slot_date > we && b.slot_date <= addDays(we, 7)).length;
  return { booked: wk.length, came: came, lost: lost, next: next,
    line: '📅 Booked in the app: ' + wk.length + ' · came ' + came + (wk.length ? ' (' + Math.round(came / wk.length * 100) + '%)' : '') +
      (lost.length ? ' · ' + plural(lost.length, 'no-show') + ' not rebooked: ' + baNames(lost) : '') + (next ? ' · next week so far: ' + next : '') };
}
/** BOOK_MISSED_TIME on the day: whoever booked them hears who didn't come, with a "sorry we missed you" to send. */
function maybeMissedBookings() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16);
  if (hm < CONFIG.BOOK_MISSED_TIME || hm > '16:59') return;
  const p = PropertiesService.getScriptProperties();
  if (!claim('BOOK_MISSED', today)) return;  // claimed (and saved) before anything goes out
  withLock(() => linkLateCheckins(today, today));  // a check-in under another mobile and a near name isn't a no-show
  const rows = readTable('Bookings').filter(b => b.status === 'booked' && b.slot_date === today);
  const by = {};
  rows.forEach(b => { (by[b.booked_by_id] = by[b.booked_by_id] || []).push(b); });
  Object.keys(by).forEach(id => {
    const list = by[id], hy = list.filter(b => b.hyrre_id), auto = hyrreMarking(today);
    // Hyrre's too (Angad, 30 Oct): our WhatsApp (signed Megan for hers) and rebook here, on top of what Hyrre does. They're marked
    // absent in Hyrre by the next pull (hyrreMarks) and Hyrre sends its rebook link as usual; or by hand before that went live
    const names = hy.length === list.length ? 'them' : firstNames(hy.map(b => ({ full_name: b.first_name })), 6);
    // Megan's: to whoever sends them (the office phone); with nobody named for it (since 2 Dec), to Rubal and Jess
    notify([(id === HYRRE_BOOKER_ID && hyrreSender()) || userById(id)], '😕 ' + list.length + ' didn\'t come today', firstNames(list.map(b => ({ full_name: b.first_name })), 6) +
      ' didn\'t check in for the ' + CONFIG.BOOK_TIME + ' presentation. Tap to send "sorry we missed you" and rebook them.' +
      (hy.length ? (auto ? ' The ' + CONFIG.HYRRE.MARK_PULL + ' pull marks ' + names + ' absent in Hyrre, and Hyrre sends its rebook link as usual.'
        : ' Mark ' + names + ' absent in Hyrre too (Shift + click their appointment).') : ''), 'bookmiss');
  });
}
/** Show-up for the week (admins, Appts Attended): booked vs came, by who booked them and where they applied.
 *  Today's only count once BOOK_MISSED_TIME has passed (before that, the ones still to come aren't no-shows).
 *  showupRows: the bookings that count between two days (Mon–Fri, cancelled ones left out). */
function showupRows(from, to) {
  const now = nowStr(), today = now.slice(0, 10), past = now.slice(11, 16) >= CONFIG.BOOK_MISSED_TIME;
  return readTable('Bookings').filter(b => b.status !== 'cancelled' && b.slot_date >= from && b.slot_date <= to && weekday(b.slot_date) > 0 && weekday(b.slot_date) < 6 &&
    (b.slot_date < today || (b.slot_date === today && (past || b.status === 'came'))));
}
function showupFor(we) {
  const mon = addDays(we, -6), fri = addDays(we, -2);
  // The office's and Megan's, as before: a BA's own bookings (17 Dec) are counted in their own block, never in these
  const office = b => !truthy(b.ba), all = showupRows(mon, fri), rows = all.filter(office);
  const baBy = {};
  all.filter(b => truthy(b.ba)).forEach(b => { const k = b.booked_by_id; baBy[k] = baBy[k] || { id: k, name: b.booked_by, booked: 0, came: 0 }; baBy[k].booked++; if (b.status === 'came') baBy[k].came++; });
  const by = {}, src = {};
  rows.forEach(b => {
    const k = b.booked_by_id, s = b.source || 'Other';
    by[k] = by[k] || { id: k, name: b.booked_by, booked: 0, came: 0 };
    src[s] = src[s] || { source: s, booked: 0, came: 0 };
    by[k].booked++; src[s].booked++;
    if (b.status === 'came') { by[k].came++; src[s].came++; }
  });
  const list = o => Object.keys(o).map(k => o[k]).sort((a, b) => b.booked - a.booked);
  // By where they applied (Angad, 12 Nov: Job Ad #1–#5, Hirematic, Teamtailor…): this week and the 4 weeks to this one (this week and the
  // three before it), the same bookings and the same "came" as the card's totals, so each column adds up to its total. Most came first.
  const four = showupRows(addDays(mon, -21), fri).filter(office), bs = {}, came = l => l.filter(b => b.status === 'came').length;
  const tally = (l, k) => l.forEach(b => {
    const s = b.source || 'Other';
    bs[s] = bs[s] || { source: s, week: { booked: 0, came: 0 }, four: { booked: 0, came: 0 } };
    bs[s][k].booked++; if (b.status === 'came') bs[s][k].came++;
  });
  tally(rows, 'week'); tally(four, 'four');
  const bySource = Object.keys(bs).map(k => bs[k]).sort((a, b) => b.week.came - a.week.came || b.four.came - a.four.came || b.week.booked - a.week.booked ||
    b.four.booked - a.four.booked || a.source.localeCompare(b.source));
  const baRows = list(baBy);
  return { rows: list(by), sources: list(src), booked: rows.length, came: came(rows),
    ba: { rows: baRows, booked: baRows.reduce((n, r) => n + r.booked, 0), came: baRows.reduce((n, r) => n + r.came, 0) },  // BAs' own bookings, by BA
    bySource: { from: addDays(mon, -21), to: fri, rows: bySource, four: { booked: four.length, came: came(four) } } };
}
/** After 12 weeks a booking keeps who, when and whether they came; the notes from the call and their page's link go. */
function trimOldBookings(before) {
  readTable('Bookings').forEach(b => { if (b.slot_date && b.slot_date < before && (b.notes || b.confirm_token || b.short_code)) { b.notes = ''; b.confirm_token = ''; b.short_code = ''; writeRow('Bookings', b); } });
}

// ───────────────────────── HYRRE: Megan's bookings, pulled every morning (Angad, 27 Oct) ─────────────────────────
// Hyrre's AI caller ("Megan") screens Slough's CVs and pencils people into the 10:00; Rubal approves them in Hyrre, which sends their
// confirmation and its own reminders. At 08:45 and 15:45 a scheduled task on Angad's computer gets a one-time ticket (hyrreTicket: the
// key lives in .env.hyrre on that computer, only its SHA-256 here) and runs scripts/hyrre-pull.js in a Hyrre tab logged in as Rubal,
// which reads Slough's appointments (look-only) and sends them here. Approved ones become bookings; one Hyrre no longer has approved
// for a day still to come is cancelled. Who booked them: Megan Hyrre, or Rubal / Jess when Hyrre's note says "Booked by Rubal".
// Since 30 Oct (Angad) the team sends them our reminder from Book Appts too, signed Megan, with a CONFIRM link; the rest stays Hyrre's.
// And once a presentation is over, the pulls mark Hyrre's attended / no-show from our check-ins (hyrreMarks): the only change made there.
const HYRRE_BOOKER_ID = 'hyrremegan';
const HYRRE_OWNS = 'This booking comes from Hyrre: change or cancel it in Hyrre. The next pull brings it here.';
function isHyrreBooker(u) { return !!u && u.id === HYRRE_BOOKER_ID; }
/** Megan Hyrre, made the first time she's needed: an office booker (the admin role, so Office Recruitment and no incentive) who's
 *  switched off and has no email, so nobody can log in as her. Her bookings stay hers; her alerts go to Rubal and Jess. */
function hyrreBooker() {
  const have = userById(HYRRE_BOOKER_ID);
  if (have) return have;
  appendRow('Users', { id: HYRRE_BOOKER_ID, name: CONFIG.HYRRE.BOOKER, email: '', company: CONFIG.BOOK_CO, roles: 'admin', active: 'FALSE', created_at: nowStr(), aliases: '' });
  usersChanged();
  return userById(HYRRE_BOOKER_ID);
}
/** "Booked by Rubal" in Hyrre's note → Rubal (an admin or someone on the booking team, by first name); anything else → Megan. */
function hyrreCredit(note, megan) {
  const m = /booked by\s+([a-z][a-z'-]*)/i.exec(String(note || '')), first = m ? normName(m[1]) : '';
  const who = first ? usersAll().filter(u => truthy(u.active) && (isAdmin(u) || canBook(u)) && normName(u.name).split(' ')[0] === first)[0] : null;
  return who || megan;
}
/** Step 1 of the morning pull (scripts/hyrre-sync.js on Angad's computer): its key → a ticket good for one pull in the next
 *  15 minutes. The key never reaches the browser; the ticket does, and all it can do is bring in Hyrre's bookings. */
function hyrreTicket(req) {
  const want = PropertiesService.getScriptProperties().getProperty('HYRRE_SYNC_SHA256');
  if (!want || !req.key || sha(String(req.key)) !== want) throw new Error('Wrong key.');
  const t = token();
  CacheService.getScriptCache().put('hyrre_t_' + sha(t), '1', 900);
  return { ticket: t, minutes: 15 };
}
/** Step 2: Slough's appointments as Hyrre has them (scripts/hyrre-pull.js, from a Hyrre tab), with the ticket. */
function hyrreImport(req) {
  const cache = CacheService.getScriptCache(), k = 'hyrre_t_' + sha(String(req.ticket || ''));
  if (!req.ticket || cache.get(k) !== '1') throw new Error('That ticket has run out or was used already. Get a new one: node scripts/hyrre-sync.js ticket');
  cache.remove(k);
  if (String(req.pipeline) !== CONFIG.HYRRE.PIPELINE) throw new Error('Only the Slough pipeline (' + CONFIG.HYRRE.PIPELINE + ') comes into J&L.');
  const w = req.window || {}, isDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  if (!isDay(w.from) || !isDay(w.to) || w.from > w.to) throw new Error('Which days were read? (window from / to)');
  const items = Array.isArray(req.items) ? req.items.slice(0, 1000) : [], today = todayStr(), now = nowStr();
  const keyOf = (id, day) => String(id) + '|' + day, moved = [];
  const n = withLock(() => {
    delete MEMO.Bookings;
    const megan = hyrreBooker(), rows = readTable('Bookings'), mine = {}, seen = {}, n = { approved: 0, added: 0, updated: 0, cancelled: 0, skipped: 0 };
    const codes = bookCodes(rows);
    moved.length = 0;
    rows.filter(b => b.hyrre_id).forEach(b => { mine[keyOf(b.hyrre_id, b.slot_date)] = b; });
    // Nobody approved at all, with several still to come here: the read is broken, not the diary (29 Dec 2026: Hyrre rebuilt its list,
    // the pull read 0 and took 12 bookings off). Nothing is changed.
    const toCome = rows.filter(b => b.hyrre_id && b.status === 'booked' && b.slot_date >= today && b.slot_date >= w.from && b.slot_date <= w.to && !bookingOver(b)).length;
    if (toCome >= 3 && !items.some(x => x.approval === 'approved')) throw new Error('Hyrre\'s list has nobody approved, but ' + toCome + ' bookings are still to come. Nothing was changed: check how Hyrre is being read.');
    items.forEach(x => {
      const day = String(x.date || ''), id = String(x.id || '').slice(0, 40);
      if (!id || !isDay(day) || x.approval !== 'approved' || x.archived || x.active === false) return;  // pencilled in, declined, archived
      const parts = cleanName(x.name).split(' '), first = parts[0] || '', last = parts.slice(1).join(' ');
      if (!first) { n.skipped++; return; }
      n.approved++;
      const key = keyOf(id, day); seen[key] = true;
      const by = hyrreCredit(x.note, megan), time = /^\d{2}:\d{2}$/.test(String(x.time || '')) ? x.time : CONFIG.BOOK_TIME;
      const mobile = normMobile(x.phone) || String(x.phone || '').replace(/[^\d+]/g, '').slice(0, 16);  // not a UK mobile: kept as given
      let b = mine[key];
      if (!b) {  // also booked from Book Appts (same mobile, same day): that booking is this one, not a second
        // (never a BA's own booking, 17 Dec: theirs stays theirs to move, cancel and message; Megan's is a second booking, and at
        // check-in the first one made is credited and both read "came")
        b = rows.filter(r => !r.hyrre_id && !truthy(r.ba) && r.status === 'booked' && r.slot_date === day && mobile && r.mobile === mobile)[0];
        // Rebooked here after missing this one, and Hyrre's rebook link used as well: one booking, on Hyrre's day (it texts them for it)
        const ours = b ? [] : rows.filter(r => !r.hyrre_id && r.status !== 'cancelled' && hyrreRootOf(r, rows) === id);
        const came = ours.filter(r => r.status === 'came');
        if (came.length && !came.some(r => r.slot_date === day)) { n.skipped++; return; }  // they've been, on the day we rebooked them for
        if (!b) b = came.filter(r => r.slot_date === day)[0] || ours.filter(r => r.status === 'booked' && !bookingOver(r))[0];  // that day: Hyrre marks them attended
        // Missed the day we rebooked them for, and approved in Hyrre for a later one: ours is a no-show (📅 Rebooked) and stays where
        // it was, Hyrre's new day is added (11 Nov: the same afternoon's pull moved it, and the "didn't come" row went with it)
        if (!b) ours.filter(r => r.status === 'booked' && bookingOver(r) && r.slot_date < day).forEach(r => { r.status = 'no_show'; r.updated_at = now; writeRow('Bookings', r); });
        if (b && b.slot_date !== day) {
          moved.push({ b: b, was: b.slot_date });
          b.slot_date = day;
          ['confirm_at', 'confirm_by', 'confirm_via', 'confirmed_at', 'confirmed_by', 'remind_at', 'remind_by', 'remind_via'].forEach(k => { b[k] = ''; });
        }
        if (b) b.hyrre_id = id;
      }
      if (b) {
        if (b.status === 'booked' || b.status === 'cancelled') {  // came / no-show: what happened stays as it was
          const was = JSON.stringify([b.first_name, b.last_name, b.mobile, b.slot_time, b.booked_by_id, b.status]);
          Object.assign(b, { first_name: first, last_name: last, mobile: mobile, slot_time: time });
          if (b.booked_by_id === megan.id && by.id !== megan.id) { b.booked_by_id = by.id; b.booked_by = by.name; }  // the note came later
          if (b.status === 'cancelled' && day >= today) b.status = 'booked';  // approved again
          if (JSON.stringify([b.first_name, b.last_name, b.mobile, b.slot_time, b.booked_by_id, b.status]) !== was) { b.updated_at = now; n.updated++; }
        }
        b.hyrre_at = now;
        writeRow('Bookings', b);
        return;
      }
      const nid = uid();
      appendRow('Bookings', { id: nid, created_at: now, booked_by_id: by.id, booked_by: by.name, first_name: first, last_name: last, mobile: mobile,
        source: String(x.source || 'Hyrre').slice(0, 40), notes: '', slot_date: day, slot_time: time, company: CONFIG.BOOK_CO, status: 'booked',
        confirm_token: token().slice(0, 24), hyrre_id: id, hyrre_at: now, updated_at: now, short_code: bookCode(codes) });
      n.added++;
    });
    // No longer approved in Hyrre (declined, moved to another day, taken off) and still to come: off the list. One whose
    // presentation is over is a no-show, never cancelled (the show-up and the "didn't come" row stay): moved to a later day in
    // Hyrre after missing it, it reads as rebooked, like a J&L rebook does
    rows.filter(b => b.hyrre_id && b.status === 'booked' && b.slot_date >= today && b.slot_date >= w.from && b.slot_date <= w.to && !seen[keyOf(b.hyrre_id, b.slot_date)])
      .forEach(b => {
        if (bookingOver(b)) {
          if (Object.keys(seen).some(k => k.split('|')[0] === String(b.hyrre_id) && k.split('|')[1] > b.slot_date)) { b.status = 'no_show'; b.updated_at = now; writeRow('Bookings', b); n.updated++; }
          return;
        }
        b.status = 'cancelled'; b.updated_at = now; writeRow('Bookings', b); n.cancelled++;
      });
    return n;
  });
  moved.forEach(m => notify([userById(m.b.booked_by_id)], '📅 ' + m.b.first_name + ' rebooked in Hyrre too: now ' + DAYS_LONG[weekday(m.b.slot_date)],
    'Rebooked here for ' + longDate(m.was) + ', then for ' + longDate(m.b.slot_date) + ' in Hyrre. It\'s one booking now, on Hyrre\'s day (Hyrre texts them for it). ' +
    'If ' + DAYS_LONG[weekday(m.was)] + ' was agreed with them, change it in Hyrre.', 'book'));
  withLock(() => linkLateCheckins(w.from, today));  // in the room before their booking came, or under a name heard differently
  const last = Object.assign({ at: now }, n);
  PropertiesService.getScriptProperties().setProperty('HYRRE_LAST', JSON.stringify(last));
  log({ name: 'Hyrre' }, 'hyrre_sync', '', n.approved + ' approved · ' + n.added + ' new · ' + n.updated + ' changed · ' + n.cancelled + ' cancelled' + (n.skipped ? ' · ' + n.skipped + ' skipped' : ''));
  hyrreMorningReminders();
  const marks = hyrreMarks(items);
  if (marks.length) log({ name: 'Hyrre' }, 'hyrre_marks', '', marks.filter(m => m.status === 'attended').length + ' attended · ' + marks.filter(m => m.status === 'no_show').length + ' no-show');
  return Object.assign({ marks: marks }, last);
}
/** Hyrre's attended / no-show, from our check-ins (Angad, 30 Oct: "so I don't have to manually keep doing this every day"). Every
 *  Hyrre booking since HYRRE_MARK_FROM whose presentation is over (today's from BOOK_MISSED_TIME) and that Hyrre still has as "none":
 *  checked in → attended; not → no_show, and Hyrre sends its rebook message. A check-in that day under the same mobile or full name
 *  counts as there (approved after the morning pull and in the room before the next one), so nobody who came gets "we missed you".
 *  The Hyrre tab marks them (scripts/hyrre-pull.js); the next pull sees them done. Only ids and the mark leave here. */
/** The Hyrre id a booking was rebooked from (its rebook_of, and theirs, back to Hyrre's), or ''. */
function hyrreRootOf(r, rows) {
  for (let x = r, i = 0; x && x.rebook_of && i < 6; i++) {
    x = rows.filter(o => o.id === x.rebook_of)[0];
    if (x && x.hyrre_id) return String(x.hyrre_id);
  }
  return '';
}
function hyrreMarkFrom() { return PropertiesService.getScriptProperties().getProperty('HYRRE_MARK_FROM') || CONFIG.HYRRE.MARK_FROM; }
function hyrreMarking(day) { return day >= hyrreMarkFrom(); }
function hyrreMarks(items) {
  const now = nowStr(), today = now.slice(0, 10), over = now.slice(11, 16) >= CONFIG.BOOK_MISSED_TIME, from = hyrreMarkFrom();
  const open = {};
  items.forEach(x => { if (x.approval === 'approved' && (!x.attendance || x.attendance === 'none')) open[String(x.id).slice(0, 40) + '|' + x.date] = true; });
  delete MEMO.Bookings;
  // A no-show rebooked here (no_show) is still marked: Hyrre does what it does (Angad, 30 Oct), J&L only adds to it
  const due = readTable('Bookings').filter(b => b.hyrre_id && ['came', 'booked', 'no_show'].indexOf(b.status) >= 0 && b.slot_date >= from &&
    (b.slot_date < today || (b.slot_date === today && over)) && open[b.hyrre_id + '|' + b.slot_date]);
  if (!due.length) return [];
  const days = {}; due.forEach(b => { days[b.slot_date] = true; });
  const ins = readTable('Candidates').filter(c => days[c.attended_date]);
  return due.map(b => ({ id: b.hyrre_id, status: b.status === 'came' || ins.some(c => c.attended_date === b.slot_date && (c.mobile === b.mobile || nameNear(c.full_name, bookingName(b)))) ? 'attended' : 'no_show' }));
}
/** A pull before the presentation (the 08:45 one): today's Hyrre bookings nobody has reminded since the evening before →
 *  "📲 N of Megan's to remind for today", once a morning (approved after the 15:45 pull, or not sent last night). */
function hyrreMorningReminders() {
  const now = nowStr(), today = now.slice(0, 10), wd = weekday(today);
  if (wd === 0 || wd === 6 || now.slice(11, 16) >= CONFIG.BOOK_TIME) return;
  delete MEMO.Bookings;
  const rows = readTable('Bookings').filter(b => b.hyrre_id && b.status === 'booked' && b.slot_date === today && String(b.remind_at).slice(0, 10) < addDays(today, -1));
  if (!rows.length || !claim('BOOK_HY_REMINDED', today)) return;
  remindAlerts(rows, 'today', today);
}
/** The last pull (Book Appts shows it): { at, approved, added, updated, cancelled, skipped }, or null before the first. */
function hyrreInfo() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('HYRRE_LAST') || 'null'); } catch (e) { return null; }
}
/** A weekday with no pull by CONFIG.HYRRE.LATE: the booking team hears (once), so Megan's bookings never quietly go missing. */
function maybeHyrreLate() {
  const now = nowStr(), today = now.slice(0, 10), hm = now.slice(11, 16), wd = weekday(today);
  // Every weekday, the closed days over Christmas included (Angad, 23 Dec 2026, asked whether to keep alerts quiet on them: "Let the app working as normal")
  if (wd === 0 || wd === 6 || hm < CONFIG.HYRRE.LATE || hm > '16:59') return;
  const last = hyrreInfo(), p = PropertiesService.getScriptProperties();
  if (!last || String(last.at).slice(0, 10) === today) return;  // not set up yet, or it ran
  if (!claim('HYRRE_LATE', today)) return;  // claimed (and saved) before anything goes out
  notify(usersAll().filter(canBook), '🤖 Hyrre\'s bookings didn\'t come in this morning',
    'The 08:45 pull from Hyrre hasn\'t run today (last one: ' + String(last.at).slice(0, 16) + '). It runs on Angad\'s computer: it needs to be on, ' +
    'with Chrome open and Hyrre logged in. Then ask Claude to "pull Hyrre now". Until then, today\'s list is in Hyrre.', 'book');
}

// ───────────────────────── WEBSITE APPLICANTS → Book Appts (Angad, 20 Nov 2026: "Yes, as recommended") ─────────────────────────
// Everyone who sends the Apply form on jussmarketing.co.uk is saved in the website's own list (the shared Supabase, schema jsite) and
// emailed to the recruitment inbox, where they waited to be read, called and typed in here: of the 7 who applied in the month to
// 20 Nov the app had no record of 5. Now Vercel's 5-minute timer reads that list (server/site.js: look-only, nothing on the website
// changes) and hands it to siteImport. Anyone new goes on a card at the top of Book Appts, the people who call them get a phone
// alert, and one tap books them into the 10:00 with "Website" as where they applied. The email carries on as before.
//  - Never twice: each application's own number on the website's list (site_id) is kept, and one already held is skipped.
//  - No new message to them (his decision 1): the site says "We'll call you"; they get the call, then the usual confirmation once booked.
//  - Alerts (decision 2): CONFIG.WEB.CALLERS for each new one, between ALERT_FROM and ALERT_TO (overnight ones together at ALERT_FROM);
//    and once, after STALL_MIN working minutes with no call logged and no booking, to them and STALLED_ALSO. Never a daily nag.
//  - At switch-on (decision 3) the last BACKFILL_DAYS' come in quietly, one summary alert, without anyone who already has a
//    booking or a check-in since they applied.
//  - Their details: their answers go after 12 weeks, the row KEEP_DAYS after they applied (before the website's own 6 months).
//    Never a mobile or an email in the Log or in an alert: a first name and the day they picked.
const WEB_SOURCE = 'Website';
const WEB_WHY = ['Not interested', 'Not suitable', 'Can\'t reach them', 'Already booked'];
function webTeam(list) { return usersAll().filter(u => truthy(u.active) && (list || []).some(e => namedAs(u, e))); }
/** The office they picked on the website's form: one of CONFIG.WEB.CITIES, else '' (applications from before it asked, and anything else). */
function webCity(v) { const t = String(v === null || v === undefined ? '' : v).trim().toLowerCase(); return CONFIG.WEB.CITIES.filter(c => c.toLowerCase() === t)[0] || ''; }
/** Which website they applied on, as kept on their row: 'LINK' for linkmarketing.org.uk, '' for the JUSS website (every row before 30 Dec 2026). */
function webSite(v) { const s = CONFIG.WEB.SITES[String(v === null || v === undefined ? '' : v).trim().toLowerCase()]; return s ? s.key : ''; }
/** "the Link website" for a LINK row, "the website" for the rest: how an alert says where they applied. */
function webWhere(a) { return a.site === 'LINK' ? 'the Link website' : 'the website'; }
/** Applied for another office than the one Book Appts books into: called by the same people, never booked here in one tap. */
function webAway(a) { return !!a.city && a.city !== CONFIG.WEB.HOME; }
/** How someone for another office comes off the card once they've been called and their visit there is arranged. */
function webSorted(a) { return 'Sorted for ' + a.city; }
/** What the app gets of an applicant (the booking team only). */
function webOut(a) {
  return { id: a.id, applied_at: a.applied_at, added_at: a.created_at, first_name: a.first_name, last_name: a.last_name, mobile: a.mobile, email: a.email,
    right_to_work: a.right_to_work, preferred_day: a.preferred_day, can_start: a.can_start, how_heard: a.how_heard, note: a.note, status: a.status,
    tries: Number(a.tries || 0), tried_at: a.tried_at, tried_by: a.tried_by, backfill: truthy(a.backfill), again_at: a.again_at, city: a.city || '', site: a.site || '' };
}
/** The website's applications of the last month, as server/site.js read them: [{ id, at ('yyyy-MM-dd HH:mm', London), first_name,
 *  last_name, phone, email, visa_status, preferred_day, availability, how_heard, notes, city }]. The ones not held yet are added; then
 *  their alert. Called every 5 minutes with the same list, so it must cost nothing when there's nobody new. */
function siteImport(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && r.id !== undefined && r.id !== null && String(r.id) !== '').slice(0, 500);
  const p = PropertiesService.getScriptProperties(), held = {}, n = { added: 0, backfill: 0, again: 0, known: 0 };
  readTable('Applicants').forEach(a => { held[a.site_id] = true; });
  // Each website has its own switch-on moment: the JUSS website's is WEB_LIVE_AT (20 Nov 2026); Link's is set the first time this
  // runs with its code in (30 Dec 2026), so whoever applied there in the month before comes in quietly, as the JUSS ones did.
  const liveKey = s => s ? 'WEB_LIVE_AT_' + s : 'WEB_LIVE_AT', sites = [''].concat(Object.keys(CONFIG.WEB.SITES).map(k => CONFIG.WEB.SITES[k].key));
  if (sites.every(s => p.getProperty(liveKey(s))) && !list.some(r => !held[String(r.id).slice(0, 40)])) return n;  // nobody new: no lock, nothing written
  withLock(() => {
    delete MEMO.Applicants; delete MEMO.Bookings; delete MEMO.Candidates;
    const now = nowStr(), all = readTable('Applicants'), have = {};
    all.forEach(a => { have[a.site_id] = true; });
    const liveAts = {};
    sites.forEach(s => { let at = p.getProperty(liveKey(s)); if (!at) { at = now; p.setProperty(liveKey(s), now); } liveAts[s] = at; });  // switch-on: anything sent before this moment is the back-fill
    const open = all.filter(a => a.status === 'new'), num = r => Number(String(r.id).replace(/^\D+/, ''));
    const text = (v, max) => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
    list.slice().sort((a, b) => num(a) - num(b)).forEach(r => {
      const sid = String(r.id).slice(0, 40), site = webSite(r.site), liveAt = liveAts[site], from = addDays(liveAt.slice(0, 10), -CONFIG.WEB.BACKFILL_DAYS);
      if (have[sid]) return;
      const at = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(r.at || '')) ? String(r.at) : now;
      if (at.slice(0, 10) < from) return;  // older than the back-fill: never comes in
      const first = cleanName(text(r.first_name, 60)), last = cleanName(text(r.last_name, 60));
      if (!first) return;
      have[sid] = true;
      const mobile = normMobile(r.phone) || String(r.phone || '').replace(/[^\d+]/g, '').slice(0, 16);  // not a UK mobile: kept as typed, for someone to check
      const back = at < liveAt;
      const a = { id: uid(), created_at: now, site_id: sid, applied_at: at, first_name: first, last_name: last, mobile: mobile, email: text(r.email, 120).toLowerCase(),
        right_to_work: text(r.visa_status, 80), preferred_day: text(r.preferred_day, 30), can_start: text(r.availability, 40), how_heard: text(r.how_heard, 60),
        note: text(r.notes, 500), status: 'new', tries: '', backfill: back ? 'TRUE' : '', updated_at: now, city: webCity(r.city), site: site };
      const shut = why => Object.assign(a, { status: 'closed', closed_at: now, closed_by: 'Website', closed_why: why, alert_at: now });
      // The same mobile again while they're still on the card: one person, "applied again" (their newer answers win)
      const same = mobile ? open.filter(o => o.mobile === mobile)[0] : null;
      if (same) {
        same.again_at = at; ['preferred_day', 'can_start', 'note', 'city'].forEach(k => { if (a[k]) same[k] = a[k]; });
        same.updated_at = now; writeRow('Applicants', same);
        appendRow('Applicants', shut('Applied again')); n.again++; return;
      }
      // The back-fill leaves out anyone the team already got to: a booking made, or a check-in, since they applied
      if (back && mobile && (readTable('Bookings').some(b => b.mobile === mobile && String(b.created_at).slice(0, 10) >= at.slice(0, 10)) ||
          readTable('Candidates').some(c => c.mobile === mobile && c.attended_date >= at.slice(0, 10)))) {
        appendRow('Applicants', shut('Already in the app')); n.known++; return;
      }
      open.push(appendRow('Applicants', a));
      if (back) n.backfill++; else n.added++;
    });
  });
  if (n.added || n.backfill || n.again || n.known) {
    log({ name: 'Website' }, 'web_applicants', '', [n.added ? n.added + ' new' : '', n.backfill ? n.backfill + ' from before switch-on' : '',
      n.again ? n.again + ' applied again' : '', n.known ? n.known + ' already in the app' : ''].filter(String).join(' · '));
    try { webAlerts(); } catch (e) { console.error(e); }  // straight away (in hours), not at the next 5-minute tick
  }
  return n;
}
/** Minutes of Monday-to-Friday WORK_FROM–WORK_TO between two 'yyyy-MM-dd HH:mm' times. */
function webWorkMins(from, to) {
  const W = CONFIG.WEB, mins = hm => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)), a = mins(W.WORK_FROM), b = mins(W.WORK_TO);
  let n = 0;
  for (let d = from.slice(0, 10), i = 0; d <= to.slice(0, 10) && i < 40; d = addDays(d, 1), i++) {
    if (weekday(d) === 0 || weekday(d) === 6) continue;
    const s = d === from.slice(0, 10) ? Math.max(a, mins(from.slice(11, 16))) : a, e = d === to.slice(0, 10) ? Math.min(b, mins(to.slice(11, 16))) : b;
    if (e > s) n += e - s;
  }
  return n;
}
/** Alerted a working hour ago, and still nobody has logged a call or booked them (asked in working hours, so it lands when someone can act). */
function webStalled(a, now) {
  const W = CONFIG.WEB, wd = weekday(now.slice(0, 10)), hm = now.slice(11, 16);
  return a.status === 'new' && !!a.alert_at && !a.stalled_at && !truthy(a.backfill) && !Number(a.tries || 0) &&
    wd > 0 && wd < 6 && hm >= W.WORK_FROM && hm <= W.WORK_TO && webWorkMins(a.alert_at, now) >= W.STALL_MIN;
}
function webCould(a) { return a.preferred_day ? 'Could come ' + (/^as soon as/i.test(a.preferred_day) ? 'as soon as possible' : a.preferred_day) : 'No day picked'; }
/** "an hour ago" · "3 hours ago" · "yesterday" · "on Friday 13th November" */
function webAgo(at, now) {
  const d = daysBetween(at.slice(0, 10), now.slice(0, 10)), mins = (new Date(now.replace(' ', 'T') + ':00Z') - new Date(at.replace(' ', 'T') + ':00Z')) / 60000;
  return d === 0 ? (mins < 90 ? 'an hour ago' : Math.round(mins / 60) + ' hours ago') : d === 1 ? 'yesterday' : 'on ' + longDate(at.slice(0, 10));
}
/** The alerts. New applicants → the callers: one each as they arrive ("🌐 New website applicant: Sam"), or one for several at once
 *  (overnight, at ALERT_FROM). The back-fill at switch-on → one summary. Nobody's called after a working hour → the callers and
 *  STALLED_ALSO, once. Each is marked on the applicant (and saved) before it goes, so a retry can't send it again. From siteImport
 *  (straight away) and every 5 minutes (keepWarm). */
function webAlerts() {
  const W = CONFIG.WEB, now = nowStr(), hm = now.slice(11, 16);
  if (hm < W.ALERT_FROM || hm >= W.ALERT_TO) return;  // overnight: they wait for ALERT_FROM and arrive together
  if (!readTable('Applicants').some(a => a.status === 'new' && (!a.alert_at || webStalled(a, now)))) return;
  const got = withLock(() => {
    delete MEMO.Applicants; delete MEMO.Bookings;
    const today = now.slice(0, 10), booked = {};
    readTable('Bookings').forEach(b => { if (b.status === 'booked' && b.slot_date >= today) booked[b.mobile] = true; });
    const rows = readTable('Applicants').filter(a => a.status === 'new');
    const fresh = rows.filter(a => !a.alert_at), stalled = rows.filter(a => webStalled(a, now));
    fresh.forEach(a => { a.alert_at = now; a.updated_at = now; writeRow('Applicants', a); });
    stalled.forEach(a => { a.stalled_at = now; a.updated_at = now; writeRow('Applicants', a); });
    // Booked another way meanwhile (the form, or Megan in Hyrre): nobody needs chasing about them
    return { fresh: fresh, stalled: stalled.filter(a => !(a.mobile && booked[a.mobile])) };
  });
  const callers = webTeam(W.CALLERS), names = l => firstNames(l.map(a => ({ full_name: a.first_name })), 6);
  const live = got.fresh.filter(a => !truthy(a.backfill)), back = got.fresh.filter(a => truthy(a.backfill)), st = got.stalled;
  // Someone for another office (Cardiff): the same people call them, so the alert says the city, and never "book"
  const forCity = l => CONFIG.WEB.CITIES.map(c => { const x = l.filter(a => webAway(a) && a.city === c); return x.length ? names(x) + ' for ' + c : ''; }).filter(String).join(', ');
  if (live.length === 1) {
    const a = live[0], rtw = a.right_to_work.replace(/\s*\(.*$/, '');
    if (webAway(a)) notify(callers, '🌐 New website applicant: ' + a.first_name + ' (' + (a.site === 'LINK' ? 'Link · ' : '') + a.city + ')', [(a.site === 'LINK' ? 'On the Link website, for' : 'For') + ' the ' + a.city + ' office', rtw].filter(String).join(' · ') + '. Tap to call.', 'bookweb');
    else if (a.site === 'LINK') notify(callers, '🌐 New website applicant: ' + a.first_name + ' (Link)', ['On the Link website', rtw].filter(String).join(' · ') + '. Tap to call and book.', 'bookweb');
    else notify(callers, '🌐 New website applicant: ' + a.first_name, [webCould(a), rtw].filter(String).join(' · ') + '. Tap to call and book.', 'bookweb');
  } else if (live.length) {
    const away = forCity(live);
    const onLink = live.filter(a => a.site === 'LINK'), where = onLink.length === live.length ? 'the Link website' : 'the website', some = onLink.length && onLink.length < live.length ? names(onLink) + ' on the Link website' : '';
    notify(callers, '🌐 ' + live.length + ' website applicants to call', names(live) + ' applied on ' + where + ([some, away].filter(String).length ? ' (' + [some, away].filter(String).join('; ') + ')' : '') + '. Tap to call and book them.', 'bookweb');
  }
  if (back.length) {
    notify(callers, '🌐 ' + plural(back.length, 'earlier website applicant') + ' to try', names(back) + ' applied on the website in the last month and the app had no record of ' +
      (back.length === 1 ? 'them. Give them one try, or close them if you\'ve already spoken.' : 'any of them. Try each once, and close anyone you\'ve already spoken to.'), 'bookweb');
  }
  if (st.length) {
    const to = callers.concat(webTeam(W.STALLED_ALSO));
    if (st.length === 1) notify(to, '⏰ ' + st[0].first_name + ' applied ' + webAgo(st[0].applied_at, now), webAway(st[0]) ? 'On ' + webWhere(st[0]) + ', for ' + st[0].city + '. No call logged yet. Tap to call.' : 'On ' + webWhere(st[0]) + '. No call logged and not booked yet. Tap to call.', 'bookweb');
    else notify(to, '⏰ ' + st.length + ' website applicants still waiting', names(st) + (forCity(st) ? ' (' + forCity(st) + ')' : '') + ': no call logged and not booked yet. Tap to call.', 'bookweb');
  }
}
/** Book Appts' top card (the booking team): everyone still to call, newest first, for CARD_DAYS from the day they came onto it.
 *  booked_for: their mobile already has a booking to come (the form, or Megan in Hyrre). came_on: that mobile has checked in before. */
function webApplicants(u) {
  if (!canBook(u) && !bookView(u)) return [];  // the booking team, and Satpal to look + send the invite (31 Dec); applicantAction / saveBooking still refuse him
  const today = todayStr(), from = addDays(today, 1 - CONFIG.WEB.CARD_DAYS);
  const rows = readTable('Applicants').filter(a => a.status === 'new' && String(a.created_at).slice(0, 10) >= from);
  if (!rows.length) return [];
  const open = readTable('Bookings').filter(b => b.status === 'booked' && b.slot_date >= today), cands = readTable('Candidates');
  return rows.sort((a, b) => String(b.applied_at).localeCompare(String(a.applied_at))).map(a => {
    const o = webOut(a), bk = a.mobile ? open.filter(b => b.mobile === a.mobile)[0] : null;
    const seen = a.mobile ? cands.filter(c => c.mobile === a.mobile).map(c => c.attended_date).sort().pop() : '';
    if (bk) o.booked_for = { slot_date: bk.slot_date, by: bk.booked_by };
    if (seen) o.came_on = seen;
    return o;
  });
}
/** The applicant a new booking is for: the one tapped on the card, else anyone still to call under that mobile. */
function webOpenFor(id, mobile) {
  delete MEMO.Applicants;
  const rows = readTable('Applicants');
  return (id ? rows.filter(a => a.id === id && a.status !== 'booked')[0] : null) || rows.filter(a => a.status === 'new' && !!mobile && a.mobile === mobile)[0] || null;
}
/** A booking made from the website's list is cancelled: they're back on it (a mis-tap undone; someone who pulled out can be called again, or closed). */
function webBack(b) {
  const a = readTable('Applicants').filter(x => x.booking_id === b.id && x.status === 'booked')[0];
  if (a) { Object.assign(a, { status: 'new', booking_id: '', updated_at: nowStr() }); writeRow('Applicants', a); }
}
/** act: tried (called, no answer: they stay on the card, with who tried and when) · close (not going ahead: why, off the card). */
function applicantAction(req, u) {
  if (!canBook(u)) throw new Error('Only the booking team can do that.');
  if (['tried', 'close'].indexOf(req.act) < 0) throw new Error('Unknown action');
  return withLock(() => {
    const r = rowOfId('Applicants', String(req.id || ''));
    if (!r) throw new Error('They\'re no longer on the list. Pull down to refresh.');
    const a = readRow('Applicants', r), now = nowStr();
    if (a.status !== 'new') throw new Error(a.status === 'booked' ? 'They\'ve been booked: open their booking.' : 'They\'ve already been taken off the list.');
    if (req.act === 'tried') Object.assign(a, { tries: String(Number(a.tries || 0) + 1), tried_at: now, tried_by: u.name });
    else Object.assign(a, { status: 'closed', closed_at: now, closed_by: u.name, closed_why: WEB_WHY.indexOf(req.why) >= 0 || (webAway(a) && req.why === webSorted(a)) ? req.why : 'Other' });
    a.updated_at = now;
    writeRow('Applicants', a);
    log(u, 'web_applicant_' + req.act, '', a.first_name + ' ' + a.last_name + (req.act === 'close' ? ' · ' + a.closed_why : ''));
    return webOut(a);
  });
}
/** After 12 weeks an applicant keeps their name, mobile and what happened (someone applying again is recognised); their email,
 *  right-to-work answer, message and the rest go. Anyone still "to call" once they're off the card is closed. */
const WEB_TRIM = ['email', 'right_to_work', 'preferred_day', 'can_start', 'how_heard', 'note'];
function trimOldApplicants(before, today) {
  const off = addDays(today, -CONFIG.WEB.CARD_DAYS);
  readTable('Applicants').forEach(a => {
    let changed = false;
    if (a.status === 'new' && String(a.created_at).slice(0, 10) <= off) {
      Object.assign(a, { status: 'closed', closed_at: nowStr(), closed_by: 'Website', closed_why: 'Off the list after ' + CONFIG.WEB.CARD_DAYS + ' days' }); changed = true;
    }
    if (String(a.applied_at).slice(0, 10) < before && WEB_TRIM.some(k => a[k])) { WEB_TRIM.forEach(k => { a[k] = ''; }); changed = true; }
    if (changed) writeRow('Applicants', a);
  });
}

// ───────────────────────── NEW STARTER ONBOARDING (admins only: their details for Databyte, and the welcome email) ─────────────────────────
// Databyte is done by hand (Angad, 27 Oct): the app shows the boxes to copy, and the welcome email can go any time.
/** Someone's just been booked onto the Academy: Jess (LINK) / Rubal (JUSS) onboard them straight away. */
function newStarterAlert(c) {
  const t = thanksTeam()[c.company === 'JUSS' ? 'JUSS' : 'LINK'], u = t.id ? userById(t.id) : null;
  if (u) notify([u], '🚀 New starter to onboard: ' + c.full_name, 'Booked by ' + (c.booker_name || 'their booker') + ' for ' + longDate(c.academy_date) + '. Tap: add them on Databyte, send Databyte\'s welcome email, then send ours.', c.id);
}
const DAYS_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "Monday 19th October" */
function longDate(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '')) return '';
  const d = new Date(ymd + 'T00:00:00Z'), n = d.getUTCDate(), v = n % 100, sx = ['th', 'st', 'nd', 'rd'];
  return DAYS_LONG[d.getUTCDay()] + ' ' + n + (sx[(v - 20) % 10] || sx[v] || sx[0]) + ' ' + MONTHS_LONG[d.getUTCMonth()];
}
function onboardable(c) { return c.outcome === 'Academy booked' && c.admin_status !== 'pending' && c.admin_status !== 'rejected' && c.day1_status !== 'dropped' && /^\d{4}-\d{2}-\d{2}$/.test(c.academy_date || ''); }
/** Office Recruitment = booked by the office (Jess, Rubal: any admin) or nobody; Personal Recruitment = booked by any booker. */
function recruitSourceOf(c) {
  const b = c.booker_id ? userById(c.booker_id) : null;
  return b && !isAdmin(b) ? 'Personal Recruitment' : 'Office Recruitment';
}
/** Step 1: they're on Databyte (or undo). The recruitment source is saved as it stood then. */
function onboardStep(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  return withLock(() => {
    const c = getC(req.id);
    if (!onboardable(c)) throw new Error('Only people booked onto the Academy are onboarded.');
    if (req.databyte !== undefined) { c.databyte_at = req.databyte ? nowStr() : ''; c.databyte_by = req.databyte ? u.name : ''; c.recruit_source = req.databyte ? recruitSourceOf(c) : ''; }
    writeRow('Candidates', c);
    if (req.databyte !== undefined) log(u, req.databyte ? 'databyte_added' : 'databyte_undone', c.id, c.recruit_source || '');
    return shape(c, u);
  });
}
/** Step 2: "Your Brand Ambassador Journey Begins!": Rubal's content, in the congratulations page's look (brand hero, white cards,
 *  chunky buttons). Table layout + inline styles so it holds up in Gmail, Outlook and Apple Mail (Outlook desktop: solid colours). */
function onboardEmail(c, u, pick) {
  const co = brandCo(c, pick), o = ONBOARD[co], first = c.full_name.split(' ')[0];
  // The client they'll be working for: JUSS has two (11 Nov: a starter placed on the Modern Milkman was told to read up on Hello Fresh)
  const client = o.clientTMM && campaignOf(c) === 'TMM' ? o.clientTMM : o.client;
  // Signed under the other company (Jess sending a JUSS email, Rubal a LINK one): "In association with …" (Angad, 20 Oct)
  const signCo = homeCo(u.email) && homeCo(u.email) !== co ? 'In association with ' + o.brand : o.brand;
  // After launch the playbook button goes through the hub: they sign in with this email and land in their own playbook
  const pbUrl = hubOn() ? hubLink(co === 'JUSS' ? 'hf' : 'fr', '/') : o.playbook[1];
  // The app's look (Angad, 20 Oct: "more immersive, like we have the app"): the dark stage with the brand's glow on top,
  // light cards below, and Week 1 as cards that step up like the Sales Skill Ladder instead of the poster
  const S = co === 'JUSS'
    ? { bg: '#EDF5F5', line: '#CFE4E6', tint: '#DDF2F3', dark: '#0D2833', solid: '#2BA9B8',
        stage: 'radial-gradient(55% 110% at 96% 0%,rgba(237,160,58,.55) 0%,rgba(237,160,58,0) 70%),radial-gradient(60% 130% at 66% 0%,rgba(52,177,192,.45) 0%,rgba(52,177,192,0) 70%),radial-gradient(130% 160% at 85% 0%,#1D5566 0%,#0D2833 55%,#071820 100%)',
        grad: 'linear-gradient(120deg,#E4613F 0%,#EDA03A 48%,#34B1C0 100%)' }
    : { bg: '#F7F1EC', line: '#EEDED3', tint: '#FFEBE1', dark: '#17171D', solid: '#F15A24',
        stage: 'radial-gradient(60% 120% at 94% 0%,rgba(241,90,36,.62) 0%,rgba(241,90,36,0) 70%),radial-gradient(130% 160% at 85% 0%,#2C2C38 0%,#17171D 55%,#0F0F14 100%)',
        grad: 'linear-gradient(120deg,#FF8A3D 0%,#F15A24 48%,#CF3A10 100%)' };
  const F = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;";
  const D_ = "font-family:Impact,'Arial Black','Helvetica Neue',sans-serif;";
  const d1 = c.academy_date, img = CONFIG.PUBLIC_URL ? CONFIG.PUBLIC_URL + 'img/' : '';
  // Their own welcome page, in the company this email is for (Jess sending a JUSS starter's email as LINK: the LINK page)
  const wUrl = c.welcome_token ? welcomeUrl(Object.assign({}, c, { brand: co })) : '';
  const ymd = d1.replace(/-/g, ''), title = 'BA Academy Day 1 – ' + o.brand;
  const gcal = 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(title) + '&dates=' + ymd + 'T133000/' + ymd + 'T180000&ctz=Europe/London' +
    '&location=' + encodeURIComponent(CONFIG.OFFICE_ADDRESS) + '&details=' + encodeURIComponent('Induction 1:30pm. Bring a notepad and pen, photo ID and your right-to-work share code.');
  // Gmail's dark theme (its own setting, not the phone's: Angad's phone was light, his Gmail dark) recolours emails: white
  // text on our colours went dark, and the light page and cards went dark. Every background is set as background-image
  // (Gmail leaves those alone), white text sits in white() and dark text in dk(): Gmail-only CSS (u + .body) that undoes
  // its recolouring, so the email looks the same in its light and dark themes. Nothing changes in other apps. Emojis stay
  // outside both (inside, their colours would be flipped).
  // dk() is two white layers that cancel out (difference), so nothing shows behind the text in either theme. The first
  // version (black + white) left a grey box behind every line in Gmail's dark theme, which makes white #202124, not black
  // (Angad's phone, 20 Oct: "it's underlining everything"). If a Gmail can't blend, the worst case is a white box.
  const white = s => '<span class="jls" style="display:inline-block"><span class="jld" style="display:inline-block">' + s + '</span></span>';
  const dk = s => '<span class="jks" style="display:inline-block"><span class="jkd" style="display:block">' + s + '</span></span>';
  // Text inside a table always gets its own colour, size and weight: iPhone Mail can open an email in "quirks" mode, where
  // a table forgets the colour, size and weight around it (Angad's phone, 20 Oct: Day 4's title and words went dark on
  // the dark card, and the day titles thin). TXT is the usual body text.
  const TXT = F + 'font-size:15px;line-height:1.5;font-weight:400;color:#22222B;';
  /** An emoji beside a line of text (side by side: a long line would push the emoji onto its own line). */
  const iconRow = (emoji, s, size, ts) => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="width:' + (size || 26) + 'px;vertical-align:top;font-size:17px;line-height:1.5">' + emoji + '</td>' +
    '<td style="vertical-align:top;' + (ts || TXT) + '">' + dk(s) + '</td></tr></table>';
  /** A light card's outline: Gmail's dark theme turns a border black, so it's a frame of background-image instead
   *  (1px of the brand's line colour; 2px of its gradient for the first day on badge). */
  const framed = (style, inner, frame) => '<tr><td style="padding:' + (frame ? 2 : 1) + 'px;border-radius:23px;' + (frame || fill(S.line)) + '"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="border-radius:' + (frame ? 21 : 22) + 'px;' + fill('#ffffff') + style + '">' + inner + '</td></tr></table></td></tr>';
  const split = (s, wrap) => { const m = /^([^\x00-\x7E]\S*) (.*)$/.exec(s); return m ? m[1] + ' ' + wrap(m[2]) : wrap(s); };
  const fill = col => 'background:' + col + ';background-image:linear-gradient(' + col + ',' + col + ');';
  const stageBg = 'background:' + S.dark + ';background-image:' + S.stage + ';';
  const gradBg = 'background:' + S.solid + ';background-image:' + S.grad + ';';
  const btn = (label, url, solid) => '<a href="' + esc(url) + '" style="display:inline-block;margin:6px 6px 0 0;padding:12px 18px;border-radius:14px;' + F + 'font-weight:800;font-size:15px;text-decoration:none;' +
    (solid ? gradBg + 'color:#ffffff;border:0;">' + split(label, white) : fill(S.tint) + 'color:#22222B;border:0;">' + split(label, dk)) + '</a>';
  const bigBtn = (label, url) => '<a href="' + esc(url) + '" style="display:block;margin:10px 0 0;padding:16px 18px;border-radius:16px;text-align:center;' + F + 'font-weight:800;font-size:16px;text-decoration:none;color:#ffffff;' + gradBg + '">' + split(label, white) + '</a>';
  const gap = h => '<tr><td style="height:' + h + 'px;line-height:' + h + 'px;font-size:0">&nbsp;</td></tr>';
  /** "First: activate your login", as big as the buttons under it, with a mailto to whoever sent this email. */
  const resend = 'mailto:' + encodeURIComponent(u.email || '') + '?subject=' + encodeURIComponent('Please resend my DataByte email') +
    '&body=' + encodeURIComponent('Hi ' + String(u.name || '').split(' ')[0] + ',\n\nI can\'t find the email from DataByte to activate my login. Please could you send it again?\n\nThanks,\n' + first);
  const keyPanel = '<div style="margin:10px 0 0;padding:2px;border-radius:16px;' + gradBg + '"><div style="padding:14px 16px;border-radius:14px;background:#ffffff;background-image:linear-gradient(#ffffff,#ffffff);text-align:center;' + F + 'color:#22222B">' +
    '<div style="font-weight:800;font-size:16px;line-height:1.3">' + dk('🔑 First: activate your login') + '</div>' +
    '<div style="margin-top:4px;font-size:14px;line-height:1.45">' + dk('Open the email from <b>DataByte</b> (check Junk / Spam) and tap its link.') + '</div>' +
    '<a href="' + esc(resend) + '" style="display:inline-block;margin-top:8px;font-weight:700;font-size:14px;color:' + S.solid + ';text-decoration:underline">Can\'t find it? Tap to ask us to resend it</a></div></div>';
  /** A section heading like the app's: emoji tile, label, one line under it. */
  const head = (emoji, label, sub) => '<tr><td style="padding:28px 2px 12px;' + F + '"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
    '<td style="width:40px;height:40px;border-radius:13px;' + fill(S.tint) + 'text-align:center;font-size:19px;line-height:40px">' + emoji + '</td>' +
    '<td style="padding-left:12px;font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#22222B">' + dk(label) +
    (sub ? '<div style="font-size:14px;font-weight:500;letter-spacing:0;text-transform:none;color:#6E6C78;margin-top:2px">' + dk(sub) + '</div>' : '') + '</td></tr></table></td></tr>';
  const card = inner => framed('padding:20px;' + F + 'font-size:15px;line-height:1.5;color:#22222B', inner);
  /** The numbered tile (Business Development steps, the Week 1 cards): brand gradient, white number. */
  const tile = (n, size) => '<span style="display:inline-block;width:' + size + 'px;height:' + size + 'px;line-height:' + size + 'px;border-radius:' + Math.round(size / 3) + 'px;text-align:center;' + gradBg +
    'color:#ffffff;' + D_ + 'font-weight:400;font-size:' + Math.round(size * .46) + 'px">' + white(n) + '</span>';
  const pill = (emoji, t) => '<span style="display:inline-block;padding:6px 12px;border-radius:999px;' + F + 'font-weight:800;font-size:14px;line-height:1.5;' +
    fill(S.tint) + 'color:#22222B">' + emoji + ' ' + dk(t) + '</span>';
  /** The day's label, as the welcome page shows it: a dark pill. */
  const dayPill = t => '<span style="display:inline-block;padding:4px 11px;border-radius:999px;' + F + 'font-size:12px;line-height:1.5;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:#ffffff;' +
    fill(S.dark) + '">' + white(t) + '</span>';
  /** The Skill Ladder's level meter: how far into the week this day is. */
  const meter = (lit, total) => '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px"><tr>' +
    Array.from({ length: total }, (x, j) => '<td style="padding:0 ' + (j < total - 1 ? 4 : 0) + 'px 0 0"><div style="height:5px;border-radius:99px;font-size:0;line-height:0;' +
      (j < lit ? gradBg : fill(S.tint)) + '">&nbsp;</div></td>').join('') + '</tr></table>';
  const step = (n, t) => '<tr><td style="vertical-align:top;width:40px;padding:7px 0">' + tile(String(n), 30) + '</td><td style="padding:7px 0 7px 10px;' + TXT + 'line-height:1.45">' + dk(t) + '</td></tr>';
  const chip = (emoji, t) => '<span style="display:inline-block;margin:0 6px 8px 0;padding:9px 14px;border-radius:14px;' + fill(S.tint) + 'color:#22222B;font-weight:700;font-size:15px">' + emoji + ' ' + dk(t) + '</span>';
  const pre = '<div style="display:none;max-height:0;overflow:hidden;opacity:0">You\'re in, ' + esc(first) + ' 🎉 Day 1: ' + esc(longDate(d1)) + ' @ 1:30 PM. Activate your login from DataByte\'s email, download FieldIQ and read your ' + esc(o.playbook[0]) + ' before you come in.</div>';

  // Week 1: a card a day, stepping up to the first day on badge (framed in the brand's gradient, like Mastery on the ladder).
  // All four white: the dark Day 4 card was hard to read on iPhone Mail (Angad, 20 Oct: "do it in the same white background")
  // Day 4 onwards for both companies (Angad, 20 Oct: LINK "should be Thursday onwards like on JUSS")
  const W = o.week1, dayName = i => 'Day ' + (i + 1) + (i === W.length - 1 ? ' onwards' : '') + ' · ' + longDate(addDays(d1, i));
  const day1More = '<div style="margin-top:12px">' + iconRow('📍', esc(CONFIG.OFFICE_ADDRESS) + '<br><span style="color:#6E6C78;font-size:13px">2 mins from Slough station</span>') + '</div>' +
    '<div style="margin-top:4px">' + btn('🗺️ Google Maps', o.maps, true) + btn('📅 Add to calendar', gcal) + '</div>';
  const dayCard = (r, i) => {
    const last = i === W.length - 1;
    const inner = meter(i + 1, W.length) +
      '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td style="width:58px;vertical-align:middle">' + tile('0' + (i + 1), 46) + '</td>' +
      '<td style="vertical-align:middle;padding-left:12px">' + dayPill(esc(dayName(i))) +
        '<div style="margin:6px 0 0">' + iconRow(r[0], esc(r[1]), 30, F + 'font-size:20px;font-weight:900;letter-spacing:-.01em;line-height:1.25;color:#22222B;') + '</div></td></tr>' +
      '<tr><td colspan="2" style="padding-top:12px">' + pill('⏰', esc(r[2])) +
        '<div style="margin-top:10px;' + TXT + 'color:#3A3942">' + dk(esc(r[3])) + '</div>' + (i === 0 ? day1More : '') +
      '</td></tr></table>';
    return framed('padding:18px 20px 20px;' + TXT, inner, last ? gradBg : '') + (last ? '' : gap(10));
  };

  const logoW = co === 'JUSS' ? 90 : 51;  // the logo's width at 56px high, so its box keeps its shape before the image loads
  // iPhone Mail underlined every date and time as a link (Angad's phone, 20 Oct): the meta asks it not to, and the CSS makes
  // any it still finds look like the text around them (phone numbers stay tappable)
  const html = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light">' +
    '<meta name="format-detection" content="date=no,address=no,email=no">' +
    '<style>a[x-apple-data-detectors]{color:inherit!important;text-decoration:none!important;font-size:inherit!important;font-family:inherit!important;font-weight:inherit!important;line-height:inherit!important}' +
    'u + .body .jls{background:#000;mix-blend-mode:screen}u + .body .jld{background:#000;mix-blend-mode:difference}' +
    'u + .body .jks{background:#fff;mix-blend-mode:difference}u + .body .jkd{background:#fff;mix-blend-mode:difference}</style></head>' +
    '<body class="body" style="margin:0;padding:0;' + fill(S.bg) + '">' + pre +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="' + fill(S.bg) + '"><tr><td align="center" style="padding:18px 12px 30px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">' +
    // Hero: the app's dark stage with the brand's light on it
    '<tr><td style="border-radius:28px;padding:24px 24px 28px;' + stageBg + F + 'color:#ffffff">' +
      '<div style="height:5px;width:64px;border-radius:99px;font-size:0;line-height:0;margin:0 0 18px;' + gradBg + '">&nbsp;</div>' +
      (img ? '<div style="display:inline-block;' + fill('#ffffff') + 'border-radius:18px;padding:8px 12px;margin-bottom:18px"><img src="' + img + 'logo-' + co.toLowerCase() + '.png" alt="' + esc(o.brand) + '" width="' + logoW + '" height="56" style="display:block;width:' + logoW + 'px;height:56px;border:0"></div>' : '') +
      '<div style="font-size:12px;font-weight:800;letter-spacing:.18em;text-transform:uppercase;margin:0 0 6px">' + white(esc(o.brand) + ' · BA Academy') + '</div>' +
      '<div style="font-size:32px;line-height:1.1;font-weight:900;letter-spacing:-.02em;margin:0 0 12px">' + white('You\'re in, ' + esc(first)) + ' 🎉</div>' +
      '<div style="font-size:17px;line-height:1.45;margin:0 0 18px">' + white('Welcome to the <b>' + esc(o.brand) + '</b> team, and <b>Congratulations</b> on being selected to join us!') + '</div>' +
      // The date with its emoji in a cell of its own: on a narrow phone the 📅 sat alone on a line above the date
      '<div style="display:inline-block;border-radius:999px;' + gradBg + '"><table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
        '<td style="padding:10px 0 10px 16px;font-size:17px;line-height:1.3;vertical-align:middle">📅</td>' +
        '<td style="padding:10px 16px 10px 8px;font-weight:800;font-size:15px;line-height:1.3;vertical-align:middle;color:#ffffff">' + white(esc(longDate(d1)) + ' · 1:30 PM') + '</td></tr></table></div>' +
    '</td></tr>' +
    '<tr><td style="padding:22px 6px 0;' + F + 'font-size:15px;line-height:1.6;color:#3A3942">' + dk('Hi ' + esc(first) + ', you’re coming on board at an exciting time as we continue to expand our business and head into a highly productive season. ' +
      'We’re confident that with your enthusiasm and dedication, you’ll thrive in your new role as a <b>Brand Ambassador</b>. Product training and sales coaching begins <b>' + esc(longDate(d1)) + ' @ 1:30 PM</b>.') + '</td></tr>' +
    // A reply is the strongest "this isn't spam" signal there is, and tells Jess / Rubal it arrived
    '<tr><td style="padding:16px 0 0"><div style="border:2px dashed ' + S.solid + ';border-radius:16px;padding:12px 16px;' + fill('#ffffff') + F + 'font-size:15px;line-height:1.45;color:#22222B">' +
      iconRow('✅', '<b>Quick one:</b> reply <b>GOT IT</b> to this email so we know it reached you.') + '</div></td></tr>' +
    // Their Week 1 plan + CONFIRM straight after (Angad, 20 Oct), then the week day by day
    (wUrl ? '<tr><td style="padding:6px 0 0">' + bigBtn('👀 See my Week 1 plan + CONFIRM', wUrl) +
      '<div style="' + F + 'font-size:13px;color:#6E6C78;text-align:center;margin-top:8px">' + dk('Your welcome page, with the Sales Skill Ladder. Tap <b>CONFIRM</b> so we know you’re coming.') + '</div></td></tr>' : '') +
    head('🗓️', 'Your Week 1', 'From induction to your first day on badge') +
    W.map(dayCard).join('') +
    // Before Day 1
    head('⚡', 'Before Day 1', 'Two minutes now saves you an hour on Day 1') +
    card('<table role="presentation" width="100%" cellpadding="0" cellspacing="0">' +
      // FieldIQ won't log anyone in until they've tapped the link in its own invite (Rubal, 23 Oct: "Your account isn't activated yet").
      // Angad, 29 Oct (Arifah hit it again): the order in bold, and that exact message with its fix, so they sort it themselves
      // FieldIQ has no invite of its own (found 5 Nov in Databyte): it signs in with their Databyte login, which the link in Databyte's own
      // welcome email activates (On-Boarding → tick them → ⋮ → Send Welcome Email; adding someone sends nothing). Arifah, who hit "Your
      // account isn't activated yet" on 29 Oct, was still "Ready To Send Welcome Message" on 5 Nov. TFO's download page: "sign in using
      // your usual Databyte details"; the app is unlisted on the App Store, so the first download goes through that page (Angad, 5 Nov).
      step(1, '<b>Activate your login first:</b> look for the email from <b>DataByte</b> (check Junk / Spam) and tap its link to activate your account. <b>Then</b> get FieldIQ through TFO\'s download page below (it isn\'t in the App Store search: iPhone users must use the link on that page), sign in with that same email and your DataByte password, and complete your vetting form before your first day.' +
        '<br><br>⚠️ <b>FieldIQ says “Your account isn\'t activated yet”?</b> You haven\'t tapped the link in DataByte\'s email yet. Can\'t find that email, or forgotten your password? Reply to this email and we\'ll sort it.') +
      (o.preCoaching ? step(2, 'Complete the short online <b>Pre-Coaching Module</b>: around <b>15–20 minutes</b> of short videos and quick questions. It’s important it’s done before ' + DAYS_LONG[weekday(d1)] + ', so you’re fully prepared for coaching.') : '') +
      // Our email doesn't make their playbook login (5 Nov live test): they make it themselves, as the Day 1 WhatsApp already says
      step(o.preCoaching ? 3 : 2, 'Read your <b>' + esc(o.playbook[0]) + '</b>, so you walk in on Day 1 already knowing how we work. First time? Tap <b>New BA – set up profile</b> to make your login.') +
      // Step 1 as visible as the FieldIQ button (Angad, 5 Nov). The link that activates their login is personal and only in DataByte's
      // own email, so this can't be a link to it: it's a panel, and the one thing they can tap there is asking us to resend it.
      '</table>' + keyPanel + bigBtn('📲 Then: get FieldIQ (TFO\'s download page)', ONBOARD.FIELDIQ_URL) + (o.preCoaching ? bigBtn('📝 Open the Pre-Coaching Module', o.preCoaching[1]) : '') +
      bigBtn('📘 Open my ' + esc(o.playbook[0]), pbUrl)) +
    // Bring
    head('🎒', 'Bring with you') +
    card(chip('📝', 'Notepad &amp; pen') + chip('🪪', 'Photo ID') + chip('🔑', 'Your right-to-work share code')) +
    // Get ready
    head('📚', 'Get ready') +
    card('<p style="margin:0">' + dk((co === 'JUSS' ? 'We highly recommend you read up on our client, <b>' + esc(client[0]) + '</b>, ahead of your training.' : 'Read up and do some research on our client, <b>' + esc(client[0]) + '</b>, before your product coaching.') +
      ' And check out the team in our online magazine!') + '</p><div style="margin-top:6px">' + btn('🌐 ' + esc(client[0]), client[1], true) + btn('📖 ' + esc(o.magazine[0]), o.magazine[1]) +
      (o.website ? btn('✨ ' + esc(o.website[0]), o.website[1]) : '') + '</div>') +
    // Sign-off, as a signature card
    gap(24) +
    card('<div style="margin:0 0 16px">' + iconRow('💬', 'Any questions' + (co === 'JUSS' ? ' regarding anything' : '') + ', just reply to this email or call <b>' + esc(o.phone) + '</b>.') +
      '<div style="height:8px;font-size:0;line-height:0">&nbsp;</div>' + iconRow('🔥', 'I’ll be in the office to meet you when you arrive. Excited to work with you!') + '</div>' +
      '<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="width:58px;vertical-align:middle">' + tile(initialsOf(u.name), 48) + '</td>' +
      '<td style="padding-left:12px;vertical-align:middle;' + TXT + 'line-height:1.35"><div style="font-size:13px;color:#6E6C78">' + dk('Thanks, Kind Regards,') + '</div>' +
      '<div style="font-size:17px">' + dk('<b>' + esc(u.name) + '</b>') + '</div><div style="font-weight:700">' + dk(esc(signCo)) + '</div></td></tr></table>') +
    '<tr><td style="padding:18px 6px 0;' + F + 'font-size:12px;line-height:1.5;color:#8A8794;text-align:center">' + dk(esc(o.brand) + ' · ' + esc(CONFIG.OFFICE_ADDRESS)) + '</td></tr>' +
    '</table></td></tr></table></body></html>';
  const text = 'Hi ' + first + ',\n\nWelcome to the ' + o.brand + ' team, and Congratulations on being selected to join us!\n\n' +
    'Product training and sales coaching begins ' + longDate(d1) + ' @ 1:30 PM.\n\n' +
    'Quick one: reply GOT IT to this email so we know it reached you.\n\n' +
    (wUrl ? 'Your Week 1 plan + CONFIRM: ' + wUrl + '\n\n' : '') +
    'YOUR WEEK 1\n' + W.map((r, i) => dayName(i) + ': ' + r[1] + ', ' + r[2] + '. ' + r[3]).join('\n') + '\n' +
    'Address: ' + CONFIG.OFFICE_ADDRESS + ' · ' + o.maps + '\n' +
    '\nBEFORE DAY 1\n1. Activate your login first: look for the email from DataByte (check Junk / Spam) and tap its link to activate your account. Then get FieldIQ through TFO\'s download page (' + ONBOARD.FIELDIQ_URL + '; it isn\'t in the App Store search, use the link on that page), sign in with that same email and your DataByte password, and complete your vetting form before your first day.\n' +
    '   FieldIQ says "Your account isn\'t activated yet"? You haven\'t tapped the link in DataByte\'s email yet. Can\'t find that email, or forgotten your password? Reply to this email and we\'ll sort it.\n' +
    (o.preCoaching ? '2. Complete the Pre-Coaching Module (15-20 minutes): ' + o.preCoaching[1] + '\n' : '') +
    (o.preCoaching ? '3' : '2') + '. Read your ' + o.playbook[0] + ': ' + pbUrl + ' (first time? Tap "New BA – set up profile" to make your login)\n' +
    '\nBRING: notepad and pen, photo ID, your right-to-work share code\n' +
    '\nGet ready: ' + client[0] + ' ' + client[1] + ' · ' + o.magazine[0] + ' ' + o.magazine[1] + (o.website ? ' · ' + o.website[1] : '') + '\n' +
    '\nAny questions, just reply to this email or call ' + o.phone + '.\nI’ll be in the office to meet you when you arrive. Excited to work with you!\n\nThanks,\nKind Regards,\n' + u.name + '\n' + signCo;
  return { to: c.email, subject: o.brand + ' - Your Brand Ambassador Journey Begins!', html: html, text: text };
}
function onboardPreview(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const c = getC(req.id);
  if (!onboardable(c)) throw new Error('Only people booked onto the Academy are onboarded.');
  const pick = brandPick(req, u), s = welcomeSender(c, u, pick);
  return Object.assign(onboardEmail(c, s, pick), { from: s.name + ' <' + s.email + '>', notReady: welcomeNotReady(s), co: brandCo(c, pick) });
}
/** The company the recruitment team has on screen as they send (LINK / JUSS), so it goes exactly as previewed. Anyone else: ''. */
function brandPick(req, u) { return (req.co === 'LINK' || req.co === 'JUSS') && onRecruitTeam(u) ? req.co : ''; }
/** Goes from the sender's own address if they're on the recruitment team (Jess / Rubal / Fiza), else the company's (ONBOARD.*.from),
 *  signed by them: replies go straight to them. No copy back to the sender (Angad, 22 Oct: "it shouldn't come back as a
 *  BCC"); the app's card and Log say who sent it and when. No wait for Databyte (Angad, 27 Oct): the team does that by hand. */
function onboardSend(req, u) {
  if (!isAdmin(u)) throw new Error('Admin only');
  const c = getC(req.id);
  if (!onboardable(c)) throw new Error('Only people booked onto the Academy are onboarded.');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email || '')) throw new Error('No valid email for ' + c.full_name + '.');
  const pick = brandPick(req, u), s = welcomeSender(c, u, pick), bad = welcomeNotReady(s);
  if (bad) throw new Error(bad);
  unlockPlaybook(c, brandCo(c, pick), u);  // their playbook is open before they tap the link (after launch)
  const m = onboardEmail(c, s, pick), brand = ONBOARD[brandCo(c, pick)].brand;
  const opts = { htmlBody: m.html, name: s.name + ' | ' + brand };
  if (s.email !== scriptEmail()) opts.from = s.email;
  return withLock(() => {
    const x = getC(req.id);
    x.onboard_email_at = nowStr(); x.onboard_email_by = u.name;
    writeRow('Candidates', x);
    // Sent once it's recorded, with the lock held (23 Dec 2026: sent before the lock, a busy moment answered "Trying again…" with the
    // email already on its way and nothing recorded, so the second tap sent it twice)
    GmailApp.sendEmail(m.to, m.subject, m.text, opts);
    log(u, 'welcome_email', x.id, 'from ' + s.email);  // their address stays on the candidate only (GDPR)
    return shape(x, u);
  });
}

// ───── Welcome emails only ever go from the recruitment team's own addresses (Jess, Rubal, Fiza), never this script's own ─────
// One-time, by whoever owns this script: Gmail → Settings → Accounts → "Send mail as" → add each one, then run setupWelcomeEmail.
/** You (your own address), if you're on the recruitment team: any of you can send either company's.
 *  Anyone else (Angad, Satpal): the company's (LINK: Jess, JUSS: Rubal). */
function welcomeSender(c, u, pick) {
  const me = recruitTeam().filter(t => t.id === u.id)[0];
  if (me) return { name: me.name, email: me.email };
  const team = thanksTeam(), k = brandCo(c, pick);
  return { name: team[k].name || (k === 'JUSS' ? 'Rubal Oshan' : 'Jess Grace'), email: ONBOARD[k].from };
}
/** "Jess Grace" → "JG": the signature card's tile. */
function initialsOf(name) { return String(name || '').trim().split(/\s+/).map(p => p.charAt(0)).join('').slice(0, 2).toUpperCase(); }
/** The company someone works for, from their email address ('' if it's neither company's). */
function homeCo(email) { const e = String(email || '').toLowerCase(); return /@jussmarketing\./.test(e) ? 'JUSS' : /@linkmarketing\./.test(e) ? 'LINK' : ''; }
function scriptEmail() { try { return String(Session.getEffectiveUser().getEmail()).toLowerCase(); } catch (e) { return ''; } }
/** Addresses this script's Gmail can send as: its own + its "Send mail as" addresses (checked every 10 minutes). */
function sendableFrom() {
  const cache = CacheService.getScriptCache(), hit = cache.get('send_as');
  if (hit) return JSON.parse(hit);
  let list = [];
  try { list = [scriptEmail()].concat(GmailApp.getAliases().map(x => String(x).toLowerCase())); } catch (e) { console.error(e); }
  // No "Send mail as" addresses can also mean Google was slow to answer (Vercel waits 3 s, then uses the last answer it
  // kept): ask again in 15 seconds, not ten minutes, so a second tap on Send works (22 Oct)
  cache.put('send_as', JSON.stringify(list), list.length > 1 ? 600 : 15);
  return list;
}
function welcomeNotReady(s) {
  return sendableFrom().indexOf(s.email) >= 0 ? '' : 'Can\'t send as ' + s.email + ' yet. Angad: add it in Gmail → Settings → Accounts → "Send mail as" (SETUP.md, "Welcome emails"), then try again in a few minutes.';
}
/** For the admin cards: who each brand's welcome email comes from, and whether it's ready.
 *  mine: your own address, if you're on the recruitment team (then it always comes from you). */
function welcomeFromInfo(u) {
  const team = thanksTeam(), can = sendableFrom(), out = {};
  ['LINK', 'JUSS'].forEach(k => { out[k] = { name: team[k] ? team[k].name : '', email: ONBOARD[k].from, ready: can.indexOf(ONBOARD[k].from) >= 0 }; });
  const me = u ? recruitTeam().filter(t => t.id === u.id)[0] : null;
  out.mine = me ? { name: me.name, email: me.email, ready: can.indexOf(me.email) >= 0 } : null;
  return out;
}
/** Run once from the Apps Script editor (after adding the "Send mail as" addresses): approves Gmail and says what's ready. */
function setupWelcomeEmail() {
  CacheService.getScriptCache().remove('send_as');
  const can = sendableFrom();
  console.log('This script sends as: ' + can.join(', '));
  const all = [ONBOARD.LINK.from, ONBOARD.JUSS.from].concat(recruitTeam().map(t => t.email), (CONFIG.RECRUIT_TEAM || []).map(e => String(e).toLowerCase()).filter(e => e.indexOf('@') >= 0));
  all.filter((a, i) => all.indexOf(a) === i).forEach(a => console.log(can.indexOf(a) >= 0 ? '✅ ' + a + ' ready' : '❌ ' + a + ': add it in Gmail → Settings → Accounts → "Send mail as", then run this again'));
}

function firstNames(list, max) {
  const f = list.map(c => c.full_name.split(' ')[0]);
  return f.slice(0, max || 4).join(', ') + (f.length > (max || 4) ? ' +' + (f.length - (max || 4)) : '');
}
function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

/** Mon–Thu 18:00: every booker with appointments gets their day (who came in, evaluations) and who still needs closing. */
function dailyDigests(today) {
  const rows = readTable('Candidates').filter(c => c.week_ending === weekEnding(today));
  usersAll().filter(u => has(u, 'booker') && (truthy(u.active) || successorsOf(u).length)).forEach(u => {
    const d = digestFor(u, rows, today);
    if (d) notify([u], whose(u, d.title), d.body, '');
  });
}
function digestFor(u, rows, today) {
  const mine = rows.filter(c => c.booker_id === u.id);
  const names = list => firstNames(list, 3);
  const came = mine.filter(c => c.attended_date === today && !payExclusion(c));  // attended, as on the poster: non-qualifiers left out
  const evals = mine.filter(c => c.attended_date === today && c.eval_at);
  // Still to close: in the room this week, no outcome yet (evaluated ones first: they're the hottest)
  const toClose = mine.filter(c => truthy(c.in_room) && !c.outcome && !noCallNeeded(c)).sort((a, b) => (b.eval_at ? 1 : 0) - (a.eval_at ? 1 : 0));
  const toSend = mine.filter(c => c.outcome === 'Academy booked' && c.welcome_token && !c.offer_sent_at && c.admin_status !== 'pending' && c.admin_status !== 'rejected');
  const toConfirm = mine.filter(c => c.outcome === 'Academy booked' && c.offer_sent_at && !c.academy_confirmed_at);
  if (!came.length && !evals.length && !toClose.length && !toSend.length) return null;  // nothing to say: no message
  const net = mine.filter(c => !payExclusion(c)).length, target = CONFIG.PAY_TARGET;
  const day = 'Today: ' + came.length + ' attended · ' + plural(evals.length, 'evaluation');
  const title = came.length || evals.length ? '📊 ' + day + (toClose.length ? ' · ' + toClose.length + ' to close' : '')
    : '📞 ' + toClose.length + ' still to close this week';
  const lines = [];
  if (toClose.length) lines.push('📞 Close: ' + names(toClose));
  if (toSend.length) lines.push('🎉 Send Day 1 details: ' + names(toSend));
  if (toConfirm.length) lines.push('⏳ Day 1 not confirmed yet: ' + names(toConfirm));
  if (!toClose.length && !toSend.length) lines.push('✅ All closed. Nice work.');
  if (!isAdmin(u)) lines.push('Week: ' + net + '/' + target + ' net attended');
  return { title: title, body: lines.join('\n') };
}

/** One booker's week (Mon–Fri, rated by the presenter): booked, not booked, no outcome yet, Day 1 WhatsApp sent or not. */
function weekStats(u, rows) {
  const mine = rows.filter(c => c.booker_id === u.id && truthy(c.in_room));
  const booked = mine.filter(c => c.outcome === 'Academy booked' && c.admin_status !== 'rejected');
  const waiting = booked.filter(c => c.admin_status === 'pending');  // waiting for an admin: nothing for the booker to send yet (11 Nov: the roundup said "Day 1 text NOT sent")
  return {
    user: u, name: u.name, all: mine, booked: booked, waiting: waiting,
    notBooked: mine.filter(c => c.outcome && booked.indexOf(c) < 0),
    open: mine.filter(c => !c.outcome && !noCallNeeded(c)),
    sent: booked.filter(c => c.offer_sent_at), unsent: booked.filter(c => !c.offer_sent_at && waiting.indexOf(c) < 0),
    net: rows.filter(c => c.booker_id === u.id && !payExclusion(c)).length,
  };
}
/** Friday 15:00: each booker's week roundup, then the team roundup to admins. */
function weeklyRoundups(today) {
  const rows = readTable('Candidates').filter(c => c.week_ending === weekEnding(today));
  const users = usersAll().filter(u => truthy(u.active) || successorsOf(u).length);
  const stats = users.filter(u => has(u, 'booker')).map(u => weekStats(u, rows)).filter(s => s.all.length);
  // A BA's own bookings (17 Dec): a line on their roundup; someone with bookings but no check-ins this week still hears how the week went
  const bas = users.filter(u => truthy(u.active) && ownBook(u)).map(u => ({ u: u, w: baWeek(u, today) })).filter(x => x.w.booked || x.w.next), baOf = {};
  bas.forEach(x => { baOf[x.u.id] = x.w; });
  stats.forEach(s => { const r = roundupFor(s), w = baOf[s.user.id]; notify([s.user], whose(s.user, r.title), r.body + (w ? '\n' + w.line : ''), 'chase'); });
  bas.filter(x => !stats.some(s => s.user.id === x.u.id)).forEach(x => notify([x.u], '📅 Your bookings this week: ' + x.w.booked + ' booked · ' + x.w.came + ' came', x.w.line, 'book'));
  const admins = users.filter(x => truthy(x.active) && isAdmin(x));
  if (CONFIG.TEAM_ROUNDUP && admins.length && stats.length) { const t = teamRoundup(stats, rows); notify(admins, t.title, t.body + '\nTap to chase them in one go.', 'chase'); }
}
function roundupFor(s) {
  const target = CONFIG.PAY_TARGET, lines = [];
  if (s.booked.length) lines.push('✅ Booked: ' + firstNames(s.booked));
  if (s.notBooked.length) lines.push('❌ Not booked: ' + firstNames(s.notBooked));
  if (s.open.length) lines.push('📞 No outcome yet: ' + firstNames(s.open) + ' (due ' + deadlineLabel() + ')');
  if (s.sent.length) lines.push('📲 Day 1 text sent: ' + firstNames(s.sent));
  if (s.unsent.length) lines.push('⚠️ Day 1 text NOT sent: ' + firstNames(s.unsent));
  if (s.waiting.length) lines.push('⏳ Waiting for an admin: ' + firstNames(s.waiting));
  if (!isAdmin(s.user)) lines.push('Net ' + s.net + '/' + target + (s.net >= target ? ' ✅ target hit 🔥' : ' · ' + (target - s.net) + ' short'));
  return { title: '🏁 Week roundup: ' + plural(s.net, 'appointment') + ' · ' + s.booked.length + ' booked', body: lines.join('\n') };  // = their net, as on the poster
}
/** Appointments = attended, the same number as the Friday poster's weekly total (everyone, non-qualifiers left out). */
function teamRoundup(stats, rows) {
  const sum = k => stats.reduce((n, s) => n + s[k].length, 0);
  const lines = [
    '✅ Booked ' + sum('booked') + ' · ❌ Not booked ' + sum('notBooked') + ' · 📞 No outcome ' + sum('open'),
    '📲 Day 1 texts sent ' + sum('sent') + '/' + sum('booked'),
  ];
  // Anyone with loose ends first, then the rest by appointments
  stats.slice().sort((a, b) => (b.open.length + b.unsent.length > 0) - (a.open.length + a.unsent.length > 0) || b.all.length - a.all.length).forEach(s => {
    const loose = s.open.length + s.unsent.length > 0;
    lines.push((loose ? '⚠️ ' : '') + s.name + ': ' + s.net + ' attended · ' + s.booked.length + ' booked · ' + s.notBooked.length + ' not' +
      (s.open.length ? ' · ' + s.open.length + ' no outcome' : '') + ' · texts ' + s.sent.length + '/' + s.booked.length);
  });
  return { title: '📋 Team week: ' + rows.filter(c => !payExclusion(c)).length + ' appointments · ' + sum('booked') + ' booked', body: lines.join('\n') };
}

/** Daily 02:00 — GDPR, as promised on the check-in page: full details for 12 weeks, then only the basics,
 *  everything deleted after 6 months. Also tidies expired sessions/codes. */
function dailyMaintenance() {
  const today = todayStr(), cutoff = addDays(today, -CONFIG.RETENTION_DAYS), trim = addDays(today, -CONFIG.FULL_DETAILS_DAYS);
  withLock(() => {
    deleteWhere('Candidates', r => r.attended_date && r.attended_date < cutoff);
    deleteWhere('History', r => r.attended_date && r.attended_date < cutoff);
    deleteWhere('Sessions', r => r.expires < nowStr());
    deleteWhere('Codes', r => r.expires < nowStr());
    deleteWhere('Log', r => { const t = tsText(r.at); return !!t && t.slice(0, 10) < cutoff; });  // times can be real dates in this tab
    deleteWhere('Bookings', r => !!r.slot_date && r.slot_date < cutoff);
    trimOldDetails(trim);
    trimOldBookings(trim);
    // Website applicants: gone KEEP_DAYS after they applied (before the website's own copy goes), their answers after 12 weeks
    deleteWhere('Applicants', r => !!r.applied_at && String(r.applied_at).slice(0, 10) < addDays(today, -CONFIG.WEB.KEEP_DAYS));
    trimOldApplicants(trim, today);
  });
}
/** After 12 weeks: keep name, contact, booker, result and what pay needs (to spot repeat applicants); wipe the rest,
 *  including evaluation answers (and the convictions answer), presenter notes and comments. */
// Not visa_expiry or rag: a non-qualifier (visa expired) and a walk out (W) stay what they were, so past weeks' figures and pay
// never change when the details go (they're deleted with everything else at 6 months)
const TRIM_FIELDS = ['resume_token', 'booker_typed', 'stars', 'tags', 'notes',
  'q1_excitement', 'q2_stood_out', 'q3_reason', 'q4_situation', 'q4_looking_for', 'q5_start_date', 'q6_days', 'q7_commute',
  'q8_resilience', 'q9_results_paid', 'q9_results_detail', 'q10_door', 'q11_coach', 'q12_bdp_stage', 'q12_bdp_why',
  'q13_unspent', 'q14_questions', 'outcome_notes', 'admin_note', 'welcome_token', 'p_why_sales', 'p_why_sales_note', 'p_interesting', 'booking_note'];
function trimOldDetails(before) {
  let n = 0;
  readTable('Candidates').forEach(r => {
    const log = withoutNotes(r.outcome_log);  // the call log keeps who / when / outcome; its notes go with outcome_notes
    if (!r.attended_date || r.attended_date >= before || (!TRIM_FIELDS.some(k => r[k]) && log === r.outcome_log)) return;
    TRIM_FIELDS.forEach(k => { r[k] = ''; });
    r.outcome_log = log;
    writeRow('Candidates', r); n++;
  });
  return n;
}
function withoutNotes(json) {
  if (!json) return '';
  try { return JSON.stringify(JSON.parse(json).map(e => { const o = Object.assign({}, e); delete o.n; return o; })); } catch (e) { return ''; }
}
function deleteWhere(name, pred) {
  const rows = readTable(name).filter(pred).map(r => r._row).sort((a, b) => b - a);
  const sh = sheet(name);
  // Delete runs of neighbouring rows in one go (an old history import can be a block of 1,000+ rows)
  for (let i = 0; i < rows.length;) {
    let j = i; while (j + 1 < rows.length && rows[j + 1] === rows[j] - 1) j++;
    sh.deleteRows(rows[j], j - i + 1);
    i = j + 1;
  }
  delete MEMO[name];
  return rows.length;
}

// ───────────────────────── ONE-OFF SETUP (run from editor) ─────────────────────────
/** Creates the tabs, your admin account and the scheduled alerts. Safe to run again. */
function setup() {
  const book = CONFIG.SHEET_ID ? SpreadsheetApp.openById(CONFIG.SHEET_ID) : SpreadsheetApp.getActive();
  if (!book) throw new Error('Set CONFIG.SHEET_ID to the ID of the data Sheet.');
  PropertiesService.getScriptProperties().setProperty('SS_ID', book.getId());
  Object.keys(SHEETS).forEach(name => {
    let sh = book.getSheetByName(name);
    if (!sh) sh = book.insertSheet(name);
    const cols = SHEETS[name];
    ensureCols(sh, cols.length, name);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@'); // keep phone numbers & dates as text
  });
  ['Sheet1', 'Sheet 1'].forEach(n => { const s = book.getSheetByName(n); if (s && book.getSheets().length > 1) book.deleteSheet(s); });

  usersChanged();
  const existing = readTable('Users').map(u => u.email.toLowerCase());
  ADMINS.forEach(a => {
    if (existing.indexOf(a.email) < 0) {
      appendRow('Users', { id: uid(), name: a.name, email: a.email, company: a.company, roles: 'admin', active: 'TRUE', created_at: nowStr() });
    }
  });
  usersChanged();
  const email = ADMINS.map(a => a.email).join(', ');
  installTriggers();
  return 'Setup complete. Admin: ' + email;
}
/** The scheduled alerts (Google's timers). On Vercel, vercel.json's cron runs the same functions instead. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('weeklyProgressEmails').timeBased().onWeekDay(ScriptApp.WeekDay.WEDNESDAY).atHour(10).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('weeklyProgressEmails').timeBased().onWeekDay(ScriptApp.WeekDay.FRIDAY).atHour(10).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('saturdayDeadlineEmails').timeBased().onWeekDay(ScriptApp.WeekDay.SATURDAY).atHour(14).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('mondayPayReportEmail').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(9).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('dailyMaintenance').timeBased().everyDays(1).atHour(2).inTimezone(CONFIG.TZ).create();
  ScriptApp.newTrigger('keepWarm').timeBased().everyMinutes(5).create();
}

/**
 * Imports the last 6 months of the old Google Form sheet into the History tab,
 * so repeat candidates are spotted from day one. Run once from the editor.
 */
function importHistory() {
  const srcId = PropertiesService.getScriptProperties().getProperty('HISTORY_SOURCE_ID') || CONFIG.HISTORY_SOURCE_ID;
  if (!srcId) throw new Error('Set the Script Property HISTORY_SOURCE_ID (the old form sheet) first.');
  const src = SpreadsheetApp.openById(srcId).getSheetByName(CONFIG.HISTORY_SOURCE_TAB);
  const values = src.getDataRange().getValues();
  const head = values.shift().map(h => String(h).toLowerCase());
  const col = re => head.findIndex(h => re.test(h));
  const iName = col(/full name/), iPhone = col(/phone/), iEmail = col(/email/), iBooker = col(/booked you/), iPres = col(/presentation run by/);
  const cutoff = addDays(todayStr(), -CONFIG.RETENTION_DAYS);
  const out = [];
  values.forEach(r => {
    const ts = r[0];
    if (!(ts instanceof Date)) return;
    const d = Utilities.formatDate(ts, CONFIG.TZ, 'yyyy-MM-dd');
    if (d < cutoff) return;
    out.push([d, cleanName(r[iName]), normMobile(r[iPhone]), String(r[iEmail] || '').trim().toLowerCase(),
      String(r[iBooker] || '').trim(), String(r[iPres] || '').trim()]);
  });
  const h = sheet('History');
  if (h.getLastRow() > 1) h.getRange(2, 1, h.getLastRow() - 1, SHEETS.History.length).clearContent();
  ensureRows(h, out.length + 1, SHEETS.History.length);
  if (out.length) h.getRange(2, 1, out.length, SHEETS.History.length).setValues(out);
  return 'Imported ' + out.length + ' rows from the last 6 months.';
}
