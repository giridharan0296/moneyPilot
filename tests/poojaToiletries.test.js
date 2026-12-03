// Pooja Items sub-categories and item words for voice entry.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { DEFAULT_EXPENSE_CATEGORIES } from '../constants.js';
import parseVoiceTransaction from '../lib/parseVoiceTransaction.js';

const subIds = (id) => DEFAULT_EXPENSE_CATEGORIES.find((c) => c.id === id).subCategories.map((s) => s.id);

describe('Pooja Items defaults', () => {
  it('is under Events and Household, before Others', () => {
    for (const [cat, sub] of [['events', 'events_pooja'], ['household', 'household_pooja']]) {
      const ids = subIds(cat);
      assert.ok(ids.includes(sub));
      assert.ok(ids.indexOf(sub) < ids.indexOf(`${cat}_other`));
    }
  });
});

describe('voice item words', () => {
  const cats = DEFAULT_EXPENSE_CATEGORIES;
  const parse = (text) => parseVoiceTransaction(text, { categories: cats, accounts: [] });
  it('soap and shampoo go to Household > Toiletries', () => {
    for (const text of ['bought soap 120', 'shampoo 250', 'paid 90 for handwash']) {
      const r = parse(text);
      assert.equal(r.categoryId, 'household', text);
      assert.equal(r.subCategoryId, 'household_toiletries', text);
    }
  });
  it('bathroom cleaning liquids go to Cleaning Supplies', () => {
    const r = parse('toilet cleaner 180');
    assert.equal(r.subCategoryId, 'household_cleaning');
  });
  it('agarbatti and camphor find a Pooja Items sub', () => {
    for (const text of ['agarbatti 50', 'camphor 40 rupees']) {
      const r = parse(text);
      assert.match(r.subCategoryId ?? '', /_pooja$/, text);
    }
  });
  it('a word inside a longer word does not match', () => {
    assert.notEqual(parse('vimal 100').subCategoryId, 'household_cleaning');
  });
});
