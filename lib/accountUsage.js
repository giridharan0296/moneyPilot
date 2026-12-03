// ----------------------------------------------------------------------------
// accountUsage — what still points at an account, so deleting it never
// silently orphans entries, repeating rules, loans or goal money.
// Pure: tested without React.
// ----------------------------------------------------------------------------

import { goalCountMode, goalSetAsideByAccount } from './goals';

export function accountUsage(accountId, {
  income = [], expenses = [], investments = [], transfers = [],
  rules = [], planned = [], loans = [], goals = [],
} = {}) {
  const hits = (list, ...fields) => list.filter((x) => fields.some((f) => x?.[f] === accountId)).length;
  let setAside = 0;
  const linkedGoals = [];
  for (const g of goals) {
    // Archived goals can still hold money from before archiving freed it.
    setAside += goalSetAsideByAccount(g).get(accountId) ?? 0;
    if (g.active === false) continue;
    if (goalCountMode(g) === 'linked' && (g.linkedAccountIds ?? []).includes(accountId)) linkedGoals.push(g.name);
  }
  return {
    entries: hits(income, 'accountId') + hits(expenses, 'accountId') + hits(investments, 'accountId'),
    transfers: hits(transfers, 'accountId', 'targetAccountId'),
    rules: hits(rules, 'accountId', 'targetAccountId'),
    planned: hits(planned, 'accountId'),
    loans: hits(loans, 'disbursementAccountId', 'paymentAccountId'),
    setAside,
    linkedGoals,
  };
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One line per thing attached, or [] when the account is unused. */
export function accountUsageLines(usage, formatMoney = (n) => String(n)) {
  if (!usage) return [];
  const lines = [];
  if (usage.entries) lines.push(plural(usage.entries, 'entry', 'entries'));
  if (usage.transfers) lines.push(plural(usage.transfers, 'transfer'));
  if (usage.rules) lines.push(plural(usage.rules, 'repeating rule'));
  if (usage.planned) lines.push(plural(usage.planned, 'planned payment'));
  if (usage.loans) lines.push(plural(usage.loans, 'loan'));
  if (usage.setAside > 0) lines.push(`${formatMoney(usage.setAside)} set aside for goals`);
  if (usage.linkedGoals.length) lines.push(`linked to ${usage.linkedGoals.join(', ')}`);
  return lines;
}
