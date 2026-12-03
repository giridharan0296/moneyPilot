import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import DateTimeField from './DateTimeField';
import AppButton from './AppButton';
import SegmentedControl from './SegmentedControl';
import { AccountSelectField, CurrencyField, MoreOptions } from './FormFields';

import { radii, formInput } from '../lib/theme';
import { KIND_META } from '../lib/transfers';
import { FREQUENCIES } from '../lib/recurring';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { currencyMeta, formatMoney as formatMoneyCurrency } from '../lib/currency';
import { computeAccountBalances } from '../lib/accountBalances';
import { computeUtilization, normalizeCreditLimit } from '../lib/creditUtilization';
import AppIcon from './AppIcon';
import AmountCalculatorButton from './AmountCalculatorButton';
import TagInput from './TagInput';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { openTransactionsTab } from '../lib/navigationTabReset';

const MOVE_KIND = 'internal_transfer';
const REPAYMENT_KINDS = ['repay_received', 'loan_repayment'];
const KIND_CHIPS = [
  { key: MOVE_KIND, label: 'Between accounts' },
  { key: 'lend', label: 'Lend' },
  { key: 'borrow', label: 'Borrow' },
  { key: 'repayment', label: 'Repayment' },
];

function transferSelectionScore(transfer, selection) {
  const {
    kind,
    accountId,
    targetAccountId,
    counterpartyName,
    linkedNetWorthId,
    excludeId,
    isOwnAccountTransfer,
  } = selection;
  if (excludeId && transfer.id === excludeId) return 0;
  if ((transfer.kind ?? MOVE_KIND) !== kind) return 0;

  let score = 1;
  if (isOwnAccountTransfer && accountId && targetAccountId) {
    const samePair = transfer.accountId === accountId
      && transfer.targetAccountId === targetAccountId;
    const reversedPair = transfer.accountId === targetAccountId
      && transfer.targetAccountId === accountId;
    if (samePair) score += 6;
    else if (reversedPair) score += 4;
    else return 0;
  } else if (accountId) {
    if (transfer.accountId === accountId) score += 2;
    else if (isOwnAccountTransfer && transfer.targetAccountId === accountId) score += 1;
    else return 0;
  }

  if (linkedNetWorthId) {
    if (transfer.linkedNetWorthId !== linkedNetWorthId) return 0;
    score += 6;
  }

  const name = String(counterpartyName ?? '').trim().toLowerCase();
  if (name && (kind === 'lend' || kind === 'borrow')) {
    if (String(transfer.counterpartyName ?? '').trim().toLowerCase() !== name) return 0;
    score += 6;
  }

  return score;
}

// ----------------------------------------------------------------------------
// TransferForm — kind-aware form for adding OR editing a Transfer.
//
// The form re-shapes based on the selected `kind`:
//
//   lend / borrow  →  amount, counterparty name (free text), account, note
//                     (a new asset/liability is auto-created on submit)
//
//   repay_received →  amount, PICK from existing Money Lent assets,
//                     account, note
//
//   loan_repayment →  amount, PICK from existing liabilities,
//                     INTEREST split, account, note
//
// Edit mode (`initialValues` provided):
//   - Kind selector becomes read-only (changing kind would need a full
//     teardown + rebuild of the linked NetWorth item).
//   - Linked-item picker is hidden (the transfer stays bound to its
//     original asset/liability; user can delete + recreate to relink).
//   - Amount/interest edits flow through updateTransfer, which applies
//     the delta to the linked NetWorth item + interest expense.
// ----------------------------------------------------------------------------

export default function TransferForm({
  kind: initialKind = MOVE_KIND,
  initialValues = null,
  accounts,
  accountGroups = [],
  assets = [],
  liabilities = [],
  loans = [],
  submitLabel,
  onSubmit,
  onCancel,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const navigation = useNavigation();
  const { baseCurrency, fxRates } = useSettings();
  const { allTags, income, expenses, investments } = useTransactions();
  const { transfers, ready: transfersReady } = useTransfers();
  const isEdit = !!initialValues;

  // In edit mode the kind is locked to whatever the transfer already has.
  const [kind, setKind] = useState(
    initialValues?.kind ?? initialKind,
  );
  const meta = KIND_META[kind] ?? KIND_META.lend;
  const isOwnAccountTransfer = kind === MOVE_KIND;
  const activeChip = REPAYMENT_KINDS.includes(kind) ? 'repayment' : kind;
  const [moreOpen, setMoreOpen] = useState(false);

  const openLoans = () => {
    onCancel?.();
    openTransactionsTab(navigation, { initialTab: 'loan' });
  };

  // Common fields.
  const [amount, setAmount] = useState(
    initialValues ? String(initialValues.amount ?? '') : '',
  );
  const [accountId, setAccountId] = useState(
    initialValues?.accountId ?? accounts[0]?.id ?? null,
  );
  const [targetAccountId, setTargetAccountId] = useState(
    initialValues?.targetAccountId ?? null,
  );
  const [note, setNote] = useState(initialValues?.note ?? '');
  const [tags, setTags] = useState(
    Array.isArray(initialValues?.tags) ? initialValues.tags : [],
  );
  const noteTouchedRef = useRef(!!String(initialValues?.note ?? '').trim());
  const tagsTouchedRef = useRef(
    Array.isArray(initialValues?.tags) && initialValues.tags.length > 0,
  );
  const lastPrefillKeyRef = useRef(null);
  const [date, setDate] = useState(
    initialValues?.createdAt ? new Date(initialValues.createdAt) : new Date(),
  );

  // Lend / Borrow: user types a counterparty name.
  const [counterpartyName, setCounterpartyName] = useState(
    initialValues?.counterpartyName ?? '',
  );

  // Repay Received / Loan Repayment: user picks an existing linked item.
  const [linkedNetWorthId, setLinkedNetWorthId] = useState(
    initialValues?.linkedNetWorthId ?? null,
  );

  // Loan Repayment only: interest split.
  const [interestAmount, setInterestAmount] = useState(
    initialValues?.interestAmount
      ? String(initialValues.interestAmount)
      : '',
  );

  const [error, setError] = useState(null);
  // "Repeat this transfer" (new transfers between own accounts only): the
  // screen also creates a recurring transfer rule starting on `date`.
  const [repeat, setRepeat] = useState(false);
  const [repeatFrequency, setRepeatFrequency] = useState('monthly');
  const tagInputRef = useRef(null);
  const selectedFormalLoan = useMemo(
    () => loans.find((loan) => loan.linkedLiabilityId === linkedNetWorthId) ?? null,
    [linkedNetWorthId, loans],
  );

  // On create-mode mount, focus the amount input so the user can just start
  // typing digits after tapping "+ New". Skipped in edit mode because the
  // user might want to change any field, not necessarily the amount.
  const amountRef = useRef(null);
  useEffect(() => {
    if (!isEdit) {
      const t = setTimeout(() => amountRef.current?.focus(), 250);
      return () => clearTimeout(t);
    }
  }, [isEdit]);

  // Edit: keep note/tags in sync if the selected transfer is swapped in.
  const editNote = initialValues?.note ?? '';
  const editTagsKey = (initialValues?.tags ?? []).join('\u0001');
  useEffect(() => {
    if (!initialValues) return;
    setNote(initialValues.note ?? '');
    setTags(Array.isArray(initialValues.tags) ? initialValues.tags : []);
    noteTouchedRef.current = !!String(initialValues.note ?? '').trim();
    tagsTouchedRef.current = Array.isArray(initialValues.tags) && initialValues.tags.length > 0;
  }, [editNote, editTagsKey, initialValues, initialValues?.id]);

  const selection = useMemo(() => ({
    kind,
    accountId,
    targetAccountId,
    counterpartyName,
    linkedNetWorthId,
    excludeId: initialValues?.id,
    isOwnAccountTransfer,
  }), [
    accountId,
    counterpartyName,
    initialValues?.id,
    isOwnAccountTransfer,
    kind,
    linkedNetWorthId,
    targetAccountId,
  ]);

  const matchingMoves = useMemo(() => {
    return (transfers ?? [])
      .map((t) => ({ t, score: transferSelectionScore(t, selection) }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score || new Date(b.t.createdAt) - new Date(a.t.createdAt))
      .map((row) => row.t);
  }, [selection, transfers]);

  const previousNotes = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const t of matchingMoves) {
      const label = String(t.note ?? '').trim();
      const key = label.toLowerCase();
      if (!label || seen.has(key) || key === note.trim().toLowerCase()) continue;
      seen.add(key);
      out.push(label);
      if (out.length >= 6) break;
    }
    return out;
  }, [matchingMoves, note]);

  const previousTags = useMemo(() => {
    const counts = new Map();
    for (const t of matchingMoves) {
      for (const tag of t.tags ?? []) {
        const saved = String(tag ?? '').trim();
        if (!saved) continue;
        counts.set(saved, (counts.get(saved) ?? 0) + 1);
      }
    }
    const selected = new Set(tags.map((tag) => String(tag).toLowerCase()));
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag]) => tag)
      .filter((tag) => !selected.has(tag.toLowerCase()))
      .slice(0, 8);
  }, [matchingMoves, tags]);

  const tagSuggestions = useMemo(() => {
    const seen = new Set();
    const out = [];
    const bump = (tag) => {
      const label = String(tag ?? '').trim();
      if (!label) return;
      const key = label.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(label);
    };
    for (const tag of previousTags) bump(tag);
    for (const transfer of matchingMoves) {
      for (const tag of transfer.tags ?? []) bump(tag);
    }
    for (const tag of allTags) bump(tag);
    return out;
  }, [allTags, matchingMoves, previousTags]);

  // Add mode: reuse the most common note/tags for the current From/To,
  // person, or loan selection — same idea as category on Income/Expense.
  useEffect(() => {
    if (isEdit) return;
    if (!transfersReady) return;
    if (!accountId) return;
    const key = [
      kind,
      accountId,
      targetAccountId ?? '',
      String(counterpartyName ?? '').trim().toLowerCase(),
      linkedNetWorthId ?? '',
    ].join(':');
    if (lastPrefillKeyRef.current === key) return;

    const scored = (transfers ?? [])
      .map((t) => ({ t, score: transferSelectionScore(t, selection) }))
      .filter((row) => row.score > 0);
    if (scored.length === 0) {
      if ((transfers ?? []).length === 0) return;
      lastPrefillKeyRef.current = key;
      return;
    }
    lastPrefillKeyRef.current = key;
    const best = Math.max(...scored.map((row) => row.score));
    const matches = scored.filter((row) => row.score === best).map((row) => row.t);

    if (!noteTouchedRef.current) {
      const noteCounts = new Map();
      for (const t of matches) {
        const saved = String(t.note ?? '').trim();
        if (!saved) continue;
        noteCounts.set(saved, (noteCounts.get(saved) ?? 0) + 1);
      }
      const frequent = [...noteCounts.entries()].sort((a, b) => b[1] - a[1])[0];
      if (frequent) setNote(frequent[0]);
    }

    if (!tagsTouchedRef.current) {
      const tagCounts = new Map();
      for (const t of matches) {
        for (const tag of t.tags ?? []) {
          const saved = String(tag ?? '').trim();
          if (!saved) continue;
          tagCounts.set(saved, (tagCounts.get(saved) ?? 0) + 1);
        }
      }
      const frequentTags = [...tagCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 5)
        .map(([tag]) => tag);
      if (frequentTags.length > 0) setTags(frequentTags);
    }
  }, [
    accountId,
    counterpartyName,
    isEdit,
    kind,
    linkedNetWorthId,
    selection,
    targetAccountId,
    transfers,
    transfersReady,
  ]);

  // The list of "pickable" items depends on the kind. Assets for repayment
  // of money we lent; liabilities for repayment of loans.
  const linkableItems = useMemo(() => {
    if (kind === 'repay_received') {
      return assets.map((a) => ({
        id: a.id,
        label: a.name,
        amount: a.value ?? 0,
      }));
    }
    if (kind === 'loan_repayment') {
      return liabilities.map((l) => ({
        id: l.id,
        label: l.name,
        amount: l.outstanding ?? 0,
      }));
    }
    return [];
  }, [assets, kind, liabilities]);

  // When the user switches kind, reset the linked / counterparty fields so
  // stale values don't cross over (e.g. picking an asset while switching to
  // Borrow which doesn't use it). In edit mode we prevent kind switching
  // entirely because the whole NetWorth-mirror shape is tied to the kind.
  const changeKind = (nextKind) => {
    if (isEdit) return;
    setKind(nextKind);
    setLinkedNetWorthId(null);
    setError(null);
  };

  const pressKindChip = (key) => {
    if (key !== 'repayment') {
      changeKind(key);
    } else if (!REPAYMENT_KINDS.includes(kind)) {
      changeKind(REPAYMENT_KINDS[0]);
    }
  };

  const swapAccounts = () => {
    if (!targetAccountId) return;
    setAccountId(targetAccountId);
    setTargetAccountId(accountId);
  };

  // Current balances for the From / To rows.
  const balances = useMemo(() => computeAccountBalances({
    accounts,
    income,
    expenses,
    investments,
    transfers: transfers ?? [],
    fxRates,
    baseCurrency,
    asOf: new Date().toISOString(),
  }), [accounts, baseCurrency, expenses, fxRates, income, investments, transfers]);

  // "Balance ₹1,24,500", or for a card in debt "Owes ₹34,500 · 35% of limit used".
  const accountDetail = (id) => {
    const account = accounts.find((item) => item.id === id);
    if (!account) return null;
    const balance = balances.get(id) ?? 0;
    const money = formatMoneyCurrency(Math.abs(balance), account.currency ?? baseCurrency);
    if (balance < 0 && normalizeCreditLimit(account.creditLimit) != null) {
      const used = computeUtilization(balance, account.creditLimit);
      return `Owes ${money} · ${Math.round(used.pct)}% of limit used`;
    }
    return `Balance ${balance < 0 ? '-' : ''}${money}`;
  };

  const handleSubmit = () => {
    const amt = Number(amount);
    if (!isFinite(amt) || amt <= 0) {
      setError('Enter a positive amount.');
      return;
    }
    if (!accountId) {
      setError('Pick an account (add one in Settings if needed).');
      return;
    }
    if (isOwnAccountTransfer && (!targetAccountId || targetAccountId === accountId)) {
      setError('Choose a different destination account.');
      return;
    }
    if (isOwnAccountTransfer) {
      // A transfer moves the same number out of one account and into the
      // other, so mixed currencies would credit e.g. $8,840 for ₹8,840.
      const currencyOf = (id) => String(accounts.find((a) => a.id === id)?.currency ?? baseCurrency).toUpperCase();
      if (currencyOf(accountId) !== currencyOf(targetAccountId)) {
        setError('Both accounts must use the same currency. Record a cross-currency move as an expense in one account and income in the other.');
        return;
      }
    }
    if ((kind === 'lend' || kind === 'borrow') && !counterpartyName.trim()) {
      setError('Enter a name (e.g. Rahul, HDFC Bank).');
      return;
    }
    if (
      !isEdit &&
      (kind === 'repay_received' || kind === 'loan_repayment') &&
      !linkedNetWorthId
    ) {
      setError(
        kind === 'repay_received'
          ? 'Pick which Money Lent to reduce.'
          : 'Pick which loan you are repaying.',
      );
      return;
    }

    let interest = 0;
    if (kind === 'loan_repayment') {
      interest = Number(interestAmount) || 0;
      if (interest < 0) {
        setError('Interest cannot be negative.');
        return;
      }
      if (interest > amt) {
        setError('Interest cannot exceed the total repayment amount.');
        return;
      }
    }

    // Carry counterparty name for Repay/LoanRepay by copying from the linked
    // item — that way the row still displays a friendly name. In edit mode
    // we keep whatever the transfer already had, so users' edits to the
    // linked item (a rename in Net Worth) don't get overwritten here.
    const derivedCounterparty = isEdit
      ? counterpartyName.trim()
      : isOwnAccountTransfer
        ? meta.label
        : (kind === 'lend' || kind === 'borrow')
        ? counterpartyName.trim()
        : (linkableItems.find((it) => it.id === linkedNetWorthId)?.label ?? '');

    setError(null);
    onSubmit({
      kind,
      amount: amt,
      accountId,
      targetAccountId: isOwnAccountTransfer ? targetAccountId : null,
      counterpartyName: derivedCounterparty,
      // In edit mode the context ignores linkedNetWorthId in the patch
      // (kind/link are structurally locked), so this is informational only.
      linkedNetWorthId: isEdit
        ? (initialValues?.linkedNetWorthId ?? null)
        : ((kind === 'lend' || kind === 'borrow') ? null : linkedNetWorthId),
      interestAmount: interest,
      note: note.trim(),
      tags: tagInputRef.current?.getValue?.() ?? tags,
      createdAt: date.toISOString(),
      repeat: !isEdit && isOwnAccountTransfer && repeat ? { frequency: repeatFrequency } : null,
    });
  };
  return (
    <View>
      {/* Kind: chips across the top. In edit mode only the current kind shows
          (locked), rather than teasing an interaction that isn't allowed. */}
      {isEdit ? (
        <>
          <Text style={styles.label}>Kind (locked in edit)</Text>
          <View style={styles.chipRow}>
            <View style={[styles.chip, styles.chipSelected]}>
              <Text style={[styles.chipText, styles.chipTextSelected]}>{meta.label}</Text>
            </View>
          </View>
          <Text style={styles.helper}>
            To change kind, delete this transfer and add a new one.
          </Text>
        </>
      ) : (
        <>
          <View style={styles.chipRow}>
            {KIND_CHIPS.map((chip) => {
              const selected = chip.key === activeChip;
              return (
                <TouchableOpacity
                  key={chip.key}
                  onPress={() => pressKindChip(chip.key)}
                  activeOpacity={0.7}
                  style={[styles.chip, selected && styles.chipSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={chip.label}
                >
                  <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{chip.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {REPAYMENT_KINDS.includes(kind) && (
            <View style={styles.repaySegment}>
              <SegmentedControl
                compact
                options={REPAYMENT_KINDS.map((key) => ({ key, label: KIND_META[key].label }))}
                value={kind}
                onChange={changeKind}
              />
            </View>
          )}
        </>
      )}

      <View style={styles.amountHeroWrap}>
        <AmountCalculatorButton value={amount} onChangeText={setAmount}>
          <View style={styles.amountHero}>
            <Text style={styles.amountHeroSymbol}>{currencyMeta(baseCurrency).symbol}</Text>
            <TextInput
              ref={amountRef}
              style={styles.amountHeroInput}
              value={amount}
              onChangeText={setAmount}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={themeColors.text.muted}
              accessibilityLabel="Amount"
            />
          </View>
        </AmountCalculatorButton>
      </View>

      {/* Lend / Borrow: free-text counterparty. Also shown in edit mode
          for Repay/LoanRepay so users can fix a typo without needing to
          navigate to Net Worth (the field on the transfer object is
          independent of the linked item's name). */}
      {(kind === 'lend' || kind === 'borrow' || (isEdit && !isOwnAccountTransfer)) && (
        <>
          <Text style={styles.label}>
            {kind === 'lend'
              ? 'Who is borrowing from you?'
              : kind === 'borrow'
                ? 'Who is lending to you?'
                : 'Counterparty (display name)'}
          </Text>
          <TextInput
            style={styles.input}
            value={counterpartyName}
            onChangeText={setCounterpartyName}
            placeholder={
              kind === 'lend' ? 'e.g. Rahul, Sister' : 'e.g. HDFC Bank, Rahul'
            }
            placeholderTextColor={themeColors.text.muted}
          />
        </>
      )}

      {/* Repay Received / Loan Repayment: pick an existing linked item.
          In edit mode this becomes a locked read-only summary — the
          transfer stays bound to its original NetWorth item. */}
      {(kind === 'repay_received' || kind === 'loan_repayment') && isEdit && (
        <>
          <Text style={styles.label}>Applied to (locked)</Text>
          <View style={styles.lockedLinkedBox}>
            <Text style={styles.lockedLinkedLabel} numberOfLines={2}>
              {initialValues?.counterpartyName || '—'}
            </Text>
            <Text style={styles.helper}>
              Delete and re-create the transfer to point it at a different item.
            </Text>
          </View>
        </>
      )}
      {(kind === 'repay_received' || kind === 'loan_repayment') && !isEdit && (
        <>
          <Text style={styles.label}>
            {kind === 'repay_received'
              ? 'Reduce which Money Lent?'
              : 'Which loan are you repaying?'}
          </Text>
          {linkableItems.length === 0 ? (
            <View style={styles.emptyLinked}>
              <Text style={styles.emptyLinkedText}>
                {kind === 'repay_received'
                  ? 'Nothing to reduce yet. Add a Money Lent loan under Loans, or record a Lend here first.'
                  : 'No liabilities yet. Add the loan under Loans, or record a Borrow here first.'}
              </Text>
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.linkedRow}
            >
              {linkableItems.map((it) => {
                const selected = it.id === linkedNetWorthId;
                return (
                  <TouchableOpacity
                    key={it.id}
                    onPress={() => setLinkedNetWorthId(it.id)}
                    activeOpacity={0.7}
                    style={[styles.linkedChip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[styles.linkedChipLabel, selected && styles.chipTextSelected]}
                      numberOfLines={1}
                    >
                      {it.label}
                    </Text>
                    <Text style={[styles.linkedChipAmount, selected && styles.chipTextSelected]}>
                      {formatMoneyCurrency(it.amount, it.currency ?? baseCurrency)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}
        </>
      )}

      {/* Loan Repayment only: interest split */}
      {kind === 'loan_repayment' && (
        <>
          <View style={styles.formalLoanHint}>
            <Text style={styles.formalLoanHintTitle}>
              {selectedFormalLoan ? `Tracking ${selectedFormalLoan.name}` : 'Formal loans are supported'}
            </Text>
            <Text style={styles.helper}>
              {selectedFormalLoan
                ? 'This payment will appear in the loan timeline. Principal and interest are calculated from its schedule.'
                : 'Select a liability linked to a formal loan to update its timeline automatically. For informal debts, enter the interest split below.'}
            </Text>
          </View>

          {!selectedFormalLoan ? (
            <>
              <Text style={styles.label}>Interest portion (optional)</Text>
              <CurrencyField
                value={interestAmount}
                onChangeText={setInterestAmount}
                placeholder="500 (rest is principal)"
                accessibilityLabel="Interest portion"
              />
              <Text style={styles.helper}>
                Interest is logged under Bills → Loan Interest. Principal reduces the liability.
              </Text>
            </>
          ) : null}
        </>
      )}

      {/* From / To: one card. The swap button sits over the shared divider. */}
      <View style={styles.accountsCard}>
        <AccountSelectField
          variant="row"
          rowLabel={isOwnAccountTransfer ? 'From' : 'Account'}
          accounts={accounts}
          accountGroups={accountGroups}
          selectedId={accountId}
          onSelect={setAccountId}
          detail={accountDetail(accountId)}
          chevron={!isOwnAccountTransfer}
        />
        {isOwnAccountTransfer && (
          <AccountSelectField
            variant="row"
            rowLabel="To"
            divider
            accounts={accounts.filter((account) => account.id !== accountId)}
            accountGroups={accountGroups}
            selectedId={targetAccountId}
            onSelect={setTargetAccountId}
            detail={accountDetail(targetAccountId)}
            chevron={false}
          />
        )}
        {isOwnAccountTransfer && (
          <TouchableOpacity
            onPress={swapAccounts}
            disabled={!targetAccountId}
            activeOpacity={0.7}
            style={[styles.swapBtn, !targetAccountId && styles.swapBtnIdle]}
            accessibilityRole="button"
            accessibilityLabel="Swap From and To accounts"
          >
            <AppIcon name="arrow-down-up" size={20} color={themeColors.accent.transfer} />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.detailCard}>
        <DateTimeField
          variant="row"
          label="Date"
          value={date}
          onChange={setDate}
        />
        <View style={[styles.detailRow, styles.detailDivider]}>
          <Text style={styles.detailLabel}>Note</Text>
          <TextInput
            style={[styles.detailValue, styles.detailInput]}
            value={note}
            onChangeText={(value) => {
              if (value !== note) noteTouchedRef.current = true;
              setNote(value);
            }}
            placeholder="Add a note"
            placeholderTextColor={themeColors.text.muted}
            multiline
            accessibilityLabel="Note"
          />
        </View>
      </View>
      {previousNotes.length > 0 ? (
        <View style={styles.suggestionBlock}>
          <Text style={styles.suggestionLabel}>Previous notes</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.suggestionRow}
          >
            {previousNotes.map((label) => (
              <TouchableOpacity
                key={label.toLowerCase()}
                onPress={() => {
                  noteTouchedRef.current = true;
                  setNote(label);
                }}
                style={styles.suggestionChip}
                activeOpacity={0.7}
              >
                <Text style={styles.suggestionChipText} numberOfLines={1}>{label}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {!isEdit ? (
        <Text style={styles.footnote}>
          {isOwnAccountTransfer
            ? 'A transfer between your own accounts is not counted as income or spending.'
            : meta.helper}
        </Text>
      ) : null}

      {!isEdit && !isOwnAccountTransfer ? (
        <TouchableOpacity
          onPress={openLoans}
          activeOpacity={0.8}
          style={styles.loansBanner}
          accessibilityRole="button"
          accessibilityLabel="Open Loans"
        >
          <View style={styles.loansBannerCopy}>
            <Text style={styles.loansBannerTitle}>Tracking a balance or EMI? Add it under Loans.</Text>
            <Text style={styles.helper}>
              HDFC home loan or ₹5,000 to Rahul both belong there. These kinds stay for one-off cash you already recorded.
            </Text>
          </View>
          <AppIcon name="chevron-right" size={20} color={themeColors.text.muted} />
        </TouchableOpacity>
      ) : null}

      {/* Tags are not on the main layout. The summary keeps prefilled tags
          visible while this is closed, since they are saved either way. */}
      <MoreOptions
        title="Tags"
        summary={tags.length > 0 ? tags.join(', ') : 'Optional'}
        open={moreOpen}
        onToggle={() => setMoreOpen((open) => !open)}
      >
        <Text style={styles.label}>Tags (optional)</Text>
        <TagInput
          ref={tagInputRef}
          value={tags}
          onChange={(next) => {
            const same = next.length === tags.length
              && next.every((tag, i) => tag === tags[i]);
            if (!same) tagsTouchedRef.current = true;
            setTags(next);
          }}
          suggestions={tagSuggestions}
          placeholder="e.g. family, emergency, reimbursable"
        />
        {previousTags.length > 0 ? (
          <View style={styles.suggestionBlock}>
            <Text style={styles.suggestionLabel}>Previous tags</Text>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.suggestionRow}
            >
              {previousTags.map((label) => (
                <TouchableOpacity
                  key={label.toLowerCase()}
                  onPress={() => {
                    tagsTouchedRef.current = true;
                    setTags((current) => (
                      current.some((tag) => tag.toLowerCase() === label.toLowerCase())
                        ? current
                        : [...current, label]
                    ));
                  }}
                  style={styles.suggestionChip}
                  activeOpacity={0.7}
                >
                  <Text style={styles.suggestionChipText} numberOfLines={1}>#{label}</Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </MoreOptions>

      {!isEdit && isOwnAccountTransfer ? (
        <>
          <View style={styles.repeatRow}>
            <View style={styles.repeatCopy}>
              <Text style={styles.label}>Repeat this transfer</Text>
              <Text style={styles.repeatHint}>Added automatically on schedule. Manage it under Recurring.</Text>
            </View>
            <Switch
              value={repeat}
              onValueChange={setRepeat}
              accessibilityLabel="Repeat this transfer"
            />
          </View>
          {repeat ? (
            <SegmentedControl
              compact
              options={FREQUENCIES.map((f) => ({ key: f.id, label: f.label }))}
              value={repeatFrequency}
              onChange={setRepeatFrequency}
            />
          ) : null}
        </>
      ) : null}

      {error && <Text style={styles.error}>{error}</Text>}

      <View style={styles.actionRow}>
        {onCancel ? <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} /> : null}
        <View style={styles.actionMain}>
          <AppButton
            label={submitLabel ?? (isEdit ? 'Save changes' : 'Save transfer')}
            onPress={handleSubmit}
          />
        </View>
      </View>
    </View>
  );
}

const makeStyles = (c) => ({
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginTop: 14,
    marginBottom: 6,
  },
  helper: {
    fontSize: 12.5,
    color: c.text.secondary,
    lineHeight: 17,
    marginTop: 4,
  },
  footnote: {
    fontSize: 12.5,
    color: c.text.secondary,
    lineHeight: 17,
    marginTop: 12,
    paddingHorizontal: 4,
  },
  input: { ...formInput(c), minHeight: 50, paddingVertical: 0, fontWeight: '600' },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  repaySegment: { marginTop: 10 },

  amountHeroWrap: { marginTop: 14 },
  amountHero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 84,
    paddingHorizontal: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  amountHeroSymbol: { fontSize: 30, fontWeight: '700', color: c.text.muted },
  amountHeroInput: {
    flex: 1,
    minWidth: 0,
    paddingVertical: 0,
    fontSize: 42,
    fontWeight: '800',
    letterSpacing: -1,
    color: c.accent.transfer,
  },

  accountsCard: {
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  swapBtn: {
    position: 'absolute',
    right: 14,
    top: '50%',
    marginTop: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.state.infoSurface,
  },
  swapBtnIdle: { opacity: 0.5 },

  detailCard: {
    marginTop: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingHorizontal: 14, paddingVertical: 12 },
  detailDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  detailLabel: { width: 64, fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  detailValue: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  detailInput: { flex: 1, minWidth: 0, paddingVertical: 0 },

  suggestionBlock: { marginTop: 8, gap: 6 },
  suggestionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: c.text.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  suggestionRow: { gap: 8, paddingVertical: 2 },
  suggestionChip: {
    maxWidth: 220,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  suggestionChipText: { fontSize: 13, color: c.text.primary, fontWeight: '600' },

  formalLoanHint: {
    marginTop: 14,
    padding: 14,
    borderRadius: 14,
    backgroundColor: c.state.infoSurface,
  },
  formalLoanHintTitle: {
    fontSize: 12.5,
    fontWeight: '700',
    color: c.text.primary,
  },

  loansBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  loansBannerCopy: { flex: 1, minWidth: 0 },
  loansBannerTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },

  lockedLinkedBox: {
    backgroundColor: c.bg.surfaceAlt,
    borderRadius: 14,
    padding: 14,
  },
  lockedLinkedLabel: { fontSize: 15, fontWeight: '600', color: c.text.primary },

  linkedRow: { paddingVertical: 4, gap: 8 },
  linkedChip: {
    minWidth: 130,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  linkedChipLabel: { fontSize: 13, fontWeight: '700', color: c.text.primary },
  linkedChipAmount: { fontSize: 12.5, fontWeight: '600', color: c.text.secondary, marginTop: 2 },
  emptyLinked: { padding: 14, backgroundColor: c.bg.surfaceAlt, borderRadius: 14 },
  emptyLinkedText: { fontSize: 12.5, color: c.text.secondary, lineHeight: 17 },

  error: { color: c.state.errorText, fontSize: 12.5, fontWeight: '600', marginTop: 8 },
  repeatRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  repeatCopy: { flex: 1, minWidth: 0 },
  repeatHint: { fontSize: 12, lineHeight: 16, color: c.text.muted, marginTop: 2 },

  actionRow: { flexDirection: 'row', gap: 10, marginTop: 20 },
  actionMain: { flex: 1 },
});
