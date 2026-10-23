import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/passwords.js';

test('password login issues a bearer token accepted by authenticated API routes', async () => {
  const passwordHash = await hashPassword('correct horse battery');
  const user = {
    id: 41,
    username: 'alice@example.com',
    email: 'alice@example.com',
    password_hash: passwordHash,
    display_name: 'Alice Wong',
    role: 'Design Team',
    reviewer_dept: null,
    status: 'active',
  };
  const db = {
    async one(sql, params) {
      if (sql.includes('WHERE username = ?')) return params[0] === user.username ? user : null;
      if (sql.includes('WHERE id = ?')) return Number(params[0]) === user.id ? user : null;
      return null;
    },
    async query() {
      return { affectedRows: 1 };
    },
  };
  const config = {
    authMode: 'password',
    tokenSecret: 'test-secret-with-more-than-thirty-two-bytes',
    corsOrigins: ['http://localhost:5175'],
  };
  const server = createApp({ config, db }).listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    const failed = await fetch(`${base}/designapi/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: user.username, password: 'wrong password' }),
    });
    assert.equal(failed.status, 401);

    const login = await fetch(`${base}/designapi/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: user.username, password: 'correct horse battery' }),
    });
    assert.equal(login.status, 200);
    const session = await login.json();
    assert.equal(session.user.displayName, user.display_name);
    assert.ok(session.token);

    const me = await fetch(`${base}/designapi/me`, {
      headers: { authorization: `Bearer ${session.token}` },
    });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).user.role, user.role);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  }
});
