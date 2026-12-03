import { useEffect, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { persistRecording } from '../lib/voiceNotes';
import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { withAlpha } from '../lib/colorAlpha';
import { showDialog } from '../lib/dialog';

// ----------------------------------------------------------------------------
// VoiceRecorder — tap to start, tap to stop.
//
// Two-state UI (idle / recording). On stop, the raw recording (living in a
// temp folder) is copied to a permanent location and its relative path
// bubbled up via onRecorded({ file, duration }).
//
// The elapsed-time counter is driven off a local setInterval instead of
// polling recorder state, because polling recorder.currentTime would
// re-render the whole component every 100ms.
// ----------------------------------------------------------------------------

const WAVE_HEIGHTS = [10, 22, 14, 26, 12, 18];

export default function VoiceRecorder({ onRecorded, accentColor: accentColorProp }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const accentColor = accentColorProp ?? themeColors.accent.expense;
  const recorder      = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  const [elapsed,   setElapsed]   = useState(0);
  const [preparing, setPreparing] = useState(false);
  const startedAt = useRef(null);

  const isRecording = recorderState.isRecording;

  useEffect(() => {
    if (!isRecording) {
      setElapsed(0);
      return;
    }
    startedAt.current = Date.now();
    const id = setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt.current) / 1000));
    }, 250);
    return () => clearInterval(id);
  }, [isRecording]);

  const start = async () => {
    try {
      setPreparing(true);
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        showDialog(
          'Microphone needed',
          'Please allow microphone access to record voice notes.',
        );
        return;
      }
      // Route audio through the "recording" mode so the mic is actually
      // opened (default mode on iOS is playback-only).
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      showDialog('Recording failed', String(e?.message ?? e));
    } finally {
      setPreparing(false);
    }
  };

  const stop = async () => {
    try {
      const finalDuration = elapsed;
      await recorder.stop();
      const tempUri = recorder.uri;
      if (!tempUri) return;
      const relPath = await persistRecording(tempUri);
      onRecorded?.({ file: relPath, duration: Math.max(1, finalDuration) });
    } catch (e) {
      showDialog('Stop failed', String(e?.message ?? e));
    }
  };

  let title = 'Record a voice note';
  let hint = 'Tap to start';
  if (isRecording) {
    title = 'Recording';
    hint = 'Tap to stop';
  } else if (preparing) {
    title = 'Preparing';
    hint = 'One moment';
  }

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={isRecording ? stop : start}
      disabled={preparing}
      style={[styles.row, preparing && styles.rowDisabled]}
      accessibilityRole="button"
      accessibilityLabel={isRecording ? 'Stop recording' : 'Record a voice note'}
    >
      <View
        style={[
          styles.tile,
          { backgroundColor: isRecording ? accentColor : withAlpha(accentColor, 0.12) },
        ]}
      >
        <AppIcon
          name={isRecording ? 'square' : 'mic'}
          size={isRecording ? 16 : 20}
          color={isRecording ? themeColors.text.onHero : accentColor}
          strokeWidth={2}
          filled={isRecording}
        />
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      {isRecording && (
        <>
          <View style={styles.wave} importantForAccessibility="no-hide-descendants">
            {WAVE_HEIGHTS.map((height, i) => (
              <View key={i} style={[styles.waveBar, { height, backgroundColor: accentColor }]} />
            ))}
          </View>
          <Text style={styles.timerText}>{formatDuration(elapsed)}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

function formatDuration(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const makeStyles = (c) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: c.bg.surface,
    borderWidth: 1,
    borderColor: c.border.subtle,
  },
  rowDisabled: { opacity: 0.6 },
  tile: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  hint: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 28 },
  waveBar: { width: 3, borderRadius: 2 },
  timerText: {
    fontSize: 15,
    color: c.text.primary,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
});
