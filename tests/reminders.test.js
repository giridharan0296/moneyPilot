import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULTS,
  formatReminderTime,
  normalizeReminderPrefs,
  shiftReminderTime,
} from '../lib/reminderTime.js';

describe('formatReminderTime', () => {
  it('uses a 12-hour clock', () => {
    assert.equal(formatReminderTime(21, 5), '9:05 PM');
    assert.equal(formatReminderTime(0, 0), '12:00 AM');
    assert.equal(formatReminderTime(12, 30), '12:30 PM');
    assert.equal(formatReminderTime(8, 0), '8:00 AM');
  });
});

describe('shiftReminderTime', () => {
  it('wraps around midnight in both directions', () => {
    assert.deepEqual(shiftReminderTime(23, 55, 10), { hour: 0, minute: 5 });
    assert.deepEqual(shiftReminderTime(0, 5, -10), { hour: 23, minute: 55 });
  });

  it('flips AM/PM with a 12-hour step', () => {
    assert.deepEqual(shiftReminderTime(9, 30, 720), { hour: 21, minute: 30 });
    assert.deepEqual(shiftReminderTime(21, 30, 720), { hour: 9, minute: 30 });
  });
});

describe('normalizeReminderPrefs', () => {
  it('falls back to safe defaults for missing or bad data', () => {
    assert.deepEqual(normalizeReminderPrefs(null), DEFAULTS);
    assert.deepEqual(
      normalizeReminderPrefs({ dailyEnabled: 'yes', hour: 99, minute: -5 }),
      { ...DEFAULTS, dailyEnabled: false, hour: 23, minute: 0 },
    );
  });

  it('keeps valid values', () => {
    assert.deepEqual(
      normalizeReminderPrefs({ dailyEnabled: true, hour: 7, minute: 45 }),
      { ...DEFAULTS, dailyEnabled: true, hour: 7, minute: 45 },
    );
  });
});

describe('due-date reminder settings', () => {
  it('start off, with sensible lead times', () => {
    const d = normalizeReminderPrefs({});
    assert.equal(d.billsEnabled, false);
    assert.equal(d.billsDaysBefore, 1);
    assert.equal(d.renewalDaysBefore, 7);
    assert.equal(d.budgetAlertsEnabled, false);
  });
  it('clamp the lead times', () => {
    const p = normalizeReminderPrefs({ billsDaysBefore: 99, renewalDaysBefore: -3, billsEnabled: true });
    assert.equal(p.billsDaysBefore, 14);
    assert.equal(p.renewalDaysBefore, 0);
    assert.equal(p.billsEnabled, true);
  });
});
