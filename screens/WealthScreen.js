// ----------------------------------------------------------------------------
// WealthScreen — the Wealth tab's landing page, with a switch at the top:
//
//   Net worth     what you own and owe (balance sheet)
//   Investments   the investment log, gold chits, Portfolio, Rebalance, Market mix
//
// Same pattern as the Transactions tab: panes mount the first time they are
// opened and stay mounted, so switching back is instant.
//
//   route.params.segment   'networth' | 'investments' to open a specific one
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { elevation, radii, spacing } from '../lib/theme';
import InvestmentsScreen from './InvestmentsScreen';
import NetWorthScreen from './NetWorthScreen';

const SEGMENTS = ['networth', 'investments'];

export default function WealthScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();

  const meta = useMemo(() => ({
    networth: { label: 'Net worth', icon: 'scale', tint: themeColors.accent.wealth },
    investments: { label: 'Investments', icon: 'pie-chart', tint: themeColors.accent.investment },
  }), [themeColors.accent.wealth, themeColors.accent.investment]);

  const requested = SEGMENTS.includes(route?.params?.segment) ? route.params.segment : 'networth';
  const [active, setActive] = useState(requested);
  const [mounted, setMounted] = useState(() => new Set([requested]));

  useEffect(() => {
    setMounted((prev) => (prev.has(active) ? prev : new Set(prev).add(active)));
  }, [active]);

  // A link that asks for a segment (for example from another screen).
  useEffect(() => {
    const wanted = route?.params?.segment;
    if (SEGMENTS.includes(wanted)) setActive(wanted);
  }, [route?.params?.segment]);

  const pane = (key, children) => (
    mounted.has(key) ? (
      <View
        style={[styles.pane, active === key ? styles.paneVisible : styles.paneHidden]}
        pointerEvents={active === key ? 'auto' : 'none'}
      >
        {children}
      </View>
    ) : null
  );

  return (
    <View style={styles.screen}>
      <View style={styles.tabBar}>
        {SEGMENTS.map((key) => {
          const m = meta[key];
          const selected = active === key;
          return (
            <TouchableOpacity
              key={key}
              activeOpacity={0.8}
              onPress={() => setActive(key)}
              style={[styles.tab, selected && { backgroundColor: m.tint + '18' }]}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
            >
              <AppIcon
                name={m.icon}
                size={15}
                color={selected ? m.tint : themeColors.text.secondary}
                strokeWidth={selected ? 2.4 : 2}
              />
              <Text
                style={[styles.tabLabel, selected && { color: m.tint, fontWeight: '700' }]}
                numberOfLines={1}
              >
                {m.label}
              </Text>
              {selected ? <View style={[styles.underline, { backgroundColor: m.tint }]} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>

      <View style={styles.panes}>
        {pane('networth', <NetWorthScreen />)}
        {pane('investments', <InvestmentsScreen navigation={navigation} route={route} embedded />)}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: c.bg.surface,
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
    paddingHorizontal: spacing.sm,
    paddingTop: spacing.sm,
    gap: spacing.xs,
    ...elevation.card,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 10,
    paddingHorizontal: 4,
    borderRadius: radii.lg,
    marginBottom: spacing.sm,
    position: 'relative',
  },
  tabLabel: { fontSize: 12, fontWeight: '600', color: c.text.secondary },
  underline: { position: 'absolute', left: 8, right: 8, bottom: -8, height: 2, borderRadius: 1 },
  panes: { flex: 1, position: 'relative', overflow: 'hidden' },
  pane: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  paneVisible: { opacity: 1, zIndex: 1 },
  paneHidden: { opacity: 0, zIndex: 0 },
});
