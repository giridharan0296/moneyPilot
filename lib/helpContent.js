// Shared HelpSheet copy for core money screens.

export const HELP_NET_WORTH = {
  title: 'Net Worth',
  summary: 'Your balance sheet — what you own minus what you owe, right now.',
  items: [
    'Dashboard cashflow shows money moving in a period; net worth is your total wealth today.',
    'Bank accounts sync automatically from account activity.',
    'Each stock or mutual fund syncs from Portfolio when you log symbol and units.',
    'EPF: add your passbook balance once, then record monthly employee + employer contributions as they credit.',
    'Save goals can link to specific assets to track progress toward a target.',
  ],
};

export const HELP_PORTFOLIO = {
  title: 'Portfolio',
  summary: 'Holdings and market value — separate from day-to-day cashflow.',
  items: [
    'Investment transactions move cash out of your bank; Portfolio tracks units and live prices.',
    'Import broker CSV or log buys with symbol and units.',
    'Each holding becomes its own Net Worth asset automatically — no manual entry.',
    'Prices only update when you tap Refresh prices; the last refreshed prices are kept.',
    'Tap a holding → Edit name & price to set your own display name, or switch it to Manual and enter the price yourself.',
  ],
};

export const HELP_BUDGETS = {
  title: 'Budgets',
  summary: 'Repeating spending limits that reset each week, month, or year.',
  items: [
    'Set a cap per expense category or an overall limit.',
    'Progress uses the current budget period — not the date filter.',
    'For a one-off trip or festival spend limit, use a Cap spending goal instead.',
  ],
};

export const HELP_GOALS = {
  title: 'Goals',
  summary: 'Targets for saving money or capping spend over a custom window.',
  items: [
    'Save goals start at zero. Add money whenever you can, from any account: it stays there, set aside for the goal.',
    'Or link whole accounts (EPF, NPS, an FD) so their full balance counts, like a retirement fund.',
    'An account can be linked to one goal only, and can\'t also hold set-aside money.',
    'Cap spending goals sum expenses in chosen categories between start and deadline.',
    'For monthly food or transport limits, use Budgets instead.',
  ],
};

