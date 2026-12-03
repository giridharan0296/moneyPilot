// Names typed for new categories and sub-categories.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { findSameName, tidyName } from '../lib/categoryNames.js';

describe('tidyName', () => {
  it('capitalises the first letter and keeps the rest', () => {
    assert.equal(tidyName('dog food'), 'Dog food');
    assert.equal(tidyName('  atm  cash '), 'Atm cash');
    assert.equal(tidyName('ATM cash'), 'ATM cash');
    assert.equal(tidyName('éclair'), 'Éclair');
    assert.equal(tidyName('1st EMI'), '1st EMI');
  });
  it('blank names stay blank', () => {
    assert.equal(tidyName('   '), '');
    assert.equal(tidyName(null), '');
  });
});

describe('findSameName', () => {
  const list = [{ id: 'a', label: 'Dog food' }, { id: 'b', label: 'Vet' }];
  it('matches ignoring case and spaces', () => {
    assert.equal(findSameName(list, ' dog  FOOD ')?.id, 'a');
  });
  it('skips the item being edited', () => {
    assert.equal(findSameName(list, 'Dog food', 'a'), null);
  });
  it('no match or empty input', () => {
    assert.equal(findSameName(list, 'Toys'), null);
    assert.equal(findSameName(list, ''), null);
    assert.equal(findSameName(undefined, 'Vet'), null);
  });
});
