// ----------------------------------------------------------------------------
// WealthScreen — the Wealth tab's landing page, with a switch at the top:
//
//   Net worth     what you own and owe (balance sheet)
//   Investments   what you hold and add: holdings, contributions, SIPs
//   Health        is it in good shape: allocation, emergency cover, loans
//                 and cards, insurance (PortfolioHealthScreen)
//
// Same pattern as the Transactions tab: panes mount the first time they are
// opened and stay mounted, so switching back is instant.
//
//   route.params.segment   'networth' | 'investments' | 'health'
//   route.params.nonce     change it to re-apply the same segment
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';

import SegmentedControl from '../components/SegmentedControl';
import { useThemedStyles } from '../contexts/ThemeContext';
import { spacing } from '../lib/theme';
import InvestmentsScreen from './InvestmentsScreen';
import NetWorthScreen from './NetWorthScreen';
import PortfolioHealthScreen from './PortfolioHealthScreen';

const SEGMENTS = ['networth', 'investments', 'health'];
const OPTIONS = [
  { key: 'networth', label: 'Net worth' },
  { key: 'investments', label: 'Investments' },
  { key: 'health', label: 'Health' },
];

export default function WealthScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);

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
  }, [route?.params?.segment, route?.params?.nonce]);

  const openHealth = useCallback(() => setActive('health'), []);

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
        <SegmentedControl options={OPTIONS} value={active} onChange={setActive} />
      </View>

      <View style={styles.panes}>
        {pane('networth', <NetWorthScreen />)}
        {pane('investments', <InvestmentsScreen navigation={navigation} route={route} embedded onOpenHealth={openHealth} />)}
        {pane('health', <PortfolioHealthScreen navigation={navigation} />)}
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  tabBar: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.sm },
  panes: { flex: 1, position: 'relative', overflow: 'hidden' },
  pane: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  paneVisible: { opacity: 1, zIndex: 1 },
  paneHidden: { opacity: 0, zIndex: 0 },
});
