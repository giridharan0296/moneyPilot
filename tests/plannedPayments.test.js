// Planned payments: normalisation, overdue handling, forecast integration and
// the transaction booked when an item is marked done.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { projectCashFlow } from '../lib/cashFlow.js';
import {
  daysUntilDue,
  isOverdue,
  normalizePlanned,
  parseDayKey,
  plannedEventsInWindow,
  priceForProjection,
  sortPlanned,
  summarizePlanned,
  transactionFromPlanned,
} from '../lib/plannedPayments.js';

const TODAY = new Date(2026, 2, 10, 15, 30); // 10 Mar 2026, afternoon

const plan = (over = {}) => normalizePlanned({
  id: 'plan_1', type: 'expense', amount: 1000, categoryId: 'c', accountId: 'a',
  dueDate: '2026-03-15', ...over,
});

describe('normalizePlanned / parseDayKey', () => {
  it('accepts a good row and defaults the status', () => {
    const item = plan();
    assert.equal(item.status, 'pending');
    assert.equal(item.dueDate, '2026-03-15');
  });

  it('rejects rows that cannot be used', () => {
    assert.equal(plan({ amount: 0 }), null);
    assert.equal(plan({ amount: 'abc' }), null);
    assert.equal(plan({ type: 'transfer' }), null);
    assert.equal(plan({ dueDate: null }), null);
    assert.equal(plan({ id: '' }), null);
    assert.equal(normalizePlanned(null), null);
  });

  it('rejects impossible calendar days', () => {
    assert.equal(parseDayKey('2026-02-30'), null);
    assert.equal(parseDayKey('15/03/2026'), null);
    assert.ok(parseDayKey('2024-02-29'));
  });

  it('falls back to pending for an unknown status', () => {
    assert.equal(plan({ status: 'weird' }).status, 'pending');
  });
});

describe('overdue and sorting', () => {
  it('flags only pending items before today', () => {
    assert.equal(isOverdue(plan({ dueDate: '2026-03-09' }), TODAY), true);
    assert.equal(isOverdue(plan({ dueDate: '2026-03-10' }), TODAY), false);
    assert.equal(isOverdue(plan({ dueDate: '2026-03-01', status: 'done' }), TODAY), false);
  });

  it('counts whole days regardless of time of day', () => {
    assert.equal(daysUntilDue(plan({ dueDate: '2026-03-10' }), TODAY), 0);
    assert.equal(daysUntilDue(plan({ dueDate: '2026-03-13' }), TODAY), 3);
    assert.equal(daysUntilDue(plan({ dueDate: '2026-03-08' }), TODAY), -2);
  });

  it('puts pending first by date, then done, then skipped', () => {
    const list = sortPlanned([
      plan({ id: 'd', status: 'done', dueDate: '2026-01-01' }),
      plan({ id: 'b', dueDate: '2026-04-01' }),
      plan({ id: 's', status: 'skipped', dueDate: '2026-02-01' }),
      plan({ id: 'a', dueDate: '2026-03-12' }),
    ]);
    assert.deepEqual(list.map((p) => p.id), ['a', 'b', 'd', 's']);
  });

  it('summarises pending totals and overdue count', () => {
    const totals = summarizePlanned([
      plan({ id: '1', type: 'income', amount: 5000, dueDate: '2026-03-20' }),
      plan({ id: '2', amount: 1200, dueDate: '2026-03-01' }),
      plan({ id: '3', amount: 800, status: 'done' }),
    ], TODAY);
    assert.equal(totals.receivable, 5000);
    assert.equal(totals.payable, 1200);
    assert.equal(totals.net, 3800);
    assert.equal(totals.overdueCount, 1);
  });
});

describe('forecast integration', () => {
  const start = new Date(2026, 2, 10);
  const end = new Date(2026, 5, 8);

  it('keeps only pending items inside the window', () => {
    const events = plannedEventsInWindow([
      plan({ id: 'in', dueDate: '2026-04-01' }),
      plan({ id: 'late', dueDate: '2026-12-01' }),
      plan({ id: 'done', status: 'done', dueDate: '2026-04-02' }),
      plan({ id: 'skip', status: 'skipped', dueDate: '2026-04-03' }),
    ], start, end);
    assert.deepEqual(events.map((e) => e.ruleId), ['in']);
    assert.equal(events[0].source, 'planned');
  });

  it('counts an overdue item on today instead of dropping it', () => {
    const [event] = plannedEventsInWindow([plan({ dueDate: '2026-03-01' })], start, end);
    assert.equal(event.overdue, true);
    assert.equal(event.date.getTime(), start.getTime());
  });

  it('signs receivables positive and payables negative', () => {
    const events = plannedEventsInWindow([
      plan({ id: 'r', type: 'income', amount: 700, dueDate: '2026-03-12' }),
      plan({ id: 'p', type: 'expense', amount: 300, dueDate: '2026-03-12' }),
    ], start, end);
    assert.deepEqual(events.map((e) => e.delta).sort((a, b) => a - b), [-300, 700]);
  });

  it('moves the projected balance on the due date', () => {
    const { events, series, summary } = projectCashFlow({
      startBalance: 5000,
      today: TODAY,
      horizonDays: 30,
      plannedPayments: [
        plan({ id: 'p', amount: 6000, dueDate: '2026-03-15' }),
        plan({ id: 'r', type: 'income', amount: 2000, dueDate: '2026-03-20' }),
      ],
    });
    assert.equal(events.length, 2);
    assert.equal(events[0].balanceAfter, -1000);
    assert.equal(events[1].balanceAfter, 1000);
    assert.equal(summary.isOverdrawn, true);
    assert.equal(summary.expense, 6000);
    assert.equal(summary.income, 2000);
    assert.equal(series[series.length - 1].balance, 1000);
  });

  it('leaves the forecast alone when there are no planned items', () => {
    const base = projectCashFlow({ startBalance: 100, today: TODAY, horizonDays: 30 });
    assert.equal(base.events.length, 0);
    assert.equal(base.summary.endBalance, 100);
  });

  it('prices pending items into the base currency by account', () => {
    const priced = priceForProjection([
      plan({ id: 'usd', amount: 10, accountId: 'u' }),
      plan({ id: 'done', amount: 10, accountId: 'u', status: 'done' }),
    ], {
      accounts: [{ id: 'u', currency: 'USD' }],
      fxRates: { USD: { rate: 80 } },
      baseCurrency: 'INR',
    });
    assert.equal(priced.length, 1);
    assert.equal(priced[0].amount, 800);
  });
});

describe('transactionFromPlanned', () => {
  const account = { id: 'a', currency: 'INR' };

  it('builds a deterministic transaction linked back to the plan', () => {
    const result = transactionFromPlanned(plan(), {
      account, baseCurrency: 'INR', fxRates: {}, today: new Date(2026, 2, 20),
    });
    assert.equal(result.ok, true);
    assert.equal(result.type, 'expense');
    assert.equal(result.tx.id, 'plan_plan_1');
    assert.equal(result.tx.plannedPaymentId, 'plan_1');
    assert.equal(result.tx.amount, 1000);
    assert.equal(result.tx.amountInBase, 1000);
  });

  it('uses the edited final amount', () => {
    const result = transactionFromPlanned(plan(), {
      account, baseCurrency: 'INR', fxRates: {}, amount: 850, today: TODAY,
    });
    assert.equal(result.tx.amount, 850);
  });

  it('dates the transaction on the due date, never in the future', () => {
    const past = transactionFromPlanned(plan({ dueDate: '2026-03-05' }), {
      account, baseCurrency: 'INR', fxRates: {}, today: TODAY,
    });
    assert.equal(new Date(past.tx.createdAt).getDate(), 5);

    const future = transactionFromPlanned(plan({ dueDate: '2026-04-30' }), {
      account, baseCurrency: 'INR', fxRates: {}, today: TODAY,
    });
    const created = new Date(future.tx.createdAt);
    assert.equal(created.getMonth(), 2);
    assert.equal(created.getDate(), 10);
  });

  it('reports a missing exchange rate instead of booking 1:1', () => {
    const result = transactionFromPlanned(plan(), {
      account: { id: 'a', currency: 'USD' }, baseCurrency: 'INR', fxRates: {}, today: TODAY,
    });
    assert.equal(result.ok, false);
    assert.equal(result.missingCurrency, 'USD');
  });
});
