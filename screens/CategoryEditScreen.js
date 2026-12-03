// ----------------------------------------------------------------------------
// CategoryEditScreen — add or edit a category: name, icon, colour and, for
// expenses, nature of spending. Sub-categories live on CategoryDetailScreen.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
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
import { COLOR_PALETTE } from '../constants';
import { useSettings } from '../contexts/SettingsContext';
import { useTheme, useThemedStyles } from '../contexts/ThemeContext';
import { QUICK_ICON_NAMES, categoryGlyph, categoryIconMeta, categoryTint } from '../lib/categoryIcons';
import { findSameName, tidyName } from '../lib/categoryNames';
import { DEFAULT_NATURE, isNature, seedNature } from '../lib/nature';

const TYPE_WORDS = { income: 'income', expense: 'expense', investment: 'investment' };

export default function CategoryEditScreen({ navigation, route }) {
  const styles = useThemedStyles(makeStyles);
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { categories, addCategory, updateCategory } = useSettings();
  const { type, id } = route.params;
  const existing = id ? (categories?.[type] ?? []).find((c) => c.id === id) ?? null : null;
  const showNature = type === 'expense';

  const initialGlyph = existing ? categoryGlyph(existing) : null;
  const [name, setName] = useState(existing?.label ?? '');
  const [icon, setIcon] = useState(initialGlyph?.kind === 'icon' ? initialGlyph.name : null);
  const [emoji, setEmoji] = useState(initialGlyph?.kind === 'emoji' ? initialGlyph.value : '');
  const [color, setColor] = useState(existing?.color ?? COLOR_PALETTE[7]);
  const [nature, setNature] = useState(isNature(existing?.nature) ? existing.nature : null);
  const [error, setError] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: existing ? 'Edit category' : `Add ${TYPE_WORDS[type]} category`,
    });
  }, [navigation, existing, type]);

  // The picked icon always shows, even when it is not one of the suggestions.
  const quickIcons = useMemo(() => {
    const names = icon && !QUICK_ICON_NAMES.includes(icon)
      ? [icon, ...QUICK_ICON_NAMES.slice(0, QUICK_ICON_NAMES.length - 1)]
      : QUICK_ICON_NAMES;
    return names.map((n) => categoryIconMeta(n)).filter(Boolean);
  }, [icon]);

  const chooseIcon = (next) => {
    setIcon(next);
    setEmoji('');
    const meta = categoryIconMeta(next);
    if (meta) setColor(meta.color);
  };

  const finishPicker = ({ icon: nextIcon, emoji: nextEmoji }) => {
    setPickerOpen(false);
    if (nextIcon) {
      chooseIcon(nextIcon);
    } else {
      setIcon(null);
      setEmoji(nextEmoji);
    }
  };

  const save = () => {
    const label = tidyName(name);
    if (!label) {
      setError('Please enter a name.');
      return;
    }
    const same = findSameName(categories?.[type], label, existing?.id ?? null);
    if (same) {
      setError(`"${same.label}" already exists.`);
      return;
    }
    const data = {
      label,
      icon: icon ?? null,
      emoji: icon ? categoryIconMeta(icon)?.emoji ?? existing?.emoji ?? '' : emoji,
      color,
      ...(showNature ? { nature } : {}),
    };
    if (existing) {
      if (updateCategory(type, existing.id, data)) navigation.goBack();
      return;
    }
    const created = addCategory(type, data);
    if (created) navigation.replace('CategoryDetail', { type, id: created.id });
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior="padding"
      keyboardVerticalOffset={insets.top + 56}
    >
      <ScrollView
        style={styles.root}
        contentContainerStyle={[styles.content, { paddingBottom: Math.max(20, insets.bottom + 12) }]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.block}>
          <Text style={styles.label}>Name</Text>
          <View style={styles.nameRow}>
            <TouchableOpacity
              onPress={() => setPickerOpen(true)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel="Choose icon"
            >
              <CategoryIcon category={{ icon: icon ?? null, emoji, color, label: name }} size={50} />
            </TouchableOpacity>
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={(value) => {
                setName(value);
                if (error) setError(null);
              }}
              placeholder="Category name"
              placeholderTextColor={colors.text.muted}
              autoCapitalize="sentences"
              autoFocus={!existing}
            />
          </View>
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
        </View>

        <View style={styles.block}>
          <View style={styles.labelRow}>
            <Text style={styles.label}>Icon</Text>
            <TouchableOpacity onPress={() => setPickerOpen(true)} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>All icons</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.quickRow}>
            {quickIcons.map((item) => {
              const selected = item.name === icon;
              const tint = categoryTint(item.color, isDark);
              return (
                <TouchableOpacity
                  key={item.name}
                  onPress={() => chooseIcon(item.name)}
                  activeOpacity={0.7}
                  style={[styles.quickTile, { backgroundColor: selected ? item.color : tint.background }]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={item.label}
                >
                  <AppIcon name={item.name} size={20} color={selected ? '#fff' : tint.foreground} />
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              onPress={() => setPickerOpen(true)}
              activeOpacity={0.7}
              style={[styles.quickTile, styles.moreTile]}
              accessibilityRole="button"
              accessibilityLabel="All icons"
            >
              <AppIcon name="more-horizontal" size={20} color={colors.accent.primary} />
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>
            Each icon brings its own colour, which you can change below. Skip the icon and we use the first letter of the name.
          </Text>
        </View>

        <View style={styles.block}>
          <Text style={styles.label}>Colour</Text>
          <View style={styles.colours} accessibilityRole="radiogroup">
            {COLOR_PALETTE.map((swatch) => {
              const selected = swatch === color;
              return (
                <TouchableOpacity
                  key={swatch}
                  onPress={() => setColor(swatch)}
                  activeOpacity={0.7}
                  style={[styles.swatch, { backgroundColor: swatch }, selected && styles.swatchSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`Colour ${swatch}`}
                >
                  {selected ? <AppIcon name="check" size={18} color="#fff" strokeWidth={3} /> : null}
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {showNature ? (
          <View style={styles.block}>
            <Text style={styles.label}>Nature of spending</Text>
            <NatureSegment
              value={nature}
              autoNature={existing ? (seedNature(existing.id) ?? DEFAULT_NATURE) : DEFAULT_NATURE}
              onChange={setNature}
            />
            <Text style={styles.hint}>Decides where this spending falls in Must pay, Need and Want on Today.</Text>
          </View>
        ) : null}

        {!existing ? (
          <Text style={styles.hint}>You can add sub-categories once the category is saved.</Text>
        ) : null}

        <View style={styles.spacer} />

        <View style={styles.actions}>
          <AppButton variant="secondary" fullWidth={false} label="Cancel" onPress={() => navigation.goBack()} />
          <View style={styles.primary}>
            <AppButton label={existing ? 'Save' : 'Add category'} onPress={save} />
          </View>
        </View>
      </ScrollView>

      <CategoryIconPickerSheet
        visible={pickerOpen}
        icon={icon}
        emoji={emoji}
        onDone={finishPicker}
        onClose={() => setPickerOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  content: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 12, gap: 16 },
  block: { gap: 6 },
  label: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  input: {
    flex: 1,
    minWidth: 0,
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
  quickRow: { flexDirection: 'row', gap: 9 },
  quickTile: { flex: 1, height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  moreTile: { backgroundColor: c.bg.surface, borderWidth: 1, borderColor: c.border.subtle },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  colours: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 },
  swatch: { width: '14%', aspectRatio: 1, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  swatchSelected: { borderWidth: 3, borderColor: c.text.primary },
  spacer: { flex: 1 },
  actions: { flexDirection: 'row', gap: 10 },
  primary: { flex: 1 },
});
