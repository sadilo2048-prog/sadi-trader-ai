import type { MarketWatchNormalizedRow } from "./marketwatch";

/** Returns a comparable percentage change only when both prices are available. */
export function calculateSymbolChange(row: Pick<MarketWatchNormalizedRow, "last" | "close" | "yesterday">): number | null {
  const current = row.last ?? row.close;
  if (current === null || row.yesterday === null || row.yesterday <= 0) return null;
  return ((current - row.yesterday) / row.yesterday) * 100;
}

/** Filter only the already-loaded snapshot; this function never performs network access. */
export function filterMarketSymbols(rows: MarketWatchNormalizedRow[], query: string): MarketWatchNormalizedRow[] {
  const normalize = (value: string) => value.trim().normalize("NFKC")
    .replace(/[يى]/g, "ی").replace(/ك/g, "ک").replace(/[ۀة]/g, "ه")
    .replace(/[۰-۹]/g, (digit) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(digit)))
    .replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)))
    .replace(/[\\s\\u200c\\u200d._-]+/g, "").toLowerCase();
  const normalizedQuery = normalize(query);
  if (!normalizedQuery) return rows.filter((row) => row.symbol.length > 0 && row.hasAnyPrice);
  return rows.filter((row) => row.symbol.length > 0 && row.hasAnyPrice &&
    (row.normalizedSymbol.includes(normalizedQuery) || normalize(row.description).includes(normalizedQuery)));
}
