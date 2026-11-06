// Minimum-balance rule for an account. A bank account that must stay above a
// set amount (to avoid charges) stores it as `minBalance`; no rule is null.

/** A positive number, or null when there is no rule. */
export function normalizeMinBalance(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Is the balance under the account's minimum? */
export function isBelowMinimum(balance, minBalance) {
  const min = normalizeMinBalance(minBalance);
  const b = Number(balance);
  return min != null && Number.isFinite(b) && b < min;
}

/**
 * Would spending `spend` take the account under its minimum? Returns
 * { breach, after, min }. Already being under the minimum does not count as a
 * new breach unless this spend makes it worse, so the warning only appears
 * for the entry being made.
 */
export function checkSpendAgainstMinimum({ balance, minBalance, spend }) {
  const min = normalizeMinBalance(minBalance);
  const b = Number(balance);
  const s = Number(spend);
  if (min == null || !Number.isFinite(b) || !Number.isFinite(s) || s <= 0) {
    return { breach: false, after: Number.isFinite(b) ? b : null, min };
  }
  const after = b - s;
  return { breach: after < min, after, min };
}
