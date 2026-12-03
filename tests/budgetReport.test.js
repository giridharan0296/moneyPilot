import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildBudgetReport, monthsForPreset, tidyAmount } from '../lib/budgetReport.js';

const NOW = new Date(2026, 10, 20, 10); // 20 Nov 2026
const at = (y, m, d = 10) => new Date(y, m - 1, d, 12).toISOString();

// One expense per month for the last `n` finished months, newest first.
function monthly(categoryId, amounts) {
  return amounts.map((amount, i) => ({ categoryId, amount, createdAt: at(2026, 10 - i) }));
}

describe('buildBudgetReport', () => {
  const food = { id: 'f', categoryId: 'food', period: 'monthly', amount: 12000 };
  const fun = { id: 'e', categoryId: 'fun', period: 'monthly', amount: 5000 };
  const bills = { id: 'b', categoryId: 'bills', period: 'monthly', amount: 9000 };
  const weekly = { id: 'w', categoryId: 'food', period: 'weekly', amount: 3000 };
  const expenses = [
    ...monthly('food', [12900, 12400, 11000, 13100]), // over 3 of 4
    ...monthly('fun', [2000, 2500, 2200, 2300]), // ~45% used
    ...monthly('bills', [8000, 9500, 8800, 8900]), // over once
  ];

  const r = buildBudgetReport([food, fun, bills, weekly], expenses, { months: 4, now: NOW });

  it('scores every budget-month and the total overspend', () => {
    assert.equal(r.rows.length, 3);
    assert.equal(r.counted, 12);
    assert.equal(r.kept, 8);
    assert.equal(r.totalOver, 900 + 400 + 1100 + 500);
    assert.equal(r.mostOver.budget.id, 'f');
    assert.equal(r.otherPeriods, 1);
  });

  it('lists months oldest first with matching columns', () => {
    const foodRow = r.rows.find((x) => x.budget.id === 'f');
    assert.equal(foodRow.months[0].start.getMonth(), 6); // July
    assert.equal(foodRow.months[3].start.getMonth(), 9); // October
    assert.equal(r.columns.length, 4);
  });

  it('suggests raising a budget that is over most months', () => {
    const raise = r.suggestions.find((s) => s.kind === 'raise');
    assert.equal(raise.row.budget.id, 'f');
    assert.equal(raise.amount, 12500); // average 12,350 rounded up to 500s
  });

  it('suggests lowering a barely used budget and says what it frees', () => {
    const lower = r.suggestions.find((s) => s.kind === 'lower');
    assert.equal(lower.row.budget.id, 'e');
    assert.equal(lower.amount, 2900); // 2,250 * 1.25 = 2,812.5 -> 2,900
    assert.equal(lower.frees, 2100);
  });

  it('gives no advice with fewer than 3 months', () => {
    const short = buildBudgetReport([food], expenses, { months: 2, now: NOW });
    assert.equal(short.suggestions.length, 0);
  });

  it('skips paused budgets', () => {
    const paused = buildBudgetReport([{ ...food, active: false }], expenses, { months: 4, now: NOW });
    assert.equal(paused.rows.length, 0);
  });
});

describe('helpers', () => {
  it('tidyAmount rounds up to 100s, or 500s from 10,000', () => {
    assert.equal(tidyAmount(2812.5), 2900);
    assert.equal(tidyAmount(12350), 12500);
  });
  it('monthsForPreset follows the Reports period', () => {
    assert.equal(monthsForPreset('3m', NOW), 3);
    assert.equal(monthsForPreset('12m', NOW), 12);
    assert.equal(monthsForPreset('fy', NOW), 7); // Apr..Oct finished
    assert.equal(monthsForPreset('fy', new Date(2026, 3, 5)), 0); // April: none finished yet
  });
});
