// ----------------------------------------------------------------------------
// GoalHistoryScreen: one savings goal's money over time.
//   - how far along it is, and where its money sits (set aside per account,
//     or the accounts linked whole)
//   - money added per month for the last 6 months (net of take-outs)
//   - every add / take-out, newest first; a mistaken one can be removed
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import GoalProgressBar from '../components/GoalProgressBar';
import { EmptyState } from '../components/UiPrimitives';
import { useGoals } from '../contexts/GoalsContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { baseAmountOf, formatMoneyDisplay } from '../lib/currency';
import { showDialog } from '../lib/dialog';
import {
  computeGoalProgress,
  goalCountMode,
  goalCountsEntries,
  goalInputsInBase,
  goalMonthlyAdded,
  goalSetAsideByAccount,
  removeGoalEntryBalanced,
} from '../lib/goals';

const fmtDate = (iso) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function GoalHistoryScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { goals, removeGoalEntry } = useGoals();
  const { accounts, baseCurrency, fxRates } = useSettings();
  const { assets } = useNetWorth();
  const { expenses } = useTransactions();
  const goal = goals.find((g) => g.id === route.params?.goalId) ?? null;
  const money = (n) => formatMoneyDisplay(n, baseCurrency, { exact: true });

  useLayoutEffect(() => {
    if (goal) navigation.setOptions({ headerTitle: goal.name });
  }, [navigation, goal?.name]);

  const progress = useMemo(() => {
    if (!goal) return null;
    const inputs = goalInputsInBase({ assets, expenses }, fxRates, baseCurrency);
    return computeGoalProgress(goal, { ...inputs, accounts });
  }, [goal, assets, expenses, fxRates, baseCurrency, accounts]);

  if (!goal || !progress) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <EmptyState icon="target" title="Goal not found" body="It may have been deleted." tint={colors.accent.primary} />
      </ScrollView>
    );
  }

  const mode = goalCountMode(goal);
  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label ?? 'Deleted account';
  const held = [...goalSetAsideByAccount(goal)];
  const linked = mode === 'linked'
    ? [
      ...(goal.linkedAccountIds ?? []).map((id) => ({
        id,
        label: accountLabel(id),
        // Assets keep their own currency; progress is in base, so convert.
        value: assets.filter((a) => a.linkedAccountId === id)
          .reduce((s, a) => s + (Number(baseAmountOf(a, fxRates, baseCurrency, 'value')) || 0), 0),
      })),
      ...(goal.linkedAssetIds ?? []).map((id) => {
        const a = assets.find((x) => x.id === id);
        return a ? { id, label: a.name, value: Number(baseAmountOf(a, fxRates, baseCurrency, 'value')) || 0 } : null;
      }).filter(Boolean),
    ]
    : [];
  const months = goalMonthlyAdded(goal, 6);
  const peak = Math.max(1, ...months.map((m) => Math.abs(m.net)));
  const entries = [...(goal.entries ?? [])].sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
  const remaining = Math.max(0, progress.target - progress.current);

  const confirmRemove = (entry) => {
    const { trimmed } = removeGoalEntryBalanced(goal.entries ?? [], entry.id);
    const trimmedTotal = trimmed.reduce((s, t) => s + t.amount, 0);
    const trimNote = trimmedTotal > 0
      ? ` You took out ${money(trimmedTotal)} of it later, so ${trimmed.length === 1 ? 'that take-out is' : 'those take-outs are'} ${trimmed.every((t) => t.removed) ? 'removed' : 'reduced'} too.`
      : '';
    showDialog(
      'Remove this entry?',
      `${entry.type === 'add' ? 'Added' : 'Took out'} ${money(entry.amount)} on ${fmtDate(entry.date)}. Use this to fix a mistake; the goal and ${accountLabel(entry.accountId)} update to match.${trimNote}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: () => removeGoalEntry(goal.id, entry.id) },
      ],
    );
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.sectionLabel}>Saved so far</Text>
        <Text style={styles.big}>
          {money(progress.current)} <Text style={styles.small}>of {money(progress.target)}</Text>
        </Text>
        <GoalProgressBar percent={progress.percent} status={progress.status} />
        <Text style={styles.small}>
          {remaining <= 0
            ? 'Target reached.'
            : progress.monthlyNeeded > 0
              ? `${money(remaining)} to go · about ${money(progress.monthlyNeeded)} a month to finish on time`
              : `${money(remaining)} to go`}
        </Text>

        {linked.length > 0 || held.length > 0 ? (
          <View style={styles.breakdown}>
            {linked.map((l) => (
              <View key={`l_${l.id}`} style={styles.kv}>
                <Text style={styles.kvLabel} numberOfLines={1}>{l.label} · linked whole</Text>
                <Text style={styles.kvValue}>{money(l.value)}</Text>
              </View>
            ))}
            {held.map(([id, amount]) => (
              <View key={id} style={styles.kv}>
                <Text style={styles.kvLabel} numberOfLines={1}>Set aside in {accountLabel(id)}</Text>
                <Text style={styles.kvValue}>{money(amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {goalCountsEntries(goal) || entries.length > 0 ? (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>Added each month</Text>
            <View style={styles.chart}>
              {months.map((m) => (
                <View key={m.start.toISOString()} style={styles.col}>
                  <View style={styles.barArea}>
                    <View
                      style={[styles.bar, {
                        height: `${Math.round((Math.abs(m.net) / peak) * 100)}%`,
                        backgroundColor: m.net >= 0 ? colors.accent.primary : colors.accent.expense,
                      }]}
                    />
                  </View>
                  <Text style={styles.colLabel}>{m.start.toLocaleDateString(undefined, { month: 'short' })}</Text>
                  <Text style={styles.colValue} numberOfLines={1}>{m.net === 0 ? '0' : money(m.net)}</Text>
                </View>
              ))}
            </View>
            <Text style={styles.small}>Whenever you can: a month with nothing is fine. Net of money taken out.</Text>
          </View>

          <Text style={styles.sectionLabel}>Activity</Text>
          {entries.length === 0 ? (
            <Text style={styles.small}>Nothing added yet. Use Add money on the goal card.</Text>
          ) : (
            <View style={styles.list}>
              {entries.map((e, i) => {
                const add = e.type === 'add';
                return (
                  <View key={e.id} style={[styles.row, i > 0 && styles.rowBorder]}>
                    <View style={[styles.dot, { backgroundColor: add ? colors.state.successSurface : colors.state.errorSurface }]}>
                      <AppIcon name={add ? 'plus' : 'arrow-down-right'} size={16} color={add ? colors.state.successSurfaceText : colors.state.errorSurfaceText} strokeWidth={2.4} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.rowTitle}>{add ? 'Added' : 'Took out'}{e.note ? ` · ${e.note}` : ''}</Text>
                      <Text style={styles.small} numberOfLines={1}>
                        {fmtDate(e.date)} · {add ? 'from' : 'freed in'} {accountLabel(e.accountId)}
                      </Text>
                    </View>
                    <Text style={[styles.amount, { color: add ? colors.accent.income : colors.accent.expense }]}>
                      {add ? '+' : '−'}{money(e.amount)}
                    </Text>
                    <TouchableOpacity onPress={() => confirmRemove(e)} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove this entry">
                      <AppIcon name="x" size={14} color={colors.text.muted} strokeWidth={2.4} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}
        </>
      ) : null}

      {mode === 'linked' ? (
        <Text style={styles.small}>
          Linked accounts count in full and grow on their own. Their deposits, interest and growth show in each account's activity.
        </Text>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 40, gap: 14, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18, padding: 16, gap: 10 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  big: { fontSize: 24, fontWeight: '800', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, fontWeight: '400' },
  breakdown: { borderTopWidth: 1, borderTopColor: c.border.subtle, paddingTop: 6 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 5 },
  kvLabel: { flex: 1, fontSize: 13, color: c.text.secondary },
  kvValue: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  chart: { flexDirection: 'row', gap: 8, alignItems: 'flex-end' },
  col: { flex: 1, alignItems: 'center', gap: 4 },
  barArea: { height: 90, width: '100%', justifyContent: 'flex-end' },
  bar: { width: '100%', borderTopLeftRadius: 6, borderTopRightRadius: 6, minHeight: 2 },
  colLabel: { fontSize: 11, color: c.text.muted },
  colValue: { fontSize: 11, fontWeight: '700', color: c.text.primary },
  list: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18, paddingHorizontal: 16 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  rowBorder: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  dot: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  amount: { fontSize: 14, fontWeight: '800' },
});
