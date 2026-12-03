// ----------------------------------------------------------------------------
// SIP planner
//
// Formula (Future Value of a monthly SIP, ANNUITY-DUE convention):
//     FV = P × [((1+r)^n − 1) / r] × (1+r)
//   where
//     P = monthly investment
//     r = monthly rate = (annual % / 12) / 100
//     n = total months = years × 12
//
// The trailing "× (1+r)" is the "annuity due" factor — contributions at
// the START of each month, matching Groww / Zerodha / AMFI's own SIP
// calculators. We now delegate to `lib/fire.js:fvMonthlyAnnuity` so this
// screen and the FIRE screen produce IDENTICAL futures for identical
// inputs (previously they disagreed by roughly one month's compounding).
// Edge case: r = 0 → FV = P × n.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  Platform,
} from 'react-native';

import CalculatorField from '../components/CalculatorField';
import CalculatorScenarioManager from '../components/CalculatorScenarioManager';
import {
  BigValue, CalcCard, FieldRow, Note, SectionLabel, SpacedRow, SplitBar, StatText, StatusPill, formatRupeesCompact,
} from '../components/CalculatorUi';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { STORAGE_KEYS } from '../constants';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { LIMITS, checkNumber, enterPrompt, missingFields } from '../lib/calcChecks';
import { fvLumpSum, fvMonthlyAnnuityWithStepUp } from '../lib/fire';

function computeSIP(monthlyStr, returnStr, yearsStr, stepUpStr, lumpSumStr, inflationStr, goalStr) {
  const P = parseFloat(monthlyStr);
  const annualReturn = parseFloat(returnStr);
  const years = parseFloat(yearsStr);
  const stepUp = parseFloat(stepUpStr) || 0;
  const lumpSum = parseFloat(lumpSumStr) || 0;
  const inflation = parseFloat(inflationStr) || 0;
  const goal = parseFloat(goalStr) || 0;

  if (!isFinite(P) || P <= 0) return { ok: false };
  if (!isFinite(annualReturn) || annualReturn < 0) return { ok: false };
  if (!isFinite(years) || years <= 0) return { ok: false };

  const n = Math.round(years * 12);

  if (stepUp < 0 || inflation < 0 || lumpSum < 0 || goal < 0) return { ok: false };
  const lumpSumFuture = fvLumpSum(lumpSum, annualReturn, years);
  const futureValue = fvMonthlyAnnuityWithStepUp(P, annualReturn, years, stepUp) + lumpSumFuture;
  let invested = lumpSum;
  for (let month = 0; month < n; month++) {
    invested += P * Math.pow(1 + stepUp / 100, Math.floor(month / 12));
  }
  const returns = futureValue - invested;
  const todayValue = futureValue / Math.pow(1 + inflation / 100, years);
  const unitSipFuture = fvMonthlyAnnuityWithStepUp(1, annualReturn, years, stepUp);
  const requiredMonthly = goal > 0 ? Math.max(0, (goal - lumpSumFuture) / unitSipFuture) : null;

  return {
    ok: true,
    invested,
    returns,
    futureValue,
    todayValue,
    requiredMonthly,
    goalShortfall: goal > 0 ? Math.max(0, goal - futureValue) : null,
    months: n,
  };
}

function formatMoney(n) {
  if (!isFinite(n)) return '—';
  return '₹ ' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function SIPCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [monthly,  setMonthly]  = useState('10000');
  const [expected, setExpected] = useState('12');
  const [years,    setYears]    = useState('10');
  const [stepUp, setStepUp] = useState('10');
  const [lumpSum, setLumpSum] = useState('0');
  const [inflation, setInflation] = useState('6');
  const [goal, setGoal] = useState('');

  const result = useMemo(
    () => computeSIP(monthly, expected, years, stepUp, lumpSum, inflation, goal),
    [monthly, expected, years, stepUp, lumpSum, inflation, goal],
  );

  const investedPct = result.ok
    ? (result.invested / result.futureValue) * 100
    : 50;

  const loadScenario = (saved) => {
    setMonthly(saved.monthly ?? '');
    setExpected(saved.expected ?? '');
    setYears(saved.years ?? '');
    setStepUp(saved.stepUp ?? '0');
    setLumpSum(saved.lumpSum ?? '0');
    setInflation(saved.inflation ?? '0');
    setGoal(saved.goal ?? '');
  };

  const goalAmount = Number(goal) || 0;
  const targetShort = result.ok && result.goalShortfall > 0;

  return (
    <KeyboardSafeView style={{ flex: 1 }}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <CalcCard>
          <SectionLabel>{result.ok ? `Future value in ${Number(years)} years` : 'Future value'}</SectionLabel>
          <BigValue color={colors.accent.investment}>{result.ok ? formatRupeesCompact(result.futureValue) : '—'}</BigValue>
          {result.ok ? (
            <>
              <SplitBar
                first={investedPct}
                second={100 - investedPct}
                firstColor={colors.accent.transfer}
                secondColor={colors.accent.income}
              />
              <SpacedRow>
                <StatText label="Invested" value={formatRupeesCompact(result.invested)} />
                <StatText label="Returns" value={formatRupeesCompact(result.returns)} color={colors.accent.income} />
              </SpacedRow>
              <Note>Worth {formatRupeesCompact(result.todayValue)} in today's money.</Note>
            </>
          ) : (
            <Note>
              {enterPrompt(missingFields([
                ['Monthly investment', monthly],
                ['Duration', years],
              ])) || (expected.trim() === '' ? 'Enter expected return' : 'Check the values below')}
            </Note>
          )}
        </CalcCard>

        <CalculatorField
          label="Monthly investment"
          value={monthly}
          onChangeText={setMonthly}
          prefix="₹"
          placeholder="10000"
          warning={checkNumber(monthly, { label: 'Monthly investment', positive: true })}
        />
        <CalculatorField
          label="Existing lump sum"
          value={lumpSum}
          onChangeText={setLumpSum}
          prefix="₹"
          placeholder="0"
        />
        <FieldRow>
          <CalculatorField
            label="Annual SIP step-up"
            value={stepUp}
            onChangeText={setStepUp}
            suffix="%"
            placeholder="10"
            warning={checkNumber(stepUp, { label: 'Step-up', max: LIMITS.stepUpPct, unit: '%' })}
          />
          <CalculatorField
            label="Expected return"
            value={expected}
            onChangeText={setExpected}
            suffix="%"
            placeholder="12"
            warning={checkNumber(expected, { label: 'Return', max: LIMITS.annualReturnPct, unit: '%' })}
          />
        </FieldRow>
        <FieldRow>
          <CalculatorField
            label="Expected inflation"
            value={inflation}
            onChangeText={setInflation}
            suffix="%"
            placeholder="6"
            warning={checkNumber(inflation, { label: 'Inflation', max: LIMITS.inflationPct, unit: '%' })}
          />
          <CalculatorField
            label="Duration"
            value={years}
            onChangeText={setYears}
            suffix="yrs"
            placeholder="10"
            warning={checkNumber(years, { label: 'Duration', positive: true, max: LIMITS.tenureYears, unit: ' years' })}
          />
        </FieldRow>
        <CalculatorField
          label="Target corpus (optional)"
          value={goal}
          onChangeText={setGoal}
          prefix="₹"
          placeholder="5000000"
        />

        {result.ok && result.requiredMonthly != null ? (
          <View style={styles.statusCard}>
            <View style={styles.statusCopy}>
              <Text style={styles.statusName}>Target status</Text>
              <Note>
                {targetShort
                  ? `${formatRupeesCompact(result.goalShortfall)} short of your ${formatRupeesCompact(goalAmount)} target. A SIP of ${formatRupeesCompact(result.requiredMonthly)} a month would reach it.`
                  : `This plan passes your ${formatRupeesCompact(goalAmount)} target.`}
              </Note>
            </View>
            <StatusPill
              label={targetShort ? 'Short' : 'On track'}
              background={targetShort ? colors.state.errorSurface : colors.state.successSurface}
              color={targetShort ? colors.accent.expense : colors.accent.income}
            />
          </View>
        ) : null}

        {result.ok ? (
          <CalculatorScenarioManager
            storageKey={STORAGE_KEYS.sip_scenarios}
            inputs={{ monthly, expected, years, stepUp, lumpSum, inflation, goal }}
            metrics={[
              { label: 'Monthly SIP', value: formatMoney(Number(monthly)) },
              { label: 'Future value', value: formatMoney(result.futureValue) },
              { label: "Today's value", value: formatMoney(result.todayValue) },
            ]}
            onLoad={loadScenario}
          />
        ) : null}
        <Note>
          Projections assume a constant return and annual step-up. Today's value adjusts for inflation; taxes and market volatility are not included.
        </Note>
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  statusCopy: { flex: 1, minWidth: 0 },
  statusName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
});
