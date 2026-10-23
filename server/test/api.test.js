// Integration tests against a REAL MySQL 8 (the schema uses JSON, generated
// columns and CHECKs, so a mock would prove nothing). Skipped unless
// TEST_DB_HOST is set. The test database is dropped and recreated each run.
//   TEST_DB_HOST=127.0.0.1 TEST_DB_PORT=3306 TEST_DB_USER=root TEST_DB_PASSWORD=... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import { generateKeyPair, SignJWT, exportJWK, createLocalJWKSet } from 'jose';
import { loadConfig } from '../src/config.js';
import { createDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const E = process.env;
const skip = !E.TEST_DB_HOST;
const TEST_DB = 'design_flow_test';
const sqlPath = (f) => fileURLToPath(new URL(`../../db/${f}`, import.meta.url));

let db, server, base;

const call = async (method, path, { as = 'alice@kw.test', body, name } = {}) => {
  const res = await fetch(base + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(as ? { 'x-dev-email': as, 'x-dev-name': name || as.split('@')[0] } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
};

before(async () => {
  if (skip) return;
  const admin = await mysql.createConnection({
    host: E.TEST_DB_HOST,
    port: Number(E.TEST_DB_PORT) || 3306,
    user: E.TEST_DB_USER || 'root',
    password: E.TEST_DB_PASSWORD || '',
    multipleStatements: true,
  });
  const ddl = ['schema.sql', 'phase1_state_documents.sql']
    .map((f) => readFileSync(sqlPath(f), 'utf8').replaceAll('design_flow', TEST_DB))
    .join('\n');
  await admin.query(`DROP DATABASE IF EXISTS ${TEST_DB}`);
  await admin.query(ddl);
  await admin.end();

  const config = loadConfig({
    NODE_ENV: 'test',
    AUTH_MODE: 'dev',
    DB_HOST: E.TEST_DB_HOST,
    DB_PORT: E.TEST_DB_PORT,
    DB_USER: E.TEST_DB_USER || 'root',
    DB_PASSWORD: E.TEST_DB_PASSWORD || '',
    DB_NAME: TEST_DB,
  });
  db = createDb(config.db);
  server = createApp({ config, db }).listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (skip) return;
  await new Promise((r) => server.close(r));
  await db.close();
});

test('config refuses dev auth in production', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production', AUTH_MODE: 'dev' }), /not allowed/);
  assert.throws(() => loadConfig({ AUTH_MODE: 'm365' }), /M365_TENANT_ID/);
  assert.throws(() => loadConfig({ AUTH_MODE: 'password' }), /AUTH_TOKEN_SECRET/);
  assert.equal(
    loadConfig({ AUTH_MODE: 'password', AUTH_TOKEN_SECRET: 'x'.repeat(32) }).authMode,
    'password'
  );
});

test('health is open; everything else needs a sign-in', { skip }, async () => {
  assert.equal((await call('GET', '/designapi/health', { as: null })).status, 200);
  assert.equal((await call('GET', '/designapi/me', { as: null })).status, 401);
});

test('first sign-in creates a Design Team user', { skip }, async () => {
  const { status, json } = await call('GET', '/designapi/me', { name: 'Alice Wong' });
  assert.equal(status, 200);
  assert.equal(json.user.role, 'Design Team');
  assert.equal(json.user.displayName, 'Alice Wong');
});

test('state: write, read, versions, and conflict detection', { skip }, async () => {
  const key = 'P3912/packages';
  assert.equal((await call('GET', `/designapi/state?key=${encodeURIComponent(key)}`)).status, 404);

  let r = await call('PUT', '/designapi/state', { body: { key, stateData: { packages: [1] } } });
  assert.equal(r.json.version, 1);
  r = await call('PUT', '/designapi/state', { body: { key, stateData: { packages: [1, 2] } } });
  assert.equal(r.json.version, 2);

  r = await call('GET', `/designapi/state?key=${encodeURIComponent(key)}`);
  assert.deepEqual(r.json.stateData, { packages: [1, 2] });

  r = await call('PUT', '/designapi/state', { body: { key, stateData: { x: 1 }, ifVersion: 1 } });
  assert.equal(r.status, 409);
  assert.equal(r.json.error.includes('changed'), true);
  r = await call('PUT', '/designapi/state', { body: { key, stateData: { x: 1 }, ifVersion: 0 } });
  assert.equal(r.status, 409);
  r = await call('PUT', '/designapi/state', { body: { key, stateData: { packages: [3] }, ifVersion: 2 } });
  assert.equal(r.json.version, 3);
});

test('state: keys are exact — spaces, case and Chinese are all distinct', { skip }, async () => {
  const keys = ['P1/pkg/1st Amendment', 'P1/pkg/1st Amendment ', 'P1/pkg/1ST AMENDMENT', 'P1/pkg/第一次'];
  for (const [i, key] of keys.entries()) await call('PUT', '/designapi/state', { body: { key, stateData: { i } } });
  const { json } = await call('POST', '/designapi/states', { body: { keys } });
  keys.forEach((k, i) => assert.equal(json.states[k].stateData.i, i, k));
});

test('state: batch read omits missing keys', { skip }, async () => {
  const { json } = await call('POST', '/designapi/states', { body: { keys: ['P3912/packages', 'nope/nope'] } });
  assert.deepEqual(Object.keys(json.states), ['P3912/packages']);
  assert.equal((await call('POST', '/designapi/states', { body: { keys: 'x' } })).status, 400);
});

test('state: rejects non-object documents and bad JSON', { skip }, async () => {
  assert.equal((await call('PUT', '/designapi/state', { body: { key: 'k', stateData: 'str' } })).status, 400);
  const res = await fetch(base + '/designapi/state', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-dev-email': 'alice@kw.test' },
    body: '{not json',
  });
  assert.equal(res.status, 400);
});

test('roster is served from users and cannot be written', { skip }, async () => {
  const r = await call('GET', '/designapi/state?key=_roster');
  assert.equal(r.status, 200);
  assert.ok(r.json.stateData.users.some((u) => u.name === 'alice' && u.role === 'Design Team'));
  assert.equal((await call('PUT', '/designapi/state', { body: { key: '_roster', stateData: { users: [] } } })).status, 405);
});

test('roles live in the database: nobody is promoted automatically, a SQL update takes effect at once', { skip }, async () => {
  assert.equal((await call('GET', '/designapi/me', { as: 'boss@kw.test' })).json.user.role, 'Design Team');
  assert.equal((await call('GET', '/designapi/me', { as: 'boss2@kw.test' })).json.user.role, 'Design Team');
  assert.equal((await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' })).status, 403);

  await db.query("UPDATE users SET role = 'System Admin' WHERE email = 'boss@kw.test'");
  assert.equal((await call('GET', '/designapi/me', { as: 'boss@kw.test' })).json.user.role, 'System Admin');
  assert.equal((await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' })).status, 200);
  assert.equal((await call('GET', '/designapi/me', { as: 'boss2@kw.test' })).json.user.role, 'Design Team');
});

test('admin routes are admin-only', { skip }, async () => {
  assert.equal((await call('GET', '/designapi/admin/users')).status, 403);
  const r = await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' });
  assert.equal(r.status, 200);
  assert.ok(r.json.users.length >= 3);
});

test('admin: role change is applied, logged with who did it, and gates writes', { skip }, async () => {
  const users = (await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' })).json.users;
  const alice = users.find((u) => u.email === 'alice@kw.test');

  let r = await call('PATCH', `/designapi/admin/users/${alice.id}`, { as: 'boss@kw.test', body: { role: 'Management', note: 'read-only' } });
  assert.equal(r.json.user.role, 'Management');
  assert.equal((await call('PUT', '/designapi/state', { body: { key: 'k2', stateData: {} } })).status, 403);
  assert.equal((await call('GET', '/designapi/state?key=P3912/packages')).status, 200);

  r = await call('GET', `/designapi/admin/users/${alice.id}/role-history`, { as: 'boss@kw.test' });
  assert.equal(r.json.history[0].role, 'Management');
  assert.equal(r.json.history[0].grantedBy, 'boss');

  r = await call('PATCH', `/designapi/admin/users/${alice.id}`, { as: 'boss@kw.test', body: { role: 'Internal Reviewer', reviewerDept: 'QS' } });
  assert.equal(r.json.user.reviewerDept, 'QS');
  r = await call('PATCH', `/designapi/admin/users/${alice.id}`, { as: 'boss@kw.test', body: { role: 'Design Team' } });
  assert.equal(r.json.user.reviewerDept, null);

  assert.equal((await call('PATCH', `/designapi/admin/users/${alice.id}`, { as: 'boss@kw.test', body: { role: 'Wizard' } })).status, 400);
  assert.equal((await call('PATCH', '/designapi/admin/users/999999', { as: 'boss@kw.test', body: { role: 'Design Team' } })).status, 404);
});

test('admin: the last active administrator cannot be demoted or disabled', { skip }, async () => {
  const boss = (await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' })).json.users.find((u) => u.email === 'boss@kw.test');
  assert.equal((await call('PATCH', `/designapi/admin/users/${boss.id}`, { as: 'boss@kw.test', body: { role: 'Design Team' } })).status, 409);
  assert.equal((await call('PATCH', `/designapi/admin/users/${boss.id}`, { as: 'boss@kw.test', body: { status: 'disabled' } })).status, 409);
});

test('a disabled user is locked out', { skip }, async () => {
  const users = (await call('GET', '/designapi/admin/users', { as: 'boss@kw.test' })).json.users;
  const alice = users.find((u) => u.email === 'alice@kw.test');
  await call('PATCH', `/designapi/admin/users/${alice.id}`, { as: 'boss@kw.test', body: { status: 'disabled' } });
  assert.equal((await call('GET', '/designapi/me')).status, 403);
});

// ---- Microsoft 365 token validation, with a locally-generated signing key ----

const TENANT = '11111111-1111-1111-1111-111111111111';
const API_ID = '22222222-2222-2222-2222-222222222222';

async function m365Harness() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' };
  const config = loadConfig({
    NODE_ENV: 'test', AUTH_MODE: 'm365', M365_TENANT_ID: TENANT, M365_API_CLIENT_ID: API_ID,
    DB_HOST: E.TEST_DB_HOST, DB_PORT: E.TEST_DB_PORT, DB_USER: E.TEST_DB_USER || 'root',
    DB_PASSWORD: E.TEST_DB_PASSWORD || '', DB_NAME: TEST_DB,
  });
  const srv = createApp({ config, db, jwks: createLocalJWKSet({ keys: [jwk] }) }).listen(0);
  const url = `http://127.0.0.1:${srv.address().port}`;
  const token = (claims = {}, { iss = `https://login.microsoftonline.com/${TENANT}/v2.0`, aud = API_ID, exp = '1h', key = privateKey } = {}) =>
    new SignJWT({ tid: TENANT, oid: '33333333-3333-3333-3333-333333333333', preferred_username: 'Carol@KW.test', name: 'Carol', ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' }).setIssuer(iss).setAudience(aud).setIssuedAt().setExpirationTime(exp).sign(key);
  const get = async (t) => {
    const res = await fetch(url + '/designapi/me', { headers: t ? { authorization: `Bearer ${t}` } : {} });
    return { status: res.status, json: await res.json() };
  };
  return { srv, token, get, privateKey };
}

test('m365: a valid token signs in; email is lower-cased; oid is the identity', { skip }, async () => {
  const h = await m365Harness();
  try {
    const r = await h.get(await h.token());
    assert.equal(r.status, 200);
    assert.equal(r.json.user.email, 'carol@kw.test');
    assert.equal(r.json.user.role, 'Design Team');
    // same oid, different name/email claims -> same row, updated
    const again = await h.get(await h.token({ name: 'Carol Chan' }));
    assert.equal(again.json.user.id, r.json.user.id);
    assert.equal(again.json.user.displayName, 'Carol Chan');
  } finally { await new Promise((r) => h.srv.close(r)); }
});

test('m365: tokens that must be refused are refused', { skip }, async () => {
  const h = await m365Harness();
  try {
    const other = (await generateKeyPair('RS256')).privateKey;
    const bad = {
      'no token': undefined,
      'garbage': 'not.a.jwt',
      'wrong audience': await h.token({}, { aud: '99999999-9999-9999-9999-999999999999' }),
      'wrong issuer (other tenant)': await h.token({}, { iss: 'https://login.microsoftonline.com/44444444-4444-4444-4444-444444444444/v2.0' }),
      'tid claim from another tenant': await h.token({ tid: '44444444-4444-4444-4444-444444444444' }),
      'expired': await h.token({}, { exp: Math.floor(Date.now() / 1000) - 3600 }),
      'signed by an unknown key': await h.token({}, { key: other }),
      'no oid': await h.token({ oid: undefined }),
    };
    for (const [name, t] of Object.entries(bad)) assert.equal((await h.get(t)).status, 401, name);
    // api://<id> audience form is accepted
    assert.equal((await h.get(await h.token({}, { aud: `api://${API_ID}` }))).status, 200);
  } finally { await new Promise((r) => h.srv.close(r)); }
});

// ---- schema behaviour the app will rely on ----

test('schema: a deleted package/submission name can be recreated; a live duplicate cannot', { skip }, async () => {
  const p = await db.query(`INSERT INTO projects (project_no, name) VALUES ('T1', 'Test')`);
  const pkg = (slug, del) => db.query(
    `INSERT INTO packages (project_id, slug, type, name, created_date, deleted_at) VALUES (?, ?, 'Foundation', ?, CURDATE(), ?)`,
    [p.insertId, slug, slug, del ? new Date() : null]);
  await pkg('Foundation', true);                 // soft-deleted
  await pkg('Foundation', false);                // recreated — allowed
  await assert.rejects(pkg('Foundation', false), (e) => e.code === 'ER_DUP_ENTRY'); // live duplicate
  await pkg('Foundation', true);                 // many deleted copies are fine
  const rows = await db.query('SELECT COUNT(*) AS n FROM packages WHERE project_id = ?', [p.insertId]);
  assert.equal(Number(rows[0].n), 3);
});

test('schema: version high-water mark only ever goes up', { skip }, async () => {
  const p = await db.one(`SELECT id FROM projects WHERE project_no = 'T1'`);
  const pk = await db.one('SELECT id FROM packages WHERE project_id = ? AND deleted_at IS NULL', [p.id]);
  const s = await db.query(`INSERT INTO submissions (package_id, slug, name, created_date) VALUES (?, '1st', '1st Submission', CURDATE())`, [pk.id]);
  const bump = (n) => db.query(
    `INSERT INTO version_counters (submission_id, slot_key, high_water) VALUES (?, '1:RPT:draft', ?) AS new
     ON DUPLICATE KEY UPDATE high_water = GREATEST(version_counters.high_water, new.high_water)`, [s.insertId, n]);
  await bump(3); await bump(1); await bump(2);
  assert.equal((await db.one('SELECT high_water FROM version_counters WHERE submission_id = ?', [s.insertId])).high_water, 3);
});

// ---- /designapi/projects: what the Management Dashboard lists ----

test('projects: the dashboard filter returns only In Progress AND shown projects', { skip }, async () => {
  const add = (no, name, status, show, belongs = null) => db.query(
    `INSERT INTO projects (project_no, name, site_ename, site_status, belongs_to, is_show, client, profile) VALUES (?, ?, ?, ?, ?, ?, 'Client', ?)`,
    [no, name, `${name} (EN)`, status, belongs, show, JSON.stringify({ com_code: 'DT', site_detail: 'Detail' })]);
  await add('PR1', '油麻地西', 'In Progress', 1, 'Foundation');
  await add('PR2', '隱藏中', 'In Progress', 0);
  await add('PR3', '已完成', 'Completed', 1);
  await add('PR4', '新田', 'In Progress', 1);

  const as = 'boss@kw.test';
  let r = await call('GET', '/designapi/projects?status=In%20Progress&show=1', { as });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.projects.filter((p) => p.id.startsWith('PR')).map((p) => p.id), ['PR1', 'PR4']);
  const p1 = r.json.projects.find((p) => p.id === 'PR1');
  assert.deepEqual(
    { name: p1.name, siteEname: p1.siteEname, siteStatus: p1.siteStatus, belongsTo: p1.belongsTo, isShow: p1.isShow, client: p1.client },
    { name: '油麻地西', siteEname: '油麻地西 (EN)', siteStatus: 'In Progress', belongsTo: 'Foundation', isShow: true, client: 'Client' }
  );
  assert.equal(p1.profile.com_code, 'DT');

  r = await call('GET', '/designapi/projects?show=1', { as });
  assert.deepEqual(r.json.projects.filter((p) => p.id.startsWith('PR')).map((p) => p.id), ['PR1', 'PR3', 'PR4']);
  r = await call('GET', '/designapi/projects?status=Completed', { as });
  assert.deepEqual(r.json.projects.filter((p) => p.id.startsWith('PR')).map((p) => p.id), ['PR3']);
});

test('projects: single lookup ignores filters; unknown 404; bad filters 400; sign-in required', { skip }, async () => {
  const as = 'boss@kw.test';
  assert.equal((await call('GET', '/designapi/projects/PR2', { as })).json.project.isShow, false);
  assert.equal((await call('GET', '/designapi/projects/NOPE', { as })).status, 404);
  assert.equal((await call('GET', '/designapi/projects?show=yes', { as })).status, 400);
  assert.equal((await call('GET', '/designapi/projects?status=a&status=b', { as })).status, 400);
  assert.equal((await call('GET', '/designapi/projects', { as: null })).status, 401);
});

// ---- admin: manage which projects are shown ----

test('manage projects: admin lists every project with search, filter and paging', { skip }, async () => {
  const as = 'boss@kw.test';
  let r = await call('GET', '/designapi/admin/projects?pageSize=2', { as });
  assert.equal(r.status, 200);
  assert.equal(r.json.projects.length, 2);
  assert.ok(r.json.total >= 5);
  assert.deepEqual([r.json.page, r.json.pageSize], [1, 2]);

  const total = r.json.total;
  const page2 = await call('GET', '/designapi/admin/projects?pageSize=2&page=2', { as });
  assert.notEqual(page2.json.projects[0].id, r.json.projects[0].id);
  assert.equal((await call('GET', '/designapi/admin/projects?pageSize=2&page=9999', { as })).json.projects.length, 0);

  // search: code, Chinese name, English name; case-insensitive; LIKE wildcards are literal
  r = await call('GET', `/designapi/admin/projects?q=${encodeURIComponent('油麻')}`, { as });
  assert.deepEqual(r.json.projects.map((p) => p.id), ['PR1']);
  r = await call('GET', '/designapi/admin/projects?q=pr4', { as });
  assert.deepEqual(r.json.projects.map((p) => p.id), ['PR4']);
  r = await call('GET', '/designapi/admin/projects?q=%25', { as });
  assert.equal(r.json.total, 0);
  r = await call('GET', '/designapi/admin/projects?q=(EN)', { as });
  assert.ok(r.json.total >= 4 && r.json.total < total + 1);

  // filters combine with search
  r = await call('GET', '/designapi/admin/projects?q=PR&show=0', { as });
  assert.deepEqual(r.json.projects.map((p) => p.id), ['PR2']);
  r = await call('GET', '/designapi/admin/projects?q=PR&status=Completed', { as });
  assert.deepEqual(r.json.projects.map((p) => p.id), ['PR3']);
});

test('manage projects: validation and admin-only', { skip }, async () => {
  const as = 'boss@kw.test';
  for (const bad of ['page=0', 'pageSize=101', 'pageSize=x', 'show=2', 'status=', `q=${'x'.repeat(101)}`]) {
    assert.equal((await call('GET', `/designapi/admin/projects?${bad}`, { as })).status, 400, bad);
  }
  assert.equal((await call('GET', '/designapi/admin/projects', { as: 'boss2@kw.test' })).status, 403);
  assert.equal((await call('PATCH', '/designapi/admin/projects/PR1', { as: 'boss2@kw.test', body: { isShow: false } })).status, 403);
});

test('manage projects: toggling is_show changes what the dashboard lists', { skip }, async () => {
  const as = 'boss@kw.test';
  const dash = async () => (await call('GET', '/designapi/projects?status=In%20Progress&show=1', { as })).json.projects.filter((p) => p.id.startsWith('PR')).map((p) => p.id);
  assert.deepEqual(await dash(), ['PR1', 'PR4']);

  let r = await call('PATCH', '/designapi/admin/projects/PR2', { as, body: { isShow: true } });
  assert.equal(r.status, 200);
  assert.equal(r.json.project.isShow, true);
  assert.deepEqual(await dash(), ['PR1', 'PR2', 'PR4']);

  r = await call('PATCH', '/designapi/admin/projects/PR2', { as, body: { isShow: true } }); // already true: still 200
  assert.equal(r.status, 200);
  await call('PATCH', '/designapi/admin/projects/PR1', { as, body: { isShow: false } });
  assert.deepEqual(await dash(), ['PR2', 'PR4']);

  assert.equal((await call('PATCH', '/designapi/admin/projects/NOPE', { as, body: { isShow: true } })).status, 404);
  assert.equal((await call('PATCH', '/designapi/admin/projects/PR1', { as, body: { isShow: 'yes' } })).status, 400);
  assert.equal((await call('PATCH', '/designapi/admin/projects/PR1', { as, body: {} })).status, 400);
});
