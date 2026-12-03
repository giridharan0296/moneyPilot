// ----------------------------------------------------------------------------
// ImportBankStatementScreen — importer for bank account statements (CSV or
// Excel). Sibling to ImportTransactionsScreen, tuned for what bank
// statements do differently from a generic CSV:
//
//   1. Money out and money in sit in separate Debit / Credit columns, or in
//      one Amount column with a sign or a Dr/Cr column.
//   2. The file carries preamble rows above the real header (account holder,
//      statement period) and totals lines under the table.
//   3. A running Balance column lets the import prove it read every row the
//      right way round (lib/importReview.js#checkRunningBalance).
//
// Flow: pick file (sheet) → bank + account → columns (each with sample
// values) → fallback categories → preview, fix rows, Import.
//
// Debit rows become expenses and credit rows income, written in one go.
// Nothing is saved until Import, and what is saved is exactly the preview
// (lib/importReview.js#buildRecords).
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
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
  ImportSummary,
  kindColor,
} from '../components/ImportReview';
import QuickAddPickerItem from '../components/QuickAddPickerItem';
import CategorySheet from '../components/CategoryPicker';
import { CATEGORY_SHEET_ENABLED } from '../constants';
import { InfoCallout } from '../components/UiPrimitives';
import { pickFile } from '../lib/openFile';
import { IMPORT_MIME_TYPES, readImportFile } from '../lib/importFile';
import { sampleValues, sheetsWithData, tableFromRaw } from '../lib/importTables';
import {
  applyAccountCurrency,
  applyRowEdits,
  buildRecords,
  bulkEdit,
  checkRunningBalance,
  fromBankResult,
  importButtonLabel,
  summarizeEntries,
} from '../lib/importReview';
import { loadImportMappings, recallMapping, saveImportMapping } from '../lib/importMappingMemory';
import {
  BANK_PRESETS,
  amountModeOf,
  autoMapping,
  detectPreset,
  getPreset,
  parseBankStatement,
} from '../lib/parseBankStatement';
import { formatMoney } from '../lib/currency';
import { useSettings } from '../contexts/SettingsContext';
import { useEntitlements } from '../contexts/EntitlementContext';
import { showLimitAlert } from '../components/FeatureGate';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { showDialog } from '../lib/dialog';
import { useSheetPadding } from '../hooks/useSheetPadding';

// Which mapping slots the UI renders as tap-to-change rows. Amounts come
// from Debit/Credit, or from Amount (signed, or with a Dr/Cr column).
const MAP_FIELDS = [
  { key: 'dateCol',      label: 'Date',             required: true,  hint: 'Column with the transaction date' },
  { key: 'narrationCol', label: 'Description',      required: false, hint: 'Description / particulars — copied into the note' },
  { key: 'debitCol',     label: 'Debit',            required: false, hint: 'Money out — becomes an Expense' },
  { key: 'creditCol',    label: 'Credit',           required: false, hint: 'Money in — becomes Income' },
  { key: 'balanceCol',   label: 'Balance',          required: false, hint: 'Running balance — used to check every row was read the right way round' },
];
const EXTRA_FIELDS = [
  { key: 'amountCol',    label: 'Amount',           required: false, hint: 'Only when there are no Debit / Credit columns. Minus, brackets or "Dr" mean money out' },
  { key: 'drCrCol',      label: 'Dr / Cr column',   required: false, hint: 'Says Dr or Cr for each row, next to a single Amount column' },
  { key: 'refCol',       label: 'Ref / Cheque No.', required: false, hint: 'Appended to the note for later search' },
];
const EMPTY_MAPPING = {
  dateCol: null, narrationCol: null, debitCol: null, creditCol: null,
  balanceCol: null, refCol: null, amountCol: null, drCrCol: null,
};
const KINDS = ['expense', 'income'];

// Short names for the bank chips; the presets keep their full labels.
const BANK_CHIP_LABELS = { hdfc: 'HDFC', icici: 'ICICI', sbi: 'SBI', custom: 'Other' };

const IMPORT_HELP = {
  title: 'Import bank statement',
  summary: 'CSV or Excel statements from your netbanking. PDFs and scanned photos of a statement won\'t work.',
  items: [
    'The bank and columns are detected. Tap a column row to change it; each column shows the first values in your file.',
    'Debit and Credit columns, one signed Amount column, or Amount with a Dr/Cr column all work.',
    'Every row goes to the account you pick, in that account\'s currency.',
    'Rows already in that account, and rows repeated in the file, are held back as duplicates. Tap one to import it anyway.',
    'Tap any row in the preview to fix its date, amount, type, category or note, or to skip it.',
    'The app remembers your columns for the next statement with the same layout.',
  ],
};

function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!(n > 0)) return null;
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function shortDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export default function ImportBankStatementScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const themeColors = useThemeColors();
  useHeaderHelp(navigation, IMPORT_HELP);
  const { categories, accounts, baseCurrency, fxRates } = useSettings();
  const { checkFeature, recordUse } = useEntitlements();
  const { listFor, importTransactions } = useTransactions();

  // ---- File state ----
  const [file, setFile] = useState(null); // { name, size, note, kind }
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  // Sheets that have a table (one for CSV). Each keeps its raw grid so
  // the header can be found below the preamble.
  const [sheets, setSheets] = useState([]);   // [{ name, rawRows }]
  const [sheetIdx, setSheetIdx] = useState(0);
  const [fileWarnings, setFileWarnings] = useState([]);

  // ---- User selections ----
  const [presetId, setPresetId] = useState('custom');
  const [accountId, setAccountId] = useState(null);
  const [mapping, setMapping] = useState(EMPTY_MAPPING);
  const [remembered, setRemembered] = useState(false);
  const [expenseCategoryId, setExpenseCategoryId] = useState(null);
  const [incomeCategoryId,  setIncomeCategoryId]  = useState(null);
  // Fixes made in the preview, by row key (lib/importReview.js#applyRowEdits).
  const [edits, setEdits] = useState({});

  // ---- UI-only state ----
  const [openFieldKey, setOpenFieldKey] = useState(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [editKey, setEditKey] = useState(null);
  const [bulk, setBulk] = useState(null); // { mode, keys }

  const currentSheet = sheets[sheetIdx] ?? null;
  const table = useMemo(
    () => (currentSheet ? tableFromRaw(currentSheet.rawRows) : { headers: [], rows: [], firstRowNum: 2, totalsDropped: 0 }),
    [currentSheet],
  );
  const samples = useMemo(() => sampleValues(table.rows, table.headers), [table]);

  // A new sheet: detect the bank and columns, or reuse the columns the user
  // settled on last time for this exact layout.
  useEffect(() => {
    if (!currentSheet) return;
    let alive = true;
    const detected = detectPreset(currentSheet.rawRows);
    setPresetId(detected);
    setMapping(autoMapping(table.headers, getPreset(detected)));
    setRemembered(false);
    setEdits({});
    loadImportMappings().then((store) => {
      if (!alive) return;
      const hit = recallMapping(store, 'bank', table.headers);
      if (!hit) return;
      if (hit.presetId) setPresetId(hit.presetId);
      setMapping({ ...EMPTY_MAPPING, ...hit.mapping });
      setRemembered(true);
    });
    return () => { alive = false; };
  }, [currentSheet, table.headers]);

  // Default the destination account to the first one so a fresh user isn't
  // blocked. They'll usually change it.
  useEffect(() => {
    if (accounts.length > 0 && !accountId) setAccountId(accounts[0].id);
  }, [accounts, accountId]);

  // Default fallback categories to the first expense / income category.
  useEffect(() => {
    const firstExp = (categories.expense ?? [])[0];
    const firstInc = (categories.income  ?? [])[0];
    setExpenseCategoryId((prev) => prev ?? firstExp?.id ?? null);
    setIncomeCategoryId ((prev) => prev ?? firstInc?.id ?? null);
  }, [categories]);

  const selectedAccount = accounts.find((a) => a.id === accountId) ?? null;
  const accountCurrency = selectedAccount?.currency ?? baseCurrency;
  const amountMode = amountModeOf(mapping);

  // ---- Live preview: parse, then apply the user's fixes ----
  const result = useMemo(() => {
    if (table.rows.length === 0) return null;
    return parseBankStatement({
      rows: table.rows,
      mapping,
      accountId,
      fallbackExpenseCategoryId: expenseCategoryId,
      fallbackIncomeCategoryId:  incomeCategoryId,
      existingExpenses: listFor('expense'),
      existingIncome:   listFor('income'),
      firstRowNum: table.firstRowNum,
    });
  }, [table, mapping, accountId, expenseCategoryId, incomeCategoryId, listFor]);

  const reviewCtx = useMemo(() => ({
    categoriesByKind: categories,
    accounts,
    fallbackCategoryByKind: { expense: expenseCategoryId, income: incomeCategoryId },
    defaultAccountId: accountId,
  }), [categories, accounts, expenseCategoryId, incomeCategoryId, accountId]);

  const entries = useMemo(() => {
    if (!result) return [];
    const fixed = applyRowEdits(fromBankResult(result), edits, reviewCtx);
    return applyAccountCurrency(fixed, { accounts, baseCurrency, fxRates });
  }, [result, edits, reviewCtx, accounts, baseCurrency, fxRates]);
  const summary = useMemo(() => (result ? summarizeEntries(entries) : null), [result, entries]);
  const balance = useMemo(() => (result ? checkRunningBalance(result.balanceRows) : null), [result]);

  // What's still missing before anything can be imported, named plainly.
  const blocker = !accountId
    ? 'Pick which of your accounts this statement is for.'
    : !mapping.dateCol
      ? 'Map the Date column.'
      : !amountMode
        ? 'Map the Debit and Credit columns, or an Amount column.'
        : (amountMode !== 'debitCredit' || mapping.debitCol) && !expenseCategoryId
          ? 'Pick a fallback category for money out.'
          : (amountMode !== 'debitCredit' || mapping.creditCol) && !incomeCategoryId
            ? 'Pick a fallback category for money in.'
            : null;

  const reviewRows = useMemo(() => entries.map((e) => {
    const rawText = [
      e.raw?.date ? `Date ${e.raw.date}` : '',
      e.raw?.debit ? `Debit ${e.raw.debit}` : '',
      e.raw?.credit ? `Credit ${e.raw.credit}` : '',
      e.raw?.amount ? `Amount ${e.raw.amount}${e.raw.drCr ? ` ${e.raw.drCr}` : ''}` : '',
    ].filter(Boolean).join(' · ');
    const base = { key: e.key, status: e.status, rowNum: e.rowNum, reason: e.reason, raw: rawText, edited: e.edited };
    const tx = e.record;
    if (!tx) return { ...base, title: e.raw?.narration || '(no description)' };
    const isExpense = e.kind === 'expense';
    const category = (categories[e.kind] ?? []).find((c) => c.id === tx.categoryId);
    return {
      ...base,
      title: tx.note || '(no description)',
      amount: `${isExpense ? '−' : '+'}${formatMoney(tx.amount, tx.currency ?? accountCurrency)}`,
      amountColor: kindColor(themeColors, e.kind),
      detail: [
        isExpense ? 'Expense (money out)' : 'Income (money in)',
        category?.label,
        shortDate(tx.createdAt),
      ].filter(Boolean).join(' · '),
    };
  }), [entries, categories, accountCurrency, themeColors]);

  const canImport = !blocker && (summary?.ready ?? 0) > 0;

  // ---- Handlers ----

  function clearFile() {
    setFile(null);
    setSheets([]);
    setSheetIdx(0);
    setFileWarnings([]);
    setEdits({});
  }

  async function loadPicked(picked) {
    try {
      setLoading(true);
      const read = await readImportFile(picked);
      if (!read.ok) {
        showDialog(read.title, read.message);
        return;
      }
      const usable = sheetsWithData(read.sheets);
      if (usable.length === 0) {
        showDialog('No table found', 'This file has no rows with a date and an amount the app can read.');
        return;
      }
      setFile({ name: picked.name, size: picked.size ?? null, note: read.note, kind: read.kind });
      setSheets(usable);
      setSheetIdx(0);
      setFileWarnings(read.warnings);
      if (read.warnings.length) showDialog('Check this file', read.warnings.join('\n\n'));
    } catch (e) {
      showDialog('Could not read the file', e?.message ?? 'Try a CSV or Excel statement instead.');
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
      showDialog('Import failed', e.message ?? 'Could not read the file.');
    }
  }

  function choosePreset(id) {
    setPresetId(id);
    setMapping(autoMapping(table.headers, getPreset(id)));
    setRemembered(false);
    setEdits({});
  }

  function setColumnFor(fieldKey, columnName) {
    setMapping((prev) => {
      const next = { ...prev, [fieldKey]: prev[fieldKey] === columnName ? null : columnName };
      // Debit/Credit and a single Amount are two different layouts: picking
      // one clears the other so the parser never mixes them.
      if ((fieldKey === 'debitCol' || fieldKey === 'creditCol') && next[fieldKey]) {
        next.amountCol = null;
        next.drCrCol = null;
      }
      if ((fieldKey === 'amountCol' || fieldKey === 'drCrCol') && next[fieldKey]) {
        next.debitCol = null;
        next.creditCol = null;
      }
      return next;
    });
    setRemembered(false);
    setEdits({});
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

  async function handleImport() {
    if (!result || !canImport) return;

    const access = checkFeature('imports');
    if (!access.allowed) {
      showLimitAlert('imports', access);
      return;
    }

    const records = buildRecords(entries);
    const parts = [];
    if (records.expense.length) parts.push(`${records.expense.length} expense${records.expense.length === 1 ? '' : 's'} (${formatMoney(summary.byKind.expense.sum, baseCurrency)})`);
    if (records.income.length) parts.push(`${records.income.length} income (${formatMoney(summary.byKind.income.sum, baseCurrency)})`);
    const held = [
      summary.duplicates ? `${summary.duplicates} duplicate${summary.duplicates === 1 ? '' : 's'}` : null,
      summary.problems ? `${summary.problems} row${summary.problems === 1 ? '' : 's'} that need a fix` : null,
    ].filter(Boolean).join(' and ');
    const ok = await new Promise((resolve) => {
      showDialog(
        'Import bank statement?',
        `Add ${parts.join(' and ')} to ${selectedAccount?.label ?? 'this account'}.${held ? `\n\n${held} will not be imported.` : ''}`,
        [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Import', onPress: () => resolve(true) },
        ],
      );
    });
    if (!ok) return;

    setImporting(true);
    try {
      if (records.expense.length > 0) importTransactions('expense', records.expense);
      if (records.income.length > 0) importTransactions('income', records.income);
      recordUse('imports');
      saveImportMapping('bank', table.headers, mapping, { presetId });
      showDialog(
        'Imported',
        `Added ${records.expense.length} expense${records.expense.length === 1 ? '' : 's'} and ${records.income.length} income entr${records.income.length === 1 ? 'y' : 'ies'}.`,
        [{ text: 'OK', onPress: () => navigation.goBack() }],
      );
    } catch (e) {
      showDialog('Import failed', e.message ?? 'Could not save transactions.');
    } finally {
      setImporting(false);
    }
  }

  // ---- Render ----

  const hasRows = table.rows.length > 0;
  const fileMeta = [
    `${table.rows.length} rows`,
    file?.note,
    formatFileSize(file?.size),
    table.totalsDropped ? `${table.totalsDropped} totals line${table.totalsDropped === 1 ? '' : 's'} left out` : null,
  ].filter(Boolean).join(' · ');
  const editEntry = editKey ? entries.find((e) => e.key === editKey) ?? null : null;

  const fileCard = (
    <ImportFileCard
      fileName={file?.name}
      meta={fileMeta}
      loading={loading}
      loadingLabel="Reading statement…"
      onPick={handlePickFile}
      onRemove={clearFile}
      emptyTitle="Choose your statement"
      emptySub=".csv, .xlsx or .xls from your netbanking"
    />
  );

  const renderField = (field, index) => (
    <ColumnRow
      key={field.key}
      first={index === 0}
      label={field.label}
      hint={field.hint}
      required={field.required}
      headers={table.headers}
      samples={samples}
      selected={mapping[field.key]}
      open={openFieldKey === field.key}
      onToggle={() => setOpenFieldKey((prev) => (prev === field.key ? null : field.key))}
      onSelect={(col) => setColumnFor(field.key, col)}
    />
  );

  return (
    <View style={styles.screen}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
      >
        {fileCard}

        {fileWarnings.map((w) => (
          <InfoCallout key={w} tone="warning" title="Check this file" body={w} compact />
        ))}

        {sheets.length > 1 && (
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Sheet ({sheets.length} with data)</Text>
            <View style={styles.chipRow}>
              {sheets.map((s, i) => (
                <ImportChip key={s.name + i} label={`${s.name} · ${s.dataRows} rows`} active={i === sheetIdx} onPress={() => setSheetIdx(i)} />
              ))}
            </View>
          </View>
        )}

        {hasRows && (
          <>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Which bank?</Text>
              <View style={styles.chipRow}>
                {BANK_PRESETS.map((p) => (
                  <ImportChip
                    key={p.id}
                    label={BANK_CHIP_LABELS[p.id] ?? p.label}
                    active={presetId === p.id}
                    onPress={() => choosePreset(p.id)}
                  />
                ))}
              </View>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Which of your accounts is this?</Text>
              {accounts.length === 0 ? (
                <>
                  <InfoCallout
                    tone="warning"
                    title="No accounts yet"
                    body="Add an account below first. Every transaction needs one."
                  />
                  <View style={styles.chipRow}>
                    <QuickAddPickerItem kind="account" onCreated={(item) => setAccountId(item.id)} />
                  </View>
                </>
              ) : (
                <TouchableOpacity
                  style={styles.selectField}
                  onPress={() => setAccountSheetOpen(true)}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Account: ${selectedAccount?.label ?? 'none'}`}
                >
                  <Text style={styles.selectValue} numberOfLines={1}>{selectedAccount?.label ?? 'Choose an account'}</Text>
                  {accountCurrency !== baseCurrency ? <Text style={styles.small}>{accountCurrency}</Text> : null}
                  <AppIcon name="chevron-down" size={20} color={themeColors.text.muted} strokeWidth={2} />
                </TouchableOpacity>
              )}
            </View>

            <View>
              <SectionLabel>Columns</SectionLabel>
              <ImportCard>
                {MAP_FIELDS.map(renderField)}
                <TouchableOpacity
                  style={styles.moreColumns}
                  onPress={() => setMoreOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: moreOpen }}
                >
                  <Text style={styles.link}>Amount, Dr/Cr and Ref</Text>
                  <Text style={styles.moreCount}>{EXTRA_FIELDS.filter((f) => mapping[f.key]).length} of {EXTRA_FIELDS.length} mapped</Text>
                  <AppIcon name={moreOpen ? 'chevron-up' : 'chevron-down'} size={15} color={themeColors.text.muted} strokeWidth={2.2} />
                </TouchableOpacity>
                {moreOpen ? <View style={styles.divider}>{EXTRA_FIELDS.map((f, i) => renderField(f, i))}</View> : null}
              </ImportCard>
              <Text style={styles.note}>
                {amountMode === 'debitCredit' ? 'Reading money out from Debit and money in from Credit.'
                  : amountMode === 'indicator' ? 'Reading Amount, with the Dr/Cr column deciding money out or in.'
                    : amountMode === 'signed' ? 'Reading one Amount column: minus, brackets or "Dr" mean money out.'
                      : null}
                {remembered ? ' Columns remembered from your last import of this layout.' : ''}
                {result?.numberFormat === 'eu' ? ' Numbers use a decimal comma (1.234,56).' : ''}
              </Text>
            </View>

            {amountMode && (
              <View>
                <SectionLabel>Fallback categories</SectionLabel>
                <View style={styles.fallbackRow}>
                  {(amountMode !== 'debitCredit' || mapping.debitCol) && (
                    <CategoryPicker
                      label="Money out"
                      type="expense"
                      options={categories.expense ?? []}
                      selected={expenseCategoryId}
                      onSelect={setExpenseCategoryId}
                    />
                  )}
                  {(amountMode !== 'debitCredit' || mapping.creditCol) && (
                    <CategoryPicker
                      label="Money in"
                      type="income"
                      options={categories.income ?? []}
                      selected={incomeCategoryId}
                      onSelect={setIncomeCategoryId}
                    />
                  )}
                </View>
              </View>
            )}

            {blocker ? (
              <InfoCallout tone="warning" title="Before you can import" body={blocker} compact />
            ) : null}

            {result && !blocker && summary && (
              <ImportCard style={styles.previewCard}>
                <SectionLabel style={styles.previewLabel}>Preview</SectionLabel>
                <ImportSummary
                  summary={summary}
                  currency={baseCurrency}
                  kinds={KINDS}
                  balance={balance}
                  balanceCurrency={accountCurrency}
                />
                <ImportReviewList
                  rows={reviewRows}
                  startOpen={summary.problems > 0}
                  onEditRow={setEditKey}
                  onBulk={handleBulk}
                  bulkActions={['category', 'type', 'skip', 'unskip']}
                />
              </ImportCard>
            )}
          </>
        )}
      </ScrollView>

      {hasRows && (
        <ImportFooter>
          <AppButton
            label={importing ? 'Importing…' : importButtonLabel(summary)}
            onPress={handleImport}
            disabled={!canImport || importing}
          />
        </ImportFooter>
      )}

      <ImportRowEditor
        entry={editEntry}
        edit={editKey ? edits[editKey] : null}
        kinds={KINDS}
        categoriesByKind={categories}
        currency={accountCurrency}
        onSave={(patch) => saveEdit(editKey, patch)}
        onClose={() => setEditKey(null)}
      />

      <ImportBulkSheet
        mode={bulk?.mode}
        count={bulk?.keys.length ?? 0}
        kinds={KINDS}
        categoriesByKind={categories}
        onApply={(patch) => {
          setEdits((prev) => bulkEdit(prev, bulk.keys, patch));
          setBulk(null);
        }}
        onClose={() => setBulk(null)}
      />


      <Modal
        visible={accountSheetOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setAccountSheetOpen(false)}
      >
        <View style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => setAccountSheetOpen(false)} accessibilityRole="button" accessibilityLabel="Close" />
          <View style={[styles.sheet, sheetPad]}>
            <Text style={styles.sheetTitle}>Which account?</Text>
            <ScrollView style={styles.sheetList} keyboardShouldPersistTaps="handled">
              {accounts.map((a, index) => {
                const active = accountId === a.id;
                return (
                  <TouchableOpacity
                    key={a.id}
                    style={[styles.sheetRow, index > 0 && styles.divider]}
                    onPress={() => {
                      setAccountId(a.id);
                      setAccountSheetOpen(false);
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.sheetRowText, active && styles.sheetRowTextActive]} numberOfLines={1}>{a.label}</Text>
                    {a.currency && a.currency !== baseCurrency ? <Text style={styles.small}>{a.currency}</Text> : null}
                    {active ? <AppIcon name="check" size={18} color={themeColors.accent.primary} strokeWidth={2.4} /> : null}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <View style={styles.chipRow}>
              <QuickAddPickerItem
                kind="account"
                onCreated={(item) => {
                  setAccountId(item.id);
                  setAccountSheetOpen(false);
                }}
              />
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

// ---------- Sub-components -------------------------------------------------

function CategoryPicker({ label, type, options, selected, onSelect }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  if (CATEGORY_SHEET_ENABLED) {
    return (
      <View style={[styles.field, styles.fallbackField]}>
        <Text style={styles.fieldLabel}>{label}</Text>
        <CategorySheet
          type={type}
          categories={options}
          categoryId={selected}
          subCategoryId={null}
          label={null}
          showQuick={false}
          withSubs={false}
          accentColor={themeColors.accent.primary}
          onSelectCategory={onSelect}
          onSelectSub={() => {}}
          onSelectPair={() => {}}
        />
      </View>
    );
  }
  return (
    <View style={[styles.field, styles.fallbackField]}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((c) => (
          <ImportChip key={c.id} label={c.label} active={selected === c.id} onPress={() => onSelect(c.id)} />
        ))}
        <QuickAddPickerItem
          kind="category"
          type={type}
          onCreated={(item) => onSelect(item.id)}
        />
      </View>
    </View>
  );
}

// ---------- Styles ---------------------------------------------------------

const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },

  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  note: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 8, paddingHorizontal: 4 },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },

  moreColumns: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 11, paddingHorizontal: 14,
    borderTopWidth: 1, borderTopColor: c.border.subtle,
  },
  moreCount: { flex: 1, textAlign: 'right', fontSize: 12.5, color: c.text.secondary },

  selectField: {
    minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14,
    borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  selectValue: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary },

  fallbackRow: { flexDirection: 'row', gap: 10 },
  fallbackField: { flex: 1, minWidth: 0 },

  previewCard: { padding: 16, gap: 14 },
  previewLabel: { marginBottom: 0 },

  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.bg.scrim },
  sheet: {
    maxHeight: '70%', gap: 12, backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 16, paddingBottom: 24,
  },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: c.text.primary },
  sheetList: { flexGrow: 0 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 13 },
  sheetRowText: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  sheetRowTextActive: { color: c.accent.primary },
});
