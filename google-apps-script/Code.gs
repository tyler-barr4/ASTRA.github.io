/**
 * ASTRA Workshop website: form inbox
 *
 * Saves each entry from the website's Contact, Sponsorship and Abstracts forms
 * as a new row in this Google Sheet. Each form gets its own tab (named after
 * the form), and a new field on the website gets a new column by itself.
 *
 * Setup steps: google-apps-script/README.md in the website repository.
 */

// Optional email alert for each new entry. Add addresses to turn it on, like
// ['adamsk31@my.erau.edu', 'barrt@my.erau.edu']. Leave the list empty to turn it off.
const NOTIFY = [];

// The forms this inbox accepts. Anything else is ignored.
const FORMS = ['Contact', 'Sponsorship', 'Abstracts'];

// Longest text kept for one field (a Google Sheets cell holds up to 50,000 characters)
const MAX_LENGTH = 20000;

function doPost(e) {
  const params = (e && e.parameters) || {};
  const value = (name) => (params[name] || []).join(', ').trim();

  // Spam check: people never see the "website" field, so only bots fill it in
  if (value('website')) return reply({ ok: true });

  const form = value('form');
  if (FORMS.indexOf(form) === -1) return reply({ ok: false, error: 'Unknown form' });

  const fields = Object.keys(params).filter((name) => ['form', 'website', 'page'].indexOf(name) === -1);

  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const sheet = tabFor(form);
    const headers = headersFor(sheet, fields);
    const row = headers.map((header) => {
      if (header === 'Received') return new Date();
      return safe(value(header));
    });
    sheet.appendRow(row);
  } finally {
    lock.releaseLock();
  }

  if (NOTIFY.length > 0) notify(form, fields, value);
  return reply({ ok: true });
}

// Opening the web address in a browser shows this, which confirms the script is running
function doGet() {
  return ContentService.createTextOutput('The ASTRA Workshop form inbox is running.');
}

// The tab for one form, created with a header row the first time
function tabFor(form) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = book.getSheetByName(form);
  if (!sheet) {
    sheet = book.insertSheet(form);
    sheet.appendRow(['Received', 'page']);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, 2).setFontWeight('bold');
  }
  return sheet;
}

// The header row, with a new column added for any field the sheet has not seen yet
function headersFor(sheet, fields) {
  const width = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(String).filter(Boolean);
  const missing = fields.filter((name) => headers.indexOf(name) === -1);
  if (missing.length > 0) {
    // New columns go before "page", which stays last
    const pageIndex = headers.indexOf('page');
    const updated = pageIndex === -1
      ? headers.concat(missing)
      : headers.slice(0, pageIndex).concat(missing, headers.slice(pageIndex));
    if (pageIndex !== -1) {
      sheet.insertColumnsBefore(pageIndex + 1, missing.length);
    }
    sheet.getRange(1, 1, 1, updated.length).setValues([updated]).setFontWeight('bold');
    return updated;
  }
  return headers;
}

// Keeps text as text: a value starting with = + - or @ would otherwise be read as a formula
function safe(text) {
  const trimmed = String(text).slice(0, MAX_LENGTH);
  return /^[=+\-@]/.test(trimmed) ? "'" + trimmed : trimmed;
}

function notify(form, fields, value) {
  const lines = fields
    .filter((name) => value(name))
    .map((name) => name + ': ' + value(name));
  const who = value('name') || value('organization') || 'the website';
  const message = {
    to: NOTIFY.join(','),
    subject: 'New ' + form + ' form from ' + who,
    body: lines.join('\n\n') + '\n\nSaved in: ' + SpreadsheetApp.getActiveSpreadsheet().getUrl(),
  };
  if (value('email')) message.replyTo = value('email');
  try {
    MailApp.sendEmail(message);
  } catch (error) {
    // The entry is already saved in the sheet, so a failed alert is only logged
    console.error('Email alert not sent: ' + error);
  }
}

function reply(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}
