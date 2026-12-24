import { format, parseISO } from 'date-fns';

// ---------------------------------------------------------------------------
// All dates in this system are LOCAL calendar dates (Asia/Hong_Kong in
// practice), never UTC instants. Using `toISOString().slice(0,10)` would shift
// the date back a day for the first 8 hours of every HK morning — on statutory
// deadlines that is a real, silent error. Everything goes through here instead.
// ---------------------------------------------------------------------------

/** Format a Date as a local YYYY-MM-DD calendar date. */
export const toISODate = (d) => format(typeof d === 'string' ? parseISO(d) : d, 'yyyy-MM-dd');

/** Today's local calendar date as YYYY-MM-DD. */
export const todayISO = () => toISODate(new Date());

/**
 * The local calendar date of an instant (an ISO timestamp, an email's Date
 * header), or '' when it cannot be read as one.
 */
export const localDateOf = (instant) => {
  if (!instant) return '';
  const d = new Date(instant);
  return Number.isNaN(d.getTime()) ? '' : toISODate(d);
};

/** Compact YYYYMMDD. */
export const todayCompact = () => format(new Date(), 'yyyyMMdd');

/**
 * Compact local date-time stamp for file names: YYYYMMDD-HHmmss.
 * Seconds matter — a busy submission can see several uploads in one minute and
 * the stamp is what keeps their file names unique.
 */
export const nowCompact = () => format(new Date(), 'yyyyMMdd-HHmmss');
