// Regression tests for bugs fixed in the November 2026 pass (see TASKS.md).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { STORAGE_KEYS } from '../constants.js';
import { buildActivityTimeline } from '../lib/activityTimeline.js';
import searchTransactions from '../lib/searchTransactions.js';

const root = path.resolve(import.meta.dirname, '..');

function sourceFiles(dir) {
  return fs.readdirSync(path.join(root, dir)).filter((f) => f.endsWith('.js')).map((f) => path.join(root, dir, f));
}

describe('icon registry', () => {
  const registry = fs.readFileSync(path.join(root, 'components/AppIcon.js'), 'utf8');
  const names = new Set([...registry.matchAll(/^  ['"]?([a-z0-9-]+)['"]?: \(p\)/gm)].map((m) => m[1]));

  it('has the wealth icon and the tab icons that were once deleted by mistake', () => {
    for (const n of ['wealth', 'home', 'coins', 'wallet', 'credit-card', 'layout-grid', 'settings', 'search', 'target', 'gem']) {
      assert.ok(names.has(n), `missing icon: ${n}`);
    }
  });

  it('has the custom Plan icons (budget, goal, repeating, one-off)', () => {
    for (const n of ['budget', 'goal', 'calendar-repeat', 'calendar-pin', 'loan']) {
      assert.ok(names.has(n), `missing icon: ${n}`);
    }
  });

  it('every icon named by a Needs-you action exists', () => {
    const src = fs.readFileSync(path.join(root, 'lib/nextActions.js'), 'utf8');
    for (const [, n] of src.matchAll(/icon: '([a-z0-9-]+)'/g)) {
      assert.ok(names.has(n), `missing icon: ${n}`);
    }
  });

  it('every empty-state illustration named by a screen is drawn', () => {
    const ill = fs.readFileSync(path.join(root, 'components/EmptyIllustration.js'), 'utf8');
    const kinds = new Set(JSON.parse(ill.match(/ILLUSTRATIONS = (\[[^\]]*\])/)[1].replace(/'/g, '"')));
    for (const file of [...sourceFiles('screens'), ...sourceFiles('components')]) {
      const src = fs.readFileSync(file, 'utf8');
      for (const [, k] of src.matchAll(/<EmptyIllustration kind="([a-z]+)"/g)) assert.ok(kinds.has(k), `${path.basename(file)}: no drawing for ${k}`);
      for (const [, k] of src.matchAll(/illustration="([a-z]+)"/g)) assert.ok(kinds.has(k), `${path.basename(file)}: no drawing for ${k}`);
    }
  });

  it('has no duplicate icon names', () => {
    const all = [...registry.matchAll(/^  ['"]?([a-z0-9-]+)['"]?: \(p\)/gm)].map((m) => m[1]);
    assert.equal(all.length, new Set(all).size);
  });

  it('every icon named in the app exists', () => {
    // These two literals are not AppIcon names (checked by hand).
    const allowed = new Set(['folder', 'edit']);
    const used = new Map();
    const files = [...sourceFiles('screens'), ...sourceFiles('components'), path.join(root, 'App.js')]
      .filter((f) => !f.endsWith('AppIcon.js'));
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const m of src.matchAll(/(?:\bname=|\bicon:\s*|\bhdr\(|\btabIcon\(|\bicon=)\s*\{?['"]([a-z0-9-]+)['"]/g)) {
        if (!used.has(m[1])) used.set(m[1], path.basename(f));
      }
    }
    const unknown = [...used].filter(([n]) => !names.has(n) && !allowed.has(n));
    assert.deepEqual(unknown, []);
  });

  it('the old piggy-bank name is no longer used', () => {
    const app = fs.readFileSync(path.join(root, 'App.js'), 'utf8');
    assert.ok(!app.includes('piggy-bank'));
  });
});

describe('Find searches transfers and loans', () => {
  const accounts = [{ id: 'a1', label: 'Bank', currency: 'INR' }, { id: 'a2', label: 'Wallet', currency: 'INR' }];
  const items = buildActivityTimeline({
    expenses: [{ id: 'e1', amount: 100, accountId: 'a1', createdAt: '2026-11-01T09:00:00.000Z', note: 'lunch' }],
    transfers: [{ id: 't1', kind: 'internal_transfer', amount: 500, accountId: 'a1', targetAccountId: 'a2', createdAt: '2026-11-02T09:00:00.000Z', note: 'to wallet' }],
    accounts,
    categories: { expense: [], income: [], investment: [] },
    baseCurrency: 'INR',
  });

  it('a transfer is found when all types are selected', () => {
    const all = searchTransactions({ query: 'wallet', types: ['expense', 'income', 'investment', 'transfer', 'loan'], items });
    assert.ok(all.some((r) => r.type === 'transfer'));
  });

  it('the old three-type default would have hidden it', () => {
    const old = searchTransactions({ query: 'wallet', types: ['expense', 'income', 'investment'], items });
    assert.ok(!old.some((r) => r.type === 'transfer'));
  });
});

describe('onboarding storage keys', () => {
  it('wizard keys exist and every key is unique', () => {
    assert.ok(STORAGE_KEYS.setup_wizard_pending);
    assert.ok(STORAGE_KEYS.setup_wizard_done);
    const values = Object.values(STORAGE_KEYS);
    assert.equal(values.length, new Set(values).size);
  });
});

describe('import screen render loop', () => {
  it('headers and rows fall back to one shared empty array, not a new [] each render', () => {
    // A fresh [] changed the deps of the effect that clears edits on every
    // render, so opening Import transactions crashed with "Maximum update depth".
    const src = fs.readFileSync(path.join(root, 'screens/ImportTransactionsScreen.js'), 'utf8');
    assert.match(src, /const headers = currentSheet\?\.headers \?\? NO_ITEMS;/);
    assert.match(src, /const rows\s+= currentSheet\?\.rows \?\? NO_ITEMS;/);
  });
});
