// ----------------------------------------------------------------------------
// Refunds and cashback on a purchase.
//
// A refund is saved as an EXPENSE row with `isRefund: true` and a NEGATIVE
// amount (and amountInBase). Every total that adds up expenses (category
// spend, budgets, reports, safe to spend, account balances) therefore nets
// the refund off the spending it reverses, with no special case. Income is
// left alone: getting your own money back is not earning.
//
// Screens that show a single row use refundDisplay() to show it as money in.
// ----------------------------------------------------------------------------

export function isRefund(tx) {
  return tx?.isRefund === true;
}

/** Force the stored sign: refunds negative, everything else unchanged. */
export function refundSigned(value, refund) {
  const n = Number(value);
  if (!Number.isFinite(n)) return value;
  return refund ? -Math.abs(n) : n;
}

/** Positive amount for display or for an edit form. */
export function refundAbs(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.abs(n) : value;
}

/** Sign and amount to show for one expense row. */
export function refundDisplay(tx) {
  if (isRefund(tx)) return { refund: true, sign: '+', amount: refundAbs(tx.amount) };
  return { refund: false, sign: '−', amount: Number(tx?.amount) || 0 };
}

/** Income categories that usually mean money back for a purchase. */
export function looksLikePurchaseRefund(categoryId, subCategoryId) {
  if (categoryId === 'refund') return subCategoryId == null || subCategoryId === 'refund_purchase' || subCategoryId === 'refund_travel';
  return subCategoryId === 'other_cashback';
}
