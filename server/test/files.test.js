// Nextcloud file routes, against a fake WebDAV/OCS server. No database needed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { createNextcloud, normaliseBaseUrl } from '../src/nextcloud.js';
import { fileRoutes } from '../src/routes/files.js';
import { errorHandler } from '../src/http.js';

const USER = 'svc';
const AUTH = `Basic ${Buffer.from(`${USER}:secret`).toString('base64')}`;

let fake, fakeBase, api, apiBase;
let folders, files, uploads, log, role;

const readBody = (req) =>
  new Promise((resolve) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => resolve(Buffer.concat(parts)));
  });

before(async () => {
  fake = http.createServer(async (req, res) => {
    const body = await readBody(req);
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    log.push(`${req.method} ${path}`);
    if (req.method !== 'GET' && req.headers.authorization !== AUTH) return res.writeHead(401).end();

    const files_ = `/remote.php/dav/files/${USER}/`;
    const uploads_ = `/remote.php/dav/uploads/${USER}/`;

    if (req.method === 'MKCOL' && path.startsWith(files_)) {
      const key = path.slice(files_.length);
      if (folders.has(key)) return res.writeHead(405).end();
      folders.add(key);
      return res.writeHead(201).end();
    }
    if (req.method === 'PUT' && path.startsWith(files_)) {
      const key = path.slice(files_.length);
      if (!folders.has(key.split('/').slice(0, -1).join('/'))) return res.writeHead(409).end();
      files.set(key, body);
      return res.writeHead(201).end();
    }
    if (req.method === 'MKCOL' && path.startsWith(uploads_)) {
      uploads.set(path.slice(uploads_.length), { parts: new Map(), dest: req.headers.destination });
      return res.writeHead(201).end();
    }
    if (req.method === 'PUT' && path.startsWith(uploads_)) {
      const [id, part] = path.slice(uploads_.length).split('/');
      uploads.get(id).parts.set(part, body);
      return res.writeHead(201).end();
    }
    if (req.method === 'MOVE' && path.startsWith(uploads_)) {
      const id = path.slice(uploads_.length).split('/')[0];
      const up = uploads.get(id);
      const dest = decodeURIComponent(new URL(up.dest).pathname).slice(files_.length);
      files.set(dest, Buffer.concat([...up.parts.keys()].sort().map((k) => up.parts.get(k))));
      return res.writeHead(201).end();
    }
    if (req.method === 'POST' && path === '/ocs/v2.php/apps/files_sharing/api/v1/shares') {
      const form = new URLSearchParams(body.toString());
      assert.equal(form.get('shareType'), '3');
      assert.equal(form.get('permissions'), '1');
      const token = `tok${files.size}${form.get('path').length}`;
      files.set(`share:${token}`, form.get('path'));
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ ocs: { data: { url: `${fakeBase}/s/${token}` } } }));
    }
    const dl = /^\/s\/(\w+)\/download$/.exec(path);
    if (req.method === 'GET' && dl) {
      const shared = files.get(`share:${dl[1]}`);
      if (!shared) return res.writeHead(404).end();
      const content = files.get(shared.replace(/^\//, ''));
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="r.pdf"' });
      return res.end(content);
    }
    res.writeHead(404).end();
  });
  await new Promise((r) => fake.listen(0, r));
  fakeBase = `http://127.0.0.1:${fake.address().port}`;

  const nextcloud = createNextcloud({ url: `${fakeBase}/remote.php/dav/files/${USER}/`, user: USER, password: 'secret', root: 'DesignFlow' });
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    req.user = { role };
    next();
  });
  app.use(fileRoutes({ nextcloud }));
  app.use(errorHandler);
  api = http.createServer(app);
  await new Promise((r) => api.listen(0, r));
  apiBase = `http://127.0.0.1:${api.address().port}`;
});

after(async () => {
  await new Promise((r) => fake.close(r));
  await new Promise((r) => api.close(r));
});

const reset = () => {
  folders = new Set();
  files = new Map();
  uploads = new Map();
  log = [];
  role = 'Design Team';
};

const FOLDER = ['P4010B', 'Foundation 1st Submission', 'Stage1_SubReport'];
const put = (name, body, folder = FOLDER) =>
  fetch(`${apiBase}/files/upload?folder=${encodeURIComponent(JSON.stringify(folder))}&name=${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
  });

test('base URL is accepted as a site address or a pasted WebDAV address', () => {
  assert.equal(normaliseBaseUrl('https://nc.example.com/'), 'https://nc.example.com');
  assert.equal(normaliseBaseUrl('https://nc.example.com/remote.php/dav/files/svc/'), 'https://nc.example.com');
});

test('a small upload creates every folder level, stores the file and returns a share link', async () => {
  reset();
  const res = await put('P4010B_Foundation_1stSub_S1_RPT_D1_20261112-101500.pdf', Buffer.from('hello'));
  assert.equal(res.status, 200);
  const { fileUrl } = await res.json();
  assert.match(fileUrl, /\/s\/\w+$/);
  const mkcols = log.filter((l) => l.startsWith('MKCOL')).map((l) => l.slice(6));
  assert.deepEqual(mkcols, [
    `/remote.php/dav/files/${USER}/DesignFlow`,
    `/remote.php/dav/files/${USER}/DesignFlow/P4010B`,
    `/remote.php/dav/files/${USER}/DesignFlow/P4010B/Foundation 1st Submission`,
    `/remote.php/dav/files/${USER}/DesignFlow/P4010B/Foundation 1st Submission/Stage1_SubReport`,
  ]);
  assert.equal(
    files.get('DesignFlow/P4010B/Foundation 1st Submission/Stage1_SubReport/P4010B_Foundation_1stSub_S1_RPT_D1_20261112-101500.pdf').toString(),
    'hello'
  );
});

test('a second upload into existing folders succeeds (405 from MKCOL is fine)', async () => {
  reset();
  assert.equal((await put('a.pdf', Buffer.from('1'))).status, 200);
  assert.equal((await put('b.pdf', Buffer.from('2'))).status, 200);
  assert.equal(files.get('DesignFlow/P4010B/Foundation 1st Submission/Stage1_SubReport/b.pdf').toString(), '2');
});

test('a zero-byte file uploads', async () => {
  reset();
  assert.equal((await put('empty.txt', Buffer.alloc(0))).status, 200);
  assert.equal(files.get('DesignFlow/P4010B/Foundation 1st Submission/Stage1_SubReport/empty.txt').length, 0);
});

test('a chunked upload is stitched in order and shared', async () => {
  reset();
  const json = { 'Content-Type': 'application/json' };
  const start = await fetch(`${apiBase}/files/chunked`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ folderPath: FOLDER, fileName: 'big.pdf', size: 9 }),
  });
  const { uploadId } = await start.json();
  for (const [n, part] of [[1, 'AAA'], [2, 'BBB'], [3, 'CCC']]) {
    const r = await fetch(`${apiBase}/files/chunked/${uploadId}/${n}`, { method: 'PUT', body: Buffer.from(part) });
    assert.equal(r.status, 200);
  }
  const done = await fetch(`${apiBase}/files/chunked/${uploadId}/finish`, {
    method: 'POST',
    headers: json,
    body: JSON.stringify({ folderPath: FOLDER, fileName: 'big.pdf', size: 9 }),
  });
  assert.equal(done.status, 200);
  assert.match((await done.json()).fileUrl, /\/s\/\w+$/);
  assert.equal(files.get('DesignFlow/P4010B/Foundation 1st Submission/Stage1_SubReport/big.pdf').toString(), 'AAABBBCCC');
});

test('a stored share link downloads the file back', async () => {
  reset();
  const { fileUrl } = await (await put('r.pdf', Buffer.from('pdf-bytes'))).json();
  const res = await fetch(`${apiBase}/files/download?ref=${encodeURIComponent(fileUrl)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/pdf');
  assert.match(res.headers.get('content-disposition'), /r\.pdf/);
  assert.equal(await res.text(), 'pdf-bytes');
});

test('download refuses links that are not on this Nextcloud', async () => {
  reset();
  for (const ref of ['https://evil.example.com/s/abc', 'https://drive.google.com/file/d/xyz/view', 'not a url', `${fakeBase}/etc/passwd`]) {
    const res = await fetch(`${apiBase}/files/download?ref=${encodeURIComponent(ref)}`);
    assert.equal(res.status, 400, ref);
  }
});

test('folder and file names cannot climb out of their folder', async () => {
  reset();
  assert.equal((await put('x.pdf', Buffer.from('x'), ['P1', '..', 'etc'])).status, 400);
  assert.equal((await put('../x.pdf', Buffer.from('x'))).status, 400);
  assert.equal((await put('a/b.pdf', Buffer.from('x'))).status, 400);
  assert.equal(log.length, 0, 'nothing reached Nextcloud');
});

test('Management is read-only for uploads but can still download', async () => {
  reset();
  const { fileUrl } = await (await put('r.pdf', Buffer.from('z'))).json();
  role = 'Management';
  assert.equal((await put('y.pdf', Buffer.from('y'))).status, 403);
  assert.equal((await fetch(`${apiBase}/files/download?ref=${encodeURIComponent(fileUrl)}`)).status, 200);
});

test('a Nextcloud refusal reaches the user as a 502, not a crash', async () => {
  reset();
  // A folder name the fake server treats as a conflict: pre-create a file where a folder should go.
  const bad = createNextcloud({ url: fakeBase, user: USER, password: 'wrong', root: 'DesignFlow' });
  await assert.rejects(() => bad.putFile(['P1'], 'a.pdf', Buffer.from('a')), (e) => e.status === 502);
});
