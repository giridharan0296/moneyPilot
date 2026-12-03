import { useMemo, useState } from 'react';
import {
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from './AppButton';
import SegmentedControl from './SegmentedControl';
import TagInput from './TagInput';
import { CurrencyField, DateSelectField } from './FormFields';
import {
  POLICY_TYPES,
  PREMIUM_FREQUENCIES,
  coverLabel,
  defaultExpenseCategoriesForType,
  renewalDayKey,
  policyTypeMeta,
  premiumTransactionType,
} from '../lib/insurancePolicies';
import { formInput, radii } from '../lib/theme';
import { parseDay } from '../lib/dueReminders';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

export default function InsurancePolicyForm({
  expenseCategories = [],
  investmentCategories = [],
  initialValues = null,
  submitLabel = 'Save policy',
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();

  const [name, setName] = useState(initialValues?.name ?? '');
  const [type, setType] = useState(initialValues?.type ?? 'health');
  const [insurer, setInsurer] = useState(initialValues?.insurer ?? '');
  const [policyNumber, setPolicyNumber] = useState(initialValues?.policyNumber ?? '');
  const [premiumAmount, setPremiumAmount] = useState(
    initialValues?.premiumAmount != null ? String(initialValues.premiumAmount) : '',
  );
  const [premiumFrequency, setPremiumFrequency] = useState(
    initialValues?.premiumFrequency ?? 'yearly',
  );
  const [renewalDate, setRenewalDate] = useState(
    initialValues?.renewalDate ? parseDay(initialValues.renewalDate) : null,
  );
  const [coverAmount, setCoverAmount] = useState(
    initialValues?.coverAmount != null ? String(initialValues.coverAmount) : '',
  );
  const [expenseCategoryId, setExpenseCategoryId] = useState(
    initialValues?.expenseCategoryId
      ?? defaultExpenseCategoriesForType(type).expenseCategoryId,
  );
  const [expenseSubCategoryId, setExpenseSubCategoryId] = useState(
    initialValues?.expenseSubCategoryId
      ?? defaultExpenseCategoriesForType(type).expenseSubCategoryId,
  );
  const [tags, setTags] = useState(initialValues?.tags ?? []);
  const [notes, setNotes] = useState(initialValues?.notes ?? '');
  const [error, setError] = useState(null);

  const typeMeta = policyTypeMeta(type);
  const txType = premiumTransactionType(type);

  // ULIP premiums log as investments, so pick from investment categories.
  const pickerCategories = typeMeta.premiumAsInvestment ? investmentCategories : expenseCategories;
  const selectedCategory = useMemo(
    () => pickerCategories.find((c) => c.id === expenseCategoryId) ?? null,
    [pickerCategories, expenseCategoryId],
  );
  const subCategories = selectedCategory?.subCategories ?? [];

  // Where premiums are logged, shown for information only: the policy type
  // decides it.
  const subLabel = subCategories.find((sub) => sub.id === expenseSubCategoryId)?.label;
  const categoryLine = selectedCategory
    ? `${selectedCategory.label}${subLabel ? ` › ${subLabel}` : ''}`
    : 'the matching category';

  const changeType = (nextType) => {
    setType(nextType);
    const defaults = defaultExpenseCategoriesForType(nextType);
    setExpenseCategoryId(defaults.expenseCategoryId);
    setExpenseSubCategoryId(defaults.expenseSubCategoryId);
  };

  const handleSubmit = () => {
    const trimmed = name.trim();
    const premium = Number(premiumAmount);
    if (!trimmed) {
      setError('Enter a policy name.');
      return;
    }
    if (!Number.isFinite(premium) || premium <= 0) {
      setError('Enter a positive premium amount.');
      return;
    }
    const cover = coverAmount.trim() ? Number(coverAmount) : null;
    if (cover != null && (!Number.isFinite(cover) || cover <= 0)) {
      setError(`${coverLabel(type)} must be a positive number, or leave it blank.`);
      return;
    }
    setError(null);
    onSubmit({
      name: trimmed,
      type,
      insurer: insurer.trim(),
      policyNumber: policyNumber.trim(),
      premiumAmount: premium,
      premiumFrequency,
      renewalDate: renewalDate ? renewalDayKey(renewalDate) : null,
      coverAmount: cover,
      expenseCategoryId,
      expenseSubCategoryId: subCategories.length ? expenseSubCategoryId : null,
      tags,
      notes: notes.trim(),
    });
  };
  return (
    <View>
      <Text style={styles.label}>Policy name</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="e.g. Star Family Health"
        placeholderTextColor={themeColors.text.muted}
      />

      <Text style={styles.label}>Type</Text>
      <View style={styles.chipRow}>
        {POLICY_TYPES.map((t) => {
          const selected = type === t.id;
          return (
            <TouchableOpacity
              key={t.id}
              onPress={() => changeType(t.id)}
              activeOpacity={0.7}
              style={[styles.chip, selected && styles.chipSelected]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Text style={styles.hint}>
        Premiums are logged as {txType === 'investment' ? 'investments' : 'expenses'} under {categoryLine}.
      </Text>

      <View style={styles.row2}>
        <View style={styles.col}>
          <Text style={styles.label}>Insurer (optional)</Text>
          <TextInput
            style={[styles.input, styles.inputCompact]}
            value={insurer}
            onChangeText={setInsurer}
            placeholder="e.g. HDFC ERGO"
            placeholderTextColor={themeColors.text.muted}
          />
        </View>
        <View style={styles.col}>
          <Text style={styles.label}>Policy number (optional)</Text>
          <TextInput
            style={[styles.input, styles.inputCompact]}
            value={policyNumber}
            onChangeText={setPolicyNumber}
            placeholder="Policy no."
            placeholderTextColor={themeColors.text.muted}
            autoCapitalize="characters"
          />
        </View>
      </View>

      <Text style={styles.label}>Premium amount</Text>
      <CurrencyField
        value={premiumAmount}
        onChangeText={setPremiumAmount}
        accessibilityLabel="Premium amount"
      />

      <Text style={styles.label}>Premium frequency</Text>
      <SegmentedControl
        options={PREMIUM_FREQUENCIES.map((f) => ({ key: f.id, label: f.label }))}
        value={premiumFrequency}
        onChange={setPremiumFrequency}
      />

      <Text style={styles.label}>Next renewal date</Text>
      <DateSelectField
        value={renewalDate}
        onChange={setRenewalDate}
        placeholder="Pick renewal date"
        accessibilityLabel="Next renewal date"
      />

      <Text style={styles.label}>{coverLabel(type)} (optional)</Text>
      <CurrencyField
        value={coverAmount}
        onChangeText={setCoverAmount}
        placeholder="Cover amount"
        accessibilityLabel={coverLabel(type)}
      />

      <Text style={styles.label}>Tags (optional)</Text>
      <TagInput
        value={tags}
        onChange={setTags}
        placeholder="e.g. family-floater"
      />

      <Text style={styles.label}>Notes (optional)</Text>
      <TextInput
        style={[styles.input, styles.notesInput]}
        value={notes}
        onChangeText={setNotes}
        placeholder="Nominee, agent contact, riders…"
        placeholderTextColor={themeColors.text.muted}
        multiline
      />

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.actionMain}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  hint: {
    fontSize: 12.5,
    color: c.text.secondary,
    lineHeight: 17,
    marginTop: 8,
  },
  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },
  inputCompact: { fontSize: 14.5 },
  notesInput: {
    height: undefined,
    minHeight: 72,
    paddingVertical: 12,
    textAlignVertical: 'top',
  },
  row2: { flexDirection: 'row', gap: 10 },
  col: { flex: 1, minWidth: 0 },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipSelected: {
    backgroundColor: c.accent.primarySoft,
    borderColor: c.accent.primary,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
    color: c.text.secondary,
  },
  chipTextSelected: {
    color: c.accent.primary,
    fontWeight: '700',
  },
  error: {
    color: c.state.errorText,
    fontSize: 12.5,
    fontWeight: '600',
    marginTop: 8,
  },
  actions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 20,
  },
  actionMain: { flex: 1 },
});
