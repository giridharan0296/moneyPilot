import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import ConfirmSheet from '../components/ConfirmSheet';
import {
  currentDialog,
  dismissButton,
  finishDialog,
  showDialog,
  subscribeDialogs,
} from '../lib/dialog';

const ConfirmSheetContext = createContext(null);

export function ConfirmSheetProvider({ children }) {
  const [active, setActive] = useState(null);
  const [visible, setVisible] = useState(false);
  const activeRef = useRef(null);
  const pressedRef = useRef(null);
  const closingRef = useRef(false);

  const showNext = useCallback(() => {
    if (activeRef.current) return;
    const next = currentDialog();
    if (!next) return;
    activeRef.current = next;
    setActive(next);
    setVisible(true);
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeDialogs(showNext);
    showNext();
    return unsubscribe;
  }, [showNext]);

  const close = useCallback((button) => {
    if (closingRef.current) return;
    closingRef.current = true;
    pressedRef.current = button;
    setVisible(false);
  }, []);

  // A button's action runs once the sheet is gone, as it does with a system alert.
  const handleClosed = useCallback(() => {
    const button = pressedRef.current;
    pressedRef.current = null;
    closingRef.current = false;
    activeRef.current = null;
    setActive(null);
    finishDialog();
    try {
      button?.onPress?.();
    } finally {
      showNext();
    }
  }, [showNext]);

  const confirm = useCallback(({
    title,
    message,
    confirmLabel = 'Confirm',
    cancelLabel = 'Cancel',
    destructive = false,
  }) => new Promise((resolve) => {
    showDialog(title, message, [
      { text: cancelLabel, style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : undefined, onPress: () => resolve(true) },
    ]);
  }), []);

  const value = useMemo(() => ({ confirm }), [confirm]);

  return (
    <ConfirmSheetContext.Provider value={value}>
      {children}
      <ConfirmSheet
        visible={visible}
        dialog={active}
        onPress={close}
        onDismiss={() => {
          const button = dismissButton(active);
          if (button) close(button);
        }}
        onClosed={handleClosed}
      />
    </ConfirmSheetContext.Provider>
  );
}

export function useConfirmSheet() {
  const ctx = useContext(ConfirmSheetContext);
  if (!ctx) {
    throw new Error('useConfirmSheet must be used within ConfirmSheetProvider');
  }
  return ctx;
}
