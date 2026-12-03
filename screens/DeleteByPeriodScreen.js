// ----------------------------------------------------------------------------
// DeleteByPeriodScreen: delete every entry inside a date range in one go.
// Pick a quick range or set From / To, choose which kinds of entries to
// include, check the count, then confirm. Rows owned by a loan, a lend /
// borrow, or a transfer are kept (see lib/deleteByPeriod.js).
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import DateTimeField from '../components/DateTimeField';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { showDialog } from '../lib/dialog';
import { PERIOD_KINDS, openingCleanupForDeleted, planPeriodDelete, presetRange } from '../lib/deleteByPeriod';

const PRESETS = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'this_year', label: 'This year' },
  { id: 'last_year', label: 'Last year' },
  { id: 'custom', label: 'Custom' },
];

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const fmtDate = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export default function DeleteByPeriodScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { expenses, income, investments, deleteTransactionsByIds } = useTransactions();
  const { transfers, deleteInternalTransfersByIds } = useTransfers();
  const { removeOpeningPosition, removeOpeningPositionsForInstrument } = usePortfolio();
  const { reopenForDeletedTransactions } = usePlannedPayments();

  const [preset, setPreset] = useState('last_month');
  const initial = presetRange('last_month');
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [kinds, setKinds] = useState(['expense', 'income', 'investment', 'transfer']);

  const pickPreset = (id) => {
    setPreset(id);
    const range = presetRange(id);
    if (range) {
      setFrom(range.from);
      setTo(range.to);
    }
  };
  const setDate = (setter) => (d) => {
    setPreset('custom');
    setter(d);
  };
  const toggleKind = (id) => setKinds((prev) => (prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]));

  const badRange = from.getTime() > to.getTime();
  const plan = useMemo(
    () => planPeriodDelete({ expenses, income, investments, transfers, from, to, kinds }),
    [expenses, income, investments, transfers, from, to, kinds],
  );

  const confirmDelete = () => {
    const parts = PERIOD_KINDS
      .filter((k) => plan.byKind[k.id].ids.length > 0)
      .map((k) => `${plan.byKind[k.id].ids.length} ${k.label.toLowerCase()}`);
    showDialog(
      `Delete ${plural(plan.total, 'entry', 'entries')}?`,
      `${parts.join(', ')} from ${fmtDate(from)} to ${fmtDate(to)} will be deleted. `
        + 'Account balances, budgets and reports will change to match.\n\n'
        + 'Save a backup first if you might want them back. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            // Holdings that only existed through these entries go too.
            const opening = openingCleanupForDeleted(investments, plan.byKind.investment.ids);
            opening.lotIds.forEach((id) => removeOpeningPosition(id));
            opening.instruments.forEach(({ broker, symbol }) => removeOpeningPositionsForInstrument(broker, symbol));
            for (const k of ['expense', 'income', 'investment']) {
              deleteTransactionsByIds(k, plan.byKind[k].ids);
            }
            reopenForDeletedTransactions([
              ...plan.byKind.expense.ids, ...plan.byKind.income.ids, ...plan.byKind.investment.ids,
            ]);
            deleteInternalTransfersByIds(plan.byKind.transfer.ids);
            showDialog('Deleted', `${plural(plan.total, 'entry', 'entries')} deleted.`, [
              { text: 'Done', onPress: () => navigation.goBack() },
            ]);
          },
        },
      ],
    );
  };

  const chip = (key, label, selected, onPress) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected }}
    >
      {selected ? <AppIcon name="check" size={14} color={colors.accent.primary} strokeWidth={2.6} /> : null}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
      <View style={styles.field}>
        <Text style={styles.sectionLabel}>Period</Text>
        <View style={styles.chipRow}>
          {PRESETS.map((p) => chip(p.id, p.label, preset === p.id, () => pickPreset(p.id)))}
        </View>
        <View style={styles.dateRow}>
          <View style={styles.dateCol}>
            <DateTimeField label="From" mode="date" value={from} onChange={setDate(setFrom)} maximumDate={null} />
          </View>
          <View style={styles.dateCol}>
            <DateTimeField label="To" mode="date" value={to} onChange={setDate(setTo)} maximumDate={null} />
          </View>
        </View>
        {badRange ? <Text style={styles.error}>"From" must be on or before "To".</Text> : null}
      </View>

      <View style={styles.field}>
        <Text style={styles.sectionLabel}>Include</Text>
        <View style={styles.chipRow}>
          {PERIOD_KINDS.map((k) => chip(k.id, k.label, kinds.includes(k.id), () => toggleKind(k.id)))}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionLabel}>Will be deleted</Text>
        <Text style={styles.big}>{plural(plan.total, 'entry', 'entries')}</Text>
        {PERIOD_KINDS.filter((k) => kinds.includes(k.id)).map((k) => (
          <View key={k.id} style={styles.countRow}>
            <Text style={styles.countLabel}>{k.label}</Text>
            <Text style={styles.countValue}>{plan.byKind[k.id].ids.length}</Text>
          </View>
        ))}
        {plan.kept > 0 ? (
          <View style={styles.note}>
            <AppIcon name="info" size={14} color={colors.text.secondary} strokeWidth={2.2} />
            <Text style={styles.small}>
              {plural(plan.kept, 'entry', 'entries')} in this period {plan.kept === 1 ? 'is' : 'are'} kept because a
              loan, lend / borrow or transfer depends on {plan.kept === 1 ? 'it' : 'them'}. Delete those from the
              loan or transfer itself.
            </Text>
          </View>
        ) : null}
      </View>

      <AppButton
        label={plan.total > 0 ? `Delete ${plural(plan.total, 'entry', 'entries')}` : 'Nothing to delete'}
        variant="destructive"
        onPress={confirmDelete}
        disabled={badRange || plan.total === 0}
      />
      <Text style={styles.small}>Accounts, categories, budgets and goals are not deleted.</Text>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 18, maxWidth: 760, width: '100%', alignSelf: 'center' },
  field: { gap: 8 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  small: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  error: { fontSize: 12.5, color: c.state.errorText },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateCol: { flex: 1, minWidth: 0 },
  card: {
    backgroundColor: c.bg.surface, borderColor: c.border.subtle, borderWidth: 1,
    borderRadius: 18, padding: 16, gap: 8,
  },
  big: { fontSize: 22, fontWeight: '800', color: c.text.primary },
  countRow: { flexDirection: 'row', justifyContent: 'space-between' },
  countLabel: { fontSize: 14, color: c.text.secondary },
  countValue: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  note: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', marginTop: 4 },
});
