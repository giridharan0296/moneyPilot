// ----------------------------------------------------------------------------
// loanRates — interest the way a lender says it.
//
// Loans store one number, ratePct (% a year). Private lenders rarely quote
// that, so the loan form lets you enter any of:
//
//   month_amount   ₹ a month (a fixed amount on the amount owed)
//   pct_month      % a month
//   pct_year       % a year
//   per_lakh       ₹ per lakh a month ("2.5 rupee vatti" = ₹2,500 per lakh)
//
// and shows the others. ₹ a month needs the amount owed to turn into a rate.
// Pure: tested without React.
// ----------------------------------------------------------------------------

export const RATE_UNITS = [
  { id: 'month_amount', label: '₹ a month' },
  { id: 'pct_month', label: '% a month' },
  { id: 'pct_year', label: '% a year' },
  { id: 'per_lakh', label: '₹ per lakh a month' },
];

const LAKH = 100000;

const finite = (n) => (n == null || n === '' ? NaN : Number(n));

/**
 * % a year from what the lender quoted. `principal` is needed for
 * 'month_amount'. NaN when it can't be worked out.
 */
export function annualRateFromQuote(unit, value, principal) {
  const v = finite(value);
  if (!Number.isFinite(v) || v < 0) return NaN;
  switch (unit) {
    case 'pct_year': return v;
    case 'pct_month': return v * 12;
    case 'per_lakh': return (v / LAKH) * 100 * 12;
    case 'month_amount': {
      const P = Number(principal) || 0;
      if (P <= 0) return NaN;
      return (v / P) * 100 * 12;
    }
    default: return NaN;
  }
}

/** The quote in `unit` for a yearly rate (the reverse of annualRateFromQuote). */
export function quoteFromAnnualRate(unit, ratePct, principal) {
  const r = finite(ratePct);
  if (!Number.isFinite(r) || r < 0) return NaN;
  switch (unit) {
    case 'pct_year': return r;
    case 'pct_month': return r / 12;
    case 'per_lakh': return (r / 12 / 100) * LAKH;
    case 'month_amount': {
      const P = Number(principal) || 0;
      return P > 0 ? (r / 12 / 100) * P : NaN;
    }
    default: return NaN;
  }
}

/** Monthly interest on `balance` at `ratePct` % a year, to the rupee. */
export function monthlyInterestOn(balance, ratePct) {
  const B = Math.max(0, Number(balance) || 0);
  const r = Number(ratePct) || 0;
  return Math.round((B * r) / 1200);
}

const trim = (n, places) => {
  const f = 10 ** places;
  return String(Math.round(n * f) / f);
};

/**
 * Every way to say a rate, for showing under the field:
 *   { pctYear, pctMonth, perLakh, monthAmount }  (numbers; monthAmount null
 *   without a principal)
 * plus `text`: "2.5% a month · 30% a year · ₹2,500 per lakh".
 */
export function rateViews(ratePct, principal, fmt = (n) => `₹${Math.round(n)}`) {
  const r = finite(ratePct);
  if (!Number.isFinite(r) || r < 0) return null;
  const pctMonth = r / 12;
  const perLakh = (pctMonth / 100) * LAKH;
  const P = Number(principal) || 0;
  const monthAmount = P > 0 ? monthlyInterestOn(P, r) : null;
  return {
    pctYear: r,
    pctMonth,
    perLakh,
    monthAmount,
    text: `${trim(pctMonth, 2)}% a month · ${trim(r, 2)}% a year · ${fmt(perLakh)} per lakh`,
  };
}

/** "30" → "30", 29.3333 → "29.33" — for showing a rate. */
export function formatRate(n, places = 2) {
  const v = Number(n);
  return Number.isFinite(v) ? trim(v, places) : '';
}

/**
 * For a loan where you know the payment, not the rate: the flat rate and the
 * real (reducing) rate that `emi` a month for `months` repays `principal` at.
 * Returns null when the payments don't even cover the principal.
 *   { totalPaid, totalInterest, flatPct, reducingPct }
 */
export function ratesFromPayment(principal, emi, months) {
  const P = Number(principal) || 0;
  const E = Number(emi) || 0;
  const N = Math.round(Number(months) || 0);
  if (P <= 0 || E <= 0 || N <= 0) return null;
  const totalPaid = E * N;
  const totalInterest = totalPaid - P;
  if (totalInterest < 0) return null;
  const flatPct = (totalInterest / P / (N / 12)) * 100;
  // Reducing rate: solve EMI = P·r(1+r)^N / ((1+r)^N − 1) for r by bisection.
  let reducingPct = 0;
  if (totalInterest > 0) {
    const emiAt = (r) => (P * r * (1 + r) ** N) / ((1 + r) ** N - 1);
    let lo = 0;
    let hi = 1; // 100% a month
    for (let i = 0; i < 80; i += 1) {
      const mid = (lo + hi) / 2;
      if (emiAt(mid) < E) lo = mid; else hi = mid;
    }
    reducingPct = ((lo + hi) / 2) * 1200;
  }
  return { totalPaid, totalInterest, flatPct, reducingPct };
}
