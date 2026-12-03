import { Text, View } from 'react-native';

import { useThemedStyles } from '../contexts/ThemeContext';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import { spacing } from '../lib/theme';

export default function TransactionDayHeader({
  title,
  subtitle,
  total,
  baseCurrency,
  totalColor,
  prefix = '',
}) {
  const styles = useThemedStyles(makeStyles);

  return (
    <View style={styles.wrap}>
      <View style={styles.left}>
        <Text style={styles.title}>{title}</Text>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <Text style={[styles.total, totalColor ? { color: totalColor } : null]}>
        {prefix}{formatMoneyCurrency(total, baseCurrency)}
      </Text>
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: c.bg.canvas,
    paddingVertical: spacing.sm,
    marginBottom: spacing.xs,
  },
  left: { flex: 1, minWidth: 0, paddingRight: spacing.sm },
  title: {
    fontSize: 12.5,
    fontWeight: '700',
    color: c.text.muted,
  },
  subtitle: {
    fontSize: 11,
    color: c.text.muted,
    marginTop: 4,
  },
  total: {
    fontSize: 12.5,
    fontWeight: '700',
    color: c.text.muted,
    fontVariant: ['tabular-nums'],
  },
});
