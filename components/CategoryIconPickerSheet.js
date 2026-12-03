import { useEffect, useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import AppIcon from './AppIcon';
import SegmentedControl from './SegmentedControl';
import { useTheme, useThemedStyles } from '../contexts/ThemeContext';
import { CATEGORY_ICONS, categoryTint } from '../lib/categoryIcons';
import KeyboardSafeView from './KeyboardSafeView';

const TABS = [
  { key: 'icons', label: 'Icons' },
  { key: 'emoji', label: 'Emoji' },
];
const COLUMNS = 6;
const GAP = 10;
const SHEET_PADDING = 20;
const MAX_SHEET_WIDTH = 620;

/**
 * Bottom sheet for a category's icon or emoji.
 * onDone({ icon, emoji }): icon is a name or null; both empty means the first
 * letter of the name.
 */
export default function CategoryIconPickerSheet({ visible, icon, emoji, onDone, onClose }) {
  const styles = useThemedStyles(makeStyles);
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState('icons');
  const [query, setQuery] = useState('');
  const [draftIcon, setDraftIcon] = useState(null);
  const [draftEmoji, setDraftEmoji] = useState('');

  useEffect(() => {
    if (!visible) return;
    setTab(!icon && emoji ? 'emoji' : 'icons');
    setQuery('');
    setDraftIcon(icon ?? null);
    setDraftEmoji(icon ? '' : (emoji ?? ''));
  }, [visible, icon, emoji]);

  const tileSize = Math.floor(
    (Math.min(width, MAX_SHEET_WIDTH) - SHEET_PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS,
  );

  const shownIcons = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return CATEGORY_ICONS;
    return CATEGORY_ICONS.filter((item) => item.label.toLowerCase().includes(q) || item.name.includes(q));
  }, [query]);

  const pickIcon = (name) => {
    setDraftIcon(name);
    setDraftEmoji('');
  };
  const pickEmoji = (value) => {
    setDraftIcon(null);
    setDraftEmoji(value);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardSafeView withHeader={false}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
          <View style={styles.handle} />
          <View style={styles.head}>
            <Text style={styles.title}>Choose an icon</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel="Close">
              <AppIcon name="x" size={20} color={colors.text.muted} />
            </TouchableOpacity>
          </View>

          <SegmentedControl options={TABS} value={tab} onChange={setTab} />

          {tab === 'icons' ? (
            <View style={styles.field}>
              <AppIcon name="search" size={18} color={colors.accent.transfer} />
              <TextInput
                style={styles.input}
                value={query}
                onChangeText={setQuery}
                placeholder="Search icons"
                placeholderTextColor={colors.text.muted}
                autoCorrect={false}
              />
            </View>
          ) : (
            <View style={styles.field}>
              <TextInput
                style={styles.input}
                value={draftEmoji}
                onChangeText={pickEmoji}
                placeholder="Type or paste any emoji"
                placeholderTextColor={colors.text.muted}
                maxLength={8}
                autoCorrect={false}
              />
            </View>
          )}

          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.grid}>
              {tab === 'icons' && shownIcons.length === 0 ? (
                <Text style={styles.empty}>No icon matches "{query.trim()}".</Text>
              ) : null}
              {tab === 'icons'
                ? shownIcons.map((item) => {
                    const selected = item.name === draftIcon;
                    const tint = categoryTint(item.color, isDark);
                    return (
                      <TouchableOpacity
                        key={item.name}
                        onPress={() => pickIcon(item.name)}
                        activeOpacity={0.7}
                        style={[
                          styles.tile,
                          { width: tileSize, backgroundColor: selected ? item.color : tint.background },
                        ]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={item.label}
                      >
                        <AppIcon name={item.name} size={20} color={selected ? '#fff' : tint.foreground} />
                      </TouchableOpacity>
                    );
                  })
                : CATEGORY_ICONS.map((item) => {
                    const selected = item.emoji === draftEmoji;
                    return (
                      <TouchableOpacity
                        key={item.name}
                        onPress={() => pickEmoji(item.emoji)}
                        activeOpacity={0.7}
                        style={[styles.tile, styles.emojiTile, { width: tileSize }, selected && styles.emojiTileSelected]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={item.label}
                      >
                        <Text style={styles.emoji}>{item.emoji}</Text>
                      </TouchableOpacity>
                    );
                  })}
            </View>
          </ScrollView>

          <View style={styles.actions}>
            <AppButton
              variant="secondary"
              fullWidth={false}
              label="Use first letter"
              onPress={() => onDone({ icon: null, emoji: '' })}
            />
            <View style={styles.done}>
              <AppButton
                label="Done"
                onPress={() => onDone({ icon: draftIcon, emoji: draftIcon ? '' : draftEmoji.trim() })}
              />
            </View>
          </View>
        </Pressable>
      </Pressable>
      </KeyboardSafeView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: MAX_SHEET_WIDTH,
    alignSelf: 'center',
    maxHeight: '90%',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: SHEET_PADDING,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  field: {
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
  input: { flex: 1, fontSize: 15, color: c.text.primary, paddingVertical: 8 },
  body: { flexGrow: 0, flexShrink: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { height: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  emojiTile: { backgroundColor: c.bg.canvas, borderWidth: 1, borderColor: c.border.subtle },
  emojiTileSelected: { borderWidth: 2, borderColor: c.accent.primary, backgroundColor: c.accent.primarySoft },
  emoji: { fontSize: 24, lineHeight: 30 },
  empty: { paddingVertical: 24, width: '100%', textAlign: 'center', fontSize: 13, color: c.text.muted },
  actions: { flexDirection: 'row', gap: 10 },
  done: { flex: 1 },
});
