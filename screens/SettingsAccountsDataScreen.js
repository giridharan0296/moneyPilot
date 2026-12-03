import FormScreen from '../components/FormScreen';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

export default function SettingsAccountsDataScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const {
    accounts,
    accountGroups,
    categories,
    brokers,
    baseCurrency,
    fxRates,
  } = useSettings();

  // Tints match each destination screen's own native header color (see
  // their Stack.Screen registration in App.js) so a card visually promises
  // exactly the screen it opens. Accounts and Brokers use the shared
  // semantic accent tokens (lib/theme.js) their headers already use — that
  // also makes them correctly adapt in dark mode, which the old hardcoded
  // hex never did. Categories has no dedicated token (its own header is
  // hardcoded too), so it stays a literal hex to match.
  const cards = [
    {
      route: 'Categories',
      icon: 'tag',
      title: 'Categories',
      detail: `${categories.income?.length ?? 0} income · ${categories.expense?.length ?? 0} expense · ${categories.investment?.length ?? 0} investment`,
      tint: colors.accent.cyan,
    },
    {
      route: 'Accounts',
      icon: 'wallet',
      title: 'Accounts',
      detail: `${accounts.length} account${accounts.length === 1 ? '' : 's'} in ${accountGroups.length} group${accountGroups.length === 1 ? '' : 's'}`,
      tint: colors.accent.sky,
    },
    {
      route: 'Brokers',
      icon: 'briefcase',
      title: 'Brokers',
      detail: `${brokers?.length ?? 0} investment platform${(brokers?.length ?? 0) === 1 ? '' : 's'}`,
      tint: colors.accent.orange,
    },
    {
      route: 'Currency',
      icon: 'repeat',
      title: 'Currency',
      detail: `${baseCurrency} base · ${Object.keys(fxRates ?? {}).length} FX rate${Object.keys(fxRates ?? {}).length === 1 ? '' : 's'}`,
      tint: colors.accent.income,
    },
  ];

  return (
    <FormScreen style={styles.screen} contentContainerStyle={styles.container}>
      <MenuGroup>
        {cards.map((item, i) => (
          <MenuRow
            key={item.route}
            grouped
            first={i === 0}
            icon={item.icon}
            title={item.title}
            description={item.detail}
            tint={item.tint}
            onPress={() => navigation.navigate(item.route)}
          />
        ))}
      </MenuGroup>
    </FormScreen>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' },
});
