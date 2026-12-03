import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';
import { radii } from '../lib/theme';

// `color` keys into theme.accent — chosen to match the same destinations'
// colors on the Wealth tab's own "Investments" list (NetWorthScreen.js),
// since 3 of these 4 chips link to the exact same screens.
const HUB_ITEMS = [
  {
    key: 'networth',
    route: 'NetWorth',
    icon: 'coins',
    label: 'Net Worth',
    color: 'gold',
  },
  {
    key: 'balance',
    route: 'PortfolioBalance',
    icon: 'chart-bar-stacked',
    label: 'Rebalance',
    color: 'orange',
  },
  {
    key: 'market',
    route: 'MarketAllocation',
    icon: 'bar-chart-2',
    label: 'Market mix',
    color: 'primary',
  },
  {
    key: 'portfolio',
    route: 'Portfolio',
    icon: 'bar-chart-2',
    label: 'Portfolio',
    color: 'income',
  },
];

export default function InvestHub({ navigation, hideNetWorth = false }) {
  const styles = useThemedStyles(makeStyles);
  const accentColors = useThemeColors().accent;
  // Next to the Net worth switch, a Net Worth chip would just point at the sibling.
  const items = hideNetWorth ? HUB_ITEMS.filter((item) => item.key !== 'networth') : HUB_ITEMS;

  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>Invest hub</Text>
      <View style={styles.card}>
        {items.map((item, index) => {
          const accent = accentColors[item.color] ?? accentColors.primary;
          return (
            <TouchableOpacity
              key={item.key}
              onPress={() => navigation.navigate(item.route)}
              activeOpacity={0.72}
              style={[
                styles.chip,
                index < items.length - 1 && styles.chipDivider,
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Open ${item.label}`}
            >
              <View style={[styles.iconBadge, { backgroundColor: withAlpha(accent, 0.1) }]}>
                <AppIcon name={item.icon} size={20} color={accent} strokeWidth={2.1} />
              </View>
              <Text style={styles.chipLabel} numberOfLines={1}>
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  wrap: {
    marginBottom: 14,
  },
  title: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    color: c.text.muted,
    marginBottom: 8,
  },
  card: {
    flexDirection: 'row',
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  chip: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 6,
    minHeight: 88,
  },
  chipDivider: {
    borderRightWidth: 1,
    borderRightColor: c.border.subtle,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: radii.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: c.text.primary,
    textAlign: 'center',
  },
});
