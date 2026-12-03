// ----------------------------------------------------------------------------
// FundamentalAnalysisScreen — on-demand stock fundamentals lookup.
//
// Enter a ticker (RELIANCE, TCS, AAPL, …) → live ratios from Yahoo Finance:
// valuation (P/E, P/B, PEG), profitability (ROE, margins), leverage,
// growth, an invest thesis (Attractive / Fair / Expensive / Caution) with
// a suggested amount from portfolio + Cash & Bank, and a short signal strip.
// Optional route param `symbol` pre-fills from Portfolio.
//
// No API key. Session cookies are handled in lib/fundamentals.js.
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  DeviceEventEmitter,
  Dimensions,
  Keyboard,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import {
  BigValue, CalcCard, Disclosure, Note, SectionHead, SectionLabel, SpacedRow, StatusPill, TextLink,
} from '../components/CalculatorUi';
import StockPriceChart from '../components/StockPriceChart';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useSettings } from '../contexts/SettingsContext';
import { computePortfolioSummary } from '../lib/portfolioHoldings';
import { friendlyMarketError, isNetworkError } from '../lib/marketError';
import {
  fetchFundamentals,
  fetchPriceHistory,
  searchSymbols,
  formatRatio,
  formatPct,
  formatMoney,
  formatCompact,
  suggestInvestAmount,
  holdingValueForSymbol,
  fetchPeerComparison,
  enrichHoldingsProfiles,
  assessPortfolioRisk,
  baseSymbol,
} from '../lib/fundamentals';
const QUICK = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'AAPL', 'MSFT'];

function Metric({ label, value, styles }) {
  return (
    <View style={styles.metric}>
      <Note>{label}</Note>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function StatTile({ label, value, styles }) {
  return (
    <View style={styles.statTile}>
      <Note>{label}</Note>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  );
}

function Section({ title, children }) {
  return (
    <View>
      <SectionHead label={title} />
      {children}
    </View>
  );
}

function toneColor(tone, colors) {
  if (tone === 'good') return colors.accent.income;
  if (tone === 'warn') return colors.state.warningSurfaceText;
  if (tone === 'bad') return colors.accent.expense;
  return colors.text.secondary;
}

function thesisPalette(key, colors) {
  const st = colors.state;
  if (key === 'attractive') return { bg: st.successSurface, badge: colors.accent.income, text: st.successSurfaceText };
  if (key === 'expensive') return { bg: st.warningSurface, badge: colors.accent.warning, text: st.warningSurfaceText };
  if (key === 'caution') return { bg: st.errorSurface, badge: colors.accent.expense, text: st.errorText };
  return { bg: colors.bg.surfaceAlt, badge: colors.text.secondary, text: colors.text.primary };
}

function riskPalette(level, colors) {
  if (level === 'high') return thesisPalette('caution', colors);
  if (level === 'moderate') return thesisPalette('expensive', colors);
  if (level === 'low') return thesisPalette('attractive', colors);
  return thesisPalette('fair', colors);
}

function vsColor(verdict, colors) {
  if (verdict === 'better') return colors.accent.income;
  if (verdict === 'worse') return colors.state.warningSurfaceText;
  return colors.text.muted;
}

function ToneList({ items, styles, colors }) {
  return (
    <View style={styles.reasonList}>
      {items.map((item, i) => (
        <View key={`${item.text}-${i}`} style={styles.reasonRow}>
          <View style={[styles.signalDot, { backgroundColor: toneColor(item.tone, colors) }]} />
          <Text style={styles.reasonText}>{item.text}</Text>
        </View>
      ))}
    </View>
  );
}

function InlineLoading({ label, styles, colors }) {
  return (
    <View style={styles.inlineLoading}>
      <ActivityIndicator size="small" color={colors.accent.investment} />
      <Text style={styles.inlineLoadingText}>{label}</Text>
    </View>
  );
}

function PeerComparisonCard({ comparison, loading, error, onSelect, styles, colors }) {
  if (loading) {
    return (
      <Section title="Peer comparison">
        <CalcCard><InlineLoading label="Loading peers…" styles={styles} colors={colors} /></CalcCard>
      </Section>
    );
  }
  if (error) {
    return (
      <Section title="Peer comparison">
        <CalcCard><Note>{error}</Note></CalcCard>
      </Section>
    );
  }
  if (!comparison || !comparison.rows?.length) return null;

  const metrics = [
    { key: 'pe', label: 'P/E', format: (n) => formatRatio(n) },
    { key: 'pb', label: 'P/B', format: (n) => formatRatio(n) },
    { key: 'roe', label: 'ROE', format: (n) => formatPct(n) },
    { key: 'profitMargin', label: 'Margin', format: (n) => formatPct(n) },
  ];

  return (
    <Section title="Peer comparison">
      <CalcCard>
        <View>
          <Text style={[styles.peerHeadline, { color: toneColor(comparison.tone, colors) }]}>
            {comparison.headline}
          </Text>
          {comparison.peerCount > 0 ? (
            <Note>vs median of {comparison.peerCount} similar stock{comparison.peerCount === 1 ? '' : 's'}</Note>
          ) : null}
        </View>

        <View style={styles.vsRow}>
          {['pe', 'pb', 'roe', 'profitMargin'].map((k) => {
            const v = comparison.vs?.[k];
            if (!v) return null;
            const label = k === 'profitMargin' ? 'Margin' : k.toUpperCase();
            return (
              <View key={k} style={styles.vsChip}>
                <Text style={styles.vsChipLabel}>{label}</Text>
                <Text style={[styles.vsChipVal, { color: vsColor(v.verdict, colors) }]}>
                  {v.diffPct > 0 ? '+' : ''}{v.diffPct}%
                </Text>
              </View>
            );
          })}
        </View>

        <View>
          <View style={styles.peerTableRow}>
            <Text style={[styles.peerCellSym, styles.peerHeadText]}>Symbol</Text>
            {metrics.map((m) => (
              <Text key={m.key} style={[styles.peerCell, styles.peerHeadText]}>{m.label}</Text>
            ))}
          </View>
          {comparison.rows.map((row) => (
            <TouchableOpacity
              key={row.symbol}
              style={[styles.peerTableRow, styles.peerDivider]}
              disabled={row.isSubject}
              onPress={() => onSelect?.(row.symbol)}
            >
              <Text
                style={[styles.peerCellSym, row.isSubject && styles.peerSubjectText]}
                numberOfLines={1}
              >
                {row.isSubject ? '● ' : ''}{baseSymShort(row.symbol)}
              </Text>
              {metrics.map((m) => (
                <Text
                  key={m.key}
                  style={[styles.peerCell, row.isSubject && styles.peerSubjectText]}
                >
                  {m.format(row[m.key])}
                </Text>
              ))}
            </TouchableOpacity>
          ))}
          {comparison.medians && comparison.peerCount > 0 ? (
            <View style={[styles.peerTableRow, styles.peerDivider]}>
              <Text style={[styles.peerCellSym, styles.peerMedianText]}>Median</Text>
              {metrics.map((m) => (
                <Text key={m.key} style={[styles.peerCell, styles.peerMedianText]}>
                  {m.format(comparison.medians[m.key])}
                </Text>
              ))}
            </View>
          ) : null}
        </View>
        <Note>Tap a peer to analyze it. Similar names from Yahoo.</Note>
      </CalcCard>
    </Section>
  );
}

function baseSymShort(sym) {
  return String(sym || '').replace(/\.(NS|BO)$/i, '');
}

function PortfolioRiskCard({ risk, loading, styles, colors }) {
  if (!risk && loading) {
    return (
      <CalcCard>
        <SectionLabel>Portfolio risk</SectionLabel>
        <InlineLoading label="Checking concentration…" styles={styles} colors={colors} />
      </CalcCard>
    );
  }
  if (!risk) return null;
  const pal = riskPalette(risk.level, colors);
  const levelLabel = risk.level === 'unknown'
    ? 'No data'
    : risk.level.charAt(0).toUpperCase() + risk.level.slice(1);

  return (
    <View style={[styles.tintCard, { backgroundColor: pal.bg }]}>
      <SpacedRow>
        <SectionLabel>Portfolio risk</SectionLabel>
        <StatusPill label={levelLabel} background={pal.badge} color={colors.text.inverse} />
      </SpacedRow>
      <Text style={[styles.tintHeadline, { color: pal.text }]}>{risk.summary}</Text>
      {risk.sizeMultiplier < 1 ? <Note>Suggested size reduced ×{risk.sizeMultiplier.toFixed(1)}</Note> : null}

      {loading ? <InlineLoading label="Resolving sectors…" styles={styles} colors={colors} /> : null}

      <View style={styles.riskMetrics}>
        {risk.stockPct != null ? (
          <View style={styles.riskMetric}>
            <Note>Stock</Note>
            <Text style={styles.statValue}>
              {Math.round((risk.projectedStockPct ?? risk.stockPct) * 100)}%
            </Text>
          </View>
        ) : null}
        {risk.sectorPct != null ? (
          <View style={styles.riskMetric}>
            <Note>Sector</Note>
            <Text style={styles.statValue}>
              {Math.round((risk.projectedSectorPct ?? risk.sectorPct) * 100)}%
            </Text>
          </View>
        ) : null}
        {risk.sameIndustryCount > 0 ? (
          <View style={styles.riskMetric}>
            <Note>Same industry</Note>
            <Text style={styles.statValue}>{risk.sameIndustryCount}</Text>
          </View>
        ) : null}
      </View>

      {risk.flags?.length > 0 ? <ToneList items={risk.flags} styles={styles} colors={colors} /> : null}
    </View>
  );
}

function InvestGuide({ data, suggestion, styles, colors, baseCurrency }) {
  const [showWhy, setShowWhy] = useState(false);
  const thesis = data?.thesis;
  if (!thesis) return null;
  const pal = thesisPalette(thesis.key, colors);
  // Suggested amount, cap target, holding value and cash come from the
  // user's portfolio/Cash & Bank (base-currency figures) — NOT the
  // analyzed stock's own quote currency, which can differ (e.g. looking up
  // AAPL/USD while holding an INR portfolio). Format them in base currency.
  const moneyCur = baseCurrency || 'INR';
  const rangePos = thesis.week52Pos;
  const hasAmount = suggestion?.amount != null && suggestion.amount > 0;
  const noRoom = suggestion?.status === 'skip' || suggestion?.status === 'full' || suggestion?.status === 'no_cash';
  const amountText = hasAmount ? formatMoney(suggestion.amount, moneyCur) : (noRoom ? formatMoney(0, moneyCur) : '—');

  return (
    <View style={[styles.tintCard, { backgroundColor: pal.bg }]}>
      <SpacedRow>
        <SectionLabel>Valuation check</SectionLabel>
        <StatusPill label={thesis.label} background={pal.badge} color={colors.text.inverse} />
      </SpacedRow>
      <Text style={[styles.tintHeadline, { color: pal.text }]}>{thesis.action}</Text>
      <Note>
        Room under your size limit <Text style={styles.noteBold}>{amountText}</Text>
        {suggestion?.note ? `. ${suggestion.note}` : ''}
      </Note>
      <Note>
        A rule-of-thumb check from public ratios and your own portfolio. Not investment advice or a
        recommendation to buy or sell. Do your own research or ask a SEBI-registered adviser.
      </Note>

      {showWhy ? (
        <>
          <Note>Score {thesis.score > 0 ? '+' : ''}{thesis.score}</Note>
          {rangePos != null ? (
            <View>
              <SpacedRow>
                <Note>52W low</Note>
                <Note>52W high</Note>
              </SpacedRow>
              <View style={styles.rangeTrack}>
                <View style={[styles.rangeFill, { width: `${Math.round(rangePos * 100)}%` }]} />
                <View style={[styles.rangeThumb, { left: `${Math.round(rangePos * 100)}%` }]} />
              </View>
              <Note style={styles.rangeHint}>Price is {Math.round(rangePos * 100)}% up from the 52-week low</Note>
            </View>
          ) : null}

          {thesis.reasons?.length > 0 ? <ToneList items={thesis.reasons} styles={styles} colors={colors} /> : null}

          {suggestion && (suggestion.portfolioValue > 0 || suggestion.cashAvailable != null) ? (
            <View>
              {suggestion.maxPortfolioPct > 0 ? (
                <Note>
                  Cap {Math.round(suggestion.maxPortfolioPct * 100)}% of equity
                  {suggestion.targetValue != null
                    ? ` (≈ ${formatMoney(suggestion.targetValue, moneyCur)})`
                    : ''}
                </Note>
              ) : null}
              {suggestion.holdingValue > 0 ? (
                <Note>You already hold {formatMoney(suggestion.holdingValue, moneyCur)}</Note>
              ) : null}
              {suggestion.cashAvailable != null && suggestion.cashAvailable > 0 ? (
                <Note>
                  Cash & Bank {formatMoney(suggestion.cashAvailable, moneyCur)}
                  {suggestion.maxCashPct > 0
                    ? ` · uses up to ${Math.round(suggestion.maxCashPct * 100)}%`
                    : ''}
                </Note>
              ) : null}
            </View>
          ) : null}

          <Note>Based on ratios, 52-week range, peers, and your portfolio.</Note>
        </>
      ) : null}
      <TextLink label={showWhy ? 'Hide details' : 'See why'} onPress={() => setShowWhy((v) => !v)} />
    </View>
  );
}

export default function FundamentalAnalysisScreen({ route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const navigation = useNavigation();
  const { holdings, instrumentPrefs } = usePortfolio();
  const { investments } = useTransactions();
  const { assets, isPortfolioSymbolHidden } = useNetWorth();
  const { baseCurrency } = useSettings();
  const portfolioSummary = useMemo(
    () => computePortfolioSummary(holdings, investments, {}, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, isPortfolioSymbolHidden, instrumentPrefs],
  );
  const displayHoldings = portfolioSummary.displayHoldings;
  const initial = route?.params?.symbol ? String(route.params.symbol) : '';

  const [query, setQuery] = useState(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [data, setData] = useState(null);
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);
  const [peerComparison, setPeerComparison] = useState(null);
  const [peersLoading, setPeersLoading] = useState(false);
  const [peersError, setPeersError] = useState(null);
  const [enrichedHoldings, setEnrichedHoldings] = useState([]);
  const [riskLoading, setRiskLoading] = useState(false);
  const [chartRange, setChartRange] = useState('3mo');
  const [chartPoints, setChartPoints] = useState([]);
  const [chartCurrency, setChartCurrency] = useState(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState(null);
  const searchTimer = useRef(null);
  const reqId = useRef(0);
  const chartReq = useRef(0);

  const chartWidth = useMemo(
    () => Dimensions.get('window').width - 16 * 2 - 16 * 2 - 2,

    [],
  );

  const cashAvailable = useMemo(() => {
    return (assets || []).reduce((sum, a) => {
      if (a?.categoryId !== 'cash') return sum;
      const v = a.valueInBase != null && isFinite(Number(a.valueInBase))
        ? Number(a.valueInBase)
        : Number(a.value) || 0;
      return sum + (isFinite(v) ? v : 0);
    }, 0);
  }, [assets]);

  // Preliminary risk (name concentration only) so size haircut can apply
  // before sector enrichment finishes.
  const risk = useMemo(() => {
    if (!data) return null;
    const list = enrichedHoldings.length ? enrichedHoldings : displayHoldings;
    // Use thesis max % of portfolio as a stand-in proposed amount for projection.
    const port = portfolioSummary.totalValue || 0;
    const held = holdingValueForSymbol(displayHoldings, data.symbol);
    const maxPct = data.thesis?.maxPortfolioPct ?? 0.05;
    const proposed = Math.max(0, port * maxPct - held);
    return assessPortfolioRisk({
      symbol: data.symbol,
      sector: data.sector,
      industry: data.industry,
      beta: data.beta,
      holdings: list,
      portfolioValue: port,
      proposedAmount: proposed,
    });
  }, [data, displayHoldings, enrichedHoldings, portfolioSummary.totalValue]);

  const suggestion = useMemo(() => {
    if (!data?.thesis) return null;
    return suggestInvestAmount({
      thesis: data.thesis,
      portfolioValue: portfolioSummary.totalValue || 0,
      holdingValue: holdingValueForSymbol(displayHoldings, data.symbol),
      cashAvailable,
      // portfolioValue/cashAvailable are base-currency figures, not the
      // analyzed stock's own quote currency — round using the same unit.
      currency: baseCurrency || 'INR',
      risk,
    });
  }, [data, displayHoldings, portfolioSummary.totalValue, cashAvailable, risk, baseCurrency]);

  // Price history for the chart — refetch when symbol or range changes.
  useEffect(() => {
    if (!data?.symbol) {
      setChartPoints([]);
      setChartError(null);
      return undefined;
    }
    let cancelled = false;
    const id = ++chartReq.current;
    (async () => {
      setChartLoading(true);
      setChartError(null);
      try {
        const hist = await fetchPriceHistory(data.symbol, { range: chartRange });
        if (cancelled || id !== chartReq.current) return;
        setChartPoints(hist.points);
        setChartCurrency(hist.currency || data.currency || 'INR');
      } catch (e) {
        if (cancelled || id !== chartReq.current) return;
        setChartPoints([]);
        setChartError(e?.message || 'Chart unavailable.');
      } finally {
        if (!cancelled && id === chartReq.current) setChartLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [data?.symbol, data?.currency, chartRange]);

  const logSuggestedInvestment = useCallback(() => {
    if (!data || !suggestion?.amount || suggestion.amount <= 0) return;
    const sym = baseSymbol(data.symbol) || data.symbol;
    const amountStr = String(Math.round(suggestion.amount));
    navigation.navigate('InvestmentsHome');
    setTimeout(() => {
      DeviceEventEmitter.emit('transactions:openAdd', {
        type: 'investment',
        prefill: {
          amount: amountStr,
          note: `${sym} · fundamentals suggest`,
          tags: ['fundamentals', String(sym).toLowerCase()],
        },
      });
    }, 80);
  }, [data, suggestion, navigation]);

  const runLookup = useCallback(async (symbol) => {
    const s = String(symbol || '').trim();
    if (!s) {
      setError('Enter a stock symbol to analyze.');
      return;
    }
    Keyboard.dismiss();
    setSuggestions([]);
    setQuery(s);
    setLoading(true);
    setError(null);
    setPeerComparison(null);
    setPeersError(null);
    setEnrichedHoldings([]);
    const id = ++reqId.current;
    try {
      const result = await fetchFundamentals(s);
      if (id !== reqId.current) return;
      setData(result);
    } catch (e) {
      if (id !== reqId.current) return;
      setData(null);
      setError(isNetworkError(e) ? friendlyMarketError(e) : (e?.message || 'Lookup failed. Check the symbol and try again.'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  // Prefill from Portfolio / deep link.
  useEffect(() => {
    if (initial) runLookup(initial);
  }, [initial, runLookup]);

  // Load peers + enrich holdings for sector risk after a successful quote.
  useEffect(() => {
    if (!data?.symbol) return undefined;
    let cancelled = false;

    (async () => {
      setPeersLoading(true);
      setPeersError(null);
      try {
        const cmp = await fetchPeerComparison(data, { limit: 4 });
        if (!cancelled) setPeerComparison(cmp);
      } catch (e) {
        if (!cancelled) {
          setPeerComparison(null);
          setPeersError(e?.message || 'Could not load peers.');
        }
      } finally {
        if (!cancelled) setPeersLoading(false);
      }
    })();

    (async () => {
      if (!displayHoldings?.length) {
        setEnrichedHoldings([]);
        return;
      }
      setRiskLoading(true);
      try {
        const enriched = await enrichHoldingsProfiles(displayHoldings, { max: 12 });
        if (!cancelled) setEnrichedHoldings(enriched);
      } catch {
        if (!cancelled) setEnrichedHoldings(displayHoldings);
      } finally {
        if (!cancelled) setRiskLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [data?.symbol, displayHoldings]);

  // Debounced symbol search while typing.
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const q = query.trim();
    if (q.length < 2 || (data && data.symbol === q.toUpperCase())) {
      setSuggestions([]);
      return undefined;
    }
    searchTimer.current = setTimeout(async () => {
      setSearching(true);
      try {
        const hits = await searchSymbols(q);
        setSuggestions(hits);
      } catch {
        setSuggestions([]);
      } finally {
        setSearching(false);
      }
    }, 350);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, [query, data]);

  const cur = data?.currency || 'INR';
  const changePositive = (data?.change ?? 0) >= 0;
  const canLog = suggestion?.amount != null && suggestion.amount > 0;

  return (
    <KeyboardSafeView style={{ flex: 1 }}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.searchRow}>
          <View style={styles.searchBox}>
            <AppIcon name="search" size={20} color={colors.accent.transfer} strokeWidth={2} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={(t) => {
                setQuery(t);
                setError(null);
              }}
              placeholder="Symbol (e.g. RELIANCE, TCS, AAPL)"
              placeholderTextColor={colors.text.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
              onSubmitEditing={() => runLookup(query)}
            />
            {query ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => {
                  setQuery('');
                  setData(null);
                  setError(null);
                  setSuggestions([]);
                }}
                hitSlop={8}
              >
                <AppIcon name="x" size={16} color={colors.text.muted} strokeWidth={2} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            style={[styles.goBtn, loading && styles.goBtnDisabled]}
            onPress={() => runLookup(query)}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel="Analyze"
          >
            {loading ? (
              <ActivityIndicator color={colors.text.inverse} size="small" />
            ) : (
              <Text style={styles.goBtnText}>Analyze</Text>
            )}
          </TouchableOpacity>
        </View>

        {suggestions.length > 0 && (
          <View style={styles.suggestCard}>
            {searching ? (
              <Text style={styles.suggestHint}>Searching…</Text>
            ) : null}
            {suggestions.map((s, index) => (
              <TouchableOpacity
                key={s.symbol}
                style={[styles.suggestRow, index > 0 && styles.suggestDivider]}
                onPress={() => runLookup(s.symbol)}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.suggestSymbol}>{s.symbol}</Text>
                  <Text style={styles.suggestName} numberOfLines={1}>{s.name}</Text>
                </View>
                <Text style={styles.suggestEx}>{s.exchange}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}

        {!data && !loading && !error && (
          <View>
            <SectionHead label="Try" />
            <View style={styles.quickRow}>
              {QUICK.map((s) => (
                <TouchableOpacity
                  key={s}
                  style={styles.chip}
                  onPress={() => runLookup(s)}
                  accessibilityRole="button"
                  accessibilityLabel={`Analyze ${s}`}
                >
                  <Text style={styles.chipText}>{s}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {error ? (
          <View style={styles.errorCard}>
            <AppIcon name="alert-triangle" size={18} color={colors.state.warningSurfaceText} strokeWidth={2} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : null}

        {loading && !data ? (
          <View style={styles.loadingBox}>
            <ActivityIndicator size="large" color={colors.accent.investment} />
            <Text style={styles.loadingText}>Fetching fundamentals…</Text>
          </View>
        ) : null}

        {data ? (
          <>
            <CalcCard style={styles.heroCard}>
              <SpacedRow>
                <Text style={styles.heroName} numberOfLines={2}>{data.name}</Text>
                {data.sector ? (
                  <StatusPill label={data.sector} background={colors.bg.surfaceAlt} color={colors.text.secondary} />
                ) : null}
              </SpacedRow>
              <BigValue>{formatMoney(data.price, cur)}</BigValue>
              {data.changePct != null ? (
                <Text style={[styles.heroChange, { color: changePositive ? colors.accent.income : colors.accent.expense }]}>
                  {changePositive ? '▲' : '▼'}{' '}
                  {data.change != null ? `${formatMoney(Math.abs(data.change), cur)} · ` : ''}
                  {changePositive ? '+' : '−'}{formatRatio(Math.abs(data.changePct), 2)}%
                </Text>
              ) : null}
              <Note>
                {data.symbol} · Market cap {data.marketCapFmt || formatCompact(data.marketCap, cur)}
                {data.exchange ? ` · ${data.exchange}` : ''}
              </Note>
              {data.industry ? <Note>{data.industry}</Note> : null}
            </CalcCard>

            <InvestGuide
              data={data}
              suggestion={suggestion}
              styles={styles}
              colors={colors}
              baseCurrency={baseCurrency}
            />

            <PortfolioRiskCard
              risk={risk}
              loading={riskLoading && holdings.length > 0}
              styles={styles}
              colors={colors}
            />

            <Section title="Valuation and quality">
              <View style={styles.tileGrid}>
                <View style={styles.tileRow}>
                  <StatTile label="P/E" value={formatRatio(data.pe)} styles={styles} />
                  <StatTile label="P/B" value={formatRatio(data.pb)} styles={styles} />
                </View>
                <View style={styles.tileRow}>
                  <StatTile label="ROE" value={formatPct(data.roe)} styles={styles} />
                  <StatTile label="Earnings growth" value={formatPct(data.earningsGrowth)} styles={styles} />
                </View>
              </View>
            </Section>

            <PeerComparisonCard
              comparison={peerComparison}
              loading={peersLoading}
              error={peersError}
              onSelect={runLookup}
              styles={styles}
              colors={colors}
            />

            <Section title="Price history">
              <CalcCard>
                <StockPriceChart
                  points={chartPoints}
                  currency={chartCurrency || data.currency || 'INR'}
                  width={chartWidth}
                  loading={chartLoading}
                  error={chartError}
                  rangeId={chartRange}
                  onRangeChange={setChartRange}
                />
              </CalcCard>
            </Section>

            {data.signals?.length > 0 ? (
              <Section title="Quick read">
                <CalcCard>
                  <ToneList items={data.signals} styles={styles} colors={colors} />
                </CalcCard>
              </Section>
            ) : null}

            <Disclosure
              title="All ratios"
              subtitle="Valuation, profitability, leverage, growth and range"
              icon="bar-chart-2"
              accent={colors.accent.investment}
            >
              <SectionLabel>Valuation</SectionLabel>
              <View style={styles.metricGrid}>
                <Metric label="P/E (TTM)" value={formatRatio(data.pe)} styles={styles} />
                <Metric label="Forward P/E" value={formatRatio(data.forwardPE)} styles={styles} />
                <Metric label="PEG" value={formatRatio(data.peg)} styles={styles} />
                <Metric label="P/B" value={formatRatio(data.pb)} styles={styles} />
                <Metric
                  label="EPS (TTM)"
                  value={data.eps != null ? formatRatio(data.eps) : '—'}
                  styles={styles}
                />
                <Metric
                  label="Book value"
                  value={data.bookValue != null ? formatRatio(data.bookValue) : '—'}
                  styles={styles}
                />
                <Metric label="Div. yield" value={formatPct(data.dividendYield)} styles={styles} />
                <Metric label="Beta" value={formatRatio(data.beta)} styles={styles} />
              </View>

              <SectionLabel>Profitability</SectionLabel>
              <View style={styles.metricGrid}>
                <Metric label="ROE" value={formatPct(data.roe)} styles={styles} />
                <Metric label="ROA" value={formatPct(data.roa)} styles={styles} />
                <Metric label="Profit margin" value={formatPct(data.profitMargin)} styles={styles} />
                <Metric label="Operating margin" value={formatPct(data.operatingMargin)} styles={styles} />
                <Metric label="Gross margin" value={formatPct(data.grossMargin)} styles={styles} />
              </View>

              <SectionLabel>Leverage and liquidity</SectionLabel>
              <View style={styles.metricGrid}>
                <Metric label="Debt / Equity" value={formatRatio(data.debtToEquity)} styles={styles} />
                <Metric label="Current ratio" value={formatRatio(data.currentRatio)} styles={styles} />
                <Metric label="Total cash" value={formatCompact(data.totalCash, cur)} styles={styles} />
                <Metric label="Total debt" value={formatCompact(data.totalDebt, cur)} styles={styles} />
              </View>

              <SectionLabel>Growth and range</SectionLabel>
              <View style={styles.metricGrid}>
                <Metric label="Revenue growth" value={formatPct(data.revenueGrowth)} styles={styles} />
                <Metric label="Earnings growth" value={formatPct(data.earningsGrowth)} styles={styles} />
                <Metric label="52W high" value={formatMoney(data.week52High, cur)} styles={styles} />
                <Metric label="52W low" value={formatMoney(data.week52Low, cur)} styles={styles} />
              </View>
            </Disclosure>

            {data.summary ? (
              <Section title="About">
                <CalcCard><Note>{data.summary}</Note></CalcCard>
              </Section>
            ) : null}

            {canLog ? (
              <AppButton
                label="Log investment"
                onPress={logSuggestedInvestment}
                accessibilityLabel="Log suggested investment"
              />
            ) : null}

            <Note style={styles.footer}>
              Data via Yahoo Finance · delayed · not investment advice.
              {data.fetchedAt
                ? ` Fetched ${new Date(data.fetchedAt).toLocaleTimeString()}.`
                : ''}
            </Note>
          </>
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },

  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchBox: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 50,
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '500', color: c.text.primary, padding: 0 },
  goBtn: {
    minHeight: 50,
    minWidth: 88,
    paddingHorizontal: 14,
    backgroundColor: c.accent.primary,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goBtnDisabled: { opacity: 0.7 },
  goBtnText: { color: c.text.inverse, fontWeight: '800', fontSize: 14 },

  suggestCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  suggestHint: { padding: 12, fontSize: 12.5, color: c.text.muted },
  suggestRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12 },
  suggestDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  suggestSymbol: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  suggestName: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  suggestEx: { fontSize: 12.5, color: c.text.muted, marginLeft: 8 },

  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: c.bg.surface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },

  errorCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: c.state.warningSurface,
    borderRadius: 18,
    padding: 14,
  },
  errorText: { flex: 1, fontSize: 13, color: c.state.warningSurfaceText, lineHeight: 18 },

  loadingBox: { alignItems: 'center', paddingVertical: 48, gap: 12 },
  loadingText: { fontSize: 14, color: c.text.secondary },

  heroCard: { gap: 6 },
  heroName: { flex: 1, minWidth: 0, fontSize: 17, fontWeight: '700', color: c.text.primary },
  heroChange: { fontSize: 13.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  tintCard: { borderRadius: 18, padding: 16, gap: 12 },
  tintHeadline: { fontSize: 15, fontWeight: '600', lineHeight: 21 },
  noteBold: { fontWeight: '700', color: c.text.primary },

  tileGrid: { gap: 10 },
  tileRow: { flexDirection: 'row', gap: 10 },
  statTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  statValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, fontVariant: ['tabular-nums'], color: c.text.primary, marginTop: 2 },

  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12 },
  metric: { width: '50%', paddingRight: 8 },
  metricValue: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], color: c.text.primary, marginTop: 2 },

  signalDot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },

  rangeTrack: { height: 8, borderRadius: 4, backgroundColor: c.bg.surface, marginTop: 6, position: 'relative' },
  rangeFill: { height: 8, borderRadius: 4, backgroundColor: c.accent.investment },
  rangeThumb: {
    position: 'absolute',
    top: -3,
    width: 14,
    height: 14,
    marginLeft: -7,
    borderRadius: 7,
    backgroundColor: c.accent.investment,
    borderWidth: 2,
    borderColor: c.bg.surface,
  },
  rangeHint: { marginTop: 8 },
  reasonList: { gap: 8 },
  reasonRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  reasonText: { flex: 1, fontSize: 13, color: c.text.primary, lineHeight: 18 },

  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inlineLoadingText: { fontSize: 13, color: c.text.secondary },

  peerHeadline: { fontSize: 15, fontWeight: '600' },
  vsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  vsChip: { backgroundColor: c.bg.surfaceAlt, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8, minWidth: 72 },
  vsChipLabel: { fontSize: 11.5, fontWeight: '600', color: c.text.muted },
  vsChipVal: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  peerTableRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9 },
  peerDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  peerCellSym: { flex: 1.3, fontSize: 12.5, fontWeight: '700', color: c.text.primary },
  peerCell: { flex: 1, fontSize: 12.5, fontWeight: '600', color: c.text.secondary, textAlign: 'right', fontVariant: ['tabular-nums'] },
  peerHeadText: { color: c.text.muted },
  peerSubjectText: { color: c.text.primary, fontWeight: '800' },
  peerMedianText: { color: c.text.muted },

  riskMetrics: { flexDirection: 'row', gap: 10 },
  riskMetric: { flex: 1, minWidth: 0 },

  footer: { textAlign: 'center' },
});
