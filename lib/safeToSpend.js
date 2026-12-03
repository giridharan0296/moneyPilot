// ----------------------------------------------------------------------------
// safeToSpend — the Today dial: how much can go out today and stay in budget.
//
// The limit is the overall monthly budget when there is one, otherwise the
// whole-category monthly budgets added up (sub-category budgets are left out
// because their spending is already inside a category). Weekly and yearly
// budgets do not apply to a month. Returns null when there is nothing to
// measure against.
// ----------------------------------------------------------------------------

import { computeProgress, daysLeftInPeriod } from './budget';
import { monthProgress } from './periodCalc';
import { getPeriodPrefs } from './periodPrefs';

/** `expenses` must already be in base currency (see expensesInBase). */
export function buildSafeToSpend({ budgets, expenses, now = new Date() }) {
  const monthly = (budgets ?? []).filter((b) => b.active !== false && b.period === 'monthly');
  const overall = monthly.find((b) => !b.categoryId);
  const scoped = overall ? [overall] : monthly.filter((b) => b.categoryId && !b.subCategoryId);
  if (scoped.length === 0) return null;

  let amount = 0;
  let spent = 0;
  for (const budget of scoped) {
    amount += Number(budget.amount) || 0;
    spent += computeProgress(budget, expenses, now).spent;
  }

  const progress = monthProgress(now, getPeriodPrefs().monthStartDay);
  const daysLeft = Math.max(1, daysLeftInPeriod('monthly', now));
  const left = amount - spent;
  return {
    scope: overall ? 'overall' : 'categories',
    amount,
    spent,
    left: Math.max(0, left),
    over: Math.max(0, -left),
    daysLeft,
    perDay: left > 0 ? Math.floor(left / daysLeft) : 0,
    usedPercent: amount > 0 ? (spent / amount) * 100 : (spent > 0 ? 100 : 0),
    monthPercent: (progress.elapsedDays / progress.daysInPeriod) * 100,
  };
}
