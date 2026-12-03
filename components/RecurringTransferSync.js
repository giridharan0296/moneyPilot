// ----------------------------------------------------------------------------
// RecurringTransferSync — books due repeating transfers.
//
// Recurring rules live in RecurringContext, which sits OUTSIDE the transfers
// provider, so its startup sweep can only create income / expense /
// investment rows. Transfer rules (type 'transfer') are booked here instead,
// where both stores are reachable. Renders nothing.
//
// Runs whenever rules change or the day changes (a new rule books today's transfer at once) and
// is idempotent: each rule's lastRunDate advances past what it booked, and
// transfer ids are per rule + day, so restoreTransfer skips any already there.
// Generated transfers are plain internal transfers, which never touch Net
// Worth items, so inserting them directly (without addTransfer's linked-item
// bookkeeping) is safe — the same reasoning as TransfersContext.importTransfers.
// ----------------------------------------------------------------------------

import { useEffect } from 'react';

import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { planTransferRuleSweep } from '../lib/recurring';
import { useToday } from '../hooks/useToday';

export default function RecurringTransferSync() {
  const { rules, ready: rulesReady, updateRule } = useRecurring();
  const { ready: transfersReady, restoreTransfer } = useTransfers();
  const { accounts, ready: settingsReady } = useSettings();
  // Re-check when the app comes back on a new day, not only on cold start.
  const today = useToday();

  useEffect(() => {
    if (!rulesReady || !transfersReady || !settingsReady) return;
    const { toAdd, ruleUpdates } = planTransferRuleSweep(rules, { accounts, now: new Date() });
    if (toAdd.length === 0) return;
    for (const transfer of toAdd) restoreTransfer(transfer);
    for (const { id, lastRunDate } of ruleUpdates) updateRule(id, { lastRunDate });
  }, [rules, accounts, rulesReady, transfersReady, settingsReady, restoreTransfer, updateRule, today]);

  return null;
}
