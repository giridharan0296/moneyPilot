// Renaming and deleting an open gold chit.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  openChitInstallmentIds,
  renameChitInstallments,
  summarizeOpenChitSchemes,
} from '../lib/goldChit.js';

const pay = (id, schemeId, extra = {}) => ({
  id, subCategoryId: 'gold_chit', chitSchemeId: schemeId, chitSchemeName: 'Old name',
  chitWeightGrams: 1, amount: 7000, ...extra,
});

describe('renameChitInstallments', () => {
  const list = [
    pay('a', 'chit_old'),
    pay('b', 'chit_old'),
    pay('c', 'chit_old', { chitClosedAt: '2026-01-01' }),
    pay('d', 'chit_other', { chitSchemeName: 'Other' }),
    { id: 'e', subCategoryId: 'stocks' },
  ];
  it('renames only the open pay-ins of that chit and keeps its id', () => {
    const out = renameChitInstallments(list, 'chit_old', '  Tanishq 20g ');
    assert.deepEqual(out.map((t) => t.chitSchemeName), ['Tanishq 20g', 'Tanishq 20g', 'Old name', 'Other', undefined]);
    assert.ok(out.every((t, i) => t.chitSchemeId === list[i].chitSchemeId));
    const [scheme] = summarizeOpenChitSchemes(out).filter((s) => s.schemeId === 'chit_old');
    assert.equal(scheme.schemeName, 'Tanishq 20g');
    assert.equal(scheme.installmentCount, 2);
  });
  it('a blank name changes nothing', () => {
    assert.equal(renameChitInstallments(list, 'chit_old', '   '), list);
  });
});

describe('openChitInstallmentIds', () => {
  it('lists only open pay-ins of the chit', () => {
    const list = [pay('a', 'x'), pay('b', 'x', { chitClosedAt: '2026-01-01' }), pay('c', 'y')];
    assert.deepEqual(openChitInstallmentIds(list, 'x'), ['a']);
  });
  it('handles pay-ins saved without a scheme id', () => {
    const list = [pay('a', undefined)];
    assert.deepEqual(openChitInstallmentIds(list, 'chit_unnamed'), ['a']);
    assert.equal(renameChitInstallments(list, 'chit_unnamed', 'Named')[0].chitSchemeName, 'Named');
  });
});
