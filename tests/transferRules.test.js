// Repeating transfers (recurring rules of type 'transfer'), Top routes and
// base-currency transfer totals.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  monthlyRuleTotals,
  planRuleSweep,
  planTransferRuleSweep,
  transferFromRule,
  transferRuleProblem,
} from '../lib/recurring.js';
import { topTransferRoutes, transferAmountInBase, transferCurrency } from '../lib/transfers.js';

const accounts = [
  { id: 'salary', label: 'Salary', currency: 'INR' },
  { id: 'savings', label: 'Savings', currency: 'INR' },
  { id: 'wise', label: 'Wise', currency: 'USD' },
  { id: 'chase', label: 'Chase', currency: 'USD' },
];

const rule = (over = {}) => ({
  id: 'rec_x',
  type: 'transfer',
  amount: 10000,
  accountId: 'salary',
  targetAccountId: 'savings',
  note: 'Move to savings',
  tags: [],
  frequency: 'monthly',
  monthlyMode: 'date',
  anchorDay: 1,
  startDate: new Date(2026, 8, 1).toISOString(),
  startDateLocal: '2026-09-01',
  lastRunDate: null,
  active: true,
  ...over,
});

describe('repeating transfers', () => {
  it('books every due month as an internal transfer with a stable per-day id', () => {
    const now = new Date(2026, 10, 17);
    const { toAdd, ruleUpdates } = planTransferRuleSweep([rule()], { accounts, now });
    assert.deepEqual(toAdd.map((t) => t.createdAt.slice(0, 7)), ['2026-09', '2026-10', '2026-11'].map((m) => new Date(`${m}-01T00:00:00`).toISOString().slice(0, 7)));
    assert.equal(toAdd.length, 3);
    for (const t of toAdd) {
      assert.equal(t.kind, 'internal_transfer');
      assert.equal(t.accountId, 'salary');
      assert.equal(t.targetAccountId, 'savings');
      assert.equal(t.amount, 10000);
      assert.equal(t.recurringRuleId, 'rec_x');
    }
    assert.equal(toAdd[0].id, 'rec_x_2026-09-01');
    assert.equal(ruleUpdates.length, 1);
    // Running again from the advanced cursor books nothing more.
    const again = planTransferRuleSweep([rule({ lastRunDate: ruleUpdates[0].lastRunDate })], { accounts, now });
    assert.equal(again.toAdd.length, 0);
  });

  it('skips paused rules and rules whose accounts are gone or differ in currency', () => {
    const now = new Date(2026, 10, 17);
    assert.equal(planTransferRuleSweep([rule({ active: false })], { accounts, now }).toAdd.length, 0);
    assert.equal(planTransferRuleSweep([rule({ targetAccountId: 'gone' })], { accounts, now }).toAdd.length, 0);
    assert.equal(planTransferRuleSweep([rule({ targetAccountId: 'wise' })], { accounts, now }).toAdd.length, 0);
    assert.equal(transferRuleProblem(rule({ targetAccountId: 'wise' }), accounts), 'currency_mismatch');
    assert.equal(transferRuleProblem(rule({ targetAccountId: 'salary' }), accounts), 'same_account');
    assert.equal(transferRuleProblem(rule({ accountId: 'wise', targetAccountId: 'chase' }), accounts), null);
  });

  it('is not money in or out, and the transaction sweep leaves it alone', () => {
    const totals = monthlyRuleTotals([rule(), { type: 'expense', amount: 500, frequency: 'monthly', active: true }], (r) => r.amount);
    assert.deepEqual(totals, { moneyIn: 0, moneyOut: 500 });
    const sweep = planRuleSweep([rule()], { accounts, baseCurrency: 'INR', fxRates: {}, now: new Date(2026, 10, 17) });
    assert.equal(sweep.toAdd.length, 0);
    assert.equal(sweep.updatedRules[0].lastRunDate, null);
  });

  it('transferFromRule keeps the note and tags', () => {
    const t = transferFromRule(rule({ tags: ['auto'] }), new Date(2026, 9, 1));
    assert.deepEqual([t.note, t.tags], ['Move to savings', ['auto']]);
  });
});

describe('transfer currency and top routes', () => {
  const fxRates = { USD: { rate: 88 } };
  const t = (over) => ({ kind: 'internal_transfer', amount: 100, accountId: 'salary', targetAccountId: 'savings', ...over });

  it('reads the amount in the source account currency and converts to base', () => {
    assert.equal(transferCurrency(t({ accountId: 'wise' }), accounts, 'INR'), 'USD');
    assert.equal(transferCurrency(t(), accounts, 'INR'), 'INR');
    assert.equal(transferAmountInBase(t(), accounts, fxRates, 'INR'), 100);
    assert.equal(transferAmountInBase(t({ accountId: 'wise', targetAccountId: 'chase' }), accounts, fxRates, 'INR'), 8800);
  });

  it('ranks own-account routes by base-currency total, ignoring lend / borrow', () => {
    const routes = topTransferRoutes([
      t({ amount: 5000 }),
      t({ amount: 7000 }),
      t({ accountId: 'savings', targetAccountId: 'salary', amount: 1000 }),
      { kind: 'lend', amount: 99999, accountId: 'salary', counterpartyName: 'Rahul' },
    ], { accounts, fxRates, baseCurrency: 'INR' });
    assert.deepEqual(routes.map((r) => [r.fromAccountId, r.toAccountId, r.total, r.count]), [
      ['salary', 'savings', 12000, 2],
      ['savings', 'salary', 1000, 1],
    ]);
  });
});
