// ----------------------------------------------------------------------------
// BrokersScreen
//
// Dedicated Brokers manager. Same shape / gesture language as
// CategoriesScreen + AccountsScreen so the "settings hub → dedicated
// screen" pattern feels consistent across the app.
//
// Why this exists as its own concept (as opposed to reusing Accounts):
//
//   * An Account is where CASH lives (HDFC Savings, Cash wallet, ...).
//     Every transaction — income, expense, investment — pulls from one.
//   * A Broker is where INVESTMENTS live (Zerodha, Groww, ICICI Direct).
//     Investment transactions have BOTH a source account (money left
//     HDFC) AND a broker (holding lives at Zerodha).
//
// Modelling them separately keeps the "from X → to Y" mental model of
// an investment transaction honest and unlocks two features that would
// be lossy under a merged model: broker-CSV reconciliation ("logged
// ₹4.2L to Zerodha, CSV says ₹4.05L — ₹15K gap") and per-broker
// analytics ("by broker" pie in Reports).
//
// Screen shape:
//
//   * One card with a row per broker: tile, name, usage line, holdings
//     value. Tap to edit in a bottom sheet; swipe left to delete.
//   * Built-in brokers (Zerodha / Groww / ...) CANNOT be deleted —
//     protects historical transactions and imported holdings that
//     reference them by id. They can still be renamed / recoloured.
//     Brokers the user added carry a "Custom" pill.
//   * An "Add a broker" card under the list adds one by name.
//   * "Reset to built-in brokers" sits quietly at the bottom of the page
//     and is confirmed before anything changes.
// ----------------------------------------------------------------------------

import { useMemo, useRef, useState } from 'react';
import {
  Animated,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import CategoryIconPickerSheet from '../components/CategoryIconPickerSheet';
import FormScreen from '../components/FormScreen';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { EmptyState as VisualEmptyState } from '../components/UiPrimitives';
import { BROKERS, COLOR_PALETTE } from '../constants';
import { emojiFromPick, tileOf } from '../lib/accountIcons';
import { formatMoneyDisplay } from '../lib/currency';
import { withAlpha } from '../lib/colorAlpha';
import { radii } from '../lib/theme';
import { showDialog } from '../lib/dialog';

// Swipe-to-delete tuning — kept identical to Categories / Accounts so
// the gesture feel is consistent across every management screen.
const SWIPE_ACTION_WIDTH = 80;
const SWIPE_THRESHOLD    = 8;
const SWIPE_ANGLE_BIAS   = 1.5;

const NEW_BROKER_EMOJI = '🏦';

// Built-in brokers ship with a coloured-dot emoji, which is a placeholder
// rather than a choice, so those get the chart icon.
function brokerTile(broker) {
  const seed = BROKERS.find((b) => b.id === broker.id);
  if (seed && seed.emoji === broker.emoji) {
    return { icon: 'trending-up', color: broker.color, label: broker.label };
  }
  return tileOf(broker);
}

// ----------------------------------------------------------------------------
// Screen root
// ----------------------------------------------------------------------------
export default function BrokersScreen() {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const {
    brokers,
    addBroker,
    updateBroker,
    deleteBroker,
    restoreBroker,
    resetBrokersToDefaults,
    baseCurrency,
  } = useSettings();
  const { summary } = usePortfolio();
  const { investments } = useTransactions();
  const { showUndoableToast } = useToast();

  // Local UI state
  const [newName, setNewName] = useState('');
  const [newNameError, setNewNameError] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const editingBroker = (brokers ?? []).find((b) => b.id === editingId) ?? null;

  // Usage per broker id. Transactions are counted here; the holdings count
  // and value come from the portfolio summary, which already drops opening
  // rows that a broker import has replaced.
  const usage = useMemo(() => {
    const bag = {}; // brokerId -> { tx, holdings, value }
    const entry = (id) => {
      bag[id] = bag[id] ?? { tx: 0, holdings: 0, value: 0 };
      return bag[id];
    };
    for (const tx of investments ?? []) {
      if (tx.brokerId) entry(tx.brokerId).tx += 1;
    }
    for (const row of summary?.byBroker ?? []) {
      if (!row.broker) continue;
      entry(row.broker).holdings = row.count;
      entry(row.broker).value = row.value;
    }
    return bag;
  }, [investments, summary]);

  const submitNew = () => {
    if (!newName.trim()) {
      setNewNameError('Please enter a name.');
      return;
    }
    const created = addBroker({ label: newName, emoji: NEW_BROKER_EMOJI, color: COLOR_PALETTE[7] });
    if (created) {
      setNewName('');
      setNewNameError(null);
    }
  };

  const confirmReset = () => {
    showDialog(
      'Reset brokers?',
      'This will REPLACE your current broker list with the built-in defaults (Zerodha, Groww, Upstox, ICICI Direct, HDFC Sec, Kotak, 5paisa, Angel One, Motilal Oswal, Sharekhan, MF-CAS, Other). Every custom broker you added will be permanently removed, and every rename / recolour of a built-in will revert.\n\nExisting transactions and holdings keep their broker IDs — any that referenced a deleted custom broker will simply show the raw id.\n\nConsider backing up first (Settings → Backup). This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Reset',  style: 'destructive', onPress: () => resetBrokersToDefaults() },
      ],
    );
  };

  // Swipe, then tap Delete: gone at once, with Undo in the message.
  // Transactions and holdings keep the broker id, so Undo links them again.
  const deleteWithUndo = (broker) => {
    const index = (brokers ?? []).findIndex((b) => b.id === broker.id);
    if (!deleteBroker(broker.id)) return;
    showUndoableToast({
      message: `Deleted ${broker.label}`,
      onUndo: () => restoreBroker(broker, index),
    });
  };


  return (
    <View style={styles.root}>
      <FormScreen style={styles.scroll} contentContainerStyle={styles.scrollContent}>
        {(brokers ?? []).length === 0 ? (
          <VisualEmptyState
            hero
            illustration="broker"
            icon="briefcase"
            title="No brokers yet"
            body="Tag where each investment is held to group portfolio views by platform."
            hint="Add one below, or restore the built-in list."
          />
        ) : (
          <>
            <View style={styles.card}>
              {(brokers ?? []).map((broker, index) => (
                <SwipeableBrokerRow
                  key={broker.id}
                  broker={broker}
                  usage={usage[broker.id]}
                  baseCurrency={baseCurrency}
                  divided={index > 0}
                  onEdit={() => setEditingId(broker.id)}
                  onDelete={() => deleteWithUndo(broker)}
                />
              ))}
            </View>
            <Text style={[styles.small, styles.hint]}>
              Tap a broker to edit it. Swipe a custom broker left to delete it; built-in ones can only be renamed.
            </Text>
          </>
        )}

        <View style={[styles.card, styles.addCard]}>
          <Text style={styles.sectionLabel}>ADD A BROKER</Text>
          <View style={styles.field}>
            <Text style={styles.label}>Broker name</Text>
            <TextInput
              style={styles.input}
              value={newName}
              onChangeText={(value) => {
                setNewName(value);
                if (newNameError) setNewNameError(null);
              }}
              placeholder="e.g. Upstox"
              placeholderTextColor={themeColors.text.muted}
              accessibilityLabel="Broker name"
            />
            {newNameError ? <Text style={styles.errorText} accessibilityRole="alert">{newNameError}</Text> : null}
          </View>
          <AppButton label="Add broker" onPress={submitNew} />
        </View>

        <TouchableOpacity
          onPress={confirmReset}
          hitSlop={8}
          style={styles.resetLink}
          accessibilityRole="button"
        >
          <AppIcon name="rotate-ccw" size={14} color={themeColors.text.muted} />
          <Text style={styles.resetLinkText}>Reset to built-in brokers</Text>
        </TouchableOpacity>
      </FormScreen>

      {editingBroker ? (
        <BrokerEditSheet
          key={editingBroker.id}
          broker={editingBroker}
          onClose={() => setEditingId(null)}
          onSubmit={(data) => {
            const ok = updateBroker(editingBroker.id, data);
            if (ok) setEditingId(null);
          }}
        />
      ) : null}
    </View>
  );
}

// ----------------------------------------------------------------------------
// SwipeableBrokerRow — flat row for a single broker. Mirrors the gesture
// pattern in AccountsScreen / CategoriesScreen so all three screens
// feel identical. Built-in brokers still animate on swipe but the reveal
// button shows a lock affordance + a "can't delete" toast instead of a
// destructive red pill.
// ----------------------------------------------------------------------------
function SwipeableBrokerRow({ broker, usage, baseCurrency, divided, onEdit, onDelete }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const use = usage ?? { tx: 0, holdings: 0, value: 0 };
  const isBuiltIn = !!broker.builtIn;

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
      onStartShouldSetPanResponder:        () => false,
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
        const base  = openRef.current ? -SWIPE_ACTION_WIDTH : 0;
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

  let usageLine = 'Not used yet';
  if (use.holdings) usageLine = `${use.holdings} holding${use.holdings === 1 ? '' : 's'}`;
  else if (use.tx) usageLine = `${use.tx} investment${use.tx === 1 ? '' : 's'} logged`;

  const handleDeletePress = () => {
    snapClosed();
    if (isBuiltIn) {
      showDialog(
        'Built-in broker',
        `${broker.label} is a built-in broker and can't be deleted (protects data that references it). You can still rename it or change its icon / colour by tapping the row.`,
      );
      return;
    }
    onDelete();
  };

  return (
    <View style={[styles.rowWrap, divided && styles.rowDivider]}>
      {/* Behind pill — red for custom brokers, muted/lock for built-ins.
          The tap still fires so the user gets an explanation rather than
          a silent "why isn't this working". */}
      <View
        style={[
          styles.deleteBehind,
          isBuiltIn && styles.deleteBehindLocked,
        ]}
      >
        <TouchableOpacity
          style={styles.deleteBehindTap}
          onPress={handleDeletePress}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={isBuiltIn ? 'Built-in broker (locked)' : 'Delete broker'}
        >
          <AppIcon
            name={isBuiltIn ? 'info' : 'trash-2'}
            size={18}
            color={themeColors.text.onHero}
            strokeWidth={2.2}
          />
          <Text style={styles.deleteBehindText}>
            {isBuiltIn ? 'Locked' : 'Delete'}
          </Text>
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
            if (openRef.current) {
              snapClosed();
              return;
            }
            onEdit();
          }}
          style={styles.rowInner}
        >
          <CategoryIcon category={brokerTile(broker)} size={40} />
          <View style={styles.rowMain}>
            <View style={styles.rowTitleLine}>
              <Text style={styles.rowLabel} numberOfLines={1}>
                {broker.label}
              </Text>
              {!isBuiltIn ? (
                <View style={styles.pill}>
                  <Text style={styles.pillText}>Custom</Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.small} numberOfLines={1}>{usageLine}</Text>
          </View>
          {use.holdings ? (
            <Text style={styles.amount}>{formatMoneyDisplay(use.value, baseCurrency)}</Text>
          ) : null}
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

// ----------------------------------------------------------------------------
// BrokerEditSheet — bottom sheet for a broker's name, icon and colour.
// ----------------------------------------------------------------------------
function BrokerEditSheet({ broker, onSubmit, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [label, setLabel] = useState(broker.label);
  const [emoji, setEmoji] = useState(broker.emoji);
  const [color, setColor] = useState(broker.color ?? COLOR_PALETTE[7]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [formError, setFormError] = useState(null);
  const tile = brokerTile({ ...broker, label, emoji, color });

  const handleSubmit = () => {
    const trimmed = label.trim();
    if (!trimmed) {
      setFormError('Please enter a name.');
      return;
    }
    setFormError(null);
    onSubmit({ label: trimmed, emoji, color });
  };

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
            <View style={styles.handle} />
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>Edit broker</Text>
              <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <AppIcon name="x" size={20} color={themeColors.text.muted} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.sheetBody} contentContainerStyle={styles.sheetBodyContent} keyboardShouldPersistTaps="handled">
              {formError ? (
                <View style={styles.formErrorBanner} accessibilityRole="alert">
                  <AppIcon name="alert-triangle" size={16} color={styles.formErrorText.color} strokeWidth={2.2} />
                  <Text style={styles.formErrorText}>{formError}</Text>
                </View>
              ) : null}

              <View style={styles.field}>
                <Text style={styles.label}>Broker name</Text>
                <TextInput
                  style={styles.input}
                  value={label}
                  onChangeText={(value) => {
                    setLabel(value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Broker name"
                  placeholderTextColor={themeColors.text.muted}
                  accessibilityLabel="Broker name"
                />
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Icon</Text>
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
                <Text style={styles.label}>Colour</Text>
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

            <View style={styles.actions}>
              <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onClose} />
              <View style={styles.flex}>
                <AppButton label="Save" onPress={handleSubmit} />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>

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
    </Modal>
  );
}

// ----------------------------------------------------------------------------
// Styles
// ----------------------------------------------------------------------------
const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  flex: { flex: 1, minWidth: 0 },

  scroll:        { flex: 1 },
  scrollContent: { padding: 16, paddingTop: 4, paddingBottom: 48, gap: 16 },

  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  addCard: { padding: 16, gap: 12 },
  hint: { paddingHorizontal: 4, marginTop: -6 },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  field: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  input: {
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
  errorText: { fontSize: 12.5, fontWeight: '600', color: c.state.errorText },

  resetLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 4 },
  resetLinkText: { fontSize: 13, fontWeight: '600', color: c.text.muted },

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

  // ---- Swipeable broker row ----
  rowWrap: {
    overflow: 'hidden',
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: c.border.subtle,
  },
  deleteBehind: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0,
    width: SWIPE_ACTION_WIDTH,
    backgroundColor: c.accent.expense,
    justifyContent: 'center',
    alignItems: 'center',
  },
  deleteBehindLocked: {
    // Muted rather than danger-red for built-ins — the pill is an
    // informational affordance ("can't delete"), not destructive.
    backgroundColor: c.text.muted,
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
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  rowMain: { flex: 1, minWidth: 0 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowLabel: { fontSize: 15, fontWeight: '600', color: c.text.primary, flexShrink: 1 },
  amount: { fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'], color: c.text.primary },
  pill: { borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: c.accent.primarySoft },
  pillText: { fontSize: 11.5, fontWeight: '700', color: c.accent.primary },

  // ---- Edit sheet ----
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    maxHeight: '90%',
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sheetTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  sheetBody: { flexGrow: 0, flexShrink: 1 },
  sheetBodyContent: { gap: 12 },
  iconRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  swatch: {
    width: 30, height: 30, borderRadius: 15,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchSelected: { borderColor: c.text.primary },
  actions: { flexDirection: 'row', gap: 10 },
});
