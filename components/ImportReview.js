// ----------------------------------------------------------------------------
// ImportReview — the preview-and-fix step shared by the bank-statement and
// transaction importers (lib/importReview.js holds the logic):
//
//   <ImportSummary>     what will happen: counts, money in / out per type,
//                       date range, balance check
//   <ImportReviewList>  every row with its status and reason; tap a row to
//                       fix it, or select several to set category / type /
//                       skip in one go
//   <ImportRowEditor>   the fix-a-row sheet (date, amount, type, category,
//                       account, note, skip, import anyway)
//   <ImportBulkSheet>   set type or category for the selected rows
//
// Presentational: the screens own the edits and re-run the review on every
// change, so each fix is validated immediately.
// ----------------------------------------------------------------------------

import { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import CalculatorField from './CalculatorField';
import CategoryPicker from './CategoryPicker';
import DateTimeField from './DateTimeField';
import { ImportCard, ImportChip, PreviewStats } from './ImportParts';
import SegmentedControl from './SegmentedControl';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoney, currencyMeta } from '../lib/currency';
import { parseDate } from '../lib/parseTransactions';
import { useSheetPadding } from '../hooks/useSheetPadding';

const KIND_LABEL = { expense: 'Expense', income: 'Income', investment: 'Investment', transfer: 'Transfer', loan: 'Loan repayment' };
const KIND_NOUN = { expense: 'Money out', income: 'Money in', investment: 'Invested', transfer: 'Transfers', loan: 'Loan repayments' };
const STATUS_LABEL = { ready: 'Ready', problem: 'Needs a fix', duplicate: 'Duplicate', skipped: 'Skipped' };
const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'problem', label: 'Needs a fix' },
  { id: 'duplicate', label: 'Duplicates' },
  { id: 'look', label: 'Check' },
  { id: 'ready', label: 'Ready' },
  { id: 'skipped', label: 'Skipped' },
];
const CAP = 40;

export function kindColor(colors, kind) {
  return {
    expense: colors.accent.expense,
    income: colors.accent.income,
    investment: colors.accent.investment,
    transfer: colors.accent.transfer,
    loan: colors.accent.transfer,
  }[kind] ?? colors.text.primary;
}

function shortDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

// ---------- Summary -----------------------------------------------------------

/**
 * `summary` from lib/importReview.js#summarizeEntries. `balance` (optional)
 * from #checkRunningBalance. `kinds` limits the money lines shown.
 */
export function ImportSummary({ summary, currency, kinds = ['expense', 'income', 'investment', 'transfer'], balance = null, balanceCurrency }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  if (!summary) return null;
  const money = (n) => formatMoney(n, currency);
  const lines = kinds.filter((k) => summary.byKind[k]?.count > 0);
  return (
    <View style={styles.summary}>
      <PreviewStats
        columns={2}
        items={[
          { label: 'Rows in file', value: String(summary.total) },
          { label: 'Ready to import', value: String(summary.ready), color: colors.accent.income },
          { label: 'Need a fix', value: String(summary.problems), color: summary.problems ? colors.state.warningSurfaceText : undefined },
          { label: 'Duplicates · skipped', value: `${summary.duplicates} · ${summary.skipped}` },
        ]}
      />
      {lines.length > 0 ? (
        <View style={styles.moneyBox}>
          {lines.map((k) => (
            <View key={k} style={styles.moneyRow}>
              <View style={[styles.dot, { backgroundColor: kindColor(colors, k) }]} />
              <Text style={styles.moneyLabel}>
                {KIND_NOUN[k]} · {summary.byKind[k].count} {summary.byKind[k].count === 1 ? 'entry' : 'entries'}
              </Text>
              <Text style={[styles.moneyValue, { color: kindColor(colors, k) }]}>
                {k === 'expense' || k === 'investment' || k === 'loan' ? '−' : k === 'income' ? '+' : ''}{money(summary.byKind[k].sum)}
              </Text>
            </View>
          ))}
          {summary.dateFrom ? (
            <Text style={styles.small}>
              {shortDate(summary.dateFrom)} to {shortDate(summary.dateTo)}
            </Text>
          ) : null}
          {summary.foreignCurrencies?.length ? (
            <Text style={styles.small}>
              Totals in {currency}. {summary.foreignCurrencies.join(', ')} rows are converted at your saved rates.
            </Text>
          ) : null}
        </View>
      ) : null}
      {balance && balance.ok != null ? (
        <View style={[styles.balanceRow, { backgroundColor: balance.ok ? colors.state.successSurface : colors.state.warningSurface }]}>
          <AppIcon
            name={balance.ok ? 'check' : 'alert-triangle'}
            size={16}
            color={balance.ok ? colors.accent.income : colors.state.warningSurfaceText}
            strokeWidth={2.2}
          />
          <Text style={[styles.balanceText, { color: balance.ok ? colors.text.primary : colors.state.warningSurfaceText }]}>
            {balance.ok
              ? `Balance checks out: ${formatMoney(balance.opening, balanceCurrency ?? currency)} + money in − money out = ${formatMoney(balance.closing, balanceCurrency ?? currency)}.`
              : `The running balance doesn't add up at row${balance.mismatches.length === 1 ? '' : 's'} ${balance.mismatches.slice(0, 5).join(', ')}${balance.mismatches.length > 5 ? '…' : ''}. A row may be missing or read the wrong way round. Check them before importing.`}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

// ---------- Row list ----------------------------------------------------------

/**
 * `rows`: [{ key, status, rowNum, title, amount, amountColor, detail, reason,
 * raw, look, edited }] — `look` marks a ready row worth checking (a fallback
 * was used). `onEditRow(key)` opens the editor; `onBulk(action, keys)` with
 * action 'category' | 'type' | 'skip' | 'unskip'.
 */
export function ImportReviewList({ rows, onEditRow, onBulk, bulkActions = ['category', 'type', 'skip'], startOpen = false }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [open, setOpen] = useState(startOpen);
  const [filter, setFilter] = useState(startOpen ? 'problem' : 'all');
  const [showAll, setShowAll] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());

  useEffect(() => { if (startOpen) setOpen(true); }, [startOpen]);

  const counts = useMemo(() => {
    const c = { all: rows?.length ?? 0, look: 0 };
    for (const r of rows ?? []) {
      c[r.status] = (c[r.status] ?? 0) + 1;
      if (r.look && r.status === 'ready') c.look += 1;
    }
    return c;
  }, [rows]);
  // A filter that emptied (its rows were all fixed) falls back to All.
  useEffect(() => {
    if (filter !== 'all' && !counts[filter]) setFilter('all');
  }, [counts, filter]);

  if (!rows?.length) return null;
  const filtered = filter === 'all'
    ? rows
    : rows.filter((r) => (filter === 'look' ? r.look && r.status === 'ready' : r.status === filter));
  const visible = showAll ? filtered : filtered.slice(0, CAP);
  const notImported = rows.length - (counts.ready ?? 0);
  const tone = {
    ready: { bg: colors.state.successSurface, fg: colors.accent.income },
    problem: { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText },
    duplicate: { bg: colors.state.infoSurface, fg: colors.accent.transfer },
    skipped: { bg: colors.bg.canvas, fg: colors.text.secondary },
  };
  const toggle = (key) => setSelected((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const finishBulk = (action) => {
    onBulk?.(action, [...selected]);
    if (action === 'skip' || action === 'unskip') {
      setSelected(new Set());
      setSelecting(false);
    }
  };

  return (
    <View style={styles.reviewWrap}>
      <View style={styles.reviewHeadRow}>
        <TouchableOpacity onPress={() => setOpen((v) => !v)} hitSlop={8} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.flex}>
          <Text style={styles.link}>
            {open ? 'Hide rows' : `Review ${rows.length} rows${notImported > 0 ? ` · ${notImported} not imported` : ''}`}
          </Text>
        </TouchableOpacity>
        {open && onBulk ? (
          <TouchableOpacity
            onPress={() => { setSelecting((v) => !v); setSelected(new Set()); }}
            hitSlop={8}
            accessibilityRole="button"
          >
            <Text style={styles.link}>{selecting ? 'Done' : 'Select'}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      {open ? (
        <>
          <View style={styles.chipRow}>
            {FILTERS.filter((f) => f.id === 'all' || counts[f.id]).map((f) => (
              <ImportChip
                key={f.id}
                label={`${f.label} (${counts[f.id] ?? 0})`}
                active={filter === f.id}
                onPress={() => { setFilter(f.id); setShowAll(false); }}
              />
            ))}
          </View>

          {selecting ? (
            <View style={styles.bulkBar}>
              <Text style={styles.small}>{selected.size} selected</Text>
              <TouchableOpacity onPress={() => setSelected(new Set(filtered.map((r) => r.key)))} hitSlop={6}>
                <Text style={styles.link}>All {filtered.length}</Text>
              </TouchableOpacity>
              <View style={styles.flex} />
              {bulkActions.map((a) => (
                <ImportChip
                  key={a}
                  label={{ category: 'Category', type: 'Type', skip: 'Skip', unskip: 'Unskip' }[a]}
                  disabled={selected.size === 0}
                  onPress={() => finishBulk(a)}
                />
              ))}
            </View>
          ) : (
            <Text style={styles.small}>Tap a row to fix its date, amount, type, category or note, or to skip it.</Text>
          )}

          <View style={[styles.card, styles.reviewList]}>
            {visible.length === 0 ? <Text style={[styles.small, styles.pad]}>No rows in this filter.</Text> : null}
            {visible.map((row, index) => {
              const t = tone[row.status] ?? tone.skipped;
              const isSel = selected.has(row.key);
              return (
                <TouchableOpacity
                  key={row.key}
                  style={[styles.reviewRow, index > 0 && styles.divider, isSel && { backgroundColor: colors.accent.primarySoft }]}
                  onPress={() => (selecting ? toggle(row.key) : onEditRow?.(row.key))}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Row ${row.rowNum}, ${STATUS_LABEL[row.status] ?? row.status}${row.reason ? `, ${row.reason}` : ''}`}
                >
                  <View style={styles.reviewHead}>
                    {selecting ? (
                      <View style={[styles.check, isSel && { backgroundColor: colors.accent.primary, borderColor: colors.accent.primary }]}>
                        {isSel ? <AppIcon name="check" size={12} color={colors.text.inverse} strokeWidth={3} /> : null}
                      </View>
                    ) : null}
                    <View style={[styles.badge, { backgroundColor: t.bg }]}>
                      <Text style={[styles.badgeText, { color: t.fg }]}>{STATUS_LABEL[row.status] ?? row.status}</Text>
                    </View>
                    {row.edited ? <Text style={styles.edited}>Edited</Text> : null}
                    {row.rowNum != null ? <Text style={styles.small}>Row {row.rowNum}</Text> : null}
                    <View style={styles.flex} />
                    {row.amount ? (
                      <Text style={[styles.reviewAmount, row.amountColor ? { color: row.amountColor } : null]} numberOfLines={1}>
                        {row.amount}
                      </Text>
                    ) : null}
                  </View>
                  {row.title ? <Text style={styles.reviewTitle} numberOfLines={2}>{row.title}</Text> : null}
                  {row.detail ? <Text style={styles.small} numberOfLines={2}>{row.detail}</Text> : null}
                  {row.reason && row.status !== 'ready' ? (
                    <Text style={[styles.small, { color: t.fg }]}>{row.reason}</Text>
                  ) : null}
                  {row.look && row.status === 'ready' ? (
                    <Text style={[styles.small, { color: colors.state.warningSurfaceText }]}>{row.look}</Text>
                  ) : null}
                  {row.status !== 'ready' && row.raw ? (
                    <Text style={styles.reviewRaw} numberOfLines={2}>File: {row.raw}</Text>
                  ) : null}
                </TouchableOpacity>
              );
            })}
            {filtered.length > CAP && !showAll ? (
              <TouchableOpacity style={[styles.reviewRow, styles.divider]} onPress={() => setShowAll(true)} accessibilityRole="button">
                <Text style={styles.link}>Show all {filtered.length}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

// ---------- Fix one row --------------------------------------------------------

/**
 * `entry` from lib/importReview.js (reviewed, with edits applied); `edit` is
 * the patch saved so far for it. `onSave(patch | null)` — null clears the
 * row's edits. `kinds` are the types the row may take; `accounts` null
 * hides the account picker (a bank statement belongs to one account).
 */
export function ImportRowEditor({ entry, edit, kinds, categoriesByKind, accounts = null, currency, onSave, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const colors = useThemeColors();
  const visible = !!entry;
  const [kind, setKind] = useState('expense');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date());
  const [categoryId, setCategoryId] = useState(null);
  const [subCategoryId, setSubCategoryId] = useState(null);
  const [accountId, setAccountId] = useState(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!entry) return;
    const r = entry.record;
    setKind(entry.kind);
    setAmount(r?.amount != null ? String(r.amount) : '');
    const d = r?.createdAt ? new Date(r.createdAt) : parseDate(entry.raw?.date);
    setDate(d && !Number.isNaN(d.getTime()) ? d : new Date());
    setCategoryId(r?.categoryId ?? null);
    setSubCategoryId(r?.subCategoryId ?? null);
    setAccountId(r?.accountId ?? null);
    setNote(r?.note ?? entry.raw?.note ?? '');
    // Re-seed only when a different row opens, so a background re-render of
    // the preview never wipes what is being typed.
  }, [entry?.key, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!entry) return null;
  // Transfers and loan repayments have no category or type to change.
  const isTransfer = entry.kind === 'transfer' || entry.kind === 'loan';
  const cats = categoriesByKind?.[kind] ?? [];
  const canImportAnyway = entry.status === 'duplicate';

  function save(extra = {}) {
    const patch = {
      ...(edit ?? {}),
      amount,
      date: date.toISOString(),
      note,
      skip: false,
      ...extra,
    };
    if (!isTransfer) {
      patch.kind = kind;
      if (categoryId) {
        patch.categoryId = categoryId;
        patch.subCategoryId = subCategoryId ?? null;
      }
    }
    if (accounts && accountId) patch.accountId = accountId;
    onSave(patch);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.modalRoot} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetTitleRow}>
            <Text style={styles.sheetTitle}>Fix row {entry.rowNum}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <AppIcon name="x" size={20} color={colors.text.muted} strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
          {entry.reason && entry.status !== 'ready' ? (
            <View style={styles.reasonBox}>
              <AppIcon name="alert-triangle" size={15} color={colors.state.warningSurfaceText} strokeWidth={2} />
              <Text style={styles.reasonText}>{entry.reason}</Text>
            </View>
          ) : null}
          <ScrollView style={styles.sheetBody} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
            {entry.raw ? (
              <Text style={styles.reviewRaw}>
                File: {[entry.raw.date, entry.raw.note || entry.raw.narration, entry.raw.amount || entry.raw.debit || entry.raw.credit].filter(Boolean).join(' · ')}
              </Text>
            ) : null}

            {entry.kind === 'loan' && entry.record?.loanLabel ? (
              <View style={[styles.reasonBox, { backgroundColor: colors.accent.transfer + '14' }]}>
                <AppIcon name="loan" size={15} color={colors.accent.transfer} strokeWidth={2} />
                <Text style={[styles.reasonText, { color: colors.accent.transfer }]}>
                  Repayment of {entry.record.loanLabel}. It lowers the loan balance; a loan repayment has no category.
                </Text>
              </View>
            ) : null}

            {!isTransfer && kinds?.length > 1 ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Type</Text>
                <View style={styles.chipRow}>
                  {kinds.map((k) => (
                    <ImportChip
                      key={k}
                      label={KIND_LABEL[k]}
                      active={kind === k}
                      onPress={() => {
                        if (k === kind) return;
                        setKind(k);
                        setCategoryId(null);
                        setSubCategoryId(null);
                      }}
                    />
                  ))}
                </View>
              </View>
            ) : null}

            <CalculatorField
              label="Amount"
              value={amount}
              onChangeText={setAmount}
              prefix={currencyMeta(currency).symbol}
              placeholder="0.00"
            />
            <DateTimeField label="Date" mode="date" value={date} onChange={setDate} />

            {!isTransfer ? (
              <View style={styles.field}>
                <CategoryPicker
                  type={kind}
                  categories={cats}
                  categoryId={categoryId}
                  subCategoryId={subCategoryId}
                  label="Category"
                  showQuick={false}
                  accentColor={kindColor(colors, kind)}
                  onSelectCategory={(id) => { setCategoryId(id); setSubCategoryId(null); }}
                  onSelectSub={setSubCategoryId}
                  onSelectPair={(catId, subId) => { setCategoryId(catId); setSubCategoryId(subId ?? null); }}
                />
              </View>
            ) : null}

            {accounts?.length ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>{isTransfer ? 'From account' : 'Account'}</Text>
                <View style={styles.chipRow}>
                  {accounts.map((a) => (
                    <ImportChip key={a.id} label={a.label} active={accountId === a.id} onPress={() => setAccountId(a.id)} />
                  ))}
                </View>
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Note</Text>
              <TextInput
                style={styles.input}
                value={note}
                onChangeText={setNote}
                placeholder="Description"
                placeholderTextColor={colors.text.muted}
                multiline
              />
            </View>
          </ScrollView>

          <View style={styles.sheetActions}>
            {canImportAnyway ? (
              <AppButton label="Import anyway" variant="secondary" onPress={() => save({ importAnyway: true })} />
            ) : null}
            <AppButton label="Save changes" onPress={() => save()} />
            <View style={styles.actionRow}>
              {entry.status === 'skipped' && entry.flags?.userSkipped ? (
                <TouchableOpacity onPress={() => onSave({ ...(edit ?? {}), skip: false })} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.link}>Unskip row</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity onPress={() => onSave({ ...(edit ?? {}), skip: true })} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.link}>Skip this row</Text>
                </TouchableOpacity>
              )}
              {edit ? (
                <TouchableOpacity onPress={() => onSave(null)} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.linkMuted}>Undo my changes</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ---------- Bulk set type / category -------------------------------------------

/** `mode` 'type' | 'category'. `onApply(patch)` with { kind } or { kind, categoryId }. */
export function ImportBulkSheet({ mode, count, kinds, categoriesByKind, onApply, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const colors = useThemeColors();
  const [kind, setKind] = useState(kinds?.[0] ?? 'expense');
  useEffect(() => { if (mode) setKind(kinds?.[0] ?? 'expense'); }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mode) return null;
  const cats = categoriesByKind?.[kind] ?? [];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalRoot}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, sheetPad]}>
          <View style={styles.sheetHandle} />
          <Text style={styles.sheetTitle}>
            {mode === 'type' ? 'Set type' : 'Set category'} for {count} row{count === 1 ? '' : 's'}
          </Text>
          <ScrollView style={styles.sheetBody} contentContainerStyle={styles.sheetContent}>
            <View style={styles.chipRow}>
              {kinds.map((k) => (
                <ImportChip
                  key={k}
                  label={KIND_LABEL[k]}
                  active={kind === k}
                  onPress={() => (mode === 'type' ? onApply({ kind: k }) : setKind(k))}
                />
              ))}
            </View>
            {mode === 'category' ? (
              <View style={styles.chipRow}>
                {cats.map((c) => (
                  <ImportChip key={c.id} label={c.label} onPress={() => onApply({ kind, categoryId: c.id, subCategoryId: null })} />
                ))}
                {cats.length === 0 ? <Text style={styles.small}>No {KIND_LABEL[kind].toLowerCase()} categories yet.</Text> : null}
              </View>
            ) : (
              <Text style={styles.small}>Changing the type also moves each row to that type's fallback category.</Text>
            )}
          </ScrollView>
          <AppButton label="Cancel" variant="ghost" color={colors.text.secondary} onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

// ---------- Check before importing ------------------------------------------

/**
 * One card for everything worth a look before importing (possible
 * duplicates, dates that read two ways, signs that are ignored), instead of
 * a stack of warning boxes. Each item says what will happen in plain words
 * and carries its own control.
 *
 * items: [{ key, icon, title, body,
 *           toggle?: { label, value, onChange },
 *           segments?: { options: [{ key, label }], value, onChange },
 *           actions?: [{ label, onPress }] }]
 */
export function ImportChecks({ items }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const list = (items ?? []).filter(Boolean);
  if (list.length === 0) return null;
  return (
    <ImportCard style={styles.checksCard}>
      <View style={styles.checksHead}>
        <Text style={styles.checksTitle}>Check before importing</Text>
        <View style={styles.checksCount}>
          <Text style={styles.checksCountText}>{list.length}</Text>
        </View>
      </View>
      {list.map((item, i) => (
        <View key={item.key} style={[styles.checkRow, i > 0 && styles.checkRowBorder]}>
          <View style={styles.checkTop}>
            <View style={[styles.checkIcon, { backgroundColor: colors.accent.warning + '1F' }]}>
              <AppIcon name={item.icon} size={17} color={colors.accent.warningText} strokeWidth={2.2} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.checkTitle}>{item.title}</Text>
              {item.body ? <Text style={styles.checkBody}>{item.body}</Text> : null}
            </View>
          </View>
          {item.toggle ? (
            <View style={styles.checkToggle}>
              <Text style={styles.checkToggleLabel}>{item.toggle.label}</Text>
              <Switch
                value={item.toggle.value}
                onValueChange={item.toggle.onChange}
                trackColor={{ false: colors.bg.surfaceAlt, true: colors.accent.primary + '88' }}
                thumbColor={item.toggle.value ? colors.accent.primary : colors.bg.surface}
                accessibilityLabel={item.toggle.label}
              />
            </View>
          ) : null}
          {item.segments ? (
            <View style={styles.checkControl}>
              <SegmentedControl compact options={item.segments.options} value={item.segments.value} onChange={item.segments.onChange} />
            </View>
          ) : null}
          {item.actions?.length ? (
            <View style={styles.checkActions}>
              {item.actions.map((a) => (
                <TouchableOpacity key={a.label} onPress={a.onPress} hitSlop={8} accessibilityRole="button">
                  <Text style={styles.link}>{a.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </View>
      ))}
    </ImportCard>
  );
}

const makeStyles = (c) => ({
  checksCard: { paddingVertical: 4 },
  checksHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 10, paddingBottom: 6 },
  checksTitle: { flex: 1, fontSize: 15, fontWeight: '800', color: c.text.primary },
  checksCount: { minWidth: 22, minHeight: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accent.warning + '24' },
  checksCountText: { fontSize: 12, fontWeight: '800', color: c.accent.warningText },
  checkRow: { paddingVertical: 12, gap: 10 },
  checkRowBorder: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  checkTop: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  checkIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  checkTitle: { fontSize: 14.5, fontWeight: '700', color: c.text.primary },
  checkBody: { fontSize: 13, lineHeight: 18, color: c.text.secondary, marginTop: 2 },
  checkToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginLeft: 46 },
  checkToggleLabel: { fontSize: 13.5, fontWeight: '600', color: c.text.primary },
  checkControl: { marginLeft: 46 },
  checkActions: { flexDirection: 'row', gap: 18, marginLeft: 46, flexWrap: 'wrap' },
  flex: { flex: 1 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkMuted: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  pad: { padding: 14 },

  summary: { gap: 12 },
  moneyBox: { gap: 6 },
  moneyRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  moneyLabel: { flex: 1, fontSize: 13.5, color: c.text.primary },
  moneyValue: { fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  balanceRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 12 },
  balanceText: { flex: 1, fontSize: 12.5, lineHeight: 17 },

  reviewWrap: { gap: 10 },
  reviewHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  reviewList: { overflow: 'hidden' },
  reviewRow: { paddingVertical: 10, paddingHorizontal: 14, gap: 3 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { borderRadius: 999, paddingVertical: 2, paddingHorizontal: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  edited: { fontSize: 11, fontWeight: '700', color: c.accent.primary },
  reviewAmount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'], maxWidth: '45%' },
  reviewTitle: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  reviewRaw: { fontSize: 11.5, lineHeight: 16, color: c.text.muted },
  check: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.5, borderColor: c.border.strong ?? c.border.subtle, alignItems: 'center', justifyContent: 'center' },
  bulkBar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },

  modalRoot: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: c.bg.scrim },
  sheet: {
    maxHeight: '88%', backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28, borderTopRightRadius: 28,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 24, gap: 12,
  },
  sheetHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.strong ?? c.border.subtle, alignSelf: 'center' },
  sheetTitleRow: { flexDirection: 'row', alignItems: 'center' },
  sheetTitle: { flex: 1, fontSize: 18, fontWeight: '800', color: c.text.primary },
  sheetBody: { flexGrow: 0 },
  sheetContent: { gap: 14, paddingBottom: 4 },
  sheetActions: { gap: 10 },
  actionRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4, paddingTop: 2 },
  reasonBox: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: c.state.warningSurface, borderRadius: 12, padding: 10 },
  reasonText: { flex: 1, fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },
  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  input: {
    minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle,
    paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, color: c.text.primary, backgroundColor: c.bg.canvas,
  },
});
