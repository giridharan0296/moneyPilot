// ----------------------------------------------------------------------------
// BudgetHistoryScreen: how one budget went in each finished period.
// Spending comes from expenses (in base currency), so history reaches back
// to the first expense, even before the budget was made. Limits come from
// the budget's amountHistory; periods from before it was recorded use the
// earliest known limit and are marked with *.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo } from 'react';
import { ScrollView, Text, View } from 'react-native';

import BudgetProgressBar from '../components/BudgetProgressBar';
import CategoryIcon from '../components/CategoryIcon';
import { EmptyState } from '../components/UiPrimitives';
import { useBudgets } from '../contexts/BudgetContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import {
  budgetDisplayLabel,
  budgetHistory,
  expensesInBase,
  historyPeriodLabel,
  historySummary,
  periodLabel,
} from '../lib/budget';
import { formatMoney } from '../lib/currency';
import { usePeriodPrefs } from '../lib/periodPrefs';

const UNIT = { monthly: 'month', weekly: 'week', yearly: 'year' };

export default function BudgetHistoryScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { budgets } = useBudgets();
  const { categories, baseCurrency, fxRates } = useSettings();
  const { expenses } = useTransactions();
  const periodPrefs = usePeriodPrefs();

  const budget = budgets.find((b) => b.id === route.params?.budgetId) ?? null;
  const expenseCategories = categories.expense ?? [];
  const label = budget ? budgetDisplayLabel(budget, expenseCategories) : '';

  useLayoutEffect(() => {
    if (label) navigation.setOptions({ headerTitle: `${label} history` });
  }, [navigation, label]);

  const history = useMemo(
    () => (budget ? budgetHistory(budget, expensesInBase(expenses, fxRates, baseCurrency)) : []),
    [budget, expenses, fxRates, baseCurrency, periodPrefs],
  );
  const summary = historySummary(history);
  const money = (n) => formatMoney(n, baseCurrency);

  if (!budget) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <EmptyState icon="target" title="Budget not found" body="It may have been deleted." tint={colors.accent.primary} />
      </ScrollView>
    );
  }

  const unit = UNIT[budget.period] ?? 'period';
  const category = budget.categoryId
    ? (expenseCategories.find((c) => c.id === budget.categoryId) ?? { label })
    : { label, icon: 'wallet', color: colors.accent.primary };
  const anyEstimated = history.some((h) => !h.limitKnown);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.headRow}>
        <CategoryIcon category={category} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.title} numberOfLines={1}>{label}</Text>
          <Text style={styles.small}>{periodLabel(budget.period)} limit {money(budget.amount)}</Text>
        </View>
      </View>

      {history.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="No history yet"
          body={`Once a ${unit} with spending ends, it shows here with how you did against the limit.`}
          tint={colors.accent.primary}
        />
      ) : (
        <>
          <View style={styles.summary}>
            <Text style={styles.sectionLabel}>Last {summary.periods} {unit}{summary.periods === 1 ? '' : 's'}</Text>
            <Text style={styles.big}>
              Within budget {summary.within} of {summary.periods}
            </Text>
            <View style={styles.statRow}>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Average spend</Text>
                <Text style={styles.statValue}>{money(summary.averageSpent)}</Text>
                <Text style={styles.small}>a {unit}</Text>
              </View>
              <View style={styles.stat}>
                <Text style={styles.statLabel}>Total over</Text>
                <Text style={[styles.statValue, summary.totalOver > 0 && { color: colors.accent.expense }]}>
                  {money(summary.totalOver)}
                </Text>
                <Text style={styles.small}>across over-budget {unit}s</Text>
              </View>
            </View>
          </View>

          <View style={styles.list}>
            {history.map((h, i) => (
              <View key={h.start.toISOString()} style={[styles.row, i > 0 && styles.rowBorder]}>
                <View style={styles.rowHead}>
                  <Text style={styles.rowTitle}>{historyPeriodLabel(budget.period, h.start, h.end)}</Text>
                  <View style={[styles.badge, h.within ? styles.badgeOk : styles.badgeOver]}>
                    <Text style={[styles.badgeText, { color: h.within ? colors.state.successSurfaceText : colors.state.errorSurfaceText }]}>
                      {h.within ? 'Within' : 'Over'}
                    </Text>
                  </View>
                </View>
                <BudgetProgressBar
                  compact
                  spent={h.spent}
                  amount={h.limit}
                  percent={h.percent}
                  status={h.within ? (h.percent >= 80 ? 'warn' : 'safe') : 'over'}
                />
                <View style={styles.rowHead}>
                  <Text style={styles.small}>
                    {money(h.spent)} of {money(h.limit)}{h.limitKnown ? '' : '*'}
                  </Text>
                  <Text style={[styles.diff, { color: h.within ? colors.accent.income : colors.accent.expense }]}>
                    {money(h.within ? h.under : h.over)} {h.within ? 'under' : 'over'}
                  </Text>
                </View>
              </View>
            ))}
          </View>

          {anyEstimated ? (
            <Text style={styles.small}>
              * Limit history starts when you set or change this budget. Earlier {unit}s use the oldest limit we know.
            </Text>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },
  headRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { fontSize: 18, fontWeight: '800', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  summary: {
    backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1,
    borderRadius: 18, padding: 16, gap: 8,
  },
  big: { fontSize: 20, fontWeight: '800', color: c.text.primary },
  statRow: { flexDirection: 'row', gap: 12, marginTop: 4 },
  stat: { flex: 1, backgroundColor: c.bg.surfaceAlt, borderRadius: 14, padding: 12, gap: 2 },
  statLabel: { fontSize: 12, fontWeight: '600', color: c.text.secondary },
  statValue: { fontSize: 17, fontWeight: '800', color: c.text.primary },
  list: {
    backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1,
    borderRadius: 18, paddingHorizontal: 16,
  },
  row: { paddingVertical: 14, gap: 8 },
  rowBorder: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text.primary },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeOk: { backgroundColor: c.state.successSurface },
  badgeOver: { backgroundColor: c.state.errorSurface },
  badgeText: { fontSize: 12, fontWeight: '700' },
  diff: { fontSize: 13, fontWeight: '700' },
});
