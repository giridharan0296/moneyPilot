// Pure rules for the More tab's "Quick access" row (no storage, no React).

export const MAX_PINS = 4;
export const DEFAULT_PINS = ['Reports', 'CashFlow', 'RecurringTransactions', 'PlannedPayments'];

/** Saved pins as a clean list of routes: strings only, no repeats, at most MAX_PINS. */
export function sanitizePins(raw) {
  if (!Array.isArray(raw)) return null;
  const seen = new Set();
  const out = [];
  for (const route of raw) {
    if (typeof route !== 'string' || !route || seen.has(route)) continue;
    seen.add(route);
    out.push(route);
    if (out.length >= MAX_PINS) break;
  }
  return out;
}

/** Add or remove one route. Pinning into a full row is refused, not silently replaced. */
export function togglePin(pins, route) {
  const current = pins ?? [];
  if (current.includes(route)) {
    return { ok: true, pinned: false, pins: current.filter((r) => r !== route) };
  }
  if (current.length >= MAX_PINS) return { ok: false, reason: 'full', pins: current };
  return { ok: true, pinned: true, pins: [...current, route] };
}

/**
 * The items to show in the row, in pin order. Routes that no longer exist
 * (a feature was removed or switched off) are skipped.
 */
export function resolvePins(pins, items) {
  const byRoute = new Map(items.map((item) => [item.route, item]));
  return (pins ?? []).map((route) => byRoute.get(route)).filter(Boolean);
}
