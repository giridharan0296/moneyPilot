// ----------------------------------------------------------------------------
// AccountsScreen
//
// Dedicated Accounts manager, extracted from Settings in the v4 polish
// pass (same treatment we applied to Categories).
//
//   * Two tiles up top: cash and bank, and card dues, in base currency.
//   * One card per group: a tinted header, then its accounts with dividers.
//   * Group edit / delete sit behind a ⋮ menu so the header stays calm.
//   * Account rows are SWIPE-LEFT-TO-DELETE; tap a row to edit.
//   * "+ Group" in the stack header adds a new group; built-in groups the
//     user doesn't have yet are offered as chips under the list.
//   * Every add / edit form opens as one full-screen page (EditorForm).
// ----------------------------------------------------------------------------

import { missingGroupPresets } from '../lib/accountGroups';
import { formatAccountNumberInput, maskAccountNumber, normalizeAccountNumber } from '../lib/accountNumber';
import { isBelowMinimum, normalizeMinBalance } from '../lib/minBalance';
import { CREDIT_GROUP_ID, computeUtilization, normalizeCreditLimit, summarizeUtilization } from '../lib/creditUtilization';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ActionSheetIOS,
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import EmptyIllustration from '../components/EmptyIllustration';
import AmountCalculatorButton from '../components/AmountCalculatorButton';
import CategoryIcon from '../components/CategoryIcon';
import CategoryIconPickerSheet from '../components/CategoryIconPickerSheet';
import { StatusBadge } from '../components/UiPrimitives';
import DateTimePicker from '../components/DatePicker';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { useEntitlements } from '../contexts/EntitlementContext';
import { showLimitAlert } from '../components/FeatureGate';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { COLOR_PALETTE } from '../constants';
// CURRENCIES lives in lib/currency.js (not constants.js). Importing it
// from '../constants' silently returned `undefined`, which only blew
// up when the user opened the add/edit account form.
import { CURRENCIES, currencyMeta, formatMoneyDisplay, lookupRateOrOne } from '../lib/currency';
import { computeAccountBalances } from '../lib/accountBalances';
import { useGoals } from '../contexts/GoalsContext';
import { goalCountMode, setAsideByAccount } from '../lib/goals';
import { accountUsage, accountUsageLines } from '../lib/accountUsage';
import { useRecurring } from '../contexts/RecurringContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useLoans } from '../contexts/LoansContext';
import { emojiFromPick, tileOf } from '../lib/accountIcons';
import { withAlpha } from '../lib/colorAlpha';
import { radii } from '../lib/theme';
import { showDialog } from '../lib/dialog';

// Swipe-to-delete tuning — kept identical to CategoriesScreen so the
// gesture feel is consistent across the app.
const SWIPE_ACTION_WIDTH = 80;
const SWIPE_THRESHOLD    = 8;
const SWIPE_ANGLE_BIAS   = 1.5;

// Pill and bar colours for each credit utilization band.
function utilizationTone(level, c) {
  if (level === 'high') {
    return { background: c.state.errorSurface, foreground: c.accent.expense, bar: c.accent.expense };
  }
  if (level === 'watch') {
    return { background: c.state.warningSurface, foreground: c.state.warningSurfaceText, bar: c.accent.warning };
  }
  return { background: c.state.successSurface, foreground: c.accent.income, bar: c.accent.income };
}

// EditorForm props for each thing the form can add or edit.
function editorFormProps(editor) {
  const { mode, group, account } = editor;
  if (mode === 'newGroup') {
    return {
      title: 'New group',
      nameLabel: 'Group name',
      placeholderName: 'e.g. Savings Account',
      defaultEmoji: '📦',
      submitLabel: 'Next',
    };
  }
  if (mode === 'editGroup') {
    return {
      title: 'Edit group',
      nameLabel: 'Group name',
      placeholderName: 'Group name',
      defaultEmoji: group.emoji,
      initialLabel: group.label,
      initialEmoji: group.emoji,
      initialColor: group.color,
      submitLabel: 'Save',
    };
  }
  const accountBase = {
    nameLabel: 'Account name',
    placeholderName: 'e.g. HDFC Savings',
    defaultEmoji: group.emoji,
    defaultColor: group.color,
    isAccount: true,
    showCreditLimit: group.id === CREDIT_GROUP_ID,
  };
  if (mode === 'editAccount') {
    return {
      ...accountBase,
      title: 'Edit account',
      submitLabel: 'Save',
      showReconciliation: true,
      initialLabel: account.label,
      initialEmoji: account.emoji,
      initialColor: account.color,
      initialCurrency: account.currency,
      initialMinBalance: account.minBalance,
      initialCreditLimit: account.creditLimit,
      initialAccountNumber: account.accountNumber,
      initialOpeningBalance: account.openingBalance,
      initialOpeningBalanceDate: account.openingBalanceDate,
      initialReconciliationBalance: account.reconciliationBalance,
    };
  }
  return {
    ...accountBase,
    title: 'Add account',
    hint: mode === 'firstAccount' ? `Add an account to create ${group.label}.` : `In ${group.label}`,
    submitLabel: 'Add',
  };
}

// ----------------------------------------------------------------------------
// Screen root
// ----------------------------------------------------------------------------
export default function AccountsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    accounts: storedAccounts,
    accountGroups,
    accountsByGroup,
    addAccountGroup,
    deleteAccountGroup,
    updateAccountGroup,
    addAccount,
    deleteAccount,
    restoreAccount,
    updateAccount,
    baseCurrency,
    fxRates,
  } = useSettings();
  const { showUndoableToast } = useToast();
  const { income, expenses, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { rules } = useRecurring();
  const { items: planned } = usePlannedPayments();
  const { loans } = useLoans();
  const { checkFeature } = useEntitlements();

  // What the full-screen form is showing, if anything. A new group is only
  // created together with its first account, so nothing is saved until the
  // account form is submitted. Cancelling leaves no trace.
  //   null | { mode: 'newGroup' } | { mode: 'firstAccount', group }
  //        | { mode: 'editGroup', group } | { mode: 'addAccount', group }
  //        | { mode: 'editAccount', group, account }
  const [editor, setEditor] = useState(null);
  const suggestedGroups = useMemo(() => missingGroupPresets(accountGroups), [accountGroups]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => setEditor({ mode: 'newGroup' })}
          hitSlop={8}
          style={styles.headerAdd}
          accessibilityRole="button"
          accessibilityLabel="Add group"
        >
          <AppIcon name="plus" size={15} color={themeColors.accent.primary} strokeWidth={2.6} />
          <Text style={styles.headerAddText}>Group</Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, styles, themeColors.accent.primary]);

  const allAccounts = useMemo(
    () => (accountGroups ?? []).flatMap((g) => accountsByGroup?.[g.id] ?? []),
    [accountGroups, accountsByGroup],
  );

  // Account cards represent the balance now. Future-dated entries belong to
  // forecasts and must not change today's available balance.
  const balances = useMemo(
    () => computeAccountBalances({
      accounts: allAccounts,
      income,
      expenses,
      investments,
      transfers,
      fxRates,
      baseCurrency,
      asOf: new Date().toISOString(),
    }),
    [allAccounts, income, expenses, investments, transfers, fxRates, baseCurrency],
  );

  // "₹2,000 set aside for goals" / "Linked to Retirement fund" under an
  // account, so a balance that isn't all free to spend never surprises.
  const { goals } = useGoals();
  const goalNotes = useMemo(() => {
    const out = new Map();
    for (const g of goals) {
      if (g.active === false || goalCountMode(g) !== 'linked') continue;
      for (const id of g.linkedAccountIds ?? []) out.set(id, { linkedTo: g.name });
    }
    for (const [id, amount] of setAsideByAccount(goals)) {
      out.set(id, { ...(out.get(id) ?? {}), setAside: amount });
    }
    return out;
  }, [goals]);

  // Tiles at the top, in base currency. An overpaid card owes nothing, and
  // is not counted as cash either.
  const totals = useMemo(() => {
    let cash = 0;
    let dues = 0;
    let cards = 0;
    for (const account of allAccounts) {
      const balance = balances.get(account.id) ?? 0;
      const rate = lookupRateOrOne(fxRates, account.currency ?? baseCurrency, baseCurrency);
      if (account.groupId === CREDIT_GROUP_ID) {
        cards += 1;
        if (balance < 0) dues += -balance * rate;
      } else {
        cash += balance * rate;
      }
    }
    return { cash, dues, cards };
  }, [allAccounts, balances, fxRates, baseCurrency]);

  // Free plan caps the total accounts held. Shows the limit message and
  // returns false when the cap is reached.
  const canAddAccount = () => {
    const access = checkFeature('accounts', allAccounts.length);
    if (!access.allowed) showLimitAlert('accounts', access);
    return access.allowed;
  };

  const submitEditor = (data) => {
    if (editor.mode === 'newGroup') {
      setEditor({ mode: 'firstAccount', group: data });
      return;
    }
    let done = false;
    if (editor.mode === 'firstAccount') {
      if (!canAddAccount()) return;
      const group = addAccountGroup(editor.group);
      if (!group) return;
      done = !!addAccount({ ...data, groupId: group.id });
    } else if (editor.mode === 'editGroup') {
      done = !!updateAccountGroup(editor.group.id, data);
    } else if (editor.mode === 'addAccount') {
      done = !!addAccount({ ...data, groupId: editor.group.id });
    } else if (editor.mode === 'editAccount') {
      done = !!updateAccount(editor.account.id, data);
    }
    if (done) setEditor(null);
  };

  return (
    <View style={styles.root}>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {allAccounts.length > 0 ? (
          <View style={styles.tiles}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>CASH AND BANK</Text>
              <Text
                style={[styles.tileValue, { color: totals.cash < 0 ? themeColors.accent.expense : themeColors.accent.income }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatMoneyDisplay(totals.cash, baseCurrency)}
              </Text>
            </View>
            {totals.cards > 0 ? (
              <View style={styles.tile}>
                <Text style={styles.tileLabel}>CARD DUES</Text>
                <Text
                  style={[styles.tileValue, { color: themeColors.accent.expense }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {formatMoneyDisplay(totals.dues, baseCurrency)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {(accountGroups ?? []).length === 0 ? (
          <View style={styles.emptyState}>
            <EmptyIllustration kind="account" color={themeColors.accent.primary} size={96} />
            <Text style={styles.emptyStateTitle}>No groups yet</Text>
          </View>
        ) : null}

        {(accountGroups ?? []).map((group) => (
          <GroupCard
            key={group.id}
            group={group}
            accounts={accountsByGroup?.[group.id] ?? []}
            balances={balances}
            goalNotes={goalNotes}
            baseCurrency={baseCurrency}
            fxRates={fxRates}
            onAddAccount={() => {
              if (canAddAccount()) setEditor({ mode: 'addAccount', group });
            }}
            onEditAccount={(account) => setEditor({ mode: 'editAccount', group, account })}
            onDeleteAccount={(accountId) => {
              const account = (storedAccounts ?? []).find((a) => a.id === accountId);
              const index = (storedAccounts ?? []).findIndex((a) => a.id === accountId);
              const groupIndex = (accountGroups ?? []).findIndex((g) => g.id === group.id);
              const isLast = (accountsByGroup?.[group.id] ?? []).length <= 1;
              const doDelete = () => {
                deleteAccount(accountId);
                // An empty group is not allowed; it comes back as a suggestion.
                if (isLast) deleteAccountGroup(group.id);
                if (account) {
                  showUndoableToast({
                    message: `Deleted ${account.label}`,
                    onUndo: () => restoreAccount(account, index, isLast ? group : null, groupIndex),
                  });
                }
              };
              // Say what still uses the account before it goes: deleting
              // leaves those records pointing at "Deleted account" and drops
              // its balance from your totals.
              const lines = accountUsageLines(
                accountUsage(accountId, { income, expenses, investments, transfers, rules, planned, loans, goals }),
                (n) => formatMoneyDisplay(n, baseCurrency, { exact: true }),
              );
              if (lines.length === 0) {
                doDelete();
                return;
              }
              showDialog(
                `Delete ${account?.label ?? 'this account'}?`,
                `It still has ${lines.join(', ')}.

Those stay, but will show as "Deleted account", and its balance leaves your totals and Net Worth. To keep them, edit them to another account first.`,
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete anyway', style: 'destructive', onPress: doDelete },
                ],
              );
            }}
            onEditGroup={() => setEditor({ mode: 'editGroup', group })}
            onDeleteGroup={deleteAccountGroup}
          />
        ))}

        {suggestedGroups.length > 0 ? (
          <View style={styles.suggestRow}>
            {suggestedGroups.map((preset) => (
              <TouchableOpacity
                key={preset.id}
                style={styles.suggestChip}
                onPress={() => setEditor({ mode: 'firstAccount', group: preset })}
                accessibilityRole="button"
                accessibilityLabel={`Add ${preset.label} group`}
              >
                <Text style={styles.suggestChipText}>+ {preset.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        ) : null}
      </ScrollView>

      {editor ? (
        <Modal visible animationType="slide" statusBarTranslucent onRequestClose={() => setEditor(null)}>
          <EditorForm
            key={editor.mode}
            {...editorFormProps(editor)}
            defaultCurrency={baseCurrency}
            onCancel={() => setEditor(null)}
            onSubmit={submitEditor}
          />
        </Modal>
      ) : null}
    </View>
  );
}

// ----------------------------------------------------------------------------
// GroupCard — one card per account group: a header, then its accounts.
// ----------------------------------------------------------------------------
function GroupCard({
  group,
  accounts,
  balances,
  goalNotes = null,
  baseCurrency,
  fxRates,
  onAddAccount,
  onEditAccount,
  onDeleteAccount,
  onEditGroup,
  onDeleteGroup,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const utilization = summarizeUtilization({ accounts, balances, fxRates, baseCurrency });
  const utilizationPill = utilization && utilizationTone(utilization.level, themeColors);

  const confirmDeleteGroup = () => {
    // Non-empty groups are gated by an alert BEFORE the destructive
    // confirm so the user isn't asked to confirm a delete they can't
    // actually do.
    if (accounts.length > 0) {
      showDialog(
        'Group has accounts',
        `Delete its ${accounts.length} account${accounts.length === 1 ? '' : 's'} first.`,
      );
      return;
    }
    showDialog(
      'Delete this group?',
      group.label,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => onDeleteGroup(group.id),
        },
      ],
    );
  };

  const openGroupMenu = () => {
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ['Edit group', 'Delete group', 'Cancel'],
          destructiveButtonIndex: 1,
          cancelButtonIndex: 2,
        },
        (i) => {
          if (i === 0) onEditGroup();
          else if (i === 1) confirmDeleteGroup();
        },
      );
    } else {
      showDialog(group.label, undefined, [
        { text: 'Edit group', onPress: onEditGroup },
        { text: 'Delete group', style: 'destructive', onPress: confirmDeleteGroup },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  return (
    <View style={styles.groupCard}>
      <View style={styles.groupHeader}>
        <View style={[styles.groupDot, { backgroundColor: group.color }]} />
        <Text style={styles.groupTitle} numberOfLines={1}>
          {group.label}
        </Text>
        {utilization ? (
          <View style={[styles.pill, { backgroundColor: utilizationPill.background }]}>
            <Text style={[styles.pillText, { color: utilizationPill.foreground }]}>
              {`${Math.round(utilization.pct)}% of limits used`}
            </Text>
          </View>
        ) : accounts.length > 1 ? (
          <Text style={styles.small}>{accounts.length} accounts</Text>
        ) : null}
        <TouchableOpacity
          onPress={openGroupMenu}
          hitSlop={8}
          style={styles.groupMoreBtn}
          accessibilityRole="button"
          accessibilityLabel="Group options"
        >
          <AppIcon name="more-vertical" size={16} color={themeColors.text.muted} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>

      {accounts.length === 0 ? (
        <Text style={styles.emptyGroupHint}>No accounts yet.</Text>
      ) : null}

      {accounts.map((acc) => (
        <View key={acc.id} style={styles.rowDivider}>
          <SwipeableAccountRow
            account={acc}
            baseCurrency={baseCurrency}
            currentBalance={balances.get(acc.id)}
            goalNote={goalNotes?.get(acc.id) ?? null}
            onEdit={() => onEditAccount(acc)}
            onDelete={() => onDeleteAccount(acc.id)}
          />
        </View>
      ))}

      <TouchableOpacity
        onPress={onAddAccount}
        activeOpacity={0.7}
        style={styles.addAccountRow}
        accessibilityRole="button"
        accessibilityLabel={`Add account to ${group.label}`}
      >
        <AppIcon name="plus" size={14} color={themeColors.accent.primary} strokeWidth={2.6} />
        <Text style={styles.link}>Add account</Text>
      </TouchableOpacity>
    </View>
  );
}

// ----------------------------------------------------------------------------
// SwipeableAccountRow — same gesture pattern as CategoriesScreen's
// SwipeableCategoryRow (see comments there for the PanResponder
// rationale). Kept as a separate component (rather than a shared one)
// because the row content is different and inlining keeps the two
// screens independently maintainable.
// ----------------------------------------------------------------------------
function SwipeableAccountRow({ account, baseCurrency, currentBalance, goalNote = null, onEdit, onDelete }) {
  const belowMin = isBelowMinimum(currentBalance, account.minBalance);
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const isCard = account.groupId === CREDIT_GROUP_ID;
  const utilization = isCard ? computeUtilization(currentBalance, account.creditLimit) : null;
  const utilTone = utilization && utilizationTone(utilization.level, themeColors);

  const accCurrency = account.currency ?? baseCurrency;
  const isForeign   = accCurrency !== baseCurrency;
  const maskedNumber = maskAccountNumber(account.accountNumber);
  // Every new account stores a date, so a zero opening balance says nothing.
  const hasOpeningBalance = account.openingBalanceDate != null && Number(account.openingBalance) !== 0;
  const hasReconciliation = account.reconciledAt != null;

  const translateX = useRef(new Animated.Value(0)).current;
  const openRef    = useRef(false);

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
      onStartShouldSetPanResponder:      () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > SWIPE_THRESHOLD &&
        Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS,
      onMoveShouldSetPanResponderCapture: (_, g) =>
        Math.abs(g.dx) > SWIPE_THRESHOLD &&
        Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS,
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
      onPanResponderTerminate: snapClosed,
    }),
  ).current;

  return (
    <View style={styles.rowWrap}>
      {/* Red pill behind — anchored to the right edge, full row height. */}
      <View style={styles.deleteBehind}>
        <TouchableOpacity
          style={styles.deleteBehindTap}
          onPress={() => {
            snapClosed();
            onDelete();
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Delete account"
        >
          <AppIcon name="trash-2" size={18} color={themeColors.text.onHero} strokeWidth={2.2} />
          <Text style={styles.deleteBehindText}>Delete</Text>
        </TouchableOpacity>
      </View>

      <Animated.View
        style={[
          styles.rowSurface,
          { transform: [{ translateX }] },
        ]}
        {...panResponder.panHandlers}
      >
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => {
            // If the row is open, first tap just closes it. Second
            // tap (once closed) fires the actual edit. Same UX as
            // iOS Mail / Splitwise.
            if (openRef.current) {
              snapClosed();
              return;
            }
            onEdit();
          }}
          style={styles.rowInner}
        >
          <CategoryIcon category={tileOf(account)} size={40} />
          <View style={styles.rowMain}>
            <View style={styles.rowTop}>
              <Text style={styles.rowLabel} numberOfLines={1}>
                {account.label}
                {maskedNumber ? <Text style={styles.rowAside}>{`  ${maskedNumber}`}</Text> : null}
                {isForeign ? <Text style={styles.rowAside}>{`  ${accCurrency}`}</Text> : null}
              </Text>
              <Text style={[styles.rowAmount, currentBalance < 0 && styles.rowAmountNegative]}>
                {formatMoneyDisplay(currentBalance, accCurrency, { exact: true })}
              </Text>
            </View>
            {goalNote?.linkedTo ? (
              <Text style={styles.small}>Linked to {goalNote.linkedTo}</Text>
            ) : null}
            {goalNote?.setAside > 0 ? (
              <Text style={styles.small}>
                {formatMoneyDisplay(goalNote.setAside, accCurrency, { exact: true })} set aside for goals ·{' '}
                {formatMoneyDisplay(Math.max(0, (currentBalance ?? 0) - goalNote.setAside), accCurrency, { exact: true })} free
              </Text>
            ) : null}
            {hasOpeningBalance ? (
              <Text style={styles.small}>
                Opening {formatMoneyDisplay(account.openingBalance, accCurrency, { exact: true })}
                {` · ${formatShortDate(account.openingBalanceDate)}`}
              </Text>
            ) : null}
            {normalizeMinBalance(account.minBalance) != null ? (
              <Text style={[styles.small, belowMin && styles.minBalanceWarn]}>
                {belowMin ? 'Below minimum of ' : 'Keeps a minimum of '}
                {formatMoneyDisplay(account.minBalance, accCurrency, { exact: true })}
              </Text>
            ) : null}
            {utilization ? (
              <>
                <View style={styles.utilTrack}>
                  <View
                    style={[
                      styles.utilFill,
                      { width: `${Math.min(100, utilization.pct)}%`, backgroundColor: utilTone.bar },
                    ]}
                  />
                </View>
                <View style={styles.utilFoot}>
                  <View style={[styles.pill, { backgroundColor: utilTone.background }]}>
                    <Text style={[styles.pillText, { color: utilTone.foreground }]}>
                      {`${Math.round(utilization.pct)}% used`}
                    </Text>
                  </View>
                  <Text style={styles.small}>
                    Limit {formatMoneyDisplay(utilization.limit, accCurrency, { exact: true })}
                  </Text>
                </View>
              </>
            ) : null}
            {isCard && !utilization ? (
              <View style={styles.utilFoot}>
                <Text style={styles.small}>No limit set</Text>
                <Text style={styles.link}>Add limit</Text>
              </View>
            ) : null}
            {hasReconciliation ? (
              <View style={styles.reconciliationRow}>
                <StatusBadge status="reconciled" />
                <Text style={styles.small}>
                  {formatShortDate(account.reconciledAt)}
                </Text>
              </View>
            ) : null}
          </View>
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

// ----------------------------------------------------------------------------
// EditorForm — full-screen add/edit page for groups and accounts.
// `isAccount` adds the currency, balance and account-number fields.
// ----------------------------------------------------------------------------
function EditorForm({
  title,
  hint = null,
  nameLabel,
  onSubmit,
  onCancel,
  placeholderName = 'Name',
  defaultEmoji = '',
  defaultColor = COLOR_PALETTE[7],
  initialLabel = '',
  initialEmoji = '',
  initialColor,
  submitLabel = 'Add',
  isAccount = false,
  showReconciliation = false,
  initialMinBalance = null,
  showCreditLimit = false,
  initialCreditLimit = null,
  initialAccountNumber = null,
  initialCurrency = null,
  defaultCurrency = null,
  initialOpeningBalance = '',
  initialOpeningBalanceDate = null,
  initialReconciliationBalance = '',
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [label, setLabel] = useState(initialLabel);
  const [emoji, setEmoji] = useState(initialEmoji);
  const [color, setColor] = useState(initialColor ?? defaultColor);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [currency, setCurrency] = useState(
    initialCurrency ?? defaultCurrency ?? null,
  );
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const [openingBalance, setOpeningBalance] = useState(String(initialOpeningBalance ?? ''));
  const [openingBalanceDate, setOpeningBalanceDate] = useState(() => {
    if (initialOpeningBalanceDate) {
      const d = new Date(initialOpeningBalanceDate);
      if (!Number.isNaN(d.getTime())) return d;
    }
    return new Date();
  });
  // Accounts saved without an opening date (the default Cash account, old
  // migrations) count every movement. Stamping "today" on an unrelated edit
  // would hide their history, so only send a date the user actually picked.
  const [openingDateTouched, setOpeningDateTouched] = useState(false);
  const [showBalanceDatePicker, setShowBalanceDatePicker] = useState(false);
  const [reconciliationBalance, setReconciliationBalance] = useState(String(initialReconciliationBalance ?? ''));
  const [accountNumber, setAccountNumber] = useState(formatAccountNumberInput(initialAccountNumber));
  const [minOn, setMinOn] = useState(normalizeMinBalance(initialMinBalance) != null);
  const [minValue, setMinValue] = useState(String(normalizeMinBalance(initialMinBalance) ?? ''));
  const [creditLimit, setCreditLimit] = useState(String(normalizeCreditLimit(initialCreditLimit) ?? ''));
  const [formError, setFormError] = useState(null);

  const tile = tileOf({ emoji: emoji || defaultEmoji, color, label });
  const symbol = currencyMeta(currency ?? defaultCurrency).symbol;

  const handleSubmit = () => {
    const trimmed = label.trim();
    if (!trimmed) {
      setFormError('Please enter a name.');
      return;
    }
    if (
      showReconciliation
      && reconciliationBalance.trim()
      && !Number.isFinite(Number(reconciliationBalance))
    ) {
      setFormError('Enter a valid number to reconcile this account.');
      return;
    }
    if (isAccount && minOn && normalizeMinBalance(minValue) == null) {
      setFormError('Enter a minimum balance above 0, or turn it off.');
      return;
    }
    if (showCreditLimit && creditLimit.trim() && normalizeCreditLimit(creditLimit) == null) {
      setFormError('Enter a credit limit above 0, or leave it empty.');
      return;
    }
    setFormError(null);
    const payload = {
      label: trimmed,
      emoji: emoji.trim() || defaultEmoji || '📌',
      color,
    };
    if (isAccount) {
      if (currency) payload.currency = currency;
      const openingChanged = openingBalance.trim() !== String(initialOpeningBalance ?? '').trim();
      if (openingBalance.trim() && openingChanged) payload.openingBalance = openingBalance.trim();
      if (initialOpeningBalanceDate || openingDateTouched || payload.openingBalance != null) {
        payload.openingBalanceDate = openingBalanceDate.toISOString();
      }
      payload.minBalance = minOn ? normalizeMinBalance(minValue) : null;
      payload.accountNumber = normalizeAccountNumber(accountNumber);
    }
    // Re-sending the saved bank balance would re-stamp reconciledAt as now and
    // hide every movement since the real reconciliation; send only a new one.
    if (
      showReconciliation
      && reconciliationBalance.trim()
      && reconciliationBalance.trim() !== String(initialReconciliationBalance ?? '').trim()
    ) payload.reconciliationBalance = reconciliationBalance.trim();
    if (showCreditLimit) payload.creditLimit = normalizeCreditLimit(creditLimit);
    onSubmit(payload);
  };

  const amountInput = (value, onChangeText, placeholder, accessibilityLabel) => (
    <AmountCalculatorButton value={value} onChangeText={onChangeText}>
      <View style={styles.inputBox}>
        <Text style={styles.inputPrefix}>{symbol}</Text>
        <TextInput
          style={styles.inputInner}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={themeColors.text.muted}
          keyboardType="decimal-pad"
          accessibilityLabel={accessibilityLabel}
        />
      </View>
    </AmountCalculatorButton>
  );

  return (
    <KeyboardAvoidingView
      style={[styles.editorRoot, { paddingTop: insets.top }]}
      behavior="padding"
    >
      <View style={styles.editorHeader}>
        <TouchableOpacity
          onPress={onCancel}
          hitSlop={8}
          style={styles.editorBack}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <AppIcon name="chevron-left" size={24} color={themeColors.accent.primary} />
        </TouchableOpacity>
        <Text style={styles.editorTitle} numberOfLines={1}>{title}</Text>
      </View>

      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.editorBody}
        keyboardShouldPersistTaps="handled"
      >
        {hint ? <Text style={styles.small}>{hint}</Text> : null}

        {formError ? (
          <View style={styles.formErrorBanner} accessibilityRole="alert">
            <AppIcon name="alert-triangle" size={16} color={styles.formErrorText.color} strokeWidth={2.2} />
            <Text style={styles.formErrorText}>{formError}</Text>
          </View>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>{nameLabel}</Text>
          <TextInput
            style={styles.textInput}
            value={label}
            onChangeText={(value) => {
              setLabel(value);
              if (formError) setFormError(null);
            }}
            placeholder={placeholderName}
            placeholderTextColor={themeColors.text.muted}
            autoFocus={!initialLabel}
            accessibilityLabel={nameLabel}
          />
        </View>

        {isAccount ? (
          <>
            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Currency</Text>
              <TouchableOpacity
                onPress={() => setCurrencyOpen((open) => !open)}
                activeOpacity={0.7}
                style={styles.inputBox}
                accessibilityRole="button"
                accessibilityLabel={`Currency, ${currency ?? defaultCurrency}`}
                accessibilityState={{ expanded: currencyOpen }}
              >
                <Text style={styles.inputValue}>{currency ?? defaultCurrency}</Text>
                <AppIcon
                  name={currencyOpen ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={themeColors.text.muted}
                />
              </TouchableOpacity>
              {currencyOpen ? (
                <View style={styles.chips}>
                  {CURRENCIES.map((c) => {
                    const selected = (currency ?? defaultCurrency) === c.code;
                    return (
                      <TouchableOpacity
                        key={c.code}
                        onPress={() => {
                          setCurrency(c.code);
                          setCurrencyOpen(false);
                        }}
                        style={[styles.chip, selected && styles.chipSelected]}
                        activeOpacity={0.7}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.chipText, selected && styles.chipTextSelected]}>
                          {c.code} {c.symbol}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}
              <Text style={styles.small}>Totals use {defaultCurrency ?? 'INR'}.</Text>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Opening balance</Text>
              {amountInput(openingBalance, setOpeningBalance, '0', 'Opening balance')}
              <Text style={styles.small}>Not counted as income.</Text>
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>As of</Text>
              <TouchableOpacity
                onPress={() => setShowBalanceDatePicker(true)}
                activeOpacity={0.7}
                style={styles.inputBox}
                accessibilityRole="button"
                accessibilityLabel="Opening balance date"
              >
                <Text style={styles.inputValue}>
                  {formatShortDate(openingBalanceDate.toISOString())}
                </Text>
                <AppIcon name="calendar" size={18} color={themeColors.text.muted} />
              </TouchableOpacity>
              {showBalanceDatePicker && (
                <DateTimePicker
                  value={openingBalanceDate}
                  mode="date"
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  maximumDate={new Date()}
                  onChange={(event, selected) => {
                    if (Platform.OS !== 'ios') setShowBalanceDatePicker(false);
                    if (event?.type === 'dismissed') return;
                    if (selected) {
                      setOpeningBalanceDate(selected);
                      setOpeningDateTouched(true);
                    }
                  }}
                />
              )}
            </View>

            {showCreditLimit ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Credit limit</Text>
                {amountInput(creditLimit, setCreditLimit, 'e.g. 200000', 'Credit limit')}
                <Text style={styles.small}>Shows how much of the limit you have used.</Text>
              </View>
            ) : null}

            <View style={styles.field}>
              <View style={styles.switchCard}>
                <Text style={styles.switchLabel}>Keep a minimum balance</Text>
                <Switch
                  value={minOn}
                  onValueChange={setMinOn}
                  trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent.primary }}
                  thumbColor={minOn ? themeColors.text.inverse : themeColors.bg.surface}
                  accessibilityLabel="Keep a minimum balance"
                />
              </View>
              {minOn ? amountInput(minValue, setMinValue, 'e.g. 5000', 'Minimum balance') : null}
            </View>

            <View style={styles.field}>
              <Text style={styles.fieldLabel}>Account number (optional)</Text>
              <TextInput
                style={styles.textInput}
                value={accountNumber}
                onChangeText={(text) => setAccountNumber(formatAccountNumberInput(text))}
                placeholder="e.g. 1234 5678 9012"
                placeholderTextColor={themeColors.text.muted}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={42}
                accessibilityLabel="Account number, optional"
              />
            </View>

            {showReconciliation ? (
              <View style={styles.field}>
                <Text style={styles.fieldLabel}>Bank balance</Text>
                {amountInput(reconciliationBalance, setReconciliationBalance, '0', 'Bank balance')}
                <Text style={styles.small}>Compare with your bank to find missing entries.</Text>
              </View>
            ) : null}
          </>
        ) : null}

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Icon</Text>
          <TouchableOpacity
            onPress={() => setPickerOpen(true)}
            activeOpacity={0.7}
            style={styles.iconRow}
            accessibilityRole="button"
            accessibilityLabel="Change icon"
          >
            <CategoryIcon category={tile} size={40} />
            <Text style={styles.link}>Change icon</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Colour</Text>
          <View style={styles.swatches} accessibilityRole="radiogroup">
            {COLOR_PALETTE.map((c) => {
              const selected = c === color;
              return (
                <TouchableOpacity
                  key={c}
                  onPress={() => setColor(c)}
                  style={[
                    styles.swatch,
                    { backgroundColor: c },
                    selected && styles.swatchSelected,
                  ]}
                  activeOpacity={0.7}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Color swatch ${c}`}
                />
              );
            })}
          </View>
        </View>
      </ScrollView>

      <View style={[styles.editorActions, { paddingBottom: Math.max(16, insets.bottom + 10) }]}>
        <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onCancel} />
        <View style={styles.flex}>
          <AppButton label={submitLabel} onPress={handleSubmit} />
        </View>
      </View>

      <CategoryIconPickerSheet
        visible={pickerOpen}
        icon={tile.icon}
        emoji={tile.emoji}
        onClose={() => setPickerOpen(false)}
        onDone={(pick) => {
          setEmoji(emojiFromPick(pick));
          setPickerOpen(false);
        }}
      />
    </KeyboardAvoidingView>
  );
}

// ----------------------------------------------------------------------------
// Styles
// ----------------------------------------------------------------------------
const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  flex: { flex: 1, minWidth: 0 },

  scroll:        { flex: 1 },
  scrollContent: { padding: 16, paddingTop: 4, paddingBottom: 48, gap: 14 },

  headerAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    height: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    backgroundColor: c.accent.primarySoft,
  },
  headerAddText: { fontSize: 13.5, fontWeight: '700', color: c.accent.primary },

  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },

  tiles: { flexDirection: 'row', gap: 12 },
  tile: {
    flex: 1,
    minWidth: 0,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  tileLabel: { fontSize: 10.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  tileValue: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, fontVariant: ['tabular-nums'], marginTop: 4 },

  suggestRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  suggestChip: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: c.border.subtle,
  },
  suggestChipText: { fontSize: 13, fontWeight: '700', color: c.text.secondary },

  formErrorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: c.state.errorSurface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: withAlpha(c.accent.expense, 0.27),
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  formErrorText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    color: c.state.errorSurfaceText,
  },

  emptyState: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderStyle: 'dashed',
    padding: 20,
    alignItems: 'center',
  },
  emptyStateTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: c.text.primary,
  },

  // ---- Group card ----
  groupCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 13,
    paddingLeft: 14,
    paddingRight: 8,
    backgroundColor: c.bg.canvas,
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
  },
  groupDot: { width: 12, height: 12, borderRadius: 4 },
  groupTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: c.text.primary,
  },
  groupMoreBtn: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
  },
  addAccountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 12,
  },
  emptyGroupHint: {
    fontSize: 12.5,
    color: c.text.secondary,
    textAlign: 'center',
    paddingVertical: 16,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: c.border.subtle,
  },

  // ---- Swipeable account row ----
  rowWrap: {
    overflow: 'hidden',
  },
  deleteBehind: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0,
    width: SWIPE_ACTION_WIDTH,
    backgroundColor: c.accent.expense,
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
  rowInner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 13,
    gap: 12,
  },
  rowMain: { flex: 1, minWidth: 0 },
  rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  rowLabel: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },
  rowAside: { fontSize: 13, fontWeight: '400', color: c.text.muted },
  rowAmount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], color: c.text.primary },
  rowAmountNegative: { color: c.accent.expense },
  minBalanceWarn: { color: c.accent.expense, fontWeight: '700' },
  utilTrack: { height: 7, borderRadius: 4, backgroundColor: c.bg.surfaceAlt, overflow: 'hidden', marginTop: 8 },
  utilFill: { height: 7, borderRadius: 4 },
  utilFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 6 },
  reconciliationRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 },

  // ---- Editor page ----
  editorRoot: { flex: 1, backgroundColor: c.bg.canvas },
  editorHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 56, paddingHorizontal: 14 },
  editorBack: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  editorTitle: { flex: 1, fontSize: 20, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  editorBody: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 20, gap: 16 },
  editorActions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 10 },

  field: { gap: 6 },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  textInput: {
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
    fontSize: 16,
    fontWeight: '600',
    color: c.text.primary,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 50,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  inputPrefix: { fontSize: 16, fontWeight: '700', color: c.text.muted },
  inputInner: { flex: 1, padding: 0, fontSize: 16, fontWeight: '600', color: c.text.primary },
  inputValue: { flex: 1, fontSize: 16, fontWeight: '600', color: c.text.primary },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },

  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  switchLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: c.text.primary },

  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: {
    width: 30, height: 30, borderRadius: 15,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchSelected: { borderColor: c.text.primary },
});

// Year only when it isn't this year: "1 Apr", "1 Apr 2024".
function formatShortDate(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
}
