import { Router } from 'express';
import { HttpError } from '../http.js';
import { READ_ONLY_ROLE } from '../roles.js';

// The frontend's persistence contract, unchanged: a string key -> one whole JSON
// document (`P3912/packages`, `P3912/Foundation/1st-Submission`, …). Phase 1
// stores these as-is; later phases shred them into the normalized tables.

const ROSTER_KEY = '_roster';
const MAX_KEYS = 500;

function checkKey(key) {
  if (typeof key !== 'string' || key.length < 1 || key.length > 255 || /[\u0000-\u001f]/.test(key)) {
    throw new HttpError(400, 'Invalid key.');
  }
  return key;
}

export function stateRoutes({ db }) {
  const r = Router();

  // The roster used to be a document anyone could write. It is now the users
  // table — kept readable under the old key so identity.js keeps working.
  async function rosterDoc() {
    const rows = await db.query(
      `SELECT display_name, role, created_at, last_login_at FROM users WHERE status = 'active' ORDER BY display_name`
    );
    return {
      users: rows.map((u) => ({
        name: u.display_name,
        role: u.role,
        joinedAt: u.created_at,
        lastSeen: u.last_login_at,
      })),
    };
  }

  r.get('/state', async (req, res) => {
    const key = checkKey(req.query.key);
    if (key === ROSTER_KEY) return res.json({ key, stateData: await rosterDoc(), version: 0 });

    const row = await db.one('SELECT state_json, version, updated_at FROM state_documents WHERE doc_key = ?', [key]);
    if (!row) throw new HttpError(404, 'not_found');
    res.json({ key, stateData: row.state_json, version: row.version, updatedAt: row.updated_at });
  });

  // Many keys in one request. Keys with no document are simply absent from the reply.
  r.post('/states', async (req, res) => {
    const keys = req.body?.keys;
    if (!Array.isArray(keys) || keys.length > MAX_KEYS) {
      throw new HttpError(400, `keys must be an array of at most ${MAX_KEYS}.`);
    }
    const unique = [...new Set(keys.map(checkKey))];
    const dbKeys = unique.filter((k) => k !== ROSTER_KEY);

    const states = {};
    if (dbKeys.length) {
      const rows = await db.query(
        'SELECT doc_key, state_json, version, updated_at FROM state_documents WHERE doc_key IN (?)',
        [dbKeys]
      );
      for (const row of rows) {
        states[row.doc_key] = { stateData: row.state_json, version: row.version, updatedAt: row.updated_at };
      }
    }
    if (unique.includes(ROSTER_KEY)) states[ROSTER_KEY] = { stateData: await rosterDoc(), version: 0 };
    res.json({ states });
  });

  // Whole-document write. Without ifVersion it is last-write-wins, exactly like
  // the Sheet. With ifVersion (0 = "must not exist yet") a stale client gets 409.
  r.put('/state', async (req, res) => {
    if (req.user.role === READ_ONLY_ROLE) throw new HttpError(403, 'Your role is read-only.');

    const { key, stateData, ifVersion } = req.body || {};
    checkKey(key);
    if (key === ROSTER_KEY) throw new HttpError(405, 'The roster is managed by sign-in and the Admin screen.');
    if (stateData === null || typeof stateData !== 'object') throw new HttpError(400, 'stateData must be a JSON object.');
    if (ifVersion !== undefined && (!Number.isInteger(ifVersion) || ifVersion < 0)) {
      throw new HttpError(400, 'ifVersion must be a non-negative integer.');
    }

    const json = JSON.stringify(stateData);
    const conflict = async () => {
      const cur = await db.one('SELECT version FROM state_documents WHERE doc_key = ?', [key]);
      const err = new HttpError(409, 'This document changed since you loaded it. Reload and try again.');
      err.currentVersion = cur?.version ?? 0;
      return err;
    };

    if (ifVersion === undefined) {
      await db.query(
        `INSERT INTO state_documents (doc_key, state_json, updated_by) VALUES (?, ?, ?) AS new
         ON DUPLICATE KEY UPDATE state_json = new.state_json, updated_by = new.updated_by, version = state_documents.version + 1`,
        [key, json, req.user.id]
      );
    } else if (ifVersion === 0) {
      try {
        await db.query('INSERT INTO state_documents (doc_key, state_json, updated_by) VALUES (?, ?, ?)', [
          key,
          json,
          req.user.id,
        ]);
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw await conflict();
        throw e;
      }
    } else {
      const result = await db.query(
        `UPDATE state_documents SET state_json = ?, updated_by = ?, version = version + 1
          WHERE doc_key = ? AND version = ?`,
        [json, req.user.id, key, ifVersion]
      );
      if (result.affectedRows === 0) throw await conflict();
    }

    const row = await db.one('SELECT version, updated_at FROM state_documents WHERE doc_key = ?', [key]);
    res.json({ key, version: row.version, updatedAt: row.updated_at });
  });

  return r;
}
