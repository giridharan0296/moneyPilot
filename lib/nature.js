// ----------------------------------------------------------------------------
// nature — the "must pay / need / want" nature of an expense.
//
// Resolved when read, never written onto old data:
//   transaction.nature          (your pick on that one entry)
//   → sub-category.nature       (your default for the sub-category)
//   → category.nature           (your default for the category)
//   → built-in default for the sub-category, then for the category
//   → 'need'
// So changing a category default reclassifies history, and categories you have
// never touched still get a sensible answer without a migration.
// Only expenses have a nature.
// ----------------------------------------------------------------------------

export const NATURES = [
  { id: 'must', label: 'Must pay', short: 'Must', color: '#dc2626', hint: 'Fixed obligations: rent, EMIs, premiums, bills' },
  { id: 'need', label: 'Need',     short: 'Need', color: '#d97706', hint: 'Essentials: groceries, transport, medicines' },
  { id: 'want', label: 'Want',     short: 'Want', color: '#7c3aed', hint: 'Optional: dining out, shopping, trips' },
];

export const DEFAULT_NATURE = 'need';

// Theme colours for a nature: emerald Must pay, blue Need, gold Want.
export function natureTint(id, colors) {
  if (id === 'must') return { foreground: colors.accent.primary, background: colors.accent.primarySoft };
  if (id === 'want') return { foreground: colors.accent.gold, background: colors.accent.goldSoft };
  return { foreground: colors.accent.transfer, background: colors.state.infoSurface };
}

export function isNature(value) {
  return NATURES.some((n) => n.id === value);
}

export function natureMeta(id) {
  return NATURES.find((n) => n.id === id) ?? NATURES.find((n) => n.id === DEFAULT_NATURE);
}

// Built-in defaults for the seeded expense categories (constants.js).
const CATEGORY_SEED = {
  bills: 'must',
  utilities: 'must',
  // Premiums are fixed obligations, same as insurance under Bills, Healthcare
  // and Transport. (This category had no default, so it fell back to Need.)
  insurance: 'must',
  education: 'must',
  family_support: 'must',
  food: 'need',
  transport: 'need',
  health: 'need',
  household: 'need',
  personal_care: 'need',
  pets: 'need',
  other: 'need',
  shopping: 'want',
  fun: 'want',
  travel: 'want',
  gifts: 'want',
  events: 'want',
};

// Sub-categories that differ from their parent's default.
const SUB_SEED = {
  food_restaurant: 'want',
  food_delivery: 'want',
  food_coffee: 'want',
  food_street: 'want',
  food_snacks: 'want',
  food_bakery: 'want',
  food_fastfood: 'want',
  food_alcohol: 'want',
  food_dessert: 'want',
  food_party: 'want',
  transport_insurance: 'must',
  health_insurance: 'must',
  health_gym: 'want',
  // Same kind of spend as the gym.
  health_fitness: 'want',
  health_wellness: 'want',
  health_supplements: 'want',
  household_decor: 'want',
  personal_care_salon: 'want',
  personal_care_cosmetics: 'want',
  personal_care_spa: 'want',
  personal_care_skincare: 'want',
  pets_accessories: 'want',
  pets_grooming: 'want',
  pets_boarding: 'want',
  bills_subscription: 'want',
  utilities_dth: 'want',
  other_donation: 'want',
  // Travel cover goes with an optional trip, as under Travel.
  ins_travel: 'want',
  // Education: fees and loan payments stay Must pay (the category default).
  // Materials are essential but the amount varies; courses you choose are optional.
  education_books: 'need',
  education_stationery: 'need',
  education_supplies: 'need',
  education_uniform: 'need',
  education_courses: 'want',
  education_certification: 'want',
  education_software: 'want',
  other_fees: 'must',
  other_legal: 'must',
  other_tax: 'must',
};

export function seedNature(categoryId, subCategoryId = null) {
  if (subCategoryId && SUB_SEED[subCategoryId]) return SUB_SEED[subCategoryId];
  return CATEGORY_SEED[categoryId] ?? null;
}

/**
 * Nature of a category / sub-category pair, from the stored categories.
 * `categories` is the expense category list (settings.categories.expense).
 */
export function natureOfCategory(categories, categoryId, subCategoryId = null) {
  const category = (categories ?? []).find((c) => c?.id === categoryId);
  const sub = subCategoryId
    ? (category?.subCategories ?? []).find((s) => s?.id === subCategoryId)
    : null;
  if (isNature(sub?.nature)) return sub.nature;
  if (isNature(category?.nature)) return category.nature;
  // A built-in sub-category default only applies when the user has not given
  // the sub-category's parent its own default.
  return seedNature(categoryId, subCategoryId) ?? DEFAULT_NATURE;
}

/**
 * Nature of anything with categoryId / subCategoryId / nature: a transaction,
 * recurring rule or planned payment. A loan EMI is always a must-pay.
 */
export function resolveNature(item, categories) {
  if (!item) return DEFAULT_NATURE;
  if (isNature(item.nature)) return item.nature;
  if (item.linkedLoanId || item.source === 'loan' || item.ruleType === 'loan') return 'must';
  return natureOfCategory(categories, item.categoryId, item.subCategoryId);
}

/**
 * Split a list of expenses into must / need / want totals. `amountOf` defaults
 * to the base-currency amount.
 */
export function summarizeByNature(items, categories, amountOf = defaultAmount) {
  const totals = { must: 0, need: 0, want: 0, total: 0 };
  for (const item of items ?? []) {
    // Refunds are negative and net off their own type of spending.
    const amount = Number(amountOf(item)) || 0;
    if (amount === 0) continue;
    totals[resolveNature(item, categories)] += amount;
  }
  for (const key of ['must', 'need', 'want']) totals[key] = Math.max(0, totals[key]);
  totals.total = totals.must + totals.need + totals.want;
  return totals;
}

function defaultAmount(item) {
  const base = Number(item?.amountInBase);
  return Number.isFinite(base) && base !== 0 ? base : item?.amount;
}
