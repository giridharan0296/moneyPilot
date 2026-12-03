import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  buildGoalDeposit,
  goalDepositSources,
  goalDepositTargets,
  parseDepositAmount,
} from '../lib/goalDeposits.js';
import { goalIconName } from '../lib/goals.js';

const accounts = [
  { id: 'savings', label: 'Savings', currency: 'INR' },
  { id: 'salary', label: 'Salary' },
  { id: 'usd', label: 'USD', currency: 'USD' },
];
const assets = [
  { id: 'a1', linkedAccountId: 'savings' },
  { id: 'a2', linkedAccountId: 'gone' },
  { id: 'a3' },
];
const goal = { id: 'g', name: 'Trip', kind: 'save', linkedAssetIds: ['a1', 'a2', 'a3'] };

test('only linked assets backed by a real account can receive money', () => {
  assert.deepEqual(goalDepositTargets(goal, assets, accounts).map((a) => a.id), ['savings']);
});

test('spending caps, archived goals and manual assets offer nowhere to add', () => {
  assert.deepEqual(goalDepositTargets({ ...goal, kind: 'spend_cap' }, assets, accounts), []);
  assert.deepEqual(goalDepositTargets({ ...goal, active: false }, assets, accounts), []);
  assert.deepEqual(goalDepositTargets({ ...goal, linkedAssetIds: ['a3'] }, assets, accounts), []);
});

test('two assets on the same account give one target', () => {
  const twin = [{ id: 'a1', linkedAccountId: 'savings' }, { id: 'a9', linkedAccountId: 'savings' }];
  assert.equal(goalDepositTargets({ ...goal, linkedAssetIds: ['a1', 'a9'] }, twin, accounts).length, 1);
});

test('sources exclude the target and other currencies', () => {
  assert.deepEqual(goalDepositSources(accounts[0], accounts, 'INR').map((a) => a.id), ['salary']);
  assert.deepEqual(goalDepositSources(accounts[2], accounts, 'INR'), []);
  assert.deepEqual(goalDepositSources(null, accounts, 'INR'), []);
});

test('reads typed amounts and refuses anything not above zero', () => {
  assert.equal(parseDepositAmount('12,500.50'), 12500.5);
  assert.equal(parseDepositAmount('0'), null);
  assert.equal(parseDepositAmount('-5'), null);
  assert.equal(parseDepositAmount('abc'), null);
  assert.equal(parseDepositAmount(''), null);
});

test('a deposit is a plain transfer between the two accounts', () => {
  const now = new Date(2026, 10, 10, 9);
  assert.deepEqual(
    buildGoalDeposit({ goal, amount: 500, fromAccountId: 'salary', toAccountId: 'savings', now }),
    {
      kind: 'internal_transfer',
      amount: 500,
      accountId: 'salary',
      targetAccountId: 'savings',
      note: 'Added to Trip',
      createdAt: now.toISOString(),
    },
  );
});

test('goal icons: saved icon first, then the matching emoji, otherwise none', () => {
  assert.equal(goalIconName({ icon: 'plane', emoji: '🏠' }), 'plane');
  assert.equal(goalIconName({ emoji: '🏠' }), 'home');
  assert.equal(goalIconName({ emoji: '🍰' }), null);
});

test('accounts linked directly to a goal are deposit targets', () => {
  const goal = { kind: 'save', linkedAssetIds: [], linkedAccountIds: ['savings'] };
  const accounts = [{ id: 'savings' }, { id: 'salary' }];
  // No mirror asset at all (e.g. overdrawn) — still a valid target.
  assert.deepEqual(goalDepositTargets(goal, [], accounts).map((a) => a.id), ['savings']);
});
