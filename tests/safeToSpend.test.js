import assert from 'node:assert/strict';
import { test } from 'node:test';

import { spentLastMonth } from '../lib/budget.js';
import { natureThisMonth } from '../lib/homeSummary.js';
import { buildSafeToSpend } from '../lib/safeToSpend.js';

const NOW = new Date(2026, 10, 21, 12); // 21 Nov 2026: 30-day month, 10 days left
const inMonth = new Date(2026, 10, 5, 10).toISOString();
const lastMonth = new Date(2026, 9, 28, 10).toISOString();
const budget = (patch) => ({ id: 'b', categoryId: null, subCategoryId: null, amount: 10000, period: 'monthly', active: true, ...patch });

test('no monthly budget means there is nothing to measure', () => {
  assert.equal(buildSafeToSpend({ budgets: [], expenses: [], now: NOW }), null);
  assert.equal(buildSafeToSpend({ budgets: [budget({ period: 'weekly' })], expenses: [], now: NOW }), null);
  assert.equal(buildSafeToSpend({ budgets: [budget({ active: false })], expenses: [], now: NOW }), null);
});

test('splits what is left across the remaining days, counting today', () => {
  const result = buildSafeToSpend({
    budgets: [budget()],
    expenses: [{ amount: 8000, categoryId: 'food', createdAt: inMonth }, { amount: 5000, categoryId: 'food', createdAt: lastMonth }],
    now: NOW,
  });
  assert.equal(result.scope, 'overall');
  assert.equal(result.spent, 8000);
  assert.equal(result.left, 2000);
  assert.equal(result.daysLeft, 10);
  assert.equal(result.perDay, 200);
  assert.equal(result.over, 0);
  assert.equal(result.usedPercent, 80);
  assert.equal(Math.round(result.monthPercent), 70);
});

test('over budget leaves nothing safe to spend and reports the overshoot', () => {
  const result = buildSafeToSpend({
    budgets: [budget({ amount: 1000 })],
    expenses: [{ amount: 2400, categoryId: 'food', createdAt: inMonth }],
    now: NOW,
  });
  assert.equal(result.perDay, 0);
  assert.equal(result.left, 0);
  assert.equal(result.over, 1400);
  assert.equal(result.usedPercent, 240);
});

test('an overall budget wins over category budgets', () => {
  const result = buildSafeToSpend({
    budgets: [budget({ id: 'c', categoryId: 'food', amount: 500 }), budget({ amount: 3000 })],
    expenses: [],
    now: NOW,
  });
  assert.equal(result.amount, 3000);
});

test('without an overall budget, adds up whole-category budgets only', () => {
  const result = buildSafeToSpend({
    budgets: [
      budget({ id: 'food', categoryId: 'food', amount: 4000 }),
      budget({ id: 'fun', categoryId: 'fun', amount: 1000 }),
      budget({ id: 'sub', categoryId: 'food', subCategoryId: 'food_delivery', amount: 900 }),
    ],
    expenses: [
      { amount: 300, categoryId: 'food', createdAt: inMonth },
      { amount: 700, categoryId: 'travel', createdAt: inMonth },
    ],
    now: NOW,
  });
  assert.equal(result.scope, 'categories');
  assert.equal(result.amount, 5000);
  assert.equal(result.spent, 300);
});

test('only sub-category budgets give nothing to measure against', () => {
  assert.equal(
    buildSafeToSpend({ budgets: [budget({ categoryId: 'food', subCategoryId: 'x' })], expenses: [], now: NOW }),
    null,
  );
});

test('spending shape covers this month only and skips historical entries', () => {
  const categories = [{ id: 'bills', subCategories: [] }, { id: 'food', subCategories: [] }, { id: 'fun', subCategories: [] }];
  const totals = natureThisMonth([
    { amount: 100, categoryId: 'bills', createdAt: inMonth },
    { amount: 200, categoryId: 'food', createdAt: inMonth },
    { amount: 300, categoryId: 'fun', createdAt: inMonth },
    { amount: 999, categoryId: 'fun', createdAt: lastMonth },
    { amount: 999, categoryId: 'fun', createdAt: inMonth, historicalOnly: true },
  ], categories, undefined, 'INR', NOW);
  assert.deepEqual(totals, { must: 100, need: 200, want: 300, total: 600 });
});

test('spentLastMonth covers only the previous month and the chosen scope', () => {
  const expenses = [
    { amount: 100, categoryId: 'food', subCategoryId: 'd', createdAt: lastMonth },
    { amount: 50, categoryId: 'fun', createdAt: lastMonth },
    { amount: 999, categoryId: 'food', createdAt: inMonth },
  ];
  assert.equal(spentLastMonth({ categoryId: null, subCategoryId: null }, expenses, NOW), 150);
  assert.equal(spentLastMonth({ categoryId: 'food', subCategoryId: null }, expenses, NOW), 100);
  assert.equal(spentLastMonth({ categoryId: 'food', subCategoryId: 'x' }, expenses, NOW), 0);
});
