import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import { useThemedStyles } from '../contexts/ThemeContext';

export default function SetupChecklist({
  baseCurrency,
  currencyConfirmed,
  hasUserAccounts,
  hasTransactions,
  onOpenAccounts,
  onOpenSettings,
  onAddTransaction,
  onExploreWithDemo,
  onDismiss,
}) {
  const styles = useThemedStyles(makeStyles);

  const steps = [
    {
      key: 'currency',
      label: currencyConfirmed
        ? `Base currency: ${baseCurrency}`
        : `Confirm base currency (${baseCurrency})`,
      hint: 'Menu → Currency',
      done: currencyConfirmed,
      onPress: onOpenSettings,
    },
    {
      key: 'accounts',
      label: 'Add your first account + opening balance',
      hint: 'Default Cash alone is a placeholder — add bank, wallet, or card',
      done: hasUserAccounts,
      onPress: onOpenAccounts,
    },
    {
      key: 'transactions',
      label: 'Log income, expense, or investment',
      hint: 'Or skip below to explore with demo data',
      done: hasTransactions,
      onPress: onAddTransaction,
    },
  ];

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Get started</Text>
          <Text style={styles.subtitle}>
            Three quick steps to make Today and reports useful.
          </Text>
        </View>
        <TouchableOpacity
          onPress={onDismiss}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel="Dismiss setup checklist"
        >
          <AppIcon name="x" size={16} color={styles.dismissIcon.color} strokeWidth={2.4} />
        </TouchableOpacity>
      </View>

      {steps.map((step, index) => (
        <TouchableOpacity
          key={step.key}
          onPress={step.done ? undefined : step.onPress}
          disabled={step.done}
          activeOpacity={step.done ? 1 : 0.75}
          style={[styles.step, index > 0 && styles.stepBorder]}
          accessibilityRole="button"
          accessibilityLabel={step.label}
          accessibilityState={{ disabled: step.done }}
        >
          <View style={[styles.stepIcon, step.done && styles.stepIconDone]}>
            {step.done ? (
              <AppIcon name="check" size={20} color={styles.doneCheck.color} strokeWidth={2} />
            ) : (
              <Text style={styles.stepNumber}>{index + 1}</Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.stepLabel}>
              {step.label}
            </Text>
            {!step.done && step.hint ? (
              <Text style={styles.stepHint}>{step.hint}</Text>
            ) : null}
          </View>
          {!step.done && (
            <AppIcon name="chevron-right" size={16} color={styles.chevron.color} strokeWidth={2.2} />
          )}
        </TouchableOpacity>
      ))}

      <TouchableOpacity
        onPress={onExploreWithDemo}
        style={styles.skipDemo}
        accessibilityRole="button"
        accessibilityLabel="Skip setup and explore with demo data"
      >
        <AppIcon name="sparkles" size={14} color={styles.skipDemoText.color} strokeWidth={2.2} />
        <Text style={styles.skipDemoText}>Skip and explore with demo data</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (c) => ({
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    marginBottom: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 10,
  },
  title: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text.primary,
  },
  subtitle: {
    fontSize: 12.5,
    color: c.text.secondary,
    marginTop: 2,
    lineHeight: 17,
  },
  dismissIcon: { color: c.text.muted },
  chevron: { color: c.text.muted },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  stepBorder: {
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
  },
  stepIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: c.accent.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepIconDone: { backgroundColor: c.state.successSurface },
  doneCheck: { color: c.accent.income },
  stepNumber: {
    fontSize: 15,
    fontWeight: '800',
    color: c.accent.primary,
  },
  stepLabel: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text.primary,
  },
  stepHint: {
    fontSize: 12.5,
    color: c.text.secondary,
    marginTop: 2,
    lineHeight: 17,
  },
  skipDemo: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
  },
  skipDemoText: {
    fontSize: 13,
    fontWeight: '700',
    color: c.accent.primary,
  },
});
