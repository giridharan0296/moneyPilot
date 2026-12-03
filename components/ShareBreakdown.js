import { useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoneyDisplay } from '../lib/currency';

const PREVIEW_ROWS = 6;

export function sharePercent(value, total) {
  if (total <= 0 || value <= 0) return '0%';
  const percent = (value / total) * 100;
  return percent < 1 ? '<1%' : `${Math.round(percent)}%`;
}

/**
 * How a total splits across `rows` ({ label, value, color }): one stacked bar,
 * then a row per slice with its share and amount.
 */
export default function ShareBreakdown({ rows, baseCurrency, empty }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [showAll, setShowAll] = useState(false);

  if (!rows?.length) return <Text style={styles.small}>{empty}</Text>;

  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const visible = showAll ? rows : rows.slice(0, PREVIEW_ROWS);

  return (
    <View style={styles.root}>
      <View style={styles.bar}>
        {rows.map((row, i) => (
          row.value > 0
            ? <View key={`${row.label}-${i}`} style={{ flex: row.value, backgroundColor: row.color ?? colors.text.muted }} />
            : null
        ))}
      </View>
      <View>
        {visible.map((row, i) => (
          <View key={`${row.label}-${i}`} style={[styles.row, i > 0 && styles.divider]}>
            <View style={[styles.swatch, { backgroundColor: row.color ?? colors.text.muted }]} />
            <View style={styles.copy}>
              <Text style={styles.name} numberOfLines={1}>{row.label}</Text>
              <Text style={styles.small}>{sharePercent(row.value, total)}</Text>
            </View>
            <Text style={styles.amount} numberOfLines={1}>{formatMoneyDisplay(row.value, baseCurrency)}</Text>
          </View>
        ))}
        {rows.length > PREVIEW_ROWS ? (
          <TouchableOpacity
            onPress={() => setShowAll((show) => !show)}
            style={[styles.row, styles.divider]}
            accessibilityRole="button"
          >
            <Text style={styles.link}>{showAll ? 'Show fewer' : `Show all ${rows.length}`}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  root: { gap: 6 },
  bar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  amount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
