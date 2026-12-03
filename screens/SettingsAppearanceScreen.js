import { Linking, ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import {
  FONT_OPTIONS,
  THEME_MODES,
  useTheme,
  useThemedStyles,
  useThemeColors,
} from '../contexts/ThemeContext';
import { colors as lightColors, darkColors } from '../lib/theme';
import { setAmountsHidden } from '../lib/privacy';
import { authenticate, checkLockSupport, setAppLockEnabled, useAppLock } from '../lib/appLock';
import { showDialog } from '../lib/dialog';

const MODE_LABELS = { light: 'Light', dark: 'Dark', system: 'System' };

// A tiny drawing of the app in a given palette. Drawn from the palette itself
// so "Light" still looks light while the app is in dark mode, and vice versa.
function ThemePreview({ mode, styles }) {
  const light = lightColors;
  const dark = darkColors;
  const palette = mode === 'dark' ? dark : light;
  const lineColor = mode === 'system' ? light.border.strong : palette.border.subtle;
  return (
    <View style={[styles.preview, { backgroundColor: palette.bg.canvas, borderColor: palette.border.subtle }]}>
      {mode === 'system' ? <View style={[styles.previewHalf, { backgroundColor: dark.bg.canvas }]} /> : null}
      <View style={[styles.previewHero, { backgroundColor: palette.bg.hero }]} />
      <View style={[styles.previewLine, { backgroundColor: lineColor }]} />
      <View style={[styles.previewLine, styles.previewLineShort, { backgroundColor: lineColor }]} />
    </View>
  );
}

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
      showDialog(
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
    else if (res.message) showDialog('Not turned on', res.message);
  };

  const switchColors = {
    trackColor: { false: colors.bg.surfaceAlt, true: colors.accent.primary },
    thumbColor: colors.text.onHero,
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View>
        <Text style={styles.sectionLabel}>Theme</Text>
        <View style={styles.themeRow}>
          {THEME_MODES.map((item) => {
            const selected = item === mode;
            return (
              <TouchableOpacity
                key={item}
                onPress={() => setThemeMode(item)}
                activeOpacity={0.8}
                style={[styles.themeCard, selected && styles.themeCardSelected]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <ThemePreview mode={item} styles={styles} />
                <Text style={[styles.themeLabel, selected && styles.themeLabelSelected]}>{MODE_LABELS[item]}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <View>
        <Text style={styles.sectionLabel}>Privacy</Text>
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowCopy}>
              <Text style={styles.name}>Hide amounts</Text>
              <Text style={styles.small}>Show •••• in place of numbers</Text>
            </View>
            <Switch
              value={amountsHidden}
              onValueChange={(on) => setAmountsHidden(on)}
              {...switchColors}
              accessibilityLabel="Hide amounts"
            />
          </View>
          <View style={[styles.row, styles.rowDivider]}>
            <View style={styles.rowCopy}>
              <Text style={styles.name}>App lock</Text>
              <Text style={styles.small}>Ask for fingerprint, face or phone PIN when the app opens</Text>
            </View>
            <Switch
              value={lockOn}
              onValueChange={toggleLock}
              {...switchColors}
              accessibilityLabel="App lock"
            />
          </View>
        </View>
      </View>

      <View>
        <Text style={styles.sectionLabel}>App font</Text>
        <View style={styles.card}>
          {FONT_OPTIONS.map((font, i) => {
            const selected = font.id === fontId;
            const family = font.weights?.['600'] || font.weights?.['400'];
            return (
              <TouchableOpacity
                key={font.id}
                onPress={() => setFontId(font.id)}
                activeOpacity={0.7}
                style={[styles.fontRow, i > 0 && styles.rowDivider]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
              >
                <Text
                  numberOfLines={1}
                  style={[styles.fontText, family ? { fontFamily: family } : null, selected && styles.fontTextSelected]}
                >
                  {font.label}
                </Text>
                {selected ? <AppIcon name="check" size={20} color={colors.accent.primary} strokeWidth={2} /> : null}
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
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 20, maxWidth: 760, width: '100%', alignSelf: 'center' },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase', marginBottom: 8 },
  card: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18 },
  themeRow: { flexDirection: 'row', gap: 10 },
  themeCard: {
    flex: 1, alignItems: 'center', gap: 8, padding: 10, borderRadius: 18,
    backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle,
  },
  themeCardSelected: { borderWidth: 2, borderColor: c.accent.primary, padding: 9 },
  themeLabel: { fontSize: 13.5, fontWeight: '600', color: c.text.secondary },
  themeLabelSelected: { fontWeight: '700', color: c.accent.primary },
  preview: { width: '100%', height: 96, borderRadius: 12, padding: 8, gap: 6, borderWidth: 1, overflow: 'hidden' },
  previewHalf: { position: 'absolute', top: 0, bottom: 0, right: 0, width: '50%' },
  previewHero: { height: 26, borderRadius: 7 },
  previewLine: { height: 8, borderRadius: 4 },
  previewLineShort: { width: '70%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  fontRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 14 },
  fontText: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary },
  fontTextSelected: { fontWeight: '700' },
});
