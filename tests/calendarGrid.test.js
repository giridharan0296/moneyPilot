import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  isDayAllowed, monthGrid, moveToYear, quickDays, weekdayLabels, yearRange,
} from '../lib/calendarGrid.js';

test('the first of the month lands under its weekday', () => {
  // 1 Nov 2026 is a Sunday.
  const mondayFirst = monthGrid(2026, 10, 1);
  assert.equal(mondayFirst.slice(0, 6).every((cell) => cell === null), true);
  assert.equal(mondayFirst[6].getDate(), 1);
  assert.equal(mondayFirst[35].getDate(), 30);
  const sundayFirst = monthGrid(2026, 10, 0);
  assert.equal(sundayFirst[0].getDate(), 1);
});

test('every month fills six weeks, so the calendar keeps one height', () => {
  // Oct 2026 needs six rows (Monday first), Nov 2026 five, Feb 2026 four.
  for (const [year, month] of [[2026, 9], [2026, 10], [2026, 1]]) {
    assert.equal(monthGrid(year, month, 1).length, 42);
    assert.equal(monthGrid(year, month, 0).length, 42);
  }
});

test('the year list follows the limits, or spans widely around now', () => {
  const now = new Date(2026, 10, 10);
  assert.deepEqual(yearRange(new Date(2024, 5, 1), now, now), [2024, 2025, 2026]);
  const open = yearRange(null, null, now);
  assert.equal(open[0], 1966);
  assert.equal(open[open.length - 1], 2046);
});

test('moving to another year keeps the day and stays inside the limits', () => {
  assert.equal(moveToYear(new Date(2026, 4, 15), 2023).toDateString(), new Date(2023, 4, 15).toDateString());
  // 29 Feb has no match in a common year.
  assert.equal(moveToYear(new Date(2024, 1, 29), 2025).toDateString(), new Date(2025, 1, 28).toDateString());
  const max = new Date(2026, 10, 10, 15);
  assert.equal(moveToYear(new Date(2025, 11, 25), 2026, null, max).toDateString(), new Date(2026, 10, 10).toDateString());
  const min = new Date(2024, 5, 1);
  assert.equal(moveToYear(new Date(2025, 0, 5), 2024, min, null).toDateString(), new Date(2024, 5, 1).toDateString());
});

test('weekday labels start from the chosen first day', () => {
  assert.equal(weekdayLabels(1).length, 7);
  assert.equal(weekdayLabels(1)[0], new Date(2026, 0, 5).toLocaleDateString(undefined, { weekday: 'short' }));
  assert.equal(weekdayLabels(0)[0], new Date(2026, 0, 4).toLocaleDateString(undefined, { weekday: 'short' }));
});

test('limits compare whole days, ignoring the time', () => {
  const max = new Date(2026, 10, 21, 9);
  assert.equal(isDayAllowed(new Date(2026, 10, 21, 23), null, max), true);
  assert.equal(isDayAllowed(new Date(2026, 10, 22), null, max), false);
  assert.equal(isDayAllowed(new Date(2026, 10, 20), new Date(2026, 10, 21), null), false);
});

test('shortcuts give today, yesterday and an earlier Friday', () => {
  const saturday = new Date(2026, 10, 21, 12);
  const [today, yesterday, friday] = quickDays(saturday, null, saturday);
  assert.equal(today.date.getDate(), 21);
  assert.equal(yesterday.date.getDate(), 20);
  // Yesterday was a Friday, so "last Friday" is the one before.
  assert.equal(friday.date.getDate(), 13);
});

test('on a Friday, last Friday is a week back', () => {
  const friday = new Date(2026, 10, 20, 12);
  assert.equal(quickDays(friday, null, friday)[2].date.getDate(), 13);
});

test('shortcuts outside the limits are dropped', () => {
  const now = new Date(2026, 10, 21, 12);
  assert.deepEqual(quickDays(now, now, null).map((item) => item.key), ['today']);
});
