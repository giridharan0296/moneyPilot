import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { friendlyMarketError, isNetworkError } from '../lib/marketError.js';

describe('friendlyMarketError', () => {
  it('turns network failures into an offline hint', () => {
    assert.ok(isNetworkError(new Error('Network request failed')));
    assert.ok(isNetworkError(new TypeError('Failed to fetch')));
    assert.match(friendlyMarketError(new Error('Network request failed')), /No connection/);
  });

  it('keeps a specific error message', () => {
    assert.equal(friendlyMarketError(new Error('Symbol not found')), 'Symbol not found');
  });

  it('falls back when there is no message', () => {
    assert.equal(friendlyMarketError({}, 'Lookup failed.'), 'Lookup failed.');
    assert.equal(friendlyMarketError(undefined), 'Could not load market data.');
  });
});
