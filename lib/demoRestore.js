
import { buildDemoData } from './demoData';
import { showDialog } from './dialog';

const BACKUP_APP_ID = 'expense-tracker';
const BACKUP_SCHEMA_VERSION = 7;

export const DEMO_RESTORE_MESSAGE =
  'This replaces everything in the app with sample data: two financial years of '
  + 'transactions, plus accounts, budgets, goals, loans, insurance, holdings and net worth.\n\n'
  + 'Save a backup first if you might want your real data back. This cannot be undone.';

export const DEMO_RESTORE_MESSAGE_SHORT =
  'This replaces your current data with sample data: two financial years of transactions, '
  + 'plus accounts, budgets, goals, holdings and net worth. You can delete it later in Settings.';

export const DEMO_LOADED_TITLE = 'Demo data loaded';
export const DEMO_LOADED_MESSAGE = 'Explore the app with sample entries. You can delete them any time in Settings.';

export function buildDemoPayload() {
  return {
    app: BACKUP_APP_ID,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    data: buildDemoData(),
  };
}

export function confirmLoadDemo({ message, onConfirm }) {
  const title = 'Load demo data?';
  showDialog(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Load demo data', style: 'destructive', onPress: onConfirm },
  ]);
}

export function alertDemoLoadFailed(error) {
  showDialog('Could not load demo data', error?.message ?? String(error));
}
