import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dailyReminderDates, dailyReminderId, hasRecordedOn } from '../lib/reminderTime.js';

const NOW = new Date(2026, 10, 28, 18, 0); // 6 pm

describe('dailyReminderDates', () => {
  it('starts today when the time is still ahead and nothing is recorded', () => {
    const dates = dailyReminderDates({ hour: 21, minute: 0, now: NOW, days: 3 });
    assert.deepEqual(dates.map(dailyReminderId), [
      'daily-reminder-2026-11-28', 'daily-reminder-2026-11-29', 'daily-reminder-2026-11-30',
    ]);
    assert.equal(dates[0].getHours(), 21);
  });

  it('skips today once something is recorded', () => {
    const dates = dailyReminderDates({ hour: 21, minute: 0, now: NOW, recordedToday: true, days: 3 });
    assert.equal(dailyReminderId(dates[0]), 'daily-reminder-2026-11-29');
    assert.equal(dates.length, 2);
  });

  it('skips today when the time has passed', () => {
    const dates = dailyReminderDates({ hour: 9, minute: 0, now: NOW, days: 2 });
    assert.equal(dailyReminderId(dates[0]), 'daily-reminder-2026-11-29');
  });

  it('crosses month ends', () => {
    const dates = dailyReminderDates({ hour: 21, minute: 0, now: NOW, days: 5 });
    assert.equal(dailyReminderId(dates[4]), 'daily-reminder-2026-12-02');
  });
});

describe('hasRecordedOn', () => {
  const at = (d, h = 10) => new Date(2026, 10, d, h).toISOString();
  it('is true for an entry dated today', () => {
    assert.equal(hasRecordedOn([[{ createdAt: at(27) }], [{ createdAt: at(28) }]], NOW), true);
  });
  it('ignores entries made by repeating rules', () => {
    assert.equal(hasRecordedOn([[{ createdAt: at(28), recurringRuleId: 'r1' }]], NOW), false);
  });
  it('is false with nothing today', () => {
    assert.equal(hasRecordedOn([[{ createdAt: at(27) }], []], NOW), false);
  });
});
