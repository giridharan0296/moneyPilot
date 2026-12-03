// ----------------------------------------------------------------------------
// reportPeriods — period presets and year-on-year comparisons for Reports.
//
// Pure helpers, kept apart from lib/reports.js because they decide WHICH
// window to look at and how two windows compare, not how to total one.
// ----------------------------------------------------------------------------

import { financialYearStartYear } from './financialYear';
import { monthPeriod, monthPeriodKeyContaining } from './periodCalc';

export const REPORT_PRESETS = [
  { key: 'month',  label: 'Month',      rangeLabel: 'This month' },
  { key: '3m',     label: '3 months',   rangeLabel: 'Last 3 months',  months: 3 },
  { key: '12m',    label: '12 months',  rangeLabel: 'Last 12 months', months: 12 },
  { key: 'fy',     label: 'FY',         rangeLabel: 'This financial year' },
  { key: 'custom', label: 'Custom' },
];

/**
 * [start, end) of a preset: whole month periods ending with the current one,
 * or for 'fy' the whole current financial year, 1 Apr to 31 Mar.
 */
export function presetRange(key, now = new Date(), monthStartDay) {
  if (key === 'fy') {
    const startYear = financialYearStartYear(now);
    return { start: new Date(startYear, 3, 1), end: new Date(startYear + 1, 3, 1) };
  }
  const months = REPORT_PRESETS.find((p) => p.key === key)?.months ?? 1;
  const { year, month } = monthPeriodKeyContaining(now, monthStartDay);
  return {
    start: monthPeriod(year, month - (months - 1), monthStartDay).start,
    end: monthPeriod(year, month, monthStartDay).end,
  };
}

/** Rows inside a [start, end) range. A null range means "everything". */
export function filterToRange(items, range) {
  if (!range) return items;
  return items.filter((item) => {
    const date = new Date(item.createdAt);
    return date >= range.start && date < range.end;
  });
}

function yearEarlier(date) {
  const d = new Date(date);
  d.setFullYear(d.getFullYear() - 1);
  return d;
}

/**
 * The same window one year earlier, for a like-for-like comparison: a window
 * that is still running stops at `now`, so a part-finished period is never
 * measured against a complete one. Null when there is no window to shift.
 */
export function previousYearRange(range, now = new Date()) {
  if (!range) return null;
  const end = range.end > now ? now : range.end;
  return { start: yearEarlier(range.start), end: yearEarlier(end) };
}

function changePercent(value, previous) {
  if (!(previous > 0)) return null;
  // `+ 0` turns a -0 from a small drop into a plain zero.
  return Math.round(((value - previous) / previous) * 100) + 0;
}

/**
 * Join this period's breakdown rows with last year's (both from spendByGroup)
 * and fold the tail into "Everything else". `changePct` is null when the group
 * had no spending last year, so a brand-new category shows no fake percentage.
 */
export function compareGroups(currentRows, previousRows, { keep = 4 } = {}) {
  const previousById = new Map(previousRows.map((r) => [r.categoryId, r.value]));
  const toRow = (row) => ({
    key: row.categoryId,
    label: row.label,
    color: row.color,
    value: row.value,
    changePct: changePercent(row.value, previousById.get(row.categoryId) ?? 0),
  });
  // One leftover row is more useful under its own name.
  if (currentRows.length <= keep + 1) return currentRows.map(toRow);

  const kept = currentRows.slice(0, keep);
  const keptIds = new Set(kept.map((r) => r.categoryId));
  const restValue = currentRows.slice(keep).reduce((sum, r) => sum + r.value, 0);
  const restPrevious = previousRows
    .filter((r) => !keptIds.has(r.categoryId))
    .reduce((sum, r) => sum + r.value, 0);
  return [
    ...kept.map(toRow),
    {
      key: '__everything_else__',
      label: 'Everything else',
      color: null,
      value: restValue,
      changePct: changePercent(restValue, restPrevious),
    },
  ];
}

function joinWithAnd(names) {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function monthName(bucket) {
  return new Date(bucket.year, bucket.month, 1).toLocaleDateString(undefined, { month: 'long' });
}

// Early in a month the pace is too noisy to project (rent lands on day one).
const PROJECTION_MIN_DAY = 15;
const NOTABLE_SHARE = 0.1;

/**
 * One or two plain sentences about the monthlyTotals() buckets: which months
 * ran high, and how the current month compares with the months before it.
 * Empty when there is too little history to say anything honest.
 */
export function spendingTrendNote(months, now = new Date()) {
  if (!months?.length) return '';
  const current = months[months.length - 1];
  const past = months.slice(0, -1).filter((m) => m.expense > 0);
  if (past.length < 3) return '';

  const average = past.reduce((sum, m) => sum + m.expense, 0) / past.length;
  const peaks = past
    .filter((m) => m.expense > average * (1 + NOTABLE_SHARE))
    .sort((a, b) => b.expense - a.expense)
    .slice(0, 2)
    .sort((a, b) => a.ym.localeCompare(b.ym));
  const sentences = [
    peaks.length > 0
      ? `Spending peaked in ${joinWithAnd(peaks.map(monthName))}.`
      : 'Spending has been steady.',
  ];

  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const projected = (current.expense / now.getDate()) * daysInMonth;
  const name = monthName(current);
  if (current.expense > average * (1 + NOTABLE_SHARE)) {
    sentences.push(`${name} is already above average.`);
  } else if (now.getDate() >= PROJECTION_MIN_DAY) {
    if (projected > average * (1 + NOTABLE_SHARE)) {
      sentences.push(`${name} is on course to be above average.`);
    } else if (projected < average * (1 - NOTABLE_SHARE)) {
      sentences.push(`${name} is on course to be below average.`);
    }
  }
  return sentences.join(' ');
}

// ---------- Income and spending bars for any period -------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

function addDays(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

function addMonths(date, months) {
  return new Date(date.getFullYear(), date.getMonth() + months, date.getDate());
}

// The bar size for a period, chosen so a phone shows at most ~16 bars:
// days up to two weeks, weeks up to ~3 months, months up to 16 months,
// quarters up to 4 years, then years.
function unitFor(range) {
  const days = Math.round((range.end - range.start) / DAY_MS);
  if (days <= 14) return 'day';
  if (days <= 100) return 'week';
  if (days <= 488) return 'month';
  if (days <= 1461) return 'quarter';
  return 'year';
}

const STEP = {
  day: (d) => addDays(d, 1),
  week: (d) => addDays(d, 7),
  month: (d) => addMonths(d, 1),
  quarter: (d) => addMonths(d, 3),
  year: (d) => addMonths(d, 12),
};

function bucketLabel(unit, start) {
  if (unit === 'day' || unit === 'week') return String(start.getDate());
  if (unit === 'month') return start.toLocaleDateString(undefined, { month: 'short' }).charAt(0);
  if (unit === 'quarter') return `Q${Math.floor(start.getMonth() / 3) + 1}`;
  return `'${String(start.getFullYear()).slice(-2)}`;
}

export const PERIOD_UNIT_NOTE = {
  day: 'Each bar is a day.',
  week: 'Each bar is a week, labelled with its first day.',
  month: 'Each bar is a month.',
  quarter: 'Each bar is a quarter.',
  year: 'Each bar is a year.',
};

/**
 * Income and spending bars across a [start, end) range, for the Reports
 * chart: `{ unit, buckets }`, each bucket `{ key, label, start, end, income,
 * expense, current }`. The last bucket is cut at the range's end. Month
 * buckets also carry `ym`, `year` and `month`, so spendingTrendNote() can
 * read them. Amounts are taken as they are (convert to base currency first).
 */
export function periodTotals(expenses = [], income = [], range, now = new Date()) {
  if (!range?.start || !range?.end || !(range.end > range.start)) return { unit: 'month', buckets: [] };
  const unit = unitFor(range);
  const buckets = [];
  for (let start = new Date(range.start); start < range.end;) {
    const next = STEP[unit](start);
    const end = next < range.end ? next : new Date(range.end);
    buckets.push({
      key: start.toISOString(),
      label: bucketLabel(unit, start),
      start,
      end,
      income: 0,
      expense: 0,
      current: now >= start && now < end,
      ...(unit === 'month'
        ? { ym: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`, year: start.getFullYear(), month: start.getMonth() }
        : {}),
    });
    start = next;
  }

  const add = (list, field) => {
    for (const item of list) {
      const date = new Date(item.createdAt);
      if (Number.isNaN(date.getTime()) || date < range.start || date >= range.end) continue;
      const bucket = buckets.find((b) => date >= b.start && date < b.end);
      if (bucket) bucket[field] += Number(item.amount) || 0;
    }
  };
  add(income, 'income');
  add(expenses, 'expense');
  return { unit, buckets };
}
