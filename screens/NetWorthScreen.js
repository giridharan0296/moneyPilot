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

import Svg, { Circle, Path } from 'react-native-svg';
import { netWorthSparkline } from '../lib/homeSummary';
import { useEffect, useMemo, useState } from 'react';
import DateTimePicker from '../components/DatePicker';
import {
  ScrollView,
  StyleSheet,
  View,
  Text,
  TextInput,
  TouchableOpacity,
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
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import { fetchIndicativeMetalRates, formatMetalRateHint, METAL_PURITY, valuePhysicalMetal } from '../lib/metalRates';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import NetWorthChart from '../components/NetWorthChart';
import { applyRealEstateHistory } from '../lib/netWorthHistory';
import ScreenHelpIntro from '../components/ScreenHelpIntro';
import { StatusBadge } from '../components/UiPrimitives';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { HELP_NET_WORTH } from '../lib/helpContent';
import {
  CURRENCIES,
  currencyMeta,
  formatMoney as formatMoneyCurrency,
  formatMoneyDisplay,
  lookupRateOrOne,
} from '../lib/currency';
import { moneyText, radii } from '../lib/theme';
import { useNavigation } from '@react-navigation/native';
import { useTransfers } from '../contexts/TransfersContext';
import { computeAccountBalances } from '../lib/accountBalances';
import { withAlpha } from '../lib/colorAlpha';
import { normalizeCreditLimit, summarizeUtilization } from '../lib/creditUtilization';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useLoans } from '../contexts/LoansContext';
import { pledgedAssetIds, pledgedGoldValue } from '../lib/goldPledge';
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
import { showDialog } from '../lib/dialog';
import { useSheetPadding } from '../hooks/useSheetPadding';

// How much of the assets is in each category: one stacked bar plus a legend.
// "Details" unfolds the rupee values and the movable / immovable split.
function AllocationCard({ rows, total, movable, immovable, baseCurrency }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [open, setOpen] = useState(false);
  if (!rows.length || !(total > 0)) return null;
  const shown = rows.slice(0, 6);
  const restValue = rows.slice(6).reduce((sum, r) => sum + r.value, 0);
  return (
    <View style={styles.allocCard}>
      <View style={styles.allocHead}>
        <Text style={styles.allocTitle}>Where your assets are</Text>
        <TouchableOpacity onPress={() => setOpen((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <Text style={styles.addLink}>{open ? 'Hide' : 'Details'}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.allocBar} accessibilityRole="image" accessibilityLabel="Asset allocation">
        {rows.map((r) => (
          <View key={r.id} style={{ flex: r.value, backgroundColor: r.color ?? themeColors.text.muted }} />
        ))}
      </View>
      <View style={styles.allocLegend}>
        {rows.map((r) => (
          <View key={r.id} style={styles.allocLegendItem}>
            <View style={[styles.allocLegendDot, { backgroundColor: r.color ?? themeColors.text.muted }]} />
            <Text style={styles.allocLegendText}>{r.label} {Math.round((r.value / total) * 100)}%</Text>
          </View>
        ))}
      </View>
      {open ? (
        <>
          {shown.map((r) => (
            <View key={r.id} style={styles.allocRow}>
              <View style={[styles.allocDot, { backgroundColor: r.color ?? themeColors.text.muted }]} />
              <Text style={styles.allocLabel} numberOfLines={1}>{r.label}</Text>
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
        </>
      ) : null}
    </View>
  );
}

// Bottom sheet explaining the change shown under the net worth number.
function MovementSheet({ movement, baseCurrency, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(16);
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
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.sheetHandle} />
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
                <Text style={[styles.moveLabel, styles.moveCopy]} numberOfLines={1}>{m.label}</Text>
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

// Details the Wealth page keeps one tap away, folded to a single row.
function FoldCard({ title, meta, children }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [open, setOpen] = useState(false);
  return (
    <>
      <TouchableOpacity
        style={styles.foldRow}
        onPress={() => setOpen((v) => !v)}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
      >
        <Text style={styles.foldTitle}>{title}</Text>
        {meta ? <Text style={styles.foldMeta}>{meta}</Text> : null}
        <AppIcon name={open ? 'chevron-down' : 'chevron-right'} size={18} color={themeColors.text.muted} />
      </TouchableOpacity>
      {open ? children : null}
    </>
  );
}

// Bottom sheet that holds the add and edit forms.
function FormSheet({ title, onClose, children }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(16);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.sheetWrap} behavior="padding">
        <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>{title}</Text>
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// The balance-sheet lists roll some categories up to one row: synced cash,
// portfolio holdings, loans and cards. Everything else is a row of its own.
const LOAN_LIABILITY_IDS = new Set(['home_loan', 'car_loan', 'personal', 'education', 'gold_loan']);

function rollupKey(item, amountKey) {
  if (amountKey === 'value') {
    if (item.categoryId === 'cash') return 'cash';
    if (item.categoryId === 'investments' || item.linkedPortfolioSync) return 'investments';
    return null;
  }
  if (LOAN_LIABILITY_IDS.has(item.categoryId)) return 'loans';
  if (item.categoryId === 'credit_card') return 'cards';
  return null;
}

const ROLLUP_META = {
  cash: { label: 'Cash and bank', icon: 'wallet', tint: (c) => c.accent.transfer },
  investments: { label: 'Investments', icon: 'bar-chart-2', tint: (c) => c.accent.investment },
  loans: { label: 'Loans', icon: 'loan', tint: (c) => c.accent.expense },
  cards: { label: 'Credit cards', icon: 'credit-card', tint: (c) => c.accent.expense },
};

function sentenceList(labels) {
  const lower = labels.map((label) => label.toLowerCase());
  const joined = lower.length < 2
    ? (lower[0] ?? '')
    : `${lower.slice(0, -1).join(', ')} and ${lower[lower.length - 1]}`;
  return joined.charAt(0).toUpperCase() + joined.slice(1);
}

function rollupSubline(key, list, findCategory, cardUsePct) {
  const n = list.length;
  if (key === 'cash') return `${n} account${n === 1 ? '' : 's'}${list.some((i) => i.linkedAccountId) ? ', synced' : ''}`;
  if (key === 'investments') return list.some((i) => i.linkedPortfolioSync) ? 'Synced from Portfolio' : `${n} item${n === 1 ? '' : 's'}`;
  if (key === 'cards') return `${n} card${n === 1 ? '' : 's'}${cardUsePct != null ? `, ${Math.round(cardUsePct)}% of limits used` : ''}`;
  return sentenceList([...new Set(list.map((i) => findCategory(i.categoryId)?.label).filter(Boolean))]);
}

const SPARK_DAYS = 90;
const SPARK_WIDTH = 330;
const SPARK_HEIGHT = 64;
const SPARK_INSET = 8;

export default function NetWorthScreen() {
  const navigation = useNavigation();
  const { loans } = useLoans();
  const { policies } = useInsurancePolicies();
  const activeLoans = (loans ?? []).filter((loan) => loan.status === 'active' && loan.direction === 'owed_by_me');
  const monthlyEmi = activeLoans.reduce((sum, loan) => sum + (Number(loan.emiAmount) || 0), 0);
  const activePolicies = (policies ?? []).filter((policy) => policy.active !== false);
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
  const { accounts, baseCurrency, fxRates } = useSettings();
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
  // The hero's trend line: the last 90 days, ending at the latest figure.
  const sparkPath = useMemo(() => {
    const points = netWorthSparkline(chartHistory, SPARK_DAYS);
    if (points.length < 2) return null;
    const values = points.map((point) => point.v);
    const low = Math.min(...values);
    const span = Math.max(...values) - low || 1;
    const start = points[0].t;
    const range = points[points.length - 1].t - start || 1;
    const xy = points.map((point) => [
      ((point.t - start) / range) * SPARK_WIDTH,
      SPARK_HEIGHT - SPARK_INSET - ((point.v - low) / span) * (SPARK_HEIGHT - SPARK_INSET * 2),
    ]);
    const [endX, endY] = xy[xy.length - 1];
    return { line: xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' '), endX, endY };
  }, [chartHistory]);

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
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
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
    // Pledged gold is still yours, but can't be sold until the loan is closed.
    () => liquidityTiers(summary.assetsByCategory, epfTotal, pledgedGoldValue(loans, assets)),
    [summary.assetsByCategory, epfTotal, loans, assets],
  );
  const monthsCover = useMemo(() => monthsOfCover(
    liquidity.reachable,
    averageMonthlySpend(expenses, (tx) => baseAmountOf(tx, fxRates, baseCurrency, 'amount')),
  ), [liquidity.reachable, expenses, fxRates, baseCurrency]);
  const staleCount = useMemo(
    () => countStale(assets) + countStale(liabilities),
    [assets, liabilities],
  );

  // Share of card limits in use, shown on the Credit cards row.
  const cardUsePct = useMemo(() => {
    if (!accounts.some((a) => normalizeCreditLimit(a.creditLimit) != null)) return null;
    const balances = computeAccountBalances({
      accounts, income, expenses, investments, transfers, fxRates, baseCurrency,
      asOf: new Date().toISOString(),
    });
    return summarizeUtilization({ accounts, balances, fxRates, baseCurrency })?.pct ?? null;
  }, [accounts, income, expenses, investments, transfers, fxRates, baseCurrency]);

  if (NETWORTH_LAYOUT_V2_ENABLED) {
    return (
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
      >
        <ScrollView contentContainerStyle={[styles.container, styles.containerV2]} keyboardShouldPersistTaps="handled">
          <View style={styles.wealthHero}>
            <Text style={styles.wealthLabel}>NET WORTH</Text>
            <Text
              style={[styles.wealthValue, !netWorthPositive && { color: themeColors.bg.heroGoldDown }]}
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
                style={styles.wealthChangeRow}
                accessibilityRole="button"
                accessibilityLabel="See what moved your net worth"
              >
                <View style={styles.wealthChip}>
                  <Text style={[styles.wealthChipText, change.delta < 0 && { color: themeColors.bg.heroGoldDown }]}>
                    {change.delta >= 0 ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(change.delta), baseCurrency)}
                  </Text>
                </View>
                <Text style={styles.wealthChangeLabel}>
                  {change.fromPriorMonth
                    ? 'this month'
                    : `since ${new Date(change.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`}
                </Text>
              </TouchableOpacity>
            ) : null}
            {sparkPath ? (
              <Svg viewBox={`0 0 ${SPARK_WIDTH} ${SPARK_HEIGHT}`} width="100%" height={SPARK_HEIGHT} accessibilityLabel="Net worth trend">
                <Path d={sparkPath.line} fill="none" stroke={themeColors.bg.heroGoldValue} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                <Circle cx={sparkPath.endX} cy={sparkPath.endY} r={4} fill={themeColors.bg.heroGoldValue} />
              </Svg>
            ) : null}
            <View style={styles.wealthTiles}>
              <View style={styles.wealthTile}>
                <Text style={styles.wealthTileLabel}>Assets</Text>
                <Text style={[styles.wealthTileValue, { color: themeColors.bg.heroGoldUp }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatMoneyDisplay(summary.totalAssets, baseCurrency)}
                </Text>
              </View>
              <View style={styles.wealthTile}>
                <Text style={styles.wealthTileLabel}>Liabilities</Text>
                <Text style={[styles.wealthTileValue, { color: themeColors.bg.heroGoldDown }]} numberOfLines={1} adjustsFontSizeToFit>
                  {formatMoneyDisplay(summary.totalLiabilities, baseCurrency)}
                </Text>
              </View>
            </View>
          </View>

          <AllocationCard
            rows={summary.assetsByCategory}
            total={assetsTotalBase}
            movable={assetClassification.movable}
            immovable={assetClassification.immovable}
            baseCurrency={baseCurrency}
          />

          <ItemSection
            grouped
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
            emptyMessage="No other assets yet. Tap Add for cash, property, gold or anything else you own."
            accent={themeColors.accent.primary}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
            epfRow={{
              hasAccounts: epfAssets.length > 0,
              total: epfTotal,
              panel: (
                <EpfQuickSection
                  embedded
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
              ),
            }}
          />

          <ItemSection
            grouped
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
            emptyMessage="No liabilities. Tap Add for loans or credit balances."
            accent={themeColors.accent.primary}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
            cardUsePct={cardUsePct}
          />

          {staleCount > 0 ? (
            <View style={styles.staleNote}>
              <AppIcon name="alert-triangle" size={14} color={styles.staleNoteText.color} strokeWidth={2.1} />
              <Text style={styles.staleNoteText}>
                {staleCount} value{staleCount === 1 ? ' was' : 's were'} last updated over 6 months ago. Tap a row to refresh it.
              </Text>
            </View>
          ) : null}

          {WEALTH_SEGMENTS_ENABLED ? (
            <View style={styles.protection}>
              <Text style={[styles.listLabel, styles.protectionLabel]} accessibilityRole="header">Debt and protection</Text>
              <MenuGroup>
                <MenuRow
                  grouped
                  first
                  icon="loan"
                  title="Loans"
                  description={activeLoans.length > 0
                    ? `${activeLoans.length} active · ${formatMoneyDisplay(monthlyEmi, baseCurrency)} EMIs a month`
                    : 'EMIs, IOUs and money lent'}
                  tint={themeColors.accent.expense}
                  onPress={() => navigation.navigate('Loans')}
                />
                <MenuRow
                  grouped
                  icon="shield"
                  title="Insurance"
                  description={activePolicies.length > 0
                    ? `${activePolicies.length} polic${activePolicies.length === 1 ? 'y' : 'ies'}`
                    : 'Policies, premiums and renewals'}
                  tint={themeColors.accent.income}
                  onPress={() => navigation.navigate('InsurancePolicies')}
                />
              </MenuGroup>
            </View>
          ) : (
            <>
          <Text style={styles.toolsTitle} accessibilityRole="header">Investments</Text>
          <View style={styles.toolsRow}>
            {[
              { icon: 'pie-chart', label: 'Log', route: 'InvestmentsHome' },
              { icon: 'briefcase', label: 'Portfolio', route: 'Portfolio' },
              { icon: 'chart-bar-stacked', label: 'Rebalance', route: 'PortfolioBalance' },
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

          <Text style={[styles.toolsTitle, styles.moreTitle]} accessibilityRole="header">More detail</Text>
          <FoldCard title="Net worth over time">
            <View style={styles.chartCard}>
              <NetWorthChart
                history={chartHistory}
                width={chartWidth}
                defaultRangeId={hasEstimatedRealEstate ? 'all' : '90d'}
                baseCurrency={baseCurrency}
              />
            </View>
          </FoldCard>
          <FoldCard
            title="How quickly you can reach it"
            meta={liquidity.total > 0 ? formatMoneyDisplay(liquidity.reachable, baseCurrency) : null}
          >
            <LiquidityCard
              tiers={liquidity.tiers}
              total={liquidity.total}
              reachable={liquidity.reachable}
              cover={monthsCover}
              baseCurrency={baseCurrency}
            />
          </FoldCard>
          <ScreenHelpIntro title="About net worth" help={HELP_NET_WORTH} />
        </ScrollView>

        {movementOpen ? (
          <MovementSheet movement={movement} baseCurrency={baseCurrency} onClose={() => setMovementOpen(false)} />
        ) : null}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardSafeView style={styles.root}>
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
    </KeyboardSafeView>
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
  plain = false,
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
      showDialog('Cannot record', result.error);
      return;
    }
    onSubmit(selectedAsset, result.patch, result.entry);
  };

  return (
    <View style={[styles.form, plain && styles.formPlain]}>
      <Text style={styles.epfFormIntro}>
        Add this month's employee and employer deposit. Your EPF balance goes up by the total, so there's no need to re-enter the passbook balance.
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
                  style={[styles.chip, active && styles.chipSelected]}
                  onPress={() => setSelectedId(item.id)}
                >
                  <Text style={[styles.chipText, active && styles.chipTextSelected]} numberOfLines={1}>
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
              style={[styles.chip, active && styles.chipSelected]}
              onPress={() => setEmployerMatches(id === 'match')}
            >
              <Text style={[styles.chipText, active && styles.chipTextSelected]}>{label}</Text>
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
  embedded = false,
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
  const accent = themeColors.accent.primary;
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

  const closeSheet = () => {
    setAdding(false);
    setEditingId(null);
    setContributingId(null);
  };
  const editingItem = editingId ? epfAssets.find((item) => item.id === editingId) ?? null : null;

  return (
    <View style={embedded ? styles.epfEmbedded : [styles.section, styles.epfSection]}>
      {embedded ? null : (
        <View style={styles.sectionHeader}>
          <View style={{ flex: 1 }}>
            <Text style={styles.sectionTitle}>Employee Provident Fund (EPF)</Text>
            <Text style={styles.sectionSubtitle}>
              One account per UAN. Add monthly contributions or update the passbook balance.
            </Text>
          </View>
          <Text style={styles.sectionTotal}>
            {formatMoneyCurrency(epfTotal, baseCurrency)}
          </Text>
        </View>
      )}

      {epfAssets.length === 0 ? (
        <Text style={styles.epfEmpty}>
          Track your EPF passbook balance here. If you changed jobs, add each UAN as its own account.
        </Text>
      ) : (
        <View>
          {epfAssets.map((item, index) => {
            const uanLabel = formatUanDisplay(item.epfUan);
            const lastContribution = lastEpfContribution(item);
            const meta = [
              uanLabel ? `UAN ${uanLabel}` : null,
              lastContribution ? `${formatEpfPeriodLabel(lastContribution.period)} recorded` : null,
              item.note || null,
            ].filter(Boolean).join(' · ');
            return (
              <View key={item.id} style={[styles.epfRow, index > 0 && styles.epfRowDivider]}>
                <TouchableOpacity
                  style={styles.epfRowMain}
                  activeOpacity={0.7}
                  onPress={() => {
                    setContributingId(null);
                    setEditingId(item.id);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${item.name}`}
                >
                  <CategoryIcon category={epfCategory ?? { label: 'EPF' }} size={36} />
                  <View style={styles.itemMiddle}>
                    <Text style={styles.epfName} numberOfLines={1}>{item.name}</Text>
                    <Text style={styles.epfMeta} numberOfLines={1}>{meta || 'No UAN added'}</Text>
                  </View>
                  <Text style={styles.epfAmount}>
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
                  <AppIcon name="calendar" size={15} color={accent} strokeWidth={2.2} />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.epfActions}>
        {epfAssets.length > 0 ? (
          <AppButton variant="secondary" label="Record monthly contribution" onPress={() => openContribution()} />
        ) : null}
        <AppButton label={epfAssets.length ? 'Add another UAN' : 'Add EPF account'} onPress={openAdd} />
      </View>
      {epfAssets.length > 0 ? (
        <Text style={styles.epfHint}>One account per UAN. Totals roll into your net worth.</Text>
      ) : null}

      {adding ? (
        <FormSheet title="Add EPF account" onClose={closeSheet}>
          <ItemForm
            plain
            amountKey="value"
            amountLabel="Current EPF balance"
            namePlaceholder="e.g. EPF, Acme Corp"
            categories={assetCategories}
            submitLabel="Add EPF"
            accent={accent}
            epfMode
            existingEpfAssets={allAssets}
            suggestedName={suggestEpfName(epfAssets.length)}
            onCancel={closeSheet}
            onSubmit={(data) => {
              const result = onAdd(data);
              if (result) setAdding(false);
            }}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
          />
        </FormSheet>
      ) : null}

      {editingItem ? (
        <FormSheet title="Edit EPF account" onClose={closeSheet}>
          <ItemForm
            plain
            initial={editingItem}
            amountKey="value"
            amountLabel="Current EPF balance"
            namePlaceholder="e.g. EPF, Acme Corp"
            categories={assetCategories}
            submitLabel="Save"
            accent={accent}
            epfMode
            existingEpfAssets={allAssets}
            onCancel={closeSheet}
            onSubmit={(patch) => {
              onUpdate(editingItem.id, patch);
              setEditingId(null);
            }}
            onDelete={() => {
              setEditingId(null);
              onDelete(editingItem);
            }}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
          />
        </FormSheet>
      ) : null}

      {contributingId ? (
        <FormSheet title="Record contribution" onClose={closeSheet}>
          <EpfContributionForm
            plain
            initialAssetId={contributingId}
            epfAssets={epfAssets}
            accent={accent}
            onCancel={closeSheet}
            onSubmit={handleContribution}
            baseCurrency={baseCurrency}
          />
        </FormSheet>
      ) : null}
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
  epfRow = null,
  cardUsePct = null,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [openBlock, setOpenBlock] = useState(null);
  // Gold pledged against a loan that is still open (lib/goldPledge.js).
  const { loans } = useLoans();
  const pledged = useMemo(() => pledgedAssetIds(loans), [loans]);

  // The grouped list: roll-ups first, then EPF, then each remaining item in
  // category order.
  const blocks = useMemo(() => {
    if (!grouped) return [];
    const rollups = new Map();
    const singles = [];
    for (const item of items) {
      const key = rollupKey(item, amountKey);
      if (key) rollups.set(key, [...(rollups.get(key) ?? []), item]);
      else singles.push(item);
    }
    const rollupBlocks = Object.keys(ROLLUP_META)
      .filter((key) => rollups.has(key))
      .map((key) => ({ kind: 'rollup', key, list: rollups.get(key) }));
    const categoryOrder = new Map(categories.map((cat, index) => [cat.id, index]));
    const singleBlocks = singles
      .sort((a, b) => (categoryOrder.get(a.categoryId) ?? 99) - (categoryOrder.get(b.categoryId) ?? 99))
      .map((item) => ({ kind: 'single', key: item.id, item }));
    return [...rollupBlocks, ...(epfRow ? [{ kind: 'epf', key: 'epf' }] : []), ...singleBlocks];
  }, [grouped, items, categories, amountKey, epfRow != null]);

  const renderEditForm = (item) => (
            <ItemForm
              key={item.id}
              plain={grouped}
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
                  showDialog(
                    'Synced from account',
                    'This asset is linked to a bank/cash account. Delete or edit the account instead.',
                  );
                  return;
                }
                if (item.linkedPortfolioSync) {
                  showDialog(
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
                  showDialog(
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

  // Ungrouped layout: one rounded row per item.
  const renderRow = (item, cat) => {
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
            <View style={styles.itemGlyph}><CategoryIcon category={cat ?? { label: item.name }} size={40} /></View>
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
              {pledged.has(item.id) ? <StatusBadge label="Pledged" tone="warning" icon="lock" /> : null}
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

  const renderItem = (item) => {
        const cat = findCategory(item.categoryId);
        const isEditing = editingId === item.id;
        if (isEditing) return renderEditForm(item);
        return renderRow(item, cat);
  };

  const addForm = (
    <ItemForm
      plain={grouped}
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

  if (grouped) {
    const singular = title.toLowerCase().replace(/s$/, '');
    const editingItem = editingId ? items.find((item) => item.id === editingId) ?? null : null;

    const sublineFor = (item, cat) => {
      const parts = [
        item.linkedAccountId
          ? `${cat?.label ?? 'Other'} · from account`
          : item.linkedPortfolioSync
            ? `${portfolioKindLabel(item.portfolioInstrumentKind)} · from portfolio`
            : item.chitOpen
              ? `${cat?.label ?? 'Gold'} · open chit`
              : (cat?.label ?? 'Other'),
      ];
      if (item.valuationMethod === 'metal_spot') {
        parts.push(`${item.metal === 'silver' ? 'Silver' : 'Gold'} ${item.purity} · ${item.weightGrams} g`);
      }
      if (pledged.has(item.id)) parts.push('Pledged for a loan');
      if (item.linkedPortfolioSync && item.portfolioInvestedValue > 0) {
        parts.push(`Invested ${formatMoneyDisplay(item.portfolioInvestedValue, baseCurrency)}`);
      }
      if (item.note) parts.push(item.note);
      return parts.join(' · ');
    };

    const renderGroupedRow = (item, isFirst, nested) => {
      const cat = findCategory(item.categoryId);
      const rowCurrency = item.currency ?? baseCurrency;
      const isForeign = rowCurrency !== baseCurrency;
      const fresh = valueFreshness(item);
      return (
        <TouchableOpacity
          key={item.id}
          style={[styles.listRow, !isFirst && styles.listDivider, nested && styles.listRowNested]}
          activeOpacity={0.7}
          onPress={() => setEditingId(item.id)}
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.name}`}
        >
          {nested ? null : <CategoryIcon category={cat ?? { label: item.name }} size={40} />}
          <View style={styles.listCopy}>
            <Text style={styles.listName} numberOfLines={1}>{item.name}</Text>
            <Text style={styles.listSub} numberOfLines={2}>{sublineFor(item, cat)}</Text>
            {fresh?.stale ? <Text style={[styles.itemFresh, styles.itemFreshStale]}>{fresh.text}</Text> : null}
          </View>
          <View style={styles.listAmountWrap}>
            <Text style={styles.listAmount}>{formatMoneyDisplay(item[amountKey], rowCurrency)}</Text>
            {isForeign ? (
              <Text style={styles.listSub}>≈ {formatMoneyDisplay(item[`${amountKey}InBase`] ?? item[amountKey], baseCurrency)}</Text>
            ) : null}
            {isForeign && !(Number(fxRates?.[rowCurrency]?.rate) > 0) ? <StatusBadge status="missing_fx_rate" /> : null}
          </View>
        </TouchableOpacity>
      );
    };

    const rowHead = ({ key, isFirst, name, sub, amount, tile, open, onPress }) => (
      <TouchableOpacity
        key={key}
        style={[styles.listRow, !isFirst && styles.listDivider]}
        activeOpacity={0.7}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={name}
      >
        {tile}
        <View style={styles.listCopy}>
          <Text style={styles.listName} numberOfLines={1}>{name}</Text>
          <Text style={styles.listSub} numberOfLines={2}>{sub}</Text>
        </View>
        <Text style={styles.listAmount}>{amount}</Text>
      </TouchableOpacity>
    );

    const iconTile = (icon, tint) => (
      <View style={[styles.listTile, { backgroundColor: withAlpha(tint, 0.12) }]}>
        <AppIcon name={icon} size={20} color={tint} />
      </View>
    );

    const toggle = (key) => setOpenBlock((prev) => (prev === key ? null : key));

    return (
      <View style={styles.listSection}>
        <View style={styles.listHead}>
          <Text style={styles.listLabel} accessibilityRole="header">{title}</Text>
          <TouchableOpacity
            onPress={() => { setEditingId(null); setAdding(true); }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Add ${singular}`}
          >
            <Text style={styles.addLink}>Add</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.listCard}>
          {blocks.length === 0 ? <Text style={styles.listEmpty}>{emptyMessage}</Text> : null}
          {blocks.map((block, index) => {
            const isFirst = index === 0;
            if (block.kind === 'single') return renderGroupedRow(block.item, isFirst, false);
            if (block.kind === 'epf') {
              const open = openBlock === 'epf';
              return (
                <View key="epf">
                  {rowHead({
                    key: 'epf-head',
                    isFirst,
                    name: 'EPF',
                    sub: epfRow.hasAccounts ? 'Your share and employer share' : 'Track your passbook balance',
                    amount: epfRow.hasAccounts ? formatMoneyDisplay(epfRow.total, baseCurrency) : 'Add',
                    tile: iconTile('shield', themeColors.accent.teal),
                    open,
                    onPress: () => toggle('epf'),
                  })}
                  {open ? epfRow.panel : null}
                </View>
              );
            }
            const meta = ROLLUP_META[block.key];
            const open = openBlock === block.key;
            const rollupTotal = block.list.reduce((sum, it) => {
              const v = Number(it[`${amountKey}InBase`] ?? it[amountKey]);
              return sum + (Number.isFinite(v) ? v : 0);
            }, 0);
            return (
              <View key={block.key}>
                {rowHead({
                  key: `${block.key}-head`,
                  isFirst,
                  name: meta.label,
                  sub: rollupSubline(block.key, block.list, findCategory, cardUsePct),
                  amount: formatMoneyDisplay(rollupTotal, baseCurrency),
                  tile: iconTile(meta.icon, meta.tint(themeColors)),
                  open,
                  onPress: () => toggle(block.key),
                })}
                {open ? block.list.map((item) => renderGroupedRow(item, false, true)) : null}
              </View>
            );
          })}
        </View>

        {adding ? (
          <FormSheet title={`Add ${singular}`} onClose={() => setAdding(false)}>{addForm}</FormSheet>
        ) : editingItem ? (
          <FormSheet title={`Edit ${singular}`} onClose={() => setEditingId(null)}>{renderEditForm(editingItem)}</FormSheet>
        ) : null}
      </View>
    );
  }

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
        {!adding ? (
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

      {items.map(renderItem)}

      {adding ? addForm : null}
    </View>
  );
}

// ----------------------------------------------------------------------------
// ItemForm — inline form used for both Add and Edit. Local state; parent
// only sees the submitted object.
// ----------------------------------------------------------------------------
function ItemForm({
  initial,
  plain = false,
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
      showDialog('Missing name', epfMode
        ? 'Give this EPF account a label (e.g. employer name).'
        : 'Please give this a name.');
      return;
    }
    if (epfMode) {
      const normalizedUan = normalizeUan(epfUan);
      if (normalizedUan && !isValidUan(normalizedUan)) {
        showDialog('Invalid UAN', 'UAN should be 12 digits. You can leave it blank if unsure.');
        return;
      }
      const duplicate = findDuplicateUan(existingEpfAssets, normalizedUan, initial?.id);
      if (duplicate) {
        showDialog(
          'UAN already added',
          `"${duplicate.name}" already uses this UAN. Edit that row or use a different UAN.`,
        );
        return;
      }
    }
    if (!isFinite(parsed) || parsed < 0) {
      showDialog('Invalid amount', 'Please enter a valid positive number.');
      return;
    }
    if (isEstimatedRealEstate && (!(Number(purchasePrice) > 0) || !isFinite(Number(annualGrowthPct)) || Number(annualGrowthPct) <= -100)) {
      showDialog('Invalid property estimate', 'Enter a positive purchase price and a growth rate greater than -100%.');
      return;
    }
    if (isPhysicalMetal && !(Number(weightGrams) > 0)) {
      showDialog('Invalid weight', 'Enter the physical metal weight in grams.');
      return;
    }

    const cur  = String(currency ?? baseCurrency).toUpperCase();
    const rate = cur === baseCurrency ? 1 : parseFloat(fxRate);
    if (cur !== baseCurrency && (!isFinite(rate) || rate <= 0)) {
      showDialog(
        'Missing FX rate',
        `Set an FX rate for ${cur} → ${baseCurrency} (either here or in Menu → Currency).`,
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
    <View style={[styles.form, plain && styles.formPlain]}>
      {epfMode && (
        <Text style={styles.epfFormIntro}>
          Enter the total from your EPFO passbook, your share and your employer's. Add each UAN as its own account.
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
                  active && styles.chipSelected,
                ]}
                onPress={() => {
                  setCategoryId(c.id);
                  if (!initial && c.id === 'realestate') setRealEstateValuationMode('estimated');
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextSelected]}>
                  {c.label}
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
                style={[styles.chip, realEstateValuationMode === id && styles.chipSelected]}
                onPress={() => setRealEstateValuationMode(id)}
              >
                <Text style={[styles.chipText, realEstateValuationMode === id && styles.chipTextSelected]}>{label}</Text>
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
              <TouchableOpacity key={id} style={[styles.chip, goldValuationMode === id && styles.chipSelected]}
                onPress={() => setGoldValuationMode(id)}>
                <Text style={[styles.chipText, goldValuationMode === id && styles.chipTextSelected]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          {isPhysicalMetal && <>
          <Text style={styles.formLabel}>Physical metal</Text>
          <View style={styles.chipRow}>
            {[['gold', 'Gold'], ['silver', 'Silver']].map(([id, label]) => (
              <TouchableOpacity key={id} style={[styles.chip, metal === id && styles.chipSelected]}
                onPress={() => { setMetal(id); setPurity(id === 'gold' ? '24k' : '999'); }}>
                <Text style={[styles.chipText, metal === id && styles.chipTextSelected]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.formLabel}>Purity</Text>
          <View style={styles.chipRow}>
            {METAL_PURITY[metal].map((item) => (
              <TouchableOpacity key={item.id} style={[styles.chip, purity === item.id && styles.chipSelected]}
                onPress={() => setPurity(item.id)}>
                <Text style={[styles.chipText, purity === item.id && styles.chipTextSelected]}>{item.label}</Text>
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
  containerV2: { paddingTop: 4, paddingBottom: 110 },
  wealthHero: { backgroundColor: c.bg.heroGold, borderRadius: 24, padding: 20, gap: 12, marginBottom: 16 },
  wealthLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.bg.heroGoldMuted },
  wealthValue: { fontSize: 40, lineHeight: 44, fontWeight: '800', letterSpacing: -1.2, color: c.bg.heroGoldValue, fontVariant: ['tabular-nums'] },
  wealthChangeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  wealthChip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: c.bg.heroGoldChip },
  wealthChipText: { fontSize: 13.5, fontWeight: '700', color: c.bg.heroGoldValue },
  wealthChangeLabel: { fontSize: 13.5, color: c.bg.heroGoldMuted },
  wealthTiles: { flexDirection: 'row', gap: 10 },
  wealthTile: { flex: 1, minWidth: 0, borderRadius: 14, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: c.bg.heroGoldTile },
  wealthTileLabel: { fontSize: 11.5, fontWeight: '600', color: c.bg.heroGoldMuted },
  wealthTileValue: { fontSize: 16, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  protectionLabel: { marginBottom: 8 },

  // Allocation
  allocCard: {
    backgroundColor: c.bg.surface, borderRadius: 18, padding: 16, marginBottom: 16,
    borderWidth: 1, borderColor: c.border.subtle, gap: 12,
  },
  allocHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  allocTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  allocBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  allocLegend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8 },
  allocLegendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  allocLegendDot: { width: 9, height: 9, borderRadius: 3 },
  allocLegendText: { fontSize: 12.5, color: c.text.secondary },
  allocRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  allocDot: { width: 10, height: 10, borderRadius: 5 },
  allocLabel: { flex: 1, fontSize: 13, color: c.text.primary },
  allocPct: { width: 40, textAlign: 'right', fontSize: 12, color: c.text.secondary, fontWeight: '700' },
  allocValue: { minWidth: 84, textAlign: 'right', fontSize: 13, fontWeight: '700', color: c.text.primary },
  allocFoot: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  // Folded detail rows
  moreTitle: { marginTop: 16 },
  foldRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16,
    backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, marginBottom: 12,
  },
  foldTitle: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  foldMeta: { fontSize: 12.5, fontWeight: '700', color: c.text.secondary, fontVariant: ['tabular-nums'] },

  // Assets and liabilities: one card, hairline rows
  listSection: { marginBottom: 16 },
  listHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  listLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  addLink: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  listCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  listDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  listRowNested: { paddingLeft: 66 },
  listTile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  listCopy: { flex: 1, minWidth: 0 },
  listName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  listSub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  listAmountWrap: { alignItems: 'flex-end' },
  listAmount: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  listEmpty: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, padding: 14 },

  // Stale values
  itemFresh: { fontSize: 11, color: c.text.muted, marginTop: 2 },
  itemFreshStale: { color: c.accent.gold, fontWeight: '700' },
  staleNote: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 16, borderRadius: radii.lg,
    backgroundColor: c.state.warningSurface ?? c.bg.surfaceAlt, borderWidth: 1, borderColor: c.border.subtle,
  },
  staleNoteText: { flex: 1, fontSize: 12, lineHeight: 17, color: c.state.warningSurfaceText ?? c.text.secondary },

  // What moved it
  moveTitle: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  moveTotal: { fontSize: 15, fontWeight: '800', marginTop: 4, marginBottom: 8 },
  moveHead: { fontSize: 12, fontWeight: '800', color: c.text.muted, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 6 },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 36 },
  moveCopy: { flex: 1, minWidth: 0 },
  moveLabel: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  moveHint: { fontSize: 11, color: c.text.muted, marginTop: 1 },
  moveValue: { fontSize: 14, fontWeight: '800' },
  moveFoot: { fontSize: 11, lineHeight: 16, color: c.text.muted, marginTop: 16 },
  moveClose: { marginTop: 10, minHeight: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.border.subtle },
  moveCloseText: { fontSize: 15, fontWeight: '700', color: c.text.primary },

  // Add sheet
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: c.bg.scrim },
  sheet: {
    maxHeight: '88%', backgroundColor: c.bg.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 10, paddingBottom: Platform.OS === 'ios' ? 30 : 16,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle, marginBottom: 14 },
  sheetTitle: { fontSize: 22, fontWeight: '800', color: c.text.primary, marginBottom: 12 },

  // Investment tools + add button
  protection: { marginTop: 8 },
  toolsTitle: { fontSize: 12, fontWeight: '700', color: c.text.secondary, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 8, paddingHorizontal: 4 },
  toolsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  toolChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 9, borderRadius: radii.pill,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  toolChipText: { fontSize: 13, fontWeight: '700', color: c.text.primary },

  // Hero
  heroCard: {
    backgroundColor: c.bg.heroGold,
    borderRadius: 24,
    padding: 18,
    marginBottom: 16,
  },
  heroLabel: { color: c.bg.heroGoldMuted, fontSize: 11.5, letterSpacing: 1, fontWeight: '600' },
  heroValue: { ...moneyText.hero, color: c.bg.heroGoldText, marginTop: 4 },
  heroBreakdownRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 14,
    gap: 8,
  },
  heroPill: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.heroGoldOverlay,
    borderRadius: radii.md,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  heroPillLabel: { color: c.bg.heroGoldMuted, fontSize: 11, fontWeight: '600' },
  heroPillValue: { ...moneyText.row, color: c.bg.heroGoldText, marginTop: 2 },
  classificationCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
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
    borderRadius: radii.xl,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1, borderColor: c.border.subtle,
  },

  // NW history chart card — same visual language as `section` so it sits
  // between the hero and the Assets card without a jarring style break.
  chartCard: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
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
  sectionTotal:    { fontSize: 16, fontWeight: '800', color: c.text.primary },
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
    borderRadius: radii.lg,
    paddingHorizontal: 12,
    paddingVertical: 12,
    marginBottom: 8,
  },
  itemDot:   { width: 8, height: 8, borderRadius: radii.xs, marginRight: 10, marginTop: 5, flexShrink: 0 },
  itemGlyph: { marginRight: 10 },
  itemMiddle: { flex: 1 },
  itemName:     { fontSize: 14, fontWeight: '700', color: c.text.primary },
  itemCategory: { fontSize: 11, color: c.text.secondary, marginTop: 1 },
  itemNote:     { fontSize: 11, color: c.text.muted, marginTop: 2 },
  itemAmount:   { fontSize: 15, fontWeight: '700', color: c.text.primary, marginLeft: 12 },
  itemAmountSub:{ fontSize: 11, color: c.text.secondary, fontStyle: 'italic', marginTop: 2 },

  // Form (add/edit)
  formPlain: { backgroundColor: 'transparent', borderWidth: 0, padding: 0, marginBottom: 0 },
  form: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: radii.lg,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1, borderColor: c.border.subtle,
    gap: 6,
  },
  formLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted, marginTop: 6 },
  input: {
    backgroundColor: c.bg.surface,
    minHeight: 50,
    justifyContent: 'center',
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 16, color: c.text.primary,
    borderWidth: 1, borderColor: c.border.subtle,
  },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  chip: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    borderRadius: radii.pill,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { color: c.accent.primary, fontWeight: '700' },
  metalPanel: {
    marginTop: 6, padding: 10, borderRadius: radii.md,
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
    minHeight: 54,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  formBtnCancel:      { backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle },
  formBtnCancelText:  { color: c.text.secondary, fontWeight: '600' },
  formBtnDelete:      { backgroundColor: c.state.errorSurface },
  formBtnDeleteText:  { color: c.state.errorSurfaceText, fontWeight: '700' },
  formBtnPrimaryText: { color: c.text.inverse, fontWeight: '700' },

  currencyChip: {
    minWidth: 64,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.md,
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
    borderRadius: radii.lg,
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
    borderColor: c.border.subtle,
  },
  epfEmbedded: {
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  epfEmpty: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  epfRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  epfRowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  epfRowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  epfName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  epfMeta: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  epfAmount: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  epfContribBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primarySoft,
  },
  epfActions: { gap: 10 },
  epfHint: { fontSize: 12.5, lineHeight: 17, color: c.text.muted, textAlign: 'center' },
  epfFormIntro: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
    marginBottom: 4,
  },
});
