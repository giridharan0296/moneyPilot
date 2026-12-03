import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import MarketQuoteRow, { exchangeOf, formatChange, formatIndexLevel, formatStockPrice } from '../components/MarketQuoteRow';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { fetchIndianMarketOverview } from '../lib/fundamentals';
import { friendlyMarketError } from '../lib/marketError';

const INDEX_TILES = 3;
const GAINER_ROWS = 3;
const LOSER_ROWS = 2;

export default function StockMarketScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [market, setMarket] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  // Guards against a slow response landing after a newer refresh, and against
  // setting state after the screen has been navigated away from mid-fetch.
  const reqId = useRef(0);

  const refresh = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchIndianMarketOverview();
      if (id !== reqId.current) return;
      setMarket(result);
    } catch (e) {
      if (id !== reqId.current) return;
      setError(friendlyMarketError(e));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
    return () => { reqId.current += 1; };
  }, [refresh]);

  const openFundamentals = (symbol) => navigation.navigate(
    'FundamentalAnalysis',
    symbol ? { symbol } : undefined,
  );
  const indices = (market?.indices ?? []).slice(0, INDEX_TILES);
  const gainers = (market?.gainers ?? []).slice(0, GAINER_ROWS);
  const losers = (market?.losers ?? []).slice(0, LOSER_ROWS);

  const renderMovers = (rows) => (
    <View style={styles.card}>
      {rows.map((row, index) => (
        <MarketQuoteRow
          key={row.symbol}
          first={index === 0}
          name={row.name}
          detail={exchangeOf(row.symbol)}
          price={formatStockPrice(row.price)}
          changePct={row.changePct}
          onPress={() => openFundamentals(row.symbol)}
          accessibilityLabel={`Open ${row.name} fundamentals`}
        />
      ))}
    </View>
  );

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
    >
      <TouchableOpacity
        style={styles.lookup}
        onPress={() => openFundamentals()}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel="Look up a stock"
      >
        <AppIcon name="search" size={20} color={colors.accent.transfer} strokeWidth={2} />
        <Text style={styles.lookupText}>Look up a stock</Text>
      </TouchableOpacity>

      {loading && !market ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.accent.primary} />
          <Text style={styles.small}>Loading market data…</Text>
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

      {indices.length > 0 ? (
        <View>
          <SectionHead title="Nifty indices" onSeeAll={() => navigation.navigate('MarketIndices')} />
          <View style={styles.row}>
            {indices.map((row) => (
              <View key={row.symbol} style={[styles.card, styles.indexTile]}>
                <Text style={styles.small} numberOfLines={1}>{row.name}</Text>
                <Text style={styles.indexValue} numberOfLines={1} adjustsFontSizeToFit>{formatIndexLevel(row.price)}</Text>
                <Text style={[styles.indexChange, row.changePct >= 0 ? styles.up : styles.down]}>
                  {formatChange(row.changePct)}
                </Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.row}>
        <ToolTile
          icon="search"
          tint={colors.accent.transfer}
          background={colors.state.infoSurface}
          name="Fundamentals"
          description="Valuation, growth, peers and risk"
          onPress={() => openFundamentals()}
        />
        <ToolTile
          icon="bar-chart-2"
          tint={colors.accent.investment}
          background={colors.accent.investmentSoft}
          name="Price history"
          description="Charts for any stock"
          onPress={() => navigation.navigate('StockHistory')}
        />
      </View>

      {gainers.length > 0 ? (
        <View>
          <SectionHead title="Top gainers" onSeeAll={() => navigation.navigate('MarketGainers')} />
          {renderMovers(gainers)}
        </View>
      ) : null}

      {losers.length > 0 ? (
        <View>
          <SectionHead title="Top losers" onSeeAll={() => navigation.navigate('MarketLosers')} />
          {renderMovers(losers)}
        </View>
      ) : null}

      <MenuGroup>
        <MenuRow
          grouped
          first
          icon="briefcase"
          tint={colors.accent.investment}
          title="My daily performance"
          description="Value and daily change of your linked stocks, ETFs and funds."
          onPress={() => navigation.navigate('Portfolio')}
        />
      </MenuGroup>

      <View style={styles.noteRow}>
        <Text style={[styles.small, styles.note]}>
          {market?.fetchedAt
            ? `Delayed prices from Yahoo Finance. Updated ${new Date(market.fetchedAt).toLocaleString()}.`
            : 'Delayed prices from Yahoo Finance.'}
        </Text>
        <HelpSheet
          title="Markets"
          summary="Indicative Indian market boards and stock research, powered by Yahoo Finance."
          items={[
            'Values can be delayed or incomplete.',
            'Use this for research — not as investment advice.',
            'Tap a gainer or loser to open its fundamentals.',
          ]}
        />
        <TouchableOpacity
          onPress={refresh}
          disabled={loading}
          hitSlop={8}
          style={styles.refresh}
          accessibilityRole="button"
          accessibilityLabel="Refresh markets"
        >
          <Text style={[styles.link, loading && styles.linkBusy]}>Refresh</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

function SectionHead({ title, onSeeAll }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.sectionHead}>
      <Text style={styles.sectionLabel}>{title}</Text>
      <TouchableOpacity onPress={onSeeAll} hitSlop={8} accessibilityRole="button" accessibilityLabel={`See all ${title}`}>
        <Text style={styles.link}>See all</Text>
      </TouchableOpacity>
    </View>
  );
}

function ToolTile({ icon, tint, background, name, description, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      style={[styles.card, styles.toolTile]}
      onPress={onPress}
      activeOpacity={0.72}
      accessibilityRole="button"
      accessibilityLabel={`Open ${name}`}
    >
      <View style={[styles.toolIcon, { backgroundColor: background }]}>
        <AppIcon name={icon} size={20} color={tint} strokeWidth={2} />
      </View>
      <Text style={styles.toolName}>{name}</Text>
      <Text style={styles.small}>{description}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 16 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  row: { flexDirection: 'row', gap: 10 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  lookup: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  lookupText: { fontSize: 14.5, color: c.text.muted },
  loading: { paddingVertical: 24, alignItems: 'center', gap: 10 },
  error: { padding: 16, borderRadius: 18, backgroundColor: c.state.errorSurface },
  errorText: { color: c.state.errorText, fontSize: 13, lineHeight: 19 },
  retry: { color: c.accent.primary, fontWeight: '800', marginTop: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkBusy: { opacity: 0.5 },
  indexTile: { flex: 1, minWidth: 0, padding: 12, gap: 4 },
  indexValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.36, color: c.text.primary, fontVariant: ['tabular-nums'] },
  indexChange: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  up: { color: c.accent.income },
  down: { color: c.accent.expense },
  toolTile: { flex: 1, minWidth: 0, padding: 14, gap: 8 },
  toolIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  toolName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  noteRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  note: { flex: 1 },
  refresh: { marginLeft: 10 },
});
