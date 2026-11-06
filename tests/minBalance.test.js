import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { checkSpendAgainstMinimum, isBelowMinimum, normalizeMinBalance } from '../lib/minBalance.js';

describe('normalizeMinBalance', () => {
  it('accepts positive numbers and numeric text', () => {
    assert.equal(normalizeMinBalance(5000), 5000);
    assert.equal(normalizeMinBalance('2500.5'), 2500.5);
  });
  it('treats empty, zero, negative and junk as no rule', () => {
    for (const v of [null, undefined, '', 0, '0', -5, 'abc', NaN]) assert.equal(normalizeMinBalance(v), null);
  });
});

describe('isBelowMinimum', () => {
  it('is false without a rule or at/above the minimum', () => {
    assert.equal(isBelowMinimum(10, null), false);
    assert.equal(isBelowMinimum(5000, 5000), false);
    assert.equal(isBelowMinimum(7000, 5000), false);
  });
  it('is true below the minimum, including overdrawn', () => {
    assert.equal(isBelowMinimum(4999.99, 5000), true);
    assert.equal(isBelowMinimum(-100, 5000), true);
  });
});

describe('checkSpendAgainstMinimum', () => {
  it('flags a spend that crosses the minimum', () => {
    const r = checkSpendAgainstMinimum({ balance: 6000, minBalance: 5000, spend: 1500 });
    assert.deepEqual(r, { breach: true, after: 4500, min: 5000 });
  });
  it('does not flag a spend that stays above it', () => {
    assert.equal(checkSpendAgainstMinimum({ balance: 6000, minBalance: 5000, spend: 1000 }).breach, false);
  });
  it('ignores accounts with no rule and empty amounts', () => {
    assert.equal(checkSpendAgainstMinimum({ balance: 10, minBalance: null, spend: 5 }).breach, false);
    assert.equal(checkSpendAgainstMinimum({ balance: 6000, minBalance: 5000, spend: 0 }).breach, false);
  });
});
