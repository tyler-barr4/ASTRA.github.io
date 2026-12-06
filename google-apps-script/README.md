# ASTRA Workshop System (Google Apps Script)

One script, owned by the ASTRA Workshop Google account, runs the whole speaker
workflow behind the website:

1. **Abstracts** sent from the Call for Abstracts page become rows in that
   year's Sheet (Participants tab). The author gets a "we received it" email
   with a reference like `A-2027-001`, and the organizers get an alert.
2. **Decisions**: an organizer checks the Role (Talk, Poster, Panelist or
   Keynote) and ticks **Accept** or **Not accepted**. The email goes out about
   10 minutes later, so a tick can be undone. Invited panelists and keynotes
   are added by typing their name and email in a new row.
3. **Speaker portal**: accepted people get a private link,
   `https://astraworkshop.org/portal/#<code>`. They add a headshot (cropped to
   a square), a bio, and slides or a poster as their role needs. Every file is
   renamed with the person's name, like `Jane Smith - Slides.pdf`, and saved in
   `02 Speakers/<Talks|Posters|Panelists|Keynotes>/Jane Smith/`. Fixing a name
   in the Sheet renames the folder and files too. A second person with the same
   name gets their reference added, like `Jane Smith (A-2027-014)`.
4. **Registration**: paste the checkout export into the Registrations tab.
   Anyone whose email appears there is marked Registered.
5. **Complete**: once someone has everything in, their Status turns green,
   the portal shows "You're all set" and they get an "All set" email.
6. **Program**: the organizers build the schedule in the **Program** tab and
   tick **Publish working program** on the Start here tab, then **Publish
   final program** once it is settled. The website's Program page
   (`/2027/program/`) then shows the schedule, the speakers with their photo,
   talk and bio, the panels and every accepted poster. See
   [Publishing the program](#publishing-the-program) below.
7. **Archive**: after the workshop, **Archive this year** moves it to Past
   Workshops on the website and starts the next year with a new Drive folder
   and a blank Sheet. See [Archive this year](#archive-this-year).

Contact and sponsorship messages from the website land in their own tabs of the
same Sheet.

The Sheet's **Start here** tab explains the day-to-day steps. Email wording is
in the **Emails** tab and options (deadline, who must register, bio length,
alert addresses) in **Settings**. No code changes are needed for those.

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
    05 Conference Photos/
    06 Conference Recordings/
```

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
on), **Title**, **Speakers**, **Moderator** and **Room**.

- Type speakers' names in **Speakers**, separated by commas. A name that
  matches an accepted participant picks up their affiliation, and they get a
  speaker card with their photo and bio. Leave **Title** empty for a single
  speaker's talk to use the title they submitted.
- Photos and bios appear only for people who ticked "Show my photo and bio"
  in the portal. Their name and talk are shown either way.
- The gray **Check** column says what each row will show, for example
  "no bio yet from Jane Smith" or "Sam Rivers is not an accepted participant,
  so is shown as typed".
- Posters are listed from the Participants tab (every accepted Poster), so
  they need no rows.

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

Things to add by hand afterwards, in `src/data/editions/2027.yaml`: the recap,
stats, photos, recordings and anything else listed in
[HOW-TO-UPDATE.md, section 10](../HOW-TO-UPDATE.md#10-start-a-new-workshop-year).

## Limits worth knowing

- A free Google account sends about 100 emails a day. Emails that could not go
  out are retried every few minutes, and the Missing column says why.
- Uploads are capped at 100 MB per file (15 MB for photos).
