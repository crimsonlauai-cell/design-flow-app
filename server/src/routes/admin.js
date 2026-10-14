import { Router } from 'express';
import { HttpError } from '../http.js';
import { ADMIN, ROLES, REVIEWER_DEPARTMENTS } from '../roles.js';
import { hashPassword, validatePassword } from '../passwords.js';

const STATUSES = ['active', 'disabled'];
const USERNAME_RE = /^[a-z0-9._-]{3,255}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const toUser = (u) => ({
  id: u.id,
  email: u.email,
  displayName: u.display_name,
  role: u.role,
  reviewerDept: u.reviewer_dept,
  status: u.status,
  createdAt: u.created_at,
  lastLoginAt: u.last_login_at,
});

const COLS = 'id, email, display_name, role, reviewer_dept, status, created_at, last_login_at';

export function adminRoutes({ db, auth }) {
  const r = Router();
  r.use(auth.requireRole(ADMIN));

  r.get('/users', async (req, res) => {
    const rows = await db.query(`SELECT ${COLS} FROM users ORDER BY status, display_name`);
    res.json({ users: rows.map(toUser) });
  });

  r.post('/users', async (req, res) => {
    const { username, displayName, password, role } = req.body || {};
    const normalizedUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';
    const cleanName = typeof displayName === 'string' ? displayName.trim() : '';
    if (!USERNAME_RE.test(normalizedUsername) || !EMAIL_RE.test(normalizedUsername)) {
      throw new HttpError(400, 'Username must be a valid email address.');
    }
    if (cleanName.length < 2 || cleanName.length > 120) {
      throw new HttpError(400, 'Display name must be between 2 and 120 characters.');
    }
    if (!validatePassword(password)) throw new HttpError(400, 'Password must be between 12 and 128 characters.');
    if (role !== undefined && !ROLES.includes(role)) {
      throw new HttpError(400, `role must be one of: ${ROLES.join(', ')}.`);
    }

    const passwordHash = await hashPassword(password);
    try {
      const userId = await db.tx(async (t) => {
        const result = await t.query(
          `INSERT INTO users (username, email, display_name, password_hash, role, status)
           VALUES (?, ?, ?, ?, ?, 'active')`,
          [normalizedUsername, normalizedUsername, cleanName, passwordHash, role || 'Design Team']
        );
        await t.query(
          'INSERT INTO role_assignments (user_id, granted_by, role, note) VALUES (?, ?, ?, ?)',
          [result.insertId, req.user.id, role || 'Design Team', 'account created']
        );
        return result.insertId;
      });
      const user = await db.one(`SELECT ${COLS} FROM users WHERE id = ?`, [userId]);
      res.status(201).json({ user: toUser(user) });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, 'An account with that username already exists.');
      throw error;
    }
  });

  // Every role change is appended to role_assignments with who made it; users.role
  // is just the cached current value.
  r.patch('/users/:id', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid user id.');

    const { role, reviewerDept, status, note } = req.body || {};
    if (role !== undefined && !ROLES.includes(role)) throw new HttpError(400, `role must be one of: ${ROLES.join(', ')}.`);
    if (status !== undefined && !STATUSES.includes(status)) throw new HttpError(400, 'status must be active or disabled.');
    if (reviewerDept != null && !REVIEWER_DEPARTMENTS.includes(reviewerDept)) {
      throw new HttpError(400, `reviewerDept must be one of: ${REVIEWER_DEPARTMENTS.join(', ')}.`);
    }
    if (note != null && (typeof note !== 'string' || note.length > 255)) throw new HttpError(400, 'note is too long.');

    const updated = await db.tx(async (t) => {
      const cur = await t.one(`SELECT ${COLS} FROM users WHERE id = ? FOR UPDATE`, [id]);
      if (!cur) throw new HttpError(404, 'No such user.');

      const nextRole = role ?? cur.role;
      const nextStatus = status ?? cur.status;
      const nextDept = nextRole === 'Internal Reviewer' ? (reviewerDept !== undefined ? reviewerDept : cur.reviewer_dept) : null;

      // Never leave the system with nobody who can manage users.
      const losingAdmin = cur.role === ADMIN && cur.status === 'active' && (nextRole !== ADMIN || nextStatus !== 'active');
      if (losingAdmin) {
        const others = await t.one(
          `SELECT COUNT(*) AS n FROM users WHERE role = ? AND status = 'active' AND id <> ? FOR UPDATE`,
          [ADMIN, id]
        );
        if (Number(others.n) === 0) throw new HttpError(409, 'This is the last active administrator.');
      }

      await t.query('UPDATE users SET role = ?, reviewer_dept = ?, status = ? WHERE id = ?', [
        nextRole,
        nextDept,
        nextStatus,
        id,
      ]);
      if (nextRole !== cur.role) {
        await t.query('INSERT INTO role_assignments (user_id, granted_by, role, note) VALUES (?, ?, ?, ?)', [
          id,
          req.user.id,
          nextRole,
          note ?? null,
        ]);
      }
      return t.one(`SELECT ${COLS} FROM users WHERE id = ?`, [id]);
    });

    res.json({ user: toUser(updated) });
  });

  r.get('/users/:id/role-history', async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'Invalid user id.');
    const rows = await db.query(
      `SELECT ra.id, ra.role, ra.granted_at, ra.note, g.display_name AS granted_by
         FROM role_assignments ra JOIN users g ON g.id = ra.granted_by
        WHERE ra.user_id = ? ORDER BY ra.granted_at DESC, ra.id DESC`,
      [id]
    );
    res.json({
      history: rows.map((h) => ({ id: h.id, role: h.role, grantedAt: h.granted_at, grantedBy: h.granted_by, note: h.note })),
    });
  });

  return r;
}
