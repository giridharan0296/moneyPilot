// ----------------------------------------------------------------------------
// ImportTransactionsScreen — the general importer (CSV or Excel).
//
//   1. Pick file (and sheet). Debit/Credit tables are
//      rewritten to Amount + Type columns (lib/importTables.js).
//   2. Choose transaction type (expense / income / investment / transfer /
//      from a Type column)
//   3. Map columns — each column shows the first values in the file
//   4. Choose fallbacks (used when a value doesn't match a category/account)
//   5. Preview, fix rows (lib/importReview.js), Import
//
// Nothing is written to storage until step 5's Import button is tapped.
// Each step is enabled only after previous steps are complete, so the user
// can't submit a half-configured import.
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  TextInput,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { pickFile } from '../lib/openFile';

import { IMPORT_MIME_TYPES, readImportFile } from '../lib/importFile';
import { combineDebitCredit, sampleValues, sheetsWithData, tableFromRaw } from '../lib/importTables';
import {
  applyAccountCurrency,
  applyInvestmentSuggestion,
  applyRowEdits,
  buildRecords,
  bulkEdit,
  fromTransactionResult,
  importButtonLabel,
  suggestInvestments,
  summarizeEntries,
} from '../lib/importReview';
import { useLoans } from '../contexts/LoansContext';
import { loadImportMappings, recallMapping, saveImportMapping } from '../lib/importMappingMemory';
import { autoDetectMapping, transferToColumn } from '../lib/importColumns';
import { suggestMatch } from '../lib/importSuggest';
import { isAmbiguousDate, parseDate, parseTransactions, parseTransfers, resolveImportType } from '../lib/parseTransactions';
import { useSettings } from '../contexts/SettingsContext';
import { useEntitlements } from '../contexts/EntitlementContext';
import { showLimitAlert } from '../components/FeatureGate';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import { elevation, spacing, radii } from '../lib/theme';
import { computeAccountBackfillPoints, dayKey } from '../lib/netWorthHistory';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import {
  ColumnRow,
  ImportCard,
  ImportChip,
  ImportFileCard,
  ImportFooter,
  SectionLabel,
  useHeaderHelp,
} from '../components/ImportParts';
import {
  ImportBulkSheet,
  ImportReviewList,
  ImportRowEditor,
  ImportChecks,
  ImportSummary,
  kindColor,
} from '../components/ImportReview';
import { InfoCallout } from '../components/UiPrimitives';
import QuickAddPickerItem from '../components/QuickAddPickerItem';
import CategoryPicker from '../components/CategoryPicker';
import { showDialog } from '../lib/dialog';
import KeyboardSafeView from '../components/KeyboardSafeView';

// Fields we ask the user to map. `required` toggles the red asterisk and
// step-4 fallback behavior.
const FIELDS = [
  { key: 'dateCol',        label: 'Date',          required: true,  hint: 'When the transaction happened' },
  { key: 'amountCol',      label: 'Amount',        required: true,  hint: 'The amount. Signs are ignored unless a Type column decides each row' },
  { key: 'typeCol',        label: 'Type',          required: false, hint: 'Picks out rows of the types you select. Each row: expense, income, investment, or transfer' },
  { key: 'categoryCol',    label: 'Category',      required: false, hint: 'Auto-matches by label to your categories' },
  { key: 'subCategoryCol', label: 'Sub-category',  required: false, hint: 'Auto-matches within the matched category' },
  { key: 'accountCol',     label: 'Account',       required: false, hint: 'Auto-matches by label to your accounts. For Transfer rows, the account money leaves' },
  { key: 'toAccountCol',   label: 'To account',    required: false, hint: 'Transfer rows only — the account money goes into' },
  { key: 'noteCol',        label: 'Note',          required: false, hint: 'Any extra text — copied as-is' },
  { key: 'tagsCol',        label: 'Tags',          required: false, hint: 'Semicolon or comma separated (e.g. vacation;reimbursable)' },
  { key: 'currencyCol',    label: 'Currency',      required: false, hint: 'Currency code for foreign rows (USD, EUR…). Blank = your base currency' },
  { key: 'rateCol',        label: 'Exchange rate', required: false, hint: 'Rate to your base currency. Blank = the rate saved in Settings' },
];

// Column set for Transfer imports — a transfer has no category (it's not
// income or spending) and moves between TWO accounts instead of one, so it
// doesn't share FIELDS above. See lib/parseTransactions.js#parseTransfers.
const TRANSFER_FIELDS = [
  { key: 'dateCol',        label: 'Date',          required: true,  hint: 'When the transfer happened' },
  { key: 'amountCol',      label: 'Amount',        required: true,  hint: 'The amount (signs are ignored)' },
  { key: 'fromAccountCol', label: 'From account',  required: false, hint: 'Auto-matches by label to your accounts' },
  { key: 'toAccountCol',   label: 'To account',    required: false, hint: 'Auto-matches by label to your accounts' },
  { key: 'noteCol',        label: 'Note',          required: false, hint: 'Any extra text — copied as-is' },
  { key: 'tagsCol',        label: 'Tags',          required: false, hint: 'Semicolon or comma separated (e.g. vacation;reimbursable)' },
];

// ---- All mode: one column set per row type -------------------------------
// Date, Amount and Type are shared by every row. Each row type then maps its
// own columns: Expense / Income / Investment share one set, Transfer has its
// own (From / To). lib/parseTransactions.js reads these via `mappingByType`.
const ROW_TYPES = ['expense', 'income', 'investment', 'transfer'];
const ROW_TYPE_LABEL = { expense: 'Expense', income: 'Income', investment: 'Investment', transfer: 'Transfer', loan: 'Loan repayment' };
const SHARED_FIELDS = FIELDS.filter((f) => ['dateCol', 'amountCol', 'typeCol'].includes(f.key));
const CATEGORY_ROW_FIELDS = [
  { key: 'categoryCol',    label: 'Category',      required: false, hint: 'Auto-matches by label to your categories' },
  { key: 'subCategoryCol', label: 'Sub-category',  required: false, hint: 'Auto-matches within the matched category' },
  { key: 'accountCol',     label: 'Account',       required: false, hint: 'Auto-matches by label to your accounts' },
  { key: 'noteCol',        label: 'Note',          required: false, hint: 'Any extra text — copied as-is' },
  { key: 'tagsCol',        label: 'Tags',          required: false, hint: 'Semicolon or comma separated' },
  { key: 'currencyCol',    label: 'Currency',      required: false, hint: 'Currency code for foreign rows. Blank = your base currency' },
  { key: 'rateCol',        label: 'Exchange rate', required: false, hint: 'Rate to your base currency. Blank = the rate saved in Settings' },
];
const TRANSFER_ROW_FIELDS = [
  { key: 'accountCol',   label: 'From account', required: false, hint: 'The account money leaves' },
  { key: 'toAccountCol', label: 'To account',   required: false, hint: 'The account money goes into' },
  { key: 'noteCol',      label: 'Note',         required: false, hint: 'Any extra text — copied as-is' },
  { key: 'tagsCol',      label: 'Tags',         required: false, hint: 'Semicolon or comma separated' },
];
function rowFieldsFor(rowType) {
  return rowType === 'transfer' ? TRANSFER_ROW_FIELDS : CATEGORY_ROW_FIELDS;
}
// "From a column": one card with the columns every row type shares. Category,
// Account and Note set the column for each type at once; "Columns by type"
// opens the per-type cards for anything that differs.
const COLUMN_MODE_ROW_KEYS = ['categoryCol', 'accountCol', 'noteCol'];
const COLUMN_MODE_FIELDS = [
  ...SHARED_FIELDS,
  ...CATEGORY_ROW_FIELDS.filter((f) => COLUMN_MODE_ROW_KEYS.includes(f.key)),
];

// The type picker: every row typed by the file's Type column, or every row
// imported as one type.
const TYPE_CHOICES = [
  { id: 'column', label: 'From a column' },
  { id: 'expense', label: 'All expense' },
  { id: 'income', label: 'All income' },
  { id: 'investment', label: 'All investment' },
  { id: 'transfer', label: 'All transfer' },
];
// Starting point for every row type: the auto-detected columns, so each type
// begins exactly as a single-type import would.
function typeMappingsFrom(detected) {
  const forType = (fields, pick = (k) => detected[k]) => Object.fromEntries(fields.map((f) => [f.key, pick(f.key) ?? null]));
  return {
    expense: forType(CATEGORY_ROW_FIELDS),
    income: forType(CATEGORY_ROW_FIELDS),
    investment: forType(CATEGORY_ROW_FIELDS),
    transfer: forType(TRANSFER_ROW_FIELDS, (k) => {
      if (k === 'accountCol') return detected.fromAccountCol ?? detected.accountCol;
      if (k === 'toAccountCol') return transferToColumn(detected);
      return detected[k];
    }),
  };
}

// The columns most files have. The rest sit under "More columns".
const PRIMARY_COLUMN_KEYS = new Set(['dateCol', 'amountCol', 'typeCol', 'categoryCol', 'accountCol', 'noteCol', 'fromAccountCol', 'toAccountCol']);

const IMPORT_HELP = {
  title: 'Import transactions',
  summary: 'Bring in a CSV or Excel file. It needs Date and Amount columns; the others are optional.',
  items: [
    'Choose "From a column" if the file mixes types, then map a Type column (Dr / Cr works too).',
    'A file with Debit and Credit columns is read as Amount + Type for you.',
    'PDF files can\'t be imported. Download a CSV or Excel copy instead.',
    'Fallbacks are used when a row\'s category or account doesn\'t match one of yours.',
    'Rows matching something you already have, or repeated in the file, are held back. Tap one to import it anyway.',
    'Tap any row in the preview to fix it, or Select several to set their category or type.',
    'Nothing is saved until you tap Import.',
  ],
};

// Colors resolved at render (useThemeColors), not a module constant, so
// they follow the active theme instead of staying fixed light-mode hex.
function typesFor(colors) {
  return [
    { id: 'expense',    label: 'Expense',    color: colors.accent.expense },
    { id: 'income',     label: 'Income',     color: colors.accent.income },
    { id: 'investment', label: 'Investment', color: colors.accent.investment },
    { id: 'transfer',   label: 'Transfer',   color: colors.accent.primary },
    // "All" = one file with a Type column deciding each row (mixed import).
    // Single types ignore the Type column entirely.
    { id: 'all',        label: 'All',        color: colors.accent.primary },
  ];
}

// What to check on a row that will import but used a fallback because one of
// its values wasn't recognised.
function lookNote(flags = {}) {
  const parts = [];
  if (flags.usedFallbackCategory) parts.push('fallback category');
  if (flags.unmatchedSubCategory) parts.push('sub-category not matched');
  if (flags.usedFallbackAccount) parts.push('fallback account');
  return parts.length ? `Used ${parts.join(', ')}` : null;
}

function shortDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

const NO_ITEMS = Object.freeze([]);

export default function ImportTransactionsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  useHeaderHelp(navigation, IMPORT_HELP);
  const TYPES = useMemo(() => typesFor(colors), [colors]);
  // Transfer has no categories, so anywhere this screen iterates "the
  // category-bearing types" (mixed-type fallback pickers, bucket import)
  // needs to skip it — it isn't part of a mixed expense/income/investment
  // file and never will be (see the top-of-file note on parseTransfers).
  const CATEGORY_TYPES = useMemo(() => TYPES.filter((t) => !['transfer', 'all'].includes(t.id)), [TYPES]);
  const {
    categories, accounts, baseCurrency, fxRates,
    accountGroups, addCategory, addSubCategory, addAccount,
  } = useSettings();
  const { importTransactions, expenses, income, investments } = useTransactions();
  const { checkFeature, recordUse } = useEntitlements();
  const { importTransfers, transfers: existingTransfers } = useTransfers();
  const { loans, importLoanPayments } = useLoans();
  // Loans you still owe on: a transfer "to" one of these (by name, or by your
  // choice under Transfer targets) imports as a repayment of that loan.
  const openLoans = useMemo(() => (loans ?? [])
    .filter((l) => l.direction === 'owed_by_me' && l.status !== 'closed' && l.currentOutstanding > 1e-6)
    .map((l) => ({ id: l.id, label: l.name ?? l.label ?? 'Loan', disburseDate: l.disburseDate, events: l.events ?? [] })), [loans]);
  // Only used to backfill Net Worth history for the days an import touches
  // (see handleImport) — assets/liabilities read the CURRENT balance sheet
  // for everything NOT driven by an imported account, backfillHistory
  // writes the computed points.
  const { assets: nwAssets, liabilities: nwLiabilities, backfillHistory } = useNetWorth();

  // ---- File state ----
  const [fileName, setFileName] = useState(null);
  const [fileNote, setFileNote] = useState(null);
  // For CSV: sheets contains one entry. For XLSX: one entry per sheet.
  const [sheets, setSheets] = useState([]);   // [{ name, headers, rows }]
  const [sheetIdx, setSheetIdx] = useState(0);
  const [loading, setLoading] = useState(false);

  // Derived: headers/rows come from the currently-selected sheet.
  const currentSheet = sheets[sheetIdx] ?? null;
  // Shared empty arrays: a fresh `[]` each render would re-run every effect
  // that depends on headers / rows (and the one that clears edits looped).
  const headers = currentSheet?.headers ?? NO_ITEMS;
  const rows    = currentSheet?.rows ?? NO_ITEMS;

  // ---- User selections ----
  // The types the user picked in step 2. One type = a single-type import.
  // All four = "From a column", a mixed import where the Type column decides
  // each row. One = every row is that type, whatever a Type column says.
  const [selectedTypes, setSelectedTypes] = useState(['expense']);
  const type = selectedTypes.length > 1 ? 'all' : (selectedTypes[0] ?? null);
  const typeChoice = selectedTypes.length > 1 ? 'column' : selectedTypes[0];
  function chooseType(id) {
    setSelectedTypes(id === 'column' ? ROW_TYPES : [id]);
  }
  // A new file with a Type column starts on "From a column"; one without it
  // can't use that choice, so it drops back to expenses.
  function typesForDetected(detected) {
    setSelectedTypes((prev) => {
      if (detected.typeCol) return ROW_TYPES;
      return prev.length > 1 ? ['expense'] : prev;
    });
  }
  const [mapping, setMapping] = useState({
    dateCol: null,
    amountCol: null,
    typeCol: null,
    categoryCol: null,
    subCategoryCol: null,
    accountCol: null,
    noteCol: null,
    tagsCol: null,
    currencyCol: null,
    rateCol: null,
    // Transfer-only columns — see TRANSFER_FIELDS.
    fromAccountCol: null,
    toAccountCol: null,
  });
  // All mode only: the type-specific columns for each row type (see
  // typeMappingsFrom). Date / Amount / Type stay in `mapping` above.
  const [typeMappings, setTypeMappings] = useState(() => typeMappingsFrom({}));
  // Skip rows that match a transaction you already have (same type, account,
  // day, amount and note) — importing our own export twice used to double
  // everything. `dateOrder` only matters for 05/06/2025-style dates.
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [dateOrder, setDateOrder] = useState('auto');
  // Problems found while reading the file (Alert is a no-op on web, so also shown inline).
  const [fileWarnings, setFileWarnings] = useState([]);
  const [fallbackCategoryId, setFallbackCategoryId] = useState(null);
  const [fallbackSubCategoryId, setFallbackSubCategoryId] = useState(null);
  const [fallbackAccountId, setFallbackAccountId] = useState(null);
  // Transfer-only fallbacks — the From/To account used when a row's own
  // value (if any column is even mapped) doesn't match one of yours.
  const [fallbackFromAccountId, setFallbackFromAccountId] = useState(null);
  const [fallbackToAccountId, setFallbackToAccountId] = useState(null);
  // Raw CSV account value -> your account id. Set via "Map to existing
  // account" on an unmatched value (see UnmatchedValuesCard below) when the
  // CSV's account doesn't label-match anything of yours but isn't a new
  // account either — e.g. the file says "HDFC Bank" and you already have
  // it saved as "HDFC Savings".
  const [accountValueMap, setAccountValueMap] = useState({});
  // raw Sub-category value -> one of your sub-categories (Map / Use).
  const [subCategoryValueMap, setSubCategoryValueMap] = useState({});
  // Transfer targets that are not your accounts: raw value -> { action:
  // 'loan', loanId } | { action: 'expense' } | { action: 'skip' }.
  const [transferTargetMap, setTransferTargetMap] = useState({});
  // "N rows look like investments" — on unless the user switches it off.
  const [useInvestSuggestion, setUseInvestSuggestion] = useState(true);
  // Same idea for the Category and Type columns: raw CSV value -> your
  // category id, or raw CSV value -> expense | income | investment. Set from
  // the "Value mapping" section in step 3, which lists every distinct value.
  const [categoryValueMap, setCategoryValueMap] = useState({});
  const [typeValueMap, setTypeValueMap] = useState({});
  // The distinct value whose target picker is open — { kind, value } or null.
  const [valueMapTarget, setValueMapTarget] = useState(null);
  // The unmatched account value whose "map to existing account" sheet is open
  // ({ value }), or null when closed. Accounts are never created automatically:
  // an unmatched value falls back until you create it or map it, either from
  // its "Create" chip or from the Value mapping list.
  const [mappingTarget, setMappingTarget] = useState(null);
  const [fallbacksByType, setFallbacksByType] = useState({
    expense: { categoryId: null, subCategoryId: null },
    income: { categoryId: null, subCategoryId: null },
    investment: { categoryId: null, subCategoryId: null },
  });
  const [importing, setImporting] = useState(false);
  // Fixes made in the preview, by row key (lib/importReview.js#applyRowEdits).
  const [edits, setEdits] = useState({});
  const [editKey, setEditKey] = useState(null);
  const [bulk, setBulk] = useState(null); // { mode, keys }
  const [remembered, setRemembered] = useState(false);
  // Which column row is open ('scope:fieldKey'), plus the optional sections
  // that stay folded until asked for.
  const [openColumn, setOpenColumn] = useState(null);
  const [moreColumnsOpen, setMoreColumnsOpen] = useState(false);
  const [valueMapOpen, setValueMapOpen] = useState(false);
  // Fallbacks default COLLAPSED (unlike mapping) — matching is now lenient
  // enough (see lib/parseTransactions.js) that the fallback rarely ends up
  // used, so a full page of category/account chips doesn't need to be the
  // resting state every time. One tap away via the summary row below.
  const [fallbacksExpanded, setFallbacksExpanded] = useState(false);

  // Mixed-type import only for "From a column". "All expense" and the other
  // single choices ignore a mapped Type column, so every row is that type.
  const mixedMode = selectedTypes.length > 1;
  const activeRowTypes = ROW_TYPES.filter((t) => selectedTypes.includes(t));
  const activeCategoryTypes = CATEGORY_TYPES.filter((t) => selectedTypes.includes(t.id));
  const isTransfer = type === 'transfer';
  // What the parser sees: the Type column only counts in All mode.
  const parseMapping = useMemo(
    () => (mixedMode ? mapping : { ...mapping, typeCol: null }),
    [mapping, mixedMode],
  );

  // Category list for the currently selected type.
  const typeCategories = categories[type] ?? [];


  // Seed per-type fallbacks when categories load.
  useEffect(() => {
    setFallbacksByType((prev) => ({
      expense: {
        categoryId: prev.expense.categoryId ?? categories.expense?.[0]?.id ?? null,
        subCategoryId: null,
      },
      income: {
        categoryId: prev.income.categoryId ?? categories.income?.[0]?.id ?? null,
        subCategoryId: null,
      },
      investment: {
        categoryId: prev.investment.categoryId ?? categories.investment?.[0]?.id ?? null,
        subCategoryId: null,
      },
    }));
  }, [categories.expense, categories.income, categories.investment]);

  // Auto-reset fallback category when type changes (single-type mode only).
  useEffect(() => {
    if (mixedMode) return;
    setFallbackCategoryId(typeCategories[0]?.id ?? null);
  }, [type, mixedMode]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fallback sub-category must belong to the fallback category. Reset when
  // the fallback parent changes.
  useEffect(() => {
    setFallbackSubCategoryId(null);
  }, [fallbackCategoryId]);

  // Default fallback account: first available.
  useEffect(() => {
    if (accounts.length > 0 && !fallbackAccountId) {
      setFallbackAccountId(accounts[0].id);
    }
  }, [accounts, fallbackAccountId]);

  // Default fallback From/To accounts — first two distinct accounts. With
  // only one account total there's no second distinct default to pick, so
  // fallbackToAccountId is deliberately left unset (the step-4 UI then
  // shows this as incomplete rather than silently defaulting From === To,
  // which every row would just be skipped for anyway).
  useEffect(() => {
    if (accounts.length > 0 && !fallbackFromAccountId) {
      setFallbackFromAccountId(accounts[0].id);
    }
    if (accounts.length > 1 && !fallbackToAccountId) {
      setFallbackToAccountId(accounts.find((a) => a.id !== accounts[0].id)?.id ?? null);
    }
  }, [accounts, fallbackFromAccountId, fallbackToAccountId]);

  // ---- Live preview: run the parser on every change ----
  const result = useMemo(() => {
    if (rows.length === 0) return null;
    // All without a Type column has nothing to decide each row's type — no preview.
    if (mixedMode && !mapping.typeCol) return null;
    if (isTransfer) {
      return parseTransfers({
        rows,
        mapping,
        accounts,
        fallbackFromAccountId,
        fallbackToAccountId,
        accountValueMap,
        existing: existingTransfers,
        skipDuplicates: false,
        dateOrder,
        firstRowNum: currentSheet?.firstRowNum ?? 2,
      });
    }
    return parseTransactions({
      rows,
      mapping: parseMapping,
      // In All mode a blank or unknown Type cell has no default — the row is
      // skipped and listed under Value mapping instead.
      type: mixedMode ? null : type,
      // Mixed import: only the picked types are taken.
      allowedTypes: mixedMode ? selectedTypes : undefined,
      categories: typeCategories,
      categoriesByType: mixedMode ? categories : undefined,
      accounts,
      fallbackCategoryId,
      fallbackAccountId,
      fallbackSubCategoryId,
      fallbacksByType: mixedMode ? fallbacksByType : undefined,
      accountValueMap,
      categoryValueMap,
      typeValueMap,
      subCategoryValueMap,
      mappingByType: mixedMode ? typeMappings : undefined,
      existing: { expense: expenses, income, investment: investments },
      existingTransfers,
      loans: openLoans,
      transferTargetMap,
      // Duplicates keep their record; the review step holds them back unless
      // the user imports them anyway (see `skipDuplicates` below).
      skipDuplicates: false,
      dateOrder,
      baseCurrency,
      fxRates,
      firstRowNum: currentSheet?.firstRowNum ?? 2,
    });
  }, [
    currentSheet,
    rows,
    parseMapping,
    mapping,
    typeMappings,
    type,
    selectedTypes,
    isTransfer,
    typeCategories,
    categories,
    mixedMode,
    accounts,
    fallbackCategoryId,
    fallbackAccountId,
    fallbackSubCategoryId,
    fallbacksByType,
    fallbackFromAccountId,
    fallbackToAccountId,
    accountValueMap,
    categoryValueMap,
    typeValueMap,
    subCategoryValueMap,
    expenses,
    income,
    investments,
    existingTransfers,
    openLoans,
    transferTargetMap,
    dateOrder,
    baseCurrency,
    fxRates,
  ]);

  // ---- Review: the parser's rows, the user's fixes, the account currency ----
  // Every count, total and the Import button come from `entries`, and the
  // saved records are built from the same list (lib/importReview.js).
  const reviewCtx = useMemo(() => ({
    categoriesByKind: categories,
    accounts,
    fallbackCategoryByKind: mixedMode
      ? Object.fromEntries(Object.entries(fallbacksByType).map(([k, v]) => [k, v?.categoryId ?? null]))
      : { [type]: fallbackCategoryId },
    defaultAccountId: isTransfer ? fallbackFromAccountId : fallbackAccountId,
    dateOrder: result?.summary?.dateOrder,
  }), [categories, accounts, mixedMode, fallbacksByType, type, fallbackCategoryId, isTransfer, fallbackFromAccountId, fallbackAccountId, result]);
  const baseEntries = useMemo(
    () => (result ? fromTransactionResult(result, { type: mixedMode ? null : type, skipDuplicates }) : []),
    [result, mixedMode, type, skipDuplicates],
  );
  // Expense rows whose file category is one of your investment categories.
  const investSuggestion = useMemo(
    () => (isTransfer ? null : suggestInvestments(baseEntries, categories)),
    [baseEntries, categories, isTransfer],
  );
  const entries = useMemo(() => {
    const base = useInvestSuggestion ? applyInvestmentSuggestion(baseEntries, investSuggestion, categories) : baseEntries;
    return applyAccountCurrency(applyRowEdits(base, edits, reviewCtx), { accounts, baseCurrency, fxRates });
  }, [baseEntries, useInvestSuggestion, investSuggestion, categories, edits, reviewCtx, accounts, baseCurrency, fxRates]);
  const summary = useMemo(() => (result ? summarizeEntries(entries) : null), [result, entries]);
  const readyCount = summary?.ready ?? 0;
  // Row kinds a fix may switch between: the import's own types.
  const editKinds = isTransfer ? ['transfer'] : (mixedMode ? activeRowTypes.filter((t) => t !== 'transfer') : [type]);

  const reviewRows = useMemo(() => entries.map((e) => {
    const r = e.raw ?? {};
    const rawText = [
      r.date ? `Date ${r.date}` : '',
      r.amount ? `Amount ${r.amount}` : '',
      r.type ? `Type ${r.type}` : '',
      r.category ? `Category ${r.category}` : '',
      r.account || r.fromAccount ? `Account ${r.account ?? r.fromAccount}` : '',
    ].filter(Boolean).join(' · ');
    const base = { key: e.key, status: e.status, rowNum: e.rowNum, reason: e.reason, raw: rawText, edited: e.edited };
    const rec = e.record;
    if (!rec) return { ...base, title: r.note || '(no note)' };
    const acc = accounts.find((a) => a.id === rec.accountId);
    if (e.kind === 'loan') {
      return {
        ...base,
        title: rec.note || `Repayment · ${rec.loanLabel}`,
        amount: `−${formatMoneyCurrency(rec.amount, baseCurrency)}`,
        amountColor: kindColor(colors, 'loan'),
        detail: ['Loan repayment', `${acc?.label ?? '?'} → ${rec.loanLabel}`, shortDate(rec.createdAt)].join(' · '),
        look: e.status === 'ready' && e.flags?.autoLoan ? `Matched to your loan "${rec.loanLabel}" by name` : null,
      };
    }
    if (e.kind === 'transfer') {
      const to = accounts.find((a) => a.id === rec.targetAccountId);
      return {
        ...base,
        title: rec.note || 'Transfer',
        amount: formatMoneyCurrency(rec.amount, baseCurrency),
        amountColor: kindColor(colors, 'transfer'),
        detail: [`${acc?.label ?? '?'} → ${to?.label ?? '?'}`, shortDate(rec.createdAt)].join(' · '),
        look: e.status === 'ready' ? lookNote(e.flags) : null,
      };
    }
    const cat = (categories[e.kind] ?? []).find((c) => c.id === rec.categoryId);
    const sub = rec.subCategoryId ? cat?.subCategories?.find((s) => s.id === rec.subCategoryId) : null;
    const sign = e.kind === 'income' ? '+' : '−';
    return {
      ...base,
      title: rec.note || cat?.label || '(no note)',
      amount: `${sign}${formatMoneyCurrency(rec.amount, rec.currency ?? baseCurrency)}`,
      amountColor: kindColor(colors, e.kind),
      detail: [ROW_TYPE_LABEL[e.kind], [cat?.label, sub?.label].filter(Boolean).join(' · '), shortDate(rec.createdAt), acc?.label].filter(Boolean).join(' · '),
      look: e.status === 'ready' && !e.edited ? lookNote(e.flags) : null,
    };
  }), [entries, accounts, categories, baseCurrency, colors]);

  // Edits belong to one file / sheet / mapping: a remapped column changes
  // what every row means.
  useEffect(() => {
    setEdits({});
  }, [rows, mapping, typeMappings, selectedTypes]);

  // Which column-mapping fields apply to the selected type — a transfer
  // has no category and needs two account columns instead of one, so it
  // gets its own set (see TRANSFER_FIELDS).
  const activeFields = isTransfer ? TRANSFER_FIELDS : FIELDS;

  // Same CSV column picked for two different fields is almost always a
  // mistake (e.g. Date and Note both pointing at "Description") — warn
  // instead of silently importing the same text into both.
  // All mode checks each row type on its own (its columns plus the shared
  // Date / Amount / Type), since one column can legitimately serve two types.
  const duplicateMappings = useMemo(() => {
    const sections = mixedMode
      ? activeRowTypes.map((t) => ({
        prefix: `${ROW_TYPE_LABEL[t]}: `,
        fields: [...SHARED_FIELDS, ...rowFieldsFor(t)],
        values: { ...mapping, ...typeMappings[t] },
      }))
      : [{ prefix: '', fields: activeFields, values: mapping }];
    const out = [];
    for (const s of sections) {
      const byColumn = {};
      for (const f of s.fields) {
        const col = s.values[f.key];
        if (!col) continue;
        (byColumn[col] ??= []).push(f.label);
      }
      for (const [col, labels] of Object.entries(byColumn)) {
        if (labels.length > 1) out.push(`${s.prefix}"${col}" → ${labels.join(' + ')}`);
      }
    }
    return out;
  }, [mapping, typeMappings, activeFields, mixedMode, activeRowTypes]);

  const mappingReady = !!mapping.dateCol && !!mapping.amountCol;

  const mixedFallbacksReady = activeCategoryTypes.every(
    (t) => (categories[t.id]?.length ?? 0) === 0 || !!fallbacksByType[t.id]?.categoryId,
  );

  const fallbacksReady = isTransfer
    ? !!fallbackFromAccountId && !!fallbackToAccountId && fallbackFromAccountId !== fallbackToAccountId
    : (mixedMode ? mixedFallbacksReady && !!fallbackAccountId : !!fallbackCategoryId && !!fallbackAccountId);

  // The fallback card's resting state: one headline and the current choices.
  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label ?? null;
  const categoryLabel = (kind, catId, subId) => {
    const cat = (categories[kind] ?? []).find((c) => c.id === catId);
    if (!cat) return null;
    const sub = subId ? cat.subCategories?.find((x) => x.id === subId) : null;
    return sub ? `${cat.label} · ${sub.label}` : cat.label;
  };
  const fallbackLines = isTransfer
    ? [
      { label: 'From', value: accountLabel(fallbackFromAccountId) ?? 'Not set', warn: !fallbackFromAccountId },
      {
        label: 'To',
        value: accountLabel(fallbackToAccountId) ?? 'Not set',
        warn: !fallbackToAccountId || fallbackToAccountId === fallbackFromAccountId,
      },
    ]
    : [
      ...(mixedMode
        ? activeCategoryTypes.map((t) => {
          const fb = fallbacksByType[t.id] ?? {};
          const v = categoryLabel(t.id, fb.categoryId, fb.subCategoryId);
          return { label: `${t.label}`, value: v ?? 'Not set', warn: !v };
        })
        : [(() => {
          const v = categoryLabel(type, fallbackCategoryId, fallbackSubCategoryId);
          return { label: 'Category', value: v ?? 'Not set', warn: !v };
        })()]),
      { label: 'Account', value: accountLabel(fallbackAccountId) ?? 'Not set', warn: !fallbackAccountId },
    ];
  const fallbackRowCount = result?.summary?.fallback ?? 0;
  const fallbackHeadline = !fallbacksReady
    ? (isTransfer && fallbackFromAccountId && fallbackFromAccountId === fallbackToAccountId
      ? 'From and To must be different accounts.'
      : 'Pick what unmatched rows should use.')
    : fallbackRowCount > 0
      ? `${fallbackRowCount} row${fallbackRowCount === 1 ? ' uses' : 's use'} these right now.`
      : 'No row needs them right now. Everything matched.';

  const ready =
    rows.length > 0 &&
    mapping.dateCol && mapping.amountCol &&
    readyCount > 0 &&
    fallbacksReady;
  // The first thing still missing, named plainly.
  const blocker = !mapping.dateCol
    ? 'Map the Date column.'
    : !mapping.amountCol
      ? 'Map the Amount column.'
      : mixedMode && !mapping.typeCol
        ? 'Map the Type column, or pick one type for every row.'
        : !fallbacksReady
          ? (isTransfer ? 'Pick different From and To fallback accounts.' : 'Pick a fallback category and account.')
          : null;
  const samples = useMemo(() => sampleValues(rows, headers), [rows, headers]);

  // How many rows use each raw Category / Sub-category / Account value, for
  // the "Not in your app yet" card.
  const valueCounts = useMemo(() => {
    const out = { category: new Map(), subCategory: new Map(), account: new Map() };
    for (const p of result?.rowPreviews ?? []) {
      const r = p.raw ?? {};
      for (const [kind, v] of [['category', r.category], ['subCategory', r.subCategory], ['account', r.account ?? r.fromAccount], ['account', r.toAccount]]) {
        if (v == null || String(v).trim() === '') continue;
        out[kind].set(v, (out[kind].get(v) ?? 0) + 1);
      }
    }
    return out;
  }, [result]);

  // The likely match for each value in "Not in your app yet", so it can be
  // confirmed with one tap (lib/importSuggest.js). Keyed like the card rows.
  const valueSuggestions = useMemo(() => {
    const out = new Map();
    const sum = result?.summary;
    if (!sum) return out;
    for (const e of sum.unmatchedCategoryEntries ?? []) {
      const cats = categories[e.type] ?? [];
      const hit = suggestMatch(e.value, cats.map((cat) => ({ id: cat.id, label: cat.label, also: (cat.subCategories ?? []).map((x) => x.label) })));
      if (hit) out.set(`c:${e.value}`, { ...hit, kind: 'category' });
    }
    for (const e of sum.unmatchedSubCategoryEntries ?? []) {
      if (!e.categoryId) continue;
      const parent = (categories[e.type] ?? []).find((cat) => cat.id === e.categoryId);
      const hit = suggestMatch(e.value, (parent?.subCategories ?? []).map((x) => ({ id: x.id, label: x.label })));
      if (hit) out.set(`s:${e.value}`, { ...hit, kind: 'subcategory' });
    }
    for (const e of sum.unmatchedAccountEntries ?? []) {
      const hit = suggestMatch(e.value, accounts.map((a) => ({ id: a.id, label: a.label })));
      if (hit) out.set(`a:${e.value}`, { ...hit, kind: 'account' });
    }
    return out;
  }, [result, categories, accounts]);

  // ---- Check before importing (one card, see components/ImportReview.js) ----
  const ambiguousExample = useMemo(() => {
    if (!result?.summary?.ambiguousDates || !mapping.dateCol) return null;
    return rows.map((r) => r[mapping.dateCol]).find((v) => isAmbiguousDate(v)) ?? null;
  }, [result, rows, mapping.dateCol]);
  const effectiveDateOrder = dateOrder === 'auto' ? (result?.summary?.dateOrder ?? 'dmy') : dateOrder;
  const importChecks = [];
  if (result) {
    const dupCount = skipDuplicates ? (summary?.duplicates ?? 0) : (result.summary.duplicates ?? 0);
    if (dupCount > 0) {
      importChecks.push({
        key: 'dups',
        icon: 'list',
        title: `${dupCount} possible duplicate${dupCount === 1 ? '' : 's'}`,
        body: skipDuplicates
          ? 'Held back: the same date, amount and note as an entry you already have, or an earlier row of this file.'
          : 'They will be imported with the rest. Turn this off to hold them back.',
        toggle: { label: 'Import them too', value: !skipDuplicates, onChange: (on) => setSkipDuplicates(!on) },
      });
    }
    if (result.summary.ambiguousDates > 0) {
      const n = result.summary.ambiguousDates;
      const reads = ambiguousExample ? parseDate(ambiguousExample, { order: effectiveDateOrder }) : null;
      importChecks.push({
        key: 'dates',
        icon: 'calendar',
        title: `${n} date${n === 1 ? '' : 's'} could be read two ways`,
        body: reads
          ? `${String(ambiguousExample).trim()} reads as ${shortDate(reads.toISOString())}${dateOrder === 'auto' ? ', the order the rest of the file uses' : ''}.`
          : 'Pick how this file writes its dates.',
        segments: {
          options: [{ key: 'dmy', label: 'Day first' }, { key: 'mdy', label: 'Month first' }],
          value: effectiveDateOrder,
          onChange: setDateOrder,
        },
      });
    }
    if (result.summary.mixedSigns) {
      importChecks.push(isTransfer
        ? {
          key: 'signs',
          icon: 'arrow-down-up',
          title: 'Minus signs are ignored',
          body: 'Every row moves money from its From account to its To account, whatever its sign.',
        }
        : {
          key: 'signs',
          icon: 'arrow-down-up',
          title: `Refunds and credits will count as ${type === 'income' ? 'income' : type === 'investment' ? 'investments' : 'expenses'}`,
          body: `This file has both positive and negative amounts, and every row is imported as ${type}. Let a column decide each row's type instead, or import it as a bank statement.`,
          actions: [
            { label: 'Use a Type column', onPress: () => chooseType('column') },
            { label: 'Bank statement import', onPress: () => navigation.navigate('ImportBankStatement') },
          ],
        });
    }
  }

  // ---- Handlers ----
  // Turn the raw grids from lib/importFile.js into mappable tables: header
  // found below any preamble, totals dropped, Debit/Credit merged into
  // Amount + Type.
  function tablesFrom(rawSheets) {
    return sheetsWithData(rawSheets).map((s) => {
      const t = tableFromRaw(s.rawRows);
      const merged = combineDebitCredit(t);
      return {
        name: s.name,
        headers: merged?.headers ?? t.headers,
        rows: merged?.rows ?? t.rows,
        firstRowNum: t.firstRowNum,
        totalsDropped: t.totalsDropped,
        combined: !!merged,
      };
    });
  }

  // Auto-map a sheet, or reuse the columns settled on last time for the
  // same header row.
  function applyLayout(sheet) {
    const detected = autoDetectMapping(sheet?.headers ?? []);
    setMapping(detected);
    setTypeMappings(typeMappingsFrom(detected));
    typesForDetected(detected);
    setRemembered(false);
    setOpenColumn(null);
    loadImportMappings().then((store) => {
      const hit = recallMapping(store, 'transactions', sheet?.headers ?? []);
      if (!hit) return;
      setMapping((prev) => ({ ...prev, ...hit.mapping }));
      if (hit.typeMappings) setTypeMappings(hit.typeMappings);
      if (hit.transferTargetMap) setTransferTargetMap(hit.transferTargetMap);
      if (Array.isArray(hit.selectedTypes) && hit.selectedTypes.length) setSelectedTypes(hit.selectedTypes);
      setRemembered(true);
    });
  }

  async function loadPicked(picked) {
    try {
      setLoading(true);
      const read = await readImportFile(picked);
      if (!read.ok) {
        showDialog(read.title, read.message);
        return;
      }
      const tables = tablesFrom(read.sheets);
      if (tables.length === 0) {
        showDialog('Empty file', 'No readable rows found in this file.');
        return;
      }
      setFileName(picked.name);
      setFileNote(read.note);
      setSheets(tables);
      setSheetIdx(0);
      setDateOrder('auto');
      resetValueMaps();
      setEdits({});
      const warnings = [...read.warnings];
      if (tables[0].combined) warnings.push('This file has separate Debit and Credit columns. They were read as Amount, with Type set to Expense for money out and Income for money in.');
      setFileWarnings(warnings);
      if (read.warnings.length) showDialog('Check this file', read.warnings.join('\n\n'));
      applyLayout(tables[0]);
    } catch (e) {
      showDialog('Import failed', e?.message ?? 'Could not read the file.');
    } finally {
      setLoading(false);
    }
  }

  async function handlePickFile() {
    try {
      const picked = await pickFile({ mimeTypes: IMPORT_MIME_TYPES });
      if (picked.cancelled) return;
      await loadPicked(picked);
    } catch (e) {
      showDialog('Import failed', e?.message ?? 'Could not read the file.');
    }
  }

  // Switch to a different sheet in an Excel workbook. Re-runs the auto-
  // mapping since the new sheet almost certainly has different columns,
  // and resets a forced date order back to 'auto' — a DD/MM vs MM/DD
  // choice made for the previous sheet has no bearing on this one and
  // would otherwise silently keep misreading ambiguous dates here.
  function handleSheetChange(idx) {
    setSheetIdx(idx);
    setDateOrder('auto');
    resetValueMaps();
    setEdits({});
    applyLayout(sheets[idx]);
  }

  function saveEdit(key, patch) {
    setEdits((prev) => {
      const next = { ...prev };
      if (patch) next[key] = patch;
      else delete next[key];
      return next;
    });
    setEditKey(null);
  }

  function handleBulk(action, keys) {
    if (!keys.length) return;
    if (action === 'skip' || action === 'unskip') {
      setEdits((prev) => bulkEdit(prev, keys, { skip: action === 'skip' }));
      return;
    }
    setBulk({ mode: action, keys });
  }

  function setTypeColumnFor(rowType, fieldKey, columnName) {
    setTypeMappings((prev) => ({
      ...prev,
      [rowType]: {
        ...prev[rowType],
        [fieldKey]: prev[rowType][fieldKey] === columnName ? null : columnName,
      },
    }));
  }

  function setColumnFor(fieldKey, columnName) {
    setMapping((prev) => ({
      ...prev,
      // Tapping the same column again clears it.
      [fieldKey]: prev[fieldKey] === columnName ? null : columnName,
    }));
  }

  // The "From a column" card: Date / Amount / Type are shared; Category,
  // Account and Note go to every row type that has the field (a transfer's
  // Account is its From account).
  function setColumnModeFor(fieldKey, columnName) {
    if (!COLUMN_MODE_ROW_KEYS.includes(fieldKey)) {
      setColumnFor(fieldKey, columnName);
      return;
    }
    setTypeMappings((prev) => {
      const next = prev.expense[fieldKey] === columnName ? null : columnName;
      return Object.fromEntries(Object.entries(prev).map(([rowType, cols]) => [
        rowType,
        fieldKey in cols ? { ...cols, [fieldKey]: next } : cols,
      ]));
    });
  }

  // Back-dated rows otherwise only move TODAY's net-worth snapshot (the
  // live account→asset sync always computes "balance as of now"), leaving
  // the chart flat right up to import day then jumping once — see
  // lib/netWorthHistory.js#computeAccountBackfillPoints for the full
  // rationale. `newExpense`/`newIncome`/`newInvestment`/`newTransfers` are
  // the rows THIS import is about to add — merged with the current lists
  // here because the context setters below haven't re-rendered yet, so
  // `expenses`/`income`/etc. in this closure are still the pre-import
  // values.
  function backfillNetWorthForImport({ newExpense = [], newIncome = [], newInvestment = [], newTransfers = [] }) {
    try {
      const datesByAccount = new Map();
      const addDate = (accountId, createdAt) => {
        if (!accountId) return;
        const day = dayKey(createdAt);
        if (!day) return;
        if (!datesByAccount.has(accountId)) datesByAccount.set(accountId, new Set());
        datesByAccount.get(accountId).add(day);
      };
      for (const tx of newExpense) addDate(tx.accountId, tx.createdAt);
      for (const tx of newIncome) addDate(tx.accountId, tx.createdAt);
      for (const tx of newInvestment) addDate(tx.accountId, tx.createdAt);
      for (const xfer of newTransfers) {
        addDate(xfer.accountId, xfer.createdAt);
        addDate(xfer.targetAccountId, xfer.createdAt);
      }
      if (datesByAccount.size === 0) return;

      const points = computeAccountBackfillPoints({
        accounts,
        transactionDatesByAccount: datesByAccount,
        income: [...income, ...newIncome],
        expenses: [...expenses, ...newExpense],
        investments: [...investments, ...newInvestment],
        transfers: [...existingTransfers, ...newTransfers],
        assets: nwAssets,
        liabilities: nwLiabilities,
        fxRates,
        baseCurrency,
      });
      backfillHistory(points);
    } catch (e) {
      // Never let a backfill problem undo an otherwise-successful import —
      // the transactions are already saved by the time this runs; worst
      // case the chart just doesn't show the historical trend this time.
      console.warn('Net worth history backfill failed:', e);
    }
  }

  async function handleImport() {
    if (!result || !ready) return;
    const access = checkFeature('imports');
    if (!access.allowed) {
      showLimitAlert('imports', access);
      return;
    }
    setImporting(true);
    try {
      // Exactly the rows the preview counted (lib/importReview.js#buildRecords).
      const records = buildRecords(entries);
      let total = 0;
      for (const t of ['expense', 'income', 'investment']) {
        if (records[t].length > 0) {
          importTransactions(t, records[t]);
          total += records[t].length;
        }
      }
      if (records.transfer.length > 0) {
        importTransfers(records.transfer);
        total += records.transfer.length;
      }
      // Loan repayments go through the loan, one batch per loan: it books the
      // transfer to the loan and lowers what you owe.
      let loanFailed = 0;
      const byLoan = new Map();
      for (const r of records.loan) byLoan.set(r.loanId, [...(byLoan.get(r.loanId) ?? []), r]);
      for (const [loanId, list] of byLoan) {
        const res = importLoanPayments(loanId, list.map((r) => ({
          id: r.id, date: r.createdAt, amount: r.amount, note: r.note, accountId: r.accountId,
        })));
        total += res.recorded;
        loanFailed += res.failed.length;
      }
      backfillNetWorthForImport({
        newExpense: records.expense,
        newIncome: records.income,
        newInvestment: records.investment,
        newTransfers: records.transfer,
      });
      recordUse('imports');
      saveImportMapping('transactions', headers, mapping, { typeMappings, selectedTypes, transferTargetMap });
      const held = summary.duplicates + summary.problems;
      const loanNote = loanFailed
        ? ` ${loanFailed} loan repayment${loanFailed === 1 ? ' was' : 's were'} not recorded (more than the loan balance, or the loan is closed).`
        : '';
      showDialog(
        'Imported',
        `${total} entr${total === 1 ? 'y' : 'ies'} added.${held ? ` ${held} row${held === 1 ? ' was' : 's were'} not imported.` : ''}${loanNote}`,
        [{ text: 'OK', onPress: () => navigation.goBack() }],
      );
    } catch (e) {
      showDialog('Import failed', e.message ?? 'Could not save transactions.');
    } finally {
      setImporting(false);
    }
  }

  function setFallbackForType(typeId, categoryId) {
    setFallbacksByType((prev) => ({
      ...prev,
      [typeId]: { categoryId, subCategoryId: null },
    }));
  }

  function setFallbackSubForType(typeId, subCategoryId) {
    setFallbacksByType((prev) => ({
      ...prev,
      [typeId]: { ...prev[typeId], subCategoryId },
    }));
  }

  // ---- Create-from-unmatched-value handlers ----
  //
  // A row whose Category/Sub-category/Account cell doesn't match anything
  // of yours falls back to whatever's chosen in step 4 — but the raw value
  // is right there in the file, so let the user create it in one tap
  // instead of hunting through Settings. Once created, the label matches
  // exactly, so the live preview (step 5) re-resolves that value on its
  // own; no bookkeeping needed here beyond the create call itself.
  function handleCreateCategory({ value, type: entryType }) {
    const label = String(value ?? '').trim();
    if (!label) return;
    addCategory(entryType, { label, emoji: '📌', color: colors.accent[entryType] ?? colors.accent.primary });
  }

  function handleCreateSubCategory({ value, type: entryType, categoryId }) {
    const label = String(value ?? '').trim();
    if (!label || !categoryId) return;
    addSubCategory(entryType, categoryId, { label, emoji: '🔖', color: colors.accent[entryType] ?? colors.accent.primary });
  }

  function handleCreateAccount({ value, label: customLabel, earliestDate, groupId: chosenGroupId }) {
    // A custom name from the mapping sheet wins over the raw CSV value.
    const label = String(customLabel ?? value ?? '').trim();
    // The group the user picked; the first group when no choice is made.
    const groupId = chosenGroupId ?? accountGroups[0]?.id;
    if (!label || !groupId) return null;
    return addAccount({
      label,
      emoji: '💳',
      color: colors.accent.primary,
      groupId,
      currency: baseCurrency,
      openingBalance: 0,
      // Default to today, UNLESS this account is being created to receive
      // a row dated earlier — an opening date of "today" would exclude
      // every one of the very transactions that prompted creating it (see
      // isOnOrAfterAccountOpeningDate in lib/accountBalances.js), leaving
      // the account's synced Net Worth balance stuck at ₹0 forever. This
      // was the actual cause of "net worth doesn't change after import."
      openingBalanceDate: earliestDate ?? new Date().toISOString(),
    });
  }

  // An unmatched account value doesn't always mean a genuinely new account —
  // often the CSV just spells an existing one differently ("HDFC Bank" vs.
  // your "HDFC Savings"). Recording the mapping here (rather than renaming
  // anything) resolves it for every row that used this exact value in this
  // import, and the live preview drops it from the unmatched list on its
  // own once the parser sees the mapping.
  function handleMapAccount(rawValue, accountId) {
    if (!rawValue || !accountId) return;
    setAccountValueMap((prev) => ({ ...prev, [rawValue]: accountId }));
  }

  // Value maps belong to one file/sheet — its values mean nothing to the next.
  function resetValueMaps() {
    setAccountValueMap({});
    setCategoryValueMap({});
    setTypeValueMap({});
    setValueMapTarget(null);
  }

  // Sets (or with targetId null, clears) one distinct value's override.
  function setValueMapping(kind, value, targetId) {
    const withEntry = (prev) => {
      const next = { ...prev };
      if (targetId) next[value] = targetId;
      else delete next[value];
      return next;
    };
    if (kind === 'type') return setTypeValueMap(withEntry);
    if (kind === 'category') return setCategoryValueMap(withEntry);
    if (kind === 'subcategory') return setSubCategoryValueMap(withEntry);
    setAccountValueMap(withEntry);
  }

  // Every distinct value in each column the user mapped, most frequent first.
  // Keyed by the raw cell text (not trimmed) so it lines up with the parser's
  // unmatched lists, which also hold raw text. Transfers only have accounts
  // (From and To share one value map).
  const distinctValuesByKind = useMemo(() => {
    // Each entry is { col, types }: `types` limits the rows it reads to those
    // of the given row types (null = every row). In All mode a column mapped
    // for one type must only list values from that type's rows — otherwise a
    // transfer's To column would show every Category value in the file.
    const ALL = null;
    const columnsByKind = isTransfer
      ? { account: [{ col: mapping.fromAccountCol, types: ALL }, { col: mapping.toAccountCol, types: ALL }] }
      : mixedMode
        ? {
          type: [{ col: mapping.typeCol, types: ALL }],
          category: activeCategoryTypes.map((t) => ({ col: typeMappings[t.id].categoryCol, types: [t.id] })),
          account: [
            ...activeCategoryTypes.map((t) => ({ col: typeMappings[t.id].accountCol, types: [t.id] })),
            ...(activeRowTypes.includes('transfer')
              ? [
                { col: typeMappings.transfer.accountCol, types: ['transfer'] },
                { col: typeMappings.transfer.toAccountCol, types: ['transfer'] },
              ]
              : []),
          ],
        }
        : {
          type: [{ col: mapping.typeCol, types: ALL }],
          category: [{ col: mapping.categoryCol, types: ALL }],
          account: [{ col: mapping.accountCol, types: ALL }],
        };
    // Row type of one Type cell, honouring the Type value mapping.
    const rowTypeOf = (raw) => {
      const key = String(raw ?? '').trim().toLowerCase();
      const mappedKey = Object.keys(typeValueMap).find((k) => k.trim().toLowerCase() === key);
      return (mappedKey ? typeValueMap[mappedKey] : null) ?? resolveImportType(raw);
    };
    const out = {};
    for (const [kind, entries] of Object.entries(columnsByKind)) {
      const counts = new Map();
      for (const { col, types } of entries) {
        if (!col) continue;
        for (const r of rows) {
          if (types && !types.includes(rowTypeOf(mixedMode ? r[mapping.typeCol] : null))) continue;
          const v = String(r[col] ?? '');
          if (v.trim()) counts.set(v, (counts.get(v) ?? 0) + 1);
        }
      }
      out[kind] = [...counts]
        .map(([value, count]) => ({ value, count }))
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));
    }
    return out;
  }, [rows, isTransfer, mixedMode, selectedTypes, typeMappings, typeValueMap, mapping.typeCol, mapping.categoryCol, mapping.accountCol, mapping.fromAccountCol, mapping.toAccountCol]);

  const unmatchedCategorySet = useMemo(
    () => new Set(result?.summary.unmatchedCategoryValues ?? []),
    [result],
  );
  const unmatchedAccountSet = useMemo(
    () => new Set(result?.summary.unmatchedAccountValues ?? []),
    [result],
  );

  // Display name of the target a value is mapped to, or null when on Auto.
  function valueTargetLabel(kind, targetId) {
    if (!targetId) return null;
    if (kind === 'type') return typesFor(colors).find((t) => t.id === targetId)?.label ?? null;
    if (kind === 'category') {
      for (const t of CATEGORY_TYPES) {
        const c = (categories[t.id] ?? []).find((x) => x.id === targetId);
        if (c) return `${c?.label}`;
      }
      return null;
    }
    const a = accounts.find((x) => x.id === targetId);
    return a ? `${a?.label}` : null;
  }

  // Options for the value-target picker. Single-type imports only offer the
  // categories of the chosen type — a mixed file shows every type, grouped,
  // since each row's own Type decides which list its category comes from.
  function valueTargetGroups(kind, target = null) {
    if (kind === 'subcategory') {
      const parent = (categories[target?.type] ?? []).find((cat) => cat.id === target?.categoryId);
      return parent ? [{
        label: parent.label,
        items: (parent.subCategories ?? []).map((x) => ({ id: x.id, label: x.label, emoji: x.emoji, color: x.color })),
      }] : [];
    }
    if (kind === 'type') {
      return [{
        label: 'Type',
        // "All" is a file-level choice, not a row type, so it can't be a target.
        items: typesFor(colors).filter((t) => t.id !== 'all').map((t) => ({ id: t.id, label: t.label, color: t.color })),
      }];
    }
    if (kind === 'category') {
      return (mixedMode ? activeCategoryTypes : CATEGORY_TYPES.filter((t) => t.id === type)).map((t) => ({
        label: t.label,
        items: (categories[t.id] ?? []).map((c) => ({ id: c.id, label: c.label, emoji: c.emoji, color: c.color, glyph: c })),
      }));
    }
    const groups = accountGroups.map((g) => ({
      label: `${g?.label}`,
      items: accounts.filter((a) => a.groupId === g.id),
    }));
    const orphans = accounts.filter((a) => !accountGroups.some((g) => g.id === a.groupId));
    if (orphans.length > 0) groups.push({ label: 'Ungrouped', items: orphans });
    return groups.map((g) => ({ ...g, items: g.items.map((a) => ({ id: a.id, label: a.label, emoji: a.emoji, color: a.color })) }))
      .filter((g) => g.items.length > 0);
  }

  const valueMapByKind = { type: typeValueMap, category: categoryValueMap, subcategory: subCategoryValueMap, account: accountValueMap };

  // "Create as new account" in the account picker. Offered only when no
  // existing account already has this name — otherwise it would just make a
  // duplicate, and the picker's existing accounts are the right answer.
  function canCreateAccountFor(value) {
    const key = value.trim().toLowerCase();
    return accountGroups.length > 0 && !!key && !accounts.some((a) => a.label.trim().toLowerCase() === key);
  }

  // Earliest imported date for a raw account value, so the new account's
  // opening date sits on or before every row that uses it (see handleCreateAccount).
  function earliestActivityFor(value) {
    let earliest = null;
    for (const p of result?.rowPreviews ?? []) {
      const when = p.transaction?.createdAt ?? p.transfer?.createdAt;
      if (!when) continue;
      const hit = p.raw.account === value || p.raw.fromAccount === value || p.raw.toAccount === value;
      if (hit && (!earliest || when < earliest)) earliest = when;
    }
    return earliest;
  }

  function createAccountForValue(value, groupId, label) {
    const target = (result?.summary?.transferTargets ?? []).find((t) => t.value === value);
    const created = handleCreateAccount({
      value,
      label,
      earliestDate: earliestActivityFor(value) ?? target?.earliestDate ?? null,
      groupId,
    });
    if (created) setValueMapping('account', value, created.id);
    if (created && target) setTargetChoice(value, null);
  }

  // ---- Transfer targets: a name that is not one of your accounts ----
  // Choice ids: 'expense' | 'skip' | 'loan:<id>' | 'account:<id>' | null (auto:
  // a loan with the same name, else skip).
  function setTargetChoice(value, choiceId) {
    setTransferTargetMap((prev) => {
      const next = { ...prev };
      if (choiceId === 'expense' || choiceId === 'skip') next[value] = { action: choiceId };
      else if (choiceId?.startsWith('loan:')) next[value] = { action: 'loan', loanId: choiceId.slice(5) };
      else delete next[value];
      return next;
    });
    // An account choice is an ordinary account mapping; any other clears it.
    setValueMapping('account', value, choiceId?.startsWith('account:') ? choiceId.slice(8) : null);
  }

  function targetChoiceId(value) {
    if (accountValueMap[value]) return `account:${accountValueMap[value]}`;
    const c = transferTargetMap[value];
    if (!c) return null;
    return c.action === 'loan' ? `loan:${c.loanId}` : c.action;
  }

  function targetLabel(t) {
    if (t.action === 'loan') {
      const loan = openLoans.find((l) => l.id === t.loanId);
      return loan ? `Pay ${loan.label}${t.auto ? ' (same name)' : ''}` : 'Pick a loan';
    }
    if (t.action === 'expense') return 'Expense';
    return t.auto ? 'Choose' : 'Skip';
  }

  function targetChoiceGroups() {
    const groups = [{
      label: 'Do this',
      items: [
        { id: 'expense', label: 'Import as an expense' },
        { id: 'skip', label: 'Skip these rows' },
      ],
    }];
    if (openLoans.length > 0) {
      groups.push({ label: 'Pay a loan', items: openLoans.map((l) => ({ id: `loan:${l.id}`, label: l.label })) });
    }
    for (const g of valueTargetGroups('account')) {
      groups.push({ label: `Transfer to · ${g.label}`, items: g.items.map((it) => ({ ...it, id: `account:${it.id}` })) });
    }
    return groups;
  }

  // ---- Render ----
  const renderColumnRows = (fields, values, onSelect, scope) => fields.map((f, index) => {
    const id = `${scope}:${f.key}`;
    return (
      <ColumnRow
        key={id}
        first={index === 0}
        label={f.label}
        hint={f.hint}
        required={f.required}
        headers={headers}
        samples={samples}
        selected={values[f.key]}
        open={openColumn === id}
        onToggle={() => setOpenColumn((prev) => (prev === id ? null : id))}
        onSelect={(col) => onSelect(f.key, col)}
      />
    );
  });
  // What the "From a column" card shows for Category / Account / Note: the
  // expense columns, which the card keeps in step for every type.
  const columnModeValues = {
    ...mapping,
    ...Object.fromEntries(COLUMN_MODE_ROW_KEYS.map((key) => [key, typeMappings.expense?.[key] ?? null])),
  };
  const primaryFields = activeFields.filter((f) => PRIMARY_COLUMN_KEYS.has(f.key) && (isTransfer || f.key !== 'toAccountCol'));
  const extraFields = activeFields.filter((f) => !primaryFields.includes(f));
  const unmatchedValueCount = unmatchedCategorySet.size + unmatchedAccountSet.size
    + (mixedMode ? (distinctValuesByKind.type ?? []).filter((e) => !typeValueMap[e.value] && resolveImportType(e.value) === null).length : 0);
  const hasValueLists = ['type', 'category', 'account'].some((kind) => (distinctValuesByKind[kind]?.length ?? 0) > 0);
  return (
    <View style={styles.screen}>
    <ScrollView
      contentContainerStyle={styles.container}
      keyboardShouldPersistTaps="handled"
    >
      <ImportFileCard
        fileName={fileName}
        meta={[
          `${rows.length} rows`,
          fileNote,
          sheets.length > 1 ? `${sheets.length} sheets with data` : null,
          currentSheet?.totalsDropped ? `${currentSheet.totalsDropped} totals line${currentSheet.totalsDropped === 1 ? '' : 's'} left out` : null,
        ].filter(Boolean).join(' · ')}
        loading={loading}
        onPick={handlePickFile}
        emptyTitle="Choose a file"
        emptySub=".csv, .xlsx or .xls with dates and amounts"
      />

      {/* Sheet picker (visible only for multi-sheet Excel workbooks) */}
      {fileWarnings.map((w) => (
        <Text key={w} style={styles.warnBox}>{w}</Text>
      ))}

      {sheets.length > 1 && (
        <View style={styles.field}>
          <Text style={styles.mapLabel}>Sheet ({sheets.length})</Text>
          <View style={styles.chipRow}>
            {sheets.map((s, i) => (
              <ImportChip
                key={s.name + i}
                label={`${s.name} · ${s.rows.length}`}
                active={i === sheetIdx}
                onPress={() => handleSheetChange(i)}
              />
            ))}
          </View>
        </View>
      )}

      {rows.length > 0 && (
        <>
          <View style={styles.field}>
            <Text style={styles.mapLabel}>Transaction type</Text>
            <View style={styles.chipRow}>
              {TYPE_CHOICES.map((choice) => (
                <ImportChip
                  key={choice.id}
                  label={choice.label}
                  active={typeChoice === choice.id}
                  onPress={() => chooseType(choice.id)}
                />
              ))}
            </View>
            <Text style={styles.hint}>
              {mixedMode
                ? 'Each row\'s Type column decides whether it is an expense, income, investment or transfer. Blank or unrecognized values are skipped until mapped under Match values.'
                : isTransfer
                  ? 'All rows are imported as transfers between your own accounts.'
                  : `All rows are imported as ${type === 'income' ? 'income' : `${type}s`}, whatever a Type column says.`}
            </Text>
          </View>
          {mixedMode && !mapping.typeCol && (
            <Text style={styles.warnBox}>
              Map a Type column below so each row gets its type, or pick one type for every row above.
            </Text>
          )}

          <View>
            <SectionLabel>Map columns</SectionLabel>
            {mixedMode ? (
              <>
                <ImportCard>
                  {renderColumnRows(COLUMN_MODE_FIELDS, columnModeValues, setColumnModeFor, 'column')}
                  <TouchableOpacity
                    style={styles.moreColumns}
                    onPress={() => setMoreColumnsOpen((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: moreColumnsOpen }}
                  >
                    <Text style={styles.link}>Columns by type</Text>
                    <Text style={styles.moreColumnsCount}>Sub-category, tags, transfer To</Text>
                    <AppIcon name={moreColumnsOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.text.muted} strokeWidth={2.2} />
                  </TouchableOpacity>
                </ImportCard>
                {moreColumnsOpen && activeRowTypes.map((t) => (
                  <View key={t}>
                    <Text style={styles.typeGroupTitle}>{ROW_TYPE_LABEL[t]} columns</Text>
                    <ImportCard>
                      {renderColumnRows(rowFieldsFor(t), typeMappings[t], (key, col) => setTypeColumnFor(t, key, col), t)}
                    </ImportCard>
                  </View>
                ))}
              </>
            ) : (
              <ImportCard>
                {renderColumnRows(primaryFields, mapping, setColumnFor, 'main')}
                {extraFields.length > 0 && (
                  <TouchableOpacity
                    style={styles.moreColumns}
                    onPress={() => setMoreColumnsOpen((v) => !v)}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: moreColumnsOpen }}
                  >
                    <Text style={styles.link}>More columns</Text>
                    <Text style={styles.moreColumnsCount}>
                      {extraFields.filter((f) => mapping[f.key]).length} of {extraFields.length} mapped
                    </Text>
                    <AppIcon name={moreColumnsOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.text.muted} strokeWidth={2.2} />
                  </TouchableOpacity>
                )}
                {moreColumnsOpen && extraFields.length > 0 && (
                  <View style={styles.divider}>
                    {renderColumnRows(extraFields, mapping, setColumnFor, 'extra')}
                  </View>
                )}
              </ImportCard>
            )}
            {!mappingReady && (
              <Text style={styles.warnNote}>Map Date and Amount to see the preview.</Text>
            )}
            {mixedMode && !mapping.toAccountCol && typeMappings.transfer?.toAccountCol
              && typeMappings.transfer.toAccountCol === mapping.categoryCol ? (
                <Text style={styles.hint}>
                  No "To account" column, so transfer rows take where the money went from {mapping.categoryCol}. Change it under Columns by type.
                </Text>
              ) : null}
            {remembered ? (
              <Text style={styles.warnNote}>Columns remembered from your last import of this layout.</Text>
            ) : null}
          </View>

          {(result?.summary?.transferTargets?.length ?? 0) > 0 && (
            <ImportCard style={styles.unmatchedCard}>
              <View style={styles.unmatchedHead}>
                <Text style={styles.unmatchedTitle}>Transfer targets</Text>
                <View style={[styles.unmatchedCount, { marginRight: 0 }]}>
                  <Text style={styles.unmatchedCountText}>{result.summary.transferTargets.length}</Text>
                </View>
              </View>
              <Text style={styles.unmatchedIntro}>
                Transfers to these names don't go to one of your accounts. A name that matches one of your loans pays that loan; choose for the rest.
              </Text>
              <View style={styles.unmatchedGroup}>
                {result.summary.transferTargets.map((t) => {
                  const label = targetLabel(t);
                  const open = t.action === 'skip' && t.auto;
                  return (
                    <TouchableOpacity
                      key={t.value}
                      style={styles.unmatchedRow}
                      onPress={() => setValueMapTarget({ kind: 'target', value: t.value })}
                      accessibilityRole="button"
                      accessibilityLabel={`Choose what ${t.value} is`}
                    >
                      <View style={[styles.unmatchedIcon, { backgroundColor: (open ? colors.accent.warning : colors.accent.transfer) + '1A' }]}>
                        <AppIcon
                          name={t.action === 'loan' ? 'loan' : t.action === 'expense' ? 'receipt' : 'arrow-right-left'}
                          size={16}
                          color={open ? colors.accent.warningText : colors.accent.transfer}
                          strokeWidth={2.2}
                        />
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.unmatchedName} numberOfLines={1}>{t.value}</Text>
                        <Text style={styles.unmatchedDetail} numberOfLines={1}>
                          {t.count} row{t.count === 1 ? '' : 's'} · {formatMoneyCurrency(t.sum, baseCurrency)}
                        </Text>
                      </View>
                      <Text style={[styles.targetChoice, open && styles.fbLineWarn]} numberOfLines={1}>{label}</Text>
                      <AppIcon name="chevron-right" size={16} color={colors.text.muted} strokeWidth={2.2} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ImportCard>
          )}

          {(investSuggestion?.count ?? 0) > 0 && (
            <TouchableOpacity
              style={[styles.mappingSummary, styles.cardRow]}
              onPress={() => setUseInvestSuggestion((v) => !v)}
              accessibilityRole="switch"
              accessibilityState={{ checked: useInvestSuggestion }}
            >
              <View style={[styles.fbIcon, { backgroundColor: colors.accent.investment + '1F' }]}>
                <AppIcon name={useInvestSuggestion ? 'check' : 'trending-up'} size={17} color={colors.accent.investment} strokeWidth={2.3} />
              </View>
              <View style={styles.selectTextCol}>
                <Text style={styles.mappingTitle}>
                  {investSuggestion.count} row{investSuggestion.count === 1 ? ' looks' : 's look'} like investments
                </Text>
                <Text style={styles.mappingSub} numberOfLines={2}>
                  Marked as expenses in the file, but the category is your investment category {investSuggestion.labels.join(', ')} ({formatMoneyCurrency(investSuggestion.sum, baseCurrency)}).
                </Text>
              </View>
              <Text style={styles.mappingAction}>{useInvestSuggestion ? 'As investment' : 'As expense'}</Text>
            </TouchableOpacity>
          )}

          {hasValueLists && (
            <TouchableOpacity
              style={styles.mappingSummary}
              onPress={() => setValueMapOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: valueMapOpen }}
            >
              <View style={[styles.fbIcon, { backgroundColor: (unmatchedValueCount > 0 ? colors.accent.warning : colors.accent.income) + '1F' }]}>
                <AppIcon
                  name={unmatchedValueCount > 0 ? 'alert-triangle' : 'check'}
                  size={17}
                  color={unmatchedValueCount > 0 ? colors.accent.warningText : colors.accent.income}
                  strokeWidth={2.3}
                />
              </View>
              <View style={styles.selectTextCol}>
                <Text style={styles.mappingTitle}>Match values</Text>
                <Text style={styles.mappingSub} numberOfLines={1}>
                  {unmatchedValueCount > 0
                    ? `${unmatchedValueCount} value${unmatchedValueCount === 1 ? '' : 's'} not matched yet`
                    : 'All type, category and account values matched'}
                </Text>
              </View>
              <Text style={styles.mappingAction}>{valueMapOpen ? 'Hide' : 'Review'}</Text>
            </TouchableOpacity>
          )}
          {valueMapOpen && hasValueLists && (
            <View>
              {/* Value mapping — per distinct value, pick the target (or Auto).
                  Each list only appears once its column is mapped. */}
              {mixedMode && (
                <ValueMapList
                  title="Type values"
                  hint="Map each Type value. Unmapped values skip their rows (e.g. Dr → Expense)."
                  entries={distinctValuesByKind.type ?? []}
                  targetLabel={(v) => valueTargetLabel('type', typeValueMap[v])}
                  unmatched={(v) => resolveImportType(v) === null}
                  onPick={(v) => setValueMapTarget({ kind: 'type', value: v })}
                />
              )}
              {!isTransfer && (
                <ValueMapList
                  title="Category values"
                  hint="Map each Category value, or leave it to match by name."
                  entries={distinctValuesByKind.category ?? []}
                  targetLabel={(v) => valueTargetLabel('category', categoryValueMap[v])}
                  unmatched={(v) => unmatchedCategorySet.has(v)}
                  onPick={(v) => setValueMapTarget({ kind: 'category', value: v })}
                />
              )}
              <ValueMapList
                title={isTransfer ? 'From / To account values' : 'Account values'}
                hint="Map each Account value, or leave it to match by name."
                entries={distinctValuesByKind.account ?? []}
                targetLabel={(v) => valueTargetLabel('account', accountValueMap[v])}
                unmatched={(v) => unmatchedAccountSet.has(v)}
                onPick={(v) => setValueMapTarget({ kind: 'account', value: v })}
              />
            </View>
          )}

          {duplicateMappings.length > 0 && (
            <View style={styles.warnList}>
              <Text style={styles.warnListTitle}>
                Same column mapped to more than one field:
              </Text>
              <Text style={styles.warnListBody}>
                {duplicateMappings.join('  ·  ')}
              </Text>
            </View>
          )}

          {/* Fallback — what a row gets when its category or account matches
              nothing of yours. Closed: the current choices as label / value
              lines. Open: the app's category picker and grouped accounts. */}
          <ImportCard style={styles.fbCard}>
            <TouchableOpacity
              style={styles.fbHead}
              onPress={() => setFallbacksExpanded((v) => !v)}
              accessibilityRole="button"
              accessibilityState={{ expanded: fallbacksExpanded }}
            >
              <View style={[styles.fbIcon, { backgroundColor: (fallbacksReady ? colors.accent.income : colors.accent.warning) + '1F' }]}>
                <AppIcon
                  name={fallbacksReady ? 'check' : 'alert-triangle'}
                  size={17}
                  color={fallbacksReady ? colors.accent.income : colors.accent.warningText}
                  strokeWidth={2.3}
                />
              </View>
              <View style={styles.selectTextCol}>
                <Text style={styles.fbTitle}>If a row doesn't match</Text>
                <Text style={styles.fbSub} numberOfLines={2}>{fallbackHeadline}</Text>
              </View>
              <Text style={styles.mappingAction}>{fallbacksExpanded ? 'Done' : 'Change'}</Text>
            </TouchableOpacity>

            {!fallbacksExpanded && fallbackLines.map((line) => (
              <View key={line.label} style={styles.fbLine}>
                <Text style={styles.fbLineLabel}>{line.label}</Text>
                <Text style={[styles.fbLineValue, line.warn && styles.fbLineWarn]} numberOfLines={1}>{line.value}</Text>
              </View>
            ))}

            {fallbacksExpanded && (
              <View style={styles.fbEditor}>
                <Text style={styles.hint}>
                  {isTransfer
                    ? "Used when a row's From or To account doesn't match one of yours."
                    : "Used when a row's category or account doesn't match one of yours. Those rows show Check in the preview."}
                </Text>

                {isTransfer ? (
                  <>
                    <View style={styles.fbField}>
                      <Text style={styles.mapLabel}>From account</Text>
                      <AccountChips accounts={accounts} groups={accountGroups} selectedId={fallbackFromAccountId} onSelect={setFallbackFromAccountId} />
                    </View>
                    <TouchableOpacity
                      style={styles.fbSwap}
                      onPress={() => { setFallbackFromAccountId(fallbackToAccountId); setFallbackToAccountId(fallbackFromAccountId); }}
                      accessibilityRole="button"
                      accessibilityLabel="Swap From and To"
                    >
                      <AppIcon name="arrow-down-up" size={14} color={colors.accent.primary} strokeWidth={2.3} />
                      <Text style={styles.link}>Swap</Text>
                    </TouchableOpacity>
                    <View style={styles.fbField}>
                      <Text style={styles.mapLabel}>To account</Text>
                      <AccountChips
                        accounts={accounts}
                        groups={accountGroups}
                        selectedId={fallbackToAccountId}
                        onSelect={setFallbackToAccountId}
                        warnId={fallbackToAccountId && fallbackToAccountId === fallbackFromAccountId ? fallbackToAccountId : null}
                      />
                      {fallbackToAccountId && fallbackToAccountId === fallbackFromAccountId ? (
                        <Text style={styles.fbWarn}>From and To are the same account. Pick a different one for To.</Text>
                      ) : null}
                    </View>
                  </>
                ) : (
                  <>
                    {(mixedMode ? activeCategoryTypes : CATEGORY_TYPES.filter((t) => t.id === type)).map((t) => {
                      const typeCats = categories[t.id] ?? [];
                      const fb = mixedMode
                        ? (fallbacksByType[t.id] ?? {})
                        : { categoryId: fallbackCategoryId, subCategoryId: fallbackSubCategoryId };
                      const pickCategory = (id) => (mixedMode ? setFallbackForType(t.id, id) : (setFallbackCategoryId(id), setFallbackSubCategoryId(null)));
                      const pickSub = (id) => (mixedMode ? setFallbackSubForType(t.id, id) : setFallbackSubCategoryId(id));
                      return (
                        <View key={t.id} style={styles.fbField}>
                          {typeCats.length === 0 ? (
                            <>
                              <Text style={styles.mapLabel}>{t.label} category</Text>
                              <Text style={styles.fbWarn}>No {t.label.toLowerCase()} categories yet. Add one in Menu → Categories.</Text>
                            </>
                          ) : (
                            <CategoryPicker
                              type={t.id}
                              categories={typeCats}
                              categoryId={fb.categoryId ?? null}
                              subCategoryId={fb.subCategoryId ?? null}
                              label={mixedMode ? `${t.label} category` : 'Category'}
                              showQuick={false}
                              accentColor={kindColor(colors, t.id)}
                              onSelectCategory={pickCategory}
                              onSelectSub={pickSub}
                              onSelectPair={(catId, subId) => { pickCategory(catId); pickSub(subId ?? null); }}
                            />
                          )}
                        </View>
                      );
                    })}
                    <View style={styles.fbField}>
                      <Text style={styles.mapLabel}>Account</Text>
                      <AccountChips
                        accounts={accounts}
                        groups={accountGroups}
                        selectedId={fallbackAccountId}
                        onSelect={setFallbackAccountId}
                        footer={<QuickAddPickerItem kind="account" onCreated={(item) => setFallbackAccountId(item.id)} />}
                      />
                    </View>
                  </>
                )}
              </View>
            )}
          </ImportCard>

          {mappingReady && result && (
            <>
              <ImportCard style={styles.previewCard}>
                <SectionLabel style={styles.previewLabel}>Preview</SectionLabel>
                {summary ? (
                  <ImportSummary
                    summary={summary}
                    currency={baseCurrency}
                    kinds={isTransfer ? ['transfer'] : mixedMode ? [...activeRowTypes, 'loan'] : [...new Set([type, 'investment', 'loan'])]}
                  />
                ) : null}
                <Text style={styles.hint}>
                  {result.summary.matched} matched to your data · {result.summary.fallback} used a fallback
                </Text>
                <ImportReviewList
                  rows={reviewRows}
                  startOpen={(summary?.problems ?? 0) > 0}
                  onEditRow={setEditKey}
                  onBulk={handleBulk}
                  bulkActions={isTransfer ? ['skip', 'unskip'] : ['category', 'type', 'skip', 'unskip']}
                />
              </ImportCard>

              <ImportChecks items={importChecks} />

              <UnmatchedValuesCard
                categories={isTransfer ? [] : result.summary.unmatchedCategoryEntries}
                subCategories={isTransfer ? [] : result.summary.unmatchedSubCategoryEntries}
                accounts={result.summary.unmatchedAccountEntries}
                counts={valueCounts}
                canCreateAccount={accountGroups.length > 0}
                canMapAccount={accounts.length > 0}
                onCreateCategory={handleCreateCategory}
                onCreateSubCategory={handleCreateSubCategory}
                suggestions={valueSuggestions}
                onUseSuggestion={(entry, hit) => setValueMapping(hit.kind, entry.value, hit.id)}
                onMapCategory={(entry) => setValueMapTarget({ kind: 'category', value: entry.value })}
                onMapSubCategory={(entry) => setValueMapTarget({ kind: 'subcategory', value: entry.value, type: entry.type, categoryId: entry.categoryId })}
                onAddAccount={(entry) => setValueMapTarget({ kind: 'account', value: entry.value })}
                onMapAccount={(entry) => setMappingTarget({ value: entry.value })}
              />

              {!ready && (
                blocker
                  ? <InfoCallout tone="warning" title="Before you can import" body={blocker} compact />
                  : (
                    <Text style={styles.footer}>
                      Fix the rows marked "Needs a fix" in the preview, then import when at least one row is ready.
                    </Text>
                  )
              )}
            </>
          )}

          {!mappingReady && rows.length > 0 && (
            <Text style={styles.footer}>
              Map Date and Amount columns above to see the row preview.
            </Text>
          )}

        </>
      )}
    </ScrollView>

    {rows.length > 0 && mappingReady && result && (
      <ImportFooter>
        <AppButton
          label={importing ? 'Importing…' : importButtonLabel(summary)}
          onPress={handleImport}
          disabled={!ready || importing}
        />
      </ImportFooter>
    )}

    <ImportRowEditor
      entry={editKey ? entries.find((e) => e.key === editKey) ?? null : null}
      edit={editKey ? edits[editKey] : null}
      kinds={editKinds}
      categoriesByKind={categories}
      accounts={accounts}
      currency={baseCurrency}
      onSave={(patch) => saveEdit(editKey, patch)}
      onClose={() => setEditKey(null)}
    />

    <ImportBulkSheet
      mode={bulk?.mode}
      count={bulk?.keys.length ?? 0}
      kinds={editKinds}
      categoriesByKind={categories}
      onApply={(patch) => {
        setEdits((prev) => bulkEdit(prev, bulk.keys, patch));
        setBulk(null);
      }}
      onClose={() => setBulk(null)}
    />


    <MapAccountModal
      value={mappingTarget?.value ?? null}
      accounts={accounts}
      accountGroups={accountGroups}
      onClose={() => setMappingTarget(null)}
      onSelect={(accountId) => {
        handleMapAccount(mappingTarget.value, accountId);
        setMappingTarget(null);
      }}
    />

    <ValueMapModal
      target={valueMapTarget}
      groups={valueMapTarget ? (valueMapTarget.kind === 'target' ? targetChoiceGroups() : valueTargetGroups(valueMapTarget.kind, valueMapTarget)) : []}
      currentId={valueMapTarget
        ? (valueMapTarget.kind === 'target' ? targetChoiceId(valueMapTarget.value) : valueMapByKind[valueMapTarget.kind][valueMapTarget.value] ?? null)
        : null}
      createGroups={(valueMapTarget?.kind === 'account' || valueMapTarget?.kind === 'target') && canCreateAccountFor(valueMapTarget.value) ? accountGroups : null}
      existingAccountLabels={accounts.map((a) => a.label)}
      onCreate={(groupId, label) => {
        createAccountForValue(valueMapTarget.value, groupId, label);
        setValueMapTarget(null);
      }}
      onClose={() => setValueMapTarget(null)}
      onSelect={(targetId) => {
        if (valueMapTarget.kind === 'target') setTargetChoice(valueMapTarget.value, targetId);
        else setValueMapping(valueMapTarget.kind, valueMapTarget.value, targetId);
        setValueMapTarget(null);
      }}
    />
    </View>
  );
}

// ---------- Helpers ---------------------------------------------------------

// Shows unmatched CSV values (category / sub-category / account) with a
// one-tap "Create" action per value, so a typo or a value you just don't
// have yet doesn't have to fall back silently. `entries` items always have
// a `value`; `onCreate` receives the whole entry so it has whatever extra
// context (type, parent categoryId) it needs. `disableCreate` covers cases
// where creation genuinely can't happen yet (e.g. no account groups).
//
// `secondaryAction` (accounts only, for now) adds a second small button —
// { icon, label, disabled, onPress(entry) } — for "map to an existing
// account" instead of creating a new one. Kept generic (not account-
// specific) in case another value type wants a second action later.
// "Not in your app yet": every Category / Sub-category / Account value in the
// file that matches nothing of yours. Those rows use the fallback until the
// value is added (or, for an account, mapped); once it exists the parser
// matches it by name and the row leaves this card on the next render.
function UnmatchedValuesCard({
  categories = [], subCategories = [], accounts = [], counts, suggestions,
  canCreateAccount, canMapAccount,
  onCreateCategory, onCreateSubCategory, onAddAccount, onMapAccount,
  onUseSuggestion, onMapCategory, onMapSubCategory,
}) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [added, setAdded] = useState(() => new Set());
  const total = categories.length + subCategories.length + accounts.length;
  if (total === 0) return null;

  const rowsText = (kind, value) => {
    const n = counts?.[kind]?.get(value) ?? 0;
    return n ? `${n} row${n === 1 ? '' : 's'}` : null;
  };
  const add = (key, fn, entry) => {
    fn(entry);
    setAdded((prev) => new Set(prev).add(key));
  };
  const pending = [
    ...categories.map((e) => ['c', e]),
    ...subCategories.map((e) => ['s', e]),
    ...accounts.map((e) => ['a', e]),
  ].filter(([k, e]) => suggestions?.get(`${k}:${e.value}`) && !added.has(`${k}:${e.value}`));

  const action = (label, onPress, { primary = false, disabled = false, icon = null } = {}) => (
    <TouchableOpacity
      key={label}
      style={[styles.unmatchedBtn, primary && styles.unmatchedBtnPrimary, disabled && styles.unmatchedBtnOff]}
      disabled={disabled}
      onPress={onPress}
      accessibilityRole="button"
    >
      {icon ? <AppIcon name={icon} size={13} color={colors.accent.primary} strokeWidth={2.6} /> : null}
      <Text style={styles.unmatchedBtnText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );

  const row = ({ key, icon, entry, detail, kind, onAdd, addDisabled, onMap, mapDisabled }) => {
    const done = added.has(key);
    const hit = suggestions?.get(key);
    return (
      <View key={key} style={styles.unmatchedRowWrap}>
        <View style={styles.unmatchedRow}>
          <View style={[styles.unmatchedIcon, { backgroundColor: colors.accent.primary + '14' }]}>
            <AppIcon name={icon} size={16} color={colors.accent.primary} strokeWidth={2.2} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.unmatchedName} numberOfLines={1}>{entry.value}</Text>
            <Text style={styles.unmatchedDetail} numberOfLines={1}>
              {[detail, rowsText(kind, entry.value)].filter(Boolean).join(' · ')}
            </Text>
          </View>
          {done ? (
            <View style={styles.unmatchedDone}>
              <AppIcon name="check" size={13} color={colors.accent.income} strokeWidth={2.6} />
              <Text style={[styles.unmatchedBtnText, { color: colors.accent.income }]}>Added</Text>
            </View>
          ) : null}
        </View>
        {!done ? (
          <View style={styles.unmatchedActions}>
            {hit ? action(`Use "${hit.label}"`, () => onUseSuggestion(entry, hit), { primary: true, icon: 'check' }) : null}
            {onMap ? action('Map', () => onMap(entry), { disabled: mapDisabled }) : null}
            {action(hit ? 'Add new' : 'Add', onAdd, { primary: !hit, disabled: addDisabled, icon: hit ? null : 'plus' })}
          </View>
        ) : null}
      </View>
    );
  };

  const group = (title, list, prefix, render) => (list.length > 0 ? (
    <View style={styles.unmatchedGroup}>
      <Text style={styles.unmatchedGroupLabel}>{title}</Text>
      {list.map((entry) => render(entry, `${prefix}:${entry.value}`))}
    </View>
  ) : null);

  return (
    <ImportCard style={styles.unmatchedCard}>
      <View style={styles.unmatchedHead}>
        <Text style={styles.unmatchedTitle}>Not in your app yet</Text>
        <View style={styles.unmatchedCount}><Text style={styles.unmatchedCountText}>{total}</Text></View>
        {pending.length > 1 ? (
          <TouchableOpacity
            onPress={() => pending.forEach(([k, e]) => onUseSuggestion(e, suggestions.get(`${k}:${e.value}`)))}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={styles.link}>Use all {pending.length} suggestions</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={styles.unmatchedIntro}>
        These rows use your fallback for now. Use the suggested match, map it to one of yours, or add it as new.
      </Text>
      {group('Categories', categories, 'c', (entry, key) => row({
        key, icon: 'tag', entry, kind: 'category',
        detail: `${ROW_TYPE_LABEL[entry.type] ?? 'Expense'} category`,
        onAdd: () => add(key, onCreateCategory, entry),
        onMap: onMapCategory,
      }))}
      {group('Sub-categories', subCategories, 's', (entry, key) => row({
        key, icon: 'tag', entry, kind: 'subCategory',
        detail: entry.categoryId ? `Under ${entry.categoryLabel ?? 'its category'}` : 'Add or match its category first',
        onAdd: () => add(key, onCreateSubCategory, entry),
        addDisabled: !entry.categoryId,
        onMap: onMapSubCategory,
        mapDisabled: !entry.categoryId,
      }))}
      {group('Accounts', accounts, 'a', (entry, key) => row({
        key, icon: 'wallet', entry, kind: 'account',
        detail: canCreateAccount ? 'Account' : 'Add an account group first',
        // Opens the sheet with the name and the account group to put it in.
        onAdd: () => onAddAccount(entry),
        addDisabled: !canCreateAccount,
        onMap: onMapAccount,
        mapDisabled: !canMapAccount,
      }))}
    </ImportCard>
  );
}

// Bottom sheet for "map to an existing account": lets the user resolve a
// CSV account value that doesn't label-match anything by picking one of
// their actual accounts, grouped the same way GroupedAccountPicker (in
// TransactionForm) shows them elsewhere in the app. `value` is the raw CSV
// string being mapped, or null when the sheet is closed — that alone
// controls visibility so the caller doesn't need separate open/entry state.
function MapAccountModal({ value, accounts, accountGroups, onClose, onSelect }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const visible = value != null;

  const byGroup = {};
  for (const a of accounts) (byGroup[a.groupId] ??= []).push(a);
  const knownGroupIds = new Set(accountGroups.map((g) => g.id));
  const orphans = accounts.filter((a) => !knownGroupIds.has(a.groupId));

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.mapSheet, { paddingBottom: Math.max(18, insets.bottom + 10) }]}>
          <View style={styles.mapSheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mapSheetTitle}>Map "{value}"</Text>
              <Text style={styles.mapSheetSubtitle}>
                Every row using this exact value will import to the account you pick.
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <AppIcon name="x" size={20} color={colors.text.muted} strokeWidth={2.3} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.mapSheetList}>
            {accountGroups.map((group) => {
              const items = byGroup[group.id] ?? [];
              if (items.length === 0) return null;
              return (
                <View key={group.id} style={styles.mapSheetGroup}>
                  <Text style={styles.mapSheetGroupLabel}>{group?.label.toUpperCase()}</Text>
                  <View style={styles.chipRow}>
                    {items.map((a) => (
                      <MapChip key={a.id} label={a?.label} onPress={() => onSelect(a.id)} />
                    ))}
                  </View>
                </View>
              );
            })}
            {orphans.length > 0 && (
              <View style={styles.mapSheetGroup}>
                <Text style={styles.mapSheetGroupLabel}>UNGROUPED</Text>
                <View style={styles.chipRow}>
                  {orphans.map((a) => (
                    <MapChip key={a.id} label={a?.label} onPress={() => onSelect(a.id)} />
                  ))}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

// One block of the "Value mapping" section: every distinct value in a mapped
// column, with its current target (or Auto / Not matched) and a tap to change
// it. `targetLabel(value)` is the override's display name or null for Auto;
// `unmatched(value)` marks values the parser couldn't resolve on its own.
// Long lists collapse to the first 30 rows, same as the row preview.
function ValueMapList({ title, hint, entries, targetLabel, unmatched, onPick }) {
  const styles = useThemedStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  if (!entries?.length) return null;
  const visible = expanded ? entries : entries.slice(0, 30);
  return (
    <View style={styles.valueMapBlock}>
      <Text style={styles.mapLabel}>
        {title} <Text style={styles.valueMapCount}>· {entries.length} distinct</Text>
      </Text>
      <Text style={styles.mapHint}>{hint}</Text>
      <View style={styles.valueMapCard}>
        {visible.map((entry, i) => {
          const target = targetLabel(entry.value);
          return (
            <TouchableOpacity
              key={entry.value}
              style={[styles.valueRow, i > 0 && styles.previewRowBorder]}
              onPress={() => onPick(entry.value)}
              accessibilityRole="button"
              accessibilityLabel={`Map ${entry.value}`}
            >
              <View style={styles.valueRowText}>
                <Text style={styles.valueRowRaw} numberOfLines={1}>{entry.value}</Text>
                <Text style={styles.valueRowCount}>{entry.count} row{entry.count === 1 ? '' : 's'}</Text>
              </View>
              <Text
                style={[
                  styles.valueRowTarget,
                  target ? styles.valueRowTargetSet : (unmatched(entry.value) && styles.valueRowTargetWarn),
                ]}
                numberOfLines={1}
              >
                {target ?? (unmatched(entry.value) ? 'Not matched' : 'Auto')}
              </Text>
            </TouchableOpacity>
          );
        })}
        {entries.length > 30 && !expanded && (
          <TouchableOpacity style={styles.previewExpandBtn} onPress={() => setExpanded(true)}>
            <Text style={styles.previewExpandText}>Show all {entries.length} values</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// One choice in the map sheets, styled like the app's category chips:
// neutral pill, optional category glyph or icon, accent + check when chosen.
function MapChip({ label, glyph, icon, selected = false, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const ink = selected ? colors.accent.primary : undefined;
  return (
    <TouchableOpacity
      style={[styles.chip, styles.mapChip, selected && styles.chipActive]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
    >
      {glyph ? <CategoryIcon category={glyph} size={14} bare color={ink} /> : null}
      {icon ? <AppIcon name={icon} size={14} color={ink ?? colors.text.secondary} strokeWidth={2.2} /> : null}
      <Text style={[styles.mapChipText, selected && styles.chipTextActive]} numberOfLines={1}>{label}</Text>
      {selected ? <AppIcon name="check" size={14} color={colors.accent.primary} strokeWidth={2.6} /> : null}
    </TouchableOpacity>
  );
}

// Target picker for one distinct value. `groups` is [{ label, items:[{ id,
// label, emoji?, color? }] }]; `currentId` highlights the active choice, and
// "Auto" clears the override (onSelect(null)). `target` = { kind, value } or
// null, which alone controls visibility.
function ValueMapModal({ target, groups, currentId, createGroups, existingAccountLabels = [], onCreate, onClose, onSelect }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const visible = target != null;
  // The new account's name. Starts as the CSV value, which the user can change.
  const [newName, setNewName] = useState('');
  const [newGroupId, setNewGroupId] = useState(null);
  const [query, setQuery] = useState('');
  useEffect(() => {
    setNewName(target?.value ?? '');
    setNewGroupId(null);
    setQuery('');
  }, [target?.value]);
  // Long lists (categories, accounts) get a search box, like the app's
  // category picker; short ones (type, "do this") don't need it.
  const itemCount = groups.reduce((n, g) => n + g.items.length, 0);
  const searchable = itemCount > 12;
  const q = query.trim().toLowerCase();
  const shownGroups = q
    ? groups
      .map((g) => ({ ...g, items: g.items.filter((it) => String(it.label).toLowerCase().includes(q)) }))
      .filter((g) => g.items.length > 0)
    : groups;
  const groupId = newGroupId ?? createGroups?.[0]?.id ?? null;
  const trimmedName = newName.trim();
  const nameTaken = existingAccountLabels.some((l) => l.trim().toLowerCase() === trimmedName.toLowerCase());
  const nameProblem = !trimmedName
    ? 'Enter a name for the new account.'
    : nameTaken
      ? `An account named "${trimmedName}" already exists. Map to it instead.`
      : null;
  const subtitle = {
    type: 'Rows with this value import as the type you pick.',
    category: 'Rows with this value use the category you pick.',
    subcategory: 'Rows with this value use the sub-category you pick.',
    account: 'Rows with this value import to the account you pick.',
    target: 'Money sent here is not to one of your accounts. Pay a loan, map it to an account, or choose what to do.',
  }[target?.kind];

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.mapSheet, { paddingBottom: Math.max(18, insets.bottom + 10) }]}>
          <View style={styles.mapSheetHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.mapSheetTitle}>Map "{target?.value ?? ''}"</Text>
              <Text style={styles.mapSheetSubtitle}>{subtitle}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <AppIcon name="x" size={20} color={colors.text.muted} strokeWidth={2.3} />
            </TouchableOpacity>
          </View>

          {searchable ? (
            <View style={styles.mapSheetSearch}>
              <AppIcon name="search" size={16} color={colors.text.muted} strokeWidth={2} />
              <TextInput
                style={styles.mapSheetSearchInput}
                value={query}
                onChangeText={setQuery}
                placeholder={target?.kind === 'category' ? 'Search categories' : 'Search'}
                placeholderTextColor={colors.text.muted}
                autoCorrect={false}
                returnKeyType="search"
              />
            </View>
          ) : null}

          <ScrollView style={styles.mapSheetList} keyboardShouldPersistTaps="handled">
            <View style={styles.mapSheetGroup}>
              <View style={styles.chipRow}>
                <MapChip
                  label="Auto (match by name)"
                  icon="zap"
                  selected={!currentId}
                  onPress={() => onSelect(null)}
                />
              </View>
            </View>
            {createGroups?.length > 0 && (
              // Creating an account means a name and the group it goes in.
              <View style={styles.mapSheetGroup}>
                <Text style={styles.mapSheetGroupLabel}>NEW ACCOUNT NAME</Text>
                <TextInput
                  style={styles.newAccountInput}
                  value={newName}
                  onChangeText={setNewName}
                  placeholder="e.g. HDFC Savings"
                  placeholderTextColor={colors.text.muted}
                  autoCapitalize="words"
                  autoCorrect={false}
                  accessibilityLabel="New account name"
                />
                {nameProblem ? (
                  <Text style={styles.newAccountHint}>{nameProblem}</Text>
                ) : null}
                <Text style={styles.mapSheetGroupLabel}>ACCOUNT GROUP</Text>
                <View style={styles.chipRow}>
                  {createGroups.map((g) => {
                    const active = groupId === g.id;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setNewGroupId(g.id)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{g?.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <AppButton
                  label="Add account"
                  onPress={() => onCreate(groupId, trimmedName)}
                  disabled={!!nameProblem || !groupId}
                />
              </View>
            )}
            {shownGroups.map((group) => (
              <View key={group.label} style={styles.mapSheetGroup}>
                <Text style={styles.mapSheetGroupLabel}>{group.label.toUpperCase()}</Text>
                <View style={styles.chipRow}>
                  {group.items.map((item) => (
                    <MapChip
                      key={item.id}
                      label={item.label}
                      glyph={item.glyph}
                      selected={currentId === item.id}
                      onPress={() => onSelect(item.id)}
                    />
                  ))}
                </View>
              </View>
            ))}
            {q && shownGroups.length === 0 ? (
              <Text style={styles.mapSheetEmpty}>No match for "{query.trim()}".</Text>
            ) : null}
          </ScrollView>
        </View>
      </View>
      </KeyboardSafeView>
    </Modal>
  );
}

// Step 4's fallback picker for Transfer imports: two account chip-rows
// (From / To) in place of the category-fallback UI the other types use —
// a transfer has no category. Warns inline if both land on the same
// account, since that row would just be skipped (see parseTransfers'
// "From and To accounts must be different" check).
// Accounts as chips under their group headings, like the transaction form.
// `warnId` outlines a chip in amber (From and To set to the same account).
function AccountChips({ accounts, groups, selectedId, onSelect, warnId = null, footer = null }) {
  const styles = useThemedStyles(makeStyles);
  if (accounts.length === 0) {
    return <Text style={styles.fbWarn}>No accounts yet. Add one in Menu → Accounts.</Text>;
  }
  const known = new Set(groups.map((g) => g.id));
  const sections = [
    ...groups.map((g) => ({ id: g.id, label: g.label, items: accounts.filter((a) => a.groupId === g.id) })),
    { id: '__none', label: 'Ungrouped', items: accounts.filter((a) => !known.has(a.groupId)) },
  ].filter((sec) => sec.items.length > 0);
  return (
    <View style={styles.fbGroups}>
      {sections.map((sec) => (
        <View key={sec.id}>
          {sections.length > 1 ? <Text style={styles.fbGroupLabel}>{sec.label}</Text> : null}
          <View style={styles.chipRow}>
            {sec.items.map((a) => {
              const active = selectedId === a.id;
              return (
                <TouchableOpacity
                  key={a.id}
                  style={[styles.chip, active && styles.chipActive, warnId === a.id && styles.chipWarn]}
                  onPress={() => onSelect(a.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{a.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ))}
      {footer ? <View style={styles.chipRow}>{footer}</View> : null}
    </View>
  );
}

const makeStyles = (c) => ({
  fbCard: { paddingTop: 4, paddingBottom: 10 },
  cardRow: { gap: 12 },
  targetChoice: { maxWidth: 150, fontSize: 13, fontWeight: '700', color: c.accent.primary, textAlign: 'right' },
  fbHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  fbIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  fbTitle: { fontSize: 15, fontWeight: '800', color: c.text.primary },
  fbSub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 1 },
  fbLine: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.border.subtle },
  fbLineLabel: { fontSize: 13.5, color: c.text.secondary, width: 96 },
  fbLineValue: { flex: 1, fontSize: 14, fontWeight: '700', color: c.text.primary, textAlign: 'right' },
  fbLineWarn: { color: c.accent.warningText },
  fbEditor: { gap: 14, paddingTop: 4, borderTopWidth: 1, borderTopColor: c.border.subtle },
  fbField: { gap: 8 },
  fbGroups: { gap: 10 },
  fbGroupLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: c.text.muted, marginBottom: 6 },
  fbSwap: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  fbWarn: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: c.accent.warningText },
  chipWarn: { borderColor: c.accent.warning },
  unmatchedCard: { paddingTop: 4, paddingBottom: 8 },
  unmatchedHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10 },
  unmatchedTitle: { fontSize: 15, fontWeight: '800', color: c.text.primary },
  unmatchedCount: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent.primary + '1A', marginRight: 'auto' },
  unmatchedCountText: { fontSize: 12, fontWeight: '800', color: c.accent.primary },
  unmatchedIntro: { fontSize: 13, lineHeight: 18, color: c.text.secondary, marginTop: 4 },
  unmatchedGroup: { marginTop: 12 },
  unmatchedGroupLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', color: c.text.muted, marginBottom: 2 },
  unmatchedRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9 },
  unmatchedRowWrap: { paddingBottom: 4 },
  unmatchedActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: 42, marginBottom: 6 },
  unmatchedIcon: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  unmatchedName: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  unmatchedDetail: { fontSize: 12.5, color: c.text.secondary, marginTop: 1 },
  unmatchedBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 11, paddingVertical: 6, borderRadius: radii.pill, borderWidth: 1, borderColor: c.border.subtle },
  unmatchedBtnPrimary: { borderColor: c.accent.primary + '66', backgroundColor: c.accent.primary + '0F' },
  unmatchedBtnOff: { opacity: 0.4 },
  unmatchedBtnText: { fontSize: 12.5, fontWeight: '700', color: c.accent.primary },
  unmatchedDone: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6 },
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },

  field: { gap: 6 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    borderRadius: radii.pill,
    paddingHorizontal: 14, paddingVertical: 8,
  },
  chipActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, color: c.text.secondary, fontWeight: '600' },
  chipTextActive: { color: c.accent.primary, fontWeight: '700' },
  chipSmall: {
    paddingHorizontal: 12, paddingVertical: 6,
    maxWidth: 240,
  },
  chipSmallActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipTextSmall: { fontSize: 12.5, color: c.text.secondary, fontWeight: '600' },
  chipTextSmallActive: { color: c.accent.primary, fontWeight: '700' },

  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  warnNote: { fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText, marginTop: 8, paddingHorizontal: 4 },

  mapLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  mapHint:  { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  typeGroupTitle: { fontSize: 12.5, fontWeight: '600', color: c.text.muted, marginTop: 14, marginBottom: 6 },

  moreColumns: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 11, paddingHorizontal: 14,
    borderTopWidth: 1, borderTopColor: c.border.subtle,
  },
  moreColumnsCount: { flex: 1, textAlign: 'right', fontSize: 12.5, color: c.text.secondary },

  previewCard: { padding: 16, gap: 12 },
  previewLabel: { marginBottom: 0 },

  valueMapBlock: { marginTop: 14 },
  valueMapCount: { fontWeight: '500', color: c.text.muted },
  valueMapCard: {
    backgroundColor: c.bg.surface, borderRadius: 18,
    paddingHorizontal: 14, marginTop: 6,
    borderWidth: 1, borderColor: c.border.subtle,
  },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  valueRowText: { flex: 1, minWidth: 0 },
  valueRowRaw: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  valueRowCount: { fontSize: 11, color: c.text.secondary, marginTop: 1 },
  valueRowTarget: { fontSize: 12, fontWeight: '700', color: c.text.muted, maxWidth: '45%' },
  valueRowTargetSet: { color: c.accent.primary },
  valueRowTargetWarn: { color: c.state.warningSurfaceText },

  mappingSummary: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1,
    borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  selectTextCol: { flex: 1, minWidth: 0 },
  mappingTitle: { fontSize: 15, color: c.text.primary, fontWeight: '600' },
  mappingSub: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 1 },
  mappingAction: { fontSize: 13, color: c.accent.primary, fontWeight: '700' },

  warnBox: {
    backgroundColor: c.state.warningSurface,
    borderRadius: radii.md,
    padding: 10,
    fontSize: 12.5,
    color: c.state.warningSurfaceText,
  },

  previewExpandBtn: { paddingVertical: 10, alignItems: 'center' },
  previewExpandText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  previewRowBorder: { borderTopWidth: 1, borderTopColor: c.border.subtle },

  warnList: {
    backgroundColor: c.state.warningSurface,
    padding: 12,
    borderRadius: radii.md,
  },
  warnListTitle: { fontSize: 13, fontWeight: '700', color: c.state.warningSurfaceText },
  warnListBody:  { fontSize: 12, color: c.state.warningSurfaceText, marginTop: 4 },

  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.bg.scrim },
  mapSheet: {
    width: '100%', maxWidth: 620, alignSelf: 'center', maxHeight: '80%',
    backgroundColor: c.bg.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28,
    padding: spacing.lg, ...elevation.floating,
  },
  mapSheetHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: spacing.md },
  mapSheetTitle: { color: c.text.primary, fontSize: 18, fontWeight: '900' },
  mapSheetSubtitle: { color: c.text.secondary, fontSize: 12, marginTop: 4, lineHeight: 17 },
  mapSheetList: {},
  mapSheetGroup: { marginBottom: spacing.md },
  mapChip: { gap: 6, maxWidth: '100%', paddingHorizontal: 12 },
  mapChipText: { fontSize: 13, color: c.text.primary, fontWeight: '600', flexShrink: 1 },
  mapSheetSearch: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 42,
    borderRadius: radii.md, backgroundColor: c.bg.surfaceAlt, borderWidth: 1, borderColor: c.border.subtle,
    marginBottom: spacing.md,
  },
  mapSheetSearchInput: { flex: 1, fontSize: 14, color: c.text.primary, paddingVertical: 8 },
  mapSheetEmpty: { paddingVertical: 24, textAlign: 'center', color: c.text.muted, fontSize: 13 },
  mapSheetGroupLabel: { fontSize: 11, fontWeight: '800', color: c.text.muted, letterSpacing: 0.4, marginBottom: 6 },
  newAccountInput: {
    borderWidth: 1, borderColor: c.border.subtle, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 10,
    fontSize: 14, color: c.text.primary, marginBottom: 6,
  },
  newAccountHint: { fontSize: 12, color: c.accent.warningText, marginBottom: 8 },

  footer: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, textAlign: 'center' },
});
