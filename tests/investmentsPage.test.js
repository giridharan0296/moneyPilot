import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  allocationRows, holdingBrokers, holdingsForView, sipSummary, todayChangeOf, unpricedGroups,
} from '../lib/investmentsPage.js';

const H = [
  { symbol: 'HDFCBANK', name: 'HDFC Bank', broker: 'zerodha', currentValue: 82560, investedValue: 74260, pnl: 8300, dayChangePct: 0.5 },
  { symbol: 'INFY', name: 'Infosys', broker: 'zerodha', currentValue: 49263, investedValue: 46290, pnl: 2973 },
  { symbol: 'N50', name: 'Nifty 50', broker: 'groww', currentValue: 148900, investedValue: 130800, pnl: 18100, dayChangePct: -1 },
];

describe('investments page', () => {
  it('adds up today\'s move from holdings that have one', () => {
    const t = todayChangeOf(H);
    assert.ok(Math.abs(t - (82560 - 82560 / 1.005 + 148900 - 148900 / 0.99)) < 0.01);
    assert.equal(todayChangeOf([{ currentValue: 10 }]), null);
  });

  it('filters by broker and sorts', () => {
    assert.deepEqual(holdingsForView(H).map((h) => h.symbol), ['N50', 'HDFCBANK', 'INFY']);
    assert.deepEqual(holdingsForView(H, { broker: 'zerodha', sort: 'name' }).map((h) => h.symbol), ['HDFCBANK', 'INFY']);
    assert.equal(holdingsForView(H, { sort: 'gain' })[0].symbol, 'N50');
    assert.deepEqual(holdingBrokers(H).map((b) => b.broker), ['groww', 'zerodha']);
  });

  it('groups investments without a market price by sub-category', () => {
    const cats = [
      { id: 'fd', label: 'Bank Deposits', subCategories: [{ id: 'fd_bank', label: 'Bank FD' }] },
      { id: 'government_savings', label: 'Government Savings', subCategories: [{ id: 'gov_ppf', label: 'PPF' }] },
      { id: 'stocks', label: 'Stocks' },
    ];
    const inv = [
      { categoryId: 'fd', subCategoryId: 'fd_bank', amount: 50000 },
      { categoryId: 'fd', subCategoryId: 'fd_bank', amount: 50000 },
      { categoryId: 'government_savings', subCategoryId: 'gov_ppf', amount: 60000 },
      { categoryId: 'stocks', amount: 14200 },
      { categoryId: 'fd', amount: 999, historicalOnly: true },
    ];
    assert.deepEqual(unpricedGroups(inv, cats).map((g) => [g.label, g.total, g.count]), [['Bank FD', 100000, 2], ['PPF', 60000, 1]]);
  });

  it('joins allocation with targets', () => {
    const { rows, hasTargets, offTarget } = allocationRows(
      [{ categoryId: 'stocks', label: 'Stocks', value: 720, percent: 72 }],
      [
        { categoryId: 'stocks', targetPercent: 65, driftValue: 70, action: 'over' },
        { categoryId: 'fd', label: 'FD', targetPercent: 35, driftValue: -350, action: 'under' },
      ],
    );
    assert.equal(hasTargets, true);
    assert.equal(offTarget, true);
    assert.deepEqual(rows.map((r) => [r.categoryId, r.targetPercent, r.action]), [['stocks', 65, 'over'], ['fd', 35, 'under']]);
  });

  it('sums SIPs a month and orders them by next date', () => {
    const d = (n) => new Date(2026, 11, n);
    const rules = [
      { id: 'a', type: 'investment', active: true, amount: 10000, frequency: 'monthly', next: d(5) },
      { id: 'b', type: 'investment', active: true, amount: 1200, frequency: 'yearly', next: d(1) },
      { id: 'c', type: 'investment', active: false, amount: 2000, frequency: 'monthly' },
      { id: 'e', type: 'expense', active: true, amount: 500, frequency: 'monthly' },
    ];
    const s = sipSummary(rules, (r) => r.next);
    assert.deepEqual(s.running.map((x) => x.rule.id), ['b', 'a']);
    assert.deepEqual(s.paused.map((x) => x.rule.id), ['c']);
    assert.equal(s.monthly, 10100);
  });
});

import { planRuleSweep, sipUnitsFor, transactionFromRule } from '../lib/recurring.js';

describe('D26 SIP units follow the price', () => {
  const rule = { id: 'r', type: 'investment', amount: 10000, instrumentSymbol: 'N50', investmentUnits: 40 };
  it('works units out from the price when one is known', () => {
    assert.equal(sipUnitsFor(rule, 250), 40);
    assert.equal(sipUnitsFor(rule, 242.8), 41.1862);
  });
  it('falls back to the rule\'s units, or none', () => {
    assert.equal(sipUnitsFor(rule, null), 40);
    assert.equal(sipUnitsFor({ ...rule, investmentUnits: null }, null), null);
  });
  it('is used when an instalment is posted', () => {
    const tx = transactionFromRule(rule, new Date(2026, 11, 5), { unitPriceFor: () => 200 });
    assert.equal(tx.investmentUnits, 50);
    const plain = transactionFromRule(rule, new Date(2026, 11, 5));
    assert.equal(plain.investmentUnits, 40);
  });
  it('the sweep passes the price through', () => {
    const r = {
      ...rule, active: true, frequency: 'monthly', startDate: new Date(2026, 10, 5).toISOString(),
      anchorDay: 5, anchorMonth: 10, startDateLocal: '2026-11-05', lastRunDate: null, accountId: 'a',
    };
    const { toAdd } = planRuleSweep([r], { accounts: [{ id: 'a' }], baseCurrency: 'INR', fxRates: {}, now: new Date(2026, 10, 6), unitPriceFor: () => 500 });
    assert.equal(toAdd.length, 1);
    assert.equal(toAdd[0].tx.investmentUnits, 20);
  });
});
