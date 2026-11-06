import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { appendSnapshot, sanitizeHistory } from '../lib/netWorthHistory.js';
import { averageMonthlySpend, liquidityTiers, monthsOfCover } from '../lib/netWorthLiquidity.js';
import { buildMovement, categoryMovers, pickBaseline } from '../lib/netWorthMovement.js';
import { countStale, isHandKept, valueFreshness } from '../lib/staleValues.js';

const day = 86400000;
const iso = (y, m, d) => new Date(y, m, d, 9).toISOString();

describe('snapshots keep per-category totals', () => {
  it('stores them as an id -> value map and drops zeros', () => {
    const h = appendSnapshot([], {
      totalAssets: 100, totalLiabilities: 20, netWorth: 80,
      assetsByCategory: [{ id: 'cash', value: 60.126 }, { id: 'gold', value: 40 }, { id: 'lent', value: 0 }],
      liabilitiesByCategory: [{ id: 'home_loan', value: 20 }],
    }, new Date(2026, 2, 5));
    assert.deepEqual(h[0].assetsByCategory, { cash: 60.13, gold: 40 });
    assert.deepEqual(h[0].liabilitiesByCategory, { home_loan: 20 });
  });
  it('old snapshots without categories still work', () => {
    const h = appendSnapshot([], { totalAssets: 1, totalLiabilities: 0, netWorth: 1 }, new Date(2026, 2, 5));
    assert.equal('assetsByCategory' in h[0], false);
  });
  it('survive a save and reload', () => {
    const h = appendSnapshot([], { totalAssets: 5, totalLiabilities: 0, netWorth: 5, assetsByCategory: [{ id: 'cash', value: 5 }] }, new Date(2026, 2, 5));
    assert.deepEqual(sanitizeHistory(JSON.parse(JSON.stringify(h)))[0].assetsByCategory, { cash: 5 });
  });
});

describe('pickBaseline', () => {
  const history = [
    { at: iso(2026, 1, 20), netWorth: 100 },
    { at: iso(2026, 1, 28), netWorth: 110 },
    { at: iso(2026, 2, 3), netWorth: 120 },
  ];
  it('uses the last snapshot before the month started', () => {
    const b = pickBaseline(history, new Date(2026, 2, 10), 1);
    assert.equal(b.point.netWorth, 110);
    assert.equal(b.fromPriorMonth, true);
  });
  it('falls back to the first snapshot inside the month on a new install', () => {
    const b = pickBaseline(history.slice(2), new Date(2026, 2, 10), 1);
    assert.equal(b.point.netWorth, 120);
    assert.equal(b.fromPriorMonth, false);
  });
  it('follows a custom month start', () => {
    const b = pickBaseline(history, new Date(2026, 2, 10), 25);
    assert.equal(b.point.netWorth, 100); // the period began 25 Feb, so 28 Feb is inside it
  });
  it('is null with no usable history', () => {
    assert.equal(pickBaseline([], new Date()), null);
  });
});

describe('buildMovement', () => {
  const now = new Date(2026, 2, 20, 12);
  const history = [{
    at: iso(2026, 1, 28), totalAssets: 1000, totalLiabilities: 400, netWorth: 600,
    assetsByCategory: { cash: 300, gold: 700 },
    liabilitiesByCategory: { home_loan: 400 },
  }];
  const summary = {
    totalAssets: 1300, totalLiabilities: 350, netWorth: 950,
    assetsByCategory: [
      { id: 'cash', label: 'Cash & Bank', emoji: '💵', value: 450 },
      { id: 'gold', label: 'Gold', emoji: '🥇', value: 850 },
    ],
    liabilitiesByCategory: [{ id: 'home_loan', label: 'Home Loan', emoji: '🏠', value: 350 }],
  };
  const income = [{ createdAt: iso(2026, 2, 1), amount: 500 }];
  const expenses = [{ createdAt: iso(2026, 2, 5), amount: 200 }, { createdAt: iso(2026, 1, 1), amount: 9999 }];
  const run = (h = history) => buildMovement({ history: h, summary, income, expenses, baseCurrency: 'INR', fxRates: {}, now });

  it('splits the change into saved money and everything else', () => {
    const m = run();
    assert.equal(m.delta, 350);
    assert.equal(m.assetsDelta, 300);
    assert.equal(m.liabilitiesDelta, -50);
    assert.equal(m.saved, 300); // 500 income - 200 expenses; the January expense is outside the window
    assert.equal(m.growth, 50); // 350 - 300
  });

  it('lists category movers by their effect on net worth', () => {
    const m = run();
    const byLabel = Object.fromEntries(m.movers.map((x) => [x.label, x.effect]));
    assert.deepEqual(byLabel, { 'Cash & Bank': 150, Gold: 150, 'Home Loan': 50 });
    assert.equal(m.hasCategoryDetail, true);
  });

  it('works without category detail on older snapshots', () => {
    const m = run([{ at: iso(2026, 1, 28), totalAssets: 1000, totalLiabilities: 400, netWorth: 600 }]);
    assert.deepEqual(m.movers, []);
    assert.equal(m.hasCategoryDetail, false);
  });

  it('is null with no history', () => {
    assert.equal(buildMovement({ history: [], summary, now }), null);
  });
});

describe('categoryMovers', () => {
  it('ignores tiny changes and shows new or vanished categories', () => {
    const out = categoryMovers({ cash: 100, old: 50 }, [{ id: 'cash', value: 100.4 }, { id: 'fresh', value: 70 }], +1);
    const byId = Object.fromEntries(out.map((x) => [x.id, x.effect]));
    assert.deepEqual(byId, { 'a:fresh': 70, 'a:old': -50 });
  });
});

describe('liquidity tiers', () => {
  const rows = [
    { id: 'cash', value: 100 }, { id: 'investments', value: 500 }, { id: 'fixed', value: 50 },
    { id: 'gold', value: 50 }, { id: 'realestate', value: 2000 }, { id: 'vehicles', value: 300 }, { id: 'other_asset', value: 0 },
  ];
  it('sorts categories into cash, sellable and locked, adding up to the total', () => {
    const r = liquidityTiers(rows, 0);
    assert.deepEqual(r.tiers.map((t) => [t.id, t.value]), [['cash', 100], ['accessible', 600], ['locked', 2300]]);
    assert.equal(r.total, 3000);
    assert.equal(r.reachable, 700);
  });
  it('moves EPF out of investments into locked', () => {
    const r = liquidityTiers(rows, 200);
    assert.deepEqual(r.tiers.map((t) => t.value), [100, 400, 2500]);
    assert.equal(r.total, 3000);
  });
  it('never takes more EPF than there is in investments', () => {
    const r = liquidityTiers([{ id: 'cash', value: 10 }, { id: 'investments', value: 5 }], 50);
    assert.deepEqual(r.tiers.map((t) => t.value), [10, 0, 5]);
  });
  it('handles no assets', () => {
    assert.equal(liquidityTiers([], 0).total, 0);
  });
});

describe('months of cover', () => {
  const now = new Date(2026, 5, 30);
  it('averages spending over the last 90 days', () => {
    const e = [
      { createdAt: new Date(now.getTime() - 10 * day).toISOString(), amount: 3000 },
      { createdAt: new Date(now.getTime() - 200 * day).toISOString(), amount: 99999 },
    ];
    assert.equal(averageMonthlySpend(e, (t) => t.amount, now), 1000);
  });
  it('divides reachable money by monthly spending', () => {
    assert.equal(monthsOfCover(12000, 1000), 12);
    assert.equal(monthsOfCover(12000, 0), null);
  });
});

describe('stale values', () => {
  const now = new Date(2026, 5, 30);
  const ago = (d) => new Date(now.getTime() - d * day).toISOString();
  it('says nothing about recently updated values', () => {
    assert.equal(valueFreshness({ updatedAt: ago(10) }, now), null);
  });
  it('mentions older values and flags them stale after six months', () => {
    assert.deepEqual(valueFreshness({ updatedAt: ago(45) }, now), { days: 45, text: 'Updated 45 days ago', stale: false });
    const old = valueFreshness({ updatedAt: ago(250) }, now);
    assert.equal(old.stale, true);
    assert.match(old.text, /Updated 8 months ago/);
    assert.match(valueFreshness({ updatedAt: ago(800) }, now).text, /2y/);
  });
  it('falls back to the created date and ignores bad dates', () => {
    assert.equal(valueFreshness({ createdAt: ago(300) }, now).stale, true);
    assert.equal(valueFreshness({ updatedAt: 'nope' }, now), null);
  });
  it('never flags values the app keeps current itself', () => {
    for (const item of [{ linkedAccountId: 'a' }, { linkedPortfolioSync: true }, { chitOpen: true }, { valuationMethod: 'real_estate_growth' }]) {
      assert.equal(isHandKept(item), false);
      assert.equal(valueFreshness({ ...item, updatedAt: ago(900) }, now), null);
    }
  });
  it('counts the stale ones', () => {
    assert.equal(countStale([{ updatedAt: ago(10) }, { updatedAt: ago(400) }, { linkedAccountId: 'x', updatedAt: ago(400) }], now), 1);
  });
});
