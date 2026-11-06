// ----------------------------------------------------------------------------
// MoreMenuScreen
//
// The catch-all hub for everything that isn't a daily primary action (Home /
// Transactions / Invest / Insights have their own bottom tabs). Grouped into
// a few sections, each rendered as ONE list, so the menu can be scanned by
// section title without reading every description:
//
//   Analyze        — trends, history and forecasts
//   Track          — rules and ongoing commitments (Plans live in the Plan tab)
//   Import         — bulk data-in flows
//   Explore        — calculators and market research (rarely daily)
//   App            — configuration
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import MoreTile from '../components/MoreTile';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { useLoans } from '../contexts/LoansContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { useTransfers } from '../contexts/TransfersContext';
import { MORE_GRID_ENABLED, SCAN_UPLOAD_ENABLED } from '../constants';
import { filterMenuItems } from '../lib/moreMenuSearch';
import { toggleMorePin, useMorePins } from '../lib/morePins';
import { resolvePins } from '../lib/morePinsCore';
import { buildDataHealthReport } from '../lib/dataHealth';
import { renewalStatus } from '../lib/insurancePolicies';
import { upcomingOccurrence } from '../lib/recurring';

const RECURRING_DUE_SOON_DAYS = 7;

// `color` is a key into theme.accent — resolved at render time so each item
// keeps its own identity in both light and dark theme, matching the colour
// identity the Home cards and bottom tab bar already have (rather than
// every row using the one flat theme.accent.primary as before).
// Every row below gets its OWN accent color — none repeat anywhere on this
// screen — so color stops being decorative noise and can actually help you
// spot a row while scanning. See `attentionBadges` in the component for the
// "needs attention" count some rows carry.
export const SECTIONS = [
  {
    title: 'Analyze',
    items: [
      { route: 'Reports', icon: 'bar-chart-2', name: 'Reports', desc: 'Categories, 12-month trend, top spends and savings rate.', color: 'investment' },
      { route: 'ActivityTimeline', icon: 'search', name: 'Activity & search', desc: 'Timeline of everything, plus advanced transaction search.', color: 'primary' },
      { route: 'AccountActivity', icon: 'wallet', name: 'Account activity', desc: 'Opening, money in/out and closing balance per account.', color: 'income' },
      { route: 'CashFlow', icon: 'trending-up', name: 'Cash flow forecast', desc: 'Project your balance from recurring rules, loans and planned payments, 30–180 days out.', color: 'orange' },
      { route: 'DataHealth', icon: 'check', name: 'Data check', desc: 'Find broken links, bad imports and duplicates before they skew totals.', color: 'gold', badgeTone: 'danger' },
    ],
  },
  {
    title: 'Track',
    items: [
      { route: 'RecurringTransactions', icon: 'repeat', name: 'Recurring', desc: 'Auto-add salary, rent, subscriptions and SIPs.', color: 'lime' },
      { route: 'Loans', icon: 'landmark', name: 'Loans', desc: 'EMIs, IOUs and money lent.', keywords: 'emi loan borrow lend debt iou', color: 'expense' },
      { route: 'PlannedPayments', icon: 'calendar', name: 'Planned payments', desc: 'One-off money you expect in or must pay out, shown in the cash flow forecast.', color: 'sky' },
      { route: 'InsurancePolicies', icon: 'shield', name: 'Insurance', desc: 'Policies, premiums and renewal dates.', color: 'teal' },
    ],
  },
  {
    title: 'Import',
    items: [
      { route: 'ImportBankStatement', icon: 'landmark', name: 'Bank statement', desc: 'HDFC / ICICI / SBI CSV or Excel, with duplicate protection.', color: 'slate' },
      { route: 'ImportTransactions', icon: 'download', name: 'Transactions CSV', desc: 'Any CSV file, with manual column mapping.', color: 'pink' },
      ...(SCAN_UPLOAD_ENABLED ? [{ route: 'ReceiptImport', icon: 'receipt', name: 'Receipts to transactions', desc: 'Add expenses from up to 2 bill photos at a time. Bulk upload coming soon.', color: 'orange' }] : []),
    ],
  },
  {
    title: 'Explore',
    items: [
      { route: 'FinancialTools', icon: 'calculator', name: 'Financial tools', desc: 'SIP, FIRE, loans, tax and other planners.', color: 'fuchsia' },
      { route: 'StockMarket', icon: 'trending-up', name: 'Stock market', desc: 'Indices, gainers, losers and stock fundamentals.', color: 'investmentStrong' },
    ],
  },
  {
    // Used to be a single 'Settings' row that opened a Settings hub screen
    // with these same 5 cards. Flattened directly in here so reaching any
    // one of them is one tap from More instead of two.
    title: 'Settings',
    items: [
      { route: 'GuidedOnboarding', icon: 'sparkles', name: 'Guided onboarding', desc: 'Replay the quick tour of accounts, transactions, and reports.', color: 'yellow' },
      { route: 'SettingsAppearance', icon: 'sun', name: 'Appearance', desc: 'Theme and app-wide font.', keywords: 'theme dark light font hide amounts privacy', color: 'violet' },
      { route: 'SettingsAccountsData', icon: 'wallet', name: 'Accounts & data', desc: 'Financial accounts, categories, brokers, and currency.', keywords: 'accounts categories groups brokers currency minimum balance', color: 'sky' },
      { route: 'SettingsPeriods', icon: 'calendar', name: 'Week & month start', desc: 'First day of the week and the date your month starts.', keywords: 'week monday sunday month start salary day period cycle', color: 'teal' },
      { route: 'SettingsReminders', icon: 'bell', name: 'Alarm setting', desc: 'Daily reminder, bills, renewals and budget alerts.', keywords: 'reminder notification alarm daily', color: 'orange' },
      { route: 'SettingsAI', icon: 'sparkles', name: 'AI', desc: 'AI Insights provider and voice-transcription credentials.', keywords: 'insights openai whisper voice key provider', color: 'cyan' },
      { route: 'SettingsAdvanced', icon: 'wrench', name: 'Advanced', desc: 'Export, backup, restore, demo data, storage, and reset.', keywords: 'backup restore export import drive google storage reset delete demo data', color: 'expense' },
    ],
  },
];

export default function MoreMenuScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();

  const { policies } = useInsurancePolicies();
  const { rules } = useRecurring();
  const { expenses, income, investments } = useTransactions();
  const { transfers } = useTransfers();
  const { accounts, categories, baseCurrency } = useSettings();
  const { holdings } = usePortfolio();
  const { loans } = useLoans();

  // "Needs attention" counts for the rows that have somewhere to point —
  // computed here once per section-render rather than making each row
  // re-derive its own, and kept cheap: renewalStatus/upcomingOccurrence are
  // O(1) date math per item, only buildDataHealthReport does real work
  // (several O(n) passes), so it's the one wrapped in its own memo below.
  const insuranceDueSoon = useMemo(() => (policies ?? []).filter((p) => {
    if (!p.active) return false;
    const status = renewalStatus(p.renewalDate);
    return status?.kind === 'soon' || status?.kind === 'overdue';
  }).length, [policies]);

  const recurringDueSoon = useMemo(() => {
    const today = new Date();
    return (rules ?? []).filter((r) => {
      if (!r.active) return false;
      const next = upcomingOccurrence(r, today);
      if (!next) return false;
      const days = Math.round((next - today) / 86400000);
      return days >= 0 && days <= RECURRING_DUE_SOON_DAYS;
    }).length;
  }, [rules]);

  const dataHealthReport = useMemo(() => buildDataHealthReport({
    expenses, income, investments, transfers, accounts, categories,
    baseCurrency, holdings, loans,
  }), [expenses, income, investments, transfers, accounts, categories, baseCurrency, holdings, loans]);

  const goTo = (item) => {
    if (item.route === 'GuidedOnboarding') {
      // An overlay driven by Dashboard state, not a screen of its own.
      navigation.getParent()?.navigate('Dashboard', { startOnboarding: Date.now() });
      return;
    }
    navigation.navigate(item.route);
  };

  const attentionBadges = {
    InsurancePolicies: insuranceDueSoon,
    RecurringTransactions: recurringDueSoon,
    DataHealth: dataHealthReport.errorCount + dataHealthReport.warningCount,
  };

  const [query, setQuery] = useState('');
  const results = useMemo(() => filterMenuItems(SECTIONS, query), [query]);
  const pins = useMorePins();
  const gridSections = useMemo(
    () => SECTIONS.filter((s) => s.title !== 'Settings'),
    [],
  );
  // Features that can be pinned: every tile in the grid.
  const pinnable = useMemo(() => gridSections.flatMap((s) => s.items), [gridSections]);
  const pinnedItems = useMemo(() => resolvePins(pins, pinnable), [pins, pinnable]);

  const openTileMenu = (item) => {
    const pinned = pins.includes(item.route);
    Alert.alert(item.name, item.desc, [
      {
        text: pinned ? 'Remove from Quick access' : 'Pin to Quick access',
        onPress: async () => {
          const res = await toggleMorePin(item.route);
          if (!res.ok) {
            Alert.alert('Quick access is full', 'Remove one first (long-press it), then pin this one.');
          }
        },
      },
      { text: 'Close', style: 'cancel' },
    ]);
  };

  // Settings live behind a gear in the header in grid mode.
  useLayoutEffect(() => {
    if (!MORE_GRID_ENABLED) return;
    navigation.setOptions({
      headerRight: () => (
        <TouchableOpacity
          onPress={() => navigation.navigate('SettingsHub')}
          hitSlop={12}
          style={{ paddingHorizontal: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <AppIcon name="settings" size={22} color={colors.text.primary} strokeWidth={2.2} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, colors.text.primary]);

  if (MORE_GRID_ENABLED) {
    const searching = query.trim().length > 0;
    return (
      <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.searchBox}>
          <AppIcon name="search" size={16} color={colors.text.muted} strokeWidth={2} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search features"
            placeholderTextColor={colors.text.muted}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search features"
          />
          {searching ? (
            <TouchableOpacity onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
              <AppIcon name="x" size={16} color={colors.text.muted} strokeWidth={2.2} />
            </TouchableOpacity>
          ) : null}
        </View>

        {searching ? (
          results.length === 0 ? (
            <Text style={styles.empty}>No feature matches "{query.trim()}".</Text>
          ) : (
            <MenuGroup>
              {results.map((item, i) => (
                <MenuRow
                  key={item.route}
                  grouped
                  first={i === 0}
                  icon={item.icon}
                  title={item.name}
                  description={item.desc}
                  tint={colors.accent[item.color] ?? colors.accent.primary}
                  badge={attentionBadges[item.route]}
                  badgeTone={item.badgeTone}
                  onPress={() => goTo(item)}
                />
              ))}
            </MenuGroup>
          )
        ) : (
          <>
          {pinnedItems.length > 0 ? (
            <View style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">Quick access</Text>
              <View style={styles.grid}>
                {pinnedItems.map((item) => (
                  <MoreTile
                    key={`pin_${item.route}`}
                    icon={item.icon}
                    title={item.name}
                    tint={colors.accent[item.color] ?? colors.accent.primary}
                    badge={attentionBadges[item.route]}
                    badgeTone={item.badgeTone}
                    onPress={() => goTo(item)}
                    onLongPress={() => openTileMenu(item)}
                  />
                ))}
              </View>
            </View>
          ) : null}
          {gridSections.map((section) => (
            <View key={section.title} style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
              <View style={styles.grid}>
                {section.items.map((item) => (
                  <MoreTile
                    key={item.route}
                    icon={item.icon}
                    title={item.name}
                    tint={colors.accent[item.color] ?? colors.accent.primary}
                    badge={attentionBadges[item.route]}
                    badgeTone={item.badgeTone}
                    onPress={() => goTo(item)}
                    onLongPress={() => openTileMenu(item)}
                  />
                ))}
              </View>
            </View>
          ))}
          </>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {SECTIONS.map((section) => (
        <View key={section.title} style={styles.section}>
          <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
          <MenuGroup>
            {section.items.map((item, i) => (
              <MenuRow
                key={item.route}
                grouped
                first={i === 0}
                icon={item.icon}
                title={item.name}
                description={item.desc}
                tint={colors.accent[item.color] ?? colors.accent.primary}
                badge={attentionBadges[item.route]}
                badgeTone={item.badgeTone}
                onPress={() => {
                  if (item.route === 'GuidedOnboarding') {
                    // Guided onboarding isn't a screen of its own — it's an
                    // overlay driven by Dashboard state. Mirrors the same
                    // special-case SettingsHubScreen used to handle.
                    navigation.getParent()?.navigate('Dashboard', { startOnboarding: Date.now() });
                    return;
                  }
                  navigation.navigate(item.route);
                }}
              />
            ))}
          </MenuGroup>
        </View>
      ))}
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { padding: 16, paddingBottom: 40 },
  section: { marginBottom: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44,
    borderRadius: 12, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
    marginBottom: 16,
  },
  searchInput: { flex: 1, fontSize: 14, color: c.text.primary, paddingVertical: 10 },
  empty: { textAlign: 'center', color: c.text.muted, fontSize: 13, paddingVertical: 32 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: c.text.secondary,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
});
