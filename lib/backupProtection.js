// ----------------------------------------------------------------------------
// backupProtection — the "protect backups with a passphrase" setting.
//
// The on/off switch is kept in normal storage; the passphrase itself lives in
// the device's secure store (Keychain / Keystore), so automatic Drive backups
// can protect themselves without asking each time. Opening a protected backup
// always needs the passphrase typed in.
// ----------------------------------------------------------------------------

import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import { BackupCryptoError, encryptBackupText, passphraseProblem } from './backupCrypto';
import { deleteSecret, getSecret, setSecret } from './secureKeyStore';
import { readStored, writeStored } from './safeStorage';

let enabled = false;
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(enabled));
}

export function loadBackupProtection() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.backup_protection).then((raw) => {
      enabled = raw === 'true';
      emit();
    });
  }
  return loadPromise.then(() => enabled);
}

export function useBackupProtection() {
  const [value, setValue] = useState(enabled);
  useEffect(() => {
    listeners.add(setValue);
    loadBackupProtection().then(setValue);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}

/** Turn protection on with this passphrase. Throws a readable error if it is too weak. */
export async function enableBackupProtection(passphrase) {
  const problem = passphraseProblem(passphrase);
  if (problem) throw new BackupCryptoError('WEAK_PASSPHRASE', problem);
  await loadBackupProtection();
  await setSecret(STORAGE_KEYS.backup_passphrase_secret, String(passphrase));
  await writeStored(STORAGE_KEYS.backup_protection, 'true');
  enabled = true;
  emit();
}

export async function disableBackupProtection() {
  await loadBackupProtection();
  await deleteSecret(STORAGE_KEYS.backup_passphrase_secret);
  await writeStored(STORAGE_KEYS.backup_protection, 'false');
  enabled = false;
  emit();
}

/**
 * The backup text as it should be saved: sealed when protection is on, as is
 * when it is off. If protection is on but the passphrase cannot be read, this
 * throws instead of quietly writing an unprotected file.
 */
export async function protectBackupText(text) {
  await loadBackupProtection();
  if (!enabled) return text;
  const passphrase = await getSecret(STORAGE_KEYS.backup_passphrase_secret);
  if (!passphrase) {
    throw new BackupCryptoError(
      'NO_PASSPHRASE',
      'Backup protection is on but its passphrase is missing. Set it again in Settings → Advanced.',
    );
  }
  return encryptBackupText(text, passphrase);
}
