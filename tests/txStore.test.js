import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { createTxStore } from '../lib/txStore.js';
import { planDiff, isEmptyPlan, toColumns } from '../lib/txRows.js';

// Wraps Node's built-in SQLite in the slice of the expo-sqlite API that
// txStore uses, so the real SQL runs here without a device.
let DatabaseSync = null;
try {
  ({ DatabaseSync } = await import('node:sqlite'));
} catch {
  DatabaseSync = null;
}

function args(rest) {
  return rest.length === 1 && Array.isArray(rest[0]) ? rest[0] : rest;
}

function openMemoryDb() {
  const raw = new DatabaseSync(':memory:');
  let inTx = false;
  return {
    async execAsync(sql) { raw.exec(sql); },
    async runAsync(sql, ...rest) { raw.prepare(sql).run(...args(rest)); },
    async getAllAsync(sql, ...rest) { return raw.prepare(sql).all(...args(rest)); },
    async getFirstAsync(sql, ...rest) { return raw.prepare(sql).get(...args(rest)) ?? null; },
    async prepareAsync(sql) {
      const stmt = raw.prepare(sql);
      return {
        async executeAsync(values) { stmt.run(...values); },
        async finalizeAsync() {},
      };
    },
    async withTransactionAsync(fn) {
      if (inTx) throw new Error('nested transaction');
      raw.exec('BEGIN');
      inTx = true;
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        inTx = false;
      }
    },
    raw,
  };
}

const tx = (id, extra = {}) => ({
  id, amount: 100, categoryId: 'food', subCategoryId: null, accountId: 'acc1',
  createdAt: '2026-01-02T10:00:00.000Z', tags: [], ...extra,
});

describe('planDiff', () => {
  it('finds inserts, updates and deletes by identity', () => {
    const a = tx('a'); const b = tx('b'); const c = tx('c');
    const b2 = { ...b, amount: 5 };
    const d = tx('d');
    const plan = planDiff([a, b, c], [d, a, b2]);
    assert.deepEqual(plan.inserts.map((t) => t.id), ['d']);
    assert.deepEqual(plan.updates.map((t) => t.id), ['b']);
    assert.deepEqual(plan.deletes, ['c']);
  });

  it('is empty when nothing changed and ignores duplicate ids', () => {
    const a = tx('a');
    assert.equal(isEmptyPlan(planDiff([a], [a])), true);
    assert.equal(planDiff([], [a, a]).inserts.length, 1);
  });

  it('maps columns and keeps the full object in data', () => {
    const t = tx('x', { amount: '12.5', note: 'hi', payslipTds: 3 });
    const c = toColumns(t);
    assert.equal(c.amount, 12.5);
    assert.equal(c.note, 'hi');
    assert.deepEqual(JSON.parse(c.data), t);
  });
});

describe('txStore', { skip: DatabaseSync ? false : 'node:sqlite not available' }, () => {
  it('keeps newest-first order across inserts', async () => {
    const store = await createTxStore(openMemoryDb());
    const first = tx('1'); const second = tx('2');
    await store.applyDiff('expense', planDiff([], [first]));
    await store.applyDiff('expense', planDiff([first], [second, first]));
    const { expense } = await store.loadAll();
    assert.deepEqual(expense.map((t) => t.id), ['2', '1']);
  });

  it('writes only changes: update and delete', async () => {
    const store = await createTxStore(openMemoryDb());
    const a = tx('a'); const b = tx('b');
    await store.applyDiff('income', planDiff([], [b, a]));
    const a2 = { ...a, amount: 999, note: 'edited' };
    await store.applyDiff('income', planDiff([b, a], [a2]));
    const { income } = await store.loadAll();
    assert.deepEqual(income, [a2]);
  });

  it('round-trips every field, including ones with no column', async () => {
    const store = await createTxStore(openMemoryDb());
    const t = tx('g', {
      chitSchemeId: 's1', chitWeightGrams: 1.25, tags: ['a', 'b'],
      voiceNote: { file: 'x.m4a', duration: 3 }, payslipTds: 10,
    });
    await store.applyDiff('investment', planDiff([], [t]));
    assert.deepEqual((await store.loadAll()).investment, [t]);
  });

  it('keeps nature and the planned-payment link, and lets an edit clear nature', async () => {
    const store = await createTxStore(openMemoryDb());
    const booked = tx('plan_p1', { nature: 'must', plannedPaymentId: 'p1' });
    await store.applyDiff('expense', planDiff([], [booked]));
    assert.deepEqual((await store.loadAll()).expense, [booked]);

    const cleared = { ...booked, nature: null };
    await store.applyDiff('expense', planDiff([booked], [cleared]));
    const [stored] = (await store.loadAll()).expense;
    assert.equal(stored.nature, null);
    assert.equal(stored.plannedPaymentId, 'p1');

    // Undoing "mark done" deletes the booked row by its id.
    await store.applyDiff('expense', planDiff([cleared], []));
    assert.deepEqual((await store.loadAll()).expense, []);
  });

  it('imports legacy lists once, atomically, keeping order and dropping repeated ids', async () => {
    const db = openMemoryDb();
    const store = await createTxStore(db);
    assert.equal(await store.hasImportedLegacy(), false);
    const unique = await store.importLegacy({
      expense: [tx('e1'), tx('e2'), tx('e1')],
      income: [tx('i1'), tx('e2')],
      investment: [],
    });
    assert.equal(unique.expense.length, 2);
    assert.equal(unique.income.length, 1);
    assert.equal(await store.hasImportedLegacy(), true);
    const all = await store.loadAll();
    assert.deepEqual(all.expense.map((t) => t.id), ['e1', 'e2']);
    assert.deepEqual(all.income.map((t) => t.id), ['i1']);
  });

  it('rolls back a failed import and does not mark it done', async () => {
    const db = openMemoryDb();
    const store = await createTxStore(db);
    const bad = { ...tx('bad'), id: undefined }; // String(undefined) is fine; break JSON instead
    bad.self = bad; // circular -> JSON.stringify throws
    await assert.rejects(store.importLegacy({ expense: [tx('ok'), bad], income: [], investment: [] }));
    assert.equal(await store.count(), 0);
    assert.equal(await store.hasImportedLegacy(), false);
  });

  it('syncType rewrites one type to match the list exactly', async () => {
    const store = await createTxStore(openMemoryDb());
    await store.applyDiff('expense', planDiff([], [tx('a'), tx('b')]));
    await store.applyDiff('income', planDiff([], [tx('i')]));
    await store.syncType('expense', [tx('c')]);
    const all = await store.loadAll();
    assert.deepEqual(all.expense.map((t) => t.id), ['c']);
    assert.deepEqual(all.income.map((t) => t.id), ['i']);
  });

  it('handles large deletes beyond the bound-variable chunk size', async () => {
    const store = await createTxStore(openMemoryDb());
    const rows = Array.from({ length: 1200 }, (_, i) => tx(`r${i}`));
    await store.applyDiff('expense', planDiff([], rows));
    assert.equal(await store.count(), 1200);
    await store.applyDiff('expense', planDiff(rows, []));
    assert.equal(await store.count(), 0);
  });
});

const plan = (id, extra = {}) => ({
  id, type: 'expense', amount: 500, categoryId: 'bills', accountId: 'acc1',
  dueDate: '2026-03-15', status: 'pending', nature: null, note: '', ...extra,
});

describe('nature column', { skip: DatabaseSync ? false : 'node:sqlite not available' }, () => {
  it('stores the pick in a queryable column and updates it on edit', async () => {
    const db = openMemoryDb();
    const store = await createTxStore(db);
    const a = tx('a', { nature: 'want' });
    const b = tx('b');
    await store.applyDiff('expense', planDiff([], [a, b]));
    const nature = (id) => db.raw.prepare('SELECT nature FROM transactions WHERE id = ?').get(id).nature;
    assert.equal(nature('a'), 'want');
    assert.equal(nature('b'), null);

    const edited = { ...a, nature: 'must' };
    await store.applyDiff('expense', planDiff([a, b], [edited, b]));
    assert.equal(nature('a'), 'must');
    const cleared = { ...edited, nature: null };
    await store.applyDiff('expense', planDiff([edited, b], [cleared, b]));
    assert.equal(nature('a'), null);
  });

  it('upgrades an existing v1 database and keeps earlier picks', async () => {
    const db = openMemoryDb();
    // The v1 layout exactly as shipped: no nature column, no planned table.
    db.raw.exec(`
      CREATE TABLE transactions (
        id TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, seq INTEGER NOT NULL,
        created_at TEXT, amount REAL NOT NULL DEFAULT 0, amount_in_base REAL, currency TEXT,
        category_id TEXT, sub_category_id TEXT, account_id TEXT, note TEXT,
        linked_loan_id TEXT, linked_transfer_id TEXT, data TEXT NOT NULL
      );
      CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT);
      PRAGMA user_version = 1;
    `);
    const insert = db.raw.prepare('INSERT INTO transactions (id, type, seq, amount, data) VALUES (?, ?, ?, ?, ?)');
    insert.run('old1', 'expense', 1, 10, JSON.stringify(tx('old1', { nature: 'must' })));
    insert.run('old2', 'expense', 2, 20, JSON.stringify(tx('old2')));

    const store = await createTxStore(db);
    const rows = db.raw.prepare('SELECT id, nature FROM transactions ORDER BY id').all();
    assert.deepEqual(rows.map((r) => [r.id, r.nature]), [['old1', 'must'], ['old2', null]]);
    assert.equal((await store.loadAll()).expense.length, 2);
    assert.equal(db.raw.prepare('PRAGMA user_version').get().user_version, 2);
    assert.deepEqual(await store.loadPlanned(), []);
    // Opening it again must not try to add the column twice.
    await createTxStore(db);
  });
});

describe('planned payments table', { skip: DatabaseSync ? false : 'node:sqlite not available' }, () => {
  it('keeps newest first and round-trips the full item', async () => {
    const store = await createTxStore(openMemoryDb());
    const a = plan('a', { nature: 'must', note: 'rent' });
    const b = plan('b', { type: 'income' });
    await store.applyPlannedDiff(planDiff([], [b, a]));
    assert.deepEqual(await store.loadPlanned(), [b, a]);
    const c = plan('c');
    await store.applyPlannedDiff(planDiff([b, a], [c, b, a]));
    assert.deepEqual((await store.loadPlanned()).map((p) => p.id), ['c', 'b', 'a']);
  });

  it('writes updates and deletes, and exposes columns for querying', async () => {
    const db = openMemoryDb();
    const store = await createTxStore(db);
    const a = plan('a');
    const b = plan('b');
    await store.applyPlannedDiff(planDiff([], [a, b]));
    const done = { ...a, status: 'done', transactionId: 'plan_a' };
    await store.applyPlannedDiff(planDiff([a, b], [done]));
    assert.deepEqual(await store.loadPlanned(), [done]);
    const row = db.raw.prepare('SELECT status, due_date, amount FROM planned_payments WHERE id = ?').get('a');
    assert.deepEqual({ ...row }, { status: 'done', due_date: '2026-03-15', amount: 500 });
  });

  it('syncPlanned rewrites the table to match the list', async () => {
    const store = await createTxStore(openMemoryDb());
    await store.applyPlannedDiff(planDiff([], [plan('a'), plan('b')]));
    await store.syncPlanned([plan('z')]);
    assert.deepEqual((await store.loadPlanned()).map((p) => p.id), ['z']);
  });

  it('imports the old JSON list once, dropping repeated ids, and marks it done', async () => {
    const store = await createTxStore(openMemoryDb());
    assert.equal(await store.hasImportedPlanned(), false);
    await store.importPlannedLegacy([plan('a'), plan('b'), plan('a')]);
    assert.equal(await store.hasImportedPlanned(), true);
    assert.deepEqual((await store.loadPlanned()).map((p) => p.id), ['a', 'b']);
  });

  it('rolls back a failed import and does not mark it done', async () => {
    const db = openMemoryDb();
    const store = await createTxStore(db);
    const bad = { id: 'x', get dueDate() { throw new Error('boom'); } };
    await assert.rejects(store.importPlannedLegacy([plan('a'), bad]));
    assert.equal(await store.hasImportedPlanned(), false);
    assert.deepEqual(await store.loadPlanned(), []);
  });
});
