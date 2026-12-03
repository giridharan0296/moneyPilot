// Queue behind every popup in the app. showDialog takes the same arguments as
// React Native's Alert.alert; ConfirmSheetProvider draws one dialog at a time.

const queue = [];
let listener = null;

const ROW_LABEL_LIMIT = 14;

export function showDialog(title, message, buttons, options) {
  queue.push({
    title,
    message,
    buttons: Array.isArray(buttons) && buttons.length > 0 ? buttons : [{ text: 'OK' }],
    cancelable: options?.cancelable !== false,
  });
  listener?.();
}

export function currentDialog() {
  return queue[0] ?? null;
}

export function finishDialog() {
  queue.shift();
}

export function subscribeDialogs(fn) {
  listener = fn;
  return () => {
    if (listener === fn) listener = null;
  };
}

export function resetDialogsForTest() {
  queue.length = 0;
  listener = null;
}

// The button that Back or a tap outside stands in for. Null keeps it open,
// so a choice with no cancel option still has to be made.
export function dismissButton(dialog) {
  if (!dialog?.cancelable) return null;
  const cancel = dialog.buttons.find((button) => button.style === 'cancel');
  if (cancel) return cancel;
  return dialog.buttons.length === 1 ? dialog.buttons[0] : null;
}

// Two short choices sit side by side, cancel on the left. Anything longer
// stacks, main action first and cancel last.
export function buttonLayout(buttons) {
  const cancel = buttons.filter((button) => button.style === 'cancel');
  const others = buttons.filter((button) => button.style !== 'cancel');
  const stacked = buttons.length > 2 || buttons.some((button) => button.text.length > ROW_LABEL_LIMIT);

  // Without a cancel button the last of a pair is the main action.
  const mainIndex = !stacked && cancel.length === 0 ? others.length - 1 : 0;
  // Only the last red option, the most severe, is solid.
  const lastDestructive = others.map((button) => button.style).lastIndexOf('destructive');
  const main = others.map((button, index) => {
    if (button.style === 'destructive') {
      return { button, variant: index === lastDestructive ? 'destructive' : 'destructiveSoft' };
    }
    return { button, variant: index === mainIndex ? 'primary' : 'secondary' };
  });
  const dismiss = cancel.map((button) => ({ button, variant: 'secondary' }));

  return { stacked, actions: stacked ? [...main, ...dismiss] : [...dismiss, ...main] };
}
