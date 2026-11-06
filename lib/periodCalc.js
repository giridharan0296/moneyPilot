// ----------------------------------------------------------------------------
// periodCalc — week and month boundaries for a chosen "week starts on" day and
// "month starts on" date. Pure functions, no storage, so they are easy to test.
//
//   weekStartDay   0 = Sunday ... 6 = Saturday   (default Monday = 1)
//   monthStartDay  1 ... 28 (default 1; capped at 28 so every month has it)
//
// A month period belongs to the calendar month it STARTS in: with a start day
// of 25, "January" runs 25 Jan up to (not including) 25 Feb.
// ----------------------------------------------------------------------------

export const DEFAULT_WEEK_START_DAY = 1;
export const DEFAULT_MONTH_START_DAY = 1;
export const MAX_MONTH_START_DAY = 28;

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function clampWeekStartDay(value) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 0 && n <= 6 ? n : DEFAULT_WEEK_START_DAY;
}

export function clampMonthStartDay(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_MONTH_START_DAY;
  return Math.min(MAX_MONTH_START_DAY, Math.max(1, n));
}

/** Midnight at the start of the week containing `date`. */
export function weekStartOf(date, weekStartDay = DEFAULT_WEEK_START_DAY) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  const back = (d.getDay() - clampWeekStartDay(weekStartDay) + 7) % 7;
  d.setDate(d.getDate() - back);
  return d;
}

/** [start, end) of the month period that starts in calendar month (year, month). */
export function monthPeriod(year, month, monthStartDay = DEFAULT_MONTH_START_DAY) {
  const day = clampMonthStartDay(monthStartDay);
  return {
    start: new Date(year, month, day),
    end: new Date(year, month + 1, day),
  };
}

/** Which (year, month) period contains `date`? */
export function monthPeriodKeyContaining(date, monthStartDay = DEFAULT_MONTH_START_DAY) {
  const d = new Date(date);
  const day = clampMonthStartDay(monthStartDay);
  const shifted = d.getDate() >= day
    ? new Date(d.getFullYear(), d.getMonth(), 1)
    : new Date(d.getFullYear(), d.getMonth() - 1, 1);
  return { year: shifted.getFullYear(), month: shifted.getMonth() };
}

/** The month period that contains `date`, as { start, end, year, month }. */
export function monthPeriodContaining(date, monthStartDay = DEFAULT_MONTH_START_DAY) {
  const { year, month } = monthPeriodKeyContaining(date, monthStartDay);
  return { year, month, ...monthPeriod(year, month, monthStartDay) };
}

/** The month period before the one containing `date`. */
export function previousMonthPeriod(date, monthStartDay = DEFAULT_MONTH_START_DAY) {
  const { year, month } = monthPeriodKeyContaining(date, monthStartDay);
  return { year, month: month - 1, ...monthPeriod(year, month - 1, monthStartDay) };
}

/** "25 Jan – 24 Feb" for a [start, end) period. */
export function formatPeriodRange(start, end, locale) {
  const last = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const opts = { day: 'numeric', month: 'short' };
  return `${start.toLocaleDateString(locale, opts)} – ${last.toLocaleDateString(locale, opts)}`;
}

// Whole calendar days from `a` to `b` (local dates), safe across DST changes.
export function calendarDaysBetween(a, b) {
  const utc = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((utc(b) - utc(a)) / 86400000);
}

/**
 * Where `now` sits in its month period, and the period before it.
 *
 *   cur, prev       { start, end, year, month }
 *   daysInPeriod    length of the current period in days
 *   elapsedDays     1 on the first day of the period
 *   daysLeft        days after today until the period ends
 *   prevDays        length of the previous period in days
 */
export function monthProgress(now, monthStartDay = DEFAULT_MONTH_START_DAY) {
  const cur = monthPeriodContaining(now, monthStartDay);
  const prev = previousMonthPeriod(now, monthStartDay);
  const daysInPeriod = calendarDaysBetween(cur.start, cur.end);
  const elapsedDays = calendarDaysBetween(cur.start, now) + 1;
  return {
    cur,
    prev,
    daysInPeriod,
    elapsedDays,
    daysLeft: Math.max(0, daysInPeriod - elapsedDays),
    prevDays: calendarDaysBetween(prev.start, prev.end),
  };
}
