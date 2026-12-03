import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useLoans } from '../contexts/LoansContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useToday } from '../hooks/useToday';
import { currencyMeta } from '../lib/currency';
import { buildDueReminders } from '../lib/dueReminders';
import { hasRecordedOn } from '../lib/reminderTime';
import { useAmountsHidden } from '../lib/privacy';
import {
  loadReminderPrefs,
  syncDueReminders,
  syncReminders,
  useReminderPrefs,
} from '../lib/reminders';

// Headless. Keeps the phone's scheduled notifications in line with the app:
//   - the daily "record today's transactions" reminder: one per day for the
//     next month, rebuilt on start, on a new day, and when today's first
//     entry is recorded (so it doesn't fire after you've already added one)
//   - "due soon" reminders (bills, EMIs, planned payments, insurance renewals),
//     rebuilt whenever the data or the settings change, and each time the app
//     comes back to the foreground (so dates roll forward)
export default function RemindersSync() {
  const prefs = useReminderPrefs();
  const { rules } = useRecurring();
  const { items: planned } = usePlannedPayments();
  const { loans } = useLoans();
  const { policies } = useInsurancePolicies();
  const { baseCurrency } = useSettings();
  const amountsHidden = useAmountsHidden();
  const [tick, setTick] = useState(0);

  const { expenses, income, investments, ready: txReady } = useTransactions();
  const today = useToday();
  // Only flips false → true once a day, so typing more entries doesn't
  // reschedule anything.
  const recordedToday = useMemo(
    () => hasRecordedOn([expenses, income, investments]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, income, investments, today],
  );

  useEffect(() => {
    if (!txReady) return undefined;
    const timer = setTimeout(() => {
      loadReminderPrefs()
        .then((p) => syncReminders(p, { recordedToday }))
        .catch((e) => console.warn('Could not sync reminders:', e));
    }, 800);
    return () => clearTimeout(timer);
  }, [txReady, prefs.dailyEnabled, prefs.hour, prefs.minute, recordedToday, today]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') setTick((n) => n + 1);
    });
    return () => sub.remove();
  }, []);

  const due = useMemo(() => buildDueReminders({
    rules, planned, loans, policies, prefs,
    currencySymbol: currencyMeta(baseCurrency).symbol,
    showAmounts: !amountsHidden,
  // `tick` makes the list refresh when the app returns to the foreground.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [rules, planned, loans, policies, prefs, baseCurrency, amountsHidden, tick]);

  useEffect(() => {
    // Wait a moment so a burst of edits is scheduled once.
    const timer = setTimeout(() => {
      syncDueReminders(due).catch((e) => console.warn('Could not sync due reminders:', e));
    }, 800);
    return () => clearTimeout(timer);
  }, [due]);

  return null;
}
