// ----------------------------------------------------------------------------
// SettingsHubScreen — the Settings rows, one tap away from the gear icon on the
// More tab. Accounts, categories, brokers and currency live under More.
// ----------------------------------------------------------------------------

import { ScrollView } from 'react-native';

import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

const ROWS = [
  {
    route: 'SettingsAppearance',
    icon: 'sun',
    title: 'Appearance',
    description: 'Theme and app-wide font.',
    tint: (c) => c.accent.investment,
  },
  {
    route: 'SettingsPeriods',
    icon: 'calendar',
    title: 'Week and month start',
    description: 'First day of the week and the date your month starts.',
    tint: (c) => c.accent.primary,
  },
  {
    route: 'SettingsReminders',
    icon: 'bell',
    title: 'Reminders',
    description: 'Daily reminder, bills, renewals and budget alerts.',
    tint: (c) => c.accent.orange,
  },
  {
    route: 'SettingsAI',
    icon: 'sparkles',
    title: 'AI',
    description: 'AI review provider and voice-transcription credentials.',
    tint: (c) => c.accent.transfer,
  },
  {
    route: 'SettingsAdvanced',
    icon: 'wrench',
    title: 'Advanced',
    description: 'Export, backup, restore, demo data, storage and reset.',
    tint: (c) => c.accent.expense,
  },
  {
    route: 'Privacy',
    icon: 'shield',
    title: 'Privacy and your data',
    description: 'What stays on your phone, what leaves it, and how to delete it.',
    tint: (c) => c.accent.income,
  },
];

export default function SettingsHubScreen({ navigation }) {
  const styles = useThemedStyles((c) => ({
    screen: { flex: 1, backgroundColor: c.bg.canvas },
    container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40 },
  }));
  const colors = useThemeColors();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <MenuGroup>
        {ROWS.map((row, i) => (
          <MenuRow
            key={row.route}
            grouped
            first={i === 0}
            icon={row.icon}
            title={row.title}
            description={row.description}
            tint={row.tint(colors)}
            onPress={() => navigation.navigate(row.route)}
          />
        ))}
      </MenuGroup>
    </ScrollView>
  );
}
