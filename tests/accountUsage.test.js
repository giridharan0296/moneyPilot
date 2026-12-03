import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { accountUsage, accountUsageLines } from '../lib/accountUsage.js';

describe('accountUsage', () => {
  const data = {
    income: [{ accountId: 'sbi' }],
    expenses: [{ accountId: 'sbi' }, { accountId: 'hdfc' }],
    investments: [],
    transfers: [{ accountId: 'hdfc', targetAccountId: 'sbi' }],
    rules: [{ accountId: 'sbi' }],
    planned: [{ accountId: 'other' }],
    loans: [{ paymentAccountId: 'sbi' }],
    goals: [
      { name: 'Phone', kind: 'save', countMode: 'added', entries: [{ id: 'a', type: 'add', amount: 2000, accountId: 'sbi' }] },
      { name: 'Retirement', kind: 'save', countMode: 'linked', linkedAccountIds: ['sbi'] },
    ],
  };

  it('counts everything that points at the account', () => {
    const u = accountUsage('sbi', data);
    assert.equal(u.entries, 2);
    assert.equal(u.transfers, 1);
    assert.equal(u.rules, 1);
    assert.equal(u.planned, 0);
    assert.equal(u.loans, 1);
    assert.equal(u.setAside, 2000);
    assert.deepEqual(u.linkedGoals, ['Retirement']);
  });

  it('reads as a short list', () => {
    const lines = accountUsageLines(accountUsage('sbi', data), (n) => `₹${n}`);
    assert.deepEqual(lines, ['2 entries', '1 transfer', '1 repeating rule', '1 loan', '₹2000 set aside for goals', 'linked to Retirement']);
  });

  it('an unused account has nothing to warn about', () => {
    assert.deepEqual(accountUsageLines(accountUsage('new', data)), []);
  });
});
