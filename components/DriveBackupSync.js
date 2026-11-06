import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { useBackupPayload } from '../hooks/useBackupPayload';
import { isBackupDue, useDriveBackupPrefs } from '../lib/driveBackupPrefs';
import { backupToDrive, isDriveBackupRunning } from '../lib/driveBackupRun';

// After a failed attempt, wait this long before trying again on its own.
const RETRY_AFTER_MS = 30 * 60 * 1000;

// Headless component: when Drive auto-backup is on and one is due, uploads a
// backup as soon as the app is open and its data has loaded, and again each
// time the app returns to the foreground. (Phones do not allow reliable
// background work, so "daily" means "the first time you open the app that
// day".)
export default function DriveBackupSync() {
  const { buildPayload, ready } = useBackupPayload();
  const prefs = useDriveBackupPrefs();
  const lastFailureAt = useRef(0);
  const latest = useRef({ prefs, ready });
  latest.current = { prefs, ready };

  useEffect(() => {
    const check = () => {
      const { prefs: p, ready: r } = latest.current;
      if (!r || isDriveBackupRunning() || !isBackupDue(p)) return;
      if (Date.now() - lastFailureAt.current < RETRY_AFTER_MS) return;
      // Never replace good backups with an empty one (e.g. after a reset).
      const t = buildPayload().data.transactions;
      if (!t.expenses.length && !t.income.length && !t.investments.length) return;
      backupToDrive(buildPayload).catch((e) => {
        lastFailureAt.current = Date.now();
        console.warn('Drive auto-backup failed:', e);
      });
    };

    check();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') check();
    });
    return () => sub.remove();
    // `check` reads everything through refs, so it only needs re-arming when
    // the data becomes ready or the schedule changes.
  }, [buildPayload, ready, prefs.enabled, prefs.frequency, prefs.lastDriveBackupAt]);

  return null;
}
