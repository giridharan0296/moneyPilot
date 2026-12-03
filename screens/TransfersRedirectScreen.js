import { useEffect } from 'react';
import { View } from 'react-native';

import { openTransactionsTab } from '../lib/navigationTabReset';

// Legacy route in the More stack — forwards to Transactions → Move tab.
export default function TransfersRedirectScreen({ navigation }) {
  useEffect(() => {
    // Opening the Money tab closes this page.
    openTransactionsTab(navigation, { initialTab: 'transfer' });
  }, [navigation]);

  return <View />;
}
