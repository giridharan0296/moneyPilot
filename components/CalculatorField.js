// ----------------------------------------------------------------------------
// CalculatorField
//
// A labeled numeric text input used by all calculator screens. Keeping this
// in one place gives us consistent styling and behavior:
//   - numeric-only keyboard
//   - optional prefix (like "₹") and suffix (like "%" or "yrs")
//   - clean look with focused/blurred border color
//
// It's a *controlled* input — the parent owns the string state and passes
// value + onChangeText. Calculators parse the string to a number when doing
// the math (never store numbers in state — strings preserve what the user
// literally typed, including "12." mid-typing).
//
// The field has no outer margin: screens space their fields with `gap`.
// ----------------------------------------------------------------------------

import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';

import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import AmountCalculatorButton from './AmountCalculatorButton';
import AppIcon from './AppIcon';

export default function CalculatorField({
  label,
  value,
  onChangeText,
  prefix,
  suffix,
  placeholder,
  // Message shown under the field (with an amber border) when the value is
  // legal to type but unlikely to be right — see lib/calcChecks.js.
  warning,
  // Quiet guidance under the field; a warning replaces it while one applies.
  hint,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [focused, setFocused] = useState(false);

  // Sanitize at the boundary so no downstream calculator ever sees a
  // negative principal / SIP / deduction / etc. `decimal-pad` doesn't
  // expose a minus key on iOS but some Android keyboards do, and a
  // paste can still slip a "-" in. Strip anything that isn't a digit
  // or a single leading decimal point.
  const handleChange = (raw) => {
    if (typeof onChangeText !== 'function') return;
    if (raw == null) { onChangeText(''); return; }
    let cleaned = String(raw).replace(/[^\d.]/g, '');
    const firstDot = cleaned.indexOf('.');
    if (firstDot >= 0) {
      cleaned = cleaned.slice(0, firstDot + 1)
        + cleaned.slice(firstDot + 1).replace(/\./g, '');
    }
    onChangeText(cleaned);
  };

  const inputRow = (
    <View style={[styles.inputRow, focused && styles.inputRowFocused, warning && styles.inputRowWarn]}>
      {prefix ? <Text style={styles.affix}>{prefix}</Text> : null}
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={handleChange}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={themeColors.text.muted}
      />
      {suffix ? <Text style={styles.affix}>{suffix}</Text> : null}
    </View>
  );

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      {prefix === '₹' ? (
        <View style={styles.amountShell}>
          <AmountCalculatorButton value={value} onChangeText={onChangeText}>
            {inputRow}
          </AmountCalculatorButton>
        </View>
      ) : inputRow}
      {warning ? (
        <View style={styles.warnRow}>
          <AppIcon name="alert-triangle" size={12} color={themeColors.state.warningSurfaceText} strokeWidth={2.2} />
          <Text style={styles.warnText}>{warning}</Text>
        </View>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

const makeStyles = (c) => ({
  wrap:  { gap: 6 },
  label: { fontSize: 12.5, color: c.text.muted, fontWeight: '600' },

  // AmountCalculatorButton adds 6px below itself for standalone use.
  amountShell: { marginBottom: -6 },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 14,
    paddingHorizontal: 14,
  },
  // Focused-ring is a brand accent — reads clearly in both themes.
  inputRowFocused: { borderColor: c.accent.primary },
  inputRowWarn: { borderColor: c.state.warningSurfaceText },
  warnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4 },
  warnText: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  affix: { fontSize: 16, color: c.text.muted, fontWeight: '700' },
  input: {
    flex: 1,
    minWidth: 0,
    fontSize: 16,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
    color: c.text.primary,
    padding: 0,
  },
});
