// ----------------------------------------------------------------------------
// MoreMenuScreen
//
// The catch-all hub for everything that isn't a daily primary action (Today /
// Money / Wealth / Plan have their own bottom tabs). Grouped into
// a few sections, each rendered as ONE list, so the menu can be scanned by
// section title without reading every description:
//
//   Analyze             — trends, history and forecasts
//   Accounts and cards  — what the money sits in and how it is labelled
//   Import              — bulk data-in flows
//   Explore             — calculators and market research (rarely daily)
// ----------------------------------------------------------------------------

import { useLayoutEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import MoreTile from '../components/MoreTile';
import KeyboardSafeView from '../components/KeyboardSafeView';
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
import { showDialog } from '../lib/dialog';

const RECURRING_DUE_SOON_DAYS = 7;

// `color` is a key into theme.accent — resolved at render time so each item
// keeps its own identity in both light and dark theme, matching the colour
// identity the Home cards and bottom tab bar already have (rather than
// every row using the one flat theme.accent.primary as before).
// See `attentionBadges` in the component for the "needs attention" count some
// rows carry.
const SECTIONS = [
  {
    title: 'Analyze',
    items: [
      { route: 'Reports', icon: 'bar-chart-2', name: 'Reports', short: 'Categories, trends, top spends', desc: 'Categories, 12-month trend, top spends and savings rate.', color: 'investment' },
      { route: 'ActivityTimeline', icon: 'search', name: 'Activity and search', short: 'Timeline of everything', desc: 'Everything you recorded, by day, with search and filters.', color: 'transfer' },
      { route: 'AccountActivity', icon: 'wallet', name: 'Statements', short: 'Money in and out per account', desc: 'Opening, money in/out and closing balance per account.', keywords: 'account activity balance', color: 'income' },
      { route: 'CashFlow', icon: 'trending-up', name: 'Cash flow forecast', short: 'Balance 30 to 180 days out', desc: 'Project your balance from recurring rules, loans and planned payments, 30–180 days out.', color: 'warningText' },
      { route: 'DataHealth', icon: 'clipboard-check', name: 'Health check', short: 'Find duplicates and broken links', desc: 'Find broken links, bad imports and duplicates before they skew totals.', keywords: 'data check', color: 'primary', badgeTone: 'danger' },
    ],
  },
  {
    title: 'Accounts and cards',
    items: [
      { route: 'Accounts', icon: 'wallet', name: 'Accounts', short: 'Banks, cards and credit limits', desc: 'Bank accounts, credit cards, limits and minimum balances.', keywords: 'bank card credit limit minimum balance group', color: 'primary' },
      { route: 'Categories', icon: 'tag', name: 'Categories', short: 'Income and expense types', desc: 'Income, expense and investment categories and sub-categories.', keywords: 'sub-category nature must need want', color: 'cyan' },
      { route: 'Brokers', icon: 'briefcase', name: 'Brokers', short: 'Where you hold stocks', desc: 'Brokers and platforms where you hold investments.', color: 'investment' },
      { route: 'Currency', icon: 'repeat', name: 'Currency', short: 'Base currency and rates', desc: 'Base currency and exchange rates.', keywords: 'fx exchange rate', color: 'transfer' },
    ],
  },
  {
    // Not shown as tiles: these live on Plan and Wealth. Kept so search and
    // their attention badges still find them.
    title: 'Track',
    searchOnly: true,
    items: [
      { route: 'RecurringTransactions', icon: 'calendar-repeat', name: 'Repeating', short: 'Salary, rent, SIPs', desc: 'Auto-add salary, rent, subscriptions and SIPs.', keywords: 'recurring', color: 'lime' },
      { route: 'Loans', icon: 'loan', name: 'Loans', short: 'EMIs, IOUs and money lent', desc: 'EMIs, IOUs and money lent.', keywords: 'emi loan borrow lend debt iou', color: 'expense' },
      { route: 'PlannedPayments', icon: 'calendar-pin', name: 'One-off payments', short: 'Money due once', desc: 'One-off money you expect in or must pay out, shown in the cash flow forecast.', keywords: 'planned', color: 'sky' },
      { route: 'InsurancePolicies', icon: 'shield', name: 'Insurance', short: 'Policies and renewals', desc: 'Policies, premiums and renewal dates.', color: 'teal' },
    ],
  },
  {
    title: 'Import',
    items: [
      { route: 'ImportBankStatement', icon: 'landmark', name: 'Bank statement', short: 'HDFC, ICICI, SBI files', desc: 'HDFC / ICICI / SBI CSV or Excel, with duplicate protection.', color: 'slate' },
      { route: 'ImportTransactions', icon: 'download', name: 'Transactions CSV', short: 'Any file, with mapping', desc: 'Any CSV file, with manual column mapping.', color: 'pink' },
      ...(SCAN_UPLOAD_ENABLED ? [{ route: 'ReceiptImport', icon: 'receipt', name: 'Receipts', short: 'Expenses from bill photos', desc: 'Add expenses from up to 2 bill photos at a time. Bulk upload coming soon.', color: 'orange' }] : []),
    ],
  },
  {
    title: 'Explore',
    items: [
      { route: 'FinancialTools', icon: 'calculator', name: 'Calculators', short: 'SIP, FIRE, loan and tax planners', desc: 'SIP, FIRE, loans, tax and other planners.', keywords: 'financial tools', color: 'fuchsia' },
      { route: 'StockMarket', icon: 'trending-up', name: 'Markets', short: 'Indices, movers, fundamentals', desc: 'Indices, gainers, losers and stock fundamentals.', keywords: 'stock market', color: 'investment' },
    ],
  },
  {
    // Used to be a single 'Settings' row that opened a Settings hub screen
    // with these same cards; searchable here, reached from the header gear.
    title: 'Settings',
    searchOnly: true,
    items: [
      { route: 'SettingsAppearance', icon: 'sun', name: 'Appearance', desc: 'Theme and app-wide font.', keywords: 'theme dark light font hide amounts privacy', color: 'violet' },
      { route: 'SettingsAccountsData', icon: 'wallet', name: 'Accounts and data', desc: 'Financial accounts, categories, brokers, and currency.', keywords: 'accounts categories groups brokers currency minimum balance', color: 'sky' },
      { route: 'SettingsPeriods', icon: 'calendar', name: 'Week and month start', desc: 'First day of the week and the date your month starts.', keywords: 'week monday sunday month start salary day period cycle', color: 'teal' },
      { route: 'SettingsReminders', icon: 'bell', name: 'Reminders', desc: 'Daily reminder, bills, renewals and budget alerts.', keywords: 'reminder notification alarm daily', color: 'orange' },
      { route: 'SettingsAI', icon: 'sparkles', name: 'AI', desc: 'AI review provider and voice-transcription credentials.', keywords: 'insights openai whisper voice key provider', color: 'cyan' },
      { route: 'SettingsAdvanced', icon: 'wrench', name: 'Advanced', desc: 'Export, backup, restore, demo data, storage, and reset.', keywords: 'backup restore export import drive google storage reset delete demo data', color: 'expense' },
      { route: 'Privacy', icon: 'shield', name: 'Privacy and your data', desc: 'What stays on your phone, what leaves it, and how to delete it.', keywords: 'privacy policy data safety delete personal information', color: 'income' },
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
    () => SECTIONS.filter((s) => !s.searchOnly),
    [],
  );
  // Features that can be pinned: every tile, plus the search-only trackers.
  const pinnable = useMemo(
    () => SECTIONS.filter((s) => s.title !== 'Settings').flatMap((s) => s.items),
    [],
  );
  const pinnedItems = useMemo(() => resolvePins(pins, pinnable), [pins, pinnable]);

  const openTileMenu = (item) => {
    const pinned = pins.includes(item.route);
    showDialog(item.name, item.desc, [
      {
        text: pinned ? 'Remove from Quick access' : 'Pin to Quick access',
        onPress: async () => {
          const res = await toggleMorePin(item.route);
          if (!res.ok) {
            showDialog('Quick access is full', 'Remove one first (long-press it), then pin this one.');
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
          style={styles.gear}
          accessibilityRole="button"
          accessibilityLabel="Settings"
        >
          <AppIcon name="settings" size={21} color={colors.accent.primary} />
        </TouchableOpacity>
      ),
    });
  }, [navigation, styles, colors.accent.primary]);

  if (MORE_GRID_ENABLED) {
    const searching = query.trim().length > 0;
    return (
      <KeyboardSafeView>
        <ScrollView style={styles.screen} contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.searchBox}>
            <AppIcon name="search" size={20} color={colors.accent.transfer} />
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
                      description={item.short}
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
                      description={item.short}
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
      </KeyboardSafeView>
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
                onPress={() => navigation.navigate(item.route)}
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
  container: { padding: 16, paddingTop: 4, paddingBottom: 40 },
  section: { marginBottom: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  gear: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, minHeight: 48,
    borderRadius: 16, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
    marginBottom: 20,
  },
  searchInput: { flex: 1, fontSize: 14.5, color: c.text.primary, paddingVertical: 10 },
  empty: { textAlign: 'center', color: c.text.muted, fontSize: 13, paddingVertical: 32 },
  sectionTitle: {
    fontSize: 11.5,
    fontWeight: '700',
    color: c.text.muted,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: 10,
  },
});
