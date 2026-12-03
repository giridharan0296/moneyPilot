// ----------------------------------------------------------------------------
// importReview.js — the review step every file import shares: one list of
// rows the user can check and fix before anything is saved. Pure: no React,
// no I/O.
//
//   parser result ─► fromBankResult / fromTransactionResult ─► entries
//   entries + user edits ─► applyRowEdits ─► reviewed entries
//   reviewed entries ─► summarizeEntries (what the preview shows)
//                    └► buildRecords    (exactly what gets saved)
//
// The preview totals and the saved records come from the SAME reviewed
// entries, so the numbers on the Import button are the numbers that land in
// the app (tests/importReview.test.js checks this end to end).
//
// An entry:
//   { key, rowNum, status, reason, kind, record, raw, flags, edited }
//   status: 'ready'     — will be saved
//           'problem'   — can't be saved as is (bad amount or date)
//           'duplicate' — looks like something already saved or an earlier
//                         row of the same file; skipped unless "import anyway"
//           'skipped'   — not a transaction (blank, totals line), dated in
//                         the future, or the user skipped it
//   kind:   'expense' | 'income' | 'investment' | 'transfer' | 'loan'
//           ('loan' = a repayment of one of your loans: record is
//           { loanId, loanLabel, accountId, amount, note, createdAt })
//   record: the transaction / transfer to save, or null when it can't be built
//   raw:    { date, amount, note, … } the file's own text, for display
// ----------------------------------------------------------------------------

import { checkImportDate, parseAmount } from './importValues';
import { localDayKey, parseDate, resolveImportType } from './parseTransactions';
import { lookupRate, roundMoney } from './currency';

// Types a row can be switched to in the editor.
export const KINDS = ['expense', 'income', 'investment', 'transfer'];
// Everything a reviewed row can be saved as (totals, buildRecords).
export const RECORD_KINDS = [...KINDS, 'loan'];
// Kinds with no category: a transfer moves money between your accounts and a
// loan repayment pays down a loan.
const NO_CATEGORY = new Set(['transfer', 'loan']);

// ---------- From parser results ---------------------------------------------

/** Entries from lib/parseBankStatement.js#parseBankStatement. */
export function fromBankResult(result, { now = new Date() } = {}) {
  const entries = (result?.rowPreviews ?? []).map((row) => {
    const kind = row.kind ?? (row.transaction ? 'expense' : null);
    let status = row.status === 'ready' ? 'ready' : row.status;
    if (status === 'skipped' && row.problem) status = 'problem';
    return {
      key: `r${row.rowNum}`,
      rowNum: row.rowNum,
      status,
      reason: row.reason ?? null,
      kind: kind ?? row.guessKind ?? 'expense',
      record: row.transaction ?? null,
      raw: { ...row.raw, note: row.raw?.narration ?? '' },
      flags: { ...(row.flags ?? {}) },
      edited: false,
    };
  });
  return finishEntries(entries, { now });
}

/**
 * Entries from lib/parseTransactions.js#parseTransactions or #parseTransfers.
 * `type` is the single import type ('expense' | 'income' | 'investment' |
 * 'transfer'), or null for a mixed file whose rows carry `importType`.
 * Parse with skipDuplicates: false so duplicate rows still have a record —
 * `skipDuplicates` here decides their starting status.
 */
export function fromTransactionResult(result, { type = null, skipDuplicates = true, now = new Date() } = {}) {
  const entries = (result?.rowPreviews ?? []).map((row) => {
    const record = row.transaction ?? row.transfer ?? row.loanPayment ?? null;
    let kind;
    if (row.transfer) kind = 'transfer';
    else if (row.loanPayment) kind = 'loan';
    else kind = record?.importType ?? type ?? resolveImportType(row.raw?.type) ?? 'expense';
    // A transfer whose target is not one of your accounts or loans waits for
    // a choice under Value mapping; until then it is left out, not an error.
    if (row.flags?.unknownTarget) kind = 'transfer';
    let status = row.status === 'valid' ? 'ready' : 'skipped';
    let reason = row.reason ?? null;
    // Rows the parser could not read are problems to fix, not noise; rows
    // of a type the user left out of the import are simply skipped.
    if (status === 'skipped' && !/not part of this import/i.test(reason ?? '') && !row.flags?.unknownTarget) status = 'problem';
    if (row.flags?.possibleDuplicate) {
      if (status === 'skipped' || status === 'problem' || skipDuplicates) {
        status = record ? 'duplicate' : 'problem';
        reason = 'Same date, amount and note as an entry you already have.';
      }
    }
    return {
      key: `r${row.rowNum}`,
      rowNum: row.rowNum,
      status,
      reason: status === 'ready' ? null : reason,
      kind,
      record,
      raw: { ...(row.raw ?? {}) },
      flags: { ...(row.flags ?? {}) },
      edited: false,
    };
  });
  return finishEntries(entries, { now, skipDuplicates });
}

// Shared last pass: future-dated rows are left out (skipped — the user can
// still correct a mistyped date) and a row repeating an earlier row of the
// same file is flagged as a duplicate.
function finishEntries(entries, { now, skipDuplicates = true }) {
  const withDates = entries.map((e) => {
    if (e.status !== 'ready' || !e.record) return e;
    const dateProblem = checkImportDate(new Date(e.record.createdAt), { now });
    if (!dateProblem) return e;
    if (/future/.test(dateProblem)) {
      return { ...e, status: 'skipped', reason: 'Dated in the future, so it is left out.', flags: { ...e.flags, futureDate: true } };
    }
    return { ...e, status: 'problem', reason: dateProblem };
  });
  return skipDuplicates ? markInFileDuplicates(withDates) : withDates;
}

// ---------- Duplicates inside one file ---------------------------------------

function noteSig(note) {
  return String(note ?? '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 40);
}

/** Key two rows share when they are very likely the same transaction. */
export function entryDupKey(entry) {
  const r = entry.record;
  if (!r) return null;
  const cents = Math.round(Math.abs(Number(r.amount) || 0) * 100);
  return [entry.kind, r.accountId ?? '', r.targetAccountId ?? r.loanId ?? '', localDayKey(r.createdAt), cents, noteSig(r.note)].join('|');
}

/**
 * A ready row that repeats an earlier ready row of the same file (same kind,
 * account, day, amount and description) becomes a 'duplicate' pointing at
 * that row. Two genuinely separate ₹20 teas on one day usually differ in
 * their UPI reference, so they don't collide; when they do, "Import anyway"
 * keeps both.
 */
export function markInFileDuplicates(entries) {
  const firstRow = new Map();
  return entries.map((e) => {
    if (e.status !== 'ready') return e;
    const key = entryDupKey(e);
    if (!key) return e;
    if (firstRow.has(key)) {
      return {
        ...e,
        status: 'duplicate',
        reason: `Same date, amount and description as row ${firstRow.get(key)} of this file.`,
        flags: { ...e.flags, inFileDuplicateOf: firstRow.get(key) },
      };
    }
    firstRow.set(key, e.rowNum);
    return e;
  });
}

// ---------- Account currency -----------------------------------------------

/**
 * Rows saved into an account kept in another currency take that currency
 * (with the saved exchange rate), exactly like a row typed into that account
 * by hand. A row that already carries a currency (Currency column) keeps it.
 * No rate for the account's currency → the row becomes a problem; it is
 * never booked as if it were the base currency.
 */
export function applyAccountCurrency(entries, { accounts = [], baseCurrency = 'INR', fxRates = {} } = {}) {
  const base = String(baseCurrency).toUpperCase();
  const byId = new Map(accounts.map((a) => [a.id, a]));
  return entries.map((e) => {
    if (e.status !== 'ready' || !e.record || NO_CATEGORY.has(e.kind) || e.record.currency) return e;
    const cur = String(byId.get(e.record.accountId)?.currency ?? base).toUpperCase();
    if (cur === base) return e;
    const rate = lookupRate(fxRates, cur, base)?.rate;
    if (!(rate > 0)) {
      return { ...e, status: 'problem', reason: `This account is in ${cur} and there is no ${cur} → ${base} rate. Add one in Settings → Currency.` };
    }
    return {
      ...e,
      record: { ...e.record, currency: cur, fxRate: rate, amountInBase: roundMoney(e.record.amount * rate) },
    };
  });
}

// ---------- User edits --------------------------------------------------------

/**
 * Apply the user's fixes. `edits` maps entry key → patch:
 *   { skip, importAnyway, date (ISO), amount (number or text), kind,
 *     categoryId, subCategoryId, accountId, note }
 * `ctx`: { categoriesByKind, accounts, fallbackCategoryByKind,
 *          defaultAccountId, now, idPrefix }
 * Every edited row is validated again; a row only becomes ready when it has a
 * positive amount, a real date, a category of its kind and an account.
 */
export function applyRowEdits(entries, edits = {}, ctx = {}) {
  const {
    categoriesByKind = null,
    accounts = null,
    fallbackCategoryByKind = {},
    defaultAccountId = null,
    now = new Date(),
    idPrefix = 'imp_fix',
  } = ctx;
  return entries.map((entry) => {
    const e = edits?.[entry.key];
    if (!e) return entry;
    if (e.skip) {
      return { ...entry, status: 'skipped', reason: 'You skipped this row.', edited: true, flags: { ...entry.flags, userSkipped: true } };
    }
    const kind = e.kind && KINDS.includes(e.kind) ? e.kind : entry.kind;
    const base = entry.record ?? {
      id: `${idPrefix}_${entry.rowNum}`,
      amount: null,
      categoryId: null,
      subCategoryId: null,
      accountId: defaultAccountId,
      note: String(entry.raw?.note ?? '').trim(),
      tags: [],
      // The file's own date when it can be read, so fixing only the amount
      // of a row is enough.
      createdAt: parseDate(entry.raw?.date, { order: ctx.dateOrder })?.toISOString() ?? null,
    };
    const record = { ...base };
    const problems = [];

    if (e.amount !== undefined) {
      const parsed = typeof e.amount === 'number' ? { value: e.amount } : parseAmount(e.amount);
      if (parsed.error || parsed.value == null) problems.push('Enter an amount.');
      else record.amount = roundMoney(Math.abs(parsed.value));
    }
    if (e.date !== undefined) record.createdAt = e.date;
    if (e.note !== undefined) record.note = String(e.note ?? '').trim();
    if (e.accountId !== undefined) record.accountId = e.accountId;

    if (kind !== entry.kind && !NO_CATEGORY.has(kind)) {
      // A new kind needs a category of that kind.
      record.categoryId = fallbackCategoryByKind[kind] ?? null;
      record.subCategoryId = null;
      if (record.importType) record.importType = kind;
    }
    if (e.categoryId !== undefined) {
      record.categoryId = e.categoryId;
      record.subCategoryId = e.subCategoryId ?? null;
    }
    if (record.currency && record.fxRate > 0 && record.amount != null) {
      record.amountInBase = roundMoney(record.amount * record.fxRate);
    }
    if (record.importType && !NO_CATEGORY.has(kind)) record.importType = kind;
    if (!record.categoryId && !NO_CATEGORY.has(kind)) record.categoryId = fallbackCategoryByKind[kind] ?? null;
    // Switched away from a loan repayment: it no longer pays the loan.
    if (kind !== 'loan' && record.loanId) {
      delete record.loanId;
      delete record.loanLabel;
    }
    if (!record.accountId) record.accountId = defaultAccountId;
    if (kind !== 'expense') delete record.isRefund;

    // ---- validate ----
    if (!(Number(record.amount) > 0)) problems.push('The amount must be more than zero.');
    const date = record.createdAt ? new Date(record.createdAt) : null;
    const dateProblem = checkImportDate(date, { now });
    // Future dates are never imported, even with "import anyway".
    if (dateProblem) problems.push(dateProblem);
    if (!NO_CATEGORY.has(kind)) {
      const cats = categoriesByKind?.[kind];
      if (!record.categoryId) problems.push(`Pick a ${kind} category.`);
      else if (cats && !cats.some((c) => c.id === record.categoryId)) problems.push(`Pick a ${kind} category.`);
    } else if (record.accountId && record.accountId === record.targetAccountId) {
      problems.push('From and To accounts must be different.');
    }
    if (!record.accountId) problems.push('Pick an account.');
    else if (accounts && !accounts.some((a) => a.id === record.accountId)) problems.push('Pick an account.');

    let status = problems.length ? 'problem' : 'ready';
    let reason = problems[0] ?? null;
    if (status === 'ready' && entry.status === 'duplicate' && !e.importAnyway) {
      status = 'duplicate';
      reason = entry.reason;
    }
    return {
      ...entry,
      kind,
      record,
      status,
      reason,
      edited: true,
      flags: { ...entry.flags, importAnyway: !!e.importAnyway },
    };
  });
}

/** Merge one patch into every listed key (bulk "set category / type"). */
export function bulkEdit(edits, keys, patch) {
  const next = { ...(edits ?? {}) };
  for (const key of keys ?? []) next[key] = { ...(next[key] ?? {}), ...patch };
  return next;
}

// ---------- Totals ------------------------------------------------------------

/** Base-currency value of a record (its snapshot when foreign). */
export function baseValueOf(record) {
  const v = record?.amountInBase != null && record.currency ? record.amountInBase : record?.amount;
  return Number(v) || 0;
}

/**
 * What the preview shows. Sums are in the base currency (foreign rows use
 * their saved conversion) and are added in whole paise, so they match the
 * saved records to the paisa.
 */
export function summarizeEntries(entries) {
  const byKind = Object.fromEntries(RECORD_KINDS.map((k) => [k, { count: 0, sum: 0 }]));
  const paise = Object.fromEntries(RECORD_KINDS.map((k) => [k, 0]));
  const counts = { total: entries.length, ready: 0, problems: 0, duplicates: 0, skipped: 0, edited: 0 };
  const currencies = new Set();
  let from = null;
  let to = null;
  for (const e of entries) {
    if (e.edited) counts.edited += 1;
    if (e.status === 'problem') counts.problems += 1;
    else if (e.status === 'duplicate') counts.duplicates += 1;
    else if (e.status === 'skipped') counts.skipped += 1;
    if (e.status !== 'ready' || !e.record) continue;
    counts.ready += 1;
    byKind[e.kind].count += 1;
    paise[e.kind] += Math.round(baseValueOf(e.record) * 100);
    if (e.record.currency) currencies.add(e.record.currency);
    const at = e.record.createdAt;
    if (!from || at < from) from = at;
    if (!to || at > to) to = at;
  }
  for (const k of RECORD_KINDS) byKind[k].sum = paise[k] / 100;
  return {
    ...counts,
    byKind,
    // Money in minus money out across the rows that will be saved.
    net: (paise.income - paise.expense - paise.investment) / 100,
    dateFrom: from,
    dateTo: to,
    foreignCurrencies: [...currencies],
  };
}

// ---------- Rows that look like investments ---------------------------------

function labelKey(s) {
  return String(s ?? '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// The investment category (and sub-category) a file's category text names,
// when none of your expense categories has that name.
function investmentMatch(raw, categoriesByKind) {
  const keys = [labelKey(raw?.category), labelKey(raw?.subCategory)].filter(Boolean);
  if (keys.length === 0) return null;
  const has = (cats, key) => (cats ?? []).some((c) => labelKey(c.label) === key
    || (c.subCategories ?? []).some((sc) => labelKey(sc.label) === key));
  for (const key of keys) {
    if (has(categoriesByKind?.expense, key)) return null;
  }
  const subKey = labelKey(raw?.subCategory);
  for (const c of categoriesByKind?.investment ?? []) {
    const subs = c.subCategories ?? [];
    if (keys.includes(labelKey(c.label))) {
      const sub = subKey ? subs.find((sc) => labelKey(sc.label) === subKey) : null;
      return { categoryId: c.id, subCategoryId: sub?.id ?? null, label: c.label };
    }
    const sub = subs.find((sc) => keys.includes(labelKey(sc.label)));
    if (sub) return { categoryId: c.id, subCategoryId: sub.id, label: c.label };
  }
  return null;
}

/**
 * Expense rows whose category in the file is one of YOUR investment
 * categories (and not an expense category) — apps and banks often record a
 * SIP or ETF purchase as an expense. Works for any file layout: it compares
 * the file's Category / Sub-category text with your own categories.
 * Returns { keys, count, sum, labels } for the preview's suggestion line.
 */
export function suggestInvestments(entries, categoriesByKind) {
  const keys = [];
  const labels = new Set();
  let paise = 0;
  for (const e of entries) {
    if (e.kind !== 'expense' || !e.record || e.edited) continue;
    if (e.status !== 'ready' && e.status !== 'duplicate') continue;
    // Only when the row did not match an expense category of its own.
    if (e.flags && e.flags.usedFallbackCategory === false) continue;
    const m = investmentMatch(e.raw, categoriesByKind);
    if (!m) continue;
    keys.push(e.key);
    labels.add(m.label);
    if (e.status === 'ready') paise += Math.round(baseValueOf(e.record) * 100);
  }
  return { keys, count: keys.length, sum: paise / 100, labels: [...labels] };
}

/** Turn the suggested rows into investments in the matched category. */
export function applyInvestmentSuggestion(entries, suggestion, categoriesByKind) {
  if (!suggestion?.count) return entries;
  const pick = new Set(suggestion.keys);
  return entries.map((e) => {
    if (!pick.has(e.key) || e.kind !== 'expense' || e.edited) return e;
    const m = investmentMatch(e.raw, categoriesByKind);
    if (!m) return e;
    return {
      ...e,
      kind: 'investment',
      record: { ...e.record, categoryId: m.categoryId, subCategoryId: m.subCategoryId, importType: 'investment' },
      flags: { ...e.flags, suggestedInvestment: true, usedFallbackCategory: false },
    };
  });
}

/** The records to save, grouped by kind — only ready rows. */
export function buildRecords(entries) {
  const out = Object.fromEntries(RECORD_KINDS.map((k) => [k, []]));
  for (const e of entries) {
    if (e.status !== 'ready' || !e.record) continue;
    out[e.kind].push({ ...e.record, amount: roundMoney(e.record.amount) });
  }
  return out;
}

/** "Import 138 entries" — the exact count the button promises. */
export function importButtonLabel(summary, noun = 'entr') {
  const n = summary?.ready ?? 0;
  if (noun === 'entr') return `Import ${n} entr${n === 1 ? 'y' : 'ies'}`;
  return `Import ${n} ${noun}${n === 1 ? '' : 's'}`;
}

// ---------- Running balance check ---------------------------------------------

/**
 * Bank statements carry a running balance. Each row should move it by its own
 * amount: previous balance − debit + credit = this balance (within 0.01).
 * Works for files listed oldest-first or newest-first.
 *
 * `rows`: [{ rowNum, debit, credit, balance }] in file order, amounts as
 * positive numbers (0 when empty), balance a number or null.
 * Returns { checked, mismatches: [rowNum], opening, closing, credits,
 *           debits, ok } — ok is null when there is nothing to check.
 */
export function checkRunningBalance(rows) {
  const list = (rows ?? []).filter((r) => Number.isFinite(r.balance));
  if (list.length < 2) return { checked: 0, mismatches: [], ok: null };
  const fits = (prev, cur) => Math.abs(prev.balance - cur.debit + cur.credit - cur.balance) < 0.011;
  let forward = 0;
  let backward = 0;
  for (let i = 1; i < list.length; i++) {
    if (fits(list[i - 1], list[i])) forward += 1;
    if (fits(list[i], list[i - 1])) backward += 1;
  }
  const ordered = backward > forward ? [...list].reverse() : list;
  const mismatches = [];
  let debitsP = 0;
  let creditsP = 0;
  for (let i = 0; i < ordered.length; i++) {
    debitsP += Math.round(ordered[i].debit * 100);
    creditsP += Math.round(ordered[i].credit * 100);
    if (i > 0 && !fits(ordered[i - 1], ordered[i])) mismatches.push(ordered[i].rowNum);
  }
  const first = ordered[0];
  const openingP = Math.round(first.balance * 100) + Math.round(first.debit * 100) - Math.round(first.credit * 100);
  const closingP = Math.round(ordered[ordered.length - 1].balance * 100);
  const identity = Math.abs(openingP + creditsP - debitsP - closingP) <= 1;
  return {
    checked: ordered.length,
    mismatches,
    opening: openingP / 100,
    closing: closingP / 100,
    credits: creditsP / 100,
    debits: debitsP / 100,
    newestFirst: backward > forward,
    ok: mismatches.length === 0 && identity,
  };
}
