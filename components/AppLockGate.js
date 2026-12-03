import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Modal, Text, TouchableOpacity, View } from 'react-native';

import AppIcon from './AppIcon';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import { authenticate, useAppLock } from '../lib/appLock';
import { radii } from '../lib/theme';

// Coming back sooner than this does not ask again (a quick look at a message).
const GRACE_MS = 30 * 1000;

// Covers the app until the user is confirmed, when "App lock" is on.
// The app underneath stays mounted, so the screen you were on is still there
// after unlocking.
export default function AppLockGate({ children }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const { enabled, loaded } = useAppLock();
  const [locked, setLocked] = useState(true);
  const [message, setMessage] = useState(null);
  const asking = useRef(false);
  const leftAt = useRef(null);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    setMessage(null);
    try {
      const res = await authenticate();
      if (res.success) setLocked(false);
      else if (res.message) setMessage(res.message);
    } finally {
      asking.current = false;
    }
  }, []);

  // Ask once the saved setting is known.
  useEffect(() => {
    if (!loaded) return;
    if (!enabled) { setLocked(false); return; }
    setLocked(true);
    unlock();
  }, [loaded, enabled, unlock]);

  // Lock again after being away for a while. The phone's own prompt makes the
  // app inactive, so only a real trip to the background counts.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (!enabled || asking.current) return;
      if (state === 'background') {
        leftAt.current = Date.now();
      } else if (state === 'active' && leftAt.current != null) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        if (away >= GRACE_MS) { setLocked(true); unlock(); }
      }
    });
    return () => sub.remove();
  }, [enabled, unlock]);

  const covered = !loaded || (enabled && locked);

  // The cover is a full-screen Modal, not an overlay View: an overlay sits in
  // the same window as the navigator, whose native screens can draw above it,
  // which left the app showing with "App locked" at the bottom. A Modal is its
  // own window on top of everything. Back leaves the app instead of revealing
  // it, and the app underneath is hidden from screen readers while locked.
  return (
    <View style={styles.fill}>
      <View
        style={styles.fill}
        importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}
        accessibilityElementsHidden={covered}
      >
        {children}
      </View>
      <Modal
        visible={covered}
        animationType="none"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => BackHandler.exitApp()}
      >
        <View style={styles.cover} accessibilityViewIsModal>
          {loaded ? (
            <>
              <AppIcon name="lock" size={40} color={colors.accent.primary} strokeWidth={2} />
              <Text style={styles.title}>App locked</Text>
              {message ? <Text style={styles.message}>{message}</Text> : null}
              <TouchableOpacity
                style={styles.button}
                onPress={unlock}
                accessibilityRole="button"
                accessibilityLabel="Unlock the app"
              >
                <Text style={styles.buttonText}>Unlock</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const makeStyles = (c) => ({
  fill: { flex: 1 },
  cover: {
    flex: 1,
    backgroundColor: c.bg.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 24,
  },
  title: { fontSize: 20, fontWeight: '800', color: c.text.primary },
  message: { fontSize: 13, color: c.text.secondary, textAlign: 'center' },
  button: { marginTop: 8, paddingHorizontal: 28, paddingVertical: 12, borderRadius: radii.lg, backgroundColor: c.accent.primary },
  buttonText: { fontSize: 15, fontWeight: '800', color: c.text.inverse },
});
