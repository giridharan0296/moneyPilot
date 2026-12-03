import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import DateFilterBar, { MODE_OPTIONS } from './DateFilterBar';

// The Money tab has no "All" (all time) period: its lists always show a
// week, month, FY or custom range. Statements keep All.
const MONEY_MODES = MODE_OPTIONS.filter((m) => m.kind !== 'all');
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

/**
 * Filters for a Money pane: the period (shared across the app) and accounts.
 * `accountFields` is [{ key, label, value, onChange }]; a value of null means
 * every account. A field can bring its own `options` ([{ id, label }]) and
 * `allLabel` in place of the accounts.
 */
export default function MoneyFilterSheet({ visible, accounts = [], accountFields, onClear, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close filters">
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <Text style={styles.title}>Filter</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close filters">
              <AppIcon name="x" size={20} color={colors.text.muted} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
            <View>
              <Text style={styles.section}>PERIOD</Text>
              <DateFilterBar modes={MONEY_MODES} />
            </View>

            {accountFields.map((field) => {
              const options = field.options ?? accounts;
              if (options.length === 0) return null;
              return (
              <View key={field.key}>
                <Text style={styles.section}>{field.label.toUpperCase()}</Text>
                <View style={styles.chips}>
                  {[{ id: null, label: field.allLabel ?? 'All accounts' }, ...options].map((account) => {
                    const selected = field.value === account.id;
                    return (
                      <TouchableOpacity
                        key={account.id ?? 'all'}
                        onPress={() => field.onChange(account.id)}
                        activeOpacity={0.7}
                        style={[styles.chip, selected && styles.chipSelected]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>
                          {account.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
              );
            })}
          </ScrollView>

          <View style={styles.actions}>
            <AppButton variant="secondary" fullWidth={false} label="Clear" onPress={onClear} />
            <View style={styles.done}>
              <AppButton label="Done" onPress={onClose} />
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '85%',
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 16 },
  section: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, marginBottom: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    maxWidth: 220,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  actions: { flexDirection: 'row', gap: 10 },
  done: { flex: 1 },
});
