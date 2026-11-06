import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  clampMonthStartDay,
  clampWeekStartDay,
  formatPeriodRange,
  monthProgress,
  monthPeriod,
  monthPeriodContaining,
  previousMonthPeriod,
  weekStartOf,
} from '../lib/periodCalc.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

describe('weekStartOf', () => {
  // 2026-03-11 is a Wednesday.
  const wed = new Date(2026, 2, 11, 15, 30);
  it('starts on Monday by default', () => {
    assert.equal(ymd(weekStartOf(wed)), '2026-03-09');
  });
  it('can start on Sunday or Saturday', () => {
    assert.equal(ymd(weekStartOf(wed, 0)), '2026-03-08');
    assert.equal(ymd(weekStartOf(wed, 6)), '2026-03-07');
  });
  it('a date that is itself the start day stays put, at midnight', () => {
    const mon = weekStartOf(new Date(2026, 2, 9, 23, 59), 1);
    assert.equal(ymd(mon), '2026-03-09');
    assert.equal(mon.getHours(), 0);
  });
  it('Sunday belongs to the week that started the previous Monday', () => {
    assert.equal(ymd(weekStartOf(new Date(2026, 2, 15), 1)), '2026-03-09');
  });
});

describe('monthPeriod / monthPeriodContaining', () => {
  it('is the calendar month when the start day is 1', () => {
    const p = monthPeriodContaining(new Date(2026, 1, 14), 1);
    assert.equal(ymd(p.start), '2026-02-01');
    assert.equal(ymd(p.end), '2026-03-01');
  });
  it('runs from the start day to the same day next month', () => {
    const p = monthPeriod(2026, 0, 25);
    assert.equal(ymd(p.start), '2026-01-25');
    assert.equal(ymd(p.end), '2026-02-25');
  });
  it('puts dates before the start day in the previous period', () => {
    const early = monthPeriodContaining(new Date(2026, 1, 10), 25);
    assert.equal(ymd(early.start), '2026-01-25');
    assert.equal(early.month, 0);
    const late = monthPeriodContaining(new Date(2026, 1, 25), 25);
    assert.equal(ymd(late.start), '2026-02-25');
    assert.equal(late.month, 1);
  });
  it('crosses the year end', () => {
    const p = monthPeriodContaining(new Date(2026, 0, 3), 15);
    assert.equal(ymd(p.start), '2025-12-15');
    assert.equal(ymd(p.end), '2026-01-15');
    assert.equal(p.year, 2025);
    assert.equal(p.month, 11);
  });
  it('previous period ends where this one starts', () => {
    const now = new Date(2026, 2, 30);
    const cur = monthPeriodContaining(now, 25);
    const prev = previousMonthPeriod(now, 25);
    assert.equal(ymd(prev.end), ymd(cur.start));
    assert.equal(ymd(prev.start), '2026-02-25');
  });
  it('every day belongs to exactly one period', () => {
    for (let i = 0; i < 400; i += 1) {
      const d = new Date(2025, 0, 1 + i);
      const p = monthPeriodContaining(d, 28);
      assert.ok(d >= p.start && d < p.end, ymd(d));
    }
  });
});

describe('clamping and labels', () => {
  it('keeps values in range and falls back for junk', () => {
    assert.equal(clampMonthStartDay(31), 28);
    assert.equal(clampMonthStartDay(0), 1);
    assert.equal(clampMonthStartDay('abc'), 1);
    assert.equal(clampWeekStartDay(7), 1);
    assert.equal(clampWeekStartDay(0), 0);
  });
  it('labels a period with an inclusive end date', () => {
    const p = monthPeriod(2026, 0, 25);
    assert.match(formatPeriodRange(p.start, p.end, 'en-GB'), /25 Jan – 24 Feb/);
  });
});

describe('monthProgress', () => {
  it('matches the calendar month by default', () => {
    const p = monthProgress(new Date(2026, 1, 10, 9), 1);
    assert.equal(p.daysInPeriod, 28);
    assert.equal(p.elapsedDays, 10);
    assert.equal(p.daysLeft, 18);
    assert.equal(p.prevDays, 31);
  });
  it('counts days from a custom start day', () => {
    const p = monthProgress(new Date(2026, 1, 3), 25);
    assert.equal(ymd(p.cur.start), '2026-01-25');
    assert.equal(p.elapsedDays, 10);
    assert.equal(p.daysInPeriod, 31);
    assert.equal(p.daysLeft, 21);
    assert.equal(p.prevDays, 31);
  });
  it('day one of a period is day 1 with the rest left', () => {
    const p = monthProgress(new Date(2026, 2, 25), 25);
    assert.equal(p.elapsedDays, 1);
    assert.equal(p.daysLeft, p.daysInPeriod - 1);
  });
});
