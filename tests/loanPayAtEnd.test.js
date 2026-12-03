import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  computeEmiAmount, computeMaxPayableAtDate, computePayAtEndDue, computePayoffProjection,
  finalizeLoanClosure, rebuildLoanLedger, simpleInterestBetween, splitPrincipalInterestAtDate,
} from '../lib/loans.js';

const iso = (y, m, d) => new Date(y, m - 1, d, 10, 0).toISOString();
const si = (bal, rate, days) => Math.round(((bal * rate * days) / 36500) * 100) / 100;

function goldLoan(events = []) {
  return {
    id: 'g', method: 'pay_at_end', principal: 200000, ratePct: 9, tenureMonths: 0, emiAmount: 0,
    disburseDate: iso(2026, 1, 1), direction: 'owed_by_me',
    events: [{ id: 'd', kind: 'disburse', date: iso(2026, 1, 1), principal: 200000, initialRatePct: 9 }, ...events],
  };
}

describe('pay at the end', () => {
  it('has no monthly EMI', () => {
    assert.equal(computeEmiAmount(goldLoan()), 0);
  });

  it('simple interest counts whole days', () => {
    assert.equal(simpleInterestBetween(200000, 9, iso(2026, 1, 1), iso(2026, 1, 1)), 0);
    assert.equal(Math.round(simpleInterestBetween(200000, 9, iso(2026, 1, 1), iso(2027, 1, 1))), 18000);
  });

  it('owes the loan plus interest built up', () => {
    const due = computePayAtEndDue(goldLoan(), iso(2026, 6, 1));
    assert.equal(due.principal, 200000);
    assert.equal(due.interest, si(200000, 9, 151));
    assert.equal(due.total, 200000 + si(200000, 9, 151));
  });

  it('a payment clears interest first, then the loan', () => {
    const loan = goldLoan([
      { id: 'e1', kind: 'emi', date: iso(2026, 6, 1), amount: si(200000, 9, 151) },
      { id: 'e2', kind: 'emi', date: iso(2026, 7, 1), amount: 50000 },
    ]);
    const ledger = rebuildLoanLedger(loan);
    const e1 = ledger.events.find((e) => e.id === 'e1');
    assert.equal(e1.interest, si(200000, 9, 151));
    assert.equal(e1.principal, 0);
    const e2 = ledger.events.find((e) => e.id === 'e2');
    assert.equal(e2.interest, si(200000, 9, 30));
    assert.equal(e2.principal, Math.round((50000 - si(200000, 9, 30)) * 100) / 100);
    assert.equal(ledger.currentOutstanding, Math.round((200000 - e2.principal) * 100) / 100);
    assert.equal(ledger.emiAmount, 0);

    const after = { ...loan, events: ledger.events, currentOutstanding: ledger.currentOutstanding };
    const due = computePayAtEndDue(after, iso(2026, 8, 1));
    assert.equal(due.interest, si(ledger.currentOutstanding, 9, 31));
  });

  it('paying the total closes the loan', () => {
    const total = computePayAtEndDue(goldLoan(), iso(2027, 1, 1)).total;
    assert.equal(computeMaxPayableAtDate(goldLoan(), iso(2027, 1, 1)), total);
    const loan = goldLoan([{ id: 'c', kind: 'emi', date: iso(2027, 1, 1), amount: total }]);
    const ledger = rebuildLoanLedger(loan);
    assert.equal(ledger.currentOutstanding, 0);
    const closed = finalizeLoanClosure({ ...loan, events: ledger.events, currentOutstanding: 0 });
    assert.equal(closed.status, 'closed');
  });

  it('unpaid interest carries over a rate change', () => {
    const loan = goldLoan([{ id: 'r', kind: 'rate_change', date: iso(2026, 3, 2), newRatePct: 12 }]);
    const due = computePayAtEndDue(loan, iso(2026, 4, 1));
    assert.equal(due.interest, Math.round((si(200000, 9, 60) + si(200000, 12, 30)) * 100) / 100);
  });

  it('the split preview matches the ledger', () => {
    const loan = goldLoan();
    const split = splitPrincipalInterestAtDate(loan, iso(2026, 6, 1), 10000);
    assert.equal(split.interest, si(200000, 9, 151));
    assert.equal(split.principal, Math.round((10000 - si(200000, 9, 151)) * 100) / 100);
  });

  it('ends on the pay-back date', () => {
    const p = computePayoffProjection({ ...goldLoan(), currentOutstanding: 200000, repayByDate: iso(2027, 1, 1) });
    assert.equal(p.projectedClosureDate.getFullYear(), 2027);
  });
});
