import { RECORD_TYPES, STAGES } from '../models/schema';
import { currentStageOf, isSubmissionConcluded } from './stageMachine';

// ---------------------------------------------------------------------------
// One derived answer to "where does this submission stand?", shared by the
// project board and the Stage 3 deadline panel so a concluded submission reads
// the same everywhere. Derived from the record stream — never stored.
//
// Vocabulary is CONTEXT.md's: a submission is APPROVED only when the authority
// granted approval, and CONCLUDED when it reached any terminal outcome. The two
// are not the same, so nothing here may treat "finished" as "approved".
// ---------------------------------------------------------------------------

/** Terminal outcome of a concluded submission: Approved / Disapproval / Withdraw. */
export function finalStatusOf(state) {
  const rec = (state?.records || []).find(
    (r) => r.type === RECORD_TYPES.COMPLETION && r.stage === STAGES.AUTHORITY
  );
  // No assumed default: a completion recorded without an outcome is an unknown
  // outcome, not an approval. Claiming approval the authority never gave is the
  // one error this file must never make.
  return rec?.status || null;
}

const FINAL_TONE = { Approved: 'green', Disapproval: 'red', Withdraw: 'amber' };

/**
 * @returns {{ label:string, tone:string, done:boolean, approved:boolean,
 *             outcome:string|null, date?:string, stage?:number }}
 */
export function submissionStatus(state, unreadable = false) {
  // "We could not read this" is an answer of its own. Falling through to the
  // Stage 1 default would claim the submission never progressed.
  if (unreadable) {
    return {
      label: 'Not loaded',
      tone: 'amber',
      done: false,
      approved: false,
      outcome: null,
      unreadable: true,
    };
  }
  if (!state || !state.records) {
    return { label: 'Not started', tone: 'slate', done: false, approved: false, outcome: null };
  }
  if (isSubmissionConcluded(state)) {
    const outcome = finalStatusOf(state);
    return {
      // An outcome that was never recorded still reads as concluded — just not
      // as approved.
      label: outcome || 'Concluded',
      tone: outcome ? FINAL_TONE[outcome] || 'slate' : 'slate',
      done: true,
      approved: outcome === 'Approved',
      outcome,
      date: state.completion?.[STAGES.AUTHORITY] || '',
    };
  }
  const stage = currentStageOf(state);
  return {
    label: `Stage ${stage} in progress`,
    tone: 'blue',
    done: false,
    approved: false,
    outcome: null,
    stage,
  };
}
