import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { DEFAULT_PINS, MAX_PINS, resolvePins, sanitizePins, togglePin } from '../lib/morePinsCore.js';

describe('sanitizePins', () => {
  it('keeps strings in order, drops repeats and junk, caps the length', () => {
    assert.deepEqual(sanitizePins(['a', 'b', 'a', 3, '', null, 'c', 'd', 'e']), ['a', 'b', 'c', 'd']);
    assert.equal(sanitizePins(['a', 'b', 'c', 'd', 'e', 'f']).length, MAX_PINS);
  });
  it('returns null for something that is not a list', () => {
    assert.equal(sanitizePins('Reports'), null);
    assert.equal(sanitizePins(undefined), null);
  });
});

describe('togglePin', () => {
  it('pins at the end and unpins again', () => {
    const pinned = togglePin(['a'], 'b');
    assert.deepEqual(pinned, { ok: true, pinned: true, pins: ['a', 'b'] });
    assert.deepEqual(togglePin(pinned.pins, 'a').pins, ['b']);
  });
  it('refuses to pin into a full row instead of replacing something', () => {
    const full = ['a', 'b', 'c', 'd'];
    const r = togglePin(full, 'e');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'full');
    assert.deepEqual(r.pins, full);
    assert.equal(togglePin(full, 'a').ok, true); // unpinning a full row is fine
  });
});

describe('resolvePins', () => {
  const items = [{ route: 'a', name: 'A' }, { route: 'b', name: 'B' }];
  it('returns items in pin order and skips features that no longer exist', () => {
    assert.deepEqual(resolvePins(['b', 'gone', 'a'], items).map((i) => i.route), ['b', 'a']);
  });
  it('the default set is within the limit', () => {
    assert.ok(DEFAULT_PINS.length <= MAX_PINS);
  });
});
