import { useMemo, useState } from 'react';
import { Platform, ScrollView } from 'react-native';

import CalculatorField from '../components/CalculatorField';
import {
  BigValue, CalcCard, FieldRow, KvCard, KvRow, Note, SectionLabel, formatRupees,
} from '../components/CalculatorUi';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { LIMITS, checkNumber, enterPrompt, missingFields } from '../lib/calcChecks';

export default function MISCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [deposit, setDeposit] = useState('1000000');
  const [rate, setRate] = useState('7.4');
  const [years, setYears] = useState('5');

  const missing = missingFields([['Deposit amount', deposit], ['Tenure', years]]);

  const result = useMemo(() => {
    const principal = Number(deposit);
    const annualRate = Number(rate);
    const tenure = Number(years);
    if (principal <= 0 || annualRate < 0 || tenure <= 0) return null;
    const monthlyIncome = principal * (annualRate / 100) / 12;
    return {
      monthlyIncome,
      annualIncome: monthlyIncome * 12,
      totalInterest: monthlyIncome * 12 * tenure,
      maturity: principal,
    };
  }, [deposit, rate, years]);

  return (
    <KeyboardSafeView style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <CalcCard style={styles.heroCard}>
          <SectionLabel>Monthly income</SectionLabel>
          <BigValue color={colors.accent.income}>{result ? formatRupees(result.monthlyIncome) : '—'}</BigValue>
          <Note>
            {result
              ? `${formatRupees(result.annualIncome)} a year from a ${formatRupees(result.maturity)} deposit.`
              : (enterPrompt(missing) || 'Check the values below')}
          </Note>
        </CalcCard>

        {result ? (
          <KvCard>
            <KvRow label="Annual interest income" value={formatRupees(result.annualIncome)} />
            <KvRow label="Total interest over tenure" value={formatRupees(result.totalInterest)} valueColor={colors.accent.income} />
            <KvRow label="Principal at maturity" value={formatRupees(result.maturity)} />
          </KvCard>
        ) : null}

        <CalculatorField label="Deposit amount" value={deposit} onChangeText={setDeposit} prefix="₹" placeholder="1000000" warning={checkNumber(deposit, { label: 'Deposit', positive: true })} />
        <FieldRow>
          <CalculatorField label="Annual interest rate" value={rate} onChangeText={setRate} suffix="%" placeholder="7.4" warning={checkNumber(rate, { label: 'Rate', max: LIMITS.interestRatePct, unit: '%' })} />
          <CalculatorField label="Tenure" value={years} onChangeText={setYears} suffix="yrs" placeholder="5" warning={checkNumber(years, { label: 'Tenure', positive: true, max: LIMITS.tenureYears, unit: ' years' })} />
        </FieldRow>

        <Note>Interest is paid out monthly. The principal stays invested and is assumed to return at maturity.</Note>
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1 },
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  heroCard: { gap: 6 },
});
