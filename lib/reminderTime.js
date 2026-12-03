// Pure helpers for the daily reminder time and saved settings (no native imports).

export const DEFAULTS = {
  dailyEnabled: false,
  hour: 21,
  minute: 0,
  // Reminders about things that are due. Each fires at 9:00 on the chosen day.
  billsEnabled: false,       // recurring bills, planned payments, loan EMIs
  billsDaysBefore: 1,
  renewalsEnabled: false,    // insurance renewals
  renewalDaysBefore: 7,
  // Notify when a budget reaches 80% and 100% of its limit.
  budgetAlertsEnabled: false,
};

function clampInt(value, min, max, fallback) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function normalizeReminderPrefs(raw) {
  return {
    dailyEnabled: raw?.dailyEnabled === true,
    hour: clampInt(raw?.hour, 0, 23, DEFAULTS.hour),
    minute: clampInt(raw?.minute, 0, 59, DEFAULTS.minute),
    billsEnabled: raw?.billsEnabled === true,
    billsDaysBefore: clampInt(raw?.billsDaysBefore, 0, 14, DEFAULTS.billsDaysBefore),
    renewalsEnabled: raw?.renewalsEnabled === true,
    renewalDaysBefore: clampInt(raw?.renewalDaysBefore, 0, 60, DEFAULTS.renewalDaysBefore),
    budgetAlertsEnabled: raw?.budgetAlertsEnabled === true,
  };
}

/** 21, 5 -> "9:05 PM" */
export function formatReminderTime(hour, minute) {
  const h = clampInt(hour, 0, 23, 0);
  const m = clampInt(minute, 0, 59, 0);
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Move a time by `deltaMinutes`, wrapping around midnight. */
export function shiftReminderTime(hour, minute, deltaMinutes) {
  const day = 24 * 60;
  const total = (((clampInt(hour, 0, 23, 0) * 60 + clampInt(minute, 0, 59, 0) + deltaMinutes) % day) + day) % day;
  return { hour: Math.floor(total / 60), minute: total % 60 };
}

// ---- daily reminder schedule --------------------------------------------------
// The daily reminder is scheduled as one notification per day, DAILY_AHEAD
// days ahead, instead of one repeating alarm, so today's can be dropped once
// something is recorded. Rebuilt on every app open, so it never runs out for
// anyone who opens the app at least once a month.
export const DAILY_AHEAD = 30;
export const DAILY_ID_PREFIX = 'daily-reminder-';

const pad = (n) => String(n).padStart(2, '0');
export const dailyReminderId = (d) => `${DAILY_ID_PREFIX}${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The times the daily reminder should fire, soonest first. */
export function dailyReminderDates({ hour, minute, now = new Date(), recordedToday = false, days = DAILY_AHEAD }) {
  const out = [];
  for (let i = 0; i < days; i += 1) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, hour, minute, 0, 0);
    if (at <= now) continue;
    if (i === 0 && recordedToday) continue;
    out.push(at);
  }
  return out;
}

/**
 * Did the user record anything dated today? Entries made by repeating rules
 * don't count: they appear on their own, so the reminder still has a job.
 */
export function hasRecordedOn(lists, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  for (const list of lists) {
    for (const tx of list ?? []) {
      if (tx?.recurringRuleId) continue;
      const at = new Date(tx?.createdAt);
      if (at.getFullYear() === y && at.getMonth() === m && at.getDate() === d) return true;
    }
  }
  return false;
}
