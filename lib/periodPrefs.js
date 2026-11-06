import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import {
  DEFAULT_MONTH_START_DAY,
  DEFAULT_WEEK_START_DAY,
  clampMonthStartDay,
  clampWeekStartDay,
} from './periodCalc';
import { readStored, writeStored } from './safeStorage';

// The user's week start day and month start date, kept in memory so period
// maths anywhere in the app can read them, and saved on the device.

let prefs = { weekStartDay: DEFAULT_WEEK_START_DAY, monthStartDay: DEFAULT_MONTH_START_DAY };
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(prefs));
}

/** Current settings. A new object each time they change, so it can be a hook/memo dependency. */
export function getPeriodPrefs() {
  return prefs;
}

export function loadPeriodPrefs() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.period_prefs).then((raw) => {
      if (raw) {
        try {
          const p = JSON.parse(raw);
          prefs = {
            weekStartDay: clampWeekStartDay(p?.weekStartDay),
            monthStartDay: clampMonthStartDay(p?.monthStartDay),
          };
        } catch { /* keep defaults */ }
      }
      emit();
      return prefs;
    });
  }
  // Resolve with the CURRENT value, not the one from the first load: a later
  // caller (a screen opening) must not get a stale copy.
  return loadPromise.then(() => prefs);
}

export async function updatePeriodPrefs(patch) {
  await loadPeriodPrefs();
  prefs = {
    weekStartDay: clampWeekStartDay(patch.weekStartDay ?? prefs.weekStartDay),
    monthStartDay: clampMonthStartDay(patch.monthStartDay ?? prefs.monthStartDay),
  };
  await writeStored(STORAGE_KEYS.period_prefs, JSON.stringify(prefs));
  emit();
  return prefs;
}

export function usePeriodPrefs() {
  const [value, setValue] = useState(prefs);
  useEffect(() => {
    listeners.add(setValue);
    loadPeriodPrefs().then(setValue);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}
