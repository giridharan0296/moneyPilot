// ----------------------------------------------------------------------------
// Loan planner (EMI calculator) — full loan-analysis screen.
//
// Always visible:
//   • Result card (EMI, principal vs interest, total)
//   • Loan type picker
//   • Base inputs (amount / rate / tenure / method / when it started)
//   • Effective rate card (for flat-rate loans)
//   • Paid so far (for loans already running)
//   • "What if you pay more" (extra each month)
//
// Expandable what-ifs — the header's "Scenarios" link scrolls to them:
//   1. Processing Fee & GST
//   2. Prepayment Simulator (huge lever in real life)
//   3. Moratorium (education loans only)
//   4. Rate Change What-If (floating rates)
//   5. Balance Transfer (compare with a competitor's offer)
//   6. Year-by-year breakdown
//
// The screen is deliberately long but self-navigating — the collapsibles
// keep each concern isolated. Pure math lives in ../lib/emi.js.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react';
import {
  ScrollView,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Platform,
} from 'react-native';

import CalculatorField from '../components/CalculatorField';
import {
  BigValue, CalcCard, Disclosure, FieldRow, Note, ProgressBar, SectionLabel,
  SpacedRow, SplitBar, StatText, TextLink, formatRupeesCompact,
} from '../components/CalculatorUi';
import AppIcon from '../components/AppIcon';
import SegmentedControl from '../components/SegmentedControl';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';
import {
  LOAN_TYPES,
  findLoanType,
  computeReducingBalanceEMI,
  computeFlatRateEMI,
  computeEffectiveAnnualRate,
  buildAmortizationSchedule,
  buildYearlySummary,
  computeCurrentPosition,
  computeFees,
  simulatePrepayment,
  analyzeBestPrepayMonth,
  compareInvestVsPrepay,
  applyMoratorium,
  computeRateChange,
  compareBalanceTransfer,
} from '../lib/emi';
import { currencyMeta } from '../lib/currency';
import { currencySymbolForLoans, getLoanCurrency } from '../lib/loans';

// Amounts use the app's base currency (LoansProvider keeps lib/loans in step
// with Settings). The plain-language notes further down (Sec 24(b), LTCG, RBI
// repo rate) describe Indian rules and are left as they are.
function formatMoney(n) {
  if (!isFinite(n) || n == null) return '—';
  const meta = currencyMeta(getLoanCurrency());
  return `${meta.symbol} ` + Number(n).toLocaleString(meta.locale ?? 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function formatMonths(m) {
  if (!isFinite(m)) return '—';
  const y = Math.floor(m / 12);
  const rem = m % 12;
  const years = y === 1 ? '1 yr' : `${y} yrs`;
  if (y === 0) return `${rem} mo`;
  if (rem === 0) return years;
  return `${years} ${rem} mo`;
}
const monthCount = (m) => `${m} month${m === 1 ? '' : 's'}`;
function formatTenure(m) {
  if (m % 12 !== 0) return formatMonths(m);
  return m === 12 ? '1 year' : `${m / 12} years`;
}
function formatMoneyWhole(n) {
  if (!isFinite(n) || n == null) return '—';
  const meta = currencyMeta(getLoanCurrency());
  return `${meta.symbol}${Math.round(n).toLocaleString(meta.locale ?? 'en')}`;
}
// Lakh and crore only make sense for rupee amounts.
function formatMoneyCompact(n) {
  return getLoanCurrency() === 'INR' ? formatRupeesCompact(n) : formatMoneyWhole(n);
}

const METHOD_OPTIONS = [
  { key: 'reducing', label: 'Reducing' },
  { key: 'flat', label: 'Flat rate' },
];
const METHOD_HINTS = {
  reducing: 'Interest is charged on the remaining balance.',
  flat: 'Interest is charged on the original amount.',
};
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function startedLabel(monthsAgo) {
  const now = new Date();
  const started = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1);
  return `${MONTH_NAMES[started.getMonth()]} ${started.getFullYear()}`;
}

// Map a Loans-subsystem kind id to the corresponding calculator type id.
// The two systems have slightly different id namespaces; anything the
// calculator doesn't natively know about falls back to 'custom' so the user
// can still edit rate/tenure/method freely.
function mapLoanKindToCalcType(loanKind) {
  return {
    home:            'home',
    car:             'car',
    personal:        'personal',
    credit_card:     'credit',
    education:       'education',
    informal_borrow: 'custom',
    informal_lend:   'custom',
  }[loanKind] ?? 'custom';
}

function formatMoneyShort(n) {
  if (!isFinite(n) || n == null) return '—';
  const meta = currencyMeta(getLoanCurrency());
  return currencySymbolForLoans() + Number(n).toLocaleString(meta.locale ?? 'en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------
//
// Route params:
//   loanSeed?  — when navigated to from the Loans → LoanDetail "Open in Calc"
//                action, this seeds the form with the loan's current terms
//                (kind → type, current outstanding → amount, current rate,
//                remaining tenure → years, method). Without a seed the form
//                falls back to home-loan defaults as before.
export default function EMICalculatorScreen({ route, navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const loanSeed = route?.params?.loanSeed ?? null;

  // ---- base inputs ----
  // All lazy-initialized from loanSeed when present so the calculator opens
  // pre-populated. This means the "reset on typeId change" effect below has
  // to skip its first run — otherwise it would overwrite the seed with the
  // loan-type defaults on mount. See the isFirstRender guard below.
  const [typeId, setTypeId] = useState(() =>
    loanSeed ? mapLoanKindToCalcType(loanSeed.loanKind) : 'home',
  );
  const [amount, setAmount] = useState(() =>
    loanSeed?.amount != null ? String(Math.round(loanSeed.amount)) : '500000',
  );
  const [rate,   setRate]   = useState(() =>
    loanSeed?.ratePct != null ? String(loanSeed.ratePct) : '8.5',
  );
  const [years,  setYears]  = useState(() =>
    loanSeed?.tenureMonths
      ? String(+(loanSeed.tenureMonths / 12).toFixed(2))
      : '20',
  );
  const [method, setMethod] = useState(() => loanSeed?.method ?? 'reducing');

  // Timeline — how far into the loan the user already is.
  // 0 = a fresh loan being calculated today. > 0 = an existing loan.
  //
  // Loan-seeded flows always start at 0 because we've already collapsed the
  // loan's history into "current outstanding + remaining tenure". Adding a
  // non-zero monthsElapsed on top would double-count that progression.
  const [monthsElapsed, setMonthsElapsed] = useState('0');

  // Past prepayments already made on the loan. Each entry: {id, month, amount}.
  // Assumed to have used "shorten tenure" strategy (standard bank default).
  const [pastPrepayments, setPastPrepayments] = useState([]);

  const currentType = findLoanType(typeId);

  // When user picks a loan type, reset rate / tenure / method to the type's
  // defaults. Amount is left alone — that's the user's own number.
  //
  // Skips on mount: on the very first render the state above is already
  // seeded (either from loanSeed or from the historical hard-coded defaults
  // which happen to match home-loan defaults), so blowing them away with
  // this reset would be wrong for the loan-seeded case AND a no-op for the
  // fresh case. Only fires on genuine user-driven typeId changes afterwards.
  const isFirstTypeIdRender = useRef(true);
  useEffect(() => {
    if (isFirstTypeIdRender.current) {
      isFirstTypeIdRender.current = false;
      return;
    }
    setRate(String(currentType.defaultRate));
    setYears(String(currentType.defaultYears));
    setMethod(currentType.method);
  }, [typeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const months = Math.max(1, Math.round(Number(years) * 12));
  const baseInputs = { principal: amount, annualRatePct: rate, months };

  // ---- base computation ----
  const result = useMemo(() => {
    return method === 'flat'
      ? computeFlatRateEMI(baseInputs)
      : computeReducingBalanceEMI(baseInputs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, rate, months, method]);

  const effectiveRate = useMemo(() => {
    if (!result || method !== 'flat') return null;
    return computeEffectiveAnnualRate({
      principal: result.principal,
      emi: result.emi,
      months: result.months,
    });
  }, [result, method]);

  const yearlySummary = useMemo(() => {
    if (!result || method !== 'reducing') return [];
    return buildYearlySummary(buildAmortizationSchedule(baseInputs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, rate, months, method, result]);

  // ---- Timeline: current position ----
  //
  // If the user has said "I took this loan X months ago", derive the
  // current outstanding balance and use it as the basis for all
  // forward-looking analyses. When elapsed = 0, everything falls back to
  // the fresh-loan behavior (backward-compatible).
  const currentPos = useMemo(() => {
    if (!result || method !== 'reducing') return null;
    if (!Number(monthsElapsed)) return null;
    return computeCurrentPosition({
      ...baseInputs,
      monthsElapsed,
      pastPrepayments,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, rate, months, method, monthsElapsed, pastPrepayments, result]);

  // "workingInputs" is what the analysis sections operate on. If the loan
  // is fresh (no timeline set), it's just the original loan. If the loan
  // is in progress, it's the REMAINING loan (current balance × remaining
  // months at the same rate). Every downstream section becomes
  // forward-only automatically.
  const workingInputs = useMemo(() => {
    if (currentPos && !currentPos.isFreshLoan) {
      return {
        principal: currentPos.currentBalance,
        annualRatePct: rate,
        months: currentPos.monthsRemaining,
      };
    }
    return baseInputs;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPos, rate, amount, months]);

  const workingResult = useMemo(
    () => (method === 'reducing' ? computeReducingBalanceEMI(workingInputs) : result),
    [method, workingInputs, result],
  );

  const isInProgress = !!(currentPos && !currentPos.isFreshLoan);

  const principalPct = result
    ? (result.principal / result.totalPayment) * 100
    : 50;
  const elapsedMonths = Math.floor(Number(monthsElapsed) || 0);

  // The header's "Scenarios" link jumps to the what-ifs further down the page.
  const scrollRef = useRef(null);
  const whatIfsY = useRef(0);
  useLayoutEffect(() => {
    navigation?.setOptions?.({
      headerRight: () => (
        <TextLink
          label="Scenarios"
          style={styles.headerLink}
          onPress={() => scrollRef.current?.scrollTo({ y: Math.max(0, whatIfsY.current - 8), animated: true })}
        />
      ),
    });
  }, [navigation, styles.headerLink]);

  return (
    <KeyboardSafeView style={{ flex: 1 }}>
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >

        {loanSeed && (
          <View style={styles.seedBanner}>
            <AppIcon name="link-2" size={18} color={colors.state.infoSurfaceText} strokeWidth={2.2} />
            <View style={{ flex: 1 }}>
              <Text style={styles.seedBannerTitle}>
                Loaded from loan: {loanSeed.loanName}
              </Text>
              <Text style={styles.seedBannerSub}>
                {loanSeed.isFromClosed
                  ? `Loan is closed — analysing the original ${formatMoneyShort(loanSeed.originalPrincipal)} principal.`
                  : `Analysing the current outstanding of ${formatMoneyShort(loanSeed.amount)} · ${Math.round(loanSeed.tenureMonths)} months remaining.`}
              </Text>
            </View>
          </View>
        )}

        {/* -------- Result -------- */}
        <CalcCard>
          <SectionLabel>Monthly EMI</SectionLabel>
          <BigValue>{result ? formatMoneyWhole(result.emi) : '—'}</BigValue>
          {result ? (
            <>
              <SplitBar
                first={principalPct}
                second={100 - principalPct}
                firstColor={colors.accent.income}
                secondColor={colors.accent.expense}
              />
              <SpacedRow>
                <StatText label="Principal" value={formatMoneyWhole(result.principal)} color={colors.accent.income} />
                <StatText label="Interest" value={formatMoneyWhole(result.totalInterest)} color={colors.accent.expense} />
              </SpacedRow>
              <Note>Total payment {formatMoneyWhole(result.totalPayment)} over {formatTenure(result.months)}.</Note>
            </>
          ) : (
            <Note>Enter amount, rate, and tenure</Note>
          )}
        </CalcCard>

        {/* -------- Loan type picker -------- */}
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Loan type</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.typeScroll}
            contentContainerStyle={styles.typeRow}
          >
            {LOAN_TYPES.map((t) => {
              const active = t.id === typeId;
              return (
                <TouchableOpacity
                  key={t.id}
                  onPress={() => setTypeId(t.id)}
                  style={[styles.typeChip, active && styles.typeChipActive]}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <AppIcon
                    name={t.icon}
                    size={15}
                    color={active ? colors.accent.primary : colors.text.muted}
                    strokeWidth={2}
                  />
                  <Text style={[styles.typeChipText, active && styles.typeChipTextActive]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
          <Note>{currentType.hint}</Note>
        </View>

        {/* -------- Base inputs -------- */}
        <CalculatorField
          label="Loan amount"
          value={amount}
          onChangeText={setAmount}
          prefix={currencySymbolForLoans().trim()}
          placeholder="500000"
        />
        <FieldRow>
          <CalculatorField
            label="Interest rate"
            value={rate}
            onChangeText={setRate}
            suffix="%"
            placeholder="9"
          />
          <CalculatorField
            label="Tenure"
            value={years}
            onChangeText={setYears}
            suffix="yrs"
            placeholder="15"
          />
        </FieldRow>

        {/* -------- Method toggle -------- */}
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Interest method</Text>
          <SegmentedControl
            options={currentType.lockedMethod
              ? METHOD_OPTIONS.filter((option) => option.key === currentType.method)
              : METHOD_OPTIONS}
            value={method}
            onChange={setMethod}
          />
          <Note>
            {METHOD_HINTS[method]}
            {currentType.lockedMethod ? ' Lenders only offer this method for this loan type.' : ''}
          </Note>
        </View>

        {/* Loan timeline — 0 means a fresh loan being planned today; > 0
             switches the analysis sections to "forward from today" mode. */}
        <CalculatorField
          label="Loan started"
          value={monthsElapsed}
          onChangeText={setMonthsElapsed}
          suffix="months ago"
          placeholder="0"
          hint={elapsedMonths > 0 ? `Around ${startedLabel(elapsedMonths)}` : 'Leave at 0 for a new loan.'}
        />

        {/* -------- Effective rate (only for flat) -------- */}
        {method === 'flat' && effectiveRate != null && (
          <CalcCard style={styles.effectiveCard}>
            <SectionLabel style={styles.effectiveLabel}>Effective interest rate</SectionLabel>
            <Text style={styles.effectiveValue}>~{effectiveRate.toFixed(2)}%</Text>
            <Note style={styles.effectiveNote}>
              Quoted rate is {rate}%, but the true annual cost is about{' '}
              {effectiveRate.toFixed(1)}% — because you keep paying interest
              on money you've already repaid.
            </Note>
          </CalcCard>
        )}

        {/* -------- Paid so far (only for in-progress loans) -------- */}
        {isInProgress && currentPos && (
          <CalcCard>
            <SpacedRow>
              <SectionLabel>Paid so far</SectionLabel>
              <Note>{currentPos.percentPaid.toFixed(1)}% paid</Note>
            </SpacedRow>
            <ProgressBar percent={currentPos.percentPaid} color={colors.accent.income} />
            <SpacedRow>
              <StatText label="Elapsed" value={monthCount(currentPos.monthsElapsed)} />
              <StatText label="Remaining" value={monthCount(currentPos.monthsRemaining)} />
            </SpacedRow>
            <SpacedRow>
              <StatText label="Balance today" value={formatMoneyWhole(currentPos.currentBalance)} />
              <StatText label="Interest paid" value={formatMoneyWhole(currentPos.interestPaidSoFar)} />
            </SpacedRow>
            {currentPos.hasPastPrepayments ? (
              <StatText label="Prepaid so far" value={formatMoneyWhole(currentPos.totalPrepaid)} />
            ) : null}
            <Note>
              {currentPos.hasPastPrepayments
                ? `Includes ${formatMoney(currentPos.totalPrepaid)} already prepaid. The what-ifs below use this adjusted balance.`
                : 'Assumes no prepayments made so far. Add them below if you have.'}
            </Note>
          </CalcCard>
        )}

        {/* -------- Past prepayments (only for in-progress loans) -------- */}
        {isInProgress && (
          <Disclosure
            title="Past prepayments"
            icon="repeat"
            subtitle={
              pastPrepayments.length > 0
                ? `${pastPrepayments.length} entr${pastPrepayments.length === 1 ? 'y' : 'ies'} · ${formatMoney(pastPrepayments.reduce((s, p) => s + Number(p.amount || 0), 0))} total`
                : 'Optional — add if you already prepaid on this loan'
            }
            accent={colors.accent.violet}
          >
            <PastPrepaymentsSection
              entries={pastPrepayments}
              setEntries={setPastPrepayments}
              elapsedInt={Math.floor(Number(monthsElapsed) || 0)}
            />
          </Disclosure>
        )}

        {/* -------- What if you pay more -------- */}
        {method === 'reducing' && workingResult && (
          <PayMoreCard inputs={workingInputs} />
        )}

        {/* ============================================================
             Analysis sections — collapsible.
             ============================================================ */}

        <View onLayout={(e) => { whatIfsY.current = e.nativeEvent.layout.y; }}>
          <SectionLabel>Scenarios{isInProgress ? ' · from today' : ''}</SectionLabel>
          <Note style={styles.scenariosNote}>
            {isInProgress
              ? 'All months below are measured from today, on the remaining loan.'
              : 'Tap any card to explore.'}
          </Note>
        </View>

        {/* 1) Fees + GST */}
        <Disclosure
          title="Processing fee and GST"
          icon="wallet"
          subtitle="Upfront charge on top of the loan"
          accent={colors.accent.gold}
        >
          <FeesSection principal={amount} baseTotal={result?.totalPayment} />
        </Disclosure>

        {/* 2) Prepayment */}
        {method === 'reducing' && workingResult && (
          <Disclosure
            title="Prepayment simulator"
            icon="zap"
            subtitle={
              isInProgress
                ? 'Extra payments on remaining balance'
                : 'Pay extra → shorter loan, less interest'
            }
            accent={colors.accent.income}
          >
            <PrepaymentSection
              inputs={workingInputs}
              baseResult={workingResult}
              isInProgress={isInProgress}
            />
          </Disclosure>
        )}

        {/* 2b) Best time to prepay */}
        {method === 'reducing' && workingResult && (
          <Disclosure
            title="Best time to prepay"
            icon="lightbulb"
            subtitle="For a given amount, when does it save the most?"
            accent={colors.accent.gold}
          >
            <BestTimeSection
              inputs={workingInputs}
              baseResult={workingResult}
              isInProgress={isInProgress}
            />
          </Disclosure>
        )}

        {/* 2c) Prepay vs Invest */}
        {method === 'reducing' && workingResult && (
          <Disclosure
            title="Prepay vs invest"
            icon="bar-chart-2"
            subtitle="Should you kill the loan or grow the market?"
            accent={colors.accent.violet}
          >
            <PrepayVsInvestSection
              inputs={workingInputs}
              baseResult={workingResult}
              isInProgress={isInProgress}
            />
          </Disclosure>
        )}

        {/* 3) Moratorium (edu only) */}
        {typeId === 'education' && (
          <Disclosure
            title="Moratorium (study period)"
            icon="graduation-cap"
            subtitle="Deferred EMIs during your course"
            accent={colors.accent.violet}
          >
            <MoratoriumSection inputs={baseInputs} />
          </Disclosure>
        )}

        {/* 4) Rate change what-if (reducing only) */}
        {method === 'reducing' && workingResult && (
          <Disclosure
            title="Rate change what-if"
            icon="trending-up"
            subtitle="If your floating rate resets mid-loan"
            accent={colors.accent.investment}
          >
            <RateChangeSection
              inputs={workingInputs}
              baseResult={workingResult}
              isInProgress={isInProgress}
            />
          </Disclosure>
        )}

        {/* 5) Balance transfer — auto-populates from current position */}
        <Disclosure
          title="Balance transfer comparison"
          icon="repeat"
          subtitle={
            isInProgress
              ? 'Pre-filled from your current position'
              : 'Should you switch to a lower rate?'
          }
          accent={colors.accent.transfer}
        >
          <BalanceTransferSection
            defaultBalance={
              currentPos ? currentPos.currentBalance : amount
            }
            defaultRate={rate}
            defaultRemainingMonths={
              currentPos ? currentPos.monthsRemaining : months
            }
          />
        </Disclosure>

        {/* 6) Yearly amortization */}
        {yearlySummary.length > 0 && (
          <Disclosure
            title="Year-by-year breakdown"
            icon="calendar"
            subtitle="How each year splits into principal vs interest"
            accent={colors.accent.violet}
          >
            <View style={styles.scheduleTable}>
              <View style={styles.scheduleHeader}>
                <Text style={[styles.scheduleCell, styles.scheduleCellYear]}>Yr</Text>
                <Text style={[styles.scheduleCell, styles.scheduleCellHead]}>Principal</Text>
                <Text style={[styles.scheduleCell, styles.scheduleCellHead]}>Interest</Text>
                <Text style={[styles.scheduleCell, styles.scheduleCellHead]}>Balance</Text>
              </View>
              {yearlySummary.map((r) => {
                // If the loan is in progress, mark the year the user is
                // currently in, and gray out the years that are already
                // done. This turns the table into a "past / present /
                // future" timeline visually.
                const currentYear = currentPos
                  ? Math.ceil(currentPos.monthsElapsed / 12)
                  : 0;
                const isCurrent = isInProgress && r.year === currentYear;
                const isPast    = isInProgress && r.year <  currentYear;
                return (
                  <View
                    key={r.year}
                    style={[
                      styles.scheduleRow,
                      isCurrent && styles.bestRow,
                      isPast && styles.pastRow,
                    ]}
                  >
                    <View style={[styles.scheduleCell, styles.scheduleCellYear, styles.scheduleCellYearRow]}>
                      {isCurrent ? (
                        <AppIcon name="star" size={10} color={colors.accent.gold} strokeWidth={2} filled />
                      ) : isPast ? (
                        <AppIcon name="check" size={10} color={colors.accent.income} strokeWidth={2.4} />
                      ) : (
                        <View style={styles.scheduleCellSpacer} />
                      )}
                      <Text style={[isPast && styles.pastText]}>{r.year}</Text>
                    </View>
                    <Text style={[styles.scheduleCell, styles.scheduleValPrincipal, isPast && styles.pastText]}>
                      {formatMoney(r.principalPaid)}
                    </Text>
                    <Text style={[styles.scheduleCell, styles.scheduleValInterest, isPast && styles.pastText]}>
                      {formatMoney(r.interestPaid)}
                    </Text>
                    <Text style={[styles.scheduleCell, isPast && styles.pastText]}>
                      {formatMoney(r.closingBalance)}
                    </Text>
                  </View>
                );
              })}
              <Text style={styles.scheduleFooter}>
                Notice how early years are mostly interest, later years
                mostly principal. That's reducing balance in action.
              </Text>
            </View>
          </Disclosure>
        )}
      </ScrollView>
    </KeyboardSafeView>
  );
}

// ---- What if you pay more ----
//
// The monthly case of the Prepayment Simulator's recurring channel, shown
// up front because it is the question most borrowers actually have.
function PayMoreCard({ inputs }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [extra, setExtra] = useState('5000');

  const sim = useMemo(() => {
    if (!(Number(extra) > 0)) return null;
    return simulatePrepayment({
      ...inputs,
      recurringAmount: Number(extra),
      recurringFrequencyMonths: 1,
      recurringStartMonth: 1,
      strategy: 'tenure',
    });
  }, [inputs, extra]);

  return (
    <CalcCard style={styles.payMoreCard}>
      <SectionLabel>What if you pay more</SectionLabel>
      <CalculatorField
        label="Extra each month"
        value={extra}
        onChangeText={setExtra}
        prefix={currencySymbolForLoans().trim()}
        placeholder="5000"
      />
      <View style={styles.payMoreTiles}>
        <View style={styles.payMoreTile}>
          <Note>Interest saved</Note>
          <Text style={[styles.payMoreValue, { color: colors.accent.income }]}>
            {sim ? formatMoneyCompact(sim.interestSaved) : '—'}
          </Text>
        </View>
        <View style={styles.payMoreTile}>
          <Note>Finish earlier</Note>
          <Text style={[styles.payMoreValue, { color: colors.accent.income }]}>
            {sim && sim.monthsSaved > 0 ? formatMonths(sim.monthsSaved) : '—'}
          </Text>
        </View>
      </View>
    </CalcCard>
  );
}

// ============================================================================
// Sub-sections
// ============================================================================

// ---- Fees & GST ----
function FeesSection({ principal, baseTotal }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [feePct, setFeePct] = useState('1');
  const [gstPct, setGstPct] = useState('18');

  const fees = useMemo(
    () => computeFees({ principal, feePct, gstOnFeePct: gstPct }),
    [principal, feePct, gstPct],
  );

  const allInTotal = (baseTotal || 0) + fees.upfront;

  return (
    <>
      <CalculatorField
        label="Processing Fee"
        value={feePct}
        onChangeText={setFeePct}
        suffix="% of loan"
        placeholder="1"
      />
      <CalculatorField
        label="GST on the fee"
        value={gstPct}
        onChangeText={setGstPct}
        suffix="%"
        placeholder="18"
      />
      <MiniResultCard color={colors.accent.gold}>
        <MiniRow label="Processing fee"      value={formatMoney(fees.fee)} />
        <MiniRow label="GST on fee"          value={formatMoney(fees.gst)} />
        <MiniRow label="Upfront cost"        value={formatMoney(fees.upfront)} strong />
        <MiniRow
          label="All-in total (EMIs + fees)"
          value={formatMoney(allInTotal)}
          strong
        />
      </MiniResultCard>
      <Text style={styles.tinyHint}>
        Standard bank home loans charge 0.25–1% fee. NBFCs and credit-card
        EMIs often go 2–3% + 18% GST — which turns a "no interest" credit
        card EMI into a meaningfully expensive loan.
      </Text>
    </>
  );
}

// ---- Past Prepayments ----
//
// A list of prepayments the user has already made on this loan. Each
// entry is { id, month, amount }. Entries must land at month <= elapsed
// to count as "past"; we validate on add and show a warning otherwise.
//
// The list is lifted up to EMICalculatorScreen so that currentPos and
// every downstream analysis re-derives when entries change. This is
// standard "lift state up" — the parent owns the shared state, the child
// component only owns its own inline-form draft state.
function PastPrepaymentsSection({ entries, setEntries, elapsedInt }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [draftMonth, setDraftMonth]   = useState('');
  const [draftAmount, setDraftAmount] = useState('');

  const total = entries.reduce((s, e) => s + Number(e.amount || 0), 0);

  const add = () => {
    const m = Math.round(Number(draftMonth));
    const a = Number(draftAmount);
    if (!isFinite(m) || m < 1 || m > elapsedInt) return; // must be a past month
    if (!isFinite(a) || a <= 0) return;
    setEntries((prev) => [
      ...prev,
      {
        id: `past_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        month: m,
        amount: a,
      },
    ]);
    setDraftMonth('');
    setDraftAmount('');
  };

  const remove = (id) => {
    setEntries((prev) => prev.filter((e) => e.id !== id));
  };

  const isMonthValid =
    !draftMonth ||
    (Number(draftMonth) >= 1 && Number(draftMonth) <= elapsedInt);

  return (
    <>
      <Text style={styles.tinyHint}>
        Add each prepayment you've already made — the month it was applied
        (1 = the first month of your loan) and the amount. Everything
        updates automatically: current balance, remaining tenure, and all
        analyses.
      </Text>

      {entries.length > 0 && (
        <View style={styles.customList}>
          {entries
            .slice()
            .sort((a, b) => a.month - b.month)
            .map((entry) => (
              <View key={entry.id} style={styles.customRow}>
                <Text style={styles.customCell}>Month {entry.month}</Text>
                <Text style={styles.customCellAmount}>
                  {formatMoney(entry.amount)}
                </Text>
                <TouchableOpacity
                  onPress={() => remove(entry.id)}
                  style={styles.customRemove}
                  activeOpacity={0.6}
                >
                  <Text style={styles.customRemoveText}>×</Text>
                </TouchableOpacity>
              </View>
            ))}
          <View style={styles.customTotalRow}>
            <Text style={styles.customTotalLabel}>Total prepaid</Text>
            <Text style={styles.customTotalValue}>{formatMoney(total)}</Text>
          </View>
        </View>
      )}

      <View style={styles.customAddRow}>
        <CustomTinyInput
          value={draftMonth}
          onChangeText={setDraftMonth}
          placeholder={`Month (1–${elapsedInt})`}
          flex={0.9}
        />
        <CustomTinyInput
          value={draftAmount}
          onChangeText={setDraftAmount}
          placeholder="Amount"
          prefix={currencySymbolForLoans().trim()}
          flex={1}
        />
        <TouchableOpacity
          onPress={add}
          style={[
            styles.customAddBtn,
            !isMonthValid && { backgroundColor: colors.border.subtle },
          ]}
          activeOpacity={0.7}
          disabled={!isMonthValid}
        >
          <Text style={styles.customAddBtnText}>Add</Text>
        </TouchableOpacity>
      </View>

      {!isMonthValid && (
        <Text style={[styles.tinyHint, { color: colors.state.errorText }]}>
          Month must be between 1 and {elapsedInt} (the elapsed period).
          For future prepayments, use the Prepayment Simulator below.
        </Text>
      )}
    </>
  );
}

// ---- Prepayment Simulator ----
//
// Three input channels (all optional, all combine):
//   1. Lump sum:  a single extra payment at month N
//   2. Recurring: same amount every N months (frequency picker)
//   3. Custom:    a list of arbitrary { month, amount } entries
// Plus a strategy toggle: shorten tenure OR reduce EMI.
//
// When isInProgress is true, "month N" means N months from today (working
// on the remaining balance), not month N of the original schedule.
function PrepaymentSection({ inputs, baseResult, isInProgress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const monthSuffix = isInProgress ? 'from today' : `of ${baseResult.months}`;
  // -- channel 1: lump sum --
  const [lumpSum, setLumpSum]     = useState('');
  const [lumpMonth, setLumpMonth] = useState('12');

  // -- channel 2: recurring --
  const [recurringAmt, setRecurringAmt] = useState('');
  const [freqMonths, setFreqMonths]     = useState(12); // yearly by default
  const [recurringStart, setRecurringStart] = useState('12');

  // -- channel 3: custom schedule --
  // Each entry: { id, month, amount } (strings while editing, coerced later).
  const [customList, setCustomList]   = useState([]);
  const [newMonth,  setNewMonth]      = useState('');
  const [newAmount, setNewAmount]     = useState('');

  // -- strategy --
  const [strategy, setStrategy] = useState('tenure'); // 'tenure' | 'emi'

  const addCustom = () => {
    const m = Number(newMonth);
    const a = Number(newAmount);
    if (!isFinite(m) || m < 1) return;
    if (!isFinite(a) || a <= 0) return;
    setCustomList((prev) => [
      ...prev,
      { id: `cp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, month: m, amount: a },
    ]);
    setNewMonth('');
    setNewAmount('');
  };
  const removeCustom = (id) => {
    setCustomList((prev) => prev.filter((p) => p.id !== id));
  };

  const sim = useMemo(() => {
    const hasAny =
      Number(lumpSum) > 0 ||
      Number(recurringAmt) > 0 ||
      customList.length > 0;
    if (!hasAny) return null;
    return simulatePrepayment({
      ...inputs,
      lumpSum: Number(lumpSum) || 0,
      lumpSumAtMonth: Number(lumpMonth) || 0,
      recurringAmount: Number(recurringAmt) || 0,
      recurringFrequencyMonths: freqMonths,
      recurringStartMonth: Number(recurringStart) || 1,
      customPrepayments: customList.map((c) => ({
        month: Number(c.month),
        amount: Number(c.amount),
      })),
      strategy,
    });
  }, [
    inputs,
    lumpSum, lumpMonth,
    recurringAmt, freqMonths, recurringStart,
    customList,
    strategy,
  ]);

  return (
    <>
      {/* --- Strategy toggle up top: this defines what the sim will do --- */}
      <Text style={styles.subheader}>When you prepay…</Text>
      <View style={styles.methodRow}>
        <MethodPill
          title="Shorten tenure"
          subtitle="Keep EMI same, loan ends earlier (saves most)"
          active={strategy === 'tenure'}
          onPress={() => setStrategy('tenure')}
        />
        <MethodPill
          title="Reduce EMI"
          subtitle="Keep tenure same, lower monthly payment"
          active={strategy === 'emi'}
          onPress={() => setStrategy('emi')}
        />
      </View>

      {/* --- Channel 1: lump sum --- */}
      <Text style={styles.subheader}>One-time lump sum</Text>
      <CalculatorField
        label="Lump-sum amount"
        value={lumpSum}
        onChangeText={setLumpSum}
        prefix={currencySymbolForLoans().trim()}
        placeholder="100000"
      />
      <CalculatorField
        label="Applied at month #"
        value={lumpMonth}
        onChangeText={setLumpMonth}
        suffix={monthSuffix}
        placeholder="12"
      />

      {/* --- Channel 2: recurring --- */}
      <Text style={styles.subheader}>Recurring extra (bonuses, hikes)</Text>
      <CalculatorField
        label="Amount per instalment"
        value={recurringAmt}
        onChangeText={setRecurringAmt}
        prefix={currencySymbolForLoans().trim()}
        placeholder="50000"
      />
      <Text style={styles.miniLabelInline}>Frequency</Text>
      <View style={styles.freqRow}>
        {FREQ_OPTIONS.map((opt) => {
          const active = freqMonths === opt.months;
          return (
            <TouchableOpacity
              key={opt.months}
              onPress={() => setFreqMonths(opt.months)}
              style={[styles.freqChip, active && styles.freqChipActive]}
              activeOpacity={0.7}
            >
              <Text style={[styles.freqChipText, active && styles.freqChipTextActive]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <CalculatorField
        label="Starting at month #"
        value={recurringStart}
        onChangeText={setRecurringStart}
        suffix={monthSuffix}
        placeholder="12"
      />

      {/* --- Channel 3: custom irregular schedule --- */}
      <Text style={styles.subheader}>Custom schedule (irregular)</Text>
      <Text style={styles.tinyHint}>
        Add any number of one-off prepayments — great for variable
        bonuses, tax refunds, or gifts.
      </Text>
      {customList.length > 0 && (
        <View style={styles.customList}>
          {customList.map((entry) => (
            <View key={entry.id} style={styles.customRow}>
              <Text style={styles.customCell}>Month {entry.month}</Text>
              <Text style={styles.customCellAmount}>
                {formatMoney(entry.amount)}
              </Text>
              <TouchableOpacity
                onPress={() => removeCustom(entry.id)}
                style={styles.customRemove}
                activeOpacity={0.6}
              >
                <Text style={styles.customRemoveText}>×</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
      <View style={styles.customAddRow}>
        <CustomTinyInput
          value={newMonth}
          onChangeText={setNewMonth}
          placeholder="Month"
          flex={0.6}
        />
        <CustomTinyInput
          value={newAmount}
          onChangeText={setNewAmount}
          placeholder="Amount"
          prefix={currencySymbolForLoans().trim()}
          flex={1}
        />
        <TouchableOpacity
          onPress={addCustom}
          style={styles.customAddBtn}
          activeOpacity={0.7}
        >
          <Text style={styles.customAddBtnText}>Add</Text>
        </TouchableOpacity>
      </View>

      {/* --- Result --- */}
      {sim ? (
        <MiniResultCard color={colors.accent.income}>
          <MiniRow
            label="Strategy"
            value={strategy === 'tenure' ? 'Shorten tenure' : 'Reduce EMI'}
          />
          {sim.ignoredExtras?.length > 0 ? (
            <Text style={styles.tinyHint}>
              {sim.ignoredExtras.length === 1
                ? 'One prepayment falls after the loan is already repaid, so it was not counted.'
                : `${sim.ignoredExtras.length} prepayments fall after the loan is already repaid, so they were not counted.`}
            </Text>
          ) : null}

          <View style={styles.miniDivider} />

          {strategy === 'tenure' ? (
            <>
              <MiniRow
                label={isInProgress ? 'Current remaining' : 'Original tenure'}
                value={`${baseResult.months} mo · ${formatMonths(baseResult.months)}`}
              />
              <MiniRow
                label="New tenure"
                value={`${sim.months} mo · ${formatMonths(sim.months)}`}
                strong
              />
              <MiniRow
                label="Time saved"
                value={sim.monthsSaved > 0 ? formatMonths(sim.monthsSaved) : '—'}
                valueColor={colors.accent.income}
                strong
              />
            </>
          ) : (
            <>
              <MiniRow
                label="Tenure (unchanged)"
                value={`${sim.months} mo · ${formatMonths(sim.months)}`}
              />
              <MiniRow
                label="Original EMI"
                value={formatMoney(sim.originalEMI)}
              />
              <MiniRow
                label="Final EMI (after all prepayments)"
                value={formatMoney(sim.finalEMI)}
                valueColor={colors.accent.income}
                strong
              />
              <MiniRow
                label="Monthly relief"
                value={formatMoney(
                  Math.max(0, sim.originalEMI - sim.finalEMI),
                )}
                valueColor={colors.accent.income}
              />
            </>
          )}

          <View style={styles.miniDivider} />
          <MiniRow
            label={isInProgress ? 'Interest still to pay (no prepay)' : 'Original interest'}
            value={formatMoney(baseResult.totalInterest)}
          />
          <MiniRow
            label="Interest with prepayment"
            value={formatMoney(sim.totalInterestPaid)}
          />
          <MiniRow
            label="Interest saved"
            value={formatMoney(sim.interestSaved)}
            valueColor={colors.accent.income}
            strong
          />
        </MiniResultCard>
      ) : (
        <Text style={styles.tinyHint}>
          Add any prepayment above — a lump sum, a recurring extra, or
          entries in the custom schedule — to see the impact.
        </Text>
      )}
      <Text style={styles.tinyHint}>
        Rule of thumb: every prepaid rupee kills the interest that rupee
        would have generated for the rest of the tenure. Prepayments in
        year 1 save the most — that's why <Text style={{ fontWeight: '700' }}>Shorten Tenure</Text>{' '}
        almost always saves more interest than <Text style={{ fontWeight: '700' }}>Reduce EMI</Text>.
      </Text>
    </>
  );
}

// Frequency options for the recurring picker.
const FREQ_OPTIONS = [
  { months: 1,  label: 'Monthly'      },
  { months: 3,  label: 'Quarterly'    },
  { months: 6,  label: 'Half-yearly'  },
  { months: 12, label: 'Yearly'       },
];

// Compact inline input used by the custom-schedule "Add" row.
function CustomTinyInput({ value, onChangeText, placeholder, prefix, flex = 1 }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  return (
    <View style={[styles.tinyInputWrap, { flex }]}>
      {prefix ? <Text style={styles.tinyInputAffix}>{prefix}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.text.muted}
        keyboardType="decimal-pad"
        style={styles.tinyInput}
      />
    </View>
  );
}

// ---- Best Time to Prepay ----
//
// For a fixed prepayment amount, we sample "if I applied it at month M,
// how much interest would I save?" for a series of M values. The result
// is a table (Year × InterestSaved × MonthsSaved) with the best row
// highlighted.
//
// The point isn't just "earliest is best" — it's SEEING how quickly the
// benefit drops. In a 20-yr home loan, prepaying in Year 1 vs Year 10
// can be 5-6× different in savings for the same rupees.
function BestTimeSection({ inputs, baseResult, isInProgress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [amount, setAmount] = useState('500000');
  const monthLabel = isInProgress ? 'from today' : 'from loan start';

  const analysis = useMemo(() => {
    if (!Number(amount)) return null;
    return analyzeBestPrepayMonth({ ...inputs, prepayAmount: amount });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs.principal, inputs.annualRatePct, inputs.months, amount]);

  return (
    <>
      <CalculatorField
        label="Prepayment amount (what-if)"
        value={amount}
        onChangeText={setAmount}
        prefix={currencySymbolForLoans().trim()}
        placeholder="500000"
      />

      {!analysis ? (
        <Text style={styles.tinyHint}>
          Enter an amount above to see how the savings curve looks.
        </Text>
      ) : (
        <>
          <MiniResultCard color={colors.accent.gold}>
            <MiniRow
              label="Best month to prepay"
              value={`Month ${analysis.best.month} (${analysis.best.yearLabel})`}
              strong
              valueColor={colors.state.successSurfaceText}
            />
            <MiniRow
              label="Max interest you can save"
              value={formatMoney(analysis.best.interestSaved)}
              strong
              valueColor={colors.accent.income}
            />
            <MiniRow
              label="Vs prepaying at the worst month"
              value={formatMoney(
                analysis.best.interestSaved - analysis.worst.interestSaved,
              )}
              valueColor={colors.state.warningSurfaceText}
            />
          </MiniResultCard>

          <View style={styles.scheduleTable}>
            <View style={styles.scheduleHeader}>
              <Text style={[styles.scheduleCell, styles.scheduleCellYear, styles.scheduleCellHead]}>
                If prepaid ({monthLabel})
              </Text>
              <Text style={[styles.scheduleCell, styles.scheduleCellHead]}>
                Interest saved
              </Text>
              <Text style={[styles.scheduleCell, styles.scheduleCellHead]}>
                Months saved
              </Text>
            </View>
            {analysis.samples.map((s) => {
              const isBest = s.month === analysis.best.month;
              return (
                <View
                  key={s.month}
                  style={[styles.scheduleRow, isBest && styles.bestRow]}
                >
                  <View style={[styles.scheduleCell, styles.scheduleCellYear, styles.scheduleCellYearRow]}>
                    {isBest ? (
                      <AppIcon name="star" size={10} color={colors.accent.gold} strokeWidth={2} filled />
                    ) : (
                      <View style={styles.scheduleCellSpacer} />
                    )}
                    <Text>Mo {s.month} · {s.yearLabel}</Text>
                  </View>
                  <Text style={[styles.scheduleCell, styles.scheduleValPrincipal]}>
                    {formatMoney(s.interestSaved)}
                  </Text>
                  <Text style={styles.scheduleCell}>
                    {formatMonths(s.monthsSaved)}
                  </Text>
                </View>
              );
            })}
          </View>
          <Text style={styles.tinyHint}>
            Every extra rupee kills interest for as many months as remain.
            That's why the curve drops so steeply — waiting one year to
            prepay can cost you tens of thousands in lost savings.
          </Text>
        </>
      )}
    </>
  );
}

// ---- Prepay vs Invest ----
//
// Two scenarios over the same tenure, same total cash outflow:
//   A) Prepay lump → shorten tenure → invest freed EMIs during "free"
//      months at market rate. Final wealth = FV of that annuity.
//   B) Invest lump at market rate for full tenure. Final wealth = A×(1+r)^N.
//
// Break-even market return is the r where both are equal — bisected
// server-side inside compareInvestVsPrepay.
function PrepayVsInvestSection({ inputs, baseResult }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [amount, setAmount]         = useState('500000');
  const [expectedRet, setExpectedRet] = useState('12');

  const comp = useMemo(() => {
    if (!Number(amount) || !Number(expectedRet)) return null;
    return compareInvestVsPrepay({
      ...inputs,
      prepayAmount: amount,
      expectedAnnualReturnPct: expectedRet,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs.principal, inputs.annualRatePct, inputs.months, amount, expectedRet]);

  return (
    <>
      <CalculatorField
        label="Amount to deploy"
        value={amount}
        onChangeText={setAmount}
        prefix={currencySymbolForLoans().trim()}
        placeholder="500000"
      />
      <CalculatorField
        label="Expected market return (post-tax)"
        value={expectedRet}
        onChangeText={setExpectedRet}
        suffix="% / year"
        placeholder="12"
      />

      {/* Quick preset chips for common return assumptions */}
      <Text style={styles.miniLabelInline}>Quick presets</Text>
      <View style={styles.freqRow}>
        {RETURN_PRESETS.map((p) => (
          <TouchableOpacity
            key={p.value}
            onPress={() => setExpectedRet(String(p.value))}
            style={[
              styles.freqChip,
              expectedRet === String(p.value) && styles.freqChipActive,
            ]}
            activeOpacity={0.7}
          >
            <Text
              style={[
                styles.freqChipText,
                expectedRet === String(p.value) && styles.freqChipTextActive,
              ]}
            >
              {p.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {comp ? (
        <>
          <MiniResultCard color={comp.winner === 'prepay' ? colors.accent.income : colors.accent.violet}>
            <MiniRow
              label="Scenario A · Prepay + reinvest freed EMIs"
              value={formatMoney(comp.prepayWealth)}
              strong={comp.winner === 'prepay'}
              valueColor={comp.winner === 'prepay' ? colors.accent.income : colors.text.primary}
            />
            <MiniRow
              label="Scenario B · Invest lump, keep loan"
              value={formatMoney(comp.investWealth)}
              strong={comp.winner === 'invest'}
              valueColor={comp.winner === 'invest' ? colors.accent.violet : colors.text.primary}
            />
            <View style={styles.miniDivider} />
            <MiniRow
              label={comp.winner === 'prepay' ? 'Prepay wins by' : 'Investing wins by'}
              value={formatMoney(comp.delta)}
              strong
              valueColor={comp.winner === 'prepay' ? colors.accent.income : colors.accent.violet}
            />
            <MiniRow
              label="Break-even market return"
              value={
                comp.breakEvenReturn != null
                  ? `${comp.breakEvenReturn.toFixed(2)}% / yr`
                  : 'n/a'
              }
              valueColor={colors.text.muted}
            />
            <View style={styles.miniDivider} />
            <View style={styles.verdictRow}>
              <AppIcon
                name="check"
                size={14}
                color={comp.winner === 'prepay' ? colors.state.successSurfaceText : colors.accent.violet}
                strokeWidth={2.6}
              />
              <Text style={[styles.verdict, {
                color: comp.winner === 'prepay' ? colors.state.successSurfaceText : colors.accent.violet,
              }]}>
                {comp.winner === 'prepay'
                  ? 'Prepaying looks better at this return rate'
                  : 'Investing looks better at this return rate'}
              </Text>
            </View>
          </MiniResultCard>

          {/* Interpretation hint */}
          <Text style={styles.tinyHint}>
            Loan rate: {comp.loanRate}% · Break-even ≈ {comp.breakEvenReturn?.toFixed(1)}%.
            If you realistically expect post-tax returns above the
            break-even, invest. Otherwise, prepay guarantees an equivalent
            "return" with zero risk.
          </Text>
        </>
      ) : (
        <Text style={styles.tinyHint}>
          Enter an amount and expected return above to compare.
        </Text>
      )}

      <Text style={styles.tinyHint}>
        Caveats: (1) Use POST-TAX returns for a fair comparison —
        equity LTCG is 12.5% above ₹1.25L/yr, debt is at slab rate.
        (2) If you get Sec 24(b) home-loan interest deduction (₹2L/yr
        cap), prepaying reduces that tax break slightly. (3) Investment
        returns are uncertain — the "prepay" side is a guaranteed rate.
      </Text>
    </>
  );
}

// Preset market-return chips
const RETURN_PRESETS = [
  { value: 7,  label: 'FD/Debt ~7%'   },
  { value: 10, label: 'Balanced ~10%' },
  { value: 12, label: 'Equity ~12%'   },
  { value: 15, label: 'Optimistic 15%' },
];

// ---- Moratorium (edu loans) ----
function MoratoriumSection({ inputs }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [moratoriumMonths, setMoratoriumMonths] = useState('24');
  const [mode, setMode] = useState('compound');

  const result = useMemo(
    () =>
      applyMoratorium({
        principal: inputs.principal,
        annualRatePct: inputs.annualRatePct,
        moratoriumMonths,
        mode,
      }),
    [inputs.principal, inputs.annualRatePct, moratoriumMonths, mode],
  );

  // After moratorium, the new (higher) principal is amortized normally.
  // `result` is null for unusable input (e.g. a blank rate or an absurd
  // moratorium), in which case there is nothing to recalculate.
  const postMoratorium = useMemo(
    () =>
      result
        ? computeReducingBalanceEMI({
          principal: result.effectivePrincipal,
          annualRatePct: inputs.annualRatePct,
          months: inputs.months,
        })
        : null,
    [result, inputs.annualRatePct, inputs.months],
  );

  return (
    <>
      <CalculatorField
        label="Moratorium period"
        value={moratoriumMonths}
        onChangeText={setMoratoriumMonths}
        suffix="months"
        placeholder="24"
      />
      <View style={styles.methodRow}>
        <MethodPill
          title="Compound"
          subtitle="Interest capitalized monthly (typical)"
          active={mode === 'compound'}
          onPress={() => setMode('compound')}
        />
        <MethodPill
          title="Simple"
          subtitle="Interest × years, added at end"
          active={mode === 'simple'}
          onPress={() => setMode('simple')}
        />
      </View>

      {postMoratorium && (
        <MiniResultCard color={colors.accent.violet}>
          <MiniRow
            label="Interest accrued during moratorium"
            value={formatMoney(result.accruedInterest)}
            valueColor={colors.state.warningSurfaceText}
          />
          <MiniRow
            label="Effective principal (post-moratorium)"
            value={formatMoney(result.effectivePrincipal)}
            strong
          />
          <View style={styles.miniDivider} />
          <MiniRow
            label="Recalculated EMI"
            value={formatMoney(postMoratorium.emi)}
            strong
            valueColor={colors.accent.violet}
          />
          <MiniRow
            label="Total interest over lifetime"
            value={formatMoney(
              result.accruedInterest + postMoratorium.totalInterest,
            )}
          />
        </MiniResultCard>
      )}
      <Text style={styles.tinyHint}>
        Most Indian education loans compound interest during study —
        interest accrues monthly and gets added to your principal, making
        the loan bigger before you even start repaying. Pay off some
        interest during the moratorium if you can afford it.
      </Text>
    </>
  );
}

// ---- Rate Change What-If ----
function RateChangeSection({ inputs, baseResult, isInProgress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [newRate, setNewRate] = useState(String(Number(inputs.annualRatePct) + 1));
  const [changeAtMonth, setChangeAtMonth] = useState('12');
  const monthSuffix = isInProgress ? 'from today' : `of ${baseResult.months}`;

  const scenario = useMemo(() => {
    if (!Number(newRate)) return null;
    return computeRateChange({
      ...inputs,
      newAnnualRatePct: newRate,
      changeAtMonth,
    });
  }, [inputs, newRate, changeAtMonth]);

  return (
    <>
      <CalculatorField
        label="New interest rate"
        value={newRate}
        onChangeText={setNewRate}
        suffix="%"
        placeholder="9.5"
      />
      <CalculatorField
        label="Rate changes at month #"
        value={changeAtMonth}
        onChangeText={setChangeAtMonth}
        suffix={monthSuffix}
        placeholder="12"
      />

      {scenario && (
        <MiniResultCard color={colors.accent.investment}>
          <MiniRow
            label="Balance at change point"
            value={formatMoney(scenario.balanceAtChange)}
          />
          <MiniRow
            label="Original EMI"
            value={formatMoney(scenario.originalEMI)}
          />
          <MiniRow
            label="New EMI (after change)"
            value={formatMoney(scenario.newEMI)}
            strong
            valueColor={
              scenario.newEMI > scenario.originalEMI ? colors.accent.expense : colors.accent.income
            }
          />
          <View style={styles.miniDivider} />
          <MiniRow
            label="Total interest (original path)"
            value={formatMoney(scenario.originalTotalInterest)}
          />
          <MiniRow
            label="Total interest (new path)"
            value={formatMoney(scenario.newTotalInterest)}
          />
          <MiniRow
            label={scenario.interestDelta >= 0 ? 'Extra interest cost' : 'Interest saved'}
            value={formatMoney(Math.abs(scenario.interestDelta))}
            valueColor={scenario.interestDelta >= 0 ? colors.accent.expense : colors.accent.income}
            strong
          />
        </MiniResultCard>
      )}
      <Text style={styles.tinyHint}>
        Home loans in India are typically floating-rate and reset every 3
        months to the RBI repo-linked rate. A 1% rise on a ₹50L / 20-year
        loan can add lakhs to total interest.
      </Text>
    </>
  );
}

// ---- Balance Transfer ----
function BalanceTransferSection({
  defaultBalance,
  defaultRate,
  defaultRemainingMonths,
}) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [balance, setBalance] = useState(String(defaultBalance ?? ''));
  const [curRate, setCurRate] = useState(String(defaultRate ?? ''));
  const [remainingMonths, setRemainingMonths] = useState(
    String(defaultRemainingMonths ?? 60),
  );
  const [newRate, setNewRate] = useState('');
  const [transferFeePct, setTransferFeePct] = useState('1');

  const result = useMemo(() => {
    if (!Number(newRate)) return null;
    return compareBalanceTransfer({
      outstandingBalance: balance,
      currentRatePct: curRate,
      remainingMonths,
      newRatePct: newRate,
      transferFeePct,
    });
  }, [balance, curRate, remainingMonths, newRate, transferFeePct]);

  return (
    <>
      <Text style={styles.subheader}>Your current situation</Text>
      <CalculatorField
        label="Outstanding balance"
        value={balance}
        onChangeText={setBalance}
        prefix={currencySymbolForLoans().trim()}
      />
      <CalculatorField
        label="Current rate"
        value={curRate}
        onChangeText={setCurRate}
        suffix="%"
      />
      <CalculatorField
        label="Remaining months"
        value={remainingMonths}
        onChangeText={setRemainingMonths}
        suffix="months"
      />

      <Text style={styles.subheader}>New lender's offer</Text>
      <CalculatorField
        label="Offered rate"
        value={newRate}
        onChangeText={setNewRate}
        suffix="%"
        placeholder="8.0"
      />
      <CalculatorField
        label="Transfer fee"
        value={transferFeePct}
        onChangeText={setTransferFeePct}
        suffix="% of balance"
        placeholder="1"
      />

      {result && (
        <MiniResultCard color={result.worthwhile ? colors.accent.income : colors.accent.expense}>
          <MiniRow
            label="Current EMI"
            value={formatMoney(result.currentEMI)}
          />
          <MiniRow
            label="New EMI"
            value={formatMoney(result.newEMI)}
            strong
          />
          <MiniRow
            label="Monthly saving"
            value={
              result.monthlySavings > 0
                ? formatMoney(result.monthlySavings)
                : '—'
            }
            valueColor={result.monthlySavings > 0 ? colors.accent.income : colors.text.muted}
          />
          <View style={styles.miniDivider} />
          <MiniRow
            label="Transfer fee"
            value={formatMoney(result.transferFee)}
            valueColor={colors.state.warningSurfaceText}
          />
          <MiniRow
            label="Interest saved (over remaining)"
            value={formatMoney(result.interestSaved)}
          />
          <MiniRow
            label={result.totalSavings >= 0 ? 'Net savings' : 'Net loss'}
            value={formatMoney(Math.abs(result.totalSavings))}
            valueColor={result.totalSavings >= 0 ? colors.accent.income : colors.accent.expense}
            strong
          />
          <View style={styles.miniDivider} />
          <MiniRow
            label="Break-even month"
            value={
              isFinite(result.breakEvenMonth)
                ? `${result.breakEvenMonth} months`
                : 'Never (savings < fee)'
            }
          />
          <View style={styles.verdictRow}>
            <AppIcon
              name={result.worthwhile ? 'check' : 'x'}
              size={14}
              color={result.worthwhile ? colors.state.successSurfaceText : colors.state.errorText}
              strokeWidth={2.6}
            />
            <Text style={[styles.verdict, {
              color: result.worthwhile ? colors.state.successSurfaceText : colors.state.errorText,
            }]}>
              {result.worthwhile
                ? 'Transfer looks worthwhile'
                : 'Not worth transferring at these terms'}
            </Text>
          </View>
        </MiniResultCard>
      )}
      <Text style={styles.tinyHint}>
        Break-even month = fee ÷ monthly saving. If you'll still hold the
        loan well past that month, transfer wins. Also confirm the new
        rate isn't a "teaser" that resets after 6–12 months.
      </Text>
    </>
  );
}

// ============================================================================
// Small presentational helpers
// ============================================================================

function MethodPill({ title, subtitle, active, disabled, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      onPress={disabled ? undefined : onPress}
      activeOpacity={disabled ? 1 : 0.7}
      style={[
        styles.methodPill,
        active && styles.methodPillActive,
        disabled && styles.methodPillDisabled,
      ]}
    >
      <Text
        style={[
          styles.methodPillTitle,
          active && styles.methodPillTitleActive,
          disabled && styles.methodPillTitleDisabled,
        ]}
      >
        {title}
      </Text>
      <Text
        style={[
          styles.methodPillSub,
          disabled && styles.methodPillTitleDisabled,
        ]}
      >
        {subtitle}
      </Text>
    </TouchableOpacity>
  );
}

function MiniResultCard({ color, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.miniCard, { borderColor: withAlpha(color, 0.33) }]}>
      {children}
    </View>
  );
}

function MiniRow({ label, value, valueColor, strong }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.miniRow}>
      <Text style={styles.miniLabel}>{label}</Text>
      <Text
        style={[
          styles.miniValue,
          strong && styles.miniValueStrong,
          valueColor && { color: valueColor },
        ]}
      >
        {value}
      </Text>
    </View>
  );
}

// ============================================================================
// Styles
// ============================================================================
const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  headerLink: { paddingHorizontal: 6 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },

  // Banner shown when the calculator was opened from a loan via LoanDetail.
  // Deliberately subtle — informative without competing with the input fields.
  seedBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    backgroundColor: c.state.infoSurface,
    borderRadius: 18,
    padding: 14,
  },
  seedBannerTitle: { fontSize: 13, fontWeight: '700', color: c.state.infoSurfaceText },
  seedBannerSub:   { fontSize: 12.5, color: c.state.infoSurfaceText, marginTop: 2, lineHeight: 17 },

  subheader: { fontSize: 12.5, fontWeight: '600', color: c.text.muted, marginTop: 4 },

  // Loan type chips
  typeScroll: { marginHorizontal: -16 },
  typeRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16 },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  typeChipActive: { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  typeChipText:   { fontSize: 13, color: c.text.secondary, fontWeight: '600' },
  typeChipTextActive: { color: c.accent.primary, fontWeight: '700' },

  // Method pills (prepayment strategy, moratorium mode)
  methodRow: { flexDirection: 'row', gap: 8 },
  methodPill: {
    flex: 1,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 14,
    padding: 12,
  },
  methodPillActive:   { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  methodPillDisabled: { opacity: 0.4 },
  methodPillTitle:    { fontSize: 14, fontWeight: '700', color: c.text.primary },
  methodPillTitleActive: { color: c.accent.primary },
  methodPillTitleDisabled: { color: c.text.muted },
  methodPillSub:      { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },

  // Effective rate card
  effectiveCard: { backgroundColor: c.state.warningSurface, borderColor: 'transparent', gap: 6 },
  effectiveLabel: { color: c.state.warningSurfaceText },
  effectiveValue: { fontSize: 26, fontWeight: '800', color: c.state.warningSurfaceText, fontVariant: ['tabular-nums'] },
  effectiveNote: { color: c.state.warningSurfaceText },

  // What if you pay more
  payMoreCard: { gap: 8 },
  payMoreTiles: { flexDirection: 'row', gap: 10, marginTop: 4 },
  payMoreTile: { flex: 1, minWidth: 0, backgroundColor: c.state.successSurface, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
  payMoreValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.4, fontVariant: ['tabular-nums'], marginTop: 2 },

  scenariosNote: { marginTop: 4 },

  // Past-year row style (in year-by-year breakdown)
  pastRow:  { opacity: 0.55 },
  pastText: { textDecorationLine: 'line-through', color: c.text.secondary },

  // Mini result cards (used inside sections)
  miniCard: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    gap: 6,
  },
  miniRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  miniLabel:      { fontSize: 12.5, color: c.text.secondary, flex: 1 },
  miniValue:      { fontSize: 13, color: c.text.primary, fontWeight: '600', marginLeft: 8, fontVariant: ['tabular-nums'] },
  miniValueStrong:{ fontWeight: '800', fontSize: 14 },
  miniDivider:    { height: 1, backgroundColor: c.border.subtle, marginVertical: 4 },
  verdict:        { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  verdictRow:     { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 },

  tinyHint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  miniLabelInline: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },

  // Frequency chips (monthly / quarterly / half-yearly / yearly)
  freqRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  freqChip: {
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  freqChipActive:     { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  freqChipText:       { fontSize: 13, color: c.text.secondary, fontWeight: '600' },
  freqChipTextActive: { color: c.accent.primary, fontWeight: '700' },

  // Custom prepayments list
  customList: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 14,
    padding: 6,
  },
  customRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6, paddingHorizontal: 8,
  },
  customCell:       { fontSize: 12.5, color: c.text.secondary, flex: 0.7, fontWeight: '600' },
  customCellAmount: { fontSize: 13, color: c.text.primary, flex: 1, textAlign: 'right', fontWeight: '700', fontVariant: ['tabular-nums'] },
  customRemove: {
    marginLeft: 10, width: 24, height: 24,
    borderRadius: 12, backgroundColor: c.state.errorSurface,
    alignItems: 'center', justifyContent: 'center',
  },
  customRemoveText: { color: c.state.errorText, fontSize: 16, fontWeight: '700', lineHeight: 16 },
  customTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1, borderTopColor: c.border.subtle,
    paddingHorizontal: 8, paddingVertical: 8, marginTop: 4,
  },
  customTotalLabel: { fontSize: 12.5, color: c.text.secondary, fontWeight: '700' },
  customTotalValue: { fontSize: 14, color: c.text.primary, fontWeight: '800', fontVariant: ['tabular-nums'] },

  customAddRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  customAddBtn: {
    backgroundColor: c.accent.primary,
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 14,
  },
  customAddBtnText: { color: c.text.inverse, fontSize: 13, fontWeight: '700' },

  // Compact inline input (used inside "Add prepayment" row)
  tinyInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    backgroundColor: c.bg.surface,
    borderWidth: 1, borderColor: c.border.subtle,
    borderRadius: 14,
    paddingHorizontal: 10,
  },
  tinyInputAffix: { fontSize: 14, fontWeight: '700', color: c.text.muted, marginRight: 4 },
  tinyInput: { flex: 1, minWidth: 0, fontSize: 14, color: c.text.primary, padding: 0 },

  // Schedule
  scheduleTable: { paddingHorizontal: 0 },
  scheduleHeader: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle,
  },
  scheduleRow: {
    flexDirection: 'row',
    paddingVertical: 8,
    borderBottomWidth: 1, borderBottomColor: c.border.subtle,
  },
  scheduleCell:      { flex: 1, fontSize: 12, color: c.text.primary, textAlign: 'right', fontVariant: ['tabular-nums'] },
  scheduleCellHead:  { fontWeight: '600', color: c.text.muted, fontSize: 12 },
  scheduleCellYear:  { flex: 0.4, textAlign: 'left', color: c.text.secondary, fontWeight: '600' },
  scheduleCellYearRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  scheduleCellSpacer: { width: 10 },
  scheduleValPrincipal: { color: c.state.infoSurfaceText },
  scheduleValInterest:  { color: c.state.warningSurfaceText },
  bestRow: {
    backgroundColor: c.state.warningSurface,
    borderRadius: 6,
  },
  scheduleFooter: {
    fontSize: 12.5, lineHeight: 17, color: c.text.secondary,
    marginTop: 8, textAlign: 'center',
  },
});
