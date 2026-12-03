// ----------------------------------------------------------------------------
// calendarGrid — date maths for the calendar sheet.
// ----------------------------------------------------------------------------

const FRIDAY = 5;
// Six weeks fit any month, so every month draws the same height.
const GRID_CELLS = 42;
const YEARS_BACK = 60;
const YEARS_AHEAD = 20;

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Whether a day is inside the limits. Times of day are ignored. */
export function isDayAllowed(date, minimumDate, maximumDate) {
  const day = startOfDay(date).getTime();
  if (minimumDate && day < startOfDay(minimumDate).getTime()) return false;
  if (maximumDate && day > startOfDay(maximumDate).getTime()) return false;
  return true;
}

/**
 * Days of a month with leading nulls so the first falls under its weekday,
 * padded with trailing nulls to six full weeks.
 */
export function monthGrid(year, month, weekStartDay = 1) {
  const lead = (new Date(year, month, 1).getDay() - weekStartDay + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = Array(lead).fill(null);
  for (let day = 1; day <= days; day += 1) cells.push(new Date(year, month, day));
  while (cells.length < GRID_CELLS) cells.push(null);
  return cells;
}

/** Years the year list offers: the limits' years, or a wide span around now. */
export function yearRange(minimumDate, maximumDate, now = new Date()) {
  const first = minimumDate ? minimumDate.getFullYear() : now.getFullYear() - YEARS_BACK;
  const last = maximumDate ? maximumDate.getFullYear() : now.getFullYear() + YEARS_AHEAD;
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
}

/**
 * The same day and month in another year. 29 Feb becomes 28 Feb in a common
 * year, and the result is pulled inside the limits.
 */
export function moveToYear(date, year, minimumDate, maximumDate) {
  const lastDay = new Date(year, date.getMonth() + 1, 0).getDate();
  const moved = new Date(year, date.getMonth(), Math.min(date.getDate(), lastDay));
  if (minimumDate && moved < startOfDay(minimumDate)) return startOfDay(minimumDate);
  if (maximumDate && moved > startOfDay(maximumDate)) return startOfDay(maximumDate);
  return moved;
}

/** Short weekday names starting from the user's first day of the week. */
export function weekdayLabels(weekStartDay = 1) {
  // 4 Jan 2026 is a Sunday.
  return Array.from({ length: 7 }, (_, i) => new Date(2026, 0, 4 + ((weekStartDay + i) % 7))
    .toLocaleDateString(undefined, { weekday: 'short' }));
}

function daysBefore(date, count) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - count);
}

/**
 * Shortcut days, kept only when they are selectable. "Last Friday" is at least
 * two days back, so it never repeats Today or Yesterday.
 */
export function quickDays(now, minimumDate, maximumDate) {
  const back = ((now.getDay() - FRIDAY + 7) % 7);
  const fridayGap = back < 2 ? back + 7 : back;
  return [
    { key: 'today', label: 'Today', date: startOfDay(now) },
    { key: 'yesterday', label: 'Yesterday', date: daysBefore(now, 1) },
    { key: 'friday', label: 'Last Friday', date: daysBefore(now, fridayGap) },
  ].filter((item) => isDayAllowed(item.date, minimumDate, maximumDate));
}
