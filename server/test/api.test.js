import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/app.js';
import { createNextcloud, checkSegments } from '../src/nextcloud.js';
import { loadConfig } from '../src/config.js';
import { createAccess } from '../src/access.js';

// ---------------------------------------------------------------------------
// End-to-end over real HTTP: browser-side requests → this API → a fake
// Nextcloud WebDAV server. Only MySQL is replaced (by an in-memory store), so
// these run anywhere without a database.
// ---------------------------------------------------------------------------

const USER = 'tester';
const PASS = 'not-a-real-password';
const SITE_PASSWORD = 'test site password';
const newAccess = (extra) => createAccess({ password: SITE_PASSWORD, cookiePath: '/designapi', ...extra });

// Every session signed with the same password is valid on every test app, so
// one cookie serves them all. `rawFetch` is a visitor without it.
const rawFetch = globalThis.fetch;
let cookie = '';
const fetch = (url, init = {}) => rawFetch(url, { ...init, headers: { ...init.headers, cookie } });
const signIn = (url, password = SITE_PASSWORD, headers = {}) =>
  rawFetch(`${url}/session`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ password }) });

/** Minimal WebDAV: MKCOL, PUT (honours If-None-Match), GET, PROPFIND, Basic auth. */
function fakeNextcloud() {
  const files = new Map();
  const folders = new Set();
  const calls = [];
  const shares = []; // { path, share_type, url, permissions, label }
  const comments = []; // { fileId, message }
  const server = http.createServer((req, res) => {
    calls.push(`${req.method} ${decodeURIComponent(req.url)}`);
    const expected = `Basic ${Buffer.from(`${USER}:${PASS}`).toString('base64')}`;
    if (req.headers.authorization !== expected) return res.writeHead(401).end();
    if (req.url.startsWith('/remote.php/dav/comments/files/')) {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        comments.push({ fileId: req.url.split('/').pop(), ...JSON.parse(Buffer.concat(chunks).toString()) });
        res.writeHead(201).end();
      });
      return undefined;
    }
    // OCS sharing API: list a file's shares, or make a public link.
    if (req.url.startsWith('/ocs/v2.php/apps/files_sharing/api/v1/shares')) {
      const ok = (data) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ocs: { meta: { statuscode: 200 }, data } }));
      const q = new URL(req.url, 'http://x').searchParams;
      if (req.method === 'GET') return ok(shares.filter((s) => s.path === q.get('path')));
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const form = new URLSearchParams(Buffer.concat(chunks).toString());
        const path = form.get('path');
        if (!files.has(path.slice(1))) {
          return res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ocs: { meta: { statuscode: 404, message: 'Wrong path' } } }));
        }
        const share = { path, share_type: Number(form.get('shareType')), permissions: Number(form.get('permissions')), label: form.get('label'), url: `https://cloud.test/index.php/s/tok${shares.length + 1}` };
        shares.push(share);
        return ok(share);
      });
      return undefined;
    }
    const prefix = `/remote.php/dav/files/${USER}/`;
    if (!req.url.startsWith(prefix)) return res.writeHead(404).end();
    const p = decodeURIComponent(req.url.slice(prefix.length)).replace(/\/$/, '');
    if (req.method === 'MKCOL') {
      if (folders.has(p)) return res.writeHead(405).end();
      folders.add(p);
      return res.writeHead(201).end();
    }
    if (req.method === 'PROPFIND') {
      if (files.has(p)) {
        const id = [...files.keys()].indexOf(p) + 1;
        return res.writeHead(207).end(`<d:multistatus><d:response><oc:fileid>${id}</oc:fileid></d:response></d:multistatus>`);
      }
      if (!folders.has(p)) return res.writeHead(404).end();
      const kids = [...folders, ...files.keys()].filter((k) => k.startsWith(`${p}/`) && !k.slice(p.length + 1).includes('/'));
      return res.writeHead(207).end(`<d:multistatus>${'<d:response></d:response>'.repeat(1 + kids.length)}</d:multistatus>`);
    }
    if (req.method === 'DELETE') {
      if (files.delete(p)) return res.writeHead(204).end();
      if (folders.has(p)) {
        for (const k of [...folders]) if (k === p || k.startsWith(`${p}/`)) folders.delete(k);
        return res.writeHead(204).end();
      }
      return res.writeHead(404).end();
    }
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
  return { server, files, folders, calls, shares, comments };
}

function memoryStore() {
  const docs = new Map();
  return {
    docs,
    ping: async () => true,
    get: async (k) => (docs.has(k) ? structuredClone(docs.get(k)) : null),
    getMany: async (keys) => Object.fromEntries(keys.filter((k) => docs.has(k)).map((k) => [k, docs.get(k)])),
    put: async (k, v) => void docs.set(k, structuredClone(v)),
    remove: async (k) => docs.delete(k),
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
    access: newAccess(),
    version: 'test',
  });
  api = http.createServer(app);
  apiUrl = `${await listen(api)}/designapi`;
  cookie = (await signIn(apiUrl)).headers.get('set-cookie').split(';')[0];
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
    access: newAccess(),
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

test('language model: health says not configured when absent', async () => {
  const body = await (await fetch(`${apiUrl}/health`)).json();
  assert.equal(body.llm, 'not configured');
});

test('language model ping: served model, missing model, refused key', async () => {
  const { createLlm } = await import('../src/llm.js');
  const answer = (status, data) => async () => new Response(JSON.stringify({ data }), { status });
  const cfg = { baseUrl: 'https://llm.test/v1/', model: 'qwen', apiKey: 'k' };
  assert.equal(await createLlm(cfg, answer(200, [{ id: 'qwen' }])).ping(), true);
  await assert.rejects(createLlm(cfg, answer(200, [{ id: 'other' }])).ping(), /model qwen not served/);
  await assert.rejects(createLlm(cfg, answer(401, [])).ping(), /API key refused/);
});

test('ai/generate: text and images go out as one chat message, thinking off', async () => {
  const { createLlm } = await import('../src/llm.js');
  let sent;
  const fake = async (_url, init) => {
    sent = JSON.parse(init.body);
    return new Response(JSON.stringify({ choices: [{ message: { content: '<think>x</think> Revised layout' } }] }), { status: 200 });
  };
  const llm = createLlm({ baseUrl: 'https://llm.test/v1', model: 'qwen', apiKey: 'k' }, fake);
  const app = createApp({ stateStore: memoryStore(), dms: { ping: async () => true }, access: newAccess(), llm, version: 't' });
  const srv = http.createServer(app);
  const url = `${await listen(srv)}/designapi`;
  try {
    const r = await (await fetch(`${url}/ai/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: 'Read it', images: ['/9j/AAAA'], maxTokens: 99999 }),
    })).json();
    assert.equal(r.status, 'success');
    assert.equal(r.text, 'Revised layout');
    assert.equal(sent.chat_template_kwargs.enable_thinking, false);
    assert.equal(sent.max_tokens, 2048);
    assert.equal(sent.messages[0].content[0].image_url.url, 'data:image/jpeg;base64,/9j/AAAA');
    assert.equal(sent.messages[0].content[1].text, 'Read it');

    const bad = await fetch(`${url}/ai/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(bad.status, 400);
  } finally {
    srv.close();
  }
});

test('ai/status and ai/generate without a model configured', async () => {
  assert.deepEqual(await (await fetch(`${apiUrl}/ai/status`)).json(), { available: false, reason: 'not configured' });
  const r = await fetch(`${apiUrl}/ai/generate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"prompt":"x"}' });
  assert.equal(r.status, 503);
});

test('delete: file goes, empty folders above it go, the root and busy folders stay', async () => {
  const up = async (folder, name) =>
    (await fetch(`${apiUrl}/files?folder=${encodeURIComponent(JSON.stringify(folder))}&name=${name}`, { method: 'PUT', body: 'x' })).json();
  const a = await up(['P9', 'Foundation 1st Submission', 'Stage1_SubReport'], 'a.pdf');
  await up(['P9', 'Foundation 1st Submission', 'Stage1_Comment'], 'c.pdf');

  const del = async (fileId) => (await fetch(`${apiUrl}/files?path=${encodeURIComponent(fileId)}`, { method: 'DELETE' })).json();
  const r1 = await del(a.fileId);
  assert.equal(r1.deleted, true);
  assert.deepEqual(r1.prunedFolders, ['P9/Foundation 1st Submission/Stage1_SubReport']); // sibling Stage1_Comment keeps the rest
  assert.equal(nc.files.has('UAT_Test/P9/Foundation 1st Submission/Stage1_SubReport/a.pdf'), false);

  const r2 = await del(JSON.stringify(['P9', 'Foundation 1st Submission', 'Stage1_Comment', 'c.pdf']));
  assert.deepEqual(r2.prunedFolders, ['P9/Foundation 1st Submission/Stage1_Comment', 'P9/Foundation 1st Submission', 'P9']);
  assert.equal(nc.folders.has('UAT_Test'), true); // root never removed

  // The folder cache was cleared: uploading into the same place works again.
  const again = await up(['P9', 'Foundation 1st Submission', 'Stage1_SubReport'], 'a2.pdf');
  assert.equal(again.status, 'success');

  const gone = await del(JSON.stringify(['P9', 'nope.pdf']));
  assert.equal(gone.deleted, false); // already gone is not an error
});

test('delete: a state document leaves the store', async () => {
  await fetch(`${apiUrl}/state`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: 'P9/x/y', stateData: { a: 1 } }) });
  const r = await (await fetch(`${apiUrl}/state?key=${encodeURIComponent('P9/x/y')}`, { method: 'DELETE' })).json();
  assert.equal(r.deleted, true);
  assert.equal((await (await fetch(`${apiUrl}/state?key=${encodeURIComponent('P9/x/y')}`)).json()).status, 'not_found');
});

test('share: one public read-only link per file, reused, labelled with who; Design Team only', async () => {
  const up = await (
    await fetch(`${apiUrl}/files?folder=${encodeURIComponent(JSON.stringify(['P7', 'Reg']))}&name=FD-01.pdf`, { method: 'PUT', body: 'pdf' })
  ).json();
  const path = JSON.parse(up.fileId);
  const share = (by) =>
    fetch(`${apiUrl}/files/share`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ path, by }) });

  const first = await (await share({ name: 'Chan Tai Man', role: 'Design Team' })).json();
  assert.equal(first.status, 'success');
  assert.equal(first.created, true);
  assert.match(first.url, /\/s\/tok1$/);
  assert.equal(nc.shares[0].share_type, 3);
  assert.equal(nc.shares[0].permissions, 1);
  assert.equal(nc.shares[0].path, '/UAT_Test/P7/Reg/FD-01.pdf');
  // The label is what the recipient sees as the page title: the file name, no audit.
  assert.equal(nc.shares[0].label, 'FD-01.pdf');
  // Who shared it goes in a file comment instead, private to the account.
  assert.equal(nc.comments.length, 1);
  assert.match(nc.comments[0].message, /^Public link made through Design Flow by Chan Tai Man \(Design Team\) on \d{4}-\d{2}-\d{2}\.$/);

  const again = await (await share({ name: 'Someone Else', role: 'System Admin' })).json();
  assert.equal(again.url, first.url); // same link, not a second one
  assert.equal(again.created, false);
  assert.equal(nc.shares.length, 1);
  assert.equal(nc.comments.length, 1); // reusing a link writes no second comment

  for (const role of ['General', 'Management', 'Site Management', undefined]) {
    const r = await share({ name: 'X', role });
    assert.equal(r.status, 403);
  }

  const missing = await fetch(`${apiUrl}/files/share`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: ['P7', 'nope.pdf'], by: { name: 'A', role: 'Design Team' } }),
  });
  assert.equal(missing.status, 404);
});

// ---------------------------------------------------------------------------
// The site password
// ---------------------------------------------------------------------------

test('without the password nothing can be read, written, deleted, shared or asked', async () => {
  store.docs.set('SECRET/1', { a: 1 });
  nc.files.set('UAT_Test/keep.pdf', { body: Buffer.from('x'), type: 'application/pdf' });
  const p = encodeURIComponent('["keep.pdf"]');
  const callsBefore = nc.calls.length;
  for (const [method, path] of [
    ['GET', '/state?key=SECRET/1'],
    ['POST', '/states'],
    ['PUT', '/state'],
    ['DELETE', '/state?key=SECRET/1'],
    ['GET', `/files?path=${p}`],
    ['PUT', `/files?folder=${encodeURIComponent('["P1"]')}&name=z.txt`],
    ['DELETE', `/files?path=${p}`],
    ['POST', '/files/share'],
    ['GET', '/ai/status'],
    ['POST', '/ai/generate'],
    ['GET', '/STATE/?key=SECRET/1'],
  ]) {
    for (const headers of [{}, { cookie: 'design_flow_session=9999999999999.forged' }, { cookie: 'design_flow_session=' }]) {
      const r = await rawFetch(`${apiUrl}${path}`, { method, headers, ...(method === 'GET' ? {} : { body: '{}' }) });
      assert.equal(r.status, 401, `${method} ${path}`);
      assert.equal((await r.json()).code, 'login_required');
    }
  }
  assert.ok(store.docs.has('SECRET/1'));
  assert.ok(nc.files.has('UAT_Test/keep.pdf'));
  assert.equal(nc.calls.length, callsBefore); // Nextcloud was never even asked
});

test('session: wrong password refused, right one opens, cookie is HttpOnly, sign-out clears it', async () => {
  assert.equal((await (await rawFetch(`${apiUrl}/session`)).json()).open, false);
  const wrong = await signIn(apiUrl, 'nope');
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers.get('set-cookie'), null);

  const ok = await signIn(apiUrl);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('set-cookie'), /Path=\/designapi;.*HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await (await fetch(`${apiUrl}/session`)).json()).open, true);

  const out = await fetch(`${apiUrl}/session`, { method: 'DELETE' });
  assert.match(out.headers.get('set-cookie'), /design_flow_session=;/);
});

test('session: ten wrong tries lock that address only, for 15 minutes; sessions expire after 7 days', async () => {
  let clock = 1_800_000_000_000;
  const srv = http.createServer(createApp({ stateStore: memoryStore(), dms: { ping: async () => true }, access: newAccess({ now: () => clock }) }));
  const url = `${await listen(srv)}/designapi`;
  const from = (ip) => ({ 'X-Forwarded-For': ip });
  try {
    for (let i = 0; i < 10; i++) assert.equal((await signIn(url, 'bad', from('203.0.113.1'))).status, 401);
    assert.equal((await signIn(url, SITE_PASSWORD, from('203.0.113.1'))).status, 429);
    // Putting another address in front does not get round it: the proxy's own entry is last.
    assert.equal((await signIn(url, SITE_PASSWORD, from('1.2.3.4, 203.0.113.1'))).status, 429);
    assert.equal((await signIn(url, SITE_PASSWORD, from('203.0.113.2'))).status, 200);

    clock += 15 * 60 * 1000;
    const ok = await signIn(url, SITE_PASSWORD, from('203.0.113.1'));
    assert.equal(ok.status, 200);
    const session = { headers: { cookie: ok.headers.get('set-cookie').split(';')[0] } };
    assert.equal((await rawFetch(`${url}/state?key=x`, session)).status, 200);
    clock += 7 * 24 * 60 * 60 * 1000;
    assert.equal((await rawFetch(`${url}/state?key=x`, session)).status, 401);
  } finally {
    srv.close();
  }
});

test('session: a new password signs everyone out', async () => {
  const other = createAccess({ password: 'another password', cookiePath: '/designapi' });
  assert.equal(other.isOpen({ headers: { cookie } }), false);
  assert.equal(newAccess().isOpen({ headers: { cookie } }), true);
});

test('the API will not start without a proper password', () => {
  assert.throws(() => createApp({ stateStore: memoryStore(), dms: {} }), /access/);
  const env = Object.fromEntries(['PORT', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'NEXTCLOUD_URL', 'NEXTCLOUD_USER', 'NEXTCLOUD_PASSWORD', 'NEXTCLOUD_ROOT'].map((k) => [k, '1']));
  assert.throws(() => loadConfig(env), /missing: ACCESS_PASSWORD/);
  assert.throws(() => loadConfig({ ...env, ACCESS_PASSWORD: 'short' }), (e) => /at least 12/.test(e.message) && !/short/.test(e.message));
  assert.equal(loadConfig({ ...env, ACCESS_PASSWORD: 'long enough password' }).accessPassword, 'long enough password');
});

test('health hides the reason for a failure from strangers', async () => {
  const srv = http.createServer(createApp({
    stateStore: { ping: async () => { throw new Error('no access for user design@db-host'); } },
    dms: { ping: async () => true },
    access: newAccess(),
  }));
  const url = `${await listen(srv)}/designapi/health`;
  try {
    assert.doesNotMatch(await (await rawFetch(url)).text(), /db-host/);
    assert.match(await (await fetch(url)).text(), /db-host/);
  } finally {
    srv.close();
  }
});
