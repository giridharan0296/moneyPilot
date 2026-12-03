import { Children, cloneElement, isValidElement, useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import AppIcon from './AppIcon';
import { useThemeColors, useThemedStyles } from '../contexts/ThemeContext';
import { useSheetPadding } from '../hooks/useSheetPadding';

const OPS = ['/', '*', '-', '+'];
const OP_LABEL = { '/': '÷', '*': '×', '-': '−', '+': '+' };
const A11Y_LABEL = {
  AC: 'Clear all',
  BACK: 'Backspace',
  EQUALS: 'Equals',
  '/': 'Divide',
  '*': 'Multiply',
  '-': 'Subtract',
  '+': 'Add',
};

const KEY_ROWS = [
  ['AC', 'BACK', '%', '/'],
  ['7', '8', '9', '*'],
  ['4', '5', '6', '-'],
  ['1', '2', '3', '+'],
  ['00', '0', '.', 'EQUALS'],
];

function evaluate(input) {
  let source = String(input).replace(/,/g, '').trim();
  if (!source) throw new Error('Empty');
  source = source.replace(/(\d+\.?\d*)%/g, '($1/100)');
  if (!/^[\d\s.+\-*/()%]+$/.test(source)) {
    throw new Error('Use basic arithmetic only.');
  }
  const answer = Function('return (' + source + ')')();
  if (!Number.isFinite(answer)) throw new Error('Invalid calculation.');
  return Math.round(answer * 100) / 100;
}

// Live result: ignore a dangling operator ("12+") so the preview never flickers.
function tryEvaluate(expression) {
  const trimmed = expression.replace(/[+\-*/.]+$/, '');
  if (!trimmed) return null;
  try {
    return evaluate(trimmed);
  } catch {
    return null;
  }
}

// "1234.5+20" -> "1,234.5 + 20" for display only; the raw string stays untouched.
function prettify(expression) {
  if (!expression) return '';
  return expression
    .replace(/\d+(\.\d*)?/g, (num) => {
      const [int, dec] = num.split('.');
      const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return dec === undefined ? grouped : `${grouped}.${dec}`;
    })
    .replace(/[/*\-+]/g, (op) => ` ${OP_LABEL[op]} `)
    .replace(/^ − /, '−');
}

function withInputPadding(children) {
  return Children.map(children, (child) => {
    if (!isValidElement(child)) return child;
    return cloneElement(child, {
      style: [child.props.style, { paddingRight: 46 }],
    });
  });
}

function CalculatorKeypad({ visible, initialValue, onClose, onApply }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(26);
  const [expression, setExpression] = useState('');
  // True while the expression is the untouched prefilled field value, so the
  // first digit replaces it instead of appending ("500" then "7" -> "5007").
  const [fresh, setFresh] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const start = String(initialValue ?? '').replace(/,/g, '').trim();
    setExpression(start);
    setFresh(start.length > 0);
  }, [visible, initialValue]);

  const result = useMemo(() => tryEvaluate(expression), [expression]);
  const hasOperator = /[+\-*/%]/.test(expression.replace(/^-/, ''));

  const apply = () => {
    if (result == null) return;
    onApply(String(result));
    onClose();
  };

  const pressKey = (key) => {
    if (key === 'AC') {
      setExpression('');
      setFresh(false);
      return;
    }
    if (key === 'BACK') {
      setExpression((prev) => (fresh ? '' : prev.slice(0, -1)));
      setFresh(false);
      return;
    }
    if (key === 'EQUALS') {
      if (result != null) setExpression(String(result));
      setFresh(false);
      return;
    }
    const isOp = OPS.includes(key);
    setExpression((prev) => {
      // Typing a digit over an untouched prefilled value starts a new number.
      const base = fresh && !isOp && key !== '%' ? '' : prev;
      const last = base.slice(-1);
      if (isOp) {
        if (!base) return key === '-' ? '-' : base;
        if (base === '-') return base;
        if (OPS.includes(last) || last === '.') return base.slice(0, -1) + key;
        return base + key;
      }
      if (key === '%') return /\d$/.test(base) ? base + key : base;
      if (last === '%') return base;
      const currentNumber = base.split(/[+\-*/%]/).pop();
      if (key === '.') {
        if (currentNumber.includes('.')) return base;
        return base + (currentNumber === '' ? '0.' : '.');
      }
      if (currentNumber === '0') return base.slice(0, -1) + key.replace(/^0+/, '0');
      if (currentNumber.replace('.', '').length >= 12) return base;
      return base + key;
    });
    setFresh(false);
  };

  if (!visible) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.handle} />
          <View style={styles.display}>
            <Text style={styles.expressionText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
              {hasOperator ? prettify(expression) : ' '}
            </Text>
            <Text style={styles.displayText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
              {hasOperator
                ? (result == null ? ' ' : `= ${prettify(String(result))}`)
                : (prettify(expression) || '0')}
            </Text>
          </View>
          <View style={styles.grid}>
            {KEY_ROWS.map((row) => (
              <View key={row.join('-')} style={styles.row}>
                {row.map((key) => (
                  <CalcKey key={key} value={key} styles={styles} onPress={() => pressKey(key)} />
                ))}
              </View>
            ))}
          </View>
          <Pressable
            onPress={apply}
            disabled={result == null}
            accessibilityRole="button"
            accessibilityLabel="Use this amount"
            style={({ pressed }) => [
              styles.applyBtn,
              result == null && styles.applyBtnDisabled,
              pressed && styles.applyBtnPressed,
            ]}
          >
            <Text style={styles.applyText}>
              {result == null ? 'Enter an amount' : `Use ₹${prettify(String(result))}`}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function CalcKey({ value, onPress, styles }) {
  const isOp = OPS.includes(value);
  const isEquals = value === 'EQUALS';
  const isUtil = value === 'AC' || value === 'BACK' || value === '%';
  let label = value;
  if (OPS.includes(value)) label = OP_LABEL[value];
  else if (value === 'BACK') label = '⌫';
  else if (value === 'EQUALS') label = '=';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={A11Y_LABEL[value] ?? value}
      style={({ pressed }) => [
        styles.key,
        isUtil && styles.keyUtil,
        isOp && styles.keyOp,
        isEquals && styles.keyEquals,
        pressed && styles.keyPressed,
      ]}
    >
      <Text style={[styles.keyText, isUtil && styles.keyUtilText, isOp && styles.keyOpText, isEquals && styles.keyEqualsText]}>
        {label}
      </Text>
    </Pressable>
  );
}

export default function AmountCalculatorButton({ value, onChangeText, children }) {
  const [open, setOpen] = useState(false);
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);

  const trigger = (
    <TouchableOpacity
      onPress={() => setOpen(true)}
      style={styles.trigger}
      accessibilityRole="button"
      accessibilityLabel="Open amount calculator"
      hitSlop={6}
      activeOpacity={0.75}
    >
      <View style={styles.triggerChip}>
        <AppIcon name="calculator" size={18} color={themeColors.accent.primary} strokeWidth={2.2} />
      </View>
    </TouchableOpacity>
  );

  const modal = (
    <CalculatorKeypad
      visible={open}
      initialValue={value}
      onClose={() => setOpen(false)}
      onApply={(result) => onChangeText?.(result)}
    />
  );

  if (children) {
    return (
      <>
        <View style={styles.shell}>
          {withInputPadding(children)}
          {trigger}
        </View>
        {modal}
      </>
    );
  }

  return (
    <>
      <View style={styles.standaloneRow}>{trigger}</View>
      {modal}
    </>
  );
}

const makeStyles = (c) => ({
  shell: {
    position: 'relative',
    marginBottom: 6,
  },
  trigger: {
    position: 'absolute',
    right: 6,
    top: 0,
    bottom: 0,
    width: 42,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 2,
  },
  triggerChip: {
    width: 38,
    minHeight: 38,
    borderRadius: 12,
    backgroundColor: c.accent.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  standaloneRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: -4,
    marginBottom: 8,
  },

  backdrop: {
    flex: 1,
    backgroundColor: c.bg.scrim,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 34 : 26,
    gap: 12,
  },
  handle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.border.subtle,
  },
  display: {
    backgroundColor: c.bg.canvas,
    borderRadius: 20,
    minHeight: 96,
    paddingHorizontal: 20,
    paddingVertical: 14,
    justifyContent: 'flex-end',
    alignItems: 'flex-end',
    gap: 2,
  },
  expressionText: {
    color: c.text.secondary,
    fontSize: 16,
    fontWeight: '500',
    textAlign: 'right',
    width: '100%',
  },
  displayText: {
    color: c.text.primary,
    fontSize: 40,
    fontWeight: '800',
    letterSpacing: -1,
    textAlign: 'right',
    width: '100%',
  },
  grid: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  key: {
    flex: 1,
    height: 58,
    borderRadius: 16,
    backgroundColor: c.bg.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyUtil: { backgroundColor: c.border.subtle },
  keyOp: { backgroundColor: c.accent.primarySoft },
  keyEquals: { backgroundColor: c.accent.primary },
  keyPressed: { opacity: 0.6 },
  keyText: {
    color: c.text.primary,
    fontSize: 24,
    fontWeight: '600',
  },
  keyUtilText: { color: c.text.secondary, fontSize: 20 },
  keyOpText: { color: c.accent.primary, fontSize: 26, fontWeight: '700' },
  keyEqualsText: { color: c.text.inverse, fontSize: 26, fontWeight: '700' },
  applyBtn: {
    minHeight: 56,
    borderRadius: 18,
    backgroundColor: c.accent.income,
    alignItems: 'center',
    justifyContent: 'center',
  },
  applyBtnPressed: { opacity: 0.8 },
  applyBtnDisabled: { backgroundColor: c.border.strong },
  applyText: { color: c.text.inverse, fontSize: 17, fontWeight: '800' },
});
