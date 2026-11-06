import Constants, { ExecutionEnvironment } from 'expo-constants';

/**
 * True inside the Expo Go app. Expo Go only contains a fixed set of native
 * modules, so features that need others (Google sign-in, notifications) must
 * not even try to load them there: the import itself throws.
 */
export function isExpoGo() {
  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
}
