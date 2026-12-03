import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  estimateGoldValue, goldLoanCheck, goldReferenceRate, pledgeSummary, pledgedAssetIds, pledgedGoldValue,
} from '../lib/goldPledge.js';
import { liquidityTiers } from '../lib/netWorthLiquidity.js';
import { buildDueReminders } from '../lib/dueReminders.js';

const necklace = {
  id: 'a1', name: 'Necklace', categoryId: 'gold', value: 400000, valueInBase: 400000,
  metal: 'gold', purity: '22k', weightGrams: 40, referenceRatePerGram: 12000, valuedAt: '2026-11-01T00:00:00Z',
};
const coins = { id: 'a2', name: 'Coins', categoryId: 'gold', value: 100000 };
const assets = [necklace, coins];
const now = new Date(2026, 11, 1, 10);

const loan = (over = {}) => ({
  id: 'l1', name: 'Gold loan', kind: 'gold', direction: 'owed_by_me', status: 'active', method: 'interest_only',
  principal: 200000, currentOutstanding: 200000, ratePct: 9, pledgedAssetIds: ['a1'], ...over,
});

describe('gold pledged against a loan', () => {
  it('values the pledged gold and the loan as a share of it', () => {
    const p = pledgeSummary(loan(), assets, now);
    assert.equal(p.value, 400000);
    assert.equal(p.grams, 40);
    assert.equal(Math.round(p.ltvPct), 50);
    assert.equal(p.level, 'ok');
  });

  it('values gold not in Net worth at the rate Net worth last used', () => {
    assert.equal(goldReferenceRate(assets), 12000);
    assert.equal(estimateGoldValue(10, '24k', assets), Math.round(10 * 12000 * 0.999));
    const p = pledgeSummary(loan({ pledgedAssetIds: [], pledgedGold: { weightGrams: 10, purity: '24k', value: 1 } }), assets, now);
    assert.equal(p.value, Math.round(10 * 12000 * 0.999));
  });

  it('uses the saved value when there is no rate', () => {
    const p = pledgeSummary(loan({ pledgedAssetIds: [], pledgedGold: { weightGrams: 10, purity: '22k', value: 90000 } }), [coins], now);
    assert.equal(p.value, 90000);
  });

  it('no pledge, no summary', () => {
    assert.equal(pledgeSummary(loan({ pledgedAssetIds: [] }), assets, now), null);
  });

  it('pledged gold of open loans only, each asset once', () => {
    const loans = [loan(), loan({ id: 'l2' }), loan({ id: 'l3', pledgedAssetIds: ['a2'], status: 'closed', currentOutstanding: 0 })];
    assert.deepEqual([...pledgedAssetIds(loans)], ['a1']);
    assert.equal(pledgedGoldValue(loans, assets), 400000);
  });

  it('pledged gold is not money you can reach', () => {
    const rows = [{ id: 'cash', value: 100000 }, { id: 'gold', value: 500000 }];
    assert.equal(liquidityTiers(rows, 0, 400000).reachable, 200000);
    assert.equal(liquidityTiers(rows, 0, 0).reachable, 600000);
  });

  it('Health warns above the lender limit', () => {
    const c = goldLoanCheck([loan({ currentOutstanding: 320000 })], assets, now);
    assert.equal(c.key, 'gold_loan');
    assert.equal(c.status, 'warn');
    assert.equal(c.statusLabel, '80%');
    assert.equal(c.loanId, 'l1');
  });

  it('Health mentions the end date within 30 days, and when it has passed', () => {
    const soon = goldLoanCheck([loan({ repayByDate: new Date(2026, 11, 21).toISOString() })], assets, now);
    assert.equal(soon.label, 'Loan ending');
    assert.equal(soon.statusLabel, '20 days');
    const late = goldLoanCheck([loan({ repayByDate: new Date(2026, 10, 28).toISOString() })], assets, now);
    assert.equal(late.statusLabel, 'Overdue');
    assert.equal(goldLoanCheck([loan({ repayByDate: new Date(2027, 5, 1).toISOString() })], assets, now), null);
  });

  it('pay at the end counts the interest built up', () => {
    const l = loan({
      method: 'pay_at_end', disburseDate: new Date(2026, 0, 1).toISOString(),
      events: [{ id: 'd', kind: 'disburse', date: new Date(2026, 0, 1).toISOString(), principal: 200000, initialRatePct: 9 }],
    });
    const p = pledgeSummary(l, assets, now);
    assert.ok(p.owed > 200000);
  });
});

describe('pay-at-the-end reminders', () => {
  it('reminds a week before the pay-back date, never a ₹0 EMI', () => {
    const l = loan({
      method: 'pay_at_end', emiAmount: 0, emiDayOfMonth: 5, repayByDate: new Date(2026, 11, 20).toISOString(),
    });
    const out = buildDueReminders({ loans: [l], prefs: { billsEnabled: true, billsDaysBefore: 1 }, now });
    assert.equal(out.length, 1);
    assert.match(out[0].title, /Loan ends/);
    assert.equal(out[0].at.getDate(), 13);
  });
});
