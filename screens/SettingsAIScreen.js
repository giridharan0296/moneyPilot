import FormScreen from '../components/FormScreen';
import { useSettings } from '../contexts/SettingsContext';
import { useThemedStyles } from '../contexts/ThemeContext';
import { AiConfirmSendRow, AiInsightsSection, WhisperKeySection } from './SettingsScreen';

export default function SettingsAIScreen() {
  const styles = useThemedStyles(makeStyles);
  const {
    aiConfig,
    setAiConfig,
    aiApiKey,
    aiKeyBackingEncrypted,
    whisperApiKey,
    setWhisperApiKey,
  } = useSettings();

  return (
    <FormScreen
      style={styles.screen}
      contentContainerStyle={styles.container}
    >
      <AiInsightsSection
        config={aiConfig}
        apiKey={aiApiKey}
        keyEncrypted={aiKeyBackingEncrypted}
        onChange={setAiConfig}
      />
      <WhisperKeySection apiKey={whisperApiKey} onSave={setWhisperApiKey} keyEncrypted={aiKeyBackingEncrypted} />
      <AiConfirmSendRow config={aiConfig} onChange={setAiConfig} />
    </FormScreen>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 16, maxWidth: 760, width: '100%', alignSelf: 'center' },
});
