// ----------------------------------------------------------------------------
// dueReminders — works out which "this is due soon" notifications to schedule.
//
// Pure: takes the app's data and the user's settings, returns a list of
// { id, at, title, body }. lib/reminders.js turns that list into scheduled
// local notifications.
//
// Sources
//   bills      recurring expense / investment rules, pending planned payments
//              that go out, and monthly loan EMIs (loans you owe)
//   renewals   active insurance policies by renewal date
//
// Each reminder fires at 09:00 local time, `daysBefore` days ahead of the due
// date (0 = the day itself). Phones cap how many local notifications can be
// pending (iOS: 64), so only the nearest `max` are returned.
// ----------------------------------------------------------------------------

import { nextOccurrenceAfter, upcomingOccurrence } from './recurring';

const NOTIFY_HOUR = 9;
const ID_PREFIX = 'due:';

export const DUE_ID_PREFIX = ID_PREFIX;

function atNine(date, daysBefore) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysBefore, NOTIFY_HOUR, 0, 0, 0);
}

function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function parseDay(value) {
  if (!value) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function whenText(due, daysBefore) {
  if (daysBefore === 0) return 'today';
  if (daysBefore === 1) return 'tomorrow';
  return `on ${due.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
}

function money(amount, symbol, show) {
  const n = Number(amount);
  if (!show || !Number.isFinite(n) || n <= 0) return '';
  return `${symbol}${Math.round(n).toLocaleString('en-IN')} `;
}

/** Next EMI date on or after `from` for a monthly loan, or null. */
export function nextEmiDate(loan, from) {
  const raw = Number(loan?.emiDayOfMonth);
  if (!(raw >= 1)) return null;
  const day = Math.min(31, Math.floor(raw));
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  for (let i = 0; i < 2; i += 1) {
    const y = start.getFullYear();
    const m = start.getMonth() + i;
    const dim = new Date(y, m + 1, 0).getDate();
    const candidate = new Date(y, m, Math.min(day, dim));
    if (candidate >= start) return candidate;
  }
  return null;
}

export function buildDueReminders({
  rules = [],
  planned = [],
  loans = [],
  policies = [],
  prefs,
  now = new Date(),
  horizonDays = 45,
  max = 40,
  currencySymbol = '₹',
  showAmounts = true,
}) {
  const out = [];
  const horizonEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate() + horizonDays);

  const add = (id, due, daysBefore, title, body) => {
    if (!due || due > horizonEnd) return;
    const at = atNine(due, daysBefore);
    if (at <= now) return; // that moment has already passed
    out.push({ id: `${ID_PREFIX}${id}:${dayKey(due)}`, at, title, body });
  };

  if (prefs?.billsEnabled) {
    const before = prefs.billsDaysBefore ?? 1;

    for (const rule of rules) {
      if (rule?.active === false || (rule.type !== 'expense' && rule.type !== 'investment')) continue;
      let due = upcomingOccurrence(rule, now);
      for (let i = 0; due && i < 2; i += 1) {
        const label = rule.note?.trim() || 'Recurring payment';
        add(`rule:${rule.id}`, due, before, label,
          `${money(rule.amount, currencySymbol, showAmounts)}due ${whenText(due, before)}.`.replace(/\s+/g, ' ').trim());
        due = nextOccurrenceAfter(rule, due);
      }
    }

    for (const item of planned) {
      if (item?.status !== 'pending' || (item.type !== 'expense' && item.type !== 'investment')) continue;
      const due = parseDay(item.dueDate);
      if (!due || due < new Date(now.getFullYear(), now.getMonth(), now.getDate())) continue;
      add(`planned:${item.id}`, due, before, item.note?.trim() || 'Planned payment',
        `${money(item.amount, currencySymbol, showAmounts)}due ${whenText(due, before)}.`.replace(/\s+/g, ' ').trim());
    }

    for (const loan of loans) {
      if (loan?.status !== 'active' || loan.direction !== 'owed_by_me') continue;
      // Pay at the end: nothing monthly; remind before the pay-back date
      // instead (a week ahead, to renew or close).
      if (loan.method === 'pay_at_end') {
        // A full timestamp (local day saved as UTC), not a YYYY-MM-DD day.
        const by = loan.repayByDate ? new Date(loan.repayByDate) : null;
        const end = by && !Number.isNaN(by.getTime())
          ? new Date(by.getFullYear(), by.getMonth(), by.getDate()) : null;
        if (end && end >=new Date(now.getFullYear(), now.getMonth(), now.getDate())) {
          add(`loanend:${loan.id}`, end, 7, `Loan ends: ${loan.name ?? 'Loan'}`,
            `Renew or close it ${whenText(end, 7)}.`);
        }
        continue;
      }
      if (!(Number(loan.emiAmount) > 0)) continue;
      const due = nextEmiDate(loan, now);
      add(`emi:${loan.id}`, due, before, `EMI: ${loan.name ?? 'Loan'}`,
        `${money(loan.emiAmount, currencySymbol, showAmounts)}due ${whenText(due, before)}.`.replace(/\s+/g, ' ').trim());
    }
  }

  if (prefs?.renewalsEnabled) {
    const before = prefs.renewalDaysBefore ?? 7;
    for (const policy of policies) {
      if (policy?.active === false) continue;
      const due = parseDay(policy.renewalDate);
      add(`policy:${policy.id}`, due, before, `Renewal: ${policy.name ?? 'Insurance policy'}`,
        `${money(policy.premiumAmount, currencySymbol, showAmounts)}premium due ${whenText(due, before)}.`.replace(/\s+/g, ' ').trim());
    }
  }

  out.sort((a, b) => a.at - b.at);
  return out.slice(0, max);
}
