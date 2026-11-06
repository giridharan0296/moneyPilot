import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import { readStored, writeStored } from './safeStorage';

// ----------------------------------------------------------------------------
// appLock — an optional lock for the whole app.
//
// Off by default. When it is on, the app asks for the phone's fingerprint or
// face, and falls back to the phone's PIN / pattern / password, every time it
// is opened or comes back after being away for a while.
//
// expo-local-authentication is loaded only when needed, so a missing native
// module never breaks the app (the lock just reports "not available").
// ----------------------------------------------------------------------------

let enabled = false;
let loaded = false;
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((l) => l({ enabled, loaded }));
}

export function loadAppLock() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.app_lock)
      .then((raw) => { enabled = raw === 'true'; })
      .catch(() => {})
      .then(() => { loaded = true; emit(); });
  }
  return loadPromise;
}

export function isAppLockEnabled() {
  return enabled;
}

export async function setAppLockEnabled(value) {
  await loadAppLock();
  enabled = value === true;
  await writeStored(STORAGE_KEYS.app_lock, String(enabled));
  emit();
}

/** { enabled, loaded } and re-renders when either changes. */
export function useAppLock() {
  const [state, setState] = useState({ enabled, loaded });
  useEffect(() => {
    setState({ enabled, loaded });
    listeners.add(setState);
    loadAppLock();
    return () => { listeners.delete(setState); };
  }, []);
  return state;
}

function getModule() {
  try {
    return require('expo-local-authentication');
  } catch {
    return null;
  }
}

/**
 * Can this phone check who is holding it?
 * @returns {Promise<{ ok: boolean, reason?: 'unavailable'|'not_set_up' }>}
 */
export async function checkLockSupport() {
  const LA = getModule();
  if (!LA) return { ok: false, reason: 'unavailable' };
  try {
    // isEnrolled covers fingerprint / face; the security level also counts a
    // PIN, pattern or password.
    const level = await LA.getEnrolledLevelAsync();
    if (!level || level === LA.SecurityLevel.NONE) return { ok: false, reason: 'not_set_up' };
    return { ok: true };
  } catch {
    return { ok: false, reason: 'unavailable' };
  }
}

/**
 * Ask the phone to confirm the user.
 * @returns {Promise<{ success: boolean, cancelled?: boolean, message?: string }>}
 */
export async function authenticate(promptMessage = 'Unlock your finances') {
  const LA = getModule();
  if (!LA) return { success: false, message: 'Screen lock is not available on this phone.' };
  try {
    const result = await LA.authenticateAsync({
      promptMessage,
      cancelLabel: 'Cancel',
      // Allow the phone's PIN / pattern when the fingerprint or face fails.
      disableDeviceFallback: false,
    });
    if (result.success) return { success: true };
    const cancelled = ['user_cancel', 'system_cancel', 'app_cancel'].includes(result.error);
    return { success: false, cancelled, message: cancelled ? undefined : 'Could not confirm it is you. Try again.' };
  } catch (e) {
    return { success: false, message: e?.message ?? 'Could not open the lock screen.' };
  }
}
