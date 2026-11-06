// ----------------------------------------------------------------------------
// NetWorthScreen — the personal balance sheet.
//
// Layout:
//
//   ┌──────────────────────────────┐
//   │  NET WORTH  ₹XX,XX,XXX       │  ← summary hero
//   │  Assets ─ Liabilities        │
//   └──────────────────────────────┘
//   ┌──────────────────────────────┐
//   │  Assets · ₹YY,YY,YYY         │
//   │    🏠 3BHK Bangalore  ₹30L   │  ← tap to edit / delete
//   │    📈 Portfolio       ₹5L    │
//   │    + Add asset               │
//   └──────────────────────────────┘
//   ┌──────────────────────────────┐
//   │  Liabilities · ₹ZZ,ZZ,ZZZ    │
//   │    🏠 Home Loan   ₹14L        │
//   │    + Add liability            │
//   └──────────────────────────────┘
//
// Add is an inline form (same UX pattern as SettingsScreen). Tap an existing
// row to expand into edit mode.
// ----------------------------------------------------------------------------

import { MASKED_AMOUNT, areAmountsHidden } from '../lib/privacyState';
import React, { useEffect, useMemo, useState } from 'react';
import DateTimePicker from '../components/DatePicker';
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  useWindowDimensions,
} from 'react-native';

import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import AppIcon from '../components/AppIcon';
import { fetchIndicativeMetalRates, formatMetalRateHint, METAL_PURITY, valuePhysicalMetal } from '../lib/metalRates';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import NetWorthChart from '../components/NetWorthChart';
import { applyRealEstateHistory } from '../lib/netWorthHistory';
import ScreenHelpIntro from '../components/ScreenHelpIntro';
import { StatusBadge } from '../components/UiPrimitives';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import { HELP_NET_WORTH } from '../lib/helpContent';
import {
  CURRENCIES,
  currencyMeta,
  formatMoney as formatMoneyCurrency,
  formatMoneyDisplay,
  lookupRateOrOne,
} from '../lib/currency';
import { moneyText } from '../lib/theme';
import { useNavigation } from '@react-navigation/native';
import { NETWORTH_LAYOUT_V2_ENABLED, WEALTH_SEGMENTS_ENABLED } from '../constants';
import { useTransactions } from '../contexts/TransactionsContext';
import { baseAmountOf } from '../lib/currency';
import { averageMonthlySpend, liquidityTiers, monthsOfCover } from '../lib/netWorthLiquidity';
import { buildMovement } from '../lib/netWorthMovement';
import { usePeriodPrefs } from '../lib/periodPrefs';
import { countStale, valueFreshness } from '../lib/staleValues';
import {
  EPF_ASSET_CATEGORY,
  EPF_INVESTMENT_SUB_CATEGORY,
  buildEpfContributionPatch,
  filterEpfAssets,
  findDuplicateUan,
  formatEpfPeriod,
  formatEpfPeriodLabel,
  formatUanDisplay,
  getEpfContributions,
  isEpfAsset,
  isValidUan,
  lastEpfContribution,
  normalizeUan,
  suggestEpfName,
  totalEpfValue,
} from '../lib/epfAssets';
import { portfolioKindLabel } from '../lib/portfolioNetWorthSync';

function formatMoney(n) {
  if (!isFinite(n)) return '0.00';
  if (areAmountsHidden()) return MASKED_AMOUNT;
  return Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// How much of the assets is in each category: one stacked bar plus a legend.
// Tapping a legend row scrolls nothing; the grouped lists below carry the detail.
function AllocationCard({ rows, total, movable, immovable, baseCurrency }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  if (!rows.length || !(total > 0)) return null;
  const shown = rows.slice(0, 6);
  const restValue = rows.slice(6).reduce((sum, r) => sum + r.value, 0);
  return (
    <View style={styles.allocCard}>
      <Text style={styles.allocTitle}>Where your assets are</Text>
      <View style={styles.allocBar} accessibilityRole="image" accessibilityLabel="Asset allocation">
        {rows.map((r) => (
          <View key={r.id} style={{ flex: r.value, backgroundColor: r.color ?? themeColors.text.muted }} />
        ))}
      </View>
      {shown.map((r) => (
        <View key={r.id} style={styles.allocRow}>
          <View style={[styles.allocDot, { backgroundColor: r.color ?? themeColors.text.muted }]} />
          <Text style={styles.allocLabel} numberOfLines={1}>{r.emoji} {r.label}</Text>
          <Text style={styles.allocPct}>{Math.round((r.value / total) * 100)}%</Text>
          <Text style={styles.allocValue}>{formatMoneyDisplay(r.value, baseCurrency)}</Text>
        </View>
      ))}
      {restValue > 0 ? (
        <View style={styles.allocRow}>
          <View style={[styles.allocDot, { backgroundColor: themeColors.text.muted }]} />
          <Text style={styles.allocLabel}>Other</Text>
          <Text style={styles.allocPct}>{Math.round((restValue / total) * 100)}%</Text>
          <Text style={styles.allocValue}>{formatMoneyDisplay(restValue, baseCurrency)}</Text>
        </View>
      ) : null}
      <Text style={styles.allocFoot}>
        Movable {formatMoneyDisplay(movable, baseCurrency)} · Immovable {formatMoneyDisplay(immovable, baseCurrency)}
      </Text>
    </View>
  );
}

// Bottom sheet explaining the change shown under the net worth number.
function MovementSheet({ movement, baseCurrency, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  if (!movement) return null;
  const money = (n) => formatMoneyDisplay(n, baseCurrency, { withSign: true });
  const tone = (n) => (n >= 0 ? themeColors.accent.income : themeColors.accent.expense);
  const sinceText = movement.fromPriorMonth
    ? 'this month'
    : `since ${new Date(movement.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
  // Paying debt down helps net worth, so show debt as its effect.
  const debtEffect = -movement.liabilitiesDelta;
  const rows = [
    { label: 'Saved from income', hint: 'Income minus spending', value: movement.saved },
    { label: 'Growth and other changes', hint: 'Market moves, revaluations and the rest', value: movement.growth },
  ];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetWrap}>
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.sheet}>
          <ScrollView>
            <Text style={styles.moveTitle}>What moved your net worth</Text>
            <Text style={[styles.moveTotal, { color: tone(movement.delta) }]}>
              {money(movement.delta)} {sinceText}
            </Text>

            <Text style={styles.moveHead}>Where it came from</Text>
            {rows.map((r) => (
              <View key={r.label} style={styles.moveRow}>
                <View style={styles.moveCopy}>
                  <Text style={styles.moveLabel}>{r.label}</Text>
                  <Text style={styles.moveHint}>{r.hint}</Text>
                </View>
                <Text style={[styles.moveValue, { color: tone(r.value) }]}>{money(r.value)}</Text>
              </View>
            ))}

            <Text style={styles.moveHead}>Assets and debt</Text>
            <View style={styles.moveRow}>
              <Text style={[styles.moveLabel, styles.moveCopy]}>Assets</Text>
              <Text style={[styles.moveValue, { color: tone(movement.assetsDelta) }]}>{money(movement.assetsDelta)}</Text>
            </View>
            <View style={styles.moveRow}>
              <Text style={[styles.moveLabel, styles.moveCopy]}>{debtEffect >= 0 ? 'Debt paid down' : 'Debt added'}</Text>
              <Text style={[styles.moveValue, { color: tone(debtEffect) }]}>{money(debtEffect)}</Text>
            </View>

            <Text style={styles.moveHead}>Biggest movers</Text>
            {movement.movers.length > 0 ? movement.movers.slice(0, 6).map((m) => (
              <View key={m.id} style={styles.moveRow}>
                <Text style={[styles.moveLabel, styles.moveCopy]} numberOfLines={1}>{m.emoji} {m.label}</Text>
                <Text style={[styles.moveValue, { color: tone(m.effect) }]}>{money(m.effect)}</Text>
              </View>
            )) : (
              <Text style={styles.moveHint}>
                {movement.hasCategoryDetail
                  ? 'No category changed by much.'
                  : 'Category detail starts with today. Check back in a few days.'}
              </Text>
            )}

            <Text style={styles.moveFoot}>
              Saved is income minus spending since the start of the period. Growth is everything else, so both are estimates.
            </Text>
          </ScrollView>
          <TouchableOpacity style={styles.moveClose} onPress={onClose} accessibilityRole="button">
            <Text style={styles.moveCloseText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

// How quickly the assets could be turned into cash.
function LiquidityCard({ tiers, total, reachable, cover, baseCurrency }) {
  const styles = useThemedStyles(makeStyles);
  if (!(total > 0)) return null;
  return (
    <View style={styles.allocCard}>
      <Text style={styles.allocTitle}>How quickly you can reach it</Text>
      <View style={styles.allocBar} accessibilityRole="image" accessibilityLabel="Liquidity split">
        {tiers.filter((t) => t.value > 0).map((t) => (
          <View key={t.id} style={{ flex: t.value, backgroundColor: t.color }} />
        ))}
      </View>
      {tiers.map((t) => (
        <View key={t.id} style={styles.allocRow}>
          <View style={[styles.allocDot, { backgroundColor: t.color }]} />
          <Text style={styles.allocLabel}>{t.label}</Text>
          <Text style={styles.allocPct}>{Math.round(t.percent)}%</Text>
          <Text style={styles.allocValue}>{formatMoneyDisplay(t.value, baseCurrency)}</Text>
        </View>
      ))}
      <Text style={styles.allocFoot}>
        Within days: {formatMoneyDisplay(reachable, baseCurrency)}
        {cover != null ? ` · about ${cover >= 120 ? '10+ years' : `${cover.toFixed(cover >= 10 ? 0 : 1)} months`} of your spending` : ''}
      </Text>
    </View>
  );
}

// EPF is one kind of asset, so its section stays folded to a single row until
// it is needed.
function CollapsibleEpf({ epfAssets, epfTotal, baseCurrency, children }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity
        style={styles.epfRow}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Provident Fund (EPF)"
      >
        <Text style={styles.epfRowTitle}>Provident Fund (EPF)</Text>
        <Text style={styles.epfRowMeta}>
          {epfAssets.length > 0 ? formatMoneyDisplay(epfTotal, baseCurrency) : 'Add'}
        </Text>
        <AppIcon name={open ? 'chevron-down' : 'chevron-right'} size={16} color={themeColors.text.muted} strokeWidth={2.2} />
      </TouchableOpacity>
      {open ? children : null}
    </>
  );
}

export default function NetWorthScreen() {
  const navigation = useNavigation();
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    assets,
    liabilities,
    assetCategories,
    liabilityCategories,
    summary,
    history,
    addAsset,
    updateAsset,
    deleteAsset,
    restoreAsset,
    addLiability,
    updateLiability,
    deleteLiability,
    restoreLiability,
    findAssetCategory,
    findLiabilityCategory,
    hidePortfolioSymbol,
    unhidePortfolioSymbol,
  } = useNetWorth();
  const { baseCurrency, fxRates } = useSettings();
  const { showUndoableToast } = useToast();

  // Chart width — match the container's 16px horizontal padding + subtract
  // the chart card's own 16px inner padding on both sides so the SVG
  // renders edge-to-edge inside the card without clipping.
  //
  // useWindowDimensions (not Dimensions.get, which reads once and never
  // updates) so rotating the device, entering split-screen, or resizing
  // the browser window on web doesn't leave the chart's width stuck at
  // whatever it was on mount — every other measurement on this screen is
  // just flex layout and adapts for free; this is the one place that
  // bakes in a pixel width, so it's the one place that needs to react.
  const { width: windowWidth } = useWindowDimensions();
  const chartWidth = windowWidth - 16 * 2 - 16 * 2;

  const netWorthPositive = summary.netWorth >= 0;
  const epfAssets = filterEpfAssets(assets);
  const nonEpfAssets = assets.filter((asset) => !isEpfAsset(asset));
  const epfTotal = totalEpfValue(assets, fxRates, baseCurrency);
  const hasPortfolioSyncedAssets = assets.some((asset) => asset.linkedPortfolioSync);
  const immovableAssets = summary.assetsByCategory.find((row) => row.id === 'realestate')?.value ?? 0;
  const assetClassification = {
    immovable: immovableAssets,
    movable: Math.max(0, summary.totalAssets - immovableAssets),
  };
  const chartHistory = useMemo(
    () => applyRealEstateHistory(history, assets),
    [assets, history],
  );
  const hasEstimatedRealEstate = assets.some(
    (asset) => asset.valuationMethod === 'real_estate_growth' && asset.purchaseDate,
  );

  // Wrap deletes with an undo-toast. The full item is captured before the
  // delete so restore is exact (same id, same createdAt/updatedAt).
  const undoableDeleteAsset = (item) => {
    const symbol = item.portfolioSymbol;
    if (item.linkedPortfolioSync && symbol) {
      hidePortfolioSymbol(symbol);
    }
    deleteAsset(item.id);
    showUndoableToast({
      message: `Removed ${item.name} from Net Worth and Portfolio`,
      onUndo: () => {
        restoreAsset(item);
        if (item.linkedPortfolioSync && symbol) {
          unhidePortfolioSymbol(symbol);
        }
      },
    });
  };
  const undoableDeleteLiability = (item) => {
    deleteLiability(item.id);
    showUndoableToast({
      message: `Deleted liability: ${item.name}`,
      onUndo: () => restoreLiability(item),
    });
  };

  // ---- New layout state ----
  const [addRequest, setAddRequest] = useState(null); // { kind: 'asset' | 'liability', nonce }
  const { income, expenses } = useTransactions();
  const periodPrefs = usePeriodPrefs();
  const [movementOpen, setMovementOpen] = useState(false);
  const movement = useMemo(() => buildMovement({
    history,
    summary,
    income,
    expenses,
    fxRates,
    baseCurrency,
    assetMeta: Object.fromEntries(assetCategories.map((cat) => [cat.id, cat])),
    liabilityMeta: Object.fromEntries(liabilityCategories.map((cat) => [cat.id, cat])),
    monthStartDay: periodPrefs.monthStartDay,
  }), [history, summary, income, expenses, fxRates, baseCurrency, assetCategories, liabilityCategories, periodPrefs]);
  const change = movement;
  const assetsTotalBase = summary.totalAssets;
  const liquidity = useMemo(
    () => liquidityTiers(summary.assetsByCategory, epfTotal),
    [summary.assetsByCategory, epfTotal],
  );
  const monthsCover = useMemo(() => monthsOfCover(
    liquidity.reachable,
    averageMonthlySpend(expenses, (tx) => baseAmountOf(tx, fxRates, baseCurrency, 'amount')),
  ), [liquidity.reachable, expenses, fxRates, baseCurrency]);
  const staleCount = useMemo(
    () => countStale(assets) + countStale(liabilities),
    [assets, liabilities],
  );

  const askWhatToAdd = () => {
    Alert.alert('Add to net worth', undefined, [
      { text: 'Asset', onPress: () => setAddRequest({ kind: 'asset', nonce: Date.now() }) },
      { text: 'Liability', onPress: () => setAddRequest({ kind: 'liability', nonce: Date.now() }) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  if (NETWORTH_LAYOUT_V2_ENABLED) {
    return (
      <KeyboardAvoidingView
        style={styles.root}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={[styles.container, styles.containerV2]} keyboardShouldPersistTaps="handled">
          <ScreenHelpIntro title="Net worth" help={HELP_NET_WORTH} />

          <View style={styles.heroCard}>
            <Text style={styles.heroLabel}>NET WORTH</Text>
            <Text
              style={[
                styles.heroValue,
                { color: netWorthPositive ? themeColors.text.primary : themeColors.accent.expense },
              ]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.7}
            >
              {formatMoneyDisplay(summary.netWorth, baseCurrency)}
            </Text>
            {change ? (
              <TouchableOpacity
                onPress={() => setMovementOpen(true)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="See what moved your net worth"
              >
                <Text
                  style={[
                    styles.heroChange,
                    { color: change.delta >= 0 ? themeColors.accent.income : themeColors.accent.expense },
                  ]}
                >
                  {change.delta >= 0 ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(change.delta), baseCurrency)}
                  {change.percent != null ? ` · ${Math.abs(change.percent).toFixed(1)}%` : ''}
                  {change.fromPriorMonth
                    ? ' this month'
                    : ` since ${new Date(change.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`}
                  {'  ›'}
                </Text>
              </TouchableOpacity>
            ) : null}
            <View style={styles.heroBreakdownRow}>
              <View style={styles.heroPill}>
                <Text style={styles.heroPillLabel}>Assets</Text>
                <Text style={[styles.heroPillValue, { color: themeColors.accent.income }]}>
                  {formatMoneyDisplay(summary.totalAssets, baseCurrency)}
                </Text>
              </View>
              <View style={styles.heroPill}>
                <Text style={styles.heroPillLabel}>Liabilities</Text>
                <Text style={[styles.heroPillValue, { color: themeColors.accent.expense }]}>
                  {formatMoneyDisplay(summary.totalLiabilities, baseCurrency)}
                </Text>
              </View>
            </View>
          </View>

          <View style={styles.chartCard}>
            <Text style={styles.chartTitle}>Net worth over time</Text>
            <NetWorthChart
              history={chartHistory}
              width={chartWidth}
              defaultRangeId={hasEstimatedRealEstate ? 'all' : '90d'}
              baseCurrency={baseCurrency}
            />
          </View>

          <AllocationCard
            rows={summary.assetsByCategory}
            total={assetsTotalBase}
            movable={assetClassification.movable}
            immovable={assetClassification.immovable}
            baseCurrency={baseCurrency}
          />

          <LiquidityCard
            tiers={liquidity.tiers}
            total={liquidity.total}
            reachable={liquidity.reachable}
            cover={monthsCover}
            baseCurrency={baseCurrency}
          />

          {staleCount > 0 ? (
            <View style={styles.staleNote}>
              <AppIcon name="alert-triangle" size={14} color={styles.staleNoteText.color} strokeWidth={2.1} />
              <Text style={styles.staleNoteText}>
                {staleCount} value{staleCount === 1 ? ' was' : 's were'} last updated over 6 months ago. Tap a row to refresh it.
              </Text>
            </View>
          ) : null}

          {hasPortfolioSyncedAssets ? (
            <View style={styles.syncNotice}>
              <AppIcon name="briefcase" size={14} color={styles.syncNoticeText.color} strokeWidth={2.1} />
              <Text style={styles.syncNoticeText}>
                Synced from Portfolio. Updates when you log units or refresh prices.
              </Text>
            </View>
          ) : null}

          <CollapsibleEpf epfAssets={epfAssets} epfTotal={epfTotal} baseCurrency={baseCurrency}>
            <EpfQuickSection
              epfAssets={epfAssets}
              epfTotal={epfTotal}
              allAssets={assets}
              assetCategories={assetCategories}
              findCategory={findAssetCategory}
              onAdd={addAsset}
              onUpdate={updateAsset}
              onDelete={undoableDeleteAsset}
              showUndoableToast={showUndoableToast}
              baseCurrency={baseCurrency}
              fxRates={fxRates}
            />
          </CollapsibleEpf>

          <ItemSection
            grouped
            addRequest={addRequest?.kind === 'asset' ? addRequest : null}
            title="Assets"
            subtitle=""
            total={summary.totalAssets}
            items={nonEpfAssets}
            categories={assetCategories}
            findCategory={findAssetCategory}
            amountKey="value"
            amountLabel="Current value"
            namePlaceholder="e.g. HDFC Savings, 3BHK Bangalore"
            onAdd={addAsset}
            onUpdate={updateAsset}
            onDelete={undoableDeleteAsset}
            emptyMessage="No other assets yet. Tap + to add cash, property, gold or anything else you own."
            accent={themeColors.accent.income}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
          />

          <ItemSection
            grouped
            addRequest={addRequest?.kind === 'liability' ? addRequest : null}
            title="Liabilities"
            subtitle=""
            total={summary.totalLiabilities}
            items={liabilities}
            categories={liabilityCategories}
            findCategory={findLiabilityCategory}
            amountKey="outstanding"
            amountLabel="Outstanding"
            namePlaceholder="e.g. Home Loan, HDFC Credit Card"
            onAdd={addLiability}
            onUpdate={updateLiability}
            onDelete={undoableDeleteLiability}
            emptyMessage="No liabilities. Tap + to add loans or credit balances."
            accent={themeColors.accent.expense}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
          />

          {WEALTH_SEGMENTS_ENABLED ? null : (
            <>
          <Text style={styles.toolsTitle} accessibilityRole="header">Investments</Text>
          <View style={styles.toolsRow}>
            {[
              { icon: 'pie-chart', label: 'Log', route: 'InvestmentsHome' },
              { icon: 'briefcase', label: 'Portfolio', route: 'Portfolio' },
              { icon: 'scale', label: 'Rebalance', route: 'PortfolioBalance' },
              { icon: 'bar-chart-2', label: 'Market mix', route: 'MarketAllocation' },
            ].map((tool) => (
              <TouchableOpacity
                key={tool.route}
                style={styles.toolChip}
                onPress={() => navigation.navigate(tool.route)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={tool.label}
              >
                <AppIcon name={tool.icon} size={16} color={themeColors.accent.primary} strokeWidth={2.1} />
                <Text style={styles.toolChipText}>{tool.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
            </>
          )}
        </ScrollView>

        {movementOpen ? (
          <MovementSheet movement={movement} baseCurrency={baseCurrency} onClose={() => setMovementOpen(false)} />
        ) : null}

        <TouchableOpacity
          style={[styles.fab, { backgroundColor: themeColors.accent.primary }]}
          onPress={askWhatToAdd}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Add an asset or liability"
        >
          <AppIcon name="plus" size={26} color="#fff" strokeWidth={2.6} />
        </TouchableOpacity>
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container}>

        <ScreenHelpIntro
          title="Balance sheet"
          subtitle="What you own minus what you owe — updated from accounts and Portfolio."
          help={HELP_NET_WORTH}
        />

        {/* HERO — Net Worth */}
        <View style={styles.heroCard}>
          <Text style={styles.heroLabel}>NET WORTH</Text>
          <Text
            style={[
              styles.heroValue,
              { color: netWorthPositive ? themeColors.text.primary : themeColors.accent.expense },
            ]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.7}
          >
            {formatMoneyDisplay(summary.netWorth, baseCurrency)}
          </Text>
          <View style={styles.heroBreakdownRow}>
            <View style={styles.heroPill}>
              <Text style={styles.heroPillLabel}>Assets</Text>
              <Text style={[styles.heroPillValue, { color: themeColors.accent.income }]}>
                {formatMoneyDisplay(summary.totalAssets, baseCurrency)}
              </Text>
            </View>
            <View style={styles.heroPill}>
              <Text style={styles.heroPillLabel}>Liabilities</Text>
              <Text style={[styles.heroPillValue, { color: themeColors.accent.expense }]}>
                {formatMoneyDisplay(summary.totalLiabilities, baseCurrency)}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.classificationCard}>
          <View style={styles.classificationItem}>
            <Text style={styles.classificationLabel}>Movable assets</Text>
            <Text style={styles.classificationValue}>{formatMoneyDisplay(assetClassification.movable, baseCurrency)}</Text>
            <Text style={styles.classificationHint}>Cash, investments, vehicles and physical metals</Text>
          </View>
          <View style={styles.classificationDivider} />
          <View style={styles.classificationItem}>
            <Text style={styles.classificationLabel}>Immovable assets</Text>
            <Text style={styles.classificationValue}>{formatMoneyDisplay(assetClassification.immovable, baseCurrency)}</Text>
            <Text style={styles.classificationHint}>Land and real estate</Text>
          </View>
        </View>

        {/* INVESTMENTS — the Wealth tab lands here, so the investing tools
            live one tap below the headline number. */}
        <Text style={styles.groupTitle} accessibilityRole="header">Investments</Text>
        <MenuGroup>
          <MenuRow
            grouped
            first
            icon="pie-chart"
            title="Investment log"
            description="Contributions by month, with a breakdown by asset."
            tint={themeColors.accent.investment}
            onPress={() => navigation.navigate('InvestmentsHome')}
          />
          <MenuRow
            grouped
            icon="briefcase"
            title="Portfolio"
            description="Holdings, current value and daily change."
            tint={themeColors.accent.income}
            onPress={() => navigation.navigate('Portfolio')}
          />
          <MenuRow
            grouped
            icon="scale"
            title="Rebalance"
            description="Compare your allocation with your targets."
            tint={themeColors.accent.orange}
            onPress={() => navigation.navigate('PortfolioBalance')}
          />
          <MenuRow
            grouped
            icon="bar-chart-2"
            title="Market mix"
            description="Stocks, funds and ETFs at a glance."
            tint={themeColors.accent.primary}
            onPress={() => navigation.navigate('MarketAllocation')}
          />
        </MenuGroup>
        <View style={styles.groupGap} />

        {/* HISTORY CHART — daily NW snapshots. On a fresh install this
            shows a "come back tomorrow" prompt; the context auto-samples
            as soon as totals change so the first point lands immediately. */}
        <View style={styles.chartCard}>
          <View style={styles.chartHeader}>
            <Text style={styles.chartTitle}>Net worth over time</Text>
            <Text style={styles.chartSub}>
              One point per day · property history may include growth-based estimates
            </Text>
          </View>
          <NetWorthChart
            history={chartHistory}
            width={chartWidth}
            defaultRangeId={hasEstimatedRealEstate ? 'all' : '90d'}
            baseCurrency={baseCurrency}
          />
        </View>

        {hasPortfolioSyncedAssets ? (
          <View style={styles.syncNotice}>
            <AppIcon name="briefcase" size={14} color={styles.syncNoticeText.color} strokeWidth={2.1} />
            <Text style={styles.syncNoticeText}>
              Synced from Portfolio — updates when you log symbol + units or refresh prices.
            </Text>
          </View>
        ) : null}

        <EpfQuickSection
          epfAssets={epfAssets}
          epfTotal={epfTotal}
          allAssets={assets}
          assetCategories={assetCategories}
          findCategory={findAssetCategory}
          onAdd={addAsset}
          onUpdate={updateAsset}
          onDelete={undoableDeleteAsset}
          showUndoableToast={showUndoableToast}
          baseCurrency={baseCurrency}
          fxRates={fxRates}
        />

        {/* ASSETS */}
        <ItemSection
          title="Assets"
          subtitle="What you own"
          total={summary.totalAssets}
          items={nonEpfAssets}
          categories={assetCategories}
          findCategory={findAssetCategory}
          amountKey="value"
          amountLabel="Current value"
          namePlaceholder="e.g. HDFC Savings, 3BHK Bangalore"
          onAdd={addAsset}
          onUpdate={updateAsset}
          onDelete={undoableDeleteAsset}
          emptyMessage="No other assets yet. Tap + to add cash, property, gold, or anything else you own."
          accent={themeColors.accent.income}
          baseCurrency={baseCurrency}
          fxRates={fxRates}
        />

        {/* LIABILITIES */}
        <ItemSection
          title="Liabilities"
          subtitle="What you owe"
          total={summary.totalLiabilities}
          items={liabilities}
          categories={liabilityCategories}
          findCategory={findLiabilityCategory}
          amountKey="outstanding"
          amountLabel="Outstanding"
          namePlaceholder="e.g. Home Loan – SBI, HDFC Credit Card"
          onAdd={addLiability}
          onUpdate={updateLiability}
          onDelete={undoableDeleteLiability}
          emptyMessage="No liabilities. Tap + to add loans or credit balances."
          accent={themeColors.accent.expense}
          baseCurrency={baseCurrency}
          fxRates={fxRates}
        />

        <Text style={styles.footer}>
          Update the numbers whenever they change — monthly is a good rhythm.
        </Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ----------------------------------------------------------------------------
// EpfContributionForm — log a monthly employee + employer deposit.
// ----------------------------------------------------------------------------
function EpfContributionForm({
  initialAssetId,
  epfAssets,
  accent,
  onCancel,
  onSubmit,
  baseCurrency,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const placeholder = themeColors.text.muted;
  const [selectedId, setSelectedId] = useState(initialAssetId ?? epfAssets[0]?.id ?? null);
  const selectedAsset = epfAssets.find((item) => item.id === selectedId) ?? epfAssets[0] ?? null;
  const [employeeShare, setEmployeeShare] = useState('');
  const [employerMatches, setEmployerMatches] = useState(true);
  const [employerShare, setEmployerShare] = useState('');
  const [monthDate, setMonthDate] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [showMonthPicker, setShowMonthPicker] = useState(false);
  const [note, setNote] = useState('');

  const period = formatEpfPeriod(monthDate);
  const ee = parseFloat(employeeShare) || 0;
  const er = employerMatches ? ee : (parseFloat(employerShare) || 0);
  const total = ee + er;
  const nextBalance = (Number(selectedAsset?.value) || 0) + total;

  const handleSubmit = () => {
    if (!selectedAsset) return;
    const result = buildEpfContributionPatch(selectedAsset, {
      employeeShare: ee,
      employerShare: er,
      period,
      note,
    });
    if (!result.ok) {
      Alert.alert('Cannot record', result.error);
      return;
    }
    onSubmit(selectedAsset, result.patch, result.entry);
  };

  return (
    <View style={styles.form}>
      <Text style={styles.epfFormIntro}>
        Add this month's employee + employer deposit. Your EPF balance increases by the total — no need to re-enter the full passbook amount.
      </Text>

      {epfAssets.length > 1 && (
        <>
          <Text style={styles.formLabel}>UAN account</Text>
          <View style={styles.chipRow}>
            {epfAssets.map((item) => {
              const active = selectedId === item.id;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.chip, active && { borderColor: accent, backgroundColor: accent + '20' }]}
                  onPress={() => setSelectedId(item.id)}
                >
                  <Text style={[styles.chipText, active && { color: accent, fontWeight: '700' }]} numberOfLines={1}>
                    {item.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}

      {selectedAsset && (
        <Text style={styles.itemNote}>
          Current balance: {formatMoneyCurrency(selectedAsset.value, selectedAsset.currency ?? baseCurrency)}
          {(() => {
            const last = lastEpfContribution(selectedAsset);
            return last ? ` · Last recorded: ${formatEpfPeriodLabel(last.period)}` : '';
          })()}
        </Text>
      )}

      <Text style={styles.formLabel}>Month</Text>
      <TouchableOpacity style={styles.input} onPress={() => setShowMonthPicker(true)}>
        <Text style={{ color: themeColors.text.primary }}>{formatEpfPeriodLabel(period)}</Text>
      </TouchableOpacity>
      {showMonthPicker && (
        <DateTimePicker
          value={monthDate}
          mode="date"
          maximumDate={new Date()}
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={(event, selected) => {
            if (Platform.OS !== 'ios') setShowMonthPicker(false);
            if (event?.type !== 'dismissed' && selected) {
              setMonthDate(new Date(selected.getFullYear(), selected.getMonth(), 1));
            }
          }}
        />
      )}

      <Text style={styles.formLabel}>Employee share</Text>
      <AmountCalculatorButton value={employeeShare} onChangeText={setEmployeeShare}>
        <TextInput
          style={styles.input}
          value={employeeShare}
          onChangeText={setEmployeeShare}
          keyboardType="decimal-pad"
          placeholder="e.g. 1800"
          placeholderTextColor={placeholder}
          autoFocus
        />
      </AmountCalculatorButton>

      <Text style={styles.formLabel}>Employer share</Text>
      <View style={styles.chipRow}>
        {[['match', 'Matches employee'], ['custom', 'Custom amount']].map(([id, label]) => {
          const active = (id === 'match') === employerMatches;
          return (
            <TouchableOpacity
              key={id}
              style={[styles.chip, active && { borderColor: accent, backgroundColor: accent + '20' }]}
              onPress={() => setEmployerMatches(id === 'match')}
            >
              <Text style={[styles.chipText, active && { color: accent, fontWeight: '700' }]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {!employerMatches && (
        <AmountCalculatorButton value={employerShare} onChangeText={setEmployerShare}>
          <TextInput
            style={styles.input}
            value={employerShare}
            onChangeText={setEmployerShare}
            keyboardType="decimal-pad"
            placeholder="e.g. 1800"
            placeholderTextColor={placeholder}
          />
        </AmountCalculatorButton>
      )}

      {total > 0 && selectedAsset && (
        <Text style={styles.fxHint}>
          Balance will increase by {formatMoneyCurrency(total, baseCurrency)} → {formatMoneyCurrency(nextBalance, baseCurrency)}
        </Text>
      )}

      <Text style={styles.formLabel}>Note (optional)</Text>
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="e.g. March salary credit"
        placeholderTextColor={placeholder}
      />

      <View style={styles.formButtonsRow}>
        <TouchableOpacity
          onPress={onCancel}
          style={[styles.formBtn, styles.formBtnCancel]}
          activeOpacity={0.7}
        >
          <Text style={styles.formBtnCancelText}>Cancel</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleSubmit}
          style={[styles.formBtn, { backgroundColor: accent }]}
          activeOpacity={0.85}
        >
          <Text style={styles.formBtnPrimaryText}>Record contribution</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// ----------------------------------------------------------------------------
// EpfQuickSection — shortcut to add/update EPF balances (supports multiple UANs).
// ----------------------------------------------------------------------------
function EpfQuickSection({
  epfAssets,
  epfTotal,
  allAssets,
  assetCategories,
  findCategory,
  onAdd,
  onUpdate,
  onDelete,
  showUndoableToast,
  baseCurrency,
  fxRates,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const investmentAccent = themeColors.accent.investmentStrong;
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [contributingId, setContributingId] = useState(null);
  const epfCategory = findCategory(EPF_ASSET_CATEGORY);

  const openAdd = () => {
    setEditingId(null);
    setContributingId(null);
    setAdding(true);
  };

  const openContribution = (assetId = null) => {
    setAdding(false);
    setEditingId(null);
    setContributingId(assetId ?? epfAssets[0]?.id ?? null);
  };

  const handleContribution = (asset, patch, entry) => {
    const snapshot = {
      value: asset.value,
      valueInBase: asset.valueInBase,
      epfContributions: getEpfContributions(asset),
    };
    onUpdate(asset.id, patch);
    setContributingId(null);
    showUndoableToast({
      message: `Recorded ${formatMoneyCurrency(entry.total, baseCurrency)} for ${formatEpfPeriodLabel(entry.period)}`,
      onUndo: () => onUpdate(asset.id, snapshot),
    });
  };

  return (
    <View style={[styles.section, styles.epfSection]}>
      <View style={styles.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>Employee Provident Fund (EPF)</Text>
          <Text style={styles.sectionSubtitle}>
            One row per UAN. Add monthly contributions or update the passbook balance.
          </Text>
        </View>
        <Text style={[styles.sectionTotal, { color: investmentAccent }]}>
          {formatMoneyCurrency(epfTotal, baseCurrency)}
        </Text>
      </View>

      {epfAssets.length === 0 && !adding && (
        <Text style={styles.epfEmpty}>
          Track your EPF passbook balance here. If you changed jobs, add each UAN as its own row.
        </Text>
      )}

      {epfAssets.map((item) => {
        const isEditing = editingId === item.id;
        if (isEditing) {
          return (
            <ItemForm
              key={item.id}
              initial={item}
              amountKey="value"
              amountLabel="Current EPF balance"
              namePlaceholder="e.g. EPF — Acme Corp"
              categories={assetCategories}
              submitLabel="Save EPF"
              accent={investmentAccent}
              epfMode
              existingEpfAssets={allAssets}
              onCancel={() => setEditingId(null)}
              onSubmit={(patch) => {
                onUpdate(item.id, patch);
                setEditingId(null);
              }}
              onDelete={() => {
                setEditingId(null);
                onDelete(item);
              }}
              baseCurrency={baseCurrency}
              fxRates={fxRates}
            />
          );
        }

        const uanLabel = formatUanDisplay(item.epfUan);
        const lastContribution = lastEpfContribution(item);
        return (
          <View key={item.id} style={styles.epfItemRow}>
            <TouchableOpacity
              style={styles.epfItemMain}
              activeOpacity={0.7}
              onPress={() => {
                setContributingId(null);
                setEditingId(item.id);
              }}
            >
              <View style={[styles.itemDot, { backgroundColor: epfCategory?.color ?? investmentAccent }]} />
              <Text style={styles.itemEmoji}>{epfCategory?.emoji ?? '🏢'}</Text>
              <View style={styles.itemMiddle}>
                <Text style={styles.itemName}>{item.name}</Text>
                <Text style={styles.itemCategory}>
                  EPF{uanLabel ? ` · ${uanLabel}` : ''}
                  {lastContribution ? ` · ${formatEpfPeriodLabel(lastContribution.period)} recorded` : ''}
                </Text>
                {item.note ? (
                  <Text style={styles.itemNote} numberOfLines={1}>{item.note}</Text>
                ) : null}
              </View>
              <Text style={styles.itemAmount}>
                {formatMoneyCurrency(item.value, item.currency ?? baseCurrency)}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.epfContribBtn}
              activeOpacity={0.8}
              onPress={() => openContribution(item.id)}
              accessibilityRole="button"
              accessibilityLabel={`Record monthly contribution for ${item.name}`}
            >
              <AppIcon name="calendar" size={16} color={investmentAccent} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        );
      })}

      {contributingId ? (
        <EpfContributionForm
          initialAssetId={contributingId}
          epfAssets={epfAssets}
          accent={investmentAccent}
          onCancel={() => setContributingId(null)}
          onSubmit={handleContribution}
          baseCurrency={baseCurrency}
        />
      ) : adding ? (
        <ItemForm
          amountKey="value"
          amountLabel="Current EPF balance"
          namePlaceholder="e.g. EPF — Acme Corp"
          categories={assetCategories}
          submitLabel="Add EPF"
          accent={investmentAccent}
          epfMode
          existingEpfAssets={allAssets}
          suggestedName={suggestEpfName(epfAssets.length)}
          onCancel={() => setAdding(false)}
          onSubmit={(data) => {
            const result = onAdd(data);
            if (result) setAdding(false);
          }}
          baseCurrency={baseCurrency}
          fxRates={fxRates}
        />
      ) : (
        <View style={styles.epfActions}>
          {epfAssets.length > 0 && (
            <TouchableOpacity
              style={styles.epfSecondaryBtn}
              onPress={() => openContribution()}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Record monthly EPF contribution"
            >
              <AppIcon name="calendar" size={16} color={investmentAccent} strokeWidth={2.2} />
              <Text style={[styles.epfSecondaryBtnText, { color: investmentAccent }]}>
                Record monthly contribution
              </Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.epfPrimaryBtn}
            onPress={openAdd}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={epfAssets.length ? 'Add another EPF UAN account' : 'Add EPF account'}
          >
            <AppIcon name="plus" size={16} color={themeColors.text.onHero} strokeWidth={2.4} />
            <Text style={styles.epfPrimaryBtnText}>
              {epfAssets.length ? 'Add another UAN' : 'Add EPF account'}
            </Text>
          </TouchableOpacity>
          {epfAssets.length > 0 && (
            <Text style={styles.epfHint}>
              {epfAssets.length} UAN account{epfAssets.length === 1 ? '' : 's'} · totals roll into net worth
            </Text>
          )}
        </View>
      )}
    </View>
  );
}

// ----------------------------------------------------------------------------
// ItemSection — the reusable list-with-inline-add-and-edit block. Used for
// both Assets and Liabilities. The two lists share the same shape apart from
// the amount field name (`value` vs `outstanding`) — passing that as a prop
// keeps this component agnostic.
// ----------------------------------------------------------------------------
function ItemSection({
  title,
  subtitle,
  total,
  items,
  categories,
  findCategory,
  amountKey,
  amountLabel,
  namePlaceholder,
  onAdd,
  onUpdate,
  onDelete,
  emptyMessage,
  accent,
  baseCurrency,
  fxRates,
  grouped = false,
  addRequest = null,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [folded, setFolded] = useState(() => new Set());

  // The screen's single Add button asks this section to open its form.
  useEffect(() => {
    if (addRequest) { setEditingId(null); setAdding(true); }
  }, [addRequest?.nonce]);

  // Items by category, in the category list's order, with a subtotal each.
  const groups = useMemo(() => {
    if (!grouped) return [];
    const byId = new Map();
    for (const item of items) {
      const list = byId.get(item.categoryId) ?? [];
      list.push(item);
      byId.set(item.categoryId, list);
    }
    const ordered = [];
    for (const cat of categories) {
      if (byId.has(cat.id)) { ordered.push({ cat, list: byId.get(cat.id) }); byId.delete(cat.id); }
    }
    for (const [id, list] of byId) ordered.push({ cat: findCategory(id) ?? { id, label: 'Other', emoji: '📦' }, list });
    return ordered.map((g) => ({
      ...g,
      subtotal: g.list.reduce((sum, it) => {
        const v = Number(it[`${amountKey}InBase`] ?? it[amountKey]);
        return sum + (Number.isFinite(v) ? v : 0);
      }, 0),
    }));
  }, [grouped, items, categories, amountKey, findCategory]);

  const renderItem = (item) => {
        const cat = findCategory(item.categoryId);
        const isEditing = editingId === item.id;
        if (isEditing) {
          return (
            <ItemForm
              key={item.id}
              initial={item}
              amountKey={amountKey}
              amountLabel={amountLabel}
              namePlaceholder={namePlaceholder}
              categories={categories}
              submitLabel="Save changes"
              accent={accent}
              onCancel={() => setEditingId(null)}
              onSubmit={(patch) => {
                onUpdate(item.id, {
                  ...patch,
                  // Keep auto-sync links even if the form can't edit them.
                  ...(item.linkedAccountId
                    ? {
                        linkedAccountId: item.linkedAccountId,
                        categoryId: 'cash',
                        [amountKey]: item[amountKey],
                      }
                    : {}),
                  ...(item.linkedPortfolioSync
                    ? {
                        linkedPortfolioSync: true,
                        categoryId: 'investments',
                        [amountKey]: item[amountKey],
                        [`${amountKey}InBase`]: item[`${amountKey}InBase`],
                        valuationMethod: 'portfolio_sync',
                        portfolioSymbol: item.portfolioSymbol,
                        portfolioInstrumentKind: item.portfolioInstrumentKind,
                        portfolioInvestedValue: item.portfolioInvestedValue ?? null,
                        investmentSubCategoryId: item.investmentSubCategoryId ?? null,
                        instrumentSymbol: item.instrumentSymbol ?? null,
                      }
                    : {}),
                });
                setEditingId(null);
              }}
              onDelete={() => {
                if (item.linkedAccountId) {
                  Alert.alert(
                    'Synced from account',
                    'This asset is linked to a bank/cash account. Delete or edit the account instead.',
                  );
                  return;
                }
                if (item.linkedPortfolioSync) {
                  Alert.alert(
                    'Remove from balance sheet?',
                    `Remove "${item.name}" from Net Worth and Portfolio? Your investment logs stay unchanged. Use Undo to bring it back.`,
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Remove',
                        style: 'destructive',
                        onPress: () => {
                          setEditingId(null);
                          onDelete(item);
                        },
                      },
                    ],
                  );
                  return;
                }
                if (item.chitOpen) {
                  Alert.alert(
                    'Open gold chit',
                    'This asset tracks an open gold chit from Invest. Log pay-ins there, or use Close chit when you receive physical gold.',
                  );
                  return;
                }
                setEditingId(null);
                onDelete(item);
              }}
              lockedFromAccount={Boolean(item.linkedAccountId)}
              lockedFromPortfolio={Boolean(item.linkedPortfolioSync)}
              lockedFromChit={Boolean(item.chitOpen)}
              baseCurrency={baseCurrency}
              fxRates={fxRates}
            />
          );
        }
        const rowCurrency = item.currency ?? baseCurrency;
        const isForeign = rowCurrency !== baseCurrency;
        return (
          <TouchableOpacity
            key={item.id}
            style={styles.itemRow}
            activeOpacity={0.7}
            onPress={() => setEditingId(item.id)}
          >
            <View style={[styles.itemDot, { backgroundColor: cat?.color ?? themeColors.text.muted }]} />
            <Text style={styles.itemEmoji}>{cat?.emoji ?? '📦'}</Text>
            <View style={styles.itemMiddle}>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemCategory}>
                {item.linkedAccountId
                  ? `${cat?.label ?? 'Other'} · from account`
                  : item.linkedPortfolioSync
                    ? `${portfolioKindLabel(item.portfolioInstrumentKind)} · from portfolio`
                    : item.chitOpen
                      ? `${cat?.label ?? 'Gold'} · open chit`
                      : (cat?.label ?? 'Other')}
              </Text>
              {(() => {
                const fresh = valueFreshness(item);
                return fresh ? (
                  <Text style={[styles.itemFresh, fresh.stale && styles.itemFreshStale]}>{fresh.text}</Text>
                ) : null;
              })()}
              {(item.linkedAccountId || item.linkedPortfolioSync || item.chitOpen) ? (
                <StatusBadge status="synced" />
              ) : null}
              {item.linkedPortfolioSync && item.portfolioInvestedValue > 0 ? (
                <Text style={styles.itemNote}>
                  Invested {formatMoneyCurrency(item.portfolioInvestedValue, baseCurrency)}
                  {item.portfolioInvestedValue !== item.value
                    ? ` · Market ${formatMoneyCurrency(item.value, rowCurrency)}`
                    : ''}
                </Text>
              ) : null}
              {item.valuationMethod === 'metal_spot' ? (
                <Text style={styles.itemNote}>
                  Movable · {item.metal === 'silver' ? 'Silver' : 'Gold'} {item.purity} · {item.weightGrams} g
                </Text>
              ) : item.categoryId === 'realestate' ? (
                <Text style={styles.itemNote}>Immovable asset</Text>
              ) : null}
              {item.note ? (
                <Text style={styles.itemNote} numberOfLines={1}>{item.note}</Text>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.itemAmount}>
                {formatMoneyCurrency(item[amountKey], rowCurrency)}
              </Text>
              {isForeign && (
                <Text style={styles.itemAmountSub}>
                  ≈ {formatMoneyCurrency(
                    item[`${amountKey}InBase`] ?? item[amountKey],
                    baseCurrency,
                  )}
                </Text>
              )}
              {isForeign && !(Number(fxRates?.[rowCurrency]?.rate) > 0) ? (
                <StatusBadge status="missing_fx_rate" />
              ) : null}
            </View>
          </TouchableOpacity>
        );
  };

  const addForm = (
    <ItemForm
      amountKey={amountKey}
      amountLabel={amountLabel}
      namePlaceholder={namePlaceholder}
      categories={categories}
      submitLabel={`Add ${title.toLowerCase().replace(/s$/, '')}`}
      accent={accent}
      onCancel={() => setAdding(false)}
      onSubmit={(data) => {
        const result = onAdd(data);
        if (result) setAdding(false);
      }}
      baseCurrency={baseCurrency}
      fxRates={fxRates}
    />
  );

  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
        </View>
        <Text style={[styles.sectionTotal, { color: accent }]}>
          {formatMoneyCurrency(total, baseCurrency)}
        </Text>
        {!adding && !grouped ? (
          <TouchableOpacity
            onPress={() => { setEditingId(null); setAdding(true); }}
            hitSlop={6}
            style={[
              styles.sectionAddBtn,
              { borderColor: themeColors.accent.income },
            ]}
            accessibilityRole="button"
            accessibilityLabel={`Add ${title.toLowerCase().replace(/s$/, '')}`}
          >
            <AppIcon
              name="plus"
              size={16}
              color={themeColors.accent.income}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
        ) : null}
      </View>

      {items.length === 0 && !adding && (
        <Text style={styles.emptyMessage}>{emptyMessage}</Text>
      )}

      {grouped
        ? groups.map((g) => {
          const isFolded = folded.has(g.cat.id);
          return (
            <View key={g.cat.id} style={styles.groupBlock}>
              <TouchableOpacity
                style={styles.groupHead}
                onPress={() => setFolded((prev) => {
                  const next = new Set(prev);
                  if (next.has(g.cat.id)) next.delete(g.cat.id); else next.add(g.cat.id);
                  return next;
                })}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityState={{ expanded: !isFolded }}
                accessibilityLabel={`${g.cat.label}, ${g.list.length} item${g.list.length === 1 ? '' : 's'}`}
              >
                <Text style={styles.groupHeadTitle} numberOfLines={1}>{g.cat.emoji} {g.cat.label}</Text>
                <Text style={styles.groupHeadCount}>{g.list.length}</Text>
                <Text style={styles.groupHeadTotal}>{formatMoneyDisplay(g.subtotal, baseCurrency)}</Text>
                <AppIcon name={isFolded ? 'chevron-right' : 'chevron-down'} size={15} color={themeColors.text.muted} strokeWidth={2.2} />
              </TouchableOpacity>
              {isFolded ? null : g.list.map(renderItem)}
            </View>
          );
        })
        : items.map(renderItem)}

      {adding ? (
        grouped ? (
          <Modal visible transparent animationType="slide" onRequestClose={() => setAdding(false)}>
            <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
              <Pressable style={styles.sheetBackdrop} onPress={() => setAdding(false)} accessibilityRole="button" accessibilityLabel="Close" />
              <View style={styles.sheet}>
                <ScrollView keyboardShouldPersistTaps="handled">{addForm}</ScrollView>
              </View>
            </KeyboardAvoidingView>
          </Modal>
        ) : addForm
      ) : null}
    </View>
  );
}

// ----------------------------------------------------------------------------
// ItemForm — inline form used for both Add and Edit. Local state; parent
// only sees the submitted object.
// ----------------------------------------------------------------------------
function ItemForm({
  initial,
  amountKey,
  amountLabel,
  namePlaceholder,
  categories,
  submitLabel,
  accent,
  onCancel,
  onSubmit,
  onDelete,
  lockedFromAccount = false,
  lockedFromPortfolio = false,
  lockedFromChit = false,
  epfMode = false,
  existingEpfAssets = [],
  suggestedName = '',
  baseCurrency,
  fxRates,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const placeholder = themeColors.text.muted;
  const [name, setName] = useState(initial?.name ?? suggestedName ?? '');
  const [amount, setAmount] = useState(
    initial?.[amountKey] != null ? String(initial[amountKey]) : '',
  );
  const [categoryId, setCategoryId] = useState(
    epfMode ? EPF_ASSET_CATEGORY : (initial?.categoryId ?? categories[0]?.id ?? null),
  );
  const [note, setNote] = useState(initial?.note ?? '');
  const [epfUan, setEpfUan] = useState(initial?.epfUan ?? '');
  const [metal, setMetal] = useState(initial?.metal ?? 'gold');
  const [purity, setPurity] = useState(initial?.purity ?? '24k');
  const [weightGrams, setWeightGrams] = useState(
    initial?.weightGrams != null ? String(initial.weightGrams) : '',
  );
  const [metalRates, setMetalRates] = useState(null);
  const [metalRateLoading, setMetalRateLoading] = useState(false);
  const [goldValuationMode, setGoldValuationMode] = useState(
    initial ? (initial.valuationMethod === 'metal_spot' ? 'physical' : 'manual') : 'physical',
  );
  const [realEstateValuationMode, setRealEstateValuationMode] = useState(
    initial?.valuationMethod === 'real_estate_growth' ? 'estimated' : 'manual',
  );
  const [purchasePrice, setPurchasePrice] = useState(
    initial?.purchasePrice != null ? String(initial.purchasePrice) : '',
  );
  const [purchaseDate, setPurchaseDate] = useState(
    initial?.purchaseDate ? new Date(initial.purchaseDate) : new Date(),
  );
  const [annualGrowthPct, setAnnualGrowthPct] = useState(
    initial?.annualGrowthPct != null ? String(initial.annualGrowthPct) : '6',
  );
  const [showPurchaseDatePicker, setShowPurchaseDatePicker] = useState(false);
  const isGoldAsset = amountKey === 'value' && categoryId === 'gold';
  const isPhysicalMetal = isGoldAsset && goldValuationMode === 'physical';
  const isRealEstateAsset = amountKey === 'value' && categoryId === 'realestate';
  const isEstimatedRealEstate = isRealEstateAsset && realEstateValuationMode === 'estimated';
  const lockedAutoValue = lockedFromAccount || lockedFromPortfolio || lockedFromChit;

  useEffect(() => {
    if (!isPhysicalMetal) return undefined;
    let cancelled = false;
    setMetalRateLoading(true);
    fetchIndicativeMetalRates()
      .then((rates) => { if (!cancelled) setMetalRates(rates); })
      .catch(() => { if (!cancelled) setMetalRates(null); })
      .finally(() => { if (!cancelled) setMetalRateLoading(false); });
    return () => { cancelled = true; };
  }, [isPhysicalMetal]);

  useEffect(() => {
    if (!isPhysicalMetal || !metalRates) return;
    const next = valuePhysicalMetal({ metal, purity, weightGrams, rates: metalRates });
    if (next != null) setAmount(next.toFixed(2));
  }, [isPhysicalMetal, metal, purity, weightGrams, metalRates]);

  useEffect(() => {
    if (!isEstimatedRealEstate) return;
    const price = Number(purchasePrice);
    const growth = Number(annualGrowthPct);
    const boughtAt = new Date(purchaseDate);
    if (!(price >= 0) || !isFinite(growth) || !isFinite(boughtAt.getTime())) return;
    const years = Math.max(0, (Date.now() - boughtAt.getTime()) / (365.2425 * 86400000));
    setAmount((price * ((1 + growth / 100) ** years)).toFixed(2));
  }, [annualGrowthPct, isEstimatedRealEstate, purchaseDate, purchasePrice]);

  // F9 (multi-currency). Balance-sheet rows carry an optional currency +
  // fxRate + <amountKey>InBase snapshot. Defaults to base for legacy rows.
  const [currency, setCurrency] = useState(initial?.currency ?? baseCurrency);
  const [fxRate, setFxRate] = useState(() => {
    if (initial?.fxRate != null) return String(initial.fxRate);
    const startCurrency = initial?.currency ?? baseCurrency;
    return String(lookupRateOrOne(fxRates, startCurrency, baseCurrency));
  });

  const handleCurrencyPick = (code) => {
    setCurrency(code);
    if (code === baseCurrency) {
      setFxRate('1');
    } else {
      setFxRate(String(lookupRateOrOne(fxRates, code, baseCurrency)));
    }
  };

  const handleSubmit = () => {
    const parsed = Number(amount);
    if (!name.trim()) {
      Alert.alert('Missing name', epfMode
        ? 'Give this EPF account a label (e.g. employer name).'
        : 'Please give this a name.');
      return;
    }
    if (epfMode) {
      const normalizedUan = normalizeUan(epfUan);
      if (normalizedUan && !isValidUan(normalizedUan)) {
        Alert.alert('Invalid UAN', 'UAN should be 12 digits. You can leave it blank if unsure.');
        return;
      }
      const duplicate = findDuplicateUan(existingEpfAssets, normalizedUan, initial?.id);
      if (duplicate) {
        Alert.alert(
          'UAN already added',
          `"${duplicate.name}" already uses this UAN. Edit that row or use a different UAN.`,
        );
        return;
      }
    }
    if (!isFinite(parsed) || parsed < 0) {
      Alert.alert('Invalid amount', 'Please enter a valid positive number.');
      return;
    }
    if (isEstimatedRealEstate && (!(Number(purchasePrice) > 0) || !isFinite(Number(annualGrowthPct)) || Number(annualGrowthPct) <= -100)) {
      Alert.alert('Invalid property estimate', 'Enter a positive purchase price and a growth rate greater than -100%.');
      return;
    }
    if (isPhysicalMetal && !(Number(weightGrams) > 0)) {
      Alert.alert('Invalid weight', 'Enter the physical metal weight in grams.');
      return;
    }

    const cur  = String(currency ?? baseCurrency).toUpperCase();
    const rate = cur === baseCurrency ? 1 : parseFloat(fxRate);
    if (cur !== baseCurrency && (!isFinite(rate) || rate <= 0)) {
      Alert.alert(
        'Missing FX rate',
        `Set an FX rate for ${cur} → ${baseCurrency} (either here or in Settings → Accounts & data).`,
      );
      return;
    }

    onSubmit({
      name: name.trim(),
      [amountKey]: parsed,
      categoryId: epfMode ? EPF_ASSET_CATEGORY : categoryId,
      note: note.trim(),
      ...(epfMode ? {
        investmentSubCategoryId: EPF_INVESTMENT_SUB_CATEGORY,
        epfUan: normalizeUan(epfUan),
      } : {}),
      ...(isPhysicalMetal ? {
        assetNature: 'movable',
        valuationMethod: 'metal_spot',
        metal,
        purity,
        weightGrams: Number(weightGrams),
        referenceRatePerGram: metalRates?.[metal] ?? null,
        valuedAt: metalRates?.updatedAt ?? null,
        valuationSource: metalRates?.source ?? null,
      } : isGoldAsset ? {
        assetNature: 'movable', valuationMethod: 'manual', metal: null,
        purity: null, weightGrams: null, referenceRatePerGram: null,
        valuedAt: null, valuationSource: null,
      } : isRealEstateAsset ? {
        assetNature: 'immovable',
        valuationMethod: isEstimatedRealEstate ? 'real_estate_growth' : 'manual',
        purchasePrice: Number(purchasePrice) >= 0 ? Number(purchasePrice) : null,
        purchaseDate: isFinite(new Date(purchaseDate).getTime()) ? new Date(purchaseDate).toISOString() : null,
        annualGrowthPct: isEstimatedRealEstate ? Number(annualGrowthPct) : null,
        valuedAt: new Date().toISOString(),
        valuationSource: isEstimatedRealEstate ? 'User growth assumption' : 'Manual estimate',
      } : {}),
      currency:                   cur,
      fxRate:                     rate,
      [`${amountKey}InBase`]:     parsed * rate,
    });
  };

  return (
    <View style={styles.form}>
      {epfMode && (
        <Text style={styles.epfFormIntro}>
          Enter the total from your EPFO passbook (employee + employer share). Add a separate row for each UAN.
        </Text>
      )}
      <Text style={styles.formLabel}>Name</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder={namePlaceholder}
        placeholderTextColor={placeholder}
        autoFocus={!initial}
      />

      {epfMode && (
        <>
          <Text style={styles.formLabel}>UAN (optional)</Text>
          <TextInput
            style={styles.input}
            value={epfUan}
            onChangeText={setEpfUan}
            placeholder="12-digit Universal Account Number"
            placeholderTextColor={placeholder}
            keyboardType="number-pad"
            maxLength={14}
          />
        </>
      )}

      {!epfMode && (
        <>
      <Text style={styles.formLabel}>Category</Text>
      {lockedFromAccount ? (
        <Text style={styles.itemNote}>
          Synced from your account ledger. Balance updates automatically.
        </Text>
      ) : lockedFromPortfolio ? (
        <Text style={styles.itemNote}>
          Synced from Portfolio — one asset per stock, ETF, or mutual fund. Value updates from live prices. Use Delete to hide it from Net Worth without changing Portfolio.
        </Text>
      ) : lockedFromChit ? (
        <Text style={styles.itemNote}>
          Synced from an open gold chit in Invest. Grams and value update as you log pay-ins, or use Close chit when you receive physical gold.
        </Text>
      ) : (
        <View style={styles.chipRow}>
          {categories.map((c) => {
            const active = categoryId === c.id;
            return (
              <TouchableOpacity
                key={c.id}
                style={[
                  styles.chip,
                  active && { borderColor: c.color, backgroundColor: c.color + '20' },
                ]}
                onPress={() => {
                  setCategoryId(c.id);
                  if (!initial && c.id === 'realestate') setRealEstateValuationMode('estimated');
                }}
              >
                <Text style={[styles.chipText, active && { color: c.color, fontWeight: '700' }]}>
                  {c.emoji}  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
        </>
      )}

      {isRealEstateAsset && (
        <View style={styles.metalPanel}>
          <Text style={styles.formLabel}>Current-value method</Text>
          <View style={styles.chipRow}>
            {[['estimated', 'Estimate from growth'], ['manual', 'Manual value']].map(([id, label]) => (
              <TouchableOpacity
                key={id}
                style={[styles.chip, realEstateValuationMode === id && { borderColor: accent, backgroundColor: accent + '20' }]}
                onPress={() => setRealEstateValuationMode(id)}
              >
                <Text style={styles.chipText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text style={styles.formLabel}>Purchase price</Text>
          <AmountCalculatorButton value={purchasePrice} onChangeText={setPurchasePrice}>
            <TextInput
              style={styles.input}
              value={purchasePrice}
              onChangeText={setPurchasePrice}
              keyboardType="decimal-pad"
              placeholder="e.g. 5800000"
              placeholderTextColor={placeholder}
            />
          </AmountCalculatorButton>

          <Text style={styles.formLabel}>Purchase date</Text>
          <TouchableOpacity style={styles.input} onPress={() => setShowPurchaseDatePicker(true)}>
            <Text style={{ color: themeColors.text.primary }}>{purchaseDate.toLocaleDateString()}</Text>
          </TouchableOpacity>
          {showPurchaseDatePicker && (
            <DateTimePicker
              value={purchaseDate}
              mode="date"
              maximumDate={new Date()}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={(event, selected) => {
                if (Platform.OS !== 'ios') setShowPurchaseDatePicker(false);
                if (event?.type !== 'dismissed' && selected) setPurchaseDate(selected);
              }}
            />
          )}

          {isEstimatedRealEstate && (
            <>
              <Text style={styles.formLabel}>Assumed annual growth (%)</Text>
              <TextInput
                style={styles.input}
                value={annualGrowthPct}
                onChangeText={setAnnualGrowthPct}
                keyboardType="decimal-pad"
                placeholder="6"
                placeholderTextColor={placeholder}
              />
              <Text style={styles.itemNote}>Estimate only—not a live property appraisal. You can switch to Manual value anytime.</Text>
            </>
          )}
        </View>
      )}

      {isGoldAsset && (
        <View style={styles.metalPanel}>
          <Text style={styles.formLabel}>Valuation</Text>
          <View style={styles.chipRow}>
            {[['physical', 'Live metal value'], ['manual', 'Manual value']].map(([id, label]) => (
              <TouchableOpacity key={id} style={[styles.chip, goldValuationMode === id && { borderColor: accent, backgroundColor: accent + '20' }]}
                onPress={() => setGoldValuationMode(id)}>
                <Text style={styles.chipText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {isPhysicalMetal && <>
          <Text style={styles.formLabel}>Physical metal</Text>
          <View style={styles.chipRow}>
            {[['gold', 'Gold'], ['silver', 'Silver']].map(([id, label]) => (
              <TouchableOpacity key={id} style={[styles.chip, metal === id && { borderColor: accent, backgroundColor: accent + '20' }]}
                onPress={() => { setMetal(id); setPurity(id === 'gold' ? '24k' : '999'); }}>
                <Text style={styles.chipText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.formLabel}>Purity</Text>
          <View style={styles.chipRow}>
            {METAL_PURITY[metal].map((item) => (
              <TouchableOpacity key={item.id} style={[styles.chip, purity === item.id && { borderColor: accent, backgroundColor: accent + '20' }]}
                onPress={() => setPurity(item.id)}>
                <Text style={styles.chipText}>{item.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.formLabel}>Weight (grams)</Text>
          <TextInput style={styles.input} value={weightGrams} onChangeText={setWeightGrams} keyboardType={'decimal-pad'} placeholder={'e.g. 25.5'} placeholderTextColor={placeholder} />
          <Text style={styles.metalHint}>
            {formatMetalRateHint({ metal, purity, rates: metalRates, loading: metalRateLoading })}
          </Text>
          </>}
        </View>
      )}

      <Text style={styles.formLabel}>{isPhysicalMetal || isEstimatedRealEstate ? `${amountLabel} (auto-calculated)` : amountLabel}</Text>
      {!lockedAutoValue && !isPhysicalMetal && !isEstimatedRealEstate && (
        <AmountCalculatorButton value={amount} onChangeText={setAmount}>
          <TextInput
            style={[styles.input, (lockedAutoValue || isPhysicalMetal) && { opacity: 0.6 }]}
            value={amount}
            onChangeText={setAmount}
            editable={!lockedAutoValue && !isPhysicalMetal}
            keyboardType="decimal-pad"
            placeholder="0"
            placeholderTextColor={placeholder}
          />
        </AmountCalculatorButton>
      )}
      {(lockedAutoValue || isPhysicalMetal || isEstimatedRealEstate) && (
        <TextInput
          style={[styles.input, { opacity: 0.6 }]}
          value={amount}
          editable={false}
          keyboardType="decimal-pad"
          placeholder="0"
          placeholderTextColor={placeholder}
        />
      )}
      {(CURRENCIES.some((c) => c.code !== baseCurrency && !!fxRates?.[c.code])
        || currency !== baseCurrency
      ) && (
        <>
          <Text style={styles.formLabel}>Currency</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingVertical: 4, paddingRight: 8 }}
          >
            {CURRENCIES.map((c) => {
              const selected = currency === c.code;
              return (
                <TouchableOpacity
                  key={c.code}
                  onPress={() => handleCurrencyPick(c.code)}
                  style={[
                    styles.currencyChip,
                    selected && { borderColor: accent, backgroundColor: accent + '15' },
                  ]}
                  activeOpacity={0.7}
                >
                  <Text style={[styles.currencyChipCode, selected && { color: accent }]}>
                    {c.code}
                  </Text>
                  <Text style={styles.currencyChipSymbol}>{c.symbol}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          {currency !== baseCurrency && (
            <>
              <Text style={styles.formLabel}>
                FX rate (1 {currency} → {baseCurrency})
              </Text>
              <TextInput
                style={styles.input}
                value={fxRate}
                onChangeText={setFxRate}
                keyboardType="decimal-pad"
                placeholder="e.g. 88.40"
                placeholderTextColor={placeholder}
              />
              {(() => {
                const amt = parseFloat(amount);
                const rate = parseFloat(fxRate);
                if (!isFinite(amt) || amt <= 0 || !isFinite(rate) || rate <= 0) return null;
                return (
                  <Text style={styles.fxHint}>
                    ≈ {currencyMeta(baseCurrency).symbol}{' '}
                    {(amt * rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    {' '}in {baseCurrency}
                  </Text>
                );
              })()}
            </>
          )}
        </>
      )}

      <Text style={styles.formLabel}>Note (optional)</Text>
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="Anything you want to remember"
        placeholderTextColor={placeholder}
      />

      <View style={styles.formButtonsRow}>
        <TouchableOpacity
          onPress={onCancel}
          style={[styles.formBtn, styles.formBtnCancel]}
          activeOpacity={0.7}
        >
          <Text style={styles.formBtnCancelText}>Cancel</Text>
        </TouchableOpacity>

        {onDelete && (
          <TouchableOpacity
            onPress={onDelete}
            style={[styles.formBtn, styles.formBtnDelete]}
            activeOpacity={0.7}
          >
            <Text style={styles.formBtnDeleteText}>Delete</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity
          onPress={handleSubmit}
          style={[styles.formBtn, { backgroundColor: accent }]}
          activeOpacity={0.7}
        >
          <Text style={styles.formBtnPrimaryText}>{submitLabel}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 60 },
  containerV2: { paddingBottom: 110 },
  heroChange: { fontSize: 13, fontWeight: '700', marginTop: 4 },

  // Allocation
  allocCard: {
    backgroundColor: c.bg.surface, borderRadius: 16, padding: 16, marginBottom: 16,
    borderWidth: 1, borderColor: c.border.subtle, gap: 8,
  },
  allocTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  allocBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  allocRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  allocDot: { width: 10, height: 10, borderRadius: 5 },
  allocLabel: { flex: 1, fontSize: 13, color: c.text.primary },
  allocPct: { width: 40, textAlign: 'right', fontSize: 12, color: c.text.secondary, fontWeight: '700' },
  allocValue: { minWidth: 84, textAlign: 'right', fontSize: 13, fontWeight: '700', color: c.text.primary },
  allocFoot: { fontSize: 11, color: c.text.muted, marginTop: 2 },

  // EPF folded row
  epfRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 16,
    backgroundColor: c.bg.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border.subtle, marginBottom: 16,
  },
  epfRowTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text.primary },
  epfRowMeta: { fontSize: 14, fontWeight: '700', color: c.text.secondary },

  // Stale values
  itemFresh: { fontSize: 11, color: c.text.muted, marginTop: 2 },
  itemFreshStale: { color: c.accent.gold, fontWeight: '700' },
  staleNote: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 16, borderRadius: 12,
    backgroundColor: c.state.warningSurface ?? c.bg.surfaceAlt, borderWidth: 1, borderColor: c.border.subtle,
  },
  staleNoteText: { flex: 1, fontSize: 12, lineHeight: 17, color: c.state.warningSurfaceText ?? c.text.secondary },

  // What moved it
  moveTitle: { fontSize: 18, fontWeight: '800', color: c.text.primary },
  moveTotal: { fontSize: 15, fontWeight: '800', marginTop: 4, marginBottom: 8 },
  moveHead: { fontSize: 12, fontWeight: '800', color: c.text.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 6 },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  moveCopy: { flex: 1, minWidth: 0 },
  moveLabel: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  moveHint: { fontSize: 11, color: c.text.muted, marginTop: 1 },
  moveValue: { fontSize: 14, fontWeight: '800' },
  moveFoot: { fontSize: 11, lineHeight: 16, color: c.text.muted, marginTop: 16 },
  moveClose: { marginTop: 10, minHeight: 46, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border.strong },
  moveCloseText: { fontSize: 14, fontWeight: '700', color: c.text.primary },

  // Grouped lists
  groupBlock: { marginBottom: 6 },
  groupHead: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingVertical: 6,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle, marginBottom: 6,
  },
  groupHeadTitle: { flex: 1, fontSize: 13, fontWeight: '800', color: c.text.secondary },
  groupHeadCount: { fontSize: 12, fontWeight: '700', color: c.text.muted },
  groupHeadTotal: { fontSize: 13, fontWeight: '800', color: c.text.primary },

  // Add sheet
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    maxHeight: '88%', backgroundColor: c.bg.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 12, paddingBottom: Platform.OS === 'ios' ? 30 : 16,
  },

  // Investment tools + add button
  toolsTitle: { fontSize: 12, fontWeight: '700', color: c.text.secondary, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, paddingHorizontal: 4 },
  toolsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toolChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  toolChipText: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  fab: {
    position: 'absolute', right: 20, bottom: 24, width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 }, elevation: 6,
  },

  // Hero
  heroCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 18,
    marginBottom: 16,
  },
  heroLabel: { color: c.text.secondary, fontSize: 11, letterSpacing: 0.8, fontWeight: '600' },
  heroValue: { ...moneyText.hero, color: c.text.primary, marginTop: 4 },
  heroBreakdownRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 14,
    gap: 8,
  },
  heroPill: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  heroPillLabel: { color: c.text.secondary, fontSize: 11, fontWeight: '600' },
  heroPillValue: { ...moneyText.row, marginTop: 2 },
  classificationCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 14,
    marginBottom: 16,
  },
  classificationItem: { flex: 1, minWidth: 0 },
  classificationDivider: { width: 1, backgroundColor: c.border.subtle, marginHorizontal: 12 },
  classificationLabel: { fontSize: 11, fontWeight: '700', color: c.text.secondary, textTransform: 'uppercase' },
  classificationValue: { fontSize: 16, fontWeight: '800', color: c.text.primary, marginTop: 5 },
  classificationHint: { fontSize: 10, lineHeight: 14, color: c.text.muted, marginTop: 4 },

  // Section
  section: {
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1, borderColor: c.border.subtle,
  },

  // NW history chart card — same visual language as `section` so it sits
  // between the hero and the Assets card without a jarring style break.
  chartCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  chartHeader: { marginBottom: 12 },
  chartTitle:  { fontSize: 15, fontWeight: '700', color: c.text.primary },
  chartSub:    { fontSize: 11, color: c.text.secondary, marginTop: 2 },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  sectionTitle:    { fontSize: 16, fontWeight: '700', color: c.text.primary },
  groupTitle:      { fontSize: 12, fontWeight: '600', color: c.text.secondary, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, paddingHorizontal: 4 },
  groupGap:        { height: 16 },
  sectionSubtitle: { fontSize: 12, color: c.text.secondary, marginTop: 2 },
  sectionTotal:    { fontSize: 16, fontWeight: '800' },
  sectionAddBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },

  emptyMessage: {
    fontSize: 13, color: c.text.secondary,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 16,
    paddingHorizontal: 8,
  },

  // Item row (view mode)
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 8,
  },
  itemDot:   { width: 8, height: 8, borderRadius: 4, marginRight: 10, marginTop: 5, flexShrink: 0 },
  itemEmoji: { fontSize: 20, marginRight: 10, marginTop: 1 },
  itemMiddle: { flex: 1 },
  itemName:     { fontSize: 14, fontWeight: '700', color: c.text.primary },
  itemCategory: { fontSize: 11, color: c.text.secondary, marginTop: 1 },
  itemNote:     { fontSize: 11, color: c.text.muted, marginTop: 2 },
  itemAmount:   { fontSize: 15, fontWeight: '700', color: c.text.primary, marginLeft: 12 },
  itemAmountSub:{ fontSize: 11, color: c.text.secondary, fontStyle: 'italic', marginTop: 2 },

  // Form (add/edit)
  form: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1, borderColor: c.border.subtle,
    gap: 6,
  },
  formLabel: { fontSize: 11, fontWeight: '700', color: c.text.secondary, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 4 },
  input: {
    backgroundColor: c.bg.surface,
    borderRadius: 10,
    paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 15, color: c.text.primary,
    borderWidth: 1, borderColor: c.border.subtle,
  },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  chip: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1.5, borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    borderRadius: 999,
    paddingHorizontal: 10, paddingVertical: 6,
    marginRight: 6, marginBottom: 6,
  },
  chipText: { fontSize: 12, fontWeight: '600', color: c.text.secondary },
  metalPanel: {
    marginTop: 6, padding: 10, borderRadius: 10,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  metalHint: { marginTop: 7, fontSize: 11, lineHeight: 16, color: c.text.secondary },

  formButtonsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  formBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  formBtnCancel:      { backgroundColor: c.bg.surfaceAlt },
  formBtnCancelText:  { color: c.text.secondary, fontWeight: '600' },
  formBtnDelete:      { backgroundColor: c.state.errorSurface },
  formBtnDeleteText:  { color: c.state.errorText, fontWeight: '700' },
  formBtnPrimaryText: { color: c.text.onHero, fontWeight: '700' },

  currencyChip: {
    minWidth: 64,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surfaceAlt,
    alignItems: 'center',
  },
  currencyChipCode: {
    fontSize: 12,
    fontWeight: '700',
    color: c.text.primary,
    letterSpacing: 0.4,
  },
  currencyChipSymbol: {
    fontSize: 12,
    color: c.text.secondary,
    marginTop: 2,
  },
  fxHint: {
    marginTop: 6,
    fontSize: 12,
    color: c.text.secondary,
    fontStyle: 'italic',
  },

  syncNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: c.state.infoBg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.accent.primary + '33',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 14,
  },
  syncNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
    color: c.state.infoFg,
  },

  footer: {
    textAlign: 'center',
    fontSize: 11,
    color: c.text.muted,
    fontStyle: 'italic',
    marginTop: 8,
  },

  epfSection: {
    borderColor: c.accent.investmentStrong + '33',
  },
  epfEmpty: {
    fontSize: 13,
    color: c.text.secondary,
    fontStyle: 'italic',
    textAlign: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    lineHeight: 18,
  },
  epfActions: {
    gap: 8,
    marginTop: 4,
  },
  epfItemRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    marginBottom: 8,
  },
  epfItemMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  epfContribBtn: {
    width: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: c.accent.investmentStrong + '44',
  },
  epfSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: c.bg.surface,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: c.accent.investmentStrong + '55',
  },
  epfSecondaryBtnText: {
    fontWeight: '800',
    fontSize: 14,
  },
  epfPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: c.accent.investmentStrong,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  epfPrimaryBtnText: {
    color: c.text.onHero,
    fontWeight: '800',
    fontSize: 14,
  },
  epfHint: {
    fontSize: 11,
    color: c.text.muted,
    textAlign: 'center',
  },
  epfFormIntro: {
    fontSize: 12,
    lineHeight: 17,
    color: c.text.secondary,
    marginBottom: 4,
  },
});
