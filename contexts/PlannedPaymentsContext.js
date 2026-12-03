// ----------------------------------------------------------------------------
// PlannedPaymentsContext — one-off dated receivables / payments.
//
// Planned items never create transactions by themselves. They feed the cash-
// flow forecast, and `markDone` books the real transaction (deterministic id
// `plan_<id>`, so a repeat can never double-book) and closes the plan. Lives
// INSIDE TransactionsProvider and SettingsProvider for that reason.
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
import { blockWrites, isWriteBlocked, readStoredJson, writeStored } from '../lib/safeStorage';

import { STORAGE_KEYS } from '../constants';
import { getTxStore } from '../lib/db';
import { isEmptyPlan, planDiff } from '../lib/txRows';
import { prefixedId } from '../lib/ids';
import { dayKeyOf, normalizePlanned, transactionFromPlanned } from '../lib/plannedPayments';
import { useSettings } from './SettingsContext';
import { useTransactions } from './TransactionsContext';

const PlannedPaymentsContext = createContext(null);

export function PlannedPaymentsProvider({ children }) {
  const [items, setItems] = useState([]);
  const [ready, setReady] = useState(false);
  const { accounts, baseCurrency, fxRates } = useSettings();
  const { addTransaction, deleteTransaction } = useTransactions();

  // Handlers must answer synchronously (a state updater may run later), so
  // they read the list from a ref.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // ---- Storage -------------------------------------------------------------
  //
  // Planned payments live in SQLite next to transactions (one row each, see
  // lib/txStore.js). If SQLite is off or cannot open, the JSON list is used.
  // `storeRef`      the SQLite store, or null in JSON mode
  // `persistedRef`  the list last written, to work out which rows changed;
  //                 null means "unknown, rewrite everything".
  const storeRef = useRef(null);
  const persistedRef = useRef([]);
  const latestRef = useRef([]);

  const readJsonList = async (options) => {
    const raw = await readStoredJson(STORAGE_KEYS.planned_payments, options);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error('expected an array');
    return parsed.map(normalizePlanned).filter(Boolean);
  };

  useEffect(() => {
    (async () => {
      let store = null;
      try {
        store = await getTxStore();
        // First run on SQLite: move the old JSON list in, once. The JSON key
        // is left as a backup. An unreadable list throws, which drops us into
        // JSON mode so nothing is lost or overwritten.
        if (store && !(await store.hasImportedPlanned())) {
          const legacy = await readJsonList({ blockOnCorrupt: true });
          if (isWriteBlocked(STORAGE_KEYS.planned_payments)) throw new Error('legacy planned payments unreadable');
          await store.importPlannedLegacy(legacy);
        }
      } catch (e) {
        console.warn('Planned payments: SQLite setup failed, using JSON storage:', e);
        store = null;
      }

      try {
        if (store) {
          const stored = (await store.loadPlanned()).map(normalizePlanned).filter(Boolean);
          persistedRef.current = stored;
          storeRef.current = store;
          setItems(stored);
        } else {
          setItems(await readJsonList());
        }
      } catch (e) {
        console.warn('Failed to load planned payments:', e);
        blockWrites(STORAGE_KEYS.planned_payments);
      } finally {
        setReady(true);
      }
    })();
  }, []);

  // SQLite: write only the rows that changed; if a write fails, rewrite the
  // whole list once so the database cannot stay behind the screen.
  useEffect(() => {
    if (!ready) return;
    const store = storeRef.current;
    if (!store) {
      writeStored(STORAGE_KEYS.planned_payments, JSON.stringify(items))
        .catch((e) => console.warn('Save planned payments failed:', e));
      return;
    }
    const before = persistedRef.current;
    persistedRef.current = items;
    latestRef.current = items;
    const write = before == null
      ? store.syncPlanned(items)
      : (() => {
        const plan = planDiff(before, items);
        return isEmptyPlan(plan) ? null : store.applyPlannedDiff(plan);
      })();
    if (!write) return;
    write.catch((e) => {
      console.warn('Save planned payments failed:', e);
      persistedRef.current = null;
      const latest = latestRef.current;
      store.syncPlanned(latest)
        .then(() => { if (persistedRef.current === null) persistedRef.current = latest; })
        .catch((e2) => console.warn('Resync planned payments failed:', e2));
    });
  }, [items, ready]);

  const addPlanned = useCallback((values) => {
    const item = normalizePlanned({
      ...values,
      dueDate: dayKeyOf(values?.dueDate),
      id: prefixedId('plan'),
      status: 'pending',
      createdAt: new Date().toISOString(),
    });
    if (!item || !item.categoryId || !item.accountId) return null;
    setItems((prev) => [item, ...prev]);
    return item;
  }, []);

  const updatePlanned = useCallback((id, patch) => {
    const current = itemsRef.current.find((p) => p.id === id);
    if (!current) return false;
    const next = normalizePlanned({
      ...current,
      ...patch,
      dueDate: patch?.dueDate ? dayKeyOf(patch.dueDate) : current.dueDate,
      id,
    });
    if (!next) return false;
    setItems((prev) => prev.map((p) => (p.id === id ? next : p)));
    return true;
  }, []);

  const deletePlanned = useCallback((id) => {
    const removed = itemsRef.current.find((p) => p.id === id) ?? null;
    if (removed) {
      itemsRef.current = itemsRef.current.filter((p) => p.id !== id);
      setItems((prev) => prev.filter((p) => p.id !== id));
    }
    return removed;
  }, []);

  // Undo for delete: same id comes back.
  const restorePlanned = useCallback((item) => {
    const clean = normalizePlanned(item);
    if (!clean) return;
    setItems((prev) => (prev.some((p) => p.id === clean.id) ? prev : [clean, ...prev]));
  }, []);

  // Book the real transaction and close the plan. `amount` overrides the
  // planned figure. Returns { ok, reason?, missingCurrency? }.
  const markDone = useCallback((id, { amount } = {}) => {
    const item = itemsRef.current.find((p) => p.id === id);
    if (!item || item.status === 'done') return { ok: false, reason: 'unavailable' };
    const account = accounts.find((a) => a.id === item.accountId);
    if (!account) return { ok: false, reason: 'no-account' };
    const built = transactionFromPlanned(item, { account, fxRates, baseCurrency, amount });
    if (!built.ok) return { ok: false, reason: 'no-rate', missingCurrency: built.missingCurrency };
    addTransaction(built.type, built.tx);
    setItems((prev) => prev.map((p) => (p.id === id
      ? { ...p, status: 'done', transactionId: built.tx.id, completedAt: new Date().toISOString() }
      : p)));
    return { ok: true };
  }, [accounts, addTransaction, baseCurrency, fxRates]);

  // Undo of markDone: remove the booked transaction and reopen the plan.
  const reopen = useCallback((id) => {
    const item = itemsRef.current.find((p) => p.id === id);
    if (!item || item.status === 'pending') return false;
    if (item.status === 'done' && item.transactionId) {
      deleteTransaction(item.type, item.transactionId);
    }
    setItems((prev) => prev.map((p) => (p.id === id
      ? { ...p, status: 'pending', transactionId: null, completedAt: null }
      : p)));
    return true;
  }, [deleteTransaction]);

  // The entry a done plan booked was deleted elsewhere (Delete by period):
  // reopen the plan so it shows as due again instead of "done" with nothing.
  const reopenForDeletedTransactions = useCallback((ids) => {
    const gone = new Set(ids ?? []);
    if (gone.size === 0) return;
    setItems((prev) => prev.map((p) => (p.status === 'done' && p.transactionId && gone.has(p.transactionId)
      ? { ...p, status: 'pending', transactionId: null, completedAt: null }
      : p)));
  }, []);

  const skip = useCallback((id) => {
    setItems((prev) => prev.map((p) => (p.id === id && p.status === 'pending'
      ? { ...p, status: 'skipped', completedAt: new Date().toISOString() }
      : p)));
  }, []);

  // Clear-on-missing (see PortfolioContext.restoreState).
  const restoreState = useCallback((payload) => {
    setItems(
      Array.isArray(payload?.plannedPayments)
        ? payload.plannedPayments.map(normalizePlanned).filter(Boolean)
        : [],
    );
  }, []);

  const value = useMemo(
    () => ({
      ready,
      items,
      addPlanned,
      updatePlanned,
      deletePlanned,
      restorePlanned,
      markDone,
      reopen,
      reopenForDeletedTransactions,
      skip,
      restoreState,
    }),
    [ready, items, addPlanned, updatePlanned, deletePlanned, restorePlanned, markDone, reopen, reopenForDeletedTransactions, skip, restoreState],
  );

  return (
    <PlannedPaymentsContext.Provider value={value}>
      {children}
    </PlannedPaymentsContext.Provider>
  );
}

export function usePlannedPayments() {
  const ctx = useContext(PlannedPaymentsContext);
  if (!ctx) {
    throw new Error('usePlannedPayments must be used within PlannedPaymentsProvider');
  }
  return ctx;
}
