// ----------------------------------------------------------------------------
// SipFormScreen — add or change a SIP (a repeating investment rule).
//
// Uses the investment add form in 'sip' mode, so category, fund search,
// broker and account work exactly as when logging a purchase. Saving makes
// a rule, not an entry: the first instalment is added on the start date
// (today's posts straight away), and "Already running?" adds the past ones.
//
//   route.params.ruleId   edit this rule; none = a new SIP
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import KeyboardSafeView from '../components/KeyboardSafeView';
import TransactionForm from '../components/TransactionForm';
import { useConfirmSheet } from '../contexts/ConfirmSheetContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatMoneyDisplay } from '../lib/currency';
import { getRuleAnchorDate } from '../lib/recurring';

/** Form values (TransactionForm) → a repeating investment rule. */
export function sipRuleFromValues(values) {
  return {
    type: 'investment',
    amount: values.amount,
    categoryId: values.categoryId,
    subCategoryId: values.subCategoryId ?? null,
    accountId: values.accountId,
    note: values.note ?? '',
    tags: Array.isArray(values.tags) ? values.tags : [],
    frequency: values.recurringFrequency ?? 'monthly',
    startDate: values.date,
    endDate: values.recurringEndDate ?? null,
    currency: values.currency ?? null,
    fxRate: values.fxRate ?? null,
    amountInBase: values.amountInBase ?? null,
    brokerId: values.brokerId ?? null,
    instrumentSymbol: values.instrumentSymbol ?? null,
    instrumentName: values.instrumentName ?? null,
    instrumentType: values.instrumentType ?? null,
    investmentUnits: values.investmentUnits ?? null,
    backfillPast: values.backfillPast === true,
  };
}

export default function SipFormScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { rules, addRule, updateRule, deleteRule } = useRecurring();
  const { categories, accounts, accountGroups, baseCurrency } = useSettings();
  const { showToast } = useToast();
  const { confirm } = useConfirmSheet();
  const rule = rules.find((r) => r.id === route?.params?.ruleId && r.type === 'investment') ?? null;

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: rule ? 'Edit SIP' : 'Add SIP',
      headerRight: rule ? () => (
        <TouchableOpacity
          onPress={async () => {
            const ok = await confirm({
              title: 'Delete this SIP?',
              message: 'Instalments already added stay in your investments. No new ones are added.',
              confirmLabel: 'Delete',
              destructive: true,
            });
            if (!ok) return;
            deleteRule(rule.id);
            showToast('SIP deleted', { duration: 1800 });
            navigation.goBack();
          }}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Delete SIP"
        >
          <Text style={[styles.delete, { color: colors.accent.expense }]}>Delete</Text>
        </TouchableOpacity>
      ) : undefined,
    });
  }, [navigation, rule, confirm, deleteRule, showToast, styles, colors]);

  const initialValues = useMemo(() => {
    if (!rule) return undefined;
    return {
      amount: String(rule.amount),
      categoryId: rule.categoryId,
      subCategoryId: rule.subCategoryId ?? null,
      accountId: rule.accountId,
      date: getRuleAnchorDate(rule) ?? new Date(rule.startDate),
      note: rule.note ?? '',
      tags: rule.tags ?? [],
      currency: rule.currency ?? null,
      fxRate: rule.fxRate ?? null,
      brokerId: rule.brokerId ?? null,
      instrumentSymbol: rule.instrumentSymbol ?? null,
      instrumentName: rule.instrumentName ?? null,
      instrumentType: rule.instrumentType ?? null,
      investmentUnits: rule.investmentUnits ?? null,
      recurringFrequency: rule.frequency,
      recurringEndDate: rule.endDate ? new Date(rule.endDate) : null,
    };
    // Only when the rule being edited changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rule?.id]);

  const handleSubmit = (values) => {
    const data = sipRuleFromValues(values);
    if (rule) {
      const { type: _t, backfillPast: _b, ...patch } = data;
      updateRule(rule.id, patch);
      showToast('SIP updated', { variant: 'success', duration: 1800 });
      navigation.goBack();
      return;
    }
    const created = addRule(data);
    if (!created) {
      showToast('Could not save this SIP. Check the amount, category and account.', { variant: 'warning', duration: 3200 });
      return;
    }
    const money = formatMoneyDisplay(data.amount, data.currency ?? baseCurrency);
    showToast(
      created.generatedCount > 0
        ? `SIP saved · ${created.generatedCount} past instalment${created.generatedCount === 1 ? '' : 's'} added`
        : `SIP saved · ${money} ${data.frequency}`,
      { variant: 'success', duration: 2400 },
    );
    navigation.goBack();
  };

  return (
    <KeyboardSafeView style={styles.screen}>
      <View style={styles.screen}>
        <TransactionForm
          key={rule?.id ?? 'new'}
          mode="sip"
          type="investment"
          categories={categories.investment ?? []}
          accounts={accounts}
          accountGroups={accountGroups}
          accentColor={colors.accent.investment}
          initialValues={initialValues}
          submitLabel={rule ? 'Save SIP' : 'Add SIP'}
          notePlaceholder="e.g. Retirement SIP"
          onSubmit={handleSubmit}
          onCancel={() => navigation.goBack()}
        />
      </View>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  delete: { fontSize: 15, fontWeight: '700' },
});
