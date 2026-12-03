import { useMemo, useState } from 'react';
import { Platform, ScrollView } from 'react-native';

import CalculatorField from '../components/CalculatorField';
import CalculatorScenarioManager from '../components/CalculatorScenarioManager';
import {
  BigValue, CalcCard, FieldRow, KvCard, KvRow, Note, SectionLabel, SpacedRow, StatusPill, formatRupeesCompact,
} from '../components/CalculatorUi';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { STORAGE_KEYS } from '../constants';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { LIMITS, checkNumber, enterPrompt, missingFields } from '../lib/calcChecks';
import { projectSWP, sustainableMonthlyWithdrawal, yearsUntilDepletion } from '../lib/swp';

const money = (n) => (Number.isFinite(n) ? `₹ ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—');

export default function SWPCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [corpus, setCorpus] = useState('1000000');
  const [withdrawal, setWithdrawal] = useState('10000');
  const [returnPct, setReturnPct] = useState('8');
  const [years, setYears] = useState('20');
  const [stepUp, setStepUp] = useState('0');
  const [inflation, setInflation] = useState('6');
  const [targetCorpus, setTargetCorpus] = useState('0');

  const result = useMemo(() => {
    const inputs = {
      corpus: Number(corpus),
      monthlyWithdrawal: Number(withdrawal),
      expectedReturnPct: Number(returnPct),
      years: Number(years),
      annualWithdrawalStepUpPct: Number(stepUp) || 0,
      targetFinalCorpus: Number(targetCorpus) || 0,
    };
    if (!inputs.corpus || inputs.corpus <= 0 || inputs.monthlyWithdrawal < 0 || inputs.years <= 0) return null;
    const projected = projectSWP(inputs);
    return {
      ...projected,
      sustainable: sustainableMonthlyWithdrawal(inputs),
      lasts: yearsUntilDepletion(inputs),
      months: Math.round(inputs.years * 12),
      realFinalCorpus: projected.finalCorpus / Math.pow(1 + (Number(inflation) || 0) / 100, inputs.years),
      investmentGrowth: projected.finalCorpus + projected.totalWithdrawn - inputs.corpus,
      targetFinalCorpus: inputs.targetFinalCorpus,
    };
  }, [corpus, withdrawal, returnPct, years, stepUp, inflation, targetCorpus]);

  // Withdrawing more than the whole corpus each year can only end in
  // depletion inside 12 months — say so on the field that causes it.
  const withdrawalWarning = checkNumber(withdrawal, { label: 'Monthly withdrawal' })
    ?? (Number(withdrawal) * 12 > Number(corpus) && Number(corpus) > 0
      ? 'That is more than your whole corpus each year, so it runs out within 12 months.'
      : null);
  const missing = missingFields([['Starting corpus', corpus], ['Duration', years]]);
  const depleted = result?.depletedAtMonth != null;

  const loadScenario = (saved) => {
    setCorpus(saved.corpus ?? '');
    setWithdrawal(saved.withdrawal ?? '');
    setReturnPct(saved.returnPct ?? '');
    setYears(saved.years ?? '');
    setStepUp(saved.stepUp ?? '0');
    setInflation(saved.inflation ?? '0');
    setTargetCorpus(saved.targetCorpus ?? '0');
  };

  return (
    <KeyboardSafeView style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <CalcCard>
          <SpacedRow>
            <SectionLabel>Left after {years || '—'} years</SectionLabel>
            {result ? (
              <StatusPill
                label={depleted ? `Runs out in ${(result.depletedAtMonth / 12).toFixed(1)} yrs` : 'Lasts the full term'}
                background={depleted ? colors.state.errorSurface : colors.state.successSurface}
                color={depleted ? colors.accent.expense : colors.accent.income}
              />
            ) : null}
          </SpacedRow>
          <BigValue>{result ? formatRupeesCompact(result.finalCorpus) : '—'}</BigValue>
          <Note>
            {result
              ? `Worth ${formatRupeesCompact(result.realFinalCorpus)} in today's money.`
              : (enterPrompt(missing) || 'Check the values below')}
          </Note>
        </CalcCard>

        {result ? (
          <KvCard>
            <KvRow label="Total income withdrawn" value={formatRupeesCompact(result.totalWithdrawn)} />
            <KvRow label="Investment growth earned" value={formatRupeesCompact(result.investmentGrowth)} valueColor={colors.accent.income} />
            <KvRow label={`Sustainable monthly income for ${years || '—'} years`} value={formatRupeesCompact(result.sustainable)} />
            <KvRow
              label="At this withdrawal rate"
              value={result.lasts === Infinity ? 'Lasts 100+ years' : `Lasts ~${result.lasts.toFixed(1)} years`}
              valueColor={depleted ? colors.accent.expense : colors.accent.income}
            />
            {result.targetFinalCorpus > 0 ? (
              <KvRow
                label="Desired ending corpus"
                value={formatRupeesCompact(result.targetFinalCorpus)}
                valueColor={result.finalCorpus >= result.targetFinalCorpus ? colors.accent.income : colors.accent.expense}
              />
            ) : null}
          </KvCard>
        ) : null}

        <CalculatorField label="Starting corpus" value={corpus} onChangeText={setCorpus} prefix="₹" placeholder="1000000" warning={checkNumber(corpus, { label: 'Starting corpus', positive: true })} />
        <CalculatorField label="Monthly withdrawal" value={withdrawal} onChangeText={setWithdrawal} prefix="₹" placeholder="10000" warning={withdrawalWarning} />
        <FieldRow>
          <CalculatorField label="Expected return" value={returnPct} onChangeText={setReturnPct} suffix="%" placeholder="8" warning={checkNumber(returnPct, { label: 'Return', max: LIMITS.annualReturnPct, unit: '%' })} />
          <CalculatorField label="Income duration" value={years} onChangeText={setYears} suffix="yrs" placeholder="20" warning={checkNumber(years, { label: 'Duration', positive: true, max: LIMITS.tenureYears, unit: ' years' })} />
        </FieldRow>
        <FieldRow>
          <CalculatorField label="Annual increase" value={stepUp} onChangeText={setStepUp} suffix="%" placeholder="0" warning={checkNumber(stepUp, { label: 'Increase', max: LIMITS.stepUpPct, unit: '%' })} />
          <CalculatorField label="Expected inflation" value={inflation} onChangeText={setInflation} suffix="%" placeholder="6" warning={checkNumber(inflation, { label: 'Inflation', max: LIMITS.inflationPct, unit: '%' })} />
        </FieldRow>
        <CalculatorField label="Desired corpus at end" value={targetCorpus} onChangeText={setTargetCorpus} prefix="₹" placeholder="0" />

        {result ? (
          <CalculatorScenarioManager
            storageKey={STORAGE_KEYS.swp_scenarios}
            inputs={{ corpus, withdrawal, returnPct, years, stepUp, inflation, targetCorpus }}
            metrics={[
              { label: 'Monthly income', value: money(Number(withdrawal)) },
              { label: 'Ending corpus', value: money(result.finalCorpus) },
              { label: 'Sustainable', value: money(result.sustainable) },
            ]}
            onLoad={loadScenario}
          />
        ) : null}
        <Note>
          An estimate, not a guarantee. Assumes a constant return and withdrawals at the start of each month. Taxes, exit loads, and market volatility are not included.
        </Note>
      </ScrollView>
    </KeyboardSafeView>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1 },
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
});
