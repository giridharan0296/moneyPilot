// ----------------------------------------------------------------------------
// NatureChips — Must pay / Need / Want picker for an expense.
//
// `value` is the explicit choice (null = follow the category default) and
// `autoNature` is what the default resolves to right now. Picking the chip that
// matches the default stores null again, so the item keeps following the
// category if its default changes later.
// ----------------------------------------------------------------------------

import { Text, TouchableOpacity, View } from 'react-native';

import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { NATURES, isNature, natureMeta, natureTint } from '../lib/nature';
import { radii } from '../lib/theme';

export default function NatureChips({ value, autoNature, onChange, label = 'Nature of spending' }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const explicit = isNature(value) ? value : null;
  const effective = explicit ?? autoNature;

  return (
    <View>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.row} accessibilityRole="radiogroup">
        {NATURES.map((n) => {
          const selected = n.id === effective;
          const fill = natureTint(n.id, colors).foreground;
          return (
            <TouchableOpacity
              key={n.id}
              onPress={() => onChange(n.id === autoNature ? null : n.id)}
              activeOpacity={0.7}
              style={[styles.chip, selected && { backgroundColor: fill, borderColor: fill }]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={n.label}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{n.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>
        {explicit
          ? `${natureMeta(explicit).hint}.`
          : `Auto from category · ${natureMeta(autoNature).hint}.`}
      </Text>
    </View>
  );
}

const makeStyles = (c) => ({
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: c.text.secondary,
    marginTop: 14,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii['2xl'],
    backgroundColor: c.bg.surfaceAlt,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { color: c.text.inverse },
  hint: { fontSize: 11, color: c.text.secondary, marginTop: 4, fontStyle: 'italic' },
});
