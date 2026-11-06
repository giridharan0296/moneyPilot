// ----------------------------------------------------------------------------
// SettingsPeriodsScreen — which day the week starts on and which date the
// month starts on. These set what "this week" and "this month" mean for Home,
// budgets, month close and the period filter.
// ----------------------------------------------------------------------------

import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import {
  MAX_MONTH_START_DAY,
  WEEKDAY_NAMES,
  formatPeriodRange,
  monthPeriodContaining,
  weekStartOf,
} from '../lib/periodCalc';
import { updatePeriodPrefs, usePeriodPrefs } from '../lib/periodPrefs';
import { radii, spacing } from '../lib/theme';

const DAYS = Array.from({ length: MAX_MONTH_START_DAY }, (_, i) => i + 1);

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

export default function SettingsPeriodsScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const prefs = usePeriodPrefs();
  const accent = colors.accent.primary;

  const now = new Date();
  const month = monthPeriodContaining(now, prefs.monthStartDay);
  const weekStart = weekStartOf(now, prefs.weekStartDay);
  const weekEnd = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + 7);

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        <Text style={styles.title}>Week starts on</Text>
        <View style={styles.chipRow}>
          {WEEKDAY_NAMES.map((name, day) => {
            const selected = prefs.weekStartDay === day;
            return (
              <TouchableOpacity
                key={name}
                onPress={() => updatePeriodPrefs({ weekStartDay: day })}
                style={[styles.chip, selected && { backgroundColor: accent, borderColor: accent }]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Week starts on ${name}`}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{name.slice(0, 3)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Month starts on</Text>
        <Text style={styles.hint}>Pick the day your salary arrives or your billing month begins.</Text>
        <View style={styles.dayGrid}>
          {DAYS.map((day) => {
            const selected = prefs.monthStartDay === day;
            return (
              <TouchableOpacity
                key={day}
                onPress={() => updatePeriodPrefs({ monthStartDay: day })}
                style={[styles.dayCell, selected && { backgroundColor: accent, borderColor: accent }]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Month starts on the ${ordinal(day)}`}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{day}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <Text style={styles.hint}>Up to the 28th, so every month has that date.</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Right now</Text>
        <Text style={styles.previewLine}>
          This week: {formatPeriodRange(weekStart, weekEnd)}
        </Text>
        <Text style={styles.previewLine}>
          This month: {formatPeriodRange(month.start, month.end)}
        </Text>
        <Text style={styles.hint}>
          Applies to Home, budgets, month close and the period filter.
        </Text>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, paddingBottom: 48, gap: spacing.md, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: c.bg.surface,
    borderColor: c.border.subtle,
    borderWidth: 1,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  title: { fontSize: 15, fontWeight: '800', color: c.text.primary },
  hint: { fontSize: 12, lineHeight: 17, color: c.text.secondary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    minWidth: 48, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt, alignItems: 'center',
  },
  chipText: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  chipTextSelected: { color: c.text.onHero },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  dayCell: {
    width: '12.2%', minWidth: 36, aspectRatio: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt,
  },
  previewLine: { fontSize: 14, fontWeight: '600', color: c.text.primary },
});
