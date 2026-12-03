import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { goalAddedTotal, removeGoalEntryBalanced } from '../lib/goals.js';
import { applyBudgetUpdate, limitForPeriod } from '../lib/budget.js';
import { openingCleanupForDeleted } from '../lib/deleteByPeriod.js';
import { buildBudgetReport } from '../lib/budgetReport.js';
import searchTransactions from '../lib/searchTransactions.js';
import { accountUsage } from '../lib/accountUsage.js';

describe('D1 removing a goal add trims the take-outs it paid for', () => {
  const entries = [
    { id: 'a', type: 'add', amount: 1000, accountId: 'sbi', date: '2026-11-01' },
    { id: 't', type: 'take', amount: 400, accountId: 'sbi', date: '2026-11-05' },
  ];
  it('drops the orphan take-out, so the next add counts in full', () => {
    const { entries: left, trimmed } = removeGoalEntryBalanced(entries, 'a');
    assert.deepEqual(left, []);
    assert.deepEqual(trimmed, [{ id: 't', amount: 400, accountId: 'sbi', removed: true }]);
    const again = [...left, { id: 'b', type: 'add', amount: 1000, accountId: 'sbi', date: '2026-11-10' }];
    assert.equal(goalAddedTotal({ entries: again }), 1000);
  });
  it('only trims what no longer fits, newest take-out first', () => {
    const more = [{ id: 'a0', type: 'add', amount: 300, accountId: 'sbi', date: '2026-10-01' }, ...entries];
    const { entries: left } = removeGoalEntryBalanced(more, 'a');
    assert.deepEqual(left.map((e) => [e.id, e.amount]), [['a0', 300], ['t', 300]]);
  });
  it('leaves other accounts and take-out removals alone', () => {
    assert.deepEqual(removeGoalEntryBalanced(entries, 't').entries.map((e) => e.id), ['a']);
  });
});

describe('D2 a budget with a new period or category starts its limit history again', () => {
  const list = [{ id: 'b', categoryId: 'food', period: 'monthly', amount: 20000,
    amountHistory: [{ amount: 20000, from: '2026-01-01T00:00:00.000Z' }] }];
  const now = new Date('2026-11-28T10:00:00Z');
  it('monthly 20,000 to weekly 3,000: past weeks are not judged on 20,000', () => {
    const { list: next } = applyBudgetUpdate(list, 'b', { period: 'weekly', amount: 3000 }, now);
    assert.deepEqual(next[0].amountHistory, [{ amount: 3000, from: now.toISOString() }]);
    const lastWeek = limitForPeriod(next[0], new Date('2026-11-20T00:00:00Z'));
    assert.deepEqual(lastWeek, { limit: 3000, limitKnown: false });
  });
  it('a plain limit change keeps the history', () => {
    const { list: next } = applyBudgetUpdate(list, 'b', { amount: 25000 }, now);
    assert.equal(next[0].amountHistory.length, 2);
  });
});

describe('D3 Delete by period removes the holdings of deleted entries', () => {
  const inv = [
    { id: 'h', openingPosition: { lots: [{ id: 'lot1' }, { id: 'lot2' }] } },
    { id: 'p1', brokerId: 'zer', instrumentSymbol: 'nmdc' },
    { id: 'p2', brokerId: 'zer', instrumentSymbol: 'NMDC' },
    { id: 'q', brokerId: 'zer', instrumentSymbol: 'TCS' },
  ];
  it('drops saved lots, and an instrument only when none of its entries is left', () => {
    assert.deepEqual(openingCleanupForDeleted(inv, ['h', 'p1', 'q']), {
      lotIds: ['lot1', 'lot2'], instruments: [{ broker: 'zer', symbol: 'TCS' }],
    });
    assert.deepEqual(openingCleanupForDeleted(inv, ['p1', 'p2']).instruments, [{ broker: 'zer', symbol: 'nmdc' }]);
  });
});

describe('D7 and D8 search filters', () => {
  const items = [
    { type: 'expense', date: new Date(2026, 10, 1, 8).toISOString(), amount: 10, currency: 'USD', amountInBase: 880 },
    { type: 'expense', date: new Date(2026, 10, 1, 20).toISOString(), amount: 500, currency: 'INR' },
  ];
  it('From keeps the whole first day, even when picked in the afternoon', () => {
    const r = searchTransactions({ items, dateFrom: new Date(2026, 10, 1, 15), dateTo: new Date(2026, 10, 1, 15) });
    assert.equal(r.length, 2);
  });
  it('amount range compares in base currency', () => {
    const r = searchTransactions({ items, amountMin: 800, amountInBase: (i) => i.amountInBase ?? i.amount });
    assert.equal(r.length, 1);
    assert.equal(r[0].item.currency, 'USD');
  });
});

describe('D10 archived goals still count in the delete-account warning', () => {
  it('counts money an archived goal holds', () => {
    const goals = [{ name: 'Old', kind: 'save', active: false, entries: [{ id: 'a', type: 'add', amount: 500, accountId: 'sbi' }] }];
    assert.equal(accountUsage('sbi', { goals }).setAside, 500);
  });
});

describe('D12 This FY in April', () => {
  it('shows nothing instead of last year', () => {
    const report = buildBudgetReport([{ id: 'b', categoryId: 'food', period: 'monthly', amount: 100 }],
      [{ categoryId: 'food', amount: 50, createdAt: new Date(2026, 2, 10).toISOString() }],
      { months: 0, now: new Date(2026, 3, 5) });
    assert.equal(report.rows.length, 0);
    assert.equal(report.monthlyCount, 1);
  });
});
