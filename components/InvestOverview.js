import { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import AppIcon from './AppIcon';
import GoldChitPanel from './GoldChitPanel';
import { useAllocation } from '../contexts/AllocationContext';
import { useLoans } from '../contexts/LoansContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { computeDebtToIncome } from '../lib/debtToIncome';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { computeAccountBalances } from '../lib/accountBalances';
import { normalizeCreditLimit, summarizeUtilization } from '../lib/creditUtilization';
import useCachedQuotes from '../hooks/useCachedQuotes';
import { formatMoneyDisplay } from '../lib/currency';
import { summarizeOpenChitSchemes } from '../lib/goldChit';
import { MARKET_CATEGORY_IDS, computeMarketAllocation } from '../lib/marketAllocation';
import { computeAllocationDrift, computeCurrentAllocation } from '../lib/portfolioAllocation';
import { buildDisplayHoldings, computePortfolioSummary } from '../lib/portfolioHoldings';
import { radii, spacing } from '../lib/theme';

// What the top of the Investments half shows:
//   - a summary of how the investments are doing (invested, value, gain)
//   - risk management: EMI load, card use, and the two allocation tools
//   - gold chits folded to one row
// The investment log and chart follow, from the list underneath.

function SummaryCard({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { holdings, instrumentPrefs } = usePortfolio();
  const { investments } = useTransactions();
  const { isPortfolioSymbolHidden } = useNetWorth();
  const { baseCurrency } = useSettings();
  const quotes = useCachedQuotes();

  // The same figures the Portfolio screen shows.
  const summary = useMemo(
    () => computePortfolioSummary(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, quotes, isPortfolioSymbolHidden, instrumentPrefs],
  );
  if (!summary.count) return null;

  const up = summary.totalPnL >= 0;
  return (
    <TouchableOpacity
      style={styles.summary}
      onPress={() => navigation.navigate('Portfolio')}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel="Open portfolio"
    >
      <View style={styles.spread}>
        <Text style={styles.sectionLabel}>Current value</Text>
        <Text style={styles.link}>Portfolio</Text>
      </View>
      <Text style={styles.summaryValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {formatMoneyDisplay(summary.totalValue, baseCurrency)}
      </Text>
      <View style={styles.summaryFoot}>
        <View style={[styles.pill, { backgroundColor: up ? colors.state.successSurface : colors.state.errorSurface }]}>
          <Text style={[styles.pillText, { color: up ? colors.accent.income : colors.accent.expense }]}>
            {up ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(summary.totalPnL), baseCurrency)}
            {` · ${up ? '+' : '−'}${Math.abs(summary.pnlPct).toFixed(2)}%`}
          </Text>
        </View>
        <Text style={styles.small}>
          Invested {formatMoneyDisplay(summary.totalCost, baseCurrency)} · {summary.count} holding{summary.count === 1 ? '' : 's'}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

// Percent ring: 64 box, radius 26, stroke 8.
const RING_LENGTH = 2 * Math.PI * 26;

function LoadRing({ pct, color }) {
  const colors = useThemeColors();
  const filled = (Math.min(100, Math.max(0, pct)) / 100) * RING_LENGTH;
  return (
    <Svg width={64} height={64} viewBox="0 0 64 64">
      <Circle cx={32} cy={32} r={26} fill="none" stroke={colors.bg.surfaceAlt} strokeWidth={8} />
      {filled > 0 ? (
        <Circle
          cx={32}
          cy={32}
          r={26}
          fill="none"
          stroke={color}
          strokeWidth={8}
          strokeLinecap="round"
          strokeDasharray={`${filled} ${RING_LENGTH}`}
          transform="rotate(-90 32 32)"
        />
      ) : null}
    </Svg>
  );
}

const LEVEL_LABEL = { low: 'Healthy', watch: 'Watch', high: 'High' };

function LoadCard({ label, pct, level, detail, onPress, a11y }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const tone = {
    low: { bg: colors.state.successSurface, fg: colors.accent.income, ring: colors.accent.income },
    watch: { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText, ring: colors.accent.warning },
    high: { bg: colors.state.errorSurface, fg: colors.accent.expense, ring: colors.accent.expense },
  }[level];
  return (
    <TouchableOpacity style={styles.tile} onPress={onPress} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={a11y}>
      <Text style={styles.tileLabel}>{label}</Text>
      <View style={styles.ringRow}>
        <LoadRing pct={pct} color={tone.ring} />
        <Text style={styles.ringPct}>{Math.round(pct)}%</Text>
      </View>
      <View style={[styles.pill, styles.pillStart, { backgroundColor: tone.bg }]}>
        <Text style={[styles.pillText, { color: tone.fg }]}>{LEVEL_LABEL[level]}</Text>
      </View>
      <Text style={styles.small}>{detail}</Text>
    </TouchableOpacity>
  );
}

// EMI load and overall card use, each shown once it has real data behind it.
// `header` renders above the cards only when there is something to show.
export function LoadCards({ navigation, header = null }) {
  const styles = useThemedStyles(makeStyles);
  const { accounts, baseCurrency, fxRates } = useSettings();
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { loans } = useLoans();

  const debt = useMemo(
    () => computeDebtToIncome({ loans, income, fxRates, baseCurrency }),
    [loans, income, fxRates, baseCurrency],
  );
  const cardUse = useMemo(() => {
    if (!accounts.some((a) => normalizeCreditLimit(a.creditLimit) != null)) return null;
    const balances = computeAccountBalances({
      accounts, income, expenses, investments, transfers, fxRates, baseCurrency,
      asOf: new Date().toISOString(),
    });
    return summarizeUtilization({ accounts, balances, fxRates, baseCurrency });
  }, [accounts, income, expenses, investments, transfers, fxRates, baseCurrency]);

  if (!debt && !cardUse) return null;
  const tiles = (
    <View style={styles.tileRow}>
      {debt ? (
        <LoadCard
          label="EMI load"
          pct={debt.pct}
          level={debt.level}
          detail={`${formatMoneyDisplay(debt.emi, baseCurrency)} EMIs on ${formatMoneyDisplay(debt.income, baseCurrency)} average income`}
          onPress={() => navigation.navigate('Loans')}
          a11y="Open loans"
        />
      ) : null}
      {cardUse ? (
        <LoadCard
          label="Card use"
          pct={cardUse.pct}
          level={cardUse.level}
          detail={`${formatMoneyDisplay(cardUse.owed, baseCurrency)} of ${formatMoneyDisplay(cardUse.limit, baseCurrency)} across ${cardUse.cards.length} card${cardUse.cards.length === 1 ? '' : 's'}`}
          onPress={() => navigation.navigate('Accounts')}
          a11y="Open accounts to edit credit limits"
        />
      ) : null}
    </View>
  );
  if (!header) return tiles;
  return (
    <View style={styles.riskSection}>
      {header}
      {tiles}
    </View>
  );
}

// The two allocation tools, each summarising what the tool will tell you.
function AllocationCards({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { categories, baseCurrency, fxRates } = useSettings();
  const { investments } = useTransactions();
  const { holdings, instrumentPrefs } = usePortfolio();
  const { assets, isPortfolioSymbolHidden } = useNetWorth();
  const { targets } = useAllocation();
  const quotes = useCachedQuotes();
  const investmentCategories = categories.investment ?? [];

  const displayHoldings = useMemo(
    () => buildDisplayHoldings(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, quotes, isPortfolioSymbolHidden, instrumentPrefs],
  );
  const offTarget = useMemo(() => {
    const { rows, totalValue } = computeCurrentAllocation({
      investments, holdings: displayHoldings, assets, investmentCategories, baseCurrency, fxRates,
    });
    const { rows: drift } = computeAllocationDrift({ targets, currentRows: rows, totalValue, investmentCategories });
    if (!drift.length) return { hasTargets: false, worst: null };
    const worst = drift
      .filter((r) => r.action !== 'ok')
      .sort((a, b) => Math.abs(b.driftPercent) - Math.abs(a.driftPercent))[0] ?? null;
    return { hasTargets: true, worst };
  }, [investments, displayHoldings, assets, investmentCategories, baseCurrency, fxRates, targets]);
  const marketRows = useMemo(
    () => computeMarketAllocation({ holdings: displayHoldings, investments, investmentCategories })
      .rows.filter((r) => MARKET_CATEGORY_IDS.includes(r.categoryId) && r.percent > 0),
    [displayHoldings, investments, investmentCategories],
  );

  const assetsTone = offTarget.worst
    ? { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText }
    : { bg: colors.state.successSurface, fg: colors.accent.income };
  return (
    <View style={styles.tileRow}>
      <TouchableOpacity
        style={styles.tile}
        onPress={() => navigation.navigate('PortfolioBalance')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Open asset allocation"
      >
        <View style={styles.spread}>
          <View style={[styles.toolIcon, { backgroundColor: assetsTone.bg }]}>
            <AppIcon name="chart-bar-stacked" size={20} color={assetsTone.fg} />
          </View>
          {offTarget.hasTargets ? (
            <View style={[styles.pill, { backgroundColor: assetsTone.bg }]}>
              <Text style={[styles.pillText, { color: assetsTone.fg }]}>{offTarget.worst ? 'Off target' : 'On target'}</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.name}>Asset allocation</Text>
        <Text style={styles.small}>
          {offTarget.worst
            ? `${offTarget.worst.label} is ${Math.round(offTarget.worst.currentPercent)}% against a ${Math.round(offTarget.worst.targetPercent)}% target.`
            : offTarget.hasTargets
              ? 'Your mix matches your targets.'
              : 'Set your targets and compare.'}
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={styles.tile}
        onPress={() => navigation.navigate('MarketAllocation')}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel="Open market allocation"
      >
        <View style={[styles.toolIcon, { backgroundColor: colors.state.infoSurface }]}>
          <AppIcon name="bar-chart-2" size={20} color={colors.accent.transfer} />
        </View>
        <Text style={styles.name}>Market allocation</Text>
        {marketRows.length > 0 ? (
          <View style={styles.mixBar}>
            {marketRows.map((r) => <View key={r.categoryId} style={{ flex: r.percent, backgroundColor: r.color }} />)}
          </View>
        ) : null}
        <Text style={styles.small}>
          {marketRows.length > 0
            ? marketRows.map((r) => `${r.label} ${Math.round(r.percent)}%`).join(' · ')
            : 'Stocks, funds and ETFs.'}
        </Text>
      </TouchableOpacity>
    </View>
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
        <View style={styles.foldIcon}>
          <AppIcon name="gem" size={17} color={colors.accent.gold} />
        </View>
        <Text style={styles.foldTitle}>Gold chits</Text>
        <Text style={styles.foldMeta}>{count} open</Text>
        <AppIcon name={open ? 'chevron-down' : 'chevron-right'} size={18} color={colors.text.muted} />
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
      <View style={styles.riskSection}>
        <View style={styles.riskHead}>
          <AppIcon name="shield" size={14} color={colors.text.muted} strokeWidth={2.2} />
          <Text style={styles.sectionLabel} accessibilityRole="header">Risk management</Text>
        </View>
        <LoadCards navigation={navigation} />
        <AllocationCards navigation={navigation} />
      </View>
      <GoldChitFold navigation={navigation} />
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: { marginBottom: spacing.sm, gap: spacing.lg },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillStart: { alignSelf: 'flex-start' },
  pillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  summary: {
    backgroundColor: c.bg.surface, borderRadius: 18, padding: 18, gap: 6,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  summaryValue: { fontSize: 36, lineHeight: 40, fontWeight: '800', letterSpacing: -1, color: c.text.primary, fontVariant: ['tabular-nums'] },
  summaryFoot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },

  riskSection: { gap: 10 },
  riskHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileRow: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1, minWidth: 0, backgroundColor: c.bg.surface, borderRadius: 18, padding: 14,
    borderWidth: 1, borderColor: c.border.subtle, gap: 8,
  },
  tileLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  ringRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  ringPct: { fontSize: 24, fontWeight: '800', letterSpacing: -0.5, color: c.text.primary, fontVariant: ['tabular-nums'] },
  toolIcon: { width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  mixBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },

  fold: { gap: spacing.sm },
  foldRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16,
    backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle,
  },
  foldIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent.goldSoft },
  foldTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  foldMeta: { fontSize: 12.5, fontWeight: '700', color: c.text.secondary },
});
