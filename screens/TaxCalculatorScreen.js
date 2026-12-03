// ----------------------------------------------------------------------------
// TaxCalculatorScreen — Indian income-tax estimator for FY 2025-26.
//
// Layout:
//   1. "Better choice" card: the winning regime, what it saves and both totals
//   2. Income: age band, "How do you know your salary?" (CTC / Payslip /
//      Take-home), other income. "From my income" opens a modal asking whether
//      the user logged gross or take-home so the sum lands in the right mode.
//   3. Deductions (old regime only) as editable rows, with the HRA helper
//   4. Slab-wise breakdown for the better regime, then full regime details
//   5. Disclaimer and Reset
//
//   The header's "From payslip" link reads a payslip PDF into Payslip mode.
//
// Deliberately NO context / persistence — the numbers here are ephemeral
// and calculated on-demand from local input state. Users treat this as a
// what-if tool, not a filing system.
// ----------------------------------------------------------------------------

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useTransactions } from '../contexts/TransactionsContext';
import { useSettings } from '../contexts/SettingsContext';
import { baseAmountOf } from '../lib/currency';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { AGE_BANDS, CAPS, compareRegimes, computeHraExemption } from '../lib/tax';
import { spacing } from '../lib/theme';
import { withAlpha } from '../lib/colorAlpha';
import { PAYSLIP_PDF_ALERTS, readPayslipPdf } from '../lib/readPayslipPdf';
import AppIcon from '../components/AppIcon';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import CalculatorField from '../components/CalculatorField';
import {
  BigValue, CalcCard, Disclosure, KvCard, KvRow, Note, SectionHead, SectionLabel, SpacedRow, StatusPill, TextLink,
} from '../components/CalculatorUi';
import HelpSheet from '../components/HelpSheet';
import PayslipReviewDialog from '../components/PayslipReviewDialog';
import SegmentedControl from '../components/SegmentedControl';
import { InfoCallout } from '../components/UiPrimitives';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { showDialog } from '../lib/dialog';
import { useSheetPadding } from '../hooks/useSheetPadding';

// FY dropdown values (only 2025-26 is modeled today; a v2 could extend
// SLABS by FY and switch based on the selection).
const FY_OPTIONS = [
  { id: '2025_26', label: 'FY 2025-26', ay: 'AY 2026-27' },
];

// Three ways the user might know their salary. Order = default first.
// Keeping the id space small (three literals) makes state / derivations
// exhaustive-check-friendly.
const SALARY_MODES = [
  { key: 'ctc',      label: 'CTC' },
  { key: 'payslip',  label: 'Payslip' },
  { key: 'takehome', label: 'Take-home' },
];
const AGE_OPTIONS = AGE_BANDS.map((band) => ({ key: band.id, label: band.short }));

const num = (v) => {
  const n = Number(v);
  return isFinite(n) ? n : 0;
};

export default function TaxCalculatorScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { income } = useTransactions();
  const { baseCurrency, fxRates } = useSettings();

  const [age, setAge]           = useState('below_60');
  const [otherIncome, setOther] = useState('');
  const [hraHelperOpen, setHraHelperOpen] = useState(false);

  // Salary input state — one bag per mode so switching preserves the
  // user's work in each mode. Nothing to persist; it's a what-if tool.
  const [mode, setMode] = useState('ctc');
  const [ctcInputs, setCtcInputs] = useState({ gross: '' });
  const [payslipInputs, setPayslipInputs] = useState({
    monthlyBasic: '', monthlyHRA: '', monthlySpecial: '', monthlyOther: '',
    annualBonus: '',
  });
  const [takehomeInputs, setTakehomeInputs] = useState({
    monthlyTakeHome: '', monthlyTDS: '', monthlyPF: '', monthlyOther: '',
    annualBonus: '',
  });

  const [c80C,             setC80C]   = useState('');
  const [c80D,             setC80D]   = useState('');
  const [hra,              setHra]    = useState('');
  const [homeLoanInterest, setHli]    = useState('');
  const [nps80CCD1B,       setNps]    = useState('');
  const [c80TTA,           setTta]    = useState('');

  // Auto-fill dialog visibility.
  const [autoFillOpen, setAutoFillOpen] = useState(false);
  const [autoFillTotal, setAutoFillTotal] = useState(0);

  // PDF upload state — kept at screen level so the review modal renders
  // above everything without layout / z-index gymnastics.
  //   phase: 'idle'   – nothing happening
  //          'reading' – picker/extractor running (spinner)
  //          'review'  – extraction done, modal open with results
  const [pdfPhase, setPdfPhase] = useState('idle');
  const [pdfFileName, setPdfFileName] = useState('');
  const [pdfParseResult, setPdfParseResult] = useState(null);

  const senior = age === 'senior_60_79' || age === 'super_senior_80';

  const deductions = useMemo(
    () => ({
      c80C:             num(c80C),
      c80D:             num(c80D),
      hra:              num(hra),
      homeLoanInterest: num(homeLoanInterest),
      nps80CCD1B:       num(nps80CCD1B),
      c80TTA:           num(c80TTA),
    }),
    [c80C, c80D, hra, homeLoanInterest, nps80CCD1B, c80TTA],
  );

  // Compute Gross Annual Salary from whichever mode is active. Everything
  // downstream (compareRegimes, regime tiles, breakdown) consumes this
  // single derived number — the mode selector is UI-only.
  const derivedGross = useMemo(() => {
    if (mode === 'ctc') return num(ctcInputs.gross);
    if (mode === 'payslip') {
      const { monthlyBasic, monthlyHRA, monthlySpecial, monthlyOther, annualBonus } = payslipInputs;
      return 12 * (num(monthlyBasic) + num(monthlyHRA) + num(monthlySpecial) + num(monthlyOther))
        + num(annualBonus);
    }
    // takehome
    const { monthlyTakeHome, monthlyTDS, monthlyPF, monthlyOther, annualBonus } = takehomeInputs;
    return 12 * (num(monthlyTakeHome) + num(monthlyTDS) + num(monthlyPF) + num(monthlyOther))
      + num(annualBonus);
  }, [mode, ctcInputs, payslipInputs, takehomeInputs]);

  const result = useMemo(
    () => compareRegimes({
      grossSalary: derivedGross,
      otherIncome: num(otherIncome),
      age,
      deductions,
    }),
    [derivedGross, otherIncome, age, deductions],
  );

  // Open the auto-fill dialog. Compute the total once so the dialog
  // can show it in its title / options.
  const openAutoFill = () => {
    const total = sumCurrentFYIncome(income, fxRates, baseCurrency);
    if (total <= 0) {
      // No income logged this FY — no point opening the dialog.
      return;
    }
    setAutoFillTotal(Math.round(total));
    setAutoFillOpen(true);
  };

  const applyAutoFillAsGross = () => {
    setMode('ctc');
    setCtcInputs({ gross: String(autoFillTotal) });
    setAutoFillOpen(false);
  };

  const applyAutoFillAsTakeHome = () => {
    setMode('takehome');
    setTakehomeInputs((prev) => ({
      ...prev,
      monthlyTakeHome: String(Math.round(autoFillTotal / 12)),
    }));
    setAutoFillOpen(false);
  };

  // Payslip PDF → parsed fields flow. Steps:
  //   1. Open OS file picker (PDF-only)
  //   2. Call the native PDF text extractor (iOS/Android)
  //   3. Feed extracted text into shared conservative parser
  //   4. Show review modal so the user can verify + apply
  //
  // No progressive-disclosure of errors — we surface encrypted /
  // image-based / no-matches states with distinct copy so the user
  // knows what to do next.
  const handleUploadPdf = async () => {
    setPdfPhase('reading');
    try {
      const result = await readPayslipPdf();
      if (result.cancelled) {
        setPdfPhase('idle');
        return;
      }
      if (result.error) {
        setPdfPhase('idle');
        const spec = PAYSLIP_PDF_ALERTS[result.error];
        if (spec) alertUser(spec.title, spec.message);
        else alertUser('Couldn\'t read the PDF', result.message ?? 'Unknown error while extracting text.');
        return;
      }
      setPdfFileName(result.fileName);
      setPdfParseResult(result.parsed);
      setPdfPhase('review');
    } catch (e) {
      setPdfPhase('idle');
      alertUser('Couldn\'t read the PDF', e?.message ?? String(e));
    }
  };

  const applyPdfValues = () => {
    if (!pdfParseResult) return;
    const { fields } = pdfParseResult;
    setMode('payslip');
    setPayslipInputs((prev) => ({
      ...prev,
      monthlyBasic:   fields.basic?.amount   ? String(Math.round(fields.basic.amount))   : prev.monthlyBasic,
      monthlyHRA:     fields.hra?.amount     ? String(Math.round(fields.hra.amount))     : prev.monthlyHRA,
      monthlySpecial: fields.special?.amount ? String(Math.round(fields.special.amount)) : prev.monthlySpecial,
      monthlyOther:   fields.other?.amount   ? String(Math.round(fields.other.amount))   : prev.monthlyOther,
    }));
    setPdfPhase('idle');
    setPdfParseResult(null);
  };

  const closePdfReview = () => {
    setPdfPhase('idle');
    setPdfParseResult(null);
  };

  const clearAll = () => {
    setAge('below_60');
    setHraHelperOpen(false);
    setOther('');
    setCtcInputs({ gross: '' });
    setPayslipInputs({
      monthlyBasic: '', monthlyHRA: '', monthlySpecial: '', monthlyOther: '',
      annualBonus: '',
    });
    setTakehomeInputs({
      monthlyTakeHome: '', monthlyTDS: '', monthlyPF: '', monthlyOther: '',
      annualBonus: '',
    });
    setC80C(''); setC80D(''); setHra('');
    setHli(''); setNps(''); setTta('');
  };

  const rec = recommendation(result);
  const hasIncome = result.old.totalIncome > 0;
  const betterLabel = result.better === 'tie' ? 'Both the same' : (result.better === 'new' ? 'New regime' : 'Old regime');
  const breakdownLabel = result.better === 'tie' ? 'both regimes' : (result.better === 'new' ? 'new regime' : 'old regime');
  const reading = pdfPhase === 'reading';

  // handleUploadPdf only touches state setters, so an earlier render's copy
  // behaves the same as the latest one.
  useLayoutEffect(() => {
    navigation?.setOptions?.({
      headerRight: () => (
        <TextLink
          label={reading ? 'Reading…' : 'From payslip'}
          onPress={handleUploadPdf}
          disabled={reading}
          style={styles.headerLink}
        />
      ),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation, reading, styles.headerLink]);

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {/* BETTER CHOICE */}
        <CalcCard>
          <SpacedRow>
            <SectionLabel>Better choice</SectionLabel>
            {hasIncome && result.better !== 'tie' ? (
              <StatusPill
                label={`Saves ₹${result.savings.toLocaleString('en-IN')}`}
                background={themeColors.state.successSurface}
                color={themeColors.accent.income}
              />
            ) : null}
          </SpacedRow>
          <BigValue>{hasIncome ? betterLabel : '—'}</BigValue>
          <View style={styles.regimeRow}>
            <RegimeTile label="New regime" tax={result.new.totalTax} highlight={hasIncome && result.better === 'new'} />
            <RegimeTile label="Old regime" tax={result.old.totalTax} highlight={hasIncome && result.better === 'old'} />
          </View>
          <Note>{hasIncome ? rec.body : 'Enter your salary below to compare the two regimes.'}</Note>
        </CalcCard>

        {/* INCOME */}
        <View>
          <SectionHead label="Income">
            <HelpSheet
              title="Tax estimate"
              summary="This calculator compares estimated Indian old and new regime tax from the information you enter."
              items={['Choose the salary source that best matches your documents.', 'Deductions apply only to the old regime.', 'Use the result for planning; confirm filing details with current tax guidance or a professional.']}
            />
            <TextLink label="From my income" onPress={openAutoFill} />
          </SectionHead>
          <View style={styles.fields}>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Age band</Text>
              <SegmentedControl options={AGE_OPTIONS} value={age} onChange={setAge} />
            </View>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>How do you know your salary?</Text>
              <SegmentedControl options={SALARY_MODES} value={mode} onChange={setMode} />
            </View>

            {/* MODE-SPECIFIC INPUTS */}
            {mode === 'ctc' && (
              <CtcInputs
                inputs={ctcInputs}
                onChange={setCtcInputs}
              />
            )}
            {mode === 'payslip' && (
              <PayslipInputs
                inputs={payslipInputs}
                onChange={setPayslipInputs}
                derivedGross={derivedGross}
                onUploadPdf={handleUploadPdf}
                uploading={reading}
              />
            )}
            {mode === 'takehome' && (
              <TakehomeInputs
                inputs={takehomeInputs}
                onChange={setTakehomeInputs}
                derivedGross={derivedGross}
              />
            )}

            {/* OTHER INCOME (shared across modes) */}
            <MoneyInput
              label="Other income"
              value={otherIncome}
              onChangeText={setOther}
              hint="Interest, rent, misc. Taxed at slab rates."
            />
          </View>
        </View>

        {/* DEDUCTIONS (old regime only) */}
        <View>
          <SectionHead label="Deductions (old regime)">
            <HelpSheet
              title="Deductions"
              summary="These apply only to the old regime and lower its taxable income. Amounts above a cap don't reduce your tax further."
              items={[
                `80C: PPF, ELSS, EPF, home-loan principal. Capped at ₹${cap(CAPS.c80C)}.`,
                `80D: health premium. Capped at ₹${cap(senior ? CAPS.c80D_senior : CAPS.c80D_regular)}${senior ? ' (senior)' : ''}.`,
                'HRA exemption: from your Form 16, or work it out with the HRA helper.',
                `Home loan interest, 24(b): self-occupied. Capped at ₹${cap(CAPS.homeLoanInterest)}.`,
                `NPS 80CCD(1B): extra over 80C. Capped at ₹${cap(CAPS.nps80CCD1B)}.`,
                `80TTA: savings account interest. Capped at ₹${cap(CAPS.c80TTA)}.`,
              ]}
            />
            <TextLink label="HRA helper" onPress={() => setHraHelperOpen((s) => !s)} />
          </SectionHead>
          <View style={styles.fields}>
            <HraHelper
              open={hraHelperOpen}
              onClose={() => setHraHelperOpen(false)}
              prefillBasic={payslipInputs.monthlyBasic}
              prefillHra={payslipInputs.monthlyHRA}
              onApply={(amount) => setHra(String(amount))}
            />
            <View style={styles.deductionCard}>
              <DeductionRow first label="80C investments" value={c80C} onChangeText={setC80C} cap={CAPS.c80C} />
              <DeductionRow label="80D health insurance" value={c80D} onChangeText={setC80D} cap={senior ? CAPS.c80D_senior : CAPS.c80D_regular} />
              <DeductionRow
                label="HRA exemption"
                value={hra}
                onChangeText={setHra}
                warning={derivedGross > 0 && num(hra) > derivedGross
                  ? "This is more than your gross salary — make sure you've entered the exempt HRA amount, not the full HRA received."
                  : null}
              />
              <DeductionRow label="Home loan interest, 24(b)" value={homeLoanInterest} onChangeText={setHli} cap={CAPS.homeLoanInterest} />
              <DeductionRow label="NPS 80CCD(1B)" value={nps80CCD1B} onChangeText={setNps} cap={CAPS.nps80CCD1B} />
              <DeductionRow label="80TTA savings interest" value={c80TTA} onChangeText={setTta} cap={CAPS.c80TTA} />
            </View>
          </View>
        </View>

        {/* SLAB-WISE BREAKDOWN */}
        {hasIncome && (
          <View>
            <SectionHead label={`Slab-wise breakdown · ${breakdownLabel}`} />
            <SlabBreakdown data={result.better === 'old' ? result.old : result.new} />
          </View>
        )}

        {/* EVERYTHING ELSE ABOUT THE TWO REGIMES */}
        {hasIncome && (
          <Disclosure
            title="Compare both regimes"
            subtitle="Taxable income, effective rate and take-home"
            icon="scale"
            accent={themeColors.accent.investment}
          >
            <RegimeDetails oldRegime={result.old} newRegime={result.new} />
          </Disclosure>
        )}

        {/* DISCLAIMER */}
        <Note style={styles.footer}>
          {`${FY_OPTIONS[0].label} (${FY_OPTIONS[0].ay}). An estimate only: assumes a salaried filer under Budget 2025 rules, and doesn't include capital gains, employer NPS 80CCD(2), or surcharge marginal-relief edge cases. Check with a tax adviser before filing.`}
        </Note>
        <View style={styles.resetRow}>
          <TextLink label="Reset" onPress={clearAll} />
        </View>

        {/* AUTO-FILL DIALOG — asks whether logged Income transactions are
            gross salary or take-home so we route the sum into the right
            mode. Uses a proper Modal (not Alert) because Alert's callback
            delivery is broken on react-native-web for multi-button alerts. */}
        <AutoFillDialog
          visible={autoFillOpen}
          total={autoFillTotal}
          onClose={() => setAutoFillOpen(false)}
          onGross={applyAutoFillAsGross}
          onTakeHome={applyAutoFillAsTakeHome}
        />

        {/* PDF EXTRACTION REVIEW DIALOG — shows the conservatively-parsed
            fields with confidence indicators so the user can verify before
            the values overwrite anything. Same rationale as AutoFillDialog:
            use Modal not Alert for cross-platform button-callback safety. */}
        <PayslipReviewDialog
          visible={pdfPhase === 'review'}
          fileName={pdfFileName}
          result={pdfParseResult}
          mode="tax"
          onClose={closePdfReview}
          onApply={applyPdfValues}
        />
      </ScrollView>
    </KeyboardSafeView>
  );
}

function alertUser(title, message) {
  showDialog(title, message);
}

// ---------------------------------------------------------------------------
// Salary-mode input blocks
// ---------------------------------------------------------------------------

function CtcInputs({ inputs, onChange }) {
  return (
    <MoneyInput
      label="Salary (gross a year)"
      value={inputs.gross}
      onChangeText={(gross) => onChange({ gross })}
      hint={
        'From Form 16 Part B → "Gross Salary" (17(1)+17(2)+17(3)), '
        + 'or CTC minus employer PF & gratuity.'
      }
    />
  );
}

function PayslipInputs({ inputs, onChange, derivedGross, onUploadPdf, uploading }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const set = (patch) => onChange({ ...inputs, ...patch });
  const monthlySum =
      num(inputs.monthlyBasic)
    + num(inputs.monthlyHRA)
    + num(inputs.monthlySpecial)
    + num(inputs.monthlyOther);
  const bonus = num(inputs.annualBonus);

  return (
    <>
      <Text style={styles.modeHelperText}>
        Enter values from ONE monthly payslip's Earnings side (not Deductions):
      </Text>

      {/* Upload PDF shortcut — extracts values via
          expo-pdf-text-extract, then shows a review modal. */}
      <TouchableOpacity
        style={[styles.uploadPdfBtn, uploading && styles.uploadPdfBtnBusy]}
        onPress={onUploadPdf}
        disabled={uploading}
        activeOpacity={0.7}
      >
        {uploading ? (
          <>
            <ActivityIndicator size="small" color={themeColors.accent.primary} />
            <Text style={styles.uploadPdfBtnText}>Reading payslip PDF…</Text>
          </>
        ) : (
          <>
            <View style={styles.uploadPdfBtnIcon}>
              <AppIcon name="file-text" size={20} color={themeColors.accent.primary} strokeWidth={1.8} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.uploadPdfBtnText}>Upload payslip PDF</Text>
              <Text style={styles.uploadPdfBtnSub}>
                Auto-fill fields below from a text-based (not scanned) payslip
              </Text>
            </View>
            <AppIcon name="chevron-right" size={16} color={themeColors.text.muted} strokeWidth={2.2} />
          </>
        )}
      </TouchableOpacity>
      <MoneyInput
        label="Monthly Basic pay"
        value={inputs.monthlyBasic}
        onChangeText={(v) => set({ monthlyBasic: v })}
      />
      <MoneyInput
        label="Monthly HRA"
        value={inputs.monthlyHRA}
        onChangeText={(v) => set({ monthlyHRA: v })}
      />
      <MoneyInput
        label="Monthly Special Allowance"
        value={inputs.monthlySpecial}
        onChangeText={(v) => set({ monthlySpecial: v })}
      />
      <MoneyInput
        label="Monthly other allowances"
        value={inputs.monthlyOther}
        onChangeText={(v) => set({ monthlyOther: v })}
        hint="LTA, transport, food coupons, medical, etc."
      />
      <MoneyInput
        label="Annual bonus (optional)"
        value={inputs.annualBonus}
        onChangeText={(v) => set({ annualBonus: v })}
        hint="One-time bonus or variable pay for the year."
      />
      {derivedGross > 0 && (
        <DerivationCard
          tone="verified"
          heading={`Gross annual: ₹${derivedGross.toLocaleString('en-IN')}`}
          detail={
            `= 12 × ₹${Math.round(monthlySum).toLocaleString('en-IN')}`
            + (bonus > 0 ? `  +  ₹${bonus.toLocaleString('en-IN')} bonus` : '')
          }
          note="Doesn't include Employer PF, Gratuity, or ESOPs — those aren't taxable salary."
        />
      )}
    </>
  );
}

function TakehomeInputs({ inputs, onChange, derivedGross }) {
  const styles = useThemedStyles(makeStyles);
  const set = (patch) => onChange({ ...inputs, ...patch });
  const monthlySum =
      num(inputs.monthlyTakeHome)
    + num(inputs.monthlyTDS)
    + num(inputs.monthlyPF)
    + num(inputs.monthlyOther);
  const bonus = num(inputs.annualBonus);

  // Heuristic: if take-home implies annual salary above ₹5L and TDS is
  // zero, warn — a truly ₹0-TDS-on-taxable-salary situation is rare.
  const annualTakeHome = num(inputs.monthlyTakeHome) * 12;
  const missingTDS =
    annualTakeHome > 500_000 && num(inputs.monthlyTDS) === 0;

  return (
    <>
      <Text style={styles.modeHelperText}>
        What lands in your bank each month, plus the deductions your
        employer already took out.
      </Text>
      <MoneyInput
        label="Monthly take-home (bank credit)"
        value={inputs.monthlyTakeHome}
        onChangeText={(v) => set({ monthlyTakeHome: v })}
        hint="The number that actually gets deposited every month."
      />
      <MoneyInput
        label="Monthly income tax (TDS)"
        value={inputs.monthlyTDS}
        onChangeText={(v) => set({ monthlyTDS: v })}
        hint="From your payslip's Deductions side. Look for 'TDS' or 'Income Tax'."
      />
      <MoneyInput
        label="Monthly employee PF"
        value={inputs.monthlyPF}
        onChangeText={(v) => set({ monthlyPF: v })}
        hint="Usually 12% of Basic. Look for 'PF' or 'Provident Fund' on payslip."
      />
      <MoneyInput
        label="Monthly other deductions"
        value={inputs.monthlyOther}
        onChangeText={(v) => set({ monthlyOther: v })}
        hint="Group medical premium, professional tax (~₹200), etc. Optional."
      />
      <MoneyInput
        label="Annual bonus (optional)"
        value={inputs.annualBonus}
        onChangeText={(v) => set({ annualBonus: v })}
        hint="One-time bonus or variable pay for the year."
      />
      {derivedGross > 0 && (
        <DerivationCard
          tone="estimated"
          heading={`Estimated gross annual: ₹${derivedGross.toLocaleString('en-IN')}`}
          detail={
            `= 12 × ₹${Math.round(monthlySum).toLocaleString('en-IN')}`
            + (bonus > 0 ? `  +  ₹${bonus.toLocaleString('en-IN')} bonus` : '')
          }
          note={
            missingTDS
              ? 'TDS is 0 but take-home suggests taxable salary — the estimate may be low. Check your payslip for the TDS line.'
              : 'Rough estimate — actual gross depends on your exact salary structure. Use CTC or Payslip mode for accuracy.'
          }
        />
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// HRA exemption helper — works out the exempt amount from basic, HRA received
// and rent, instead of trusting a hand-typed number. Everything is entered
// MONTHLY (that's how payslips and rent receipts read) and ×12 for the maths.
// ---------------------------------------------------------------------------
function HraHelper({ open, onClose, prefillBasic, prefillHra, onApply }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [metro, setMetro] = useState(true);
  const [basic, setBasic] = useState('');
  const [hraReceived, setHraReceived] = useState('');
  const [rent, setRent] = useState('');

  // Pull from the payslip inputs on opening, so we never overwrite something
  // the user has already typed here.
  useEffect(() => {
    if (!open) return;
    if (!basic && prefillBasic) setBasic(String(prefillBasic));
    if (!hraReceived && prefillHra) setHraReceived(String(prefillHra));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const r = useMemo(() => computeHraExemption({
    annualBasic: 12 * num(basic),
    annualHra: 12 * num(hraReceived),
    annualRent: 12 * num(rent),
    metro,
  }), [basic, hraReceived, rent, metro]);

  if (!open) return null;

  const hasInput = num(basic) > 0 || num(hraReceived) > 0 || num(rent) > 0;
  const rows = [
    { key: 'hra',   label: 'HRA received',                          value: r.actualHra },
    { key: 'rent',  label: 'Rent paid − 10% of basic',              value: r.rentMinusTenPct },
    { key: 'basic', label: `${metro ? '50%' : '40%'} of basic`,     value: r.percentOfBasic },
  ];
  const problems = [];
  if (hasInput && num(basic) === 0) problems.push('Enter your monthly basic pay — both limits depend on it.');
  if (hasInput && num(rent) === 0) problems.push('No rent entered — HRA is only exempt if you actually pay rent.');
  if (num(basic) > 0 && num(hraReceived) === 0) problems.push('No HRA received — nothing to exempt if your employer doesn\'t pay HRA.');

  return (
    <CalcCard>
      <SpacedRow>
        <Text style={styles.cardName}>HRA exemption helper</Text>
        <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close HRA helper">
          <AppIcon name="x" size={18} color={themeColors.text.muted} strokeWidth={2.2} />
        </TouchableOpacity>
      </SpacedRow>
      <Note>The exempt amount is the lowest of three limits. Enter monthly figures from your payslip and rent receipt.</Note>

      <View style={styles.field}>
        <Text style={styles.fieldLabel}>City you live in</Text>
        <View style={styles.chipRow}>
          {[
            { id: true,  label: 'Metro',    sub: 'Delhi, Mumbai, Kolkata, Chennai' },
            { id: false, label: 'Other city', sub: 'Everywhere else' },
          ].map((o) => {
            const active = metro === o.id;
            return (
              <TouchableOpacity
                key={String(o.id)}
                onPress={() => setMetro(o.id)}
                activeOpacity={0.7}
                style={[styles.chip, active && styles.chipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${o.label} — ${o.sub}`}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{o.label}</Text>
                <Text style={styles.hraChipSub} numberOfLines={1}>{o.sub}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      <MoneyInput
        label="Monthly basic pay"
        value={basic}
        onChangeText={setBasic}
        hint="Basic plus dearness allowance (DA), if you get DA."
      />
      <MoneyInput
        label="Monthly HRA received"
        value={hraReceived}
        onChangeText={setHraReceived}
        hint="The HRA line on your payslip Earnings side."
      />
      <MoneyInput
        label="Monthly rent paid"
        value={rent}
        onChangeText={setRent}
        hint="What you actually pay your landlord each month."
      />

      {problems.length > 0 && (
        <InfoCallout tone="warning" body={problems.join('\n')} compact />
      )}

      {hasInput && (
        <View style={styles.hraResult}>
          <Text style={styles.hraResultLabel}>Yearly limits</Text>
          <View style={styles.hraMetricsRow}>
            {rows.map((row) => {
              const applies = row.key === r.binding;
              return (
                <View key={row.key} style={[styles.hraMetricTile, applies && styles.hraMetricTileApplies]}>
                  <Text style={styles.hraMetricLabel} numberOfLines={2}>{row.label}</Text>
                  <Text style={[styles.hraMetricValue, applies && styles.hraMetricValueApplies]}>
                    {inr(row.value)}
                  </Text>
                  {applies && (
                    <View style={styles.hraMetricBadgeRow}>
                      <AppIcon name="check" size={10} color={themeColors.state.successSurfaceText} strokeWidth={2.6} />
                      <Text style={styles.hraMetricBadgeText}>Binding limit</Text>
                    </View>
                  )}
                </View>
              );
            })}
          </View>
          <View style={styles.hraDivider} />
          <View style={styles.hraRow}>
            <Text style={styles.hraExemptLabel}>Exempt HRA per year</Text>
            <Text style={styles.hraExemptValue}>{inr(r.exempt)}</Text>
          </View>
          {r.taxableHra > 0 && (
            <Note>{inr(r.taxableHra)} of your HRA stays taxable as salary.</Note>
          )}
          {r.needsLandlordPan && (
            <Note>Rent above ₹1,00,000 a year — you'll need your landlord's PAN to claim this.</Note>
          )}
          <TouchableOpacity
            onPress={() => { onApply(r.exempt); onClose(); }}
            disabled={r.exempt <= 0}
            activeOpacity={0.8}
            style={[styles.hraApply, r.exempt <= 0 && styles.hraApplyDisabled]}
            accessibilityRole="button"
          >
            <Text style={styles.hraApplyText}>
              {r.exempt > 0 ? `Use ${inr(r.exempt)} as HRA exemption` : 'Nothing to exempt yet'}
            </Text>
          </TouchableOpacity>
        </View>
      )}
    </CalcCard>
  );
}

function DerivationCard({ tone, heading, detail, note }) {
  return (
    <InfoCallout
      tone={tone === 'verified' ? 'success' : 'warning'}
      icon={tone === 'verified' ? 'check' : 'alert-triangle'}
      title={heading}
      body={note ? `${detail}\n${note}` : detail}
    />
  );
}

// ---------------------------------------------------------------------------
// Auto-fill dialog
// ---------------------------------------------------------------------------

function AutoFillDialog({ visible, total, onClose, onGross, onTakeHome }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(34);
  const themeColors = useThemeColors();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <TouchableOpacity
        style={styles.modalScrim}
        activeOpacity={1}
        onPress={onClose}
      >
        {/* Inner touchable prevents scrim-tap from closing when tapping card. */}
        <TouchableOpacity activeOpacity={1} style={[styles.modalCard, sheetPad]}>
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>How did you log your salary?</Text>
          <Text style={styles.modalSub}>
            You've logged{' '}
            <Text style={{ fontWeight: '800' }}>
              ₹{total.toLocaleString('en-IN')}
            </Text>
            {' '}of Income this FY. When you added those transactions, did the
            amount you entered represent:
          </Text>

          <TouchableOpacity
            style={styles.modalOption}
            onPress={onTakeHome}
            activeOpacity={0.7}
          >
            <View style={styles.modalOptionIcon}>
              <AppIcon name="landmark" size={20} color={themeColors.accent.primary} strokeWidth={1.8} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalOptionTitle}>
                What landed in my bank (take-home)
              </Text>
              <Text style={styles.modalOptionSub}>
                I'll switch to Take-home mode and pre-fill{' '}
                ₹{Math.round(total / 12).toLocaleString('en-IN')}/month.
                Add your TDS/PF next.
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.modalOption}
            onPress={onGross}
            activeOpacity={0.7}
          >
            <View style={styles.modalOptionIcon}>
              <AppIcon name="file-text" size={20} color={themeColors.accent.primary} strokeWidth={1.8} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalOptionTitle}>
                My gross salary (from payslip Earnings / Form 16)
              </Text>
              <Text style={styles.modalOptionSub}>
                I'll use ₹{total.toLocaleString('en-IN')} as your Gross
                annual salary.
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.modalCancel}
            onPress={onClose}
            activeOpacity={0.7}
          >
            <Text style={styles.modalCancelText}>Cancel</Text>
          </TouchableOpacity>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Sub-components (mostly unchanged from earlier version — retokened only)
// ---------------------------------------------------------------------------

// Digits only — blocks negative signs, letters, and stray punctuation
// a physical keyboard or paste can sneak past the numeric keypad hint.
const digitsOnly = (raw) => String(raw ?? '').replace(/[^0-9]/g, '');

// When the entered amount exceeds `limit`, only `limit` actually counts toward
// the deduction (lib/tax.js clamps it silently) — say so instead of letting
// the user believe the full amount reduced their tax.
const overCapWarning = (value, limit) => (
  Number.isFinite(limit) && num(value) > limit
    ? `Only ₹${limit.toLocaleString('en-IN')} of this counts — amounts above the cap don't reduce your tax further.`
    : null
);

function MoneyInput({ label, value, onChangeText, hint }) {
  return (
    <CalculatorField
      label={label}
      value={value}
      onChangeText={(raw) => onChangeText(digitsOnly(raw))}
      prefix="₹"
      placeholder="0"
      hint={hint}
    />
  );
}

// One editable row of the deductions card. `warning` is for checks with no
// numeric cap (e.g. HRA claimed exceeding salary).
function DeductionRow({ label, value, onChangeText, cap: limit, warning, first = false }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const message = overCapWarning(value, limit) ?? warning;
  const sanitize = (raw) => onChangeText(digitsOnly(raw));

  return (
    <View style={!first && styles.deductionDivider}>
      <View style={styles.deductionShell}>
        <AmountCalculatorButton value={value} onChangeText={sanitize}>
          <View style={styles.deductionRow}>
            <Text style={styles.deductionLabel}>{label}</Text>
            <Text style={styles.deductionRupee}>₹</Text>
            <TextInput
              value={value}
              onChangeText={sanitize}
              keyboardType="decimal-pad"
              style={styles.deductionInput}
              placeholder="0"
              placeholderTextColor={themeColors.text.muted}
              accessibilityLabel={label}
            />
          </View>
        </AmountCalculatorButton>
      </View>
      {message ? (
        <View style={styles.deductionWarn}>
          <AppIcon name="alert-triangle" size={12} color={themeColors.state.warningSurfaceText} strokeWidth={2.2} />
          <Text style={styles.deductionWarnText}>{message}</Text>
        </View>
      ) : null}
    </View>
  );
}

function RegimeTile({ label, tax, highlight }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <View style={[styles.regimeTile, highlight && styles.regimeTileWinner]}>
      <Note>{label}</Note>
      <Text style={[styles.regimeTax, highlight && { color: themeColors.accent.income }]} numberOfLines={1} adjustsFontSizeToFit>
        ₹{tax.toLocaleString('en-IN')}
      </Text>
    </View>
  );
}

// Rebate, relief and surcharge notes for one regime.
function regimeNotes(label, data) {
  const notes = [];
  if (data.rebate > 0 && !data.marginalRelief) notes.push(`${label}: Section 87A rebate applied (₹${data.rebate.toLocaleString('en-IN')}).`);
  if (data.marginalRelief) notes.push(`${label}: marginal relief under 87A applied.`);
  if (data.surchargeRate > 0) notes.push(`${label}: ${data.surchargeRate}% surcharge (₹${data.surcharge.toLocaleString('en-IN')}).`);
  return notes;
}

function RegimeDetails({ oldRegime, newRegime }) {
  const styles = useThemedStyles(makeStyles);
  const rows = [
    { label: 'Taxable income', read: (d) => inr(d.taxable) },
    { label: 'Effective rate', read: (d) => `${(d.effectiveRate * 100).toFixed(1)}%` },
    { label: 'Monthly tax', read: (d) => inr(d.monthlyTax) },
    { label: 'Monthly take-home', read: (d) => inr(d.monthlyTakeHome) },
  ];
  const notes = [...regimeNotes('New regime', newRegime), ...regimeNotes('Old regime', oldRegime)];
  return (
    <>
      <View style={styles.compareRow}>
        <Text style={[styles.compareLabel, styles.compareHead]} />
        <Text style={[styles.compareValue, styles.compareHead]}>New</Text>
        <Text style={[styles.compareValue, styles.compareHead]}>Old</Text>
      </View>
      {rows.map((row) => (
        <View key={row.label} style={styles.compareRow}>
          <Text style={styles.compareLabel}>{row.label}</Text>
          <Text style={styles.compareValue}>{row.read(newRegime)}</Text>
          <Text style={styles.compareValue}>{row.read(oldRegime)}</Text>
        </View>
      ))}
      {notes.map((note) => <Note key={note}>{note}</Note>)}
    </>
  );
}

function SlabBreakdown({ data }) {
  const colors = useThemeColors();
  return (
    <KvCard>
      {data.breakdown.length === 0 ? (
        <KvRow label="Taxable income falls within the zero-tax slab" value="₹0" />
      ) : null}
      {data.breakdown.map((b) => (
        <KvRow key={b.from} label={slabLabel(b)} value={inr(b.tax)} />
      ))}
      {data.rebate > 0 ? <KvRow label="Rebate under 87A" value={`−${inr(data.rebate)}`} valueColor={colors.accent.income} /> : null}
      {data.surcharge > 0 ? <KvRow label={`Surcharge (${data.surchargeRate}%)`} value={inr(data.surcharge)} /> : null}
      <KvRow label="Cess (4%)" value={inr(data.cess)} />
      <KvRow label="Total tax" value={inr(data.totalTax)} />
    </KvCard>
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Sum all Income transactions posted within the current Indian FY
// (Apr 1 → Mar 31 of the following year). Used by "auto-fill from
// my income".
function sumCurrentFYIncome(incomeList, fxRates, baseCurrency) {
  const now = new Date();
  const fyStartYear = now.getMonth() < 3 ? now.getFullYear() - 1 : now.getFullYear();
  const start = new Date(fyStartYear, 3, 1);
  const end   = new Date(fyStartYear + 1, 2, 31, 23, 59, 59);
  let sum = 0;
  for (const item of incomeList) {
    const d = new Date(item.createdAt);
    // Foreign-currency income counts at its base-currency value.
    if (d >= start && d <= end) sum += Number(baseAmountOf(item, fxRates, baseCurrency, 'amount')) || 0;
  }
  return sum;
}

// Format a value with the "L" suffix for lakhs to keep the caps compact.
function cap(n) {
  if (n >= 100000) return `${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000)   return `${(n / 1000).toFixed(0)}K`;
  return String(n);
}

const inr = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

// The top of a slab is where the income actually stops inside it.
function slabLabel(slab) {
  const upper = inr(slab.from + slab.inSlab);
  if (slab.from === 0) return `Up to ${upper}`;
  return `${inr(slab.from)} to ${upper} at ${slab.rate}%`;
}

// Copy under the comparison given a result.
function recommendation(result) {
  if (result.old.totalIncome === 0) return { body: '' };
  if (result.better === 'tie') {
    return { body: 'At this income level, the two regimes work out identically.' };
  }
  const savePerMonth = Math.round(result.savings / 12);
  return {
    body: `That's about ₹${savePerMonth.toLocaleString('en-IN')} per month. ${
      result.better === 'new'
        ? "New regime doesn't need any investment proofs — simpler for most salaried filers."
        : "Old regime pays off if you're already using deductions worth this much."
    }`,
  };
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
  headerLink: { paddingHorizontal: 6 },
  fields: { gap: 10 },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  cardName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  footer: { paddingHorizontal: 4 },
  resetRow: { alignItems: 'center', paddingVertical: 4 },

  regimeRow: { flexDirection: 'row', gap: 10 },
  regimeTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  regimeTileWinner: {
    borderWidth: 2,
    borderColor: c.accent.primary,
    paddingVertical: 11,
    paddingHorizontal: 13,
  },
  regimeTax: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.4,
    fontVariant: ['tabular-nums'],
    color: c.text.primary,
    marginTop: 2,
  },

  deductionCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  deductionDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  // AmountCalculatorButton adds 6px below itself for standalone use.
  deductionShell: { marginBottom: -6 },
  deductionRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 50, paddingLeft: 14 },
  deductionLabel: { flex: 1, minWidth: 0, fontSize: 14, color: c.text.primary },
  deductionRupee: { fontSize: 14, fontWeight: '700', color: c.text.muted },
  deductionInput: {
    width: 88,
    fontSize: 14,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    color: c.text.primary,
    padding: 0,
  },
  deductionWarn: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, paddingHorizontal: 14, paddingBottom: 10 },
  deductionWarnText: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },

  compareRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  compareLabel: { flex: 1.4, minWidth: 0, fontSize: 14, color: c.text.primary },
  compareValue: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '700', color: c.text.primary, textAlign: 'right', fontVariant: ['tabular-nums'] },
  compareHead: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },

  chipRow: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    alignItems: 'center',
  },
  chipActive: { borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextActive: { fontWeight: '700', color: c.accent.primary },
  hraChipSub: { fontSize: 10, color: c.text.muted, marginTop: 2, paddingHorizontal: 4 },

  modeHelperText: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  // --- HRA exemption helper result ---
  hraResult: {
    borderRadius: 14,
    backgroundColor: c.state.successSurface,
    padding: spacing.md,
    gap: 6,
  },
  hraResultLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: c.state.successSurfaceText,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  hraMetricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  hraMetricTile: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 92,
    padding: spacing.sm,
    borderRadius: 12,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: 2,
  },
  hraMetricTileApplies: { borderColor: c.accent.income },
  hraMetricLabel: { fontSize: 11, color: c.text.secondary, fontWeight: '600', lineHeight: 14 },
  hraMetricValue: { fontSize: 13, color: c.text.primary, fontWeight: '800', fontVariant: ['tabular-nums'] },
  hraMetricValueApplies: { color: c.state.successSurfaceText },
  hraMetricBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  hraMetricBadgeText: { fontSize: 10, fontWeight: '700', color: c.state.successSurfaceText },
  hraRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  hraDivider: { height: 1, backgroundColor: c.border.strong, marginVertical: 2 },
  hraExemptLabel: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  hraExemptValue: { fontSize: 18, fontWeight: '800', color: c.state.successSurfaceText, fontVariant: ['tabular-nums'] },
  hraApply: {
    marginTop: 4,
    minHeight: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
  hraApplyDisabled: { backgroundColor: withAlpha(c.accent.primary, 0.35) },
  hraApplyText: { fontSize: 14, fontWeight: '800', color: c.text.inverse },

  // --- Auto-fill dialog (Modal) ---
  modalScrim: {
    flex: 1,
    backgroundColor: c.bg.scrim,
    justifyContent: 'flex-end',
  },
  modalHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  modalCard: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 34,
    gap: spacing.md,
    // Slight lift so it doesn't feel flat on top of the scrim.
    ...(Platform.OS === 'ios'
      ? { boxShadow: [{ offsetX: 0, offsetY: 8, blurRadius: 16, color: 'rgba(0, 0, 0, 0.2)' }] }
      : { elevation: 8 }),
  },
  modalTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  modalSub: { fontSize: 13, color: c.text.secondary, lineHeight: 18 },
  modalOption: {
    flexDirection: 'row',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    alignItems: 'center',
  },
  modalOptionIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: withAlpha(c.accent.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalOptionTitle: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  modalOptionSub: { fontSize: 12.5, color: c.text.secondary, marginTop: 2, lineHeight: 17 },
  modalCancel: { paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, alignItems: 'center' },
  modalCancelText: { fontSize: 13, fontWeight: '700', color: c.text.secondary },

  // --- Upload PDF button (Payslip mode) ---
  uploadPdfBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  uploadPdfBtnBusy: { opacity: 0.7 },
  uploadPdfBtnIcon: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: withAlpha(c.accent.primary, 0.12),
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadPdfBtnText: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  uploadPdfBtnSub: { fontSize: 12.5, color: c.text.secondary, marginTop: 2, lineHeight: 17 },
});
