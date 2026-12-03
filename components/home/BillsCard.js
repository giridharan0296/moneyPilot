import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles, useThemeColors } from '../../contexts/ThemeContext';
import { formatMoneyDisplay } from '../../lib/currency';

const SOON_DAYS = 7;

function whenLabel(days) {
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `in ${days} days`;
}

// ----------------------------------------------------------------------------
// BillsCard — "Coming up": everything due in the next 14 days as a row of swipe
// cards: recurring rules, planned payments, loan EMIs and insurance renewals.
// ----------------------------------------------------------------------------
export default function BillsCard({ bills, findCategory, baseCurrency, onOpen }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>COMING UP</Text>
        <TouchableOpacity onPress={() => onOpen()} hitSlop={8} accessibilityRole="button">
          <Text style={styles.link}>See all</Text>
        </TouchableOpacity>
      </View>

      {bills.length === 0 ? (
        <View style={[styles.card, styles.emptyCard]}>
          <Text style={styles.empty}>Nothing due in the next 14 days. Repeating items, one-off payments, EMIs and renewals show up here.</Text>
        </View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.scroller}
          contentContainerStyle={styles.row}
        >
          {bills.map(({ rule, date, days, baseAmount, currency, source }) => {
            const category = findCategory(rule.type, rule.categoryId);
            const isIncome = rule.type === 'income';
            const soon = days <= SOON_DAYS;
            const name = rule.note?.trim() || category?.label || 'Upcoming';
            const amount = baseAmount != null
              ? formatMoneyDisplay(baseAmount, baseCurrency)
              : formatMoneyDisplay(Number(rule.amount) || 0, currency);
            return (
              <TouchableOpacity
                key={rule.id}
                onPress={() => onOpen(source)}
                activeOpacity={0.7}
                style={[styles.card, styles.billCard]}
                accessibilityRole="button"
              >
                <Text style={styles.date}>
                  {date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }).toUpperCase()}
                </Text>
                <Text style={styles.name} numberOfLines={1}>{name}</Text>
                <Text
                  style={[styles.amount, isIncome && { color: colors.accent.income }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {isIncome ? '+' : ''}{amount}
                </Text>
                <View style={[styles.pill, soon && !isIncome && styles.pillSoon]}>
                  <Text style={[styles.pillText, soon && !isIncome && styles.pillTextSoon]}>{whenLabel(days)}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  scroller: { marginRight: -16 },
  row: { gap: 10, paddingRight: 16 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  billCard: { width: 124, padding: 12 },
  emptyCard: { padding: 16 },
  empty: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  date: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  name: { fontSize: 14, fontWeight: '600', marginTop: 8, color: c.text.primary },
  amount: { fontSize: 15, fontWeight: '700', marginTop: 2, color: c.text.primary, fontVariant: ['tabular-nums'] },
  pill: { alignSelf: 'flex-start', marginTop: 8, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: c.bg.surfaceAlt },
  pillSoon: { backgroundColor: c.state.warningSurface },
  pillText: { fontSize: 11.5, fontWeight: '700', color: c.text.secondary },
  pillTextSoon: { color: c.state.warningSurfaceText },
});
