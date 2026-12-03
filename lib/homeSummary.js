// ----------------------------------------------------------------------------
// homeSummary.js — pure derivations for the Home screen.
//
// Home is always "this month": none of these read the global date filter.
// Everything takes `now` so it can be tested and so a screen can re-evaluate
// when it regains focus.
// ----------------------------------------------------------------------------

import { formatPeriodRange, monthPeriodContaining, monthProgress } from './periodCalc';
import { getPeriodPrefs } from './periodPrefs';
import { baseAmountOf } from './currency';
import { upcomingOccurrence } from './recurring';
import { nextEmiDate, parseDay } from './dueReminders';
import { summarizeByNature } from './nature';

const DAY_MS = 24 * 60 * 60 * 1000;

function timeOf(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/**
 * Net-worth movement this calendar month.
 *
 * Baseline = the last snapshot before the 1st of this month. A new install
 * has none, so fall back to the first snapshot inside the month and flag
 * `fromPriorMonth: false` so the UI can say "since <date>" instead of
 * "this month". Returns null when there is nothing to compare against.
 */
export function netWorthChange(history, currentNetWorth, now = new Date()) {
  if (!Array.isArray(history) || history.length === 0) return null;
  const monthStart = monthPeriodContaining(now, getPeriodPrefs().monthStartDay).start.getTime();

  let baseline = null;
  for (const point of history) {
    const t = timeOf(point?.at);
    if (t == null) continue;
    if (t < monthStart) baseline = point;
    else break;
  }
  let fromPriorMonth = true;
  if (!baseline) {
    fromPriorMonth = false;
    baseline = history.find((p) => {
      const t = timeOf(p?.at);
      return t != null && t >= monthStart;
    }) ?? null;
  }
  if (!baseline) return null;

  const start = Number(baseline.netWorth);
  const current = Number(currentNetWorth);
  if (!Number.isFinite(start) || !Number.isFinite(current)) return null;

  const delta = current - start;
  return {
    delta,
    percent: start !== 0 ? (delta / Math.abs(start)) * 100 : null,
    fromPriorMonth,
    since: baseline.at,
  };
}

/** Net-worth values for the last `days` days, oldest first. */
// Points for the trend line, oldest first, as { t, v } (epoch ms + value). The
// time is kept so the chart can space points by date: snapshots are only taken
// on days the app is opened, so a gap of weeks must read as a gap, not as one
// evenly spaced step.
export function netWorthSparkline(history, days = 90, now = new Date()) {
  if (!Array.isArray(history)) return [];
  const cutoff = now.getTime() - days * DAY_MS;
  const out = [];
  for (const point of history) {
    const t = timeOf(point?.at);
    const v = Number(point?.netWorth);
    if (t != null && t >= cutoff && Number.isFinite(v)) out.push({ t, v });
  }
  return out;
}

/**
 * Spending this month vs the same day-of-month last month, so day 10 is
 * never compared against a full previous month. Null when neither month
 * has any spending.
 */
export function spendPace(expenses, fxRates, baseCurrency, now = new Date()) {
  const progress = monthProgress(now, getPeriodPrefs().monthStartDay);
  const dayOfMonth = progress.elapsedDays;
  const thisStart = progress.cur.start;
  const prevStart = progress.prev.start;
  const prevDays = progress.prevDays;
  // Same day of the period at the same time of day. When last period is
  // shorter (31 Mar vs 28 Feb) "the same point" is the END of last period, not
  // a date that does not exist, which would drop that day's later spending.
  const prevCutoff = dayOfMonth > prevDays
    ? new Date(prevStart.getFullYear(), prevStart.getMonth(), prevStart.getDate() + prevDays - 1, 23, 59, 59, 999)
    : new Date(
      prevStart.getFullYear(),
      prevStart.getMonth(),
      prevStart.getDate() + dayOfMonth - 1,
      now.getHours(),
      now.getMinutes(),
      now.getSeconds(),
    );

  let thisSum = 0;
  let prevSum = 0;
  for (const e of expenses ?? []) {
    const t = timeOf(e.createdAt);
    if (t == null) continue;
    if (t >= thisStart.getTime() && t <= now.getTime()) {
      thisSum += baseAmountOf(e, fxRates, baseCurrency, 'amount');
    } else if (t >= prevStart.getTime() && t <= prevCutoff.getTime()) {
      prevSum += baseAmountOf(e, fxRates, baseCurrency, 'amount');
    }
  }
  if (thisSum === 0 && prevSum === 0) return null;

  const delta = thisSum - prevSum;
  const percent = prevSum > 0 ? (delta / prevSum) * 100 : (thisSum > 0 ? 100 : 0);
  return {
    thisSum,
    prevSum,
    delta,
    percent,
    dayOfMonth,
    prevLabel: prevStart.getDate() === 1
      ? prevStart.toLocaleDateString(undefined, { month: 'short' })
      : formatPeriodRange(prevStart, progress.prev.end),
  };
}

/** Top expense categories this calendar month, largest first. */
export function topCategoriesThisMonth(expenses, fxRates, baseCurrency, now = new Date(), limit = 3) {
  const period = monthPeriodContaining(now, getPeriodPrefs().monthStartDay);
  const start = period.start.getTime();
  const end = period.end.getTime();
  const byCategory = new Map();
  let total = 0;
  for (const e of expenses ?? []) {
    const t = timeOf(e.createdAt);
    if (t == null || t < start || t >= end) continue;
    const amount = baseAmountOf(e, fxRates, baseCurrency, 'amount');
    const key = e.categoryId ?? '__uncategorized';
    byCategory.set(key, (byCategory.get(key) ?? 0) + amount);
    total += amount;
  }
  return Array.from(byCategory.entries())
    .map(([categoryId, amount]) => ({
      categoryId,
      amount,
      percent: total > 0 ? (amount / total) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, limit);
}

/** This month's expenses split into must / need / want, in base currency. */
export function natureThisMonth(expenses, categories, fxRates, baseCurrency, now = new Date()) {
  const { start, end } = monthPeriodContaining(now, getPeriodPrefs().monthStartDay);
  const inPeriod = (expenses ?? []).filter((e) => {
    const t = timeOf(e.createdAt);
    return !e.historicalOnly && t != null && t >= start.getTime() && t < end.getTime();
  });
  return summarizeByNature(inPeriod, categories, (e) => baseAmountOf(e, fxRates, baseCurrency, 'amount'));
}

/** Active recurring rules falling due within `days` days, soonest first. */
export function upcomingBills(rules, now = new Date(), days = 14, limit = 6) {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const horizon = new Date(now);
  horizon.setDate(horizon.getDate() + days);
  horizon.setHours(23, 59, 59, 999);
  const out = [];
  for (const rule of rules) {
    if (rule.active === false) continue;
    // A repeating transfer between your own accounts is not a bill.
    if (rule.type === 'transfer') continue;
    const date = upcomingOccurrence(rule, now);
    if (!date || date > horizon) continue;
    out.push({ rule, date });
  }
  out.sort((a, b) => a.date - b.date);
  return out.slice(0, limit);
}

/**
 * Dues that are not recurring rules: pending planned payments, EMIs on active
 * loans and insurance renewals, in upcomingBills' shape so Home can list them
 * together. `planned` must already be priced in base currency (see
 * priceForProjection); loans and premiums are held in it. A policy with an
 * active linked recurring rule is left out: the rule already lists it.
 */
export function upcomingOtherDues({ planned = [], loans = [], policies = [], rules = [] } = {}, now = new Date(), days = 14) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const horizon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 23, 59, 59, 999);
  const out = [];
  const add = (source, date, rule) => {
    if (!date || date < today || date > horizon) return;
    out.push({ source, date, rule, baseAmount: Number(rule.amount) || 0 });
  };

  for (const item of planned) {
    if (item?.status !== 'pending') continue;
    add('planned', parseDay(item.dueDate), {
      id: `planned:${item.id}`,
      type: item.type,
      amount: item.amount,
      categoryId: item.categoryId,
      note: item.note,
    });
  }
  for (const loan of loans) {
    if (loan?.status !== 'active' || loan.direction !== 'owed_by_me' || !(Number(loan.emiAmount) > 0)) continue;
    add('loan', nextEmiDate(loan, now), {
      id: `loan:${loan.id}`,
      type: 'expense',
      amount: loan.emiAmount,
      note: `${loan.name ?? 'Loan'} EMI`,
    });
  }
  const activeRuleIds = new Set(rules.filter((rule) => rule.active !== false).map((rule) => rule.id));
  for (const policy of policies) {
    if (!policy || policy.active === false || activeRuleIds.has(policy.recurringRuleId)) continue;
    add('insurance', parseDay(policy.renewalDate), {
      id: `insurance:${policy.id}`,
      type: 'expense',
      amount: policy.premiumAmount,
      note: `${policy.name ?? 'Insurance'} renewal`,
    });
  }
  return out.sort((a, b) => a.date - b.date);
}

/** Whole calendar days from `now` until `date` (0 = today). */
export function daysUntil(date, now = new Date()) {
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  return Math.max(0, Math.round((b - a) / DAY_MS));
}
