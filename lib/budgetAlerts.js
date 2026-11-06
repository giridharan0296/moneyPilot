// ----------------------------------------------------------------------------
// budgetAlerts — notify once when a budget reaches 80% and again at 100%.
//
// Pure. `fired` is a map of "budgetId|periodStart|level" -> true, kept by the
// caller, so each level fires once per budget period and never repeats.
// ----------------------------------------------------------------------------

import { computeProgress, currentPeriodRange } from './budget';

export const WARN_AT = 80;
export const OVER_AT = 100;
const KEEP_DAYS = 420;

function periodKey(budget, now) {
  const { start } = currentPeriodRange(budget.period, now);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
}

function levelFor(percent) {
  if (percent >= OVER_AT) return 'over';
  if (percent >= WARN_AT) return 'warn';
  return null;
}

/**
 * @param budgets           active budgets
 * @param expensesInBase    expenses with `amount` in base currency
 * @param fired             previous map (not modified)
 * @param nameOf(budget)    display name, e.g. "Food"
 * @param money(n)          formats an amount for the message
 * @param silent            true = remember what is already reached, notify nothing
 * @returns { alerts: [{ key, level, title, body }], fired }
 */
export function evaluateBudgetAlerts({
  budgets = [],
  expensesInBase = [],
  fired = {},
  nameOf = (b) => b.label ?? 'Budget',
  money = (n) => String(Math.round(n)),
  now = new Date(),
  silent = false,
}) {
  const next = { ...fired };
  const alerts = [];

  for (const budget of budgets) {
    if (!budget || budget.active === false) continue;
    const { percent, spent } = computeProgress(budget, expensesInBase, now);
    const level = levelFor(percent);
    if (!level) continue;
    const pk = periodKey(budget, now);
    const warnKey = `${budget.id}|${pk}|warn`;
    const overKey = `${budget.id}|${pk}|over`;
    const key = level === 'over' ? overKey : warnKey;
    if (next[key]) continue;

    // Reaching 100% also covers 80%, so crossing both at once sends one alert.
    next[warnKey] = true;
    if (level === 'over') next[overKey] = true;
    if (silent) continue;

    const name = nameOf(budget);
    alerts.push({
      key,
      level,
      title: level === 'over' ? `${name} budget is over` : `${name} budget is at ${Math.floor(percent)}%`,
      body: level === 'over'
        ? `You have spent ${money(spent)} of ${money(Number(budget.amount) || 0)}.`
        : `${money(spent)} of ${money(Number(budget.amount) || 0)} spent so far this ${budget.period === 'weekly' ? 'week' : budget.period === 'yearly' ? 'year' : 'month'}.`,
    });
  }

  // Forget old periods so the map stays small.
  const cutoff = now.getTime() - KEEP_DAYS * 86400000;
  for (const key of Object.keys(next)) {
    const stamp = Date.parse(key.split('|')[1]);
    if (Number.isFinite(stamp) && stamp < cutoff) delete next[key];
  }
  return { alerts, fired: next };
}
