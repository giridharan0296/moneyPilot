import { KeyboardAvoidingView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * Wrap a screen's scrolling root so the keyboard never covers its inputs.
 *
 * Android apps are edge to edge, so the window no longer resizes for the
 * keyboard; a KeyboardAvoidingView needs a `behavior` on both platforms.
 * The default offset matches FormScreen: the stack header sits above.
 * Pass `withHeader={false}` inside a full-screen Modal or a header-less screen.
 */
export default function KeyboardSafeView({ children, style, withHeader = true, offset }) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={[{ flex: 1 }, style]}
      behavior="padding"
      keyboardVerticalOffset={offset ?? (withHeader ? insets.top + 56 : 0)}
    >
      {children}
    </KeyboardAvoidingView>
  );
}
