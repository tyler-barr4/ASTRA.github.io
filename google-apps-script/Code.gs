/**
 * ASTRA Workshop: abstracts, acceptances and the speaker portal
 *
 * One script, owned by the ASTRA Workshop Google account, runs everything:
 *   · Abstracts sent from the website become rows in that year's Sheet
 *     (Participants tab), and the author gets a "we received it" email.
 *   · Organizers pick a Role and tick Accept (or Not accepted). The email goes
 *     out after a short wait, so a tick can still be undone.
 *   · Accepted people get a private portal link (astraworkshop.org/portal/).
 *     What they upload is renamed and filed in that year's Drive folder:
 *     02 Speakers / Talks | Posters | Panelists | Keynotes / <Full Name>.
 *   · A pasted registration export marks people as Registered. Once someone
 *     has everything in, their Status turns Complete and they get an
 *     "All set" email.
 *   · Contact and sponsorship messages from the website land in their own tabs.
 *
 * Setup and updating: google-apps-script/README.md in the website repository.
 */

// ---------------------------------------------------------------------------
//  Fixed settings (everything organizers may want to change is in the
//  Settings and Emails tabs of the yearly Sheet instead)
// ---------------------------------------------------------------------------

const SITE = 'https://astraworkshop.org';
const SERIES_FOLDER = 'ASTRA Workshop';
const FIRST_YEAR = 2027;
const MAX_TEXT = 20000; // longest text kept for one field
const CHUNK_BYTES = 4 * 1024 * 1024; // upload piece size (a multiple of 256 KB)
const CHECK_EVERY_MINUTES = 5;

const TAB = {
  start: 'Start here',
  people: 'Participants',
  registrations: 'Registrations',
  emails: 'Emails',
  settings: 'Settings',
  program: 'Program',
};

// Where the program and "Archive this year" change the website. The key is a GitHub token saved by an
// organizer in Project Settings > Script properties as GITHUB_TOKEN, never in the Sheet.
const GITHUB_REPO = 'tyler-barr4/ASTRA.github.io';
const GITHUB_BRANCH = 'main';
const NEEDS_KEY = 'Needs the GitHub key first: see "The GitHub key" in google-apps-script/README.md in the website repository.';
// Name on the website changes it makes (the repository owner's GitHub identity)
const GITHUB_AUTHOR = { name: 'Tyler Barr', email: '235971253+tyler-barr4@users.noreply.github.com' };

// Folders made for each workshop year, in this order
const YEAR_FOLDERS = [
  '01 Attendees',
  '02 Speakers',
  '02 Speakers/Talks',
  '02 Speakers/Posters',
  '02 Speakers/Panelists',
  '02 Speakers/Keynotes',
  '03 Sponsors',
  '04 Program',
  '05 Conference Photos',
  '06 Conference Recordings',
];

// What each role is asked for. "optional" items show in the portal but are not required.
const ROLES = {
  Talk: { folder: 'Talks', part: 'give a talk', needs: ['headshot', 'bio', 'slides'], optional: [], register: 'Talk speakers must register' },
  Poster: { folder: 'Posters', part: 'present a poster', needs: ['headshot', 'bio', 'poster'], optional: [], register: 'Poster presenters must register' },
  Panelist: { folder: 'Panelists', part: 'join a panel', needs: ['headshot', 'bio'], optional: [], register: 'Panelists must register' },
  Keynote: { folder: 'Keynotes', part: 'give a keynote', needs: ['headshot', 'bio'], optional: ['slides'], register: 'Keynote speakers must register' },
};

const ITEMS = {
  headshot: { label: 'Headshot', todo: 'A headshot (any clear photo of you works; it is cropped to a square)', file: 'Headshot', types: ['jpg'], maxMb: 15 },
  bio: { label: 'Bio', todo: 'A short bio' },
  slides: { label: 'Slides', todo: 'Your slides', file: 'Slides', types: ['pdf', 'ppt', 'pptx', 'key', 'odp'], maxMb: 100 },
  poster: { label: 'Poster', todo: 'Your poster as a PDF', file: 'Poster', types: ['pdf'], maxMb: 100 },
};

const MIME = {
  jpg: 'image/jpeg',
  pdf: 'application/pdf',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  key: 'application/x-iwork-keynote-sffkey',
  odp: 'application/vnd.oasis.opendocument.presentation',
};

// Participants columns: [key, header, group, width, note]
// Columns are found by their header, so organizers may move them or add their own.
const COLUMNS = [
  ['id', 'ID', 'sub', 100, 'Set automatically. A = sent an abstract, I = added by the organizers.'],
  ['submitted', 'Submitted', 'sub', 105, ''],
  ['name', 'Name', 'sub', 170, 'To add an invited panelist or keynote, type their name and email in a new row.'],
  ['email', 'Email', 'sub', 210, ''],
  ['affiliation', 'Affiliation', 'sub', 180, ''],
  ['stage', 'Career stage', 'sub', 120, ''],
  ['format', 'Asked for', 'sub', 90, 'What they chose on the abstract form.'],
  ['topic', 'Topic', 'sub', 170, ''],
  ['title', 'Title', 'sub', 240, ''],
  ['abstract', 'Abstract', 'sub', 300, ''],
  ['coauthors', 'Co-authors', 'sub', 200, ''],
  ['role', 'Role', 'decide', 105, 'Talk, Poster, Panelist or Keynote. Starts as what they asked for; change it if needed.'],
  ['accept', 'Accept', 'decide', 75, 'Tick to accept. The email goes out about 10 minutes later. Untick before then to cancel.'],
  ['reject', 'Not accepted', 'decide', 100, 'Tick to decline. The email goes out about 10 minutes later. Untick before then to cancel.'],
  ['notes', 'Notes', 'decide', 220, 'For organizers only. Never emailed.'],
  ['status', 'Status', 'progress', 110, 'Submitted, Accepted, Complete or Not accepted. Set automatically.'],
  ['missing', 'Missing', 'progress', 250, 'What is still needed, or when a decision email will go out. Set automatically.'],
  ['registered', 'Registered', 'progress', 95, 'Ticked automatically when their email appears in the Registrations tab. You can also tick it yourself.'],
  ['headshot', 'Headshot', 'progress', 200, ''],
  ['bio', 'Bio', 'progress', 280, 'Their bio from the portal. You can edit it here.'],
  ['slides', 'Slides', 'progress', 200, ''],
  ['poster', 'Poster', 'progress', 200, ''],
  ['website', 'On website', 'progress', 95, 'Yes if they agreed to show their photo and bio on the website.'],
  ['portal', 'Portal link', 'progress', 200, 'Their private link. Only share it with them.'],
  ['folder', 'Folder', 'progress', 200, ''],
  ['token', 'Token', 'system', 120, 'Used by the script. Do not edit.'],
  ['tickedAt', 'Ticked at', 'system', 140, 'Used by the script. Do not edit.'],
  ['decision', 'Decision', 'system', 100, 'Used by the script. Do not edit.'],
  ['decidedAt', 'Decision emailed', 'system', 140, 'Used by the script. Do not edit.'],
  ['allSetAt', 'All set emailed', 'system', 140, 'Used by the script. Do not edit.'],
  ['remindedAt', 'Last reminder', 'system', 140, 'Used by the script. Do not edit.'],
  ['folderId', 'Folder ID', 'system', 140, 'Used by the script. Do not edit.'],
  ['filedRole', 'Filed as', 'system', 100, 'Used by the script. Do not edit.'],
];

const GROUP_COLORS = { sub: '#E8ECF4', decide: '#FDF0D5', progress: '#DDF3FD', system: '#EEEEEE' };

// [label, default, what it does]. The value column of the Settings tab is read by these labels.
function defaultSettings_(year) {
  return [
    ['Year', year, 'The workshop year this Sheet is for.'],
    ['Emails come from', 'ASTRA Workshop', 'The sender name people see.'],
    ['Replies go to', 'info@astraworkshop.org', 'Where replies to the emails go.'],
    ['Send alerts to', 'info@astraworkshop.org', 'Email addresses that get an alert for each new abstract, contact message and sponsorship inquiry, separated by commas. Leave empty for no alerts.'],
    ['Upload deadline', '', 'Shown in the portal and in the emails, like "September 15, 2027". Leave empty until it is set.'],
    ['Registration page', SITE + '/' + year + '/registration/', 'Where the portal sends people to register.'],
    ['Talk speakers must register', true, 'Tick if talk speakers need a registration to be Complete.'],
    ['Poster presenters must register', true, 'Tick if poster presenters need a registration to be Complete.'],
    ['Panelists must register', false, 'Tick if panelists need a registration to be Complete.'],
    ['Keynote speakers must register', false, 'Tick if keynote speakers need a registration to be Complete.'],
    ['Bio word limit', 200, 'Longest bio the portal accepts, in words.'],
    ['Minutes before decision emails send', 10, 'How long a ticked Accept or Not accepted waits before the email goes out.'],
    ['Program time zone', 'All times Eastern', 'Shown above the program on the website.'],
  ];
}

// [name, subject, message, when it sends]. Words in {curly brackets} are filled in for each person.
const DEFAULT_EMAILS = [
  ['Submission received',
    'We received your abstract for ASTRA {year}',
    'Hi {first name},\n\nThank you for submitting your abstract to ASTRA {year}. We received:\n\n{title}\nReference: {id}\n\nThe organizers will review it and email you about the decision. If you need to change anything, reply to this email and include your reference.\n\nThe ASTRA Workshop organizers\n{website}',
    'Right after someone sends an abstract from the website.'],
  ['Accepted',
    'Your abstract was accepted to ASTRA {year}',
    'Hi {first name},\n\nCongratulations! Your abstract "{title}" has been accepted, and we would like you to {part} at ASTRA {year}.\n\nPlease add the following through your personal portal {deadline}:\n\n{to do}\n\nYour portal:\n{portal link}\n\nThe link is personal, so please keep it to yourself. You can come back to it at any time to see what is left or to replace a file.\n\nWe look forward to seeing you at ASTRA {year}.\n\nThe ASTRA Workshop organizers\n{website}',
    'When an abstract is accepted.'],
  ['Invited',
    'Welcome to ASTRA {year}',
    'Hi {first name},\n\nThank you for agreeing to {part} at ASTRA {year}. To get you into the program, please add the following through your personal portal {deadline}:\n\n{to do}\n\nYour portal:\n{portal link}\n\nThe link is personal, so please keep it to yourself. You can come back to it at any time to see what is left or to replace a file.\n\nWe look forward to seeing you at ASTRA {year}.\n\nThe ASTRA Workshop organizers\n{website}',
    'When someone added by the organizers (no abstract) is accepted.'],
  ['Not accepted',
    'Your abstract for ASTRA {year}',
    'Hi {first name},\n\nThank you for submitting "{title}" to ASTRA {year}. After reviewing all submissions, we are sorry that we are not able to include it in this year\'s program.\n\nWe hope you will still join us at the workshop, and we would be glad to see your work in a future year.\n\nThe ASTRA Workshop organizers\n{website}',
    'When Not accepted is ticked.'],
  ['Reminder',
    'A few things left for ASTRA {year}',
    'Hi {first name},\n\nThis is a friendly reminder that we still need the following from you for ASTRA {year}, {deadline}:\n\n{to do}\n\nYour portal:\n{portal link}\n\nThank you!\n\nThe ASTRA Workshop organizers\n{website}',
    'When an organizer ticks "Send reminders now" on the Start here tab.'],
  ['All set',
    'You are all set for ASTRA {year}',
    'Hi {first name},\n\nThank you! We have everything we need from you for ASTRA {year}.\n\nYou can still open your portal to check or replace your files:\n{portal link}\n\nSee you at the workshop.\n\nThe ASTRA Workshop organizers\n{website}',
    'Once someone has everything in.'],
];

// ---------------------------------------------------------------------------
//  Web app: the website talks to these
// ---------------------------------------------------------------------------

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    if (p.action === 'portal') return json_(portalView_(p.t));
    return json_({ ok: true, message: 'The ASTRA Workshop system is running.' });
  } catch (error) {
    return json_(errorReply_(error));
  }
}

function doPost(e) {
  try {
    const p = (e && e.parameter) || {};
    if (p.form) return json_(receiveForm_(p));
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'bio') return json_(saveBio_(body));
    if (body.action === 'start') return json_(startUpload_(body));
    if (body.action === 'chunk') return json_(uploadChunk_(body));
    return json_({ ok: false, error: 'Unknown request.' });
  } catch (error) {
    return json_(errorReply_(error));
  }
}

function json_(data) {
  return ContentService.createTextOutput(JSON.stringify(data)).setMimeType(ContentService.MimeType.JSON);
}

// A message meant for the person on the other end
function UserError_(message) {
  const error = new Error(message);
  error.forPerson = true;
  return error;
}

function errorReply_(error) {
  if (!error.forPerson) console.error(error && error.stack ? error.stack : error);
  return { ok: false, error: error.forPerson ? error.message : 'Something went wrong on our side. Please try again in a minute.' };
}

function withLock_(work) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    return work();
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------------------
//  Small helpers (no Google services, so they can be tested anywhere)
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_ANYWHERE = /[^\s@<>"',;:()[\]]+@[^\s@<>"',;:()[\]]+\.[A-Za-z]{2,}/g;

function clean_(value, max) {
  return String(value == null ? '' : value).replace(/\r\n?/g, '\n').trim().slice(0, max || MAX_TEXT);
}

function has_(value) {
  return String(value == null ? '' : value).trim() !== '';
}

// Keeps text as text: a value starting with = + - or @ would otherwise be read as a formula
function safe_(text) {
  const value = String(text == null ? '' : text);
  return /^[=+\-@]/.test(value) ? "'" + value : value;
}

function normEmail_(email) {
  return String(email == null ? '' : email).trim().toLowerCase();
}

function firstName_(name) {
  return clean_(name).split(/\s+/)[0] || 'there';
}

// The person's name as typed in the Sheet, made safe for Drive and downloads: "Jane Smith"
function personName_(row) {
  const name = clean_(row.name)
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ').trim().slice(0, 80).trim();
  return name || 'Speaker ' + row.id;
}

// What a person's folder was last filed as, so a new role or a corrected name is noticed
// without asking Drive on every check
function filedKey_(row) {
  return row.role + ' | ' + personName_(row);
}

function extension_(fileName) {
  const match = /\.([A-Za-z0-9]+)$/.exec(String(fileName || ''));
  return match ? match[1].toLowerCase().replace('jpeg', 'jpg') : '';
}

function wordCount_(text) {
  return clean_(text).split(/\s+/).filter(Boolean).length;
}

function isTrue_(value) {
  return value === true || String(value).toUpperCase() === 'TRUE';
}

// What a role needs, given the Settings
function requirements_(role, setting) {
  const info = ROLES[role];
  if (!info) return { needs: [], optional: [], register: false, known: false };
  return { needs: info.needs.slice(), optional: info.optional.slice(), register: isTrue_(setting(info.register)), known: true };
}

// Keys of what is still missing for an accepted person ('role' and 'registration' included)
function missingKeys_(row, setting) {
  const req = requirements_(row.role, setting);
  if (!req.known) return ['role'];
  const missing = req.needs.filter((key) => !has_(row[key]));
  if (req.register && !isTrue_(row.registered)) missing.push('registration');
  return missing;
}

function missingLabel_(key) {
  if (key === 'role') return 'Role (pick one)';
  if (key === 'registration') return 'Registration';
  return ITEMS[key].label;
}

function statusOf_(row, setting) {
  if (row.decision === 'Not accepted') return 'Not accepted';
  if (row.decision === 'Accepted') return missingKeys_(row, setting).length ? 'Accepted' : 'Complete';
  return 'Submitted';
}

// What a row's Accept / Not accepted ticks mean right now.
// pending: the value to keep in "Ticked at" ("accept|<time>" or "reject|<time>"), so the wait
// starts when the tick (and, for Accept, the role) is first seen.
// due: 'accept' or 'reject' once the wait is over. sendAt: when it will be due. note: a problem to show.
function decisionPlan_(row, nowMs, waitMs) {
  if (row.decision) return { pending: row.tickedAt || '', due: null, sendAt: 0, note: '' };
  const accept = isTrue_(row.accept);
  const reject = isTrue_(row.reject);
  let kind = null;
  let note = '';
  if (accept && reject) note = 'Tick Accept or Not accepted, not both.';
  else if ((accept || reject) && !EMAIL_RE.test(clean_(row.email))) note = 'Add a valid email address first.';
  else if (accept && !ROLES[row.role]) note = 'Pick a Role. The acceptance email goes out ' + Math.round(waitMs / 60000) + ' minutes after.';
  else if (accept) kind = 'accept';
  else if (reject) kind = 'reject';
  if (!kind) return { pending: '', due: null, sendAt: 0, note: note };
  const parts = String(row.tickedAt || '').split('|');
  const since = parts[0] === kind && Number(parts[1]) > 0 ? Number(parts[1]) : nowMs;
  const pending = kind + '|' + since;
  if (nowMs - since >= waitMs) return { pending: pending, due: kind, sendAt: since + waitMs, note: '' };
  return { pending: pending, due: null, sendAt: since + waitMs, note: '' };
}

// The next ID like A-2027-014. Numbers are shared by A (abstract) and I (invited) rows.
function nextId_(ids, prefix, year) {
  const pattern = new RegExp('^[AI]-' + year + '-(\\d+)$');
  let top = 0;
  ids.forEach((id) => {
    const match = pattern.exec(String(id || '').trim());
    if (match) top = Math.max(top, Number(match[1]));
  });
  return prefix + '-' + year + '-' + String(top + 1).padStart(3, '0');
}

// Fills {words in curly brackets}. Unknown ones are left as they are.
function fill_(text, vars) {
  return String(text == null ? '' : text).replace(/\{([A-Za-z ]+)\}/g, (whole, key) => {
    const name = key.trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : whole;
  });
}

// A plain email as simple HTML: paragraphs, line breaks and clickable links
function emailHtml_(text) {
  const escaped = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const linked = escaped.replace(/https?:\/\/[^\s<]+/g, (url) => '<a href="' + url + '" style="color:#0A6FB0">' + url + '</a>');
  const paragraphs = linked.split(/\n{2,}/).map((part) => '<p style="margin:0 0 14px">' + part.replace(/\n/g, '<br>') + '</p>');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1B2333;max-width:600px">' + paragraphs.join('') + '</div>';
}

function portalUrl_(token) {
  return SITE + '/portal/#' + token;
}

function newToken_() {
  return (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 40);
}

// ---------------------------------------------------------------------------
//  The yearly Sheet: reading and writing
// ---------------------------------------------------------------------------

function context_() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SHEET_ID');
  if (!sheetId) throw new Error('The system is not set up yet. Run setUp in the script editor.');
  const ctx = {
    props: props,
    book: SpreadsheetApp.openById(sheetId),
    year: Number(props.getProperty('YEAR')),
    tz: Session.getScriptTimeZone(),
    now: new Date(),
    mailError: '',
    sent: 0,
  };
  ctx.setting = settingsReader_(ctx);
  return ctx;
}

function settingsReader_(ctx) {
  let values = null;
  const defaults = {};
  defaultSettings_(ctx.year).forEach((line) => { defaults[line[0]] = line[1]; });
  return (label) => {
    if (!values) {
      values = {};
      const sheet = ctx.book.getSheetByName(TAB.settings);
      if (sheet && sheet.getLastRow() > 0) {
        sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues().forEach((line) => {
          if (has_(line[0])) values[String(line[0]).trim()] = line[1];
        });
      }
    }
    return Object.prototype.hasOwnProperty.call(values, label) ? values[label] : defaults[label];
  };
}

function waitMs_(ctx) {
  const minutes = Number(ctx.setting('Minutes before decision emails send'));
  return (minutes >= 0 && minutes <= 1440 ? minutes : 10) * 60000;
}

function table_(ctx) {
  if (ctx.table) return ctx.table;
  const sheet = ctx.book.getSheetByName(TAB.people);
  const width = Math.max(sheet.getLastColumn(), 1);
  const height = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, height, width).getValues();
  const headers = values[0].map((header) => String(header).trim());
  const cols = {};
  let added = 0;
  COLUMNS.forEach((column) => {
    let index = headers.indexOf(column[1]);
    if (index === -1) {
      // A column the script needs is gone: put it back at the end
      index = width + added;
      added += 1;
      sheet.getRange(1, index + 1).setValue(column[1]).setFontWeight('bold').setBackground(GROUP_COLORS[column[2]]);
    }
    cols[column[0]] = index + 1;
  });
  const rows = values.slice(1).map((line, i) => {
    const row = { _row: i + 2 };
    Object.keys(cols).forEach((key) => {
      row[key] = cols[key] <= line.length ? line[cols[key] - 1] : '';
    });
    return row;
  });
  ctx.table = { sheet: sheet, cols: cols, rows: rows };
  return ctx.table;
}

function setCell_(ctx, row, key, value) {
  const t = table_(ctx);
  t.sheet.getRange(row._row, t.cols[key]).setValue(value);
  row[key] = value;
}

function setLink_(ctx, row, key, text, url) {
  const t = table_(ctx);
  const rich = SpreadsheetApp.newRichTextValue().setText(text).setLinkUrl(url).build();
  t.sheet.getRange(row._row, t.cols[key]).setRichTextValue(rich);
  row[key] = text;
}

function addCheckboxes_(ctx, row) {
  const t = table_(ctx);
  ['accept', 'reject', 'registered'].forEach((key) => {
    const cell = t.sheet.getRange(row._row, t.cols[key]);
    cell.insertCheckboxes();
    if (!isTrue_(row[key])) {
      cell.setValue(false);
      row[key] = false;
    }
  });
}

// Every email address that appears anywhere in the Registrations tab
function registeredEmails_(ctx) {
  if (ctx.registeredSet) return ctx.registeredSet;
  const set = {};
  const sheet = ctx.book.getSheetByName(TAB.registrations);
  if (sheet && sheet.getLastRow() > 0 && sheet.getLastColumn() > 0) {
    sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn()).getValues().forEach((line) => {
      line.forEach((value) => {
        (String(value).match(EMAIL_ANYWHERE) || []).forEach((email) => { set[normEmail_(email)] = true; });
      });
    });
  }
  ctx.registeredSet = set;
  return set;
}

function rowByToken_(ctx, token) {
  const t = clean_(token, 100);
  if (!/^[a-f0-9]{32,40}$/.test(t)) throw UserError_('This portal link is not complete. Open the link from your email again, or copy all of it.');
  const row = table_(ctx).rows.find((r) => String(r.token).trim() === t);
  if (!row || row.decision !== 'Accepted') throw UserError_('This portal link is not active. If you think this is a mistake, reply to your acceptance email.');
  return row;
}

// ---------------------------------------------------------------------------
//  Drive
// ---------------------------------------------------------------------------

function childFolder_(parent, name) {
  const found = parent.getFoldersByName(name);
  return found.hasNext() ? found.next() : parent.createFolder(name);
}

function folderPath_(root, path) {
  return path.split('/').reduce((folder, name) => childFolder_(folder, name), root);
}

function speakersFolder_(ctx) {
  if (!ctx.speakers) ctx.speakers = DriveApp.getFolderById(ctx.props.getProperty('SPEAKERS_ID'));
  return ctx.speakers;
}

// The person's own folder, made (or moved) under their role's folder
function personFolder_(ctx, row) {
  let folder = null;
  if (has_(row.folderId)) {
    try {
      folder = DriveApp.getFolderById(String(row.folderId).trim());
      if (folder.isTrashed()) folder = null;
    } catch (error) {
      folder = null;
    }
  }
  const role = ROLES[row.role];
  if (!role) {
    if (folder) return folder;
    throw new Error('No role for ' + row.id);
  }
  const key = filedKey_(row);
  if (folder && String(row.filedRole) === key) return folder;
  const roleFolder = childFolder_(speakersFolder_(ctx), role.folder);
  if (!folder) {
    folder = roleFolder.createFolder(freeFolderName_(roleFolder, row, null));
    setCell_(ctx, row, 'folderId', folder.getId());
  } else {
    if (String(row.filedRole || '').split(' | ')[0] !== row.role) folder.moveTo(roleFolder);
    const name = freeFolderName_(roleFolder, row, folder);
    if (folder.getName() !== name) {
      folder.setName(name);
      renameFiles_(ctx, row, folder);
    }
  }
  setLink_(ctx, row, 'folder', folder.getName(), folder.getUrl());
  setCell_(ctx, row, 'filedRole', key);
  return folder;
}

// "Jane Smith", or "Jane Smith (A-2027-014)" when another Jane Smith already has a folder there
function freeFolderName_(roleFolder, row, own) {
  const name = personName_(row);
  const found = roleFolder.getFoldersByName(name);
  while (found.hasNext()) {
    const other = found.next();
    if (!own || other.getId() !== own.getId()) return name + ' (' + row.id + ')';
  }
  return name;
}

// After a name change, the files follow the folder's new name, in Drive and in the Sheet
function renameFiles_(ctx, row, folder) {
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    if (file.isTrashed()) continue;
    const match = / - (Headshot|Bio|Slides|Poster)( \(uploading\))?(\.[A-Za-z0-9]+)$/.exec(file.getName());
    if (!match) continue;
    const name = folder.getName() + ' - ' + match[1] + (match[2] || '') + match[3];
    if (file.getName() === name) continue;
    file.setName(name);
    const kind = match[1].toLowerCase();
    if (ITEMS[kind].file && !match[2] && has_(row[kind])) setLink_(ctx, row, kind, name, file.getUrl());
  }
}

// Files in the person's folder of one kind, like "Jane Smith - Slides.pdf"
function filesOfKind_(folder, row, kind) {
  const pattern = new RegExp(' - ' + ITEMS[kind].file + '( \\(uploading\\))?\\.[A-Za-z0-9]+$');
  const list = [];
  const files = folder.getFiles();
  while (files.hasNext()) {
    const file = files.next();
    if (pattern.test(file.getName())) list.push(file);
  }
  return list;
}

// ---------------------------------------------------------------------------
//  Emails
// ---------------------------------------------------------------------------

function templates_(ctx) {
  if (ctx.templates) return ctx.templates;
  const list = {};
  DEFAULT_EMAILS.forEach((line) => { list[line[0]] = { subject: line[1], message: line[2] }; });
  const sheet = ctx.book.getSheetByName(TAB.emails);
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 3).getValues().forEach((line) => {
      const name = String(line[0]).trim();
      if (list[name] && has_(line[1]) && has_(line[2])) list[name] = { subject: String(line[1]), message: String(line[2]) };
    });
  }
  ctx.templates = list;
  return list;
}

function emailVars_(ctx, row) {
  const deadline = clean_(ctx.setting('Upload deadline'));
  const role = ROLES[row.role];
  const todo = missingKeys_(row, ctx.setting).map((key) => {
    if (key === 'registration') return '• Register for the workshop: ' + clean_(ctx.setting('Registration page'));
    if (key === 'role') return '';
    if (key === 'bio') return '• A short bio (up to ' + Number(ctx.setting('Bio word limit') || 200) + ' words)';
    return '• ' + ITEMS[key].todo;
  }).filter(Boolean).join('\n');
  return {
    'first name': firstName_(row.name),
    name: clean_(row.name),
    title: clean_(row.title),
    id: row.id,
    role: row.role,
    part: role ? role.part : 'take part',
    year: ctx.year,
    'portal link': has_(row.token) ? portalUrl_(String(row.token).trim()) : '',
    'to do': todo,
    deadline: deadline ? 'by ' + deadline : 'as soon as you can',
    'registration page': clean_(ctx.setting('Registration page')),
    website: SITE,
  };
}

// Sends one of the Emails tab messages to the person. Returns true when it went out.
function sendTemplate_(ctx, name, row) {
  const template = templates_(ctx)[name];
  const vars = emailVars_(ctx, row);
  return sendMail_(ctx, clean_(row.email), fill_(template.subject, vars), fill_(template.message, vars));
}

function sendMail_(ctx, to, subject, body, options) {
  try {
    if (MailApp.getRemainingDailyQuota() < 1) {
      ctx.mailError = 'the daily email limit is reached';
      return false;
    }
    const message = {
      to: to,
      subject: subject,
      body: body,
      htmlBody: emailHtml_(body),
      name: (options && options.name) || clean_(ctx.setting('Emails come from')) || 'ASTRA Workshop',
    };
    const replyTo = (options && options.replyTo) || clean_(ctx.setting('Replies go to'));
    if (EMAIL_RE.test(replyTo)) message.replyTo = replyTo;
    MailApp.sendEmail(message);
    ctx.sent += 1;
    return true;
  } catch (error) {
    ctx.mailError = String(error && error.message ? error.message : error);
    console.error('Email to ' + to + ' not sent: ' + ctx.mailError);
    return false;
  }
}

function notifyOrganizers_(ctx, subject, body, replyTo) {
  const to = String(ctx.setting('Send alerts to') || '')
    .split(/[,;\s]+/).map((email) => email.trim()).filter((email) => EMAIL_RE.test(email));
  if (to.length === 0) return;
  sendMail_(ctx, to.join(','), subject, body + '\n\nThe Sheet: ' + ctx.book.getUrl(), {
    name: 'ASTRA Workshop website',
    replyTo: EMAIL_RE.test(clean_(replyTo)) ? clean_(replyTo) : '',
  });
}

// ---------------------------------------------------------------------------
//  One row: IDs, registration, decisions, folders, status and the All set email
// ---------------------------------------------------------------------------

function processRow_(ctx, row) {
  if (!has_(row.name) && !has_(row.email) && !has_(row.id)) return;

  // A row typed in by an organizer
  if (!has_(row.id)) {
    setCell_(ctx, row, 'id', nextId_(table_(ctx).rows.map((r) => r.id), 'I', ctx.year));
    if (!has_(row.submitted)) setCell_(ctx, row, 'submitted', ctx.now);
    addCheckboxes_(ctx, row);
  }

  if (!isTrue_(row.registered) && has_(row.email) && registeredEmails_(ctx)[normEmail_(row.email)]) {
    setCell_(ctx, row, 'registered', true);
  }

  let note = '';
  if (!row.decision) {
    const plan = decisionPlan_(row, ctx.now.getTime(), waitMs_(ctx));
    if (String(plan.pending) !== String(row.tickedAt || '')) setCell_(ctx, row, 'tickedAt', plan.pending);
    if (plan.due) {
      ctx.mailError = '';
      if (!sendDecision_(ctx, row, plan.due)) {
        note = 'Email not sent yet (' + (ctx.mailError || 'unknown problem') + '). It tries again every few minutes.';
      }
    } else if (plan.sendAt) {
      const what = plan.pending.indexOf('accept') === 0 ? 'Acceptance' : '"Not accepted"';
      const box = plan.pending.indexOf('accept') === 0 ? 'Accept' : 'Not accepted';
      note = what + ' email goes out after ' + Utilities.formatDate(new Date(plan.sendAt), ctx.tz, 'h:mm a') + '. Untick ' + box + ' before then to cancel.';
    } else {
      note = plan.note;
    }
  }

  if (row.decision === 'Accepted' && ROLES[row.role] && String(row.filedRole) !== filedKey_(row)) personFolder_(ctx, row);

  const status = statusOf_(row, ctx.setting);
  if (status === 'Complete' && !has_(row.allSetAt)) {
    ctx.mailError = '';
    if (sendTemplate_(ctx, 'All set', row)) setCell_(ctx, row, 'allSetAt', ctx.now);
    else note = 'All set email not sent yet (' + (ctx.mailError || 'unknown problem') + '). It tries again every few minutes.';
  }
  const missing = row.decision === 'Accepted' && !note
    ? missingKeys_(row, ctx.setting).map(missingLabel_).join(', ')
    : note;
  if (String(row.status) !== status) setCell_(ctx, row, 'status', status);
  if (String(row.missing) !== missing) setCell_(ctx, row, 'missing', missing);
}

function sendDecision_(ctx, row, kind) {
  if (kind === 'accept') {
    if (!has_(row.token)) setCell_(ctx, row, 'token', newToken_());
    personFolder_(ctx, row);
    if (!has_(row.portal)) setCell_(ctx, row, 'portal', portalUrl_(String(row.token).trim()));
    const template = has_(row.title) ? 'Accepted' : 'Invited';
    if (!sendTemplate_(ctx, template, row)) return false;
    setCell_(ctx, row, 'decision', 'Accepted');
  } else {
    if (!sendTemplate_(ctx, 'Not accepted', row)) return false;
    setCell_(ctx, row, 'decision', 'Not accepted');
  }
  setCell_(ctx, row, 'decidedAt', ctx.now);
  return true;
}

// ---------------------------------------------------------------------------
//  Timer and Sheet edits
// ---------------------------------------------------------------------------

// Runs every few minutes (set up by setUp)
function runChecks() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return;
  try {
    const ctx = context_();
    addNewParts_(ctx);
    if (!runPendingActions_(ctx)) checkAll_(ctx);
  } finally {
    lock.releaseLock();
  }
}

function checkAll_(ctx) {
  table_(ctx).rows.forEach((row) => {
    try {
      processRow_(ctx, row);
    } catch (error) {
      console.error('Row ' + row._row + ': ' + (error.stack || error));
    }
  });
  return ctx.sent;
}

// Runs on every edit of the yearly Sheet (an installable trigger set up by setUp)
function onSheetEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  const name = sheet.getName();
  if ([TAB.people, TAB.start, TAB.registrations, TAB.program].indexOf(name) === -1) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    const ctx = context_();
    if (e.source.getId() !== ctx.book.getId()) return; // an older year's Sheet
    if (name === TAB.people) {
      const first = Math.max(e.range.getRow(), 2);
      const last = e.range.getRow() + e.range.getNumRows() - 1;
      table_(ctx).rows.filter((row) => row._row >= first && row._row <= last).forEach((row) => processRow_(ctx, row));
    } else if (name === TAB.registrations) {
      checkAll_(ctx); // a pasted export marks people Registered right away
    } else if (name === TAB.program) {
      programData_(ctx); // refreshes the Check column
    } else {
      runPendingActions_(ctx);
    }
  } finally {
    lock.releaseLock();
  }
}

const ACTIONS = {
  'Check everything now': (ctx) => {
    const sent = checkAll_(ctx);
    return 'Done at ' + Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a') + (sent ? '. Emails sent: ' + sent : '. No emails were due.');
  },
  'Send reminders now': (ctx) => {
    checkAll_(ctx);
    const sent = sendReminders_(ctx);
    return 'Sent ' + sent + ' reminder' + (sent === 1 ? '' : 's') + ' at ' + Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a') + (ctx.mailError ? '. Problem: ' + ctx.mailError : '');
  },
  'Publish working program': (ctx) => publishWebsite_(ctx, 'working'),
  'Publish final program': (ctx) => publishWebsite_(ctx, 'final'),
  'Archive this year': (ctx) => archiveYear_(ctx),
};

// The Start here action boxes, in order: [label, what it does]
function actionRows_(year) {
  return [
    ['Check everything now', 'Runs by itself every few minutes. Tick to run it right away.'],
    ['Send reminders now', 'Emails everyone accepted who still has something missing (at most once a day each).'],
    ['Publish working program', 'Puts the Program tab on the website as the working program, marked as still changing, with speakers\' affiliations, photos and bios. It shows there about 2 minutes later.'],
    ['Publish final program', 'The same, marked as the final program. Tick again after any late change.'],
    ['Archive this year', 'After the workshop: moves ASTRA ' + year + ' to Past Workshops on the website and starts ASTRA ' + (year + 1) + ' with a new Drive folder and a blank Sheet. Tick, then tick again within ' + ARCHIVE_CONFIRM_MINUTES + ' minutes to confirm.'],
  ];
}

// Runs every ticked action box on the Start here tab, writes its result and unticks it.
// Called on any edit of that tab and by the timer: when edits come quickly, Google can
// skip the edit trigger for one of them, and then the next check still picks the tick up.
function runPendingActions_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.start);
  if (!sheet || sheet.getLastRow() < 1) return 0;
  const lines = sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues();
  let ran = 0;
  lines.forEach((line, i) => {
    const action = ACTIONS[String(line[0]).trim()];
    if (!action || !isTrue_(line[1])) return;
    const result = sheet.getRange(i + 1, 4);
    result.setValue('Working on it…');
    SpreadsheetApp.flush();
    try {
      result.setValue(action(ctx));
    } catch (error) {
      console.error(error.stack || error);
      result.setValue('Stopped with a problem: ' + (error.message || error));
    }
    sheet.getRange(i + 1, 2).setValue(false);
    ran += 1;
  });
  return ran;
}

function sendReminders_(ctx) {
  let sent = 0;
  const dayAgo = ctx.now.getTime() - 20 * 3600 * 1000;
  table_(ctx).rows.forEach((row) => {
    if (row.decision !== 'Accepted' || statusOf_(row, ctx.setting) === 'Complete') return;
    if (row.remindedAt instanceof Date && row.remindedAt.getTime() > dayAgo) return;
    if (sendTemplate_(ctx, 'Reminder', row)) {
      setCell_(ctx, row, 'remindedAt', ctx.now);
      sent += 1;
    }
  });
  return sent;
}

// ---------------------------------------------------------------------------
//  Website forms
// ---------------------------------------------------------------------------

function receiveForm_(p) {
  // Spam check: people never see the "website" field, so only bots fill it in
  if (has_(p.website)) return { ok: true };
  const form = clean_(p.form, 40);
  if (form !== 'Abstracts' && form !== 'Contact' && form !== 'Sponsorship') return { ok: false, error: 'Unknown form.' };
  return withLock_(() => {
    const ctx = context_();
    return form === 'Abstracts' ? receiveAbstract_(ctx, p) : receiveMessage_(ctx, form, p);
  });
}

function receiveAbstract_(ctx, p) {
  const name = clean_(p.name, 200);
  const email = normEmail_(clean_(p.email, 200));
  const title = clean_(p.title, 500);
  if (!name || !EMAIL_RE.test(email) || !title) throw UserError_('Please fill in your name, email and title.');
  const t = table_(ctx);

  // The same abstract sent twice in a row (a double click) is kept once
  const again = t.rows.find((row) => normEmail_(row.email) === email && clean_(row.title) === title
    && row.submitted instanceof Date && ctx.now.getTime() - row.submitted.getTime() < 15 * 60000);
  if (again) return { ok: true, id: again.id };

  const format = ROLES[clean_(p.format)] ? clean_(p.format) : '';
  const values = {
    id: nextId_(t.rows.map((row) => row.id), 'A', ctx.year),
    submitted: ctx.now,
    name: name,
    email: email,
    affiliation: clean_(p.affiliation, 300),
    stage: clean_(p.career_stage, 100),
    format: format,
    topic: clean_(p.topic, 200),
    title: title,
    abstract: clean_(p.abstract),
    coauthors: clean_(p.coauthors, 2000),
    role: format,
    status: 'Submitted',
  };
  const width = t.sheet.getLastColumn();
  const line = new Array(width).fill('');
  Object.keys(values).forEach((key) => {
    const value = values[key];
    line[t.cols[key] - 1] = value instanceof Date ? value : safe_(value);
  });
  const rowNumber = Math.max(t.sheet.getLastRow(), 1) + 1;
  t.sheet.getRange(rowNumber, 1, 1, width).setValues([line]);
  const row = Object.assign({ _row: rowNumber }, values);
  Object.keys(t.cols).forEach((key) => { if (!(key in row)) row[key] = ''; });
  t.rows.push(row);
  addCheckboxes_(ctx, row);

  sendTemplate_(ctx, 'Submission received', row);
  notifyOrganizers_(ctx,
    'New abstract ' + row.id + ': ' + title,
    name + ' (' + email + ')' + (values.affiliation ? ', ' + values.affiliation : '') + '\nAsked for: ' + (format || 'not given') + '\nTopic: ' + values.topic + '\n\n' + title + '\n\n' + values.abstract,
    email);
  return { ok: true, id: row.id };
}

// Contact and sponsorship messages: one tab per form, a column per field
// Contact and sponsorship tabs: readable column names, in the order of the form
const MESSAGE_FIELDS = { organization: 'Organization', name: 'Name', email: 'Email', topic: 'Topic', message: 'Message' };

function fieldLabel_(key) {
  return MESSAGE_FIELDS[key] || (key.charAt(0).toUpperCase() + key.slice(1)).replace(/_/g, ' ');
}

function receiveMessage_(ctx, form, p) {
  const order = Object.keys(MESSAGE_FIELDS);
  const rank = (key) => (order.indexOf(key) === -1 ? order.length : order.indexOf(key));
  const keys = Object.keys(p)
    .filter((key) => ['form', 'website', 'page'].indexOf(key) === -1 && /^[a-z_]{1,40}$/.test(key))
    .sort((a, b) => rank(a) - rank(b));
  const labelled = {};
  keys.forEach((key) => { labelled[fieldLabel_(key).toLowerCase()] = clean_(p[key]); });
  labelled.page = clean_(p.page);

  let sheet = ctx.book.getSheetByName(form);
  if (!sheet) {
    sheet = ctx.book.insertSheet(form, ctx.book.getNumSheets()); // after the other tabs
    sheet.getRange(1, 1, 1, 2).setValues([['Received', 'Page']]).setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
  const width = Math.max(sheet.getLastColumn(), 1);
  let headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(String).filter(Boolean);
  const lower = headers.map((header) => header.toLowerCase());
  const missing = keys.map(fieldLabel_).filter((label) => lower.indexOf(label.toLowerCase()) === -1);
  if (missing.length) {
    const pageAt = lower.indexOf('page');
    if (pageAt === -1) {
      headers = headers.concat(missing);
    } else {
      sheet.insertColumnsBefore(pageAt + 1, missing.length);
      headers = headers.slice(0, pageAt).concat(missing, headers.slice(pageAt));
    }
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
  }
  sheet.appendRow(headers.map((header) => (header === 'Received' ? ctx.now : safe_(labelled[header.toLowerCase()] || ''))));
  const who = clean_(p.name) || clean_(p.organization) || 'the website';
  const body = keys.filter((key) => has_(p[key])).map((key) => fieldLabel_(key) + ': ' + clean_(p[key])).join('\n\n');
  notifyOrganizers_(ctx, 'New ' + (form === 'Contact' ? 'contact message' : 'sponsorship inquiry') + ' from ' + who, body, p.email);
  return { ok: true };
}

// ---------------------------------------------------------------------------
//  Speaker portal
// ---------------------------------------------------------------------------

function portalView_(token) {
  const ctx = context_();
  const row = rowByToken_(ctx, token);
  return portalState_(ctx, row, true);
}

function portalState_(ctx, row, withPhoto) {
  const req = requirements_(row.role, ctx.setting);
  const status = statusOf_(row, ctx.setting);
  const items = req.needs.concat(req.optional).map((key) => ({
    key: key,
    label: ITEMS[key].label,
    required: req.needs.indexOf(key) !== -1,
    done: has_(row[key]),
    file: ITEMS[key].file ? clean_(row[key]) : '',
    types: ITEMS[key].types || [],
    maxMb: ITEMS[key].maxMb || 0,
  }));
  const state = {
    ok: true,
    year: ctx.year,
    id: row.id,
    name: clean_(row.name),
    firstName: firstName_(row.name),
    role: row.role,
    part: ROLES[row.role] ? ROLES[row.role].part : '',
    title: clean_(row.title),
    status: status,
    complete: status === 'Complete',
    items: items,
    bio: clean_(row.bio),
    bioLimit: Number(ctx.setting('Bio word limit')) || 200,
    consent: clean_(row.website) === 'Yes',
    registration: {
      required: req.register,
      done: isTrue_(row.registered),
      url: clean_(ctx.setting('Registration page')),
    },
    deadline: clean_(ctx.setting('Upload deadline')),
    chunkBytes: CHUNK_BYTES,
    photo: '',
  };
  if (withPhoto && has_(row.headshot) && has_(row.folderId)) {
    try {
      const file = filesOfKind_(DriveApp.getFolderById(String(row.folderId).trim()), row, 'headshot')[0];
      const thumb = file && file.getThumbnail();
      if (thumb) state.photo = 'data:' + thumb.getContentType() + ';base64,' + Utilities.base64Encode(thumb.getBytes());
    } catch (error) {
      // No preview is fine
    }
  }
  return state;
}

function saveBio_(body) {
  const text = clean_(body.bio, 6000);
  if (!text) throw UserError_('Write your bio first.');
  return withLock_(() => {
    const ctx = context_();
    const row = rowByToken_(ctx, body.t);
    const limit = Number(ctx.setting('Bio word limit')) || 200;
    if (wordCount_(text) > limit) throw UserError_('Your bio is ' + wordCount_(text) + ' words. Please keep it to ' + limit + ' words or fewer.');
    setCell_(ctx, row, 'bio', safe_(text));
    row.bio = text;
    setCell_(ctx, row, 'website', isTrue_(body.consent) ? 'Yes' : 'No');
    const folder = personFolder_(ctx, row);
    const name = folder.getName() + ' - Bio.txt';
    const existing = folder.getFilesByName(name);
    if (existing.hasNext()) existing.next().setContent(text);
    else folder.createFile(name, text, MimeType.PLAIN_TEXT);
    processRow_(ctx, row);
    return portalState_(ctx, row, false);
  });
}

function startUpload_(body) {
  const ctx = context_();
  const row = rowByToken_(ctx, body.t);
  const kind = clean_(body.kind, 20);
  const req = requirements_(row.role, ctx.setting);
  if (!ITEMS[kind] || !ITEMS[kind].file || req.needs.concat(req.optional).indexOf(kind) === -1) throw UserError_('That upload is not part of your role.');
  const ext = extension_(body.fileName);
  if (ITEMS[kind].types.indexOf(ext) === -1) throw UserError_('Please choose a ' + ITEMS[kind].types.map((type) => type.toUpperCase()).join(', ') + ' file.');
  const size = Number(body.size);
  if (!(size > 0)) throw UserError_('That file is empty.');
  if (size > ITEMS[kind].maxMb * 1024 * 1024) throw UserError_('That file is larger than ' + ITEMS[kind].maxMb + ' MB. Please make it smaller and try again.');
  const folder = withLock_(() => {
    const fresh = context_();
    return personFolder_(fresh, rowByToken_(fresh, body.t));
  });
  const mime = MIME[ext] || 'application/octet-stream';
  const response = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'post',
    contentType: 'application/json; charset=UTF-8',
    payload: JSON.stringify({ name: folder.getName() + ' - ' + ITEMS[kind].file + ' (uploading).' + ext, parents: [folder.getId()], mimeType: mime }),
    headers: {
      Authorization: 'Bearer ' + ScriptApp.getOAuthToken(),
      'X-Upload-Content-Type': mime,
      'X-Upload-Content-Length': String(size),
    },
    muteHttpExceptions: true,
  });
  const headers = response.getAllHeaders();
  const location = headers.Location || headers.location;
  if (response.getResponseCode() !== 200 || !location) {
    console.error('Upload start failed: ' + response.getResponseCode() + ' ' + response.getContentText());
    throw UserError_('The upload could not start. Please try again in a minute.');
  }
  const uploadId = Utilities.getUuid();
  CacheService.getScriptCache().put('up:' + uploadId, JSON.stringify({ session: String(location), token: clean_(body.t), kind: kind, ext: ext, size: size, mime: mime, next: 0 }), 21600);
  return { ok: true, uploadId: uploadId, chunkBytes: CHUNK_BYTES };
}

function uploadChunk_(body) {
  const cache = CacheService.getScriptCache();
  const key = 'up:' + clean_(body.uploadId, 60);
  const up = JSON.parse(cache.get(key) || 'null');
  if (!up || up.token !== clean_(body.t)) throw UserError_('This upload expired. Please choose the file again.');
  const start = Number(body.offset);
  if (start < up.next) return { ok: true, received: up.next };
  if (start !== up.next) throw UserError_('Part of the file went missing on the way. Please choose the file again.');
  const bytes = Utilities.base64Decode(String(body.data || ''));
  const end = start + bytes.length - 1;
  const last = end === up.size - 1;
  if (bytes.length === 0 || end >= up.size || (!last && bytes.length % (256 * 1024) !== 0)) {
    throw UserError_('Part of the file went missing on the way. Please choose the file again.');
  }
  const response = UrlFetchApp.fetch(up.session, {
    method: 'put',
    contentType: up.mime,
    payload: bytes,
    headers: { 'Content-Range': 'bytes ' + start + '-' + end + '/' + up.size },
    muteHttpExceptions: true,
    followRedirects: false,
  });
  const code = response.getResponseCode();
  if (code === 308 && !last) {
    up.next = end + 1;
    cache.put(key, JSON.stringify(up), 21600);
    return { ok: true, received: up.next };
  }
  if ((code === 200 || code === 201) && last) {
    cache.remove(key);
    return finishUpload_(up, JSON.parse(response.getContentText()).id);
  }
  console.error('Upload piece failed: ' + code + ' ' + response.getContentText());
  throw UserError_('The upload stopped. Please choose the file again.');
}

// The file is in the person's folder: give it its final name, retire older versions, record it
function finishUpload_(up, fileId) {
  return withLock_(() => {
    const ctx = context_();
    const row = rowByToken_(ctx, up.token);
    const folder = personFolder_(ctx, row);
    const file = DriveApp.getFileById(fileId);
    const parents = file.getParents();
    let inFolder = false;
    while (parents.hasNext()) if (parents.next().getId() === folder.getId()) inFolder = true;
    if (!inFolder) throw new Error('Uploaded file is not in the person\'s folder: ' + fileId);
    filesOfKind_(folder, row, up.kind).forEach((old) => { if (old.getId() !== fileId) old.setTrashed(true); });
    const finalName = folder.getName() + ' - ' + ITEMS[up.kind].file + '.' + up.ext;
    file.setName(finalName);
    setLink_(ctx, row, up.kind, finalName, file.getUrl());
    processRow_(ctx, row);
    return Object.assign(portalState_(ctx, row, up.kind === 'headshot'), { done: true });
  });
}

// ---------------------------------------------------------------------------
//  Program: the Program tab, and "Publish working program" / "Publish final program"
//  putting it on the website with speakers' photos and bios (a data file and photos
//  committed to GitHub)
// ---------------------------------------------------------------------------

// [key, header, width, note]
const PROGRAM_COLUMNS = [
  ['day', 'Day', 170, 'Like "Thursday, October 7". Sessions are grouped by day, in the order the days first appear.'],
  ['theme', 'Day theme', 220, 'Optional. Fill it in on any one row of that day.'],
  ['time', 'Time', 90, 'Like "9:00 AM".'],
  ['kind', 'Kind', 140, 'Pick one, or type your own.'],
  ['title', 'Title', 320, 'For a talk or keynote with one speaker, leave it empty to use their title from Participants.'],
  ['speakers', 'Speakers', 300, 'Names, separated by commas, spelled as in Participants. Matching names get their affiliation, photo and bio on the website. Other names are shown as typed.'],
  ['moderator', 'Moderator', 220, 'Optional. A name, or "Name, Organization".'],
  ['room', 'Room', 120, 'Optional.'],
  ['check', 'Check', 340, 'Set automatically: names not found in Participants, and speakers still missing a photo or bio.'],
];
const SESSION_KINDS = ['Keynote', 'Talk', 'Featured Talk', 'Panel', 'Poster Session', 'Fireside Chat', 'Technical Session', 'Career Session', 'Session', 'Break'];

// Parts added after a Sheet was made: the Program tab, and any missing action boxes
// on Start here (the old "Update website" box becomes "Publish working program")
function addNewParts_(ctx) {
  if (!ctx.book.getSheetByName(TAB.program)) {
    const people = ctx.book.getSheetByName(TAB.people);
    const at = people ? ctx.book.getSheets().map((sheet) => sheet.getName()).indexOf(TAB.people) + 1 : ctx.book.getNumSheets();
    buildProgramTab_(ctx.book.insertSheet(TAB.program, at));
  }
  const start = ctx.book.getSheetByName(TAB.start);
  if (!start || start.getLastRow() < 1) return;
  const labels = start.getRange(1, 1, start.getLastRow(), 1).getValues().map((line) => String(line[0]).trim());
  const rows = actionRows_(ctx.year);
  const renamed = labels.indexOf('Update website');
  if (renamed !== -1 && labels.indexOf(rows[2][0]) === -1) {
    start.getRange(renamed + 1, 1).setValue(rows[2][0]);
    start.getRange(renamed + 1, 3).setValue(rows[2][1]);
    labels[renamed] = rows[2][0];
  }
  rows.forEach((action, i) => {
    if (i === 0 || labels.indexOf(action[0]) !== -1) return;
    const after = labels.indexOf(rows[i - 1][0]);
    if (after === -1) return;
    const row = after + 2;
    if (row <= start.getLastRow()) start.insertRowsBefore(row, 1);
    start.getRange(row, 1, 1, 4).setValues([[action[0], false, action[1], '']]);
    start.getRange(row, 1).setFontWeight('bold').setFontColor('#000000').setBackground(null);
    start.getRange(row, 2).insertCheckboxes();
    start.getRange(row, 3, 1, 2).setWrap(true).setFontColor('#555555').setVerticalAlignment('top').setBackground(null);
    labels.splice(after + 1, 0, action[0]);
  });
}

function buildProgramTab_(sheet) {
  sheet.getRange(1, 1, 1, PROGRAM_COLUMNS.length).setValues([PROGRAM_COLUMNS.map((column) => column[1])])
    .setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4').setVerticalAlignment('middle');
  sheet.setRowHeight(1, 34);
  PROGRAM_COLUMNS.forEach((column, i) => {
    sheet.setColumnWidth(i + 1, column[2]);
    if (column[3]) sheet.getRange(1, i + 1).setNote(column[3]);
  });
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, 1, rows, PROGRAM_COLUMNS.length).setVerticalAlignment('top').setWrap(true);
  // Plain text, so Sheets keeps "9:00 AM" and "Thursday, October 7" as typed
  sheet.getRange(2, 1, rows, PROGRAM_COLUMNS.length - 1).setNumberFormat('@');
  sheet.getRange(2, 4, rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(SESSION_KINDS, true).setAllowInvalid(true).build());
  sheet.getRange(1, PROGRAM_COLUMNS.length, rows + 1, 1).setBackground('#EEEEEE').setFontColor('#555555');
  sheet.setFrozenRows(1);
}

// A name compared loosely: no titles, accents, dots or case
function nameKey_(name) {
  return clean_(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/^(dr|prof|professor|mr|mrs|ms)\.?\s+/, '').replace(/[.]/g, '').replace(/\s+/g, ' ').trim();
}

// "jane-smith", for photo file names on the website
function slug_(name) {
  return nameKey_(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'speaker';
}

function splitNames_(text) {
  const value = clean_(text);
  if (!value) return [];
  return value.split(value.indexOf(';') !== -1 ? ';' : ',').map((name) => name.trim()).filter(Boolean);
}

// Reads the Program tab into the website's program data, and writes the Check column
function programData_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.program);
  const data = { timezone: clean_(ctx.setting('Program time zone')), days: [], speakers: [], posters: [], photos: {} };
  if (!sheet) return data;
  const accepted = {};
  table_(ctx).rows.forEach((row) => {
    if (row.decision === 'Accepted' && has_(row.name)) accepted[nameKey_(row.name)] = row;
  });

  const bySpeaker = {};
  const slugs = {};
  const speakerFor = (row, sessionTitle, notes) => {
    if (bySpeaker[row.id]) return bySpeaker[row.id];
    let id = slug_(row.name);
    while (slugs[id]) id += '-' + row.id.slice(-3);
    slugs[id] = true;
    const shown = String(row.website).trim() === 'Yes';
    const person = { id: id, name: clean_(row.name), org: clean_(row.affiliation), role: clean_(row.role), talk: clean_(row.title) || sessionTitle };
    if (shown && has_(row.bio)) person.bio = clean_(row.bio, 6000);
    const photo = shown ? headshotFile_(row) : null;
    if (photo) {
      person.photo = id + '.jpg';
      data.photos[person.photo] = photo;
    }
    const choice = String(row.website).trim();
    if (choice === 'No') notes.push(person.name + ' chose not to show a photo or bio');
    else if (!shown) notes.push(person.name + ' has not added a photo or bio yet');
    else {
      if (!photo) notes.push('no photo yet from ' + person.name);
      if (!person.bio) notes.push('no bio yet from ' + person.name);
    }
    bySpeaker[row.id] = person;
    data.speakers.push(person);
    return person;
  };

  const last = sheet.getLastRow();
  const width = PROGRAM_COLUMNS.length;
  // As shown in the Sheet, so a time or date Sheets converted still reads "9:00 AM"
  const lines = last > 1 ? sheet.getRange(2, 1, last - 1, width).getDisplayValues() : [];
  const checks = [];
  const dayAt = {};
  lines.forEach((line) => {
    const cell = {};
    PROGRAM_COLUMNS.forEach((column, i) => { cell[column[0]] = line[i]; });
    if (!has_(cell.title) && !has_(cell.speakers) && !has_(cell.time)) {
      checks.push(['']);
      return;
    }
    const dayTitle = clean_(cell.day, 120) || 'Program';
    let day = dayAt[dayTitle];
    if (!day) {
      day = { title: dayTitle, theme: '', sessions: [] };
      dayAt[dayTitle] = day;
      data.days.push(day);
    }
    if (!day.theme && has_(cell.theme)) day.theme = clean_(cell.theme, 300);

    const notes = [];
    const kind = clean_(cell.kind, 60) || 'Session';
    const names = splitNames_(cell.speakers);
    const people = names.map((name) => {
      const row = accepted[nameKey_(name)];
      if (!row) {
        notes.push(name + ' is not an accepted participant, so is shown as typed');
        return { name: name };
      }
      const person = kind === 'Break' ? null : speakerFor(row, clean_(cell.title, 300), notes);
      const entry = { name: clean_(row.name) };
      if (has_(row.affiliation)) entry.org = clean_(row.affiliation);
      if (person) entry.speaker = person.id;
      return entry;
    });
    let title = clean_(cell.title, 300);
    if (!title && names.length === 1 && accepted[nameKey_(names[0])]) title = clean_(accepted[nameKey_(names[0])].title, 300);
    if (!title) notes.push('no title');
    const session = { time: clean_(cell.time, 40), kind: kind, title: title };
    if (people.length) session.people = people;
    if (has_(cell.moderator)) session.moderator = clean_(cell.moderator, 200);
    if (has_(cell.room)) session.room = clean_(cell.room, 120);
    day.sessions.push(session);
    checks.push([notes.length ? notes.join('; ') : 'OK']);
  });

  table_(ctx).rows
    .filter((row) => row.decision === 'Accepted' && row.role === 'Poster' && has_(row.name))
    .sort((a, b) => clean_(a.name).localeCompare(clean_(b.name)))
    .forEach((row) => {
      const poster = { name: clean_(row.name), title: clean_(row.title, 300) };
      if (has_(row.affiliation)) poster.org = clean_(row.affiliation);
      data.posters.push(poster);
    });

  if (checks.length) {
    const range = sheet.getRange(2, width, checks.length, 1);
    const current = range.getValues().map((line) => String(line[0]));
    if (current.join('\n') !== checks.map((line) => line[0]).join('\n')) range.setValues(checks);
  }
  return data;
}

// The person's headshot in their Drive folder, or null
function headshotFile_(row) {
  if (!has_(row.folderId) || !has_(row.headshot)) return null;
  try {
    const found = filesOfKind_(DriveApp.getFolderById(String(row.folderId).trim()), row, 'headshot')
      .filter((file) => !file.isTrashed() && !/\(uploading\)/.test(file.getName()));
    return found.length ? found[0] : null;
  } catch (error) {
    return null;
  }
}

// "Publish working program" / "Publish final program": the program data file and
// photos, in one commit to the website. stage is 'working' or 'final'.
function publishWebsite_(ctx, stage) {
  const token = ctx.props.getProperty('GITHUB_TOKEN');
  if (!token) return NEEDS_KEY;
  const data = programData_(ctx);
  const photoDir = 'src/assets/speakers/' + ctx.year + '/';
  const files = {};
  Object.keys(data.photos).forEach((name) => { files[photoDir + name] = data.photos[name].getBlob().getBytes(); });
  const json = { year: ctx.year, stage: stage, timezone: data.timezone, days: data.days, speakers: data.speakers, posters: data.posters };
  files['src/data/program/' + ctx.year + '.json'] = textBytes_(JSON.stringify(json, null, 2) + '\n');
  const message = stage === 'final' ? 'Publish the ' + ctx.year + ' final program' : 'Update the ' + ctx.year + ' working program';
  const changed = commitFiles_(token, files, photoDir, message);
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a');
  const sessions = data.days.reduce((sum, day) => sum + day.sessions.length, 0);
  if (!changed) return 'Checked at ' + when + '. The website already shows this ' + stage + ' program.';
  if (!sessions) return 'Published at ' + when + ': the Program tab is empty, so the website hides its Program page in about 2 minutes.';
  return 'Published the ' + stage + ' program at ' + when + ': ' + sessions + ' session' + (sessions === 1 ? '' : 's') + ', ' + data.speakers.length + ' speaker' + (data.speakers.length === 1 ? '' : 's') + '. The website shows it in about 2 minutes.';
}

function github_(token, method, path, body) {
  const options = {
    method: method,
    headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
    muteHttpExceptions: true,
  };
  if (body) {
    options.contentType = 'application/json';
    options.payload = JSON.stringify(body);
  }
  const response = UrlFetchApp.fetch('https://api.github.com/repos/' + GITHUB_REPO + path, options);
  const code = response.getResponseCode();
  const text = response.getContentText();
  if (code === 401) throw UserError_('GitHub did not accept the key. It may have expired: make a new one and save it as GITHUB_TOKEN.');
  if (code === 403 || code === 404) throw UserError_('The GitHub key cannot change the website. It needs "Contents: Read and write" on ' + GITHUB_REPO + '.');
  if (code >= 300) {
    console.error('GitHub ' + method + ' ' + path + ': ' + code + ' ' + text);
    throw UserError_('GitHub answered ' + code + '. Try again in a minute.');
  }
  return text ? JSON.parse(text) : {};
}

// The text of files in the website repository, by path (null for a file that is not there)
function repoTexts_(token, paths) {
  const ref = github_(token, 'get', '/git/ref/heads/' + GITHUB_BRANCH);
  const commit = github_(token, 'get', '/git/commits/' + ref.object.sha);
  const tree = github_(token, 'get', '/git/trees/' + commit.tree.sha + '?recursive=1');
  const shas = {};
  tree.tree.forEach((item) => { if (item.type === 'blob') shas[item.path] = item.sha; });
  const out = {};
  paths.forEach((path) => {
    if (!shas[path]) {
      out[path] = null;
      return;
    }
    const blob = github_(token, 'get', '/git/blobs/' + shas[path]);
    out[path] = Utilities.newBlob(Utilities.base64Decode(String(blob.content).replace(/\s+/g, ''))).getDataAsString('UTF-8');
  });
  return out;
}

const textBytes_ = (text) => Utilities.newBlob('').setDataFromString(text, 'UTF-8').getBytes();

// Git's name for a file's content, to skip files that have not changed
function gitBlobSha_(bytes) {
  const header = Utilities.newBlob('').setDataFromString('blob ' + bytes.length + '\u0000', 'UTF-8').getBytes();
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_1, Array.from(header).concat(Array.from(bytes)));
  return digest.map((byte) => ('0' + (byte & 255).toString(16)).slice(-2)).join('');
}

// One commit with the changed files, removing files in ownedDir that are no longer used.
// Returns false when nothing changed.
function commitFiles_(token, files, ownedDir, message) {
  const ref = github_(token, 'get', '/git/ref/heads/' + GITHUB_BRANCH);
  const head = ref.object.sha;
  const commit = github_(token, 'get', '/git/commits/' + head);
  const tree = github_(token, 'get', '/git/trees/' + commit.tree.sha + '?recursive=1');
  const existing = {};
  tree.tree.forEach((item) => { if (item.type === 'blob') existing[item.path] = item.sha; });
  const entries = [];
  Object.keys(files).sort().forEach((path) => {
    if (existing[path] === gitBlobSha_(files[path])) return;
    const blob = github_(token, 'post', '/git/blobs', { content: Utilities.base64Encode(files[path]), encoding: 'base64' });
    entries.push({ path: path, mode: '100644', type: 'blob', sha: blob.sha });
  });
  Object.keys(existing).forEach((path) => {
    if (ownedDir && path.indexOf(ownedDir) === 0 && !files[path]) entries.push({ path: path, mode: '100644', type: 'blob', sha: null });
  });
  if (!entries.length) return false;
  const made = github_(token, 'post', '/git/trees', { base_tree: commit.tree.sha, tree: entries });
  const next = github_(token, 'post', '/git/commits', { message: message, tree: made.sha, parents: [head], author: GITHUB_AUTHOR, committer: GITHUB_AUTHOR });
  github_(token, 'patch', '/git/refs/heads/' + GITHUB_BRANCH, { sha: next.sha });
  return true;
}

// ---------------------------------------------------------------------------
//  Archive this year: next year's folder and Sheet, and the website moves on
// ---------------------------------------------------------------------------

const ARCHIVE_CONFIRM_MINUTES = 10;
// New-year data file for the website, with {{year}} where the year goes
const NEXT_YEAR_TEMPLATE = 'src/data/templates/next-year.yaml';
// Settings that belong to one year and are not copied to the next Sheet
const YEARLY_SETTINGS = ['Year', 'Upload deadline', 'Registration page'];

function archiveYear_(ctx) {
  const year = ctx.year;
  const next = year + 1;
  const token = ctx.props.getProperty('GITHUB_TOKEN');
  if (!token) return NEEDS_KEY;
  const asked = Number(ctx.props.getProperty('ARCHIVE_ASKED_AT') || 0);
  if (!asked || ctx.now.getTime() - asked > ARCHIVE_CONFIRM_MINUTES * 60000) {
    ctx.props.setProperty('ARCHIVE_ASKED_AT', String(ctx.now.getTime()));
    return 'Nothing changed yet. To confirm, tick it again within ' + ARCHIVE_CONFIRM_MINUTES + ' minutes. That moves ASTRA ' + year + ' to Past Workshops on the website, makes the ASTRA ' + next + ' folder and Sheet, and sends new abstracts, messages and portal visits to them. This Sheet and the ' + year + ' files stay as they are.';
  }
  ctx.props.deleteProperty('ARCHIVE_ASKED_AT');

  // 1. Work out the website changes first, so a problem stops everything before anything changes
  const paths = {
    edition: 'src/data/editions/' + year + '.yaml',
    next: 'src/data/editions/' + next + '.yaml',
    template: NEXT_YEAR_TEMPLATE,
    site: 'src/data/site.yaml',
  };
  const texts = repoTexts_(token, Object.keys(paths).map((key) => paths[key]));
  const changes = archiveFiles_({ edition: texts[paths.edition], next: texts[paths.next], template: texts[paths.template], site: texts[paths.site] }, year, next);

  // 2. Next year's folder and Sheet, with this year's email wording and settings
  const made = buildYear_(next, DriveApp.getFolderById(ctx.props.getProperty('SERIES_ID')));
  const book = SpreadsheetApp.openById(made.sheetId);
  if (made.created) carryOver_(ctx.book, book);

  // 3. The website: this year becomes a past workshop, next year the upcoming one
  const files = {};
  Object.keys(changes).forEach((key) => { files[paths[key]] = textBytes_(changes[key]); });
  commitFiles_(token, files, '', 'Archive ASTRA ' + year + ' and start ASTRA ' + next);

  // 4. The forms, the portal, the timer and the edit trigger switch to the new Sheet
  ctx.props.setProperties({
    YEAR: String(next), SHEET_ID: made.sheetId, FOLDER_ID: made.folderId, SPEAKERS_ID: made.speakersId,
    PREVIOUS_SHEET_ID: ctx.book.getId(),
  });
  installTriggers_();

  // 5. This Sheet says where things went
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, yyyy');
  const start = ctx.book.getSheetByName(TAB.start);
  if (start) {
    start.getRange(1, 1).setValue('ASTRA ' + year + ' Workshop Sheet (archived)');
    start.getRange(2, 1).setValue('Archived on ' + when + '. Abstracts, messages and the portal now use the ASTRA ' + next + ' Sheet: ' + book.getUrl())
      .setFontColor('#8A5A00').setFontWeight('bold').setWrap(true);
  }
  return 'Done on ' + when + '. ASTRA ' + year + ' moves to Past Workshops on the website in about 2 minutes. The ASTRA ' + next + ' Sheet is in Drive > ' + SERIES_FOLDER + ' > ASTRA Workshop ' + next + ': ' + book.getUrl();
}

// The website's data files after archiving: { edition, next, site } with only the files that change.
// texts holds the current files (next is null when that year's file does not exist yet).
function archiveFiles_(texts, year, next) {
  const out = {};
  const edition = texts.edition;
  if (edition === null) throw UserError_('The website has no src/data/editions/' + year + '.yaml, so nothing was changed.');
  const upcoming = /^status:[ \t]*["']?upcoming["']?[ \t]*(#.*)?$/m;
  if (upcoming.test(edition)) {
    out.edition = edition
      .replace(upcoming, 'status: past')
      .replace(/^(#\s+ASTRA \d{4}) · the next workshop\s*$/m, '$1 · past workshop');
  } else if (!/^status:[ \t]*["']?past["']?/m.test(edition)) {
    throw UserError_('src/data/editions/' + year + '.yaml has no "status: upcoming" line, so nothing was changed.');
  }
  if (texts.next === null) {
    if (texts.template === null) throw UserError_('The website has no ' + NEXT_YEAR_TEMPLATE + ', so nothing was changed.');
    out.next = texts.template.replace(/^#!.*(\r?\n|$)/gm, '').replace(/\{\{year\}\}/g, String(next));
  }
  const site = texts.site || '';
  const block = /^announcement:[ \t]*\r?\n((?:[ \t]+[^\n]*(?:\r?\n|$))+)/m.exec(site);
  if (!block) throw UserError_('src/data/site.yaml has no "announcement:" section, so nothing was changed.');
  const lines = block[1]
    .replace(/^([ \t]+bold:[ \t]*).*$/m, '$1ASTRA ' + next)
    .replace(/^([ \t]+text:[ \t]*).*$/m, '$1is in planning. Dates and venue to be announced.')
    .replace(/^([ \t]+link:[ \t]*).*$/m, '$1/' + next + '/');
  if (lines !== block[1]) out.site = site.slice(0, block.index) + 'announcement:\n' + lines + site.slice(block.index + block[0].length);
  return out;
}

// The next year's Sheet starts with this year's email wording and settings
function carryOver_(from, to) {
  const copyTab = (name, keep) => {
    const source = from.getSheetByName(name);
    const target = to.getSheetByName(name);
    if (!source || !target || source.getLastRow() < 2 || target.getLastRow() < 2) return;
    const wanted = {};
    source.getRange(2, 1, source.getLastRow() - 1, 3).getValues().forEach((line) => {
      if (has_(line[0])) wanted[String(line[0]).trim()] = line;
    });
    const range = target.getRange(2, 1, target.getLastRow() - 1, 3);
    const values = range.getValues();
    values.forEach((line) => {
      const label = String(line[0]).trim();
      if (wanted[label] && keep(label)) {
        line[1] = wanted[label][1];
        if (name === TAB.emails) line[2] = wanted[label][2];
      }
    });
    range.setValues(values);
  };
  copyTab(TAB.emails, () => true);
  copyTab(TAB.settings, (label) => YEARLY_SETTINGS.indexOf(label) === -1);
}

// ---------------------------------------------------------------------------
//  Setting up: run setUp once from the script editor
// ---------------------------------------------------------------------------

/**
 * Makes the ASTRA Workshop folder in Drive (and moves earlier "ASTRA Workshop <year>"
 * folders into it), builds the first year's folders and Sheet, and starts the timer
 * and the Sheet edit trigger. Safe to run again: it only adds what is missing.
 */
function setUp() {
  const props = PropertiesService.getScriptProperties();
  const series = seriesFolder_();
  props.setProperty('SERIES_ID', series.getId());
  if (!props.getProperty('SHEET_ID')) {
    const made = buildYear_(FIRST_YEAR, series);
    props.setProperties({ YEAR: String(FIRST_YEAR), SHEET_ID: made.sheetId, FOLDER_ID: made.folderId, SPEAKERS_ID: made.speakersId });
  }
  installTriggers_();
  console.log('Ready. The Sheet: ' + SpreadsheetApp.openById(props.getProperty('SHEET_ID')).getUrl());
}

// "ASTRA Workshop" at the top of My Drive, with any loose "ASTRA Workshop <year>" folders moved in
function seriesFolder_() {
  const root = DriveApp.getRootFolder();
  const series = childFolder_(root, SERIES_FOLDER);
  const folders = root.getFolders();
  while (folders.hasNext()) {
    const folder = folders.next();
    const match = /^astra workshop (\d{4})$/i.exec(folder.getName().trim());
    if (match && folder.getId() !== series.getId()) {
      folder.moveTo(series);
      folder.setName('ASTRA Workshop ' + match[1]);
    }
  }
  return series;
}

function installTriggers_() {
  const props = PropertiesService.getScriptProperties();
  ScriptApp.getProjectTriggers().forEach((trigger) => {
    if (['runChecks', 'onSheetEdit'].indexOf(trigger.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(trigger);
  });
  ScriptApp.newTrigger('runChecks').timeBased().everyMinutes(CHECK_EVERY_MINUTES).create();
  ScriptApp.newTrigger('onSheetEdit').forSpreadsheet(props.getProperty('SHEET_ID')).onEdit().create();
}

// One workshop year: its folder, the numbered folders inside, and its Sheet
function buildYear_(year, series) {
  const folder = childFolder_(series, 'ASTRA Workshop ' + year);
  YEAR_FOLDERS.forEach((path) => folderPath_(folder, path));
  const speakers = folderPath_(folder, '02 Speakers');
  const sheetName = 'ASTRA ' + year + ' Workshop Sheet';
  const existing = folder.getFilesByName(sheetName);
  let book;
  const created = !existing.hasNext();
  if (!created) {
    book = SpreadsheetApp.openById(folder.getFilesByName(sheetName).next().getId());
  } else {
    book = SpreadsheetApp.create(sheetName);
    DriveApp.getFileById(book.getId()).moveTo(folder);
    buildSheet_(book, year);
  }
  return { sheetId: book.getId(), folderId: folder.getId(), speakersId: speakers.getId(), created: created };
}

function buildSheet_(book, year) {
  book.setSpreadsheetTimeZone(Session.getScriptTimeZone());
  const first = book.getSheets()[0];
  first.setName(TAB.start);
  const people = book.insertSheet(TAB.people);
  buildProgramTab_(book.insertSheet(TAB.program));
  const registrations = book.insertSheet(TAB.registrations);
  const emails = book.insertSheet(TAB.emails);
  const settings = book.insertSheet(TAB.settings);

  // Participants
  const rows = people.getMaxRows();
  people.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS.map((column) => column[1])])
    .setFontWeight('bold').setFontColor('#0A1B45').setVerticalAlignment('middle');
  people.setRowHeight(1, 34);
  COLUMNS.forEach((column, i) => {
    const header = people.getRange(1, i + 1);
    header.setBackground(GROUP_COLORS[column[2]]);
    if (column[4]) header.setNote(column[4]);
    people.setColumnWidth(i + 1, column[3]);
  });
  const col = (key) => COLUMNS.findIndex((column) => column[0] === key) + 1;
  people.setFrozenRows(1);
  people.setFrozenColumns(col('name'));
  people.getRange(2, 1, rows - 1, COLUMNS.length).setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  people.getRange(2, col('submitted'), rows - 1, 1).setNumberFormat('mmm d, yyyy');
  people.getRange(2, col('role'), rows - 1, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(Object.keys(ROLES), true).setAllowInvalid(false)
      .setHelpText('Pick Talk, Poster, Panelist or Keynote.').build());
  const statusRange = people.getRange(2, col('status'), rows - 1, 1);
  const rule = (text, background, color) => SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo(text).setBackground(background).setFontColor(color).setBold(text === 'Complete').setRanges([statusRange]).build();
  people.setConditionalFormatRules([
    rule('Complete', '#D3F2DC', '#14622F'),
    rule('Accepted', '#DDF3FD', '#0A4C78'),
    rule('Not accepted', '#F1F1F1', '#6B6B6B'),
  ]);
  const systemFrom = col('token');
  people.hideColumns(systemFrom, COLUMNS.length - systemFrom + 1);

  // Registrations
  registrations.getRange(1, 1).setValue('Paste your registration export from row 3 down (any columns). Anyone whose email address appears on this tab counts as registered.')
    .setFontWeight('bold').setFontColor('#0A1B45');
  registrations.setColumnWidth(1, 260);

  // Emails
  emails.getRange(1, 1, 1, 4).setValues([['Email', 'Subject', 'Message', 'When it sends']]).setFontWeight('bold').setBackground('#E8ECF4');
  emails.getRange(2, 1, DEFAULT_EMAILS.length, 4).setValues(DEFAULT_EMAILS).setVerticalAlignment('top').setWrap(true);
  emails.setColumnWidth(1, 150);
  emails.setColumnWidth(2, 260);
  emails.setColumnWidth(3, 520);
  emails.setColumnWidth(4, 240);
  emails.setFrozenRows(1);
  emails.getRange(DEFAULT_EMAILS.length + 3, 1).setValue('Words in {curly brackets} are filled in for each person: {first name} {name} {title} {id} {role} {part} {year} {portal link} {to do} {deadline} {registration page} {website}. Keep them spelled exactly like this.')
    .setFontColor('#555555');

  // Settings
  const lines = defaultSettings_(year);
  settings.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'What it does']]).setFontWeight('bold').setBackground('#E8ECF4');
  settings.getRange(2, 1, lines.length, 3).setValues(lines).setVerticalAlignment('top').setWrap(true);
  lines.forEach((line, i) => {
    if (typeof line[1] === 'boolean') settings.getRange(i + 2, 2).insertCheckboxes().setValue(line[1]);
  });
  settings.getRange(2, 2, lines.length, 1).setHorizontalAlignment('left');
  settings.setColumnWidth(1, 260);
  settings.setColumnWidth(2, 300);
  settings.setColumnWidth(3, 460);
  settings.setFrozenRows(1);

  buildStartTab_(first, year);
}

function buildStartTab_(sheet, year) {
  const text = [
    ['ASTRA ' + year + ' Workshop Sheet', '', '', ''],
    ['', '', '', ''],
    ['How it works', '', '', ''],
    ['1. Abstracts sent from the website appear in Participants by themselves, with a reference like A-' + year + '-001.', '', '', ''],
    ['2. To accept someone, make sure their Role is right, then tick Accept. To decline, tick Not accepted. The email goes out about 10 minutes later; untick before then to cancel.', '', '', ''],
    ['3. To add an invited panelist or keynote, type their Name and Email in a new row of Participants, pick the Role and tick Accept.', '', '', ''],
    ['4. Accepted people get a private portal link. What they upload is renamed and saved in 02 Speakers > Talks, Posters, Panelists or Keynotes, in a folder with their name, like "Jane Smith - Slides.pdf". Fixing a name here renames their folder and files.', '', '', ''],
    ['5. Paste your registration export into the Registrations tab. Anyone whose email is there is marked Registered.', '', '', ''],
    ['6. Status turns green (Complete) once someone has everything in, and they get an "All set" email. The Missing column shows what is left.', '', '', ''],
    ['7. Change the email wording in the Emails tab, and the deadline and options in Settings.', '', '', ''],
    ['8. Build the schedule in the Program tab. Tick Publish working program to put it on the website while it may still change, and Publish final program once it is settled.', '', '', ''],
    ['9. After the workshop, tick Archive this year (twice) to move ' + year + ' to Past Workshops and start ' + (year + 1) + ' with a new folder and Sheet.', '', '', ''],
    ['', '', '', ''],
    ['Actions', 'Tick', 'What it does', 'Last result'],
  ];
  const actions = actionRows_(year).map((action) => [action[0], false, action[1], '']);
  const header = text.length;
  sheet.getRange(1, 1, text.length + actions.length, 4).setValues(text.concat(actions));
  sheet.getRange(1, 1).setFontSize(18).setFontWeight('bold').setFontColor('#0A1B45');
  sheet.getRange(3, 1).setFontWeight('bold').setFontColor('#0A1B45');
  sheet.getRange(header, 1, 1, 4).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#FDF0D5');
  sheet.getRange(header + 1, 2, actions.length, 1).insertCheckboxes();
  sheet.getRange(header + 1, 1, actions.length, 1).setFontWeight('bold');
  sheet.setColumnWidth(1, 560);
  sheet.setColumnWidth(2, 60);
  sheet.setColumnWidth(3, 380);
  sheet.setColumnWidth(4, 300);
  sheet.getRange(4, 1, header - 5, 1).setWrap(true).setVerticalAlignment('top');
  sheet.getRange(header + 1, 3, actions.length, 2).setWrap(true).setFontColor('#555555').setVerticalAlignment('top');
}

// Exposed for tests run outside Google
if (typeof module !== 'undefined') {
  module.exports = { archiveFiles_, clean_, safe_, firstName_, personName_, nameKey_, slug_, splitNames_, extension_, wordCount_, requirements_, missingKeys_, statusOf_, decisionPlan_, nextId_, fill_, emailHtml_, ROLES, ITEMS, COLUMNS };
}
