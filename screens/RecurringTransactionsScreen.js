// ----------------------------------------------------------------------------
// RecurringTransactionsScreen — manage rules that auto-generate transactions.
//
// Layout:
//   - Optional "+ New rule" button in the header (also inline when empty).
//   - Grouped list: Expenses / Income / Investments each in its own section.
//   - Each row shows: category emoji, note (or category label), amount,
//     frequency summary, "Next: <date>", active toggle, edit + delete.
//   - Tap a row (or the header button) to open an inline add / edit form.
//
// Auto-generation lives in RecurringContext (runs once at app start).
// This screen is purely for CRUD-ing the rules themselves.
// ----------------------------------------------------------------------------

import { useEffect, useLayoutEffect, useState } from 'react';
import { useRoute } from '@react-navigation/native';
import {
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import RecurringForm from '../components/RecurringForm';
import AppIcon from '../components/AppIcon';
import SegmentedControl from '../components/SegmentedControl';
import CategoryIcon from '../components/CategoryIcon';
import HelpSheet from '../components/HelpSheet';
import { EmptyState, StatusBadge } from '../components/UiPrimitives';
import { useRecurring } from '../contexts/RecurringContext';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransfers } from '../contexts/TransfersContext';
import { baseAmountOf, formatMoney as formatMoneyCurrency, formatMoneyDisplay } from '../lib/currency';
import {
  formatFrequency,
  monthlyRuleTotals,
  upcomingOccurrence,
} from '../lib/recurring';
import { radii } from '../lib/theme';
import { showDialog } from '../lib/dialog';
import KeyboardSafeView from '../components/KeyboardSafeView';

const TYPE_META = {
  expense:    { label: 'Expenses',    icon: 'credit-card',  colorKey: 'expense', prefix: '-' },
  income:     { label: 'Income',      icon: 'wallet',       colorKey: 'income', prefix: '+' },
  investment: { label: 'Investments', icon: 'bar-chart-2',  colorKey: 'investment', prefix: '→ ' },
  transfer:   { label: 'Transfers',   icon: 'repeat',       colorKey: 'transfer', prefix: '' },
};

// A transfer rule has no category; show it as "From → To".
function transferRouteLabel(rule, findAccount) {
  const from = findAccount(rule.accountId)?.label ?? 'Account removed';
  const to = findAccount(rule.targetAccountId)?.label ?? 'Account removed';
  return `${from} → ${to}`;
}

export default function RecurringTransactionsScreen({ navigation }) {
  const route = useRoute();
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    rules,
    addRule,
    updateRule,
    deleteRule,
    restoreRule,
    setRuleActive,
    getRuleGeneratedTransactions,
    deleteRuleGeneratedTransactions,
  } = useRecurring();
  const { linkRecurringRule } = useInsurancePolicies();
  const { findCategory, findAccount, baseCurrency, fxRates } = useSettings();
  const { showToast, showUndoableToast } = useToast();
  const { transfers, deleteTransfer, restoreTransfer } = useTransfers();

  // UI state
  //   creating   — the new-rule form is open at the top
  //   editingId  — the row-level form is open for this rule id
  //
  // We keep them mutually exclusive by resetting the other when one opens
  // so the user never sees two forms fighting for the same section.
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [recurringTemplate, setRecurringTemplate] = useState(null);
  const [linkPolicyId, setLinkPolicyId] = useState(null);

  useEffect(() => {
    if (!route.params?.create) return;
    setEditingId(null);
    setRecurringTemplate(route.params.template ?? null);
    setLinkPolicyId(route.params.linkPolicyId ?? null);
    setCreating(true);
    navigation.setParams({
      create: undefined,
      template: undefined,
      linkPolicyId: undefined,
    });
  }, [route.params?.create, route.params?.template, route.params?.linkPolicyId, navigation]);

  // Header "+" — same affordance as Accounts / Categories / Budgets.
  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        !creating ? (
          <TouchableOpacity
            onPress={() => {
              setEditingId(null);
              setCreating(true);
            }}
            hitSlop={12}
            style={{ paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Add recurring rule"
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
  }, [navigation, creating, themeColors.text.primary]);

  // Group rules by type so we can render three tidy sections.
  const nextDate = (rule) => upcomingOccurrence(rule, new Date())?.getTime() ?? Infinity;
  const sections = [
    { key: 'active', title: 'Next up', items: rules.filter((rule) => rule.active).sort((a, b) => nextDate(a) - nextDate(b)) },
    { key: 'paused', title: 'Paused', items: rules.filter((rule) => !rule.active) },
  ];
  const monthly = monthlyRuleTotals(rules, (rule) => {
    const account = findAccount(rule.accountId);
    return baseAmountOf(
      { amount: rule.amount, currency: rule.currency ?? account?.currency ?? baseCurrency },
      fxRates,
      baseCurrency,
      'amount',
    );
  });

  const handleAdd = (values) => {
    const policyId = linkPolicyId;
    const rule = addRule(values);
    if (rule) {
      if (policyId) {
        linkRecurringRule(policyId, rule.id);
        setLinkPolicyId(null);
      }
      setCreating(false);
      setRecurringTemplate(null);
      const count = Number(rule.generatedCount) || 0;
      showToast(
        count > 0
          ? `Rule added · ${count} past transaction${count === 1 ? '' : 's'} created`
          : policyId
            ? 'Recurring rule linked to policy'
            : 'Recurring rule added',
        { variant: 'success', duration: 2400 },
      );
    }
  };

  const handleUpdate = (id) => (values) => {
    const ok = updateRule(id, values);
    if (ok) setEditingId(null);
  };

  // Undoable delete. Two flavours:
  //   * "Rule only"       — filter the rule out but leave its generated
  //                         transactions in place. The tx rows keep
  //                         `recurringRuleId: <deletedId>` so an undo
  //                         re-attaches them cleanly.
  //   * "Rule + N rows"   — destructive. Also deletes every transaction
  //                         this rule ever produced. Undo restores both
  //                         (same ids come back so no duplicates).
  //
  // BK-M5: previously the rule-only branch was the SILENT default, which
  // orphaned transactions with dead recurringRuleId pointers. Now the
  // user is asked whenever generated rows exist so the orphan state is
  // an explicit, informed choice.
  const handleDelete = (rule) => {
    if (editingId === rule.id) setEditingId(null);
    const isTransfer = rule.type === 'transfer';
    const cat = isTransfer ? null : findCategory(rule.type, rule.categoryId);
    const label = isTransfer
      ? (rule.note?.trim() || transferRouteLabel(rule, findAccount))
      : (cat?.label ?? 'Rule');

    // Transfer rules book transfers, not transactions (RecurringTransferSync).
    const generatedTransfers = isTransfer
      ? transfers.filter((t) => t.recurringRuleId === rule.id)
      : [];
    const generated = isTransfer ? [] : getRuleGeneratedTransactions(rule.id);
    const count = isTransfer ? generatedTransfers.length : generated.length;
    const noun = isTransfer ? 'transfer' : 'transaction';

    const doRuleOnly = () => {
      deleteRule(rule.id);
      showUndoableToast({
        message: `Deleted rule: ${label}`,
        onUndo: () => restoreRule(rule),
      });
    };

    if (count === 0) {
      doRuleOnly();
      return;
    }

    showDialog(
      'Delete recurring rule?',
      `"${label}" has already generated ${count} ${noun}${count === 1 ? '' : 's'}. What should happen to them?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: isTransfer ? 'Keep transfers' : 'Keep transactions',
          onPress: doRuleOnly,
        },
        {
          text: `Delete rule + ${count}`,
          style: 'destructive',
          onPress: () => {
            deleteRule(rule.id);
            if (isTransfer) {
              // Internal transfers only: deleting one just removes the row.
              let removed = 0;
              for (const t of generatedTransfers) {
                if (deleteTransfer(t.id)?.ok !== false) removed += 1;
              }
              showUndoableToast({
                message: `Deleted rule + ${removed} transfer${removed === 1 ? '' : 's'}: ${label}`,
                onUndo: () => {
                  restoreRule(rule);
                  for (const t of generatedTransfers) restoreTransfer(t);
                },
              });
              return;
            }
            const removed = deleteRuleGeneratedTransactions(generated);
            showUndoableToast({
              message: `Deleted rule + ${removed} transaction${removed === 1 ? '' : 's'}: ${label}`,
              onUndo: () => restoreRule(rule, generated),
            });
          },
        },
      ],
    );
  };

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.helpRow}>
          <View style={styles.upcomingSwitch}>
            <SegmentedControl
              options={UPCOMING_TABS}
              value="repeating"
              onChange={(key) => { if (key === 'oneoff') navigation.replace('PlannedPayments'); }}
            />
          </View>
          <HelpSheet
            title="Recurring rules"
            summary="Rules automatically create transactions on their schedule."
            items={['Use them for salary, rent, subscriptions, and SIPs.', 'Missed occurrences are back-filled the next time you open the app.']}
          />
        </View>

        {creating && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>New recurring rule</Text>
            <RecurringForm
              key={recurringTemplate ? 'from-template' : 'blank-recurring'}
              initialValues={recurringTemplate ?? undefined}
              submitLabel="Save rule"
              onSubmit={handleAdd}
              onCancel={() => {
                setCreating(false);
                setRecurringTemplate(null);
                setLinkPolicyId(null);
              }}
            />
          </View>
        )}

        {rules.length === 0 && !creating && (
          <EmptyState
            hero
            illustration="repeating"
            icon="calendar-repeat"
            title="No recurring rules yet"
            body="Rules for things that repeat, like salary, rent and SIPs. Added automatically."
            hint="Start with (+) to create your first rule."
            actionLabel="Add recurring rule"
            onAction={() => {
              setEditingId(null);
              setCreating(true);
            }}
          />
        )}

        {rules.length > 0 && !creating ? (
          <View style={styles.summaryCard}>
            <View style={styles.summaryRow}>
              <Text style={styles.summaryLabel}>Money in, monthly</Text>
              <Text style={[styles.summaryValue, { color: themeColors.accent.income }]}>{formatMoneyDisplay(monthly.moneyIn, baseCurrency)}</Text>
            </View>
            <View style={[styles.summaryRow, styles.summaryDivider]}>
              <Text style={styles.summaryLabel}>Money out, monthly</Text>
              <Text style={styles.summaryValue}>{formatMoneyDisplay(monthly.moneyOut, baseCurrency)}</Text>
            </View>
          </View>
        ) : null}

        {sections.map(({ key, title, items }) => {
          if (items.length === 0) return null;
          return (
            <View key={key} style={styles.section}>
              <View style={styles.sectionTitleRow}>
                <Text style={styles.upcomingTitle}>{title.toUpperCase()}</Text>
              </View>
              {items.map((rule) => (
                <View key={rule.id}>
                  {editingId === rule.id ? (
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Edit rule</Text>
                      <RecurringForm
                        initialValues={rule}
                        submitLabel="Save changes"
                        onSubmit={handleUpdate(rule.id)}
                        onCancel={() => setEditingId(null)}
                      />
                    </View>
                  ) : (
                    <RuleRow
                      rule={rule}
                      findCategory={findCategory}
                      findAccount={findAccount}
                      baseCurrency={baseCurrency}
                      onEdit={() => {
                        setCreating(false);
                        setEditingId(rule.id);
                      }}
                      onDelete={() => handleDelete(rule)}
                      onToggleActive={(v) => setRuleActive(rule.id, v)}
                    />
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </ScrollView>
    </KeyboardSafeView>
  );
}

// A single rule card in the list. Static — the actual form lives elsewhere.
function RuleRow({
  rule,
  findCategory,
  findAccount,
  baseCurrency,
  onEdit,
  onDelete,
  onToggleActive,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const meta = TYPE_META[rule.type] ?? TYPE_META.expense;
  const isTransfer = rule.type === 'transfer';
  const cat = isTransfer ? null : findCategory(rule.type, rule.categoryId);
  const route = isTransfer ? transferRouteLabel(rule, findAccount) : null;
  const sub = rule.subCategoryId
    ? cat?.subCategories?.find((s) => s.id === rule.subCategoryId) ?? null
    : null;
  const acc = findAccount(rule.accountId);

  const upcoming = upcomingOccurrence(rule, new Date());
  const upcomingLabel = upcoming
    ? upcoming.toLocaleDateString(undefined, {
        day: '2-digit', month: 'short', year: 'numeric',
      })
    : 'Ended';

  return (
    <TouchableOpacity
      style={[
        styles.row,
        !rule.active && styles.rowPaused,
      ]}
      activeOpacity={0.7}
      onPress={onEdit}
    >
      {isTransfer ? (
        <View style={[styles.transferTile, { backgroundColor: themeColors.accent.transfer + '22' }]}>
          <AppIcon name="repeat" size={18} color={themeColors.accent.transfer} strokeWidth={2.2} />
        </View>
      ) : (
        <CategoryIcon category={cat ?? { label: '?' }} size={40} />
      )}
      <View style={styles.rowBody}>
        <View style={styles.rowTopLine}>
          <Text style={styles.rowLabel} numberOfLines={1}>
            {rule.note?.trim() || (isTransfer ? 'Transfer' : cat?.label) || 'Unknown'}
          </Text>
          <Text style={[styles.rowAmount, { color: themeColors.accent[meta.colorKey] }]}>
            {meta.prefix}{formatMoneyCurrency(rule.amount, rule.currency ?? acc?.currency ?? baseCurrency)}
          </Text>
        </View>
        <Text style={styles.rowSub} numberOfLines={2}>
          {isTransfer ? route : (
            <>
              {cat?.label ?? 'Unknown'}
              {sub ? ` · ${sub.label}` : ''}
              {acc ? `  ·  ${acc.label}` : '  ·  Account removed'}
            </>
          )}
        </Text>
        <View style={styles.rowMetaRow}>
          <Text style={styles.rowMeta}>{formatFrequency(rule)}</Text>
          <Text style={styles.rowMetaDot}>·</Text>
          <Text style={[styles.rowMeta, !rule.active && { color: themeColors.text.muted }]}>
            {rule.active
              ? upcoming
                ? `Next: ${upcomingLabel}`
                : 'Ended'
              : 'Paused'}
          </Text>
          {rule.active && upcoming ? <StatusBadge status="upcoming" /> : null}
        </View>
      </View>

      <View style={styles.rowActions}>
        <Switch
          value={rule.active}
          onValueChange={onToggleActive}
          trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent[meta.colorKey] + '88' }}
          thumbColor={rule.active ? themeColors.accent[meta.colorKey] : themeColors.bg.surface}
          accessibilityLabel={rule.active ? 'Pause rule' : 'Activate rule'}
        />
        <TouchableOpacity
          onPress={onDelete}
          hitSlop={8}
          style={styles.deleteBtn}
          accessibilityRole="button"
          accessibilityLabel="Delete rule"
        >
          <AppIcon name="x" size={12} color={themeColors.state.errorText} strokeWidth={2.4} />
        </TouchableOpacity>
      </View>
    </TouchableOpacity>
  );
}


const UPCOMING_TABS = [
  { key: 'repeating', label: 'Repeating' },
  { key: 'oneoff', label: 'One-off' },
];

const makeStyles = (c) => ({
  transferTile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  summaryCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, marginBottom: 16 },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 14 },
  summaryDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  summaryLabel: { fontSize: 14, color: c.text.secondary },
  summaryValue: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  upcomingTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  upcomingSwitch: { flex: 1, marginRight: 8 },
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 60 },

  helpRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },

  // ---- Section header (per type) ----
  section: { marginBottom: 20 },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },

  // ---- Rule row ----
  row: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: c.border.subtle,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  rowPaused: { opacity: 0.55 },
  rowBody: { flex: 1 },
  rowTopLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  rowLabel: { fontSize: 14, fontWeight: '700', color: c.text.primary, flex: 1, marginRight: 8 },
  rowAmount: { fontSize: 14, fontWeight: '800' },
  rowSub: { fontSize: 12, color: c.text.secondary, marginTop: 2 },
  rowMetaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 4, gap: 4 },
  rowMeta: { fontSize: 11, color: c.text.secondary, fontWeight: '600' },
  rowMetaDot: { fontSize: 11, color: c.text.muted },
  rowActions: {
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    gap: 8,
  },
  deleteBtn: {
    width: 26, height: 26, borderRadius: 13,
    backgroundColor: c.state.errorSurface,
    alignItems: 'center', justifyContent: 'center',
  },

  // ---- Add-new / edit card ----
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },

});
