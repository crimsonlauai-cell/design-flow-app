import { RECORD_TYPES, STAGES } from '../models/schema';
import { allSubmissions } from './dashboardMetrics';
import { submissionStatus } from './submissionStatus';
import { daysRemaining, WARNING_DAYS } from './sla';

// ---------------------------------------------------------------------------
// Design Team calendar: every key date of every submission, flattened into one
// list of dated events. Derived from the same record streams as the dashboard —
// nothing is stored, so a date on the calendar can never disagree with the
// submission it came from.
//
// Two kinds of date live here and must never be confused:
//   - PLAN   (targets, statutory deadline): what is expected to happen.
//   - ACTUAL (completion nodes, re-submissions, outcomes): what did happen.
// ---------------------------------------------------------------------------

export const EVENT_KINDS = {
  TARGET_DRAFT: {
    key: 'targetDraft',
    label: 'Target Draft',
    zh: '目標初稿',
    plan: true,
    tone: 'sky',
  },
  SENT_CONSULTANT: {
    key: 'sentConsultant',
    label: 'Sent to Consultant',
    zh: '發出顧問',
    plan: false,
    tone: 'brand',
  },
  SUBMITTED: {
    key: 'submitted',
    label: 'Submitted to Gov.',
    zh: '入則',
    plan: false,
    tone: 'indigo',
  },
  RESUBMITTED: {
    key: 'resubmitted',
    label: 'Re-submitted',
    zh: '再入則',
    plan: false,
    tone: 'indigo',
  },
  DEADLINE: {
    key: 'deadline',
    label: 'Statutory Deadline',
    zh: '到期',
    plan: true,
    tone: 'red',
  },
  TARGET_APPROVAL: {
    key: 'targetApproval',
    label: 'Target Approval',
    zh: '目標批則',
    plan: true,
    tone: 'sky',
  },
  OUTCOME: {
    key: 'outcome',
    label: 'Authority Outcome',
    zh: '批則結果',
    plan: false,
    tone: 'green',
  },
};

export const KIND_LIST = Object.values(EVENT_KINDS);

const OUTCOME_TONE = { Approved: 'green', Disapproval: 'red', Withdraw: 'amber' };

/**
 * @returns {Array<{id, date, kind, tone, title, detail, project, pkg, submission,
 *                  href, overdue, dueSoon, done}>}
 */
export function calendarEvents(projects, projectPackages, submissionStates, now = new Date()) {
  const events = [];

  allSubmissions(projects, projectPackages, submissionStates).forEach(({ project, pkg, submission, state }) => {
    const status = submissionStatus(state);
    const base = {
      project,
      pkg,
      submission,
      done: status.done,
      href: `/project/${project.id}/package/${pkg.id}/submission/${submission.id}`,
      title: `${project.id} · ${pkg.name} · ${submission.name}`,
    };
    const push = (kind, date, extra = {}) => {
      if (!date) return;
      events.push({
        ...base,
        id: `${base.href}#${kind.key}#${date}#${events.length}`,
        date: String(date).slice(0, 10),
        kind,
        tone: kind.tone,
        ...extra,
      });
    };

    // Plan dates. A target still shows after the fact — target vs actual is the
    // delay signal — but a met plan is not flagged as overdue.
    push(EVENT_KINDS.TARGET_DRAFT, submission.targetDraftDate, {
      overdue: !state?.completion?.[STAGES.DESIGN] && isPast(submission.targetDraftDate, now),
    });
    push(EVENT_KINDS.TARGET_APPROVAL, submission.targetApprovalDate, {
      overdue: !status.done && isPast(submission.targetApprovalDate, now),
    });

    if (!state) return;

    // Actual dates from the completion nodes.
    push(EVENT_KINDS.SENT_CONSULTANT, state.completion?.[STAGES.DESIGN]);
    push(EVENT_KINDS.SUBMITTED, state.completion?.[STAGES.SUBMISSION]);
    (state.records || [])
      .filter((r) => r.type === RECORD_TYPES.RESUBMISSION)
      .forEach((r) => push(EVENT_KINDS.RESUBMITTED, r.date, { detail: r.note }));

    if (status.done) {
      push(EVENT_KINDS.OUTCOME, status.date, {
        tone: OUTCOME_TONE[status.outcome] || 'slate',
        detail: status.outcome || 'Concluded',
      });
      return; // a concluded submission has no statutory clock left
    }

    // The live statutory deadline — only while the authority still owes a reply.
    if (state.deadline) {
      const left = daysRemaining(state.deadline, now);
      push(EVENT_KINDS.DEADLINE, state.deadline, {
        overdue: left !== null && left < 0,
        dueSoon: left !== null && left >= 0 && left <= WARNING_DAYS,
        detail: left === null ? '' : left < 0 ? `${-left} days overdue` : left === 0 ? 'Due today' : `${left} days left`,
      });
    }
  });

  return events.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

function isPast(date, now) {
  const left = daysRemaining(date, now);
  return left !== null && left < 0;
}
