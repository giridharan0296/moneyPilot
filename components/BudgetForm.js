import { useMemo, useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import { expensesInBase, spentLastMonth } from '../lib/budget';
import { formatMoneyDisplay, currencyMeta } from '../lib/currency';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import AmountCalculatorButton from './AmountCalculatorButton';
import AppButton from './AppButton';
import AppIcon from './AppIcon';
import CategoryPicker from './CategoryPicker';
import SegmentedControl from './SegmentedControl';

// ----------------------------------------------------------------------------
// BudgetForm — add / edit a budget rule.
//
// Props:
//   categories     expense categories (from SettingsContext)
//   initialValues  optional; when present, edit mode
//   submitLabel    e.g. 'Add budget' / 'Save changes'
//   onSubmit(values)
//   onCancel()     optional; renders a Cancel button when provided
//
// `active` is not here: pausing lives in the edit view on the Budgets list.
// ----------------------------------------------------------------------------

const SCOPES = [
  { key: 'overall', label: 'Overall' },
  { key: 'category', label: 'Category' },
];
const PERIODS = [
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'yearly', label: 'Yearly' },
];

export default function BudgetForm({
  categories,
  initialValues,
  submitLabel = 'Save',
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { baseCurrency, fxRates } = useSettings();
  const { expenses } = useTransactions();

  const startsOverall = initialValues != null && initialValues.categoryId == null;
  const [scope, setScope] = useState(startsOverall ? 'overall' : 'category');
  const [categoryId, setCategoryId] = useState(initialValues?.categoryId ?? categories[0]?.id ?? null);
  const [subCategoryId, setSubCategoryId] = useState(initialValues?.subCategoryId ?? null);
  const [amount, setAmount] = useState(initialValues?.amount != null ? String(initialValues.amount) : '');
  const [period, setPeriod] = useState(initialValues?.period ?? 'monthly');
  const [error, setError] = useState(null);

  const isOverall = scope === 'overall';
  const selectedCategory = categories.find((c) => c.id === categoryId) ?? null;

  const lastMonth = useMemo(
    () => spentLastMonth(
      { categoryId: isOverall ? null : categoryId, subCategoryId: isOverall ? null : subCategoryId },
      expensesInBase(expenses, fxRates, baseCurrency),
    ),
    [expenses, fxRates, baseCurrency, isOverall, categoryId, subCategoryId],
  );

  const handleSubmit = () => {
    const amt = Number(String(amount).replace(/,/g, ''));
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount.');
      return;
    }
    if (!isOverall && !categoryId) {
      setError('Choose a category.');
      return;
    }
    setError(null);
    onSubmit({
      categoryId: isOverall ? null : categoryId,
      subCategoryId: isOverall ? null : subCategoryId,
      amount: amt,
      period,
    });
  };

  return (
    <View>
      <Text style={styles.label}>Applies to</Text>
      <SegmentedControl options={SCOPES} value={scope} onChange={setScope} />

      {!isOverall ? (
        <CategoryPicker
          type="expense"
          categories={categories}
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          usage={expenses}
          accentColor={themeColors.accent.primary}
          justLabel={(name) => `All ${name}`}
          onSelectCategory={(id) => {
            if (id !== categoryId) setSubCategoryId(null);
            setCategoryId(id);
          }}
          onSelectSub={setSubCategoryId}
          onSelectPair={(catId, subId) => {
            setCategoryId(catId);
            setSubCategoryId(subId);
          }}
        />
      ) : null}

      <Text style={styles.label}>Amount</Text>
      <AmountCalculatorButton value={amount} onChangeText={setAmount}>
        <View style={styles.amountField}>
          <Text style={styles.amountSymbol}>{currencyMeta(baseCurrency).symbol}</Text>
          <TextInput
            style={styles.amountInput}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder="5000"
            placeholderTextColor={themeColors.text.muted}
            accessibilityLabel="Amount"
          />
        </View>
      </AmountCalculatorButton>

      <Text style={styles.label}>Period</Text>
      <SegmentedControl options={PERIODS} value={period} onChange={setPeriod} />

      <View style={styles.reference}>
        <View style={styles.referenceTile}>
          <AppIcon name="bar-chart-2" size={20} color={themeColors.accent.transfer} />
        </View>
        <View style={styles.referenceCopy}>
          <Text style={styles.referenceTitle}>You spent {formatMoneyDisplay(lastMonth, baseCurrency)} last month</Text>
          <Text style={styles.referenceDetail}>
            {isOverall ? 'Across all spending' : `On ${selectedCategory?.label ?? 'this category'}`}, for reference
          </Text>
        </View>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.submit}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  label: { fontSize: 12.5, fontWeight: '600', color: c.text.muted, marginTop: 14, marginBottom: 6 },
  amountField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingLeft: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  amountSymbol: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  amountInput: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: c.text.primary, paddingVertical: 0 },
  reference: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 16,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  referenceTile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.state.infoSurface,
  },
  referenceCopy: { flex: 1, minWidth: 0 },
  referenceTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  referenceDetail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  error: { color: c.state.errorText, fontSize: 12.5, fontWeight: '600', marginTop: 8 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 20 },
  submit: { flex: 1 },
});
