// ----------------------------------------------------------------------------
// Convert an array of transactions into a CSV string.
// Pure function — takes data, returns a string. No file I/O here; that
// belongs in the caller so this stays easy to test.
//
// CSV columns:
//   Type, Date, Amount, Category, Sub-category, Account, Note, Tags, Voice Note,
//   Currency, Rate, To Account
//
// Transfers (optional `data.transfers`):
//   * Between your own accounts → Type "Transfer", Account = from, To Account
//     = to. That is the shape the CSV importer reads back as a transfer.
//   * Lend / borrow / repayments / loan rows → Type is the kind ("Lend",
//     "Loan repayment", …), Sub-category the person or loan. The importer
//     does not create those (they change Net Worth items), so on re-import
//     they are skipped with "Unrecognized type" instead of guessed at.
//   Transfer amounts are in the source account's currency; Currency is filled
//   when that differs from the base currency.
//
// Currency / Rate are blank for base-currency rows. They are written LAST so
// files exported before they existed (and any importer that maps by header
// name) keep working. Amount is always in the row's own currency.
//
// Text cells that start with = + - @ (or a tab / CR) are prefixed with a single
// quote so Excel / Sheets show them as text instead of running them as a
// formula. lib/parseTransactions.js strips that quote again on import.
//
// Tags are joined with ';' (semicolons) inside a single cell to keep the
// column count stable across rows. Importers can split on ';' to recover
// the list. Commas inside tags shouldn't happen (TagInput strips them) but
// the CSV cell quoting handles any pathological cases anyway.
// ----------------------------------------------------------------------------

// Correctly quote a CSV cell:
//   - Wrap in quotes if it contains comma, quote, or newline
//   - Escape internal quotes by doubling them ("" instead of ")
function csvCell(value) {
  const s = value == null ? '' : String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

// Spreadsheet formula injection guard (OWASP "CSV injection"): a note such as
// =HYPERLINK("http://evil","x") would otherwise execute when the file is opened.
// Only for free-text columns — numeric columns never start with these chars.
const FORMULA_LEAD = /^[=+@\t\r-]/;
function textCell(value) {
  const s = value == null ? '' : String(value);
  return FORMULA_LEAD.test(s) ? `'${s}` : s;
}

function csvRow(cells) {
  return cells.map(csvCell).join(',');
}

// Look up a category/account name for a given item.
// Falls back to the raw id if the master data doesn't have it anymore.
function labelFor(list, id, fallback = '') {
  if (!id) return fallback;
  const found = list.find((x) => x.id === id);
  return found ? found.label : id;
}

// Look up a sub-category name. Scoped inside its parent category — we need
// both ids to resolve. Returns '' if the sub is missing (deleted, or the
// transaction never had one).
function subLabelFor(catList, categoryId, subCategoryId) {
  if (!categoryId || !subCategoryId) return '';
  const parent = catList.find((x) => x.id === categoryId);
  const sub = parent?.subCategories?.find((s) => s.id === subCategoryId);
  return sub ? sub.label : subCategoryId;
}

import { KIND_META } from './transfers';

// Build the full CSV file content.
//
// data shape (as passed by the caller):
//   {
//     income:      [...],
//     expenses:    [...],
//     investments: [...],
//     transfers:   [...],   // optional
//   }
//
// masterData shape:
//   { categories: { income, expense, investment }, accounts, baseCurrency? }
export default function buildCsv(data, masterData) {
  const { categories, accounts, baseCurrency = null } = masterData;

  const rows = [
    csvRow(['Type', 'Date', 'Amount', 'Category', 'Sub-category', 'Account', 'Note', 'Tags', 'Voice Note', 'Currency', 'Rate', 'To Account']),
  ];

  const combined = [
    ...(data.income ?? []).map((i) => ({ ...i, __type: 'Income', catList: categories.income })),
    ...(data.expenses ?? []).map((e) => ({ ...e, __type: 'Expense', catList: categories.expense })),
    ...(data.investments ?? []).map((v) => ({ ...v, __type: 'Investment', catList: categories.investment })),
    ...(data.transfers ?? []).map((t) => ({ ...t, __transfer: true })),
  ];

  // Sort by date ascending — nicer for reading in Excel/Sheets.
  // A missing / unparseable date sorts first instead of making the comparator NaN.
  const stamp = (t) => { const n = new Date(t.createdAt).getTime(); return Number.isNaN(n) ? 0 : n; };
  combined.sort((a, b) => stamp(a) - stamp(b));

  for (const item of combined) {
    // Voice notes are audio files on the device; they can't be embedded
    // in a CSV. We just record whether one exists (and its duration) so
    // the row is self-describing when read in Excel/Sheets.
    const voiceHint = item.voiceNote?.file
      ? `yes (${item.voiceNote.duration ?? '?'}s)`
      : '';
    const tagsStr = Array.isArray(item.tags) ? item.tags.join(';') : '';
    const amount = Number(item.amount);
    if (item.__transfer) {
      rows.push(transferRow(item, { accounts, baseCurrency, tagsStr, amount }));
      continue;
    }
    const rate = Number(item.fxRate);
    rows.push(
      csvRow([
        item.isRefund ? 'Expense refund' : item.__type,
        formatDate(item.createdAt),
        (Number.isFinite(amount) ? Math.abs(amount) : 0).toFixed(2),
        textCell(labelFor(item.catList, item.categoryId, 'Unknown')),
        textCell(subLabelFor(item.catList, item.categoryId, item.subCategoryId)),
        textCell(labelFor(accounts, item.accountId, '')),
        textCell(item.note ?? ''),
        textCell(tagsStr),
        voiceHint,
        item.currency ?? '',
        item.currency && Number.isFinite(rate) && rate > 0 ? String(rate) : '',
        '',
      ]),
    );
  }

  // Leading BOM so Excel opens the file as UTF-8 (₹, é and emoji in notes
  // otherwise turn into mojibake). parseCSVRaw strips it again.
  return '﻿' + rows.join('\n');
}

function transferRow(t, { accounts, baseCurrency, tagsStr, amount }) {
  const isMove = t.kind === 'internal_transfer';
  const from = accounts.find((a) => a.id === t.accountId);
  const currency = String(from?.currency ?? baseCurrency ?? '').toUpperCase();
  const foreign = baseCurrency && currency && currency !== String(baseCurrency).toUpperCase();
  return csvRow([
    isMove ? 'Transfer' : (KIND_META[t.kind]?.label ?? t.kind),
    formatDate(t.createdAt),
    (Number.isFinite(amount) ? amount : 0).toFixed(2),
    textCell(KIND_META[t.kind]?.label ?? ''),
    textCell(isMove ? '' : (t.counterpartyName ?? '')),
    textCell(labelFor(accounts, t.accountId, '')),
    textCell(t.note ?? ''),
    textCell(tagsStr),
    '',
    foreign ? currency : '',
    '',
    textCell(isMove ? labelFor(accounts, t.targetAccountId, '') : ''),
  ]);
}

function formatDate(iso) {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}
