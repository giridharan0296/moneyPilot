// ----------------------------------------------------------------------------
// PlannedPaymentsScreen — one-off receivables and payments you know are coming.
//
// Pending items feed the Cash flow forecast. "Mark done" books the real
// transaction (amount editable) and closes the plan; Undo takes it back.
// Nothing here changes your balances until you mark an item done.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import SegmentedControl from '../components/SegmentedControl';
import CategoryIcon from '../components/CategoryIcon';
import HelpSheet from '../components/HelpSheet';
import PlannedPaymentForm from '../components/PlannedPaymentForm';
import { EmptyState } from '../components/UiPrimitives';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { formatMoney } from '../lib/currency';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import {
  daysUntilDue,
  isOverdue,
  parseDayKey,
  sortPlanned,
  summarizePlanned,
} from '../lib/plannedPayments';
import { radii } from '../lib/theme';
import { showDialog } from '../lib/dialog';
import KeyboardSafeView from '../components/KeyboardSafeView';

const TYPE_META = {
  income:     { label: 'Receivable', colorKey: 'income', prefix: '+' },
  expense:    { label: 'Payable',    colorKey: 'expense', prefix: '−' },
  investment: { label: 'Investment', colorKey: 'investment', prefix: '→ ' },
};

function dueLabel(item) {
  if (item.status === 'done') return 'Done';
  if (item.status === 'skipped') return 'Skipped';
  const days = daysUntilDue(item);
  if (days == null) return '';
  if (days < 0) return `Overdue by ${-days} day${days === -1 ? '' : 's'}`;
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  return `Due in ${days} days`;
}

export default function PlannedPaymentsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    items, addPlanned, updatePlanned, deletePlanned, restorePlanned, markDone, reopen, skip,
  } = usePlannedPayments();
  const { findCategory, findAccount, baseCurrency } = useSettings();
  const { showToast, showUndoableToast } = useToast();

  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (!creating ? (
        <TouchableOpacity
          onPress={() => { setEditingId(null); setCreating(true); }}
          hitSlop={12}
          style={{ paddingHorizontal: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Add planned payment"
        >
          <AppIcon name="plus" size={22} color={themeColors.text.primary} strokeWidth={2.4} />
        </TouchableOpacity>
      ) : null),
    });
  }, [navigation, creating, themeColors.text.primary]);

  const sorted = useMemo(() => sortPlanned(items), [items]);
  const pending = sorted.filter((p) => p.status === 'pending');
  const history = sorted.filter((p) => p.status !== 'pending');
  const totals = useMemo(() => summarizePlanned(items), [items]);
  const [view, setView] = useState('due');

  const handleAdd = (values) => {
    if (addPlanned(values)) {
      setCreating(false);
      showToast('Planned payment added', { variant: 'success', duration: 2000 });
    }
  };

  const handleUpdate = (id) => (values) => {
    if (updatePlanned(id, values)) setEditingId(null);
  };

  const handleDelete = (item) => {
    if (editingId === item.id) setEditingId(null);
    const removed = deletePlanned(item.id);
    if (!removed) return;
    showUndoableToast({
      message: 'Deleted planned payment',
      onUndo: () => restorePlanned(removed),
    });
  };

  const handleDone = (item, amount) => {
    const result = markDone(item.id, { amount });
    if (!result.ok) {
      const why = result.reason === 'no-rate'
        ? `Set an exchange rate for ${result.missingCurrency} in Settings first.`
        : result.reason === 'no-account'
          ? 'The account for this item no longer exists. Edit it and pick another.'
          : 'This item can no longer be completed.';
      showDialog("Couldn't mark done", why);
      return false;
    }
    showUndoableToast({
      message: 'Marked done · transaction added',
      onUndo: () => reopen(item.id),
    });
    return true;
  };

  const renderRow = (item) => (
    editingId === item.id ? (
      <View key={item.id} style={styles.card}>
        <Text style={styles.cardTitle}>Edit planned payment</Text>
        <PlannedPaymentForm
          initialValues={item}
          submitLabel="Save changes"
          onSubmit={handleUpdate(item.id)}
          onCancel={() => setEditingId(null)}
        />
      </View>
    ) : (
      <PlannedRow
        key={item.id}
        item={item}
        findCategory={findCategory}
        findAccount={findAccount}
        baseCurrency={baseCurrency}
        onEdit={() => { setCreating(false); setEditingId(item.id); }}
        onDelete={() => handleDelete(item)}
        onDone={(amount) => handleDone(item, amount)}
        onSkip={() => skip(item.id)}
        onReopen={() => reopen(item.id)}
      />
    )
  );

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.helpRow}>
          <View style={styles.upcomingSwitch}>
            <SegmentedControl
              options={UPCOMING_TABS}
              value="oneoff"
              onChange={(key) => { if (key === 'repeating') navigation.replace('RecurringTransactions'); }}
            />
          </View>
          <HelpSheet
            title="One-off payments"
            summary="One-off money you expect in or must pay out, shown in your cash flow forecast."
            items={[
              'Use them for a premium due in March, a bonus you expect, or money a friend owes you.',
              'Nothing changes your balance until you tap Mark done, which books the real transaction.',
              'A pending item past its date still counts in the forecast, as of today.',
            ]}
          />
        </View>

        {items.length > 0 && !creating ? (
          <View style={styles.viewSwitch}>
            <SegmentedControl options={VIEW_TABS} value={view} onChange={setView} />
          </View>
        ) : null}

        {view === 'due' && pending.length > 0 && (
          <View style={styles.summaryRow}>
            <SummaryTile label="Expected in" value={formatMoney(totals.receivable, baseCurrency)} color={themeColors.accent[TYPE_META.income.colorKey]} />
            <SummaryTile label="To pay out" value={formatMoney(totals.payable, baseCurrency)} color={themeColors.accent[TYPE_META.expense.colorKey]} />
          </View>
        )}
        {totals.overdueCount > 0 && (
          <View style={styles.overdueBanner}>
            <AppIcon name="alert-triangle" size={15} color={themeColors.accent.warningText} strokeWidth={2.2} />
            <Text style={styles.overdueText}>
              {totals.overdueCount} item{totals.overdueCount === 1 ? ' is' : 's are'} past due. Mark {totals.overdueCount === 1 ? 'it' : 'them'} done, edit the date, or skip.
            </Text>
          </View>
        )}

        {creating && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>New planned payment</Text>
            <PlannedPaymentForm
              submitLabel="Add"
              onSubmit={handleAdd}
              onCancel={() => setCreating(false)}
            />
          </View>
        )}

        {items.length === 0 && !creating && (
          <EmptyState
            hero
            illustration="oneoff"
            icon="calendar-pin"
            title="One-off payments"
            body="Plan money you expect or must pay, such as a bonus or a premium. It feeds your cash-flow forecast."
            hint="Start with (+) to create your first one."
          />
        )}

        {view === 'due' && pending.map(renderRow)}
        {view === 'due' && pending.length === 0 && items.length > 0 && !creating ? (
          <Text style={styles.viewEmpty}>Nothing due.</Text>
        ) : null}
        {view === 'settled' && history.map(renderRow)}
        {view === 'settled' && history.length === 0 ? (
          <Text style={styles.viewEmpty}>Nothing settled yet.</Text>
        ) : null}

        {items.length > 0 && !creating ? (
          <Text style={styles.viewNote}>These appear in your Cash flow forecast until they are settled.</Text>
        ) : null}
      </ScrollView>
    </KeyboardSafeView>
  );
}

function SummaryTile({ label, value, color }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.tile}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={[styles.tileValue, { color }]}>{value}</Text>
    </View>
  );
}

function PlannedRow({
  item, findCategory, findAccount, baseCurrency,
  onEdit, onDelete, onDone, onSkip, onReopen,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const meta = TYPE_META[item.type];
  const cat = findCategory(item.type, item.categoryId);
  const acc = findAccount(item.accountId);
  const currency = acc?.currency ?? baseCurrency;
  const overdue = isOverdue(item);
  const closed = item.status !== 'pending';

  const [settling, setSettling] = useState(false);
  const [amountText, setAmountText] = useState(String(item.amount));

  const dueDate = parseDayKey(item.dueDate);
  const dateText = dueDate
    ? dueDate.toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })
    : item.dueDate;

  return (
    <View style={[styles.row, closed && styles.rowClosed]}>
      <TouchableOpacity
        style={styles.rowMain}
        activeOpacity={0.7}
        onPress={closed ? undefined : onEdit}
        disabled={closed}
      >
        <CategoryIcon category={cat ?? { label: '?' }} size={40} />
        <View style={styles.rowBody}>
          <View style={styles.rowTop}>
            <Text style={styles.rowLabel} numberOfLines={1}>
              {item.note || cat?.label || 'Planned'}
            </Text>
            <Text style={[styles.rowAmount, { color: themeColors.accent[meta.colorKey] }]}>
              {meta.prefix}{formatMoney(item.amount, currency)}
            </Text>
          </View>
          <Text style={styles.rowSub} numberOfLines={1}>
            {meta.label} · {cat?.label ?? 'Unknown'}
            {acc ? `  ·  ${acc.label}` : '  ·  Account removed'}
          </Text>
          <Text style={[styles.rowDue, overdue && styles.rowDueOverdue]}>
            {dateText} · {dueLabel(item)}
          </Text>
        </View>
      </TouchableOpacity>

      {settling ? (
        <View style={styles.settleBox}>
          <Text style={styles.settleLabel}>Final amount</Text>
          <AmountCalculatorButton value={amountText} onChangeText={setAmountText}>
            <TextInput
              style={styles.settleInput}
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              autoFocus
              selectTextOnFocus
            />
          </AmountCalculatorButton>
          <View style={styles.actionRow}>
            <TouchableOpacity style={[styles.actionBtn, styles.actionGhost]} onPress={() => setSettling(false)}>
              <Text style={styles.actionGhostText}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.actionBtn, { backgroundColor: themeColors.accent[meta.colorKey] }]}
              onPress={() => {
                const amount = parseFloat(amountText);
                if (!amount || amount <= 0) {
                  showDialog('Enter an amount', 'The final amount must be above zero.');
                  return;
                }
                if (onDone(amount)) setSettling(false);
              }}
            >
              <Text style={styles.actionText}>Confirm</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.actionRow}>
          {closed ? (
            <TouchableOpacity style={[styles.actionBtn, styles.actionGhost]} onPress={onReopen}>
              <Text style={styles.actionGhostText}>
                {item.status === 'done' ? 'Undo & reopen' : 'Reopen'}
              </Text>
            </TouchableOpacity>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.actionBtn, { backgroundColor: themeColors.accent[meta.colorKey] }]}
                onPress={() => { setAmountText(String(item.amount)); setSettling(true); }}
              >
                <Text style={styles.actionText}>
                  {item.type === 'income' ? 'Mark received' : item.type === 'expense' ? 'Mark paid' : 'Mark done'}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.actionBtn, styles.actionGhost]} onPress={onSkip}>
                <Text style={styles.actionGhostText}>Skip</Text>
              </TouchableOpacity>
            </>
          )}
          <TouchableOpacity
            onPress={onDelete}
            hitSlop={8}
            style={styles.deleteBtn}
            accessibilityRole="button"
            accessibilityLabel="Delete planned payment"
          >
            <AppIcon name="x" size={12} color={themeColors.state.errorText} strokeWidth={2.4} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const VIEW_TABS = [
  { key: 'due', label: 'Due' },
  { key: 'settled', label: 'Settled' },
];

const UPCOMING_TABS = [
  { key: 'repeating', label: 'Repeating' },
  { key: 'oneoff', label: 'One-off' },
];

const makeStyles = (c) => ({
  upcomingSwitch: { flex: 1, marginRight: 8 },
  viewSwitch: { marginBottom: 12 },
  viewEmpty: { textAlign: 'center', paddingVertical: 24, fontSize: 13, color: c.text.secondary },
  viewNote: { marginTop: 8, paddingHorizontal: 4, fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 60 },

  helpRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },

  summaryRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  tile: {
    flex: 1,
    backgroundColor: c.bg.surface,
    borderRadius: radii.lg,
    padding: 12,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  tileLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.secondary },
  tileValue: { fontSize: 17, fontWeight: '800', marginTop: 4 },

  overdueBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: c.accent.warning + '18',
    borderRadius: radii.md,
    padding: 10,
    marginBottom: 12,
  },
  overdueText: { flex: 1, fontSize: 12, lineHeight: 17, color: c.accent.warningText, fontWeight: '600' },

  row: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.lg,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: 10,
  },
  rowClosed: { opacity: 0.65 },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowLabel: { fontSize: 14, fontWeight: '700', color: c.text.primary, flex: 1, marginRight: 8 },
  rowAmount: { fontSize: 14, fontWeight: '800' },
  rowSub: { fontSize: 12, color: c.text.secondary, marginTop: 2 },
  rowDue: { fontSize: 11, fontWeight: '600', color: c.text.secondary, marginTop: 4 },
  rowDueOverdue: { color: c.accent.warningText },

  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  actionBtn: { flex: 1, borderRadius: radii.sm, paddingVertical: 9, alignItems: 'center' },
  actionText: { color: c.text.inverse, fontSize: 13, fontWeight: '700' },
  actionGhost: { backgroundColor: c.bg.surfaceAlt },
  actionGhostText: { color: c.text.secondary, fontSize: 13, fontWeight: '700' },
  deleteBtn: {
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: c.state.errorSurface,
    alignItems: 'center', justifyContent: 'center',
  },

  settleBox: { gap: 8 },
  settleLabel: { fontSize: 11, fontWeight: '700', color: c.text.secondary, textTransform: 'uppercase', letterSpacing: 0.5 },
  settleInput: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: radii.md,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 16,
    color: c.text.primary,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  cardTitle: { fontSize: 15, fontWeight: '700', color: c.text.primary },
});
