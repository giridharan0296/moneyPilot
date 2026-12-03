// ----------------------------------------------------------------------------
// InvestHome — the pieces of Wealth › Investments:
//   value (hero), SIPs and Import tiles, then the Holdings / Contributions
//   switch. The Holdings tab lists what you hold, deposits and savings (with
//   gold chits), payouts, and a row that opens Wealth › Health.
// Allocation and risk live on the Health tab (components/PortfolioHealth.js).
// The Contributions tab is the investment log (TransactionsList) under the
// same top section. Numbers come from lib/investmentsPage.js and the same
// portfolio helpers the Portfolio screen uses.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import GoldChitPanel from './GoldChitPanel';
import SegmentedControl from './SegmentedControl';
import { StatusPill, usePortfolioHealth } from './PortfolioHealth';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { baseAmountOf, formatMoneyDisplay } from '../lib/currency';
import { GOLD_CHIT_SUB_ID, summarizeOpenChitSchemes } from '../lib/goldChit';
import { instrumentDisplayLabel } from '../lib/instrumentMemory';
import {
  HOLDING_SORTS, holdingBrokers, holdingsForView, sipSummary, todayChangeOf, unpricedGroups,
} from '../lib/investmentsPage';
import { attentionTitle } from '../lib/portfolioHealth';
import { isFundHolding } from '../lib/mutualFundNav';
import { upcomingOccurrence } from '../lib/recurring';
import { radii, spacing } from '../lib/theme';

export { default as useInvestSummary } from '../hooks/useInvestSummary';

const HOLDINGS_PREVIEW = 5;

const signed = (n, currency) => `${n >= 0 ? '+' : '−'}${formatMoneyDisplay(Math.abs(n), currency)}`;
const fmtTime = (iso) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay
    ? d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const fmtDay = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function Hero({ summary, compact }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency, brokers } = useSettings();
  const { pricesUpdatedAt } = usePortfolio();
  const today = useMemo(() => todayChangeOf(summary.displayHoldings ?? []), [summary.displayHoldings]);
  const brokerNames = useMemo(() => {
    const ids = holdingBrokers(summary.displayHoldings ?? []).map((b) => b.broker);
    return ids.map((id) => (brokers ?? []).find((b) => b.id === id)?.label ?? id);
  }, [summary.displayHoldings, brokers]);

  if (!summary.count) {
    return (
      <View style={styles.hero}>
        <Text style={styles.heroEyebrow}>Portfolio value</Text>
        <Text style={styles.heroValue}>{formatMoneyDisplay(0, baseCurrency)}</Text>
        <Text style={styles.heroFoot}>Log a purchase or import your holdings to see their value here.</Text>
      </View>
    );
  }
  const up = summary.totalPnL >= 0;
  const cost = Math.max(0, Number(summary.totalCost) || 0);
  const gain = Math.max(0, Number(summary.totalPnL) || 0);
  const updated = pricesUpdatedAt ? fmtTime(pricesUpdatedAt) : null;
  return (
    <View style={styles.hero} accessibilityLabel={`Portfolio value ${formatMoneyDisplay(summary.totalValue, baseCurrency)}`}>
      <Text style={styles.heroEyebrow}>Portfolio value</Text>
      <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {formatMoneyDisplay(summary.totalValue, baseCurrency)}
      </Text>
      <View style={styles.wrapRow}>
        {today != null ? (
          <View style={[styles.heroPill, { backgroundColor: colors.bg.heroInvestOverlay }]}>
            <Text style={[styles.heroPillText, { color: today >= 0 ? colors.text.onHeroPositive : colors.text.onHeroNegative }]}>
              Today {signed(today, baseCurrency)}
            </Text>
          </View>
        ) : null}
        <View style={[styles.heroPill, { backgroundColor: colors.bg.heroInvestOverlay }]}>
          <Text style={[styles.heroPillText, { color: up ? colors.text.onHeroPositive : colors.text.onHeroNegative }]}>
            All time {up ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(summary.totalPnL), baseCurrency)} · {up ? '+' : '−'}{Math.abs(summary.pnlPct).toFixed(2)}%
          </Text>
        </View>
      </View>
      {cost > 0 ? (
        <View style={{ gap: 7 }}>
          <View style={styles.heroBar}>
            <View style={{ flex: cost, backgroundColor: colors.bg.heroInvestBar }} />
            {gain > 0 ? <View style={{ flex: gain, backgroundColor: colors.text.onHeroPositive }} /> : null}
          </View>
          <View style={styles.spread}>
            <Text style={styles.heroMuted}><Text style={styles.heroStrong}>{formatMoneyDisplay(cost, baseCurrency)}</Text> put in</Text>
            <Text style={styles.heroMuted}>
              <Text style={[styles.heroStrong, { color: up ? colors.text.onHeroPositive : colors.text.onHeroNegative }]}>
                {formatMoneyDisplay(Math.abs(summary.totalPnL), baseCurrency)}
              </Text>{up ? ' gain' : ' loss'}
            </Text>
          </View>
        </View>
      ) : null}
      {compact ? null : (
        <View style={[styles.spread, styles.heroFootRow]}>
          <Text style={[styles.heroMuted, styles.flex]} numberOfLines={1}>
            {summary.count} holding{summary.count === 1 ? '' : 's'}
            {brokerNames.length ? ` · ${brokerNames.join(', ')}` : ''}
          </Text>
          {updated ? <Text style={styles.heroMuted}>Prices at {updated}</Text> : null}
        </View>
      )}
    </View>
  );
}

function ActionTiles({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { rules } = useRecurring();
  const { running } = useMemo(() => sipSummary(rules, (r) => upcomingOccurrence(r, new Date())), [rules]);
  const next = running.find((r) => r.next)?.next ?? null;
  const sipText = running.length
    ? `${running.length} running${next ? ` · next ${fmtDay(next)}` : ''}`
    : 'Set one up';
  const tiles = [
    { key: 'sips', title: 'SIPs', sub: sipText, icon: 'repeat', fg: colors.accent.primary, bg: colors.accent.primarySoft, onPress: () => navigation.navigate('SIPs') },
    { key: 'import', title: 'Import', sub: 'Broker file', icon: 'download', fg: colors.accent.transfer, bg: colors.state.infoSurface, onPress: () => navigation.navigate('ImportHoldings') },
  ];
  return (
    <View style={styles.tiles}>
      {tiles.map((t) => (
        <TouchableOpacity
          key={t.key}
          style={styles.tile}
          onPress={t.onPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={`${t.title}, ${t.sub}`}
        >
          <View style={[styles.tileIcon, { backgroundColor: t.bg }]}>
            <AppIcon name={t.icon} size={19} color={t.fg} strokeWidth={2.2} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.tileTitle}>{t.title}</Text>
            <Text style={styles.small} numberOfLines={1}>{t.sub}</Text>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** Everything above the Holdings / Contributions switch, plus the switch. */
export function InvestTop({ navigation, summary, tab, onTab }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.top}>
      <Hero summary={summary} compact={tab === 'contributions'} />
      <ActionTiles navigation={navigation} />
      <SegmentedControl
        options={[
          { key: 'holdings', label: summary.count ? `Holdings · ${summary.count}` : 'Holdings' },
          { key: 'contributions', label: 'Contributions' },
        ]}
        value={tab}
        onChange={onTab}
      />
    </View>
  );
}

function monogram(label) {
  const words = String(label || '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '·';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join('').toUpperCase();
}

/** One row that says how many Health checks need a look; opens Health. */
function HealthRow({ summary, onOpenHealth }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const health = usePortfolioHealth(summary);
  if (!onOpenHealth || health.checks.length === 0) return null;
  const warn = health.checks.filter((c) => c.status === 'warn').map((c) => c.label.toLowerCase());
  return (
    <TouchableOpacity
      style={[styles.listCard, styles.row]}
      onPress={onOpenHealth}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`Portfolio health: ${attentionTitle(health.attention)}. Open Health`}
    >
      <View style={[styles.mono, { backgroundColor: health.attention ? colors.state.warningSurface : colors.state.successSurface }]}>
        <AppIcon name="shield" size={18} color={health.attention ? colors.accent.warningText : colors.accent.income} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.name}>Portfolio health</Text>
        <Text style={styles.small} numberOfLines={1}>
          {health.attention ? `${attentionTitle(health.attention)} · ${warn.slice(0, 2).join(', ')}` : 'All checks look fine'}
        </Text>
      </View>
      {health.attention ? <StatusPill status="warn" label={String(health.attention)} /> : null}
      <AppIcon name="chevron-right" size={18} color={colors.text.muted} />
    </TouchableOpacity>
  );
}

/** The Holdings tab: holdings, deposits and savings, payouts, health. */
export function HoldingsTab({ navigation, summary, onLog, onOpenHealth }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { brokers, baseCurrency, fxRates, categories } = useSettings();
  const { investments, income } = useTransactions();
  const [broker, setBroker] = useState(null);
  const [sort, setSort] = useState('value');
  const [chitsOpen, setChitsOpen] = useState(false);
  const brokerLabel = (id) => (brokers ?? []).find((b) => b.id === id)?.label ?? id;
  const all = summary.displayHoldings ?? [];
  const brokerList = useMemo(() => holdingBrokers(all), [all]);
  const list = useMemo(
    () => holdingsForView(all, { broker, sort, labelOf: (h) => instrumentDisplayLabel(h).primary }),
    [all, broker, sort],
  );
  const unpriced = useMemo(
    () => unpricedGroups(investments, categories.investment ?? [], { fxRates, baseCurrency }),
    [investments, categories.investment, fxRates, baseCurrency],
  );
  const openChits = useMemo(() => summarizeOpenChitSchemes(investments), [investments]);
  const payouts = useMemo(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    const out = { income_swp: 0, income_mis: 0 };
    for (const tx of income) {
      if (tx.categoryId !== 'investments' || !(tx.subCategoryId in out)) continue;
      if (new Date(tx.createdAt) < start) continue;
      out[tx.subCategoryId] += Number(baseAmountOf(tx, fxRates, baseCurrency, 'amount')) || 0;
    }
    return [
      out.income_swp > 0 ? { key: 'swp', label: 'SWP payouts', value: out.income_swp } : null,
      out.income_mis > 0 ? { key: 'mis', label: 'MIS interest', value: out.income_mis } : null,
    ].filter(Boolean);
  }, [income, fxRates, baseCurrency]);

  const sortLabel = HOLDING_SORTS.find((s) => s.id === sort)?.label ?? 'By value';
  const nextSort = () => {
    const i = HOLDING_SORTS.findIndex((s) => s.id === sort);
    setSort(HOLDING_SORTS[(i + 1) % HOLDING_SORTS.length].id);
  };
  const shown = list.slice(0, HOLDINGS_PREVIEW);

  return (
    <View style={styles.tab}>
      {all.length === 0 ? (
        <View style={[styles.card, { alignItems: 'flex-start' }]}>
          <Text style={styles.cardTitle}>No holdings yet</Text>
          <Text style={styles.small}>Log a stock, fund or ETF purchase, or import your holdings file from your broker.</Text>
          <View style={styles.wrapRow}>
            <TouchableOpacity style={styles.ctaSoft} onPress={onLog} accessibilityRole="button"><Text style={styles.ctaSoftText}>Log investment</Text></TouchableOpacity>
            <TouchableOpacity style={styles.ctaSoft} onPress={() => navigation.navigate('ImportHoldings')} accessibilityRole="button"><Text style={styles.ctaSoftText}>Import holdings</Text></TouchableOpacity>
          </View>
        </View>
      ) : (
        <>
          <View style={styles.spread}>
            <View style={[styles.wrapRow, styles.flex]}>
              {brokerList.length > 1 ? [{ broker: null }, ...brokerList].map((b) => {
                const on = broker === b.broker;
                return (
                  <TouchableOpacity
                    key={b.broker ?? 'all'}
                    style={[styles.chip, on && styles.chipOn]}
                    onPress={() => setBroker(b.broker)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{b.broker ? brokerLabel(b.broker) : 'All'}</Text>
                  </TouchableOpacity>
                );
              }) : null}
            </View>
            <TouchableOpacity style={styles.sortBtn} onPress={nextSort} accessibilityRole="button" accessibilityLabel={`Sort holdings, now ${sortLabel}`}>
              <Text style={styles.sortText}>{sortLabel}</Text>
              <AppIcon name="arrow-down-up" size={14} color={colors.text.secondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.listCard}>
            {shown.map((h, i) => {
              const { primary } = instrumentDisplayLabel(h);
              const invested = Number(h.investedValue) || 0;
              const pct = invested > 0 ? ((Number(h.pnl) || 0) / invested) * 100 : null;
              const pos = (Number(h.pnl) || 0) >= 0;
              const day = h.dayChangePct != null && Number.isFinite(Number(h.dayChangePct))
                ? ` · today ${Number(h.dayChangePct) >= 0 ? '+' : '−'}${Math.abs(Number(h.dayChangePct)).toFixed(1)}%`
                : '';
              const isFund = isFundHolding(h);
              return (
                <TouchableOpacity
                  key={`${h.broker}-${h.symbol}-${i}`}
                  style={[styles.row, i > 0 && styles.divider]}
                  onPress={() => navigation.navigate('Portfolio', { openHolding: { broker: h.broker, symbol: h.symbol } })}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`${primary}, ${formatMoneyDisplay(h.currentValue, baseCurrency)}. Open details`}
                >
                  <View style={[styles.mono, { backgroundColor: isFund ? colors.accent.primarySoft : colors.bg.surfaceAlt }]}>
                    <Text style={[styles.monoText, { color: isFund ? colors.accent.primary : colors.text.secondary }]}>{monogram(primary)}</Text>
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>{primary}</Text>
                    <Text style={styles.small} numberOfLines={1}>{Number((Number(h.quantity) || 0).toFixed(4))} units · {brokerLabel(h.broker)}{day}</Text>
                  </View>
                  <View style={styles.right}>
                    <Text style={styles.value}>{formatMoneyDisplay(h.currentValue, baseCurrency)}</Text>
                    <Text style={[styles.gain, { color: pos ? colors.accent.income : colors.accent.expense }]}>
                      {pct != null ? `${pos ? '+' : '−'}${Math.abs(pct).toFixed(1)}%` : signed(Number(h.pnl) || 0, baseCurrency)}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity style={[styles.row, styles.divider, styles.center]} onPress={() => navigation.navigate('Portfolio')} accessibilityRole="button">
              <Text style={styles.link}>{list.length > HOLDINGS_PREVIEW ? `See all ${list.length} holdings` : 'Open portfolio'}</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {unpriced.length > 0 ? (
        <View style={{ gap: 8 }}>
          <View style={styles.spread}>
            <Text style={styles.sectionLabel} accessibilityRole="header">Deposits & savings</Text>
            <Text style={styles.small}>Amount you put in</Text>
          </View>
          <View style={styles.listCard}>
            {unpriced.map((g, i) => {
              const isChit = g.subCategoryId === GOLD_CHIT_SUB_ID && openChits.length > 0;
              const isGold = g.categoryId === 'gold' || g.subCategoryId === GOLD_CHIT_SUB_ID;
              const inner = (
                <>
                  <View style={[styles.mono, { backgroundColor: isGold ? colors.accent.goldSoft : colors.bg.surfaceAlt }]}>
                    <AppIcon name={isGold ? 'gem' : 'landmark'} size={18} color={isGold ? colors.accent.gold : colors.text.secondary} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.name} numberOfLines={1}>{g.label}</Text>
                    <Text style={styles.small} numberOfLines={1}>
                      {isChit
                        ? `${openChits.length} running · tap to ${chitsOpen ? 'hide' : 'see'} them`
                        : [g.categoryLabel !== g.label ? g.categoryLabel : null, `${g.count} entr${g.count === 1 ? 'y' : 'ies'}`].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <Text style={styles.value}>{formatMoneyDisplay(g.total, baseCurrency)}</Text>
                  {isChit ? <AppIcon name={chitsOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.muted} /> : null}
                </>
              );
              return isChit ? (
                <TouchableOpacity
                  key={g.key}
                  style={[styles.row, i > 0 && styles.divider]}
                  onPress={() => setChitsOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: chitsOpen }}
                  accessibilityLabel={`${g.label}, ${formatMoneyDisplay(g.total, baseCurrency)}. ${chitsOpen ? 'Hide' : 'Show'} gold chits`}
                >
                  {inner}
                </TouchableOpacity>
              ) : (
                <View key={g.key} style={[styles.row, i > 0 && styles.divider]}>{inner}</View>
              );
            })}
          </View>
          {chitsOpen ? <GoldChitPanel navigation={navigation} /> : null}
        </View>
      ) : null}

      {payouts.map((p) => (
        <View key={p.key} style={[styles.listCard, styles.row]}>
          <View style={[styles.mono, { backgroundColor: colors.state.successSurface }]}>
            <AppIcon name="banknote" size={18} color={colors.accent.income} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.name}>Payouts this month</Text>
            <Text style={styles.small}>{p.label}</Text>
          </View>
          <Text style={[styles.value, { color: colors.accent.income }]}>{formatMoneyDisplay(p.value, baseCurrency)}</Text>
        </View>
      ))}

      <HealthRow summary={summary} onOpenHealth={onOpenHealth} />

      <Text style={[styles.small, styles.footNote]}>
        Stock and fund prices are delayed. Deposits and savings show what you put in.
      </Text>
    </View>
  );
}

const makeStyles = (c) => ({
  top: { gap: spacing.lg, marginBottom: spacing.md },
  tab: { gap: spacing.lg },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flex: { flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end' },
  center: { justifyContent: 'center' },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  value: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  gain: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  hero: { backgroundColor: c.bg.heroInvest, borderRadius: 22, padding: 20, gap: 14 },
  heroEyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.bg.heroInvestMuted },
  heroMuted: { fontSize: 12.5, color: c.bg.heroInvestMuted },
  heroStrong: { fontWeight: '700', color: c.text.onHero },
  heroValue: { fontSize: 38, lineHeight: 44, fontWeight: '800', letterSpacing: -1, color: c.text.onHero, fontVariant: ['tabular-nums'], marginTop: -6 },
  heroPill: { borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 5 },
  heroPillText: { fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  heroBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2 },
  heroFoot: { fontSize: 12.5, color: c.bg.heroInvestMuted, borderTopWidth: 1, borderTopColor: c.bg.heroInvestOverlay, paddingTop: 12 },
  heroFootRow: { borderTopWidth: 1, borderTopColor: c.bg.heroInvestOverlay, paddingTop: 12 },

  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, minHeight: 60, backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  tileIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  tileTitle: { fontSize: 14, fontWeight: '700', color: c.text.primary },

  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, gap: 12 },
  cardTitle: { fontSize: 16, fontWeight: '700', color: c.text.primary },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },

  listCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 56 },
  mono: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  monoText: { fontSize: 13, fontWeight: '800' },

  chip: { minHeight: 34, paddingHorizontal: 14, borderRadius: radii.pill, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface, justifyContent: 'center' },
  chipOn: { backgroundColor: c.text.primary, borderColor: c.text.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextOn: { color: c.bg.canvas, fontWeight: '700' },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, paddingHorizontal: 4 },
  sortText: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
  ctaSoft: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12, backgroundColor: c.accent.primarySoft, justifyContent: 'center' },
  ctaSoftText: { fontSize: 13.5, fontWeight: '700', color: c.accent.primary },
  footNote: { textAlign: 'center', paddingHorizontal: 12 },
});
