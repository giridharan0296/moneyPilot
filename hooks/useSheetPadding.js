import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Bottom padding for a bottom sheet. Android draws edge to edge, so on a
// phone with gesture navigation a fixed padding can leave the sheet's last
// button under the gesture bar. This keeps the sheet's own padding as the
// minimum and grows it to clear the system inset.
export function useSheetPadding(min = 18) {
  const insets = useSafeAreaInsets();
  return { paddingBottom: Math.max(min, insets.bottom + 10) };
}
