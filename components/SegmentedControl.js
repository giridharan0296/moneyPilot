import { Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles } from '../contexts/ThemeContext';

/** Pill-style segmented control. `options` is [{ key, label }]. */
export default function SegmentedControl({ options, value, onChange, compact = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.track} accessibilityRole="tablist">
      {options.map((option) => {
        const selected = option.key === value;
        return (
          <TouchableOpacity
            key={option.key}
            onPress={() => onChange(option.key)}
            activeOpacity={0.7}
            style={[styles.item, selected && styles.itemSelected]}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
          >
            <Text
              style={[styles.label, compact && styles.labelCompact, selected && styles.labelSelected]}
              numberOfLines={1}
            >
              {option.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const makeStyles = (c) => ({
  track: { flexDirection: 'row', backgroundColor: c.bg.surfaceAlt, borderRadius: 14, padding: 4, gap: 4 },
  item: { flex: 1, alignItems: 'center', paddingVertical: 9, paddingHorizontal: 2, borderRadius: 11 },
  itemSelected: { backgroundColor: c.bg.surface },
  label: { fontSize: 13.5, fontWeight: '600', color: c.text.secondary },
  labelCompact: { fontSize: 12.5 },
  labelSelected: { fontWeight: '700', color: c.accent.primary },
});
