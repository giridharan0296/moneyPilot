// Import correctness: strict number / date reading, file types and layouts,
// the review step (edits, duplicates, totals) and the guarantee that what the
// preview shows is exactly what gets saved.
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import * as XLSX from 'xlsx';

import { detectDelimiter, parseCSVRaw, toNumber } from '../lib/csv.js';
import {
  checkImportDate,
  detectFileKind,
  detectNumberFormat,
  describeSpreadsheetError,
  isTotalsRow,
  parseAmount,
  readDirectedAmount,
  sniffBase64,
} from '../lib/importValues.js';
import {
  applyAccountCurrency,
  applyRowEdits,
  buildRecords,
  bulkEdit,
  checkRunningBalance,
  fromBankResult,
  fromTransactionResult,
  importButtonLabel,
  summarizeEntries,
} from '../lib/importReview.js';
import { combineDebitCredit, sampleValues, sheetsWithData, tableFromRaw } from '../lib/importTables.js';
import { amountModeOf, autoMapping, detectPreset, getPreset, parseBankStatement } from '../lib/parseBankStatement.js';
import { parseTransactions, localDayKey } from '../lib/parseTransactions.js';
import { parseHoldings } from '../lib/parseHoldings.js';
import { parseXLSXRaw } from '../lib/xlsx.js';
import { headerSignature, recallMapping, rememberMapping } from '../lib/importMappingMemory.js';

const originalTZ = process.env.TZ;
const NOW = new Date(2026, 3, 30, 12, 0);

// ---- numbers ------------------------------------------------------------------
describe('parseAmount', () => {
  const ok = [
    ['1,23,456.78', 123456.78], ['12,34,567', 1234567], ['1,234.56', 1234.56], ['500', 500],
    ['₹ 1,500.00', 1500], ['Rs. 500', 500], ['Rs.500', 500], ['INR 2,000', 2000], ['$12.5', 12.5],
    ['(123.45)', -123.45], ['-123.45', -123.45], ['123.45-', -123.45],
    ['123.45 Dr', -123.45], ['123.45Dr', -123.45], ['Dr 50', -50], ['123.45 Cr', 123.45], ['123.45 CR', 123.45],
    [' 1,200.00 ', 1200], [' 1 234.50 ', 1234.5],
    ['1.5E+06', 1500000], ['2.5e-1', 0.25], ['0.00', 0], ['+7', 7], ['.5', 0.5],
  ];
  for (const [input, expected] of ok) {
    it(`${JSON.stringify(input)} -> ${expected}`, () => {
      const r = parseAmount(input);
      assert.equal(r.error, null);
      assert.equal(r.value, expected);
    });
  }

  it('blank and dash cells are "nothing here", not zero and not an error', () => {
    for (const input of ['', '  ', '-', '—', '–', null, undefined]) {
      const r = parseAmount(input);
      assert.equal(r.blank, true, JSON.stringify(input));
      assert.equal(r.value, null);
      assert.equal(r.error, null);
    }
  });

  it('text that is not a number is an error with the cell in it — never 0', () => {
    for (const input of ['abc', 'N/A', 'TBD', '1,2x0', 'Rs.', '12..5', '1,2,3.4.5']) {
      const r = parseAmount(input);
      assert.equal(r.value, null, input);
      assert.ok(r.error, input);
    }
    assert.match(parseAmount('TBD').error, /"TBD"/);
  });

  it('Excel numeric cells are taken as they are; non-finite and huge values are errors', () => {
    assert.equal(parseAmount(1234.56).value, 1234.56);
    assert.equal(parseAmount(-5).value, -5);
    assert.ok(parseAmount(Infinity).error);
    assert.ok(parseAmount(NaN).error);
    assert.match(parseAmount('99999999999999').error, /too large/);
    assert.match(parseAmount(1e15).error, /too large/);
  });

  it('a decimal comma only counts when the whole column is European', () => {
    assert.match(parseAmount('12,50').error, /decimal comma/);
    assert.match(parseAmount('1.234,56').error, /decimal comma/);
    assert.equal(parseAmount('1.234,56', { format: 'eu' }).value, 1234.56);
    assert.equal(parseAmount('12,50', { format: 'eu' }).value, 12.5);
    assert.equal(detectNumberFormat(['12,50', '1.234,56', '7']), 'eu');
    assert.equal(detectNumberFormat(['12,50', '99.50']), 'std');   // mixed: stay Indian/English
    assert.equal(detectNumberFormat(['1,234', '500']), 'std');      // ambiguous: Indian default
    assert.equal(detectNumberFormat([1234.5, '']), 'std');
  });

  it('toNumber also reads a Dr suffix as money out', () => {
    assert.equal(toNumber('1,200.00 Dr'), -1200);
    assert.equal(toNumber('1,200.00 Cr'), 1200);
  });
});

describe('readDirectedAmount (three amount layouts)', () => {
  it('separate Debit / Credit columns', () => {
    assert.deepEqual(readDirectedAmount({ mode: 'debitCredit', debit: '450.00', credit: '' }).direction, 'debit');
    const c = readDirectedAmount({ mode: 'debitCredit', debit: '-', credit: '1,85,000.00' });
    assert.deepEqual([c.amount, c.direction], [185000, 'credit']);
    assert.equal(readDirectedAmount({ mode: 'debitCredit', debit: '0.00', credit: '' }).blank, true);
    assert.equal(readDirectedAmount({ mode: 'debitCredit', debit: '10', credit: '20' }).both, true);
    assert.match(readDirectedAmount({ mode: 'debitCredit', debit: 'TBD', credit: '' }).error, /TBD/);
    // a negative in the Credit column is a reversal going out
    assert.equal(readDirectedAmount({ mode: 'debitCredit', debit: '', credit: '-50' }).direction, 'debit');
  });
  it('one signed Amount column', () => {
    assert.deepEqual(readDirectedAmount({ mode: 'signed', amount: '-250.10' }), { amount: 250.1, direction: 'debit', error: null, blank: false });
    assert.equal(readDirectedAmount({ mode: 'signed', amount: '(250.10)' }).direction, 'debit');
    assert.equal(readDirectedAmount({ mode: 'signed', amount: '250.10 Dr' }).direction, 'debit');
    assert.equal(readDirectedAmount({ mode: 'signed', amount: '250.10' }).direction, 'credit');
  });
  it('Amount plus a Dr/Cr column', () => {
    assert.equal(readDirectedAmount({ mode: 'indicator', amount: '500', indicator: 'DR' }).direction, 'debit');
    assert.equal(readDirectedAmount({ mode: 'indicator', amount: '500', indicator: 'Cr.' }).direction, 'credit');
    assert.match(readDirectedAmount({ mode: 'indicator', amount: '500', indicator: 'XX' }).error, /neither Dr nor Cr/);
  });
  it('rounds once to paise', () => {
    assert.equal(readDirectedAmount({ mode: 'signed', amount: '0.1' }).amount + readDirectedAmount({ mode: 'signed', amount: '0.2' }).amount, 0.30000000000000004);
    assert.equal(readDirectedAmount({ mode: 'signed', amount: 1234.005 }).amount, 1234.01);
  });
});

describe('dates', () => {
  it('flags future dates and impossible ones', () => {
    assert.equal(checkImportDate(new Date(2026, 3, 29), { now: NOW }), null);
    assert.equal(checkImportDate(new Date(2026, 4, 1), { now: NOW }), null); // one day of slack
    assert.match(checkImportDate(new Date(2026, 4, 5), { now: NOW }), /future/);
    assert.match(checkImportDate(new Date('x'), { now: NOW }), /could not be read/);
    assert.match(checkImportDate(null, { now: NOW }), /could not be read/);
  });
});

// ---- files and tables -------------------------------------------------------------
describe('file types and layouts', () => {
  it('detects the file kind by extension, then MIME type, then bytes', () => {
    assert.equal(detectFileKind({ name: 'stmt.CSV' }), 'csv');
    assert.equal(detectFileKind({ name: 'stmt.txt' }), 'csv');
    assert.equal(detectFileKind({ name: 'a.xlsx', mimeType: 'application/octet-stream' }), 'xlsx');
    assert.equal(detectFileKind({ name: 'a.xls' }), 'xls');
    assert.equal(detectFileKind({ name: 'statement.pdf' }), 'pdf');
    assert.equal(detectFileKind({ name: 'statement', mimeType: 'application/pdf' }), 'pdf');
    assert.equal(detectFileKind({ name: 'download', mimeType: 'text/csv' }), 'csv');
    assert.equal(detectFileKind({ name: 'download' }), 'unknown');
    assert.equal(sniffBase64(Buffer.from('%PDF-1.4').toString('base64')), 'pdf');
    assert.equal(sniffBase64('UEsDBBQAAAAI'), 'zip');
    assert.equal(sniffBase64(Buffer.from('<html><table>').toString('base64')), 'html');
    assert.match(describeSpreadsheetError(new Error('File is password-protected')), /password protected/);
  });

  it('reads comma, semicolon and tab separated files, with or without BOM', () => {
    assert.equal(detectDelimiter('a,b,c\n1,2,3'), ',');
    assert.equal(detectDelimiter('Datum;Betrag;Notiz\n01.03.2026;12,50;Kaffee\n02.03.2026;1.234,56;Miete'), ';');
    assert.equal(detectDelimiter('Date\tAmount\tNote\n2026-03-01\t1,200.00\tRent, March'), '\t');
    assert.equal(detectDelimiter('"Smith, John";5;x\n"Doe, Jane";6;y'), ';');
    const rows = parseCSVRaw('﻿Date;Amount\r\n01/03/2026;"1,50"\r\n');
    assert.deepEqual(rows, [['Date', 'Amount'], ['01/03/2026', '1,50']]);
  });

  it('finds the header below a summary block and drops trailing totals', () => {
    const raw = parseCSVRaw([
      'ICICI Bank,,,,',
      'Account Number,XXXX1234,,,',
      'Statement Period,01/03/2026 - 31/03/2026,,,',
      ',,,,',
      'S No.,Transaction Date,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
      '1,01/03/2026,UPI/SWIGGY,450.00,0.00,"9,550.00"',
      '2,02/03/2026,Total recall subscription,199.00,0.00,"9,351.00"',
      'Total,,,"649.00",0.00,',
    ].join('\n'));
    const t = tableFromRaw(raw);
    assert.equal(t.headerRowIdx, 4);
    assert.equal(t.firstRowNum, 6);
    assert.equal(t.rows.length, 2);       // "Total recall" has a date, so it stays
    assert.equal(t.totalsDropped, 1);
    assert.equal(isTotalsRow(['Closing Balance', '', '9,351.00']), true);
    assert.equal(isTotalsRow(['01/03/2026', 'UPI', '5']), false);
    assert.deepEqual(sampleValues(t.rows, ['Transaction Remarks'])['Transaction Remarks'], ['UPI/SWIGGY', 'Total recall subscription']);
  });

  it('Excel: serial dates, exact amounts, several sheets — only sheets with data are offered', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Summary only']]), 'Cover');
    const ws = XLSX.utils.aoa_to_sheet([
      ['HDFC BANK'],
      [],
      ['Date', 'Narration', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'],
      [46082, 'UPI-ZOMATO', 450.5, '', 9549.5],          // 01/03/2026 as a serial
      [46083, 'SALARY', '', 1234567.89, 1244117.39],
    ]);
    ws.D5.z = '0';   // Excel would DISPLAY 1234568
    XLSX.utils.book_append_sheet(wb, ws, 'Statement');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([]), 'Empty');
    const { sheets } = parseXLSXRaw(XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }));
    const usable = sheetsWithData(sheets);
    assert.deepEqual(usable.map((s) => s.name), ['Statement']);
    const t = tableFromRaw(usable[0].rawRows);
    const mapping = autoMapping(t.headers, getPreset(detectPreset(usable[0].rawRows)));
    const r = parseBankStatement({ rows: t.rows, mapping, accountId: 'a', fallbackExpenseCategoryId: 'e', fallbackIncomeCategoryId: 'i', firstRowNum: t.firstRowNum });
    assert.equal(r.expenses[0].amount, 450.5);
    assert.equal(r.income[0].amount, 1234567.89);   // the exact value, not the displayed 1234568
    assert.equal(localDayKey(r.expenses[0].createdAt), '2026-03-01');
  });

  it('a Debit/Credit table becomes Amount + Type for the general importer', () => {
    const t = { headers: ['Date', 'Narration', 'Debit', 'Credit', 'Balance'], rows: [
      { Date: '01/03/2026', Narration: 'Rent', Debit: '12,000.00', Credit: '', Balance: '1' },
      { Date: '02/03/2026', Narration: 'Salary', Debit: '', Credit: '85,000.00', Balance: '2' },
      { Date: '03/03/2026', Narration: 'Odd', Debit: 'abc', Credit: '', Balance: '3' },
    ] };
    const c = combineDebitCredit(t);
    assert.deepEqual(c.headers, ['Date', 'Narration', 'Amount', 'Type', 'Balance']);
    assert.deepEqual(c.rows.map((r) => [r.Amount, r.Type]), [['12000.00', 'Expense'], ['85000.00', 'Income'], ['abc', '']]);
    assert.equal(combineDebitCredit({ headers: ['Date', 'Amount'], rows: [] }), null);
  });
});

// ---- bank statements -------------------------------------------------------------
const bankArgs = (rows, mapping, extra = {}) => ({
  rows, mapping, accountId: 'hdfc', fallbackExpenseCategoryId: 'misc', fallbackIncomeCategoryId: 'salary', ...extra,
});
const CATS = { expense: [{ id: 'misc', label: 'Misc' }, { id: 'food', label: 'Food' }], income: [{ id: 'salary', label: 'Salary' }, { id: 'refund', label: 'Refund' }], investment: [{ id: 'mf', label: 'MF' }] };
const ACCOUNTS = [{ id: 'hdfc', label: 'HDFC' }, { id: 'usd', label: 'Wise USD', currency: 'USD' }, { id: 'cash', label: 'Cash' }];
const CTX = { categoriesByKind: CATS, accounts: ACCOUNTS, fallbackCategoryByKind: { expense: 'misc', income: 'salary', investment: 'mf' }, defaultAccountId: 'hdfc', now: NOW };

function bankFromText(text, extra) {
  const t = tableFromRaw(parseCSVRaw(text));
  const mapping = autoMapping(t.headers, getPreset(detectPreset(parseCSVRaw(text))));
  return { t, mapping, result: parseBankStatement(bankArgs(t.rows, mapping, { firstRowNum: t.firstRowNum, ...extra })) };
}

describe('bank statement layouts', () => {
  before(() => { process.env.TZ = 'Asia/Kolkata'; });
  after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

  it('one Amount column plus a Dr/Cr column (SBI style)', () => {
    const { mapping, result } = bankFromText([
      'Txn Date,Description,Amount,Dr/Cr,Balance',
      '01 Mar 2026,ATM WDL,"2,000.00",DR,"8,000.00"',
      '02 Mar 2026,NEFT CR,"5,000.00",CR,"13,000.00"',
    ].join('\n'));
    assert.equal(amountModeOf(mapping), 'indicator');
    assert.equal(mapping.drCrCol, 'Dr/Cr');
    assert.deepEqual([result.expenses[0].amount, result.income[0].amount], [2000, 5000]);
  });

  it('one signed Amount column', () => {
    const { mapping, result } = bankFromText('Date,Particulars,Amount\n01/03/2026,Rent,-12000\n02/03/2026,Refund,(500)\n03/03/2026,Salary,85000');
    assert.equal(amountModeOf(mapping), 'signed');
    assert.deepEqual(result.expenses.map((t) => t.amount), [12000, 500]);
    assert.deepEqual(result.income.map((t) => t.amount), [85000]);
  });

  it('totals lines are skipped, and the problem rows say why', () => {
    const { result } = bankFromText([
      'Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance',
      '01/03/2026,UPI-A,100.00,,900.00',
      '02/03/2026,UPI-B,N/A,,900.00',
      'Total,,100.00,0.00,',
    ].join('\n'));
    const byStatus = Object.groupBy(result.rowPreviews, (r) => r.status);
    assert.equal(byStatus.ready.length, 1);
    assert.equal(byStatus.problem.length, 1);
    assert.match(byStatus.problem[0].reason, /"N\/A"/);
  });
});

describe('running balance check', () => {
  const rows = [
    { rowNum: 2, debit: 450, credit: 0, balance: 9550 },
    { rowNum: 3, debit: 0, credit: 50000, balance: 59550 },
    { rowNum: 4, debit: 2000, credit: 0, balance: 57550 },
  ];
  it('opening + credits − debits = closing', () => {
    const r = checkRunningBalance(rows);
    assert.equal(r.ok, true);
    assert.deepEqual([r.opening, r.credits, r.debits, r.closing], [10000, 50000, 2450, 57550]);
  });
  it('works newest-first too', () => {
    const r = checkRunningBalance([...rows].reverse());
    assert.equal(r.ok, true);
    assert.equal(r.newestFirst, true);
  });
  it('points at the row where the balance stops adding up', () => {
    const bad = rows.map((r) => (r.rowNum === 3 ? { ...r, credit: 5000 } : r));
    const r = checkRunningBalance(bad);
    assert.equal(r.ok, false);
    assert.deepEqual(r.mismatches, [3, 4].filter((n) => n === 3));
  });
  it('nothing to check without balances', () => {
    assert.equal(checkRunningBalance([{ rowNum: 1, debit: 1, credit: 0, balance: null }]).ok, null);
  });
});

// ---- review: edits, duplicates, totals == saved ------------------------------------------
describe('review step', () => {
  before(() => { process.env.TZ = 'Asia/Kolkata'; });
  after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

  const STATEMENT = [
    'HDFC BANK LTD,,,,,,',
    'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
    '01/03/26,UPI-SWIGGY-1234,0001,01/03/26,450.00,,"9,550.00"',
    '02/03/26,"NEFT-SALARY, MAR",0002,02/03/26,,"1,85,000.00","1,94,550.00"',
    '03/03/26,UPI-SWIGGY-1234,0001,03/03/26,450.00,,"1,94,100.00"',
    '03/03/26,UPI-SWIGGY-1234,0001,03/03/26,450.00,,"1,93,650.00"',
    '04/03/26,UPI-AMAZON,0003,04/03/26,TBD,,"1,93,650.00"',
    '15/05/26,FUTURE ROW,0004,15/05/26,10.00,,"1,93,640.00"',
    '05/03/26,ATM WDL,0005,05/03/26,"2,000.00",,"1,91,640.00"',
  ].join('\n');

  function reviewed(edits = {}) {
    const { result } = bankFromText(STATEMENT);
    const entries = fromBankResult(result, { now: NOW });
    return applyRowEdits(entries, edits, CTX);
  }

  it('flags problems, leaves out future dates and flags repeats within the file', () => {
    const entries = reviewed();
    const s = summarizeEntries(entries);
    assert.deepEqual([s.total, s.ready, s.problems, s.duplicates, s.skipped], [7, 4, 1, 1, 1]);
    assert.equal(entries.find((e) => /future/.test(e.reason ?? '')).status, 'skipped');
    const dup = entries.find((e) => e.status === 'duplicate');
    assert.equal(dup.rowNum, 6);
    assert.match(dup.reason, /row 5 of this file/);
    assert.ok(entries.some((e) => /future/.test(e.reason ?? '')));
    assert.ok(entries.some((e) => /"TBD"/.test(e.reason ?? '')));
  });

  it('a future-dated row can never be imported, even with import anyway', () => {
    const entries = reviewed();
    const future = entries.find((e) => /future/.test(e.reason ?? ''));
    for (const edit of [{ skip: false }, { skip: false, importAnyway: true }]) {
      const after = applyRowEdits(entries, { [future.key]: edit }, CTX);
      const row = after.find((e) => e.key === future.key);
      assert.equal(row.status, 'problem');
      assert.match(row.reason, /future/);
      assert.ok(!Object.values(buildRecords(after)).flat().some((r) => r.id === future.record.id));
    }
  });

  it('fixing rows in the preview: amount, date, type, category, skip, import anyway', () => {
    const entries = reviewed();
    const tbd = entries.find((e) => /TBD/.test(e.reason ?? ''));
    const future = entries.find((e) => /future/.test(e.reason ?? ''));
    const dup = entries.find((e) => e.status === 'duplicate');
    const atm = entries.find((e) => e.raw.narration === 'ATM WDL');
    const edits = {
      [tbd.key]: { amount: '1,299.00', date: new Date(2026, 2, 4).toISOString() },
      [future.key]: { date: new Date(2026, 2, 15).toISOString() },
      [dup.key]: { importAnyway: true },
      [atm.key]: { skip: true },
    };
    const after = applyRowEdits(entries, edits, CTX);
    const s = summarizeEntries(after);
    assert.deepEqual([s.ready, s.problems, s.duplicates, s.skipped, s.edited], [6, 0, 0, 1, 4]);
    // Money out: 450 + 450 + 450 + 1299 + 10; money in: 185000.
    assert.equal(s.byKind.expense.sum, 2659);
    assert.equal(s.byKind.income.sum, 185000);
    assert.equal(s.net, 182341);

    // Change the salary row into a refund, then bulk-recategorise two expenses.
    const salary = after.find((e) => e.kind === 'income');
    const swiggy = after.filter((e) => e.raw.narration === 'UPI-SWIGGY-1234').map((e) => e.key);
    const more = bulkEdit(bulkEdit(edits, [salary.key], { categoryId: 'refund' }), swiggy, { categoryId: 'food' });
    const final = applyRowEdits(entries, more, CTX);
    const records = buildRecords(final);
    assert.equal(records.income[0].categoryId, 'refund');
    assert.equal(records.expense.filter((t) => t.categoryId === 'food').length, 3);

    // Type change: expense → income takes the income fallback category.
    const flipped = applyRowEdits(entries, { [atm.key]: { kind: 'income' } }, CTX).find((e) => e.key === atm.key);
    assert.deepEqual([flipped.kind, flipped.record.categoryId, flipped.status], ['income', 'salary', 'ready']);
  });

  it('an edit that is still wrong stays a problem with the reason', () => {
    const entries = reviewed();
    const tbd = entries.find((e) => /TBD/.test(e.reason ?? ''));
    const r1 = applyRowEdits(entries, { [tbd.key]: { amount: '0' } }, CTX).find((e) => e.key === tbd.key);
    assert.equal(r1.status, 'problem');
    const r2 = applyRowEdits(entries, { [tbd.key]: { amount: '50', date: new Date(2026, 2, 4).toISOString(), categoryId: 'salary' } }, CTX).find((e) => e.key === tbd.key);
    assert.match(r2.reason, /expense category/);
  });

  it('parse → preview → build records: saved records equal the preview exactly', () => {
    const entries = reviewed();
    const s = summarizeEntries(entries);
    const records = buildRecords(entries);
    const saved = [...records.expense, ...records.income];
    assert.equal(saved.length, s.ready);
    assert.equal(importButtonLabel(s), `Import ${s.ready} entries`);
    const paise = (list) => list.reduce((a, t) => a + Math.round(t.amount * 100), 0) / 100;
    assert.equal(paise(records.expense), s.byKind.expense.sum);
    assert.equal(paise(records.income), s.byKind.income.sum);
    for (const t of saved) {
      assert.equal(t.accountId, 'hdfc');
      assert.ok(t.amount > 0);
      assert.equal(Math.round(t.amount * 100), t.amount * 100);
    }
    assert.ok(saved.every((t) => t.createdAt >= s.dateFrom && t.createdAt <= s.dateTo));
    assert.deepEqual(records.expense.map((t) => localDayKey(t.createdAt)), ['2026-03-01', '2026-03-03', '2026-03-05']);
  });

  it('importing the same file twice adds nothing the second time', () => {
    const { t, mapping, result } = bankFromText(STATEMENT);
    const first = buildRecords(fromBankResult(result, { now: NOW }));
    const again = parseBankStatement(bankArgs(t.rows, mapping, { existingExpenses: first.expense, existingIncome: first.income }));
    const s = summarizeEntries(fromBankResult(again, { now: NOW }));
    assert.equal(s.ready, 0);
    assert.equal(s.duplicates, 5);    // 4 saved rows + the in-file repeat, all duplicates now
  });

  it('rows going into a foreign-currency account take its currency and rate', () => {
    const { result } = bankFromText(STATEMENT, { accountId: 'usd' });
    const entries = applyAccountCurrency(fromBankResult(result, { now: NOW }), { accounts: ACCOUNTS, baseCurrency: 'INR', fxRates: { USD: { rate: 85.5 } } });
    const s = summarizeEntries(entries);
    const usd = buildRecords(entries).expense[0];
    assert.deepEqual([usd.currency, usd.fxRate, usd.amountInBase], ['USD', 85.5, 38475]);
    assert.deepEqual(s.foreignCurrencies, ['USD']);
    assert.equal(s.byKind.expense.sum, (450 + 450 + 2000) * 85.5);
    // No rate → a problem, never booked as rupees.
    const noRate = applyAccountCurrency(fromBankResult(result, { now: NOW }), { accounts: ACCOUNTS, baseCurrency: 'INR', fxRates: {} });
    assert.equal(summarizeEntries(noRate).ready, 0);
    assert.match(noRate.find((e) => e.status === 'problem' && /rate/.test(e.reason)).reason, /USD/);
  });

  it('5,000-row statement goes through parse and review quickly', () => {
    const lines = ['Date,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance'];
    let bal = 10000000;
    for (let i = 0; i < 5000; i++) {
      bal -= (i % 97) + 1;
      lines.push(`${(i % 28) + 1}/03/2026,TXN ${i},${(i % 97) + 1}.00,,${bal}.00`);
    }
    const t0 = Date.now();
    const { result } = bankFromText(lines.join('\n'));
    const entries = applyRowEdits(fromBankResult(result, { now: NOW }), { r100: { skip: true } }, CTX);
    const s = summarizeEntries(entries);
    const check = checkRunningBalance(result.balanceRows);
    assert.equal(s.ready, 4999);
    assert.equal(check.ok, true);
    assert.ok(Date.now() - t0 < 1500, `took ${Date.now() - t0}ms`);
  });
});

describe('transactions importer through the review step', () => {
  before(() => { process.env.TZ = 'Asia/Kolkata'; });
  after(() => { if (originalTZ === undefined) delete process.env.TZ; else process.env.TZ = originalTZ; });

  it('mixed file: per-type sums, existing duplicates kept for "import anyway", saved = preview', () => {
    const rows = [
      { Date: '01/03/2026', Amount: '1,200.50', Type: 'Expense', Category: 'Food', Note: 'Dinner' },
      { Date: '02/03/2026', Amount: '85,000', Type: 'Income', Category: 'Salary', Note: 'Pay' },
      { Date: '03/03/2026', Amount: '5,000', Type: 'Investment', Category: 'MF', Note: 'SIP' },
      { Date: '04/03/2026', Amount: '300', Type: 'Expense', Category: 'Food', Note: 'Lunch' },
      { Date: '05/03/2026', Amount: '12,50', Type: 'Expense', Category: 'Food', Note: 'Bad comma' },
    ];
    const existing = { expense: [{ accountId: 'hdfc', amount: 300, note: 'Lunch', createdAt: new Date(2026, 2, 4, 13).toISOString() }], income: [], investment: [] };
    const result = parseTransactions({
      rows,
      mapping: { dateCol: 'Date', amountCol: 'Amount', typeCol: 'Type', categoryCol: 'Category', noteCol: 'Note' },
      type: null,
      categoriesByType: CATS,
      accounts: ACCOUNTS,
      fallbackAccountId: 'hdfc',
      fallbacksByType: { expense: { categoryId: 'misc' }, income: { categoryId: 'salary' }, investment: { categoryId: 'mf' } },
      existing,
      skipDuplicates: false,
    });
    const entries = fromTransactionResult(result, { type: null, skipDuplicates: true, now: NOW });
    const s = summarizeEntries(entries);
    assert.deepEqual([s.ready, s.duplicates, s.problems], [3, 1, 1]);
    assert.match(entries[4].reason, /decimal comma/);
    assert.deepEqual([s.byKind.expense.sum, s.byKind.income.sum, s.byKind.investment.sum], [1200.5, 85000, 5000]);

    const fixed = applyRowEdits(entries, { r5: { importAnyway: true }, r6: { amount: '12.50' } }, CTX);
    const s2 = summarizeEntries(fixed);
    const recs = buildRecords(fixed);
    assert.equal(s2.ready, 5);
    assert.equal(recs.expense.length + recs.income.length + recs.investment.length, s2.ready);
    assert.equal(recs.expense.reduce((a, t) => a + t.amount, 0), s2.byKind.expense.sum);
    assert.equal(s2.byKind.expense.sum, 1513);   // 1200.50 + 300 + 12.50
  });
});

// ---- holdings ---------------------------------------------------------------------
describe('holdings checks', () => {
  it('invested = Σ qty × avg, current = Σ qty × LTP, P&L = current − invested; bad prices flagged', () => {
    const r = parseHoldings({
      text: 'Instrument,Qty.,Avg. cost,LTP\nINFY,10,1500.10,1600.25\nTCS,3,3333.333,3500\nNEWCO,5,0,0\n',
      broker: 'zerodha',
      firstRowNum: 5,
    });
    assert.equal(r.totalCost, 15001 + 10000);          // 3 × 3333.333 = 9999.999 → 10000.00
    assert.equal(r.totalValue, 16002.5 + 10500);
    assert.equal(r.totalPnL, r.totalValue - r.totalCost);
    assert.equal(r.rowPreviews[0].rowNum, 5);
    const newco = r.rowPreviews.find((p) => p.holding?.symbol === 'NEWCO');
    assert.ok(newco.warnings.some((w) => /No average price/.test(w)));
    assert.ok(newco.warnings.some((w) => /No current price/.test(w)));
    assert.equal(r.flagged, 1);
  });
  it("a file value that disagrees with quantity × price is flagged, not 'fixed'", () => {
    const r = parseHoldings({ text: 'Instrument,Qty.,Avg. cost,LTP,Cur. val\nINFY,10,100,110,2000\n', broker: 'zerodha' });
    assert.equal(r.holdings[0].currentValue, 2000);
    assert.match(r.rowPreviews[0].warnings.join(' '), /differs from quantity × price \(1100\)/);
  });
});

// ---- mapping memory ----------------------------------------------------------------
describe('remembered column mappings', () => {
  it('recalls the mapping for the same header row and drops vanished columns', () => {
    const headers = ['Txn Date', 'Description', 'Debit', 'Credit'];
    let store = rememberMapping({}, 'bank', headerSignature(headers), { dateCol: 'Txn Date', debitCol: 'Debit', refCol: 'Ref' }, { presetId: 'sbi' });
    store = rememberMapping(store, 'bank', 'other', { dateCol: 'X' });
    // Same layout with different capitalisation: mapped onto this file's names.
    const hit = recallMapping(store, 'bank', ['TXN DATE', 'Description', 'Debit', 'Credit']);
    assert.equal(hit.mapping.dateCol, 'TXN DATE');
    const same = recallMapping(store, 'bank', headers);
    assert.deepEqual(same.mapping, { dateCol: 'Txn Date', debitCol: 'Debit', refCol: null });
    assert.equal(same.presetId, 'sbi');
    assert.equal(recallMapping(store, 'holdings', headers), null);
    assert.equal(headerSignature(['A ', 'b']), headerSignature(['a', 'B']));
  });
});

// ---- payslip and row numbers -------------------------------------------------------
describe('payslip amounts are saved as shown', async () => {
  const { buildIncomeDraftFromPayslip, payslipStringsToPayload } = await import('../lib/payslipIncome.js');
  it('the income amount keeps its paise and typed values with commas are read', () => {
    const draft = buildIncomeDraftFromPayslip({ fields: { basic: { amount: 40000.5 }, hra: { amount: 12345 }, pf: { amount: 1800 } } }, { amountMode: 'net' });
    assert.equal(draft.amount, 50545.5);
    const payload = payslipStringsToPayload({ basic: '40,000.50', hra: '₹ 12,345', tds: 'abc' }, 'gross');
    assert.deepEqual([payload.payslipBasic, payload.payslipHra, payload.payslipTds, payload.payslipGross], [40000.5, 12345, null, 52345.5]);
  });
});

describe('row numbers point at the file row', () => {
  it('parseTransactions counts from the header row it was given', () => {
    const r = parseTransactions({
      rows: [{ Date: 'x', Amount: '1' }],
      mapping: { dateCol: 'Date', amountCol: 'Amount' },
      type: 'expense', categories: CATS.expense, accounts: ACCOUNTS, fallbackCategoryId: 'misc', fallbackAccountId: 'hdfc',
      firstRowNum: 7,
    });
    assert.match(r.errors[0], /^Row 7:/);
  });
});
