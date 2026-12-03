// ----------------------------------------------------------------------------
// importTables.js — turn the raw grid of an imported file (CSV or Excel
// sheet) into the
// { headers, rows } table the importers map. Pure: no React, no I/O.
// ----------------------------------------------------------------------------

import { reshapeWithHeaderRow } from './csv.js';
import { autoMapping, findHeaderRow, getPreset } from './parseBankStatement.js';
import { isTotalsRow, readDirectedAmount, detectNumberFormat } from './importValues.js';

/**
 * Table from a raw grid. The header is found below any preamble (account
 * holder, statement period…) and totals lines at the bottom are left out.
 * Returns { headers, rows, headerRowIdx, firstRowNum, totalsDropped }.
 * `firstRowNum` is the file row number of rows[0] so problems can say
 * "Row 14" and mean row 14 of the file.
 */
export function tableFromRaw(rawRows) {
  const headerRowIdx = findHeaderRow(rawRows);
  if (headerRowIdx < 0) return { headers: [], rows: [], headerRowIdx: -1, firstRowNum: 2, totalsDropped: 0 };
  const { headers, rows } = reshapeWithHeaderRow(rawRows, headerRowIdx);
  // Trailing totals only: a "Total" in the middle is somebody's note, and a
  // row with a real date is a transaction whatever its text says.
  const hasDate = (row) => Object.values(row).some((v) => /^\d{1,4}[-/.]\d{1,2}[-/.]\d{2,4}\b|^\d{1,2}[ -][a-z]{3}/i.test(String(v ?? '').trim()));
  let end = rows.length;
  while (end > 0 && isTotalsRow(Object.values(rows[end - 1])) && !hasDate(rows[end - 1])) end -= 1;
  return {
    headers,
    rows: rows.slice(0, end),
    headerRowIdx,
    firstRowNum: headerRowIdx + 2,
    totalsDropped: rows.length - end,
  };
}

/**
 * The general Transactions importer reads ONE amount column and a Type
 * column. A bank-style table with separate Debit and Credit columns is
 * rewritten so each row has Amount + Type (Expense for
 * money out, Income for money in) — the user then sees and maps those like
 * any other columns. Rows with neither amount keep a blank Amount so they
 * show up as skipped with their reason. Returns null when the table has no
 * Debit/Credit pair (or already has its own Amount column).
 */
export function combineDebitCredit({ headers, rows }) {
  const mapping = autoMapping(headers, getPreset('custom'));
  if (!mapping.debitCol || !mapping.creditCol) return null;
  const lower = headers.map((h) => String(h).trim().toLowerCase());
  if (lower.includes('amount') || lower.includes('type')) return null;
  const format = detectNumberFormat(rows.flatMap((r) => [r[mapping.debitCol], r[mapping.creditCol]]));
  const out = rows.map((r) => {
    const read = readDirectedAmount({ mode: 'debitCredit', debit: r[mapping.debitCol], credit: r[mapping.creditCol] }, { format });
    const next = {};
    for (const h of headers) {
      if (h === mapping.debitCol) {
        // Keep the file's own text when it can't be read, so the row shows
        // up as a problem with the real cell instead of a blank.
        next.Amount = read.amount != null ? read.amount.toFixed(2) : (read.error ? [r[mapping.debitCol], r[mapping.creditCol]].filter((c) => String(c ?? '').trim()).join(' / ') : '');
        next.Type = read.direction === 'debit' ? 'Expense' : read.direction === 'credit' ? 'Income' : '';
      } else if (h !== mapping.creditCol) {
        next[h] = r[h];
      }
    }
    return next;
  });
  const newHeaders = [];
  for (const h of headers) {
    if (h === mapping.debitCol) newHeaders.push('Amount', 'Type');
    else if (h !== mapping.creditCol) newHeaders.push(h);
  }
  return { headers: newHeaders, rows: out, debitCol: mapping.debitCol, creditCol: mapping.creditCol };
}

/** First few non-empty values of each column, for the mapping picker. */
export function sampleValues(rows, headers, count = 3) {
  const out = {};
  for (const h of headers ?? []) {
    const seen = [];
    for (const r of rows ?? []) {
      const v = String(r?.[h] ?? '').trim();
      if (v && !seen.includes(v)) seen.push(v);
      if (seen.length >= count) break;
    }
    out[h] = seen;
  }
  return out;
}

/** Sheets of a workbook that actually have a table to import. */
export function sheetsWithData(sheets) {
  return (sheets ?? [])
    .map((s, index) => ({ ...s, index, dataRows: tableFromRaw(s.rawRows ?? []).rows.length }))
    .filter((s) => s.dataRows > 0);
}
