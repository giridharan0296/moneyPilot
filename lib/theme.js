// ----------------------------------------------------------------------------
// theme.js — the app's design tokens.
//
// Before this file existed, every screen inlined hex codes ("#2563eb"),
// paddings (12, 16, 20, 24, ...), and radii (8, 10, 12, 14, 16). Adding
// dark mode or rebranding meant find-and-replace across ~350 hex values.
// This file centralizes all of those into named tokens, so:
//
//   1. Screens import from one place — one source of truth.
//   2. A dark palette can be swapped in without touching component code
//      (see `darkColors`, applied by contexts/ThemeContext.js).
//   3. Palette / radius / spacing consistency is now enforced by naming
//      instead of memory.
//
// Migration approach: NEW code should use these tokens exclusively. Old
// code migrates opportunistically when touched — we don't do a big-bang
// refactor here because that produces enormous diffs with no runtime
// benefit. The examples in this PR (TransactionsList, TransactionForm)
// show the migration pattern.
//
// USE THE TOKENS. Naming is intentional so you can grep across the codebase:
//   colors.text.primary   → dominant text color
//   colors.text.secondary → captions, hints
//   colors.text.muted     → placeholder / disabled
//   colors.bg.canvas      → screen background
//   colors.bg.surface     → cards / raised elements
//   colors.bg.hero        → dark hero cards (Today, Net Worth)
//   colors.accent.primary → emerald brand accent (buttons, chips, links)
//   colors.accent.income  → income green
//   colors.accent.expense → expense red
//   colors.accent.investment → investment purple
//   colors.border.subtle  → 1px hairlines between cards / rows
//   colors.state.success  → toast + banner success
//   colors.state.warning  → warnings / recurring banner
//   colors.state.error    → destructive
//   colors.state.info     → informational
// ----------------------------------------------------------------------------

const palette = {
  // Neutrals — the workhorse gray ramp. Named "n" for compactness.
  n0:   '#ffffff',
  n50:  '#f9fafb',
  n100: '#f3f4f6',
  n200: '#e5e7eb',
  n300: '#d1d5db',
  n400: '#9ca3af',
  n500: '#6b7280',
  n600: '#4b5563',
  n700: '#374151',
  n800: '#1f2937',
  n900: '#111827',

  // Older accents, kept for the few components that still reach for a raw
  // shade. The semantic tokens below carry the current design.
  blue500:   '#2563eb', // primary action / brand
  blue700:   '#1e3a8a',
  emerald500:'#059669', // income
  emerald700:'#065f46',
  emerald50: '#d1fae5',
  red500:    '#dc2626', // expense / destructive
  red700:    '#7f1d1d',
  red50:     '#fee2e2',
  purple500: '#6366f1', // investment
  purple700: '#4338ca',
  amber500:  '#f59e0b', // warning
  amber700:  '#78350f',
  amber50:   '#fef3c7',
};

// ----------------------------------------------------------------------------
// Light theme (the current visual design). This is what components consume
// by default. Dark theme lives below as a placeholder — same shape, ready
// for a future ThemeProvider.
// ----------------------------------------------------------------------------
export const colors = {
  text: {
    primary:   '#14201B',      // headings, primary body copy
    secondary: '#56635C',      // captions, hints
    muted:     '#626E67',      // placeholders, disabled
    inverse:   palette.n0,     // text on flipping-dark surfaces (e.g. accent.primary buttons)
    // Text on ALWAYS-dark surfaces (bg.hero / heroGreen / heroRed) — these
    // surfaces stay dark in both light AND dark theme, so their text has
    // to stay LIGHT in both modes too. Use `text.inverse` only for chips
    // whose background flips with the theme; use `text.onHero` for
    // anything sitting on the hero cards.
    onHero:      '#F2F7F4',    // ~white  · primary text on dark hero cards
    onHeroMuted: '#A9D3C7',    // soft mint · captions on dark hero cards
    onHeroSoft:  'rgba(242,247,244,0.75)', // pill labels on hero cards
    onHeroFaint: 'rgba(242,247,244,0.7)',  // hero eyebrow labels
    // Semantic (up/down) text on a hero card, used in BOTH themes for the
    // same "always dark" reason as onHero above.
    onHeroPositive: '#7EE0B0',
    onHeroNegative: '#FFB0A8',
    onDayLabel: palette.n0,    // date-group chip on transactions
  },
  bg: {
    canvas:  '#F4F5F1',        // screen background — warm neutral
    scrim:   'rgba(20,32,27,0.55)', // dimmed backdrop behind sheets and dialogs
    surface: '#FFFFFF',        // cards / rows
    surfaceAlt: '#ECEEE8',     // subtle secondary fill (segments, tracks, quiet buttons)
    dayLabel: '#C8453B',       // date-group chip (transactions list)
    hero:    '#0F3D33',        // Today and Net Worth hero cards (deep emerald)
    heroGreen: '#0F3D33',      // net-worth positive hero
    heroRed: '#5A211C',        // net-worth negative hero
    heroOverlay: '#2B5A4E',    // pill and divider on hero cards
    heroDial: '#D9BE85',       // champagne arc on the Today dial
    heroDialTrack: '#5F8B7E',
    heroGold: '#3A2A0B',       // Wealth hero (dark gold, both themes)
    heroGoldText: '#FBEBC8',
    heroGoldMuted: '#E3C27A',
    heroGoldOverlay: '#54401A',
    heroGoldValue: '#F6D58A',
    heroGoldChip: '#5A4415',
    heroGoldTile: '#4A3710',
    heroGoldUp: '#9FE0BD',
    heroGoldDown: '#FFB4AA',  // dotted track behind the dial
    heroInvest: '#0B3A40',     // Investments and Health hero (deep petrol, both themes)
    heroInvestMuted: '#A9D3D6',
    heroInvestOverlay: '#1E5A61',
    heroInvestBar: '#6CC5C9',
  },
  // What each colour means (see the System board in the design):
  // emerald = brand, green = money in, red = money out or over the line,
  // amber = watch or due soon, indigo = investments, blue = transfers and
  // neutral info, gold = net worth and wealth.
  accent: {
    primary:    '#0E6B57',         // emerald: buttons, active tab, links, selection
    primarySoft:'#DDEFE8',         // tint behind emerald icons and selected chips
    income:     '#187A4F',
    expense:    '#BE3F35',
    investment: '#5446C9',
    investmentSoft: '#E6E3FA',
    investmentStrong: '#4B46C4',   // EPF / deep investment CTAs
    transfer:   '#1C71A0',         // blue: transfers and neutral info
    gold:       '#8E5D0F',         // gold chit gram hints, net worth
    goldSoft:   '#F6E9CF',
    wealth:     '#8E5D0F',         // gold: Wealth tab
    orange:     '#A8541B',         // same orange as the Food category — menu accents
    teal:       '#0E786C',
    violet:     '#6B4BB5',         // Appearance menu accent
    sky:        '#1C71A0',         // Accounts & data menu accent
    cyan:       '#0A739A',         // AI menu accent
    lime:       '#4D760B',         // Menu accent
    pink:       '#BC3577',         // Menu accent
    fuchsia:    '#A21CAF',         // Menu accent
    slate:      '#475569',         // Menu accent
    yellow:     '#836700',         // Menu accent
    warning:    '#B57C18',         // amber icons, tints and fills
    warningText: '#8F5B00',        // amber text on a light surface
    chartFallback: '#7589A4',      // uncategorised chart slices
  },
  border: {
    subtle: '#E1E4DC',              // 1px hairline
    strong: '#CBD1C7',              // more prominent borders
  },
  state: {
    successBg: '#0F3D33',
    successFg: '#DCF1E5',
    warningBg: '#5A3A00',
    warningFg: '#FBEBC8',
    warningSurface: '#FBEBC8',
    warningSurfaceText: '#8F5B00',
    errorBg:   '#7A2A23',
    errorFg:   '#F9E1DE',
    errorSurface: '#F9E1DE',
    errorSurfaceText: '#8E2B23',
    errorText: '#C8453B',
    infoBg:    '#134E70',
    infoFg:    '#DDEEF7',
    infoSurface: '#DDEEF7',
    infoSurfaceText: '#1B709E',
    successSurface: '#DCF1E5',
    successSurfaceText: '#18794F',
  },
  banner: {
    recurringBg: '#FBEBC8',
    recurringBorder: '#EFD9A6',
    recurringTitle: '#8F5B00',
    recurringSub: '#8F5B00',
    recurringIcon: '#1F7FB3',
    recurringCloseBg: '#FBEBC8',
    recurringCloseIcon: '#56635C',
    backupBg: '#DDEEF7',
    backupBorder: '#BFDDEE',
    backupTitle: '#134E70',
    backupSub: '#1F7FB3',
    backupIcon: '#1F7FB3',
    backupCta: '#1F7FB3',
  },
  // Raw palette re-exported for the odd case where a component needs a
  // shade that hasn't earned a semantic name yet. Prefer the semantic
  // tokens above; reach for `palette.*` only as an escape hatch.
  palette,
};

// ----------------------------------------------------------------------------
// Spacing scale — multiples of 4pt, with a couple of common odd values.
// Naming convention: xs / sm / md / lg / xl / 2xl matches Tailwind, so
// muscle memory transfers. Numeric access for special cases.
// ----------------------------------------------------------------------------
export const spacing = {
  xxs: 2,
  xs:  4,
  sm:  8,
  md:  12,
  lg:  16,
  xl:  20,
  '2xl': 24,
  '3xl': 32,
  '4xl': 40,
};

// ----------------------------------------------------------------------------
// Border radii. Existing screens use 8/10/12/14/16 somewhat ad-hoc; these
// tokens consolidate to just five options plus `pill` (fully rounded).
// ----------------------------------------------------------------------------
export const radii = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 14,
  xl: 18,
  '2xl': 20,
  pill: 999,
};

// ----------------------------------------------------------------------------
// Type ramp. Grouped by hierarchy so components can reason about "this is a
// heading, this is body copy" instead of picking arbitrary sizes.
// ----------------------------------------------------------------------------
export const type = {
  // Hero numbers (totalCard on Dashboard, net-worth hero).
  heroValue:   { fontSize: 36, fontWeight: '700' },
  heroLabel:   { fontSize: 12, fontWeight: '600', letterSpacing: 1 },

  // Screen / section headings.
  h1: { fontSize: 22, fontWeight: '700' },
  h2: { fontSize: 18, fontWeight: '700' },
  h3: { fontSize: 16, fontWeight: '700' },

  // Body sizes.
  bodyLg: { fontSize: 16, fontWeight: '500' },
  body:   { fontSize: 14, fontWeight: '500' },
  bodySm: { fontSize: 13, fontWeight: '500' },
  caption:{ fontSize: 12, fontWeight: '500' },
  micro:  { fontSize: 11, fontWeight: '600' },

  // Emphasis flavors.
  strong: { fontWeight: '700' },
  medium: { fontWeight: '600' },
};

// ----------------------------------------------------------------------------
// Shadows / elevation. Only two levels — cards and floating (toast, FAB).
// `boxShadow` is the one style prop RN 0.86 (New Architecture) and web both
// understand; the old iOS-only shadowColor/Offset/Opacity/Radius quartet is
// deprecated and logs a console warning. Android's `elevation` is a separate,
// still-current prop, so it stays alongside `boxShadow`.
// ----------------------------------------------------------------------------
function shadow(offsetY, blurRadius, opacity) {
  return [{ offsetX: 0, offsetY, blurRadius, color: `rgba(15, 23, 42, ${opacity})` }];
}

export const elevation = {
  none: {
    boxShadow: shadow(0, 0, 0),
    elevation: 0,
  },
  card: {
    boxShadow: shadow(2, 8, 0.05),
    elevation: 2,
  },
  raised: {
    boxShadow: shadow(4, 12, 0.08),
    elevation: 4,
  },
  floating: {
    boxShadow: shadow(8, 16, 0.14),
    elevation: 8,
  },
  tabBar: {
    boxShadow: shadow(-4, 12, 0.07),
    elevation: 12,
  },
};

// ----------------------------------------------------------------------------
// Card + screen rhythm. One place for the numbers every card repeats, so
// screens stop hand-picking 12/14/16/18 padding. A card is a surface with a
// hairline border and NO shadow or coloured edge — colour is reserved for
// meaning (money direction, status), not decoration.
// ----------------------------------------------------------------------------
export const layout = {
  screenPadding: 16,
  cardPadding: 16,
  cardRadius: 18,
  cardGap: 12,      // between cards inside a section
  sectionGap: 20,   // between sections
};

// Money figures: heavy enough to lead, tabular so digits don't jitter as
// values change. Weights stay inside the 600–700 band of the type ramp.
export const moneyText = {
  hero:  { fontSize: 34, fontWeight: '700', letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  tile:  { fontSize: 18, fontWeight: '700', letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
  row:   { fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  small: { fontSize: 13, fontWeight: '600' },
};

// ----------------------------------------------------------------------------
// Dark theme — same shape as `colors` (the light theme) so screens using
// `useThemedStyles((c) => ...)` can rely on identical token paths.
//
// Design notes:
//   - Canvas is a deep green-black, NOT pure black. Pure black on OLED screens
//     causes text smearing on scroll and looks harsh under low light.
//   - Surfaces sit one shade lighter than canvas so cards read as raised
//     without needing shadow.
//   - Accent colours are *lightened* versions of the light-theme accents.
//     Vivid saturation on a dark background feels neon; slightly desaturated
//     mid-tones (e.g. #38C9A0 vs #0E6B57 for emerald) hit the right balance.
// ----------------------------------------------------------------------------
export const darkColors = {
  text: {
    primary:   '#E9F0EC',         // main body text — off-white for reduced glare
    secondary: '#A3B2AA',         // captions, hints
    muted:     '#8D9C95',         // placeholders, disabled
    inverse:   '#04251C',         // text on bright emerald buttons and chips
    // See note in `colors.text` — hero surfaces stay dark in both themes,
    // so their text stays LIGHT in both themes. Identical values to the
    // light palette; the duplication is intentional so callers can reach
    // for one semantic token regardless of active theme.
    onHero:      '#F2F7F4',
    onHeroMuted: '#A9D3C7',
    onHeroSoft:  'rgba(242,247,244,0.75)',
    onHeroFaint: 'rgba(242,247,244,0.7)',
    onHeroPositive: '#7EE0B0',
    onHeroNegative: '#FFB0A8',
    onDayLabel: '#FF8B80',        // date-group chip text on deep red
  },
  bg: {
    canvas:    '#0B1411',         // screen background
    scrim:     'rgba(0,0,0,0.72)', // darker so sheets stand out on a dark screen
    surface:   '#121D19',         // cards / rows
    surfaceAlt:'#1A2823',         // segments, tracks, quiet buttons
    dayLabel:  '#411D1A',         // date-group chip — deep red, not neon
    hero:      '#0F3D33',         // Today and Net Worth hero cards
    heroGreen: '#0F3D33',         // net-worth positive hero
    heroRed:   '#5A211C',         // net-worth negative hero
    heroOverlay: '#2B5A4E',
    heroDial: '#D9BE85',
    heroDialTrack: '#5F8B7E',
    heroGold: '#3A2A0B',       // Wealth hero (dark gold, both themes)
    heroGoldText: '#FBEBC8',
    heroGoldMuted: '#E3C27A',
    heroGoldOverlay: '#54401A',
    heroGoldValue: '#F6D58A',
    heroGoldChip: '#5A4415',
    heroGoldTile: '#4A3710',
    heroGoldUp: '#9FE0BD',
    heroGoldDown: '#FFB4AA',
    heroInvest: '#0B3A40',     // Investments and Health hero (deep petrol, both themes)
    heroInvestMuted: '#A9D3D6',
    heroInvestOverlay: '#1E5A61',
    heroInvestBar: '#6CC5C9',
  },
  accent: {
    primary:    '#38C9A0',        // emerald, lightened for dark contrast
    primarySoft:'#123B31',
    income:     '#4CD08C',
    expense:    '#FF8B80',
    investment: '#A79BFF',
    investmentSoft: '#26224D',
    investmentStrong: '#8F83F5',
    transfer:   '#6CC1EE',
    gold:       '#E0A93E',
    goldSoft:   '#3A2E12',
    wealth:     '#E0A93E',
    orange:     '#F0A070',
    teal:       '#4FB89F',
    violet:     '#B79BF0',        // Appearance menu accent
    sky:        '#6CC1EE',        // Accounts & data menu accent
    cyan:       '#5CC8DE',        // AI menu accent
    lime:       '#A8D45A',        // Menu accent
    pink:       '#F58BB9',        // Menu accent
    fuchsia:    '#E596F0',        // Menu accent
    slate:      '#A9B8C9',        // Menu accent
    yellow:     '#E8CC5A',        // Menu accent
    warning:    '#F0B74A',        // amber, lightened for dark contrast
    warningText: '#F0B74A',       // amber text on a dark surface
    chartFallback: '#8391A6',
  },
  border: {
    subtle: '#25352F',            // hairline (barely visible on dark canvas)
    strong: '#33463E',            // more prominent borders
  },
  state: {
    successBg: '#123A27',
    successFg: '#A9E8C6',
    warningBg: '#3B2C0C',
    warningFg: '#F7D999',
    warningSurface: '#3B2C0C',
    warningSurfaceText: '#F0B74A',
    errorBg:   '#411D1A',
    errorFg:   '#FFC9C2',
    errorSurface: '#411D1A',
    errorSurfaceText: '#FF8B80',
    errorText: '#FF8B80',
    infoBg:    '#12303F',
    infoFg:    '#BFE3F7',
    infoSurface: '#12303F',
    infoSurfaceText: '#6CC1EE',
    successSurface: '#123A27',
    successSurfaceText: '#4CD08C',
  },
  banner: {
    recurringBg: '#3B2C0C',
    recurringBorder: '#5A4518',
    recurringTitle: '#F7D999',
    recurringSub: '#F0B74A',
    recurringIcon: '#6CC1EE',
    recurringCloseBg: '#3B2C0C',
    recurringCloseIcon: '#F7D999',
    backupBg: '#12303F',
    backupBorder: '#1D4A61',
    backupTitle: '#BFE3F7',
    backupSub: '#6CC1EE',
    backupIcon: '#6CC1EE',
    backupCta: '#6CC1EE',
  },
  palette,
};

// ----------------------------------------------------------------------------
// formInput — the one text-field look shared by the add/edit forms (amount,
// name, notes...). Spread or assign it as a form's `input` style so a change
// here updates every form together.
// ----------------------------------------------------------------------------
export const formInput = (c) => ({
  backgroundColor: c.bg.surface,
  borderRadius: 14,
  paddingHorizontal: 14,
  paddingVertical: 12,
  fontSize: 16,
  color: c.text.primary,
  borderWidth: 1,
  borderColor: c.border.subtle,
});
