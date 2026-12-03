import { Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useThemedStyles, useThemeColors } from '../../contexts/ThemeContext';
import { formatMoneyDisplay } from '../../lib/currency';

const DIAL_PATH = 'M30 150A120 120 0 0 1 270 150';
const DIAL_LENGTH = Math.PI * 120;
const SAVINGS_TARGET_PCT = 20;

// Where the month marker sits along the half circle.
function markerPosition(percent) {
  const angle = Math.PI * (Math.min(100, Math.max(0, percent)) / 100);
  return { cx: 150 - 120 * Math.cos(angle), cy: 150 - 120 * Math.sin(angle) };
}

// ----------------------------------------------------------------------------
// TodayHero — safe to spend today, this month's money in and out, and what was
// kept. `safe` is null when no monthly budget is set; the dial then shows only
// how far through the month we are.
// ----------------------------------------------------------------------------
export default function TodayHero({ month, safe, baseCurrency, onOpenBudgets }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const money = (n) => formatMoneyDisplay(n, baseCurrency);
  const isOver = safe != null && safe.over > 0;
  const monthPercent = safe?.monthPercent ?? (month.dayOfMonth / month.daysInMonth) * 100;
  const marker = markerPosition(monthPercent);
  const arcColor = isOver ? colors.text.onHeroNegative : colors.bg.heroDial;
  const arcLength = safe ? DIAL_LENGTH * Math.min(1, safe.usedPercent / 100) : 0;

  let label = 'SPENT THIS MONTH';
  let value = money(month.expense);
  let detail = 'Set a monthly budget to see what is safe to spend';
  if (safe) {
    label = 'SAFE TO SPEND TODAY';
    value = money(safe.perDay);
    detail = isOver
      ? `Over budget by ${money(safe.over)}`
      : `${money(safe.left)} left for ${safe.daysLeft} day${safe.daysLeft === 1 ? '' : 's'}`;
  }

  const stats = [['Income', month.income], ['Spent', month.expense], ['Invested', month.invested]];

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <Text style={styles.eyebrow} numberOfLines={1}>{month.monthLabel.toUpperCase()}</Text>
        <View style={styles.dayPill}>
          <Text style={styles.dayPillText}>Day {month.dayOfMonth} of {month.daysInMonth}</Text>
        </View>
      </View>

      <TouchableOpacity
        onPress={onOpenBudgets}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${value}. ${detail}. Open budgets`}
      >
        <View style={styles.dial}>
          <Svg viewBox="0 0 300 165" width="100%" height={186}>
            <Path d={DIAL_PATH} fill="none" stroke={colors.bg.heroDialTrack} strokeWidth={10} strokeDasharray="2.4 6.6" />
            {arcLength > 0 ? (
              <Path d={DIAL_PATH} fill="none" stroke={arcColor} strokeWidth={10} strokeDasharray={`${arcLength} ${DIAL_LENGTH}`} />
            ) : null}
            <Circle cx={marker.cx} cy={marker.cy} r={6} fill={colors.text.onHero} stroke={colors.bg.hero} strokeWidth={3} />
          </Svg>
          <View style={styles.dialCentre}>
            <Text style={styles.eyebrow}>{label}</Text>
            <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
            <Text style={[styles.detail, isOver && { color: colors.text.onHeroNegative }]} numberOfLines={2}>{detail}</Text>
          </View>
        </View>

        <View style={styles.legend}>
          {safe ? (
            <View style={styles.legendItem}>
              <View style={[styles.legendBar, { backgroundColor: arcColor }]} />
              <Text style={styles.legendText}>Budget {Math.round(safe.usedPercent)}% used</Text>
            </View>
          ) : null}
          <View style={styles.legendItem}>
            <View style={styles.legendDot} />
            <Text style={styles.legendText}>Month {Math.round(monthPercent)}% gone</Text>
          </View>
        </View>
      </TouchableOpacity>

      <View style={styles.stats}>
        {stats.map(([name, amount]) => (
          <View key={name} style={styles.stat}>
            <Text style={styles.statLabel}>{name}</Text>
            <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{money(amount)}</Text>
          </View>
        ))}
      </View>

      <View style={styles.savedRow}>
        {/* "Saved" is income minus spending everywhere (Reports, Net worth,
            next actions, guide). This line is the cash not spent OR
            invested, so it gets its own name; the target is compared with
            the savings rate, the same one the "saved N%" tip uses. */}
        <Text style={styles.savedAmount} numberOfLines={1}>Left after investing {money(month.keptAfterInvesting)}</Text>
        <Text style={styles.legendText} numberOfLines={1}>
          {month.savingsRate != null
            ? `Saved ${Math.round(month.savingsRate)}% · target ${SAVINGS_TARGET_PCT}%`
            : 'No income logged yet.'}
        </Text>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  card: { backgroundColor: c.bg.hero, borderRadius: 24, padding: 20, gap: 14 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  eyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.onHeroMuted },
  dayPill: { backgroundColor: c.bg.heroOverlay, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  dayPillText: { fontSize: 11.5, fontWeight: '700', color: c.text.onHero },
  dial: { height: 186 },
  dialCentre: { position: 'absolute', left: 36, right: 36, top: 74, alignItems: 'center' },
  value: { fontSize: 58, lineHeight: 64, fontWeight: '800', letterSpacing: -1.6, color: c.text.onHero, fontVariant: ['tabular-nums'] },
  detail: { fontSize: 13, color: c.text.onHeroMuted, textAlign: 'center' },
  legend: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 16, marginTop: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBar: { width: 14, height: 5, borderRadius: 3 },
  legendDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: c.text.onHero },
  legendText: { fontSize: 12.5, color: c.text.onHeroMuted },
  stats: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: c.bg.heroOverlay, paddingTop: 14 },
  stat: { flex: 1, paddingRight: 8 },
  statLabel: { fontSize: 11.5, fontWeight: '600', color: c.text.onHeroMuted },
  statValue: { fontSize: 16, fontWeight: '700', marginTop: 2, color: c.text.onHero, fontVariant: ['tabular-nums'] },
  savedRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    borderTopWidth: 1,
    borderTopColor: c.bg.heroOverlay,
    paddingTop: 12,
  },
  savedAmount: { flexShrink: 1, fontSize: 13.5, fontWeight: '700', color: c.text.onHero },
});
