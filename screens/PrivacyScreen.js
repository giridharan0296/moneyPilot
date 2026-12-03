// ----------------------------------------------------------------------------
// PrivacyScreen — "Privacy and your data". The in-app privacy policy Google
// Play asks for: what stays on the phone, what leaves it (only when the user
// turns a feature on), and how to delete it. Keep it in step with the Data
// safety answers in the Play Console whenever a feature that sends data
// changes. When PRIVACY_POLICY_URL / SUPPORT_EMAIL are set in constants.js,
// a link to the web copy and a contact line appear.
// ----------------------------------------------------------------------------

import { Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { APP_DISPLAY_NAME, PRIVACY_POLICY_URL, SUPPORT_EMAIL } from '../constants';

const SECTIONS = [
  {
    icon: 'smartphone',
    title: 'Your data stays on your phone',
    body: [
      `${APP_DISPLAY_NAME} has no account and no server. Everything you enter (transactions, accounts, budgets, goals, loans, investments, photos and voice notes) is stored only on this phone.`,
      'There are no ads, no analytics and no tracking. The app does not sell or share your data.',
    ],
  },
  {
    icon: 'cloud',
    title: 'What leaves your phone, and only when you turn it on',
    body: [
      'Google Drive backup: when you connect Drive, backups are saved in a private app folder of your own Drive that only this app can see. You can protect them with a passphrase. The app sees your Google email address only to show which account is connected.',
      'AI Insights and AI bill scanning: with your own API key, a summary of your finances (totals, budgets, goals, loan balances, including the names you gave them) and any bill photo you choose to scan are sent to the AI provider you pick. Their privacy policy covers what they do with it.',
      'Voice: Speak to fill uses your phone\'s speech service, which on Android may send audio to Google. If you save an OpenAI key for voice, recordings you ask to turn into text are sent to OpenAI.',
      'Market data: stock symbols you look up or hold are sent to Yahoo Finance to fetch prices, and mutual fund prices are downloaded from AMFI. No personal details are sent with them.',
    ],
  },
  {
    icon: 'lock',
    title: 'How it is protected',
    body: [
      'API keys are kept in the phone\'s secure storage. Everything sent over the internet uses an encrypted (HTTPS) connection. App lock with fingerprint or face is available in Appearance settings.',
    ],
  },
  {
    icon: 'rotate-ccw',
    title: 'Deleting your data',
    body: [
      'Settings → Advanced → Delete all data → Delete everything removes all data from this phone. Uninstalling the app does the same.',
      'Settings → Advanced → Google Drive backup → Delete Drive backups removes backups from your Drive. Disconnect removes the app\'s access to your Google account.',
      'To remove your AI or voice key, open Settings → AI and tap Remove.',
    ],
  },
  {
    icon: 'user',
    title: 'Who it is for',
    body: [
      'This app is meant for adults managing their own money. It tracks loans you already have; it does not offer, arrange or recommend loans. Market and valuation figures are for information only and are not investment advice.',
    ],
  },
];

export default function PrivacyScreen() {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      {SECTIONS.map((section) => (
        <View key={section.title} style={styles.card}>
          <View style={styles.cardHead}>
            <View style={styles.iconWrap}>
              <AppIcon name={section.icon} size={18} color={colors.accent.primary} strokeWidth={2} />
            </View>
            <Text style={styles.title} accessibilityRole="header">{section.title}</Text>
          </View>
          {section.body.map((para) => (
            <Text key={para.slice(0, 32)} style={styles.body}>{para}</Text>
          ))}
        </View>
      ))}

      {PRIVACY_POLICY_URL ? (
        <TouchableOpacity
          style={styles.link}
          onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})}
          accessibilityRole="link"
        >
          <Text style={styles.linkText}>Read the full privacy policy online</Text>
          <AppIcon name="arrow-up-right" size={16} color={colors.accent.primary} strokeWidth={2.2} />
        </TouchableOpacity>
      ) : null}
      {SUPPORT_EMAIL ? (
        <TouchableOpacity
          onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() => {})}
          accessibilityRole="link"
        >
          <Text style={styles.contact}>Questions? Write to <Text style={styles.linkText}>{SUPPORT_EMAIL}</Text></Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 12, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: { padding: 16, gap: 8, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  iconWrap: { width: 32, height: 32, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg.surfaceAlt },
  title: { flex: 1, fontSize: 15, fontWeight: '700', color: c.text.primary },
  body: { fontSize: 13.5, lineHeight: 20, color: c.text.secondary },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12 },
  linkText: { fontSize: 14, fontWeight: '700', color: c.accent.primary },
  contact: { textAlign: 'center', fontSize: 13, color: c.text.secondary },
});
