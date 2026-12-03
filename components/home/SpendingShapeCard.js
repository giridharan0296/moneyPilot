import { Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles, useThemeColors } from '../../contexts/ThemeContext';
import { formatMoneyDisplay } from '../../lib/currency';
import { NATURES, natureTint } from '../../lib/nature';

// Spending shape: this month's Must pay, Need and Want split.
export default function SpendingShapeCard({ totals, baseCurrency, onOpenReports }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const hasSpending = totals.total > 0;
  const parts = NATURES.map((nature) => ({
    ...nature,
    amount: totals[nature.id],
    percent: hasSpending ? Math.round((totals[nature.id] / totals.total) * 100) : 0,
    fill: natureTint(nature.id, colors).foreground,
  }));

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>SPENDING SHAPE</Text>
        <TouchableOpacity onPress={onOpenReports} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>Reports</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.card}>
        {hasSpending ? (
          <>
            <View style={styles.bar}>
              {parts.filter((part) => part.amount > 0).map((part) => (
                <View key={part.id} style={{ flex: part.amount, backgroundColor: part.fill }} />
              ))}
            </View>
            <View style={styles.columns}>
              {parts.map((part) => (
                <View key={part.id} style={styles.column}>
                  <View style={styles.legend}>
                    <View style={[styles.swatch, { backgroundColor: part.fill }]} />
                    <Text style={styles.small}>{part.label}</Text>
                  </View>
                  <Text style={styles.amount} numberOfLines={1} adjustsFontSizeToFit>
                    {formatMoneyDisplay(part.amount, baseCurrency)}
                  </Text>
                  <Text style={styles.small}>{part.percent}% of spending</Text>
                </View>
              ))}
            </View>
          </>
        ) : (
          <Text style={styles.small}>No spending logged this month yet.</Text>
        )}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, gap: 14 },
  bar: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', gap: 3 },
  columns: { flexDirection: 'row', gap: 8 },
  column: { flex: 1, minWidth: 0 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 9, height: 9, borderRadius: 3 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  amount: { fontSize: 16, fontWeight: '700', marginTop: 3, color: c.text.primary, fontVariant: ['tabular-nums'] },
});
