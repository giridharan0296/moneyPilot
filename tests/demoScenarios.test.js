import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildDemoData } from '../lib/demoData.js';
import { planLentInterestIncome } from '../lib/lentInterest.js';
import { computePayAtEndDue, rebuildLoanLedger } from '../lib/loans.js';
import { pledgeSummary, pledgedGoldValue } from '../lib/goldPledge.js';
import { buildHealthChecks } from '../lib/portfolioHealth.js';
import { countStale } from '../lib/staleValues.js';
import { sipSummary, unpricedGroups } from '../lib/investmentsPage.js';
import { DEFAULT_INVESTMENT_CATEGORIES } from '../constants.js';

const demo = buildDemoData();
const loan = (id) => demo.loans.find((l) => l.id === id);

describe('demo data covers this release', () => {
  it('interest-only borrowed loan replays to its stored state', () => {
    const l = loan('demo_loan_ravi');
    const r = rebuildLoanLedger(l, l.events);
    assert.equal(r.currentOutstanding, l.currentOutstanding);
    assert.equal(r.emiAmount, l.emiAmount);
    const emis = r.events.filter((e) => e.kind === 'emi');
    assert.ok(emis.every((e) => e.principal === 0));
  });

  it('gold loan paid at the end replays, with its necklace pledged', () => {
    const l = loan('demo_loan_gold');
    const r = rebuildLoanLedger(l, l.events);
    assert.equal(r.currentOutstanding, 200000);
    assert.equal(r.emiAmount, 0);
    const paid = r.events.find((e) => e.kind === 'emi');
    assert.equal(paid.principal, 0);
    assert.ok(paid.interest > 0);
    const due = computePayAtEndDue({ ...l, events: r.events });
    assert.ok(due.interest > 0 && due.interest < 200000 * 0.09);
    const pledge = pledgeSummary({ ...l, events: r.events }, demo.netWorth.assets);
    assert.equal(pledge.grams, 40);
    assert.ok(pledge.ltvPct > 30 && pledge.ltvPct < 75);
    assert.ok(pledgedGoldValue(demo.loans, demo.netWorth.assets) > 0);
    assert.ok(demo.netWorth.liabilities.some((x) => x.id === l.linkedLiabilityId));
  });

  it('flat fixed-months loan replays to its stored state', () => {
    const l = loan('demo_loan_suresh');
    const r = rebuildLoanLedger(l, l.events);
    assert.equal(r.currentOutstanding, l.currentOutstanding);
    assert.deepEqual(r.events.filter((e) => e.kind === 'emi').map((e) => e.interest), [1250, 1250, 1250, 1250, 1250]);
  });

  it('interest received on money lent already has its income rows', () => {
    const l = loan('demo_loan_kumar');
    const r = rebuildLoanLedger(l, l.events);
    const rebuilt = [{ ...l, events: r.events }];
    assert.deepEqual(planLentInterestIncome({ loans: rebuilt, income: demo.transactions.income }), []);
    assert.equal(demo.transactions.income.filter((t) => t.subCategoryId === 'income_loan_interest').length, 7);
  });

  it('Health has every kind of check to show', () => {
    const staleCount = countStale(demo.netWorth.assets) + countStale(demo.netWorth.liabilities);
    assert.ok(staleCount >= 2);
    const { checks } = buildHealthChecks({
      loans: demo.loans, policies: demo.insurancePolicies, staleCount, coverMonths: 4,
      debt: { pct: 40, level: 'watch' }, cardUse: { pct: 12, level: 'low' },
    });
    const keys = checks.map((c) => c.key);
    for (const k of ['cover', 'debt', 'cards', 'costly_loan', 'insurance', 'stale']) assert.ok(keys.includes(k), k);
    assert.ok(demo.accounts.some((a) => Number(a.creditLimit) > 0));
  });

  it('has refunds, SIPs running and paused, and deposits without a price', () => {
    assert.ok(demo.transactions.expenses.filter((t) => t.isRefund && t.amount < 0).length >= 2);
    const s = sipSummary(demo.recurring.rules, () => new Date());
    assert.equal(s.running.length, 2);
    assert.equal(s.paused.length, 1);
    const groups = unpricedGroups(demo.transactions.investments, DEFAULT_INVESTMENT_CATEGORIES);
    const labels = groups.map((g) => g.subCategoryId);
    assert.ok(labels.includes('gov_ppf'));
    assert.ok(labels.includes('gold_chit'));
  });
});
