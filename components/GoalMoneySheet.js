import { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import AmountCalculatorButton from './AmountCalculatorButton';
import KeyboardSafeView from './KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useSheetPadding } from '../hooks/useSheetPadding';
import { currencyMeta, formatMoneyDisplay } from '../lib/currency';
import { goalEntryError } from '../lib/goals';
import { parseDepositAmount } from '../lib/goalDeposits';

/**
 * Add money to a goal, or take it out. Nothing moves between accounts: the
 * money stays in the chosen account, set aside for the goal (or freed again).
 *
 *   sources   [{ account, free }]   accounts money can be set aside from
 *   holdings  [{ account, amount }] where this goal's money sits now
 *   onSubmit({ type, amount, accountId }) -> saved (true) or keeps the sheet open
 */
export default function GoalMoneySheet({
  goal,
  progress,
  initialType = 'add',
  sources = [],
  holdings = [],
  baseCurrency,
  onSubmit,
  onClose,
}) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const sheetPad = useSheetPadding(22);
  const canTake = holdings.length > 0;
  const [type, setType] = useState(initialType === 'take' && canTake ? 'take' : 'add');
  const [amountText, setAmountText] = useState('');
  const [accountId, setAccountId] = useState(null);
  const [error, setError] = useState(null);

  const money = (n) => formatMoneyDisplay(n, baseCurrency, { exact: true });
  const symbol = currencyMeta(baseCurrency).symbol;
  const options = type === 'add'
    ? sources.map((s) => ({ id: s.account.id, label: s.account.label, detail: `${money(Math.max(0, s.free))} free`, limit: s.free }))
    : holdings.map((h) => ({ id: h.account.id, label: h.account.label, detail: `${money(h.amount)} in this goal`, limit: h.amount }));
  const selected = options.find((o) => o.id === accountId) ?? options[0] ?? null;

  const remaining = Math.max(0, (progress?.target ?? 0) - (progress?.current ?? 0));
  const quick = useMemo(() => {
    if (type === 'take') {
      return selected ? [{ label: `All ${money(selected.limit)}`, value: selected.limit }] : [];
    }
    const out = [];
    const monthly = progress?.monthlyNeeded;
    if (monthly > 0 && monthly < remaining) out.push({ label: `${money(Math.ceil(monthly))} · this month's share`, value: Math.ceil(monthly) });
    if (remaining > 0) out.push({ label: `${money(remaining)} · rest of goal`, value: remaining });
    return out;
  }, [type, selected, progress, remaining]);

  const switchType = (next) => {
    setType(next);
    setAccountId(null);
    setAmountText('');
    setError(null);
  };

  const submit = () => {
    const amount = parseDepositAmount(amountText);
    const problem = goalEntryError({
      type, amount, accountId: selected?.id, goal, free: type === 'add' ? selected?.limit ?? 0 : 0,
    });
    if (problem) {
      setError(problem);
      return;
    }
    if (onSubmit({ type, amount, accountId: selected.id }) === false) setError('Could not save this.');
  };

  const after = (() => {
    const amount = parseDepositAmount(amountText);
    if (!selected || amount == null) return null;
    return type === 'add'
      ? `${selected.label} keeps its balance. ${money(amount)} more of it is set aside for ${goal.name}, leaving ${money(Math.max(0, selected.limit - amount))} free.`
      : `${money(amount)} is freed in ${selected.label}. Its balance doesn't change.`;
  })();

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.sheet, sheetPad]} onPress={() => {}}>
            <View style={styles.handle} />
            <View style={styles.head}>
              <View style={styles.flex}>
                <Text style={styles.title} numberOfLines={1}>{goal.name}</Text>
                <Text style={styles.small} numberOfLines={1}>
                  {money(progress?.current ?? 0)} of {money(progress?.target ?? 0)}
                  {remaining > 0 ? ` · ${money(remaining)} to go` : ' · reached'}
                </Text>
              </View>
              <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <AppIcon name="x" size={20} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <View style={styles.segment}>
              {[['add', 'Add money'], ['take', 'Take out']].map(([key, label]) => {
                const on = type === key;
                const disabled = key === 'take' && !canTake;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.segItem, on && styles.segItemOn, disabled && { opacity: 0.4 }]}
                    onPress={() => !disabled && switchType(key)}
                    disabled={disabled}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: on, disabled }}
                  >
                    <Text style={[styles.segText, on && styles.segTextOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
              <View style={styles.field}>
                <Text style={styles.label}>Amount</Text>
                <AmountCalculatorButton value={amountText} onChangeText={setAmountText}>
                  <TextInput
                    style={styles.input}
                    value={amountText}
                    onChangeText={(v) => { setAmountText(v); if (error) setError(null); }}
                    keyboardType="decimal-pad"
                    placeholder={`${symbol} 0`}
                    placeholderTextColor={colors.text.muted}
                    accessibilityLabel="Amount"
                  />
                </AmountCalculatorButton>
                {quick.length > 0 ? (
                  <View style={styles.chips}>
                    {quick.map((q) => (
                      <TouchableOpacity
                        key={q.label}
                        style={styles.chip}
                        onPress={() => { setAmountText(String(Math.round(q.value * 100) / 100)); setError(null); }}
                        accessibilityRole="button"
                      >
                        <Text style={styles.chipText}>{q.label}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>{type === 'add' ? 'From' : 'Free it in'}</Text>
                {options.length === 0 ? (
                  <Text style={styles.small}>
                    {type === 'add'
                      ? `Add an account in ${String(baseCurrency).toUpperCase()} first. Accounts linked whole to a goal can't be used here.`
                      : 'This goal has no money set aside.'}
                  </Text>
                ) : options.map((o) => {
                  const on = selected?.id === o.id;
                  return (
                    <TouchableOpacity
                      key={o.id}
                      style={[styles.account, on && styles.accountOn]}
                      onPress={() => { setAccountId(o.id); setError(null); }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <View style={styles.flex}>
                        <Text style={[styles.accountName, on && { color: colors.accent.primary }]} numberOfLines={1}>{o.label}</Text>
                        <Text style={styles.small}>{o.detail}</Text>
                      </View>
                      {on ? <AppIcon name="check" size={18} color={colors.accent.primary} strokeWidth={2.6} /> : null}
                    </TouchableOpacity>
                  );
                })}
              </View>

              {after ? <Text style={styles.small}>{after}</Text> : (
                <Text style={styles.small}>
                  Nothing moves between accounts and no transaction is added. The money stays where it is, marked for this goal.
                </Text>
              )}
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            </ScrollView>

            <View style={styles.actions}>
              <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onClose} />
              <View style={styles.flex}>
                <AppButton
                  label={type === 'add' ? 'Add money' : 'Take out'}
                  disabled={options.length === 0}
                  onPress={submit}
                />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardSafeView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  flex: { flex: 1, minWidth: 0 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%', maxWidth: 620, maxHeight: '90%', alignSelf: 'center',
    backgroundColor: c.bg.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 20, paddingTop: 10, gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 20, fontWeight: '800', color: c.text.primary },
  segment: { flexDirection: 'row', backgroundColor: c.bg.surfaceAlt, borderRadius: 12, padding: 3, gap: 3 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 9 },
  segItemOn: { backgroundColor: c.bg.surface },
  segText: { fontSize: 13.5, fontWeight: '600', color: c.text.secondary },
  segTextOn: { fontWeight: '800', color: c.accent.primary },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 14 },
  field: { gap: 8 },
  label: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  input: {
    minHeight: 50, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1,
    borderColor: c.border.subtle, backgroundColor: c.bg.surface,
    fontSize: 16, fontWeight: '600', color: c.text.primary,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipText: { fontSize: 12.5, fontWeight: '600', color: c.text.secondary },
  account: {
    flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12,
    borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle,
  },
  accountOn: { borderWidth: 2, padding: 11, borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  accountName: { fontSize: 15, fontWeight: '700', color: c.text.primary },
  error: { fontSize: 12.5, fontWeight: '600', color: c.state.errorText },
  actions: { flexDirection: 'row', gap: 10 },
});
