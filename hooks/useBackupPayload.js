import { useCallback, useRef } from 'react';

import { useAllocation } from '../contexts/AllocationContext';
import { useBudgets } from '../contexts/BudgetContext';
import { useGoals } from '../contexts/GoalsContext';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useLoans } from '../contexts/LoansContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTheme } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { BACKUP_APP_ID, BACKUP_SCHEMA_VERSION } from '../lib/backupFormat';

// Builds the full JSON backup payload from the live app state.
//
//   buildPayload()  → the backup object (same shape the manual backup writes)
//   ready           → true once every data context has finished loading. A
//                     backup taken before that would capture empty lists.
//
// `buildPayload` always reads the latest state (through a ref), so a long-lived
// caller such as the Drive auto-backup never uploads stale data.
//
// Deliberately left out: the Whisper API key and other secrets. Backup files
// end up in cloud storage, so they must not carry credentials.
export function useBackupPayload() {
  const settings = useSettings();
  const transactions = useTransactions();
  const portfolio = usePortfolio();
  const netWorth = useNetWorth();
  const loans = useLoans();
  const recurring = useRecurring();
  const budgets = useBudgets();
  const transfers = useTransfers();
  const goals = useGoals();
  const insurance = useInsurancePolicies();
  const planned = usePlannedPayments();
  const theme = useTheme();
  const allocation = useAllocation();

  const latest = useRef(null);
  latest.current = {
    settings, transactions, portfolio, netWorth, loans, recurring, budgets,
    transfers, goals, insurance, planned, theme, allocation,
  };

  const ready = [
    settings, transactions, portfolio, netWorth, loans, recurring, budgets,
    transfers, goals, insurance, planned, allocation,
  ].every((ctx) => ctx.ready !== false);

  const buildPayload = useCallback(() => {
    const c = latest.current;
    return {
      app: BACKUP_APP_ID,
      schemaVersion: BACKUP_SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      data: {
        transactions: {
          expenses: c.transactions.expenses,
          income: c.transactions.income,
          investments: c.transactions.investments,
        },
        categories: c.settings.categories,
        accounts: c.settings.accounts,
        accountGroups: c.settings.accountGroups,
        portfolio: {
          holdings: c.portfolio.holdings,
          pricesUpdatedAt: c.portfolio.pricesUpdatedAt,
          instrumentPrefs: c.portfolio.instrumentPrefs,
        },
        netWorth: {
          assets: c.netWorth.assets,
          liabilities: c.netWorth.liabilities,
          history: c.netWorth.history,
        },
        recurring: { rules: c.recurring.rules },
        budgets: c.budgets.budgets,
        transfers: c.transfers.transfers,
        goals: c.goals.goals,
        insurancePolicies: c.insurance.policies,
        plannedPayments: c.planned.items,
        loans: c.loans.loans,
        customLoanKinds: c.loans.customLoanKinds,
        // Rebalance / market-mix targets and user-edited brokers: restore
        // already accepts both, but they were never written, so a restore
        // wiped the targets and reset the brokers to the built-in list.
        allocationTargets: c.allocation.targets,
        brokers: c.settings.brokers,
        // The base currency + FX table give meaning to every amountInBase
        // snapshot, so they travel with the data.
        currency: {
          baseCurrency: c.settings.baseCurrency,
          fxRates: c.settings.fxRates,
        },
        preferences: {
          theme: c.theme.mode,
          font: c.theme.fontId,
          settingsMigrations: c.settings.settingsMigrations,
          brokerDefaultsBySubCategory: c.settings.brokerDefaultsBySubCategory,
        },
      },
    };
  }, []);

  return { buildPayload, ready };
}
