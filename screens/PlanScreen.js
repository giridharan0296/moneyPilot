// ----------------------------------------------------------------------------
// PlanScreen — landing for the Plan tab: what needs attention, how budgets and
// goals are doing, and what is coming up. Budgets/Goals editing lives on the
// PlansScreen pushed from here.
// ----------------------------------------------------------------------------

import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import NeedsYouCard from '../components/home/NeedsYouCard';
import { useAiInsights } from '../contexts/AiInsightsContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import useHomeSignals from '../hooks/useHomeSignals';
import { formatMoneyDisplay } from '../lib/currency';
import { layout } from '../lib/theme';

const MAX_BUDGETS = 3;
const MAX_GOALS = 2;

export default function PlanScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency } = useSettings();
  const { nextActions, budgetRows, goalRows } = useHomeSignals();
  const { configured: aiConfigured, insights } = useAiInsights();
  const { rules } = useRecurring();
  const { items: plannedItems } = usePlannedPayments();

  const money = (n) => formatMoneyDisplay(n, baseCurrency);
  const go = (target) => navigation.navigate(...target);
  const openMore = (screen) => navigation.navigate(screen);
  const openPlans = (tab) => navigation.navigate('Plans', { tab });

  const aiCount = insights?.length ?? 0;
  const ruleCount = (rules ?? []).filter((rule) => rule.active !== false).length;
  const pendingCount = (plannedItems ?? []).filter((item) => item.status === 'pending').length;
  const barColor = { over: colors.accent.expense, warn: colors.accent.warning, safe: colors.accent.income };

  const sectionHead = (title, onManage) => (
    <View style={styles.sectionHead}>
      <Text style={styles.sectionTitle} accessibilityRole="header">{title.toUpperCase()}</Text>
      {onManage ? (
        <TouchableOpacity onPress={onManage} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Manage ${title}`}>
          <Text style={styles.link}>Manage</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <NeedsYouCard actions={nextActions} onPress={go} />

      <View>
        {sectionHead('Budgets', () => openPlans('budgets'))}
        <View style={[styles.card, styles.padded]}>
          {budgetRows.length === 0 ? (
            <Text style={styles.small}>No budgets yet. Set a limit to see what is safe to spend.</Text>
          ) : budgetRows.slice(0, MAX_BUDGETS).map((row) => (
            <View key={row.id} style={styles.progressRow}>
              <View style={styles.progressHead}>
                <Text style={styles.name} numberOfLines={1}>{row.label}</Text>
                <Text style={styles.small} numberOfLines={1}>
                  <Text style={styles.strong}>{money(row.spent)}</Text> of {money(row.amount)}
                </Text>
              </View>
              <View style={styles.track}>
                <View
                  style={[
                    styles.fill,
                    { width: `${Math.min(100, row.percent)}%`, backgroundColor: barColor[row.status] ?? colors.accent.income },
                  ]}
                />
              </View>
            </View>
          ))}
        </View>
      </View>

      <View>
        {sectionHead('Goals', () => openPlans('goals'))}
        <View style={styles.card}>
          {goalRows.length === 0 ? (
            <Text style={[styles.small, styles.padded]}>No goals yet. Add one to track what you are saving for.</Text>
          ) : goalRows.slice(0, MAX_GOALS).map((row, index) => (
            <View key={row.id} style={[styles.goalRow, index > 0 && styles.divider]}>
              <View style={[styles.tile, { backgroundColor: colors.state.successSurface }]}>
                <AppIcon name={row.icon ?? 'target'} size={20} color={colors.accent.income} />
              </View>
              <View style={styles.goalCopy}>
                <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                <Text style={styles.small} numberOfLines={1}>{money(row.current)} of {money(row.target)}</Text>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.min(100, row.percent * 100)}%`,
                        backgroundColor: row.status === 'behind' ? colors.accent.warning : colors.accent.income,
                      },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))}
        </View>
      </View>

      <View>
        {sectionHead('Upcoming')}
        <MenuGroup>
          <MenuRow
            grouped
            first
            icon="calendar-repeat"
            title="Repeating"
            description={`${ruleCount} rule${ruleCount === 1 ? '' : 's'} · salary, rent, SIPs`}
            tint={colors.accent.income}
            onPress={() => openMore('RecurringTransactions')}
          />
          <MenuRow
            grouped
            icon="calendar-pin"
            title="One-off payments"
            description={pendingCount > 0 ? `${pendingCount} pending` : 'Nothing pending'}
            tint={colors.accent.transfer}
            onPress={() => openMore('PlannedPayments')}
          />
          <MenuRow
            grouped
            icon="trending-up"
            title="Cash flow forecast"
            description="Your balance up to 180 days out"
            tint={colors.accent.orange}
            onPress={() => openMore('CashFlow')}
          />
          <MenuRow
            grouped
            icon="sparkles"
            title="AI review"
            description={aiConfigured
              ? (aiCount > 0 ? `${aiCount} to review` : 'Generate a review of your month')
              : 'An optional review of your month'}
            tint={colors.accent.investment}
            onPress={() => navigation.navigate('InsightsHome')}
          />
        </MenuGroup>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: layout.screenPadding, paddingTop: 4, paddingBottom: 48, gap: 16 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sectionTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  card: { backgroundColor: c.bg.surface, borderRadius: layout.cardRadius, borderWidth: 1, borderColor: c.border.subtle },
  padded: { padding: 14, gap: 14 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  progressRow: { gap: 7 },
  progressHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  name: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  strong: { fontWeight: '700', color: c.text.primary },
  track: { height: 7, borderRadius: 4, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  fill: { height: 7, borderRadius: 4 },
  goalRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  goalCopy: { flex: 1, minWidth: 0, gap: 3 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
});
