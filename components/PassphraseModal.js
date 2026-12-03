import { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { passphraseProblem } from '../lib/backupCrypto';
import { useSheetPadding } from '../hooks/useSheetPadding';

// A small sheet that asks for a passphrase.
//   mode 'set'    choose a new one (typed twice, checked for length)
//   mode 'enter'  type the existing one to open a protected backup
//   onSubmit(passphrase)   resolves the request; onCancel() dismisses it
//   error                  message from the last failed attempt (enter mode)
export default function PassphraseModal({
  visible,
  mode = 'enter',
  title,
  message,
  error = null,
  submitLabel,
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(22);
  const colors = useThemeColors();
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [problem, setProblem] = useState(null);
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (visible) { setPass(''); setAgain(''); setProblem(null); setShow(false); }
  }, [visible]);

  const submit = () => {
    if (mode === 'set') {
      const weak = passphraseProblem(pass);
      if (weak) return setProblem(weak);
      if (pass !== again) return setProblem('The two passphrases do not match.');
    } else if (!pass) {
      return setProblem('Enter the passphrase.');
    }
    setProblem(null);
    return onSubmit(pass);
  };

  const shown = problem ?? error;
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onCancel}>
      <KeyboardAvoidingView style={styles.wrap} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.handle} />
          <Text style={styles.title}>{title ?? (mode === 'set' ? 'Choose a passphrase' : 'Enter the passphrase')}</Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <TextInput
            style={styles.input}
            value={pass}
            onChangeText={setPass}
            placeholder="Passphrase"
            placeholderTextColor={colors.text.muted}
            secureTextEntry={!show}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            accessibilityLabel="Passphrase"
          />
          {mode === 'set' ? (
            <TextInput
              style={styles.input}
              value={again}
              onChangeText={setAgain}
              placeholder="Type it again"
              placeholderTextColor={colors.text.muted}
              secureTextEntry={!show}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Passphrase again"
            />
          ) : null}
          <TouchableOpacity onPress={() => setShow((v) => !v)} accessibilityRole="button" style={styles.showBtn}>
            <Text style={styles.showText}>{show ? 'Hide' : 'Show'} passphrase</Text>
          </TouchableOpacity>
          {shown ? <Text style={styles.error} accessibilityRole="alert">{shown}</Text> : null}
          <View style={styles.actions}>
            <TouchableOpacity onPress={onCancel} style={styles.cancel} accessibilityRole="button">
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={submit} style={styles.submit} accessibilityRole="button">
              <Text style={styles.submitText}>{submitLabel ?? (mode === 'set' ? 'Protect backups' : 'Open backup')}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  wrap: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.bg.scrim },
  sheet: {
    backgroundColor: c.bg.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 10, gap: 12, paddingBottom: Platform.OS === 'ios' ? 34 : 22,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  title: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  message: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  input: {
    minHeight: 50, borderWidth: 1, borderColor: c.border.subtle, borderRadius: 14, backgroundColor: c.bg.surface,
    paddingHorizontal: 14, paddingVertical: 0, fontSize: 16, fontWeight: '600', color: c.text.primary,
  },
  showBtn: { alignSelf: 'flex-start', paddingVertical: 2 },
  showText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  error: { fontSize: 13, color: c.accent.expense },
  actions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  cancel: { height: 54, paddingHorizontal: 20, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg.surfaceAlt },
  cancelText: { fontSize: 15, fontWeight: '700', color: c.text.secondary },
  submit: { flex: 1, height: 54, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent.primary },
  submitText: { fontSize: 16, fontWeight: '800', color: c.text.inverse },
});
