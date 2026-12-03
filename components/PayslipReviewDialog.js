import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import SegmentedControl from './SegmentedControl';
import { PAYSLIP_FIELDS } from '../lib/parsePayslip';
import {
  computePayslipGross,
  computePayslipNet,
  payslipAmountsFromFields,
  resolvePayslipIncomeAmount,
} from '../lib/payslipIncome';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

/**
 * Review conservatively-parsed payslip fields before applying.
 * mode='tax' — earnings only (Tax estimator).
 * mode='income' — earnings + TDS/PF, with net vs gross amount choice.
 */
export default function PayslipReviewDialog({
  visible,
  fileName,
  result,
  mode = 'tax',
  onClose,
  onApply,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [amountMode, setAmountMode] = useState('net');
  const [showSource, setShowSource] = useState(false);

  useEffect(() => {
    if (visible) {
      setAmountMode('net');
      setShowSource(false);
    }
  }, [visible, fileName]);

  const incomePreview = useMemo(() => {
    if (mode !== 'income' || !result?.fields) return null;
    const amounts = payslipAmountsFromFields(result.fields);
    const gross = computePayslipGross(amounts);
    const net = computePayslipNet(amounts);
    const amount = resolvePayslipIncomeAmount(amounts, amountMode);
    return { gross, net, amount, amounts };
  }, [mode, result, amountMode]);

  if (!result) {
    return (
      <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
        <View style={styles.scrim} />
      </Modal>
    );
  }

  const { fields, summary, warnings } = result;
  const nothingFound = summary.detected.length === 0;
  const showFields = mode === 'income'
    ? PAYSLIP_FIELDS
    : PAYSLIP_FIELDS.filter((f) => f.target === 'earning');
  const showGross = mode === 'income' && incomePreview?.gross > 0;
  const showNet = mode === 'income' && incomePreview?.net > 0;
  const money = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

  let applyLabel = 'Apply values';
  if (nothingFound) applyLabel = 'Nothing to apply';
  else if (mode === 'income') applyLabel = 'Fill income form';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]}>
          <View style={styles.handle} />
          <View>
            <Text style={styles.title}>Review extracted values</Text>
            <Text style={styles.sub} numberOfLines={3}>
              Read from {fileName}. Check these before they {mode === 'income' ? 'fill the form' : 'are applied'}.
            </Text>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
            <View style={styles.card}>
              {showGross ? (
                <View style={styles.kv}>
                  <Text style={styles.kvLabel}>Gross salary</Text>
                  <Text style={styles.kvValue}>{money(incomePreview.gross)}</Text>
                </View>
              ) : null}
              {showFields.map((f, i) => (
                <ReviewRow
                  key={f.key}
                  field={f}
                  hit={fields[f.key]}
                  first={i === 0 && !showGross}
                  showSource={showSource}
                  money={money}
                />
              ))}
              {showNet ? (
                <View style={[styles.kv, styles.kvDivider, styles.netRow]}>
                  <Text style={styles.kvValue}>Net pay</Text>
                  <Text style={[styles.kvValue, styles.netValue]}>{money(incomePreview.net)}</Text>
                </View>
              ) : null}
            </View>

            {!nothingFound ? (
              <TouchableOpacity onPress={() => setShowSource((v) => !v)} hitSlop={8} style={styles.sourceLink} accessibilityRole="button">
                <Text style={styles.link}>{showSource ? 'Hide where these came from' : 'Show where these came from'}</Text>
              </TouchableOpacity>
            ) : null}

            {mode === 'tax' && (fields.tds?.amount || fields.pf?.amount) ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Also detected, for Take-home mode</Text>
                {fields.tds?.amount ? <Text style={styles.small}>TDS {money(fields.tds.amount)} a month</Text> : null}
                {fields.pf?.amount ? <Text style={styles.small}>PF {money(fields.pf.amount)} a month</Text> : null}
              </View>
            ) : null}

            {mode === 'income' && incomePreview ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Log income as</Text>
                <SegmentedControl
                  options={[{ key: 'net', label: 'Net bank credit' }, { key: 'gross', label: 'Gross salary' }]}
                  value={amountMode}
                  onChange={setAmountMode}
                />
                {incomePreview.amount > 0 ? (
                  <Text style={styles.small}>Income amount: {money(incomePreview.amount)}</Text>
                ) : (
                  <Text style={styles.small}>
                    Could not compute an income amount. Check Basic and HRA, or enter it after.
                  </Text>
                )}
              </View>
            ) : null}

            {warnings.length > 0 ? (
              <View style={styles.warnBox}>
                {warnings.map((w, i) => (
                  <View key={i} style={styles.warnRow}>
                    <AppIcon name="alert-triangle" size={13} color={themeColors.state.warningSurfaceText} strokeWidth={2} />
                    <Text style={styles.warnText}>{w}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.actions}>
            <AppButton label="Cancel" variant="secondary" fullWidth={false} onPress={onClose} style={styles.cancelBtn} />
            <View style={styles.applySlot}>
              <AppButton
                label={applyLabel}
                onPress={() => onApply(mode === 'income' ? { amountMode } : undefined)}
                disabled={nothingFound}
                style={styles.applyBtn}
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ReviewRow({ field, hit, first, showSource, money }) {
  const styles = useThemedStyles(makeStyles);
  const deduction = field.target === 'deduction';
  return (
    <View style={[styles.kvBlock, !first && styles.kvDivider]}>
      <View style={styles.kvInline}>
        <Text style={styles.kvLabel}>{field.label.replace(/^Monthly\s+/i, '').replace(/^./, (ch) => ch.toUpperCase())}</Text>
        {hit ? (
          <Text style={[styles.kvValue, deduction && styles.kvNegative]}>
            {deduction ? '−' : ''}{money(hit.amount)}
          </Text>
        ) : (
          <Text style={styles.kvMissing}>Not detected</Text>
        )}
      </View>
      {hit && showSource ? (
        <Text style={styles.source} numberOfLines={2}>Matched "{hit.matched}" in: {hit.line}</Text>
      ) : null}
    </View>
  );
}

const makeStyles = (c) => ({
  scrim: { flex: 1, backgroundColor: c.bg.scrim, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 14,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  title: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  sub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 4 },
  scroll: { flexShrink: 1 },
  scrollBody: { gap: 14 },
  card: { borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 11, paddingHorizontal: 14 },
  kvBlock: { paddingVertical: 11, paddingHorizontal: 14, gap: 3 },
  kvInline: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  kvDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  kvLabel: { flexShrink: 1, fontSize: 14, color: c.text.primary },
  kvValue: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  kvNegative: { color: c.accent.expense },
  kvMissing: { fontSize: 14, fontWeight: '700', color: c.state.warningSurfaceText },
  netRow: { backgroundColor: c.state.successSurface },
  netValue: { color: c.accent.income },
  source: { fontSize: 11.5, lineHeight: 15, color: c.text.muted },
  sourceLink: { alignSelf: 'flex-start', paddingHorizontal: 4, marginTop: -6 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  warnBox: { padding: 12, borderRadius: 14, backgroundColor: c.state.warningSurface, gap: 4 },
  warnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  warnText: { fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText, flexShrink: 1 },
  actions: { flexDirection: 'row', gap: 10 },
  cancelBtn: { minHeight: 54, paddingHorizontal: 20 },
  applySlot: { flex: 1 },
  applyBtn: { minHeight: 54 },
});
