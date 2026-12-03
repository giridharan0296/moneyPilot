// ----------------------------------------------------------------------------
// transactionInsights — the small read-out on the Money tab: one bar for each
// day of the period (each month for long periods), the biggest one and the
// average.
// ----------------------------------------------------------------------------

import { monthPeriodContaining, previousMonthPeriod } from './periodCalc';
import { getPeriodPrefs } from './periodPrefs';

// Periods longer than this get a bar per month instead of per day.
const MAX_DAILY_BARS = 62;
const MAX_MONTHLY_BARS = 24;

function localDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function bucketsBetween(start, endTime, unit) {
  const buckets = [];
  const d = unit === 'day'
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate())
    : new Date(start.getFullYear(), start.getMonth(), 1);
  while (d.getTime() < endTime) {
    buckets.push({ time: d.getTime(), amount: 0 });
    if (unit === 'day') d.setDate(d.getDate() + 1);
    else d.setMonth(d.getMonth() + 1);
  }
  return buckets;
}

/**
 * `amountOf` returns the base-currency amount of an item. `range` is the
 * selected period ({ start, end }); without one the bars span the first to
 * the last day with money. Days or months with nothing get a zero bar.
 * Returns null when no item has a positive amount.
 */
export function dailyHighlights(items, amountOf, { range = null, now = new Date() } = {}) {
  const entries = [];
  for (const item of items ?? []) {
    const day = localDay(item.createdAt);
    const amount = Number(amountOf(item)) || 0;
    if (!day || amount <= 0) continue;
    entries.push({ day, amount });
  }
  if (entries.length === 0) return null;

  let start;
  let endTime;
  if (range?.start && range?.end) {
    start = new Date(range.start);
    endTime = new Date(range.end).getTime();
  } else {
    const times = entries.map((entry) => entry.day.getTime());
    start = new Date(Math.min(...times));
    const last = new Date(Math.max(...times));
    endTime = new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1).getTime();
  }

  let unit = 'day';
  let bars = bucketsBetween(start, endTime, 'day');
  if (bars.length > MAX_DAILY_BARS) {
    unit = 'month';
    bars = bucketsBetween(start, endTime, 'month').slice(-MAX_MONTHLY_BARS);
  }

  const keyOf = (date) => (unit === 'day'
    ? date.getTime()
    : new Date(date.getFullYear(), date.getMonth(), 1).getTime());
  const byKey = new Map(bars.map((bar) => [bar.time, bar]));
  for (const entry of entries) {
    const bar = byKey.get(keyOf(entry.day));
    if (bar) bar.amount += entry.amount;
  }

  const total = bars.reduce((sum, bar) => sum + bar.amount, 0);
  if (total <= 0) return null;
  const biggest = bars.reduce((top, bar) => (bar.amount > top.amount ? bar : top), bars[0]);
  // Days still ahead in the period don't count towards the average.
  const elapsed = Math.max(1, bars.filter((bar) => bar.time <= now.getTime()).length);

  return { unit, bars, biggest, total, average: total / elapsed };
}

function sumBetween(items, amountOf, start, end) {
  let total = 0;
  for (const item of items ?? []) {
    const time = new Date(item.createdAt).getTime();
    if (Number.isNaN(time) || time < start || time >= end) continue;
    total += Number(amountOf(item)) || 0;
  }
  return total;
}

/** The last `count` month periods, oldest first: [{ key, label, amount }]. */
export function monthlySeries(items, amountOf, now = new Date(), count = 6) {
  const { monthStartDay } = getPeriodPrefs();
  const periods = [monthPeriodContaining(now, monthStartDay)];
  while (periods.length < count) periods.unshift(previousMonthPeriod(periods[0].start, monthStartDay));
  return periods.map(({ start, end }) => ({
    key: start.getTime(),
    label: start.toLocaleDateString(undefined, { month: 'short' }),
    amount: sumBetween(items, amountOf, start.getTime(), end.getTime()),
  }));
}

/**
 * A month period against the one before it. A month still in progress is
 * compared at the same point of the previous month. Null when the previous
 * month has nothing to compare with.
 */
export function compareWithPreviousMonth(items, amountOf, range, now = new Date()) {
  if (!range) return null;
  const previous = previousMonthPeriod(range.start, getPeriodPrefs().monthStartDay);
  const inProgress = now >= range.start && now < range.end;
  const elapsed = inProgress ? now.getTime() - range.start.getTime() : Infinity;
  const currentEnd = inProgress ? now.getTime() + 1 : range.end.getTime();
  const previousEnd = Math.min(previous.end.getTime(), previous.start.getTime() + elapsed + 1);
  const before = sumBetween(items, amountOf, previous.start.getTime(), previousEnd);
  if (before <= 0) return null;
  const current = sumBetween(items, amountOf, range.start.getTime(), currentEnd);
  return {
    percent: ((current - before) / before) * 100,
    prevLabel: previous.start.toLocaleDateString(undefined, { month: 'short' }),
  };
}
