import { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppButton from './AppButton';
import { useThemedStyles } from '../contexts/ThemeContext';
import { buttonLayout } from '../lib/dialog';
import { motion } from '../lib/motion';

// The app's one popup. Drawn by ConfirmSheetProvider for a dialog from lib/dialog.
export default function ConfirmSheet({ visible, dialog, onPress, onDismiss, onClosed }) {
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(false);
  const mountedRef = useRef(false);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;
  const backdrop = useRef(new Animated.Value(0)).current;
  const sheetY = useRef(new Animated.Value(48)).current;

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      setMounted(true);
      backdrop.setValue(0);
      sheetY.setValue(48);
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: motion.duration.normal,
          easing: motion.easing.out,
          useNativeDriver: true,
        }),
        Animated.spring(sheetY, {
          toValue: 0,
          useNativeDriver: true,
          ...motion.spring.sheet,
        }),
      ]).start();
      return;
    }

    if (!mountedRef.current) return;

    Animated.parallel([
      Animated.timing(backdrop, {
        toValue: 0,
        duration: motion.duration.fast,
        easing: motion.easing.in,
        useNativeDriver: true,
      }),
      Animated.timing(sheetY, {
        toValue: 48,
        duration: motion.duration.fast,
        easing: motion.easing.in,
        useNativeDriver: true,
      }),
    ]).start(() => {
      mountedRef.current = false;
      setMounted(false);
      onClosedRef.current?.();
    });
  }, [visible, backdrop, sheetY]);

  if (!mounted || !dialog) return null;

  const { stacked, actions } = buttonLayout(dialog.buttons);

  return (
    <Modal
      visible
      transparent
      animationType="none"
      onRequestClose={onDismiss}
      statusBarTranslucent
    >
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, { opacity: backdrop }]}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onDismiss}
            accessibilityRole="button"
            accessibilityLabel="Close"
          />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            { paddingBottom: Math.max(22, insets.bottom + 12), transform: [{ translateY: sheetY }] },
          ]}
        >
          <View style={styles.handle} />
          {dialog.title ? <Text style={styles.title} accessibilityRole="header">{dialog.title}</Text> : null}
          {dialog.message ? (
            <ScrollView style={[styles.messageScroll, { maxHeight: height * 0.5 }]} showsVerticalScrollIndicator={false}>
              <Text style={styles.message}>{dialog.message}</Text>
            </ScrollView>
          ) : null}
          <View style={[styles.actions, !stacked && styles.actionsRow]}>
            {actions.map(({ button, variant }, index) => (
              <View key={`${button.text}-${index}`} style={!stacked && styles.actionFlex}>
                <AppButton label={button.text} variant={variant} onPress={() => onPress(button)} />
              </View>
            ))}
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: c.bg.scrim },
  sheet: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    backgroundColor: c.bg.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 20,
    paddingTop: 10,
    gap: 12,
  },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border.subtle },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.4, color: c.text.primary },
  messageScroll: { flexGrow: 0 },
  message: { fontSize: 14.5, lineHeight: 21, color: c.text.secondary },
  actions: { gap: 10, marginTop: 8 },
  actionsRow: { flexDirection: 'row' },
  actionFlex: { flex: 1 },
});
