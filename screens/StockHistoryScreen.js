// ----------------------------------------------------------------------------
// StockHistoryScreen — daily price history chart + table for any symbol.
// Uses Yahoo Finance via lib/fundamentals.js (same as Fundamentals).
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import { ChangePill, exchangeOf } from '../components/MarketQuoteRow';
import StockPriceChart from '../components/StockPriceChart';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import {
  baseSymbol,
  fetchPriceHistory,
  formatMoney,
  searchSymbols,
} from '../lib/fundamentals';

const QUICK = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ITC', 'SBIN'];
const HISTORY_RANGES = [
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
  { id: '6mo', label: '6M' },
  { id: '1y', label: '1Y' },
  { id: '2y', label: '2Y' },
  { id: '5y', label: '5Y' },
];
const TABLE_LIMIT = 90;

function formatRowDate(date) {
  try {
    return date.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '—';
  }
}

function formatOhlc(n, currency) {
  if (n == null || !isFinite(n)) return '—';
  return formatMoney(n, currency);
}

export default function StockHistoryScreen({ route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { holdings } = usePortfolio();
  const initialSymbol = route?.params?.symbol ?? '';

  const [query, setQuery] = useState(initialSymbol);
  const [resolvedSymbol, setResolvedSymbol] = useState(initialSymbol);
  const [chartRange, setChartRange] = useState('1y');
  const [points, setPoints] = useState([]);
  const [currency, setCurrency] = useState('INR');
  const [loading, setLoading] = useState(false);
  const [chartError, setChartError] = useState(null);
  const [lookupError, setLookupError] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  // Company name, known only when the stock was picked from the suggestions.
  const [stockName, setStockName] = useState(null);
  const [tableOpen, setTableOpen] = useState(false);

  const reqId = useRef(0);
  const searchTimer = useRef(null);
  // Window minus the screen gutter and the card padding, 16 on each side.
  const chartWidth = Dimensions.get('window').width - 64;

  // After a load the box shows the bare symbol while resolvedSymbol keeps the
  // exchange suffix; either spelling means "already loaded".
  const isLoadedQuery = useCallback((q) => {
    const typed = q.trim().toUpperCase();
    return typed === resolvedSymbol.toUpperCase() || typed === baseSymbol(resolvedSymbol);
  }, [resolvedSymbol]);

  const holdingSymbols = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const h of holdings ?? []) {
      const sym = baseSymbol(h.symbol);
      if (!sym || seen.has(sym)) continue;
      seen.add(sym);
      out.push(sym);
    }
    return out.slice(0, 8);
  }, [holdings]);

  const loadHistory = useCallback((symbol, name = null) => {
    const s = String(symbol || '').trim();
    if (!s) {
      setLookupError('Enter a stock symbol.');
      return;
    }
    Keyboard.dismiss();
    setSuggestions([]);
    setLookupError(null);
    setStockName(name);
    setQuery(s.toUpperCase());
    setResolvedSymbol(s.toUpperCase());
  }, []);

  useEffect(() => {
    if (!resolvedSymbol) return undefined;
    let cancelled = false;
    const id = ++reqId.current;
    (async () => {
      setLoading(true);
      setChartError(null);
      setLookupError(null);
      try {
        const interval = chartRange === '5y' || chartRange === '2y' ? '1wk' : '1d';
        const hist = await fetchPriceHistory(resolvedSymbol, { range: chartRange, interval });
        if (cancelled || id !== reqId.current) return;
        setResolvedSymbol(hist.symbol || resolvedSymbol);
        setQuery(baseSymbol(hist.symbol || resolvedSymbol));
        setPoints(hist.points);
        setCurrency(hist.currency || 'INR');
      } catch (e) {
        if (cancelled || id !== reqId.current) return;
        setPoints([]);
        setChartError(null);
        setLookupError(e?.message || 'Could not load price history.');
      } finally {
        if (!cancelled && id === reqId.current) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [resolvedSymbol, chartRange]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = query.trim();
    if (q.length < 2 || isLoadedQuery(q)) {
      setSuggestions([]);
      return undefined;
    }
    searchTimer.current = setTimeout(async () => {
      setSearching(true);
      try {
        setSuggestions(await searchSymbols(q));
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [query, isLoadedQuery]);

  const tableRows = useMemo(() => {
    const sorted = [...points].sort((a, b) => b.at - a.at);
    return sorted.slice(0, TABLE_LIMIT).map((row, index, arr) => {
      const prev = arr[index + 1];
      const changePct = prev?.close
        ? ((row.close - prev.close) / prev.close) * 100
        : null;
      return { ...row, changePct };
    });
  }, [points]);

  const rangeSummary = useMemo(() => {
    if (points.length < 2) return null;
    const first = points[0].close;
    const last = points[points.length - 1].close;
    const pct = first ? ((last - first) / first) * 100 : null;
    return { first, last, pct };
  }, [points]);

  const rangeOhlc = useMemo(() => {
    if (!points.length) return null;
    const sorted = [...points].sort((a, b) => a.at - b.at);
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    let high = -Infinity;
    let low = Infinity;
    for (const p of sorted) {
      if (p.high > high) high = p.high;
      if (p.low < low) low = p.low;
    }
    if (!isFinite(high) || !isFinite(low)) return null;
    return {
      open: first.open ?? first.close,
      high,
      low,
      close: last.close,
    };
  }, [points]);

  const activeRangeLabel = HISTORY_RANGES.find((r) => r.id === chartRange)?.label ?? chartRange;

  // Average cost across every broker holding this stock. Left out when the
  // holding is in another currency, since it wouldn't compare with this chart.
  const averageCost = useMemo(() => {
    const base = baseSymbol(resolvedSymbol);
    if (!base) return null;
    let quantity = 0;
    let cost = 0;
    for (const h of holdings ?? []) {
      if (baseSymbol(h.symbol) !== base) continue;
      if (h.currency && String(h.currency).toUpperCase() !== String(currency).toUpperCase()) continue;
      const qty = Number(h.quantity) || 0;
      quantity += qty;
      cost += qty * (Number(h.avgCost) || 0);
    }
    return quantity > 0 && cost > 0 ? cost / quantity : null;
  }, [holdings, resolvedSymbol, currency]);

  const exchange = exchangeOf(resolvedSymbol);
  const pendingLookup = query.trim().length > 0 && !isLoadedQuery(query);

  return (
    <KeyboardSafeView style={{ flex: 1 }}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.searchBox}>
          <AppIcon name="search" size={20} color={colors.text.muted} strokeWidth={2} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setLookupError(null);
            }}
            placeholder="Symbol (RELIANCE, TCS, AAPL…)"
            placeholderTextColor={colors.text.muted}
            autoCapitalize="characters"
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => loadHistory(query)}
          />
          {loading ? <ActivityIndicator color={colors.accent.primary} size="small" /> : null}
          {pendingLookup && !loading ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Load this symbol"
              onPress={() => loadHistory(query)}
              hitSlop={8}
            >
              <Text style={styles.link}>Load</Text>
            </TouchableOpacity>
          ) : null}
          {query ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => {
                setQuery('');
                setResolvedSymbol('');
                setStockName(null);
                setPoints([]);
                setLookupError(null);
                setSuggestions([]);
              }}
              hitSlop={8}
            >
              <AppIcon name="x" size={16} color={colors.text.muted} strokeWidth={2} />
            </TouchableOpacity>
          ) : null}
        </View>

        {lookupError ? <Text style={styles.errorText}>{lookupError}</Text> : null}

        {suggestions.length > 0 && (
          <View style={styles.card}>
            {searching ? <Text style={styles.suggestHint}>Searching…</Text> : null}
            {suggestions.map((s, index) => (
              <TouchableOpacity
                key={s.symbol}
                style={[styles.suggestRow, index > 0 && styles.divider]}
                onPress={() => loadHistory(s.symbol, s.name)}
              >
                <Text style={styles.suggestSymbol}>{s.symbol}</Text>
                <Text style={styles.small} numberOfLines={1}>{s.name}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {holdingSymbols.length > 0 && (
          <SymbolChips
            label="From your portfolio"
            symbols={holdingSymbols}
            activeSymbol={baseSymbol(resolvedSymbol)}
            onPick={loadHistory}
          />
        )}

        {resolvedSymbol ? (
          <>
            <View style={[styles.card, styles.chartCard]}>
              <View>
                <Text style={styles.stockName} numberOfLines={1}>{stockName || baseSymbol(resolvedSymbol)}</Text>
                <Text style={styles.small}>
                  {stockName
                    ? [exchange, baseSymbol(resolvedSymbol)].filter(Boolean).join(' · ')
                    : exchange || resolvedSymbol}
                </Text>
              </View>
              {rangeSummary ? (
                <View style={styles.priceRow}>
                  <Text style={styles.price} numberOfLines={1} adjustsFontSizeToFit>
                    {formatMoney(rangeSummary.last, currency)}
                  </Text>
                  {rangeSummary.pct != null && (
                    <ChangePill
                      pct={rangeSummary.pct}
                      label={`${rangeSummary.pct >= 0 ? '▲' : '▼'} ${Math.abs(rangeSummary.pct).toFixed(1)}% in ${activeRangeLabel}`}
                    />
                  )}
                </View>
              ) : null}
              <StockPriceChart
                points={points}
                currency={currency}
                width={chartWidth}
                loading={loading}
                error={chartError}
                rangeId={chartRange}
                onRangeChange={setChartRange}
                ranges={HISTORY_RANGES}
                showSummary={false}
              />
            </View>

            {rangeOhlc ? (
              <View style={styles.statGrid}>
                <StatTile label={`${activeRangeLabel} high`} value={formatOhlc(rangeOhlc.high, currency)} styles={styles} />
                <StatTile label={`${activeRangeLabel} low`} value={formatOhlc(rangeOhlc.low, currency)} styles={styles} />
                <StatTile label="Start of period" value={formatOhlc(rangeSummary?.first, currency)} styles={styles} />
                {averageCost != null ? (
                  <StatTile label="Your average cost" value={formatOhlc(averageCost, currency)} styles={styles} />
                ) : (
                  <StatTile label="Open of period" value={formatOhlc(rangeOhlc.open, currency)} styles={styles} />
                )}
              </View>
            ) : null}

            {tableRows.length > 0 && (
              <View style={styles.card}>
                <TouchableOpacity
                  style={styles.tableToggle}
                  onPress={() => setTableOpen((v) => !v)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: tableOpen }}
                >
                  <View style={styles.tableToggleText}>
                    <Text style={styles.tableTitle}>Historic OHLC</Text>
                    <Text style={styles.small}>Open, high, low and close for each period</Text>
                  </View>
                  <AppIcon name={tableOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.muted} strokeWidth={2} />
                </TouchableOpacity>
                {tableOpen ? (
                  <View style={styles.tableBody}>
                    <Text style={styles.tableHint}>
                      Newest first · swipe for all columns · up to {TABLE_LIMIT} rows
                    </Text>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                      <View style={styles.tableWrap}>
                        <View style={styles.tableHead}>
                          <Text style={[styles.tableHeadCell, styles.colDateWide]}>Date</Text>
                          <Text style={[styles.tableHeadCell, styles.colOhlc]}>Open</Text>
                          <Text style={[styles.tableHeadCell, styles.colOhlc]}>High</Text>
                          <Text style={[styles.tableHeadCell, styles.colOhlc]}>Low</Text>
                          <Text style={[styles.tableHeadCell, styles.colOhlc]}>Close</Text>
                          <Text style={[styles.tableHeadCell, styles.colChangeWide]}>Chg</Text>
                        </View>
                        {tableRows.map((row) => {
                          const up = row.changePct == null || row.changePct >= 0;
                          return (
                            <View key={row.at.toISOString()} style={styles.tableRow}>
                              <Text style={[styles.tableCell, styles.colDateWide]}>
                                {formatRowDate(row.at)}
                              </Text>
                              <Text style={[styles.tableCell, styles.colOhlc]}>
                                {formatOhlc(row.open, currency)}
                              </Text>
                              <Text style={[styles.tableCell, styles.colOhlc, styles.colHigh]}>
                                {formatOhlc(row.high, currency)}
                              </Text>
                              <Text style={[styles.tableCell, styles.colOhlc, styles.colLow]}>
                                {formatOhlc(row.low, currency)}
                              </Text>
                              <Text style={[styles.tableCell, styles.colOhlc]}>
                                {formatOhlc(row.close, currency)}
                              </Text>
                              <Text style={[
                                styles.tableCell,
                                styles.colChangeWide,
                                { color: row.changePct == null ? colors.text.muted : up ? colors.accent.income : colors.accent.expense },
                              ]}
                              >
                                {row.changePct == null
                                  ? '—'
                                  : `${row.changePct >= 0 ? '+' : ''}${row.changePct.toFixed(2)}%`}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            )}
          </>
        ) : !loading && !lookupError ? (
          <>
            <SymbolChips label="Popular" symbols={QUICK} activeSymbol={null} onPick={loadHistory} />
            <View style={styles.empty}>
              <AppIcon name="bar-chart-2" size={40} color={colors.text.muted} strokeWidth={1.6} />
              <Text style={styles.emptyTitle}>Look up a symbol</Text>
              <Text style={[styles.small, styles.emptySub]}>
                Enter a ticker above to see the price chart and daily history.
              </Text>
            </View>
          </>
        ) : null}

        <View style={styles.noteRow}>
          <Text style={[styles.small, styles.note]}>Delayed prices from Yahoo Finance, for research only.</Text>
          <HelpSheet
            title="Price history"
            summary="Historic OHLC for Indian and global tickers."
            items={[
              'Try RELIANCE or TCS for NSE; .NS is added automatically.',
              'Historic OHLC shows Open, High, Low, Close for each period.',
              'Long ranges (2Y, 5Y) use weekly candles.',
              'Start of period is the first close in the range; the percentage change is measured from it.',
              'Data may be delayed — for research only.',
            ]}
          />
        </View>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function SymbolChips({ label, symbols, activeSymbol, onPick }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {symbols.map((sym) => {
          const active = sym === activeSymbol;
          return (
            <TouchableOpacity
              key={sym}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onPick(sym)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{sym}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function StatTile({ label, value, styles }) {
  return (
    <View style={styles.statTile}>
      <Text style={styles.small}>{label}</Text>
      <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 16 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  searchBox: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontSize: 16, color: c.text.primary, fontWeight: '600' },
  errorText: { color: c.state.errorText, fontSize: 13, fontWeight: '600' },
  suggestHint: { fontSize: 12.5, color: c.text.muted, paddingVertical: 8, paddingHorizontal: 14 },
  suggestRow: { paddingHorizontal: 14, paddingVertical: 10 },
  suggestSymbol: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextActive: { fontWeight: '700', color: c.accent.primary },
  chartCard: { padding: 16, gap: 12 },
  stockName: { fontSize: 17, fontWeight: '700', color: c.text.primary },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  price: {
    flexShrink: 1,
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    color: c.text.primary,
    fontVariant: ['tabular-nums'],
  },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statTile: {
    width: '47%',
    flexGrow: 1,
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.36,
    color: c.text.primary,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },
  tableToggle: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  tableToggleText: { flex: 1, minWidth: 0 },
  tableTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  tableBody: { paddingHorizontal: 14, paddingBottom: 14 },
  tableHint: { fontSize: 12.5, color: c.text.muted, marginBottom: 10 },
  tableHead: {
    flexDirection: 'row',
    paddingBottom: 4,
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
  },
  tableWrap: { minWidth: 560 },
  tableHeadCell: {
    fontSize: 11,
    fontWeight: '700',
    color: c.text.muted,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  tableRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
    alignItems: 'center',
  },
  tableCell: { fontSize: 12, fontWeight: '600', color: c.text.primary, fontVariant: ['tabular-nums'] },
  colDateWide: { width: 108 },
  colOhlc: { width: 88, textAlign: 'right' },
  colHigh: { color: c.accent.income },
  colLow: { color: c.accent.expense },
  colChangeWide: { width: 56, textAlign: 'right' },
  empty: { alignItems: 'center', paddingVertical: 32, gap: 8 },
  emptyTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  emptySub: { textAlign: 'center', paddingHorizontal: 20 },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  note: { flex: 1 },
});
