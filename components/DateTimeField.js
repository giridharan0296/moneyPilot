import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import DateTimePicker from './DatePicker';
import { useAndroidDateTimePicker } from '../contexts/AndroidDateTimePickerContext';
import { useTheme, useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { capAtNow, formatFieldTimestamp } from '../lib/formatTimestamp';
import { motion } from '../lib/motion';
import { elevation, radii, spacing } from '../lib/theme';

/**
 * Themed date/datetime field.
 * - iOS / web: bottom sheet with native spinner / datetime input + Cancel / Done
 * - Android: system date → time dialogs at app root (works inside modals)
 */
export default function DateTimeField({
  label = 'Timestamp',
  value,
  onChange,
  mode = 'datetime',
  maximumDate,
  minimumDate,
  hint = 'Tap to change',
  variant = 'field',
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { isDark } = useTheme();
  // Left out, the latest allowed moment is "now" when the user picks; `null`
  // means no limit. Taking "now" once at mount snapped every later time back
  // to the form's opening time, so a new time never seemed to stick.
  const latest = () => (maximumDate === undefined ? new Date() : maximumDate);
  const capToLatest = (date) => {
    const max = latest();
    return max ? capAtNow(date, max) : date;
  };
  const maxDateRef = useRef(latest()); // fixed while the sheet is open

  const androidPicker = useAndroidDateTimePicker();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [draft, setDraft] = useState(() => value ?? new Date());
  const [mounted, setMounted] = useState(false);

  const backdrop = useRef(new Animated.Value(0)).current;
  const sheetY = useRef(new Animated.Value(48)).current;

  useEffect(() => {
    setDraft(value ?? new Date());
  }, [value]);

  const displayText = useMemo(
    () => formatFieldTimestamp(value, mode),
    [value, mode],
  );
  const draftText = useMemo(
    () => formatFieldTimestamp(draft, mode),
    [draft, mode],
  );

  useEffect(() => {
    if (!sheetOpen) return undefined;
    setMounted(true);
    setDraft(value ?? new Date());
    backdrop.setValue(0);
    sheetY.setValue(48);
    Animated.parallel([
      Animated.timing(backdrop, {
        toValue: 1,
        duration: motion.duration.normal,
        easing: motion.easing.out,
        useNativeDriver: true,
      }),
      Animated.spring(sheetY, {
        toValue: 0,
        useNativeDriver: true,
        ...motion.spring.sheet,
      }),
    ]).start();
    return undefined;
  }, [sheetOpen, backdrop, sheetY, value]);

  const closeSheet = () => {
    Animated.parallel([
      Animated.timing(backdrop, {
        toValue: 0,
        duration: motion.duration.fast,
        easing: motion.easing.in,
        useNativeDriver: true,
      }),
      Animated.timing(sheetY, {
        toValue: 48,
        duration: motion.duration.fast,
        easing: motion.easing.in,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        setMounted(false);
        setSheetOpen(false);
      }
    });
  };

  const commitValue = (nextDate) => {
    const capped = capToLatest(nextDate);
    onChange?.(capped);
    setDraft(capped);
  };

  const saveSheet = () => {
    commitValue(draft);
    closeSheet();
  };

  const openField = async () => {
    maxDateRef.current = latest();
    if (Platform.OS === 'android') {
      const picked = await androidPicker?.pickDateTime?.({
        value: value ?? new Date(),
        mode,
        // Left undefined, the picker measures "now" itself when a time is set.
        maximumDate,
        minimumDate,
      });
      if (picked) commitValue(picked);
      return;
    }
    setDraft(value ?? new Date());
    setSheetOpen(true);
  };

  const iosPickerMode = mode === 'date' ? 'date' : 'datetime';

  return (
    <>
      {variant === 'row' ? (
        <TouchableOpacity
          onPress={openField}
          activeOpacity={0.7}
          style={styles.row}
          accessibilityRole="button"
          accessibilityLabel={`${label}: ${displayText}`}
        >
          <Text style={styles.rowLabel}>{label}</Text>
          <Text style={styles.rowValue} numberOfLines={1}>{displayText}</Text>
          <AppIcon name="calendar" size={20} color={themeColors.text.muted} />
        </TouchableOpacity>
      ) : (
        <>
          <Text style={styles.label}>{label}</Text>
          <TouchableOpacity
            onPress={openField}
            activeOpacity={0.7}
            style={styles.chip}
            accessibilityRole="button"
            accessibilityLabel={`${label}: ${displayText}`}
          >
            <View style={styles.chipInner}>
              <AppIcon name="calendar" size={16} color={themeColors.accent.primary} strokeWidth={2} />
              <Text style={styles.chipText}>{displayText}</Text>
            </View>
            <Text style={styles.chipHint}>{hint}</Text>
          </TouchableOpacity>
        </>
      )}

      {sheetOpen && Platform.OS !== 'android' && (
        <Modal
          visible={mounted || sheetOpen}
          transparent
          animationType="none"
          onRequestClose={closeSheet}
          statusBarTranslucent
        >
          <View style={styles.root}>
            <Animated.View style={[styles.backdropFill, { opacity: backdrop }]}>
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={closeSheet}
                accessibilityRole="button"
                accessibilityLabel="Close date picker"
              />
            </Animated.View>

            <Animated.View style={{ transform: [{ translateY: sheetY }] }}>
              <SafeAreaView edges={['bottom']} style={styles.sheet}>
                <View style={styles.handle} />
                <Text style={styles.sheetEyebrow}>
                  {mode === 'date' ? 'Choose date' : 'Choose date & time'}
                </Text>
                <Text style={styles.sheetTitle}>{draftText}</Text>

                <View style={styles.pickerWrap}>
                  <DateTimePicker
                    value={draft}
                    mode={iosPickerMode}
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    maximumDate={maxDateRef.current ?? undefined}
                    minimumDate={minimumDate}
                    themeVariant={isDark ? 'dark' : 'light'}
                    accentColor={themeColors.accent.primary}
                    textColor={themeColors.text.primary}
                    onChange={(event, selectedDate) => {
                      if (event?.type === 'dismissed') return;
                      if (selectedDate) {
                        setDraft(capToLatest(selectedDate));
                      }
                    }}
                  />
                </View>

                {mode === 'datetime' && (
                  <TouchableOpacity
                    onPress={() => setDraft(capToLatest(new Date()))}
                    style={styles.nowBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.nowBtnText}>Use current date & time</Text>
                  </TouchableOpacity>
                )}

                <View style={styles.actions}>
                  <AppButton
                    label="Cancel"
                    variant="secondary"
                    fullWidth={false}
                    onPress={closeSheet}
                    style={styles.cancelBtn}
                  />
                  <View style={styles.doneSlot}>
                    <AppButton label="Done" onPress={saveSheet} />
                  </View>
                </View>
              </SafeAreaView>
            </Animated.View>
          </View>
        </Modal>
      )}
    </>
  );
}

const makeStyles = (c) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
  },
  rowLabel: { width: 64, fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  rowValue: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: c.text.primary },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    minHeight: 50,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  chipText: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  chipHint: { fontSize: 11, color: c.text.secondary, marginLeft: 8 },
  root: { flex: 1, justifyContent: 'flex-end' },
  backdropFill: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: c.bg.scrim,
  },
  sheet: {
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingBottom: spacing.lg,
    borderTopWidth: 1,
    borderColor: c.border.subtle,
    ...elevation.floating,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.border.subtle,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 12,
  },
  sheetEyebrow: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    color: c.text.muted,
    textTransform: 'uppercase',
  },
  sheetTitle: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.4,
    color: c.text.primary,
    marginTop: 2,
    marginBottom: spacing.md,
  },
  pickerWrap: {
    alignItems: 'center',
    marginBottom: spacing.sm,
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: radii.lg,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  nowBtn: {
    alignSelf: 'center',
    paddingVertical: 8,
    marginBottom: spacing.sm,
  },
  nowBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: c.accent.primary,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: spacing.xs,
  },
  cancelBtn: { minHeight: 54, paddingHorizontal: 20 },
  doneSlot: { flex: 1 },
});
