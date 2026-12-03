// ----------------------------------------------------------------------------
// InsurancePoliciesScreen — track policies, renewals, and premium logging.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import InsurancePolicyForm from '../components/InsurancePolicyForm';
import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import PressableScale from '../components/PressableScale';
import { EmptyState as VisualEmptyState, StatusBadge } from '../components/UiPrimitives';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import {
  annualPremiumTotal,
  expensePrefillFromPolicy,
  policyPremiumPayments,
  policyTypeMeta,
  premiumFrequencyLabel,
  premiumFrequencySuffix,
  premiumHistorySummary,
  premiumTransactionType,
  recurringTemplateFromPolicy,
  renewalStatus,
} from '../lib/insurancePolicies';
import { parseDay } from '../lib/dueReminders';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import { radii, spacing } from '../lib/theme';
import { openTransactionsTab } from '../lib/navigationTabReset';
import { requestOpenAdd } from '../lib/pendingOpenAdd';
import KeyboardSafeView from '../components/KeyboardSafeView';

export default function InsurancePoliciesScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    policies,
    addPolicy,
    updatePolicy,
    deletePolicy,
    restorePolicy,
    setPolicyActive,
  } = useInsurancePolicies();
  const { rules } = useRecurring();
  const { expenses, investments } = useTransactions();
  const premiumTransactions = useMemo(
    () => [...(expenses ?? []), ...(investments ?? [])],
    [expenses, investments],
  );
  const { categories, baseCurrency, findCategory } = useSettings();
  const { showToast, showUndoableToast } = useToast();

  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);

  const expenseCategories = categories.expense ?? [];
  const investmentCategories = categories.investment ?? [];

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () =>
        !creating && !editingId ? (
          <TouchableOpacity
            onPress={() => {
              setEditingId(null);
              setCreating(true);
            }}
            hitSlop={12}
            style={{ paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Add policy"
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
  }, [navigation, creating, editingId, themeColors.text.primary]);

  const [expandedId, setExpandedId] = useState(null);

  const visiblePolicies = useMemo(() => {
    const active = policies.filter((p) => p.active);
    const inactive = policies.filter((p) => !p.active);
    return [...active, ...inactive];
  }, [policies]);

  const handleDelete = (policy) => {
    const removed = deletePolicy(policy.id);
    if (removed) {
      const ruleLinked = removed.recurringRuleId && rules.some((r) => r.id === removed.recurringRuleId);
      showUndoableToast({
        message: ruleLinked
          ? `Deleted policy: ${removed.name}. Its repeating premium is paused.`
          : `Deleted policy: ${removed.name}`,
        onUndo: () => restorePolicy(removed),
      });
    }
  };

  const openLogPremium = (policy) => {
    const { type, prefill } = expensePrefillFromPolicy(policy);
    if (type === 'investment') {
      // ULIP premiums are investments, which live on the investment log — the
      // Transactions tab has no investment list to receive the add event.
      navigation.navigate('InvestmentsHome');
    } else {
      openTransactionsTab(navigation, { initialTab: type });
    }
    // Kept until the list has mounted, so the form opens even on a slow jump.
    requestOpenAdd({ type, prefill });
  };

  const openRecurringSetup = (policy) => {
    navigation.navigate('RecurringTransactions', {
      create: true,
      template: recurringTemplateFromPolicy(policy),
      linkPolicyId: policy.id,
    });
  };

  const shortDate = (value) => {
    const date = parseDay(value);
    return date ? date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : '—';
  };

  const renderPolicyRow = (policy) => {
    const meta = policyTypeMeta(policy.type);
    // A paused / lapsed policy has nothing to renew, so don't flag it overdue.
    const renewal = policy.active ? renewalStatus(policy.renewalDate) : null;
    const linkedRule = policy.recurringRuleId
      ? rules.find((r) => r.id === policy.recurringRuleId)
      : null;
    // ULIP premiums log as investments, so their category is an investment one.
    const cat = findCategory(premiumTransactionType(policy.type), policy.expenseCategoryId);
    const sub = cat?.subCategories?.find((s) => s.id === policy.expenseSubCategoryId);
    const expanded = expandedId === policy.id;
    const history = expanded ? premiumHistorySummary(policyPremiumPayments(policy, premiumTransactions)) : null;

    return (
      <TouchableOpacity
        key={policy.id}
        activeOpacity={0.8}
        onPress={() => setExpandedId((current) => (current === policy.id ? null : policy.id))}
        style={[styles.row, !policy.active && styles.rowInactive]}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <View style={styles.rowHeader}>
          <CategoryIcon category={{ icon: meta.icon, color: meta.color ?? themeColors.accent.income, label: meta.label }} size={40} />
          <View style={styles.rowTitleBlock}>
            <Text style={styles.rowTitle}>{policy.name}</Text>
            <Text style={styles.rowSub}>
              {meta.label}
              {policy.insurer ? ` · ${policy.insurer}` : ''}
            </Text>
          </View>
          {renewal ? (
            <StatusBadge
              label={renewal.label}
              tone={
                renewal.kind === 'overdue'
                  ? 'danger'
                  : renewal.kind === 'soon'
                    ? 'warning'
                    : 'neutral'
              }
            />
          ) : null}
        </View>

        <View style={styles.metricColumns}>
          <View style={styles.metricColumn}>
            <Text style={styles.metricLabel}>Cover</Text>
            <Text style={styles.metricStrong} numberOfLines={1} adjustsFontSizeToFit>
              {policy.coverAmount ? formatMoneyCurrency(policy.coverAmount, baseCurrency) : '—'}
            </Text>
          </View>
          <View style={styles.metricColumn}>
            <Text style={styles.metricLabel}>Premium</Text>
            <Text style={styles.metricStrong} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoneyCurrency(policy.premiumAmount, baseCurrency)}
              <Text style={styles.metricSuffix}>{premiumFrequencySuffix(policy.premiumFrequency)}</Text>
            </Text>
          </View>
          <View style={styles.metricColumn}>
            <Text style={styles.metricLabel}>Renews</Text>
            <Text style={styles.metricStrong} numberOfLines={1}>{shortDate(policy.renewalDate)}</Text>
          </View>
        </View>

        {expanded ? (
          <View style={styles.expanded}>
            <Text style={styles.metricMuted}>
              {premiumFrequencyLabel(policy.premiumFrequency)} · Logs as {premiumTransactionType(policy.type)}
              {cat ? ` · ${cat.label}` : ''}
              {sub ? ` → ${sub.label}` : ''}
              {linkedRule ? ` · Repeating: ${linkedRule.note || 'Linked rule'}${linkedRule.active === false ? ' (paused)' : ''}` : ''}
            </Text>
            <Text style={styles.historyText}>
              {history
                ? `Last paid ${new Date(history.lastPaidAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} · ${history.count} premium${history.count === 1 ? '' : 's'}, ${formatMoneyCurrency(history.total, baseCurrency)} in all`
                : 'No premiums logged yet. Log one and the renewal date moves on by itself.'}
            </Text>
            <View style={styles.rowActions}>
              <PressableScale onPress={() => openLogPremium(policy)} contentStyle={styles.actionBtn}>
                <AppIcon name="plus" size={16} color={themeColors.accent.primary} strokeWidth={2} />
                <Text style={styles.actionText}>Log premium</Text>
              </PressableScale>
              {!linkedRule ? (
                <PressableScale onPress={() => openRecurringSetup(policy)} contentStyle={styles.actionBtn}>
                  <AppIcon name="repeat" size={16} color={themeColors.accent.warning} strokeWidth={2} />
                  <Text style={styles.actionText}>Set repeating</Text>
                </PressableScale>
              ) : null}
              <PressableScale
                onPress={() => {
                  setCreating(false);
                  setEditingId(policy.id);
                }}
                contentStyle={styles.actionBtn}
              >
                <AppIcon name="edit-3" size={16} color={themeColors.text.secondary} strokeWidth={2} />
                <Text style={styles.actionText}>Edit</Text>
              </PressableScale>
              <PressableScale onPress={() => handleDelete(policy)} contentStyle={styles.actionBtn}>
                <AppIcon name="trash-2" size={16} color={themeColors.accent.expense} strokeWidth={2} />
                <Text style={[styles.actionText, { color: themeColors.accent.expense }]}>Delete</Text>
              </PressableScale>
            </View>
            <View style={styles.activeRow}>
              <Text style={styles.activeLabel}>Active</Text>
              <Switch value={policy.active} onValueChange={(v) => setPolicyActive(policy.id, v)} />
            </View>
          </View>
        ) : null}
      </TouchableOpacity>
    );
  };

  const editingPolicy = editingId ? policies.find((p) => p.id === editingId) : null;
  const activePolicies = policies.filter((policy) => policy.active);
  const nextRenewal = activePolicies
    .map((policy) => policy.renewalDate)
    .filter((date) => date && parseDay(date) >= new Date(new Date().setHours(0, 0, 0, 0)))
    .sort((a, b) => parseDay(a) - parseDay(b))[0];
  const overdueCount = activePolicies.filter((policy) => renewalStatus(policy.renewalDate)?.kind === 'overdue').length;

  return (
    <KeyboardSafeView>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        {!creating && !editingPolicy && activePolicies.length > 0 ? (
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>PREMIUMS A YEAR</Text>
            <Text style={styles.heroValue}>{formatMoneyCurrency(annualPremiumTotal(policies), baseCurrency)}</Text>
            <Text style={styles.heroSub}>
              {activePolicies.length} polic{activePolicies.length === 1 ? 'y' : 'ies'}.
              {nextRenewal ? ` Next renewal is ${shortDate(nextRenewal)}.` : ''}
            </Text>
            {overdueCount > 0 ? (
              <Text style={styles.heroOverdue}>
                {overdueCount} renewal{overdueCount === 1 ? ' is' : 's are'} overdue.
              </Text>
            ) : null}
          </View>
        ) : null}

        {creating ? (
          <InsurancePolicyForm
            expenseCategories={expenseCategories}
            investmentCategories={investmentCategories}
            submitLabel="Save policy"
            onCancel={() => setCreating(false)}
            onSubmit={(values) => {
              const result = addPolicy(values);
              if (!result.ok) {
                showToast('Could not save policy — check name and premium.');
                return;
              }
              setCreating(false);
              showToast('Policy added');
            }}
          />
        ) : null}

        {editingPolicy ? (
          <InsurancePolicyForm
            key={editingPolicy.id}
            expenseCategories={expenseCategories}
            investmentCategories={investmentCategories}
            initialValues={editingPolicy}
            submitLabel="Save changes"
            onCancel={() => setEditingId(null)}
            onSubmit={(values) => {
              updatePolicy(editingPolicy.id, values);
              setEditingId(null);
              showToast('Policy updated');
            }}
          />
        ) : null}

        {visiblePolicies.length === 0 && !creating ? (
          <VisualEmptyState
            hero
            illustration="insurance"
            icon="shield"
            title="No policies yet"
            body="Add a policy to track renewals and log premiums."
            actionLabel="Add policy"
            onAction={() => setCreating(true)}
          />
        ) : (
          visiblePolicies.map(renderPolicyRow)
        )}
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  hero: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, marginBottom: 12 },
  heroLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  heroValue: { fontSize: 30, fontWeight: '800', color: c.text.primary, marginTop: 4, fontVariant: ['tabular-nums'] },
  heroSub: { fontSize: 13, color: c.text.secondary, marginTop: 2 },
  heroOverdue: { fontSize: 13, fontWeight: '700', color: c.accent.expense, marginTop: 4 },
  metricSuffix: { fontSize: 12, fontWeight: '600', color: c.text.muted },
  historyText: { fontSize: 12.5, color: c.text.secondary },
  metricColumns: { flexDirection: 'row', gap: 8, marginTop: 12 },
  metricColumn: { flex: 1, minWidth: 0 },
  metricLabel: { fontSize: 12.5, color: c.text.secondary },
  metricStrong: { fontSize: 14, fontWeight: '700', marginTop: 2, color: c.text.primary, fontVariant: ['tabular-nums'] },
  expanded: { marginTop: 12, gap: 8 },
  screen: {
    flex: 1,
    backgroundColor: c.bg.canvas,
  },
  container: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  row: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: spacing.sm,
  },
  rowInactive: {
    opacity: 0.65,
  },
  rowHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  rowTitleBlock: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: c.text.primary,
  },
  rowSub: {
    fontSize: 13,
    color: c.text.secondary,
  },
  metricMuted: {
    fontSize: 12,
    color: c.text.muted,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 6,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: c.bg.surfaceAlt,
  },
  actionText: {
    fontSize: 13,
    color: c.text.secondary,
    fontWeight: '500',
  },
  activeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
  },
  activeLabel: {
    fontSize: 14,
    color: c.text.secondary,
  },
});
