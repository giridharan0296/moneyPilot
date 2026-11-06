import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { formatAccountNumberInput, maskAccountNumber, normalizeAccountNumber } from '../lib/accountNumber.js';

describe('normalizeAccountNumber', () => {
  it('keeps letters and digits only, upper-cased', () => {
    assert.equal(normalizeAccountNumber(' 1234-5678 9012 '), '123456789012');
    assert.equal(normalizeAccountNumber('gb82 west 1234'), 'GB82WEST1234');
  });
  it('treats empty and symbol-only input as no number', () => {
    for (const v of [null, undefined, '', '   ', '--- ']) assert.equal(normalizeAccountNumber(v), null);
  });
  it('caps the length', () => {
    assert.equal(normalizeAccountNumber('1'.repeat(60)).length, 34);
  });
});

describe('maskAccountNumber', () => {
  it('shows only the last four characters', () => {
    assert.equal(maskAccountNumber('123456789012'), '•••• 9012');
    assert.equal(maskAccountNumber('1234 5678'), '•••• 5678');
  });
  it('fully masks very short numbers and returns empty for none', () => {
    assert.equal(maskAccountNumber('1234'), '••••');
    assert.equal(maskAccountNumber(''), '');
    assert.equal(maskAccountNumber(null), '');
  });
});

describe('formatAccountNumberInput', () => {
  it('groups in fours', () => {
    assert.equal(formatAccountNumberInput('123456789012'), '1234 5678 9012');
    assert.equal(formatAccountNumberInput('12345'), '1234 5');
    assert.equal(formatAccountNumberInput(''), '');
  });
});
