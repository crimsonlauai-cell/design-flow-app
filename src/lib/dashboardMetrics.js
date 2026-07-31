import { STAGES } from '../models/schema';
import { submissionStatus, finalStatusOf } from './submissionStatus';
import { daysRemaining } from './sla';
import { submissionKeyOf } from '../store/useStore';

// ---------------------------------------------------------------------------
// The management KPIs, derived from the same record streams the rest of the app
// reads. Nothing here is stored — a number that can drift from the records it
// claims to summarise is worse than no number.
// ---------------------------------------------------------------------------

/** Flatten every submission in every project into one list with its state. */
export function allSubmissions(projects, projectPackages, submissionStates) {
  const out = [];
  projects.forEach((project) => {
    const doc = projectPackages[project.id];
    if (!doc) return;
    (doc.packages || []).forEach((pkg) => {
      (doc.submissions?.[pkg.id] || []).forEach((sub) => {
        out.push({
          project,
          pkg,
          submission: sub,
          state: submissionStates[submissionKeyOf(project.id, pkg.id, sub.id)] || null,
        });
      });
    });
  });
  return out;
}

/**
 * Average conclusions per calendar month, measured from the first one to
 * now. Reported as 0.0 until something has actually concluded, rather than
 * dividing by a window nobody chose.
 */
function throughputPerMonth(concludedDates, now = new Date()) {
  if (!concludedDates.length) return '0.0';
  const first = concludedDates.map((d) => new Date(d)).sort((a, b) => a - b)[0];
  const months =
    (now.getFullYear() - first.getFullYear()) * 12 + (now.getMonth() - first.getMonth()) + 1;
  return (concludedDates.length / Math.max(months, 1)).toFixed(1);
}

/**
 * @returns {{activeProjects, concluded, approved, inProgress, overdue,
 *            dueSoon, throughput, byOutcome, total}}
 */
export function dashboardMetrics(projects, projectPackages, submissionStates, now = new Date()) {
  const rows = allSubmissions(projects, projectPackages, submissionStates);

  const concludedDates = [];
  const byOutcome = { Approved: 0, Disapproval: 0, Withdraw: 0 };
  let concluded = 0;
  let inProgress = 0;
  let overdue = 0;
  let dueSoon = 0;

  rows.forEach(({ state }) => {
    const status = submissionStatus(state);
    if (status.done) {
      concluded += 1;
      if (status.date) concludedDates.push(status.date);
      const outcome = finalStatusOf(state);
      if (outcome in byOutcome) byOutcome[outcome] += 1;
      return; // a concluded submission has no clock left to run
    }
    if (state) inProgress += 1;

    // Only a live Stage 3 submission can be overdue against the statutory date.
    const deadline = state?.deadline;
    if (!deadline) return;
    const left = daysRemaining(deadline, now);
    if (left === null) return;
    if (left < 0) overdue += 1;
    else if (left <= 7) dueSoon += 1;
  });

  return {
    activeProjects: projects.filter((p) => p.status === 'Active').length,
    total: rows.length,
    concluded,
    approved: byOutcome.Approved,
    inProgress,
    overdue,
    dueSoon,
    throughput: throughputPerMonth(concludedDates, now),
    byOutcome,
  };
}

/** Per-project roll-up for the project cards. */
export function projectSummary(project, projectPackages, submissionStates) {
  const rows = allSubmissions([project], projectPackages, submissionStates);
  let done = 0;
  let overdue = 0;
  rows.forEach(({ state }) => {
    if (submissionStatus(state).done) done += 1;
    else if (state?.deadline && (daysRemaining(state.deadline) ?? 0) < 0) overdue += 1;
  });
  return {
    packages: projectPackages[project.id]?.packages?.length ?? 0,
    submissions: rows.length,
    done,
    overdue,
    stage: STAGES.AUTHORITY, // reserved for a future per-stage breakdown
  };
}
