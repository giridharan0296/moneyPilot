import TransactionsList from '../components/TransactionsList';

export default function IncomeScreen({ route }) {
  const focusId = route?.params?.focusId ?? null;
  return (
    <TransactionsList
      type="income"
      amountPrefix="+"
      focusId={focusId}
      copy={{
        totalLabel: 'TOTAL EARNED',
        chartTitle: 'Income by Source',
        addFormTitle: 'Add income',
        submitLabel: 'Add income',
        notePlaceholder: 'e.g. October paycheck',
        emptyIcon: 'wallet',
        emptyTitle: 'No income yet',
        emptySub: 'Record salary, interest and other money coming in. Start with (+) to add your first income.',
      }}
    />
  );
}
