import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import { DEFAULT_PINS, sanitizePins, togglePin } from './morePinsCore';
import { readStored, writeStored } from './safeStorage';

// Pinned More-menu features, kept on the device. Until the user changes
// anything, the default set is used.

let cache = [...DEFAULT_PINS];
let loadPromise = null;
const listeners = new Set();

function emit() {
  listeners.forEach((listener) => listener(cache));
}

export function loadMorePins() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.more_pins).then((raw) => {
      if (raw) {
        try {
          const pins = sanitizePins(JSON.parse(raw));
          if (pins) cache = pins;
        } catch { /* keep the defaults */ }
      }
      emit();
      return cache;
    });
  }
  // Resolve with the CURRENT value, not the one from the first load: a later
  // caller (a screen opening) must not get a stale copy.
  return loadPromise.then(() => cache);
}

/** Pin or unpin a feature. Returns { ok, pinned, reason? }. */
export async function toggleMorePin(route) {
  await loadMorePins();
  const result = togglePin(cache, route);
  if (!result.ok) return result;
  cache = result.pins;
  await writeStored(STORAGE_KEYS.more_pins, JSON.stringify(cache));
  emit();
  return result;
}

export function useMorePins() {
  const [value, setValue] = useState(cache);
  useEffect(() => {
    listeners.add(setValue);
    loadMorePins().then(setValue);
    return () => { listeners.delete(setValue); };
  }, []);
  return value;
}
