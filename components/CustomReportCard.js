import { useState } from 'react';
import { Text, TextInput, View } from 'react-native';

import SpeakToFillButton from './SpeakToFillButton';
import ShareBreakdown from './ShareBreakdown';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import {
  buildCustomReport,
  parseReportRequest,
  resolveReportPeriod,
  subjectLabel,
} from '../lib/customReport';
import { showDialog } from '../lib/dialog';
import { usePeriodPrefs } from '../lib/periodPrefs';

// Rendered inside an expandable row on Reports, which supplies the card.
export default function CustomReportCard({
  expenses,
  income,
  investments,
  transfers,
  loans,
  categories,
  accounts,
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useThemeColors();
  const { baseCurrency, fxRates, whisperApiKey } = useSettings();
  const periodPrefs = usePeriodPrefs();
  const [heard, setHeard] = useState('');
  const [typed, setTyped] = useState('');
  const [generated, setGenerated] = useState(null);
  // True when the request named no period we understood and This FY is shown.
  const [periodGuessed, setPeriodGuessed] = useState(false);

  const applySpoken = (text) => {
    const parsed = parseReportRequest(text, { weekStartDay: periodPrefs.weekStartDay });
    if (!parsed.ok) {
      showDialog(
        'Didn’t catch a report',
        'Try “last FY expenses” or “loans for the last two years”.',
      );
      return;
    }
    setHeard(text.trim());
    setPeriodGuessed(parsed.periodRecognised === false);
    setGenerated(buildCustomReport({
      subject: parsed.subject,
      range: resolveReportPeriod(parsed.periodId, { ...parsed, monthStartDay: periodPrefs.monthStartDay }),
      expenses,
      income,
      investments,
      transfers,
      loans,
      accounts,
      categories,
      fxRates,
      baseCurrency,
    }));
  };

  return (
    <View style={styles.root}>
      {/* Typing always works; the mic is an extra when speech is available. */}
      <View style={styles.titleRow}>
        <TextInput
          value={typed}
          onChangeText={setTyped}
          onSubmitEditing={() => typed.trim() && applySpoken(typed)}
          placeholder="e.g. last FY expenses"
          placeholderTextColor={c.text.muted}
          returnKeyType="search"
          style={styles.input}
          accessibilityLabel="Ask for a report"
        />
        <SpeakToFillButton
          pill
          onTranscript={applySpoken}
          onNeedsManualInput={() => showDialog(
            'Voice not available',
            'Type your request in the box instead. For voice, use a dev build or add a Whisper key in Settings.',
          )}
          whisperApiKey={whisperApiKey}
          accentColor={c.accent.primary}
        />
      </View>
      <Text style={styles.hint}>
        Any period and subject, like “May 2026 expenses”, “FY 2024-25 income” or “last two years loans”.
      </Text>

      {heard ? <Text style={styles.heard}>“{heard}”</Text> : null}

      {generated ? (
        <View style={styles.result}>
          <Text style={styles.resultTitle}>
            {subjectLabel(generated.subject)} · {generated.range.label}
          </Text>
          {periodGuessed ? (
            <Text style={styles.heard}>No period recognised, so this shows the current FY. Try “May 2026”, “last 6 months” or “last quarter”.</Text>
          ) : null}

          {(generated.subject === 'full' || generated.subject === 'expense' || generated.subject === 'income' || generated.subject === 'investment') && (
            <View>
              {(generated.subject === 'full' || generated.subject === 'income') && (
                <Metric first label="Income" value={generated.stats.totalIncome} color={c.accent.income} baseCurrency={baseCurrency} />
              )}
              {generated.subject === 'full' && generated.stats.totalCredit > 0 && (
                <Metric label="Loan credited" value={generated.stats.totalCredit} color={c.accent.teal} baseCurrency={baseCurrency} />
              )}
              {(generated.subject === 'full' || generated.subject === 'expense') && (
                <Metric first={generated.subject === 'expense'} label="Expenses" value={generated.stats.totalExpense} color={c.accent.expense} baseCurrency={baseCurrency} />
              )}
              {(generated.subject === 'full' || generated.subject === 'investment') && (
                <Metric first={generated.subject === 'investment'} label="Invested" value={generated.stats.totalInvestment} color={c.accent.investment} baseCurrency={baseCurrency} />
              )}
              {generated.subject === 'full' && generated.stats.totalRepayment > 0 && (
                <Metric label="Loan principal" value={generated.stats.totalRepayment} color={c.accent.transfer} baseCurrency={baseCurrency} />
              )}
              {generated.subject === 'full' && (
                <Metric
                  label={generated.stats.net >= 0 ? 'Cash left' : 'Over spent'}
                  value={Math.abs(generated.stats.net)}
                  color={generated.stats.net >= 0 ? c.accent.transfer : c.accent.expense}
                  baseCurrency={baseCurrency}
                />
              )}
            </View>
          )}

          {(generated.subject === 'loan' || generated.subject === 'full') && (
            <>
              <View>
                <Metric first label="Interest paid" value={generated.loans.interest} color={c.state.warningSurfaceText} baseCurrency={baseCurrency} />
                <Metric label="Principal paid" value={generated.loans.principal} color={c.accent.transfer} baseCurrency={baseCurrency} />
                <Metric label="Current outstanding" value={generated.loans.outstanding} color={c.accent.expense} baseCurrency={baseCurrency} />
              </View>
              {generated.loans.rows.length === 0 ? (
                <Text style={styles.small}>No loan payments in this period.</Text>
              ) : (
                <View>
                  {generated.loans.rows.map((row, i) => (
                    <View key={row.id} style={[styles.row, i > 0 && styles.divider]}>
                      <View style={styles.copy}>
                        <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                        <Text style={styles.small}>
                          {row.payments} payment{row.payments === 1 ? '' : 's'}
                        </Text>
                      </View>
                      <Text style={styles.amount}>
                        {formatMoneyCurrency(row.interest + row.principal, baseCurrency)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </>
          )}

          {(generated.subject === 'expense' || generated.subject === 'full') && (
            <Breakdown title="Expenses by category" rows={generated.expenseBreakdown} baseCurrency={baseCurrency} empty="No expenses in this period." />
          )}
          {generated.subject === 'expense' && generated.top10.length > 0 && (
            <View>
              <Text style={styles.subhead}>Top expenses</Text>
              {generated.top10.slice(0, 8).map((tx, i) => {
                const cat = categories.expense?.find((item) => item.id === tx.categoryId);
                const categoryName = cat?.label ?? 'Unknown';
                return (
                  <View key={tx.id} style={[styles.row, i > 0 && styles.divider]}>
                    <View style={styles.copy}>
                      <Text style={styles.name} numberOfLines={1}>{tx.note || categoryName}</Text>
                      {tx.note ? <Text style={styles.small} numberOfLines={1}>{categoryName}</Text> : null}
                    </View>
                    <Text style={[styles.amount, { color: c.accent.expense }]}>
                      {formatMoneyCurrency(tx.amount, baseCurrency)}
                    </Text>
                  </View>
                );
              })}
            </View>
          )}
          {(generated.subject === 'income') && (
            <Breakdown title="Income by source" rows={generated.incomeBreakdown} baseCurrency={baseCurrency} empty="No income in this period." />
          )}
          {(generated.subject === 'investment') && (
            <Breakdown title="Investments by category" rows={generated.investmentBreakdown} baseCurrency={baseCurrency} empty="No investments in this period." />
          )}
        </View>
      ) : null}
    </View>
  );
}

function Metric({ label, value, color, baseCurrency, first = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.row, !first && styles.divider]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.amount, { color }]} numberOfLines={1}>
        {formatMoneyCurrency(value, baseCurrency)}
      </Text>
    </View>
  );
}

function Breakdown({ title, rows, baseCurrency, empty }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View>
      <Text style={styles.subhead}>{title}</Text>
      <ShareBreakdown rows={rows} baseCurrency={baseCurrency} empty={empty} />
    </View>
  );
}

const makeStyles = (c) => ({
  root: { gap: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  input: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    fontSize: 15,
    color: c.text.primary,
  },
  heard: { fontSize: 13, fontWeight: '600', color: c.text.primary },
  result: {
    marginTop: 4,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
    gap: 12,
  },
  resultTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  copy: { flex: 1, minWidth: 0 },
  name: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  metricLabel: { flex: 1, fontSize: 14, color: c.text.secondary },
  amount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  subhead: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
    marginBottom: 8,
  },
});
