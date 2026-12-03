// ----------------------------------------------------------------------------
// App.js — top-level navigation shell.
//
// Structure (5 bottom tabs):
//
//   NavigationContainer
//     └── Tab.Navigator  (bottom tabs)
//           ├── Home           → DashboardScreen (single screen)
//           ├── Transactions   → in-screen top tabs (Income | Expense)
//           │                    with a contextual "+" FAB
//           ├── Wealth         → InvestmentsStack (route 'Invest'; nested)
//           │       ├── NetWorth       (landing: assets − liabilities)
//           │       ├── InvestmentsHome (investment log)
//           │       ├── Portfolio · PortfolioBalance · MarketAllocation
//           │       └── ImportHoldings
//           ├── Plan           → InsightsStack (route 'Insights'; nested)
//           │       ├── PlanHome        (landing: do-this-next + budgets/goals)
//           │       ├── Plans · Budgets · Goals · PlanChooser
//           │       └── InsightsHome    (optional AI review)
//           └── More           → MoreStack (nested!)
//                   ├── MoreMenu        (sectioned hub — Analyze / Track /
//                   │                    Import / Explore / App)
//                   ├── Reports · CashFlow · ActivityTimeline  (Analyze)
//                   ├── Loans · Recurring
//                   │   · Transfers → Transactions tab (legacy redirect)
//                   ├── ImportBankStatement
//                   │   · ImportTransactions               (Import)
//                   ├── EMICalculator · SIPCalculator
//                   │   · TaxCalculator · FireCalculator
//                   │   · FundamentalAnalysis              (Calculators)
//                   ├── LoanDetail                          (loan drill-in)
//                   └── Settings                            (App)
//
// Nested-stack pattern (Wealth / Plan / More): the tab hosts a stack,
// the tab's own header is hidden, and the inner stack manages headers
// and back-navigation.
//
// History:
//   v1 — 7 tabs (Income + Expense split).
//   v2 — 6 tabs (merged into Transactions with top-tabs).
//   v3 — 6 tabs + Analysis promoted from Tools.
//   v4 — 5 tabs. Analysis + Tools + Settings folded into a single
//               "More" hub with a sectioned menu, so daily-use tabs
//               (Home, Transactions, Invest, Insights) stay hero.
//   v5 (this) — same 5 tabs, reframed around "improve your position":
//               Invest → Wealth (lands on Net Worth), Insights → Plan (lands
//               on do-this-next + budgets/goals; AI Insights is one row in it).
//               Route names Invest / Insights are kept so deep links still work.
// ----------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import {
  NavigationContainer,
  DefaultTheme as NavLightTheme,
  DarkTheme as NavDarkTheme,
} from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Platform, Text, View } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';

import { elevation } from './lib/theme';
import { stackTabListeners } from './lib/navigationTabReset';

import DashboardScreen        from './screens/DashboardScreen';
import TransactionsScreen     from './screens/TransactionsScreen';
import InvestmentsScreen      from './screens/InvestmentsScreen';
import AdvancedSettingsScreen from './screens/SettingsScreen';
import SettingsAppearanceScreen from './screens/SettingsAppearanceScreen';
import SettingsAccountsDataScreen from './screens/SettingsAccountsDataScreen';
import SettingsAIScreen       from './screens/SettingsAIScreen';
import PrivacyScreen          from './screens/PrivacyScreen';
import CategoriesScreen       from './screens/CategoriesScreen';
import CategoryDetailScreen   from './screens/CategoryDetailScreen';
import CategoryEditScreen     from './screens/CategoryEditScreen';
import AccountsScreen         from './screens/AccountsScreen';
import AccountActivityScreen  from './screens/AccountActivityScreen';
import DataHealthScreen       from './screens/DataHealthScreen';
import ActivityTimelineScreen from './screens/ActivityTimelineScreen';
import BrokersScreen          from './screens/BrokersScreen';
import SettingsCurrencyScreen from './screens/SettingsCurrencyScreen';
import SettingsRemindersScreen from './screens/SettingsRemindersScreen';
// v4 restructure — MoreMenuScreen absorbs the old Analysis + Tools menus
// into a single sectioned hub. ToolsMenuScreen + AnalysisMenuScreen were
// deleted; if you need to recover them, see git history for App.js v3.
import MoreMenuScreen             from './screens/MoreMenuScreen';
import SettingsHubScreen          from './screens/SettingsHubScreen';
import SettingsPeriodsScreen      from './screens/SettingsPeriodsScreen';
import DeleteByPeriodScreen       from './screens/DeleteByPeriodScreen';
import BudgetHistoryScreen        from './screens/BudgetHistoryScreen';
import GoalHistoryScreen          from './screens/GoalHistoryScreen';
import FinancialToolsScreen       from './screens/FinancialToolsScreen';
import InsightsScreen             from './screens/InsightsScreen';
import EMICalculatorScreenBase   from './screens/EMICalculatorScreen';
import SIPCalculatorScreenBase   from './screens/SIPCalculatorScreen';
import ImportTransactionsScreen  from './screens/ImportTransactionsScreen';
import ImportBankStatementScreen from './screens/ImportBankStatementScreen';
import ReceiptImportScreen from './screens/ReceiptImportScreen';
import RecurringTransactionsScreen from './screens/RecurringTransactionsScreen';
import PlannedPaymentsScreen from './screens/PlannedPaymentsScreen';
import PlansScreen               from './screens/PlansScreen';
import PlanScreen                from './screens/PlanScreen';
import TransfersRedirectScreen   from './screens/TransfersRedirectScreen';
import ReportsScreen             from './screens/ReportsScreen';
import InsurancePoliciesScreen   from './screens/InsurancePoliciesScreen';
import TaxCalculatorScreenBase   from './screens/TaxCalculatorScreen';
import CashFlowScreen            from './screens/CashFlowScreen';
import FireCalculatorScreenBase  from './screens/FireCalculatorScreen';
import SWPCalculatorScreenBase   from './screens/SWPCalculatorScreen';
import MISCalculatorScreenBase   from './screens/MISCalculatorScreen';
import GratuityCalculatorScreenBase from './screens/GratuityCalculatorScreen';
import FundamentalAnalysisScreen from './screens/FundamentalAnalysisScreen';
import StockMarketScreen         from './screens/StockMarketScreen';
import StockHistoryScreen        from './screens/StockHistoryScreen';
import MarketBoardScreen         from './screens/MarketBoardScreen';
import PortfolioScreen        from './screens/PortfolioScreen';
import SipsScreen             from './screens/SipsScreen';
import SipFormScreen          from './screens/SipFormScreen';
import PortfolioBalanceScreen from './screens/PortfolioBalanceScreen';
import MarketAllocationScreen from './screens/MarketAllocationScreen';
import ImportHoldingsScreen   from './screens/ImportHoldingsScreen';
import WealthScreen from './screens/WealthScreen';
import NetWorthScreen         from './screens/NetWorthScreen';
import LoanDetailScreen       from './screens/LoanDetailScreen';
import LoansScreen            from './screens/LoansScreen';
import WelcomeScreen          from './screens/WelcomeScreen';
import SetupWizardScreen      from './screens/SetupWizardScreen';

import AppIcon                  from './components/AppIcon';
import AccountNetWorthSync      from './components/AccountNetWorthSync';
import RecurringTransferSync    from './components/RecurringTransferSync';
import PortfolioNetWorthSync    from './components/PortfolioNetWorthSync';
import GoldChitNetWorthSync     from './components/GoldChitNetWorthSync';
import DriveBackupSync          from './components/DriveBackupSync';
import RemindersSync            from './components/RemindersSync';
import AppLockGate              from './components/AppLockGate';
import BudgetAlertsSync         from './components/BudgetAlertsSync';
import { DateFilterProvider }   from './contexts/DateFilterContext';
import { SettingsProvider }     from './contexts/SettingsContext';
import { TransactionsProvider } from './contexts/TransactionsContext';
import { RecurringProvider }    from './contexts/RecurringContext';
import { PlannedPaymentsProvider } from './contexts/PlannedPaymentsContext';
import { BudgetProvider }       from './contexts/BudgetContext';
import { PortfolioProvider }    from './contexts/PortfolioContext';
import { NetWorthProvider }     from './contexts/NetWorthContext';
import { TransfersProvider }    from './contexts/TransfersContext';
import { LoansProvider }        from './contexts/LoansContext';
import { ToastProvider }        from './contexts/ToastContext';
import { ConfirmSheetProvider } from './contexts/ConfirmSheetContext';
import { AndroidDateTimePickerProvider } from './contexts/AndroidDateTimePickerContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import { GoalsProvider }        from './contexts/GoalsContext';
import { InsurancePoliciesProvider } from './contexts/InsurancePoliciesContext';
import { AllocationProvider }   from './contexts/AllocationContext';
import { AiInsightsProvider }   from './contexts/AiInsightsContext';
import { EntitlementProvider }  from './contexts/EntitlementContext';
import { withCalculatorGate }   from './components/FeatureGate';

// Calculators count one weekly use each on the Free plan (see FeatureGate).
// Routes below use these gated versions, so the rule is applied in one place.
const EMICalculatorScreen      = withCalculatorGate(EMICalculatorScreenBase);
const SIPCalculatorScreen      = withCalculatorGate(SIPCalculatorScreenBase);
const TaxCalculatorScreen      = withCalculatorGate(TaxCalculatorScreenBase);
const FireCalculatorScreen     = withCalculatorGate(FireCalculatorScreenBase);
const SWPCalculatorScreen      = withCalculatorGate(SWPCalculatorScreenBase);
const MISCalculatorScreen      = withCalculatorGate(MISCalculatorScreenBase);
const GratuityCalculatorScreen = withCalculatorGate(GratuityCalculatorScreenBase);
import { APP_DISPLAY_NAME, SCAN_UPLOAD_ENABLED, STORAGE_KEYS, WEALTH_SEGMENTS_ENABLED } from './constants';

const Tab   = createBottomTabNavigator();
const Stack = createNativeStackNavigator();

const TAB_PILL_WIDTH = 52;
const TAB_PILL_HEIGHT = 30;

// Vector-icon renderer for the tab bar.
//
// Every tab keeps its own colour (emerald Today and Menu, blue Money, gold
// Wealth, green Plan) whether or not it is focused. The focused tab also
// gets a tinted pill behind the icon. `tint` is applied directly instead of
// the framework-computed `color` — React Navigation's bottom-tabs (v7.18)
// does not honour a per-screen tabBarActiveTintColor override, so per-tab
// colour has to be driven off `focused` ourselves.
function tabIcon(name, tint, softTint) {
  return ({ focused }) => (
    <View
      style={{
        width: TAB_PILL_WIDTH,
        height: TAB_PILL_HEIGHT,
        borderRadius: TAB_PILL_HEIGHT / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: focused ? softTint : 'transparent',
      }}
    >
      <AppIcon name={name} size={20} color={tint} strokeWidth={2} />
    </View>
  );
}

// Same work-around as tabIcon above, for the label text under it: the tab's
// colour when focused, muted otherwise.
function tabLabel(text, tint, mutedTint, fontFamilyBold) {
  return ({ focused }) => (
    <Text
      style={{
        fontSize: 11,
        fontWeight: fontFamilyBold ? undefined : (focused ? '700' : '600'),
        fontFamily: fontFamilyBold || undefined,
        letterSpacing: 0.15,
        marginTop: 3,
        color: focused ? tint : mutedTint,
      }}
    >
      {text}
    </Text>
  );
}

// Large title used on the first screen of a tab.
function tabRootTitleStyle(colors, fontFamilyBold) {
  return {
    fontSize: 22,
    fontWeight: fontFamilyBold ? undefined : '800',
    fontFamily: fontFamilyBold,
    color: colors.text.primary,
  };
}

// Shared header look for both stacks — computed from the active theme so
// dark mode picks up dark headers / titles without any per-screen edits.
function makeStackScreenOptions(colors, fontFamilyBold, isDark) {
  return {
    headerStyle: { backgroundColor: colors.bg.canvas },
    headerTitleStyle: {
      fontSize: 20,
      fontWeight: fontFamilyBold ? undefined : '800',
      fontFamily: fontFamilyBold,
      color: colors.text.primary,
    },
    headerTintColor: colors.accent.primary,
    headerShadowVisible: false,
    contentStyle: { backgroundColor: colors.bg.canvas },
    // Android 15 / edge-to-edge reports topInset 0 inside nested stacks,
    // which disables native header padding and hides the back button
    // under the status bar. statusBarTranslucent forces that padding on.
    statusBarTranslucent: true,
    statusBarStyle: isDark ? 'light' : 'dark',
  };
}

function HomeStack() {
  const { colors, fontFamilyBold, isDark } = useTheme();
  return (
    <Stack.Navigator screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}>
      <Stack.Screen
        name="DashboardHome"
        component={DashboardScreen}
        options={{
          headerTitle: () => (
            <Text
              style={{
                fontSize: 22,
                fontWeight: fontFamilyBold ? undefined : '800',
                fontFamily: fontFamilyBold || undefined,
                letterSpacing: -0.4,
                color: colors.accent.primary,
              }}
            >
              {APP_DISPLAY_NAME}
            </Text>
          ),
        }}
      />
    </Stack.Navigator>
  );
}

function TransactionsStack() {
  const { colors, fontFamilyBold, isDark } = useTheme();
  return (
    <Stack.Navigator screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}>
      <Stack.Screen
        name="TransactionsHome"
        component={TransactionsScreen}
        options={{
          headerTitle: () => (
            <Text
              style={{
                fontSize: 22,
                fontWeight: fontFamilyBold ? undefined : '800',
                fontFamily: fontFamilyBold || undefined,
                letterSpacing: -0.4,
                color: colors.text.primary,
              }}
            >
              Money
            </Text>
          ),
          headerStyle: { backgroundColor: colors.bg.canvas },
          headerShadowVisible: false,
        }}
      />
    </Stack.Navigator>
  );
}

// Wealth tab (route name 'Invest' is historical). Lands on Net Worth — the
// answer to 'how much do I have?' — with the investment log, portfolio and
// allocation tools one tap away from there.
function InvestmentsStack() {
  const { colors, fontFamilyBold, isDark } = useTheme();
  return (
    <Stack.Navigator
      initialRouteName="NetWorth"
      screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}
    >
      <Stack.Screen
        name="NetWorth"
        component={WEALTH_SEGMENTS_ENABLED ? WealthScreen : NetWorthScreen}
        options={{ headerTitle: WEALTH_SEGMENTS_ENABLED ? 'Wealth' : 'Net Worth', headerTitleStyle: tabRootTitleStyle(colors, fontFamilyBold) }}
      />
    </Stack.Navigator>
  );
}

// Plan tab (route name 'Insights' is historical — the tab is now labelled Plan).
// Landing is PlanScreen: what to do next, budgets/goals status, and links to
// manage them. Budgets/Goals editors (PlansScreen) and AI Insights are pushed
// on top of it.
function InsightsStack() {
  const { colors, fontFamilyBold, isDark } = useTheme();
  return (
    <Stack.Navigator
      initialRouteName="PlanHome"
      screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}
    >
      <Stack.Screen
        name="PlanHome"
        component={PlanScreen}
        options={{ headerTitle: 'Plan', headerTitleStyle: tabRootTitleStyle(colors, fontFamilyBold) }}
      />
    </Stack.Navigator>
  );
}

// More tab — the Menu hub. The pages it links to are in the root stack.
function MoreStack() {
  const { colors, fontFamilyBold, isDark } = useTheme();
  return (
    <Stack.Navigator screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}>
      <Stack.Screen
        name="MoreMenu"
        component={MoreMenuScreen}
        options={{ headerTitle: 'Menu', headerTitleStyle: tabRootTitleStyle(colors, fontFamilyBold) }}
      />
    </Stack.Navigator>
  );
}

// Every page other than a tab's home sits in the root stack, above the tabs.
// It opens on top of whichever screen linked to it, so Back returns there.
function renderDetailScreens() {
  return (
    <>
      <Stack.Screen
        name="InvestmentsHome"
        component={InvestmentsScreen}
        options={{ headerTitle: 'Investments' }}
      />
      <Stack.Screen
        name="Portfolio"
        component={PortfolioScreen}
        options={{ headerTitle: 'Portfolio' }}
      />
      <Stack.Screen
        name="PortfolioBalance"
        component={PortfolioBalanceScreen}
        options={{ headerTitle: 'Allocation', animation: 'none' }}
      />
      <Stack.Screen
        name="MarketAllocation"
        component={MarketAllocationScreen}
        options={{ headerTitle: 'Allocation', animation: 'none' }}
      />
      <Stack.Screen
        name="ImportHoldings"
        component={ImportHoldingsScreen}
        options={{ headerTitle: 'Import holdings' }}
      />
      <Stack.Screen
        name="SIPs"
        component={SipsScreen}
        options={{ headerTitle: 'SIPs' }}
      />
      <Stack.Screen
        name="SipForm"
        component={SipFormScreen}
        options={{ headerTitle: 'Add SIP' }}
      />
      <Stack.Screen
        name="Plans"
        component={PlansScreen}
        options={{ headerTitle: 'Plans' }}
      />
      <Stack.Screen
        name="PlanChooser"
        component={PlansScreen}
        initialParams={{ promptCreate: true }}
        options={{ headerTitle: 'Plans' }}
      />
      <Stack.Screen
        name="Budgets"
        component={PlansScreen}
        initialParams={{ tab: 'budgets' }}
        options={{ headerTitle: 'Plans' }}
      />
      <Stack.Screen
        name="GoalHistory"
        component={GoalHistoryScreen}
        options={{ headerTitle: 'Goal history' }}
      />
      <Stack.Screen
        name="BudgetHistory"
        component={BudgetHistoryScreen}
        options={{ headerTitle: 'Budget history' }}
      />
      <Stack.Screen
        name="Goals"
        component={PlansScreen}
        initialParams={{ tab: 'goals' }}
        options={{ headerTitle: 'Plans' }}
      />
      <Stack.Screen
        name="InsightsHome"
        component={InsightsScreen}
        options={{ headerTitle: 'AI review' }}
      />
      <Stack.Screen
        name="SettingsHub"
        component={SettingsHubScreen}
        options={{ headerTitle: 'Settings' }}
      />
      <Stack.Screen
        name="SettingsPeriods"
        component={SettingsPeriodsScreen}
        options={{ headerTitle: 'Week and month start' }}
      />
      <Stack.Screen
        name="DeleteByPeriod"
        component={DeleteByPeriodScreen}
        options={{ headerTitle: 'Delete by period' }}
      />

      {/* ---- Analyze (was AnalysisStack) ---- */}
      <Stack.Screen
        name="DataHealth"
        component={DataHealthScreen}
        options={{ headerTitle: 'Health check' }}
      />
      <Stack.Screen
        name="ActivityTimeline"
        component={ActivityTimelineScreen}
        options={{ headerTitle: 'Activity and search' }}
      />
      <Stack.Screen
        name="Reports"
        component={ReportsScreen}
        options={{ headerTitle: 'Reports' }}
      />
      <Stack.Screen
        name="CashFlow"
        component={CashFlowScreen}
        options={{ headerTitle: 'Cash flow forecast' }}
      />
      <Stack.Screen
        name="Search"
        component={ActivityTimelineScreen}
        initialParams={{ mode: 'search' }}
        options={{ headerTitle: 'Activity and search' }}
      />

      {/* ---- Track & rules (was ToolsStack) ---- */}
      <Stack.Screen
        name="Loans"
        component={LoansScreen}
        options={{ headerTitle: 'Loans' }}
      />
      <Stack.Screen
        name="LoanDetail"
        component={LoanDetailScreen}
        options={{ headerTitle: 'Loan' }}
      />
      <Stack.Screen
        name="InsurancePolicies"
        component={InsurancePoliciesScreen}
        options={{ headerTitle: 'Insurance' }}
      />
      <Stack.Screen
        name="RecurringTransactions"
        component={RecurringTransactionsScreen}
        options={{ headerTitle: 'Upcoming', animation: 'none' }}
      />
      <Stack.Screen
        name="PlannedPayments"
        component={PlannedPaymentsScreen}
        options={{ headerTitle: 'Upcoming', animation: 'none' }}
      />
      <Stack.Screen
        name="Transfers"
        component={TransfersRedirectScreen}
        options={{ headerTitle: 'Transfers' }}
      />

      {/* ---- Import ---- */}
      <Stack.Screen
        name="ImportBankStatement"
        component={ImportBankStatementScreen}
        options={{ headerTitle: 'Import bank statement' }}
      />
      <Stack.Screen
        name="ImportTransactions"
        component={ImportTransactionsScreen}
        options={{ headerTitle: 'Import transactions' }}
      />
      {SCAN_UPLOAD_ENABLED && (
        <Stack.Screen
          name="ReceiptImport"
          component={ReceiptImportScreen}
          options={{ headerTitle: 'Receipts' }}
        />
      )}

      {/* ---- Financial tools ---- */}
      {/* Tints below reuse each tool's own `accent` from FinancialToolsScreen's
          TOOL_GROUPS / StockMarketScreen's MARKET_TOOLS, so the header matches
          the color the tool was tapped from one screen back. */}
      <Stack.Screen
        name="FinancialTools"
        component={FinancialToolsScreen}
        options={{ headerTitle: 'Calculators' }}
      />
      <Stack.Screen
        name="EMICalculator"
        component={EMICalculatorScreen}
        options={{ headerTitle: 'Loan planner' }}
      />
      <Stack.Screen
        name="SIPCalculator"
        component={SIPCalculatorScreen}
        options={{ headerTitle: 'SIP planner' }}
      />
      <Stack.Screen
        name="TaxCalculator"
        component={TaxCalculatorScreen}
        options={{ headerTitle: 'Tax estimator' }}
      />
      <Stack.Screen
        name="FireCalculator"
        component={FireCalculatorScreen}
        options={{ headerTitle: 'FIRE planner' }}
      />
      <Stack.Screen
        name="SWPCalculator"
        component={SWPCalculatorScreen}
        options={{ headerTitle: 'Withdrawal planner' }}
      />
      <Stack.Screen
        name="MISCalculator"
        component={MISCalculatorScreen}
        options={{ headerTitle: 'Fixed income estimator' }}
      />
      <Stack.Screen
        name="GratuityCalculator"
        component={GratuityCalculatorScreen}
        options={{ headerTitle: 'Gratuity estimator' }}
      />
      <Stack.Screen
        name="FundamentalAnalysis"
        component={FundamentalAnalysisScreen}
        options={{ headerTitle: 'Fundamentals' }}
      />
      <Stack.Screen
        name="StockMarket"
        component={StockMarketScreen}
        options={{ headerTitle: 'Markets' }}
      />
      <Stack.Screen
        name="StockHistory"
        component={StockHistoryScreen}
        options={{ headerTitle: 'Price history' }}
      />
      <Stack.Screen
        name="MarketIndices"
        component={MarketBoardScreen}
        initialParams={{ board: 'indices' }}
        options={{ headerTitle: 'Nifty indices' }}
      />
      <Stack.Screen
        name="MarketGainers"
        component={MarketBoardScreen}
        initialParams={{ board: 'gainers' }}
        options={{ headerTitle: 'Top gainers' }}
      />
      <Stack.Screen
        name="MarketLosers"
        component={MarketBoardScreen}
        initialParams={{ board: 'losers' }}
        options={{ headerTitle: 'Top losers' }}
      />

      {/* ---- App ----
          The 'Settings' hub screen (SettingsHubScreen) that used to sit in
          front of these 4 was removed — MoreMenuScreen now links to each
          of these directly from a flattened "Settings" section, so the
          hub's tap-through is gone. Tints below (except Categories/
          Accounts/Brokers, which reuse SettingsAccountsDataScreen's own
          literal tints for an exact match) mirror MoreMenuScreen's row
          tints for the same area. */}
      <Stack.Screen
        name={'SettingsAppearance'}
        component={SettingsAppearanceScreen}
        options={{ headerTitle: 'Appearance' }}
      />
      <Stack.Screen
        name={'SettingsAccountsData'}
        component={SettingsAccountsDataScreen}
        options={{ headerTitle: 'Accounts and data' }}
      />
      <Stack.Screen
        name={'SettingsAI'}
        component={SettingsAIScreen}
        options={{ headerTitle: 'AI' }}
      />
      <Stack.Screen
        name={'Privacy'}
        component={PrivacyScreen}
        options={{ headerTitle: 'Privacy and your data' }}
      />
      <Stack.Screen
        name={'SettingsAdvanced'}
        component={AdvancedSettingsScreen}
        initialParams={{ section: 'advanced' }}
        options={{ headerTitle: 'Advanced' }}
      />
      {/* Categories were extracted out of Settings in the v4 polish
          pass — Settings now shows a compact hub card that pushes
          into this dedicated screen. See screens/CategoriesScreen.js
          for the segmented-tab layout. */}
      <Stack.Screen
        name="Categories"
        component={CategoriesScreen}
        options={{ headerTitle: 'Categories' }}
      />
      <Stack.Screen name="CategoryDetail" component={CategoryDetailScreen} />
      <Stack.Screen name="CategoryEdit" component={CategoryEditScreen} />
      {/* Accounts got the same treatment as Categories — the two-level
          group-card UI moved out of Settings into its own screen with
          swipe-to-delete on account rows and a header + button for
          quickly adding a new group. See screens/AccountsScreen.js. */}
      <Stack.Screen
        name="Accounts"
        component={AccountsScreen}
        options={{ headerTitle: 'Accounts' }}
      />
      <Stack.Screen
        name="AccountActivity"
        component={AccountActivityScreen}
        options={{ headerTitle: 'Statements' }}
      />
      {/* Brokers — the same v4-polish pattern applied to broker
          management. Accounts hold CASH (HDFC Savings, Cash wallet);
          Brokers hold INVESTMENTS (Zerodha, Groww). Keeping them as
          separate first-class lists preserves the "from account →
          to broker" mental model on investment transactions and
          keeps broker-CSV reconciliation possible. See
          screens/BrokersScreen.js. */}
      <Stack.Screen
        name="Brokers"
        component={BrokersScreen}
        options={{ headerTitle: 'Brokers' }}
      />
      {/* Currency — same v4-polish extraction, applied to the base-
          currency picker + FX rate table that used to live inline on
          Accounts & data. See screens/SettingsCurrencyScreen.js. */}
      <Stack.Screen
        name="Currency"
        component={SettingsCurrencyScreen}
        options={{ headerTitle: 'Currency' }}
      />
      <Stack.Screen
        name="SettingsReminders"
        component={SettingsRemindersScreen}
        options={{ headerTitle: 'Reminders' }}
      />
    </>
  );
}

// The five tabs. Each tab's stack holds only its home screen.
function MainTabs() {
  const { colors, fontFamilyBold } = useTheme();
  const insets = useSafeAreaInsets();
  // Android edge-to-edge (app.json) draws behind the system nav bar — pad the
  // tab bar by the real bottom inset so icons/labels aren't covered.
  const tabBarPadTop = 8;
  const tabBarPadBottom = Math.max(
    insets.bottom,
    Platform.OS === 'ios' ? 20 : Platform.OS === 'android' ? 10 : 8,
  );
  const tabBarHeight = 56 + tabBarPadTop + tabBarPadBottom;

  return (
    <Tab.Navigator
      screenOptions={{
        lazy: true,
        tabBarActiveTintColor:   colors.accent.primary,
        tabBarInactiveTintColor: colors.text.muted,
        tabBarIconStyle: { width: TAB_PILL_WIDTH, height: TAB_PILL_HEIGHT },
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: fontFamilyBold ? undefined : '600',
          fontFamily: fontFamilyBold || undefined,
          letterSpacing: 0.15,
          marginTop: 2,
        },
        tabBarStyle: {
          backgroundColor: colors.bg.surface,
          borderTopColor: colors.border.subtle,
          borderTopWidth: 1,
          paddingTop: tabBarPadTop,
          paddingBottom: tabBarPadBottom,
          height: tabBarHeight,
          ...elevation.none,
        },
        headerStyle: {
          backgroundColor: colors.bg.surface,
          ...elevation.none,
        },
        headerTitleStyle: {
          fontWeight: fontFamilyBold ? undefined : '700',
          fontFamily: fontFamilyBold,
          color: colors.text.primary,
        },
        headerTintColor:  colors.text.primary,
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={HomeStack}
        listeners={stackTabListeners('DashboardHome')}
        options={{
          headerShown: false,
          tabBarLabel: tabLabel('Today', colors.accent.primary, colors.text.muted, fontFamilyBold),
          tabBarIcon: tabIcon('home', colors.accent.primary, colors.accent.primarySoft),
        }}
      />
      {/* Consolidated Income + Expense + Transfer into a single tab.
          See screens/TransactionsScreen.js. */}
      <Tab.Screen
        name="Transactions"
        component={TransactionsStack}
        listeners={stackTabListeners('TransactionsHome')}
        options={{
          headerShown: false,
          tabBarLabel: tabLabel('Money', colors.accent.transfer, colors.text.muted, fontFamilyBold),
          tabBarIcon: tabIcon('arrow-down-up', colors.accent.transfer, colors.state.infoSurface),
        }}
      />
      <Tab.Screen
        name="Invest"
        component={InvestmentsStack}
        listeners={stackTabListeners('NetWorth')}
        options={{
          headerShown: false,
          tabBarLabel: tabLabel('Wealth', colors.accent.wealth, colors.text.muted, fontFamilyBold),
          tabBarIcon: tabIcon('pie-chart', colors.accent.wealth, colors.accent.goldSoft),
        }}
      />
      {/* Insights — AI-generated financial coach. Kept as its own
          tab (not folded into More) since the user just built it out
          and it's the headline "new" feature. Also promoted via a
          hero card on Home for redundancy — either surface gets
          them here. */}
      <Tab.Screen
        name="Insights"
        component={InsightsStack}
        listeners={stackTabListeners('PlanHome')}
        options={{
          headerShown: false,
          tabBarLabel: tabLabel('Plan', colors.accent.income, colors.text.muted, fontFamilyBold),
          tabBarIcon: tabIcon('clipboard-check', colors.accent.income, colors.state.successSurface),
        }}
      />
      {/* More — the catch-all hub. Absorbs the old Analysis + Tools +
          Settings bottom tabs into one sectioned menu. Icon is the
          4-cell grid the previous Tools tab used, so returning users
          still find "everything else" in roughly the same visual
          slot. */}
      <Tab.Screen
        name="More"
        component={MoreStack}
        listeners={stackTabListeners('MoreMenu')}
        options={{
          headerShown: false,
          tabBarLabel: tabLabel('Menu', colors.accent.primary, colors.text.muted, fontFamilyBold),
          tabBarIcon: tabIcon('layout-grid', colors.accent.primary, colors.accent.primarySoft),
        }}
      />
    </Tab.Navigator>
  );
}

// -----------------------------------------------------------------------------
// ThemedApp — the reactive shell.
//
// Split out from <App> so it can call useTheme() (which requires being INSIDE
// <ThemeProvider>). Every prop below that references a color is a live read
// from the active palette, so switching light ↔ dark in Settings updates:
//   - NavigationContainer's background / card / text / border / primary
//   - StatusBar icon color
//   - The root View background (fills the safe-area edges)
//   - Tab bar background, active/inactive tint, top border
//   - Header background, title color, tint (back button)
//
// Screens whose bodies still use static StyleSheet.create() will not update
// until they've been migrated to `useThemedStyles`. That work is being rolled
// out incrementally — for now the chrome flips dark and gives the user
// immediate feedback that their choice took effect.
// -----------------------------------------------------------------------------
function ThemedApp() {
  const { colors, isDark, ready, fontsLoaded, fontFamilyBold } = useTheme();

  // Whether the one-time Welcome screen has already been dismissed on this
  // device. `null` = not yet loaded from storage (don't flash either state
  // while we don't know); `true`/`false` once resolved.
  const [welcomeSeen, setWelcomeSeen] = useState(null);
  const [wizardOpen, setWizardOpen] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([STORAGE_KEYS.welcome_screen_seen, STORAGE_KEYS.setup_wizard_pending])
      .then((rows) => {
        const values = Object.fromEntries(rows);
        setWelcomeSeen(values[STORAGE_KEYS.welcome_screen_seen] === 'true');
        // Resume the wizard if the app was closed in the middle of it.
        if (values[STORAGE_KEYS.setup_wizard_pending] === '1') setWizardOpen(true);
      })
      .catch(() => setWelcomeSeen(true));
  }, []);

  // The setup wizard only follows a fresh Welcome dismissal, so returning
  // users (welcome already seen) never see it.
  const handleWelcomeDismiss = () => {
    AsyncStorage.setItem(STORAGE_KEYS.welcome_screen_seen, 'true').catch(() => {});
    AsyncStorage.setItem(STORAGE_KEYS.setup_wizard_pending, '1').catch(() => {});
    setWelcomeSeen(true);
    setWizardOpen(true);
  };

  const handleWizardDone = ({ confirmed }) => {
    if (confirmed) {
      AsyncStorage.setItem(STORAGE_KEYS.setup_currency_confirmed, '1').catch(() => {});
    }
    AsyncStorage.removeItem(STORAGE_KEYS.setup_wizard_pending).catch(() => {});
    // Finished or skipped, the wizard has run (Home hides the "Get started"
    // card after a finished wizard).
    AsyncStorage.setItem(STORAGE_KEYS.setup_wizard_done, confirmed ? 'finished' : 'skipped').catch(() => {});
    setWizardOpen(false);
  };

  useEffect(() => {
    if (ready && fontsLoaded) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [ready, fontsLoaded]);

  // Wait for the persisted theme choice (and the welcome-seen flag) before
  // rendering anything so we don't briefly flash the wrong palette/screen
  // on cold start.
  if (!ready || !fontsLoaded || welcomeSeen === null) return null;

  if (!welcomeSeen) {
    return <WelcomeScreen onDismiss={handleWelcomeDismiss} />;
  }

  if (wizardOpen) {
    return <SetupWizardScreen onDone={handleWizardDone} />;
  }

  const navTheme = {
    ...(isDark ? NavDarkTheme : NavLightTheme),
    colors: {
      ...(isDark ? NavDarkTheme.colors : NavLightTheme.colors),
      background: colors.bg.canvas,
      card:       colors.bg.surface,
      text:       colors.text.primary,
      border:     colors.border.subtle,
      primary:    colors.accent.primary,
    },
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <NavigationContainer theme={navTheme}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Stack.Navigator screenOptions={makeStackScreenOptions(colors, fontFamilyBold, isDark)}>
          <Stack.Screen name="Tabs" component={MainTabs} options={{ headerShown: false }} />
          {renderDetailScreens()}
        </Stack.Navigator>
      </NavigationContainer>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ToastProvider>
          <AndroidDateTimePickerProvider>
          <ConfirmSheetProvider>
          <EntitlementProvider>
          <SettingsProvider>
          <TransactionsProvider>
            <RecurringProvider>
              <PlannedPaymentsProvider>
              <InsurancePoliciesProvider>
              <BudgetProvider>
                <PortfolioProvider>
                  <NetWorthProvider>
                    <TransfersProvider>
                      <LoansProvider>
                        <GoalsProvider>
                          <AllocationProvider>
                          {/* AiInsightsProvider must sit INSIDE all the
                              data providers above — it reads from every
                              one of them to build the LLM summary. Kept
                              INSIDE DateFilter too so future insights
                              can honour the user's active date window. */}
                          <AiInsightsProvider>
                            <DateFilterProvider>
                              <AccountNetWorthSync />
                              <RecurringTransferSync />
                              <PortfolioNetWorthSync />
                              <GoldChitNetWorthSync />
                              <DriveBackupSync />
                              <RemindersSync />
                              <BudgetAlertsSync />
                              <AppLockGate>
                                <ThemedApp />
                              </AppLockGate>
                            </DateFilterProvider>
                          </AiInsightsProvider>
                          </AllocationProvider>
                        </GoalsProvider>
                      </LoansProvider>
                    </TransfersProvider>
                  </NetWorthProvider>
                </PortfolioProvider>
              </BudgetProvider>
              </InsurancePoliciesProvider>
              </PlannedPaymentsProvider>
            </RecurringProvider>
          </TransactionsProvider>
          </SettingsProvider>
          </EntitlementProvider>
          </ConfirmSheetProvider>
          </AndroidDateTimePickerProvider>
        </ToastProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
