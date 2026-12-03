// ----------------------------------------------------------------------------
// LoansScreen — the entry point for the Loans first-class subsystem.
//
// Layout:
//   ┌────────────────────────────────────────────┐
//   │  HERO  You owe ₹X   |   Owed to you ₹Y     │
//   │  (from Loans; distinct from NetWorth totals)│
//   └────────────────────────────────────────────┘
//
//   [ + New loan ]  (opens LoanDetail via 'new' path)
//
//   Row list grouped by DIRECTION so users see their obligations up top:
//     I OWE (n)                       total ₹...
//       row → name · lender · outstanding + progress · next EMI date
//     OWED TO ME (n)                  total ₹...
//       row → same shape (informal 'money lent' loans)
//
//   Closed loans are hidden by default; a footer toggle reveals them.
//
// Actions:
//   - Tap row  → LoanDetail
//   - + New    → LoanDetail with routeParams.mode='new'
//   - swipe left → confirm + deleteLoan (removes mirror liability too)
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import {
  DeviceEventEmitter,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';

import { useLoans } from '../contexts/LoansContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { computeDebtToIncome } from '../lib/debtToIncome';
import { nextEmiDate } from '../lib/dueReminders';
import { useTheme, useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { categoryTint } from '../lib/categoryIcons';
import { useToast } from '../contexts/ToastContext';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import SwipeableDeleteRow from '../components/SwipeableDeleteRow';
import { EmptyState as VisualEmptyState, StatusBadge } from '../components/UiPrimitives';
import {
  computePayAtEndDue,
  computePayoffPercent,
  getLoanCurrency,
} from '../lib/loans';
import { formatMoneyDisplay } from '../lib/currency';
import { radii, spacing, moneyText } from '../lib/theme';
import { showDialog } from '../lib/dialog';

// Loans are tracked to the paisa (see lib/loans.js), so amounts here always
// show their exact decimals — formatMoneyDisplay's `exact` mode just drops a
// redundant ".00" on whole amounts, it never rounds away real paise.
function formatMoney(n) {
  return formatMoneyDisplay(n, getLoanCurrency(), { exact: true });
}

const PERSON_KINDS = new Set(['informal_borrow', 'informal_lend']);
const isBankLoan = (loan) => loan.direction === 'owed_by_me' && Number(loan.emiAmount) > 0 && !PERSON_KINDS.has(loan.kind);
const LOAN_SECTIONS = [
  { id: 'bank', title: 'Bank loans', match: isBankLoan },
  { id: 'people', title: 'Between people', match: (loan) => !isBankLoan(loan) },
];
const DTI_LABELS = { watch: 'Watch', high: 'High', low: 'Healthy' };

export default function LoansScreen({ navigation, embedded = false }) {
  const stackNavigation = useNavigation();
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { loans, summary, deleteLoan } = useLoans();
  const { showToast } = useToast();
  const [showClosed, setShowClosed] = useState(false);
  const { income } = useTransactions();
  const { fxRates, baseCurrency } = useSettings();
  const debt = useMemo(
    () => computeDebtToIncome({ loans, income, fxRates, baseCurrency }),
    [loans, income, fxRates, baseCurrency],
  );
  const dtiTone = debt?.level === 'high'
    ? { background: themeColors.state.errorSurface, foreground: themeColors.state.errorText }
    : debt?.level === 'watch'
      ? { background: themeColors.state.warningSurface, foreground: themeColors.state.warningSurfaceText }
      : { background: themeColors.state.successSurface, foreground: themeColors.state.successSurfaceText };

  const openLoan = (params) => {
    stackNavigation.navigate('LoanDetail', params);
  };

  useEffect(() => {
    if (!embedded) return undefined;
    const sub = DeviceEventEmitter.addListener(
      'transactions:openAdd',
      (payload) => {
        if (payload?.type !== 'loan') return;
        openLoan({ mode: 'new' });
      },
    );
    return () => sub.remove();
  }, [embedded]);

  const visibleLoans = useMemo(
    () => (showClosed ? loans : loans.filter((l) => l.status !== 'closed')),
    [loans, showClosed],
  );

  const handleDelete = (loan) => {
    showDialog(
      `Delete "${loan.name}"?`,
      'This removes the loan, all its events, and the linked liability in Net Worth. EMIs, interest and the loan credit already booked stay in your accounts and reports as ordinary entries, unless you also delete those. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete loan',
          style: 'destructive',
          onPress: () => {
            const res = deleteLoan(loan.id);
            if (res.ok) {
              showToast(`Deleted ${loan.name}`, { variant: 'success', duration: 1500 });
            }
          },
        },
        {
          text: 'Delete loan and its payments',
          style: 'destructive',
          onPress: () => {
            const res = deleteLoan(loan.id, { purgeHistory: true });
            if (res.ok) {
              showToast(`Deleted ${loan.name} and its payments`, { variant: 'success', duration: 1500 });
            }
          },
        },
      ],
    );
  };

  const closedCount = loans.filter((l) => l.status === 'closed').length;
  const Root = embedded ? View : SafeAreaView;

  return (
    <Root style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {loans.length > 0 ? (
          <View style={styles.tiles}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>You owe</Text>
              <Text style={[styles.tileValue, { color: themeColors.accent.expense }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(summary.owedByMe)}</Text>
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Owed to you</Text>
              <Text style={[styles.tileValue, { color: themeColors.accent.income }]} numberOfLines={1} adjustsFontSizeToFit>{formatMoney(summary.owedToMe)}</Text>
            </View>
          </View>
        ) : null}

        {debt ? (
          <View style={styles.dtiCard}>
            <View style={styles.flexCopy}>
              <Text style={styles.dtiTitle}>{formatMoney(debt.emi)} in EMIs a month</Text>
              <Text style={styles.dtiDetail}>{Math.round(debt.pct)}% of your average income</Text>
            </View>
            <View style={[styles.dtiPill, { backgroundColor: dtiTone.background }]}>
              <Text style={[styles.dtiPillText, { color: dtiTone.foreground }]}>{DTI_LABELS[debt.level] ?? debt.level}</Text>
            </View>
          </View>
        ) : null}

        {loans.length === 0 && (
          <VisualEmptyState
            hero
            illustration="loan"
            icon="loan"
            title="No loans tracked yet"
            body={`HDFC home loan → Bank / EMI. ${formatMoney(5000)} to Rahul → Person. Balance and payments stay here.`}
            actionLabel="Add first loan"
            onAction={() => openLoan({ mode: 'new' })}
            tint={themeColors.accent.expense}
          />
        )}

        {LOAN_SECTIONS.map((section) => {
          const items = visibleLoans.filter(section.match).sort((a, b) => b.currentOutstanding - a.currentOutstanding);
          if (items.length === 0) return null;
          return (
            <View key={section.id} style={styles.group}>
              <Text style={styles.groupTitle}>{section.title.toUpperCase()}</Text>
              {items.map((l) => (
                <LoanRow
                  key={l.id}
                  loan={l}
                  onPress={() => openLoan({ loanId: l.id })}
                  onDelete={() => handleDelete(l)}
                />
              ))}
            </View>
          );
        })}

        {closedCount > 0 && (
          <AppButton
            label={showClosed
              ? `Hide ${closedCount} closed loan${closedCount === 1 ? '' : 's'}`
              : `Show ${closedCount} closed loan${closedCount === 1 ? '' : 's'}`}
            variant="ghost"
            fullWidth={false}
            onPress={() => setShowClosed((v) => !v)}
            style={styles.toggleClosed}
            textStyle={styles.toggleClosedText}
          />
        )}

      </ScrollView>
      {!embedded ? (
        <TouchableOpacity
          onPress={() => openLoan({ mode: 'new' })}
          activeOpacity={0.85}
          style={styles.fab}
          accessibilityRole="button"
          accessibilityLabel="Add loan"
        >
          <AppIcon name="plus" size={26} color={themeColors.text.inverse} strokeWidth={2.6} />
        </TouchableOpacity>
      ) : null}
    </Root>
  );
}

function LoanRow({ loan, onPress, onDelete }) {
  const styles = useThemedStyles(makeStyles);
  const { colors: c, isDark } = useTheme();
  const { kindIcon, kindColor, kindLabel } = useLoans();
  const pct = computePayoffPercent(loan);
  const hasSchedule = Number(loan.emiAmount) > 0;
  const nextDue = hasSchedule ? nextEmiDate(loan, new Date()) : null;
  const rate = Number(loan.ratePct);
  const interestOnly = loan.method === 'interest_only';
  // Pay at the end: nothing monthly; show what closing it takes and when.
  const atEnd = loan.method === 'pay_at_end';
  const open = loan.status !== 'closed';
  const due = atEnd && open ? computePayAtEndDue(loan) : null;
  const repayBy = atEnd && loan.repayByDate ? new Date(loan.repayByDate) : null;
  const subtitle = atEnd
    ? [
      loan.lenderName || kindLabel(loan.kind, loan.kindLabel),
      'Pay at the end',
      rate > 0 ? `${Math.round(rate * 100) / 100}% a year` : null,
    ].filter(Boolean).join(' · ')
    : hasSchedule
    ? [
      loan.lenderName || kindLabel(loan.kind, loan.kindLabel),
      interestOnly ? 'Interest only' : null,
      rate > 0 ? `${Math.round(rate * 100) / 100}% a year` : null,
    ].filter(Boolean).join(' · ')
    : `${loan.direction === 'owed_to_me' ? 'You lent this' : 'You borrowed this'}${loan.lenderName ? ` · ${loan.lenderName}` : ''}`;

  const barColor = loan.status === 'closed' ? c.text.muted : c.accent.income;
  // Each loan kind carries its own color (lib/loans.js LOAN_KINDS) — reuse
  // it here so "Home Loan" / "Car Loan" / "Money Lent" etc. read apart at a
  // glance instead of every row showing the same red.
  const kindTint = categoryTint(kindColor(loan.kind), isDark);
  return (
    <SwipeableDeleteRow
      onPress={onPress}
      onDelete={onDelete}
      deleteLabel={`Delete ${loan.name}`}
      wrapStyle={{ marginBottom: spacing.sm }}
      contentStyle={[styles.row, loan.status === 'closed' && { opacity: 0.6 }]}
    >
      <View style={styles.rowInner}>
        <View style={styles.rowTop}>
          <View style={[styles.rowTile, { backgroundColor: kindTint.background }]}>
            <AppIcon name={kindIcon(loan.kind)} size={20} color={kindTint.foreground} />
          </View>
          <View style={styles.flexCopy}>
            <View style={styles.rowTopLine}>
              <Text style={styles.rowName} numberOfLines={1}>{loan.name}</Text>
              {loan.status === 'closed' && <StatusBadge status="closed" />}
            </View>
            <Text style={styles.rowSubtitle} numberOfLines={1}>{subtitle}</Text>
          </View>
          <Text style={styles.rowAmount}>{formatMoney(due ? due.total : loan.currentOutstanding)}</Text>
        </View>
        {atEnd && open ? (
          <View style={styles.rowFoot}>
            <Text style={styles.rowMetaText}>
              Interest so far <Text style={styles.rowMetaStrong}>{formatMoney(due.interest)}</Text>
            </Text>
            {repayBy ? (
              <Text style={styles.rowMetaText}>
                Pay back by <Text style={styles.rowMetaStrong}>{repayBy.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</Text>
              </Text>
            ) : null}
          </View>
        ) : hasSchedule ? (
          <>
            <View style={styles.progressTrack}>
              <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
            </View>
            <View style={styles.rowFoot}>
              <Text style={styles.rowMetaText}>{Math.round(pct)}% repaid</Text>
              {nextDue && loan.status !== 'closed' ? (
                <Text style={styles.rowMetaText}>
                  {interestOnly ? 'Interest' : 'Next EMI'} <Text style={styles.rowMetaStrong}>{formatMoney(loan.emiAmount)}</Text> on {nextDue.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                </Text>
              ) : null}
            </View>
          </>
        ) : null}
      </View>
    </SwipeableDeleteRow>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, paddingTop: spacing.xs, paddingBottom: 96 },
  flexCopy: { flex: 1, minWidth: 0 },

  tiles: { flexDirection: 'row', gap: 10, marginBottom: spacing.md },
  tile: { flex: 1, minWidth: 0, backgroundColor: c.bg.surface, borderRadius: 16, borderWidth: 1, borderColor: c.border.subtle, paddingVertical: 12, paddingHorizontal: 14 },
  tileLabel: { fontSize: 12.5, color: c.text.secondary },
  tileValue: { ...moneyText.tile, fontWeight: '800', marginTop: 2 },
  dtiCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    marginBottom: spacing.lg,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  dtiTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  dtiDetail: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  dtiPill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  dtiPillText: { fontSize: 11.5, fontWeight: '700' },

  group: { marginBottom: spacing.lg },
  groupTitle: { fontSize: 11.5, fontWeight: '700', color: c.text.muted, letterSpacing: 1, marginBottom: 8 },

  row: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    padding: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  rowInner: { flex: 1, minWidth: 0 },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowTopLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowName: { fontSize: 15, fontWeight: '600', color: c.text.primary, flexShrink: 1 },
  rowSubtitle: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  rowAmount: { ...moneyText.row, fontWeight: '700', color: c.text.primary },
  progressTrack: { height: 7, backgroundColor: c.bg.surfaceAlt, borderRadius: 4, marginTop: 12, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4 },
  rowFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 8 },
  rowMetaText: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, flexShrink: 1 },
  rowMetaStrong: { fontWeight: '700', color: c.text.primary },

  toggleClosed: { marginTop: spacing.sm, alignItems: 'center', paddingVertical: spacing.sm },
  toggleClosedText: { color: c.text.secondary, fontSize: 12.5, fontWeight: '600' },
  fab: {
    position: 'absolute',
    right: 18,
    bottom: 24,
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
});
