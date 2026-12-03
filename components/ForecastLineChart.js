// ----------------------------------------------------------------------------
// ForecastLineChart — the slim balance line on the Cash flow forecast.
//
// Consumes the `series` from lib/cashFlow.js. Drawn as a step line because the
// balance only changes on event days. The scale fits the range of the line
// rather than starting at zero, so a small dip is still visible; a dashed zero
// line and red segments appear only when the balance actually goes negative.
// ----------------------------------------------------------------------------

import { View } from 'react-native';
import Svg, { Circle, Line, Path } from 'react-native-svg';

import { useThemeColors } from '../contexts/ThemeContext';

const HEIGHT = 84;
const PADDING = { top: 8, right: 6, bottom: 10, left: 6 };

export default function ForecastLineChart({ series, width, accessibilityLabel }) {
  const colors = useThemeColors();
  if (!series || series.length < 2 || !(width > 0)) return null;

  const balances = series.map((point) => point.balance);
  const min = Math.min(...balances);
  const max = Math.max(...balances);
  const span = Math.max(1, max - min);
  const innerW = width - PADDING.left - PADDING.right;
  const innerH = HEIGHT - PADDING.top - PADDING.bottom;
  const t0 = series[0].date.getTime();
  const tSpan = Math.max(1, series[series.length - 1].date.getTime() - t0);

  const xOf = (date) => PADDING.left + ((date.getTime() - t0) / tSpan) * innerW;
  const yOf = (value) => PADDING.top + ((max - value) / span) * innerH;

  let line = `M ${xOf(series[0].date)} ${yOf(series[0].balance)}`;
  let overdraft = '';
  for (let i = 1; i < series.length; i += 1) {
    const before = series[i - 1];
    const point = series[i];
    const x = xOf(point.date);
    line += ` H ${x} V ${yOf(point.balance)}`;
    if (before.balance < 0) overdraft += ` M ${xOf(before.date)} ${yOf(before.balance)} H ${x}`;
    if (point.balance < 0) overdraft += ` M ${x} ${yOf(Math.min(0, before.balance))} V ${yOf(point.balance)}`;
  }

  const lowest = series.find((point) => point.balance === min);
  const baselineY = min < 0 ? yOf(0) : HEIGHT - 2;

  return (
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel}>
      <Svg width={width} height={HEIGHT}>
        <Line
          x1={0}
          x2={width}
          y1={baselineY}
          y2={baselineY}
          stroke={colors.border.subtle}
          strokeWidth={1}
          strokeDasharray={min < 0 ? '4 4' : undefined}
        />
        <Path d={line} fill="none" stroke={colors.accent.primary} strokeWidth={2.5} strokeLinejoin="round" />
        {overdraft ? (
          <Path d={overdraft} fill="none" stroke={colors.accent.expense} strokeWidth={2.5} />
        ) : null}
        {min < series[0].balance ? (
          <Circle cx={xOf(lowest.date)} cy={yOf(min)} r={5} fill={colors.accent.expense} />
        ) : null}
      </Svg>
    </View>
  );
}
