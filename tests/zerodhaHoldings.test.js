// Zerodha holdings files through the real import path: Console's XLSX
// (summary block, blank column A, Equity + Mutual Funds sheets) and Kite's CSV.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import XLSX from 'xlsx';

import { parseXLSX } from '../lib/xlsx.js';
import {
  autoDetectColumns,
  combineHoldingsSheets,
  parseHoldings,
  scoreHoldingsHeaderRow,
} from '../lib/parseHoldings.js';

const preamble = (title) => [
  [],
  ['', 'Client ID', 'AB1234'],
  [],
  ['', `${title} Holdings Statement as on 2026-11-07`],
  [],
  ['', 'Summary'],
  ['', 'Invested Value', 100000],
  ['', 'Present Value', 112000],
  ['', 'Unrealized P&L', 12000],
  [],
];

const EQUITY = [
  ...preamble('Equity'),
  ['', 'Symbol', 'ISIN', 'Sector', 'Quantity Available', 'Quantity Discrepant', 'Quantity Long Term',
    'Quantity Pledged (Margin)', 'Quantity Pledged (Loan)', 'Average Price', 'Previous Closing Price',
    'Unrealized P&L', 'Unrealized P&L Pct.'],
  ['', 'INFY', 'INE009A01021', 'IT', 20, 0, 20, 5, 0, 1450, 1620.5, 4262.5, 11.76],
  ['', 'TCS', 'INE467B01029', 'IT', 10, 0, 0, 0, 0, 3600, 3820.75, 2207.5, 6.13],
  // Every share pledged: nothing "available", but still owned.
  ['', 'ITC', 'INE154A01025', 'FMCG', 0, 0, 0, 0, 100, 400, 410, 1000, 2.5],
];

const MUTUAL_FUNDS = [
  ...preamble('Mutual Funds'),
  ['', 'Symbol', 'ISIN', 'Instrument Type', 'Quantity Available', 'Quantity Discrepant',
    'Quantity Pledged (Margin)', 'Quantity Pledged (Loan)', 'Average Price', 'Previous Closing Price',
    'Unrealized P&L', 'Unrealized P&L Pct.'],
  ['', 'PARAG PARIKH FLEXI CAP FUND - DIRECT PLAN', 'INF879O01027', 'Equity', 500, 0, 0, 0, 58, 86, 14000, 48.3],
];

function workbook(sheets) {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of sheets) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
}

// What ImportHoldingsScreen does with a picked .xlsx.
function importWorkbook(base64) {
  const { sheets } = parseXLSX(base64, { rawNumbers: true, headerScorer: scoreHoldingsHeaderRow });
  const table = combineHoldingsSheets(sheets, 'zerodha');
  const columns = autoDetectColumns(table.headers, 'zerodha');
  return { table, columns, result: parseHoldings({ rows: table.rows, broker: 'zerodha', columns }) };
}

const bySymbol = (holdings) => Object.fromEntries(holdings.map((h) => [h.symbol, h]));

describe('Zerodha Console holdings workbook', () => {
  const { table, columns, result } = importWorkbook(workbook([['Equity', EQUITY], ['Mutual Funds', MUTUAL_FUNDS]]));
  const holdings = bySymbol(result.holdings);

  it('imports the Equity and Mutual Funds sheets together', () => {
    assert.equal(table.name, 'Equity + Mutual Funds');
    assert.deepEqual(Object.keys(holdings).sort(), ['INFY', 'ITC', 'PARAG PARIKH FLEXI CAP FUND - DIRECT PLAN', 'TCS']);
    assert.deepEqual(result.errors, []);
  });

  it('reads the previous close as the price, so holdings are not valued at zero', () => {
    assert.equal(columns.currentPrice, 'Previous Closing Price');
    assert.equal(holdings.TCS.currentPrice, 3820.75);
    assert.equal(holdings.TCS.currentValue, 38207.5);
    assert.equal(holdings.TCS.investedValue, 36000);
  });

  it('counts pledged shares as held, but not the long-term subset twice', () => {
    assert.equal(holdings.INFY.quantity, 25);
    assert.equal(holdings.ITC.quantity, 100);
    assert.equal(holdings['PARAG PARIKH FLEXI CAP FUND - DIRECT PLAN'].quantity, 500);
  });

  it('keeps the ISIN for price lookups and drops the blank first column', () => {
    assert.equal(holdings.INFY.isin, 'INE009A01021');
    assert.equal(table.headers.includes('Column 1'), false);
  });

  it('totals add up to the value of what is held', () => {
    const value = result.holdings.reduce((s, h) => s + h.currentValue, 0);
    assert.ok(Math.abs(result.totalValue - value) < 1e-6);
    assert.ok(result.totalValue > result.totalCost);
  });
});

describe('workbooks with a repeated or empty sheet', () => {
  it('skips a Combined sheet that repeats the others', () => {
    const combined = [...EQUITY.slice(0, -2), EQUITY[EQUITY.length - 2], EQUITY[EQUITY.length - 1]];
    const { result } = importWorkbook(workbook([['Combined', combined], ['Equity', EQUITY], ['Mutual Funds', MUTUAL_FUNDS]]));
    assert.equal(result.holdings.length, 4);
  });

  it('does not read the same holding twice across sheets', () => {
    const { result } = importWorkbook(workbook([['Equity', EQUITY], ['Equity copy', EQUITY]]));
    assert.equal(result.holdings.filter((h) => h.symbol === 'INFY').length, 1);
  });

  it('still imports a single-sheet workbook', () => {
    const { result } = importWorkbook(workbook([['Equity', EQUITY]]));
    assert.equal(result.holdings.length, 3);
  });
});

describe('value from cost and P&L when a file has no price column', () => {
  it('derives current value and price', () => {
    const rows = [{ Symbol: 'INFY', Quantity: '10', 'Average Price': '100', 'Unrealized P&L': '50' }];
    const [h] = parseHoldings({ rows, broker: 'zerodha', columns: autoDetectColumns(Object.keys(rows[0]), 'zerodha') }).holdings;
    assert.equal(h.currentValue, 1050);
    assert.equal(h.currentPrice, 105);
  });
});

describe('Zerodha Kite holdings CSV', () => {
  it('still reads the Kite download', () => {
    const text = [
      'Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.',
      'INFY,25,1450.00,1620.50,36250.00,40512.50,4262.50,11.76,0.4',
    ].join('\n');
    const [h] = parseHoldings({ text, broker: 'zerodha' }).holdings;
    assert.equal(h.quantity, 25);
    assert.equal(h.currentValue, 40512.5);
    assert.equal(h.investedValue, 36250);
  });
});
