// A Money Manager export (tests/fixtures/money-manager-export.csv): an
// "Income/Expense" type column with Expense / Income / Transfer-Out, the
// transfer's destination account in the Category column, emoji labels, a
// repeated "Account" header and DD/MM/YYYY HH:MM:SS dates.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { autoDetectMapping, transferToColumn } from '../lib/importColumns.js';
import { readImportFile } from '../lib/importFile.js';
import { applyInvestmentSuggestion, buildRecords, fromTransactionResult, suggestInvestments, summarizeEntries } from '../lib/importReview.js';
import { tableFromRaw } from '../lib/importTables.js';
import { parseTransactions } from '../lib/parseTransactions.js';

const file = path.join(import.meta.dirname, 'fixtures/money-manager-export.csv');
const cat = (id, label) => ({ id, label, subCategories: [] });
const CATEGORIES = {
  expense: [cat('food', 'Food'), cat('util', 'Utilities'), cat('oth', 'Other')],
  income: [cat('work', 'Work'), cat('oi', 'Other')],
  investment: [cat('inv', 'Investment')],
};
const ACCOUNTS = [
  { id: 'hdfc', label: 'HDFC Bank' },
  { id: 'sbi', label: 'SBI Bank' },
  { id: 'cash', label: 'In Hand cash' },
  { id: 'kite', label: 'Kite Account' },
];

async function importFile({ accountValueMap, loans, transferTargetMap } = {}) {
  const buf = fs.readFileSync(file);
  const read = await readImportFile({ name: 'moneymanager.csv', readBase64: async () => buf.toString('base64') });
  assert.equal(read.ok, true);
  const t = tableFromRaw(read.sheets[0].rawRows);
  const d = autoDetectMapping(t.headers);
  const rowMap = { categoryCol: d.categoryCol, subCategoryCol: d.subCategoryCol, accountCol: d.accountCol, noteCol: d.noteCol };
  const result = parseTransactions({
    rows: t.rows,
    mapping: d,
    type: null,
    allowedTypes: ['expense', 'income', 'investment', 'transfer'],
    categories: CATEGORIES.expense,
    categoriesByType: CATEGORIES,
    accounts: ACCOUNTS,
    fallbacksByType: { expense: { categoryId: 'oth' }, income: { categoryId: 'oi' }, investment: { categoryId: 'inv' } },
    mappingByType: {
      expense: rowMap,
      income: rowMap,
      investment: rowMap,
      transfer: { accountCol: d.accountCol, toAccountCol: transferToColumn(d), noteCol: d.noteCol },
    },
    accountValueMap,
    loans,
    transferTargetMap,
    existing: { expense: [], income: [], investment: [] },
    existingTransfers: [],
    skipDuplicates: false,
    baseCurrency: 'INR',
    firstRowNum: t.firstRowNum,
  });
  const entries = fromTransactionResult(result, { type: null, now: new Date(2026, 10, 22) });
  return { d, result, entries, summary: summarizeEntries(entries), records: buildRecords(entries) };
}

describe('Money Manager export', () => {
  it('finds the Income/Expense type column and takes transfer destinations from Category', async () => {
    const { d } = await importFile();
    assert.equal(d.typeCol, 'Income/Expense');
    assert.equal(d.amountCol, 'Amount');
    assert.equal(d.accountCol, 'Account');
    assert.equal(transferToColumn(d), 'Category');
  });

  it('reads every row with the right type, and the totals add up', async () => {
    const { summary } = await importFile();
    assert.equal(summary.total, 22);
    assert.deepEqual(
      Object.fromEntries(Object.entries(summary.byKind).map(([k, v]) => [k, [v.count, v.sum]])),
      { expense: [9, 35372.9], income: [4, 590473.52], investment: [0, 0], transfer: [7, 123744.81], loan: [0, 0] },
    );
  });

  it('transfers go between the right accounts, with the time of day kept', async () => {
    const { records } = await importFile();
    const t = records.transfer.find((r) => r.amount === 109200.47);
    assert.deepEqual([t.accountId, t.targetAccountId], ['hdfc', 'sbi']);
    const first = new Date(records.transfer.find((r) => r.amount === 4000 && r.targetAccountId === 'sbi').createdAt);
    assert.deepEqual([first.getFullYear(), first.getMonth(), first.getDate(), first.getHours(), first.getMinutes()], [2026, 7, 10, 9, 0]);
    assert.ok(records.transfer.some((r) => r.accountId === 'cash' && r.targetAccountId === 'hdfc'));
  });

  it('a transfer to something that is not an account or loan is left out until you choose', async () => {
    const { entries, result, summary } = await importFile();
    const out = entries.filter((e) => e.flags.unknownTarget);
    assert.equal(out.length, 2);
    assert.ok(out.every((e) => e.status === 'skipped'));
    assert.match(out[0].reason, /is not one of your accounts or loans/);
    assert.equal(summary.problems, 0);
    assert.deepEqual(
      result.summary.transferTargets.map((t) => [t.value, t.count, t.sum, t.action]),
      [['Marriage Loan - Finance', 1, 50000, 'skip'], ['Home Loan 🏠', 1, 25000, 'skip']],
    );
  });

  it('a target named like one of your loans becomes a repayment of that loan', async () => {
    const loans = [{ id: 'hl', label: 'Home Loan', disburseDate: '2020-01-01', events: [] }];
    const { records, summary, result } = await importFile({ loans });
    assert.equal(summary.byKind.loan.count, 1);
    assert.deepEqual(
      [records.loan[0].loanId, records.loan[0].accountId, records.loan[0].amount],
      ['hl', 'hdfc', 25000],
    );
    assert.equal(result.summary.transferTargets.find((t) => t.value === 'Home Loan 🏠').auto, true);
  });

  it('a repayment the loan already has (an EMI the app logged) is a duplicate', async () => {
    const loans = [{ id: 'hl', label: 'Home Loan', disburseDate: '2020-01-01', events: [{ kind: 'emi', date: '2026-08-07T00:00:00.000Z', amount: 47000, principal: 25000 }] }];
    const { entries } = await importFile({ loans });
    assert.equal(entries.find((e) => e.kind === 'loan').status, 'duplicate');
  });

  it('a repayment dated before the loan started is a problem', async () => {
    const loans = [{ id: 'hl', label: 'Home Loan', disburseDate: '2026-12-01', events: [] }];
    const { entries } = await importFile({ loans });
    assert.match(entries.find((e) => e.status === 'problem').reason, /before Home Loan started/);
  });

  it('your choice per name: pay a loan, import as an expense, or map to an account', async () => {
    const loans = [{ id: 'ml', label: 'Wedding loan', disburseDate: '2020-01-01', events: [] }];
    const { records, summary } = await importFile({
      loans,
      transferTargetMap: { 'Marriage Loan - Finance': { action: 'loan', loanId: 'ml' }, 'Home Loan 🏠': { action: 'expense' } },
    });
    assert.deepEqual(records.loan.map((r) => [r.loanId, r.amount]), [['ml', 50000]]);
    const exp = records.expense.find((r) => r.amount === 25000);
    assert.deepEqual([exp.categoryId, exp.accountId, exp.note], ['oth', 'hdfc', 'Loan Repayment']);
    assert.equal(summary.byKind.expense.count, 10);
    const mapped = await importFile({ accountValueMap: { 'Home Loan 🏠': 'sbi', 'Marriage Loan - Finance': 'sbi' } });
    assert.equal(mapped.summary.byKind.transfer.count, 9);
  });

  it('expense rows in one of your investment categories are suggested as investments', async () => {
    const { entries } = await importFile();
    const s = suggestInvestments(entries, CATEGORIES);
    assert.deepEqual([s.count, s.sum, s.labels], [2, 4431.7, ['Investment']]);
    const after = summarizeEntries(applyInvestmentSuggestion(entries, s, CATEGORIES));
    assert.deepEqual([after.byKind.investment.count, after.byKind.investment.sum], [2, 4431.7]);
    assert.deepEqual([after.byKind.expense.count, after.byKind.expense.sum], [7, 30941.2]);
    // Total money out is unchanged: rows move between kinds, nothing is lost.
    assert.equal(after.ready, summarizeEntries(entries).ready);
  });

  it('no suggestion when the name is also one of your expense categories', async () => {
    const both = { ...CATEGORIES, expense: [...CATEGORIES.expense, cat('xinv', 'Investment')] };
    const { entries } = await importFile();
    assert.equal(suggestInvestments(entries, both).count, 0);
  });
});
