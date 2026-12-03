// ----------------------------------------------------------------------------
// TransactionsScreen
//
// The "Money" bottom tab. Consolidates Income, Expense, Move, and
// Loans into a single tab with an in-screen segmented control at the top.
//
// Design decisions:
//
// 1. Custom top-tab bar, plus a sideways swipe between panes.
//    We deliberately avoided pulling in @react-navigation/material-top-tabs
//    (which needs react-native-pager-view — a native module that would force
//    an APK rebuild and add ~40 KB). The swipe is a plain PanResponder that
//    only claims clearly horizontal moves in the bubble phase, so anything
//    inside that handles its own horizontal touch wins: transaction rows keep
//    swipe-to-delete (they claim in the capture phase) and horizontal
//    scrollers keep scrolling. A page swipe works on the summary, chart,
//    date headers and empty space.
//
// 2. Contextual floating action button (bottom-right).
//    Emerald on every pane; it adds to the active top-tab and
//    emits `transactions:openAdd` with the active type.
//
// 3. External-navigation compatibility.
//    Search / Dashboard deep-link with
//      Transactions, { initialTab: 'income' | 'expense' | 'transfer' | 'loan', focusId? }
// ----------------------------------------------------------------------------

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  DeviceEventEmitter,
  PanResponder,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import MoneyFilterSheet from '../components/MoneyFilterSheet';
import SegmentedControl from '../components/SegmentedControl';
import IncomeScreen from './IncomeScreen';
import ExpensesScreen from './ExpensesScreen';
import TransfersScreen from './TransfersScreen';
import LoansScreen from './LoansScreen';
import { LOANS_IN_MORE_ENABLED } from '../constants';
import { useDateFilter } from '../contexts/DateFilterContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { spacing } from '../lib/theme';

const TAB_KEYS = LOANS_IN_MORE_ENABLED
  ? ['income', 'expense', 'transfer']
  : ['income', 'expense', 'transfer', 'loan'];

const FAB_SIZE = 58;

// Page swipe: how far (px) or fast (px/ms) a sideways drag must go to turn
// the page, and how much the panes follow the finger meanwhile.
const SWIPE_CLAIM_DX = 24;
const SWIPE_TURN_DX = 60;
const SWIPE_TURN_VX = 0.4;
const SWIPE_FOLLOW = 0.3;
const SWIPE_ENTER_OFFSET = 48;

export default function TransactionsScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();

  const TAB_META = {
    income:   { label: 'Income', addLabel: 'income' },
    expense:  { label: 'Expense', addLabel: 'expense' },
    transfer: { label: 'Transfer', addLabel: 'transfer' },
    loan:     { label: 'Loans', addLabel: 'loan' },
  };

  const [activeTab, setActiveTab] = useState(
    () => (TAB_KEYS.includes(route?.params?.initialTab)
      ? route.params.initialTab
      : 'expense'),
  );

  // Mount sub-panes lazily — only the active tab on first open. Previously
  // Income + Expense + Transfers all mounted together (each with chart +
  // list), which made the bottom-tab tap feel sluggish.
  const [mountedTabs, setMountedTabs] = useState(
    () => new Set([
      TAB_KEYS.includes(route?.params?.initialTab)
        ? route.params.initialTab
        : 'expense',
    ]),
  );

  useEffect(() => {
    setMountedTabs((prev) => {
      if (prev.has(activeTab)) return prev;
      const next = new Set(prev);
      next.add(activeTab);
      return next;
    });
  }, [activeTab]);

  // Swipe left for the next pane (Income → Expense → Transfer), right for the
  // previous one. At either end the panes spring back.
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const swipeX = useRef(new Animated.Value(0)).current;
  const swipeResponder = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) =>
      Math.abs(g.dx) > SWIPE_CLAIM_DX && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderMove: (_, g) => swipeX.setValue(g.dx * SWIPE_FOLLOW),
    onPanResponderRelease: (_, g) => {
      const index = TAB_KEYS.indexOf(activeTabRef.current);
      const step = g.dx < -SWIPE_TURN_DX || g.vx < -SWIPE_TURN_VX ? 1
        : g.dx > SWIPE_TURN_DX || g.vx > SWIPE_TURN_VX ? -1
          : 0;
      const target = TAB_KEYS[index + step];
      if (!step || !target) {
        Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
        return;
      }
      setActiveTab(target);
      // The new pane slides in from the side the finger came from.
      swipeX.setValue(step * SWIPE_ENTER_OFFSET);
      Animated.spring(swipeX, { toValue: 0, useNativeDriver: true, speed: 18, bounciness: 4 }).start();
    },
    onPanResponderTerminationRequest: () => true,
    onPanResponderTerminate: () => {
      Animated.spring(swipeX, { toValue: 0, useNativeDriver: true }).start();
    },
  })).current;

  const [modalOpen, setModalOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const { accounts } = useSettings();
  const { kind: periodKind, range, setKind } = useDateFilter();
  const [accountByTab, setAccountByTab] = useState({ income: null, expense: null });
  const [transferFrom, setTransferFrom] = useState(null);
  const [transferTo, setTransferTo] = useState(null);

  const accountName = (id) => accounts.find((account) => account.id === id)?.label ?? 'Account';
  const clearTransferAccounts = () => {
    setTransferFrom(null);
    setTransferTo(null);
  };
  const clearFilters = () => {
    setKind('month');
    setAccountByTab({ income: null, expense: null });
    clearTransferAccounts();
  };

  const now = Date.now();
  const onCurrentMonth = periodKind === 'month' && range != null && now >= range.start.getTime() && now < range.end.getTime();
  const accountFiltered = accountByTab.income || accountByTab.expense || transferFrom || transferTo;
  const filtersActive = !onCurrentMonth || !!accountFiltered;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={styles.headerButtons}>
          <TouchableOpacity
            onPress={() => navigation.navigate('ActivityTimeline', { mode: 'search' })}
            hitSlop={4}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel="Search"
          >
            <AppIcon name="search" size={20} color={themeColors.accent.transfer} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setFilterOpen(true)}
            hitSlop={4}
            style={styles.headerButton}
            accessibilityRole="button"
            accessibilityLabel={filtersActive ? 'Filter, some filters are on' : 'Filter'}
          >
            <AppIcon name="filter-lines" size={20} color={themeColors.accent.primary} />
            {filtersActive ? <View style={styles.filterDot} /> : null}
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, styles, themeColors.accent.transfer, themeColors.accent.primary, filtersActive]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener(
      'transactions:modalOpen',
      (open) => setModalOpen(!!open),
    );
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const t = route?.params?.initialTab;
    if (!TAB_KEYS.includes(t)) return;
    if (t !== activeTab) setActiveTab(t);
    setMountedTabs((prev) => {
      if (prev.has(t)) return prev;
      const next = new Set(prev);
      next.add(t);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route?.params?.initialTab]);

  const focusId = route?.params?.focusId ?? null;
  const activeFocusId =
    route?.params?.initialTab === activeTab ? focusId : null;

  const fabBottom = 18;
  const activeMeta = TAB_META[activeTab];
  const tabOptions = TAB_KEYS.map((key) => ({ key, label: TAB_META[key].label }));
  const accountFields = activeTab === 'transfer'
    ? [
      { key: 'from', label: 'From account', value: transferFrom, onChange: setTransferFrom },
      { key: 'to', label: 'To account', value: transferTo, onChange: setTransferTo },
    ]
    : [{
      key: 'account',
      label: 'Account',
      value: accountByTab[activeTab] ?? null,
      onChange: (id) => setAccountByTab((current) => ({ ...current, [activeTab]: id })),
    }];
  const activeChips = activeTab === 'transfer'
    ? [
      transferFrom ? { key: 'from', label: `From ${accountName(transferFrom)}`, clear: () => setTransferFrom(null) } : null,
      transferTo ? { key: 'to', label: `To ${accountName(transferTo)}`, clear: () => setTransferTo(null) } : null,
    ].filter(Boolean)
    : (accountByTab[activeTab]
      ? [{
        key: 'account',
        label: accountName(accountByTab[activeTab]),
        clear: () => setAccountByTab((current) => ({ ...current, [activeTab]: null })),
      }]
      : []);

  return (
    <View style={styles.screen}>
      <View style={styles.tabBar}>
        <SegmentedControl options={tabOptions} value={activeTab} onChange={setActiveTab} />
        {activeChips.length > 0 ? (
          <View style={styles.activeChips}>
            {activeChips.map((chip) => (
              <TouchableOpacity
                key={chip.key}
                onPress={chip.clear}
                activeOpacity={0.7}
                style={styles.activeChip}
                accessibilityRole="button"
                accessibilityLabel={`Remove filter ${chip.label}`}
              >
                <Text style={styles.activeChipText} numberOfLines={1}>{chip.label}</Text>
                <AppIcon name="x" size={13} color={themeColors.accent.primary} strokeWidth={2.4} />
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </View>

      <Animated.View
        style={[styles.panes, { transform: [{ translateX: swipeX }] }]}
        {...swipeResponder.panHandlers}
      >
        {mountedTabs.has('income') ? (
        <View
          style={[
            styles.pane,
            activeTab === 'income' ? styles.paneVisible : styles.paneHidden,
            { pointerEvents: activeTab === 'income' ? 'auto' : 'none' },
          ]}
        >
          <IncomeScreen
            route={{
              params: {
                focusId: activeTab === 'income' ? activeFocusId : null,
                accountFilterId: accountByTab.income,
              },
            }}
          />
        </View>
        ) : null}
        {mountedTabs.has('expense') ? (
        <View
          style={[
            styles.pane,
            activeTab === 'expense' ? styles.paneVisible : styles.paneHidden,
            { pointerEvents: activeTab === 'expense' ? 'auto' : 'none' },
          ]}
        >
          <ExpensesScreen
            route={{
              params: {
                focusId: activeTab === 'expense' ? activeFocusId : null,
                accountFilterId: accountByTab.expense,
              },
            }}
          />
        </View>
        ) : null}
        {mountedTabs.has('transfer') ? (
        <View
          style={[
            styles.pane,
            activeTab === 'transfer' ? styles.paneVisible : styles.paneHidden,
            { pointerEvents: activeTab === 'transfer' ? 'auto' : 'none' },
          ]}
        >
          <TransfersScreen
            embedded
            route={{
              params: {
                focusId: activeTab === 'transfer' ? activeFocusId : null,
                fromAccountId: transferFrom,
                toAccountId: transferTo,
                onClearAccounts: clearTransferAccounts,
              },
            }}
          />
        </View>
        ) : null}
        {mountedTabs.has('loan') ? (
        <View
          style={[
            styles.pane,
            activeTab === 'loan' ? styles.paneVisible : styles.paneHidden,
            { pointerEvents: activeTab === 'loan' ? 'auto' : 'none' },
          ]}
        >
          <LoansScreen embedded />
        </View>
        ) : null}
      </Animated.View>

      <MoneyFilterSheet
        visible={filterOpen}
        accounts={accounts}
        accountFields={accountFields}
        onClear={clearFilters}
        onClose={() => setFilterOpen(false)}
      />

      {!modalOpen && (
        <TouchableOpacity
          style={[
            styles.fab,
            { bottom: fabBottom, right: 18 },
          ]}
          onPress={() =>
            DeviceEventEmitter.emit('transactions:openAdd', { type: activeTab })
          }
          activeOpacity={0.88}
          accessibilityRole="button"
          accessibilityLabel={`Add ${activeMeta.addLabel}`}
        >
          <AppIcon name="plus" size={26} color={themeColors.text.inverse} strokeWidth={2.6} />
        </TouchableOpacity>
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  headerButtons: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  filterDot: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: c.accent.expense,
  },
  activeChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  activeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 220,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.accent.primary,
    backgroundColor: c.accent.primarySoft,
  },
  activeChipText: { flexShrink: 1, fontSize: 12.5, fontWeight: '700', color: c.accent.primary },

  tabBar: { paddingHorizontal: spacing.lg, paddingTop: spacing.xs, paddingBottom: spacing.sm },

  panes: { flex: 1, position: 'relative', overflow: 'hidden' },
  pane: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
  },
  paneVisible: { opacity: 1, zIndex: 1 },
  paneHidden:  { opacity: 0, zIndex: 0 },

  fab: {
    position: 'absolute',
    width: FAB_SIZE,
    height: FAB_SIZE,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 30,
    backgroundColor: c.accent.primary,
  },
});
