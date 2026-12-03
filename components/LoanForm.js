// ----------------------------------------------------------------------------
// LoanForm — add / edit a single Loan.
//
// Deliberately compact — the loan schema has a lot of optional fields, but
// only kind + name + principal are required. Rate / tenure / EMI / EMI-day
// are recommended (they unlock EMI logging and payoff projection), but the
// form doesn't force them so users can create a "quick" loan record and
// fill in the details later.
//
// Visual style mirrors RecurringForm — same chip / input / date-picker
// patterns so the form feels native to the app.
//
// Props:
//   initialValues                { kind, name, lenderName, direction,
//                                  principal, ratePct, method, tenureMonths,
//                                  emiAmount, emiDayOfMonth,
//                                  firstInterestPeriod, firstInterestBasis,
//                                  disburseDate, disbursementAccountId, ... }
//   submitLabel                  e.g. "Add loan" / "Save changes"
//   onSubmit(values)             validated payload for addLoan/updateLoan
//   onCancel()                   optional
//   isEdit                       true when editing (locks structural fields)
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AppButton from './AppButton';
import AppIcon from './AppIcon';
import SegmentedControl from './SegmentedControl';
import { AccountSelectField, CurrencyField, DateSelectField, MoreOptions } from './FormFields';
import { useLoans } from '../contexts/LoansContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import {
  LOAN_METHODS,
  computeEmiAmount,
  computeFirstEmiSplit,
  defaultRepayByDate,
  enumerateEmiDueDates,
  firstScheduledEmiDate,
  getLoanCurrency,
  interestProfileDescription,
  resolveInterestProfile,
  simpleInterestBetween,
  splitPrincipalInterestAtDate,
} from '../lib/loans';
import { currencyMeta, formatMoneyDisplay } from '../lib/currency';
import {
  RATE_UNITS, annualRateFromQuote, formatRate, quoteFromAnnualRate, rateViews, ratesFromPayment,
} from '../lib/loanRates';
import { isOnOrAfterAccountOpeningDate } from '../lib/accountBalances';
import { GOLD_LTV_LIMIT, estimateGoldValue, goldAssets, pledgeSummary } from '../lib/goldPledge';
import { METAL_PURITY } from '../lib/metalRates';
import { moneyText, formInput, radii } from '../lib/theme';
import { StatusBadge } from './UiPrimitives';
import { showDialog } from '../lib/dialog';

// Loans are tracked to the paisa (see lib/loans.js), so amounts here always
// show their exact decimals — formatMoneyDisplay's `exact` mode just drops a
// redundant ".00" on whole amounts, it never rounds away real paise.
function formatMoney(n) {
  return formatMoneyDisplay(n, getLoanCurrency(), { exact: true });
}

const DIRECTIONS = [
  { id: 'owed_by_me', label: 'I owe (borrower)' },
  { id: 'owed_to_me', label: 'Owed to me (lender)' },
];

const INFORMAL_KIND_IDS = new Set(['informal_lend', 'informal_borrow']);
const LOAN_PATHS = [
  { key: 'bank', label: 'Bank or EMI' },
  { key: 'person', label: 'Between people' },
];

const FIRST_INTEREST_PERIODS = [
  { id: 'monthly', label: 'Standard monthly' },
  { id: 'month_end', label: 'Until month-end' },
  { id: 'emi_date', label: 'Until first EMI date' },
];

const FIRST_INTEREST_BASES = [360, 365];
const FIRST_INTEREST_ROUNDING = [
  { id: 'nearest', label: 'Nearest rupee' },
  { id: 'up', label: 'Round up' },
];

export default function LoanForm({
  initialValues,
  submitLabel = 'Add loan',
  onSubmit,
  onCancel,
  isEdit = false,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { accounts, accountGroups } = useSettings();
  const { loanKinds, findLoanKind, addCustomLoanKind } = useLoans();

  const [kind, setKind] = useState(initialValues?.kind ?? 'personal');
  const [loanPath, setLoanPath] = useState(
    INFORMAL_KIND_IDS.has(initialValues?.kind) ? 'person' : 'bank',
  );
  const [addingCustomKind, setAddingCustomKind] = useState(false);
  const [customKindLabel, setCustomKindLabel] = useState('');
  const kindMeta = findLoanKind(kind);

  const [name, setName]           = useState(initialValues?.name ?? '');
  const [lenderName, setLenderName] = useState(initialValues?.lenderName ?? '');
  const [direction, setDirection] = useState(
    initialValues?.direction ?? kindMeta?.defaultDirection ?? 'owed_by_me',
  );
  const [principal, setPrincipal] = useState(
    initialValues?.principal != null ? String(initialValues.principal) : '',
  );
  const [method, setMethod] = useState(
    initialValues?.method ?? kindMeta?.defaultMethod ?? 'reducing',
  );
  const interestOnly = method === 'interest_only';
  // Pay at the end: nothing monthly; interest adds up until the loan is closed.
  const payAtEnd = method === 'pay_at_end';
  // Neither has a fixed-months EMI.
  const noEmi = interestOnly || payAtEnd;
  // Interest is typed the way the lender said it (lib/loanRates.js); the
  // loan stores the yearly rate worked out from it.
  const [rateUnit, setRateUnit] = useState(
    initialValues?.rateQuote?.unit
      ?? (initialValues?.method === 'interest_only' ? 'month_amount' : 'pct_year'),
  );
  const [rateValue, setRateValue] = useState(() => {
    if (initialValues?.ratePct == null) return '';
    // Show the loan's rate in the unit it was quoted in (₹ a month on the
    // amount borrowed), worked out from the stored yearly rate.
    const unit = initialValues?.rateQuote?.unit;
    if (!unit || unit === 'pct_year') return String(initialValues.ratePct);
    const v = quoteFromAnnualRate(unit, initialValues.ratePct, initialValues.principal);
    return Number.isFinite(v) ? formatRate(v, unit === 'month_amount' || unit === 'per_lakh' ? 0 : 4) : String(initialValues.ratePct);
  });
  // Fixed-months loans: do you know the rate, or only the monthly payment?
  // With the payment, the form works the rate out (lib/loanRates.js).
  const [knownBy, setKnownBy] = useState('rate');
  const [repayByDate, setRepayByDate] = useState(
    initialValues?.repayByDate ? new Date(initialValues.repayByDate) : null,
  );
  // New gold loans start with "pay back by" set to the usual term from the
  // date taken (lib/loans.js defaultRepayByDate). It follows that date until
  // the user picks or clears a date themselves.
  const [repayByAuto, setRepayByAuto] = useState(
    !isEdit && !initialValues?.repayByDate && Boolean(kindMeta?.defaultTermMonths),
  );
  const pickRepayBy = (d) => { setRepayByAuto(false); setRepayByDate(d); };
  // The yearly rate as a string ('' when blank), as the rest of the form uses it.
  const ratePct = useMemo(() => {
    if (!isEdit && knownBy === 'payment' && method !== 'interest_only' && method !== 'pay_at_end') return '';
    if (rateValue.trim() === '') return '';
    const annual = annualRateFromQuote(rateUnit, rateValue, principal);
    return Number.isFinite(annual) ? String(annual) : 'NaN';
  }, [rateValue, rateUnit, principal, knownBy, method, isEdit]);
  const changeRateUnit = (nextUnit) => {
    if (isEdit || nextUnit === rateUnit) return;
    // Keep the same rate, shown in the new unit.
    const annual = ratePct === '' ? NaN : Number(ratePct);
    const next = Number.isFinite(annual) ? quoteFromAnnualRate(nextUnit, annual, principal) : NaN;
    setRateUnit(nextUnit);
    if (Number.isFinite(next)) setRateValue(formatRate(next, nextUnit === 'month_amount' || nextUnit === 'per_lakh' ? 0 : 4));
  };
  const changeMethod = (nextMethod) => {
    setMethod(nextMethod);
    // Private lenders say "₹7,500 a month"; start interest-only loans there.
    if (!isEdit && nextMethod === 'interest_only' && rateValue.trim() === '') setRateUnit('month_amount');
  };

  const [tenureMonths, setTenureMonths] = useState(
    initialValues?.tenureMonths ? String(initialValues.tenureMonths) : '',
  );
  const [emiAmount, setEmiAmount] = useState(
    initialValues?.emiAmount ? String(initialValues.emiAmount) : '',
  );
  const [firstEmiAmount, setFirstEmiAmount] = useState(
    initialValues?.firstEmiAmount ? String(initialValues.firstEmiAmount) : '',
  );
  const [firstInterestPeriod, setFirstInterestPeriod] = useState(
    initialValues?.firstInterestPeriod ?? 'month_end',
  );
  const [firstInterestBasis, setFirstInterestBasis] = useState(
    Number(initialValues?.firstInterestBasis) === 360 ? 360 : 365,
  );
  const [firstInterestRounding, setFirstInterestRounding] = useState(
    initialValues?.firstInterestRounding === 'up' ? 'up' : 'nearest',
  );
  const [emiDayOfMonth, setEmiDayOfMonth] = useState(
    String(initialValues?.emiDayOfMonth ?? 1),
  );
  const [disburseDate, setDisburseDate] = useState(
    initialValues?.disburseDate ? new Date(initialValues.disburseDate) : new Date(),
  );
  const shownRepayBy = repayByAuto ? defaultRepayByDate(kindMeta, disburseDate) : repayByDate;
  const [firstEmiDate, setFirstEmiDate] = useState(() => (
    initialValues?.firstEmiDate
      ? new Date(initialValues.firstEmiDate)
      : firstScheduledEmiDate(
        initialValues?.disburseDate ? new Date(initialValues.disburseDate) : new Date(),
        initialValues?.emiDayOfMonth ?? 1,
      )
  ));
  const [disbursementAccountId, setDisbursementAccountId] = useState(
    initialValues?.disbursementAccountId ?? accounts[0]?.id ?? null,
  );
  const [creditPrincipalToAccount, setCreditPrincipalToAccount] = useState(
    initialValues?.creditPrincipalToAccount ?? true,
  );

  useEffect(() => {
    if (isEdit) return;

    const fallbackAccountId = initialValues?.disbursementAccountId ?? accounts[0]?.id ?? null;
    const hasValidSelection =
      !!disbursementAccountId && accounts.some((account) => account.id === disbursementAccountId);

    if (!hasValidSelection && fallbackAccountId) {
      setDisbursementAccountId(fallbackAccountId);
    }
  }, [accounts, disbursementAccountId, initialValues?.disbursementAccountId, isEdit]);

  const [moreOpen, setMoreOpen] = useState(false);
  const [firstEmiDateTouched, setFirstEmiDateTouched] = useState(Boolean(initialValues?.firstEmiDate));
  const [emiTouched, setEmiTouched] = useState(false); // once user edits, stop auto-recomputing
  // "Tap Save again to confirm" latch for absurdly-high rates (LO-H4).
  // Stores the exact rate value the user has already acknowledged, so
  // typing 850 → cancel → typing 850 warns again but typing 850 → save
  // twice in a row goes through. Cleared/updated inside handleSubmit.
  const highRateAcknowledgedRef = useRef(null);

  // Auto-compute the EMI when principal + rate + tenure are all filled in
  // and the user hasn't overridden the field. Shown as a helper below the
  // EMI input so the user sees the app's guess even when their number differs.
  const computedEmi = useMemo(() => {
    return computeEmiAmount({
      principal:    Number(principal) || 0,
      ratePct:      ratePct === '' ? null : Number(ratePct),
      method,
      tenureMonths: Number(tenureMonths) || 0,
    });
  }, [principal, ratePct, method, tenureMonths]);

  // "₹7,500 a month for 48 months": what that really costs.
  const paymentRates = useMemo(() => {
    if (noEmi || emiAmount === '' || !(Number(tenureMonths) > 0)) return null;
    return ratesFromPayment(Number(principal) || 0, Number(emiAmount), Number(tenureMonths));
  }, [noEmi, emiAmount, tenureMonths, principal]);
  const rateInfo = useMemo(
    () => (ratePct === '' || ratePct === 'NaN' ? null : rateViews(Number(ratePct), Number(principal) || 0, formatMoney)),
    [ratePct, principal],
  );

  const usesSbiInterest = useMemo(
    () => resolveInterestProfile({ lenderName, interestProfile: null }) === 'sbi',
    [lenderName],
  );

  const computedFirstEmiSplit = useMemo(() => {
    const regularEmi = Number(emiAmount) || computedEmi;
    const firstDate = firstEmiDate;
    if (!firstDate || regularEmi <= 0) return null;
    return computeFirstEmiSplit({
      principal: Number(principal) || 0,
      ratePct: ratePct === '' ? null : Number(ratePct),
      method,
      emiAmount: regularEmi,
      firstEmiAmount: Number(firstEmiAmount) > 0 ? Number(firstEmiAmount) : null,
      disburseDate: disburseDate.toISOString(),
      firstInterestPeriod,
      firstInterestBasis,
      firstInterestRounding,
      lenderName: lenderName.trim(),
    }, firstDate);
  }, [
    computedEmi,
    disburseDate,
    emiAmount,
    firstEmiAmount,
    emiDayOfMonth,
    firstInterestBasis,
    firstInterestPeriod,
    firstInterestRounding,
    lenderName,
    method,
    principal,
    ratePct,
    firstEmiDate,
  ]);

  useEffect(() => {
    if (isEdit || firstEmiDateTouched) return;
    const next = firstScheduledEmiDate(disburseDate, emiDayOfMonth);
    if (next) setFirstEmiDate(next);
  }, [disburseDate, emiDayOfMonth, firstEmiDateTouched, isEdit]);

  const selectedAccount = useMemo(
    () => accounts.find((account) => account.id === disbursementAccountId) ?? null,
    [accounts, disbursementAccountId],
  );
  const principalCreditBlocked = direction === 'owed_by_me'
    && creditPrincipalToAccount
    && selectedAccount
    && !isOnOrAfterAccountOpeningDate(selectedAccount, disburseDate);

  const trackingPreview = useMemo(() => {
    if (isEdit || !firstEmiDate) return null;
    const regularEmi = Number(emiAmount) || computedEmi;
    const P = Number(principal) || 0;
    if (P <= 0 || regularEmi <= 0) return null;
    const dates = enumerateEmiDueDates({
      disburseDate,
      firstEmiDate,
      emiDayOfMonth,
      throughDate: new Date(),
      tenureMonths: Number(tenureMonths) > 0 ? Number(tenureMonths) : 600,
    });
    const provisional = {
      principal: P,
      currentOutstanding: P,
      ratePct: ratePct === '' ? null : Number(ratePct),
      method,
      emiAmount: regularEmi,
      firstEmiAmount: Number(firstEmiAmount) > 0 ? Number(firstEmiAmount) : null,
      disburseDate: disburseDate.toISOString(),
      firstEmiDate: firstEmiDate.toISOString(),
      firstInterestPeriod,
      firstInterestBasis,
      firstInterestRounding,
      events: [{
        kind: 'disburse',
        date: disburseDate.toISOString(),
        amount: P,
        principal: P,
        initialRatePct: ratePct === '' ? null : Number(ratePct),
      }],
    };
    let outstanding = P;
    const processedDates = [];
    for (let index = 0; index < dates.length; index += 1) {
      const date = dates[index];
      const paymentAmount = index === 0 && Number(firstEmiAmount) > 0
        ? Number(firstEmiAmount)
        : regularEmi;
      const split = splitPrincipalInterestAtDate(provisional, date, paymentAmount);
      const paidPrincipal = Math.min(Math.max(0, Number(split.principal) || 0), outstanding);
      provisional.events.push({ kind: 'emi', date, amount: paymentAmount, principal: paidPrincipal, interest: Math.max(0, paymentAmount - paidPrincipal) });
      outstanding = Math.max(0, outstanding - paidPrincipal);
      provisional.currentOutstanding = outstanding;
      processedDates.push(date);
      if (outstanding <= 0) break;
    }
    const historical = processedDates.filter((date) => !isOnOrAfterAccountOpeningDate(selectedAccount, date)).length;
    return {
      total: processedDates.length,
      historical,
      affectingAccount: processedDates.length - historical,
      outstanding,
    };
  }, [
    computedEmi, disburseDate, emiAmount, emiDayOfMonth, firstEmiAmount, firstEmiDate,
    firstInterestBasis, firstInterestPeriod, firstInterestRounding, isEdit, method, principal,
    ratePct, selectedAccount, tenureMonths,
  ]);

  const visibleLoanKinds = useMemo(() => {
    if (loanPath === 'person') {
      return loanKinds.filter((k) => INFORMAL_KIND_IDS.has(k.id));
    }
    return loanKinds.filter((k) => !INFORMAL_KIND_IDS.has(k.id));
  }, [loanKinds, loanPath]);

  const changeKind = (nextKindId) => {
    setKind(nextKindId);
    // Selecting an existing type cancels the in-progress custom type editor.
    setAddingCustomKind(false);
    setCustomKindLabel('');
    const nextMeta = findLoanKind(nextKindId);
    if (nextMeta) {
      // Only auto-flip direction if the current one doesn't fit the new kind.
      // (E.g. switching from 'informal_lend' → 'personal' should switch to
      // owed_by_me; keeping the previous 'owed_to_me' would be misleading.)
      if (nextMeta.defaultDirection && direction !== nextMeta.defaultDirection) {
        setDirection(nextMeta.defaultDirection);
      }
      if (nextMeta.defaultMethod) setMethod(nextMeta.defaultMethod);
      if (!isEdit) setRepayByAuto(Boolean(nextMeta.defaultTermMonths));
      if (nextKindId === 'home' && nextMeta.defaultMethod !== 'flat') {
        setFirstInterestPeriod('month_end');
      }
    }
  };

  const changeLoanPath = (nextPath) => {
    if (isEdit || nextPath === loanPath) return;
    setLoanPath(nextPath);
    setAddingCustomKind(false);
    setCustomKindLabel('');
    if (nextPath === 'person') {
      changeKind(direction === 'owed_to_me' ? 'informal_lend' : 'informal_borrow');
    } else {
      changeKind('personal');
    }
  };

  // Gold pledged: pick gold already in Net worth, or type gold that isn't.
  const { assets } = useNetWorth();
  const goldList = useMemo(() => goldAssets(assets), [assets]);
  const showPledge = kind === 'gold' && direction === 'owed_by_me';
  const [pledgedIds, setPledgedIds] = useState(initialValues?.pledgedAssetIds ?? []);
  const [extraOpen, setExtraOpen] = useState(Boolean(initialValues?.pledgedGold));
  const [extraGrams, setExtraGrams] = useState(
    initialValues?.pledgedGold?.weightGrams ? String(initialValues.pledgedGold.weightGrams) : '',
  );
  const [extraPurity, setExtraPurity] = useState(initialValues?.pledgedGold?.purity ?? '22k');
  const [extraValue, setExtraValue] = useState(
    initialValues?.pledgedGold?.value ? String(initialValues.pledgedGold.value) : '',
  );
  const extraEstimate = useMemo(
    () => estimateGoldValue(extraGrams, extraPurity, assets),
    [extraGrams, extraPurity, assets],
  );
  const togglePledged = (id) => setPledgedIds((prev) => (
    prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
  ));
  // The loan as a share of the gold's value, from the amount taken.
  const pledgePreview = useMemo(() => {
    if (!showPledge) return null;
    const grams = Number(extraGrams);
    return pledgeSummary({
      status: 'active',
      method: 'reducing',
      currentOutstanding: isEdit ? Number(initialValues?.currentOutstanding) || 0 : Number(principal) || 0,
      pledgedAssetIds: pledgedIds,
      pledgedGold: extraOpen && grams > 0
        ? { weightGrams: grams, purity: extraPurity, value: Number(extraValue) > 0 ? Number(extraValue) : extraEstimate }
        : null,
    }, Number(extraValue) > 0 ? [] : assets);
  }, [showPledge, extraGrams, extraPurity, extraValue, extraEstimate, extraOpen, pledgedIds, principal, isEdit, initialValues, assets]);

  // Pay at the end: what is owed on the pay-back date.
  const atEndPreview = useMemo(() => {
    if (!payAtEnd) return null;
    const P = Number(principal) || 0;
    const r = Number(ratePct);
    if (!(P > 0) || ratePct === '' || !Number.isFinite(r)) return null;
    const monthly = Math.round((P * r) / 1200);
    if (!shownRepayBy) return { monthly, interest: null, total: null };
    const interest = Math.round(simpleInterestBetween(P, r, disburseDate, shownRepayBy));
    return { monthly, interest, total: P + interest };
  }, [payAtEnd, principal, ratePct, shownRepayBy, disburseDate]);

  const handleSubmit = () => {
    if (!name.trim()) {
      showDialog('Missing name', 'Give the loan a short name (e.g. "HDFC Home Loan").');
      return;
    }
    const P = Number(principal);
    if (!isFinite(P) || P <= 0) {
      showDialog('Invalid principal', 'Enter a positive amount.');
      return;
    }
    const day = Number(emiDayOfMonth);
    if (!(day >= 1 && day <= 31)) {
      showDialog('EMI day', 'Enter a day between 1 and 31.');
      return;
    }
    const disburseDay = new Date(disburseDate.getFullYear(), disburseDate.getMonth(), disburseDate.getDate());
    const firstEmiDay = firstEmiDate
      ? new Date(firstEmiDate.getFullYear(), firstEmiDate.getMonth(), firstEmiDate.getDate())
      : null;
    if (!firstEmiDay || !isFinite(firstEmiDay.getTime()) || firstEmiDay < disburseDay) {
      setMoreOpen(true);
      showDialog('First EMI date', 'Choose the actual first EMI date on or after the disbursement date.');
      return;
    }
    // LO-H4: validate ratePct at the form boundary. Empty is fine
    // (interest-free informal loans, or the user wants to add rate later
    // via "Update rate"). But if the user typed SOMETHING, it must parse
    // to a finite non-negative number — otherwise NaN / negative rates
    // flow into every downstream computation (computeEmiAmount,
    // splitPrincipalInterestAtDate, computeAdjustment) and silently
    // corrupt the ledger.
    let parsedRate = null;
    if (!isEdit && ratePct !== '') {
      const r = Number(ratePct);
      if (!isFinite(r) || r < 0) {
        showDialog(
          'Invalid interest',
          rateUnit === 'month_amount' && !(Number(principal) > 0)
            ? 'Enter the loan amount first, so the monthly interest can be turned into a rate.'
            : 'Interest must be zero or a positive number. Leave it blank if you don\'t know it.',
        );
        return;
      }
      // Sanity ceiling — 100% p.a. is already usurious; anything above is
      // almost certainly a typo (e.g. 850 instead of 8.5). Two-tap
      // confirmation so a genuine high-rate loan can still be saved.
      // Match against the exact acknowledged value: if the user edits
      // the rate between taps, we re-warn on the new value.
      if (r > 100 && highRateAcknowledgedRef.current !== r) {
        highRateAcknowledgedRef.current = r;
        showDialog(
          'Very high rate',
          `${r}% p.a. looks unusually high — is this correct? Tap Save again to confirm.`,
        );
        return;
      }
      parsedRate = r;
    }
    // Rate left blank but the monthly payment and months are known: use the
    // rate they work out to (flat for a flat loan, real rate otherwise).
    let rateQuote = parsedRate != null ? { unit: rateUnit, value: Number(rateValue) } : null;
    if (!isEdit && !noEmi && knownBy === 'payment' && !paymentRates) {
      showDialog(
        'Monthly payment',
        'Enter the monthly payment and the number of months. The payments must add up to at least the amount borrowed.',
      );
      return;
    }
    if (!isEdit && parsedRate == null && !noEmi && paymentRates) {
      parsedRate = Math.round((method === 'flat' ? paymentRates.flatPct : paymentRates.reducingPct) * 10000) / 10000;
      rateQuote = null;
    }
    // On edit, DON'T send ratePct — updateLoan silently drops it anyway
    // (rate changes must go through updateRate), and omitting the field
    // makes intent clearer at the API boundary.
    const resolvedDisbursementAccountId =
      disbursementAccountId ?? accounts[0]?.id ?? null;

    // The custom-kind editor used to require its small `Add` button to be
    // pressed before the main form submit. If the user typed a custom label
    // and tapped `Add loan` directly, `kind` was still the default
    // `personal`, so the loan was silently saved as a Personal Loan. Treat a
    // populated, open custom editor as the user's final selection and create
    // that kind as part of this submit.
    let resolvedKind = kind;
    let resolvedKindMeta = findLoanKind(kind);
    if (!isEdit && addingCustomKind) {
      if (!customKindLabel.trim()) {
        showDialog('Missing loan type', 'Enter a name for the custom loan type.');
        return;
      }
      const customResult = addCustomLoanKind({ label: customKindLabel });
      if (!customResult.ok) {
        showDialog(
          'Could not add type',
          customResult.reason === 'duplicate_name'
            ? 'A loan type with that name already exists. Select it from the list.'
            : 'Enter a short name for the loan type.',
        );
        return;
      }
      resolvedKind = customResult.kind.id;
      resolvedKindMeta = customResult.kind;
    }

    const payload = {
      kind: resolvedKind,
      // Keep a denormalized label on the loan as well. This makes the loan
      // display correctly even during the render in which the new custom-kind
      // row is still being committed, and after partial/legacy restores.
      kindLabel: resolvedKindMeta?.label ?? null,
      name: name.trim(),
      lenderName: lenderName.trim(),
      direction,
      principal: P,
      method,
      tenureMonths: noEmi ? 0 : Number(tenureMonths) || 0,
      emiAmount: payAtEnd ? 0 : emiAmount === '' ? computedEmi : Number(emiAmount),
      firstEmiAmount: !noEmi && Number(firstEmiAmount) > 0 ? Number(firstEmiAmount) : null,
      repayByDate: noEmi && shownRepayBy ? shownRepayBy.toISOString() : null,
      // Gold pledged (lib/goldPledge.js), only for gold loans.
      pledgedAssetIds: showPledge ? pledgedIds : [],
      pledgedGold: showPledge && extraOpen && Number(extraGrams) > 0
        ? { weightGrams: Number(extraGrams), purity: extraPurity, value: Number(extraValue) > 0 ? Number(extraValue) : extraEstimate }
        : null,
      firstInterestPeriod,
      firstInterestBasis,
      firstInterestRounding,
      emiDayOfMonth: day,
      disburseDate: disburseDate.toISOString(),
      firstEmiDate: firstEmiDate?.toISOString() ?? null,
      disbursementAccountId: resolvedDisbursementAccountId,
      creditPrincipalToAccount: creditPrincipalToAccount && !!resolvedDisbursementAccountId,
    };
    if (!isEdit) {
      payload.ratePct = parsedRate;
      payload.rateQuote = rateQuote;
    }
    onSubmit(payload);
  };

  const changeFirstEmiDate = (selected) => {
    setFirstEmiDate(selected);
    setFirstEmiDateTouched(true);
    setEmiDayOfMonth(String(selected.getDate()));
  };

  const currencySymbol = currencyMeta(getLoanCurrency()).symbol;
  const moreSummary = `Disbursed ${formatChipDate(disburseDate)}${
    direction === 'owed_by_me'
      ? (creditPrincipalToAccount ? ' · principal credited' : ' · loan-only')
      : ''
  }`;
  return (
    <View style={styles.root}>
      {/* In edit mode only the current path shows: it can't change. */}
      <SegmentedControl
        options={LOAN_PATHS.filter((path) => !isEdit || path.key === loanPath)}
        value={loanPath}
        onChange={changeLoanPath}
      />

      <Text style={styles.label}>Loan type</Text>
      <View style={styles.chipRow}>
        {visibleLoanKinds.map((k) => {
          const selected = k.id === kind;
          return (
            <TouchableOpacity
              key={k.id}
              onPress={() => (isEdit ? null : changeKind(k.id))}
              activeOpacity={isEdit ? 1 : 0.7}
              style={[
                styles.chip,
                selected && styles.chipSelected,
                isEdit && !selected && styles.chipLocked,
              ]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                {k.label}
              </Text>
            </TouchableOpacity>
          );
        })}
        {!isEdit && loanPath === 'bank' && (
          <TouchableOpacity
            onPress={() => setAddingCustomKind((v) => !v)}
            activeOpacity={0.7}
            style={styles.chip}
          >
            <View style={styles.chipInnerRow}>
              <AppIcon name="plus" size={13} color={themeColors.accent.primary} strokeWidth={2.2} />
              <Text style={[styles.chipText, styles.chipTextSelected]}>Custom</Text>
            </View>
          </TouchableOpacity>
        )}
      </View>
      {!isEdit && addingCustomKind && (
        <View style={styles.customKindRow}>
          <TextInput
            style={[styles.input, styles.customKindInput]}
            value={customKindLabel}
            onChangeText={setCustomKindLabel}
            placeholder="e.g. Bike Loan"
            placeholderTextColor={themeColors.text.muted}
            autoFocus
          />
          <TouchableOpacity
            style={styles.customKindAddBtn}
            activeOpacity={0.8}
            onPress={() => {
              const res = addCustomLoanKind({ label: customKindLabel });
              if (!res.ok) {
                showDialog(
                  'Could not add type',
                  res.reason === 'duplicate_name'
                    ? 'A loan type with that name already exists.'
                    : 'Enter a short name for the loan type.',
                );
                return;
              }
              changeKind(res.kind.id);
              setCustomKindLabel('');
              setAddingCustomKind(false);
            }}
          >
            <Text style={styles.customKindAddText}>Add</Text>
          </TouchableOpacity>
        </View>
      )}
      {isEdit && (
        <Text style={styles.hint}>Type is locked on edit — delete and re-add to change it.</Text>
      )}

      {/* Direction — only show for informal kinds where either side is plausible */}
      {(kind === 'informal_borrow' || kind === 'informal_lend') && (
        <>
          <Text style={styles.label}>Direction</Text>
          <View style={styles.chipRow}>
            {DIRECTIONS.map((d) => {
              const selected = d.id === direction;
              return (
                <TouchableOpacity
                  key={d.id}
                  onPress={() => { if (!isEdit) setDirection(d.id); }}
                  disabled={isEdit}
                  activeOpacity={0.7}
                  style={[
                    styles.chip,
                    selected && styles.chipSelected,
                    isEdit && !selected && styles.chipLocked,
                  ]}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                    {d.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </>
      )}

      <Text style={styles.label}>Name</Text>
      <TextInput
        style={styles.input}
        value={name}
        onChangeText={setName}
        placeholder="e.g. Home loan"
        placeholderTextColor={themeColors.text.muted}
      />

      <Text style={styles.label}>{direction === 'owed_to_me' ? 'Borrower (optional)' : 'Lender (optional)'}</Text>
      <TextInput
        style={styles.input}
        value={lenderName}
        onChangeText={setLenderName}
        placeholder={direction === 'owed_by_me' ? 'e.g. HDFC' : 'e.g. Rahul'}
        placeholderTextColor={themeColors.text.muted}
      />
      {usesSbiInterest && method === 'reducing' && (
        <Text style={styles.hint}>
          {interestProfileDescription({ lenderName, interestProfile: 'sbi' })}
          {' '}Use the date SBI credited prepayments. For exact EMI interest, enter the amount from your statement when logging the EMI.
        </Text>
      )}

      <Text style={styles.label}>Principal amount</Text>
      <CurrencyField
        value={principal}
        onChangeText={setPrincipal}
        symbol={currencySymbol}
        placeholder="2500000"
        accessibilityLabel="Principal amount"
        editable={!isEdit}
      />
      {isEdit && (
        <Text style={styles.hint}>Principal is locked on edit — delete and re-add to change it.</Text>
      )}

      <Text style={styles.label}>How it's repaid</Text>
      <View style={[styles.chipRow, styles.methodSegment]}>
        {LOAN_METHODS.map((m) => {
          const selected = method === m.id;
          return (
            <TouchableOpacity
              key={m.id}
              onPress={() => changeMethod(m.id)}
              style={[styles.chip, selected && styles.chipSelected]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{m.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={styles.hint}>
        {interestOnly
          ? 'You pay interest every month. The amount owed stays the same until you pay it back, in parts or all at once.'
          : payAtEnd
            ? 'Nothing to pay each month. Interest adds up, and you pay the loan plus the interest when you close it.'
          : method === 'flat'
            ? 'Same payment every month for a fixed number of months. Interest is on the full amount all through.'
            : 'Same payment every month for a fixed number of months. Interest is on what is still owed.'}
      </Text>

      {!isEdit && !noEmi ? (
        <>
          <Text style={styles.label}>What do you know?</Text>
          <SegmentedControl
            compact
            options={[{ key: 'rate', label: 'The rate' }, { key: 'payment', label: 'The monthly payment' }]}
            value={knownBy}
            onChange={setKnownBy}
          />
        </>
      ) : null}

      {!isEdit && !noEmi && knownBy === 'payment' ? (
        <Text style={styles.hint}>
          Enter the monthly payment and the months below. The form works out the rate.
        </Text>
      ) : (
      <>
      <Text style={styles.label}>Interest: how did the lender say it?</Text>
      <View style={styles.chipRow}>
        {RATE_UNITS.map((u) => {
          const selected = rateUnit === u.id;
          return (
            <TouchableOpacity
              key={u.id}
              onPress={() => changeRateUnit(u.id)}
              disabled={isEdit}
              style={[styles.chip, selected && styles.chipSelected]}
              accessibilityRole="button"
              accessibilityState={{ selected, disabled: isEdit }}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{u.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {rateUnit === 'month_amount' || rateUnit === 'per_lakh' ? (
        <CurrencyField
          value={rateValue}
          onChangeText={(v) => (isEdit ? null : setRateValue(v))}
          symbol={currencySymbol}
          placeholder={rateUnit === 'per_lakh' ? '2500' : '7500'}
          accessibilityLabel={rateUnit === 'per_lakh' ? 'Interest per lakh a month' : 'Interest a month'}
          editable={!isEdit}
        />
      ) : (
        <TextInput
          style={[styles.input, isEdit && styles.inputLocked]}
          value={rateValue}
          onChangeText={(v) => (isEdit ? null : setRateValue(v))}
          keyboardType="decimal-pad"
          placeholder={rateUnit === 'pct_month' ? '2.5' : '8.5'}
          placeholderTextColor={themeColors.text.muted}
          editable={!isEdit}
          accessibilityLabel={rateUnit === 'pct_month' ? 'Interest, % a month' : 'Interest, % a year'}
        />
      )}
      {rateInfo ? (
        <Text style={styles.hint}>
          = {rateInfo.text}
          {rateInfo.monthAmount != null ? ` · ${formatMoney(rateInfo.monthAmount)} a month on ${formatMoney(Number(principal))}` : ''}
        </Text>
      ) : rateUnit === 'month_amount' && rateValue !== '' && !(Number(principal) > 0) ? (
        <Text style={styles.hint}>Enter the loan amount above to see the rate.</Text>
      ) : null}
      {isEdit && (
        <Text style={styles.hint}>
          To change the rate, use “Change rate” on the loan.
        </Text>
      )}
      </>
      )}

      {noEmi ? (
        <>
          <Text style={styles.label}>Pay back by (optional)</Text>
          <DateSelectField
            value={shownRepayBy}
            onChange={pickRepayBy}
            onClear={() => pickRepayBy(null)}
            placeholder="No fixed date"
            defaultDate={disburseDate}
            minimumDate={disburseDate}
            accessibilityLabel="Pay back by"
          />
          <Text style={styles.hint}>
            {repayByAuto
              ? `Gold loans usually run ${kindMeta?.defaultTermMonths} months. Change it to the date on your loan slip.`
              : "Leave it empty if the lender hasn't fixed a date."}
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.label}>Tenure (months)</Text>
          <TextInput
            style={styles.input}
            value={tenureMonths}
            onChangeText={setTenureMonths}
            keyboardType="number-pad"
            placeholder="240"
            placeholderTextColor={themeColors.text.muted}
          />
        </>
      )}

      {payAtEnd ? (
        atEndPreview ? (
          <View style={styles.costCard}>
            <Text style={styles.costTitle}>At the end you pay</Text>
            {atEndPreview.total != null ? (
              <Text style={styles.hint}>
                {formatMoney(Number(principal))} + {formatMoney(atEndPreview.interest)} interest = {formatMoney(atEndPreview.total)} on {formatChipDate(shownRepayBy)}.
              </Text>
            ) : null}
            <Text style={styles.hint}>
              Interest adds up about {formatMoney(atEndPreview.monthly)} a month. Paying some early lowers the total.
            </Text>
          </View>
        ) : null
      ) : (
      <View style={styles.row2}>
        <View style={styles.col}>
          <Text style={styles.label}>{interestOnly ? 'Monthly interest' : 'EMI'}</Text>
          <CurrencyField
            value={emiAmount}
            onChangeText={(v) => {
              setEmiTouched(true);
              setEmiAmount(v);
            }}
            symbol={currencySymbol}
            placeholder={computedEmi > 0 ? String(Math.round(computedEmi)) : '21500'}
            accessibilityLabel={interestOnly ? 'Monthly interest' : 'EMI'}
          />
          {computedEmi > 0 && (
            <Text style={styles.hint}>
              Calculated: {formatMoney(computedEmi)}
              {emiTouched && emiAmount !== String(Math.round(computedEmi)) &&
                ' — tap to accept.'}
            </Text>
          )}
        </View>
        <View style={styles.col}>
          <Text style={styles.label}>{interestOnly ? 'Interest due on (day)' : 'EMI date (day)'}</Text>
          <TextInput
            style={styles.input}
            value={emiDayOfMonth}
            onChangeText={setEmiDayOfMonth}
            keyboardType="number-pad"
            placeholder="5"
            placeholderTextColor={themeColors.text.muted}
          />
          <Text style={styles.hint}>Day of the month it's due (1–31).</Text>
        </View>
      </View>
      )}

      {showPledge ? (
        <>
          <Text style={styles.label}>Gold pledged</Text>
          <Text style={styles.hint}>
            {goldList.length ? 'Pick it from your gold in Net worth, or add gold that isn\'t there.' : 'Add the gold you pledged. Gold you track in Net worth can be picked here.'}
          </Text>
          {goldList.length ? (
            <View style={styles.pledgeList}>
              {goldList.map((a, i) => {
                const on = pledgedIds.includes(a.id);
                const parts = [a.purity, Number(a.weightGrams) > 0 ? `${a.weightGrams} g` : null, formatMoney(Number(a.valueInBase ?? a.value) || 0)].filter(Boolean);
                return (
                  <TouchableOpacity
                    key={a.id}
                    onPress={() => togglePledged(a.id)}
                    style={[styles.pledgeRow, i > 0 && styles.pledgeDivider]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                    accessibilityLabel={`${a.name}, ${parts.join(', ')}`}
                  >
                    <AppIcon name={on ? 'check-square' : 'square'} size={20} color={on ? themeColors.accent.primary : themeColors.text.muted} strokeWidth={2.2} />
                    <View style={styles.pledgeText}>
                      <Text style={styles.pledgeName}>{a.name}</Text>
                      <Text style={styles.hint}>{parts.join(' · ')}</Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : null}
          <TouchableOpacity
            onPress={() => setExtraOpen((v) => !v)}
            style={styles.pledgeAdd}
            accessibilityRole="button"
            accessibilityState={{ expanded: extraOpen }}
          >
            <Text style={styles.pledgeAddText}>{extraOpen ? 'Remove gold not in Net worth' : '+ Gold not in Net worth'}</Text>
          </TouchableOpacity>
          {extraOpen ? (
            <>
              <View style={styles.row2}>
                <View style={styles.col}>
                  <Text style={styles.label}>Weight (g)</Text>
                  <TextInput
                    style={styles.input}
                    value={extraGrams}
                    onChangeText={setExtraGrams}
                    keyboardType="decimal-pad"
                    placeholder="40"
                    placeholderTextColor={themeColors.text.muted}
                    accessibilityLabel="Weight of gold pledged, in grams"
                  />
                </View>
                <View style={styles.col}>
                  <Text style={styles.label}>Worth (optional)</Text>
                  <CurrencyField
                    value={extraValue}
                    onChangeText={setExtraValue}
                    symbol={currencySymbol}
                    placeholder={extraEstimate ? String(extraEstimate) : '450000'}
                    accessibilityLabel="What the pledged gold is worth"
                  />
                </View>
              </View>
              <View style={styles.chipRow}>
                {METAL_PURITY.gold.map((pu) => {
                  const selected = extraPurity === pu.id;
                  return (
                    <TouchableOpacity
                      key={pu.id}
                      onPress={() => setExtraPurity(pu.id)}
                      style={[styles.chip, selected && styles.chipSelected]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{pu.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.hint}>
                {extraEstimate
                  ? `At the gold rate Net worth last used, about ${formatMoney(extraEstimate)}. Leave Worth empty to keep it up to date.`
                  : 'Enter what it is worth, or the lender\'s valuation from the loan slip.'}
              </Text>
            </>
          ) : null}
          {pledgePreview ? (
            <View style={styles.costCard}>
              <Text style={styles.costTitle}>Gold pledged</Text>
              <Text style={styles.hint}>
                {pledgePreview.grams > 0 ? `${formatRate(pledgePreview.grams, 2)} g · ` : ''}worth {formatMoney(pledgePreview.value)}
              </Text>
              {pledgePreview.ltvPct != null ? (
                <Text style={[styles.hint, pledgePreview.level === 'high' && styles.warnText]}>
                  The loan is {Math.round(pledgePreview.ltvPct)}% of its value. Lenders usually lend up to {GOLD_LTV_LIMIT}%.
                </Text>
              ) : null}
            </View>
          ) : null}
        </>
      ) : null}

      {paymentRates ? (
        <View style={styles.costCard}>
          <Text style={styles.costTitle}>What this loan really costs</Text>
          <Text style={styles.hint}>
            {formatMoney(Number(emiAmount))} a month for {Number(tenureMonths)} months: you pay {formatMoney(paymentRates.totalPaid)}, {formatMoney(paymentRates.totalInterest)} of it interest.
          </Text>
          <Text style={styles.hint}>
            That's {formatRate(paymentRates.flatPct, 1)}% a year flat, or about {formatRate(paymentRates.reducingPct, 1)}% a year on what's owed (the real rate).
            {ratePct === '' ? ` The loan is saved at ${method === 'flat' ? 'the flat' : 'the real'} rate.` : ''}
          </Text>
        </View>
      ) : null}

      {noEmi ? null : (
        <>
          <Text style={styles.label}>Actual first EMI (optional)</Text>
          <CurrencyField
            value={firstEmiAmount}
            onChangeText={setFirstEmiAmount}
            symbol={currencySymbol}
            placeholder="Same as EMI"
            accessibilityLabel="Actual first EMI"
          />
          <Text style={styles.hint}>
            Use if the first debit differs. Later EMIs use the amount above.
          </Text>
        </>
      )}

      <Text style={styles.label}>Paid from</Text>
      <AccountSelectField
        rowLabel="Paid from"
        accounts={accounts}
        accountGroups={accountGroups}
        selectedId={disbursementAccountId}
        onSelect={setDisbursementAccountId}
      />
      <Text style={styles.hint}>
        Used as the default account for future EMI-paid events.
      </Text>
      {principalCreditBlocked ? (
        <Text style={styles.creditWarning}>
          This loan date is before the account opening-balance date, so crediting it would count the money twice. Change the date/account or select loan-only.
        </Text>
      ) : null}

      {/* Start date, principal credit and first-interest details are not on
          the main layout; the summary keeps the choices that move money visible. */}
      <MoreOptions
        summary={moreSummary}
        open={moreOpen}
        onToggle={() => setMoreOpen((open) => !open)}
      >
        <Text style={styles.label}>Disbursement date</Text>
        <DateSelectField
          value={disburseDate}
          onChange={setDisburseDate}
          disabled={isEdit}
          accessibilityLabel="Disbursement date"
        />
        {!isEdit && (
          <Text style={styles.hint}>
            A past start date and an EMI amount let you record EMIs already paid.
          </Text>
        )}

        {direction === 'owed_by_me' && (
          <>
            <Text style={styles.label}>Send principal to this account?</Text>
            <View style={styles.chipRow}>
              <TouchableOpacity
                onPress={() => setCreditPrincipalToAccount(true)}
                activeOpacity={0.7}
                style={[styles.chip, creditPrincipalToAccount && styles.chipSelected]}
              >
                <Text style={[styles.chipText, creditPrincipalToAccount && styles.chipTextSelected]}>
                  Yes, credit the principal
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setCreditPrincipalToAccount(false)}
                activeOpacity={0.7}
                style={[styles.chip, !creditPrincipalToAccount && styles.chipSelected]}
              >
                <Text style={[styles.chipText, !creditPrincipalToAccount && styles.chipTextSelected]}>
                  No, keep it as loan-only
                </Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.hint}>
              On only if the loan amount landed in this account.
            </Text>
          </>
        )}

        {method !== 'flat' && !noEmi && (
          <>
            <Text style={styles.label}>First interest calculation</Text>
            <View style={styles.chipRow}>
              {FIRST_INTEREST_PERIODS.map((option) => {
                const selected = firstInterestPeriod === option.id;
                return (
                  <TouchableOpacity
                    key={option.id}
                    onPress={() => setFirstInterestPeriod(option.id)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                      {option.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {firstInterestPeriod !== 'monthly' && (
              <>
                <Text style={styles.label}>Day-count basis</Text>
                <View style={styles.chipRow}>
                  {FIRST_INTEREST_BASES.map((basis) => {
                    const selected = firstInterestBasis === basis;
                    return (
                      <TouchableOpacity
                        key={basis}
                        onPress={() => setFirstInterestBasis(basis)}
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          Actual/{basis}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={styles.label}>Interest rounding</Text>
                <View style={styles.chipRow}>
                  {FIRST_INTEREST_ROUNDING.map((option) => {
                    const selected = firstInterestRounding === option.id;
                    return (
                      <TouchableOpacity
                        key={option.id}
                        onPress={() => setFirstInterestRounding(option.id)}
                        style={[styles.chip, selected && styles.chipSelected]}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          {option.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}

            {computedFirstEmiSplit && computedFirstEmiSplit.emi > 0 && (
              <Text style={styles.hint}>
                First EMI: {formatMoney(computedFirstEmiSplit.emi)}
                {computedFirstEmiSplit.days != null && computedFirstEmiSplit.days > 0
                  ? ` · interest ${formatMoney(computedFirstEmiSplit.interest)} for ${computedFirstEmiSplit.days} day${computedFirstEmiSplit.days === 1 ? '' : 's'}`
                  : ''}
                {computedFirstEmiSplit.days != null && computedFirstEmiSplit.days > 0
                  ? ` · principal ${formatMoney(computedFirstEmiSplit.principal)}`
                  : '. Later EMIs use the regular amount above.'}
              </Text>
            )}
          </>
        )}

        {!isEdit && (
          <View style={styles.trackingCard}>
            <Text style={styles.trackingTitle}>Loan tracking start</Text>
            <Text style={styles.trackingSubtitle}>Preview before the loan and past EMIs are recorded</Text>

            <View style={styles.trackingRow}>
              <Text style={styles.trackingLabel}>Account opening date</Text>
              <Text style={styles.trackingValue}>
                {selectedAccount?.openingBalanceDate
                  ? formatChipDate(new Date(selectedAccount.openingBalanceDate))
                  : 'Not set · all EMIs affect account'}
              </Text>
            </View>

            <Text style={styles.trackingFieldLabel}>Actual first EMI date</Text>
            <DateSelectField
              value={firstEmiDate}
              onChange={changeFirstEmiDate}
              placeholder="Select date"
              defaultDate={disburseDate}
              minimumDate={disburseDate}
              accessibilityLabel="Actual first EMI date"
            />

            {trackingPreview ? (
              <View style={styles.trackingSummary}>
                <View style={styles.trackingMetric}>
                  <StatusBadge status="historical" />
                  <Text style={styles.trackingMetricValue}>{trackingPreview.historical} EMI{trackingPreview.historical === 1 ? '' : 's'}</Text>
                  <Text style={styles.trackingMetricHint}>Loan balance only</Text>
                </View>
                <View style={styles.trackingDivider} />
                <View style={styles.trackingMetric}>
                  <Text style={styles.accountImpactLabel}>Affects account</Text>
                  <Text style={styles.trackingMetricValue}>{trackingPreview.affectingAccount} EMI{trackingPreview.affectingAccount === 1 ? '' : 's'}</Text>
                  <Text style={styles.trackingMetricHint}>Account and reports</Text>
                </View>
                <View style={styles.outstandingPreview}>
                  <Text style={styles.outstandingLabel}>Estimated outstanding after {trackingPreview.total} paid EMI{trackingPreview.total === 1 ? '' : 's'}</Text>
                  <Text style={styles.outstandingValue}>{formatMoney(trackingPreview.outstanding)}</Text>
                </View>
              </View>
            ) : (
              <Text style={styles.trackingEmpty}>Enter principal and EMI details to calculate the tracking preview.</Text>
            )}
          </View>
        )}
      </MoreOptions>

      <View style={styles.buttonRow}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.buttonMain}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>
    </View>
  );
}

function formatChipDate(d) {
  return d.toLocaleDateString(undefined, {
    day: '2-digit', month: 'short', year: 'numeric',
  });
}

const makeStyles = (c) => ({
  root: { paddingBottom: 16 },

  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 4 },
  creditWarning: { fontSize: 12.5, lineHeight: 17, color: c.state.errorText, marginTop: 6, fontWeight: '600' },

  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },
  inputLocked: {
    backgroundColor: c.bg.surfaceAlt,
    color: c.text.secondary,
  },
  row2: { flexDirection: 'row', gap: 10 },
  col: { flex: 1, minWidth: 0 },
  methodSegment: { marginTop: 0 },
  costCard: { marginTop: 12, padding: 12, borderRadius: radii.md, backgroundColor: c.accent.primarySoft, gap: 2 },
  pledgeList: { borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.md, backgroundColor: c.bg.surface },
  pledgeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 10, minHeight: 48 },
  pledgeDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  pledgeText: { flex: 1, minWidth: 0 },
  pledgeName: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  pledgeAdd: { minHeight: 44, justifyContent: 'center' },
  pledgeAddText: { fontSize: 14, fontWeight: '700', color: c.accent.primary },
  warnText: { color: c.accent.warningText },
  costTitle: { fontSize: 12.5, fontWeight: '700', color: c.accent.primary, textTransform: 'uppercase', letterSpacing: 0.6 },

  chipRow: { gap: 8, flexDirection: 'row', flexWrap: 'wrap' },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: radii.pill,
    backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipLocked: { opacity: 0.4 },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipInnerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  customKindRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  customKindInput: { flex: 1 },
  customKindAddBtn: {
    minHeight: 50, paddingHorizontal: 18, borderRadius: 14,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent.primary,
  },
  customKindAddText: { color: c.text.inverse, fontWeight: '700', fontSize: 14 },

  trackingCard: {
    marginTop: 16, padding: 14, borderRadius: 14,
    backgroundColor: c.bg.surfaceAlt,
  },
  trackingTitle: { color: c.text.primary, fontSize: 15, fontWeight: '600' },
  trackingSubtitle: { color: c.text.secondary, fontSize: 12.5, lineHeight: 17 },
  trackingRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, marginTop: 8, borderTopWidth: 1, borderTopColor: c.border.subtle },
  trackingLabel: { color: c.text.secondary, fontSize: 12.5, fontWeight: '600' },
  trackingValue: { flexShrink: 1, color: c.text.primary, fontSize: 12.5, fontWeight: '700', textAlign: 'right' },
  trackingFieldLabel: { color: c.text.muted, fontSize: 12.5, fontWeight: '600', marginTop: 4, marginBottom: 6 },
  trackingSummary: { marginTop: 12, flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: c.border.subtle, paddingTop: 12 },
  trackingMetric: { flex: 1, minWidth: 110, gap: 4 },
  trackingDivider: { width: 1, backgroundColor: c.border.subtle, marginHorizontal: 10 },
  trackingMetricValue: { color: c.text.primary, fontSize: 15, fontWeight: '700' },
  trackingMetricHint: { color: c.text.muted, fontSize: 12.5 },
  accountImpactLabel: { alignSelf: 'flex-start', color: c.accent.primary, backgroundColor: c.accent.primarySoft, borderRadius: radii.pill, paddingHorizontal: 8, paddingVertical: 4, fontSize: 11.5, fontWeight: '700', overflow: 'hidden' },
  outstandingPreview: { width: '100%', marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border.subtle, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  outstandingLabel: { flex: 1, color: c.text.secondary, fontSize: 12.5, lineHeight: 17 },
  outstandingValue: { ...moneyText.tile, fontSize: 19, color: c.accent.primary },
  trackingEmpty: { color: c.text.muted, fontSize: 12.5, lineHeight: 17, marginTop: 8 },

  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  buttonMain: { flex: 1 },
});
