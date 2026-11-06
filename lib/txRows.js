// ----------------------------------------------------------------------------
// txRows — pure helpers that map in-memory transactions to SQLite rows and
// work out what changed between two versions of a list.
//
// Each transaction is stored as ONE row:
//   * a handful of real columns (id, type, seq, date, amount, category, ...)
//     so the database can index and query them, and
//   * `data`, the full transaction as JSON, so no field is ever lost and the
//     app keeps working with the exact same objects it always has.
//
// `seq` preserves list order. The app keeps newest-first lists (new rows are
// prepended), so rows are loaded ORDER BY seq DESC; a new row gets a seq
// above every existing one.
// ----------------------------------------------------------------------------

export const TX_TYPES = ['expense', 'income', 'investment'];

function textOrNull(v) {
  return v == null || v === '' ? null : String(v);
}

function numberOrNull(v) {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? n : null;
}

/** Column values for one transaction (everything except seq/type is derived). */
export function toColumns(tx) {
  return {
    id: String(tx.id),
    created_at: textOrNull(tx.createdAt ?? tx.date),
    amount: numberOrNull(tx.amount) ?? 0,
    amount_in_base: numberOrNull(tx.amountInBase),
    currency: textOrNull(tx.currency),
    category_id: textOrNull(tx.categoryId),
    sub_category_id: textOrNull(tx.subCategoryId),
    account_id: textOrNull(tx.accountId),
    note: textOrNull(tx.note),
    linked_loan_id: textOrNull(tx.linkedLoanId),
    linked_transfer_id: textOrNull(tx.linkedTransferId),
    // must / need / want, only when picked on the entry itself. When empty the
    // category default applies, which is worked out in code (lib/nature.js).
    nature: textOrNull(tx.nature),
    data: JSON.stringify(tx),
  };
}

/** Column values for one planned payment. */
export function toPlannedColumns(item) {
  return {
    id: String(item.id),
    type: textOrNull(item.type),
    status: textOrNull(item.status) ?? 'pending',
    due_date: textOrNull(item.dueDate),
    amount: numberOrNull(item.amount) ?? 0,
    category_id: textOrNull(item.categoryId),
    account_id: textOrNull(item.accountId),
    nature: textOrNull(item.nature),
    data: JSON.stringify(item),
  };
}

/** The original transaction object from a stored row. */
export function fromRow(row) {
  return JSON.parse(row.data);
}

/**
 * What must be written to turn `prevList` into `nextList`.
 *
 * Unchanged rows keep their object identity (React state updates build new
 * arrays but reuse untouched objects), so a reference check is enough and no
 * deep comparison is needed.
 *
 *   inserts  new rows, in `nextList` order (newest first)
 *   updates  rows whose object changed
 *   deletes  ids that disappeared
 */
export function planDiff(prevList, nextList) {
  const prev = new Map();
  for (const tx of prevList ?? []) prev.set(tx.id, tx);

  const inserts = [];
  const updates = [];
  const seen = new Set();
  for (const tx of nextList ?? []) {
    if (seen.has(tx.id)) continue; // a duplicate id would break the primary key
    seen.add(tx.id);
    const before = prev.get(tx.id);
    if (before === undefined) inserts.push(tx);
    else if (before !== tx) updates.push(tx);
  }

  const deletes = [];
  for (const id of prev.keys()) if (!seen.has(id)) deletes.push(id);

  return { inserts, updates, deletes };
}

export function isEmptyPlan(plan) {
  return plan.inserts.length === 0 && plan.updates.length === 0 && plan.deletes.length === 0;
}
