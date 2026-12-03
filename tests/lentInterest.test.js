import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { LENT_INTEREST_SOURCE, lentInterestRow, planLentInterestIncome } from '../lib/lentInterest.js';
import { buildHealthChecks, costliestLoan } from '../lib/portfolioHealth.js';

const lent = (events, extra = {}) => ({
  id: 'L', name: 'Kumar loan', lenderName: 'Kumar', direction: 'owed_to_me', disbursementAccountId: 'acc', events, ...extra,
});
const pay = (id, interest, extra = {}) => ({ id, kind: 'emi', date: '2026-11-10T06:30:00.000Z', amount: interest, interest, principal: 0, bookIncome: true, ...extra });

describe('interest received on money lent', () => {
  it('makes an income row for a flagged payment', () => {
    const row = lentInterestRow(lent([]), pay('e1', 4000));
    assert.equal(row.id, 'tx_loanint_e1');
    assert.equal(row.amount, 4000);
    assert.equal(row.subCategoryId, 'income_loan_interest');
    assert.equal(row.accountId, 'acc');
    assert.equal(row.note, 'Interest · Kumar');
  });

  it('skips old payments, borrowed loans and payments with no interest', () => {
    assert.equal(lentInterestRow(lent([]), pay('e1', 4000, { bookIncome: undefined })), null);
    assert.equal(lentInterestRow(lent([], { direction: 'owed_by_me' }), pay('e1', 4000)), null);
    assert.equal(lentInterestRow(lent([]), pay('e1', 0)), null);
  });

  it('adds, updates and removes rows to match the loans', () => {
    const loans = [lent([pay('e1', 4000), pay('e2', 4000)])];
    const income = [
      { id: 'tx_loanint_e1', amount: 3500, accountId: 'acc', createdAt: '2026-11-10T06:30:00.000Z', note: 'Interest · Kumar', generatedBy: LENT_INTEREST_SOURCE },
      { id: 'tx_loanint_gone', amount: 100, generatedBy: LENT_INTEREST_SOURCE },
      { id: 'other', amount: 9, generatedBy: undefined },
    ];
    const ops = planLentInterestIncome({ loans, income });
    assert.deepEqual(ops.map((o) => [o.type, o.row?.id ?? o.id]).sort(), [
      ['add', 'tx_loanint_e2'], ['remove', 'tx_loanint_gone'], ['update', 'tx_loanint_e1'],
    ]);
    assert.equal(ops.find((o) => o.type === 'update').row.amount, 4000);
  });

  it('is idle once in step, and respects the account opening date', () => {
    const loans = [lent([pay('e1', 4000)])];
    const income = [lentInterestRow(loans[0], loans[0].events[0])];
    assert.deepEqual(planLentInterestIncome({ loans, income }), []);
    assert.deepEqual(planLentInterestIncome({ loans, income: [], canGenerate: () => false }), []);
  });
});

describe('costly loan check', () => {
  const borrowed = (id, rate, extra = {}) => ({ id, name: id, direction: 'owed_by_me', status: 'active', ratePct: rate, currentOutstanding: 300000, method: 'reducing', ...extra });
  it('picks the dearest loan at 20% a year or more', () => {
    assert.equal(costliestLoan([borrowed('a', 12), borrowed('b', 18)]), null);
    const c = costliestLoan([borrowed('a', 24), borrowed('b', 30, { method: 'interest_only', emiAmount: 7500 }), borrowed('c', 40, { direction: 'owed_to_me' })]);
    assert.equal(c.loan.id, 'b');
    assert.equal(c.monthlyInterest, 7500);
  });
  it('adds a line to Health', () => {
    const { checks, attention } = buildHealthChecks({ loans: [borrowed('Ravi hand loan', 30)], fmt: (n) => `₹${n}` });
    assert.equal(checks[0].key, 'costly_loan');
    assert.equal(checks[0].detail, 'Ravi hand loan costs 30% a year. Paying it back first saves ₹7500 a month');
    assert.equal(attention, 1);
  });
});
