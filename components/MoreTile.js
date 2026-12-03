import { Text, View, useWindowDimensions } from 'react-native';

import AppIcon from './AppIcon';
import PressableScale from './PressableScale';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';

// Must match the Menu screen's container padding and grid gap.
const SCREEN_PADDING = 16;
const GRID_GAP = 10;

/**
 * Card for the Menu grid, two to a row: icon and name, with a short line below.
 * `badge` shows a count in the corner when > 0 (things that need attention);
 * `badgeTone` is 'warning' (amber) or 'danger' (red). Long-press for the
 * item's full description.
 */
export default function MoreTile({ icon, title, description, tint, badge, badgeTone = 'warning', onPress, onLongPress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { width } = useWindowDimensions();
  const accent = tint ?? colors.accent.primary;
  const badgeLabel = Number.isFinite(badge) && badge > 0 ? (badge > 99 ? '99+' : String(badge)) : null;

  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      scaleTo={0.96}
      style={{ width: Math.floor((width - SCREEN_PADDING * 2 - GRID_GAP) / 2) }}
      contentStyle={styles.tile}
      accessibilityRole="button"
      accessibilityLabel={badgeLabel ? `${title}, ${badgeLabel} need attention` : title}
    >
      <View style={styles.top}>
        <View style={[styles.iconBadge, { backgroundColor: withAlpha(accent, 0.12) }]}>
          <AppIcon name={icon} size={19} color={accent} />
        </View>
        <Text style={styles.title} numberOfLines={2} maxFontSizeMultiplier={1.15}>{title}</Text>
      </View>
      {description ? <Text style={styles.description} numberOfLines={2} maxFontSizeMultiplier={1.15}>{description}</Text> : null}
      {badgeLabel ? (
        <View style={[styles.badge, { backgroundColor: badgeTone === 'danger' ? colors.accent.expense : colors.accent.warning }]}>
          <Text style={styles.badgeText}>{badgeLabel}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

const makeStyles = (c) => ({
  tile: {
    height: 92,
    padding: 13,
    gap: 8,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconBadge: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, fontSize: 14.5, fontWeight: '700', color: c.text.primary, lineHeight: 17.4 },
  description: { fontSize: 12, lineHeight: 15.6, color: c.text.secondary },
  badge: {
    position: 'absolute', top: 6, right: 6, minWidth: 18, minHeight: 18, borderRadius: 9,
    paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '800', color: c.text.inverse },
});
