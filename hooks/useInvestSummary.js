// Portfolio summary shared by Wealth › Investments and Wealth › Health:
// the hero, allocation and holdings list all read from it.
import { useMemo } from 'react';

import { useNetWorth } from '../contexts/NetWorthContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { computePortfolioSummary } from '../lib/portfolioHoldings';
import useCachedQuotes from './useCachedQuotes';

export default function useInvestSummary() {
  const { holdings, instrumentPrefs } = usePortfolio();
  const { investments } = useTransactions();
  const { isPortfolioSymbolHidden } = useNetWorth();
  const quotes = useCachedQuotes();
  return useMemo(
    () => computePortfolioSummary(holdings, investments, quotes, { isSymbolHidden: isPortfolioSymbolHidden, instrumentPrefs }),
    [holdings, investments, quotes, isPortfolioSymbolHidden, instrumentPrefs],
  );
}
