import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useToday } from '../hooks/useToday';
import {
  financialYearLabel,
  financialYearRange,
  financialYearStartYear,
} from '../lib/financialYear';
import {
  formatPeriodRange,
  monthPeriod,
  monthPeriodKeyContaining,
  weekStartOf,
} from '../lib/periodCalc';
import { getPeriodPrefs, usePeriodPrefs } from '../lib/periodPrefs';

// ----------------------------------------------------------------------------
// DateFilterContext — a single piece of app-wide state describing "what
// slice of time am I looking at?".  Four modes:
//
//   month  { kind: 'month',  year, month }        e.g. Jul 2026
//   week   { kind: 'week',   weekStart }          Monday-anchored 7-day span
//   fy     { kind: 'fy',     startYear }          Indian FY Apr 1 → Mar 31 (YTD if current)
//   custom { kind: 'custom', startDate, endDate } inclusive both ends
//   all    { kind: 'all' }                        no filter
//
// Consumers care about two things:
//   1. filterByRange(items) — the universal filter function
//   2. label — a pretty string for the current range
//
// All range math funnels through `getRange(filter)` which returns a canonical
// [start, end) pair — makes the filter check dead simple.
// ----------------------------------------------------------------------------

const DateFilterContext = createContext(null);

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

// Start of the week containing `date`, on the weekday the user chose
// (Monday by default). See lib/periodCalc.js.
function startOfWeek(date) {
  return weekStartOf(date, getPeriodPrefs().weekStartDay);
}

function isSameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// Canonical range as [start, end) so a simple `d >= start && d < end` works.
function getRange(filter) {
  if (filter.kind === 'all') return null;

  if (filter.kind === 'month') {
    // `month` is the calendar month the period starts in; with the default
    // start date of 1 that is simply that month.
    return monthPeriod(filter.year, filter.month, getPeriodPrefs().monthStartDay);
  }

  if (filter.kind === 'week') {
    const start = new Date(filter.weekStart);
    const end = new Date(start.getTime() + 7 * ONE_DAY_MS);
    return { start, end };
  }

  if (filter.kind === 'fy') {
    const fy = financialYearRange(filter.startYear);
    const end = new Date(fy.end);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    return { start: fy.start, end };
  }

  // custom: endDate is INCLUSIVE, so push to next-day midnight for [start, end).
  if (filter.kind === 'custom') {
    const start = new Date(filter.startDate);
    start.setHours(0, 0, 0, 0);
    const end = new Date(filter.endDate);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    return { start, end };
  }

  return null;
}

function labelFor(filter) {
  if (filter.kind === 'all') return 'All time';

  if (filter.kind === 'month') {
    const { start, end } = monthPeriod(filter.year, filter.month, getPeriodPrefs().monthStartDay);
    // A custom start date spans two calendar months, so show the dates.
    if (start.getDate() !== 1) return formatPeriodRange(start, end);
    return start.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  }

  if (filter.kind === 'week') {
    const start = new Date(filter.weekStart);
    const end = new Date(start.getTime() + 6 * ONE_DAY_MS);
    const now = new Date();
    if (isSameDay(start, startOfWeek(now))) return 'This week';
    const opts = { day: 'numeric', month: 'short' };
    return `${start.toLocaleDateString(undefined, opts)} – ${end.toLocaleDateString(undefined, opts)}`;
  }

  if (filter.kind === 'fy') {
    const fy = financialYearRange(filter.startYear);
    return financialYearLabel(filter.startYear, { isPartial: fy.isPartial });
  }

  if (filter.kind === 'custom') {
    const opts = { day: 'numeric', month: 'short', year: 'numeric' };
    return `${filter.startDate.toLocaleDateString(undefined, opts)} – ${filter.endDate.toLocaleDateString(undefined, opts)}`;
  }

  return '';
}

// Defaults when the user picks a new mode.
function defaultsForKind(kind) {
  const now = new Date();
  if (kind === 'month') return { kind, ...monthPeriodKeyContaining(now, getPeriodPrefs().monthStartDay) };
  if (kind === 'week') return { kind, weekStart: startOfWeek(now) };
  if (kind === 'fy') return { kind, startYear: financialYearStartYear(now) };
  if (kind === 'custom') {
    // Last 7 days by default.
    const endDate = new Date();
    endDate.setHours(0, 0, 0, 0);
    const startDate = new Date(endDate.getTime() - 6 * ONE_DAY_MS);
    return { kind, startDate, endDate };
  }
  return { kind: 'all' };
}

// One provider at the app root is the period shared by Home, Money and the
// account screens. A screen that wants its own period (Reports' Custom)
// wraps itself in another provider, so changing it leaves the shared one alone.
export function DateFilterProvider({ children, initialKind = 'month' }) {
  const [filter, setFilter] = useState(() => defaultsForKind(initialKind));
  // Changing the week or month start re-anchors what is on screen.
  const prefs = usePeriodPrefs();
  useEffect(() => {
    setFilter((prev) => {
      if (prev.kind === 'week') return { kind: 'week', weekStart: weekStartOf(prev.weekStart, prefs.weekStartDay) };
      if (prev.kind === 'month') return defaultsForKind('month');
      return prev;
    });
  }, [prefs.weekStartDay, prefs.monthStartDay]);

  // A day change (midnight, or reopening the app days later) moves a
  // "current" view along: if you were on this month and it is now next
  // month, you see next month. A past period you picked stays put.
  const today = useToday();
  const lastDayRef = useRef(today);
  useEffect(() => {
    const prevDay = lastDayRef.current;
    lastDayRef.current = today;
    if (prevDay === today) return;
    const [y, m, d] = prevDay.split('-').map(Number);
    const was = new Date(y, m - 1, d, 12);
    setFilter((prev) => {
      if (prev.kind === 'month') {
        const key = monthPeriodKeyContaining(was, getPeriodPrefs().monthStartDay);
        return key.year === prev.year && key.month === prev.month ? defaultsForKind('month') : prev;
      }
      if (prev.kind === 'week') {
        return isSameDay(new Date(prev.weekStart), startOfWeek(was)) ? defaultsForKind('week') : prev;
      }
      if (prev.kind === 'fy') {
        return prev.startYear === financialYearStartYear(was) ? defaultsForKind('fy') : prev;
      }
      return prev;
    });
  }, [today]);

  const setKind = useCallback((kind) => setFilter(defaultsForKind(kind)), []);

  // Shift by delta units. For 'month' shifts by 1 month; for 'week' by 7 days.
  // No-op for 'custom' and 'all'.
  const shift = useCallback((delta) => {
    setFilter((prev) => {
      if (prev.kind === 'month') {
        const d = new Date(prev.year, prev.month + delta, 1);
        return { kind: 'month', year: d.getFullYear(), month: d.getMonth() };
      }
      if (prev.kind === 'week') {
        const start = new Date(prev.weekStart.getTime() + delta * 7 * ONE_DAY_MS);
        return { kind: 'week', weekStart: start };
      }
      if (prev.kind === 'fy') {
        const currentStart = financialYearStartYear();
        const nextYear = prev.startYear + delta;
        if (nextYear > currentStart) return prev;
        return { kind: 'fy', startYear: nextYear };
      }
      return prev;
    });
  }, []);

  const jumpToCurrent = useCallback(() => {
    setFilter((prev) => defaultsForKind(prev.kind));
  }, []);

  const setCustomRange = useCallback((startDate, endDate) => {
    setFilter({ kind: 'custom', startDate, endDate });
  }, []);

  // Jump the filter so that `date` is visible. Used after adding a
  // transaction whose date falls outside the current view — surfacing the
  // just-added row instead of leaving the user staring at an unchanged list
  // wondering if the save worked.
  //
  // Chooses the smallest sensible view: the month containing `date`. Weeks
  // and custom ranges are too narrow to be a good "let me confirm this
  // saved" landing spot.
  const showMonthOf = useCallback((date) => {
    setFilter({ kind: 'month', ...monthPeriodKeyContaining(date, getPeriodPrefs().monthStartDay) });
  }, []);

  // Convenience: is this timestamp in the currently-visible range?
  // Screens use this right after adding a transaction to decide whether
  // to prompt the user to switch views.
  const isInCurrentRange = useCallback(
    (date) => {
      const range = getRange(filter);
      if (!range) return true; // 'all' shows everything
      const d = new Date(date);
      return d >= range.start && d < range.end;
    },
    [filter, prefs],
  );

  // Universal filter function — called by every screen.
  const filterByRange = useCallback(
    (items) => {
      const range = getRange(filter);
      if (!range) return items;
      return items.filter((item) => {
        const d = new Date(item.createdAt);
        return d >= range.start && d < range.end;
      });
    },
    [filter, prefs],
  );

  const range = useMemo(() => getRange(filter), [filter, prefs]);
  const currentFyStartYear = useMemo(() => financialYearStartYear(), [today]);
  const isAtCurrentFy = filter.kind === 'fy' && filter.startYear >= currentFyStartYear;

  const value = useMemo(
    () => ({
      filter,
      kind: filter.kind,
      label: labelFor(filter),
      prefs,
      range,
      isAllTime: filter.kind === 'all',
      canShift: filter.kind === 'month' || filter.kind === 'week' || filter.kind === 'fy',
      canShiftForward: filter.kind !== 'fy' || !isAtCurrentFy,
      currentFyStartYear,
      setKind,
      goPrev: () => shift(-1),
      goNext: () => {
        if (filter.kind === 'fy' && isAtCurrentFy) return;
        shift(1);
      },
      jumpToCurrent,
      setCustomRange,
      showMonthOf,
      isInCurrentRange,
      filterByRange,
    }),
    [
      filter,
      prefs,
      range,
      isAtCurrentFy,
      currentFyStartYear,
      setKind,
      shift,
      jumpToCurrent,
      setCustomRange,
      showMonthOf,
      isInCurrentRange,
      filterByRange,
    ],
  );

  return (
    <DateFilterContext.Provider value={value}>
      {children}
    </DateFilterContext.Provider>
  );
}

export function useDateFilter() {
  const ctx = useContext(DateFilterContext);
  if (!ctx) {
    throw new Error('useDateFilter must be used within <DateFilterProvider>');
  }
  return ctx;
}
