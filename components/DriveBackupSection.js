import { useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useBackupPayload } from '../hooks/useBackupPayload';
import {
  FREQUENCIES,
  updateDriveBackupPrefs,
  useDriveBackupPrefs,
} from '../lib/driveBackupPrefs';
import { backupToDrive } from '../lib/driveBackupRun';
import { DRIVE_SCOPE, downloadBackup, grantedScopes, listBackups } from '../lib/googleDrive';
import {
  getAccessToken,
  isGoogleConfigured,
  isGoogleSignInAvailable,
  signIn,
  signOut,
} from '../lib/googleSignIn';

function formatWhen(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}

function formatSize(bytes) {
  const n = Number(bytes);
  if (!(n > 0)) return '';
  return n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

// Settings block for backing up to Google Drive's hidden app folder.
//   onRestoreText(text)  hands a downloaded backup to the normal restore flow,
//                        which validates it and asks for confirmation.
export default function DriveBackupSection({ onRestoreText }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { showToast } = useToast();
  const prefs = useDriveBackupPrefs();
  const { buildPayload, ready } = useBackupPayload();

  const [busy, setBusy] = useState(null); // 'signin' | 'backup' | 'list' | 'restore'
  const [pickerOpen, setPickerOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [listError, setListError] = useState(null);

  const available = isGoogleSignInAvailable();
  const configured = isGoogleConfigured();
  const connected = !!prefs.email;
  const accent = themeColors.accent.primary;

  const run = async (name, fn) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      showToast(e?.message ?? 'Something went wrong', { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const connect = () => run('signin', async () => {
    const res = await signIn();
    if (res.cancelled) return;
    // Confirm Drive access works before saying "connected": take a fresh token
    // (an old cached one may predate the Drive permission) and ask Google what
    // it actually allows.
    const token = await getAccessToken(true);
    const scopes = await grantedScopes(token);
    if (scopes && !scopes.includes(DRIVE_SCOPE)) {
      await signOut().catch(() => {});
      throw new Error('Google did not give this app Drive access. It granted: '
        + `${scopes.map((s) => s.replace('https://www.googleapis.com/auth/', '')).join(', ') || 'nothing'}. `
        + 'Check the Drive permission on the Google sign-in screen and that drive.appdata is added under Data Access in Google Cloud.');
    }
    await updateDriveBackupPrefs({ email: res.email ?? 'Google account', lastError: null });
    showToast('Google Drive connected', { variant: 'success', duration: 1800 });
  });

  const disconnect = () => run('signin', async () => {
    await signOut();
    await updateDriveBackupPrefs({ enabled: false, email: null, lastError: null });
    showToast('Disconnected from Google Drive', { variant: 'info', duration: 1800 });
  });

  const backupNow = () => run('backup', async () => {
    await backupToDrive(buildPayload);
    showToast('Backed up to Google Drive', { variant: 'success', duration: 1800 });
  });

  const openRestore = async () => {
    setPickerOpen(true);
    setBusy('list');
    setListError(null);
    try {
      setFiles(await listBackups(getAccessToken));
    } catch (e) {
      setFiles([]);
      setListError(e?.message ?? 'Could not load backups');
    } finally {
      setBusy(null);
    }
  };

  const restoreFile = async (file) => {
    setBusy('restore');
    try {
      const text = await downloadBackup(getAccessToken, file.id);
      setPickerOpen(false);
      await onRestoreText(text);
    } catch (e) {
      showToast(e?.message ?? 'Could not download that backup', { variant: 'error' });
    } finally {
      setBusy(null);
    }
  };

  if (!available || !configured) {
    return (
      <View style={styles.card}>
        <Text style={styles.title}>Google Drive backup</Text>
        <Text style={styles.hint}>
          {!available
            ? 'Available in the installed app. It is not part of Expo Go.'
            : 'Google sign-in is not set up for this platform yet.'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Google Drive backup</Text>

      {!connected ? (
        <>
          <Text style={styles.hint}>
            Automatic backups in a private folder of your Drive that only this app can see.
          </Text>
          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: accent }, busy && styles.disabled]}
            onPress={connect}
            disabled={!!busy}
            accessibilityRole="button"
          >
            {busy === 'signin'
              ? <ActivityIndicator color="#fff" />
              : <Text style={styles.primaryText}>Connect Google Drive</Text>}
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.account} numberOfLines={1}>{prefs.email}</Text>

          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.rowTitle}>Automatic backup</Text>
              <Text style={styles.hint}>Runs when you open the app and one is due.</Text>
            </View>
            <Switch
              value={prefs.enabled}
              onValueChange={(on) => updateDriveBackupPrefs({ enabled: on })}
              trackColor={{ false: themeColors.bg.surfaceAlt, true: accent + '88' }}
              thumbColor={prefs.enabled ? accent : themeColors.bg.surface}
            />
          </View>

          {prefs.enabled ? (
            <View style={styles.chipRow}>
              {FREQUENCIES.map((f) => {
                const selected = prefs.frequency === f.id;
                return (
                  <TouchableOpacity
                    key={f.id}
                    onPress={() => updateDriveBackupPrefs({ frequency: f.id })}
                    style={[styles.chip, selected && { backgroundColor: accent, borderColor: accent }]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{f.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}

          <Text style={styles.status}>
            {prefs.lastDriveBackupAt
              ? `Last Drive backup ${formatWhen(prefs.lastDriveBackupAt)}`
              : 'No Drive backup yet.'}
          </Text>
          {prefs.lastError ? <Text style={styles.error}>{prefs.lastError}</Text> : null}

          <View style={styles.btnRow}>
            <TouchableOpacity
              style={[styles.primaryBtn, styles.flex, { backgroundColor: accent }, (busy || !ready) && styles.disabled]}
              onPress={backupNow}
              disabled={!!busy || !ready}
              accessibilityRole="button"
            >
              {busy === 'backup'
                ? <ActivityIndicator color="#fff" />
                : <Text style={styles.primaryText}>Back up now</Text>}
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.ghostBtn, styles.flex, busy && styles.disabled]}
              onPress={openRestore}
              disabled={!!busy}
              accessibilityRole="button"
            >
              <Text style={styles.ghostText}>Restore from Drive</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity onPress={disconnect} disabled={!!busy} accessibilityRole="button" style={styles.disconnect}>
            <Text style={styles.disconnectText}>Disconnect</Text>
          </TouchableOpacity>
        </>
      )}

      <Modal visible={pickerOpen} transparent animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPickerOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <Text style={styles.sheetTitle}>Restore from Google Drive</Text>
            <ScrollView style={styles.sheetBody}>
              {busy === 'list' ? <ActivityIndicator color={accent} style={styles.spinner} /> : null}
              {listError ? <Text style={styles.error}>{listError}</Text> : null}
              {busy !== 'list' && !listError && files.length === 0 ? (
                <Text style={styles.hint}>No backups found in your Drive yet.</Text>
              ) : null}
              {files.map((file) => (
                <TouchableOpacity
                  key={file.id}
                  style={styles.fileRow}
                  onPress={() => restoreFile(file)}
                  disabled={busy === 'restore'}
                  accessibilityRole="button"
                >
                  <AppIcon name="save" size={16} color={themeColors.text.secondary} strokeWidth={2} />
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowTitle}>{formatWhen(file.modifiedTime)}</Text>
                    <Text style={styles.hint}>{formatSize(file.size)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {busy === 'restore' ? <ActivityIndicator color={accent} style={styles.spinner} /> : null}
            <TouchableOpacity style={styles.ghostBtn} onPress={() => setPickerOpen(false)} accessibilityRole="button">
              <Text style={styles.ghostText}>Close</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (c) => ({
  card: {
    marginTop: 14,
    padding: 14,
    borderRadius: 14,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: 10,
  },
  title: { fontSize: 15, fontWeight: '800', color: c.text.primary },
  hint: { fontSize: 12, lineHeight: 17, color: c.text.secondary },
  account: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowCopy: { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  chipRow: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt,
  },
  chipText: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  chipTextSelected: { color: c.text.onHero },
  status: { fontSize: 12, color: c.text.muted },
  error: { fontSize: 12, lineHeight: 17, color: c.accent.expense ?? c.accent.expense },
  btnRow: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  primaryBtn: { minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  primaryText: { color: c.text.onHero, fontSize: 14, fontWeight: '800' },
  ghostBtn: {
    minHeight: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14,
    borderWidth: 1, borderColor: c.border.strong, backgroundColor: c.bg.surface,
  },
  ghostText: { color: c.text.primary, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  disconnect: { alignSelf: 'flex-start', paddingVertical: 4 },
  disconnectText: { fontSize: 12, fontWeight: '700', color: c.text.secondary },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    maxHeight: '75%',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 18, gap: 10,
    paddingBottom: Platform.OS === 'ios' ? 32 : 20,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: c.text.primary },
  sheetBody: { flexGrow: 0 },
  spinner: { marginVertical: 12 },
  fileRow: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle,
  },
});
