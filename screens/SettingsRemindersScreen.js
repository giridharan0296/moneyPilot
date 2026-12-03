// ----------------------------------------------------------------------------
// SettingsRemindersScreen — "Reminders": a daily reminder to record the
// day's transactions (the same idea as Money Manager's Alarm Setting).
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useState } from 'react';
import { Linking, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

import FormScreen from '../components/FormScreen';
import { InfoCallout } from '../components/UiPrimitives';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { hasRecordedOn } from '../lib/reminderTime';
import {
  areNotificationsAvailable,
  ensureReminderPermission,
  formatReminderTime,
  getReminderPermission,
  sendTestNotification,
  syncReminders,
  updateReminderPrefs,
  useReminderPrefs,
} from '../lib/reminders';
import { showDialog } from '../lib/dialog';

const twoDigits = (n) => String(n).padStart(2, '0');
const hour12Of = (hour) => (hour % 12 === 0 ? 12 : hour % 12);

// One box of the time ("09" or "30"). Typing is held in a draft and only
// saved when the box is left, so a half-typed "1" never reschedules anything.
function TimeBox({ value, min, max, label, onCommit, styles, colors }) {
  const [draft, setDraft] = useState(twoDigits(value));
  useEffect(() => setDraft(twoDigits(value)), [value]);

  const commit = () => {
    const n = Number(draft);
    if (draft === '' || !Number.isInteger(n) || n < min || n > max) {
      setDraft(twoDigits(value));
      return;
    }
    setDraft(twoDigits(n));
    if (n !== value) onCommit(n);
  };

  return (
    <TextInput
      style={styles.timeBox}
      value={draft}
      onChangeText={(t) => setDraft(t.replace(/[^0-9]/g, '').slice(0, 2))}
      onEndEditing={commit}
      keyboardType="number-pad"
      maxLength={2}
      selectTextOnFocus
      selectionColor={colors.accent.primary}
      accessibilityLabel={label}
    />
  );
}

// "How many days ahead" choices for a reminder.
function LeadChips({ value, options, onPick, styles }) {
  return (
    <View style={styles.chipRow}>
      {options.map((n) => {
        const selected = value === n;
        const label = n === 0 ? 'On the day' : `${n} day${n === 1 ? '' : 's'} before`;
        return (
          <TouchableOpacity
            key={n}
            onPress={() => onPick(n)}
            style={[styles.chip, selected && styles.chipSelected]}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityLabel={label}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function leadText(days) {
  if (days === 0) return 'On the day';
  return days === 1 ? 'The day before' : `${days} days before`;
}

export default function SettingsRemindersScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { showToast } = useToast();
  const { expenses, income, investments } = useTransactions();
  const prefs = useReminderPrefs();
  const [permission, setPermission] = useState('undetermined');
  const available = areNotificationsAvailable();

  const refreshPermission = useCallback(() => {
    getReminderPermission().then(setPermission).catch(() => setPermission('unavailable'));
  }, []);
  useEffect(refreshPermission, [refreshPermission]);

  // Save, then make the phone's schedule match.
  const save = async (patch) => {
    const next = await updateReminderPrefs(patch);
    await syncReminders(next, { recordedToday: hasRecordedOn([expenses, income, investments]) });
    return next;
  };

  const toggle = async (on) => {
    try {
      if (on && !(await ensureReminderPermission())) {
        refreshPermission();
        showDialog(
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
        showDialog(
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

  const isPm = prefs.hour >= 12;
  const setHour12 = (h12) => setTime({ hour: (h12 % 12) + (isPm ? 12 : 0), minute: prefs.minute });
  const setMinute = (minute) => setTime({ hour: prefs.hour, minute });
  const setPm = (pm) => {
    if (pm !== isPm) setTime({ hour: (prefs.hour % 12) + (pm ? 12 : 0), minute: prefs.minute });
  };

  const test = async () => {
    try {
      await sendTestNotification();
      refreshPermission();
    } catch (e) {
      showToast(e?.message ?? 'Could not send a test', { variant: 'error' });
    }
  };

  const switchColors = {
    trackColor: { false: colors.bg.surfaceAlt, true: colors.accent.primary },
    thumbColor: colors.text.onHero,
  };

  if (!available) {
    return (
      <FormScreen style={styles.screen} contentContainerStyle={styles.container}>
        <InfoCallout icon="info" title="Not available in this build" body="Reminders need the installed app. They are not available in Expo Go." compact />
      </FormScreen>
    );
  }

  return (
    <FormScreen style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.dailyCard}>
        <View style={styles.dailyHead}>
          <View style={styles.rowCopy}>
            <Text style={styles.name}>Daily reminder</Text>
            <Text style={styles.small}>A nudge to record your transactions. Skipped on days you've already added one.</Text>
          </View>
          <Switch value={prefs.dailyEnabled} onValueChange={toggle} {...switchColors} accessibilityLabel="Daily reminder" />
        </View>

        {prefs.dailyEnabled ? (
          <View style={styles.timeRow}>
            <TimeBox
              value={hour12Of(prefs.hour)}
              min={1}
              max={12}
              label="Reminder hour"
              onCommit={setHour12}
              styles={styles}
              colors={colors}
            />
            <Text style={styles.timeColon}>:</Text>
            <TimeBox
              value={prefs.minute}
              min={0}
              max={59}
              label="Reminder minute"
              onCommit={setMinute}
              styles={styles}
              colors={colors}
            />
            <View style={styles.ampm}>
              {[['AM', false], ['PM', true]].map(([label, pm]) => {
                const selected = pm === isPm;
                return (
                  <TouchableOpacity
                    key={label}
                    onPress={() => setPm(pm)}
                    style={[styles.ampmItem, selected && styles.ampmItemSelected]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.ampmText, selected && styles.ampmTextSelected]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}
      </View>

      <View>
        <Text style={styles.sectionLabel}>Alerts</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowHead}>
              <View style={styles.rowCopy}>
                <Text style={styles.name}>Bills and EMIs</Text>
                <Text style={styles.small}>
                  {prefs.billsEnabled
                    ? `Bills, planned payments and loan EMIs. ${leadText(prefs.billsDaysBefore)}, at 9:00 AM`
                    : 'Bills, planned payments and loan EMIs'}
                </Text>
              </View>
              <Switch
                value={prefs.billsEnabled}
                onValueChange={(on) => toggleFlag('billsEnabled', on)}
                {...switchColors}
                accessibilityLabel="Bills and EMIs"
              />
            </View>
            {prefs.billsEnabled ? (
              <LeadChips value={prefs.billsDaysBefore} options={[0, 1, 2, 3, 7]} onPick={(v) => setLead('billsDaysBefore', v)} styles={styles} />
            ) : null}
          </View>

          <View style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowHead}>
              <View style={styles.rowCopy}>
                <Text style={styles.name}>Insurance renewals</Text>
                <Text style={styles.small}>
                  {prefs.renewalsEnabled
                    ? `${leadText(prefs.renewalDaysBefore)} renewal, at 9:00 AM`
                    : 'Before each active policy renews'}
                </Text>
              </View>
              <Switch
                value={prefs.renewalsEnabled}
                onValueChange={(on) => toggleFlag('renewalsEnabled', on)}
                {...switchColors}
                accessibilityLabel="Insurance renewals"
              />
            </View>
            {prefs.renewalsEnabled ? (
              <LeadChips value={prefs.renewalDaysBefore} options={[1, 7, 14, 30]} onPick={(v) => setLead('renewalDaysBefore', v)} styles={styles} />
            ) : null}
          </View>

          <View style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowHead}>
              <View style={styles.rowCopy}>
                <Text style={styles.name}>Budget alerts</Text>
                <Text style={styles.small}>At 80% and 100% of a budget</Text>
              </View>
              <Switch
                value={prefs.budgetAlertsEnabled}
                onValueChange={(on) => toggleFlag('budgetAlertsEnabled', on)}
                {...switchColors}
                accessibilityLabel="Budget alerts"
              />
            </View>
          </View>
        </View>
      </View>

      <Text style={styles.footnote}>If notifications are blocked, turn them on in your phone's settings.</Text>

      <View style={styles.links}>
        <TouchableOpacity onPress={test} accessibilityRole="button" hitSlop={8}>
          <Text style={styles.link}>Send a test notification</Text>
        </TouchableOpacity>
        {permission === 'denied' ? (
          <TouchableOpacity onPress={() => Linking.openSettings()} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>Open phone settings</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </FormScreen>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase', marginBottom: 8 },
  card: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18 },
  dailyCard: {
    backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18, padding: 16, gap: 12,
  },
  dailyHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  row: { paddingVertical: 12, paddingHorizontal: 14, gap: 10 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  footnote: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, paddingHorizontal: 4 },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  timeBox: {
    width: 78, height: 62, borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle,
    backgroundColor: c.bg.surface, color: c.text.primary, fontSize: 24, fontWeight: '800',
    textAlign: 'center', paddingVertical: 0, fontVariant: ['tabular-nums'],
  },
  timeColon: { fontSize: 24, fontWeight: '800', color: c.text.primary },
  ampm: { marginLeft: 8, backgroundColor: c.bg.surfaceAlt, borderRadius: 14, padding: 4, gap: 2 },
  ampmItem: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 11, alignItems: 'center' },
  ampmItemSelected: { backgroundColor: c.bg.surface },
  ampmText: { fontSize: 13.5, fontWeight: '600', color: c.text.secondary },
  ampmTextSelected: { fontWeight: '700', color: c.accent.primary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, paddingHorizontal: 4 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
