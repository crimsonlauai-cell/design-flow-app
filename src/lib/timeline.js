import { RECORD_TYPES, STAGE_ORDER, entryDate } from '../models/schema';
import { submissionStatus } from './submissionStatus';
import { todayISO } from './dates';

// ---------------------------------------------------------------------------
// The Dashboard timeline: one line per submission, a bar per stage, and the
// comments and replies as marks (SCL, 2026-12-25). Derived from the records;
// nothing is stored.
//
//   Stage 1   Start Date            → sent to consultant
//   Stage 2   sent to consultant    → submitted to the authority
//   Stage 3   submitted             → outcome
//
// A stage still running ends at today.
// ---------------------------------------------------------------------------

const DAY = 86400000;
/** Calendar day → day number. UTC on both sides, so no timezone can shift it. */
export const dayNo = (iso) => Math.round(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY);
const isoOf = (n) => new Date(n * DAY).toISOString().slice(0, 10);

/** One submission → its bars and comment pairs. */
export function timelineRow(row, today = todayISO()) {
  const { state, submission } = row;
  const status = submissionStatus(state);
  const done = state?.completion || {};
  const live = !status.done;

  const bars = [];
  let from = submission.startDate || '';
  STAGE_ORDER.forEach((stage) => {
    const end = done[stage] || '';
    const running = !end && (stage === 1 || !!done[stage - 1]);
    if (end || running) {
      const to = end || today;
      if (from) bars.push({ stage, from: from < to ? from : to, to, running });
      // Finished, but nobody knows when it began: a point, not a made-up length.
      else if (end) bars.push({ stage, from: end, to: end, running: false, noStart: true });
    }
    from = end;
  });

  const replies = {};
  const comments = [];
  (state?.records || [])
    .filter((r) => !r.flaggedForCleanup)
    .forEach((r) => {
      if (r.type === RECORD_TYPES.COMMENT) comments.push(r);
      if (r.type === RECORD_TYPES.REPLY) (replies[r.commentId] ||= []).push(entryDate(r));
    });
  const pairs = comments
    .map((c) => {
      const answered = (replies[c.id] || []).filter(Boolean).sort();
      return {
        id: c.id,
        source: c.source,
        text: String(c.content || '').split('\n').find((l) => l.trim()) || '',
        from: entryDate(c),
        // The first reply is what answers the comment.
        to: answered[0] || (live ? today : status.date || today),
        answered: answered.length > 0,
      };
    })
    .filter((p) => p.from)
    .sort((a, b) => a.from.localeCompare(b.from));

  const dates = [...bars.flatMap((b) => [b.from, b.to]), ...pairs.flatMap((p) => [p.from, p.to])];
  return {
    ...row,
    status,
    live,
    bars,
    pairs,
    unanswered: live ? pairs.filter((p) => !p.answered).length : 0,
    noStart: !submission.startDate,
    first: bars[0]?.from || dates.sort()[0] || '9999-12-31',
    dates,
  };
}

/** Rows by project, earliest first; completed projects always last. */
export function timelineGroups(rows, projectPackages) {
  const groups = new Map();
  rows.forEach((r) => {
    if (!groups.has(r.project.id)) {
      groups.set(r.project.id, { project: r.project, closed: !!projectPackages[r.project.id]?.closed, rows: [] });
    }
    groups.get(r.project.id).rows.push(r);
  });
  const list = [...groups.values()];
  list.forEach((g) => {
    g.rows.sort((a, b) => a.first.localeCompare(b.first));
    g.first = g.rows[0].first;
  });
  return list.sort((a, b) => a.closed - b.closed || a.first.localeCompare(b.first));
}

/** The date range to draw, always reaching today, with month ticks to fit. */
export function timelineScale(rows, today = todayISO()) {
  const days = [...rows.flatMap((r) => r.dates), today].map(dayNo).filter(Number.isFinite);
  const min = Math.min(...days);
  const max = Math.max(...days);
  const pad = Math.max(3, Math.round((max - min) * 0.02));
  const lo = min - pad;
  const hi = max + pad;
  const x = (iso) => ((dayNo(iso) - lo) / (hi - lo)) * 100;

  const [y0, m0] = isoOf(lo).split('-').map(Number);
  const [y1, m1] = isoOf(hi).split('-').map(Number);
  const months = (y1 - y0) * 12 + (m1 - m0);
  const step = [1, 2, 3, 6, 12].find((s) => months / s <= 8) || Math.ceil(months / 8);
  const ticks = [];
  for (let i = 0; i <= months; i += 1) {
    const m = m0 - 1 + i;
    if (m % step === 0) {
      const iso = `${y0 + Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-01`;
      const at = x(iso);
      if (at >= 0 && at <= 97) ticks.push({ iso, at });
    }
  }
  return { x, ticks, today: x(today) };
}

/** Marks too close to tell apart become one, with a count. */
export function clusterPairs(pairs, x, gap = 3) {
  const out = [];
  pairs.forEach((p) => {
    const at = x(p.from);
    const last = out[out.length - 1];
    if (last && at - last.at < gap) {
      last.items.push(p);
      if (p.to > last.to) last.to = p.to;
      last.answered = last.answered && p.answered;
    } else out.push({ at, to: p.to, answered: p.answered, items: [p] });
  });
  return out;
}
