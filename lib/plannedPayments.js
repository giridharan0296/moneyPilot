// ----------------------------------------------------------------------------
// plannedPayments — pure helpers for one-off planned receivables / payments.
//
// A planned payment is a single dated item ("insurance premium due 12 Mar",
// "bonus expected 5 Apr"). Unlike a recurring rule it has no schedule and
// creates nothing on its own: it feeds the cash-flow forecast, and the user
// marks it done to book the real transaction.
//
// Dates are stored as local calendar-day keys ("YYYY-MM-DD") so they never
// shift with the device time zone. No React / storage in here, so it is
// testable on its own.
// ----------------------------------------------------------------------------

import { lookupRateOrOne } from './currency';
import { isNature } from './nature';
import { prepareRuleForGeneration } from './recurring';

export const PLANNED_TYPES = [
  { id: 'income',     label: 'Receivable', short: 'Expected',  sign: +1 },
  { id: 'expense',    label: 'Payable',    short: 'Due',       sign: -1 },
  { id: 'investment', label: 'Investment', short: 'Planned',   sign: -1 },
];

export const PLANNED_STATUSES = ['pending', 'done', 'skipped'];

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

function pad(n) {
  return String(n).padStart(2, '0');
}

export function dayKeyOf(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** "YYYY-MM-DD" -> local midnight Date, or null when malformed / impossible. */
export function parseDayKey(key) {
  if (typeof key !== 'string' || !DAY_KEY.test(key)) return null;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

function midnight(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function plannedSign(type) {
  return PLANNED_TYPES.find((t) => t.id === type)?.sign ?? 0;
}

/** Clean one stored / restored item. Returns null for rows that cannot be used. */
export function normalizePlanned(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = PLANNED_TYPES.some((t) => t.id === raw.type) ? raw.type : null;
  const amount = Number(raw.amount);
  const dueDate = typeof raw.dueDate === 'string' && parseDayKey(raw.dueDate)
    ? raw.dueDate
    : (raw.dueDate ? dayKeyOf(raw.dueDate) : null);
  if (!raw.id || !type || !Number.isFinite(amount) || amount <= 0 || !dueDate) return null;
  return {
    id: String(raw.id),
    type,
    amount,
    categoryId: raw.categoryId ?? null,
    subCategoryId: raw.subCategoryId ?? null,
    // Explicit must / need / want pick (expenses only); null follows the category.
    nature: type === 'expense' && isNature(raw.nature) ? raw.nature : null,
    accountId: raw.accountId ?? null,
    note: typeof raw.note === 'string' ? raw.note.trim() : '',
    dueDate,
    status: PLANNED_STATUSES.includes(raw.status) ? raw.status : 'pending',
    transactionId: raw.transactionId ?? null,
    completedAt: raw.completedAt ?? null,
    createdAt: raw.createdAt ?? new Date().toISOString(),
  };
}

/** Pending and due before today. */
export function isOverdue(item, today = new Date()) {
  return item?.status === 'pending' && item.dueDate < dayKeyOf(today);
}

/** Whole days from today to the due date (negative once overdue). */
export function daysUntilDue(item, today = new Date()) {
  const due = parseDayKey(item?.dueDate);
  if (!due) return null;
  return Math.round((due.getTime() - midnight(today).getTime()) / 86400000);
}

/** Pending items sorted by due date; done / skipped ones sink to the end. */
export function sortPlanned(items) {
  const rank = { pending: 0, done: 1, skipped: 2 };
  return [...items].sort((a, b) => {
    if (a.status !== b.status) return (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    const byDate = a.status === 'pending'
      ? a.dueDate.localeCompare(b.dueDate)
      : b.dueDate.localeCompare(a.dueDate);
    return byDate || a.id.localeCompare(b.id);
  });
}

/**
 * Totals for the list header: what is still expected in and out, and how
 * many pending items have slipped past their date.
 */
export function summarizePlanned(items, today = new Date()) {
  let receivable = 0;
  let payable = 0;
  let overdueCount = 0;
  for (const item of items) {
    if (item.status !== 'pending') continue;
    if (item.type === 'income') receivable += item.amount;
    else payable += item.amount;
    if (isOverdue(item, today)) overdueCount += 1;
  }
  return { receivable, payable, net: receivable - payable, overdueCount };
}

/**
 * Re-price pending items into the base currency for the forecast. Each item's
 * amount is in its account's currency (like a recurring rule's).
 */
export function priceForProjection(items, { accounts = [], fxRates, baseCurrency } = {}) {
  return items
    .filter((item) => item.status === 'pending')
    .map((item) => {
      const account = accounts.find((a) => a.id === item.accountId);
      const currency = account?.currency ?? baseCurrency;
      return { ...item, amount: item.amount * lookupRateOrOne(fxRates, currency, baseCurrency) };
    });
}

/**
 * Forecast events for pending items inside [start, end]. An overdue item is
 * counted on `start` (today) rather than dropped: the money has not moved yet,
 * so it still lands on the balance. `amount` must already be in base currency
 * (see priceForProjection).
 */
export function plannedEventsInWindow(items, start, end, categoriesById = null) {
  const from = midnight(start);
  const to = midnight(end);
  const events = [];
  for (const item of items) {
    if (item.status !== 'pending') continue;
    const due = parseDayKey(item.dueDate);
    const sign = plannedSign(item.type);
    const amount = Number(item.amount) || 0;
    if (!due || !sign || amount <= 0) continue;
    const overdue = due < from;
    const date = overdue ? from : due;
    if (date > to) continue;
    events.push({
      date,
      ruleId: item.id,
      ruleType: item.type,
      amount,
      delta: sign * amount,
      categoryId: item.categoryId ?? null,
      subCategoryId: item.subCategoryId ?? null,
      nature: item.nature ?? null,
      note: item.note ?? '',
      categoryLabel: categoriesById?.get(item.categoryId)?.label ?? null,
      categoryEmoji: categoriesById?.get(item.categoryId)?.emoji ?? null,
      source: 'planned',
      overdue,
    });
  }
  return events;
}

/**
 * Build the real transaction for a planned item the user has now settled.
 * `amount` may differ from the plan (a part-payment, or a different final
 * figure). The date is the due date, but never in the future.
 * Returns { ok: true, type, tx } or { ok: false, missingCurrency }.
 */
export function transactionFromPlanned(item, {
  account,
  fxRates,
  baseCurrency,
  amount,
  today = new Date(),
} = {}) {
  const settled = Number(amount);
  const finalAmount = Number.isFinite(settled) && settled > 0 ? settled : item.amount;
  const prepared = prepareRuleForGeneration(
    { amount: finalAmount, currency: account?.currency ?? null },
    account,
    fxRates,
    baseCurrency,
  );
  if (!prepared.ok) return { ok: false, missingCurrency: prepared.missingCurrency };

  const due = parseDayKey(item.dueDate);
  const when = due && due <= midnight(today) ? due : midnight(today);
  const tx = {
    id: `plan_${item.id}`,
    amount: finalAmount,
    categoryId: item.categoryId,
    subCategoryId: item.subCategoryId ?? null,
    accountId: item.accountId,
    currency: prepared.rule.currency,
    fxRate: prepared.rule.fxRate,
    amountInBase: prepared.rule.amountInBase,
    note: item.note || '',
    tags: [],
    voiceNote: null,
    plannedPaymentId: item.id,
    createdAt: when.toISOString(),
    ...(item.type === 'expense' && isNature(item.nature) ? { nature: item.nature } : {}),
  };
  return { ok: true, type: item.type, tx };
}
