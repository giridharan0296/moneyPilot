import { Text, View } from 'react-native';

import { useDateFilter } from '../contexts/DateFilterContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

function periodName(label, kind) {
  if (kind === 'month') return `in ${label.replace(/\s\d{4}$/, '')}`;
  if (kind === 'all') return 'all time';
  return `in ${label}`;
}

/**
 * Top card on the Money panes: what the period adds up to and an optional
 * comparison with the period before. The period is changed from the Filter
 * button in the header. `children` is the
 * pane's own read-out (bars, tiles).
 *
 * `comparison` is { percent, prevLabel, goodWhenUp }, or null.
 */
export default function MoneySummaryCard({ verb, amount, comparison, children }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { kind, label } = useDateFilter();

  let comparisonPill = null;
  if (comparison) {
    const up = comparison.percent >= 0;
    const good = up === comparison.goodWhenUp;
    comparisonPill = (
      <View style={[styles.pill, { backgroundColor: good ? colors.state.successSurface : colors.state.errorSurface }]}>
        <Text style={[styles.pillText, { color: good ? colors.state.successSurfaceText : colors.state.errorText }]}>
          {up ? '▲' : '▼'} {Math.abs(Math.round(comparison.percent))}% vs {comparison.prevLabel}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text style={styles.title} numberOfLines={1}>{`${verb} ${periodName(label, kind)}`.toUpperCase()}</Text>
      </View>
      <View style={styles.amountRow}>
        <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>{amount}</Text>
        {comparisonPill}
      </View>
      {children}
    </View>
  );
}

const makeStyles = (c) => ({
  card: {
    padding: 16,
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    marginBottom: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { flexShrink: 1, fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  amountRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  amount: { flexShrink: 1, fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: -1, color: c.text.primary, fontVariant: ['tabular-nums'] },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
});
