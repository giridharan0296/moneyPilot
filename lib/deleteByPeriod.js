// Delete by period: works out which entries fall inside a date range so the
// screen can preview them and then delete them in one go.
//
// Rows that other records depend on are kept, never deleted here:
//   - transactions made by a loan or a transfer (linkedLoanId /
//     linkedTransferId): their loan or transfer owns them, and deleting them
//     alone would leave that record pointing at nothing.
//   - lend, borrow, repayment and loan-payment transfers: deleting one also
//     changes a net-worth item or loan balance, which has to be done one at
//     a time from the transfer itself.
// Plain account-to-account transfers are safe to remove.

import { openingLotsFromSaved } from './openingPositions';

export const PERIOD_KINDS = [
  { id: 'expense', label: 'Expenses' },
  { id: 'income', label: 'Income' },
  { id: 'investment', label: 'Investments' },
  { id: 'transfer', label: 'Transfers' },
];

export function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function endOfDay(date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

// Quick ranges offered on the screen. `now` is passed in so tests are stable.
export function presetRange(id, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  switch (id) {
    case 'this_month':
      return { from: new Date(y, m, 1), to: endOfDay(now) };
    case 'last_month':
      return { from: new Date(y, m - 1, 1), to: endOfDay(new Date(y, m, 0)) };
    case 'this_year':
      return { from: new Date(y, 0, 1), to: endOfDay(now) };
    case 'last_year':
      return { from: new Date(y - 1, 0, 1), to: endOfDay(new Date(y - 1, 11, 31)) };
    default:
      return null;
  }
}

function inRange(row, fromMs, toMs) {
  const t = Date.parse(row?.createdAt);
  return Number.isFinite(t) && t >= fromMs && t <= toMs;
}

export function isLockedTransaction(tx) {
  return !!(tx?.linkedLoanId || tx?.linkedTransferId);
}

export function isRemovableTransfer(t) {
  return t?.kind === 'internal_transfer' && !t?.linkedLoanId;
}

// Returns, per kind, the ids to delete and how many matching rows are kept.
//   { byKind: { expense: { ids, amount, kept }, ... }, total, kept }
export function planPeriodDelete({
  expenses = [], income = [], investments = [], transfers = [],
  from, to, kinds = [],
}) {
  const fromMs = startOfDay(from).getTime();
  const toMs = endOfDay(to).getTime();
  const lists = { expense: expenses, income, investment: investments, transfer: transfers };
  const byKind = {};
  let total = 0;
  let kept = 0;
  for (const { id: kind } of PERIOD_KINDS) {
    const entry = { ids: [], amount: 0, kept: 0 };
    if (kinds.includes(kind) && fromMs <= toMs) {
      const removable = kind === 'transfer' ? isRemovableTransfer : (tx) => !isLockedTransaction(tx);
      for (const row of lists[kind]) {
        if (!inRange(row, fromMs, toMs)) continue;
        if (removable(row)) {
          entry.ids.push(row.id);
          entry.amount += Number(row.amount) || 0;
        } else {
          entry.kept += 1;
        }
      }
    }
    byKind[kind] = entry;
    total += entry.ids.length;
    kept += entry.kept;
  }
  return { byKind, total, kept };
}

/**
 * What else must go when investments are deleted in bulk, so Portfolio and
 * Net Worth don't keep holdings whose entries are gone (same rules as a
 * single delete in TransactionsList):
 *   - an entry that saved opening lots removes those lots;
 *   - a plain purchase removes the instrument's opening positions only when
 *     no other entry for that broker + symbol is left.
 * Returns { lotIds, instruments: [{ broker, symbol }] }.
 */
export function openingCleanupForDeleted(investments = [], deletedIds = []) {
  const gone = new Set(deletedIds);
  const lotIds = [];
  const instruments = [];
  const seen = new Set();
  const left = investments.filter((tx) => !gone.has(tx.id));
  const sym = (s) => String(s ?? '').toUpperCase();
  for (const tx of investments) {
    if (!gone.has(tx.id)) continue;
    if (tx.openingPosition) {
      for (const lot of openingLotsFromSaved(tx.openingPosition)) if (lot?.id) lotIds.push(lot.id);
      continue;
    }
    if (!tx.instrumentSymbol || !tx.brokerId) continue;
    const key = `${tx.brokerId}|${sym(tx.instrumentSymbol)}`;
    if (seen.has(key)) continue;
    const stillLogged = left.some((o) => o.brokerId === tx.brokerId && sym(o.instrumentSymbol) === sym(tx.instrumentSymbol));
    if (stillLogged) continue;
    seen.add(key);
    instruments.push({ broker: tx.brokerId, symbol: tx.instrumentSymbol });
  }
  return { lotIds: [...new Set(lotIds)], instruments };
}
