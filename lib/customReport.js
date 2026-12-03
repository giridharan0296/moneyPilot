// Custom report recipes: subject + period, plus a small voice/text parser.
// Periods are local to the report (not the global DateFilter).

import { baseAmountOf } from './currency';
import { financialYearRange, financialYearStartYear } from './financialYear';
import { monthPeriodContaining, previousMonthPeriod } from './periodCalc';
import { spendByParentCategory, topExpenses, periodStats, flowInvestments } from './reports';

function toBaseRows(list, fxRates, baseCurrency) {
  return (list ?? []).map((tx) => ({
    ...tx,
    amount: baseAmountOf(tx, fxRates, baseCurrency, 'amount'),
  }));
}

const REPORT_SUBJECTS = [
  { id: 'expense', label: 'Expenses', icon: 'credit-card' },
  { id: 'income', label: 'Income', icon: 'wallet' },
  { id: 'investment', label: 'Investments', icon: 'bar-chart-2' },
  { id: 'loan', label: 'Loans', icon: 'loan' },
  { id: 'full', label: 'Full snapshot', icon: 'layout-grid' },
];

const REPORT_PERIODS = [
  { id: 'this_month', label: 'This month' },
  { id: 'last_month', label: 'Last month' },
  { id: 'this_fy', label: 'This FY' },
  { id: 'last_fy', label: 'Last FY' },
  { id: 'last_12m', label: 'Last 12 months' },
  { id: 'last_2y', label: 'Last 2 years' },
  { id: 'last_3y', label: 'Last 3 years' },
  { id: 'custom', label: 'Custom dates' },
];

export function subjectLabel(id) {
  return REPORT_SUBJECTS.find((s) => s.id === id)?.label ?? id;
}

function startOfDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date) {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function formatRangeLabel(start, end) {
  const opts = { day: '2-digit', month: 'short', year: 'numeric' };
  return `${start.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, opts)}`;
}

// Same calendar day `years` ago. 29 Feb has no counterpart in a non-leap year;
// new Date() would roll it to 1 Mar, so clamp to the month's last day instead.
function yearsAgo(now, years) {
  const y = now.getFullYear() - years;
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(now.getDate(), lastDay));
}

export function resolveReportPeriod(periodId, { customStart, customEnd, customLabel, monthStartDay = 1, now = new Date() } = {}) {
  const today = endOfDay(now);
  const y = now.getFullYear();
  const m = now.getMonth();

  // Months follow the user's month-start day (e.g. salary on the 25th), the
  // same periods Home, Budgets and the Reports chips use.
  if (periodId === 'this_month' || periodId === 'last_month') {
    const p = periodId === 'this_month'
      ? monthPeriodContaining(now, monthStartDay)
      : previousMonthPeriod(now, monthStartDay);
    const start = startOfDay(p.start);
    // Period ends are exclusive; report ranges are inclusive.
    const lastDay = endOfDay(new Date(p.end.getFullYear(), p.end.getMonth(), p.end.getDate() - 1));
    const end = periodId === 'this_month' && lastDay > today ? today : lastDay;
    const label = start.getDate() === 1
      ? start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : formatRangeLabel(start, lastDay);
    return { start, end, label };
  }
  if (periodId === 'this_fy') {
    const fy = financialYearRange(financialYearStartYear(now), now);
    return { start: fy.start, end: fy.end, label: fy.label };
  }
  if (periodId === 'last_fy') {
    const startYear = financialYearStartYear(now) - 1;
    const fy = financialYearRange(startYear, now);
    return { start: fy.start, end: fy.end, label: fy.label };
  }
  if (periodId === 'last_12m') {
    const start = startOfDay(new Date(y, m - 11, 1));
    return { start, end: today, label: 'Last 12 months' };
  }
  if (periodId === 'last_2y') {
    const start = startOfDay(yearsAgo(now, 2));
    return { start, end: today, label: 'Last 2 years' };
  }
  if (periodId === 'last_3y') {
    const start = startOfDay(yearsAgo(now, 3));
    return { start, end: today, label: 'Last 3 years' };
  }
  if (periodId === 'custom') {
    const first = customStart ? new Date(customStart) : new Date(y, m, 1);
    const last = customEnd ? new Date(customEnd) : now;
    // Order the picked days BEFORE widening to whole days; swapping the
    // widened ends would drop both the first and the last day.
    const [lo, hi] = first <= last ? [first, last] : [last, first];
    const from = startOfDay(lo);
    const to = endOfDay(hi);
    return { start: from, end: to, label: customLabel || formatRangeLabel(from, to) };
  }
  return resolveReportPeriod('this_fy', { now });
}

// A bare 'YYYY-MM-DD' means that calendar day locally. new Date() would read it
// as UTC midnight, which lands on the previous day west of Greenwich and drops
// rows dated on a period's first day.
function parseItemDate(raw) {
  if (raw instanceof Date) return raw;
  const match = typeof raw === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw) : null;
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(raw);
}

export function itemInRange(item, range, dateField = 'createdAt') {
  if (!range?.start || !range?.end) return true;
  const raw = item?.[dateField] ?? item?.createdAt ?? item?.date;
  const d = parseItemDate(raw);
  if (Number.isNaN(d.getTime())) return false;
  return d >= range.start && d <= range.end;
}

export function filterByReportRange(items, range, dateField = 'createdAt') {
  return (items ?? []).filter((item) => itemInRange(item, range, dateField));
}

const MONTH_WORDS = [
  ['january', 'jan'], ['february', 'feb'], ['march', 'mar'], ['april', 'apr'],
  ['may'], ['june', 'jun'], ['july', 'jul'], ['august', 'aug'],
  ['september', 'sept', 'sep'], ['october', 'oct'], ['november', 'nov'], ['december', 'dec'],
];
const MONTH_ALT = MONTH_WORDS.flat().join('|');
// "may" is also a verb ("may I see…"), so it is not a month before a pronoun.
const MONTH_RE = `(?:${MONTH_ALT})(?!\\s+(?:i|we|you)\\b)`;

function monthIndex(word) {
  return MONTH_WORDS.findIndex((names) => names.includes(word));
}

function monthLabel(year, month) {
  return new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

// A month named without a year means its most recent occurrence (not a future one).
function defaultYearFor(month, now) {
  return month > now.getMonth() ? now.getFullYear() - 1 : now.getFullYear();
}

// Specific calendar periods: "May 2026", "may month", "jan to mar 2026",
// "FY 2024-25", "2025". Returns custom dates, or null when none is named.
function parseExplicitPeriod(q, now) {
  const yr = '((?:19|20)\\d{2})';

  // Month range: "jan to march 2026", "from nov 2025 to feb 2026".
  const range = new RegExp(`\\b(${MONTH_RE})(?:\\s+month)?(?:\\s+${yr})?\\s+(?:to|till|until|through|-)\\s+(${MONTH_RE})(?:\\s+month)?(?:\\s+${yr})?\\b`).exec(q);
  if (range) {
    const m1 = monthIndex(range[1].trim());
    const m2 = monthIndex(range[3].trim());
    let y2 = range[4] ? Number(range[4]) : null;
    let y1 = range[2] ? Number(range[2]) : null;
    if (y2 == null) y2 = y1 != null ? (m2 >= m1 ? y1 : y1 + 1) : defaultYearFor(m2, now);
    if (y1 == null) y1 = m1 <= m2 ? y2 : y2 - 1;
    const start = new Date(y1, m1, 1);
    const end = new Date(y2, m2 + 1, 0);
    return { customStart: start, customEnd: end, customLabel: `${monthLabel(y1, m1)} – ${monthLabel(y2, m2)}` };
  }

  // Single month: "may 2026", "2026 may", "may month", "month of may".
  const monthYear = new RegExp(`\\b(${MONTH_RE})(?:\\s+month)?(?:\\s+(?:of\\s+)?${yr})?\\b`).exec(q);
  const yearMonth = new RegExp(`\\b${yr}\\s+(${MONTH_RE})\\b`).exec(q);
  if (monthYear || yearMonth) {
    // "2025 may": the month-first pattern also matches "may" without a year,
    // so prefer the year-first match unless the month-first one has its own.
    const useMonthYear = monthYear && (monthYear[2] || !yearMonth);
    const month = monthIndex((useMonthYear ? monthYear[1] : yearMonth[2]).trim());
    const year = useMonthYear
      ? (monthYear[2] ? Number(monthYear[2]) : defaultYearFor(month, now))
      : Number(yearMonth[1]);
    return {
      customStart: new Date(year, month, 1),
      customEnd: new Date(year, month + 1, 0),
      customLabel: monthLabel(year, month),
    };
  }

  // Specific FY: "fy 2024-25", "fy 2024 2025", "fy 24-25", "fy 2025" (= 2025-26).
  // The year may also come first: "2024 fy", "2024-25 fy", "24-25 fy".
  const fyYears = '(?:(\\d{4})|(\\d{2}))(?:\\s*(?:-|to|\\s)\\s*(\\d{2,4}))?';
  const fy = new RegExp(`\\bfy\\s*${fyYears}\\b`).exec(q)
    ?? new RegExp(`\\b${fyYears}\\s*fy\\b`).exec(q);
  if (fy) {
    const startYear = fy[1] ? Number(fy[1]) : 2000 + Number(fy[2]);
    const r = financialYearRange(startYear, now);
    return { customStart: r.start, customEnd: r.end, customLabel: r.label };
  }

  // Bare "2024-25" / "2024-2025" reads as an FY in Indian usage.
  const fyPair = /\b((?:19|20)\d{2})\s*-\s*(\d{2}|(?:19|20)\d{2})\b/.exec(q);
  if (fyPair && Number(fyPair[2].slice(-2)) === (Number(fyPair[1]) + 1) % 100) {
    const r = financialYearRange(Number(fyPair[1]), now);
    return { customStart: r.start, customEnd: r.end, customLabel: r.label };
  }

  // "last calendar year" / "previous calendar year".
  if (/\b(last|previous)\s+calendar\s+year\b/.test(q)) {
    const y = now.getFullYear() - 1;
    return { customStart: new Date(y, 0, 1), customEnd: new Date(y, 11, 31), customLabel: String(y) };
  }

  // Calendar year: "2025", "in 2025", "year 2025".
  const year = new RegExp(`\\b${yr}\\b`).exec(q);
  if (year) {
    const y = Number(year[1]);
    const end = y === now.getFullYear() ? now : new Date(y, 11, 31);
    return { customStart: new Date(y, 0, 1), customEnd: end, customLabel: String(y) };
  }
  return null;
}

const NUMBER_WORDS = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
  nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, thirty: 30, ninety: 90,
};

function addDaysLocal(date, days) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

// Relative windows the fixed periods don't cover: today, yesterday, this /
// last week, this / last quarter, Q1–Q4 (FY quarters), "last N days / weeks
// / months / years". Returns custom dates, or null.
function parseRelativeRange(q, now, weekStartDay = 1) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const custom = (start, end, label) => ({ customStart: start, customEnd: end, customLabel: label });

  if (/\btoday\b/.test(q)) return custom(today, today, 'Today');
  if (/\byesterday\b/.test(q)) {
    const y = addDaysLocal(today, -1);
    return custom(y, y, 'Yesterday');
  }

  const weekStart = addDaysLocal(today, -((today.getDay() - weekStartDay + 7) % 7));
  if (/\b(this|current)\s+week\b/.test(q)) return custom(weekStart, today, 'This week');
  if (/\b(last|previous)\s+week\b/.test(q)) {
    return custom(addDaysLocal(weekStart, -7), addDaysLocal(weekStart, -1), 'Last week');
  }

  // FY quarters: Q1 = Apr–Jun … Q4 = Jan–Mar. They line up with calendar
  // quarters, so "this quarter" is the same three months either way.
  const quarterStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  const quarter = (start) => custom(start, new Date(start.getFullYear(), start.getMonth() + 3, 0),
    `${start.toLocaleDateString(undefined, { month: 'short' })} – ${new Date(start.getFullYear(), start.getMonth() + 2, 1)
      .toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`);
  if (/\b(this|current)\s+quarter\b/.test(q)) {
    const r = quarter(quarterStart);
    return { ...r, customEnd: today };
  }
  if (/\b(last|previous)\s+quarter\b/.test(q)) {
    return quarter(new Date(quarterStart.getFullYear(), quarterStart.getMonth() - 3, 1));
  }
  const qn = /\bq\s*([1-4])\b/.exec(q);
  if (qn) {
    const fyStart = financialYearStartYear(now) - (/\b(last|previous)\b/.test(q) ? 1 : 0);
    const n = Number(qn[1]);
    return quarter(new Date(fyStart, 3 + (n - 1) * 3, 1));
  }

  // "last 6 months", "past five years", "last 10 days". Fixed ids already
  // cover last month / 12 months / 2-3 years, which are left to them.
  const span = /\b(?:last|past|previous)\s+(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|thirty|ninety)\s+(days?|weeks?|months?|years?)\b/.exec(q);
  if (span) {
    const n = /^\d+$/.test(span[1]) ? Number(span[1]) : NUMBER_WORDS[span[1]];
    const unit = span[2].replace(/s$/, '');
    if (!(n > 0)) return null;
    if (unit === 'month' && (n === 1 || n === 12)) return null;
    if (unit === 'year' && n <= 3) return null;
    let start;
    if (unit === 'day') start = addDaysLocal(today, -(n - 1));
    else if (unit === 'week') start = addDaysLocal(today, -(n * 7 - 1));
    else if (unit === 'month') start = new Date(today.getFullYear(), today.getMonth() - (n - 1), 1);
    else start = new Date(today.getFullYear() - n, today.getMonth(), today.getDate());
    return custom(start, today, `Last ${n} ${unit}${n === 1 ? '' : 's'}`);
  }
  return null;
}

export function parseReportRequest(text, { now = new Date(), weekStartDay = 1 } = {}) {
  const raw = String(text ?? '').trim();
  if (!raw) return { ok: false, reason: 'empty' };
  const q = raw
    .toLowerCase()
    .replace(/[.,!?']/g, ' ')
    .replace(/\bfy\s*year\b/g, 'fy')
    .replace(/\bfinancial\s+year\b/g, 'fy')
    .replace(/\bfiscal\s+year\b/g, 'fy')
    // Speech often splits a year: "20 26" → "2026".
    .replace(/\b(19|20)\s+(\d{2})\b/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();

  let subject = 'expense';
  const saysIncome = /\b(income|salary|earned|earning|incomes)\b/.test(q);
  const saysExpense = /\b(expense|expenses|spend|spending|spent)\b/.test(q);
  if (/\b(loan|loans|emi|emis|borrow|lending|iou)\b/.test(q)) subject = 'loan';
  // "income vs expenses" wants both sides.
  else if (saysIncome && saysExpense) subject = 'full';
  else if (saysIncome) subject = 'income';
  else if (/\b(invest|investment|investments|sips?|portfolio|mutual\s+funds?|mfs?|stocks?|shares?|equity|etfs?)\b/.test(q)) subject = 'investment';
  else if (/\b(full|overall|everything|complete|snapshot|all)\b/.test(q)
    && !/\b(expense|spend|income|loan|invest)/.test(q)) subject = 'full';
  else if (/\b(expense|expenses|spend|spending|spent)\b/.test(q)) subject = 'expense';

  const explicit = parseExplicitPeriod(q, now) ?? parseRelativeRange(q, now, weekStartDay);
  if (explicit) {
    return {
      ok: true,
      subject,
      periodId: 'custom',
      ...explicit,
      transcript: raw,
      summary: `${subjectLabel(subject)} · ${explicit.customLabel}`,
    };
  }

  let periodId = 'this_fy';
  // False when nothing in the text named a period and This FY is a fallback;
  // the card says so instead of silently answering a different question.
  let periodRecognised = true;
  if (/\b(last|previous|past)\s*(2|two)\s*years?\b/.test(q)) periodId = 'last_2y';
  else if (/\b(last|previous|past)\s*(3|three)\s*years?\b/.test(q)) periodId = 'last_3y';
  else if (/\b(last|past)\s*(12|twelve)\s*months?\b/.test(q) || /\b(last|past|previous)\s+year\b/.test(q)) periodId = 'last_12m';
  else if (/\b(last|previous|past)\s*(fy|financial|fiscal)\b/.test(q)) periodId = 'last_fy';
  else if (/\b(this|current)\s*(fy|financial|fiscal)\b/.test(q)) periodId = 'this_fy';
  else if (/\b(last|previous|past)\s*month\b/.test(q)) periodId = 'last_month';
  else if (/\b(this|current)\s*month\b/.test(q)) periodId = 'this_month';
  else if (/\bfy\b/.test(q) && /\blast\b/.test(q)) periodId = 'last_fy';
  else if (/\bfy\b/.test(q)) periodId = 'this_fy';
  else periodRecognised = false;

  return {
    ok: true,
    subject,
    periodId,
    periodRecognised,
    transcript: raw,
    summary: `${subjectLabel(subject)} · ${REPORT_PERIODS.find((p) => p.id === periodId)?.label ?? periodId}`,
  };
}

export function buildLoanWindowReport(loans, range) {
  const rows = [];
  let interest = 0;
  let principal = 0;
  let payments = 0;

  for (const loan of loans ?? []) {
    const events = (loan.events ?? []).filter((event) => {
      if (event.kind !== 'emi' && event.kind !== 'prepay') return false;
      return itemInRange(event, range, 'date');
    });
    if (events.length === 0 && loan.status === 'closed') continue;

    let rowInterest = 0;
    let rowPrincipal = 0;
    for (const event of events) {
      const i = Math.max(0, Number(event.interest) || 0);
      const p = Math.max(0, Number(event.principal) || 0);
      rowInterest += i;
      rowPrincipal += p;
    }
    if (events.length === 0 && (Number(loan.currentOutstanding) || 0) <= 0) continue;

    // Totals are "what I paid / still owe"; money lent out (owed_to_me) is
    // listed as its own row but must not inflate them.
    if (loan.direction !== 'owed_to_me') {
      interest += rowInterest;
      principal += rowPrincipal;
      payments += events.length;
    }
    rows.push({
      id: loan.id,
      name: loan.name,
      direction: loan.direction,
      outstanding: Number(loan.currentOutstanding) || 0,
      interest: rowInterest,
      principal: rowPrincipal,
      payments: events.length,
    });
  }

  rows.sort((a, b) => (b.interest + b.principal) - (a.interest + a.principal));
  return {
    interest,
    principal,
    paid: interest + principal,
    payments,
    outstanding: rows
      .filter((row) => row.direction !== 'owed_to_me')
      .reduce((sum, row) => sum + row.outstanding, 0),
    rows,
  };
}

export function buildCustomReport({
  subject,
  range,
  expenses = [],
  income = [],
  investments = [],
  transfers = [],
  loans = [],
  accounts = [],
  categories = {},
  fxRates,
  baseCurrency,
}) {
  const inRange = (list, field) => filterByReportRange(list, range, field);
  const fyExpenses = toBaseRows(inRange(expenses), fxRates, baseCurrency);
  const fyIncome = toBaseRows(inRange(income), fxRates, baseCurrency);
  const fyInvestments = toBaseRows(flowInvestments(inRange(investments)), fxRates, baseCurrency);
  const fyTransfers = inRange(transfers);

  const stats = periodStats(fyExpenses, fyIncome, fyInvestments, {
    transfers: fyTransfers,
    accounts,
    fxRates,
    baseCurrency,
  });

  return {
    subject,
    range,
    stats,
    expenses: fyExpenses,
    income: fyIncome,
    investments: fyInvestments,
    expenseBreakdown: spendByParentCategory(fyExpenses, categories.expense ?? []),
    incomeBreakdown: spendByParentCategory(fyIncome, categories.income ?? []),
    investmentBreakdown: spendByParentCategory(fyInvestments, categories.investment ?? []),
    top10: topExpenses(fyExpenses, 10),
    loans: buildLoanWindowReport(loans, range),
  };
}
