// Must pay / need / want: lookup order, built-in defaults, summaries and the
// forecast breakdown.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { estimateTypicalLifestyle, projectCashFlow } from '../lib/cashFlow.js';
import {
  isNature,
  natureOfCategory,
  resolveNature,
  seedNature,
  summarizeByNature,
} from '../lib/nature.js';
import { normalizePlanned, transactionFromPlanned } from '../lib/plannedPayments.js';
import { transactionFromRule } from '../lib/recurring.js';
import { DEFAULT_EXPENSE_CATEGORIES } from '../constants.js';

const cats = [
  { id: 'food', subCategories: [{ id: 'food_groceries' }, { id: 'food_restaurant' }, { id: 'food_custom', nature: 'must' }] },
  { id: 'bills', subCategories: [{ id: 'bills_rent' }] },
  { id: 'shopping', subCategories: [] },
  { id: 'mine', nature: 'want', subCategories: [{ id: 'mine_a' }, { id: 'mine_b', nature: 'must' }] },
];

describe('lookup order', () => {
  it('uses built-in defaults for seeded categories and sub-categories', () => {
    assert.equal(natureOfCategory(cats, 'bills'), 'must');
    assert.equal(natureOfCategory(cats, 'shopping'), 'want');
    assert.equal(natureOfCategory(cats, 'food'), 'need');
    assert.equal(natureOfCategory(cats, 'food', 'food_groceries'), 'need');
    assert.equal(natureOfCategory(cats, 'food', 'food_restaurant'), 'want');
  });

  it('prefers your sub-category setting, then your category setting', () => {
    assert.equal(natureOfCategory(cats, 'food', 'food_custom'), 'must');
    assert.equal(natureOfCategory(cats, 'mine'), 'want');
    assert.equal(natureOfCategory(cats, 'mine', 'mine_a'), 'want');
    assert.equal(natureOfCategory(cats, 'mine', 'mine_b'), 'must');
  });

  it("lets a category you set beat a built-in sub-category default", () => {
    const edited = [{ id: 'food', nature: 'must', subCategories: [{ id: 'food_restaurant' }] }];
    assert.equal(natureOfCategory(edited, 'food', 'food_restaurant'), 'must');
  });

  it('falls back to need for unknown categories', () => {
    assert.equal(natureOfCategory(cats, 'nope'), 'need');
    assert.equal(natureOfCategory(null, 'nope'), 'need');
    assert.equal(seedNature('nope'), null);
  });

  it('puts an explicit pick on the item first and a loan EMI as must', () => {
    assert.equal(resolveNature({ categoryId: 'shopping', nature: 'need' }, cats), 'need');
    assert.equal(resolveNature({ categoryId: 'shopping', nature: 'bogus' }, cats), 'want');
    assert.equal(resolveNature({ categoryId: 'shopping', linkedLoanId: 'l1' }, cats), 'must');
    assert.equal(resolveNature({ ruleType: 'loan' }, cats), 'must');
    assert.equal(isNature('must'), true);
    assert.equal(isNature(null), false);
  });
});

describe('summarizeByNature', () => {
  it('splits expenses and ignores empty amounts', () => {
    const totals = summarizeByNature([
      { categoryId: 'bills', amount: 1000 },
      { categoryId: 'food', subCategoryId: 'food_groceries', amount: 300 },
      { categoryId: 'shopping', amount: 200 },
      { categoryId: 'shopping', amount: 0 },
      { categoryId: 'shopping', nature: 'need', amount: 50 },
    ], cats, (t) => t.amount);
    assert.deepEqual(totals, { must: 1000, need: 350, want: 200, total: 1550 });
  });
});

describe('carrying the pick onto booked transactions', () => {
  it('keeps an explicit nature from a recurring rule and a planned payment', () => {
    const rule = { id: 'r', type: 'expense', amount: 5, categoryId: 'shopping', nature: 'need' };
    assert.equal(transactionFromRule(rule, new Date(2026, 0, 5)).nature, 'need');
    assert.equal('nature' in transactionFromRule({ ...rule, nature: null }, new Date(2026, 0, 5)), false);

    const plan = normalizePlanned({
      id: 'p', type: 'expense', amount: 10, categoryId: 'shopping', accountId: 'a',
      dueDate: '2026-03-01', nature: 'must',
    });
    const built = transactionFromPlanned(plan, {
      account: { id: 'a' }, baseCurrency: 'INR', fxRates: {}, today: new Date(2026, 2, 5),
    });
    assert.equal(built.tx.nature, 'must');
  });

  it('drops nature on planned receivables', () => {
    const plan = normalizePlanned({
      id: 'p', type: 'income', amount: 10, categoryId: 'x', accountId: 'a',
      dueDate: '2026-03-01', nature: 'want',
    });
    assert.equal(plan.nature, null);
  });
});

describe('forecast breakdown', () => {
  const today = new Date(2026, 2, 10);
  const rule = (over) => ({
    id: 'r1', type: 'expense', amount: 1000, categoryId: 'bills', frequency: 'monthly',
    startDate: new Date(2026, 2, 12).toISOString(), startDateLocal: '2026-03-12',
    anchorDay: 12, anchorMonth: 2, monthlyMode: 'date', active: true, lastRunDate: null, ...over,
  });

  it('splits dated items by nature and counts EMIs and planned items', () => {
    const { summary, events } = projectCashFlow({
      startBalance: 5000,
      today,
      horizonDays: 20,
      expenseCategories: cats,
      recurringRules: [
        rule(),
        rule({ id: 'r2', categoryId: 'shopping', amount: 400 }),
      ],
      plannedPayments: [
        { id: 'p1', type: 'expense', amount: 250, categoryId: 'food', subCategoryId: 'food_groceries', dueDate: '2026-03-15', status: 'pending' },
      ],
    });
    assert.equal(summary.nature.must, 1000);
    assert.equal(summary.nature.want, 400);
    assert.equal(summary.nature.need, 250);
    assert.equal(summary.nature.mustFixed, 1000);
    assert.ok(events.every((e) => e.nature));
  });

  it('adds typical spend using the share seen in history', () => {
    const { summary } = projectCashFlow({
      startBalance: 0,
      today,
      horizonDays: 10,
      includeTypicalSpend: true,
      typicalExpenseDaily: 100,
      typicalExpenseNatureShare: { must: 0, need: 0.5, want: 0.5 },
      expenseCategories: cats,
    });
    assert.equal(summary.nature.need, 500);
    assert.equal(summary.nature.want, 500);
    assert.equal(summary.nature.mustFixed, 0);
  });

  it('measures the share from leftover expense history', () => {
    const typical = estimateTypicalLifestyle({
      now: today,
      expenseCategories: cats,
      expenses: [
        { id: '1', amount: 300, categoryId: 'bills', createdAt: new Date(2026, 1, 5).toISOString() },
        { id: '2', amount: 100, categoryId: 'shopping', createdAt: new Date(2026, 1, 6).toISOString() },
      ],
    });
    assert.equal(typical.expenseNatureShare.must, 0.75);
    assert.equal(typical.expenseNatureShare.want, 0.25);
  });
});

describe('default category natures', () => {
  const nat = (cat, sub = null) => natureOfCategory(DEFAULT_EXPENSE_CATEGORIES, cat, sub);

  it('insurance premiums are must-pay wherever they are filed', () => {
    for (const sub of ['ins_health', 'ins_term', 'ins_motor', 'ins_home', 'ins_accident']) {
      assert.equal(nat('insurance', sub), 'must', sub);
    }
    assert.equal(nat('bills', 'bills_insurance'), 'must');
    assert.equal(nat('health', 'health_insurance'), 'must');
    assert.equal(nat('transport', 'transport_insurance'), 'must');
    // Travel cover follows the (optional) trip, in both places.
    assert.equal(nat('insurance', 'ins_travel'), 'want');
    assert.equal(nat('travel', 'travel_insurance'), 'want');
  });

  it('gym and fitness classes are the same kind of spend', () => {
    assert.equal(nat('health', 'health_gym'), nat('health', 'health_fitness'));
  });

  it('education: fees must-pay, materials need, optional courses want', () => {
    for (const sub of ['education_school', 'education_college', 'education_tuition', 'education_exam', 'education_loan']) {
      assert.equal(nat('education', sub), 'must', sub);
    }
    for (const sub of ['education_books', 'education_stationery', 'education_supplies', 'education_uniform']) {
      assert.equal(nat('education', sub), 'need', sub);
    }
    for (const sub of ['education_courses', 'education_certification', 'education_software']) {
      assert.equal(nat('education', sub), 'want', sub);
    }
  });

  it('every default category resolves from a built-in default, not the fallback', () => {
    for (const c of DEFAULT_EXPENSE_CATEGORIES) {
      assert.ok(seedNature(c.id), `${c.id} has no built-in nature`);
    }
  });
});
