import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import HelpSheet from '../components/HelpSheet';
import MarketQuoteRow, { exchangeOf, formatIndexLevel, formatStockPrice } from '../components/MarketQuoteRow';
import SegmentedControl from '../components/SegmentedControl';
import { useThemedStyles } from '../contexts/ThemeContext';
import { fetchIndianMarketBoard } from '../lib/fundamentals';
import { friendlyMarketError } from '../lib/marketError';

const CAP_SEGMENTS = [
  { key: 'large', label: 'Large Cap' },
  { key: 'mid', label: 'Mid Cap' },
  { key: 'small', label: 'Small Cap' },
];
const CAP_HELP = 'Market cap bands: Large ₹20,000 Cr and above, Mid ₹5,000–20,000 Cr, Small below ₹5,000 Cr.';

const marketCap = (value) => (value
  ? `₹${(Number(value) / 10_000_000).toLocaleString('en-IN', { maximumFractionDigits: 0 })} Cr`
  : null);

const moverDetail = (row) => [
  exchangeOf(row.symbol),
  row.symbol.replace(/\.(NS|BO)$/i, ''),
  marketCap(row.marketCap),
].filter(Boolean).join(' · ');

const BOARD_META = {
  indices: {
    title: 'Nifty indices',
    helpTitle: 'Nifty indices',
    summary: 'Major Nifty index levels and today’s percentage change.',
    items: ['Values are delayed Yahoo Finance quotes.', 'Use as a market snapshot, not a trading feed.'],
    empty: 'Index quotes are unavailable right now.',
  },
  gainers: {
    title: 'Top gainers',
    helpTitle: 'Top gainers',
    summary: 'The top 15 Indian stocks rising the most today.',
    items: ['NSE and BSE listings may both appear.', 'Tap a stock to open fundamentals.', 'Special series such as rights issues are filtered out.', CAP_HELP],
    empty: 'No gainers are available right now.',
  },
  losers: {
    title: 'Top losers',
    helpTitle: 'Top losers',
    summary: 'The top 15 Indian stocks falling the most today.',
    items: ['NSE and BSE listings may both appear.', 'Tap a stock to open fundamentals.', 'Special series such as rights issues are filtered out.', CAP_HELP],
    empty: 'No losers are available right now.',
  },
};

export default function MarketBoardScreen({ route, navigation }) {
  const resolvedBoard = useMemo(() => {
    if (route?.params?.board) return route.params.board;
    if (route?.name === 'MarketIndices') return 'indices';
    if (route?.name === 'MarketLosers') return 'losers';
    return 'gainers';
  }, [route?.params?.board, route?.name]);

  const meta = BOARD_META[resolvedBoard] || BOARD_META.gainers;
  const styles = useThemedStyles(makeStyles);
  const [rows, setRows] = useState([]);
  const [fetchedAt, setFetchedAt] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [segment, setSegment] = useState('large');
  // Guards against a slow response from a previous board/segment landing
  // after a newer one (e.g. tapping segments quickly), and against setting
  // state after the screen has been navigated away from mid-fetch.
  const reqId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchIndianMarketBoard(
        resolvedBoard,
        resolvedBoard === 'indices' ? {} : { segment },
      );
      if (id !== reqId.current) return;
      setRows(result.rows || []);
      setFetchedAt(result.fetchedAt);
    } catch (e) {
      if (id !== reqId.current) return;
      setError(friendlyMarketError(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, [resolvedBoard, segment]);

  useEffect(() => {
    refresh();
    return () => { reqId.current += 1; };
  }, [refresh]);

  const isIndices = resolvedBoard === 'indices';

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {!isIndices ? (
        <SegmentedControl options={CAP_SEGMENTS} value={segment} onChange={setSegment} />
      ) : null}

      {loading && !fetchedAt ? (
        <View style={styles.loading}>
          <ActivityIndicator color={styles.accent.color} />
          <Text style={styles.muted}>Loading market data…</Text>
        </View>
      ) : null}

      {error ? (
        <View style={styles.error}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={refresh} accessibilityRole="button">
            <Text style={styles.retry}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {!error && fetchedAt ? (
        rows.length === 0 ? (
          <Text style={styles.muted}>{meta.empty}</Text>
        ) : (
          <View style={styles.card}>
            {rows.map((row, index) => (isIndices ? (
              <MarketQuoteRow
                key={row.symbol}
                first={index === 0}
                name={row.name}
                price={formatIndexLevel(row.price)}
                changePct={row.changePct}
              />
            ) : (
              <MarketQuoteRow
                key={row.symbol}
                first={index === 0}
                name={row.name}
                detail={moverDetail(row)}
                price={formatStockPrice(row.price)}
                changePct={row.changePct}
                onPress={() => navigation.navigate('FundamentalAnalysis', { symbol: row.symbol })}
                accessibilityLabel={`Open ${row.name} fundamentals`}
              />
            )))}
          </View>
        )
      ) : null}

      <View style={styles.noteRow}>
        <Text style={[styles.muted, styles.note]}>
          {fetchedAt ? `Updated ${new Date(fetchedAt).toLocaleString()}` : 'Delayed prices from Yahoo Finance.'}
        </Text>
        <HelpSheet title={meta.helpTitle} summary={meta.summary} items={meta.items} />
        <TouchableOpacity
          onPress={refresh}
          hitSlop={8}
          style={styles.refresh}
          accessibilityRole="button"
          accessibilityLabel={`Refresh ${meta.title}`}
        >
          <Text style={styles.link}>Refresh</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 16 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  loading: { paddingVertical: 40, alignItems: 'center', gap: 12 },
  muted: { color: c.text.secondary, fontSize: 12.5, lineHeight: 17 },
  error: { padding: 16, borderRadius: 18, backgroundColor: c.state.errorSurface },
  errorText: { color: c.state.errorText, fontSize: 13, lineHeight: 19 },
  retry: { color: c.accent.primary, fontWeight: '800', marginTop: 10 },
  accent: { color: c.accent.primary },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  note: { flex: 1 },
  refresh: { marginLeft: 10 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
