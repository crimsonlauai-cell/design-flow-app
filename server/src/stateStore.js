import mysql from 'mysql2/promise';

// ---------------------------------------------------------------------------
// State documents in MySQL — the same keyed JSON documents the front end used
// to keep in a Google Sheet, one row per key. Table: sql/20261215_create_state_documents.sql
//
// Deliberately a document store, not normalised tables yet: the front end's
// StorageProvider already speaks "load/save a document by key", so the move
// off Google changes where the bytes live without touching any screen.
// ---------------------------------------------------------------------------

export function createPool(db) {
  return mysql.createPool({
    ...db,
    charset: 'utf8mb4',
    connectionLimit: 5,
    waitForConnections: true,
  });
}

// MySQL returns a JSON column already parsed; MariaDB returns it as text.
const parse = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export function createMysqlStateStore(pool) {
  return {
    async ping() {
      await pool.query('SELECT 1');
      return true;
    },

    async get(key) {
      const [rows] = await pool.query('SELECT state_json FROM state_documents WHERE doc_key = ?', [key]);
      return rows.length ? parse(rows[0].state_json) : null;
    },

    async getMany(keys) {
      if (!keys.length) return {};
      const [rows] = await pool.query(
        'SELECT doc_key, state_json FROM state_documents WHERE doc_key IN (?)',
        [keys]
      );
      return Object.fromEntries(rows.map((r) => [r.doc_key, parse(r.state_json)]));
    },

    async put(key, stateData, author) {
      await pool.query(
        `INSERT INTO state_documents (doc_key, state_json, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           state_json = VALUES(state_json),
           updated_by = VALUES(updated_by),
           version = version + 1`,
        [key, JSON.stringify(stateData), author || null]
      );
    },
  };
}
