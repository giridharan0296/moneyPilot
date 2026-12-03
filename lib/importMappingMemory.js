// ----------------------------------------------------------------------------
// importMappingMemory.js — remember the column mapping a user settled on for
// a file layout, so the next statement from the same bank / broker opens
// already mapped. Keyed by the file's header row ("header signature"), kept
// on this device only (like the other UI preferences, not in backups).
//
// Pure helpers (headerSignature, rememberMapping, recallMapping) are tested;
// loadImportMappings / saveImportMapping do the storage.
// ----------------------------------------------------------------------------

import { STORAGE_KEYS } from '../constants';
import { readStored, writeStored } from './safeStorage';

const MAX_PER_FLOW = 20;

/** Stable key for a header row: lower-case, trimmed, in file order. */
export function headerSignature(headers) {
  return (headers ?? []).map((h) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ')).join('|');
}

/** New store with `mapping` remembered for (flow, signature); newest kept. */
export function rememberMapping(store, flow, signature, mapping, extra = {}) {
  if (!flow || !signature || !mapping) return store ?? {};
  const forFlow = { ...((store ?? {})[flow] ?? {}) };
  forFlow[signature] = { mapping: { ...mapping }, ...extra, at: Date.now() };
  const trimmed = Object.entries(forFlow)
    .sort((a, b) => (b[1].at ?? 0) - (a[1].at ?? 0))
    .slice(0, MAX_PER_FLOW);
  return { ...(store ?? {}), [flow]: Object.fromEntries(trimmed) };
}

/**
 * The remembered entry for these headers, or null. A remembered column that
 * is no longer in the file is dropped from the mapping (never points at a
 * column that doesn't exist).
 */
export function recallMapping(store, flow, headers) {
  const hit = store?.[flow]?.[headerSignature(headers)];
  if (!hit?.mapping) return null;
  // Point each remembered column at this file's own spelling of it.
  const norm = (h) => String(h ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const byNorm = new Map((headers ?? []).map((h) => [norm(h), h]));
  const mapping = Object.fromEntries(
    Object.entries(hit.mapping).map(([k, v]) => [k, v ? byNorm.get(norm(v)) ?? null : null]),
  );
  return { ...hit, mapping };
}

let cache = null;

export async function loadImportMappings() {
  if (cache) return cache;
  try {
    const raw = await readStored(STORAGE_KEYS.import_mappings);
    cache = raw ? JSON.parse(raw) : {};
  } catch {
    cache = {};
  }
  return cache;
}

export async function saveImportMapping(flow, headers, mapping, extra) {
  const store = await loadImportMappings();
  cache = rememberMapping(store, flow, headerSignature(headers), mapping, extra);
  try {
    await writeStored(STORAGE_KEYS.import_mappings, JSON.stringify(cache));
  } catch {
    // A preference; losing it only means mapping again next time.
  }
}
