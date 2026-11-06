import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildDueReminders, nextEmiDate } from '../lib/dueReminders.js';
import { evaluateBudgetAlerts } from '../lib/budgetAlerts.js';

const now = new Date(2026, 2, 10, 12, 0); // Tue 10 Mar 2026, noon
const day = (y, m, d) => new Date(y, m, d);
const bills = { billsEnabled: true, billsDaysBefore: 1, renewalsEnabled: false, renewalDaysBefore: 7 };

describe('nextEmiDate', () => {
  it('is this month when the day has not passed, else next month', () => {
    assert.deepEqual(nextEmiDate({ emiDayOfMonth: 15 }, now), day(2026, 2, 15));
    assert.deepEqual(nextEmiDate({ emiDayOfMonth: 5 }, now), day(2026, 3, 5));
  });
  it('treats today as due and clamps day 31 in short months', () => {
    assert.deepEqual(nextEmiDate({ emiDayOfMonth: 10 }, now), day(2026, 2, 10));
    assert.deepEqual(nextEmiDate({ emiDayOfMonth: 31 }, new Date(2026, 1, 20)), day(2026, 1, 28));
  });
  it('is null with no usable day', () => {
    assert.equal(nextEmiDate({}, now), null);
  });
});

describe('buildDueReminders: bills', () => {
  it('reminds about a loan EMI the day before, at 9:00', () => {
    const [r] = buildDueReminders({
      loans: [{ id: 'l1', name: 'Home loan', status: 'active', direction: 'owed_by_me', emiDayOfMonth: 15, emiAmount: 25000 }],
      prefs: bills, now,
    });
    assert.equal(r.title, 'EMI: Home loan');
    assert.deepEqual(r.at, new Date(2026, 2, 14, 9, 0));
    assert.match(r.body, /25,000/);
    assert.match(r.body, /tomorrow/);
  });

  it('ignores money lent, closed loans, income rules and done planned items', () => {
    const out = buildDueReminders({
      loans: [
        { id: 'a', status: 'active', direction: 'owed_to_me', emiDayOfMonth: 15 },
        { id: 'b', status: 'closed', direction: 'owed_by_me', emiDayOfMonth: 15 },
      ],
      rules: [{ id: 'r', type: 'income', frequency: 'monthly', startDate: '2026-01-20', amount: 1, active: true }],
      planned: [{ id: 'p', type: 'expense', status: 'done', dueDate: '2026-03-20', amount: 5 }],
      prefs: bills, now,
    });
    assert.deepEqual(out, []);
  });

  it('includes pending planned payments that go out, in date order', () => {
    const out = buildDueReminders({
      planned: [
        { id: 'late', type: 'expense', status: 'pending', dueDate: '2026-03-25', amount: 500, note: 'Tax' },
        { id: 'soon', type: 'investment', status: 'pending', dueDate: '2026-03-12', amount: 2000, note: 'SIP top-up' },
        { id: 'in', type: 'income', status: 'pending', dueDate: '2026-03-13', amount: 9000, note: 'Bonus' },
      ],
      prefs: bills, now,
    });
    assert.deepEqual(out.map((r) => r.title), ['SIP top-up', 'Tax']);
  });

  it('skips a reminder whose moment has already passed', () => {
    const out = buildDueReminders({
      planned: [{ id: 'x', type: 'expense', status: 'pending', dueDate: '2026-03-11', amount: 100 }],
      prefs: bills, now, // 1 day before 11 Mar is 10 Mar 09:00, before "now"
    });
    assert.deepEqual(out, []);
  });

  it('can remind on the day itself', () => {
    const out = buildDueReminders({
      planned: [{ id: 'x', type: 'expense', status: 'pending', dueDate: '2026-03-11', amount: 100 }],
      prefs: { ...bills, billsDaysBefore: 0 }, now,
    });
    assert.deepEqual(out[0].at, new Date(2026, 2, 11, 9, 0));
    assert.match(out[0].body, /today/);
  });

  it('lists the next two occurrences of a recurring bill', () => {
    const out = buildDueReminders({
      rules: [{ id: 'rent', type: 'expense', frequency: 'monthly', startDate: '2026-01-05', amount: 12000, note: 'Rent', active: true }],
      prefs: bills, now, horizonDays: 90,
    });
    assert.equal(out.length, 2);
    assert.deepEqual(out[0].at, new Date(2026, 3, 4, 9, 0)); // due 5 Apr, a day before
  });

  it('does nothing when the setting is off, and hides amounts when asked', () => {
    assert.deepEqual(buildDueReminders({
      loans: [{ id: 'l', status: 'active', direction: 'owed_by_me', emiDayOfMonth: 15, emiAmount: 100 }],
      prefs: { ...bills, billsEnabled: false }, now,
    }), []);
    const [r] = buildDueReminders({
      loans: [{ id: 'l', name: 'Car', status: 'active', direction: 'owed_by_me', emiDayOfMonth: 15, emiAmount: 7500 }],
      prefs: bills, now, showAmounts: false,
    });
    assert.ok(!/7,500/.test(r.body));
  });

  it('keeps only the nearest reminders when there are too many', () => {
    const planned = Array.from({ length: 30 }, (_, i) => ({
      id: `p${i}`, type: 'expense', status: 'pending', dueDate: `2026-04-${String((i % 28) + 1).padStart(2, '0')}`, amount: 10,
    }));
    const out = buildDueReminders({ planned, prefs: bills, now, max: 5, horizonDays: 90 });
    assert.equal(out.length, 5);
    for (let i = 1; i < out.length; i += 1) assert.ok(out[i].at >= out[i - 1].at);
  });
});

describe('buildDueReminders: insurance renewals', () => {
  it('reminds a week before renewal by default', () => {
    const [r] = buildDueReminders({
      policies: [{ id: 'p1', name: 'Star Health', active: true, renewalDate: '2026-03-20', premiumAmount: 18500 }],
      prefs: { ...bills, billsEnabled: false, renewalsEnabled: true }, now,
    });
    assert.equal(r.title, 'Renewal: Star Health');
    assert.deepEqual(r.at, new Date(2026, 2, 13, 9, 0));
  });
  it('skips inactive policies', () => {
    assert.deepEqual(buildDueReminders({
      policies: [{ id: 'p1', active: false, renewalDate: '2026-03-20' }],
      prefs: { renewalsEnabled: true, renewalDaysBefore: 7 }, now,
    }), []);
  });
});

describe('evaluateBudgetAlerts', () => {
  const budget = { id: 'b1', period: 'monthly', amount: 1000, categoryId: null, active: true, label: 'Overall' };
  const spend = (amount) => [{ id: 'e', createdAt: new Date(2026, 2, 5).toISOString(), amount, categoryId: 'food' }];

  it('stays quiet under 80%', () => {
    const r = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(700), now });
    assert.deepEqual(r.alerts, []);
  });

  it('warns once at 80% and not again', () => {
    const first = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(850), now });
    assert.equal(first.alerts.length, 1);
    assert.equal(first.alerts[0].level, 'warn');
    assert.match(first.alerts[0].title, /85%/);
    const again = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(870), fired: first.fired, now });
    assert.deepEqual(again.alerts, []);
  });

  it('sends one alert when it jumps straight to over, then none', () => {
    const r = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(1200), now });
    assert.equal(r.alerts.length, 1);
    assert.equal(r.alerts[0].level, 'over');
    const more = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(1500), fired: r.fired, now });
    assert.deepEqual(more.alerts, []);
  });

  it('warns first, then again at over', () => {
    const a = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(900), now });
    const b = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(1010), fired: a.fired, now });
    assert.equal(b.alerts[0].level, 'over');
  });

  it('starts fresh in a new period', () => {
    const a = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(900), now });
    const april = new Date(2026, 3, 10);
    const b = evaluateBudgetAlerts({
      budgets: [budget], now: april, fired: a.fired,
      expensesInBase: [{ id: 'f', createdAt: new Date(2026, 3, 2).toISOString(), amount: 900, categoryId: 'food' }],
    });
    assert.equal(b.alerts.length, 1);
  });

  it('silent mode records what is reached without notifying', () => {
    const r = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(950), now, silent: true });
    assert.deepEqual(r.alerts, []);
    const after = evaluateBudgetAlerts({ budgets: [budget], expensesInBase: spend(960), fired: r.fired, now });
    assert.deepEqual(after.alerts, []);
  });

  it('ignores inactive budgets and forgets very old periods', () => {
    assert.deepEqual(evaluateBudgetAlerts({ budgets: [{ ...budget, active: false }], expensesInBase: spend(5000), now }).alerts, []);
    const r = evaluateBudgetAlerts({ budgets: [], fired: { 'old|2024-01-01|warn': true, 'new|2026-03-01|warn': true }, now });
    assert.deepEqual(Object.keys(r.fired), ['new|2026-03-01|warn']);
  });
});
