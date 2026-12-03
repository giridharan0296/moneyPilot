// ----------------------------------------------------------------------------
// parseHoldings.js — turn a broker's CSV/XLSX export into normalized holdings.
//
// The low-level CSV parser lives in lib/csv.js (shared with the transaction
// importer). This file focuses on:
//   1. Per-broker header maps (BROKER_COLUMNS)
//   2. Auto-detection of columns from a header row
//   3. Row → holding normalization with sensible fallbacks
//   4. A public entry point that accepts either a broker preset OR an
//      explicit `columns` override map (produced by the UI's manual
//      mapping wizard)
//
// This file is pure: no React, no I/O. That means it's trivially testable
// and easy to reason about.
// ----------------------------------------------------------------------------

import { parseCSV as parseCSVCore, toNumber } from './csv.js';
import { roundMoney } from './currency';

// Wrap parseCSV to lowercase the header keys — parseHoldings' column-map
// lookup expects lowercased keys, and preserving that assumption avoids
// touching all the BROKER_COLUMNS entries below.
export function parseCSV(text) {
  const { rows } = parseCSVCore(text);
  return normalizeKeys(rows);
}

function normalizeKeys(rows) {
  return rows.map((row) => {
    const lower = {};
    for (const [k, v] of Object.entries(row)) lower[k.toLowerCase()] = v;
    return lower;
  });
}

// ---------- Field extraction ---------------------------------------------
//
// Given a row (object keyed by lowercase header) and a list of candidate
// header names, return the first non-empty match. This is the trick that
// lets one parser handle small differences between broker exports.

function pickKey(row, candidates) {
  if (!candidates) return null;
  for (const c of candidates) {
    const key = String(c).toLowerCase();
    if (row[key] != null && row[key] !== '') return key;
  }
  return null;
}

function pickField(row, candidates) {
  const key = pickKey(row, candidates);
  return key ? row[key] : '';
}

// Console's "Quantity Available" leaves out shares that are pledged or held
// in discrepancy, though they are still owned. These columns are added to it;
// "Quantity Long Term" is a part of the available quantity, so it is not.
const QUANTITY_PARTS = {
  'quantity available': ['quantity discrepant', 'quantity pledged (margin)', 'quantity pledged (loan)'],
};

function quantityOf(row, candidates) {
  const key = pickKey(row, candidates);
  if (!key) return NaN;
  let quantity = toNumber(row[key]);
  for (const part of QUANTITY_PARTS[key] ?? []) {
    const extra = toNumber(row[part]);
    if (isFinite(extra) && extra > 0) quantity = (isFinite(quantity) ? quantity : 0) + extra;
  }
  return quantity;
}

// ---------- Broker-specific column maps ----------------------------------
//
// Each map lists candidate header names for a canonical field. Header
// names come from the actual CSV/XLSX exports the brokers ship as of
// 2024–25. Listing multiple candidates makes the parser resilient to
// minor renames across broker platform versions.

const BROKER_COLUMNS = {
  // Kite → Holdings → Download (CSV): Instrument, Qty., Avg. cost, LTP,
  // Invested, Cur. val, P&L, Net chg., Day chg.
  // Console → Portfolio → Holdings → Download (XLSX): an "Equity" and a
  // "Mutual Funds" sheet under a summary block, with Symbol, ISIN, Quantity
  // Available, Quantity Discrepant, Quantity Pledged (Margin / Loan), Average
  // Price, Previous Closing Price, Unrealized P&L. Older exports used "Symbol".
  zerodha: {
    symbol:       ['tradingsymbol', 'trading symbol', 'symbol', 'instrument', 'isin'],
    quantity:     ['qty.', 'net qty', 'net quantity', 'qty', 'quantity', 'closing quantity', 'quantity available'],
    avgCost:      ['avg. cost', 'average price', 'avg cost', 'buy avg', 'avg. price', 'avg price'],
    currentPrice: ['ltp', 'last price', 'cur. price', 'current price', 'close price', 'previous closing price', 'previous close'],
    currentValue: ['cur. val', 'current value', 'net value', 'market value'],
    pnl:          ['p&l', 'pnl', 'unrealized p&l', 'unrealised p&l', 'net gain'],
    investedValue:['invested', 'invested value', 'total invested'],
  },
  // Groww Web → Investments → Export (or Reports → Holdings).
  // Real headers (2025): Stock Name, ISIN, Quantity, Average buy price,
  // Buy value, Closing price, Closing value, Unrealised P&L.
  groww: {
    symbol:       ['stock name', 'symbol', 'instrument', 'name', 'trading_symbol'],
    quantity:     ['number of shares', 'quantity', 'qty', 'shares'],
    avgCost:      ['average buy price', 'avg buy price', 'buy average', 'average price', 'buy avg', 'average_price'],
    currentPrice: ['closing price', 'current price', 'ltp', 'last traded price'],
    currentValue: ['closing value', 'current value', 'total value', 'market value'],
    pnl:          ['unrealised p&l', 'unrealized p&l', 'total gain', 'p&l', 'net gain'],
    investedValue:['buy value', 'invested value', 'invested'],
  },
  // Upstox Pro → Portfolio → Reports → Holdings Report → CSV.
  // Typical columns: ISIN, Symbol, Company Name, Quantity, Average Price,
  // Last Traded Price, P&L, Current Value.
  upstox: {
    symbol:       ['symbol', 'trading symbol', 'company name', 'instrument', 'isin'],
    quantity:     ['quantity', 'qty', 'net qty', 'holding quantity'],
    avgCost:      ['average price', 'avg. price', 'avg price', 'buy avg', 'avg cost'],
    currentPrice: ['last traded price', 'ltp', 'current price', 'close price', 'cmp'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['p&l', 'pnl', 'unrealised p&l', 'unrealized p&l'],
    investedValue:['invested', 'invested value', 'buy value'],
  },
  // ICICI Direct → Portfolio → Equity Holdings → Download.
  // Headers: Stock Code, Stock Symbol, Quantity, Average Cost Price,
  // Current Market Price, Total Investment, Market Value, Unrealised P/L.
  icici: {
    symbol:       ['stock symbol', 'stock code', 'symbol', 'scrip name', 'scrip'],
    quantity:     ['quantity', 'qty', 'holdings quantity'],
    avgCost:      ['average cost price', 'average cost', 'avg cost', 'avg. cost', 'purchase price'],
    currentPrice: ['current market price', 'cmp', 'ltp', 'last traded price'],
    currentValue: ['market value', 'current value', 'value'],
    pnl:          ['unrealised p/l', 'unrealized p/l', 'unrealised p&l', 'p&l', 'notional profit/loss'],
    investedValue:['total investment', 'invested', 'invested value', 'cost value'],
  },
  // HDFC Securities → Portfolio → Holdings → Export.
  // Headers: Symbol, Quantity, Avg. Cost, LTP, Current Value, P&L.
  hdfcsec: {
    symbol:       ['symbol', 'scrip', 'scrip name', 'security', 'instrument'],
    quantity:     ['quantity', 'qty', 'holding qty'],
    avgCost:      ['avg. cost', 'avg cost', 'average cost', 'buy price', 'purchase price'],
    currentPrice: ['ltp', 'last traded price', 'cmp', 'current price'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['p&l', 'pnl', 'profit/loss', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'cost value'],
  },
  // Kotak Securities / Kotak Neo → Portfolio.
  // Headers: Symbol, Qty, Avg. Price, LTP, Current Value, P&L.
  kotak: {
    symbol:       ['symbol', 'scrip', 'instrument', 'trading symbol'],
    quantity:     ['qty', 'quantity', 'holding qty'],
    avgCost:      ['avg. price', 'avg price', 'average price', 'buy price', 'avg. cost'],
    currentPrice: ['ltp', 'last traded price', 'cmp', 'current price'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['p&l', 'pnl', 'profit/loss', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'cost value'],
  },
  // 5paisa → Portfolio → Holdings → Export.
  // Headers: Symbol, Qty, Buy Rate, LTP, Current Value, P&L.
  fivepaisa: {
    symbol:       ['symbol', 'scrip name', 'scrip', 'stock name'],
    quantity:     ['qty', 'quantity', 'holding qty'],
    avgCost:      ['buy rate', 'avg. rate', 'avg rate', 'average price', 'purchase price'],
    currentPrice: ['ltp', 'cmp', 'last traded price', 'current price'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['p&l', 'pnl', 'profit/loss', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'buy value', 'cost value'],
  },
  // Angel One (Angel Broking) → Portfolio.
  // Headers: Symbol, Quantity, Avg. Buy Price, LTP, Market Value, P&L.
  angelone: {
    symbol:       ['symbol', 'scrip name', 'trading symbol', 'stock name'],
    quantity:     ['quantity', 'qty', 'net qty'],
    avgCost:      ['avg. buy price', 'avg buy price', 'average buy price', 'buy price', 'avg. cost'],
    currentPrice: ['ltp', 'last traded price', 'cmp', 'current price'],
    currentValue: ['market value', 'current value', 'value'],
    pnl:          ['p&l', 'pnl', 'profit/loss', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'cost value'],
  },
  // Motilal Oswal → Portfolio → Holdings.
  // Headers: Symbol, Quantity, Avg. Cost, LTP, Current Value, Profit/Loss.
  motilal: {
    symbol:       ['symbol', 'scrip', 'scrip name', 'security', 'instrument'],
    quantity:     ['quantity', 'qty', 'holding qty'],
    avgCost:      ['avg. cost', 'avg cost', 'average cost', 'buy price', 'purchase price'],
    currentPrice: ['ltp', 'cmp', 'last traded price', 'current price'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['profit/loss', 'p&l', 'pnl', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'cost value'],
  },
  // Sharekhan → Portfolio → Holdings.
  // Headers: Symbol, Quantity, Average Cost, LTP, Value, P&L.
  sharekhan: {
    symbol:       ['symbol', 'scrip', 'scrip name', 'security'],
    quantity:     ['quantity', 'qty'],
    avgCost:      ['average cost', 'avg cost', 'avg. cost', 'buy price'],
    currentPrice: ['ltp', 'cmp', 'current price', 'last traded price'],
    currentValue: ['value', 'current value', 'market value'],
    pnl:          ['p&l', 'pnl', 'profit/loss', 'unrealised p&l'],
    investedValue:['invested', 'invested value', 'cost value'],
  },
  // Mutual fund CAS statements (CAMS/KFinTech/MF Central).
  // Typical headers: Scheme Name, Folio, Units, NAV, Current Value,
  // Amount Invested / Investment Cost, Gain/Loss. Uses NAV for
  // currentPrice and Units for quantity.
  mf: {
    symbol:       ['scheme name', 'fund name', 'scheme', 'fund', 'name'],
    quantity:     ['units', 'closing units', 'closing balance', 'no. of units', 'quantity'],
    avgCost:      ['average cost', 'purchase nav', 'avg cost', 'avg. cost', 'buy price'],
    currentPrice: ['nav', 'current nav', 'closing nav', 'ltp'],
    currentValue: ['current value', 'market value', 'value'],
    pnl:          ['gain/loss', 'gain loss', 'unrealised gain/loss', 'unrealised profit/loss', 'p&l', 'pnl'],
    investedValue:['amount invested', 'investment cost', 'invested amount', 'purchase cost', 'invested', 'invested value'],
  },
  // "generic" doesn't use a fixed map — it tries the union of everything
  // above and picks whichever header is present. See genericColumns() below.
};

// Canonical list of the fields we normalize into. Keeping it declared
// separately (instead of inferred from a single map) makes it easy for
// the UI to iterate them in a stable order.
const HEADER_SYMBOL = /\b(symbol|instrument|tradingsymbol|trading symbol|stock name|scrip|scheme name|scheme)\b/;
const HEADER_QTY = /\b(qty\.?|quantity|units|shares|net qty|holding qty)\b/;
const HEADER_PRICE = /\b(avg\.?\s*cost|average|ltp|nav|buy price|closing price|current price)\b/;
const HEADER_VALUE = /\b(cur\.?\s*val|current value|market value|invested|buy value|closing value)\b/;

export function scoreHoldingsHeaderRow(cells = []) {
  const tokens = (cells ?? []).map((c) => String(c ?? '').toLowerCase().trim()).filter(Boolean);
  if (tokens.length < 2) return 0;
  const joined = tokens.join(' | ');
  let score = 0;
  if (tokens.some((t) => HEADER_SYMBOL.test(t))) score += 5;
  if (tokens.some((t) => HEADER_QTY.test(t))) score += 5;
  if (HEADER_PRICE.test(joined)) score += 2;
  if (HEADER_VALUE.test(joined)) score += 2;
  if (/holdings as on|portfolio summary|generated on/.test(joined)) score -= 6;
  return score;
}

export function findHoldingsHeaderRow(rawRows = []) {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return -1;
  const limit = Math.min(25, rawRows.length);
  let bestIdx = -1;
  let bestScore = 0;
  for (let i = 0; i < limit; i++) {
    const score = scoreHoldingsHeaderRow(rawRows[i]);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  if (bestScore >= 8) return bestIdx;
  return rawRows.findIndex((r) => (r ?? []).some((c) => String(c ?? '').trim() !== ''));
}

function isSummarySymbol(symbol) {
  return /^(total|grand total|subtotal|summary|portfolio total|net total)$/i.test(String(symbol ?? '').trim());
}

// `primary` fields show in the column card; the rest sit under "More columns".
export const HOLDING_FIELDS = [
  { key: 'symbol',        label: 'Symbol',         required: true,  primary: true, hint: 'The stock symbol, or the scheme name for a mutual fund' },
  { key: 'quantity',      label: 'Quantity',       required: true,  primary: true, hint: 'Shares held, or units for a mutual fund' },
  { key: 'avgCost',       label: 'Average price',  required: false, primary: true, hint: 'What you paid per share or unit, on average' },
  { key: 'currentPrice',  label: 'Current price',  required: false, primary: true, hint: 'The latest price, or NAV for a mutual fund' },
  { key: 'currentValue',  label: 'Current value',  required: false, hint: 'Used when the file has no price column' },
  { key: 'pnl',           label: 'P&L',            required: false, hint: 'Kept as the file shows it, including charges' },
  { key: 'investedValue', label: 'Invested value', required: false, hint: 'Used when the file has no average price' },
];

// For the "generic" broker we merge all candidate lists so a random broker's
// CSV can still be understood as long as its headers contain sensible words.
function genericColumns() {
  const merged = {};
  for (const map of Object.values(BROKER_COLUMNS)) {
    for (const [field, cands] of Object.entries(map)) {
      merged[field] = [...(merged[field] ?? []), ...cands];
    }
  }
  // Tickertape-style headers carry a rupee sign and "P & L", which the broker
  // lists above don't match. Without these, a generic import reads every
  // value as 0 and shows the holding at zero.
  // Mutual-fund exports say "Invested Amt", "NAV" and "P&L" instead.
  const withCurrencySign = {
    symbol: ['security'],
    avgCost: ['average cost ₹'],
    currentPrice: ['ltp ₹', 'nav ₹'],
    currentValue: ['current value ₹'],
    investedValue: ['invested value ₹', 'invested amt ₹'],
    pnl: ['p & l ₹', 'p&l ₹'],
  };
  for (const [field, cands] of Object.entries(withCurrencySign)) {
    merged[field] = [...(merged[field] ?? []), ...cands];
  }
  // Dedupe (order preserved) so pickField doesn't test the same key twice.
  for (const field of Object.keys(merged)) {
    merged[field] = Array.from(new Set(merged[field].map((s) => String(s).toLowerCase())));
  }
  return merged;
}

// ---------- Auto-detection --------------------------------------------------
//
// Given a header row and a broker preset (optional), pick the ACTUAL
// header string in the file that best matches each canonical field. The
// result is a { symbol: 'Qty.', quantity: 'Qty.', ... } object the UI
// can show as "auto-detected mapping" and let the user override.
//
// Returns null values for fields the file doesn't seem to have.

export function autoDetectColumns(headers, broker = 'generic') {
  const cols = broker === 'generic' || !BROKER_COLUMNS[broker]
    ? genericColumns()
    : BROKER_COLUMNS[broker];

  // Also merge with generic as a fallback so a Zerodha-selected user
  // whose file has 'Instrument' but not 'Symbol' still gets a hit if
  // it slipped out of the preset.
  const generic = genericColumns();

  const lowerHeaders = headers.map((h) => ({ raw: h, lower: String(h).toLowerCase() }));

  const findExact = (candidates) => {
    for (const c of candidates) {
      const lc = String(c).toLowerCase();
      const hit = lowerHeaders.find((h) => h.lower === lc);
      if (hit) return hit.raw;
    }
    return null;
  };

  const result = {};
  for (const { key } of HOLDING_FIELDS) {
    result[key] = findExact(cols[key]) || findExact(generic[key]);
  }
  return result;
}

// ---------- Workbooks with several sheets -----------------------------------
//
// Console splits holdings into an "Equity" and a "Mutual Funds" sheet.
// Importing them one at a time would replace the first with the second (an
// import replaces the broker's holdings), so every sheet with Symbol and
// Quantity columns is read as one table. A sheet named like "Combined"
// repeats the others and is skipped, and a holding already read from an
// earlier sheet (same ISIN, else symbol) is not read again. Columns that are
// empty in every row (Console leaves column A blank) are left out of the
// mapping list.

const REPEAT_SHEET = /^(combined|all holdings|all|summary)\b/i;

function holdingKey(row, cols, isinHeader) {
  const isin = isinHeader ? String(row[isinHeader] ?? '').trim() : '';
  return (isin || String(row[cols.symbol] ?? '').trim()).toUpperCase();
}

export function combineHoldingsSheets(sheets = [], broker = 'generic') {
  const nonEmpty = sheets.filter((sheet) => sheet.rows?.length > 0);
  if (nonEmpty.length === 0) return null;

  const usable = nonEmpty
    .map((sheet) => ({ sheet, cols: autoDetectColumns(sheet.headers, broker) }))
    .filter(({ cols }) => cols.symbol && cols.quantity);
  // Nothing recognisable: hand over the first sheet for manual mapping.
  if (usable.length === 0) {
    const [first] = nonEmpty;
    return { name: first.name ?? null, headers: first.headers, rows: first.rows };
  }
  const distinct = usable.filter(({ sheet }) => !REPEAT_SHEET.test(String(sheet.name ?? '').trim()));
  const parts = usable.length > 1 && distinct.length > 0 ? distinct : usable;

  const headers = [];
  const rows = [];
  const seen = new Set();
  for (const { sheet, cols } of parts) {
    const isinHeader = sheet.headers.find((h) => String(h).trim().toLowerCase() === 'isin');
    const keys = new Set();
    for (const h of sheet.headers) if (!headers.includes(h)) headers.push(h);
    for (const row of sheet.rows) {
      const key = holdingKey(row, cols, isinHeader);
      if (key && seen.has(key)) continue;
      if (key) keys.add(key);
      rows.push(row);
    }
    for (const key of keys) seen.add(key);
  }

  return {
    name: parts.map(({ sheet }) => sheet.name).filter(Boolean).join(' + ') || null,
    headers: headers.filter((h) => rows.some((row) => String(row[h] ?? '').trim() !== '')),
    rows,
  };
}

// ---------- Row normalization ------------------------------------------------

function normalizeRow(row, cols) {
  const symbolRaw       = pickField(row, cols.symbol);
  const avgCostRaw      = pickField(row, cols.avgCost);
  const currentPriceRaw = pickField(row, cols.currentPrice);
  const currentValueRaw = pickField(row, cols.currentValue);
  const pnlRaw          = pickField(row, cols.pnl);
  const investedRaw     = pickField(row, cols.investedValue);

  const symbol   = String(symbolRaw).trim();
  const quantity = quantityOf(row, cols.quantity);
  let avgCost      = toNumber(avgCostRaw);
  let currentPrice = toNumber(currentPriceRaw);
  let currentValue = toNumber(currentValueRaw);
  let pnl          = toNumber(pnlRaw);
  let investedValue = toNumber(investedRaw);

  // Fill derived values if the CSV didn't include them.
  if (!isFinite(avgCost) && isFinite(investedValue) && isFinite(quantity) && quantity > 0) {
    avgCost = investedValue / quantity;
  }
  if (!isFinite(investedValue) && isFinite(avgCost) && isFinite(quantity)) {
    investedValue = avgCost * quantity;
  }
  if (!isFinite(currentValue) && isFinite(currentPrice) && isFinite(quantity)) {
    currentValue = currentPrice * quantity;
  }
  // No price or value column, but cost and P&L are there: value = cost + P&L.
  if (!isFinite(currentValue) && isFinite(investedValue) && isFinite(pnl)) {
    currentValue = investedValue + pnl;
  }
  if (!isFinite(currentPrice) && isFinite(currentValue) && isFinite(quantity) && quantity > 0) {
    currentPrice = currentValue / quantity;
  }
  // Keep the file's P&L when present (brokers include charges / rounding).
  // Only derive when the export omitted it.
  if (!isFinite(pnl) && isFinite(currentValue) && isFinite(investedValue)) {
    pnl = currentValue - investedValue;
  }

  return { symbol, quantity, avgCost, currentPrice, currentValue, pnl, investedValue };
}

// ---------- Column resolution ------------------------------------------------
//
// Turn a broker preset + optional column-name override into the final
// { field: [candidate, candidate, ...] } structure that pickField consumes.
//
// The override map is keyed by canonical field (e.g. { symbol: 'Qty.' }).
// A single header name is put FIRST in the candidate list so it wins over
// the broker preset — this lets manual mapping work even when the
// override picks a non-standard column.

function resolveColumns({ broker, columns }) {
  const preset = broker === 'generic' || !BROKER_COLUMNS[broker]
    ? genericColumns()
    : BROKER_COLUMNS[broker];

  if (!columns) return preset;

  const merged = {};
  for (const { key } of HOLDING_FIELDS) {
    const override = columns[key];
    const presetList = preset[key] ?? [];
    merged[key] = override
      ? [override, ...presetList]
      : presetList;
  }
  return merged;
}

// ---------- Tradebook (every executed trade, not a holdings snapshot) -------
//
// A tradebook lists each buy and sell with its own date, quantity and price.
// Holdings need one line per security: the net quantity still held and the
// average cost of it. Detected by a trade-type column; holdings files have
// none. Positions are built by the average-cost method: a buy moves the
// average cost toward its price, and a sell reduces the quantity at the
// average cost already held. Fully sold positions are dropped.
//
// A tradebook has no current price, so each holding is valued at cost
// (currentValue = investedValue) and P&L is reported as zero until prices
// are refreshed.

const TRADE_TYPE_KEYS = ['trade_type', 'trade type', 'transaction type', 'buy/sell', 'side'];
const TRADE_PRICE_KEYS = ['price', 'trade_price', 'trade price', 'rate'];
const TRADE_DATE_KEYS = ['order_execution_time', 'order execution time', 'trade_date', 'trade date', 'date'];
const TRADE_ISIN_KEYS = ['isin'];

const EPS = 1e-9;

function firstPresentKey(row, candidates) {
  return candidates.find((k) => row[k] !== undefined) ?? null;
}

export function isTradebookRows(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return false;
  return !!firstPresentKey(rows[0], TRADE_TYPE_KEYS) && !!firstPresentKey(rows[0], TRADE_PRICE_KEYS);
}

function sideOf(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'buy' || s === 'b') return 'buy';
  if (s === 'sell' || s === 's') return 'sell';
  return null;
}

function parseTradebook(rows, cols, firstRowNum = 2) {
  const first = rows[0];
  const tradeTypeKey = firstPresentKey(first, TRADE_TYPE_KEYS);
  const priceKey = firstPresentKey(first, TRADE_PRICE_KEYS);
  const dateKey = firstPresentKey(first, TRADE_DATE_KEYS);
  const isinKey = firstPresentKey(first, TRADE_ISIN_KEYS);
  const errors = [];
  const skippedPreviews = [];

  const trades = [];
  rows.forEach((row, idx) => {
    const symbol = String(pickField(row, cols.symbol) ?? '').trim();
    if (!symbol) return; // blank or footer line
    const quantity = toNumber(pickField(row, cols.quantity));
    const price = toNumber(row[priceKey]);
    const side = sideOf(row[tradeTypeKey]);
    if (!side || !isFinite(quantity) || quantity <= 0 || !isFinite(price) || price < 0) {
      errors.push(`Row ${idx + firstRowNum} (${symbol}): unreadable trade — check side, quantity and price.`);
      skippedPreviews.push({
        rowNum: idx + firstRowNum,
        status: 'skipped',
        reason: 'Unreadable trade: check its buy/sell, quantity and price.',
        raw: {
          symbol,
          quantity: String(pickField(row, cols.quantity) ?? ''),
          side: String(row[tradeTypeKey] ?? ''),
          price: String(row[priceKey] ?? ''),
        },
      });
      return;
    }
    // Same security across exchanges or renamed listings still combines
    // when the ISIN matches; otherwise fall back to the name.
    const isin = isinKey ? String(row[isinKey] ?? '').trim() : '';
    trades.push({
      key: (isin || symbol).toUpperCase(),
      isin,
      symbol,
      side,
      quantity,
      price,
      when: dateKey ? String(row[dateKey] ?? '') : '',
    });
  });

  // ISO timestamps and dates sort correctly as strings. Ties keep file order.
  trades.sort((a, b) => (a.when < b.when ? -1 : a.when > b.when ? 1 : 0));

  const positions = new Map();
  for (const t of trades) {
    const p = positions.get(t.key) ?? { symbol: t.symbol, isin: t.isin, quantity: 0, avgCost: 0 };
    if (t.side === 'buy') {
      p.avgCost = (p.quantity * p.avgCost + t.quantity * t.price) / (p.quantity + t.quantity);
      p.quantity += t.quantity;
    } else {
      if (t.quantity > p.quantity + EPS) {
        // Usually means the export starts after the buys: the position is
        // left out rather than guessed at, so re-export a longer history.
        errors.push(`${t.symbol}: sold ${t.quantity} but the file shows only ${p.quantity} bought before it — older buys may be missing, so this holding is left out.`);
      }
      p.quantity -= t.quantity;
      if (p.quantity <= EPS) {
        p.quantity = 0;
        p.avgCost = 0;
      }
    }
    positions.set(t.key, p);
  }

  const holdings = [...positions.values()]
    .filter((p) => p.quantity > EPS)
    .map((p) => {
      const invested = roundMoney(p.quantity * p.avgCost);
      return {
        symbol: p.symbol,
        ...(p.isin ? { isin: p.isin } : {}),
        quantity: p.quantity,
        avgCost: p.avgCost,
        currentPrice: 0,
        currentValue: invested,
        pnl: 0,
        investedValue: invested,
      };
    });

  const totalCost = sumMoney(holdings, 'investedValue');
  return {
    ok: holdings.length > 0,
    format: 'tradebook',
    tradeCount: trades.length,
    holdings,
    // Each holding is built from several trades, so it has no single row.
    rowPreviews: [
      ...holdings.map((holding) => ({ rowNum: null, status: 'ready', holding })),
      ...skippedPreviews,
    ],
    totalValue: totalCost,
    totalCost,
    totalPnL: 0,
    errors,
  };
}

// ---------- The public entry point ------------------------------------------

export function parseHoldings({ text, rows: suppliedRows = null, broker = 'generic', columns = null, firstRowNum = 2 }) {
  let rows;
  try {
    rows = Array.isArray(suppliedRows)
      ? normalizeKeys(suppliedRows)
      : parseCSV(text);
  } catch (e) {
    return { ok: false, holdings: [], errors: [`Holdings parse failed: ${e.message}`] };
  }
  if (rows.length === 0) {
    return {
      ok: false,
      holdings: [],
      errors: ['CSV contains no data rows.'],
    };
  }

  const cols = resolveColumns({ broker, columns });

  if (isTradebookRows(rows)) {
    return parseTradebook(rows, cols, firstRowNum);
  }

  const holdings = [];
  const errors = [];
  // One entry per row for the preview's row review: ready (with its holding)
  // or skipped (with the reason and the quantity cell as the file has it).
  const rowPreviews = [];

  rows.forEach((row, idx) => {
    const rowNum = idx + firstRowNum;
    const {
      symbol, quantity, avgCost, currentPrice, currentValue, pnl, investedValue,
    } = normalizeRow(row, cols);
    const raw = { symbol, quantity: String(pickField(row, cols.quantity) ?? '') };

    // A row must at minimum have a symbol and a quantity to be useful.
    if (!symbol || isSummarySymbol(symbol)) {
      if (isSummarySymbol(symbol)) return;
      errors.push(`Row ${rowNum}: missing symbol.`);
      rowPreviews.push({ rowNum, status: 'skipped', reason: 'No symbol or scheme name.', raw });
      return;
    }
    if (!isFinite(quantity) || quantity <= 0) {
      errors.push(`Row ${rowNum} (${symbol}): missing quantity.`);
      rowPreviews.push({
        rowNum,
        status: 'skipped',
        reason: raw.quantity.trim() ? `Quantity "${raw.quantity}" is not a positive number.` : 'No quantity.',
        raw,
      });
      return;
    }

    // Identifiers kept for price lookups (see lib/mutualFundNav.js). Only set
    // when the file has them, so other holdings stay exactly as before.
    const isin = String(pickField(row, ['isin']) ?? '').trim();
    const plan = String(pickField(row, ['plan type', 'plan']) ?? '').trim();
    const option = String(pickField(row, ['option type', 'option']) ?? '').trim();
    const holding = {
      symbol,
      quantity,
      avgCost:      isFinite(avgCost)      ? avgCost      : 0,
      currentPrice: isFinite(currentPrice) ? currentPrice : 0,
      currentValue: isFinite(currentValue) ? roundMoney(currentValue) : 0,
      pnl:          isFinite(pnl)          ? roundMoney(pnl)          : 0,
      investedValue: isFinite(investedValue) ? roundMoney(investedValue) : 0,
      ...(isin ? { isin } : {}),
      ...(plan ? { plan } : {}),
      ...(option ? { option } : {}),
    };
    const warnings = holdingWarnings(holding, row, cols);
    holdings.push(holding);
    rowPreviews.push({ rowNum, status: 'ready', holding, raw, warnings });
  });

  const totalValue = sumMoney(holdings, 'currentValue');
  const totalCost  = sumMoney(holdings, 'investedValue');
  const totalPnL   = roundMoney(totalValue - totalCost);

  return {
    ok: holdings.length > 0,
    holdings,
    rowPreviews,
    totalValue,
    totalCost,
    totalPnL,
    flagged: rowPreviews.filter((r) => r.warnings?.length).length,
    errors,
  };
}

// Sum a money field in whole paise so the preview total equals the sum of
// what is saved, to the paisa.
function sumMoney(list, field) {
  return list.reduce((s, h) => s + Math.round((Number(h[field]) || 0) * 100), 0) / 100;
}

// Problems that don't stop a holding from importing but should be looked at:
// a price that is missing, zero or unreadable, and a file whose own value
// column disagrees with quantity × price. Never silently "fixed".
export function holdingWarnings(holding, row = {}, cols = {}) {
  const out = [];
  const unreadable = (field, label) => {
    const text = String(pickField(row, cols[field]) ?? '').trim();
    if (text && !isFinite(toNumber(text))) out.push(`${label} "${text}" is not a number.`);
  };
  unreadable('avgCost', 'Average price');
  unreadable('currentPrice', 'Current price');
  if (!(holding.avgCost > 0)) out.push('No average price, so the invested value is 0.');
  if (!(holding.currentPrice > 0)) out.push('No current price, so the value shows as cost until prices update.');
  const { quantity: q, avgCost, currentPrice, currentValue, investedValue } = holding;
  if (currentPrice > 0 && currentValue > 0 && Math.abs(q * currentPrice - currentValue) > Math.max(1, currentValue * 0.005)) {
    out.push(`The file's current value differs from quantity × price (${roundMoney(q * currentPrice)}).`);
  }
  if (avgCost > 0 && investedValue > 0 && Math.abs(q * avgCost - investedValue) > Math.max(1, investedValue * 0.005)) {
    out.push(`The file's invested value differs from quantity × average price (${roundMoney(q * avgCost)}).`);
  }
  return out;
}
