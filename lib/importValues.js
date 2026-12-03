// ----------------------------------------------------------------------------
// importValues.js — strict reading of the numbers, dates and file types that
// come out of an imported file. Pure: no React, no I/O.
//
// The app is about money, so these helpers never guess silently:
//   * parseAmount returns { value, error } — text it can't read is an error
//     with a plain reason, never 0.
//   * a decimal comma ("1.234,56") is only accepted when the whole column is
//     clearly European (detectNumberFormat); in an Indian file "12,50" is a
//     problem to look at, not twelve and a half.
//   * checkImportDate flags dates in the future instead of letting them pass.
//
// lib/csv.js#toNumber stays as the lenient reader for places that only need
// "a number or NaN" (holdings prices, tradebook quantities).
// ----------------------------------------------------------------------------

import { roundMoney } from './currency';

// Anything above this is almost certainly a mis-read (an account number in
// the amount column, or a date serial glued to an amount).
export const MAX_IMPORT_AMOUNT = 1e11;

const SPACES = /[\s   ]+/g;
const CURRENCY_WORDS = /\b(?:rs|inr|usd|eur|gbp|aed|sgd|aud|cad)\b\.?/gi;
const CURRENCY_SIGNS = /[₹$€£¥]/g;
// Cells that mean "nothing here". Words like "N/A" are NOT included: they
// are reported, because a bank never writes them in an unused column.
const PLACEHOLDER = /^(?:-+|—+|–+)$/;

// Indian (1,23,456.78) or western (1,234,567.89) grouping, optional decimals.
const STD_GROUPED = /^(?:\d{1,3}(?:,\d{2})*,\d{3}|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/;
const STD_PLAIN = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
// European: 1.234.567,89 / 1 234,56 (spaces removed before this) / 12,50.
const EU_GROUPED = /^\d{1,3}(?:\.\d{3})+(?:,\d+)?$/;
const EU_PLAIN = /^(?:\d+(?:,\d*)?|,\d+)$/;
const SCIENTIFIC = /^\d+(?:\.\d+)?e[+-]?\d+$/i;

/**
 * Decide how a whole column writes its numbers.
 * 'eu' only when at least one value can ONLY be European (a decimal comma
 * like "12,50" or "1.234,56") and none can only be standard ("1,234.56",
 * "99.5"). Everything else is 'std' — the Indian/English default.
 */
export function detectNumberFormat(values) {
  let eu = 0;
  let std = 0;
  for (const v of values ?? []) {
    if (typeof v === 'number') continue;
    const s = stripDecorations(String(v ?? '')).body;
    if (!s) continue;
    if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s) || /^\d+,\d{1,2}$/.test(s)) eu += 1;
    else if (/,\d{3}\.\d+$/.test(s) || /^\d+\.\d{1,2}$/.test(s)) std += 1;
  }
  return eu > 0 && std === 0 ? 'eu' : 'std';
}

// Pull the sign markers, currency and spaces off a cell. Returns the bare
// digits-and-separators `body` and whether any marker said "negative".
function stripDecorations(text) {
  let s = String(text ?? '').replace(SPACES, ' ').trim();
  let negative = false;
  let marker = null;

  // "1,200.00 Dr" / "1,200.00Cr" / "Dr 1,200.00"
  let m = /^(.*\d\)?)\s*(dr|cr)\.?$/i.exec(s);
  if (m) {
    marker = m[2].toLowerCase();
    s = m[1].trim();
  } else if ((m = /^(dr|cr)\.?\s+(.*)$/i.exec(s))) {
    marker = m[1].toLowerCase();
    s = m[2].trim();
  }
  if (marker === 'dr') negative = true;

  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1).trim();
  }
  // Currency first, so "₹-500" and "-₹500" both leave a leading minus.
  s = s.replace(CURRENCY_WORDS, '').replace(CURRENCY_SIGNS, '').trim();
  if (/^[-−]/.test(s)) {
    negative = true;
    s = s.replace(/^[-−]+\s*/, '');
  } else if (/^\+/.test(s)) {
    s = s.slice(1).trim();
  }
  if (/[-−]$/.test(s)) {
    negative = true;
    s = s.replace(/\s*[-−]+$/, '');
  }
  // Inner spaces are grouping ("1 234,56", "₹ 500").
  const body = s.replace(/\s+/g, '');
  return { body, negative, marker };
}

/**
 * Read one amount cell.
 * @param {string|number} raw
 * @param {{ format?: 'std'|'eu' }} [opts]
 * @returns {{ value: number|null, error: string|null, blank: boolean, marker: 'dr'|'cr'|null }}
 *   value is signed (Dr, minus, brackets → negative) and NOT rounded; round
 *   once with roundMoney when the record is built.
 */
export function parseAmount(raw, { format = 'std' } = {}) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return fail(raw, 'is not a number');
    if (Math.abs(raw) > MAX_IMPORT_AMOUNT) return fail(raw, 'is too large to be an amount');
    return { value: raw, error: null, blank: false, marker: null };
  }
  const text = String(raw ?? '').replace(SPACES, ' ').trim();
  if (!text || PLACEHOLDER.test(text)) return { value: null, error: null, blank: true, marker: null };

  const { body, negative, marker } = stripDecorations(text);
  if (!body) return fail(text, 'has no digits');
  if (!/\d/.test(body)) return fail(text, 'has no digits');

  let n = NaN;
  if (SCIENTIFIC.test(body)) {
    n = Number(body);
  } else if (format === 'eu') {
    if (EU_GROUPED.test(body) || EU_PLAIN.test(body)) n = Number(body.replace(/\./g, '').replace(',', '.'));
  } else if (STD_GROUPED.test(body) || STD_PLAIN.test(body)) {
    n = Number(body.replace(/,/g, ''));
  } else if (/^\d+,\d{1,2}$/.test(body) || EU_GROUPED.test(body)) {
    return fail(text, 'uses a decimal comma, but the rest of the file does not');
  }
  if (!Number.isFinite(n)) return fail(text, 'is not a number');
  if (Math.abs(n) > MAX_IMPORT_AMOUNT) return fail(text, 'is too large to be an amount');
  const value = negative && n !== 0 ? -n : n;
  return { value, error: null, blank: false, marker };
}

function fail(raw, why) {
  return { value: null, error: `"${String(raw)}" ${why}`, blank: false, marker: null };
}

/**
 * One transaction amount from the three common layouts:
 *   - one signed column (mode 'signed')
 *   - separate Debit and Credit columns (mode 'debitCredit')
 *   - an Amount column plus a Dr/Cr column (mode 'indicator')
 * Returns { amount (positive, 2 dp), direction: 'debit'|'credit', error, blank, both }.
 */
export function readDirectedAmount({ mode, amount, debit, credit, indicator }, { format = 'std' } = {}) {
  if (mode === 'debitCredit') {
    const d = parseAmount(debit, { format });
    const c = parseAmount(credit, { format });
    const err = d.error ?? c.error;
    if (err) return { amount: null, direction: null, error: `The amount ${err}.`, blank: false };
    const dv = d.blank ? 0 : Math.abs(d.value);
    const cv = c.blank ? 0 : Math.abs(c.value);
    if (dv === 0 && cv === 0) return { amount: null, direction: null, error: null, blank: true };
    if (dv > 0 && cv > 0) return { amount: null, direction: null, error: 'Both Debit and Credit are filled in, so the direction is unclear.', blank: false, both: true };
    // A negative number in the Credit column is money going out (some banks
    // print reversals that way), and the other way round.
    if (dv > 0) return { amount: roundMoney(dv), direction: d.value < 0 ? 'credit' : 'debit', error: null, blank: false };
    return { amount: roundMoney(cv), direction: c.value < 0 ? 'debit' : 'credit', error: null, blank: false };
  }
  const a = parseAmount(amount, { format });
  if (a.error) return { amount: null, direction: null, error: `The amount ${a.error}.`, blank: false };
  if (a.blank || a.value === 0) return { amount: null, direction: null, error: null, blank: true };
  if (mode === 'indicator') {
    const flag = readDrCr(indicator);
    if (!flag && !a.marker) {
      return { amount: null, direction: null, error: `The Dr/Cr column says "${String(indicator ?? '')}", which is neither Dr nor Cr.`, blank: false };
    }
    const dir = flag ?? (a.marker === 'cr' ? 'credit' : 'debit');
    return { amount: roundMoney(Math.abs(a.value)), direction: dir, error: null, blank: false };
  }
  return { amount: roundMoney(Math.abs(a.value)), direction: a.value < 0 ? 'debit' : 'credit', error: null, blank: false };
}

/** 'debit' | 'credit' | null for a Dr/Cr style cell. */
export function readDrCr(cell) {
  const s = String(cell ?? '').trim().toLowerCase().replace(/\.$/, '');
  if (['dr', 'debit', 'd', 'withdrawal', 'out', 'paid', 'spent', 'expense'].includes(s)) return 'debit';
  if (['cr', 'credit', 'c', 'deposit', 'in', 'received', 'income'].includes(s)) return 'credit';
  return null;
}

// ---------- Dates -----------------------------------------------------------

/**
 * Problems with an already-parsed date, as a reason string or null.
 * Future dates are flagged (a statement can't contain tomorrow); one day of
 * slack covers time zones.
 */
export function checkImportDate(date, { now = new Date() } = {}) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return 'The date could not be read.';
  const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 23, 59, 59);
  if (date > limit) return 'The date is in the future.';
  if (date.getFullYear() < 1950) return 'The date is before 1950.';
  return null;
}

// ---------- Rows that are not transactions ----------------------------------

const TOTALS_WORDS = /^(?:grand\s+)?(?:total|totals|sub\s*total|closing\s+balance|opening\s+balance|balance\s+(?:b\/f|c\/f|brought|carried)|statement\s+summary|summary|net\s+total|end\s+of\s+statement)\b/i;

/** True for a totals / opening / closing line a bank appends to the table. */
export function isTotalsRow(cells) {
  const texts = (cells ?? []).map((c) => String(c ?? '').trim()).filter(Boolean);
  if (texts.length === 0) return false;
  return texts.slice(0, 3).some((t) => TOTALS_WORDS.test(t)) || /^\*+\s*end of statement/i.test(texts[0]);
}

// ---------- Files -------------------------------------------------------------

const MIME_KIND = [
  [/pdf/i, 'pdf'],
  [/spreadsheetml|officedocument\.spreadsheet/i, 'xlsx'],
  [/ms-excel|excel/i, 'xls'],
  [/csv|comma-separated|tab-separated|text\/plain/i, 'csv'],
];

/**
 * 'csv' | 'xlsx' | 'xls' | 'pdf' | 'unknown' from the file name and MIME
 * type. The extension wins (Android often reports application/octet-stream);
 * the MIME type covers names without one ("statement", "document (3)").
 */
export function detectFileKind({ name, mimeType } = {}) {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(String(name ?? '').trim())?.[1]?.toLowerCase();
  if (ext === 'csv' || ext === 'txt' || ext === 'tsv') return 'csv';
  if (ext === 'xlsx' || ext === 'xlsm') return 'xlsx';
  if (ext === 'xls') return 'xls';
  if (ext === 'pdf') return 'pdf';
  for (const [re, kind] of MIME_KIND) if (re.test(String(mimeType ?? ''))) return kind;
  return 'unknown';
}

/**
 * Peek at the first bytes (base64) to tell a real spreadsheet from a text
 * file with the wrong extension: banks often send HTML or tab-separated text
 * named ".xls". Returns 'zip' (xlsx), 'ole' (old xls), 'pdf', 'html' or 'text'.
 */
export function sniffBase64(base64) {
  const head = String(base64 ?? '').slice(0, 16);
  if (head.startsWith('UEsD')) return 'zip';
  if (head.startsWith('0M8R4KGx')) return 'ole';
  if (head.startsWith('JVBERi')) return 'pdf';
  let text = '';
  try {
    text = typeof atob === 'function' ? atob(head.slice(0, 12)) : Buffer.from(head.slice(0, 12), 'base64').toString('latin1');
  } catch {
    return 'text';
  }
  if (/^\s*</.test(text)) return 'html';
  return 'text';
}

/** Plain message for an error thrown while opening a spreadsheet. */
export function describeSpreadsheetError(error) {
  const msg = String(error?.message ?? error ?? '').toLowerCase();
  if (msg.includes('password') || msg.includes('encrypt')) {
    return 'This Excel file is password protected. Open it in Excel, remove the password (or save a copy as CSV), then import that.';
  }
  return 'This Excel file could not be opened. It may be damaged or in an older format. Save it again from Excel, or export it as CSV.';
}


// ---------- Text from raw bytes ----------------------------------------------
// Files are read as base64 and decoded here instead of asking the phone for
// UTF-8 text: Excel's "CSV (Comma delimited)" is Windows-1252 (₹ and curly
// quotes are not valid UTF-8), "Unicode Text" is UTF-16, and the native UTF-8
// read fails or garbles both.

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  t['-'.charCodeAt(0)] = 62; // URL-safe alphabet
  t['_'.charCodeAt(0)] = 63;
  return t;
})();

/** Bytes of a base64 string (whitespace and padding ignored). */
export function base64ToBytes(base64) {
  const s = String(base64 ?? '');
  const out = new Uint8Array(Math.floor((s.length * 3) / 4) + 3);
  let n = 0;
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const v = c < 128 ? B64_INDEX[c] : -1;
    if (v < 0) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

// Windows-1252 differs from Latin-1 only in 0x80–0x9F.
const CP1252_HIGH = [
  0x20ac, 0x81, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021, 0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x8d, 0x017d, 0x8f,
  0x90, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x9d, 0x017e, 0x0178,
];

function codesToString(codes) {
  let out = '';
  for (let i = 0; i < codes.length; i += 8192) out += String.fromCharCode.apply(null, codes.slice(i, i + 8192));
  return out;
}

// Strict UTF-8; returns null at the first invalid sequence.
function decodeUtf8(bytes, start) {
  const units = [];
  let i = start;
  while (i < bytes.length) {
    const b = bytes[i];
    let cp;
    let extra;
    if (b < 0x80) { units.push(b); i += 1; continue; }
    if (b >= 0xc2 && b <= 0xdf) { cp = b & 0x1f; extra = 1; }
    else if (b >= 0xe0 && b <= 0xef) { cp = b & 0x0f; extra = 2; }
    else if (b >= 0xf0 && b <= 0xf4) { cp = b & 0x07; extra = 3; }
    else return null;
    for (let k = 1; k <= extra; k++) {
      const c = bytes[i + k];
      if (c === undefined || (c & 0xc0) !== 0x80) return null;
      cp = (cp << 6) | (c & 0x3f);
    }
    if ((extra === 2 && cp < 0x800) || (extra === 3 && (cp < 0x10000 || cp > 0x10ffff)) || (cp >= 0xd800 && cp <= 0xdfff)) return null;
    if (cp >= 0x10000) {
      const v = cp - 0x10000;
      units.push(0xd800 + (v >> 10), 0xdc00 + (v & 0x3ff));
    } else {
      units.push(cp);
    }
    i += extra + 1;
  }
  return codesToString(units);
}

function decodeUtf16(bytes, start, littleEndian) {
  const units = [];
  for (let i = start; i + 1 < bytes.length; i += 2) {
    units.push(littleEndian ? bytes[i] | (bytes[i + 1] << 8) : (bytes[i] << 8) | bytes[i + 1]);
  }
  return codesToString(units);
}

/**
 * Text of a file's bytes and the encoding used: UTF-8 (with or without BOM),
 * UTF-16 LE/BE (BOM, or every other byte zero), else Windows-1252.
 */
export function decodeTextBytes(bytes) {
  const b = bytes ?? new Uint8Array(0);
  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) return { text: decodeUtf8(b, 3) ?? decodeCp1252(b, 3), encoding: 'utf-8' };
  if (b[0] === 0xff && b[1] === 0xfe) return { text: decodeUtf16(b, 2, true), encoding: 'utf-16le' };
  if (b[0] === 0xfe && b[1] === 0xff) return { text: decodeUtf16(b, 2, false), encoding: 'utf-16be' };
  // UTF-16 without a BOM: plain ASCII text leaves every other byte zero.
  const probe = Math.min(b.length, 400);
  let zeroOdd = 0;
  let zeroEven = 0;
  for (let i = 0; i < probe; i++) if (b[i] === 0) (i % 2 ? zeroOdd++ : zeroEven++);
  if (probe >= 4 && zeroOdd > probe / 4 && zeroEven === 0) return { text: decodeUtf16(b, 0, true), encoding: 'utf-16le' };
  if (probe >= 4 && zeroEven > probe / 4 && zeroOdd === 0) return { text: decodeUtf16(b, 0, false), encoding: 'utf-16be' };
  const utf8 = decodeUtf8(b, 0);
  if (utf8 != null) return { text: utf8, encoding: 'utf-8' };
  return { text: decodeCp1252(b, 0), encoding: 'windows-1252' };
}

function decodeCp1252(bytes, start) {
  const codes = new Array(bytes.length - start);
  for (let i = start; i < bytes.length; i++) {
    const c = bytes[i];
    codes[i - start] = c >= 0x80 && c <= 0x9f ? CP1252_HIGH[c - 0x80] : c;
  }
  return codesToString(codes);
}
