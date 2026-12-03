// ----------------------------------------------------------------------------
// ImportParts — the pieces the bank, CSV and holdings importers share: the
// file card, the tap-to-change column rows, selection chips and the preview
// tiles. Purely presentational; the screens own every bit of import state.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppIcon from './AppIcon';
import HelpSheet from './HelpSheet';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

export function SectionLabel({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={[styles.sectionLabel, style]}>{children}</Text>;
}

export function ImportChip({ label, active = false, onPress, disabled = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive, disabled && styles.chipDisabled]}
      onPress={onPress}
      disabled={disabled}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityState={{ selected: active, disabled }}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

// With no file yet this is the picker itself; once a file is loaded it becomes
// a single row with Change (and Remove, when the screen offers it).
export function ImportFileCard({ fileName, meta, loading, loadingLabel, onPick, onRemove, emptyTitle, emptySub }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();

  if (loading) {
    return (
      <View style={[styles.card, styles.fileRow]}>
        <View style={styles.fileTile}>
          <ActivityIndicator color={colors.accent.primary} />
        </View>
        <Text style={styles.fileName}>{loadingLabel ?? 'Reading file…'}</Text>
      </View>
    );
  }

  if (!fileName) {
    return (
      <TouchableOpacity
        style={[styles.card, styles.fileRow]}
        onPress={onPick}
        activeOpacity={0.72}
        accessibilityRole="button"
        accessibilityLabel={emptyTitle}
      >
        <View style={styles.fileTile}>
          <AppIcon name="upload" size={20} color={colors.accent.primary} strokeWidth={2} />
        </View>
        <View style={styles.fileMain}>
          <Text style={styles.fileName}>{emptyTitle}</Text>
          {emptySub ? <Text style={styles.small}>{emptySub}</Text> : null}
        </View>
        <AppIcon name="chevron-right" size={18} color={colors.text.muted} strokeWidth={2} />
      </TouchableOpacity>
    );
  }

  return (
    <View style={[styles.card, styles.fileRow]}>
      <View style={styles.fileTile}>
        <AppIcon name="file-text" size={20} color={colors.accent.primary} strokeWidth={2} />
      </View>
      <View style={styles.fileMain}>
        <Text style={styles.fileName} numberOfLines={1} ellipsizeMode="middle">{fileName}</Text>
        {meta ? <Text style={styles.small} numberOfLines={1}>{meta}</Text> : null}
      </View>
      <TouchableOpacity onPress={onPick} hitSlop={8} accessibilityRole="button" accessibilityLabel="Choose a different file">
        <Text style={styles.link}>Change</Text>
      </TouchableOpacity>
      {onRemove ? (
        <TouchableOpacity onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove file">
          <AppIcon name="x" size={18} color={colors.text.muted} strokeWidth={2.2} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function ImportCard({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

// One field -> column row. Tapping opens every column beneath it; tapping the
// column already picked clears the field. With `samples` ({ header: [values] })
// each column is listed with the first values the file has in it, so the
// right one is easy to recognise ("Txn Date — 01/03/2026, 02/03/2026").
export function ColumnRow({ label, hint, required = false, headers, selected, open, onToggle, onSelect, first = false, samples = null }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  return (
    <View style={!first && styles.divider}>
      <TouchableOpacity
        style={styles.columnRow}
        onPress={onToggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected ?? 'not mapped'}`}
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.columnLabel}>{label}</Text>
        <Text
          style={[
            styles.columnValue,
            !selected && styles.columnValueEmpty,
            !selected && required && styles.columnValueMissing,
          ]}
          numberOfLines={1}
        >
          {selected ?? 'Not mapped'}
        </Text>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={15} color={colors.text.muted} strokeWidth={2.2} />
      </TouchableOpacity>
      {open ? (
        <View style={styles.columnPicker}>
          {hint ? <Text style={styles.small}>{hint}</Text> : null}
          {samples ? (
            <View style={styles.sampleList}>
              {headers.map((header, colIdx) => {
                const active = selected === header;
                const values = samples[header] ?? [];
                return (
                  <TouchableOpacity
                    key={`col-${colIdx}`}
                    style={[styles.sampleRow, colIdx > 0 && styles.divider, active && styles.sampleRowActive]}
                    onPress={() => {
                      onSelect(header);
                      onToggle();
                    }}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={styles.fileMain}>
                      <Text style={[styles.sampleHeader, active && styles.chipTextActive]} numberOfLines={1}>{header}</Text>
                      <Text style={styles.sampleValues} numberOfLines={1}>
                        {values.length ? values.join(' · ') : '(empty)'}
                      </Text>
                    </View>
                    {active ? <AppIcon name="check" size={16} color={colors.accent.primary} strokeWidth={2.4} /> : null}
                  </TouchableOpacity>
                );
              })}
            </View>
          ) : (
            <View style={styles.chipRow}>
              {headers.map((header, colIdx) => (
                <ImportChip
                  key={`col-${colIdx}`}
                  label={header}
                  active={selected === header}
                  onPress={() => {
                    onSelect(header);
                    onToggle();
                  }}
                />
              ))}
            </View>
          )}
        </View>
      ) : null}
    </View>
  );
}

// `items`: [{ label, value, color? }]. `columns` 2 gives the two-up grid.
export function PreviewStats({ items, columns = 3 }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.stats, columns === 2 && styles.statsGrid]}>
      {items.map((item) => (
        <View key={item.label} style={columns === 2 ? styles.statHalf : styles.stat}>
          <Text style={styles.small}>{item.label}</Text>
          <Text style={[styles.statValue, item.color ? { color: item.color } : null]} numberOfLines={1} adjustsFontSizeToFit>
            {item.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

const REVIEW_CAP = 30;
const REVIEW_STATUS = {
  ready: { label: 'Ready', filter: 'Ready' },
  problem: { label: 'Needs a look', filter: 'Needs a look' },
  skipped: { label: 'Skipped', filter: 'Skipped' },
  duplicate: { label: 'Duplicate', filter: 'Duplicates' },
};

// Every row of an import and what happens to it, behind a "Review N rows"
// link. `rows`: [{ key, status: 'ready' | 'skipped' | 'duplicate', rowNum,
// title, amount, amountColor, detail, reason, raw }]. `reason` and `raw` (the
// file's own cells) show on rows that won't be imported, so the mapping or the
// file can be fixed. Filters appear only for the statuses present.
export function ImportRowReview({ rows, noun = 'rows' }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const [showAll, setShowAll] = useState(false);
  if (!rows?.length) return null;

  const counts = rows.reduce((acc, row) => ({ ...acc, [row.status]: (acc[row.status] ?? 0) + 1 }), {});
  const problems = rows.length - (counts.ready ?? 0);
  const filters = [
    { id: 'all', label: `All (${rows.length})` },
    ...Object.keys(REVIEW_STATUS)
      .filter((status) => counts[status])
      .map((status) => ({ id: status, label: `${REVIEW_STATUS[status].filter} (${counts[status]})` })),
  ];
  const filtered = filter === 'all' ? rows : rows.filter((row) => row.status === filter);
  const visible = showAll ? filtered : filtered.slice(0, REVIEW_CAP);
  const tone = {
    ready: { bg: colors.state.successSurface, fg: colors.accent.income },
    skipped: { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText },
    problem: { bg: colors.state.warningSurface, fg: colors.state.warningSurfaceText },
    duplicate: { bg: colors.state.infoSurface, fg: colors.accent.transfer },
  };

  return (
    <View style={styles.reviewWrap}>
      <TouchableOpacity
        onPress={() => setOpen((value) => !value)}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={styles.link}>
          {open ? `Hide ${noun}` : `Review ${rows.length} ${noun}${problems > 0 ? ` · ${problems} not imported` : ''}`}
        </Text>
      </TouchableOpacity>

      {open ? (
        <>
          <View style={styles.chipRow}>
            {filters.map((f) => (
              <ImportChip
                key={f.id}
                label={f.label}
                active={filter === f.id}
                onPress={() => {
                  setFilter(f.id);
                  setShowAll(false);
                }}
              />
            ))}
          </View>
          <View style={[styles.card, styles.reviewList]}>
            {visible.map((row, index) => {
              const t = tone[row.status] ?? tone.skipped;
              return (
                <View key={row.key} style={[styles.reviewRow, index > 0 && styles.divider]}>
                  <View style={styles.reviewHead}>
                    <View style={[styles.badge, { backgroundColor: t.bg }]}>
                      <Text style={[styles.badgeText, { color: t.fg }]}>{REVIEW_STATUS[row.status]?.label ?? row.status}</Text>
                    </View>
                    {row.rowNum != null ? <Text style={styles.small}>Row {row.rowNum}</Text> : null}
                    <View style={styles.fileMain} />
                    {row.amount ? (
                      <Text style={[styles.reviewAmount, row.amountColor ? { color: row.amountColor } : null]} numberOfLines={1}>
                        {row.amount}
                      </Text>
                    ) : null}
                  </View>
                  {row.title ? <Text style={styles.reviewTitle} numberOfLines={2}>{row.title}</Text> : null}
                  {row.detail ? <Text style={styles.small}>{row.detail}</Text> : null}
                  {row.status !== 'ready' && row.reason ? (
                    <Text style={[styles.small, { color: t.fg }]}>{row.reason}</Text>
                  ) : null}
                  {row.status !== 'ready' && row.raw ? (
                    <Text style={styles.reviewRaw} numberOfLines={3}>File: {row.raw}</Text>
                  ) : null}
                </View>
              );
            })}
            {filtered.length > REVIEW_CAP && !showAll ? (
              <TouchableOpacity style={[styles.reviewRow, styles.divider]} onPress={() => setShowAll(true)} accessibilityRole="button">
                <Text style={styles.link}>Show all {filtered.length}</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

// The Import button, pinned under the scrolling page as in the mockup, so it
// stays in reach however long the preview grows.
export function ImportFooter({ children }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  return <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 12) + 4 }]}>{children}</View>;
}

// "How this import works" as an info button in the screen header, keeping
// the page itself to file, columns, preview and Import.
export function useHeaderHelp(navigation, { title, summary, items }) {
  useLayoutEffect(() => {
    navigation?.setOptions?.({
      headerRight: () => <HelpSheet title={title} summary={summary} items={items} />,
    });
  }, [navigation, title, summary, items]);
}

export function ImportHelp({ title, summary, items }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.helpRow}>
      <Text style={styles.small}>How this import works</Text>
      <HelpSheet title={title} summary={summary} items={items} />
    </View>
  );
}

const makeStyles = (c) => ({
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
    marginBottom: 8,
  },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    maxWidth: 240,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.border.subtle,
    backgroundColor: c.bg.surface,
  },
  chipActive: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipDisabled: { opacity: 0.5 },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextActive: { fontWeight: '700', color: c.accent.primary },

  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  fileTile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.accent.primarySoft,
  },
  fileMain: { flex: 1, minWidth: 0 },
  fileName: { fontSize: 15, fontWeight: '600', color: c.text.primary },

  columnRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11, paddingHorizontal: 14 },
  columnLabel: { flex: 1, fontSize: 14, color: c.text.primary },
  columnValue: { maxWidth: '55%', fontSize: 14, fontWeight: '700', color: c.text.primary },
  columnValueEmpty: { fontWeight: '500', color: c.text.muted },
  columnValueMissing: { color: c.state.warningSurfaceText },
  columnPicker: { gap: 10, paddingHorizontal: 14, paddingBottom: 14 },
  sampleList: { borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  sampleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 9, paddingHorizontal: 12 },
  sampleRowActive: { backgroundColor: c.accent.primarySoft },
  sampleHeader: { fontSize: 13.5, fontWeight: '600', color: c.text.primary },
  sampleValues: { fontSize: 12, color: c.text.muted, marginTop: 1 },

  stats: { flexDirection: 'row', gap: 10 },
  statsGrid: { flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 0 },
  statHalf: { width: '47%', flexGrow: 1 },
  statValue: { fontSize: 18, fontWeight: '800', letterSpacing: -0.3, color: c.text.primary, marginTop: 2, fontVariant: ['tabular-nums'] },

  helpRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
  footer: { paddingHorizontal: 16, paddingTop: 10, backgroundColor: c.bg.canvas },

  reviewWrap: { gap: 10 },
  reviewList: { overflow: 'hidden' },
  reviewRow: { paddingVertical: 10, paddingHorizontal: 14, gap: 3 },
  reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { borderRadius: 999, paddingVertical: 2, paddingHorizontal: 8 },
  badgeText: { fontSize: 11, fontWeight: '700' },
  reviewAmount: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  reviewTitle: { fontSize: 14, fontWeight: '600', color: c.text.primary },
  reviewRaw: { fontSize: 11.5, lineHeight: 16, color: c.text.muted },
});
