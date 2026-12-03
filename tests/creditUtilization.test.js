import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  computeUtilization,
  normalizeCreditLimit,
  summarizeUtilization,
  utilizationLevel,
} from '../lib/creditUtilization.js';

describe('normalizeCreditLimit', () => {
  it('accepts positive numbers and numeric text', () => {
    assert.equal(normalizeCreditLimit(200000), 200000);
    assert.equal(normalizeCreditLimit('150000.5'), 150000.5);
  });
  it('treats empty, zero, negative and junk as no limit', () => {
    for (const v of [null, undefined, '', 0, '0', -5, 'abc', NaN]) assert.equal(normalizeCreditLimit(v), null);
  });
});

describe('computeUtilization', () => {
  it('reads the amount owed from a negative balance', () => {
    const u = computeUtilization(-60000, 200000);
    assert.equal(u.owed, 60000);
    assert.equal(u.pct, 30);
    assert.equal(u.level, 'watch');
  });
  it('owes nothing when the balance is zero or positive', () => {
    assert.equal(computeUtilization(0, 100000).pct, 0);
    assert.equal(computeUtilization(2500, 100000).owed, 0);
  });
  it('is null without a limit', () => {
    assert.equal(computeUtilization(-500, null), null);
    assert.equal(computeUtilization(-500, 0), null);
  });
  it('does not cap a card over its limit', () => {
    assert.equal(computeUtilization(-150000, 100000).pct, 150);
  });
});

describe('utilizationLevel', () => {
  it('bands at 30 and 50', () => {
    assert.equal(utilizationLevel(29.9), 'low');
    assert.equal(utilizationLevel(30), 'watch');
    assert.equal(utilizationLevel(50), 'watch');
    assert.equal(utilizationLevel(50.1), 'high');
  });
});

describe('summarizeUtilization', () => {
  const accounts = [
    { id: 'a', groupId: 'grp_credit', creditLimit: 100000, currency: 'INR' },
    { id: 'b', groupId: 'grp_credit', creditLimit: 100000, currency: 'INR' },
    { id: 'c', groupId: 'grp_credit', currency: 'INR' }, // no limit: ignored
    { id: 'd', groupId: 'grp_savings', creditLimit: 5000, currency: 'INR' }, // not a card
  ];
  it('sums owed and limits across cards with a limit', () => {
    const balances = new Map([['a', -20000], ['b', -40000], ['c', -9999], ['d', -1]]);
    const s = summarizeUtilization({ accounts, balances, baseCurrency: 'INR' });
    assert.equal(s.owed, 60000);
    assert.equal(s.limit, 200000);
    assert.equal(s.pct, 30);
    assert.equal(s.cards.length, 2);
  });
  it('is null when no card has a limit', () => {
    assert.equal(summarizeUtilization({ accounts: [accounts[2]], balances: new Map(), baseCurrency: 'INR' }), null);
  });
});
