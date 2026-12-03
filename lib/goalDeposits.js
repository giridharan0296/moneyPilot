// ----------------------------------------------------------------------------
// goalDeposits — "Add money" on a savings goal.
//
// A goal's progress is the value of its linked Net Worth assets, so adding
// money means moving it into a bank account behind one of those assets: an
// ordinary transfer between accounts. Assets with no account behind them (EPF,
// a flat) cannot receive a transfer, and transfers cannot cross currencies.
// ----------------------------------------------------------------------------

const currencyOf = (account, baseCurrency) => String(account?.currency ?? baseCurrency).toUpperCase();

/** Accounts money can go into for this goal. */
export function goalDepositTargets(goal, assets, accounts) {
  if (goal?.kind !== 'save' || goal.active === false) return [];
  const linked = new Set(goal.linkedAssetIds ?? []);
  const seen = new Set();
  const targets = [];
  // Accounts linked directly (see lib/goals.js linkedAccountIds).
  for (const accountId of goal.linkedAccountIds ?? []) {
    const account = (accounts ?? []).find((item) => item.id === accountId);
    if (!account || seen.has(account.id)) continue;
    seen.add(account.id);
    targets.push(account);
  }
  for (const asset of assets ?? []) {
    if (!linked.has(asset.id) || !asset.linkedAccountId || seen.has(asset.linkedAccountId)) continue;
    const account = (accounts ?? []).find((item) => item.id === asset.linkedAccountId);
    if (!account) continue;
    seen.add(account.id);
    targets.push(account);
  }
  return targets;
}

/** Accounts money can come from: any other account in the same currency. */
export function goalDepositSources(target, accounts, baseCurrency) {
  if (!target) return [];
  const currency = currencyOf(target, baseCurrency);
  return (accounts ?? []).filter(
    (account) => account.id !== target.id && currencyOf(account, baseCurrency) === currency,
  );
}

/** Parses typed money such as "12,500.50". Null unless it is above zero. */
export function parseDepositAmount(text) {
  const value = Number(String(text ?? '').replace(/,/g, '').trim());
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** The addTransfer payload for a deposit. */
export function buildGoalDeposit({ goal, amount, fromAccountId, toAccountId, now = new Date() }) {
  return {
    kind: 'internal_transfer',
    amount,
    accountId: fromAccountId,
    targetAccountId: toAccountId,
    note: `Added to ${goal.name}`,
    createdAt: now.toISOString(),
  };
}
