import { ROLES, STAGES } from '../models/schema';

// ---------------------------------------------------------------------------
// Role gating. Management is strictly read-only; Internal Reviewers may only
// comment, and only inside the internal Design stage; the Design Team drives
// everything else; Admin bypasses for exception handling.
// ---------------------------------------------------------------------------

export const ACTIONS = {
  UPLOAD: 'upload',
  COMMENT: 'comment',
  REPLY: 'reply',
  EDIT_DEADLINE: 'editDeadline',
  RECORD_COMPLETION: 'recordCompletion',
  MANAGE: 'manage',
};

const DESIGN_ACTIONS = Object.values(ACTIONS);

/**
 * @param {string} role   One of ROLES.
 * @param {string} action One of ACTIONS.
 * @param {Object} ctx    { stage } — some permissions are stage-scoped.
 */
export function can(role, action, ctx = {}) {
  if (role === ROLES.ADMIN) return true;
  if (role === ROLES.MANAGEMENT) return false;
  if (role === ROLES.REVIEWER) {
    return action === ACTIONS.COMMENT && ctx.stage === STAGES.DESIGN;
  }
  if (role === ROLES.DESIGN) return DESIGN_ACTIONS.includes(action);
  return false;
}

/**
 * Whether the current user may edit/delete a given record. Only the author of a
 * record can change it — never another person's input. System Admin is the sole
 * exception, for exception handling.
 */
export function ownsRecord(role, currentUser, record) {
  if (role === ROLES.ADMIN) return true;
  return !!record && record.author === currentUser;
}
