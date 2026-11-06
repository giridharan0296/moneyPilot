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

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Alert,
  DeviceEventEmitter,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';

import { useLoans } from '../contexts/LoansContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import SwipeableDeleteRow from '../components/SwipeableDeleteRow';
import { EmptyState as VisualEmptyState, MetricTile, StatusBadge } from '../components/UiPrimitives';
import {
  computePayoffPercent,
  computePayoffProjection,
  formatDate,
  getLoanCurrency,
} from '../lib/loans';
import { formatMoneyDisplay } from '../lib/currency';
import { radii, spacing, elevation, moneyText } from '../lib/theme';

// Loans are tracked to the paisa (see lib/loans.js), so amounts here always
// show their exact decimals — formatMoneyDisplay's `exact` mode just drops a
// redundant ".00" on whole amounts, it never rounds away real paise.
function formatMoney(n) {
  return formatMoneyDisplay(n, getLoanCurrency(), { exact: true });
}

const GROUPS = [
  { id: 'owed_by_me', title: 'I owe',       direction: 'owed_by_me',   emptyHint: 'Add a bank loan or money you borrowed from someone.' },
  { id: 'owed_to_me', title: 'Owed to me',  direction: 'owed_to_me',   emptyHint: 'Add money you lent to a friend or family member.' },
];

export default function LoansScreen({ navigation, embedded = false }) {
  const stackNavigation = useNavigation();
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { loans, summary, deleteLoan } = useLoans();
  const { showToast } = useToast();
  const [showClosed, setShowClosed] = useState(false);

  const openLoan = (params) => {
    stackNavigation.navigate('LoanDetail', params);
  };

  useLayoutEffect(() => {
    if (embedded || !navigation?.setOptions) return;
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => openLoan({ mode: 'new' })}
          hitSlop={12}
          style={{ paddingHorizontal: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Add loan"
        >
          <AppIcon
            name="plus"
            size={22}
            color={themeColors.text.primary}
            strokeWidth={2.4}
          />
        </TouchableOpacity>
      ),
    });
  }, [embedded, navigation, themeColors.text.primary]);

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

  const grouped = useMemo(() => {
    const g = { owed_by_me: [], owed_to_me: [] };
    for (const l of visibleLoans) {
      (g[l.direction] ??= []).push(l);
    }
    for (const k of Object.keys(g)) {
      g[k].sort((a, b) => b.currentOutstanding - a.currentOutstanding);
    }
    return g;
  }, [visibleLoans]);

  const handleDelete = (loan) => {
    Alert.alert(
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
        {/* Hero */}
        <View style={styles.hero}>
          <View style={styles.heroTitleRow}>
            <AppIcon name="landmark" size={22} color={themeColors.accent.expense} strokeWidth={2.1} />
            <Text style={styles.heroTitle}>Loans</Text>
          </View>
          <View style={styles.heroRow}>
            <MetricTile label="You owe" value={formatMoney(summary.owedByMe)} icon="upload" tint={themeColors.accent.expense} />
            <MetricTile label="Owed to you" value={formatMoney(summary.owedToMe)} icon="download" tint={themeColors.accent.income} />
          </View>
          <Text style={styles.heroFootnote}>
            {summary.active} active · {summary.closed} closed. Bank EMIs and person-to-person IOUs both live here. Use Transfer only for cash between your own accounts.
          </Text>
        </View>

        {loans.length === 0 && (
          <VisualEmptyState
            hero
            icon="landmark"
            title="No loans tracked yet"
            body={`HDFC home loan → Bank / EMI. ${formatMoney(5000)} to Rahul → Person. Balance and payments stay here.`}
            actionLabel="Add first loan"
            onAction={() => openLoan({ mode: 'new' })}
            tint={themeColors.accent.expense}
          />
        )}

        {GROUPS.map((group) => {
          const items = grouped[group.direction] ?? [];
          if (items.length === 0) return null;
          const total = items.reduce((s, l) => s + l.currentOutstanding, 0);
          return (
            <View key={group.id} style={styles.group}>
              <View style={styles.groupHeaderRow}>
                <Text style={styles.groupTitle}>
                  {group.title.toUpperCase()} ({items.length})
                </Text>
                <Text style={styles.groupTotal}>{formatMoney(total)}</Text>
              </View>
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

        <Text style={styles.footer}>
          Tap a row to open it · swipe left to delete. Use Transfer only to shift
          cash between your own accounts. Payments against a loan are logged
          here and update Net Worth automatically.
        </Text>
      </ScrollView>
    </Root>
  );
}

function LoanRow({ loan, onPress, onDelete }) {
  const styles = useThemedStyles(makeStyles);
  const { kindIcon, kindColor, kindLabel } = useLoans();
  const pct = computePayoffPercent(loan);
  const { remainingMonths, projectedClosureDate } = computePayoffProjection(loan);

  const barColor = loan.status === 'closed' ? '#9ca3af' : '#059669';
  // Each loan kind carries its own color (lib/loans.js LOAN_KINDS) — reuse
  // it here so "Home Loan" / "Car Loan" / "Money Lent" etc. read apart at a
  // glance instead of every row showing the same red.
  const kindTint = kindColor(loan.kind);
  return (
    <SwipeableDeleteRow
      onPress={onPress}
      onDelete={onDelete}
      deleteLabel={`Delete ${loan.name}`}
      wrapStyle={{ marginBottom: spacing.sm }}
      contentStyle={[styles.row, loan.status === 'closed' && { opacity: 0.6 }]}
    >
      <View style={[styles.rowEmoji, { backgroundColor: kindTint + '1a' }]}>
        <AppIcon
          name={kindIcon(loan.kind)}
          size={18}
          color={kindTint}
          strokeWidth={2}
        />
      </View>
      <View style={styles.rowMiddle}>
        <View style={styles.rowTopLine}>
          <Text style={styles.rowName} numberOfLines={1}>{loan.name}</Text>
          {loan.status === 'closed' && (
            <StatusBadge status="closed" />
          )}
        </View>
        <Text style={styles.rowSubtitle} numberOfLines={1}>
          {kindLabel(loan.kind, loan.kindLabel)}
          {loan.lenderName ? `  ·  ${loan.lenderName}` : ''}
        </Text>

        {/* Progress bar */}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: barColor }]} />
        </View>
        <View style={styles.rowMetaRow}>
          <Text style={styles.rowMetaText}>
            {formatMoney(loan.currentOutstanding)} outstanding
            {loan.status !== 'closed' && remainingMonths != null && remainingMonths > 0 && (
              <>
                {' · '}
              {remainingMonths} mo{remainingMonths === 1 ? '' : 's'} left
              {projectedClosureDate ? ` (~${formatDate(projectedClosureDate.toISOString())})` : ''}
              </>
            )}
          </Text>
        </View>
      </View>
      <View style={styles.rowAmountBlock}>
        <Text style={styles.rowAmount}>{formatMoney(loan.principal)}</Text>
        <Text style={styles.rowAmountSub}>Principal</Text>
      </View>
    </SwipeableDeleteRow>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, paddingBottom: 40 },

  hero: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
    padding: spacing.xl,
    marginBottom: spacing.xl,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  heroTitleRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginBottom: spacing.md,
  },
  heroTitle: { fontSize: 20, fontWeight: '700', color: c.text.primary },
  heroRow: { flexDirection: 'row', gap: 10, marginBottom: spacing.sm },
  heroFootnote: { fontSize: 12, color: c.text.secondary, textAlign: 'center', marginTop: spacing.sm },

  group: { marginBottom: spacing.xl },
  groupHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  groupTitle: { fontSize: 12, fontWeight: '700', color: c.text.muted, letterSpacing: 0.6 },
  groupTotal: { fontSize: 12, fontWeight: '700', color: c.text.secondary },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: c.border.subtle,
    ...elevation.card,
  },
  rowEmoji: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: c.state.errorSurface,
    alignItems: 'center', justifyContent: 'center',
    marginRight: spacing.md,
  },
  rowMiddle: { flex: 1, minWidth: 0, marginRight: spacing.sm },
  rowTopLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowName: { fontSize: 14, fontWeight: '700', color: c.text.primary, flexShrink: 1 },
  rowClosedTag: {
    fontSize: 9, fontWeight: '700',
    color: c.text.secondary, backgroundColor: c.bg.surfaceAlt,
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4,
    letterSpacing: 0.5,
  },
  rowSubtitle: { fontSize: 12, color: c.text.secondary, marginTop: 2 },
  progressTrack: {
    height: 6, backgroundColor: c.bg.surfaceAlt, borderRadius: 3,
    marginTop: 8, overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: 3 },
  rowMetaRow: { marginTop: 4 },
  rowMetaText: { fontSize: 11, lineHeight: 15, color: c.text.muted, flexShrink: 1 },
  rowAmountBlock: { alignItems: 'flex-end', flexShrink: 0, minWidth: 64 },
  rowAmount: { ...moneyText.row, color: c.text.primary },
  rowAmountSub: { fontSize: 10, color: c.text.muted, marginTop: 2, paddingHorizontal: 1 },

  toggleClosed: {
    marginTop: spacing.md,
    alignItems: 'center',
    paddingVertical: spacing.sm,
  },
  toggleClosedText: { color: c.text.secondary, fontSize: 12, fontWeight: '600' },

  footer: {
    textAlign: 'center',
    color: c.text.muted,
    fontSize: 11,
    marginTop: spacing.xl,
    lineHeight: 16,
  },

});
