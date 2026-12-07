// A small stand-in for the Google services Code.gs uses, so the whole flow can be
// run on a computer: Sheets, Drive, email, upload sessions, cache, locks and a clock.
import fs from 'node:fs';
import vm from 'node:vm';
import crypto from 'node:crypto';

const chainable = (target) => new Proxy(target, {
  get(obj, key) {
    if (key in obj) return obj[key];
    if (typeof key === 'symbol') return undefined;
    return () => chainable(obj); // formatting calls do nothing here
  },
});

export function makeGoogle(start = Date.UTC(2027, 2, 1, 15, 0, 0)) {
  const clock = { now: start };
  class FakeDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }
    static now() { return clock.now; }
  }

  let nextId = 1;
  const newId = (prefix) => prefix + String(nextId++).padStart(6, '0');
  const ids = {};

  // ---------------- Drive ----------------
  class Folder {
    constructor(name, parent) {
      this.id = newId('fo');
      this.name = name;
      this.parent = parent;
      this.trashed = false;
      ids[this.id] = this;
    }
    getId() { return this.id; }
    getName() { return this.name; }
    setName(name) { this.name = name; return this; }
    getUrl() { return 'https://drive.google.com/drive/folders/' + this.id; }
    isTrashed() { return this.trashed; }
    setTrashed(value) { this.trashed = value; return this; }
    moveTo(folder) { this.parent = folder; return this; }
    children() { return Object.values(ids).filter((item) => item.parent === this && !item.trashed); }
    folders() { return this.children().filter((item) => item instanceof Folder); }
    files() { return this.children().filter((item) => item instanceof File); }
    getFolders() { return iterator(this.folders()); }
    getFoldersByName(name) { return iterator(this.folders().filter((f) => f.name === name)); }
    getFiles() { return iterator(this.files()); }
    getFilesByName(name) { return iterator(this.files().filter((f) => f.name === name)); }
    createFolder(name) { return new Folder(name, this); }
    createFile(name, content, mime) { const f = new File(name, this, mime); f.content = content; return f; }
    path() { return this.parent ? this.parent.path() + '/' + this.name : this.name; }
  }
  class File {
    constructor(name, parent, mime, id) {
      this.id = id || newId('fi');
      this.name = name;
      this.parent = parent;
      this.mime = mime;
      this.trashed = false;
      this.content = '';
      ids[this.id] = this;
    }
    getId() { return this.id; }
    getName() { return this.name; }
    setName(name) { this.name = name; return this; }
    getUrl() { return 'https://drive.google.com/file/d/' + this.id + '/view'; }
    moveTo(folder) { this.parent = folder; return this; }
    setTrashed(value) { this.trashed = value; return this; }
    isTrashed() { return this.trashed; }
    getParents() { return iterator([this.parent]); }
    setContent(text) { this.content = text; return this; }
    getMimeType() { return this.mime; }
    getSize() { return this.size !== undefined ? this.size : Buffer.byteLength(this.content); }
    getDescription() { return this.description || ''; }
    getThumbnail() { return { getContentType: () => 'image/png', getBytes: () => [1, 2, 3] }; }
    getBlob() { return { getBytes: () => Array.from(Buffer.from(this.content)) }; }
  }
  const iterator = (list) => {
    let i = 0;
    return { hasNext: () => i < list.length, next: () => list[i++] };
  };
  const root = new Folder('My Drive', null);
  const DriveApp = {
    getRootFolder: () => root,
    getFolderById: (id) => { if (!(ids[id] instanceof Folder)) throw new Error('No folder ' + id); return ids[id]; },
    getFileById: (id) => { if (!(ids[id] instanceof File)) throw new Error('No file ' + id); return ids[id]; },
  };

  // ---------------- Sheets ----------------
  class Sheet {
    constructor(name, book) {
      this.name = name;
      this.book = book;
      this.id = nextId++;
      this.cells = []; // rows of values
      this.links = {};
      this.checkboxes = {};
      this.notes = {};
      return chainable(this);
    }
    getName() { return this.name; }
    setName(name) { this.name = name; return this; }
    getSheetId() { return this.id; }
    getParent() { return this.book; }
    getMaxRows() { return 1000; }
    getLastRow() {
      for (let r = this.cells.length; r >= 1; r--) {
        if ((this.cells[r - 1] || []).some((v) => v !== '' && v != null)) return r;
      }
      return 0;
    }
    getLastColumn() {
      let last = 0;
      this.cells.forEach((line) => line.forEach((v, c) => { if (v !== '' && v != null) last = Math.max(last, c + 1); }));
      return last;
    }
    get(r, c) { return (this.cells[r - 1] || [])[c - 1] ?? ''; }
    set(r, c, value) {
      while (this.cells.length < r) this.cells.push([]);
      const line = this.cells[r - 1];
      while (line.length < c) line.push('');
      if (typeof value === 'string' && value.startsWith("'")) value = value.slice(1);
      line[c - 1] = value;
    }
    getRange(r, c, nr = 1, nc = 1) { return chainable(new Range(this, r, c, nr, nc)); }
    getDataRange() { return this.getRange(1, 1, Math.max(this.getLastRow(), 1), Math.max(this.getLastColumn(), 1)); }
    appendRow(values) { const r = this.getLastRow() + 1; values.forEach((v, i) => this.set(r, i + 1, v)); return this; }
    insertRowsBefore(row, n) {
      this.cells.splice(row - 1, 0, ...Array.from({ length: n }, () => []));
      const shift = (map) => Object.fromEntries(Object.entries(map).map(([key, v]) => {
        const [r, c] = key.split(',').map(Number);
        return [(r >= row ? r + n : r) + ',' + c, v];
      }));
      this.checkboxes = shift(this.checkboxes);
      this.links = shift(this.links);
      this.notes = shift(this.notes);
      return this;
    }
    insertColumnsBefore(col, n) {
      this.cells.forEach((line) => { while (line.length < col - 1) line.push(''); line.splice(col - 1, 0, ...new Array(n).fill('')); });
      const shift = (map) => Object.fromEntries(Object.entries(map).map(([key, v]) => {
        const [r, c] = key.split(',').map(Number);
        return [r + ',' + (c >= col ? c + n : c), v];
      }));
      this.checkboxes = shift(this.checkboxes);
      this.links = shift(this.links);
      this.notes = shift(this.notes);
      return this;
    }
    insertColumnAfter(col) { return this.insertColumnsBefore(col + 1, 1); }
  }
  class Range {
    constructor(sheet, r, c, nr, nc) { Object.assign(this, { sheet, r, c, nr, nc }); }
    getRow() { return this.r; }
    getColumn() { return this.c; }
    getNumRows() { return this.nr; }
    getNumColumns() { return this.nc; }
    getSheet() { return this.sheet; }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const line = [];
        for (let j = 0; j < this.nc; j++) line.push(this.sheet.get(this.r + i, this.c + j));
        out.push(line);
      }
      return out;
    }
    getValue() { return this.sheet.get(this.r, this.c); }
    getDisplayValues() {
      return this.getValues().map((line) => line.map((v) => (v === '' || v === null || v === undefined ? '' : typeof v === 'boolean' ? String(v).toUpperCase() : String(v))));
    }
    setValues(values) {
      if (values.length !== this.nr || values.some((line) => line.length !== this.nc)) throw new Error('setValues size mismatch');
      values.forEach((line, i) => line.forEach((v, j) => this.sheet.set(this.r + i, this.c + j, v)));
      return chainable(this);
    }
    setValue(value) {
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) this.sheet.set(this.r + i, this.c + j, value);
      return chainable(this);
    }
    setRichTextValue(rich) {
      this.sheet.set(this.r, this.c, rich.text);
      this.sheet.links[this.r + ',' + this.c] = rich.url;
      return chainable(this);
    }
    insertCheckboxes() {
      for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) {
        this.sheet.checkboxes[(this.r + i) + ',' + (this.c + j)] = true;
        if (this.sheet.get(this.r + i, this.c + j) === '') this.sheet.set(this.r + i, this.c + j, false);
      }
      return chainable(this);
    }
    setNote(note) { this.sheet.notes[this.r + ',' + this.c] = note; return chainable(this); }
    clearContent() { return this.setValue(''); }
  }
  class Book {
    constructor(name) {
      this.name = name;
      this.sheets = [new Sheet('Sheet1', this)];
      this.file = new File(name, root, 'sheet');
      this.id = this.file.id;
      const self = chainable(this);
      books[this.id] = self;
      return self;
    }
    getId() { return this.id; }
    getUrl() { return 'https://docs.google.com/spreadsheets/d/' + this.id; }
    getSheets() { return this.sheets.slice(); }
    getSheetByName(name) { return this.sheets.find((s) => s.name === name) || null; }
    insertSheet(name, index) { const s = new Sheet(name, this); this.sheets.splice(index === undefined ? this.sheets.length : index, 0, s); return s; }
    deleteSheet(sheet) { this.sheets.splice(this.sheets.findIndex((s) => s.name === sheet.getName()), 1); }
    getNumSheets() { return this.sheets.length; }
    setSpreadsheetTimeZone() { return this; }
  }
  const books = {};
  const builder = (finish) => {
    const state = {};
    const proxy = new Proxy({}, {
      get(obj, key) {
        if (key === 'build') return () => finish(state);
        return (value) => { state[key] = value; return proxy; };
      },
    });
    return proxy;
  };
  const SpreadsheetApp = {
    create: (name) => new Book(name),
    openById: (id) => { if (!books[id]) throw new Error('No sheet ' + id); return books[id]; },
    flush: () => {},
    newRichTextValue: () => builder((s) => ({ text: s.setText, url: s.setLinkUrl })),
    newTextStyle: () => builder((s) => s),
    newDataValidation: () => builder((s) => s),
    newConditionalFormatRule: () => builder((s) => s),
    WrapStrategy: { CLIP: 'CLIP', WRAP: 'WRAP' },
  };

  // ---------------- Email, uploads, cache, locks ----------------
  const mail = [];
  const resend = { sent: [], fail: 0 }; // the email service
  const MailApp = {
    sendEmail: (message) => {
      if (MailApp.fail) throw new Error(MailApp.fail);
      mail.push(message);
    },
    getRemainingDailyQuota: () => 100,
    fail: '',
  };
  const sessions = {};
  const response = (code, headers, text, bytes) => ({
    getResponseCode: () => code,
    getAllHeaders: () => headers,
    getHeaders: () => headers,
    getContentText: () => text,
    getContent: () => Array.from(bytes || Buffer.from(text)),
  });
  // Drive's resized previews: the bytes say which file and size were asked for
  const previews = { calls: [] };
  const driveFetch = (url, options) => {
    if (options.headers.Authorization !== 'Bearer token-123') return response(401, {}, 'no auth');
    let m;
    if ((m = /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/(\w+)\?fields=thumbnailLink$/.exec(url))) {
      if (!ids[m[1]]) return response(404, {}, '{}');
      return response(200, {}, JSON.stringify({ thumbnailLink: 'https://lh3.example/drive-storage/' + m[1] + '=s220' }));
    }
    if ((m = /^https:\/\/lh3\.example\/drive-storage\/(\w+)=s(\d+)$/.exec(url))) {
      previews.calls.push(m[1] + '@' + m[2]);
      return response(200, {}, '', Buffer.from('PREVIEW-' + ids[m[1]].name + '-' + m[2]));
    }
    return response(404, {}, 'unknown');
  };
  // A small GitHub: one branch, its files, and the commits made through the API
  const gitSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + buf.length + '\0'), buf])).digest('hex');
  const github = { token: 'good-token', files: { 'README.md': Buffer.from('# ASTRA') }, commits: [], blobs: {}, trees: {}, head: 'c0', calls: [] };
  github.trees['t-c0'] = { ...github.files };
  const commitTrees = { c0: 't-c0' };
  // Puts a file in the repository as it is now, without a commit (the starting state)
  github.seed = (path, text) => {
    const buf = Buffer.from(text, 'utf8');
    github.trees[commitTrees[github.head]][path] = buf;
    github.files[path] = buf;
  };
  github.text = (path) => (github.files[path] ? github.files[path].toString('utf8') : null);
  const githubFetch = (url, options) => {
    if (options.headers.Authorization !== 'Bearer ' + github.token) return response(401, {}, '{"message":"Bad credentials"}');
    const path = url.replace(/^https:\/\/api\.github\.com\/repos\/tyler-barr4\/ASTRA\.github\.io/, '');
    const method = String(options.method || 'get').toLowerCase();
    const body = options.payload ? JSON.parse(options.payload) : null;
    github.calls.push(method + ' ' + path);
    const ok = (data) => response(200, {}, JSON.stringify(data));
    let m;
    if (method === 'get' && path === '/git/ref/heads/main') return ok({ object: { sha: github.head } });
    if (method === 'get' && (m = /^\/git\/commits\/(\w+)$/.exec(path))) return ok({ sha: m[1], tree: { sha: commitTrees[m[1]] } });
    if (method === 'get' && (m = /^\/git\/blobs\/(\w+)$/.exec(path))) {
      const all = Object.values(github.trees).flatMap((tree) => Object.values(tree)).concat(Object.values(github.blobs));
      const found = all.find((buf) => gitSha(buf) === m[1]);
      if (!found) return response(404, {}, '{"message":"Not Found"}');
      return ok({ sha: m[1], encoding: 'base64', content: found.toString('base64').replace(/(.{60})/g, '$1\n') });
    }
    if (method === 'get' && (m = /^\/git\/trees\/([\w-]+)\?recursive=1$/.exec(path))) {
      return ok({ tree: Object.entries(github.trees[m[1]]).map(([p, buf]) => ({ path: p, type: 'blob', sha: gitSha(buf) })) });
    }
    if (method === 'post' && path === '/git/blobs') {
      const buf = Buffer.from(body.content, 'base64');
      github.blobs[gitSha(buf)] = buf;
      return response(201, {}, JSON.stringify({ sha: gitSha(buf) }));
    }
    if (method === 'post' && path === '/git/trees') {
      const files = { ...github.trees[body.base_tree] };
      body.tree.forEach((entry) => { if (entry.sha === null) delete files[entry.path]; else files[entry.path] = github.blobs[entry.sha]; });
      const id = 't-' + nextId++;
      github.trees[id] = files;
      return response(201, {}, JSON.stringify({ sha: id }));
    }
    if (method === 'post' && path === '/git/commits') {
      const id = 'c' + nextId++;
      commitTrees[id] = body.tree;
      github.commits.push({ id, message: body.message, parents: body.parents, author: body.author, committer: body.committer });
      return response(201, {}, JSON.stringify({ sha: id }));
    }
    if (method === 'patch' && path === '/git/refs/heads/main') {
      github.head = body.sha;
      github.files = github.trees[commitTrees[body.sha]];
      return ok({ object: { sha: body.sha } });
    }
    return response(404, {}, '{"message":"Not Found"}');
  };
  // A small Ticket Tailor: events and issued tickets, newest first, 100 to a page
  const ticketTailor = { key: 'tt-key', events: [], tickets: [], calls: [], fail: 0 };
  const ticketTailorFetch = (url, options) => {
    const auth = String(options.headers.Authorization || '');
    const accepted = ['Basic ' + Buffer.from(ticketTailor.key).toString('base64'), 'Basic ' + Buffer.from(ticketTailor.key + ':').toString('base64')];
    ticketTailor.calls.push(url.replace('https://api.tickettailor.com', ''));
    if (accepted.indexOf(auth) === -1) return response(401, {}, '{"status":401,"message":"Unauthorized"}');
    if (ticketTailor.fail) return response(ticketTailor.fail, {}, '{"message":"busy"}');
    const u = new URL(url);
    const limit = Number(u.searchParams.get('limit') || 100);
    const after = u.searchParams.get('starting_after');
    let list;
    if (u.pathname === '/v1/events') list = ticketTailor.events.slice().reverse();
    else if (u.pathname === '/v1/issued_tickets') {
      list = ticketTailor.tickets.filter((t) => t.event_id === u.searchParams.get('event_id')).sort((a, b) => b.created_at - a.created_at);
    } else return response(404, {}, '{"message":"Not found"}');
    const from = after ? list.findIndex((item) => item.id === after) + 1 : 0;
    return response(200, {}, JSON.stringify({ data: list.slice(from, from + limit), links: { next: null, previous: null } }));
  };
  const UrlFetchApp = {
    fetch: (url, options) => {
      if (url.startsWith('https://api.github.com/')) return githubFetch(url, options);
      if (url.startsWith('https://api.tickettailor.com/')) return ticketTailorFetch(url, options);
      if (url === 'https://api.resend.com/emails') {
        if (resend.fail) return response(resend.fail, {}, '{"message":"nope"}');
        if (options.headers.Authorization !== 'Bearer good-mail-key') return response(401, {}, '{"message":"API key is invalid"}');
        resend.sent.push(JSON.parse(options.payload));
        return response(200, {}, '{"id":"m' + resend.sent.length + '"}');
      }
      if (url.startsWith('https://www.googleapis.com/drive/v3/files/') || url.startsWith('https://lh3.example/')) return driveFetch(url, options);
      if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable')) {
        if (!String(options.headers.Authorization).startsWith('Bearer ')) return response(401, {}, 'no auth');
        const meta = JSON.parse(options.payload);
        const id = 'session' + nextId++;
        sessions[id] = { meta, size: Number(options.headers['X-Upload-Content-Length']), parts: [], got: 0 };
        return response(200, { Location: 'https://upload.example/' + id }, '');
      }
      const id = url.split('/').pop();
      const session = sessions[id];
      if (!session || options.method !== 'put') return response(404, {}, 'unknown');
      if (options.followRedirects !== false) throw new Error('A 308 must not be followed');
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(options.headers['Content-Range']);
      if (!m || Number(m[1]) !== session.got || Number(m[3]) !== session.size) return response(400, {}, 'bad range');
      session.parts.push(Buffer.from(options.payload));
      session.got += options.payload.length;
      if (session.got < session.size) return response(308, {}, '');
      const parent = ids[session.meta.parents[0]];
      const file = new File(session.meta.name, parent, session.meta.mimeType);
      file.content = Buffer.concat(session.parts);
      return response(200, {}, JSON.stringify({ id: file.id }));
    },
  };
  const cache = {};
  const CacheService = {
    getScriptCache: () => ({
      get: (key) => (key in cache ? cache[key] : null),
      put: (key, value) => { cache[key] = value; },
      remove: (key) => { delete cache[key]; },
    }),
  };
  const props = {};
  const PropertiesService = {
    getScriptProperties: () => ({
      getProperty: (key) => (key in props ? props[key] : null),
      setProperty: (key, value) => { props[key] = String(value); },
      setProperties: (values) => { Object.entries(values).forEach(([k, v]) => { props[k] = String(v); }); },
      deleteProperty: (key) => { delete props[key]; },
    }),
  };
  let held = false;
  const LockService = {
    getScriptLock: () => ({
      waitLock: () => { if (held) throw new Error('Lock taken twice (nested lock)'); held = true; },
      tryLock: () => { if (held) return false; held = true; return true; },
      releaseLock: () => { held = false; },
    }),
  };
  const triggers = [];
  const triggerBuilder = (handler) => {
    const t = { handler };
    const b = {
      timeBased: () => b, everyMinutes: (n) => { t.every = n; return b; },
      forSpreadsheet: (id) => { t.sheet = typeof id === 'string' ? id : id.getId(); return b; }, onEdit: () => { t.onEdit = true; return b; },
      create: () => { const made = { ...t, getHandlerFunction: () => handler, getTriggerSourceId: () => t.sheet }; triggers.push(made); return made; },
    };
    return b;
  };
  const ScriptApp = {
    getOAuthToken: () => 'token-123',
    getProjectTriggers: () => triggers.slice(),
    deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t), 1); },
    newTrigger: triggerBuilder,
  };
  const pad = (n) => String(n).padStart(2, '0');
  const signed = (buf) => Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
  const Utilities = {
    getUuid: () => crypto.randomUUID(),
    newBlob: (bytes) => ({
      setDataFromString(text) { return { getBytes: () => signed(Buffer.from(text, 'utf8')) }; },
      getDataAsString: () => Buffer.from((bytes || []).map((b) => b & 255)).toString('utf8'),
    }),
    DigestAlgorithm: { SHA_1: 'sha1' },
    computeDigest: (algorithm, bytes) => signed(crypto.createHash(algorithm).update(Buffer.from(bytes.map((b) => b & 255))).digest()),
    base64Decode: (text) => Array.from(Buffer.from(text, 'base64')),
    base64Encode: (bytes) => Buffer.from(bytes).toString('base64'),
    formatDate: (date, tz, pattern) => {
      const d = new Date(date.getTime() - 5 * 3600 * 1000); // New York in winter
      const h = d.getUTCHours() % 12 || 12;
      const time = h + ':' + pad(d.getUTCMinutes()) + ' ' + (d.getUTCHours() < 12 ? 'AM' : 'PM');
      return pattern === 'h:mm a' ? time : 'Mar ' + d.getUTCDate() + ', ' + time;
    },
  };
  const ContentService = {
    createTextOutput: (text) => ({ text, setMimeType() { return this; }, getContent() { return text; } }),
    MimeType: { JSON: 'json' },
  };

  const context = vm.createContext({
    Date: FakeDate, console, JSON, Math, Object, Array, String, Number, RegExp, Error, Buffer,
    DriveApp, SpreadsheetApp, MailApp, UrlFetchApp, CacheService, PropertiesService, LockService,
    ScriptApp, Utilities, ContentService,
    Session: { getScriptTimeZone: () => 'America/New_York' },
    MimeType: { PLAIN_TEXT: 'text/plain' },
  });
  const code = fs.readFileSync(new URL('../Code.gs', import.meta.url), 'utf8');
  vm.runInContext(code, context, { filename: 'Code.gs' });

  const run = (expression) => vm.runInContext(expression, context);
  const book = () => books[props.SHEET_ID];
  const tab = (name) => book().getSheetByName(name);
  // A tab's column names: the first line of each header (the gray example is on the second)
  const heads = (sheet) => (sheet.cells[0] || []).map((value) => String(value ?? '').split('\n')[0]);

  return {
    clock, mail, resend, props, triggers, root, ids, cache, run, book, tab, DriveApp, MailApp, github, previews, ticketTailor,
    Folder, File,
    call: (name, ...args) => context[name](...args),
    advance: (minutes) => { clock.now += minutes * 60000; },
    get: (expression) => run(expression),
    heads,
    // The Participants tab (or another tab) as objects keyed by header
    people(name = 'Participants') {
      const sheet = tab(name);
      const values = sheet.getDataRange().getValues();
      const headers = heads(sheet);
      return values.slice(1).map((line, i) => {
        const row = { _row: i + 2 };
        headers.forEach((h, j) => { row[h] = line[j]; });
        return row;
      });
    },
    cellOf(rowNumber, header) {
      const sheet = tab('Participants');
      const col = heads(sheet).indexOf(header) + 1;
      return { sheet, col, row: rowNumber, link: sheet.links[rowNumber + ',' + col], checkbox: !!sheet.checkboxes[rowNumber + ',' + col] };
    },
    // An edit of the Sheet by an organizer, followed by the edit trigger
    edit(sheetName, rowNumber, header, value) {
      const sheet = tab(sheetName);
      const col = typeof header === 'number' ? header : heads(sheet).indexOf(header) + 1;
      if (col < 1) throw new Error('No column ' + header);
      sheet.set(rowNumber, col, value);
      context.onSheetEdit({ range: sheet.getRange(rowNumber, col), source: book(), value: String(value) });
    },
    post(body) {
      const out = context.doPost({ parameter: {}, postData: { contents: JSON.stringify(body) } });
      return JSON.parse(out.getContent());
    },
    // A website form. A list value is a group of checkboxes (the name is sent once per box).
    form(params) {
      const entries = Object.entries(params);
      const parameter = Object.fromEntries(entries.map(([key, value]) => [key, Array.isArray(value) ? value[0] : value]));
      const parameters = Object.fromEntries(entries.map(([key, value]) => [key, [].concat(value)]));
      const out = context.doPost({ parameter, parameters, postData: { contents: '' } });
      return JSON.parse(out.getContent());
    },
    portal(token) {
      return JSON.parse(context.doGet({ parameter: { action: 'portal', t: token } }).getContent());
    },
  };
}
