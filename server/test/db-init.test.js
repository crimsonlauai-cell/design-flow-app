import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyPasswordAuthMigration } from '../scripts/db-init.js';

function fakeConnection({ columns, indexes = [] }) {
  const calls = [];
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith('SHOW TABLES')) return [[{ table: 'users' }]];
      if (sql === 'SHOW COLUMNS FROM users') return [columns];
      if (sql === 'SHOW INDEX FROM users') return [indexes];
      return [[]];
    },
  };
}

test('password migration safely adds missing columns, nullable Entra ids, and username index', async () => {
  const connection = fakeConnection({
    columns: [
      { Field: 'm365_oid', Null: 'NO' },
      { Field: 'tenant_id', Null: 'NO' },
    ],
  });
  await applyPasswordAuthMigration(connection);
  assert.ok(connection.calls.some((sql) => sql.includes('ADD COLUMN username')));
  assert.ok(connection.calls.some((sql) => sql.includes('ADD COLUMN password_hash')));
  assert.equal(connection.calls.filter((sql) => sql.includes('MODIFY m365_oid')).length, 1);
  assert.equal(connection.calls.filter((sql) => sql.includes('MODIFY tenant_id')).length, 1);
  assert.ok(connection.calls.includes('ALTER TABLE users ADD UNIQUE KEY uq_users_username (username)'));
});

test('password migration leaves already-present fields and index alone', async () => {
  const connection = fakeConnection({
    columns: [
      { Field: 'm365_oid', Null: 'YES' },
      { Field: 'tenant_id', Null: 'YES' },
      { Field: 'username', Null: 'YES' },
      { Field: 'password_hash', Null: 'YES' },
    ],
    indexes: [{ Key_name: 'uq_users_username' }],
  });
  await applyPasswordAuthMigration(connection);
  assert.equal(connection.calls.some((sql) => sql.startsWith('ALTER TABLE')), false);
});

test('password migration refuses to modify a database without the baseline users table', async () => {
  const connection = fakeConnection({ columns: [] });
  connection.query = async (sql) => {
    connection.calls.push(sql);
    if (sql.startsWith('SHOW TABLES')) return [[]];
    return [[]];
  };
  await assert.rejects(applyPasswordAuthMigration(connection), /users table does not exist/);
});

import { applyProjectSitesMigration } from '../scripts/db-init.js';

function projectsConnection({ columns, indexes = [] }) {
  const calls = [];
  return {
    calls,
    async query(sql) {
      calls.push(sql);
      if (sql.startsWith('SHOW TABLES')) return [[{ table: 'projects' }]];
      if (sql === 'SHOW COLUMNS FROM projects') return [columns.map((Field) => ({ Field }))];
      if (sql === 'SHOW INDEX FROM projects') return [indexes];
      return [[]];
    },
  };
}

test('project_sites migration adds the missing columns in one ALTER, then the index', async () => {
  const c = projectsConnection({ columns: ['id', 'project_no', 'name', 'client', 'site', 'created_at'] });
  await applyProjectSitesMigration(c);
  const alter = c.calls.find((sql) => sql.startsWith('ALTER TABLE projects ADD COLUMN'));
  for (const field of ['site_ename', 'site_status', 'belongs_to', 'is_show', 'profile']) assert.ok(alter.includes(`ADD COLUMN ${field} `), field);
  assert.ok(c.calls.some((sql) => sql.includes('MODIFY name VARCHAR(200) NOT NULL')));
  assert.ok(c.calls.includes('ALTER TABLE projects ADD KEY ix_projects_visibility (is_show, site_status)'));
});

test('project_sites migration leaves existing columns and index alone', async () => {
  const c = projectsConnection({
    columns: ['id', 'project_no', 'name', 'site_ename', 'site_status', 'belongs_to', 'is_show', 'profile'],
    indexes: [{ Key_name: 'ix_projects_visibility' }],
  });
  await applyProjectSitesMigration(c);
  assert.equal(c.calls.filter((sql) => sql.includes('ADD COLUMN')).length, 0);
  assert.equal(c.calls.filter((sql) => sql.includes('ADD KEY')).length, 0);
});
