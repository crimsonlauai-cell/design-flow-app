import { RECORD_TYPES, STAGES, STAGE_ORDER } from '../models/schema';

// ---------------------------------------------------------------------------
// Stage gating. The three Stages are strictly sequential: a Stage only opens
// once the previous Stage's completion node has recorded its date. Sub-steps
// *within* a Stage stay non-linear and may cycle freely — that is deliberately
// not modelled here.
// ---------------------------------------------------------------------------

export function isStageComplete(state, stage) {
  return !!state?.completion?.[stage];
}

export function isStageUnlocked(state, stage) {
  if (stage === STAGES.DESIGN) return true;
  const prev = STAGE_ORDER[STAGE_ORDER.indexOf(stage) - 1];
  return isStageComplete(state, prev);
}

/**
 * When the submission now with the authority went in: the latest re-submission,
 * else the Stage 2 date. The statutory deadline counts from this same day.
 */
export function lastSubmittedDate(state) {
  const again = (state?.records || [])
    .filter((r) => r.type === RECORD_TYPES.RESUBMISSION)
    .sort((a, b) => +new Date(b.timestamp) - +new Date(a.timestamp))[0];
  return again?.date || state?.completion?.[STAGES.SUBMISSION] || '';
}

/** The earliest Stage that has not yet been completed. */
export function currentStageOf(state) {
  for (const s of STAGE_ORDER) {
    if (!isStageComplete(state, s)) return s;
  }
  return STAGES.AUTHORITY;
}

/** 'complete' | 'active' | 'locked' */
export function stageStatus(state, stage) {
  if (isStageComplete(state, stage)) return 'complete';
  if (!isStageUnlocked(state, stage)) return 'locked';
  return 'active';
}

/**
 * A SUBMISSION is concluded once Stage 3 records its outcome date — whichever
 * outcome that was. Concluded is not the same as Approved (see CONTEXT.md), and
 * it is scoped to one submission: a Package is never "complete", it simply goes
 * on holding submissions.
 */
export function isSubmissionConcluded(state) {
  return isStageComplete(state, STAGES.AUTHORITY);
}
