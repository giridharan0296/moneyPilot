// Reports presets and comparisons, forecast wording, and the AI month brief.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  cashEventMeta,
  cashEventTitle,
  findLowestEventIndex,
  lowestBalanceCaption,
} from '../lib/cashFlowView.js';
import { buildMonthBrief } from '../lib/insightBrief.js';
import {
  compareGroups,
  filterToRange,
  periodTotals,
  presetRange,
  previousYearRange,
  spendingTrendNote,
} from '../lib/reportPeriods.js';

const row = (categoryId, value) => ({ categoryId, label: categoryId, color: '#123456', value });

describe('presetRange', () => {
  const now = new Date(2026, 10, 10, 12);

  it('covers the current month period', () => {
    const { start, end } = presetRange('month', now, 1);
    assert.deepEqual(start, new Date(2026, 10, 1));
    assert.deepEqual(end, new Date(2026, 11, 1));
  });

  it('counts whole months back, including the current one', () => {
    assert.deepEqual(presetRange('3m', now, 1).start, new Date(2026, 8, 1));
    assert.deepEqual(presetRange('12m', now, 1).start, new Date(2025, 11, 1));
  });

  it('FY covers the current financial year, 1 Apr to 31 Mar', () => {
    assert.deepEqual(presetRange('fy', now, 1), { start: new Date(2026, 3, 1), end: new Date(2027, 3, 1) });
    // January still belongs to the year that started the April before.
    assert.deepEqual(presetRange('fy', new Date(2027, 0, 15), 1).start, new Date(2026, 3, 1));
  });

  it('follows a custom month start day', () => {
    const { start, end } = presetRange('month', now, 25);
    assert.deepEqual(start, new Date(2026, 9, 25));
    assert.deepEqual(end, new Date(2026, 10, 25));
  });
});

describe('filterToRange', () => {
  const items = [{ createdAt: '2026-01-31T10:00:00' }, { createdAt: '2026-02-01T00:00:00' }];

  it('treats the end of the range as exclusive', () => {
    const range = { start: new Date(2026, 0, 1), end: new Date(2026, 1, 1) };
    assert.equal(filterToRange(items, range).length, 1);
  });

  it('returns everything for a null range', () => {
    assert.equal(filterToRange(items, null).length, 2);
  });
});

describe('previousYearRange', () => {
  it('stops a running period at today so both sides cover the same days', () => {
    const now = new Date(2026, 10, 10);
    const prior = previousYearRange({ start: new Date(2026, 10, 1), end: new Date(2026, 11, 1) }, now);
    assert.deepEqual(prior.start, new Date(2025, 10, 1));
    assert.deepEqual(prior.end, new Date(2025, 10, 10));
  });

  it('is null when there is no window', () => {
    assert.equal(previousYearRange(null), null);
  });
});

describe('compareGroups', () => {
  it('reports rises, falls and an unchanged group', () => {
    const rows = compareGroups(
      [row('food', 114), row('fuel', 94), row('rent', 100)],
      [row('food', 100), row('fuel', 100), row('rent', 100)],
    );
    assert.deepEqual(rows.map((r) => r.changePct), [14, -6, 0]);
  });

  it('has no percentage for a group with no spending last year', () => {
    assert.equal(compareGroups([row('new', 50)], [])[0].changePct, null);
  });

  it('never returns a negative zero', () => {
    assert.ok(Object.is(compareGroups([row('a', 99.9)], [row('a', 100)])[0].changePct, 0));
  });

  it('folds the tail into Everything else, with its last-year total', () => {
    const current = [row('a', 50), row('b', 40), row('c', 30), row('d', 20), row('e', 10), row('f', 10)];
    const previous = [row('a', 50), row('e', 10), row('gone', 10)];
    const rows = compareGroups(current, previous);
    assert.equal(rows.length, 5);
    assert.equal(rows[4].label, 'Everything else');
    assert.equal(rows[4].value, 20);
    assert.equal(rows[4].changePct, 0);
  });

  it('keeps a single leftover row under its own name', () => {
    const current = [row('a', 5), row('b', 4), row('c', 3), row('d', 2), row('e', 1)];
    assert.equal(compareGroups(current, []).at(-1).label, 'e');
  });
});

describe('spendingTrendNote', () => {
  const bucket = (month, expense) => ({
    ym: `2026-${String(month + 1).padStart(2, '0')}`,
    year: 2026,
    month,
    expense,
  });

  it('says nothing with too little history', () => {
    assert.equal(spendingTrendNote([bucket(0, 10), bucket(1, 10), bucket(2, 10)], new Date(2026, 2, 20)), '');
  });

  it('names the two highest months in calendar order', () => {
    const months = [bucket(0, 100), bucket(1, 300), bucket(2, 100), bucket(3, 280), bucket(4, 100), bucket(5, 0)];
    assert.match(spendingTrendNote(months, new Date(2026, 5, 2)), /^Spending peaked in February and April\.$/);
  });

  it('does not project from the first days of a month', () => {
    const months = [bucket(0, 100), bucket(1, 100), bucket(2, 100), bucket(3, 40)];
    assert.equal(spendingTrendNote(months, new Date(2026, 3, 5)), 'Spending has been steady.');
  });

  it('projects the current month once it is far enough along', () => {
    const months = [bucket(0, 100), bucket(1, 100), bucket(2, 100), bucket(3, 80)];
    assert.match(spendingTrendNote(months, new Date(2026, 3, 15)), /April is on course to be above average\.$/);
  });

  it('calls out a month that has already passed the average', () => {
    const months = [bucket(0, 100), bucket(1, 100), bucket(2, 100), bucket(3, 150)];
    assert.match(spendingTrendNote(months, new Date(2026, 3, 5)), /April is already above average\.$/);
  });
});

describe('forecast wording', () => {
  const low = new Date(2026, 11, 15);
  const events = [
    { date: new Date(2026, 11, 1), balanceAfter: 500, source: 'recurring', note: 'Salary' },
    { date: low, balanceAfter: 100, source: 'recurring', note: '', categoryLabel: 'Rent' },
  ];
  const summary = { startBalance: 300, minBalance: 100, minBalanceDate: low };
  const day = () => '15 Dec';

  it('finds the event that causes the low', () => {
    assert.equal(findLowestEventIndex(events, summary), 1);
  });

  it('has no lowest event when the balance only rises', () => {
    assert.equal(findLowestEventIndex(events, { ...summary, minBalance: 300 }), -1);
  });

  it('captions the low with its cause when there is one', () => {
    assert.equal(lowestBalanceCaption(summary, events, 1, day), 'On 15 Dec, after Rent');
    assert.equal(lowestBalanceCaption(summary, events, -1, day), 'On 15 Dec');
  });

  it('prefers the loan label and otherwise the note', () => {
    assert.equal(cashEventTitle({ source: 'loan', categoryLabel: 'Home loan EMI', note: 'Home loan · HDFC' }), 'Home loan EMI');
    assert.equal(cashEventTitle({ source: 'planned', categoryLabel: 'Bills', note: 'HDFC bill' }), 'HDFC bill');
    assert.equal(cashEventTitle({ source: 'recurring', categoryLabel: 'Salary', note: ' ' }), 'Salary');
  });

  it('builds the small line from source, nature and lowest point', () => {
    assert.equal(cashEventMeta({ source: 'recurring', nature: 'must' }, true), 'Recurring · Must pay · lowest point');
    assert.equal(cashEventMeta({ source: 'planned', overdue: true }), 'Planned, overdue, counted today');
  });
});

describe('buildMonthBrief', () => {
  it('is empty before anything has been logged this month', () => {
    assert.equal(buildMonthBrief({ cash_flow: { income_current: 0, expense_current: 0 } }), '');
    assert.equal(buildMonthBrief(null), '');
  });

  it('states the savings rate and the change against the same point last month', () => {
    const brief = buildMonthBrief({
      cash_flow: { income_current: 100, expense_current: 78, savings_rate_pct: 22, expense_previous_same_period: 60 },
    });
    assert.equal(brief, 'You have saved 22% of your income so far this month. Spending is 30% above the same point last month.');
  });

  it('words overspending and a level month plainly', () => {
    const brief = buildMonthBrief({
      cash_flow: { income_current: 100, expense_current: 120, savings_rate_pct: -20, expense_previous_same_period: 120 },
    });
    assert.equal(brief, 'You have spent 20% more than you earned so far this month. Spending is level with the same point last month.');
  });
});

describe('periodTotals', () => {
  const now = new Date(2026, 10, 10, 12);
  const at = (y, m, d) => new Date(y, m, d, 10).toISOString();

  it('uses bars sized to the period', () => {
    assert.equal(periodTotals([], [], presetRange('month', now, 1), now).unit, 'week');
    assert.equal(periodTotals([], [], presetRange('3m', now, 1), now).unit, 'week');
    assert.equal(periodTotals([], [], presetRange('12m', now, 1), now).unit, 'month');
    assert.equal(periodTotals([], [], presetRange('fy', now, 1), now).unit, 'month');
    const week = { start: new Date(2026, 10, 4), end: new Date(2026, 10, 11) };
    assert.equal(periodTotals([], [], week, now).buckets.length, 7);
    const years = { start: new Date(2020, 0, 1), end: new Date(2026, 0, 1) };
    assert.equal(periodTotals([], [], years, now).unit, 'year');
  });

  it('FY shows April to March, with the current month marked', () => {
    const { buckets } = periodTotals([], [], presetRange('fy', now, 1), now);
    assert.equal(buckets.length, 12);
    assert.equal(buckets[0].month, 3);
    assert.equal(buckets.findIndex((b) => b.current), 7);
  });

  it('adds income and spending into their bar, ignoring rows outside the period', () => {
    const range = presetRange('fy', now, 1);
    const expenses = [{ amount: 100, createdAt: at(2026, 3, 2) }, { amount: 50, createdAt: at(2026, 2, 31) }];
    const income = [{ amount: 900, createdAt: at(2026, 10, 1) }];
    const { buckets } = periodTotals(expenses, income, range, now);
    assert.equal(buckets[0].expense, 100);
    assert.equal(buckets.reduce((s, b) => s + b.expense, 0), 100);
    assert.equal(buckets[7].income, 900);
  });

  it('feeds the month note for 12 months ending now', () => {
    const { buckets } = periodTotals([], [], presetRange('12m', now, 1), now);
    assert.equal(buckets[buckets.length - 1].current, true);
    assert.equal(buckets[buckets.length - 1].ym, '2026-11');
  });
});
