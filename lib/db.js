// ----------------------------------------------------------------------------
// db — opens the app's SQLite database once and hands back the transaction
// store. Returns null when SQLite is switched off (SQLITE_ENABLED) or cannot
// be opened, so callers can fall back to the old JSON storage instead of
// leaving the app without data.
// ----------------------------------------------------------------------------

import { SQLITE_ENABLED } from '../constants';
import { createTxStore } from './txStore';

const DB_NAME = 'worth.db';

let storePromise = null;

export function getTxStore() {
  if (!SQLITE_ENABLED) return Promise.resolve(null);
  if (!storePromise) {
    storePromise = (async () => {
      try {
        // Loaded here, not at the top, so tests and the JSON fallback never
        // touch the native module.
        const SQLite = require('expo-sqlite');
        const db = await SQLite.openDatabaseAsync(DB_NAME);
        return await createTxStore(db);
      } catch (e) {
        console.warn('SQLite unavailable, using JSON storage:', e);
        return null;
      }
    })();
  }
  return storePromise;
}
