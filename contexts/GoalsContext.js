// ----------------------------------------------------------------------------
// GoalsContext — savings and spending-cap goals.
//
// A Goal is a user-defined target: either
//   - save toward a specific amount (linked to one or more Net Worth assets), or
//   - cap spending in one or more expense categories over a timeframe.
//
// The context stores the RULES (Goal objects) and exposes CRUD helpers. The
// actual progress numbers are computed on-demand via `computeGoalProgress`
// from `lib/goals.js` so the values always reflect the latest transactions
// and NetWorth data, not a stale snapshot.
// ----------------------------------------------------------------------------

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { blockWrites, readStoredJson, writeStored } from '../lib/safeStorage';

import { STORAGE_KEYS } from '../constants';
import { useNetWorth } from './NetWorthContext';
import { goalCountMode, goalSetAsideByAccount, migrateGoalAccountLinks, removeGoalEntryBalanced } from '../lib/goals';
import { prefixedId } from '../lib/ids';

const GoalsContext = createContext(null);

function normalizeEntries(entries) {
  if (!Array.isArray(entries)) return [];
  return entries
    .filter((e) => (e?.type === 'add' || e?.type === 'take')
      && Number(e.amount) > 0
      && Number.isFinite(Date.parse(e.date)))
    .map((e) => ({
      id: e.id ?? prefixedId('gent'),
      type: e.type,
      amount: Number(e.amount),
      accountId: e.accountId ?? null,
      date: e.date,
      ...(e.note ? { note: String(e.note) } : {}),
    }));
}

function normalize(g) {
  const target = Number(g.targetAmount);
  const kind = g.kind === 'spend_cap' ? 'spend_cap' : 'save';
  // Pin the count mode once, so a goal made before modes existed keeps
  // counting its linked accounts (see goalCountMode).
  const countMode = kind === 'save' ? goalCountMode({ ...g, kind }) : undefined;
  return {
    id:                g.id ?? prefixedId('goal'),
    name:              (g.name ?? '').trim(),
    emoji:             g.emoji ?? '🎯',
    icon:              g.icon ?? null,
    kind,
    targetAmount:      Number.isFinite(target) && target > 0 ? target : 0,
    deadline:          g.deadline ?? null,
    linkedAssetIds:    Array.isArray(g.linkedAssetIds)    ? g.linkedAssetIds    : [],
    linkedAccountIds:  Array.isArray(g.linkedAccountIds)  ? g.linkedAccountIds  : [],
    linkedCategoryIds: Array.isArray(g.linkedCategoryIds) ? g.linkedCategoryIds : [],
    startDate:         g.startDate ?? null,
    createdAt:         g.createdAt ?? new Date().toISOString(),
    active:            g.active !== false,
    ...(kind === 'save' ? {
      countMode,
      allowExtra: countMode === 'linked' ? g.allowExtra === true : false,
      entries: normalizeEntries(g.entries),
    } : {}),
  };
}

export function GoalsProvider({ children }) {
  const [goals, setGoals] = useState([]);
  const [ready, setReady] = useState(false);

  // deleteGoal must hand back the removed goal (for the undo toast). Reading
  // it inside a setState updater is unreliable — React may defer the updater
  // until after we return — so read the latest list from a ref instead.
  const goalsRef = useRef(goals);
  goalsRef.current = goals;

  useEffect(() => {
    (async () => {
      try {
        const raw = await readStoredJson(STORAGE_KEYS.goals);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) throw new Error('expected an array');
          if (Array.isArray(parsed)) setGoals(parsed.map(normalize));
        }
      } catch (e) {
        console.warn('Failed to load goals:', e);
        blockWrites(STORAGE_KEYS.goals);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  // Goals saved before linkedAccountIds pointed at an account's Net Worth
  // mirror asset, which the sync replaces (new id) after a negative balance.
  // Move those links to the account itself. Runs again after a restore; a
  // no-op once every goal is migrated. Links whose mirror is already gone
  // cannot be traced back to an account and stay as they are.
  const { assets: netWorthAssets, ready: netWorthReady } = useNetWorth();
  useEffect(() => {
    if (!ready || !netWorthReady) return;
    setGoals((prev) => {
      const next = prev.map((g) => migrateGoalAccountLinks(g, netWorthAssets));
      return next.some((g, i) => g !== prev[i]) ? next : prev;
    });
  }, [ready, netWorthReady, netWorthAssets]);

  useEffect(() => {
    if (!ready) return;
    writeStored(STORAGE_KEYS.goals, JSON.stringify(goals)).catch((e) =>
      console.warn('Save goals failed:', e),
    );
  }, [goals, ready]);

  const addGoal = useCallback((values) => {
    const item = normalize(values);
    if (!item.name || item.targetAmount <= 0) return { ok: false, reason: 'invalid' };
    setGoals((prev) => [item, ...prev]);
    return { ok: true, goal: item };
  }, []);

  const updateGoal = useCallback((id, patch) => {
    setGoals((prev) =>
      prev.map((g) => (g.id === id ? normalize({ ...g, ...patch, id }) : g)),
    );
  }, []);

  const deleteGoal = useCallback((id) => {
    const removed = goalsRef.current.find((g) => g.id === id) ?? null;
    if (removed) {
      goalsRef.current = goalsRef.current.filter((g) => g.id !== id);
      setGoals((prev) => prev.filter((g) => g.id !== id));
    }
    return removed;
  }, []);

  const restoreGoal = useCallback((goal) => {
    if (!goal?.id) return;
    setGoals((prev) => {
      if (prev.some((g) => g.id === goal.id)) return prev;
      return [goal, ...prev];
    });
  }, []);

  // Money added to / taken out of a goal. It never moves between accounts:
  // the account keeps its balance and this money is set aside within it.
  // Returns the saved entry (for undo) or null.
  const addGoalEntry = useCallback((goalId, { type, amount, accountId, date, note }) => {
    const [entry] = normalizeEntries([{
      type, amount, accountId, note, date: date ?? new Date().toISOString(),
    }]);
    if (!entry) return null;
    setGoals((prev) => prev.map((g) => (g.id === goalId ? { ...g, entries: [...(g.entries ?? []), entry] } : g)));
    return entry;
  }, []);

  // Removing an add also trims take-outs it paid for (lib/goals.js).
  const removeGoalEntry = useCallback((goalId, entryId) => {
    setGoals((prev) => prev.map((g) => (g.id === goalId
      ? { ...g, entries: removeGoalEntryBalanced(g.entries ?? [], entryId).entries }
      : g)));
  }, []);

  // Goal done: free every amount it holds (one take-out per account) and
  // archive it. Returns the take-out entries.
  const releaseGoal = useCallback((goalId, note = 'Goal done') => {
    const goal = goalsRef.current.find((g) => g.id === goalId);
    if (!goal) return [];
    const date = new Date().toISOString();
    const takes = normalizeEntries([...goalSetAsideByAccount(goal)].map(([accountId, amount]) => ({
      type: 'take', amount, accountId, date, note,
    })));
    setGoals((prev) => prev.map((g) => (g.id === goalId
      ? { ...g, active: false, entries: [...(g.entries ?? []), ...takes] }
      : g)));
    return takes;
  }, []);

  const setGoalActive = useCallback((id, active) => {
    setGoals((prev) =>
      prev.map((g) => (g.id === id ? { ...g, active } : g)),
    );
  }, []);

  // Clear-on-missing (see PortfolioContext.restoreState).
  const restoreState = useCallback((payload) => {
    if (!payload) return;
    setGoals(Array.isArray(payload.goals) ? payload.goals.map(normalize) : []);
  }, []);

  const value = useMemo(
    () => ({
      ready,
      goals,
      addGoal,
      updateGoal,
      deleteGoal,
      restoreGoal,
      setGoalActive,
      addGoalEntry,
      removeGoalEntry,
      releaseGoal,
      restoreState,
    }),
    [ready, goals, addGoal, updateGoal, deleteGoal, restoreGoal, setGoalActive,
      addGoalEntry, removeGoalEntry, releaseGoal, restoreState],
  );

  return (
    <GoalsContext.Provider value={value}>{children}</GoalsContext.Provider>
  );
}

export function useGoals() {
  const ctx = useContext(GoalsContext);
  if (!ctx) throw new Error('useGoals must be used within <GoalsProvider>');
  return ctx;
}
