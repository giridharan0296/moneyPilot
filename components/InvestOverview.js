import { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import GoldChitPanel from './GoldChitPanel';
import { useNetWorth } from '../contexts/NetWorthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import useCachedQuotes from '../hooks/useCachedQuotes';
import { withAlpha } from '../lib/colorAlpha';
import { formatMoneyDisplay } from '../lib/currency';
import { summarizeOpenChitSchemes } from '../lib/goldChit';
import { computePortfolioSummary } from '../lib/portfolioHoldings';
import { radii, spacing } from '../lib/theme';

// What the top of the Investments half shows:
//   - a summary of how the investments are doing (invested, value, gain)
//   - the two analysis tools as labelled buttons
//   - gold chits folded to one row
// The investment log and chart follow, from the list underneath.

function SummaryCard({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { holdings } = usePortfolio();
  const { investments } = useTransactions();
  const { isPortfolioSymbolHidden } = useNetWorth();
  const { baseCurrency } = useSettings();
  const quotes = useCachedQuotes();

  // The same figures the Portfolio screen shows.
  const summary = useMemo(
    () => computePortfolioSummary(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden }),
    [holdings, investments, quotes, isPortfolioSymbolHidden],
  );
  if (!summary.count) return null;

  const up = summary.totalPnL >= 0;
  const tone = up ? colors.accent.income : colors.accent.expense;
  return (
    <TouchableOpacity
      style={styles.summary}
      onPress={() => navigation.navigate('Portfolio')}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Open portfolio"
    >
      <View style={styles.summaryHead}>
        <Text style={styles.summaryLabel}>CURRENT VALUE</Text>
        <Text style={styles.summaryLink}>Portfolio ›</Text>
      </View>
      <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {formatMoneyDisplay(summary.totalValue, baseCurrency)}
      </Text>
      <Text style={[styles.summaryGain, { color: tone }]}>
        {up ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(summary.totalPnL), baseCurrency)}
        {` · ${up ? '+' : '−'}${Math.abs(summary.pnlPct).toFixed(2)}%`}
      </Text>
      <Text style={styles.summaryFoot}>
        Invested {formatMoneyDisplay(summary.totalCost, baseCurrency)} · {summary.count} holding{summary.count === 1 ? '' : 's'}
      </Text>
    </TouchableOpacity>
  );
}

function ActionButton({ icon, tint, title, sub, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      style={styles.action}
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={title}
    >
      <View style={[styles.actionIcon, { backgroundColor: withAlpha(tint, 0.12) }]}>
        <AppIcon name={icon} size={20} color={tint} strokeWidth={2.1} />
      </View>
      <Text style={styles.actionTitle}>{title}</Text>
      <Text style={styles.actionSub} numberOfLines={2}>{sub}</Text>
    </TouchableOpacity>
  );
}

function GoldChitFold({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { investments } = useTransactions();
  const [open, setOpen] = useState(false);
  const count = useMemo(() => summarizeOpenChitSchemes(investments).length, [investments]);
  if (count === 0) return null;
  return (
    <View style={styles.fold}>
      <TouchableOpacity
        style={styles.foldRow}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.foldTitle}>Gold chits</Text>
        <Text style={styles.foldMeta}>{count} open</Text>
        <AppIcon name={open ? 'chevron-down' : 'chevron-right'} size={16} color={colors.text.muted} strokeWidth={2.2} />
      </TouchableOpacity>
      {open ? <GoldChitPanel navigation={navigation} /> : null}
    </View>
  );
}

export default function InvestOverview({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  return (
    <View style={styles.wrap}>
      <SummaryCard navigation={navigation} />
      <View style={styles.actions}>
        <ActionButton
          icon="target"
          tint={colors.accent.orange}
          title="Rebalance"
          sub="Compare with your targets"
          onPress={() => navigation.navigate('PortfolioBalance')}
        />
        <ActionButton
          icon="bar-chart-2"
          tint={colors.accent.primary}
          title="Market mix"
          sub="Stocks, funds, ETFs"
          onPress={() => navigation.navigate('MarketAllocation')}
        />
      </View>
      <GoldChitFold navigation={navigation} />
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: { marginBottom: 14, gap: spacing.md },
  summary: {
    backgroundColor: c.bg.surface, borderRadius: radii.xl, padding: spacing.lg,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  summaryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  summaryLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: c.text.secondary },
  summaryLink: { fontSize: 12, fontWeight: '800', color: c.accent.primary },
  summaryValue: { fontSize: 30, fontWeight: '800', color: c.text.primary, marginTop: 4 },
  summaryGain: { fontSize: 14, fontWeight: '800', marginTop: 4 },
  summaryFoot: { fontSize: 12, color: c.text.secondary, marginTop: 6 },
  actions: { flexDirection: 'row', gap: spacing.md },
  action: {
    flex: 1, backgroundColor: c.bg.surface, borderRadius: radii.lg, padding: spacing.md,
    borderWidth: 1, borderColor: c.border.subtle, gap: 4,
  },
  actionIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  actionTitle: { fontSize: 14, fontWeight: '800', color: c.text.primary },
  actionSub: { fontSize: 11, lineHeight: 15, color: c.text.secondary },
  fold: { gap: spacing.sm },
  foldRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: spacing.lg,
    backgroundColor: c.bg.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: c.border.subtle,
  },
  foldTitle: { flex: 1, fontSize: 14, fontWeight: '700', color: c.text.primary },
  foldMeta: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
});
