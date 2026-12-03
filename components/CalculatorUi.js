// ----------------------------------------------------------------------------
// CalculatorUi — the small visual pieces every calculator screen shares: the
// result card, stat lines, split bar, key/value list and expandable sections.
// Keeping them here means a planner only has to describe its numbers.
// ----------------------------------------------------------------------------

import { Children, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import PressableScale from './PressableScale';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';
import { animateLayout } from '../lib/motion';

const threeFigures = (value) => (
  value >= 100 ? Math.round(value).toLocaleString('en-IN') : value.toPrecision(3)
);

/** ₹1.30 Cr / ₹57.2 L / ₹74,000 — three significant figures from a lakh up. */
export function formatRupeesCompact(n) {
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '−' : '';
  const abs = Math.abs(n);
  if (abs >= 10000000) return `${sign}₹${threeFigures(abs / 10000000)} Cr`;
  if (abs >= 100000) return `${sign}₹${threeFigures(abs / 100000)} L`;
  return `${sign}₹${Math.round(abs).toLocaleString('en-IN')}`;
}

/** Whole rupees with Indian grouping: ₹21,696. */
export function formatRupees(n) {
  if (!Number.isFinite(n)) return '—';
  return `${n < 0 ? '−' : ''}₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
}

/** Surface card with the standard 16px padding. */
export function CalcCard({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionLabel({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={[styles.sectionLabel, style]}>{children}</Text>;
}

/** A section label with something on its right, usually a TextLink. */
export function SectionHead({ label, children, style }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.spaced, styles.sectionHead, style]}>
      <SectionLabel>{label}</SectionLabel>
      {children ? <View style={styles.sectionActions}>{children}</View> : null}
    </View>
  );
}

export function BigValue({ children, color }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Text style={[styles.bigValue, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
      {children}
    </Text>
  );
}

/** Small secondary text. */
export function Note({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <Text style={[styles.note, style]}>{children}</Text>;
}

/** Row with its children pushed to the two ends. */
export function SpacedRow({ children, style }) {
  const styles = useThemedStyles(makeStyles);
  return <View style={[styles.spaced, style]}>{children}</View>;
}

/** "Invested ₹57.2 L" — a small label followed by a bold value. */
export function StatText({ label, value, color }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Text style={styles.note}>
      {label} <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
    </Text>
  );
}

export function StatusPill({ label, background, color }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.pill, { backgroundColor: background }]}>
      <Text style={[styles.pillText, { color }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

/** Two-part bar; `first` and `second` are relative weights. */
export function SplitBar({ first, second, firstColor, secondColor }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.splitBar}>
      <View style={{ flex: Math.max(0, first), backgroundColor: firstColor }} />
      <View style={{ flex: Math.max(0, second), backgroundColor: secondColor }} />
    </View>
  );
}

export function ProgressBar({ percent, color }) {
  const styles = useThemedStyles(makeStyles);
  const width = `${Math.max(0, Math.min(100, percent))}%`;
  return (
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, { width, backgroundColor: color }]} />
    </View>
  );
}

/** Puts fields side by side at equal width. */
export function FieldRow({ children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.fieldRow}>
      {Children.map(children, (child) => <View style={styles.fieldCell}>{child}</View>)}
    </View>
  );
}

/** One card of hairline-divided rows; pass KvRow children. */
export function KvCard({ children }) {
  const styles = useThemedStyles(makeStyles);
  return <View style={styles.kvCard}>{Children.toArray(children).map((child, index) => (
    <View key={child.key ?? index} style={index > 0 ? styles.kvDivider : null}>{child}</View>
  ))}</View>;
}

export function KvRow({ label, value, valueColor, hint }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.kvRow}>
      <View style={styles.kvLabelWrap}>
        <Text style={styles.kvLabel}>{label}</Text>
        {hint ? <Text style={styles.kvHint}>{hint}</Text> : null}
      </View>
      <Text style={[styles.kvValue, valueColor ? { color: valueColor } : null]}>{value}</Text>
    </View>
  );
}

export function TextLink({ label, onPress, disabled = false, style }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Text style={[styles.link, disabled && styles.linkDisabled, style]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** Card that expands on tap; holds the features a planner keeps out of its main flow. */
export function Disclosure({ title, subtitle, icon, accent, defaultOpen = false, children }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const tint = accent ?? colors.accent.primary;
  const [open, setOpen] = useState(defaultOpen);

  const toggle = () => {
    animateLayout();
    setOpen((value) => !value);
  };

  return (
    <View style={styles.disclosure}>
      <PressableScale
        onPress={toggle}
        scaleTo={0.992}
        contentStyle={styles.disclosureHeader}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
      >
        {icon ? (
          <View style={[styles.disclosureTile, { backgroundColor: withAlpha(tint, 0.12) }]}>
            <AppIcon name={icon} size={20} color={tint} strokeWidth={2} />
          </View>
        ) : null}
        <View style={styles.disclosureCopy}>
          <Text style={styles.disclosureTitle}>{title}</Text>
          {subtitle ? <Text style={styles.disclosureSubtitle}>{subtitle}</Text> : null}
        </View>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.text.muted} strokeWidth={2} />
      </PressableScale>
      {open ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

const makeStyles = (c) => ({
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 16,
    gap: 12,
  },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  sectionHead: { marginBottom: 8 },
  sectionActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  bigValue: {
    fontSize: 34,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: -1,
    fontVariant: ['tabular-nums'],
    color: c.text.primary,
  },
  note: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  spaced: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  statValue: { fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  pill: { borderRadius: 999, paddingHorizontal: 9, paddingVertical: 3 },
  pillText: { fontSize: 11.5, fontWeight: '700' },
  splitBar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2 },
  progressTrack: { height: 12, borderRadius: 6, overflow: 'hidden', backgroundColor: c.bg.surfaceAlt },
  progressFill: { height: 12, borderRadius: 6 },
  fieldRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  fieldCell: { flex: 1, minWidth: 0 },
  kvCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  kvDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  kvRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 14,
  },
  kvLabelWrap: { flex: 1, minWidth: 0 },
  kvLabel: { fontSize: 14, color: c.text.primary },
  kvHint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  kvValue: { fontSize: 14, fontWeight: '700', color: c.text.primary, fontVariant: ['tabular-nums'] },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkDisabled: { opacity: 0.5 },
  disclosure: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    overflow: 'hidden',
  },
  disclosureHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  disclosureTile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  disclosureCopy: { flex: 1, minWidth: 0 },
  disclosureTitle: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  disclosureSubtitle: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  disclosureBody: { padding: 14, gap: 12, borderTopWidth: 1, borderTopColor: c.border.subtle },
});
