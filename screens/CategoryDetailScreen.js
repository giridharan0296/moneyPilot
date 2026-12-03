// ----------------------------------------------------------------------------
// CategoryDetailScreen — one category and its sub-categories. Sub-categories
// are names only: the parent supplies the icon and colour.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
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
import NatureSegment from '../components/NatureSegment';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatSubCategoryLabel } from '../lib/categoryDisplay';
import { categoryGlyph, subCategoryIconSource } from '../lib/categoryIcons';
import { findSameName, tidyName } from '../lib/categoryNames';
import { isNature, natureMeta, natureOfCategory, natureTint } from '../lib/nature';
import { showDialog } from '../lib/dialog';

const COLLAPSED_SUBS = 8;
const TYPE_LABELS = { income: 'Income', expense: 'Expense', investment: 'Investment' };

export default function CategoryDetailScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const { categories, addSubCategory, updateSubCategory, deleteSubCategory } = useSettings();
  const { type, id } = route.params;
  const list = categories?.[type] ?? [];
  const category = list.find((c) => c.id === id) ?? null;
  const showNature = type === 'expense';

  const [showAll, setShowAll] = useState(false);
  // null when closed; { sub: null } adds, { sub } edits.
  const [sheet, setSheet] = useState(null);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: category?.label ?? 'Category',
      headerRight: () => (
        <TouchableOpacity
          onPress={() => navigation.navigate('CategoryEdit', { type, id })}
          hitSlop={8}
          style={styles.headerButton}
          accessibilityRole="button"
          accessibilityLabel="Edit category"
        >
          <AppIcon name="edit-3" size={18} color={colors.accent.primary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, category?.label, type, id, styles, colors.accent.primary]);

  // The category can be removed from under this screen, e.g. by a reset.
  if (!category) {
    return (
      <View style={styles.root}>
        <Text style={styles.missing}>This category no longer exists.</Text>
      </View>
    );
  }

  const subs = category.subCategories ?? [];
  const shownSubs = showAll ? subs : subs.slice(0, COLLAPSED_SUBS);
  const count = `${subs.length} sub-categor${subs.length === 1 ? 'y' : 'ies'}`;

  const naturePill = (nature) => {
    const tint = natureTint(nature, colors);
    return (
      <View style={[styles.pill, { backgroundColor: tint.background }]}>
        <Text style={[styles.pillText, { color: tint.foreground }]}>{natureMeta(nature).short}</Text>
      </View>
    );
  };

  const confirmDelete = (sub) => {
    showDialog(
      'Delete sub-category?',
      `${sub.label}\n\nPast transactions using it will drop back to ${category.label}.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteSubCategory(type, category.id, sub.id) },
      ],
    );
  };

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingBottom: Math.max(24, insets.bottom + 16) }]}
    >
      <View style={[styles.card, styles.summary]}>
        <CategoryIcon category={category} size={56} />
        <View style={styles.summaryCopy}>
          <Text style={styles.summaryName} numberOfLines={1}>{category.label}</Text>
          <Text style={styles.small}>{TYPE_LABELS[type]} · {count}</Text>
        </View>
        {showNature ? naturePill(natureOfCategory(list, category.id)) : null}
      </View>

      <View>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>SUB-CATEGORIES</Text>
          {subs.length > COLLAPSED_SUBS ? (
            <TouchableOpacity onPress={() => setShowAll((value) => !value)} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>{showAll ? 'Show fewer' : `Show all ${subs.length}`}</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {subs.length === 0 ? (
          <Text style={styles.empty}>No sub-categories yet.</Text>
        ) : (
          <View style={styles.card}>
            {shownSubs.map((sub, index) => (
              <View key={sub.id} style={[styles.row, index > 0 && styles.rowDivider]}>
                <CategoryIcon category={subCategoryIconSource(category, sub)} size={36} />
                <Text style={styles.rowName} numberOfLines={2}>{formatSubCategoryLabel(sub.label)}</Text>
                {showNature ? naturePill(natureOfCategory(list, category.id, sub.id)) : null}
                <TouchableOpacity
                  onPress={() => setSheet({ sub })}
                  hitSlop={6}
                  style={[styles.action, { backgroundColor: colors.accent.primarySoft }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${sub.label}`}
                >
                  <AppIcon name="edit-3" size={15} color={colors.accent.primary} strokeWidth={2.2} />
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => confirmDelete(sub)}
                  hitSlop={6}
                  style={[styles.action, { backgroundColor: colors.bg.surfaceAlt }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Delete ${sub.label}`}
                >
                  <AppIcon name="x" size={15} color={colors.text.secondary} strokeWidth={2.2} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}
      </View>

      <TouchableOpacity
        onPress={() => setSheet({ sub: null })}
        activeOpacity={0.7}
        style={styles.addButton}
        accessibilityRole="button"
      >
        <AppIcon name="plus" size={18} color={colors.accent.primary} />
        <Text style={styles.addText}>Add sub-category</Text>
      </TouchableOpacity>

      <Text style={[styles.small, styles.footnote]}>
        {showNature ? 'Each sub-category can have its own Must pay, Need or Want. ' : ''}
        Deleting one moves its past transactions back to {category.label}.
      </Text>

      {sheet ? (
        <SubCategorySheet
          category={category}
          sub={sheet.sub}
          showNature={showNature}
          autoNature={natureOfCategory([{ ...category, subCategories: [] }], category.id)}
          onClose={() => setSheet(null)}
          onSubmit={(data) => {
            const saved = sheet.sub
              ? updateSubCategory(type, category.id, sheet.sub.id, data)
              : addSubCategory(type, category.id, { emoji: category.emoji, icon: category.icon, color: category.color, ...data });
            if (saved) setSheet(null);
          }}
        />
      ) : null}
    </ScrollView>
  );
}

function SubCategorySheet({ category, sub, showNature, autoNature, onClose, onSubmit }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState(sub?.label ?? '');
  const [nature, setNature] = useState(isNature(sub?.nature) ? sub.nature : null);
  const [error, setError] = useState(null);

  const [iconOpen, setIconOpen] = useState(false);
  // { icon, emoji } once a new icon is picked; null keeps the current one.
  const [iconChoice, setIconChoice] = useState(null);
  const iconSource = iconChoice
    ? { label: name || category.label, icon: iconChoice.icon, emoji: iconChoice.emoji, color: sub?.color ?? category.color }
    : subCategoryIconSource(category, sub ?? { label: name });
  const usesParentIcon = !iconChoice && (!sub || categoryGlyph(sub).kind === 'letter'
    || (sub.emoji === category.emoji && (sub.icon ?? null) === (category.icon ?? null)));

  const submit = () => {
    const label = tidyName(name);
    if (!label) {
      setError('Please enter a name.');
      return;
    }
    const same = findSameName(category.subCategories, label, sub?.id ?? null);
    if (same) {
      setError(`"${same.label}" is already in ${category.label}.`);
      return;
    }
    onSubmit({
      label,
      ...(showNature ? { nature } : {}),
      ...(iconChoice ? { icon: iconChoice.icon ?? null, emoji: iconChoice.emoji ?? '' } : {}),
    });
  };

  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
          <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
            <View style={styles.handle} />
            <View style={styles.sheetHead}>
              <Text style={styles.sheetTitle}>{sub ? 'Edit sub-category' : 'Add sub-category'}</Text>
              <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
                <AppIcon name="x" size={20} color={colors.text.muted} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={() => setIconOpen(true)}
              activeOpacity={0.7}
              style={styles.parent}
              accessibilityRole="button"
              accessibilityLabel="Change icon"
            >
              <CategoryIcon category={iconSource} size={40} />
              <View style={styles.summaryCopy}>
                <Text style={styles.rowName} numberOfLines={1}>In {category.label}</Text>
                <Text style={styles.small}>
                  {usesParentIcon ? `Uses the ${category.label} icon. Tap to change` : 'Tap to change the icon'}
                </Text>
              </View>
              <AppIcon name="chevron-right" size={18} color={colors.text.muted} />
            </TouchableOpacity>
            <CategoryIconPickerSheet
              visible={iconOpen}
              icon={iconSource.icon ?? null}
              emoji={iconSource.emoji ?? ''}
              onDone={(picked) => {
                setIconChoice(picked);
                setIconOpen(false);
              }}
              onClose={() => setIconOpen(false)}
            />

            <View style={styles.field}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                style={styles.input}
                value={name}
                onChangeText={(value) => {
                  setName(value);
                  if (error) setError(null);
                }}
                placeholder="e.g. Delivery"
                placeholderTextColor={colors.text.muted}
                autoCapitalize="sentences"
                autoFocus
              />
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
            </View>

            {showNature ? (
              <View style={styles.field}>
                <Text style={styles.label}>Nature of spending</Text>
                <NatureSegment value={nature} autoNature={autoNature} onChange={setNature} />
              </View>
            ) : null}

            <View style={styles.actions}>
              <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={onClose} />
              <View style={styles.flex}>
                <AppButton label={sub ? 'Save' : 'Add sub-category'} onPress={submit} />
              </View>
            </View>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  flex: { flex: 1 },
  root: { flex: 1, backgroundColor: c.bg.canvas },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 16 },
  missing: { padding: 24, textAlign: 'center', fontSize: 14, color: c.text.secondary },
  headerButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  summaryCopy: { flex: 1, minWidth: 0 },
  summaryName: { fontSize: 18, fontWeight: '800', letterSpacing: -0.2, color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sectionTitle: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  empty: { paddingVertical: 8, fontSize: 13, color: c.text.secondary },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowName: { flex: 1, minWidth: 0, fontSize: 15, fontWeight: '600', color: c.text.primary },
  action: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  addButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 50,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: c.accent.primary,
  },
  addText: { fontSize: 14.5, fontWeight: '700', color: c.accent.primary },
  footnote: { paddingHorizontal: 4 },
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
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
  parent: { flexDirection: 'row', alignItems: 'center', gap: 10 },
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
  error: { fontSize: 12.5, fontWeight: '600', color: c.state.errorText },
  actions: { flexDirection: 'row', gap: 10 },
});
