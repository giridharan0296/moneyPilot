// ----------------------------------------------------------------------------
// RecurringForm — add / edit a single recurring rule.
//
// Deliberately DOES NOT reuse TransactionForm: that form is coupled to
// voice-note recording, transcription, and Whisper — none of which apply
// to a scheduling rule. Instead we lean on the same styling and the same
// chip / grouped-account patterns to keep it visually consistent. It does
// share TransactionForm's note/tag suggestion logic via
// useNoteTagSuggestions, so a rule's Note and Tags fields suggest from the
// same category/sub-category-scoped transaction history.
//
// Props:
//   initialValues                {type, amount, categoryId, subCategoryId,
//                                 accountId, note, tags, frequency, startDate,
//                                 endDate, active}
//   submitLabel                  e.g. "Add rule" or "Save changes"
//   onSubmit(values)             called with valid values on Save
//   onCancel()                   optional cancel button (edit flow)
// ----------------------------------------------------------------------------

import { useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AppButton from './AppButton';
import AppIcon from './AppIcon';
import SegmentedControl from './SegmentedControl';
import { AccountSelectField, CurrencyField, DateSelectField } from './FormFields';
import QuickAddPickerItem from './QuickAddPickerItem';
import CategoryPicker from './CategoryPicker';
import NatureChips from './NatureChips';
import { isNature, natureOfCategory } from '../lib/nature';
import TagInput from './TagInput';
import { CATEGORY_SHEET_ENABLED } from '../constants';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formInput, radii } from '../lib/theme';
import useNoteTagSuggestions from '../hooks/useNoteTagSuggestions';
import {
  FREQUENCIES,
  MONTHLY_MODES,
  NTH_WEEK_CHOICES,
  WEEKDAYS,
  ruleStartDate,
  toLocalDayKey,
} from '../lib/recurring';
import { formatSubCategoryLabel } from '../lib/categoryDisplay';

const TYPE_OPTIONS = [
  { key: 'expense', label: 'Expense' },
  { key: 'income', label: 'Income' },
  { key: 'investment', label: 'Investment' },
  { key: 'transfer', label: 'Transfer' },
];

export default function RecurringForm({
  initialValues,
  submitLabel = 'Save rule',
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { categories, accounts, accountGroups } = useSettings();
  const { allTags, expenses, income, investments } = useTransactions();

  const [formError, setFormError] = useState(null);
  const [type, setType] = useState(initialValues?.type ?? 'expense');
  const [amount, setAmount] = useState(
    initialValues?.amount != null ? String(initialValues.amount) : '',
  );
  const [categoryId, setCategoryId] = useState(
    initialValues?.categoryId ?? (categories[type]?.[0]?.id ?? null),
  );
  const [subCategoryId, setSubCategoryId] = useState(
    initialValues?.subCategoryId ?? null,
  );
  const [accountId, setAccountId] = useState(
    initialValues?.accountId ?? accounts[0]?.id ?? null,
  );
  // Transfer rules only: where the money goes (accountId is where it leaves).
  const [targetAccountId, setTargetAccountId] = useState(
    initialValues?.targetAccountId
      ?? accounts.find((a) => a.id !== (initialValues?.accountId ?? accounts[0]?.id))?.id
      ?? null,
  );
  const [nature, setNature] = useState(isNature(initialValues?.nature) ? initialValues.nature : null);
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [tags, setTags] = useState(
    Array.isArray(initialValues?.tags) ? initialValues.tags : [],
  );
  const tagInputRef = useRef(null);
  const [frequency, setFrequency] = useState(initialValues?.frequency ?? 'monthly');
  // Monthly-only sub-mode. Older rules omit these; we default to 'date' /
  // sensible weekday values so switching frequency on the fly Just Works.
  const [monthlyMode, setMonthlyMode] = useState(
    initialValues?.monthlyMode ?? 'date',
  );
  const [nthWeek, setNthWeek] = useState(
    initialValues?.nthWeek ?? 1,   // "1st"
  );
  const [weekday, setWeekday] = useState(
    initialValues?.weekday ?? 5,   // Friday — the most common payroll weekday
  );
  // Seed from the rule's stored calendar day, not its ISO instant: on a device
  // in another time zone the instant is a different day, and saving would
  // silently move the rule.
  const [startDate, setStartDate] = useState(
    initialValues?.startDate || initialValues?.startDateLocal
      ? (ruleStartDate(initialValues) ?? new Date())
      : new Date(),
  );
  const [endDate, setEndDate] = useState(
    initialValues?.endDate ? new Date(initialValues.endDate) : null,
  );
  const [active, setActive] = useState(initialValues?.active !== false);
  const [backfillPast, setBackfillPast] = useState(false);

  // When type changes, current category/subCategory may no longer belong to
  // the new list — reset them to the first option so the form stays valid.
  const changeType = (nextType) => {
    setType(nextType);
    const firstCat = categories[nextType]?.[0];
    setCategoryId(firstCat?.id ?? null);
    setSubCategoryId(null);
  };

  const changeCategory = (nextId) => {
    setCategoryId(nextId);
    setSubCategoryId(null); // parent switch always clears the sub-selection
  };

  const typeCategories = categories[type] ?? [];
  const selectedCategory = typeCategories.find((c) => c.id === categoryId) ?? null;
  const subCategories = selectedCategory?.subCategories ?? [];
  const accent = themeColors.accent.primary;

  // Same category/sub-category-scoped suggestion logic TransactionForm uses,
  // so a rule's Note and Tags fields suggest from real transaction history
  // instead of starting blank. Re-dated to the rule's start date, since a
  // rule has no per-occurrence date of its own.
  const typeTransactions = useMemo(() => {
    if (type === 'transfer') return [];
    if (type === 'income') return income;
    if (type === 'investment') return investments;
    return expenses;
  }, [expenses, income, investments, type]);

  const { noteSuggestions, tagSuggestions } = useNoteTagSuggestions({
    transactions: typeTransactions,
    categoryId,
    subCategoryId,
    note,
    date: startDate,
    allTags,
  });

  const handleSubmit = () => {
    setFormError(null);
    const parsed = parseFloat(amount);
    if (!parsed || parsed <= 0) {
      setFormError('Enter a positive amount.');
      return;
    }
    const isTransfer = type === 'transfer';
    if (!isTransfer && !categoryId) {
      setFormError('Add a category in Settings first.');
      return;
    }
    if (!accountId) {
      setFormError('Add an account in Settings first.');
      return;
    }
    if (isTransfer) {
      if (!targetAccountId || targetAccountId === accountId) {
        setFormError('Pick a different account to move the money to.');
        return;
      }
      const from = accounts.find((a) => a.id === accountId);
      const to = accounts.find((a) => a.id === targetAccountId);
      if (String(from?.currency ?? '').toUpperCase() !== String(to?.currency ?? '').toUpperCase()) {
        setFormError('Both accounts must use the same currency.');
        return;
      }
    }
    // Compare calendar days: the picker's end date has no time of day, the
    // start date may (new Date()), so a same-day end was rejected as "before".
    if (endDate && toLocalDayKey(endDate) < toLocalDayKey(startDate)) {
      setFormError('End date must not be before the start date.');
      return;
    }
    onSubmit({
      type,
      amount: parsed,
      categoryId: isTransfer ? null : categoryId,
      subCategoryId: isTransfer ? null : subCategoryId,
      nature: type === 'expense' ? nature : null,
      accountId,
      ...(isTransfer ? { targetAccountId } : {}),
      note: note.trim(),
      // Read from the ref so a tag still sitting in the text field (not yet
      // committed via Enter/comma/blur) is included — mirrors TransactionForm.
      tags: tagInputRef.current?.getValue() ?? tags,
      frequency,
      // Only monthly frequency uses these — but we send them regardless so
      // the stored rule is self-describing. Non-monthly rules simply ignore
      // them in lib/recurring.js.
      monthlyMode: frequency === 'monthly' ? monthlyMode : 'date',
      nthWeek: frequency === 'monthly' && monthlyMode === 'nthWeekday'
        ? nthWeek
        : null,
      weekday: frequency === 'monthly' && monthlyMode === 'nthWeekday'
        ? weekday
        : null,
      startDate,
      endDate,
      active,
      backfillPast: !initialValues && backfillPast,
    });
  };

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const startsInPast = startDate < todayStart;

  // The end picker opens one year after the start until an end date is set.
  const defaultEndDate = new Date(startDate);
  defaultEndDate.setFullYear(defaultEndDate.getFullYear() + 1);
  return (
    <View style={styles.root}>
      {formError ? (
        <View style={styles.formErrorBanner} accessibilityRole="alert">
          <AppIcon name="alert-triangle" size={16} color={styles.formErrorText.color} strokeWidth={2.2} />
          <Text style={styles.formErrorText}>{formError}</Text>
        </View>
      ) : null}

      <Text style={styles.label}>Type</Text>
      <SegmentedControl options={TYPE_OPTIONS} value={type} onChange={changeType} />

      <Text style={styles.label}>Amount</Text>
      <CurrencyField
        value={amount}
        onChangeText={(value) => {
          setAmount(value);
          if (formError) setFormError(null);
        }}
      />
      {type === 'transfer' ? null : CATEGORY_SHEET_ENABLED ? (
        <CategoryPicker
          type={type}
          categories={typeCategories}
          categoryId={categoryId}
          subCategoryId={subCategoryId}
          usage={type === 'expense' ? expenses : type === 'income' ? income : investments}
          accentColor={accent}
          showQuick={false}
          onSelectCategory={changeCategory}
          onSelectSub={(id) => setSubCategoryId(id)}
          onSelectPair={(catId, subId) => {
            setCategoryId(catId);
            setSubCategoryId(subId);
          }}
        />
      ) : (
      <>
      <Text style={styles.label}>Category</Text>
      {typeCategories.length === 0 ? (
        <Text style={styles.chipEmpty}>
          No {type} categories — add one in Settings.
        </Text>
      ) : (
        <View style={styles.chipRow}>
          {typeCategories.map((c) => {
            const selected = c.id === categoryId;
            return (
              <TouchableOpacity
                key={c.id}
                onPress={() => changeCategory(c.id)}
                activeOpacity={0.7}
                style={[styles.chip, selected && styles.chipSelected]}
              >
                <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                  {c.label}
                </Text>
              </TouchableOpacity>
            );
          })}
          <QuickAddPickerItem kind="category" type={type} accent={accent} onCreated={(item) => changeCategory(item.id)} />
        </View>
      )}
      {categories.length === 0 ? <QuickAddPickerItem
        kind="category"
        type={type}
        accent={accent}
        onCreated={(item) => changeCategory(item.id)}
      /> : null}

      {selectedCategory && (
        <>
          <Text style={styles.label}>Sub-category (optional)</Text>
          {subCategories.length > 0 ? (
            <View style={styles.chipRow}>
              <TouchableOpacity
                onPress={() => setSubCategoryId(null)}
                activeOpacity={0.7}
                style={[styles.chip, !subCategoryId && styles.chipSelected]}
              >
                <Text style={[styles.chipText, !subCategoryId && styles.chipTextSelected]}>
                  None
                </Text>
              </TouchableOpacity>
              {subCategories.map((s) => {
                const selected = s.id === subCategoryId;
                return (
                  <TouchableOpacity
                    key={s.id}
                    onPress={() =>
                      setSubCategoryId((prev) => (prev === s.id ? null : s.id))
                    }
                    activeOpacity={0.7}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {formatSubCategoryLabel(s.label)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <QuickAddPickerItem kind="subcategory" type={type} parentId={categoryId} accent={accent} onCreated={(item) => setSubCategoryId(item.id)} />
            </View>
          ) : null}
          {subCategories.length === 0 ? <QuickAddPickerItem
            kind="subcategory"
            type={type}
            parentId={categoryId}
            accent={accent}
            onCreated={(item) => setSubCategoryId(item.id)}
          /> : null}
        </>
      )}

      </>
      )}

      {type === 'expense' && (
        <NatureChips
          value={nature}
          autoNature={natureOfCategory(typeCategories, categoryId, subCategoryId)}
          onChange={setNature}
        />
      )}

      <Text style={styles.label}>{type === 'transfer' ? 'From account' : 'Account'}</Text>
      <AccountSelectField
        accounts={accounts}
        accountGroups={accountGroups}
        selectedId={accountId}
        onSelect={setAccountId}
      />

      {type === 'transfer' ? (
        <>
          <Text style={styles.label}>To account</Text>
          <AccountSelectField
            accounts={accounts.filter((a) => a.id !== accountId)}
            accountGroups={accountGroups}
            selectedId={targetAccountId}
            onSelect={setTargetAccountId}
          />
        </>
      ) : null}

      <Text style={styles.label}>Note (optional)</Text>
      <TextInput
        style={styles.input}
        value={note}
        onChangeText={setNote}
        placeholder={type === 'transfer' ? 'e.g. Move to savings' : 'e.g. Rent'}
        placeholderTextColor={themeColors.text.muted}
      />

      {noteSuggestions.length > 0 ? (
        <View style={styles.suggestionBlock}>
          <Text style={styles.suggestionLabel}>Previous notes</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.suggestionRow}>
            {noteSuggestions.map(({ label, transaction }) => (
              <TouchableOpacity
                key={label.toLocaleLowerCase()}
                onPress={() => {
                  setNote(label);
                  const priorCategory = typeCategories.find((c) => c.id === transaction.categoryId);
                  if (priorCategory) {
                    setCategoryId(priorCategory.id);
                    const validSub = priorCategory.subCategories?.some(
                      (item) => item.id === transaction.subCategoryId,
                    );
                    setSubCategoryId(validSub ? transaction.subCategoryId : null);
                  }
                }}
                style={styles.suggestionChip}
                activeOpacity={0.7}
              >
                <AppIcon name="repeat" size={12} color={accent} strokeWidth={2.1} />
                <Text style={[styles.suggestionChipText, { color: accent }]} numberOfLines={1}>
                  {label}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      <Text style={styles.label}>Tags (optional)</Text>
      <TagInput
        ref={tagInputRef}
        value={tags}
        onChange={setTags}
        suggestions={tagSuggestions}
        placeholder="e.g. subscription, essential"
      />

      <Text style={styles.label}>Frequency</Text>
      {/* Six choices don't fit one segmented row, so they wrap as chips. */}
      <View style={styles.chipRow}>
        {FREQUENCIES.map((f) => {
          const selected = f.id === frequency;
          return (
            <TouchableOpacity
              key={f.id}
              onPress={() => setFrequency(f.id)}
              activeOpacity={0.7}
              style={[styles.chip, selected && styles.chipSelected]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      {/*
        Monthly-only sub-selector. Lets the user pick between "specific date"
        (current behaviour), "last/first working day of month" (great for
        salary, SIPs, EMI auto-debits), and "Nth weekday" (e.g. 2nd Friday).
        Weekend-only: public holidays are not detected — the top of
        lib/recurring.js explains why.
      */}
      {frequency === 'monthly' && (
        <>
          <Text style={styles.label}>Monthly mode</Text>
          <View style={styles.chipRow}>
            {MONTHLY_MODES.map((m) => {
              const selected = m.id === monthlyMode;
              return (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setMonthlyMode(m.id)}
                  activeOpacity={0.7}
                  style={[styles.chip, selected && styles.chipSelected]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {m.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {(monthlyMode === 'lastWorkingDay' || monthlyMode === 'firstWorkingDay') && (
            <>
              <Text style={styles.hint}>
                {monthlyMode === 'lastWorkingDay'
                  ? 'Runs on the last Mon–Fri of each month, such as salary.'
                  : 'Runs on the first Mon–Fri of each month, such as rent or SIPs.'}
              </Text>
              {/* BK-L2: hoist the holiday caveat into its own line so it
                  can't get lost at the end of the descriptive hint. */}
              <View style={styles.hintWarnRow}>
                <AppIcon name="alert-triangle" size={13} color={themeColors.state.warningSurfaceText} strokeWidth={2} />
                <Text style={styles.hintWarn}>
                  Public holidays are not skipped.
                </Text>
              </View>
            </>
          )}
          {monthlyMode === 'nthWeekday' && (
            <>
              <Text style={styles.label}>Which week</Text>
              <View style={styles.chipRow}>
                {NTH_WEEK_CHOICES.map((n) => {
                  const selected = n.id === nthWeek;
                  return (
                    <TouchableOpacity
                      key={n.id}
                      onPress={() => setNthWeek(n.id)}
                      activeOpacity={0.7}
                      style={[styles.chip, selected && styles.chipSelected]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {n.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.label}>Which day</Text>
              <View style={styles.chipRow}>
                {WEEKDAYS.map((w) => {
                  const selected = w.id === weekday;
                  return (
                    <TouchableOpacity
                      key={w.id}
                      onPress={() => setWeekday(w.id)}
                      activeOpacity={0.7}
                      style={[styles.chip, selected && styles.chipSelected]}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                        {w.short}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.hint}>
                If a month has no 5th such weekday, the last one is used.
              </Text>
            </>
          )}
        </>
      )}

      <View style={styles.row2}>
        <View style={styles.col}>
          <Text style={styles.label}>Starts on</Text>
          <DateSelectField value={startDate} onChange={setStartDate} accessibilityLabel="Starts on" />
        </View>
        <View style={styles.col}>
          <Text style={styles.label}>Ends on</Text>
          <DateSelectField
            value={endDate}
            onChange={setEndDate}
            onClear={() => setEndDate(null)}
            placeholder="Never"
            defaultDate={defaultEndDate}
            minimumDate={startDate}
            accessibilityLabel="Ends on"
          />
        </View>
      </View>
      <Text style={styles.hint}>
        {frequency === 'monthly' && monthlyMode !== 'date'
          ? 'Starts this month. The first date follows the mode above.'
          : 'The first occurrence follows this date and the selected frequency.'}
      </Text>

      <View style={styles.settingsCard}>
        {!initialValues && startsInPast && (
          <View style={styles.settingRow}>
            <View style={styles.settingCopy}>
              <Text style={styles.settingLabel}>Create past transactions</Text>
              <Text style={styles.settingSub}>
                Add every due occurrence from the start date through today. Leave off to begin tracking from now.
              </Text>
            </View>
            <Switch
              value={backfillPast}
              onValueChange={setBackfillPast}
              trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent.primarySoft }}
              thumbColor={backfillPast ? accent : themeColors.bg.surface}
            />
          </View>
        )}
        <View style={[styles.settingRow, !initialValues && startsInPast && styles.settingDivider]}>
          <View style={styles.settingCopy}>
            <Text style={styles.settingLabel}>Active</Text>
            <Text style={styles.settingSub}>
              Paused rules stop generating transactions until you re-enable them.
            </Text>
          </View>
          <Switch
            value={active}
            onValueChange={setActive}
            trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent.primarySoft }}
            thumbColor={active ? accent : themeColors.bg.surface}
          />
        </View>
      </View>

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
  root: { paddingBottom: 16 },

  formErrorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: c.state.errorSurface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: c.accent.expense + '44',
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  formErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: c.state.errorSurfaceText,
  },

  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 6 },
  hintWarn: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 17,
    color: c.state.warningSurfaceText,
    fontWeight: '600',
  },
  hintWarnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 },

  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },
  row2: { flexDirection: 'row', gap: 10 },
  col: { flex: 1, minWidth: 0 },

  chipRow: { gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  suggestionBlock: { marginTop: 8, gap: 5 },
  suggestionLabel: { color: c.text.muted, fontSize: 11.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  suggestionRow: { gap: 7, paddingRight: 8 },
  suggestionChip: { maxWidth: 210, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 7, borderRadius: radii.pill, backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle },
  suggestionChipText: { maxWidth: 170, fontSize: 12.5, fontWeight: '700' },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  chipEmpty: {
    fontSize: 12.5,
    color: c.text.muted,
    paddingVertical: 8,
  },

  settingsCard: {
    marginTop: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  settingDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  settingCopy: { flex: 1, minWidth: 0 },
  settingLabel: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  settingSub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  buttonMain: { flex: 1 },
});
