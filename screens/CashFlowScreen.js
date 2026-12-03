// ----------------------------------------------------------------------------
// CashFlowScreen — "given my current cash + all my recurring rules, how
// does my balance look over the next N days?"
//
// Layout:
//   1. Horizon segmented control (30 / 60 / 90 / 180 days).
//   2. Lowest-balance card: figure, balance line, starting balance and net
//      change, and an "Adjust forecast" panel (starting-balance override,
//      rules only vs typical spending, one-off payments).
//   3. Overdraft warning banner (only when balance dips negative).
//   4. What is coming: every dated hit, chronological, with the projected
//      balance after each.
//   5. Totals (income, expense, investment, net) and the must pay / need /
//      want split.
//
// No writes to storage. Everything is a projection off the current
// recurring rules + starting balance. This is a "what-if" tool.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';

import AmountCalculatorButton from '../components/AmountCalculatorButton';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import ForecastLineChart from '../components/ForecastLineChart';
import HelpSheet from '../components/HelpSheet';
import SegmentedControl from '../components/SegmentedControl';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { useLoans } from '../contexts/LoansContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { estimateTypicalLifestyle, projectCashFlow } from '../lib/cashFlow';
import {
  cashEventMeta,
  cashEventTitle,
  findLowestEventIndex,
  lowestBalanceCaption,
} from '../lib/cashFlowView';
import { computeAccountBalances } from '../lib/accountBalances';
import { NATURES, natureTint } from '../lib/nature';
import { priceForProjection } from '../lib/plannedPayments';
import { formatMoneyDisplay, lookupRateOrOne } from '../lib/currency';

const HORIZONS = [
  { key: '30',  label: '30 days'  },
  { key: '60',  label: '60 days'  },
  { key: '90',  label: '90 days'  },
  { key: '180', label: '180 days' },
];

const FORECAST_MODES = [
  { key: 'rules',   label: 'Rules only' },
  { key: 'typical', label: 'Rules + typical' },
];

// Screen padding, card padding and card border on both sides.
const CHART_INSET = 66;

// Below this many leftover (non-recurring, non-loan) transactions, the
// "typical" daily drip is an average over too little data to trust —
// flag it rather than presenting it with the same confidence as a rule.
const LOW_SAMPLE_THRESHOLD = 5;

function shortDay(date) {
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export default function CashFlowScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { width: windowWidth } = useWindowDimensions();
  const { rules } = useRecurring();
  const { items: plannedItems } = usePlannedPayments();
  const { loans } = useLoans();
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { categories, accounts, baseCurrency, fxRates } = useSettings();

  const autoStart = useMemo(() => {
    const balances = computeAccountBalances({
      accounts,
      income,
      expenses,
      investments,
      transfers,
      fxRates,
      baseCurrency,
      asOf: new Date().toISOString(),
    });
    return accounts.reduce((sum, account) => {
      const amount = Number(balances.get(account.id)) || 0;
      return sum + amount * lookupRateOrOne(fxRates, account.currency ?? baseCurrency, baseCurrency);
    }, 0);
  }, [accounts, income, expenses, investments, transfers, fxRates, baseCurrency]);
  const projectedRules = useMemo(() => rules.map((rule) => {
    const account = accounts.find((item) => item.id === rule.accountId);
    const currency = rule.currency ?? account?.currency ?? baseCurrency;
    const storedBase = Number(rule.amountInBase);
    const amount = Number.isFinite(storedBase) && storedBase > 0
      ? storedBase
      : (Number(rule.amount) || 0) * lookupRateOrOne(fxRates, currency, baseCurrency);
    return { ...rule, amount };
  }), [rules, accounts, fxRates, baseCurrency]);
  const plannedPriced = useMemo(
    () => priceForProjection(plannedItems, { accounts, fxRates, baseCurrency }),
    [plannedItems, accounts, fxRates, baseCurrency],
  );
  const [startBalanceText, setStartBalanceText] = useState('');
  const [horizonDays, setHorizonDays] = useState(30);
  const [includeTypical, setIncludeTypical] = useState(true);
  const [adjusting, setAdjusting] = useState(false);

  // Effective starting balance: user's override if valid, else the
  // auto-computed liquid-assets total.
  const effectiveStart = useMemo(() => {
    const parsed = Number(startBalanceText);
    if (Number.isFinite(parsed) && startBalanceText.trim() !== '') return parsed;
    return autoStart;
  }, [startBalanceText, autoStart]);

  // Build a Map<catId, {label, emoji}> across all category types so the
  // event list can show human labels next to the ruleType.
  const categoriesById = useMemo(() => {
    const map = new Map();
    for (const type of ['expense', 'income', 'investment']) {
      for (const c of categories[type] ?? []) {
        map.set(c.id, { label: c.label, emoji: c.emoji });
      }
    }
    return map;
  }, [categories]);

  const typical = useMemo(
    () => estimateTypicalLifestyle({
      expenses,
      investments,
      income,
      recurringRules: projectedRules,
      loans,
      horizonDays,
      fxRates,
      baseCurrency,
      expenseCategories: categories.expense ?? [],
    }),
    [expenses, investments, income, projectedRules, loans, horizonDays, fxRates, baseCurrency, categories],
  );

  const result = useMemo(
    () => projectCashFlow({
      startBalance:   effectiveStart,
      recurringRules: projectedRules,
      today:          new Date(),
      horizonDays,
      categoriesById,
      includeTypicalSpend: includeTypical && typical.hasSignal,
      typicalExpenseDaily: typical.expenseDaily,
      typicalInvestmentDaily: typical.investmentDaily,
      typicalIncomeDaily: typical.incomeDaily,
      loans,
      plannedPayments: plannedPriced,
      expenseCategories: categories.expense ?? [],
      typicalExpenseNatureShare: typical.expenseNatureShare,
    }),
    [effectiveStart, projectedRules, horizonDays, categoriesById, includeTypical, typical, loans, plannedPriced, categories],
  );

  const { events, series, summary } = result;

  const money = (value, opts) => formatMoneyDisplay(value, baseCurrency, opts);
  const hasRules = rules.some((r) => r.active !== false) || plannedPriced.length > 0;
  const hasIncomeRule = rules.some((r) => r.active !== false && r.type === 'income');
  const isOverridden = startBalanceText.trim() !== '';
  const showTypicalIncome = includeTypical && typical.incomeDaily >= 1;
  const showTypicalSpend = includeTypical && typical.dailyTotal >= 1;
  const lowestIndex = findLowestEventIndex(events, summary);
  const midDate = new Date((summary.horizonStart.getTime() + summary.horizonEnd.getTime()) / 2);

  return (
    <KeyboardSafeView>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        <SegmentedControl
          options={HORIZONS}
          value={String(horizonDays)}
          onChange={(key) => setHorizonDays(Number(key))}
        />

        {/* -- Lowest balance ------------------------------------------------- */}
        <View style={styles.padCard}>
          <View style={styles.spread}>
            <View style={styles.labelRow}>
              <Text style={styles.sectionLabel}>Lowest balance</Text>
              <HelpSheet
                title="Cash flow forecast"
                summary="Recurring rules and formal loan EMIs are the calendar. Typical flow is leftover income, expense, and investment from the last 6 months after those hits are removed."
                items={[
                  'It is a planning view and does not create transactions.',
                  'Active loans you owe add EMI dates unless a matching expense rule already covers them.',
                  'Typical income is last-6-month pay (bonus months ignored), minus salary already on the calendar.',
                  'Override the starting balance to test a different scenario.',
                ]}
              />
            </View>
            <View style={[
              styles.pill,
              { backgroundColor: summary.isOverdrawn ? themeColors.state.errorSurface : themeColors.state.successSurface },
            ]}>
              <Text style={[
                styles.pillText,
                { color: summary.isOverdrawn ? themeColors.accent.expense : themeColors.accent.income },
              ]}>
                {summary.isOverdrawn ? 'Goes negative' : 'Stays positive'}
              </Text>
            </View>
          </View>

          <View>
            <Text
              style={[styles.bigAmount, summary.isOverdrawn && { color: themeColors.accent.expense }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {money(summary.minBalance)}
            </Text>
            <Text style={[styles.small, styles.bigCaption]}>
              {lowestBalanceCaption(summary, events, lowestIndex, shortDay)}
            </Text>
          </View>

          <ForecastLineChart
            series={series}
            width={windowWidth - CHART_INSET}
            accessibilityLabel={`Balance over the next ${horizonDays} days, lowest ${money(summary.minBalance)} on ${shortDay(summary.minBalanceDate)}`}
          />
          <View style={styles.spread}>
            <Text style={styles.small}>{shortDay(summary.horizonStart)}</Text>
            <Text style={styles.small}>{shortDay(midDate)}</Text>
            <Text style={styles.small}>{shortDay(summary.horizonEnd)}</Text>
          </View>

          <View style={styles.tileRow}>
            <View style={styles.statTile}>
              <Text style={styles.small}>Starting balance</Text>
              <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{money(effectiveStart)}</Text>
            </View>
            <View style={styles.statTile}>
              <Text style={styles.small}>Change in {horizonDays} days</Text>
              <Text
                style={[styles.statValue, { color: summary.net < 0 ? themeColors.accent.expense : themeColors.accent.income }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(summary.net, { withSign: true })}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            onPress={() => setAdjusting((open) => !open)}
            hitSlop={8}
            style={styles.adjustToggle}
            accessibilityRole="button"
            accessibilityState={{ expanded: adjusting }}
            accessibilityLabel="Adjust forecast"
          >
            <Text style={styles.link}>{isOverridden ? 'Adjust forecast (balance changed)' : 'Adjust forecast'}</Text>
            <AppIcon
              name={adjusting ? 'chevron-up' : 'chevron-down'}
              size={16}
              color={themeColors.accent.primary}
              strokeWidth={2.4}
            />
          </TouchableOpacity>

          {adjusting && (
            <View style={styles.adjustPanel}>
              <View style={styles.field}>
                <View style={styles.spread}>
                  <Text style={styles.fieldLabel}>Starting balance</Text>
                  {isOverridden && (
                    <TouchableOpacity onPress={() => setStartBalanceText('')} hitSlop={8} accessibilityRole="button">
                      <Text style={styles.link}>From my accounts</Text>
                    </TouchableOpacity>
                  )}
                </View>
                <AmountCalculatorButton value={startBalanceText} onChangeText={setStartBalanceText}>
                  <View style={styles.inputBox}>
                    <Text style={styles.rupee}>₹</Text>
                    <TextInput
                      style={styles.input}
                      keyboardType="decimal-pad"
                      placeholder={Math.round(autoStart).toLocaleString('en-IN')}
                      placeholderTextColor={themeColors.text.muted}
                      value={startBalanceText}
                      onChangeText={setStartBalanceText}
                    />
                  </View>
                </AmountCalculatorButton>
                <Text style={styles.small}>
                  {isOverridden
                    ? `Overriding your accounts total of ${money(autoStart)}`
                    : `Filled in from your accounts (${money(autoStart)})`}
                </Text>
              </View>

              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Forecast includes</Text>
                <SegmentedControl
                  compact
                  options={FORECAST_MODES}
                  value={includeTypical ? 'typical' : 'rules'}
                  onChange={(key) => setIncludeTypical(key === 'typical')}
                />
                <Text style={styles.small}>
                  {typical.hasSignal
                    ? `Last 6 months (after calendar hits): income ${money(typical.incomeMonthly)} a month, expenses ${money(typical.expenseMonthly)}, investments ${money(typical.investmentMonthly)}.`
                    : 'Not enough leftover activity in the last 6 months to estimate typical spending. Recurring rules and loan EMIs still apply.'}
                  {/* A handful of leftover transactions can swing this average a
                      lot — say so rather than showing false confidence. */}
                  {typical.hasSignal && typical.sampleCount > 0 && typical.sampleCount < LOW_SAMPLE_THRESHOLD
                    ? ` Based on just ${typical.sampleCount} leftover transaction${typical.sampleCount === 1 ? '' : 's'}, so treat it as a rough guide.`
                    : ''}
                </Text>
              </View>

              <TouchableOpacity
                style={styles.plannedRow}
                onPress={() => navigation.navigate('PlannedPayments')}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel="Open planned payments"
              >
                <View style={[styles.tile, { backgroundColor: themeColors.accent.primarySoft }]}>
                  <AppIcon name="calendar" size={20} color={themeColors.accent.primary} strokeWidth={2} />
                </View>
                <View style={styles.rowCopy}>
                  <Text style={styles.name}>One-off payments</Text>
                  <Text style={styles.small}>
                    {plannedPriced.length > 0
                      ? `${plannedPriced.length} pending item${plannedPriced.length === 1 ? '' : 's'} in this forecast`
                      : 'Add one-off money you expect in or must pay out'}
                  </Text>
                </View>
                <AppIcon name="chevron-right" size={18} color={themeColors.text.muted} strokeWidth={2} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {/* -- Overdraft warning ---------------------------------------------- */}
        {summary.isOverdrawn && (
          <View style={styles.warnBanner}>
            <AppIcon name="alert-triangle" size={16} color={themeColors.state.warningSurfaceText} strokeWidth={2.2} />
            <Text style={styles.warnBody}>
              Your balance dips to {money(summary.minBalance)} on {shortDay(summary.minBalanceDate)}.
              Consider deferring a SIP or topping up your accounts.
            </Text>
          </View>
        )}

        {/* -- Empty state or event list -------------------------------------- */}
        {!hasRules && events.length === 0 && !(includeTypical && typical.hasSignal) ? (
          <View style={styles.padCard}>
            <Text style={styles.name}>Nothing to forecast yet</Text>
            <Text style={styles.small}>
              Add a recurring rule for salary, rent or SIPs, log a loan with an EMI,
              or plan a one-off payment. The forecast then projects your cash for
              the next few months.
            </Text>
            <AppButton
              label="Add recurring rule"
              // v4 restructure: CashFlow and RecurringTransactions are now
              // siblings inside MoreStack, so this is a plain in-stack push.
              onPress={() => navigation.navigate('RecurringTransactions')}
            />
          </View>
        ) : (
          <View>
            <Text style={[styles.sectionLabel, styles.sectionHead]}>What is coming</Text>
            <View style={styles.card}>
              {showTypicalIncome && (
                <EventRow
                  first
                  date="Daily"
                  title="Typical income"
                  meta="Leftover pay from the last 6 months, from tomorrow"
                  amount={money(typical.incomeDaily, { withSign: true })}
                  amountColor={themeColors.accent.income}
                  balance="per day"
                />
              )}
              {showTypicalSpend && (
                <EventRow
                  first={!showTypicalIncome}
                  date="Daily"
                  title="Typical spending"
                  meta="Leftover expenses and investments from the last 6 months, from tomorrow"
                  amount={money(-typical.dailyTotal)}
                  amountColor={themeColors.accent.expense}
                  balance="per day"
                />
              )}
              {events.length === 0 && !showTypicalIncome && !showTypicalSpend && (
                <View style={styles.emptyEvents}>
                  <Text style={styles.small}>No dated rules or EMIs fall inside this horizon.</Text>
                </View>
              )}
              {events.map((event, i) => (
                <EventRow
                  key={`${event.ruleId}-${i}`}
                  first={i === 0 && !showTypicalIncome && !showTypicalSpend}
                  date={shortDay(event.date)}
                  title={cashEventTitle(event)}
                  meta={cashEventMeta(event, i === lowestIndex)}
                  amount={money(event.delta, { withSign: true })}
                  amountColor={event.delta < 0 ? themeColors.accent.expense : themeColors.accent.income}
                  balance={money(event.balanceAfter)}
                  balanceColor={event.balanceAfter < 0 ? themeColors.accent.expense : undefined}
                />
              ))}
            </View>
          </View>
        )}

        {/* -- Totals --------------------------------------------------------- */}
        <View>
          <Text style={[styles.sectionLabel, styles.sectionHead]}>Over these {horizonDays} days</Text>
          <View style={styles.card}>
            <TotalRow first label="Income" value={money(summary.income)} color={themeColors.accent.income} />
            <TotalRow label="Expense" value={money(summary.expense)} color={themeColors.accent.expense} />
            <TotalRow label="Investment" value={money(summary.investment)} color={themeColors.accent.investment} />
            <TotalRow
              label="Net change"
              value={money(summary.net, { withSign: true })}
              color={summary.net >= 0 ? themeColors.accent.income : themeColors.accent.expense}
            />
          </View>
          {summary.income === 0 && !(includeTypical && typical.incomeDaily >= 1) && (
            <Text style={[styles.small, styles.belowCard]}>
              {hasIncomeRule
                ? 'No income rule hits this horizon. Check the next-run date on Recurring.'
                : 'Income stays at zero until you add a recurring income rule, or turn on typical if leftover last-6-month pay is enough to count.'}
            </Text>
          )}
        </View>

        <NatureBreakdown
          nature={summary.nature}
          startBalance={effectiveStart}
          horizonDays={horizonDays}
          baseCurrency={baseCurrency}
          includesEstimate={summary.includeTypicalSpend}
        />

        <Text style={styles.footer}>
          {includeTypical && typical.hasSignal
            ? 'Dated list is recurring rules, loan EMIs and planned payments. Typical income and spend are leftover last-6-month cash after those rules. Large one-offs are ignored.'
            : 'Projection uses recurring rules and formal loan EMIs. Turn on typical to add leftover income, expenses, and investments from the last 6 months.'}
        </Text>
      </ScrollView>
    </KeyboardSafeView>
  );
}

// ---------------------------------------------------------------------------
// TotalRow — one label / amount line in the totals card.
// ---------------------------------------------------------------------------
function TotalRow({ label, value, color, first = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.totalRow, !first && styles.divider]}>
      <Text style={styles.totalLabel}>{label}</Text>
      <Text style={[styles.totalValue, { color }]}>{value}</Text>
    </View>
  );
}

// ---------------------------------------------------------------------------
// NatureBreakdown — how much of the coming spend is must-pay, need or want.
// ---------------------------------------------------------------------------
function NatureBreakdown({ nature, startBalance, horizonDays, baseCurrency, includesEstimate }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const total = nature.must + nature.need + nature.want;
  if (total <= 0) return null;
  const covered = nature.mustFixed > 0 ? Math.min(100, Math.round((Math.max(0, startBalance) / nature.mustFixed) * 100)) : null;

  return (
    <View>
      <Text style={[styles.sectionLabel, styles.sectionHead]}>Where the spending goes</Text>
      <View style={styles.padCard}>
        <Text style={styles.small}>
          {includesEstimate ? 'Dated items plus typical spending' : 'Dated items only'}, next {horizonDays} days.
        </Text>
        <View style={styles.natureBar}>
          {NATURES.map((n) => (
            nature[n.id] > 0
              ? <View key={n.id} style={{ flex: nature[n.id], backgroundColor: natureTint(n.id, themeColors).foreground }} />
              : null
          ))}
        </View>
        {NATURES.map((n) => {
          const tone = natureTint(n.id, themeColors);
          return (
            <View key={n.id} style={styles.natureRow}>
              <View style={[styles.natureDot, { backgroundColor: tone.foreground }]} />
              <View style={styles.rowCopy}>
                <Text style={styles.name}>{n.label}</Text>
                <Text style={styles.small}>{n.hint}</Text>
              </View>
              <View style={styles.eventRight}>
                <Text style={[styles.eventAmount, { color: tone.foreground }]}>
                  {formatMoneyDisplay(nature[n.id], baseCurrency)}
                </Text>
                <Text style={styles.eventBalance}>{Math.round((nature[n.id] / total) * 100)}%</Text>
              </View>
            </View>
          );
        })}
        {nature.mustFixed > 0 && (
          <Text style={styles.small}>
            Must-pay items already dated in this period total {formatMoneyDisplay(nature.mustFixed, baseCurrency)}.
            Cash on hand today covers {covered}% of that, before any income arrives.
          </Text>
        )}
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// EventRow — one line in the "What is coming" list.
// ---------------------------------------------------------------------------
function EventRow({ date, title, meta, amount, amountColor, balance, balanceColor, first = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.eventRow, !first && styles.divider]}>
      <Text style={styles.eventDate}>{date}</Text>
      <View style={styles.rowCopy}>
        <Text style={styles.eventName} numberOfLines={1}>{title}</Text>
        {meta ? <Text style={styles.small}>{meta}</Text> : null}
      </View>
      <View style={styles.eventRight}>
        <Text style={[styles.eventAmount, { color: amountColor }]}>{amount}</Text>
        <Text style={[styles.eventBalance, balanceColor && { color: balanceColor }]}>{balance}</Text>
      </View>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------
const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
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
  labelRow: { flexDirection: 'row', alignItems: 'center' },
  sectionHead: { marginBottom: 8 },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  name:  { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link:  { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  belowCard: { marginTop: 8 },
  rowCopy: { flex: 1, minWidth: 0 },

  pill: { borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  bigAmount: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    lineHeight: 38,
    color: c.text.primary,
    fontVariant: ['tabular-nums'],
  },
  bigCaption: { marginTop: 6 },

  tileRow: { flexDirection: 'row', gap: 10 },
  statTile: {
    flex: 1,
    minWidth: 0,
    backgroundColor: c.bg.canvas,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 2,
    color: c.text.primary,
    fontVariant: ['tabular-nums'],
  },

  adjustToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start' },
  adjustPanel: { gap: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: c.border.subtle },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 50,
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    paddingHorizontal: 14,
    gap: 8,
  },
  rupee: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  input: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary, paddingVertical: 0 },
  plannedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },

  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    padding: 12,
    borderRadius: 14,
    backgroundColor: c.state.warningSurface,
  },
  warnBody: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },

  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  eventDate: { width: 46, fontSize: 12.5, fontWeight: '700', color: c.text.muted },
  eventName: { fontSize: 14.5, fontWeight: '600', color: c.text.primary },
  eventRight: { alignItems: 'flex-end' },
  eventAmount: { fontSize: 14.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  eventBalance: { fontSize: 12, color: c.text.muted, fontVariant: ['tabular-nums'] },
  emptyEvents: { paddingVertical: 12, paddingHorizontal: 14 },

  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  totalLabel: { fontSize: 14, color: c.text.secondary },
  totalValue: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },

  natureBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  natureRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  natureDot: { width: 10, height: 10, borderRadius: 3 },

  footer: { fontSize: 11.5, color: c.text.muted, textAlign: 'center', lineHeight: 16 },
});
