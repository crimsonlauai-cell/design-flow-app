import { STAGES, STAGE_ORDER } from '../models/schema';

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
