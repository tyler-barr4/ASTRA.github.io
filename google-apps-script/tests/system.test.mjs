// Runs the submission system end to end against the stand-in services in google.mjs.
//   node --test google-apps-script/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { makeGoogle } from './google.mjs';

const ACTIONS = ['Check everything now', 'Send reminders now', 'Publish event details', 'Publish working program', 'Publish final program', 'Publish recordings and photos', 'Archive this year'];
const TABS = ['Start here', 'Participants', 'Program', 'Guests', 'Website', 'Recordings', 'Tickets', 'Registrations', 'Sponsors', 'Emails', 'Settings', 'Names'];
const settingRow = (sheet, label) => sheet.cells.findIndex((line) => line[0] === label) + 1;

function ready() {
  const g = makeGoogle();
  // An older year folder, made by hand before the system existed
  const old = g.root.createFolder('Astra Workshop 2026');
  old.createFolder('02 Speakers');
  g.call('setUp');
  return g;
}

const abstract = (extra = {}) => ({
  form: 'Abstracts',
  page: 'https://astraworkshop.org/2027/call-for-abstracts/',
  website: '',
  format: 'Talk',
  name: 'Ada María Lovelace-Byron',
  email: 'Ada@Example.org',
  affiliation: 'Analytical Engines Lab',
  career_stage: 'Graduate student',
  topic: 'Robotics',
  title: 'Autonomous rovers',
  abstract: 'We study rovers.',
  coauthors: 'C. Babbage',
  ...extra,
});

const tokenOf = (g, row) => g.people()[row - 2].Token;

function upload(g, token, kind, fileName, bytes) {
  const started = g.post({ action: 'start', t: token, kind, fileName, size: bytes.length });
  assert.equal(started.ok, true, JSON.stringify(started));
  let last;
  for (let offset = 0; offset < bytes.length; offset += started.chunkBytes) {
    const piece = bytes.subarray(offset, offset + started.chunkBytes);
    last = g.post({ action: 'chunk', t: token, uploadId: started.uploadId, offset, data: Buffer.from(piece).toString('base64') });
    assert.equal(last.ok, true, JSON.stringify(last));
  }
  return last;
}

test('setUp builds the Drive folders, the Sheet and the triggers', () => {
  const g = ready();
  const series = g.root.folders().find((f) => f.name === 'ASTRA Workshop');
  assert.ok(series, 'series folder');
  const years = series.folders().map((f) => f.name).sort();
  assert.deepEqual(years, ['ASTRA Workshop 2026', 'ASTRA Workshop 2027']);
  const y2027 = series.folders().find((f) => f.name === 'ASTRA Workshop 2027');
  assert.deepEqual(y2027.folders().map((f) => f.name).sort(), ['01 Attendees', '02 Speakers', '03 Sponsors', '04 Program', '05 Conference Photos', '06 Conference Recordings']);
  const speakers = y2027.folders().find((f) => f.name === '02 Speakers');
  assert.deepEqual(speakers.folders().map((f) => f.name).sort(), ['Keynotes', 'Panelists', 'Posters', 'Talks']);
  assert.equal(y2027.files()[0].name, 'ASTRA 2027 Workshop Sheet');
  const photos = y2027.folders().find((f) => f.name === '05 Conference Photos');
  assert.deepEqual(photos.folders().map((f) => f.name), ['Website picks']);
  assert.deepEqual(g.book().getSheets().map((s) => s.getName()), TABS);
  assert.equal(g.heads(g.tab('Sponsors')).join('|'), 'Received|Organization|Contact|Email|Interested in|Message|Status|Notes');
  // A gray example under each header that needs one, or "automatic" for what the script fills in
  const people = g.tab('Participants').cells[0];
  assert.equal(people[0], 'ID\nautomatic');
  assert.equal(people[g.heads(g.tab('Participants')).indexOf('Name')], 'Name\ne.g. Jane Smith');
  assert.equal(people[g.heads(g.tab('Participants')).indexOf('Accept')], 'Accept', 'a tick box needs no example');
  assert.equal(g.tab('Program').cells[0][2], 'Time\ne.g. 9:00 AM');
  assert.equal(g.tab('Sponsors').cells[0][4], 'Interested in\ne.g. Provide refreshments, Have an exhibit table');
  assert.equal(g.tab('Sponsors').cells[0][0], 'Received\nautomatic');
  // The Website and Settings tabs have an Example column instead
  const website = g.tab('Website');
  assert.equal(website.get(1, 4), 'Example');
  assert.equal(website.get(settingRow(website, 'First day'), 4), 'October 7, 2027');
  assert.equal(website.get(settingRow(website, 'Students and Faculty price'), 4), 'Free');
  assert.equal(website.get(settingRow(website, 'The workshop'), 4), '', 'no example on a section line');
  const settings = g.tab('Settings');
  assert.equal(settings.get(1, 4), 'Example');
  assert.equal(settings.get(settingRow(settings, 'Upload deadline'), 4), 'September 15, 2027');
  assert.equal(settings.get(settingRow(settings, 'Send alerts to'), 4), 'info@astraworkshop.org, name@my.erau.edu');
  assert.equal(settings.get(settingRow(settings, 'Bio word limit'), 2), 200, 'the value itself is unchanged');
  const steps = g.tab('Start here').cells.map((line) => String((line || [])[0])).filter((text) => /^\d+\. /.test(text));
  assert.equal(steps.length, 11);
  assert.match(steps[8], /^9\. Sponsors who send the form/);
  assert.equal(g.heads(g.tab('Program')).join('|'), 'Day|Day theme|Time|Kind|Title|Speakers|Add a speaker|Moderator|Room|Check');
  assert.equal(g.heads(g.tab('Guests')).join('|'), 'Name|Affiliation|Bio|Photo|Check');
  assert.equal(g.heads(g.tab('Recordings')).join('|'), 'Title|YouTube link|Check');
  assert.equal(g.heads(g.tab('Tickets')).join('|'), 'Bought|Name|Email|Ticket|Price|Status|Order|Ticket ID||Ticket Tailor');
  assert.equal(g.tab('Tickets').cells[0][2], 'Email\nautomatic');
  assert.match(g.tab('Tickets').get(2, 10), /^Not connected yet\. Save the Ticket Tailor key as TICKET_TAILOR_API_KEY/);
  assert.match(g.tab('Registrations').get(1, 1), /^Tickets bought on the website appear in the Tickets tab by themselves\./);
  assert.match(steps[4], /^5\. Tickets bought on the Registration page appear in the Tickets tab by themselves/);
  assert.equal(g.tab('Website').get(settingRow(g.tab('Website'), 'Abstract form'), 2), 'Not yet open');
  const actions = g.tab('Start here').cells.filter((line) => line[1] === false).map((line) => line[0]);
  assert.deepEqual(actions, ACTIONS);
  const headers = g.heads(g.tab('Participants'));
  assert.equal(headers.indexOf('In program'), headers.indexOf('Registered') + 1);
  assert.equal(headers[headers.length - 1], 'Published slot');
  assert.equal(g.heads(g.tab('Participants'))[0], 'ID');
  assert.equal(g.tab('Emails').cells.length >= 7, true);
  assert.deepEqual(g.triggers.map((t) => t.handler).sort(), ['onSheetEdit', 'runChecks']);

  // Running it again adds nothing
  g.call('setUp');
  assert.equal(series.folders().length, 2);
  assert.equal(g.triggers.length, 2);
});

test('an abstract becomes a row, with a receipt email and an alert', () => {
  const g = ready();
  const reply = g.form(abstract());
  assert.deepEqual(reply, { ok: true, id: 'A-2027-001' });
  const [row] = g.people();
  assert.equal(row.ID, 'A-2027-001');
  assert.equal(row.Email, 'ada@example.org');
  assert.equal(row.Role, 'Talk');
  assert.equal(row['Asked for'], 'Talk');
  assert.equal(row.Status, 'Submitted');
  assert.equal(row.Accept, false);
  assert.equal(g.cellOf(2, 'Accept').checkbox, true);
  assert.equal(g.mail.length, 2);
  assert.equal(g.mail[0].to, 'ada@example.org');
  assert.match(g.mail[0].subject, /received your abstract for ASTRA 2027/);
  assert.match(g.mail[0].body, /Hi Ada,/);
  assert.match(g.mail[0].body, /Reference: A-2027-001/);
  assert.equal(g.mail[0].replyTo, 'info@astraworkshop.org');
  assert.equal(g.mail[1].to, 'info@astraworkshop.org');
  assert.equal(g.mail[1].replyTo, 'ada@example.org');

  // A double click sends the same abstract again: kept once
  assert.deepEqual(g.form(abstract()), { ok: true, id: 'A-2027-001' });
  assert.equal(g.people().length, 1);
  // A second abstract gets the next number
  assert.equal(g.form(abstract({ title: 'Second idea', format: 'Poster' })).id, 'A-2027-002');
  assert.equal(g.people()[1].Role, 'Poster');
});

test('with the email service key, emails go through it as astraworkshop.org, and Google steps in if it fails', () => {
  const g = ready();
  g.props.RESEND_API_KEY = 'good-mail-key';
  g.form(abstract());
  assert.equal(g.mail.length, 0, 'nothing through Google');
  assert.equal(g.resend.sent.length, 2);
  const [receipt, alert] = g.resend.sent;
  assert.equal(receipt.from, 'ASTRA Workshop <info@astraworkshop.org>');
  assert.deepEqual(receipt.to, ['ada@example.org']);
  assert.match(receipt.subject, /received your abstract for ASTRA 2027/);
  assert.match(receipt.text, /Reference: A-2027-001/);
  assert.match(receipt.html, /^<div style=/);
  assert.equal(receipt.reply_to, 'info@astraworkshop.org');
  assert.equal(alert.from, 'ASTRA Workshop website <info@astraworkshop.org>');
  assert.equal(alert.reply_to, 'ada@example.org');

  // The service is down or over its daily limit: Google sends instead
  g.resend.fail = 429;
  g.form(abstract({ title: 'Second idea' }));
  assert.equal(g.resend.sent.length, 2);
  assert.equal(g.mail.length, 2);
  assert.match(g.mail[0].subject, /received your abstract/);
  // A wrong key: Google sends too
  g.resend.fail = 0;
  g.props.RESEND_API_KEY = 'old-key';
  g.form(abstract({ title: 'Third idea' }));
  assert.equal(g.mail.length, 4);
});

test('spam and formula-looking text', () => {
  const g = ready();
  g.form(abstract({ website: 'http://spam' }));
  assert.equal(g.people().length, 0);
  g.form(abstract({ title: '=HYPERLINK("x")' }));
  assert.equal(g.people()[0].Title, '=HYPERLINK("x")'); // stored as text (the leading quote is hidden by Sheets)
});

test('accepting waits 10 minutes, can be undone, then emails the portal link', () => {
  const g = ready();
  g.form(abstract());
  g.mail.length = 0;

  g.edit('Participants', 2, 'Accept', true);
  let row = g.people()[0];
  assert.match(row.Missing, /Acceptance email goes out after 10:10 AM\. Untick Accept before then to cancel\./);
  assert.equal(row.Status, 'Submitted');

  // Untick within the wait: nothing is sent
  g.advance(4);
  g.edit('Participants', 2, 'Accept', false);
  assert.equal(g.people()[0].Missing, '');
  g.advance(20);
  g.call('runChecks');
  assert.equal(g.mail.length, 0);

  // Tick again: the wait starts over
  g.edit('Participants', 2, 'Accept', true);
  g.advance(9);
  g.call('runChecks');
  assert.equal(g.mail.length, 0);
  g.advance(2);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  const email = g.mail[0];
  assert.equal(email.subject, 'Your abstract was accepted to ASTRA 2027');
  assert.match(email.body, /would like you to give a talk at ASTRA 2027/);
  assert.match(email.body, /• A headshot/);
  assert.match(email.body, /• A short bio \(up to 200 words\)/);
  assert.match(email.body, /• Your slides/);
  assert.match(email.body, /• Register for the workshop with this email address, so we can match it to you: https:\/\/astraworkshop\.org\/2027\/registration\//);
  assert.match(email.body, /as soon as you can/);
  row = g.people()[0];
  assert.match(email.body, new RegExp('https://astraworkshop.org/portal/#' + row.Token));
  assert.match(email.htmlBody, /<a href="https:\/\/astraworkshop\.org\/portal\/#/);
  assert.equal(row.Status, 'Accepted');
  assert.equal(row.Missing, 'Headshot, Bio, Slides, Registration');
  assert.equal(row.Decision, 'Accepted');
  assert.equal(row['Portal link'], 'https://astraworkshop.org/portal/#' + row.Token);
  assert.equal(row.Folder, 'Ada María Lovelace-Byron');
  const folder = g.DriveApp.getFolderById(row['Folder ID']);
  assert.match(folder.path(), /ASTRA Workshop\/ASTRA Workshop 2027\/02 Speakers\/Talks\/Ada María Lovelace-Byron$/);

  // Later runs send nothing more
  g.advance(30);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
});

test('problems with the ticks show in Missing', () => {
  const g = ready();
  g.form(abstract());
  g.edit('Participants', 2, 'Role', '');
  g.edit('Participants', 2, 'Accept', true);
  assert.match(g.people()[0].Missing, /^Pick a Role/);
  g.edit('Participants', 2, 'Not accepted', true);
  assert.equal(g.people()[0].Missing, 'Tick Accept or Not accepted, not both.');
  g.advance(30);
  g.call('runChecks');
  assert.equal(g.mail.length, 2); // only the receipt and the alert
});

test('not accepted', () => {
  const g = ready();
  g.form(abstract());
  g.mail.length = 0;
  g.edit('Participants', 2, 'Not accepted', true);
  assert.match(g.people()[0].Missing, /"Not accepted" email goes out after/);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].subject, 'Your abstract for ASTRA 2027');
  assert.match(g.mail[0].body, /not able to include it/);
  const row = g.people()[0];
  assert.equal(row.Status, 'Not accepted');
  assert.equal(row.Token, '');
  assert.equal(g.portal('a'.repeat(32)).ok, false);
});

test('portal: talk speaker uploads everything, registers and gets one All set email', () => {
  const g = ready();
  g.form(abstract());
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  g.mail.length = 0;
  const token = tokenOf(g, 2);

  let view = g.portal(token);
  assert.equal(view.ok, true);
  assert.equal(view.firstName, 'Ada');
  assert.equal(view.role, 'Talk');
  assert.deepEqual(view.items.map((i) => [i.key, i.required, i.done]), [['headshot', true, false], ['bio', true, false], ['slides', true, false]]);
  assert.deepEqual(view.registration, { required: true, done: false, url: 'https://astraworkshop.org/2027/registration/', email: 'ada@example.org' });
  assert.equal(view.complete, false);

  // Bio: too long, then fine
  const long = g.post({ action: 'bio', t: token, bio: 'word '.repeat(201), consent: true });
  assert.equal(long.ok, false);
  assert.match(long.error, /201 words/);
  view = g.post({ action: 'bio', t: token, bio: 'Ada builds rovers.', consent: true });
  assert.equal(view.ok, true);
  assert.equal(view.bio, 'Ada builds rovers.');
  assert.equal(view.consent, true);
  let row = g.people()[0];
  assert.equal(row.Bio, 'Ada builds rovers.');
  assert.equal(row['On website'], 'Yes');
  const folder = g.DriveApp.getFolderById(row['Folder ID']);
  assert.equal(folder.files().find((f) => f.name === 'Ada María Lovelace-Byron - Bio.txt').content, 'Ada builds rovers.');

  // Headshot: one piece
  view = upload(g, token, 'headshot', 'me.jpeg', Buffer.alloc(300 * 1024, 7));
  assert.equal(view.done, true);
  assert.equal(view.items[0].done, true);
  assert.equal(view.items[0].file, 'Ada María Lovelace-Byron - Headshot.jpg');
  assert.ok(view.photo.startsWith('data:image/png;base64,'));

  // Slides: three pieces (9 MB), then replaced by a PDF
  const big = Buffer.alloc(9 * 1024 * 1024, 1);
  view = upload(g, token, 'slides', 'Talk final v3.pptx', big);
  assert.equal(view.items[2].file, 'Ada María Lovelace-Byron - Slides.pptx');
  const slides = folder.files().find((f) => f.name.endsWith('Slides.pptx'));
  assert.equal(slides.content.length, big.length);
  view = upload(g, token, 'slides', 'talk.pdf', Buffer.alloc(1000, 2));
  assert.equal(view.items[2].file, 'Ada María Lovelace-Byron - Slides.pdf');
  assert.deepEqual(folder.files().map((f) => f.name).sort(), [
    'Ada María Lovelace-Byron - Bio.txt',
    'Ada María Lovelace-Byron - Headshot.jpg',
    'Ada María Lovelace-Byron - Slides.pdf',
  ]);
  row = g.people()[0];
  assert.equal(row.Status, 'Accepted');
  assert.equal(row.Missing, 'Registration');
  assert.match(g.cellOf(2, 'Slides').link, /drive\.google\.com\/file\/d\//);
  assert.equal(g.mail.length, 0);

  // Registration export pasted by an organizer (different case, extra columns)
  const reg = g.tab('Registrations');
  reg.set(3, 1, 'Order'); reg.set(3, 2, 'Buyer email');
  reg.set(4, 1, '1001');
  g.edit('Registrations', 4, 2, 'ADA@example.org '); // the paste itself updates everyone, no wait for the timer
  row = g.people()[0];
  assert.equal(row.Registered, true);
  assert.equal(row.Status, 'Complete');
  assert.equal(row.Missing, '');
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].subject, 'You are all set for ASTRA 2027');
  assert.equal(g.portal(token).complete, true);

  g.advance(10);
  g.call('runChecks');
  assert.equal(g.mail.length, 1, 'All set is sent once');
});

test('uploads are checked', () => {
  const g = ready();
  g.form(abstract({ format: 'Poster' }));
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  const token = tokenOf(g, 2);
  assert.match(g.post({ action: 'start', t: token, kind: 'slides', fileName: 'a.pptx', size: 10 }).error, /not part of your role/);
  assert.match(g.post({ action: 'start', t: token, kind: 'poster', fileName: 'a.pptx', size: 10 }).error, /PDF/);
  assert.match(g.post({ action: 'start', t: token, kind: 'poster', fileName: 'a.pdf', size: 101 * 1024 * 1024 }).error, /larger than 100 MB/);
  assert.match(g.post({ action: 'start', t: 'nope', kind: 'poster', fileName: 'a.pdf', size: 10 }).error, /not complete/);
  assert.match(g.post({ action: 'chunk', t: token, uploadId: 'x', offset: 0, data: 'AA==' }).error, /expired/);
  const view = upload(g, token, 'poster', 'poster.PDF', Buffer.alloc(5000, 3));
  assert.equal(view.items.find((i) => i.key === 'poster').file, 'Ada María Lovelace-Byron - Poster.pdf');
});

test('an invited panelist added by hand', () => {
  const g = ready();
  g.form(abstract());
  g.mail.length = 0;
  g.edit('Participants', 3, 'Name', 'Grace Hopper');
  let row = g.people()[1];
  assert.equal(row.ID, 'I-2027-002');
  assert.equal(g.cellOf(3, 'Accept').checkbox, true);
  g.edit('Participants', 3, 'Email', 'grace@navy.example');
  g.edit('Participants', 3, 'Role', 'Panelist');
  g.edit('Participants', 3, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].subject, 'Welcome to ASTRA 2027');
  assert.match(g.mail[0].body, /agreeing to join a panel/);
  assert.doesNotMatch(g.mail[0].body, /Register/); // panelists need no registration by default
  const token = tokenOf(g, 3);
  const view = g.portal(token);
  assert.deepEqual(view.items.map((i) => i.key), ['headshot', 'bio']);
  assert.equal(view.registration.required, false);
  g.post({ action: 'bio', t: token, bio: 'Grace wrote compilers.', consent: false });
  upload(g, token, 'headshot', 'grace.jpg', Buffer.alloc(2000, 1));
  row = g.people()[1];
  assert.equal(row.Status, 'Complete');
  assert.equal(row['On website'], 'No');
  assert.equal(g.mail.at(-1).subject, 'You are all set for ASTRA 2027');
  assert.match(g.DriveApp.getFolderById(row['Folder ID']).path(), /02 Speakers\/Panelists\/Grace Hopper$/);
});

// An organizer types someone in, picks the Role and ticks Invite
function invite(g, row, name, email, role, note = '') {
  g.edit('Participants', row, 'Name', name);
  g.edit('Participants', row, 'Email', email);
  g.edit('Participants', row, 'Role', role);
  if (note) g.edit('Participants', row, 'Invitation note', note);
  g.edit('Participants', row, 'Invite', true);
}

test('an invitation: they say yes on their page and the portal steps appear', () => {
  const g = ready();
  g.form(abstract());
  g.mail.length = 0;
  invite(g, 3, 'Grace Hopper', 'grace@navy.example', 'Panelist', 'We would love to have you on the space computing panel.');
  assert.equal(g.cellOf(3, 'Invite').checkbox, true);
  assert.equal(g.cellOf(2, 'Invite').checkbox, false, 'abstract rows get no Invite box');
  let row = g.people()[1];
  assert.match(row.Missing, /^Invitation goes out after 10:10 AM\. Untick Invite before then to cancel\.$/);
  assert.equal(row.Status, 'Submitted');
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  const email = g.mail[0];
  assert.equal(email.to, 'grace@navy.example');
  assert.equal(email.subject, 'Invitation to join a panel at ASTRA 2027');
  assert.match(email.body, /invite you to join a panel at ASTRA 2027\.\n\nWe would love to have you on the space computing panel\.\n\nPlease let us know/);
  row = g.people()[1];
  assert.match(email.body, new RegExp('https://astraworkshop.org/portal/#' + row.Token));
  assert.equal(row.Status, 'Invited');
  assert.equal(row.Decision, 'Invited');
  assert.match(row.Missing, /^Waiting for their answer \(invited Mar 1/);
  assert.equal(row.Folder, '', 'no folder until they say yes');

  // Their page: the invitation, with what a yes asks for
  const token = row.Token;
  const view = g.portal(token);
  assert.equal(view.ok, true);
  assert.equal(view.stage, 'invited');
  assert.equal(view.firstName, 'Grace');
  assert.equal(view.part, 'join a panel');
  assert.equal(view.note, 'We would love to have you on the space computing panel.');
  assert.deepEqual(view.items.map((i) => i.key), ['headshot', 'bio']);
  // Nothing can be sent before they answer
  const early = g.post({ action: 'bio', t: token, bio: 'Grace wrote compilers.' });
  assert.equal(early.ok, false);
  assert.match(early.error, /answer the invitation first/);
  assert.equal(g.post({ action: 'answer', t: token, answer: 'maybe' }).ok, false);

  // Yes, with a message
  g.mail.length = 0;
  const yes = g.post({ action: 'answer', t: token, answer: 'yes', message: 'Happy to! I can only come on the first day.' });
  assert.equal(yes.ok, true, JSON.stringify(yes));
  assert.equal(yes.stage, 'confirmed');
  assert.deepEqual(yes.items.map((i) => i.key), ['headshot', 'bio']);
  row = g.people()[1];
  assert.equal(row.Status, 'Accepted');
  assert.equal(row.Missing, 'Headshot, Bio');
  assert.match(row.Notes, /^Their reply \(Mar 1.*\): Happy to! I can only come on the first day\.$/);
  assert.match(g.DriveApp.getFolderById(row['Folder ID']).path(), /02 Speakers\/Panelists\/Grace Hopper$/);
  assert.equal(g.mail.length, 2);
  const welcome = g.mail.find((m) => m.to === 'grace@navy.example');
  assert.equal(welcome.subject, 'Welcome to ASTRA 2027');
  assert.match(welcome.body, /• A headshot/);
  const alert = g.mail.find((m) => m.to === 'info@astraworkshop.org');
  assert.equal(alert.subject, 'Grace Hopper accepted your invitation to ASTRA 2027');
  assert.match(alert.body, /said YES to your invitation to join a panel/);
  assert.match(alert.body, /I can only come on the first day/);
  assert.match(alert.body, /asks them for: Headshot, Bio/);
  assert.equal(alert.replyTo, 'grace@navy.example');

  // A second click changes nothing; a later "no" is refused
  assert.equal(g.post({ action: 'answer', t: token, answer: 'yes' }).stage, 'confirmed');
  const no = g.post({ action: 'answer', t: token, answer: 'no' });
  assert.equal(no.ok, false);
  assert.match(no.error, /already said yes/);
  assert.equal(g.mail.length, 2);
  // Now the portal works as for anyone accepted
  assert.equal(g.post({ action: 'bio', t: token, bio: 'Grace wrote compilers.', consent: true }).ok, true);
  g.advance(30);
  g.call('runChecks');
  assert.equal(g.mail.length, 2, 'the timer sends nothing more');
});

test('an invitation: a no, reminders, and answers given by email', () => {
  const g = ready();
  invite(g, 2, 'Sally Ride', 'sally@example.org', 'Keynote');
  invite(g, 3, 'Mary Jackson', 'mary@example.org', 'Talk');
  invite(g, 4, 'Dorothy Vaughan', 'dorothy@example.org', 'Panelist');
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 3);
  assert.doesNotMatch(g.mail[0].body, /\n\n\n/, 'no gap where the empty note was');
  assert.match(g.mail[0].subject, /^Invitation to give a keynote/);
  assert.deepEqual(g.people().map((r) => r.Status), ['Invited', 'Invited', 'Invited']);

  // Reminders skip invitations sent in the last day
  const reminders = () => { g.edit('Start here', startRow(g, 'Send reminders now'), 2, true); return g.tab('Start here').get(startRow(g, 'Send reminders now'), 4); };
  g.mail.length = 0;
  assert.match(reminders(), /^Sent 0 reminders/);
  g.advance(21 * 60);
  assert.match(reminders(), /^Sent 3 reminders/);
  assert.equal(g.mail[0].subject, 'Can you join us at ASTRA 2027?');
  assert.match(g.mail[0].body, /follow up on our invitation to give a keynote/);
  assert.match(g.mail[0].body, new RegExp(g.people()[0].Token));

  // Sally says no on her page
  g.mail.length = 0;
  const token = g.people()[0].Token;
  const no = g.post({ action: 'answer', t: token, answer: 'no', message: '' });
  assert.equal(no.ok, true, JSON.stringify(no));
  assert.equal(no.stage, 'declined');
  assert.equal(g.people()[0].Status, 'Declined');
  assert.equal(g.people()[0].Notes, '', 'no message, no note');
  assert.equal(g.mail.length, 1, 'only the alert');
  assert.equal(g.mail[0].subject, 'Sally Ride declined your invitation to ASTRA 2027');
  assert.match(g.mail[0].body, /They did not add a message/);
  assert.equal(g.portal(token).stage, 'declined');
  assert.match(g.post({ action: 'answer', t: token, answer: 'yes' }).error, /changed your mind, reply to your invitation email/);
  assert.equal(g.post({ action: 'start', t: token, kind: 'headshot', fileName: 'a.jpg', size: 10 }).ok, false);

  // Mary said yes by email: the organizer ticks Accept, and she gets the welcome email
  g.mail.length = 0;
  g.edit('Participants', 3, 'Accept', true);
  assert.match(g.people()[1].Missing, /^Welcome email goes out after/);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].subject, 'Welcome to ASTRA 2027');
  assert.match(g.mail[0].body, /agreeing to give a talk/);
  assert.equal(g.people()[1].Status, 'Accepted');
  assert.equal(g.portal(g.people()[1].Token).stage, 'confirmed');

  // Dorothy said no by email: Not accepted marks her Declined, with no email
  g.mail.length = 0;
  g.edit('Participants', 4, 'Not accepted', true);
  assert.match(g.people()[2].Missing, /^Marked as declined after .* \(no email is sent\)/);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 0);
  assert.equal(g.people()[2].Status, 'Declined');
  assert.equal(g.people()[2].Missing, '');

  // Sally changed her mind after all: Accept still works on a Declined row
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.at(-1).subject, 'Welcome to ASTRA 2027');
  assert.equal(g.people()[0].Status, 'Accepted');

  // Later reminders go to the accepted people only
  g.mail.length = 0;
  g.advance(21 * 60);
  assert.match(reminders(), /^Sent 2 reminders/);
  assert.deepEqual(g.mail.map((m) => m.subject), ['A few things left for ASTRA 2027', 'A few things left for ASTRA 2027']);
});

test('problems with the Invite tick show in Missing', () => {
  const g = ready();
  g.edit('Participants', 2, 'Name', 'Grace Hopper');
  g.edit('Participants', 2, 'Invite', true);
  assert.equal(g.people()[0].Missing, 'Add a valid email address first.');
  g.edit('Participants', 2, 'Email', 'grace@navy.example');
  assert.match(g.people()[0].Missing, /^Pick a Role\. The invitation goes out 10 minutes after\./);
  g.edit('Participants', 2, 'Role', 'Panelist');
  g.edit('Participants', 2, 'Accept', true);
  assert.equal(g.people()[0].Missing, 'Tick one box: Invite, Accept or Not accepted.');
  g.advance(30);
  g.call('runChecks');
  assert.equal(g.mail.length, 0);
  g.edit('Participants', 2, 'Accept', false);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.length, 1);
  assert.equal(g.people()[0].Status, 'Invited');
});

test('a keynote may add slides; a role change moves the folder', () => {
  const g = ready();
  g.form(abstract({ format: 'Poster' }));
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  const token = tokenOf(g, 2);
  g.edit('Participants', 2, 'Role', 'Keynote');
  const row = g.people()[0];
  assert.match(g.DriveApp.getFolderById(row['Folder ID']).path(), /02 Speakers\/Keynotes\/Ada María Lovelace-Byron$/);
  const view = g.portal(token);
  assert.deepEqual(view.items.map((i) => [i.key, i.required]), [['headshot', true], ['bio', true], ['slides', false]]);
  assert.equal(row.Missing, 'Headshot, Bio');
});

test('folders and files carry the person\'s name, and follow a corrected name', () => {
  const g = ready();
  g.form(abstract({ name: 'Jon Smith' }));
  g.form(abstract({ name: 'Jon Smith', email: 'other@example.org', title: 'Another talk' }));
  g.edit('Participants', 2, 'Accept', true);
  g.edit('Participants', 3, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  const token = tokenOf(g, 2);
  let [first, second] = g.people();
  assert.equal(first.Folder, 'Jon Smith');
  assert.equal(second.Folder, 'Jon Smith (A-2027-002)', 'a second person with the same name gets their ID added');

  assert.equal(g.post({ action: 'bio', t: token, bio: 'Jon builds rovers.', consent: true }).ok, true);
  const started = g.post({ action: 'start', t: token, kind: 'slides', fileName: 'talk.pdf', size: 5 });
  const done = g.post({ action: 'chunk', t: token, uploadId: started.uploadId, offset: 0, data: Buffer.from('%PDF-').toString('base64') });
  assert.equal(done.items.find((i) => i.key === 'slides').file, 'Jon Smith - Slides.pdf');

  // An organizer fixes the spelling: folder, files and the Sheet's links follow
  g.edit('Participants', 2, 'Name', 'John Smith');
  first = g.people()[0];
  const folder = g.DriveApp.getFolderById(first['Folder ID']);
  assert.equal(folder.getName(), 'John Smith');
  assert.equal(first.Folder, 'John Smith');
  assert.equal(first.Slides, 'John Smith - Slides.pdf');
  assert.equal(g.cellOf(2, 'Slides').link, folder.files().find((f) => f.name === 'John Smith - Slides.pdf').getUrl());
  assert.deepEqual(folder.files().filter((f) => !f.trashed).map((f) => f.name).sort(), ['John Smith - Bio.txt', 'John Smith - Slides.pdf']);
  assert.equal(g.portal(token).items.find((i) => i.key === 'slides').file, 'John Smith - Slides.pdf');
});

test('reminders from the Start here tab', () => {
  const g = ready();
  g.form(abstract());
  g.form(abstract({ name: 'B Person', email: 'b@example.org', title: 'Other' }));
  g.edit('Participants', 2, 'Accept', true);
  g.edit('Participants', 3, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  g.mail.length = 0;
  const start = g.tab('Start here');
  const rowOf = (label) => start.cells.findIndex((line) => line[0] === label) + 1;
  g.edit('Start here', rowOf('Send reminders now'), 2, true);
  assert.equal(g.mail.length, 2);
  assert.equal(g.mail[0].subject, 'A few things left for ASTRA 2027');
  assert.match(g.mail[0].body, /• Your slides/);
  assert.match(start.get(rowOf('Send reminders now'), 4), /^Sent 2 reminders at/);
  assert.equal(start.get(rowOf('Send reminders now'), 2), false);
  // Ticking again the same day sends nothing new
  g.edit('Start here', rowOf('Send reminders now'), 2, true);
  assert.equal(g.mail.length, 2);
  g.edit('Start here', rowOf('Check everything now'), 2, true);
  assert.match(start.get(rowOf('Check everything now'), 4), /^Done at/);

  // A tick whose edit trigger never came is picked up by the next timer run
  start.set(rowOf('Check everything now'), 4, '');
  start.set(rowOf('Check everything now'), 2, true);
  g.call('runChecks');
  assert.match(start.get(rowOf('Check everything now'), 4), /^Done at/);
  assert.equal(start.get(rowOf('Check everything now'), 2), false);
});

test('edited email wording and settings are used', () => {
  const g = ready();
  const emails = g.tab('Emails');
  const line = emails.cells.findIndex((l) => l[0] === 'Accepted') + 1;
  emails.set(line, 2, 'Welcome aboard, {first name}!');
  const settings = g.tab('Settings');
  const deadline = settings.cells.findIndex((l) => l[0] === 'Upload deadline') + 1;
  settings.set(deadline, 2, 'September 15, 2027');
  const talkReg = settings.cells.findIndex((l) => l[0] === 'Talk speakers must register') + 1;
  settings.set(talkReg, 2, false);
  g.form(abstract());
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  const email = g.mail.at(-1);
  assert.equal(email.subject, 'Welcome aboard, Ada!');
  assert.match(email.body, /by September 15, 2027/);
  assert.doesNotMatch(email.body, /Register/);
  assert.equal(g.people()[0].Missing, 'Headshot, Bio, Slides');
});

test('a failed email is retried and explained', () => {
  const g = ready();
  g.form(abstract());
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.MailApp.fail = 'Service invoked too many times';
  g.call('runChecks');
  assert.match(g.people()[0].Missing, /Email not sent yet \(Service invoked too many times\)/);
  assert.equal(g.people()[0].Status, 'Submitted');
  g.MailApp.fail = '';
  g.advance(5);
  g.call('runChecks');
  assert.equal(g.people()[0].Status, 'Accepted');
});

test('contact messages get their own tab', () => {
  const g = ready();
  g.form({ form: 'Contact', page: 'x', website: '', name: 'Sam', email: 'sam@example.org', topic: 'General question', message: 'Hello' });
  assert.deepEqual(g.heads(g.tab('Contact')), ['Received', 'Name', 'Email', 'Topic', 'Message', 'Page']);
  assert.deepEqual(g.book().getSheets().map((s) => s.getName()).slice(-1), ['Contact'], 'the tab goes after the others');
  assert.equal(g.tab('Contact').cells[1][5], 'x');
  assert.equal(g.tab('Contact').cells[1][4], 'Hello');
  assert.equal(g.mail.at(-1).subject, 'New contact message from Sam');
  assert.equal(g.mail.at(-1).replyTo, 'sam@example.org');
  assert.equal(g.form({ form: 'Other' }).ok, false);
});

const sponsor = (extra = {}) => ({
  form: 'Sponsorship',
  page: 'https://astraworkshop.org/sponsorship/',
  website: '',
  organization: 'Orbital Co',
  name: 'Lee Park',
  email: 'Lee@Orbital.example',
  interests: ['Sponsor the workshop', 'Provide refreshments'],
  message: '=We would like a table near the door',
  ...extra,
});

test('the sponsorship form fills a row of the Sponsors tab and thanks the sponsor', () => {
  const g = ready();
  const before = g.mail.length;
  assert.equal(g.form(sponsor()).ok, true);
  const rows = g.people('Sponsors');
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row.Received instanceof Date);
  assert.equal(row.Organization, 'Orbital Co');
  assert.equal(row.Contact, 'Lee Park');
  assert.equal(row.Email, 'lee@orbital.example');
  assert.equal(row['Interested in'], 'Sponsor the workshop, Provide refreshments', 'every ticked box');
  assert.equal(row.Message, '=We would like a table near the door', 'kept as typed, not run as a formula');
  assert.equal(row.Status, 'New');
  const sent = g.mail.slice(before);
  const thanks = sent.find((m) => m.to === 'lee@orbital.example');
  assert.equal(thanks.subject, 'Thank you for your interest in sponsoring ASTRA 2027');
  assert.match(thanks.body, /^Hi Lee,\n\nThank you for your interest in sponsoring ASTRA 2027\. We received your request for Orbital Co\.\n\nInterested in: Sponsor the workshop, Provide refreshments\n\nThe organizers will be in touch soon/);
  const alert = sent.find((m) => m.subject === 'New sponsorship request from Orbital Co');
  assert.equal(alert.replyTo, 'lee@orbital.example');
  assert.match(alert.body, /^Lee Park \(lee@orbital\.example\)/);
  assert.match(alert.body, /Interested in: Sponsor the workshop, Provide refreshments/);
  assert.match(alert.body, /Message:\n=We would like a table near the door/);

  // A double click is kept once
  g.form(sponsor());
  assert.equal(g.people('Sponsors').length, 1);
  // Nothing picked (or a page from before the choices): no empty lines in the email
  g.advance(20);
  g.form(sponsor({ interests: [], message: '' }));
  assert.equal(g.people('Sponsors').length, 2);
  assert.match(g.mail.at(-2).body, /request for Orbital Co\.\n\nThe organizers will be in touch/);
  // One add-on arrives as a single value
  g.form(sponsor({ organization: 'Small Co', email: 'a@small.example', interests: 'Have an exhibit table' }));
  assert.equal(g.people('Sponsors')[2]['Interested in'], 'Have an exhibit table');
  // Missing details and spam
  assert.equal(g.form(sponsor({ organization: '' })).ok, false);
  assert.equal(g.form(sponsor({ email: 'not-an-email' })).ok, false);
  assert.equal(g.form(sponsor({ website: 'http://spam.example' })).ok, true);
  assert.equal(g.people('Sponsors').length, 3);
  // An organizer's own columns and edits stay; a missing column comes back at the end
  const tab = g.tab('Sponsors');
  tab.cells.forEach((line) => line.splice(g.heads(tab).indexOf('Interested in'), 1));
  g.form(sponsor({ organization: 'Third Co', email: 'c@third.example' }));
  assert.equal(g.heads(tab).at(-1), 'Interested in');
  assert.equal(g.people('Sponsors')[3]['Interested in'], 'Sponsor the workshop, Provide refreshments');
  // An older Sheet without the tab gets it
  const book = g.book();
  book.sheets.splice(book.sheets.findIndex((s) => s.name === 'Sponsors'), 1);
  g.form(sponsor({ organization: 'Fourth Co', email: 'd@fourth.example' }));
  assert.equal(g.people('Sponsors').length, 1);
  assert.equal(g.heads(g.tab('Sponsors'))[0], 'Received');
});

test('small helpers', () => {
  const g = ready();
  assert.equal(g.get("personName_({ name: '  José  Núñez ', id: 'A-2027-001' })"), 'José Núñez');
  assert.equal(g.get("personName_({ name: 'A/B: \"C\"', id: 'A-2027-001' })"), 'A B C');
  assert.equal(g.get("personName_({ name: '', id: 'I-2027-004' })"), 'Speaker I-2027-004');
  assert.equal(g.get("firstName_('')"), 'there');
  assert.equal(g.get("extension_('Final.Slides.PPTX')"), 'pptx');
  assert.equal(g.get("extension_('photo.jpeg')"), 'jpg');
  assert.equal(g.get("nextId_(['A-2027-009', 'I-2027-010', 'A-2026-050', ''], 'A', 2027)"), 'A-2027-011');
  assert.equal(g.get("fill_('Hi {First Name}, {unknown}', { 'first name': 'Ada' })"), 'Hi Ada, {unknown}');
  assert.equal(g.get("wordCount_(' one two\\nthree ')"), 3);
  assert.match(g.get("emailHtml_('a <b>\\n\\nhttps://x.org/p#t')"), /&lt;b&gt;<\/p><p style="margin:0 0 14px"><a href="https:\/\/x.org\/p#t"/);
});

// Accepted talk (Ada), poster (Mae) and invited panelist (Grace), for the program tests
function withSpeakers() {
  const g = ready();
  g.form(abstract());
  g.form(abstract({ format: 'Poster', name: 'Mae Jemison', email: 'mae@example.org', title: 'Microbes in microgravity', affiliation: 'Dorothy Jemison Foundation' }));
  g.edit('Participants', 4, 'Name', 'Grace Hopper');
  g.edit('Participants', 4, 'Email', 'grace@example.org');
  g.edit('Participants', 4, 'Role', 'Panelist');
  [2, 3, 4].forEach((row) => g.edit('Participants', row, 'Accept', true));
  g.advance(11);
  g.call('runChecks');
  const ada = tokenOf(g, 2);
  upload(g, ada, 'headshot', 'me.jpg', Buffer.from('ADA-PHOTO'));
  assert.equal(g.post({ action: 'bio', t: ada, bio: 'Ada builds rovers.', consent: true }).ok, true);
  assert.equal(g.post({ action: 'bio', t: tokenOf(g, 4), bio: 'Grace wrote compilers.', consent: false }).ok, true);
  const program = g.tab('Program');
  const put = (row, values) => Object.entries(values).forEach(([header, value]) => program.set(row, g.heads(program).indexOf(header) + 1, value));
  put(2, { Day: 'Thursday, October 7', 'Day theme': 'Rovers and robots', Time: '9:00 AM', Kind: 'Keynote', Speakers: 'ada maria lovelace-byron' });
  put(3, { Day: 'Thursday, October 7', Time: '10:00 AM', Kind: 'Panel', Title: 'Panel 1: Rovers', Speakers: 'Grace Hopper, Pat Unknown', Moderator: 'Dr. Who, TARDIS', Room: 'Ballroom A' });
  put(4, { Day: 'Thursday, October 7', Time: '12:00 PM', Kind: 'Break', Title: 'Lunch' });
  put(6, { Day: 'Friday, October 8', Time: '9:00 AM', Kind: 'Poster Session', Title: 'Posters' });
  g.edit('Program', 6, 'Room', 'Hall B');
  return g;
}

const startRow = (g, label) => g.tab('Start here').cells.findIndex((line) => line[0] === label) + 1;
const tick = (g, label) => {
  g.edit('Start here', startRow(g, label), 2, true);
  return g.tab('Start here').get(startRow(g, label), 4);
};

test('the Program tab checks names against Participants', () => {
  const g = withSpeakers();
  const check = (row) => g.tab('Program').get(row, g.heads(g.tab('Program')).indexOf('Check') + 1);
  assert.equal(check(2), 'OK');
  assert.equal(check(3), 'Grace Hopper chose not to show a photo or bio; Pat Unknown is not an accepted participant or a guest, so is shown as typed');
  assert.equal(check(4), 'OK');
  assert.equal(check(5), '', 'empty rows stay empty');
  assert.equal(check(6), 'OK');
});

test('Publish working program puts the program, photos and bios on the website in one commit', () => {
  const g = withSpeakers();
  assert.match(tick(g, 'Publish working program'), /^Needs the GitHub key first/);
  assert.equal(g.github.commits.length, 0);

  g.props.GITHUB_TOKEN = 'good-token';
  assert.match(tick(g, 'Publish working program'), /^Published the working program at .*: 4 sessions, 2 speakers\. The website shows it in about 2 minutes\.$/);
  assert.equal(g.tab('Start here').get(startRow(g, 'Publish working program'), 2), false, 'the box unticks');
  assert.equal(g.github.commits.length, 1);
  assert.equal(g.github.commits[0].message, 'Update the 2027 working program');
  assert.deepEqual(g.github.commits[0].author, { name: 'Tyler Barr', email: '235971253+tyler-barr4@users.noreply.github.com' });
  assert.deepEqual(g.github.commits[0].committer, g.github.commits[0].author);
  const data = JSON.parse(g.github.files['src/data/program/2027.json'].toString('utf8'));
  assert.equal(data.year, 2027);
  assert.equal(data.stage, 'working');
  assert.equal(data.timezone, 'All times Eastern');
  assert.deepEqual(data.days.map((day) => [day.title, day.theme, day.sessions.length]), [['Thursday, October 7', 'Rovers and robots', 3], ['Friday, October 8', '', 1]]);
  const [keynote, panel, lunch] = data.days[0].sessions;
  assert.deepEqual(keynote, { time: '9:00 AM', kind: 'Keynote', title: 'Autonomous rovers', people: [{ name: 'Ada María Lovelace-Byron', org: 'Analytical Engines Lab', speaker: 'ada-maria-lovelace-byron' }] });
  assert.deepEqual(panel.people, [{ name: 'Grace Hopper', speaker: 'grace-hopper' }, { name: 'Pat Unknown' }]);
  assert.equal(panel.moderator, 'Dr. Who, TARDIS');
  assert.equal(panel.room, 'Ballroom A');
  assert.deepEqual(lunch, { time: '12:00 PM', kind: 'Break', title: 'Lunch' });
  assert.deepEqual(data.speakers, [
    { id: 'ada-maria-lovelace-byron', name: 'Ada María Lovelace-Byron', org: 'Analytical Engines Lab', role: 'Talk', talk: 'Autonomous rovers', bio: 'Ada builds rovers.', photo: 'ada-maria-lovelace-byron.jpg' },
    { id: 'grace-hopper', name: 'Grace Hopper', org: '', role: 'Panelist', talk: 'Panel 1: Rovers' },
  ]);
  assert.deepEqual(data.posters, [{ name: 'Mae Jemison', title: 'Microbes in microgravity', org: 'Dorothy Jemison Foundation' }]);
  assert.equal(g.github.files['src/assets/speakers/2027/ada-maria-lovelace-byron.jpg'].toString(), 'ADA-PHOTO');
  assert.equal(g.github.files['README.md'].toString(), '# ASTRA', 'other files are kept');

  // Nothing changed: no new commit
  assert.match(tick(g, 'Publish working program'), /The website already shows this working program\.$/);
  assert.equal(g.github.commits.length, 1);

  // Ada withdraws her photo and bio: they leave the website too
  assert.equal(g.post({ action: 'bio', t: tokenOf(g, 2), bio: 'Ada builds rovers.', consent: false }).ok, true);
  assert.match(tick(g, 'Publish working program'), /^Published the working program at/);
  assert.equal(g.github.commits.length, 2);
  assert.equal(g.github.files['src/assets/speakers/2027/ada-maria-lovelace-byron.jpg'], undefined);
  const after = JSON.parse(g.github.files['src/data/program/2027.json'].toString('utf8'));
  assert.equal(after.speakers[0].photo, undefined);
  assert.equal(after.speakers[0].bio, undefined);

  // The same program, now final: only the label changes
  assert.match(tick(g, 'Publish final program'), /^Published the final program at .*: 4 sessions, 2 speakers\./);
  assert.equal(g.github.commits.length, 3);
  assert.equal(g.github.commits[2].message, 'Publish the 2027 final program');
  assert.equal(JSON.parse(g.github.text('src/data/program/2027.json')).stage, 'final');
  assert.match(tick(g, 'Publish final program'), /already shows this final program/);

  // An emptied Program tab takes the page off the website and drops the photos
  const program = g.tab('Program');
  program.cells = program.cells.slice(0, 1);
  assert.match(tick(g, 'Publish working program'), /the Program tab is empty, so the website hides its Program page/);
  assert.equal(g.github.commits.length, 4);
  assert.deepEqual(JSON.parse(g.github.files['src/data/program/2027.json'].toString('utf8')).days, []);
  assert.equal(Object.keys(g.github.files).filter((name) => name.startsWith('src/assets/speakers/')).length, 0);

  // A refused key is explained in the Last result column
  g.props.GITHUB_TOKEN = 'old-token';
  assert.match(tick(g, 'Publish working program'), /^Stopped with a problem: GitHub did not accept the key/);
});

test('the 2027 Sheet, made before these existed, gets the new tabs, columns and boxes', () => {
  const g = ready();
  g.form(abstract());
  const book = g.book();
  ['Program', 'Guests', 'Website', 'Recordings', 'Sponsors', 'Names'].forEach((name) => book.sheets.splice(book.sheets.findIndex((s) => s.name === name), 1));
  // Participants as first made: no In program or Published slot column, no examples under the headers
  const people = g.tab('Participants');
  people.cells[0] = g.heads(people);
  // Settings as first made: no Example column
  const settings = g.tab('Settings');
  settings.cells.forEach((line) => line.splice(3));
  const drop = (header) => { const col = g.heads(people).indexOf(header); people.cells.forEach((line) => line.splice(col, 1)); };
  drop('In program');
  drop('Published slot');
  drop('Invite');
  drop('Invitation note');
  // Emails as first made: "Invited" for the welcome email, no invitation emails
  const emails = g.tab('Emails');
  ['Invitation', 'Invitation reminder', 'Sponsorship received'].forEach((name) => emails.cells.splice(emails.cells.findIndex((line) => line[0] === name), 1));
  emails.cells.find((line) => line[0] === 'Welcome')[0] = 'Invited';
  emails.cells.find((line) => line[0] === 'Invited')[1] = 'Glad you are coming, {first name}';
  const help = emails.cells.find((line) => String(line[0]).startsWith('Words in'));
  help[0] = 'Words in {curly brackets} are filled in for each person: {first name}. Keep them spelled exactly like this.';
  const start = g.tab('Start here');
  const step3 = start.cells.findIndex((line) => String(line[0]).startsWith('3. '));
  start.cells[step3][0] = '3. To add an invited panelist or keynote, type their Name and Email in a new row of Participants, pick the Role and tick Accept.';
  // and ten steps, without the one about sponsors
  start.cells.splice(start.cells.findIndex((line) => String(line[0]).startsWith('9. Sponsors')), 1);
  const stepCount = () => start.cells.filter((line) => /^\d+\. /.test(String((line || [])[0]))).length;
  assert.equal(stepCount(), 10);
  // As it was first made: "Update website" after the two boxes, with a note below it
  const first = startRow(g, 'Check everything now');
  start.cells.splice(first - 1, 7, ['Check everything now', false, 'a', ''], ['Send reminders now', false, 'b', ''],
    ['Update website', false, 'old text', 'Published at Mar 1, 9:00 AM'], ['A note under the boxes', '', '', '']);
  Object.keys(start.checkboxes).forEach((key) => delete start.checkboxes[key]);
  [0, 1, 2].forEach((i) => { start.checkboxes[(first + i) + ',2'] = true; });
  g.call('runChecks');
  assert.deepEqual(book.getSheets().map((s) => s.getName()), TABS);
  const labels = () => start.cells.map((line) => (line || [])[0]);
  const firstBox = startRow(g, 'Check everything now');
  assert.equal(firstBox, first + 1, 'the boxes move down a line for the new step');
  assert.deepEqual(labels().slice(firstBox - 1, firstBox + 7), ACTIONS.concat('A note under the boxes'));
  const working = startRow(g, 'Publish working program');
  assert.equal(start.get(working, 4), 'Published at Mar 1, 9:00 AM', 'its last result stays');
  assert.match(start.get(working, 3), /working program/);
  ACTIONS.forEach((label) => assert.equal(start.checkboxes[startRow(g, label) + ',2'], true, label));
  const headers = g.heads(people);
  assert.equal(headers.indexOf('In program'), headers.indexOf('Registered') + 1, 'In program goes next to Registered');
  assert.deepEqual(headers.slice(headers.indexOf('Role'), headers.indexOf('Notes') + 1), ['Role', 'Invite', 'Accept', 'Not accepted', 'Invitation note', 'Notes']);
  assert.deepEqual(emails.cells.slice(1, 10).map((line) => line[0]), ['Submission received', 'Accepted', 'Invitation', 'Invitation reminder', 'Welcome', 'Not accepted', 'Reminder', 'All set', 'Sponsorship received']);
  assert.equal(emails.cells.find((line) => line[0] === 'Welcome')[1], 'Glad you are coming, {first name}', 'edited wording stays');
  assert.match(emails.cells.find((line) => String(line[0]).startsWith('Words in'))[0], /\{note\}.*\{choices\}/);
  assert.match(start.cells[step3][0], /tick Invite/);
  assert.equal(stepCount(), 11, 'the sponsors step is added');
  assert.match(start.cells[step3 + 6][0], /^9\. Sponsors who send the form/);
  assert.match(start.cells[step3 + 8][0], /^11\. After the workshop/);
  assert.equal(start.cells[step3 + 9][0], '', 'the gap before the boxes stays');
  // Examples under the headers, and Example columns
  assert.equal(people.cells[0][g.heads(people).indexOf('Email')], 'Email\ne.g. jane.smith@nasa.gov');
  assert.equal(settings.get(1, 4), 'Example');
  assert.equal(settings.get(settingRow(settings, 'Minutes before decision emails send'), 4), '10');
  assert.match(start.get(startRow(g, 'Send reminders now'), 3), /everyone invited who has not answered/);
  assert.equal(headers[headers.length - 1], 'Published slot');
  assert.equal(g.people()[0].Name, 'Ada María Lovelace-Byron', 'rows keep their values');
  assert.equal(g.people()[0].Status, 'Submitted');
  g.call('runChecks');
  assert.equal(book.getSheets().filter((s) => s.getName() === 'Program').length, 1, 'added once');
  assert.equal(labels().filter((label) => label === 'Archive this year').length, 1, 'added once');
  assert.equal(g.heads(people).filter((header) => header === 'In program').length, 1, 'added once');
  assert.equal(emails.cells.filter((line) => line[0] === 'Invitation').length, 1, 'added once');
  assert.equal(stepCount(), 11, 'steps added once');
  // Organizers may reword a step: it is kept
  start.cells[step3 + 6][0] = '9. Sponsors: see the Sponsors tab.';
  g.call('runChecks');
  assert.equal(start.cells[step3 + 6][0], '9. Sponsors: see the Sponsors tab.');
  // A typed-in row from before can be invited, and the renamed welcome email keeps its wording
  g.edit('Participants', 3, 'Name', 'Grace Hopper');
  g.edit('Participants', 3, 'Email', 'grace@navy.example');
  g.edit('Participants', 3, 'Role', 'Panelist');
  g.edit('Participants', 3, 'Invite', true);
  g.advance(11);
  g.call('runChecks');
  assert.equal(g.mail.at(-1).subject, 'Invitation to join a panel at ASTRA 2027');
  g.post({ action: 'answer', t: g.people()[1].Token, answer: 'yes' });
  assert.ok(g.mail.some((m) => m.subject === 'Glad you are coming, Grace'));

  // A Program tab made before "Add a speaker": the column goes in after Speakers, entries move along
  const program = g.tab('Program');
  const add = g.heads(program).indexOf('Add a speaker');
  program.cells.forEach((line) => line.splice(add, 1));
  program.set(2, 1, 'Thursday, October 7');
  program.set(2, g.heads(program).indexOf('Speakers') + 1, 'Ada María Lovelace-Byron');
  program.set(2, g.heads(program).indexOf('Room') + 1, 'Hall C');
  g.call('runChecks');
  assert.equal(g.heads(program).join('|'), 'Day|Day theme|Time|Kind|Title|Speakers|Add a speaker|Moderator|Room|Check');
  assert.equal(program.get(2, 9), 'Hall C');
});

test('a Sheet from the version with sponsorship levels loses them while they are unused', () => {
  const g = ready();
  const book = g.book();
  // As that version made it: a Sponsor options tab, a Sponsors tab with levels, and its two steps
  const options = book.insertSheet('Sponsor options', 5);
  options.cells = [['Type\ne.g. Level', 'Option\ne.g. Gold Sponsor', 'Price\ne.g. $2,500', 'What it includes']];
  const sponsors = g.tab('Sponsors');
  sponsors.cells = [['Received\nautomatic', 'Organization', 'Contact', 'Email', 'Phone', 'Website', 'Level', 'Add-ons', 'Message', 'Status', 'Amount', 'Notes']];
  const start = g.tab('Start here');
  const step = (n) => start.cells.findIndex((line) => String((line || [])[0]).startsWith(n + '. '));
  start.cells[step(8)][0] = '8. Fill in the Website tab (dates, venue, key dates, whether abstracts and registration are open) and the Sponsor options tab (sponsorship levels and add-ons, with prices), then tick Publish event details.';
  start.cells[step(9)][0] = '9. Sponsors who send the form on the Sponsorship page appear in the Sponsors tab with the level and add-ons they picked, and you get an email. Keep their Status up to date there.';
  g.call('runChecks');
  assert.deepEqual(book.getSheets().map((s) => s.getName()), TABS);
  assert.equal(g.heads(g.tab('Sponsors')).join('|'), 'Received|Organization|Contact|Email|Interested in|Message|Status|Notes');
  assert.match(start.cells[step(8)][0], /and tick Publish event details\.$/);
  assert.match(start.cells[step(9)][0], /with what they would like to do and their message/);
  // Rows someone typed are never thrown away
  const typed = book.insertSheet('Sponsor options', 5);
  typed.cells = [['Type', 'Option'], ['Level', 'Gold']];
  g.tab('Sponsors').cells[1] = ['', 'Typed Co'];
  g.call('runChecks');
  assert.ok(book.getSheetByName('Sponsor options'));
  assert.equal(g.tab('Sponsors').cells[1][1], 'Typed Co');
});

// The website files Archive this year reads, as they are in this repository
function seedWebsite(g, paths = ['src/data/editions/2027.yaml', 'src/data/site.yaml', 'src/data/templates/next-year.yaml']) {
  paths.forEach((path) => g.github.seed(path, fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8')));
}
test('Archive this year asks first, then starts next year in Drive, the Sheet and on the website', () => {
  const g = ready();
  g.form(abstract());
  seedWebsite(g);
  const oldBook = g.book();
  const oldId = g.props.SHEET_ID;
  const oldStart = g.tab('Start here');
  // Wording and options changed during the year
  g.tab('Emails').set(2, 2, 'Thanks for your abstract, {first name}');
  const settings = g.tab('Settings');
  settings.set(settingRow(settings, 'Send alerts to'), 2, 'team@example.org');
  settings.set(settingRow(settings, 'Upload deadline'), 2, 'September 15, 2027');
  const box = startRow(g, 'Archive this year');
  const press = () => { g.edit('Start here', box, 2, true); return oldStart.get(box, 4); };

  assert.match(press(), /^Needs the GitHub key first/);
  g.props.GITHUB_TOKEN = 'good-token';
  assert.match(press(), /^Nothing changed yet\. To confirm, tick it again within 10 minutes\. That moves ASTRA 2027 to Past Workshops/);
  g.advance(11);
  assert.match(press(), /^Nothing changed yet/, 'a confirmation older than 10 minutes asks again');
  assert.equal(g.props.YEAR, '2027');
  assert.equal(g.github.commits.length, 0);

  g.advance(2);
  const result = press();
  assert.match(result, /^Done on .*\. ASTRA 2027 moves to Past Workshops on the website in about 2 minutes, with 0 recordings and 0 photos\. The ASTRA 2028 Sheet is in Drive > ASTRA Workshop > ASTRA Workshop 2028: https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  assert.equal(oldStart.get(box, 2), false, 'the box unticks');

  // Drive and the new Sheet
  const series = g.root.folders().find((f) => f.name === 'ASTRA Workshop');
  const y2028 = series.folders().find((f) => f.name === 'ASTRA Workshop 2028');
  assert.deepEqual(y2028.folders().map((f) => f.name).sort(), ['01 Attendees', '02 Speakers', '03 Sponsors', '04 Program', '05 Conference Photos', '06 Conference Recordings']);
  assert.equal(y2028.files()[0].name, 'ASTRA 2028 Workshop Sheet');
  assert.equal(g.props.YEAR, '2028');
  assert.notEqual(g.props.SHEET_ID, oldId);
  assert.equal(g.props.PREVIOUS_SHEET_ID, oldId);
  assert.equal(g.props.FOLDER_ID, y2028.id);
  assert.deepEqual(g.book().getSheets().map((s) => s.getName()), TABS);
  const next = g.tab('Settings');
  assert.equal(next.get(settingRow(next, 'Year'), 2), 2028);
  assert.equal(next.get(settingRow(next, 'Send alerts to'), 2), 'team@example.org', 'settings carry over');
  assert.equal(next.get(settingRow(next, 'Upload deadline'), 2), '', 'yearly settings start empty');
  assert.equal(next.get(settingRow(next, 'Registration page'), 2), 'https://astraworkshop.org/2028/registration/');
  assert.equal(g.tab('Emails').get(2, 2), 'Thanks for your abstract, {first name}', 'email wording carries over');
  assert.equal(g.tab('Participants').getLastRow(), 1, 'no participants yet');
  assert.deepEqual(g.triggers.map((t) => t.handler).sort(), ['onSheetEdit', 'runChecks']);
  assert.equal(g.triggers.find((t) => t.handler === 'onSheetEdit').sheet, g.props.SHEET_ID);

  // The old Sheet says where things went, and keeps its rows
  assert.equal(oldStart.get(1, 1), 'ASTRA 2027 Workshop Sheet (archived)');
  assert.match(oldStart.get(2, 1), /now use the ASTRA 2028 Sheet: https:\/\/docs\.google\.com\/spreadsheets\/d\//);
  assert.equal(oldBook.getSheetByName('Participants').getLastRow(), 2);

  // The website: one commit, 2027 is past, 2028 is upcoming, the announcement bar points at 2028
  assert.equal(g.github.commits.length, 1);
  assert.equal(g.github.commits[0].message, 'Archive ASTRA 2027 and start ASTRA 2028');
  const y2027 = parse(g.github.text('src/data/editions/2027.yaml'));
  assert.equal(y2027.status, 'past');
  assert.equal(y2027.year, 2027);
  const nextYaml = g.github.text('src/data/editions/2028.yaml');
  assert.doesNotMatch(nextYaml, /\{\{|^#!/m);
  const nextData = parse(nextYaml);
  assert.equal(nextData.status, 'upcoming');
  assert.equal(nextData.year, 2028);
  assert.equal(nextData.abstracts.open, false);
  const site = parse(g.github.text('src/data/site.yaml'));
  assert.deepEqual(site.announcement, { bold: 'ASTRA 2028', text: 'is in planning. Dates and venue to be announced.', link: '/2028/' });
  assert.equal(parse(fs.readFileSync(new URL('../../src/data/site.yaml', import.meta.url), 'utf8')).name, site.name, 'the rest of site.yaml is unchanged');

  // From now on abstracts and edits go to 2028
  assert.deepEqual(g.form(abstract({ email: 'new@example.org' })), { ok: true, id: 'A-2028-001' });
  assert.equal(oldBook.getSheetByName('Participants').getLastRow(), 2);
});

test('Archive this year changes nothing when the website files are not as expected', () => {
  const g = ready();
  seedWebsite(g, ['src/data/editions/2027.yaml', 'src/data/site.yaml']);
  g.props.GITHUB_TOKEN = 'good-token';
  const oldStart = g.tab('Start here');
  const box = startRow(g, 'Archive this year');
  g.edit('Start here', box, 2, true);
  g.edit('Start here', box, 2, true);
  assert.match(oldStart.get(box, 4), /^Stopped with a problem: The website has no src\/data\/templates\/next-year\.yaml, so nothing was changed\./);
  const series = g.root.folders().find((f) => f.name === 'ASTRA Workshop');
  assert.equal(series.folders().some((f) => f.name === 'ASTRA Workshop 2028'), false);
  assert.equal(g.props.YEAR, '2027');
  assert.equal(g.github.commits.length, 0);

  // Run again after a half-finished archive: files already changed are left alone
  const files = (path) => fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
  const done = g.call('archiveFiles_', {
    edition: files('src/data/editions/2027.yaml').replace('status: upcoming', 'status: past'),
    next: 'year: 2028',
    template: null,
    site: files('src/data/site.yaml').replace('bold: ASTRA 2027', 'bold: ASTRA 2028').replace('link: /2027/', 'link: /2028/').replace(/text: .*/, 'text: is in planning. Dates and venue to be announced.'),
  }, 2027, 2028);
  assert.deepEqual(Object.keys(done), []);
});

test('Publish event details puts the Website tab on the ASTRA pages', () => {
  const g = ready();
  const web = g.tab('Website');
  const put = (label, value) => web.set(settingRow(web, label), 2, value);
  g.props.GITHUB_TOKEN = 'good-token';
  // Untouched, it says everything is still to be announced
  assert.match(tick(g, 'Publish event details'), /^Published at .*\. The ASTRA 2027 pages show it in about 2 minutes\. Dates: To be announced\. Call for abstracts: not yet open\. Registration: not yet open\.$/);
  let details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(details.stage, 'In planning');
  assert.equal(details.dates, undefined);
  assert.equal(details.abstracts.open, false);
  assert.equal(details.abstracts.notice_detail, 'The opening date and the deadline will be posted on this page.');

  put('First day', g.run('new Date(2027, 9, 7)'));
  put('Last day', g.run('new Date(2027, 9, 8)'));
  put('Venue', 'Duva Ballrooms');
  put('City', 'Daytona Beach, FL');
  put('Call for abstracts opens', g.run('new Date(2027, 2, 1)'));
  put('Abstract deadline', 'June 30, 2027');
  put('Abstract form', 'Open');
  put('Abstract word limit', 300);
  put('Students and Faculty price', 25);
  put('Industry price', '$150');
  put('Checkout link', 'https://tickets.example.org/astra-2027');
  put('Sponsorship packet', 'https://drive.google.com/file/d/abc/view');
  assert.match(tick(g, 'Publish event details'), /Dates: October 7–8, 2027\. Call for abstracts: open\. Registration: not yet open\.$/);
  assert.equal(g.github.commits.length, 2);
  assert.equal(g.github.commits[1].message, 'Update the 2027 event details');
  details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(details.dates, 'October 7–8, 2027');
  assert.equal(details.start_date, '2027-10-07');
  assert.equal(details.end_date, '2027-10-08');
  assert.equal(details.short_dates, 'Oct 7–8');
  assert.equal(details.venue, 'Duva Ballrooms');
  assert.equal(details.location, 'Daytona Beach, FL');
  assert.equal(details.summary, 'October 7–8, 2027 in Daytona Beach, FL.');
  assert.equal(details.stage, 'Call for abstracts open');
  assert.deepEqual(details.key_dates, [
    { milestone: 'Call for abstracts opens', date: 'March 1, 2027' },
    { milestone: 'Abstract deadline', date: 'June 30, 2027' },
    { milestone: 'Registration opens', date: 'To be announced' },
    { milestone: 'Workshop', date: 'October 7–8, 2027' },
  ]);
  assert.deepEqual(details.abstracts, {
    open: true, status: 'Open', notice: 'The call for abstracts is open.', notice_detail: 'Send your abstract by June 30, 2027.', word_limit: '300',
    dates: [{ label: 'Call opens', date: 'March 1, 2027' }, { label: 'Deadline', date: 'June 30, 2027' }, { label: 'Decisions', date: 'To be announced' }],
  });
  assert.deepEqual(details.registration.prices, { 'Students and Faculty': '$25', Industry: '$150' });
  assert.equal(details.registration.checkout_link, undefined, 'no checkout until registration opens');
  assert.deepEqual(details.sponsorship, { packet: 'https://drive.google.com/file/d/abc/view' });

  put('Registration status', 'Open');
  assert.match(tick(g, 'Publish event details'), /Registration: open\.$/);
  details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(details.stage, 'Registration open');
  assert.equal(details.registration.checkout_link, 'https://tickets.example.org/astra-2027');
  assert.equal(details.registration.notice_detail, 'Choose your pass, then select Register now below.');
  put('Checkout link', '<div id="tt-widget"></div><script src="https://cdn.example/widget.js"></script>');
  tick(g, 'Publish event details');
  details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(details.registration.checkout_link, undefined);
  assert.equal(details.registration.notice_detail, 'Choose your pass, then register through the checkout below.');
  assert.match(details.registration.checkout_embed, /^<div id="tt-widget">/);

  put('Abstract form', 'Closed');
  tick(g, 'Publish event details');
  details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(details.abstracts.open, false);
  assert.equal(details.abstracts.notice, 'The call for abstracts is closed.');
  assert.match(tick(g, 'Publish event details'), /^Checked at .*\. The website already shows these details\./);
});

test('names picked in "Add a speaker" move into Speakers', () => {
  const g = withSpeakers();
  const program = g.tab('Program');
  const col = (header) => g.heads(program).indexOf(header) + 1;
  assert.deepEqual(g.tab('Names').cells.slice(1).map((line) => line[0]), ['Ada María Lovelace-Byron', 'Grace Hopper', 'Mae Jemison']);
  g.edit('Program', 3, 'Add a speaker', 'Mae Jemison');
  assert.equal(program.get(3, col('Speakers')), 'Grace Hopper, Pat Unknown, Mae Jemison');
  assert.equal(program.get(3, col('Add a speaker')), '');
  g.edit('Program', 3, 'Add a speaker', 'grace hopper');
  assert.equal(program.get(3, col('Speakers')), 'Grace Hopper, Pat Unknown, Mae Jemison', 'a name already there is not added twice');
  // A pick the edit trigger missed is moved by the timer
  program.set(7, col('Add a speaker'), 'Ada María Lovelace-Byron');
  g.call('runChecks');
  assert.equal(program.get(7, col('Speakers')), 'Ada María Lovelace-Byron');
  assert.equal(program.get(7, col('Add a speaker')), '');
});

test('guests get a speaker card, with a photo from a Drive link', () => {
  const g = withSpeakers();
  const series = g.root.folders().find((f) => f.name === 'ASTRA Workshop');
  const photo = series.createFile('Dean Smith.jpg', 'DEAN', 'image/jpeg');
  const big = series.createFile('Moderator.heic', 'HEIC', 'image/heif');
  big.size = 4 * 1024 * 1024;
  const guests = g.tab('Guests');
  guests.set(2, 1, 'Dean Ann Smith');
  guests.set(2, 2, 'Embry-Riddle Aeronautical University');
  guests.set(2, 3, 'Ann leads the college.');
  guests.set(2, 4, 'https://drive.google.com/file/d/' + photo.id + '/view?usp=sharing');
  guests.set(3, 1, 'Sam Rivers');
  guests.set(3, 4, 'https://drive.google.com/file/d/fi999999xxxxxxxxxxxxxxxxxxxx/view');
  g.edit('Guests', 4, 1, 'Lee Park');
  g.edit('Guests', 4, 4, big.id);
  assert.equal(guests.get(2, 5), 'OK');
  assert.match(guests.get(3, 5), /^This photo link does not open/);
  assert.equal(g.tab('Names').cells.slice(1).map((line) => line[0]).join(', '), 'Ada María Lovelace-Byron, Dean Ann Smith, Grace Hopper, Lee Park, Mae Jemison, Sam Rivers');

  const program = g.tab('Program');
  program.set(8, 1, 'Thursday, October 7');
  program.set(8, 3, '8:30 AM');
  program.set(8, 4, 'Session');
  program.set(8, 5, 'Welcome');
  g.edit('Program', 8, 'Add a speaker', 'Dean Ann Smith');
  g.edit('Program', 3, 'Speakers', 'Grace Hopper, Lee Park, Sam Rivers');
  const check = program.get(3, g.heads(program).indexOf('Check') + 1);
  assert.equal(check, 'Grace Hopper chose not to show a photo or bio', 'guests are known names');

  g.props.GITHUB_TOKEN = 'good-token';
  assert.match(tick(g, 'Publish working program'), /: 5 sessions, 5 speakers\./);
  const data = JSON.parse(g.github.text('src/data/program/2027.json'));
  const dean = data.speakers.find((person) => person.name === 'Dean Ann Smith');
  assert.deepEqual(dean, { id: 'dean-ann-smith', name: 'Dean Ann Smith', org: 'Embry-Riddle Aeronautical University', role: 'Guest', talk: 'Welcome', bio: 'Ann leads the college.', photo: 'dean-ann-smith.jpg' });
  assert.equal(g.github.text('src/assets/speakers/2027/dean-ann-smith.jpg'), 'DEAN');
  const lee = data.speakers.find((person) => person.name === 'Lee Park');
  assert.equal(lee.photo, 'lee-park.jpg');
  assert.equal(g.github.text('src/assets/speakers/2027/lee-park.jpg'), 'PREVIEW-Moderator.heic-800', 'a big photo comes through Drive\'s resized preview');
  assert.equal(data.speakers.find((person) => person.name === 'Sam Rivers').photo, undefined);
  const welcome = data.days[0].sessions.find((session) => session.title === 'Welcome');
  assert.deepEqual(welcome.people, [{ name: 'Dean Ann Smith', org: 'Embry-Riddle Aeronautical University', speaker: 'dean-ann-smith' }]);
  assert.match(program.get(3, g.heads(program).indexOf('Check') + 1), /the photo link for Sam Rivers does not open/);
});

test('In program shows where each accepted person is, and the portal shows their session once published', () => {
  const g = withSpeakers();
  const inProgram = (row) => g.people()[row - 2]['In program'];
  assert.equal(inProgram(2), 'Thursday, October 7 · 9:00 AM');
  assert.equal(inProgram(3), 'Friday, October 8 · 9:00 AM', 'posters are placed at the poster session');
  assert.equal(inProgram(4), 'Thursday, October 7 · 10:00 AM');
  // Someone accepted but not on the program yet
  g.form(abstract({ name: 'Katherine Johnson', email: 'kj@example.org', title: 'Orbits by hand' }));
  g.edit('Participants', 5, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  assert.equal(inProgram(5), 'Not yet');
  assert.equal(inProgram(5 - 1 + 1), 'Not yet');
  assert.equal(g.portal(tokenOf(g, 2)).program, null, 'nothing in the portal before the program is published');

  g.props.GITHUB_TOKEN = 'good-token';
  assert.match(tick(g, 'Publish working program'), / Not in the program yet: Katherine Johnson\.$/);
  const ada = g.portal(tokenOf(g, 2));
  assert.deepEqual(ada.program, { stage: 'working', url: 'https://astraworkshop.org/2027/program/', sessions: [{ day: 'Thursday, October 7', time: '9:00 AM', kind: 'Keynote', title: 'Autonomous rovers' }] });
  assert.equal(g.portal(tokenOf(g, 3)).program.sessions[0].room, 'Hall B');
  assert.equal(g.portal(tokenOf(g, 5)).program, null);

  // A change in the Program tab reaches the portal only when published again
  g.edit('Program', 2, 'Time', '9:30 AM');
  assert.equal(inProgram(2), 'Thursday, October 7 · 9:30 AM');
  assert.equal(g.portal(tokenOf(g, 2)).program.sessions[0].time, '9:00 AM');
  tick(g, 'Publish final program');
  assert.equal(g.portal(tokenOf(g, 2)).program.sessions[0].time, '9:30 AM');
  assert.equal(g.portal(tokenOf(g, 2)).program.stage, 'final');

  // An emptied program leaves the portal too
  g.tab('Program').cells = g.tab('Program').cells.slice(0, 1);
  tick(g, 'Publish working program');
  assert.equal(g.portal(tokenOf(g, 2)).program, null);
});

test('recordings and photos go to the past workshop page, also from the archived Sheet', () => {
  const g = ready();
  seedWebsite(g);
  g.props.GITHUB_TOKEN = 'good-token';
  const rec = g.tab('Recordings');
  rec.set(2, 1, 'Opening keynote');
  rec.set(2, 2, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s');
  rec.set(3, 1, 'Panel 1');
  rec.set(3, 2, 'https://example.org/video');
  g.edit('Recordings', 4, 2, 'https://youtu.be/abcdefghijk');
  assert.equal(rec.get(2, 3), 'OK');
  assert.match(rec.get(3, 3), /not a YouTube video link/);
  assert.equal(rec.get(4, 3), 'OK');
  const year = g.root.folders().find((f) => f.name === 'ASTRA Workshop').folders().find((f) => f.name === 'ASTRA Workshop 2027');
  const picks = year.folders().find((f) => f.name === '05 Conference Photos').folders().find((f) => f.name === 'Website picks');
  const b = picks.createFile('b-crowd.heic', 'HEIC', 'image/heif');
  b.size = 6 * 1024 * 1024;
  const a = picks.createFile('a-stage.jpg', 'STAGE', 'image/jpeg');
  a.description = 'The opening keynote';
  picks.createFile('notes.pdf', 'PDF', 'application/pdf');

  assert.match(tick(g, 'Publish recordings and photos'), /^Published at .*: 2 recordings and 2 photos\. They show on the ASTRA 2027 past workshop page once this year is archived/);
  assert.equal(g.github.commits[0].message, 'Update the 2027 recordings and photos');
  assert.deepEqual(JSON.parse(g.github.text('src/data/archive/2027.json')), {
    year: 2027,
    recordings: [{ title: 'Opening keynote', youtube: 'dQw4w9WgXcQ' }, { title: '', youtube: 'abcdefghijk' }],
    photos: [{ file: 'photo-01.jpg', alt: 'The opening keynote' }, { file: 'photo-02.jpg', alt: 'Photo 2 from ASTRA 2027' }],
  });
  assert.equal(g.github.text('src/assets/photos/2027/photo-01.jpg'), 'STAGE');
  assert.equal(g.github.text('src/assets/photos/2027/photo-02.jpg'), 'PREVIEW-b-crowd.heic-1600');
  assert.match(tick(g, 'Publish recordings and photos'), /^Checked at .*\. The website already has these/);

  // Archive: the year moves on, and the old Sheet can still publish late recordings
  const oldStart = g.tab('Start here');
  const box = startRow(g, 'Archive this year');
  g.edit('Start here', box, 2, true);
  g.edit('Start here', box, 2, true);
  assert.match(oldStart.get(box, 4), /with 2 recordings and 2 photos\./);
  assert.equal(g.github.commits.length, 2, 'nothing new for the archive commit to add about media');
  rec.set(5, 1, 'Closing panel');
  rec.set(5, 2, 'https://www.youtube.com/embed/zzzzzzzzzzz');
  picks.files().find((file) => file.name === 'a-stage.jpg').setTrashed(true);
  const media = oldStart.cells.findIndex((line) => line[0] === 'Publish recordings and photos') + 1;
  const working = oldStart.cells.findIndex((line) => line[0] === 'Publish working program') + 1;
  oldStart.set(media, 2, true);
  oldStart.set(working, 2, true);
  g.call('runChecks');
  assert.match(oldStart.get(media, 4), /^Published at .*: 3 recordings and 1 photo\./);
  assert.equal(oldStart.get(media, 2), false);
  assert.equal(oldStart.get(working, 4), 'This Sheet is archived, so this box does nothing here. Use the ASTRA 2028 Sheet.');
  assert.equal(oldStart.get(working, 2), false);
  const after = JSON.parse(g.github.text('src/data/archive/2027.json'));
  assert.equal(after.recordings.length, 3);
  assert.deepEqual(after.photos, [{ file: 'photo-01.jpg', alt: 'Photo 1 from ASTRA 2027' }]);
  assert.equal(g.github.text('src/assets/photos/2027/photo-02.jpg'), null, 'removed photos leave the website');
  assert.equal(g.github.text('src/data/archive/2028.json'), null);
});

test('Ticket Tailor tickets fill the Tickets tab, tick Registered, and give the website its passes', () => {
  const g = ready();
  g.form(abstract());
  g.edit('Participants', 2, 'Accept', true);
  g.advance(11);
  g.call('runChecks');
  assert.match(g.people()[0].Missing, /Registration/);
  const tickets = g.tab('Tickets');
  const status = () => tickets.get(2, 10);

  // Without the key nothing is asked of Ticket Tailor
  assert.equal(g.ticketTailor.calls.length, 0);
  assert.match(status(), /^Not connected yet/);

  const at = (day) => Math.floor(Date.UTC(2027, 2, day, 15) / 1000);
  const ticket = (id, email, extra = {}) => ({
    object: 'issued_ticket', id, event_id: 'ev_9616508', created_at: at(2), status: 'valid', email, full_name: 'Someone', first_name: 'Some', last_name: 'One',
    description: 'Students and Faculty', listed_price: 0, listed_currency: { code: 'usd' }, order_id: 'or_' + id, ...extra,
  });
  g.ticketTailor.events.push(
    { object: 'event', id: 'ev_1', name: 'ASTRA Workshop 2026', start: { date: '2026-10-08', unix: 1791460800 }, url: 'https://www.tickettailor.com/events/astraworkshop/1', currency: 'usd', ticket_types: [] },
    {
      object: 'event', id: 'ev_9616508', name: 'ASTRA Workshop 2027', start: { date: '2027-10-07', unix: 1822995900 }, currency: 'usd',
      status: 'published', chk: '7050d3c9', url: 'https://www.tickettailor.com/events/astraworkshop/2572305',
      ticket_types: [
        { name: 'Industry', price: 15000, status: 'on_sale', sort_order: 3, description: 'For industry professionals.' },
        { name: 'Students and Faculty', price: 0, status: 'on_sale', sort_order: 1, description: 'For currently enrolled students and academic faculty.' },
        { name: 'Military and Government', price: 7500, status: 'on_sale', sort_order: 2, description: 'For government staff and military.' },
        { name: 'Organizer comp', price: 0, status: 'hidden', sort_order: 4, description: '' },
      ],
    },
  );
  g.ticketTailor.tickets.push(
    // Bought by someone else for Ada: the email asked for each ticket wins over the order's
    ticket('it_1', 'office@example.org', {
      full_name: 'Ada Lovelace', created_at: at(1),
      custom_questions: [{ question: "Attendee's email (speakers: the one from your abstract or invitation)", answer: ' ADA@example.org ' }],
    }),
    ticket('it_2', 'grace@example.org', { full_name: '=Grace', status: 'voided', description: 'Industry', listed_price: 15050 }),
    ticket('it_3', 'old@example.org', { event_id: 'ev_1' }),
  );
  for (let n = 0; n < 105; n += 1) g.ticketTailor.tickets.push(ticket('it_f' + n, 'f' + n + '@example.org', { created_at: at(3) + n }));
  g.props.TICKET_TAILOR_API_KEY = 'tt-key';
  g.advance(5);
  g.call('runChecks');

  // Every 2027 ticket, oldest first, over two pages; the 2026 event's ticket is left out
  const rows = g.people('Tickets').filter((row) => row.Email);
  assert.equal(rows.length, 107);
  assert.deepEqual([rows[0].Name, rows[0].Email, rows[0].Ticket, rows[0].Price, rows[0].Status, rows[0].Order, rows[0]['Ticket ID']],
    ['Ada Lovelace', 'ada@example.org', 'Students and Faculty', 'Free', 'Valid', 'or_it_1', 'it_1']);
  assert.equal(rows[0].Bought.getTime(), at(1) * 1000);
  assert.deepEqual([rows[1].Name, rows[1].Price, rows[1].Status], ['=Grace', '$150.50', 'Cancelled']);
  assert.ok(g.ticketTailor.calls.some((call) => /starting_after=/.test(call)), 'the second page is asked for');
  assert.ok(!rows.some((row) => row.Email === 'old@example.org'));
  assert.match(status(), /^Checked .*\. 106 valid tickets for ASTRA Workshop 2027\.$/);

  // Ada's ticket ticks Registered in the same run; a cancelled ticket counts for nothing
  let ada = g.people()[0];
  assert.equal(ada.Registered, true);
  assert.doesNotMatch(String(ada.Missing), /Registration/);
  g.edit('Participants', 3, 'Name', 'Grace Hopper');
  g.edit('Participants', 3, 'Email', 'grace@example.org');
  assert.equal(g.people()[1].Registered, false);

  // A refund that leaves fewer tickets clears the rows below
  g.ticketTailor.tickets.splice(3, 105);
  g.advance(5);
  g.call('runChecks');
  assert.equal(g.people('Tickets').filter((row) => row.Email).length, 2);
  assert.match(status(), /1 valid ticket for ASTRA Workshop 2027\.$/);

  // A key Ticket Tailor turns down is explained where the organizers look
  g.props.TICKET_TAILOR_API_KEY = 'wrong';
  g.advance(5);
  g.call('runChecks');
  assert.match(status(), /^Problem at .*: Ticket Tailor did not accept the key\./);
  assert.equal(g.people('Tickets').filter((row) => row.Email).length, 2, 'the rows stay as they were');
  g.props.TICKET_TAILOR_API_KEY = 'tt-key';

  // The website gets the passes on sale, in Ticket Tailor's order, and the event's checkout
  g.props.GITHUB_TOKEN = 'good-token';
  const web = g.tab('Website');
  web.set(settingRow(web, 'Registration status'), 2, 'Open');
  assert.match(tick(g, 'Publish event details'), /Registration: open\.$/);
  const details = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.deepEqual(details.registration.passes, [
    { name: 'Students and Faculty', who: 'Currently enrolled students and academic faculty', price: 'Free' },
    { name: 'Military and Government', who: 'Government staff and military', price: '$75' },
    { name: 'Industry', who: 'Industry professionals', price: '$150' },
  ]);
  assert.equal(details.registration.checkout_link, 'https://www.tickettailor.com/checkout/new-session/id/9616508/chk/7050d3c9/');
  assert.equal(details.registration.notice_detail, 'Choose your pass, then register through the checkout below.');

  // A draft event gives its passes but no checkout, and the organizers are told why
  g.ticketTailor.events[1].status = 'draft';
  assert.match(tick(g, 'Publish event details'), /Registration: open\. The Ticket Tailor event is not on sale yet/);
  const draft = JSON.parse(g.github.text('src/data/details/2027.json'));
  assert.equal(draft.registration.passes.length, 3);
  assert.equal(draft.registration.checkout_link, undefined);
  assert.equal(draft.registration.notice_detail, 'The checkout will appear on this page shortly.');

  // An event page pasted as the Checkout link shows a Register now button, not the checkout on the page
  web.set(settingRow(web, 'Checkout link'), 2, 'https://www.tickettailor.com/events/astraworkshop/2572305');
  tick(g, 'Publish event details');
  assert.equal(JSON.parse(g.github.text('src/data/details/2027.json')).registration.notice_detail, 'Choose your pass, then select Register now below.');
});

test('a Sheet from before Ticket Tailor gets the Tickets tab and the new price names', () => {
  const g = ready();
  const book = g.book();
  book.deleteSheet(g.tab('Tickets'));
  const web = g.tab('Website');
  web.set(settingRow(web, 'Students and Faculty price'), 1, 'Student price');
  web.set(settingRow(web, 'Military and Government price'), 1, 'Academic and Government price');
  web.set(settingRow(web, 'Student price'), 2, '$20');
  g.tab('Registrations').set(1, 1, 'Paste your registration export from row 3 down (any columns). Anyone whose email address appears on this tab counts as registered.');
  g.call('runChecks');
  assert.deepEqual(book.getSheets().map((s) => s.getName()), TABS);
  assert.equal(web.get(settingRow(web, 'Students and Faculty price'), 2), '$20', 'the price typed there stays');
  assert.equal(settingRow(web, 'Student price'), 0);
  assert.ok(settingRow(web, 'Military and Government price') > 0);
  assert.match(web.get(settingRow(web, 'Checkout link'), 3), /^Leave empty once Ticket Tailor is connected/);
  assert.match(g.tab('Registrations').get(1, 1), /^Tickets bought on the website/);
});
