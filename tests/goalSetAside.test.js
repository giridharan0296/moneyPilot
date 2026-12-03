import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  computeGoalProgress,
  freeInAccount,
  goalAddedTotal,
  goalCountMode,
  goalEntryError,
  goalMonthlyAdded,
  goalSetAsideByAccount,
  goalShortAccounts,
  isAccountClaimedByGoal,
  setAsideByAccount,
} from '../lib/goals.js';

const NOW = new Date(2026, 10, 20, 10);
const at = (y, m, d) => new Date(y, m - 1, d, 12).toISOString();
const add = (amount, accountId, date = at(2026, 11, 1)) => ({ id: `a${amount}${accountId}`, type: 'add', amount, accountId, date });
const take = (amount, accountId, date = at(2026, 11, 5)) => ({ id: `t${amount}${accountId}`, type: 'take', amount, accountId, date });

// The case that started this: ₹10,000 salary account, ₹2,000 goal.
const salaryMirror = { id: 'm1', linkedAccountId: 'salary', value: 10000 };

describe('count modes', () => {
  it('a new goal with no links counts money added, not the account balance', () => {
    const phone = { kind: 'save', countMode: 'added', targetAmount: 2000, entries: [] };
    const p = computeGoalProgress(phone, { assets: [salaryMirror] }, NOW);
    assert.equal(p.current, 0);
    assert.equal(p.status, 'not_started');
  });

  it('progress is money added minus money taken out', () => {
    const phone = { kind: 'save', countMode: 'added', targetAmount: 2000, entries: [add(1500, 'salary'), take(300, 'salary')] };
    assert.equal(goalAddedTotal(phone), 1200);
    assert.equal(computeGoalProgress(phone, { assets: [salaryMirror] }, NOW).current, 1200);
  });

  it('old goals with links keep counting the whole balance', () => {
    const old = { kind: 'save', targetAmount: 2000, linkedAccountIds: ['salary'] };
    assert.equal(goalCountMode(old), 'linked');
    assert.equal(computeGoalProgress(old, { assets: [salaryMirror] }, NOW).current, 10000);
  });

  it('linked + "also add money" counts both', () => {
    const retire = {
      kind: 'save', countMode: 'linked', allowExtra: true, targetAmount: 5000000,
      linkedAssetIds: ['epf'], entries: [add(20000, 'hdfc')],
    };
    const p = computeGoalProgress(retire, { assets: [{ id: 'epf', value: 420000 }] }, NOW);
    assert.equal(p.current, 440000);
  });

  it('linked without "also add money" ignores entries', () => {
    const retire = { kind: 'save', countMode: 'linked', allowExtra: false, targetAmount: 100, linkedAssetIds: ['epf'], entries: [add(50, 'hdfc')] };
    assert.equal(computeGoalProgress(retire, { assets: [{ id: 'epf', value: 10 }] }, NOW).current, 10);
  });
});

describe('set aside per account', () => {
  const phone = { kind: 'save', countMode: 'added', entries: [add(1500, 'salary'), add(500, 'icici')] };
  const trip = { kind: 'save', countMode: 'added', entries: [add(2000, 'salary'), add(1000, 'hdfc'), take(1000, 'hdfc')] };
  const goals = [phone, trip];
  const balances = new Map([['salary', 10000], ['hdfc', 42000], ['icici', 300]]);

  it('adds up across goals and drops fully taken-out accounts', () => {
    const map = setAsideByAccount(goals);
    assert.equal(map.get('salary'), 3500);
    assert.equal(map.has('hdfc'), false);
    assert.deepEqual([...goalSetAsideByAccount(trip)], [['salary', 2000]]);
  });

  it('free money is the balance minus what goals hold', () => {
    assert.equal(freeInAccount('salary', balances, setAsideByAccount(goals)), 6500);
  });

  it('flags an account that holds less than is set aside in it', () => {
    const short = goalShortAccounts(phone, balances, setAsideByAccount(goals));
    assert.deepEqual(short, [{ accountId: 'icici', setAside: 500, balance: 300, short: 200 }]);
  });
});

describe('goalEntryError', () => {
  const goal = { entries: [add(1500, 'salary')] };
  it('blocks adding more than the account has free', () => {
    assert.match(goalEntryError({ type: 'add', amount: 7000, accountId: 'salary', goal, free: 6500 }), /more than this account has free/);
    assert.equal(goalEntryError({ type: 'add', amount: 6500, accountId: 'salary', goal, free: 6500 }), null);
  });
  it('blocks taking out more than the goal holds there', () => {
    assert.match(goalEntryError({ type: 'take', amount: 2000, accountId: 'salary', goal }), /more than this goal holds/);
    assert.equal(goalEntryError({ type: 'take', amount: 1500, accountId: 'salary', goal }), null);
  });
  it('needs an amount and an account', () => {
    assert.match(goalEntryError({ type: 'add', amount: 0, accountId: 'salary', goal, free: 10 }), /above zero/);
    assert.match(goalEntryError({ type: 'add', amount: 5, accountId: null, goal, free: 10 }), /Choose/);
  });
});

describe('links stay exclusive', () => {
  it('an "added" goal never claims an account, a linked one does', () => {
    const added = { id: 'g1', kind: 'save', countMode: 'added', linkedAccountIds: ['salary'] };
    const linked = { id: 'g2', kind: 'save', countMode: 'linked', linkedAccountIds: ['epf'] };
    assert.equal(isAccountClaimedByGoal('salary', [], [added]), false);
    assert.equal(isAccountClaimedByGoal('epf', [], [linked]), true);
  });
});

describe('goalMonthlyAdded', () => {
  it('nets adds and take-outs per month, oldest first', () => {
    const goal = { entries: [add(1000, 's', at(2026, 9, 15)), add(2500, 's', at(2026, 11, 24)), take(500, 's', at(2026, 11, 10))] };
    const months = goalMonthlyAdded(goal, 3, NOW);
    assert.deepEqual(months.map((m) => m.net), [1000, 0, 2000]);
  });
});
