// ----------------------------------------------------------------------------
// TransfersScreen — the main screen for the Transfers feature.
//
// Layout:
//   ┌────────────────────────────────────────────┐
//   │  HERO: Move money — between your accounts  │
//   └────────────────────────────────────────────┘
//
//   [ + New transfer ]  (opens inline form)
//
//   Summary (moved, in base currency), Top routes between your own accounts,
//   then the row list grouped by day (sticky headers).
//
// Actions:
//   - + New   → inline TransferForm at top
//   - Tap row → bottom-sheet Modal with the same TransferForm in edit mode
//   - swipe left → Delete, then undo-toast; reverses NetWorth + expense side effects
// ----------------------------------------------------------------------------

import { useCallback, useLayoutEffect, useMemo, useRef, useState, useEffect } from 'react';
import {
  DeviceEventEmitter,
  Modal,
  Pressable,
  ScrollView,
  SectionList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import TransferForm from '../components/TransferForm';
import AppIcon from '../components/AppIcon';
import SwipeableDeleteRow from '../components/SwipeableDeleteRow';
import TransactionDayHeader from '../components/TransactionDayHeader';
import { useDateFilter } from '../contexts/DateFilterContext';
import MoneySummaryCard from '../components/MoneySummaryCard';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useTheme, useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { categoryTint } from '../lib/categoryIcons';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import { useToast } from '../contexts/ToastContext';
import { useConfirmSheet } from '../contexts/ConfirmSheetContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useLoans } from '../contexts/LoansContext';
import { useRecurring } from '../contexts/RecurringContext';
import {
  KIND_META,
  kindLabel,
  topTransferRoutes,
  transferAmountInBase,
  transferCurrency,
  transferSubtitle,
} from '../lib/transfers';
import { findItemInDaySections, groupItemsByDay } from '../lib/transactionDayGroups';
import { sortByCreatedAtDesc } from '../lib/transactionSort';
import { radii, spacing } from '../lib/theme';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import { accountCurrencyMismatchMessage, formatMoney as formatLoanMoney } from '../lib/loans';
import { withAlpha } from '../lib/colorAlpha';
import KeyboardSafeView from '../components/KeyboardSafeView';


export default function TransfersScreen({ navigation, route, embedded = false }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const { transfers, addTransfer, updateTransfer, deleteTransfer } =
    useTransfers();
  const { deleteEvent, loans, logEmi } = useLoans();
  const { addRule } = useRecurring();
  const { accounts, accountGroups, baseCurrency, fxRates } = useSettings();
  const { assets, liabilities } = useNetWorth();
  const { showToast, showUndoableToast } = useToast();
  const { confirm } = useConfirmSheet();
  const { filterByRange, label: rangeLabel } = useDateFilter();
  const [showAccountFilter, setShowAccountFilter] = useState(false);

  const focusId = route?.params?.focusId ?? null;
  const listRef = useRef(null);
  const focusedRef = useRef(false); // guard: only auto-open once per focusId
  useEffect(() => {
    focusedRef.current = false;
  }, [focusId]);

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState(null); // full transfer object OR null
  const [fromState, setFromAccountId] = useState(null);
  const [toState, setToAccountId] = useState(null);
  // On the Money tab these are set from its filter sheet.
  const fromAccountId = embedded ? (route?.params?.fromAccountId ?? null) : fromState;
  const toAccountId = embedded ? (route?.params?.toAccountId ?? null) : toState;
  const clearAccountFilters = () => {
    route?.params?.onClearAccounts?.();
    setFromAccountId(null);
    setToAccountId(null);
  };

  const dateFilteredTransfers = useMemo(
    () => sortByCreatedAtDesc(filterByRange(transfers)),
    [transfers, filterByRange],
  );

  const filteredTransfers = useMemo(() => {
    return dateFilteredTransfers.filter((transfer) => {
      if (fromAccountId && transfer.accountId !== fromAccountId) return false;
      if (toAccountId && transfer.targetAccountId !== toAccountId) return false;
      return true;
    });
  }, [dateFilteredTransfers, fromAccountId, toAccountId]);

  // Filter to only Money Lent assets and Personal Loan liabilities for the
  // form's linkable picker. Anything else in NetWorth (houses, gold, etc.)
  // is not a candidate for transfer repayments.
  const lentAssets = useMemo(
    () => assets.filter((a) => a.categoryId === 'lent'),
    [assets],
  );
  // Any liability is repayable in principle — we don't filter to just
  // 'borrowed' because users might repay any type of loan (home, car, etc.).
  const anyLiabilities = liabilities;

  useLayoutEffect(() => {
    if (embedded || !navigation?.setOptions) return;
    navigation.setOptions({
      headerRight: () =>
        !creating && !editing ? (
          <TouchableOpacity
            onPress={() => setCreating(true)}
            hitSlop={12}
            style={{ paddingHorizontal: 8 }}
            accessibilityRole="button"
            accessibilityLabel="Add transfer"
          >
            <AppIcon
              name="plus"
              size={22}
              color={themeColors.text.primary}
              strokeWidth={2.4}
            />
          </TouchableOpacity>
        ) : null,
    });
  }, [navigation, creating, editing, themeColors.text.primary, embedded]);

  // Embedded in Transactions tab — FAB opens add form via the same bus
  // Income/Expense use for `transactions:openAdd`.
  useEffect(() => {
    if (!embedded) return undefined;
    const sub = DeviceEventEmitter.addListener(
      'transactions:openAdd',
      (payload) => {
        if (payload?.type !== 'transfer') return;
        setCreating(true);
        setEditing(null);
      },
    );
    return () => sub.remove();
  }, [embedded]);

  useEffect(() => {
    if (!embedded) return undefined;
    DeviceEventEmitter.emit(
      'transactions:modalOpen',
      creating || editing !== null,
    );
    return () => {
      DeviceEventEmitter.emit('transactions:modalOpen', false);
    };
  }, [embedded, creating, editing]);

  const handleAdd = (values) => {
    const formalLoan = values.kind === 'loan_repayment'
      ? loans.find((loan) => loan.linkedLiabilityId === values.linkedNetWorthId)
      : null;
    if (formalLoan) {
      const loanResult = logEmi(formalLoan.id, {
        date: values.createdAt,
        amount: values.amount,
        note: values.note,
        accountId: values.accountId,
        // Keep the interest the user entered instead of re-deriving it.
        statementInterest: Number(values.interestAmount) > 0 ? values.interestAmount : undefined,
      });
      if (!loanResult.ok) {
        showToast(errorMessage(loanResult.reason, loanResult), { variant: 'error', duration: 3500 });
        return;
      }
      setCreating(false);
      showToast('Loan repayment tracked', { variant: 'success', duration: 1800 });
      return;
    }
    const { repeat, ...transferValues } = values;
    const res = addTransfer(transferValues);
    if (!res.ok) {
      showToast(errorMessage(res.reason), { variant: 'error' });
      return;
    }
    setCreating(false);
    if (repeat) {
      // The transfer just saved is the first occurrence; the rule books the
      // ones after it (RecurringTransferSync).
      const rule = addRule({
        type: 'transfer',
        amount: transferValues.amount,
        accountId: transferValues.accountId,
        targetAccountId: transferValues.targetAccountId,
        note: transferValues.note,
        tags: transferValues.tags,
        frequency: repeat.frequency,
        startDate: new Date(transferValues.createdAt),
        backfillPast: false,
        firstOccurrenceRecorded: true,
      });
      if (rule) {
        // Tie the first transfer to its rule, so deleting the rule can take it too.
        updateTransfer(res.transfer.id, { recurringRuleId: rule.id });
        showToast('Transfer saved · repeats ' + repeat.frequency, { variant: 'success', duration: 2000 });
      } else {
        showToast('Transfer saved, but the repeat rule could not be created.', { variant: 'warning', duration: 3500 });
      }
      return;
    }
    showToast('Transfer saved', { variant: 'success', duration: 1500 });
  };

  const handleSaveEdit = (values) => {
    if (!editing) return;
    const res = updateTransfer(editing.id, values);
    if (!res.ok) {
      showToast(errorMessage(res.reason), { variant: 'error' });
      return;
    }
    setEditing(null);
    showToast('Transfer updated', { variant: 'success', duration: 1500 });
  };

  // Swipe, then tap Delete: the tap is the confirmation; the toast offers Undo.
  const handleDelete = async (transfer) => {
    const label = kindLabel(transfer.kind);

    // Formal-loan repayments are projections of an EMI/prepayment event.
    // Delete the owning event so the loan timeline, outstanding principal,
    // transfer row and linked interest expense are reconciled together.
    // That cannot be undone, so it is the one swipe delete that still asks.
    if (transfer.linkedLoanId && transfer.linkedLoanEventId) {
      const ok = await confirm({
        title: 'Delete this loan repayment?',
        message: `${label} · ${formatMoneyCurrency(transfer.amount, transferCurrency(transfer, accounts, baseCurrency))}\n\nThe loan's payment and its interest entry are removed too. This cannot be undone.`,
        confirmLabel: 'Delete',
        destructive: true,
      });
      if (!ok) return;
      const loanResult = deleteEvent(transfer.linkedLoanId, transfer.linkedLoanEventId);
      if (!loanResult.ok) {
        showToast(errorMessage(loanResult.reason), { variant: 'error', duration: 3000 });
        return;
      }
      if (editing?.id === transfer.id) setEditing(null);
      showToast('Loan repayment and linked expense deleted', {
        variant: 'success',
        duration: 2200,
      });
      return;
    }

    // Delete BEFORE showing the toast so the row is already gone visually.
    // The delete method reverses linked NetWorth + interest-expense impacts.
    // Undo re-creates via addTransfer (which re-applies the same impacts),
    // giving us idempotent restore without needing to snapshot linked-item
    // state ourselves.
    //
    // deleteTransfer now returns { ok, transfer?, reason? } so it can refuse
    // (e.g. base lend/borrow with child repayments still linked). Surface
    // the refusal as a toast; the caller-side flow is unchanged otherwise.
    const res = deleteTransfer(transfer.id);
    if (!res.ok) {
      showToast(errorMessage(res.reason), { variant: 'error', duration: 3000 });
      return;
    }
    const removed = res.transfer;
    if (editing?.id === transfer.id) setEditing(null);

    showUndoableToast({
      message: `Deleted ${label} · ${formatMoneyCurrency(transfer.amount, transferCurrency(transfer, accounts, baseCurrency))}`,
      onUndo: () => {
        addTransfer({
          kind: removed.kind,
          amount: removed.amount,
          accountId: removed.accountId,
          targetAccountId: removed.targetAccountId,
          counterpartyName: removed.counterpartyName,
          linkedNetWorthId: removed.linkedNetWorthId,
          interestAmount: removed.interestAmount,
          note: removed.note,
          tags: removed.tags,
          voiceNote: removed.voiceNote,
          createdAt: removed.createdAt,
        });
      },
    });
  };

  // Each transfer's amount is in its source account's currency, so totals
  // convert every row to the base currency before adding.
  const inBase = useCallback(
    (t) => transferAmountInBase(t, accounts, fxRates, baseCurrency) || 0,
    [accounts, fxRates, baseCurrency],
  );
  const movedBetween = useMemo(
    () => filteredTransfers
      .filter((transfer) => transfer.kind === 'internal_transfer')
      .reduce((sum, transfer) => sum + inBase(transfer), 0),
    [filteredTransfers, inBase],
  );
  const onlyLent = filteredTransfers.every((transfer) => transfer.kind === 'internal_transfer' || transfer.kind === 'lend');
  const movedOtherLabel = onlyLent ? 'Lent to people' : 'Loans and IOUs';

  const totalMoved = useMemo(
    () => filteredTransfers.reduce((sum, t) => sum + inBase(t), 0),
    [filteredTransfers, inBase],
  );

  // Item 3: where money moves between your own accounts, for the period.
  const topRoutes = useMemo(
    () => topTransferRoutes(filteredTransfers, { accounts, fxRates, baseCurrency }),
    [filteredTransfers, accounts, fxRates, baseCurrency],
  );
  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label ?? 'Account removed';

  const daySections = useMemo(
    () => groupItemsByDay(filteredTransfers, {
      sumAmount: inBase,
    }),
    [filteredTransfers, inBase],
  );

  return (
    <KeyboardSafeView>
      <>
        <SectionList
          ref={listRef}
          style={styles.screen}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
          sections={daySections}
          keyExtractor={(item) => item.id}
          stickySectionHeadersEnabled
          renderSectionHeader={({ section }) => (
            <TransactionDayHeader
              title={section.title}
              subtitle={section.subtitle}
              total={section.total}
              baseCurrency={baseCurrency}
            />
          )}
          renderItem={({ item, index, section }) => (
            <TransferRow
              first={index === 0}
              last={index === section.data.length - 1}
              transfer={item}
              accounts={accounts}
              baseCurrency={baseCurrency}
              highlighted={focusId != null && item.id === focusId}
              onPress={() => {
                setCreating(false);
                setEditing(item);
              }}
              onDelete={() => handleDelete(item)}
            />
          )}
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
            if (!loc) return;
            focusedRef.current = true;
            const focusedTransfer = daySections[loc.sectionIndex]?.data?.[loc.itemIndex];
            setTimeout(() => {
              listRef.current?.scrollToLocation({
                sectionIndex: loc.sectionIndex,
                itemIndex: loc.itemIndex,
                animated: true,
                viewPosition: 0.3,
              });
              // Same fix as TransactionsList: open it directly instead of
              // just scrolling to + highlighting the row.
              if (focusedTransfer) {
                setCreating(false);
                setEditing(focusedTransfer);
              }
            }, 60);
          }}
          ListHeaderComponent={
            <>

              {!creating ? (
                <MoneySummaryCard verb="Moved" amount={formatMoneyCurrency(totalMoved, baseCurrency)}>
                  <Text style={styles.summaryNote}>Transfers between your own accounts do not count as income or spending.</Text>
                  <View style={styles.summaryTiles}>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Between accounts</Text>
                      <Text style={styles.summaryTileValue} numberOfLines={1}>{formatMoneyCurrency(movedBetween, baseCurrency)}</Text>
                    </View>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>{movedOtherLabel}</Text>
                      <Text style={styles.summaryTileValue} numberOfLines={1}>{formatMoneyCurrency(totalMoved - movedBetween, baseCurrency)}</Text>
                    </View>
                  </View>
                </MoneySummaryCard>
              ) : null}

              {!creating && topRoutes.length > 0 ? (
                <View style={styles.routesCard}>
                  <Text style={styles.routesTitle}>TOP ROUTES</Text>
                  {topRoutes.map((r, i) => {
                    const active = fromAccountId === r.fromAccountId && toAccountId === r.toAccountId;
                    const content = (
                      <>
                        <View style={styles.routeCopy}>
                          <Text style={styles.routeName} numberOfLines={1}>
                            {accountLabel(r.fromAccountId)} → {accountLabel(r.toAccountId)}
                          </Text>
                          <Text style={styles.routeMeta}>
                            {r.count} transfer{r.count === 1 ? '' : 's'}{active ? ' · showing only these' : ''}
                          </Text>
                        </View>
                        <Text style={styles.routeAmount} numberOfLines={1}>{formatMoneyCurrency(r.total, baseCurrency)}</Text>
                      </>
                    );
                    // On the standalone screen a tap filters the list to this
                    // route (tap again to clear). Embedded in the Money tab the
                    // account filter belongs to that tab's sheet, so it's read-only.
                    return embedded ? (
                      <View key={r.key} style={[styles.routeRow, i > 0 && styles.routeDivider]}>{content}</View>
                    ) : (
                      <TouchableOpacity
                        key={r.key}
                        style={[styles.routeRow, i > 0 && styles.routeDivider, active && styles.routeRowActive]}
                        onPress={() => {
                          if (active) {
                            setFromAccountId(null);
                            setToAccountId(null);
                          } else {
                            setFromAccountId(r.fromAccountId);
                            setToAccountId(r.toAccountId);
                          }
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`${accountLabel(r.fromAccountId)} to ${accountLabel(r.toAccountId)}, ${r.count} transfers. ${active ? 'Tap to show all.' : 'Tap to show only these.'}`}
                      >
                        {content}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}

              {!embedded && accounts.length > 0 && !creating ? (
                <TouchableOpacity onPress={() => setShowAccountFilter((value) => !value)} hitSlop={8} style={styles.filterToggle} accessibilityRole="button">
                  <Text style={styles.filterToggleText}>{showAccountFilter ? 'Hide account filter' : 'Filter by account'}</Text>
                </TouchableOpacity>
              ) : null}

              {!embedded && accounts.length > 0 && (showAccountFilter || fromAccountId || toAccountId) && (
                <TransferAccountFilter
                  accounts={accounts}
                  fromAccountId={fromAccountId}
                  toAccountId={toAccountId}
                  onChangeFrom={setFromAccountId}
                  onChangeTo={setToAccountId}
                  onClear={() => {
                    setFromAccountId(null);
                    setToAccountId(null);
                  }}
                />
              )}

              {creating && (
                <TransferForm
                  accounts={accounts}
                  accountGroups={accountGroups}
                  assets={lentAssets}
                  liabilities={anyLiabilities}
                  loans={loans}
                  onSubmit={handleAdd}
                  onCancel={() => setCreating(false)}
                />
              )}

            </>
          }
          ListEmptyComponent={
            transfers.length === 0 && !creating ? (
              <EmptyState />
            ) : transfers.length > 0 && filteredTransfers.length === 0 && !creating ? (
              fromAccountId || toAccountId ? (
                <FilterEmptyState
                  onClear={clearAccountFilters}
                />
              ) : (
                <RangeEmptyState rangeLabel={rangeLabel} />
              )
            ) : null
          }
          ListFooterComponent={
            filteredTransfers.length > 0 ? (
              <Text style={styles.footer}>
                Transfers between your accounts do not count as income or expenses.
                Loan balances, EMIs, and money lent to a person live under Loans.
              </Text>
            ) : null
          }
        />

        {/* Edit modal — bottom-sheet-ish full-screen modal. Uses the same
            TransferForm in edit mode. Kind and linked-item picker are locked
            inside the form itself; amount/interest edits flow through
            updateTransfer which applies deltas to the linked NetWorth item
            and interest expense automatically. */}
        <Modal
          visible={!!editing}
          transparent
          animationType="slide"
          onRequestClose={() => setEditing(null)}
        >
          <KeyboardSafeView withHeader={false}>
          <View style={styles.modalBackdrop}>
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={() => setEditing(null)}
              accessibilityRole="button"
              accessibilityLabel="Dismiss edit"
            />
            <SafeAreaView style={styles.modalSheet}>
              <View style={styles.modalHandle} />
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>Edit transfer</Text>
                <TouchableOpacity
                  onPress={() => editing && handleDelete(editing)}
                  style={styles.modalDeleteBtn}
                  accessibilityRole="button"
                  accessibilityLabel="Delete this transfer"
                >
                  <Text style={styles.modalDeleteText}>Delete</Text>
                </TouchableOpacity>
              </View>
              <ScrollView
                contentContainerStyle={styles.modalScroll}
                keyboardShouldPersistTaps="handled"
              >
                {editing && (
                  <TransferForm
                    key={editing.id}
                    initialValues={editing}
                    accounts={accounts}
                    accountGroups={accountGroups}
                    assets={lentAssets}
                    liabilities={anyLiabilities}
                    loans={loans}
                    onSubmit={handleSaveEdit}
                    onCancel={() => setEditing(null)}
                  />
                )}
              </ScrollView>
            </SafeAreaView>
          </View>
          </KeyboardSafeView>
        </Modal>
      </>
    </KeyboardSafeView>
  );
}

// ----------------------------------------------------------------------------
// Sub-components
// ----------------------------------------------------------------------------

function TransferRow({ transfer, accounts, baseCurrency, onPress, onDelete, highlighted, first, last }) {
  const styles = useThemedStyles(makeStyles);
  const { colors: themeColors, isDark } = useTheme();
  const km = KIND_META[transfer.kind];
  const tile = categoryTint(km?.color ?? themeColors.accent.transfer, isDark);
  const rowTitle = transfer.note?.trim()
    || (transfer.counterpartyName && transfer.kind !== 'internal_transfer'
      ? `${kindLabel(transfer.kind)} · ${transfer.counterpartyName}`
      : kindLabel(transfer.kind));
  const currency = transferCurrency(transfer, accounts, baseCurrency);
  const principalAmount = transfer.kind === 'loan_repayment'
    ? Math.max(0, (Number(transfer.amount) || 0) - (Number(transfer.interestAmount) || 0))
    : null;

  return (
    <SwipeableDeleteRow
      onPress={onPress}
      onDelete={onDelete}
      deleteLabel={`Delete ${kindLabel(transfer.kind)}`}
      wrapStyle={[styles.rowWrap, first && styles.rowWrapFirst, last && styles.rowWrapLast]}
      contentStyle={[styles.row, !first && styles.rowDivider, highlighted && styles.rowHighlighted]}
    >
      <View style={[styles.rowTile, { backgroundColor: tile.background }]}>
        <AppIcon name={km?.icon ?? 'arrow-right-left'} size={20} color={tile.foreground} />
      </View>
      <View style={styles.rowMiddle}>
        <Text style={styles.rowKind} numberOfLines={1}>{rowTitle}</Text>
        <Text style={styles.rowSub} numberOfLines={1}>
          {transferSubtitle(transfer, accounts)}{transfer.linkedLoanId || transfer.kind === 'lend' ? ' · Tracked in Loans' : ''}
        </Text>
        {principalAmount != null && (
          <Text style={styles.rowPrincipal} numberOfLines={2}>
            Principal paid {formatMoneyCurrency(principalAmount, currency)}
            {transfer.interestAmount > 0
              ? ` · Interest ${formatMoneyCurrency(transfer.interestAmount, currency)}`
              : ''}
          </Text>
        )}
        {transfer.tags && transfer.tags.length > 0 && (
          <View style={styles.rowTagsRow}>
            {transfer.tags.slice(0, 4).map((t) => (
              <View key={t} style={styles.rowTag}>
                <Text style={styles.rowTagText}>#{t}</Text>
              </View>
            ))}
            {transfer.tags.length > 4 && (
              <Text style={styles.rowTagOverflow}>+{transfer.tags.length - 4}</Text>
            )}
          </View>
        )}
      </View>
      <View style={styles.rowRight}>
        <Text style={styles.rowAmount}>{formatMoneyCurrency(transfer.amount, currency)}</Text>
      </View>
    </SwipeableDeleteRow>
  );
}

function TransferAccountFilter({
  accounts,
  fromAccountId,
  toAccountId,
  onChangeFrom,
  onChangeTo,
  onClear,
}) {
  const styles = useThemedStyles(makeStyles);
  const filterActive = fromAccountId != null || toAccountId != null;

  const renderRow = (label, selectedId, onSelect) => (
    <View style={styles.filterRow}>
      <Text style={styles.filterLabel}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filterChips}
      >
        <TouchableOpacity
          onPress={() => onSelect(null)}
          style={[styles.filterChip, selectedId == null && styles.filterChipActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: selectedId == null }}
          accessibilityLabel={`${label}: all accounts`}
        >
          <Text style={[styles.filterChipText, selectedId == null && styles.filterChipTextActive]}>
            All
          </Text>
        </TouchableOpacity>
        {accounts.map((account) => {
          const active = selectedId === account.id;
          return (
            <TouchableOpacity
              key={account.id}
              onPress={() => onSelect(active ? null : account.id)}
              style={[styles.filterChip, active && styles.filterChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${label}: ${account.label}`}
            >
              <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                {account.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <View style={styles.filterCard}>
      <View style={styles.filterHeader}>
        <View style={styles.filterTitleRow}>
          <Text style={styles.filterTitle}>Filter by account</Text>
        </View>
        {filterActive && (
          <TouchableOpacity
            onPress={onClear}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Clear account filters"
          >
            <Text style={styles.filterClear}>Clear</Text>
          </TouchableOpacity>
        )}
      </View>
      {renderRow('From', fromAccountId, onChangeFrom)}
      {renderRow('To', toAccountId, onChangeTo)}
      <Text style={styles.filterHint}>
        From matches the source account. To applies to between-account transfers.
      </Text>
    </View>
  );
}

function FilterEmptyState({ onClear }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.filterEmpty}>
      <Text style={styles.filterEmptyTitle}>No transfers match these accounts</Text>
      <Text style={styles.filterEmptyBody}>
        Try a different from/to combination, or clear the filter to see all transfers.
      </Text>
      <TouchableOpacity
        onPress={onClear}
        style={styles.filterEmptyBtn}
        accessibilityRole="button"
        accessibilityLabel="Clear account filters"
      >
        <Text style={styles.filterEmptyBtnText}>Clear filters</Text>
      </TouchableOpacity>
    </View>
  );
}

function RangeEmptyState({ rangeLabel }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.filterEmpty}>
      <Text style={styles.filterEmptyTitle}>Nothing in {rangeLabel}</Text>
      <Text style={styles.filterEmptyBody}>
        Try a different period above, or clear the account filter.
      </Text>
    </View>
  );
}

function EmptyState() {
  return (
    <VisualEmptyState
      hero
      illustration="transfer"
      icon="arrow-right-left"
      title="No transfers yet"
      body="Transfer cash between your own accounts. For a loan or money lent, use Loans."
      hint="Start with (+) to record your first transfer."
    />
  );
}

// ----------------------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------------------

function errorMessage(reason, result) {
  return {
    invalid_amount:       'Enter a positive amount.',
    amount_exceeds_balance: `That is more than the loan requires. The most you can repay on this date is ${formatLoanMoney(result?.maxPayable ?? 0)}.`,
    account_currency_mismatch: accountCurrencyMismatchMessage(result),
    transfer_failed:      'The payment could not be applied to your account, so nothing was recorded.',
    invalid_kind:         'Unknown transfer kind.',
    invalid_account_pair: 'Choose two different accounts.',
    missing_linked:       'Pick which asset / liability this affects.',
    linked_not_found:     'That linked item no longer exists.',
    interest_exceeds_amount: 'Interest cannot exceed the total.',
    networth_create_failed:  'Could not create the linked Net Worth item.',
    not_found:            'Transfer no longer exists.',
    // Refusal reasons added by the transfers safety-rails work.
    over_repay:           'Repayment exceeds the remaining balance. Reduce the amount or edit the linked item first.',
    linked_gone:          'The linked Net Worth item was removed. Delete this transfer and re-create it against the correct item.',
    has_child_transfers:  'Delete the child repayment transfers first — they are still linked to this loan.',
    managed_by_loan:      'This entry is managed by its formal loan. Edit or delete it from the Loans screen.',
    event_not_found:      'The linked loan repayment event no longer exists.',
    cannot_delete_disburse: 'The original loan disbursement cannot be deleted as a repayment.',
    loan_closed:           'This loan is already closed.',
    before_disburse:       'Repayment date cannot be before the loan disbursement date.',
    invalid_date:          'Choose a valid repayment date.',
  }[reason] ?? 'Could not save transfer.';
}

// ----------------------------------------------------------------------------
// Styles
// ----------------------------------------------------------------------------
const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: {
    padding: spacing.lg,
    paddingBottom: 60,
    gap: spacing.md,
  },

  filterCard: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: c.border.subtle,
    gap: spacing.sm,
  },
  filterHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  filterTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  filterTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: c.text.primary,
  },
  filterClear: {
    fontSize: 12,
    fontWeight: '700',
    color: c.accent.primary,
  },
  filterRow: {
    gap: 6,
  },
  filterLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: c.text.secondary,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  filterChips: {
    gap: 8,
    paddingRight: spacing.sm,
  },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surfaceAlt,
  },
  filterChipActive: {
    backgroundColor: c.accent.primarySoft,
    borderColor: c.accent.primary,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: c.text.secondary,
  },
  filterChipTextActive: {
    color: c.text.inverse,
  },
  filterHint: {
    fontSize: 11,
    color: c.text.muted,
    lineHeight: 15,
  },
  filterEmpty: {
    backgroundColor: c.bg.surface,
    borderRadius: radii.xl,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  filterEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: c.text.primary,
    textAlign: 'center',
  },
  filterEmptyBody: {
    fontSize: 13,
    color: c.text.secondary,
    textAlign: 'center',
    lineHeight: 19,
    marginTop: spacing.xs,
  },
  filterEmptyBtn: {
    marginTop: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: c.accent.primary,
  },
  filterEmptyBtnText: {
    color: c.text.inverse,
    fontWeight: '700',
    fontSize: 13,
  },

  rowWrap: { overflow: 'hidden', borderLeftWidth: 1, borderRightWidth: 1, borderColor: c.border.subtle, borderRadius: 0 },
  rowWrapFirst: { borderTopWidth: 1, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  rowWrapLast: { borderBottomWidth: 1, borderBottomLeftRadius: 18, borderBottomRightRadius: 18, marginBottom: 12 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.bg.surface, paddingVertical: 12, paddingHorizontal: 14 },
  rowTile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  summaryNote: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  summaryTiles: { flexDirection: 'row', gap: 10 },
  routesCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, paddingTop: 12, marginTop: 12, overflow: 'hidden' },
  routesTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, paddingHorizontal: 14, marginBottom: 4 },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 14 },
  routeRowActive: { backgroundColor: c.accent.primarySoft },
  routeDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  routeCopy: { flex: 1, minWidth: 0 },
  routeName: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  routeMeta: { fontSize: 12, color: c.text.muted, marginTop: 1 },
  routeAmount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  summaryTile: { flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: c.bg.surfaceAlt },
  summaryTileLabel: { fontSize: 12.5, color: c.text.secondary },
  summaryTileValue: { fontSize: 16, fontWeight: '700', marginTop: 2, color: c.text.primary, fontVariant: ['tabular-nums'] },
  filterToggle: { alignSelf: 'flex-end', marginBottom: 8 },
  filterToggleText: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  // Applied when the row is the target of a Search/Activity-navigation
  // focus — mirrors TransactionsList's rowHighlighted.
  rowHighlighted: {
    backgroundColor: withAlpha(c.accent.transfer, 0.14),
    borderColor: c.accent.transfer,
  },
  rowMiddle: { flex: 1, minWidth: 0 },
  rowKind: {
    fontSize: 14,
    fontWeight: '700',
    color: c.text.primary,
  },
  rowSub: {
    fontSize: 12,
    color: c.text.secondary,
    marginTop: 2,
  },
  rowPrincipal: {
    fontSize: 11,
    color: c.text.secondary,
    marginTop: 3,
    fontWeight: '700',
  },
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
  rowRight: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 6,
  },
  rowAmount: {
    fontSize: 15,
    fontWeight: '700',
  },

  footer: {
    color: c.text.muted,
    fontSize: 11,
    marginTop: spacing.md,
    lineHeight: 16,
  },

  // ---- Edit modal ----
  modalBackdrop: {
    flex: 1,
    backgroundColor: c.bg.scrim,
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: c.bg.canvas,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '92%',
    paddingBottom: spacing.md,
  },
  modalHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.border.strong,
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: c.text.primary,
  },
  modalDeleteBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radii.md,
    backgroundColor: c.state.errorSurface,
  },
  modalDeleteText: {
    color: c.state.errorText,
    fontWeight: '700',
    fontSize: 13,
  },
  modalScroll: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing['3xl'],
  },
});
