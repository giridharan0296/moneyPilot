import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { planPeriodDelete, presetRange } from '../lib/deleteByPeriod.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const ALL = ['expense', 'income', 'investment', 'transfer'];

describe('planPeriodDelete', () => {
  const expenses = [
    { id: 'e1', amount: 100, createdAt: at(2026, 3, 1, 0) },
    { id: 'e2', amount: 50, createdAt: at(2026, 3, 31, 23) },
    { id: 'e3', amount: 70, createdAt: at(2026, 4, 1, 0) },
    { id: 'e4', amount: 30, createdAt: at(2026, 3, 10), linkedLoanId: 'L1' },
    { id: 'e5', amount: 30, createdAt: at(2026, 3, 11), linkedTransferId: 'T9' },
  ];
  const income = [{ id: 'i1', amount: 900, createdAt: at(2026, 3, 5) }];
  const transfers = [
    { id: 't1', kind: 'internal_transfer', createdAt: at(2026, 3, 2) },
    { id: 't2', kind: 'lend', createdAt: at(2026, 3, 3) },
    { id: 't3', kind: 'internal_transfer', linkedLoanId: 'L1', createdAt: at(2026, 3, 4) },
  ];
  const from = new Date(2026, 2, 1);
  const to = new Date(2026, 2, 31);

  it('includes whole first and last days and keeps linked rows', () => {
    const plan = planPeriodDelete({ expenses, income, transfers, from, to, kinds: ALL });
    assert.deepEqual(plan.byKind.expense.ids, ['e1', 'e2']);
    assert.equal(plan.byKind.expense.kept, 2);
    assert.deepEqual(plan.byKind.income.ids, ['i1']);
    assert.deepEqual(plan.byKind.transfer.ids, ['t1']);
    assert.equal(plan.byKind.transfer.kept, 2);
    assert.equal(plan.total, 4);
    assert.equal(plan.kept, 4);
  });

  it('skips kinds that are not chosen', () => {
    const plan = planPeriodDelete({ expenses, income, transfers, from, to, kinds: ['income'] });
    assert.equal(plan.total, 1);
    assert.deepEqual(plan.byKind.expense.ids, []);
    assert.equal(plan.kept, 0);
  });

  it('returns nothing when From is after To', () => {
    const plan = planPeriodDelete({ expenses, income, transfers, from: to, to: from, kinds: ALL });
    assert.equal(plan.total, 0);
  });
});

describe('presetRange', () => {
  const now = new Date(2026, 0, 15, 10);
  it('last month wraps into the previous year', () => {
    const r = presetRange('last_month', now);
    assert.equal(r.from.getTime(), new Date(2025, 11, 1).getTime());
    assert.equal(r.to.getDate(), 31);
    assert.equal(r.to.getMonth(), 11);
  });
  it('last year covers the full calendar year', () => {
    const r = presetRange('last_year', now);
    assert.equal(r.from.getTime(), new Date(2025, 0, 1).getTime());
    assert.equal(r.to.getFullYear(), 2025);
    assert.equal(r.to.getMonth(), 11);
  });
  it('custom has no preset range', () => {
    assert.equal(presetRange('custom', now), null);
  });
});
