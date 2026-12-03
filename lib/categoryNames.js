// Names typed for new categories, sub-categories and accounts.
//
// tidyName trims the name, joins repeated spaces and makes the first letter
// a capital ("dog food" becomes "Dog food"). The rest is left as typed, so
// "ATM cash" and "iCloud plan" keep their own capitals after the first letter.
export function tidyName(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return '';
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}

const key = (s) => tidyName(s).toLocaleLowerCase();

// The item in `list` that already uses this name (ignoring case and extra
// spaces), or null. `exceptId` skips the item being edited.
export function findSameName(list, name, exceptId = null) {
  const k = key(name);
  if (!k) return null;
  return (list ?? []).find((item) => item && item.id !== exceptId && key(item.label) === k) ?? null;
}
