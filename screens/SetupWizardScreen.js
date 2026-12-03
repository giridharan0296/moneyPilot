import { useEffect, useRef, useState } from 'react';
import {
  Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { ACCOUNT_GROUP_PRESETS } from '../constants';
import { CURRENCIES, currencyMeta } from '../lib/currency';
import { spacing } from '../lib/theme';

const CASH_ACCOUNT_ID = 'acc_cash';
const STEPS = ['Currency', 'Accounts', 'Done'];

// Placeholder examples for the account-name field, per account group.
const NAME_HINTS = {
  grp_savings: 'e.g. HDFC Savings',
  grp_salary: 'e.g. ICICI Salary',
  grp_investment: 'e.g. Zerodha',
  grp_credit: 'e.g. HDFC Regalia',
  grp_wallet: 'e.g. GPay',
  grp_current: 'e.g. Business Current',
};

// Presets offered besides Cash (which every install already has). Credit
// cards don't take an opening balance here: it would count as money owned.
const ACCOUNT_CHOICES = ACCOUNT_GROUP_PRESETS
  .filter((p) => p.id !== 'grp_cash')
  .map((p) => ({ ...p, askBalance: p.id !== 'grp_credit' }));

/**
 * First-run setup, shown once right after the intro carousel:
 * base currency -> the accounts you use (with opening balances) -> done.
 * Everything is optional; "Skip setup" leaves the app as a fresh install.
 */
export default function SetupWizardScreen({ onDone }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const {
    baseCurrency, setBaseCurrency, addAccountGroup, addAccount, updateAccount,
  } = useSettings();

  const [step, setStep] = useState(0);
  const [currency, setCurrency] = useState(baseCurrency);
  const [cashBalance, setCashBalance] = useState('');
  // { [groupId]: { name, balance } } — presence of the key means "selected".
  const [picked, setPicked] = useState({});
  const scrollRef = useRef(null);
  const cardY = useRef({});
  const [keyboardHeight, setKeyboardHeight] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', (e) => setKeyboardHeight(e.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  // Bring the card being edited into view; the keyboard can sit over the
  // scroll area (edge-to-edge Android doesn't resize the window).
  const scrollToCard = (key) => {
    const y = cardY.current[key];
    if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - 90), animated: true });
  };
  const [created, setCreated] = useState([]);

  const symbol = currencyMeta(currency)?.symbol ?? '';

  const toggle = (id) => setPicked((prev) => {
    const next = { ...prev };
    if (id in next) delete next[id]; else next[id] = { name: '', balance: '' };
    return next;
  });

  const isBadAmount = (text) => text !== '' && !(Number.isFinite(Number(text)) && Number(text) >= 0);
  const hasBadAmount = isBadAmount(cashBalance)
    || Object.values(picked).some((p) => isBadAmount(p.balance));

  const save = () => {
    if (hasBadAmount) return;
    setBaseCurrency(currency);
    const cash = Number(cashBalance);
    if (Number.isFinite(cash) && cash > 0) {
      // Pass the currency explicitly: updateAccount would otherwise fall
      // back to the base currency from before this render's setBaseCurrency.
      updateAccount(CASH_ACCOUNT_ID, { label: 'Cash', openingBalance: cash, currency });
    }
    const made = [];
    if (Number.isFinite(cash) && cash > 0) made.push(`Cash · ${symbol}${cash}`);
    for (const preset of ACCOUNT_CHOICES) {
      if (!(preset.id in picked)) continue;
      const group = addAccountGroup({
        id: preset.id, label: preset.label, emoji: preset.emoji, color: preset.color,
      });
      if (!group) continue;
      const balance = Number(picked[preset.id].balance);
      const bal = preset.askBalance && Number.isFinite(balance) && balance > 0 ? balance : 0;
      // The account is what the person actually uses (e.g. "HDFC Savings");
      // the group (Savings Account) is only the heading it sits under.
      const accountName = picked[preset.id].name.trim() || preset.label;
      made.push(`${accountName} (${preset.label})${bal > 0 ? ` · ${symbol}${bal}` : ''}`);
      addAccount({
        label: accountName,
        emoji: preset.emoji,
        color: preset.color,
        groupId: group.id,
        currency,
        openingBalance: preset.askBalance && Number.isFinite(balance) && balance > 0 ? balance : 0,
      });
    }
    setCreated(made);
    setStep(2);
  };

  const finish = (confirmed) => onDone({ confirmed });

  const decimalPad = Platform.OS === 'ios' ? 'decimal-pad' : 'numeric';

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior="padding"
    >
      <View style={[styles.header, { paddingTop: insets.top + spacing.md }]}>
        <View style={styles.progress}>
          {STEPS.map((label, i) => (
            <View key={label} style={styles.progressItem}>
              <View style={[styles.bar, i <= step && styles.barActive]} />
              <Text style={[styles.barLabel, i === step && styles.barLabelActive]}>{label}</Text>
            </View>
          ))}
        </View>
        {step < 2 && (
          <Pressable onPress={() => finish(false)} hitSlop={10} accessibilityRole="button">
            <Text style={styles.skip}>Skip setup</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: spacing['2xl'] + keyboardHeight }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {step === 0 && (
          <>
            <Text style={styles.title}>Pick your currency</Text>
            <Text style={styles.body}>
              Net worth and reports are shown in this currency. It's hard to change once you've added transactions. Your data stays on this device.
            </Text>
            <View style={styles.chips}>
              {CURRENCIES.map((c) => {
                const active = c.code === currency;
                return (
                  <Pressable
                    key={c.code}
                    onPress={() => setCurrency(c.code)}
                    style={[styles.chip, active && styles.chipActive]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`${c.label} (${c.code})`}
                  >
                    <Text style={[styles.chipCode, active && styles.chipTextActive]}>{c.code}</Text>
                    <Text style={[styles.chipLabel, active && styles.chipTextActive]} numberOfLines={1}>
                      {c.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {step === 1 && (
          <>
            <Text style={styles.title}>Add your accounts</Text>
            <Text style={styles.body}>
              Tick the kinds of account you have, then name each one (like "HDFC Savings") and add what's in it today. You can rename, add or remove accounts any time.
            </Text>

            <View style={styles.card} onLayout={(e) => { cardY.current.cash = e.nativeEvent.layout.y; }}>
              <Text style={styles.cardTitle}>Cash in hand</Text>
              <BalanceInput
                onFocus={() => scrollToCard('cash')}
                styles={styles}
                colors={colors}
                symbol={symbol}
                value={cashBalance}
                onChangeText={setCashBalance}
                keyboardType={decimalPad}
              />
            </View>

            {ACCOUNT_CHOICES.map((p) => {
              const selected = p.id in picked;
              return (
                <View
                  key={p.id}
                  style={[styles.card, selected && styles.cardActive]}
                  onLayout={(e) => { cardY.current[p.id] = e.nativeEvent.layout.y; }}
                >
                  <Pressable
                    onPress={() => toggle(p.id)}
                    style={styles.cardRow}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                  >
                    <Text style={styles.cardTitle}>{p.label}</Text>
                    <View style={[styles.check, selected && styles.checkActive]}>
                      {selected && <AppIcon name="check" size={14} color={colors.text.inverse} strokeWidth={3} />}
                    </View>
                  </Pressable>
                  {selected && (
                    <View style={styles.inputRow}>
                      <Text style={styles.inputLabel}>Account name</Text>
                      <View style={styles.inputWrap}>
                        <TextInput
                          style={styles.input}
                          value={picked[p.id].name}
                          onChangeText={(t) => setPicked((prev) => ({ ...prev, [p.id]: { ...prev[p.id], name: t } }))}
                          onFocus={() => scrollToCard(p.id)}
                          placeholder={NAME_HINTS[p.id] ?? p.label}
                          placeholderTextColor={colors.text.muted}
                          autoCapitalize="words"
                          maxLength={40}
                          accessibilityLabel={`Name of your ${p.label}`}
                        />
                      </View>
                    </View>
                  )}
                  {selected && p.askBalance && (
                    <BalanceInput
                      styles={styles}
                      colors={colors}
                      symbol={symbol}
                      value={picked[p.id].balance}
                      onChangeText={(t) => setPicked((prev) => ({ ...prev, [p.id]: { ...prev[p.id], balance: t } }))}
                      onFocus={() => scrollToCard(p.id)}
                      keyboardType={decimalPad}
                    />
                  )}
                </View>
              );
            })}
          </>
        )}

        {step === 2 && (
          <>
            <Text style={styles.title}>You're all set</Text>
            <Text style={styles.body}>
              {created.length > 0
                ? 'These are ready:'
                : 'Cash is ready. You can add more accounts any time from Menu.'}
            </Text>
            {created.map((line) => (
              <View key={line} style={styles.card}>
                <Text style={styles.cardTitle}>{line}</Text>
              </View>
            ))}
            <Text style={styles.body}>
              Add your first expense or income from the + button on Today to start seeing where your money goes.
            </Text>
          </>
        )}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(spacing.lg, insets.bottom + spacing.sm) }]}>
        {step > 0 && step < 2 && (
          <View>
            <AppButton label="Back" variant="secondary" fullWidth={false} onPress={() => setStep(step - 1)} style={styles.backBtn} />
          </View>
        )}
        <View style={styles.primarySlot}>
          {step === 0 && <AppButton label="Continue" onPress={() => setStep(1)} />}
          {step === 1 && (
            <>
              {hasBadAmount && <Text style={styles.error}>Enter balances as plain numbers, like 2500 or 1200.50.</Text>}
              <AppButton label="Save and continue" onPress={save} disabled={hasBadAmount} />
            </>
          )}
          {step === 2 && <AppButton label="Go to Home" onPress={() => finish(true)} />}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function BalanceInput({ styles, colors, symbol, value, onChangeText, keyboardType, onFocus }) {
  return (
    <View style={styles.inputRow}>
      <Text style={styles.inputLabel}>Current balance</Text>
      <View style={styles.inputWrap}>
        <Text style={styles.inputSymbol}>{symbol}</Text>
        <TextInput
          style={styles.input}
          value={value}
          onChangeText={(t) => onChangeText(t.replace(/[^0-9.]/g, ''))}
          onFocus={onFocus}
          keyboardType={keyboardType}
          placeholder="0"
          placeholderTextColor={colors.text.muted}
          accessibilityLabel="Current balance"
        />
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  header: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md,
    paddingHorizontal: 20,
  },
  progress: { flex: 1, flexDirection: 'row', gap: 6 },
  progressItem: { flex: 1 },
  bar: { height: 5, borderRadius: 3, backgroundColor: c.bg.surfaceAlt },
  barActive: { backgroundColor: c.accent.primary },
  barLabel: { marginTop: 6, fontSize: 11.5, fontWeight: '700', color: c.text.muted },
  barLabelActive: { color: c.accent.primary },
  skip: { color: c.text.secondary, fontSize: 12.5, lineHeight: 17 },
  content: { paddingHorizontal: 20, paddingTop: spacing.lg, paddingBottom: spacing['2xl'] },
  title: { color: c.text.primary, fontSize: 30, lineHeight: 34, fontWeight: '800', letterSpacing: -0.9, marginTop: spacing.xs },
  body: { color: c.text.secondary, fontSize: 15, lineHeight: 22, marginTop: 8, marginBottom: spacing.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  chip: {
    width: '48%', paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipActive: { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  chipCode: { color: c.text.primary, fontSize: 16, fontWeight: '800' },
  chipLabel: { color: c.text.secondary, fontSize: 12.5, marginTop: 2 },
  chipTextActive: { color: c.accent.primary },
  card: {
    padding: 14, borderRadius: 18, marginBottom: 10,
    backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle,
  },
  cardActive: { borderColor: c.accent.primary },
  cardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: c.text.primary, fontSize: 15, fontWeight: '600' },
  check: {
    width: 24, height: 24, borderRadius: 12, borderWidth: 2,
    borderColor: c.border.strong, alignItems: 'center', justifyContent: 'center',
  },
  checkActive: { backgroundColor: c.accent.primary, borderColor: c.accent.primary },
  inputRow: { marginTop: 12 },
  inputLabel: { color: c.text.muted, fontSize: 12.5, fontWeight: '600', marginBottom: 6 },
  inputWrap: {
    flexDirection: 'row', alignItems: 'center', minHeight: 50, paddingHorizontal: 14,
    borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  inputSymbol: { color: c.text.muted, fontSize: 16, fontWeight: '700', marginRight: 6 },
  input: { flex: 1, height: '100%', paddingVertical: 0, color: c.text.primary, fontSize: 16, fontWeight: '600' },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: spacing.md },
  backBtn: { minHeight: 54, paddingHorizontal: 20 },
  primarySlot: { flex: 1 },
  error: { color: c.accent.expense, fontSize: 12.5, marginBottom: 8 },
});
