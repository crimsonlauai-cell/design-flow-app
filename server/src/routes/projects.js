import { Router } from 'express';
import { HttpError } from '../http.js';

const COLS = 'project_no, name, site_ename, site_status, belongs_to, is_show, client, profile';

const toProject = (row) => ({
  id: row.project_no,
  name: row.name,
  siteEname: row.site_ename,
  siteStatus: row.site_status,
  belongsTo: row.belongs_to,
  isShow: Number(row.is_show) === 1,
  client: row.client,
  profile: typeof row.profile === 'string' ? JSON.parse(row.profile) : row.profile || {},
});

// Read-only for every signed-in user. The list takes optional filters
// (?status=In Progress&show=1) so each screen asks for exactly what it lists;
// a single project is returned whatever its status, so a bookmarked project
// page keeps working after the project is completed or hidden.
export function projectRoutes({ db }) {
  const r = Router();

  r.get('/projects', async (req, res) => {
    const { status, show } = req.query;
    const where = [];
    const params = [];

    if (status !== undefined) {
      if (typeof status !== 'string' || !status.trim() || status.length > 30) throw new HttpError(400, 'status must be a short text value.');
      where.push('site_status = ?');
      params.push(status.trim());
    }
    if (show !== undefined) {
      if (show !== '0' && show !== '1') throw new HttpError(400, 'show must be 0 or 1.');
      where.push('is_show = ?');
      params.push(Number(show));
    }

    const rows = await db.query(
      `SELECT ${COLS} FROM projects ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY project_no`,
      params
    );
    res.json({ projects: rows.map(toProject) });
  });

  r.get('/projects/:projectNo', async (req, res) => {
    const row = await db.one(`SELECT ${COLS} FROM projects WHERE project_no = ?`, [req.params.projectNo]);
    if (!row) throw new HttpError(404, 'No such project.');
    res.json({ project: toProject(row) });
  });

  return r;
}
