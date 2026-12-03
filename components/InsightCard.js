// ----------------------------------------------------------------------------
// InsightCard — renders one AI-generated insight as a row.
//
// Visual language:
//   Left side: a 40px tile whose tint reflects severity (green good / indigo
//   info / amber warn / red critical) and whose glyph reflects the subject,
//   so a list can be scanned without reading titles.
//
//   Body:      title, then body text in the small secondary style.
//
//   Footer:    optional link that deep-links to the referenced screen.
//
// Rows live inside one card owned by the caller; `first` drops the hairline
// on the top row. The compact variant shortens the text and adds a chevron.
// ----------------------------------------------------------------------------

import { Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

// Per-severity colour pair, in the same status language as the rest of the app.
const severityTone = (colors, severity) => {
  if (severity === 'critical') return { label: 'Critical', foreground: colors.accent.expense, background: colors.state.errorSurface };
  if (severity === 'warn') return { label: 'Warning', foreground: colors.state.warningSurfaceText, background: colors.state.warningSurface };
  if (severity === 'good') return { label: 'Good', foreground: colors.accent.income, background: colors.state.successSurface };
  return { label: 'Info', foreground: colors.accent.investment, background: colors.accent.investmentSoft };
};

const CATEGORY_META = {
  cash_flow:   { label: 'Cash flow',   icon: 'activity' },
  expenses:    { label: 'Expenses',    icon: 'receipt' },
  income:      { label: 'Income',      icon: 'banknote' },
  budgets:     { label: 'Budgets',     icon: 'pie-chart' },
  goals:       { label: 'Goals',       icon: 'target' },
  investments: { label: 'Investments', icon: 'target' },
  loans:       { label: 'Loans',       icon: 'loan' },
  net_worth:   { label: 'Net worth',   icon: 'gem' },
  anomaly:     { label: 'Anomaly',     icon: 'alert-triangle' },
};

export default function InsightCard({ insight, onAction, compact = false, first = false }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();

  if (!insight) return null;

  const tone = severityTone(themeColors, insight.severity);
  const category = CATEGORY_META[insight.category];

  return (
    <View
      style={[styles.row, !first && styles.divider]}
      accessible={!insight.action || compact}
      accessibilityLabel={`${tone.label}, ${category?.label ?? insight.category}. ${insight.title}. ${insight.body}`}
    >
      <View style={[styles.tile, { backgroundColor: tone.background }]}>
        <AppIcon name={category?.icon ?? 'info'} size={20} color={tone.foreground} strokeWidth={2} />
      </View>

      <View style={styles.body}>
        <Text style={styles.title} numberOfLines={compact ? 2 : undefined}>
          {insight.title}
        </Text>
        <Text style={styles.bodyText} numberOfLines={compact ? 2 : undefined}>
          {insight.body}
        </Text>

        {insight.action && !compact && (
          <TouchableOpacity
            style={styles.action}
            onPress={() => onAction?.(insight.action)}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={insight.action.label}
          >
            <Text style={styles.actionLabel}>{insight.action.label}</Text>
          </TouchableOpacity>
        )}
      </View>

      {compact && (
        <AppIcon name="chevron-right" size={18} color={themeColors.text.muted} strokeWidth={2} />
      )}
    </View>
  );
}

const makeStyles = (c) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
  },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  bodyText: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, marginTop: 2 },
  action: { alignSelf: 'flex-start', marginTop: 8 },
  actionLabel: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
});
