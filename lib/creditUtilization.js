// Credit limit utilization for credit-card accounts.
//
// A card account's ledger balance goes negative as you spend (see
// lib/accountBalances.js), so what you owe is the negative part of the balance.
// An account with a positive balance (overpaid card) owes nothing.
// `creditLimit` is stored on the account; no limit is null.

import { lookupRateOrOne } from './currency';

export const CREDIT_GROUP_ID = 'grp_credit';

/** Utilization bands: under 30% is healthy, 30-50% watch, over 50% high. */
const UTILIZATION_WATCH = 30;
const UTILIZATION_HIGH = 50;

/** A positive number, or null when there is no limit. */
export function normalizeCreditLimit(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function utilizationLevel(pct) {
  if (!Number.isFinite(pct)) return 'low';
  if (pct > UTILIZATION_HIGH) return 'high';
  if (pct >= UTILIZATION_WATCH) return 'watch';
  return 'low';
}

/**
 * { owed, limit, pct, level } for one card, or null without a valid limit.
 * `pct` is not capped, so a card over its limit reads above 100.
 */
export function computeUtilization(balance, creditLimit) {
  const limit = normalizeCreditLimit(creditLimit);
  if (limit == null) return null;
  const b = Number(balance);
  const owed = Number.isFinite(b) && b < 0 ? -b : 0;
  const pct = (owed / limit) * 100;
  return { owed, limit, pct, level: utilizationLevel(pct) };
}

/**
 * Overall utilization across every card that has a limit, in base currency.
 * Returns null when no card has a limit.
 */
export function summarizeUtilization({ accounts = [], balances, fxRates, baseCurrency } = {}) {
  let owed = 0;
  let limit = 0;
  const cards = [];
  for (const account of accounts) {
    if (account.groupId !== CREDIT_GROUP_ID) continue;
    const util = computeUtilization(balances?.get(account.id), account.creditLimit);
    if (!util) continue;
    const rate = lookupRateOrOne(fxRates, account.currency ?? baseCurrency, baseCurrency);
    owed += util.owed * rate;
    limit += util.limit * rate;
    cards.push({ account, ...util });
  }
  if (!cards.length) return null;
  const pct = (owed / limit) * 100;
  return { owed, limit, pct, level: utilizationLevel(pct), cards };
}
