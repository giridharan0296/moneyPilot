import { useState, useEffect, useCallback } from 'react';
import {
  Platform,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveTextFile } from '../lib/saveFile';
import { BACKUP_APP_ID, BACKUP_SCHEMA_VERSION } from '../lib/backupFormat';
import { pickTextFile } from '../lib/openFile';
import { STORAGE_KEYS, AI_PROVIDER_PRESETS, DEFAULT_AI_CONFIG } from '../constants';
import { useSettings } from '../contexts/SettingsContext';
import { useTransactions } from '../contexts/TransactionsContext';
import { usePortfolio } from '../contexts/PortfolioContext';
import { useNetWorth } from '../contexts/NetWorthContext';
import { useRecurring } from '../contexts/RecurringContext';
import { useBudgets } from '../contexts/BudgetContext';
import { useTransfers } from '../contexts/TransfersContext';
import { useGoals } from '../contexts/GoalsContext';
import { useInsurancePolicies } from '../contexts/InsurancePoliciesContext';
import { usePlannedPayments } from '../contexts/PlannedPaymentsContext';
import { useLoans } from '../contexts/LoansContext';
import { useAllocation } from '../contexts/AllocationContext';
import { useAiInsights } from '../contexts/AiInsightsContext';
import {
  useTheme,
  useThemedStyles,
  useThemeColors,
  FONT_OPTIONS,
  DEFAULT_FONT_ID,
} from '../contexts/ThemeContext';
import buildCsv from '../lib/exportCsv';
import { DEFAULT_BASE_CURRENCY } from '../lib/currency';
import {
  computeVoiceNotesUsage,
  deleteOldVoiceNotes,
  deleteOrphanVoiceNotes,
  formatBytes,
} from '../lib/voiceNotes';
import AppIcon from '../components/AppIcon';
import MenuRow, { MenuGroup } from '../components/MenuRow';
import { useDemoRestore } from '../hooks/useDemoRestore';
import { useBackupPayload } from '../hooks/useBackupPayload';
import DriveBackupSection from '../components/DriveBackupSection';
import BackupProtectionRow from '../components/BackupProtectionRow';
import PassphraseModal from '../components/PassphraseModal';
import KeyboardSafeView from '../components/KeyboardSafeView';
import { decryptBackupText, isEncryptedBackup } from '../lib/backupCrypto';
import { protectBackupText, useBackupProtection } from '../lib/backupProtection';
import { showDialog } from '../lib/dialog';

// Bump when the backup shape changes in an incompatible way. Older
// versions of the app will refuse to restore a file with a higher
// schemaVersion.
//
// v1: initial (transactions, categories, accounts, portfolio, netWorth, recurring)
// v2: adds `budgets` list. Older files (v1) restore fine — budgets default
//     to []. Newer files created against a v1-capable app would be refused
//     by that older app (as intended).
// v3: adds `transfers` list (balance-sheet movements). Same backward-compat
//     behavior — restoring an older backup just leaves transfers empty.
// v4: adds `goals` list (savings targets + spending caps). Same policy —
//     older backups restore fine with `goals = []`.
// v5: adds `loans` (first-class loans with an event ledger) AND
//     `netWorth.history` (daily NW snapshots powering NetWorthChart).
//     Older backups restore fine — loans and NW history default to [].
// v6: multi-currency (F9 Tier 2). Adds `currency: { baseCurrency, fxRates }`
//     to the payload. Accounts now carry a `currency` field; transactions,
//     assets, and liabilities all carry optional `currency` +
//     `*InBase` snapshots. Older backups restore fine — a missing
//     `currency` payload leaves the user's current base/rates alone and
//     legacy rows are treated as base currency at aggregation time.
// v7: adds `preferences: { theme, settingsMigrations }` to the payload
//     — theme is a user preference; settingsMigrations tracks which
//     one-shot category-merge migrations have already run. Older
//     backups restore fine — theme defaults to 'system' and
//     settingsMigrations is unioned with the current app's expected
//     keys on restore.
// v8: adds `insurancePolicies` list. Older backups restore fine with [].
// v9: adds `plannedPayments` list (one-off planned receivables / payments).
//     Older backups restore fine with [].

// YYYY-MM-DD-HHmm used as filename suffix — always sortable, avoids
// characters that some file systems / share-sheet targets reject.
function fileStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}`
  );
}

// BK-H2 pre-flight validation. Walks each expected backup section and
// confirms it's either absent (fine — restoreState handles the missing
// case per the B4.2 clear-on-missing policy) OR the right shape.
// Returns { ok: true } or { ok: false, reason: <human string> }.
//
// The check is intentionally SHAPE-only — we don't validate individual
// row semantics (each context's normalizer already handles those,
// gracefully falling back to defaults for garbage rows). What we're
// preventing here is the "d.transactions is a string" class of bugs
// where a malformed backup would slip past all the ?? {} defaults and
// then throw deep inside a downstream setter, leaving the restore
// half-applied.
function validateBackupSections(d) {
  const isArrayOrMissing = (v) => v == null || Array.isArray(v);
  const isObjOrMissing   = (v) => v == null || (typeof v === 'object' && !Array.isArray(v));

  const checks = [
    ['transactions',           isObjOrMissing(d.transactions)],
    ['transactions.expenses',  isArrayOrMissing(d.transactions?.expenses)],
    ['transactions.income',    isArrayOrMissing(d.transactions?.income)],
    ['transactions.investments', isArrayOrMissing(d.transactions?.investments)],
    ['categories',             isObjOrMissing(d.categories)],
    ['categories.expense',     isArrayOrMissing(d.categories?.expense)],
    ['categories.income',      isArrayOrMissing(d.categories?.income)],
    ['categories.investment',  isArrayOrMissing(d.categories?.investment)],
    ['accounts',               isArrayOrMissing(d.accounts)],
    ['accountGroups',          isArrayOrMissing(d.accountGroups)],
    ['portfolio',              isObjOrMissing(d.portfolio)],
    ['portfolio.holdings',     isArrayOrMissing(d.portfolio?.holdings)],
    ['netWorth',               isObjOrMissing(d.netWorth)],
    ['netWorth.assets',        isArrayOrMissing(d.netWorth?.assets)],
    ['netWorth.liabilities',   isArrayOrMissing(d.netWorth?.liabilities)],
    ['netWorth.history',       isArrayOrMissing(d.netWorth?.history)],
    ['recurring',              isObjOrMissing(d.recurring)],
    ['recurring.rules',        isArrayOrMissing(d.recurring?.rules)],
    ['budgets',                isArrayOrMissing(d.budgets)],
    ['transfers',              isArrayOrMissing(d.transfers)],
    ['goals',                  isArrayOrMissing(d.goals)],
    ['insurancePolicies',      isArrayOrMissing(d.insurancePolicies)],
    ['plannedPayments',        isArrayOrMissing(d.plannedPayments)],
    ['loans',                  isArrayOrMissing(d.loans)],
    ['customLoanKinds',        isArrayOrMissing(d.customLoanKinds)],
    ['currency',               isObjOrMissing(d.currency)],
    ['currency.fxRates',       isObjOrMissing(d.currency?.fxRates)],
    ['preferences',            isObjOrMissing(d.preferences)],
    ['preferences.settingsMigrations',
                               isArrayOrMissing(d.preferences?.settingsMigrations)],
    ['preferences.theme',
                               d.preferences?.theme == null
                                 || (typeof d.preferences.theme === 'string'
                                     && ['light', 'dark', 'system'].includes(d.preferences.theme))],
    ['preferences.font',
                               d.preferences?.font == null
                                 || (typeof d.preferences.font === 'string'
                                     && FONT_OPTIONS.some((f) => f.id === d.preferences.font))],
  ];

  for (const [path, ok] of checks) {
    if (!ok) {
      return {
        ok: false,
        reason: `Section \`${path}\` has an unexpected shape.`,
      };
    }
  }
  return { ok: true };
}

// ----------------------------------------------------------------------------
// SettingsScreen — manage user-editable master data:
//   - Accounts (grouped: e.g. "Bank Accounts" > HDFC, ICICI, ...)
//   - Category lists (one per transaction type)
//
// The Accounts section is a two-level hierarchy: each group is a card that
// lists the accounts inside it. Groups and accounts can both be added,
// renamed (via delete+re-add for now), or deleted.
// ----------------------------------------------------------------------------

export default function AdvancedSettingsScreen({ navigation }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const protectedOn = useBackupProtection();
  const {
    accounts,
    categories,
    // Account + Category CRUD, AI config, and theme/currency controls
    // used to live directly on this screen. In the v4 polish pass they
    // all moved into dedicated screens — see screens/AccountsScreen.js,
    // CategoriesScreen.js, SettingsAccountsDataScreen.js, SettingsAIScreen.js,
    // and SettingsAppearanceScreen.js. This screen (Advanced) only needs
    // export/backup/restore/reset, so most of `useSettings()` isn't
    // pulled in here anymore.
    setAiConfig,
    baseCurrency,
    restoreState: restoreSettings,
  } = useSettings();

  const {
    expenses,
    income,
    investments,
    restoreState: restoreTransactions,
  } = useTransactions();

  const { restoreState: restorePortfolio } = usePortfolio();

  const { restoreState: restoreNetWorth } = useNetWorth();

  const { restoreState: restoreLoans } = useLoans();
  const { restoreState: restoreAllocation } = useAllocation();

  const { restoreState: restoreRecurring } = useRecurring();

  const { restoreState: restoreBudgets } = useBudgets();

  const {
    transfers,
    restoreState: restoreTransfers,
  } = useTransfers();

  const { restoreState: restoreGoals } = useGoals();

  const { restoreState: restoreInsurancePolicies } = useInsurancePolicies();

  const { restoreState: restorePlannedPayments } = usePlannedPayments();

  const { clearCache: clearAiInsightsCache } = useAiInsights();

  const { applyRestore, loadDemoData } = useDemoRestore();
  const { buildPayload } = useBackupPayload();

  const { setThemeMode, setFontId } = useTheme();

  const [exporting, setExporting] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(STORAGE_KEYS.last_backup_at);
        if (!cancelled && raw) setLastBackupAt(raw);
      } catch {
        /* ignore */
      }
    })();
    return () => { cancelled = true; };
  }, []);
  const [restoring, setRestoring] = useState(false);

  // ---- Export all transactions to a CSV file and open native share sheet ----
  const handleExport = async () => {
    setExporting(true);
    try {
      const total = expenses.length + income.length + investments.length + transfers.length;
      if (total === 0) {
        showDialog('Nothing to export', 'Add some transactions first.');
        return;
      }
      const csv = buildCsv(
        { expenses, income, investments, transfers },
        { categories, accounts, baseCurrency },
      );
      const stamp = fileStamp();
      const result = await saveTextFile({
        filename: `finance-export-${stamp}.csv`,
        content: csv,
        mimeType: 'text/csv',
      });
      if (!result.ok) {
        showDialog('Export failed', result.reason ?? 'Unknown error');
      } else if (result.reason === 'no_share' && result.savedTo) {
        showDialog('File saved', `Saved to:\n${result.savedTo}`);
      }
    } catch (e) {
      console.warn('Export failed:', e);
      showDialog('Export failed', e.message ?? 'Unknown error');
    } finally {
      setExporting(false);
    }
  };

  // ---- Backup: write EVERYTHING to a single JSON file --------------------
  //
  // Includes transactions + master data (categories/accounts/groups) +
  // portfolio holdings + net worth (assets/liabilities). Voice-note audio
  // files are NOT bundled — the backup file would balloon and most sharing
  // targets (email, chat) reject large attachments. Voice-note filenames
  // are preserved so if the user restores on the same device the audio
  // still plays; restoring on a different device silently loses the audio
  // but keeps the transaction (this seemed like the least surprising
  // trade-off).
  //
  // What's deliberately omitted from the backup:
  //   - whisperApiKey. It's a secret. Backup files often end up in cloud
  //     storage, email, chat, etc. — none of those are places to leak an
  //     API key. User re-enters it manually after restore.
  const handleBackup = async () => {
    setBackingUp(true);
    try {
      const payload = buildPayload();
      // Sealed with the passphrase when backup protection is on.
      const json = await protectBackupText(JSON.stringify(payload, null, 2));
      const stamp = fileStamp();
      const result = await saveTextFile({
        filename: `finance-backup-${stamp}.json`,
        content: json,
        mimeType: 'application/json',
      });
      if (!result.ok) {
        showDialog('Backup failed', result.reason ?? 'Unknown error');
      } else {
        const iso = new Date().toISOString();
        setLastBackupAt(iso);
        AsyncStorage.setItem(STORAGE_KEYS.last_backup_at, iso).catch(() => {});
        if (result.reason === 'no_share' && result.savedTo) {
          showDialog('Backup saved', `Saved to:\n${result.savedTo}`);
        } else {
          showDialog(
            'Backup ready',
            'If you chose Google Drive, the file is now in your Drive. Keep it somewhere other than this phone. To restore, tap Restore from a backup and pick it from Drive.',
          );
        }
      }
    } catch (e) {
      console.warn('Backup failed:', e);
      showDialog('Backup failed', e.message ?? 'Unknown error');
    } finally {
      setBackingUp(false);
    }
  };

  // ---- Restore: pick a backup JSON, validate, confirm, apply -------------
  //
  // Restoring is destructive — it REPLACES current data. We guard it with:
  //   1. Signature check ("app: expense-tracker" + valid schemaVersion)
  //   2. BK-H2: shape validation of every section BEFORE calling any
  //      restoreState. Bad payload → we never touch state, so a partial
  //      apply can't leave the user in a Frankenstein hybrid.
  //   3. Explicit confirmation dialog with the backup's export date so
  //      the user knows what they're about to overwrite.
  const handleRestore = async () => {
    setRestoring(true);
    try {
      const picked = await pickTextFile({ mimeTypes: ['application/json', '*/*'] });
      if (picked.cancelled) return;
      await restoreFromText(picked.text);
    } finally {
      setRestoring(false);
    }
  };

  // Validates a backup's text and, after confirmation, applies it. Shared by
  // "Restore from file" and "Restore from Google Drive".
  // Asking for the passphrase of a protected backup; resolves with it, or null if cancelled.
  const [passAsk, setPassAsk] = useState(null);
  const askPassphrase = (error) => new Promise((resolve) => {
    setPassAsk({ error, resolve: (value) => { setPassAsk(null); resolve(value); } });
  });

  const restoreFromText = async (text) => {
    try {
      let payload;
      try {
        payload = JSON.parse(text);
      } catch {
        showDialog(
          'Invalid file',
          'This file isn\'t valid JSON. Pick a backup exported from this app.',
        );
        return;
      }

      // A protected backup is opened with its passphrase first.
      if (isEncryptedBackup(payload)) {
        let opened = null;
        let problem = null;
        for (let attempt = 0; attempt < 3 && opened == null; attempt += 1) {
          const pass = await askPassphrase(problem);
          if (pass == null) return; // cancelled
          try {
            opened = await decryptBackupText(payload, pass);
          } catch (e) {
            problem = e?.code === 'WRONG_PASSPHRASE' ? 'Wrong passphrase. Try again.' : (e?.message ?? 'Could not open the backup.');
            if (e?.code !== 'WRONG_PASSPHRASE') break;
          }
        }
        if (opened == null) {
          showDialog('Could not open this backup', problem ?? 'The passphrase was not accepted.');
          return;
        }
        try {
          payload = JSON.parse(opened);
        } catch {
          showDialog('Invalid file', 'The backup opened but its contents are damaged.');
          return;
        }
      }

      // Signature checks.
      if (payload?.app !== BACKUP_APP_ID) {
        showDialog(
          'Not a backup from this app',
          'The file doesn\'t look like a finance backup. Aborting.',
        );
        return;
      }
      // BK-L5: stricter schemaVersion validation. Reject 0, negatives,
      // fractional, NaN, Infinity — previously `typeof x === 'number'`
      // accepted all of those (typeof NaN === 'number'), and a payload
      // with `schemaVersion: 0` would slip past the too-new check and
      // trip downstream restoreState calls on wildly-wrong shapes.
      if (
        typeof payload.schemaVersion !== 'number'
        || !Number.isFinite(payload.schemaVersion)
        || !Number.isInteger(payload.schemaVersion)
        || payload.schemaVersion < 1
      ) {
        showDialog(
          'Invalid backup format',
          `The backup's schemaVersion (${JSON.stringify(payload.schemaVersion)}) isn't a valid version number. Pick a backup exported from this app.`,
        );
        return;
      }
      if (payload.schemaVersion > BACKUP_SCHEMA_VERSION) {
        showDialog(
          'Newer backup format',
          `This backup was created with a newer version of the app (schema v${payload.schemaVersion}). Update the app before restoring.`,
        );
        return;
      }

      // BK-H2 pre-flight validation. Every section must be either
      // absent (payload silence — restoreState treats that as "clear
      // this section" per the B4.2 policy) OR an array-of-objects.
      // Any type mismatch aborts BEFORE we touch state.
      const validation = validateBackupSections(payload.data ?? {});
      if (!validation.ok) {
        showDialog(
          'Backup is malformed',
          `${validation.reason}\n\nNothing has been changed. Pick a different backup file.`,
        );
        return;
      }

      const exportedAt = payload.exportedAt
        ? new Date(payload.exportedAt).toLocaleString()
        : 'unknown date';

      // Confirmation — count what we're about to replace so the number is
      // in the dialog, not just a scary "everything".
      //
      // BK-L4 tie-in: portfolio holdings count reads through
      // `d.portfolio` (the presence of the key) rather than
      // `d.portfolio?.holdings ?? []`. If the backup omits portfolio
      // entirely we display "holdings kept" instead of a misleading
      // "0 holdings" (which would suggest a wipe).
      const d = payload.data ?? {};
      const t = d.transactions ?? {};
      const fxRateCount = Object.keys(d.currency?.fxRates ?? {}).length;
      const holdingsLine = d.portfolio?.holdings !== undefined
        ? `${(d.portfolio.holdings ?? []).length} holdings`
        : 'holdings kept (not in backup)';
      const counts = [
        `${(t.expenses ?? []).length} expenses`,
        `${(t.income ?? []).length} income`,
        `${(t.investments ?? []).length} investments`,
        `${(d.assets ?? d.netWorth?.assets ?? []).length} assets`,
        `${(d.liabilities ?? d.netWorth?.liabilities ?? []).length} liabilities`,
        holdingsLine,
        `${(d.recurring?.rules ?? []).length} recurring rules`,
        `${(d.budgets ?? []).length} budgets`,
        `${(d.transfers ?? []).length} transfers`,
        `${(d.goals ?? []).length} goals`,
        `${(d.insurancePolicies ?? []).length} insurance policies`,
        `${(d.plannedPayments ?? []).length} planned payments`,
        `${(d.loans ?? []).length} loans`,
        `${(d.netWorth?.history ?? []).length} NW snapshots`,
        d.currency?.baseCurrency
          ? `base ${d.currency.baseCurrency}${fxRateCount ? ` + ${fxRateCount} FX rates` : ''}`
          : null,
        d.preferences?.theme
          ? `theme ${d.preferences.theme}`
          : null,
      ].filter(Boolean).join(', ');

      showDialog(
        'Restore this backup?',
        `Exported ${exportedAt}.\n\nThis will replace all current data with:\n${counts}\n\nYour Whisper API key is unaffected. This can NOT be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            style: 'destructive',
            onPress: () => {
              applyRestore(payload);
              // The data now matches a backup file, so don't nag right away.
              AsyncStorage.setItem(STORAGE_KEYS.last_backup_at, new Date().toISOString()).catch(() => {});
            },
          },
        ],
      );
    } catch (e) {
      console.warn('Restore failed:', e);
      showDialog('Restore failed', e.message ?? 'Unknown error');
    }
  };

  // Push the restored payload into each context — see hooks/useDemoRestore.js.
  // handleRestore calls applyRestore after validation; load demo uses the same path.

  // ---- Reset everything -------------------------------------------------
  //
  // Nuclear option: wipes every AsyncStorage key we own, then pushes the
  // cleared state directly into each context (no app reload needed — see
  // performResetFinancialData/performResetEverything below) so contexts
  // re-seed their defaults where they have any — SettingsContext restores
  // default categories/accounts, for instance.
  //
  // Guarded behind a destructive Alert so a stray tap can't obliterate
  // years of data. The alert copy names exactly what gets deleted, and
  // reminds the user that Backup runs before Reset if they want a safety
  // net.
  const FINANCIAL_DATA_KEYS = [
    STORAGE_KEYS.expenses, STORAGE_KEYS.income, STORAGE_KEYS.investments,
    STORAGE_KEYS.portfolio_holdings, STORAGE_KEYS.portfolio_prices_updated_at,
    STORAGE_KEYS.assets, STORAGE_KEYS.liabilities, STORAGE_KEYS.networth_history,
    STORAGE_KEYS.recurring_rules, STORAGE_KEYS.budgets, STORAGE_KEYS.transfers,
    STORAGE_KEYS.goals, STORAGE_KEYS.insurance_policies, STORAGE_KEYS.planned_payments,
    STORAGE_KEYS.loans, STORAGE_KEYS.ai_insights_cache,
  ].filter(Boolean);

  const handleResetAll = () => {
    showDialog(
      'Delete all data?',
      'Delete financial data clears transactions, transfers, loans, insurance, holdings, '
        + 'net worth, repeating and one-off items, budgets and goals. Your accounts, '
        + 'categories and preferences stay.\n\n'
        + 'Delete everything also removes those, then restores the default accounts and categories.\n\n'
        + 'Save a backup first if you might want this data back. This cannot be undone.',
      [
        { text: 'Delete financial data', style: 'destructive', onPress: performResetFinancialData },
        { text: 'Delete everything', style: 'destructive', onPress: performResetEverything },
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  };

  // Load a rich demo dataset in one tap. Uses the same restore path as
  // ♻️ Restore (applyRestore + validateBackupSections) so any errors
  // surface with the same partial-restore UI, and every context re-
  // hydrates atomically. Two-tap confirm because it REPLACES current
  // data — same posture as Restore.
  const handleLoadDemo = () => loadDemoData();

  // NOTE: `confirmResetCategories` (BK-H6) used to live here, wrapping
  // each per-type reset in a destructive Alert. In the v4 polish pass
  // categories moved to a dedicated screen (CategoriesScreen.js) which
  // owns its own reset flow behind an overflow menu, so this helper
  // was removed along with the three <Section> blocks that called it.

  // Push the cleared state into every affected context, the same way
  // Restore / Load-demo do (see hooks/useDemoRestore.js), instead of
  // wiping AsyncStorage and asking for an app reload. `reloadApp()`
  // silently returned false in a standalone build without expo-updates
  // (no DevSettings, no Updates module), which left the "Reset complete
  // — close and reopen the app" fallback alert as the ONLY visible
  // effect: storage was already wiped, but every context kept serving
  // its stale in-memory copy until the user force-closed the app —
  // exactly the "reset does nothing until I restart" symptom.
  //
  // PortfolioContext.restoreState bails out entirely when `holdings` is
  // missing from the payload (it treats that as "nothing to restore"),
  // so it needs an explicit `{ holdings: [] }` rather than `{}`.
  const performResetFinancialData = async () => {
    try {
      await AsyncStorage.multiRemove(FINANCIAL_DATA_KEYS);
      await clearAiInsightsCache();
      restoreTransactions({ expenses: [], income: [], investments: [] });
      restorePortfolio({ holdings: [], pricesUpdatedAt: null });
      restoreNetWorth({ assets: [], liabilities: [], netWorthHistory: [] });
      restoreRecurring({ rules: [] });
      restoreBudgets({ budgets: [] });
      restoreTransfers({ transfers: [] });
      restoreGoals({ goals: [] });
      restoreInsurancePolicies({ insurancePolicies: [] });
      restorePlannedPayments({ plannedPayments: [] });
      // customLoanKinds deliberately omitted — like accounts/categories,
      // loan kinds are master data and FINANCIAL_DATA_KEYS doesn't wipe
      // them from storage, so leave them alone in memory too.
      restoreLoans({ loans: [] });
      showDialog('Data deleted', 'Your financial data has been deleted.');
    } catch (e) {
      console.warn('Financial data reset failed:', e);
      showDialog('Could not delete data', e.message ?? 'Unknown error');
    }
  };

  const performResetEverything = async () => {
    try {
      // Delete every known key. multiRemove is atomic-ish on both iOS and
      // Android — either all keys go, or the whole operation fails.
      await AsyncStorage.multiRemove(Object.values(STORAGE_KEYS));
      await clearAiInsightsCache();
      await setAiConfig({ ...DEFAULT_AI_CONFIG, apiKey: '' });

      restoreTransactions({ expenses: [], income: [], investments: [] });
      restorePortfolio({ holdings: [], pricesUpdatedAt: null });
      restoreNetWorth({ assets: [], liabilities: [], netWorthHistory: [] });
      restoreRecurring({ rules: [] });
      restoreBudgets({ budgets: [] });
      restoreTransfers({ transfers: [] });
      restoreGoals({ goals: [] });
      restoreInsurancePolicies({ insurancePolicies: [] });
      restorePlannedPayments({ plannedPayments: [] });
      restoreLoans({ loans: [], customLoanKinds: [] });
      // Storage was cleared above; clear memory too, or the targets stay
      // on screen and are written back on the next edit.
      restoreAllocation({ allocationTargets: [] });
      // Categories/accounts/brokers reset to app defaults automatically
      // when their section is omitted from the payload (see
      // SettingsContext.restoreState) — base currency does NOT, by
      // design (a restore of a backup with no currency section keeps
      // the device's current base), so it's forced back explicitly here.
      restoreSettings({ baseCurrency: DEFAULT_BASE_CURRENCY, fxRates: {} });
      setThemeMode('system');
      setFontId(DEFAULT_FONT_ID);

      showDialog('Data deleted', 'All data has been deleted and the defaults restored.');
    } catch (e) {
      console.warn('Reset failed:', e);
      showDialog('Could not delete data', e.message ?? 'Unknown error');
    }
  };

  const backupBusy = backingUp || restoring;
  const lastBackupText = lastBackupAt
    ? `Last backup file ${new Date(lastBackupAt).toLocaleString(undefined, {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })}`
    : 'No backup yet. Save a copy so a lost or reset phone does not lose your data.';

  return (
    <KeyboardSafeView style={styles.root}>
      <ScrollView contentContainerStyle={styles.container}>
        <View>
          <Text style={styles.sectionLabel}>Backup</Text>
          <MenuGroup>
            <DriveBackupSection onRestoreText={restoreFromText} />
            <MenuRow
              grouped
              icon="upload"
              tint={themeColors.accent.transfer}
              title={protectedOn ? 'Save an encrypted backup' : 'Save a backup file'}
              description={backingUp
                ? 'Preparing…'
                : (protectedOn ? 'A file you keep, protected by a passphrase' : 'A file you keep. Add a passphrase below to encrypt it')}
              onPress={() => { if (!backupBusy) handleBackup(); }}
            />
            <MenuRow
              grouped
              icon="download"
              tint={themeColors.accent.transfer}
              title="Restore from a backup"
              description={restoring ? 'Opening…' : 'Replaces what is on this phone'}
              onPress={() => { if (!backupBusy) handleRestore(); }}
            />
          </MenuGroup>
          <BackupProtectionRow />
          <PassphraseModal
            visible={!!passAsk}
            mode="enter"
            error={passAsk?.error ?? null}
            message="This backup is protected."
            onSubmit={(value) => passAsk?.resolve(value)}
            onCancel={() => passAsk?.resolve(null)}
          />
          <Text style={styles.footnote}>{lastBackupText}</Text>
          <AboutBackupLink />
        </View>

        <View>
          <Text style={styles.sectionLabel}>Export</Text>
          <MenuGroup>
            <MenuRow
              grouped
              first
              icon="file-text"
              title="Export transactions"
              description={exporting ? 'Preparing…' : 'CSV file for a spreadsheet'}
              onPress={() => { if (!exporting) handleExport(); }}
            />
          </MenuGroup>
        </View>

        <View>
          <Text style={styles.sectionLabel}>Data</Text>
          <MenuGroup>
            <MenuRow
              grouped
              first
              icon="clapperboard"
              tint={themeColors.accent.gold}
              title="Demo data"
              description="Try the app with sample entries. Replaces all current data."
              accessibilityHint="Replaces current data with a rich sample dataset that exercises every feature."
              onPress={handleLoadDemo}
            />
            <MenuRow
              grouped
              icon="trash-2"
              tint={themeColors.accent.expense}
              title="Delete by period"
              description="Remove entries between two dates, like last month or last year."
              onPress={() => navigation.navigate('DeleteByPeriod')}
            />
            <VoiceNotesSection
              // Every voice-note file still linked to a live transaction or
              // transfer. The cleanup helpers never touch referenced files,
              // so this keeps working rows' playback intact.
              referencedPaths={
                [
                  ...expenses,
                  ...income,
                  ...investments,
                  ...transfers,
                ]
                  .map((row) => row?.voiceNote?.file)
                  .filter(Boolean)
              }
            />
          </MenuGroup>
        </View>

        <TouchableOpacity
          style={styles.dangerRow}
          activeOpacity={0.75}
          onPress={handleResetAll}
          accessibilityRole="button"
          accessibilityLabel="Delete all data"
          accessibilityHint="Clears every transaction, category, account, budget, transfer, goal, holding, and preference from this device."
        >
          <View style={styles.dangerIcon}>
            <AppIcon name="trash-2" size={20} color={themeColors.accent.expense} strokeWidth={2} />
          </View>
          <View style={styles.rowCopy}>
            <Text style={styles.dangerTitle}>Delete all data</Text>
            <Text style={styles.small}>This cannot be undone</Text>
          </View>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardSafeView>
  );
}

// What a backup holds. Long enough that it stays behind a link until asked for.
function AboutBackupLink() {
  const styles = useThemedStyles(makeStyles);
  const body = 'CSV is a spreadsheet-friendly export of your transactions only.\n\n'
    + 'A backup is a complete round-trip file. Restoring it on this app rebuilds every screen.\n\n'
    + 'Backing up to Google Drive:\n'
    + 'Connect Google Drive above for automatic backups. Or tap Save, choose Drive in the share sheet and pick a folder. To restore on this or another phone, tap Restore from a backup and browse to the file in Drive.\n\n'
    + 'Included in the backup:\n'
    + '• Transactions, categories, accounts, holdings\n'
    + '• Assets, liabilities, recurring rules\n'
    + '• Budgets, transfers, goals, loans\n'
    + '• Daily net-worth snapshots\n'
    + '• Base currency + FX rate table\n'
    + '• Theme preference + internal migration flags\n\n'
    + 'Not included:\n'
    + '• Voice-note audio files (filenames are preserved so playback still works after a same-device restore, but a cross-device restore silently loses the audio)\n'
    + '• The Whisper API key. Re-enter it from Settings after restore.';
  return (
    <TouchableOpacity
      onPress={() => showDialog('About backups', body, [{ text: 'Got it' }])}
      hitSlop={8}
      style={styles.footLink}
      accessibilityRole="button"
    >
      <Text style={styles.link}>What a backup includes</Text>
    </TouchableOpacity>
  );
}

// ----------------------------------------------------------------------------
// VoiceNotesSection — disk-usage report + safe cleanup actions for the
// voice-notes directory (B6.6).
//
// UX:
//   - Show live totals: N files · X MB.
//   - Two safe actions:
//       (1) Delete orphans — files no transaction/transfer references.
//       (2) Delete older than 30 days (still spares referenced files).
//   - Both confirm before deleting; the toast shows exactly how much was
//     reclaimed so the user has feedback.
//
// Referenced paths come from the parent so we never nuke audio that's
// still linked from a live row.
// ----------------------------------------------------------------------------
function VoiceNotesSection({ referencedPaths }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [usage, setUsage] = useState({ count: 0, totalBytes: 0 });
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const u = await computeVoiceNotesUsage();
      setUsage(u);
    } catch (e) {
      console.warn('Failed to compute voice-notes usage:', e);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const runCleanup = async (mode) => {
    const label = mode === 'orphans'
      ? 'Delete orphan voice notes?'
      : 'Delete voice notes older than 30 days?';
    const body = mode === 'orphans'
      ? 'This removes audio files that no longer belong to any transaction. '
        + 'Files still linked from a live row are always kept.'
      : 'This removes audio files older than 30 days that no live '
        + 'transaction still references. Newer audio and referenced audio '
        + 'are always kept.';
    showDialog(label, body, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusy(true);
          try {
            const res = mode === 'orphans'
              ? await deleteOrphanVoiceNotes(referencedPaths)
              : await deleteOldVoiceNotes(30, referencedPaths);
            await refresh();
            showDialog(
              'Voice notes cleaned',
              res.deletedCount === 0
                ? 'Nothing to delete — everything on disk is still in use.'
                : `Removed ${res.deletedCount} file${res.deletedCount === 1 ? '' : 's'} · ${formatBytes(res.deletedBytes)}`,
            );
          } catch (e) {
            console.warn('Voice-notes cleanup failed:', e);
            showDialog('Cleanup failed', e.message ?? 'Unknown error');
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const inUseCount = new Set(referencedPaths).size;
  const orphanCount = Math.max(0, usage.count - inUseCount);
  const cleanupDisabled = busy || usage.count === 0;
  const usageText = `${usage.count} ${usage.count === 1 ? 'file' : 'files'} · ${formatBytes(usage.totalBytes)}`;

  return (
    <View style={styles.rowDivider}>
      <TouchableOpacity
        style={styles.row}
        activeOpacity={0.75}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel="Voice notes storage"
      >
        <View style={[styles.tile, { backgroundColor: themeColors.state.infoSurface }]}>
          <AppIcon name="mic" size={20} color={themeColors.accent.transfer} strokeWidth={2} />
        </View>
        <View style={styles.rowCopy}>
          <Text style={styles.name}>Voice notes storage</Text>
          <Text style={styles.small}>{usageText}</Text>
        </View>
        <AppIcon name={open ? 'chevron-up' : 'chevron-down'} size={18} color={themeColors.text.muted} strokeWidth={2} />
      </TouchableOpacity>

      {open ? (
        <View style={styles.expanded}>
          <Text style={styles.small}>
            Recordings you attach to transactions live on this device. Cleanup never touches audio still linked from a live row.
          </Text>
          <View style={styles.kv}>
            <Text style={styles.kvLabel}>On disk</Text>
            <Text style={styles.kvValue}>{usageText}</Text>
          </View>
          <View style={styles.kv}>
            <Text style={styles.kvLabel}>Linked from a row</Text>
            <Text style={styles.kvValue}>{inUseCount}</Text>
          </View>
          <View style={styles.kv}>
            <Text style={styles.kvLabel}>Orphans</Text>
            <Text style={[styles.kvValue, orphanCount > 0 && styles.kvValueWarn]}>{orphanCount}</Text>
          </View>
          <View style={styles.actionRow}>
            <TouchableOpacity
              onPress={() => runCleanup('orphans')}
              disabled={cleanupDisabled}
              activeOpacity={0.7}
              style={[styles.quietBtn, cleanupDisabled && styles.disabled]}
            >
              <Text style={styles.quietBtnText}>{busy ? 'Working…' : 'Delete orphans'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => runCleanup('old')}
              disabled={cleanupDisabled}
              activeOpacity={0.7}
              style={[styles.quietBtn, cleanupDisabled && styles.disabled]}
            >
              <Text style={styles.quietBtnText}>{busy ? 'Working…' : 'Delete > 30 days'}</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity onPress={refresh} activeOpacity={0.7} hitSlop={8} style={styles.footLink}>
            <Text style={styles.link}>Refresh</Text>
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}

// ----------------------------------------------------------------------------
// AiInsightsSection — configures the LLM-backed personal-finance coach
// (see contexts/AiInsightsContext.js, lib/aiInsights.js).
//
// UX flow:
//   1. Feature toggle at the top (off by default).
//   2. Privacy notice with an explicit "I understand" checkbox. Must be
//      accepted before generation is unlocked.
//   3. Provider dropdown (OpenAI / Groq / OpenRouter / DeepSeek / Custom).
//      Picking a preset auto-fills baseUrl + model — but both remain
//      editable in case the user wants a different model on the same
//      provider (e.g. gpt-4o instead of gpt-4o-mini).
//   4. API key (masked, with a Show toggle).
//   5. Base URL + model as editable text fields.
//
// The section is intentionally LONG. AI usage on a finance app deserves
// visible controls, not a hidden toggle.
// ----------------------------------------------------------------------------
export function AiInsightsSection({ config, apiKey, keyEncrypted, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [endpointOpen, setEndpointOpen] = useState(false);

  const enabled          = !!config?.enabled;
  const consentAccepted  = !!config?.consentAcceptedAt;
  const provider         = config?.provider ?? 'openai';
  const currentPreset    = AI_PROVIDER_PRESETS[provider] ?? AI_PROVIDER_PRESETS.custom;

  const toggleConsent = () => onChange({
    consentAcceptedAt: consentAccepted ? null : new Date().toISOString(),
  });

  // The context's setter auto-fills baseUrl + model from the preset when the
  // provider changes. See SettingsContext.setAiConfig.
  const pickProvider = (nextProvider) => onChange(
    nextProvider === provider ? { enabled: true } : { enabled: true, provider: nextProvider },
  );

  const chip = (key, label, active, onPress) => (
    <TouchableOpacity
      key={key}
      activeOpacity={0.85}
      onPress={onPress}
      style={[styles.chip, active && styles.chipSelected]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, active && styles.chipTextSelected]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <>
      <View style={styles.field}>
        <Text style={styles.sectionLabelTight}>AI review provider</Text>
        <Text style={styles.small}>
          Optional. Sends a summary of your finances, and bill photos you choose to scan, to the provider you choose.
        </Text>
        <View style={styles.chipRow}>
          {Object.entries(AI_PROVIDER_PRESETS).map(([key, preset]) => (
            chip(key, preset.label.replace(/\s*\(.*\)$/, ''), enabled && provider === key, () => pickProvider(key))
          ))}
          {chip('off', 'Off', !enabled, () => onChange({ enabled: false }))}
        </View>
      </View>

      {enabled ? (
        <>
          {/* Generation is gated on both `enabled` AND `consentAcceptedAt`
              (see AiInsightsContext.generate). */}
          <View style={styles.padCard}>
            <Text style={styles.name}>Before you continue</Text>
            <Text style={styles.small}>
              This turns on two things that send your data to the provider above, using your own key:
              {'\n\n'}
              • AI Insights: when you tap Generate, a summary of your finances: category totals, budget usage,
              goal progress, loan balances and net-worth snapshots. It includes the names you gave your goals,
              loans and lenders.
              {'\n\n'}
              • Bill and receipt scanning with AI: each photo you choose to scan is sent as it is. Bills can show
              your name, phone number, address or the last digits of a card.
              {'\n\n'}
              It never sends your list of individual transactions, your account numbers or your voice notes.
              The provider's own privacy policy covers what they do with it. Deleting the app or clearing app
              data removes your key.
            </Text>
            <TouchableOpacity
              style={styles.consentRow}
              onPress={toggleConsent}
              activeOpacity={0.7}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: consentAccepted }}
            >
              <View style={[styles.checkbox, consentAccepted && styles.checkboxOn]}>
                {consentAccepted ? (
                  <AppIcon name="check" size={12} color={themeColors.text.inverse} strokeWidth={3} />
                ) : null}
              </View>
              <Text style={styles.consentLabel}>I understand and accept the privacy tradeoff.</Text>
            </TouchableOpacity>
          </View>

          <KeyField
            label="API key"
            apiKey={apiKey}
            placeholder={currentPreset.keyHint || 'your-key'}
            keyEncrypted={keyEncrypted}
            onSave={(value) => onChange({ apiKey: value.trim() })}
            onRemove={() => onChange({ apiKey: '' })}
          />

          <View>
            <TouchableOpacity
              style={styles.disclosure}
              onPress={() => setEndpointOpen((v) => !v)}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityState={{ expanded: endpointOpen }}
            >
              <Text style={styles.link}>Model and endpoint</Text>
              <AppIcon name={endpointOpen ? 'chevron-up' : 'chevron-down'} size={16} color={themeColors.accent.primary} strokeWidth={2.2} />
            </TouchableOpacity>
            {endpointOpen ? (
              <View style={styles.endpointFields}>
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Base URL</Text>
                  <TextInput
                    value={config?.baseUrl ?? ''}
                    onChangeText={(v) => onChange({ baseUrl: v.trim() })}
                    placeholder="https://api.openai.com/v1"
                    placeholderTextColor={themeColors.text.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.input}
                  />
                </View>
                <View style={styles.field}>
                  <Text style={styles.fieldLabel}>Model</Text>
                  <TextInput
                    value={config?.model ?? ''}
                    onChangeText={(v) => onChange({ model: v.trim() })}
                    placeholder={provider === 'cursor' ? 'blank = Cursor default' : 'gpt-4o-mini'}
                    placeholderTextColor={themeColors.text.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    style={styles.input}
                  />
                </View>
                {currentPreset.docs && provider !== 'custom' ? (
                  <Text style={styles.small}>
                    {provider === 'cursor'
                      ? 'Paste a Cursor Dashboard user API key (Cloud Agents). Insights starts a no-repo agent, then deletes it. Does not work for voice transcription.'
                      : `Get a key from the provider's console. Preset default: ${currentPreset.model}`}
                  </Text>
                ) : null}
              </View>
            ) : null}
          </View>
        </>
      ) : null}
    </>
  );
}

// Ask-before-send. When on (the default), Generate opens a preview of the
// exact payload with Cancel / Send. Nothing to confirm while AI review is off.
export function AiConfirmSendRow({ config, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  if (!config?.enabled) return null;
  const confirmBeforeSend = config?.confirmBeforeSend !== false;
  return (
    <View style={[styles.row, styles.card]}>
      <View style={styles.rowCopy}>
        <Text style={styles.name}>Confirm before sending</Text>
        <Text style={styles.small}>
          {confirmBeforeSend
            ? 'Show the summary before anything leaves your phone'
            : 'Sends right away. You can still preview it on the Insights screen'}
        </Text>
      </View>
      <Switch
        value={confirmBeforeSend}
        onValueChange={(on) => onChange({ confirmBeforeSend: on })}
        trackColor={{ false: themeColors.bg.surfaceAlt, true: themeColors.accent.primary }}
        thumbColor={themeColors.text.onHero}
        accessibilityLabel="Confirm before sending"
      />
    </View>
  );
}

// ----------------------------------------------------------------------------
// WhisperKeySection — stores the OpenAI Whisper API key for transcribing
// voice notes on transactions.
// ----------------------------------------------------------------------------
export function WhisperKeySection({ apiKey, onSave, keyEncrypted }) {
  const styles = useThemedStyles(makeStyles);

  const clear = () => {
    showDialog('Remove API key?', 'Voice transcription will stop working.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => onSave('') },
    ]);
  };

  return (
    <>
      <View style={[styles.field, styles.voiceHead]}>
        <Text style={styles.sectionLabelTight}>Voice transcription</Text>
        <Text style={styles.small}>
          Used by Speak to fill and to turn voice notes into text. With a key saved here, the recording is
          uploaded to OpenAI (Whisper) when you ask for text, about $0.006 per minute. Without a key,
          your phone's speech service is used, which on Android may send audio to Google.
        </Text>
      </View>
      <KeyField
        label="Voice API key"
        apiKey={apiKey}
        placeholder="sk-..."
        keyEncrypted={keyEncrypted}
        editHint="Get a key at platform.openai.com → API keys. It starts with sk-."
        onSave={onSave}
        onRemove={clear}
      />
    </>
  );
}

// A saved secret at rest shows only its last four characters, and it is typed
// and saved on an explicit tap, so partial pastes never replace a good key.
function KeyField({ label, apiKey, placeholder, keyEncrypted, editHint, onSave, onRemove }) {
  const styles = useThemedStyles(makeStyles);
  const themeColors = useThemeColors();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [reveal, setReveal] = useState(false);
  const hasKey = !!apiKey;

  const startEdit = () => {
    setDraft('');
    setReveal(false);
    setEditing(true);
  };
  const cancel = () => {
    setDraft('');
    setReveal(false);
    setEditing(false);
  };
  const save = async () => {
    await onSave(draft);
    cancel();
  };

  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {editing ? (
        <>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder={placeholder}
            placeholderTextColor={themeColors.text.muted}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
            secureTextEntry={!reveal}
            style={styles.input}
            accessibilityLabel={label}
          />
          <View style={styles.keyActions}>
            <TouchableOpacity onPress={() => setReveal((r) => !r)} hitSlop={8} accessibilityRole="button">
              <Text style={styles.link}>{reveal ? 'Hide' : 'Show'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={cancel} hitSlop={8} accessibilityRole="button">
              <Text style={styles.linkMuted}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={save} disabled={!draft.trim()} hitSlop={8} accessibilityRole="button">
              <Text style={[styles.link, !draft.trim() && styles.disabled]}>Save</Text>
            </TouchableOpacity>
          </View>
          {editHint ? <Text style={styles.small}>{editHint}</Text> : null}
        </>
      ) : (
        <View style={styles.keyBox}>
          <TouchableOpacity
            style={styles.keyTap}
            onPress={startEdit}
            accessibilityRole="button"
            accessibilityLabel={hasKey ? `Change ${label}` : `Add ${label}`}
          >
            <Text style={hasKey ? styles.keyValue : styles.keyPlaceholder} numberOfLines={1}>
              {hasKey ? `•••••••••••• ${apiKey.slice(-4)}` : 'Add a key'}
            </Text>
          </TouchableOpacity>
          {hasKey ? (
            <TouchableOpacity onPress={onRemove} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove ${label}`}>
              <Text style={styles.link}>Remove</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
      {keyEncrypted ? (
        <Text style={styles.small}>Stored only on this phone.</Text>
      ) : (
        <Text style={styles.warnNote}>Not encrypted on this device. The secure key store is missing.</Text>
      )}
    </View>
  );
}

// ----------------------------------------------------------------------------
// (removed in v4) AccountsSection + GroupCard used to live here,
// rendering the two-level [Group → Accounts] UI inline in Settings.
// Both moved into screens/AccountsScreen.js. The Settings surface
// now shows a compact hub card that pushes into the dedicated screen.
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// CurrencySection used to live here (F9 Tier 2 UI: base currency selector +
// FX rate table). Moved to screens/SettingsCurrencyScreen.js in the same
// "v4 polish pass" that already pulled Categories/Accounts/Brokers out of
// this file — see that file for the behaviour notes (base changes never
// rewrite historical `*InBase` snapshots, rate updates don't retroactively
// affect past rows, etc.) and the redesigned UI.

// ----------------------------------------------------------------------------
// (removed in v4 polish pass) All of these lived inline in Settings and
// have been extracted into dedicated screens:
//
//   * function Section({ ... })         // one per category type
//   * function CategoryRow({ ... })     // sub-category expand-inline
//     → moved to screens/CategoriesScreen.js
//
//   * function AccountsSection({ ... }) // container + add-group form
//   * function GroupCard({ ... })       // per-group card + account rows
//     → moved to screens/AccountsScreen.js
//
//   * function AddForm({ ... })         // shared name / emoji / color /
//                                       // currency form
//     → now inlined as a self-contained EditorForm inside each
//       dedicated screen. Kept independent per screen so the two can
//       evolve without stepping on each other (e.g. Accounts editor
//       has the currency chip row; Categories editor doesn't).
//
// The Settings surface now shows a compact hub card for each and
// pushes into the dedicated screen. See the JSX above for the
// catHub / acctHub cards.
// ----------------------------------------------------------------------------

const makeStyles = (c) => ({
  root: { flex: 1, backgroundColor: c.bg.canvas },
  container: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 40, gap: 16 },

  sectionLabel: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase', marginBottom: 8 },
  sectionLabelTight: { fontSize: 11.5, fontWeight: '700', letterSpacing: 1, color: c.text.muted, textTransform: 'uppercase' },
  fieldLabel: { fontSize: 12.5, fontWeight: '600', color: c.text.muted },
  name: { fontSize: 15, fontWeight: '600', color: c.text.primary },
  small: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary },
  footnote: { fontSize: 12.5, lineHeight: 17, color: c.text.secondary, paddingHorizontal: 4, marginTop: 10 },
  warnNote: { fontSize: 12.5, lineHeight: 17, fontWeight: '600', color: c.state.warningSurfaceText },
  link: { fontSize: 13, fontWeight: '700', color: c.accent.primary },
  linkMuted: { fontSize: 13, fontWeight: '700', color: c.text.secondary },
  footLink: { alignSelf: 'flex-start', paddingHorizontal: 4, marginTop: 6 },
  disabled: { opacity: 0.5 },

  card: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle },
  padCard: { backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle, padding: 16, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14 },
  rowDivider: { borderTopWidth: 1, borderTopColor: c.border.subtle },
  rowCopy: { flex: 1, minWidth: 0 },
  tile: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },

  dangerRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14,
    backgroundColor: c.bg.surface, borderRadius: 18, borderWidth: 1, borderColor: c.border.subtle,
  },
  dangerIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: c.state.errorSurface },
  dangerTitle: { fontSize: 15, fontWeight: '600', color: c.accent.expense },

  expanded: { paddingHorizontal: 14, paddingBottom: 14, gap: 8 },
  kv: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingVertical: 2 },
  kvLabel: { fontSize: 14, color: c.text.primary },
  kvValue: { fontSize: 14, fontWeight: '700', color: c.text.primary },
  kvValueWarn: { color: c.state.warningSurfaceText },
  actionRow: { flexDirection: 'row', gap: 8, marginTop: 4 },
  quietBtn: { flex: 1, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg.surfaceAlt },
  quietBtnText: { fontSize: 13, fontWeight: '700', color: c.text.secondary },

  field: { gap: 6 },
  voiceHead: { marginTop: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 2 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 999,
    borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
  },
  chipSelected: { backgroundColor: c.accent.primarySoft, borderColor: c.accent.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: c.text.secondary },
  chipTextSelected: { fontWeight: '700', color: c.accent.primary },
  input: {
    minHeight: 50, borderRadius: 14, borderWidth: 1, borderColor: c.border.subtle, backgroundColor: c.bg.surface,
    paddingHorizontal: 14, paddingVertical: 0, fontSize: 16, fontWeight: '600', color: c.text.primary,
  },
  keyBox: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 50, borderRadius: 14, borderWidth: 1,
    borderColor: c.border.subtle, backgroundColor: c.bg.surface, paddingHorizontal: 14,
  },
  keyTap: { flex: 1, minWidth: 0, height: '100%', justifyContent: 'center' },
  keyValue: { fontSize: 16, fontWeight: '600', color: c.text.primary },
  keyPlaceholder: { fontSize: 16, fontWeight: '500', color: c.text.muted },
  keyActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, paddingHorizontal: 4, paddingVertical: 2 },
  disclosure: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingHorizontal: 4 },
  endpointFields: { gap: 12, marginTop: 10 },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  checkbox: {
    width: 20, height: 20, borderRadius: 6, borderWidth: 1.5, borderColor: c.border.strong,
    alignItems: 'center', justifyContent: 'center', backgroundColor: c.bg.surface,
  },
  checkboxOn: { backgroundColor: c.accent.primary, borderColor: c.accent.primary },
  consentLabel: { flex: 1, fontSize: 12.5, fontWeight: '600', color: c.text.primary },
});
