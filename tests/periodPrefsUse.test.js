// The week start day and month start date change what "this month" and "this
// week" mean everywhere those words appear.
import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { computeProgress, currentPeriodLabel, currentPeriodRange, daysLeftInPeriod } from '../lib/budget.js';
import { spendPace, topCategoriesThisMonth } from '../lib/homeSummary.js';
import { buildMonthClose } from '../lib/monthClose.js';
import { getPeriodPrefs, loadPeriodPrefs, updatePeriodPrefs } from '../lib/periodPrefs.js';

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const exp = (iso, amount, categoryId = 'food') => ({ id: iso + amount, createdAt: new Date(iso).toISOString(), amount, categoryId, amountInBase: amount });

afterEach(() => updatePeriodPrefs({ weekStartDay: 1, monthStartDay: 1 }));

describe('period preferences', () => {
  it('default to Monday and the 1st', () => {
    assert.deepEqual(getPeriodPrefs(), { weekStartDay: 1, monthStartDay: 1 });
  });

  it('a screen that opens later sees the latest choice, not the first load', async () => {
    await loadPeriodPrefs();
    await updatePeriodPrefs({ weekStartDay: 0 });
    // This is what a freshly mounted settings screen calls.
    assert.deepEqual(await loadPeriodPrefs(), { weekStartDay: 0, monthStartDay: 1 });
    await updatePeriodPrefs({ monthStartDay: 25 });
    assert.deepEqual(await loadPeriodPrefs(), { weekStartDay: 0, monthStartDay: 25 });
  });

  it('clamp what they are given', async () => {
    await updatePeriodPrefs({ weekStartDay: 9, monthStartDay: 40 });
    assert.deepEqual(getPeriodPrefs(), { weekStartDay: 1, monthStartDay: 28 });
  });
});

describe('budgets follow the chosen periods', () => {
  const now = new Date(2026, 2, 11, 12); // Wed 11 Mar 2026

  it('weekly period starts on the chosen day', async () => {
    assert.equal(ymd(currentPeriodRange('weekly', now).start), '2026-03-09');
    await updatePeriodPrefs({ weekStartDay: 0 });
    assert.equal(ymd(currentPeriodRange('weekly', now).start), '2026-03-08');
    await updatePeriodPrefs({ weekStartDay: 6 });
    assert.equal(ymd(currentPeriodRange('weekly', now).start), '2026-03-07');
  });

  it('monthly period runs from the start date', async () => {
    await updatePeriodPrefs({ monthStartDay: 25 });
    const r = currentPeriodRange('monthly', now);
    assert.equal(ymd(r.start), '2026-02-25');
    assert.equal(ymd(r.end), '2026-03-25');
    assert.match(currentPeriodLabel('monthly', now), /25.*Feb.*24.*Mar|Feb.*25.*Mar.*24/);
    assert.equal(daysLeftInPeriod('monthly', now), 14);
  });

  it('spend lands in the right monthly period', async () => {
    await updatePeriodPrefs({ monthStartDay: 25 });
    const expenses = [exp('2026-02-26T10:00:00', 100), exp('2026-03-05T10:00:00', 50), exp('2026-02-10T10:00:00', 999)];
    const progress = computeProgress({ period: 'monthly', amount: 1000, categoryId: null }, expenses, now);
    assert.equal(progress.spent, 150);
  });
});

describe('home figures follow the chosen month', () => {
  it('top categories use the month period', async () => {
    await updatePeriodPrefs({ monthStartDay: 25 });
    const now = new Date(2026, 2, 11, 12);
    const rows = topCategoriesThisMonth([
      exp('2026-02-26T09:00:00', 400, 'food'),
      exp('2026-03-01T09:00:00', 100, 'bills'),
      exp('2026-02-20T09:00:00', 900, 'fun'), // before the period starts
    ], {}, 'INR', now);
    assert.deepEqual(rows.map((r) => [r.categoryId, r.amount]), [['food', 400], ['bills', 100]]);
  });

  it('pace compares the same point of this and the previous period', async () => {
    await updatePeriodPrefs({ monthStartDay: 25 });
    const now = new Date(2026, 2, 4, 12); // day 8 of the period that began 25 Feb
    const pace = spendPace([
      exp('2026-02-26T09:00:00', 300),  // this period
      exp('2026-01-26T09:00:00', 200),  // previous period, same point
      exp('2026-02-20T09:00:00', 800),  // previous period, after the same point
    ], {}, 'INR', now);
    assert.equal(pace.thisSum, 300);
    assert.equal(pace.prevSum, 200);
    assert.equal(pace.dayOfMonth, 8);
  });

  it('month close counts days of the period, not of the calendar month', async () => {
    await updatePeriodPrefs({ monthStartDay: 25 });
    const close = buildMonthClose({
      income: [exp('2026-02-27T09:00:00', 5000)],
      expenses: [exp('2026-03-02T09:00:00', 1000)],
      now: new Date(2026, 2, 4, 12),
    });
    assert.equal(close.dayOfMonth, 8);
    assert.equal(close.daysInMonth, 28);
    assert.equal(close.daysLeft, 20);
  });
});
