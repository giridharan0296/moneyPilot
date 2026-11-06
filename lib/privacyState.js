// ----------------------------------------------------------------------------
// privacyState — the "hide amounts" switch, kept in plain memory so the money
// formatters can read it without importing storage or React.
//
// Persistence and the React hook live in lib/privacy.js.
// ----------------------------------------------------------------------------

export const MASKED_AMOUNT = '••••';

let hidden = false;
const listeners = new Set();

export function areAmountsHidden() {
  return hidden;
}

export function setAmountsHiddenState(value) {
  const next = value === true;
  if (next === hidden) return;
  hidden = next;
  listeners.forEach((listener) => listener(hidden));
}

export function subscribeAmountsHidden(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
