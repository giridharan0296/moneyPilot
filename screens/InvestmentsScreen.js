// ----------------------------------------------------------------------------
// InvestmentsScreen — Wealth › Investments, one page:
//
//   value, SIPs and Import tiles, then a switch:
//     Holdings       what you hold now, deposits and savings (with gold
//                    chits), payouts, and a row that opens Wealth › Health
//                    (components/InvestHome.js)
//     Contributions  the investment log (TransactionsList)
//
// Also mounted on its own as the 'InvestmentsHome' route (the investment
// log), which opens on Contributions.
//
// Logging goes through the log's own add form: the Contributions pane is
// mounted on first use and the + button sends it `transactions:openAdd`.
// ----------------------------------------------------------------------------

import { useCallback, useEffect, useState } from 'react';
import {
  DeviceEventEmitter,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import { HoldingsTab, InvestTop, useInvestSummary } from '../components/InvestHome';
import TransactionsList from '../components/TransactionsList';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { spacing } from '../lib/theme';

const FAB_SIZE = 58;
const TABS = ['holdings', 'contributions'];

export default function InvestmentsScreen({ navigation, route, onOpenHealth }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const focusId = route?.params?.focusId ?? null;
  const initial = TABS.includes(route?.params?.tab)
    ? route.params.tab
    : (route?.name === 'InvestmentsHome' || focusId ? 'contributions' : 'holdings');
  const [tab, setTab] = useState(initial);
  const [logMounted, setLogMounted] = useState(initial === 'contributions');
  const [modalOpen, setModalOpen] = useState(false);
  const summary = useInvestSummary();

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('transactions:modalOpen', (open) => setModalOpen(!!open));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (TABS.includes(route?.params?.tab)) setTab(route.params.tab);
  }, [route?.params?.tab]);

  const changeTab = useCallback((next) => {
    if (next === 'contributions') setLogMounted(true);
    setTab(next);
  }, []);

  // The add form lives in the log. Mount it first if it isn't yet.
  const openLog = useCallback(() => {
    const emit = () => DeviceEventEmitter.emit('transactions:openAdd', { type: 'investment' });
    if (logMounted) {
      emit();
      return;
    }
    setLogMounted(true);
    setTimeout(emit, 150);
  }, [logMounted]);

  // Embedded in Wealth, the parent switches panes; on its own, go there.
  const openHealth = useCallback(() => {
    if (onOpenHealth) onOpenHealth();
    else navigation.navigate('Invest', { screen: 'NetWorth', params: { segment: 'health', nonce: Date.now() } });
  }, [onOpenHealth, navigation]);

  const top = (
    <InvestTop navigation={navigation} summary={summary} tab={tab} onTab={changeTab} />
  );

  return (
    <View style={styles.screen}>
      <View style={[styles.pane, tab === 'holdings' ? styles.paneOn : styles.paneOff]} pointerEvents={tab === 'holdings' ? 'auto' : 'none'}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {top}
          <HoldingsTab navigation={navigation} summary={summary} onLog={openLog} onOpenHealth={openHealth} />
        </ScrollView>
      </View>

      {logMounted ? (
        <View style={[styles.pane, tab === 'contributions' ? styles.paneOn : styles.paneOff]} pointerEvents={tab === 'contributions' ? 'auto' : 'none'}>
          <TransactionsList
            type="investment"
            amountPrefix="→ "
            focusId={focusId}
            sectionAction={(
              <TouchableOpacity
                onPress={() => navigation.navigate('ImportHoldings')}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Import holdings"
              >
                <Text style={styles.link}>Import holdings</Text>
              </TouchableOpacity>
            )}
            listHeaderPrefix={top}
            copy={{
              totalLabel: 'TOTAL INVESTED',
              chartTitle: 'Portfolio by Asset',
              addFormTitle: 'Log investment',
              submitLabel: 'Save investment',
              notePlaceholder: 'e.g. Nifty50 index fund',
              emptyIcon: 'bar-chart-2',
              emptyTitle: 'No investments yet',
              emptySub: 'Log SIPs, stocks and other contributions to track what you are building. Start with (+) to log your first one.',
            }}
          />
        </View>
      ) : null}

      {!modalOpen && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: themeColors.accent.primary }]}
          onPress={openLog}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Log investment"
        >
          <AppIcon name="plus" size={26} color={themeColors.text.inverse} strokeWidth={2.6} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  pane: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  paneOn: { opacity: 1, zIndex: 1 },
  paneOff: { opacity: 0, zIndex: 0 },
  scroll: { padding: spacing.xl, paddingBottom: 110 },
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 18,
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
  },
});
