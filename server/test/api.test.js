import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createNextcloud, checkSegments } from '../src/nextcloud.js';
import { loadConfig } from '../src/config.js';

// ---------------------------------------------------------------------------
// End-to-end over real HTTP: browser-side requests → this API → a fake
// Nextcloud WebDAV server. Only MySQL is replaced (by an in-memory store), so
// these run anywhere without a database.
// ---------------------------------------------------------------------------

const USER = 'tester';
const PASS = 'not-a-real-password';

/** Minimal WebDAV: MKCOL, PUT (honours If-None-Match), GET, PROPFIND, Basic auth. */
function fakeNextcloud() {
  const files = new Map();
  const folders = new Set();
  const calls = [];
  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${decodeURIComponent(req.url)}`);
    const expected = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`;
    if (req.headers.authorization !== expected) return res.writeHead(401).end();
    const prefix = `/remote.php/dav/files/${USER}/`;
    if (!req.url.startsWith(prefix)) return res.writeHead(404).end();
    const p = decodeURIComponent(req.url.slice(prefix.length)).replace(/\/$/, '');
    if (req.method === 'MKCOL') {
      if (folders.has(p)) return res.writeHead(405).end();
      folders.add(p);
      return res.writeHead(201).end();
    }
    if (req.method === 'PROPFIND') return res.writeHead(folders.has(p) ? 207 : 404).end();
    if (req.method === 'PUT') {
      if (files.has(p) && req.headers['if-none-match'] === '*') return res.writeHead(412).end();
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        files.set(p, { body: Buffer.concat(chunks), type: req.headers['content-type'] });
        res.writeHead(201).end();
      });
      return undefined;
    }
    if (req.method === 'GET') {
      const f = files.get(p);
      if (!f) return res.writeHead(404).end();
      return res.writeHead(200, { 'Content-Type': f.type, 'Content-Length': f.body.length }).end(f.body);
    }
    return res.writeHead(405).end();
  });
  return { server, files, folders, calls };
}

function memoryStore() {
  const docs = new Map();
  return {
    docs,
    ping: async () => true,
    get: async (k) => (docs.has(k) ? structuredClone(docs.get(k)) : null),
    getMany: async (keys) => Object.fromEntries(keys.filter((k) => docs.has(k)).map((k) => [k, docs.get(k)])),
    put: async (k, v) => void docs.set(k, structuredClone(v)),
  };
}

const listen = (server) =>
  new Promise((r) => server.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${server.address().port}`)));

let nc;
let api;
let ncUrl;
let apiUrl;
let store;

before(async () => {
  nc = fakeNextcloud();
  ncUrl = await listen(nc.server);
  store = memoryStore();
  const app = createApp({
    stateStore: store,
    dms: createNextcloud({ url: ncUrl, user: USER, password: PASS, root: 'UAT_Test' }),
    version: 'test',
  });
  api = http.createServer(app);
  apiUrl = `${await listen(api)}/designapi`;
});

after(() => {
  api.close();
  nc.server.close();
});

test('health reports API, database and Nextcloud', async () => {
  const body = await (await fetch(`${apiUrl}/health`)).json();
  assert.equal(body.status, 'ok');
  assert.equal(body.db, true);
  // A brand-new account has no root folder yet; that is reported, not an error.
  assert.equal(body.dms, 'root folder not created yet');
});

test('state documents round-trip, and a missing key reads as not_found', async () => {
  const key = 'P3912/Foundation/1st-Submission';
  const missing = await (await fetch(`${apiUrl}/state?key=${encodeURIComponent(key)}`)).json();
  assert.equal(missing.status, 'not_found');

  const stateData = { records: [{ id: 'r1', type: 'version' }], deadline: '2026-12-31' };
  const put = await fetch(`${apiUrl}/state`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key, stateData, author: 'Tester' }),
  });
  assert.equal((await put.json()).status, 'success');

  const got = await (await fetch(`${apiUrl}/state?key=${encodeURIComponent(key)}`)).json();
  assert.deepEqual(got, { status: 'success', stateData });

  const many = await (
    await fetch(`${apiUrl}/states`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: [key, 'nope'] }),
    })
  ).json();
  assert.deepEqual(Object.keys(many.states), [key]);
});

test('a file streams into Nextcloud under the root, folders created, and back out', async () => {
  const folder = ['P3912', 'Foundation_1st Submission', 'Stage1_Draft_Report'];
  const name = 'P3912_Foundation_S1_RPT_D1_20261215-101500.pdf';
  const bytes = Buffer.from('%PDF-1.4 fake 建業');

  const up = await fetch(
    `${apiUrl}/files?folder=${encodeURIComponent(JSON.stringify(folder))}&name=${encodeURIComponent(name)}`,
    { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: bytes }
  );
  assert.equal(up.status, 201);
  const { fileUrl } = await up.json();
  assert.ok(fileUrl.startsWith('/designapi/files?path='));

  assert.ok(nc.folders.has('UAT_Test/P3912/Foundation_1st Submission/Stage1_Draft_Report'));
  assert.deepEqual(nc.files.get(`UAT_Test/${folder.join('/')}/${name}`).body, bytes);

  const down = await fetch(`${apiUrl.replace('/designapi', '')}${fileUrl}`);
  assert.equal(down.status, 200);
  assert.equal(down.headers.get('content-type'), 'application/pdf');
  assert.match(down.headers.get('content-disposition'), /^inline;/);
  assert.deepEqual(Buffer.from(await down.arrayBuffer()), bytes);
});

test('an upload never overwrites an existing file', async () => {
  const q = `folder=${encodeURIComponent('["P1"]')}&name=a.txt`;
  assert.equal((await fetch(`${apiUrl}/files?${q}`, { method: 'PUT', body: 'one' })).status, 201);
  const again = await fetch(`${apiUrl}/files?${q}`, { method: 'PUT', body: 'two' });
  assert.equal(again.status, 409);
  assert.equal(nc.files.get('UAT_Test/P1/a.txt').body.toString(), 'one');
});

test('paths cannot climb out of the root folder', async () => {
  for (const bad of [['..'], ['a/b'], ['a\\b'], [''], []]) {
    assert.throws(() => checkSegments(bad));
  }
  const res = await fetch(`${apiUrl}/files?path=${encodeURIComponent('["..","secret.txt"]')}`);
  assert.equal(res.status, 400);
  assert.ok(!nc.calls.some((c) => c.includes('secret')));
});

test('a wrong Nextcloud login is reported without leaking it', async () => {
  const app = createApp({
    stateStore: memoryStore(),
    dms: createNextcloud({ url: ncUrl, user: USER, password: 'wrong', root: 'X' }),
  });
  const srv = http.createServer(app);
  const url = await listen(srv);
  const res = await fetch(`${url}/designapi/files?folder=${encodeURIComponent('["P1"]')}&name=b.txt`, {
    method: 'PUT',
    body: 'x',
  });
  const body = await res.json();
  srv.close();
  assert.equal(res.status, 502);
  assert.doesNotMatch(JSON.stringify(body), /wrong|tester/);
});

test('config refuses to start with a missing value and names only the keys', () => {
  assert.throws(() => loadConfig({ PORT: '8787', DB_PASSWORD: 'hunter2' }), (e) => {
    assert.match(e.message, /DB_HOST/);
    assert.doesNotMatch(e.message, /hunter2/);
    return true;
  });
});
