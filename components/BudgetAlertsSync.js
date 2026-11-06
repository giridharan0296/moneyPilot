import { useEffect, useRef } from 'react';

import { STORAGE_KEYS } from '../constants';
import { useBudgets } from '../contexts/BudgetContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { evaluateBudgetAlerts } from '../lib/budgetAlerts';
import { budgetDisplayLabel, expensesInBase } from '../lib/budget';
import { formatMoney } from '../lib/currency';
import { sendLocalNotification, useReminderPrefs } from '../lib/reminders';
import { readStored, writeStored } from '../lib/safeStorage';

// Headless. When budget alerts are on, a notification is sent the first time a
// budget reaches 80% and again at 100%, once per budget period. Alerts come from
// spending recorded while the app runs, so they appear right after you add an
// expense.
//
// The first check after switching alerts on only remembers where every budget
// already stands, so turning the setting on never sends a pile of old alerts.
export default function BudgetAlertsSync() {
  const prefs = useReminderPrefs();
  const { budgets, ready: budgetsReady } = useBudgets();
  const { expenses, ready: txReady } = useTransactions();
  const { baseCurrency, fxRates, findCategory } = useSettings();
  const stateRef = useRef(null); // { baselined, fired }

  useEffect(() => {
    if (!prefs.budgetAlertsEnabled || !budgetsReady || !txReady) return undefined;
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!stateRef.current) {
        try {
          const raw = await readStored(STORAGE_KEYS.budget_alerts_fired);
          stateRef.current = raw ? JSON.parse(raw) : { baselined: false, fired: {} };
        } catch {
          stateRef.current = { baselined: false, fired: {} };
        }
      }
      if (cancelled) return;
      const state = stateRef.current;
      const { alerts, fired } = evaluateBudgetAlerts({
        budgets: (budgets ?? []).filter((b) => b.active !== false),
        expensesInBase: expensesInBase(expenses, fxRates, baseCurrency),
        fired: state.fired,
        nameOf: (b) => budgetDisplayLabel(b, [], (id) => findCategory('expense', id)),
        money: (n) => formatMoney(n, baseCurrency),
        silent: !state.baselined,
      });
      stateRef.current = { baselined: true, fired };
      writeStored(STORAGE_KEYS.budget_alerts_fired, JSON.stringify(stateRef.current)).catch(() => {});
      for (const alert of alerts) {
        sendLocalNotification(alert.title, alert.body).catch(() => {});
      }
    }, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [prefs.budgetAlertsEnabled, budgets, budgetsReady, expenses, txReady, fxRates, baseCurrency, findCategory]);

  return null;
}
