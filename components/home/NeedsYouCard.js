import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../AppIcon';
import { useThemedStyles, useThemeColors } from '../../contexts/ThemeContext';

function toneColors(tone, colors) {
  if (tone === 'danger') return { background: colors.state.errorSurface, foreground: colors.accent.expense };
  if (tone === 'warn') return { background: colors.state.warningSurface, foreground: colors.state.warningSurfaceText };
  if (tone === 'good') return { background: colors.state.successSurface, foreground: colors.accent.income };
  return { background: colors.state.infoSurface, foreground: colors.accent.transfer };
}

// "Needs you": the rule-based actions from buildNextActions, most urgent first.
export default function NeedsYouCard({ actions, onPress, title = 'Needs you' }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  if (!actions?.length) return null;
  const count = actions.filter((action) => action.tone !== 'good').length;

  return (
    <View>
      <View style={styles.head}>
        <Text style={styles.title}>{title.toUpperCase()}</Text>
        {count > 0 ? (
          <View style={styles.count}>
            <Text style={styles.countText}>{count}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.card}>
        {actions.map((action, index) => {
          const tint = toneColors(action.tone, colors);
          return (
            <TouchableOpacity
              key={action.id}
              onPress={() => onPress(action.target)}
              activeOpacity={0.7}
              style={[styles.row, index > 0 && styles.rowDivider]}
              accessibilityRole="button"
            >
              <View style={[styles.tile, { backgroundColor: tint.background }]}>
                <AppIcon name={action.icon} size={20} color={tint.foreground} />
              </View>
              <View style={styles.copy}>
                <Text style={styles.name}>{action.title}</Text>
                <Text style={styles.detail}>{action.detail}</Text>
              </View>
              {action.tone !== 'good' ? (
                <View style={styles.cta}>
                  <Text style={styles.ctaText}>{action.cta ?? 'Review'}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  title: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  count: { backgroundColor: c.state.errorSurface, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  countText: { fontSize: 11.5, fontWeight: '700', color: c.accent.expense },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  detail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  cta: { backgroundColor: c.accent.primarySoft, borderRadius: 999, paddingHorizontal: 13, paddingVertical: 7 },
  ctaText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
