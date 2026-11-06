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
