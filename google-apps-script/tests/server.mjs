// A pretend web app for trying the speaker portal on a computer.
// It runs Code.gs against the stand-in Google services and answers like the real one.
//   node google-apps-script/tests/server.mjs [port]
// Then build the site with this address as the forms endpoint (http://127.0.0.1:<port>/exec).
// It prints a portal code for a talk, a poster, a panelist and a keynote, and for two
// people who were invited and have not answered yet ("Invited Keynote", "Invited Panelist").
// The Sponsor options tab has sample levels and add-ons: /details gives the event details file
// "Publish event details" would make (save it as src/data/details/2027.json to build with them,
// and never commit it), and /sponsors the Sponsors tab.
import http from 'node:http';
import { makeGoogle } from './google.mjs';

const port = Number(process.argv[2] || 8790);
const g = makeGoogle();
g.call('setUp');

const people = [
  { format: 'Talk', name: 'Ada Lovelace', email: 'ada@example.org', title: 'Autonomous rovers for lunar regolith mapping' },
  { format: 'Poster', name: 'Mae Jemison', email: 'mae@example.org', title: 'Microbial growth in simulated microgravity' },
];
people.forEach((p) => g.form({ form: 'Abstracts', website: '', affiliation: 'Test Lab', career_stage: 'Faculty', topic: 'Robotics', abstract: 'Test.', coauthors: '', ...p }));
// Invited people typed in by an organizer
g.edit('Participants', 4, 'Name', 'Grace Hopper');
g.edit('Participants', 4, 'Email', 'grace@example.org');
g.edit('Participants', 4, 'Role', 'Panelist');
g.edit('Participants', 5, 'Name', 'Katherine Johnson');
g.edit('Participants', 5, 'Email', 'katherine@example.org');
g.edit('Participants', 5, 'Role', 'Keynote');
[2, 3, 4, 5].forEach((row) => g.edit('Participants', row, 'Accept', true));
// Invited, waiting for their answer
g.edit('Participants', 6, 'Name', 'Sally Ride');
g.edit('Participants', 6, 'Email', 'sally@example.org');
g.edit('Participants', 6, 'Role', 'Keynote');
g.edit('Participants', 6, 'Invitation note', 'We would be honored if you opened the second day with a keynote on human spaceflight.');
g.edit('Participants', 7, 'Name', 'Mary Jackson');
g.edit('Participants', 7, 'Email', 'mary@example.org');
g.edit('Participants', 7, 'Role', 'Panelist');
[6, 7].forEach((row) => g.edit('Participants', row, 'Invite', true));
g.advance(11);
g.call('runChecks');

// Sample sponsorship levels and add-ons
const options = g.tab('Sponsor options');
[
  ['Level', 'Gold Sponsor', '$2,500', 'Logo on the website, the program and the welcome slide\nAn exhibit table\nTwo registrations'],
  ['Level', 'Silver Sponsor', '$1,000', 'Logo on the website and the program, and one registration'],
  ['Level', 'Supporter', '$500', 'Name on the website and the program'],
  ['Add-on', 'Coffee break', '$750', 'Your name and logo at a coffee break'],
  ['Add-on', 'Student travel award', 'Ask us', 'Help a student attend, with your name on the award'],
].forEach((line, i) => line.forEach((value, j) => options.set(i + 2, j + 1, value)));

const tokens = {};
g.people().forEach((row) => { tokens[(row.Status === 'Invited' ? 'Invited ' : '') + row.Role] = row.Token; });

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const reply = (code, body, type = 'application/json') => {
    res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  if (url.pathname === '/tokens') return reply(200, tokens);
  if (url.pathname === '/people') return reply(200, g.people());
  if (url.pathname === '/register') {
    const sheet = g.tab('Registrations');
    sheet.set(sheet.getLastRow() + 3, 1, url.searchParams.get('email'));
    g.call('runChecks');
    return reply(200, { ok: true });
  }
  if (url.pathname === '/details') return reply(200, g.get('websiteDetails_(context_())'));
  if (url.pathname === '/sponsors') return reply(200, g.people('Sponsors'));
  if (url.pathname === '/mail') return reply(200, g.mail.map((m) => ({ to: m.to, subject: m.subject })));
  if (url.pathname === '/publish-program') {
    // Puts the talk and the panelist on the Program tab (the keynote moderates the panel)
    // and ticks "Publish working program" or, with ?stage=final, "Publish final program"
    const program = g.tab('Program');
    const put = (row, values) => Object.entries(values).forEach(([header, value]) => program.set(row, g.heads(program).indexOf(header) + 1, value));
    put(2, { Day: 'Thursday, October 7', Time: '9:00 AM', Kind: 'Talk', Speakers: 'Ada Lovelace', Room: 'Ballroom A' });
    put(3, { Day: 'Thursday, October 7', Time: '10:30 AM', Kind: 'Panel', Title: 'Panel 1: Robots in orbit', Speakers: 'Grace Hopper', Moderator: 'Katherine Johnson' });
    g.props.GITHUB_TOKEN = 'good-token';
    const label = url.searchParams.get('stage') === 'final' ? 'Publish final program' : 'Publish working program';
    const start = g.tab('Start here');
    const row = start.cells.findIndex((line) => line[0] === label) + 1;
    g.edit('Start here', row, 2, true);
    return reply(200, { ok: true, result: start.get(row, 4) });
  }
  if (url.pathname !== '/exec') return reply(404, { ok: false });
  if (req.method === 'OPTIONS') return reply(405, 'Google does not answer preflight requests', 'text/plain');
  if (req.method === 'GET') {
    const out = g.call('doGet', { parameter: Object.fromEntries(url.searchParams) });
    return reply(200, out.getContent());
  }
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (part) => { body += part; });
  req.on('end', () => {
    // Like Google: only simple requests (plain text or form data) get through
    const type = String(req.headers['content-type'] || '');
    if (!/^(text\/plain|application\/x-www-form-urlencoded)/.test(type)) return reply(415, { ok: false, error: 'not a simple request: ' + type });
    // Like Google: parameter holds the first value of each name, parameters all of them
    const parameter = {};
    const parameters = {};
    if (type.startsWith('application/x-www-form-urlencoded')) {
      for (const [key, value] of new URLSearchParams(body)) {
        if (!(key in parameter)) parameter[key] = value;
        (parameters[key] = parameters[key] || []).push(value);
      }
    }
    const out = g.call('doPost', { parameter, parameters, postData: { contents: body } });
    return reply(200, out.getContent());
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log('Pretend web app on http://127.0.0.1:' + port + '/exec');
  console.log(JSON.stringify(tokens));
});
