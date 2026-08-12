import { STAGES, STAGE_ORDER } from '../models/schema';
import { submissionStatus, finalStatusOf } from './submissionStatus';
import { currentStageOf } from './stageMachine';
import { daysRemaining } from './sla';
import { toISODate } from './dates';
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
 * Conclusions grouped by the calendar month and year they happened in.
 *
 * Deliberately NOT an all-time average. One busy month two years ago props an
 * average up indefinitely, so it stops answering the only question worth asking
 * of a throughput figure: is this month better or worse than the last?
 *
 * Grouped on the local calendar date the submission concluded on — the date the
 * authority's decision carries, never the moment somebody typed it in.
 */
function groupConclusions(dates, now = new Date()) {
  const nowKey = toISODate(now); // YYYY-MM-DD, local
  const thisMonth = nowKey.slice(0, 7);
  const thisYear = nowKey.slice(0, 4);

  const byMonth = {};
  const byYear = {};
  dates.forEach((d) => {
    if (!d) return;
    const ym = String(d).slice(0, 7);
    const y = String(d).slice(0, 4);
    byMonth[ym] = (byMonth[ym] || 0) + 1;
    byYear[y] = (byYear[y] || 0) + 1;
  });

  // The last 12 months INCLUDING the empty ones. A month with nothing concluded
  // is a fact about the month, not a gap in the chart. Twelve rather than six
  // so a full year is visible without switching view.
  const months = [];
  const cursor = new Date(now.getFullYear(), now.getMonth(), 1);
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(cursor.getFullYear(), cursor.getMonth() - i, 1);
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ ym, label: ym.slice(2).replace('-', '/'), n: byMonth[ym] || 0 });
  }

  return {
    thisMonth: byMonth[thisMonth] || 0,
    thisYear: byYear[thisYear] || 0,
    months,
    all: dates.filter(Boolean).length,
    // Oldest first, so the yearly chart reads left to right like the monthly
    // one. Only years that actually contain something — unlike months, a gap
    // year between 2019 and 2025 says nothing anyone needs.
    years: Object.entries(byYear)
      .map(([year, n]) => ({ year, label: year.slice(2), n }))
      .sort((a, b) => a.year.localeCompare(b.year)),
  };
}

/**
 * @returns {{activeProjects, concluded, approved, inProgress, overdue,
 *            dueSoon, byStage, conclusions, byOutcome, total}}
 */
export function dashboardMetrics(projects, projectPackages, submissionStates, now = new Date()) {
  const rows = allSubmissions(projects, projectPackages, submissionStates);

  const concludedDates = [];
  const byOutcome = { Approved: 0, Disapproval: 0, Withdraw: 0 };
  let concluded = 0;
  let inProgress = 0;
  let overdue = 0;
  let dueSoon = 0;
  // Where the live work is sitting right now. Only submissions that have NOT
  // concluded count — a finished one is not waiting on anybody.
  const byStage = STAGE_ORDER.reduce((acc, st) => ({ ...acc, [st]: 0 }), {});

  rows.forEach(({ state }) => {
    const status = submissionStatus(state);
    if (status.done) {
      concluded += 1;
      if (status.date) concludedDates.push(status.date);
      const outcome = finalStatusOf(state);
      if (outcome in byOutcome) byOutcome[outcome] += 1;
      return; // a concluded submission has no clock left to run
    }
    if (state) {
      inProgress += 1;
      const stage = currentStageOf(state);
      if (stage in byStage) byStage[stage] += 1;
    }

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
    concluded, // all time — the running total, kept as context
    approved: byOutcome.Approved,
    inProgress,
    byStage,
    overdue,
    dueSoon,
    conclusions: groupConclusions(concludedDates, now),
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
