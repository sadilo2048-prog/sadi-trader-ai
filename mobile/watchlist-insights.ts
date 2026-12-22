import type { MarketWatchNormalizedRow } from "./marketwatch";
import { normalizeTickerSymbol } from "./marketwatch";
import { calculateSymbolChange } from "./symbol-detail";

export type WatchlistInsight = {
  symbol: string;
  status: "matched" | "missing" | "ambiguous";
  row: MarketWatchNormalizedRow | null;
  changePct: number | null;
};

export function buildWatchlistInsights(
  symbols: string[],
  marketRows: MarketWatchNormalizedRow[],
): WatchlistInsight[] {
  const rowsBySymbol = new Map<string, MarketWatchNormalizedRow[]>();
  marketRows.forEach((row) => {
    const key = row.normalizedSymbol || normalizeTickerSymbol(row.symbol);
    if (!key) return;
    const matches = rowsBySymbol.get(key) ?? [];
    matches.push(row);
    rowsBySymbol.set(key, matches);
  });

  return symbols.map((symbol) => {
    const key = normalizeTickerSymbol(symbol);
    const matches = key ? rowsBySymbol.get(key) ?? [] : [];
    if (matches.length === 0) {
      return { symbol, status: "missing", row: null, changePct: null };
    }
    if (matches.length !== 1) {
      return { symbol, status: "ambiguous", row: null, changePct: null };
    }
    const row = matches[0];
    return {
      symbol,
      status: "matched",
      row,
      changePct: calculateSymbolChange(row),
    };
  });
}
