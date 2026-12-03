// ----------------------------------------------------------------------------
// useToday — the local calendar day ("2026-11-28"), kept current.
//
// Android keeps the app alive in the background for days, so anything worked
// out "once at startup" (due recurring entries, "this month") goes stale. This
// re-reads the date whenever the app comes back to the foreground, and at
// midnight while it is open. Components re-render only when the day changes.
// ----------------------------------------------------------------------------

import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { toLocalDayKey } from '../lib/recurring';

export function useToday() {
  const [today, setToday] = useState(() => toLocalDayKey(new Date()));

  useEffect(() => {
    let timer = null;
    const refresh = () => {
      setToday(toLocalDayKey(new Date()));
      clearTimeout(timer);
      const now = new Date();
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = setTimeout(refresh, nextMidnight - now);
    };
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      sub.remove();
    };
  }, []);

  return today;
}
