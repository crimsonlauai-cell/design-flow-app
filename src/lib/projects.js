import { apiRequest } from './api';

// What the Management Dashboard lists: projects that are in progress AND marked
// to show. Both come from the project_sites feed (site_status, is_show).
export const DASHBOARD_FILTER = { status: 'In Progress', show: 1 };

const dateOnly = (value) => (value ? String(value).slice(0, 10) : '');

/**
 * Shape an API project the way the rest of the UI already reads one. Anything
 * the feed does not carry is an empty string, so screens show "—" rather than
 * breaking.
 */
export function toProject(row) {
  const p = row.profile || {};
  const english = row.siteEname || p.site_detail || '';
  return {
    id: row.id,
    name: row.name,
    nameChinese: row.name,
    shortName: p.site_esname || '',
    type: row.belongsTo || '',
    status: row.siteStatus || '',
    description: english,
    formalName: p.site_detail || english,
    commencementDate: dateOnly(p.site_commencement_date),
    completionDate: dateOnly(p.site_completion_date),
    companyNameEnglish: p.com_name || '',
    companyNameChinese: '',
    companyCode: p.com_code || '',
    address: p.site_address || '',
    siteLatitude: p.site_latitude || '',
    siteLongitude: p.site_longitude || '',
    googleMapLink: p.site_google_links || '',
    client: row.client || '',
    mainContractor: p.main_con || '',
    consultant: p.consultant || '',
    scopeOfWorks: p.sow || '',
    projectEmail: p.project_email || '',
    director: '',
    keyPersons: {
      pd: p.pd_name || '',
      eic: p.eic || '',
      pic: p.pic || '',
      siteRepresentative: p.project_siterep || '',
    },
  };
}

export async function fetchProjects({ status, show } = {}) {
  const query = new URLSearchParams();
  if (status !== undefined) query.set('status', status);
  if (show !== undefined) query.set('show', String(show));
  const qs = query.toString();
  const { projects } = await apiRequest(`/api/projects${qs ? `?${qs}` : ''}`);
  return projects.map(toProject);
}

/** One project by code, whatever its status. Resolves null when there is none. */
export async function fetchProject(projectId) {
  try {
    const { project } = await apiRequest(`/api/projects/${encodeURIComponent(projectId)}`);
    return toProject(project);
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

// Cards and rows per page, on the Dashboard and in Manage projects.
export const PAGE_SIZE = 6;

export const pageCountOf = (total) => Math.max(1, Math.ceil(total / PAGE_SIZE));

/** Dashboard search: project code, Chinese name, or English name. */
export function matchesQuery(project, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [project.id, project.name, project.description].some((value) => String(value || '').toLowerCase().includes(needle));
}

// ----- Manage projects (System Admin) ---------------------------------------

/** One page of EVERY project; `show` is 0, 1 or undefined for all. */
export async function fetchManageProjects({ q, show, page, pageSize = PAGE_SIZE }) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (q) query.set('q', q);
  if (show !== undefined) query.set('show', String(show));
  return apiRequest(`/api/admin/projects?${query}`);
}

export async function setProjectShown(projectId, isShow) {
  const { project } = await apiRequest(`/api/admin/projects/${encodeURIComponent(projectId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ isShow }),
  });
  return project;
}
