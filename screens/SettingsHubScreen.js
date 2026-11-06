// ----------------------------------------------------------------------------
// SettingsHubScreen — the Settings rows, one tap away from the gear icon on the
// More tab. The rows are the "Settings" section of the More menu.
// ----------------------------------------------------------------------------

import { ScrollView } from 'react-native';

import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { SECTIONS } from './MoreMenuScreen';

const SETTINGS_ITEMS = SECTIONS.find((s) => s.title === 'Settings')?.items ?? [];

export default function SettingsHubScreen({ navigation }) {
  const styles = useThemedStyles((c) => ({
    screen: { flex: 1, backgroundColor: c.bg.canvas },
    container: { padding: 16, paddingBottom: 40 },
  }));
  const colors = useThemeColors();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <MenuGroup>
        {SETTINGS_ITEMS.map((item, i) => (
          <MenuRow
            key={item.route}
            grouped
            first={i === 0}
            icon={item.icon}
            title={item.name}
            description={item.desc}
            tint={colors.accent[item.color] ?? colors.accent.primary}
            onPress={() => {
              if (item.route === 'GuidedOnboarding') {
                navigation.getParent()?.navigate('Dashboard', { startOnboarding: Date.now() });
                return;
              }
              navigation.navigate(item.route);
            }}
          />
        ))}
      </MenuGroup>
    </ScrollView>
  );
}
