// ----------------------------------------------------------------------------
// staleValues — flags typed-in values that have quietly gone out of date.
//
// Only values the user keeps by hand count. Anything the app keeps current
// itself (linked to an account, synced from the portfolio, an open gold chit,
// a property that grows by an estimate) is never stale.
// ----------------------------------------------------------------------------

export const NOTICE_AFTER_DAYS = 30;
export const STALE_AFTER_DAYS = 180;

const DAY = 86400000;

export function isHandKept(item) {
  if (!item) return false;
  if (item.linkedAccountId || item.linkedPortfolioSync || item.chitOpen) return false;
  if (item.valuationMethod === 'real_estate_growth') return false;
  return true;
}

function ageText(days) {
  if (days < 60) return `${days} days ago`;
  const months = Math.floor(days / 30.44);
  if (months < 12) return `${months} months ago`;
  const years = Math.floor(months / 12);
  const rest = months % 12;
  return rest === 0 ? `${years} year${years === 1 ? '' : 's'} ago` : `${years}y ${rest}m ago`;
}

/**
 * { days, text, stale } for a hand-kept item old enough to mention, otherwise
 * null. `stale` is true once it is older than STALE_AFTER_DAYS.
 */
export function valueFreshness(item, now = new Date()) {
  if (!isHandKept(item)) return null;
  const stamp = Date.parse(item.updatedAt ?? item.createdAt);
  if (!Number.isFinite(stamp)) return null;
  const days = Math.floor((now.getTime() - stamp) / DAY);
  if (days < NOTICE_AFTER_DAYS) return null;
  return { days, text: `Updated ${ageText(days)}`, stale: days >= STALE_AFTER_DAYS };
}

/** How many of these items are stale. */
export function countStale(items, now = new Date()) {
  let n = 0;
  for (const item of items ?? []) if (valueFreshness(item, now)?.stale) n += 1;
  return n;
}
