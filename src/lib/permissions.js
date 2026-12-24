import { ROLES, STAGES } from '../models/schema';

// ---------------------------------------------------------------------------
// Role gating (SCL, 2026-12-21).
//
//   Design Team      everything: upload, edit, delete, reply, share links
//   Management       open + download files; comment in Stage 1 and 2
//   Site Management  open + download files; comment in Stage 1 and 2
//   General          open + download files; comment in Stage 1 and 2
//   System Admin     everything, for exception handling
//
// Stage 3 comments are the authority's, entered by the Design Team only.
// Calendar: everyone except General.
//
// There is no real login yet: the role is what the browser says it is. These
// rules stop mistakes, not a determined user — real identity arrives with the
// HR-system integration.
// ---------------------------------------------------------------------------

export const ACTIONS = {
  UPLOAD: 'upload',
  COMMENT: 'comment',
  REPLY: 'reply',
  EDIT_DEADLINE: 'editDeadline',
  RECORD_COMPLETION: 'recordCompletion',
  MANAGE: 'manage',
  SHARE: 'share', // create / copy a public Nextcloud link
};

const DESIGN_ACTIONS = Object.values(ACTIONS);

/** Roles that only read, download and comment. */
const VIEWER_ROLES = [ROLES.GENERAL, ROLES.SITE, ROLES.MANAGEMENT];

/**
 * @param {string} role   One of ROLES.
 * @param {string} action One of ACTIONS.
 * @param {Object} ctx    { stage } — some permissions are stage-scoped.
 */
export function can(role, action, ctx = {}) {
  if (role === ROLES.ADMIN) return true;
  if (role === ROLES.DESIGN) return DESIGN_ACTIONS.includes(action);
  if (VIEWER_ROLES.includes(role)) {
    return action === ACTIONS.COMMENT && (ctx.stage === STAGES.DESIGN || ctx.stage === STAGES.SUBMISSION);
  }
  return false;
}

/** True for Design Team and Admin: the roles that drive the platform's content. */
export const isDesignRole = (role) => role === ROLES.DESIGN || role === ROLES.ADMIN;

/** Design Team Calendar: everyone except General. */
export const canSeeCalendar = (role) => role !== ROLES.GENERAL;

/** Unfinished audit paperwork: those who do it and those who sign it. */
export const canSeeAuditReminder = (role) => [ROLES.DESIGN, ROLES.MANAGEMENT, ROLES.ADMIN].includes(role);

/**
 * Whether the current user may edit/delete a given record.
 *
 * The Design Team owns the platform's content, so any Design Team member (and
 * Admin) may edit or delete ANY entry — files and records alike (decision
 * 2026-12-18). Everyone else may change only what they wrote themselves,
 * which in practice is their own comments.
 */
export function canChangeRecord(role, currentUser, record) {
  if (!record) return false;
  if (isDesignRole(role)) return true;
  if (VIEWER_ROLES.includes(role)) return record.author === currentUser;
  return false;
}
