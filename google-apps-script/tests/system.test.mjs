// Runs the submission system end to end against the stand-in services in google.mjs.
//   node --test google-apps-script/tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse } from 'yaml';
import { makeGoogle } from './google.mjs';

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
  assert.deepEqual(g.book().getSheets().map((s) => s.getName()), ['Start here', 'Participants', 'Program', 'Registrations', 'Emails', 'Settings']);
  assert.equal(g.tab('Program').cells[0].join('|'), 'Day|Day theme|Time|Kind|Title|Speakers|Moderator|Room|Check');
  const actions = g.tab('Start here').cells.filter((line) => line[1] === false).map((line) => line[0]);
  assert.deepEqual(actions, ['Check everything now', 'Send reminders now', 'Publish working program', 'Publish final program', 'Archive this year']);
  assert.equal(g.tab('Participants').cells[0][0], 'ID');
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
  assert.match(email.body, /• Register for the workshop: https:\/\/astraworkshop\.org\/2027\/registration\//);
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
  assert.deepEqual(view.registration, { required: true, done: false, url: 'https://astraworkshop.org/2027/registration/' });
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

test('contact and sponsorship messages get their own tabs', () => {
  const g = ready();
  g.form({ form: 'Contact', page: 'x', website: '', name: 'Sam', email: 'sam@example.org', topic: 'General question', message: 'Hello' });
  g.form({ form: 'Sponsorship', page: 'x', website: '', organization: 'Orbital Co', name: 'Lee', email: 'lee@example.org', message: 'Interested' });
  assert.deepEqual(g.tab('Contact').cells[0], ['Received', 'Name', 'Email', 'Topic', 'Message', 'Page']);
  assert.deepEqual(g.book().getSheets().map((s) => s.getName()).slice(-2), ['Contact', 'Sponsorship'], 'message tabs go after the others');
  assert.deepEqual(g.tab('Sponsorship').cells[0], ['Received', 'Organization', 'Name', 'Email', 'Message', 'Page']);
  assert.equal(g.tab('Contact').cells[1][5], 'x');
  assert.equal(g.tab('Contact').cells[1][4], 'Hello');
  assert.equal(g.tab('Sponsorship').cells[1][1], 'Orbital Co');
  assert.equal(g.mail.at(-1).subject, 'New sponsorship inquiry from Lee');
  assert.equal(g.mail.at(-1).replyTo, 'lee@example.org');
  assert.equal(g.form({ form: 'Other' }).ok, false);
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
  const put = (row, values) => Object.entries(values).forEach(([header, value]) => program.set(row, program.cells[0].indexOf(header) + 1, value));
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
  const check = (row) => g.tab('Program').get(row, 9);
  assert.equal(check(2), 'OK');
  assert.equal(check(3), 'Grace Hopper chose not to show a photo or bio; Pat Unknown is not an accepted participant, so is shown as typed');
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

test('the 2027 Sheet, made before these existed, gets the Program tab and the new boxes', () => {
  const g = ready();
  const book = g.book();
  book.sheets.splice(book.sheets.findIndex((s) => s.name === 'Program'), 1);
  const start = g.tab('Start here');
  // As it was first made: "Update website" was the last box, with a note below it
  const first = startRow(g, 'Publish working program');
  start.cells[first - 1] = ['Update website', false, 'old text', 'Published at Mar 1, 9:00 AM'];
  start.cells[first] = ['A note under the boxes', '', '', ''];
  start.cells[first + 1] = [];
  delete start.checkboxes[(first + 1) + ',2'];
  delete start.checkboxes[(first + 2) + ',2'];
  g.call('runChecks');
  assert.deepEqual(book.getSheets().map((s) => s.getName()).slice(0, 3), ['Start here', 'Participants', 'Program']);
  const labels = () => start.cells.map((line) => (line || [])[0]);
  assert.deepEqual(labels().slice(first - 3, first + 3), ['Check everything now', 'Send reminders now', 'Publish working program', 'Publish final program', 'Archive this year', 'A note under the boxes']);
  assert.equal(start.get(first, 4), 'Published at Mar 1, 9:00 AM', 'its last result stays');
  assert.match(start.get(first, 3), /working program/);
  assert.equal(start.checkboxes[(first + 1) + ',2'], true);
  assert.equal(start.checkboxes[(first + 2) + ',2'], true);
  g.call('runChecks');
  assert.equal(book.getSheets().filter((s) => s.getName() === 'Program').length, 1, 'added once');
  assert.equal(labels().filter((label) => label === 'Archive this year').length, 1, 'added once');
});

// The website files Archive this year reads, as they are in this repository
function seedWebsite(g, paths = ['src/data/editions/2027.yaml', 'src/data/site.yaml', 'src/data/templates/next-year.yaml']) {
  paths.forEach((path) => g.github.seed(path, fs.readFileSync(new URL('../../' + path, import.meta.url), 'utf8')));
}
const settingRow = (sheet, label) => sheet.cells.findIndex((line) => line[0] === label) + 1;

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
  assert.match(result, /^Done on .*\. ASTRA 2027 moves to Past Workshops on the website in about 2 minutes\. The ASTRA 2028 Sheet is in Drive > ASTRA Workshop > ASTRA Workshop 2028: https:\/\/docs\.google\.com\/spreadsheets\/d\//);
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
  assert.equal(g.book().getSheets().map((s) => s.getName()).join(','), 'Start here,Participants,Program,Registrations,Emails,Settings');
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
