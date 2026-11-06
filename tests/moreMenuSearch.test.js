import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { filterMenuItems } from '../lib/moreMenuSearch.js';

const SECTIONS = [
  { title: 'Analyze', items: [
    { route: 'Reports', name: 'Reports', desc: 'Categories, 12-month trend and savings rate.' },
    { route: 'CashFlow', name: 'Cash flow forecast', desc: 'Project your balance from recurring rules.' },
  ] },
  { title: 'Settings', items: [
    { route: 'SettingsAdvanced', name: 'Advanced', desc: 'Export, restore and reset.', keywords: 'backup drive google' },
    { route: 'SettingsReminders', name: 'Alarm setting', desc: 'Daily reminder.', keywords: 'notification' },
  ] },
];

describe('filterMenuItems', () => {
  it('returns nothing for an empty query', () => {
    assert.deepEqual(filterMenuItems(SECTIONS, ''), []);
    assert.deepEqual(filterMenuItems(SECTIONS, '   '), []);
  });

  it('matches names, descriptions and keywords, case-insensitively', () => {
    assert.deepEqual(filterMenuItems(SECTIONS, 'REPORTS').map((i) => i.route), ['Reports']);
    assert.deepEqual(filterMenuItems(SECTIONS, 'forecast').map((i) => i.route), ['CashFlow']);
    assert.deepEqual(filterMenuItems(SECTIONS, 'backup').map((i) => i.route), ['SettingsAdvanced']);
    assert.deepEqual(filterMenuItems(SECTIONS, 'notification').map((i) => i.route), ['SettingsReminders']);
  });

  it('needs every word to match', () => {
    assert.deepEqual(filterMenuItems(SECTIONS, 'cash recurring').map((i) => i.route), ['CashFlow']);
    assert.deepEqual(filterMenuItems(SECTIONS, 'cash backup'), []);
  });

  it('ranks name matches above description matches and reports the section', () => {
    const rows = [{ title: 'A', items: [
      { route: 'x', name: 'Other', desc: 'mentions reports here' },
      { route: 'y', name: 'Reports', desc: '' },
    ] }];
    const out = filterMenuItems(rows, 'reports');
    assert.deepEqual(out.map((i) => i.route), ['y', 'x']);
    assert.equal(out[0].section, 'A');
  });
});
