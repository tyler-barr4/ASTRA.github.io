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

## Limits worth knowing

- A free Google account sends about 100 emails a day. Emails that could not go
  out are retried every few minutes, and the Missing column says why.
- Uploads are capped at 100 MB per file (15 MB for photos).
