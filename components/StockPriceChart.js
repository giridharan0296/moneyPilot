// ----------------------------------------------------------------------------
// StockPriceChart — SVG line of closes for Fundamentals and Price history:
// three hairline rules, the line with a dot on the latest close, and the range
// control underneath. `showSummary` adds the title and the min–max footer for
// screens that don't show those figures themselves.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import SegmentedControl from './SegmentedControl';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoney } from '../lib/fundamentals';

const RANGES = [
  { id: '1mo', label: '1M' },
  { id: '3mo', label: '3M' },
  { id: '6mo', label: '6M' },
  { id: '1y', label: '1Y' },
];

const H = 160;
const PAD = { top: 12, right: 6, bottom: 8, left: 2 };
const RULES = [0.1, 0.5, 0.9];

function buildPath(points, width, height) {
  const empty = { line: '', rules: '', end: null, min: 0, max: 0 };
  if (!points?.length) return empty;
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p.close < min) min = p.close;
    if (p.close > max) max = p.close;
  }
  if (!isFinite(min) || !isFinite(max)) return empty;
  if (min === max) {
    min *= 0.99;
    max *= 1.01;
  }
  const innerW = width - PAD.left - PAD.right;
  const innerH = height - PAD.top - PAD.bottom;
  const xOf = (i) => PAD.left + (i / Math.max(1, points.length - 1)) * innerW;
  const yOf = (v) => PAD.top + ((max - v) / (max - min)) * innerH;

  let line = '';
  points.forEach((p, i) => {
    const cmd = i === 0 ? 'M' : 'L';
    line += `${cmd}${xOf(i).toFixed(1)},${yOf(p.close).toFixed(1)} `;
  });
  const rules = RULES
    .map((f) => `M0,${(PAD.top + f * innerH).toFixed(1)} H${width}`)
    .join(' ');
  const lastIndex = points.length - 1;
  return {
    line: line.trim(),
    rules,
    end: { x: xOf(lastIndex), y: yOf(points[lastIndex].close) },
    min,
    max,
  };
}

export default function StockPriceChart({
  points = [],
  currency = 'INR',
  width = 320,
  loading = false,
  error = null,
  rangeId = '3mo',
  onRangeChange,
  ranges = RANGES,
  showSummary = true,
}) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [localRange, setLocalRange] = useState(rangeId);
  const activeRange = onRangeChange ? rangeId : localRange;

  const setRange = (id) => {
    if (onRangeChange) onRangeChange(id);
    else setLocalRange(id);
  };

  const { line, rules, end, min, max } = useMemo(
    () => buildPath(points, width, H),
    [points, width],
  );
  const rangeOptions = useMemo(() => ranges.map((r) => ({ key: r.id, label: r.label })), [ranges]);

  const first = points[0]?.close;
  const last = points[points.length - 1]?.close;
  const changePct =
    first != null && last != null && first !== 0
      ? ((last - first) / first) * 100
      : null;
  const up = changePct == null ? true : changePct >= 0;
  const stroke = colors.accent.primary;
  const changeColor = up ? colors.accent.income : colors.accent.expense;
  const hasData = !loading && !error && points.length > 0;

  return (
    <View style={styles.wrap}>
      {showSummary ? <Text style={styles.title}>Price</Text> : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.accent.primary} />
        </View>
      ) : error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : !points.length ? (
        <Text style={styles.errorText}>No chart data.</Text>
      ) : (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Price chart, from ${formatMoney(first, currency)} to ${formatMoney(last, currency)}`}
        >
          <Svg width={width} height={H}>
            {rules ? <Path d={rules} stroke={colors.border.subtle} strokeWidth={1} fill="none" /> : null}
            {line ? (
              <Path d={line} stroke={stroke} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ) : null}
            {end ? <Circle cx={end.x} cy={end.y} r={4} fill={stroke} /> : null}
          </Svg>
        </View>
      )}

      {hasData && showSummary ? (
        <View style={styles.footer}>
          <Text style={styles.footerMuted}>
            {formatMoney(min, currency)} – {formatMoney(max, currency)}
          </Text>
          {changePct != null ? (
            <Text style={[styles.footerChange, { color: changeColor }]}>
              {changePct >= 0 ? '+' : ''}
              {changePct.toFixed(1)}% in range
            </Text>
          ) : null}
        </View>
      ) : null}

      <SegmentedControl options={rangeOptions} value={activeRange} onChange={setRange} compact={ranges.length > 4} />
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: { gap: 12 },
  title: {
    fontSize: 11.5,
    fontWeight: '700',
    color: c.text.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  center: { height: H, alignItems: 'center', justifyContent: 'center' },
  errorText: {
    fontSize: 12.5,
    color: c.text.muted,
    paddingVertical: 24,
    textAlign: 'center',
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  footerMuted: { fontSize: 12.5, color: c.text.muted, fontVariant: ['tabular-nums'] },
  footerChange: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
