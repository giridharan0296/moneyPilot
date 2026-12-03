// ----------------------------------------------------------------------------
// AddTransactionModal — modal for creating a new transaction.
//
// Mirrors EditTransactionModal's shell (same header layout, same slide-up
// pageSheet, same KeyboardAvoidingView wrapper) so users see one coherent
// "transaction form modal" pattern for both add and edit. The only real
// differences vs EditTransactionModal are:
//
//   1. No `item` prop — always starts with a blank form.
//   2. No Delete button (nothing to delete on a not-yet-created row).
//   3. Title reflects the type ("Add income" / "Add expense" / …)
//      passed via the `title` prop.
//
// Why a new component instead of overloading EditTransactionModal?
//   Keeping "add" and "edit" as two components makes each intent obvious
//   at the call site (`<AddTransactionModal>` vs `<EditTransactionModal>`),
//   avoids branching on "if item is null then this is add mode" logic, and
//   keeps the future divergence tractable (e.g. an add flow might want
//   Quick-Save / "add another", which edit never needs).
// ----------------------------------------------------------------------------

import {
  Modal,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import TransactionForm from './TransactionForm';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';

export default function AddTransactionModal({
  visible,
  onClose,
  categories,
  accounts,
  accountGroups = [],
  accentColor: accentColorProp,
  type = null,
  title = 'Add transaction',
  submitLabel = 'Add',
  notePlaceholder = 'e.g. lunch with team',
  initialValues = null,
  onAdd,
}) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const accentColor = accentColorProp ?? themeColors.accent.primary;
  const insets = useSafeAreaInsets();
  const headerOffset = insets.top + 56;

  const handleSubmit = (values, { keepOpen = false } = {}) => {
    // Parent (TransactionsList) does the actual insert into the
    // TransactionsContext, including the "outside current filter"
    // snackbar and broker-default persistence. We just forward the
    // form values and close the modal.
    onAdd(values);
    if (!keepOpen) onClose();
  };

  return (
    <Modal
      visible={visible}
      onRequestClose={onClose}
      animationType="slide"
      presentationStyle="pageSheet"
      transparent={false}
    >
      <KeyboardAvoidingView
        style={styles.root}
        behavior="padding"
        keyboardVerticalOffset={headerOffset}
      >
        <TransactionForm
            key={
              initialValues
                ? `prefill-${initialValues.amount}-${initialValues.note || ''}`
                : 'blank'
            }
            categories={categories}
            accounts={accounts}
            accountGroups={accountGroups}
            accentColor={accentColor}
            submitLabel={submitLabel}
            notePlaceholder={notePlaceholder}
            type={type}
            initialValues={initialValues || undefined}
            onSubmit={handleSubmit}
            allowSaveAndAddAnother={!initialValues}
            onCancel={onClose}
            formTitle={title}
          />
      </KeyboardAvoidingView>
    </Modal>
  );
}

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
});
