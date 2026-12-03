// ----------------------------------------------------------------------------
// PortfolioHealth — the pieces of Wealth › Health:
//   usePortfolioHealth   every check, worked out once (also used by the
//                        "Portfolio health" row on Investments)
//   HealthSummary        hero card plus one line per check
//   AllocationCard       where it's invested, against your targets
//   CoverCard            months of spending you could reach in days
//   UpkeepCard           insurance renewals and stale hand-kept values
// The rules live in lib/portfolioHealth.js.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import SegmentedControl from './SegmentedControl';
import { useAllocation } from '../contexts/AllocationContext';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useLoans } from '../contexts/LoansContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { computeAccountBalances } from '../lib/accountBalances';
import { normalizeCreditLimit, summarizeUtilization } from '../lib/creditUtilization';
import { baseAmountOf, formatMoneyDisplay } from '../lib/currency';
import { computeDebtToIncome } from '../lib/debtToIncome';
import { totalEpfValue } from '../lib/epfAssets';
import { annualPremiumTotal } from '../lib/insurancePolicies';
import { allocationRows } from '../lib/investmentsPage';
import { MARKET_CATEGORY_IDS, computeMarketAllocation } from '../lib/marketAllocation';
import { pledgedGoldValue } from '../lib/goldPledge';
import { averageMonthlySpend, liquidityTiers, monthsOfCover } from '../lib/netWorthLiquidity';
import { COVER_GOOD_MONTHS, attentionTitle, buildHealthChecks, nextRenewal } from '../lib/portfolioHealth';
import { computeAllocationDrift, computeCurrentAllocation } from '../lib/portfolioAllocation';
import { countStale } from '../lib/staleValues';
import { radii } from '../lib/theme';

/** Allocation by asset (with targets) and by market. */
export function useAllocationView(summary) {
  const { categories, baseCurrency, fxRates } = useSettings();
  const { investments } = useTransactions();
  const { assets } = useNetWorth();
  const { targets } = useAllocation();
  const investmentCategories = categories.investment ?? [];
  const displayHoldings = summary?.displayHoldings ?? [];
  const asset = useMemo(() => {
    const { rows, totalValue } = computeCurrentAllocation({
      investments, holdings: displayHoldings, assets, investmentCategories, baseCurrency, fxRates,
    });
    const { rows: drift } = computeAllocationDrift({ targets, currentRows: rows, totalValue, investmentCategories });
    return allocationRows(rows, drift);
  }, [investments, displayHoldings, assets, investmentCategories, baseCurrency, fxRates, targets]);
  const market = useMemo(
    () => computeMarketAllocation({ holdings: displayHoldings, investments, investmentCategories })
      .rows.filter((r) => MARKET_CATEGORY_IDS.includes(r.categoryId) && r.percent > 0),
    [displayHoldings, investments, investmentCategories],
  );
  return { asset, market };
}

/** Every Health check, plus the numbers the cards show. */
export function usePortfolioHealth(summary) {
  const { accounts, baseCurrency, fxRates } = useSettings();
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { loans } = useLoans();
  const { policies } = useInsurancePolicies();
  const { assets, liabilities, summary: worth } = useNetWorth();
  const { asset } = useAllocationView(summary);

  const cover = useMemo(() => {
    const epf = totalEpfValue(assets, fxRates, baseCurrency);
    const pledged = pledgedGoldValue(loans, assets);
    const { reachable } = liquidityTiers(worth?.assetsByCategory ?? [], epf, pledged);
    const monthlySpend = averageMonthlySpend(expenses, (tx) => Number(baseAmountOf(tx, fxRates, baseCurrency, 'amount')) || 0);
    return { reachable, monthlySpend, months: monthsOfCover(reachable, monthlySpend) };
  }, [assets, loans, worth?.assetsByCategory, expenses, fxRates, baseCurrency]);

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

  const activePolicies = useMemo(() => (policies ?? []).filter((p) => p.active !== false), [policies]);
  const staleCount = useMemo(() => countStale(assets) + countStale(liabilities), [assets, liabilities]);

  const result = useMemo(() => buildHealthChecks({
    allocation: asset,
    coverMonths: cover.months,
    debt,
    cardUse,
    policies: activePolicies,
    staleCount,
    loans,
    assets,
    fmt: (n) => formatMoneyDisplay(n, baseCurrency),
  }), [asset, cover.months, debt, cardUse, activePolicies, staleCount, loans, assets, baseCurrency]);

  return { ...result, cover, debt, cardUse, policies: activePolicies, staleCount, allocation: asset };
}

function statusTone(colors, status) {
  if (status === 'warn') return { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText };
  if (status === 'info') return { bg: colors.state.infoSurface, fg: colors.state.infoSurfaceText };
  return { bg: colors.state.successSurface, fg: colors.state.successSurfaceText };
}

export function StatusPill({ status, label }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const tone = statusTone(colors, status);
  return (
    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
      <Text style={[styles.pillText, { color: tone.fg }]}>{label}</Text>
    </View>
  );
}

/** Hero plus one tappable line per check. */
export function HealthSummary({ health, onPick }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const fine = health.checks.length - health.attention;
  return (
    <View style={{ gap: 10 }}>
      <View style={styles.hero} accessibilityRole="header">
        <Text style={styles.heroEyebrow}>Portfolio health</Text>
        <Text style={styles.heroTitle}>{attentionTitle(health.attention)}</Text>
        <Text style={styles.heroMuted}>
          {health.checks.length === 0
            ? 'Log investments, loans or cards and the checks show up here.'
            : `${fine} look${fine === 1 ? 's' : ''} fine. Checked against your targets, income, card limits and policies.`}
        </Text>
      </View>
      {health.checks.length > 0 ? (
        <View style={styles.listCard}>
          {health.checks.map((c, i) => (
            <TouchableOpacity
              key={c.key}
              style={[styles.row, i > 0 && styles.divider]}
              onPress={() => onPick?.(c.key)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`${c.label}: ${c.statusLabel}. ${c.detail}`}
            >
              <View style={styles.flex}>
                <Text style={styles.name}>{c.label}</Text>
                <Text style={styles.small} numberOfLines={c.key === 'costly_loan' ? 2 : 1}>{c.detail}</Text>
              </View>
              <StatusPill status={c.status} label={c.statusLabel} />
              <AppIcon name="chevron-right" size={16} color={colors.text.muted} />
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function AllocationCard({ navigation, summary }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency } = useSettings();
  const [view, setView] = useState('asset');
  const { asset, market } = useAllocationView(summary);

  const rows = view === 'asset' ? asset.rows : market.map((r) => ({ ...r, targetPercent: null, action: null, driftValue: 0 }));
  if (asset.rows.length === 0 && market.length === 0) return null;
  const barRows = rows.filter((r) => r.percent > 0);

  return (
    <View style={styles.card}>
      <View style={styles.spread}>
        <Text style={styles.cardTitle} accessibilityRole="header">Where it's invested</Text>
        {view === 'asset' && asset.hasTargets ? (
          <StatusPill status={asset.offTarget ? 'warn' : 'ok'} label={asset.offTarget ? 'Off target' : 'On target'} />
        ) : null}
      </View>
      <Text style={styles.small}>
        {view === 'asset'
          ? (asset.hasTargets ? 'Each type of investment against the targets you set.' : 'Each type of investment as a share of the total.')
          : 'Stocks, funds and ETFs at today\'s prices.'}
      </Text>
      <SegmentedControl
        compact
        options={[{ key: 'asset', label: 'By asset' }, { key: 'market', label: 'By market' }]}
        value={view}
        onChange={setView}
      />
      {barRows.length > 0 ? (
        <View style={styles.allocBar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {barRows.map((r) => <View key={r.categoryId} style={{ flex: r.percent, backgroundColor: r.color || colors.accent.chartFallback }} />)}
        </View>
      ) : null}
      <View>
        {rows.map((r, i) => {
          const status = r.action === 'over'
            ? { text: `${formatMoneyDisplay(Math.abs(r.driftValue), baseCurrency)} over`, color: colors.accent.warningText }
            : r.action === 'under'
              ? { text: `${formatMoneyDisplay(Math.abs(r.driftValue), baseCurrency)} under`, color: colors.accent.transfer }
              : r.action === 'ok' ? { text: 'On target', color: colors.accent.income } : null;
          return (
            <View key={r.categoryId} style={[styles.legendRow, i > 0 && styles.divider]}>
              <View style={[styles.dot, { backgroundColor: r.color || colors.accent.chartFallback }]} />
              <View style={styles.flex}>
                <Text style={styles.legendName} numberOfLines={1}>{r.label}</Text>
                <Text style={styles.small}>
                  {Math.round(r.percent)}%{r.targetPercent != null ? ` · target ${Math.round(r.targetPercent)}%` : ''}
                </Text>
              </View>
              <View style={styles.right}>
                <Text style={styles.legendValue}>{formatMoneyDisplay(r.value, baseCurrency)}</Text>
                {status ? <Text style={[styles.legendStatus, { color: status.color }]}>{status.text}</Text> : null}
              </View>
            </View>
          );
        })}
      </View>
      <TouchableOpacity
        style={styles.linkRow}
        onPress={() => navigation.navigate(view === 'asset' ? 'PortfolioBalance' : 'MarketAllocation')}
        accessibilityRole="button"
      >
        <Text style={styles.link}>
          {view === 'asset' ? (asset.hasTargets ? 'See how to rebalance' : 'Set your targets') : 'Open market mix'}
        </Text>
        <AppIcon name="chevron-right" size={16} color={colors.accent.primary} />
      </TouchableOpacity>
    </View>
  );
}

export function CoverCard({ navigation, cover }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency } = useSettings();
  if (cover.months == null) return null;
  const months = cover.months;
  const scale = Math.max(COVER_GOOD_MONTHS * 4 / 3, months);
  const fill = Math.min(1, months / scale);
  const mark = COVER_GOOD_MONTHS / scale;
  const status = months < 3 ? ['warn', 'Low'] : months >= COVER_GOOD_MONTHS ? ['ok', 'Good'] : ['ok', 'Okay'];
  return (
    <View style={styles.card}>
      <View style={styles.spread}>
        <Text style={styles.cardTitle} accessibilityRole="header">Emergency cover</Text>
        <StatusPill status={status[0]} label={status[1]} />
      </View>
      <View style={styles.baseline}>
        <Text style={styles.big}>{months.toFixed(1)} months</Text>
        <Text style={styles.small}>of spending</Text>
      </View>
      <View style={styles.coverWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <View style={styles.coverTrack}>
          <View style={{ width: `${fill * 100}%`, height: '100%', backgroundColor: colors.accent.primary }} />
        </View>
        <View style={[styles.coverMark, { left: `${mark * 100}%` }]} />
        <Text style={[styles.coverMarkText, { left: `${mark * 100}%` }]}>{COVER_GOOD_MONTHS} months</Text>
      </View>
      <Text style={styles.small}>
        {formatMoneyDisplay(cover.reachable, baseCurrency)} you can reach in days: cash, FDs, gold and investments you can sell. You spend about {formatMoneyDisplay(cover.monthlySpend, baseCurrency)} a month (last 3 months).
      </Text>
      <TouchableOpacity style={styles.linkRow} onPress={() => navigation.navigate('Invest', { screen: 'NetWorth', params: { segment: 'networth', nonce: Date.now() } })} accessibilityRole="button">
        <Text style={styles.link}>See what you own</Text>
        <AppIcon name="chevron-right" size={16} color={colors.accent.primary} />
      </TouchableOpacity>
    </View>
  );
}

export function UpkeepCard({ navigation, policies, staleCount }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency } = useSettings();
  const renewal = useMemo(() => nextRenewal(policies), [policies]);
  if (!policies.length && !staleCount) return null;
  const premium = annualPremiumTotal(policies);
  return (
    <View style={styles.listCard}>
      {policies.length ? (
        <TouchableOpacity style={styles.row} onPress={() => navigation.navigate('InsurancePolicies')} accessibilityRole="button">
          <View style={[styles.mono, { backgroundColor: colors.state.infoSurface }]}>
            <AppIcon name="shield" size={18} color={colors.accent.transfer} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.name}>Insurance</Text>
            <Text style={styles.small} numberOfLines={2}>
              {policies.length} polic{policies.length === 1 ? 'y' : 'ies'} · {formatMoneyDisplay(premium, baseCurrency)} a year in premiums
            </Text>
          </View>
          {renewal && renewal.status.kind !== 'ok'
            ? <StatusPill status={renewal.status.kind === 'overdue' ? 'warn' : 'info'} label={renewal.status.label} />
            : <AppIcon name="chevron-right" size={18} color={colors.text.muted} />}
        </TouchableOpacity>
      ) : null}
      {staleCount ? (
        <TouchableOpacity
          style={[styles.row, policies.length ? styles.divider : null]}
          onPress={() => navigation.navigate('Invest', { screen: 'NetWorth', params: { segment: 'networth', nonce: Date.now() } })}
          accessibilityRole="button"
        >
          <View style={[styles.mono, { backgroundColor: colors.state.warningSurface }]}>
            <AppIcon name="refresh-cw" size={18} color={colors.accent.warningText} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.name}>Values to update</Text>
            <Text style={styles.small} numberOfLines={2}>
              {staleCount} thing{staleCount === 1 ? '' : 's'} you keep by hand, last updated over 6 months ago
            </Text>
          </View>
          <AppIcon name="chevron-right" size={18} color={colors.text.muted} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const makeStyles = (c) => ({
  flex: { flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end' },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  baseline: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  name: { fontSize: 14.5, fontWeight: '600', color: c.text.primary },
  big: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6, color: c.text.primary, fontVariant: ['tabular-nums'] },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40 },
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },

  hero: { backgroundColor: c.bg.heroInvest, borderRadius: 22, padding: 20, gap: 8 },
  heroEyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.bg.heroInvestMuted },
  heroTitle: { fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5, color: c.text.onHero },
  heroMuted: { fontSize: 13, lineHeight: 18, color: c.bg.heroInvestMuted },

  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: c.text.primary },
  listCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  mono: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },

  allocBar: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 2 },
  legendRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  legendName: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  legendValue: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  legendStatus: { fontSize: 12.5, fontWeight: '700' },
  dot: { width: 10, height: 10, borderRadius: 3 },

  coverWrap: { position: 'relative', paddingBottom: 18 },
  coverTrack: { height: 10, borderRadius: 5, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  coverMark: { position: 'absolute', top: -3, width: 2, height: 16, marginLeft: -1, backgroundColor: c.text.primary },
  coverMarkText: { position: 'absolute', top: 16, width: 70, marginLeft: -35, textAlign: 'center', fontSize: 11, fontWeight: '700', color: c.text.primary },
});
