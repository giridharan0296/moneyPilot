import { useState } from 'react';
import { Switch, Text, View } from 'react-native';

import PassphraseModal from './PassphraseModal';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  disableBackupProtection,
  enableBackupProtection,
  useBackupProtection,
} from '../lib/backupProtection';
import { showDialog } from '../lib/dialog';

// "Protect backups with a passphrase": a switch in Settings → Advanced.
export default function BackupProtectionRow() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { showToast } = useToast();
  const protectedOn = useBackupProtection();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  const turnOff = () => {
    showDialog(
      'Stop protecting backups?',
      'New backups will be saved as readable files. Backups you already made stay protected and still need the passphrase.',
      [
        { text: 'Keep protection', style: 'cancel' },
        {
          text: 'Turn off',
          style: 'destructive',
          onPress: () => disableBackupProtection().catch((e) => showToast(e?.message ?? 'Could not turn it off', { variant: 'error' })),
        },
      ],
    );
  };

  const onToggle = (on) => {
    if (on) setAsking(true);
    else turnOff();
  };

  const choose = async (pass) => {
    setBusy(true);
    try {
      await enableBackupProtection(pass);
      setAsking(false);
      showToast('Backups are now protected', { variant: 'success', duration: 1800 });
    } catch (e) {
      showToast(e?.message ?? 'Could not save the passphrase', { variant: 'error' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.copy}>
          <Text style={styles.title}>Protect backups with a passphrase</Text>
          <Text style={styles.hint}>
            {protectedOn
              ? 'New backups, including Google Drive, are encrypted.'
              : 'Backups hold account numbers and balances. Encrypt them.'}
          </Text>
        </View>
        <Switch
          value={protectedOn}
          onValueChange={onToggle}
          disabled={busy}
          trackColor={{ false: colors.bg.surfaceAlt, true: colors.accent.primary + '88' }}
          thumbColor={protectedOn ? colors.accent.primary : colors.bg.surface}
        />
      </View>
      <PassphraseModal
        visible={asking}
        mode="set"
        message="If you forget this passphrase, your backups cannot be opened. Write it down somewhere safe."
        onSubmit={choose}
        onCancel={() => setAsking(false)}
      />
    </View>
  );
}

const makeStyles = (c) => ({
  card: {
    marginTop: 12, padding: 14, borderRadius: 14, backgroundColor: c.bg.surface,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '800', color: c.text.primary },
  hint: { fontSize: 12, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
});
