// ----------------------------------------------------------------------------
// BudgetReportSection: the body of Reports → Budgets. A scorecard, a grid of
// monthly budgets by month (green within, red over; a row opens that
// budget's history), and "Limits to adjust" with a button that opens the
// budget editor with the suggested amount filled in.
// ----------------------------------------------------------------------------

import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import CategoryIcon from './CategoryIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { budgetDisplayLabel } from '../lib/budget';
import { formatMoneyDisplay } from '../lib/currency';

const monthLetter = (d) => d.toLocaleDateString(undefined, { month: 'narrow' });

// Short line for the collapsed section header.
export function budgetReportHint(report, baseCurrency) {
  if (report.rows.length === 0) return 'How your monthly budgets went, month by month.';
  const over = report.totalOver > 0 ? ` · ${formatMoneyDisplay(report.totalOver, baseCurrency)} over` : '';
  return `Kept ${report.kept} of ${report.counted}${over}`;
}

export default function BudgetReportSection({ report, months, categories, baseCurrency, navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const money = (n) => formatMoneyDisplay(n, baseCurrency);
  const label = (b) => budgetDisplayLabel(b, categories);
  const iconFor = (b) => (b.categoryId
    ? (categories.find((c) => c.id === b.categoryId) ?? { label: label(b) })
    : { label: label(b), icon: 'wallet', color: colors.accent.primary });

  if (report.rows.length === 0) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.small}>
          {months === 0 && report.monthlyCount > 0
            ? 'No month of this financial year has finished yet. Your budgets show here from 1 May.'
            : report.otherPeriods > 0
            ? 'This report covers monthly budgets. Your weekly and yearly budgets have their history on the Budgets screen.'
            : 'Once a month with spending ends, each monthly budget shows here with how it did against its limit.'}
        </Text>
        <TouchableOpacity onPress={() => navigation.navigate('Budgets', { tab: 'budgets' })} accessibilityRole="button">
          <Text style={styles.link}>Open budgets ›</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const unit = months === 1 ? 'month' : 'months';
  return (
    <View style={styles.wrap}>
      <View style={{ gap: 2 }}>
        <Text style={styles.big}>Kept {report.kept} of {report.counted} times</Text>
        <Text style={styles.small}>
          {report.rows.length} monthly budget{report.rows.length === 1 ? '' : 's'} over the last {months} finished {unit}
        </Text>
      </View>

      <View style={styles.statRow}>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Total over</Text>
          <Text style={[styles.statValue, report.totalOver > 0 && { color: colors.accent.expense }]}>{money(report.totalOver)}</Text>
          <Text style={styles.small}>in over-budget months</Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Most often over</Text>
          <Text style={styles.statValue} numberOfLines={1}>{report.mostOver ? label(report.mostOver.budget) : 'None'}</Text>
          <Text style={styles.small}>
            {report.mostOver ? `${report.mostOver.over} of ${report.mostOver.months.length} months` : 'Every budget kept'}
          </Text>
        </View>
      </View>

      <View style={styles.grid} accessibilityLabel="Budgets by month, green within, red over">
        <View style={styles.gridRow}>
          <View style={styles.gridLabel} />
          {report.columns.map((d) => (
            <Text key={d.toISOString()} style={styles.gridMonth}>{monthLetter(d)}</Text>
          ))}
        </View>
        {report.rows.map((r) => {
          // Shorter histories line up with the newest columns.
          const pad = report.columns.length - r.months.length;
          return (
            <TouchableOpacity
              key={r.budget.id}
              style={styles.gridRow}
              activeOpacity={0.6}
              onPress={() => navigation.navigate('BudgetHistory', { budgetId: r.budget.id })}
              accessibilityRole="button"
              accessibilityLabel={`${label(r.budget)}: kept ${r.kept} of ${r.months.length} months. Open history`}
            >
              <View style={styles.gridLabel}>
                <CategoryIcon category={iconFor(r.budget)} size={13} bare />
                <Text style={styles.gridName} numberOfLines={1}>{label(r.budget)}</Text>
              </View>
              {Array.from({ length: pad }, (_, i) => <View key={`pad${i}`} style={[styles.cell, styles.cellEmpty]} />)}
              {r.months.map((h) => (
                <View
                  key={h.start.toISOString()}
                  style={[styles.cell, { backgroundColor: h.within ? colors.accent.income : colors.accent.expense }]}
                />
              ))}
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.legend}>
        <View style={styles.legendItem}><View style={[styles.swatch, { backgroundColor: colors.accent.income }]} /><Text style={styles.small}>Within</Text></View>
        <View style={styles.legendItem}><View style={[styles.swatch, { backgroundColor: colors.accent.expense }]} /><Text style={styles.small}>Over</Text></View>
        <Text style={[styles.small, { marginLeft: 'auto' }]}>Tap a budget for its history</Text>
      </View>

      {report.suggestions.length > 0 ? (
        <View style={{ gap: 10 }}>
          <Text style={styles.sectionLabel}>Limits to adjust</Text>
          {report.suggestions.map((s) => {
            const b = s.row.budget;
            const raise = s.kind === 'raise';
            return (
              <View key={b.id} style={styles.suggestion}>
                <View style={styles.suggestionHead}>
                  <CategoryIcon category={iconFor(b)} size={16} bare />
                  <Text style={styles.suggestionTitle} numberOfLines={1}>
                    {label(b)} {raise ? 'is over most months' : 'is rarely used'}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: raise ? colors.state.errorSurface : colors.state.successSurface }]}>
                    <Text style={[styles.pillText, { color: raise ? colors.state.errorSurfaceText : colors.state.successSurfaceText }]}>
                      {raise ? `${s.row.over} of ${s.months} over` : `${Math.round(s.row.averagePercent)}% on average`}
                    </Text>
                  </View>
                </View>
                <Text style={styles.small}>
                  {raise
                    ? `You spend about ${money(s.row.averageSpent)} a month against a ${money(b.amount)} limit. Raise it to match, or keep it and cut back.`
                    : `You spend about ${money(s.row.averageSpent)} a month against ${money(b.amount)}. A ${money(s.amount)} limit frees ${money(s.frees)} a month for savings.`}
                </Text>
                <TouchableOpacity
                  style={styles.button}
                  onPress={() => navigation.navigate('Budgets', { tab: 'budgets', editBudgetId: b.id, suggestedAmount: s.amount })}
                  accessibilityRole="button"
                >
                  <AppIcon name={raise ? 'trending-up' : 'trending-down'} size={14} color={colors.accent.primary} strokeWidth={2.4} />
                  <Text style={styles.buttonText}>{raise ? 'Raise' : 'Lower'} to {money(s.amount)}</Text>
                </TouchableOpacity>
              </View>
            );
          })}
          <Text style={styles.small}>Buttons open the budget editor with this amount filled in. Nothing changes until you save.</Text>
        </View>
      ) : null}

      {report.otherPeriods > 0 ? (
        <Text style={styles.small}>
          Weekly and yearly budgets aren't in this grid; each has its own history on the Budgets screen.
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: { gap: 14, paddingTop: 4 },
  big: { fontSize: 20, fontWeight: '800', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  statRow: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, borderWidth: 1, borderColor: c.border.subtle, borderRadius: 14, padding: 12, gap: 2 },
  statLabel: { fontSize: 12, fontWeight: '600', color: c.text.secondary },
  statValue: { fontSize: 17, fontWeight: '800', color: c.text.primary },
  grid: { gap: 4 },
  gridRow: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 24 },
  gridLabel: { width: 104, flexDirection: 'row', alignItems: 'center', gap: 6, paddingRight: 4 },
  gridName: { flex: 1, fontSize: 12.5, fontWeight: '600', color: c.text.primary },
  gridMonth: { flex: 1, textAlign: 'center', fontSize: 10, color: c.text.muted },
  cell: { flex: 1, height: 18, borderRadius: 4 },
  cellEmpty: { backgroundColor: c.bg.surfaceAlt },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  suggestion: { borderWidth: 1, borderColor: c.border.subtle, borderRadius: 14, padding: 12, gap: 8 },
  suggestionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  suggestionTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: c.text.primary },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  button: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft,
    borderRadius: 999, paddingHorizontal: 14, paddingVertical: 7,
  },
  buttonText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
