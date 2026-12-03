import { useMemo, useState, useEffect } from 'react';
import {
  Dimensions,
  LayoutAnimation,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

import ActivitySearchPane from '../components/ActivitySearchPane';
import AppIcon from '../components/AppIcon';
import EmptyIllustration from '../components/EmptyIllustration';
import DateFilterBar from '../components/DateFilterBar';
import TrendBarChart from '../components/TrendBarChart';
import { useDateFilter } from '../contexts/DateFilterContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import {
  accountMonthlyInOut,
  accountPeriodOutflowBreakdown,
  trendSummary,
} from '../lib/accountActivityCharts';
import {
  ALL_ACCOUNTS_ID,
  buildAccountMovements,
  buildAllAccountMovements,
  computeAccountPeriodActivity,
  computeAllAccountsPeriodActivity,
} from '../lib/accountBalances';
import { formatMoneyDisplay } from '../lib/currency';
import '../lib/motion';
import { radii, spacing, moneyText } from '../lib/theme';
import { useSheetPadding } from '../hooks/useSheetPadding';

// Account movements can carry genuine paise (a synced bank balance, a
// fractional EMI split flowing through as a transfer). `exact: true` drops
// a redundant ".00" on whole amounts without rounding away real fractions.
function formatMoney(n, code) {
  return formatMoneyDisplay(n, code, { exact: true });
}

const CHART_WIDTH = Dimensions.get('window').width - 64;

function animateExpand() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

export default function AccountActivityScreen() {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const colors = useThemeColors();
  const navigation = useNavigation();
  const { accounts, baseCurrency, categories, fxRates } = useSettings();
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { range, label: rangeLabel, isAllTime } = useDateFilter();
  const [viewMode, setViewMode] = useState('balance');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [accountId, setAccountId] = useState(ALL_ACCOUNTS_ID);
  const [showAllRows, setShowAllRows] = useState(false);
  const [expanded, setExpanded] = useState({ trend: false, outflow: true });
  const isAllAccounts = accountId === ALL_ACCOUNTS_ID;
  const activeAccount = isAllAccounts
    ? null
    : (accounts.find((account) => account.id === accountId) ?? accounts[0] ?? null);
  const rangeStart = range?.start ?? null;
  const rangeEnd = range?.end ?? null;

  useEffect(() => {
    setShowAllRows(false);
  }, [rangeStart?.getTime(), rangeEnd?.getTime(), isAllTime, accountId]);

  const toggleSection = (key) => {
    animateExpand();
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const allMovements = useMemo(() => {
    if (isAllAccounts) {
      return buildAllAccountMovements({
        accounts,
        income,
        expenses,
        investments,
        transfers,
        fxRates,
        baseCurrency,
      });
    }
    if (!activeAccount) return [];
    return buildAccountMovements({
      accountId: activeAccount.id,
      account: activeAccount,
      income,
      expenses,
      investments,
      transfers,
      fxRates,
      baseCurrency,
    });
  }, [isAllAccounts, accounts, activeAccount, income, expenses, investments, transfers, fxRates, baseCurrency]);

  const trend = useMemo(
    () => accountMonthlyInOut(allMovements, 12),
    [allMovements],
  );

  const outflowBreakdown = useMemo(
    () => accountPeriodOutflowBreakdown({
      movements: allMovements,
      expenses,
      expenseCategories: categories.expense,
      rangeStart,
      rangeEnd,
    }),
    [allMovements, expenses, categories.expense, rangeStart, rangeEnd],
  );

  const activity = useMemo(() => {
    if (isAllAccounts) {
      return computeAllAccountsPeriodActivity({
        accounts,
        income,
        expenses,
        investments,
        transfers,
        rangeStart,
        rangeEnd,
        fxRates,
        baseCurrency,
      });
    }
    if (!activeAccount) return null;
    return computeAccountPeriodActivity({
      account: activeAccount,
      income,
      expenses,
      investments,
      transfers,
      rangeStart,
      rangeEnd,
      fxRates,
      baseCurrency,
    });
  }, [isAllAccounts, accounts, activeAccount, income, expenses, investments, transfers, rangeStart, rangeEnd, fxRates, baseCurrency]);

  const visibleRows = showAllRows ? (activity?.rows ?? []) : (activity?.rows ?? []).slice(0, 50);

  if (accounts.length === 0 || !activity) {
    return (
      <View style={styles.empty}>
        <EmptyIllustration kind="account" color={colors.accent.primary} />
        <Text style={styles.emptyTitle}>No accounts yet</Text>
        <Text style={styles.emptyText}>
          Add a bank, wallet, or cash account to see opening balance, money in/out, and closing balance.
        </Text>
        <TouchableOpacity
          style={styles.emptyBtn}
          onPress={() => navigation.navigate('Accounts')}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Go to Accounts"
        >
          <Text style={styles.emptyBtnText}>Go to Accounts</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const currency = isAllAccounts ? baseCurrency : (activeAccount.currency ?? baseCurrency);
  const searchScopeHint = isAllAccounts
    ? 'Searching across all accounts'
    : `Searching in ${activeAccount.label}`;

  return (
    <View style={styles.screen}>
      <View style={styles.headerBlock}>
        <View style={styles.accountRow}>
        <TouchableOpacity
          onPress={() => setPickerOpen(true)}
          activeOpacity={0.7}
          style={styles.accountField}
          accessibilityRole="button"
          accessibilityLabel={`Account: ${isAllAccounts ? 'All accounts' : activeAccount?.label}. Change`}
        >
          <Text style={styles.accountFieldText} numberOfLines={1}>{isAllAccounts ? 'All accounts' : activeAccount?.label}</Text>
          <AppIcon name="chevron-down" size={20} color={colors.text.muted} />
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => setViewMode((mode) => (mode === 'search' ? 'balance' : 'search'))}
          style={styles.findButton}
          accessibilityRole="button"
          accessibilityLabel={viewMode === 'search' ? 'Back to the statement' : 'Find in this statement'}
        >
          <AppIcon name={viewMode === 'search' ? 'x' : 'search'} size={20} color={colors.accent.transfer} />
        </TouchableOpacity>
        </View>
      </View>

      <Modal visible={pickerOpen} transparent animationType="slide" statusBarTranslucent onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.pickerBackdrop} onPress={() => setPickerOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.pickerSheet, sheetPad]} onPress={() => {}}>
            <View style={styles.pickerHandle} />
            <Text style={styles.pickerTitle}>Choose account</Text>
            <ScrollView style={styles.pickerBody}>
              {[{ id: ALL_ACCOUNTS_ID, label: 'All accounts' }, ...accounts].map((account) => {
                const selected = account.id === ALL_ACCOUNTS_ID ? isAllAccounts : !isAllAccounts && account.id === activeAccount?.id;
                return (
                  <TouchableOpacity
                    key={account.id}
                    onPress={() => {
                      setAccountId(account.id);
                      setPickerOpen(false);
                    }}
                    style={styles.pickerRow}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.pickerRowText, selected && styles.pickerRowTextSelected]} numberOfLines={1}>{account.label}</Text>
                    {selected ? <AppIcon name="check" size={18} color={colors.accent.primary} strokeWidth={2.4} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      {viewMode === 'search' ? (
        <ActivitySearchPane
          key={isAllAccounts ? ALL_ACCOUNTS_ID : activeAccount.id}
          navigation={navigation}
          initialAccountIds={isAllAccounts ? [] : [activeAccount.id]}
          lockAccountFilter={!isAllAccounts}
          scopeHint={searchScopeHint}
          searchPlaceholder={
            isAllAccounts
              ? 'Search all accounts — notes, categories, amounts…'
              : 'Search this account — notes, categories, amounts…'
          }
        />
      ) : (
        <ScrollView contentContainerStyle={styles.container}>
          <DateFilterBar />

          <View style={styles.summary}>
            <Metric label="Opening" value={activity.opening} color={colors.text.primary} currency={currency} />
            <Metric label="Closing" value={activity.closing} color={colors.text.primary} currency={currency} />
            <Metric label="Money in" value={activity.moneyIn} color={colors.accent.income} currency={currency} />
            <Metric label="Money out" value={activity.moneyOut} color={colors.accent.expense} currency={currency} />
          </View>
          <Text style={styles.periodLabel}>
            {isAllTime ? 'All time through today' : rangeLabel}
          </Text>
          {isAllAccounts ? (
            <Text style={styles.balanceHint}>
              Totals are in {baseCurrency}. Transfers between your own accounts
              are left out of Money in/out so they are not counted twice.
            </Text>
          ) : isAllTime ? (
            <Text style={styles.balanceHint}>
              Closing matches the balance shown on Menu → Accounts for this account.
            </Text>
          ) : null}

          <ExpandableChartSection
            title="12-month trend"
            subtitle="Money in vs money out, rolling from a year ago to today."
            collapsedHint={trendSummary(trend, currency, formatMoney)}
            expanded={expanded.trend}
            onToggle={() => toggleSection('trend')}
          >
            <TrendBarChart
              data={trend}
              width={CHART_WIDTH}
              incomeLabel="Money in"
              expenseLabel="Money out"
            />
          </ExpandableChartSection>

          {outflowBreakdown.length > 0 ? (
            <View style={styles.wentCard}>
              <Text style={styles.wentTitle}>WHERE THE MONEY WENT</Text>
              {outflowBreakdown.map((row) => (
                <View key={row.id ?? row.label} style={styles.wentRow}>
                  <Text style={styles.wentName} numberOfLines={1}>{row.label}</Text>
                  <Text style={styles.wentAmount}>{formatMoney(row.value, currency)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>Activity ({activity.rows.length})</Text>
          {activity.rows.length === 0 ? (
            <Text style={styles.emptyListText}>No activity in this period.</Text>
          ) : (
            visibleRows.map((row) => (
              <ActivityRow key={`${row.id}_${row.delta}_${row.createdAt}`} row={row} currency={currency} />
            ))
          )}
          {activity.rows.length > 50 && !showAllRows && (
            <TouchableOpacity style={styles.showMoreBtn} onPress={() => setShowAllRows(true)}>
              <Text style={styles.showMoreText}>Show all {activity.rows.length} movements</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
      )}
    </View>
  );
}

function ExpandableChartSection({
  title,
  subtitle,
  collapsedHint,
  expanded,
  onToggle,
  children,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <View style={styles.card}>
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={0.7}
        style={styles.expandHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={`${title}, ${expanded ? 'expanded' : 'collapsed'}`}
      >
        <View style={styles.expandHeaderText}>
          <Text style={styles.cardTitle}>{title}</Text>
          {expanded && subtitle ? (
            <Text style={styles.cardSub}>{subtitle}</Text>
          ) : (
            <Text style={styles.collapsedHint} numberOfLines={2}>
              {collapsedHint ?? subtitle}
            </Text>
          )}
        </View>
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={themeColors.text.secondary}
          strokeWidth={2.2}
        />
      </TouchableOpacity>
      {expanded ? (
        <View style={styles.expandBody}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

function ActivityRow({ row, currency }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const positive = row.delta >= 0;

  return (
    <View style={styles.rowCard}>
      <View style={styles.rowBody}>
        <Text style={styles.rowTitle} numberOfLines={1}>{row.note || row.label}</Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {new Date(row.createdAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
          {row.note ? ` · ${row.label}` : ''}
          {row.accountLabel ? ` · ${row.accountLabel}` : ''}
        </Text>
      </View>
      <Text style={[styles.rowAmount, { color: positive ? colors.accent.income : colors.text.primary }]}>
        {positive ? '+' : '−'}{formatMoney(Math.abs(row.delta), currency)}
      </Text>
    </View>
  );
}

function Metric({ label, value, color, currency }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.metric}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, { color }]}>{formatMoney(value, currency)}</Text>
    </View>
  );
}

const makeStyles = (c) => ({
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: spacing.sm },
  findButton: {
    width: 50,
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  accountField: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  accountFieldText: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary },
  wentCard: { padding: 16, gap: 10, marginBottom: 12, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface },
  wentTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  wentRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  wentName: { flex: 1, minWidth: 0, fontSize: 14, color: c.text.secondary },
  wentAmount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  pickerBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  pickerSheet: { maxHeight: '75%', backgroundColor: c.bg.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, paddingBottom: 24, gap: 12 },
  pickerHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  pickerTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  pickerBody: { flexGrow: 0 },
  pickerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 50, borderTopWidth: 1, borderTopColor: c.border.subtle },
  pickerRowText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  pickerRowTextSelected: { color: c.accent.primary, fontWeight: '700' },
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  headerBlock: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xs,
  },
  container: { paddingHorizontal: spacing.lg, paddingBottom: 40, paddingTop: spacing.xs },
  periodLabel: { marginTop: spacing.sm, marginBottom: spacing.sm, color: c.text.secondary, fontWeight: '700', fontSize: 12 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metric: {
    flexBasis: '48%',
    flexGrow: 1,
    padding: 12,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: radii.lg,
  },
  metricLabel: { color: c.text.secondary, fontSize: 12.5 },
  metricValue: { ...moneyText.tile, marginTop: 4 },
  sectionTitle: { marginTop: spacing.xl, marginBottom: spacing.sm, fontSize: 15, fontWeight: '800', color: c.text.primary },
  balanceHint: { marginTop: spacing.sm, fontSize: 11, color: c.text.secondary, fontStyle: 'italic' },
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: c.border.subtle,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  expandHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  expandHeaderText: {
    flex: 1,
    gap: 2,
  },
  expandBody: {
    marginTop: spacing.md,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: c.text.primary,
  },
  cardSub: {
    fontSize: 12,
    color: c.text.secondary,
    lineHeight: 17,
    marginTop: 2,
  },
  collapsedHint: {
    fontSize: 12,
    color: c.text.muted,
    marginTop: 2,
  },
  emptyListText: { color: c.text.secondary, fontSize: 13 },
  showMoreBtn: { marginTop: spacing.sm, paddingVertical: 10, alignItems: 'center' },
  showMoreText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: spacing.sm,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  rowBody: { flex: 1, minWidth: 0 },
  rowTitle: { color: c.text.primary, fontWeight: '600', fontSize: 15 },
  rowMeta: { color: c.text.secondary, fontSize: 12.5, lineHeight: 17 },
  rowAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  empty: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: c.bg.canvas,
    padding: 24,
  },
  emptyTitle: { marginTop: 12, fontSize: 16, fontWeight: '800', color: c.text.primary },
  emptyText: { color: c.text.secondary, fontSize: 13, textAlign: 'center', lineHeight: 19, marginTop: 8 },
  emptyBtn: { marginTop: 16, paddingHorizontal: 18, paddingVertical: 11, borderRadius: radii.md, backgroundColor: c.accent.primary },
  emptyBtnText: { color: c.text.inverse, fontWeight: '700', fontSize: 14 },
});
