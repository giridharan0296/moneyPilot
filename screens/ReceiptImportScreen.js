// ----------------------------------------------------------------------------
// ReceiptImportScreen — turn store bill photos into expenses.
//
// Up to CLIENT_BATCH_LIMIT photos per session, from the camera or the library,
// read one at a time on the device or with the user's AI provider.
//
// Nothing is saved until the user reviews the list and presses Save.
// ----------------------------------------------------------------------------

import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import { ImportChip } from '../components/ImportParts';
import { InfoCallout } from '../components/UiPrimitives';
import { showLimitAlert } from '../components/FeatureGate';
import { useConfirmSheet } from '../contexts/ConfirmSheetContext';
import { useEntitlements } from '../contexts/EntitlementContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { callAiChat } from '../lib/aiInsights';
import { isCursorProvider } from '../lib/cursorAgents';
import {
  buildBillMessages,
  buildBillNote,
  findLikelyDuplicate,
  normalizeBill,
  parseBillReply,
} from '../lib/parseBill';
import { shortId } from '../lib/ids';
import { parseReceiptText } from '../lib/parseReceiptText';
import { isQuickReadSupported, recognizeReceiptLines } from '../lib/receiptOcr';
import { pickBillImage, pickBillImages } from '../lib/readBillImage';
import { CLIENT_BATCH_LIMIT, validateReceiptBatch } from '../lib/receiptLimits';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { showDialog } from '../lib/dialog';
import { parseAmount } from '../lib/importValues';
import { roundMoney } from '../lib/currency';

// The typed amount as a positive number rounded to paise, or 0. Reads
// "1,250.00" and "₹500" too: Number() turned those into NaN and the receipt
// silently dropped out of the save list.
function amountValue(text) {
  const { value, error } = parseAmount(text);
  return error || value == null ? 0 : roundMoney(Math.abs(value));
}

const TITLE_ALERT = 'Couldn\'t continue';
const ENGINES = [
  { id: 'quick', label: 'Quick read · free' },
  { id: 'ai', label: 'Accurate read · AI' },
];

function notify(title, message) {
  showDialog(title, message);
}

// Stamp for a receipt expense. With a printed time, use it. Without one, use
// noon of the bill's date: the scan time would be wrong, and midnight would
// shift the expense onto the previous day in some timezones.
function stampFromBill(bill) {
  const now = new Date();
  // Local date, not toISOString(): UTC would show yesterday before 05:30 in India.
  const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const [y, m, d] = (bill?.date ?? localToday).split('-').map(Number);
  if (bill?.time) {
    const [hh, mm] = bill.time.split(':').map(Number);
    return { when: new Date(y, m - 1, d, hh, mm), timeFromReceipt: true };
  }
  return { when: new Date(y, m - 1, d, 12, 0), timeFromReceipt: false };
}

export default function ReceiptImportScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { categories, accounts, aiConfig, aiApiKey } = useSettings();
  const { expenses, importTransactions } = useTransactions();
  const { checkFeature, recordUse, refundUse } = useEntitlements();
  const { confirm } = useConfirmSheet();
  const { showToast } = useToast();

  const expenseCategories = categories?.expense ?? [];
  const [images, setImages] = useState([]);
  const [accountId, setAccountId] = useState(accounts?.[0]?.id ?? null);
  const [categoryId, setCategoryId] = useState(expenseCategories[0]?.id ?? null);
  // Quick read is on-device and free. Accurate read sends the photo to the AI
  // provider. Where there is no on-device reader, AI is used.
  const [engine, setEngine] = useState(() => (isQuickReadSupported() ? 'quick' : 'ai'));
  const [phase, setPhase] = useState('idle'); // idle | reading | review
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [rows, setRows] = useState([]);

  const aiReady = Boolean(aiConfig?.enabled && aiConfig?.consentAcceptedAt && aiApiKey);
  // Only Accurate read needs AI setup.
  const aiBlocker = !aiReady
    ? 'Turn on AI Insights and accept the privacy note in Settings. Receipts are read by your AI provider.'
    : isCursorProvider(aiConfig)
      ? 'Cursor keys cannot read photos. Use an OpenAI-compatible provider with image support.'
      : null;

  const batch = useMemo(() => validateReceiptBatch(
    images.map((i) => ({ name: i.name, size: i.size, type: i.mimeType })),
    { maxFiles: CLIENT_BATCH_LIMIT },
  ), [images]);

  async function pickImages() {
    try {
      const picked = await pickBillImages(CLIENT_BATCH_LIMIT);
      if (picked.cancelled) return;
      if (picked.images.length > CLIENT_BATCH_LIMIT) {
        // Reject the whole pick: keeping some of the photos would surprise the user.
        notify(
          'Too many photos',
          `Choose at most ${CLIENT_BATCH_LIMIT} photos at a time. You picked ${picked.images.length}.`,
        );
        return;
      }
      if (!picked.images.length) {
        notify('No photos read', 'The selected photos could not be read. Try again.');
        return;
      }
      setImages(picked.images);
      setRows([]);
      setPhase('idle');
    } catch (e) {
      notify(TITLE_ALERT, e?.message ?? String(e));
    }
  }

  // A new shot joins the photos already chosen, or starts over at the limit.
  async function takePhoto() {
    try {
      const picked = await pickBillImage('camera');
      if (picked.cancelled) return;
      if (picked.error === 'camera-denied') {
        notify('Camera needed', 'Allow camera access in your phone settings to photograph a bill.');
        return;
      }
      if (picked.error) {
        notify('No photo read', 'The photo could not be read. Try again.');
        return;
      }
      const shot = {
        base64: picked.base64,
        uri: picked.uri,
        mimeType: picked.mimeType,
        name: 'receipt.jpg',
        size: picked.base64.length * 0.75,
      };
      setImages((prev) => (prev.length >= CLIENT_BATCH_LIMIT ? [shot] : [...prev, shot]));
      setRows([]);
      setPhase('idle');
    } catch (e) {
      notify(TITLE_ALERT, e?.message ?? String(e));
    }
  }

  async function readReceipts() {
    if (!batch.ok) {
      notify(TITLE_ALERT, batch.errors.join('\n'));
      return;
    }
    if (!accountId || !categoryId) {
      notify(TITLE_ALERT, 'Choose an account and a category first.');
      return;
    }
    if (engine === 'ai') {
      if (aiBlocker) {
        notify('AI needed', aiBlocker);
        return;
      }
      const access = checkFeature('receiptSessions');
      if (!access.allowed) {
        showLimitAlert('receiptSessions', access);
        return;
      }
      // Accepted now, so it counts against the weekly limit. Quick read is free
      // and does not count.
      recordUse('receiptSessions');
    }
    setPhase('reading');
    setProgress({ done: 0, total: images.length });

    const results = [];
    let providerFailures = 0;
    for (let i = 0; i < images.length; i += 1) {
      const img = images[i];
      let lines = null;
      try {
        let bill;
        if (engine === 'quick') {
          lines = await recognizeReceiptLines(img.uri);
          bill = parseReceiptText(lines);
        } else {
          const reply = await callAiChat(
            { ...aiConfig, apiKey: aiApiKey },
            buildBillMessages(img),
            { maxTokens: 2000 },
          );
          bill = normalizeBill(parseBillReply(reply));
        }
        results.push({ key: `r${i}`, name: img.name, bill, error: bill.ok ? null : bill.error, lines });
      } catch (e) {
        // The provider or network failed, not the photo. Refunded below if it
        // happens for every photo.
        providerFailures += 1;
        results.push({ key: `r${i}`, name: img.name, bill: null, error: e?.message ?? String(e) });
      }
      setProgress({ done: i + 1, total: images.length });
    }

    if (engine === 'ai' && providerFailures === images.length) {
      refundUse('receiptSessions');
    }

    setRows(results.map((r) => {
      const duplicateOf = r.bill ? findLikelyDuplicate(r.bill, expenses) : null;
      const bill = r.bill;
      return {
        ...r,
        duplicateOf,
        readWith: engine,
        include: Boolean(bill?.ok) && bill.total != null && !duplicateOf,
        amount: bill?.total != null ? String(bill.total) : '',
        note: bill?.ok ? buildBillNote(bill) : '',
      };
    }));
    setPhase('review');
  }

  function updateRow(key, patch) {
    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }

  // A bill whose total couldn't be read joins the save list once the user
  // types one in; a total that was read keeps its own Include / Skip choice.
  function changeAmount(row, value) {
    updateRow(row.key, row.bill?.total == null
      ? { amount: value, include: amountValue(value) > 0 }
      : { amount: value });
  }

  const toSave = rows.filter((r) => r.include && amountValue(r.amount) > 0);

  async function saveRows() {
    if (!toSave.length) {
      notify(TITLE_ALERT, 'Nothing to save. Include at least one receipt with an amount.');
      return;
    }
    const ok = await confirm(
      'Add expenses?',
      `Add ${toSave.length} expense${toSave.length === 1 ? '' : 's'} to the selected account.`,
    );
    if (!ok) return;

    const items = toSave.map((r) => {
      const { when, timeFromReceipt } = stampFromBill(r.bill);
      return {
        id: shortId(),
        amount: amountValue(r.amount),
        categoryId,
        subCategoryId: null,
        accountId,
        note: r.note,
        tags: [],
        createdAt: when.toISOString(),
        timeFromReceipt,
      };
    });
    importTransactions('expense', items);
    showToast(`Added ${items.length} expense${items.length === 1 ? '' : 's'}.`);
    navigation?.goBack();
  }

  const busy = phase === 'reading';
  const blocker = engine === 'ai' ? aiBlocker : null;

  return (
    <KeyboardSafeView>
      <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.tiles}>
          <TouchableOpacity
            style={[styles.card, styles.sourceTile]}
            onPress={takePhoto}
            disabled={busy}
            activeOpacity={0.72}
            accessibilityRole="button"
            accessibilityLabel="Take photo"
          >
            <View style={[styles.tile, { backgroundColor: colors.accent.primarySoft }]}>
              <AppIcon name="camera" size={20} color={colors.accent.primary} strokeWidth={2} />
            </View>
            <Text style={styles.name}>Take photo</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.card, styles.sourceTile]}
            onPress={pickImages}
            disabled={busy}
            activeOpacity={0.72}
            accessibilityRole="button"
            accessibilityLabel="Choose photos"
          >
            <View style={[styles.tile, { backgroundColor: colors.state.infoSurface }]}>
              <AppIcon name="image" size={20} color={colors.accent.transfer} strokeWidth={2} />
            </View>
            <Text style={styles.name}>Choose photos</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.noteRow}>
          <Text style={[styles.small, styles.note]}>
            {images.length
              ? `${images.length} photo${images.length === 1 ? '' : 's'} selected. Choosing again replaces them.`
              : `Add up to ${CLIENT_BATCH_LIMIT} bill photos at a time.`}
          </Text>
          <HelpSheet
            title="Receipts"
            summary="Pick receipt photos, check the account and category, then review the amounts before anything is saved."
            items={[
              'Quick read works on your device and is free, but check each amount.',
              'Accurate read sends the photo to your AI provider.',
              'A bill that looks already saved is skipped by default.',
            ]}
          />
        </View>

        {images.length > 0 && !batch.ok ? (
          <InfoCallout icon="alert-triangle" tone="warning" title="Fix before reading" body={batch.errors.join(' ')} compact />
        ) : null}

        {isQuickReadSupported() ? (
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>How to read</Text>
            <View style={styles.chipRow}>
              {ENGINES.map((e) => (
                <ImportChip
                  key={e.id}
                  label={e.label}
                  active={engine === e.id}
                  onPress={() => setEngine(e.id)}
                  disabled={busy}
                />
              ))}
            </View>
          </View>
        ) : (
          <Text style={[styles.small, styles.indented]}>Receipts are read by your AI provider.</Text>
        )}

        {blocker ? (
          <InfoCallout icon="alert-triangle" tone="warning" title="AI is needed" body={blocker} compact />
        ) : null}

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Account</Text>
          <View style={styles.chipRow}>
            {(accounts ?? []).map((a) => (
              <ImportChip key={a.id} label={a.label} active={accountId === a.id} onPress={() => setAccountId(a.id)} />
            ))}
          </View>
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Category</Text>
          <View style={styles.chipRow}>
            {expenseCategories.map((c) => (
              <ImportChip key={c.id} label={c.label} active={categoryId === c.id} onPress={() => setCategoryId(c.id)} />
            ))}
          </View>
        </View>

        {images.length > 0 && batch.ok && phase !== 'review' ? (
          <AppButton
            label={busy ? `Reading ${progress.done} of ${progress.total}…` : 'Read receipts'}
            onPress={readReceipts}
            disabled={busy || !!blocker}
          />
        ) : null}
        {busy ? <ActivityIndicator color={colors.accent.primary} /> : null}

        {phase === 'review' && (
          <>
            {rows.some((r) => r.readWith === 'quick') ? (
              <InfoCallout
                icon="alert-triangle"
                tone="warning"
                title="Quick read is approximate"
                body="Check each amount against the bill before saving."
                compact
              />
            ) : null}
            {rows.map((r) => {
              const hasBill = Boolean(r.bill?.ok);
              const needsFix = !hasBill || r.bill.total == null;
              const stillMissing = needsFix && !(amountValue(r.amount) > 0);
              return (
                <View key={r.key} style={[styles.card, styles.reviewCard]}>
                  <View style={styles.reviewHead}>
                    <View style={styles.reviewTitle}>
                      <Text style={styles.name} numberOfLines={1}>{r.bill?.merchant || r.name}</Text>
                      {r.bill?.date ? <Text style={styles.small}>{r.bill.date}</Text> : null}
                    </View>
                    <View style={[styles.pill, stillMissing ? styles.pillWarn : r.readWith === 'ai' ? styles.pillGood : styles.pillPlain]}>
                      <Text style={[styles.pillText, stillMissing ? styles.pillTextWarn : r.readWith === 'ai' ? styles.pillTextGood : styles.pillTextPlain]}>
                        {stillMissing ? 'Fix before saving' : r.readWith === 'ai' ? 'Accurate read' : 'Quick read'}
                      </Text>
                    </View>
                  </View>
                  {r.error ? <Text style={styles.errorText}>{r.error}</Text> : null}
                  {r.duplicateOf ? (
                    <Text style={styles.warnText}>Looks like an expense you already saved. Skipped by default.</Text>
                  ) : null}
                  {(r.bill?.warnings ?? []).map((w) => (
                    <Text key={w} style={styles.warnText}>{w}</Text>
                  ))}
                  {hasBill ? (
                    <>
                      <View style={styles.field}>
                        <Text style={styles.fieldLabel}>Amount</Text>
                        <AmountCalculatorButton value={r.amount} onChangeText={(v) => changeAmount(r, v)}>
                          <View style={styles.amountField}>
                            <Text style={styles.rupee}>₹</Text>
                            <TextInput
                              style={styles.amountInput}
                              value={r.amount}
                              onChangeText={(v) => changeAmount(r, v)}
                              keyboardType="decimal-pad"
                              placeholder="Could not read the total"
                              placeholderTextColor={colors.text.muted}
                              accessibilityLabel="Amount"
                            />
                          </View>
                        </AmountCalculatorButton>
                      </View>
                      <View style={styles.field}>
                        <Text style={styles.fieldLabel}>Note</Text>
                        <TextInput
                          style={styles.input}
                          value={r.note}
                          onChangeText={(v) => updateRow(r.key, { note: v })}
                          accessibilityLabel="Note"
                        />
                      </View>
                    </>
                  ) : null}
                  <View style={styles.reviewFoot}>
                    <TouchableOpacity
                      onPress={() => updateRow(r.key, { include: !r.include })}
                      disabled={!hasBill || !(amountValue(r.amount) > 0)}
                      style={styles.includeRow}
                      accessibilityRole="button"
                      accessibilityState={{ selected: !!r.include }}
                    >
                      {r.include ? <AppIcon name="check" size={16} color={colors.accent.primary} strokeWidth={2.2} /> : null}
                      <Text style={styles.link}>{r.include ? 'Include' : 'Skip'}</Text>
                    </TouchableOpacity>
                    {r.lines ? (
                      <TouchableOpacity onPress={() => updateRow(r.key, { showRaw: !r.showRaw })} hitSlop={8}>
                        <Text style={styles.small}>{r.showRaw ? 'Hide raw text' : 'Show raw text'}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {r.lines && r.showRaw ? (
                    <Text selectable style={styles.rawText}>
                      {r.lines.length ? r.lines.join('\n') : '(no text found)'}
                    </Text>
                  ) : null}
                </View>
              );
            })}
            <AppButton
              label={`Add ${toSave.length} expense${toSave.length === 1 ? '' : 's'}`}
              onPress={saveRows}
              disabled={!toSave.length}
            />
          </>
        )}
      </ScrollView>
    </KeyboardSafeView>
  );
}

function makeStyles(c) {
  return {
    screen: { flex: 1, backgroundColor: c.bg.canvas },
    content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 14 },
    card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
    tiles: { flexDirection: 'row', gap: 10 },
    sourceTile: { flex: 1, minWidth: 0, alignItems: 'center', gap: 8, padding: 14 },
    tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
    small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
    noteRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    note: { flex: 1 },
    indented: { paddingHorizontal: 4 },
    field: { gap: 6 },
    fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
    chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    reviewCard: { padding: 16, gap: 12 },
    reviewHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    reviewTitle: { flex: 1, minWidth: 0 },
    pill: { borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
    pillGood: { backgroundColor: c.state.successSurface },
    pillWarn: { backgroundColor: c.state.warningSurface },
    pillPlain: { backgroundColor: c.bg.surfaceAlt },
    pillText: { fontSize: 11.5, fontWeight: '700' },
    pillTextGood: { color: c.accent.income },
    pillTextWarn: { color: c.state.warningSurfaceText },
    pillTextPlain: { color: c.text.secondary },
    amountField: {
      flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50, borderRadius: 14,
      borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface, paddingLeft: 14,
    },
    rupee: { fontSize: 16, fontWeight: '700', color: c.text.muted },
    amountInput: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary },
    input: {
      minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
      paddingHorizontal: 14, fontSize: 16, fontWeight: '600', color: c.text.primary,
    },
    reviewFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    includeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
    warnText: { fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },
    errorText: { fontSize: 12.5, lineHeight: 17, color: c.state.errorText },
    rawText: { fontSize: 11, lineHeight: 15, color: c.text.primary, fontFamily: 'monospace' },
  };
}
