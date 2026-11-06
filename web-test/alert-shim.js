// Web test harness only: react-native-web's Alert.alert is a no-op, so confirm
// dialogs would never show. Route it through window.confirm and run the
// matching button's onPress.
export default class Alert {
  static alert(title, message, buttons = []) {
    const text = [title, message].filter(Boolean).join('\n');
    if (!buttons.length) { window.alert(text); return; }
    const ok = window.confirm(text);
    const pick = ok
      ? buttons.find((b) => b.style !== 'cancel')
      : buttons.find((b) => b.style === 'cancel');
    pick?.onPress?.();
  }
}
