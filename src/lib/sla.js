import { addMonths, differenceInCalendarDays, parseISO } from 'date-fns';
import { slaMonthsFor } from '../models/schema';
import { toISODate } from './dates';

// ---------------------------------------------------------------------------
// Statutory SLA engine (Stage 3). Standard submission = 1 month; 1st submission
// or Major Amendment = 2 months, counted from the date submitted to government.
// ---------------------------------------------------------------------------

/** Days before the deadline at which the countdown starts warning. */
export const WARNING_DAYS = 7;

const toDate = (v) => (typeof v === 'string' ? parseISO(v) : v);

/**
 * Statutory due date = government submission date + the SLA window.
 * @param {string} submittedDate  YYYY-MM-DD, the Stage 2 completion node.
 * @param {Object} submission     Used to decide 1 vs 2 months.
 */
export function computeStatutoryDeadline(submittedDate, submission) {
  if (!submittedDate) return null;
  return toISODate(addMonths(toDate(submittedDate), slaMonthsFor(submission)));
}

/** Positive = days left; negative = days overdue. */
export function daysRemaining(deadline, today = new Date()) {
  if (!deadline) return null;
  return differenceInCalendarDays(toDate(deadline), toDate(toISODate(today)));
}

/** @returns {{ status:'none'|'ok'|'warning'|'overdue', days:number|null }} */
export function slaStatus(deadline, today = new Date()) {
  const days = daysRemaining(deadline, today);
  if (days === null) return { status: 'none', days: null };
  if (days < 0) return { status: 'overdue', days };
  if (days <= WARNING_DAYS) return { status: 'warning', days };
  return { status: 'ok', days };
}

/** Human countdown label for the Notice UI. */
export function countdownLabel(deadline, today = new Date()) {
  const { status, days } = slaStatus(deadline, today);
  if (status === 'none') return 'No deadline set';
  if (status === 'overdue') return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} OVERDUE`;
  if (days === 0) return 'Due today';
  return `${days} day${days === 1 ? '' : 's'} remaining`;
}
