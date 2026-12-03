import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { checkUnitPrice, validateOpeningLotPrices } from '../lib/openingPositions.js';

describe('checkUnitPrice', () => {
  it('flags the NMDC case: ₹692 total for 70 units of a ₹68 share', () => {
    const r = checkUnitPrice({ perUnit: 692.03 / 70, quantity: 70, marketPrice: 67.96 });
    assert.equal(r.kind, 'far_below');
  });

  it('passes a price near the market', () => {
    assert.equal(checkUnitPrice({ perUnit: 66, quantity: 70, marketPrice: 67.96 }), null);
  });

  it('spots a total typed as the price per unit', () => {
    const r = checkUnitPrice({ perUnit: 4757, quantity: 70, marketPrice: 67.96 });
    assert.deepEqual(r, { kind: 'looks_total', suggestedPerUnit: 67.96 });
  });

  it('says nothing without a market price', () => {
    assert.equal(checkUnitPrice({ perUnit: 9.89, quantity: 70, marketPrice: null }), null);
  });
});

describe('validateOpeningLotPrices', () => {
  it('no longer blocks a real ₹3,000 share when there is no market price', () => {
    assert.equal(validateOpeningLotPrices([{ quantity: 10, avgCost: 3000 }]).ok, true);
  });

  it('accepts a real ₹3,000 share near its market price', () => {
    assert.equal(validateOpeningLotPrices([{ quantity: 10, avgCost: 3000 }], 3200).ok, true);
  });

  it('blocks a total typed as the price when the market confirms it', () => {
    const r = validateOpeningLotPrices([{ quantity: 15, avgCost: 4208 }], 280);
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'total_not_per_unit');
    assert.equal(r.suggestedPerUnit, 280.53);
  });
});
