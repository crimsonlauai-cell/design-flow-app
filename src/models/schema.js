import { localDateOf, todayISO } from '../lib/dates';

// ---------------------------------------------------------------------------
// Domain schema for the Submission Lifecycle & SLA platform.
// Everything here encodes the "5 大可追溯性" principle: every record carries
// version / responsibility (author+role) / date / and links to the comment or
// reply / version it relates to. Records are append-only; never mutated in place.
// ---------------------------------------------------------------------------

// ----- Roles & permissions --------------------------------------------------

// The role set SCL fixed on 2026-12-21. When the platform is wired to the
// company HR system these become permission GROUPS, so the names are kept
// exactly as agreed. Rules live in lib/permissions.js.
export const ROLES = {
  GENERAL: 'General',
  DESIGN: 'Design Team',
  SITE: 'Site Management',
  MANAGEMENT: 'Management',
  ADMIN: 'System Admin',
};

/**
 * Retired role. Old records still carry it as written — the record stream is
 * the audit trail and is never rewritten — and a tester whose browser still
 * remembers it is moved to General (lib/identity.js).
 */
export const LEGACY_REVIEWER_ROLE = 'Internal Reviewer';

// Optional "department" on an Internal Review comment: the angle the comment
// comes from, separate from the role (which only says what one may do).
export const REVIEWER_DEPARTMENTS = ['QS', 'Tender', 'Procurement', 'Site Team', 'Management', 'Others'];

// ----- Stages ---------------------------------------------------------------

export const STAGES = {
  DESIGN: 1, // Internal
  SUBMISSION: 2, // External / Consultant
  AUTHORITY: 3, // Statutory / Government
};

export const STAGE_META = {
  [STAGES.DESIGN]: {
    id: STAGES.DESIGN,
    key: 'design',
    title: 'Design Stage',
    subtitle: 'Internal',
    completionLabel: 'Date sent out to Consultant',
    // Non-linear sub-steps that may cycle within this stage.
    subSteps: ['incoming', 'draft', 'internalReview', 'submissionDraft'],
  },
  [STAGES.SUBMISSION]: {
    id: STAGES.SUBMISSION,
    key: 'submission',
    title: 'Submission Stage',
    subtitle: 'External / Consultant',
    completionLabel: 'Date submitted to Government',
    subSteps: ['externalReview', 'consultantComments', 'reply', 'reviewedSubmission'],
  },
  [STAGES.AUTHORITY]: {
    id: STAGES.AUTHORITY,
    key: 'authority',
    title: 'Authority Review Stage',
    subtitle: 'Statutory / Government',
    completionLabel: 'Approval obtained',
    subSteps: ['authorityComments', 'reply', 'finalSubmission'],
  },
};

export const STAGE_ORDER = [STAGES.DESIGN, STAGES.SUBMISSION, STAGES.AUTHORITY];

// ----- Statutory authorities (Stage 3) --------------------------------------

export const AUTHORITIES = ['BD', 'GEO', 'ICU', 'SCU', 'CEDD', 'Highway', 'BS', 'MTR'];

// ----- Submission packages (scopes of works) --------------------------------

// The Design Team picks which of these a project actually runs; a project shows
// no packages until they do. 'Others' requires a free-text name.
export const PACKAGE_TYPES = [
  'Foundation',
  'Pile Cap',
  'ELS',
  'Hoarding',
  'Site Formation',
  'Steel Platform',
  'Contractor Shed',
  'Others',
];

export const OTHERS_PACKAGE = 'Others';

// ----- Target dates captured when a Submission is created -------------------
// These are the PLAN. The actual dates recorded at each stage's completion node
// are what drive the SLA — target vs actual is the delay signal.
// A submission has three stages but only TWO things anyone commits to a date
// for. Everything else is recorded as what actually happened, not measured
// against a plan nobody agreed to.
//
//   1. The Draft Design goes up — this is the design team's own delivery.
//   2. The authority approves — the end the whole submission exists for.
//
// The dates in between (issued to the consultant, submitted to the authority)
// are still captured at each stage's completion node; they are simply facts,
// not targets. The statutory deadline is a separate thing again: it is the law's
// clock, counted from the ACTUAL submission date, and no target can move it.
export const TARGET_DATES = [
  {
    key: 'targetDraftDate',
    label: 'Draft Design Completion Date',
    hint: 'Target for uploading the Stage 1 Draft Design — the design team’s delivery.',
    stage: STAGES.DESIGN,
  },
  {
    key: 'targetApprovalDate',
    label: 'Target Approval Date',
    hint: 'Target for the authority’s approval. Only an Approval counts — a disapproval or withdrawal does not.',
    stage: STAGES.AUTHORITY,
  },
];


// ----- Submission types & SLA ----------------------------------------------

// Statutory review windows, in calendar months.
export const SLA_MONTHS = {
  STANDARD: 1,
  EXTENDED: 2, // 1st submission OR Major Amendment
};

// A submission type is "extended" (2 months) when it is the first submission
// or a major amendment.
export function slaMonthsFor(submission) {
  if (!submission) return SLA_MONTHS.STANDARD;
  const isFirst = submission.type === 'first' || /1st\s*submission/i.test(submission.name || '');
  const isMajor = submission.majorAmendment === true || /major\s*amendment/i.test(submission.name || '');
  return isFirst || isMajor ? SLA_MONTHS.EXTENDED : SLA_MONTHS.STANDARD;
}

// ----- Document classification (drives dual-window upload & Drive foldering) -

export const DOC_TYPES = {
  REPORT: 'RPT',
  DRAWINGS: 'DWG',
  COMMENT: 'CMT',
  REPLY: 'RPLY',
  APPROVAL: 'APV',
  INCOMING: 'INC',
  // Stage 3 outcome documents (received from the authority):
  APPROVAL_LETTER: 'APVL', // approval letter (Approval)
  APPROVED_DRAWINGS: 'APVD', // stamped/approved drawings — no approved report exists
  DISAPPROVAL_LETTER: 'DISL', // disapproval letter (Disapproval)
  WITHDRAW_COMM: 'WCOM', // communication material kept on Withdraw
};

// Uploads that represent a Submission or Amendment MUST be split into Report
// and Drawings. This is the enforced pair used by the dual-window uploader.
export const DUAL_WINDOW = [DOC_TYPES.REPORT, DOC_TYPES.DRAWINGS];

// ----- Record types (the append-only audit stream) --------------------------

export const RECORD_TYPES = {
  VERSION: 'version', // a Report or Drawings upload at a given version tag
  INCOMING: 'incoming', // incoming design material
  COMMENT: 'comment', // a comment from a reviewer / consultant / authority
  REPLY: 'reply', // a reply to a comment
  COMPLETION: 'completion', // stage completion node (records a date)
  DEADLINE_CHANGE: 'deadlineChange', // audit entry for SLA deadline modification
  APPROVAL: 'approval', // final approval record
  OUTCOME: 'authorityOutcome', // Stage 3: the authority's decision (Approval/Disapproval/Withdraw/Withdraw and Resubmit)
  RESUBMISSION: 'resubmission', // Stage 3: a re-submission to government — resets the wait, keeps history
};

let __seq = 0;
function makeId(prefix) {
  __seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${__seq}`;
}

// Common audit envelope stamped on every record.
function envelope(type, { author, role }) {
  return {
    id: makeId(type),
    type,
    author: author || 'Unknown',
    role: role || ROLES.DESIGN,
    timestamp: new Date().toISOString(),
  };
}

// ----- Record factories -----------------------------------------------------

export function createVersionRecord({ author, role, stage, docType, version, fileName, fileUrl, note, block, keyDate }) {
  return {
    ...envelope(RECORD_TYPES.VERSION, { author, role }),
    stage,
    docType, // DOC_TYPES.REPORT | DOC_TYPES.DRAWINGS
    // A stage can hold more than one upload block (Stage 1 has both a Draft and
    // a Submission Design issue). Each block versions independently.
    block: block || 'submission', // 'draft' | 'submission'
    version, // e.g. D0, D1, SD1, R1, F1
    fileName,
    fileUrl,
    note: note || '',
    keyDate: keyDate || '', // the key date for this upload (submit / approval date etc.)
  };
}

export function createIncomingRecord({
  author,
  role,
  provider,
  channel,
  fileName,
  fileUrl,
  receivedDate,
  remark,
  mail,
  attachments,
}) {
  return {
    ...envelope(RECORD_TYPES.INCOMING, { author, role }),
    stage: STAGES.DESIGN,
    docType: DOC_TYPES.INCOMING,
    // Client / Consultant / Main Contractor / Site Team — or, for anything
    // logged through the Email tab, the company or department name itself.
    provider,
    channel: channel || '', // how it arrived: Whatsapp / Email / DMS / By Hand/USB / free text
    fileName,
    fileUrl,
    receivedDate: receivedDate || todayISO(),
    remark: remark || '', // optional free-text note for this material
    // Email tab only (SCL, 2026-12-20: one mail = one entry, one remark).
    // `mail` holds its headers, kept for duplicate checks and later lookup.
    // `attachments` are the files saved out of it, shown folded under the
    // mail: [{ fileName, fileUrl, originalName, size }]. They are not entries
    // of their own, so deleting the mail deletes them with it.
    ...(mail ? { mail } : {}),
    ...(attachments?.length ? { attachments } : {}),
  };
}

/** The header facts stored on a mail record. */
export const mailMeta = (m) => ({
  messageId: m.messageId || '',
  subject: m.subject || '',
  from: m.from || null,
  to: m.to || [],
  cc: m.cc || [],
  sentAt: m.sentAt || '',
  format: m.format || '',
});

export function createCommentRecord({ author, role, stage, source, channel, content, linkedVersion, attachments, authority, mail, issueDate }) {
  return {
    ...envelope(RECORD_TYPES.COMMENT, { author, role }),
    stage,
    source, // reviewer dept | 'Consultant' | 'Main Contractor' | 'MTR' | 'ICE' | 'Client' | authority code | free text
    authority: authority || null, // for Stage 3: BD/GEO/ICU/SCU
    channel: channel || '', // how it arrived (External Review): Whatsapp / Email / DMS / By Hand/USB / free text
    content,
    linkedVersion: linkedVersion || null, // version this comment targets
    attachments: attachments || [],
    // The day the commenter ISSUED it, which the user may correct. `timestamp`
    // is when it was entered here, and never changes (SCL, 2026-12-25).
    issueDate: issueDate || todayISO(),
    resolved: false,
    // Entered from an email (SCL, 2026-12-23): its headers, for the duplicate check.
    ...(mail ? { mail } : {}),
  };
}

export function createReplyRecord({ author, role, stage, commentId, content, linkedVersion, attachments, mail, replyDate }) {
  return {
    ...envelope(RECORD_TYPES.REPLY, { author, role }),
    stage,
    commentId, // the comment being answered
    content,
    linkedVersion: linkedVersion || null,
    attachments: attachments || [],
    replyDate: replyDate || todayISO(), // the day the reply was made; correctable
    ...(mail ? { mail } : {}), // entered from an email: its headers, for the duplicate check
  };
}

/**
 * The day a comment was issued or a reply made. Entries from before the date
 * fields existed fall back to the email's own date, then to the entry date.
 */
export const entryDate = (r) =>
  r?.issueDate || r?.replyDate || localDateOf(r?.mail?.sentAt) || localDateOf(r?.timestamp);

export function createCompletionRecord({ author, role, stage, date, note, status }) {
  return {
    ...envelope(RECORD_TYPES.COMPLETION, { author, role }),
    stage,
    date, // the recorded milestone date (YYYY-MM-DD)
    note: note || '',
    ...(status ? { status } : {}), // Stage 3 terminal status: Approved / Disapproval / Withdraw
  };
}

// The authority's decision. Stage 3 waits for one of these; the response then
// determines which documents follow and whether the package ends or resubmits.
export const AUTHORITY_OUTCOMES = ['Approval', 'Disapproval', 'Withdraw', 'Withdraw and Resubmit'];

export function createOutcomeRecord({ author, role, outcome, date, note }) {
  return {
    ...envelope(RECORD_TYPES.OUTCOME, { author, role }),
    stage: STAGES.AUTHORITY,
    outcome, // one of AUTHORITY_OUTCOMES
    date: date || todayISO(), // date the decision message was received
    note: note || '',
  };
}

// A re-submission to government: resets the wait for a fresh decision. Acts as a
// divider so earlier outcomes become history; all records are kept.
export function createResubmissionRecord({ author, role, date, note }) {
  return {
    ...envelope(RECORD_TYPES.RESUBMISSION, { author, role }),
    stage: STAGES.AUTHORITY,
    date: date || todayISO(), // the new "Date submitted to Government"
    note: note || '',
  };
}

export function createDeadlineChangeRecord({ author, role, previousDeadline, newDeadline, reason }) {
  return {
    ...envelope(RECORD_TYPES.DEADLINE_CHANGE, { author, role }),
    stage: STAGES.AUTHORITY,
    previousDeadline,
    newDeadline,
    reason, // MANDATORY — enforced by the 防呆 modal
  };
}

export function createApprovalRecord({ author, role, status, date, conditions, reportUrl, drawingsUrl }) {
  return {
    ...envelope(RECORD_TYPES.APPROVAL, { author, role }),
    stage: STAGES.AUTHORITY,
    status, // Approved / Approved with conditions / Withdraw and Resubmission / Disapproval
    date,
    conditions: conditions || '',
    reportUrl: reportUrl || null,
    drawingsUrl: drawingsUrl || null,
  };
}

export const APPROVAL_STATUSES = [
  'Approved',
  'Approved with conditions',
  'Withdraw and Resubmission',
  'Disapproval',
];
