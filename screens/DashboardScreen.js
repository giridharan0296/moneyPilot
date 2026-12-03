// ----------------------------------------------------------------------------
// DashboardScreen — Today. Always answers three questions for THIS month:
//   1. What can I spend?      → TodayHero (safe to spend, money in and out)
//   2. What should I do next? → NeedsYouCard (rule-based, works offline)
//   3. What is ahead?         → Coming up, then the spending shape
//
// Today ignores the global date filter on purpose: mixing a "this month"
// snapshot with a filtered hero produced two different "saved %" figures on
// one screen. The filter still drives Transactions and Reports.
// ----------------------------------------------------------------------------

import { computeAccountBalances } from '../lib/accountBalances';
import { formatMoneyDisplay } from '../lib/currency';
import { isBelowMinimum, normalizeMinBalance } from '../lib/minBalance';
import { toggleAmountsHidden, useAmountsHidden } from '../lib/privacy';
import { usePeriodPrefs } from '../lib/periodPrefs';
import { useEffect, useLayoutEffect, useCallback, useMemo, useState } from 'react';
import {
  DeviceEventEmitter,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused, useNavigation } from '@react-navigation/native';
import SetupChecklist from '../components/SetupChecklist';
import DashboardCustomizer from '../components/DashboardCustomizer';
import AppIcon from '../components/AppIcon';
import QuickAddSheet from '../components/QuickAddSheet';
import TodayHero from '../components/home/TodayHero';
import NeedsYouCard from '../components/home/NeedsYouCard';
import SpendingShapeCard from '../components/home/SpendingShapeCard';
import BillsCard from '../components/home/BillsCard';
import { useSettings } from '../contexts/SettingsContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { natureThisMonth } from '../lib/homeSummary';
import { NAV, billTarget } from '../lib/nextActions';
import useHomeSignals from '../hooks/useHomeSignals';
import useLoadProblems from '../hooks/useLoadProblems';
import { describeLoadProblems, dismissLoadProblems } from '../lib/safeStorage';
import { openTransactionsTab } from '../lib/navigationTabReset';
import { layout, spacing } from '../lib/theme';
import { STORAGE_KEYS } from '../constants';
import { useDemoRestore } from '../hooks/useDemoRestore';
import { DEMO_RESTORE_MESSAGE_SHORT } from '../lib/demoRestore';
import {
  hasAnyTransactions,
  hasUserConfiguredAccounts,
  isSetupComplete,
} from '../lib/setupChecklist';
import {
  defaultDashboardLayout,
  persistDashboardLayout,
  readDashboardLayout,
} from '../lib/dashboardSections';

const NAV_REMINDERS = ['SettingsReminders'];

export default function DashboardScreen() {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();

  const { expenses, income, investments, ready } = useTransactions();
  const { accounts, categories, findCategory, baseCurrency, fxRates } = useSettings();
  const periodPrefs = usePeriodPrefs(); // week / month start: redraws the period figures
  const { ready: netWorthReady } = useNetWorth();
  const navigation = useNavigation();
  const isFocused = useIsFocused();
  const { lastSweep, clearLastSweep } = useRecurring();
  const loadProblems = useLoadProblems();
  const loadNotice = describeLoadProblems(loadProblems);
  // Only a copy-was-kept notice can be dismissed; while saving is paused the
  // notice stays so nobody edits data that will not be kept.
  const loadNoticeDismissible = loadProblems.every((p) => p.kind === 'corrupt');
  const { transfers } = useTransfers();

  // ---- Onboarding / setup state ----------------------------------------
  const [setupDismissed, setSetupDismissed] = useState(false);
  const [currencyConfirmed, setCurrencyConfirmed] = useState(false);
  // null = wizard never ran, 'finished' | 'skipped' once it has.
  const [wizardResult, setWizardResult] = useState(null);
  useEffect(() => {
    // The guided tour was removed; drop the step it used to save.
    AsyncStorage.removeItem(STORAGE_KEYS.guided_onboarding_step).catch(() => {});
    AsyncStorage.multiGet([
      STORAGE_KEYS.setup_checklist_dismissed,
      STORAGE_KEYS.setup_currency_confirmed,
      STORAGE_KEYS.setup_wizard_done,
    ]).then((rows) => {
      const values = Object.fromEntries(rows);
      const wizard = values[STORAGE_KEYS.setup_wizard_done];
      if (wizard === 'finished' || wizard === 'skipped') setWizardResult(wizard);
      if (values[STORAGE_KEYS.setup_checklist_dismissed] === '1') setSetupDismissed(true);
      if (values[STORAGE_KEYS.setup_currency_confirmed] === '1') setCurrencyConfirmed(true);
    }).catch(() => {});
  }, []);

  const { loadDemoData } = useDemoRestore();
  const hasUserAccounts = hasUserConfiguredAccounts(accounts);
  const hasTransactions = hasAnyTransactions({ income, expenses, investments });
  const setupComplete = isSetupComplete({
    currencyConfirmed,
    accounts,
    income,
    expenses,
    investments,
  });
  // A finished wizard replaces the "Get started" card; a skipped one keeps it
  // as the reminder.
  const showSetupChecklist = ready && !setupDismissed && !setupComplete && wizardResult !== 'finished';

  const dismissSetupChecklist = useCallback(() => {
    setSetupDismissed(true);
    AsyncStorage.setItem(STORAGE_KEYS.setup_checklist_dismissed, '1').catch(() => {});
  }, []);

  const markSetupFinished = useCallback(() => {
    setCurrencyConfirmed(true);
    setSetupDismissed(true);
    AsyncStorage.multiSet([
      [STORAGE_KEYS.setup_currency_confirmed, '1'],
      [STORAGE_KEYS.setup_checklist_dismissed, '1'],
    ]).catch(() => {});
  }, []);

  const exploreWithDemo = useCallback(() => {
    loadDemoData({
      message: DEMO_RESTORE_MESSAGE_SHORT,
      onAfterLoad: markSetupFinished,
    });
  }, [loadDemoData, markSetupFinished]);

  // ---- Navigation helpers -----------------------------------------------
  // Targets open over Today, so Back returns here.
  const go = useCallback((target) => navigation.navigate(...target), [navigation]);

  // Accounts that have a minimum balance rule and are currently under it,
  // furthest under first. Only accounts with a rule are priced at all.
  const lowBalanceAccounts = useMemo(() => {
    const ruled = (accounts ?? []).filter((a) => normalizeMinBalance(a.minBalance) != null);
    if (ruled.length === 0) return [];
    const balances = computeAccountBalances({
      accounts: ruled, income, expenses, investments, transfers, fxRates, baseCurrency,
      asOf: new Date().toISOString(),
    });
    return ruled
      .map((a) => ({ account: a, balance: balances.get(a.id) ?? 0 }))
      .filter(({ account, balance }) => isBelowMinimum(balance, account.minBalance))
      .sort((x, y) => (x.balance - x.account.minBalance) - (y.balance - y.account.minBalance));
  }, [accounts, income, expenses, investments, transfers, fxRates, baseCurrency, isFocused]);

  const openAccounts = useCallback(() => {
    navigation.navigate('Accounts');
  }, [navigation]);

  const openSettingsAccountsData = useCallback(() => {
    navigation.navigate('SettingsAccountsData');
  }, [navigation]);

  const confirmCurrencyAndOpenSettings = useCallback(() => {
    setCurrencyConfirmed(true);
    AsyncStorage.setItem(STORAGE_KEYS.setup_currency_confirmed, '1').catch(() => {});
    openSettingsAccountsData();
  }, [openSettingsAccountsData]);

  // Auto-dismiss the recurring-sweep banner so it can't get stuck.
  useEffect(() => {
    if (!lastSweep) return;
    const t = setTimeout(clearLastSweep, 15000);
    return () => clearTimeout(t);
  }, [lastSweep, clearLastSweep]);

  // ---- Derived data (this month; shared with the Plan tab) --------------
  const { monthClose, bills, safeToSpend, nextActions } = useHomeSignals();

  const natureTotals = useMemo(
    () => natureThisMonth(expenses, categories.expense, fxRates, baseCurrency),
    [expenses, categories.expense, fxRates, baseCurrency, isFocused, periodPrefs],
  );

  // ---- Section visibility (Customize) -----------------------------------
  const [dashboardLayout, setDashboardLayout] = useState(defaultDashboardLayout);
  const [customizerVisible, setCustomizerVisible] = useState(false);
  useEffect(() => {
    let cancelled = false;
    readDashboardLayout().then((saved) => {
      if (!cancelled) setDashboardLayout(saved);
    });
    return () => { cancelled = true; };
  }, []);
  const hiddenKeys = useMemo(
    () => new Set(dashboardLayout.filter((item) => !item.visible).map((item) => item.key)),
    [dashboardLayout],
  );
  const show = (key) => !hiddenKeys.has(key);
  const saveDashboardLayout = useCallback((nextLayout) => {
    setDashboardLayout(nextLayout);
    setCustomizerVisible(false);
    persistDashboardLayout(nextLayout).catch(() => {});
  }, []);

  // ---- Quick add ---------------------------------------------------------
  // Navigate to the right tab, then fire the same `transactions:openAdd`
  // event that tab's FAB uses so one tap lands in the pre-filled add modal.
  const [addSheetVisible, setAddSheetVisible] = useState(false);
  const openQuickAdd = useCallback((type) => {
    if (type === 'investment') {
      navigation.navigate('InvestmentsHome');
    } else {
      openTransactionsTab(navigation, { initialTab: type });
    }
    setTimeout(() => {
      DeviceEventEmitter.emit('transactions:openAdd', { type });
    }, 60);
  }, [navigation]);
  const showAddMenu = useCallback(() => setAddSheetVisible(true), []);

  const amountsHidden = useAmountsHidden();
  useLayoutEffect(() => {
    const buttons = [
      {
        label: amountsHidden ? 'Show amounts' : 'Hide amounts',
        icon: amountsHidden ? 'eye-off' : 'eye',
        color: themeColors.accent.transfer,
        onPress: toggleAmountsHidden,
      },
      {
        label: 'Reminders',
        icon: 'bell',
        color: themeColors.accent.warningText,
        onPress: () => go(NAV_REMINDERS),
      },
    ];
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtons}>
          {buttons.map((b) => (
            <TouchableOpacity
              key={b.label}
              onPress={b.onPress}
              hitSlop={4}
              style={styles.headerButton}
              accessibilityRole="button"
              accessibilityLabel={b.label}
            >
              <AppIcon name={b.icon} size={20} color={b.color} />
            </TouchableOpacity>
          ))}
        </View>
      ),
    });
  }, [navigation, go, styles, themeColors.accent.transfer, themeColors.accent.warningText, amountsHidden]);

  return (
    <>
      <View style={styles.root}>
      <ScrollView style={styles.root} contentContainerStyle={styles.container}>
        {loadNotice ? (
          <View style={[styles.banner, styles.errorBanner]} accessibilityRole="alert">
            <AppIcon name="alert-triangle" size={18} color={themeColors.state.errorText} strokeWidth={2.2} />
            <View style={styles.bannerCopy}>
              <Text style={styles.errorTitle}>{loadNotice.title}</Text>
              <Text style={styles.errorBody}>{loadNotice.body}</Text>
              <TouchableOpacity
                onPress={() => navigation.navigate('SettingsAdvanced')}
                accessibilityRole="button"
              >
                <Text style={styles.errorAction}>Open Settings</Text>
              </TouchableOpacity>
            </View>
            {loadNoticeDismissible ? (
              <TouchableOpacity onPress={dismissLoadProblems} hitSlop={12} accessibilityLabel="Dismiss">
                <AppIcon name="x" size={16} color={themeColors.state.errorText} strokeWidth={2.4} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {lowBalanceAccounts.length > 0 ? (
          <TouchableOpacity
            style={[styles.banner, styles.errorBanner, styles.lowBalanceBanner]}
            onPress={openAccounts}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Open accounts below their minimum balance"
          >
            <AppIcon name="alert-triangle" size={18} color={themeColors.state.errorText} strokeWidth={2.2} />
            <View style={styles.bannerCopy}>
              <Text style={styles.errorTitle}>
                {lowBalanceAccounts.length === 1
                  ? `${lowBalanceAccounts[0].account.label} is below its minimum`
                  : `${lowBalanceAccounts.length} accounts are below their minimum`}
              </Text>
              <Text style={styles.errorBody}>
                {lowBalanceAccounts.slice(0, 3).map(({ account, balance }) => {
                  const code = account.currency ?? baseCurrency;
                  return `${account.label}: ${formatMoneyDisplay(balance, code, { exact: true })} of ${formatMoneyDisplay(account.minBalance, code, { exact: true })}`;
                }).join('\n')}
                {lowBalanceAccounts.length > 3 ? `\n+${lowBalanceAccounts.length - 3} more` : ''}
              </Text>
            </View>
            <AppIcon name="chevron-right" size={16} color={themeColors.state.errorText} strokeWidth={2.2} />
          </TouchableOpacity>
        ) : null}

        {lastSweep ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => {
              clearLastSweep();
              go(NAV.recurring);
            }}
            style={styles.banner}
            accessibilityRole="button"
          >
            <AppIcon name="repeat" size={18} color={themeColors.banner.recurringIcon} strokeWidth={2.2} />
            <View style={styles.bannerCopy}>
              <Text style={styles.recurringTitle}>
                {lastSweep.generatedCount > 0
                  ? `Added ${lastSweep.generatedCount} transaction${lastSweep.generatedCount === 1 ? '' : 's'} from recurring rules`
                  : 'Some recurring entries were not added'}
              </Text>
              <Text style={styles.recurringSub}>
                {lastSweep.skippedCurrencies?.length > 0
                  ? `No exchange rate for ${lastSweep.skippedCurrencies.join(', ')}. Add one in Menu → Currency and they will be created.`
                  : 'Tap to review'}
              </Text>
            </View>
            <TouchableOpacity onPress={clearLastSweep} hitSlop={12} accessibilityLabel="Dismiss">
              <AppIcon name="x" size={16} color={themeColors.banner.recurringCloseIcon} strokeWidth={2.4} />
            </TouchableOpacity>
          </TouchableOpacity>
        ) : null}

        {showSetupChecklist ? (
          <SetupChecklist
            baseCurrency={baseCurrency}
            currencyConfirmed={currencyConfirmed}
            hasUserAccounts={hasUserAccounts}
            hasTransactions={hasTransactions}
            onOpenAccounts={openAccounts}
            onOpenSettings={confirmCurrencyAndOpenSettings}
            onAddTransaction={showAddMenu}
            onExploreWithDemo={exploreWithDemo}
            onDismiss={dismissSetupChecklist}
          />
        ) : null}

        {ready ? (
          <TodayHero
            month={monthClose}
            safe={safeToSpend}
            baseCurrency={baseCurrency}
            onOpenBudgets={() => go(NAV.budgets)}
          />
        ) : null}

        {ready && netWorthReady ? <NeedsYouCard actions={nextActions} onPress={go} /> : null}

        {show('dashboard.upcomingBills') ? (
          <BillsCard
            bills={bills}
            findCategory={findCategory}
            baseCurrency={baseCurrency}
            onOpen={(source) => go(billTarget(source))}
          />
        ) : null}

        {show('dashboard.spendingInsights') ? (
          <SpendingShapeCard
            totals={natureTotals}
            baseCurrency={baseCurrency}
            onOpenReports={() => go(NAV.reports)}
          />
        ) : null}

        <TouchableOpacity
          onPress={() => setCustomizerVisible(true)}
          hitSlop={8}
          style={styles.customize}
          accessibilityRole="button"
        >
          <Text style={styles.customizeText}>Customize Today</Text>
        </TouchableOpacity>
      </ScrollView>
      <TouchableOpacity
        onPress={showAddMenu}
        activeOpacity={0.85}
        style={styles.fab}
        accessibilityRole="button"
        accessibilityLabel="Add transaction"
      >
        <AppIcon name="plus" size={26} color={themeColors.text.inverse} strokeWidth={2.6} />
      </TouchableOpacity>
      </View>
      <QuickAddSheet
        visible={addSheetVisible}
        onClose={() => setAddSheetVisible(false)}
        onSelect={openQuickAdd}
      />
      <DashboardCustomizer
        visible={customizerVisible}
        layout={dashboardLayout}
        onClose={() => setCustomizerVisible(false)}
        onSave={saveDashboardLayout}
      />
    </>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: layout.screenPadding, paddingTop: 4, paddingBottom: 96, gap: 16 },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 18,
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
  customize: { alignSelf: 'center', paddingVertical: 4 },
  customizeText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.banner.recurringBg,
    borderRadius: layout.cardRadius,
    borderWidth: 1,
    borderColor: c.banner.recurringBorder,
    padding: spacing.md,
  },
  bannerCopy: { flex: 1, minWidth: 0 },
  recurringTitle: { fontSize: 13, fontWeight: '600', color: c.banner.recurringTitle },
  recurringSub: { fontSize: 11, color: c.banner.recurringSub, marginTop: 2 },

  errorBanner: {
    alignItems: 'flex-start',
    backgroundColor: c.state.errorSurface,
    borderColor: c.state.errorText,
  },
  lowBalanceBanner: { alignItems: 'center' },
  errorTitle: { fontSize: 13, fontWeight: '700', color: c.state.errorText },
  errorBody: { fontSize: 12, lineHeight: 17, color: c.state.errorText, marginTop: 3 },
  errorAction: { fontSize: 12, fontWeight: '700', color: c.state.errorText, marginTop: 8, textDecorationLine: 'underline' },
});
