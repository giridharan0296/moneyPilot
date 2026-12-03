// ----------------------------------------------------------------------------
// budgetReport: the Budgets section of Reports. Looks across every monthly
// budget for the last N finished months (from budgetHistory) and returns:
//   - a scorecard: months kept vs. budget-months counted, total overspend,
//     the budget most often over
//   - a grid row per budget, oldest month first
//   - "limits to adjust": budgets that are over most months (raise to the
//     average) or barely used (lower, freeing money for savings)
// Weekly and yearly budgets are counted separately (`otherPeriods`) because
// their periods don't line up with month columns.
// ----------------------------------------------------------------------------

import { budgetHistory } from './budget';

export const MIN_MONTHS_FOR_ADVICE = 3;
const OVER_SHARE = 2 / 3; // over in at least two thirds of the months
const LOW_USE_PERCENT = 60; // average use at or below this is "rarely used"

// Round up to a tidy amount: 100s below 10,000, 500s above.
export function tidyAmount(n) {
  const step = n >= 10000 ? 500 : 100;
  return Math.ceil(n / step) * step;
}

// How many finished months the report covers for a Reports period preset.
// FY counts the finished months of the current financial year (April start).
// In April none has finished yet: 0, not last year's twelve under "This FY".
export function monthsForPreset(preset, now = new Date()) {
  if (preset === '3m') return 3;
  if (preset === 'fy') return (now.getMonth() - 3 + 12) % 12; // April -> 0
  return 12;
}

export function buildBudgetReport(budgets, expenses, { months = 12, now = new Date() } = {}) {
  const active = (budgets ?? []).filter((b) => b.active !== false);
  const monthly = active.filter((b) => b.period === 'monthly');
  const rows = [];
  for (const b of months > 0 ? monthly : []) {
    const history = budgetHistory(b, expenses, { now, count: months });
    if (history.length === 0) continue;
    const oldestFirst = [...history].reverse();
    const over = history.filter((h) => !h.within).length;
    const spentTotal = history.reduce((s, h) => s + h.spent, 0);
    const averageSpent = spentTotal / history.length;
    const limit = Number(b.amount) || 0;
    rows.push({
      budget: b,
      months: oldestFirst,
      kept: history.length - over,
      over,
      totalOver: history.reduce((s, h) => s + h.over, 0),
      averageSpent,
      averagePercent: limit > 0 ? (averageSpent / limit) * 100 : 0,
    });
  }

  const counted = rows.reduce((s, r) => s + r.months.length, 0);
  const kept = rows.reduce((s, r) => s + r.kept, 0);
  const totalOver = rows.reduce((s, r) => s + r.totalOver, 0);
  const mostOver = rows
    .filter((r) => r.over > 0)
    .sort((a, b) => b.over - a.over || b.totalOver - a.totalOver)[0] ?? null;

  const suggestions = [];
  for (const r of rows) {
    const n = r.months.length;
    const limit = Number(r.budget.amount) || 0;
    if (n < MIN_MONTHS_FOR_ADVICE || limit <= 0) continue;
    if (r.over >= Math.ceil(n * OVER_SHARE)) {
      const amount = tidyAmount(r.averageSpent);
      if (amount > limit) {
        suggestions.push({ kind: 'raise', row: r, amount, months: n });
      }
    } else if (r.over === 0 && r.averagePercent <= LOW_USE_PERCENT) {
      const amount = tidyAmount(r.averageSpent * 1.25);
      if (amount < limit) {
        suggestions.push({ kind: 'lower', row: r, amount, frees: limit - amount, months: n });
      }
    }
  }
  // Raises first (they cause the overspend), then the biggest savings.
  suggestions.sort((a, b) => (a.kind === b.kind
    ? (b.kind === 'raise' ? b.row.totalOver - a.row.totalOver : b.frees - a.frees)
    : (a.kind === 'raise' ? -1 : 1)));

  // Column headers: the months actually shown, oldest first.
  const longest = rows.reduce((best, r) => (r.months.length > best.length ? r.months : best), []);

  return {
    rows,
    columns: longest.map((h) => h.start),
    counted,
    kept,
    totalOver,
    mostOver,
    suggestions,
    otherPeriods: active.length - monthly.length,
    monthlyCount: monthly.length,
  };
}
