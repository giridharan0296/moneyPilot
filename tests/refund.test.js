import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { parseCSV } from '../lib/csv.js';
import buildCsv from '../lib/exportCsv.js';
import { parseTransactions } from '../lib/parseTransactions.js';
import { computeAccountBalances } from '../lib/accountBalances.js';
import { buildActivityTimeline } from '../lib/activityTimeline.js';
import { summarizeByNature } from '../lib/nature.js';
import { spendByCategory, topExpenses } from '../lib/reports.js';
import { looksLikePurchaseRefund, refundDisplay, refundSigned } from '../lib/refund.js';

const at = (d) => new Date(2026, 10, d, 10).toISOString();
const shoes = { id: 'e1', amount: 3000, categoryId: 'shopping', accountId: 'sbi', createdAt: at(2) };
const returned = { id: 'e2', amount: -1200, isRefund: true, categoryId: 'shopping', accountId: 'sbi', createdAt: at(5) };
const food = { id: 'e3', amount: 500, categoryId: 'food', accountId: 'sbi', createdAt: at(6) };

describe('refund helpers', () => {
  it('stores refunds negative and shows them as money in', () => {
    assert.equal(refundSigned(1200, true), -1200);
    assert.equal(refundSigned(-1200, true), -1200);
    assert.equal(refundSigned(500, false), 500);
    assert.deepEqual(refundDisplay(returned), { refund: true, sign: '+', amount: 1200 });
    assert.deepEqual(refundDisplay(food), { refund: false, sign: '−', amount: 500 });
  });

  it('spots income categories that are really money back for a purchase', () => {
    assert.equal(looksLikePurchaseRefund('refund', 'refund_purchase'), true);
    assert.equal(looksLikePurchaseRefund('other', 'other_cashback'), true);
    assert.equal(looksLikePurchaseRefund('refund', 'refund_tax'), false);
    assert.equal(looksLikePurchaseRefund('salary', null), false);
  });
});

describe('a refund nets off spending', () => {
  it('adds back to the account balance', () => {
    const balances = computeAccountBalances({
      accounts: [{ id: 'sbi', openingBalance: 10000 }],
      expenses: [shoes, returned, food],
    });
    assert.equal(balances.get('sbi'), 10000 - 3000 + 1200 - 500);
  });

  it('lowers the category total and never makes a negative slice', () => {
    const rows = spendByCategory([shoes, returned, food], [{ id: 'shopping', label: 'Shopping' }, { id: 'food', label: 'Food' }], { collapseOtherBelow: 0 });
    assert.deepEqual(rows.map((r) => [r.categoryId, r.value]), [['shopping', 1800], ['food', 500]]);
    const onlyRefund = spendByCategory([returned, food], [], { collapseOtherBelow: 0 });
    assert.deepEqual(onlyRefund.map((r) => r.categoryId), ['food']);
  });

  it('is left out of top spends', () => {
    assert.deepEqual(topExpenses([returned, food, shoes]).map((t) => t.id), ['e1', 'e3']);
  });

  it('lowers its own spending type', () => {
    const cats = [{ id: 'shopping', nature: 'want' }, { id: 'food', nature: 'need' }];
    const totals = summarizeByNature([shoes, returned, food], cats, (t) => t.amount);
    assert.equal(totals.want, 1800);
    assert.equal(totals.total, 2300);
  });

  it('shows in Activity as money in', () => {
    const items = buildActivityTimeline({ expenses: [returned], accounts: [{ id: 'sbi', label: 'SBI' }] });
    assert.equal(items[0].amount, 1200);
    assert.equal(items[0].direction, 1);
    assert.match(items[0].subtitle, /^Refund/);
  });
});

describe('CSV export and import keep refunds', () => {
  const MASTER = {
    categories: {
      expense: [{ id: 'shopping', label: 'Shopping' }, { id: 'food', label: 'Food' }],
      income: [{ id: 'salary', label: 'Salary' }],
      investment: [{ id: 'mf', label: 'MF' }],
    },
    accounts: [{ id: 'sbi', label: 'SBI' }],
  };

  it('round-trips a refund as a positive "Expense refund" row', () => {
    const csv = buildCsv({ income: [], investments: [], expenses: [{ ...returned, note: 'Shoes returned', tags: [] }] }, MASTER);
    assert.match(csv, /Expense refund,[^,]*,1200\.00/);
    const parsed = parseCSV(csv);
    const result = parseTransactions({
      rows: parsed.rows,
      mapping: { dateCol: 'Date', amountCol: 'Amount', typeCol: 'Type', categoryCol: 'Category', accountCol: 'Account', noteCol: 'Note' },
      type: 'expense', categories: MASTER.categories.expense, categoriesByType: MASTER.categories,
      accounts: MASTER.accounts, fallbacksByType: { expense: { categoryId: 'food' }, income: { categoryId: 'salary' }, investment: { categoryId: 'mf' } },
      fallbackAccountId: 'sbi', baseCurrency: 'INR', fxRates: {},
    });
    assert.deepEqual(result.errors, []);
    const row = result.buckets.expense[0];
    assert.deepEqual([row.amount, row.isRefund, row.categoryId], [1200, true, 'shopping']);
  });
});
