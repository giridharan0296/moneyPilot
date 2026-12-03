// ----------------------------------------------------------------------------
// reminders — the daily "record today's transactions" alarm.
//
// Uses local notifications (expo-notifications): scheduled on the phone, no
// server, works offline. Settings are kept in the device storage; the OS
// holds the schedule itself, and it is re-asserted on every app start.
//
// Pure helpers (prefs, time maths) are separate from the notification calls so
// they can be tested without a device.
// ----------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { STORAGE_KEYS } from '../constants';
import {
  DAILY_ID_PREFIX,
  DEFAULTS,
  dailyReminderDates,
  dailyReminderId,
  formatReminderTime,
  normalizeReminderPrefs,
} from './reminderTime';
import { DUE_ID_PREFIX } from './dueReminders';
import { isExpoGo } from './runtime';
import { readStored, writeStored } from './safeStorage';

// The old single repeating alarm; cancelled on every sync so phones that
// still have it switch to the per-day schedule.
const LEGACY_DAILY_ID = 'daily-transaction-reminder';
const REMINDER_CHANNEL = 'reminders';

export { formatReminderTime };

// ---- stored preferences -------------------------------------------------------

let cache = { ...DEFAULTS };
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(cache));
}

export function loadReminderPrefs() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.reminder_prefs).then((raw) => {
      if (raw) {
        try { cache = normalizeReminderPrefs(JSON.parse(raw)); } catch { /* keep defaults */ }
      }
      emit();
      return cache;
    });
  }
  // Resolve with the CURRENT value, not the one from the first load: a later
  // caller (a screen opening) must not get a stale copy.
  return loadPromise.then(() => cache);
}

export async function updateReminderPrefs(patch) {
  await loadReminderPrefs();
  cache = normalizeReminderPrefs({ ...cache, ...patch });
  await writeStored(STORAGE_KEYS.reminder_prefs, JSON.stringify(cache));
  emit();
  return cache;
}

export function useReminderPrefs() {
  const [value, setValue] = useState(cache);
  useEffect(() => {
    listeners.add(setValue);
    loadReminderPrefs().then(setValue);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

// ---- notifications --------------------------------------------------------------

function notifications() {
  // Expo Go does not ship every module expo-notifications needs (for example
  // ExpoTopicSubscriptionModule), so importing it there throws.
  if (isExpoGo()) return null;
  try {
    return require('expo-notifications');
  } catch {
    return null;
  }
}

export function areNotificationsAvailable() {
  return notifications() != null;
}

let initialised = false;

/** Show notifications while the app is open, and create the Android channel. */
async function initNotifications() {
  const N = notifications();
  if (!N || initialised) return;
  initialised = true;
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync(REMINDER_CHANNEL, {
      name: 'Reminders',
      importance: N.AndroidImportance.DEFAULT,
    });
  }
}

/** 'granted' | 'denied' | 'undetermined' | 'unavailable' */
export async function getReminderPermission() {
  const N = notifications();
  if (!N) return 'unavailable';
  const { status } = await N.getPermissionsAsync();
  return status;
}

/** Asks the OS if needed. Returns true when notifications are allowed. */
export async function ensureReminderPermission() {
  const N = notifications();
  if (!N) return false;
  await initNotifications();
  const current = await N.getPermissionsAsync();
  if (current.status === 'granted') return true;
  if (current.canAskAgain === false) return false;
  const asked = await N.requestPermissionsAsync();
  return asked.status === 'granted';
}

/**
 * Make the phone's schedule match `prefs`: one notification per day for the
 * next month at the chosen time, none when off. Today's is left out when
 * `recordedToday` — no nagging after you've already added something.
 * Safe to call repeatedly: earlier daily notifications are cancelled first.
 */
// One sync at a time: Settings and RemindersSync can both ask at once, and
// interleaved cancel/schedule calls could leave a day doubled or missing.
let dailyQueue = Promise.resolve();
export function syncReminders(prefs, options) {
  dailyQueue = dailyQueue.catch(() => {}).then(() => syncDailyNow(prefs, options));
  return dailyQueue;
}

async function syncDailyNow(prefs, { recordedToday = false, now = new Date() } = {}) {
  const N = notifications();
  if (!N) return;
  await initNotifications();
  await N.cancelScheduledNotificationAsync(LEGACY_DAILY_ID).catch(() => {});
  const pending = await N.getAllScheduledNotificationsAsync().catch(() => []);
  for (const n of pending) {
    if (String(n.identifier).startsWith(DAILY_ID_PREFIX)) {
      await N.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
    }
  }
  if (!prefs.dailyEnabled) return;
  if ((await getReminderPermission()) !== 'granted') return;
  const dates = dailyReminderDates({ hour: prefs.hour, minute: prefs.minute, now, recordedToday });
  for (const at of dates) {
    await N.scheduleNotificationAsync({
      identifier: dailyReminderId(at),
      content: {
        title: 'Record today’s transactions',
        body: 'Take a minute to add what you spent or earned today.',
      },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: at, channelId: REMINDER_CHANNEL },
    }).catch((e) => console.warn('Could not schedule daily reminder:', e));
  }
}

/**
 * Make the phone's pending "due soon" notifications equal `list` (from
 * lib/dueReminders). Earlier ones are cancelled first, so a bill that was paid
 * or edited never fires a stale reminder.
 */
export async function syncDueReminders(list) {
  const N = notifications();
  if (!N) return;
  await initNotifications();
  const pending = await N.getAllScheduledNotificationsAsync();
  for (const n of pending) {
    if (String(n.identifier).startsWith(DUE_ID_PREFIX)) {
      await N.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
    }
  }
  if (!list.length || (await getReminderPermission()) !== 'granted') return;
  for (const r of list) {
    await N.scheduleNotificationAsync({
      identifier: r.id,
      content: { title: r.title, body: r.body },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: REMINDER_CHANNEL },
    }).catch((e) => console.warn('Could not schedule reminder:', e));
  }
}

/** Show a notification now (budget alerts). Does nothing without permission. */
export async function sendLocalNotification(title, body) {
  const N = notifications();
  if (!N) return;
  await initNotifications();
  if ((await getReminderPermission()) !== 'granted') return;
  await N.scheduleNotificationAsync({
    content: { title, body },
    trigger: Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL } : null,
  });
}

/** Fire one notification right away so the user can see how it looks. */
export async function sendTestNotification() {
  const N = notifications();
  if (!N) throw new Error('Notifications are not available in this build.');
  if (!(await ensureReminderPermission())) {
    throw new Error('Notifications are turned off for this app.');
  }
  await N.scheduleNotificationAsync({
    content: {
      title: 'Record today’s transactions',
      body: 'This is how your daily reminder will look.',
    },
    trigger: null,
  });
}
