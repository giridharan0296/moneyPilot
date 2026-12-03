// ----------------------------------------------------------------------------
// SettingsCurrencyScreen — base currency + FX rate table.
//
// Layout: a base-currency card, the saved rates in one card, then an
// "Add a rate" card. Tapping a saved rate switches that card to editing it,
// which is also where a rate is deleted.
//
// Behaviour:
//   * Base changes never rewrite historical `*InBase` snapshots — only new
//     rows use the new base going forward.
//   * The base currency can't change while any transaction / transfer /
//     loan exists (see isBaseCurrencyLocked) — switching would relabel
//     saved totals instead of converting them.
//   * Rate updates don't retroactively re-value existing rows (each row's
//     rate is frozen at add time, like a bank statement).
// ----------------------------------------------------------------------------

import { useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import FormScreen from '../components/FormScreen';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useLoans } from '../contexts/LoansContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { CURRENCIES, currencyMeta, isBaseCurrencyLocked } from '../lib/currency';
import { showDialog } from '../lib/dialog';

export default function SettingsCurrencyScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { baseCurrency, fxRates, setBaseCurrency, setFxRate, deleteFxRate } = useSettings();

  // The base can't change under existing entries — see isBaseCurrencyLocked.
  const { expenses, income, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { loans } = useLoans();
  const baseIsLocked = isBaseCurrencyLocked({ expenses, income, investments, transfers, loans });

  const scrollRef = useRef(null);
  const rateInputRef = useRef(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [editingCode, setEditingCode] = useState(null); // a saved rate being changed
  const [pickedCode, setPickedCode] = useState(null); // the new rate's chip
  const [rateText, setRateText] = useState('');

  const baseMeta = currencyMeta(baseCurrency);
  const sortedRateRows = Object.entries(fxRates ?? {})
    .filter(([code]) => code !== baseCurrency)
    .sort(([a], [b]) => a.localeCompare(b));
  const availableToAdd = CURRENCIES
    .map((c) => c.code)
    .filter((code) => code !== baseCurrency && !(code in (fxRates ?? {})));
  const newCode = availableToAdd.includes(pickedCode) ? pickedCode : availableToAdd[0];
  const formCode = editingCode ?? newCode;

  const handleBaseAction = () => {
    if (baseIsLocked) {
      showDialog(
        'Base currency is locked',
        `Your entries are saved in ${baseCurrency}, and every total is added up in it. Switching now would relabel those amounts instead of converting them.\n\nTo change it: back up your data, reset in Settings → Advanced, then set the new base currency before adding entries.`,
      );
      return;
    }
    setPickerOpen((v) => !v);
  };

  const chooseBase = (code) => {
    if (code === baseCurrency) {
      setPickerOpen(false);
      return;
    }
    showDialog(
      'Change base currency?',
      `New totals and entries will use ${code}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: `Use ${code}`, onPress: () => { setBaseCurrency(code); setPickerOpen(false); } },
      ],
    );
  };

  const resetForm = () => {
    setEditingCode(null);
    setRateText('');
  };

  // The form sits below the list, so bring it into view with the keyboard.
  const startEditing = (code, rate) => {
    setEditingCode(code);
    setRateText(String(rate));
    scrollRef.current?.scrollToEnd({ animated: true });
    rateInputRef.current?.focus();
  };

  const commitRate = () => {
    if (!formCode) return;
    const res = setFxRate(formCode, rateText);
    if (res?.ok) {
      resetForm();
    } else {
      showDialog('Invalid rate', 'Enter a positive number. E.g. for USD → INR, use 88.4.');
    }
  };

  const confirmDeleteRate = (code) => {
    showDialog(
      `Delete ${code} rate?`,
      `Existing ${code} entries stay unchanged. New entries will need a rate.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteFxRate?.(code);
            resetForm();
          },
        },
      ],
    );
  };

  return (
    <FormScreen ref={scrollRef} style={styles.screen} contentContainerStyle={styles.container}>
      <View style={[styles.card, styles.baseCard]}>
        <Text style={styles.sectionLabel}>BASE CURRENCY</Text>
        <Text style={styles.baseValue}>{baseCurrency} {baseMeta.symbol}</Text>
        <Text style={styles.small}>All totals, reports and net worth use this currency.</Text>
        <TouchableOpacity
          onPress={handleBaseAction}
          hitSlop={8}
          style={styles.linkRow}
          accessibilityRole="button"
        >
          {baseIsLocked ? <AppIcon name="lock" size={14} color={colors.accent.primary} /> : null}
          <Text style={styles.link}>
            {baseIsLocked ? 'Base currency is locked' : (pickerOpen ? 'Hide currencies' : 'Change base currency')}
          </Text>
        </TouchableOpacity>

        {pickerOpen ? (
          <View style={styles.chips}>
            {CURRENCIES.map((c) => {
              const selected = baseCurrency === c.code;
              return (
                <TouchableOpacity
                  key={c.code}
                  onPress={() => chooseBase(c.code)}
                  style={[styles.chip, selected && styles.chipSelected]}
                  activeOpacity={0.7}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{c.code} {c.symbol}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : null}
      </View>

      <View>
        <Text style={[styles.sectionLabel, styles.ratesLabel]}>FX RATES</Text>
        {sortedRateRows.length === 0 ? (
          <View style={[styles.card, styles.emptyCard]}>
            <Text style={styles.name}>No foreign rates yet</Text>
            <Text style={styles.small}>Add only the currencies you actually use.</Text>
          </View>
        ) : (
          <View style={styles.card}>
            {sortedRateRows.map(([code, row], i) => (
              <TouchableOpacity
                key={code}
                onPress={() => startEditing(code, row.rate)}
                activeOpacity={0.7}
                style={[styles.row, i > 0 && styles.rowDivider]}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${code} rate`}
              >
                <View style={styles.rowMain}>
                  <Text style={styles.name}>1 {code}</Text>
                  {row.updatedAt ? <Text style={styles.small}>Updated {formatDay(row.updatedAt)}</Text> : null}
                </View>
                <Text style={styles.amount}>
                  {baseMeta.symbol}{Number(row.rate).toLocaleString('en-IN', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 4,
                  })}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
        <Text style={[styles.small, styles.ratesHint]}>
          Rates prefill new foreign entries. Changing one never re-values saved rows.
          {sortedRateRows.length > 0 ? ' Tap a rate to change or delete it.' : ''}
        </Text>
      </View>

      {formCode ? (
        <View style={[styles.card, styles.formCard]}>
          <Text style={styles.sectionLabel}>{editingCode ? `EDIT ${editingCode} RATE` : 'ADD A RATE'}</Text>
          {!editingCode ? (
            <View style={styles.chips}>
              {availableToAdd.map((code) => {
                const selected = code === newCode;
                return (
                  <TouchableOpacity
                    key={code}
                    onPress={() => setPickedCode(code)}
                    style={[styles.chip, selected && styles.chipSelected]}
                    activeOpacity={0.7}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{code}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          <View style={styles.rateRow}>
            <Text style={styles.name}>1 {formCode} =</Text>
            <View style={styles.inputBox}>
              <Text style={styles.inputPrefix}>{baseMeta.symbol}</Text>
              <TextInput
                ref={rateInputRef}
                autoFocus={!!editingCode}
                style={styles.input}
                keyboardType="decimal-pad"
                value={rateText}
                onChangeText={setRateText}
                placeholder="e.g. 116.50"
                placeholderTextColor={colors.text.muted}
                accessibilityLabel={`Rate for 1 ${formCode}`}
              />
            </View>
          </View>
          {editingCode ? (
            <>
              <View style={styles.actions}>
                <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={resetForm} />
                <View style={styles.rowMain}>
                  <AppButton label="Save rate" onPress={commitRate} />
                </View>
              </View>
              <TouchableOpacity
                onPress={() => confirmDeleteRate(editingCode)}
                hitSlop={8}
                style={styles.deleteLink}
                accessibilityRole="button"
              >
                <Text style={styles.deleteLinkText}>Delete rate</Text>
              </TouchableOpacity>
            </>
          ) : (
            <AppButton label="Add rate" onPress={commitRate} />
          )}
        </View>
      ) : null}
    </FormScreen>
  );
}

function formatDay(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingTop: 4, paddingBottom: 48, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },

  card: { backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  baseCard: { padding: 16, gap: 6 },
  emptyCard: { padding: 16, gap: 2 },
  formCard: { padding: 16, gap: 12 },

  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  baseValue: { fontSize: 34, lineHeight: 38, fontWeight: '800', letterSpacing: -1, color: c.text.primary },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  ratesLabel: { marginBottom: 8 },
  ratesHint: { marginTop: 8, paddingHorizontal: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowMain: { flex: 1, minWidth: 0 },
  amount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], color: c.text.primary },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },

  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  inputPrefix: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  input: { flex: 1, padding: 0, fontSize: 16, fontWeight: '600', color: c.text.primary },

  actions: { flexDirection: 'row', gap: 10 },
  deleteLink: { alignSelf: 'center' },
  deleteLinkText: { fontSize: 13, fontWeight: '700', color: c.accent.expense },
});
