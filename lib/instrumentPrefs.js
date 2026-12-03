// ----------------------------------------------------------------------------
// instrumentPrefs.js — the user's own settings for one instrument, shared by
// every broker row of it.
//
//   displayName  the name shown everywhere in place of the Yahoo / import name
//   priceMode    'live' (default): priced from Yahoo / AMFI on Refresh
//                'manual': priced from manualPrice; never fetched
//   manualPrice  per-unit price in base currency
//   manualPriceAt when the manual price was last set (ISO)
//
// Keyed by base symbol (RELIANCE, not RELIANCE.NS), like the quote cache.
// ----------------------------------------------------------------------------

import { baseSymbol } from './fundamentals';

export function prefKey(symbol) {
  return baseSymbol(symbol) || String(symbol ?? '').trim().toUpperCase();
}

function cleanPref(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const displayName = String(raw.displayName ?? '').trim();
  const manualPrice = Number(raw.manualPrice);
  const pref = {};
  if (displayName) pref.displayName = displayName;
  if (raw.priceMode === 'manual' && Number.isFinite(manualPrice) && manualPrice > 0) {
    pref.priceMode = 'manual';
    pref.manualPrice = manualPrice;
    if (raw.manualPriceAt) pref.manualPriceAt = String(raw.manualPriceAt);
  }
  return Object.keys(pref).length ? pref : null;
}

/** Drop malformed or empty entries (backups, hand edits). */
export function normalizeInstrumentPrefs(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const k = prefKey(key);
    const pref = cleanPref(value);
    if (k && pref) out[k] = pref;
  }
  return out;
}

export function getInstrumentPref(prefs, symbol) {
  return prefs?.[prefKey(symbol)] ?? null;
}

export function isManualPriced(prefs, symbol) {
  return getInstrumentPref(prefs, symbol)?.priceMode === 'manual';
}

/** New prefs object with `patch` merged in; an entry left empty is removed. */
export function updateInstrumentPrefs(prefs, symbol, patch) {
  const key = prefKey(symbol);
  if (!key) return prefs;
  const next = { ...(prefs || {}) };
  const merged = cleanPref({ ...(next[key] || {}), ...(patch || {}) });
  if (merged) next[key] = merged;
  else delete next[key];
  return next;
}

/**
 * Apply the user's name and manual price to one holding row. The source name
 * stays on `sourceName` so the editor can show and restore it.
 */
export function applyInstrumentPref(holding, prefs) {
  const pref = getInstrumentPref(prefs, holding?.symbol);
  if (!pref) return holding;
  const next = { ...holding };
  if (pref.displayName) {
    next.sourceName = holding.sourceName ?? holding.name ?? null;
    next.name = pref.displayName;
  }
  if (pref.priceMode === 'manual') {
    const quantity = Number(holding.quantity) || 0;
    next.currentPrice = pref.manualPrice;
    next.currentValue = pref.manualPrice * quantity;
    next.dayChangePct = null;
    next.priceSource = 'manual';
    next.priceUpdatedAt = pref.manualPriceAt ?? null;
  }
  return next;
}
