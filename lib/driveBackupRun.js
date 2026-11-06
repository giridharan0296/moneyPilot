// ----------------------------------------------------------------------------
// driveBackupRun — one backup to Google Drive: build, upload, tidy up, record.
// ----------------------------------------------------------------------------

import { STORAGE_KEYS } from '../constants';
import { updateDriveBackupPrefs } from './driveBackupPrefs';
import { protectBackupText } from './backupProtection';
import { backupFileName, pruneBackups, uploadBackup } from './googleDrive';
import { getAccessToken } from './googleSignIn';
import { writeStored } from './safeStorage';

let running = false;

export function isDriveBackupRunning() {
  return running;
}

/**
 * Upload a backup of the current app state. `buildPayload` returns the backup
 * object. Records the time on success and the error message on failure, and
 * rethrows so a manual caller can show it.
 */
export async function backupToDrive(buildPayload) {
  if (running) throw new Error('A backup is already running.');
  running = true;
  try {
    const json = await protectBackupText(JSON.stringify(buildPayload()));
    const file = await uploadBackup(getAccessToken, { name: backupFileName(), json });
    await pruneBackups(getAccessToken);
    const at = new Date().toISOString();
    await updateDriveBackupPrefs({ lastDriveBackupAt: at, lastError: null });
    // Same timestamp the dashboard reminder reads, so it stops nagging.
    writeStored(STORAGE_KEYS.last_backup_at, at).catch(() => {});
    return file;
  } catch (e) {
    await updateDriveBackupPrefs({ lastError: e?.message ?? 'Backup failed' }).catch(() => {});
    throw e;
  } finally {
    running = false;
  }
}
