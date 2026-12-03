import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  averageMonthlyIncome,
  computeDebtToIncome,
  dtiLevel,
  monthlyEmiTotal,
} from '../lib/debtToIncome.js';

const NOW = new Date(2026, 10, 15); // 15 Nov 2026 -> window is Aug, Sep, Oct
const tx = (y, m, d, amount) => ({ createdAt: new Date(y, m, d).toISOString(), amount });

describe('dtiLevel', () => {
  it('bands at 35 and 50', () => {
    assert.equal(dtiLevel(34.9), 'low');
    assert.equal(dtiLevel(35), 'watch');
    assert.equal(dtiLevel(50), 'watch');
    assert.equal(dtiLevel(50.1), 'high');
  });
});

describe('monthlyEmiTotal', () => {
  it('sums active loans the user owes and ignores the rest', () => {
    const loans = [
      { direction: 'owed_by_me', status: 'active', emiAmount: 20000 },
      { direction: 'owed_by_me', status: 'active', emiAmount: 5000 },
      { direction: 'owed_by_me', status: 'closed', emiAmount: 9999 },
      { direction: 'owed_to_me', status: 'active', emiAmount: 7777 },
    ];
    assert.deepEqual(monthlyEmiTotal(loans), { total: 25000, count: 2 });
  });
  it('is zero with no loans', () => {
    assert.deepEqual(monthlyEmiTotal([]), { total: 0, count: 0 });
  });
});

describe('averageMonthlyIncome', () => {
  it('averages the last three full months and ignores the current one', () => {
    const income = [
      tx(2026, 7, 1, 90000), tx(2026, 8, 1, 90000), tx(2026, 9, 1, 120000),
      tx(2026, 10, 2, 999999), // current month: excluded
    ];
    assert.equal(averageMonthlyIncome({ income, baseCurrency: 'INR', now: NOW }), 100000);
  });
  it('does not average a new user down by months before their first income', () => {
    const income = [tx(2026, 9, 5, 60000)]; // only October
    assert.equal(averageMonthlyIncome({ income, baseCurrency: 'INR', now: NOW }), 60000);
  });
  it('is null with no income in the window', () => {
    assert.equal(averageMonthlyIncome({ income: [tx(2026, 10, 2, 5000)], baseCurrency: 'INR', now: NOW }), null);
  });
});

describe('computeDebtToIncome', () => {
  const income = [tx(2026, 7, 1, 100000), tx(2026, 8, 1, 100000), tx(2026, 9, 1, 100000)];
  it('divides EMIs by average income', () => {
    const loans = [{ direction: 'owed_by_me', status: 'active', emiAmount: 40000 }];
    const r = computeDebtToIncome({ loans, income, baseCurrency: 'INR', now: NOW });
    assert.equal(r.pct, 40);
    assert.equal(r.level, 'watch');
    assert.equal(r.loanCount, 1);
  });
  it('is null without EMIs or without income', () => {
    assert.equal(computeDebtToIncome({ loans: [], income, baseCurrency: 'INR', now: NOW }), null);
    const loans = [{ direction: 'owed_by_me', status: 'active', emiAmount: 1000 }];
    assert.equal(computeDebtToIncome({ loans, income: [], baseCurrency: 'INR', now: NOW }), null);
  });
});
