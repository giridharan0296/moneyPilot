// Market allocation — stocks / MF / ETFs only (holdings + category targets).
// The Market half of Allocation; PortfolioBalanceScreen is the Assets half.

import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import { PieBreakdownView } from '../components/CategoryPieChart';
import SegmentedControl from '../components/SegmentedControl';
import { useAllocation } from '../contexts/AllocationContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { formatMoneyDisplay } from '../lib/currency';
import { instrumentDisplayLabel } from '../lib/instrumentMemory';
import {
  computeAllocationDrift,
  suggestRebalance,
} from '../lib/portfolioAllocation';
import useCachedQuotes from '../hooks/useCachedQuotes';
import { buildDisplayHoldings } from '../lib/portfolioHoldings';
import {
  MARKET_ALLOCATION_PRESETS,
  MARKET_CATEGORY_IDS,
  computeHoldingsInCategory,
  computeMarketAllocation,
  equalSplitMarketTargets,
  marketPresetSummary,
  marketPresetToTargets,
} from '../lib/marketAllocation';
import { radii, spacing } from '../lib/theme';

const ALLOCATION_TABS = [
  { key: 'assets', label: 'Assets' },
  { key: 'market', label: 'Market' },
];

const GROUPS = [
  { id: 'stocks', label: 'Stocks' },
  { id: 'mutual_funds', label: 'Funds' },
  { id: 'etfs', label: 'ETFs' },
];

function DriftPill({ row, styles }) {
  const c = useThemeColors();
  if (!row) {
    return (
      <View style={[styles.driftPill, { backgroundColor: c.bg.surfaceAlt }]}>
        <Text style={[styles.driftPillText, { color: c.text.secondary }]}>—</Text>
      </View>
    );
  }
  const tone = row.action === 'over'
    ? { bg: c.state.errorSurface, fg: c.accent.expense }
    : row.action === 'under'
      ? { bg: c.state.warningSurface, fg: c.state.warningSurfaceText }
      : { bg: c.bg.surfaceAlt, fg: c.text.secondary };
  const value = Math.round(row.driftPercent);
  return (
    <View style={[styles.driftPill, { backgroundColor: tone.bg }]}>
      <Text style={[styles.driftPillText, { color: tone.fg }]}>
        {value > 0 ? '+' : value < 0 ? '−' : ''}{Math.abs(value)}
      </Text>
    </View>
  );
}

function formatEntryDate(ts) {
  if (!ts) return null;
  try {
    return new Date(ts).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return null;
  }
}

function HoldingRow({ row, baseCurrency, styles }) {
  const { primary, secondary } = instrumentDisplayLabel({
    symbol: row.symbol,
    name: row.name,
  });
  const enteredLabel = formatEntryDate(row.lastEnteredAt);

  return (
    <View style={[styles.row, styles.rowDivider]}>
      <View style={styles.flexCopy}>
        <Text style={styles.name} numberOfLines={1}>{primary}</Text>
        {secondary ? (
          <Text style={styles.small} numberOfLines={1}>{secondary}</Text>
        ) : null}
        {enteredLabel ? (
          <Text style={styles.small}>Added {enteredLabel}</Text>
        ) : null}
      </View>
      <View style={styles.holdingRight}>
        <Text style={styles.holdingValue}>
          {formatMoneyDisplay(row.value, baseCurrency)}
        </Text>
        <Text style={styles.holdingPct}>
          {row.percentOfCategory.toFixed(1)}% of group · {row.percentOfMarket.toFixed(1)}% total
        </Text>
      </View>
    </View>
  );
}

export default function MarketAllocationScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { showToast } = useToast();
  const { categories, baseCurrency } = useSettings();
  const { investments } = useTransactions();
  const { holdings, instrumentPrefs } = usePortfolio();
  const { isPortfolioSymbolHidden } = useNetWorth();
  const { targets, upsertTarget, setTargetsBulk } = useAllocation();

  const investmentCategories = categories.investment ?? [];
  const marketCategories = useMemo(
    () => investmentCategories.filter((c) => MARKET_CATEGORY_IDS.includes(c.id)),
    [investmentCategories],
  );

  const [openGroup, setOpenGroup] = useState(null);
  const [draftPercents, setDraftPercents] = useState({});
  const [activePresetId, setActivePresetId] = useState(null);

  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: 'Allocation' });
  }, [navigation]);

  // Same live quotes Net Worth and Portfolio use, so the totals agree.
  const quotes = useCachedQuotes();
  const displayHoldings = useMemo(
    () => buildDisplayHoldings(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, quotes, isPortfolioSymbolHidden, instrumentPrefs],
  );

  const { rows: currentRows, totalValue } = useMemo(
    () => computeMarketAllocation({
      holdings: displayHoldings,
      investments,
      investmentCategories,
    }),
    [displayHoldings, investments, investmentCategories],
  );

  const marketTargets = useMemo(
    () => targets.filter((t) => MARKET_CATEGORY_IDS.includes(t.categoryId)),
    [targets],
  );

  const marketTargetSum = useMemo(
    () => marketTargets
      .filter((t) => t.active !== false)
      .reduce((sum, t) => sum + (Number(t.targetPercent) || 0), 0),
    [marketTargets],
  );

  const { rows: driftRows } = useMemo(
    () => computeAllocationDrift({
      targets: marketTargets,
      currentRows,
      totalValue,
      investmentCategories: marketCategories,
    }),
    [marketTargets, currentRows, totalValue, marketCategories],
  );

  const suggestions = useMemo(
    () => suggestRebalance(driftRows),
    [driftRows],
  );

  const targetByCategory = useMemo(
    () => new Map(targets.map((t) => [t.categoryId, t])),
    [targets],
  );
  const driftByCategory = useMemo(
    () => new Map(driftRows.map((r) => [r.categoryId, r])),
    [driftRows],
  );
  const currentByCategory = useMemo(
    () => new Map(currentRows.map((r) => [r.categoryId, r])),
    [currentRows],
  );

  const holdingsByGroup = useMemo(() => {
    const byGroup = {};
    for (const group of GROUPS) {
      byGroup[group.id] = computeHoldingsInCategory({
        holdings: displayHoldings,
        investments,
        categoryId: group.id,
        categoryTotal: currentRows.find((r) => r.categoryId === group.id)?.value ?? 0,
        marketTotal: totalValue,
      });
    }
    return byGroup;
  }, [displayHoldings, investments, currentRows, totalValue]);

  const getDraftPercent = (categoryId) => {
    if (draftPercents[categoryId] !== undefined) return draftPercents[categoryId];
    const t = targetByCategory.get(categoryId);
    return t?.targetPercent != null ? String(t.targetPercent) : '';
  };

  const commitPercent = (categoryId, raw) => {
    const trimmed = String(raw).trim();
    if (!trimmed) {
      upsertTarget(categoryId, 0);
      return;
    }
    const pct = Number(trimmed);
    if (!isFinite(pct) || pct < 0 || pct > 100) {
      showToast('Enter a percent between 0 and 100', { variant: 'error' });
      return;
    }
    upsertTarget(categoryId, pct);
    setActivePresetId(null);
  };

  const handleEqualSplit = () => {
    const existing = targets.filter((t) => !MARKET_CATEGORY_IDS.includes(t.categoryId));
    setTargetsBulk([...existing, ...equalSplitMarketTargets()]);
    setDraftPercents({});
    setActivePresetId(null);
    showToast('Split 100% across Stocks · MF · ETFs');
  };

  const handleApplyPreset = (preset) => {
    const entries = marketPresetToTargets(preset.id);
    if (!entries.length) {
      showToast('Preset unavailable', { variant: 'error' });
      return;
    }
    const existing = targets.filter((t) => !MARKET_CATEGORY_IDS.includes(t.categoryId));
    setTargetsBulk([...existing, ...entries]);
    setDraftPercents({});
    setActivePresetId(preset.id);
    showToast(`Applied ${preset.label} mix`);
  };

  // Switching halves unmounts this screen before onBlur can run.
  const switchTab = (key) => {
    if (key !== 'assets') return;
    Object.entries(draftPercents).forEach(([id, value]) => commitPercent(id, value));
    navigation.replace('PortfolioBalance');
  };

  const activePreset = MARKET_ALLOCATION_PRESETS.find((p) => p.id === activePresetId);
  const targetValid = Math.abs(marketTargetSum - 100) < 0.5;
  const barRows = currentRows.filter((r) => r.percent > 0);

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <SegmentedControl options={ALLOCATION_TABS} value="market" onChange={switchTab} />

        <View>
          <Text style={[styles.sectionLabel, styles.labelGap]}>Quick presets</Text>
          <View style={styles.chips}>
            {MARKET_ALLOCATION_PRESETS.map((preset) => {
              const selected = activePresetId === preset.id;
              return (
                <TouchableOpacity
                  key={preset.id}
                  onPress={() => handleApplyPreset(preset)}
                  activeOpacity={0.85}
                  style={[styles.chip, selected && styles.chipSelected]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {preset.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {activePreset ? (
            <Text style={[styles.small, styles.presetDetail]}>
              {activePreset.hint}. {marketPresetSummary(activePreset.id, investmentCategories)}
            </Text>
          ) : null}
        </View>

        {currentRows.length > 0 ? (
          <View style={styles.summaryCard}>
            <Text style={styles.sectionLabel}>Current mix</Text>
            <View style={styles.bar}>
              {barRows.map((r) => <View key={r.categoryId} style={{ flex: r.percent, backgroundColor: r.color }} />)}
            </View>
            <Text style={styles.small}>
              {barRows.map((r) => `${r.label} ${Math.round(r.percent)}%`).join(' · ')}
            </Text>
            <Text style={styles.small}>{formatMoneyDisplay(totalValue, baseCurrency)} across your portfolio holdings</Text>
          </View>
        ) : null}

        <View>
          <View style={[styles.spread, styles.labelGap]}>
            <Text style={styles.sectionLabel}>Target mix and drift</Text>
            <TouchableOpacity onPress={handleEqualSplit} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>Split evenly</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.card}>
            {marketCategories.map((cat, index) => (
              <View key={cat.id} style={[styles.row, index > 0 && styles.rowDivider]}>
                <View style={styles.flexCopy}>
                  <Text style={styles.name} numberOfLines={1}>{cat.label}</Text>
                  <Text style={styles.small}>Now {Math.round(currentByCategory.get(cat.id)?.percent ?? 0)}%</Text>
                </View>
                <View style={styles.targetBox}>
                  <TextInput
                    style={styles.targetInput}
                    value={getDraftPercent(cat.id)}
                    onChangeText={(v) => {
                      setDraftPercents((p) => ({ ...p, [cat.id]: v }));
                      setActivePresetId(null);
                    }}
                    onBlur={() => {
                      commitPercent(cat.id, getDraftPercent(cat.id));
                      setDraftPercents((p) => {
                        const next = { ...p };
                        delete next[cat.id];
                        return next;
                      });
                    }}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={themeColors.text.muted}
                    maxLength={5}
                    accessibilityLabel={`${cat.label} target percent`}
                  />
                  <Text style={styles.targetSuffix}>%</Text>
                </View>
                <DriftPill row={driftByCategory.get(cat.id)} styles={styles} />
              </View>
            ))}
          </View>
          {!targetValid ? (
            <Text style={styles.warnBanner}>
              Targets add up to {marketTargetSum.toFixed(0)}%. Stocks, funds and ETFs should total 100%.
            </Text>
          ) : null}
        </View>

        {suggestions.length > 0 && targetValid && totalValue > 0 ? (
          <View>
            <Text style={[styles.sectionLabel, styles.labelGap]}>Rebalance hints</Text>
            <View style={styles.card}>
              {suggestions.map((s, index) => {
                const over = s.action === 'over';
                return (
                  <View key={s.categoryId} style={[styles.row, index > 0 && styles.rowDivider]}>
                    <Text style={[styles.name, styles.flexCopy]}>{over ? 'Trim' : 'Add to'} {s.label.toLowerCase()}</Text>
                    <Text style={[styles.amount, { color: over ? themeColors.accent.expense : themeColors.accent.income }]}>
                      {over ? '−' : '+'}{formatMoneyDisplay(Math.abs(s.driftValue), baseCurrency)}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <View>
          <Text style={[styles.sectionLabel, styles.labelGap]}>Holdings breakdown</Text>
          <View style={styles.card}>
            {GROUPS.map((group, index) => {
              const open = openGroup === group.id;
              const rows = holdingsByGroup[group.id] ?? [];
              const value = currentRows.find((r) => r.categoryId === group.id)?.value ?? 0;
              return (
                <View key={group.id}>
                  <TouchableOpacity
                    style={[styles.keyRow, index > 0 && styles.rowDivider]}
                    onPress={() => setOpenGroup(open ? null : group.id)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                  >
                    <Text style={styles.keyLabel}>{group.label} · {rows.length} holding{rows.length === 1 ? '' : 's'}</Text>
                    <Text style={styles.keyValue}>{formatMoneyDisplay(value, baseCurrency)}</Text>
                    <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={16} color={themeColors.text.muted} />
                  </TouchableOpacity>
                  {open ? (
                    rows.length > 0 ? (
                      <>
                        <View style={styles.chartWrap}>
                          <PieBreakdownView rows={rows} baseCurrency={baseCurrency} maxLegend={6} />
                        </View>
                        {rows.map((row) => (
                          <HoldingRow key={row.symbol} row={row} baseCurrency={baseCurrency} styles={styles} />
                        ))}
                      </>
                    ) : (
                      <Text style={[styles.small, styles.emptyHint]}>
                        No {group.label.toLowerCase()} in portfolio yet. Log investments with a symbol or import broker holdings.
                      </Text>
                    )
                  ) : null}
                </View>
              );
            })}
          </View>
        </View>

        {totalValue <= 0 ? (
          <VisualEmptyState
            hero
            illustration="market"
            icon="trending-up"
            title="No market holdings yet"
            body="Import holdings or log purchases to see your mix."
            hint="Import from your broker or add an investment to begin."
          />
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  content: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing['4xl'], gap: spacing.lg },
  flexCopy: { flex: 1, minWidth: 0 },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },

  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  labelGap: { marginBottom: 8 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  amount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipSelected: { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  presetDetail: { marginTop: 8 },

  summaryCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 16,
    gap: 12,
  },
  bar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  targetBox: {
    width: 76,
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 14,
    backgroundColor: c.bg.surface,
  },
  targetInput: {
    minWidth: 26,
    padding: 0,
    fontSize: 16,
    fontWeight: '600',
    color: c.text.primary,
    textAlign: 'right',
  },
  targetSuffix: { fontSize: 16, fontWeight: '600', color: c.text.primary },
  driftPill: {
    width: 44,
    alignItems: 'center',
    borderRadius: radii.pill,
    paddingVertical: 3,
  },
  driftPillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, paddingHorizontal: 14 },
  keyLabel: { flex: 1, minWidth: 0, fontSize: 14, color: c.text.secondary },
  keyValue: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  chartWrap: { paddingHorizontal: 14, paddingBottom: 12 },
  emptyHint: { paddingHorizontal: 14, paddingBottom: 12 },
  holdingRight: { alignItems: 'flex-end', maxWidth: '45%' },
  holdingValue: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  holdingPct: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, textAlign: 'right' },

  warnBanner: {
    marginTop: 8,
    fontSize: 12.5,
    lineHeight: 17,
    color: c.state.warningSurfaceText,
    backgroundColor: c.state.warningSurface,
    padding: 12,
    borderRadius: 14,
    overflow: 'hidden',
  },
});
