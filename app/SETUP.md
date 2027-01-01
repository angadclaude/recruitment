# Setting up the Recruitment App (about 25 minutes, one time)

**How it fits together:**

| Piece | What it does | Cost |
|---|---|---|
| **Google Sheet + Apps Script** | Stores the data (private) and runs the rules, logins and alerts | £0 |
| **Vercel** (project `jl-recruitment`, linked to this repo) | Hosts the app people open: the slide QR codes, welcome pages, staff app | Part of the Link Marketing Vercel Pro plan |
| **OneSignal** | Sends the phone push notifications | £0 (free plan) |

Your app's address: **https://jl-recruitment.vercel.app/**

*(Until 18 Oct 2026 it lived at https://angadclaude.github.io/recruitment/join/. GitHub Pages is still on, only to forward old links, QR codes and home-screen icons to the new address, logged in. Keep it on.)*

---

## Part A. Google: the data and the brain (5 min)

### A1. Open the Sheet
Already created in your Drive: **Recruitment App — DO NOT EDIT** (https://docs.google.com/spreadsheets/d/1QThJvy6l7HPrHQaa9jQst7tFmeCRqUZSWaI8oSxm--0/edit).

### A2. Paste in the code (one file)
1. In the Sheet: **Extensions → Apps Script**.
2. Open https://raw.githubusercontent.com/angadclaude/recruitment/main/app/src/Code.gs in a new tab → **Ctrl/Cmd + A** → **Ctrl/Cmd + C**.
3. Back in Apps Script, click inside `Code.gs` → **Ctrl/Cmd + A** → **Ctrl/Cmd + V** → 💾 **Save**.

### A3. Run setup
Choose **`setup`** in the dropdown → **▶ Run** → **Review permissions** → choose your account → **Advanced → Go to Untitled project (unsafe) → Allow**.
This creates the tabs, the 4 admins (Angad, Jess, Satpal, Rubal) and the scheduled alerts.

### A4. Import the last 6 months (for repeat candidates)
Choose **`importHistory`** → **▶ Run**.

### A5. Publish
**Deploy → New deployment → ⚙️ → Web app** → Execute as **Me**, Who has access **Anyone** → **Deploy**.
Copy the **Web app URL** (ends in `/exec`). You need it in B2.

*(Only using Google, without the Vercel web address? Set `PUBLIC_URL: ''` in Code.gs and also add the HTML files `Index`, `Styles`, `JS`, `Logos` and `QR` from `src/`.)*

---

## Part B. Vercel: the app people open (5 min)

### B1. Put the app live
The app lives in the `join/` folder. Vercel publishes `main` by itself about a minute after each merge. *(Claude opens the pull request; you click **Merge**.)*
Set up once (done 18 Oct 2026): Vercel → **Add New → Project → Import Git Repository** → `angadclaude/recruitment` → name `jl-recruitment` → Framework **Other** → **Deploy**. `vercel.json` tells it to serve `join/` with no build step.
GitHub Pages (**repo → Settings → Pages → `main` / root**) stays on only so the old address forwards to Vercel.

### B2. Connect it to Google
Open [`join/config.js`](../join/config.js) on GitHub → ✏️ edit → paste the URL from A5 between the quotes on `API_URL:` → **Commit**.
*(Or just send Claude the URL.)*

---

## Part C. OneSignal: phone notifications (10 min)

1. Sign up free at **onesignal.com** (click the link in OneSignal's confirmation email) → **New App** → name it *LINK × JUSS Recruitment* → choose **Web**.
2. **Typical Site** setup:
   - Site name: `Recruitment` · Site URL: `https://jl-recruitment.vercel.app`
   - Default icon: upload [`assets/icon-192.png`](assets/icon-192.png) (the app's icon: the two logos over the SLOUGH band since 1 Jan 2027; upload it again here whenever the icon changes, or Android and computer alerts keep the old picture)
   - **Advanced → Service worker:** path `/`, filename `OneSignalSDKWorker.js`, scope `/` *(the app also sets these itself from the address it's opened on)*
   - Skip the "add code to site" step. It's already built in.
3. **Settings → Keys & IDs** → copy the **App ID**. Click **Add key** to create the **REST API Key**, and copy it straight away: it's only shown once.
4. Paste the **App ID** into [`join/config.js`](../join/config.js) after `ONESIGNAL_APP_ID:` → Commit.
5. In Apps Script: ⚙️ **Project Settings → Script properties → Add**:
   - `ONESIGNAL_APP_ID` = the App ID
   - `ONESIGNAL_API_KEY` = the REST API Key *(this one is secret, so it lives only in Google, never on GitHub)*
   - The property name goes in the left box and the value in the right box. Keep the existing `SS_ID` row.
6. Test it: open the app from the home-screen icon → tap **Turn on**. Your phone gets OneSignal's "Thanks for subscribing!" alert. Check someone in with you as booker, and your phone buzzes "🙌 … just checked in".

Until Part C is done, alerts go by email instead. Nothing breaks.

---

## Part D. Get the team on it

1. Open **https://jl-recruitment.vercel.app/** → tap **🛡️ Admin login** (Angad, Jess, Satpal, Rubal) → your email → the 6-digit code.
2. **👥 Team → + Add person** for every booker and presenter: name, email, **LINK or JUSS**, access. Bookers and presenters are BAs: they use **🙌 BA login**. Only bookers earn the **recruitment incentive** (net 5): admins can be picked as someone's booker, but they're never on the incentive board and get no incentive alerts.
   - **Already on the team?** (added by someone else, or by name only) The form shows who's on file and what would change, e.g. a corrected email, with **✏️ Update**: one tap, same person, nothing lost.
3. Send everyone the link with this message:

> 📲 Our new recruitment app is live. Open https://jl-recruitment.vercel.app/ → tap **🙌 BA login** → your email → the 6-digit code we email you.
> **iPhone:** tap Share ⎋ → *Add to Home Screen* → open it from the icon → tap **Turn on** for alerts.
> **Android:** Chrome menu ⋮ → *Install app* → tap **Turn on** for alerts.

**iPhone users must open it from the home-screen icon.** Apple only allows notifications for web apps added to the home screen (iOS 16.4+).

**Check each person before they leave the room:** tap their initials (top right). It must say **Alerts: on ✅**. If it says anything else, that line tells you what's wrong. Anyone who isn't on gets alerts by email only.

**👥 Team → 🔔 Alerts check** shows everyone at once: who gets alerts on their phone, who has never logged in, who logged in but never allowed alerts. It also checks that OneSignal is connected, how many backup emails are left today, and that the scheduled alerts are running.
- **📧 Email setup steps** sends the 2-minute guide to everyone who isn't set up.
- **Test** sends a test alert to one phone. Ask them if it buzzed.
- New people get the setup email automatically when you add them.

Every alert the app sends is written to the **Log** tab (action `alert`): 📲 = reached their phone, ✉️ = went by email.

## Part E. The slides
Put the two QR codes on the presentation once. They never change:
- **First slide:** [`docs/qr-1-checkin.png`](docs/qr-1-checkin.png) → check-in
- **Last slide:** [`docs/qr-2-evaluation.png`](docs/qr-2-evaluation.png) → evaluation

(Also downloadable any time from **Team → 📲 QR codes for the presentation slides**.)

---

## Daily routine
1. Candidates scan the **check-in QR** on the first slide. The booker gets a push: *"🙌 Jasraj just checked in"*.
   - **⛔ Non-qualifiers** (under 18, or a right-to-work answer that rules them out: Student visa (Tier 4), Skilled Worker / Health & Care, asylum pending, needs sponsorship, or a visa that's already expired): Jess, Rubal and their booker get *"⛔ Non-qualifier checked in: …"* straight away. They get **no evaluation form**, never count for the incentive or as a top performer on the bulletin (only in its Non-qualifiers number), and nobody is chased for their outcome. Their thank-you WhatsApp is an honest version ("you need to be 18 or over" / "your visa or status doesn't allow self-employed work… message us when that changes"), with no "next steps by Friday" promise. **All → Non-qualifiers** lists them. Tapped the wrong answer? An admin fixes it on their page (**Admin → Ticked the wrong answer at check-in?**), then they can do the evaluation.
2. **Presenter** taps each name on their phone → Green/Amber/Red, ★1–5, tags, notes. **Rating someone confirms they were in the room** (that's what counts for the recruitment incentive).
3. Last slide: candidates scan the **evaluation QR**. Same phone → straight in. Different phone → they type their mobile. Missed check-in → they check in there and then.
   - **Question 1: "Who ran today's presentation?"** One tap on a presenter's first name (everyone with the **Presenter** role: Team → tap them → tick Presenter, admins included if they present), or **Someone else** (they type the name) or **Not sure**. Saved in the Sheet as `presented_by` (+ `presented_by_id`), shown on their page as *"🎤 Presentation by Nathan Mcgrath"*, and on **Incentive** (admins) as **🎤 Presenters this week**: in the room → evaluated → booked → started (arrived on Day 1), per presenter.
4. **Booker** gets *"📋 Jasraj's evaluation is in"* → one-page snapshot → call → log outcome → tap **🎉 Send BA Academy Day 1 details**.
5. Candidate taps the link in WhatsApp → their **personal welcome page** (Week 1 plan, poster, directions, add to calendar) → taps **🔒 Confirm I'm coming** → booker gets *"✅ Jasraj confirmed Day 1!"*
6. **Admins, end of day:** **Today → 📣 Today's bulletin → 📤 Share to WhatsApp**. The stats poster is built from the app: attended, non-qualifiers and top performers, on the same rules as the recruitment incentive. **First appointments attended** leaves the non-qualifiers out (29 came in, 6 non-qualifiers → 23), and so does the weekly total it adds on Fridays. **Two is a bell 🔔, three is a gong 💿:** only bookers on 2 or more are on the poster (daily and Week top 5). Anyone on 1 isn't on it at all, so the names won't add up to *first appointments attended* (which counts every field booker's); tap **🏆 Week top 5** for the leaderboard. **The office isn't on the bulletin** (since 20 Nov 2026): anything booked by Megan, Christie or an admin is neither named nor counted on a poster, so *first appointments attended*, *non-qualifiers*, walk outs and the weekly total are the field bookers' only. The poster's number is therefore lower than Today's whenever the office had someone in; the bulletin screen says by how much ("🏢 Not on the bulletin: the office's 3 attended and 1 non-qualifier today. Today and Appts Attended still count them."). **📈 Midweek** (the middle tab on the bulletin screen, and a button on Today on Wednesday and Thursday) is the Week top 5 poster for **Monday, Tuesday and Wednesday** only, with how many attended on those three days: post it on Wednesday evening. **✏️ Edit wording** lets you change the messages, tag someone as (BAR), and change the Mission / Plan numbers or the cash amount.

## Push alerts
| When | Who |
|---|---|
| Candidate checks in | their booker |
| ⛔ Non-qualifier checks in | Jess, Rubal and their booker |
| Evaluation submitted | their booker |
| Candidate confirms Day 1 | their booker |
| Booker books a 🔴 candidate | all admins |
| Wed + Fri 10:00: "3/5 net attended" (recruitment incentive) | every booker (not admins) |
| Mon–Thu 18:00: your day (who came in, evaluations) + who still needs closing, sending Day 1 details or confirming | every booker who had appointments (nothing to say = no message) |
| **Fri 15:00 week roundup:** appointments, who's booked, who's not, no outcome yet, who's been sent the Day 1 WhatsApp (and who hasn't), net vs target | every booker who had appointments |
| **Fri 15:00 team roundup:** the same, one line per booker, loose ends first. Tap it → **Chase** tab | admins |
| **18:00 the evening before an Academy day:** "🎓 Tomorrow's BA Academy: 2 starters of yours · Jasraj ✅ · Adham ⏳" | each booker with a starter tomorrow |
| **18:00 the evening before an Academy day:** "🎓 Tomorrow: 6 starters expected · 4 confirmed" | admins |
| **10:00 on an Academy day:** "🎓 Day 1 today: 4 starters to remind" → opens the send list | Jess (LINK starters), Rubal (JUSS) |
| Sat 14:00: "🔴 2 outcomes LATE (due Fri 18:00)" | bookers who missed the deadline |
| Mon 09:00: recruitment incentive report | admins |
| **18:00 the evening before a presentation** (Sunday for Monday's): "📲 2 to remind for tomorrow · Sam ✅, Ruby ⏳" → opens the send list | whoever booked them (Jess, Rubal, Angad) |
| **10:30 on the day:** "😕 1 didn't come today" → Today, with "Sorry we missed you" + Rebook on their row | whoever booked them |

## 📅 Booking a presentation after the call (Jess, Rubal, Angad)
Applicants from Teamtailor are called by **Jess, Rubal or Angad** (`BOOK_TEAM` in `Code.gs`) and booked into a **10:00 presentation, Monday to Friday**. Everyone booked this way is **JUSS Marketing's** (`BOOK_CO`): that's where every CV applies.

1. **After the call:** the **Book Appts** tab (bottom bar; your **Team** is now under your initials, top right) → **📅 Book a presentation** → first name, surname, mobile, the day (the next 5 presentation days, or *Later date…*), where they applied (Teamtailor, Indeed, Referral, Other) and any notes for the presenter → **Next**.
2. **Send the confirmation:** **💬 WhatsApp** and **📱 Text** side by side at the top, then exactly what they'll get, signed *"Kind regards, <your name>, In association with JUSS Marketing Ltd"*. Text opens your phone's Messages (no WhatsApp stars). **On a laptop**, 💬 WhatsApp copies the message and opens the chat empty: press **Ctrl+V** and send (WhatsApp's computer app turns pre-filled emojis into "�"; pasted ones arrive fine). The message has their own **CONFIRM** link, like Day 1: a *"You're booked in"* page (the day, where, Maps, add to calendar) with **🔒 Confirm I'm coming**. When they tap it they turn ✅ in the app and you get *"✅ Jake confirmed Tuesday's presentation"*. If they reply YES instead, tap **✅ Mark as confirmed**.
3. **The evening before (18:00):** you get *"📲 N to remind for tomorrow"*. Tap it: the send list opens. One tap each (*"Tomorrow's the day!"*: their booking link, the place with **Tap for directions** (Google Maps), Rubal or Jess hosting and expecting them, arrive 10 minutes early, done by 11:30). **In WhatsApp their link turns into a card on top of the message ("You're booked in · Tap to confirm"): give it a second to appear, then send.** You can also send them any time: **Day** → ‹ › to that day → **📲 Send … reminders**, or **Week** → **📲 Remind** under the day.
4. **Day or Week** (Angad, 23 Oct): **Day** shows one day at a time, ‹ › to flip through the weekdays, like Today: who's booked, who confirmed, who's had the confirmation and, once it's happened, who came and the show-up. **Week** shows the whole week in one go, day by day, ‹ › a week at a time, like All; tap a day to open it. Both update by themselves while they're open (every 10 s, 7am–5pm), so anyone Jess, Rubal or Angad books appears without a refresh. Bookings go back to last week's Monday. **📄 Booked appointments w/e … (PDF)**, like the All tab's: the week as a PDF, a table per day: who booked them, where they applied, confirmed (tapped CONFIRM / replied YES / no / not sent) and whether they came (green) or didn't (red), with the show-up so far.
   **On the day:** at check-in their mobile finds the booking (*"✓ Found your booking: today 10:00 AM, booked by Jess Grace"*), so the right person is credited even if they pick someone else, and the presenter sees your notes (*"📝 From the call: …"*).
5. **Didn't come (10:30):** their row turns red with **💬 Sorry we missed you** and **📅 Rebook**. Rebook makes a new booking; the missed one stays a no-show. **Days the office is closed** (Angad's Christmas & New Year poster: 24, 25, 28, 31 Dec and 1 Jan): nobody can book one, the form's five day buttons skip them, a website applicant's one-tap **📅 Book** lands on the next open day, and "sorry we missed you" names the next two open days instead of "Monday to Friday". If Hyrre puts someone on a closed day, that day's page says so in red: move them. **BA Academy's break** (15 Dec to 3 Jan): no Day 1 can be booked or moved into it; the Day 1 date starts on Mon 4 Jan.
6. **Tap any name** (also someone booked on another device) for the booking: mobile, who booked them, every message sent (who, when, how), **Change the day**, or **Cancel this booking**.

**"Alerts are blocked" on someone's phone (18 Dec):** the app now says which of three things it is, with a **How** button for the steps:
- **🔁 "This is the old app icon"**: they added the app before it moved address in October. Settings can't fix it. They tap **How** → copy the link → delete the icon → open the link in **Safari** → **Share** → **Add to Home Screen** (leave **Open as Web App** on) → open the new icon → **🔔 Turn on** → **Allow**.
- **📲 "You're in the browser, not the app"**: they opened a link (WhatsApp, email). They open the app from their Home Screen icon instead. No icon yet: the same steps, without the delete.
- **🔕 "Alerts are switched off for this app on your iPhone"**: iPhone **Settings** → **Notifications** → **Juss & Link Recruitment App** → **Allow Notifications** (already on? off and on again) → close the app fully and open it again. Still there: delete the icon and add it again.

- **⚠️ "Alerts couldn't connect on this phone"** (21 Dec): close the app fully and open it again. Still there: tap **How**, or send the office a screenshot of the **Alerts:** line under your initials.

Since 21 Dec the app checks first: if someone's alerts are already reaching that phone (an old icon set up before October can still get them), it doesn't show a banner at all.

The banner used to be hidden behind the big header card on **Today** and **Mine**, so people never saw **🔔 Turn on** there: it shows on every tab now. **Team → Alerts check** shows what each person's phone says is wrong and what they need to do.

**The reminders are the office phone's job (17 Dec):** at 18:00 **only the office phone's login** gets *"📲 15 to remind for tomorrow"*, for everyone booked for the next day whoever booked them (Indeed, by hand), and *"📲 5 of Megan's to remind for tomorrow"* for Megan's. Tap it → the reminders list → **💬 WhatsApp** or **📱 Text** on each. Jess, Rubal and Angad no longer get that alert, but can still send any reminder from **Book Appts → 📲 Send tomorrow's reminders** (a sent one shows *✓ Sent 18:05 · Renzy* on everyone's phone, so nobody is sent it twice). **If whoever has the office phone is off, hand the phone to someone that evening: nobody else is told.** BAs' own bookings are still theirs (their alert is at 22:00).

**Who sees how the Indeed and Hyrre appointments stand (17 Dec):** Angad, Rubal, Jess and Satpal. Angad, Rubal and Jess book, so they have Book Appts already. **Satpal's login has Book Appts to look at only** (his tabs are the same as Angad's, in the same order: Today · Book Appts · Chase · Day 1 · All · Appts Attended; his own candidates, **Mine**, are under his initials, top right → **📞 My candidates**, where his Team already is): the same day and week pages, with the table under the tiles (🔎 Indeed · 🤖 Hyrre · 🏢 Other: booked, confirmed, came, didn't come, show-up), each person's status, and Hyrre's last pull. Nothing on it books, sends or changes anything, and no booking alerts go to him. Renzy sees it too (she works Book Appts every day).

**Show-up** (admins, Appts Attended): booked vs came this week, by who booked them, and by where they applied (Job Ad #1, Hirematic, Teamtailor…) for **this week and the last 4 weeks**, most came first, with an **All** row that matches the card's total. Today's count starts at 10:30. Cancelled bookings are left out.

**GDPR:** a booking's notes go after 12 weeks; the whole booking is deleted after 6 months, like everything else.

## 🤖 Megan's bookings from Hyrre (Slough, every day at 08:45 and 15:45)
Hyrre's AI caller, **Megan**, screens Slough's CVs and pencils people into the 10:00; Rubal approves them in Hyrre, and **Hyrre sends their confirmation** and its own texts. Every day at **08:45 and 15:45** the approved ones come into **Book Appts** by themselves, and **our reminder goes to them too, signed Megan**:

- **Who booked them:** **Megan Hyrre**, or **Rubal / Jess** when Hyrre's note says *"Booked by Rubal"* (a callback booked by hand in Hyrre). Megan Hyrre counts as **Office Recruitment** (no incentive). She isn't on the Team list and can't log in; her alerts (*"🙌 … just checked in"*, *"😕 … didn't come today"*) go to **Rubal and Jess** (`CONFIG.HYRRE.ALERTS_TO`).
- **On Book Appts** they show *"booked by Megan Hyrre · Hirematic · 🤖 Hyrre"* and **🤖 Approved in Hyrre**. Approved isn't confirmed: they show **⏳ Not confirmed yet** until they tap CONFIRM in our reminder (or you tap **✅ Mark as confirmed** when they say yes), and only then count under Confirmed (10 Nov). At the top: *"🤖 Hyrre · pulled today at 08:45: N approved bookings"*.
- **Reminders:** they're in **📲 Send tomorrow's / today's reminders** like everyone else, signed **Megan** (or Rubal / Jess for the ones they booked in Hyrre), with the CONFIRM link. Rubal and Jess get *"📲 N of Megan's to remind for tomorrow"* at 18:00, and after the 08:45 pull *"📲 N of Megan's to remind for today"* for anyone not reminded the evening before (approved after the 15:45 pull). Tapping CONFIRM tells Rubal and Jess.
- **Change or cancel them in Hyrre**, not here: the next pull brings it across (moved day, declined, a corrected name). Pencilled-in (not yet approved) people don't come across.
- **No welcome message (taken out 30 Nov):** Megan's bookings get our reminder the evening before (and the morning catch-up for anyone approved late), nothing else from us. Hyrre still sends its own texts.
- **Who sends Megan's (since 3 Dec): Renzy, from the office phone,** and every message is signed **Megan**. On anyone else's phone Megan's bookings say "📱 Renzy sends Megan's from the office phone". Her "to remind" and "didn't come" alerts go to Renzy. (Christie did this from 9 Nov until she left on 2 Dec.)
- **Christie Zammit left the business on 2 Dec** (she was the recruiter from 4 Nov, in Fiza's place). Her login is switched off, she's off badges, Book Appts, the recruitment team and every alert, and her past bookings still count as Office. Until Sun 6 Dec anyone who names her at check-in is Renzy's, and alerts about her candidates go to Renzy.
- **Renzy Mendes is the recruiter in Christie's place** (from 3 Dec): admin, on the shared recruitment mailbox (she logs in with it), on the recruitment team (thank-yous, Day 1 details and welcome emails as JUSS or LINK, signed with her name), Book Appts, badges, the website-applicant alerts, and Megan's office phone. Her bookings count as Office.
- **Their CONFIRM link after the day has gone** says "That day has been and gone. Reply to the message you were sent and we'll book you another day", and can't confirm it. A link for a booking that was cancelled or rebooked says so too.
- **Didn't come? Win them back here**, like your own: their row has **💬 Sorry we missed you** (signed Megan) and **📅 Rebook**. The rebook stays Megan's and is yours from then on (confirm, remind, change the day here). Hyrre still sends its own rebook link as usual: the app adds to Hyrre, it never changes it. If they also rebook through Hyrre's link and you approve it, it stays one booking, on Hyrre's day, and you get *"📅 … rebooked in Hyrre too"*.
- **Attended / no-show is marked in Hyrre for you** (from Mon 2 Nov): the 15:45 pull (the first one after the 10:00) marks everyone who checked in as **attended**, and everyone who didn't as **no-show**, and Hyrre sends them its rebook link. Someone who checked in under another number is matched by name. It only marks appointments still unmarked in Hyrre, so anything Rubal ticks by hand stays as she left it. Make sure everyone in the room scans the check-in QR: J&L only knows who checked in.
- **Check-in** finds them by mobile like any booking (*"booked by Megan Hyrre"*), or by their name on the day when they type another number, even a letter or two out ("Sitar" for Sitara); someone whose booking only reaches the app after they were in the room is linked by the next pull. Show-up on Appts Attended has a Megan Hyrre row. Someone who missed the 10:00 and is moved to another day in Hyrre that afternoon stays a no-show for the day they missed (📅 Rebooked), never disappears.
- **No pull by 09:15 on a weekday:** Angad, Rubal and Jess get *"🤖 Hyrre's bookings didn't come in this morning"*.

**How it runs (Angad's computer):** Claude scheduled tasks, **hyrre-backup-morning** at 08:45 every day (the name is old: it used to be the backup) and **hyrre-pull-1545** at 15:45. Those two only (Angad: no backups since 2 Dec 2026, no 16:45 since 3 Dec): anything approved after 15:45, or a missed 15:45, comes in at 08:45 the next day, so it misses that evening's 18:00 reminder (the morning's *"to remind for today"* picks it up), and J&L tells the booking team at 09:15 on a weekday if the morning's didn't come in. Each runs `node scripts/hyrre-sync.js snippet` (a one-time ticket, good for 15 minutes) and then `scripts/hyrre-pull.js` in a Chrome tab on hyrre.co.uk, logged in as Rubal. That page reads Slough's appointments (pipeline 403), sends them to J&L (`hyrreImport`) and, after the presentation, ticks attended / no-show as J&L says: the only change it makes in Hyrre. Hyrre's own Claude/ChatGPT connection only admits those two apps, so J&L can't connect to Hyrre directly. It needs:
1. the computer on at 08:45 and 15:45 (the 15:45 one brings tomorrow's list in before the 18:00 reminders), with the Claude app and Chrome open (Claude in Chrome connected);
2. Hyrre logged in, in that Chrome;
3. the key in `.env.hyrre` (made once by `node scripts/hyrre-sync.js setup`; J&L keeps only its fingerprint, `HYRRE_SYNC_SHA256`).

To pull now, ask Claude *"pull Hyrre now"* (it runs the same task). `node scripts/hyrre-sync.js last` shows what the last pull brought.

## 🔔 Chase tab: nobody drops out of the pipeline
A tab in the bottom bar for admins. **Bookers** have the same list as **📞 Do now** at the top of **Mine** (since 29 Oct), with the red number on Mine. The red number shows how many people are at risk right now. Someone is on it if, in the last 2 weeks (`CHASE_DAYS` in `Code.gs`):

| On the list as | Means | Off the list when |
|---|---|---|
| 📞 Log the call | rated in the room, no outcome yet (LATE after Fri 18:00) | an outcome is logged |
| 🔁 Call back | outcome is *No answer*, *Thinking it over* or *Call back* | updated to Booked / Declined / Not suitable |
| 🔴 Stale: close it out | *No answer* / *Thinking it over* / *Call back* and **over 2 weeks old**: these never just drop off (a call-back time still to come keeps them a 🔁 Call back) | updated to Booked / Declined / Not suitable |
| 🎓 Missed Day 1: rebook | marked **No-show** on the Day 1 list, in the **14 days** since that Day 1 | rebooked with a new date, closed out (Declined / Not suitable), or 14 days have passed |
| ☑️ Day 1 not ticked (admins, under *Needs you*) | their Day 1 has gone and nobody tapped Arrived or No-show, in the 14 days since | it's ticked on the Day 1 list (tap the name to go there), or 14 days have passed |

**Each week on Chase shows only its own people (Angad, 11 Nov).** Nobody is carried forward into this week any more, and the number on the tab is this week's. One line under the headline says how many are still open in earlier weeks: tap it (or ‹) to go to that week, where each person has ✅ Booked · Declined · Not suitable · 📞 Call back to close them out. Nudges cover the week on screen.

**A missed Day 1 is on Chase only, under that Day 1's week, for 14 days, and that's a blanket rule (Angad, 11 Nov).** It used to sit on the Day 1 tab as *"Still to sort from an earlier week"*. The **Day 1 tab** is now just **🚀 To onboard**, **🗓️ Availability** and the week's list (the Day 1 text and "not confirmed" are on each person's row there).

**Bookers** see their own, grouped like that, with Call / WhatsApp / Log outcome / Remind / Rebook on each person.

**Admins** see everyone, one card per booker. Tap a name to open them.
- **🔔 Nudge all** (Friday 3pm, or any time): each booker gets an alert listing exactly who ("⏰ Jess: 3 people to chase · 📞 Log the call: Ali (by Fri 18:00) · 🔁 Call back: Sam"). Tapping it opens their Chase tab. Email if they're not set up; no repeat within 30 minutes.
- **📄 Chase w/e … (PDF)** (admins, like the All tab's): the week on screen as a PDF, a table per booker: name, company, mobile, appointment day, evaluated, what's needed (log the call / call back / stale, LATE in red) and their last logged call.
- **🔔 Nudge** on one card: just that booker.
- **💬 Post to team WhatsApp**: the same list, by booker, for the bookers' group.
- **👀 Needs you**: the admins' own loose ends: appointments with no booker, and a Day 1 nobody ticked (tap the name for that Day 1 list). Bookings waiting on your decision are at the top of the Day 1 tab.

An admin who also books has 7 tabs' worth, which won't fit a phone: their **Team** moves under their initials (top right).

The Friday 15:00 round-ups open Chase: a booker's opens their **Mine** (Do now), the team one opens everyone's Chase tab.

## 🎓 Day 1 tab (admins): who's starting, reminders, the printed list
A tab in the bottom bar for admins (bookers: their **New starts** tab, their own only). Everyone booked onto the BA Academy, by date.

**Monday morning (Jess / Rubal):**
1. **10:00:** Jess gets *"🎓 Day 1 today: 4 starters to remind"* (her LINK starters), Rubal gets the JUSS ones. Tap it.
2. The **Send reminders** list opens: one row per starter, theirs first. Tap **💬 WhatsApp** (or **📱 Text** if they're not on it) → it opens with the reminder ready, signed by you → send → come back → next. When the replies come in, tap **✅ Mark as confirmed** for each. Not on WhatsApp = **📱 Text**. It counts "3 of 6 sent", and either of you can send any of them.
3. **📄 New Starts List (PDF)**: titled and saved as **New Starts List 19.10.2026** (that Day 1's date). **Always JUSS on top, LINK below** (a line between them, and *JUSS n · LINK n* at the top); in each, **every booker's starters together** (Angad, 30 Oct): the Office first, then whoever booked the most, with a thin line between bookers; in each booker's, Monday's then Tuesday's, by name, their no-shows last. The Day 1 tab lists them in the same order, under a heading per booker (*JUSS Nathan Mcgrath · 7*). The A4 sign-in sheet (name, mobile, company, booked by, **closed by** (whoever logged "Academy booked" on the call), confirmed, an Arrived box to tick, notes). The Day 1 tab shows *booked by … · closed by …* on each starter too. On a phone it opens the share sheet: **Print**, Save to Files or AirDrop. Shred it after Day 1 (it has phone numbers on it).
4. **On the day (admins: Jess, Rubal):** tap **Arrived** or **No-show** for each person (tap again to undo). Bookers see how it went on their New starts tab but can't tick (only 🚫 Dropped out and 📅 Tuesday, before the day). That's your real show-up rate (`day1_status`, `day1_by`, `day1_at` on their row). A no-show goes straight onto their booker's Chase list to rebook.
   **Pulled out?** Tap **🚫 Dropped out** on their row, then **Yes** on the sheet that opens ("🚫 Yes, Sam dropped out"), any time before they've arrived, before the day or on it. The sheet waits for you: nothing is saved until you tap Yes, and if the signal drops it says *Not saved yet* and stays open so you can tap Yes again. (Until 24 Nov it was a second tap on the same button within four seconds; a slower tap was lost.) **📅 Tuesday** and **🚪 Didn't continue** ask the same way. What one of you ticks shows on everyone else's Day 1 tab within seconds, no reload. They stay on the list, faded at the bottom of their booker's, but leave the reminders, the 🚀 To onboard list, the evening-before briefing and the *expected* count (the New Starts List says *Dropped* and "· 1 dropped out"). **↩️ Undo** puts them back.
   **Find, sort, campaign (Angad, 26 Oct):** under the week, **Search name or mobile** narrows the list as you type. **Sort:** *By booker* (the default, JUSS on top) or *Name A–Z*. **Campaign:** *All · FR · HF* (with how many; *TMM* too once anyone's on it). Each starter shows their campaign, their company's to start with (**JUSS = HF, LINK = FR**). Admins tap **FR | HF** on the row to place them in the other one: that's also the company they join (HF = JUSS, FR = LINK), so their welcome email, welcome page and messages come from it, and their page says **🏢 Joining JUSS · HF**. Who booked them, and their pay, don't change. The 📄 New Starts List follows the sort and the campaign, with a **Camp** column.

**The reminder message** is Jess / Rubal's own wording, in `msgDay1Reminder` in `src/JS.html`. It fills in their first name, "today / tomorrow, Monday 5th October", their company's Google Maps pin (LINK or JUSS listing) and the sender's full name. Who was reminded and by whom: `day1_reminded_at`, `day1_reminded_by`.

**They reply "Yes" on WhatsApp** → tap **✅ Mark as confirmed** on their row (Day 1 tab, or **Said Yes 👍** on the booker's Chase tab). They then count as confirmed everywhere: the counts, the evening briefing, the PDF. Tapping the CONFIRM link on their welcome page does the same thing by itself.

Someone the admins haven't approved yet (🔴, pending) isn't on the list.

## Getting someone logged in (do it in the room)
1. **👥 Team → ＋ Add person** → name, email, LINK/JUSS → **Save**. You stay on their page; they also get the setup email.
2. Tap **🔑 Show a login code**.
3. On their phone: open the app → **BA login** → type their email → **Already have a code?** → type the code → **Log in**.
4. Then **Add to Home Screen** (iPhone) or **Install** (Android), open the app from the icon, and tap **🔔 Turn on**.
5. Tap their initials: it must say **Alerts: on ✅** before they leave.

Someone stuck later (email slow, in Spam, or "too many codes")? Same thing: Team → their name → 🔑. Correcting someone's email resends the setup steps to the new address. Every code request is in the **Log** tab (`login_code`: emailed / no active team member / limit reached), by the person's name when they're on the team, and with the address cut short ("st…@example.org") for anyone else: never a whole address.

## A booker who isn't on the app yet
- **At check-in:** if their name isn't in the list, the candidate types it and carries on. It shows as *Booker not confirmed: "Priya"*.
- **On the candidate page:** Admin → **Booker → ＋ Someone not on the list…**. The name is pre-filled from what the candidate typed; pick LINK/JUSS and tap **Add and credit them**. They're added to the team **by name only** (no email). From then on:
  - they're on the bulletin and the recruitment incentive;
  - they're in the check-in list;
  - any other check-in from the last 14 days where the candidate typed their name is credited to them automatically.
- **Later:** Team → tap them → add their email. They get the setup email, log in, and every candidate is already theirs.
- **Team → ＋ Add person:** works the same way. Leave the email blank for "not in the app yet".
- **Someone new on a leaver's email** (a shared mailbox like recruitment@…): just **Add a person** with that email. It moves across from the person who left (they're switched off, so they can't log in anyway) and the new person gets the setup email. **Never rename a leaver's record into the new person:** the app refuses it, because their past weeks must keep their name.
- **Same person twice?** If they're already on the team (the same name, or nearly: a typo like "Ali Abass" for "Ali Abbas", or the same name inside a longer one like "Ramis - Ali Abbas"), **Add a person** shows who's on file (company · access · email, or *no email*) and what saving would change ("email a → b", "+ Availability"), with **✏️ Update <name>**: the same record, so their check-ins and pay stay theirs. Renaming someone to a name that's already on the team is refused for the same reason. Only add a new person if they really are someone else, because two entries split their incentive and bulletin credit.
- **Renaming someone** (Team → tap them → name) updates "booked by" on all their candidates.
- **Taking someone off** (Team → tap them → **Delete person** → tap again): they can't log in from that moment and they're **off the Team list**. Someone who never had a candidate is deleted for good. Anyone who has candidates is only switched off, so their past weeks and pay keep their name: they're folded away at the bottom of Team under **🔒 Switched off** (closed). Took someone off by mistake? Open 🔒 Switched off → tap them → tick **Has access** → Save. Every phone of theirs is logged out for good: switched on again later, they log in afresh. A switched-off record can't be renamed into someone new (use **Add a person**).

## Three campaigns: Fundraising, HelloFresh and TMM
On the Day 1 list each starter has **FR | HF | TMM**: tap where they're placed. TMM (The Modern Milkman) is a JUSS campaign, so their welcome email and messages come from JUSS. Availability, the poster and the morning-after results show TMM as its own group. TMM starters go on the Modern Milkman's own bell sheet (below).

## 🪪 Badges: printed from the app (Jess, Rubal and Renzy only)
No more Canva. **Day 1 tab → 🪪 Badges · NDCS, HelloFresh & TMM.** Only Jess, Rubal and Renzy see it and can make badges, from their own logins.
1. **First time only:** save the **JL badge artwork** picture Angad sent you to your phone (Photos or Files), tap **📥 Add the badge artwork** and pick it. It's your Canva badges with the photo, name and numbers left blank, and coloured squares in the corner. It stays in the app.
2. Everyone who started in the last 6 weeks is listed, in **NDCS · Fundraising**, **HelloFresh** and **The Modern Milkman** (by where they were placed on Day 1), with their Day 1 photo.
3. **Type their number(s)** when the client sends them: NDCS one ID number; HelloFresh three (JU…, R…, GD2D…); Modern Milkman one (MMC…). They save when you leave the box. NDCS expiry is 31/03/2027 unless you change it for that person.
4. Everyone with their numbers and a photo is **ticked**. Untick anyone you don't want, then tap **📄 Print … badges** → **Share / Save**.
5. **Print at 100% (Actual size)**, never "fit to page", so they fit the holders. **HelloFresh: double-sided, flip on the long edge** (page 2 is the backs). NDCS and Modern Milkman: one side, cut out and fold in the middle.
6. Once shared or saved they show **✓ Printed** and aren't ticked next time. Tick them again to reprint.
- **No photo?** Take it on the Day 1 list (📷 Photo on their row) first.
- **A badge prints from the full-size photo** (since 23 Nov 2026). A photo taken before then was only kept small: the Badges screen names whose would print soft ("📷 3 low-res photos…"). Take those again first: **Day 1 → 🗓️ Availability → their name → 📷 New photo**.
- **Red "same number as …"**: two people have the same number. Fix the wrong one; neither is ticked until then. **Amber "check this number"**: it doesn't look like the client's usual (HelloFresh JU…, R…, GD2D… in that order; NDCS 5 digits; Modern Milkman MMC…). Check it against the client's email before printing.
- **Lost badge?** Tap **Show starters from the last 6 months**, tick them, print.
- Each page's bottom margin says how to print it (100%, which side, which page).
- **Print always uses the latest:** it saves anything you've just typed, then checks the numbers and photos again before making the page, so a number corrected on another phone is the one that prints. If a number won't save, the print stops and says whose.
- **Corrected a number or a name after printing?** They stop showing ✓ Printed and are ticked for the next print.
- **Moved to another campaign?** Their old numbers don't follow them: the new badge waits for its own numbers. Moved back, the old ones are there again.
- **HelloFresh:** each number stays in the box you typed it in (JU… first, R… second, GD2D… third).

## 🚀 New starter onboarding (Jess / Rubal, admins only)
When a booker books someone onto the Academy (or an admin approves a 🔴 booking), Jess (LINK) or Rubal (JUSS) gets **"🚀 New starter to onboard: Adham Soliman · Booked by Abdullahi for Monday 19th October"**. Tap it to open their page, which has the **🚀 Onboard** card at the top:

1. **Their details for Databyte:** Databyte is done by hand, in Databyte (there's no Databyte API). The card shows each box with **Copy**: first name, last name, email, phone (07700 900300), recruitment source.
   - **Recruitment source is a rule, not a choice:** booked by any booker → *Personal Recruitment*; booked by Jess / Rubal (any admin) or no booker → *Office Recruitment*. Wrong? Fix the booker on their page and it follows.
2. **Databyte's welcome email (the step that got lost, found 5 Nov):** on Databyte, **On-Boarding** → tap their row → **⋮** in the panel that opens → **Send Welcome Email** (the dashboard's own ⋮ at the top has it too). **Search their name first:** some starters already have a record (a Brand Ambassador one from before), and a second one just sits there unactivated. Adding someone doesn't send it: they sit on *Ready To Send Welcome Message* until someone does. FieldIQ has no invite of its own. It signs in with their Databyte login, and the link in this email is what activates it. (The same item on the **Users** screen's ⋮ is greyed out: use On-Boarding.)
3. **Our welcome email:** **📧 Preview & send** shows the exact email ("LINK / JUSS Marketing - Your Brand Ambassador Journey Begins!"): their name, Day 1 date, Day 1 / Day 2 times, the FieldIQ steps (DataByte's email first, then TFO's download page, then sign in with the same login), pre-coaching (LINK), their Playbook (Link Org Playbook / JUSS Playbook), client, magazine, map and contact number. Tap **Send**.
   - The app can't see Databyte, so it can't stop this going before step 2 (Angad, 27 Oct: no lock). Do steps 2 and 3 in the same sitting: our email tells them to look for Databyte's.
   - **FieldIQ says "Your account isn't activated yet"?** Check their row on Databyte's On-Boarding list:
     - *Ready To Send Welcome Message*: nobody has sent it. Tick them → ⋮ → **Send Welcome Email**.
     - *Waiting For T&C*: it's been sent and they haven't tapped it. The row's ⓘ says when it was delivered. Ask them to check Junk, and check the email on Databyte is right.
     - *Profile In Progress* or later: they've activated. It's their login, so check the email they're typing. Forgotten password: **Users** → their record → **⋮** → **Change Password**.
   - **iPhone:** FieldIQ isn't listed on the App Store, so searching won't find it. The first download goes through TFO's page (the button in the email), which has the direct link.
   - **It only ever goes from the recruitment team's own addresses**, signed by whoever sends it: Jess from `jess@linkmarketing.org.uk`, Rubal from `rubal@jussmarketing.co.uk` (either can send either company's). Anyone else pressing Send (Angad, Satpal) sends from the company's person: LINK → Jess, JUSS → Rubal. Replies go to that address (nobody gets a copy; the Log says who sent it and from where).
   - The card and preview say who it's from. If the app can't send as that address yet, Send stays off: it never falls back to another address.

### LINK or JUSS: one tap (Jess, Rubal)
The recruitment team work for both companies, so for **Jess and Rubal** (`THANKS_TEAM` in Code.gs), **and Renzy since 3 Dec** (`RECRUIT_TEAM`, by name; Christie before her), every thank-you and Day 1 details button comes as a pair: the company they're **joining first, in its colours**, and the other one **plain** after it ("Just this one as LINK"):
- **Candidate page:** 💬 Thank-you **LINK | JUSS** and 🎉 Day 1 details **LINK | JUSS**. Under them, "📱 Text" / "✉️ Email" switch both buttons to that way of sending.
- **Thank everyone 💬:** **LINK | JUSS** on every row (anyone added to `RECRUIT_TEAM` gets every appointment, LINK and JUSS). Tap, send, come back, next one. **WhatsApp | Text** under them switches how that row sends.
- **Lists and Chase:** 🎉 Day 1 **LINK | JUSS**.

One tap opens WhatsApp (or their texts / email) with **that company's** message: wording, magazine, hearts, welcome page, pre-coaching (LINK), Google Maps pin, signed with the sender's own name. **A tap on the plain one is for that message only** (since 29 Oct: Aatif, booked by Nathan (JUSS), showed "Joining LINK" after one LINK tap on his thank-you). The company someone joins is their **placement** (FR | HF on Day 1: HF = JUSS, FR = LINK), else their booking's, else their **booker's**, and only those change it. Anyone else (Angad, Satpal, bookers) keeps one Send button, as the company they join. **Pay, lists and reminders always follow the booker's company.**

To add someone to the recruitment team: add their email to `RECRUIT_TEAM` in Code.gs, and add them as a "Send mail as" address (below) so they can send welcome emails.

### A new mobile or email
Someone has changed number, or wants contacting on another email: open them → **Change their mobile or email** (admins) → type the new one → **Save contact details**. Every message after goes there. If the welcome email already went, tap **📧 Send it again**, and update Databyte by hand.

### Who sent it, and when
Every send is recorded: **who** tapped it, **when**, **as LINK or JUSS**, and **how** (WhatsApp / text / email).
- **Day 1 tab:** each starter shows "🎉 Day 1 details sent by Fiza Iqbal · Thu 15 Oct 16:03 · LINK · WhatsApp". Not sent yet = the red "Day 1 text not sent" pill.
- **Their page (tap them):** the same line at the top under "booked by", and **📨 Messages sent** in the Outcome section: thank-you, Day 1 details, welcome email, Day 1 reminder, each with who and when.
- If it's sent twice, the **latest** send shows (every send is still in the **Log** tab).
- Sends from before this went live are filled in once from the Log (who and how). Their company shows as the one on file.
- It records the **tap** that opens WhatsApp with the message ready. WhatsApp doesn't tell the app whether they then hit send.

### Thinking it over / Call back / No answer: follow-ups
- **Thinking it over:** pick **when they asked to be called back** (In 1 hour · Today 6pm · Tomorrow 12pm · Tomorrow 6pm · another day and time). It can't be saved without one. At that time, whoever logged it gets **"🔁 Call Pooja back now"** on their phone (once). Their pill shows **🔁 Call back Fri 16 Oct 18:00** (red once it's overdue), and their page has **🔁 Send "speak soon" + call-back time**: *"Take your time to think it over. As agreed, I'll call you back on Friday 16th October at 6:00 PM… call or text me on this number."*
- **Call back:** they were busy and asked to be called another time. Pick **when** (same choices as Thinking it over, or another day and time): you get a 🔔 reminder then, they stay on Chase until you log a real answer, and **🔁 Send "speak soon"** sends "Sorry I caught you at a busy time… I'll call you back <day, time>", signed by you.
- **No answer:** **📞 Send "we tried calling you"**: *"…call or text me back on this number"*. On their page and on the list card.
- Both are signed by **whoever sends them** (it's their number the candidate calls back), in the candidate's company (LINK / JUSS). Jess and Rubal get **LINK | JUSS** buttons for both, like the thank-you and Day 1 details.

### Call log: every response, who and when
The Outcome section shows the **📞 Call log**: every response logged on the call (No answer, Thinking it over, Academy booked…), newest first, each with **who**, **day and time**, **LATE** if after Friday 18:00, the Day 1 date and the notes. One response = the usual "Logged Thu 15 Oct 16:35 by Fiza Iqbal" line. An admin rejecting an Academy booking shows as "Not suitable · Academy booking rejected". Responses logged before this went live are rebuilt once from the Log (saved in the `outcome_log` column).

### Welcome emails: one-time setup (whoever owns the Apps Script, usually Angad, on a computer)
The app sends through the script owner's Gmail, so that Gmail has to be allowed to send as both addresses:
1. In that Gmail: ⚙️ → **See all settings** → **Accounts** → **Send mail as** → **Add another email address**.
2. Name `Jess Grace`, email `jess@linkmarketing.org.uk`, untick **Treat as an alias** → **Next**. Google emails a code to that inbox: Jess reads it to you → **Verify**.
3. Do the same for `Rubal Oshan`, `rubal@jussmarketing.co.uk`. If Gmail asks for an SMTP server (a different Google account): server `smtp.gmail.com`, port `587`, username `rubal@jussmarketing.co.uk`, password = an **app password** Rubal makes at myaccount.google.com → Security → App passwords (needs 2-Step Verification on). Then the code goes to Rubal's inbox.
4. In Apps Script: pick **setupWelcomeEmail** in the function menu → **Run** → approve the Gmail permission. The log shows ✅ ready (or ❌ and what's missing) for each address.
5. **Deploy → Manage deployments → ✏️ → New version** (as for any code change). The app picks it up within 10 minutes.

### Keeping welcome emails out of spam
- **In the app (already on):** the email asks them to reply **GOT IT** (a reply is the strongest "not spam" signal, and you know it arrived). Once it's sent, tap **💬 Heads-up** on the card: a WhatsApp (or text) saying *"just emailed your starter pack from rubal@…, check Spam / Promotions, tap Not spam, reply GOT IT"*, with the **FieldIQ download link** in it, so the one must-do before Day 1 never depends on the email.
- **Emojis (fixed 20 Oct):** Google garbled emojis like 🎉 📅 🔥 into "������", which looks like spam. Every email's HTML now goes to Google as plain ASCII (`server/email.js`), so they arrive intact.
- **DKIM on both domains (free, about 15 minutes each, Google Admin + whoever runs your DNS).** Checked 14 Oct 2026 from real emails: SPF ✅ and DMARC ✅ (policy *quarantine*) on both, but:
  - `jussmarketing.co.uk`: DKIM **fails** (Rubal's and Satpal's emails, from Outlook and iPhone). Found 20 Oct: DNS has **two** `google._domainkey` TXT records that differ by one character (`GlW7i9` vs `GIw7i9`, a typing slip), so receivers can't tell which key is real. Delete both and add the one Google Admin generates (below).
  - `linkmarketing.org.uk`: DKIM is Google's default, **not your domain's**.
  - So DMARC passes on SPF alone. Any forwarded email (old Hotmail / uni address forwarding to Gmail) fails it and gets quarantined: **spam**.
  - Fix, per domain: admin.google.com → Apps → Google Workspace → Gmail → **Authenticate email** → pick the domain → **Generate new record** (2048-bit) → add it at your DNS host as a TXT record named `google._domainkey` → wait an hour → **Start authentication**. Check: send an email to a Gmail address → ⋮ → **Show original** → DKIM: `PASS` with your domain.
- **Before the first real one:** send a welcome email to the address mail-tester.com gives you (free). It scores it out of 10 and names anything wrong.

**Day 1 tab:** **🚀 To onboard · N** lists everyone still to get the welcome email. Each starter shows *Welcome email to send* or *Onboarded*.

**Who sees it:** admins only. Bookers never see the card, and the Google side refuses them too.

**Changing the email:** the links, numbers, playbooks, sending addresses (`from`) and wording are in `ONBOARD` and `onboardEmail` at the top of `Code.gs`. The Sheet keeps `recruit_source`, `databyte_at/by` and `onboard_email_at/by`.

## Day 1 results: the marked-up New Starts List, done by the app
No more highlighters on the printed list:
- **On the day:** tick **Arrived**, **No-show** or **🚫 Dropped out** (not interested) as usual. On each row, tap **FR** or **HF** for where they're going. It starts on their company's (JUSS = HF, LINK = FR); purple (NDCS) = FR, green (HelloFresh) = HF.
- **Next morning:** anyone who came on Day 1 but not back, tap **🚪 Didn't continue**, then **Yes** (Undo puts them back). They still count as a Day 1 start.
- **09:00 the morning after**, admins get the results: "15 of 23 started · FR 9 · HF 6 · 2 didn't continue", starts by booker ("Office 5 · Hasini 3 …"), and why the rest didn't start. The same card is at the top of that day on the Day 1 tab.
- **📄 New Starts List** from the next day comes out marked up: rows in NDCS purple (FR) / HelloFresh green (HF), struck through for anyone who didn't start or didn't continue, and the results underneath. On the day itself it's the usual sign-in sheet.
- **A name typed wrong at check-in?** Their page → **Fix their name**.

## New starters' availability: Week 1 and Week 2 (replaces the NS Availability sheet)
**Day 1 → 🗓️ Availability · Week 1 & Week 2** (or the menu → **🗓️ New starters' availability**).

**Bookers and leaders:** tap **NS Availability** in the bottom bar: every new starter in the office, their coach, and the days they're in for Week 1 and Week 2 (view only). **📄 Week 1 PDF** / **📄 Week 2 PDF** have everyone's details: number, driver, days and notes. Turn on alerts to hear at 18:00 when your own starters' days are in.

- **The week:**
  - **Monday (Jess / Rubal):** on the Day 1 list, tick **Arrived**, then tap **📷 Photo** on the same row. That's their availability photo; it shows as their picture.
  - **To look at a photo or save it, tap the picture** (on the Day 1 list, on Badges, or **🔍 Full size** on their availability sheet): it opens at full size with **📤 Share** and **⬇️ Save** (on an iPhone: Save → *Save Image* puts it in Photos). Don't press and hold the little picture on a list: that saves the little picture. Photos are kept at full size since 23 Nov 2026 (up to 1440 × 1716); one taken before then says "Low-res photo" and needs taking again to be sharp.
  - **Tuesday 2–3pm:** the one-to-one. Fill in their days (blank until then).
  - **18:00** (the one-to-one can run long): Satpal, Rubal, Jess and Angad hear once, when everyone's Week 1 days are in: "✅ Availability ready: 15 new starters · Week 1 in: Tue 13 · … · 🚗 4 drive" (tap it for the poster and the PDF). No daily "still to fill in" nag (Angad, 2 Nov). Each coach gets their own new starters, done vs missing, daily while any are missing, then "✅ Your new starters' days" once.
  - **Then:** **📸 Poster** → Share to the team WhatsApp, and **📄 PDF**.
- **Who's on it:** everyone ticked **Arrived** on Day 1 appears by themselves, grouped HelloFresh then Fundraising (their FR / HF from Day 1). Their coach is whoever booked them.
  - Someone started without coming through the app? **＋ Add someone**.
  - ‹ › goes back through every week, and nothing is ever deleted.
- **The one-to-one** (Angad, Satpal, the presenters, or anyone ticked **Availability** in Team; presenters use their **NS Availability** tab):
  1. Tap the starter.
  2. **📷 Take photo**.
  3. Driver yes / no.
  4. Tap each day for Week 1 and Week 2: in → out → not said ("Mon–Fri in, weekend out" in one tap).
  5. Add notes, then **Save**.
  - Their Week 1 days before their Day 1 stay blank.
- **Everyone else (bookers)** sees each starter's name, coach and Week 1 / Week 2 days on screen, and the full details in the Week 1 / Week 2 PDFs. No poster or day counts. They can't change anything.
- **At a glance:**
  - how many are in each day, and how many of them drive;
  - who has no days yet;
  - anyone ticked in for fewer days than they said at their evaluation.
- **Changed after the one-to-one:** their coach gets an alert with the new days.
- **📸 Poster:** the app's "Welcome our new starters" poster, with HELLO FRESH and FUNDRAISING.
  - **Each starter as on the team's Canva pages:** their head-and-shoulders photo, NAME, and **OFFICE** or **"HASINI - PR"** underneath.
  - **📤 Share to WhatsApp** sends it. **⬇️ Save** on an iPhone opens the Share sheet: tap **Save Image** and it's in Photos (the daily bulletin's Save works the same way).
  - **Photos:** take or pick one and the app finds their face and frames it head and shoulders. Drag, pinch or use the slider if it needs moving, then **✅ Use photo**. **✂️ Adjust** re-frames a saved one.
  - **Coach → 🏢 Office** makes someone show as OFFICE (bookings by admins already do).
- **🗑️ Remove someone:** tap them → **🗑️ Remove from availability** → tap again. They come off the list, the poster, the PDF and the alerts. Changed your mind? **↩️ Put back** at the top of the list.
- **Pictures:** everyone's picture on the list is cropped to their face, so you can see who's who.
- **🟢 A = one of your best new starts:** tap the round **A** at the top right of their card and it goes green. Tap again to take it off. Only admins can tap it; **everyone sees it** (presenters and bookers too). On the **📄 PDF** their name is highlighted in HelloFresh green. It's not on the poster.
- **📄 PDF:** the old sheet's layout, Monday to Sunday IN / OUT, a table per campaign. Everyone's notes are printed in full under their name.

## 🔔 Bell sheets: new starters go on by themselves (replaces copying names across)
- **What happens:** from **18:00 the day after their Day 1**, every new starter with their Week 1 days in goes into the **NEW STARTS** section at the bottom of that week's tab ("WE 01.11.26").
  - FR → the LINK FR bell sheet (**NEW STARTS**). HF → the JUSS HF bell sheet (**NEW STARTS - SLOUGH**). TMM → the Modern Milkman's bell sheet (**NEW STARTS**).
  - **Nobody goes on until someone has tapped FR, HF or TMM on their Day 1 row** (from Day 1 Mon 21 Dec 2026). Until then the row shows their company's guess with a question mark ("HF?") and the day's list says "👆 3 not placed yet". A tap on the one shown counts. If their days are in and nobody has tapped, the admins hear once: "🔔 Bell sheets: 3 starters waiting for a campaign". Tap it and they go on within 5 minutes.
  - Name and coach in capitals, as on the New Starts List. **OFFICE** when there's no coach (booked by an admin or Fiza, or coach 🏢 Office).
  - Office first, then each coach's starters together.
  - Only the empty rows' name and coach columns are filled in. **BA AC** (BA Academy, in-house, Monday and Tuesday), **S** (Shadow day, Wednesday) and the formulas stay as they are. Nothing is deleted, and someone already typed in isn't added twice.
  - Filled in later (Wednesday, say)? They go on within 5 minutes.
- **Alerts (admins):** "🔔 On the bell sheets: 15 new starters" with who went where. If something's in the way (no tab for the week yet, no empty rows left), you hear once: make the tab or copy in empty rows, and they go on within 5 minutes.
- **One-time setup (an admin):** Availability → bottom of the page → **🔔 Bell sheets → Add the bell sheets' links**. Paste each sheet's link (Google Sheets → **Share → Copy link**) → **Save**: three boxes, FR, HF and TMM. A new sheet next year? Paste its link there instead.
  - The links stay in the app's settings, never in the code (the code is public, and anyone with a bell sheet's link can open it).

## The numbers: one meaning everywhere (Angad, 26 Oct)
Every screen, PDF and alert counts the same way, so they always agree:

- **Checked in:** everyone who checked in (Today).
- **Attended** (also "appointments", "first appointments attended"): rated in the room by the presenter (a walk out too), Monday to Friday, **minus the non-qualifiers**. This is the incentive's *net*.
- **Non-qualifiers:** came in but don't count: under 18 / no right to work, seen in the last 6 months, or removed by an admin.
- **Checked in = attended + non-qualifiers + not rated yet.**
- **Not rated yet = not counted anywhere**, a BA referral (BAR) included, until the presenter (or an admin) rates them on Today. The **Appointments total** PDF names each one under the grid (when they checked in, whose they are, "BA referral (BAR)"), so a late arrival who was missed is spotted at once: rate them on Today, then print it again.

Where you'll see them, all equal:
- **Each day:**
  - Today's *Checked in* and *Non-qual*;
  - that day's column on the **Appointments total** PDF;
  - the daily poster's two bubbles, **plus the office's** (the poster leaves the office out, see below);
  - the poster's Top performers: the field bookers on 2+ only, each with their own number (nobody on 1).
- **Each week:**
  - the PDF's *Appointments Attended* total and its *Non qualifiers* column;
  - **Appts Attended → Team this week → Attended**. Under the list: *Bookers N + booked by admins N + no booker yet N = attended*, because admins aren't on the incentive;
  - the Friday **Team week** alert;
  - each booker's Friday **Week roundup**, their *net*, and their row on Appts Attended.
- **The bulletins are the one exception:** every poster leaves the office's appointments out (Megan, Christie, admins), so poster + the office's = Today. Friday's *Weekly total* on the poster = the week's attended minus the office's.
- **Week top 5:** each person's week net (field bookers only).
- **Midweek bulletin:** *N appointments attended* = Monday's + Tuesday's + Wednesday's posters added up; each name's number is their net for those three days.
- **The bookers' 18:00 alert:** "Today: N attended".
- **Rows on Appts Attended:** say *N checked in*, meaning everyone who came for that booker; the big number is their net.

The test suite checks all of this on every change (`figuresAgree` in `app/dev/e2e.js`): if two places ever disagree, nothing ships.

## Bookers' other names (team members, their company)
Some bookers recruit under other names: a team member ("Daniel Thompson"), their company ("Stones Recruitment"), or both ("Sophie - Skye Promotions"). Candidates type whichever name they know.

- **Set them:** Team → tap the booker → **Other names they use**, one per line → **Save**. Check-ins from the last 2 weeks that typed any of them are credited to that booker straight away ("Saved ✓ 3 check-ins … now credited").
- **At check-in:** the other names appear as suggestions, so typing "Skye" offers "Sophie - Skye Promotions". If a candidate just types a name, the app credits the booker it clearly means:
  - an exact name ("Daniel Thompson", "MSA", "Amin");
  - a name inside what they typed ("Sophie from Skye Promotions");
  - a surname with a shortened first name ("Sam Adedayo" → Samuel Adedayo, "Mo Aden" → Mohamed Aden);
  - a first name only one booker uses ("Daniel"; "Amin Musa" → Amin);
  - a small typo ("Linas Rakaukas").
- **If two bookers fit** (e.g. "Ali": Ali Milad or Ali Abbas), nobody is guessed. Jess and Rubal get the **❓ No booker** alert and pick.
- **Someone who leaves:** their check-ins can go to whoever takes over, until a date (`HANDOVER` at the top of `Code.gs`). Until then, their name still shows at check-in, and a typed name or a pick from an old list on the office tablet credits the person who took over, exactly as if an admin had moved it. After the date, it comes in with no booker for an admin to set. Nobody switched off is ever credited. **Their earlier appointments stay theirs**: who booked an appointment never changes after the fact, so past weeks always read as they happened. Alerts about their candidates (call-backs, Day 1, nudges) go to whoever took over. **Now: Fiza → Angad (LINK / FR) until Sunday 1 November 2026.**
- **Credit follows automatically:** bulletin, recruitment incentive, the booker's alerts, Chase. The candidate page shows *(they said "Daniel Thompson")* so you can see why, and the Log has an `auto_booker` line for each one.
- **One name, one booker:** a name already used by someone else is refused. Adding a new person whose name is someone's other name asks *"Same person?"*.
- **A name and its company are both matched:** "Sophie - Skye Promotions" credits "Sophie", "Skye Promotions" and the two together. Put a space each side of the dash ("William - Zohra Marketing"); since 14 Dec the app also splits "William- Zohra Marketing".
- **Watch the first names:** a short other name wins over someone's first name. Since 14 Dec, Monish's *"Sam - Zohra Marketing"* means a plain "Sam" is Monish's (Angad: keep it), even though Mamadou ("Sam Gone") and Samuel Adedayo are Sams too. "Sam Gone" and "Sam Adedayo" still go to them.
- **A team member who recruits for someone else (14 Dec 2026):** Mumtaz Farah's recruits count for **Monish** (she's on his team, *"Mumtaz - Henrovia Marketing"*). Her own record is switched off (her past weeks keep her name), *"Mumtaz Farah"* is one of Monish's other names, and that week's check-in (Shukri Husein) moved to him. To do the same for someone else: give the team leader their name as an other name, and switch the member's own record off (Team → them → untick **Has access** → Save), or their name at check-in still credits them.
- Stored in the **Users** tab, column `aliases`, separated by `|`.

## BAs book their own (17 Dec 2026)
Every booker and presenter now has a **Book Appts** tab of their own (after **Mine**). It shows **only the people they booked**: nobody else's names or mobiles. Admins see what they always saw; the booking team (Angad, Jess, Rubal, Renzy) see everyone's, the BAs' included.

**For a BA:**
1. **Book Appts → 📅 Book a presentation** → name, mobile, the day → **Which Indeed account did they apply to?** Tap the account (the last one you used is already on), or **＋ Another account** and type it exactly as Indeed shows it (once: it's a button from then on), or **Not from Indeed**.
2. **Next: send the confirmation** → WhatsApp (or 📱 Text). It opens *"Hey Sam! 👋 It's Nathan from Skye Promotions. You applied with us on Indeed, and you're booked in for your interview 🎉"*, with their link, the day, **"Please come in for 9:50am"**, the address and Google Maps, signed with your first name and the account. **Nothing in it says LINK or JUSS** (only the Google Maps pin does), and neither does the page behind their link.
3. **Your alerts keep you on top of it** (nothing sends by itself, and nothing goes to the office: your recruitment is yours):
   - **📨 "2 confirmations to send"** when someone's been booked for 10 minutes with no confirmation (your AI books silently): tap it, then **Send** on each. The red number on your Book Appts tab is the same list.
   - **22:00 the night before:** *"📲 N to remind for tomorrow"*.
   - **08:00 on the day:** *"🌅 Today 9:50am: 3 of yours"*, who's confirmed and who isn't.
   - **10:30:** who didn't come: **💬 Sorry we missed you** (it offers the next two open days) and **📅 Rebook**. **16:00:** anyone you still haven't messaged.
   - **Friday 15:00:** your week: booked, came, show-up, no-shows not rebooked.
4. **On the day:** when they check in they're yours, whatever name they pick.
- **Your own AI can do step 1 for you:** logged into J&L as you in your laptop's browser, it books your Indeed applicants here and picks the account. Sending the WhatsApp is still your tap, on your phone. Your login lasts 30 days; then type in the new code yourself.
- You can't book a day the office is closed (24, 25, 28, 31 Dec and 1 Jan this year), and someone another person has already booked says *"already booked in by someone else, and the first booking stands"*.

**For the office:** your Book Appts is yours as before: the tiles, reminders, PDF and alerts count only the office's and Megan's. The BAs' people for the day are folded under your list (*"👥 BAs' own bookings · 3"*), so you know who to expect in the room; there's nothing there for you to send or chase (*"📱 Fiza sends their own from their phone"*). On **Appts Attended** the show-up card has a second table, **👥 BAs' own bookings**, a row per BA.

## Indeed applicants booked by the Indeed sessions (16 Dec 2026)
Two Claude sessions on Angad's PC (*Indeed : Link marketing* and *Juss Indeed Sales Assistant*) message Indeed applicants and book them in **Book Appts** from Angad's login. **Those bookings are Jess's:** anything booked from Angad's login with "Indeed" as where they applied is saved as booked by **Jess Grace**, and so is their check-in. Jess gets their alerts (the 18:00 reminders list, "just checked in", 10:30 "didn't come"), messages from them are signed Jess, and they were on the daily, midweek and Week top 5 bulletins under Jess from Mon 14 to Sun 20 Dec. **From Mon 21 Dec Jess and Renzy are off the bulletins** (Angad: they recruit for the office), like every admin: their appointments are in the screen's "🏢 Not on the bulletin" line. Jess keeps her row on Appts Attended. Day 1, the new starters' poster and the bell sheets still show them as Office. Rubal's or Renzy's own Indeed bookings stay theirs. This week's earlier ones were moved to Jess on 16 Dec; earlier weeks stay as they were. To change who gets them: `BOOK_CREDIT` at the top of `Code.gs`.

**The office is one name: Jess (17 Dec).** From the week of Mon 14 Dec, an appointment that would be **Rubal's or Satpal's is credited to Jess**: when the person checks in (whoever they picked or were booked by), and when someone picks Rubal or Satpal under **Booker → Save** (the app says *"Credited to Jess ✓"*). Rubal's and Satpal's bookings on Book Appts stay theirs (their reminders and alerts). Once they've checked in, the alerts and the chase for those people are Jess's. Renzy's and Megan's are unchanged.

**Appts Attended (17 Dec):** Jess has her own row there for those appointments (*"Indeed · no incentive"*: counted, no target, no incentive). And someone who came from an Indeed booking can't be moved to another booker: the app says *"…came from an Indeed booking, and those are Jess's. Only Angad can move one."* Someone who only typed Jess's name at check-in, with no Indeed booking behind them, can still be moved as usual.

## Not on WhatsApp?
Every WhatsApp button has **Not on WhatsApp? 📱 Text · ✉️ Email** under it: the same message, sent from your own phone's texts or email. Once someone texts or emails a candidate, the app remembers **📵 Not on WhatsApp**, so the next person (e.g. the booker sending Day 1 details) gets a **Text** button instead.

## Rules built in (top of `Code.gs`)
- **Net attended:** Mon–Fri, **rated by the presenter**, 18+, eligible to work self-employed, not seen in the last **6 months**, not removed by admin. Target 5.
- **Check-ins outside 07:00–17:00 still go through**, but admins see an amber "outside office hours" flag. Combined with "presenter must rate them", nobody can be checked in from home for the incentive.
- **Outcome deadline Friday 18:00** (the thank-you WhatsApp promises candidates a call "by close of business Friday 6PM"). Later outcomes are accepted and marked LATE.
- **Made a mistake in the evaluation?** The candidate scans the evaluation QR again → **✏️ Change my answers** (same day, until their booker logs the call). The booker gets a push.
- **Busy moments, slow Google, no signal:** a candidate's screen never waits. "You're checked in", "Thank you" (evaluation) and "You're locked in" (Confirm) show the instant they tap. What they sent is kept on their phone and delivered in the background: it retries by itself, and again the next time they open any of our pages. If Google turns a check-in down, they're put back on the form with everything still filled in and the reason. The welcome link carries their first name and Day 1 date, so it opens straight away; Maps, Calendar and Pre-Coaching are warmed up before they tap.
- **Presenter RED / previously rejected** → admin decides before the Academy message unlocks.
- **Unspent conviction declared** (the evaluation's last question; the client won't badge them) → **red everywhere, like a non-qualifier**, and an admin decides. The admins get *"⛔ <name> declared an unspent conviction"* the moment the evaluation is in. Their booker sees a red *"⛔ Admin check"* and *"Admin check needed before a Day 1 booking"*, never why. If the booker books Day 1 it waits (*Awaiting admin*: no Day 1 details, no welcome page) and the admins get *"🔴 Decision needed"*. **Nothing happens by itself:** on their page an admin taps **Approve** (booked as normal) or **Decline** (Not suitable, nobody books them), or corrects a *Yes* tapped by mistake under **Convictions answer** (logged as "convictions question", never the answer). An admin booking them is asked first ("Book Day 1 anyway? That counts as your approval"). They still count for the booker's incentive. **The note you add to a decision is for admins only** (their booker sees "Approved / Rejected by Jess", never the note). A *Yes* can't be changed from the evaluation page: only an admin corrects it. If the evaluation comes in after the booker already booked Day 1, the booking waits (*"🔴 Decision needed"*). **Declined by mistake?** Under **Admin** on their page: *"Declined by Jess… Tapped Decline by mistake?"* → **↩️ Undo the decline**, one tap: it goes back to exactly how it was (no outcome and Approve / Decline again, or a booking that waits for an admin again), as long as nothing has been logged since (then update the outcome instead).
- **Who sees what:** admins see everyone in full; a booker sees their own candidates in full. A presenter in the room sees everyone else's **name, who booked them and the room rating only**: no phone, email, right to work, evaluation answers or outcome.
- **GDPR, as the check-in page promises:** full details for **12 weeks**, then trimmed to the basics (name, contact, result, what the incentive needs). Evaluation answers, the convictions answer and presenter notes are wiped. Everything is deleted after **6 months** (= the repeat-candidate window). The conviction answer is admin-only.

## Changing something later
Apps Script: edit → Save → **Deploy → Manage deployments → ✏️ → New version → Deploy**. The URL stays the same.
App screens: Claude edits `app/src`, runs `node app/build.js`, and pushes. Vercel updates in about a minute after the merge.
