// ----------------------------------------------------------------------------
// lentInterest — interest you receive on money you lent, booked as income.
//
// A loan you gave (direction 'owed_to_me') never moves your accounts for the
// principal, but the interest that comes in is real money in. Each received
// payment logged from now on carries `bookIncome: true`; this module works
// out the income row each such payment should have (Investment Income ›
// Interest on Money Lent) and the add / update / remove steps to get there.
// Payments logged before this existed have no flag and are left alone, so
// old balances don't change.
//
// Pure: tested without React. LoansContext applies the steps.
// ----------------------------------------------------------------------------

export const LENT_INTEREST_CATEGORY = 'investments';
export const LENT_INTEREST_SUBCATEGORY = 'income_loan_interest';
export const LENT_INTEREST_SOURCE = 'loan_interest_income';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** The income row a received payment should have, or null. */
export function lentInterestRow(loan, event, accountIdFallback = null) {
  if (!loan || loan.direction !== 'owed_to_me') return null;
  if (!event || event.kind !== 'emi' || event.bookIncome !== true) return null;
  const amount = round2(event.interest);
  if (!(amount > 0)) return null;
  const accountId = event.accountId ?? loan.disbursementAccountId ?? accountIdFallback;
  if (!accountId) return null;
  return {
    id: `tx_loanint_${event.id}`,
    amount,
    categoryId: LENT_INTEREST_CATEGORY,
    subCategoryId: LENT_INTEREST_SUBCATEGORY,
    accountId,
    note: `Interest · ${loan.lenderName || loan.name}`,
    createdAt: event.date,
    linkedLoanId: loan.id,
    linkedLoanEventId: event.id,
    generatedBy: LENT_INTEREST_SOURCE,
  };
}

/**
 * Steps to bring generated income rows in line with the loans.
 *   canGenerate(accountId, date) — false before the account's opening date
 * Returns [{ type: 'add', row } | { type: 'update', row } | { type: 'remove', id }].
 */
export function planLentInterestIncome({ loans = [], income = [], canGenerate = () => true } = {}) {
  const want = new Map();
  for (const loan of loans) {
    if (!loan || loan.direction !== 'owed_to_me') continue;
    for (const event of loan.events ?? []) {
      const row = lentInterestRow(loan, event);
      if (row && canGenerate(row.accountId, row.createdAt)) want.set(row.id, row);
    }
  }
  const ops = [];
  const have = new Map();
  for (const tx of income) {
    if (tx?.generatedBy !== LENT_INTEREST_SOURCE) continue;
    have.set(tx.id, tx);
    const row = want.get(tx.id);
    if (!row) {
      ops.push({ type: 'remove', id: tx.id });
      continue;
    }
    const changed = round2(tx.amount) !== row.amount
      || tx.accountId !== row.accountId
      || new Date(tx.createdAt).getTime() !== new Date(row.createdAt).getTime()
      || tx.note !== row.note;
    if (changed) ops.push({ type: 'update', row: { ...tx, ...row } });
  }
  for (const [id, row] of want) {
    if (!have.has(id)) ops.push({ type: 'add', row });
  }
  return ops;
}
