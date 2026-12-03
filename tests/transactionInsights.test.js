import assert from 'node:assert/strict';
import { test } from 'node:test';

import { monthlyRuleTotals } from '../lib/recurring.js';
import { compareWithPreviousMonth, dailyHighlights, monthlySeries } from '../lib/transactionInsights.js';

const at = (day, hour = 10) => new Date(2026, 10, day, hour).toISOString();
const amount = (item) => item.amount;

test('nothing to show without a positive amount', () => {
  assert.equal(dailyHighlights([], amount), null);
  assert.equal(dailyHighlights([{ amount: 0, createdAt: at(1) }], amount), null);
  assert.equal(dailyHighlights([{ amount: 10, createdAt: 'not a date' }], amount), null);
});

test('adds up each day and finds the biggest', () => {
  const result = dailyHighlights([
    { amount: 100, createdAt: at(1, 9) },
    { amount: 200, createdAt: at(1, 20) },
    { amount: 50, createdAt: at(3) },
  ], amount, { now: new Date(2026, 10, 20) });
  assert.deepEqual(result.bars.map((bar) => bar.amount), [300, 0, 50]);
  assert.equal(result.unit, 'day');
  assert.equal(result.biggest.amount, 300);
  assert.equal(result.biggest.time, new Date(2026, 10, 1).getTime());
});

test('the average counts quiet days between the first and last', () => {
  const result = dailyHighlights(
    [{ amount: 300, createdAt: at(1) }, { amount: 300, createdAt: at(3) }],
    amount,
    { now: new Date(2026, 10, 20) },
  );
  assert.equal(result.average, 200);
});

test('a month period gets a bar for every day, zero where nothing was spent', () => {
  const range = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30, 23, 59, 59, 999) };
  const result = dailyHighlights(
    [{ amount: 40, createdAt: at(2) }, { amount: 60, createdAt: at(28) }],
    amount,
    { range, now: new Date(2026, 11, 5) },
  );
  assert.equal(result.bars.length, 30);
  assert.equal(result.bars[1].amount, 40);
  assert.equal(result.bars[27].amount, 60);
  assert.equal(result.bars.filter((bar) => bar.amount === 0).length, 28);
  assert.equal(result.average, 100 / 30);
});

test('an exclusive period end still gives one bar per day', () => {
  const range = { start: new Date(2026, 10, 9), end: new Date(2026, 10, 16) };
  const result = dailyHighlights([{ amount: 5, createdAt: at(10) }], amount, { range, now: new Date(2026, 10, 20) });
  assert.equal(result.bars.length, 7);
});

test('days still ahead in the period are left out of the average', () => {
  const range = { start: new Date(2026, 10, 1), end: new Date(2026, 10, 30, 23, 59, 59, 999) };
  const result = dailyHighlights([{ amount: 100, createdAt: at(3) }], amount, { range, now: new Date(2026, 10, 10, 12) });
  assert.equal(result.bars.length, 30);
  assert.equal(result.average, 10);
});

test('long periods get a bar per month', () => {
  const range = { start: new Date(2026, 3, 1), end: new Date(2027, 2, 31, 23, 59, 59, 999) };
  const result = dailyHighlights(
    [{ amount: 10, createdAt: new Date(2026, 3, 5).toISOString() }, { amount: 30, createdAt: new Date(2026, 6, 9).toISOString() }],
    amount,
    { range, now: new Date(2027, 5, 1) },
  );
  assert.equal(result.unit, 'month');
  assert.equal(result.bars.length, 12);
  assert.equal(result.bars[3].amount, 30);
  assert.equal(result.biggest.time, new Date(2026, 6, 1).getTime());
});

test('monthly rule totals scale by frequency and skip paused rules', () => {
  const rules = [
    { type: 'income', amount: 1200, frequency: 'yearly', active: true },
    { type: 'expense', amount: 100, frequency: 'monthly', active: true },
    { type: 'investment', amount: 12, frequency: 'weekly', active: true },
    { type: 'expense', amount: 999, frequency: 'monthly', active: false },
  ];
  const { moneyIn, moneyOut } = monthlyRuleTotals(rules, (rule) => rule.amount);
  assert.equal(moneyIn, 100);
  assert.equal(moneyOut, 152);
});

test('monthlySeries gives six months oldest first with their totals', () => {
  const now = new Date(2026, 10, 21);
  const series = monthlySeries([
    { amount: 100, createdAt: new Date(2026, 10, 2).toISOString() },
    { amount: 40, createdAt: new Date(2026, 5, 2).toISOString() },
    { amount: 999, createdAt: new Date(2026, 3, 2).toISOString() },
  ], amount, now);
  assert.equal(series.length, 6);
  assert.equal(series[0].amount, 40);
  assert.equal(series[5].amount, 100);
});

test('a month in progress is compared at the same point of the previous month', () => {
  const now = new Date(2026, 10, 10, 12);
  const range = { start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) };
  const items = [
    { amount: 110, createdAt: new Date(2026, 10, 5).toISOString() },
    { amount: 100, createdAt: new Date(2026, 9, 5).toISOString() },
    { amount: 500, createdAt: new Date(2026, 9, 25).toISOString() },
  ];
  const result = compareWithPreviousMonth(items, amount, range, now);
  assert.equal(Math.round(result.percent), 10);
});

test('a finished month is compared with the whole previous month, and nothing to compare gives null', () => {
  const range = { start: new Date(2026, 9, 1), end: new Date(2026, 10, 1) };
  const items = [
    { amount: 50, createdAt: new Date(2026, 9, 5).toISOString() },
    { amount: 100, createdAt: new Date(2026, 8, 25).toISOString() },
  ];
  assert.equal(Math.round(compareWithPreviousMonth(items, amount, range, new Date(2026, 10, 10)).percent), -50);
  assert.equal(compareWithPreviousMonth([], amount, range, new Date(2026, 10, 10)), null);
  assert.equal(compareWithPreviousMonth(items, amount, null), null);
});
