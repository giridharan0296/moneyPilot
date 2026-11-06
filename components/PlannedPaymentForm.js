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
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AmountCalculatorButton from './AmountCalculatorButton';
import AppIcon from './AppIcon';
import DateTimePicker from './DatePicker';
import CategoryPicker from './CategoryPicker';
import { CATEGORY_SHEET_ENABLED } from '../constants';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import NatureChips from './NatureChips';
import { isNature, natureOfCategory } from '../lib/nature';
import { PLANNED_TYPES, parseDayKey } from '../lib/plannedPayments';

const TYPE_STYLE = {
  income:     { icon: 'wallet',      color: '#059669' },
  expense:    { icon: 'credit-card', color: '#dc2626' },
  investment: { icon: 'bar-chart-2', color: '#6366f1' },
};

export default function PlannedPaymentForm({
  initialValues,
  submitLabel = 'Add',
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { categories, accounts } = useSettings();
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
  const [showPicker, setShowPicker] = useState(false);

  const accent = TYPE_STYLE[type]?.color ?? themeColors.accent.primary;
  const typeCategories = categories[type] ?? [];
  const selectedCategory = typeCategories.find((c) => c.id === categoryId) ?? null;
  const subCategories = selectedCategory?.subCategories ?? [];

  const changeType = (next) => {
    setType(next);
    setCategoryId(categories[next]?.[0]?.id ?? null);
    setSubCategoryId(null);
  };

  const handleDateChange = (event, selected) => {
    setShowPicker(Platform.OS === 'ios');
    if (event.type === 'dismissed') return;
    if (selected) setDueDate(selected);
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
    selected && { backgroundColor: accent, borderColor: accent },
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
      <View style={styles.chipRow}>
        {PLANNED_TYPES.map((t) => {
          const selected = t.id === type;
          const meta = TYPE_STYLE[t.id];
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => changeType(t.id)}
              activeOpacity={0.7}
              style={[
                styles.chip,
                styles.chipWithIcon,
                selected && { backgroundColor: meta.color, borderColor: meta.color },
              ]}
            >
              <AppIcon name={meta.icon} size={13} color={selected ? '#fff' : meta.color} strokeWidth={2.2} />
              <Text style={chipText(selected)}>{t.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.label}>Amount</Text>
      <AmountCalculatorButton value={amount} onChangeText={setAmount}>
        <TextInput
          style={styles.input}
          value={amount}
          onChangeText={(v) => {
            setAmount(v);
            if (formError) setFormError(null);
          }}
          keyboardType="decimal-pad"
          placeholder="0.00"
          placeholderTextColor={themeColors.text.muted}
        />
      </AmountCalculatorButton>

      <Text style={styles.label}>Due date</Text>
      <TouchableOpacity onPress={() => setShowPicker(true)} activeOpacity={0.7} style={styles.dateChip}>
        <AppIcon name="calendar" size={16} color={themeColors.text.primary} strokeWidth={2} />
        <Text style={styles.dateChipText}>
          {dueDate.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}
        </Text>
        <Text style={styles.dateChipHint}>Tap to change</Text>
      </TouchableOpacity>
      {showPicker && (
        <DateTimePicker
          value={dueDate}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onChange={handleDateChange}
        />
      )}

      {CATEGORY_SHEET_ENABLED ? (
        <CategoryPicker
          type={type}
          categories={typeCategories}
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          usage={type === 'expense' ? expenses : type === 'income' ? income : investments}
          accentColor={accent}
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
              <Text style={chipText(c.id === categoryId)}>{c.emoji} {c.label}</Text>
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
                <Text style={chipText(s.id === subCategoryId)}>{s.emoji} {s.label}</Text>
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
      {accounts.length === 0 ? (
        <Text style={styles.empty}>No accounts — add one in Settings.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRowScroll}>
          {accounts.map((a) => (
            <TouchableOpacity
              key={a.id}
              onPress={() => setAccountId(a.id)}
              activeOpacity={0.7}
              style={chip(a.id === accountId)}
            >
              <Text style={chipText(a.id === accountId)}>{a.emoji} {a.label}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <Text style={styles.label}>Note (optional)</Text>
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder="e.g. Car insurance premium"
        placeholderTextColor={themeColors.text.muted}
      />

      <View style={styles.buttonRow}>
        {onCancel && (
          <TouchableOpacity onPress={onCancel} style={[styles.submitBtn, styles.cancelBtn]} activeOpacity={0.7}>
            <Text style={styles.cancelBtnText}>Cancel</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          onPress={handleSubmit}
          style={[styles.submitBtn, { backgroundColor: accent }]}
          activeOpacity={0.8}
        >
          <Text style={styles.submitBtnText}>{submitLabel}</Text>
        </TouchableOpacity>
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
    backgroundColor: c.state.errorBg,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  errorText: { flex: 1, fontSize: 13, lineHeight: 18, fontWeight: '600', color: c.state.errorFg },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: c.text.secondary,
    marginTop: 14,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  input: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: c.text.primary,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipRow: { paddingVertical: 4, gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  chipRowScroll: { paddingVertical: 4, gap: 8, flexDirection: 'row' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: c.bg.surfaceAlt,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipWithIcon: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { color: c.text.onHero },
  empty: { fontSize: 12, color: c.text.muted, fontStyle: 'italic', paddingVertical: 8 },
  dateChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  dateChipText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  dateChipHint: { fontSize: 11, color: c.text.muted },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 18 },
  submitBtn: { flex: 1, borderRadius: 10, paddingVertical: 13, alignItems: 'center' },
  submitBtnText: { color: c.text.onHero, fontSize: 15, fontWeight: '700' },
  cancelBtn: { backgroundColor: c.bg.surfaceAlt },
  cancelBtnText: { color: c.text.secondary, fontSize: 15, fontWeight: '700' },
});
