// ----------------------------------------------------------------------------
// GoalsScreen — manage savings and spending-cap goals.
//
// Layout: inline form on top when creating/editing, list of goal cards
// below. Each card shows a progress bar, current vs target, days left,
// and a "what you need per month" hint for save goals.
// ----------------------------------------------------------------------------

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useRoute } from '@react-navigation/native';
import {
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import GoalForm from '../components/GoalForm';
import GoalProgressBar from '../components/GoalProgressBar';
import AddMoneySheet from '../components/AddMoneySheet';
import GoalMoneySheet from '../components/GoalMoneySheet';
import { computeAccountBalances } from '../lib/accountBalances';
import { showDialog } from '../lib/dialog';
import CategoryIcon from '../components/CategoryIcon';
import AppButton from '../components/AppButton';
import ScreenHelpIntro from '../components/ScreenHelpIntro';
import AppIcon from '../components/AppIcon';
import { EmptyState as VisualEmptyState, StatusBadge } from '../components/UiPrimitives';
import { HELP_GOALS } from '../lib/helpContent';
import { useGoals } from '../contexts/GoalsContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { buildGoalDeposit, goalDepositTargets } from '../lib/goalDeposits';
import { goalIconName } from '../lib/goals';
import {
  computeGoalProgress,
  goalInputsInBase,
  filterAccountsForGoalPicker,
  filterOtherAssetsForGoalPicker,
  freeInAccount,
  goalAddedTotal,
  goalCountMode,
  goalCountsEntries,
  goalSetAsideByAccount,
  goalShortAccounts,
  isAccountClaimedByGoal,
  setAsideByAccount,
} from '../lib/goals';
import { radii, spacing } from '../lib/theme';
import { formatMoneyDisplay } from '../lib/currency';
import KeyboardSafeView from '../components/KeyboardSafeView';

// Goal progress is derived from linked Net Worth assets, which can carry
// genuine paise (a synced bank balance). `exact: true` drops a redundant
// ".00" on whole amounts (a round target like ₹5,00,000) without rounding
// away a real fractional balance.
function formatMoneyCurrency(n, code) {
  return formatMoneyDisplay(n, code, { exact: true });
}

const GOAL_TEMPLATES = [
  { id: 'emergency', name: 'Emergency Fund', emoji: '🚨', targetAmount: 300000 },
  { id: 'retirement', name: 'Retirement Corpus', emoji: '🌴', targetAmount: 10000000 },
  { id: 'home', name: 'Home Down Payment', emoji: '🏠', targetAmount: 2000000 },
  { id: 'education', name: 'Education Fund', emoji: '🎓', targetAmount: 1000000 },
  { id: 'vehicle', name: 'Vehicle Fund', emoji: '🚗', targetAmount: 500000 },
  { id: 'health', name: 'Medical Buffer', emoji: '🏥', targetAmount: 250000 },
].map((template) => ({
  countMode: template.id === 'retirement' ? 'linked' : 'added',
  ...template,
  kind: 'save',
  deadline: null,
  startDate: null,
  linkedAssetIds: [],
  linkedCategoryIds: [],
}));

export function GoalsPane({
  embedded = false,
  navigation,
  route: routeProp,
  createSignal = null,
  onCreatingChange,
  closeCreateSignal = 0,
  onCreateSignalHandled,
  onEditingChange,
  lockKindOnCreate = false,
}) {
  // Hooks must run unconditionally: always read the navigator route, then
  // prefer the one the caller passed.
  const navRoute = useRoute();
  const route = routeProp ?? navRoute;
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    goals, addGoal, updateGoal, deleteGoal, restoreGoal, setGoalActive,
    addGoalEntry, removeGoalEntry, releaseGoal,
  } = useGoals();
  const { categories, accounts, baseCurrency, fxRates } = useSettings();
  const { assets, ready: netWorthReady } = useNetWorth();
  const { expenses, income, investments } = useTransactions();
  const { showToast, showUndoableToast } = useToast();
  const { transfers, addTransfer, deleteTransfer } = useTransfers();
  const [addMoneyGoal, setAddMoneyGoal] = useState(null);
  // { goalId, type: 'add' | 'take' } for the set-aside sheet.
  const [moneySheet, setMoneySheet] = useState(null);

  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [goalTemplate, setGoalTemplate] = useState(null);
  const [lockCreateKind, setLockCreateKind] = useState(false);

  useEffect(() => {
    if (!embedded && route.params?.create) {
      const kind = route.params.kind === 'spend_cap' ? 'spend_cap' : 'save';
      setEditingId(null);
      setGoalTemplate({
        kind,
        name: '',
        emoji: kind === 'spend_cap' ? '🧾' : '🎯',
        targetAmount: '',
        deadline: null,
        startDate: kind === 'spend_cap' ? new Date().toISOString() : null,
        linkedAssetIds: [],
        linkedCategoryIds: [],
      });
      setCreating(true);
      navigation?.setParams?.({ create: undefined, kind: undefined });
    }
  }, [embedded, route.params?.create, route.params?.kind, navigation]);

  useEffect(() => {
    if (!createSignal || createSignal.type !== 'goal') return;
    const kind = createSignal.kind === 'spend_cap' ? 'spend_cap' : 'save';
    setEditingId(null);
    setGoalTemplate({
      kind,
      name: '',
      emoji: kind === 'spend_cap' ? '🧾' : '🎯',
      targetAmount: '',
      deadline: null,
      startDate: kind === 'spend_cap' ? new Date().toISOString() : null,
      linkedAssetIds: [],
      linkedCategoryIds: [],
    });
    setCreating(true);
    setLockCreateKind(lockKindOnCreate);
    onCreateSignalHandled?.();
  }, [createSignal, lockKindOnCreate, onCreateSignalHandled]);

  useEffect(() => {
    onEditingChange?.(creating || editingId != null);
  }, [creating, editingId, onEditingChange]);

  useEffect(() => {
    onCreatingChange?.(creating ? 'add' : editingId != null ? 'edit' : null);
  }, [creating, editingId, onCreatingChange]);

  useEffect(() => {
    if (!closeCreateSignal) return;
    setCreating(false);
    setEditingId(null);
    setGoalTemplate(null);
    setLockCreateKind(false);
  }, [closeCreateSignal]);

  useLayoutEffect(() => {
    if (embedded || !navigation?.setOptions) return;
    navigation.setOptions({
      headerRight: () =>
        !creating && !editingId ? (
          <TouchableOpacity
            onPress={() => { setGoalTemplate(null); setCreating(true); setEditingId(null); }}
            style={{ paddingHorizontal: 8 }}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Add goal"
          >
            <AppIcon
              name="plus"
              size={22}
              color={themeColors.text.primary}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
        ) : null,
    });
  }, [embedded, navigation, creating, editingId, themeColors.text.primary]);

  const handleAdd = ({ startEntry, ...values }) => {
    const res = addGoal(values);
    if (!res.ok) {
      showToast('Fill in name and target.', { variant: 'error' });
      return;
    }
    if (startEntry) addGoalEntry(res.goal.id, { type: 'add', ...startEntry });
    setCreating(false);
    setGoalTemplate(null);
    setLockCreateKind(false);
    showToast('Goal created', { variant: 'success', duration: 1500 });
  };

  const handleEdit = (id) => ({ startEntry: _unused, ...values }) => {
    updateGoal(id, values);
    setEditingId(null);
    showToast('Goal updated', { variant: 'success', duration: 1500 });
  };

  const handleDelete = (goal) => {
    const removed = deleteGoal(goal.id);
    if (editingId === goal.id) setEditingId(null);
    if (!removed) {
      // B6.10: fall through to a neutral toast instead of silently
      // no-op'ing. A double-tap on delete used to feel like a broken
      // button — this makes the second tap acknowledge that the goal
      // is already gone (usually because the first tap's undo window
      // expired, or another surface removed it).
      showToast('Already removed', { variant: 'info', duration: 2000 });
      return;
    }
    showUndoableToast({
      message: `Deleted ${goal.name}`,
      onUndo: () => restoreGoal(removed),
    });
  };

  const handleAddMoney = ({ amount, fromAccountId, toAccountId }) => {
    const result = addTransfer(buildGoalDeposit({ goal: addMoneyGoal, amount, fromAccountId, toAccountId }));
    if (!result.ok) return false;
    const account = accounts.find((item) => item.id === toAccountId);
    showUndoableToast({
      message: `Added ${formatMoneyCurrency(amount, account?.currency ?? baseCurrency)} to ${addMoneyGoal.name}`,
      onUndo: () => deleteTransfer(result.transfer.id),
    });
    setAddMoneyGoal(null);
    return true;
  };

  const handleMoney = ({ type, amount, accountId }) => {
    const goal = goals.find((g) => g.id === moneySheet?.goalId);
    if (!goal) return false;
    const entry = addGoalEntry(goal.id, { type, amount, accountId });
    if (!entry) return false;
    const account = accounts.find((a) => a.id === accountId);
    showUndoableToast({
      message: type === 'add'
        ? `Added ${formatMoneyCurrency(amount, baseCurrency)} to ${goal.name} from ${account?.label ?? 'account'}`
        : `Took ${formatMoneyCurrency(amount, baseCurrency)} out of ${goal.name}`,
      onUndo: () => removeGoalEntry(goal.id, entry.id),
    });
    setMoneySheet(null);
    return true;
  };

  const handleRelease = (goal) => {
    const held = goalAddedTotal(goal);
    showDialog(
      `${goal.name} done?`,
      held > 0
        ? `The ${formatMoneyCurrency(held, baseCurrency)} set aside is freed in its accounts, and the goal moves to Archived. Record the purchase as an expense as usual.`
        : 'The goal moves to Archived.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Done',
          onPress: () => {
            releaseGoal(goal.id);
            showToast(`${goal.name} archived`, { variant: 'success', duration: 1800 });
          },
        },
      ],
    );
  };

  // Archiving frees what the goal holds, so archived goals never keep money
  // set aside out of sight (no Take out, not in the account warnings).
  const handleArchive = (goal) => {
    const held = goal.kind === 'save' ? goalAddedTotal(goal) : 0;
    if (held <= 0) {
      setGoalActive(goal.id, false);
      return;
    }
    showDialog(
      `Archive ${goal.name}?`,
      `The ${formatMoneyCurrency(held, baseCurrency)} set aside is freed in its accounts. Reactivate it later and add money again if you need to.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Archive',
          onPress: () => {
            releaseGoal(goal.id, 'Archived');
            showToast(`${goal.name} archived`, { variant: 'success', duration: 1800 });
          },
        },
      ],
    );
  };

  const editingGoal = editingId != null ? goals.find((g) => g.id === editingId) ?? null : null;
  const activeGoals   = goals.filter((g) => g.active !== false);
  const archivedGoals = goals.filter((g) => g.active === false);

  // Multi-currency (F9): goal `target` is denominated in the app's base
  // currency, so normalise assets/expenses to base before feeding them
  // into `computeGoalProgress`. Otherwise a USD balance would be
  // compared to an INR target and always look tiny.
  const { assets: assetsInBase, expenses: expensesInBase } = useMemo(
    () => goalInputsInBase({ assets, expenses }, fxRates, baseCurrency),
    [assets, expenses, fxRates, baseCurrency],
  );
  const emergencyEstimate = useMemo(() => {
    const now = Date.now();
    const cutoff = now - (90 * 24 * 60 * 60 * 1000);
    const recent = expensesInBase.filter((expense) => {
      const time = new Date(expense.createdAt).getTime();
      return Number.isFinite(time) && time >= cutoff && time <= now;
    });
    if (recent.length === 0) return null;
    const total = recent.reduce((sum, expense) => sum + Math.max(0, Number(expense.amount) || 0), 0);
    if (total <= 0) return null;
    const oldest = Math.min(...recent.map((expense) => new Date(expense.createdAt).getTime()));
    const observedMonths = Math.max(1, Math.min(3, (now - oldest) / (30 * 24 * 60 * 60 * 1000)));
    const monthlyAverage = total / observedMonths;
    return {
      monthlyAverage,
      targetAmount: Math.max(1000, Math.round((monthlyAverage * 6) / 1000) * 1000),
      observedMonths,
    };
  }, [expensesInBase]);

  const progressById = useMemo(() => {
    const map = {};
    for (const g of goals) {
      const p = computeGoalProgress(g, { assets: assetsInBase, expenses: expensesInBase, accounts });
      // Until Net Worth has loaded every linked asset looks "missing".
      map[g.id] = netWorthReady ? p : { ...p, staleLinks: 0 };
    }
    return map;
  }, [goals, assetsInBase, expensesInBase, accounts, netWorthReady]);

  // Account balances today, and how much of each is set aside for goals.
  const balances = useMemo(
    () => computeAccountBalances({
      accounts, income, expenses, investments, transfers, fxRates, baseCurrency,
      asOf: new Date().toISOString(),
    }),
    [accounts, income, expenses, investments, transfers, fxRates, baseCurrency],
  );
  const setAside = useMemo(() => setAsideByAccount(goals), [goals]);
  const setAsideIds = useMemo(() => new Set(setAside.keys()), [setAside]);
  // Money can be set aside from base-currency accounts not linked whole to a goal.
  const sources = useMemo(
    () => accounts
      .filter((a) => String(a.currency ?? baseCurrency).toUpperCase() === String(baseCurrency).toUpperCase())
      .filter((a) => !isAccountClaimedByGoal(a.id, assets, goals))
      .map((account) => ({ account, free: freeInAccount(account.id, balances, setAside) })),
    [accounts, assets, goals, balances, setAside, baseCurrency],
  );
  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label ?? 'Deleted account';
  // Rows for the top card: accounts holding set-aside money, then accounts linked whole.
  const accountRows = useMemo(() => {
    const rows = [...setAside].map(([id, held]) => {
      const balance = Number(balances.get(id)) || 0;
      return { id, label: accountLabel(id), held, free: balance - held, short: Math.max(0, held - Math.max(0, balance)) };
    });
    return rows.sort((a, b) => b.held - a.held);
  }, [setAside, balances, accounts]);
  const linkedRows = useMemo(() => activeGoals
    .filter((g) => goalCountMode(g) === 'linked')
    .map((g) => ({
      goal: g,
      names: [
        ...(g.linkedAccountIds ?? []).map(accountLabel),
        ...(g.linkedAssetIds ?? []).map((id) => assets.find((a) => a.id === id)?.name).filter(Boolean),
      ],
    }))
    .filter((r) => r.names.length > 0), [activeGoals, accounts, assets]);

  const accountsForNewGoal = useMemo(
    () => filterAccountsForGoalPicker(accounts, assets, goals),
    [accounts, assets, goals],
  );
  const assetsForNewGoal = useMemo(
    () => filterOtherAssetsForGoalPicker(assets, goals),
    [assets, goals],
  );
  const availableTemplates = GOAL_TEMPLATES
    .filter((template) => !goals.some((goal) => goal.name.trim().toLowerCase() === template.name.toLowerCase()))
    .map((template) => template.id === 'emergency' && emergencyEstimate
      ? {
          ...template,
          targetAmount: emergencyEstimate.targetAmount,
          estimateNote: `6 months × ${formatMoneyCurrency(emergencyEstimate.monthlyAverage, baseCurrency)} recent monthly spending`,
        }
      : template);

  const saveTotals = activeGoals
    .filter((g) => g.kind === 'save')
    .reduce((sum, g) => ({
      count: sum.count + 1,
      current: sum.current + (Number(progressById[g.id]?.current) || 0),
      target: sum.target + (Number(progressById[g.id]?.target) || 0),
    }), { count: 0, current: 0, target: 0 });

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {!embedded ? (
          <ScreenHelpIntro
            title="Goals"
            subtitle="Save toward a target or cap spending for a custom date window."
            help={HELP_GOALS}
          />
        ) : null}

        {!creating && !editingId && saveTotals.count > 0 ? (
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>SAVED TOWARDS GOALS</Text>
            <Text style={styles.heroValue}>{formatMoneyCurrency(saveTotals.current, baseCurrency)}</Text>
            <Text style={styles.heroSub}>
              {saveTotals.target > 0 ? Math.round((saveTotals.current / saveTotals.target) * 100) : 0}% of {formatMoneyCurrency(saveTotals.target, baseCurrency)} across {saveTotals.count} goal{saveTotals.count === 1 ? '' : 's'}
            </Text>
            {linkedRows.length + accountRows.length > 0 ? (
              <View style={styles.accountList}>
                {linkedRows.map((r) => (
                  <View key={`l_${r.goal.id}`} style={styles.accountRow}>
                    <Text style={styles.accountName} numberOfLines={1}>{r.names.join(', ')}</Text>
                    <Text style={styles.accountMeta} numberOfLines={1}>Linked to {r.goal.name}</Text>
                  </View>
                ))}
                {accountRows.map((r) => (
                  <View key={r.id} style={styles.accountRow}>
                    <Text style={styles.accountName} numberOfLines={1}>{r.label}</Text>
                    <Text style={[styles.accountMeta, r.short > 0 && { color: themeColors.state.warningSurfaceText }]} numberOfLines={1}>
                      {formatMoneyCurrency(r.held, baseCurrency)} set aside · {r.short > 0
                        ? `short ${formatMoneyCurrency(r.short, baseCurrency)}`
                        : `${formatMoneyCurrency(Math.max(0, r.free), baseCurrency)} free`}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        {!creating && !editingId && availableTemplates.length > 0 ? (
          <View style={styles.templates}>
            <Text style={styles.templateTitle}>SUGGESTED FINANCIAL GOALS</Text>
            <Text style={styles.templateHint}>Choose a starting point, then adjust the amount. Add money to it whenever you can.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templateRow}>
              {availableTemplates.map((template) => (
                <TouchableOpacity
                  key={template.id}
                  style={styles.templateCard}
                  onPress={() => { setGoalTemplate(template); setCreating(true); setEditingId(null); }}
                >
                  <Text style={styles.templateName}>{template.name}</Text>
                  <Text style={styles.templateAmount}>{formatMoneyCurrency(template.targetAmount, baseCurrency)}</Text>
                  {template.estimateNote ? <Text style={styles.templateEstimate}>{template.estimateNote}</Text> : null}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {creating && (
          <>
            {goalTemplate?.id === 'emergency' && goalTemplate.estimateNote ? (
              <View style={styles.estimateBanner}>
                <Text style={styles.estimateBannerTitle}>Personalized emergency-fund estimate</Text>
                <Text style={styles.estimateBannerText}>{goalTemplate.estimateNote}. You can change this amount before saving.</Text>
              </View>
            ) : null}
            <GoalForm
              key={goalTemplate?.id ?? 'blank-goal'}
              initialValues={goalTemplate}
              lockKind={lockCreateKind}
              assets={assetsForNewGoal}
              allAssets={assets}
              accounts={accountsForNewGoal}
              totalAssetCount={assets.length}
              totalAccountCount={accounts.length}
              expenseCategories={categories.expense}
              sources={sources}
              setAsideAccountIds={setAsideIds}
              onSubmit={handleAdd}
              onCancel={() => { setCreating(false); setGoalTemplate(null); setLockCreateKind(false); }}
            />
          </>
        )}

        {editingGoal ? (
          <GoalForm
            key={editingGoal.id}
            initialValues={editingGoal}
            assets={filterOtherAssetsForGoalPicker(assets, goals, { excludeGoalId: editingGoal.id })}
            allAssets={assets}
            accounts={filterAccountsForGoalPicker(accounts, assets, goals, { excludeGoalId: editingGoal.id })}
            totalAssetCount={assets.length}
            totalAccountCount={accounts.length}
            expenseCategories={categories.expense}
            sources={sources}
            setAsideAccountIds={setAsideIds}
            submitLabel="Save changes"
            onSubmit={handleEdit(editingGoal.id)}
            onCancel={() => setEditingId(null)}
          />
        ) : null}

        {goals.length === 0 && !creating && <EmptyState />}

        {!creating && !editingGoal && activeGoals.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>ACTIVE</Text>
            {activeGoals.map((g) => (
              <GoalCard
                key={g.id}
                goal={g}
                progress={progressById[g.id]}
                onEdit={() => { setEditingId(g.id); setCreating(false); }}
                onDelete={() => handleDelete(g)}
                onArchive={() => handleArchive(g)}
                onMoveMoneyIn={goalCountMode(g) === 'linked' && goalDepositTargets(g, assets, accounts).length > 0
                  ? () => setAddMoneyGoal(g) : undefined}
                onAddMoney={g.kind === 'save' && goalCountsEntries(g) ? () => setMoneySheet({ goalId: g.id, type: 'add' }) : undefined}
                onTakeOut={g.kind === 'save' && goalAddedTotal(g) > 0 ? () => setMoneySheet({ goalId: g.id, type: 'take' }) : undefined}
                onHistory={g.kind === 'save' ? () => navigation?.navigate?.('GoalHistory', { goalId: g.id }) : undefined}
                onDone={g.kind === 'save' && progressById[g.id]?.status === 'complete' ? () => handleRelease(g) : undefined}
                linkedNote={goalCountMode(g) === 'linked'
                  ? linkedRows.find((r) => r.goal.id === g.id)?.names.join(' + ')
                  : null}
                addedTotal={goalAddedTotal(g)}
                shortAccounts={goalShortAccounts(g, balances, setAside).map((x) => ({ ...x, label: accountLabel(x.accountId) }))}
                baseCurrency={baseCurrency}
              />
            ))}
          </>
        )}

        {!creating && !editingGoal && archivedGoals.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>ARCHIVED</Text>
            {archivedGoals.map((g) => (
              <GoalCard
                key={g.id}
                goal={g}
                progress={progressById[g.id]}
                onEdit={() => { setEditingId(g.id); setCreating(false); }}
                onDelete={() => handleDelete(g)}
                onArchive={() => setGoalActive(g.id, true)}
                onTakeOut={g.kind === 'save' && goalAddedTotal(g) > 0 ? () => setMoneySheet({ goalId: g.id, type: 'take' }) : undefined}
                addedTotal={goalAddedTotal(g)}
                onHistory={g.kind === 'save' ? () => navigation?.navigate?.('GoalHistory', { goalId: g.id }) : undefined}
                baseCurrency={baseCurrency}
                archived
              />
            ))}
          </>
        )}

        {moneySheet && goals.some((g) => g.id === moneySheet.goalId) ? (() => {
          const goal = goals.find((g) => g.id === moneySheet.goalId);
          const holdings = [...goalSetAsideByAccount(goal)].map(([id, amount]) => ({
            account: accounts.find((a) => a.id === id) ?? { id, label: 'Deleted account' },
            amount,
          }));
          return (
            <GoalMoneySheet
              goal={goal}
              progress={progressById[goal.id]}
              initialType={moneySheet.type}
              sources={sources}
              holdings={holdings}
              baseCurrency={baseCurrency}
              onSubmit={handleMoney}
              onClose={() => setMoneySheet(null)}
            />
          );
        })() : null}

        {addMoneyGoal ? (
          <AddMoneySheet
            goal={addMoneyGoal}
            targets={goalDepositTargets(addMoneyGoal, assets, accounts)}
            accounts={accounts}
            baseCurrency={baseCurrency}
            onSubmit={handleAddMoney}
            onClose={() => setAddMoneyGoal(null)}
          />
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

function GoalCard({
  onAddMoney,
  onTakeOut,
  onMoveMoneyIn,
  onHistory,
  onDone,
  linkedNote = null,
  addedTotal = 0,
  shortAccounts = [],
  goal,
  progress,
  onEdit,
  onDelete,
  onArchive,
  baseCurrency,
  archived = false,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    current, target, percent, status, daysLeft, monthlyNeeded, staleLinks,
  } = progress ?? {};

  // A reached savings goal isn't "overdue" just because its date has passed,
  // and a spending cap whose window closed has simply ended.
  const isCap = goal.kind === 'spend_cap';
  const reached = !isCap && status === 'complete';
  const ended = daysLeft != null && daysLeft < 0;
  const daysCopy =
    daysLeft == null || reached ? null
    : ended          ? (isCap ? 'Window ended' : `${Math.abs(daysLeft)}d overdue`)
    : daysLeft === 0 ? (isCap ? 'Last day of the window' : 'Today is the deadline')
    :                  `${daysLeft} days left`;

  return (
    <View style={[styles.card, archived && { opacity: 0.6 }]}>
      <View style={styles.cardHeader}>
        <CategoryIcon
          category={{ icon: goalIconName(goal), emoji: goal.emoji, label: goal.name, color: GOAL_TILE_COLOR }}
          size={40}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.cardTitle} numberOfLines={1}>{goal.name}</Text>
          <Text style={styles.cardKind} numberOfLines={1}>
            {formatMoneyCurrency(current, baseCurrency)} of {formatMoneyCurrency(target, baseCurrency)}
          </Text>
        </View>
        {STATUS_PILL[status] ? (
          <View style={[styles.statusPill, { backgroundColor: themeColors.state[`${STATUS_PILL[status].tone}Surface`] }]}>
            <Text style={[styles.statusPillText, { color: STATUS_PILL[status].tone === 'error' ? themeColors.state.errorText : themeColors.state[`${STATUS_PILL[status].tone}SurfaceText`] }]}>
              {STATUS_PILL[status].label}
            </Text>
          </View>
        ) : null}
      </View>

      <View style={styles.progressWrap}>
        <GoalProgressBar percent={percent} status={status} />
      </View>

      <View style={styles.metaRow}>
        {daysLeft != null && !reached ? (
          ended && isCap
            ? <StatusBadge label="Ended" tone="neutral" />
            : <StatusBadge status={ended ? 'overdue' : daysLeft === 0 ? 'due_today' : 'upcoming'} />
        ) : null}
        {daysCopy && (
          <View style={styles.metaItem}>
            <AppIcon name="hourglass" size={12} color={themeColors.text.secondary} strokeWidth={2} />
            <Text style={styles.metaText}>{daysCopy}</Text>
          </View>
        )}
        {monthlyNeeded != null && monthlyNeeded > 0 && (
          <View style={styles.metaItem}>
            <AppIcon name="calendar" size={12} color={themeColors.text.secondary} strokeWidth={2} />
            <Text style={styles.metaText}>
              ~{formatMoneyCurrency(monthlyNeeded, baseCurrency)}/mo needed
            </Text>
          </View>
        )}
      </View>

      {linkedNote ? (
        <View style={styles.metaItem}>
          <AppIcon name="link-2" size={12} color={themeColors.text.secondary} strokeWidth={2} />
          <Text style={styles.metaText} numberOfLines={1}>
            {linkedNote} linked{addedTotal > 0 ? ` · ${formatMoneyCurrency(addedTotal, baseCurrency)} added` : ''}
          </Text>
        </View>
      ) : null}

      {shortAccounts.map((x) => (
        <View key={x.accountId} style={styles.warnBox}>
          <AppIcon name="alert-triangle" size={14} color={themeColors.state.warningSurfaceText} strokeWidth={2.2} />
          <Text style={styles.warnText}>
            Goals have {formatMoneyCurrency(x.setAside, baseCurrency)} set aside in {x.label}, but it has only {formatMoneyCurrency(x.balance, baseCurrency)}.
            Add money to {x.label} or take {formatMoneyCurrency(x.short, baseCurrency)} out of a goal.
          </Text>
        </View>
      ))}

      {onHistory || onAddMoney || onTakeOut || onMoveMoneyIn || onDone ? (
        <View style={styles.moneyRow}>
          {onHistory ? (
            <TouchableOpacity onPress={onHistory} hitSlop={8} accessibilityRole="button" accessibilityLabel={`History of ${goal.name}`}>
              <Text style={styles.historyText}>History ›</Text>
            </TouchableOpacity>
          ) : null}
          <View style={styles.moneyActions}>
            {onTakeOut ? (
              <TouchableOpacity onPress={onTakeOut} hitSlop={8} style={styles.addMoney} accessibilityRole="button">
                <Text style={[styles.addMoneyText, { color: themeColors.text.secondary }]}>Take out</Text>
              </TouchableOpacity>
            ) : null}
            {onMoveMoneyIn ? (
              <TouchableOpacity onPress={onMoveMoneyIn} hitSlop={8} style={styles.addMoney} accessibilityRole="button">
                <Text style={styles.addMoneyText}>Move money in</Text>
              </TouchableOpacity>
            ) : null}
            {onAddMoney && !onDone ? (
              <TouchableOpacity onPress={onAddMoney} hitSlop={8} style={styles.addMoney} accessibilityRole="button">
                <Text style={styles.addMoneyText}>Add money</Text>
              </TouchableOpacity>
            ) : null}
            {onDone ? (
              <TouchableOpacity onPress={onDone} hitSlop={8} style={[styles.addMoney, styles.doneBtn]} accessibilityRole="button">
                <Text style={[styles.addMoneyText, { color: themeColors.text.inverse }]}>Done</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </View>
      ) : null}

      {staleLinks > 0 ? (
        <Text style={styles.staleNote}>
          {staleLinks === 1 ? 'A linked account or asset was' : `${staleLinks} linked accounts or assets were`} deleted
          and no longer count. Edit this goal to link another.
        </Text>
      ) : null}

      <View style={styles.actionsRow}>
        <TouchableOpacity
          onPress={onDelete}
          hitSlop={8}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${goal.name}`}
        >
          <AppIcon name="x" size={14} color={themeColors.text.secondary} strokeWidth={2.4} />
        </TouchableOpacity>
        <AppButton
          label="Edit"
          variant="ghost"
          fullWidth={false}
          onPress={onEdit}
          style={styles.actionGhost}
          textStyle={styles.actionGhostText}
        />
        <AppButton
          label={archived ? 'Reactivate' : 'Archive'}
          variant="ghost"
          fullWidth={false}
          onPress={onArchive}
          style={styles.actionGhost}
          textStyle={styles.actionGhostText}
        />
      </View>

    </View>
  );
}

function EmptyState() {
  return (
    <VisualEmptyState
      hero
      illustration="goal"
      icon="target"
      title="No goals yet"
      body="Set a savings target or a spending cap. Progress updates as you add transactions."
      hint="Start with (+) to create your first goal."
    />
  );
}

const GOAL_TILE_COLOR = '#10b981';

const STATUS_PILL = {
  on_track: { label: 'On track', tone: 'success' },
  in_progress: { label: 'In progress', tone: 'info' },
  not_started: { label: 'Not started', tone: 'info' },
  behind: { label: 'Behind schedule', tone: 'warning' },
  complete: { label: 'Reached', tone: 'success' },
  safe: { label: 'Within cap', tone: 'success' },
  warn: { label: 'Near cap', tone: 'warning' },
  over: { label: 'Over cap', tone: 'error' },
};

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: {
    padding: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: 96,
    gap: spacing.sm,
  },
  hero: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: spacing.lg },
  heroLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  heroValue: { fontSize: 30, fontWeight: '800', color: c.text.primary, marginTop: 4, fontVariant: ['tabular-nums'] },
  heroSub: { fontSize: 13, color: c.text.secondary, marginTop: 2 },
  statusPill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  statusPillText: { fontSize: 11.5, fontWeight: '700' },
  addMoney: { justifyContent: 'center', minHeight: 32, paddingHorizontal: 4 },
  doneBtn: { backgroundColor: c.accent.primary, borderRadius: 10, paddingHorizontal: 14 },
  moneyRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    borderTopWidth: 1, borderTopColor: c.border.subtle, paddingTop: 8,
  },
  moneyActions: { flexDirection: 'row', alignItems: 'center', gap: 14, marginLeft: 'auto' },
  historyText: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
  warnBox: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start', padding: 10, borderRadius: 12,
    backgroundColor: c.state.warningSurface,
  },
  warnText: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },
  accountList: { marginTop: spacing.sm, borderTopWidth: 1, borderTopColor: c.border.subtle },
  accountRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle,
  },
  accountName: { flex: 1, minWidth: 0, fontSize: 13, fontWeight: '600', color: c.text.primary },
  accountMeta: { fontSize: 12.5, color: c.text.secondary },
  addMoneyText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: c.text.secondary,
    letterSpacing: 0.8,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  templates: { marginBottom: spacing.sm },
  templateTitle: { fontSize: 11, fontWeight: '800', color: c.text.secondary, letterSpacing: 0.8 },
  templateHint: { fontSize: 12, lineHeight: 17, color: c.text.muted, marginTop: 3 },
  templateRow: { gap: spacing.sm, paddingTop: spacing.sm, paddingRight: spacing.lg },
  templateCard: { width: 150, backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.lg, padding: spacing.md },
  templateName: { fontSize: 13, fontWeight: '800', color: c.text.primary },
  templateAmount: { fontSize: 11, color: c.text.secondary, marginTop: 3 },
  templateEstimate: { fontSize: 10, lineHeight: 14, color: c.accent.income, marginTop: 5 },
  estimateBanner: { backgroundColor: c.bg.surfaceAlt, borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.lg, padding: spacing.md, marginBottom: spacing.xs },
  estimateBannerTitle: { fontSize: 13, fontWeight: '800', color: c.text.primary },
  estimateBannerText: { fontSize: 11, lineHeight: 16, color: c.text.secondary, marginTop: 3 },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: spacing.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text.primary,
  },
  cardKind: {
    fontSize: 12.5,
    color: c.text.secondary,
  },
  deleteBtn: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: c.bg.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },

  progressWrap: { marginTop: 6 },

  metaRow: {
    flexDirection: 'row',
    gap: spacing.md,
    flexWrap: 'wrap',
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: {
    fontSize: 12,
    color: c.text.secondary,
    fontWeight: '600',
  },

  staleNote: {
    fontSize: 12,
    lineHeight: 17,
    color: c.accent.warningText,
    fontWeight: '600',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  actionGhost: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    minHeight: 32,
    borderRadius: 10,
    backgroundColor: c.accent.primarySoft,
  },
  actionGhostText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: c.accent.primary,
  },
});
