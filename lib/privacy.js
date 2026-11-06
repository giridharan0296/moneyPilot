import { useEffect, useState } from 'react';

import { STORAGE_KEYS } from '../constants';
import {
  areAmountsHidden,
  setAmountsHiddenState,
  subscribeAmountsHidden,
} from './privacyState';
import { readStored, writeStored } from './safeStorage';

let loadPromise = null;

/** Restore the saved choice once at startup. */
export function loadAmountsHidden() {
  if (!loadPromise) {
    loadPromise = readStored(STORAGE_KEYS.hide_amounts)
      .then((raw) => { setAmountsHiddenState(raw === 'true'); })
      .catch(() => {});
  }
  return loadPromise;
}

/** Turn "hide amounts" on or off and remember it. */
export async function setAmountsHidden(value) {
  await loadAmountsHidden();
  setAmountsHiddenState(value);
  await writeStored(STORAGE_KEYS.hide_amounts, String(value === true));
}

export function toggleAmountsHidden() {
  return setAmountsHidden(!areAmountsHidden());
}

export function useAmountsHidden() {
  const [value, setValue] = useState(areAmountsHidden());
  useEffect(() => {
    setValue(areAmountsHidden());
    return subscribeAmountsHidden(setValue);
  }, []);
  return value;
}
