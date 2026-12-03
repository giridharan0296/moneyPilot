// ----------------------------------------------------------------------------
// investmentsPage — the numbers behind Wealth › Investments (one page for
// value, allocation, risk, holdings and contributions). Pure: tested without
// React.
// ----------------------------------------------------------------------------

import { baseAmountOf } from './currency';
import { MARKET_CATEGORY_IDS } from './marketAllocation';

/** Today's move across holdings that have a day change, or null. */
export function todayChangeOf(holdings = []) {
  let sum = 0;
  let known = 0;
  for (const h of holdings) {
    const pct = Number(h?.dayChangePct);
    const value = Number(h?.currentValue);
    if (h?.dayChangePct == null || !Number.isFinite(pct) || !Number.isFinite(value) || pct <= -100) continue;
    sum += value - value / (1 + pct / 100);
    known += 1;
  }
  return known > 0 ? sum : null;
}

export const HOLDING_SORTS = [
  { id: 'value', label: 'By value' },
  { id: 'gain', label: 'By gain' },
  { id: 'name', label: 'By name' },
];

const gainPct = (h) => {
  const invested = Number(h?.investedValue) || 0;
  return invested > 0 ? (Number(h?.pnl) || 0) / invested : 0;
};

/** Holdings for one broker (or all), sorted. */
export function holdingsForView(holdings = [], { broker = null, sort = 'value', labelOf = (h) => h?.name || h?.symbol || '' } = {}) {
  const list = broker ? holdings.filter((h) => h.broker === broker) : [...holdings];
  if (sort === 'gain') list.sort((a, b) => gainPct(b) - gainPct(a));
  else if (sort === 'name') list.sort((a, b) => String(labelOf(a)).localeCompare(String(labelOf(b))));
  else list.sort((a, b) => (Number(b.currentValue) || 0) - (Number(a.currentValue) || 0));
  return list;
}

/** Brokers that hold something, biggest first: [{ broker, value }]. */
export function holdingBrokers(holdings = []) {
  const byBroker = new Map();
  for (const h of holdings) {
    if (!h?.broker) continue;
    byBroker.set(h.broker, (byBroker.get(h.broker) ?? 0) + (Number(h.currentValue) || 0));
  }
  return [...byBroker.entries()].map(([broker, value]) => ({ broker, value })).sort((a, b) => b.value - a.value);
}

/**
 * Investments with no market price (FD, PPF, gold, bonds…), grouped by
 * sub-category (else category): what you put in. Market categories (stocks,
 * funds, ETFs) are valued in Holdings instead.
 * Returns [{ key, label, categoryLabel, total, count, categoryId, subCategoryId }] biggest first.
 */
export function unpricedGroups(investments = [], categories = [], { fxRates, baseCurrency } = {}) {
  const catById = new Map(categories.map((c) => [c.id, c]));
  const groups = new Map();
  for (const tx of investments) {
    if (!tx || tx.historicalOnly) continue;
    if (MARKET_CATEGORY_IDS.includes(tx.categoryId)) continue;
    const cat = catById.get(tx.categoryId);
    const sub = tx.subCategoryId ? cat?.subCategories?.find((s) => s.id === tx.subCategoryId) : null;
    const key = `${tx.categoryId ?? 'none'}:${sub ? sub.id : ''}`;
    const row = groups.get(key) ?? {
      key,
      categoryId: tx.categoryId ?? null,
      subCategoryId: sub?.id ?? null,
      label: sub?.label ?? cat?.label ?? 'Other investments',
      categoryLabel: cat?.label ?? '',
      total: 0,
      count: 0,
    };
    row.total += Number(baseAmountOf(tx, fxRates, baseCurrency, 'amount')) || 0;
    row.count += 1;
    groups.set(key, row);
  }
  return [...groups.values()].filter((g) => g.total > 0).sort((a, b) => b.total - a.total);
}

/**
 * Allocation rows for the "Where it's invested" card. With targets, each row
 * carries its target and how far over or under it is.
 */
export function allocationRows(currentRows = [], driftRows = []) {
  const driftById = new Map(driftRows.map((d) => [d.categoryId, d]));
  const rows = currentRows.map((r) => {
    const d = driftById.get(r.categoryId);
    return {
      categoryId: r.categoryId,
      label: r.label,
      color: r.color,
      value: r.value,
      percent: r.percent,
      targetPercent: d ? d.targetPercent : null,
      driftValue: d ? d.driftValue : 0,
      action: d ? d.action : null,
    };
  });
  // A target for something you don't hold yet still shows (all under).
  for (const d of driftRows) {
    if (rows.some((r) => r.categoryId === d.categoryId)) continue;
    rows.push({
      categoryId: d.categoryId, label: d.label, color: d.color, value: 0, percent: 0,
      targetPercent: d.targetPercent, driftValue: d.driftValue, action: d.action,
    });
  }
  const offTarget = rows.some((r) => r.action === 'over' || r.action === 'under');
  return { rows, hasTargets: driftRows.length > 0, offTarget };
}

/** Repeating investment rules: running first by next date, then paused. */
export function sipSummary(rules = [], nextDateOf = () => null) {
  const sips = rules.filter((r) => r?.type === 'investment');
  const running = sips.filter((r) => r.active)
    .map((r) => ({ rule: r, next: nextDateOf(r) }))
    .sort((a, b) => (a.next?.getTime?.() ?? Infinity) - (b.next?.getTime?.() ?? Infinity));
  const paused = sips.filter((r) => !r.active).map((r) => ({ rule: r, next: null }));
  const perMonth = { daily: 30, weekly: 52 / 12, monthly: 1, quarterly: 1 / 3, half_yearly: 1 / 6, yearly: 1 / 12 };
  const monthly = running.reduce((s, { rule }) => s + (Number(rule.amountInBase ?? rule.amount) || 0) * (perMonth[rule.frequency] ?? 1), 0);
  return { running, paused, monthly };
}
