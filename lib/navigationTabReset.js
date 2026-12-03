import { LOANS_IN_MORE_ENABLED } from '../constants';
import { CommonActions, StackActions } from '@react-navigation/native';

function nestedStackState(route, navigation) {
  const live = navigation.getState()?.routes?.find((r) => r.key === route.key);
  return live?.state ?? route.state;
}

const TAB_HOME = {
  Dashboard: 'DashboardHome',
  Transactions: 'TransactionsHome',
  Invest: 'NetWorth',
  Insights: 'PlanHome',
  More: 'MoreMenu',
};

/** Switches to a tab's home screen from anywhere, closing pages above the tabs. */
export function goToTab(navigation, tab, params) {
  navigation.navigate('Tabs', { screen: tab, params: { screen: TAB_HOME[tab], params } });
}

// Loans is in the root stack, so it opens on top of the current screen.
function openLoans(navigation) {
  navigation.navigate('Loans');
}

export function openTransactionsTab(navigation, params = {}) {
  // Loans are no longer a tab of Transactions; every old link to that tab
  // (Home, Plan, Insights, Transfers ...) opens the Loans screen instead.
  if (LOANS_IN_MORE_ENABLED && params.initialTab === 'loan') {
    openLoans(navigation);
    return;
  }
  goToTab(navigation, 'Transactions', params);
}

/**
 * Reset a nested stack when its tab loses focus, and pop to root when the
 * same tab is tapped again — avoids returning to a deep screen (e.g. Settings
 * → Categories) after visiting Home and opening the tab again.
 */
export function stackTabListeners(rootRouteName) {
  return ({ navigation, route }) => ({
    blur: () => {
      const nested = nestedStackState(route, navigation);
      if (!nested?.key || nested.index <= 0) return;
      navigation.dispatch({
        ...CommonActions.reset({
          index: 0,
          routes: [{ name: rootRouteName }],
        }),
        target: nested.key,
      });
    },
    tabPress: (event) => {
      const nested = nestedStackState(route, navigation);
      if (!nested?.key || nested.index <= 0) return;
      event.preventDefault();
      navigation.dispatch({
        ...StackActions.popToTop(),
        target: nested.key,
      });
    },
  });
}
