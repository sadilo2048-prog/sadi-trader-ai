export type WatchlistAddResult =
  | { status: "added"; symbols: string[]; symbol: string }
  | { status: "duplicate"; symbols: string[]; symbol: string }
  | { status: "invalid"; symbols: string[] };

export function normalizeWatchlistSymbol(input: string): string | null {
  const symbol = input.trim().replace(/\s+/g, " ").toLocaleUpperCase();
  if (!symbol || symbol.length > 24 || !/^[\p{L}\p{N} ._-]+$/u.test(symbol)) {
    return null;
  }
  return symbol;
}

export function addWatchlistSymbol(
  current: string[],
  input: string,
): WatchlistAddResult {
  const symbol = normalizeWatchlistSymbol(input);
  if (!symbol) return { status: "invalid", symbols: current };

  if (current.some((item) => normalizeWatchlistSymbol(item) === symbol)) {
    return { status: "duplicate", symbols: current, symbol };
  }

  return { status: "added", symbols: [...current, symbol], symbol };
}

export function removeWatchlistSymbol(
  current: string[],
  symbolToRemove: string,
): string[] {
  const target = normalizeWatchlistSymbol(symbolToRemove);
  if (!target) return current;
  return current.filter((item) => normalizeWatchlistSymbol(item) !== target);
}
