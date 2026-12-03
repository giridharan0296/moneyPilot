import { ScrollView, View } from 'react-native';

import { SectionHead } from '../components/CalculatorUi';
import HelpSheet from '../components/HelpSheet';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

const TOOL_GROUPS = [
  {
    title: 'Plan and grow',
    tools: [
      {
        route: 'SIPCalculator',
        icon: 'trending-up',
        name: 'SIP planner',
        description: 'What a monthly investment grows to',
        accent: 'investment',
      },
      {
        route: 'FireCalculator',
        icon: 'flame',
        name: 'FIRE planner',
        description: 'When your money can replace your salary',
        accent: 'expense',
      },
      {
        route: 'SWPCalculator',
        icon: 'trending-down',
        name: 'Withdrawal planner',
        description: 'How long a corpus lasts with SWP',
        accent: 'income',
      },
      {
        route: 'MISCalculator',
        icon: 'wallet',
        name: 'Fixed income estimator',
        description: 'Monthly income from a lump sum',
        accent: 'transfer',
      },
      {
        route: 'CashFlow',
        icon: 'activity',
        name: 'Cash flow forecast',
        description: 'Your balance with upcoming recurring rules',
        accent: 'primary',
      },
    ],
  },
  {
    title: 'Borrowing and tax',
    tools: [
      {
        route: 'EMICalculator',
        icon: 'calculator',
        name: 'Loan planner',
        description: 'EMI, prepayment and rate scenarios',
        accent: 'amber',
      },
      {
        route: 'TaxCalculator',
        icon: 'receipt',
        name: 'Tax estimator',
        description: 'Old and new regime, HRA, from a payslip',
        accent: 'investment',
      },
      {
        route: 'GratuityCalculator',
        icon: 'receipt',
        name: 'Gratuity estimator',
        description: 'What you receive when you leave',
        accent: 'income',
      },
    ],
  },
  {
    title: 'Investing',
    tools: [
      {
        route: 'FundamentalAnalysis',
        icon: 'search',
        name: 'Fundamentals',
        description: 'Valuation, quality, growth and risk for a stock',
        accent: 'transfer',
      },
    ],
  },
];

export default function FinancialToolsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const tints = {
    primary: colors.accent.primary,
    income: colors.accent.income,
    expense: colors.accent.expense,
    investment: colors.accent.investment,
    transfer: colors.accent.transfer,
    amber: colors.state.warningSurfaceText,
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
    >
      {TOOL_GROUPS.map((group, groupIndex) => (
        <View key={group.title}>
          <SectionHead label={group.title}>
            {groupIndex === 0 ? (
              <HelpSheet
                title="Calculators"
                summary="These planners and research tools are for exploring scenarios. They do not change your accounts, transactions, or portfolio."
                items={['Use them to compare scenarios before recording real activity.', 'Your saved financial data remains unchanged.']}
              />
            ) : null}
          </SectionHead>
          <MenuGroup>
            {group.tools.map((tool, index) => (
              <MenuRow
                key={tool.route}
                grouped
                first={index === 0}
                icon={tool.icon}
                title={tool.name}
                description={tool.description}
                tint={tints[tool.accent]}
                onPress={() => navigation.navigate(tool.route)}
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
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 32, gap: 18 },
});
