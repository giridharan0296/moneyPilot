import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from '../components/AppButton';
import AppIcon from '../components/AppIcon';
import HelpSheet from '../components/HelpSheet';
import { EmptyState } from '../components/UiPrimitives';
import { useLoans } from '../contexts/LoansContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { withAlpha } from '../lib/colorAlpha';
import { buildDataHealthReport } from '../lib/dataHealth';

const HELP_SUMMARY = 'Scans accounts, transactions, loans and portfolio for broken links, bad imports and double-counting: the things that silently skew Home and Reports.';
const HELP_ITEMS = [
  'Red items are errors. Fix these first so your totals stay accurate.',
  'Amber items are warnings and good habits. They are optional but helpful.',
];

function severityTone(colors, severity) {
  if (severity === 'error') return { foreground: colors.accent.expense, background: colors.state.errorSurface };
  return { foreground: colors.state.warningSurfaceText, background: colors.state.warningSurface };
}

export default function DataHealthScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { expenses, income, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { accounts, categories, baseCurrency } = useSettings();
  const { holdings } = usePortfolio();
  const { loans } = useLoans();
  // The check whose advice sheet is open.
  const [selected, setSelected] = useState(null);

  const report = useMemo(() => buildDataHealthReport({
    expenses, income, investments, transfers, accounts, categories,
    baseCurrency, holdings, loans,
  }), [
    expenses, income, investments, transfers, accounts, categories,
    baseCurrency, holdings, loans,
  ]);

  const openFix = (check) => {
    setSelected(null);
    navigation.navigate(check.route, check.routeParams);
  };

  if (!report.hasUserData) {
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
        <EmptyState
          hero
          illustration="health"
          icon="clipboard-check"
          title="Nothing to review yet"
          body="Add accounts and transactions, or import a statement. This screen then flags problems."
          tint={colors.accent.primary}
        />
      </ScrollView>
    );
  }

  const allClear = report.open.length === 0;
  const clearCount = report.clear.length;
  const clearLine = `${clearCount} ${clearCount === 1 ? 'check is' : 'checks are'} clear.`;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.statusCard}>
        <View style={styles.statusHead}>
          <Text style={styles.sectionLabel}>Status</Text>
          <HelpSheet title="Health check" summary={HELP_SUMMARY} items={HELP_ITEMS} />
        </View>
        <Text style={styles.statusBig}>{allClear ? 'All clear' : `${report.open.length} to review`}</Text>
        <Text style={styles.small}>
          {allClear
            ? `${report.totalChecks} checks passed. Balances, reports and portfolio should be trustworthy.`
            : `${clearCount > 0 ? `${clearLine} ` : ''}Fixing these keeps your totals right.`}
        </Text>
      </View>

      {!allClear && (
        <View>
          <Text style={[styles.sectionLabel, styles.sectionHead]}>Needs a look</Text>
          <View style={styles.card}>
            {report.open.map((check, i) => {
              const tone = severityTone(colors, check.severity);
              return (
                <TouchableOpacity
                  key={check.id}
                  onPress={() => setSelected(check)}
                  activeOpacity={0.75}
                  style={[styles.row, i > 0 && styles.divider]}
                  accessibilityRole="button"
                  accessibilityLabel={`${check.title}. ${check.issue}`}
                >
                  <View style={[styles.tile, { backgroundColor: tone.background }]}>
                    <AppIcon name={check.icon} size={20} color={tone.foreground} strokeWidth={2} />
                  </View>
                  <View style={styles.rowCopy}>
                    <Text style={styles.name}>{check.title}</Text>
                    <Text style={styles.small}>{check.issue}</Text>
                  </View>
                  <View style={[styles.pill, { backgroundColor: tone.background }]}>
                    <Text style={[styles.pillText, { color: tone.foreground }]}>{check.count}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      {clearCount > 0 && (
        <View>
          <Text style={[styles.sectionLabel, styles.sectionHead]}>All clear</Text>
          <View style={styles.card}>
            {report.clear.map((check, i) => (
              <View
                key={check.id}
                style={[styles.row, i > 0 && styles.divider]}
                accessible
                accessibilityLabel={`${check.title}. ${check.healthy}`}
              >
                <AppIcon name="check" size={20} color={colors.accent.income} strokeWidth={2} />
                <Text style={[styles.name, styles.rowCopy]}>{check.title}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      <CheckSheet check={selected} onClose={() => setSelected(null)} onFix={openFix} />
    </ScrollView>
  );
}

// What the issue means and the way to fix it, one tap from its row.
function CheckSheet({ check, onClose, onFix }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  if (!check) return null;
  return (
    <Modal visible transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
        <Pressable style={[styles.sheet, { paddingBottom: Math.max(22, insets.bottom + 10) }]} onPress={() => {}}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle}>{check.title}</Text>
          <Text style={styles.sheetIssue}>{check.issue}</Text>
          <Text style={styles.small}>{check.action}</Text>
          <AppButton label={check.actionLabel} onPress={() => onFix(check)} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 32, gap: 16, width: '100%', maxWidth: 760, alignSelf: 'center' },
  card: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  statusCard: {
    backgroundColor: c.bg.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: c.border.subtle,
    padding: 16,
    gap: 6,
  },
  statusHead: { flexDirection: 'row', alignItems: 'center' },
  statusBig: {
    fontSize: 34,
    fontWeight: '800',
    letterSpacing: -1,
    lineHeight: 38,
    color: c.text.primary,
  },
  sectionHead: { marginBottom: 8 },
  sectionLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    letterSpacing: 1,
    textTransform: 'uppercase',
    color: c.text.muted,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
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
  rowCopy: { flex: 1, minWidth: 0 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  pill: { borderRadius: 999, paddingVertical: 3, paddingHorizontal: 9 },
  pillText: { fontSize: 11.5, fontWeight: '700', fontVariant: ['tabular-nums'] },

  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: withAlpha(c.bg.hero, 0.55) },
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
  sheetTitle: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  sheetIssue: { fontSize: 15, fontWeight: '600', lineHeight: 21, color: c.text.primary },
});
