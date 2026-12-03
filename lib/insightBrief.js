// ----------------------------------------------------------------------------
// insightBrief — the "Your month in brief" sentence on the AI review screen.
//
// Worked out on the device from the same summary the AI receives, so it costs
// no tokens and needs no generation. Compares against the same point last
// month (see the note in lib/financialSummary.js), never against a full month.
// ----------------------------------------------------------------------------

const LEVEL_PERCENT = 2;

export function buildMonthBrief(summary) {
  const flow = summary?.cash_flow;
  if (!flow || !(flow.income_current > 0 || flow.expense_current > 0)) return '';

  const sentences = [];
  const rate = flow.savings_rate_pct;
  if (rate != null) {
    sentences.push(rate >= 0
      ? `You have saved ${Math.round(rate)}% of your income so far this month.`
      : `You have spent ${Math.abs(Math.round(rate))}% more than you earned so far this month.`);
  }

  const previous = flow.expense_previous_same_period;
  if (previous > 0) {
    const change = Math.round(((flow.expense_current - previous) / previous) * 100);
    sentences.push(Math.abs(change) < LEVEL_PERCENT
      ? 'Spending is level with the same point last month.'
      : `Spending is ${Math.abs(change)}% ${change > 0 ? 'above' : 'below'} the same point last month.`);
  }
  return sentences.join(' ');
}
