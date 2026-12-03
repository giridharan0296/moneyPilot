// ----------------------------------------------------------------------------
// googleSignIn — Google sign-in, used only to back up to Google Drive.
//
// Wraps @react-native-google-signin (native Google SDK on Android and iOS). It
// is loaded lazily, so a build or Expo Go session without the native module
// reports "unavailable" instead of crashing.
//
// Client IDs come from app.json -> extra.googleAuth (or EXPO_PUBLIC_GOOGLE_*).
// ----------------------------------------------------------------------------

import Constants from 'expo-constants';
import { Platform } from 'react-native';

import { DRIVE_SCOPE } from './googleDrive';
import { isExpoGo } from './runtime';

function getGoogleAuthConfig() {
  const extra = Constants.expoConfig?.extra?.googleAuth ?? {};
  return {
    webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || extra.webClientId || '',
    iosClientId: process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID || extra.iosClientId || '',
  };
}

/** True when this platform has the client IDs it needs. */
export function isGoogleConfigured(config = getGoogleAuthConfig()) {
  if (!config.webClientId) return false;
  if (Platform.OS === 'ios') return !!config.iosClientId;
  return true;
}

function nativeModule() {
  if (isExpoGo()) return null;
  try {
    return require('@react-native-google-signin/google-signin');
  } catch {
    return null;
  }
}

/** False in Expo Go / builds without the native module. */
export function isGoogleSignInAvailable() {
  return nativeModule() != null;
}

let configured = false;
function client() {
  const mod = nativeModule();
  if (!mod) throw new Error('Google sign-in needs the installed app. It is not available in Expo Go.');
  if (!configured) {
    const { webClientId, iosClientId } = getGoogleAuthConfig();
    mod.GoogleSignin.configure({
      webClientId,
      iosClientId: iosClientId || undefined,
      scopes: [DRIVE_SCOPE],
      offlineAccess: false,
    });
    configured = true;
  }
  return mod;
}

/** Interactive sign-in. Returns { email } or { cancelled: true }. */
export async function signIn() {
  const { GoogleSignin, statusCodes } = client();
  try {
    await GoogleSignin.hasPlayServices();
    const response = await GoogleSignin.signIn();
    if (response.type !== 'success') return { cancelled: true };
    // Signing in is not the same as being allowed to use Drive: the consent
    // screen lets the user untick the Drive permission, and a token without it
    // gets a 403 from Drive. Ask again, then check.
    let scopes = response.data.scopes ?? [];
    if (!scopes.includes(DRIVE_SCOPE)) {
      const added = await GoogleSignin.addScopes({ scopes: [DRIVE_SCOPE] });
      scopes = added?.data?.scopes ?? GoogleSignin.getCurrentUser()?.scopes ?? [];
    }
    if (!scopes.includes(DRIVE_SCOPE)) {
      await GoogleSignin.signOut().catch(() => {});
      throw new Error('Google Drive permission was not granted. Connect again and keep the Google Drive option ticked.');
    }
    return { email: response.data.user.email ?? null };
  } catch (e) {
    if (e?.code === statusCodes.SIGN_IN_CANCELLED || e?.code === statusCodes.IN_PROGRESS) {
      return { cancelled: true };
    }
    throw e;
  }
}

/**
 * Access token for Drive. Signs in silently when the session was restored
 * after a restart. `forceRefresh` discards the cached token first (used after
 * a 401).
 */
export async function getAccessToken(forceRefresh = false) {
  const { GoogleSignin } = client();
  if (!GoogleSignin.hasPreviousSignIn()) {
    throw new Error('Google sign-in expired. Sign in again.');
  }
  if (!GoogleSignin.getCurrentUser()) {
    const res = await GoogleSignin.signInSilently();
    if (res?.type && res.type !== 'success') throw new Error('Google sign-in expired. Sign in again.');
  }
  if (forceRefresh) {
    const stale = await GoogleSignin.getTokens();
    await GoogleSignin.clearCachedAccessToken(stale.accessToken);
  }
  const { accessToken } = await GoogleSignin.getTokens();
  return accessToken;
}

export async function signOut() {
  const { GoogleSignin } = client();
  await GoogleSignin.signOut();
}

/**
 * Remove this app's Google access entirely (Drive permission included), then
 * sign out. A plain sign-out keeps the grant on the Google account.
 */
export async function revokeAccessAndSignOut() {
  const { GoogleSignin } = client();
  try {
    await GoogleSignin.revokeAccess();
  } finally {
    await GoogleSignin.signOut();
  }
}
