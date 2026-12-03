import { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AmountCalculatorButton from './AmountCalculatorButton';
import AppButton from './AppButton';
import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { currencyMeta } from '../lib/currency';
import { goalDepositSources, parseDepositAmount } from '../lib/goalDeposits';

/**
 * Moves money into an account behind a savings goal.
 * onSubmit({ amount, fromAccountId, toAccountId }) returns false to keep the
 * sheet open.
 */
export default function AddMoneySheet({ goal, targets, accounts, baseCurrency, onSubmit, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [amountText, setAmountText] = useState('');
  const [toId, setToId] = useState(targets[0]?.id ?? null);
  const [fromId, setFromId] = useState(null);
  const [error, setError] = useState(null);

  const target = targets.find((account) => account.id === toId) ?? null;
  const sources = useMemo(
    () => goalDepositSources(target, accounts, baseCurrency),
    [target, accounts, baseCurrency],
  );
  const selectedFrom = sources.some((account) => account.id === fromId) ? fromId : (sources[0]?.id ?? null);
  const symbol = currencyMeta(target?.currency ?? baseCurrency).symbol;

  const submit = () => {
    const amount = parseDepositAmount(amountText);
    if (amount == null) {
      setError('Enter an amount above zero.');
      return;
    }
    if (!selectedFrom || !toId) {
      setError('Choose where the money comes from.');
      return;
    }
    if (onSubmit({ amount, fromAccountId: selectedFrom, toAccountId: toId }) === false) {
      setError('Could not save this transfer.');
    }
  };

  const chips = (items, value, onChange) => (
    <View style={styles.chips}>
      {items.map((account) => {
        const selected = account.id === value;
        return (
          <TouchableOpacity
            key={account.id}
            onPress={() => onChange(account.id)}
            activeOpacity={0.7}
            style={[styles.chip, selected && styles.chipSelected]}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>{account.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
            <View style={styles.handle} />
            <View style={styles.head}>
              <View style={styles.flex}>
                <Text style={styles.title}>Add money</Text>
                <Text style={styles.small} numberOfLines={1}>To {goal.name}</Text>
              </View>
              <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <AppIcon name="x" size={20} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.body} contentContainerStyle={styles.bodyContent} keyboardShouldPersistTaps="handled">
              <View style={styles.field}>
                <Text style={styles.label}>Amount</Text>
                <AmountCalculatorButton value={amountText} onChangeText={setAmountText}>
                  <TextInput
                    style={styles.input}
                    value={amountText}
                    onChangeText={(value) => {
                      setAmountText(value);
                      if (error) setError(null);
                    }}
                    keyboardType="decimal-pad"
                    placeholder={`${symbol} 0`}
                    placeholderTextColor={colors.text.muted}
                    autoFocus
                    accessibilityLabel="Amount"
                  />
                </AmountCalculatorButton>
              </View>

              {targets.length > 1 ? (
                <View style={styles.field}>
                  <Text style={styles.label}>Into</Text>
                  {chips(targets, toId, setToId)}
                </View>
              ) : (
                <Text style={styles.small}>Goes into {target?.label}, the account linked to this goal.</Text>
              )}

              <View style={styles.field}>
                <Text style={styles.label}>From</Text>
                {sources.length > 0 ? chips(sources, selectedFrom, setFromId) : (
                  <Text style={styles.small}>
                    You need another account in {String(target?.currency ?? baseCurrency).toUpperCase()} to move money from.
                  </Text>
                )}
              </View>

              <Text style={styles.small}>This is saved as a transfer between your accounts, not as income or spending.</Text>
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            </ScrollView>

            <View style={styles.actions}>
              <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onClose} />
              <View style={styles.flex}>
                <AppButton label="Add money" disabled={sources.length === 0} onPress={submit} />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  flex: { flex: 1, minWidth: 0 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '90%',
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  body: { flexGrow: 0, flexShrink: 1 },
  bodyContent: { gap: 12 },
  field: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  input: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    fontSize: 16,
    fontWeight: '600',
    color: c.text.primary,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    maxWidth: 220,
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
  error: { fontSize: 12.5, fontWeight: '600', color: c.state.errorText },
  actions: { flexDirection: 'row', gap: 10 },
});
