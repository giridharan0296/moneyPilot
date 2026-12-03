// ----------------------------------------------------------------------------
// PortfolioBalanceScreen — the Assets half of Allocation: target allocation vs
// actual portfolio mix.
//
// Set desired % per investment category, see drift from current holdings,
// and get suggested amounts to add or trim (informational — no trades).
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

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
import useCachedQuotes from '../hooks/useCachedQuotes';
import { buildDisplayHoldings } from '../lib/portfolioHoldings';
import {
  ALLOCATION_PRESETS,
  computeAllocationDrift,
  computeCurrentAllocation,
  equalSplitTargets,
  presetSummary,
  presetToTargets,
  suggestRebalance,
} from '../lib/portfolioAllocation';
import { radii, spacing } from '../lib/theme';

const ALLOCATION_TABS = [
  { key: 'assets', label: 'Assets' },
  { key: 'market', label: 'Market' },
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

export default function PortfolioBalanceScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { showToast } = useToast();
  const { categories, baseCurrency, fxRates } = useSettings();
  const { investments } = useTransactions();
  const { holdings, instrumentPrefs } = usePortfolio();
  const { assets, isPortfolioSymbolHidden } = useNetWorth();
  const {
    targets,
    upsertTarget,
    setTargetsBulk,
  } = useAllocation();

  const investmentCategories = categories.investment ?? [];
  const [draftPercents, setDraftPercents] = useState({});
  const [activePresetId, setActivePresetId] = useState(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: 'Allocation' });
  }, [navigation]);

  // Same live quotes Net Worth and Portfolio use, so the totals agree.
  const quotes = useCachedQuotes();
  const displayHoldings = useMemo(
    () => buildDisplayHoldings(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, quotes, isPortfolioSymbolHidden, instrumentPrefs],
  );

  const { rows: currentRows, totalValue, source } = useMemo(
    () => computeCurrentAllocation({
      investments,
      holdings: displayHoldings,
      assets,
      investmentCategories,
      baseCurrency,
      fxRates,
    }),
    [investments, displayHoldings, assets, investmentCategories, baseCurrency, fxRates],
  );

  const { rows: driftRows, targetSum: driftTargetSum } = useMemo(
    () => computeAllocationDrift({
      targets,
      currentRows,
      totalValue,
      investmentCategories,
    }),
    [targets, currentRows, totalValue, investmentCategories],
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
    setTargetsBulk(equalSplitTargets(investmentCategories));
    setDraftPercents({});
    setActivePresetId(null);
    showToast('Split 100% evenly across categories');
  };

  const handleApplyPreset = (preset) => {
    const entries = presetToTargets(preset.id, investmentCategories);
    if (!entries.length) {
      showToast('No matching categories for this preset', { variant: 'error' });
      return;
    }
    setTargetsBulk(entries);
    setDraftPercents({});
    setActivePresetId(preset.id);
    showToast(`Applied ${preset.label} mix`);
  };

  // Switching halves unmounts this screen before onBlur can run.
  const switchTab = (key) => {
    if (key !== 'market') return;
    Object.entries(draftPercents).forEach(([id, value]) => commitPercent(id, value));
    navigation.replace('MarketAllocation');
  };

  const activePreset = ALLOCATION_PRESETS.find((p) => p.id === activePresetId);

  const targetValid = Math.abs(driftTargetSum - 100) < 0.5;
  const hasTargets = driftRows.length > 0;
  const offTarget = driftRows.some((r) => r.action !== 'ok');
  const barRows = currentRows.filter((r) => r.percent > 0);
  const firstTrimId = suggestions.find((s) => s.action === 'over')?.categoryId;

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.root}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <SegmentedControl options={ALLOCATION_TABS} value="assets" onChange={switchTab} />

        <View>
          <Text style={[styles.sectionLabel, styles.labelGap]}>Quick presets</Text>
          <View style={styles.chips}>
            {ALLOCATION_PRESETS.map((preset) => {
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
          {activePreset && (
            <Text style={[styles.small, styles.presetDetail]}>
              {activePreset.hint}. {presetSummary(activePreset.id, investmentCategories)}
            </Text>
          )}
        </View>

        {currentRows.length > 0 && (
          <View style={styles.summaryCard}>
            <View style={styles.spread}>
              <Text style={styles.sectionLabel}>Current allocation</Text>
              {hasTargets ? (
                <View style={[styles.pill, { backgroundColor: offTarget ? themeColors.state.warningSurface : themeColors.state.successSurface }]}>
                  <Text style={[styles.pillText, { color: offTarget ? themeColors.state.warningSurfaceText : themeColors.accent.income }]}>
                    {offTarget ? 'Off target' : 'On target'}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.bar}>
              {barRows.map((r) => <View key={r.categoryId} style={{ flex: r.percent, backgroundColor: r.color }} />)}
            </View>
            <Text style={styles.small}>
              {barRows.map((r) => `${r.label} ${Math.round(r.percent)}%`).join(' · ')}
            </Text>
            <View style={styles.spread}>
              <Text style={[styles.small, styles.flexCopy]}>
                {formatMoneyDisplay(totalValue, baseCurrency)} · based on {source === 'holdings' ? 'holdings and assets' : 'logged contributions'}
              </Text>
              <TouchableOpacity onPress={() => setShowBreakdown((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: showBreakdown }}>
                <Text style={styles.link}>{showBreakdown ? 'Hide chart' : 'Chart'}</Text>
              </TouchableOpacity>
            </View>
            {showBreakdown ? (
              <PieBreakdownView rows={currentRows} baseCurrency={baseCurrency} maxLegend={8} />
            ) : null}
          </View>
        )}

        <View>
          <View style={[styles.spread, styles.labelGap]}>
            <Text style={styles.sectionLabel}>Target allocation and drift</Text>
            <TouchableOpacity onPress={handleEqualSplit} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>Split evenly</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.card}>
            {investmentCategories.map((cat, index) => (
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
              Targets add up to {driftTargetSum.toFixed(0)}%. Make them total 100% for rebalance suggestions.
            </Text>
          ) : null}
        </View>

        {suggestions.length > 0 && targetValid && totalValue > 0 && (
          <View>
            <Text style={[styles.sectionLabel, styles.labelGap]}>Rebalance suggestions</Text>
            <View style={styles.card}>
              {suggestions.map((s, index) => {
                const over = s.action === 'over';
                return (
                  <View key={s.categoryId} style={[styles.row, index > 0 && styles.rowDivider]}>
                    <View style={styles.flexCopy}>
                      <Text style={styles.name}>{over ? 'Reduce' : 'Add to'} {s.label.toLowerCase()}</Text>
                      {s.categoryId === firstTrimId ? (
                        <Text style={styles.small}>Or direct new SIPs elsewhere</Text>
                      ) : null}
                    </View>
                    <Text style={[styles.amount, { color: over ? themeColors.accent.expense : themeColors.accent.income }]}>
                      {over ? '−' : '+'}{formatMoneyDisplay(Math.abs(s.driftValue), baseCurrency)}
                    </Text>
                  </View>
                );
              })}
            </View>
            <Text style={[styles.small, styles.note]}>Informational only. Amounts to move toward your target mix.</Text>
          </View>
        )}

        {totalValue <= 0 && (
          <VisualEmptyState
            hero
            illustration="assetmix"
            icon="chart-bar-stacked"
            title="No portfolio value yet"
            body="Log investments or import holdings to see your split by asset type."
            hint="Add an investment from the Investments tab to get started."
          />
        )}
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
  note: { marginTop: 8 },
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
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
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
