import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatMoney, formatMoneyDisplay } from '../lib/currency.js';
import { formatMoney as formatLoanMoney } from '../lib/loans.js';
import { areAmountsHidden, setAmountsHiddenState, subscribeAmountsHidden } from '../lib/privacyState.js';

afterEach(() => setAmountsHiddenState(false));

describe('hide amounts', () => {
  it('shows real numbers by default', () => {
    assert.match(formatMoney(1234.5, 'INR'), /1,234\.50/);
    assert.match(formatMoneyDisplay(-1234, 'INR'), /1,234/);
  });

  it('masks every digit and the sign when hidden', () => {
    setAmountsHiddenState(true);
    for (const text of [
      formatMoney(1234.5, 'INR'),
      formatMoney(1234.5, 'USD', { compact: true }),
      formatMoneyDisplay(-98765, 'INR'),
      formatMoneyDisplay(5, 'INR', { withSign: true }),
      formatLoanMoney(250000, 'INR'),
    ]) {
      assert.match(text, /••••/);
      assert.doesNotMatch(text, /[0-9]/);
      assert.doesNotMatch(text, /[-−+]/);
    }
  });

  it('keeps the currency symbol so a masked value still reads as money', () => {
    setAmountsHiddenState(true);
    assert.match(formatMoney(10, 'INR'), /^₹/);
    assert.match(formatMoney(10, 'USD'), /^\$/);
  });

  it('comes back to normal and notifies listeners once per change', () => {
    const seen = [];
    const off = subscribeAmountsHidden((v) => seen.push(v));
    setAmountsHiddenState(true);
    setAmountsHiddenState(true);
    setAmountsHiddenState(false);
    off();
    assert.deepEqual(seen, [true, false]);
    assert.equal(areAmountsHidden(), false);
    assert.match(formatMoney(1000, 'INR'), /1,000/);
  });
});
