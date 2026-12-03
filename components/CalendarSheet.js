import { useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import {
  isDayAllowed, isSameDay, monthGrid, moveToYear, quickDays, weekdayLabels, yearRange,
} from '../lib/calendarGrid';
import { getPeriodPrefs } from '../lib/periodPrefs';

const CELL_HEIGHT = 44;
// Weekday headings plus six weeks; the year list uses the same height.
const BODY_HEIGHT = CELL_HEIGHT * 7;
const YEAR_COLUMNS = 4;

/**
 * Month-grid date picker in a bottom sheet. Tapping or holding the month
 * title swaps the grid for a list of years.
 * onDone(date) keeps the time of day from `value`; onCancel() closes it.
 */
export default function CalendarSheet({ value, minimumDate, maximumDate, onDone, onCancel }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const initial = value instanceof Date && !Number.isNaN(value.getTime()) ? value : new Date();
  const [selected, setSelected] = useState(initial);
  const [month, setMonth] = useState({ year: initial.getFullYear(), month: initial.getMonth() });
  const [pickingYear, setPickingYear] = useState(false);
  const yearScroll = useRef(null);

  const { weekStartDay } = getPeriodPrefs();
  const cells = useMemo(() => monthGrid(month.year, month.month, weekStartDay), [month, weekStartDay]);
  const headings = useMemo(() => weekdayLabels(weekStartDay), [weekStartDay]);
  const shortcuts = useMemo(() => quickDays(new Date(), minimumDate, maximumDate), [minimumDate, maximumDate]);
  const years = useMemo(() => yearRange(minimumDate, maximumDate), [minimumDate, maximumDate]);

  // Open the year list with the shown year in the middle.
  const scrollToShownYear = () => {
    const row = Math.floor(Math.max(0, years.indexOf(month.year)) / YEAR_COLUMNS);
    const y = Math.max(0, row * CELL_HEIGHT - (BODY_HEIGHT - CELL_HEIGHT) / 2);
    yearScroll.current?.scrollTo({ y, animated: false });
  };

  const pickYear = (year) => {
    const day = moveToYear(selected, year, minimumDate, maximumDate);
    setSelected(day);
    setMonth({ year: day.getFullYear(), month: day.getMonth() });
    setPickingYear(false);
  };

  const shift = (by) => setMonth(({ year, month: current }) => {
    const next = new Date(year, current + by, 1);
    return { year: next.getFullYear(), month: next.getMonth() };
  });

  // A month is reachable if any of its days can be picked.
  const canGoBack = !minimumDate || new Date(month.year, month.month, 0) >= new Date(minimumDate.getFullYear(), minimumDate.getMonth(), minimumDate.getDate());
  const canGoForward = !maximumDate || new Date(month.year, month.month + 1, 1) <= maximumDate;

  const choose = (day) => {
    setSelected(day);
    setMonth({ year: day.getFullYear(), month: day.getMonth() });
  };

  const finish = () => {
    const result = new Date(initial);
    result.setFullYear(selected.getFullYear(), selected.getMonth(), selected.getDate());
    onDone(result);
  };

  const monthTitle = new Date(month.year, month.month, 1)
    .toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const arrow = (name, enabled, by, label) => (
    <TouchableOpacity
      onPress={() => shift(by)}
      disabled={!enabled}
      hitSlop={8}
      style={[styles.arrow, !enabled && styles.arrowDisabled]}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <AppIcon name={name} size={20} color={colors.accent.primary} />
    </TouchableOpacity>
  );

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Close date picker">
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <View style={styles.headCopy}>
              <Text style={styles.eyebrow}>CHOOSE DATE</Text>
              <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>
                {selected.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}
              </Text>
            </View>
            <TouchableOpacity onPress={onCancel} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close date picker">
              <AppIcon name="x" size={20} color={colors.text.muted} />
            </TouchableOpacity>
          </View>

          <View style={styles.monthRow}>
            {arrow('chevron-left', canGoBack && !pickingYear, -1, 'Previous month')}
            <TouchableOpacity
              onPress={() => setPickingYear((open) => !open)}
              onLongPress={() => setPickingYear(true)}
              hitSlop={8}
              activeOpacity={0.7}
              style={styles.monthButton}
              accessibilityRole="button"
              accessibilityLabel={`${monthTitle}, choose year`}
              accessibilityState={{ expanded: pickingYear }}
            >
              <Text style={styles.monthTitle}>{monthTitle}</Text>
              <AppIcon name={pickingYear ? 'chevron-up' : 'chevron-down'} size={16} color={colors.text.muted} />
            </TouchableOpacity>
            {arrow('chevron-right', canGoForward && !pickingYear, 1, 'Next month')}
          </View>

          {pickingYear ? (
            <ScrollView ref={yearScroll} style={styles.body} onLayout={scrollToShownYear}>
              <View style={styles.grid}>
                {years.map((year) => {
                  const isShown = year === month.year;
                  return (
                    <View key={year} style={styles.yearCell}>
                      <TouchableOpacity
                        onPress={() => pickYear(year)}
                        activeOpacity={0.7}
                        style={[styles.year, isShown && styles.daySelected]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isShown }}
                      >
                        <Text style={[styles.dayText, isShown && styles.dayTextSelected]}>{year}</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </ScrollView>
          ) : (
            <View style={[styles.grid, styles.body]}>
              {headings.map((heading) => (
                <View key={heading} style={styles.cell}>
                  <Text style={styles.heading}>{heading}</Text>
                </View>
              ))}
              {cells.map((day, index) => {
                if (!day) return <View key={`blank-${index}`} style={styles.cell} />;
                const isSelected = isSameDay(day, selected);
                const allowed = isDayAllowed(day, minimumDate, maximumDate);
                return (
                  <View key={day.getDate()} style={styles.cell}>
                    <TouchableOpacity
                      onPress={() => setSelected(day)}
                      disabled={!allowed}
                      activeOpacity={0.7}
                      style={[styles.day, isSelected && styles.daySelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected, disabled: !allowed }}
                      accessibilityLabel={day.toDateString()}
                    >
                      <Text style={[styles.dayText, !allowed && styles.dayDisabled, isSelected && styles.dayTextSelected]}>
                        {day.getDate()}
                      </Text>
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          )}

          {shortcuts.length > 0 ? (
            <View style={styles.chips}>
              {shortcuts.map((item) => {
                const active = isSameDay(item.date, selected);
                return (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => choose(item.date)}
                    activeOpacity={0.7}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{item.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <View style={styles.actions}>
            <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} />
            <View style={styles.done}>
              <AppButton label="Done" onPress={finish} />
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headCopy: { flex: 1, minWidth: 0 },
  eyebrow: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, marginTop: 2, color: c.text.primary },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  monthButton: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 6, paddingHorizontal: 8 },
  monthTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  arrow: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  arrowDisabled: { opacity: 0.3 },
  body: { height: BODY_HEIGHT },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, height: CELL_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  yearCell: { width: `${100 / YEAR_COLUMNS}%`, height: CELL_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  year: { width: 72, height: 38, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 12, fontWeight: '600', color: c.text.muted },
  day: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: c.accent.primary },
  dayText: { fontSize: 15, fontWeight: '600', color: c.text.primary, fontVariant: ['tabular-nums'] },
  dayDisabled: { color: c.text.muted, opacity: 0.45 },
  dayTextSelected: { fontWeight: '800', color: c.text.inverse },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextActive: { fontWeight: '700', color: c.accent.primary },
  actions: { flexDirection: 'row', gap: 10 },
  done: { flex: 1 },
});
