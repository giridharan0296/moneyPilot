// ----------------------------------------------------------------------------
// categoryIcons — what a category shows on its tile.
//
// A category is drawn as one of three things, resolved when read:
//   an icon    picked in the editor, or the built-in one for a seeded category
//              whose emoji has not been changed
//   an emoji   anything the user chose or typed
//   a letter   the first letter of the name, when nothing was chosen
//
// `category.icon` is undefined on data saved before icons existed, a name when
// one was picked, and null when the user explicitly chose an emoji or a letter.
// Sub-categories have no tile of their own; they sit under the parent.
// ----------------------------------------------------------------------------

import {
  DEFAULT_ASSET_CATEGORIES,
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_INCOME_CATEGORIES,
  DEFAULT_INVESTMENT_CATEGORIES,
  DEFAULT_LIABILITY_CATEGORIES,
} from '../constants';
import { withAlpha } from './colorAlpha';

const RED = '#ef4444';
const ORANGE = '#f97316';
const AMBER = '#f59e0b';
const YELLOW = '#eab308';
const LIME = '#84cc16';
const EMERALD = '#10b981';
const TEAL = '#14b8a6';
const SKY = '#0ea5e9';
const BLUE = '#3b82f6';
const INDIGO = '#6366f1';
const VIOLET = '#8b5cf6';
const PINK = '#ec4899';

// The picker, six to a row. `emoji` is what plain-text places (toasts, alerts,
// exports) print for a category with this icon.
export const CATEGORY_ICONS = [
  { name: 'utensils', label: 'Food', color: ORANGE, emoji: '🍔' },
  { name: 'coffee', label: 'Coffee', color: AMBER, emoji: '☕' },
  { name: 'shopping-bag', label: 'Shopping', color: VIOLET, emoji: '🛒' },
  { name: 'shirt', label: 'Clothes', color: INDIGO, emoji: '👕' },
  { name: 'gift', label: 'Gifts', color: PINK, emoji: '🎁' },
  { name: 'scissors', label: 'Grooming', color: TEAL, emoji: '💇' },

  { name: 'home', label: 'Home', color: TEAL, emoji: '🏠' },
  { name: 'lightbulb', label: 'Power', color: YELLOW, emoji: '💡' },
  { name: 'droplet', label: 'Water', color: SKY, emoji: '💧' },
  { name: 'wifi', label: 'Internet', color: BLUE, emoji: '📶' },
  { name: 'smartphone', label: 'Phone', color: INDIGO, emoji: '📱' },
  { name: 'wrench', label: 'Repairs', color: ORANGE, emoji: '🔧' },

  { name: 'car', label: 'Car', color: BLUE, emoji: '🚗' },
  { name: 'bus', label: 'Bus', color: ORANGE, emoji: '🚌' },
  { name: 'tram-front', label: 'Train', color: INDIGO, emoji: '🚆' },
  { name: 'fuel', label: 'Fuel', color: RED, emoji: '⛽' },
  { name: 'plane', label: 'Flights', color: SKY, emoji: '✈️' },
  { name: 'map-pin', label: 'Places', color: PINK, emoji: '📍' },

  { name: 'heart', label: 'Health', color: RED, emoji: '❤️' },
  { name: 'pill', label: 'Medicine', color: PINK, emoji: '💊' },
  { name: 'dumbbell', label: 'Gym', color: ORANGE, emoji: '🏋️' },
  { name: 'graduation-cap', label: 'Education', color: INDIGO, emoji: '🎓' },
  { name: 'book-open', label: 'Books', color: VIOLET, emoji: '📚' },
  { name: 'baby', label: 'Baby', color: YELLOW, emoji: '👶' },

  { name: 'clapperboard', label: 'Movies', color: VIOLET, emoji: '🎬' },
  { name: 'music', label: 'Music', color: PINK, emoji: '🎵' },
  { name: 'gamepad', label: 'Games', color: INDIGO, emoji: '🎮' },
  { name: 'camera', label: 'Photos', color: PINK, emoji: '📷' },
  { name: 'star', label: 'Favourites', color: YELLOW, emoji: '⭐' },
  { name: 'paw-print', label: 'Pets', color: AMBER, emoji: '🐾' },

  { name: 'wallet', label: 'Wallet', color: EMERALD, emoji: '💰' },
  { name: 'banknote', label: 'Cash', color: LIME, emoji: '💵' },
  { name: 'credit-card', label: 'Card', color: BLUE, emoji: '💳' },
  { name: 'coins', label: 'Savings', color: AMBER, emoji: '🪙' },
  { name: 'landmark', label: 'Bank', color: TEAL, emoji: '🏦' },
  { name: 'briefcase', label: 'Work', color: VIOLET, emoji: '💼' },

  { name: 'receipt', label: 'Bills', color: SKY, emoji: '🧾' },
  { name: 'shield', label: 'Insurance', color: EMERALD, emoji: '🛡️' },
  { name: 'users', label: 'Family', color: INDIGO, emoji: '👪' },
  { name: 'leaf', label: 'Nature', color: LIME, emoji: '🌿' },
  { name: 'gem', label: 'Luxury', color: VIOLET, emoji: '💎' },
  { name: 'tag', label: 'Other', color: TEAL, emoji: '🏷️' },
];

// Icons offered on the form before opening the full picker.
export const QUICK_ICON_NAMES = ['shopping-bag', 'gift', 'star', 'leaf', 'coffee'];

export function categoryIconMeta(name) {
  return CATEGORY_ICONS.find((icon) => icon.name === name) ?? null;
}

// Built-in icon for each seeded category.
const SEED_ICONS = {
  food: 'utensils',
  transport: 'car',
  bills: 'receipt',
  utilities: 'lightbulb',
  health: 'heart',
  insurance: 'shield',
  education: 'graduation-cap',
  household: 'home',
  shopping: 'shopping-bag',
  personal_care: 'scissors',
  fun: 'clapperboard',
  travel: 'plane',
  gifts: 'gift',
  family_support: 'users',
  events: 'star',
  pets: 'paw-print',
  other: 'tag',
  salary: 'briefcase',
  freelance: 'monitor',
  investments: 'trending-up',
  rental: 'home',
  pension_benefits: 'landmark',
  gift: 'gift',
  refund: 'rotate-ccw',
  mutual_funds: 'pie-chart',
  stocks: 'trending-up',
  etfs: 'bar-chart-2',
  gold: 'gem',
  fd: 'landmark',
  government_savings: 'shield',
  retirement: 'sun',
  bonds: 'file-text',
  real_estate: 'home',
  insurance_investments: 'shield',
  crypto: 'coins',
  derivatives: 'zap',
  cash: 'wallet',
  realestate: 'home',
  vehicles: 'car',
  fixed: 'landmark',
  lent: 'arrow-up-right',
  other_asset: 'tag',
  home_loan: 'home',
  car_loan: 'car',
  personal: 'loan',
  credit_card: 'credit-card',
  gold_loan: 'gem',
  borrowed: 'arrow-down-right',
  other_liab: 'tag',
};

const SEED_KEYS = new Set(
  [
    ...DEFAULT_EXPENSE_CATEGORIES,
    ...DEFAULT_INCOME_CATEGORIES,
    ...DEFAULT_INVESTMENT_CATEGORIES,
    ...DEFAULT_ASSET_CATEGORIES,
    ...DEFAULT_LIABILITY_CATEGORIES,
  ]
    .map((category) => `${category.id}|${category.emoji}`),
);

// The old "nothing chosen" fallbacks. They now mean a letter tile.
const PLACEHOLDER_EMOJI = new Set(['📌', '🔖']);

function firstLetter(label) {
  const letter = Array.from(String(label ?? '').trim())[0];
  return letter ? letter.toUpperCase() : '?';
}

export function categoryGlyph(category) {
  if (category?.icon) return { kind: 'icon', name: category.icon };
  const emoji = String(category?.emoji ?? '').trim();
  if (
    category?.icon === undefined
    && SEED_ICONS[category?.id]
    && SEED_KEYS.has(`${category.id}|${emoji}`)
  ) {
    return { kind: 'icon', name: SEED_ICONS[category.id] };
  }
  if (emoji && !PLACEHOLDER_EMOJI.has(emoji)) return { kind: 'emoji', value: emoji };
  return { kind: 'letter', value: firstLetter(category?.label) };
}

/**
 * The icon source for a sub-category: its own icon or emoji, otherwise the
 * parent's, in its own colour when it has one.
 */
export function subCategoryIconSource(parent, sub) {
  if (categoryGlyph(sub).kind !== 'letter') return { ...sub, color: sub?.color ?? parent?.color };
  return {
    id: parent?.id,
    icon: parent?.icon,
    emoji: parent?.emoji,
    label: sub?.label ?? parent?.label,
    color: parent?.color,
  };
}

function mixHex(hex, target, amount) {
  let h = String(hex ?? '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((ch) => ch + ch).join('');
  const n = parseInt(h, 16);
  if (h.length !== 6 || Number.isNaN(n)) return null;
  const channel = (shift) => {
    const value = (n >> shift) & 255;
    return Math.round(value + (target - value) * amount).toString(16).padStart(2, '0');
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

// A category colour as a soft tile and a glyph colour that stays readable on
// it: darkened for light mode, lightened for dark mode.
export function categoryTint(color, isDark) {
  const base = color || '#6b7280';
  return {
    background: withAlpha(base, isDark ? 0.18 : 0.12),
    foreground: mixHex(base, isDark ? 255 : 0, 0.3) ?? base,
  };
}
