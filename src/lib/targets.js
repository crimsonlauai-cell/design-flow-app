import { RECORD_TYPES, STAGES } from '../models/schema';
import { finalStatusOf } from './submissionStatus';
import { toISODate } from './dates';

// ---------------------------------------------------------------------------
// The two dates a submission is actually measured against.
//
// A submission passes three stages, but only two moments are promised to
// anybody: the Draft Design going up (ours to control) and the authority
// approving (what the whole exercise is for). Being issued to the consultant
// and being submitted to the authority are recorded as facts — real dates, no
// target, no slip — because nobody commits to them separately.
//
// Both figures are derived from the record stream, never stored. A slip that
// can drift from the records it claims to describe is worse than none.
// ---------------------------------------------------------------------------

/** Whole days between two YYYY-MM-DD dates. Positive = late. */
function slip(actual, target) {
  if (!actual || !target) return null;
  return Math.round((new Date(actual) - new Date(target)) / 86400000);
}

/** The date a record stands for: the key date the user gave, else when it was filed. */
const recordDate = (r) => r.keyDate || (r.timestamp ? toISODate(new Date(r.timestamp)) : '');

/**
 * Draft Design delivery.
 *
 * Measured against the FIRST draft uploaded, not the latest. The target asks
 * when the design team delivers a draft; later revisions are the review doing
 * its job, and counting them would make every round of comments look like a
 * missed deadline.
 */
export function draftProgress(submission, state, today = new Date()) {
  const target = submission?.targetDraftDate || '';
  const drafts = (state?.records || [])
    .filter(
      (r) => r.type === RECORD_TYPES.VERSION && r.stage === STAGES.DESIGN && r.block === 'draft'
    )
    .map(recordDate)
    .filter(Boolean)
    .sort();

  const actual = drafts[0] || '';
  return {
    target,
    actual,
    delivered: !!actual,
    slipDays: slip(actual, target),
    // Nothing delivered yet: days still in hand, or already past.
    daysLeft: !actual && target ? -slip(toISODate(today), target) : null,
  };
}

/**
 * Approval against the target.
 *
 * ONLY an Approval counts as meeting it. A disapproval or a withdrawal ends the
 * submission without the thing it was for, so the target is simply not met —
 * reporting a disapproval as "on time" would be the wrong answer to the
 * question anyone is asking.
 */
export function approvalProgress(submission, state, today = new Date()) {
  const target = submission?.targetApprovalDate || '';
  const outcome = finalStatusOf(state);
  const concludedOn = state?.completion?.[STAGES.AUTHORITY] || '';
  const approved = outcome === 'Approved';

  return {
    target,
    outcome,
    concluded: !!outcome,
    approved,
    actual: approved ? concludedOn : '',
    slipDays: approved ? slip(concludedOn, target) : null,
    // Concluded on anything else: the target was not met, and no number of days
    // describes that honestly.
    missed: !!outcome && !approved,
    daysLeft: !outcome && target ? -slip(toISODate(today), target) : null,
  };
}

/** "3 days late" / "on target" / "2 days early" — one phrasing, used everywhere. */
export function slipLabel(days) {
  if (days === null || days === undefined) return '';
  if (days === 0) return 'on target';
  return days > 0 ? `${days} day${days === 1 ? '' : 's'} late` : `${-days} day${days === -1 ? '' : 's'} early`;
}
