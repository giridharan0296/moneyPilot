// ----------------------------------------------------------------------------
// ReportsScreen — analytics & trends over transactions.
//
// Sections:
//   A. Period chips (This month / 3 months / 12 months / FY). Custom reveals From / To
//      date chips, kept in Reports' own date filter.
//   B. Earned, spent, savings rate for that period, with a Details link for
//      the full totals (invested, loans, cash left)
//   C. 12-month income and spending bars (fixed rolling window)
//   D. Breakdown compared with the same period last year, and top spends
//   E. More reports: must pay / need / want, income, investments (by
//      category or broker), tax year TDS, and "Ask for a report", each opened
//      in place. The header's search button opens the last one.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutAnimation,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from '../components/AppIcon';
import { NATURES, natureTint, summarizeByNature } from '../lib/nature';
import CustomReportCard from '../components/CustomReportCard';
import ShareBreakdown, { sharePercent } from '../components/ShareBreakdown';
import DateFilterBar from '../components/DateFilterBar';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import KeyboardSafeView from '../components/KeyboardSafeView';
import BudgetReportSection, { budgetReportHint } from '../components/BudgetReportSection';
import { useBudgets } from '../contexts/BudgetContext';
import { expensesInBase } from '../lib/budget';
import { buildBudgetReport, monthsForPreset } from '../lib/budgetReport';
import { DateFilterProvider, useDateFilter } from '../contexts/DateFilterContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useLoans } from '../contexts/LoansContext';
import '../lib/motion';
import buildCsv from '../lib/exportCsv';
import { usePeriodPrefs } from '../lib/periodPrefs';
import {
  compareGroups,
  filterToRange,
  presetRange,
  previousYearRange,
  PERIOD_UNIT_NOTE,
  periodTotals,
  REPORT_PRESETS,
  spendingTrendNote,
} from '../lib/reportPeriods';
import {
  flowInvestments,
  groupModeLabel,
  periodStats,
  REPORT_GROUP_MODES,
  spendByBroker,
  spendByGroup,
  topExpenses,
} from '../lib/reports';
import { saveTextFile } from '../lib/saveFile';
import {
  baseAmountOf,
  formatMoneyDisplay,
} from '../lib/currency';
import {
  financialYearRange,
  financialYearStartYear,
} from '../lib/financialYear';
import { sumFYPayslipTds } from '../lib/payslipIncome';
import { showDialog } from '../lib/dialog';

// Swap each tx's `amount` for its base-currency equivalent so downstream
// aggregators (periodStats, spendByCategory, topExpenses, periodTotals)
// can stay currency-agnostic. Preserves everything else on the row.
function toBaseAmountRows(list, fxRates, baseCurrency) {
  return list.map((tx) => ({
    ...tx,
    amount: baseAmountOf(tx, fxRates, baseCurrency, 'amount'),
  }));
}

const BAR_AREA_HEIGHT = 100;
const TOP_SPENDS_PREVIEW = 3;

function animateExpand() {
  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

function buildFinancialYearStats(startYear, expenses, income, investments, transfers, accounts, fxRates, baseCurrency) {
  const fy = financialYearRange(startYear);
  const inFY = (tx) => {
    const date = new Date(tx.createdAt);
    return date >= fy.start && date <= fy.end;
  };
  const fyExpenses = toBaseAmountRows(expenses.filter(inFY), fxRates, baseCurrency);
  const fyIncome = toBaseAmountRows(income.filter(inFY), fxRates, baseCurrency);
  const fyInvestments = toBaseAmountRows(flowInvestments(investments.filter(inFY)), fxRates, baseCurrency);
  const fyTransfers = transfers.filter(inFY);
  const fiscalStats = periodStats(fyExpenses, fyIncome, fyInvestments, {
    transfers: fyTransfers,
    accounts,
    fxRates,
    baseCurrency,
  });
  const payslipTax = sumFYPayslipTds(income.filter(inFY), startYear);
  return {
    label: fy.label,
    isPartial: fy.isPartial,
    income: fiscalStats.totalIncome,
    expenses: fiscalStats.totalExpense,
    saved: fiscalStats.net,
    investments: fiscalStats.totalInvestment,
    repayment: fiscalStats.totalRepayment,
    credit: fiscalStats.totalCredit,
    payslipTds: payslipTax.totalTds,
    payslipMonths: payslipTax.payslipCount,
  };
}

// Custom is just a From and To date; the chips above cover the month, three
// months and the financial year.
const CUSTOM_MODES = [{ kind: 'custom', label: 'Dates' }];

// Reports keeps its own period: Custom used to drive the app-wide filter, so
// picking a range here also changed Money, Transfers and Account activity,
// and it opened on "this month", the same as the This month chip.
export default function ReportsScreen(props) {
  return (
    <DateFilterProvider initialKind="custom">
      <ReportsContent {...props} />
    </DateFilterProvider>
  );
}

function ReportsContent({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { categories, accounts, baseCurrency, fxRates, brokers } = useSettings();
  const [preset, setPreset] = useState('fy');
  const [groupMode, setGroupMode] = useState('category');
  const [groupPickerOpen, setGroupPickerOpen] = useState(false);
  const [expanded, setExpanded] = useState({});
  const [showAllTop, setShowAllTop] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [investView, setInvestView] = useState('category'); // 'category' | 'broker'
  const scrollRef = useRef(null);
  const [taxFyStartYear, setTaxFyStartYear] = useState(() => financialYearStartYear());
  const currentFyStartYear = financialYearStartYear();
  const groupLabel = groupModeLabel(groupMode);

  const toggleSection = (key) => {
    animateExpand();
    setExpanded((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Broker list mirrors what investment transactions can be tagged with
  // — stripped of the CSV-import-only `generic` bucket so a synthetic
  // "Unassigned" slice (bucketed by spendByBroker) doesn't collide with
  // it. Sourced from useSettings().brokers so user renames / additions
  // via the Brokers management screen flow through into the report
  // without a rebuild.
  const reportBrokers = useMemo(
    () => (Array.isArray(brokers) ? brokers.filter((b) => b.id !== 'generic') : []),
    [brokers],
  );
  const { expenses, income, investments } = useTransactions();
  const { budgets } = useBudgets();
  const { transfers } = useTransfers();
  const { loans } = useLoans();
  const { range: customRange } = useDateFilter();
  const periodPrefs = usePeriodPrefs();

  // The presets are local to Reports so picking one leaves the date filter
  // shared with Home and Transactions alone. Custom drives that filter.
  const range = useMemo(
    () => (preset === 'custom' ? customRange : presetRange(preset, new Date(), periodPrefs.monthStartDay)),
    [preset, customRange, periodPrefs],
  );

  // Original-currency rows for the period, which is what the CSV export needs.
  const inPeriod = useMemo(() => ({
    expenses:    filterToRange(expenses, range),
    income:      filterToRange(income, range),
    investments: filterToRange(investments, range),
    transfers:   filterToRange(transfers, range),
  }), [expenses, income, investments, transfers, range]);

  const statsContext = useMemo(
    () => ({ transfers: inPeriod.transfers, accounts, fxRates, baseCurrency }),
    [inPeriod.transfers, accounts, fxRates, baseCurrency],
  );

  // Rewrite each row's `amount` to its base-currency value so all the
  // aggregators below see a single-currency stream.
  const filtered = useMemo(() => ({
    expenses:    toBaseAmountRows(inPeriod.expenses, fxRates, baseCurrency),
    income:      toBaseAmountRows(inPeriod.income, fxRates, baseCurrency),
    investments: toBaseAmountRows(flowInvestments(inPeriod.investments), fxRates, baseCurrency),
  }), [inPeriod, fxRates, baseCurrency]);

  const stats = useMemo(
    () => periodStats(
      filtered.expenses,
      filtered.income,
      filtered.investments,
      statsContext,
    ),
    [filtered, statsContext],
  );

  // Reports → Budgets: monthly budgets over the finished months the
  // period chips cover (3 months, the tax year so far, otherwise 12).
  const budgetMonths = monthsForPreset(preset);
  const budgetReport = useMemo(
    () => buildBudgetReport(budgets, expensesInBase(expenses, fxRates, baseCurrency), { months: budgetMonths }),
    [budgets, expenses, fxRates, baseCurrency, budgetMonths, periodPrefs],
  );

  const expenseBreakdown = useMemo(
    () => spendByGroup(filtered.expenses, groupMode, categories.expense),
    [filtered.expenses, categories.expense, groupMode],
  );

  const comparedRows = useMemo(() => {
    const priorRange = previousYearRange(range, new Date());
    const priorRows = priorRange
      ? toBaseAmountRows(filterToRange(expenses, priorRange), fxRates, baseCurrency)
      : [];
    return compareGroups(expenseBreakdown, spendByGroup(priorRows, groupMode, categories.expense));
  }, [range, expenses, fxRates, baseCurrency, expenseBreakdown, groupMode, categories.expense]);
  const hasComparison = comparedRows.some((row) => row.changePct != null);

  // Amounts were already rewritten to base currency above.
  const natureSplit = useMemo(
    () => summarizeByNature(filtered.expenses, categories.expense, (t) => t.amount),
    [filtered.expenses, categories.expense],
  );

  const incomeBreakdown = useMemo(
    () => spendByGroup(filtered.income, groupMode, categories.income),
    [filtered.income, categories.income, groupMode],
  );

  const investmentBreakdown = useMemo(
    () => spendByGroup(filtered.investments, groupMode, categories.investment),
    [filtered.investments, categories.investment, groupMode],
  );

  // Investment $$ per broker — mirrors category-breakdown, keyed on
  // brokerId. Rows without a broker are surfaced under a "No broker
  // set" slice by spendByBroker so the pie percentages still add to
  // 100 % of the window; that missing bucket is exactly the "did I
  // forget to tag this?" hint we want to give the user.
  const brokerBreakdown = useMemo(
    () => spendByBroker(filtered.investments, reportBrokers),
    [filtered.investments, reportBrokers],
  );

  // Bars for the picked period: days, weeks, months, quarters or years,
  // depending on its length (see periodTotals).
  const trend = useMemo(
    () => periodTotals(filtered.expenses, filtered.income, range),
    [filtered.expenses, filtered.income, range],
  );
  // The month-by-month note only reads right when the bars are months
  // ending with this one (12 months, or a custom range up to today).
  const trendNote = useMemo(() => {
    const last = trend.buckets[trend.buckets.length - 1];
    return trend.unit === 'month' && last?.current ? spendingTrendNote(trend.buckets, new Date()) : '';
  }, [trend]);

  const top10 = useMemo(
    () => topExpenses(filtered.expenses, 10),
    [filtered.expenses],
  );
  const visibleTop = showAllTop ? top10 : top10.slice(0, TOP_SPENDS_PREVIEW);

  const financialYear = useMemo(
    () => buildFinancialYearStats(
      taxFyStartYear,
      expenses,
      income,
      investments,
      transfers,
      accounts,
      fxRates,
      baseCurrency,
    ),
    [taxFyStartYear, expenses, income, investments, transfers, accounts, fxRates, baseCurrency],
  );

  // Same CSV as Settings' export, limited to the period on screen.
  useLayoutEffect(() => {
    const handleExport = async () => {
      const count = inPeriod.expenses.length + inPeriod.income.length + inPeriod.investments.length
        + inPeriod.transfers.length;
      if (count === 0) {
        showDialog('Nothing to export', 'There are no transactions in this period.');
        return;
      }
      setExporting(true);
      try {
        const csv = buildCsv(
          {
            expenses: inPeriod.expenses,
            income: inPeriod.income,
            investments: inPeriod.investments,
            transfers: inPeriod.transfers,
          },
          { categories, accounts, baseCurrency },
        );
        const result = await saveTextFile({
          filename: `report-${new Date().toISOString().slice(0, 10)}.csv`,
          content: csv,
          mimeType: 'text/csv',
        });
        if (!result.ok) {
          showDialog('Export failed', result.reason ?? 'Unknown error');
        } else if (result.reason === 'no_share' && result.savedTo) {
          showDialog('File saved', `Saved to:\n${result.savedTo}`);
        }
      } catch (e) {
        console.warn('Export failed:', e);
        showDialog('Export failed', e.message ?? 'Unknown error');
      } finally {
        setExporting(false);
      }
    };
    // "Ask for a report" is the last section, so opening it scrolls to the end.
    const openAsk = () => {
      animateExpand();
      setExpanded((prev) => ({ ...prev, ask: true }));
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
    };
    navigation.setOptions({
      headerRight: () => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <TouchableOpacity
            onPress={openAsk}
            hitSlop={12}
            accessibilityRole="button"
            accessibilityLabel="Ask for a report"
          >
            <AppIcon name="search" size={20} color={themeColors.accent.primary} strokeWidth={2.2} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleExport}
            disabled={exporting}
            hitSlop={12}
            style={{ paddingHorizontal: 6, opacity: exporting ? 0.5 : 1 }}
            accessibilityRole="button"
            accessibilityLabel="Export this period as a CSV file"
          >
            <Text style={{ fontSize: 14, fontWeight: '700', color: themeColors.accent.primary }}>
              {exporting ? 'Exporting' : 'Export'}
            </Text>
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, exporting, inPeriod, categories, accounts, baseCurrency, themeColors.accent.primary]);

  const savingsPct = Math.round(stats.savingsRate * 100);
  const compactFrom = 100000;
  const hasExpenses = filtered.expenses.length > 0;
  const comparedTotal = comparedRows.reduce((sum, row) => sum + (row.value || 0), 0);
  const investRows = investView === 'broker' ? brokerBreakdown : investmentBreakdown;

  return (
    <KeyboardSafeView>
      <ScrollView
        ref={scrollRef}
        style={styles.screen}
        contentContainerStyle={styles.container}
      >
        {/* All five chips share one row, so none is cut off at the edge. */}
        <View style={styles.presetRow}>
          {REPORT_PRESETS.map((option) => {
            const selected = option.key === preset;
            return (
              <TouchableOpacity
                key={option.key}
                onPress={() => setPreset(option.key)}
                activeOpacity={0.7}
                style={[styles.chip, styles.presetChip, selected && styles.chipSelected]}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={option.rangeLabel ?? option.label}
              >
                <Text
                  style={[styles.chipText, selected && styles.chipTextSelected]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                >
                  {option.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {preset === 'custom' ? <DateFilterBar modes={CUSTOM_MODES} style={styles.customBar} /> : null}

        <View style={styles.tileRow}>
          <StatTile label="Earned" color={themeColors.accent.income}>
            {formatMoneyDisplay(stats.totalIncome, baseCurrency, { compactFrom })}
          </StatTile>
          <StatTile label="Spent" color={themeColors.accent.expense}>
            {formatMoneyDisplay(stats.totalExpense, baseCurrency, { compactFrom })}
          </StatTile>
          <StatTile label="Savings rate" color={themeColors.text.primary}>
            {`${savingsPct}%`}
          </StatTile>
        </View>

        <View style={styles.tileNote}>
          <Text style={[styles.small, styles.rowCopy]}>Savings rate counts money you invest as saved.</Text>
          <TouchableOpacity
            onPress={() => toggleSection('periodTotals')}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityState={{ expanded: !!expanded.periodTotals }}
          >
            <Text style={styles.link}>{expanded.periodTotals ? 'Hide details' : 'Details'}</Text>
          </TouchableOpacity>
        </View>

        {expanded.periodTotals ? (
          <View style={styles.padCard}>
            <View>
              <KeyValue first label="Income" value={formatMoneyDisplay(stats.totalIncome, baseCurrency)} color={themeColors.accent.income} />
              {stats.totalCredit > 0 && (
                <KeyValue label="Loan credited" value={formatMoneyDisplay(stats.totalCredit, baseCurrency)} color={themeColors.accent.teal} />
              )}
              <KeyValue label="Expenses" value={formatMoneyDisplay(stats.totalExpense, baseCurrency)} color={themeColors.accent.expense} />
              <KeyValue label="Invested" value={formatMoneyDisplay(stats.totalInvestment, baseCurrency)} color={themeColors.accent.investment} />
              {stats.totalRepayment > 0 && (
                <KeyValue label="Loan principal" value={formatMoneyDisplay(stats.totalRepayment, baseCurrency)} color={themeColors.accent.transfer} />
              )}
              <KeyValue
                label={stats.net >= 0 ? 'Cash left' : 'Over spent'}
                value={formatMoneyDisplay(Math.abs(stats.net), baseCurrency)}
                color={stats.net >= 0 ? themeColors.accent.transfer : themeColors.accent.expense}
              />
            </View>
            <Text style={styles.small}>
              Cash left is income and loans received, minus expenses, investing and loan principal.
              Savings rate is (income − expenses) ÷ income, so investing and loan principal still
              count as saved. Loan interest is in expenses. Transfers between your own accounts
              are not counted.
            </Text>
          </View>
        ) : null}

        <View style={styles.padCard}>
          <View style={styles.spread}>
            <Text style={styles.sectionLabel}>Income and spending</Text>
            <View style={styles.legend}>
              <View style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: themeColors.accent.income }]} />
                <Text style={styles.legendText}>Income</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.swatch, { backgroundColor: themeColors.accent.expense }]} />
                <Text style={styles.legendText}>Spent</Text>
              </View>
            </View>
          </View>
          <PeriodBars data={trend.buckets} />
          {trendNote ? <Text style={styles.small}>{trendNote}</Text> : null}
          <Text style={styles.small}>{PERIOD_UNIT_NOTE[trend.unit]}</Text>
        </View>

        <View>
          <View style={[styles.spread, styles.sectionHead]}>
            <Text style={[styles.sectionLabel, styles.sectionLabelFlex]}>
              By {groupLabel.toLowerCase()}{hasComparison ? ', compared with last year' : ''}
            </Text>
            <TouchableOpacity
              onPress={() => setGroupPickerOpen((open) => !open)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ expanded: groupPickerOpen }}
            >
              <Text style={styles.link}>Group by</Text>
            </TouchableOpacity>
          </View>
          {groupPickerOpen ? (
            <>
              <GroupBySelector mode={groupMode} onChange={setGroupMode} />
              <Text style={[styles.small, styles.groupNote]}>
                Also groups Income and Investments under More reports.
              </Text>
            </>
          ) : null}
          {!hasExpenses ? (
            // One message for both this breakdown and Top spends.
            <VisualEmptyState
              icon="pie-chart"
              title="No expenses in this period"
              body="Change the period or add an expense to see the breakdown and your top spends."
              tint={themeColors.accent.expense}
            />
          ) : (
            <View style={styles.card}>
              {comparedRows.map((row, i) => (
                <View key={row.key} style={[styles.compareRow, i > 0 && styles.divider]}>
                  <View style={[styles.swatch, { backgroundColor: row.color ?? themeColors.text.muted }]} />
                  <View style={styles.rowCopy}>
                    <Text style={styles.rowName} numberOfLines={1}>{row.label}</Text>
                    <Text style={styles.small}>{sharePercent(row.value, comparedTotal)} of spending</Text>
                  </View>
                  <ChangePill percent={row.changePct} />
                  <Text style={styles.rowAmount}>{formatMoneyDisplay(row.value, baseCurrency)}</Text>
                </View>
              ))}
            </View>
          )}
        </View>

        {hasExpenses && top10.length > 0 ? (
        <View>
          <Text style={[styles.sectionLabel, styles.sectionHead]}>Top spends</Text>
            <View style={styles.card}>
              {visibleTop.map((tx, i) => {
                const cat = categories.expense.find((c) => c.id === tx.categoryId);
                const acc = accounts.find((a) => a.id === tx.accountId);
                const categoryName = cat?.label ?? 'Unknown';
                const meta = [tx.note ? categoryName : '', formatDate(tx.createdAt), acc?.label ?? '']
                  .filter(Boolean)
                  .join(' · ');
                return (
                  <View key={tx.id} style={[styles.compareRow, i > 0 && styles.divider]}>
                    <View style={styles.rowCopy}>
                      <Text style={styles.rowName} numberOfLines={1}>{tx.note || categoryName}</Text>
                      <Text style={styles.small} numberOfLines={1}>{meta}</Text>
                    </View>
                    <Text style={[styles.rowAmount, { color: themeColors.accent.expense }]}>
                      {formatMoneyDisplay(tx.amount, baseCurrency)}
                    </Text>
                  </View>
                );
              })}
              {top10.length > TOP_SPENDS_PREVIEW ? (
                <TouchableOpacity
                  onPress={() => {
                    animateExpand();
                    setShowAllTop((show) => !show);
                  }}
                  style={[styles.compareRow, styles.divider]}
                  accessibilityRole="button"
                >
                  <Text style={styles.link}>{showAllTop ? 'Show fewer' : `Show top ${top10.length}`}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
        </View>
        ) : null}

        <View>
          <Text style={[styles.sectionLabel, styles.sectionHead]}>More reports</Text>
          <View style={styles.card}>
            <ExpandableReportSection
              first
              icon="scale"
              tone={{ background: themeColors.accent.primarySoft, foreground: themeColors.accent.primary }}
              title="Must pay, need and want"
              hint={natureSplit.total > 0
                ? `Must ${Math.round((natureSplit.must / natureSplit.total) * 100)}% · Need ${Math.round((natureSplit.need / natureSplit.total) * 100)}% · Want ${Math.round((natureSplit.want / natureSplit.total) * 100)}%`
                : 'No expenses in this period'}
              expanded={expanded.nature}
              onToggle={() => toggleSection('nature')}
            >
              {natureSplit.total <= 0 ? (
                <Text style={styles.small}>No expenses in this period.</Text>
              ) : (
                <>
                  <View style={styles.natureBar}>
                    {NATURES.map((n) => (
                      natureSplit[n.id] > 0
                        ? <View key={n.id} style={{ flex: natureSplit[n.id], backgroundColor: natureTint(n.id, themeColors).foreground }} />
                        : null
                    ))}
                  </View>
                  <View>
                    {NATURES.map((n, i) => {
                      const tone = natureTint(n.id, themeColors);
                      return (
                        <View key={n.id} style={[styles.natureRow, i > 0 && styles.divider]}>
                          <View style={[styles.swatch, { backgroundColor: tone.foreground }]} />
                          <View style={styles.rowCopy}>
                            <Text style={styles.rowName}>{n.label}</Text>
                            <Text style={styles.small}>
                              {Math.round((natureSplit[n.id] / natureSplit.total) * 100)}% of spending
                              {stats.totalIncome > 0 ? ` · ${Math.round((natureSplit[n.id] / stats.totalIncome) * 100)}% of income` : ''}
                            </Text>
                          </View>
                          <Text style={[styles.rowAmount, { color: tone.foreground }]}>
                            {formatMoneyDisplay(natureSplit[n.id], baseCurrency)}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                  <Text style={styles.small}>
                    Set each category's nature in Menu → Categories, or pick it on any single expense.
                  </Text>
                </>
              )}
            </ExpandableReportSection>

            <ExpandableReportSection
              icon="target"
              tone={{ background: themeColors.accent.primarySoft, foreground: themeColors.accent.primary }}
              title="Budgets"
              hint={budgetReportHint(budgetReport, baseCurrency)}
              expanded={expanded.budgets}
              onToggle={() => toggleSection('budgets')}
            >
              <BudgetReportSection
                report={budgetReport}
                months={budgetMonths}
                categories={categories.expense ?? []}
                baseCurrency={baseCurrency}
                navigation={navigation}
              />
            </ExpandableReportSection>

            <ExpandableReportSection
              icon="banknote"
              tone={{ background: themeColors.state.successSurface, foreground: themeColors.accent.income }}
              title={`Income by ${groupLabel.toLowerCase()}`}
              hint={totalHint(incomeBreakdown, baseCurrency, 'No income in this period')}
              expanded={expanded.income}
              onToggle={() => toggleSection('income')}
            >
              <ShareBreakdown rows={incomeBreakdown} baseCurrency={baseCurrency} empty="No income in this period." />
            </ExpandableReportSection>

            <ExpandableReportSection
              icon="trending-up"
              tone={{ background: themeColors.accent.investmentSoft, foreground: themeColors.accent.investment }}
              title="Investments"
              hint={totalHint(investRows, baseCurrency, 'No investments in this period')}
              expanded={expanded.investments}
              onToggle={() => toggleSection('investments')}
            >
              <View style={styles.chipRow}>
                {[
                  { id: 'category', label: groupLabel },
                  { id: 'broker', label: 'Broker' },
                ].map((option) => {
                  const selected = investView === option.id;
                  return (
                    <TouchableOpacity
                      key={option.id}
                      onPress={() => setInvestView(option.id)}
                      activeOpacity={0.7}
                      style={[styles.chip, selected && styles.chipSelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <ShareBreakdown rows={investRows} baseCurrency={baseCurrency} empty="No investments in this period." />
            </ExpandableReportSection>

            <ExpandableReportSection
              icon="calendar"
              tone={{ background: themeColors.accent.goldSoft, foreground: themeColors.accent.gold }}
              title={`Tax year ${financialYear.label}`}
              hint={`Income ${formatMoneyDisplay(financialYear.income, baseCurrency)}${financialYear.payslipTds > 0 ? ` · TDS ${formatMoneyDisplay(financialYear.payslipTds, baseCurrency)}` : ''} · ${financialYear.isPartial ? 'so far' : 'full year'}`}
              expanded={expanded.fy}
              onToggle={() => toggleSection('fy')}
            >
              <FinancialYearNav
                startYear={taxFyStartYear}
                currentStartYear={currentFyStartYear}
                onPrev={() => setTaxFyStartYear((y) => y - 1)}
                onNext={() => setTaxFyStartYear((y) => Math.min(y + 1, currentFyStartYear))}
                onJumpCurrent={() => setTaxFyStartYear(currentFyStartYear)}
              />
              <View>
                <KeyValue first label="Income" value={formatMoneyDisplay(financialYear.income, baseCurrency)} color={themeColors.accent.income} />
                <KeyValue
                  label={financialYear.payslipMonths > 0
                    ? `TDS (${financialYear.payslipMonths} payslip${financialYear.payslipMonths === 1 ? '' : 's'})`
                    : 'TDS'}
                  value={financialYear.payslipTds > 0 ? formatMoneyDisplay(financialYear.payslipTds, baseCurrency) : 'None recorded'}
                  color={financialYear.payslipTds > 0 ? themeColors.state.warningSurfaceText : themeColors.text.muted}
                />
              </View>
              <Text style={styles.small}>
                TDS comes from imported payslips. For the year's spending and cash left, pick Custom → FY at the top.
              </Text>
            </ExpandableReportSection>

            <ExpandableReportSection
              icon="search"
              tone={{ background: themeColors.accent.primarySoft, foreground: themeColors.accent.primary }}
              title="Ask for a report"
              hint="Type or say any period and subject."
              expanded={expanded.ask}
              onToggle={() => toggleSection('ask')}
            >
              <CustomReportCard
                expenses={expenses}
                income={income}
                investments={investments}
                transfers={transfers}
                loans={loans}
                categories={categories}
                accounts={accounts}
              />
            </ExpandableReportSection>
          </View>
        </View>
      </ScrollView>
    </KeyboardSafeView>
  );
}

function totalHint(rows, baseCurrency, empty) {
  if (!rows?.length) return empty;
  const total = rows.reduce((sum, row) => sum + (row.value || 0), 0);
  return `${formatMoneyDisplay(total, baseCurrency)} · top ${rows[0].label}`;
}

function StatTile({ label, color, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.statTile}>
      <Text style={styles.small}>{label}</Text>
      <Text style={[styles.statValue, { color }]} numberOfLines={1} adjustsFontSizeToFit>{children}</Text>
    </View>
  );
}

function PeriodBars({ data }) {
  const styles = useThemedStyles(makeStyles);
  const max = data.reduce((m, d) => Math.max(m, d.income || 0, d.expense || 0), 0);
  if (max <= 0) {
    return <Text style={styles.small}>No income or spending in this period.</Text>;
  }
  const heightOf = (value) => ((value || 0) > 0 ? Math.max(2, (value / max) * BAR_AREA_HEIGHT) : 0);
  return (
    <View style={styles.bars} accessible accessibilityRole="image" accessibilityLabel="Income and spending across the selected period">
      {data.map((d) => (
        <View key={d.key} style={styles.barMonth}>
          <View style={styles.barPair}>
            <View style={[styles.bar, styles.barIncome, { height: heightOf(d.income) }]} />
            <View style={[styles.bar, styles.barExpense, { height: heightOf(d.expense) }]} />
          </View>
          <Text style={[styles.barLabel, d.current && styles.barLabelNow]} numberOfLines={1}>{d.label}</Text>
        </View>
      ))}
    </View>
  );
}

function ChangePill({ percent }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  if (percent == null) return null;
  const tone = percent > 0
    ? { background: themeColors.state.errorSurface, foreground: themeColors.accent.expense }
    : percent < 0
      ? { background: themeColors.state.successSurface, foreground: themeColors.accent.income }
      : { background: themeColors.bg.surfaceAlt, foreground: themeColors.text.secondary };
  const arrow = percent > 0 ? '▲ ' : percent < 0 ? '▼ ' : '';
  return (
    <View style={[styles.pill, { backgroundColor: tone.background }]}>
      <Text style={[styles.pillText, { color: tone.foreground }]}>{arrow}{Math.abs(percent)}%</Text>
    </View>
  );
}

function FinancialYearNav({
  startYear,
  currentStartYear,
  onPrev,
  onNext,
  onJumpCurrent,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const fy = financialYearRange(startYear);
  const atCurrent = startYear >= currentStartYear;

  return (
    <View style={styles.fyNavRow}>
      <TouchableOpacity
        onPress={onPrev}
        style={styles.fyNavBtn}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Previous financial year"
      >
        <AppIcon name="chevron-left" size={18} color={themeColors.accent.primary} strokeWidth={2.4} />
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onJumpCurrent}
        activeOpacity={0.7}
        style={styles.fyNavLabelBtn}
        accessibilityRole="button"
        accessibilityLabel={`${fy.label}. Tap to jump to current financial year`}
      >
        <Text style={styles.rowName}>{fy.label}</Text>
        <Text style={styles.small}>
          {fy.isPartial ? '1 Apr – today' : '1 Apr – 31 Mar'}
        </Text>
      </TouchableOpacity>
      <TouchableOpacity
        onPress={onNext}
        disabled={atCurrent}
        style={[styles.fyNavBtn, atCurrent && styles.fyNavBtnDisabled]}
        hitSlop={10}
        accessibilityRole="button"
        accessibilityLabel="Next financial year"
      >
        <AppIcon name="chevron-right" size={18} color={themeColors.accent.primary} strokeWidth={2.4} />
      </TouchableOpacity>
    </View>
  );
}

function ExpandableReportSection({
  icon,
  tone,
  title,
  hint,
  expanded,
  onToggle,
  children,
  first = false,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  return (
    <View style={!first && styles.divider}>
      <TouchableOpacity
        onPress={onToggle}
        activeOpacity={0.7}
        style={styles.expandHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded: !!expanded }}
        accessibilityLabel={`${title}, ${expanded ? 'expanded' : 'collapsed'}`}
      >
        <View style={[styles.tile, { backgroundColor: tone.background }]}>
          <AppIcon name={icon} size={20} color={tone.foreground} strokeWidth={2} />
        </View>
        <View style={styles.rowCopy}>
          <Text style={styles.name} numberOfLines={1}>{title}</Text>
          <Text style={styles.small} numberOfLines={1}>{hint}</Text>
        </View>
        <AppIcon
          name={expanded ? 'chevron-up' : 'chevron-down'}
          size={18}
          color={themeColors.text.muted}
          strokeWidth={2}
        />
      </TouchableOpacity>
      {expanded ? (
        <View style={styles.expandBody}>
          {children}
        </View>
      ) : null}
    </View>
  );
}

function GroupBySelector({ mode, onChange }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.chipRow, styles.groupRow]}>
      {REPORT_GROUP_MODES.map((m) => {
        const selected = m.id === mode;
        return (
          <TouchableOpacity
            key={m.id}
            onPress={() => onChange(m.id)}
            activeOpacity={0.7}
            style={[styles.chip, selected && styles.chipSelected]}
            accessibilityRole="button"
            accessibilityState={{ selected }}
          >
            <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
              {m.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function KeyValue({ label, value, color, first = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.keyValue, !first && styles.divider]}>
      <Text style={styles.keyLabel}>{label}</Text>
      <Text style={[styles.keyAmount, { color }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 40, gap: 16 },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  padCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 16,
    gap: 12,
  },
  spread: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  sectionHead: { marginBottom: 8 },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  sectionLabelFlex: { flex: 1 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  rowAmount: {
    minWidth: 78,
    textAlign: 'right',
    fontSize: 14,
    fontWeight: '700',
    color: c.text.primary,
    fontVariant: ['tabular-nums'],
  },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetRow: { flexDirection: 'row', gap: 6 },
  presetChip: { flexGrow: 1, alignItems: 'center', paddingHorizontal: 10 },
  groupRow: { marginBottom: 10 },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipSelected: { backgroundColor: c.text.primary, borderColor: c.text.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { color: c.bg.canvas },

  tileRow: { flexDirection: 'row', gap: 10 },
  customBar: { marginBottom: 0 },
  tileNote: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: -6 },
  groupNote: { marginTop: -4, marginBottom: 10 },
  statTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 16,
    padding: 12,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.4,
    marginTop: 2,
    fontVariant: ['tabular-nums'],
  },

  legend: { flexDirection: 'row', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { fontSize: 12, color: c.text.secondary },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  bars: { flexDirection: 'row', gap: 2 },
  barMonth: { flex: 1, alignItems: 'center', gap: 5 },
  // Bars narrow when a period has many of them (up to ~16), capped at 7px.
  barPair: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center', gap: 1, height: BAR_AREA_HEIGHT, width: '100%' },
  bar: { width: '40%', maxWidth: 7, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  barIncome: { backgroundColor: c.accent.income },
  barExpense: { backgroundColor: c.accent.expense },
  barLabel: { fontSize: 10, color: c.text.muted },
  barLabelNow: { color: c.text.primary, fontWeight: '700' },

  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  pill: { borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
  pillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  expandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  expandBody: { paddingHorizontal: 14, paddingBottom: 14, gap: 10 },

  keyValue: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 10,
  },
  keyLabel: { flexShrink: 1, fontSize: 14, color: c.text.secondary },
  keyAmount: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },

  fyNavRow: { flexDirection: 'row', alignItems: 'center' },
  fyNavBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fyNavBtnDisabled: { opacity: 0.35 },
  fyNavLabelBtn: { flex: 1, alignItems: 'center', paddingVertical: 4, paddingHorizontal: 8 },

  natureBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  natureRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
});
