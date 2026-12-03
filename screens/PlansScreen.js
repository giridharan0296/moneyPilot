// Budgets and Goals — each arrives here with an explicit `tab` intent
// (Plan landing page, Home's shortcuts, and the dedicated Budgets/Goals
// routes all pass one — see resolveInitialTab below), so this screen shows
// that one first, with a switcher to the other. The pane components
// (BudgetPane / GoalsPane) share a single "+" add flow.

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import SegmentedControl from '../components/SegmentedControl';
import { BudgetPane } from '../screens/BudgetScreen';
import { GoalsPane } from '../screens/GoalsScreen';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { spacing } from '../lib/theme';

const CREATE_OPTIONS = [
  {
    id: 'budget',
    icon: 'budget',
    title: 'Monthly spending limit',
    description: 'Repeating cap per category or overall — resets each week, month, or year.',
    tint: '#dc2626',
    tab: 'budgets',
    signal: { type: 'budget' },
  },
  // The kind is chosen on the Add goal page itself.
  { id: 'goal', tab: 'goals', signal: { type: 'goal', kind: 'save' } },
];

function resolveInitialTab(route) {
  if (route.params?.tab === 'goals' || route.params?.tab === 'budgets') {
    return route.params.tab;
  }
  if (route.name === 'Goals') return 'goals';
  if (route.name === 'Budgets') return 'budgets';
  return 'budgets';
}

const PLAN_TABS = [
  { key: 'budgets', label: 'Budgets' },
  { key: 'goals', label: 'Goals' },
];

export default function PlansScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [tab, setTab] = useState(() => resolveInitialTab(route));
  const [createSignal, setCreateSignal] = useState(null);
  const [lockGoalKind, setLockGoalKind] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [goalCreating, setGoalCreating] = useState(false);
  const [closeGoalSignal, setCloseGoalSignal] = useState(0);
  const [budgetCreating, setBudgetCreating] = useState(false);

  useEffect(() => {
    setFormOpen(false);
  }, [tab]);

  useEffect(() => {
    const nextTab = resolveInitialTab(route);
    setTab(nextTab);
  }, [route.name, route.params?.tab]);

  useEffect(() => {
    if (!route.params?.promptCreate) return;
    openCreate();
    navigation.setParams({ promptCreate: undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route.params?.promptCreate, navigation]);

  useEffect(() => {
    if (!route.params?.create) return;
    if (route.params.kind === 'save' || route.params.kind === 'spend_cap') {
      setTab('goals');
      setCreateSignal({
        type: 'goal',
        kind: route.params.kind,
        key: Date.now(),
      });
      setLockGoalKind(true);
    } else {
      setTab('budgets');
      setCreateSignal({
        type: 'budget',
        template: route.params.template ?? null,
        key: Date.now(),
      });
    }
    navigation.setParams({
      create: undefined,
      kind: undefined,
      template: undefined,
    });
  }, [route.params?.create, route.params?.kind, route.params?.template, navigation]);

  const budgetCreateSignal = useMemo(
    () => (createSignal?.type === 'budget' ? createSignal : null),
    [createSignal],
  );
  const goalCreateSignal = useMemo(
    () => (createSignal?.type === 'goal' ? createSignal : null),
    [createSignal],
  );

  const openCreate = () => {
    const option = CREATE_OPTIONS.find((item) => item.tab === tab);
    setLockGoalKind(false);
    setCreateSignal({ ...option.signal, key: Date.now() });
  };

  // Header reflects the ACTIVE TAB, not just which route name was used to
  // get here — every route that lands on this shared screen (Plans,
  // PlanChooser, Budgets, Goals) was rendering the same "Plans" title with
  // whatever icon/tint its own static `options` happened to set, so tapping
  // Budgets vs Goals from the Plan landing page (which both navigate here
  // via the plain 'Plans' route) looked identical regardless of intent.
  // Setting it here, from `tab`, makes the header correct no matter which
  // route triggered the navigation.
  useLayoutEffect(() => {
    const adding = (tab === 'goals' && goalCreating) || (tab === 'budgets' && budgetCreating);
    navigation.setOptions({
      headerTitle: adding
        ? (tab === 'budgets' ? 'Add budget' : goalCreating === 'edit' ? 'Edit goal' : 'Add goal')
        : 'Plans',
      headerLeft: adding
        ? () => (
          <TouchableOpacity
            onPress={() => setCloseGoalSignal(Date.now())}
            hitSlop={12}
            style={{ paddingRight: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <AppIcon name="x" size={22} color={colors.accent.primary} />
          </TouchableOpacity>
        )
        : undefined,
    });
  }, [navigation, tab, goalCreating, budgetCreating, colors.accent.primary]);

  return (
    <View style={styles.screen}>
      {!formOpen ? (
        <View style={styles.introWrap}>
          <SegmentedControl
            options={PLAN_TABS}
            value={tab}
            onChange={(next) => navigation.setParams({ tab: next })}
          />
        </View>
      ) : null}

      <View style={styles.pane}>
        {tab === 'budgets' ? (
          <BudgetPane
            embedded
            navigation={navigation}
            route={route}
            createSignal={budgetCreateSignal}
            onCreateSignalHandled={() => setCreateSignal(null)}
            onEditingChange={setFormOpen}
            onCreatingChange={setBudgetCreating}
            closeCreateSignal={closeGoalSignal}
          />
        ) : (
          <GoalsPane
            embedded
            navigation={navigation}
            route={route}
            createSignal={goalCreateSignal}
            lockKindOnCreate={lockGoalKind}
            onCreateSignalHandled={() => {
              setCreateSignal(null);
              setLockGoalKind(false);
            }}
            onEditingChange={setFormOpen}
            onCreatingChange={setGoalCreating}
            closeCreateSignal={closeGoalSignal}
          />
        )}
      </View>

      {!formOpen ? (
        <TouchableOpacity
          onPress={openCreate}
          activeOpacity={0.85}
          style={styles.fab}
          accessibilityRole="button"
          accessibilityLabel="Add plan"
        >
          <AppIcon name="plus" size={26} color={colors.text.inverse} strokeWidth={2.6} />
        </TouchableOpacity>
      ) : null}

    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  introWrap: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.sm,
  },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
  pane: { flex: 1 },
});
