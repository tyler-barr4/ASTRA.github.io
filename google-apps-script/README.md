# ASTRA Workshop System (Google Apps Script)

One script, owned by the ASTRA Workshop Google account, runs the whole speaker
workflow behind the website:

1. **Abstracts** sent from the Call for Abstracts page become rows in that
   year's Sheet (Participants tab). The author gets a "we received it" email
   with a reference like `A-2027-001`, and the organizers get an alert.
2. **Decisions**: an organizer checks the Role (Talk, Poster, Panelist or
   Keynote) and ticks **Accept** or **Not accepted**. The email goes out about
   10 minutes later, so a tick can be undone.
   **Invitations**: to ask a speaker, panelist or keynote to take part, type
   their name and email in a new row, pick the Role and tick **Invite**. See
   [Inviting someone](#inviting-someone).
3. **Speaker portal**: accepted people get a private link,
   `https://astraworkshop.org/portal/#<code>`. They add a headshot (cropped to
   a square), a bio, and slides or a poster as their role needs. Every file is
   renamed with the person's name, like `Jane Smith - Slides.pdf`, and saved in
   `02 Speakers/<Talks|Posters|Panelists|Keynotes>/Jane Smith/`. Fixing a name
   in the Sheet renames the folder and files too. A second person with the same
   name gets their reference added, like `Jane Smith (A-2027-014)`.
4. **Registration**: tickets bought on the website's Registration page
   (Ticket Tailor) appear in the **Tickets** tab every few minutes, and
   anyone whose email has a valid ticket is ticked Registered. See
   [Ticket Tailor](#ticket-tailor). For anyone who registered another way,
   paste their details into the Registrations tab.
5. **Complete**: once someone has everything in, their Status turns green,
   the portal shows "You're all set" and they get an "All set" email.
6. **Program**: the organizers build the schedule in the **Program** tab and
   tick **Publish working program** on the Start here tab, then **Publish
   final program** once it is settled. The website's Program page
   (`/2027/program/`) then shows the schedule, the speakers with their photo,
   talk and bio, the panels and every accepted poster. Each speaker's portal
   shows their day and time. See [Publishing the program](#publishing-the-program).
7. **Event details**: dates, venue, key dates, prices, the checkout link and
   whether the call for abstracts and registration are open go in the
   **Website** tab. **Publish event details** puts them on the ASTRA pages.
   See [Event details](#event-details).
8. **Recordings and photos**: after the workshop, YouTube links go in the
   **Recordings** tab and the best photos in `05 Conference Photos/Website
   picks`. **Publish recordings and photos** puts them on the past workshop
   page. See [Recordings and photos](#recordings-and-photos).
9. **Archive**: after the workshop, **Archive this year** moves it to Past
   Workshops on the website and starts the next year with a new Drive folder
   and a blank Sheet. See [Archive this year](#archive-this-year).

Contact messages from the website land in their own tab of the same Sheet.
Sponsorship requests go to the **Sponsors** tab; see [Sponsors](#sponsors).

The Sheet's **Start here** tab explains the day-to-day steps. Email wording is
in the **Emails** tab and options (deadline, who must register, bio length,
alert addresses) in **Settings**. No code changes are needed for those.

Each column header has a gray second line with an example of what to type
("e.g. Jane Smith"), or "automatic" when the script fills it in. Tick boxes
have none. The Website and Settings tabs have a gray **Example** column
instead. The script finds columns by the first line of the header, so leave
the bold name as it is.

## Drive layout

```
ASTRA Workshop/
  ASTRA Workshop 2026/            (earlier years, moved in by setUp)
  ASTRA Workshop 2027/
    ASTRA 2027 Workshop Sheet
    01 Attendees/
    02 Speakers/  Talks/  Posters/  Panelists/  Keynotes/
    03 Sponsors/
    04 Program/
    05 Conference Photos/  Website picks/
    06 Conference Recordings/
```

## The Sheet's tabs

| Tab | What it is for |
| --- | --- |
| Start here | The day-to-day steps and the action boxes |
| Participants | One row per person; the script fills the gray columns |
| Program | The schedule for the Program page |
| Guests | People on the program who did not send an abstract (a dean, a sponsor) |
| Website | Dates, venue, key dates, prices, checkout link, open or closed |
| Recordings | YouTube links for the past workshop page |
| Tickets | Every Ticket Tailor ticket for the year, filled in by itself; the far right column says when it last checked |
| Registrations | Paste anyone who registered another way here |
| Sponsors | One row per sponsorship request from the website, with a Status to keep up to date |
| Emails, Settings | Wording and options |

A hidden **Names** tab holds the list behind the Program tab's name picker.
Leave it alone; the script rebuilds it.

## Inviting someone

1. In **Participants**, type the person's **Name** and **Email** in a new row
   and pick their **Role**. The row gets an `I-` reference and an **Invite**
   box.
2. Optionally write a personal line in **Invitation note**, like "We would love
   to have you on the space biology panel." It goes into the email and onto
   their page.
3. Tick **Invite**. The invitation goes out about 10 minutes later (untick
   before then to cancel), and Status turns **Invited**.
4. The email links to their own page on the website, where they choose
   **Yes, I'll Take Part** or **No, I Can't Make It** and can add a message.
   - **Yes**: Status turns **Accepted**, they get the Welcome email with what
     is needed, and the page shows their steps right away.
   - **No**: Status turns **Declined**. No email goes to them.
   - Either way the organizers get an alert email, and any message they wrote
     is added to **Notes**.
5. **Send reminders now** also sends the "Invitation reminder" email to anyone
   who has not answered a day after their invitation.

If someone answers by email instead, tick **Accept** for a yes (they get the
Welcome email) or **Not accepted** for a no (they are marked Declined, with no
email). Someone who already agreed before you added them can skip the
invitation: tick **Accept** instead of Invite.

The emails are **Invitation**, **Invitation reminder** and **Welcome** in the
Emails tab. `{note}` is the Invitation note.

## Files

- `Code.gs`: the script.
- `appsscript.json`: its settings (time zone, permissions, web app access).
- `tests/`: runs the whole flow on a computer against stand-ins for the Google
  services (`npm test`). `tests/server.mjs` is a pretend web app for trying the
  portal page locally.

## First setup (once)

Signed in as the ASTRA Workshop account:

1. Go to [script.google.com](https://script.google.com) and create a new
   project named **ASTRA Workshop System**.
2. Paste `Code.gs` into the editor. In **Project Settings**, tick
   **Show "appsscript.json" manifest file in editor**, then paste
   `appsscript.json` into that file. Save.
3. Choose **setUp** in the function list and click **Run**. Google asks for
   permission: choose the ASTRA account, then **Advanced > Go to ASTRA Workshop
   System (unsafe) > Allow**. ("Unsafe" only means Google has not reviewed a
   script that one account wrote for itself.) This builds the folders and the
   Sheet, and starts the 5-minute timer and the Sheet edit trigger.
4. **Deploy > New deployment > Web app**, Execute as **Me**, Who has access
   **Anyone**. Copy the web app address (it ends in `/exec`).
5. Put that address in `src/data/site.yaml` under `forms: endpoint:` and push.
   The website's forms and the portal then talk to the script.

## Updating the script

Paste the new `Code.gs`, save, then **Deploy > Manage deployments**, click the
pencil, set **Version** to **New version**, and **Deploy**. The web address
stays the same. (A **New deployment** would make a new address, which would
then have to go into `site.yaml`.)

## Publishing the program

### The Program tab

One row per session: **Day** (for example `Day 1 · Thursday, March 4`), an
optional **Day theme**, **Time**, **Kind** (Keynote, Talk, Panel, Break and so
on), **Title**, **Speakers**, **Add a speaker**, **Moderator** and **Room**.

- **Add a speaker** is a drop-down of every accepted participant and guest.
  Pick a name and it moves into **Speakers** (added after any already there),
  and the drop-down clears for the next one. You can also type names in
  **Speakers** yourself, separated by commas.
- A name that matches an accepted participant picks up their affiliation, and
  they get a speaker card with their photo and bio. Leave **Title** empty for
  a single speaker's talk to use the title they submitted.
- Photos and bios appear only for people who ticked "Show my photo and bio"
  in the portal. Their name and talk are shown either way.
- The gray **Check** column says what each row will show, for example
  "no bio yet from Jane Smith" or "Sam Rivers is not an accepted participant
  or a guest, so is shown as typed".
- Posters are listed from the Participants tab (every accepted Poster), so
  they need no rows. They are placed at the first session whose Kind has
  "poster" in it.

### Guests

For someone on the program who did not send an abstract, such as a dean
giving a welcome or a sponsor on a panel, add a row to the **Guests** tab:
**Name**, **Affiliation**, **Bio** and **Photo** (a Google Drive link to the
photo, shared so the ASTRA account can open it). Guests then appear in the
**Add a speaker** list and get a speaker card like everyone else. The
**Check** column says if the photo link cannot be opened.

### Who is not placed yet

The Participants tab's **In program** column shows where each accepted person
is, for example `Thursday, October 7 · 9:00 AM`, or **Not yet** (amber) for
someone accepted who is not on the Program tab. Posters show "With the
posters". The publish boxes also list anyone not placed yet.

### In the speaker portal

Once a program is published, each speaker's portal shows **Your Place in the
Program**: their day, time, session and room, marked "Working program" or
"Final program", with a link to the full program. A moderator sees the panel
they moderate. The portal shows what was last published, so changes in the
Program tab reach it when you tick a publish box again.

### Working or final

The Start here tab has two boxes for this:

- **Publish working program**: the page is called "Working Program" and says
  at the top that sessions and times may still change. Use it as soon as a
  first schedule is ready, and tick it again after each change.
- **Publish final program**: the page is called "Program" and is marked
  "Final program". Tick it again after any late change; it stays final.

Either box saves the program to `src/data/program/<year>.json` and the photos
to `src/assets/speakers/<year>/` in one commit, and the site rebuilds in about
two minutes. Don't edit those files by hand: the next publish replaces them.
The Program page and its menu links appear after the first publish. To take
the page down again, empty the Program tab and tick either box.

## Event details

The **Website** tab holds the details the ASTRA pages show: **First day** and
**Last day**, **Venue**, **City**, the **Key dates**, the **Abstract form**
(Not yet open, Open or Closed), **Abstract word limit**, **Registration
status** (Not yet open, Open or Closed), the three prices, **Checkout link**
and **Sponsorship packet** (a link to the PDF). Once Ticket Tailor is
connected, leave the prices and Checkout link empty: the passes, prices and
checkout come from this year's Ticket Tailor event.

Tick **Publish event details** on Start here after a change. It saves
`src/data/details/<year>.json` and the pages update in about two minutes:

- Dates, venue and key dates on the home page, the ASTRA 2027 overview and
  the top banner (while `site.yaml` still has the starting "is in planning"
  sentence; your own wording there is left alone).
- **Abstract form Open** makes the Call for Abstracts form send for real.
  **Closed** replaces the form with a short "Submissions have closed" message.
- **Registration status Open** shows the checkout on the Registration page:
  Ticket Tailor's, when it is connected or the link from its embed code
  (starting `https://www.tickettailor.com/checkout/`) is the **Checkout
  link**. Any other link, like an event page, shows a **Register now** button
  instead, and pasted embed code shows its checkout. **Closed** takes the
  checkout away.

Anything left empty keeps what `src/data/editions/<year>.yaml` says, so the
yaml file still works for things the tab does not cover.

## Ticket Tailor

Tickets are sold with [Ticket Tailor](https://app.tickettailor.com) (box
office "Astra Workshop"). The script finds **this year's event by its start date**, so each year needs one event
whose date is in that year. Once the key below is saved:

- Every check (about every 5 minutes, or **Check everything now**) copies the
  year's tickets into the **Tickets** tab: when, name, email, ticket, price,
  Valid or Cancelled, order and ticket ID. The column on the far right says
  when it last checked, or what went wrong.
- Anyone in Participants whose email has a Valid ticket is ticked
  **Registered**, which completes the registration step on their portal.
  Matching is by email address, so the portal and the emails ask speakers to
  register with the address they used. If someone used another address, add
  it to the Registrations tab or tick Registered yourself. A cancelled ticket
  does not untick Registered; untick it yourself if needed.
- The checkout asks for a name and an email on every ticket (Ticket Tailor:
  **Settings > Checkout form > Attendee questions**), so a ticket bought for
  someone else is matched to that person, not the buyer. The script reads the
  attendee question with "email" in its wording; without it, every ticket
  carries the buyer's email.
- To give an invited speaker a free ticket, use **Add new order** on the
  event in Ticket Tailor with their email: they are ticked Registered like
  anyone else.
- **Publish event details** takes the passes (name, the ticket description
  as "Who it's for", price) and the checkout from Ticket Tailor. Hidden and
  locked ticket types are left out.

The website shows Ticket Tailor's checkout on the Registration page only
while the Website tab says **Registration status: Open** and the event is
published in Ticket Tailor. The whole checkout (pass list, details, payment)
sits on the page, the same as Ticket Tailor's own embed code for that event.
While the event is still a draft, its passes and prices are published but
the checkout is not, and **Publish event details** says so.

### The Ticket Tailor key (once)

1. In Ticket Tailor open **Settings > API** (Box office settings, under
   Manage) and click **Generate a new key**.
2. **Name**: `ASTRA Sheet`. Tick **Event read-only** and **Order read-only**.
   **Untick "Hide personal data from responses"**: the script needs the
   names and emails to match people.
3. **Generate key** and copy it.
4. In the Apps Script editor, open **Project Settings** (the gear), click
   **Add script property**, enter `TICKET_TAILOR_API_KEY` and paste the key
   as the value. **Save script properties**.

Within five minutes the Tickets tab's right-hand column says "Checked …". If
it says the key was not accepted, make a new key the same way and replace the
value.

## Sponsors

The form on the Sponsorship page has no levels or prices. Sponsors tick what
they would like to do (sponsor the workshop, provide refreshments, have an
exhibit table, something else; the list is `WAYS` in
`src/pages/sponsorship.astro`) and write a message.

Each request becomes a row in the **Sponsors** tab: organization, contact,
email, what they ticked and their message, with **Status** New. The sponsor
gets the "Sponsorship received" email (wording in the Emails tab, with
{organization} and {choices}), and "Send alerts to" gets an alert. Change the
Status as things move along (In touch, Confirmed, Not going ahead) and keep
notes beside it. You can add a sponsor who wrote by email on a new row yourself.

## Recordings and photos

After the workshop:

1. **Recordings tab**: a **Title** and **YouTube link** per video. The
   **Check** column says if a link is not a YouTube video.
2. **Photos**: copy the best photos (40 at most) into
   `05 Conference Photos/Website picks`. They show in name order, so number
   them (`01 Opening.jpg`) to set the order. A photo's Drive **description**
   becomes its text for screen readers; without one it says "Photo 3 from
   ASTRA 2027". Large photos and iPhone HEIC photos are resized by Google.
3. Tick **Publish recordings and photos**. The files go to
   `src/data/archive/<year>.json` and `src/assets/photos/<year>/`.

They show on the past workshop page (a **Photos** tab, the **Recordings**
tab, and the first three photos on the home page), so they appear once the
year is archived. **Archive this year** also publishes them. After archiving,
the old Sheet's **Publish recordings and photos** box still works for late
videos; every other box there says to use the new Sheet.

### The GitHub key (once)

The script needs a key that lets it change this one repository. Make it while
signed in to GitHub as the repository owner:

1. Open [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new)
   (Settings > Developer settings > Personal access tokens > Fine-grained
   tokens > Generate new token).
2. **Token name**: `ASTRA Workshop System`. **Expiration**: one year.
3. **Repository access**: **Only select repositories**, then pick
   `ASTRA.github.io`.
4. **Permissions > Repository permissions > Contents**: **Read and write**.
   Leave everything else as it is.
5. **Generate token** and copy it (it is shown once).
6. In the Apps Script editor, open **Project Settings** (the gear), scroll to
   **Script Properties**, click **Add script property**, enter `GITHUB_TOKEN`
   as the property and paste the key as the value. **Save script properties**.

The key stays in the script's settings, never in the Sheet. When it expires,
GitHub sends a reminder email; make a new one the same way and replace the
value. If the key is missing, wrong or expired, the publish and archive rows
say so and nothing on the site changes.

## Archive this year

Tick **Archive this year** on the Start here tab after the workshop. Nothing
happens on the first tick: the row explains what will happen. Tick it again
within 10 minutes to go ahead. Then, for ASTRA 2027:

- **Website**: `src/data/editions/2027.yaml` changes to `status: past`, a new
  `src/data/editions/2028.yaml` is made from
  [`src/data/templates/next-year.yaml`](../src/data/templates/next-year.yaml)
  (every detail "to be announced", abstracts closed), and the announcement
  bar in `site.yaml` points to ASTRA 2028. That is one commit, and the site
  rebuilds in about two minutes. ASTRA 2027 moves to
  `/past-workshops/2027/`, keeping its published program, speaker photos and
  posters.
- **Drive**: a new `ASTRA Workshop 2028` folder with the same subfolders and
  a blank **ASTRA 2028 Workshop Sheet**. The new Sheet keeps the email
  wording from the Emails tab and the Settings, except the year, upload
  deadline and registration page, which are set again for each year.
- **The script** switches to the new Sheet: new abstracts, contact and
  sponsorship messages and the timer all use it. Portal links sent for 2027
  stop working.
- **The 2027 Sheet** stays as it is, with a line at the top that links to the
  2028 Sheet. All 2027 files stay in their folder.

If something stops it part way (for example an expired GitHub key), the row
says what went wrong. Fix that and tick the box twice again: it picks up where
it stopped and does not make a second folder or Sheet.

Archive also publishes the Recordings tab and the Website picks photos.

Things to add by hand afterwards, in `src/data/editions/2027.yaml`: the recap,
stats, news stories, sponsors and anything else listed in
[HOW-TO-UPDATE.md, section 10](../HOW-TO-UPDATE.md#10-start-a-new-workshop-year).

## Email delivery

Emails are sent through [Resend](https://resend.com) as `info@astraworkshop.org`,
signed for the astraworkshop.org domain, so they reach inboxes (including
Embry-Riddle's Outlook) instead of junk. The script uses it when the Script
property `RESEND_API_KEY` holds a Resend key with sending access. Without the
key, or if Resend is down or over its free limit (100 emails a day), the email
goes out through the ASTRA Google account instead.

To make a new key: in Resend open **API Keys > Create API Key**, choose
**Sending access** and the astraworkshop.org domain, copy it, and paste it in
the Apps Script editor under **Project Settings > Script Properties** as
`RESEND_API_KEY`. The domain's Resend records live in Cloudflare DNS; don't
delete the `resend._domainkey` and `send` records.

## Limits worth knowing

- A free Google account sends about 100 emails a day. Emails that could not go
  out are retried every few minutes, and the Missing column says why.
- Uploads are capped at 100 MB per file (15 MB for photos).
