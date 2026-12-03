// Debt-to-income ratio: monthly loan EMIs as a share of monthly income.
//
//   DTI % = total monthly EMIs / average monthly income x 100
//
// EMIs come from active loans the user owes (owed_by_me). Income is the average
// of the last three full calendar months, so one bonus or empty month does not
// swing the ratio. Credit cards are left out: the app tracks no minimum payment.

import { baseAmountOf } from './currency';
import { computeEmiAmount } from './loans';

/** Under 35% is healthy, 35-50% watch, over 50% high. */
const DTI_WATCH = 35;
const DTI_HIGH = 50;
const INCOME_MONTHS = 3;

export function dtiLevel(pct) {
  if (!Number.isFinite(pct)) return 'low';
  if (pct > DTI_HIGH) return 'high';
  if (pct >= DTI_WATCH) return 'watch';
  return 'low';
}

/** Sum of the monthly EMI of every active loan the user owes. */
export function monthlyEmiTotal(loans = []) {
  let total = 0;
  let count = 0;
  for (const loan of loans) {
    if (loan.direction !== 'owed_by_me' || loan.status === 'closed' || loan.status === 'defaulted') continue;
    const emi = Number(loan.emiAmount) > 0 ? Number(loan.emiAmount) : computeEmiAmount(loan);
    if (Number.isFinite(emi) && emi > 0) {
      total += emi;
      count += 1;
    }
  }
  return { total, count };
}

/**
 * Average monthly income over the last three full months before `now`, in base
 * currency. Months before the first income entry are not counted, so a new user
 * is not averaged down by months with no data. Null when there is no income.
 */
export function averageMonthlyIncome({ income = [], fxRates, baseCurrency, now = new Date() } = {}) {
  const windowStart = new Date(now.getFullYear(), now.getMonth() - INCOME_MONTHS, 1);
  const windowEnd = new Date(now.getFullYear(), now.getMonth(), 1);

  let total = 0;
  let first = null;
  for (const tx of income) {
    const at = new Date(tx.createdAt);
    if (Number.isNaN(at.getTime()) || at < windowStart || at >= windowEnd) continue;
    total += baseAmountOf(tx, fxRates, baseCurrency);
    if (!first || at < first) first = at;
  }
  if (!first || total <= 0) return null;

  const monthsOfData = Math.min(
    INCOME_MONTHS,
    (windowEnd.getFullYear() - first.getFullYear()) * 12 + (windowEnd.getMonth() - first.getMonth()),
  );
  return total / Math.max(1, monthsOfData);
}

/** { emi, income, pct, level, loanCount }, or null without active EMIs or income. */
export function computeDebtToIncome({ loans, income, fxRates, baseCurrency, now } = {}) {
  const { total: emi, count } = monthlyEmiTotal(loans);
  if (emi <= 0) return null;
  const monthlyIncome = averageMonthlyIncome({ income, fxRates, baseCurrency, now });
  if (!monthlyIncome) return null;
  const pct = (emi / monthlyIncome) * 100;
  return { emi, income: monthlyIncome, pct, level: dtiLevel(pct), loanCount: count };
}
