// ----------------------------------------------------------------------------
// goldPledge — gold pledged against a loan.
//
// A loan can name the gold assets it is secured by (loan.pledgedAssetIds,
// picked from Net worth) and gold that isn't tracked in Net worth
// (loan.pledgedGold: { weightGrams, purity, value }).
//
//   pledgeSummary      what the gold is worth and the loan as a share of it
//   pledgedAssetIds    gold assets pledged on loans still open
//   pledgedGoldValue   their value, left out of "money you can reach"
//   goldLoanCheck      the Health line: loan near the lender's limit, or the
//                      loan's end date coming up
//
// Values come from Net worth (each asset's own value). Gold not in Net worth
// is valued with the gold rate Net worth last used, else its saved value.
// Pure: tested without React.
// ----------------------------------------------------------------------------

import { computePayAtEndDue, isPayAtEnd } from './loans';
import { purityFactor } from './metalRates';

// Lenders lend up to about 75% of the gold's value.
export const GOLD_LTV_LIMIT = 75;
export const GOLD_LTV_NEAR = 65;
// Health mentions a loan's end date this many days before it.
export const LOAN_END_SOON_DAYS = 30;

const DAY = 86400000;

export function isOpenLoan(loan) {
  return Boolean(loan) && loan.status !== 'closed' && (Number(loan.currentOutstanding) || 0) > 0;
}

function assetValue(a) {
  const v = a?.valueInBase != null ? Number(a.valueInBase) : Number(a?.value);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

/** Gold assets in Net worth, for the pledge picker. */
export function goldAssets(assets = []) {
  return (assets ?? []).filter((a) => a && a.categoryId === 'gold' && !a.chitOpen);
}

/** The 24k gold rate per gram Net worth last valued gold with, or null. */
export function goldReferenceRate(assets = []) {
  let best = null;
  for (const a of assets ?? []) {
    const rate = Number(a?.referenceRatePerGram);
    if (a?.metal !== 'gold' || !(rate > 0)) continue;
    const t = Date.parse(a.valuedAt ?? a.updatedAt ?? '') || 0;
    if (!best || t > best.t) best = { rate, t };
  }
  return best ? best.rate : null;
}

/** Value of gold by weight and purity at that rate, or null without one. */
export function estimateGoldValue(weightGrams, purity, assets = []) {
  const g = Number(weightGrams);
  const rate = goldReferenceRate(assets);
  if (!(g > 0) || !rate) return null;
  return Math.round(g * rate * purityFactor('gold', purity || '22k'));
}

/** What the loan still owes: pay at the end includes the interest built up. */
export function amountOwedNow(loan, now = new Date()) {
  if (!isOpenLoan(loan)) return 0;
  return isPayAtEnd(loan) ? computePayAtEndDue(loan, now).total : Number(loan.currentOutstanding) || 0;
}

function ltvLevel(pct) {
  if (pct == null) return null;
  if (pct > GOLD_LTV_LIMIT) return 'high';
  if (pct >= GOLD_LTV_NEAR) return 'near';
  return 'ok';
}

/**
 * The gold pledged on `loan`, or null when none is recorded.
 * { items: [{ id, name, grams, purity, value }], grams, value, owed, ltvPct, level }
 */
export function pledgeSummary(loan, assets = [], now = new Date()) {
  if (!loan) return null;
  const ids = Array.isArray(loan.pledgedAssetIds) ? loan.pledgedAssetIds : [];
  const byId = new Map((assets ?? []).map((a) => [a.id, a]));
  const items = [];
  for (const id of ids) {
    const a = byId.get(id);
    if (!a) continue; // deleted from Net worth since
    items.push({
      id: a.id, name: a.name, grams: Number(a.weightGrams) || 0, purity: a.purity ?? null, value: assetValue(a),
    });
  }
  const extra = loan.pledgedGold;
  if (extra && Number(extra.weightGrams) > 0) {
    const value = estimateGoldValue(extra.weightGrams, extra.purity, assets) ?? (Number(extra.value) || 0);
    items.push({
      id: 'extra', name: 'Gold not in Net worth', grams: Number(extra.weightGrams), purity: extra.purity ?? null, value,
    });
  }
  if (!items.length) return null;
  const value = items.reduce((s, i) => s + i.value, 0);
  const grams = items.reduce((s, i) => s + i.grams, 0);
  const owed = amountOwedNow(loan, now);
  const ltvPct = value > 0 && owed > 0 ? (owed / value) * 100 : null;
  return { items, grams, value, owed, ltvPct, level: ltvLevel(ltvPct) };
}

/** Ids of gold assets pledged on loans still open. */
export function pledgedAssetIds(loans = []) {
  const ids = new Set();
  for (const l of loans ?? []) {
    if (!isOpenLoan(l)) continue;
    for (const id of l.pledgedAssetIds ?? []) ids.add(id);
  }
  return ids;
}

/** Value of the Net worth gold that is pledged (each asset counted once). */
export function pledgedGoldValue(loans = [], assets = []) {
  const ids = pledgedAssetIds(loans);
  if (!ids.size) return 0;
  return (assets ?? []).reduce((s, a) => (ids.has(a.id) ? s + assetValue(a) : s), 0);
}

const dayText = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

/**
 * The most urgent gold-loan Health line, or null:
 *   the loan is above the lender's limit of the gold's value (warn), or
 *   its pay-back date is within LOAN_END_SOON_DAYS or has passed (warn).
 * Applies to loans you owe that have gold pledged or are gold loans.
 */
export function goldLoanCheck(loans = [], assets = [], now = new Date()) {
  let best = null;
  const consider = (c) => { if (!best || c.rank > best.rank) best = c; };
  for (const loan of loans ?? []) {
    if (!isOpenLoan(loan) || loan.direction !== 'owed_by_me') continue;
    const pledge = pledgeSummary(loan, assets, now);
    if (!pledge && loan.kind !== 'gold') continue;

    if (pledge?.level === 'high') {
      const pct = Math.round(pledge.ltvPct);
      consider({
        rank: 2 + pct / 1000,
        check: {
          key: 'gold_loan',
          label: 'Gold loan',
          detail: `${loan.name} is ${pct}% of the gold's value. Lenders usually lend up to ${GOLD_LTV_LIMIT}%, so they may ask you to pay part back or pledge more gold`,
          status: 'warn',
          statusLabel: `${pct}%`,
          loanId: loan.id,
        },
      });
    }

    const by = loan.repayByDate ? new Date(loan.repayByDate) : null;
    if (by && Number.isFinite(by.getTime())) {
      const days = Math.round((new Date(by.getFullYear(), by.getMonth(), by.getDate())
        - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / DAY);
      if (days <= LOAN_END_SOON_DAYS) {
        const late = days < 0;
        consider({
          rank: late ? 1.9 : 1 + (LOAN_END_SOON_DAYS - days) / 1000,
          check: {
            key: 'gold_loan',
            label: 'Loan ending',
            detail: late
              ? `${loan.name} ended ${-days} day${days === -1 ? '' : 's'} ago. Renew or close it`
              : days === 0 ? `${loan.name} ends today. Renew or close it` : `${loan.name} ends ${dayText(by)}. Renew or close it`,
            status: 'warn',
            statusLabel: late ? 'Overdue' : days === 0 ? 'Today' : `${days} day${days === 1 ? '' : 's'}`,
            loanId: loan.id,
          },
        });
      }
    }
  }
  return best ? best.check : null;
}
