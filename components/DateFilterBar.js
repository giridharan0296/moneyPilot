import { useState } from 'react';
import {
  Platform,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import DateTimePicker from './DatePicker';
import AppIcon from './AppIcon';
import PressableScale from './PressableScale';
import { useDateFilter } from '../contexts/DateFilterContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

// ----------------------------------------------------------------------------
// DateFilterBar — slim period control shared by Dashboard + Transactions.
//
// Layout:
//   ┌──────────────────────────────────────┐
//   │  Month │ Week │ FY │ Custom │ All         │  ← segmented pill track
//   │     ‹    July 2026    ›              │  ← period nav (month/week)
//   └──────────────────────────────────────┘
//
// Custom → From / To date chips. All → quiet “All time” label.
// Tap the period label to jump to the current month/week.
// ----------------------------------------------------------------------------

export const MODE_OPTIONS = [
  { kind: 'month',  label: 'Month' },
  { kind: 'week',   label: 'Week' },
  { kind: 'fy',     label: 'FY' },
  { kind: 'custom', label: 'Custom' },
  { kind: 'all',    label: 'All' },
];

// `modes` lets a screen trim the options. With a single mode the switcher is
// hidden (Reports' Custom passes only the From / To dates).
export default function DateFilterBar({ modes = MODE_OPTIONS, style }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    kind,
    label,
    canShift,
    canShiftForward,
    setKind,
    goPrev,
    goNext,
    jumpToCurrent,
    filter,
    setCustomRange,
  } = useDateFilter();

  return (
    <View style={[styles.container, style]}>
      {modes.length > 1 && (
      <View style={styles.segmentTrack}>
        {modes.map((m) => {
          const active = m.kind === kind;
          return (
            <PressableScale
              key={m.kind}
              onPress={() => setKind(m.kind)}
              haptic
              scaleTo={0.96}
              contentStyle={[styles.segment, active && styles.segmentActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${m.label} period`}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {m.label}
              </Text>
            </PressableScale>
          );
        })}
      </View>
      )}

      {kind === 'all' && (
        <Text style={styles.hint}>All time</Text>
      )}

      {(kind === 'month' || kind === 'week' || kind === 'fy') && (
        <View style={styles.navRow}>
          <TouchableOpacity
            onPress={goPrev}
            disabled={!canShift}
            style={[styles.arrowBtn, !canShift && styles.arrowBtnDisabled]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Previous period"
          >
            <AppIcon
              name="chevron-left"
              size={18}
              color={themeColors.accent.primary}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={jumpToCurrent}
            activeOpacity={0.7}
            style={styles.labelBtn}
            accessibilityRole="button"
            accessibilityLabel={`${label}. Tap to jump to current`}
          >
            <Text style={styles.label}>{label}</Text>
            {kind === 'fy' && (
              <Text style={styles.fyHint}>Indian financial year · 1 Apr – 31 Mar</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={goNext}
            disabled={!canShift || !canShiftForward}
            style={[styles.arrowBtn, (!canShift || !canShiftForward) && styles.arrowBtnDisabled]}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Next period"
          >
            <AppIcon
              name="chevron-right"
              size={18}
              color={themeColors.accent.primary}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
        </View>
      )}

      {kind === 'custom' && (
        <CustomRangeControls
          startDate={filter.startDate}
          endDate={filter.endDate}
          onChange={setCustomRange}
        />
      )}

    </View>
  );
}

// ----------------------------------------------------------------------------
// Two tappable date chips ("From" and "To") that open native date pickers.
// Enforces start <= end automatically.
// ----------------------------------------------------------------------------
function CustomRangeControls({ startDate, endDate, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const [editing, setEditing] = useState(null); // 'start' | 'end' | null

  const handleChange = (event, selectedDate) => {
    setEditing(null);
    if (event.type === 'dismissed' || !selectedDate) return;
    if (editing === 'start') {
      const newEnd = selectedDate > endDate ? selectedDate : endDate;
      onChange(selectedDate, newEnd);
    } else if (editing === 'end') {
      const newStart = selectedDate < startDate ? selectedDate : startDate;
      onChange(newStart, selectedDate);
    }
  };

  const fmt = (d) =>
    d.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

  return (
    <>
      <View style={styles.customRow}>
        <DateChip label="FROM" value={fmt(startDate)} onPress={() => setEditing('start')} />
        <Text style={styles.customDash}>→</Text>
        <DateChip label="TO" value={fmt(endDate)} onPress={() => setEditing('end')} />
      </View>
      {editing && (
        <DateTimePicker
          value={editing === 'start' ? startDate : endDate}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          maximumDate={new Date()}
          onChange={handleChange}
        />
      )}
    </>
  );
}

function DateChip({ label, value, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity onPress={onPress} style={styles.dateChip} activeOpacity={0.7}>
      <Text style={styles.dateChipLabel}>{label}</Text>
      <Text style={styles.dateChipValue}>{value}</Text>
    </TouchableOpacity>
  );
}

const makeStyles = (c) => ({
  container: {
    marginBottom: 14,
    gap: 8,
  },

  segmentTrack: {
    flexDirection: 'row',
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  segment: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentActive: {
    backgroundColor: c.bg.surface,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.secondary,
  },
  segmentTextActive: {
    fontWeight: '700',
    color: c.accent.primary,
  },

  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  arrowBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  arrowBtnDisabled: {
    opacity: 0.35,
  },
  labelBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  label: {
    fontSize: 15,
    fontWeight: '700',
    color: c.text.primary,
  },
  fyHint: {
    fontSize: 10,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 2,
    textAlign: 'center',
  },

  hint: {
    fontSize: 13,
    fontWeight: '600',
    color: c.text.secondary,
    textAlign: 'center',
    paddingVertical: 6,
  },

  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  customDash: {
    fontSize: 13,
    color: c.text.muted,
    fontWeight: '700',
  },
  dateChip: {
    flex: 1,
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  dateChipLabel: {
    fontSize: 9,
    color: c.text.secondary,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  dateChipValue: {
    fontSize: 13,
    color: c.text.primary,
    fontWeight: '600',
    marginTop: 2,
  },
});
