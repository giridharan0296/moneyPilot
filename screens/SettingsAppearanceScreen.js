import { Alert, Linking, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import {
  FONT_OPTIONS,
  THEME_MODES,
  useTheme,
  useThemedStyles,
  useThemeColors,
} from '../contexts/ThemeContext';
import { radii, spacing } from '../lib/theme';
import { setAmountsHidden } from '../lib/privacy';
import { authenticate, checkLockSupport, setAppLockEnabled, useAppLock } from '../lib/appLock';

export default function SettingsAppearanceScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { mode, setThemeMode, fontId, setFontId, amountsHidden } = useTheme();
  const { enabled: lockOn } = useAppLock();

  const toggleLock = async (on) => {
    if (!on) {
      await setAppLockEnabled(false);
      return;
    }
    const support = await checkLockSupport();
    if (!support.ok) {
      Alert.alert(
        support.reason === 'not_set_up' ? 'Set up a screen lock first' : 'Lock not available',
        support.reason === 'not_set_up'
          ? 'Add a fingerprint, face or PIN in your phone settings, then come back and turn this on.'
          : 'This phone cannot check fingerprint or PIN for the app.',
        support.reason === 'not_set_up'
          ? [{ text: 'Not now', style: 'cancel' }, { text: 'Open settings', onPress: () => Linking.openSettings() }]
          : undefined,
      );
      return;
    }
    // Prove it works before locking yourself out.
    const res = await authenticate('Confirm to turn on app lock');
    if (res.success) await setAppLockEnabled(true);
    else if (res.message) Alert.alert('Not turned on', res.message);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Appearance</Text>
      <Text style={styles.subtitle}>Choose how the app looks across every screen.</Text>

      <View style={styles.section}>
        <Text style={styles.title}>Theme</Text>
        <Text style={styles.description}>Match your device or use a fixed theme.</Text>
        <View style={styles.chipRow}>
          {THEME_MODES.map((item) => {
            const selected = item === mode;
            return (
              <TouchableOpacity
                key={item}
                onPress={() => setThemeMode(item)}
                style={[styles.chip, selected && styles.chipSelected]}
                accessibilityRole={'button'}
                accessibilityState={{ selected }}
              >
                <AppIcon
                  name={item === 'light' ? 'sun' : item === 'dark' ? 'moon' : 'monitor'}
                  size={15}
                  color={selected ? colors.text.inverse : colors.text.secondary}
                  strokeWidth={2.1}
                />
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {item === 'light' ? 'Light' : item === 'dark' ? 'Dark' : 'System'}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.title}>Hide amounts</Text>
            <Text style={styles.descriptionTight}>
              Show •••• instead of amounts. Also on the eye icon on Home.
            </Text>
          </View>
          <Switch
            value={amountsHidden}
            onValueChange={(on) => setAmountsHidden(on)}
            trackColor={{ false: colors.bg.surfaceAlt, true: colors.accent.primary + '88' }}
            thumbColor={amountsHidden ? colors.accent.primary : colors.bg.surface}
          />
        </View>
      </View>

      <View style={styles.section}>
        <View style={styles.switchRow}>
          <View style={styles.switchCopy}>
            <Text style={styles.title}>App lock</Text>
            <Text style={styles.descriptionTight}>
              Ask for fingerprint, face or your phone PIN when the app opens or after you have been away.
            </Text>
          </View>
          <Switch
            value={lockOn}
            onValueChange={toggleLock}
            trackColor={{ false: colors.bg.surfaceAlt, true: colors.accent.primary + '88' }}
            thumbColor={lockOn ? colors.accent.primary : colors.bg.surface}
            accessibilityLabel="App lock"
          />
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.title}>Font</Text>
        <Text style={styles.description}>Typeface used throughout the app.</Text>
        <View style={styles.fontRow}>
          {FONT_OPTIONS.map((font) => {
            const selected = font.id === fontId;
            const family = font.weights?.['600'] || font.weights?.['400'];
            return (
              <TouchableOpacity
                key={font.id}
                onPress={() => setFontId(font.id)}
                style={[styles.fontChip, selected && styles.chipSelected]}
                accessibilityRole={'button'}
                accessibilityState={{ selected }}
              >
                <Text
                  numberOfLines={1}
                  style={[
                    styles.fontText,
                    family ? { fontFamily: family } : null,
                    selected && styles.chipTextSelected,
                  ]}
                >
                  {font.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, paddingBottom: 48, maxWidth: 760, width: '100%', alignSelf: 'center' },
  heading: { color: c.text.primary, fontSize: 24, fontWeight: '800', marginBottom: 5 },
  subtitle: { color: c.text.secondary, fontSize: 14, marginBottom: spacing.xl },
  section: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: radii.lg, padding: spacing.lg, marginBottom: spacing.md },
  title: { color: c.text.primary, fontSize: 16, fontWeight: '800' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  switchCopy: { flex: 1, minWidth: 0 },
  descriptionTight: { color: c.text.secondary, fontSize: 13, marginTop: 3 },
  description: { color: c.text.secondary, fontSize: 13, marginTop: 3, marginBottom: spacing.md },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, minWidth: 94, paddingHorizontal: 14, paddingVertical: 11, borderRadius: radii.md, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt },
  chipSelected: { backgroundColor: c.accent.primary, borderColor: c.accent.primary },
  chipText: { color: c.text.secondary, fontSize: 13, fontWeight: '700', textTransform: 'capitalize' },
  chipTextSelected: { color: c.text.inverse },
  fontRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fontChip: { minWidth: 112, maxWidth: 180, flexGrow: 1, paddingHorizontal: 13, paddingVertical: 12, borderRadius: radii.md, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surfaceAlt, alignItems: 'center' },
  fontText: { color: c.text.secondary, fontSize: 13, fontWeight: '700' },
});
