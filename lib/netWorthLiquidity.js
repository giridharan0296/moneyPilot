// ----------------------------------------------------------------------------
// netWorthLiquidity — how quickly the assets could be turned into cash.
//
//   cash        Cash & Bank
//   accessible  can be sold or broken within days: market investments, fixed
//               deposits, gold and precious metals
//   locked      hard or slow to get at: property, vehicles, EPF, money lent,
//               anything uncategorised
//
// Works from the per-category totals the net-worth summary already has, so the
// tiers always add up to total assets.
// ----------------------------------------------------------------------------

const LIQUIDITY_TIERS = [
  { id: 'cash', label: 'Cash now', color: '#10b981' },
  { id: 'accessible', label: 'Can sell in days', color: '#6366f1' },
  { id: 'locked', label: 'Locked', color: '#f59e0b' },
];

const ACCESSIBLE = new Set(['investments', 'fixed', 'gold']);

/**
 * @param {Array<{id: string, value: number}>} assetsByCategory
 * @param {number} epfTotal  EPF sits in the Investments category but is locked
 * @param {number} pledgedGold  gold pledged for a loan is still yours, but
 *   can't be sold until the loan is closed: locked
 */
export function liquidityTiers(assetsByCategory, epfTotal = 0, pledgedGold = 0) {
  const sums = { cash: 0, accessible: 0, locked: 0 };
  for (const row of assetsByCategory ?? []) {
    const value = Number(row.value) || 0;
    if (value <= 0) continue;
    if (row.id === 'cash') sums.cash += value;
    else if (ACCESSIBLE.has(row.id)) sums.accessible += value;
    else sums.locked += value;
  }
  // EPF is counted inside Investments; move it to locked (never below zero).
  const epf = Math.min(Math.max(Number(epfTotal) || 0, 0), sums.accessible);
  sums.accessible -= epf;
  sums.locked += epf;
  const pledged = Math.min(Math.max(Number(pledgedGold) || 0, 0), sums.accessible);
  sums.accessible -= pledged;
  sums.locked += pledged;

  const total = sums.cash + sums.accessible + sums.locked;
  const tiers = LIQUIDITY_TIERS.map((t) => ({
    ...t,
    value: sums[t.id],
    percent: total > 0 ? (sums[t.id] / total) * 100 : 0,
  }));
  return { tiers, total, reachable: sums.cash + sums.accessible };
}

/**
 * Average monthly spending over the last `windowDays` days (default 90), in
 * base currency. `amountOf(tx)` returns a row's base amount. 0 when there is
 * no spending in the window.
 */
export function averageMonthlySpend(expenses, amountOf, now = new Date(), windowDays = 90) {
  const to = now.getTime();
  const from = to - windowDays * 86400000;
  let total = 0;
  for (const tx of expenses ?? []) {
    const t = Date.parse(tx?.createdAt);
    if (!Number.isFinite(t) || t < from || t > to) continue;
    total += amountOf(tx);
  }
  return total / (windowDays / 30);
}

/** How many months of spending the reachable money covers; null if unknown. */
export function monthsOfCover(reachable, monthlySpend) {
  if (!(monthlySpend > 0) || !(reachable >= 0)) return null;
  return reachable / monthlySpend;
}
