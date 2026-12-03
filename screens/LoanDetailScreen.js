// ----------------------------------------------------------------------------
// LoanDetailScreen — one loan, everything about it.
//
// Modes (from route params):
//   { mode: 'new' }             → create-mode. Shows LoanForm; on submit,
//                                 creates the loan and switches to view-mode.
//   { loanId: 'loan_xxx' }      → view-mode. Shows summary + timeline +
//                                 action buttons (Log EMI, Prepay, Close,
//                                 Edit, Delete).
//
// Layout (view mode), top to bottom:
//   HERO      repaid ring, outstanding, amount borrowed
//   STATS     EMI · rate · EMIs left · interest still to pay
//   NEXT EMI  date, principal/interest split, Pay + Prepay / Change rate / Close
//   PLANNER   link to Loan planner, seeded with this loan
//   HISTORY   newest events first (× deletes one)
//   MORE      details, prepayment plan, record past EMIs, delete
// Edit lives in the header.
// ----------------------------------------------------------------------------

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import DateTimePicker from '../components/DatePicker';
import LoanForm from '../components/LoanForm';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import { InfoCallout, StatusBadge } from '../components/UiPrimitives';
import { useLoans } from '../contexts/LoansContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import {
  LOAN_ADJUSTMENT_MODES,
  computeFirstEmiSplit,
  computeInterestOnlyDue,
  computePayAtEndDue,
  computePayoffPercent,
  computePayoffProjection,
  computeTotalInterestPaid,
  computeTotalPrincipalRepaid,
  enumerateEmiDueDates,
  firstScheduledEmiDate,
  formatDate,
  formatSchedule,
  getLoanCurrency,
  accountCurrencyMismatchMessage,
  interestProfileDescription,
  resolveInterestProfile,
  splitPrincipalInterestAtDate,
} from '../lib/loans';
import { formatMoneyDisplay } from '../lib/currency';
import {
  RATE_UNITS, annualRateFromQuote, formatRate, monthlyInterestOn, quoteFromAnnualRate, rateViews,
} from '../lib/loanRates';
import { radii, spacing, moneyText } from '../lib/theme';
import { isOnOrAfterAccountOpeningDate } from '../lib/accountBalances';
import { GOLD_LTV_LIMIT, pledgeSummary } from '../lib/goldPledge';
import { showDialog } from '../lib/dialog';
import KeyboardSafeView from '../components/KeyboardSafeView';

// Loans are tracked to the paisa (see lib/loans.js), so amounts here always
// show their exact decimals — formatMoneyDisplay's `exact` mode just drops a
// redundant ".00" on whole amounts, it never rounds away real paise.
function formatMoney(n) {
  return formatMoneyDisplay(n, getLoanCurrency(), { exact: true });
}

// Icon and label for each ledger event kind. `icon` names refer to entries
// in components/AppIcon.js; colours come from eventTint so dark mode works.
const EVENT_META = {
  disburse:    { icon: 'download',    label: 'Disbursed' },
  emi:         { icon: 'check',       label: 'EMI paid' },
  prepay:      { icon: 'zap',         label: 'Prepayment' },
  rate_change: { icon: 'trending-up', label: 'Rate changed' },
  closure:     { icon: 'flag',        label: 'Closed' },
};

function eventTint(kind, c) {
  if (kind === 'emi') return { soft: c.state.successSurface, color: c.accent.income };
  if (kind === 'prepay') return { soft: c.state.warningSurface, color: c.state.warningSurfaceText };
  if (kind === 'rate_change') return { soft: c.accent.investmentSoft, color: c.accent.investment };
  if (kind === 'disburse') return { soft: c.state.infoSurface, color: c.accent.transfer };
  return { soft: c.bg.surfaceAlt, color: c.text.secondary };
}

const HISTORY_PREVIEW = 5;

// EMIs left and interest still to pay. Reducing loans use the amortization
// projection; flat loans pay a fixed monthly interest on the original
// principal, so their remaining payments follow from the principal part.
function forecastRemaining(loan) {
  const outstanding = Number(loan.currentOutstanding) || 0;
  if (outstanding <= 0) return { emisLeft: 0, interestLeft: 0 };
  const emi = Number(loan.emiAmount) || 0;
  if (emi <= 0) return { emisLeft: null, interestLeft: null };
  // Interest only runs until the money is paid back: no count to show.
  if (loan.method === 'interest_only') return { emisLeft: null, interestLeft: null };
  if (loan.method === 'flat') {
    const monthlyInterest = ((Number(loan.principal) || 0) * (Number(loan.ratePct) || 0)) / 100 / 12;
    const principalPart = emi - monthlyInterest;
    if (principalPart <= 0) return { emisLeft: null, interestLeft: null };
    const emisLeft = Math.ceil(outstanding / principalPart);
    return { emisLeft, interestLeft: emisLeft * monthlyInterest };
  }
  // The active prepayment plan is a forecast of extra payments, not part of
  // the regular schedule, so it is left out here.
  const { remainingMonths } = computePayoffProjection({ ...loan, prepaymentPlan: null });
  if (remainingMonths == null) return { emisLeft: null, interestLeft: null };
  return { emisLeft: remainingMonths, interestLeft: Math.max(0, remainingMonths * emi - outstanding) };
}

// The first scheduled EMI still ahead: on or after today and after the latest
// logged EMI. Null when the schedule has run out.
function findNextDueDate(loan) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lastEmi = (loan.events ?? [])
    .filter((e) => e.kind === 'emi')
    .reduce((latest, e) => Math.max(latest, new Date(e.date).getTime()), 0);
  const horizon = new Date(today);
  horizon.setDate(horizon.getDate() + 62);
  const dates = enumerateEmiDueDates({
    disburseDate: loan.disburseDate,
    firstEmiDate: loan.firstEmiDate,
    emiDayOfMonth: loan.emiDayOfMonth,
    throughDate: horizon,
    tenureMonths: Number(loan.tenureMonths) > 0 ? Number(loan.tenureMonths) : 600,
    firstEmiOffsetMonths: 1,
  });
  const next = dates.find((iso) => {
    const time = new Date(iso).getTime();
    return time >= today.getTime() && time > lastEmi;
  });
  return next ? new Date(next) : null;
}

function ordinalSuffix(n) {
  const day = Number(n) || 0;
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return 'th';
  if (day % 10 === 1) return 'st';
  if (day % 10 === 2) return 'nd';
  if (day % 10 === 3) return 'rd';
  return 'th';
}

function buildPrepaymentPlan(loan) {
  const balance = Number(loan?.currentOutstanding) || 0;
  const emi = Number(loan?.emiAmount) || 0;
  const rate = Math.max(0, Number(loan?.ratePct) || 0) / 100 / 12;
  if (balance <= 0 || emi <= 0 || rate <= 0 || emi <= balance * rate) return null;

  const months = -Math.log(1 - (balance * rate) / emi) / Math.log(1 + rate);
  const targetAfterOneLessMonth = (emi * (1 - Math.pow(1 + rate, -(months - 1))) / rate);
  const oneMonthExtra = Math.max(0, balance - targetAfterOneLessMonth);

  let projectedBalance = balance;
  let projectedInterest = 0;
  let projectedExtra = 0;
  let projectedMonths = 0;
  const monthlyPlan = [];
  while (projectedBalance > 1 && projectedMonths < 600) {
    const interest = projectedBalance * rate;
    const principal = Math.min(emi - interest, projectedBalance);
    projectedBalance -= principal;
    projectedInterest += interest;
    const remaining = projectedBalance > 1
      ? -Math.log(1 - (projectedBalance * rate) / emi) / Math.log(1 + rate)
      : 0;
    const target = remaining > 1
      ? emi * (1 - Math.pow(1 + rate, -(remaining - 1))) / rate
      : 0;
    const extra = projectedBalance > 1
      ? Math.min(Math.max(0, projectedBalance - target), projectedBalance)
      : 0;
    monthlyPlan.push({ month: projectedMonths + 1, extra });
    projectedBalance -= extra;
    projectedExtra += extra;
    projectedMonths += 1;
  }
  const baselineInterest = Math.max(0, Math.ceil(months) * emi - balance);
  return {
    remainingMonths: Math.ceil(months),
    oneMonthExtra,
    projectedMonths,
    projectedExtra,
    interestSaved: Math.max(0, baselineInterest - projectedInterest),
    monthlyPlan,
  };
}

export default function LoanDetailScreen({ route, navigation }) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const {
    findLoan,
    addLoan,
    updateLoan,
    updateRate,
    fixLoanSetup,
    deleteLoan,
    logEmi,
    backfillPaidEmis,
    logPrepayment,
    closeLoan,
    renewLoan,
    deleteEvent,
    kindLabel,
  } = useLoans();
  const { showToast } = useToast();
  const { accounts } = useSettings();
  const { assets } = useNetWorth();
  // Pay at the end: which payment sheet is open ('interest' | 'part' |
  // 'close' | 'renew'), or null.
  const [atEndSheet, setAtEndSheet] = useState(null);

  const initialMode = route?.params?.mode === 'new' ? 'new' : 'view';
  const [mode, setMode] = useState(initialMode);
  const [panel, setPanel] = useState(null); // 'details' | 'plan' | null
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [loanId, setLoanId] = useState(route?.params?.loanId ?? null);
  const loan = loanId ? findLoan(loanId) : null;

  const [emiModal, setEmiModal]           = useState(false);
  const [prepayModal, setPrepayModal]     = useState(false);
  const [plannedPrepayAmount, setPlannedPrepayAmount] = useState(null);
  const [rateModal, setRateModal]         = useState(false);
  const [editModal, setEditModal]         = useState(false);
  const [fixSetupModal, setFixSetupModal] = useState(false);
  const [pendingBackfillLoanId, setPendingBackfillLoanId] = useState(null);

  // A loan and its mirror liability are created in the same render cycle.
  // Run confirmed backfills on the following render so TransfersContext can
  // resolve that liability before it records each principal repayment.
  useEffect(() => {
    if (!pendingBackfillLoanId) return;
    const id = pendingBackfillLoanId;
    setPendingBackfillLoanId(null);
    const result = backfillPaidEmis(id);
    const n = result?.recorded || 0;
    showToast(
      n > 0 ? `Loan added · ${n} EMI${n === 1 ? '' : 's'} recorded` : 'Loan added',
      { variant: 'success', duration: 2200 },
    );
  }, [pendingBackfillLoanId, backfillPaidEmis, showToast]);

  // Sorted events computed HERE (before any early returns) so the number of
  // hooks called is stable across renders. Empty when the loan isn't found
  // or we're in create-mode; either way the view branches below just skip it.
  const sortedEvents = useMemo(
    () => (loan?.events ? [...loan.events].sort((a, b) => new Date(b.date) - new Date(a.date)) : []),
    [loan?.events],
  );

  useLayoutEffect(() => {
    navigation.setOptions({
      title: mode === 'new' ? 'Add loan' : (loan?.name ?? 'Loan'),
      headerRight: mode === 'view' && loan && loan.status !== 'closed'
        ? () => (
          <TouchableOpacity
            onPress={() => setEditModal(true)}
            hitSlop={12}
            style={{ paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Edit loan"
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: themeColors.accent.primary }}>Edit</Text>
          </TouchableOpacity>
        )
        : undefined,
    });
  }, [navigation, mode, loan?.name, loan?.status, loan, themeColors]);

  const offerEmiBackfill = async (createdLoan) => {
    const tenureCap = Number(createdLoan.tenureMonths) > 0
      ? Number(createdLoan.tenureMonths)
      : 600;
    const dueDates = enumerateEmiDueDates({
      disburseDate: createdLoan.disburseDate,
      firstEmiDate: createdLoan.firstEmiDate,
      emiDayOfMonth: createdLoan.emiDayOfMonth,
      throughDate: new Date(),
      tenureMonths: tenureCap,
      firstEmiOffsetMonths: 1,
    });
    const emi = Number(createdLoan.emiAmount) || 0;
    const firstEmi = Number(createdLoan.firstEmiAmount) > 0
      ? Number(createdLoan.firstEmiAmount)
      : emi;
    if (dueDates.length === 0) {
      showToast('Loan added', { variant: 'success', duration: 1500 });
      return;
    }
    if (emi <= 0) {
      showToast(
        'Loan added — set an EMI amount to backfill past payments',
        { variant: 'info', duration: 2800 },
      );
      return;
    }

    const title = 'Record past EMIs?';
    const firstSplit = computeFirstEmiSplit(createdLoan, dueDates[0]);
    const amountDescription = firstEmi !== emi
      ? `${formatMoney(firstEmi)} first, then ${formatMoney(emi)}`
      : dueDates.length > 1 && firstSplit?.days > 0
        ? `${formatMoney(emi)} each (${formatMoney(firstSplit.interest)} interest on first EMI for ${firstSplit.days} days)`
        : formatMoney(emi);
    const message =
      `This loan started earlier. Record ${dueDates.length} paid EMI${dueDates.length === 1 ? '' : 's'} (${amountDescription}) through today?\n\nThis updates loan outstanding, timeline, and interest expense entries.`;

    const confirmed = await new Promise((resolve) => {
      showDialog(title, message, [
        { text: 'Not yet', style: 'cancel', onPress: () => resolve(false) },
        {
          text: `Record ${dueDates.length} EMI${dueDates.length === 1 ? '' : 's'}`,
          onPress: () => resolve(true),
        },
      ]);
    });

    if (!confirmed) {
      showToast('Loan added', { variant: 'success', duration: 1500 });
      return;
    }
    setPendingBackfillLoanId(createdLoan.id);
  };

  const handleCreate = (values) => {
    const res = addLoan(values);
    if (!res.ok) {
      showDialog('Could not create loan', errorMessage(res.reason, res));
      return;
    }
    setLoanId(res.loan.id);
    setMode('view');
    offerEmiBackfill(res.loan);
  };

  const handleEditSubmit = (values) => {
    if (!loan) return;
    const res = updateLoan(loan.id, values);
    if (!res.ok) {
      showDialog('Could not update loan', errorMessage(res.reason, res));
      return;
    }
    setEditModal(false);
    showToast('Loan updated', { variant: 'success', duration: 1500 });
  };

  const handleFixSetupSubmit = ({ principal, ratePct, disburseDate }) => {
    if (!loan) return;
    const res = fixLoanSetup(loan.id, { principal, ratePct, disburseDate });
    if (!res.ok) {
      showDialog('Could not fix loan setup', errorMessage(res.reason, res));
      return;
    }
    setFixSetupModal(false);
    showToast('Loan setup corrected', { variant: 'success', duration: 1800 });
  };

  const handleDelete = () => {
    if (!loan) return;
    showDialog(
      `Delete "${loan.name}"?`,
      'Removes the loan, its ledger, and the linked liability in Net Worth. EMIs, interest and the loan credit already booked stay in your accounts and reports as ordinary entries, unless you also delete those. Cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete loan',
          style: 'destructive',
          onPress: () => {
            deleteLoan(loan.id);
            navigation.goBack();
          },
        },
        {
          text: 'Delete loan and its payments',
          style: 'destructive',
          onPress: () => {
            deleteLoan(loan.id, { purgeHistory: true });
            navigation.goBack();
          },
        },
      ],
    );
  };

  const handleClose = () => {
    if (!loan) return;
    showDialog(
      `Close "${loan.name}"?`,
      'Marks the loan as closed and zeroes the linked liability. Use this if the loan was forgiven, refinanced, or fully paid off elsewhere.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Close loan',
          style: 'destructive',
          onPress: () => {
            closeLoan(loan.id);
            showToast('Loan closed', { variant: 'success', duration: 1500 });
          },
        },
      ],
    );
  };

  // ---- CREATE MODE ----
  if (mode === 'new') {
    return (
      <KeyboardSafeView>
        <SafeAreaView style={styles.screen}>
          <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
            <LoanForm
              submitLabel="Save loan"
              onSubmit={handleCreate}
              onCancel={() => navigation.goBack()}
            />
          </ScrollView>
        </SafeAreaView>
      </KeyboardSafeView>
    );
  }

  // ---- VIEW MODE — but loan not found (deleted from another surface) ----
  if (!loan) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={styles.notFound}>
          <Text style={styles.notFoundTitle}>Loan not found</Text>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.notFoundBtn}>
            <Text style={styles.notFoundBtnText}>Back to loans</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ---- VIEW MODE ----
  const pct = computePayoffPercent(loan);
  const paid = computeTotalPrincipalRepaid(loan);
  const intPaid = computeTotalInterestPaid(loan);
  const prepaymentPlan = loan.status !== 'closed' ? buildPrepaymentPlan(loan) : null;
  const estimatedEnd = loan.status !== 'closed' ? computePayoffProjection(loan) : null;
  const emiEventCount = (loan.events || []).filter((e) => e.kind === 'emi').length;
  const pendingBackfillDates = loan.status !== 'closed' && emiEventCount === 0
      ? enumerateEmiDueDates({
        disburseDate: loan.disburseDate,
        firstEmiDate: loan.firstEmiDate,
        emiDayOfMonth: loan.emiDayOfMonth,
        throughDate: new Date(),
        // Blank tenure used to hide backfill entirely — use a cap so
        // past due dates through today still appear.
        tenureMonths: Number(loan.tenureMonths) > 0 ? Number(loan.tenureMonths) : 600,
        firstEmiOffsetMonths: 1,
      })
    : [];
  const canBackfillEmis = pendingBackfillDates.length > 0 && (Number(loan.emiAmount) || 0) > 0;
  const firstDueDate = loan.firstEmiDate
    ? new Date(loan.firstEmiDate)
    : firstScheduledEmiDate(loan.disburseDate, loan.emiDayOfMonth);
  const firstEmiSplit = firstDueDate ? computeFirstEmiSplit(loan, firstDueDate) : null;
  const firstInterestLabel = loan.firstInterestPeriod === 'emi_date'
    ? `Until first EMI date · Actual/${loan.firstInterestBasis} · ${loan.firstInterestRounding === 'up' ? 'round up' : 'nearest rupee'}`
    : loan.firstInterestPeriod === 'month_end'
      ? `Until month-end · Actual/${loan.firstInterestBasis} · ${loan.firstInterestRounding === 'up' ? 'round up' : 'nearest rupee'}`
      : 'Standard monthly';
  const usesSbiInterest = resolveInterestProfile(loan) === 'sbi';
  const forecast = forecastRemaining(loan);
  const interestOnly = loan.method === 'interest_only';
  const atEnd = loan.method === 'pay_at_end';
  const lent = loan.direction === 'owed_to_me';
  // Pay at the end: owed today, and on the pay-back date if there is one.
  const dueNow = atEnd ? computePayAtEndDue(loan) : null;
  const repayBy = loan.repayByDate ? new Date(loan.repayByDate) : null;
  const dueAtEnd = atEnd && repayBy && repayBy > new Date() ? computePayAtEndDue(loan, repayBy) : null;
  const atEndMonthly = atEnd ? monthlyInterestOn(loan.currentOutstanding, loan.ratePct) : 0;
  const pledge = loan.status !== 'closed' ? pledgeSummary(loan, assets) : null;
  const isGold = loan.kind === 'gold' || Boolean(pledge);
  const rateInfo = loan.ratePct != null ? rateViews(Number(loan.ratePct), 0, formatMoney) : null;
  const regularEmi = Number(loan.emiAmount) || 0;
  const nextDueDate = loan.status !== 'closed' && regularEmi > 0 ? findNextDueDate(loan) : null;
  const nextEmiAmount = emiEventCount === 0 && Number(loan.firstEmiAmount) > 0
    ? Number(loan.firstEmiAmount)
    : regularEmi;
  const nextEmi = nextDueDate
    ? {
      date: nextDueDate,
      amount: nextEmiAmount,
      ...splitPrincipalInterestAtDate(loan, nextDueDate.toISOString(), nextEmiAmount),
    }
    : null;
  const eventAccount = (evt) => {
    const accountId = evt.accountId ?? loan.disbursementAccountId;
    return accounts.find((item) => item.id === accountId) ?? null;
  };
  const isHistoricalEvent = (evt) => {
    if (!['emi', 'prepay'].includes(evt.kind)) return false;
    const account = eventAccount(evt);
    return !!account && !isOnOrAfterAccountOpeningDate(account, evt.date);
  };
  const visibleEvents = showAllEvents ? sortedEvents : sortedEvents.slice(0, HISTORY_PREVIEW);

  const handleBackfillEmis = async () => {
    const title = 'Record past EMIs?';
    const firstEmiAmount = Number(loan.firstEmiAmount) > 0
      ? Number(loan.firstEmiAmount)
      : Number(loan.emiAmount);
    const amountDescription = firstEmiAmount !== Number(loan.emiAmount)
      ? `${formatMoney(firstEmiAmount)} first, then ${formatMoney(loan.emiAmount)}`
      : pendingBackfillDates.length > 1 && firstEmiSplit?.days > 0
        ? `${formatMoney(loan.emiAmount)} each (${formatMoney(firstEmiSplit.interest)} interest on first EMI for ${firstEmiSplit.days} days)`
        : formatMoney(loan.emiAmount);
    const message =
      `Record ${pendingBackfillDates.length} paid EMI${pendingBackfillDates.length === 1 ? '' : 's'} (${amountDescription}) through today?\n\nUse this only if you have not logged those EMIs yet.`;

    const confirmed = await new Promise((resolve) => {
      showDialog(title, message, [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        {
          text: `Record ${pendingBackfillDates.length}`,
          onPress: () => resolve(true),
        },
      ]);
    });
    if (!confirmed) return;

    const result = backfillPaidEmis(loan.id);
    if (result && result.ok === false && result.reason === 'account_currency_mismatch') {
      showDialog('Could not record EMIs', errorMessage(result.reason, result));
      return;
    }
    const n = result?.recorded || 0;
    showToast(
      n > 0 ? `${n} EMI${n === 1 ? '' : 's'} recorded` : 'No EMIs recorded',
      { variant: 'success', duration: 2000 },
    );
  };

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        {/* Hero: repaid ring + outstanding */}
        <View style={styles.hero}>
          <LoanRing pct={pct} closed={loan.status === 'closed'} />
          <View style={styles.heroCopy}>
            <Text style={styles.sectionLabel}>{atEnd && loan.status !== 'closed' ? 'To close today' : 'Outstanding'}</Text>
            <Text style={styles.heroOutstandingValue} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(atEnd && loan.status !== 'closed' ? dueNow.total : loan.currentOutstanding)}
            </Text>
            {atEnd && loan.status !== 'closed' ? (
              <Text style={styles.small}>
                {formatMoney(dueNow.principal)} loan + {formatMoney(dueNow.interest)} interest so far
              </Text>
            ) : null}
            <Text style={styles.small}>
              of {formatMoney(loan.principal)} {loan.direction === 'owed_to_me' ? 'lent' : 'borrowed'}
              {loan.lenderName ? ` ${loan.direction === 'owed_to_me' ? 'to' : 'from'} ${loan.lenderName}` : ''}
              {interestOnly ? ' · Interest only' : atEnd ? ' · Pay at the end' : ''}
              {loan.status === 'closed' ? ' · Closed' : ''}
            </Text>
          </View>
        </View>

        <View style={styles.statGrid}>
          {atEnd ? (
            <>
              <StatTile
                label="Pay back by"
                value={repayBy ? formatDate(loan.repayByDate) : 'No fixed date'}
                valueColor={repayBy && repayBy < new Date() && loan.status !== 'closed' ? themeColors.accent.expense : undefined}
                sub={repayBy && loan.status !== 'closed' ? untilText(repayBy) : null}
              />
              <StatTile
                label={dueAtEnd ? 'Total then' : 'Interest adds up'}
                value={dueAtEnd ? formatMoney(dueAtEnd.total) : `${formatMoney(atEndMonthly)} a month`}
                sub={dueAtEnd ? `${formatMoney(dueAtEnd.interest)} of it interest` : null}
              />
              <StatTile
                label="Interest rate"
                value={rateInfo ? `${formatRate(rateInfo.pctYear)}% a year` : '—'}
                sub={rateInfo ? `${formatRate(rateInfo.pctMonth)}% a month · simple` : null}
              />
              <StatTile label="Interest paid" value={formatMoney(intPaid)} />
            </>
          ) : interestOnly ? (
            <>
              <StatTile
                label={lent ? 'You get monthly' : 'Monthly interest'}
                value={regularEmi > 0 ? formatMoney(regularEmi) : '—'}
                valueColor={lent && regularEmi > 0 ? themeColors.accent.income : undefined}
              />
              <StatTile
                label="Interest rate"
                value={rateInfo ? `${formatRate(rateInfo.pctMonth)}% a month` : '—'}
                sub={rateInfo ? `${formatRate(rateInfo.pctYear)}% a year · ${formatMoney(rateInfo.perLakh)} per lakh` : null}
              />
              <StatTile label={lent ? 'Interest received' : 'Interest paid'} value={formatMoney(intPaid)} />
              <StatTile label={lent ? 'Paid back to you' : 'Paid back'} value={formatMoney(paid)} />
            </>
          ) : (
            <>
              <StatTile label="EMI" value={Number(loan.emiAmount) > 0 ? formatMoney(loan.emiAmount) : '—'} />
              <StatTile label="Interest rate" value={loan.ratePct != null ? `${Number(loan.ratePct)}% a year` : '—'} />
              <StatTile label="EMIs left" value={forecast.emisLeft != null ? String(forecast.emisLeft) : '—'} />
              <StatTile
                label="Interest still to pay"
                value={forecast.interestLeft != null ? formatMoney(Math.round(forecast.interestLeft)) : '—'}
                valueColor={forecast.interestLeft > 0 ? themeColors.accent.expense : undefined}
              />
            </>
          )}
        </View>

        {pledge ? (
          <View style={styles.nextCard}>
            <View style={styles.nextHead}>
              <View style={styles.pledgeHead}>
                <AppIcon name="lock" size={15} color={themeColors.accent.warningText} strokeWidth={2.2} />
                <Text style={styles.sectionLabel}>Gold pledged</Text>
              </View>
              <Text style={styles.nextAmount}>{formatMoney(pledge.value)}</Text>
            </View>
            <Text style={styles.small}>
              {pledge.items.map((i) => i.name).join(', ')}
              {pledge.grams > 0 ? ` · ${formatRate(pledge.grams, 2)} g` : ''}
            </Text>
            {pledge.ltvPct != null ? (
              <>
                <View style={styles.ltvBar} accessible accessibilityLabel={`Loan is ${Math.round(pledge.ltvPct)}% of the gold's value; lenders usually lend up to ${GOLD_LTV_LIMIT}%`}>
                  <View
                    style={[
                      styles.ltvFill,
                      { width: `${Math.min(100, pledge.ltvPct)}%` },
                      pledge.level === 'high' ? styles.ltvHigh : pledge.level === 'near' ? styles.ltvNear : null,
                    ]}
                  />
                  <View style={[styles.ltvMark, { left: `${GOLD_LTV_LIMIT}%` }]} />
                </View>
                <Text style={[styles.small, pledge.level === 'high' && styles.warnText]}>
                  The loan is {Math.round(pledge.ltvPct)}% of the gold's value
                  {pledge.level === 'high'
                    ? `. Lenders usually lend up to ${GOLD_LTV_LIMIT}%, so they may ask you to pay part back or pledge more gold.`
                    : ` · lenders usually lend up to ${GOLD_LTV_LIMIT}%.`}
                </Text>
              </>
            ) : null}
          </View>
        ) : null}

        {loan.status !== 'closed' && atEnd && (
          <View style={styles.nextCard}>
            <View style={styles.nextHead}>
              <Text style={styles.sectionLabel}>Interest so far</Text>
              <Text style={styles.nextAmount}>{formatMoney(dueNow.interest)}</Text>
            </View>
            <Text style={styles.small}>
              Adds up about {formatMoney(atEndMonthly)} a month. Nothing is due until {repayBy ? formatDate(loan.repayByDate) : 'you close the loan'}; paying some now stops the total growing.
            </Text>
            <AppButton
              label={isGold && !lent ? 'Close and get gold back' : lent ? 'Got it all back' : 'Pay it all and close'}
              onPress={() => setAtEndSheet('close')}
            />
            <View style={styles.actionsRow}>
              <ActionBtn label={lent ? 'Got interest' : 'Pay interest'} onPress={() => setAtEndSheet('interest')} />
              <ActionBtn label={lent ? 'Got part back' : 'Pay back part'} onPress={() => setAtEndSheet('part')} />
              <ActionBtn label="Renew" onPress={() => setAtEndSheet('renew')} />
            </View>
            <View style={styles.actionsRow}>
              <ActionBtn label="Change rate" onPress={() => setRateModal(true)} />
              <ActionBtn label="Mark closed" onPress={handleClose} />
            </View>
          </View>
        )}

        {loan.status !== 'closed' && !atEnd && (
          <View style={styles.nextCard}>
            {nextEmi ? (
              <>
                <View style={styles.nextHead}>
                  <Text style={styles.sectionLabel}>
                    {interestOnly ? 'Next interest' : 'Next EMI'} · {nextEmi.date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                  </Text>
                  <Text style={styles.nextAmount}>{formatMoney(nextEmi.amount)}</Text>
                </View>
                {interestOnly ? (
                  <Text style={styles.small}>
                    {lent
                      ? 'Interest doesn\'t reduce what they owe. Use Got part back when they return some of it.'
                      : 'Paying interest doesn\'t reduce what you owe. Use Pay back part for that.'}
                  </Text>
                ) : nextEmi.principal > 0 || nextEmi.interest > 0 ? (
                  <>
                    <View style={styles.splitBar}>
                      <View style={[styles.splitPrincipal, { flex: nextEmi.principal }]} />
                      <View style={[styles.splitInterest, { flex: nextEmi.interest }]} />
                    </View>
                    <View style={styles.splitLegend}>
                      <Text style={styles.small}>
                        <Text style={styles.splitPrincipalText}>{formatMoney(Math.round(nextEmi.principal))}</Text> principal
                      </Text>
                      <Text style={styles.small}>
                        <Text style={styles.splitInterestText}>{formatMoney(Math.round(nextEmi.interest))}</Text> interest
                      </Text>
                    </View>
                  </>
                ) : null}
              </>
            ) : null}
            <AppButton
              label={interestOnly
                ? (lent ? `Mark ${formatMoney(nextEmi?.amount ?? regularEmi)} received` : `Pay interest ${formatMoney(nextEmi?.amount ?? regularEmi)}`)
                : nextEmi ? (loan.direction === 'owed_to_me' ? 'Record this EMI' : 'Pay this EMI') : 'Log a payment'}
              onPress={() => setEmiModal(true)}
            />
            <View style={styles.actionsRow}>
              <ActionBtn
                label={interestOnly ? (lent ? 'Got part back' : 'Pay back part') : 'Prepay'}
                onPress={() => {
                  setPlannedPrepayAmount(null);
                  setPrepayModal(true);
                }}
              />
              {interestOnly && (isGold || repayBy) ? (
                <ActionBtn label="Renew" onPress={() => setAtEndSheet('renew')} />
              ) : null}
              <ActionBtn label="Change rate" onPress={() => setRateModal(true)} />
              {interestOnly ? null : <ActionBtn label="Close loan" onPress={handleClose} />}
            </View>
            {interestOnly ? (
              <>
                {repayBy ? (
                  <Text style={[styles.small, repayBy < new Date() && styles.warnText]}>
                    Pay back by {formatDate(loan.repayByDate)} · {untilText(repayBy)}
                  </Text>
                ) : null}
                <View style={styles.actionsRow}>
                  <ActionBtn
                    label={isGold && !lent ? 'Close and get gold back' : lent ? 'Got it all back' : 'Pay it all and close'}
                    onPress={() => setAtEndSheet('close')}
                  />
                  <ActionBtn label="Mark closed" onPress={handleClose} />
                </View>
              </>
            ) : null}
          </View>
        )}

        {interestOnly || atEnd ? null : (
        <TouchableOpacity
          style={styles.plannerRow}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('EMICalculator', { loanSeed: buildCalcSeed(loan) })}
          accessibilityRole="button"
          accessibilityLabel="Open this loan in Loan planner"
        >
          <View style={[styles.tile, { backgroundColor: themeColors.accent.investmentSoft }]}>
            <AppIcon name="calculator" size={20} color={themeColors.accent.investment} />
          </View>
          <View style={styles.rowCopy}>
            <Text style={styles.rowName}>
              {loan.status === 'closed' ? 'Open in Loan planner' : 'Try a prepayment in Loan planner'}
            </Text>
            <Text style={styles.small}>See the interest and months you would save</Text>
          </View>
          <AppIcon name="chevron-right" size={20} color={themeColors.text.muted} />
        </TouchableOpacity>
        )}

        <View>
          <Text style={[styles.sectionLabel, styles.sectionGap]}>History</Text>
          <View style={styles.listCard}>
            {visibleEvents.map((evt, index) => (
              <EventRow
                key={evt.id}
                event={evt}
                first={index === 0}
                accountLabel={eventAccount(evt)?.label ?? null}
                historical={isHistoricalEvent(evt)}
                interestOnly={interestOnly}
                atEnd={atEnd}
                lent={lent}
                onDelete={() => {
                  showDialog(
                    'Delete this event?',
                    'This is only for correcting mistakes. Balances will be recomputed.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete event',
                        style: 'destructive',
                        onPress: () => {
                          const res = deleteEvent(loan.id, evt.id);
                          if (!res.ok) {
                            showDialog('Cannot delete', errorMessage(res.reason, res));
                          }
                        },
                      },
                    ],
                  );
                }}
              />
            ))}
            {sortedEvents.length > HISTORY_PREVIEW ? (
              <TouchableOpacity
                style={[styles.listRow, styles.rowDivider]}
                onPress={() => setShowAllEvents((open) => !open)}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.linkText}>
                  {showAllEvents ? 'Show fewer' : `Show all ${sortedEvents.length}`}
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
          {sortedEvents.some(isHistoricalEvent) ? (
            <Text style={[styles.small, styles.historyNote]}>
              Past EMIs reduce the loan. Only those after the account’s opening date change balances.
            </Text>
          ) : null}
        </View>

        {/* Real controls the main layout leaves out. */}
        <View>
          <Text style={[styles.sectionLabel, styles.sectionGap]}>More</Text>
          <View style={styles.listCard}>
            <PanelRow
              first
              label="Loan details"
              open={panel === 'details'}
              onPress={() => setPanel((p) => (p === 'details' ? null : 'details'))}
            />
            {panel === 'details' && (
              <View style={styles.panelBody}>
                <DetailRow label="Type" value={kindLabel(loan.kind, loan.kindLabel)} />
                <DetailRow label="Principal" value={formatMoney(loan.principal)} />
                <DetailRow label="Principal paid" value={formatMoney(paid)} />
                <DetailRow label="Interest paid" value={formatMoney(intPaid)} />
                <DetailRow label="Current schedule" value={formatSchedule(loan) || '—'} />
                {Number(loan.firstEmiAmount) > 0 && Number(loan.firstEmiAmount) !== Number(loan.emiAmount) && (
                  <DetailRow label="Actual first EMI" value={formatMoney(loan.firstEmiAmount)} />
                )}
                <DetailRow label={'First interest'} value={firstInterestLabel} />
                {usesSbiInterest && loan.method !== 'flat' && (
                  <DetailRow label="Interest engine" value={interestProfileDescription(loan)} />
                )}
                {firstEmiSplit?.days > 0 && (
                  <DetailRow
                    label="First EMI interest"
                    value={`${formatMoney(firstEmiSplit.interest)} · ${firstEmiSplit.days} days`}
                  />
                )}
                {estimatedEnd?.projectedClosureDate && estimatedEnd.remainingMonths != null && (
                  <DetailRow
                    label={estimatedEnd.includesPrepaymentPlan ? 'Estimated end with active monthly plan' : 'Estimated loan end'}
                    value={`${estimatedEnd.projectedClosureDate.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })} · ~${estimatedEnd.remainingMonths} EMIs`}
                  />
                )}
                {interestOnly || atEnd ? (
                  <DetailRow label="Pay back by" value={loan.repayByDate ? formatDate(loan.repayByDate) : 'No fixed date'} />
                ) : null}
                <DetailRow label="Disbursed" value={formatDate(loan.disburseDate)} />
                {atEnd ? (
                  <DetailRow label="Interest" value="Simple, added daily on what is owed. Payments clear interest first." />
                ) : (
                <DetailRow
                  label={interestOnly ? 'Interest due' : 'EMI date'}
                  value={`${loan.emiDayOfMonth}${ordinalSuffix(loan.emiDayOfMonth)} of every month`}
                />
                )}
                {loan.direction && (
                  <DetailRow
                    label="Direction"
                    value={loan.direction === 'owed_by_me' ? 'I owe (borrower)' : 'Owed to me (lender)'}
                  />
                )}
              </View>
            )}

            {interestOnly || atEnd ? null : (
            <>
            <PanelRow
              label="Prepayment plan"
              open={panel === 'plan'}
              onPress={() => setPanel((p) => (p === 'plan' ? null : 'plan'))}
            />
            {panel === 'plan' && !interestOnly && !atEnd && (
              <View style={styles.panelBody}>
                {prepaymentPlan ? (
                  <>
                    <View style={styles.cardTitleRow}>
                      <Text style={styles.cardTitle}>Prepayment planner</Text>
                      <HelpSheet
                        title="Monthly tenure plan"
                        summary="This is a planning tool. It calculates the extra principal to pay after each EMI to reduce the remaining tenure by about one month."
                        items={['Activate the plan to keep its forecast visible; it never makes a bank payment automatically.', 'After the EMI and top-up are actually paid, log them so the next month’s estimate reflects the new balance.', 'Choose “Keep EMI” with your lender so the payment reduces tenure.']}
                      />
                    </View>
                    <DetailRow
                      label="Extra principal to cut ~1 month now"
                      value={formatMoney(prepaymentPlan.oneMonthExtra)}
                    />
                    <DetailRow
                      label="Current estimated remaining tenure"
                      value={`${prepaymentPlan.remainingMonths} months`}
                    />
                    <DetailRow
                      label="If you recalculate after every EMI"
                      value={`~${prepaymentPlan.projectedMonths} months remaining`}
                    />
                    <DetailRow
                      label="Estimated interest saved with recurring plan"
                      value={formatMoney(prepaymentPlan.interestSaved)}
                    />
                    <Text style={[styles.sectionLabel, styles.plannerScheduleTitle]}>Next monthly top-ups</Text>
                    {prepaymentPlan.monthlyPlan.slice(0, 6).map((item) => (
                      <View key={item.month} style={styles.plannerScheduleRow}>
                        <Text style={styles.plannerScheduleLabel}>EMI {item.month}</Text>
                        <Text style={styles.plannerScheduleValue}>+ {formatMoney(item.extra)}</Text>
                      </View>
                    ))}
                    {!loan.prepaymentPlan?.enabled ? (
                      <View style={styles.plannerActions}>
                        <AppButton
                          label="Activate monthly tenure plan"
                          onPress={() => {
                            updateLoan(loan.id, {
                              prepaymentPlan: {
                                enabled: true,
                                targetMonthsPerEmi: 1,
                                startedAt: new Date().toISOString(),
                              },
                            });
                            showToast('Monthly tenure plan activated', { variant: 'success', duration: 1800 });
                          }}
                        />
                      </View>
                    ) : (
                      <View style={styles.plannerActions}>
                        <AppButton
                          label="Log this month’s planned top-up"
                          onPress={() => {
                            setPlannedPrepayAmount(prepaymentPlan.oneMonthExtra);
                            setPrepayModal(true);
                          }}
                        />
                        <TouchableOpacity
                          onPress={() => {
                            updateLoan(loan.id, { prepaymentPlan: { enabled: false } });
                            showToast('Monthly tenure plan paused', { variant: 'default', duration: 1800 });
                          }}
                          style={styles.plannerPauseBtn}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.plannerPauseText}>Pause plan</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                ) : (
                  <InfoCallout icon="info" title="No prepayment plan yet" body="A plan is available once the loan has an outstanding balance and a monthly EMI." compact />
                )}
              </View>
            )}
            </>
            )}

            {canBackfillEmis ? (
              <TouchableOpacity
                style={[styles.listRow, styles.rowDivider]}
                onPress={handleBackfillEmis}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={[styles.rowName, styles.rowGrow]}>Record past EMIs</Text>
                <AppIcon name="chevron-right" size={20} color={themeColors.text.muted} />
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[styles.listRow, styles.rowDivider]}
              onPress={handleDelete}
              activeOpacity={0.7}
              accessibilityRole="button"
            >
              <Text style={[styles.rowName, styles.rowGrow, styles.deleteText]}>Delete loan</Text>
              <AppIcon name="trash-2" size={20} color={themeColors.accent.expense} />
            </TouchableOpacity>
          </View>
        </View>
      </ScrollView>

      {/* Log EMI modal */}
      <AmountModal
        visible={emiModal}
        title={interestOnly ? (lent ? 'Interest received' : 'Interest paid') : 'Log EMI paid'}
        submitLabel={interestOnly ? 'Save' : 'Save EMI'}
        // Interest only too: gold loans post interest at month end, so the
        // statement figure is the one to match.
        allowStatementInterest={loan.method === 'reducing' || loan.method === 'interest_only'}
        placeholder={(() => {
          const nextAmount = Number(loan.emiAmount) || 0;
          return nextAmount > 0 ? String(Math.round(nextAmount)) : '';
        })()}
        accounts={accounts}
        defaultAccountId={loan.disbursementAccountId}
        onClose={() => setEmiModal(false)}
        onSubmit={({ amount, date, note, accountId, statementInterest }) => {
          const res = logEmi(loan.id, { amount, date, note, accountId, statementInterest });
          if (!res.ok) {
            showDialog('Could not log EMI', errorMessage(res.reason, res));
            return;
          }
          setEmiModal(false);
          showToast(interestOnly ? 'Interest recorded' : 'EMI recorded', { variant: 'success', duration: 1500 });
        }}
      />

      {/* Prepay modal — extra chip picks what the bank does with the freed
          balance (shorten tenure vs reduce EMI). Passed through to the
          ledger so the timeline + future EMIs reflect the choice. */}
      <PrepayModal
        visible={prepayModal}
        maxAmount={loan.currentOutstanding}
        defaultEmi={loan.emiAmount}
        interestOnly={interestOnly}
        lent={lent}
        ratePct={loan.ratePct}
        initialAmount={plannedPrepayAmount}
        showInterestCreditDate={usesSbiInterest}
        accounts={accounts}
        defaultAccountId={loan.disbursementAccountId}
        onClose={() => {
          setPlannedPrepayAmount(null);
          setPrepayModal(false);
        }}
        onSubmit={({ amount, date, note, adjustmentMode, accountId, interestCreditDate, customEmi }) => {
          const res = logPrepayment(loan.id, {
            amount, date, note, adjustmentMode, accountId, interestCreditDate, customEmi,
          });
          if (!res.ok) {
            showDialog('Could not log prepayment', errorMessage(res.reason, res));
            return;
          }
          setPlannedPrepayAmount(null);
          setPrepayModal(false);
          showToast(interestOnly ? 'Part payment recorded' : 'Prepayment recorded', { variant: 'success', duration: 1500 });
        }}
      />

      {/* Rate change modal — records a rate_change event on the ledger and
          recomputes either EMI (keep_tenure) or tenure (keep_emi). */}
      <RateChangeModal
        visible={rateModal}
        currentRate={loan.ratePct}
        currentEmi={atEnd ? atEndMonthly : loan.emiAmount}
        currentTenure={loan.tenureMonths}
        interestOnly={interestOnly || atEnd}
        outstanding={loan.currentOutstanding}
        defaultUnit={loan.rateQuote?.unit ?? (interestOnly ? 'month_amount' : 'pct_year')}
        atEnd={atEnd}
        onClose={() => setRateModal(false)}
        onSubmit={({ newRatePct, effectiveDate, adjustmentMode, note, rateQuote }) => {
          const res = updateRate(loan.id, {
            newRatePct, effectiveDate, adjustmentMode, note, rateQuote,
          });
          if (!res.ok) {
            showDialog('Could not update rate', errorMessage(res.reason, res));
            return;
          }
          setRateModal(false);
          showToast('Rate updated', { variant: 'success', duration: 1500 });
        }}
      />

      {/* Pay at the end: pay interest, pay part back, close, or renew.
          Interest only: close (pay it all) or renew. */}
      {atEnd || interestOnly ? (
        <AtEndPayModal
          mode={atEndSheet}
          loan={loan}
          lent={lent}
          isGold={isGold}
          interestOnly={interestOnly}
          pledgeValue={pledge?.value ?? null}
          accounts={accounts}
          defaultAccountId={loan.disbursementAccountId}
          onClose={() => setAtEndSheet(null)}
          onSubmit={({ amount, date, note, accountId, repayByDate, statementInterest, renewal }) => {
            const mode = atEndSheet;
            if (renewal) {
              // The lender closes this loan and opens a new one.
              const res = renewLoan(loan.id, {
                date, accountId, note, repayByDate, ...renewal,
              });
              if (!res.ok) {
                showDialog('Could not renew', errorMessage(res.reason, res));
                return;
              }
              setAtEndSheet(null);
              setLoanId(res.loan.id);
              showToast(
                res.topUp > 0
                  ? `Renewed · ${formatMoney(res.topUp)} more came in`
                  : 'Renewed as a new loan',
                { variant: 'success', duration: 2000 },
              );
              return;
            }
            if (amount > 0) {
              const res = logEmi(loan.id, { amount, date, note, accountId, repayByDate, statementInterest });
              if (!res.ok) {
                showDialog('Could not save', errorMessage(res.reason, res));
                return;
              }
            } else if (repayByDate) {
              const res = updateLoan(loan.id, { repayByDate });
              if (!res.ok) {
                showDialog('Could not renew', errorMessage(res.reason, res));
                return;
              }
            }
            setAtEndSheet(null);
            showToast(
              mode === 'close' ? 'Loan closed' : mode === 'renew' ? 'Loan renewed' : 'Payment recorded',
              { variant: 'success', duration: 1600 },
            );
          }}
        />
      ) : null}

      {/* Edit modal */}
      <Modal visible={editModal} transparent animationType="slide" onRequestClose={() => setEditModal(false)}>
        <KeyboardSafeView withHeader={false}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setEditModal(false)} accessibilityRole="button" accessibilityLabel="Close" />
          <SafeAreaView style={styles.modalSheet}>
            <View style={styles.modalHandle} />
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Edit loan</Text>
              <TouchableOpacity onPress={() => setEditModal(false)} accessibilityRole="button" accessibilityLabel="Close edit loan">
                <Text style={styles.modalClose}>Done</Text>
              </TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
              {/* Escape hatch for setup typos. Deliberately styled as a
                  distinct warning card (not a normal button) so it's hard
                  to trigger by accident. Clicking closes Edit and opens
                  the dedicated FixSetupModal, which carries its own
                  confirmation flow. */}
              <TouchableOpacity
                onPress={() => { setEditModal(false); setFixSetupModal(true); }}
                activeOpacity={0.75}
                style={styles.fixSetupLink}
              >
                <View style={styles.fixSetupLinkTitleRow}>
                  <AppIcon name="wrench" size={14} color={themeColors.state.warningSurfaceText} strokeWidth={2.1} />
                  <Text style={styles.fixSetupLinkTitle}>Wrong principal, rate, or date?</Text>
                </View>
                <Text style={styles.fixSetupLinkSub}>
                  Fix a setup typo · rewrites the ledger anchor
                </Text>
              </TouchableOpacity>

              <LoanForm
                initialValues={loan}
                submitLabel="Save changes"
                onSubmit={handleEditSubmit}
                onCancel={() => setEditModal(false)}
                isEdit
              />
            </ScrollView>
          </SafeAreaView>
        </View>
        </KeyboardSafeView>
      </Modal>

      {/* Fix Setup modal — the "typo escape hatch" for the three ledger-
          anchor fields (principal, initial rate, disburse date). Separate
          from Edit because the semantics differ dramatically: this rewrites
          history rather than adding new events. Extra confirm step if the
          loan already has post-disburse activity. */}
      <FixSetupModal
        visible={fixSetupModal}
        loan={loan}
        onClose={() => setFixSetupModal(false)}
        onSubmit={handleFixSetupSubmit}
      />
    </SafeAreaView>
  );
}

// ---- small building blocks ----

function DetailRow({ label, value }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function ActionBtn({ label, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={styles.actionBtn}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={styles.actionLabel} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
    </TouchableOpacity>
  );
}

function StatTile({ label, value, valueColor, sub = null }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.statTile}>
      <Text style={styles.small}>{label}</Text>
      <Text style={[styles.statValue, valueColor && { color: valueColor }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {sub ? <Text style={styles.small} numberOfLines={2}>{sub}</Text> : null}
    </View>
  );
}

function PanelRow({ label, open, onPress, first = false }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <TouchableOpacity
      style={[styles.listRow, !first && styles.rowDivider]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={label}
    >
      <Text style={[styles.rowName, styles.rowGrow]}>{label}</Text>
      <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={themeColors.text.muted} />
    </TouchableOpacity>
  );
}

// Repaid ring: 96px circle with the percentage in the middle.
const RING_RADIUS = 26;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function LoanRing({ pct, closed }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <View style={styles.ring}>
      <Svg viewBox="0 0 64 64" width={96} height={96}>
        <Circle cx={32} cy={32} r={RING_RADIUS} fill="none" stroke={themeColors.bg.surfaceAlt} strokeWidth={7} />
        {pct > 0 ? (
          <Circle
            cx={32}
            cy={32}
            r={RING_RADIUS}
            fill="none"
            stroke={closed ? themeColors.text.muted : themeColors.accent.income}
            strokeWidth={7}
            strokeLinecap="round"
            strokeDasharray={`${(pct / 100) * RING_LENGTH} ${RING_LENGTH}`}
            transform="rotate(-90 32 32)"
          />
        ) : null}
      </Svg>
      <View style={styles.ringCenter}>
        <Text style={styles.ringPct}>{pct.toFixed(0)}%</Text>
        <Text style={styles.ringCaption}>repaid</Text>
      </View>
    </View>
  );
}

function EventRow({ event, first, accountLabel, historical, onDelete, interestOnly = false, atEnd = false, lent = false }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const baseMeta = EVENT_META[event.kind] ?? EVENT_META.emi;
  // Interest-only loans: a monthly payment is interest, a prepayment pays part back.
  // Pay at the end: a payment clears interest first, then the loan.
  const meta = atEnd && event.kind === 'emi'
    ? { ...baseMeta, label: event.principal > 0 ? (lent ? 'Got back' : 'Paid back') : (lent ? 'Interest received' : 'Interest paid') }
    : interestOnly && event.kind === 'emi'
    ? { ...baseMeta, label: lent ? 'Interest received' : 'Interest paid' }
    : interestOnly && event.kind === 'prepay'
      ? { ...baseMeta, label: lent ? 'Got part back' : 'Paid back part' }
      : baseMeta;
  const interestMove = interestOnly && (event.kind === 'prepay' || event.kind === 'rate_change')
    && event.oldEmi != null && event.newEmi != null && Math.round(event.oldEmi) !== Math.round(event.newEmi)
    ? `Interest ${formatMoney(Math.round(event.oldEmi))} → ${formatMoney(Math.round(event.newEmi))} a month`
    : null;
  const tint = eventTint(event.kind, themeColors);
  const isRate = event.kind === 'rate_change';

  // Second line: date, then what is most useful for this kind of event.
  const detail = isRate
    ? `From ${Number(event.oldRatePct)}%`
    : event.kind === 'closure' && event.note
      ? event.note
    : interestMove && event.kind === 'prepay'
      ? interestMove
      : event.kind === 'prepay' && event.adjustmentMode && !interestOnly
        ? adjustmentSummary(event)
        : accountLabel;
  const amountText = isRate
    ? `${Number(event.newRatePct)}%`
    : event.amount > 0 ? formatMoney(event.amount) : null;

  return (
    <View style={[styles.eventRow, !first && styles.rowDivider]}>
      <View style={[styles.tile, { backgroundColor: tint.soft }]}>
        <AppIcon name={meta.icon} size={20} color={tint.color} />
      </View>
      <View style={styles.rowCopy}>
        <Text style={styles.rowName}>{meta.label}</Text>
        <Text style={styles.small}>
          {formatDate(event.date)}{detail ? ` · ${detail}` : ''}
        </Text>
        {event.principal > 0 && event.interest > 0 ? (
          <Text style={styles.small}>
            {atEnd
              ? `Interest ${formatMoney(event.interest)} first, then ${formatMoney(event.principal)} of the loan`
              : `Principal ${formatMoney(event.principal)}, Interest ${formatMoney(event.interest)}`}
          </Text>
        ) : null}
        {isRate && !atEnd ? (
          <Text style={styles.small}>
            Outstanding at change: {formatMoney(event.outstandingAtChange)}
            {interestOnly
              ? (interestMove ? ` · ${interestMove}` : '')
              : adjustmentSummary(event) ? ` · ${adjustmentSummary(event)}` : ''}
            {event.approximated ? ' · approximated (flat rate)' : ''}
          </Text>
        ) : null}
        {event.note ? <Text style={styles.small}>{event.note}</Text> : null}
        {historical ? (
          <View style={styles.eventBadge}>
            <StatusBadge status="historical" />
          </View>
        ) : null}
      </View>
      <View style={styles.eventTrail}>
        {amountText ? <Text style={styles.eventAmount}>{amountText}</Text> : null}
        {event.kind !== 'disburse' ? (
          <TouchableOpacity onPress={onDelete} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Delete ${meta.label} event`}>
            <AppIcon name="x" size={14} color={themeColors.text.muted} strokeWidth={2.4} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

// Human sentence for the adjustment side-effect on a rate_change or
// adjusted-prepay event. E.g. "EMI unchanged — tenure 180 → 194 mos"
// or "Tenure unchanged — EMI ₹21,500 → ₹22,830".
function adjustmentSummary(event) {
  const mode = event.adjustmentMode;
  if (mode === 'keep_emi') {
    const oldT = Number(event.oldTenureRemaining) || 0;
    const newT = Number(event.newTenureRemaining) || 0;
    if (oldT === newT) return 'EMI unchanged';
    return `EMI unchanged  ·  tenure ${oldT} → ${newT} mos`;
  }
  if (mode === 'keep_tenure') {
    const oldE = Math.round(Number(event.oldEmi) || 0);
    const newE = Math.round(Number(event.newEmi) || 0);
    if (oldE === newE) return 'Tenure unchanged';
    return `Tenure unchanged  ·  EMI ${formatMoney(oldE)} → ${formatMoney(newE)}`;
  }
  return '';
}

// "in 7 months", "in 12 days", "3 days ago".
function untilText(date) {
  const today = new Date();
  const a = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const b = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((b - a) / 86400000);
  if (days < 0) return `${-days} day${days === -1 ? '' : 's'} ago`;
  if (days === 0) return 'today';
  if (days < 60) return `in ${days} day${days === 1 ? '' : 's'}`;
  return `in ${Math.round(days / 30.4)} months`;
}

// Pay at the end: one sheet for each way to pay.
//   interest  pay the interest built up so far (fixed amount)
//   part      pay any amount; interest so far is cleared first
//   close     pay everything (fixed amount); the loan closes
//   renew     pay the interest so far and set a new pay-back date
// Interest only loans use close and renew. The interest is counted from the
// last interest payment, and can be replaced by the figure on the statement.
function AtEndPayModal({
  mode, loan, lent, isGold, interestOnly = false, pledgeValue = null, accounts = [], defaultAccountId, onSubmit, onClose,
}) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const visible = mode != null;
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date());
  const [note, setNote] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const [newEnd, setNewEnd] = useState(null);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [stmtInterest, setStmtInterest] = useState('');
  // Renew: the new loan's amount and rate (empty = same as now).
  const [newAmount, setNewAmount] = useState('');
  const [newRate, setNewRate] = useState('');
  const fallbackAccountId = accounts[0]?.id ?? null;
  const [accountId, setAccountId] = useState(defaultAccountId ?? fallbackAccountId);

  useEffect(() => {
    if (!visible) return;
    setAmount('');
    setDate(new Date());
    setNote('');
    setStmtInterest('');
    setNewAmount('');
    setNewRate('');
    setShowPicker(false);
    setShowEndPicker(false);
    setAccountId(defaultAccountId ?? fallbackAccountId);
    // Renew: a new loan for the same term again, from the renewal day.
    const old = loan?.repayByDate ? new Date(loan.repayByDate) : null;
    const months = loan?.disburseDate && old
      ? Math.max(1, Math.round((old - new Date(loan.disburseDate)) / (30.4 * 86400000)))
      : 12;
    const from = new Date();
    setNewEnd(new Date(from.getFullYear(), from.getMonth() + months, from.getDate()));
  }, [visible, defaultAccountId, fallbackAccountId, loan?.repayByDate, loan?.disburseDate]);

  if (!loan) return null;
  // Owed on the chosen day (interest counts up to that day).
  const computed = interestOnly ? computeInterestOnlyDue(loan, date) : computePayAtEndDue(loan, date);
  // Interest only: the statement figure, when typed, replaces the estimate.
  const stmtTyped = stmtInterest.trim() === '' ? null : Number(stmtInterest);
  const stmtValid = stmtTyped != null && Number.isFinite(stmtTyped) && stmtTyped >= 0;
  const interestDue = interestOnly && stmtValid ? Math.round(stmtTyped * 100) / 100 : computed.interest;
  const due = { ...computed, interest: interestDue, total: Math.round((computed.principal + interestDue) * 100) / 100 };
  // Renew: a new loan of `renewTo`; less than owed means paying the gap now,
  // more means the extra comes in.
  const renewTyped = newAmount.trim() === '' ? null : Number(newAmount);
  const renewTo = renewTyped != null && Number.isFinite(renewTyped) && renewTyped > 0
    ? Math.round(renewTyped * 100) / 100
    : due.principal;
  const renewPaidDown = Math.max(0, Math.round((due.principal - renewTo) * 100) / 100);
  const renewTopUp = Math.max(0, Math.round((renewTo - due.principal) * 100) / 100);
  const renewLtv = pledgeValue > 0 ? (renewTo / pledgeValue) * 100 : null;
  const rateTyped = newRate.trim() === '' ? null : Number(newRate);
  const fixed = mode === 'close' ? due.total
    : mode === 'renew' ? Math.round((due.interest + renewPaidDown) * 100) / 100
      : mode === 'interest' ? due.interest : null;
  const typed = Number(amount);
  const paying = fixed != null ? fixed : (Number.isFinite(typed) ? typed : 0);
  const toInterest = Math.min(paying, due.interest);
  const toLoan = Math.max(0, Math.min(paying - toInterest, due.principal));
  const leftAfter = Math.max(0, due.principal - toLoan);

  const title = {
    interest: lent ? 'Interest received' : 'Pay interest',
    part: lent ? 'Got part back' : 'Pay back part',
    close: isGold && !lent ? 'Close and get gold back' : lent ? 'Got it all back' : 'Pay it all and close',
    renew: 'Renew the loan',
  }[mode] ?? '';

  const submit = () => {
    if (mode === 'part' && (!(typed > 0) || !Number.isFinite(typed))) {
      showDialog('Invalid amount', 'Enter a positive amount.');
      return;
    }
    if (mode === 'part' && typed > due.total + 0.5) {
      showDialog('Too much', `That is more than is owed. To close the loan, pay ${formatMoney(due.total)}.`);
      return;
    }
    if ((mode === 'interest') && !(due.interest > 0)) {
      showDialog('No interest yet', 'No interest has built up by this date.');
      return;
    }
    if (interestOnly && stmtTyped != null && !stmtValid) {
      showDialog('Interest from statement', 'Enter the interest as a number, or leave it empty.');
      return;
    }
    if ((paying > 0 || (mode === 'renew' && renewTopUp > 0)) && !accountId) {
      showDialog('Select account', 'Choose the account used for this payment.');
      return;
    }
    if (mode === 'renew' && !(newEnd > date)) {
      showDialog('New pay-back date', 'Pick a date after the renewal date.');
      return;
    }
    if (mode === 'renew' && renewTyped != null && !(renewTyped > 0 && Number.isFinite(renewTyped))) {
      showDialog('New loan amount', 'Enter the amount of the new loan, or leave it empty to keep it the same.');
      return;
    }
    if (mode === 'renew' && rateTyped != null && !(rateTyped >= 0 && rateTyped < 100)) {
      showDialog('Interest rate', 'Enter the rate as % a year, for example 8.95.');
      return;
    }
    onSubmit({
      amount: Math.round(paying * 100) / 100,
      date: date.toISOString(),
      note: note || '',
      accountId,
      repayByDate: mode === 'renew' ? newEnd.toISOString() : undefined,
      statementInterest: interestOnly && due.interest > 0 ? due.interest : undefined,
      renewal: mode === 'renew'
        ? { interest: due.interest, newPrincipal: renewTo, ratePct: rateTyped != null ? rateTyped : undefined }
        : undefined,
    });
  };

  const row = (label, value, strong = false) => (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, strong && styles.atEndStrong]}>{value}</Text>
    </View>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose} accessibilityRole="button">
              <Text style={styles.modalClose}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
            {mode === 'renew' ? (
              <Text style={styles.modalHint}>
                The lender closes this loan and opens a new one{isGold ? ' on the same gold' : ''}. You pay the interest so far; the new loan can be the same amount, more or less. This loan stays in your list as closed.
              </Text>
            ) : mode === 'part' ? (
              <Text style={styles.modalHint}>The interest so far is cleared first; the rest pays back the loan.</Text>
            ) : null}

            {fixed == null ? (
              <>
                <Text style={styles.modalLabel}>Amount</Text>
                <AmountCalculatorButton value={amount} onChangeText={setAmount}>
                  <TextInput
                    style={styles.modalInput}
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="decimal-pad"
                    placeholder={String(Math.round(due.total / 2))}
                    placeholderTextColor={themeColors.text.muted}
                    accessibilityLabel="Amount"
                    autoFocus
                  />
                </AmountCalculatorButton>
              </>
            ) : null}

            <View style={styles.atEndSummary}>
              {fixed != null ? row(
                mode === 'close' || (mode === 'renew' && renewPaidDown > 0) ? (lent ? 'Get' : 'Pay') : 'Interest to pay',
                formatMoney(fixed),
                true,
              ) : null}
              {row(
                interestOnly && computed.interestFrom ? `Interest since ${formatDate(computed.interestFrom)}` : 'Interest so far',
                formatMoney(due.interest),
              )}
              {row('Loan', formatMoney(due.principal))}
              {mode === 'part' && paying > 0 ? row('Still owed after', formatMoney(leftAfter), true) : null}
              {mode === 'renew' ? row('New loan', formatMoney(renewTo), true) : null}
              {mode === 'renew' && renewTopUp > 0 ? row(lent ? 'You give more' : 'Extra you get', formatMoney(renewTopUp)) : null}
              {mode === 'renew' && renewPaidDown > 0 ? row('Loan paid down', formatMoney(renewPaidDown)) : null}
              {mode === 'close' && isGold && !lent ? (
                <Text style={styles.modalHint}>The pledged gold is marked as yours again.</Text>
              ) : null}
            </View>

            {interestOnly ? (
              <>
                <Text style={styles.modalLabel}>Interest from statement (optional)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={stmtInterest}
                  onChangeText={setStmtInterest}
                  keyboardType="decimal-pad"
                  placeholder={String(computed.interest)}
                  placeholderTextColor={themeColors.text.muted}
                  accessibilityLabel="Interest from statement"
                />
                <Text style={styles.modalHint}>
                  Worked out day by day since the last interest you paid. If the {lent ? 'borrower' : 'bank'} charged a different figure, type it here.
                </Text>
              </>
            ) : null}

            {mode === 'renew' ? (
              <>
                <Text style={styles.modalLabel}>New loan amount</Text>
                <AmountCalculatorButton value={newAmount} onChangeText={setNewAmount}>
                  <TextInput
                    style={styles.modalInput}
                    value={newAmount}
                    onChangeText={setNewAmount}
                    keyboardType="decimal-pad"
                    placeholder={String(due.principal)}
                    placeholderTextColor={themeColors.text.muted}
                    accessibilityLabel="New loan amount"
                  />
                </AmountCalculatorButton>
                <Text style={[styles.modalHint, renewLtv != null && renewLtv > GOLD_LTV_LIMIT && styles.warnText]}>
                  {renewTopUp > 0
                    ? `${formatMoney(renewTopUp)} more than you owe now comes into the account below.`
                    : renewPaidDown > 0
                      ? `You pay ${formatMoney(renewPaidDown)} of the loan back now.`
                      : `Same as you owe now. Type a bigger amount if the ${isGold ? 'bank lends more on the gold' : 'lender gives more'}.`}
                  {renewLtv != null
                    ? ` That is ${Math.round(renewLtv)}% of the gold's value; lenders usually lend up to ${GOLD_LTV_LIMIT}%.`
                    : ''}
                </Text>

                <Text style={styles.modalLabel}>Interest rate (% a year)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={newRate}
                  onChangeText={setNewRate}
                  keyboardType="decimal-pad"
                  placeholder={loan.ratePct != null ? String(loan.ratePct) : 'e.g. 8.95'}
                  placeholderTextColor={themeColors.text.muted}
                  accessibilityLabel="Interest rate of the new loan"
                />

                <Text style={styles.modalLabel}>New pay back by</Text>
                <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowEndPicker(true); }} style={styles.modalDateBtn} accessibilityRole="button">
                  <Text style={styles.modalDateText}>{newEnd ? formatDate(newEnd.toISOString()) : '—'}</Text>
                  <Text style={styles.modalHint}>tap to change</Text>
                </TouchableOpacity>
                {showEndPicker && newEnd ? (
                  <DateTimePicker
                    value={newEnd}
                    mode="date"
                    minimumDate={date}
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(evt, selected) => {
                      if (Platform.OS !== 'ios') setShowEndPicker(false);
                      if (evt?.type === 'dismissed') return;
                      if (selected) setNewEnd(selected);
                    }}
                  />
                ) : null}
              </>
            ) : null}

            {paying > 0 || fixed == null || mode === 'renew' ? (
              <>
                <Text style={styles.modalLabel}>
                  {mode === 'renew' && renewTopUp > 0 && !(paying > 0) ? (lent ? 'Paid from account' : 'Received in account')
                    : lent ? 'Received in account' : 'Paid from account'}
                </Text>
                <RepaymentAccountPicker accounts={accounts} selectedId={accountId} onSelect={setAccountId} />
              </>
            ) : null}

            <Text style={styles.modalLabel}>Date</Text>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowPicker(true); }} style={styles.modalDateBtn} accessibilityRole="button">
              <Text style={styles.modalDateText}>{formatDate(date.toISOString())}</Text>
              <Text style={styles.modalHint}>tap to change</Text>
            </TouchableOpacity>
            {showPicker && (
              <DateTimePicker
                value={date}
                mode="date"
                minimumDate={new Date(loan.disburseDate)}
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={(evt, selected) => {
                  if (Platform.OS !== 'ios') setShowPicker(false);
                  if (evt?.type === 'dismissed') return;
                  if (selected) setDate(selected);
                }}
              />
            )}

            <Text style={styles.modalLabel}>Note (optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={note}
              onChangeText={setNote}
              placeholder="e.g. receipt number"
              placeholderTextColor={themeColors.text.muted}
            />

            <TouchableOpacity onPress={submit} activeOpacity={0.8} style={styles.modalSubmit} accessibilityRole="button">
              <Text style={styles.modalSubmitText}>
                {mode === 'close' ? `Pay ${formatMoney(due.total)} and close`
                  : mode === 'renew' ? (fixed > 0 ? `Pay ${formatMoney(fixed)} and renew` : 'Renew')
                    : mode === 'interest' ? `Pay ${formatMoney(due.interest)}`
                      : 'Save'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

// Reusable amount + date + note modal used for both Log EMI and Prepay.
function AmountModal({
  visible, title, submitLabel, placeholder, maxAmount, accounts = [],
  defaultAccountId, allowStatementInterest = false, onSubmit, onClose,
}) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date());
  const [note, setNote] = useState('');
  const [statementInterest, setStatementInterest] = useState('');
  const [showPicker, setShowPicker] = useState(false);
  const fallbackAccountId = accounts[0]?.id ?? null;
  const [accountId, setAccountId] = useState(defaultAccountId ?? fallbackAccountId);

  // Reset the form when the modal opens so stale values don't leak between
  // invocations. useEffect (not useMemo) because these are side effects —
  // calling setState during render is illegal.
  useEffect(() => {
    if (visible) {
      setAmount('');
      setDate(new Date());
      setNote('');
      setStatementInterest('');
      setShowPicker(false);
      setAccountId(defaultAccountId ?? fallbackAccountId);
    }
  }, [visible, defaultAccountId, fallbackAccountId]);

  const handleSubmit = () => {
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      showDialog('Invalid amount', 'Enter a positive amount.');
      return;
    }
    if (maxAmount != null && amt > maxAmount + 1e-6) {
      showDialog('Too much', `Amount can't exceed the current outstanding of ${formatMoney(maxAmount)}.`);
      return;
    }
    if (!accountId) {
      showDialog('Select account', 'Choose the account used to make this repayment.');
      return;
    }
    const statedInterest = allowStatementInterest && statementInterest.trim() !== ''
      ? Number(statementInterest)
      : null;
    if (statedInterest != null && (!isFinite(statedInterest) || statedInterest < 0 || statedInterest > amt)) {
      showDialog('Invalid interest', 'Statement interest must be between 0 and the amount paid.');
      return;
    }
    onSubmit({
      amount: amt,
      date: date.toISOString(),
      note,
      accountId,
      statementInterest: statedInterest,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{title}</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalLabel}>Amount</Text>
            <AmountCalculatorButton value={amount} onChangeText={setAmount}>
              <TextInput
                style={styles.modalInput}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder={placeholder || 'e.g. 21500'}
                placeholderTextColor={themeColors.text.muted}
                autoFocus
              />
            </AmountCalculatorButton>
            {maxAmount != null && (
              <Text style={styles.modalHint}>
                Max: {formatMoney(maxAmount)} (current outstanding)
              </Text>
            )}

            <Text style={styles.modalLabel}>Paid from account</Text>
            <RepaymentAccountPicker accounts={accounts} selectedId={accountId} onSelect={setAccountId} />

            <Text style={styles.modalLabel}>Date</Text>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowPicker(true); }} style={styles.modalDateBtn}>
              <Text style={styles.modalDateText}>{formatDate(date.toISOString())}</Text>
              <Text style={styles.modalHint}>tap to change</Text>
            </TouchableOpacity>
            {showPicker && (
              <DateTimePicker
                value={date}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={(evt, selected) => {
                  if (Platform.OS !== 'ios') setShowPicker(false);
                  if (evt?.type === 'dismissed') return;
                  if (selected) setDate(selected);
                }}
              />
            )}

            {allowStatementInterest && (
              <>
                <Text style={styles.modalLabel}>Interest from statement (optional)</Text>
                <TextInput
                  style={styles.modalInput}
                  value={statementInterest}
                  onChangeText={setStatementInterest}
                  keyboardType="decimal-pad"
                  placeholder="e.g. 20439.35"
                  placeholderTextColor={themeColors.text.muted}
                />
                <Text style={styles.modalHint}>
                  Enter the interest portion from your bank statement, paise included (e.g. 9862.73), to match it exactly. The rest of the payment is principal.
                </Text>
              </>
            )}

            <Text style={styles.modalLabel}>Note (optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={note}
              onChangeText={setNote}
              placeholder='e.g. via NEFT'
              placeholderTextColor={themeColors.text.muted}
            />

            <TouchableOpacity
              onPress={handleSubmit}
              activeOpacity={0.8}
              style={styles.modalSubmit}
            >
              <Text style={styles.modalSubmitText}>{submitLabel}</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

// Prepay modal — same body as AmountModal but with an adjustmentMode chip
// row so the user records whether the bank shortens tenure or reduces EMI.
function PrepayModal({ visible, maxAmount, defaultEmi, initialAmount, accounts = [], defaultAccountId, showInterestCreditDate = false, interestOnly = false, lent = false, ratePct = null, onSubmit, onClose }) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const [amount, setAmount] = useState('');
  const [date, setDate]     = useState(new Date());
  const [note, setNote]     = useState('');
  const [adjustmentMode, setAdjustmentMode] = useState('keep_emi');
  const [interestCreditDate, setInterestCreditDate] = useState(null);
  const [showPicker, setShowPicker] = useState(false);
  const [showCreditPicker, setShowCreditPicker] = useState(false);
  const fallbackAccountId = accounts[0]?.id ?? null;
  const [accountId, setAccountId] = useState(defaultAccountId ?? fallbackAccountId);
  // Interest only: the monthly interest from now on. Blank = same rate on
  // what is left; typed = what the lender asked for.
  const [newInterest, setNewInterest] = useState('');
  const amt = Number(amount) || 0;
  const leftAfter = Math.max(0, (Number(maxAmount) || 0) - amt);
  const suggestedInterest = interestOnly ? monthlyInterestOn(leftAfter, ratePct) : 0;

  useEffect(() => {
    if (visible) {
      setNewInterest('');
      setAmount(initialAmount ? String(Math.round(initialAmount)) : '');
      setDate(new Date());
      setNote(initialAmount ? 'Monthly tenure-reduction plan' : '');
      setAdjustmentMode('keep_emi'); // default matches most retail lender behaviour
      setInterestCreditDate(null);
      setShowPicker(false);
      setShowCreditPicker(false);
      setAccountId(defaultAccountId ?? fallbackAccountId);
    }
  }, [visible, initialAmount, defaultAccountId, fallbackAccountId]);

  const handleSubmit = () => {
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      showDialog('Invalid amount', 'Enter a positive amount.');
      return;
    }
    if (maxAmount != null && amt > maxAmount + 1e-6) {
      showDialog('Too much', `Amount can't exceed the current outstanding of ${formatMoney(maxAmount)}.`);
      return;
    }
    if (!accountId) {
      showDialog('Select account', 'Choose the account used to make this prepayment.');
      return;
    }
    const typedInterest = Number(newInterest);
    onSubmit({
      amount: amt,
      date: date.toISOString(),
      note,
      adjustmentMode,
      customEmi: interestOnly && newInterest !== '' && isFinite(typedInterest) && typedInterest > 0
        && Math.round(typedInterest) !== suggestedInterest ? typedInterest : null,
      accountId,
      interestCreditDate: interestCreditDate ? interestCreditDate.toISOString() : null,
    });
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>{interestOnly ? (lent ? 'Got part back' : 'Pay back part') : 'Log prepayment'}</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalLabel}>Amount</Text>
            <AmountCalculatorButton value={amount} onChangeText={setAmount}>
              <TextInput
                style={styles.modalInput}
                value={amount}
                onChangeText={setAmount}
                keyboardType="decimal-pad"
                placeholder="e.g. 100000"
                placeholderTextColor={themeColors.text.muted}
                autoFocus
              />
            </AmountCalculatorButton>
            {maxAmount != null && (
              <Text style={styles.modalHint}>
                Max: {formatMoney(maxAmount)} (current outstanding)
              </Text>
            )}

            <Text style={styles.modalLabel}>{lent ? 'Received in account' : 'Paid from account'}</Text>
            <RepaymentAccountPicker accounts={accounts} selectedId={accountId} onSelect={setAccountId} />

            {interestOnly ? (
              <>
                {amt > 0 ? (
                  <View style={styles.modalSummary}>
                    <Text style={styles.modalHint}>
                      Still owed: {formatMoney(maxAmount)} → {formatMoney(leftAfter)}
                    </Text>
                    <Text style={styles.modalHint}>
                      Monthly interest: {formatMoney(defaultEmi)} → {formatMoney(newInterest !== '' ? Number(newInterest) || 0 : suggestedInterest)}
                    </Text>
                  </View>
                ) : null}
                <Text style={styles.modalLabel}>New monthly interest</Text>
                <TextInput
                  style={styles.modalInput}
                  value={newInterest}
                  onChangeText={setNewInterest}
                  keyboardType="decimal-pad"
                  placeholder={String(suggestedInterest)}
                  placeholderTextColor={themeColors.text.muted}
                  accessibilityLabel="New monthly interest"
                />
                <Text style={styles.modalHint}>
                  Leave it empty for the same rate on what's left. Change it if the lender rounds it or asks for a different amount.
                </Text>
              </>
            ) : (
            <>
            <Text style={styles.modalLabel}>What did the bank do with the freed balance?</Text>
            <View style={styles.chipRow}>
              {LOAN_ADJUSTMENT_MODES.map((m) => {
                const selected = m.id === adjustmentMode;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setAdjustmentMode(m.id)}
                    activeOpacity={0.7}
                    style={[
                      styles.chip,
                      selected && styles.chipOn,
                    ]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.modalHint}>
              {adjustmentMode === 'keep_emi'
                ? `EMI stays at ${formatMoney(defaultEmi)} — tenure shortens.`
                : 'Tenure stays the same — EMI reduces.'}
            </Text>
            </>
            )}

            <Text style={styles.modalLabel}>Date</Text>
            <TouchableOpacity onPress={() => { Keyboard.dismiss(); setShowPicker(true); }} style={styles.modalDateBtn}>
              <Text style={styles.modalDateText}>{formatDate(date.toISOString())}</Text>
              <Text style={styles.modalHint}>tap to change</Text>
            </TouchableOpacity>
            {showPicker && (
              <DateTimePicker
                value={date}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={(evt, selected) => {
                  if (Platform.OS !== 'ios') setShowPicker(false);
                  if (evt?.type === 'dismissed') return;
                  if (selected) setDate(selected);
                }}
              />
            )}

            {showInterestCreditDate && (
              <>
                <Text style={styles.modalLabel}>Bank credit date (optional)</Text>
                <TouchableOpacity
                  onPress={() => { Keyboard.dismiss(); setShowCreditPicker(true); }}
                  style={styles.modalDateBtn}
                >
                  <Text style={styles.modalDateText}>
                    {interestCreditDate
                      ? formatDate(interestCreditDate.toISOString())
                      : 'Same as payment date + 1 day'}
                  </Text>
                  <Text style={styles.modalHint}>tap to set when SBI credited the prepay</Text>
                </TouchableOpacity>
                {showCreditPicker && (
                  <DateTimePicker
                    value={interestCreditDate || date}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(evt, selected) => {
                      if (Platform.OS !== 'ios') setShowCreditPicker(false);
                      if (evt?.type === 'dismissed') return;
                      if (selected) setInterestCreditDate(selected);
                    }}
                  />
                )}
              </>
            )}

            <Text style={styles.modalLabel}>Note (optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={note}
              onChangeText={setNote}
              placeholder='e.g. bonus'
              placeholderTextColor={themeColors.text.muted}
            />

            <TouchableOpacity
              onPress={handleSubmit}
              activeOpacity={0.8}
              style={styles.modalSubmit}
            >
              <Text style={styles.modalSubmitText}>{interestOnly ? 'Save' : 'Save prepayment'}</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

function RepaymentAccountPicker({ accounts, selectedId, onSelect }) {
  const styles = useThemedStyles(makeStyles);
  if (accounts.length === 0) return <Text style={styles.modalHint}>No accounts available. Add one in Settings first.</Text>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {accounts.map((account) => {
        const selected = account.id === selectedId;
        return (
          <TouchableOpacity key={account.id} onPress={() => onSelect(account.id)} style={[styles.chip, selected && styles.chipOn]}>
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{account.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

// RateChangeModal — new rate + effective date + adjustmentMode chip. Also
// shows a live preview of the resulting EMI / tenure so the user can see
// what they're committing before saving.
function RateChangeModal({
  visible, currentRate, currentEmi, currentTenure, interestOnly = false, atEnd = false, outstanding = 0,
  defaultUnit = 'pct_year', onSubmit, onClose,
}) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const [unit, setUnit]             = useState(defaultUnit);
  const [newRateStr, setNewRateStr] = useState('');
  const [date, setDate]             = useState(new Date());
  const [note, setNote]             = useState('');
  const [adjustmentMode, setAdjustmentMode] = useState('keep_tenure');
  const [showPicker, setShowPicker] = useState(false);
  // ₹ a month is the interest on what is owed today.
  const shownIn = (u, annual) => {
    const v = quoteFromAnnualRate(u, annual, outstanding);
    return Number.isFinite(v) ? formatRate(v, u === 'month_amount' || u === 'per_lakh' ? 0 : 4) : '';
  };

  useEffect(() => {
    if (visible) {
      setUnit(defaultUnit);
      setNewRateStr(currentRate != null ? shownIn(defaultUnit, Number(currentRate)) : '');
      setDate(new Date());
      setNote('');
      setAdjustmentMode('keep_tenure'); // banks usually change EMI, not tenure
    }
    // shownIn reads outstanding, which only matters when the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentRate, defaultUnit]);

  const changeUnit = (next) => {
    if (next === unit) return;
    const annual = annualRateFromQuote(unit, newRateStr, outstanding);
    setUnit(next);
    if (Number.isFinite(annual)) setNewRateStr(shownIn(next, annual));
  };

  const rateNumber = newRateStr === '' ? NaN : annualRateFromQuote(unit, newRateStr, outstanding);
  const rateChanged = isFinite(rateNumber) && Math.abs(rateNumber - Number(currentRate)) > 1e-6;
  const direction = rateChanged
    ? (rateNumber > Number(currentRate) ? 'up' : 'down')
    : null;

  const handleSubmit = () => {
    if (!isFinite(rateNumber) || rateNumber < 0) {
      showDialog('Invalid rate', 'Enter a non-negative percentage.');
      return;
    }
    if (!rateChanged) {
      showDialog('No change', 'The new rate matches the current rate.');
      return;
    }
    onSubmit({
      newRatePct: rateNumber,
      effectiveDate: date.toISOString(),
      adjustmentMode,
      note,
      rateQuote: { unit, value: Number(newRateStr) },
    });
  };
  const views = isFinite(rateNumber) ? rateViews(rateNumber, 0, formatMoney) : null;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Update interest rate</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
            <Text style={styles.modalHint}>
              Current rate: {currentRate != null ? `${formatRate(Number(currentRate))}% a year` : '—'}
              {'  ·  '}
              {interestOnly ? 'Interest' : 'EMI'} {formatMoney(currentEmi)}
              {interestOnly ? ' a month' : `  ·  ${currentTenure} mos remaining`}
            </Text>

            <Text style={styles.modalLabel}>New interest: how did the lender say it?</Text>
            <View style={styles.chipRow}>
              {RATE_UNITS.map((u) => {
                const selected = u.id === unit;
                return (
                  <TouchableOpacity
                    key={u.id}
                    onPress={() => changeUnit(u.id)}
                    activeOpacity={0.7}
                    style={[styles.chip, selected && styles.chipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{u.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput
              style={styles.modalInput}
              value={newRateStr}
              onChangeText={setNewRateStr}
              keyboardType="decimal-pad"
              placeholder={unit === 'month_amount' ? 'e.g. 6000' : unit === 'per_lakh' ? 'e.g. 2000' : unit === 'pct_month' ? 'e.g. 2' : 'e.g. 9.25'}
              placeholderTextColor={themeColors.text.muted}
              autoFocus
              accessibilityLabel={`New interest, ${RATE_UNITS.find((u) => u.id === unit)?.label}`}
            />
            {views ? (
              <Text style={styles.modalHint}>= {views.text}</Text>
            ) : null}
            {direction && (
              <Text style={styles.modalHint}>
                Rate {direction === 'up' ? '↑ increased' : '↓ decreased'} by{' '}
                {Math.abs(rateNumber - Number(currentRate)).toFixed(2)}% a year
              </Text>
            )}

            {interestOnly ? (
              rateChanged ? (
                <Text style={styles.modalHint}>
                  Monthly interest: {formatMoney(currentEmi)} → {formatMoney(monthlyInterestOn(outstanding, rateNumber))}
                </Text>
              ) : null
            ) : (
            <>
            <Text style={styles.modalLabel}>What did the bank keep constant?</Text>
            <View style={styles.chipRow}>
              {LOAN_ADJUSTMENT_MODES.map((m) => {
                const selected = m.id === adjustmentMode;
                return (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setAdjustmentMode(m.id)}
                    activeOpacity={0.7}
                    style={[
                      styles.chip,
                      selected && styles.chipOn,
                    ]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.modalHint}>
              {adjustmentMode === 'keep_emi'
                ? `EMI stays at ${formatMoney(currentEmi)} — tenure will ${direction === 'up' ? 'extend' : (direction === 'down' ? 'shorten' : 'change')}.`
                : `Tenure stays at ${currentTenure} months — EMI will ${direction === 'up' ? 'increase' : (direction === 'down' ? 'decrease' : 'change')}.`}
            </Text>
            </>
            )}

            <Text style={styles.modalLabel}>Effective from</Text>
            <TouchableOpacity onPress={() => setShowPicker(true)} style={styles.modalDateBtn}>
              <Text style={styles.modalDateText}>{formatDate(date.toISOString())}</Text>
              <Text style={styles.modalHint}>tap to change</Text>
            </TouchableOpacity>
            {showPicker && (
              <DateTimePicker
                value={date}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={(evt, selected) => {
                  if (Platform.OS !== 'ios') setShowPicker(false);
                  if (evt?.type === 'dismissed') return;
                  if (selected) setDate(selected);
                }}
              />
            )}

            <Text style={styles.modalLabel}>Note (optional)</Text>
            <TextInput
              style={styles.modalInput}
              value={note}
              onChangeText={setNote}
              placeholder='e.g. RBI repo rate hike'
              placeholderTextColor={themeColors.text.muted}
            />

            <TouchableOpacity
              onPress={handleSubmit}
              activeOpacity={0.8}
              style={styles.modalSubmit}
            >
              <Text style={styles.modalSubmitText}>Save rate change</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

// FixSetupModal — the "typo escape hatch". Lets the user overwrite the
// three ledger-anchor fields (principal, initial rate, disburse date) that
// are locked in normal Edit. Not a normal flow — reserved for correcting
// data-entry mistakes made when the loan was first created.
//
// UX beats:
//   * Always shows a warning banner explaining what this does.
//   * If the loan already has non-disburse events (EMIs, prepays, rate
//     changes), shows a stronger banner + event count, and warns that the
//     current outstanding will be recomputed from those events against the
//     corrected initial terms.
//   * Requires an extra confirm tap ("Yes, correct the setup") before we
//     actually dispatch — because the earlier "big red button" pattern gets
//     tapped-through too easily.
function FixSetupModal({ visible, loan, onClose, onSubmit }) {
  const themeColors = useThemeColors();
  const styles = useThemedStyles(makeStyles);
  const [principal, setPrincipal] = useState('');
  const [ratePct, setRatePct]     = useState('');
  const [date, setDate]           = useState(new Date());
  const [showPicker, setShowPicker] = useState(false);

  // Prime the inputs from the loan's current values every time the modal
  // opens. useEffect (not useMemo) — this is a side effect on `visible`.
  useEffect(() => {
    if (visible && loan) {
      // The INITIAL rate lives on the disburse event; if it's missing (very
      // old loans created before we started snapshotting) fall back to the
      // loan's top-level ratePct.
      const disbEvt = loan.events?.find((e) => e.kind === 'disburse');
      const initRate = disbEvt?.initialRatePct != null ? disbEvt.initialRatePct : loan.ratePct;
      setPrincipal(String(loan.principal ?? ''));
      setRatePct(String(initRate ?? ''));
      setDate(loan.disburseDate ? new Date(loan.disburseDate) : new Date());
    }
  }, [visible, loan]);

  if (!loan) return null;

  const nonDisburseEvents = (loan.events ?? []).filter((e) => e.kind !== 'disburse');
  const hasHistory        = nonDisburseEvents.length > 0;
  const hasRateChange     = nonDisburseEvents.some((e) => e.kind === 'rate_change');

  const handleSubmit = () => {
    const P = Number(principal);
    if (!isFinite(P) || P <= 0) {
      showDialog('Invalid principal', 'Enter a positive amount.');
      return;
    }
    const R = Number(ratePct);
    if (!isFinite(R) || R < 0) {
      showDialog('Invalid rate', 'Enter a non-negative percentage.');
      return;
    }
    const iso = date.toISOString();

    // Confirm step scales with blast radius: benign for a brand-new loan,
    // scary for one with a full ledger.
    const confirmTitle = 'Correct the loan setup?';
    const confirmBody = hasHistory
      ? `This loan has ${nonDisburseEvents.length} recorded event${nonDisburseEvents.length === 1 ? '' : 's'}. `
        + `The current outstanding will be recomputed from those events against the new initial terms. `
        + (hasRateChange
            ? 'The current rate (after your rate change) will be preserved. '
            : '')
        + 'Continue?'
      : 'The loan will be updated in place with no other side effects.';

    showDialog(confirmTitle, confirmBody, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: hasHistory ? 'Yes, correct the setup' : 'Correct',
        style: hasHistory ? 'destructive' : 'default',
        onPress: () => onSubmit({ principal: P, ratePct: R, disburseDate: iso }),
      },
    ]);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <SafeAreaView style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>Fix loan setup</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.modalClose}>Cancel</Text>
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ padding: spacing.xl }} keyboardShouldPersistTaps="handled">
            {/* Always-on warning — makes the semantic difference from Edit
                explicit. Amber not red because this is legitimate for
                typo correction; the destructive step comes at confirm. */}
            <View style={styles.fixWarnBanner}>
              <Text style={styles.fixWarnTitle}>Correcting a data-entry mistake?</Text>
              <Text style={styles.fixWarnBody}>
                This rewrites the loan's original terms — principal, initial rate,
                and disburse date. Use it ONLY to correct typos from when the loan
                was created.{'\n\n'}
                For real events (rate hike, prepayment, EMI paid), use the buttons
                on the loan screen instead — those preserve the audit trail.
              </Text>
            </View>

            {hasHistory && (
              <View style={styles.fixWarnBannerStrong}>
                <View style={styles.fixWarnTitleRow}>
                  <AppIcon name="alert-triangle" size={14} color={themeColors.state.errorText} strokeWidth={2.2} />
                  <Text style={styles.fixWarnTitleStrong}>
                    This loan has {nonDisburseEvents.length} recorded event
                    {nonDisburseEvents.length === 1 ? '' : 's'}
                  </Text>
                </View>
                <Text style={styles.fixWarnBody}>
                  {hasRateChange
                    ? 'The current rate (after your rate-change history) will be preserved. Only the initial rate on the disburse anchor is overwritten.'
                    : 'The current outstanding will be re-derived from every past EMI / prepayment against the new initial terms.'}
                </Text>
              </View>
            )}

            <Text style={styles.modalLabel}>Principal (as originally disbursed)</Text>
            <TextInput
              style={styles.modalInput}
              value={principal}
              onChangeText={setPrincipal}
              keyboardType="decimal-pad"
              placeholder='e.g. 2500000'
              placeholderTextColor={themeColors.text.muted}
            />

            <Text style={styles.modalLabel}>Initial interest rate (% p.a.)</Text>
            <TextInput
              style={styles.modalInput}
              value={ratePct}
              onChangeText={setRatePct}
              keyboardType="decimal-pad"
              placeholder='e.g. 8.35'
              placeholderTextColor={themeColors.text.muted}
            />
            {hasRateChange && (
              <Text style={styles.modalHint}>
                Your rate-change history is kept. This only fixes the STARTING rate.
              </Text>
            )}

            <Text style={styles.modalLabel}>Disburse date</Text>
            <TouchableOpacity onPress={() => setShowPicker(true)} style={styles.modalDateBtn}>
              <Text style={styles.modalDateText}>{formatDate(date.toISOString())}</Text>
              <Text style={styles.modalHint}>tap to change</Text>
            </TouchableOpacity>
            {showPicker && (
              <DateTimePicker
                value={date}
                mode="date"
                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                onChange={(evt, selected) => {
                  if (Platform.OS !== 'ios') setShowPicker(false);
                  if (evt?.type === 'dismissed') return;
                  if (selected) setDate(selected);
                }}
              />
            )}
            {hasHistory && (
              <Text style={styles.modalHint}>
                Must be on or before your earliest EMI / prepayment / rate change.
              </Text>
            )}

            <TouchableOpacity
              onPress={handleSubmit}
              activeOpacity={0.8}
              style={[styles.modalSubmit, styles.modalSubmitDanger]}
            >
              <Text style={styles.modalSubmitText}>Apply correction</Text>
            </TouchableOpacity>
          </ScrollView>
        </SafeAreaView>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

// Shape the "Open in Calc" payload. We pass the loan's CURRENT outstanding
// (not the original principal) + current remaining tenure + current rate,
// so the calculator's forward-looking analyses (prepay, rate change what-if,
// balance transfer) start from where the loan actually is today. Loans that
// have had rate changes / prepayments are analyzed as a fresh loan-from-now
// with the current terms — reconstructing the full historical amortization
// inside the calc is out of scope for MVP.
function buildCalcSeed(loan) {
  const outstanding = Number(loan.currentOutstanding) || 0;
  // For closed loans, fall back to the original principal so the user can
  // still explore "what would this have looked like" scenarios.
  const amount = outstanding > 0 ? outstanding : Number(loan.principal) || 0;
  return {
    loanId:       loan.id,
    loanName:     loan.name,
    loanKind:     loan.kind,
    isFromClosed: outstanding <= 0,
    amount,
    ratePct:      loan.ratePct,
    tenureMonths: loan.tenureMonths,
    method:       loan.method,
    // Diagnostic-only extras (currently unused by the calc but preserved
    // in case a later "history" section wants them):
    originalPrincipal: loan.principal,
    disburseDate:      loan.disburseDate,
  };
}

function errorMessage(reason, result) {
  return {
    invalid_amount:      'Enter a positive amount.',
    invalid_principal:   'Principal must be positive.',
    invalid_name:        'Give the loan a name.',
    invalid_rate:        'Enter a valid non-negative rate.',
    invalid_date:        'The disburse date must be on or before every recorded EMI / prepayment / rate-change event.',
    account_currency_mismatch: accountCurrencyMismatchMessage(result),
    principal_credit_account_required: 'Choose the account that received the loan principal.',
    principal_credit_before_account_opening: 'The loan date is before this account’s opening-balance date. Change the loan date, choose another account, or select “No, keep it as loan-only” to avoid counting money twice.',
    principal_credit_liability_failed: 'The loan liability could not be created, so the account was not credited.',
    principal_credit_transfer_failed: 'The loan could not be credited to the selected account. No loan was created; please try again.',
    loan_already_closed: 'This loan is already closed.',
    over_prepay:         'Prepayment exceeds the current outstanding.',
    not_found:           'Loan not found.',
    event_not_found:     'Event not found.',
    cannot_delete_disburse: 'You cannot delete the initial disbursement event.',
    loan_closed:         'This loan is already closed.',
    before_disburse:     'The date cannot be before the loan was disbursed.',
    amount_exceeds_balance: `That is more than is owed. The most you can pay on this date is ${formatMoney(result?.maxPayable ?? 0)} (what is outstanding plus that day's interest). To pay a lump sum off early, log it as a prepayment.`,
    over_repay:          'The linked Net Worth liability is lower than this payment. Correct or restore it in Net Worth, then try again.',
    linked_not_found:    'The linked Net Worth liability for this loan was deleted, so the payment could not be applied. Recreate it in Net Worth or re-add the loan.',
    transfer_failed:     'The payment could not be applied to your account, so nothing was recorded.',
    direction_locked:    'The loan type and direction cannot be changed after creation. Delete the loan and add it again.',
    adjusted_terms_locked: 'EMI and tenure have been adjusted by a rate change or prepayment, so they cannot be edited directly. Delete that event first, or use Fix loan setup.',
  }[reason] ?? 'Something went wrong.';
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingTop: 4, paddingBottom: 40, gap: 16 },

  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  sectionGap: { marginBottom: 8 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 18,
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  heroCopy: { flex: 1, minWidth: 0 },
  heroOutstandingValue: { ...moneyText.hero, fontSize: 30, fontWeight: '800', letterSpacing: -0.9, color: c.text.primary },
  ring: { width: 96, height: 96 },
  ringCenter: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  ringPct: { fontSize: 20, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  ringCaption: { fontSize: 11, color: c.text.muted },

  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statTile: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 0,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  statValue: { fontSize: 17, fontWeight: '700', color: c.text.primary, marginTop: 2 },

  nextCard: {
    padding: 16,
    gap: 12,
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  nextHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  nextAmount: { fontSize: 16, fontWeight: '800', color: c.text.primary },
  splitBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  splitPrincipal: { backgroundColor: c.accent.income },
  splitInterest: { backgroundColor: c.accent.expense },
  splitLegend: { flexDirection: 'row', justifyContent: 'space-between' },
  splitPrincipalText: { fontWeight: '700', color: c.accent.income },
  splitInterestText: { fontWeight: '700', color: c.accent.expense },
  actionsRow: { flexDirection: 'row', gap: 10 },
  pledgeHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ltvBar: { height: 10, borderRadius: 5, backgroundColor: c.bg.surfaceAlt, overflow: 'visible' },
  ltvFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 5, backgroundColor: c.accent.income },
  ltvNear: { backgroundColor: c.accent.warning },
  ltvHigh: { backgroundColor: c.accent.expense },
  ltvMark: { position: 'absolute', top: -3, bottom: -3, width: 2, marginLeft: -1, backgroundColor: c.text.primary },
  warnText: { color: c.accent.warningText },
  atEndSummary: { marginTop: 12, gap: 2 },
  atEndStrong: { fontWeight: '800' },
  actionBtn: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: 6,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surfaceAlt,
  },
  actionLabel: { fontSize: 14, fontWeight: '700', color: c.text.primary },

  plannerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  rowGrow: { flex: 1, minWidth: 0 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  linkText: { flex: 1, textAlign: 'center', fontSize: 14, fontWeight: '700', color: c.accent.primary },
  deleteText: { color: c.accent.expense },

  listCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  historyNote: { marginTop: 8, paddingHorizontal: 4 },
  panelBody: { paddingHorizontal: 14, paddingBottom: 14 },

  eventRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  eventBadge: { alignSelf: 'flex-start', marginTop: 4 },
  eventTrail: { alignItems: 'flex-end', gap: 8 },
  eventAmount: { fontSize: 15, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },

  cardTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 4 },
  detailRow: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'flex-start',   // long values wrap without pushing the label
    paddingVertical: 6,
    gap: spacing.md,            // guarantee breathing room between label + value
  },
  // Label sits on the left at its natural width — no shrinking or
  // wrapping, so short labels like "Principal" stay one line.
  detailLabel: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
    flexShrink: 0,
    maxWidth: '60%',
  },
  // Value takes whatever's left and right-aligns. Without flex + text-
  // align:right, a long value like the "Current schedule" string
  // ("₹34,713 / month · reducing · 8.00% p.a. · 240 months") overflows
  // its cell and misaligns with adjacent rows.
  detailValue: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.primary,
    fontWeight: '600',
    flex: 1,
    textAlign: 'right',
  },
  plannerActions: { marginTop: 14, gap: 10 },
  plannerPauseBtn: { alignItems: 'center', paddingVertical: 5 },
  plannerPauseText: { color: c.text.secondary, fontSize: 13, fontWeight: '700' },
  plannerScheduleTitle: { marginTop: 16, marginBottom: 2 },
  plannerScheduleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border.subtle,
  },
  plannerScheduleLabel: { color: c.text.secondary, fontSize: 12.5, fontWeight: '600' },
  plannerScheduleValue: { color: c.state.warningSurfaceText, fontSize: 13, fontWeight: '700' },

  notFound: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  notFoundTitle: { fontSize: 16, fontWeight: '700', color: c.text.primary },
  notFoundBtn: { marginTop: spacing.md, padding: spacing.md },
  notFoundBtnText: { color: c.accent.primary, fontWeight: '700' },

  // Modal shell — mirrors TransfersScreen's edit modal for consistency.
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  modalSheet: {
    backgroundColor: c.bg.canvas,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    maxHeight: '92%', overflow: 'hidden',
  },
  modalHandle: {
    width: 40, height: 4, borderRadius: 2,
    backgroundColor: c.border.subtle, alignSelf: 'center', marginTop: 10,
  },
  modalHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
  },
  modalTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  modalClose: { color: c.accent.primary, fontWeight: '700', fontSize: 14 },
  modalLabel: {
    fontSize: 12.5, fontWeight: '600', color: c.text.muted,
    marginTop: 14, marginBottom: 6,
  },
  modalInput: {
    backgroundColor: c.bg.surface, borderRadius: 14,
    paddingHorizontal: 14, minHeight: 50,
    fontSize: 16, fontWeight: '600', color: c.text.primary,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  modalHint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 4 },
  modalSummary: { marginTop: 12, padding: 12, borderRadius: 12, backgroundColor: c.bg.surfaceAlt, gap: 2 },
  modalDateBtn: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    backgroundColor: c.bg.surface, borderRadius: 14,
    paddingHorizontal: 14, minHeight: 50, paddingVertical: 8, gap: 8,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  modalDateText: { fontSize: 16, fontWeight: '600', color: c.text.primary },
  modalSubmit: {
    marginTop: spacing.xl, minHeight: 54, borderRadius: 16,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
  modalSubmitDanger: { backgroundColor: c.accent.expense },
  modalSubmitText: { color: c.text.inverse, fontWeight: '800', fontSize: 15.5 },

  // Chip row for the adjustmentMode picker on Prepay + RateChange modals.
  chipRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 4 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.pill,
    backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle,
  },
  chipOn: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },

  // "Fix setup" entry point inside the Edit modal — muted amber so it
  // looks like a warning, not a normal call-to-action.
  fixSetupLink: {
    backgroundColor: c.state.warningSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: c.accent.warning,
    padding: spacing.md,
    marginBottom: spacing.xl,
  },
  fixSetupLinkTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fixSetupLinkTitle: { fontSize: 14, fontWeight: '700', color: c.state.warningSurfaceText },
  fixSetupLinkSub:   { fontSize: 12, color: c.state.warningSurfaceText, marginTop: 2 },

  // Warning banners inside FixSetupModal — the always-on amber one and
  // the stronger red-tinted one when the loan has post-disburse events.
  fixWarnBanner: {
    backgroundColor: c.state.warningSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: c.accent.warning,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  fixWarnTitle: { fontSize: 14, fontWeight: '700', color: c.state.warningSurfaceText, marginBottom: 4 },
  fixWarnBody:  { fontSize: 12, color: c.state.warningSurfaceText, lineHeight: 17 },
  fixWarnBannerStrong: {
    backgroundColor: c.state.errorSurface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: c.accent.expense,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  fixWarnTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  fixWarnTitleStrong: { fontSize: 14, fontWeight: '700', color: c.state.errorText, flexShrink: 1 },
});
