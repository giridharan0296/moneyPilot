// ----------------------------------------------------------------------------
// insurancePolicies.js — pure helpers for the Insurance policies feature.
//
// Premiums are still logged as normal expense (or investment for ULIP)
// transactions; this module tracks policy metadata, renewal dates, and
// optional links to recurring rules.
// ----------------------------------------------------------------------------

import { roundMoney } from './currency';

export const POLICY_TYPES = [
  {
    id: 'health',
    label: 'Health',
    emoji: '🏥',
    icon: 'heart',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_health',
  },
  {
    id: 'term',
    label: 'Term life',
    emoji: '🛡️',
    icon: 'shield',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_term',
  },
  {
    id: 'motor',
    label: 'Motor',
    emoji: '🚗',
    icon: 'car',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_motor',
  },
  {
    id: 'home',
    label: 'Home',
    emoji: '🏠',
    icon: 'home',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_home',
  },
  {
    id: 'travel',
    label: 'Travel',
    emoji: '✈️',
    icon: 'plane',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_travel',
  },
  {
    id: 'accident',
    label: 'Personal accident',
    emoji: '🩹',
    icon: 'pill',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'ins_accident',
  },
  {
    id: 'ulip',
    label: 'ULIP / Endowment',
    emoji: '📈',
    icon: 'trending-up',
    // Premiums log as INVESTMENTS, so these are investment category ids —
    // an expense category ('bills') doesn't exist for that transaction type.
    expenseCategoryId: 'insurance_investments',
    expenseSubCategoryId: 'insurance_ulip',
    premiumAsInvestment: true,
  },
  {
    id: 'other',
    label: 'Other',
    emoji: '📋',
    icon: 'file-text',
    expenseCategoryId: 'insurance',
    expenseSubCategoryId: 'insurance_other',
  },
];

export const PREMIUM_FREQUENCIES = [
  { id: 'monthly', label: 'Monthly' },
  { id: 'quarterly', label: 'Quarterly' },
  { id: 'half_yearly', label: 'Half-yearly' },
  { id: 'yearly', label: 'Yearly' },
];

// Months between premiums, and the short tag shown after the amount.
const PERIOD_MONTHS = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 };
const FREQUENCY_SUFFIX = { monthly: '/mo', quarterly: '/qtr', half_yearly: '/6 mo', yearly: '/yr' };

export function premiumFrequencySuffix(frequency) {
  return FREQUENCY_SUFFIX[frequency] ?? '/yr';
}

export function premiumFrequencyLabel(frequency) {
  return PREMIUM_FREQUENCIES.find((f) => f.id === frequency)?.label ?? 'Yearly';
}

// Life and accident policies pay a sum assured; health, motor, home and
// travel cover what you claim, up to the sum insured.
const SUM_ASSURED_TYPES = new Set(['term', 'ulip', 'accident']);
export function coverLabel(typeId) {
  return SUM_ASSURED_TYPES.has(typeId) ? 'Sum assured' : 'Sum insured';
}

const TYPE_BY_ID = Object.fromEntries(POLICY_TYPES.map((t) => [t.id, t]));

export function policyTypeMeta(typeId) {
  return TYPE_BY_ID[typeId] ?? TYPE_BY_ID.other;
}

export function defaultExpenseCategoriesForType(typeId) {
  const t = policyTypeMeta(typeId);
  return {
    expenseCategoryId: t.expenseCategoryId,
    expenseSubCategoryId: t.expenseSubCategoryId ?? null,
  };
}

export function premiumTransactionType(typeId) {
  return policyTypeMeta(typeId).premiumAsInvestment ? 'investment' : 'expense';
}

const PREMIUMS_PER_YEAR = { monthly: 12, quarterly: 4, half_yearly: 2, halfyearly: 2, yearly: 1, annual: 1, single: 0 };

/** Total premiums a year across active policies. */
export function annualPremiumTotal(policies) {
  return (policies ?? []).reduce((sum, policy) => {
    if (policy?.active === false) return sum;
    return sum + (Number(policy?.premiumAmount) || 0) * (PREMIUMS_PER_YEAR[policy?.premiumFrequency] ?? 1);
  }, 0);
}

/** Map policy premium frequency to the repeating-rule frequency (same ids). */
export function premiumFrequencyToRecurring(frequency) {
  return PERIOD_MONTHS[frequency] ? frequency : 'yearly';
}

// A bare 'YYYY-MM-DD' (imports / backups) is LOCAL midnight; new Date() would
// read it as UTC and show the wrong day west of Greenwich. Bad input → null.
function parseRenewalDate(value) {
  if (value == null || value === '') return null;
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const d = bare
    ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3]))
    : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

// Renewal dates are kept as the plain calendar day 'YYYY-MM-DD'. A full
// timestamp (older saves: local midnight in UTC, e.g. 11 Mar 18:30Z for 12 Mar
// in India) read as its first ten characters showed one day early.
export function renewalDayKey(value) {
  const d = parseRenewalDate(value);
  if (!d) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Money fields must be finite and positive; anything else (NaN, negative,
// Infinity from a hand-edited backup) collapses to 0 / null instead of
// poisoning totals.
function positiveOrZero(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export function normalizePolicy(raw) {
  const type = TYPE_BY_ID[raw?.type] ? raw.type : 'other';
  const defaults = defaultExpenseCategoriesForType(type);
  // ULIP policies saved before investment categories were used carry the old
  // expense default; move them to the investment one.
  const legacyUlip = TYPE_BY_ID[type].premiumAsInvestment && raw?.expenseCategoryId === 'bills';
  const categoryGiven = raw?.expenseCategoryId != null && !legacyUlip;
  const freq = PREMIUM_FREQUENCIES.some((f) => f.id === raw?.premiumFrequency)
    ? raw.premiumFrequency
    : 'yearly';

  return {
    id: raw?.id ?? null,
    name: (raw?.name ?? '').trim(),
    type,
    insurer: (raw?.insurer ?? '').trim(),
    policyNumber: (raw?.policyNumber ?? '').trim(),
    premiumAmount: positiveOrZero(raw?.premiumAmount),
    premiumFrequency: freq,
    renewalDate: renewalDayKey(raw?.renewalDate),
    coverAmount: raw?.coverAmount != null && raw.coverAmount !== ''
      ? positiveOrZero(raw.coverAmount)
      : null,
    expenseCategoryId: categoryGiven ? raw.expenseCategoryId : defaults.expenseCategoryId,
    // The type's default sub-category belongs to the type's default category;
    // pairing it with a category the user chose would point at a sub-category
    // that isn't under it.
    expenseSubCategoryId: categoryGiven
      ? (raw.expenseSubCategoryId ?? null)
      : defaults.expenseSubCategoryId,
    recurringRuleId: raw?.recurringRuleId ?? null,
    countedPremiumIds: Array.isArray(raw?.countedPremiumIds) ? raw.countedPremiumIds.filter(Boolean) : [],
    tags: Array.isArray(raw?.tags) ? raw.tags.filter(Boolean) : [],
    notes: (raw?.notes ?? '').trim(),
    active: raw?.active !== false,
    createdAt: raw?.createdAt ?? new Date().toISOString(),
  };
}

export function renewalStatus(renewalDate, now = new Date()) {
  const d = parseRenewalDate(renewalDate);
  if (!d) return null;

  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfRenewal = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((startOfRenewal - startOfToday) / (24 * 60 * 60 * 1000));

  if (days < 0) {
    return { kind: 'overdue', days: Math.abs(days), label: `${Math.abs(days)}d overdue` };
  }
  if (days === 0) {
    return { kind: 'soon', days: 0, label: 'Due today' };
  }
  if (days <= 30) {
    return { kind: 'soon', days, label: `${days}d left` };
  }
  return {
    kind: 'ok',
    days,
    label: d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
  };
}

export function recurringTemplateFromPolicy(policy) {
  const txType = premiumTransactionType(policy.type);
  const frequency = premiumFrequencyToRecurring(policy.premiumFrequency);
  const note = policy.insurer
    ? `${policy.name} (${policy.insurer})`
    : policy.name;

  return {
    type: txType,
    amount: roundMoney(policy.premiumAmount),
    categoryId: policy.expenseCategoryId,
    subCategoryId: policy.expenseSubCategoryId,
    note,
    frequency,
    startDate: policy.renewalDate ?? new Date().toISOString(),
    active: true,
  };
}

export function expensePrefillFromPolicy(policy) {
  const txType = premiumTransactionType(policy.type);
  return {
    type: txType,
    prefill: {
      amount: policy.premiumAmount,
      categoryId: policy.expenseCategoryId,
      subCategoryId: policy.expenseSubCategoryId,
      note: policy.insurer ? `${policy.name} (${policy.insurer})` : policy.name,
      tags: policy.tags ?? [],
      // Ties the saved premium to this policy (history, renewal date).
      policyId: policy.id,
    },
  };
}

// The premiums paid for a policy: entries logged from it, plus those its
// repeating rule added. Newest first.
export function policyPremiumPayments(policy, transactions = []) {
  if (!policy?.id) return [];
  const ruleId = policy.recurringRuleId;
  return transactions
    .filter((tx) => tx && (tx.policyId === policy.id || (ruleId && tx.recurringRuleId === ruleId)))
    .map((tx) => ({
      id: tx.id,
      date: tx.createdAt,
      amount: Number(tx.amountInBase ?? tx.amount) || 0,
    }))
    .filter((p) => p.id && parseRenewalDate(p.date))
    .sort((a, b) => parseRenewalDate(b.date) - parseRenewalDate(a.date));
}

export function premiumHistorySummary(payments) {
  if (!payments?.length) return null;
  return {
    count: payments.length,
    total: roundMoney(payments.reduce((sum, p) => sum + p.amount, 0)),
    lastPaidAt: payments[0].date,
  };
}

function addMonthsKeepingDay(date, months, anchorDay) {
  const y = date.getFullYear();
  const m = date.getMonth() + months;
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(anchorDay, last));
}

/**
 * Moves the renewal date on for premiums paid since it was last checked. A
 * premium paid on or after the renewal date, or up to 45 days before it (15
 * for monthly), renews the policy for one period. One paid long after the
 * renewal date (a lapsed policy revived) moves it to the first date after the
 * payment. Older premiums are only marked as seen. Returns the fields to
 * change, or null when nothing is new.
 */
export function renewalAfterPremiums(policy, payments) {
  if (!policy || policy.active === false) return null;
  const seen = new Set(policy.countedPremiumIds ?? []);
  const fresh = (payments ?? [])
    .filter((p) => p?.id && !seen.has(p.id) && parseRenewalDate(p.date))
    .sort((a, b) => parseRenewalDate(a.date) - parseRenewalDate(b.date));
  if (!fresh.length) return null;

  let renewal = parseRenewalDate(policy.renewalDate);
  const months = PERIOD_MONTHS[policy.premiumFrequency] ?? 12;
  const leadDays = months === 1 ? 15 : 45;
  const anchorDay = renewal ? renewal.getDate() : 1;
  let moved = false;

  for (const payment of fresh) {
    seen.add(payment.id);
    if (!renewal) continue;
    const paid = parseRenewalDate(payment.date);
    const paidDay = new Date(paid.getFullYear(), paid.getMonth(), paid.getDate());
    const earliest = new Date(renewal.getFullYear(), renewal.getMonth(), renewal.getDate() - leadDays);
    if (paidDay < earliest) continue;
    let next = addMonthsKeepingDay(renewal, months, anchorDay);
    let guard = 0;
    while (next <= paidDay && guard++ < 600) next = addMonthsKeepingDay(next, months, anchorDay);
    renewal = next;
    moved = true;
  }

  return {
    ...(moved ? { renewalDate: renewalDayKey(renewal) } : {}),
    // Only the latest ids matter; old ones fall out of the window anyway.
    countedPremiumIds: [...seen].slice(-200),
  };
}
