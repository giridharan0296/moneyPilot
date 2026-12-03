// Health check: the duplicates check must point at the exact duplicate rows.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { buildDataHealthReport } from '../lib/dataHealth.js';

describe('buildDataHealthReport duplicates', () => {
  it('passes the duplicate rows to the Activity screen', () => {
    const row = { createdAt: '2026-05-04T10:00:00.000Z', amount: 500, accountId: 'a1', categoryId: 'c1', note: 'Lunch' };
    const report = buildDataHealthReport({
      accounts: [{ id: 'a1', name: 'Bank' }],
      categories: { expense: [{ id: 'c1', label: 'Food' }] },
      expenses: [
        { ...row, id: 'e1' },
        { ...row, id: 'e2' },
        { ...row, id: 'e3' },
        { ...row, id: 'e4', amount: 120 },
      ],
    });
    const check = report.open.find((c) => c.id === 'duplicates');
    assert.equal(check.count, 1);
    assert.equal(check.route, 'ActivityTimeline');
    assert.deepEqual(check.routeParams.focus.keys, ['expense:e1', 'expense:e2', 'expense:e3']);
  });

  it('groups by local day, not the UTC date prefix', () => {
    const base = { amount: 500, accountId: 'a1', categoryId: 'c1', note: '' };
    const local = (h) => new Date(2026, 4, 4, h, 0).toISOString();
    const report = buildDataHealthReport({
      accounts: [{ id: 'a1', name: 'Bank' }],
      categories: { expense: [{ id: 'c1', label: 'Food' }] },
      expenses: [
        { ...base, id: 'e1', createdAt: local(1) },
        { ...base, id: 'e2', createdAt: local(23) },
      ],
    });
    const check = report.open.find((c) => c.id === 'duplicates');
    assert.equal(check?.count, 1);
  });
});
