import { Router } from 'express';
import { HttpError } from '../http.js';
import { ADMIN, ROLES, REVIEWER_DEPARTMENTS } from '../roles.js';
import { hashPassword, validatePassword } from '../passwords.js';

const STATUSES = ['active', 'disabled'];
const EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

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

const PROJECT_COLS = 'project_no, name, site_ename, site_status, belongs_to, is_show';
const toProjectSummary = (p) => ({
  id: p.project_no,
  name: p.name,
  siteEname: p.site_ename,
  siteStatus: p.site_status,
  belongsTo: p.belongs_to,
  isShow: Number(p.is_show) === 1,
});
const escapeLike = (text) => text.replace(/[\\%_]/g, '\\$&');
const positiveInt = (value, fallback, max) => {
  if (value === undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > max) return null;
  return n;
};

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
    if (normalizedUsername.length > 255 || !EMAIL_RE.test(normalizedUsername)) {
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

  // Every project, for the Manage projects screen — not just the ones shown.
  // Filters and paging happen here so the browser never loads all of them.
  r.get('/projects', async (req, res) => {
    const { q, show, status } = req.query;
    const page = positiveInt(req.query.page, 1, 100000);
    const pageSize = positiveInt(req.query.pageSize, 20, 100);
    if (page === null || pageSize === null) throw new HttpError(400, 'page and pageSize must be positive whole numbers (pageSize at most 100).');
    if (q !== undefined && (typeof q !== 'string' || q.length > 100)) throw new HttpError(400, 'q must be text of at most 100 characters.');
    if (show !== undefined && show !== '0' && show !== '1') throw new HttpError(400, 'show must be 0 or 1.');
    if (status !== undefined && (typeof status !== 'string' || !status.trim() || status.length > 30)) {
      throw new HttpError(400, 'status must be a short text value.');
    }

    const where = [];
    const params = [];
    const needle = (q || '').trim();
    if (needle) {
      const like = `%${escapeLike(needle)}%`;
      where.push('(project_no LIKE ? OR name LIKE ? OR site_ename LIKE ?)');
      params.push(like, like, like);
    }
    if (show !== undefined) {
      where.push('is_show = ?');
      params.push(Number(show));
    }
    if (status !== undefined) {
      where.push('site_status = ?');
      params.push(status.trim());
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { n } = await db.one(`SELECT COUNT(*) AS n FROM projects ${clause}`, params);
    const rows = await db.query(
      `SELECT ${PROJECT_COLS} FROM projects ${clause} ORDER BY project_no LIMIT ? OFFSET ?`,
      [...params, pageSize, (page - 1) * pageSize]
    );
    res.json({ projects: rows.map(toProjectSummary), total: Number(n), page, pageSize });
  });

  // Show or hide a project on the Management Dashboard.
  r.patch('/projects/:projectNo', async (req, res) => {
    const { isShow } = req.body || {};
    if (typeof isShow !== 'boolean') throw new HttpError(400, 'isShow must be true or false.');
    const result = await db.query('UPDATE projects SET is_show = ? WHERE project_no = ?', [isShow ? 1 : 0, req.params.projectNo]);
    if (result.affectedRows === 0) throw new HttpError(404, 'No such project.');
    const row = await db.one(`SELECT ${PROJECT_COLS} FROM projects WHERE project_no = ?`, [req.params.projectNo]);
    res.json({ project: toProjectSummary(row) });
  });

  return r;
}
