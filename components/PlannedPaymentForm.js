// ----------------------------------------------------------------------------
// PlannedPaymentForm — add / edit one planned receivable or payment.
//
// Props:
//   initialValues   {type, amount, categoryId, subCategoryId, accountId, note,
//                    dueDate}   (dueDate is a "YYYY-MM-DD" key)
//   submitLabel     e.g. "Add" or "Save changes"
//   onSubmit(values) called with valid values; dueDate is a Date
//   onCancel()
// ----------------------------------------------------------------------------

import { useState } from 'react';
import {
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import CategoryPicker from './CategoryPicker';
import SegmentedControl from './SegmentedControl';
import { AccountSelectField, CurrencyField, DateSelectField } from './FormFields';
import { CATEGORY_SHEET_ENABLED } from '../constants';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import NatureChips from './NatureChips';
import { isNature, natureOfCategory } from '../lib/nature';
import { parseDayKey } from '../lib/plannedPayments';
import { formInput, radii } from '../lib/theme';

const TYPE_OPTIONS = [
  { key: 'expense', label: 'Expense' },
  { key: 'income', label: 'Income' },
  { key: 'investment', label: 'Investment' },
];

export default function PlannedPaymentForm({
  initialValues,
  submitLabel = 'Add',
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { categories, accounts, accountGroups } = useSettings();
  const { expenses, income, investments } = useTransactions();

  const [formError, setFormError] = useState(null);
  const [type, setType] = useState(initialValues?.type ?? 'expense');
  const [amount, setAmount] = useState(
    initialValues?.amount != null ? String(initialValues.amount) : '',
  );
  const [categoryId, setCategoryId] = useState(
    initialValues?.categoryId ?? (categories[initialValues?.type ?? 'expense']?.[0]?.id ?? null),
  );
  const [subCategoryId, setSubCategoryId] = useState(initialValues?.subCategoryId ?? null);
  const [accountId, setAccountId] = useState(initialValues?.accountId ?? accounts[0]?.id ?? null);
  const [nature, setNature] = useState(isNature(initialValues?.nature) ? initialValues.nature : null);
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [dueDate, setDueDate] = useState(
    (initialValues?.dueDate && parseDayKey(initialValues.dueDate)) || new Date(),
  );

  const typeCategories = categories[type] ?? [];
  const selectedCategory = typeCategories.find((c) => c.id === categoryId) ?? null;
  const subCategories = selectedCategory?.subCategories ?? [];

  const changeType = (next) => {
    setType(next);
    setCategoryId(categories[next]?.[0]?.id ?? null);
    setSubCategoryId(null);
  };

  const handleSubmit = () => {
    const parsed = parseFloat(amount);
    if (!parsed || parsed <= 0) return setFormError('Enter a positive amount.');
    if (!categoryId) return setFormError('Add a category in Settings first.');
    if (!accountId) return setFormError('Add an account in Settings first.');
    setFormError(null);
    onSubmit({
      type,
      amount: parsed,
      categoryId,
      subCategoryId,
      accountId,
      nature: type === 'expense' ? nature : null,
      note: note.trim(),
      dueDate,
    });
  };

  const chip = (selected) => [
    styles.chip,
    selected && { backgroundColor: themeColors.accent.primarySoft, borderColor: themeColors.accent.primary },
  ];
  const chipText = (selected) => [styles.chipText, selected && styles.chipTextSelected];
  return (
    <View style={styles.root}>
      {formError ? (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <AppIcon name="alert-triangle" size={16} color={styles.errorText.color} strokeWidth={2.2} />
          <Text style={styles.errorText}>{formError}</Text>
        </View>
      ) : null}

      <Text style={styles.label}>Type</Text>
      <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={changeType} />

      <Text style={styles.label}>Amount</Text>
      <CurrencyField
        value={amount}
        onChangeText={(v) => {
          setAmount(v);
          if (formError) setFormError(null);
        }}
      />

      <Text style={styles.label}>Due date</Text>
      <DateSelectField value={dueDate} onChange={setDueDate} accessibilityLabel="Due date" />

      {CATEGORY_SHEET_ENABLED ? (
        <CategoryPicker
          type={type}
          categories={typeCategories}
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          usage={type === 'expense' ? expenses : type === 'income' ? income : investments}
          accentColor={themeColors.accent.primary}
          showQuick={false}
          onSelectCategory={(id) => { setCategoryId(id); setSubCategoryId(null); }}
          onSelectSub={(id) => setSubCategoryId(id)}
          onSelectPair={(catId, subId) => { setCategoryId(catId); setSubCategoryId(subId); }}
        />
      ) : (
        <>
      <Text style={styles.label}>Category</Text>
      {typeCategories.length === 0 ? (
        <Text style={styles.empty}>No {type} categories — add one in Settings.</Text>
      ) : (
        <View style={styles.chipRow}>
          {typeCategories.map((c) => (
            <TouchableOpacity
              key={c.id}
              onPress={() => { setCategoryId(c.id); setSubCategoryId(null); }}
              activeOpacity={0.7}
              style={chip(c.id === categoryId)}
            >
              <Text style={chipText(c.id === categoryId)}>{c.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {subCategories.length > 0 ? (
        <>
          <Text style={styles.label}>Sub-category (optional)</Text>
          <View style={styles.chipRow}>
            {subCategories.map((s) => (
              <TouchableOpacity
                key={s.id}
                onPress={() => setSubCategoryId((prev) => (prev === s.id ? null : s.id))}
                activeOpacity={0.7}
                style={chip(s.id === subCategoryId)}
              >
                <Text style={chipText(s.id === subCategoryId)}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      ) : null}

        </>
      )}

      {type === 'expense' && (
        <NatureChips
          value={nature}
          autoNature={natureOfCategory(typeCategories, categoryId, subCategoryId)}
          onChange={setNature}
        />
      )}

      <Text style={styles.label}>Account</Text>
      <AccountSelectField
        accounts={accounts}
        accountGroups={accountGroups}
        selectedId={accountId}
        onSelect={setAccountId}
      />

      <Text style={styles.label}>Note (optional)</Text>
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Term insurance renewal"
        placeholderTextColor={themeColors.text.muted}
      />

      <Text style={styles.footnote}>This shows in your Cash flow forecast until it is settled.</Text>

      <View style={styles.buttonRow}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.buttonMain}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  root: { paddingBottom: 8 },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: c.state.errorSurface,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: c.state.errorSurfaceText },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },
  footnote: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 14, paddingHorizontal: 4 },
  chipRow: { paddingVertical: 4, gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  empty: { fontSize: 12.5, color: c.text.muted, paddingVertical: 8 },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  buttonMain: { flex: 1 },
});
