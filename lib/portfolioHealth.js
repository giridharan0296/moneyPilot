// ----------------------------------------------------------------------------
// portfolioHealth — the checks on Wealth › Health, one line each.
//
// Every check uses a rule the app already has (allocation targets, EMI and
// card-use levels, months of cover, policy renewal dates, stale hand-kept
// values), so each status can be explained. No overall score.
//
//   status  'warn'  needs a look (counted)
//           'ok'    fine
//           'info'  worth knowing, not a problem (not counted)
// Pure: tested without React.
// ----------------------------------------------------------------------------

import { goldLoanCheck } from './goldPledge';
import { renewalStatus } from './insurancePolicies';

export const COVER_LOW_MONTHS = 3;
// A borrowed loan at this rate or above costs more than almost anything the
// money could earn, so paying it back first is the obvious move.
export const COSTLY_LOAN_PCT = 20;
export const COVER_GOOD_MONTHS = 6;

const LEVEL = {
  low: { status: 'ok', label: 'Healthy' },
  watch: { status: 'warn', label: 'Watch' },
  high: { status: 'warn', label: 'High' },
};

/** The policy renewing soonest (overdue first), or null. */
export function nextRenewal(policies = [], now = new Date()) {
  let best = null;
  for (const p of policies) {
    if (!p || p.active === false) continue;
    const r = renewalStatus(p.renewalDate, now);
    if (!r) continue;
    const order = r.kind === 'overdue' ? -r.days : r.days;
    if (!best || order < best.order) best = { policy: p, status: r, order };
  }
  return best;
}

/** The dearest active loan you owe at COSTLY_LOAN_PCT or more, or null. */
export function costliestLoan(loans = []) {
  let best = null;
  for (const l of loans) {
    if (!l || l.status === 'closed' || l.direction !== 'owed_by_me') continue;
    const rate = Number(l.ratePct);
    const owed = Number(l.currentOutstanding) || 0;
    if (!(rate >= COSTLY_LOAN_PCT) || owed <= 0) continue;
    if (!best || rate > best.rate) {
      const monthly = l.method === 'interest_only' && Number(l.emiAmount) > 0
        ? Number(l.emiAmount)
        : Math.round((owed * rate) / 1200);
      best = { loan: l, rate, monthlyInterest: monthly };
    }
  }
  return best;
}

/**
 * @param {object} p
 * @param {{hasTargets:boolean, offTarget:boolean, rows:Array}} [p.allocation]
 * @param {number|null} [p.coverMonths]
 * @param {{pct:number, level:string}|null} [p.debt]
 * @param {{pct:number, level:string}|null} [p.cardUse]
 * @param {Array} [p.policies]
 * @param {number} [p.staleCount]
 * @param {(n:number)=>string} [p.fmt]  money formatter
 * @returns {{ checks: Array<{key,label,detail,status,statusLabel}>, attention: number }}
 */
export function buildHealthChecks({
  allocation = null, coverMonths = null, debt = null, cardUse = null,
  policies = [], staleCount = 0, loans = [], assets = [], fmt = (n) => String(Math.round(n)), now = new Date(),
} = {}) {
  const checks = [];

  if (allocation && allocation.rows?.length) {
    if (!allocation.hasTargets) {
      checks.push({ key: 'allocation', label: 'Allocation', detail: 'Set targets to check your mix', status: 'info', statusLabel: 'No targets' });
    } else if (allocation.offTarget) {
      const worst = [...allocation.rows]
        .filter((r) => r.action === 'over' || r.action === 'under')
        .sort((a, b) => Math.abs(b.driftValue) - Math.abs(a.driftValue))[0];
      checks.push({
        key: 'allocation',
        label: 'Allocation',
        detail: worst ? `${worst.label} ${fmt(Math.abs(worst.driftValue))} ${worst.action} target` : 'Away from your targets',
        status: 'warn',
        statusLabel: 'Off target',
      });
    } else {
      checks.push({ key: 'allocation', label: 'Allocation', detail: 'Close to your targets', status: 'ok', statusLabel: 'On target' });
    }
  }

  if (coverMonths != null && Number.isFinite(coverMonths)) {
    const low = coverMonths < COVER_LOW_MONTHS;
    checks.push({
      key: 'cover',
      label: 'Emergency cover',
      detail: `${coverMonths.toFixed(1)} months of spending`,
      status: low ? 'warn' : 'ok',
      statusLabel: low ? 'Low' : (coverMonths >= COVER_GOOD_MONTHS ? 'Good' : 'Okay'),
    });
  }

  if (debt) {
    const l = LEVEL[debt.level] ?? LEVEL.low;
    checks.push({ key: 'debt', label: 'EMI load', detail: `${Math.round(debt.pct)}% of income`, status: l.status, statusLabel: l.label });
  }
  if (cardUse) {
    const l = LEVEL[cardUse.level] ?? LEVEL.low;
    checks.push({ key: 'cards', label: 'Card use', detail: `${Math.round(cardUse.pct)}% of limits`, status: l.status, statusLabel: l.label });
  }

  const costly = costliestLoan(loans);
  if (costly) {
    const rate = Math.round(costly.rate * 10) / 10;
    checks.push({
      key: 'costly_loan',
      label: 'Costly loan',
      detail: `${costly.loan.name} costs ${rate}% a year. Paying it back first saves ${fmt(costly.monthlyInterest)} a month`,
      status: 'warn',
      statusLabel: `${rate}%`,
      loanId: costly.loan.id,
    });
  }

  // Gold loans: near the lender's limit of the gold's value, or ending soon.
  const gold = goldLoanCheck(loans, assets, now);
  if (gold) checks.push(gold);

  const renewal = nextRenewal(policies, now);
  if (renewal) {
    const { policy, status } = renewal;
    const name = policy.name || 'A policy';
    if (status.kind === 'overdue') {
      checks.push({ key: 'insurance', label: 'Insurance', detail: `${name} renewal is ${status.days} day${status.days === 1 ? '' : 's'} late`, status: 'warn', statusLabel: 'Overdue' });
    } else if (status.kind === 'soon') {
      checks.push({
        key: 'insurance',
        label: 'Insurance',
        detail: status.days === 0 ? `${name} renews today` : `${name} renews in ${status.days} day${status.days === 1 ? '' : 's'}`,
        status: 'info',
        statusLabel: 'Due soon',
      });
    } else {
      checks.push({ key: 'insurance', label: 'Insurance', detail: `Next renewal ${status.label}`, status: 'ok', statusLabel: 'Up to date' });
    }
  }

  if (staleCount > 0) {
    checks.push({
      key: 'stale',
      label: 'Values to update',
      detail: `${staleCount} value${staleCount === 1 ? '' : 's'} not updated in 6 months`,
      status: 'warn',
      statusLabel: 'Update',
    });
  }

  return { checks, attention: checks.filter((c) => c.status === 'warn').length };
}

/** "2 things to look at", "Nothing to look at". */
export function attentionTitle(n) {
  if (!n) return 'All looks fine';
  return `${n} thing${n === 1 ? '' : 's'} to look at`;
}
