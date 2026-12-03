import { useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AmountCalculatorButton from './AmountCalculatorButton';
import AppIcon from './AppIcon';
import DateTimePicker from './DatePicker';
import QuickAddPickerItem from './QuickAddPickerItem';
import { currencyMeta } from '../lib/currency';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useSheetPadding } from '../hooks/useSheetPadding';

// ----------------------------------------------------------------------------
// FormFields — the field shells shared by the Transfer, Loan, Recurring,
// Planned and Insurance forms: a currency input, a date field, an account
// chooser (field or card-row form) and a collapsible "More options" block.
// ----------------------------------------------------------------------------

function formatFieldDate(d) {
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

// Amount input with the currency symbol and, by default, the calculator.
export function CurrencyField({
  value,
  onChangeText,
  placeholder = '0',
  accessibilityLabel = 'Amount',
  symbol,
  calculator = true,
  editable = true,
  inputRef,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { baseCurrency } = useSettings();

  const body = (
    <View style={[styles.currencyField, !editable && styles.fieldLocked]}>
      <Text style={styles.currencySymbol}>{symbol ?? currencyMeta(baseCurrency).symbol}</Text>
      <TextInput
        ref={inputRef}
        style={[styles.currencyInput, !editable && styles.currencyInputLocked]}
        value={value}
        onChangeText={onChangeText}
        editable={editable}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={themeColors.text.muted}
        accessibilityLabel={accessibilityLabel}
      />
    </View>
  );

  if (!calculator || !editable) return body;
  return (
    <AmountCalculatorButton value={value} onChangeText={onChangeText}>
      {body}
    </AmountCalculatorButton>
  );
}

// Tap-to-pick date field. `defaultDate` seeds the picker while there is no
// value yet; `onClear` adds an × that empties an optional date.
export function DateSelectField({
  value,
  onChange,
  placeholder = 'Pick a date',
  defaultDate,
  minimumDate,
  disabled = false,
  onClear,
  accessibilityLabel = 'Date',
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [showPicker, setShowPicker] = useState(false);
  const canClear = !!onClear && !!value && !disabled;

  return (
    <>
      <TouchableOpacity
        onPress={() => { if (!disabled) setShowPicker(true); }}
        activeOpacity={disabled ? 1 : 0.7}
        style={[styles.selectField, disabled && styles.fieldLocked]}
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}: ${value ? formatFieldDate(value) : placeholder}`}
      >
        <Text style={[styles.selectValue, !value && styles.selectPlaceholder]} numberOfLines={1}>
          {value ? formatFieldDate(value) : placeholder}
        </Text>
        {canClear ? (
          <TouchableOpacity
            onPress={() => {
              setShowPicker(false);
              onClear();
            }}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel={`Clear ${accessibilityLabel.toLowerCase()}`}
          >
            <AppIcon name="x" size={18} color={themeColors.text.muted} />
          </TouchableOpacity>
        ) : (
          <AppIcon name="calendar" size={20} color={themeColors.text.muted} />
        )}
      </TouchableOpacity>
      {showPicker && (
        <DateTimePicker
          value={value ?? defaultDate ?? new Date()}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          minimumDate={minimumDate}
          onChange={(event, selected) => {
            setShowPicker(Platform.OS === 'ios');
            if (event?.type === 'dismissed') return;
            if (selected) onChange(selected);
          }}
        />
      )}
    </>
  );
}

// Account chooser: a field, or a row inside a card (variant="row"). Either
// opens the same bottom sheet of grouped accounts, with quick-add at the end.
export function AccountSelectField({
  accounts,
  accountGroups = [],
  selectedId,
  onSelect,
  variant = 'field',
  rowLabel = 'Account',
  detail = null,
  divider = false,
  chevron = true,
  placeholder = 'Choose account',
}) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const themeColors = useThemeColors();
  const [open, setOpen] = useState(false);
  const selected = accounts.find((account) => account.id === selectedId) ?? null;
  const label = selected?.label ?? placeholder;

  const pick = (id) => {
    onSelect(id);
    setOpen(false);
  };

  const byGroup = {};
  for (const account of accounts) (byGroup[account.groupId] ??= []).push(account);
  const knownGroupIds = new Set(accountGroups.map((group) => group.id));
  const orphans = accounts.filter((account) => !knownGroupIds.has(account.groupId));
  const sections = accountGroups
    .map((group) => ({ id: group.id, title: group.label, items: byGroup[group.id] ?? [] }))
    .filter((section) => section.items.length > 0);
  if (orphans.length > 0) {
    sections.push({ id: '__ungrouped', title: sections.length > 0 ? 'Ungrouped' : null, items: orphans });
  }

  return (
    <>
      {variant === 'row' ? (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          activeOpacity={0.7}
          style={[styles.accountRow, divider && styles.accountRowDivider, !chevron && styles.accountRowInset]}
          accessibilityRole="button"
          accessibilityLabel={`${rowLabel}: ${label}`}
        >
          <Text style={styles.accountRowLabel}>{rowLabel}</Text>
          <View style={styles.accountRowCopy}>
            <Text style={[styles.accountRowName, !selected && styles.selectPlaceholder]} numberOfLines={1}>
              {label}
            </Text>
            {detail ? <Text style={styles.accountRowDetail} numberOfLines={1}>{detail}</Text> : null}
          </View>
          {chevron ? <AppIcon name="chevron-right" size={20} color={themeColors.text.muted} /> : null}
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          onPress={() => setOpen(true)}
          activeOpacity={0.7}
          style={styles.selectField}
          accessibilityRole="button"
          accessibilityLabel={`${rowLabel}: ${label}`}
        >
          <Text style={[styles.selectValue, !selected && styles.selectPlaceholder]} numberOfLines={1}>
            {label}
          </Text>
          <AppIcon name="chevron-down" size={20} color={themeColors.text.muted} />
        </TouchableOpacity>
      )}

      <Modal
        visible={open}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.sheet, sheetPad]} onPress={() => {}}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Choose account</Text>
              <TouchableOpacity onPress={() => setOpen(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <AppIcon name="x" size={20} color={themeColors.text.muted} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.sheetBody} keyboardShouldPersistTaps="handled">
              {accounts.length === 0 ? (
                <Text style={styles.sheetEmpty}>No accounts yet. Add one below.</Text>
              ) : null}
              {sections.map((section) => (
                <View key={section.id}>
                  {section.title ? <Text style={styles.sheetGroup}>{section.title}</Text> : null}
                  <View style={styles.sheetCard}>
                    {section.items.map((account, index) => {
                      const isSelected = account.id === selectedId;
                      return (
                        <TouchableOpacity
                          key={account.id}
                          onPress={() => pick(account.id)}
                          activeOpacity={0.7}
                          style={[styles.sheetRow, index > 0 && styles.accountRowDivider]}
                          accessibilityRole="radio"
                          accessibilityState={{ selected: isSelected }}
                          accessibilityLabel={account.label}
                        >
                          <Text style={[styles.sheetRowName, isSelected && styles.sheetRowNameSelected]} numberOfLines={1}>
                            {account.label}
                          </Text>
                          {isSelected ? <AppIcon name="check" size={18} color={themeColors.accent.primary} strokeWidth={2.4} /> : null}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              ))}
              <View style={styles.sheetAdd}>
                <QuickAddPickerItem
                  kind="account"
                  accent={themeColors.accent.primary}
                  onCreated={(item) => pick(item.id)}
                />
              </View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

// Collapsed block for real options the main form leaves out. `summary` keeps
// what is inside visible while it is closed.
export function MoreOptions({ title = 'More options', summary, open, onToggle, children }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <View style={styles.moreBlock}>
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={0.7}
        style={styles.moreRow}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
      >
        <View style={styles.moreCopy}>
          <Text style={styles.moreTitle}>{title}</Text>
          {summary ? <Text style={styles.moreSummary} numberOfLines={1}>{summary}</Text> : null}
        </View>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={themeColors.text.muted} />
      </TouchableOpacity>
      {open ? <View style={styles.moreBody}>{children}</View> : null}
    </View>
  );
}

const makeStyles = (c) => ({
  currencyField: {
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
  currencySymbol: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  currencyInput: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: c.text.primary, paddingVertical: 0 },
  currencyInputLocked: { color: c.text.secondary },
  fieldLocked: { backgroundColor: c.bg.surfaceAlt },

  selectField: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  selectValue: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '600', color: c.text.primary },
  selectPlaceholder: { fontWeight: '500', color: c.text.muted },

  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  accountRowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  accountRowInset: { paddingRight: 64 },
  accountRowLabel: { width: 52, fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  accountRowCopy: { flex: 1, minWidth: 0 },
  accountRowName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  accountRowDetail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  sheetBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '80%',
    alignSelf: 'center',
    backgroundColor: c.bg.canvas,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 12,
  },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  sheetBody: { flexGrow: 0 },
  sheetEmpty: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  sheetGroup: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
    marginTop: 12,
    marginBottom: 8,
  },
  sheetCard: { borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  sheetRowName: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: c.text.primary },
  sheetRowNameSelected: { color: c.accent.primary },
  sheetAdd: { flexDirection: 'row', marginTop: 12 },

  moreBlock: {
    marginTop: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  moreRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  moreCopy: { flex: 1, minWidth: 0 },
  moreTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  moreSummary: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  moreBody: { paddingHorizontal: 14, paddingBottom: 14, borderTopWidth: 1, borderTopColor: c.border.subtle },
});
