// Activity and search: one screen. The list is the timeline of everything;
// the search box and type chips on top narrow it (ActivitySearchPane).
import { useEffect, useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import ActivitySearchPane from '../components/ActivitySearchPane';
import EditTransactionModal from '../components/EditTransactionModal';
import { useNetWorth } from '../contexts/NetWorthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { formatMoney } from '../lib/currency';
import {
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
import { deleteVoiceNote } from '../lib/voiceNotes';
import { spacing } from '../lib/theme';

export default function ActivityTimelineScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const {
    expenses, income, investments,
    addTransaction, updateTransaction, deleteTransaction,
  } = useTransactions();
  const { accounts, accountGroups, categories, baseCurrency, setBrokerDefaultForSubCategory } = useSettings();
  const { addOpeningPosition, removeOpeningPosition, removeOpeningPositionsForInstrument } = usePortfolio();
  const { unhidePortfolioSymbol } = useNetWorth();
  const { showToast, showUndoableToast } = useToast();
  // Opened from a search button: put the cursor in the search box.
  const autoFocusSearch = route?.params?.mode === 'search';
  // The transaction (income/expense/investment) currently open for editing,
  // opened directly from a Timeline/Find tap instead of navigating to the
  // Transactions tab and leaving the user stranded there after closing —
  // see the note above `openItem` for why transfers/loans still navigate.
  const [editingTx, setEditingTx] = useState(null); // { item, type } | null

  // A narrowed list another screen asked for (Health → Possible duplicates):
  // { title, keys: ['expense:<id>', …] }. Cleared with "Show all".
  const [focus, setFocus] = useState(route?.params?.focus ?? null);

  useEffect(() => {
    setFocus(route?.params?.focus ?? null);
  }, [route?.params?.focus]);

  const clearFocus = () => {
    setFocus(null);
    navigation.setParams({ focus: undefined });
  };

  const focusKeys = useMemo(() => (focus?.keys ? new Set(focus.keys) : null), [focus]);

  const typeList = (type) => (type === 'income' ? income : type === 'investment' ? investments : expenses);

  // Mirrors TransactionsList.js's handleSaveEdit — investment edits that
  // change instrument/broker or touch an opening position need the same
  // lot-sync bookkeeping, so this follows that logic exactly rather than a
  // simplified re-guess (see lib/portfolioHoldings.js for the shared
  // investmentBrokerKey/investmentSymbolKey/hasOtherInvestmentLogs helpers).
  const handleSaveTx = (updated) => {
    const { item: editing, type } = editingTx;
    if (type === 'investment') {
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
          && !hasOtherInvestmentLogs(investments, {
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
          && !hasOtherInvestmentLogs(investments, {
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

  // Mirrors TransactionsList.js's softDeleteWithUndo — delete immediately,
  // offer a 5s undo toast, only actually clean up the voice-note file (and,
  // for investments, only re-derive opening-position lots) once undone.
  const handleDeleteTx = () => {
    if (!editingTx) return;
    const { item, type } = editingTx;

    if (type === 'investment') {
      if (item.openingPosition) {
        removeSavedOpeningLots(item.openingPosition, removeOpeningPosition);
      } else if (item.instrumentSymbol && item.brokerId) {
        const hasOtherLogs = investments.some((tx) =>
          tx.id !== item.id
          && tx.instrumentSymbol
          && String(tx.instrumentSymbol).toUpperCase() === String(item.instrumentSymbol).toUpperCase()
          && tx.brokerId === item.brokerId,
        );
        if (!hasOtherLogs) {
          removeOpeningPositionsForInstrument(item.brokerId, item.instrumentSymbol);
        }
      }
    }
    deleteTransaction(type, item.id, { cleanupFiles: false });

    const UNDO_MS = 5000;
    let undone = false;
    const audioFile = item.voiceNote?.file;
    const cleanupTimer = setTimeout(() => {
      if (!undone && audioFile) deleteVoiceNote(audioFile);
    }, UNDO_MS + 500);

    const cat = (categories[type] ?? []).find((c) => c.id === item.categoryId);
    const label = cat
      ? `${cat.label} ${formatMoney(item.amount, item.currency ?? baseCurrency)}`
      : formatMoney(item.amount, item.currency ?? baseCurrency);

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
  };

  return (
    <View style={styles.screen}>
      {focus && (
        <View style={styles.focusBanner}>
          <View style={styles.focusCopy}>
            <Text style={styles.focusTitle}>{focus.title}</Text>
            <Text style={styles.focusHint}>Tap an entry to open it, then delete the extra copy.</Text>
          </View>
          <TouchableOpacity
            onPress={clearFocus}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Show all activity"
          >
            <Text style={styles.focusClear}>Show all</Text>
          </TouchableOpacity>
        </View>
      )}
      <ActivitySearchPane
        key={autoFocusSearch ? 'search' : 'list'}
        navigation={navigation}
        autoFocusSearch={autoFocusSearch}
        focusKeys={focusKeys}
        onOpenItem={(tx, type) => setEditingTx({ item: tx, type })}
      />

      {editingTx && (
        <EditTransactionModal
          visible
          item={editingTx.item}
          type={editingTx.type}
          categories={categories[editingTx.type] ?? []}
          accounts={accounts}
          accountGroups={accountGroups}
          accentColor={
            editingTx.type === 'income' ? colors.accent.income
              : editingTx.type === 'investment' ? colors.accent.investment
              : colors.accent.expense
          }
          onClose={() => setEditingTx(null)}
          onSave={handleSaveTx}
          onDelete={handleDeleteTx}
        />
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  focusBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm, marginHorizontal: spacing.lg, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, backgroundColor: c.state.warningSurface },
  focusCopy: { flex: 1, minWidth: 0 },
  focusTitle: { fontSize: 14, fontWeight: '700', color: c.state.warningSurfaceText },
  focusHint: { fontSize: 12.5, lineHeight: 17, color: c.state.warningSurfaceText },
  focusClear: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
