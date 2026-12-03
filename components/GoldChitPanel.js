import { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import AppIcon from './AppIcon';
import { useConfirmSheet } from '../contexts/ConfirmSheetContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useToast } from '../contexts/ToastContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { formatMoney as formatMoneyCurrency } from '../lib/currency';
import {
  buildClosedChitAssetPayload,
  formatChitGrams,
  openChitInstallmentIds,
  purityLabel,
  summarizeOpenChitSchemes,
} from '../lib/goldChit';
import { setManualGoldRate, useManualGoldRate } from '../lib/manualGoldRate';
import { fetchIndicativeMetalRates } from '../lib/metalRates';
import { radii } from '../lib/theme';
import { goToTab } from '../lib/navigationTabReset';
import { useSheetPadding } from '../hooks/useSheetPadding';
import KeyboardSafeView from './KeyboardSafeView';

export default function GoldChitPanel({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const sheetPad = useSheetPadding(24);
  const themeColors = useThemeColors();
  const { baseCurrency } = useSettings();
  const {
    investments,
    closeGoldChitScheme,
    renameGoldChitScheme,
    deleteTransactionsByIds,
  } = useTransactions();
  const { assets, addAsset, updateAsset } = useNetWorth();
  const { confirm } = useConfirmSheet();
  const { showToast } = useToast();

  const openSchemes = useMemo(
    () => summarizeOpenChitSchemes(investments),
    [investments],
  );

  const [closingScheme, setClosingScheme] = useState(null);
  const [assetName, setAssetName] = useState('');
  const [closing, setClosing] = useState(false);
  // The chit being renamed, and the name being typed.
  const [renaming, setRenaming] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [renameError, setRenameError] = useState('');
  const manualRate = useManualGoldRate();
  const [rateDraft, setRateDraft] = useState(null);

  if (openSchemes.length === 0) return null;

  const rateText = rateDraft ?? (manualRate ? String(manualRate.rate22k) : '');
  const saveRate = async () => {
    const trimmed = rateText.trim();
    const n = Number(trimmed);
    if (trimmed && !(n > 0)) {
      showToast('Enter the 22K rate in ₹ per gram', { variant: 'info' });
      return;
    }
    await setManualGoldRate(trimmed ? n : null);
    setRateDraft(null);
    showToast(trimmed ? 'Gold rate saved · Net Worth updated' : 'Using market reference rate', { variant: 'success' });
  };

  const openCloseModal = (scheme) => {
    setClosingScheme(scheme);
    setAssetName(`${scheme.schemeName} · physical gold`);
  };

  const openRename = (scheme) => {
    setRenaming(scheme);
    setRenameText(scheme.schemeName);
    setRenameError('');
  };

  const saveRename = () => {
    if (!renaming) return;
    const name = renameText.trim().replace(/\s+/g, ' ');
    if (!name) {
      setRenameError('Enter a name.');
      return;
    }
    const taken = openSchemes.some((s) => s.schemeId !== renaming.schemeId
      && s.schemeName.trim().toLocaleLowerCase() === name.toLocaleLowerCase());
    if (taken) {
      setRenameError(`You already have an open chit called "${name}".`);
      return;
    }
    renameGoldChitScheme(renaming.schemeId, name);
    setRenaming(null);
    showToast('Chit renamed', { variant: 'success', duration: 1500 });
  };

  // Deleting a chit removes its pay-ins (and their account debits). The
  // Net Worth sync then drops the chit's gold asset by itself.
  const handleDeleteChit = async (scheme) => {
    const ok = await confirm({
      title: 'Delete this gold chit?',
      message:
        `${scheme.schemeName} · ${scheme.installmentCount} pay-in${scheme.installmentCount === 1 ? '' : 's'}, `
        + `${formatMoneyCurrency(scheme.totalPaid, baseCurrency)} paid.\n\n`
        + 'All its pay-ins are deleted and it leaves Net Worth. Use Close chit instead if you got the gold. This cannot be undone.',
      confirmLabel: 'Delete chit',
      destructive: true,
    });
    if (!ok) return;
    deleteTransactionsByIds('investment', openChitInstallmentIds(investments, scheme.schemeId));
    showToast(`Deleted ${scheme.schemeName}`, { variant: 'success', duration: 1800 });
  };

  const handleCloseChit = async () => {
    if (!closingScheme) return;
    const name = assetName.trim();
    if (!name) {
      showToast('Enter a name for the gold asset', { variant: 'info' });
      return;
    }

    const ok = await confirm({
      title: 'Close gold chit?',
      message:
        `${formatChitGrams(closingScheme.totalGrams)} (${purityLabel(closingScheme.purity)}) will move to Net Worth as physical gold. `
        + `${closingScheme.installmentCount} installment${closingScheme.installmentCount === 1 ? '' : 's'} will be archived from this list.`,
      confirmLabel: 'Close & add gold',
      destructive: false,
    });
    if (!ok) return;

    setClosing(true);
    try {
      let metalRates = null;
      try {
        metalRates = await fetchIndicativeMetalRates();
      } catch {
        metalRates = null;
      }

      const closedPayload = buildClosedChitAssetPayload(closingScheme, {
        name,
        metalRates,
      });

      const linkedAsset = assets.find(
        (a) => a.chitOpen === true && a.linkedChitSchemeId === closingScheme.schemeId,
      );

      let assetId = linkedAsset?.id ?? null;
      if (linkedAsset) {
        updateAsset(linkedAsset.id, closedPayload);
      } else {
        const asset = addAsset(closedPayload);
        if (!asset) {
          showToast('Could not create gold asset', { variant: 'error' });
          return;
        }
        assetId = asset.id;
      }

      closeGoldChitScheme(closingScheme.schemeId, assetId);
      setClosingScheme(null);
      showToast('Chit closed · gold added to Net Worth', {
        variant: 'success',
        duration: 2800,
        actionLabel: 'View',
        onAction: () => goToTab(navigation, 'Invest'),
      });
    } finally {
      setClosing(false);
    }
  };

  return (
    <>
      <View style={styles.wrap}>
        <Text style={styles.title}>Open gold chits</Text>
        <View style={styles.card}>
          <Text style={styles.schemeName}>Today's 22K rate (₹/g)</Text>
          <View style={styles.rateRow}>
            <TextInput
              style={[styles.input, styles.rateInput]}
              value={rateText}
              onChangeText={setRateDraft}
              keyboardType="decimal-pad"
              placeholder="From your jeweller"
              placeholderTextColor={themeColors.text.muted}
              accessibilityLabel="Jeweller 22 karat rate per gram"
            />
            <TouchableOpacity
              style={[styles.closeBtn, rateDraft == null && { opacity: 0.5 }]}
              onPress={saveRate}
              disabled={rateDraft == null}
              accessibilityRole="button"
              accessibilityLabel="Save gold rate"
            >
              <Text style={styles.closeBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.schemePaid}>
            {manualRate
              ? 'Chit value in Net Worth uses this rate. Clear it to go back to the market reference.'
              : 'Not set: Net Worth uses the international reference, which is usually below shop rates. Enter your Salem shop rate to match it.'}
          </Text>
        </View>
        {openSchemes.map((scheme) => (
          <View key={scheme.schemeId} style={styles.card}>
            <View style={styles.cardLead}>
              <View style={styles.iconBadge}>
                <AppIcon name="gem" size={20} color={themeColors.accent.gold} />
              </View>
              <View style={styles.cardText}>
                <Text style={styles.schemeName} numberOfLines={1}>
                  {scheme.schemeName}
                </Text>
                <Text style={styles.schemeMeta}>
                  {formatChitGrams(scheme.totalGrams)} · {purityLabel(scheme.purity)}
                  {' · '}
                  {scheme.installmentCount} pay-in{scheme.installmentCount === 1 ? '' : 's'}
                </Text>
                <Text style={styles.schemePaid}>
                  Paid {formatMoneyCurrency(scheme.totalPaid, baseCurrency)}
                  {' · tracked in Net Worth'}
                </Text>
              </View>
            </View>
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.closeBtn}
                onPress={() => openCloseModal(scheme)}
                accessibilityRole="button"
                accessibilityLabel={`Close chit ${scheme.schemeName}`}
              >
                <Text style={styles.closeBtnText}>Close chit</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.ghostBtn}
                onPress={() => openRename(scheme)}
                accessibilityRole="button"
                accessibilityLabel={`Rename chit ${scheme.schemeName}`}
              >
                <AppIcon name="edit-3" size={14} color={themeColors.text.secondary} />
                <Text style={styles.ghostBtnText}>Rename</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.ghostBtn}
                onPress={() => handleDeleteChit(scheme)}
                accessibilityRole="button"
                accessibilityLabel={`Delete chit ${scheme.schemeName}`}
              >
                <AppIcon name="trash-2" size={14} color={themeColors.accent.expense} />
                <Text style={[styles.ghostBtnText, { color: themeColors.accent.expense }]}>Delete</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>

      <Modal
        visible={closingScheme != null}
        transparent
        animationType="slide"
        onRequestClose={() => setClosingScheme(null)}
      >
        <KeyboardSafeView withHeader={false}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, sheetPad]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Close gold chit</Text>
            {closingScheme && (
              <>
                <Text style={styles.modalHint}>
                  {closingScheme.schemeName} · {formatChitGrams(closingScheme.totalGrams)} {purityLabel(closingScheme.purity)}
                </Text>
                <Text style={styles.label}>Physical gold asset name</Text>
                <TextInput
                  style={styles.input}
                  value={assetName}
                  onChangeText={setAssetName}
                  placeholder="e.g. Tanishq chain from chit"
                  placeholderTextColor={themeColors.text.muted}
                />
                <Text style={styles.modalFoot}>
                  Converts the open chit asset in Net Worth to physical gold. Installments are hidden from Invest but kept in your backup.
                </Text>
                <View style={styles.modalActions}>
                  <TouchableOpacity
                    style={styles.cancelBtn}
                    onPress={() => setClosingScheme(null)}
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.confirmBtn, closing && { opacity: 0.6 }]}
                    onPress={handleCloseChit}
                    disabled={closing}
                  >
                    <Text style={styles.confirmBtnText}>
                      {closing ? 'Saving…' : 'Add to Net Worth'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </>
            )}
          </View>
        </View>
        </KeyboardSafeView>
      </Modal>

      <Modal
        visible={renaming != null}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setRenaming(null)}
      >
        <KeyboardSafeView withHeader={false}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalSheet, sheetPad]}>
            <View style={styles.modalHandle} />
            <Text style={styles.modalTitle}>Rename gold chit</Text>
            <Text style={styles.label}>Chit name</Text>
            <TextInput
              style={styles.input}
              value={renameText}
              onChangeText={(value) => { setRenameText(value); setRenameError(''); }}
              placeholder="e.g. Tanishq 20g gold chit"
              placeholderTextColor={themeColors.text.muted}
              autoCapitalize="words"
              autoFocus
              returnKeyType="done"
              onSubmitEditing={saveRename}
            />
            {renameError ? <Text style={styles.errorText} accessibilityRole="alert">{renameError}</Text> : null}
            <Text style={styles.modalFoot}>
              All pay-ins in this chit and its Net Worth entry use the new name.
            </Text>
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.cancelBtn} onPress={() => setRenaming(null)}>
                <Text style={styles.cancelBtnText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.confirmBtn} onPress={saveRename}>
                <Text style={styles.confirmBtnText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
        </KeyboardSafeView>
      </Modal>
    </>
  );
}

const makeStyles = (c) => ({
  wrap: {
    marginBottom: 14,
    gap: 8,
  },
  title: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 14,
    gap: 10,
  },
  cardLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 13,
    backgroundColor: c.accent.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardText: { flex: 1, minWidth: 0 },
  schemeName: {
    fontSize: 15,
    fontWeight: '600',
    color: c.text.primary,
  },
  schemeMeta: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
  },
  schemePaid: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
  },
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rateInput: { flex: 1, marginBottom: 0 },
  closeBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.pill,
    backgroundColor: c.accent.goldSoft,
    borderWidth: 1,
    borderColor: c.accent.gold,
  },
  closeBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: c.accent.gold,
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  ghostBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: c.text.secondary,
  },
  errorText: {
    fontSize: 12.5,
    color: c.accent.expense,
    marginTop: -4,
    marginBottom: 8,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: c.bg.scrim,
  },
  modalSheet: {
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    padding: 20,
    paddingTop: 10,
    paddingBottom: Platform.OS === 'ios' ? 34 : 24,
  },
  modalHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.border.subtle,
    marginBottom: 14,
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: c.text.primary,
    marginBottom: 6,
  },
  modalHint: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
    marginBottom: 14,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '600',
    color: c.text.muted,
    marginBottom: 6,
  },
  input: {
    minHeight: 50,
    borderWidth: 1,
    borderColor: c.border.subtle,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 16,
    color: c.text.primary,
    backgroundColor: c.bg.surface,
    marginBottom: 10,
  },
  modalFoot: {
    fontSize: 12.5,
    lineHeight: 17,
    color: c.text.secondary,
    marginBottom: 16,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  cancelBtn: {
    paddingHorizontal: 18,
    minHeight: 54,
    justifyContent: 'center',
  },
  cancelBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: c.text.secondary,
  },
  confirmBtn: {
    paddingHorizontal: 20,
    minHeight: 54,
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: c.accent.primary,
  },
  confirmBtnText: {
    fontSize: 15,
    fontWeight: '700',
    color: c.text.inverse,
  },
});
