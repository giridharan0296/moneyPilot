import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { LOAN_KINDS, defaultRepayByDate } from '../lib/loans.js';

const gold = LOAN_KINDS.find((k) => k.id === 'gold');

describe('gold loan defaults', () => {
  it('starts as interest only with a 12-month term', () => {
    assert.equal(gold.defaultMethod, 'interest_only');
    assert.equal(gold.defaultTermMonths, 12);
  });

  it('pay back by is 12 months after the date taken', () => {
    const d = defaultRepayByDate(gold, new Date(2026, 2, 15));
    assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2027, 2, 15]);
  });

  it('uses the last day when the month is shorter', () => {
    const d = defaultRepayByDate({ defaultTermMonths: 1 }, new Date(2026, 0, 31));
    assert.deepEqual([d.getFullYear(), d.getMonth(), d.getDate()], [2026, 1, 28]);
  });

  it('other kinds have no default date', () => {
    const home = LOAN_KINDS.find((k) => k.id === 'home');
    assert.equal(defaultRepayByDate(home, new Date()), null);
    assert.equal(defaultRepayByDate(gold, 'not a date'), null);
  });
});
