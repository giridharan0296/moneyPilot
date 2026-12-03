// ----------------------------------------------------------------------------
// SettingsPeriodsScreen — which day the week starts on and which date the
// month starts on. These set what "this week" and "this month" mean for Home,
// budgets, month close and the period filter.
// ----------------------------------------------------------------------------

import { useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import SegmentedControl from '../components/SegmentedControl';
import { useThemedStyles } from '../contexts/ThemeContext';
import {
  MAX_MONTH_START_DAY,
  WEEKDAY_NAMES,
  formatPeriodRange,
  monthPeriodContaining,
} from '../lib/periodCalc';
import { updatePeriodPrefs, usePeriodPrefs } from '../lib/periodPrefs';

const DAYS = Array.from({ length: MAX_MONTH_START_DAY }, (_, i) => i + 1);
const COMMON_MONTH_STARTS = [1, 5, 7, 10, 15, 25];
const SUNDAY = 0;
const MONDAY = 1;

function ordinal(n) {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}

export default function SettingsPeriodsScreen() {
  const styles = useThemedStyles(makeStyles);
  const prefs = usePeriodPrefs();
  const usesOtherWeekday = prefs.weekStartDay !== MONDAY && prefs.weekStartDay !== SUNDAY;
  const usesOtherMonthDay = !COMMON_MONTH_STARTS.includes(prefs.monthStartDay);
  const [showOtherWeekdays, setShowOtherWeekdays] = useState(usesOtherWeekday);
  const [showOtherDays, setShowOtherDays] = useState(usesOtherMonthDay);

  const now = new Date();
  const month = monthPeriodContaining(now, prefs.monthStartDay);

  const weekKey = showOtherWeekdays || usesOtherWeekday ? 'other' : String(prefs.weekStartDay);
  const pickWeek = (key) => {
    if (key === 'other') {
      setShowOtherWeekdays(true);
      return;
    }
    setShowOtherWeekdays(false);
    updatePeriodPrefs({ weekStartDay: Number(key) });
  };

  const renderChip = ({ key, label, selected, onPress, a11yLabel }) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={a11yLabel}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.field}>
        <Text style={styles.sectionLabel}>First day of the week</Text>
        <SegmentedControl
          options={[
            { key: String(MONDAY), label: 'Monday' },
            { key: String(SUNDAY), label: 'Sunday' },
            { key: 'other', label: 'Other' },
          ]}
          value={weekKey}
          onChange={pickWeek}
        />
        {weekKey === 'other' ? (
          <View style={styles.chipRow}>
            {WEEKDAY_NAMES.map((name, day) => (day === MONDAY || day === SUNDAY ? null : renderChip({
              key: name,
              label: name,
              selected: prefs.weekStartDay === day,
              onPress: () => updatePeriodPrefs({ weekStartDay: day }),
              a11yLabel: `Week starts on ${name}`,
            })))}
          </View>
        ) : null}
      </View>

      <View style={styles.field}>
        <Text style={styles.sectionLabel}>Your month starts on</Text>
        <Text style={styles.small}>Pick your salary day if you plan by pay cycle.</Text>
        <View style={styles.chipRow}>
          {COMMON_MONTH_STARTS.map((day) => renderChip({
            key: String(day),
            label: ordinal(day),
            selected: prefs.monthStartDay === day && !showOtherDays,
            onPress: () => {
              setShowOtherDays(false);
              updatePeriodPrefs({ monthStartDay: day });
            },
            a11yLabel: `Month starts on the ${ordinal(day)}`,
          }))}
          {renderChip({
            key: 'other',
            label: usesOtherMonthDay ? ordinal(prefs.monthStartDay) : 'Other',
            selected: usesOtherMonthDay || showOtherDays,
            onPress: () => setShowOtherDays(true),
            a11yLabel: 'Choose another day',
          })}
        </View>
        {showOtherDays ? (
          <View style={styles.dayGrid}>
            {DAYS.map((day) => {
              const selected = prefs.monthStartDay === day;
              return (
                <TouchableOpacity
                  key={day}
                  onPress={() => updatePeriodPrefs({ monthStartDay: day })}
                  style={[styles.dayCell, selected && styles.chipSelected]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Month starts on the ${ordinal(day)}`}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{day}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
        {showOtherDays ? <Text style={styles.small}>Up to the 28th, so every month has that date.</Text> : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionLabel}>Your current month</Text>
        <Text style={styles.period}>{formatPeriodRange(month.start, month.end)}</Text>
        <Text style={styles.small}>Budgets, Home and reports all follow this period.</Text>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },
  field: { gap: 6 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  dayGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  dayCell: {
    width: '12.5%', minWidth: 36, aspectRatio: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  card: {
    backgroundColor: c.bg.surface,
    borderColor: c.border.subtle,
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    gap: 6,
  },
  period: { fontSize: 18, fontWeight: '700', color: c.text.primary },
});
