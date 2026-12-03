// ----------------------------------------------------------------------------
// ImportHoldingsScreen — a 4-step wizard, all on one screen:
//
//   1) Pick broker (chips, or the full list) — narrows the column presets
//   2) Pick CSV / Excel file                 — reads rows from the file
//   3) Map columns (auto-detected + manual)  — user can override any field
//   4) Preview parsed rows, confirm to save  — pure until this step
//
// Nothing is written to storage until the user taps the confirm button —
// the flow is safely reversible. Manual column mapping is the escape
// hatch for brokers whose export format has drifted or brokers not in
// the preset list.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ScrollView,
  View,
  Text,
  TouchableOpacity,
  Modal,
  Pressable,
  TextInput,
} from 'react-native';
import { pickFile } from '../lib/openFile';

import { IMPORT_FORMATS } from '../constants';
import { csvWarnings, parseCSVRaw, reshapeWithHeaderRow } from '../lib/csv';
import { parseXLSX } from '../lib/xlsx';
import {
  parseHoldings,
  autoDetectColumns,
  combineHoldingsSheets,
  findHoldingsHeaderRow,
  scoreHoldingsHeaderRow,
  HOLDING_FIELDS,
} from '../lib/parseHoldings';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import { base64ToBytes, decodeTextBytes, describeSpreadsheetError, detectFileKind } from '../lib/importValues';
import { sampleValues } from '../lib/importTables';
import { loadImportMappings, recallMapping, saveImportMapping } from '../lib/importMappingMemory';
import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import { tileOf } from '../lib/accountIcons';
import {
  ColumnRow,
  ImportCard,
  ImportChip,
  ImportFileCard,
  ImportFooter,
  ImportRowReview,
  useHeaderHelp,
  PreviewStats,
  SectionLabel,
} from '../components/ImportParts';
import { showDialog } from '../lib/dialog';
import { useSheetPadding } from '../hooks/useSheetPadding';
import KeyboardSafeView from '../components/KeyboardSafeView';

// How many brokers sit on the chip row; the rest are in the "More" sheet.
const QUICK_BROKERS = 2;

const IMPORT_HELP = {
  title: 'Import holdings',
  summary: 'Bring in a holdings file from your broker. It needs a Symbol and a Quantity column.',
  items: [
    'Your broker\'s usual columns are detected. Tap a column row to change it.',
    'A tradebook is combined into holdings at average cost.',
    'Importing replaces that broker\'s existing holdings. Other brokers are untouched.',
    'Rows with a missing or zero price, or a value that doesn\'t match quantity × price, are marked "Check".',
    'PDF files (contract notes, CAS) can\'t be imported. Download the holdings as CSV or Excel.',
    'Nothing is saved until you tap Import.',
  ],
};

// Empty { symbol: null, quantity: null, ... } — used as the initial state
// so React doesn't have to guard against undefined-vs-null on every field.
const EMPTY_COLUMNS = Object.fromEntries(
  HOLDING_FIELDS.map((f) => [f.key, null]),
);
// Symbol, Quantity, Average price and Current price in the card; value, P&L
// and invested amount under "More columns".
const PRIMARY_FIELDS = HOLDING_FIELDS.filter((f) => f.primary);
const EXTRA_FIELDS = HOLDING_FIELDS.filter((f) => !f.primary);

export default function ImportHoldingsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const colors = useThemeColors();
  const { importFromBroker } = usePortfolio();
  const { brokers: userBrokers, baseCurrency, ensureBroker } = useSettings();

  // The chip picker only shows brokers whose CSV format we ACTUALLY know
  // how to parse — that's exactly what the BROKERS constant is for. For
  // each built-in id, prefer the user's chosen label / emoji / color (so
  // a rename via Settings → Brokers reflects here) but always keep the
  // seed's `hint` (the "where to click in the broker's UI" copy doesn't
  // change if the user renames the broker in the app). Custom user
  // brokers are intentionally excluded — we have no column preset for
  // them, so they'd only work in the manual-mapping fallback anyway.
  const brokerChoices = useMemo(() => {
    const byId = new Map((userBrokers ?? []).map((b) => [b.id, b]));
    return IMPORT_FORMATS.map((seed) => {
      const custom = byId.get(seed.id);
      return {
        id:    seed.id,
        label: custom?.label ?? seed.label,
        emoji: custom?.emoji ?? seed.emoji,
        color: custom?.color ?? seed.color,
        hint:  seed.hint,
      };
    });
  }, [userBrokers]);

  const [broker, setBroker] = useState('zerodha');
  const [fileName, setFileName] = useState(null);
  // Cache parsed rows so switching brokers can re-parse without
  // forcing the user to re-pick the exact same file. Users experimenting
  // with different broker mappings should be able to iterate freely.
  const [fileRows, setFileRows] = useState([]);
  const [headers, setHeaders] = useState([]);        // ordered header strings
  const [fileMeta, setFileMeta] = useState(null);
  const [firstRowNum, setFirstRowNum] = useState(2);
  const [remembered, setRemembered] = useState(false);
  const [loading, setLoading] = useState(false);
  const [brokerPickerOpen, setBrokerPickerOpen] = useState(false);
  const [brokerSearch, setBrokerSearch] = useState('');
  const [openColumn, setOpenColumn] = useState(null);
  const [moreColumnsOpen, setMoreColumnsOpen] = useState(false);
  useHeaderHelp(navigation, IMPORT_HELP);

  // User-visible column mapping. Starts as auto-detected on file pick /
  // broker change; user can override any field.
  const [columns, setColumns] = useState(EMPTY_COLUMNS);

  async function handlePickFile() {
    try {
      setLoading(true);
      const picked = await pickFile({
        mimeTypes: [
          'text/csv',
          'text/comma-separated-values',
          'application/csv',
          'text/plain',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          '*/*',
        ],
      });
      if (picked.cancelled) {
        setLoading(false);
        return;
      }

      const kind = detectFileKind(picked);
      if (kind === 'pdf') {
        showDialog('PDF files can\'t be imported', 'Download your holdings from the broker as CSV or Excel, then import that file.');
        return;
      }
      let parsed;
      let headerRow = 2;
      if (kind === 'xlsx' || kind === 'xls') {
        const base64 = await picked.readBase64();
        let sheets;
        try {
          ({ sheets } = parseXLSX(base64, {
            rawNumbers: true,
            headerScorer: scoreHoldingsHeaderRow,
          }));
        } catch (err) {
          showDialog('Could not open this file', describeSpreadsheetError(err));
          return;
        }
        parsed = combineHoldingsSheets(sheets, broker);
      } else {
        const diag = {};
        // Decode the bytes ourselves: Excel's CSV is often Windows-1252 or UTF-16.
        const raw = parseCSVRaw(decodeTextBytes(base64ToBytes(await picked.readBase64())).text, diag);
        const problems = csvWarnings(diag);
        if (problems.length) showDialog('Check this file', problems.join('\n\n'));
        const headerIdx = findHoldingsHeaderRow(raw);
        parsed = reshapeWithHeaderRow(raw, headerIdx >= 0 ? headerIdx : 0);
        // Row numbers in the review then match the file, preamble included.
        headerRow = Math.max(0, headerIdx) + 2;
      }

      if (!parsed?.rows?.length) {
        showDialog('Empty file', 'No readable holdings rows found in this file.');
        return;
      }

      const rawHeaders = parsed.headers;

      setFileName(picked.name);
      setFileRows(parsed.rows);
      setHeaders(rawHeaders);
      setFileMeta({ sheet: parsed.name ?? null });
      setFirstRowNum(headerRow);
      setColumns(autoDetectColumns(rawHeaders, broker));
      setRemembered(false);
      setOpenColumn(null);
      // Columns the user settled on last time for this exact layout.
      const store = await loadImportMappings();
      const hit = recallMapping(store, 'holdings', rawHeaders);
      if (hit && (!hit.broker || hit.broker === broker)) {
        setColumns({ ...EMPTY_COLUMNS, ...hit.mapping });
        setRemembered(true);
      }
    } catch (e) {
      showDialog('Import failed', e.message ?? 'Could not read the file.');
    } finally {
      setLoading(false);
    }
  }

  function handleBrokerChange(id) {
    setBroker(id);
    // Re-run auto-detect against the new broker's preset while keeping
    // the same file loaded. If the user had manual overrides, they're
    // discarded — which is the correct behaviour because a Zerodha
    // "Qty." override doesn't necessarily map cleanly to Groww semantics.
    if (headers.length > 0) {
      setColumns(autoDetectColumns(headers, id));
      setOpenColumn(null);
    }
  }

  function setColumnFor(fieldKey, headerName) {
    setColumns((prev) => ({
      ...prev,
      // Tapping the same column again clears it (matches transaction
      // importer's UX).
      [fieldKey]: prev[fieldKey] === headerName ? null : headerName,
    }));
  }

  const renderColumnRow = (field, index) => (
    <ColumnRow
      key={field.key}
      first={index === 0 && field.primary}
      label={field.label}
      hint={field.hint}
      required={field.required}
      headers={headers}
      samples={samples}
      selected={columns[field.key]}
      open={openColumn === field.key}
      onToggle={() => setOpenColumn((prev) => (prev === field.key ? null : field.key))}
      onSelect={(col) => setColumnFor(field.key, col)}
    />
  );

  // Live preview: re-parse on every mapping / broker change so the user
  // sees the effect immediately. Cheap because the file is a few KB.
  const result = useMemo(() => {
    if (fileRows.length === 0) return null;
    return parseHoldings({ rows: fileRows, broker, columns, firstRowNum });
  }, [fileRows, broker, columns, firstRowNum]);
  const samples = useMemo(() => sampleValues(fileRows, headers), [fileRows, headers]);

  // Every row for the row review: each holding with all its figures, or why
  // the row is left out with the file's own cells.
  const reviewRows = useMemo(() => (result?.rowPreviews ?? []).map((row, index) => {
    const base = { key: `${row.rowNum ?? 'h'}-${index}`, status: row.status, rowNum: row.rowNum, reason: row.reason };
    const h = row.holding;
    if (!h) {
      const raw = [
        row.raw?.symbol ? `Symbol ${row.raw.symbol}` : '',
        `Quantity ${row.raw?.quantity?.trim() || '(blank)'}`,
        row.raw?.side ? `Side ${row.raw.side}` : '',
        row.raw?.price ? `Price ${row.raw.price}` : '',
      ].filter(Boolean).join(' · ');
      return { ...base, title: row.raw?.symbol || '(no symbol)', raw };
    }
    const money = (n) => formatMoneyCurrency(n, baseCurrency);
    const warnings = row.warnings ?? [];
    return {
      ...base,
      // A holding that imports but should be looked at (no price, values
      // that don't add up) is listed as "Needs a look" with the reason.
      status: warnings.length ? 'problem' : row.status,
      reason: warnings.join(' ') || row.reason,
      title: h.symbol,
      amount: money(h.currentValue),
      detail: [
        `Qty ${Number(h.quantity.toFixed(4))}`,
        `Avg ${money(h.avgCost)}`,
        `Invested ${money(h.investedValue)}`,
        `P&L ${h.pnl >= 0 ? '+' : '−'}${money(Math.abs(h.pnl))}`,
        h.isin ? `ISIN ${h.isin}` : '',
      ].filter(Boolean).join(' · '),
    };
  }), [result, baseCurrency]);
  const fileNotes = (result?.errors ?? []).filter((e) => !/^Row \d+/.test(e));

  const ready =
    result?.ok &&
    columns.symbol && columns.quantity &&
    (result?.holdings?.length ?? 0) > 0;

  const selectedBroker = brokerChoices.find((choice) => choice.id === broker);
  const filteredBrokers = brokerChoices.filter((choice) =>
    `${choice.label} ${choice.id}`.toLowerCase().includes(brokerSearch.trim().toLowerCase()),
  );

  function handleConfirm() {
    if (!ready) return;
    importFromBroker(broker, result.holdings);
    saveImportMapping('holdings', headers, columns, { broker });
    // A broker that isn't in the list yet joins it, so its holdings have a name.
    if (broker !== 'generic') ensureBroker(IMPORT_FORMATS.find((format) => format.id === broker));
    showDialog(
      'Imported',
      `${result.holdings.length} holdings imported from ${labelFor(broker, brokerChoices)}.`,
      [{ text: 'OK', onPress: () => navigation.goBack() }],
    );
  }

  const brokerHint = selectedBroker?.hint;
  // The first few brokers, plus the selected one if it came from the sheet.
  const quickBrokers = brokerChoices.slice(0, QUICK_BROKERS);
  if (selectedBroker && !quickBrokers.some((choice) => choice.id === broker)) quickBrokers.push(selectedBroker);
  const fileDetail = [
    'Holdings file',
    `${fileRows.length} rows`,
    fileMeta?.sheet ?? null,
    remembered ? 'columns remembered' : null,
  ].filter(Boolean).join(' · ');

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Broker</Text>
          <View style={styles.chipRow}>
            {quickBrokers.map((choice) => (
              <ImportChip
                key={choice.id}
                label={choice.label}
                active={choice.id === broker}
                onPress={() => handleBrokerChange(choice.id)}
              />
            ))}
            {brokerChoices.length > quickBrokers.length && (
              <ImportChip label="+ More brokers" onPress={() => setBrokerPickerOpen(true)} />
            )}
          </View>
          {brokerHint ? <Text style={styles.small}>{brokerHint}</Text> : null}
        </View>

        <ImportFileCard
          fileName={fileName}
          meta={fileDetail}
          loading={loading}
          onPick={handlePickFile}
          emptyTitle="Choose a holdings file"
          emptySub=".csv, .xlsx or .xls with Symbol and Quantity columns"
        />

        {headers.length > 0 && (
          <View>
            <SectionLabel>Map columns</SectionLabel>
            <ImportCard>
              {PRIMARY_FIELDS.map(renderColumnRow)}
              <TouchableOpacity
                style={styles.moreColumns}
                onPress={() => setMoreColumnsOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: moreColumnsOpen }}
              >
                <Text style={styles.link}>More columns</Text>
                <Text style={styles.moreColumnsCount}>
                  {EXTRA_FIELDS.filter((f) => columns[f.key]).length} of {EXTRA_FIELDS.length} mapped
                </Text>
                <AppIcon name={moreColumnsOpen ? 'chevron-up' : 'chevron-down'} size={15} color={colors.text.muted} strokeWidth={2.2} />
              </TouchableOpacity>
              {moreColumnsOpen && (
                <View style={styles.moreColumnsList}>{EXTRA_FIELDS.map(renderColumnRow)}</View>
              )}
            </ImportCard>
          </View>
        )}

        {result && (
          <ImportCard style={styles.previewCard}>
            <SectionLabel style={styles.previewLabel}>Preview and import</SectionLabel>
            {result.ok ? (
              <PreviewStats
                columns={2}
                items={[
                  { label: 'Holdings', value: String(result.holdings.length) },
                  { label: 'Invested value', value: formatMoneyCurrency(result.totalCost ?? 0, baseCurrency) },
                  { label: 'Current value', value: formatMoneyCurrency(result.totalValue, baseCurrency) },
                  {
                    label: 'Total P&L',
                    value: `${result.totalPnL >= 0 ? '+' : ''}${formatMoneyCurrency(result.totalPnL, baseCurrency)}`,
                    color: result.totalPnL >= 0 ? colors.accent.income : colors.accent.expense,
                  },
                ]}
              />
            ) : (
              <View>
                <Text style={styles.errorTitle}>Nothing to import</Text>
                <Text style={styles.small}>
                  No usable rows found. Check that Symbol and Quantity columns
                  are correctly mapped above.
                </Text>
              </View>
            )}

            {result.ok && result.flagged > 0 && (
              <Text style={styles.small}>
                {result.flagged} holding{result.flagged === 1 ? '' : 's'} will import but need a look (missing price, or values that don't add up). See "Needs a look" below.
              </Text>
            )}

            {result.format === 'tradebook' && (
              <Text style={styles.small}>
                Read as a tradebook: {result.tradeCount} trades combined into {result.holdings.length} holdings at average cost. Values show cost until prices update.
              </Text>
            )}

            {/* Messages not tied to one row, e.g. a tradebook sale with no
                earlier buy. Row problems are in the row review below. */}
            {fileNotes.length > 0 && (
              <View style={styles.errorList}>
                {fileNotes.map((note) => (
                  <Text key={note} style={styles.errorListItem}>• {note}</Text>
                ))}
              </View>
            )}

            <ImportRowReview rows={reviewRows} noun={result.format === 'tradebook' ? 'holdings and trades' : 'rows'} />

            <View style={styles.warningRow}>
              <AppIcon name="alert-triangle" size={16} color={colors.state.warningSurfaceText} strokeWidth={2} />
              <Text style={styles.warning}>
                This will replace any existing {labelFor(broker, brokerChoices)} holdings.
                Other brokers' holdings are untouched.
              </Text>
            </View>
          </ImportCard>
        )}

      </ScrollView>

      {result?.ok && (
        <ImportFooter>
          <AppButton
            label={`Import ${result.holdings.length} holding${result.holdings.length === 1 ? '' : 's'}`}
            onPress={handleConfirm}
            disabled={!ready}
          />
        </ImportFooter>
      )}

      <Modal
        visible={brokerPickerOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setBrokerPickerOpen(false)}
      >
        <KeyboardSafeView withHeader={false}>
        <View style={styles.modalRoot}>
          <Pressable style={styles.modalBackdrop} onPress={() => setBrokerPickerOpen(false)} accessibilityRole="button" accessibilityLabel="Close" />
          <View style={[styles.brokerSheet, sheetPad]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>Select broker</Text>
            <View style={styles.searchField}>
              <AppIcon name="search" size={17} color={colors.text.secondary} strokeWidth={2} />
              <TextInput
                value={brokerSearch}
                onChangeText={setBrokerSearch}
                placeholder="Search brokers"
                placeholderTextColor={colors.text.muted}
                style={styles.searchInput}
                autoCapitalize="none"
              />
            </View>
            <ScrollView style={styles.brokerList} keyboardShouldPersistTaps="handled">
              {filteredBrokers.map((choice) => {
                const active = choice.id === broker;
                return (
                  <TouchableOpacity
                    key={choice.id}
                    style={[styles.brokerOption, active && styles.brokerOptionActive]}
                    onPress={() => {
                      handleBrokerChange(choice.id);
                      setBrokerPickerOpen(false);
                      setBrokerSearch('');
                    }}
                  >
                    <CategoryIcon category={tileOf(choice)} size={32} />
                    <Text style={[styles.brokerOptionLabel, active && styles.brokerOptionLabelActive]}>
                      {choice.label}
                    </Text>
                    {active && <AppIcon name="check" size={17} color={colors.accent.primary} strokeWidth={2.4} />}
                  </TouchableOpacity>
                );
              })}
              {filteredBrokers.length === 0 && (
                <View style={styles.brokerEmpty}>
                  <Text style={styles.brokerEmptyText}>No matching broker</Text>
                </View>
              )}
            </ScrollView>
          </View>
        </View>
        </KeyboardSafeView>
      </Modal>
    </View>
  );
}

// ---------- Small helpers ---------------------------------------------------

// Resolve a broker id to a display label. `list` is the array we're
// picking from (the current build's `brokerChoices` — a merge of the
// BROKERS seed with any user renames). Falls back to the raw id if the
// broker isn't in the list (defence against stale ids in a historical
// import).
function labelFor(brokerId, list) {
  return list.find((b) => b.id === brokerId)?.label ?? brokerId;
}

const makeStyles = (c) => ({
  screen:    { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },

  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  moreColumns: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 11, paddingHorizontal: 14,
    borderTopWidth: 1, borderTopColor: c.border.subtle,
  },
  moreColumnsCount: { flex: 1, textAlign: 'right', fontSize: 12.5, color: c.text.secondary },
  moreColumnsList: { borderTopWidth: 1, borderTopColor: c.border.subtle },

  previewCard: { padding: 16, gap: 12 },
  previewLabel: { marginBottom: 0 },

  errorTitle: { fontSize: 15, fontWeight: '600', color: c.state.errorText, marginBottom: 2 },
  errorList: { backgroundColor: c.state.warningSurface, padding: 12, borderRadius: 14 },
  errorListItem:  { fontSize: 12.5, color: c.state.warningSurfaceText, marginTop: 2 },

  warningRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  warning: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.text.secondary },

  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  modalBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.bg.scrim },
  brokerSheet: {
    maxHeight: '78%', backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.strong, alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: c.text.primary, marginBottom: 12 },
  searchField: {
    minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 14, borderRadius: 14, borderWidth: 1,
    borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  searchInput: { flex: 1, color: c.text.primary, fontSize: 15 },
  brokerList: { marginTop: 10 },
  brokerOption: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingVertical: 12, borderRadius: 14 },
  brokerOptionActive: { backgroundColor: c.accent.primarySoft },
  brokerOptionLabel: { flex: 1, fontSize: 15, color: c.text.primary, fontWeight: '600' },
  brokerOptionLabelActive: { color: c.accent.primary, fontWeight: '700' },
  brokerEmpty: { paddingVertical: 28, alignItems: 'center' },
  brokerEmptyText: { fontSize: 13, color: c.text.muted },
});
