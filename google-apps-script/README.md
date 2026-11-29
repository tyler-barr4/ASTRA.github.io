# Saving Form Entries to a Google Sheet

The website's Contact, Sponsorship and Abstracts forms can save every entry as
a row in a Google Sheet. A small script attached to the sheet
([Code.gs](Code.gs)) receives each entry from the website. Each form gets its
own tab, with the time it arrived and the page it was sent from.

Until this is set up, a completed form opens the visitor's email app with the
message filled in and addressed to the organizers.

Setup takes about ten minutes and is done once.

## 1. Create the sheet

1. Sign in to the Google account that should own the entries. A shared
   organizer account is best, so the sheet doesn't depend on one person.
2. Create a new Google Sheet and name it, for example, "ASTRA Workshop Form Entries".

## 2. Add the script

1. In the sheet, open **Extensions > Apps Script**.
2. Delete the code in the editor and paste in everything from [Code.gs](Code.gs).
3. Optional: to get an email for each new entry, put the addresses in the
   `NOTIFY` line near the top:
   ```js
   const NOTIFY = ['adamsk31@my.erau.edu', 'barrt@my.erau.edu'];
   ```
4. Click the save icon.

## 3. Publish it as a web app

1. Click **Deploy > New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Fill in:
   - **Description:** ASTRA website forms
   - **Execute as:** Me
   - **Who has access:** Anyone
4. Click **Deploy**.
5. Google asks you to authorize the script. Choose your account. If you see
   "Google hasn't verified this app", click **Advanced**, then
   **Go to (the project name)**, then **Allow**. This screen appears for any
   script you write yourself; the script only works with this one sheet (and
   sends the optional email alerts).
6. Copy the **Web app URL**. It ends in `/exec`.

"Anyone" means anyone can send an entry to the script, which is what lets the
website's visitors submit forms. It does not give anyone access to the sheet.

## 4. Connect the website

1. Open the URL from step 3 in a browser. It should say
   "The ASTRA Workshop form inbox is running."
2. In the website repository, edit `src/data/site.yaml` and paste the URL:
   ```yaml
   forms:
     endpoint: https://script.google.com/macros/s/AKfy.../exec
   ```
3. Commit the change. After a minute or two, send a test message from the
   website's Contact page and check that a "Contact" tab appears in the sheet
   with your message.

## Changing the script later

After editing the code, publish the change without changing the web address:
**Deploy > Manage deployments**, click the pencil icon, set **Version** to
**New version**, and click **Deploy**.

Choosing **New deployment** instead creates a new web address, which would
then need to go into `site.yaml` again.

## Good to know

- The sheet contains names and email addresses. Share it only with the
  organizers.
- Columns are added by themselves when a form gains a new field. The script
  matches each field to its column by the header names in row 1, so you can
  reorder columns, but don't rename those header cells.
- The site cannot read the script's reply (Google doesn't allow that between
  websites), so it shows "sent" once the entry has left the visitor's browser.
  If entries ever stop arriving, check **Executions** in the Apps Script editor
  for errors.
- Entries with the hidden spam-check field filled in are dropped, and text
  starting with `=` is saved as plain text, never as a formula.
