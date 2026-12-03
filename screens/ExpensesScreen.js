import TransactionsList from '../components/TransactionsList';

export default function ExpensesScreen({ route }) {
  const focusId = route?.params?.focusId ?? null;
  return (
    <TransactionsList
      type="expense"
      amountPrefix="-"
      focusId={focusId}
      accountFilterId={route?.params?.accountFilterId ?? null}
      copy={{
        totalLabel: 'TOTAL SPENT',
        chartTitle: 'Spend by Category',
        addFormTitle: 'Add expense',
        submitLabel: 'Save expense',
        notePlaceholder: 'e.g. lunch with team',
        emptyIcon: 'credit-card',
        emptyTitle: 'No expenses yet',
        emptySub: 'Log what you spend and see where your money goes. Start with (+) to add your first expense.',
      }}
    />
  );
}
