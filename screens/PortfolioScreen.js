// ----------------------------------------------------------------------------
// PortfolioScreen — view of imported broker holdings with live price refresh.
//
// Layout:
//   - Summary card (total current value, P&L, today's change, last refresh);
//     Refresh in the header. Prices never refresh on their own: the last
//     refreshed prices are saved and shown until the user taps Refresh.
//   - Per-broker tiles (Zerodha, Groww, ...) with value + count + last import
//   - Holdings list, sorted by entry date desc (newest first); a row opens its details
//   - Imported portfolio checks, folded to one row
//   - Empty state with an Import button
//
// Quantity / avgCost only change via re-import. Live refresh rewrites
// currentPrice, currentValue, and pnl from Yahoo quotes. A holding's details
// sheet sets its display name and Live vs Manual pricing (instrumentPrefs).
// ----------------------------------------------------------------------------

import { MASKED_AMOUNT, areAmountsHidden } from '../lib/privacyState';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
  Text,
  TouchableOpacity,
} from 'react-native';

import { usePortfolio } from '../contexts/PortfolioContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { radii } from '../lib/theme';
import { useTransactions } from '../contexts/TransactionsContext';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { baseAmountOf, formatMoneyDisplay } from '../lib/currency';
import useCachedQuotes from '../hooks/useCachedQuotes';
import { fetchLiveQuotes } from '../lib/fundamentals';
import { mergeCachedQuotes } from '../lib/quoteCache';
import { instrumentDisplayLabel } from '../lib/instrumentMemory';
import { getInstrumentPref } from '../lib/instrumentPrefs';
import {
  computePortfolioSummary,
  holdingPortfolioSymbol,
  symbolsNeedingQuotes,
  buildHoldingEntryTimeMap,
  compareHoldingsByEntryDesc,
} from '../lib/portfolioHoldings';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import ScreenHelpIntro from '../components/ScreenHelpIntro';
import { EmptyState as VisualEmptyState, StatusBadge } from '../components/UiPrimitives';
import { HELP_PORTFOLIO } from '../lib/helpContent';
import { showDialog } from '../lib/dialog';
import { useSheetPadding } from '../hooks/useSheetPadding';

function formatMoney(n) {
  if (!isFinite(n)) return '—';
  if (areAmountsHidden()) return `₹ ${MASKED_AMOUNT}`;
  return '₹ ' + Number(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatPrice(n) {
  if (!isFinite(Number(n))) return '—';
  if (areAmountsHidden()) return `₹ ${MASKED_AMOUNT}`;
  return '₹ ' + Number(n).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function formatDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function formatDateTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatShortDate(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

// How many holdings the list shows before "See all".
const HOLDINGS_PREVIEW = 5;

// Threshold tiers — small rounding noise (< ₹500) is basically nothing,
// medium gaps (< 5 %) are worth a gentle yellow tint, and everything else is a
// red "check this" nudge. Percentages are relative to the larger side so a
// small holding + no logs still flags.
function reconTier(r) {
  const absDelta = Math.abs(r.delta);
  const denom = Math.max(r.syncedLogged, r.trackedCost, 1);
  if (absDelta < 500) return 'ok';
  return absDelta / denom < 0.05 ? 'warn' : 'alert';
}

export default function PortfolioScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const themeColors = useThemeColors();
  const {
    holdings,
    clearAll,
    refreshLivePrices,
    pricesUpdatedAt,
    instrumentPrefs,
    setInstrumentPref,
    markPricesRefreshed,
  } = usePortfolio();
  const { isPortfolioSymbolHidden, unhidePortfolioSymbol } = useNetWorth();
  const { investments, income } = useTransactions();
  const { baseCurrency, fxRates, brokers } = useSettings();
  const { showToast } = useToast();
  const [refreshing, setRefreshing] = useState(false);
  // Shared with Net Worth's portfolio sync, which fetches these on its own.
  const transactionQuotes = useCachedQuotes();

  // Lookup indexed by id — cheap to build, and every render of a broker
  // row calls this at least twice (label + color). Keeping it as a Map
  // avoids a linear scan per lookup once the user has 10+ brokers.
  const brokerById = useMemo(() => {
    const map = new Map();
    for (const b of brokers ?? []) map.set(b.id, b);
    return map;
  }, [brokers]);

  const brokerLabel = useCallback(
    (id) => brokerById.get(id)?.label ?? id,
    [brokerById],
  );

  const openInvestmentEntry = useCallback((brokerId = null) => {
    navigation.navigate('InvestmentsHome');
    setTimeout(() => {
      DeviceEventEmitter.emit('transactions:openAdd', {
        type: 'investment',
        prefill: brokerId ? { brokerId } : {},
      });
    }, 80);
  }, [navigation]);

  const logMissingInvestment = openInvestmentEntry;

  const portfolioVisibility = useMemo(
    () => ({ isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [isPortfolioSymbolHidden, instrumentPrefs],
  );

  const portfolioSummary = useMemo(
    () => computePortfolioSummary(holdings, investments, transactionQuotes, portfolioVisibility),
    [holdings, investments, transactionQuotes, portfolioVisibility],
  );
  const displayHoldings = portfolioSummary.displayHoldings;
  const displaySummary = useMemo(() => ({
    totalValue: portfolioSummary.totalValue,
    totalCost: portfolioSummary.totalCost,
    totalPnL: portfolioSummary.totalPnL,
    pnlPct: portfolioSummary.pnlPct,
    count: portfolioSummary.count,
  }), [portfolioSummary]);

  const importedBrokerIds = useMemo(() => new Set(
    holdings.filter((holding) => holding.source !== 'opening').map((holding) => holding.broker),
  ), [holdings]);

  const brokerCards = useMemo(() => {
    const grouped = new Map();
    for (const holding of displayHoldings) {
      const row = grouped.get(holding.broker) ?? {
        broker: holding.broker,
        count: 0,
        value: 0,
        cost: 0,
        pnl: 0,
        importedAt: null,
      };
      row.count += 1;
      row.value += Number(holding.currentValue) || 0;
      row.cost += Number(holding.investedValue) || 0;
      row.pnl += Number(holding.pnl) || 0;
      if (holding.importedAt && (!row.importedAt || new Date(holding.importedAt) > new Date(row.importedAt))) {
        row.importedAt = holding.importedAt;
      }
      grouped.set(holding.broker, row);
    }
    return [...grouped.values()].sort((a, b) => b.value - a.value);
  }, [displayHoldings]);

  // Newest logged/import entry first, then by value.
  const entryTimeMap = useMemo(
    () => buildHoldingEntryTimeMap(investments, displayHoldings),
    [investments, displayHoldings],
  );
  const sortedHoldings = useMemo(
    () => [...displayHoldings].sort((a, b) => compareHoldingsByEntryDesc(
      a,
      b,
      entryTimeMap,
      (x, y) => (Number(y.currentValue) || 0) - (Number(x.currentValue) || 0),
    )),
    [displayHoldings, entryTimeMap],
  );

  // Actual SWP payouts only. Dividends, interest, and other investment
  // income remain separate income categories and do not affect this card.
  const swpIncome = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    let thisMonth = 0;
    let lastSixMonths = 0;
    let count = 0;
    for (const tx of income) {
      if (tx.categoryId !== 'investments' || tx.subCategoryId !== 'income_swp') continue;
      const amount = baseAmountOf(tx, fxRates, baseCurrency, 'amount');
      const date = new Date(tx.createdAt);
      if (date >= sixMonthsAgo) lastSixMonths += amount;
      if (date >= monthStart) {
        thisMonth += amount;
        count += 1;
      }
    }
    return {
      thisMonth,
      monthlyAverage: lastSixMonths / 6,
      count,
    };
  }, [income, fxRates, baseCurrency]);

  const misIncome = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    let thisMonth = 0;
    let lastSixMonths = 0;
    let count = 0;
    for (const tx of income) {
      if (tx.categoryId !== 'investments' || tx.subCategoryId !== 'income_mis') continue;
      const amount = baseAmountOf(tx, fxRates, baseCurrency, 'amount');
      const date = new Date(tx.createdAt);
      if (date >= sixMonthsAgo) lastSixMonths += amount;
      if (date >= monthStart) {
        thisMonth += amount;
        count += 1;
      }
    }
    return { thisMonth, monthlyAverage: lastSixMonths / 6, count };
  }, [income, fxRates, baseCurrency]);

  // Reconciliation: money the user LOGGED into a broker (from
  // investment transactions) vs the invested COST of holdings imported
  // from that broker's CSV. We compare against COST (not current
  // market VALUE) because market value drifts daily — comparing
  // against value would show a "gap" every time the market moves.
  //
  // A broker appears in this section if it has EITHER logged
  // transactions OR imported holdings — an "orphan" broker (only
  // one side has data) is a valid reconciliation finding too
  // ("you have Zerodha holdings but zero logged transactions").
  const reconciliation = useMemo(() => {
    const bag = new Map(); // brokerId -> { logged, loggedCount, cost, holdingCount, importedAt }

    for (const tx of investments) {
      if (tx.historicalOnly) continue;
      if (!tx.brokerId) continue; // unassigned tx have no side to compare against
      const bucket = bag.get(tx.brokerId) ?? {
        broker: tx.brokerId,
        logged: 0,
        loggedCount: 0,
        cost: 0,
        holdingCount: 0,
        importedAt: null,
        openingCost: 0,
        openingCount: 0,
        transactions: [],
      };
      // Convert to base currency so a USD investment doesn't skew
      // the INR-native holdings comparison. baseAmountOf falls back
      // to `amount` when the row is already in base.
      bucket.logged += baseAmountOf(tx, fxRates, baseCurrency, 'amount');
      bucket.loggedCount += 1;
      bucket.transactions.push({
        amount: baseAmountOf(tx, fxRates, baseCurrency, 'amount'),
        createdAt: tx.createdAt,
      });
      bag.set(tx.brokerId, bucket);
    }

    for (const b of portfolioSummary.byBroker) {
      const bucket = bag.get(b.broker) ?? {
        broker: b.broker,
        logged: 0,
        loggedCount: 0,
        cost: 0,
        holdingCount: 0,
        importedAt: null,
        transactions: [],
      };
      bucket.cost = b.cost || 0;
      bucket.holdingCount = b.count;
      bucket.importedAt = b.importedAt;
      bucket.openingCost = b.openingCost || 0;
      bucket.openingCount = b.openingCount || 0;
      bag.set(b.broker, bucket);
    }

    // Delta convention: positive = user logged MORE than holdings
    // show ("did you sell something and forget to record it?").
    // Negative = user logged LESS ("you probably forgot to add a
    // few buy transactions"). We sort by absolute delta desc so the
    // biggest gaps land at the top of the list.
    const rows = Array.from(bag.values()).filter((r) => importedBrokerIds.has(r.broker)).map((r) => {
      const importTime = r.importedAt ? new Date(r.importedAt).getTime() : NaN;
      const hasImport = Number.isFinite(importTime);
      let syncedLogged = 0;
      let pendingLogged = 0;
      let pendingCount = 0;
      for (const tx of r.transactions ?? []) {
        const txTime = new Date(tx.createdAt).getTime();
        if (hasImport && Number.isFinite(txTime) && txTime <= importTime) {
          syncedLogged += tx.amount;
        } else {
          pendingLogged += tx.amount;
          pendingCount += 1;
        }
      }
      const trackedCost = Math.max(0, r.cost - (r.openingCost || 0));
      return {
        ...r,
        trackedCost,
        syncedLogged,
        pendingLogged,
        pendingCount,
        delta: syncedLogged - trackedCost,
      };
    });
    rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    return rows;
  }, [investments, portfolioSummary.byBroker, fxRates, baseCurrency, importedBrokerIds]);

  const hasHoldings = displayHoldings.length > 0;
  const investmentsMissingHoldingData = investments.filter(
    (tx) => !tx.instrumentSymbol || !(Number(tx.investmentUnits) > 0),
  ).length;
  const hiddenTrackedInvestments = useMemo(() => {
    const seen = new Set();
    const rows = [];
    for (const tx of investments) {
      if (!tx.instrumentSymbol || !(Number(tx.investmentUnits) > 0)) continue;
      const symbol = holdingPortfolioSymbol({ symbol: tx.instrumentSymbol });
      if (!symbol || !isPortfolioSymbolHidden(symbol) || seen.has(symbol)) continue;
      seen.add(symbol);
      rows.push({ symbol, label: tx.instrumentName || tx.instrumentSymbol });
    }
    return rows;
  }, [investments, isPortfolioSymbolHidden]);

  const restoreHiddenHoldings = useCallback(() => {
    for (const row of hiddenTrackedInvestments) {
      unhidePortfolioSymbol(row.symbol);
    }
    if (hiddenTrackedInvestments.length > 0) {
      showToast('Restored hidden holdings to Portfolio and Net Worth.', {
        variant: 'success',
        duration: 2500,
      });
    }
  }, [hiddenTrackedInvestments, showToast, unhidePortfolioSymbol]);
  const pnlIsPositive = displaySummary.totalPnL >= 0;

  function handleClearAll() {
    showDialog(
      'Clear all holdings?',
      'This removes imported holdings and manual opening positions. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear all', style: 'destructive', onPress: () => clearAll() },
      ],
    );
  }

  // Prices only change when the user taps Refresh; there is no automatic
  // refresh, and the last refreshed prices are saved across restarts.
  async function handleRefreshPrices() {
    const notify = showToast;
    if (refreshing) return;
    setRefreshing(true);
    try {
      const result = await refreshLivePrices();
      const trackedSymbols = symbolsNeedingQuotes(holdings, investments, portfolioVisibility);
      const tracked = trackedSymbols.length ? await fetchLiveQuotes(trackedSymbols) : null;
      if (tracked) mergeCachedQuotes(tracked.quotes || {});
      result.updated += tracked?.resolved || 0;
      result.failed = [
        ...(result.failed || []),
        ...(result.skipped || []),
        ...(tracked?.failed || []),
      ];
      const failedCount = result.failed?.length || 0;
      if (result.updated > 0) markPricesRefreshed(new Date().toISOString());
      if (result.updated > 0) {
        const msg = failedCount > 0
          ? `Updated ${result.updated} holding${result.updated === 1 ? '' : 's'} · ${failedCount} unresolved`
          : `Updated ${result.updated} holding${result.updated === 1 ? '' : 's'} with live prices`;
        notify(msg, { variant: 'success' });
      } else if (failedCount > 0) {
        notify(
          `Could not resolve prices for ${failedCount} symbol${failedCount === 1 ? '' : 's'}. Try again or check tickers.`,
          { variant: 'error' },
        );
      } else {
        notify('No prices returned. Try again later.', { variant: 'error' });
      }
    } catch (e) {
      notify(e?.message || 'Price refresh failed. Check network and try again.', {
        variant: 'error',
      });
    } finally {
      setRefreshing(false);
    }
  }

  // Refresh lives in the header; the ref keeps it calling the latest closure.
  const refreshPricesRef = useRef(null);
  refreshPricesRef.current = handleRefreshPrices;
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: hasHoldings
        ? () => (
          <TouchableOpacity
            onPress={() => refreshPricesRef.current?.()}
            disabled={refreshing}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Refresh live prices"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={themeColors.accent.primary} />
            ) : (
              <Text style={styles.link}>Refresh prices</Text>
            )}
          </TouchableOpacity>
        )
        : undefined,
    });
  }, [navigation, hasHoldings, refreshing, themeColors, styles.link]);

  const [showAllHoldings, setShowAllHoldings] = useState(false);
  const [checksOpen, setChecksOpen] = useState(false);
  const [detailHolding, setDetailHolding] = useState(null);
  // Re-read the open holding from the live list so edits show at once.
  const detail = useMemo(() => {
    if (!detailHolding) return null;
    return displayHoldings.find((h) => h.broker === detailHolding.broker && h.symbol === detailHolding.symbol)
      ?? detailHolding;
  }, [detailHolding, displayHoldings]);
  // Opened from a holding on Wealth › Investments: show its details at once.
  const openHolding = route?.params?.openHolding;
  useEffect(() => {
    if (!openHolding?.symbol) return;
    setDetailHolding({ broker: openHolding.broker, symbol: openHolding.symbol });
    navigation.setParams?.({ openHolding: undefined });
  }, [openHolding?.broker, openHolding?.symbol, navigation]);
  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [draftMode, setDraftMode] = useState('live');
  const [draftPrice, setDraftPrice] = useState('');

  const closeDetail = useCallback(() => {
    setDetailHolding(null);
    setEditing(false);
  }, []);

  const startEditing = useCallback(() => {
    if (!detail) return;
    const pref = getInstrumentPref(instrumentPrefs, detail.symbol);
    setDraftName(pref?.displayName ?? '');
    setDraftMode(pref?.priceMode === 'manual' ? 'manual' : 'live');
    setDraftPrice(pref?.manualPrice != null
      ? String(pref.manualPrice)
      : (Number(detail.currentPrice) > 0 ? String(Number(Number(detail.currentPrice).toFixed(2))) : ''));
    setEditing(true);
  }, [detail, instrumentPrefs]);

  const saveEditing = useCallback(() => {
    if (!detail) return;
    const price = Number(String(draftPrice).replace(/,/g, ''));
    if (draftMode === 'manual' && !(Number.isFinite(price) && price > 0)) {
      showToast('Enter a price above zero for manual pricing.', { variant: 'error' });
      return;
    }
    const pref = getInstrumentPref(instrumentPrefs, detail.symbol);
    const priceChanged = draftMode === 'manual'
      && (pref?.priceMode !== 'manual' || pref?.manualPrice !== price);
    setInstrumentPref(detail.symbol, {
      displayName: draftName.trim(),
      priceMode: draftMode,
      manualPrice: draftMode === 'manual' ? price : null,
      manualPriceAt: draftMode === 'manual'
        ? (priceChanged ? new Date().toISOString() : pref?.manualPriceAt)
        : null,
    });
    setEditing(false);
    showToast(draftMode === 'manual'
      ? 'Saved. This holding uses your price and is skipped on refresh.'
      : 'Saved. Tap Refresh prices to fetch its live price.', { variant: 'success' });
  }, [detail, draftMode, draftName, draftPrice, instrumentPrefs, setInstrumentPref, showToast]);

  const todayChange = useMemo(() => {
    let sum = 0;
    let known = 0;
    for (const h of displayHoldings) {
      const pct = Number(h.dayChangePct);
      const value = Number(h.currentValue);
      if (h.dayChangePct == null || !isFinite(pct) || !isFinite(value) || pct <= -100) continue;
      sum += value - value / (1 + pct / 100);
      known += 1;
    }
    return known > 0 ? sum : null;
  }, [displayHoldings]);

  const unpricedHoldings = useMemo(
    () => displayHoldings.filter((h) => h.priceSource === 'cost' || !(Number(h.currentPrice) > 0)),
    [displayHoldings],
  );
  const brokersToReview = reconciliation.filter((r) => reconTier(r) !== 'ok').length;

  // ---- Empty state ----
  if (!hasHoldings) {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.emptyScreen, { justifyContent: 'flex-start', paddingTop: 16 }]}
      >
        <ScreenHelpIntro
          title="Portfolio"
          subtitle="Holdings sync to Net Worth automatically."
          help={HELP_PORTFOLIO}
        />
        <VisualEmptyState
          hero
          illustration="holdings"
          icon="pie-chart"
          title="No holdings yet"
          body={hiddenTrackedInvestments.length > 0
            ? `${hiddenTrackedInvestments.length} investment${hiddenTrackedInvestments.length === 1 ? ' is' : 's are'} hidden because ${hiddenTrackedInvestments.length === 1 ? 'it was' : 'they were'} removed from Net Worth earlier. Restore below to show ${hiddenTrackedInvestments.length === 1 ? 'it' : 'them'} again.`
            : investmentsMissingHoldingData > 0
            ? `${investmentsMissingHoldingData} investment entr${investmentsMissingHoldingData === 1 ? 'y is' : 'ies are'} missing a symbol or units. Add those details to build holdings manually, or import a broker file if you prefer.`
            : 'Add investments manually or import a broker file. Both tracking methods are optional and can be used independently.'}
        >
          {hiddenTrackedInvestments.length > 0 ? (
            <TouchableOpacity
              style={styles.primaryButton}
              onPress={restoreHiddenHoldings}
            >
              <Text style={styles.primaryButtonText}>Restore hidden holdings</Text>
            </TouchableOpacity>
          ) : (
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={() => investmentsMissingHoldingData > 0
              ? navigation.navigate('InvestmentsHome')
              : openInvestmentEntry()}
          >
            <Text style={styles.primaryButtonText}>{investmentsMissingHoldingData > 0 ? 'Review investment entries' : 'Add investment manually'}</Text>
          </TouchableOpacity>
          )}
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={() => navigation.navigate('ImportHoldings')}
          >
            <Text style={styles.secondaryButtonText}>Import broker holdings</Text>
          </TouchableOpacity>
        </VisualEmptyState>
      </ScrollView>
    );
  }

  // ---- Populated state ----
  const shownHoldings = showAllHoldings ? sortedHoldings : sortedHoldings.slice(0, HOLDINGS_PREVIEW);
  const hasChecks = reconciliation.length > 0 || unpricedHoldings.length > 0;
  const checksNeedAttention = brokersToReview > 0 || unpricedHoldings.length > 0;
  const checksSummary = [
    unpricedHoldings.length > 0
      ? `${unpricedHoldings.length} holding${unpricedHoldings.length === 1 ? ' has' : 's have'} no live price`
      : null,
    brokersToReview > 0
      ? `${brokersToReview} broker${brokersToReview === 1 ? '' : 's'} to review`
      : null,
  ].filter(Boolean).join(' · ') || 'Holdings match what you logged';
  const payouts = [
    { key: 'swp', title: 'SWP payouts', data: swpIncome, hint: 'Income → Investments → SWP Payout' },
    { key: 'mis', title: 'MIS interest payouts', data: misIncome, hint: 'Income → Investments → MIS Interest Payout' },
  ];
  const renderMoneyChange = (amount) => (
    `${amount >= 0 ? '+' : '−'}${formatMoneyDisplay(Math.abs(amount), baseCurrency)}`
  );

  return (
    <>
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
    >
      {/* Summary */}
      <View style={[styles.card, styles.summaryCard]}>
        <Text style={styles.sectionLabel}>Current value</Text>
        <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {formatMoneyDisplay(displaySummary.totalValue, baseCurrency)}
        </Text>
        <View style={styles.heroPnlRow}>
          <View style={[styles.pill, { backgroundColor: pnlIsPositive ? themeColors.state.successSurface : themeColors.state.errorSurface }]}>
            <Text style={[styles.pillText, { color: pnlIsPositive ? themeColors.accent.income : themeColors.accent.expense }]}>
              {pnlIsPositive ? '▲' : '▼'} {formatMoneyDisplay(Math.abs(displaySummary.totalPnL), baseCurrency)}
              {` · ${pnlIsPositive ? '+' : '−'}${Math.abs(displaySummary.pnlPct).toFixed(2)}%`}
            </Text>
          </View>
          {todayChange != null ? (
            <Text style={styles.small}>Today {renderMoneyChange(todayChange)}</Text>
          ) : null}
        </View>
        <Text style={styles.small}>
          Invested {formatMoneyDisplay(displaySummary.totalCost, baseCurrency)} · {displaySummary.count} holding{displaySummary.count === 1 ? '' : 's'}
        </Text>
        <Text style={styles.small}>
          {pricesUpdatedAt
            ? `Last refreshed ${formatDateTime(pricesUpdatedAt)} · tap Refresh prices to update`
            : 'Prices from your last import or entry. Tap Refresh prices for live quotes.'}
        </Text>
      </View>

      {/* Per-broker tiles */}
      <View>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionLabel}>By broker</Text>
          <TouchableOpacity onPress={() => navigation.navigate('ImportHoldings')} hitSlop={8} accessibilityRole="button">
            <Text style={styles.link}>Import holdings</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.tiles}>
          {brokerCards.map((b) => (
            <View key={b.broker} style={styles.tile}>
              <Text style={styles.small} numberOfLines={1}>{brokerLabel(b.broker)}</Text>
              <Text style={styles.tileValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {formatMoneyDisplay(b.value, baseCurrency)}
              </Text>
              <Text style={[styles.tilePnl, { color: b.pnl >= 0 ? themeColors.accent.income : themeColors.accent.expense }]}>
                {renderMoneyChange(b.pnl)}
              </Text>
              <Text style={styles.small}>
                {b.count} holding{b.count === 1 ? '' : 's'}
                {b.importedAt ? ` · Imported ${formatShortDate(b.importedAt)}` : ' · Manual'}
              </Text>
            </View>
          ))}
        </View>
      </View>

      {/* Holdings list */}
      <View>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionLabel}>All holdings</Text>
          <TouchableOpacity onPress={() => openInvestmentEntry()} hitSlop={8} accessibilityRole="button" accessibilityLabel="Add investment">
            <Text style={styles.link}>Add</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.card}>
          {shownHoldings.map((h, i) => {
            const pnlPositive = (h.pnl || 0) >= 0;
            const invested = Number(h.investedValue) || 0;
            const pnlPct = invested > 0 ? ((Number(h.pnl) || 0) / invested) * 100 : null;
            const { primary: holdingLabel } = instrumentDisplayLabel(h);
            return (
              <TouchableOpacity
                key={`${h.broker}-${h.symbol}-${i}`}
                style={[styles.row, i > 0 && styles.rowDivider]}
                activeOpacity={0.7}
                onPress={() => setDetailHolding(h)}
                accessibilityRole="button"
                accessibilityLabel={`${holdingLabel} details`}
              >
                <View style={styles.flexCopy}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>{holdingLabel}</Text>
                    {String(h.source).startsWith('opening') ? <StatusBadge status="historical" /> : null}
                  </View>
                  <Text style={styles.small} numberOfLines={1}>{h.quantity} units · {brokerLabel(h.broker)}</Text>
                </View>
                <View style={styles.holdingRight}>
                  <Text style={styles.holdingValue}>{formatMoneyDisplay(h.currentValue, baseCurrency)}</Text>
                  <Text style={[styles.holdingPnl, { color: pnlPositive ? themeColors.accent.income : themeColors.accent.expense }]}>
                    {pnlPct != null
                      ? `${pnlPositive ? '+' : '−'}${Math.abs(pnlPct).toFixed(1)}%`
                      : renderMoneyChange(Number(h.pnl) || 0)}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
          {sortedHoldings.length > HOLDINGS_PREVIEW ? (
            <TouchableOpacity
              style={[styles.row, styles.rowDivider]}
              onPress={() => setShowAllHoldings((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: showAllHoldings }}
            >
              <Text style={styles.link}>
                {showAllHoldings ? 'Show fewer' : `See all ${sortedHoldings.length} holdings`}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Reconciliation: logged transactions vs holdings cost per broker. */}
      {hasChecks ? (
        <View style={styles.checks}>
          <TouchableOpacity
            style={[styles.card, styles.row]}
            onPress={() => setChecksOpen((v) => !v)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: checksOpen }}
          >
            <View style={[styles.tileIcon, { backgroundColor: checksNeedAttention ? themeColors.state.warningSurface : themeColors.state.successSurface }]}>
              <AppIcon
                name={checksNeedAttention ? 'alert-triangle' : 'check'}
                size={20}
                color={checksNeedAttention ? themeColors.state.warningSurfaceText : themeColors.accent.income}
              />
            </View>
            <View style={styles.flexCopy}>
              <Text style={styles.name}>Imported portfolio checks</Text>
              <Text style={styles.small}>{checksSummary}</Text>
            </View>
            <AppIcon name={checksOpen ? 'chevron-down' : 'chevron-right'} size={20} color={themeColors.text.muted} />
          </TouchableOpacity>

          {checksOpen ? (
            <>
              {unpricedHoldings.length > 0 ? (
                <View style={[styles.card, styles.reconCard]}>
                  <Text style={styles.name}>No live price</Text>
                  <Text style={styles.small}>
                    {unpricedHoldings.map((h) => instrumentDisplayLabel(h).primary).join(', ')}. Valued at cost until a price is found.
                  </Text>
                </View>
              ) : null}
              {reconciliation.length > 0 ? (
                <Text style={styles.small}>
                  Only brokers using imports appear here. Manual-only portfolios do not require reconciliation.
                </Text>
              ) : null}
              {reconciliation.map((r) => {
                const absDelta = Math.abs(r.delta);
                const tier = reconTier(r);
                const pendingSync = tier === 'ok' && r.pendingCount > 0;
                const tint = tier === 'ok'    ? themeColors.accent.income
                           : tier === 'warn'  ? themeColors.state.warningSurfaceText
                           : themeColors.accent.expense;
                return (
                  <View key={r.broker} style={[styles.card, styles.reconCard]}>
                    <View style={styles.reconHead}>
                      <Text style={[styles.name, styles.flexCopy]} numberOfLines={1}>{brokerLabel(r.broker)}</Text>
                      <StatusBadge status={pendingSync ? 'pending_sync' : tier === 'ok' ? 'reconciled' : 'needs_review'} />
                    </View>
                    <Text style={styles.small}>
                      {pendingSync
                        ? `${r.pendingCount} investment transaction${r.pendingCount === 1 ? '' : 's'} added after the last holdings import.`
                        : tier === 'ok'
                          ? `Matched against holdings imported ${formatDate(r.importedAt) || 'recently'}.`
                          : `This difference remains within transactions dated on or before the latest holdings import${r.importedAt ? ` (${formatDate(r.importedAt)})` : ''}.`}
                    </Text>
                    <View style={styles.reconRow}>
                      <Text style={styles.reconLabel}>Logged total</Text>
                      <Text style={styles.reconValue}>
                        {formatMoney(r.logged)}
                        {r.loggedCount > 0
                          ? `  ·  ${r.loggedCount} tx`
                          : '  ·  no transactions'}
                      </Text>
                    </View>
                    {r.pendingCount > 0 && (
                      <View style={styles.reconRow}>
                        <Text style={styles.reconLabel}>Awaiting import</Text>
                        <Text style={styles.reconValue}>{formatMoney(r.pendingLogged)} · {r.pendingCount} tx</Text>
                      </View>
                    )}
                    <View style={styles.reconRow}>
                      <Text style={styles.reconLabel}>Post-tracking cost</Text>
                      <Text style={styles.reconValue}>
                        {r.holdingCount > 0
                          ? `${formatMoney(r.trackedCost)}  ·  ${r.holdingCount} holding${r.holdingCount === 1 ? '' : 's'}`
                          : 'no holdings imported'}
                      </Text>
                    </View>
                    {r.openingCost > 0 ? (
                      <View style={styles.reconRow}>
                        <Text style={styles.reconLabel}>Opening cost</Text>
                        <Text style={styles.reconValue}>{formatMoney(r.openingCost)} · Historical</Text>
                      </View>
                    ) : null}
                    {absDelta >= 1 && (
                      <View style={styles.reconRow}>
                        <Text style={styles.reconLabel}>Gap</Text>
                        <Text style={[styles.reconValue, { color: tint, fontWeight: '700' }]}>
                          {r.delta >= 0 ? '+' : '−'}{formatMoney(absDelta)}
                          {' '}
                          <Text style={styles.reconHint}>
                            ({r.delta >= 0 ? 'logged more than holdings' : 'logged less than holdings'})
                          </Text>
                        </Text>
                      </View>
                    )}
                    {r.pendingCount > 0 && (
                      <TouchableOpacity
                        onPress={() => navigation.navigate('ImportHoldings')}
                        style={styles.reconAction}
                        accessibilityRole="button"
                        accessibilityLabel={`Import latest holdings for ${brokerLabel(r.broker)}`}
                      >
                        <AppIcon name="download" size={14} color={themeColors.accent.primary} strokeWidth={2.4} />
                        <Text style={styles.reconActionText}>Import latest holdings</Text>
                      </TouchableOpacity>
                    )}
                    {(r.delta < -0.01 || (r.loggedCount === 0 && r.holdingCount > 0)) && (
                      <TouchableOpacity
                        onPress={() => logMissingInvestment(r.broker)}
                        style={styles.reconAction}
                        accessibilityRole="button"
                        accessibilityLabel={`Log missing investment for ${brokerLabel(r.broker)}`}
                      >
                        <AppIcon name="plus" size={14} color={themeColors.accent.primary} strokeWidth={2.4} />
                        <Text style={styles.reconActionText}>Log missing investment</Text>
                      </TouchableOpacity>
                    )}
                    {!pendingSync && tier !== 'ok' && (
                      <TouchableOpacity
                        onPress={() => navigation.navigate('InvestmentsHome')}
                        style={styles.reconAction}
                        accessibilityRole="button"
                        accessibilityLabel={`Review investment transactions for ${brokerLabel(r.broker)}`}
                      >
                        <AppIcon name="search" size={14} color={themeColors.accent.primary} strokeWidth={2.4} />
                        <Text style={styles.reconActionText}>Review transactions</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                );
              })}
            </>
          ) : null}
        </View>
      ) : null}

      {/* Actual payouts. Log them as Income → Investments; do not use negative
          investment entries because investments represent cash contributed. */}
      <View>
        <Text style={[styles.sectionLabel, styles.labelGap]}>Payouts this month</Text>
        <View style={styles.card}>
          {payouts.map((p, i) => (
            <View key={p.key} style={[styles.row, i > 0 && styles.rowDivider]}>
              <View style={styles.flexCopy}>
                <Text style={styles.name}>{p.title}</Text>
                <Text style={styles.small}>
                  {p.data.thisMonth > 0
                    ? `${p.data.count} logged · 6-month average ${formatMoneyDisplay(p.data.monthlyAverage, baseCurrency)}`
                    : `Log actual payouts as ${p.hint}`}
                </Text>
              </View>
              <Text style={styles.holdingValue}>{formatMoneyDisplay(p.data.thisMonth, baseCurrency)}</Text>
            </View>
          ))}
        </View>
      </View>

      <TouchableOpacity style={styles.clearAll} onPress={handleClearAll} accessibilityRole="button">
        <Text style={styles.clearAllText}>Clear all holdings</Text>
      </TouchableOpacity>

      <ScreenHelpIntro
        title="About this page"
        subtitle="Market value of stocks and MFs — cash already left via investment logs. Live prices are delayed Yahoo quotes."
        help={HELP_PORTFOLIO}
      />
    </ScrollView>

    {detail ? (
      <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={closeDetail}>
        <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={styles.sheetBackdrop} onPress={closeDetail} accessibilityRole="button" accessibilityLabel="Close" />
          <View style={[styles.sheet, sheetPad]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle} numberOfLines={2}>{instrumentDisplayLabel(detail).primary}</Text>
            <Text style={[styles.small, styles.sheetSub]}>
              {[instrumentDisplayLabel(detail).secondary, brokerLabel(detail.broker)].filter(Boolean).join(' · ')}
            </Text>
            {editing ? (
              <View style={styles.editor}>
                <Text style={styles.fieldLabel}>Display name</Text>
                <TextInput
                  style={styles.input}
                  value={draftName}
                  onChangeText={setDraftName}
                  placeholder={detail.sourceName || detail.name || detail.symbol}
                  placeholderTextColor={themeColors.text.muted}
                  accessibilityLabel="Display name"
                  returnKeyType="done"
                />
                <Text style={styles.small}>
                  {`Leave empty to use the name from ${detail.source === 'transactions' ? 'your entry' : 'Yahoo Finance or the import'}.`}
                </Text>

                <Text style={[styles.fieldLabel, styles.fieldGap]}>Price source</Text>
                <View style={styles.segment} accessibilityRole="radiogroup">
                  {[
                    { id: 'live', label: 'Live', hint: 'Yahoo / AMFI' },
                    { id: 'manual', label: 'Manual', hint: 'Your price' },
                  ].map((opt) => {
                    const on = draftMode === opt.id;
                    return (
                      <TouchableOpacity
                        key={opt.id}
                        style={[styles.segmentItem, on && styles.segmentItemOn]}
                        onPress={() => setDraftMode(opt.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                      >
                        <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{opt.label}</Text>
                        <Text style={[styles.segmentHint, on && styles.segmentTextOn]}>{opt.hint}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {draftMode === 'manual' ? (
                  <>
                    <Text style={[styles.fieldLabel, styles.fieldGap]}>Price per unit (₹)</Text>
                    <TextInput
                      style={styles.input}
                      value={draftPrice}
                      onChangeText={setDraftPrice}
                      keyboardType="decimal-pad"
                      placeholder="0.00"
                      placeholderTextColor={themeColors.text.muted}
                      accessibilityLabel="Manual price per unit"
                    />
                    <Text style={styles.small}>Refresh prices skips this holding. Update the price here whenever you like.</Text>
                  </>
                ) : null}
                <View style={styles.editActions}>
                  <View style={styles.flexCopy}>
                    <AppButton label="Cancel" variant="secondary" onPress={() => setEditing(false)} />
                  </View>
                  <View style={styles.flexCopy}>
                    <AppButton label="Save" onPress={saveEditing} />
                  </View>
                </View>
              </View>
            ) : (
              <>
                {[
                  ['Units', String(detail.quantity)],
                  ['Current price', formatPrice(detail.currentPrice)],
                  ['Price source', detail.priceSource === 'manual'
                    ? `Manual${detail.priceUpdatedAt ? ` · set ${formatDateTime(detail.priceUpdatedAt)}` : ''}`
                    : detail.priceSource === 'cost'
                      ? 'Live · not priced yet (shown at cost)'
                      : `Live${pricesUpdatedAt ? ` · refreshed ${formatDateTime(pricesUpdatedAt)}` : ''}`],
                  ['Avg buy', formatPrice(detail.avgCost)],
                  ['Invested', formatMoney(detail.investedValue)],
                  ['Current value', formatMoney(detail.currentValue)],
                  ['Gain or loss', `${(detail.pnl || 0) >= 0 ? '+' : '−'}${formatMoney(Math.abs(detail.pnl || 0))}`],
                  ...(detail.dayChangePct != null
                    ? [['Today', `${detail.dayChangePct >= 0 ? '+' : ''}${Number(detail.dayChangePct).toFixed(2)}%`]]
                    : []),
                ].map(([label, value]) => (
                  <View key={label} style={styles.reconRow}>
                    <Text style={styles.reconLabel}>{label}</Text>
                    <Text style={styles.reconValue}>{value}</Text>
                  </View>
                ))}
                <View style={[styles.sheetAction, styles.editActions]}>
                  <View style={styles.flexCopy}>
                    <AppButton label="Edit name & price" variant="secondary" onPress={startEditing} />
                  </View>
                  <View style={styles.flexCopy}>
                    <AppButton
                      label="Fundamentals"
                      onPress={() => {
                        const { symbol } = detail;
                        closeDetail();
                        navigation.navigate('FundamentalAnalysis', { symbol });
                      }}
                    />
                  </View>
                </View>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    ) : null}
    </>
  );
}

const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingTop: 4, paddingBottom: 40, gap: 16 },
  flexCopy:  { flex: 1, minWidth: 0 },

  // ---- Empty state ----
  emptyScreen: {
    flexGrow: 1,
    backgroundColor: c.bg.canvas,
    padding: 16,
    paddingBottom: 40,
  },

  // ---- Shared ----
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 },
  labelGap: { marginBottom: 8 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary, flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tileIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },

  // ---- Summary ----
  summaryCard: { padding: 16, gap: 12 },
  heroValue: { fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: -1, color: c.text.primary, fontVariant: ['tabular-nums'] },
  heroPnlRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },

  // ---- Broker tiles ----
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: {
    flexGrow: 1,
    flexBasis: '45%',
    minWidth: 0,
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  tileValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary, marginTop: 2, fontVariant: ['tabular-nums'] },
  tilePnl: { fontSize: 12.5, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },

  // ---- Holdings ----
  holdingRight: { alignItems: 'flex-end' },
  holdingValue: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  holdingPnl:   { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  // ---- Reconciliation (per-broker: logged vs holdings cost) ----
  checks: { gap: 10 },
  reconCard: { padding: 14, gap: 4 },
  reconHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 2 },
  reconRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    marginTop: 4, alignItems: 'baseline', gap: 12,
  },
  reconLabel: { fontSize: 12.5, color: c.text.secondary },
  reconValue: { fontSize: 13, color: c.text.primary, fontWeight: '600', flexShrink: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  reconHint:  { fontSize: 12, color: c.text.secondary, fontWeight: '500' },
  reconAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 8,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: c.accent.primarySoft,
  },
  reconActionText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  // ---- Clear / buttons ----
  clearAll: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12 },
  clearAllText: { color: c.state.errorText, fontSize: 13, fontWeight: '600' },
  primaryButton: {
    backgroundColor: c.accent.primary,
    borderRadius: 16,
    minHeight: 54,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    alignSelf: 'stretch',
  },
  primaryButtonText: { color: c.text.inverse, fontSize: 15, fontWeight: '700' },
  secondaryButton: {
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 16,
    minHeight: 54,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 10,
    alignSelf: 'stretch',
  },
  secondaryButtonText: { color: c.text.primary, fontSize: 15, fontWeight: '700' },

  // ---- Holding details sheet ----
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheetBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg.scrim },
  sheet: {
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle, marginBottom: 14 },
  sheetTitle: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  sheetSub: { marginTop: 2, marginBottom: 10 },
  sheetAction: { marginTop: 16 },

  // ---- Name & price editor ----
  editor: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '700', color: c.text.secondary },
  fieldGap: { marginTop: 10 },
  input: {
    minHeight: 48,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.canvas,
    paddingHorizontal: 14,
    fontSize: 15,
    color: c.text.primary,
  },
  segment: { flexDirection: 'row', gap: 8 },
  segmentItem: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
  },
  segmentItemOn: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  segmentText: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  segmentHint: { fontSize: 11.5, color: c.text.secondary },
  segmentTextOn: { color: c.accent.primary },
  editActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
