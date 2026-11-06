// marketError — turns a failed market-data request into a message a person can
// act on. Network failures get an offline hint; anything else keeps its own text.

const NETWORK_PATTERN = /network request failed|failed to fetch|network error|networkerror|timed out|timeout|offline|load failed/i;

export function isNetworkError(error) {
  return NETWORK_PATTERN.test(String(error?.message ?? error ?? ''));
}

export function friendlyMarketError(error, fallback = 'Could not load market data.') {
  if (isNetworkError(error)) {
    return 'No connection to the market data service. Check your internet and try again.';
  }
  return error?.message || fallback;
}
