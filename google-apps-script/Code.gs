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
 *   · Contact messages from the website land in their own tab. Sponsorship
 *     requests land in the Sponsors tab with what the sponsor would like to do
 *     and their message, and the sponsor gets a "we received it" email.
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
  tickets: 'Tickets',
  emails: 'Emails',
  settings: 'Settings',
  program: 'Program',
  guests: 'Guests',
  website: 'Website',
  recordings: 'Recordings',
  names: 'Names',
  sponsors: 'Sponsors',
};

// Where the program and "Archive this year" change the website. The key is a GitHub token saved by an
// organizer in Project Settings > Script properties as GITHUB_TOKEN, never in the Sheet.
const GITHUB_REPO = 'tyler-barr4/ASTRA.github.io';
const GITHUB_BRANCH = 'main';
const NEEDS_KEY = 'Needs the GitHub key first: see "The GitHub key" in google-apps-script/README.md in the website repository.';
// Name on the website changes it makes (the repository owner's GitHub identity)
const GITHUB_AUTHOR = { name: 'Tyler Barr', email: '235971253+tyler-barr4@users.noreply.github.com' };
const MAIL_FROM = 'info@astraworkshop.org'; // sender address when the email service is set up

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
  '05 Conference Photos/Website picks',
  '06 Conference Recordings',
];
// Photos put here go on the website's past workshop page
const PHOTO_PICKS = '05 Conference Photos/Website picks';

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

// Under a header, in gray: an example of what to type ("e.g. Jane Smith"), or "automatic" (AUTO)
// for a column the script fills in. Headers are matched by their first line.
const AUTO = '\u0000auto';

function headerText_(header, example) {
  if (!example) return header;
  return header + '\n' + (example === AUTO ? 'automatic' : 'e.g. ' + example);
}

function headerName_(value) {
  return String(value == null ? '' : value).split('\n')[0].trim();
}

// A bold header with its gray example line below
function setHeader_(range, header, example) {
  const text = headerText_(header, example);
  if (text === header) {
    range.setValue(header);
    return;
  }
  const bold = SpreadsheetApp.newTextStyle().setBold(true).setItalic(false).setFontSize(10).setForegroundColor('#0A1B45').build();
  const gray = SpreadsheetApp.newTextStyle().setBold(false).setItalic(true).setFontSize(9).setForegroundColor('#6B6B6B').build();
  range.setRichTextValue(SpreadsheetApp.newRichTextValue().setText(text)
    .setTextStyle(0, header.length, bold).setTextStyle(header.length + 1, text.length, gray).build());
}

// Puts the example lines under the headers of a tab made before they existed (or fixes edited ones).
// columns: [key, header, …] with the example at exampleAt. Returns true when something changed.
// row: the header row's values, when they were just read
function refreshHeaders_(sheet, columns, exampleAt, row) {
  if (!sheet) return false;
  const width = row ? row.length : sheet.getLastColumn();
  if (width < 1) return false;
  const current = (row || sheet.getRange(1, 1, 1, width).getValues()[0]).map((value) => String(value));
  let changed = false;
  columns.forEach((column) => {
    const at = current.findIndex((value) => headerName_(value) === column[1]);
    const want = headerText_(column[1], column[exampleAt]);
    if (at === -1 || current[at] === want) return;
    setHeader_(sheet.getRange(1, at + 1), column[1], column[exampleAt]);
    changed = true;
  });
  if (changed) headerLook_(sheet, width);
  return changed;
}

// Room for two lines in the header row
function headerLook_(sheet, width) {
  sheet.getRange(1, 1, 1, width).setWrap(true).setVerticalAlignment('top');
  sheet.setRowHeight(1, 48);
}

// Participants columns: [key, header, group, width, note, example]
// The example shows under the header in gray ("e.g. Jane Smith"); AUTO says the script fills it in.
// Columns are found by their header, so organizers may move them or add their own.
const COLUMNS = [
  ['id', 'ID', 'sub', 100, 'Set automatically. A = sent an abstract, I = added by the organizers.', AUTO],
  ['submitted', 'Submitted', 'sub', 105, '', AUTO],
  ['name', 'Name', 'sub', 170, 'To invite a speaker, panelist or keynote, type their name and email in a new row, pick the Role and tick Invite.', 'Jane Smith'],
  ['email', 'Email', 'sub', 210, '', 'jane.smith@nasa.gov'],
  ['affiliation', 'Affiliation', 'sub', 180, '', 'Embry-Riddle'],
  ['stage', 'Career stage', 'sub', 120, '', 'Faculty'],
  ['format', 'Asked for', 'sub', 90, 'What they chose on the abstract form.', 'Talk'],
  ['topic', 'Topic', 'sub', 170, '', 'Robotics'],
  ['title', 'Title', 'sub', 240, '', 'Rovers for lunar mapping'],
  ['abstract', 'Abstract', 'sub', 300, '', 'We present a small rover that…'],
  ['coauthors', 'Co-authors', 'sub', 200, '', 'John Doe, Ana Lee'],
  ['role', 'Role', 'decide', 105, 'Talk, Poster, Panelist or Keynote. Starts as what they asked for; change it if needed.', 'Panelist'],
  ['invite', 'Invite', 'decide', 70, 'For someone you typed in: tick to email them an invitation with a link to say yes or no. It goes out about 10 minutes later. Untick before then to cancel. You get an email with their answer.'],
  ['accept', 'Accept', 'decide', 75, 'Tick to accept. The email goes out about 10 minutes later. Untick before then to cancel. For someone invited who said yes by email, tick this to send them their welcome email.'],
  ['reject', 'Not accepted', 'decide', 100, 'Tick to decline. The email goes out about 10 minutes later. Untick before then to cancel. For someone invited who said no by email, this just marks them Declined, with no email.'],
  ['inviteNote', 'Invitation note', 'decide', 220, 'Optional. A personal line for the invitation email and their page, like "We would love to have you on the space biology panel."', 'Join our biology panel!'],
  ['notes', 'Notes', 'decide', 220, 'For organizers only. Never emailed. Messages people add when they answer an invitation are added here.', 'Prefers Thursday'],
  ['status', 'Status', 'progress', 110, 'Submitted, Invited, Accepted, Complete, Declined or Not accepted. Set automatically.', AUTO],
  ['missing', 'Missing', 'progress', 250, 'What is still needed, when a decision email or invitation will go out, or that an invitation is waiting for an answer. Set automatically.', AUTO],
  ['registered', 'Registered', 'progress', 95, 'Ticked automatically when their email appears in the Tickets tab (bought on the website) or the Registrations tab. You can also tick it yourself.', AUTO],
  ['inProgram', 'In program', 'progress', 200, 'Where they are in the Program tab, or "Not yet" for an accepted person who is not placed yet. Set automatically.', AUTO],
  ['headshot', 'Headshot', 'progress', 200, '', AUTO],
  ['bio', 'Bio', 'progress', 280, 'Their bio from the portal. You can edit it here.', AUTO],
  ['slides', 'Slides', 'progress', 200, '', AUTO],
  ['poster', 'Poster', 'progress', 200, '', AUTO],
  ['website', 'On website', 'progress', 95, 'Yes if they agreed to show their photo and bio on the website.', AUTO],
  ['portal', 'Portal link', 'progress', 200, 'Their private link. Only share it with them.', AUTO],
  ['folder', 'Folder', 'progress', 200, '', AUTO],
  ['token', 'Token', 'system', 120, 'Used by the script. Do not edit.'],
  ['tickedAt', 'Ticked at', 'system', 140, 'Used by the script. Do not edit.'],
  ['decision', 'Decision', 'system', 100, 'Used by the script. Do not edit.'],
  ['decidedAt', 'Decision emailed', 'system', 140, 'Used by the script. Do not edit.'],
  ['allSetAt', 'All set emailed', 'system', 140, 'Used by the script. Do not edit.'],
  ['remindedAt', 'Last reminder', 'system', 140, 'Used by the script. Do not edit.'],
  ['folderId', 'Folder ID', 'system', 140, 'Used by the script. Do not edit.'],
  ['filedRole', 'Filed as', 'system', 100, 'Used by the script. Do not edit.'],
  ['slot', 'Published slot', 'system', 140, 'Used by the script. Do not edit.'],
];

const GROUP_COLORS = { sub: '#E8ECF4', decide: '#FDF0D5', progress: '#DDF3FD', system: '#EEEEEE' };

// [label, default, what it does, example]. The value column of the Settings tab is read by these labels.
function defaultSettings_(year) {
  return [
    ['Year', year, 'The workshop year this Sheet is for.', String(year)],
    ['Emails come from', 'ASTRA Workshop', 'The sender name people see.', 'ASTRA Workshop'],
    ['Replies go to', 'info@astraworkshop.org', 'Where replies to the emails go.', 'info@astraworkshop.org'],
    ['Send alerts to', 'info@astraworkshop.org', 'Email addresses that get an alert for each new abstract, contact message, sponsorship request and invitation answer, separated by commas. Leave empty for no alerts.', 'info@astraworkshop.org, name@my.erau.edu'],
    ['Upload deadline', '', 'Shown in the portal and in the emails, like "September 15, ' + year + '". Leave empty until it is set.', 'September 15, ' + year],
    ['Registration page', SITE + '/' + year + '/registration/', 'Where the portal sends people to register.', SITE + '/' + year + '/registration/'],
    ['Talk speakers must register', true, 'Tick if talk speakers need a registration to be Complete.', 'Ticked'],
    ['Poster presenters must register', true, 'Tick if poster presenters need a registration to be Complete.', 'Ticked'],
    ['Panelists must register', false, 'Tick if panelists need a registration to be Complete.', 'Not ticked'],
    ['Keynote speakers must register', false, 'Tick if keynote speakers need a registration to be Complete.', 'Not ticked'],
    ['Bio word limit', 200, 'Longest bio the portal accepts, in words.', '200'],
    ['Minutes before decision emails send', 10, 'How long a ticked Invite, Accept or Not accepted waits before the email goes out. Keep it at 10 so there is time to untick.', '10'],
    ['Program time zone', 'All times Eastern', 'Shown above the program on the website.', 'All times Eastern'],
  ];
}

// [name, subject, message, when it sends]. Words in {curly brackets} are filled in for each person.
// An older Sheet calls Welcome "Invited" (see OLD_EMAIL_NAMES).
const DEFAULT_EMAILS = [
  ['Submission received',
    'We received your abstract for ASTRA {year}',
    'Hi {first name},\n\nThank you for submitting your abstract to ASTRA {year}. We received:\n\n{title}\nReference: {id}\n\nThe organizers will review it and email you about the decision. If you need to change anything, reply to this email and include your reference.\n\nThe ASTRA Workshop organizers\n{website}',
    'Right after someone sends an abstract from the website.'],
  ['Accepted',
    'Your abstract was accepted to ASTRA {year}',
    'Hi {first name},\n\nCongratulations! Your abstract "{title}" has been accepted, and we would like you to {part} at ASTRA {year}.\n\nPlease add the following through your personal portal {deadline}:\n\n{to do}\n\nYour portal:\n{portal link}\n\nThe link is personal, so please keep it to yourself. You can come back to it at any time to see what is left or to replace a file.\n\nWe look forward to seeing you at ASTRA {year}.\n\nThe ASTRA Workshop organizers\n{website}',
    'When an abstract is accepted.'],
  ['Invitation',
    'Invitation to {part} at ASTRA {year}',
    'Hi {first name},\n\nOn behalf of the ASTRA Workshop organizers, we would like to invite you to {part} at ASTRA {year}.\n\n{note}\n\nPlease let us know whether you can take part by choosing Yes or No on your personal page:\n{portal link}\n\nIf you say yes, the same page will show what we need from you for the program, like a headshot and a short bio. If you have any questions first, just reply to this email.\n\nWe hope you can join us.\n\nThe ASTRA Workshop organizers\n{website}',
    'When Invite is ticked for someone typed into Participants.'],
  ['Invitation reminder',
    'Can you join us at ASTRA {year}?',
    'Hi {first name},\n\nWe wanted to follow up on our invitation to {part} at ASTRA {year}. When you have a moment, please let us know whether you can take part:\n{portal link}\n\nIf you have any questions, just reply to this email.\n\nThank you!\n\nThe ASTRA Workshop organizers\n{website}',
    'When an organizer ticks "Send reminders now" and an invited person has not answered yet.'],
  ['Welcome',
    'Welcome to ASTRA {year}',
    'Hi {first name},\n\nThank you for agreeing to {part} at ASTRA {year}. To get you into the program, please add the following through your personal portal {deadline}:\n\n{to do}\n\nYour portal:\n{portal link}\n\nThe link is personal, so please keep it to yourself. You can come back to it at any time to see what is left or to replace a file.\n\nWe look forward to seeing you at ASTRA {year}.\n\nThe ASTRA Workshop organizers\n{website}',
    'When someone invited says yes, or when someone typed in by the organizers is accepted.'],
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
  ['Sponsorship received',
    'Thank you for your interest in sponsoring ASTRA {year}',
    'Hi {first name},\n\nThank you for your interest in sponsoring ASTRA {year}. We received your request for {organization}.\n\n{choices}\n\nThe organizers will be in touch soon with the next steps. If you have any questions in the meantime, just reply to this email.\n\nThe ASTRA Workshop organizers\n{website}',
    'Right after someone sends the sponsorship form on the website.'],
];
const OLD_EMAIL_NAMES = { Invited: 'Welcome' };
const EMAIL_HELP = 'Words in {curly brackets} are filled in for each person: {first name} {name} {title} {id} {role} {part} {year} {portal link} {to do} {deadline} {registration page} {website}, {note} (the Invitation note) in the invitation, and {organization} and {choices} (what they ticked on the form) in the sponsorship email. Keep them spelled exactly like this.';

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
    if (p.form) return json_(receiveForm_(p, (e && e.parameters) || {}));
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (body.action === 'answer') return json_(answerInvitation_(body));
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
  if (row.decision === 'Invited' || row.decision === 'Declined') return row.decision;
  if (row.decision === 'Accepted') return missingKeys_(row, setting).length ? 'Accepted' : 'Complete';
  return 'Submitted';
}

// Invited (waiting for an answer) and Declined rows can still be decided by the organizers
function canDecide_(row) {
  return !row.decision || row.decision === 'Invited' || row.decision === 'Declined';
}

// What a row's Invite / Accept / Not accepted ticks mean right now.
// pending: the value to keep in "Ticked at" ("invite|<time>", "accept|<time>" or "reject|<time>"),
// so the wait starts when the tick (and, for Invite and Accept, the role) is first seen.
// due: 'invite', 'accept' or 'reject' once the wait is over. sendAt: when it will be due. note: a problem to show.
// Once invited, Invite is done; Accept then stands for a yes and Not accepted for a no given some other way.
function decisionPlan_(row, nowMs, waitMs) {
  if (!canDecide_(row)) return { pending: row.tickedAt || '', due: null, sendAt: 0, note: '' };
  const invited = !!row.decision;
  const invite = !invited && isTrue_(row.invite);
  const accept = isTrue_(row.accept);
  const reject = row.decision !== 'Declined' && isTrue_(row.reject);
  const minutes = Math.round(waitMs / 60000);
  let kind = null;
  let note = '';
  if (invite && (accept || reject)) note = 'Tick one box: Invite, Accept or Not accepted.';
  else if (accept && reject) note = 'Tick Accept or Not accepted, not both.';
  else if ((invite || accept || reject) && !EMAIL_RE.test(clean_(row.email))) note = 'Add a valid email address first.';
  else if (invite && !ROLES[row.role]) note = 'Pick a Role. The invitation goes out ' + minutes + ' minutes after.';
  else if (accept && !ROLES[row.role]) note = 'Pick a Role. The acceptance email goes out ' + minutes + ' minutes after.';
  else if (invite) kind = 'invite';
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

// sheetId and year are given only for an archived year's Sheet
function context_(sheetId, year) {
  const props = PropertiesService.getScriptProperties();
  const id = sheetId || props.getProperty('SHEET_ID');
  if (!id) throw new Error('The system is not set up yet. Run setUp in the script editor.');
  const ctx = {
    props: props,
    book: SpreadsheetApp.openById(id),
    year: year || Number(props.getProperty('YEAR')),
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
  ensureColumns_(sheet);
  const width = Math.max(sheet.getLastColumn(), 1);
  const height = Math.max(sheet.getLastRow(), 1);
  const values = sheet.getRange(1, 1, height, width).getValues();
  const headers = values[0].map(headerName_);
  const cols = {};
  COLUMNS.forEach((column) => { cols[column[0]] = headers.indexOf(column[1]) + 1; });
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

// Puts back any Participants column the script needs (a newer version may add some):
// next to the column before it, or hidden at the end for the script's own columns
function ensureColumns_(sheet) {
  const width = Math.max(sheet.getLastColumn(), 1);
  const row = sheet.getRange(1, 1, 1, width).getValues()[0];
  const headers = row.map(headerName_);
  let added = false;
  COLUMNS.forEach((column, i) => {
    if (headers.indexOf(column[1]) !== -1) return;
    added = true;
    const before = i > 0 ? headers.indexOf(COLUMNS[i - 1][1]) : -1;
    let at;
    if (column[2] !== 'system' && before !== -1) {
      sheet.insertColumnAfter(before + 1);
      at = before + 2;
      headers.splice(at - 1, 0, column[1]);
      // A new column copies the one before it (checkboxes too), so start it plain
      sheet.getRange(2, at, sheet.getMaxRows() - 1, 1).clearDataValidations().setValue('').setBackground(null).setFontColor('#000000');
    } else {
      at = headers.length + 1;
      headers.push(column[1]);
    }
    const header = sheet.getRange(1, at);
    header.setFontWeight('bold').setFontColor('#0A1B45').setBackground(GROUP_COLORS[column[2]]);
    setHeader_(header, column[1], column[5]);
    if (column[4]) header.setNote(column[4]);
    sheet.setColumnWidth(at, column[3]);
    if (column[2] === 'system') sheet.hideColumns(at);
    if (column[0] === 'inProgram') notYetRule_(sheet, at);
    if (column[0] === 'invite') inviteAdded_(sheet, at, headers);
  });
  refreshHeaders_(sheet, COLUMNS, 5, added ? null : row);
}

// An older Sheet getting the Invite column: boxes on the rows typed in by the organizers,
// and colors for the Invited and Declined statuses
function inviteAdded_(sheet, col, headers) {
  const idCol = headers.indexOf('ID') + 1;
  if (idCol > 0 && sheet.getLastRow() > 1) {
    sheet.getRange(2, idCol, sheet.getLastRow() - 1, 1).getValues().forEach((line, i) => {
      if (/^I-/.test(String(line[0]).trim())) sheet.getRange(i + 2, col).insertCheckboxes();
    });
  }
  const statusCol = headers.indexOf('Status') + 1;
  const rules = sheet.getConditionalFormatRules();
  if (statusCol > 0 && Array.isArray(rules)) sheet.setConditionalFormatRules(rules.concat(inviteStatusRules_(sheet.getRange(2, statusCol, sheet.getMaxRows() - 1, 1))));
}

function inviteStatusRules_(range) {
  return [
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Invited').setBackground('#FDF0D5').setFontColor('#8A5A00').setRanges([range]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Declined').setBackground('#F1F1F1').setFontColor('#6B6B6B').setRanges([range]).build(),
  ];
}

// "Not yet" in the In program column shows in amber
function notYetRule_(sheet, col) {
  const rules = sheet.getConditionalFormatRules();
  if (!Array.isArray(rules)) return;
  rules.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Not yet').setBackground('#FDF0D5').setFontColor('#8A5A00')
    .setRanges([sheet.getRange(2, col, sheet.getMaxRows() - 1, 1)]).build());
  sheet.setConditionalFormatRules(rules);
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

function addCheckboxes_(ctx, row, keys) {
  const t = table_(ctx);
  (keys || ['accept', 'reject', 'registered']).forEach((key) => {
    const cell = t.sheet.getRange(row._row, t.cols[key]);
    cell.insertCheckboxes();
    if (!isTrue_(row[key])) {
      cell.setValue(false);
      row[key] = false;
    }
  });
}

// Every email address with a valid ticket in the Tickets tab, or anywhere in the Registrations tab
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
  const tickets = ctx.book.getSheetByName(TAB.tickets);
  if (tickets && tickets.getLastRow() > 1) {
    const width = TICKET_COLUMNS.length;
    const heads = tickets.getRange(1, 1, 1, width).getValues()[0].map(headerName_);
    const email = heads.indexOf('Email');
    const status = heads.indexOf('Status');
    if (email !== -1) {
      tickets.getRange(2, 1, tickets.getLastRow() - 1, width).getValues().forEach((line) => {
        if (status !== -1 && String(line[status]).trim() === 'Cancelled') return;
        const address = normEmail_(line[email]);
        if (EMAIL_RE.test(address)) set[address] = true;
      });
    }
  }
  ctx.registeredSet = set;
  return set;
}

// invitation: also find someone invited who has not answered yet, or who said no
function rowByToken_(ctx, token, invitation) {
  const t = clean_(token, 100);
  if (!/^[a-f0-9]{32,40}$/.test(t)) throw UserError_('This portal link is not complete. Open the link from your email again, or copy all of it.');
  const row = table_(ctx).rows.find((r) => String(r.token).trim() === t);
  if (row && invitation && (row.decision === 'Invited' || row.decision === 'Declined')) return row;
  if (row && row.decision === 'Invited') throw UserError_('Please answer the invitation first. Reload this page to see it.');
  if (!row || row.decision !== 'Accepted') throw UserError_('This portal link is not active. If you think this is a mistake, reply to the email that had this link.');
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
      const typed = String(line[0]).trim();
      const name = OLD_EMAIL_NAMES[typed] || typed;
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
    if (key === 'registration') return '• Register for the workshop with this email address, so we can match it to you: ' + clean_(ctx.setting('Registration page'));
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
    note: clean_(row.inviteNote, 2000),
  };
}

// Sends one of the Emails tab messages to the person. Returns true when it went out.
// words: the {words} to fill in, when the email is not about a Participants row
function sendTemplate_(ctx, name, row, words) {
  const template = templates_(ctx)[name];
  const vars = words || emailVars_(ctx, row);
  // An empty {word} on a line of its own leaves no gap behind
  const message = fill_(template.message, vars).replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n');
  return sendMail_(ctx, clean_(row.email), fill_(template.subject, vars), message);
}

function sendMail_(ctx, to, subject, body, options) {
  try {
    const message = {
      to: to,
      subject: subject,
      body: body,
      htmlBody: emailHtml_(body),
      name: (options && options.name) || clean_(ctx.setting('Emails come from')) || 'ASTRA Workshop',
    };
    const replyTo = (options && options.replyTo) || clean_(ctx.setting('Replies go to'));
    if (EMAIL_RE.test(replyTo)) message.replyTo = replyTo;
    // The email service signs mail as astraworkshop.org, so it reaches inboxes instead of junk.
    // Without its key, or if it fails, the email goes out through Google as before.
    const key = ctx.props.getProperty('RESEND_API_KEY');
    if (key && serviceMail_(key, message)) {
      ctx.sent += 1;
      return true;
    }
    if (MailApp.getRemainingDailyQuota() < 1) {
      ctx.mailError = 'the daily email limit is reached';
      return false;
    }
    MailApp.sendEmail(message);
    ctx.sent += 1;
    return true;
  } catch (error) {
    ctx.mailError = String(error && error.message ? error.message : error);
    console.error('Email to ' + to + ' not sent: ' + ctx.mailError);
    return false;
  }
}

// Sends through Resend (resend.com). Returns false (and logs why) when it did not go out.
function serviceMail_(key, message) {
  const payload = {
    from: message.name.replace(/["<>,]/g, '') + ' <' + MAIL_FROM + '>',
    to: message.to.split(',').map((email) => email.trim()).filter(Boolean),
    subject: message.subject,
    text: message.body,
    html: message.htmlBody,
  };
  if (message.replyTo) payload.reply_to = message.replyTo;
  try {
    const response = UrlFetchApp.fetch('https://api.resend.com/emails', {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + key },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });
    const code = response.getResponseCode();
    if (code < 300) return true;
    console.warn('The email service answered ' + code + ' for "' + message.subject + '", so Google sends it: ' + response.getContentText().slice(0, 300));
  } catch (error) {
    console.warn('The email service could not be reached, so Google sends it: ' + (error && error.message ? error.message : error));
  }
  return false;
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
    addCheckboxes_(ctx, row, ['invite', 'accept', 'reject', 'registered']);
  }

  if (!isTrue_(row.registered) && has_(row.email) && registeredEmails_(ctx)[normEmail_(row.email)]) {
    setCell_(ctx, row, 'registered', true);
  }

  let note = '';
  if (canDecide_(row)) {
    const plan = decisionPlan_(row, ctx.now.getTime(), waitMs_(ctx));
    if (String(plan.pending) !== String(row.tickedAt || '')) setCell_(ctx, row, 'tickedAt', plan.pending);
    if (plan.due) {
      ctx.mailError = '';
      if (!sendDecision_(ctx, row, plan.due)) {
        note = 'Email not sent yet (' + (ctx.mailError || 'unknown problem') + '). It tries again every few minutes.';
      }
    } else if (plan.sendAt) {
      const at = Utilities.formatDate(new Date(plan.sendAt), ctx.tz, 'h:mm a');
      const kind = plan.pending.split('|')[0];
      if (kind === 'invite') note = 'Invitation goes out after ' + at + '. Untick Invite before then to cancel.';
      else if (kind === 'accept') note = (welcomes_(row) ? 'Welcome' : 'Acceptance') + ' email goes out after ' + at + '. Untick Accept before then to cancel.';
      else if (row.decision === 'Invited') note = 'Marked as declined after ' + at + ' (no email is sent). Untick Not accepted before then to cancel.';
      else note = '"Not accepted" email goes out after ' + at + '. Untick Not accepted before then to cancel.';
    } else {
      note = plan.note;
    }
    if (!note && row.decision === 'Invited') {
      note = 'Waiting for their answer' + (row.decidedAt instanceof Date ? ' (invited ' + Utilities.formatDate(row.decidedAt, ctx.tz, 'MMM d') + ')' : '') + '.';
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

// Accepting someone invited, or typed in without an abstract, sends Welcome instead of Accepted
function welcomes_(row) {
  return !!row.decision || !has_(row.title) || /^I-/.test(String(row.id).trim());
}

function sendDecision_(ctx, row, kind) {
  if (kind === 'invite' || kind === 'accept') {
    if (!has_(row.token)) setCell_(ctx, row, 'token', newToken_());
    if (!has_(row.portal)) setCell_(ctx, row, 'portal', portalUrl_(String(row.token).trim()));
  }
  if (kind === 'invite') {
    if (!sendTemplate_(ctx, 'Invitation', row)) return false;
    setCell_(ctx, row, 'decision', 'Invited');
  } else if (kind === 'accept') {
    personFolder_(ctx, row);
    if (!sendTemplate_(ctx, welcomes_(row) ? 'Welcome' : 'Accepted', row)) return false;
    setCell_(ctx, row, 'decision', 'Accepted');
  } else if (row.decision === 'Invited') {
    // They said no some other way: nothing to email
    setCell_(ctx, row, 'decision', 'Declined');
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
    syncTickets_(ctx); // new tickets mark people Registered in the same run
    if (!runPendingActions_(ctx)) checkAll_(ctx);
    refreshNames_(ctx);
    applyPicks_(ctx);
    programData_(ctx); // the Program tab's Check column and Participants' In program
    runArchivedSheet_(ctx.props);
  } finally {
    lock.releaseLock();
  }
}

// After "Archive this year", the archived Sheet's "Publish recordings and photos" box still works
// (checked by the timer). Its other boxes only say where to go instead.
function runArchivedSheet_(props) {
  const id = props.getProperty('PREVIOUS_SHEET_ID');
  if (!id) return;
  try {
    runPendingActions_(context_(id, Number(props.getProperty('YEAR')) - 1), ['Publish recordings and photos']);
  } catch (error) {
    console.error('Archived Sheet: ' + (error.stack || error));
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
  if ([TAB.people, TAB.start, TAB.registrations, TAB.program, TAB.guests, TAB.recordings].indexOf(name) === -1) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) return;
  try {
    const ctx = context_();
    if (e.source.getId() !== ctx.book.getId()) return; // an older year's Sheet
    if (name === TAB.people) {
      const first = Math.max(e.range.getRow(), 2);
      const last = e.range.getRow() + e.range.getNumRows() - 1;
      table_(ctx).rows.filter((row) => row._row >= first && row._row <= last).forEach((row) => processRow_(ctx, row));
      refreshNames_(ctx);
    } else if (name === TAB.registrations) {
      checkAll_(ctx); // a pasted export marks people Registered right away
    } else if (name === TAB.program) {
      applyPicks_(ctx);
      programData_(ctx); // refreshes the Check column
    } else if (name === TAB.guests) {
      checkGuests_(ctx);
      refreshNames_(ctx);
      programData_(ctx);
    } else if (name === TAB.recordings) {
      recordings_(ctx);
    } else {
      runPendingActions_(ctx);
    }
  } finally {
    lock.releaseLock();
  }
}

const ACTIONS = {
  'Check everything now': (ctx) => {
    syncTickets_(ctx);
    const sent = checkAll_(ctx);
    return 'Done at ' + Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a') + (sent ? '. Emails sent: ' + sent : '. No emails were due.');
  },
  'Send reminders now': (ctx) => {
    checkAll_(ctx);
    const sent = sendReminders_(ctx);
    return 'Sent ' + sent + ' reminder' + (sent === 1 ? '' : 's') + ' at ' + Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a') + (ctx.mailError ? '. Problem: ' + ctx.mailError : '');
  },
  'Publish event details': (ctx) => publishDetails_(ctx),
  'Publish working program': (ctx) => publishWebsite_(ctx, 'working'),
  'Publish final program': (ctx) => publishWebsite_(ctx, 'final'),
  'Publish recordings and photos': (ctx) => publishMedia_(ctx),
  'Archive this year': (ctx) => archiveYear_(ctx),
};

// The Start here action boxes, in order: [label, what it does]
function actionRows_(year) {
  return [
    ['Check everything now', 'Runs by itself every few minutes. Tick to run it right away.'],
    ['Send reminders now', 'Emails everyone accepted who still has something missing, and everyone invited who has not answered after a day (at most once a day each).'],
    ['Publish event details', 'Puts the Website tab on the ASTRA ' + year + ' pages: dates, venue, key dates, prices, and whether the call for abstracts and registration are open. It shows there about 2 minutes later.'],
    ['Publish working program', 'Puts the Program tab on the website as the working program, marked as still changing, with speakers\' affiliations, photos and bios. It shows there about 2 minutes later.'],
    ['Publish final program', 'The same, marked as the final program. Tick again after any late change.'],
    ['Publish recordings and photos', 'After the workshop: puts the Recordings tab and the photos in 05 Conference Photos > Website picks on the ASTRA ' + year + ' past workshop page. Still works after archiving.'],
    ['Archive this year', 'After the workshop: moves ASTRA ' + year + ' to Past Workshops on the website and starts ASTRA ' + (year + 1) + ' with a new Drive folder and a blank Sheet. Tick, then tick again within ' + ARCHIVE_CONFIRM_MINUTES + ' minutes to confirm.'],
  ];
}

// Runs every ticked action box on the Start here tab, writes its result and unticks it.
// Called on any edit of that tab and by the timer: when edits come quickly, Google can
// skip the edit trigger for one of them, and then the next check still picks the tick up.
// only: the actions allowed (an archived year's Sheet); any other ticked box just says where to go
function runPendingActions_(ctx, only) {
  const sheet = ctx.book.getSheetByName(TAB.start);
  if (!sheet || sheet.getLastRow() < 1) return 0;
  const lines = sheet.getRange(1, 1, sheet.getLastRow(), 2).getValues();
  let ran = 0;
  lines.forEach((line, i) => {
    const label = String(line[0]).trim();
    const action = ACTIONS[label];
    if (!action || !isTrue_(line[1])) return;
    const result = sheet.getRange(i + 1, 4);
    if (only && only.indexOf(label) === -1) {
      result.setValue('This Sheet is archived, so this box does nothing here. Use the ASTRA ' + (ctx.year + 1) + ' Sheet.');
      sheet.getRange(i + 1, 2).setValue(false);
      return;
    }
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

// Accepted people with something missing, and invited people who have not answered
// (once their invitation is a day old). At most one reminder a day each.
function sendReminders_(ctx) {
  let sent = 0;
  const dayAgo = ctx.now.getTime() - 20 * 3600 * 1000;
  const recent = (when) => when instanceof Date && when.getTime() > dayAgo;
  table_(ctx).rows.forEach((row) => {
    const invited = row.decision === 'Invited';
    if (invited && recent(row.decidedAt)) return;
    if (!invited && (row.decision !== 'Accepted' || statusOf_(row, ctx.setting) === 'Complete')) return;
    if (recent(row.remindedAt)) return;
    if (sendTemplate_(ctx, invited ? 'Invitation reminder' : 'Reminder', row)) {
      setCell_(ctx, row, 'remindedAt', ctx.now);
      sent += 1;
    }
  });
  return sent;
}

// ---------------------------------------------------------------------------
//  Website forms
// ---------------------------------------------------------------------------

// p: the first value of each field. all: every value, as lists (for a group of checkboxes)
function receiveForm_(p, all) {
  // Spam check: people never see the "website" field, so only bots fill it in
  if (has_(p.website)) return { ok: true };
  const form = clean_(p.form, 40);
  if (form !== 'Abstracts' && form !== 'Contact' && form !== 'Sponsorship') return { ok: false, error: 'Unknown form.' };
  return withLock_(() => {
    const ctx = context_();
    if (form === 'Abstracts') return receiveAbstract_(ctx, p);
    if (form === 'Sponsorship') return receiveSponsor_(ctx, p, all || {});
    return receiveMessage_(ctx, form, p);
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

// Contact messages: a tab named after the form, a column per field, in the order of the form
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
//  Sponsorship requests from the website (Sponsors tab)
// ---------------------------------------------------------------------------

// Sponsors tab: [key, header, width, note, example]
const SPONSOR_STATUSES = ['New', 'In touch', 'Confirmed', 'Not going ahead'];
const SPONSOR_COLUMNS = [
  ['received', 'Received', 110, 'Set automatically when someone sends the form on the Sponsorship page. You can also add a sponsor yourself on a new row.', AUTO],
  ['organization', 'Organization', 200, '', 'Acme Space Systems'],
  ['name', 'Contact', 170, '', 'Jane Smith'],
  ['email', 'Email', 220, '', 'jane.smith@acmespace.com'],
  ['interests', 'Interested in', 240, 'What they ticked on the form, separated by commas.', 'Provide refreshments, Have an exhibit table'],
  ['message', 'Message', 320, 'What they wrote on the form.', 'We would like to bring a rover to show.'],
  ['status', 'Status', 140, 'Starts as New. Change it as things move along: In touch, Confirmed or Not going ahead.', 'In touch'],
  ['notes', 'Notes', 260, 'For organizers only. Never emailed.', 'Sending coffee for 150'],
];
// The Sponsors tab as first made, with levels and add-ons (rebuilt while it is still empty)
const OLD_SPONSOR_HEADERS = ['Level', 'Add-ons', 'Amount'];
const OLD_TABS = ['Sponsor options'];

function buildSponsorsTab_(sheet) {
  headerRow_(sheet, SPONSOR_COLUMNS);
  const rows = sheet.getMaxRows() - 1;
  const at = (key) => SPONSOR_COLUMNS.findIndex((column) => column[0] === key) + 1;
  sheet.setFrozenColumns(at('organization'));
  sheet.getRange(2, 1, rows, SPONSOR_COLUMNS.length).setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sheet.getRange(2, at('received'), rows, 1).setNumberFormat('mmm d, yyyy');
  const status = sheet.getRange(2, at('status'), rows, 1);
  status.setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(SPONSOR_STATUSES, true).setAllowInvalid(true)
    .setHelpText('New, In touch, Confirmed or Not going ahead.').build());
  const rule = (text, background, color) => SpreadsheetApp.newConditionalFormatRule()
    .whenTextEqualTo(text).setBackground(background).setFontColor(color).setBold(text === 'Confirmed').setRanges([status]).build();
  sheet.setConditionalFormatRules([
    rule('New', '#FDF0D5', '#7A4B00'),
    rule('In touch', '#DDF3FD', '#0A4C78'),
    rule('Confirmed', '#D3F2DC', '#14622F'),
    rule('Not going ahead', '#F1F1F1', '#6B6B6B'),
  ]);
}

// The Sponsors tab (made if it is missing), with any column the script needs put back at the end
function sponsorsSheet_(ctx) {
  let sheet = ctx.book.getSheetByName(TAB.sponsors);
  if (!sheet) {
    sheet = ctx.book.insertSheet(TAB.sponsors, ctx.book.getNumSheets());
    buildSponsorsTab_(sheet);
  }
  const width = Math.max(sheet.getLastColumn(), 1);
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(headerName_);
  SPONSOR_COLUMNS.forEach((column) => {
    if (headers.indexOf(column[1]) !== -1) return;
    const header = sheet.getRange(1, headers.length + 1);
    header.setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4');
    setHeader_(header, column[1], column[4]);
    if (column[3]) header.setNote(column[3]);
    headers.push(column[1]);
  });
  const cols = {};
  SPONSOR_COLUMNS.forEach((column) => { cols[column[0]] = headers.indexOf(column[1]) + 1; });
  return { sheet: sheet, cols: cols, width: headers.length };
}

function receiveSponsor_(ctx, p, all) {
  const organization = clean_(p.organization, 300);
  const name = clean_(p.name, 200);
  const email = normEmail_(clean_(p.email, 200));
  if (!organization || !name || !EMAIL_RE.test(email)) throw UserError_('Please fill in your organization, name and email.');
  const interests = [].concat(all.interests || p.interests || [])
    .map((value) => clean_(value, 200)).filter((value, i, list) => value && list.indexOf(value) === i).slice(0, 20);
  const t = sponsorsSheet_(ctx);

  // The same request sent twice in a row (a double click) is kept once
  if (t.sheet.getLastRow() > 1) {
    const recent = t.sheet.getRange(2, 1, t.sheet.getLastRow() - 1, t.width).getValues().some((line) =>
      normEmail_(line[t.cols.email - 1]) === email && clean_(line[t.cols.organization - 1]) === organization
      && line[t.cols.received - 1] instanceof Date && ctx.now.getTime() - line[t.cols.received - 1].getTime() < 15 * 60000);
    if (recent) return { ok: true };
  }

  const values = {
    received: ctx.now,
    organization: organization,
    name: name,
    email: email,
    interests: interests.join(', '),
    message: clean_(p.message, 5000),
    status: 'New',
  };
  const line = new Array(t.width).fill('');
  Object.keys(values).forEach((key) => {
    line[t.cols[key] - 1] = values[key] instanceof Date ? values[key] : safe_(values[key]);
  });
  t.sheet.getRange(Math.max(t.sheet.getLastRow(), 1) + 1, 1, 1, t.width).setValues([line]);

  const choices = interests.length ? 'Interested in: ' + interests.join(', ') : '';
  sendTemplate_(ctx, 'Sponsorship received', { email: email }, {
    'first name': firstName_(name),
    name: name,
    organization: organization,
    choices: choices,
    year: ctx.year,
    website: SITE,
  });
  const details = [
    name + ' (' + email + ')',
    choices,
    values.message ? 'Message:\n' + values.message : '',
  ].filter(Boolean).join('\n\n');
  notifyOrganizers_(ctx, 'New sponsorship request from ' + organization, details, email);
  return { ok: true };
}

// ---------------------------------------------------------------------------
//  Speaker portal
// ---------------------------------------------------------------------------

function portalView_(token) {
  const ctx = context_();
  const row = rowByToken_(ctx, token, true);
  return portalState_(ctx, row, true);
}

// stage: 'invited' (waiting for their yes or no), 'declined' or 'confirmed'.
// The items show an invited person what a yes will ask of them.
function portalState_(ctx, row, withPhoto) {
  const req = requirements_(row.role, ctx.setting);
  const status = statusOf_(row, ctx.setting);
  const stage = row.decision === 'Invited' ? 'invited' : row.decision === 'Declined' ? 'declined' : 'confirmed';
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
      email: normEmail_(row.email),
    },
    deadline: clean_(ctx.setting('Upload deadline')),
    chunkBytes: CHUNK_BYTES,
    photo: '',
    program: null,
    stage: stage,
    note: stage === 'invited' ? clean_(row.inviteNote, 2000) : '',
  };
  if (stage !== 'confirmed') return state;
  const programStage = ctx.props.getProperty('PROGRAM_STAGE_' + ctx.year);
  if (programStage && has_(row.slot)) {
    try {
      state.program = { stage: programStage, sessions: JSON.parse(String(row.slot)), url: SITE + '/' + ctx.year + '/program/' };
    } catch (error) {
      // An unreadable slot just leaves the program out
    }
  }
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

// An invited person says yes or no on their portal page, with an optional message
function answerInvitation_(body) {
  const answer = clean_(body.answer, 10).toLowerCase();
  if (answer !== 'yes' && answer !== 'no') throw UserError_('Choose Yes or No.');
  const message = clean_(body.message, 2000);
  return withLock_(() => {
    const ctx = context_();
    const row = rowByToken_(ctx, body.t, true);
    const before = row.decision === 'Accepted' ? 'yes' : row.decision === 'Declined' ? 'no' : '';
    if (before === answer) return portalState_(ctx, row, false); // a second click
    if (before === 'yes') throw UserError_('You have already said yes. To change that, reply to your invitation email.');
    if (before === 'no') throw UserError_('You have already told us you can\u2019t take part. If you have changed your mind, reply to your invitation email.');
    const yes = answer === 'yes';
    const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d');
    if (message) {
      setCell_(ctx, row, 'notes', (has_(row.notes) ? String(row.notes) + '\n' : '') + 'Their reply (' + when + '): ' + message);
    }
    setCell_(ctx, row, 'decision', yes ? 'Accepted' : 'Declined');
    processRow_(ctx, row);
    if (yes && sendTemplate_(ctx, 'Welcome', row)) setCell_(ctx, row, 'decidedAt', ctx.now);

    const name = clean_(row.name) || clean_(row.email);
    const part = ROLES[row.role] ? ROLES[row.role].part : 'take part';
    const lines = [
      name + ' (' + clean_(row.email) + ') said ' + (yes ? 'YES' : 'no') + ' to your invitation to ' + part + ' at ASTRA ' + ctx.year + '.',
      message ? '\nTheir message:\n' + message : '\nThey did not add a message.',
      yes ? '\nThey are now Accepted. Their page asks them for: ' + (missingKeys_(row, ctx.setting).map(missingLabel_).join(', ') || 'nothing more') + '.'
        : '\nThey are marked Declined in Participants.',
      '\nID: ' + row.id,
    ];
    notifyOrganizers_(ctx, name + (yes ? ' accepted' : ' declined') + ' your invitation to ASTRA ' + ctx.year, lines.join('\n'), row.email);
    return portalState_(ctx, row, false);
  });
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
// Program tab columns: [key, header, width, note, example]. They are found by their header.
const PROGRAM_COLUMNS = [
  ['day', 'Day', 170, 'Like "Thursday, October 7". Sessions are grouped by day, in the order the days first appear.', 'Thursday, October 7'],
  ['theme', 'Day theme', 220, 'Optional. Fill it in on any one row of that day.', 'Space robotics'],
  ['time', 'Time', 90, 'Like "9:00 AM".', '9:00 AM'],
  ['kind', 'Kind', 140, 'Pick one, or type your own.', 'Panel'],
  ['title', 'Title', 320, 'For a talk or keynote with one speaker, leave it empty to use their title from Participants.', 'Panel 1: Robots in orbit'],
  ['speakers', 'Speakers', 300, 'Names, separated by commas. Pick them in "Add a speaker", or type them. Accepted participants and people on the Guests tab get their affiliation, photo and bio on the website. Other names are shown as typed.', 'Jane Smith, John Doe'],
  ['add', 'Add a speaker', 170, 'Pick a name to add it to Speakers on the same row. The list holds every accepted participant and everyone on the Guests tab.', 'Jane Smith'],
  ['moderator', 'Moderator', 220, 'Optional. A name, or "Name, Organization".', 'Ana Lee, Embry-Riddle'],
  ['room', 'Room', 120, 'Optional.', 'Ballroom A'],
  ['check', 'Check', 340, 'Set automatically: names not found, and speakers still missing a photo or bio.', AUTO],
];
const SESSION_KINDS = ['Keynote', 'Talk', 'Featured Talk', 'Panel', 'Poster Session', 'Fireside Chat', 'Technical Session', 'Career Session', 'Session', 'Break'];

// Guests tab: people on the program who did not come through the portal. [key, header, width, note, example]
const GUEST_COLUMNS = [
  ['name', 'Name', 200, 'Someone on the program who is not in Participants, like a dean giving opening remarks or an invited moderator. Once added here, they appear in the Program tab\'s "Add a speaker" lists.', 'Dr. Jane Smith'],
  ['org', 'Affiliation', 220, 'Optional.', 'Embry-Riddle'],
  ['bio', 'Bio', 420, 'Optional. Shown on the website\'s Program page.', 'Jane Smith is the dean of…'],
  ['photo', 'Photo', 280, 'Optional. A link to their photo in this account\'s Google Drive: right-click the photo in Drive, choose Share > Copy link, and paste it here. Any photo works; the website crops it to a circle.', 'https://drive.google.com/file/d/…'],
  ['check', 'Check', 300, 'Set automatically.', AUTO],
];

// Parts added after a Sheet was made: new tabs, the "Add a speaker" column and any
// missing action boxes on Start here (the old "Update website" box becomes "Publish working program")
// Emails a newer version added (Invitation, Invitation reminder) go in after the one before them,
// "Invited" is now called Welcome, and the line about {words} mentions {note}
function addEmails_(book) {
  const sheet = book.getSheetByName(TAB.emails);
  if (!sheet || sheet.getLastRow() < 2) return;
  const names = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map((line) => String(line[0]).trim());
  Object.keys(OLD_EMAIL_NAMES).forEach((old) => {
    const at = names.indexOf(old);
    const name = OLD_EMAIL_NAMES[old];
    if (at === -1 || names.indexOf(name) !== -1) return;
    sheet.getRange(at + 1, 1).setValue(name);
    sheet.getRange(at + 1, 4).setValue(DEFAULT_EMAILS.find((line) => line[0] === name)[3]);
    names[at] = name;
  });
  DEFAULT_EMAILS.forEach((line, i) => {
    if (i === 0 || names.indexOf(line[0]) !== -1) return;
    const after = names.indexOf(DEFAULT_EMAILS[i - 1][0]);
    if (after === -1) return;
    const row = after + 2;
    sheet.insertRowsBefore(row, 1);
    sheet.getRange(row, 1, 1, 4).setValues([line]).setVerticalAlignment('top').setWrap(true)
      .setFontWeight('normal').setFontColor('#000000').setBackground(null);
    names.splice(after + 1, 0, line[0]);
  });
  const help = names.findIndex((name) => name.indexOf('Words in {curly brackets}') === 0);
  if (help !== -1 && names[help] !== EMAIL_HELP) sheet.getRange(help + 1, 1).setValue(EMAIL_HELP);
}

function addNewParts_(ctx) {
  const book = ctx.book;
  const after = (name) => {
    const at = book.getSheets().map((sheet) => sheet.getName()).indexOf(name);
    return at === -1 ? book.getNumSheets() : at + 1;
  };
  if (!book.getSheetByName(TAB.names)) buildNamesTab_(book.insertSheet(TAB.names, book.getNumSheets()));
  if (!book.getSheetByName(TAB.program)) buildProgramTab_(book.insertSheet(TAB.program, after(TAB.people)), book);
  if (!book.getSheetByName(TAB.guests)) buildGuestsTab_(book.insertSheet(TAB.guests, after(TAB.program)));
  if (!book.getSheetByName(TAB.website)) buildWebsiteTab_(book.insertSheet(TAB.website, after(TAB.guests)), ctx.year);
  if (!book.getSheetByName(TAB.recordings)) buildRecordingsTab_(book.insertSheet(TAB.recordings, after(TAB.website)));
  if (!book.getSheetByName(TAB.tickets)) {
    const at = book.getSheets().map((sheet) => sheet.getName()).indexOf(TAB.registrations);
    buildTicketsTab_(book.insertSheet(TAB.tickets, at === -1 ? book.getNumSheets() : at));
  }
  const registrations = book.getSheetByName(TAB.registrations);
  if (registrations && String(registrations.getRange(1, 1).getValue()) === OLD_REGISTRATIONS_TEXT) registrations.getRange(1, 1).setValue(REGISTRATIONS_TEXT);
  // Tabs a newer version no longer uses go away while nobody has typed in them
  OLD_TABS.forEach((name) => {
    const old = book.getSheetByName(name);
    if (old && old.getLastRow() < 2) book.deleteSheet(old);
  });
  const sponsors = book.getSheetByName(TAB.sponsors);
  if (sponsors && sponsors.getLastRow() < 2 && sponsors.getLastColumn() > 0
    && sponsors.getRange(1, 1, 1, sponsors.getLastColumn()).getValues()[0].map(headerName_).some((header) => OLD_SPONSOR_HEADERS.indexOf(header) !== -1)) {
    const at = book.getSheets().map((sheet) => sheet.getName()).indexOf(TAB.sponsors);
    book.deleteSheet(sponsors);
    buildSponsorsTab_(book.insertSheet(TAB.sponsors, at));
  } else if (!sponsors) {
    buildSponsorsTab_(book.insertSheet(TAB.sponsors, after(TAB.registrations)));
  }
  const program = book.getSheetByName(TAB.program);
  const cols = programCols_(program);
  if (!cols.add && cols.speakers) {
    program.insertColumnAfter(cols.speakers);
    setUpAddColumn_(program, cols.speakers + 1, book);
  }

  // The gray example lines under the headers, and the Example columns
  [[TAB.program, PROGRAM_COLUMNS], [TAB.guests, GUEST_COLUMNS], [TAB.recordings, RECORDING_COLUMNS],
    [TAB.sponsors, SPONSOR_COLUMNS], [TAB.tickets, TICKET_COLUMNS]].forEach((tab) => {
    refreshHeaders_(book.getSheetByName(tab[0]), tab[1], 4);
  });
  updateWebsiteTab_(book.getSheetByName(TAB.website), ctx.year);
  exampleColumn_(book.getSheetByName(TAB.website), websiteRows_(ctx.year), 3);
  exampleColumn_(book.getSheetByName(TAB.settings), defaultSettings_(ctx.year), 3);

  addEmails_(book);

  const start = book.getSheetByName(TAB.start);
  if (!start || start.getLastRow() < 1) return;
  const labels = start.getRange(1, 1, start.getLastRow(), 1).getValues().map((line) => String(line[0]).trim());
  // A Sheet from before a newer version added "How it works" lines gets the new list
  // (kept as it is once it has them all, so organizers may reword them)
  const steps = startSteps_(ctx.year);
  const first = labels.findIndex((label) => /^1\. /.test(label));
  if (first !== -1) {
    let last = first;
    while (last + 1 < labels.length && /^\d+\. /.test(labels[last + 1])) last += 1;
    const count = last - first + 1;
    if (count < steps.length) {
      start.insertRowsBefore(last + 2, steps.length - count);
      start.getRange(first + 1, 1, steps.length, 1).setValues(steps.map((step) => [step]))
        .setWrap(true).setVerticalAlignment('top').setFontWeight('normal').setFontColor('#000000').setBackground(null);
      labels.splice(first, count, ...steps);
    }
  }
  OLD_STEPS.forEach((step) => {
    const at = labels.indexOf(step[0]);
    if (at === -1) return;
    start.getRange(at + 1, 1).setValue(step[1]);
    labels[at] = step[1];
  });
  const rows = actionRows_(ctx.year);
  const renamed = labels.indexOf('Update website');
  const working = rows.findIndex((action) => action[0] === 'Publish working program');
  if (renamed !== -1 && labels.indexOf(rows[working][0]) === -1) {
    start.getRange(renamed + 1, 1).setValue(rows[working][0]);
    start.getRange(renamed + 1, 3).setValue(rows[working][1]);
    labels[renamed] = rows[working][0];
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
  // Descriptions a newer version reworded
  const texts = start.getRange(1, 3, start.getLastRow(), 1).getValues();
  rows.forEach((action) => {
    const at = labels.indexOf(action[0]);
    if (at !== -1 && String(texts[at][0]) !== action[1]) start.getRange(at + 1, 3).setValue(action[1]);
  });
}

// Header row of a tab made by the script: bold, tinted, with a note on each header
// columns: [key, header, width, note, example]
function headerRow_(sheet, columns) {
  sheet.getRange(1, 1, 1, columns.length).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4');
  columns.forEach((column, i) => {
    setHeader_(sheet.getRange(1, i + 1), column[1], column[4]);
    sheet.setColumnWidth(i + 1, column[2]);
    if (column[3]) sheet.getRange(1, i + 1).setNote(column[3]);
  });
  headerLook_(sheet, columns.length);
  sheet.setFrozenRows(1);
}

function buildProgramTab_(sheet, book) {
  headerRow_(sheet, PROGRAM_COLUMNS);
  const width = PROGRAM_COLUMNS.length;
  const at = (key) => PROGRAM_COLUMNS.findIndex((column) => column[0] === key) + 1;
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, 1, rows, width).setVerticalAlignment('top').setWrap(true);
  // Plain text, so Sheets keeps "9:00 AM" and "Thursday, October 7" as typed
  sheet.getRange(2, 1, rows, width - 1).setNumberFormat('@');
  sheet.getRange(2, at('kind'), rows, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(SESSION_KINDS, true).setAllowInvalid(true).build());
  setUpAddColumn_(sheet, at('add'), book);
  sheet.getRange(1, at('check'), rows + 1, 1).setBackground('#EEEEEE').setFontColor('#555555');
}

// The "Add a speaker" column: a list of names that the script moves into Speakers
function setUpAddColumn_(sheet, col, book) {
  const column = PROGRAM_COLUMNS.find((item) => item[0] === 'add');
  sheet.getRange(1, col).setNote(column[3]).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4');
  setHeader_(sheet.getRange(1, col), column[1], column[4]);
  sheet.setColumnWidth(col, column[2]);
  const names = book.getSheetByName(TAB.names);
  sheet.getRange(2, col, sheet.getMaxRows() - 1, 1).clearDataValidations().setBackground('#F4F8FC').setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(names.getRange(2, 1, names.getMaxRows() - 1, 1), true)
      .setAllowInvalid(true).setHelpText('Pick a name to add it to Speakers.').build());
}

// A hidden tab holding the names offered in "Add a speaker"
function buildNamesTab_(sheet) {
  sheet.getRange(1, 1).setValue('Names offered in the Program tab ("Add a speaker"). Filled automatically from Participants and Guests.')
    .setFontWeight('bold');
  sheet.setColumnWidth(1, 320);
  sheet.hideSheet();
}

function buildGuestsTab_(sheet) {
  headerRow_(sheet, GUEST_COLUMNS);
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, 1, rows, GUEST_COLUMNS.length).setVerticalAlignment('top').setWrap(true);
  sheet.getRange(1, GUEST_COLUMNS.length, rows + 1, 1).setBackground('#EEEEEE').setFontColor('#555555');
}

// Program tab columns by header: { day: 1, ... } (0 for a missing column) and the tab's width
function programCols_(sheet) {
  const width = Math.max(sheet.getLastColumn(), PROGRAM_COLUMNS.length);
  const headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(headerName_);
  const cols = { width: width };
  PROGRAM_COLUMNS.forEach((column) => { cols[column[0]] = headers.indexOf(column[1]) + 1; });
  return cols;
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

// The Drive file id in a sharing link (or a bare id)
function driveId_(link) {
  const value = String(link == null ? '' : link).trim();
  const match = /\/d\/([-\w]+)/.exec(value) || /[?&]id=([-\w]+)/.exec(value) || /^([-\w]{6,})$/.exec(value);
  return match ? match[1] : '';
}

// Guests tab rows by loose name: { key: { name, org, bio, photo, _row } }
function guests_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.guests);
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, GUEST_COLUMNS.length).getValues().forEach((line, i) => {
    const name = clean_(line[0], 200);
    if (!name || out[nameKey_(name)]) return;
    out[nameKey_(name)] = { _row: i + 2, name: name, org: clean_(line[1], 200), bio: clean_(line[2], 6000), photo: clean_(line[3], 500) };
  });
  return out;
}

// Fills the Guests tab's Check column: does each photo link open?
function checkGuests_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.guests);
  if (!sheet || sheet.getLastRow() < 2) return;
  const lines = sheet.getRange(2, 1, sheet.getLastRow() - 1, GUEST_COLUMNS.length).getValues();
  const checks = lines.map((line) => {
    if (!has_(line[0])) return [''];
    if (!has_(line[3])) return ['OK. Add a photo link to show their photo.'];
    return [guestPhotoFile_(line[3]) ? 'OK' : 'This photo link does not open from the ASTRA Workshop account. Put the photo in this account\'s Drive, or share it with this account.'];
  });
  writeColumn_(sheet, GUEST_COLUMNS.length, checks);
}

function guestPhotoFile_(link) {
  const id = driveId_(link);
  if (!id) return null;
  try {
    const file = DriveApp.getFileById(id);
    return file.isTrashed() ? null : file;
  } catch (error) {
    return null;
  }
}

// Writes one column from row 2 down, only when something changed
function writeColumn_(sheet, col, values) {
  if (!values.length) return false;
  const range = sheet.getRange(2, col, values.length, 1);
  const current = range.getValues().map((line) => String(line[0]));
  if (current.join('\n') === values.map((line) => String(line[0])).join('\n')) return false;
  range.setValues(values);
  return true;
}

// Every accepted participant and guest, for the "Add a speaker" lists
function refreshNames_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.names);
  if (!sheet) return;
  const seen = {};
  const names = [];
  const add = (name) => {
    const value = clean_(name, 200);
    if (!value || seen[nameKey_(value)]) return;
    seen[nameKey_(value)] = true;
    names.push(value);
  };
  table_(ctx).rows.forEach((row) => { if (row.decision === 'Accepted') add(row.name); });
  const guests = guests_(ctx);
  Object.keys(guests).forEach((key) => add(guests[key].name));
  names.sort((a, b) => a.localeCompare(b));
  const old = sheet.getLastRow() > 1 ? sheet.getRange(2, 1, sheet.getLastRow() - 1, 1).getValues().map((line) => String(line[0])) : [];
  if (old.join('\n') === names.join('\n')) return;
  if (old.length) sheet.getRange(2, 1, old.length, 1).setValue('');
  if (names.length) sheet.getRange(2, 1, names.length, 1).setValues(names.map((name) => [name]));
}

// Moves names picked in "Add a speaker" into Speakers on the same row
function applyPicks_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.program);
  if (!sheet || sheet.getLastRow() < 2) return 0;
  const cols = programCols_(sheet);
  if (!cols.add || !cols.speakers) return 0;
  const picks = sheet.getRange(2, cols.add, sheet.getLastRow() - 1, 1).getValues();
  let moved = 0;
  picks.forEach((line, i) => {
    const name = clean_(line[0], 200);
    if (!name) return;
    const cell = sheet.getRange(i + 2, cols.speakers);
    const names = splitNames_(cell.getValue());
    if (!names.some((other) => nameKey_(other) === nameKey_(name))) names.push(name);
    cell.setValue(names.join(', '));
    sheet.getRange(i + 2, cols.add).setValue('');
    moved += 1;
  });
  return moved;
}

// "Day 1 · Thursday, March 4 · 9:00 AM", for the In program column
function slotText_(slot) {
  return [slot.day, slot.time].filter(Boolean).join(' · ') + (slot.kind === 'Moderator' ? ' (moderator)' : '');
}

// Reads the Program tab into the website's program data, and fills the Check column and
// Participants' In program column. publishing: also gets the photos from Drive.
function programData_(ctx, publishing) {
  const sheet = ctx.book.getSheetByName(TAB.program);
  const data = { timezone: clean_(ctx.setting('Program time zone')), days: [], speakers: [], posters: [], photos: {}, slots: {}, unplaced: [] };
  if (!sheet) return data;
  const rows = table_(ctx).rows;
  const accepted = {};
  rows.forEach((row) => {
    if (row.decision === 'Accepted' && has_(row.name)) accepted[nameKey_(row.name)] = row;
  });
  const guests = guests_(ctx);

  const bySpeaker = {};
  const slugs = {};
  const newSlug = (name, extra) => {
    let id = slug_(name);
    while (slugs[id]) id += '-' + extra;
    slugs[id] = true;
    return id;
  };
  const speakerFor = (row, sessionTitle, notes) => {
    if (bySpeaker[row.id]) return bySpeaker[row.id];
    const id = newSlug(row.name, String(row.id).slice(-3));
    const shown = String(row.website).trim() === 'Yes';
    const person = { id: id, name: clean_(row.name), org: clean_(row.affiliation), role: clean_(row.role), talk: clean_(row.title) || sessionTitle };
    if (shown && has_(row.bio)) person.bio = clean_(row.bio, 6000);
    let photo = shown && has_(row.headshot);
    if (photo && publishing) {
      const file = headshotFile_(row);
      photo = Boolean(file);
      if (file) {
        person.photo = id + '.jpg';
        data.photos[person.photo] = file.getBlob().getBytes();
      }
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
  const guestFor = (guest, sessionTitle, kind, notes) => {
    const key = 'guest:' + nameKey_(guest.name);
    if (bySpeaker[key]) return bySpeaker[key];
    const id = newSlug(guest.name, 'guest');
    const person = { id: id, name: guest.name, org: guest.org, role: kind === 'Session' ? 'Guest' : kind, talk: sessionTitle };
    if (guest.bio) person.bio = guest.bio;
    if (guest.photo && publishing) {
      const file = guestPhotoFile_(guest.photo);
      const image = file ? imageBytes_(file, 800) : null;
      if (image) {
        person.photo = id + '.' + image.ext;
        data.photos[person.photo] = image.bytes;
      } else {
        notes.push('the photo link for ' + guest.name + ' does not open');
      }
    }
    bySpeaker[key] = person;
    data.speakers.push(person);
    return person;
  };
  const place = (row, slot) => {
    if (!data.slots[row.id]) data.slots[row.id] = [];
    data.slots[row.id].push(slot);
  };

  const last = sheet.getLastRow();
  const cols = programCols_(sheet);
  // As shown in the Sheet, so a time or date Sheets converted still reads "9:00 AM"
  const lines = last > 1 ? sheet.getRange(2, 1, last - 1, cols.width).getDisplayValues() : [];
  const checks = [];
  const dayAt = {};
  let posterSlot = null;
  lines.forEach((line) => {
    const cell = {};
    PROGRAM_COLUMNS.forEach((column) => { cell[column[0]] = cols[column[0]] ? line[cols[column[0]] - 1] : ''; });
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
    let title = clean_(cell.title, 300);
    if (!title && names.length === 1 && accepted[nameKey_(names[0])]) title = clean_(accepted[nameKey_(names[0])].title, 300);
    const slot = { day: dayTitle, time: clean_(cell.time, 40), kind: kind, title: title };
    if (has_(cell.room)) slot.room = clean_(cell.room, 120);
    if (!posterSlot && /poster/i.test(kind)) posterSlot = slot;
    const people = names.map((name) => {
      const row = accepted[nameKey_(name)];
      if (row) {
        place(row, slot);
        const person = kind === 'Break' ? null : speakerFor(row, title, notes);
        const entry = { name: clean_(row.name) };
        if (has_(row.affiliation)) entry.org = clean_(row.affiliation);
        if (person) entry.speaker = person.id;
        return entry;
      }
      const guest = guests[nameKey_(name)];
      if (guest) {
        const person = kind === 'Break' ? null : guestFor(guest, title, kind, notes);
        const entry = { name: guest.name };
        if (guest.org) entry.org = guest.org;
        if (person) entry.speaker = person.id;
        return entry;
      }
      notes.push(name + ' is not an accepted participant or a guest, so is shown as typed');
      return { name: name };
    });
    if (has_(cell.moderator)) {
      const moderator = accepted[nameKey_(String(cell.moderator).split(',')[0])];
      if (moderator) place(moderator, { day: dayTitle, time: slot.time, kind: 'Moderator', title: title, room: slot.room });
    }
    if (!title) notes.push('no title');
    const session = { time: slot.time, kind: kind, title: title };
    if (people.length) session.people = people;
    if (has_(cell.moderator)) session.moderator = clean_(cell.moderator, 200);
    if (slot.room) session.room = slot.room;
    day.sessions.push(session);
    checks.push([notes.length ? notes.join('; ') : 'OK']);
  });

  rows
    .filter((row) => row.decision === 'Accepted' && row.role === 'Poster' && has_(row.name))
    .sort((a, b) => clean_(a.name).localeCompare(clean_(b.name)))
    .forEach((row) => {
      const poster = { name: clean_(row.name), title: clean_(row.title, 300) };
      if (has_(row.affiliation)) poster.org = clean_(row.affiliation);
      data.posters.push(poster);
      if (!data.slots[row.id] && posterSlot) place(row, posterSlot);
    });

  if (cols.check) writeColumn_(sheet, cols.check, checks);

  // Participants: where each accepted person is, or "Not yet"
  const inProgram = rows.map((row) => {
    if (row.decision !== 'Accepted' || !has_(row.name)) return [''];
    if (data.slots[row.id]) return [data.slots[row.id].map(slotText_).join('; ')];
    if (row.role === 'Poster') return ['With the posters'];
    data.unplaced.push(clean_(row.name));
    return ['Not yet'];
  });
  const t = table_(ctx);
  if (writeColumn_(t.sheet, t.cols.inProgram, inProgram)) rows.forEach((row, i) => { row.inProgram = inProgram[i][0]; });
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

// A photo as JPEG or PNG bytes at most `size` pixels on its long side: { bytes, ext }, or null.
// Large photos (and phone formats like HEIC) come through Drive's own resized preview.
function imageBytes_(file, size) {
  const type = file.getMimeType();
  const small = file.getSize() <= 1.5 * 1024 * 1024;
  if (small && (type === 'image/jpeg' || type === 'image/png')) {
    return { bytes: file.getBlob().getBytes(), ext: type === 'image/png' ? 'png' : 'jpg' };
  }
  try {
    const auth = { headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
    const meta = UrlFetchApp.fetch('https://www.googleapis.com/drive/v3/files/' + file.getId() + '?fields=thumbnailLink', auth);
    const link = meta.getResponseCode() === 200 ? JSON.parse(meta.getContentText()).thumbnailLink : '';
    if (link) {
      const sized = /=s\d+$/.test(link) ? link.replace(/=s\d+$/, '=s' + size) : link + '=s' + size;
      const image = UrlFetchApp.fetch(sized, auth);
      if (image.getResponseCode() === 200) {
        const bytes = image.getContent();
        return { bytes: bytes, ext: (bytes[0] & 255) === 0x89 ? 'png' : 'jpg' };
      }
    }
  } catch (error) {
    console.error('No preview for ' + file.getName() + ': ' + error);
  }
  // No preview yet: a JPEG or PNG up to 10 MB still works (the website shrinks it)
  if ((type === 'image/jpeg' || type === 'image/png') && file.getSize() <= 10 * 1024 * 1024) {
    return { bytes: file.getBlob().getBytes(), ext: type === 'image/png' ? 'png' : 'jpg' };
  }
  return null;
}

// "Publish working program" / "Publish final program": the program data file and
// photos, in one commit to the website. stage is 'working' or 'final'.
function publishWebsite_(ctx, stage) {
  const token = ctx.props.getProperty('GITHUB_TOKEN');
  if (!token) return NEEDS_KEY;
  const data = programData_(ctx, true);
  const photoDir = 'src/assets/speakers/' + ctx.year + '/';
  const files = {};
  Object.keys(data.photos).forEach((name) => { files[photoDir + name] = data.photos[name]; });
  const json = { year: ctx.year, stage: stage, timezone: data.timezone, days: data.days, speakers: data.speakers, posters: data.posters };
  files['src/data/program/' + ctx.year + '.json'] = textBytes_(JSON.stringify(json, null, 2) + '\n');
  const message = stage === 'final' ? 'Publish the ' + ctx.year + ' final program' : 'Update the ' + ctx.year + ' working program';
  const changed = commitFiles_(token, files, photoDir, message);
  const sessions = data.days.reduce((sum, day) => sum + day.sessions.length, 0);
  saveSlots_(ctx, data, sessions ? stage : '');
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a');
  const unplaced = data.unplaced.length ? ' Not in the program yet: ' + data.unplaced.join(', ') + '.' : '';
  if (!changed) return 'Checked at ' + when + '. The website already shows this ' + stage + ' program.' + unplaced;
  if (!sessions) return 'Published at ' + when + ': the Program tab is empty, so the website hides its Program page in about 2 minutes.';
  return 'Published the ' + stage + ' program at ' + when + ': ' + sessions + ' session' + (sessions === 1 ? '' : 's') + ', ' + data.speakers.length + ' speaker' + (data.speakers.length === 1 ? '' : 's') + '. The website shows it in about 2 minutes.' + unplaced;
}

// What the portal shows each person about their sessions, as published
function saveSlots_(ctx, data, stage) {
  ctx.props.setProperty('PROGRAM_STAGE_' + ctx.year, stage);
  const t = table_(ctx);
  const values = t.rows.map((row) => [stage && data.slots[row.id] ? JSON.stringify(data.slots[row.id]) : '']);
  if (writeColumn_(t.sheet, t.cols.slot, values)) t.rows.forEach((row, i) => { row.slot = values[i][0]; });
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
//  Website tab: the event details on the ASTRA <year> pages
// ---------------------------------------------------------------------------

const OPEN_STATES = ['Not yet open', 'Open', 'Closed'];
const TBA = 'To be announced';
// [label, kind, what it changes]. kind: section, date, text, state, number, price
// [label, kind, what it changes, example]
function websiteRows_(year) {
  return [
    ['The workshop', 'section', '', ''],
    ['First day', 'date', 'Leave empty until the dates are confirmed; the website shows "To be announced" until then.', 'October 7, ' + year],
    ['Last day', 'date', 'The same as the first day for a one-day workshop.', 'October 8, ' + year],
    ['Venue', 'text', 'Like "Duva Ballrooms, Henderson Welcome Center, Embry-Riddle Aeronautical University".', 'Duva Ballrooms, Henderson Welcome Center, Embry-Riddle Aeronautical University'],
    ['City', 'text', 'Like "Daytona Beach, FL".', 'Daytona Beach, FL'],
    ['Key dates', 'section', 'A date, or text like "Early ' + year + '". Shown in the dates table on the ASTRA ' + year + ' page.', ''],
    ['Call for abstracts opens', 'text', '', 'March 1, ' + year],
    ['Abstract deadline', 'text', '', 'June 30, ' + year],
    ['Decisions sent', 'text', '', 'Late July ' + year],
    ['Registration opens', 'text', '', 'May 1, ' + year],
    ['Call for abstracts', 'section', '', ''],
    ['Abstract form', 'state', 'Open: the form on the Call for Abstracts page sends abstracts to this Sheet. Not yet open: the form is only a preview. Closed: the page says the call has ended.', 'Open'],
    ['Abstract word limit', 'number', 'Like 300. Leave empty for no limit.', '300'],
    ['Registration', 'section', '', ''],
    ['Registration status', 'state', 'Open shows the checkout below on the Registration page.', 'Open'],
    ['Students and Faculty price', 'price', 'Like $25 or Free. Leave the prices empty once Ticket Tailor is connected: the passes and prices then come from there. Empty without it shows "To be announced".', 'Free'],
    ['Military and Government price', 'price', '', '$75'],
    ['Industry price', 'price', '', '$150'],
    ['Checkout link', 'text', 'Leave empty once Ticket Tailor is connected: the published event\'s checkout then appears on the Registration page by itself. Without the connection, paste the link from Ticket Tailor\'s embed code (Promote > Website embed code, pick the event), which starts https://www.tickettailor.com/checkout/. Any other link, like an event page, shows a Register now button instead.', 'https://www.tickettailor.com/checkout/new-session/id/123456/chk/ab12cd/'],
    ['Sponsorship', 'section', '', ''],
    ['Sponsorship packet', 'text', 'Optional. A link to the packet, like a PDF in Drive shared with "Anyone with the link".', 'https://drive.google.com/file/d/…/view'],
  ];
}

// The gray Example column on the Website and Settings tabs (column D). Also fills it in on a
// tab made before it existed. lines: [label, …] with the example at exampleAt.
function exampleColumn_(sheet, lines, exampleAt) {
  if (!sheet || sheet.getLastRow() < 2) return;
  const labels = sheet.getRange(1, 1, sheet.getLastRow(), 1).getValues().map((line) => String(line[0]).trim());
  const range = sheet.getRange(1, 4, labels.length, 1);
  const current = range.getValues().map((line) => String(line[0]));
  const want = labels.map((label, i) => {
    if (i === 0) return 'Example';
    const line = lines.find((item) => item[0] === label);
    return line && line[exampleAt] !== '' && line[exampleAt] != null ? String(line[exampleAt]) : current[i];
  });
  if (current.join('\n') === want.join('\n')) return;
  // Kept as typed, so Sheets does not turn "300" or a date into a number
  range.setNumberFormat('@').setValues(want.map((value) => [value]));
  sheet.getRange(2, 4, labels.length - 1, 1).setFontStyle('italic').setFontColor('#6B6B6B').setWrap(true).setVerticalAlignment('top');
  sheet.getRange(1, 4).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4');
  sheet.setColumnWidth(4, 300);
}

// Website tab rows an earlier version named differently: [old, new]
const OLD_WEBSITE_LABELS = [
  ['Student price', 'Students and Faculty price'],
  ['Academic and Government price', 'Military and Government price'],
];

// Renames rows an earlier version named differently, and brings the "What it changes" notes up to date
function updateWebsiteTab_(sheet, year) {
  if (!sheet || sheet.getLastRow() < 2) return;
  const values = sheet.getRange(1, 1, sheet.getLastRow(), 3).getValues();
  const labels = values.map((line) => String(line[0]).trim());
  const lines = websiteRows_(year);
  values.forEach((line, i) => {
    const renamed = OLD_WEBSITE_LABELS.find((pair) => pair[0] === labels[i]);
    if (renamed && labels.indexOf(renamed[1]) === -1) {
      sheet.getRange(i + 1, 1).setValue(renamed[1]);
      labels[i] = renamed[1];
    }
    const want = lines.find((item) => item[0] === labels[i]);
    if (i > 0 && want && want[1] !== 'section' && want[2] && String(line[2]) !== want[2]) sheet.getRange(i + 1, 3).setValue(want[2]);
  });
}

function buildWebsiteTab_(sheet, year) {
  const lines = websiteRows_(year);
  sheet.getRange(1, 1, 1, 3).setValues([['Detail', 'Value', 'What it changes']]).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#E8ECF4');
  sheet.getRange(2, 1, lines.length, 3).setValues(lines.map((line) => [line[0], line[1] === 'state' ? OPEN_STATES[0] : '', line[2]]))
    .setVerticalAlignment('top').setWrap(true);
  lines.forEach((line, i) => {
    const row = i + 2;
    if (line[1] === 'section') {
      sheet.getRange(row, 1, 1, 3).setFontWeight('bold').setFontColor('#0A1B45').setBackground('#FDF0D5');
    } else if (line[1] === 'date') {
      sheet.getRange(row, 2).setNumberFormat('mmmm d, yyyy').setDataValidation(
        SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(true).setHelpText('A date, like ' + 'October 7, ' + year + '.').build());
    } else if (line[1] === 'state') {
      sheet.getRange(row, 2).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(OPEN_STATES, true).setAllowInvalid(false).build());
    } else {
      sheet.getRange(row, 2).setNumberFormat('@');
    }
  });
  sheet.getRange(2, 3, lines.length, 1).setFontColor('#555555');
  sheet.setColumnWidth(1, 240);
  sheet.setColumnWidth(2, 320);
  sheet.setColumnWidth(3, 520);
  sheet.setFrozenRows(1);
  exampleColumn_(sheet, lines, 3);
}

function isDate_(value) {
  return Boolean(value) && typeof value === 'object' && typeof value.getTime === 'function' && !isNaN(value.getTime());
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad2_ = (n) => (n < 10 ? '0' : '') + n;
const longDate_ = (d) => MONTHS[d.getMonth()] + ' ' + d.getDate() + ', ' + d.getFullYear();
const isoDate_ = (d) => d.getFullYear() + '-' + pad2_(d.getMonth() + 1) + '-' + pad2_(d.getDate());

// The workshop's dates as the website writes them: "October 7–8, 2027" and "Oct 7–8"
function dateRange_(first, last) {
  if (!isDate_(first)) return null;
  const end = isDate_(last) && last.getTime() > first.getTime() ? last : first;
  const m1 = MONTHS[first.getMonth()];
  const m2 = MONTHS[end.getMonth()];
  const d1 = first.getDate();
  const d2 = end.getDate();
  let long;
  let short;
  if (end === first) {
    long = m1 + ' ' + d1 + ', ' + first.getFullYear();
    short = m1.slice(0, 3) + ' ' + d1;
  } else if (first.getFullYear() !== end.getFullYear()) {
    long = longDate_(first) + ' – ' + longDate_(end);
    short = m1.slice(0, 3) + ' ' + d1 + ' – ' + m2.slice(0, 3) + ' ' + d2;
  } else if (first.getMonth() === end.getMonth()) {
    long = m1 + ' ' + d1 + '–' + d2 + ', ' + end.getFullYear();
    short = m1.slice(0, 3) + ' ' + d1 + '–' + d2;
  } else {
    long = m1 + ' ' + d1 + ' – ' + m2 + ' ' + d2 + ', ' + end.getFullYear();
    short = m1.slice(0, 3) + ' ' + d1 + ' – ' + m2.slice(0, 3) + ' ' + d2;
  }
  return { dates: long, short: short, start: isoDate_(first), end: isoDate_(end) };
}

// The Website tab as { label: value }, dates kept as dates
function websiteValues_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.website);
  const out = {};
  if (!sheet || sheet.getLastRow() < 2) return out;
  const range = sheet.getRange(1, 1, sheet.getLastRow(), 2);
  const shown = range.getDisplayValues();
  range.getValues().forEach((line, i) => {
    const label = String(line[0]).trim();
    if (label && !(label in out)) out[label] = isDate_(line[1]) ? line[1] : typeof line[1] === 'number' ? line[1] : clean_(shown[i][1], 20000);
  });
  return out;
}

// The details file the website reads (src/data/details/<year>.json). Only what the Sheet sets;
// the rest comes from the year's .yaml file.
function websiteDetails_(ctx) {
  const v = websiteValues_(ctx);
  const text = (label) => (isDate_(v[label]) ? longDate_(v[label]) : clean_(v[label], 300));
  const state = (label) => (OPEN_STATES.indexOf(text(label)) !== -1 ? text(label) : OPEN_STATES[0]);
  const out = { year: ctx.year };

  const when = dateRange_(v['First day'], v['Last day']);
  if (when) Object.assign(out, { dates: when.dates, start_date: when.start, end_date: when.end, short_dates: when.short });
  else if (text('First day')) out.dates = text('First day');
  const venue = text('Venue');
  const city = text('City');
  if (venue) out.venue = venue;
  if (city) Object.assign(out, { location: city, short_location: city });
  if (out.dates) out.summary = out.dates + (city ? ' in ' + city : '') + '.';
  else if (city) out.summary = 'In ' + city + '. Dates to be announced.';

  const opens = text('Call for abstracts opens');
  const deadline = text('Abstract deadline');
  const decisions = text('Decisions sent');
  const regOpens = text('Registration opens');
  out.key_dates = [
    { milestone: 'Call for abstracts opens', date: opens || TBA },
    { milestone: 'Abstract deadline', date: deadline || TBA },
  ];
  if (decisions) out.key_dates.push({ milestone: 'Decisions sent', date: decisions });
  out.key_dates.push({ milestone: 'Registration opens', date: regOpens || TBA }, { milestone: 'Workshop', date: out.dates || TBA });

  const call = state('Abstract form');
  out.abstracts = {
    open: call === 'Open',
    status: call,
    notice: { 'Not yet open': 'The call for abstracts is not open yet.', Open: 'The call for abstracts is open.', Closed: 'The call for abstracts is closed.' }[call],
    notice_detail: call === 'Open'
      ? (deadline ? 'Send your abstract by ' + deadline + '.' : 'Send your abstract with the form on this page.')
      : call === 'Closed'
        ? 'Thank you to everyone who sent an abstract. Decisions are sent by email.'
        : (opens ? 'Opening date: ' + opens + '.' : 'The opening date and the deadline will be posted on this page.'),
    dates: [
      { label: 'Call opens', date: opens || TBA },
      { label: 'Deadline', date: deadline || TBA },
      { label: 'Decisions', date: decisions || TBA },
    ],
  };
  const words = Number(v['Abstract word limit']);
  if (words > 0) out.abstracts.word_limit = String(Math.round(words));

  const reg = state('Registration status');
  const tt = ticketTailorEvent_(ctx);
  const checkout = clean_(v['Checkout link'], 20000) || (tt ? tt.url : '');
  const prices = {};
  Object.keys(v).forEach((label) => {
    const match = /^(.+) price$/.exec(label);
    if (!match || !has_(v[label])) return;
    prices[match[1]] = typeof v[label] === 'number' ? '$' + v[label] : clean_(v[label], 60);
  });
  const isLink = /^https?:\/\/\S+$/i.test(checkout);
  // A Ticket Tailor checkout link shows the checkout on the Registration page itself
  const onPage = !isLink || TICKET_TAILOR_CHECKOUT.test(checkout);
  out.registration = {
    status: reg,
    notice: { 'Not yet open': 'Registration is not open yet.', Open: 'Registration is open.', Closed: 'Registration is closed.' }[reg],
    notice_detail: reg === 'Open'
      ? (!checkout ? 'The checkout will appear on this page shortly.'
        : onPage ? 'Choose your pass, then register through the checkout below.' : 'Choose your pass, then select Register now below.')
      : reg === 'Closed'
        ? 'Registration for ASTRA ' + ctx.year + ' has closed. Write to the organizers with any questions.'
        : (regOpens ? 'Opening date: ' + regOpens + '.' : 'The opening date and rates will be posted on this page.'),
    prices: prices,
  };
  if (tt && tt.passes.length) out.registration.passes = tt.passes;
  if (reg === 'Open' && tt && !tt.url && !clean_(v['Checkout link'], 20000)) {
    ctx.detailsNote = 'The Ticket Tailor event is not on sale yet, so the Registration page shows no checkout. Publish it in Ticket Tailor, then publish event details again.';
  }
  if (reg === 'Open' && checkout) {
    if (isLink) out.registration.checkout_link = checkout;
    else out.registration.checkout_embed = checkout;
  }
  const packet = text('Sponsorship packet');
  if (packet) out.sponsorship = { packet: packet };

  out.stage = reg === 'Open' ? 'Registration open' : call === 'Open' ? 'Call for abstracts open' : out.dates ? 'Dates announced' : 'In planning';
  return out;
}

// "Publish event details"
function publishDetails_(ctx) {
  const token = ctx.props.getProperty('GITHUB_TOKEN');
  if (!token) return NEEDS_KEY;
  const details = websiteDetails_(ctx);
  const files = {};
  files['src/data/details/' + ctx.year + '.json'] = textBytes_(JSON.stringify(details, null, 2) + '\n');
  const changed = commitFiles_(token, files, '', 'Update the ' + ctx.year + ' event details');
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a');
  const summary = 'Dates: ' + (details.dates || TBA) + '. Call for abstracts: ' + details.abstracts.status.toLowerCase() + '. Registration: ' + details.registration.status.toLowerCase() + '.';
  const note = ctx.detailsNote ? ' ' + ctx.detailsNote : '';
  if (!changed) return 'Checked at ' + when + '. The website already shows these details. ' + summary + note;
  return 'Published at ' + when + '. The ASTRA ' + ctx.year + ' pages show it in about 2 minutes. ' + summary + note;
}

// ---------------------------------------------------------------------------
//  Ticket Tailor: tickets bought on the website mark people Registered
// ---------------------------------------------------------------------------
// The key is made in Ticket Tailor (Settings > API, with "Event read-only" and "Order read-only",
// and personal data shown) and saved by an organizer in Project Settings > Script properties as
// TICKET_TAILOR_API_KEY, never in the Sheet. With it, every check copies this year's tickets into the
// Tickets tab, and "Publish event details" takes the passes, prices and checkout from Ticket Tailor.
// This year's event is the one whose start date is in the Sheet's year.

const TICKET_TAILOR_API = 'https://api.tickettailor.com';
const TICKET_TAILOR_PAGE = /^https?:\/\/(www\.)?(tickettailor\.com\/events|buytickets\.at)\/[\w-]+\/\d+/i;
// The checkout itself (what Ticket Tailor's embed code uses), shown in full on the Registration page
const TICKET_TAILOR_CHECKOUT = /^https?:\/\/(www\.)?tickettailor\.com\/checkout\/(new-session|view-event)\/id\/(\d+)\/chk\/([\w-]+)/i;
const TICKET_PAGE_SIZE = 100;
// Tickets tab: [key, header, width, note, example]
const TICKET_COLUMNS = [
  ['bought', 'Bought', 150, 'Filled in from Ticket Tailor every few minutes. Typing here changes nothing: the next check puts it back.', AUTO],
  ['name', 'Name', 180, 'The ticket holder, as asked for each ticket at checkout.', AUTO],
  ['email', 'Email', 230, 'The ticket holder\'s email, asked for each ticket at checkout (the buyer\'s if it was not asked). Anyone here with a Valid ticket is ticked Registered in Participants, matched by email address.', AUTO],
  ['ticket', 'Ticket', 200, '', AUTO],
  ['price', 'Price', 80, '', AUTO],
  ['status', 'Status', 100, 'Valid, or Cancelled once the ticket is voided or refunded in Ticket Tailor.', AUTO],
  ['order', 'Order', 130, 'The order in Ticket Tailor (Orders page).', AUTO],
  ['id', 'Ticket ID', 120, '', AUTO],
];
const TICKETS_CHECKED = 'Ticket Tailor';
const TICKETS_WAITING = 'Not connected yet. Save the Ticket Tailor key as TICKET_TAILOR_API_KEY in the script\'s Project Settings > Script properties (see google-apps-script/README.md).';
const OLD_REGISTRATIONS_TEXT = 'Paste your registration export from row 3 down (any columns). Anyone whose email address appears on this tab counts as registered.';
const REGISTRATIONS_TEXT = 'Tickets bought on the website appear in the Tickets tab by themselves. For anyone who registered another way, paste their details here from row 3 down (any columns): anyone whose email address appears on this tab also counts as registered.';

function buildTicketsTab_(sheet) {
  headerRow_(sheet, TICKET_COLUMNS);
  const width = TICKET_COLUMNS.length;
  const rows = sheet.getMaxRows() - 1;
  const at = (key) => TICKET_COLUMNS.findIndex((column) => column[0] === key) + 1;
  sheet.setFrozenColumns(at('name'));
  sheet.getRange(2, 1, rows, width).setVerticalAlignment('top').setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);
  sheet.getRange(2, at('bought'), rows, 1).setNumberFormat('mmm d, yyyy h:mm am/pm');
  sheet.getRange(2, at('price'), rows, 1).setNumberFormat('@'); // "$75" stays as written
  const status = sheet.getRange(2, at('status'), rows, 1);
  sheet.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Cancelled').setBackground('#F1F1F1').setFontColor('#6B6B6B').setRanges([status]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo('Valid').setBackground('#D3F2DC').setFontColor('#14622F').setRanges([status]).build(),
  ]);
  // Off to the side: when the tickets were last checked, or what went wrong
  const checked = sheet.getRange(1, width + 2);
  checked.setFontWeight('bold').setFontColor('#0A1B45').setBackground('#FDF0D5');
  setHeader_(checked, TICKETS_CHECKED, AUTO);
  sheet.setColumnWidth(width + 2, 360);
  sheet.getRange(2, width + 2).setValue(TICKETS_WAITING).setWrap(true).setVerticalAlignment('top').setFontColor('#555555');
}

function ticketsSheet_(ctx) {
  let sheet = ctx.book.getSheetByName(TAB.tickets);
  if (!sheet) {
    sheet = ctx.book.insertSheet(TAB.tickets, ctx.book.getNumSheets());
    buildTicketsTab_(sheet);
  }
  return sheet;
}

// One request to the Ticket Tailor API. Its docs send the key alone; key: is the usual form of
// Basic sign-in, tried when the first is turned down.
function ticketTailor_(key, path) {
  const get = (auth) => UrlFetchApp.fetch(TICKET_TAILOR_API + path, {
    headers: { Authorization: 'Basic ' + Utilities.base64Encode(auth), Accept: 'application/json' },
    muteHttpExceptions: true,
  });
  let response = get(key);
  if (response.getResponseCode() === 401) response = get(key + ':');
  const code = response.getResponseCode();
  if (code === 401 || code === 403) {
    throw UserError_('Ticket Tailor did not accept the key. Make a new one in Ticket Tailor > Settings > API with Event read-only and Order read-only ticked, and save it as TICKET_TAILOR_API_KEY.');
  }
  if (code >= 300) {
    console.error('Ticket Tailor ' + path + ': ' + code + ' ' + response.getContentText().slice(0, 300));
    throw UserError_('Ticket Tailor answered ' + code + '. The next check tries again.');
  }
  return JSON.parse(response.getContentText());
}

// Every page of a list (newest first, 100 at a time)
function ticketTailorList_(key, path) {
  const out = [];
  let after = '';
  for (let page = 0; page < 100; page += 1) {
    const body = ticketTailor_(key, path + (path.indexOf('?') === -1 ? '?' : '&') + 'limit=' + TICKET_PAGE_SIZE + (after ? '&starting_after=' + encodeURIComponent(after) : ''));
    const data = Array.isArray(body.data) ? body.data : [];
    data.forEach((item) => out.push(item));
    if (data.length < TICKET_PAGE_SIZE) break;
    after = String(data[data.length - 1].id);
  }
  return out;
}

// The Ticket Tailor events that start in the Sheet's year, earliest first
function ticketEvents_(ctx, key) {
  if (!ctx.ticketEvents) {
    ctx.ticketEvents = ticketTailorList_(key, '/v1/events')
      .filter((event) => String(event.start && event.start.date).slice(0, 4) === String(ctx.year))
      .sort((a, b) => Number(a.start.unix) - Number(b.start.unix));
  }
  return ctx.ticketEvents;
}

function money_(cents, currency) {
  const code = String(currency || 'usd').toLowerCase();
  const symbol = { usd: '$', gbp: '£', eur: '€' }[code] || code.toUpperCase() + ' ';
  const amount = cents / 100;
  return symbol + (amount % 1 === 0 ? String(amount) : amount.toFixed(2));
}

function ticketRow_(ticket) {
  const cents = ticket.listed_price == null ? NaN : Number(ticket.listed_price);
  const currency = ticket.listed_currency && ticket.listed_currency.code;
  return [
    new Date(Number(ticket.created_at) * 1000),
    safe_(clean_(ticket.full_name || [ticket.first_name, ticket.last_name].filter(has_).join(' '), 200)),
    safe_(ticketEmail_(ticket)),
    safe_(clean_(ticket.description, 200)),
    isNaN(cents) ? '' : cents === 0 ? 'Free' : money_(cents, currency),
    String(ticket.status) === 'voided' ? 'Cancelled' : 'Valid',
    safe_(clean_(ticket.order_id, 60)),
    safe_(clean_(ticket.id, 60)),
  ];
}

// The ticket holder's email, asked for each ticket at checkout (an attendee question with "email"
// in it), so a ticket bought for someone else matches that person. Otherwise the order's email.
function ticketEmail_(ticket) {
  const answers = Array.isArray(ticket.custom_questions) ? ticket.custom_questions : [];
  for (let i = 0; i < answers.length; i += 1) {
    const item = answers[i] || {};
    const question = String(item.question || item.label || item.name || '');
    const answer = normEmail_(clean_(item.answer != null ? item.answer : item.value, 200));
    if (/e-?mail/i.test(question) && EMAIL_RE.test(answer)) return answer;
  }
  return normEmail_(clean_(ticket.email, 200));
}

// Rewrites the ticket rows when something changed. Returns true when it wrote.
function writeTickets_(sheet, rows) {
  const width = TICKET_COLUMNS.length;
  const last = sheet.getLastRow();
  const old = last > 1 ? sheet.getRange(2, 1, last - 1, width).getValues() : [];
  while (old.length && !old[old.length - 1].some(has_)) old.pop();
  const key = (line) => line.map((value) => (isDate_(value) ? value.getTime() : String(value))).join('\u0001');
  if (old.length === rows.length && old.every((line, i) => key(line) === key(rows[i]))) return false;
  if (old.length > rows.length) sheet.getRange(2 + rows.length, 1, old.length - rows.length, width).clearContent();
  if (rows.length) sheet.getRange(2, 1, rows.length, width).setValues(rows);
  return true;
}

// Copies this year's tickets into the Tickets tab (on every check). Returns what it found.
function syncTickets_(ctx) {
  const key = ctx.props.getProperty('TICKET_TAILOR_API_KEY');
  if (!key) return '';
  const sheet = ticketsSheet_(ctx);
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a');
  let message;
  try {
    const events = ticketEvents_(ctx, key);
    const tickets = [];
    events.forEach((event) => {
      ticketTailorList_(key, '/v1/issued_tickets?event_id=' + encodeURIComponent(event.id)).forEach((ticket) => tickets.push(ticket));
    });
    tickets.sort((a, b) => Number(a.created_at) - Number(b.created_at) || String(a.id).localeCompare(String(b.id)));
    const rows = tickets.map(ticketRow_);
    writeTickets_(sheet, rows);
    ctx.registeredSet = null;
    const valid = rows.filter((row) => row[5] === 'Valid').length;
    if (!events.length) {
      message = 'Checked ' + when + '. Ticket Tailor has no event in ' + ctx.year + ' yet.';
    } else if (rows.length && rows.every((row) => !has_(row[2]))) {
      message = 'Checked ' + when + ', but Ticket Tailor hides the emails, so nobody can be matched. Make a new key with "Hide personal data from responses" unticked.';
    } else {
      message = 'Checked ' + when + '. ' + valid + ' valid ticket' + (valid === 1 ? '' : 's') + ' for ' + events.map((event) => clean_(event.name, 120)).join(', ') + '.';
    }
  } catch (error) {
    if (!error.forPerson) console.error('Tickets: ' + (error.stack || error));
    message = 'Problem at ' + when + ': ' + (error.forPerson ? error.message : 'Ticket Tailor could not be reached. The next check tries again.');
  }
  const cell = sheet.getRange(2, TICKET_COLUMNS.length + 2);
  if (String(cell.getValue()) !== message) cell.setValue(message);
  return message;
}

// "For currently enrolled students." becomes "Currently enrolled students"
function whoFor_(text) {
  const plain = clean_(text, 400).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().replace(/^for\s+/i, '').replace(/\.$/, '');
  return plain ? plain.charAt(0).toUpperCase() + plain.slice(1) : '';
}

// This year's Ticket Tailor event for the website: its page and the passes on sale, in order
function ticketTailorEvent_(ctx) {
  const key = ctx.props.getProperty('TICKET_TAILOR_API_KEY');
  if (!key) return null;
  let event;
  try {
    // The event on sale, or else the first one this year (a draft still gives its passes)
    const events = ticketEvents_(ctx, key);
    event = events.filter((one) => one.status === 'published')[0] || events[0];
  } catch (error) {
    console.error('Ticket Tailor for the website: ' + (error.stack || error));
    return null;
  }
  if (!event) return null;
  const passes = (Array.isArray(event.ticket_types) ? event.ticket_types : [])
    .filter((type) => ['hidden', 'admin_only', 'locked'].indexOf(String(type.status)) === -1)
    .sort((a, b) => Number(a.sort_order) - Number(b.sort_order))
    .map((type) => ({
      name: clean_(type.name, 120),
      who: whoFor_(type.description),
      price: Number(type.price) > 0 ? money_(Number(type.price), event.currency) : 'Free',
    }))
    .filter((pass) => pass.name);
  const page = TICKET_TAILOR_PAGE.test(String(event.url)) ? clean_(event.url, 500) : '';
  return { url: event.status === 'published' ? ticketTailorCheckout_(event) || page : '', passes: passes };
}

// The event's checkout link, as in Ticket Tailor's embed code
function ticketTailorCheckout_(event) {
  const id = /(\d+)$/.exec(String(event.id || ''));
  const chk = String(event.chk || '');
  if (id && /^[\w-]+$/.test(chk)) return 'https://www.tickettailor.com/checkout/new-session/id/' + id[1] + '/chk/' + chk + '/';
  const match = TICKET_TAILOR_CHECKOUT.exec(String(event.checkout_url || ''));
  return match ? 'https://www.tickettailor.com/checkout/new-session/id/' + match[3] + '/chk/' + match[4] + '/' : '';
}

// ---------------------------------------------------------------------------
//  Recordings and photos for the past workshop page
// ---------------------------------------------------------------------------

const RECORDING_COLUMNS = [
  ['title', 'Title', 380, 'What the video is, like "Keynote: Why Space Robotics Needs Better Simulators".', 'Keynote: Space robotics'],
  ['link', 'YouTube link', 380, 'The video\'s address on YouTube, like https://www.youtube.com/watch?v=… or https://youtu.be/…', 'https://youtu.be/AbCdEfGhIjK'],
  ['check', 'Check', 280, 'Set automatically.', AUTO],
];
const MAX_PHOTOS = 40;

function buildRecordingsTab_(sheet) {
  headerRow_(sheet, RECORDING_COLUMNS);
  const rows = sheet.getMaxRows() - 1;
  sheet.getRange(2, 1, rows, RECORDING_COLUMNS.length).setVerticalAlignment('top').setWrap(true);
  sheet.getRange(1, RECORDING_COLUMNS.length, rows + 1, 1).setBackground('#EEEEEE').setFontColor('#555555');
}

// The 11-character video id in any YouTube address, or ''
function youtubeId_(link) {
  const value = clean_(link, 500);
  const match = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/))([\w-]{11})/.exec(value);
  if (match) return match[1];
  return /^[\w-]{11}$/.test(value) ? value : '';
}

// The Recordings tab as [{ title, youtube }], with its Check column filled in
function recordings_(ctx) {
  const sheet = ctx.book.getSheetByName(TAB.recordings);
  const list = [];
  if (!sheet || sheet.getLastRow() < 2) return list;
  const checks = sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getValues().map((line) => {
    if (!has_(line[0]) && !has_(line[1])) return [''];
    const id = youtubeId_(line[1]);
    if (!id) return ['This is not a YouTube video link, so it is left out'];
    list.push({ title: clean_(line[0], 300), youtube: id });
    return ['OK'];
  });
  writeColumn_(sheet, RECORDING_COLUMNS.length, checks);
  return list;
}

// Photos in this year's 05 Conference Photos > Website picks folder, by file name
function photoPicks_(ctx) {
  const yearFolder = DriveApp.getFileById(ctx.book.getId()).getParents().next();
  const folder = folderPath_(yearFolder, PHOTO_PICKS);
  const files = [];
  const found = folder.getFiles();
  while (found.hasNext()) {
    const file = found.next();
    if (!file.isTrashed() && /^image\//.test(file.getMimeType())) files.push(file);
  }
  files.sort((a, b) => a.getName().localeCompare(b.getName()));
  return files;
}

// The website files for recordings and photos: src/data/archive/<year>.json and src/assets/photos/<year>/
function mediaFiles_(ctx) {
  const dir = 'src/assets/photos/' + ctx.year + '/';
  const files = {};
  const photos = [];
  const skipped = [];
  const picks = photoPicks_(ctx);
  picks.slice(0, MAX_PHOTOS).forEach((file) => {
    const image = imageBytes_(file, 1600);
    if (!image) {
      skipped.push(file.getName());
      return;
    }
    const name = 'photo-' + pad2_(photos.length + 1) + '.' + image.ext;
    files[dir + name] = image.bytes;
    photos.push({ file: name, alt: clean_(file.getDescription(), 300) || 'Photo ' + (photos.length + 1) + ' from ASTRA ' + ctx.year });
  });
  const recordings = recordings_(ctx);
  files['src/data/archive/' + ctx.year + '.json'] = textBytes_(JSON.stringify({ year: ctx.year, recordings: recordings, photos: photos }, null, 2) + '\n');
  return { files: files, dir: dir, recordings: recordings.length, photos: photos.length, skipped: skipped, extra: Math.max(picks.length - MAX_PHOTOS, 0) };
}

function mediaNote_(media) {
  let note = media.recordings + ' recording' + (media.recordings === 1 ? '' : 's') + ' and ' + media.photos + ' photo' + (media.photos === 1 ? '' : 's');
  if (media.skipped.length) note += '. Could not read: ' + media.skipped.join(', ');
  if (media.extra) note += '. Only the first ' + MAX_PHOTOS + ' photos are used';
  return note + '.';
}

// "Publish recordings and photos"
function publishMedia_(ctx) {
  const token = ctx.props.getProperty('GITHUB_TOKEN');
  if (!token) return NEEDS_KEY;
  const media = mediaFiles_(ctx);
  const changed = commitFiles_(token, media.files, media.dir, 'Update the ' + ctx.year + ' recordings and photos');
  const when = Utilities.formatDate(ctx.now, ctx.tz, 'MMM d, h:mm a');
  if (!changed) return 'Checked at ' + when + '. The website already has these: ' + mediaNote_(media);
  return 'Published at ' + when + ': ' + mediaNote_(media) + ' They show on the ASTRA ' + ctx.year + ' past workshop page once this year is archived (about 2 minutes after publishing if it already is).';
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
  const media = mediaFiles_(ctx); // recordings and photos go to the archive page in the same commit

  // 2. Next year's folder and Sheet, with this year's email wording and settings
  const made = buildYear_(next, DriveApp.getFolderById(ctx.props.getProperty('SERIES_ID')));
  const book = SpreadsheetApp.openById(made.sheetId);
  if (made.created) carryOver_(ctx.book, book);

  // 3. The website: this year becomes a past workshop, next year the upcoming one
  const files = media.files;
  Object.keys(changes).forEach((key) => { files[paths[key]] = textBytes_(changes[key]); });
  commitFiles_(token, files, media.dir, 'Archive ASTRA ' + year + ' and start ASTRA ' + next);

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
  return 'Done on ' + when + '. ASTRA ' + year + ' moves to Past Workshops on the website in about 2 minutes, with ' + mediaNote_(media) + ' The ASTRA ' + next + ' Sheet is in Drive > ' + SERIES_FOLDER + ' > ASTRA Workshop ' + next + ': ' + book.getUrl();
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
  const program = book.insertSheet(TAB.program);
  buildGuestsTab_(book.insertSheet(TAB.guests));
  buildWebsiteTab_(book.insertSheet(TAB.website), year);
  buildRecordingsTab_(book.insertSheet(TAB.recordings));
  buildTicketsTab_(book.insertSheet(TAB.tickets));
  const registrations = book.insertSheet(TAB.registrations);
  buildSponsorsTab_(book.insertSheet(TAB.sponsors));
  const emails = book.insertSheet(TAB.emails);
  const settings = book.insertSheet(TAB.settings);
  buildNamesTab_(book.insertSheet(TAB.names));
  buildProgramTab_(program, book);

  // Participants
  const rows = people.getMaxRows();
  people.getRange(1, 1, 1, COLUMNS.length).setFontWeight('bold').setFontColor('#0A1B45');
  COLUMNS.forEach((column, i) => {
    const header = people.getRange(1, i + 1);
    header.setBackground(GROUP_COLORS[column[2]]);
    setHeader_(header, column[1], column[5]);
    if (column[4]) header.setNote(column[4]);
    people.setColumnWidth(i + 1, column[3]);
  });
  headerLook_(people, COLUMNS.length);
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
  ].concat(inviteStatusRules_(statusRange)));
  notYetRule_(people, col('inProgram'));
  const systemFrom = col('token');
  people.hideColumns(systemFrom, COLUMNS.length - systemFrom + 1);

  // Registrations
  registrations.getRange(1, 1).setValue(REGISTRATIONS_TEXT)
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
  emails.getRange(DEFAULT_EMAILS.length + 3, 1).setValue(EMAIL_HELP)
    .setFontColor('#555555');

  // Settings
  const lines = defaultSettings_(year);
  settings.getRange(1, 1, 1, 3).setValues([['Setting', 'Value', 'What it does']]).setFontWeight('bold').setBackground('#E8ECF4');
  settings.getRange(2, 1, lines.length, 3).setValues(lines.map((line) => line.slice(0, 3))).setVerticalAlignment('top').setWrap(true);
  lines.forEach((line, i) => {
    if (typeof line[1] === 'boolean') settings.getRange(i + 2, 2).insertCheckboxes().setValue(line[1]);
  });
  settings.getRange(2, 2, lines.length, 1).setHorizontalAlignment('left');
  settings.setColumnWidth(1, 260);
  settings.setColumnWidth(2, 300);
  settings.setColumnWidth(3, 460);
  settings.setFrozenRows(1);
  exampleColumn_(settings, lines, 3);

  buildStartTab_(first, year);
}

const START_STEP_5 = '5. Tickets bought on the Registration page appear in the Tickets tab by themselves, and anyone whose email is there is ticked Registered. For anyone who registered another way, paste their details into the Registrations tab.';
const START_STEP_9 = '9. Sponsors who send the form on the Sponsorship page appear in the Sponsors tab with what they would like to do and their message, and you get an email. Keep their Status up to date there.';
// Steps an earlier version worded differently: [old, new]
const OLD_STEPS = [
  ['8. Fill in the Website tab (dates, venue, key dates, whether abstracts and registration are open) and the Sponsor options tab (sponsorship levels and add-ons, with prices), then tick Publish event details.',
    '8. Fill in the Website tab (dates, venue, key dates, whether abstracts and registration are open) and tick Publish event details.'],
  ['9. Sponsors who send the form on the Sponsorship page appear in the Sponsors tab with the level and add-ons they picked, and you get an email. Keep their Status up to date there.', START_STEP_9],
  ['5. Paste your registration export into the Registrations tab. Anyone whose email is there is marked Registered.', START_STEP_5],
];
const START_STEP_3 = '3. To invite a speaker, panelist or keynote, type their Name and Email in a new row of Participants, pick the Role and tick Invite. They get an email with a link to say yes or no, and you get an email with their answer. Add a personal line in Invitation note if you like. If someone already said yes, tick Accept instead.';

// The numbered "How it works" lines on Start here
function startSteps_(year) {
  return [
    '1. Abstracts sent from the website appear in Participants by themselves, with a reference like A-' + year + '-001.',
    '2. To accept someone, make sure their Role is right, then tick Accept. To decline, tick Not accepted. The email goes out about 10 minutes later; untick before then to cancel.',
    START_STEP_3,
    '4. Accepted people get a private portal link. What they upload is renamed and saved in 02 Speakers > Talks, Posters, Panelists or Keynotes, in a folder with their name, like "Jane Smith - Slides.pdf". Fixing a name here renames their folder and files.',
    START_STEP_5,
    '6. Status turns green (Complete) once someone has everything in, and they get an "All set" email. The Missing column shows what is left.',
    '7. Change the email wording in the Emails tab, and the deadline and options in Settings. The gray line under each column name, and the Example column, show what an entry looks like.',
    '8. Fill in the Website tab (dates, venue, key dates, whether abstracts and registration are open) and tick Publish event details.',
    START_STEP_9,
    '10. Build the schedule in the Program tab, picking names in "Add a speaker". Add anyone not in Participants to the Guests tab first. Tick Publish working program to put it on the website while it may still change, and Publish final program once it is settled. The In program column of Participants shows who is not placed yet.',
    '11. After the workshop, add the YouTube links to the Recordings tab and the best photos to 05 Conference Photos > Website picks, then tick Archive this year (twice) to move ' + year + ' to Past Workshops and start ' + (year + 1) + ' with a new folder and Sheet.',
  ];
}

function buildStartTab_(sheet, year) {
  const text = [
    ['ASTRA ' + year + ' Workshop Sheet', '', '', ''],
    ['', '', '', ''],
    ['How it works', '', '', ''],
  ].concat(startSteps_(year).map((step) => [step, '', '', '']), [
    ['', '', '', ''],
    ['Actions', 'Tick', 'What it does', 'Last result'],
  ]);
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
  module.exports = { archiveFiles_, youtubeId_, dateRange_, driveId_, clean_, safe_, firstName_, personName_, nameKey_, slug_, splitNames_, extension_, wordCount_, requirements_, missingKeys_, statusOf_, decisionPlan_, nextId_, fill_, emailHtml_, ROLES, ITEMS, COLUMNS };
}
