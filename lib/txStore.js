// ----------------------------------------------------------------------------
// txStore — SQLite storage for expense / income / investment transactions.
//
// Takes an object shaped like an expo-sqlite database (execAsync, runAsync,
// getAllAsync, getFirstAsync, prepareAsync, withTransactionAsync) so it can be
// tested against Node's built-in SQLite as well as run on device.
//
// The context keeps its in-memory lists; this module only replaces the old
// "stringify the whole list and rewrite one big key" persistence with
// row-level writes:
//
//   loadAll()                 all lists, newest first
//   applyDiff(type, plan)     write just the rows that changed
//   syncType(type, list)      make the stored rows match `list` exactly
//   importLegacy(lists)       one-time move of the old JSON lists (atomic)
//
// Writes are serialized through a queue so two saves can never interleave.
// ----------------------------------------------------------------------------

import { TX_TYPES, fromRow, toColumns, toPlannedColumns } from './txRows';

const SCHEMA_VERSION = 2;
const JSON_IMPORTED = 'json_imported_v1';
const PLANNED_IMPORTED = 'planned_imported_v1';

const COLUMNS = [
  'id', 'type', 'seq', 'created_at', 'amount', 'amount_in_base', 'currency',
  'category_id', 'sub_category_id', 'account_id', 'note',
  'linked_loan_id', 'linked_transfer_id', 'nature', 'data',
];
const INSERT_SQL = `INSERT INTO transactions (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`;
const UPDATE_SQL = `UPDATE transactions SET created_at = ?, amount = ?, amount_in_base = ?, currency = ?,
  category_id = ?, sub_category_id = ?, account_id = ?, note = ?,
  linked_loan_id = ?, linked_transfer_id = ?, nature = ?, data = ? WHERE id = ?`;

function insertValues(type, seq, tx) {
  const c = toColumns(tx);
  return [
    c.id, type, seq, c.created_at, c.amount, c.amount_in_base, c.currency,
    c.category_id, c.sub_category_id, c.account_id, c.note,
    c.linked_loan_id, c.linked_transfer_id, c.nature, c.data,
  ];
}

function updateValues(tx) {
  const c = toColumns(tx);
  return [
    c.created_at, c.amount, c.amount_in_base, c.currency,
    c.category_id, c.sub_category_id, c.account_id, c.note,
    c.linked_loan_id, c.linked_transfer_id, c.nature, c.data, c.id,
  ];
}

// ---- planned payments (one row each, newest first like transactions) ----
const PLANNED_COLUMNS = [
  'id', 'seq', 'type', 'status', 'due_date', 'amount', 'category_id', 'account_id', 'nature', 'data',
];
const PLANNED_INSERT_SQL = `INSERT INTO planned_payments (${PLANNED_COLUMNS.join(', ')}) VALUES (${PLANNED_COLUMNS.map(() => '?').join(', ')})`;
const PLANNED_UPDATE_SQL = `UPDATE planned_payments SET type = ?, status = ?, due_date = ?, amount = ?,
  category_id = ?, account_id = ?, nature = ?, data = ? WHERE id = ?`;

function plannedInsertValues(seq, item) {
  const c = toPlannedColumns(item);
  return [c.id, seq, c.type, c.status, c.due_date, c.amount, c.category_id, c.account_id, c.nature, c.data];
}

function plannedUpdateValues(item) {
  const c = toPlannedColumns(item);
  return [c.type, c.status, c.due_date, c.amount, c.category_id, c.account_id, c.nature, c.data, c.id];
}

async function plannedInsertBatch(db, items) {
  if (items.length === 0) return;
  const row = await db.getFirstAsync('SELECT COALESCE(MAX(seq), 0) AS m FROM planned_payments');
  const base = Number(row?.m) || 0;
  const n = items.length;
  await runPrepared(db, PLANNED_INSERT_SQL, items.map((item, i) => plannedInsertValues(base + (n - i), item)));
}

async function plannedDeleteIds(db, ids) {
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    await db.runAsync(`DELETE FROM planned_payments WHERE id IN (${chunk.map(() => '?').join(',')})`, chunk);
  }
}

async function maxSeq(db) {
  const row = await db.getFirstAsync('SELECT COALESCE(MAX(seq), 0) AS m FROM transactions');
  return Number(row?.m) || 0;
}

async function runPrepared(db, sql, rows) {
  if (rows.length === 0) return;
  const stmt = await db.prepareAsync(sql);
  try {
    for (const values of rows) await stmt.executeAsync(values);
  } finally {
    await stmt.finalizeAsync();
  }
}

// Insert rows so the first of `txs` ends up with the highest seq (newest).
async function insertBatch(db, type, txs) {
  if (txs.length === 0) return;
  const base = await maxSeq(db);
  const n = txs.length;
  await runPrepared(db, INSERT_SQL, txs.map((tx, i) => insertValues(type, base + (n - i), tx)));
}

async function deleteIds(db, ids) {
  // Chunked: SQLite limits the number of bound variables per statement.
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    await db.runAsync(`DELETE FROM transactions WHERE id IN (${chunk.map(() => '?').join(',')})`, chunk);
  }
}

export async function createTxStore(db) {
  await db.execAsync('PRAGMA journal_mode = WAL;');
  const versionRow = await db.getFirstAsync('PRAGMA user_version');
  let version = Number(versionRow?.user_version) || 0;

  if (version < 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS transactions (
        id                 TEXT PRIMARY KEY NOT NULL,
        type               TEXT NOT NULL,
        seq                INTEGER NOT NULL,
        created_at         TEXT,
        amount             REAL NOT NULL DEFAULT 0,
        amount_in_base     REAL,
        currency           TEXT,
        category_id        TEXT,
        sub_category_id    TEXT,
        account_id         TEXT,
        note               TEXT,
        linked_loan_id     TEXT,
        linked_transfer_id TEXT,
        data               TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_tx_type_seq ON transactions (type, seq DESC);
      CREATE INDEX IF NOT EXISTS idx_tx_created ON transactions (created_at);
      CREATE INDEX IF NOT EXISTS idx_tx_category ON transactions (category_id, sub_category_id);
      CREATE INDEX IF NOT EXISTS idx_tx_account ON transactions (account_id);
      CREATE TABLE IF NOT EXISTS meta (
        key   TEXT PRIMARY KEY NOT NULL,
        value TEXT
      );
    `);
    version = 1;
  }

  // v2: a real `nature` column on transactions (filled from each row's JSON,
  // so existing picks are kept) and a table for planned payments.
  if (version < 2) {
    const cols = await db.getAllAsync('PRAGMA table_info(transactions)');
    // Checked first so a run that stopped part-way can be repeated safely.
    if (!cols.some((c) => c.name === 'nature')) {
      await db.execAsync('ALTER TABLE transactions ADD COLUMN nature TEXT;');
    }
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS idx_tx_nature ON transactions (type, nature);
      CREATE TABLE IF NOT EXISTS planned_payments (
        id          TEXT PRIMARY KEY NOT NULL,
        seq         INTEGER NOT NULL,
        type        TEXT,
        status      TEXT NOT NULL DEFAULT 'pending',
        due_date    TEXT,
        amount      REAL NOT NULL DEFAULT 0,
        category_id TEXT,
        account_id  TEXT,
        nature      TEXT,
        data        TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_planned_status_due ON planned_payments (status, due_date);
    `);
    const withNature = await db.getAllAsync(
      `SELECT id, data FROM transactions WHERE data LIKE '%"nature"%'`,
    );
    await db.withTransactionAsync(async () => {
      for (const row of withNature) {
        let nature = null;
        try { nature = fromRow(row).nature ?? null; } catch { /* leave empty */ }
        if (nature != null) await db.runAsync('UPDATE transactions SET nature = ? WHERE id = ?', nature, row.id);
      }
    });
    version = 2;
  }
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);

  // ---- write queue ----
  let tail = Promise.resolve();
  const enqueue = (fn) => {
    const run = tail.then(fn);
    tail = run.catch(() => {});
    return run;
  };

  async function getMeta(key) {
    const row = await db.getFirstAsync('SELECT value FROM meta WHERE key = ?', key);
    return row ? row.value : null;
  }

  return {
    async loadAll() {
      const rows = await db.getAllAsync('SELECT type, data FROM transactions ORDER BY seq DESC');
      const out = { expense: [], income: [], investment: [] };
      for (const row of rows) {
        if (out[row.type]) out[row.type].push(fromRow(row));
      }
      return out;
    },

    getMeta,

    /** Write only what changed. `plan` comes from txRows.planDiff. */
    applyDiff(type, plan) {
      return enqueue(() => db.withTransactionAsync(async () => {
        await deleteIds(db, plan.deletes);
        await runPrepared(db, UPDATE_SQL, plan.updates.map(updateValues));
        await insertBatch(db, type, plan.inserts);
      }));
    },

    /** Make the stored rows for `type` equal `list` (used to recover after a failed write). */
    syncType(type, list) {
      return enqueue(() => db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM transactions WHERE type = ?', type);
        // An id can only live once in the table, whatever its type.
        await deleteIds(db, list.map((tx) => String(tx.id)));
        await insertBatch(db, type, list);
      }));
    },

    /**
     * One-time import of the old JSON lists. All-or-nothing: the counts are
     * checked before commit and the "imported" flag is written in the same
     * transaction, so a crash can never leave a half-imported database that
     * looks finished.
     */
    importLegacy(lists) {
      // Ids are the primary key, so a repeated id (in or across lists) keeps
      // its first row only.
      const seen = new Set();
      const unique = {};
      for (const type of TX_TYPES) {
        unique[type] = (lists[type] ?? []).filter((tx) => {
          const id = String(tx.id);
          if (seen.has(id)) return false;
          seen.add(id);
          return true;
        });
      }
      return enqueue(() => db.withTransactionAsync(async () => {
        for (const type of TX_TYPES) await insertBatch(db, type, unique[type]);
        for (const type of TX_TYPES) {
          const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM transactions WHERE type = ?', type);
          if (Number(row?.n) !== unique[type].length) {
            throw new Error(`Import check failed for ${type}: expected ${unique[type].length}, stored ${row?.n}`);
          }
        }
        await db.runAsync(
          'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
          JSON_IMPORTED, new Date().toISOString(),
        );
      })).then(() => unique);
    },

    async hasImportedLegacy() {
      return (await getMeta(JSON_IMPORTED)) != null;
    },

    // ---- planned payments ----

    async loadPlanned() {
      const rows = await db.getAllAsync('SELECT data FROM planned_payments ORDER BY seq DESC');
      return rows.map(fromRow);
    },

    /** Write only what changed. `plan` comes from txRows.planDiff. */
    applyPlannedDiff(plan) {
      return enqueue(() => db.withTransactionAsync(async () => {
        await plannedDeleteIds(db, plan.deletes);
        await runPrepared(db, PLANNED_UPDATE_SQL, plan.updates.map(plannedUpdateValues));
        await plannedInsertBatch(db, plan.inserts);
      }));
    },

    /** Make the stored planned payments equal `list` (recovery after a failed write). */
    syncPlanned(list) {
      return enqueue(() => db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM planned_payments');
        await plannedInsertBatch(db, list);
      }));
    },

    /** One-time, all-or-nothing import of the old JSON list. */
    importPlannedLegacy(list) {
      const seen = new Set();
      const unique = list.filter((item) => {
        const id = String(item.id);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      return enqueue(() => db.withTransactionAsync(async () => {
        await plannedInsertBatch(db, unique);
        const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM planned_payments');
        if (Number(row?.n) !== unique.length) {
          throw new Error(`Planned import check failed: expected ${unique.length}, stored ${row?.n}`);
        }
        await db.runAsync(
          'INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)',
          PLANNED_IMPORTED, new Date().toISOString(),
        );
      })).then(() => unique);
    },

    async hasImportedPlanned() {
      return (await getMeta(PLANNED_IMPORTED)) != null;
    },

    async count() {
      const row = await db.getFirstAsync('SELECT COUNT(*) AS n FROM transactions');
      return Number(row?.n) || 0;
    },
  };
}
