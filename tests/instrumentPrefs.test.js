import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

import {
  applyInstrumentPref,
  getInstrumentPref,
  isManualPriced,
  normalizeInstrumentPrefs,
  updateInstrumentPrefs,
} from '../lib/instrumentPrefs.js';
import { buildDisplayHoldings, symbolsNeedingQuotes } from '../lib/portfolioHoldings.js';
import { clearCachedQuotes, getCachedQuotes, hydrateCachedQuotes, mergeCachedQuotes } from '../lib/quoteCache.js';

describe('instrument prefs', () => {
  it('keys by base symbol, so RELIANCE.NS and RELIANCE share one entry', () => {
    const prefs = updateInstrumentPrefs({}, 'RELIANCE.NS', { displayName: 'Reliance' });
    assert.deepEqual(prefs, { RELIANCE: { displayName: 'Reliance' } });
    assert.equal(getInstrumentPref(prefs, 'reliance').displayName, 'Reliance');
  });

  it('drops an entry once it has no name and live pricing', () => {
    let prefs = updateInstrumentPrefs({}, 'INFY', { displayName: 'Infosys', priceMode: 'manual', manualPrice: 10 });
    prefs = updateInstrumentPrefs(prefs, 'INFY', { displayName: '', priceMode: 'live', manualPrice: null });
    assert.deepEqual(prefs, {});
  });

  it('ignores manual mode without a usable price', () => {
    const prefs = updateInstrumentPrefs({}, 'INFY', { priceMode: 'manual', manualPrice: 0 });
    assert.equal(isManualPriced(prefs, 'INFY'), false);
  });

  it('normalizes backup data and skips junk', () => {
    assert.deepEqual(normalizeInstrumentPrefs(null), {});
    assert.deepEqual(normalizeInstrumentPrefs([1]), {});
    assert.deepEqual(
      normalizeInstrumentPrefs({ 'tcs.ns': { displayName: ' TCS Ltd ' }, BAD: 'x', EMPTY: {} }),
      { TCS: { displayName: 'TCS Ltd' } },
    );
  });

  it('applies the name (keeping the source name) and manual price', () => {
    const prefs = { INFY: { displayName: 'My Infosys', priceMode: 'manual', manualPrice: 2000, manualPriceAt: '2026-11-01T00:00:00Z' } };
    const row = applyInstrumentPref({ symbol: 'INFY.NS', name: 'Infosys Limited', quantity: 3, currentPrice: 1500, dayChangePct: 1.2 }, prefs);
    assert.equal(row.name, 'My Infosys');
    assert.equal(row.sourceName, 'Infosys Limited');
    assert.equal(row.currentPrice, 2000);
    assert.equal(row.currentValue, 6000);
    assert.equal(row.dayChangePct, null);
    assert.equal(row.priceSource, 'manual');
  });
});

describe('prefs in portfolio holdings', () => {
  const investments = [
    { instrumentSymbol: 'INFY.NS', instrumentName: 'Infosys Limited', investmentUnits: 2, amount: 3000, brokerId: 'z' },
    { instrumentSymbol: 'TCS.NS', instrumentName: 'Tata Consultancy', investmentUnits: 1, amount: 4000, brokerId: 'z' },
  ];
  const quotes = { INFY: { price: 1600 }, TCS: { price: 4100 } };

  it('manual price overrides the live quote for logged and imported rows', () => {
    const prefs = { INFY: { priceMode: 'manual', manualPrice: 1800 }, HDFC: { priceMode: 'manual', manualPrice: 50 } };
    const imported = [{ broker: 'g', symbol: 'HDFC', name: 'HDFC Bank', quantity: 10, avgCost: 40, investedValue: 400, currentPrice: 45, currentValue: 450, source: 'import' }];
    const rows = buildDisplayHoldings(imported, investments, quotes, { instrumentPrefs: prefs });
    const infy = rows.find((r) => r.symbol === 'INFY.NS');
    const tcs = rows.find((r) => r.symbol === 'TCS.NS');
    const hdfc = rows.find((r) => r.symbol === 'HDFC');
    assert.equal(infy.currentValue, 3600);
    assert.equal(infy.pnl, 600);
    assert.equal(tcs.currentValue, 4100);
    assert.equal(hdfc.currentValue, 500);
    assert.equal(hdfc.pnl, 100);
  });

  it('display name replaces the Yahoo / entry name', () => {
    const rows = buildDisplayHoldings([], investments, quotes, { instrumentPrefs: { TCS: { displayName: 'TCS' } } });
    assert.equal(rows.find((r) => r.symbol === 'TCS.NS').name, 'TCS');
  });

  it('manually priced instruments are not fetched', () => {
    const symbols = symbolsNeedingQuotes([], investments, { instrumentPrefs: { INFY: { priceMode: 'manual', manualPrice: 1 } } });
    assert.deepEqual(symbols, ['TCS.NS']);
  });
});

describe('saved quote cache', () => {
  beforeEach(() => clearCachedQuotes());

  it('restores saved quotes without overwriting ones fetched since start-up', () => {
    mergeCachedQuotes({ INFY: { price: 1700 } });
    hydrateCachedQuotes({ INFY: { price: 1500 }, TCS: { price: 4000 } });
    assert.deepEqual(getCachedQuotes(), { INFY: { price: 1700 }, TCS: { price: 4000 } });
  });

  it('ignores an empty or invalid saved cache', () => {
    const before = getCachedQuotes();
    hydrateCachedQuotes(null);
    hydrateCachedQuotes([]);
    hydrateCachedQuotes({});
    assert.equal(getCachedQuotes(), before);
  });
});
