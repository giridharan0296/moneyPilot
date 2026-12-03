import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { attentionTitle, buildHealthChecks, nextRenewal } from '../lib/portfolioHealth.js';

const now = new Date(2026, 10, 28);
const iso = (y, m, d) => new Date(y, m, d).toISOString();

describe('portfolio health checks', () => {
  it('flags the allocation row furthest from target', () => {
    const { checks, attention } = buildHealthChecks({
      allocation: {
        hasTargets: true,
        offTarget: true,
        rows: [
          { label: 'Equity', action: 'over', driftValue: 47900 },
          { label: 'Gold', action: 'under', driftValue: -1000 },
        ],
      },
      fmt: (n) => `₹${n}`,
      now,
    });
    assert.equal(checks[0].detail, 'Equity ₹47900 over target');
    assert.equal(checks[0].status, 'warn');
    assert.equal(attention, 1);
  });

  it('allocation without targets is info, not a problem', () => {
    const { checks, attention } = buildHealthChecks({ allocation: { hasTargets: false, offTarget: false, rows: [{}] }, now });
    assert.equal(checks[0].status, 'info');
    assert.equal(attention, 0);
  });

  it('grades emergency cover', () => {
    const at = (m) => buildHealthChecks({ coverMonths: m, now }).checks[0];
    assert.deepEqual([at(2).statusLabel, at(4.2).statusLabel, at(7).statusLabel], ['Low', 'Okay', 'Good']);
    assert.equal(at(2).status, 'warn');
    assert.equal(buildHealthChecks({ coverMonths: null, now }).checks.length, 0);
  });

  it('uses the EMI and card-use levels', () => {
    const { checks, attention } = buildHealthChecks({
      debt: { pct: 38, level: 'watch' }, cardUse: { pct: 27, level: 'low' }, now,
    });
    assert.deepEqual(checks.map((c) => [c.key, c.statusLabel]), [['debt', 'Watch'], ['cards', 'Healthy']]);
    assert.equal(attention, 1);
  });

  it('picks the soonest renewal, overdue first', () => {
    const policies = [
      { name: 'Car', renewalDate: iso(2026, 11, 20) },
      { name: 'Health', renewalDate: iso(2026, 11, 16) },
      { name: 'Old', renewalDate: iso(2026, 9, 1), active: false },
    ];
    assert.equal(nextRenewal(policies, now).policy.name, 'Health');
    const c = buildHealthChecks({ policies, now }).checks[0];
    assert.equal(c.detail, 'Health renews in 18 days');
    assert.equal(c.status, 'info');
    const late = buildHealthChecks({ policies: [{ name: 'Term', renewalDate: iso(2026, 10, 20) }], now }).checks[0];
    assert.equal(late.status, 'warn');
  });

  it('counts stale values and titles the summary', () => {
    const { checks, attention } = buildHealthChecks({ staleCount: 2, now });
    assert.equal(checks[0].detail, '2 values not updated in 6 months');
    assert.equal(attention, 1);
    assert.equal(attentionTitle(0), 'All looks fine');
    assert.equal(attentionTitle(1), '1 thing to look at');
  });
});
