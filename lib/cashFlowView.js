// ----------------------------------------------------------------------------
// cashFlowView — turns a projectCashFlow() result into the wording shown on
// the Cash flow forecast screen. Pure, so the "lowest point" rules are tested
// without rendering anything.
// ----------------------------------------------------------------------------

import { natureMeta } from './nature';

function sameDay(a, b) {
  return a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
}

/** Display name of a forecast event. Loans keep their "<name> EMI" label. */
export function cashEventTitle(event) {
  const note = event.note?.trim();
  if (event.source === 'loan') return event.categoryLabel ?? note ?? 'Loan EMI';
  return note || event.categoryLabel || '(no note)';
}

function sourceLabel(event) {
  if (event.source === 'planned') return event.overdue ? 'Planned, overdue, counted today' : 'Planned payment';
  if (event.source === 'loan') return 'Loan';
  return 'Recurring';
}

/** The small line under an event: where it comes from, its nature, lowest point. */
export function cashEventMeta(event, isLowest = false) {
  return [
    sourceLabel(event),
    event.nature ? natureMeta(event.nature).label : '',
    isLowest ? 'lowest point' : '',
  ].filter(Boolean).join(' · ');
}

/**
 * Index of the event that brings the balance to its lowest point, or -1 when
 * the balance never drops below today's or the low falls on a day with no
 * dated event (a typical-spending drip).
 */
export function findLowestEventIndex(events, summary) {
  if (!(summary.minBalance < summary.startBalance)) return -1;
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (sameDay(event.date, summary.minBalanceDate)
      && Math.abs(event.balanceAfter - summary.minBalance) < 0.5) return i;
  }
  return -1;
}

/** "On 15 Dec, after Rent", for the line under the lowest-balance figure. */
export function lowestBalanceCaption(summary, events, lowestIndex, formatDay) {
  if (!(summary.minBalance < summary.startBalance)) return 'Today. Nothing ahead takes it lower.';
  const day = `On ${formatDay(summary.minBalanceDate)}`;
  return lowestIndex >= 0 ? `${day}, after ${cashEventTitle(events[lowestIndex])}` : day;
}
