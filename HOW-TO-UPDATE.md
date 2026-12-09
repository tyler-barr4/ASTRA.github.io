# How to Update the ASTRA Website

Almost everything on the site comes from a few text files. You don't need to
touch any page code to change dates, open registration, add photos or start a
new year.

**Most yearly changes are made in the year's Google Sheet, not here.** Its
Start here tab has boxes that put things on the site for you:

| In the Sheet | On the site |
| --- | --- |
| Website tab, then **Publish event details** | Dates, venue, key dates, prices, Register button, call for abstracts open or closed (sections 4 to 6) |
| Program tab, then **Publish working program** or **Publish final program** | The Program page |
| Recordings tab and the Website picks photo folder, then **Publish recordings and photos** | Photos and recordings on the past workshop page (section 9) |
| **Archive this year** | Moves the year to Past Workshops and starts the next one (section 10) |

The rest of this guide covers what the Sheet does not, and how to do it all by
hand if needed. Anything left empty in the Sheet keeps what the .yaml file says.

| File | What it holds |
| --- | --- |
| `src/data/site.yaml` | Things that stay the same every year: announcement bar, the workshop email, organizers, hosting labs, topic areas, LinkedIn and YouTube links, forms |
| `src/data/editions/2027.yaml` | The next workshop: dates, venue, call for abstracts, registration, sponsorship status |
| `src/data/editions/2026.yaml` | The 2026 archive: program, speakers, panels, recordings, sponsors, photos |
| `public/` | Images and files (event photos, speaker headshots, sponsor logos, PDFs) |
| `src/assets/` | Organizer portraits (`people/`) and lab logos (`labs/`) |

## Contents

1. [Making a change on GitHub](#1-making-a-change-on-github)
2. [Rules for the .yaml files](#2-rules-for-the-yaml-files)
3. [Change the announcement bar](#3-change-the-announcement-bar)
4. [Add ASTRA 2027 dates and venue](#4-add-astra-2027-dates-and-venue)
5. [Open the call for abstracts](#5-open-the-call-for-abstracts)
6. [Open registration](#6-open-registration)
7. [Sponsorship packet](#7-sponsorship-packet)
8. [Organizers, hosts and topics](#8-organizers-hosts-and-topics)
9. [Photos, headshots, recordings and sponsor logos](#9-photos-headshots-recordings-and-sponsor-logos)
10. [Start a new workshop year](#10-start-a-new-workshop-year)
11. [Connect the forms and the speaker portal to Google](#11-connect-the-forms-and-the-speaker-portal-to-google)
12. [Use a custom domain](#12-use-a-custom-domain)
13. [If something goes wrong](#13-if-something-goes-wrong)

---

## 1. Making a change on GitHub

1. Open the file on GitHub (for example `src/data/editions/2027.yaml`).
2. Click the pencil icon (**Edit this file**) at the top right of the file.
3. Make the change.
4. Click **Commit changes...**, write a short note about what you changed
   (like "Add 2027 dates"), keep **Commit directly to the main branch**
   selected, and click **Commit changes**.
5. The site rebuilds by itself. After one or two minutes the change is live.
   You can watch it in the **Actions** tab: a green check means it worked.

To add an image or a PDF, open the folder it belongs in (like `public/images/`),
click **Add file > Upload files**, drop the file in and commit.

## 2. Rules for the .yaml files

- **Keep the spaces at the start of each line exactly as they are.** The
  indentation is what groups things together. Use spaces, never tabs.
- Text goes after the colon: `venue: Henderson Welcome Center Ballroom`
- Put text in quotes if it contains a colon followed by a space, or starts
  with a special character like `[`, `{`, `#`, `&`, `*` or `@`:
  `title: "Keynote: Developing the future of space"`
- `""` means empty. Many fields hide themselves when they are empty.
- Lines starting with `#` are notes and are not shown on the site.
- A list item starts with `- ` (dash and space).
- Times like `9:30 AM` must be in quotes: `time: "9:30 AM"`

## 3. Change the announcement bar

The dark strip at the very top of every page. In `src/data/site.yaml`:

```yaml
announcement:
  bold: ASTRA 2027
  text: is in planning. Dates and venue to be announced.
  link: /2027/
```

`link` can be a page of the site (`/2027/registration/`, `/2027/call-for-abstracts/`)
or a full `https://` address. Leave it as `""` for no link.

Examples:

```yaml
  bold: ASTRA 2027
  text: registration is open. Register by September 15.
  link: /2027/registration/
```

## 4. Add ASTRA 2027 dates and venue

**In the Sheet:** fill in **First day**, **Last day**, **Venue**, **City** and
the key dates on the **Website** tab, then tick **Publish event details**.
The home page, the ASTRA 2027 pages and the announcement bar update in about
two minutes. (The announcement bar follows the Sheet only while `site.yaml`
still says "is in planning. Dates and venue to be announced." Once you write
your own wording there, yours is shown.)

**By hand:** in `src/data/editions/2027.yaml`, replace "To be announced" as
details are confirmed:

```yaml
stage: Confirmed
dates: October 7–8, 2027
venue: Henderson Welcome Center Ballroom, Embry-Riddle Aeronautical University
summary: October 7–8 at Embry-Riddle Aeronautical University in Daytona Beach, Florida.
short_dates: Oct 7–8
short_location: Daytona Beach, FL
start_date: "2027-10-07"
end_date: "2027-10-08"
```

`start_date` and `end_date` are the same dates written year-month-day. They
let Google show the workshop in event search results, so fill them in once the
dates are final.

`stage` is the status shown in the ASTRA 2027 banner, on the Past Workshops
page and in the About page timeline (for example "In planning", "Confirmed",
"Registration open").

Fill in the dates in `key_dates` the same way. You can add or remove rows,
as long as each has a `milestone` and a `date`.

## 5. Open the call for abstracts

Connect the forms to Google first (section 11), so each abstract lands in
that year's Sheet and its author gets a confirmation email. Without it, each
submission opens the author's email app and is sent to the organizers by email.

**In the Sheet:** on the **Website** tab set **Abstract form** to **Open**
(and the deadline and word limit), then tick **Publish event details**. Set it
to **Closed** after the deadline and publish again: the form is replaced by a
short "Submissions have closed" message.

**By hand:** in `src/data/editions/2027.yaml`:

```yaml
abstracts:
  open: true
  status: Open
  notice: The call for abstracts is open.
  notice_detail: Submit by June 1, 2027. Decisions will be sent by July 1.
  word_limit: 300
  dates:
    - label: Call opens
      date: March 1, 2027
    - label: Deadline
      date: June 1, 2027
    - label: Decisions
      date: July 1, 2027
  topics: []
```

- `open: true` turns the form on. With `open: false` it is a preview that sends nothing.
- `word_limit` is shown as a hint above the abstract box. Use `""` to hide it.
- `topics: []` uses the topic areas from `site.yaml`. To use different
  topics for one year, list them:
  ```yaml
  topics:
    - AI for space operations
    - Space biology
  ```

To close the call, set `open: false` again and change `status` and `notice`
(for example "Closed" and "The call for abstracts is closed.").

Also consider pointing the announcement bar to `/2027/call-for-abstracts/`.

## 6. Open registration

Tickets are sold with Ticket Tailor (box office "Astra Workshop"). Once its
key is saved in the script (see "Ticket Tailor" in
`google-apps-script/README.md`), the Sheet does the rest:

1. In Ticket Tailor, check the event's dates, passes and prices, then
   **Publish** the event.
2. In the Sheet's **Website** tab set **Registration status** to **Open**
   (leave the prices and **Checkout link** empty), then tick **Publish event
   details**. The Registration page shows the passes and prices from Ticket
   Tailor, with its checkout on the page itself, in about two minutes.
3. Point the announcement bar to `/2027/registration/` (section 3).

Every ticket bought there shows up in the Sheet's **Tickets** tab within a few
minutes, and speakers and presenters with a ticket are ticked **Registered**.
Set **Closed** and publish again to take the checkout away.

Without the key, take the checkout link from Ticket Tailor's embed code
(**Promote > Website embed code**, pick the event under **Event or store**,
**Update widget**, then copy the address in `data-url`, which starts
`https://www.tickettailor.com/checkout/`) into **Checkout link** and fill in
the prices: the checkout still appears on the page. Any other address, like
the event page, shows a **Register now** button instead.

**By hand:** in `src/data/editions/2027.yaml`, fill in each pass's `price`
(in quotes, like `"$25"` or `"Free"`; empty shows "To be announced"), update
`status`, `notice`, `notice_detail` and `rates_note`, and add the Ticket
Tailor checkout link (as above) as `checkout_link:` under `registration:`. Once the Sheet
has published event details, the Sheet decides instead.

Once the checkout is in, the first question at the bottom of the page changes
from "When will registration open?" to "How do I register?" by itself. The
questions are in `src/pages/[year]/registration.astro` if they need new wording.

## 7. Sponsorship packet

The Sponsorship page has no levels or prices: sponsors tick what they would
like to do and write a message, and it lands in the Sponsors tab of the year's
Google Sheet (see "Sponsors" in `google-apps-script/README.md`). To change the
choices, edit `WAYS` near the top of `src/pages/sponsorship.astro`. If you make
a sponsorship packet later, its link can go in the Sheet's Website tab, or here:

1. Upload the PDF to `public/files/` (create the folder by typing
   `public/files/` before the file name when you upload).
2. In `src/data/editions/2027.yaml`:
   ```yaml
   sponsorship:
     status: Open to sponsors
     headline: Help make ASTRA 2027 possible.
     packet: /files/astra-2027-sponsorship.pdf
   ```
   A "Sponsorship Packet" button then appears on the Sponsorship page.

## 8. Workshop email, organizers, hosts and topics

All in `src/data/site.yaml`.

- **Workshop email:** `email:` (info@astraworkshop.org) is the one contact
  address on the site: the Contact and Sponsorship pages, the footer, the
  registration questions and the speaker portal all show it, and the forms
  fall back to it. Change it in this one place.
- **Organizers:** each has a `name` and `role`. These are optional:
  - `title`: the line under the name ("Assistant Professor of Aerospace
    Engineering · Director, XDLab").
  - `photo`: the file name of a portrait in `src/assets/people/`
    (for example `di-wu.jpg`). A tall crop around 540 × 600 pixels works
    best; the site resizes and compresses it. Without a photo, the initials
    are shown.
  - `linkedin`: the full LinkedIn address.
  - `bio`: one or more paragraphs, each starting with `- >-`. The first
    paragraph is always shown; the rest open with "Read full bio".
- **Hosting labs:** `full_name`, `lead` ("Led by Dr. Di Wu"), `description`,
  `website`, `linkedin`, and `logo`, the file name of a logo in
  `src/assets/labs/`. Empty ones are left off the page. `hosts_intro` is the
  paragraph above the two labs.
- **Why ASTRA:** `why:` holds the paragraphs under "Why ASTRA" on the About
  page.
- **Workshop themes:** `theme_areas:` holds the four theme cards on the About
  page, each with a `name` and a list of `items`.
- **Topic areas:** `topics:` is one per line. Used on the Call for Abstracts
  page.
- **YouTube:** `youtube:` holds the ASTRA channel address
  (https://www.youtube.com/@AstraWorkshop). It shows as a YouTube link in the
  header and on the Contact page.

## 9. Photos, headshots, recordings and sponsor logos

**Event photos and recordings from the Sheet** (the easy way, from 2027 on):
put the YouTube links in the Sheet's **Recordings** tab and the best photos
(up to 40) in the Drive folder `05 Conference Photos/Website picks`, then tick
**Publish recordings and photos**. The past workshop page gets a **Photos**
tab and the recordings, and the Home page shows the first three photos. Name
the photos `01 ...`, `02 ...` to set their order, and give each a Drive
description (right-click > File information > Details) to describe it for
screen readers. **Archive this year** does this too.

**Event photos by hand** (Home page, "Most Recent Workshop"):

1. Upload the images to `public/images/2026/`. Use JPG or WebP, around 1600
   pixels wide, with simple file names (`opening-remarks.jpg`, no spaces).
2. In `src/data/editions/2026.yaml`, replace `photos: []` with:
   ```yaml
   photos:
     - file: /images/2026/opening-remarks.jpg
       alt: Attendees during the opening remarks
     - file: /images/2026/panel-1.jpg
       alt: Panelists discussing AI for space operations
   ```
   The `alt` text describes the photo for people using screen readers.
   The Home page shows the first three photos.

**Speaker headshots:** upload square images to `public/images/2026/speakers/`
and add `photo:` to the speaker:

```yaml
  - { name: Melissa Patton, org: Space Grove Ventures, talk: "Keynote: Developing the future of space", photo: /images/2026/speakers/melissa-patton.jpg }
```

**Recordings:** upload the video to YouTube, then add it under `recordings:`.
The id is the part of the video address after `watch?v=`
(for `https://www.youtube.com/watch?v=abc123XYZ`, the id is `abc123XYZ`):

```yaml
recordings:
  - title: "Day 1 · Thursday, October 8, 2026"
    youtube: abc123XYZ
    day: 1
  - title: "Keynote: Developing the future of space"
    youtube: def456UVW
```

`day:` is optional. Give it to a recording of a whole day, and that day of the
program gets a "Watch the Day 1 recording" link. A title that starts with
"Day 1" counts too, so recordings added through the Sheet's Recordings tab get
the link when their title starts that way. Home links to the recordings once a
past workshop has any.

**News articles** (shown on the year's archive page, and the newest one on the
Home page):

```yaml
news:
  - title: ASTRA Workshop Takes Eagles Through the Many Worlds of the Space Industry
    source: Embry-Riddle News
    date: October 23, 2026
    url: https://erau.edu/about/news-and-stories/news/...
    summary: One sentence about the article.
```

**Sponsors and partners:** each group has a heading and a list of names. Add,
rename or remove groups as needed; they are shown in this order. Give a name a
`website` and its whole tile links there.

```yaml
sponsors:
  - group: Sponsors
    names:
      - { name: Star Catcher, website: "https://www.star-catcher.com/" }
  - group: Refreshment Sponsors
    names:
      - Copper Moon Coffee
  - group: Partners
    names:
      - BRPH
```

**Sponsor logos:** upload the logo (PNG or SVG with a transparent background
works best) to `public/images/sponsors/`, then change the sponsor's line from
just a name to:

```yaml
      - name: Star Catcher
        website: https://www.starcatcher.com/
        logo: /images/sponsors/star-catcher.png
```

## 10. Start a new workshop year

After ASTRA 2027 takes place, the 2027 pages move to the archive and 2028
becomes the next workshop. Exactly one year can be `status: upcoming` at a
time.

**The quick way: the Sheet's Archive box.** In the 2027 Google Sheet, tick
**Archive this year** on the Start here tab, then tick it again within 10
minutes to confirm. That changes `2027.yaml` to `status: past`, makes
`2028.yaml` from `src/data/templates/next-year.yaml`, points the
announcement bar at ASTRA 2028, and makes the 2028 Drive folder and Sheet.
[google-apps-script/README.md](google-apps-script/README.md#archive-this-year)
has the details. To change how every new year's file starts, edit the
template.

**Then add the archive parts by hand.** In `2027.yaml`, the easiest way is
to copy these sections from `2026.yaml` and edit them: `theme_line`,
`location`, `hosted_by`, `stats`, `card_title`, `card_text`, `recap`, `news`,
`recordings_note` and `sponsors`. Photos and recordings come from the Sheet
(section 9), so skip `photos` and `recordings`. If the 2027 program
was published from the Sheet, the archive already shows it with the speakers'
photos and the posters, so skip `program`, `speakers` and `panels`;
otherwise copy those too (`program` with `timezone` and `days`, and `panels`
each with its `panelists` as "Name, Organization" and a `moderator`). The
abstracts, registration and sponsorship sections can stay; they are ignored
for past years. Fill in 2028's dates and venue in `2028.yaml` as they are
confirmed (sections 4 to 6).

Everything else updates by itself: the menus, the Home page, the About
timeline, the Past Workshops page and the Sponsorship page's past sponsors.
The 2027 pages move from `/2027/` to `/past-workshops/2027/`.

**Without the Sheet**, do the same by hand:

1. **Create the 2028 file.** Copy `src/data/templates/next-year.yaml` to
   `src/data/editions/2028.yaml`, delete the lines that start with `#!`, and
   replace every `{{year}}` with `2028`.
2. **Archive 2027.** In `2027.yaml`, change `status: upcoming` to
   `status: past`, then add the archive parts as above.
3. **Update the announcement bar** in `site.yaml` (`bold: ASTRA 2028`,
   `link: /2028/`).

If you commit these steps one at a time, the build in between will fail
because two years (or none) are "upcoming". That's fine: the live site keeps
its last good version until the last step is committed.

## 11. Connect the forms and the speaker portal to Google

The Contact, Sponsorship and Abstracts forms, and the private speaker portal
(`/portal/`), work through one script on the ASTRA Workshop Google account. It
saves entries in that year's Google Sheet, sends the acceptance emails, files
speakers' uploads in Drive and tracks who is complete.
[google-apps-script/README.md](google-apps-script/README.md) explains how it
works and how it is set up. At the end you paste one web address into
`src/data/site.yaml`:

```yaml
forms:
  endpoint: https://script.google.com/macros/s/.../exec
```

While `endpoint` is empty, a completed form opens the visitor's email app,
with the message filled in and addressed to the organizers, and the portal
says it is not open yet.

Day-to-day work (accepting abstracts, inviting speakers and panelists, checking
who is missing what) happens in the Sheet; its Start here tab walks through it.
To invite someone, type their name and email in a new row of Participants, pick
the Role and tick **Invite**; they answer Yes or No on their own page. See
[Inviting someone](google-apps-script/README.md#inviting-someone).

The program is made in the Sheet too: fill in its **Program** tab and tick
**Publish working program** (marked as still changing) or **Publish final
program**. That creates the next workshop's Program page (`/2027/program/`)
with the schedule, speakers, panels and posters, and adds it to the menus. It
needs a GitHub key saved in the script once; see
[Publishing the program](google-apps-script/README.md#publishing-the-program).

## 12. Use a custom domain

The site is served at **astraworkshop.org**. The domain's DNS records point to
GitHub Pages, and the domain is saved in **Settings > Pages > Custom domain**.

- **To move to a different domain:** add its DNS records at the registrar (see
  GitHub's "Managing a custom domain for your GitHub Pages site" guide), enter
  it in **Settings > Pages > Custom domain**, then go to **Actions > Deploy
  website > Run workflow** so the site's links use the new address. Update
  `public/CNAME` to match.
- **Keep Enforce HTTPS ticked** in **Settings > Pages**.
- **Renew the domain every year** at the registrar. If it lapses, the site
  goes offline and someone else could buy the name.

## 13. If something goes wrong

- **The change isn't showing.** Wait two minutes and reload the page (on a
  phone, close and reopen the tab). Check the **Actions** tab: a yellow dot
  means it is still building.
- **A red X in the Actions tab.** Click it, then click **build** and open the
  **Build the website** step. A message starting with `Problem in` names the
  file and what is wrong, for example a missing quote or a wrong indent.
  Fix the file and commit again. The live site keeps showing the last version
  that built correctly, so visitors never see a broken page.
- **Undo a change.** Open the file, click **History**, find the version before
  the change, and copy its text back into the file.
