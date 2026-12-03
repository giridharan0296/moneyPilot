// ----------------------------------------------------------------------------
// FireCalculatorScreen — Financial Independence / Retirement estimator.
//
// A "what-if" tool for planning early retirement:
//   1. Enter age, target retirement age, current savings, monthly SIP,
//      monthly expense, expected return %, inflation %, withdrawal rate %.
//   2. See:
//        - your FIRE Number (today AND inflation-adjusted for retirement)
//        - projected corpus at target age (nominal + real / today's rupees)
//        - on-track / off-track banner
//        - years to FI given current SIP
//        - required SIP to hit target retirement age
//        - year-by-year corpus vs FIRE-target progression
//   3. One-tap "Auto-fill from my data": pulls current savings from your
//      NetWorth assets, monthly expense from your last 6 months of expense
//      transactions, and monthly SIP from your last 6 months of investment
//      transactions.
//
// Pure state, no persistence — matches the TaxCalculator UX. Users treat
// this as a what-if slider, not a saved plan.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  View,
} from 'react-native';
import Svg, { Polyline, Circle, Text as SvgText } from 'react-native-svg';

import { useNetWorth } from '../contexts/NetWorthContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import CalculatorField from '../components/CalculatorField';
import {
  BigValue, CalcCard, Disclosure, FieldRow, KvCard, KvRow, Note, ProgressBar,
  SectionHead, SectionLabel, SpacedRow, StatText, StatusPill, TextLink, formatRupeesCompact,
} from '../components/CalculatorUi';
import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import KeyboardSafeView from '../components/KeyboardSafeView';
import {
  computeFire,
  corpusSeries,
  averageMonthlyAmount,
  effectiveAnnualExpense,
} from '../lib/fire';

// Categories in NetWorth that count as "already invested" for the
// starting corpus. Cash & Bank NOT included because those are
// emergency-fund style, not compounding growth-oriented capital.
const INVESTED_ASSET_CATEGORIES = [
  'investments', 'realestate', 'gold', 'fixed',
];

export default function FireCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { assets } = useNetWorth();
  const { expenses, investments } = useTransactions();

  // ---- Inputs (all strings so empty state feels natural) -------------------
  const [currentAge,     setCurrentAge]     = useState('30');
  const [retirementAge,  setRetirementAge]  = useState('55');
  const [currentSavings, setCurrentSavings] = useState('');
  const [monthlySIP,     setMonthlySIP]     = useState('');
  const [monthlyExpense, setMonthlyExpense] = useState('');
  const [expectedReturn, setExpectedReturn] = useState('12');
  const [inflation,      setInflation]      = useState('6');
  const [withdrawal,     setWithdrawal]     = useState('4');
  // Modern refinements — hidden behind "Advanced" so defaults stay simple.
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [sipStepUp, setSipStepUp] = useState('10');
  const [retireSpendPct, setRetireSpendPct] = useState('100');
  const [otherIncome, setOtherIncome] = useState('0');

  // ---- Auto-fill --------------------------------------------------------
  const suggestedSavings = useMemo(() => {
    const set = new Set(INVESTED_ASSET_CATEGORIES);
    let sum = 0;
    for (const a of assets) if (set.has(a.categoryId)) sum += Number(a.value) || 0;
    return sum;
  }, [assets]);

  const suggestedExpense = useMemo(
    () => Math.round(averageMonthlyAmount(expenses, 6)),
    [expenses],
  );
  const suggestedSIP = useMemo(
    () => Math.round(averageMonthlyAmount(investments, 6)),
    [investments],
  );

  const autoFillAll = () => {
    if (suggestedSavings > 0) setCurrentSavings(String(Math.round(suggestedSavings)));
    if (suggestedExpense > 0) setMonthlyExpense(String(suggestedExpense));
    if (suggestedSIP     > 0) setMonthlySIP(String(suggestedSIP));
  };

  const resetAll = () => {
    setCurrentAge('30');
    setRetirementAge('55');
    setCurrentSavings('');
    setMonthlySIP('');
    setMonthlyExpense('');
    setExpectedReturn('12');
    setInflation('6');
    setWithdrawal('4');
    setSipStepUp('10');
    setRetireSpendPct('100');
    setOtherIncome('0');
  };

  const fireInputs = useMemo(() => ({
    currentAge:          Number(currentAge)     || 0,
    retirementAge:       Number(retirementAge)  || 0,
    currentSavings:      Number(currentSavings) || 0,
    monthlyInvestment:   Number(monthlySIP)     || 0,
    monthlyExpense:      Number(monthlyExpense) || 0,
    expectedReturnPct:   Number(expectedReturn) || 0,
    inflationPct:        Number(inflation)      || 0,
    withdrawalPct:       Number(withdrawal)     || 0,
    sipStepUpPct:        Number(sipStepUp)      || 0,
    retirementSpendPct:  Number(retireSpendPct) || 100,
    otherMonthlyIncome:  Number(otherIncome)    || 0,
  }), [
    currentAge, retirementAge, currentSavings, monthlySIP, monthlyExpense,
    expectedReturn, inflation, withdrawal, sipStepUp, retireSpendPct, otherIncome,
  ]);

  // ---- Derived -----------------------------------------------------------
  const result = useMemo(() => computeFire(fireInputs), [fireInputs]);

  const annualForSeries = useMemo(
    () =>
      effectiveAnnualExpense({
        monthlyExpense: fireInputs.monthlyExpense,
        retirementSpendPct: fireInputs.retirementSpendPct,
        otherMonthlyIncome: fireInputs.otherMonthlyIncome,
      }),
    [fireInputs],
  );

  const series = useMemo(
    () =>
      corpusSeries({
        currentSavings:    fireInputs.currentSavings,
        monthlyInvestment: fireInputs.monthlyInvestment,
        expectedReturnPct: fireInputs.expectedReturnPct,
        inflationPct:      fireInputs.inflationPct,
        annualExpense:     annualForSeries,
        withdrawalPct:     fireInputs.withdrawalPct,
        currentAge:        fireInputs.currentAge,
        years:             Math.max(1, fireInputs.retirementAge - fireInputs.currentAge),
        sipStepUpPct:      fireInputs.sipStepUpPct,
      }),
    [fireInputs, annualForSeries],
  );

  const rec = recommendation(result, themeColors);
  const hasBasicInputs = fireInputs.monthlyExpense > 0
                     && fireInputs.retirementAge > fireInputs.currentAge;

  const fundedPct = Math.round(result.progress * 100);
  const yearsToFiKnown = Number.isFinite(result.yearsToFI);

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {/* -- Result ---------------------------------------------------------- */}
        <CalcCard>
          <SpacedRow>
            <SectionLabel>{hasBasicInputs ? `FIRE target at ${retirementAge}` : 'FIRE target'}</SectionLabel>
            {hasBasicInputs ? (
              <StatusPill
                label={`${fundedPct}% funded`}
                background={result.onTrack ? themeColors.state.successSurface : themeColors.state.warningSurface}
                color={result.onTrack ? themeColors.accent.income : themeColors.state.warningSurfaceText}
              />
            ) : null}
          </SpacedRow>
          <BigValue>{hasBasicInputs ? formatRupeesCompact(result.fireFuture) : '—'}</BigValue>
          {hasBasicInputs ? (
            <>
              <ProgressBar
                percent={result.progress * 100}
                color={result.onTrack ? themeColors.accent.income : themeColors.accent.warning}
              />
              <SpacedRow>
                <StatText label="Projected" value={formatRupeesCompact(result.projected)} />
                {result.onTrack ? (
                  <StatText label="Surplus" value={formatRupeesCompact(result.surplus)} color={themeColors.accent.income} />
                ) : (
                  <StatText label="Short by" value={formatRupeesCompact(result.shortfall)} color={themeColors.accent.expense} />
                )}
              </SpacedRow>
              <CorpusChart series={series} />
              {series.length > 1 ? (
                <SpacedRow>
                  <Note>Age {series[0].age}</Note>
                  <Note>Corpus growth against target</Note>
                  <Note>Age {series[series.length - 1].age}</Note>
                </SpacedRow>
              ) : null}
            </>
          ) : (
            <Note>Enter your monthly living expense and a retirement age later than your current age.</Note>
          )}
        </CalcCard>

        {/* -- Recommendation -------------------------------------------------- */}
        {hasBasicInputs && rec.title ? (
          <View style={[styles.recCard, { backgroundColor: rec.surface }]}>
            <View style={styles.recTitleRow}>
              {rec.icon ? (
                <AppIcon name={rec.icon} size={16} color={rec.textColor} strokeWidth={2.2} />
              ) : null}
              <Text style={[styles.recTitle, { color: rec.textColor }]}>{rec.title}</Text>
            </View>
            <Note>{rec.body}</Note>
          </View>
        ) : null}

        {/* -- Timeline -------------------------------------------------------- */}
        <View>
          <SectionHead label="Timeline" />
          <FieldRow>
            <CalculatorField label="Current age" value={currentAge} onChangeText={setCurrentAge} />
            <CalculatorField label="Retire at" value={retirementAge} onChangeText={setRetirementAge} />
          </FieldRow>
        </View>

        {/* -- Money ----------------------------------------------------------- */}
        <View>
          <SectionHead label="Money">
            <TextLink label="Auto-fill from my data" onPress={autoFillAll} />
          </SectionHead>
          <View style={styles.fields}>
            <Note>
              Uses your invested assets ({formatRupeesCompact(suggestedSavings)}), average monthly expense ({formatRupeesCompact(suggestedExpense)}) and average monthly SIP ({formatRupeesCompact(suggestedSIP)}).
            </Note>
            <CalculatorField
              label="Current savings and investments"
              value={currentSavings}
              onChangeText={setCurrentSavings}
              prefix="₹"
              placeholder="0"
              hint="Total investible wealth today, excluding your home"
            />
            <CalculatorField
              label="Monthly investment (SIP)"
              value={monthlySIP}
              onChangeText={setMonthlySIP}
              prefix="₹"
              placeholder="0"
              hint="What you invest every month, on average"
            />
            <CalculatorField
              label="Monthly living expense"
              value={monthlyExpense}
              onChangeText={setMonthlyExpense}
              prefix="₹"
              placeholder="0"
              hint="What you spend per month today, in today's rupees"
            />
          </View>
        </View>

        {/* -- Assumptions ----------------------------------------------------- */}
        <View>
          <SectionHead label="Assumptions">
            <HelpSheet
              title="FIRE assumptions"
              summary="FIRE means financial independence, retire early. Your estimate is a scenario, not a guarantee. Change the assumptions to match your situation."
              items={['Return is the expected long-term annual growth rate.', 'Inflation reduces future purchasing power.', 'A 4% withdrawal rate equals about 25× annual expenses.', 'SIP step-up increases investments every year; other retirement income reduces the corpus needed.']}
            />
            <TextLink
              label={showAdvanced ? 'Hide advanced' : 'Show advanced'}
              onPress={() => setShowAdvanced((v) => !v)}
            />
          </SectionHead>
          <View style={styles.fields}>
            <FieldRow>
              <CalculatorField label="Return" value={expectedReturn} onChangeText={setExpectedReturn} suffix="%" />
              <CalculatorField label="Inflation" value={inflation} onChangeText={setInflation} suffix="%" />
            </FieldRow>
            <FieldRow>
              <CalculatorField label="Withdraw" value={withdrawal} onChangeText={setWithdrawal} suffix="%" />
              <CalculatorField label="SIP step-up" value={sipStepUp} onChangeText={setSipStepUp} suffix="%" />
            </FieldRow>
            {showAdvanced ? (
              <>
                <CalculatorField label="Spending in retirement" value={retireSpendPct} onChangeText={setRetireSpendPct} suffix="%" hint="Share of today's expense you expect to keep spending" />
                <CalculatorField
                  label="Other retirement income (monthly)"
                  value={otherIncome}
                  onChangeText={setOtherIncome}
                  prefix="₹"
                  placeholder="0"
                  hint="Pension, rental, part-time. Reduces the corpus you need."
                />
              </>
            ) : null}
          </View>
        </View>

        {/* -- Every other result ---------------------------------------------- */}
        {hasBasicInputs ? (
          <Disclosure
            title="All results"
            subtitle="Years to FI, required SIP, Coast FIRE and more"
            icon="list"
            accent={themeColors.accent.investment}
          >
            <KvCard>
              <KvRow label="FIRE number (today)" hint={`Corpus needed at ${withdrawal || 4}% withdrawal`} value={formatRupeesCompact(result.fireToday)} />
              <KvRow label="FIRE number (at retirement)" hint="Inflation-adjusted" value={formatRupeesCompact(result.fireFuture)} />
              <KvRow label="Projected corpus" hint={`In future rupees, at age ${retirementAge}`} value={formatRupeesCompact(result.projected)} />
              <KvRow label="In today's rupees" hint="Same corpus, purchasing power today" value={formatRupeesCompact(result.projectedReal)} />
              <KvRow
                label="Years to FI"
                hint={yearsToFiKnown ? `At current SIP, FI at age ${result.fiAge.toFixed(0)}` : "Won't reach FI in 60 years at current SIP"}
                value={yearsToFiKnown ? String(Number(result.yearsToFI.toFixed(1))) : '—'}
              />
              <KvRow
                label="Required SIP"
                hint={
                  result.requiredSIP === 0
                    ? "You're already there, no more SIP needed"
                    : fireInputs.sipStepUpPct > 0
                      ? `Starting SIP, then +${fireInputs.sipStepUpPct}% a year`
                      : `To hit target by age ${retirementAge}`
                }
                value={formatRupeesCompact(result.requiredSIP)}
              />
              <KvRow
                label="Coast FIRE"
                hint={result.canCoast ? 'Already there: you can stop SIPs and still hit FI' : 'Corpus needed today with no further SIPs'}
                value={formatRupeesCompact(result.coastFire)}
              />
              <KvRow
                label="Effective annual spend"
                hint={
                  result.annualExpenseToday !== result.annualExpense
                    ? `After retirement spend and other income (was ${formatRupeesCompact(result.annualExpenseToday)})`
                    : 'Expense used for FIRE number'
                }
                value={formatRupeesCompact(result.annualExpense)}
              />
            </KvCard>
            {fireInputs.sipStepUpPct > 0 && fireInputs.monthlyInvestment > 0 ? (
              <Note>
                With {fireInputs.sipStepUpPct}% annual step-up, your SIP grows to about {formatRupeesCompact(result.finalMonthlySIP)} a month near retirement.
              </Note>
            ) : null}
          </Disclosure>
        ) : null}

        <Note>
          A projection based on constant returns and inflation, with optional SIP step-up and retirement-spend adjustments. Not advice: sequence-of-returns risk and taxes can change outcomes, and real markets fluctuate.
        </Note>
        <View style={styles.resetRow}>
          <TextLink label="Reset" onPress={resetAll} />
        </View>
      </ScrollView>
    </KeyboardSafeView>
  );
}

// ---------------------------------------------------------------------------
// Corpus growth chart — twin line (projected vs target).
// ---------------------------------------------------------------------------
function CorpusChart({ series }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [width, setWidth] = useState(0);
  const HEIGHT = 90;
  const PAD = { top: 14, right: 6, bottom: 6, left: 6 };

  if (!series || series.length < 2) {
    return <Text style={styles.chartEmpty}>Enter your numbers to see the projection.</Text>;
  }

  const innerW = Math.max(1, width - PAD.left - PAD.right);
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const maxX = Math.max(...series.map((s) => s.year));
  const maxY = Math.max(
    ...series.map((s) => Math.max(s.corpus, s.target)),
    1,
  );

  const xOf = (x) => PAD.left + (x / Math.max(1, maxX)) * innerW;
  const yOf = (y) => PAD.top + innerH - (y / maxY) * innerH;

  const corpusPath = series.map((s) => `${xOf(s.year)},${yOf(s.corpus)}`).join(' ');
  const targetPath = series.map((s) => `${xOf(s.year)},${yOf(s.target)}`).join(' ');

  // Find crossover (first year corpus >= target). Show a marker there.
  const cross = series.find((s) => s.corpus >= s.target) ?? null;
  const crossX = cross ? xOf(cross.year) : 0;
  const crossAnchor = crossX > width - 32 ? 'end' : crossX < 32 ? 'start' : 'middle';

  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={styles.chart}>
      {width > 0 ? (
        <Svg width={width} height={HEIGHT}>
          <Polyline
            points={targetPath}
            fill="none"
            stroke={themeColors.accent.expense}
            strokeWidth={1.5}
            strokeDasharray="5 5"
          />
          <Polyline
            points={corpusPath}
            fill="none"
            stroke={themeColors.accent.investment}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {cross ? (
            <>
              <Circle
                cx={crossX}
                cy={yOf(cross.corpus)}
                r={4}
                fill={themeColors.accent.income}
                stroke={themeColors.bg.surface}
                strokeWidth={2}
              />
              <SvgText
                x={crossX}
                y={Math.max(9, yOf(cross.corpus) - 8)}
                fontSize={10}
                fontWeight="700"
                fill={themeColors.accent.income}
                textAnchor={crossAnchor}
              >
                FI at {cross.age}
              </SvgText>
            </>
          ) : null}
        </Svg>
      ) : null}
    </View>
  );
}

function recommendation(r, themeColors) {
  if (r.annualExpense === 0) {
    return { icon: null, title: '', body: '', surface: 'transparent', textColor: themeColors.text.primary };
  }
  if (r.onTrack) {
    return {
      icon: 'sparkles',
      title: `You're on track for FI by age ${(r.fiAge).toFixed(0)}`,
      body: `Projected corpus of ${formatRupeesCompact(r.projected)} exceeds the target of ${formatRupeesCompact(r.fireFuture)}. You could also consider retiring earlier — you'd hit the number ${r.fiAge < 999 ? `at age ${r.fiAge.toFixed(0)}` : ''}.`,
      surface: themeColors.state.successSurface,
      textColor: themeColors.state.successSurfaceText,
    };
  }
  if (Number.isFinite(r.yearsToFI)) {
    return {
      icon: 'alert-triangle',
      title: `At current SIP, FI comes at age ${r.fiAge.toFixed(0)}`,
      body: `To hit FI at your target age, invest ${formatRupeesCompact(r.requiredSIP)} a month instead. That closes the ${formatRupeesCompact(r.shortfall)} gap.`,
      surface: themeColors.state.warningSurface,
      textColor: themeColors.state.warningSurfaceText,
    };
  }
  return {
    icon: 'alert-triangle',
    title: 'Current plan won\'t reach FIRE',
    body: `Your target of ${formatRupeesCompact(r.fireFuture)} isn't reachable within 60 years at these inputs. Try increasing your SIP, extending your retirement age, or lowering your expected lifestyle.`,
    surface: themeColors.state.errorSurface,
    textColor: themeColors.state.errorText,
  };
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  fields: { gap: 10 },
  recCard: { borderRadius: 18, padding: 16, gap: 6 },
  recTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  recTitle: { fontSize: 15, fontWeight: '600', flexShrink: 1 },
  chart: { height: 90 },
  chartEmpty: { color: c.text.muted, fontSize: 12.5, textAlign: 'center', paddingVertical: 12 },
  resetRow: { alignItems: 'center', paddingVertical: 4 },
});
