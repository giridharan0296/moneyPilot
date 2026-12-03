// ----------------------------------------------------------------------------
// BudgetScreen — the "Budgets" management screen.
//
// Layout:
//
//   ┌───────────────────────────────────────┐
//   │  Health hero: X of Y within budget    │
//   │  Total: ₹spent / ₹limit  (period)     │
//   └───────────────────────────────────────┘
//   ┌───────────────────────────────────────┐
//   │  🧾 Food        Monthly · Jul 2026    │
//   │  ▓▓▓▓▓▓░░░░░  ₹3200 / ₹5000  64%      │
//   │  ⭘ Active toggle · ✎ Edit · ✕ Delete  │
//   └───────────────────────────────────────┘
//   ...
//   Header "+" opens the inline create form.
//
// Actions:
//   - Row tap  → inline edit form
//   - Delete   → undoable toast
//   - Pause    → in the edit view; paused budgets stay in the list but
//                aren't counted in the summary hero
// ----------------------------------------------------------------------------

import { usePeriodPrefs } from '../lib/periodPrefs';
import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useRoute } from '@react-navigation/native';
import {
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import BudgetForm from '../components/BudgetForm';
import BudgetProgressBar from '../components/BudgetProgressBar';
import CategoryIcon from '../components/CategoryIcon';
import { buildSafeToSpend } from '../lib/safeToSpend';
import AppIcon from '../components/AppIcon';
import ScreenHelpIntro from '../components/ScreenHelpIntro';
import { HELP_BUDGETS } from '../lib/helpContent';
import { useBudgets } from '../contexts/BudgetContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import {
  budgetDisplayLabel,
  budgetHistory,
  computeProgress,
  daysLeftInPeriod,
  periodLabel,
} from '../lib/budget';
import { radii, spacing } from '../lib/theme';
import {
  baseAmountOf,
  formatMoney as formatMoneyCurrency,
} from '../lib/currency';
import KeyboardSafeView from '../components/KeyboardSafeView';

export function BudgetPane({
  embedded = false,
  navigation,
  route: routeProp,
  createSignal = null,
  onCreatingChange,
  closeCreateSignal = 0,
  onCreateSignalHandled,
  onEditingChange,
}) {
  // Hooks must run unconditionally: always read the navigator route, then
  // prefer the one the caller passed.
  const navRoute = useRoute();
  const route = routeProp ?? navRoute;
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    budgets,
    addBudget,
    updateBudget,
    deleteBudget,
    restoreBudget,
    setBudgetActive,
    findExistingId,
  } = useBudgets();
  const { categories, baseCurrency, fxRates } = useSettings();
  const { expenses } = useTransactions();
  const { showToast, showUndoableToast } = useToast();

  const expenseCategories = categories.expense ?? [];

  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [budgetTemplate, setBudgetTemplate] = useState(null);
  // A suggested limit from Reports → Budgets ("Raise to ₹12,800"): opens that
  // budget's editor with the amount filled in. Nothing is saved until Save.
  const [prefill, setPrefill] = useState(null);

  useEffect(() => {
    const id = route.params?.editBudgetId;
    if (!id) return;
    setCreating(false);
    setBudgetTemplate(null);
    setEditingId(id);
    const amount = Number(route.params?.suggestedAmount);
    setPrefill(Number.isFinite(amount) && amount > 0 ? { id, amount } : null);
    navigation?.setParams?.({ editBudgetId: undefined, suggestedAmount: undefined });
  }, [route.params?.editBudgetId, route.params?.suggestedAmount, navigation]);

  // The suggestion applies once: drop it when that editor closes.
  useEffect(() => {
    if (prefill && editingId !== prefill.id) setPrefill(null);
  }, [editingId, prefill]);

  useEffect(() => {
    if (!embedded && route.params?.create) {
      setEditingId(null);
      setBudgetTemplate(route.params.template ?? null);
      setCreating(true);
      navigation?.setParams?.({ create: undefined, template: undefined });
    }
  }, [embedded, route.params?.create, route.params?.template, navigation]);

  useEffect(() => {
    if (!createSignal || createSignal.type !== 'budget') return;
    setEditingId(null);
    setBudgetTemplate(createSignal.template ?? null);
    setCreating(true);
    onCreateSignalHandled?.();
  }, [createSignal, onCreateSignalHandled]);

  useEffect(() => {
    onEditingChange?.(creating || editingId != null);
  }, [creating, editingId, onEditingChange]);

  useEffect(() => {
    onCreatingChange?.(creating);
  }, [creating, onCreatingChange]);

  useEffect(() => {
    if (!closeCreateSignal) return;
    setCreating(false);
    setBudgetTemplate(null);
  }, [closeCreateSignal]);

  // Header "+" — hidden when embedded (Plans screen owns the add flow).
  useLayoutEffect(() => {
    if (embedded || !navigation?.setOptions) return;
    navigation.setOptions({
      headerRight: () =>
        !creating ? (
          <TouchableOpacity
            onPress={() => {
              setEditingId(null);
              setBudgetTemplate(null);
              setCreating(true);
            }}
            hitSlop={12}
            style={{ paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Add budget"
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
  }, [embedded, navigation, creating, themeColors.text.primary]);

  // Progress info per budget — memoized so we don't recompute on every render.
  // Depends on `expenses` and `budgets`; both change less frequently than
  // the screen redraws (chip taps, toggles).
  // Multi-currency: budgets are held in base currency, so rewrite each
  // expense's `amount` to its base-currency snapshot before feeding it
  // into computeProgress. That keeps budget math correct even when the
  // user has a mix of USD / INR / etc. transactions.
  // Budget periods follow the user's week / month start; subscribing redraws them.
  const periodPrefs = usePeriodPrefs();

  const expensesInBase = useMemo(
    () => expenses.map((e) => ({
      ...e,
      amount: baseAmountOf(e, fxRates, baseCurrency, 'amount'),
    })),
    [expenses, fxRates, baseCurrency],
  );

  const progressById = useMemo(() => {
    const now = new Date();
    const out = {};
    for (const b of budgets) {
      out[b.id] = computeProgress(b, expensesInBase, now);
    }
    return out;
  }, [budgets, expensesInBase, periodPrefs]);

  // How each budget did in the period before this one, for the row's
  // "Last month" line. Full history is on the BudgetHistory screen.
  const lastPeriodById = useMemo(() => {
    const now = new Date();
    const out = {};
    for (const b of budgets) out[b.id] = budgetHistory(b, expensesInBase, { now, count: 1 })[0] ?? null;
    return out;
  }, [budgets, expensesInBase, periodPrefs]);

  const safeToSpend = useMemo(
    () => buildSafeToSpend({ budgets, expenses: expensesInBase }),
    [budgets, expensesInBase, periodPrefs],
  );

  const suggestedBudgets = useMemo(() => {
    const now = Date.now();
    const cutoff = now - (90 * 24 * 60 * 60 * 1000);
    const recent = expensesInBase.filter((expense) => {
      const time = new Date(expense.createdAt).getTime();
      return Number.isFinite(time) && time >= cutoff && time <= now;
    });
    const oldest = recent.length
      ? Math.min(...recent.map((expense) => new Date(expense.createdAt).getTime()))
      : now;
    const observedMonths = Math.max(1, Math.min(3, (now - oldest) / (30 * 24 * 60 * 60 * 1000)));
    const byCategory = new Map();
    let total = 0;
    for (const expense of recent) {
      const amount = Math.max(0, Number(expense.amount) || 0);
      total += amount;
      if (expense.categoryId) byCategory.set(expense.categoryId, (byCategory.get(expense.categoryId) || 0) + amount);
    }
    const roundLimit = (amount) => Math.max(100, Math.ceil(amount / 100) * 100);
    const hasMonthlyBudget = (categoryId) => budgets.some(
      (budget) => budget.categoryId === categoryId && !budget.subCategoryId && budget.period === 'monthly',
    );
    const suggestions = [];
    if (total > 0 && !hasMonthlyBudget(null)) {
      suggestions.push({
        id: 'overall', categoryId: null, subCategoryId: null, period: 'monthly',
        amount: roundLimit((total / observedMonths) * 1.05), emoji: '🎯', label: 'Overall spending',
        note: 'Recent monthly average + 5% buffer',
      });
    }
    const ranked = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
    for (const [categoryId, spent] of ranked) {
      if (suggestions.length >= 6 || hasMonthlyBudget(categoryId)) continue;
      const category = expenseCategories.find((item) => item.id === categoryId);
      if (!category) continue;
      suggestions.push({
        id: `category_${categoryId}`, categoryId, subCategoryId: null, period: 'monthly',
        amount: roundLimit((spent / observedMonths) * 1.1), emoji: category.emoji, label: category.label,
        note: 'Recent monthly average + 10% buffer',
      });
    }
    if (suggestions.length === 0) {
      const defaults = { food: 10000, bills: 15000, transport: 5000, shopping: 5000, fun: 3000 };
      for (const category of expenseCategories) {
        const amount = defaults[category.id];
        if (!amount || hasMonthlyBudget(category.id)) continue;
        suggestions.push({
          id: `default_${category.id}`, categoryId: category.id, subCategoryId: null,
          period: 'monthly', amount, emoji: category.emoji, label: category.label,
          note: 'Starter amount — adjust before saving',
        });
      }
    }
    return suggestions.slice(0, 6);
  }, [expensesInBase, expenseCategories, budgets]);

  // Summary — counts active budgets and their status distribution.
  const summary = useMemo(() => {
    const active = budgets.filter((b) => b.active);
    let safe = 0;
    let warn = 0;
    let over = 0;
    for (const b of active) {
      const p = progressById[b.id];
      if (!p) continue;
      if (p.status === 'over') over++;
      else if (p.status === 'warn') warn++;
      else safe++;
    }
    return { total: active.length, safe, warn, over };
  }, [budgets, progressById]);

  // ---- Handlers ----

  const handleAdd = (values) => {
    // Warn if the same (category, period) already exists. addBudget still
    // "succeeds" by replacing the amount, so we tell the user what happened.
    const dupId = findExistingId(
      values.categoryId,
      values.period,
      undefined,
      values.subCategoryId,
    );
    const res = addBudget(values);
    if (!res.ok) {
      showToast('Could not save budget', { variant: 'error' });
      return;
    }
    setCreating(false);
    setBudgetTemplate(null);
    if (dupId) {
      showToast('Existing budget updated with new amount', { variant: 'info' });
    } else {
      showToast('Budget added', { variant: 'success', duration: 1500 });
    }
  };

  const handleEdit = (id) => (values) => {
    const res = updateBudget(id, values);
    if (!res?.ok) {
      showToast('Could not save budget', { variant: 'error' });
      return;
    }
    setEditingId(null);
    // If the edit put this budget in the same (category, period) slot as
    // another existing one, updateBudget merges them and returns
    // merged:true — tell the user what happened so they don't wonder why
    // one of their rows just vanished.
    if (res.merged) {
      showToast('Merged into existing budget for that category + period', { variant: 'info' });
    } else {
      showToast('Budget updated', { variant: 'success', duration: 1500 });
    }
  };

  const handleDelete = (budget) => {
    if (editingId === budget.id) setEditingId(null);
    deleteBudget(budget.id);
    const label = budgetDisplayLabel(budget, expenseCategories);
    showUndoableToast({
      message: `Deleted budget: ${label}`,
      onUndo: () => restoreBudget(budget),
    });
  };

  // ---- Render ----

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {!embedded ? (
          <ScreenHelpIntro
            title="Spending limits"
            subtitle="Repeating caps that reset each week, month, or year."
            help={HELP_BUDGETS}
          />
        ) : null}
        {!creating ? <SummaryHero
          summary={summary}
          safe={safeToSpend}
          baseCurrency={baseCurrency}
        /> : null}

        {!creating && editingId == null && suggestedBudgets.length > 0 ? (
          <View style={styles.templates}>
            <Text style={styles.templateTitle}>SUGGESTED MONTHLY BUDGETS</Text>
            <Text style={styles.templateHint}>Suggestions use recent spending where available. Select one to review and edit it.</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.templateRow}>
              {suggestedBudgets.map((template) => (
                <TouchableOpacity
                  key={template.id}
                  style={styles.templateCard}
                  onPress={() => { setBudgetTemplate(template); setEditingId(null); setCreating(true); }}
                >
                  <Text style={styles.templateName}>{template.label}</Text>
                  <Text style={styles.templateAmount}>{formatMoneyCurrency(template.amount, baseCurrency)}/month</Text>
                  <Text style={styles.templateNote}>{template.note}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {creating && (
          <View style={styles.formWrap}>
            {budgetTemplate ? (
              <View style={styles.estimateBanner}>
                <Text style={styles.estimateBannerTitle}>{budgetTemplate.label} suggestion</Text>
                <Text style={styles.estimateBannerText}>{budgetTemplate.note}. You can change the category, amount, or period.</Text>
              </View>
            ) : null}
            <BudgetForm
              key={budgetTemplate?.id ?? 'blank-budget'}
              categories={expenseCategories}
              initialValues={budgetTemplate}
              submitLabel="Add budget"
              onSubmit={handleAdd}
              onCancel={() => { setCreating(false); setBudgetTemplate(null); }}
            />
          </View>
        )}

        {budgets.length === 0 && !creating && <EmptyState />}

        {!creating && budgets.map((b) => {
          const label = budgetDisplayLabel(b, expenseCategories);
          const prog = progressById[b.id] ?? {
            spent: 0,
            percent: 0,
            status: 'safe',
          };

          if (editingId === b.id) {
            return (
              <View key={b.id} style={styles.formWrap}>
                <BudgetForm
                  categories={expenseCategories}
                  key={prefill?.id === b.id ? `prefill_${prefill.amount}` : b.id}
                  initialValues={prefill?.id === b.id ? { ...b, amount: prefill.amount } : b}
                  submitLabel="Save changes"
                  onSubmit={handleEdit(b.id)}
                  onCancel={() => setEditingId(null)}
                />
                <TouchableOpacity
                  onPress={() => {
                    setBudgetActive(b.id, !b.active);
                    setEditingId(null);
                  }}
                  style={styles.deleteInlineBtn}
                  accessibilityRole="button"
                >
                  <Text style={styles.pauseInlineText}>{b.active ? 'Pause this budget' : 'Resume this budget'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleDelete(b)}
                  style={styles.deleteInlineBtn}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete budget for ${label}`}
                >
                  <Text style={styles.deleteInlineText}>Delete this budget</Text>
                </TouchableOpacity>
              </View>
            );
          }

          return (
            <TouchableOpacity
              key={b.id}
              style={[styles.row, !b.active && styles.rowInactive]}
              activeOpacity={0.7}
              onPress={() => {
                setCreating(false);
                setBudgetTemplate(null);
                setEditingId(b.id);
              }}
            >
              <View style={styles.rowHeader}>
                <CategoryIcon
                  category={b.categoryId
                    ? (expenseCategories.find((c) => c.id === b.categoryId) ?? { label })
                    : { label, icon: 'wallet', color: themeColors.accent.primary }}
                  size={40}
                />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.rowLabel} numberOfLines={1}>{label}</Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {formatMoneyCurrency(prog.spent, baseCurrency)} of {formatMoneyCurrency(b.amount, baseCurrency)}
                    {b.active ? '' : ' · Paused'}
                  </Text>
                </View>
                <Text style={statusStyle(prog.status, themeColors)}>{Math.round(prog.percent)}%</Text>
              </View>

              <BudgetProgressBar
                compact
                spent={prog.spent}
                amount={b.amount}
                percent={prog.percent}
                status={prog.status}
              />

              <Text style={styles.rowHint}>
                {copyForStatus(prog, baseCurrency)} · {periodLabel(b.period)}, {daysLeftInPeriod(b.period)} days left
              </Text>

              <View style={styles.lastRow}>
                <Text style={styles.lastText} numberOfLines={1}>
                  {lastPeriodById[b.id]
                    ? (
                      <>
                        {LAST_LABEL[b.period] ?? 'Last period'}:{' '}
                        <Text style={lastPeriodById[b.id].within ? styles.lastUnder : styles.lastOver}>
                          {formatMoneyCurrency(lastPeriodById[b.id].within ? lastPeriodById[b.id].under : lastPeriodById[b.id].over, baseCurrency)}
                          {lastPeriodById[b.id].within ? ' under' : ' over'}
                        </Text>
                      </>
                    )
                    : 'No history yet'}
                </Text>
                <TouchableOpacity
                  onPress={() => navigation?.navigate('BudgetHistory', { budgetId: b.id })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`History for ${label}`}
                >
                  <Text style={styles.historyLink}>History ›</Text>
                </TouchableOpacity>
              </View>
            </TouchableOpacity>
          );
        })}

        {!creating ? (
          <Text style={styles.footer}>
            Budgets track expense transactions only. Paused budgets stay in the
            list but don't count toward the summary.
          </Text>
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

// ----------------------------------------------------------------------------
// Sub-components
// ----------------------------------------------------------------------------

const LAST_LABEL = { monthly: 'Last month', weekly: 'Last week', yearly: 'Last year' };

function SummaryHero({ summary, safe: month, baseCurrency }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { total, safe, warn, over } = summary;
  const empty = total === 0;

  if (month) {
    const ahead = month.usedPercent > month.monthPercent;
    const title = new Date().toLocaleDateString(undefined, { month: 'long' });
    return (
      <View style={styles.hero}>
        <View style={styles.heroTop}>
          <Text style={styles.heroLabel}>{title.toUpperCase()} BUDGET</Text>
          <View style={[styles.heroStatus, { backgroundColor: ahead ? themeColors.state.warningSurface : themeColors.state.successSurface }]}>
            <Text style={[styles.heroStatusText, { color: ahead ? themeColors.state.warningSurfaceText : themeColors.state.successSurfaceText }]}>
              {month.over > 0 ? 'Over budget' : ahead ? 'Ahead of pace' : 'On pace'}
            </Text>
          </View>
        </View>
        <Text style={styles.heroValue}>
          {formatMoneyCurrency(month.over > 0 ? month.over : month.left, baseCurrency)} <Text style={styles.heroValueUnit}>{month.over > 0 ? 'over' : 'left'}</Text>
        </Text>
        <Text style={styles.heroSub}>
          {formatMoneyCurrency(month.spent, baseCurrency)} spent of {formatMoneyCurrency(month.amount, baseCurrency)}
        </Text>
        <View style={styles.heroTrack}>
          <View
            style={[
              styles.heroFill,
              {
                width: `${Math.min(100, month.usedPercent)}%`,
                backgroundColor: month.over > 0 ? themeColors.accent.expense : ahead ? themeColors.accent.warning : themeColors.accent.income,
              },
            ]}
          />
          <View style={[styles.heroMarker, { left: `${Math.min(100, month.monthPercent)}%` }]} />
        </View>
        <View style={styles.heroFoot}>
          <Text style={styles.heroFootText}>{Math.round(month.usedPercent)}% used</Text>
          <Text style={styles.heroFootText}>Today is {Math.round(month.monthPercent)}% through the month</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.hero}>
      <Text style={styles.heroLabel}>BUDGET HEALTH</Text>
      {empty ? (
        <>
          <Text style={styles.heroValue}>No budgets yet</Text>
          <Text style={styles.heroSub}>
            Set spending caps per category or an overall limit.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.heroValue}>
            {safe} of {total} within budget
          </Text>
          <View style={styles.heroPillsRow}>
            <SummaryPill color={themeColors.accent.income} count={safe} label="Safe" />
            <SummaryPill color={themeColors.accent.warning} count={warn} label="Near" />
            <SummaryPill color={themeColors.accent.expense} count={over} label="Over" />
          </View>
        </>
      )}
    </View>
  );
}

function SummaryPill({ color, count, label }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.heroPill, { borderColor: color }]}>
      <Text style={[styles.heroPillCount, { color }]}>{count}</Text>
      <Text style={styles.heroPillLabel}>{label}</Text>
    </View>
  );
}

function EmptyState() {
  return (
    <VisualEmptyState
      hero
      illustration="budget"
      icon="gauge"
      title="No budgets yet"
      body="Set a monthly limit for a category, or an overall cap. A progress bar fills as you spend."
      hint="Start with (+) to create your first budget."
    />
  );
}

function copyForStatus({ status, spent, remaining, percent }, baseCurrency) {
  const abs = formatMoneyCurrency(Math.abs(remaining), baseCurrency);
  if (status === 'over') return `Over by ${abs}`;
  if (status === 'warn') return `${abs} left · ${Math.round(percent)}%`;
  return `${abs} left`;
}

function statusStyle(status, themeColors) {
  const color =
    status === 'over'
      ? themeColors.accent.expense
      : status === 'warn'
        ? themeColors.state.warningSurfaceText
        : themeColors.accent.income;
  return { color, fontSize: 14, fontWeight: '700' };
}

// ----------------------------------------------------------------------------
// Styles
// ----------------------------------------------------------------------------
const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: 96, gap: spacing.md },

  // Hero
  hero: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: spacing.lg,
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xs },
  heroStatus: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  heroStatusText: { fontSize: 11.5, fontWeight: '700' },
  heroValueUnit: { fontSize: 15, fontWeight: '600', color: c.text.secondary },
  heroTrack: { height: 10, borderRadius: 5, backgroundColor: c.bg.surfaceAlt, marginTop: spacing.md },
  heroFill: { height: 10, borderRadius: 5 },
  heroMarker: { position: 'absolute', top: -3, width: 3, height: 16, marginLeft: -1, borderRadius: 2, backgroundColor: c.text.primary },
  heroFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm, marginTop: spacing.sm },
  heroFootText: { fontSize: 12.5, color: c.text.secondary },
  heroLabel: {
    color: c.text.secondary,
    fontSize: 11,
    letterSpacing: 1,
    fontWeight: '700',
    marginBottom: spacing.xs,
  },
  heroValue: {
    color: c.text.primary,
    fontSize: 30,
    fontWeight: '800',
    textAlign: 'left',
  },
  heroSub: {
    color: c.text.secondary,
    fontSize: 13,
    marginTop: spacing.xs,
    textAlign: 'left',
  },
  heroPillsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  heroPill: {
    borderWidth: 1.5,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    minWidth: 60,
    alignItems: 'center',
    backgroundColor: c.bg.surfaceAlt,
  },
  heroPillCount: { fontSize: 18, fontWeight: '800' },
  heroPillLabel: {
    fontSize: 10,
    color: c.text.secondary,
    fontWeight: '700',
    letterSpacing: 0.5,
  },

  // Row
  templates: { marginBottom: spacing.xs },
  templateTitle: { fontSize: 11, fontWeight: '800', color: c.text.secondary, letterSpacing: 0.8 },
  templateHint: { fontSize: 12, lineHeight: 17, color: c.text.muted, marginTop: 3 },
  templateRow: { gap: spacing.sm, paddingTop: spacing.sm, paddingRight: spacing.lg },
  templateCard: { width: 160, backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.lg, padding: spacing.md },
  templateName: { fontSize: 13, fontWeight: '800', color: c.text.primary },
  templateAmount: { fontSize: 11, color: c.text.secondary, marginTop: 3 },
  templateNote: { fontSize: 10, lineHeight: 14, color: c.accent.income, marginTop: 5 },
  estimateBanner: { backgroundColor: c.bg.surfaceAlt, borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.lg, padding: spacing.md },
  estimateBannerTitle: { fontSize: 13, fontWeight: '800', color: c.text.primary },
  estimateBannerText: { fontSize: 11, lineHeight: 16, color: c.text.secondary, marginTop: 3 },
  row: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: spacing.sm,
  },
  rowInactive: { opacity: 0.55 },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowHint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  lastRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: c.border.subtle,
  },
  lastText: { flex: 1, fontSize: 12.5, color: c.text.secondary },
  lastUnder: { color: c.accent.income, fontWeight: '700' },
  lastOver: { color: c.accent.expense, fontWeight: '700' },
  historyLink: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  rowLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text.primary,
  },
  rowMeta: {
    fontSize: 12.5,
    color: c.text.secondary,
    marginTop: 2,
  },

  // Forms
  formWrap: { gap: spacing.md },
  deleteInlineBtn: {
    alignSelf: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  pauseInlineText: { color: c.accent.primary, fontWeight: '600', fontSize: 13 },
  deleteInlineText: {
    color: c.accent.expense,
    fontWeight: '600',
    fontSize: 13,
  },

  footer: {
    color: c.text.muted,
    fontSize: 11,
    marginTop: spacing.md,
    lineHeight: 16,
  },
});
