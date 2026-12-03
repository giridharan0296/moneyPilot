// Suggested matches for file values that matched nothing of yours.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { similarity, suggestMatch } from '../lib/importSuggest.js';

const c = (id, label, also) => ({ id, label, also });

describe('suggested match for a value that is not in your app', () => {
  const expense = [
    c('food', 'Food', ['Grocery', 'Restaurants']),
    c('tr', 'Transport', ['Fuel', 'Taxi']),
    c('util', 'Utilities', ['Internet', 'Electricity']),
    c('health', 'Health'),
    c('shop', 'Shopping'),
  ];

  it('word forms, synonyms and spelling slips find the right category', () => {
    assert.equal(suggestMatch('🥦🌽 Groceries', expense)?.id, 'food');
    assert.equal(suggestMatch('Petrol 🛢️', expense)?.id, 'tr');
    assert.equal(suggestMatch('Rapido', expense)?.id, 'tr');
    assert.equal(suggestMatch('🌐 Wifi', expense)?.id, 'util');
    assert.equal(suggestMatch('❤️‍🩹 Healthcare', expense)?.id, 'health');
    assert.equal(suggestMatch('💊 Medication', expense)?.id, 'health');
    assert.equal(suggestMatch('Utilites', expense)?.id, 'util');
  });

  it('suggests nothing when nothing is close', () => {
    assert.equal(suggestMatch('Chennai Expenses 🌇', expense), null);
    assert.equal(suggestMatch('💍 Marriage', expense), null);
    assert.equal(suggestMatch('', expense), null);
  });

  it('accounts: the bank name decides, generic words do not', () => {
    const accounts = [c('hdfc', 'HDFC Bank'), c('sbi', 'SBI Bank'), c('cash', 'Cash'), c('kite', 'Zerodha Kite')];
    assert.equal(suggestMatch('Hdfc Savings 🏦', accounts)?.id, 'hdfc');
    assert.equal(suggestMatch('In Hand cash 💵', accounts)?.id, 'cash');
    assert.equal(suggestMatch('Kite Account  🪁', accounts)?.id, 'kite');
    assert.equal(suggestMatch('ICICI Bank', accounts), null);
    assert.equal(similarity('SBI Bank', 'HDFC Bank'), 0);
  });

  it('a tie suggests nothing', () => {
    assert.equal(suggestMatch('Card', [c('a', 'HDFC Card'), c('b', 'ICICI Card')]), null);
    assert.equal(suggestMatch('Loan EMI', [c('a', 'Home loan'), c('b', 'Car loan')]), null);
  });
});

import { parseTransactions } from '../lib/parseTransactions.js';

describe('Use / Map on a value that is not in your app', () => {
  const cats = [{ id: 'food', label: 'Food', subCategories: [{ id: 'groc', label: 'Grocery' }, { id: 'rest', label: 'Restaurants' }] }, { id: 'oth', label: 'Other', subCategories: [] }];
  const rows = [
    { Date: '01/08/2026', Amount: '120', Category: 'Provisions', Sub: 'Kirana store' },
    { Date: '02/08/2026', Amount: '80', Category: 'Provisions', Sub: 'Kirana store' },
  ];
  const run = (extra = {}) => parseTransactions({
    rows, mapping: { dateCol: 'Date', amountCol: 'Amount', categoryCol: 'Category', subCategoryCol: 'Sub' },
    type: 'expense', categories: cats, accounts: [{ id: 'hdfc', label: 'HDFC Bank' }],
    fallbackCategoryId: 'oth', fallbackAccountId: 'hdfc', existing: { expense: [] }, ...extra,
  });

  it('before: both values are unmatched and the rows use the fallback', () => {
    const r = run();
    assert.deepEqual(r.summary.unmatchedCategoryEntries.map((e) => e.value), ['Provisions']);
    assert.ok(r.transactions.every((t) => t.categoryId === 'oth'));
  });

  it('mapping the category and then the sub-category moves every row onto them', () => {
    const r = run({ categoryValueMap: { Provisions: 'food' }, subCategoryValueMap: { 'Kirana store': 'groc' } });
    assert.deepEqual(r.summary.unmatchedCategoryEntries, []);
    assert.deepEqual(r.summary.unmatchedSubCategoryEntries, []);
    assert.ok(r.transactions.every((t) => t.categoryId === 'food' && t.subCategoryId === 'groc'));
  });

  it('a sub-category mapping is ignored when it belongs to another category', () => {
    const r = run({ subCategoryValueMap: { 'Kirana store': 'groc' } });
    assert.ok(r.transactions.every((t) => t.categoryId === 'oth' && t.subCategoryId == null));
  });
});
