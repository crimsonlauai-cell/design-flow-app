import dotenv from 'dotenv';
import mysql from 'mysql2/promise';
import { fileURLToPath, pathToFileURL } from 'node:url';

dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)) });

const MIGRATION = '20261014_password_auth';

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
    const [applied] = await connection.query('SELECT version FROM schema_migrations WHERE version = ?', [MIGRATION]);
    if (applied.length) {
      console.log(`Database ${db.database} is already up to date (${MIGRATION}).`);
      return;
    }

    await applyPasswordAuthMigration(connection);
    await connection.query('INSERT INTO schema_migrations (version) VALUES (?)', [MIGRATION]);
    console.log(`Applied ${MIGRATION} to database ${db.database}. Existing records were preserved.`);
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
