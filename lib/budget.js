// ----------------------------------------------------------------------------
// budget.js — pure utility functions for period math + progress computation.
//
// Keeping these outside the React tree makes them easy to test and reuse
// (Dashboard summary chip, BudgetScreen main list, notifications later).
//
// A "budget" is:
//   {
//     id:         'bud_<ts>',
//     categoryId: 'food' | null,          // null = overall (all expenses)
//     subCategoryId: 'food_groceries' | null, // null = whole category
//     amount:     5000,                    // limit for one PERIOD
//     period:     'monthly' | 'weekly' | 'yearly',
//     createdAt:  ISO string,
//     active:     boolean,
//     amountHistory: [{ amount, from: ISO }], // each limit and when it began
//   }
//
// Only ONE budget per (category, subCategory, period) at a time — enforced
// in the context. The overall (categoryId: null) budget is separate and can
// coexist with per-category budgets.
// ----------------------------------------------------------------------------

import { formatPeriodRange, monthPeriodContaining, previousMonthPeriod, weekStartOf } from './periodCalc';
import { getPeriodPrefs } from './periodPrefs';
import { baseAmountOf } from './currency';

// ----------------------------------------------------------------------------
// Period bounds. Returns [start, end) — the range currently in force for
// the given period, anchored at today.
//   - monthly: the month period containing today (1st to 1st by default;
//              the user can choose another start date)
//   - weekly:  the week containing today (Monday by default; user's choice)
//   - yearly:  Jan 1 → Jan 1 next year
// ----------------------------------------------------------------------------
export function currentPeriodRange(period, now = new Date()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);

  const { weekStartDay, monthStartDay } = getPeriodPrefs();

  if (period === 'monthly') {
    const { start, end } = monthPeriodContaining(d, monthStartDay);
    return { start, end };
  }

  if (period === 'weekly') {
    const start = weekStartOf(d, weekStartDay);
    const end = new Date(start);
    end.setDate(start.getDate() + 7);
    return { start, end };
  }

  if (period === 'yearly') {
    const start = new Date(d.getFullYear(), 0, 1);
    const end = new Date(d.getFullYear() + 1, 0, 1);
    return { start, end };
  }

  // Fallback: month.
  const { start, end } = monthPeriodContaining(d, monthStartDay);
  return { start, end };
}

// Human-readable label for the current period. Used in the budget row so
// the user immediately knows what timeframe they're looking at.
export function currentPeriodLabel(period, now = new Date()) {
  const { start, end } = currentPeriodRange(period, now);
  if (period === 'monthly') {
    // A custom start date spans two calendar months, so show the dates.
    if (start.getDate() !== 1) return formatPeriodRange(start, end);
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  if (period === 'weekly') {
    const opts = { day: 'numeric', month: 'short' };
    // Step back by calendar day, not 24h: on a DST change the week's last day
    // is 23h/25h long and `end - 24h` would land on the wrong date.
    const endInclusive = new Date(end);
    endInclusive.setDate(endInclusive.getDate() - 1);
    return `${start.toLocaleDateString(undefined, opts)} – ${endInclusive.toLocaleDateString(undefined, opts)}`;
  }
  if (period === 'yearly') {
    return String(start.getFullYear());
  }
  return '';
}

export function periodLabel(period) {
  return { monthly: 'Monthly', weekly: 'Weekly', yearly: 'Yearly' }[period] ?? period;
}

// ----------------------------------------------------------------------------
// spendForBudget — sums expense transactions that match this budget for the
// current period.
//   - if budget.categoryId is null → sum ALL expenses in the period.
//   - otherwise → sum expenses whose categoryId matches.
//   - if budget.subCategoryId is set → only that sub-category counts.
//
// Expenses tagged to the parent category but with no sub-category do NOT
// count toward a sub-category budget — only the category-level budget.
// ----------------------------------------------------------------------------
export function spendForBudget(budget, expenses, now = new Date()) {
  if (!budget || !Array.isArray(expenses)) return 0;
  const { start, end } = currentPeriodRange(budget.period, now);
  let total = 0;
  for (const tx of expenses) {
    const d = new Date(tx.createdAt);
    // An unparseable date compares false against both bounds, so without this
    // guard it would be counted in every period.
    if (Number.isNaN(d.getTime()) || d < start || d >= end) continue;
    if (budget.categoryId && tx.categoryId !== budget.categoryId) continue;
    if (budget.subCategoryId && tx.subCategoryId !== budget.subCategoryId) continue;
    total += Number(tx.amount) || 0;
  }
  return total;
}

/** Base-currency spending last month for a category, sub-category or overall. */
export function spentLastMonth({ categoryId, subCategoryId }, expenses, now = new Date()) {
  const { start, end } = previousMonthPeriod(now, getPeriodPrefs().monthStartDay);
  let total = 0;
  for (const tx of expenses ?? []) {
    const d = new Date(tx.createdAt);
    if (Number.isNaN(d.getTime()) || d < start || d >= end) continue;
    if (categoryId && tx.categoryId !== categoryId) continue;
    if (subCategoryId && tx.subCategoryId !== subCategoryId) continue;
    total += Number(tx.amount) || 0;
  }
  return total;
}

// Human-readable label for a budget row (Dashboard + Budget screen).
export function budgetDisplayLabel(budget, categories = [], findCategory) {
  if (!budget?.categoryId) return 'Overall';
  const cat = findCategory
    ? findCategory('expense', budget.categoryId)
    : categories.find((c) => c.id === budget.categoryId);
  if (!cat) return 'Unknown';
  if (budget.subCategoryId) {
    const sub = cat.subCategories?.find((s) => s.id === budget.subCategoryId);
    if (sub) return `${cat.label} · ${sub.label}`;
  }
  return cat.label;
}

// ----------------------------------------------------------------------------
// Progress + status. Returns everything the UI needs to render a row:
//   { spent, remaining, percent, status: 'safe' | 'warn' | 'over' }
//
// Thresholds (tunable — visible to the user via BudgetProgressBar color):
//   percent < 80%  → safe  (green)
//   80% ≤ p ≤ 100% → warn  (amber)
//   p > 100%       → over  (red)
// ----------------------------------------------------------------------------
export function computeProgress(budget, expenses, now = new Date()) {
  const spent = spendForBudget(budget, expenses, now);
  const amount = Number(budget.amount) || 0;
  const remaining = amount - spent;
  const percent = amount > 0 ? (spent / amount) * 100 : 0;
  let status = 'safe';
  if (percent > 100) status = 'over';
  else if (percent >= 80) status = 'warn';
  // A zero limit (bad import / hand-edited backup) can't produce a ratio, but
  // any spend against it is over budget, not "safe".
  else if (amount <= 0 && spent > 0) status = 'over';
  return { spent, remaining, percent, status };
}

// Days remaining in the current period, counting today. Handy for "you have
// 5 days left" copy under each budget row. Counted in calendar days (midnight
// to midnight) so a 23h/25h daylight-saving day can't add or drop a day.
export function daysLeftInPeriod(period, now = new Date()) {
  const { end } = currentPeriodRange(period, now);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((end.getTime() - today.getTime()) / (24 * 60 * 60 * 1000)));
}

// Expenses with `amount` rewritten to the base-currency snapshot, so a budget
// (held in base currency) is never compared with a raw USD / EUR amount.
export function expensesInBase(expenses, fxRates, baseCurrency) {
  return (expenses ?? []).map((e) => ({
    ...e,
    amount: baseAmountOf(e, fxRates, baseCurrency, 'amount'),
  }));
}

// ----------------------------------------------------------------------------
// applyBudgetUpdate — pure edit of one budget inside `list`.
//
// When the patch would move the budget into the same (category, sub-category,
// period) slot as ANOTHER budget, the two are MERGED (the other one survives
// with its id + createdAt and takes the patch) so no two rows ever share a
// key. Returns { list, result } where result is { ok, id, merged } or
// { ok: false, reason }.
// ----------------------------------------------------------------------------
// Adds a limit change to a budget's amountHistory. A budget with no history
// yet first records the limit it had, from now: we can't know when that one
// began, so periods before it count as "limit unknown" in budgetHistory.
export function withLimitChange(budget, nextAmount, now = new Date()) {
  const amt = Number(nextAmount);
  if (!Number.isFinite(amt) || amt === Number(budget.amount)) return budget;
  const iso = new Date(now).toISOString();
  const history = Array.isArray(budget.amountHistory) && budget.amountHistory.length
    ? budget.amountHistory
    : [{ amount: Number(budget.amount) || 0, from: iso }];
  return { ...budget, amount: amt, amountHistory: [...history, { amount: amt, from: iso }] };
}

export function applyBudgetUpdate(list, id, patch, now = new Date()) {
  if (!patch) return { list, result: { ok: false, reason: 'no_patch' } };
  if (patch.amount != null) {
    const amt = Number(patch.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      return { list, result: { ok: false, reason: 'invalid_amount' } };
    }
  }
  const current = list.find((b) => b.id === id);
  if (!current) return { list, result: { ok: false, reason: 'not_found' } };

  const nextCid    = patch.categoryId !== undefined ? (patch.categoryId ?? null) : current.categoryId;
  const nextSubId  = patch.subCategoryId !== undefined
    ? (patch.subCategoryId ?? null)
    : (current.subCategoryId ?? null);
  const nextPeriod = patch.period != null ? patch.period : current.period;

  const dup = list.find(
    (b) =>
      b.id !== id &&
      b.categoryId === nextCid &&
      (b.subCategoryId ?? null) === nextSubId &&
      b.period === nextPeriod,
  );
  if (dup) {
    const merged = {
      ...(patch.amount != null ? withLimitChange(dup, patch.amount, now) : dup),
      categoryId: nextCid,
      subCategoryId: nextSubId,
      period: nextPeriod,
    };
    return {
      list: list.filter((b) => b.id !== id).map((b) => (b.id === dup.id ? merged : b)),
      result: { ok: true, id: dup.id, merged: true },
    };
  }

  const { amount: _ignored, ...rest } = patch;
  const base = patch.amount != null ? withLimitChange(current, patch.amount, now) : current;
  const next = { ...base, ...rest };
  // Keep an invalid period from sneaking in.
  if (!['monthly', 'weekly', 'yearly'].includes(next.period)) next.period = current.period;
  // A different period or category makes it a different budget: old limits
  // (a monthly 20,000) mean nothing for the new one (weekly 3,000). Start the
  // history again, so past periods show "limit is today's" instead.
  const changedScope = next.period !== current.period
    || (next.categoryId ?? null) !== (current.categoryId ?? null)
    || (next.subCategoryId ?? null) !== (current.subCategoryId ?? null);
  if (changedScope) {
    next.amountHistory = [{ amount: Number(next.amount) || 0, from: new Date(now).toISOString() }];
  }
  return {
    list: list.map((b) => (b.id === id ? next : b)),
    result: { ok: true, id, merged: false },
  };
}


// ----------------------------------------------------------------------------
// Budget history: how each finished period went, newest first.
//
// Spending comes from the expense list, so history covers any period with
// expenses, even before the budget was made. The limit for a period is the
// one in force when it ended (from amountHistory). A period that ended before
// the first recorded limit uses that first limit and is flagged
// `limitKnown: false`, so the screen can say the limit is today's.
// ----------------------------------------------------------------------------

// The period just before the one containing `date`.
export function previousPeriodRange(period, date) {
  const { start } = currentPeriodRange(period, date);
  const dayBefore = new Date(start);
  dayBefore.setDate(dayBefore.getDate() - 1);
  return currentPeriodRange(period, dayBefore);
}

export function limitForPeriod(budget, end) {
  const history = (Array.isArray(budget?.amountHistory) ? budget.amountHistory : [])
    .filter((h) => Number.isFinite(Date.parse(h?.from)) && Number(h?.amount) > 0)
    .sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
  if (history.length === 0) return { limit: Number(budget?.amount) || 0, limitKnown: false };
  let inForce = null;
  for (const h of history) {
    if (Date.parse(h.from) < end.getTime()) inForce = h;
  }
  if (inForce) return { limit: Number(inForce.amount), limitKnown: true };
  return { limit: Number(history[0].amount), limitKnown: false };
}

export const HISTORY_COUNT = { monthly: 12, weekly: 12, yearly: 5 };

export function budgetHistory(budget, expenses, { now = new Date(), count } = {}) {
  if (!budget) return [];
  const max = count ?? HISTORY_COUNT[budget.period] ?? 12;
  // Don't list empty periods from before the first expense ever recorded.
  let earliest = Infinity;
  for (const tx of expenses ?? []) {
    const t = Date.parse(tx?.createdAt);
    if (Number.isFinite(t) && t < earliest) earliest = t;
  }
  const out = [];
  let range = previousPeriodRange(budget.period, now);
  while (out.length < max && range.end.getTime() > earliest) {
    const spent = spendForBudget(budget, expenses, range.start);
    const { limit, limitKnown } = limitForPeriod(budget, range.end);
    const diff = limit - spent;
    out.push({
      start: range.start,
      end: range.end,
      spent,
      limit,
      limitKnown,
      percent: limit > 0 ? (spent / limit) * 100 : 0,
      under: diff >= 0 ? diff : 0,
      over: diff < 0 ? -diff : 0,
      within: spent <= limit,
    });
    range = previousPeriodRange(budget.period, range.start);
  }
  return out;
}

export function historySummary(history) {
  const n = history.length;
  if (n === 0) return { periods: 0, within: 0, averageSpent: 0, totalOver: 0 };
  let within = 0;
  let spent = 0;
  let totalOver = 0;
  for (const h of history) {
    if (h.within) within += 1;
    spent += h.spent;
    totalOver += h.over;
  }
  return { periods: n, within, averageSpent: spent / n, totalOver };
}

// "October 2026", "14 – 20 Oct", "2025": the name of one past period.
export function historyPeriodLabel(period, start, end) {
  if (period === 'yearly') return String(start.getFullYear());
  if (period === 'monthly' && start.getDate() === 1) {
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }
  return formatPeriodRange(start, end);
}
