// ----------------------------------------------------------------------------
// goals.js — pure helpers for savings / spending goals.
//
// Goal shape:
//   {
//     id,
//     name,               // "House down payment", "Emergency fund"
//     emoji,              // "🏠", "🚨"
//     icon,               // line icon name; see GOAL_ICONS
//     targetAmount,       // number ≥ 0
//     deadline,           // ISO string | null
//     kind,               // 'save' — accumulate money toward a target
//                         // 'spend_cap' — stay under a total spend
//     // Sources for progress computation. At least ONE must be set.
//     linkedAccountIds,   // Settings account ids whose balance counts toward
//                         //   progress. Stored by ACCOUNT, not by the Net
//                         //   Worth mirror asset: the sync deletes that asset
//                         //   while the balance is negative and re-creates it
//                         //   with a new id, which used to orphan the goal.
//     linkedAssetIds,     // other Net Worth asset ids (FD, EPF, a flat…)
//     linkedCategoryIds,  // for spend_cap: expense category ids to sum
//     startDate,          // ISO string | null — for spend_cap, the "reset"
//                         //   anchor. For save, when the goal started
//                         //   (used to compute expected/actual pace).
//     createdAt,
//     active,             // false → archived, hidden from main list
//     countMode,          // save goals: 'added' (default) | 'linked'
//                         //   added  — progress is the money the user adds
//                         //            (entries). It stays in the account it
//                         //            came from, set aside for the goal.
//                         //   linked — progress is the whole balance of the
//                         //            linked accounts / assets.
//     allowExtra,         // linked goals: entries count on top of the links
//     entries,            // [{ id, type: 'add'|'take', amount, accountId,
//                         //    date, note? }] — base currency
//   }
//
// Progress computation:
//   - kind='save', added:  current = money added − money taken out.
//   - kind='save', linked: current = sum(value of linkedAssetIds) + the current
//                  mirror asset of each linkedAccountId (0 while overdrawn),
//                  plus the entries when allowExtra is on.
//                  progress = current / targetAmount.
//                  status: 'ahead' (≥100%), 'on_track' (≥ elapsed%),
//                          'behind' otherwise.
//   - kind='spend_cap': current = sum(expenses in linkedCategoryIds
//                                     since startDate, up to now).
//                       progress = current / targetAmount.
//                       status: 'safe' (<80%), 'warn' (<100%), 'over' (≥100%).
// ----------------------------------------------------------------------------

import { baseAmountOf } from './currency';

export const KINDS = ['save', 'spend_cap'];
export const COUNT_MODES = ['added', 'linked'];

// How a save goal counts money. Goals saved before count modes existed were
// always linked to accounts / assets, so a goal with links reads as linked.
export function goalCountMode(goal) {
  if (goal?.kind !== 'save') return null;
  if (COUNT_MODES.includes(goal.countMode)) return goal.countMode;
  const hasLinks = (goal.linkedAccountIds ?? []).length > 0 || (goal.linkedAssetIds ?? []).length > 0;
  return hasLinks ? 'linked' : 'added';
}

// Entries count for 'added' goals, and for 'linked' goals with allowExtra.
export function goalCountsEntries(goal) {
  const mode = goalCountMode(goal);
  return mode === 'added' || (mode === 'linked' && goal.allowExtra === true);
}

const entryAmount = (e) => {
  const n = Number(e?.amount);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Money added minus money taken out (never below zero). */
export function goalAddedTotal(goal) {
  let total = 0;
  for (const e of goal?.entries ?? []) {
    if (e.type === 'add') total += entryAmount(e);
    else if (e.type === 'take') total -= entryAmount(e);
  }
  return Math.max(0, total);
}

/** accountId -> money this goal has set aside there. */
export function goalSetAsideByAccount(goal) {
  const out = new Map();
  for (const e of goal?.entries ?? []) {
    if (!e.accountId) continue;
    const sign = e.type === 'add' ? 1 : e.type === 'take' ? -1 : 0;
    out.set(e.accountId, (out.get(e.accountId) ?? 0) + sign * entryAmount(e));
  }
  for (const [id, v] of out) if (v <= 0.0001) out.delete(id);
  return out;
}

/** accountId -> money set aside there across every save goal. */
export function setAsideByAccount(goals = []) {
  const out = new Map();
  for (const g of goals) {
    if (g?.kind !== 'save') continue;
    for (const [id, v] of goalSetAsideByAccount(g)) out.set(id, (out.get(id) ?? 0) + v);
  }
  return out;
}

/** Free money in an account: its balance minus what goals have set aside. */
export function freeInAccount(accountId, balances, setAside) {
  const balance = Number(balances?.get?.(accountId)) || 0;
  return balance - (setAside?.get?.(accountId) ?? 0);
}

/**
 * Accounts where this goal has money set aside but the account now holds
 * less than all goals have set aside there. [{ accountId, setAside, balance, short }]
 */
export function goalShortAccounts(goal, balances, setAside) {
  const out = [];
  for (const [accountId] of goalSetAsideByAccount(goal)) {
    const total = setAside?.get?.(accountId) ?? 0;
    const balance = Math.max(0, Number(balances?.get?.(accountId)) || 0);
    if (total - balance > 0.5) out.push({ accountId, setAside: total, balance, short: total - balance });
  }
  return out;
}

/**
 * Checks one add / take-out before it is saved. Returns an error message or null.
 *   add:  amount must fit in the account's free money
 *   take: amount must not exceed what this goal holds in that account
 */
export function goalEntryError({ type, amount, accountId, goal, free = 0 }) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return 'Enter an amount above zero.';
  if (!accountId) return type === 'add' ? 'Choose the account the money comes from.' : 'Choose the account to free it in.';
  if (type === 'add' && n > free + 0.0001) {
    return free > 0 ? 'That is more than this account has free.' : 'This account has no free money to set aside.';
  }
  if (type === 'take') {
    const held = goalSetAsideByAccount(goal).get(accountId) ?? 0;
    if (n > held + 0.0001) return 'That is more than this goal holds in this account.';
  }
  return null;
}

/**
 * Remove one entry, keeping every account's ledger whole. Removing an add can
 * leave later take-outs larger than what remains in that account; left alone
 * they would quietly eat the next money added (add 1,000, take 400, remove
 * the add, add 1,000 again: 600). Take-outs in that account are trimmed,
 * newest first, until it is back to zero.
 * Returns { entries, trimmed: [{ id, amount, accountId, removed }] }.
 */
export function removeGoalEntryBalanced(entries = [], entryId) {
  const kept = entries.filter((e) => e.id !== entryId);
  const removed = entries.find((e) => e.id === entryId);
  const trimmed = [];
  if (!removed || removed.type !== 'add' || !removed.accountId) return { entries: kept, trimmed };
  const accountId = removed.accountId;
  let net = 0;
  for (const e of kept) {
    if (e.accountId !== accountId) continue;
    net += e.type === 'add' ? entryAmount(e) : e.type === 'take' ? -entryAmount(e) : 0;
  }
  if (net >= -0.0001) return { entries: kept, trimmed };
  let excess = -net;
  const takes = kept
    .filter((e) => e.accountId === accountId && e.type === 'take')
    .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  const change = new Map();
  for (const t of takes) {
    if (excess <= 0.0001) break;
    const amount = entryAmount(t);
    const cut = Math.min(amount, excess);
    excess -= cut;
    const left = Math.round((amount - cut) * 100) / 100;
    change.set(t.id, left);
    trimmed.push({ id: t.id, amount: cut, accountId, removed: left <= 0 });
  }
  const out = [];
  for (const e of kept) {
    if (!change.has(e.id)) { out.push(e); continue; }
    const left = change.get(e.id);
    if (left > 0) out.push({ ...e, amount: left });
  }
  return { entries: out, trimmed };
}

/** Net money added per calendar month for the last `months` months, oldest first. */
export function goalMonthlyAdded(goal, months = 6, now = new Date()) {
  const out = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
    let net = 0;
    for (const e of goal?.entries ?? []) {
      const t = Date.parse(e.date);
      if (!Number.isFinite(t) || t < start.getTime() || t >= end.getTime()) continue;
      net += e.type === 'add' ? entryAmount(e) : e.type === 'take' ? -entryAmount(e) : 0;
    }
    out.push({ start, net });
  }
  return out;
}

// Line icons offered for a goal. `emoji` is kept beside the icon for plain-text
// places and so goals saved before icons existed map onto one.
export const GOAL_ICONS = [
  { name: 'target', emoji: '🎯', label: 'Target' },
  { name: 'shield', emoji: '🚨', label: 'Emergency' },
  { name: 'home', emoji: '🏠', label: 'Home' },
  { name: 'plane', emoji: '✈️', label: 'Travel' },
  { name: 'graduation-cap', emoji: '🎓', label: 'Education' },
  { name: 'car', emoji: '🚗', label: 'Car' },
  { name: 'gem', emoji: '💍', label: 'Wedding' },
  { name: 'smartphone', emoji: '📱', label: 'Gadget' },
  { name: 'coins', emoji: '💰', label: 'Savings' },
  { name: 'receipt', emoji: '🧾', label: 'Bills' },
  { name: 'sun', emoji: '🌴', label: 'Retirement' },
  { name: 'heart', emoji: '🏥', label: 'Medical' },
];

// The default goal icon was a flag; goals saved with it now show the target.
const RETIRED_GOAL_ICONS = { flag: 'target' };

/** The goal's line icon, or null for an emoji with no matching icon. */
export function goalIconName(goal) {
  if (goal?.icon) return RETIRED_GOAL_ICONS[goal.icon] ?? goal.icon;
  return GOAL_ICONS.find((item) => item.emoji === goal?.emoji)?.name ?? null;
}

// Goal dates arrive as full ISO strings (the pickers keep the clock time of
// when they were opened) or, from imports/backups, bare 'YYYY-MM-DD'. A bare
// date is read as LOCAL midnight — new Date('2026-10-01') is UTC midnight,
// which is still Sep 30 for anyone west of Greenwich. Unparseable → null.
export function parseGoalDate(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const d = bare
    ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3]))
    : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
// Average month length, so a 365-day runway is 12 months (not 12.17).
const DAYS_PER_MONTH = 30.4375;

// Compute progress for a single goal against current NetWorth + expense data.
// `assets` / `expenses` must already be in the base currency (see
// goalInputsInBase) — the target is a base-currency number.
export function computeGoalProgress(goal, { assets = [], expenses = [], accounts = null } = {}, now = new Date()) {
  const target = Number(goal.targetAmount) || 0;
  const linkedAssetIds    = new Set(goal.linkedAssetIds ?? []);
  const linkedAccountIds  = new Set(goal.linkedAccountIds ?? []);
  const linkedCategoryIds = new Set(goal.linkedCategoryIds ?? []);
  const deadline = parseGoalDate(goal.deadline);

  let current = 0;
  // Linked assets that no longer exist in Net Worth (deleted after the goal
  // was made). They contribute 0, so the UI needs a way to say why.
  let staleLinks = 0;

  const mode = goalCountMode(goal);
  if (goal.kind === 'save' && mode === 'added') {
    current = goalAddedTotal(goal);
  } else if (goal.kind === 'save') {
    const seen = new Set();
    for (const a of assets) {
      if (linkedAssetIds.has(a.id)) {
        current += Number(a.value) || 0;
        seen.add(a.id);
      }
    }
    staleLinks = linkedAssetIds.size - seen.size;
    // Accounts: whatever mirror asset exists right now, found by account id.
    // No mirror (balance at or below zero) simply counts 0; only an account
    // that was deleted from Settings is a broken link.
    const accountIds = accounts ? new Set(accounts.map((acc) => acc.id)) : null;
    for (const accountId of linkedAccountIds) {
      if (accountIds && !accountIds.has(accountId)) {
        staleLinks += 1;
        continue;
      }
      for (const a of assets) {
        if (a.linkedAccountId === accountId && !seen.has(a.id)) {
          current += Number(a.value) || 0;
          seen.add(a.id);
        }
      }
    }
    if (goal.allowExtra === true) current += goalAddedTotal(goal);
  } else if (goal.kind === 'spend_cap') {
    // A cap conceptually lives inside a window [startDate, deadline], both
    // days inclusive. Pickers keep the clock time of when they were opened,
    // so compare against the whole start day / whole deadline day — otherwise
    // spend earlier on the start day, or later on the deadline day, is dropped.
    const start = parseGoalDate(goal.startDate);
    const windowStart = start ? startOfDay(start).getTime() : null;
    const windowEnd   = deadline ? endOfDay(deadline).getTime() : null;
    for (const e of expenses) {
      if (!linkedCategoryIds.has(e.categoryId)) continue;
      const when = new Date(e.createdAt).getTime();
      if (Number.isNaN(when)) continue;
      if (windowStart != null && when < windowStart) continue;
      if (windowEnd   != null && when > windowEnd)   continue;
      current += Number(e.amount) || 0;
    }
  }

  // Return the TRUE ratio here. Clamping at 1.5 broke goalsSummary's
  // "worst cap" ranking — a cap at 400% and one at 300% both resolved
  // to 1.5, so which one surfaced was arbitrary. The progress-bar UI
  // clamps for display; the ranking logic wants the honest number.
  const percent = target > 0 ? current / target : 0;
  const remaining = Math.max(target - current, 0);

  // Elapsed fraction from startDate → deadline (used to grade "save" goals).
  let elapsedFraction = null;
  if (deadline) {
    const start = parseGoalDate(goal.startDate) ?? parseGoalDate(goal.createdAt);
    if (start && deadline > start) {
      const total = deadline - start;
      const so_far = Math.max(0, Math.min(total, now - start));
      elapsedFraction = so_far / total;
    }
  }

  let status;
  if (goal.kind === 'save') {
    if (percent >= 1)        status = 'complete';
    else if (elapsedFraction != null && percent >= elapsedFraction) status = 'on_track';
    else if (elapsedFraction == null && percent > 0)                status = 'in_progress';
    else if (mode === 'added' && current <= 0)                       status = 'not_started';
    else                                                            status = 'behind';
  } else {
    if (percent >= 1)        status = 'over';
    else if (percent >= 0.8) status = 'warn';
    else                     status = 'safe';
  }

  // Whole calendar days until the deadline (0 = today, negative = past). The
  // stored deadline carries a clock time, so subtracting instants would be
  // off by one depending on the hour the app is opened.
  let daysLeft = null;
  if (deadline) {
    daysLeft = Math.round((startOfDay(deadline) - startOfDay(now)) / DAY_MS);
  }

  // Monthly amount required to hit target by deadline. Only meaningful for
  // 'save' goals with a deadline that's in the future. Under a month to go
  // the whole remainder is due, so the figure never exceeds what is left.
  let monthlyNeeded = null;
  if (goal.kind === 'save' && deadline && daysLeft != null && daysLeft > 0) {
    const months = Math.max(daysLeft / DAYS_PER_MONTH, 1);
    monthlyNeeded = remaining / months;
  }

  return {
    current,
    target,
    percent,
    remaining,
    status,
    daysLeft,
    monthlyNeeded,
    elapsedFraction,
    staleLinks,
  };
}

// Validation for the date fields of the goal form (null when fine). A cap's
// window must not end before it starts, and a NEW goal can't already be over.
export function goalDateError({ kind, startDate, deadline, isNew = false }, now = new Date()) {
  const end = parseGoalDate(deadline);
  if (!end) return null;
  if (isNew && startOfDay(end) < startOfDay(now)) {
    return 'That deadline has already passed. Pick today or a later date.';
  }
  if (kind === 'spend_cap') {
    const start = parseGoalDate(startDate);
    if (start && startOfDay(end) < startOfDay(start)) {
      return 'The deadline must be on or after the start date.';
    }
  }
  return null;
}

// Assets / expenses with their face amounts rewritten to base currency (via
// the frozen *InBase snapshot, else the current rate). Goal targets are base
// currency, so every caller of computeGoalProgress feeds it these.
export function goalInputsInBase({ assets = [], expenses = [] } = {}, fxRates, baseCurrency) {
  return {
    assets: assets.map((a) => ({ ...a, value: baseAmountOf(a, fxRates, baseCurrency, 'value') })),
    expenses: expenses.map((e) => ({ ...e, amount: baseAmountOf(e, fxRates, baseCurrency, 'amount') })),
  };
}

// Summary across all active goals — used by the Dashboard strip.
export function goalsSummary(goals, { assets = [], expenses = [] } = {}, now = new Date()) {
  const active = (goals ?? []).filter((g) => g.active !== false);
  if (active.length === 0) return null;
  let closestSave = null;
  let worstCap    = null;
  for (const g of active) {
    const p = computeGoalProgress(g, { assets, expenses }, now);
    if (g.kind === 'save' && p.percent < 1) {
      if (!closestSave || p.percent > closestSave.percent) {
        closestSave = { goal: g, ...p };
      }
    } else if (g.kind === 'spend_cap') {
      // A cap whose window has closed can no longer be acted on — don't let
      // it sit on Home as "at risk" until the user archives it by hand.
      if (p.daysLeft != null && p.daysLeft < 0) continue;
      if (!worstCap || p.percent > worstCap.percent) {
        worstCap = { goal: g, ...p };
      }
    }
  }
  return { count: active.length, closestSave, worstCap };
}

/** Asset ids already linked to save goals (optionally excluding one goal while editing). */
export function buildClaimedAssetIdSet(goals = [], { excludeGoalId = null } = {}) {
  const claimed = new Set();
  for (const g of goals) {
    if (goalCountMode(g) !== 'linked') continue;
    if (excludeGoalId && g.id === excludeGoalId) continue;
    for (const id of g.linkedAssetIds ?? []) {
      if (id) claimed.add(id);
    }
  }
  return claimed;
}

export function filterAssetsForGoalPicker(assets = [], goals = [], { excludeGoalId = null } = {}) {
  const claimed = buildClaimedAssetIdSet(goals, { excludeGoalId });
  return assets.filter((a) => !claimed.has(a.id));
}

/**
 * Moves links that point at an account's mirror asset over to the account
 * itself (goals made before linkedAccountIds existed). Returns the same goal
 * object when nothing changes, so callers can skip a state update.
 */
export function migrateGoalAccountLinks(goal, assets = []) {
  if (!goal || goal.kind !== 'save') return goal;
  const assetIds = goal.linkedAssetIds ?? [];
  const accountIds = new Set(goal.linkedAccountIds ?? []);
  const keep = [];
  let moved = false;
  for (const id of assetIds) {
    const accountId = assets.find((a) => a.id === id)?.linkedAccountId;
    if (accountId) {
      accountIds.add(accountId);
      moved = true;
    } else {
      keep.push(id);
    }
  }
  if (!moved) return goal;
  return { ...goal, linkedAssetIds: keep, linkedAccountIds: [...accountIds] };
}

/** Net Worth asset id mirrored from a Settings account ledger, if any. */
export function assetIdForLinkedAccount(assets = [], accountId) {
  if (!accountId) return null;
  return assets.find((a) => a.linkedAccountId === accountId)?.id ?? null;
}

export function isAccountClaimedByGoal(accountId, assets = [], goals = [], { excludeGoalId = null } = {}) {
  const claimedDirectly = goals.some((g) => goalCountMode(g) === 'linked'
    && (!excludeGoalId || g.id !== excludeGoalId)
    && (g.linkedAccountIds ?? []).includes(accountId));
  if (claimedDirectly) return true;
  const assetId = assetIdForLinkedAccount(assets, accountId);
  if (!assetId) return false;
  return buildClaimedAssetIdSet(goals, { excludeGoalId }).has(assetId);
}

export function filterAccountsForGoalPicker(accounts = [], assets = [], goals = [], opts = {}) {
  return accounts.filter((acc) => !isAccountClaimedByGoal(acc.id, assets, goals, opts));
}

/** Save-goal assets that are not already mirrored from an account. */
export function filterOtherAssetsForGoalPicker(assets = [], goals = [], opts = {}) {
  return filterAssetsForGoalPicker(assets, goals, opts).filter((a) => !a.linkedAccountId);
}

/** Short tag for asset chips in the save-goal picker (Stock / MF / Cash). */
export function assetPickerTag(asset) {
  if (asset?.portfolioInstrumentKind === 'mutual_fund') return 'MF';
  if (asset?.portfolioInstrumentKind === 'stock') return 'Stock';
  if (asset?.categoryId === 'cash' || asset?.linkedAccountId) return 'Cash';
  return null;
}
