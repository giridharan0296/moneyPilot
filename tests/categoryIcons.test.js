import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEFAULT_ASSET_CATEGORIES,
  DEFAULT_LIABILITY_CATEGORIES,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_INVESTMENT_CATEGORIES,
  COLOR_PALETTE,
} from '../constants.js';
import { CATEGORY_ICONS, QUICK_ICON_NAMES, categoryGlyph, categoryIconMeta, categoryTint, subCategoryIconSource } from '../lib/categoryIcons.js';

test('every built-in category gets a line icon', () => {
  const all = [
    ...DEFAULT_EXPENSE_CATEGORIES,
    ...DEFAULT_INCOME_CATEGORIES,
    ...DEFAULT_INVESTMENT_CATEGORIES,
    ...DEFAULT_ASSET_CATEGORIES,
    ...DEFAULT_LIABILITY_CATEGORIES,
  ];
  for (const category of all) {
    assert.equal(categoryGlyph(category).kind, 'icon', category.id);
  }
});

test('a built-in category with a changed emoji keeps that emoji', () => {
  assert.deepEqual(categoryGlyph({ id: 'food', label: 'Food', emoji: '🍕' }), { kind: 'emoji', value: '🍕' });
});

test('a picked icon wins over the emoji', () => {
  assert.deepEqual(categoryGlyph({ id: 'x', label: 'Photos', emoji: '📷', icon: 'camera' }), { kind: 'icon', name: 'camera' });
});

test('choosing the built-in emoji explicitly shows the emoji, not the built-in icon', () => {
  assert.deepEqual(categoryGlyph({ id: 'food', label: 'Food', emoji: '🍔', icon: null }), { kind: 'emoji', value: '🍔' });
});

test('no icon or the old placeholder shows the first letter', () => {
  assert.deepEqual(categoryGlyph({ id: 'x', label: 'hobby class', emoji: '📌' }), { kind: 'letter', value: 'H' });
  assert.deepEqual(categoryGlyph({ id: 'x', label: 'Tiffin', emoji: '' }), { kind: 'letter', value: 'T' });
  assert.deepEqual(categoryGlyph({ id: 'x', label: '   ' }), { kind: 'letter', value: '?' });
});

test('the picker has 42 unique icons, each with an app colour and emoji', () => {
  assert.equal(CATEGORY_ICONS.length, 42);
  assert.equal(new Set(CATEGORY_ICONS.map((icon) => icon.name)).size, 42);
  for (const icon of CATEGORY_ICONS) {
    assert.ok(COLOR_PALETTE.includes(icon.color), icon.name);
    assert.ok(icon.emoji, icon.name);
  }
});

test('quick icons all exist in the picker', () => {
  for (const name of QUICK_ICON_NAMES) assert.ok(categoryIconMeta(name), name);
});

test('tint darkens in light mode and lightens in dark mode', () => {
  assert.equal(categoryTint('#808080', false).foreground, '#5a5a5a');
  assert.equal(categoryTint('#808080', true).foreground, '#a6a6a6');
  assert.equal(categoryTint('#808080', false).background, 'rgba(128,128,128,0.12)');
});

test('tint leaves an unreadable colour untouched', () => {
  assert.equal(categoryTint('teal', false).foreground, 'teal');
});

test('a sub-category shows its own emoji or icon in its own colour', () => {
  const parent = { id: 'food', label: 'Food', icon: 'utensils', color: '#f97316' };
  assert.deepEqual(categoryGlyph(subCategoryIconSource(parent, { label: 'Coffee', emoji: '☕', color: '#a16207' })), { kind: 'emoji', value: '☕' });
  assert.equal(subCategoryIconSource(parent, { label: 'Coffee', emoji: '☕' }).color, '#f97316');
  assert.deepEqual(categoryGlyph(subCategoryIconSource(parent, { label: 'Tea', icon: 'coffee' })), { kind: 'icon', name: 'coffee' });
});

test('a sub-category without an icon of its own falls back to its parent', () => {
  const parent = { id: 'food', label: 'Food', icon: 'utensils', color: '#f97316' };
  const source = subCategoryIconSource(parent, { label: 'Tiffin', emoji: '🔖', color: '#6b7280' });
  assert.deepEqual(categoryGlyph(source), { kind: 'icon', name: 'utensils' });
  assert.equal(source.color, '#f97316');
  assert.equal(source.label, 'Tiffin');
});
