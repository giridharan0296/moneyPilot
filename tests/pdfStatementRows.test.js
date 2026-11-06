import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { pdfTextToRawRows, PDF_HEADER } from '../lib/pdfStatementRows.js';

describe('pdfTextToRawRows', () => {
  it('reads debits and credits from the running balance', () => {
    const text = [
      'Statement of account',
      'Opening Balance 10,000.00',
      'Date Narration Withdrawal Deposit Balance',
      '01/03/2026 UPI/ZOMATO/123456789 450.00 9,550.00',
      '02/03/2026 NEFT SALARY ACME LTD 50,000.00 59,550.00',
      '03/03/2026 ATM WDL 2,000.00 57,550.00',
    ].join('\n');
    const { rawRows, stats } = pdfTextToRawRows(text);
    assert.deepEqual(rawRows[0], PDF_HEADER);
    assert.deepEqual(rawRows[1], ['01/03/2026', 'UPI/ZOMATO/123456789', '450.00', '', '9550.00']);
    assert.deepEqual(rawRows[2].slice(2, 4), ['', '50000.00']);
    assert.deepEqual(rawRows[3].slice(2, 4), ['2000.00', '']);
    assert.equal(stats.guessed, 0);
  });

  it('infers the first row from the next balance when there is no opening balance', () => {
    const text = [
      '05-03-26 Rent to landlord 12,000.00 38,000.00',
      '06-03-26 Interest credit 150.00 38,150.00',
    ].join('\n');
    const { rawRows, stats } = pdfTextToRawRows(text);
    assert.equal(rawRows.length, 3);
    // first row cannot be proven from balances, so it is counted as a guess
    assert.equal(stats.guessed, 1);
    assert.equal(rawRows[2][3], '150.00');
  });

  it('joins a narration that wraps onto the next line', () => {
    const text = [
      'Opening Balance 1,000.00',
      '07 Mar 2026 UPI/PAYMENT TO VERY LONG MERCHANT 100.00 900.00',
      'NAME PRIVATE LIMITED',
    ].join('\n');
    const { rawRows } = pdfTextToRawRows(text);
    assert.match(rawRows[1][1], /MERCHANT NAME PRIVATE LIMITED$/);
  });

  it('ignores a value date and page furniture', () => {
    const text = [
      'Opening Balance 500.00',
      '08/03/2026 08/03/2026 Coffee 50.00 450.00',
      'Page 1 of 2',
      'Closing Balance 450.00',
    ].join('\n');
    const { rawRows } = pdfTextToRawRows(text);
    assert.equal(rawRows.length, 2);
    assert.equal(rawRows[1][1], 'Coffee');
  });

  it('uses Cr/Dr markers when there is no balance', () => {
    const { rawRows } = pdfTextToRawRows('09/03/2026 Something 75.00 Dr\n10/03/2026 Other 80.00 Cr');
    assert.equal(rawRows[1][2], '75.00');
    assert.equal(rawRows[2][3], '80.00');
  });

  it('returns no rows for text that is not a statement', () => {
    assert.deepEqual(pdfTextToRawRows('hello world').rawRows, []);
    assert.deepEqual(pdfTextToRawRows('').rawRows, []);
  });
});
