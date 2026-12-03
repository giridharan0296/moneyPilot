import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import {
  ActivityIndicator,
  Animated,
  DeviceEventEmitter,
  PanResponder,
  Pressable,
  ScrollView,
  SectionList,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { EmptyState } from './UiPrimitives';
import MoneyFilterSheet from './MoneyFilterSheet';
import MoneySummaryCard from './MoneySummaryCard';
import { compareWithPreviousMonth, dailyHighlights, monthlySeries } from '../lib/transactionInsights';
import TransactionDayHeader from './TransactionDayHeader';
import EditTransactionModal from './EditTransactionModal';
import AddTransactionModal from './AddTransactionModal';
import VoicePlayer from './VoicePlayer';
import AppIcon from './AppIcon';
import CategoryIcon from './CategoryIcon';
import PressableScale from './PressableScale';
import { useDateFilter } from '../contexts/DateFilterContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useToast } from '../contexts/ToastContext';
import { useRecurring } from '../contexts/RecurringContext';
import { deleteVoiceNote } from '../lib/voiceNotes';
import { radii, spacing } from '../lib/theme';
import { withAlpha } from '../lib/colorAlpha';
import { isNature } from '../lib/nature';
import {
  baseAmountOf,
  formatMoney as formatMoneyCurrency,
  formatMoneyDisplay,
  isForeign,
} from '../lib/currency';
import { formatSubCategoryLabel } from '../lib/categoryDisplay';
import { findItemInDaySections, groupItemsByDay } from '../lib/transactionDayGroups';
import { sortByCreatedAtDesc } from '../lib/transactionSort';
import { buildRecurringRuleInput } from '../lib/recurring';
import { clearPendingOpenAdd, takePendingOpenAdd } from '../lib/pendingOpenAdd';
import { formatChitGrams, GOLD_CHIT_SUB_ID, isClosedGoldChitTx } from '../lib/goldChit';
import {
  aggregateOpeningLots,
  buildOpeningPositionPayload,
  openingLotsFromSaved,
  removeSavedOpeningLots,
  syncOpeningLots,
} from '../lib/openingPositions';
import {
  hasOtherInvestmentLogs,
  investmentBrokerKey,
  investmentSymbolKey,
} from '../lib/portfolioHoldings';

// ----------------------------------------------------------------------------
// TransactionsList — the reusable "list of transactions of one type" screen.
// Wraps: DateFilterBar, total card, chart, add form, and the actual list.
// Row tap opens the edit modal; swipe left reveals Delete (tap deletes, with Undo).
//
// Transaction data comes from TransactionsContext (single source of truth
// across Dashboard / Expenses / Income / Investments / Import). This screen
// no longer touches AsyncStorage directly — mutations go through the
// context's CRUD helpers, which handle voice-note cleanup and persistence.
//
// Props:
//   focusId — when set (e.g. via navigation params from the Search screen),
//     the row with this id is scrolled into view and briefly highlighted
//     after mount. Undefined means no focus.
// ----------------------------------------------------------------------------

// Synthetic "unknown" category displayed for transactions whose categoryId
// no longer exists in Settings (deleted / renamed / migrated away). Prior
// behaviour fell back to the LAST category in the settings list, which
// mislabelled rows (a coffee purchase showed up as "🎁 Gift" purely because
// Gift happened to be at the tail). This synthetic value is never mistaken
// for a real category — it has a reserved id prefix and neutral styling.
// Synthetic "unknown" category — color resolved at render from theme.
const UNKNOWN_CATEGORY_BASE = {
  id: '__unknown__',
  label: 'Unknown',
  emoji: '📌',
};

const SWIPE_ACTION_WIDTH = 80;
const SWIPE_THRESHOLD = 8;
const SWIPE_ANGLE_BIAS = 1.5;

const BAR_MAX_HEIGHT = 58;
const MAX_CATEGORY_CHIPS = 6;

export default function TransactionsList({
  accountFilterId = null,
  type,
  amountPrefix = '-',
  amountColor,
  accentColor,
  copy = {},
  focusId = null,
  listHeaderPrefix = null,
  // Investments: a link shown beside the filter on the "Invested so far" header.
  sectionAction = null,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const unknownCategory = useMemo(
    () => ({ ...UNKNOWN_CATEGORY_BASE, color: themeColors.text.muted }),
    [themeColors.text.muted],
  );
  const resolvedAmountColor = amountColor ?? (
    type === 'income'
      ? themeColors.accent.income
      : type === 'expense'
        ? themeColors.accent.expense
        : themeColors.accent.investment
  );
  const resolvedAccentColor = accentColor ?? resolvedAmountColor;
  const { addOpeningPosition, removeOpeningPosition, removeOpeningPositionsForInstrument } = usePortfolio();
  const { unhidePortfolioSymbol } = useNetWorth();
  const t = {
    totalLabel: 'TOTAL',
    chartTitle: 'By Category',
    addFormTitle: 'Add entry',
    submitLabel: 'Add entry',
    notePlaceholder: 'e.g. lunch with team',
    emptyIcon: 'edit-3',
    emptyTitle: 'Nothing here yet.',
    emptySub: 'Tap + to add your first entry.',
    ...copy,
  };

  const {
    categories: allCategories,
    accounts,
    accountGroups,
    baseCurrency,
    fxRates,
    setBrokerDefaultForSubCategory,
    brokers,
  } = useSettings();
  const categories = allCategories[type] ?? [];

  // Broker chip list for the investment-only filter row. Mirrors the
  // same exclusion (`generic`) used by TransactionForm so the filter is
  // a strict subset of what users can actually SET on a transaction.
  // Sourced from useSettings().brokers so user renames / additions in
  // the Brokers management screen show up here without a rebuild.
  const filterBrokers = useMemo(
    () => (Array.isArray(brokers) ? brokers.filter((b) => b.id !== 'generic') : []),
    [brokers],
  );

  // Broker filter (investment lists only). null = "all brokers".
  // Deliberately kept local — the filter is a per-screen viewing
  // choice, not persisted across app launches; that mirrors how
  // DateFilter behaves for month/week jumps.
  const [brokerFilter, setBrokerFilter] = useState(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState(null);
  const usesDailyBars = type === 'expense' || type === 'income';

  // Reset the broker filter whenever the list TYPE changes. In
  // practice this component is mounted per type (Expenses, Income,
  // Investments) so this is defensive — but if Search ever navigates
  // between types while re-using the mount, we don't want a stale
  // "Zerodha only" filter carrying over onto Expenses.
  useEffect(() => {
    if (type !== 'investment' && brokerFilter !== null) {
      setBrokerFilter(null);
    }
  }, [type, brokerFilter]);

  const {
    ready,
    listFor,
    addTransaction,
    updateTransaction,
    deleteTransaction,
  } = useTransactions();
  const { showToast, showUndoableToast } = useToast();
  const { addRule } = useRecurring();

  const items = listFor(type);

  // ---- Add / Edit modal state ----
  // `showAdd`  → new-transaction modal opened by the header/FAB "+" button
  // `editing`  → existing transaction being edited (or null when closed)
  const [showAdd, setShowAdd] = useState(false);
  const [editing, setEditing] = useState(null);
  const [addPrefill, setAddPrefill] = useState(null);

  // Tell the parent tab (Transactions / Invest) to hide its FAB while a
  // modal is open — otherwise the FAB can sit above the form on web and
  // steal taps.
  useEffect(() => {
    DeviceEventEmitter.emit(
      'transactions:modalOpen',
      showAdd || editing !== null,
    );
    return () => {
      DeviceEventEmitter.emit('transactions:modalOpen', false);
    };
  }, [showAdd, editing]);

  // ---- Focus-and-highlight (Search → row jump) ----
  //
  // When Search navigates here with `focusId`, we scroll the matching row
  // into view and paint it briefly so the user's eye can find it. If the
  // row isn't in the current date-filtered view, we widen to "All time"
  // via the toast affordance below (kept as a lightweight nudge — silent
  // widening would confuse users who chose a filter deliberately).
  const listRef = useRef(null);
  const focusedRef = useRef(false); // guard: only auto-scroll once per focusId
  const focusMissToastedRef = useRef(false); // one "hidden by filter" toast per focusId
  useEffect(() => {
    focusedRef.current = false;
    focusMissToastedRef.current = false;
  }, [focusId]);

  // ---- FAB "+" shortcut (from the parent Transactions screen) ----
  //
  // The Transactions parent screen (screens/TransactionsScreen.js) renders
  // a floating "+" button whose tint follows the currently active top-tab
  // (green for income, red for expense). Tapping it emits
  // `transactions:openAdd` with `{ type }`. Every mounted TransactionsList
  // instance listens and, if the type matches its own, opens its own
  // AddTransactionModal.
  //
  // We use DeviceEventEmitter instead of a Context because the parent-child
  // relationship is opaque through React Navigation (Income and Expense
  // screens are rendered as siblings, only one is focused at a time). The
  // event bus is one line to subscribe, one line to emit, no plumbing.
  useEffect(() => {
    const open = (payload) => {
      setAddPrefill(payload?.prefill ?? null);
      setShowAdd(true);
    };
    // A request made before this list mounted (lib/pendingOpenAdd.js).
    const waiting = takePendingOpenAdd(type);
    if (waiting) open(waiting);
    const sub = DeviceEventEmitter.addListener(
      'transactions:openAdd',
      (payload) => {
        if (payload?.type !== type) return;
        if (waiting && payload === waiting) return;
        clearPendingOpenAdd(type);
        open(payload);
      },
    );
    return () => sub.remove();
  }, [type]);

  // ---- Global date filter ----
  const {
    filterByRange,
    label: rangeLabel,
    kind: dateKind,
    range: dateRange,
    isInCurrentRange,
    showMonthOf,
    setKind: setDateKind,
  } = useDateFilter();
  // Filter chain: date-window first, then broker (investment only).
  // Applied in this order so the "no results in this range" copy
  // still fires when it's the date filter that emptied the list,
  // and the broker chip counts (below) reflect the currently-
  // visible date window.
  //
  // Special sentinel: brokerFilter === '__none__' filters to rows
  // without a broker set (legacy or intentional). Anything else
  // matches by exact brokerId.
  //
  // Always sort by createdAt DESC so "Recent" is newest-timestamp-first
  // even when a row's time was edited, or demo/import data wasn't
  // prepended in chronological order.
  const scopedItems = useMemo(
    () => (accountFilterId ? items.filter((item) => item.accountId === accountFilterId) : items),
    [items, accountFilterId],
  );
  const dateFilteredItems = filterByRange(scopedItems);
  const filteredItems = useMemo(() => {
    let list = (type === 'investment' && brokerFilter)
      ? dateFilteredItems.filter((tx) =>
          brokerFilter === '__none__'
            ? !tx.brokerId
            : tx.brokerId === brokerFilter,
        )
      : dateFilteredItems;
    if (type === 'investment') {
      list = list.filter((tx) => !isClosedGoldChitTx(tx));
    }
    if (categoryFilter) {
      list = list.filter((tx) => tx.categoryId === categoryFilter);
    }
    return sortByCreatedAtDesc(list);
  }, [dateFilteredItems, type, brokerFilter, categoryFilter]);

  // Biggest categories in the current period, for the filter chips.
  const categoryChips = useMemo(() => {
    const totals = new Map();
    for (const item of dateFilteredItems) {
      if (!item.categoryId) continue;
      totals.set(item.categoryId, (totals.get(item.categoryId) ?? 0) + (baseAmountOf(item, fxRates, baseCurrency, 'amount') || 0));
    }
    return [...totals.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, MAX_CATEGORY_CHIPS)
      .map(([id]) => ({ id, label: categories.find((c) => c.id === id)?.label ?? 'Unknown' }));
  }, [dateFilteredItems, categories, fxRates, baseCurrency]);

  // KNOWN_BUGS #3: a `historicalOnly` row (units owned before tracking
  // started — see TransactionForm's "Historical only" entry type) never
  // moved real money, so it must not count toward any money-flow sum, the
  // same convention lib/reports.js's flowInvestments() already applies for
  // Dashboard/Reports. It still APPEARS in the list (still a real record
  // worth seeing) — only sums skip it.
  const flowAmount = (item) => (
    item.historicalOnly ? 0 : baseAmountOf(item, fxRates, baseCurrency, 'amount')
  );

  const highlights = useMemo(
    () => dailyHighlights(filteredItems, flowAmount, { range: dateRange }),
    [filteredItems, dateRange, fxRates, baseCurrency],
  );
  // Investments: brokers that appear in the period, for the filter sheet.
  const investBrokerOptions = useMemo(() => {
    if (type !== 'investment') return [];
    const seen = new Set();
    let hasUnassigned = false;
    for (const it of dateFilteredItems) {
      if (it.brokerId) seen.add(it.brokerId);
      else hasUnassigned = true;
    }
    const present = filterBrokers.filter((b) => seen.has(b.id)).map((b) => ({ id: b.id, label: b.label }));
    if (present.length === 0 && !hasUnassigned) return [];
    return hasUnassigned ? [...present, { id: '__none__', label: 'No broker' }] : present;
  }, [type, dateFilteredItems, filterBrokers]);
  const investBrokerLabel = brokerFilter
    ? (brokerFilter === '__none__' ? 'No broker' : filterBrokers.find((b) => b.id === brokerFilter)?.label ?? null)
    : null;
  const nowTime = Date.now();
  const onCurrentMonth = dateKind === 'month' && dateRange != null
    && nowTime >= dateRange.start.getTime() && nowTime < dateRange.end.getTime();
  const investFiltersActive = type === 'investment' && (!onCurrentMonth || !!brokerFilter);

  // The bar tapped for its date and amount. Cleared when the period changes.
  // Keyed on the period's dates, not on `highlights`: that object is rebuilt
  // on every render (the date-filtered list is a fresh array each time), so
  // depending on it wiped the selection right after each tap — the bar only
  // lit up while pressed and its amount never showed.
  const [selectedBar, setSelectedBar] = useState(null);
  const periodKey = `${dateRange?.start?.getTime?.() ?? ''}:${dateRange?.end?.getTime?.() ?? ''}`;
  // Same for the income month bars (keyed on the month's start time).
  const [selectedIncomeMonth, setSelectedIncomeMonth] = useState(null);
  useEffect(() => { setSelectedBar(null); setSelectedIncomeMonth(null); }, [periodKey]);

  const comparison = useMemo(() => {
    if (!usesDailyBars || dateKind !== 'month') return null;
    const result = compareWithPreviousMonth(scopedItems, flowAmount, dateRange);
    return result ? { ...result, goodWhenUp: type === 'income' } : null;
  }, [usesDailyBars, dateKind, dateRange, scopedItems, fxRates, baseCurrency, type]);

  // The category that carried the biggest spending day (or month).
  const biggestCategory = useMemo(() => {
    if (type !== 'expense' || !highlights) return null;
    const dayStart = highlights.biggest.time;
    const startDate = new Date(dayStart);
    const dayEnd = highlights.unit === 'month'
      ? new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1).getTime()
      : new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + 1).getTime();
    const totals = new Map();
    for (const item of filteredItems) {
      const when = new Date(item.createdAt).getTime();
      if (when < dayStart || when >= dayEnd) continue;
      totals.set(item.categoryId, (totals.get(item.categoryId) ?? 0) + flowAmount(item));
    }
    const top = [...totals.entries()].sort((a, b) => b[1] - a[1])[0];
    return top ? (categories.find((c) => c.id === top[0])?.label ?? null) : null;
  }, [type, highlights, filteredItems, categories, fxRates, baseCurrency]);

  const incomeMonths = useMemo(() => {
    if (type !== 'income') return null;
    const series = monthlySeries(scopedItems, flowAmount);
    const max = Math.max(...series.map((month) => month.amount));
    if (max <= 0) return null;
    const earning = series.filter((month) => month.amount > 0);
    return { series, max, average: earning.reduce((sum, month) => sum + month.amount, 0) / earning.length };
  }, [type, scopedItems, fxRates, baseCurrency]);

  const daySections = useMemo(
    () => groupItemsByDay(filteredItems, {
      sumAmount: flowAmount,
    }),
    [filteredItems, fxRates, baseCurrency],
  );

  // ---- Derived ----
  // Sum in BASE CURRENCY. Foreign-currency rows contribute their frozen
  // `amountInBase` snapshot; pure INR (or same-as-base) rows keep their
  // raw `amount`. This means the headline TOTAL is always in the user's
  // base currency, even for multi-currency accounts.
  const total = useMemo(
    () => filteredItems.reduce(
      (sum, e) => sum + flowAmount(e),
      0,
    ),
    [filteredItems, fxRates, baseCurrency],
  );

  // Bucket every filtered transaction by its categoryId. Any tx pointing at
  // a categoryId that no longer exists in Settings is folded into a single
  // synthetic "Unknown / Deleted" slice — this way the pie segments always
  // sum to TOTAL (previously stale-category rows silently disappeared from
  // the chart while still counting in the headline number).
  const byCategory = useMemo(() => {
    const totals = {};
    for (const e of filteredItems) {
      const inBase = flowAmount(e);
      totals[e.categoryId] = (totals[e.categoryId] ?? 0) + inBase;
    }
    const catById = new Map(categories.map((c) => [c.id, c]));
    let unknownTotal = 0;
    const slices = [];
    for (const [cid, amt] of Object.entries(totals)) {
      if (amt <= 0) continue;
      const cat = catById.get(cid);
      if (cat) {
        slices.push({
          id: cat.id,
          label: cat.label,
          emoji: cat.emoji,
          color: cat.color,
          value: amt,
          percent: total > 0 ? (amt / total) * 100 : 0,
        });
      } else {
        unknownTotal += amt;
      }
    }
    if (unknownTotal > 0) {
      slices.push({
        id: unknownCategory.id,
        label: unknownCategory.label,
        emoji: unknownCategory.emoji,
        color: unknownCategory.color,
        value: unknownTotal,
        percent: total > 0 ? (unknownTotal / total) * 100 : 0,
      });
    }
    return slices.sort((a, b) => b.value - a.value);
  }, [filteredItems, categories, fxRates, baseCurrency, total, unknownCategory]);

  // ---- Handlers ----
  const handleAdd = (values) => {
    if (type === 'expense' && Array.isArray(values.splits) && values.splits.length > 0) {
      const splitGroupId = `split_${Date.now()}`;
      values.splits.forEach((split, index) => {
        addTransaction('expense', {
          id: `${splitGroupId}_${index}`,
          amount: split.amount,
          categoryId: split.categoryId,
          subCategoryId: null,
          accountId: values.accountId,
          note: values.note,
          tags: values.tags ?? [],
          voiceNote: index === 0 ? values.voiceNote ?? null : null,
          createdAt: values.date.toISOString(),
          currency: values.currency,
          fxRate: values.fxRate,
          amountInBase: split.amount * (Number(values.fxRate) || 1),
          splitGroupId,
        });
      });
      showToast(`Saved ${values.splits.length} expense splits`, { variant: 'success', duration: 1500 });
      return;
    }
    const newItem = {
      id: Date.now().toString(),
      amount: values.amount,
      categoryId: values.categoryId,
      subCategoryId: values.subCategoryId ?? null,
      accountId: values.accountId,
      note: values.note,
      tags: values.tags ?? [],
      voiceNote: values.voiceNote ?? null,
      createdAt: values.date.toISOString(),
      currency: values.currency,
      fxRate: values.fxRate,
      amountInBase: values.amountInBase,
      // A premium logged from an insurance policy stays tied to it.
      ...(addPrefill?.policyId ? { policyId: addPrefill.policyId } : {}),
      // Only an explicit must / need / want pick is stored; otherwise the
      // category default applies when read (lib/nature.js).
      ...(type === 'expense' && isNature(values.nature) ? { nature: values.nature } : {}),
      ...(type === 'expense' && values.isRefund ? { isRefund: true } : {}),
      // Include brokerId ONLY for investment rows. Passing it through
      // on expense/income would clutter backups with meaningless
      // undefined fields; keeping this branch explicit also makes the
      // "this field only means something on investments" contract
      // visible at the call site.
      ...(type === 'investment' ? {
        brokerId: values.brokerId ?? null,
        instrumentSymbol: values.instrumentSymbol ?? null,
        instrumentName: values.instrumentName ?? null,
        instrumentType: values.instrumentType ?? null,
        investmentUnits: values.investmentUnits ?? null,
        historicalOnly: values.historicalOnly === true,
        ...(values.chitSchemeId ? {
          chitSchemeId: values.chitSchemeId,
          chitSchemeName: values.chitSchemeName,
          chitMetalPurity: values.chitMetalPurity,
          chitWeightGrams: values.chitWeightGrams,
          chitRatePerGram: values.chitRatePerGram,
          chitClosedAt: values.chitClosedAt ?? null,
          linkedChitAssetId: values.linkedChitAssetId ?? null,
        } : {}),
      } : {}),
      ...(type === 'income' ? {
        payslipBasic: values.payslipBasic ?? null,
        payslipHra: values.payslipHra ?? null,
        payslipSpecial: values.payslipSpecial ?? null,
        payslipOther: values.payslipOther ?? null,
        payslipTds: values.payslipTds ?? null,
        payslipPf: values.payslipPf ?? null,
        payslipGross: values.payslipGross ?? null,
        payslipNet: values.payslipNet ?? null,
        payslipSource: values.payslipSource ?? null,
        payslipAmountMode: values.payslipAmountMode ?? null,
      } : {}),
    };
    let openingResult = null;
    if (type === 'investment' && values.openingPosition) {
      const lots = openingLotsFromSaved(values.openingPosition);
      const broker = values.openingPosition.broker ?? values.brokerId;
      const symbol = values.openingPosition.symbol ?? values.instrumentSymbol;
      if (broker && symbol) {
        removeOpeningPositionsForInstrument(broker, symbol);
      }
      openingResult = syncOpeningLots({
        broker,
        symbol,
        name: values.openingPosition.name ?? values.instrumentName ?? values.instrumentSymbol,
        lots,
        previousLots: [],
        addOpeningPosition,
        removeOpeningPosition,
      });
      if (openingResult?.ok) {
        newItem.openingPosition = buildOpeningPositionPayload({
          broker: values.openingPosition.broker ?? values.brokerId,
          symbol: values.openingPosition.symbol ?? values.instrumentSymbol,
          name: values.openingPosition.name ?? values.instrumentName ?? values.instrumentSymbol,
          lots: openingResult.lots,
          trackingDate: values.openingPosition.openingDate,
        });
      } else {
        showToast('Investment saved, but opening lots failed — edit the entry to add them again.', {
          variant: 'warning',
          duration: 3500,
        });
      }
    }
    addTransaction(type, newItem);
    if (type === 'investment' && values.instrumentSymbol) {
      unhidePortfolioSymbol(values.instrumentSymbol);
    }

    let recurringCreated = false;
    if (values.makeRecurring) {
      const ruleInput = buildRecurringRuleInput(values, type);
      if (ruleInput) {
        const created = addRule(ruleInput);
        recurringCreated = Boolean(created);
        if (!created) {
          showToast('Entry saved, but the recurring rule could not be created.', {
            variant: 'warning',
            duration: 3500,
          });
        }
      }
    }

    const recurringSuffix = recurringCreated ? ' · recurring rule added' : '';

    if (openingResult?.ok) {
      const summary = aggregateOpeningLots(openingResult.lots);
      showToast(
        (values.historicalOnly
          ? `Historical holding saved — ${summary.quantity.toLocaleString('en-IN')} units in portfolio (bank balance unchanged).`
          : `Saved current purchase + ${summary.quantity} historical units across ${openingResult.lots.length} lot${openingResult.lots.length === 1 ? '' : 's'}.`) + recurringSuffix,
        { variant: 'success', duration: recurringCreated ? 2800 : 2500 },
      );
    }

    // Remember "user last used <broker> for <sub-category>". Only
    // record when BOTH are present — writing null would poison the
    // map and silently disable auto-suggest for that sub next time.
    if (
      type === 'investment'
      && values.subCategoryId
      && values.brokerId
      && setBrokerDefaultForSubCategory
    ) {
      setBrokerDefaultForSubCategory(values.subCategoryId, values.brokerId);
    }

    // If the new entry falls outside the current date filter, the row would
    // silently disappear from view — the user's most common cause of "did
    // it save?" confusion when entering past-dated transactions. Instead of
    // a blocking Alert, drop a snackbar with a one-tap "Show" so batch
    // entry isn't interrupted.
    //
    // Same story for the broker filter: entering a new Zerodha row while
    // the list is filtered to "Groww" would look like a silent failure.
    // Toast + "Show all" clears the filter and reveals the row.
    if (!isInCurrentRange(values.date)) {
      showToast(`Saved ${formatToastTimestamp(values.date)} — hidden by ${rangeLabel} filter.`, {
        variant: 'info',
        duration: 5000,
        actionLabel: 'Show',
        onAction: () => showMonthOf(values.date),
      });
    } else if (
      type === 'investment'
      && brokerFilter
      && (
        brokerFilter === '__none__'
          ? !!values.brokerId                     // "None" filter hides rows WITH a broker
          : values.brokerId !== brokerFilter       // named-broker filter hides everything else
      )
    ) {
      const activeLabel = brokerFilter === '__none__'
        ? '"No broker"'
        : filterBrokers.find((b) => b.id === brokerFilter)?.label ?? 'broker';
      showToast(
        `Saved — hidden by ${activeLabel} filter.`,
        {
          variant: 'info',
          duration: 5000,
          actionLabel: 'Show all',
          onAction: () => setBrokerFilter(null),
        },
      );
    } else if (!(type === 'investment' && openingResult?.ok)) {
      showToast(
        recurringCreated ? 'Saved · recurring rule added' : 'Saved',
        { variant: 'success', duration: recurringCreated ? 2200 : 1500 },
      );
    }
  };

  const handleSaveEdit = (updated) => {
    if (type === 'investment' && editing) {
      const prevBroker = investmentBrokerKey(editing);
      const prevSymbol = investmentSymbolKey(editing);
      const nextBroker = investmentBrokerKey(updated);
      const nextSymbol = investmentSymbolKey(updated);
      const instrumentChanged = Boolean(
        prevSymbol && nextSymbol && (prevSymbol !== nextSymbol || prevBroker !== nextBroker),
      );

      if (instrumentChanged) {
        if (editing.openingPosition) {
          removeSavedOpeningLots(editing.openingPosition, removeOpeningPosition);
        }
        if (
          prevSymbol
          && !hasOtherInvestmentLogs(items, {
            excludeId: editing.id,
            broker: prevBroker,
            symbolKey: prevSymbol,
          })
        ) {
          removeOpeningPositionsForInstrument(prevBroker, prevSymbol);
        }
      }

      if (updated.openingPosition) {
        const lots = openingLotsFromSaved(updated.openingPosition);
        const broker = updated.openingPosition.broker ?? updated.brokerId;
        const symbol = updated.openingPosition.symbol ?? updated.instrumentSymbol;
        if (broker && symbol) {
          removeOpeningPositionsForInstrument(broker, symbol);
        }
        const openingResult = syncOpeningLots({
          broker,
          symbol,
          name: updated.openingPosition.name ?? updated.instrumentName ?? updated.instrumentSymbol,
          lots,
          previousLots: instrumentChanged ? [] : openingLotsFromSaved(editing.openingPosition),
          addOpeningPosition,
          removeOpeningPosition,
        });
        if (openingResult?.ok) {
          updated.openingPosition = buildOpeningPositionPayload({
            broker: updated.openingPosition.broker ?? updated.brokerId,
            symbol: updated.openingPosition.symbol ?? updated.instrumentSymbol,
            name: updated.openingPosition.name ?? updated.instrumentName ?? updated.instrumentSymbol,
            lots: openingResult.lots,
            trackingDate: updated.openingPosition.openingDate,
          });
        }
      } else if (editing.openingPosition) {
        removeSavedOpeningLots(editing.openingPosition, removeOpeningPosition);
        if (
          prevSymbol
          && !hasOtherInvestmentLogs(items, {
            excludeId: editing.id,
            broker: prevBroker,
            symbolKey: prevSymbol,
          })
        ) {
          removeOpeningPositionsForInstrument(prevBroker, prevSymbol);
        }
      }
    }
    updateTransaction(type, updated);
    if (type === 'investment' && updated.instrumentSymbol) {
      unhidePortfolioSymbol(updated.instrumentSymbol);
    }
    // Same "remember last broker" write on Edit. This is intentional:
    // if the user CORRECTS a wrong broker choice, that correction is
    // just as good a signal as an Add for what "usually" goes with
    // this sub-category. Also gated on both fields being present.
    if (
      type === 'investment'
      && updated.subCategoryId
      && updated.brokerId
      && setBrokerDefaultForSubCategory
    ) {
      setBrokerDefaultForSubCategory(updated.subCategoryId, updated.brokerId);
    }
    showToast('Updated', { variant: 'success', duration: 1500 });
  };

  const handleDeleteEdit = () => {
    if (!editing) return;
    // Edit-modal delete flows through the same undoable path as swipe
    // delete — captured before the modal closes so `editing` is stable.
    softDeleteWithUndo(editing);
  };

  // Shared delete-with-undo helper. Snapshots the item, deletes it without
  // touching the voice-note file yet, shows a toast with Undo, and schedules
  // the audio cleanup only when the undo window expires. If the user taps
  // Undo we re-insert the item and cancel the pending file delete.
  const cleanupOpeningForDeletedInvestment = useCallback((item) => {
    if (type !== 'investment') return;
    if (item.openingPosition) {
      removeSavedOpeningLots(item.openingPosition, removeOpeningPosition);
      return;
    }
    if (item.instrumentSymbol && item.brokerId) {
      const hasOtherLogs = items.some((tx) =>
        tx.id !== item.id
        && tx.instrumentSymbol
        && String(tx.instrumentSymbol).toUpperCase() === String(item.instrumentSymbol).toUpperCase()
        && tx.brokerId === item.brokerId,
      );
      if (!hasOtherLogs) {
        removeOpeningPositionsForInstrument(item.brokerId, item.instrumentSymbol);
      }
    }
  }, [type, items, removeOpeningPosition, removeOpeningPositionsForInstrument]);

  const softDeleteWithUndo = useCallback(
    (item) => {
      if (!item) return;
      cleanupOpeningForDeletedInvestment(item);
      deleteTransaction(type, item.id, { cleanupFiles: false });

      const UNDO_MS = 5000;
      let undone = false;
      const audioFile = item.voiceNote?.file;
      const cleanupTimer = setTimeout(() => {
        if (!undone && audioFile) deleteVoiceNote(audioFile);
      }, UNDO_MS + 500);

      const label = buildDeleteLabel(item, categories, unknownCategory, baseCurrency);
      showUndoableToast({
        message: `Deleted ${label}`,
        duration: UNDO_MS,
        onUndo: () => {
          undone = true;
          clearTimeout(cleanupTimer);
          if (type === 'investment' && item.openingPosition) {
            const lots = openingLotsFromSaved(item.openingPosition);
            const openingResult = syncOpeningLots({
              broker: item.openingPosition.broker ?? item.brokerId,
              symbol: item.openingPosition.symbol ?? item.instrumentSymbol,
              name: item.openingPosition.name ?? item.instrumentName ?? item.instrumentSymbol,
              lots,
              previousLots: [],
              addOpeningPosition,
              removeOpeningPosition,
            });
            const restored = openingResult?.ok
              ? {
                ...item,
                openingPosition: buildOpeningPositionPayload({
                  broker: item.openingPosition.broker ?? item.brokerId,
                  symbol: item.openingPosition.symbol ?? item.instrumentSymbol,
                  name: item.openingPosition.name ?? item.instrumentName ?? item.instrumentSymbol,
                  lots: openingResult.lots,
                  trackingDate: item.openingPosition.openingDate,
                }),
              }
              : item;
            addTransaction(type, restored);
          } else {
            addTransaction(type, item);
          }
        },
      });
    },
    [
      addTransaction,
      addOpeningPosition,
      baseCurrency,
      categories,
      cleanupOpeningForDeletedInvestment,
      deleteTransaction,
      showUndoableToast,
      type,
      unknownCategory,
    ],
  );

  // Swipe, then tap Delete: the tap is the confirmation. The toast offers
  // Undo for a few seconds.
  const handleQuickDelete = useCallback(
    (item) => {
      if (item) softDeleteWithUndo(item);
    },
    [softDeleteWithUndo],
  );

  // ---- Render helpers ----
  const renderRow = ({ item, index, section }) => {
    // Fall back to a SYNTHETIC "Unknown" category rather than an unrelated
    // real category (was: last-in-list). Sub-category is only ever resolved
    // against a REAL parent, so a stale sub reference automatically collapses
    // to null and doesn't get accidentally re-committed on Save.
    const realCat = categories.find((c) => c.id === item.categoryId) ?? null;
    const cat = realCat ?? unknownCategory;
    const sub = item.subCategoryId && realCat
      ? realCat.subCategories?.find((s) => s.id === item.subCategoryId) ?? null
      : null;
    const acc = accounts.find((a) => a.id === item.accountId) ?? null;
    const highlighted = focusId && item.id === focusId;
    // Multi-currency (F9): render the amount in the row's own currency
    // and, when foreign, append a small "≈ ₹XX" hint in base currency.
    const rowCurrency = item.currency ?? baseCurrency;
    const rowIsForeign = isForeign(rowCurrency, baseCurrency);
    const rowBaseAmount = baseAmountOf(item, fxRates, baseCurrency, 'amount');
    const named = item.note?.trim() || (type === 'investment' ? item.instrumentName : null) || null;
    const rowTitle = named ?? cat.label;
    const broker = type === 'investment' && item.brokerId ? brokers.find((b) => b.id === item.brokerId) : null;
    const rowSubtitle = [
      named ? cat.label : null,
      acc?.label,
      sub ? formatSubCategoryLabel(sub.label) : null,
      item.recurringRuleId ? 'Repeating' : null,
      item.isRefund ? 'Refund' : null,
      broker ? `→ ${broker.label}` : null,
    ].filter(Boolean).join(' · ');
    return (
      <SwipeableTransactionRow
        // Remount when the row's place in its day group changes. Adding an
        // entry turns the old top row into a middle row (corner radius and
        // borders change on a clipping view that holds native-driven
        // animated layers); on Android that left the card drawn empty until
        // the app restarted. A fresh row has no stale clip to keep.
        key={`${item.id}:${index === 0 ? 'f' : ''}${index === section.data.length - 1 ? 'l' : ''}`}
        onPress={() => setEditing(item)}
        onDelete={() => handleQuickDelete(item)}
        deleteLabel={`Delete ${cat.label} ${formatMoneyCurrency(Math.abs(item.amount), rowCurrency)}`}
        highlighted={highlighted}
        first={index === 0}
        last={index === section.data.length - 1}
      >
          <View style={styles.rowGlyph}><CategoryIcon category={cat} size={40} /></View>
          <View style={styles.rowMiddle}>
            <Text style={styles.rowCategory} numberOfLines={1}>{rowTitle}</Text>
            <Text style={styles.rowSubCategory} numberOfLines={1}>{rowSubtitle}</Text>
            {item.tags && item.tags.length > 0 && (
              <View style={styles.rowTagsRow}>
                {item.tags.slice(0, 4).map((t) => (
                  <View key={t} style={styles.rowTag}>
                    <Text style={styles.rowTagText}>#{t}</Text>
                  </View>
                ))}
                {item.tags.length > 4 && (
                  <Text style={styles.rowTagOverflow}>+{item.tags.length - 4}</Text>
                )}
              </View>
            )}
            {item.voiceNote?.file ? (
              <View style={styles.rowVoiceWrap}>
                <VoicePlayer voiceNote={item.voiceNote} compact />
              </View>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={[styles.rowAmount, { color: item.isRefund ? themeColors.accent.income : resolvedAmountColor }]}>
              {item.isRefund ? '+' : amountPrefix}
              {formatMoneyDisplay(Math.abs(item.amount), rowCurrency, { exact: true })}
            </Text>
            {rowIsForeign && (
              <Text style={styles.rowAmountSub}>
                ≈ {item.isRefund ? '+' : amountPrefix}{formatMoneyCurrency(Math.abs(rowBaseAmount), baseCurrency)}
              </Text>
            )}
            {item.subCategoryId === GOLD_CHIT_SUB_ID && item.chitWeightGrams > 0 && (
              <Text style={styles.rowChitGrams}>
                +{formatChitGrams(item.chitWeightGrams, 2)}
              </Text>
            )}
          </View>
      </SwipeableTransactionRow>
    );
  };

  // Modals must NOT sit inside KeyboardAvoidingView — nesting a RN Modal
  // under KAV commonly causes "keyboard opens but typing doesn't land"
  // on Android and web. Each modal owns its own KAV instead.
  return (
    <View style={styles.root}>
      {type === 'investment' ? (
        <MoneyFilterSheet
          visible={filterOpen}
          accountFields={[{
            key: 'broker',
            label: 'Broker',
            allLabel: 'All brokers',
            options: investBrokerOptions,
            value: brokerFilter,
            onChange: setBrokerFilter,
          }]}
          onClear={() => {
            setDateKind('month');
            setBrokerFilter(null);
          }}
          onClose={() => setFilterOpen(false)}
        />
      ) : null}
      <SectionList
        ref={listRef}
        sections={daySections}
        keyExtractor={(item) => item.id}
        renderItem={renderRow}
        renderSectionHeader={({ section }) => (
          <TransactionDayHeader
            title={section.title}
            subtitle={section.subtitle}
            total={section.total}
            baseCurrency={baseCurrency}
            prefix={amountPrefix}
          />
        )}
        stickySectionHeadersEnabled
        contentContainerStyle={styles.listContent}
        onScrollToLocationFailed={(info) => {
          setTimeout(() => {
            listRef.current?.scrollToLocation({
              sectionIndex: info.sectionIndex,
              itemIndex: Math.min(info.index, info.highestMeasuredFrameIndex),
              animated: true,
              viewPosition: 0.3,
            });
          }, 250);
        }}
        onContentSizeChange={() => {
          if (!focusId || focusedRef.current) return;
          const loc = findItemInDaySections(daySections, focusId);
          if (!loc) {
            // The row isn't in the filtered list (date range, broker filter).
            // Say so once instead of silently doing nothing.
            if (daySections.length > 0 && !focusMissToastedRef.current) {
              focusMissToastedRef.current = true;
              showToast('That entry is hidden by your date or filter. Widen the date range to see it.', {
                duration: 3500,
              });
            }
            return;
          }
          focusedRef.current = true;
          const focusedItem = daySections[loc.sectionIndex]?.data?.[loc.itemIndex];
          setTimeout(() => {
            listRef.current?.scrollToLocation({
              sectionIndex: loc.sectionIndex,
              itemIndex: loc.itemIndex,
              animated: true,
              viewPosition: 0.3,
            });
            // Tapping a Search/Activity result used to just land here with
            // the row highlighted, leaving a second tap to actually open
            // it. Open it directly — the highlight still shows underneath
            // once the sheet is dismissed, so the "here's the one you
            // searched for" context isn't lost.
            if (focusedItem) setEditing(focusedItem);
          }, 60);
        }}
        ListHeaderComponent={
          <>
            {listHeaderPrefix}

            {type === 'investment' ? (
              <View style={styles.investHead}>
                <View style={styles.investHeadRow}>
                  <Text style={styles.investHeadTitle} accessibilityRole="header">INVESTED SO FAR</Text>
                  {sectionAction}
                  <TouchableOpacity
                    onPress={() => setFilterOpen(true)}
                    style={styles.investFilterButton}
                    accessibilityRole="button"
                    accessibilityLabel={investFiltersActive ? 'Filter, some filters are on' : 'Filter'}
                  >
                    <AppIcon name="filter-lines" size={18} color={themeColors.accent.primary} />
                    {investFiltersActive ? <View style={styles.investFilterDot} /> : null}
                  </TouchableOpacity>
                </View>
                <Text style={styles.investHeadSub}>
                  {formatMoneyDisplay(total, baseCurrency)} · {rangeLabel}
                  {investBrokerLabel ? ` · ${investBrokerLabel}` : ''}
                  {` · ${filteredItems.length} ${filteredItems.length === 1 ? 'entry' : 'entries'}`}
                </Text>
              </View>
            ) : null}

            {usesDailyBars ? (
              <MoneySummaryCard
                verb={type === 'expense' ? 'Spent' : 'Earned'}
                amount={formatMoneyDisplay(total, baseCurrency)}
                comparison={comparison}
              >
                {type === 'expense' && highlights ? (
                  <ExpenseBars
                    highlights={highlights}
                    selectedTime={selectedBar}
                    onSelect={setSelectedBar}
                    biggestCategory={biggestCategory}
                    baseCurrency={baseCurrency}
                  />
                ) : null}
                {type === 'income' && incomeMonths ? (() => {
                  const series = incomeMonths.series;
                  const selectedMonth = selectedIncomeMonth != null
                    ? series.find((month) => month.key === selectedIncomeMonth) ?? null
                    : null;
                  // Without a tap the current (last) month stays lit, as before.
                  const focusKey = selectedMonth ? selectedMonth.key : series[series.length - 1]?.key;
                  const monthName = (month) => new Date(month.key)
                    .toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
                  return (
                    <>
                      <View style={styles.monthBars}>
                        {series.map((month) => {
                          const focused = month.key === focusKey;
                          return (
                            <Pressable
                              key={month.key}
                              onPress={() => setSelectedIncomeMonth(month.key === selectedIncomeMonth ? null : month.key)}
                              style={styles.monthColumn}
                              accessibilityRole="button"
                              accessibilityState={{ selected: month.key === selectedIncomeMonth }}
                              accessibilityLabel={`${monthName(month)}, ${month.amount > 0 ? formatMoneyDisplay(month.amount, baseCurrency) : 'nothing earned'}`}
                            >
                              <View
                                style={[
                                  styles.monthBar,
                                  {
                                    height: Math.max(4, (month.amount / incomeMonths.max) * BAR_MAX_HEIGHT),
                                    backgroundColor: focused ? themeColors.accent.income : withAlpha(themeColors.accent.income, 0.4),
                                  },
                                ]}
                              />
                              <Text style={[styles.monthLabel, focused && { color: themeColors.accent.income, fontWeight: '700' }]}>{month.label}</Text>
                            </Pressable>
                          );
                        })}
                      </View>
                      {selectedMonth ? (
                        <Text style={styles.highlight}>
                          <Text style={styles.highlightStrong}>
                            {monthName(selectedMonth)}: {selectedMonth.amount > 0 ? formatMoneyDisplay(selectedMonth.amount, baseCurrency) : 'nothing earned'}
                          </Text>. Tap again to clear.
                        </Text>
                      ) : (
                        <Text style={styles.highlight}>Your average is {formatMoneyDisplay(incomeMonths.average, baseCurrency)} a month.</Text>
                      )}
                    </>
                  );
                })() : null}
              </MoneySummaryCard>
            ) : null}

            {type === 'income' && byCategory.length > 0 ? (
              <View style={styles.sourceCard}>
                <Text style={styles.totalLabel}>BY SOURCE</Text>
                <View style={styles.sourceBar}>
                  {byCategory.map((row, index) => (
                    <View key={row.id} style={{ flex: row.value, backgroundColor: withAlpha(themeColors.accent.income, Math.max(0.3, 1 - index * 0.3)) }} />
                  ))}
                </View>
                {byCategory.map((row, index) => (
                  <View key={row.id} style={styles.sourceRow}>
                    <View style={[styles.sourceDot, { backgroundColor: withAlpha(themeColors.accent.income, Math.max(0.3, 1 - index * 0.3)) }]} />
                    <Text style={styles.sourceName} numberOfLines={1}>{row.label}</Text>
                    <Text style={styles.sourcePercent}>{Math.round(row.percent)}%</Text>
                    <Text style={styles.sourceAmount}>{formatMoneyDisplay(row.value, baseCurrency)}</Text>
                  </View>
                ))}
              </View>
            ) : null}

            {type === 'expense' && categoryChips.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryChips}
              >
                {[{ id: null, label: 'All' }, ...categoryChips].map((chip) => {
                  const selected = categoryFilter === chip.id;
                  return (
                    <TouchableOpacity
                      key={chip.id ?? 'all'}
                      onPress={() => setCategoryFilter(chip.id)}
                      activeOpacity={0.7}
                      style={[styles.categoryChip, selected && styles.categoryChipSelected]}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                    >
                      <Text style={[styles.categoryChipText, selected && styles.categoryChipTextSelected]}>{chip.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            ) : null}

            {/* Inline add form was removed as part of the FAB migration:
                a single Floating Action Button in the parent
                TransactionsScreen now opens AddTransactionModal (rendered
                below) so users have exactly one add-affordance. Removing
                the inline card also gives back a full screen height of
                vertical space for the chart + recent list — the two
                things users actually spend time reading. */}

          </>
        }
        ListEmptyComponent={
          !ready ? (
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={themeColors.text.muted} />
              <Text style={styles.loadingText}>Loading…</Text>
            </View>
          ) : (
            <EmptyState
              hero={items.length === 0}
              illustration={items.length === 0 ? type : null}
              icon={t.emptyIcon}
              tint={resolvedAccentColor}
              title={
                items.length === 0
                  ? t.emptyTitle
                  : (type === 'investment' && brokerFilter && dateFilteredItems.length > 0)
                    ? `No entries for ${
                        brokerFilter === '__none__'
                          ? '"No broker"'
                          : filterBrokers.find((b) => b.id === brokerFilter)?.label
                              ?? 'this broker'
                      }.`
                    : `Nothing in ${rangeLabel}.`
              }
              body={
                items.length === 0
                  ? t.emptySub
                  : (type === 'investment' && brokerFilter && dateFilteredItems.length > 0)
                    ? 'Tap "All" above to clear the broker filter.'
                    : 'Try a different range above.'
              }
            />
          )
        }
      />

      {editing !== null && (
        <EditTransactionModal
          visible
          item={editing}
          onClose={() => setEditing(null)}
          categories={categories}
          accounts={accounts}
          accountGroups={accountGroups}
          accentColor={resolvedAccentColor}
          type={type}
          onSave={handleSaveEdit}
          onDelete={handleDeleteEdit}
        />
      )}

      {/* New-transaction modal, opened by the parent Transactions screen's
          FAB. Uses the same `handleAdd` pipeline as the old inline form
          so all the follow-through logic (broker-default persistence,
          "hidden by filter" toast, voice-note handling) still runs. */}
      {showAdd && (
        <AddTransactionModal
          visible
          onClose={() => {
            setShowAdd(false);
            setAddPrefill(null);
          }}
          categories={categories}
          accounts={accounts}
          accountGroups={accountGroups}
          accentColor={resolvedAccentColor}
          type={type}
          title={t.addFormTitle}
          submitLabel={t.submitLabel}
          notePlaceholder={t.notePlaceholder}
          initialValues={addPrefill || undefined}
          onAdd={handleAdd}
        />
      )}
    </View>
  );
}

// SwipeableTransactionRow — same PanResponder pattern as accounts /
// categories so we don't need react-native-gesture-handler. Swipe left
// reveals a delete pill; tap Delete removes the row (Undo in the toast).
function SwipeableTransactionRow({ children, onPress, onDelete, deleteLabel, highlighted, first, last }) {
  const styles = useThemedStyles(makeStyles);
  const translateX = useRef(new Animated.Value(0)).current;
  const openRef = useRef(false);

  const snapClosed = () => {
    openRef.current = false;
    Animated.spring(translateX, {
      toValue: 0,
      useNativeDriver: true,
      speed: 20,
      bounciness: 6,
    }).start();
  };

  const snapOpen = () => {
    openRef.current = true;
    Animated.spring(translateX, {
      toValue: -SWIPE_ACTION_WIDTH,
      useNativeDriver: true,
      speed: 20,
      bounciness: 6,
    }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > SWIPE_THRESHOLD
        && Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS,
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > SWIPE_THRESHOLD
        && Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS,
      onPanResponderMove: (_, g) => {
        const base = openRef.current ? -SWIPE_ACTION_WIDTH : 0;
        const next = Math.max(
          -SWIPE_ACTION_WIDTH * 1.5,
          Math.min(0, base + g.dx),
        );
        translateX.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        const base = openRef.current ? -SWIPE_ACTION_WIDTH : 0;
        const final = base + g.dx;
        if (final < -SWIPE_ACTION_WIDTH * 0.4 || g.vx < -0.5) {
          snapOpen();
        } else {
          snapClosed();
        }
      },
      // Once a row is being swiped it keeps the gesture. Without this the
      // Money tab's page swipe (an ancestor) asks to take over a few pixels
      // later and RN's default hands it over, so a swipe meant to reveal
      // Delete turned the page instead. Swipes outside rows still turn it.
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: snapClosed,
    }),
  ).current;

  return (
    <View style={[styles.rowWrap, first && styles.rowWrapFirst, last && styles.rowWrapLast]}>
      <View style={styles.deleteBehind}>
        <TouchableOpacity
          style={styles.deleteBehindTap}
          onPress={() => {
            snapClosed();
            onDelete();
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={deleteLabel}
        >
          <AppIcon name="trash-2" size={18} color="#fff" strokeWidth={2.2} />
          <Text style={styles.deleteBehindText}>Delete</Text>
        </TouchableOpacity>
      </View>
      <Animated.View
        style={[styles.rowSurface, { transform: [{ translateX }] }]}
        {...panResponder.panHandlers}
      >
        <PressableScale
          onPress={() => {
            if (openRef.current) {
              snapClosed();
              return;
            }
            onPress?.();
          }}
          haptic
          scaleTo={0.985}
          contentStyle={[styles.row, !first && styles.rowDivider, highlighted && styles.rowHighlighted]}
        >
          {children}
        </PressableScale>
      </Animated.View>
    </View>
  );
}

// Broker filter chip row (investment lists only). Only shows brokers
// that actually appear in the current date-filtered items — otherwise
// the row would list 11 brokers even for a user who's only ever used
// two. "All" resets the filter. Includes a synthetic "None" chip for
// investment rows without a broker set (legacy or user-skipped),
// otherwise those rows would be un-filterable.
function barDate(time, unit, withWeekday = false) {
  const date = new Date(time);
  if (unit === 'month') return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
  return date.toLocaleDateString(undefined, withWeekday
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short' });
}

// One bar per day (or month) of the period. Tap a bar for its date and amount.
function ExpenseBars({ highlights, selectedTime, onSelect, biggestCategory, baseCurrency }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { unit, bars, biggest, average } = highlights;
  const now = Date.now();
  const selected = selectedTime != null ? bars.find((bar) => bar.time === selectedTime) ?? null : null;
  const focusTime = selected ? selected.time : biggest.time;
  const fewBars = bars.length <= 12;

  let readout;
  if (selected) {
    const amountText = selected.amount > 0
      ? formatMoneyDisplay(selected.amount, baseCurrency)
      : (selected.time > now ? 'nothing yet' : 'nothing spent');
    readout = (
      <Text style={styles.highlight}>
        <Text style={styles.highlightStrong}>{barDate(selected.time, unit, true)}: {amountText}</Text>. Tap again to clear.
      </Text>
    );
  } else {
    const label = unit === 'month' ? 'Biggest month' : 'Biggest day';
    const averageLabel = unit === 'month' ? 'Monthly average' : 'Daily average';
    readout = (
      <Text style={styles.highlight}>
        {label}: {barDate(biggest.time, unit)}, {formatMoneyDisplay(biggest.amount, baseCurrency)}{biggestCategory ? ` (${biggestCategory})` : ''}. {averageLabel} {formatMoneyDisplay(average, baseCurrency)}.
      </Text>
    );
  }

  return (
    <>
      <View style={styles.dayBars}>
        {bars.map((bar) => {
          const focused = bar.time === focusTime;
          const empty = bar.amount <= 0;
          return (
            <Pressable
              key={bar.time}
              onPress={() => onSelect(bar.time === selectedTime ? null : bar.time)}
              style={styles.dayColumn}
              accessibilityRole="button"
              accessibilityState={{ selected: bar.time === selectedTime }}
              accessibilityLabel={`${barDate(bar.time, unit, true)}, ${empty ? 'nothing spent' : formatMoneyDisplay(bar.amount, baseCurrency)}`}
            >
              <View
                style={[
                  styles.dayBar,
                  {
                    height: empty ? 3 : Math.max(6, (bar.amount / biggest.amount) * BAR_MAX_HEIGHT),
                    backgroundColor: empty
                      ? themeColors.border.subtle
                      : focused ? themeColors.accent.expense : withAlpha(themeColors.accent.expense, 0.42),
                  },
                ]}
              />
            </Pressable>
          );
        })}
      </View>
      {fewBars ? (
        <View style={styles.dayAxis}>
          {bars.map((bar) => (
            <Text key={bar.time} style={[styles.dayAxisText, styles.dayAxisEach, bar.time === focusTime && styles.dayAxisFocus]}>
              {unit === 'month'
                ? new Date(bar.time).toLocaleDateString(undefined, { month: 'short' }).charAt(0)
                : new Date(bar.time).toLocaleDateString(undefined, { weekday: 'short' }).charAt(0)}
            </Text>
          ))}
        </View>
      ) : (
        <View style={[styles.dayAxis, styles.dayAxisSpread]}>
          <Text style={styles.dayAxisText}>{barDate(bars[0].time, unit)}</Text>
          <Text style={styles.dayAxisText}>{barDate(bars[bars.length - 1].time, unit)}</Text>
        </View>
      )}
      {readout}
    </>
  );
}


function formatDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const sameDay = (a, b) =>
    a.getFullYear() === b.getFullYear()
    && a.getMonth() === b.getMonth()
    && a.getDate() === b.getDate();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  const time = d.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
  });

  if (sameDay(d, now)) return `Today · ${time}`;
  if (sameDay(d, yesterday)) return `Yesterday · ${time}`;

  const day = d.toLocaleDateString(undefined, {
    day: '2-digit',
    month: 'short',
    year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
  return `${day} · ${time}`;
}

function formatToastTimestamp(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return 'just now';
  return formatDate(d.toISOString());
}

// Human-readable label for the undo toast — "Coffee ₹120" beats "1 item".
// Falls back to the synthetic Unknown category (not an unrelated real one)
// when the category has been deleted, so the toast is truthful.
function buildDeleteLabel(item, categories, fallbackCategory, baseCurrency) {
  const cat = categories.find((c) => c.id === item.categoryId) ?? fallbackCategory;
  return `${cat.label} ${formatMoneyCurrency(Math.abs(Number(item.amount) || 0), item.currency ?? baseCurrency)}`;
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  listContent: { padding: spacing.xl, paddingBottom: 110 },

  investHead: { gap: 2, marginTop: 4 },
  investHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  investHeadTitle: { flex: 1, fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  investHeadSub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  investFilterButton: {
    width: 36,
    minHeight: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  investFilterDot: {
    position: 'absolute',
    top: 6,
    right: 7,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: c.accent.expense,
  },
  dayBars: { flexDirection: 'row', alignItems: 'flex-end', height: 64 },
  dayColumn: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 1 },
  dayBar: { width: '100%', maxWidth: 16, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  dayAxis: { flexDirection: 'row', marginTop: -6 },
  dayAxisSpread: { justifyContent: 'space-between' },
  dayAxisEach: { flex: 1, textAlign: 'center' },
  dayAxisText: { fontSize: 11, color: c.text.muted },
  dayAxisFocus: { color: c.text.primary, fontWeight: '700' },
  highlight: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  highlightStrong: { fontWeight: '700', color: c.text.primary },
  monthBars: { flexDirection: 'row', alignItems: 'flex-end', gap: 10, height: 84 },
  monthColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 5 },
  monthBar: { width: '70%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  monthLabel: { fontSize: 11.5, color: c.text.muted },
  sourceCard: { padding: 16, gap: 10, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface, marginBottom: 12 },
  sourceBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sourceDot: { width: 10, height: 10, borderRadius: 3 },
  sourceName: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '600', color: c.text.primary },
  sourcePercent: { fontSize: 12.5, color: c.text.secondary },
  sourceAmount: { width: 92, textAlign: 'right', fontSize: 14, fontWeight: '700', color: c.text.primary },
  categoryChips: { gap: 8, paddingBottom: spacing.md },
  categoryChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  categoryChipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  categoryChipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  categoryChipTextSelected: { fontWeight: '700', color: c.accent.primary },

  totalLabel: { color: c.text.secondary, fontSize: 11, letterSpacing: 0.8, fontWeight: '600' },

  rowWrap: {
    overflow: 'hidden',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: c.border.subtle,
  },
  rowWrapFirst: { borderTopWidth: 1, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  rowWrapLast: { borderBottomWidth: 1, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, marginBottom: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  deleteBehind: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: SWIPE_ACTION_WIDTH,
    backgroundColor: '#dc2626',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteBehindTap: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 3,
  },
  deleteBehindText: {
    color: c.text.onHero,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  rowSurface: {
    backgroundColor: c.bg.surface,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: c.bg.surface,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  // Applied when the row is the target of a Search-navigation focus.
  // Kept subtle — an accent-tinted border + fill is enough for the eye
  // to find the row without being disruptive.
  rowHighlighted: {
    backgroundColor: withAlpha(c.accent.primary, 0.14),
    borderColor: c.accent.primary,
  },
  rowGlyph: { marginRight: spacing.md },
  rowMiddle: { flex: 1, minWidth: 0 },
  rowCategory: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  rowSubCategory: { fontSize: 12.5, color: c.text.secondary, lineHeight: 17 },
  rowTagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
    alignItems: 'center',
  },
  rowTag: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    backgroundColor: c.accent.primary + '15',
  },
  rowTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: c.accent.primary,
  },
  rowTagOverflow: {
    fontSize: 10,
    color: c.text.muted,
    fontWeight: '600',
  },
  rowVoiceWrap: { flexDirection: 'row', alignItems: 'center' },
  rowAmount:    { fontSize: 15, fontWeight: '700' },
  rowAmountSub: {
    fontSize: 11,
    color: c.text.secondary,
    fontStyle: 'italic',
    marginTop: 2,
  },
  rowChitGrams: {
    fontSize: 11,
    fontWeight: '800',
    color: c.accent.gold,
    marginTop: 2,
  },
  loadingState: { alignItems: 'center', marginTop: spacing['2xl'], gap: spacing.sm },
  loadingText: { fontSize: 13, color: c.text.secondary },
});
