import assert from 'node:assert/strict';
import { test } from 'node:test';

import { BROKERS, IMPORT_FORMATS, RETIRED_DEFAULT_BROKER_IDS } from '../constants.js';

test('a fresh install starts with Zerodha and Groww only', () => {
  assert.deepEqual(BROKERS.map((b) => b.id), ['zerodha', 'groww']);
});

test('every broker file format can still be imported', () => {
  for (const id of ['zerodha', 'groww', 'upstox', 'icici', 'mf', 'generic']) {
    assert.ok(IMPORT_FORMATS.some((format) => format.id === id), id);
  }
});

test('the old defaults are retired, but not the defaults or the generic format', () => {
  assert.ok(RETIRED_DEFAULT_BROKER_IDS.includes('upstox'));
  assert.ok(!RETIRED_DEFAULT_BROKER_IDS.includes('zerodha'));
  assert.ok(!RETIRED_DEFAULT_BROKER_IDS.includes('groww'));
  assert.ok(!RETIRED_DEFAULT_BROKER_IDS.includes('generic'));
});
