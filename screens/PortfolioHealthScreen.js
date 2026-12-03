// ----------------------------------------------------------------------------
// PortfolioHealthScreen — Wealth › Health: is the money in good shape?
//
//   summary            one line per check, with a status; tap to jump
//   Where it's invested  by asset against targets, or by market
//   Emergency cover    months of spending you could reach in days
//   Loans and cards    EMI load and card use
//   Insurance / values to update
//
// Every check uses a rule the app already has (lib/portfolioHealth.js).
// Shown as a pane of WealthScreen.
// ----------------------------------------------------------------------------

import { useCallback, useRef } from 'react';
import { ScrollView, Text, View } from 'react-native';

import AppIcon from '../components/AppIcon';
import { LoadCards } from '../components/InvestOverview';
import {
  AllocationCard, CoverCard, HealthSummary, UpkeepCard, usePortfolioHealth,
} from '../components/PortfolioHealth';
import { useThemedStyles, useThemeColors } from '../contexts/ThemeContext';
import useInvestSummary from '../hooks/useInvestSummary';
import { spacing } from '../lib/theme';

// Which section each summary line jumps to.
const SECTION_OF = { allocation: 'allocation', cover: 'cover', debt: 'loans', cards: 'loans', insurance: 'upkeep', stale: 'upkeep' };

export default function PortfolioHealthScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const colors = useThemeColors();
  const summary = useInvestSummary();
  const health = usePortfolioHealth(summary);
  const scrollRef = useRef(null);
  const offsets = useRef({});

  const mark = (key) => (e) => { offsets.current[key] = e.nativeEvent.layout.y; };
  const jump = useCallback((checkKey) => {
    // The costly-loan and gold-loan lines open that loan.
    if (checkKey === 'costly_loan' || checkKey === 'gold_loan') {
      const id = health.checks.find((c) => c.key === checkKey)?.loanId;
      if (id) navigation.navigate('LoanDetail', { loanId: id });
      return;
    }
    const y = offsets.current[SECTION_OF[checkKey]];
    if (y != null) scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.md), animated: true });
  }, [health.checks, navigation]);

  return (
    <ScrollView ref={scrollRef} style={styles.screen} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
      <HealthSummary health={health} onPick={jump} />

      <View onLayout={mark('allocation')}>
        <AllocationCard navigation={navigation} summary={summary} />
      </View>

      <View onLayout={mark('cover')}>
        <CoverCard navigation={navigation} cover={health.cover} />
      </View>

      <View onLayout={mark('loans')}>
        <LoadCards
          navigation={navigation}
          header={(
            <View style={styles.sectionHead}>
              <AppIcon name="shield" size={14} color={colors.text.muted} strokeWidth={2.2} />
              <Text style={styles.sectionLabel} accessibilityRole="header">Loans and cards</Text>
            </View>
          )}
        />
      </View>

      <View onLayout={mark('upkeep')}>
        <UpkeepCard navigation={navigation} policies={health.policies} staleCount={health.staleCount} />
      </View>

      <Text style={styles.foot}>Everything here comes from what you've logged. It isn't financial advice.</Text>
    </ScrollView>
  );
}

const makeStyles = (c) => ({
  screen: { flex: 1, backgroundColor: c.bg.canvas },
  scroll: { padding: spacing.xl, paddingTop: spacing.sm, paddingBottom: 60, gap: spacing.lg },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', color: c.text.muted },
  foot: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, textAlign: 'center', paddingHorizontal: 12 },
});
