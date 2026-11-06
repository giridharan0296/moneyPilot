// ----------------------------------------------------------------------------
// SettingsRemindersScreen — "Alarm setting": a daily reminder to record the
// day's transactions (the same idea as Money Manager's Alarm Setting).
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useState } from 'react';
import { Alert, Linking, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';

import { InfoCallout, SectionHeader } from '../components/UiPrimitives';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { radii, spacing } from '../lib/theme';
import {
  areNotificationsAvailable,
  ensureReminderPermission,
  formatReminderTime,
  getReminderPermission,
  sendTestNotification,
  shiftReminderTime,
  syncReminders,
  updateReminderPrefs,
  useReminderPrefs,
} from '../lib/reminders';

const PRESETS = [
  { hour: 8, minute: 0 },
  { hour: 13, minute: 0 },
  { hour: 18, minute: 0 },
  { hour: 21, minute: 0 },
];

function Stepper({ label, value, onMinus, onPlus, styles }) {
  return (
    <View style={styles.stepper}>
      <Text style={styles.stepperLabel}>{label}</Text>
      <View style={styles.stepperRow}>
        <TouchableOpacity style={styles.stepBtn} onPress={onMinus} accessibilityRole="button" accessibilityLabel={`${label} down`}>
          <Text style={styles.stepBtnText}>−</Text>
        </TouchableOpacity>
        <Text style={styles.stepValue}>{value}</Text>
        <TouchableOpacity style={styles.stepBtn} onPress={onPlus} accessibilityRole="button" accessibilityLabel={`${label} up`}>
          <Text style={styles.stepBtnText}>+</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// "How many days ahead" choices for a reminder.
function LeadChips({ value, options, onPick, styles, accent }) {
  return (
    <View style={styles.chipRow}>
      {options.map((n) => {
        const selected = value === n;
        return (
          <TouchableOpacity
            key={n}
            onPress={() => onPick(n)}
            style={[styles.chip, selected && { backgroundColor: accent, borderColor: accent }]}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'} before`}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
              {n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'} before`}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function SettingsRemindersScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { showToast } = useToast();
  const prefs = useReminderPrefs();
  const [permission, setPermission] = useState('undetermined');
  const available = areNotificationsAvailable();
  const accent = colors.accent.primary;

  const refreshPermission = useCallback(() => {
    getReminderPermission().then(setPermission).catch(() => setPermission('unavailable'));
  }, []);
  useEffect(refreshPermission, [refreshPermission]);

  // Save, then make the phone's schedule match.
  const save = async (patch) => {
    const next = await updateReminderPrefs(patch);
    await syncReminders(next);
    return next;
  };

  const toggle = async (on) => {
    try {
      if (on && !(await ensureReminderPermission())) {
        refreshPermission();
        Alert.alert(
          'Notifications are off',
          'Allow notifications for this app in your phone settings to get the daily reminder.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      await save({ dailyEnabled: on });
      refreshPermission();
      if (on) showToast(`Reminder set for ${formatReminderTime(prefs.hour, prefs.minute)}`, { variant: 'success', duration: 1800 });
    } catch (e) {
      showToast(e?.message ?? 'Could not set the reminder', { variant: 'error' });
    }
  };

  // A switch for something other than the daily reminder.
  const toggleFlag = async (key, on) => {
    try {
      if (on && !(await ensureReminderPermission())) {
        refreshPermission();
        Alert.alert(
          'Notifications are off',
          'Allow notifications for this app in your phone settings to get these reminders.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Open settings', onPress: () => Linking.openSettings() },
          ],
        );
        return;
      }
      await updateReminderPrefs({ [key]: on });
      refreshPermission();
    } catch (e) {
      showToast(e?.message ?? 'Could not save', { variant: 'error' });
    }
  };
  const setLead = (key, value) => updateReminderPrefs({ [key]: value })
    .catch((e) => showToast(e?.message ?? 'Could not save', { variant: 'error' }));

  const setTime = (time) => save(time).catch((e) => showToast(e?.message ?? 'Could not save', { variant: 'error' }));
  const shift = (delta) => setTime(shiftReminderTime(prefs.hour, prefs.minute, delta));

  const test = async () => {
    try {
      await sendTestNotification();
      refreshPermission();
    } catch (e) {
      showToast(e?.message ?? 'Could not send a test', { variant: 'error' });
    }
  };

  if (!available) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <SectionHeader icon="bell" title="Alarm setting" subtitle="Daily reminder to record your transactions" />
        <InfoCallout icon="info" title="Not available in this build" body="Reminders need the installed app. They are not available in Expo Go." compact />
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <SectionHeader icon="bell" title="Alarm setting" subtitle="Daily reminder to record your transactions" />

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>Daily reminder</Text>
            <Text style={styles.hint}>
              {prefs.dailyEnabled
                ? `Every day at ${formatReminderTime(prefs.hour, prefs.minute)}`
                : 'Off'}
            </Text>
          </View>
          <Switch
            value={prefs.dailyEnabled}
            onValueChange={toggle}
            trackColor={{ false: colors.bg.surfaceAlt, true: accent + '88' }}
            thumbColor={prefs.dailyEnabled ? accent : colors.bg.surface}
          />
        </View>

        {prefs.dailyEnabled ? (
          <>
            <Text style={styles.time}>{formatReminderTime(prefs.hour, prefs.minute)}</Text>
            <View style={styles.steppers}>
              <Stepper label="Hour" value={String(prefs.hour % 12 === 0 ? 12 : prefs.hour % 12)} styles={styles}
                onMinus={() => shift(-60)} onPlus={() => shift(60)} />
              <Stepper label="Minute" value={String(prefs.minute).padStart(2, '0')} styles={styles}
                onMinus={() => shift(-5)} onPlus={() => shift(5)} />
              <Stepper label="AM / PM" value={prefs.hour >= 12 ? 'PM' : 'AM'} styles={styles}
                onMinus={() => shift(-720)} onPlus={() => shift(720)} />
            </View>
            <View style={styles.chipRow}>
              {PRESETS.map((p) => {
                const selected = p.hour === prefs.hour && p.minute === prefs.minute;
                return (
                  <TouchableOpacity
                    key={`${p.hour}:${p.minute}`}
                    onPress={() => setTime(p)}
                    style={[styles.chip, selected && { backgroundColor: accent, borderColor: accent }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {formatReminderTime(p.hour, p.minute)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>Bills and EMIs</Text>
            <Text style={styles.hint}>
              {prefs.billsEnabled ? 'Recurring bills, planned payments and loan EMIs, at 9:00 AM.' : 'Off'}
            </Text>
          </View>
          <Switch
            value={prefs.billsEnabled}
            onValueChange={(on) => toggleFlag('billsEnabled', on)}
            trackColor={{ false: colors.bg.surfaceAlt, true: accent + '88' }}
            thumbColor={prefs.billsEnabled ? accent : colors.bg.surface}
          />
        </View>
        {prefs.billsEnabled ? (
          <LeadChips value={prefs.billsDaysBefore} options={[0, 1, 2, 3, 7]} onPick={(v) => setLead('billsDaysBefore', v)} styles={styles} accent={accent} />
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>Insurance renewals</Text>
            <Text style={styles.hint}>{prefs.renewalsEnabled ? 'Before each active policy renews, at 9:00 AM.' : 'Off'}</Text>
          </View>
          <Switch
            value={prefs.renewalsEnabled}
            onValueChange={(on) => toggleFlag('renewalsEnabled', on)}
            trackColor={{ false: colors.bg.surfaceAlt, true: accent + '88' }}
            thumbColor={prefs.renewalsEnabled ? accent : colors.bg.surface}
          />
        </View>
        {prefs.renewalsEnabled ? (
          <LeadChips value={prefs.renewalDaysBefore} options={[1, 7, 14, 30]} onPick={(v) => setLead('renewalDaysBefore', v)} styles={styles} accent={accent} />
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowCopy}>
            <Text style={styles.rowTitle}>Budget alerts</Text>
            <Text style={styles.hint}>
              {prefs.budgetAlertsEnabled ? 'When a budget reaches 80% and again at 100%.' : 'Off'}
            </Text>
          </View>
          <Switch
            value={prefs.budgetAlertsEnabled}
            onValueChange={(on) => toggleFlag('budgetAlertsEnabled', on)}
            trackColor={{ false: colors.bg.surfaceAlt, true: accent + '88' }}
            thumbColor={prefs.budgetAlertsEnabled ? accent : colors.bg.surface}
          />
        </View>
      </View>

      {permission === 'denied' ? (
        <InfoCallout
          icon="alert-triangle"
          title="Notifications are blocked"
          body="Turn them on in your phone settings to get the reminder."
          compact
        />
      ) : null}

      <TouchableOpacity style={styles.ghostBtn} onPress={test} accessibilityRole="button">
        <Text style={styles.ghostText}>Send a test notification</Text>
      </TouchableOpacity>
      {permission === 'denied' ? (
        <TouchableOpacity style={styles.ghostBtn} onPress={() => Linking.openSettings()} accessibilityRole="button">
          <Text style={styles.ghostText}>Open phone settings</Text>
        </TouchableOpacity>
      ) : null}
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
    gap: spacing.md,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowCopy: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15, fontWeight: '800', color: c.text.primary },
  hint: { fontSize: 12, color: c.text.secondary, marginTop: 2 },
  time: { fontSize: 34, fontWeight: '800', color: c.text.primary, textAlign: 'center', marginTop: spacing.xs },
  steppers: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  stepper: { flex: 1, alignItems: 'center', gap: spacing.xs },
  stepperLabel: { fontSize: 11, fontWeight: '700', color: c.text.muted, textTransform: 'uppercase' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepBtn: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: c.border.strong, backgroundColor: c.bg.surfaceAlt,
  },
  stepBtnText: { fontSize: 20, fontWeight: '700', color: c.text.primary, lineHeight: 22 },
  stepValue: { minWidth: 32, textAlign: 'center', fontSize: 17, fontWeight: '800', color: c.text.primary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt,
  },
  chipText: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  chipTextSelected: { color: c.text.onHero },
  ghostBtn: {
    minHeight: 46, borderRadius: radii.lg, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: c.border.strong, backgroundColor: c.bg.surface,
  },
  ghostText: { fontSize: 14, fontWeight: '700', color: c.text.primary },
});
