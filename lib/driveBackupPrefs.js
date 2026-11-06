import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import { readStored, writeStored } from './safeStorage';

// Settings for the Google Drive backup, kept on the device:
//   enabled            auto-backup is on
//   frequency          'daily' | 'weekly'
//   email              the signed-in account, shown in Settings
//   lastDriveBackupAt  ISO time of the last successful upload
//   lastError          message from the last failed attempt, or null

export const FREQUENCIES = [
  { id: 'daily', label: 'Daily', days: 1 },
  { id: 'weekly', label: 'Weekly', days: 7 },
];

const DEFAULTS = {
  enabled: false,
  frequency: 'weekly',
  email: null,
  lastDriveBackupAt: null,
  lastError: null,
};

let cache = { ...DEFAULTS };
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(cache));
}

function parse(raw) {
  try {
    const p = JSON.parse(raw);
    return {
      enabled: p?.enabled === true,
      frequency: FREQUENCIES.some((f) => f.id === p?.frequency) ? p.frequency : DEFAULTS.frequency,
      email: typeof p?.email === 'string' ? p.email : null,
      lastDriveBackupAt: typeof p?.lastDriveBackupAt === 'string' ? p.lastDriveBackupAt : null,
      lastError: typeof p?.lastError === 'string' ? p.lastError : null,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function loadDriveBackupPrefs() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.drive_backup_prefs).then((raw) => {
      if (raw) cache = parse(raw);
      emit();
      return cache;
    });
  }
  // Resolve with the CURRENT value, not the one from the first load: a later
  // caller (a screen opening) must not get a stale copy.
  return loadPromise.then(() => cache);
}

export async function updateDriveBackupPrefs(patch) {
  await loadDriveBackupPrefs();
  cache = { ...cache, ...patch };
  await writeStored(STORAGE_KEYS.drive_backup_prefs, JSON.stringify(cache));
  emit();
  return cache;
}

export function useDriveBackupPrefs() {
  const [value, setValue] = useState(cache);
  useEffect(() => {
    listeners.add(setValue);
    loadDriveBackupPrefs().then(setValue);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

/**
 * Is an automatic backup due? Never backed up counts as due. A clock set
 * backwards (last backup "in the future") counts as due too, so a wrong
 * system date cannot silently stop backups.
 */
export function isBackupDue(prefs, now = new Date()) {
  if (!prefs?.enabled) return false;
  const days = FREQUENCIES.find((f) => f.id === prefs.frequency)?.days ?? 7;
  const last = prefs.lastDriveBackupAt ? Date.parse(prefs.lastDriveBackupAt) : NaN;
  if (!Number.isFinite(last)) return true;
  const age = now.getTime() - last;
  return age < 0 || age >= days * 24 * 60 * 60 * 1000;
}
