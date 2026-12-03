// ----------------------------------------------------------------------------
// CategoriesScreen
//
// The Categories manager: one list at a time (Income · Expense · Investment),
// each row showing the category's tile and its first few sub-categories. Tap a
// row to open CategoryDetailScreen; swipe left to delete. Reset-to-defaults
// sits behind the header overflow button because it is destructive and rare.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  PanResponder,
  ScrollView,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppIcon from '../components/AppIcon';
import CategoryIcon from '../components/CategoryIcon';
import SegmentedControl from '../components/SegmentedControl';
import { EmptyState } from '../components/UiPrimitives';
import { useSettings } from '../contexts/SettingsContext';
import { useToast } from '../contexts/ToastContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatSubCategoryLabel } from '../lib/categoryDisplay';
import { showDialog } from '../lib/dialog';

const TYPES = [
  { key: 'income',     label: 'Income' },
  { key: 'expense',    label: 'Expense' },
  { key: 'investment', label: 'Investment' },
];

const TYPE_COPY = {
  income:     {
    resetLabel:    'Reset income categories to defaults',
    deleteWarning: "Past income entries in this category will show 'Unknown'.",
  },
  expense:    {
    resetLabel:    'Reset expense categories to defaults',
    deleteWarning: "Past expenses in this category will show 'Unknown'.",
  },
  investment: {
    resetLabel:    'Reset investment categories to defaults',
    deleteWarning: "Past investments in this category will show 'Unknown'.",
  },
};

const PREVIEW_SUBS = 3;

// Swipe-to-delete tuning constants.
//
// SWIPE_ACTION_WIDTH — how wide the delete action behind the row is. Also
//                      the "snap open" position.
// SWIPE_THRESHOLD    — minimum horizontal delta before a gesture counts as a
//                      swipe (below this, the tap goes through).
// SWIPE_ANGLE_BIAS   — how much more horizontal than vertical the gesture must
//                      be to steal it from the parent ScrollView.
const SWIPE_ACTION_WIDTH = 80;
const SWIPE_THRESHOLD    = 8;
const SWIPE_ANGLE_BIAS   = 1.5;

export default function CategoriesScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { categories, deleteCategory, restoreCategory, resetCategoriesToDefault } = useSettings();
  const { showUndoableToast } = useToast();

  const [activeType, setActiveType] = useState('expense');
  const [menuOpen, setMenuOpen] = useState(false);

  const items = categories?.[activeType] ?? [];
  const copy  = TYPE_COPY[activeType];
  const addCategory = () => navigation.navigate('CategoryEdit', { type: activeType });

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => setMenuOpen(true)}
          hitSlop={12}
          style={{ paddingHorizontal: 8, paddingVertical: 4 }}
          accessibilityRole="button"
          accessibilityLabel="More options"
        >
          <AppIcon name="more-vertical" size={20} color={themeColors.text.primary} strokeWidth={2.4} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, themeColors.text.primary]);

  const confirmReset = () => {
    setMenuOpen(false);
    const label = TYPES.find((t) => t.key === activeType)?.label ?? 'Categories';
    showDialog(
      `Reset ${label.toLowerCase()} categories?`,
      `This will REPLACE your current ${label.toLowerCase()} category list with the built-in defaults. Every custom category and every custom sub-category you've added will be permanently removed. Existing transactions keep their category IDs, so any that referenced deleted categories will show as "Unknown".\n\nConsider backing up first (Settings → Advanced). This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => resetCategoriesToDefault(activeType),
        },
      ],
    );
  };

  // Swipe, then tap Delete: gone at once, with Undo in the message.
  const deleteWithUndo = (item) => {
    const type = activeType;
    const index = (categories?.[type] ?? []).findIndex((c) => c.id === item.id);
    deleteCategory(type, item.id);
    showUndoableToast({
      message: `Deleted ${item.label}`,
      onUndo: () => restoreCategory(type, item, index),
    });
  };

  return (
    <View style={styles.root}>
      <ScrollView
        style={styles.root}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 100 }]}
      >
        <SegmentedControl options={TYPES} value={activeType} onChange={setActiveType} />

        {items.length === 0 ? (
          <EmptyState
            hero
            illustration="category"
            icon="tag"
            title="No categories yet"
            body="Tap + to add one, or ⋮ to load the built-in defaults."
            actionLabel="Add category"
            onAction={addCategory}
            tint={themeColors.accent.primary}
          />
        ) : (
          <>
            <View style={styles.card}>
              {items.map((item, index) => (
                <SwipeableCategoryRow
                  key={item.id}
                  item={item}
                  first={index === 0}
                  onOpen={() => navigation.navigate('CategoryDetail', { type: activeType, id: item.id })}
                  onDelete={() => deleteWithUndo(item)}
                />
              ))}
            </View>
            <Text style={styles.hint}>Tap a category to see its sub-categories and edit it. Swipe left to delete it.</Text>
          </>
        )}
      </ScrollView>

      <TouchableOpacity
        onPress={addCategory}
        activeOpacity={0.85}
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
        accessibilityRole="button"
        accessibilityLabel="Add category"
      >
        <AppIcon name="plus" size={26} color={themeColors.text.inverse} strokeWidth={2.6} />
      </TouchableOpacity>

      <Modal transparent visible={menuOpen} animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <TouchableWithoutFeedback onPress={() => setMenuOpen(false)}>
          <View style={styles.menuBackdrop}>
            <TouchableWithoutFeedback>
              <View style={styles.menuCard}>
                <TouchableOpacity style={styles.menuItem} onPress={confirmReset} activeOpacity={0.7}>
                  <AppIcon name="rotate-ccw" size={16} color={themeColors.state.errorText} strokeWidth={2.2} />
                  <Text style={styles.menuItemText}>{copy.resetLabel}</Text>
                </TouchableOpacity>
              </View>
            </TouchableWithoutFeedback>
          </View>
        </TouchableWithoutFeedback>
      </Modal>
    </View>
  );
}

// Wraps the visible row in a horizontal drag surface. On swipe-left the row
// translates to reveal the delete action behind it. Snaps open at 40% of
// SWIPE_ACTION_WIDTH, otherwise springs back. A tap while open first closes it.
// Built with core Animated + PanResponder so no gesture library is needed.
function SwipeableCategoryRow({ item, first, onOpen, onDelete }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const subs = item.subCategories ?? [];
  const preview = subs.slice(0, PREVIEW_SUBS).map((sub) => formatSubCategoryLabel(sub.label)).join(' · ');

  const translateX = useRef(new Animated.Value(0)).current;
  const openRef    = useRef(false);

  const snapTo = (toValue) => {
    openRef.current = toValue !== 0;
    Animated.spring(translateX, { toValue, useNativeDriver: true, speed: 20, bounciness: 6 }).start();
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder:        () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, g) => (
        Math.abs(g.dx) > SWIPE_THRESHOLD && Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS
      ),
      onMoveShouldSetPanResponderCapture: (_, g) => (
        Math.abs(g.dx) > SWIPE_THRESHOLD && Math.abs(g.dx) > Math.abs(g.dy) * SWIPE_ANGLE_BIAS
      ),
      onPanResponderMove: (_, g) => {
        const base = openRef.current ? -SWIPE_ACTION_WIDTH : 0;
        translateX.setValue(Math.max(-SWIPE_ACTION_WIDTH * 1.5, Math.min(0, base + g.dx)));
      },
      onPanResponderRelease: (_, g) => {
        const base = openRef.current ? -SWIPE_ACTION_WIDTH : 0;
        snapTo(base + g.dx < -SWIPE_ACTION_WIDTH * 0.4 || g.vx < -0.5 ? -SWIPE_ACTION_WIDTH : 0);
      },
      onPanResponderTerminate: () => snapTo(0),
    }),
  ).current;

  return (
    <View style={!first && styles.rowDivider}>
      <View style={styles.deleteBehind}>
        <TouchableOpacity
          style={styles.deleteTap}
          onPress={() => {
            snapTo(0);
            onDelete();
          }}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Delete ${item.label}`}
        >
          <AppIcon name="trash-2" size={20} color={themeColors.bg.surface} strokeWidth={2.2} />
          <Text style={styles.deleteText}>Delete</Text>
        </TouchableOpacity>
      </View>

      <Animated.View style={[styles.rowSurface, { transform: [{ translateX }] }]} {...panResponder.panHandlers}>
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => {
            if (openRef.current) snapTo(0);
            else onOpen();
          }}
          style={styles.row}
          accessibilityRole="button"
          accessibilityLabel={item.label}
        >
          <CategoryIcon category={item} size={40} />
          <View style={styles.rowCopy}>
            <Text style={styles.rowName} numberOfLines={1}>{item.label}</Text>
            <Text style={styles.rowSubs} numberOfLines={1}>{preview || 'No sub-categories yet'}</Text>
          </View>
          <AppIcon name="chevron-right" size={20} color={themeColors.text.muted} />
        </TouchableOpacity>
      </Animated.View>
    </View>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 16 },
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  deleteBehind: {
    position: 'absolute',
    top: 0, bottom: 0, right: 0,
    width: SWIPE_ACTION_WIDTH,
    backgroundColor: c.accent.expense,
  },
  deleteTap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 4 },
  deleteText: { color: c.bg.surface, fontSize: 11, fontWeight: '700' },
  rowSurface: { backgroundColor: c.bg.surface },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowCopy: { flex: 1, minWidth: 0 },
  rowName: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  rowSubs: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  hint: { paddingHorizontal: 4, fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  fab: {
    position: 'absolute',
    right: 18,
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primary,
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.15)',
    // Anchored roughly under the 3-dots button.
    alignItems: 'flex-end',
    paddingTop: 8,
    paddingRight: 12,
  },
  menuCard: {
    minWidth: 240,
    backgroundColor: c.bg.surface,
    borderRadius: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: c.border.subtle,
    boxShadow: [{ offsetX: 0, offsetY: 4, blurRadius: 12, color: 'rgba(0, 0, 0, 0.12)' }],
    elevation: 6,
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 12, gap: 12 },
  menuItemText: { flex: 1, fontSize: 13, fontWeight: '600', color: c.text.primary },
});
