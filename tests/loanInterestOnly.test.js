import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  annualRateFromQuote, monthlyInterestOn, quoteFromAnnualRate, rateViews, ratesFromPayment,
} from '../lib/loanRates.js';
import {
  computeAdjustment, computeEmiAmount, computeInterestOnlyDue, computeMaxPayableAtDate, computePayoffProjection,
  rebuildLoanLedger, splitPrincipalInterestAtDate,
} from '../lib/loans.js';

describe('loan rates, any way the lender says it', () => {
  it('turns each quote into % a year', () => {
    assert.equal(annualRateFromQuote('pct_year', 30), 30);
    assert.equal(annualRateFromQuote('pct_month', 2.5), 30);
    assert.equal(annualRateFromQuote('per_lakh', 2500), 30);
    assert.equal(annualRateFromQuote('month_amount', 7500, 300000), 30);
    assert.ok(Number.isNaN(annualRateFromQuote('month_amount', 7500, 0)));
    assert.ok(Number.isNaN(annualRateFromQuote('pct_year', -1)));
  });

  it('goes back the other way', () => {
    assert.equal(quoteFromAnnualRate('per_lakh', 30), 2500);
    assert.equal(quoteFromAnnualRate('pct_month', 30), 2.5);
    assert.equal(quoteFromAnnualRate('month_amount', 30, 300000), 7500);
  });

  it('shows every form', () => {
    const v = rateViews(30, 300000, (n) => `₹${n}`);
    assert.equal(v.monthAmount, 7500);
    assert.equal(v.text, '2.5% a month · 30% a year · ₹2500 per lakh');
    assert.equal(monthlyInterestOn(200000, 30), 5000);
  });

  it('works out the rate from a fixed monthly payment', () => {
    const r = ratesFromPayment(300000, 7500, 48);
    assert.equal(r.totalInterest, 60000);
    assert.equal(Math.round(r.flatPct * 10) / 10, 5);
    assert.equal(Math.round(r.reducingPct * 10) / 10, 9.2);
    assert.equal(ratesFromPayment(300000, 5000, 48), null);
  });
});

const loan = (extra = {}) => ({
  id: 'l1',
  method: 'interest_only',
  principal: 300000,
  currentOutstanding: 300000,
  ratePct: 30,
  tenureMonths: 0,
  emiAmount: 7500,
  emiDayOfMonth: 5,
  disburseDate: new Date(2026, 5, 5).toISOString(),
  direction: 'owed_by_me',
  events: [{ id: 'd', kind: 'disburse', date: new Date(2026, 5, 5).toISOString(), principal: 300000, amount: 300000, initialRatePct: 30, initialEmi: 7500, initialTenureMonths: 0 }],
  ...extra,
});
const emi = (id, m, amount = 7500) => ({ id, kind: 'emi', date: new Date(2026, m, 5).toISOString(), amount });

describe('interest-only loans', () => {
  it('the monthly payment is the interest, whatever the tenure', () => {
    assert.equal(computeEmiAmount(loan()), 7500);
    assert.equal(computeEmiAmount(loan({ principal: 250000, ratePct: 24 })), 5000);
  });

  it('paying the interest leaves the amount owed unchanged', () => {
    const l = loan();
    const r = rebuildLoanLedger(l, [...l.events, emi('e1', 6), emi('e2', 7)]);
    assert.equal(r.currentOutstanding, 300000);
    assert.equal(r.emiAmount, 7500);
    const paid = r.events.filter((e) => e.kind === 'emi');
    assert.deepEqual(paid.map((e) => [e.principal, e.interest]), [[0, 7500], [0, 7500]]);
  });

  it('paying back part lowers the interest from then on', () => {
    const l = loan();
    const prepay = { id: 'p', kind: 'prepay', date: new Date(2026, 7, 10).toISOString(), amount: 100000, adjustmentMode: 'keep_emi' };
    const r = rebuildLoanLedger(l, [...l.events, emi('e1', 6), prepay, emi('e2', 8, 5000)]);
    assert.equal(r.currentOutstanding, 200000);
    assert.equal(r.emiAmount, 5000);
    const p = r.events.find((e) => e.id === 'p');
    assert.equal(p.oldEmi, 7500);
    assert.equal(p.newEmi, 5000);
    assert.deepEqual([r.events.at(-1).principal, r.events.at(-1).interest], [0, 5000]);
  });

  it('keeps the amount the lender set after a part payment', () => {
    const l = loan();
    const prepay = { id: 'p', kind: 'prepay', date: new Date(2026, 7, 10).toISOString(), amount: 100000, customEmi: 5200 };
    const r = rebuildLoanLedger(l, [...l.events, prepay]);
    assert.equal(r.emiAmount, 5200);
  });

  it('paying more than the interest pays some of it back', () => {
    const l = loan();
    const r = rebuildLoanLedger(l, [...l.events, emi('e1', 6, 17500)]);
    assert.equal(r.currentOutstanding, 290000);
    assert.equal(r.emiAmount, 7250);
  });

  it('a rate change moves the monthly interest', () => {
    const a = computeAdjustment({ outstanding: 300000, newRatePct: 24, method: 'interest_only', adjustmentMode: 'keep_emi', currentEmi: 7500, currentTenureRemaining: 0 });
    assert.equal(a.newEmi, 6000);
    assert.equal(a.unamortizable, undefined);
  });

  it('splits and limits a payment by date', () => {
    const l = loan();
    const s = splitPrincipalInterestAtDate(l, new Date(2026, 6, 5).toISOString(), 7500);
    assert.deepEqual([s.principal, s.interest], [0, 7500]);
    assert.equal(computeMaxPayableAtDate(l, new Date(2026, 6, 5).toISOString()), 307500);
  });

  it('has no payoff date unless one was set', () => {
    assert.equal(computePayoffProjection(loan()).remainingMonths, null);
    assert.equal(computePayoffProjection(loan()).projectedClosureDate, null);
    const by = new Date(2027, 2, 10);
    assert.equal(computePayoffProjection(loan({ repayByDate: by.toISOString() })).projectedClosureDate.getTime(), by.getTime());
  });
});

it('interest only: statement interest matches a gold loan that posts interest at month end', () => {
  // 3,45,000 at 8.95% from 26 Aug 2025. The bank posts 507 on 31 Aug and 2,514
  // on 30 Sep; each payment clears the posted interest, the rest is principal.
  const loan = {
    id: 'gold', method: 'interest_only', principal: 345_000, ratePct: 8.95, tenureMonths: 6,
    disburseDate: '2025-08-26', emiAmount: 0,
    events: [
      { id: 'd', kind: 'disburse', date: '2025-08-26', principal: 345_000 },
      { id: 'e1', kind: 'emi', date: '2025-09-09', amount: 5_000, statementInterest: 507 },
      { id: 'e2', kind: 'emi', date: '2025-10-06', amount: 10_000, statementInterest: 2_514 },
    ],
  };
  const { events, currentOutstanding } = rebuildLoanLedger(loan);
  const emis = events.filter((e) => e.kind === 'emi').map((e) => [e.interest, e.principal]);
  assert.deepEqual(emis, [[507, 4_493], [2_514, 7_486]]);
  assert.equal(currentOutstanding, 333_021);
});

it('interest only: closing counts interest from the last interest paid', () => {
  const base = {
    id: 'gold', method: 'interest_only', principal: 345_000, ratePct: 8.95, tenureMonths: 6,
    disburseDate: '2025-08-26', emiAmount: 0,
    events: [
      { id: 'd', kind: 'disburse', date: '2025-08-26', principal: 345_000 },
      { id: 'e1', kind: 'emi', date: '2025-09-09', amount: 5_000, statementInterest: 507 },
      { id: 'e2', kind: 'emi', date: '2025-10-06', amount: 10_000, statementInterest: 2_514 },
    ],
  };
  const loan = { ...base, ...rebuildLoanLedger(base) };
  // 31 days on 3,33,021 at 8.95% after the 6 Oct payment.
  const due = computeInterestOnlyDue(loan, new Date(2025, 10, 6));
  assert.equal(due.principal, 333_021);
  assert.equal(due.interest, 2_531.42);
  assert.equal(due.total, 335_552.42);
  assert.equal(due.interestFrom, '2025-10-06');

  // Paying that with the interest stated clears the loan.
  const closed = rebuildLoanLedger({
    ...base,
    events: [...base.events, { id: 'e3', kind: 'emi', date: '2025-11-06', amount: due.total, statementInterest: due.interest }],
  });
  assert.equal(closed.currentOutstanding, 0);
  const last = closed.events.find((e) => e.id === 'e3');
  assert.equal(last.interest, 2_531.42);
  assert.equal(last.principal, 333_021);

  // Before any interest is paid it counts from the date taken.
  const fresh = { ...base, ...rebuildLoanLedger({ ...base, events: [base.events[0]] }) };
  assert.equal(computeInterestOnlyDue(fresh, new Date(2025, 8, 25)).interestFrom, '2025-08-26');
});

it('interest only: renewing closes the old loan with interest paid and the rest settled', () => {
  // 3,45,000; 20,000 paid back; renewed with the interest so far paid.
  const base = {
    id: 'gold', method: 'interest_only', principal: 345_000, ratePct: 8.95, tenureMonths: 6,
    disburseDate: '2025-08-26', emiAmount: 0,
    events: [
      { id: 'd', kind: 'disburse', date: '2025-08-26', principal: 345_000 },
      { id: 'p', kind: 'prepay', date: '2025-10-06', amount: 20_000 },
    ],
  };
  const loan = { ...base, ...rebuildLoanLedger(base) };
  assert.equal(loan.currentOutstanding, 325_000);
  const due = computeInterestOnlyDue(loan, new Date(2026, 1, 26));
  const renewed = rebuildLoanLedger({
    ...base,
    events: [
      ...base.events,
      { id: 'r', kind: 'emi', date: '2026-02-26', amount: due.interest, statementInterest: due.interest },
      { id: 'c', kind: 'closure', date: '2026-02-26', writtenOff: 325_000, note: 'Renewed as a new loan' },
    ],
  });
  const paid = renewed.events.find((e) => e.id === 'r');
  assert.equal(paid.principal, 0);
  assert.equal(paid.interest, due.interest);
  assert.equal(renewed.currentOutstanding, 0);
});
