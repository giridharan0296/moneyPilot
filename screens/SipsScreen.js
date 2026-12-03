// ----------------------------------------------------------------------------
// SipsScreen — repeating investments (SIPs) in one place.
//   - how much goes in every month
//   - Next up (running, soonest first) with an on/off switch each
//   - Paused
// Tap one to change it; New SIP opens the SIP form. The rules are the same
// repeating rules as Menu › Repeating (RecurringContext); this screen only
// shows the investment ones.
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo } from 'react';
import { ScrollView, Switch, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import { EmptyState } from '../components/UiPrimitives';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { formatMoneyDisplay } from '../lib/currency';
import { sipSummary } from '../lib/investmentsPage';
import { FREQUENCIES, upcomingOccurrence } from '../lib/recurring';
import { radii, spacing } from '../lib/theme';

const freqLabel = (id) => FREQUENCIES.find((f) => f.id === id)?.label ?? 'Repeating';
const fmtDay = (d) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export default function SipsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { rules, setRuleActive } = useRecurring();
  const { accounts, brokers, categories, baseCurrency } = useSettings();
  const summary = useMemo(() => sipSummary(rules, (r) => upcomingOccurrence(r, new Date())), [rules]);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => navigation.navigate('SipForm')}
          style={styles.newBtn}
          accessibilityRole="button"
          accessibilityLabel="New SIP"
        >
          <AppIcon name="plus" size={16} color={colors.accent.investment} strokeWidth={2.4} />
          <Text style={styles.newBtnText}>New SIP</Text>
        </TouchableOpacity>
      ),
    });
  }, [navigation, styles, colors]);

  const accountLabel = (id) => accounts.find((a) => a.id === id)?.label ?? null;
  const brokerLabel = (id) => (brokers ?? []).find((b) => b.id === id)?.label ?? null;
  const nameOf = (rule) => {
    if (rule.instrumentName) return rule.instrumentName;
    if (rule.note) return rule.note;
    const cat = (categories.investment ?? []).find((c) => c.id === rule.categoryId);
    const sub = cat?.subCategories?.find((s) => s.id === rule.subCategoryId);
    return sub?.label ?? cat?.label ?? 'SIP';
  };

  const row = ({ rule, next }, i) => {
    const meta = [
      `${formatMoneyDisplay(rule.amount, rule.currency ?? baseCurrency)} · ${freqLabel(rule.frequency)}`,
      brokerLabel(rule.brokerId),
    ].filter(Boolean).join(' · ');
    return (
      <View key={rule.id} style={[styles.row, i > 0 && styles.divider]}>
        <TouchableOpacity
          style={styles.rowMain}
          onPress={() => navigation.navigate('SipForm', { ruleId: rule.id })}
          accessibilityRole="button"
          accessibilityLabel={`${nameOf(rule)}, ${meta}. Edit`}
        >
          <View style={[styles.icon, { backgroundColor: rule.active ? colors.accent.investmentSoft : colors.bg.surfaceAlt }]}>
            <AppIcon name="repeat" size={18} color={rule.active ? colors.accent.investment : colors.text.muted} />
          </View>
          <View style={styles.flex}>
            <Text style={[styles.name, !rule.active && { color: colors.text.secondary }]} numberOfLines={1}>{nameOf(rule)}</Text>
            <Text style={styles.small} numberOfLines={1}>{meta}</Text>
            {rule.active ? (
              <Text style={[styles.small, styles.next]} numberOfLines={1}>
                {next ? `Next: ${fmtDay(next)}${accountLabel(rule.accountId) ? `, from ${accountLabel(rule.accountId)}` : ''}` : 'Finished'}
              </Text>
            ) : null}
          </View>
        </TouchableOpacity>
        <Switch
          value={!!rule.active}
          onValueChange={(v) => setRuleActive(rule.id, v)}
          accessibilityLabel={`${nameOf(rule)} ${rule.active ? 'on' : 'paused'}`}
        />
      </View>
    );
  };

  const total = summary.running.length + summary.paused.length;
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {total === 0 ? (
        <EmptyState
          icon="repeat"
          title="No SIPs yet"
          body="Set up a monthly or weekly investment once. It's added to your investments on its date, and the money leaves the account you choose."
          actionLabel="New SIP"
          onAction={() => navigation.navigate('SipForm')}
          tint={colors.accent.investment}
        />
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.sectionLabel}>Going in every month</Text>
            <Text style={styles.big}>{formatMoneyDisplay(summary.monthly, baseCurrency)}</Text>
            <Text style={styles.small}>
              {summary.running.length} running{summary.paused.length ? ` · ${summary.paused.length} paused` : ''} · {formatMoneyDisplay(summary.monthly * 12, baseCurrency)} a year
            </Text>
          </View>
          {summary.running.length ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel} accessibilityRole="header">Next up</Text>
              <View style={styles.list}>{summary.running.map(row)}</View>
            </View>
          ) : null}
          {summary.paused.length ? (
            <View style={{ gap: 8 }}>
              <Text style={styles.sectionLabel} accessibilityRole="header">Paused</Text>
              <View style={styles.list}>{summary.paused.map(row)}</View>
            </View>
          ) : null}
          <View style={[styles.card, styles.note]}>
            <AppIcon name="info" size={18} color={colors.accent.primary} />
            <Text style={[styles.small, styles.flex, { color: colors.text.primary }]}>
              Each SIP is added to your investments on its date, and the money leaves the account you chose. If the app wasn't opened that day, it's added the next time you open it.
            </Text>
          </View>
        </>
      )}
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: spacing.lg, gap: spacing.lg, paddingBottom: 40 },
  flex: { flex: 1, minWidth: 0 },
  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, gap: 6 },
  note: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  big: { fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, color: c.text.primary, fontVariant: ['tabular-nums'] },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  next: { color: c.accent.investment, fontWeight: '700', marginTop: 2 },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  list: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 14 },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingVertical: 14 },
  divider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  icon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  newBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 12, borderRadius: radii.pill, backgroundColor: c.accent.investmentSoft },
  newBtnText: { fontSize: 13.5, fontWeight: '700', color: c.accent.investment },
});
