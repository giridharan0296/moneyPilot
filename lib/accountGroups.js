import { ACCOUNT_GROUP_PRESETS } from '../constants';

const norm = (text) => String(text ?? '').trim().toLowerCase();

/**
 * Built-in account groups the user does not have yet. A preset counts as
 * present when a group has its id OR the same name, so a group the user typed
 * themselves ("Savings Account") is not suggested a second time.
 */
export function missingGroupPresets(groups, presets = ACCOUNT_GROUP_PRESETS) {
  const ids = new Set((groups ?? []).map((g) => g.id));
  const labels = new Set((groups ?? []).map((g) => norm(g.label)));
  return presets.filter((p) => !ids.has(p.id) && !labels.has(norm(p.label)));
}
