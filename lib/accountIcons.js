// ----------------------------------------------------------------------------
// accountIcons — what an account, account group or broker shows on its tile.
//
// These only store an emoji (it is also printed in pickers and alerts), so the
// line icon is looked up from it. A picked icon is saved as its matching emoji;
// an emoji with no matching icon is the user's own choice and is shown as is.
// ----------------------------------------------------------------------------

import { CATEGORY_ICONS, categoryIconMeta } from './categoryIcons';

// Emoji used by the built-in account groups that the icon picker does not offer.
const EXTRA_ICONS = {
  '📈': 'trending-up',
  '📲': 'smartphone',
  '🏢': 'landmark',
  '📦': 'wallet',
};

// The old "nothing chosen" value. A tile shows the first letter for it.
const FIRST_LETTER_EMOJI = '📌';

function iconForEmoji(emoji) {
  const value = String(emoji ?? '').trim();
  return EXTRA_ICONS[value] ?? CATEGORY_ICONS.find((icon) => icon.emoji === value)?.name ?? null;
}

/** The emoji to store for a CategoryIconPickerSheet result. */
export function emojiFromPick({ icon, emoji }) {
  if (icon) return categoryIconMeta(icon)?.emoji ?? FIRST_LETTER_EMOJI;
  return String(emoji ?? '').trim() || FIRST_LETTER_EMOJI;
}

/** The `category` prop for CategoryIcon. */
export function tileOf(item) {
  return {
    icon: iconForEmoji(item?.emoji),
    emoji: item?.emoji,
    color: item?.color,
    label: item?.label,
  };
}
