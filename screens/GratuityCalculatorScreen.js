import { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import CalculatorField from '../components/CalculatorField';
import {
  BigValue, CalcCard, FieldRow, KvCard, KvRow, Note, SectionLabel, formatRupees,
} from '../components/CalculatorUi';
import HelpSheet from '../components/HelpSheet';
import SegmentedControl from '../components/SegmentedControl';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { checkNumber } from '../lib/calcChecks';

const GRATUITY_CEILING = 2000000;
const EMPLOYMENT_TYPES = [
  { key: 'regular', label: 'Regular' },
  { key: 'fixed', label: 'Fixed-term' },
  { key: 'notCovered', label: 'Not under Act' },
];

export default function GratuityCalculatorScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [monthlyWages, setMonthlyWages] = useState('50000');
  const [years, setYears] = useState('5');
  const [months, setMonths] = useState('0');
  const [employmentType, setEmploymentType] = useState('regular');
  const [exception, setException] = useState(false);

  const result = useMemo(() => {
    const wages = Number(monthlyWages);
    const wholeYears = Math.max(0, Math.floor(Number(years) || 0));
    const extraMonths = Math.min(11, Math.max(0, Math.floor(Number(months) || 0)));
    if (!(wages > 0) || (wholeYears === 0 && extraMonths === 0)) return null;

    const exactYears = wholeYears + (extraMonths / 12);
    const notCovered = employmentType === 'notCovered';
    const isProRata = employmentType === 'fixed' || exception;
    // Not covered by the Act: only completed years count, and a month is 30 days.
    const serviceFactor = notCovered
      ? wholeYears
      : isProRata
        ? exactYears
        : wholeYears + (extraMonths > 6 ? 1 : 0);
    const eligible = exception
      || (employmentType === 'fixed' ? exactYears >= 1 : exactYears >= 5);
    const uncapped = (wages / (notCovered ? 30 : 26)) * 15 * serviceFactor;

    return {
      eligible,
      serviceFactor,
      uncapped,
      dayRate: wages / (notCovered ? 30 : 26),
      payable: Math.min(uncapped, GRATUITY_CEILING),
      capped: uncapped > GRATUITY_CEILING,
    };
  }, [monthlyWages, years, months, employmentType, exception]);

  // The formula only counts whole completed years plus 0–11 extra months, so
  // these are corrected silently unless we say so.
  const yearsWarning = checkNumber(years, { label: 'Years', max: 60, unit: ' years' })
    ?? (years.includes('.') && Number(years) % 1 !== 0
      ? 'Use whole years here and put the remainder in "Additional months".'
      : null);
  const monthsWarning = checkNumber(months, { label: 'Months' })
    ?? (Number(months) > 11
      ? 'Only 0–11 months count here — put full years in "Completed years".'
      : null);

  return (
    <KeyboardSafeView style={styles.root}>
      <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <CalcCard style={styles.tightCard}>
          <SectionLabel>{result && !result.eligible ? 'Accrued estimate' : 'Estimated payable amount'}</SectionLabel>
          <BigValue color={result?.eligible ? colors.accent.income : undefined}>{result ? formatRupees(result.payable) : '—'}</BigValue>
          <Note>
            {!result
              ? 'Enter valid wages and a service period.'
              : result.eligible
                ? (result.capped ? 'Limited to the current ₹20 lakh statutory ceiling.' : 'Within the statutory ceiling.')
                : `Not yet eligible: ${employmentType === 'fixed' ? 'one year' : 'five years'} of service is normally required.`}
          </Note>
        </CalcCard>

        {result ? (
          <KvCard>
            <KvRow label="15 days' wages" value={formatRupees(result.dayRate * 15)} />
            <KvRow label="Service used in formula" value={`${formatYears(result.serviceFactor)} years`} />
            <KvRow label="Before statutory ceiling" value={formatRupees(result.uncapped)} />
            {!result.eligible ? <KvRow label="Payable now" value="Not currently eligible" valueColor={colors.accent.expense} /> : null}
          </KvCard>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.label}>Employment type</Text>
          <SegmentedControl options={EMPLOYMENT_TYPES} value={employmentType} onChange={setEmploymentType} />
        </View>

        <CalculatorField
          label="Last-drawn monthly wages (basic + DA)"
          value={monthlyWages}
          onChangeText={setMonthlyWages}
          prefix="₹"
          placeholder="50000"
          warning={checkNumber(monthlyWages, { label: 'Monthly wages', positive: true })}
          hint="Enter wages applicable for gratuity, not necessarily gross salary or CTC."
        />

        <FieldRow>
          <CalculatorField label="Completed years" value={years} onChangeText={setYears} placeholder="5" warning={yearsWarning} />
          <CalculatorField label="Additional months" value={months} onChangeText={setMonths} placeholder="0" warning={monthsWarning} />
        </FieldRow>

        <TouchableOpacity
          style={[styles.exception, exception && styles.exceptionSelected]}
          onPress={() => setException((value) => !value)}
          activeOpacity={0.7}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: exception }}
        >
          <View style={[styles.checkbox, exception && styles.checkboxSelected]}>
            {exception ? <AppIcon name="check" size={14} color={colors.text.inverse} strokeWidth={3} /> : null}
          </View>
          <View style={styles.exceptionBody}>
            <Text style={styles.exceptionTitle}>Death or disablement exception</Text>
            <Text style={styles.exceptionText}>Removes the minimum-service condition and calculates service proportionately.</Text>
          </View>
        </TouchableOpacity>

        <CalcCard style={styles.tightCard}>
          <View style={styles.howHead}>
            <Text style={styles.howTitle}>How gratuity is estimated</Text>
            <HelpSheet
              title="How gratuity is estimated"
              summary="The calculator uses 15 days' wages for each eligible year of service: monthly wages ÷ 26 × 15 × service period."
              items={[
                'Regular employment usually requires five years of continuous service. A service part over six months is rounded up for calculation.',
                'Fixed-term employees qualify after one year and are calculated proportionately.',
                'The five-year condition does not apply when service ends due to death or disablement.',
                'Employees not covered by the Act (usually small employers) are calculated on half a month of wages (÷ 30) per completed year, with no rounding up of months.',
                'The current statutory ceiling is ₹20 lakh, although an award, agreement, or employment contract may provide better terms.',
              ]}
            />
          </View>
          <Note>Wages × 15 ÷ 26 × years of service. More than six extra months counts as a full year.</Note>
          <Note>Planning estimate only. Payroll may differ based on the legal wage definition, covered service, employer policy, and applicable agreement.</Note>
        </CalcCard>
      </ScrollView>
    </KeyboardSafeView>
  );
}

const formatYears = (value) => Number.isInteger(value) ? String(value) : value.toFixed(2);

const makeStyles = (c) => ({
  root: { flex: 1 },
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  tightCard: { gap: 6 },
  field: { gap: 6 },
  label: { fontSize: 12.5, color: c.text.muted, fontWeight: '600' },
  exception: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface },
  exceptionSelected: { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  checkbox: { width: 22, height: 22, borderRadius: 7, borderWidth: 1.5, borderColor: c.border.strong, alignItems: 'center', justifyContent: 'center' },
  checkboxSelected: { backgroundColor: c.accent.primary, borderColor: c.accent.primary },
  exceptionBody: { flex: 1, minWidth: 0 },
  exceptionTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  exceptionText: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  howHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  howTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
});
