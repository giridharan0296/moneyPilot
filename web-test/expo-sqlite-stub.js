// Web test harness only: expo-sqlite's browser worker needs a .wasm file that
// isn't in this install. lib/db.js catches this and falls back to JSON storage.
export function openDatabaseAsync() {
  return Promise.reject(new Error('expo-sqlite is not available on web'));
}
