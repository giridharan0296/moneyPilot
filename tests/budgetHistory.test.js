import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  applyBudgetUpdate,
  budgetHistory,
  historySummary,
  limitForPeriod,
  previousPeriodRange,
  withLimitChange,
} from '../lib/budget.js';

const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString();
const NOW = new Date(2026, 10, 20, 10); // 20 Nov 2026

describe('previousPeriodRange', () => {
  it('steps back one calendar month', () => {
    const r = previousPeriodRange('monthly', NOW);
    assert.equal(r.start.getMonth(), 9);
    assert.equal(r.start.getDate(), 1);
    assert.equal(r.end.getMonth(), 10);
  });
  it('steps back one year', () => {
    const r = previousPeriodRange('yearly', NOW);
    assert.equal(r.start.getFullYear(), 2025);
  });
});

describe('budgetHistory', () => {
  const food = { id: 'b', categoryId: 'food', period: 'monthly', amount: 1000 };
  const expenses = [
    { categoryId: 'food', amount: 400, createdAt: at(2026, 10, 3) },
    { categoryId: 'food', amount: 900, createdAt: at(2026, 10, 20) },
    { categoryId: 'bills', amount: 5000, createdAt: at(2026, 10, 5) },
    { categoryId: 'food', amount: 700, createdAt: at(2026, 9, 9) },
    { categoryId: 'food', amount: 50, createdAt: at(2026, 11, 2) }, // current month: not history
  ];

  it('lists finished periods newest first, stopping at the first expense', () => {
    const h = budgetHistory(food, expenses, { now: NOW });
    assert.equal(h.length, 2);
    assert.equal(h[0].start.getMonth(), 9); // October
    assert.equal(h[0].spent, 1300);
    assert.equal(h[0].over, 300);
    assert.equal(h[0].within, false);
    assert.equal(h[1].spent, 700);
    assert.equal(h[1].under, 300);
    assert.equal(h[1].within, true);
  });

  it('marks the limit as unknown when there is no limit history', () => {
    const h = budgetHistory(food, expenses, { now: NOW });
    assert.equal(h[0].limitKnown, false);
    assert.equal(h[0].limit, 1000);
  });

  it('uses the limit that was in force when each period ended', () => {
    const b = {
      ...food,
      amount: 1500,
      amountHistory: [
        { amount: 800, from: at(2026, 9, 1) },
        { amount: 1500, from: at(2026, 10, 15) },
      ],
    };
    const h = budgetHistory(b, expenses, { now: NOW });
    assert.equal(h[0].limit, 1500); // October ended after the change
    assert.equal(h[0].within, true);
    assert.equal(h[1].limit, 800); // September
    assert.equal(h[1].limitKnown, true);
  });

  it('summarises the periods', () => {
    const s = historySummary(budgetHistory(food, expenses, { now: NOW }));
    assert.deepEqual(s, { periods: 2, within: 1, averageSpent: 1000, totalOver: 300 });
  });

  it('is empty with no expenses', () => {
    assert.deepEqual(budgetHistory(food, [], { now: NOW }), []);
  });
});

describe('limit history', () => {
  it('records the old limit first, then the new one', () => {
    const b = withLimitChange({ amount: 500 }, 700, NOW);
    assert.equal(b.amount, 700);
    assert.deepEqual(b.amountHistory.map((h) => h.amount), [500, 700]);
  });

  it('does nothing when the limit is unchanged', () => {
    const b = { amount: 500 };
    assert.equal(withLimitChange(b, 500, NOW), b);
  });

  it('applyBudgetUpdate records amount edits', () => {
    const list = [{ id: 'a', categoryId: 'food', period: 'monthly', amount: 100, amountHistory: [{ amount: 100, from: at(2026, 1, 1) }] }];
    const { list: next } = applyBudgetUpdate(list, 'a', { amount: '150' }, NOW);
    assert.equal(next[0].amount, 150);
    assert.deepEqual(next[0].amountHistory.map((h) => h.amount), [100, 150]);
  });

  it('a period before any recorded limit uses the first one, flagged unknown', () => {
    const r = limitForPeriod({ amount: 9, amountHistory: [{ amount: 300, from: at(2026, 6, 1) }] }, new Date(2026, 4, 1));
    assert.deepEqual(r, { limit: 300, limitKnown: false });
  });
});
