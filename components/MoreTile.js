import { Text, View } from 'react-native';

import AppIcon from './AppIcon';
import PressableScale from './PressableScale';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';
import { radii, spacing } from '../lib/theme';

/**
 * Small square card for the More menu grid: icon on top, short name below.
 * `badge` shows a count in the corner when > 0 (things that need attention);
 * `badgeTone` is 'warning' (amber) or 'danger' (red). Long-press for the
 * item's description.
 */
export default function MoreTile({ icon, title, tint, badge, badgeTone = 'warning', onPress, onLongPress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const accent = tint ?? colors.accent.primary;
  const badgeLabel = Number.isFinite(badge) && badge > 0 ? (badge > 99 ? '99+' : String(badge)) : null;

  return (
    <PressableScale
      onPress={onPress}
      onLongPress={onLongPress}
      scaleTo={0.96}
      style={styles.slot}
      contentStyle={styles.tile}
      accessibilityRole="button"
      accessibilityLabel={badgeLabel ? `${title}, ${badgeLabel} need attention` : title}
    >
      <View style={[styles.iconBadge, { backgroundColor: withAlpha(accent, 0.12) }]}>
        <AppIcon name={icon} size={22} color={accent} strokeWidth={2.1} />
      </View>
      <Text style={styles.title} numberOfLines={2}>{title}</Text>
      {badgeLabel ? (
        <View style={[styles.badge, { backgroundColor: badgeTone === 'danger' ? colors.state.errorText : colors.accent.warning }]}>
          <Text style={styles.badgeText}>{badgeLabel}</Text>
        </View>
      ) : null}
    </PressableScale>
  );
}

const makeStyles = (c) => ({
  slot: { width: '31.5%' },
  tile: {
    minHeight: 92,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 8,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  iconBadge: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 12, fontWeight: '700', color: c.text.primary, textAlign: 'center', lineHeight: 15 },
  badge: {
    position: 'absolute', top: 6, right: 6, minWidth: 18, height: 18, borderRadius: 9,
    paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { fontSize: 10, fontWeight: '800', color: c.text.onHero },
});
