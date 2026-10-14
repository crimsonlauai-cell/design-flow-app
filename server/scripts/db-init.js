import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { fileURLToPath, pathToFileURL } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });


export async function applyPasswordAuthMigration(connection) {
  const [tables] = await connection.query('SHOW TABLES LIKE ?', ['users']);
  if (tables.length === 0) {
    throw new Error(
      'The users table does not exist. Initialize a new, empty database with db/schema.sql first; db:init only updates an existing schema.'
    );
  }

  let [columns] = await connection.query('SHOW COLUMNS FROM users');
  const fields = new Map(columns.map((column) => [column.Field, column]));
  for (const required of ['m365_oid', 'tenant_id']) {
    if (!fields.has(required)) {
      throw new Error(`The users table is missing "${required}". Check that the baseline Design Flow schema is installed.`);
    }
  }

  if (!fields.has('username')) {
    await connection.query(
      "ALTER TABLE users ADD COLUMN username VARCHAR(255) NULL COMMENT 'local account username; currently the login email' AFTER tenant_id"
    );
  }
  if (!fields.has('password_hash')) {
    await connection.query(
      "ALTER TABLE users ADD COLUMN password_hash VARCHAR(255) NULL COMMENT 'scrypt hash; never store plaintext passwords' AFTER username"
    );
  }

  [columns] = await connection.query('SHOW COLUMNS FROM users');
  const updatedFields = new Map(columns.map((column) => [column.Field, column]));
  for (const field of ['m365_oid', 'tenant_id']) {
    if (updatedFields.get(field).Null === 'NO') {
      await connection.query(
        `ALTER TABLE users MODIFY ${field} CHAR(36) NULL COMMENT ?`,
        [field === 'm365_oid' ? 'Entra ID object id (oid claim) — immutable identity' : 'Entra ID tenant (tid claim)']
      );
    }
  }

  const [indexes] = await connection.query('SHOW INDEX FROM users');
  if (!indexes.some((index) => index.Key_name === 'uq_users_username')) {
    await connection.query('ALTER TABLE users ADD UNIQUE KEY uq_users_username (username)');
  }
}

// project_sites feed: extra columns on projects (English name, status, owning
// business unit, visibility). `profile` holds every other column of the feed so
// the import loses nothing. Idempotent — safe on databases that already have some.
export async function applyProjectSitesMigration(connection) {
  const [tables] = await connection.query('SHOW TABLES LIKE ?', ['projects']);
  if (tables.length === 0) {
    throw new Error('The projects table does not exist. Initialize a new, empty database with db/schema.sql first.');
  }

  const [columns] = await connection.query('SHOW COLUMNS FROM projects');
  const have = new Set(columns.map((column) => column.Field));
  const additions = [
    ['site_ename', "ADD COLUMN site_ename VARCHAR(255) NULL COMMENT 'English site name (site_ename in the project_sites feed)' AFTER name"],
    ['site_status', "ADD COLUMN site_status VARCHAR(30) NULL COMMENT 'In Progress / Completed / Field Completed / Unknown / Terminate' AFTER site_ename"],
    ['belongs_to', "ADD COLUMN belongs_to VARCHAR(40) NULL COMMENT 'business unit the site belongs to, e.g. Foundation, DrillingProject' AFTER site_status"],
    ['is_show', "ADD COLUMN is_show TINYINT(1) NOT NULL DEFAULT 0 COMMENT '1 = listed in the app, 0 = hidden' AFTER belongs_to"],
    ['profile', "ADD COLUMN profile JSON NULL COMMENT 'every other project_sites column (address, dates, coordinates, parties, persons in charge …)'"],
  ]
    .filter(([field]) => !have.has(field))
    .map(([, ddl]) => ddl);
  if (additions.length) await connection.query(`ALTER TABLE projects ${additions.join(', ')}`);

  await connection.query(
    "ALTER TABLE projects MODIFY name VARCHAR(200) NOT NULL COMMENT 'Chinese site name (site_cname); the English name when the feed has none'"
  );

  const [indexes] = await connection.query('SHOW INDEX FROM projects');
  if (!indexes.some((index) => index.Key_name === 'ix_projects_visibility')) {
    await connection.query('ALTER TABLE projects ADD KEY ix_projects_visibility (is_show, site_status)');
  }
}

const MIGRATIONS = [
  { version: '20261014_password_auth', apply: applyPasswordAuthMigration },
  { version: '20261015_project_sites', apply: applyProjectSitesMigration },
];

export async function main() {
  const db = {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'design_flow',
  };
  const pool = mysql.createPool({ ...db, connectionLimit: 1, multipleStatements: false });
  let connection;
  let lockAcquired = false;

  try {
    connection = await pool.getConnection();
    const [[lock]] = await connection.query('SELECT GET_LOCK(?, 10) AS acquired', [
      `design-flow-db-init-${db.database}`,
    ]);
    if (lock.acquired !== 1) throw new Error('Could not acquire the database migration lock. Try again shortly.');
    lockAcquired = true;

    await connection.query(
      `CREATE TABLE IF NOT EXISTS schema_migrations (
        version VARCHAR(100) NOT NULL PRIMARY KEY,
        applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
      ) ENGINE=InnoDB`
    );
    let appliedCount = 0;
    for (const migration of MIGRATIONS) {
      const [applied] = await connection.query('SELECT version FROM schema_migrations WHERE version = ?', [
        migration.version,
      ]);
      if (applied.length) continue;
      await migration.apply(connection);
      await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [migration.version]);
      console.log(`Applied ${migration.version} to database ${db.database}. Existing records were preserved.`);
      appliedCount += 1;
    }
    if (!appliedCount) {
      console.log(`Database ${db.database} is already up to date (${MIGRATIONS.at(-1).version}).`);
    }
  } catch (error) {
    if (error.code === 'ER_BAD_DB_ERROR') {
      throw new Error(`Database "${db.database}" does not exist. Create it and install the baseline schema before running db:init.`);
    }
    throw error;
  } finally {
    if (connection && lockAcquired) {
      await connection.query('SELECT RELEASE_LOCK(?)', [`design-flow-db-init-${db.database}`]);
    }
    connection?.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Database initialization failed: ${error.message}`);
    process.exitCode = 1;
  });
}
