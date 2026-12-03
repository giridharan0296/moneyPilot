import { Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles } from '../contexts/ThemeContext';

export const formatStockPrice = (value) => `₹${Number(value || 0).toLocaleString('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})}`;
export const formatIndexLevel = (value) => Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 });
export const formatChange = (pct) => `${Number(pct || 0) >= 0 ? '▲' : '▼'} ${Math.abs(Number(pct || 0)).toFixed(2)}%`;

/** 'RELIANCE.NS' -> 'NSE'. Null for a symbol with no Indian exchange suffix. */
export function exchangeOf(symbol) {
  if (/\.NS$/i.test(String(symbol || ''))) return 'NSE';
  if (/\.BO$/i.test(String(symbol || ''))) return 'BSE';
  return null;
}

/** Tinted ▲ / ▼ pill. `label` overrides the plain percentage text. */
export function ChangePill({ pct, label, style }) {
  const styles = useThemedStyles(makeStyles);
  const up = Number(pct || 0) >= 0;
  return (
    <View style={[styles.pill, up ? styles.pillUp : styles.pillDown, style]}>
      <Text style={[styles.pillText, up ? styles.textUp : styles.textDown]}>{label ?? formatChange(pct)}</Text>
    </View>
  );
}

/** One quote inside a card: name and detail, then price over a change pill. */
export default function MarketQuoteRow({ name, detail, price, changePct, first = false, onPress, accessibilityLabel }) {
  const styles = useThemedStyles(makeStyles);
  const Container = onPress ? TouchableOpacity : View;
  const pressProps = onPress
    ? { onPress, activeOpacity: 0.72, accessibilityRole: 'button', accessibilityLabel: accessibilityLabel ?? name }
    : {};
  return (
    <Container style={[styles.row, !first && styles.divider]} {...pressProps}>
      <View style={styles.main}>
        <Text style={styles.name} numberOfLines={1}>{name}</Text>
        {detail ? <Text style={styles.detail} numberOfLines={1}>{detail}</Text> : null}
      </View>
      <View style={styles.value}>
        <Text style={styles.price}>{price}</Text>
        <ChangePill pct={changePct} style={styles.rowPill} />
      </View>
    </Container>
  );
}

const makeStyles = (c) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  main: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  detail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 1 },
  value: { alignItems: 'flex-end' },
  price: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  pill: { alignSelf: 'flex-start', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
  pillUp: { backgroundColor: c.state.successSurface },
  pillDown: { backgroundColor: c.state.errorSurface },
  pillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  textUp: { color: c.accent.income },
  textDown: { color: c.accent.expense },
  rowPill: { alignSelf: 'flex-end', marginTop: 3 },
});
