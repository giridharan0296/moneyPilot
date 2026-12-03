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
import { DRIVE_SCOPE, deleteAllBackups, downloadBackup, grantedScopes, listBackups } from '../lib/googleDrive';
import { showDialog } from '../lib/dialog';
import {
  getAccessToken,
  isGoogleConfigured,
  isGoogleSignInAvailable,
  revokeAccessAndSignOut,
  signIn,
  signOut,
} from '../lib/googleSignIn';
import { useSheetPadding } from '../hooks/useSheetPadding';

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

// The Google Drive row of the Backup card; tapping it opens the controls for
// backing up to Drive's hidden app folder.
//   onRestoreText(text)  hands a downloaded backup to the normal restore flow,
//                        which validates it and asks for confirmation.
export default function DriveBackupSection({ onRestoreText }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(22);
  const themeColors = useThemeColors();
  const { showToast } = useToast();
  const prefs = useDriveBackupPrefs();
  const { buildPayload, ready } = useBackupPayload();

  const [busy, setBusy] = useState(null); // 'signin' | 'backup' | 'list' | 'restore' | 'delete'
  const [pickerOpen, setPickerOpen] = useState(false);
  const [files, setFiles] = useState([]);
  const [listError, setListError] = useState(null);
  const [open, setOpen] = useState(false);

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

  // Disconnect revokes the app's Google access, not just the local sign-in,
  // so the Drive permission is really gone. Backups already in Drive stay.
  const disconnect = () => showDialog(
    'Disconnect Google Drive?',
    'This app loses access to your Drive and automatic backups stop. Backups already in Drive are kept. Delete them first if you want them gone.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: () => run('signin', async () => {
          await revokeAccessAndSignOut();
          await updateDriveBackupPrefs({ enabled: false, email: null, lastError: null });
          showToast('Disconnected from Google Drive', { variant: 'info', duration: 1800 });
        }),
      },
    ],
  );

  const deleteDriveBackups = () => showDialog(
    'Delete all Drive backups?',
    'Every backup this app saved in your Google Drive is deleted. This cannot be undone. Automatic backup is turned off so a new one is not made straight away. Data on this phone is not touched.',
    [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => run('delete', async () => {
          const count = await deleteAllBackups(getAccessToken);
          await updateDriveBackupPrefs({ lastDriveBackupAt: null, enabled: false });
          showToast(count === 0 ? 'No Drive backups to delete' : `Deleted ${count} Drive backup${count === 1 ? '' : 's'}`, { variant: 'success', duration: 2200 });
        }),
      },
    ],
  );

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

  const tile = (
    <View style={styles.tile}>
      <AppIcon name="cloud" size={20} color={themeColors.accent.income} strokeWidth={2} />
    </View>
  );

  if (!available || !configured) {
    return (
      <View style={styles.headerRow}>
        {tile}
        <View style={styles.rowCopy}>
          <Text style={styles.name}>Google Drive backup</Text>
          <Text style={styles.hint}>
            {!available
              ? 'Available in the installed app. It is not part of Expo Go.'
              : 'Google sign-in is not set up for this platform yet.'}
          </Text>
        </View>
      </View>
    );
  }

  let summary = 'Not connected';
  if (connected) {
    summary = prefs.lastDriveBackupAt
      ? `Last backup ${formatWhen(prefs.lastDriveBackupAt)}`
      : 'No Drive backup yet';
  }

  return (
    <View>
      <TouchableOpacity
        style={styles.headerRow}
        activeOpacity={0.75}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Google Drive backup"
        accessibilityHint={summary}
      >
        {tile}
        <View style={styles.rowCopy}>
          <Text style={styles.name}>Google Drive backup</Text>
          <Text style={styles.hint} numberOfLines={2}>{summary}</Text>
        </View>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={themeColors.text.muted} strokeWidth={2} />
      </TouchableOpacity>

      {open ? (
        <View style={styles.body}>
          {!connected ? (
            <>
              <Text style={styles.hint}>
                Automatic backups in a private folder of your Drive that only this app can see.
              </Text>
              <TouchableOpacity
                style={[styles.primaryBtn, busy && styles.disabled]}
                onPress={connect}
                disabled={!!busy}
                accessibilityRole="button"
              >
                {busy === 'signin'
                  ? <ActivityIndicator color={themeColors.text.inverse} />
                  : <Text style={styles.primaryText}>Connect Google Drive</Text>}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.account} numberOfLines={1}>{prefs.email}</Text>

              <View style={styles.row}>
                <View style={styles.rowCopy}>
                  <Text style={styles.name}>Automatic backup</Text>
                  <Text style={styles.hint}>Runs when you open the app and one is due.</Text>
                </View>
                <Switch
                  value={prefs.enabled}
                  onValueChange={(on) => updateDriveBackupPrefs({ enabled: on })}
                  trackColor={{ false: themeColors.bg.surfaceAlt, true: accent }}
                  thumbColor={themeColors.text.onHero}
                  accessibilityLabel="Automatic backup"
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
                        style={[styles.chip, selected && styles.chipSelected]}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{f.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}

              {prefs.lastError ? <Text style={styles.error}>{prefs.lastError}</Text> : null}

              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={[styles.primaryBtn, styles.flex, (busy || !ready) && styles.disabled]}
                  onPress={backupNow}
                  disabled={!!busy || !ready}
                  accessibilityRole="button"
                >
                  {busy === 'backup'
                    ? <ActivityIndicator color={themeColors.text.inverse} />
                    : <Text style={styles.primaryText}>Back up now</Text>}
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.quietBtn, styles.flex, busy && styles.disabled]}
                  onPress={openRestore}
                  disabled={!!busy}
                  accessibilityRole="button"
                >
                  <Text style={styles.quietText}>Restore from Drive</Text>
                </TouchableOpacity>
              </View>

              <TouchableOpacity onPress={deleteDriveBackups} disabled={!!busy} accessibilityRole="button" style={styles.disconnect}>
                {busy === 'delete'
                  ? <ActivityIndicator color={themeColors.accent.expense} />
                  : <Text style={styles.disconnectText}>Delete Drive backups</Text>}
              </TouchableOpacity>
              <TouchableOpacity onPress={disconnect} disabled={!!busy} accessibilityRole="button" style={styles.disconnect}>
                <Text style={styles.disconnectText}>Disconnect</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : null}

      <Modal visible={pickerOpen} transparent animationType="slide" onRequestClose={() => setPickerOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setPickerOpen(false)}>
          <Pressable style={[styles.sheet, sheetPad]} onPress={() => {}}>
            <View style={styles.handle} />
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
                    <Text style={styles.name}>{formatWhen(file.modifiedTime)}</Text>
                    <Text style={styles.hint}>{formatSize(file.size)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            {busy === 'restore' ? <ActivityIndicator color={accent} style={styles.spinner} /> : null}
            <TouchableOpacity style={styles.quietBtn} onPress={() => setPickerOpen(false)} accessibilityRole="button">
              <Text style={styles.quietText}>Close</Text>
            </TouchableOpacity>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const makeStyles = (c) => ({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.state.successSurface },
  body: { paddingHorizontal: 14, paddingBottom: 14, gap: 10 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  account: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowCopy: { flex: 1, minWidth: 0 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  error: { fontSize: 12.5, lineHeight: 17, color: c.accent.expense },
  btnRow: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  primaryBtn: { minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: c.accent.primary },
  primaryText: { color: c.text.inverse, fontSize: 14, fontWeight: '800' },
  quietBtn: { minHeight: 46, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, backgroundColor: c.bg.surfaceAlt },
  quietText: { color: c.text.secondary, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.55 },
  disconnect: { alignSelf: 'flex-start', paddingVertical: 4 },
  disconnectText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    maxHeight: '75%',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 10, gap: 12,
    paddingBottom: Platform.OS === 'ios' ? 32 : 22,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  sheetTitle: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  sheetBody: { flexGrow: 0 },
  spinner: { marginVertical: 12 },
  fileRow: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle,
  },
});
