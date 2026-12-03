// ----------------------------------------------------------------------------
// importColumns.js — guess which column of an imported file holds what, from
// the header names. Used by screens/ImportTransactionsScreen.js. Pure.
// ----------------------------------------------------------------------------

export function tokensOf(header) {
  return String(header ?? '')
    // split camelCase → 'subCategory' → 'sub Category'
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

export function autoDetectMapping(headers) {
  const parsed = (headers ?? []).map((h) => ({ raw: h, tokens: tokensOf(h) }));
  const find = (patterns, { excludeTokens = [] } = {}) => {
    for (const p of patterns) {
      const idx = parsed.findIndex((h) => {
        if (excludeTokens.some((x) => h.tokens.includes(x))) return false;
        // Pattern like 'sub category' matches when both tokens appear.
        const patternTokens = tokensOf(p);
        return patternTokens.every((t) => h.tokens.includes(t));
      });
      if (idx >= 0) return parsed[idx].raw;
    }
    return null;
  };
  return {
    dateCol:        find(['date', 'time', 'when']),
    amountCol:      find(['amount', 'value', 'sum', 'debit', 'credit', 'price']),
    // 'income expense' catches "Income/Expense" (Money Manager and similar
    // apps), whose cells are Expense / Income / Transfer-Out.
    typeCol:        find(['type', 'transaction type', 'transactiontype', 'txn type', 'entry type', 'income expense', 'dr cr', 'cr dr', 'debit credit', 'kind', 'direction']),
    // Exclude any header containing `sub` so 'Sub-Category' can't win the
    // categoryCol slot before subCategoryCol gets a chance.
    categoryCol:    find(['category'], { excludeTokens: ['sub', 'type'] }),
    subCategoryCol: find(['sub category', 'subcategory', 'subtype', 'subtag']),
    accountCol:     find(['account', 'wallet', 'source']),
    noteCol:        find(['note', 'description', 'narration', 'memo', 'remark']),
    tagsCol:        find(['tags', 'labels']),
    currencyCol:    find(['currency', 'ccy']),
    rateCol:        find(['rate', 'fx rate', 'exchange rate']),
    // Transfer-only — excludeTokens keeps "From"/"To" from stealing each
    // other's header so e.g. "From Account" and "To Account" both resolve.
    fromAccountCol: find(['from account', 'from', 'source account'], { excludeTokens: ['to'] }),
    toAccountCol:   find(['to account', 'to', 'target account', 'destination account', 'destination'], { excludeTokens: ['from'] }),
  };
}

/**
 * Which column holds the account a transfer row goes INTO, in a file whose
 * Type column mixes transfers with other rows. A "To account" column wins.
 * Without one, apps like Money Manager put the destination account in the
 * Category column (a transfer has no category), so use that.
 */
export function transferToColumn(detected) {
  if (detected?.toAccountCol) return detected.toAccountCol;
  if (detected?.typeCol && detected?.categoryCol) return detected.categoryCol;
  return null;
}
