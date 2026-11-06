import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { ACCOUNT_GROUP_PRESETS, DEFAULT_ACCOUNTS, DEFAULT_ACCOUNT_GROUPS } from '../constants.js';
import { missingGroupPresets } from '../lib/accountGroups.js';
import { buildDemoData } from '../lib/demoData.js';

describe('built-in account groups', () => {
  it('starts with Cash only, and that group has its Cash account', () => {
    assert.deepEqual(DEFAULT_ACCOUNT_GROUPS.map((g) => g.id), ['grp_cash']);
    assert.ok(DEFAULT_ACCOUNTS.every((a) => DEFAULT_ACCOUNT_GROUPS.some((g) => g.id === a.groupId)));
    assert.ok(DEFAULT_ACCOUNT_GROUPS.every((g) => DEFAULT_ACCOUNTS.some((a) => a.groupId === g.id)));
  });

  it('offers the usual account types as suggestions', () => {
    const labels = missingGroupPresets(DEFAULT_ACCOUNT_GROUPS).map((g) => g.label);
    for (const wanted of ['Savings Account', 'Salary Account', 'Investment Account', 'Credit Cards', 'Digital Accounts']) {
      assert.ok(labels.includes(wanted), wanted);
    }
  });

  it('has unique ids and names, and no "Bank Accounts"', () => {
    const ids = ACCOUNT_GROUP_PRESETS.map((g) => g.id);
    const names = ACCOUNT_GROUP_PRESETS.map((g) => g.label.toLowerCase());
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(names).size, names.length);
    assert.ok(!names.includes('bank accounts'));
  });
});

describe('missingGroupPresets', () => {
  it('suggests nothing once every group exists', () => {
    assert.deepEqual(missingGroupPresets(ACCOUNT_GROUP_PRESETS), []);
  });

  it('stops suggesting a group once it is added', () => {
    const groups = [...DEFAULT_ACCOUNT_GROUPS, ACCOUNT_GROUP_PRESETS.find((g) => g.id === 'grp_savings')];
    assert.ok(!missingGroupPresets(groups).some((p) => p.id === 'grp_savings'));
  });

  it('does not repeat a group the user named themselves', () => {
    const mine = [{ id: 'grp_abc123', label: ' savings account ' }];
    assert.ok(!missingGroupPresets(mine).some((p) => p.id === 'grp_savings'));
  });
});

describe('demo data accounts', () => {
  const demo = buildDemoData();
  const groups = demo.accountGroups;
  const accounts = demo.accounts;

  it('uses the built-in group ids and names', () => {
    for (const g of groups) {
      const preset = ACCOUNT_GROUP_PRESETS.find((p) => p.id === g.id);
      assert.ok(preset, `${g.id} is not a built-in group`);
      assert.equal(g.label, preset.label);
    }
  });

  it('never has an empty group or an account without a group', () => {
    for (const g of groups) assert.ok(accounts.some((a) => a.groupId === g.id), `${g.label} is empty`);
    for (const a of accounts) assert.ok(groups.some((g) => g.id === a.groupId), `${a.label} has no group`);
  });

  it('has a Cash group', () => {
    assert.ok(groups.some((g) => g.id === 'grp_cash'));
  });
});
