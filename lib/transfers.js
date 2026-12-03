// ----------------------------------------------------------------------------
// transfers.js — pure helpers + kind metadata for the Transfers feature.
//
// A Transfer is a balance-sheet movement (not income, not expense). Four
// kinds are supported:
//
//   lend            — I give money to someone
//                       cash out + create/increase a "Money Lent" ASSET
//   borrow          — I receive a loan
//                       cash in + create/increase a LIABILITY
//   repay_received  — Someone repays money I lent
//                       cash in + decrease the "Money Lent" asset
//                       (delete the asset when it reaches zero)
//   loan_repayment  — I pay back a loan
//                       cash out + decrease the liability by (amount − interest)
//                       interest portion is created as a linked EXPENSE txn
//
// Transfer shape:
//   {
//     id, kind, amount,
//     accountId,          // which cash account was used
//     counterpartyName,   // free text: "Rahul", "HDFC Bank"
//     linkedNetWorthId,   // asset id (lend / repay_received)
//                         // liability id (borrow / loan_repayment)
//     interestAmount,     // loan_repayment only; 0 otherwise
//     linkedExpenseId,    // loan_repayment with interest > 0 only
//     note, createdAt, voiceNote?
//   }
// ----------------------------------------------------------------------------

import { baseAmountOf } from './currency';

export const KIND_META = {
  loan_disbursement: {
    label: 'Loan disbursement',
    verb: 'received from',
    icon: 'download',
    cashDirection: 'in',
    ledger: 'liability',
    creates: false,
    color: '#0ea5e9',
    helper: 'Cash received from a formal loan. The loan ledger owns the linked liability.',
  },
  internal_transfer: {
    label: 'Between my accounts',
    verb: 'moved to',
    icon: 'arrow-right-left',
    cashDirection: 'between',
    ledger: null,
    creates: false,
    color: '#6366f1',
    helper: 'Moves cash between your own accounts. It is not income, spending, or a Net Worth movement.',
  },
  lend: {
    label: 'Lend',
    verb: 'lent to',
    icon: 'arrow-up-right',
    // Cash direction from the user's perspective. Used by the row amount
    // color / prefix logic.
    cashDirection: 'out',
    // The linked NetWorth item is an ASSET for lend/repay_received.
    ledger: 'asset',
    // Whether this kind CREATES a new NetWorth entry (vs picks an existing).
    creates: true,
    color: '#0ea5e9',
    helper: "Cash leaves your account. A Money Lent asset is created so you can track how much they still owe.",
  },
  borrow: {
    label: 'Borrow',
    verb: 'borrowed from',
    icon: 'loan',
    cashDirection: 'in',
    ledger: 'liability',
    creates: true,
    color: '#dc2626',
    helper: "Cash arrives in your account. A liability is created so the debt shows up in Net Worth.",
  },
  repay_received: {
    label: 'Repay received',
    verb: 'received from',
    icon: 'arrow-left',
    cashDirection: 'in',
    ledger: 'asset',
    creates: false,
    color: '#059669',
    helper: "Cash arrives. The Money Lent asset shrinks by this amount (and disappears when the debt is fully cleared).",
  },
  loan_repayment: {
    label: 'Loan repayment',
    verb: 'paid to',
    icon: 'arrow-right',
    cashDirection: 'out',
    ledger: 'liability',
    creates: false,
    color: '#f59e0b',
    helper: "Cash leaves. The liability shrinks by (amount − interest). Any interest portion is logged as a real expense.",
  },
};

export function kindLabel(kind) {
  return KIND_META[kind]?.label ?? kind;
}

// Which category is default for a lend / borrow. Read by TransfersContext
// when it auto-creates the NetWorth item. Picks a safe existing default
// from constants — user can change the category on the Net Worth screen.
//
// 'borrowed' (Money Borrowed) is chosen over 'personal' (Personal Loan)
// because Transfers is primarily aimed at informal loans (friends, family)
// rather than formal bank products. Users can re-categorize freely.
export function defaultNetWorthCategoryId(kind) {
  return {
    lend:           'lent',        // Money Lent asset category
    borrow:         'borrowed',    // Money Borrowed liability category
    repay_received: 'lent',
    loan_repayment: 'borrowed',
  }[kind] ?? null;
}

// Summary text shown under a transfer row: "Rahul · via HDFC Savings".
export function transferSubtitle(transfer, accounts) {
  const acc = accounts.find((a) => a.id === transfer.accountId);
  const target = accounts.find((a) => a.id === transfer.targetAccountId);
  if (transfer.kind === 'internal_transfer') {
    return [acc && `From ${acc.emoji} ${acc.label}`, target && `To ${target.emoji} ${target.label}`]
      .filter(Boolean)
      .join(' · ');
  }
  const parts = [];
  if (transfer.counterpartyName) parts.push(transfer.counterpartyName);
  if (acc) parts.push(`via ${acc.emoji} ${acc.label}`);
  return parts.join(' · ');
}

// The "impact" on the linked NetWorth item for a given kind + amount.
// Positive = increases the linked item's value (add to asset / add to
// liability). Negative = decreases it. Used by the context on create,
// and REVERSED on delete.
export function netWorthDelta(kind, amount, interestAmount = 0) {
  const amt = Number(amount) || 0;
  const int = Number(interestAmount) || 0;
  switch (kind) {
    case 'lend':           return amt;          // asset up
    case 'borrow':         return amt;          // liability up
    case 'repay_received': return -amt;         // asset down
    case 'loan_repayment': return -(amt - int); // liability down by principal
    case 'loan_disbursement': return 0;          // formal-loan ledger owns liability
    default:               return 0;
  }
}

// ---- Currency ---------------------------------------------------------------
//
// A transfer stores one amount, in its SOURCE account's currency (an own-
// account move is only allowed between same-currency accounts). Totals that
// mix transfers must convert each one to the base currency first.

/** The currency a transfer's amount is in. */
export function transferCurrency(transfer, accounts = [], baseCurrency = 'INR') {
  const account = accounts.find((a) => a.id === transfer?.accountId);
  return String(transfer?.currency ?? account?.currency ?? baseCurrency).toUpperCase();
}

/** A transfer's amount (or another face amount on it) in the base currency. */
export function transferAmountInBase(transfer, accounts, fxRates, baseCurrency, amount = transfer?.amount) {
  return baseAmountOf(
    { amount, currency: transferCurrency(transfer, accounts, baseCurrency) },
    fxRates,
    baseCurrency,
    'amount',
  );
}

// ---- Top routes ---------------------------------------------------------------

/**
 * Where money moves between your own accounts, biggest first:
 *   [{ key, fromAccountId, toAccountId, total, count }]
 * Only internal transfers (lend / borrow / loan rows have a person or loan on
 * the other side, not an account). `total` is in the base currency.
 */
export function topTransferRoutes(transfers, { accounts = [], fxRates, baseCurrency = 'INR', limit = 5 } = {}) {
  const routes = new Map();
  for (const t of transfers ?? []) {
    if (t?.kind !== 'internal_transfer' || !t.accountId || !t.targetAccountId) continue;
    const key = `${t.accountId}>${t.targetAccountId}`;
    const route = routes.get(key)
      ?? { key, fromAccountId: t.accountId, toAccountId: t.targetAccountId, total: 0, count: 0 };
    route.total += transferAmountInBase(t, accounts, fxRates, baseCurrency) || 0;
    route.count += 1;
    routes.set(key, route);
  }
  return [...routes.values()]
    .sort((a, b) => b.total - a.total || b.count - a.count)
    .slice(0, limit);
}
