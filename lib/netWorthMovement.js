// ----------------------------------------------------------------------------
// netWorthMovement — "what moved my net worth?" for the current month period.
//
// Takes the daily snapshots plus what is on screen now and works out:
//   delta          change in net worth since the baseline snapshot
//   assetsDelta    change in total assets
//   liabilitiesDelta   change in total liabilities (more debt = positive)
//   saved          income minus expenses in the window (estimate of money added)
//   growth         delta - saved: everything else (market moves, revaluations,
//                  debt paid from savings, ...). An estimate, labelled as such.
//   movers         category-level changes, biggest first. Needs snapshots that
//                  recorded categories, which only exist from now on.
// ----------------------------------------------------------------------------

import { baseAmountOf } from './currency';
import { monthPeriodContaining } from './periodCalc';

function timeOf(iso) {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

/**
 * The snapshot to compare against: the last one before the month period
 * started, or (new install) the first one inside it. fromPriorMonth says
 * which, so the UI can say "this month" or "since <date>".
 */
export function pickBaseline(history, now = new Date(), monthStartDay = 1) {
  if (!Array.isArray(history) || history.length === 0) return null;
  const monthStart = monthPeriodContaining(now, monthStartDay).start.getTime();
  let before = null;
  for (const point of history) {
    const t = timeOf(point?.at);
    if (t == null) continue;
    if (t < monthStart) before = point;
    else break;
  }
  if (before) return { point: before, fromPriorMonth: true };
  const first = history.find((p) => {
    const t = timeOf(p?.at);
    return t != null && t >= monthStart;
  });
  return first ? { point: first, fromPriorMonth: false } : null;
}

function sumFlow(list, from, to, fxRates, baseCurrency) {
  let total = 0;
  for (const tx of list ?? []) {
    const t = timeOf(tx?.createdAt);
    if (t == null || t < from || t > to) continue;
    total += baseAmountOf(tx, fxRates, baseCurrency, 'amount');
  }
  return total;
}

// [{ id, label, emoji, value }] -> Map(id -> value)
function toMap(rows) {
  return new Map((rows ?? []).map((r) => [r.id, Number(r.value) || 0]));
}

/**
 * Category changes between a snapshot's stored { id: value } map and the
 * current rows. `sign` is +1 for assets and -1 for liabilities, so every mover
 * is expressed as its effect on net worth (paying down a loan is positive).
 */
export function categoryMovers(before, currentRows, sign, meta = {}) {
  if (!before || typeof before !== 'object') return [];
  const now = toMap(currentRows);
  const ids = new Set([...Object.keys(before), ...now.keys()]);
  const out = [];
  for (const id of ids) {
    const diff = (now.get(id) ?? 0) - (Number(before[id]) || 0);
    if (Math.abs(diff) < 1) continue;
    const row = (currentRows ?? []).find((r) => r.id === id);
    out.push({
      id: `${sign > 0 ? 'a' : 'l'}:${id}`,
      kind: sign > 0 ? 'asset' : 'liability',
      label: row?.label ?? meta[id]?.label ?? id,
      emoji: row?.emoji ?? meta[id]?.emoji ?? '',
      effect: diff * sign,
    });
  }
  return out;
}

export function buildMovement({
  history,
  summary,
  income = [],
  expenses = [],
  fxRates,
  baseCurrency,
  assetMeta = {},
  liabilityMeta = {},
  now = new Date(),
  monthStartDay = 1,
}) {
  const baseline = pickBaseline(history, now, monthStartDay);
  if (!baseline) return null;
  const { point, fromPriorMonth } = baseline;

  const delta = (Number(summary.netWorth) || 0) - (Number(point.netWorth) || 0);
  const assetsDelta = (Number(summary.totalAssets) || 0) - (Number(point.totalAssets) || 0);
  const liabilitiesDelta = (Number(summary.totalLiabilities) || 0) - (Number(point.totalLiabilities) || 0);

  const from = timeOf(point.at);
  const to = now.getTime();
  const saved = sumFlow(income, from, to, fxRates, baseCurrency)
    - sumFlow(expenses, from, to, fxRates, baseCurrency);

  const movers = [
    ...categoryMovers(point.assetsByCategory, summary.assetsByCategory, +1, assetMeta),
    ...categoryMovers(point.liabilitiesByCategory, summary.liabilitiesByCategory, -1, liabilityMeta),
  ].sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));

  const startNetWorth = Number(point.netWorth) || 0;
  return {
    since: point.at,
    fromPriorMonth,
    delta,
    percent: startNetWorth !== 0 ? (delta / Math.abs(startNetWorth)) * 100 : null,
    assetsDelta,
    liabilitiesDelta,
    saved,
    growth: delta - saved,
    movers,
    hasCategoryDetail: Boolean(point.assetsByCategory || point.liabilitiesByCategory),
  };
}
