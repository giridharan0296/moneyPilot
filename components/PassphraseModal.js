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
      <KeyboardAvoidingView style={styles.wrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onCancel} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={styles.sheet}>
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
            <TouchableOpacity onPress={submit} style={[styles.submit, { backgroundColor: colors.accent.primary }]} accessibilityRole="button">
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
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: {
    backgroundColor: c.bg.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 20, gap: 10, paddingBottom: Platform.OS === 'ios' ? 34 : 22,
  },
  title: { fontSize: 18, fontWeight: '800', color: c.text.primary },
  message: { fontSize: 13, lineHeight: 18, color: c.text.secondary },
  input: {
    borderWidth: 1, borderColor: c.border.subtle, borderRadius: 10, backgroundColor: c.bg.surfaceAlt,
    paddingHorizontal: 12, paddingVertical: Platform.OS === 'ios' ? 12 : 10, fontSize: 16, color: c.text.primary,
  },
  showBtn: { alignSelf: 'flex-start', paddingVertical: 2 },
  showText: { fontSize: 12, fontWeight: '700', color: c.text.secondary },
  error: { fontSize: 13, color: c.accent.expense },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  cancel: { paddingVertical: 11, paddingHorizontal: 14 },
  cancelText: { fontSize: 14, fontWeight: '700', color: c.text.secondary },
  submit: { paddingVertical: 11, paddingHorizontal: 18, borderRadius: 10 },
  submitText: { fontSize: 14, fontWeight: '800', color: c.text.onHero },
});
